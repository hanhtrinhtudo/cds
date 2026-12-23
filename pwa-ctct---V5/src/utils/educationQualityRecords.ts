export type QualityRecordType = "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition";
export interface QualityActor { id: string; role: string; unit?: string; organizationName?: string; managementScopes?: string[]; villageId?: string; militiaCategory?: string; }
export interface StoredQualityRecord {
  id: string; type: QualityRecordType; learnerId: string; unit: string; villageId?: string;
  militiaCategory?: string; createdBy: string; assignedTo?: string; status: string;
  payload: Record<string, unknown>; version: number; createdAt: string; updatedAt: string;
  deletedAt?: string; migrationBatchId?: string;
}
export class QualityRecordError extends Error { code: string; status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; } }
const TYPES: QualityRecordType[] = ["reflection","remediation","assessment","effectiveness","recognition"];
const FIELDS: Record<QualityRecordType,string[]> = {
  reflection:["userId","userName","topicId","topicTitle","situationResponse","commitment","createdAt"],
  remediation:["learnerId","learnerName","topicId","topicTitle","reason","action","dueDate","status","createdBy","createdAt","updatedAt"],
  assessment:["learnerId","learnerName","period","attitude","behavior","discipline","mission","evidence","assessorName","createdAt"],
  effectiveness:["cohort","phase","measuredAt","completionRate","knowledgeScore","attitudeScore","behaviorScore","disciplineScore","missionScore","note","createdBy"],
  recognition:["nomineeId","nomineeName","category","evidence","status","proposedBy","createdAt"]
};
const STATUSES: Record<QualityRecordType,string[]> = {
  reflection:["submitted"], remediation:["planned","in_progress","retest","completed"],
  assessment:["recorded"], effectiveness:["baseline","follow_up"], recognition:["proposed","approved","announced"]
};
const text=(v:unknown,max=4000)=>String(v??"").trim().slice(0,max);
const role=(a:QualityActor)=>String(a.role||"").toLowerCase();
const unitOf=(a:QualityActor)=>text(a.organizationName||a.unit,200);
export const isQualityManager=(a:QualityActor)=>["admin","leader","political_officer","instructor"].includes(role(a));
export const hasMilitiaScope=(a:QualityActor)=>["admin","political_officer"].includes(role(a)) &&
  (unitOf(a)==="Ban CHQS xã Yên Thế" || (a.managementScopes||[]).some(s=>["militia_yen_the","ban_chqs_yen_the"].includes(s)));
