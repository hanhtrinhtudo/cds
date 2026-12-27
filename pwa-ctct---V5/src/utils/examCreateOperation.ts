// FIX-01 — exam-create idempotency (shared rules).
// One form attempt keeps a stable exam id + operationId; the backend
// (Apps Script assessment_exam_upsert, mirrored in Express POST /api/exams)
// scopes the operation to actor + action and stores only a SHA-256
// fingerprint of the canonical payload below. Same operation + same
// payload returns the existing exam; same operation + different payload
// is OPERATION_CONFLICT. Pure functions: callers load records and persist.

export const EXAM_CREATE_ACTION = "assessment_exam_upsert";

const text = (v: any) => String(v ?? "").trim();
const list = (v: any): string[] =>
  Array.isArray(v) ? v.map((x) => text(x)).filter(Boolean) : [];
const isoOrEmpty = (v: any): string => {
  const t = Date.parse(text(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
};

/** Canonical material payload of an exam-create request/record. Field
 *  order is part of the fingerprint; the Apps Script mirror
 *  (qbExamCreateFingerprint_) must produce the identical JSON. */
export function canonicalExamCreatePayload(input: any) {
  return {
    action: EXAM_CREATE_ACTION,
    id: text(input?.id),
    title: text(input?.title),
    description: text(input?.description),
    topicIds: list(input?.topicIds),
    durationMinutes: Math.floor(Number(input?.durationMinutes) || 0),
    questionCount: Math.floor(Number(input?.questionCount) || 0),
    assessmentType: input?.assessmentType === "mock" ? "mock" : "official",
    allowReview: input?.allowReview === false ? false : true,
    startDate: isoOrEmpty(input?.startDate),
    endDate: isoOrEmpty(input?.endDate),
    assignmentScope: text(input?.assignmentScope),
    assignedUserIds: list(input?.assignedUserIds),
    assignedVillageIds: list(input?.assignedVillageIds),
    assignedMilitiaCategories: list(input?.assignedMilitiaCategories),
  };
}

export const examCreateFingerprintSource = (input: any): string =>
  JSON.stringify(canonicalExamCreatePayload(input));

export type ExamCreateDecision<T> =
  | { kind: "retry"; exam: T }
  | { kind: "conflict"; exam: T }
  | { kind: "new" };

/**
 * Decide a create request against existing exams, scoped to the actor.
 * `fingerprintHash` is the caller's hash of examCreateFingerprintSource
 * for the incoming payload; `hashSource` recomputes the hash for a stored
 * record whose fingerprint column is missing (legacy/fallback rows), so
 * a retry is still recognised from the record's own material fields.
 */
export function decideExamCreateOperation<T extends Record<string, any>>(
  existing: T[],
  args: {
    actorId: string;
    operationId: string;
    fingerprintHash: string;
    hashSource: (source: string) => string;
  },
): ExamCreateDecision<T> {
  const operationId = text(args.operationId);
  if (!operationId) return { kind: "new" };
  const prior = (existing || []).find(
    (e: any) =>
      text(e?.operationId) === operationId &&
      text(e?.createdBy) === text(args.actorId),
  );
  if (!prior) return { kind: "new" };
  const stored =
    text((prior as any).operationFingerprint) ||
    args.hashSource(examCreateFingerprintSource(prior));
  return stored === args.fingerprintHash
    ? { kind: "retry", exam: prior }
    : { kind: "conflict", exam: prior };
}
