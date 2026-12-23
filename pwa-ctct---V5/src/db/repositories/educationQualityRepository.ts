import { AccountStatus } from "../../types";
import {
  QualityRecordError, isQualityManager, normalizeQualityRecord, qualityKey,
  qualityRecordForClient, qualityScope, qualityUnit, qualitySubjectId, qualityVersionConflict, sameQualityContent,
  type QualityActor, type StoredQualityRecord
} from "../../utils/educationQualityRecords";
import { resolveUserUnitName } from "../../utils/unitCatalog";
import { supabase } from "../supabaseClient";
import { learningRepository } from "./learningRepository";
import { unitRepository } from "./unitRepository";
import { userRepository } from "./userRepository";

const TABLE = "education_quality_records";
const PAGE_SIZE = 100;
const UNAVAILABLE = "Không tìm thấy đối tượng học tập trong phạm vi.";
const fromRow = (r: any): StoredQualityRecord => ({
  id: r.id, type: r.record_type, learnerId: r.learner_id ?? "", unit: r.unit,
  villageId: r.village_id ?? undefined, militiaCategory: r.militia_category ?? undefined,
  createdBy: r.created_by, assignedTo: r.assigned_to ?? undefined, status: r.status, payload: r.payload,
  version: r.version, createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at ?? undefined,
  migrationBatchId: r.migration_batch_id ?? undefined, imported: r.imported
});
const toRow = (r: StoredQualityRecord) => ({
  id: r.id, record_type: r.type, learner_id: r.learnerId || null, unit: r.unit,
  village_id: r.villageId ?? null, militia_category: r.militiaCategory ?? null, created_by: r.createdBy,
  assigned_to: r.assignedTo ?? null, status: r.status, payload: r.payload, version: r.version,
  created_at: r.createdAt, updated_at: r.updatedAt, migration_batch_id: r.migrationBatchId ?? null, imported: r.imported
});

async function prepare(actor: QualityActor, input: any, existing?: StoredQualityRecord, batchId?: string) {
  const subjectId = qualitySubjectId(actor, input, Boolean(batchId));
  const subject = subjectId && subjectId !== actor.id ? await userRepository.getUserById(subjectId) : undefined;
  if (subjectId && subjectId !== actor.id && subject?.accountStatus !== AccountStatus.ACTIVE) {
    throw new QualityRecordError("INVALID_SUBJECT", UNAVAILABLE, 403);
  }
  const learner = subject
    ? { ...subject, organizationName: resolveUserUnitName(subject, await unitRepository.getUnits()) }
    : subjectId ? actor : undefined;
  const record = normalizeQualityRecord(actor, input, learner, existing, batchId);
  if (record.type === "reflection" || record.type === "remediation") {
    const topic = await learningRepository.getTopicById(qualityKey(record.payload.topicId, "chuyên đề"));
    const assignedUnits = topic?.assignedUnitIds ?? [];
    const assignedUsers = topic?.assignedUserIds ?? [];
    if (!topic || (learner?.role === "member" && (assignedUnits.length || assignedUsers.length) &&
        !assignedUnits.includes(learner.unitId ?? "") && !assignedUsers.includes(learner.id))) {
      throw new QualityRecordError("INVALID_TOPIC", UNAVAILABLE, 400);
    }
    record.payload.topicTitle = topic.title;
  }
  return record;
}

export const educationQualityRepository = {
  async list(actor: QualityActor) {
    const own = `learner_id.eq.${qualityKey(actor.id, "tài khoản")}`;
    const unit = qualityUnit(actor);
    const proposals = unit ? `,and(record_type.eq.recognition,created_by.eq.${actor.id},unit.eq."${unit}")` : "";
    const units = qualityScope(actor);
    const scope = (units.length ? `${own},unit.in.(${units.map(unit => `"${unit}"`).join(",")})` : own) + proposals;
    const records: ReturnType<typeof qualityRecordForClient>[] = [];
    let after: string | undefined;
    for (;;) {
      let query = supabase.from(TABLE).select("*").is("deleted_at", null).or(scope).order("id").limit(PAGE_SIZE);
      if (after !== undefined) query = query.gt("id", after);
      const { data, error } = await query;
      if (error) throw error;
      if (!data.length) break;
      records.push(...data.map(row => qualityRecordForClient(fromRow(row))));
      after = data.at(-1)!.id;
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async upsert(actor: QualityActor, input: any, expectedVersion?: number, updateOnly = false) {
    const id = qualityKey(input?.id, "hồ sơ");
    const { data: row, error: readError } = await supabase.from(TABLE).select("*").eq("id", id).maybeSingle();
    if (readError) throw readError;
    const existing = row ? fromRow(row) : undefined;
    if (!existing && (updateOnly || expectedVersion !== undefined)) throw qualityVersionConflict();
    const next = await prepare(actor, input, existing);
    if (existing && sameQualityContent(existing, next)) return { record: qualityRecordForClient(existing), created: false, idempotent: true };
    if (existing && expectedVersion !== existing.version) throw qualityVersionConflict();
    const query = existing
      ? supabase.from(TABLE).update(toRow(next)).eq("id", id).eq("version", existing.version).is("deleted_at", null)
      : supabase.from(TABLE).insert(toRow(next));
    const { data, error } = await query.select("*").maybeSingle();
    if (error?.code === "23505" || (!data && !error)) throw qualityVersionConflict();
    if (error) throw error;
    return { record: qualityRecordForClient(fromRow(data)), created: !existing, idempotent: false };
  },

  async migrate(actor: QualityActor, batchId: string, inputs: any[]) {
    qualityKey(batchId, "đợt chuyển đổi");
    if (inputs.length > 100) throw new QualityRecordError("BATCH_LIMIT", "Tối đa 100 hồ sơ mỗi lần chuyển đổi.");
    let created = 0, skipped = 0;
    const errors = [];
    for (const [index, input] of inputs.entries()) {
      try {
        const record = await prepare(actor, input, undefined, batchId);
        // The primary key is the idempotency key, including for rolled-back rows.
        const { data, error } = await supabase.from(TABLE)
          .upsert(toRow(record), { onConflict: "id", ignoreDuplicates: true }).select("id");
        if (error) throw error;
        if (data?.length) created++; else skipped++;
      } catch (e) {
        errors.push(e instanceof QualityRecordError
          ? { index, code: e.code, error: e.message }
          : { index, code: "STORAGE_ERROR", error: "Không lưu được hồ sơ chuyển đổi." });
      }
    }
    return { batchId, created, skipped, errors, total: inputs.length };
  },

  async rollback(actor: QualityActor, batchId: string) {
    qualityKey(batchId, "đợt chuyển đổi");
    if (!isQualityManager(actor)) throw new QualityRecordError("FORBIDDEN", "Không có quyền rollback.", 403);
    const units = qualityScope(actor);
    if (!units.length) return { batchId, rolledBack: 0 };
    // Each row must still be in scope, active, and unchanged since import at the moment of the update.
    const now = new Date().toISOString();
    const { count, error } = await supabase.from(TABLE).update(
      { deleted_at: now, updated_at: now, version: 2 }, { count: "exact" }
    ).eq("migration_batch_id", batchId).eq("imported", true).eq("version", 1).is("deleted_at", null).in("unit", units);
    if (error) throw error;
    return { batchId, rolledBack: count ?? 0 };
  }
};
