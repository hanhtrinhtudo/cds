export type QualityRecordType = "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition" | "plan" | "lesson" | "library" | "interactive" | "spaced_review" | "scenario" | "register" | "inspection" | "resolution_task";
export interface QualitySubject { id:string; fullName?:string; unit?:string; organizationName?:string; villageId?:string; militiaCategory?:string; role?:string; isPartyMember?:boolean; partyMember?:boolean; }
export interface QualityQuestion { id:string; topicId?:string; questionText?:string; text?:string; options?:string[]; correctAnswers?:number[]; explanation?:string; }
export interface QualitySession { id:string; status:string; startsAt?:string; endsAt?:string; topicId?:string; planId?:string; participantUserIds?:string[]; }
export interface QualityParticipant { sessionId:string; userId:string; registrationStatus?:string; attendanceStatus?:string; status?:string; }
export interface ConfirmedResult { id:string; learnerId:string; period:string; result:string; source:string; }
export interface QualityContext { records?:StoredQualityRecord[]; questions?:QualityQuestion[]; now?:string; internal?:boolean; sessions?:QualitySession[]; participants?:QualityParticipant[]; confirmedResults?:ConfirmedResult[]; }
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
  plan:["title","basis","startsAt","endsAt","audience","program","approver","evidenceRef","planId"],lesson:["title","planId","source","instructor","versionLabel","reviewQuestions","lessonsLearned","contentRef","content","assignmentId"],library:["title","source","versionLabel","scope","contentRef","content","assignmentId"],interactive:["kind","sessionId","planId","phase","questionId","choice","correct","aggregate","opensAt","closesAt","questionText","optionsJson","gradedByBackend","answeredAt","promptId"],spaced_review:["learnerId","topicId","questionId","stage","dueAt","correct","sourceAttemptId","questionText","optionsJson","gradedByBackend","lastResult","history"],scenario:["title","topic","context","question","guidance","explanation","basis","source","versionLabel"],register:["period","learnerId","result","source","history","sourceRef","computedFrom","adjustmentBasis","adjustmentHistory","manualAdjustment"],inspection:["kind","period","basis","history","dossierRef"],resolution_task:["learnerId","title","basis","dueDate","actionPlan"]
};
const STATUSES: Record<QualityRecordType,string[]> = {
  reflection:["submitted"], remediation:["planned","in_progress","retest","completed"],
  assessment:["recorded"], effectiveness:["baseline","follow_up"], recognition:["proposed","approved","announced","revoked"], plan:["draft","registered","approved","active","closed"], lesson:["draft","submitted","approved","published","retired"], library:["draft","approved","published","retired"], interactive:["open","pre","teaching","question","post","closed","answered"], spaced_review:["scheduled","due","completed"], scenario:["draft","approved","published","retired"], register:["open","locked"], inspection:["prepared","submitted","closed"], resolution_task:["assigned","in_progress","completed"]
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
  if(r.type==="interactive"&&r.payload?.kind==="prompt"&&sameUnit(a,r))return true;
  if(r.type==="plan"&&["approved","active"].includes(r.status)&&sameUnit(a,r))return true;
  if(r.type==="recognition")return isQualityManager(a)&&sameUnit(a,r);
  return isQualityManager(a)&&sameUnit(a,r);
}
function validatePayload(type:QualityRecordType,input:any):Record<string,unknown>{
  if(!input||typeof input!=="object"||Array.isArray(input))throw new QualityRecordError("INVALID_PAYLOAD","Dữ liệu hồ sơ không hợp lệ.");
  const out:Record<string,unknown>={};
  for(const f of FIELDS[type]) if(input[f]!==undefined) out[f]=typeof input[f]==="number"?input[f]:text(input[f]);
  const req:Record<QualityRecordType,string[]>={reflection:["topicId","situationResponse","commitment"],remediation:["learnerId","topicId","reason","action","dueDate"],assessment:["learnerId","period","evidence"],effectiveness:["cohort","phase","measuredAt"],recognition:["nomineeId","category","evidence"],plan:["title","basis","approver"],lesson:["title","planId","source"],library:["title","source","scope"],interactive:["sessionId","phase"],spaced_review:["learnerId","topicId","dueAt"],scenario:["title","context","question","guidance","basis","source"],register:["learnerId","sourceRef"],inspection:["kind","period","basis"],resolution_task:["learnerId","title","basis"]};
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
  if(type==="reflection")learnerId=actor.id;
  if(type==="interactive")learnerId=payload.kind==="answer"?actor.id:"";
  if(type==="spaced_review"&&!isQualityManager(actor))learnerId=actor.id;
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
  if(type==="interactive"&&payload.kind!=="answer"){delete payload.correct;delete payload.aggregate;}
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
export function assertCanWriteQuality(actor:QualityActor,next:StoredQualityRecord,existing?:StoredQualityRecord,ctx:QualityContext={}){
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

  const all=(ctx.records||[]).filter(r=>!r.deletedAt&&r.id!==next.id);
  const nowMs=Date.parse(ctx.now||new Date().toISOString());
  const planId=text(next.payload.planId,160);
  if(planId&&["lesson","interactive","resolution_task","register"].includes(next.type)){
    const plan=all.find(r=>r.id===planId&&r.type==="plan");
    if(!plan||!["approved","active"].includes(plan.status)||plan.unit!==next.unit)throw new QualityRecordError("PLAN_NOT_APPROVED","planId phải tham chiếu kế hoạch đã phê duyệt cùng đơn vị.",422);
  }
  if(next.type==="lesson"&&next.status==="published"&&!planId)throw new QualityRecordError("PLAN_REQUIRED","Bài giảng phát hành phải truy vết kế hoạch đã phê duyệt.",422);
  for(const t of ["library","scenario"] as const)if(next.type===t&&next.status==="published"&&existing?.status!=="approved")throw new QualityRecordError("NOT_APPROVED","Học liệu/tình huống chỉ công bố sau khi phê duyệt.",409);
  if(next.type==="register"){
    const locked=all.find(r=>r.type==="register"&&r.status==="locked"&&r.unit===next.unit&&text(r.payload.period)===text(next.payload.period)&&r.id!==next.id);
    if(locked)throw new QualityRecordError("REGISTER_LOCKED","Kỳ báo cáo đã khóa; không ghi thêm/sửa dữ liệu thuộc kỳ.",409);
    if(!existing){
      const ref=text(next.payload.sourceRef,160);
      const confirmed=(ctx.confirmedResults||[]).find(x=>x.id===ref);
      const fromRecord=all.find(r=>r.id===ref&&["assessment","recognition"].includes(r.type)&&r.learnerId===next.learnerId);
      if(!confirmed&&!fromRecord)throw new QualityRecordError("REGISTER_SOURCE_REQUIRED","Sổ đăng ký phải tổng hợp từ kết quả backend đã xác nhận (sourceRef), không nhập kết quả thủ công.",422);
      if(confirmed){if(confirmed.learnerId!==next.learnerId)throw new QualityRecordError("REGISTER_SOURCE_MISMATCH","Kết quả backend không thuộc người học này.",422);
        next.payload.period=confirmed.period;next.payload.result=confirmed.result;next.payload.source=confirmed.source;next.payload.computedFrom="backend_confirmed_result";}
      else{next.payload.period=text((fromRecord!.payload as any).period)||text(next.payload.period);next.payload.result=text((fromRecord!.payload as any).result||(fromRecord!.payload as any).evidence||fromRecord!.status);next.payload.source="backend:"+fromRecord!.type;next.payload.computedFrom="backend_confirmed_result";}
      next.payload.history=JSON.stringify([{action:"aggregated",at:ctx.now||new Date().toISOString(),by:actor.id,sourceRef:ref}]);
    }else if(text(next.payload.result)!==text(existing.payload.result)){
      if(!["admin","political_officer"].includes(r))throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới điều chỉnh sổ đăng ký.",403);
      const basis=text(next.payload.adjustmentBasis);if(!basis)throw new QualityRecordError("ADJUSTMENT_BASIS_REQUIRED","Điều chỉnh thủ công phải có căn cứ.",422);
      let hist:any[]=[];try{hist=JSON.parse(text(existing.payload.adjustmentHistory)||"[]")}catch{}
      hist.push({at:ctx.now||new Date().toISOString(),by:actor.id,basis,from:existing.payload.result,to:next.payload.result,sourceRef:existing.payload.sourceRef||""});
      next.payload.adjustmentHistory=JSON.stringify(hist);next.payload.manualAdjustment="true";next.payload.sourceRef=existing.payload.sourceRef;next.payload.computedFrom=existing.payload.computedFrom;
    }
  }
  if(next.type==="resolution_task"){
    const subj=(actor.subjectDirectory||[]).find(u=>u.id===next.learnerId);
    if(!subj||!(subj.isPartyMember||subj.partyMember||subj.role==="political_officer"))throw new QualityRecordError("RESOLUTION_SCOPE","Nhiệm vụ nghị quyết chỉ giao đúng đối tượng áp dụng Quy định 19.",403);
  }
  if(next.type==="interactive"){
    const kind=text(next.payload.kind);
    if(kind==="prompt"){
      if(!(isQualityManager(actor)&&sameUnit(actor,next)))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới phát câu hỏi tương tác.",403);
      if(!["pre","mid","post"].includes(text(next.payload.phase)))throw new QualityRecordError("INVALID_PHASE","Giai đoạn câu hỏi phải là pre/mid/post.",422);
      const opens=Date.parse(text(next.payload.opensAt)),closes=Date.parse(text(next.payload.closesAt));
      if(!Number.isFinite(opens)||!Number.isFinite(closes)||closes<=opens)throw new QualityRecordError("INVALID_WINDOW","Thời gian nhận trả lời không hợp lệ.",422);
      const sess=(ctx.sessions||[]).find(x=>x.id===text(next.payload.sessionId));
      if(ctx.sessions&&!sess)throw new QualityRecordError("SESSION_NOT_FOUND","sessionId phải là buổi học tập trung thực tế, không dùng mã chuyên đề.",422);
      if(sess){if(sess.status!=="published")throw new QualityRecordError("SESSION_NOT_PUBLISHED","Chỉ phát câu hỏi trong buổi học đã công bố.",409);
        const ss=Date.parse(sess.startsAt||""),se=Date.parse(sess.endsAt||"");
        if(Number.isFinite(ss)&&opens<ss-15*60000)throw new QualityRecordError("OUTSIDE_SESSION","Thời gian câu hỏi ngoài buổi học.",422);
        if(Number.isFinite(se)&&closes>se+15*60000)throw new QualityRecordError("OUTSIDE_SESSION","Thời gian câu hỏi ngoài buổi học.",422);}
      const q=(ctx.questions||[]).find(x=>x.id===text(next.payload.questionId));
      if(ctx.questions&&!q)throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng câu hỏi backend.",422);
      if(q){next.payload.questionText=q.questionText||q.text||"";next.payload.optionsJson=JSON.stringify(q.options||[]);}
      delete next.payload.correct;delete next.payload.aggregate;
    }else if(kind==="answer"){
      if(!ctx.internal)throw new QualityRecordError("USE_INTERACTIVE_ANSWER","Trả lời tương tác phải qua endpoint backend chấm điểm.",403);
    }else throw new QualityRecordError("INVALID_KIND","Bản ghi tương tác phải là prompt hoặc answer.",422);
  }
  if(next.type==="spaced_review"&&!ctx.internal)throw new QualityRecordError("USE_SPACED_REVIEW","Lịch ôn do backend quản lý; trả lời qua endpoint ôn tập.",403);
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
  constructor(public context:QualityContext={}){}
  list(actor:QualityActor){return [...this.records.values()].filter(r=>canReadQualityRecord(actor,r)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
  upsert(actor:QualityActor,input:any,expectedVersion?:number,backendOrigin?:{migrationBatchId:string;imported:true}){
    const existing=this.records.get(text(input?.id,160));
    if(existing?.deletedAt)throw new QualityRecordError("RECORD_DELETED","Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.",409);
    const next=normalizeQualityRecord(actor,input,existing,this.context.now||new Date().toISOString(),backendOrigin);
    assertCanWriteQuality(actor,next,existing,{...this.context,records:[...this.records.values()]});
    if(existing&&samePayload(existing,next))return{record:existing,created:false,idempotent:true};
    if(existing&&expectedVersion!==undefined&&expectedVersion!==existing.version)
      throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);
    if(existing&&expectedVersion===undefined)
      throw new QualityRecordError("VERSION_CONFLICT","Cần phiên bản hiện tại để cập nhật bản ghi.",409);
    this.records.set(next.id,next);return{record:next,created:!existing,idempotent:false};
  }

  answerInteractive(actor:QualityActor,promptId:string,choice:number){
    const prompt=this.records.get(promptId);
    if(!prompt||prompt.type!=="interactive"||prompt.payload.kind!=="prompt"||!canReadQualityRecord(actor,prompt))throw new QualityRecordError("PROMPT_NOT_FOUND","Không tìm thấy câu hỏi trong buổi học.",404);
    const sess=(this.context.sessions||[]).find(x=>x.id===text(prompt.payload.sessionId));
    if(this.context.sessions&&(!sess||sess.status!=="published"))throw new QualityRecordError("SESSION_NOT_PUBLISHED","Buổi học chưa công bố hoặc đã đóng.",403);
    if(this.context.participants){const part=this.context.participants.find(x=>x.sessionId===text(prompt.payload.sessionId)&&x.userId===actor.id);
      const inScope=sess?.participantUserIds?.includes(actor.id);
      if(!part&&!inScope)throw new QualityRecordError("NOT_PARTICIPANT","Người học không thuộc đối tượng buổi học này.",403);
      if(part&&["absent","excused"].includes(String(part.attendanceStatus||"")))throw new QualityRecordError("NOT_PRESENT","Người học vắng/có phép không trả lời lớp tương tác.",403);}
    const now=this.context.now||new Date().toISOString(),nowMs=Date.parse(now);
    if(nowMs<Date.parse(text(prompt.payload.opensAt))||nowMs>Date.parse(text(prompt.payload.closesAt)))throw new QualityRecordError("OUTSIDE_WINDOW","Ngoài thời gian nhận trả lời của buổi học.",403);
    const q=(this.context.questions||[]).find(x=>x.id===text(prompt.payload.questionId));
    if(!q||!Array.isArray(q.correctAnswers))throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng backend.",422);
    if(!Number.isInteger(choice)||choice<0||choice>=(q.options||[]).length)throw new QualityRecordError("INVALID_CHOICE","Lựa chọn không hợp lệ.",422);
    const id=`interactive_answer_${prompt.payload.sessionId}_${prompt.payload.phase}_${prompt.payload.questionId}_${actor.id}`;
    const existing=this.records.get(id);if(existing)return{record:existing,created:false,idempotent:true,correct:existing.payload.correct==="true",aggregate:interactiveAggregate([...this.records.values()],promptId)};
    const correct=q.correctAnswers.length===1&&q.correctAnswers[0]===choice;
    const saved=this.upsertInternal(actor,{id,type:"interactive",status:"answered",payload:{kind:"answer",promptId,sessionId:prompt.payload.sessionId,planId:prompt.payload.planId,phase:prompt.payload.phase,questionId:prompt.payload.questionId,choice,correct:String(correct),gradedByBackend:"true",answeredAt:now}});
    return{...saved,correct,aggregate:interactiveAggregate([...this.records.values()],promptId)};
  }
  generateSpacedReviews(actor:QualityActor,attemptId:string,questions:QualityQuestion[],answers:Record<string,number[]>){
    const now=this.context.now||new Date().toISOString();const out:StoredQualityRecord[]=[];
    for(const q of questions){const sel=answers[q.id]||[];const ok=sel.length===(q.correctAnswers||[]).length&&sel.every(v=>(q.correctAnswers||[]).includes(v));if(ok)continue;
      const id=`spaced_${actor.id}_${q.id}`;const existing=this.records.get(id);
      if(existing?.payload.sourceAttemptId===attemptId){out.push(existing);continue;}
      const payload={learnerId:actor.id,topicId:q.topicId||"",questionId:q.id,stage:0,dueAt:new Date(Date.parse(now)+864e5).toISOString(),sourceAttemptId:attemptId,questionText:q.questionText||q.text||"",optionsJson:JSON.stringify(q.options||[]),gradedByBackend:"true",lastResult:"wrong",history:JSON.stringify([{at:now,sourceAttemptId:attemptId,result:"wrong"}])};
      const saved=existing?this.upsertInternal(actor,{id,type:"spaced_review",learnerId:actor.id,status:"scheduled",payload},existing.version):this.upsertInternal(actor,{id,type:"spaced_review",learnerId:actor.id,status:"scheduled",payload});
      out.push(saved.record);}
    return out;
  }
  answerSpacedReview(actor:QualityActor,id:string,choice:number){
    const existing=this.records.get(id);
    if(!existing||existing.type!=="spaced_review"||existing.learnerId!==actor.id)throw new QualityRecordError("NOT_FOUND","Không tìm thấy nhiệm vụ ôn tập.",404);
    const now=this.context.now||new Date().toISOString();
    if(Date.parse(text(existing.payload.dueAt))>Date.parse(now))throw new QualityRecordError("NOT_DUE","Câu hỏi chưa đến hạn ôn tập.",403);
    const q=(this.context.questions||[]).find(x=>x.id===text(existing.payload.questionId));
    if(!q)throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng backend.",422);
    const correct=(q.correctAnswers||[]).length===1&&q.correctAnswers![0]===choice;
    const stage=Number(existing.payload.stage||0);const intervals=[1,3,7,21];
    const completed=correct&&stage>=3;const nextStage=correct?Math.min(stage+1,3):0;
    const dueAt=new Date(Date.parse(now)+(correct?intervals[Math.min(stage,3)]:1)*864e5).toISOString();
    let history:any[]=[];try{history=JSON.parse(text(existing.payload.history)||"[]")}catch{}
    history.push({at:now,result:correct?"correct":"wrong",stage});
    const saved=this.upsertInternal(actor,{id,type:"spaced_review",learnerId:actor.id,status:completed?"completed":"scheduled",payload:{...existing.payload,stage:nextStage,dueAt,correct:String(correct),lastResult:correct?"correct":"wrong",history:JSON.stringify(history)}},existing.version);
    return{...saved,correct,explanation:q.explanation||"",dueAt,completed};
  }
  private upsertInternal(actor:QualityActor,input:any,expectedVersion?:number){
    const prev=this.context.internal;this.context.internal=true;
    try{return this.upsert(actor,input,expectedVersion)}finally{this.context.internal=prev}
  }
  migrate(actor:QualityActor,batchId:string,inputs:any[]){
    if(!batchId)throw new QualityRecordError("MISSING_BATCH","Thiếu mã đợt chuyển đổi.");
    let created=0,skipped=0;const errors:any[]=[];
    inputs.forEach((input,index)=>{try{
      const existing=this.records.get(text(input?.id,160));
      if(existing){skipped++;return;}
      const next=normalizeQualityRecord(actor,input,undefined,new Date().toISOString(),{migrationBatchId:batchId,imported:true});
      assertCanWriteQuality(actor,next,undefined,{...this.context,records:[...this.records.values()]});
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

export function interactiveAggregate(records:StoredQualityRecord[],promptId:string){
  const answers=records.filter(r=>r.type==="interactive"&&r.payload.kind==="answer"&&r.payload.promptId===promptId&&!r.deletedAt);
  const byChoice:Record<string,number>={};let correct=0;
  for(const a of answers){const c=text(a.payload.choice);byChoice[c]=(byChoice[c]||0)+1;if(a.payload.correct==="true")correct++;}
  return{total:answers.length,byChoice,correct,correctRate:answers.length?correct/answers.length:null};
}
export function dueSpacedReviews(records:StoredQualityRecord[],learnerId:string,now=new Date().toISOString()){
  return records.filter(r=>r.type==="spaced_review"&&r.learnerId===learnerId&&r.status!=="completed"&&Date.parse(text(r.payload.dueAt))<=Date.parse(now)&&!r.deletedAt);
}
