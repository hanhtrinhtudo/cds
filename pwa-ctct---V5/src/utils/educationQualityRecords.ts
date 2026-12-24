export type QualityRecordType = "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition" | "plan" | "lesson" | "library" | "interactive" | "spaced_review" | "scenario" | "register" | "inspection" | "resolution_task";
export interface QualitySubject { id:string; fullName?:string; unit?:string; organizationName?:string; villageId?:string; militiaCategory?:string; }
export interface QualityActor { id: string; role: string; unit?: string; organizationName?: string; managementScopes?: string[]; villageId?: string; militiaCategory?: string; subjectDirectory?: QualitySubject[]; }
export interface StoredQualityRecord {
  id: string; type: QualityRecordType; learnerId: string; unit: string; villageId?: string;
  militiaCategory?: string; createdBy: string; assignedTo?: string; status: string;
  payload: Record<string, unknown>; version: number; createdAt: string; updatedAt: string;
  deletedAt?: string; migrationBatchId?: string; imported?: boolean;
}
export class QualityRecordError extends Error { code: string; status: number;
  constructor(code: string, message: string, status = 400) { super(message); this.code = code; this.status = status; } }
const TYPES: QualityRecordType[] = ["reflection","remediation","assessment","effectiveness","recognition","plan","lesson","library","interactive","spaced_review","scenario","register","inspection","resolution_task"];
const FIELDS: Record<QualityRecordType,string[]> = {
  reflection:["userId","userName","topicId","topicTitle","situationResponse","commitment","createdAt","assignmentId","sessionId"],
  remediation:["learnerId","learnerName","topicId","topicTitle","reason","action","dueDate","status","createdBy","createdAt","updatedAt"],
  assessment:["learnerId","learnerName","period","mission","evidence","assessorName","createdAt"],
  effectiveness:["cohort","phase","measuredAt","completionRate","knowledgeScore","missionScore","note","createdBy"],
  recognition:["nomineeId","nomineeName","category","evidence","status","proposedBy","createdAt","phase05","achievementType","period","basis","sourceRefs","sourceSummary","evaluatedAt","history","confirmedBy","confirmedAt","publishedAt","revokedBy","revokedAt","decisionReason","uniqueKey"]
,
  plan:["title","basis","startsAt","endsAt","audience","program","approver","evidenceRef","planId"],lesson:["title","planId","source","instructor","versionLabel","reviewQuestions","lessonsLearned","contentRef"],library:["title","source","versionLabel","scope","contentRef"],interactive:["sessionId","planId","phase","questionId","choice","correct","aggregate"],spaced_review:["learnerId","topicId","questionId","stage","dueAt","correct"],scenario:["title","topic","context","question","guidance","explanation","basis","source","versionLabel"],register:["period","learnerId","result","source","history"],inspection:["kind","period","basis","history","dossierRef"],resolution_task:["learnerId","title","basis","dueDate","actionPlan"]
};
const STATUSES: Record<QualityRecordType,string[]> = {
  reflection:["submitted"], remediation:["planned","in_progress","retest","completed"],
  assessment:["recorded"], effectiveness:["baseline","follow_up"], recognition:["proposed","approved","announced","revoked"], plan:["draft","registered","approved","active","closed"], lesson:["draft","submitted","approved","published","retired"], library:["draft","approved","published","retired"], interactive:["open","pre","teaching","question","post","closed"], spaced_review:["scheduled","due","completed"], scenario:["draft","approved","published","retired"], register:["open","locked"], inspection:["prepared","submitted","closed"], resolution_task:["assigned","in_progress","completed"]
};
const text=(v:unknown,max=4000)=>String(v??"").trim().slice(0,max);
const role=(a:QualityActor)=>String(a.role||"").toLowerCase();
const unitOf=(a:QualityActor)=>text(a.organizationName||a.unit,200);
export const isQualityManager=(a:QualityActor)=>["admin","leader","political_officer","instructor"].includes(role(a));
export const hasMilitiaScope=(a:QualityActor)=>["admin","political_officer"].includes(role(a)) &&
  (unitOf(a)==="Ban CHQS xã Yên Thế" || (a.managementScopes||[]).some(s=>["militia_yen_the","ban_chqs_yen_the"].includes(s)));
