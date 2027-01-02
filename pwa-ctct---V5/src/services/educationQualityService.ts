// Backend records are official; localStorage below is cache/draft only.
import type { EducationQualityRecords } from "../types";
import { apiClient, apiStorageScope } from "./apiClient";
import { dedupeInteractiveRecords, recordsToQualityCollections, type QualityRecordType, type StoredQualityRecord } from "../utils/educationQualityRecords";
import { createInFlightDedupe } from "../utils/interactivePolling";

const LEGACY_KEY = "cdspct_education_quality_v1";
const environmentKey = () => apiStorageScope();
const currentUserId = () => { try { return JSON.parse(localStorage.getItem("current_user") || "{}").id || "anonymous"; } catch { return "anonymous"; } };
const scopedKey = (kind: string) => `cdspct_quality_${kind}_v2:${environmentKey()}:${currentUserId()}`;
const sessionKey = () => `${environmentKey()}:${currentUserId()}:${localStorage.getItem("app_auth_token") || ""}`;
const emptyRecords = (): EducationQualityRecords => ({ reflections: [], remediationPlans: [], assessments: [], effectiveness: [], recognitions: [] });
export const emptyQualityRecords = emptyRecords;
const asArray = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
const parse = (raw: string | null): EducationQualityRecords => {
  if (!raw) return emptyRecords();
  const p = JSON.parse(raw) as Partial<EducationQualityRecords>;
  return { reflections: asArray(p.reflections), remediationPlans: asArray(p.remediationPlans), assessments: asArray(p.assessments), effectiveness: asArray(p.effectiveness), recognitions: asArray(p.recognitions) };
};

