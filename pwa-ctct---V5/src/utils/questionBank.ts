// WP-03 QB-01..04 / EXAM-01..04 shared rules.
// One definition for Express (server.ts), the client services and the
// behavioral tests; the Apps Script TEST + Production sources mirror the
// same rules in qbExam* helpers (scripts/wp03-qb-exam.test.mts extracts and
// exercises both mirrors).
import { classifyOfficialScore, roundScore } from "./assessment";

export type QuestionBankStatus = "draft" | "approved" | "published" | "retired";
export type QuestionAssessmentType = "review" | "mock" | "official";
export const QUESTION_BANK_STATUSES: QuestionBankStatus[] = ["draft", "approved", "published", "retired"];
export const QUESTION_TYPES = ["single", "multiple", "true_false", "scenario"] as const;
export const QUESTION_DIFFICULTIES = ["Dễ", "Trung bình", "Khó"] as const;

/** Legacy rows written before the bank lifecycle existed carry no status
 *  (Express/Supabase seed) or Status='active' (Apps Script). They were
 *  already in service, so they read as published; every question created
 *  through the bank API starts as an explicit draft instead. */
export function normalizeBankStatus(value: unknown): QuestionBankStatus {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "" || raw === "active") return "published";
  if ((QUESTION_BANK_STATUSES as string[]).includes(raw)) return raw as QuestionBankStatus;
  return "draft";
}

/** Bank-list status filter. "approved" (Đã duyệt) is a stage, not the final
 *  resting state: an approved question is normally published right after
 *  (and legacy in-service rows read as published), so filtering Đã duyệt
 *  must return both approved-awaiting-publication and already-published
 *  questions — an exact match made the filter look broken (empty) while
 *  approved questions existed under Đã công bố. Every other filter value
 *  stays an exact match; the lifecycle itself is unchanged. */
export function matchesQuestionBankStatusFilter(status: unknown, filter: unknown): boolean {
  const wanted = String(filter || "").trim().toLowerCase();
  if (!wanted) return true;
  const current = normalizeBankStatus(status);
  if (wanted === "approved") return current === "approved" || current === "published";
  return current === normalizeBankStatus(wanted);
}

export interface QuestionBankInput {
  id?: string;
  topicId?: string;
  type?: string;
  questionText?: string;
  options?: unknown;
  correctAnswers?: unknown;
  explanation?: string;
  difficulty?: string;
  reference?: string;
  source?: string;
  tags?: unknown;
  lessonId?: string;
  lessonTitle?: string;
  topicTitle?: string;
  versionLabel?: string;
  assessmentTypes?: unknown;
  bankStatus?: string;
  status?: string;
}

const text = (v: unknown) => String(v ?? "").trim();
const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(item => text(item)).filter(Boolean) : [];

/** QB-01 validation. Drafts may be incomplete while being composed, but the
 *  structural rules (options/answers/type) and a confirmed explanation
 *  always hold (phase0203: creating a question with an empty explanation
 *  is a 400, never a stored draft); approving or publishing additionally
 *  requires the full bank record: lesson, source, version and assessment
 *  classification. Returns stable issue codes, empty when valid. */
export function questionBankValidationIssues(
  input: QuestionBankInput,
  opts: { complete?: boolean } = {},
): string[] {
  const q = input || {};
  const issues: string[] = [];
  const options = Array.isArray(q.options) ? q.options.map(item => text(item)) : [];
  const correct = Array.isArray(q.correctAnswers) ? q.correctAnswers : [];
  if (!text(q.topicId)) issues.push("TOPIC_REQUIRED");
  if (!text(q.questionText)) issues.push("QUESTION_TEXT_REQUIRED");
  if (!QUESTION_TYPES.includes(text(q.type || "single") as any)) issues.push("QUESTION_TYPE_INVALID");
  if (options.length < 2 || options.some(option => !option)) issues.push("OPTIONS_INVALID");
  if (new Set(options.map(option => option.toLowerCase())).size !== options.length)
    issues.push("OPTIONS_DUPLICATED");
  if (!correct.length || correct.some(v => !Number.isInteger(v) || (v as number) < 0 || (v as number) >= options.length))
    issues.push("CORRECT_ANSWERS_INVALID");
  if (new Set(correct).size !== correct.length) issues.push("CORRECT_ANSWERS_DUPLICATED");
  const type = text(q.type || "single");
  if ((type === "single" || type === "true_false") && correct.length > 1)
    issues.push("SINGLE_ANSWER_REQUIRED");
  if (type === "true_false" && options.length !== 2) issues.push("TRUE_FALSE_OPTIONS_INVALID");
  if (q.difficulty !== undefined && text(q.difficulty) &&
      !QUESTION_DIFFICULTIES.includes(text(q.difficulty) as any))
    issues.push("DIFFICULTY_INVALID");
  const assessmentTypes = stringList(q.assessmentTypes);
  if (assessmentTypes.some(t => !["review", "mock", "official"].includes(t)))
    issues.push("ASSESSMENT_TYPES_INVALID");
  if (!text(q.explanation)) issues.push("EXPLANATION_REQUIRED");
  if (opts.complete) {
    if (!text(q.lessonId) && !text(q.lessonTitle)) issues.push("LESSON_REQUIRED");
    if (!text(q.source) && !text(q.reference)) issues.push("SOURCE_REQUIRED");
    if (!text(q.versionLabel)) issues.push("VERSION_REQUIRED");
    if (!assessmentTypes.length) issues.push("ASSESSMENT_TYPES_REQUIRED");
  }
  return issues;
}

