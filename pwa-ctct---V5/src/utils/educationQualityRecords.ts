import { CANONICAL_UNITS, canonicalUnitName, UNKNOWN_UNIT_NAME } from "./unitCatalog";

export type QualityRecordType = "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition";
export interface QualityActor {
  id: string; role: string; unit?: string; unitId?: string; organizationName?: string; managementScopes?: string[];
  villageId?: string; militiaCategory?: string; fullName?: string;
}
export interface StoredQualityRecord {
  id: string; type: QualityRecordType; learnerId: string; unit: string; villageId?: string;
  militiaCategory?: string; createdBy: string; assignedTo?: string; status: string;
  payload: Record<string, unknown>; version: number; createdAt: string; updatedAt: string;
  deletedAt?: string; migrationBatchId?: string; imported?: boolean;
}
export class QualityRecordError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const FIELDS: Record<QualityRecordType, string[]> = {
  reflection: ["userId", "userName", "topicId", "topicTitle", "situationResponse", "commitment", "createdAt"],
  remediation: ["learnerId", "learnerName", "topicId", "topicTitle", "reason", "action", "dueDate", "createdBy", "createdAt"],
  assessment: ["learnerId", "learnerName", "period", "learningScore", "evidence", "assessorName", "createdAt"],
  effectiveness: ["cohort", "phase", "measuredAt", "completionRate", "knowledgeScore", "note", "createdBy"],
  recognition: ["nomineeId", "nomineeName", "category", "evidence", "proposedBy", "createdAt"]
};
const REQUIRED: Record<QualityRecordType, string[]> = {
  reflection: ["topicId", "situationResponse", "commitment"],
  remediation: ["topicId", "reason", "action", "dueDate"],
  assessment: ["period", "evidence"],
  effectiveness: ["phase", "measuredAt"],
  recognition: ["category", "evidence"]
};
const STATUSES: Record<QualityRecordType, string[]> = {
  reflection: ["submitted"], remediation: ["planned", "in_progress", "retest", "completed"],
  assessment: ["recorded"], effectiveness: ["baseline", "follow_up"], recognition: ["proposed", "approved", "announced"]
};
export const RECOGNITION_CATEGORIES = ["Hoàn thành tốt nhiệm vụ học tập", "Tiến bộ rõ rệt sau bồi dưỡng"];
const text = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 4000) : "";
export const qualityUnit = (a: QualityActor) => {
  const unit = canonicalUnitName(a.organizationName || a.unit);
  return unit === UNKNOWN_UNIT_NAME ? "" : unit;
};
export const isQualityManager = (a: QualityActor) => ["admin", "political_officer", "instructor"].includes(a.role);
export function qualityScope(a: QualityActor): string[] {
  if (a.role === "admin") return [...CANONICAL_UNITS];
  if (!isQualityManager(a)) return [];
  const units = [qualityUnit(a)];
  if (a.role === "political_officer" && a.managementScopes?.some(s => ["militia_yen_the", "ban_chqs_yen_the"].includes(s))) {
    units.push("Ban CHQS xã Yên Thế");
  }
  return [...new Set(units.filter(Boolean))];
}
const manages = (a: QualityActor, unit: string) => qualityScope(a).includes(unit);
const canApprove = (a: QualityActor, unit: string) => ["admin", "political_officer"].includes(a.role) && manages(a, unit);
const forbidden = () => new QualityRecordError("FORBIDDEN", "Không có quyền thao tác với hồ sơ này.", 403);
export function canReadQualityRecord(a: QualityActor, r: StoredQualityRecord): boolean {
  return !r.deletedAt && (r.learnerId === a.id || manages(a, r.unit) ||
    (r.type === "recognition" && r.createdBy === a.id && r.unit === qualityUnit(a)));
}
export function canRollbackQualityRecord(a: QualityActor, r: StoredQualityRecord): boolean {
  return Boolean(r.imported && r.migrationBatchId && !r.deletedAt && r.version === 1 && manages(a, r.unit));
}
export function qualityKey(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(value)) {
    throw new QualityRecordError("INVALID_KEY", `Mã ${field} không hợp lệ.`);
  }
  return value;
}
export const qualityVersionConflict = () =>
  new QualityRecordError("VERSION_CONFLICT", "Bản ghi đã thay đổi trên máy chủ. Hãy tải lại trước khi sửa.", 409);

export function qualitySubjectId(actor: QualityActor, input: any, migration = false): string {
  const type = input?.type as QualityRecordType;
  if (!Object.hasOwn(FIELDS, type)) throw new QualityRecordError("INVALID_TYPE", "Loại hồ sơ không hợp lệ.");
  const payload = input.payload ?? input;
  const ids = [input.learnerId, payload.learnerId, payload.userId, payload.nomineeId].filter(Boolean);
  if (type === "effectiveness") {
    if (ids.length) throw forbidden();
    return "";
  }
  if (type === "reflection") {
    if (ids.some(id => id !== actor.id) || (migration && !ids.length)) throw forbidden();
    return actor.id;
  }
  const subject = qualityKey(ids[0], "học viên");
  if (ids.some(id => id !== subject)) throw forbidden();
  return subject;
}

export function qualityPayload(type: QualityRecordType, payload: Record<string, unknown>) {
  return Object.fromEntries((Object.hasOwn(FIELDS, type) ? FIELDS[type] : []).flatMap<[string, string | number]>(field => {
    const value = payload[field];
    if (typeof value === "string") return [[field, text(value)]];
    if (typeof value === "number" && Number.isFinite(value)) return [[field, value]];
    return [];
  }));
}