const answerInFlight = createInFlightDedupe();
export const draftStorageKey = (userId: string) => `cdspct_quality_drafts_v2:${environmentKey()}:${userId}`;
export class QualitySaveError extends Error { draftSaved = true; }
export const educationQualityService = {
  listDrafts(userId: string): any[] { try { return JSON.parse(localStorage.getItem(draftStorageKey(userId)) || "[]"); } catch { return []; } },
  async migrateLegacyReflections(userId: string, batchId: string, confirmed = false): Promise<any> {
    if (!confirmed) throw new Error("Cần xác nhận rõ ràng trước khi migration dữ liệu legacy.");
    if (currentUserId() === "anonymous" || userId !== currentUserId()) throw new Error("Chỉ migration hồ sơ của tài khoản hiện tại.");
    const local = this.loadLegacyLocal();
    const records = local.reflections.filter((x:any)=>x.userId===userId).map((x:any)=>({id:x.id,type:"reflection",learnerId:x.userId,status:"submitted",payload:x}));
    const result:any = await apiClient.post("/api/education-quality/migrate", { batchId, records, confirmed });
    return { created: result.created??null, skipped: result.skipped??null, failed: Array.isArray(result.errors)?result.errors.length:(result.failed??null) };
  },
  /** Cache only. Official records come from loadRemote(). */
  load(): EducationQualityRecords { try { return parse(localStorage.getItem(scopedKey("cache"))); } catch { return emptyRecords(); } },
  loadLegacyLocal(): EducationQualityRecords { try { return parse(localStorage.getItem(LEGACY_KEY)); } catch { return emptyRecords(); } },
  saveCache(records: EducationQualityRecords): void { try { localStorage.setItem(scopedKey("cache"), JSON.stringify(records)); } catch {} },
  /** @deprecated Backend is official; retained only for cache compatibility. */
  save(records: EducationQualityRecords): void { this.saveCache(records); },
  async loadRemote(): Promise<EducationQualityRecords> {
    const session = sessionKey();
    const result = await apiClient.get<{ records: StoredQualityRecord[] }>("/api/education-quality/records");
    if (session !== sessionKey()) throw new Error("SESSION_CHANGED");
    if (!Array.isArray(result.records)) throw new Error("INVALID_QUALITY_RECORDS"); const records = recordsToQualityCollections(result.records) as EducationQualityRecords;
    this.saveCache(records);
    return records;
  },
  async loadRemoteRecords(options:{compact?:boolean;force?:boolean}={}): Promise<StoredQualityRecord[]> { const session=sessionKey(); const qs=options.compact?"?includeCounts=0&compact=1":""; const r=await apiClient.get<{records:StoredQualityRecord[]}>(`/api/education-quality/records${qs}`,undefined,options.force?{cache:"reload"}:{}); if(session!==sessionKey()) throw new Error("SESSION_CHANGED"); if(!Array.isArray(r.records)) throw new Error("INVALID_QUALITY_RECORDS");
    // One canonical launch per duplicate cluster + effective state +
    // myAnswered, resolved here so no screen can render the same question
    // twice or with contradictory open/closed/answered states.
    return dedupeInteractiveRecords(r.records,new Date().toISOString(),currentUserId()); },
  async answerInteractive(promptId:string,choice:number):Promise<any>{const session=sessionKey();
    // Concurrent submits for the same launch in this session share one
    // request (first choice wins, as on the server); a different learner
    // session or launch is never merged.
    return answerInFlight.run(`${session}:${promptId}`,async()=>{const r=await apiClient.post("/api/interactive/answer",{promptId,choice});if(session!==sessionKey())throw new Error("SESSION_CHANGED");return r;});},
  async interactiveAggregate(promptId:string):Promise<any>{const session=sessionKey();
    const r=await apiClient.get(`/api/interactive/${encodeURIComponent(promptId)}/aggregate`);
    if(session!==sessionKey())throw new Error("SESSION_CHANGED");return r;},
  async answerSpacedReview(id:string,choice:number,operationId?:string):Promise<any>{const session=sessionKey();
    return answerInFlight.run(`${session}:spaced:${id}:${operationId||choice}`,async()=>{const r=await apiClient.post("/api/spaced-review/answer",{id,choice,operationId});if(session!==sessionKey())throw new Error("SESSION_CHANGED");return r;});},
  async saveRecord(typeOrUser: QualityRecordType | string, itemOrType: any, maybeItem?: any): Promise<any> {
    const type = (maybeItem ? itemOrType : typeOrUser) as QualityRecordType;
    const item = maybeItem || itemOrType;
    const sessionUser = currentUserId(); const draftUser = maybeItem ? String(typeOrUser) : sessionUser; if (sessionUser === "anonymous" || draftUser !== sessionUser) throw new Error("SESSION_CHANGED");
    const session = sessionKey();
    const { version, ...payload } = item || {};
    try {
      const result = await apiClient.post<{ record: StoredQualityRecord }>("/api/education-quality/records", {
        record: { id: item.id, type, unit: item.unit, villageId: item.villageId, militiaCategory: item.militiaCategory, learnerId: item.learnerId || item.userId || item.nomineeId, status: item.status, payload },
        expectedVersion: version
      });
      if (session !== sessionKey()) throw new Error("SESSION_CHANGED");
      return { id: result.record.id, ...result.record.payload, learnerId: result.record.learnerId, userId: type === "reflection" ? result.record.learnerId : (result.record.payload as any)?.userId, nomineeId: type === "recognition" ? result.record.learnerId : (result.record.payload as any)?.nomineeId, createdBy: result.record.createdBy, createdAt: result.record.createdAt, status: result.record.status, version: result.record.version, updatedAt: result.record.updatedAt };
    } catch (error) {
      if (session !== sessionKey()) throw error;
      // Draft queue is explicitly unsynced; callers must not report success.
      try {
        const drafts = JSON.parse(localStorage.getItem(draftStorageKey(draftUser)) || "[]").filter((d:any)=>!(d.type===type&&d.item?.id===item?.id));
        drafts.push({ type, item, queuedAt: new Date().toISOString() });
        localStorage.setItem(draftStorageKey(draftUser), JSON.stringify(drafts.slice(-100)));
      } catch {}
      throw Object.assign(new QualitySaveError(error instanceof Error ? error.message : "Save failed"), { cause: error });
    }
  },
  async migrateLegacyLocal(batchId: string, confirmed = false): Promise<any> {
    if (!confirmed) throw new Error("Cần xác nhận rõ ràng trước khi migration dữ liệu legacy.");
    const local = this.loadLegacyLocal();
    const owner = currentUserId();
    const owned = (x:any) => x.userId===owner || x.proposedBy===owner || x.createdBy===owner;
    const all = [
      ...local.reflections.map((x:any)=>({id:x.id,type:"reflection",learnerId:x.userId,status:"submitted",payload:x})),
      ...local.remediationPlans.map((x:any)=>({id:x.id,type:"remediation",learnerId:x.learnerId,status:x.status,payload:x})),
      ...local.assessments.map((x:any)=>({id:x.id,type:"assessment",learnerId:x.learnerId,status:"recorded",payload:x})),
      ...local.effectiveness.map((x:any)=>({id:x.id,type:"effectiveness",status:x.phase,payload:x})),
      ...local.recognitions.map((x:any)=>({id:x.id,type:"recognition",status:x.status,payload:x}))
    ];
    const records = all.filter((r:any) => owned(r.payload));
    const preserved = all.length - records.length;
    const result:any = await apiClient.post("/api/education-quality/migrate", { batchId, records, confirmed });
    return { ...result, preservedUnknownOwner: preserved };
    // Legacy key is never deleted or overwritten here.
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
