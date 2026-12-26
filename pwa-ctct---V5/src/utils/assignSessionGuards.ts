// WP-03 batch 2 — ASSIGN + centralized SESSION backend guards.
// Shared by Express (server.ts); mirrored in Apps Script as
// wp03AssignSessionAssert_ (TEST + Production source). Pure functions:
// callers load records/recipients, guards decide, callers persist.
export class AssignSessionError extends Error {
  code: string; status: number;
  constructor(code: string, message: string, status = 422) {
    super(message); this.code = code; this.status = status;
  }
}
const fail = (code: string, message: string, status = 422): never => {
  throw new AssignSessionError(code, message, status);
};
const text = (v: any) => String(v ?? "").trim();
const time = (v: any) => { const t = Date.parse(text(v)); return Number.isFinite(t) ? t : NaN; };

export interface PlanLessonTrace {
  planId: string; planVersion: string; planStatus: string;
  lessonId: string; lessonVersion: string; lessonTitle: string;
  topicId: string; planStartsAt?: string; planEndsAt?: string;
}

/** Lesson must be published and belong to an approved/active plan (same unit). */
export function resolvePlanLessonTrace(records: any[], input: any, actor: any = {}): PlanLessonTrace {
  const lessonId = text(input?.lessonId);
  const topicId = text(input?.topicId || input?.targetId);
  const lessons = (records || []).filter((r: any) => r?.type === "lesson");
  let matches = lessonId
    ? lessons.filter((r: any) => r.id === lessonId)
    : lessons.filter((r: any) => r.id === topicId || text(r.payload?.topicId) === topicId);
  if (!matches.length) fail("LESSON_NOT_FOUND", "Không tìm thấy bài giảng cần giao/tổ chức.", 404);
  const published = matches.filter((r: any) => r.status === "published");
  if (!published.length) fail("LESSON_NOT_PUBLISHED", "Chỉ giao/tổ chức bài giảng đã phát hành.");
  if (published.length > 1) fail("LESSON_AMBIGUOUS", "Có nhiều bài giảng đã phát hành cùng chuyên đề; hãy chọn đúng bài giảng (lessonId).", 409);
  const lesson = published[0];
  const planId = text(lesson.payload?.planId);
  if (!planId) fail("PLAN_REQUIRED", "Bài giảng chưa truy vết kế hoạch.");
  if (text(input?.planId) && text(input.planId) !== planId)
    fail("PLAN_LESSON_MISMATCH", "Bài giảng không thuộc kế hoạch đã chọn.", 409);
  const plan = (records || []).find((r: any) => r?.type === "plan" && r.id === planId);
  if (!plan) fail("PLAN_NOT_FOUND", "Không tìm thấy kế hoạch của bài giảng.", 404);
  if (!["approved", "active"].includes(plan.status))
    fail("PLAN_NOT_APPROVED", "Chỉ giao/tổ chức theo kế hoạch đã phê duyệt hoặc đang thực hiện.");
  const actorUnit = text(actor?.organizationName || actor?.unit);
  if (actor?.role !== "admin" && actorUnit && text(plan.unit) && actorUnit !== text(plan.unit))
    fail("PLAN_OUT_OF_SCOPE", "Kế hoạch không thuộc đơn vị của người giao/tổ chức.", 403);
  if (text(lesson.unit) && text(plan.unit) && text(lesson.unit) !== text(plan.unit))
    fail("PLAN_LESSON_MISMATCH", "Bài giảng và kế hoạch khác đơn vị.", 409);
  return {
    planId, planVersion: text(plan.payload?.versionLabel || plan.version || ""),
    planStatus: plan.status, lessonId: lesson.id,
    lessonVersion: text(lesson.payload?.versionLabel || lesson.version || ""),
    lessonTitle: text(lesson.payload?.title), topicId: text(lesson.payload?.topicId) || lesson.id,
    planStartsAt: text(plan.payload?.startsAt) || undefined,
    planEndsAt: text(plan.payload?.endsAt) || undefined,
  };
}

/** Legacy catalog topic (no lesson record yet): assignable for compatibility,
 *  only when caller did not explicitly claim a plan/lesson. Draft/retired
 *  lesson records still block via resolvePlanLessonTrace. */