const sameUnit=(a:QualityActor,r:StoredQualityRecord)=>role(a)==="admin" || hasMilitiaScope(a) || (!!unitOf(a)&&unitOf(a)===r.unit);
export function canReadQualityRecord(a:QualityActor,r:StoredQualityRecord):boolean{
  if(r.deletedAt)return false;
  if(r.learnerId===a.id||r.createdBy===a.id||r.assignedTo===a.id)return true;
  if(r.type==="recognition"&&r.status!=="proposed")return true;
  return isQualityManager(a)&&sameUnit(a,r);
}
function validatePayload(type:QualityRecordType,input:any):Record<string,unknown>{
  if(!input||typeof input!=="object"||Array.isArray(input))throw new QualityRecordError("INVALID_PAYLOAD","Dữ liệu hồ sơ không hợp lệ.");
  const out:Record<string,unknown>={};
  for(const f of FIELDS[type]) if(input[f]!==undefined) out[f]=typeof input[f]==="number"?input[f]:text(input[f]);
  const req:Record<QualityRecordType,string[]>={reflection:["topicId","situationResponse","commitment"],remediation:["learnerId","topicId","reason","action","dueDate"],assessment:["learnerId","period","evidence"],effectiveness:["cohort","phase","measuredAt"],recognition:["nomineeName","category","evidence"]};
  for(const f of req[type]) if(!text(out[f]))throw new QualityRecordError("MISSING_FIELD",`Thiếu trường bắt buộc: ${f}.`);
  if(type==="assessment")for(const f of["attitude","behavior","discipline","mission"]){const n=Number(input[f]);if(!Number.isFinite(n)||n<1||n>5)throw new QualityRecordError("INVALID_SCORE",`Điểm ${f} phải từ 1 đến 5.`);out[f]=n;}
  if(type==="effectiveness"){for(const f of["completionRate","knowledgeScore","attitudeScore","behaviorScore","disciplineScore","missionScore"]){if(input[f]===undefined||input[f]==="")continue;const n=Number(input[f]);if(!Number.isFinite(n)||n<0||n>100)throw new QualityRecordError("INVALID_SCORE",`Chỉ số ${f} không hợp lệ.`);out[f]=n;}}
  return out;
}
export function normalizeQualityRecord(actor:QualityActor,input:any,existing?:StoredQualityRecord,now=new Date().toISOString()):StoredQualityRecord{
  const type=input?.type as QualityRecordType;
  if(!TYPES.includes(type))throw new QualityRecordError("INVALID_TYPE","Loại hồ sơ không hợp lệ.");
  const payload=validatePayload(type,input.payload||input);
  const id=text(input.id||payload.id,160); if(!id)throw new QualityRecordError("MISSING_ID","Thiếu mã bản ghi.");
  let learnerId=text(input.learnerId||payload.learnerId||payload.userId||payload.nomineeId,160);
  if(type==="reflection")learnerId=actor.id;
  if(type==="effectiveness")learnerId="";
  if(type==="recognition"&&!learnerId)learnerId=text(input.nomineeId||payload.nomineeId,160);
  let status=text(input.status||payload.status,60);
  if(type==="reflection")status="submitted"; if(type==="assessment")status="recorded";
  if(type==="effectiveness")status=text(payload.phase,60);
  if(!STATUSES[type].includes(status))throw new QualityRecordError("INVALID_STATUS","Trạng thái hồ sơ không hợp lệ.");
  const record:StoredQualityRecord={id,type,learnerId,unit:text(input.unit||unitOf(actor),200)||unitOf(actor),
    villageId:text(input.villageId||actor.villageId,40)||undefined,militiaCategory:text(input.militiaCategory||actor.militiaCategory,60)||undefined,
    createdBy:existing?.createdBy||actor.id,assignedTo:text(input.assignedTo||learnerId,160)||undefined,status,payload,
    version:existing?existing.version+1:1,createdAt:existing?.createdAt||text(payload.createdAt,60)||now,updatedAt:now,
    migrationBatchId:text(input.migrationBatchId||existing?.migrationBatchId,160)||undefined};
  // Server-derived identity fields; frontend cannot impersonate another creator.
  if(type==="reflection"){payload.userId=actor.id;}
  return record;
}
export function assertCanWriteQuality(actor:QualityActor,next:StoredQualityRecord,existing?:StoredQualityRecord){
  const r=role(actor);
  if(existing&&!canReadQualityRecord(actor,existing))throw new QualityRecordError("FORBIDDEN","Không có quyền truy cập bản ghi này.",403);
  if(next.type==="reflection"&&next.learnerId!==actor.id)throw new QualityRecordError("FORBIDDEN","Chỉ được ghi thảo luận của chính mình.",403);
  if(["remediation","assessment"].includes(next.type)&&!(isQualityManager(actor)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi đơn vị mới ghi hồ sơ này.",403);
  if(next.type==="effectiveness"&&!(["admin","political_officer"].includes(r)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ chính trị viên/quản trị viên mới ghi mốc hiệu quả.",403);
  if(next.type==="recognition"){
    if(!existing&&next.status!=="proposed")throw new QualityRecordError("FORBIDDEN","Đề xuất mới phải ở trạng thái đề xuất.",403);
    if(existing&&next.status!==existing.status&&!(["admin","political_officer"].includes(r)&&sameUnit(actor,next)))
      throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới phê duyệt thi đua.",403);
    if(existing&&next.status===existing.status&&existing.createdBy!==actor.id&&!isQualityManager(actor))
      throw new QualityRecordError("FORBIDDEN","Không có quyền sửa đề xuất này.",403);
  }
}
const samePayload=(a:StoredQualityRecord,b:StoredQualityRecord)=>JSON.stringify({...a,version:0,updatedAt:""})===JSON.stringify({...b,version:0,updatedAt:""});
export class MemoryQualityStore{
  records=new Map<string,StoredQualityRecord>();
  list(actor:QualityActor){return [...this.records.values()].filter(r=>canReadQualityRecord(actor,r)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
  upsert(actor:QualityActor,input:any,expectedVersion?:number){
    const existing=this.records.get(text(input?.id,160));
    const next=normalizeQualityRecord(actor,input,existing);
    assertCanWriteQuality(actor,next,existing);
    if(existing&&samePayload(existing,next))return{record:existing,created:false,idempotent:true};
    if(existing&&expectedVersion!==undefined&&expectedVersion!==existing.version)
      throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);
    if(existing&&expectedVersion===undefined&&input?.migrationBatchId!==existing.migrationBatchId)
      throw new QualityRecordError("VERSION_CONFLICT","Cần phiên bản hiện tại để cập nhật bản ghi.",409);
    this.records.set(next.id,next);return{record:next,created:!existing,idempotent:false};
  }
  migrate(actor:QualityActor,batchId:string,inputs:any[]){
    if(!batchId)throw new QualityRecordError("MISSING_BATCH","Thiếu mã đợt chuyển đổi.");
    let created=0,skipped=0;const errors:any[]=[];
    inputs.forEach((input,index)=>{try{
      const existing=this.records.get(text(input?.id,160));
      // Explicit migration only; ownership/scope is still enforced by upsert.
      const result=this.upsert(actor,{...input,migrationBatchId:batchId},existing?.version);
      if(result.created)created++;else skipped++;
    }catch(e:any){errors.push({index,code:e.code||"ERROR",error:e.message});}});
    return{batchId,created,skipped,errors,total:inputs.length};
  }
  rollback(actor:QualityActor,batchId:string){
    if(!isQualityManager(actor))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới rollback đợt chuyển đổi.",403);
    let rolledBack=0;const now=new Date().toISOString();
    for(const r of this.records.values())if(r.migrationBatchId===batchId&&!r.deletedAt&&sameUnit(actor,r)){r.deletedAt=now;r.updatedAt=now;r.version++;rolledBack++;}
    return{batchId,rolledBack};
  }
}
export function recordsToQualityCollections(records:StoredQualityRecord[]){
  const out:any={reflections:[],remediationPlans:[],assessments:[],effectiveness:[],recognitions:[]};
  for(const r of records){const item={id:r.id,...r.payload,status:r.status,version:r.version,updatedAt:r.updatedAt};
    if(r.type==="reflection")out.reflections.push(item);else if(r.type==="remediation")out.remediationPlans.push(item);
    else if(r.type==="assessment")out.assessments.push(item);else if(r.type==="effectiveness")out.effectiveness.push(item);
    else out.recognitions.push(item);}
  return out;
}
