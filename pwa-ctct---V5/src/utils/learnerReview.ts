import { LearningAssignment, LearningTopic, Question } from "../types";
import { cleanExplanation, formatViDate } from "./display";

/**
 * Logic thuần phía người học cho R15 (Ôn tập) + R16 (Kiểm tra).
 * Nguyên tắc: không bịa giải thích/nhóm yếu/tiến bộ khi chưa có dữ liệu;
 * lịch ôn ngắt quãng và nhiệm vụ khắc phục lấy từ máy chủ (đồng bộ thiết bị),
 * bản nháp trên thiết bị chỉ giữ bài đang làm, không phải kết quả chính thức.
 */

export const SPACED_INTERVALS_DAYS = [1, 3, 7, 21] as const;
export const NO_CONFIRMED_EXPLANATION = "Chưa có giải thích đã xác nhận cho câu này.";

const GENERIC_EXPLANATION = /^(chủ đề|topic)\s*:/i;
const GENERIC_FALLBACK = /đối chiếu đáp án đúng với nội dung tài liệu/i;

/** Giải thích chỉ dùng khi là nội dung thật của câu hỏi; nhãn chủ đề/câu
 *  hướng dẫn chung không phải giải thích. */
export const confirmedExplanation = (question?: Pick<Question, "explanation"> | null): string => {
  const text = cleanExplanation(question?.explanation);
  if (!text || GENERIC_EXPLANATION.test(text) || GENERIC_FALLBACK.test(text)) return "";
  return text;
};
export const explanationOrExplicitNone = (question?: Pick<Question, "explanation"> | null): string =>
  confirmedExplanation(question) || NO_CONFIRMED_EXPLANATION;

const sameAnswerSet = (selected: number[], correct: number[]): boolean =>
  correct.length > 0 && selected.length === correct.length && correct.every(index => selected.includes(index));

export interface PracticeQuestionResult {
  question: Question;
  selected: number[];
  correctAnswers: number[];
  status: "correct" | "wrong" | "skip";
  explanation: string;
  groupLabel: string;
  topicId: string;
}

export interface PracticeResultSummary {
  total: number;
  correct: number;
  wrong: number;
  skip: number;
  /** Điểm luyện tập thang 10, một chữ số thập phân; không phải điểm kiểm tra chính thức. */
  score: number;
  detail: PracticeQuestionResult[];
  questionsToReview: PracticeQuestionResult[];
  /** Nhóm nội dung còn yếu; rỗng khi không có câu sai/bỏ qua (không suy diễn). */
  weakGroups: Array<{ label: string; topicId: string; wrong: number; total: number; accuracyPercent: number }>;
  relearnTopicIds: string[];
}

export const summarizePracticeResult = (
  questions: Question[],
  answers: Record<string, number[]>,
  topics: LearningTopic[] = [],
  revealed: Record<string, { correctAnswers: number[]; explanation?: string }> = {}
): PracticeResultSummary => {
  const seen = new Set<string>();
  const unique = (questions || []).filter(q => q?.id && !seen.has(q.id) && seen.add(q.id));
  const detail: PracticeQuestionResult[] = unique.map(question => {
    const selected = Array.isArray(answers?.[question.id]) ? answers[question.id] : [];
    const correctAnswers = question.correctAnswers?.length
      ? question.correctAnswers
      : revealed[question.id]?.correctAnswers || [];
    const topic = topics.find(item => item.id === question.topicId);
    const explanation = confirmedExplanation(question) ||
      confirmedExplanation({ explanation: revealed[question.id]?.explanation || "" });
    return {
      question,
      selected,
      correctAnswers,
      status: !selected.length ? "skip" : sameAnswerSet(selected, correctAnswers) ? "correct" : "wrong",
      explanation,
      groupLabel: question.topicTitle || topic?.title || question.tags?.[0] || "Chưa gắn chuyên đề",
      topicId: topic?.id || question.topicId || ""
    };
  });
  const correct = detail.filter(item => item.status === "correct").length;
  const skip = detail.filter(item => item.status === "skip").length;
  const wrong = detail.length - correct - skip;
  const groups = new Map<string, { label: string; topicId: string; wrong: number; total: number; correct: number }>();
  for (const item of detail) {
    const key = item.topicId || item.groupLabel;
    const group = groups.get(key) || { label: item.groupLabel, topicId: item.topicId, wrong: 0, total: 0, correct: 0 };
    group.total += 1;
    if (item.status === "correct") group.correct += 1; else group.wrong += 1;
    groups.set(key, group);
  }
  const weakGroups = [...groups.values()]
    .filter(group => group.wrong > 0)
    .map(group => ({
      label: group.label, topicId: group.topicId, wrong: group.wrong, total: group.total,
      accuracyPercent: Math.round((group.correct / group.total) * 1000) / 10
    }))
    .sort((a, b) => a.accuracyPercent - b.accuracyPercent || b.wrong - a.wrong);
  return {
    total: detail.length, correct, wrong, skip,
    score: detail.length ? Math.round((correct / detail.length) * 100) / 10 : 0,
    detail,
    questionsToReview: detail.filter(item => item.status !== "correct"),
    weakGroups,
    relearnTopicIds: [...new Set(weakGroups.map(group => group.topicId).filter(id =>
      topics.some(topic => topic.id === id)))]
  };
};

