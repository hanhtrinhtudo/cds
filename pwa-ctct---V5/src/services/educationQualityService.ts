import type { EducationQualityRecords } from "../types";
import { apiClient, apiStorageScope } from "./apiClient";
import { qualityPayload, recordsToQualityCollections, type QualityRecordType, type qualityRecordForClient } from "../utils/educationQualityRecords";

type PublicQualityRecord = ReturnType<typeof qualityRecordForClient>;

const LEGACY_KEY = "cdspct_education_quality_v1";
const DRAFT_KEY = "cdspct_education_quality_drafts_v2";
export const emptyQualityRecords = (): EducationQualityRecords => ({
  reflections: [], remediationPlans: [], assessments: [], effectiveness: [], recognitions: []
});
export const draftStorageKey = (userId: string) => `${DRAFT_KEY}:${encodeURIComponent(JSON.stringify([apiStorageScope(), userId]))}`;

export class QualitySaveError extends Error {
  constructor(public draftSaved: boolean, cause: unknown) {
    super("Chưa lưu được hồ sơ lên máy chủ.", { cause });
  }
}

export const educationQualityService = {
  async loadRemote(): Promise<EducationQualityRecords> {
    const result = await apiClient.get<{ records: PublicQualityRecord[] }>("/api/education-quality/records");
    if (!Array.isArray(result.records)) throw new Error("Phản hồi hồ sơ không hợp lệ.");
    return recordsToQualityCollections(result.records) as unknown as EducationQualityRecords;
  },

  async saveRecord(userId: string, type: QualityRecordType, item: any) {
    const token = apiClient.getAuthToken();
    const { version, ...payload } = item;
    const record = {
      id: item.id, type, learnerId: item.learnerId || item.userId || item.nomineeId,
      status: item.status, payload: qualityPayload(type, payload)
    };
    try {
      const result = await apiClient.post<{ record: PublicQualityRecord }>("/api/education-quality/records", {
        record, expectedVersion: version
      });
      const saved = result.record;
      if (!saved || saved.id !== item.id) throw new Error("Máy chủ chưa xác nhận bản ghi.");
      // A confirmed retry clears the matching draft in this account and environment only.
      try {
        const key = draftStorageKey(userId);
        const drafts = JSON.parse(localStorage.getItem(key) || "[]");
        localStorage.setItem(key, JSON.stringify(drafts.filter((draft: any) => draft.record?.id !== saved.id)));
      } catch {}
      return { ...saved.payload, id: saved.id, status: saved.status, version: saved.version, updatedAt: saved.updatedAt };
    } catch (error) {
      let draftSaved = false;
      if (token && apiClient.getAuthToken() === token) {
        try {
          const key = draftStorageKey(userId);
          const drafts = JSON.parse(localStorage.getItem(key) || "[]");
          // Retain drafts until explicit retry/cleanup. Never truncate another draft.
          const retained = drafts.filter((draft: any) => draft.record?.id !== record.id);
          localStorage.setItem(key, JSON.stringify([...retained, { record, expectedVersion: version }]));
          draftSaved = true;
        } catch {}
      }
      throw new QualitySaveError(draftSaved, error);
    }
  },

  listDrafts(userId: string): Array<{ record: { id: string; type: QualityRecordType; payload: Record<string, unknown>; status?: string; learnerId?: string }; expectedVersion?: number }> {
    try {
      const drafts = JSON.parse(localStorage.getItem(draftStorageKey(userId)) || "[]");
      return Array.isArray(drafts) ? drafts.filter(draft =>
        typeof draft?.record?.id === "string" && typeof draft.record?.type === "string" &&
        draft.record.payload && typeof draft.record.payload === "object"
      ) : [];
    } catch { return []; }
  },

  async migrateLegacyReflections(userId: string, batchId: string) {
    // The old device-wide collection cannot establish the author of other record types.
    // Keep both original legacy keys intact and import only explicitly confirmed reflections.
    const local = JSON.parse(localStorage.getItem(LEGACY_KEY) || "{}");
    const reflections = Array.isArray(local.reflections) ? local.reflections : [];
    const records = reflections.filter((row: any) => row?.userId === userId).map((row: any) => ({
      id: row.id, type: "reflection", learnerId: userId, payload: qualityPayload("reflection", row)
    }));
    let created = 0, skipped = 0, failed = 0;
    const token = apiClient.getAuthToken();
    for (let i = 0; i < records.length; i += 100) {
      if (!token || apiClient.getAuthToken() !== token) throw new Error("Phiên đăng nhập đã thay đổi.");
      const result = await apiClient.post<{ created: number; skipped: number; errors: unknown[] }>(
        "/api/education-quality/migrate", { batchId, records: records.slice(i, i + 100), confirmed: true }
      );
      created += result.created;
      skipped += result.skipped;
      failed += result.errors.length;
    }
    return { created, skipped, failed };
  },

  createId(prefix: string): string {
    const uuid = globalThis.crypto?.randomUUID?.();
    return uuid ? `${prefix}_${uuid}` : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
};

export const editorialStatusLabel = (status?: string): string => {
  switch (status) {
    case "draft": return "Đang biên soạn";
    case "reviewing": return "Đang thẩm định";
    case "approved": return "Đã phê duyệt";
    case "published": return "Đã phát hành";
    case "needs_update": return "Cần cập nhật";
    default: return "Chưa ghi trạng thái thẩm định";
  }
};