export function normalizeQuestionBankInput(input: QuestionBankInput) {
  const q = input || {};
  return {
    id: text(q.id),
    topicId: text(q.topicId),
    type: text(q.type || "single"),
    questionText: text(q.questionText),
    options: Array.isArray(q.options) ? q.options.map(item => text(item)) : [],
    correctAnswers: Array.isArray(q.correctAnswers)
      ? [...new Set(q.correctAnswers.map(Number))].sort((a, b) => a - b)
      : [],
    explanation: text(q.explanation),
    difficulty: text(q.difficulty) || "Trung bình",
    reference: text(q.reference) || text(q.source),
    source: text(q.source) || text(q.reference),
    tags: stringList(q.tags),
    lessonId: text(q.lessonId),
    lessonTitle: text(q.lessonTitle),
    topicTitle: text(q.topicTitle),
    versionLabel: text(q.versionLabel),
    assessmentTypes: stringList(q.assessmentTypes) as QuestionAssessmentType[],
    bankStatus: normalizeBankStatus(q.bankStatus ?? q.status),
  };
}

/** QB-02 lifecycle: draft -> approved -> published -> retired, with
 *  approved -> draft as the return path. Retired is terminal; published
 *  content is never edited in place (retire, then compose a new draft). */
export const QUESTION_BANK_TRANSITIONS: Record<QuestionBankStatus, QuestionBankStatus[]> = {
  draft: ["approved"],
  approved: ["draft", "published"],
  published: ["retired"],
  retired: [],
};

export function questionBankTransitionError(
  from: unknown,
  to: unknown,
  question?: QuestionBankInput,
): string | null {
  const current = normalizeBankStatus(from);
  const next = text(to).toLowerCase() as QuestionBankStatus;
  if (!QUESTION_BANK_STATUSES.includes(next)) return "QUESTION_STATUS_INVALID";
  if (next === current) return null; // idempotent retry of the same state
  if (!QUESTION_BANK_TRANSITIONS[current].includes(next)) return "QUESTION_TRANSITION_INVALID";
  if ((next === "approved" || next === "published") && question) {
    const issues = questionBankValidationIssues(question, { complete: true });
    if (issues.length) return `QUESTION_INCOMPLETE:${issues.join(",")}`;
  }
  return null;
}

/** Content edits are allowed only while drafting. Approved/published/
 *  retired questions are locked so a live exam snapshot can never drift. */
export function questionBankEditError(status: unknown): string | null {
  return normalizeBankStatus(status) === "draft" ? null : "QUESTION_LOCKED";
}

/** QB-04 pagination: banks larger than one page are served page by page
 *  with exact totals; pageSize is clamped to 1..100, page into range. */
export function paginateQuestionBank<T>(items: T[], page?: unknown, pageSize?: unknown) {
  const total = (items || []).length;
  const size = Math.min(100, Math.max(1, Math.floor(Number(pageSize)) || 50));
  const totalPages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(totalPages, Math.max(1, Math.floor(Number(page)) || 1));
  return {
    items: (items || []).slice((current - 1) * size, current * size),
    total,
    pagination: { page: current, pageSize: size, total, totalPages },
  };
}

/** Questions an exam may draw from: published bank rows of the exam topics
 *  classified for that assessment type. Unclassified legacy rows (no
 *  assessmentTypes recorded) stay eligible; classified rows must match. */
