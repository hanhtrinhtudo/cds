// Hồ sơ người học thống nhất: mọi con số tổng hợp đều suy ra từ cùng các
// danh sách chi tiết bên dưới, nên không thể có "0 lượt luyện" cạnh lịch sử
// luyện tập, hay điểm/tên kỳ/loại bài lệch nhau giữa các mục.
// Chỉ dùng dữ liệu máy chủ đã ghi nhận của chính người học; không suy diễn
// tư tưởng, phẩm chất chính trị hay kỷ luật từ điểm số.

import { attemptByIdentity, attemptKeys, dedupeAttemptsByIdentity, remediationLinkKeys, resolveRemediationOutcome } from "./remediation.ts";
import { attemptIdentityKeys, attemptScore, classifyOfficialScore, isOfficialPass, last30DaysWindow, normalizeAttemptKind, resolveAttemptKind } from "./assessment.ts";
import { cleanExamTitle, formatViDate, formatViScore } from "./display.ts";

export interface ProfileWrongAnswer {
  questionText: string;
  chosenText: string;
  correctText: string;
  explanation: string;
  topicTitle: string;
}

export interface ProfileHistoryEntry {
  id: string;
  kind: "practice" | "mock" | "official";
  typeLabel: string;
  title: string;
  examId?: string;
  topicId?: string;
  topicTitle: string;
  submittedAt: string;
  score: number | null;
  correct: number | null;
  wrong: number | null;
  skip: number | null;
  total: number | null;
  passed: boolean | null;
  classification: string;
  reviewAllowed: boolean;
  reviewNote: string;
  wrongAnswers: ProfileWrongAnswer[];
  isRetest: boolean;
}

export interface LearnerProfile {
  generatedAt: string;
  source: string;
  partial: boolean;
  unavailable: string[];
  activeOfficialExam: boolean;
  tasks: Array<{
    id: string; title: string; topicTitle: string; required: boolean;
    status: string; statusLabel: string; progressPercent: number;
    deadline: string; completedAt: string; remediation: boolean;
  }>;
  progress: {
    requiredCompleted: number; requiredTotal: number;
    requiredPercent: number | null;
    dueCompleted: number; dueTotal: number; duePercent: number | null;
    completedTopics: number; inProgressTopics: number; needReviewTopics: number;
    note: string;
  };
  practiceHistory: ProfileHistoryEntry[];
  mockResults: ProfileHistoryEntry[];
  officialResults: ProfileHistoryEntry[];
  summary: {
    practiceCount: number; practiceAverage: number | null;
    learningQuizCount: number; learningQuizAverage: number | null;
    selfPracticeCount: number; selfPracticeAverage: number | null;
    mockCount: number; mockAverage: number | null; latestMock: ProfileHistoryEntry | null;
    officialCount: number; officialPassed: number;
    officialAverage: number | null; officialPassRate: number | null;
    officialClassification: Record<string, number>;
    /** Cùng cửa sổ 30 ngày với Chất lượng/Báo cáo. */
    officialLast30Days: OfficialEntrySummary;
    latestPractice: ProfileHistoryEntry | null;
    latestOfficial: ProfileHistoryEntry | null;
  };
  reflections: Array<{
    id: string; topicTitle: string; topicVersion: string; status: string;
    statusLabel: string; submittedAt: string; content: string;
    commitment: string; instructorComment: string; commentedAt: string;
  }>;
  weakTopics: Array<{
    topicId: string; topicTitle: string; correct: number; total: number;
    wrong: number; accuracyPercent: number | null; evidence: string;
  }>;
  remediation: Array<{
    id: string; title: string; status: string; statusLabel: string;
    deadline: string; sourceTitle: string;
    beforeScore: number | null; afterScore: number | null; delta: number | null;
  }>;
  retests: Array<{
    id: string; title: string; submittedAt: string; score: number | null;
    baselineScore: number | null; delta: number | null; comparable: boolean;
    note: string;
  }>;
  achievements: Array<{
    id: string; title: string; period: string; status: string;
    statusLabel: string; confirmedAt: string; publishedAt: string; basis: string;
  }>;
  achievementNote: string;
  attendance: { present: number; absent: number; excused: number; pending: number; total: number; rate: number | null; makeupPending: number; unavailable: boolean };
  suggestions: Array<{ id: string; title: string; evidence: string; action: string; topicId?: string; assignmentId?: string }>;
}

const TASK_STATUS: Record<string, string> = {
  not_started: "Chưa bắt đầu", in_progress: "Đang thực hiện", completed: "Đã hoàn thành",
  equivalent: "Đã công nhận tương đương", overdue: "Quá hạn", exempt: "Được miễn",
  deferred: "Được hoãn", pending: "Chờ thực hiện", planned: "Đã giao nhiệm vụ",
  retest: "Chờ kiểm tra lại", submitted: "Đã nộp", reviewed: "Đã có nhận xét",
  returned: "Trả lại bổ sung", approved: "Đã xác nhận", announced: "Đã biểu dương"
};
export const profileStatusLabel = (status?: string) =>
  TASK_STATUS[String(status || "")] || "Chưa xác định";
const REMEDIATION_STATUS: Record<string, string> = { planned: "Đã giao nhiệm vụ", in_progress: "Đang bồi dưỡng", retest: "Chờ kiểm tra lại", completed: "Đã hoàn thành" };
export const remediationStatusLabel = (status?: string) =>
  REMEDIATION_STATUS[String(status || "")] || profileStatusLabel(status);

const finite = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const validDate = (v: any): string => {
  const s = String(v || "");
  return s && Number.isFinite(Date.parse(s)) ? s : "";
};
const byDateDesc = (a: { submittedAt: string }, b: { submittedAt: string }) =>
  String(b.submittedAt || "").localeCompare(String(a.submittedAt || ""));