export interface PreviousPracticeAttempt {
  id?: string;
  quizType?: string;
  topicId?: string;
  totalQuestions?: number;
  correctCount?: number;
  score?: number;
  submittedAt?: string;
  startedAt?: string;
}

/** Tiến bộ chỉ so với lượt trước tương đương (cùng hình thức/chuyên đề và
 *  cùng số câu); không tương đương thì nói rõ, không trừ điểm tùy tiện. */
export const comparableProgress = (
  current: { quizType: string; topicId?: string; totalQuestions: number; correctCount: number; score: number; attemptId?: string },
  previous: PreviousPracticeAttempt[] = []
): { comparable: boolean; reason: string; previous?: PreviousPracticeAttempt; scoreDelta?: number; correctDelta?: number } => {
  const candidates = (previous || [])
    .filter(item => item && item.id !== current.attemptId && Number.isFinite(Number(item.score)))
    .sort((a, b) => String(b.submittedAt || b.startedAt || "").localeCompare(String(a.submittedAt || a.startedAt || "")));
  const match = candidates.find(item =>
    (current.topicId ? item.topicId === current.topicId : !item.topicId || item.quizType === current.quizType) &&
    Number(item.totalQuestions) === current.totalQuestions);
  if (!match) {
    return {
      comparable: false,
      reason: candidates.length
        ? "Chưa có lượt trước cùng chuyên đề và cùng số câu để so sánh tương đương."
        : "Đây là lượt luyện đầu tiên được ghi nhận; chưa có lượt trước để so sánh."
    };
  }
  return {
    comparable: true,
    reason: `So với lượt trước cùng chuyên đề, cùng ${current.totalQuestions} câu${match.submittedAt && formatViDate(match.submittedAt) ? ` (${formatViDate(match.submittedAt)})` : ""}.`,
    previous: match,
    scoreDelta: Math.round((current.score - Number(match.score)) * 10) / 10,
    correctDelta: current.correctCount - Number(match.correctCount || 0)
  };
};

/** Kiến thức trọng tâm chỉ lấy từ trường thật của chuyên đề đã phát hành. */
export const keyKnowledgeOfTopic = (topic?: LearningTopic | null) => {
  if (!topic) return { objective: "", situation: "", discussionQuestions: [] as string[], references: [] as string[], hasContent: false };
  const objective = String(topic.objective || "").trim();
  const situation = String(topic.situation || "").trim();
  const discussionQuestions = (topic.discussionQuestions || []).map(item => String(item || "").trim()).filter(Boolean);
  const references = (topic.references || []).map(item => String(item || "").trim()).filter(Boolean);
  return {
    objective, situation, discussionQuestions, references,
    hasContent: Boolean(objective || situation || discussionQuestions.length)
  };
};

export interface SpacedReviewRecordLike {
  id: string;
  type?: string;
  learnerId?: string;
  status?: string;
  payload?: Record<string, unknown>;
}

export interface SpacedSchedule {
  due: SpacedReviewRecordLike[];
  upcoming: SpacedReviewRecordLike[];
  completedCount: number;
  nextDueAt: string;
  /** Lịch ôn tự nguyện theo gợi ý hệ thống; không phải nhiệm vụ bắt buộc
   *  trừ khi cán bộ giao riêng thành nhiệm vụ khắc phục. */
  mandatory: false;
}

export const spacedSchedule = (
  records: SpacedReviewRecordLike[] = [],
  learnerId: string,
  now = Date.now()
): SpacedSchedule => {
  const mine = (records || []).filter(record =>
    record?.type === "spaced_review" && record.learnerId === learnerId);
  const dueAtOf = (record: SpacedReviewRecordLike) => Date.parse(String(record.payload?.dueAt || ""));
  const open = mine.filter(record => record.status !== "completed");
  const due = open.filter(record => Number.isFinite(dueAtOf(record)) && dueAtOf(record) <= now)
    .sort((a, b) => dueAtOf(a) - dueAtOf(b));
  const upcoming = open.filter(record => !due.includes(record))
    .sort((a, b) => (dueAtOf(a) || Infinity) - (dueAtOf(b) || Infinity));
  return {
    due, upcoming,
    completedCount: mine.filter(record => record.status === "completed").length,
    nextDueAt: upcoming.length && Number.isFinite(dueAtOf(upcoming[0]))
      ? String(upcoming[0].payload?.dueAt) : "",
    mandatory: false
  };
};

export const spacedStageLabel = (record: SpacedReviewRecordLike): string => {
  const stage = Math.min(Math.max(Number(record.payload?.stage || 0), 0), SPACED_INTERVALS_DAYS.length - 1);
  return `Mốc ôn ${SPACED_INTERVALS_DAYS[stage]} ngày (lịch 1–3–7–21 ngày)`;
};