export function normalizeQualityRecord(actor: QualityActor, input: any, subject: QualityActor | undefined,
  existing?: StoredQualityRecord, migrationBatchId?: string): StoredQualityRecord {
  const type = input?.type as QualityRecordType;
  const learnerId = qualitySubjectId(actor, input, Boolean(migrationBatchId));
  const id = qualityKey(input.id, "hồ sơ");
  const unit = qualityUnit(subject ?? actor);
  if (!unit || (learnerId && subject?.id !== learnerId)) throw forbidden();
  if (existing && (existing.deletedAt || existing.type !== type || existing.learnerId !== learnerId || existing.unit !== unit)) {
    throw forbidden();
  }
  if ((input.unit && input.unit !== unit) || (input.assignedTo && input.assignedTo !== learnerId) ||
      (input.villageId && input.villageId !== subject?.villageId) ||
      (input.militiaCategory && input.militiaCategory !== subject?.militiaCategory)) throw forbidden();

  const raw = input.payload ?? input;
  if (typeof raw !== "object" || !raw || Array.isArray(raw)) throw new QualityRecordError("INVALID_PAYLOAD", "Dữ liệu hồ sơ không hợp lệ.");
  const payload = qualityPayload(type, raw);
  for (const field of REQUIRED[type]) {
    if (!text(payload[field])) throw new QualityRecordError("MISSING_FIELD", `Thiếu trường bắt buộc: ${field}.`);
  }
  for (const [field, max] of [["learningScore", 10], ["knowledgeScore", 10], ["completionRate", 100]] as const) {
    if (!FIELDS[type].includes(field) || payload[field] === undefined || payload[field] === "") continue;
    const score = Number(payload[field]);
    if (!Number.isFinite(score) || score < 0 || score > max) throw new QualityRecordError("INVALID_SCORE", "Chỉ số học tập không hợp lệ.");
    payload[field] = score;
  }
  const status = type === "reflection" ? "submitted" : type === "assessment" ? "recorded" :
    type === "effectiveness" ? text(payload.phase) : text(input.status ?? raw.status);
  if (!STATUSES[type].includes(status)) throw new QualityRecordError("INVALID_STATUS", "Trạng thái hồ sơ không hợp lệ.");

  if (type === "remediation" || type === "assessment") {
    if (!manages(actor, unit)) throw forbidden();
    payload.learnerId = learnerId;
    payload.learnerName = subject?.fullName ?? "";
    if (type === "assessment") payload.assessorName = text(existing?.payload.assessorName) || actor.fullName || "";
    else payload.createdBy = text(existing?.payload.createdBy) || actor.fullName || "";
  }
  if (type === "reflection") {
    payload.userId = actor.id;
    payload.userName = actor.fullName ?? "";
  }
  if (type === "effectiveness") {
    if (!canApprove(actor, unit)) throw forbidden();
    payload.cohort = unit;
    payload.createdBy = text(existing?.payload.createdBy) || actor.fullName || "";
  }
  if (type === "recognition") {
    if (!RECOGNITION_CATEGORIES.includes(text(payload.category))) throw new QualityRecordError("INVALID_CATEGORY", "Chọn thành tích học tập.");
    if (!existing && (status !== "proposed" || (learnerId !== actor.id && !manages(actor, unit)))) throw forbidden();
    if (existing && (status !== existing.status || existing.createdBy !== actor.id || existing.status !== "proposed") &&
        !canApprove(actor, unit)) throw forbidden();
    payload.nomineeId = learnerId;
    payload.nomineeName = subject?.fullName ?? "";
    payload.proposedBy = text(existing?.payload.proposedBy) || actor.fullName || "";
  }
  const now = new Date().toISOString();
  const legacyDate = migrationBatchId && typeof raw.createdAt === "string" ? Date.parse(raw.createdAt) : NaN;
  const createdAt = existing?.createdAt ?? (Number.isFinite(legacyDate) ? new Date(legacyDate).toISOString() : now);
  if (FIELDS[type].includes("createdAt")) payload.createdAt = createdAt;
  return {
    id, type, learnerId, unit, villageId: existing?.villageId, militiaCategory: existing?.militiaCategory,
    createdBy: existing?.createdBy ?? actor.id, assignedTo: learnerId || undefined, status, payload,
    version: (existing?.version ?? 0) + 1, createdAt, updatedAt: now,
    migrationBatchId: existing?.migrationBatchId ?? migrationBatchId,
    imported: existing?.imported ?? Boolean(migrationBatchId)
  };
}

export const sameQualityContent = (a: StoredQualityRecord, b: StoredQualityRecord) =>
  a.status === b.status && Object.keys(a.payload).length === Object.keys(b.payload).length &&
  Object.entries(a.payload).every(([key, value]) => value === b.payload[key]);

export const qualityRecordForClient = (record: StoredQualityRecord) => ({
  id: record.id, type: record.type, status: record.status, version: record.version,
  updatedAt: record.updatedAt, payload: qualityPayload(record.type, record.payload)
});

export function recordsToQualityCollections(records: ReturnType<typeof qualityRecordForClient>[]) {
  const out = { reflections: [], remediationPlans: [], assessments: [], effectiveness: [], recognitions: [] } as Record<string, unknown[]>;
  const keys = { reflection: "reflections", remediation: "remediationPlans", assessment: "assessments", effectiveness: "effectiveness", recognition: "recognitions" };
  for (const r of records) out[keys[r.type]].push({ ...qualityPayload(r.type, r.payload), id: r.id, status: r.status, version: r.version, updatedAt: r.updatedAt });
  return out;
}