export function legacyTopicTrace(topic: any): PlanLessonTrace {
  return { planId: "", planVersion: "", planStatus: "legacy", lessonId: "", lessonVersion: "",
    lessonTitle: text(topic?.title), topicId: text(topic?.id) };
}
export const isLegacyTrace = (trace?: PlanLessonTrace | null) => trace?.planStatus === "legacy";

/** Session trace with legacy-topic compatibility: a catalog topic with no
 *  lesson record may host a session only when the caller did not explicitly
 *  claim a lesson/plan and the caller verified the topic exists
 *  (legacyTopic.id === topicId). Explicit lessonId/planId, or any existing
 *  lesson record for the topic (draft/retired/unapproved plan), stays
 *  strict published-lesson-of-approved-plan via resolvePlanLessonTrace. */
export function resolveSessionTrace(records: any[], input: any, actor: any = {}, legacyTopic?: any): PlanLessonTrace {
  try {
    return resolvePlanLessonTrace(records, input, actor);
  } catch (err: any) {
    const topicId = text(input?.topicId || input?.targetId);
    if (err?.code === "LESSON_NOT_FOUND" && !text(input?.lessonId) && !text(input?.planId)
        && topicId && legacyTopic && text(legacyTopic.id) === topicId)
      return legacyTopicTrace(legacyTopic);
    throw err;
  }
}

export function assertAssignDeadline(deadline: any, trace?: PlanLessonTrace | null, now = new Date()): string | undefined {
  if (!text(deadline)) return undefined;
  const d = time(deadline);
  if (!Number.isFinite(d)) fail("DEADLINE_INVALID", "Hạn hoàn thành không hợp lệ.", 400);
  // Legacy backfill may carry an already-due deadline (overdue tracking);
  // plan/lesson assignments must be future-dated.
  if (d <= now.getTime() && !isLegacyTrace(trace)) fail("DEADLINE_PAST", "Hạn hoàn thành phải ở thời gian sau hiện tại.");
  const planEnd = trace?.planEndsAt ? time(trace.planEndsAt) : NaN;
  if (Number.isFinite(planEnd) && d > planEnd)
    fail("DEADLINE_OUTSIDE_PLAN", "Hạn hoàn thành vượt thời gian kế hoạch đã phê duyệt.");
  return new Date(d).toISOString();
}

/** Explicit recipient list: every id must be inside the eligible scope. */
export function assertExplicitRecipients(ids: any, eligibleIds: string[]): string[] | null {
  if (ids == null) return null;
  if (!Array.isArray(ids)) fail("RECIPIENTS_INVALID", "Danh sách người nhận không hợp lệ.", 400);
  const wanted: string[] = Array.from(new Set(ids.map((id: any) => text(id)).filter(Boolean)));
  if (!wanted.length) fail("RECIPIENTS_EMPTY", "Chưa chọn người nhận trong phạm vi.");
  const eligible = new Set(eligibleIds);
  const outside = wanted.filter((id) => !eligible.has(id));
  if (outside.length) fail("RECIPIENT_OUT_OF_SCOPE", `Người nhận ngoài phạm vi quản lý: ${outside.join(", ")}`, 403);
  return wanted;
}

export const operationIdOf = (input: any) => text(input?.operationId || input?.idempotencyKey);
export const operationFingerprint = (parts: any) => JSON.stringify(parts ?? {});
/** Same operation id + same fingerprint = retry; different payload = conflict. */
export function findOperation<T extends Record<string, any>>(existing: T[], operationId: string, fingerprint: string): T | null {
  if (!operationId) return null;
  const hit = (existing || []).find((x: any) =>
    text(x?.operationId) === operationId ||
    (Array.isArray(x?.history) && x.history.some((h: any) => text(h?.operationId) === operationId)));
  if (!hit) return null;
  const stored = text((hit as any).operationFingerprint) ||
    text((hit.history || []).find((h: any) => text(h?.operationId) === operationId)?.operationFingerprint);
  if (stored && fingerprint && stored !== fingerprint)
    fail("OPERATION_CONFLICT", "Mã thao tác đã dùng cho nội dung khác; hãy tải lại trước khi giao/tạo lại.", 409);
  return hit;
}