/** Nhiệm vụ khắc phục được giao: chỉ của đúng người học; người khác không
 *  thấy và không được tính hoàn thành thay. */
export const remediationAssignmentsForLearner = (
  assignments: LearningAssignment[] = [],
  learnerId: string
): LearningAssignment[] => (assignments || []).filter(assignment =>
  assignment?.remediation === true &&
  assignment.assignedToUserId === learnerId &&
  !["completed", "exempt", "equivalent"].includes(assignment.participantStatus || ""));

export const remediationBasis = (assignment: LearningAssignment): string => {
  const anyAssignment = assignment as LearningAssignment & { remediationBasis?: string };
  if (anyAssignment.remediationBasis) return anyAssignment.remediationBasis;
  if (assignment.note) return assignment.note;
  return assignment.sourceAttemptId
    ? "Căn cứ kết quả kiểm tra đã ghi nhận của đồng chí."
    : "Căn cứ nội dung cần củng cố do cán bộ quản lý giao.";
};

export type LearnerExamKind = "practice" | "mock" | "official" | "retest";
export const learnerExamKind = (input: {
  assessmentType?: string; remediationAssignmentId?: string; baselineAttemptId?: string;
}): LearnerExamKind => {
  if (input?.remediationAssignmentId || input?.baselineAttemptId) return "retest";
  const raw = String(input?.assessmentType || "").toLowerCase();
  if (raw === "review" || raw === "practice") return "practice";
  if (raw === "mock") return "mock";
  if (raw === "official") return "official";
  return "practice";
};
export const LEARNER_EXAM_KIND_LABELS: Record<LearnerExamKind, string> = {
  practice: "Ôn tập",
  mock: "Thi thử",
  official: "Kiểm tra chính thức",
  retest: "Kiểm tra lại sau ôn tập khắc phục"
};

/** Thời gian còn lại tính từ thời điểm máy chủ mở lượt, không cấp lại đủ
 *  thời lượng khi mở lại/tải lại trang. */
export const remainingExamSeconds = (startedAt: string, durationSec: number, now = Date.now()): number => {
  const started = Date.parse(startedAt || "");
  if (!Number.isFinite(started) || !(durationSec > 0)) return Math.max(0, durationSec || 0);
  return Math.max(0, Math.ceil(durationSec - (now - started) / 1000));
};

/** Xem lại đáp án theo quy định của kỳ: kỳ không cho xem thì không lộ đáp án
 *  đúng/giải thích, chỉ giữ điểm và xếp loại đã ghi nhận. */
export const canReviewExamAnswers = (exam: { allowReview?: boolean } | null | undefined): boolean =>
  exam?.allowReview === true;

/** Diện đối tượng của kỳ backend: danh sách rỗng = mở cho mọi người học;
 *  có danh sách thì phải khớp người/thôn/nhóm lực lượng của tài khoản. */
export const examInLearnerAudience = (
  exam: { assignedUserIds?: string[]; assignedVillageIds?: string[]; assignedMilitiaCategories?: string[] },
  user: { id: string; villageId?: string; militiaCategory?: string }
): boolean => {
  if (exam.assignedUserIds?.length && !exam.assignedUserIds.includes(user.id)) return false;
  if (exam.assignedVillageIds?.length && !exam.assignedVillageIds.includes(user.villageId || "")) return false;
  if (exam.assignedMilitiaCategories?.length && !exam.assignedMilitiaCategories.includes(user.militiaCategory || "")) return false;
  return true;
};

/** Bản nháp bài đang làm trên thiết bị: chỉ giữ đáp án đã chọn để khôi phục
 *  khi mất mạng/tải lại; không chứa điểm/kết quả và không phải dữ liệu chính thức. */
export interface ExamDraft {
  userId: string;
  examKey: string;
  attemptId: string;
  answers: Record<string, number[]>;
  currentQIdx: number;
  savedAt: string;
}
export const examDraftKey = (userId: string, examKey: string) =>
  `cdspct_exam_draft_v1:${userId}:${examKey}`;
export const parseExamDraft = (raw: string | null, userId: string, examKey: string): ExamDraft | null => {
  try {
    const draft = JSON.parse(raw || "null") as ExamDraft | null;
    if (!draft || draft.userId !== userId || draft.examKey !== examKey) return null;
    if (!draft.answers || typeof draft.answers !== "object" || Array.isArray(draft.answers)) return null;
    const answers: Record<string, number[]> = {};
    for (const [questionId, selected] of Object.entries(draft.answers)) {
      if (Array.isArray(selected) && selected.every(value => Number.isInteger(value) && value >= 0)) {
        answers[questionId] = [...new Set(selected)];
      }
    }
    return { ...draft, answers, currentQIdx: Math.max(0, Number(draft.currentQIdx || 0)) };
  } catch {
    return null;
  }
};

export const nextSpacedIntervalDays = (stage: number, correct: boolean): number | null => {
  if (!correct) return SPACED_INTERVALS_DAYS[0];
  const next = SPACED_INTERVALS_DAYS[stage + 1];
  return next ?? null;
};