const dedupe = <T,>(rows: T[], key: (r: T) => string): T[] => {
  const seen = new Set<string>(); const out: T[] = [];
  for (const r of rows) { const k = key(r); if (k && seen.has(k)) continue; if (k) seen.add(k); out.push(r); }
  return out;
};
const sameSet = (a: any, b: any) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v: any) => b.includes(v));

function wrongFromAttempt(attempt: any, questions: any[], topicTitleOf: (id: string) => string): ProfileWrongAnswer[] {
  const answers = attempt?.answers && typeof attempt.answers === "object" ? attempt.answers : {};
  const ids: string[] = Array.isArray(attempt?.questionIds) && attempt.questionIds.length
    ? attempt.questionIds.map(String) : Object.keys(answers);
  const out: ProfileWrongAnswer[] = [];
  for (const id of ids) {
    const q = questions.find(item => String(item.id) === id);
    if (!q || !Array.isArray(q.correctAnswers) || !q.correctAnswers.length) continue;
    const chosen = Array.isArray(answers[id]) ? answers[id] : [];
    if (sameSet(chosen, q.correctAnswers)) continue;
    const text = (idxs: number[]) => idxs.map(i => String(q.options?.[i] || "")).filter(Boolean).join("; ");
    out.push({
      questionText: String(q.questionText || q.question || ""),
      chosenText: chosen.length ? text(chosen) : "Chưa chọn",
      correctText: text(q.correctAnswers),
      explanation: String(q.explanation || ""),
      topicTitle: String(q.topicTitle || q.topic || topicTitleOf(String(q.topicId || "")) || "")
    });
  }
  return out;
}

function wrongFromReview(review: any): ProfileWrongAnswer[] {
  if (!Array.isArray(review?.answers)) return [];
  return review.answers.filter((a: any) => a && a.ok === false).map((a: any) => ({
    questionText: String(a.qtext || a.questionText || ""),
    chosenText: String(a.chosenText || (Number(a.chosen) < 0 ? "Chưa chọn" : "")),
    correctText: String(a.correctText || ""),
    explanation: String(a.explain || a.explanation || ""),
    topicTitle: String(a.topic || a.topicTitle || "")
  }));
}

export interface OfficialEntrySummary {
  count: number; average: number | null; passed: number;
  passRate: number | null; classification: Record<string, number>;
}
/** Tổng hợp từ chính các mục lịch sử chính thức đang hiển thị, lọc được
 *  theo kỳ kiểm tra và khoảng thời gian; đạt/xếp loại suy từ điểm. */
export function summarizeOfficialEntries(
  entries: ProfileHistoryEntry[],
  options: { examId?: string; from?: Date | number; toExclusive?: Date | number } = {}
): OfficialEntrySummary {
  const from = options.from === undefined ? null : Number(options.from);
  const to = options.toExclusive === undefined ? null : Number(options.toExclusive);
  const items = (entries || []).filter(e => e.kind === "official" && e.score !== null
    && (!options.examId || e.examId === options.examId)
    && (from === null || Date.parse(e.submittedAt) >= from)
    && (to === null || Date.parse(e.submittedAt) < to));
  const scores = items.map(e => e.score as number);
  const passed = scores.filter(score => isOfficialPass(score)).length;
  const classification: Record<string, number> = { "Giỏi": 0, "Khá": 0, "Đạt": 0, "Không đạt": 0 };
  scores.forEach(score => { classification[classifyOfficialScore(score)]++; });
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    count: items.length,
    average: scores.length ? round1(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    passed,
    passRate: items.length ? round1(passed / items.length * 100) : null,
    classification
  };
}

export interface LearnerProfileInput {
  userId: string;
  topics?: any[]; assignments?: any[]; progress?: any[];
  quizAttempts?: any[]; examAttempts?: any[]; exams?: any[];
  questions?: any[]; qualityRecords?: any[]; achievements?: any[];
  reviews?: any[]; remoteResults?: any[]; sessions?: any[];
  generatedAt?: string; source?: string; unavailable?: string[];
}