export function assertSessionCreate(input: any, records: any[], eligibleIds: string[], actor: any = {}, instructorKnown = true, legacyTopic?: any) {
  const scope = text(input?.scope || "all");
  if (!text(input?.title) || !text(input?.place) || !text(input?.instructorName))
    fail("SESSION_INCOMPLETE", "Buổi học cần tên, địa điểm và người giảng.", 400);
  if (!["all", "village", "category", "village_category", "users"].includes(scope))
    fail("SESSION_SCOPE_INVALID", "Phạm vi buổi học không hợp lệ.", 400);
  if (["village", "village_category"].includes(scope) && !text(input?.villageId))
    fail("SESSION_SCOPE_INVALID", "Thiếu thôn/bản của buổi học.", 400);
  if (["category", "village_category"].includes(scope) && !text(input?.militiaCategory))
    fail("SESSION_SCOPE_INVALID", "Thiếu nhóm lực lượng của buổi học.", 400);
  const starts = time(input?.startsAt), ends = time(input?.endsAt);
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts)
    fail("SESSION_TIME_INVALID", "Thời gian buổi học không hợp lệ (kết thúc phải sau bắt đầu).", 400);
  if (text(input?.instructorId) && !instructorKnown)
    fail("INSTRUCTOR_NOT_FOUND", "Người giảng không thuộc danh sách tài khoản quản lý.", 404);
  const trace = resolveSessionTrace(records, input, actor, legacyTopic);
  const planStart = trace.planStartsAt ? time(trace.planStartsAt) : NaN;
  const planEnd = trace.planEndsAt ? time(trace.planEndsAt) : NaN;
  if ((Number.isFinite(planStart) && starts < planStart) || (Number.isFinite(planEnd) && ends > planEnd))
    fail("SESSION_OUTSIDE_PLAN", "Thời gian buổi học ngoài thời gian kế hoạch đã phê duyệt.");
  const explicit = scope === "users"
    ? assertExplicitRecipients(input?.participantUserIds || [], eligibleIds)
    : assertExplicitRecipients(input?.participantUserIds ?? null, eligibleIds);
  return { trace, scope, participantUserIds: explicit };
}

export const SESSION_LIFECYCLE: Record<string, string[]> = {
  draft: ["approved", "cancelled"], approved: ["published", "cancelled"],
  published: ["completed", "cancelled"], completed: [], cancelled: [],
};
export function assertSessionTransition(session: any, next: string, opts: any = {}) {
  const now: Date = opts.now || new Date();
  if (!session) fail("SESSION_NOT_FOUND", "Không tìm thấy buổi học.", 404);
  if (next === session.status) return { idempotent: true };
  if (!(SESSION_LIFECYCLE[session.status] || []).includes(next))
    fail("SESSION_TRANSITION_INVALID", `Không thể chuyển buổi học ${session.status} → ${next}.`, 409);
  if (next === "cancelled" && !text(opts.reason))
    fail("SESSION_CANCEL_REASON_REQUIRED", "Hủy buổi học phải ghi lý do; lịch sử buổi học được giữ nguyên.");
  if (next === "completed" && Number.isFinite(time(session.startsAt)) && now.getTime() < time(session.startsAt))
    fail("SESSION_NOT_STARTED", "Chưa đến thời gian bắt đầu, chưa thể kết thúc buổi học.");
  if (["approved", "published"].includes(next)) {
    // Re-validate the link at approval/publish time: plan may have closed,
    // lesson may have been retired since the draft was created.
    if (!text(session.instructorName) || !text(session.place) ||
        !(time(session.endsAt) > time(session.startsAt)))
      fail("SESSION_INCOMPLETE", "Buổi học thiếu người giảng/địa điểm/thời gian hợp lệ.");
    if (Array.isArray(opts.records))
      resolveSessionTrace(opts.records,
        { lessonId: session.lessonId, topicId: session.topicId, planId: session.planId },
        opts.actor || {}, opts.legacyTopic);
    if (Array.isArray(session.participantUserIds) && !session.participantUserIds.length)
      fail("RECIPIENTS_EMPTY", "Buổi học chưa có người học thuộc phạm vi.");
  }
  return { idempotent: false };
}

/** Learner sees only in-scope published/completed sessions (history kept). */
export function learnerCanSeeSession(session: any, user: any, inScope: (s: any, u: any) => boolean) {
  return ["published", "completed"].includes(session?.status) && inScope(session, user);
}
