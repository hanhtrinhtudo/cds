import { LearningTopic, Question, QuestionType } from "../types";

/**
 * Logic thuần cho tự luyện: ánh xạ câu hỏi theo tài liệu, chọn ngẫu nhiên
 * từ pool đã tải được và ôn câu chưa đúng từ lịch sử bài đã nộp.
 * Không tự bịa câu hỏi/chuyên đề yếu khi chưa có dữ liệu thật.
 */

export interface MaterialQuizLike {
  id: string;
  question: string;
  options: string[];
  answer: string;
  explanation?: string;
  topic?: string;
}

export interface ReviewAnswerLike {
  qid: string | number;
  qtext: string;
  opts: string[];
  correctIndex: number;
  ok: boolean;
  topic?: string;
  explain?: string;
}

export interface ReviewPackLike {
  answers: ReviewAnswerLike[];
}

export const isMaterialTopicId = (topicId?: string | null): boolean =>
  Boolean(topicId && /^cds_material_.+/.test(topicId));

const cleanOptions = (options: unknown): string[] =>
  (Array.isArray(options) ? options : []).map(option => String(option ?? "").trim());

export const isValidPracticeQuestion = (question: Question): boolean => {
  const options = (question.options || []).map(option => String(option || "").trim());
  const distinct = new Set(options.map(option => option.toLocaleLowerCase("vi")));
  const hiddenBackendAnswer = question.correctAnswers.length === 0 && question.bankStatus === "published";
  return Boolean(
    question.questionText?.trim() &&
    options.length >= 2 &&
    options.every(Boolean) &&
    distinct.size === options.length &&
    !["draft", "retired"].includes(String(question.bankStatus || "")) &&
    (hiddenBackendAnswer || (
      question.correctAnswers.length > 0 &&
      question.correctAnswers.every(index => index >= 0 && index < options.length)
    ))
  );
};
export const dedupePracticeQuestions = (pool: Question[]): Question[] => {
  const seen = new Set<string>();
  return (Array.isArray(pool) ? pool : []).filter(question => {
    if (!isValidPracticeQuestion(question)) return false;
    const contentKey = `${question.questionText.trim().toLocaleLowerCase("vi")}|${question.options.map(o=>o.trim().toLocaleLowerCase("vi")).join("|")}`;
    if (seen.has(question.id) || seen.has(contentKey)) return false;
    seen.add(question.id); seen.add(contentKey);
    return true;
  });
};

const answerIndexOf = (answer: string, options: string[]): number => {
  const raw = String(answer ?? "").trim();
  const byText = options.findIndex(option => option.trim() === raw);
  if (byText >= 0) return byText;
  if (/^[A-D]$/i.test(raw)) {
    const index = raw.toUpperCase().charCodeAt(0) - 65;
    return index < options.length ? index : -1;
  }
  return -1;
};

/**
 * Ánh xạ câu hỏi ôn tập của một tài liệu (cds_material_<fileId>) sang Question.
 * Câu thiếu phương án hoặc đáp án không khớp phương án nào sẽ bị loại,
 * không suy đoán đáp án đúng.
 */
export const mapMaterialQuizQuestions = (
  rows: MaterialQuizLike[],
  topic: Pick<LearningTopic, "id" | "title">
): Question[] => {
  const seenIds = new Set<string>();
  const questions: Question[] = [];
  (Array.isArray(rows) ? rows : []).forEach((row, index) => {
    const options = cleanOptions(row.options);
    const questionText = String(row.question || "").trim();
    const correctIndex = answerIndexOf(row.answer, options);
    if (!questionText || options.length < 2 || options.some(option => !option) || new Set(options).size !== options.length || correctIndex < 0) return;
    const id = `${topic.id}:${String(row.id || index + 1)}`;
    if (seenIds.has(id)) return;
    seenIds.add(id);
    questions.push({
      id,
      topicId: topic.id,
      type: QuestionType.SINGLE,
      questionText,
      options,
      correctAnswers: [correctIndex],
      explanation: String(row.explanation || "").trim(),
      difficulty: "Trung bình",
      reference: topic.title,
      tags: [String(row.topic || "").trim() || topic.title]
    });
  });
  return questions;
};

const dedupeValidQuestions = dedupePracticeQuestions;

/** Xáo trộn Fisher-Yates trên bản sao; pool rỗng thì trả rỗng, không bịa câu thay thế. */
export const selectRandomPracticeQuestions = (
  pool: Question[],
  count: number,
  random: () => number = Math.random
): Question[] => {
  const shuffled = dedupeValidQuestions(pool);
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled.slice(0, Math.max(0, count));
};

/**
 * Câu cần ôn lại lấy từ câu chưa đúng/bỏ qua trong các bài đã nộp
 * (lịch sử xem lại trên thiết bị). Ưu tiên bản câu hỏi trong pool đã tải;
 * nếu pool không còn câu đó thì dựng lại đúng nội dung đã nộp.
 * Chưa có lịch sử sai thì trả rỗng để giao diện báo chưa đủ dữ liệu.
 */
export const buildWeakPracticeQuestions = (
  reviewHistory: ReviewPackLike[],
  pool: Question[],
  count = 10
): Question[] => {
  const poolById = new Map(dedupeValidQuestions(pool).map(question => [question.id, question]));
  const seen = new Set<string>();
  const questions: Question[] = [];

  const latestByQuestion = new Map<string, ReviewAnswerLike>();
  for (const pack of Array.isArray(reviewHistory) ? reviewHistory : []) {
    for (const answer of Array.isArray(pack?.answers) ? pack.answers : []) {
      const key = String(answer.qid);
      if (!latestByQuestion.has(key)) latestByQuestion.set(key, answer);
    }
  }
  for (const answer of latestByQuestion.values()) {
      if (answer.ok) continue;
      const key = String(answer.qid);
      if (seen.has(key)) continue;
      seen.add(key);

      const fromPool = poolById.get(String(answer.qid));
      if (fromPool) {
        questions.push(fromPool);
      } else {
        const options = cleanOptions(answer.opts).filter(Boolean);
        const correctIndex = Number(answer.correctIndex);
        const questionText = String(answer.qtext || "").trim();
        if (!questionText || options.length < 2 || correctIndex < 0 || correctIndex >= options.length) continue;
        questions.push({
          id: String(answer.qid),
          topicId: String(answer.topic || "weak_review"),
          type: QuestionType.SINGLE,
          questionText,
          options,
          correctAnswers: [correctIndex],
          explanation: String(answer.explain || "").trim(),
          difficulty: "Trung bình",
          reference: "",
          tags: [String(answer.topic || "").trim() || "Câu cần ôn lại"]
        });
      }
      if (questions.length >= count) return questions;
  }
  return questions;
};