export function buildLearnerProfile(input: LearnerProfileInput): LearnerProfile {
  const userId = String(input.userId || "");
  const topics = dedupe((input.topics || []).filter(t => t?.id), t => String(t.id));
  const topicTitleOf = (id: string) => topics.find(t => String(t.id) === id)?.title || "";
  const exams = dedupe((input.exams || []).filter(e => e?.id), e => String(e.id));
  const questions = input.questions || [];
  const own = (row: any) => String(row?.userId || row?.learnerId || "") === userId;

  const assignments = dedupe(
    (input.assignments || []).filter(a => a && String(a.assignedToUserId || a.userId || a.learnerId || "") === userId),
    a => String(a.id || `${a.topicId}:${a.deadline || ""}`)
  );
  const tasks = assignments.map(a => {
    const status = String(a.participantStatus || a.businessStatus || a.status || "not_started");
    return {
      id: String(a.id || ""), title: String(a.topicTitle || topicTitleOf(String(a.topicId || "")) || a.title || "Nhiệm vụ học tập"),
      topicTitle: String(a.topicTitle || topicTitleOf(String(a.topicId || "")) || ""),
      required: a.required === true, status, statusLabel: profileStatusLabel(status),
      progressPercent: Math.min(100, Math.max(0, finite(a.progressPercent) ?? 0)),
      deadline: validDate(a.effectiveDeadline || a.deadline), completedAt: validDate(a.completedAt),
      remediation: Boolean(a.remediation || a.sourceAttemptId)
    };
  }).sort((a, b) => String(a.deadline || "9999").localeCompare(String(b.deadline || "9999")));

  const progressRows = dedupe((input.progress || []).filter(p => p && own(p) && p.topicId), p => String(p.topicId)).map(p => ({ ...p, status: String(p.status || "").toLowerCase() }));
  const progressByTopic = new Map(progressRows.map(p => [String(p.topicId), p]));
  const requiredTopics = topics.filter(t => t.required);
  // Mẫu số so sánh được: nhiệm vụ bắt buộc đã giao; nếu chưa giao nhiệm vụ
  // nào thì dùng chuyên đề bắt buộc đã phát hành. Ghi rõ tử/mẫu khi hiển thị.
  const requiredTasks = tasks.filter(t => t.required);
  const requiredCompleted = requiredTasks.length
    ? requiredTasks.filter(t => ["completed", "equivalent"].includes(t.status)).length
    : requiredTopics.filter(t => progressByTopic.get(String(t.id))?.status === "completed").length;
  const requiredTotal = requiredTasks.length || requiredTopics.length;
  const now = Date.parse(input.generatedAt || new Date().toISOString());
  const dueTasks = requiredTasks.filter(t => t.deadline && Date.parse(t.deadline) <= now);
  const dueCompleted = dueTasks.filter(t => ["completed", "equivalent"].includes(t.status)).length;
  const pct = (n: number, d: number) => d > 0 ? Math.round((n / d) * 1000) / 10 : null;

  const reviews = dedupe((input.reviews || []).filter(r => r?.attemptId && (!r.userId && !r.learnerId || own(r))), r => `${r.sourceType}:${r.attemptId}`);
  const reviewByAttempt = new Map<string, any>();
  for (const r of reviews) {
    reviewByAttempt.set(`${r.sourceType}:${r.attemptId}`, r);
    if (!reviewByAttempt.has(String(r.attemptId))) reviewByAttempt.set(String(r.attemptId), r);
  }

  const practiceAttempts = (() => {
    const seen = new Set<string>(); const out: any[] = [];
    for (const q of (input.quizAttempts || []).filter(q => q && own(q) && ["submitted","graded","reviewed"].includes(String(q.status || "submitted")) && finite(q.score) !== null)) {
      const keys = attemptIdentityKeys(q);
      if (keys.some(k => seen.has(k))) continue;
      keys.forEach(k => seen.add(k)); out.push(q);
    }
    return out;
  })();
  const practiceHistory: ProfileHistoryEntry[] = practiceAttempts.map(q => {
    const review = reviewByAttempt.get(String(q.id));
    const total = finite(q.totalQuestions ?? q.total) ?? (review ? finite(review.total) : null);
    const correct = finite(q.correctCount ?? q.correct) ?? (review ? finite(review.correct) : null);
    const wrong = finite(q.wrongCount ?? q.wrong) ?? (review ? finite(review.wrong) : null);
    const topicTitle = String(q.topicTitle || topicTitleOf(String(q.topicId || "")) || review?.title || "");
    return {
      id: String(q.id), kind: "practice" as const,
      typeLabel: q.topicId ? "Ôn tập bài học" : "Tự luyện trắc nghiệm",
      title: topicTitle || "Ôn trắc nghiệm", topicId: String(q.topicId || review?.topicId || ""), topicTitle,
      submittedAt: validDate(q.submittedAt || q.startedAt || review?.submittedAt),
      score: finite(q.score), correct, wrong,
      skip: finite(q.skipCount ?? q.skip) ?? (review ? finite(review.skip) : (total !== null && correct !== null && wrong !== null ? Math.max(0, total - correct - wrong) : null)),
      total, passed: finite(q.score) !== null ? Number(q.score) >= 6 : null,
      classification: String(q.classification || ""), reviewAllowed: true, reviewNote: "",
      wrongAnswers: review ? wrongFromReview(review) : wrongFromAttempt(q, questions, topicTitleOf),
      isRetest: false
    };
  });
  // Bài xem lại đã lưu trên máy chủ nhưng lượt làm chưa về cùng nguồn vẫn là
  // lịch sử thật: gộp vào để tổng số và chi tiết không mâu thuẫn.
  for (const review of reviews.filter(r => ["practice", "learningQuiz"].includes(String(r.sourceType)))) {
    if (practiceHistory.some(e => e.id === String(review.attemptId))) continue;
    if (finite(review.score) === null) continue;
    practiceHistory.push({
      id: String(review.attemptId), kind: "practice",
      typeLabel: review.sourceType === "learningQuiz" ? "Ôn tập bài học" : "Tự luyện trắc nghiệm",
      title: String(review.title || "Ôn trắc nghiệm"), topicId: String(review.topicId || topics.find(t => t.title === review.title)?.id || ""), topicTitle: String(review.title || ""),
      submittedAt: validDate(review.submittedAt), score: finite(review.score),
      correct: finite(review.correct), wrong: finite(review.wrong), skip: finite(review.skip),
      total: finite(review.total), passed: Number(review.score) >= 6, classification: "",
      reviewAllowed: true, reviewNote: "", wrongAnswers: wrongFromReview(review), isRetest: false
    });
  }
  practiceHistory.sort(byDateDesc);

  // Kết quả kiểm tra phải thuộc đúng học viên được chọn: lượt thiếu
  // userId/learnerId không được mặc định thuộc về hồ sơ đang mở (Admin
  // mở hồ sơ B không được thấy lượt của A/Admin/lượt không rõ chủ).
  const examAttempts = dedupeAttemptsByIdentity(
    (input.examAttempts || []).filter(e => e && String(e.userId || e.learnerId || "") === userId
      && ["submitted", "graded", "reviewed"].includes(String(e.status))
      && e.gradedByBackend !== false && attemptScore(e) !== null
      // Ôn tập/không rõ loại không bao giờ thành kết quả chính thức/thi thử.
      && ["official", "mock"].includes(resolveAttemptKind(e, exams) || ""))
  );
  const examEntry = (e: any): ProfileHistoryEntry => {
    const exam = exams.find(x => [x.id, (x as any).bankId].some(k => k && String(k) === String(e.examId || e.bankId)));
    const kind = resolveAttemptKind(e, exams) === "mock" ? "mock" as const : "official" as const;
    const review = reviewByAttempt.get(String(e.id));
    const reviewAllowed = exam ? exam.allowReview === true : false;
    const title = cleanExamTitle(e.examTitle || e.title || exam?.title, kind === "mock" ? "Kỳ thi thử" : "Kỳ kiểm tra chính thức");
    return {
      id: String(e.id), kind, examId: String(e.examId || e.bankId || exam?.id || ""),
      typeLabel: kind === "mock" ? "Thi thử" : (e.kind === "retake" || e.baselineAttemptId || e.remediationAssignmentId) ? "Kiểm tra lại" : "Kiểm tra chính thức",
      title, topicTitle: (exam?.topicIds || []).map((id: string) => topicTitleOf(String(id))).filter(Boolean).join("; "),
      submittedAt: validDate(e.submittedAt || e.startedAt || review?.submittedAt),
      score: finite(e.score), correct: finite(e.correctCount ?? e.correct) ?? (review ? finite(review.correct) : null),
      wrong: finite(e.wrongCount ?? e.wrong) ?? (review ? finite(review.wrong) : null),
      skip: finite(e.skipCount ?? e.skip) ?? (review ? finite(review.skip) : null),
      total: finite(e.totalQuestions ?? e.total) ?? (review ? finite(review.total) : null),
      passed: attemptScore(e) !== null ? isOfficialPass(attemptScore(e) as number) : null,
      classification: attemptScore(e) !== null ? classifyOfficialScore(attemptScore(e) as number) : "",
      reviewAllowed,
      reviewNote: reviewAllowed ? "" : "Kỳ này chưa mở xem đáp án; kết quả vẫn được ghi nhận.",
      wrongAnswers: reviewAllowed ? (review ? wrongFromReview(review) : wrongFromAttempt(e, questions, topicTitleOf)) : [],
      isRetest: Boolean(e.kind === "retake" || e.remediationAssignmentId || e.baselineAttemptId)
    };
  };
  const examEntries = examAttempts.map(examEntry);
  for (const review of reviews.filter(r => ["mock", "official"].includes(String(r.sourceType)))) {
    if (examEntries.some(e => e.id === String(review.attemptId)) || attemptScore(review) === null) continue;
    examEntries.push({
      id: String(review.attemptId), kind: review.sourceType === "mock" ? "mock" : "official",
      typeLabel: review.sourceType === "mock" ? "Thi thử" : (review.kind === "retake" || review.baselineAttemptId) ? "Kiểm tra lại" : "Kiểm tra chính thức",
      title: cleanExamTitle(review.title, review.sourceType === "mock" ? "Kỳ thi thử" : "Kỳ kiểm tra chính thức"),
      topicTitle: "", submittedAt: validDate(review.submittedAt), score: finite(review.score),
      correct: finite(review.correct), wrong: finite(review.wrong), skip: finite(review.skip),
      total: finite(review.total),
      passed: isOfficialPass(attemptScore(review) as number),
      classification: classifyOfficialScore(attemptScore(review) as number),
      reviewAllowed: true,
      reviewNote: "", wrongAnswers: wrongFromReview(review), isRetest: Boolean(review.kind === "retake" || review.baselineAttemptId)
    });
  }
  // Kết quả từ nguồn thi chính thức/thi thử đã ghi nhận (theo kỳ đã chọn ở
  // màn hình): chỉ bổ sung khi chưa có lượt tương ứng, không nhân đôi.
  for (const r of input.remoteResults || []) {
    // Dòng tổng hợp kỳ (percentAvg/attemptsUsed, không attemptId) là chỉ số
    // tóm tắt, không phải một lượt làm bài: không đưa vào lịch sử (gây lượt
    // ma 5/10 = trung bình gốc 0 + kiểm tra lại 10). Chỉ lượt thật có
    // attemptId từ backend Kiểm tra/Thi thử mới bổ sung.
    if (!r?.attemptId) continue;
    if (String(r?.userId || r?.learnerId || "") !== userId) continue;
    const remoteKind = normalizeAttemptKind(r?.assessmentType || r?.apiSource || r?.sourceType);
    if (remoteKind !== "mock" && remoteKind !== "official") continue;
    const kind = remoteKind;
    const title = cleanExamTitle(r?.bankTitle || r?.title, kind === "mock" ? "Kỳ thi thử" : "Kỳ kiểm tra chính thức");
    const submittedAt = validDate(r?.ts || r?.date || r?.submittedAt);
    const pctScore = finite(r?.pct ?? r?.PCT ?? r?.percentAvg ?? r?.percent);
    const score = finite(r?.score) ?? (pctScore !== null ? Math.round((pctScore > 10 ? pctScore / 10 : pctScore) * 10) / 10 : null);
    if (score === null || score < 0 || score > 10) continue;
    if (examEntries.some(e => (r?.attemptId&&e.id===String(r.attemptId)) || (e.kind === kind && e.title === title && e.submittedAt === submittedAt && e.score === score))) continue;
    examEntries.push({
      id: String(r.attemptId), kind,
      examId: String(r?.examId || r?.bankId || r?.bank || ""),
      typeLabel: kind === "mock" ? "Thi thử" : (r?.kind === "retake" || r?.baselineAttemptId) ? "Kiểm tra lại" : "Kiểm tra chính thức", title, topicTitle: "",
      submittedAt, score, correct: finite(r?.correct), wrong: null, skip: null,
      total: finite(r?.total), passed: isOfficialPass(score),
      classification: classifyOfficialScore(score), reviewAllowed: false,
      reviewNote: "Xem đáp án tại mục Kiểm tra khi kỳ mở xem lại.", wrongAnswers: [], isRetest: Boolean(r?.kind === "retake" || r?.baselineAttemptId)
    });
  }
  const mockResults = examEntries.filter(e => e.kind === "mock").sort(byDateDesc);
  const officialResults = examEntries.filter(e => e.kind === "official").sort(byDateDesc);

  const records = (input.qualityRecords || []).filter(r => r && String(r.learnerId || r.payload?.userId || r.payload?.learnerId || "") === userId);
  const reflections = dedupe(records.filter(r => r.type === "reflection"), r => String(r.id)).map(r => {
    const p = r.payload || {};
    let history: any[] = [];
    try { history = Array.isArray(p.history) ? p.history : JSON.parse(String(p.history || "[]")); } catch { history = []; }
    const comment = [...history].reverse().find(h => h?.comment || h?.reviewNote || h?.note);
    return {
      id: String(r.id), topicTitle: String(p.topicTitle || topicTitleOf(String(p.topicId || "")) || "Bài thu hoạch"),
      topicVersion: String(p.topicVersion || ""), status: String(r.status || p.status || "submitted"),
      statusLabel: profileStatusLabel(String(r.status || p.status || "submitted")),
      submittedAt: validDate(p.createdAt || r.createdAt),
      content: String(p.situationResponse || p.content || ""), commitment: String(p.commitment || ""),
      instructorComment: String(p.reviewNote || comment?.comment || comment?.reviewNote || comment?.note || ""),
      commentedAt: validDate(p.reviewedAt || comment?.at)
    };
  }).sort(byDateDesc);

  // Nội dung chưa vững: chỉ từ câu trả lời đã ghi nhận, kèm tử/mẫu số.
  const weakMap = new Map<string, { topicId: string; topicTitle: string; correct: number; total: number; latestWrong: number; latestScore: number | null }>();
  const addWeak = (topicId: string, topicTitle: string, correct: number, total: number, latestWrong = 0, latestScore: number | null = null) => {
    if (!topicTitle || total <= 0) return;
    const key = topicId || topicTitle.toLowerCase();
    const cur = weakMap.get(key) || { topicId, topicTitle, correct: 0, total: 0, latestWrong: 0, latestScore: null };
    cur.correct += correct; cur.total += total;
    if (latestScore !== null && cur.latestScore === null) { cur.latestWrong = latestWrong; cur.latestScore = latestScore; }
    weakMap.set(key, cur);
  };
  // practiceHistory already merges server review packs (material self-checks
  // have no quizAttempts row); using practiceAttempts alone hid weak content
  // from the learner while Admin (derived from reviews) showed it.
  for (const e of practiceHistory) {
    if (e.topicTitle && e.total !== null && e.correct !== null)
      addWeak(String(e.topicId || ""), e.topicTitle, e.correct, e.total, e.wrong ?? Math.max(0, e.total - e.correct), e.score);
  }
  // Wrong-answer detail is already inside practice totals above; adding it
  // again produced 0/9 for 11/20 correct. Only use detail for official/mock
  // topics with no aggregate row yet.
  for (const entry of [...officialResults, ...mockResults]) {
    for (const w of entry.wrongAnswers) {
      if (w.topicTitle && ![...weakMap.values()].some(row => row.topicTitle === w.topicTitle)) addWeak("", w.topicTitle, 0, 1);
    }
  }
  for (const p of progressRows.filter(p => p.status === "need_review" || p.needReview)) {
    const title = topicTitleOf(String(p.topicId));
    if (title && !weakMap.has(String(p.topicId))) addWeak(String(p.topicId), title, 0, 0);
  }
  const weakTopics = [...weakMap.values()]
    // Still needs review when aggregate accuracy is low OR the latest attempt
    // still has wrong answers (6/10 completes the lesson but does not prove
    // the 4 wrong questions were remediated). Latest all-correct clears it.
    .filter(w => w.total === 0 || w.latestWrong > 0 || w.correct / w.total < 0.6)
    .map(w => ({
      topicId: w.topicId, topicTitle: w.topicTitle, correct: w.correct, total: w.total,
      wrong: Math.max(0, w.total - w.correct),
      accuracyPercent: pct(w.correct, w.total),
      evidence: w.total > 0
        ? `${w.correct}/${w.total} câu đúng trong các lượt đã ghi nhận${w.latestWrong > 0 ? `; lượt gần nhất còn ${w.latestWrong} câu sai chưa củng cố` : ""}`
        : "Được đánh dấu cần ôn lại sau bài học"
    }))
    .sort((a, b) => (a.accuracyPercent ?? -1) - (b.accuracyPercent ?? -1))
    .slice(0, 5);

  // Cùng resolveRemediationOutcome với Chất lượng/Báo cáo/CSV: kiểm tra lại
  // đạt (liên kết nhiệm vụ ôn tập hoặc baseline-only) => Đã hoàn thành kèm
  // điểm trước/sau/chênh lệch, dù bản ghi còn "retest".
  const outcomeOf = (row: any) => resolveRemediationOutcome({
    status: row.status, learnerId: userId, sourceAttemptId: row.sourceAttemptId,
    baselineAttemptId: row.baselineAttemptId, reviewAssignmentId: row.reviewAssignmentId,
    assignmentId: row.assignmentId, baselineScore: row.baselineScore,
    afterScore: row.afterScore, retestAttemptId: row.retestAttemptId, attempts: examAttempts });
  const remediationFromTasks = assignments.filter(a => a.remediation || a.sourceAttemptId).map(a => {
    const task = tasks.find(t => t.id === String(a.id || ""));
    const outcome = outcomeOf({ status: a.participantStatus || a.businessStatus || a.status,
      sourceAttemptId: a.sourceAttemptId, assignmentId: a.id });
    return {
      id: String(a.id || ""), title: task?.title || String(a.topicTitle || a.title || "Nhiệm vụ học tập"),
      status: outcome.status, statusLabel: remediationStatusLabel(outcome.status),
      deadline: task?.deadline || validDate(a.effectiveDeadline || a.deadline),
      sourceTitle: "Ôn tập củng cố sau kết quả kiểm tra",
      beforeScore: outcome.beforeScore ?? null, afterScore: outcome.afterScore ?? null, delta: outcome.delta ?? null
    };
  });
  const remediationFromRecords = records.filter(r => r.type === "remediation").map(r => {
    const p = r.payload || {};
    const outcome = outcomeOf({ ...p, status: r.status || p.status });
    return {
      id: String(r.id), title: String(p.topicTitle || p.title || p.action || "Nhiệm vụ ôn tập củng cố"),
      status: outcome.status,
      statusLabel: remediationStatusLabel(outcome.status),
      deadline: validDate(p.dueDate || p.deadline), sourceTitle: String(p.reason || ""),
      beforeScore: outcome.beforeScore ?? null, afterScore: outcome.afterScore ?? null, delta: outcome.delta ?? null
    };
  });
  // BUG-B3-04: plan record + its review-assignment task are one remediation.
  const remediationKeys = new Map<string, string[]>();
  (input.assignments || []).forEach((a: any) => { if (a?.id) remediationKeys.set(String(a.id), remediationLinkKeys(a)); });
  records.filter(r => r.type === "remediation").forEach((r: any) => remediationKeys.set(String(r.id), remediationLinkKeys(r)));
  const seenRemediation = new Map<string, any>();
  const remediation: typeof remediationFromRecords = [];
  for (const r of [...remediationFromRecords, ...remediationFromTasks]) {
    const keys = [r.id, ...(remediationKeys.get(String(r.id)) || [])].filter(Boolean).map(String);
    const kept = keys.map(k => seenRemediation.get(k)).find(Boolean);
    if (kept) { if (r.status === "completed" && kept.status !== "completed") { kept.status = r.status; kept.statusLabel = r.statusLabel; }
      if (kept.beforeScore === null) kept.beforeScore = r.beforeScore;
      if (kept.afterScore === null) { kept.afterScore = r.afterScore; kept.delta = r.delta; } continue; }
    keys.forEach(k => seenRemediation.set(k, r)); remediation.push(r);
  }

  const attemptById = attemptByIdentity(examAttempts);
  const seenRetestAssignment = new Set<string>();
  const retests = [...examAttempts]
    .filter(e => (e.remediationAssignmentId || e.kind === "retake") && e.baselineAttemptId && resolveAttemptKind(e, exams) === "official")
    .sort((a, b) => String(a.submittedAt || a.startedAt || "").localeCompare(String(b.submittedAt || b.startedAt || "")))
    .filter(e => { const k = String(e.remediationAssignmentId || e.id); if (seenRetestAssignment.has(k)) return false; seenRetestAssignment.add(k); return true; })
    .map(e => {
    const found = attemptById.get(String(e.baselineAttemptId));
    const baseline = found && !attemptKeys(found).some(k => attemptKeys(e).includes(k)) ? found : undefined;
    const entry = examEntries.find(x => x.id === String(e.id));
    const score = finite(e.score), baselineScore = baseline ? finite(baseline.score) : null;
const comparable = Boolean(baseline && score !== null && baselineScore !== null);
    return {
      id: String(e.id), title: entry?.title || "Kiểm tra lại",
      submittedAt: validDate(e.submittedAt || e.startedAt), score, baselineScore,
      delta: comparable ? Math.round((Number(score) - Number(baselineScore)) * 10) / 10 : null,
      comparable,
      note: comparable ? "So sánh lượt kiểm tra lại với lượt gốc đã liên kết; kết quả gốc giữ nguyên."
        : baseline ? "Chưa đủ điểm để tính chênh lệch."
        : "Chưa liên kết lượt gốc nên chưa so sánh được."
    };
  }).sort(byDateDesc);

  const achievementRows = [
    ...(input.achievements || []).filter((a: any) => String(a?.learnerId || a?.userId || "") === userId),
    ...records.filter(r => r.type === "recognition").map(r => ({
      id: r.id, status: r.status, category: r.payload?.category, period: r.payload?.period,
      confirmedAt: r.payload?.confirmedAt, publishedAt: r.payload?.publishedAt,
      basis: r.payload?.evidence || r.payload?.basis
    }))
  ];
  const achievements = dedupe(achievementRows, a => String(a.id || `${a.category}:${a.period}`))
    .filter(a => String(a.status) === "announced" && validDate(a.publishedAt))
    .map(a => ({
      id: String(a.id || ""), title: String(a.category || a.title || "Thành tích đã xác nhận"),
      period: String(a.period || ""), status: String(a.status),
      statusLabel: profileStatusLabel(String(a.status)),
      confirmedAt: validDate(a.confirmedAt), publishedAt: validDate(a.publishedAt),
      basis: String(typeof a.basis === "string" ? a.basis : "")
    }));

  const practiceScores = practiceHistory.map(e => e.score).filter((s): s is number => s !== null);
  const learningQuiz = practiceHistory.filter(e => e.typeLabel === "Ôn tập bài học");
  const selfPractice = practiceHistory.filter(e => e.typeLabel !== "Ôn tập bài học");
  const avg = (rows: ProfileHistoryEntry[]) => {
    const scores = rows.map(e => e.score).filter((v): v is number => v !== null);
    return scores.length ? Math.round((scores.reduce((a,b)=>a+b,0)/scores.length)*10)/10 : null;
  };
  const attendanceRows: any[] = [];
  for (const session of input.sessions || []) {
    if (["cancelled","canceled","draft"].includes(String(session?.status || "").toLowerCase())) continue;
    const participants = Array.isArray(session?.participants) ? session.participants : session?.myParticipant ? [session.myParticipant] : [];
    for (const participant of participants) {
      if (String(participant?.userId || participant?.learnerId || "") === userId) attendanceRows.push({ ...participant, sessionStatus: session.status });
    }
  }
  const attendance = {
    present: attendanceRows.filter(r => r.attendanceStatus === "present").length,
    absent: attendanceRows.filter(r => r.attendanceStatus === "absent").length,
    excused: attendanceRows.filter(r => r.attendanceStatus === "excused").length,
    pending: attendanceRows.filter(r => !["present","absent","excused"].includes(String(r.attendanceStatus || ""))).length,
    total: attendanceRows.length,
    rate: attendanceRows.length ? Math.round((attendanceRows.filter(r => r.attendanceStatus === "present").length / attendanceRows.length) * 1000) / 10 : null,
    makeupPending: attendanceRows.filter(r => ["absent","excused"].includes(String(r.attendanceStatus || "")) && r.completionStatus !== "completed").length,
    unavailable: Boolean(input.unavailable?.includes("attendance"))
  };
  const suggestions: LearnerProfile["suggestions"] = [];
  const overdueTask = tasks.find(t => t.required && t.deadline && Date.parse(t.deadline) < now && !["completed","equivalent","exempt"].includes(t.status));
  if (overdueTask) suggestions.push({ id: `overdue:${overdueTask.id}`, title: `Hoàn thành nhiệm vụ quá hạn: ${overdueTask.title}`, evidence: `Hạn ${formatViDate(overdueTask.deadline) || "Chưa ghi"}`, action: "learning", assignmentId: overdueTask.id });
  const openRemediation = remediation.find(r => !["completed","equivalent","exempt"].includes(r.status));
  if (openRemediation) suggestions.push({ id: `remediation:${openRemediation.id}`, title: `Ôn tập khắc phục: ${openRemediation.title}`, evidence: openRemediation.deadline ? `Hạn ${formatViDate(openRemediation.deadline) || "Chưa ghi"}` : "Nhiệm vụ đang mở", action: "quiz", assignmentId: openRemediation.id });
  if (attendance.makeupPending > 0) suggestions.push({ id: "makeup", title: "Hoàn thành học bù buổi tập trung", evidence: `${attendance.makeupPending} buổi vắng/có phép chưa hoàn thành học bù`, action: "learning" });
  const returnedReflection = reflections.find(r => r.status === "returned");
  if (returnedReflection) suggestions.push({ id: `reflection:${returnedReflection.id}`, title: `Bổ sung bài thu hoạch: ${returnedReflection.topicTitle}`, evidence: returnedReflection.instructorComment || "Bài thu hoạch được trả lại bổ sung", action: "learning" });
  if (weakTopics[0]) suggestions.push({ id: `weak:${weakTopics[0].topicId || weakTopics[0].topicTitle}`, title: `Ôn lại: ${weakTopics[0].topicTitle}`, evidence: weakTopics[0].evidence, action: "quiz", topicId: weakTopics[0].topicId || undefined });
  if (officialResults[0] && officialResults[0].passed === false && !openRemediation) suggestions.push({ id: "official-fail", title: "Ôn nội dung còn yếu và chờ nhiệm vụ khắc phục", evidence: `Kết quả chính thức gần nhất ${formatViScore(officialResults[0].score)}`, action: "quiz" });
  return {
    generatedAt: input.generatedAt || new Date().toISOString(),
    source: input.source || "backend",
    partial: Boolean(input.unavailable?.length),
    unavailable: input.unavailable || [],
    activeOfficialExam: (input.examAttempts || []).some(e =>
      e && String(e.userId || e.learnerId || "") === userId && e.status === "in_progress" && resolveAttemptKind(e, exams) === "official"),
    tasks,
    progress: {
      requiredCompleted, requiredTotal, requiredPercent: pct(requiredCompleted, requiredTotal),
      dueCompleted, dueTotal: dueTasks.length, duePercent: pct(dueCompleted, dueTasks.length),
      completedTopics: progressRows.filter(p => p.status === "completed").length,
      inProgressTopics: progressRows.filter(p => p.status === "in_progress").length,
      needReviewTopics: progressRows.filter(p => p.status === "need_review" || p.needReview).length,
      note: requiredTotal > 0
        ? `Hoàn thành ${requiredCompleted}/${requiredTotal} nhiệm vụ/chuyên đề bắt buộc${dueTasks.length ? `; đến hạn ${dueCompleted}/${dueTasks.length}` : ""}. Tiến độ học tập tách riêng khỏi kết quả kiểm tra.`
        : "Chưa có nhiệm vụ bắt buộc được giao nên chưa tính tỷ lệ hoàn thành."
    },
    practiceHistory, mockResults, officialResults,
    summary: {
      practiceCount: practiceHistory.length,
      practiceAverage: practiceScores.length
        ? Math.round((practiceScores.reduce((a, b) => a + b, 0) / practiceScores.length) * 10) / 10 : null,
      learningQuizCount: learningQuiz.length, learningQuizAverage: avg(learningQuiz),
      selfPracticeCount: selfPractice.length, selfPracticeAverage: avg(selfPractice),
      mockCount: mockResults.length, mockAverage: avg(mockResults), latestMock: mockResults[0] || null,
      officialCount: officialResults.length,
      officialPassed: officialResults.filter(e => e.passed === true).length,
      ...(() => { const all = summarizeOfficialEntries(officialResults);
        const w = last30DaysWindow(new Date(now));
        return { officialAverage: all.average, officialPassRate: all.passRate,
          officialClassification: all.classification,
          officialLast30Days: summarizeOfficialEntries(officialResults, w) }; })(),
      latestPractice: practiceHistory[0] || null, latestOfficial: officialResults[0] || null
    },
    reflections, weakTopics, remediation, retests, achievements,
    achievementNote: "Chỉ hiển thị thành tích đã biểu dương/công bố. Quyền truy cập học liệu/tính năng không phải thành tích.",
    attendance, suggestions
  };
}