const sameUnit=(a:QualityActor,r:StoredQualityRecord)=>role(a)==="admin" || (!!unitOf(a)&&unitOf(a)===r.unit);
export function canReadQualityRecord(a:QualityActor,r:StoredQualityRecord):boolean{
  if(r.deletedAt)return false;
  if(r.learnerId===a.id||r.createdBy===a.id||r.assignedTo===a.id)return true;
  if(["lesson","library","scenario"].includes(r.type)&&r.status==="published"&&sameUnit(a,r))return true;
  if(r.type==="plan"&&["approved","active"].includes(r.status)&&sameUnit(a,r))return true;
  if(r.type==="recognition")return isQualityManager(a)&&sameUnit(a,r);
  return isQualityManager(a)&&sameUnit(a,r);
}
function validatePayload(type:QualityRecordType,input:any):Record<string,unknown>{
  if(!input||typeof input!=="object"||Array.isArray(input))throw new QualityRecordError("INVALID_PAYLOAD","Dữ liệu hồ sơ không hợp lệ.");
  const out:Record<string,unknown>={};
  for(const f of FIELDS[type]) if(input[f]!==undefined) out[f]=typeof input[f]==="number"?input[f]:text(input[f]);
  const req:Record<QualityRecordType,string[]>={reflection:["topicId","situationResponse","commitment"],remediation:["learnerId","topicId","reason","action","dueDate"],assessment:["learnerId","period","evidence"],effectiveness:["cohort","phase","measuredAt"],recognition:["nomineeId","category","evidence"],plan:["title","basis","approver"],lesson:["title","planId","source"],library:["title","source","scope"],interactive:["sessionId","phase"],spaced_review:["learnerId","topicId","dueAt"],scenario:["title","context","question","guidance","basis","source"],register:["period","learnerId","result","source"],inspection:["kind","period","basis"],resolution_task:["learnerId","title","basis"]};
  for(const f of req[type]) if(!text(out[f]))throw new QualityRecordError("MISSING_FIELD",`Thiếu trường bắt buộc: ${f}.`);
  if(type==="assessment")for(const f of["mission"]){const n=Number(input[f]);if(!Number.isFinite(n)||n<1||n>5)throw new QualityRecordError("INVALID_SCORE",`Điểm ${f} phải từ 1 đến 5.`);out[f]=n;}
  if(type==="effectiveness"){for(const f of["completionRate","knowledgeScore","missionScore"]){if(input[f]===undefined||input[f]==="")continue;const n=Number(input[f]);if(!Number.isFinite(n)||n<0||n>100)throw new QualityRecordError("INVALID_SCORE",`Chỉ số ${f} không hợp lệ.`);out[f]=n;}}
  return out;
}
export function normalizeQualityRecord(actor:QualityActor,input:any,existing?:StoredQualityRecord,now=new Date().toISOString(),backendOrigin?:{migrationBatchId:string;imported:true}):StoredQualityRecord{
  const type=input?.type as QualityRecordType;
  if(!TYPES.includes(type))throw new QualityRecordError("INVALID_TYPE","Loại hồ sơ không hợp lệ.");
  const payload=validatePayload(type,input.payload||input);
  const id=text(input.id||payload.id,160); if(!id)throw new QualityRecordError("MISSING_ID","Thiếu mã bản ghi.");
  let learnerId=text(input.learnerId||payload.learnerId||payload.userId||payload.nomineeId,160);
  if(["remediation","assessment","recognition"].includes(type)&&!learnerId)throw new QualityRecordError("MISSING_SUBJECT_ID","Hồ sơ bắt buộc có ID đối tượng hợp lệ.",422);
  if(type==="reflection"||type==="interactive"||type==="spaced_review")learnerId=actor.id;
  if(["effectiveness","plan","lesson","library","scenario","inspection"].includes(type))learnerId="";
  if(type==="recognition"&&!learnerId)learnerId=text(input.nomineeId||payload.nomineeId,160);
  let status=text(input.status||payload.status,60);
  if(type==="reflection")status="submitted"; if(type==="assessment")status="recorded";
  if(type==="effectiveness")status=text(payload.phase,60);
  if(!STATUSES[type].includes(status))throw new QualityRecordError("INVALID_STATUS","Trạng thái hồ sơ không hợp lệ.");
  let subject:QualitySubject|undefined;
  if(learnerId){
    subject=(actor.subjectDirectory||[]).find(u=>u.id===learnerId);
    if(actor.subjectDirectory&&!subject)throw new QualityRecordError("SUBJECT_NOT_FOUND","Đối tượng hồ sơ không tồn tại trong dữ liệu backend chính thức.",422);
  }
  if(subject){
    if(type==="remediation"||type==="assessment"){payload.learnerId=subject.id;if(subject.fullName)payload.learnerName=subject.fullName;}
    if(type==="recognition"){payload.nomineeId=subject.id;if(subject.fullName)payload.nomineeName=subject.fullName;}
  }
  const verifiedUnit=subject?text(subject.organizationName||subject.unit,200):"";
  const record:StoredQualityRecord={id,type,learnerId,unit:verifiedUnit||unitOf(actor),
    villageId:subject?.villageId||(type==="reflection"?actor.villageId:undefined),militiaCategory:subject?.militiaCategory||(type==="reflection"?actor.militiaCategory:undefined),
    createdBy:existing?.createdBy||actor.id,assignedTo:learnerId||undefined,status,payload,
    version:existing?existing.version+1:1,createdAt:existing?.createdAt||text(payload.createdAt,60)||now,updatedAt:now,
    migrationBatchId:existing?.migrationBatchId||backendOrigin?.migrationBatchId,imported:existing?!!existing.imported:!!backendOrigin?.imported};
  // Server-derived identity fields; frontend cannot impersonate another creator.
  if(type==="reflection"){payload.userId=actor.id;}
  if(type==="recognition")payload.proposedBy=existing?.payload?.proposedBy||actor.id;
  if(type==="remediation"||type==="effectiveness")payload.createdBy=existing?.payload?.createdBy||actor.id;
  return record;
}
export function assertCanWriteQuality(actor:QualityActor,next:StoredQualityRecord,existing?:StoredQualityRecord){
  const r=role(actor);
  if(existing&&(next.type!==existing.type||next.learnerId!==existing.learnerId||next.unit!==existing.unit||next.migrationBatchId!==existing.migrationBatchId||!!next.imported!==!!existing.imported||next.createdBy!==existing.createdBy))
    throw new QualityRecordError("IMMUTABLE_FIELD","Không được thay đổi loại hồ sơ, đối tượng, đơn vị hoặc nguồn gốc bản ghi sau khi tạo.",409);
  if(existing&&!(isQualityManager(actor)&&sameUnit(actor,existing))&&existing.createdBy!==actor.id&&existing.learnerId!==actor.id)
    throw new QualityRecordError("FORBIDDEN","Không có quyền trên bản ghi hiện hữu.",403);
  if(existing&&!canReadQualityRecord(actor,existing))throw new QualityRecordError("FORBIDDEN","Không có quyền truy cập bản ghi này.",403);
  if(next.type==="reflection"&&next.learnerId!==actor.id)throw new QualityRecordError("FORBIDDEN","Chỉ được ghi thảo luận của chính mình.",403);
  if(["remediation","assessment"].includes(next.type)&&!(isQualityManager(actor)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi đơn vị mới ghi hồ sơ này.",403);
  if(next.type==="effectiveness"&&!(["admin","political_officer"].includes(r)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ chính trị viên/quản trị viên mới ghi mốc hiệu quả.",403);
  if(["plan","lesson","library","scenario","register","inspection","resolution_task"].includes(next.type)&&!(isQualityManager(actor)&&sameUnit(actor,next)))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi mới ghi hồ sơ này.",403);
  if(existing?.type==="register"&&existing.status==="locked")throw new QualityRecordError("REGISTER_LOCKED","Sổ đăng ký đã khóa kỳ.",409);
  if(next.type==="lesson"&&next.status==="published"&&existing?.status!=="approved")throw new QualityRecordError("LESSON_NOT_APPROVED","Bài giảng chỉ phát hành sau khi phê duyệt.",409);
  if(next.type==="recognition"){
    if(!sameUnit(actor,next)&&next.learnerId!==actor.id)throw new QualityRecordError("FORBIDDEN","Đề xuất thi đua ngoài phạm vi đơn vị.",403);
    if(!existing&&next.status!=="proposed")throw new QualityRecordError("FORBIDDEN","Đề xuất mới phải ở trạng thái đề xuất.",403);
    if(existing&&next.status!==existing.status){
      const allowed=(existing.status==="proposed"&&["approved","revoked"].includes(next.status))||(existing.status==="approved"&&["announced","revoked"].includes(next.status))||(existing.status==="announced"&&next.status==="revoked");
      if(!allowed)throw new QualityRecordError("INVALID_TRANSITION","Chuyển trạng thái thi đua không hợp lệ.",409);
      if(next.learnerId===actor.id||!(["admin","political_officer","leader"].includes(r)&&sameUnit(actor,next)))
        throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền trong phạm vi mới phê duyệt/công bố thi đua.",403);
    }
    if(existing&&next.status===existing.status&&existing.createdBy!==actor.id&&!(isQualityManager(actor)&&sameUnit(actor,existing)))
      throw new QualityRecordError("FORBIDDEN","Không có quyền sửa đề xuất này.",403);
    if(existing&&existing.status!=="proposed"&&next.status===existing.status&&!(["admin","political_officer","leader"].includes(r)&&sameUnit(actor,next)))
      throw new QualityRecordError("FORBIDDEN","Hồ sơ đã phê duyệt chỉ cấp có thẩm quyền mới sửa.",403);
  }
}
const samePayload=(a:StoredQualityRecord,b:StoredQualityRecord)=>JSON.stringify({...a,version:0,updatedAt:""})===JSON.stringify({...b,version:0,updatedAt:""});
export class MemoryQualityStore{
  records=new Map<string,StoredQualityRecord>();
  list(actor:QualityActor){return [...this.records.values()].filter(r=>canReadQualityRecord(actor,r)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
  upsert(actor:QualityActor,input:any,expectedVersion?:number,backendOrigin?:{migrationBatchId:string;imported:true}){
    const existing=this.records.get(text(input?.id,160));
    if(existing?.deletedAt)throw new QualityRecordError("RECORD_DELETED","Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.",409);
    const next=normalizeQualityRecord(actor,input,existing,new Date().toISOString(),backendOrigin);
    assertCanWriteQuality(actor,next,existing);
    if(existing&&samePayload(existing,next))return{record:existing,created:false,idempotent:true};
    if(existing&&expectedVersion!==undefined&&expectedVersion!==existing.version)
      throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);
    if(existing&&expectedVersion===undefined)
      throw new QualityRecordError("VERSION_CONFLICT","Cần phiên bản hiện tại để cập nhật bản ghi.",409);
    this.records.set(next.id,next);return{record:next,created:!existing,idempotent:false};
  }
  migrate(actor:QualityActor,batchId:string,inputs:any[]){
    if(!batchId)throw new QualityRecordError("MISSING_BATCH","Thiếu mã đợt chuyển đổi.");
    let created=0,skipped=0;const errors:any[]=[];
    inputs.forEach((input,index)=>{try{
      const existing=this.records.get(text(input?.id,160));
      if(existing){skipped++;return;}
      const next=normalizeQualityRecord(actor,input,undefined,new Date().toISOString(),{migrationBatchId:batchId,imported:true});
      assertCanWriteQuality(actor,next,undefined);
      if(this.records.has(next.id)){skipped++;return;}
      this.records.set(next.id,next);created++;
    }catch(e:any){errors.push({index,code:e.code||"ERROR",error:e.message});}});
    return{batchId,created,skipped,errors,total:inputs.length};
  }
  rollback(actor:QualityActor,batchId:string){
    if(!isQualityManager(actor))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới rollback đợt chuyển đổi.",403);
    let rolledBack=0;const now=new Date().toISOString();
    for(const r of this.records.values())if(r.imported&&r.migrationBatchId===batchId&&!r.deletedAt&&r.version===1&&sameUnit(actor,r)){r.deletedAt=now;r.updatedAt=now;r.version++;rolledBack++;}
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
