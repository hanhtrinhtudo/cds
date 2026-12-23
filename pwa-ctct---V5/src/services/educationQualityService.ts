// Backend records are official; localStorage below is cache/draft only.
import type { EducationQualityRecords } from "../types";
import { apiClient } from "./apiClient";
import { recordsToQualityCollections, type QualityRecordType, type StoredQualityRecord } from "../utils/educationQualityRecords";

const STORAGE_KEY = "cdspct_education_quality_v1";
const DRAFT_KEY = "cdspct_education_quality_drafts_v1";
const emptyRecords = (): EducationQualityRecords => ({ reflections: [], remediationPlans: [], assessments: [], effectiveness: [], recognitions: [] });
export const emptyQualityRecords = emptyRecords;
const asArray = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
const parse = (raw: string | null): EducationQualityRecords => {
  if (!raw) return emptyRecords();
  const p = JSON.parse(raw) as Partial<EducationQualityRecords>;
  return { reflections: asArray(p.reflections), remediationPlans: asArray(p.remediationPlans), assessments: asArray(p.assessments), effectiveness: asArray(p.effectiveness), recognitions: asArray(p.recognitions) };
};

export const educationQualityService = {
  /** Cache only. Official records come from loadRemote(). */
  load(): EducationQualityRecords { try { return parse(localStorage.getItem(STORAGE_KEY)); } catch { return emptyRecords(); } },
  loadLegacyLocal(): EducationQualityRecords { return this.load(); },
  saveCache(records: EducationQualityRecords): void { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(records)); } catch {} },
  /** @deprecated Backend is official; retained only for cache compatibility. */
  save(records: EducationQualityRecords): void { this.saveCache(records); },
  async loadRemote(): Promise<EducationQualityRecords> {
    const result = await apiClient.get<{ records: StoredQualityRecord[] }>("/api/education-quality/records");
    const records = recordsToQualityCollections(result.records || []) as EducationQualityRecords;
    this.saveCache(records);
    return records;
  },
  async saveRecord(type: QualityRecordType, item: any): Promise<any> {
    const { version, ...payload } = item || {};
    try {
      const result = await apiClient.post<{ record: StoredQualityRecord }>("/api/education-quality/records", {
        record: { id: item.id, type, unit: item.unit, villageId: item.villageId, militiaCategory: item.militiaCategory, learnerId: item.learnerId || item.userId || item.nomineeId, status: item.status, payload },
        expectedVersion: version
      });
      return { id: result.record.id, ...result.record.payload, status: result.record.status, version: result.record.version, updatedAt: result.record.updatedAt };
    } catch (error) {
      // Draft queue is explicitly unsynced; callers must not report success.
      try {
        const drafts = JSON.parse(localStorage.getItem(DRAFT_KEY) || "[]");
        drafts.push({ type, item, queuedAt: new Date().toISOString() });
        localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts.slice(-100)));
      } catch {}
      throw error;
    }
  },
  async migrateLegacyLocal(batchId: string): Promise<any> {
    const local = this.loadLegacyLocal();
    const records = [
      ...local.reflections.map((x:any)=>({id:x.id,type:"reflection",learnerId:x.userId,status:"submitted",payload:x})),
      ...local.remediationPlans.map((x:any)=>({id:x.id,type:"remediation",learnerId:x.learnerId,status:x.status,payload:x})),
      ...local.assessments.map((x:any)=>({id:x.id,type:"assessment",learnerId:x.learnerId,status:"recorded",payload:x})),
      ...local.effectiveness.map((x:any)=>({id:x.id,type:"effectiveness",status:x.phase,payload:x})),
      ...local.recognitions.map((x:any)=>({id:x.id,type:"recognition",status:x.status,payload:x}))
    ];
    // Explicit user-confirmed migration only; local copy is retained for rollback/audit.
    return apiClient.post("/api/education-quality/migrate", { batchId, records, confirmed: true });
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