/** Xếp hạng chỉ dành cho người đã có kết quả đủ điều kiện; không xếp hạng âm/không đạt. */
export function qualifiedRanking<T extends { points?: number; attempts?: number; score?: number }>(rows: T[]): T[] {
  return rows.filter(r => {
    const attempts = finite((r as any).attempts ?? (r as any).attemptsUsed ?? (r as any).count);
    const score = finite((r as any).points ?? (r as any).score ?? (r as any).pct);
    return score !== null && score > 0 && (attempts === null || attempts > 0);
  });
}

/**
 * Chuẩn hóa hồ sơ nhận từ endpoint tổng hợp theo chính danh sách chi tiết
 * của nó, đồng thời bổ sung attempts máy chủ đã tải ở màn hình. Summary cũ
 * từ máy chủ không được phép nói "chưa có" khi lịch sử chi tiết đã có;
 * dòng aggregate không attemptId vẫn không bị biến thành một lượt giả.
 */
export function reconcileLearnerProfile(
  profile: LearnerProfile,
  fallback: LearnerProfileInput,
): LearnerProfile {
  const extra = buildLearnerProfile({
    ...fallback,
    userId: fallback.userId,
    unavailable: [],
  });
  const mergeEntries = (base: ProfileHistoryEntry[] = [], add: ProfileHistoryEntry[] = []) => {
    const seen = new Set<string>();
    return [...base, ...add]
      .filter(entry => {
        const keys = [
          entry.id ? `id:${entry.kind}:${entry.id}` : "",
          entry.submittedAt
            ? `biz:${entry.kind}:${entry.title}:${entry.submittedAt}:${entry.score ?? ""}:${entry.correct ?? ""}/${entry.total ?? ""}`
            : "",
        ].filter(Boolean);
        if (keys.some(key => seen.has(key))) return false;
        keys.forEach(key => seen.add(key));
        return true;
      })
      .sort(byDateDesc);
  };

  profile.practiceHistory = mergeEntries(profile.practiceHistory || [], extra.practiceHistory);
  profile.mockResults = mergeEntries(profile.mockResults || [], extra.mockResults);
  profile.officialResults = mergeEntries(profile.officialResults || [], extra.officialResults);
  if (!profile.tasks?.length && extra.tasks.length) profile.tasks = extra.tasks;
  if (!profile.reflections?.length && extra.reflections.length) profile.reflections = extra.reflections;
  if (!profile.remediation?.length && extra.remediation.length) profile.remediation = extra.remediation;
  if (!profile.retests?.length && extra.retests.length) profile.retests = extra.retests;
  if (!profile.achievements?.length && extra.achievements.length) profile.achievements = extra.achievements;
  if (!profile.weakTopics?.length && extra.weakTopics.length) profile.weakTopics = extra.weakTopics;

  const avgEntries = (rows: ProfileHistoryEntry[]) => {
    const scores = rows.map(row => row.score).filter((value): value is number => value !== null);
    return scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;
  };
  const learningQuiz = profile.practiceHistory.filter(row => row.typeLabel === "Ôn tập bài học");
  const selfPractice = profile.practiceHistory.filter(row => row.typeLabel !== "Ôn tập bài học");
  const official = summarizeOfficialEntries(profile.officialResults);
  profile.summary = {
    ...(profile.summary || extra.summary),
    practiceCount: profile.practiceHistory.length,
    practiceAverage: avgEntries(profile.practiceHistory),
    learningQuizCount: learningQuiz.length,
    learningQuizAverage: avgEntries(learningQuiz),
    selfPracticeCount: selfPractice.length,
    selfPracticeAverage: avgEntries(selfPractice),
    mockCount: profile.mockResults.length,
    mockAverage: avgEntries(profile.mockResults),
    latestMock: profile.mockResults[0] || null,
    officialCount: profile.officialResults.length,
    officialPassed: profile.officialResults.filter(row => row.passed === true).length,
    officialAverage: official.average,
    officialPassRate: official.passRate,
    officialClassification: official.classification,
    officialLast30Days: summarizeOfficialEntries(profile.officialResults, last30DaysWindow()),
    latestPractice: profile.practiceHistory[0] || null,
    latestOfficial: profile.officialResults[0] || null,
  };

  const hasDetail = Boolean(
    profile.tasks?.length || profile.practiceHistory.length || profile.mockResults.length
    || profile.officialResults.length || profile.reflections?.length || profile.remediation?.length
    || profile.achievements?.length,
  );
  profile.unavailable = [...new Set(profile.unavailable || [])].filter(label => {
    if (label === "hồ sơ máy chủ" && hasDetail) return false;
    if (label === "kết quả kiểm tra" && (profile.officialResults.length || profile.mockResults.length)) return false;
    if (label === "nhiệm vụ học tập" && profile.tasks?.length) return false;
    if (label === "bài thu hoạch/nhận xét" && profile.reflections?.length) return false;
    if (label === "thành tích đã công bố" && profile.achievements?.length) return false;
    if (label === "lịch sử tự luyện" && profile.practiceHistory.length) return false;
    return true;
  });
  profile.partial = profile.unavailable.length > 0;
  profile.attendance = profile.attendance || extra.attendance;
  profile.suggestions = profile.suggestions || [];
  return profile;
}