export function eligibleExamQuestions<T extends Record<string, any>>(
  questions: T[],
  exam: { topicIds?: string[]; assessmentType?: string; questionCount?: number },
): T[] {
  const type = exam?.assessmentType === "mock" ? "mock" : "official";
  const topics = new Set((exam?.topicIds || []).map(String));
  const seen = new Set<string>();
  return (questions || []).filter(q => {
    const id = String(q?.id || "");
    if (!id || seen.has(id)) return false;
    if (topics.size && !topics.has(String(q.topicId || ""))) return false;
    if (normalizeBankStatus(q.bankStatus ?? q.status) !== "published") return false;
    const types = stringList(q.assessmentTypes);
    if (types.length && !types.includes(type)) return false;
    if (questionBankValidationIssues(q, { complete: false })
      .some(issue => issue !== "EXPLANATION_REQUIRED")) return false;
    seen.add(id);
    return true;
  });
}

/** EXAM-03 snapshot: the exact served set, frozen at start. Correct answers
 *  and explanations stay server-side; the learner view redacts them. */
export interface ExamQuestionSnapshot {
  id: string;
  topicId: string;
  type: string;
  questionText: string;
  options: string[];
  correctAnswers: number[];
  explanation: string;
  difficulty: string;
  reference: string;
  source: string;
  lessonId: string;
  lessonTitle: string;
  topicTitle: string;
  versionLabel: string;
  assessmentTypes: string[];
  tags: string[];
}

export function snapshotExamQuestions(questions: any[]): ExamQuestionSnapshot[] {
  return (questions || []).map(q => {
    const n = normalizeQuestionBankInput(q);
    return { ...n, id: String(q.id) };
  });
}

export function redactSnapshotForLearner(snapshot: ExamQuestionSnapshot[]) {
  return (snapshot || []).map(q => {
    const { correctAnswers, explanation, ...safe } = q as any;
    return { ...safe, correctAnswers: [] as number[], explanation: "" };
  });
}

export function validSnapshotAnswers(answers: unknown, snapshot: ExamQuestionSnapshot[]): boolean {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return false;
  const byId = new Map((snapshot || []).map(q => [q.id, q]));
  return Object.entries(answers as Record<string, unknown>).every(([id, value]) => {
    const q = byId.get(id);
    return Boolean(q) && Array.isArray(value) && new Set(value).size === value.length &&
      value.every(v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < q!.options.length);
  });
}

/** EXAM-02 backend grading against the snapshot only. Any score/count the
 *  client sends is ignored by callers; this is the single grading rule. */
export function gradeExamSnapshot(
  snapshot: ExamQuestionSnapshot[],
  answers: Record<string, number[]> = {},
) {
  let correct = 0, skip = 0;
  const detail = (snapshot || []).map(q => {
    const selected = Array.isArray(answers?.[q.id]) ? answers[q.id] : [];
    if (!selected.length) skip++;
    const ok = selected.length === q.correctAnswers.length &&
      q.correctAnswers.every(v => selected.includes(v));
    if (ok) correct++;
    return { questionId: q.id, selectedAnswers: selected, isCorrect: ok };
  });
  const total = (snapshot || []).length;
  const score = total ? roundScore(correct / total * 10) : 0;
  return {
    correct, wrong: total - correct - skip, skip, total, score,
    pct: total ? Math.round(correct / total * 100) : 0,
    classification: classifyOfficialScore(score),
    passed: score >= 5,
    detail,
  };
}

/** EXAM-04 idempotent submit decision: a retry of the same attempt (same
 *  owner, same answers) returns the recorded result; a different payload
 *  under a submitted attempt, or another owner's attempt id, conflicts. */
export function examSubmitDecision(
  existing: { userId?: string; status?: string; answers?: Record<string, number[]> } | null | undefined,
  userId: string,
  answers: Record<string, number[]>,
): "create" | "idempotent" | "conflict" | "owner-conflict" {
  if (!existing) return "create";
  if (String(existing.userId || "") !== String(userId)) return "owner-conflict";
  if (!["submitted", "graded", "reviewed"].includes(String(existing.status || ""))) return "create";
  const norm = (value: Record<string, number[]> = {}) =>
    JSON.stringify(Object.keys(value).sort().map(id => [id, [...(value[id] || [])].sort((a, b) => a - b)]));
  return norm(existing.answers || {}) === norm(answers || {}) ? "idempotent" : "conflict";
}
