// R13/R14 learner logic: pure helpers so home priority, reflection state and
// completion conditions are testable without rendering. Backend records stay
// the official source; nothing here reads or writes localStorage.

export type ReflectionState = "none" | "submitted" | "reviewed" | "returned";

export const REFLECTION_LABELS: Record<ReflectionState, string> = {
  none: "Chưa nộp bài thu hoạch",
  submitted: "Đã nộp — chờ cán bộ duyệt",
  reviewed: "Đã được duyệt",
  returned: "Cần bổ sung theo nhận xét"
};

export function reflectionState(record: any): ReflectionState {
  const status = String(record?.status || record?.payload?.status || "");
  if (status === "reviewed") return "reviewed";
  if (status === "returned") return "returned";
  if (status === "submitted") return "submitted";
  return record ? "submitted" : "none";
}

/** Deterministic id: resubmitting the same topic updates one record instead
 *  of creating duplicates (backend also rejects identical content). */
export function reflectionRecordId(userId: string, topicId: string, assignmentId?: string): string {
  const clean = (v: string) => String(v || "").replace(/[^A-Za-z0-9_-]/g, "_");
  return `reflection_${clean(userId)}_${clean(assignmentId || topicId)}`;
}

/** Latest reflection of this learner for a topic (by assignment when known). */
export function pickReflection(records: any[], userId: string, topicId: string, assignmentId?: string): any | null {
  const mine = (records || []).filter(r =>
    r?.type === "reflection" && !r.deletedAt &&
    (r.learnerId === userId || r.payload?.userId === userId) &&
    String(r.payload?.topicId || "") === String(topicId));
  if (!mine.length) return null;
  const sorted = [...mine].sort((a, b) =>
    String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
  if (assignmentId) {
    const linked = sorted.find(r => String(r.payload?.assignmentId || "") === String(assignmentId));
    if (linked) return linked;
  }
  return sorted[0];
}

export interface CompletionCheck {
  reflectionDone: boolean;
  quizRequired: boolean;
  quizPassed: boolean;
  complete: boolean;
  missing: string[];
}

/** Completion is evidence-based: submitted consolidation/reflection plus a
 *  passed review quiz when the lesson has one. Opening the lesson, logging
 *  in or elapsed time never completes it. */
export function completionCheck(input: {
  reflection: ReflectionState;
  hasQuiz: boolean;
  bestQuizScore: number | null;
  passScore?: number;
  reflectionRequired?: boolean;
  reflectionReviewRequired?: boolean;
}): CompletionCheck {
  const passScore = input.passScore ?? 6;
  const reflectionRequired=input.reflectionRequired!==false;const reviewRequired=reflectionRequired&&input.reflectionReviewRequired!==false;const reflectionDone=!reflectionRequired||(reviewRequired?input.reflection==="reviewed":input.reflection==="submitted"||input.reflection==="reviewed");
  const quizPassed = !input.hasQuiz ||
    (input.bestQuizScore !== null && input.bestQuizScore >= passScore);
  const missing: string[] = [];
  if (!reflectionDone) missing.push(input.reflection === "returned"
    ? "bổ sung bài thu hoạch theo nhận xét và nộp lại"
    : input.reflection==="submitted"&&reviewRequired?"chờ cán bộ duyệt bài thu hoạch":"nộp bài thu hoạch/củng cố");
  if (input.hasQuiz && !quizPassed) missing.push(`đạt bài tự kiểm tra từ ${passScore}/10`);
  return {
    reflectionDone,
    quizRequired: input.hasQuiz,
    quizPassed,
    complete: reflectionDone && quizPassed,
    missing
  };
}

const normTitle=(v:any)=>String(v||"").trim().toLocaleLowerCase("vi").replace(/\s+/g," ");
/** Server SSOT for a lesson self-check: quiz attempts first, plus the
 * server-stored review pack (legacy material attempts were rejected by the
 * question-bank check while their review pack persisted, so profile showed
 * 6/10 but the lesson said "chưa làm"). Legacy packs match by exact title. */
export function bestLessonQuizScore(input:{attempts:any[];reviews:any[];userId:string;topicId:string;topicTitle?:string}):number|null{
 const scores:number[]=[];
 for(const a of input.attempts||[]) if((a.userId||a.user_id||a.UserID)===input.userId&&String(a.topicId||a.topic_id||a.TopicID||"")===input.topicId&&String(a.status||a.Status||"submitted").toLowerCase()==="submitted"&&Number.isFinite(Number(a.score??a.Score)))scores.push(Number(a.score??a.Score));
 for(const r of input.reviews||[]){const type=String(r.sourceType||r.SourceType||"");const topic=String(r.topicId||r.TopicID||"");const title=normTitle(r.title||r.Title);if(type==="learningQuiz"&&(topic===input.topicId||(!topic&&input.topicTitle&&title===normTitle(input.topicTitle)))&&Number.isFinite(Number(r.score??r.Score))&&Number(r.total??r.Total)>0&&Number(r.correct??r.Correct)+Number(r.wrong??r.Wrong)+Number((r.skip??r.Skip)||0)===Number(r.total??r.Total))scores.push(Number(r.score??r.Score));}
 return scores.length?Math.max(...scores):null;
}
export function deriveLessonCompleted(input:{progressStatus?:string;reflection:ReflectionState;bestQuizScore:number|null;hasQuiz:boolean;reflectionRequired?:boolean;reflectionReviewRequired?:boolean}):boolean{
 return String(input.progressStatus||"").toUpperCase()==="COMPLETED"||completionCheck({reflection:input.reflection,hasQuiz:input.hasQuiz,bestQuizScore:input.bestQuizScore,reflectionRequired:input.reflectionRequired,reflectionReviewRequired:input.reflectionReviewRequired}).complete;
}
const DONE_STATUSES = ["completed", "equivalent", "exempt"];
export const isAssignmentDone = (a: any) => DONE_STATUSES.includes(String(a?.participantStatus || a?.status || ""));

export interface TodayTask {
  kind: "assignment" | "remediation" | "exam" | "topic" | "review" | "done";
  title: string;
  detail: string;
  badge: string;
  topicId?: string;
  assignmentId?: string;
  examId?: string;
  overdue: boolean;
}

const dateLabel = (v?: string) => {
  const d = v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleDateString("vi-VN") : "";
};
const deadlineTime = (a: any) => {
  const t = Date.parse(a?.effectiveDeadline || a?.deadline || a?.deferredUntil || "");
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
};

/**
 * "Hôm nay tôi phải làm gì?" — one ranked list, no duplicates:
 * overdue mandatory assignment → remediation due → mandatory due soonest →
 * active official exam not yet submitted → in-progress/need-review lesson →
 * next self-study lesson. A topic already covered by an assignment never
 * reappears as a separate topic task.
 */
export function rankTodayTasks(input: {
  assignments: any[];
  topics: any[];
  progressByTopic: Map<string, any> | Record<string, any>;
  exams?: any[];
  submittedExamIds?: Set<string>;
  now?: number;
}): TodayTask[] {
  const now = input.now ?? Date.now();
  const progressOf = (topicId: string) =>
    input.progressByTopic instanceof Map ? input.progressByTopic.get(topicId) : input.progressByTopic[topicId];
  const topicById = new Map((input.topics || []).map(t => [t.id, t]));
  const tasks: TodayTask[] = [];
  const coveredTopics = new Set<string>();

  const open = (input.assignments || [])
    .filter(a => a && !isAssignmentDone(a) && String(a.participantStatus || "") !== "deferred")
    .sort((a, b) => deadlineTime(a) - deadlineTime(b));
  const rank = (a: any) => {
    const overdue = deadlineTime(a) < now || a.participantStatus === "overdue";
    if (a.required && overdue) return 0;
    if (a.remediation) return 1;
    if (a.required) return 2;
    return 3;
  };
  for (const a of [...open].sort((x, y) => rank(x) - rank(y) || deadlineTime(x) - deadlineTime(y))) {
    const topic = topicById.get(a.topicId);
    if (a.topicId) coveredTopics.add(a.topicId);
    const overdue = deadlineTime(a) < now || a.participantStatus === "overdue";
    tasks.push({
      kind: a.remediation ? "remediation" : "assignment",
      title: a.topicTitle || topic?.title || "Bài học được giao",
      detail: [
        a.remediation ? "Ôn tập củng cố" : a.required ? "Nhiệm vụ bắt buộc được giao" : "Nhiệm vụ được giao",
        a.deadline || a.effectiveDeadline ? `Hạn ${dateLabel(a.effectiveDeadline || a.deadline)}` : "",
        a.participantStatus === "in_progress" ? "Đang thực hiện" : "Chưa bắt đầu"
      ].filter(Boolean).join(" · "),
      badge: overdue ? "Quá hạn" : a.remediation ? "Củng cố" : a.required ? "Bắt buộc" : "Được giao",
      topicId: a.topicId,
      assignmentId: a.id,
      overdue
    });
  }

  for (const exam of input.exams || []) {
    if (exam.bankMode === "mock" || exam.status !== "active") continue;
    if (input.submittedExamIds?.has(exam.id) || (exam.bankId && input.submittedExamIds?.has(exam.bankId))) continue;
    tasks.push({
      kind: "exam",
      title: exam.title,
      detail: `Kiểm tra chính thức đang diễn ra · ${exam.durationMinutes} phút · Hạn ${dateLabel(exam.endDate)}`,
      badge: "Kiểm tra",
      examId: exam.id,
      overdue: false
    });
  }

  const statusOf = (t: any) => String(progressOf(t.id)?.status || "NOT_STARTED").toUpperCase();
  const topicTasks = (input.topics || []).filter(t => !coveredTopics.has(t.id));
  const pick = (pred: (t: any) => boolean) => topicTasks.find(pred);
  const ordered: Array<[any, TodayTask["kind"], string]> = [
    [pick(t => t.required && statusOf(t) === "NEED_REVIEW"), "review", "Cần ôn lại"],
    [pick(t => t.required && statusOf(t) === "IN_PROGRESS"), "topic", "Tiếp tục học"],
    [pick(t => t.required && statusOf(t) !== "COMPLETED"), "topic", "Bắt buộc"],
    [pick(t => statusOf(t) === "NEED_REVIEW"), "review", "Cần ôn lại"],
    [pick(t => statusOf(t) === "IN_PROGRESS"), "topic", "Tiếp tục học"],
    [pick(t => statusOf(t) !== "COMPLETED"), "topic", "Tự học"]
  ];
  const seenTopic = new Set<string>();
  for (const [topic, kind, badge] of ordered) {
    if (!topic || seenTopic.has(topic.id)) continue;
    seenTopic.add(topic.id);
    const overdue = Boolean(topic.deadline) && Date.parse(topic.deadline) < now && statusOf(topic) !== "COMPLETED";
    tasks.push({
      kind,
      title: topic.title,
      detail: [
        topic.required ? "Bài bắt buộc" : "Bài tự học",
        topic.estimatedMinutes ? `${topic.estimatedMinutes} phút` : "",
        topic.deadline ? `Hạn ${dateLabel(topic.deadline)}` : "",
        statusOf(topic) === "IN_PROGRESS" && typeof progressOf(topic.id)?.progressPercent === "number"
          ? `Tiến độ ${progressOf(topic.id).progressPercent}%` : ""
      ].filter(Boolean).join(" · "),
      badge: overdue ? "Quá hạn" : badge,
      topicId: topic.id,
      overdue
    });
  }
  return tasks;
}

/** Real required-task progress: assignments when assigned, else required
 *  topics. Always numerator/denominator, never a login/time metric. */
export function requiredProgress(input: {
  assignments: any[];
  topics: any[];
  progressByTopic: Map<string, any> | Record<string, any>;
}): { done: number; total: number; percent: number | null; basis: "assignment" | "topic" } {
  const requiredAssignments = (input.assignments || []).filter(a => a?.required && a.participantStatus !== "exempt");
  if (requiredAssignments.length) {
    const done = requiredAssignments.filter(a => ["completed", "equivalent"].includes(String(a.participantStatus || ""))).length;
    return { done, total: requiredAssignments.length, percent: done / requiredAssignments.length * 100, basis: "assignment" };
  }
  const requiredTopics = (input.topics || []).filter(t => t.required);
  const progressOf = (topicId: string) =>
    input.progressByTopic instanceof Map ? input.progressByTopic.get(topicId) : input.progressByTopic[topicId];
  const done = requiredTopics.filter(t => String(progressOf(t.id)?.status || "").toUpperCase() === "COMPLETED").length;
  return {
    done,
    total: requiredTopics.length,
    percent: requiredTopics.length ? done / requiredTopics.length * 100 : null,
    basis: "topic"
  };
}
