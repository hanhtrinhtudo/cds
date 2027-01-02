import { attendanceStats, isActualSession } from "./centralizedSessions";
import { resolutionAudience, resolutionEvidenceSufficient, resolutionStats } from "./resolutionLearning.ts";
import { dedupeAttemptsByIdentity, remediationSourceCandidates, resolveRemediationOutcome } from "./remediation.ts";
import { officialSummary } from "./assessment.ts";
import { formatViDate, formatViDateTime, formatViScore } from "./display.ts";
export { resolutionAudience, resolutionEvidenceSufficient, resolutionStats } from "./resolutionLearning.ts";
export type QualityRecordType = "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition" | "plan" | "lesson" | "library" | "interactive" | "spaced_review" | "scenario" | "register" | "inspection" | "resolution_task";
export interface QualitySubject { id:string; fullName?:string; unit?:string; organizationName?:string; villageId?:string; militiaCategory?:string; role?:string; position?:string; forceStatus?:string; accountStatus?:string; status?:string; isPartyMember?:boolean|string; partyMember?:boolean|string; }
export interface QualityQuestion { id:string; topicId?:string; questionText?:string; text?:string; options?:string[]; correctAnswers?:number[]; explanation?:string; }
export interface QualitySession { id:string; status:string; startsAt?:string; endsAt?:string; topicId?:string; planId?:string; participantUserIds?:string[]; }
export interface QualityParticipant { sessionId:string; userId:string; registrationStatus?:string; attendanceStatus?:string; status?:string; }
export interface ConfirmedResult { id:string; learnerId:string; period:string; result:string; source:string; score?:number|null;
  aliases?:string[]; unit?:string; kind?:string; status?:string; gradedByBackend?:boolean; submittedAt?:string;
  baselineAttemptId?:string; remediationAssignmentId?:string; }
export interface QualityContext { records?:StoredQualityRecord[]; questions?:QualityQuestion[]; now?:string; internal?:boolean; sessions?:QualitySession[]; participants?:QualityParticipant[]; confirmedResults?:ConfirmedResult[]; migration?:boolean; }
export interface QualityActor { id: string; fullName?: string; role: string; unit?: string; organizationName?: string; managementScopes?: string[]; villageId?: string; militiaCategory?: string; subjectDirectory?: QualitySubject[]; }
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
  reflection:["userId","userName","topicId","topicTitle","topicVersion","situationResponse","commitment","createdAt","assignmentId","sessionId","status","reviewNote","reviewedBy","reviewedAt","submittedAt","history"],
  remediation:["learnerId","learnerName","unitName","topicId","topicTitle","reason","action","dueDate","status","createdBy","createdAt","updatedAt","sourceAttemptId","evidenceRefs","evidenceSummary","weakTopics","baselineScore","baselineAttemptId","reviewAssignmentId","retestAttemptId","afterScore","completionEvidence","history","version"],
  assessment:["learnerId","learnerName","unitName","period","mission","result","evidence","sourceRefs","assessorName","createdAt"],
  effectiveness:["cohort","phase","measuredAt","periodStart","periodEnd","source","completionNumerator","completionDenominator","completionRate","knowledgeScoreSum","knowledgeCount","knowledgeScore","remediationNumerator","remediationDenominator","remediationRate","attendanceNumerator","attendanceDenominator","attendanceRate","note","createdBy"],
  recognition:["nomineeId","nomineeName","category","evidence","status","proposedBy","createdAt","phase05","achievementType","period","basis","sourceRefs","sourceSummary","evaluatedAt","history","confirmedBy","confirmedAt","publishedAt","revokedBy","revokedAt","decisionReason","uniqueKey"]
,
  plan:["title","basis","startsAt","endsAt","audience","program","approver","evidenceRef","planId","history"],lesson:["reviewNote","history","title","planId","topicId","source","instructor","versionLabel","reviewQuestions","lessonsLearned","contentRef","content","assignmentId","objective","contentMethod","fileId","fileName","fileMime","fileSize","fileExt","fileUploadedAt","fileUploadedBy","fileSha256","previousFiles","opening","requirement","outline","methodInstructor","methodLearner","durationTotal","durationClass","durationDiscussion","place","references","conclusion","discussionMethodLeader","discussionMethodLearner","discussionReadTime","discussionSelfTime","discussionTime","discussionPlace","discussionLead","supplementaryActivity","author","audience","unitName","effectiveFrom","effectiveTo","knowledgeUnit","knowledgeAudience","aiIndexStatus","aiIndexLabel","aiIndexTextChars","aiIndexReadableRatio","aiIndexChecksum","aiExtractorVersion","aiIndexedAt","aiChunkCount"],library:["title","topicId","source","versionLabel","scope","contentRef","content","assignmentId"],interactive:["kind","launchId","sessionId","planId","phase","questionId","choice","correct","aggregate","opensAt","closesAt","questionText","optionsJson","gradedByBackend","answeredAt","promptId"],spaced_review:["learnerId","topicId","questionId","stage","dueAt","correct","sourceAttemptId","questionText","optionsJson","gradedByBackend","lastResult","history"],scenario:["title","topic","topicId","context","question","options","guidance","explanation","basis","source","versionLabel"],register:["period","learnerId","result","source","history","sourceRef","sourceRefs","aggregate","computedFrom","adjustmentBasis","adjustmentHistory","manualAdjustment"],inspection:["kind","period","basis","history","dossierRef","learnerId","learnerName","linkedRef","linkedType","linkedPeriod","linkedResult","linkedSource","evidenceRef","outcome","decisionBasis"],resolution_task:["learnerId","title","basis","planId","dueDate","actionPlan","evidence","evidenceRef","reviewNote","reviewedBy","reviewedAt","submittedAt","audienceBasis","history"]
};
const STATUSES: Record<QualityRecordType,string[]> = {
  reflection:["submitted","reviewed","returned"], remediation:["planned","in_progress","retest","completed"],
  assessment:["recorded"], effectiveness:["baseline","follow_up"], recognition:["proposed","approved","announced","revoked"], plan:["draft","registered","approved","active","closed"], lesson:["draft","submitted","approved","published","retired"], library:["draft","approved","published","retired"], interactive:["open","pre","teaching","question","post","closed","answered"], spaced_review:["scheduled","due","completed"], scenario:["draft","approved","published","retired"], register:["open","locked"], inspection:["prepared","submitted","closed"], resolution_task:["assigned","in_progress","completed"]
};
export const QUALITY_TRANSITIONS:Record<QualityRecordType,Record<string,string[]>>={
  reflection:{submitted:["reviewed","returned"],returned:["submitted"],reviewed:[]},remediation:{planned:["in_progress","retest"],in_progress:["retest","completed"],retest:["in_progress","completed"],completed:[]},
  assessment:{recorded:[]},effectiveness:{baseline:[],follow_up:[]},
  recognition:{proposed:["approved","revoked"],approved:["announced","revoked"],announced:["revoked"],revoked:[]},
  plan:{draft:["registered"],registered:["approved"],approved:["active"],active:["closed"],closed:[]},
  lesson:{draft:["submitted"],submitted:["approved","draft"],approved:["published"],published:["retired"],retired:[]},
  library:{draft:["approved"],approved:["published"],published:["retired"],retired:[]},
  interactive:{open:["closed"],pre:["closed"],teaching:["closed"],question:["closed"],post:["closed"],closed:[],answered:[]},
  spaced_review:{scheduled:["due","completed","scheduled"],due:["completed","scheduled"],completed:["scheduled"]},
  scenario:{draft:["approved"],approved:["published"],published:["retired"],retired:[]},
  register:{open:["locked"],locked:[]},inspection:{prepared:["submitted"],submitted:["closed"],closed:[]},
  resolution_task:{assigned:["in_progress"],in_progress:["completed"],completed:[]}};
// Creation may register an already-approved plan/lesson (approver/source evidence
// is in the payload) but may never create a published/locked/closed record:
// publication and locking must be an explicit, auditable transition.
const CREATION_STATUSES:Record<QualityRecordType,string[]>={reflection:["submitted"],remediation:["planned","in_progress"],assessment:["recorded"],effectiveness:["baseline","follow_up"],recognition:["proposed"],plan:["draft","registered","approved","active"],lesson:["draft","submitted","approved"],library:["draft","approved"],interactive:["open","pre","teaching","question","post","answered"],spaced_review:["scheduled","due"],scenario:["draft","approved"],register:["open"],inspection:["prepared"],resolution_task:["assigned"]};
export const CENTRALIZED_TRANSITIONS:Record<string,string[]>={draft:["approved","cancelled"],approved:["published","cancelled"],published:["completed","cancelled"],completed:[],cancelled:[]};
export const centralizedTransitionAllowed=(from:string,to:string)=>from===to||(CENTRALIZED_TRANSITIONS[from]||[]).includes(to);
export const classifyScore=(score:number)=>score>=8?"Giỏi":score>=6.6?"Khá":score>=5?"Đạt":"Không đạt";
/* WP-03 batch 4 REG-01..04: register SSOT helpers shared by Express store,
 * repository and (mirrored) Apps Script TEST. A register row is a backend
 * aggregate of graded OFFICIAL attempts of one learner/unit/period only:
 * mock/practice/ungraded/unknown-kind results never enter it, a real 0 is
 * a valid graded score, and a retest is a separate linked attempt that is
 * added to the aggregate without overwriting the original attempt. */
export const REGISTER_PERIOD_RE=/^\d{4}-(0[1-9]|1[0-2])$/;
export const registerSourceKeys=(x:ConfirmedResult)=>[x.id,...(x.aliases||[])].map(v=>String(v||"")).filter(Boolean);
export function registerScoreOf(x:ConfirmedResult):number|null{
  const v:any=(x as any)?.score; if(v===null||v===undefined||v==="")return null;
  const n=Number(v); return Number.isFinite(n)&&n>=0&&n<=10?n:null;
}
export function isRegisterSource(x:ConfirmedResult):boolean{
  const kind=String(x?.kind||"").trim().toLowerCase();
  if(kind&&kind!=="official")return false;
  if(!kind&&x?.source&&x.source!=="backend:official_exam")return false;
  if(x?.gradedByBackend===false)return false;
  if(x?.status&&!["submitted","graded","reviewed"].includes(String(x.status)))return false;
  if(!REGISTER_PERIOD_RE.test(String(x?.period||"")))return false;
  return registerScoreOf(x)!==null;
}
export function resolveRegisterSource(ctx:QualityContext,learnerId:string,unit:string,sourceRef:string,wantedPeriod?:string){
  const ref=text(sourceRef,160);
  const found=(ctx.confirmedResults||[]).find(x=>registerSourceKeys(x).includes(ref));
  if(!found)throw new QualityRecordError("REGISTER_SOURCE_REQUIRED","Sổ đăng ký phải tổng hợp từ kết quả kiểm tra chính thức đã chấm trên máy chủ (sourceRef); thi thử/ôn tập/hồ sơ nhập tay không vào sổ.",422);
  if(!isRegisterSource(found))throw new QualityRecordError("REGISTER_SOURCE_NOT_OFFICIAL","Kết quả nguồn không phải lượt kiểm tra chính thức đã chấm (thi thử/ôn tập/chưa chấm/không rõ loại); không tổng hợp vào sổ.",422);
  if(found.learnerId!==learnerId)throw new QualityRecordError("REGISTER_SOURCE_MISMATCH","Kết quả kiểm tra chính thức không thuộc người học này.",422);
  if(found.unit&&unit&&found.unit!==unit)throw new QualityRecordError("REGISTER_UNIT_MISMATCH","Kết quả kiểm tra chính thức không thuộc đơn vị của người học.",422);
  const wanted=text(wantedPeriod);
  if(wanted&&!REGISTER_PERIOD_RE.test(wanted))throw new QualityRecordError("REGISTER_PERIOD_INVALID","Kỳ báo cáo phải theo định dạng YYYY-MM.",422);
  if(wanted&&wanted!==found.period)throw new QualityRecordError("REGISTER_PERIOD_MISMATCH","Kỳ báo cáo mâu thuẫn với kỳ của kết quả kiểm tra chính thức.",422);
  const seen=new Set<string>();const periodResults:ConfirmedResult[]=[];
  for(const x of ctx.confirmedResults||[]){
    if(x.learnerId!==learnerId||x.period!==found.period||!isRegisterSource(x))continue;
    if(x.unit&&unit&&x.unit!==unit)continue;
    const keys=registerSourceKeys(x); if(keys.some(k=>seen.has(k)))continue;
    keys.forEach(k=>seen.add(k)); periodResults.push(x);
  }
  periodResults.sort((a,b)=>String(a.submittedAt||"").localeCompare(String(b.submittedAt||""))||a.id.localeCompare(b.id));
  const scores=periodResults.map(x=>registerScoreOf(x) as number);
  const rawAverage=scores.length?scores.reduce((sum,v)=>sum+v,0)/scores.length:null;
  return{confirmed:found,period:found.period,periodResults,rawAverage,
    result:rawAverage===null?"":classifyScore(rawAverage),
    sourceRefs:periodResults.map(x=>x.id),
    aggregate:{count:periodResults.length,scoredCount:scores.length,
      averageScore:rawAverage===null?null:Math.round(rawAverage*10)/10,
      results:periodResults.map(x=>({id:x.id,aliases:registerSourceKeys(x).filter(k=>k!==x.id),
        result:classifyScore(registerScoreOf(x) as number),score:registerScoreOf(x),source:"backend:official_exam",
        ...(x.baselineAttemptId?{baselineAttemptId:x.baselineAttemptId}:{}),
        ...(x.remediationAssignmentId?{remediationAssignmentId:x.remediationAssignmentId}:{})}))}};
}
export const registerRefsOf=(r:StoredQualityRecord):string[]=>{
  let refs:any[]=[];try{refs=JSON.parse(text(r.payload?.sourceRefs)||"[]")}catch{refs=[]}
  return [...new Set([text(r.payload?.sourceRef),...(Array.isArray(refs)?refs.map(v=>text(v)):[])].filter(Boolean))];
};
export const lockedRegisterPeriods=(records:StoredQualityRecord[]=[],unit:string)=>
  new Set(records.filter(r=>r.type==="register"&&r.status==="locked"&&!r.deletedAt&&r.unit===unit)
    .map(r=>text(r.payload?.period)).filter(p=>REGISTER_PERIOD_RE.test(p)));
export function assertRegisterPeriodOpen(records:StoredQualityRecord[]=[],unit:string,period:string){
  if(period&&lockedRegisterPeriods(records,unit).has(period))
    throw new QualityRecordError("REGISTER_LOCKED","Kỳ báo cáo đã khóa cho toàn đơn vị; không ghi thêm/sửa dữ liệu thuộc kỳ, chỉ đọc và xuất sổ đã khóa.",409);
}

/** Backend grading of exactly the practiced question set. The topic bank may
 * hold far more questions than the learner was served; grading the whole bank
 * dilutes a real 5/10 into a fake score and invents wrong answers. Unknown
 * question ids are refused instead of being silently graded as wrong. */
export function gradePracticeAttempt(questions:QualityQuestion[],answers:Record<string,number[]>={},questionIds?:string[]){
  const byId=new Map(questions.map(q=>[q.id,q]));
  const ids=[...new Set(questionIds?.length?questionIds:Object.keys(answers||{}))];
  if(!ids.length)throw new QualityRecordError("NO_QUESTIONS","Lượt luyện tập không có câu hỏi backend để chấm.",422);
  const unknown=ids.filter(id=>!byId.has(id));
  if(unknown.length)throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng backend; không chấm điểm suy diễn.",422);
  let correct=0,skip=0;const graded:QualityQuestion[]=[];
  for(const id of ids){const q=byId.get(id)!;graded.push(q);const sel=answers?.[id];
    if(sel!==undefined&&!Array.isArray(sel))throw new QualityRecordError("INVALID_ANSWER","Đáp án lựa chọn không hợp lệ.",422);
    if(!Array.isArray(sel)||!sel.length){skip++;continue;}
    if(sel.some(v=>!Number.isInteger(v)||v<0||v>=(q.options||[]).length))throw new QualityRecordError("INVALID_ANSWER","Đáp án lựa chọn không hợp lệ.",422);
    const expected=q.correctAnswers||[];if(sel.length===expected.length&&sel.every(v=>expected.includes(v)))correct++;}
  const total=ids.length,wrong=total-correct-skip,score=Math.round(correct/total*100)/10;
  return{questions:graded,questionIds:ids,correctCount:correct,wrongCount:wrong,skipCount:skip,totalQuestions:total,score,classification:classifyScore(score),gradedByBackend:true};
}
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
function validatePayload(type:QualityRecordType,input:any,legacyMigration=false,actor?:QualityActor,existing?:StoredQualityRecord):Record<string,unknown>{
  if(!input||typeof input!=="object"||Array.isArray(input))throw new QualityRecordError("INVALID_PAYLOAD","Dữ liệu hồ sơ không hợp lệ.");
  const out:Record<string,unknown>={};
  for(const f of FIELDS[type]) if(input[f]!==undefined) out[f]=typeof input[f]==="number"?input[f]:text(input[f]);
  if(type==="library"){
    // Upload Thư viện một chạm: thông tin mặc định để trống vẫn lưu được;
    // máy chủ tự điền từ tên file/đơn vị, sửa bản cũ thì giữ giá trị cũ.
    const old=existing?.payload||{}; const unit=unitOf(actor||{id:"",role:""})||text(old.unitName||old.knowledgeUnit||existing?.unit,200);
    if(!text(out.title)) out.title=text(old.title,4000)||text(input.fileName,4000).replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim()||"Tài liệu học tập";
    if(!text(out.source)) out.source=text(old.source,4000)||(unit?`Tài liệu của ${unit}`:"Tài liệu học tập");
    if(!text(out.scope)) out.scope=text(old.scope,4000)||(unit?`Người học thuộc ${unit}`:"Người học trong đơn vị");
    if(!text(out.versionLabel)) out.versionLabel=text(old.versionLabel,4000)||"Bản 1";
  }
  const req:Record<QualityRecordType,string[]>={reflection:["topicId","situationResponse","commitment"],remediation:["learnerId","topicId","reason","action","dueDate"],assessment:["learnerId","period","evidence"],effectiveness:["cohort","phase","measuredAt"],recognition:["nomineeId","category","evidence"],plan:["title","basis","approver"],lesson:["title","planId","source"],library:["title","source","scope"],interactive:["sessionId","phase"],spaced_review:["learnerId","topicId","dueAt"],scenario:["title","context","question","guidance","basis","source"],register:["learnerId","sourceRef"],inspection:["kind","period","basis"],resolution_task:["learnerId","title","basis","planId","dueDate"]};
  for(const f of req[type]) if(!text(out[f]))throw new QualityRecordError("MISSING_FIELD",`Thiếu trường bắt buộc: ${f}.`);
  if(type==="assessment"){if(input.mission!==undefined&&input.mission!==""){const n=Number(input.mission);if(!Number.isFinite(n)||n<1||n>5)throw new QualityRecordError("INVALID_SCORE","Điểm nhiệm vụ phải từ 1 đến 5.");out.mission=n;}if(!text(out.result)&&out.mission===undefined)throw new QualityRecordError("MISSING_FIELD","Đánh giá phải có kết luận kèm minh chứng, không suy từ thang điểm.");}
  if(type==="effectiveness"){
    // Real metrics only: every rate is derived server-side from an explicit
    // numerator/denominator with source and period. No arbitrary 1-5 scale.
    delete out.missionScore;
    // Confirmed legacy migration preserves historical effectiveness rows
    // created before source/period/metric provenance existed; new writes
    // remain strict. Rollback scope still protects imported rows.
    if(!legacyMigration&&(!text(out.source)||!text(out.periodStart)||!text(out.periodEnd)))throw new QualityRecordError("EFFECTIVENESS_SOURCE_REQUIRED","Mốc hiệu quả phải ghi nguồn dữ liệu và kỳ đo (từ ngày–đến ngày).",422);
    const ps=Date.parse(text(out.periodStart)),pe=Date.parse(text(out.periodEnd));
    if((out.periodStart||out.periodEnd)&&(!Number.isFinite(ps)||!Number.isFinite(pe)||pe<ps))throw new QualityRecordError("INVALID_PERIOD","Kỳ đo hiệu quả không hợp lệ.",422);
    const pairs:[string,string,string][]=[["completionNumerator","completionDenominator","completionRate"],["remediationNumerator","remediationDenominator","remediationRate"],["attendanceNumerator","attendanceDenominator","attendanceRate"]];
    let metrics=0;
    for(const[numF,denF,rateF]of pairs){const hasNum=input[numF]!==undefined&&input[numF]!=="",hasDen=input[denF]!==undefined&&input[denF]!=="";
      if(hasNum!==hasDen)throw new QualityRecordError("METRIC_PAIR_REQUIRED",`Chỉ số ${rateF} phải có đủ tử số và mẫu số.`,422);
      if(!hasNum){if(!(legacyMigration&&Number.isFinite(Number(out[rateF]))&&Number(out[rateF])>=0&&Number(out[rateF])<=100))delete out[rateF];else metrics++;continue;}
      const num=Number(input[numF]),den=Number(input[denF]);
      if(!Number.isInteger(num)||!Number.isInteger(den)||num<0||den<=0||num>den)throw new QualityRecordError("INVALID_METRIC",`Tử số/mẫu số của ${rateF} không hợp lệ.`,422);
      out[numF]=num;out[denF]=den;out[rateF]=Math.round(num/den*1000)/10;metrics++;}
    const hasSum=input.knowledgeScoreSum!==undefined&&input.knowledgeScoreSum!=="",hasCount=input.knowledgeCount!==undefined&&input.knowledgeCount!=="";
    if(hasSum!==hasCount)throw new QualityRecordError("METRIC_PAIR_REQUIRED","Điểm nhận thức phải có tổng điểm và số lượt kiểm tra chính thức.",422);
    if(hasSum){const sum=Number(input.knowledgeScoreSum),count=Number(input.knowledgeCount);
      if(!Number.isFinite(sum)||!Number.isInteger(count)||count<=0||sum<0||sum>count*10)throw new QualityRecordError("INVALID_METRIC","Tổng điểm/số lượt kiểm tra chính thức không hợp lệ.",422);
      out.knowledgeScoreSum=Math.round(sum*10)/10;out.knowledgeCount=count;out.knowledgeScore=Math.round(sum/count*10)/10;metrics++;}
    else delete out.knowledgeScore;
    if(!legacyMigration&&!metrics)throw new QualityRecordError("METRIC_REQUIRED","Mốc hiệu quả phải có ít nhất một chỉ số thật kèm tử số/mẫu số.",422);
  }
  if(type==="remediation")for(const f of["baselineScore","afterScore"]){if(input[f]===undefined||input[f]==="")continue;const n=Number(input[f]);if(!Number.isFinite(n)||n<0||n>10)throw new QualityRecordError("INVALID_SCORE",`Điểm ${f} phải từ 0 đến 10.`);out[f]=n;}
  return out;
}
export function normalizeQualityRecord(actor:QualityActor,input:any,existing?:StoredQualityRecord,now=new Date().toISOString(),backendOrigin?:{migrationBatchId:string;imported:true}):StoredQualityRecord{
  const type=input?.type as QualityRecordType;
  if(!TYPES.includes(type))throw new QualityRecordError("INVALID_TYPE","Loại hồ sơ không hợp lệ.");
  const rawPayload=(input.payload&&typeof input.payload==="object")?input.payload:input;
  // Top-level status is authoritative; a stale payload.status from the
  // previous version is overwritten below, never stored as a contradiction.
  const topLearner=text(input.learnerId,160),payloadLearner=text(rawPayload?.learnerId||rawPayload?.nomineeId,160);
  if(topLearner&&payloadLearner&&topLearner!==payloadLearner)
    throw new QualityRecordError("SUBJECT_CONTRADICTION","Đối tượng bản ghi và đối tượng trong payload mâu thuẫn nhau.",409);
  if(type==="reflection"){
    const declared=[topLearner,text(rawPayload?.userId,160)].filter(Boolean);
    const owner=existing?.learnerId||actor.id;
    if(declared.some(id=>id!==owner))
      throw new QualityRecordError("FORBIDDEN","Không được ghi bài thu hoạch dưới danh nghĩa người học khác.",403);
  }
  const payload=validatePayload(type,input.payload||input,!!backendOrigin,actor,existing);
  const id=text(input.id||payload.id,160); if(!id)throw new QualityRecordError("MISSING_ID","Thiếu mã bản ghi.");
  let learnerId=text(input.learnerId||payload.learnerId||payload.userId||payload.nomineeId,160);
  if(["remediation","assessment","recognition"].includes(type)&&!learnerId)throw new QualityRecordError("MISSING_SUBJECT_ID","Hồ sơ bắt buộc có ID đối tượng hợp lệ.",422);
  if(type==="reflection")learnerId=existing?.learnerId||actor.id;
  if(type==="interactive")learnerId=payload.kind==="answer"?actor.id:"";
  if(type==="spaced_review"&&!isQualityManager(actor))learnerId=actor.id;
  if(["effectiveness","plan","lesson","library","scenario"].includes(type))learnerId="";
  // Kiểm tra lại/phúc khảo gắn với người học cụ thể; phúc tra có thể theo kỳ/đơn vị.
  if(type==="inspection"){const alias:Record<string,string>={phuc_tra:"inspection",phuc_khao:"appeal",kiem_tra_lai:"retest"};payload.kind=alias[text(payload.kind)]||text(payload.kind);
    // INS-03: phúc tra is a unit/period dossier — never attach a (possibly
    // fake) learner; the learner selector only applies to retest/appeal.
    if(payload.kind==="inspection"){learnerId="";delete payload.learnerId;delete payload.learnerName;}
    else if(learnerId)payload.learnerId=learnerId;}
  if(type==="recognition"&&!learnerId)learnerId=text(input.nomineeId||payload.nomineeId,160);
  let status=text(input.status||payload.status,60);
  if(type==="reflection"&&!status)status=existing?.status||"submitted"; if(type==="assessment")status="recorded";
  if(type==="effectiveness")status=text(payload.phase,60);
  if(!STATUSES[type].includes(status))throw new QualityRecordError("INVALID_STATUS","Trạng thái hồ sơ không hợp lệ.");
  let subject:QualitySubject|undefined;
  if(learnerId){
    subject=(actor.subjectDirectory||[]).find(u=>u.id===learnerId);
    if(actor.subjectDirectory&&!subject)throw new QualityRecordError("SUBJECT_NOT_FOUND","Đối tượng hồ sơ không tồn tại trong dữ liệu backend chính thức.",422);
  }
  if(subject){
    // Display identity comes from the subject directory, never from the
    // client payload (which may carry the acting manager's own name).
    if(type==="remediation"||type==="assessment"){payload.learnerId=subject.id;payload.learnerName=subject.fullName||subject.id;payload.unitName=text(subject.organizationName||subject.unit,200);}
    if(type==="recognition"){payload.nomineeId=subject.id;payload.nomineeName=subject.fullName||subject.id;}
    if(type==="register"||type==="resolution_task"||type==="spaced_review"||type==="inspection"){payload.learnerId=subject.id;if(type==="inspection")payload.learnerName=subject.fullName||subject.id;}
  }
  if(type==="interactive"&&payload.kind!=="answer"){delete payload.correct;delete payload.aggregate;}
  const verifiedUnit=subject?text(subject.organizationName||subject.unit,200):"";
  const record:StoredQualityRecord={id,type,learnerId,unit:verifiedUnit||unitOf(actor),
    villageId:subject?.villageId||(type==="reflection"?actor.villageId:undefined),militiaCategory:subject?.militiaCategory||(type==="reflection"?actor.militiaCategory:undefined),
    createdBy:existing?.createdBy||actor.id,assignedTo:learnerId||undefined,status,payload,
    version:existing?existing.version+1:1,createdAt:existing?.createdAt||(Number.isFinite(Date.parse(text(payload.createdAt)))?text(payload.createdAt,60):now),updatedAt:now,
    migrationBatchId:existing?.migrationBatchId||backendOrigin?.migrationBatchId,imported:existing?!!existing.imported:!!backendOrigin?.imported};
  // Server-derived identity fields; frontend cannot impersonate another creator.
  if(type==="reflection"){payload.userId=learnerId;payload.userName=existing?text(existing.payload.userName)||text(payload.userName)||learnerId:actor.fullName||text(payload.userName)||actor.id;}
  // createdBy/proposedBy are the acting account id from the verified session
  // (existing record wins on update), never a client-supplied display name.
  if(type==="recognition")payload.proposedBy=existing?.createdBy||actor.id;
  if(type==="remediation"||type==="effectiveness")payload.createdBy=existing?.createdBy||actor.id;
  if(type==="assessment")payload.assessorName=actor.fullName||text(payload.assessorName)||actor.id;
  if(type==="remediation"||type==="recognition"||type==="reflection")payload.status=status;
  if(type==="reflection"&&existing&&status!=="submitted"){payload.reviewedBy=actor.id;payload.reviewedAt=now;}
  if(type==="reflection"){let hist:any[]=[];try{hist=JSON.parse(text(existing?.payload.history)||"[]")}catch{}const changed=!existing||existing.status!==status||text(existing.payload.situationResponse)!==text(payload.situationResponse)||text(existing.payload.commitment)!==text(payload.commitment);if(changed)hist.push({action:status,at:now,by:actor.id,from:existing?.status||null,reviewNote:text(payload.reviewNote)||undefined});payload.history=JSON.stringify(hist);payload.submittedAt=status==="submitted"?now:text(existing?.payload.submittedAt)||now;}
  // Invalid client dates never reach storage/display as "Invalid Date".
  for(const f of["createdAt","dueDate","measuredAt","periodStart","periodEnd"])if(payload[f]&&!Number.isFinite(Date.parse(text(payload[f]))))delete payload[f];
  if(payload.topicTitle&&payload.topicId&&text(payload.topicTitle)===text(payload.topicId))payload.topicTitle="Bài học";
  return record;
}
export function assertCanWriteQuality(actor:QualityActor,next:StoredQualityRecord,existing?:StoredQualityRecord,ctx:QualityContext={}){
  const r=role(actor);
  if(existing&&(next.type!==existing.type||next.learnerId!==existing.learnerId||next.unit!==existing.unit||next.migrationBatchId!==existing.migrationBatchId||!!next.imported!==!!existing.imported||next.createdBy!==existing.createdBy))
    throw new QualityRecordError("IMMUTABLE_FIELD","Không được thay đổi loại hồ sơ, đối tượng, đơn vị hoặc nguồn gốc bản ghi sau khi tạo.",409);
  if(existing&&!(isQualityManager(actor)&&sameUnit(actor,existing))&&existing.createdBy!==actor.id&&existing.learnerId!==actor.id)
    throw new QualityRecordError("FORBIDDEN","Không có quyền trên bản ghi hiện hữu.",403);
  if(existing&&!canReadQualityRecord(actor,existing))throw new QualityRecordError("FORBIDDEN","Không có quyền truy cập bản ghi này.",403);
  if(next.type==="reflection"&&next.learnerId!==actor.id&&!(existing&&isQualityManager(actor)&&sameUnit(actor,existing)))throw new QualityRecordError("FORBIDDEN","Chỉ được ghi thảo luận của chính mình.",403);
  // Review is a manager decision on someone else's reflection: the learner
  // (even a manager acting as learner) can never approve/return their own.
  if(next.type==="reflection"&&["reviewed","returned"].includes(next.status)&&!ctx.internal&&!ctx.migration&&!(existing&&isQualityManager(actor)&&sameUnit(actor,existing)&&existing.learnerId!==actor.id))
    throw new QualityRecordError("REFLECTION_SELF_REVIEW_FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi mới duyệt/trả lại bài thu hoạch; người học không tự duyệt bài của mình.",403);
  if(["remediation","assessment"].includes(next.type)&&!(isQualityManager(actor)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi đơn vị mới ghi hồ sơ này.",403);
  if(next.type==="effectiveness"&&!(["admin","political_officer"].includes(r)&&sameUnit(actor,next)))
    throw new QualityRecordError("FORBIDDEN","Chỉ chính trị viên/quản trị viên mới ghi mốc hiệu quả.",403);
  if(["plan","lesson","library","scenario","register","inspection"].includes(next.type)&&!(isQualityManager(actor)&&sameUnit(actor,next)))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi mới ghi hồ sơ này.",403);
  if(existing?.type==="register"&&existing.status==="locked"&&!(next.status==="locked"&&JSON.stringify(next.payload)===JSON.stringify(existing.payload)))throw new QualityRecordError("REGISTER_LOCKED","Sổ đăng ký đã khóa kỳ.",409);
  // Centralized lifecycle: creation starts at an initial status, updates move
  // only along QUALITY_TRANSITIONS, and a same-status retry is idempotent
  // (re-publishing an already published lesson with identical payload is a
  // no-op, not a contradiction). Published content is immutable in place.
  if(!existing&&!ctx.internal&&!CREATION_STATUSES[next.type].includes(next.status))
    throw new QualityRecordError("INVALID_INITIAL_STATUS",next.type==="lesson"&&next.status==="published"?"Bài giảng chỉ phát hành sau khi phê duyệt, không tạo trực tiếp ở trạng thái đã phát hành.":`Bản ghi ${next.type} không được tạo trực tiếp ở trạng thái ${next.status}.`,409);
  if(existing&&next.status!==existing.status&&!(QUALITY_TRANSITIONS[next.type][existing.status]||[]).includes(next.status))
    throw new QualityRecordError(next.type==="lesson"&&next.status==="published"?"LESSON_NOT_APPROVED":"INVALID_TRANSITION",
      next.status==="published"?"Chỉ phát hành sau khi phê duyệt.":`Chuyển trạng thái ${next.type} từ ${existing.status} sang ${next.status} không hợp lệ.`,409);
  if(existing&&existing.status==="published"&&["lesson","library","scenario"].includes(next.type)&&next.status==="published"&&JSON.stringify({...next.payload,history:existing.payload.history})!==JSON.stringify(existing.payload))
    throw new QualityRecordError("PUBLISHED_IMMUTABLE","Học liệu đã phát hành không sửa nội dung tại chỗ; hãy lưu trữ và tạo phiên bản mới.",409);

  const all=(ctx.records||[]).filter(r=>!r.deletedAt&&r.id!==next.id);
  // Reflection idempotency is scoped to learner + topic + assignment/session.
  // A remedial assignment or a different centralized session on the same
  // topic is a legitimate distinct reflection, while a retry in the same
  // scope (or an unscoped exact-content retry, BUG-06) remains a duplicate.
  const reflectionScope=(r:StoredQualityRecord)=>({assignmentId:text(r.payload.assignmentId),sessionId:text(r.payload.sessionId)});
  const sameReflectionScope=(r:StoredQualityRecord)=>{const a=reflectionScope(r),b=reflectionScope(next);return a.assignmentId===b.assignmentId&&a.sessionId===b.sessionId;};
  const unscopedReflection=(r:StoredQualityRecord)=>{const s=reflectionScope(r);return !s.assignmentId&&!s.sessionId;};
  if(next.type==="reflection"&&!existing&&!ctx.migration){
    const dup=all.find(r=>r.type==="reflection"&&r.learnerId===next.learnerId&&text(r.payload.topicId)===text(next.payload.topicId)&&sameReflectionScope(r));
    if(dup&&(dup.status==="reviewed"||(text(dup.payload.situationResponse)===text(next.payload.situationResponse)&&text(dup.payload.commitment)===text(next.payload.commitment))))
      throw new QualityRecordError("REFLECTION_DUPLICATE","Bài thu hoạch của chuyên đề này đã được ghi nhận; hãy cập nhật bản hiện hành, không tạo bản trùng.",409);
  }
  const nowMs=Date.parse(ctx.now||new Date().toISOString());
  const planId=text(next.payload.planId,160);
  if(planId&&["lesson","interactive","resolution_task","register"].includes(next.type)){
    const plan=all.find(r=>r.id===planId&&r.type==="plan");
    const planOk=plan&&plan.unit===next.unit&&(next.type==="resolution_task"&&existing?["approved","active","closed"].includes(plan.status):["approved","active"].includes(plan.status));
    if(!planOk)throw new QualityRecordError("PLAN_NOT_APPROVED","planId phải tham chiếu kế hoạch đã phê duyệt cùng đơn vị.",422);
  }
  if(next.type==="lesson"&&next.status==="published"&&!planId)throw new QualityRecordError("PLAN_REQUIRED","Bài giảng phát hành phải truy vết kế hoạch đã phê duyệt.",422);
  // WP-03 batch 1: PLAN01-04 / LES01-04. Backend rules (Express via this
  // module; Apps Script mirrors qualityPlanLessonAssert_).
  if((next.type==="plan"||next.type==="lesson")&&!ctx.migration){
    const norm=(v:unknown)=>text(v).toLocaleLowerCase("vi").replace(/\s+/g," ");
    const coreChanged=(fields:string[])=>!!existing&&fields.some(f=>text(next.payload[f])!==text(existing.payload[f]));
    const stampHistory=()=>{ if(existing&&existing.status===next.status){next.payload.history=existing.payload.history;return;}
      let hist:any[]=[];try{hist=JSON.parse(text(existing?.payload.history)||"[]")}catch{}
      hist.push({action:next.status,at:ctx.now||new Date().toISOString(),by:actor.id,from:existing?.status||null,...(text(next.payload.reviewNote)?{reviewNote:text(next.payload.reviewNote)}:{})});
      next.payload.history=JSON.stringify(hist); };
    if(next.type==="plan"){
      const starts=Date.parse(text(next.payload.startsAt)),ends=Date.parse(text(next.payload.endsAt));
      // PLAN01: valid period; approved/active plans are complete + evidenced.
      if((next.payload.startsAt||next.payload.endsAt)&&(!Number.isFinite(starts)||!Number.isFinite(ends)||ends<starts))
        throw new QualityRecordError("PLAN_PERIOD_INVALID","Thời gian kế hoạch không hợp lệ: kết thúc phải sau hoặc bằng bắt đầu.",422);
      if(["approved","active"].includes(next.status)&&(!text(next.payload.audience)||!text(next.payload.program)||!text(next.payload.startsAt)||!text(next.payload.endsAt)||!text(next.payload.evidenceRef)))
        throw new QualityRecordError("PLAN_INCOMPLETE","Kế hoạch phê duyệt/thực hiện phải có đối tượng, nội dung/chương trình, thời gian và minh chứng phê duyệt.",422);
      // PLAN02: no duplicate live plan (same unit/title/basis, overlapping period).
      if(next.status!=="closed"&&all.some(x=>x.type==="plan"&&x.unit===next.unit&&x.status!=="closed"&&norm(x.payload.title)===norm(next.payload.title)&&norm(x.payload.basis)===norm(next.payload.basis)
        &&(!Number.isFinite(starts)||!Number.isFinite(Date.parse(text(x.payload.startsAt)))||(starts<=Date.parse(text(x.payload.endsAt))&&Date.parse(text(x.payload.startsAt))<=ends))))
        throw new QualityRecordError("PLAN_DUPLICATE","Đã có kế hoạch đang hiệu lực cùng tên, căn cứ và thời gian; hãy cập nhật kế hoạch hiện hữu.",409);
      // PLAN03: approval authority + approved/closed content is immutable.
      if((!existing&&["approved","active"].includes(next.status))||(existing&&existing.status!==next.status&&["approved","active","closed"].includes(next.status))){
        if(!["admin","leader","political_officer"].includes(r))throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới ghi nhận phê duyệt, đưa vào thực hiện hoặc đóng kế hoạch.",403);}
      if(existing?.status==="closed"&&JSON.stringify(next.payload)!==JSON.stringify(existing.payload))
        throw new QualityRecordError("PLAN_CLOSED","Kế hoạch đã đóng không sửa tại chỗ; lập kế hoạch mới nếu có căn cứ mới.",409);
      if(existing&&["approved","active"].includes(existing.status)&&coreChanged(["title","basis","approver","audience","program","startsAt","endsAt","evidenceRef"]))
        throw new QualityRecordError("PLAN_APPROVED_IMMUTABLE","Kế hoạch đã phê duyệt không sửa nội dung cốt lõi tại chỗ.",409);
      // PLAN04: cannot close while lessons under the plan are unfinished;
      // cannot activate a plan whose period has already ended.
      if(existing&&next.status==="closed"&&existing.status!=="closed"&&all.some(x=>x.type==="lesson"&&text(x.payload.planId)===next.id&&["draft","submitted","approved"].includes(x.status)))
        throw new QualityRecordError("PLAN_HAS_UNFINISHED_LESSONS","Chưa đóng kế hoạch khi còn bài giảng đang soạn/trình duyệt/chưa phát hành thuộc kế hoạch.",409);
      if(next.status==="active"&&Number.isFinite(ends)&&ends<nowMs)
        throw new QualityRecordError("PLAN_PERIOD_ENDED","Kế hoạch đã hết thời gian thực hiện, không đưa vào thực hiện.",422);
    }else{
      // LES01: submitted/approved/published lessons are complete and the
      // declared content method matches the stored content/file.
      if(["submitted","approved","published"].includes(next.status)){
        const method=text(next.payload.contentMethod);
        const hasContent=method==="upload"?!!(text(next.payload.fileId)&&text(next.payload.fileName))
          :method==="direct"?!!(text(next.payload.content)||text(next.payload.contentRef))
          :!!(text(next.payload.fileId)||text(next.payload.content)||text(next.payload.contentRef));
        // Upload có file: mục tiêu/câu hỏi củng cố nằm trong file, không bắt
        // nhập lại ở submitted/approved/published. Direct vẫn bắt mục tiêu +
        // nội dung (submitted/approved), phát hành thêm câu hỏi củng cố.
        const uploadWithFile=method==="upload"&&hasContent;
        if(!text(next.payload.instructor)||!text(next.payload.versionLabel)||!hasContent
          ||(!uploadWithFile&&!text(next.payload.objective))
          ||(!uploadWithFile&&next.status==="published"&&!text(next.payload.reviewQuestions)))
          throw new QualityRecordError("LESSON_INCOMPLETE","Bài giảng trình duyệt/phát hành phải có cán bộ giảng dạy, phiên bản, nội dung/file đúng phương thức đã chọn; soạn trực tiếp thêm mục tiêu, phát hành thêm câu hỏi củng cố (tải file có sẵn không bắt nhập lại).",422);
      }
      // LES02: review authority, return note, no self-approval (non-admin).
      if(existing&&existing.status!==next.status&&[["submitted","approved"],["submitted","draft"],["approved","published"],["published","retired"]].some(([a,b])=>a===existing.status&&b===next.status)){
        if(!["admin","leader","political_officer"].includes(r))throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới phê duyệt, trả lại, phát hành hoặc lưu trữ bài giảng.",403);
        if(next.status==="draft"&&!text(next.payload.reviewNote))throw new QualityRecordError("REVIEW_NOTE_REQUIRED","Trả lại bài giảng phải ghi nhận xét để bổ sung.",422);
        if(["approved","published"].includes(next.status)&&r!=="admin"&&actor.id===existing.createdBy)
          throw new QualityRecordError("FORBIDDEN","Người soạn bài giảng không tự phê duyệt/phát hành bài của mình.",403);
      }
      if(!existing&&["submitted","approved"].includes(next.status)&&next.status==="approved"&&!["admin","leader","political_officer"].includes(r))
        throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới ghi nhận bài giảng đã phê duyệt.",403);
      // LES03: one live version label per plan+title; one published version.
      if(next.status!=="retired"&&all.some(x=>x.type==="lesson"&&x.unit===next.unit&&x.status!=="retired"&&text(x.payload.planId)===planId&&norm(x.payload.title)===norm(next.payload.title)&&norm(x.payload.versionLabel)===norm(next.payload.versionLabel)&&text(next.payload.versionLabel)))
        throw new QualityRecordError("LESSON_DUPLICATE","Đã có bài giảng cùng kế hoạch, tên và phiên bản; hãy cập nhật bản hiện hữu hoặc tạo phiên bản khác.",409);
      if(next.status==="published"&&all.some(x=>x.type==="lesson"&&x.status==="published"&&text(x.payload.planId)===planId&&norm(x.payload.title)===norm(next.payload.title)))
        throw new QualityRecordError("LESSON_VERSION_PUBLISHED","Đã có phiên bản bài giảng này đang phát hành; lưu trữ bản cũ trước khi phát hành bản mới.",409);
      // LES04: submitted/approved/published/retired content is locked;
      // edit only in draft (return first), new version after publish.
      if(existing&&["submitted","approved","published","retired"].includes(existing.status)
        &&coreChanged(["title","planId","topicId","source","instructor","versionLabel","objective","content","contentRef","contentMethod","fileId","fileName","reviewQuestions","opening","requirement","outline","methodInstructor","methodLearner","durationTotal","durationClass","durationDiscussion","place","references","conclusion","discussionMethodLeader","discussionMethodLearner","discussionReadTime","discussionSelfTime","discussionTime","discussionPlace","discussionLead","supplementaryActivity","author","audience","unitName","effectiveFrom","effectiveTo","knowledgeUnit","knowledgeAudience"]))
        throw new QualityRecordError("LESSON_LOCKED","Bài giảng đã trình duyệt/phát hành không sửa nội dung tại chỗ; trả lại dự thảo hoặc tạo phiên bản mới.",409);
    }
    stampHistory();
  }
  for(const t of ["library","scenario"] as const)if(next.type===t&&next.status==="published"&&existing?.status!=="approved"&&existing?.status!=="published")throw new QualityRecordError("NOT_APPROVED","Học liệu/tình huống chỉ công bố sau khi phê duyệt.",409);
  // Chỉ phát hành nội dung đủ căn cứ để người học mở và đối chiếu được.
  if(next.type==="library"&&next.status==="published"&&(!text(next.payload.versionLabel)||!text(next.payload.scope)||(!text(next.payload.content)&&!text(next.payload.contentRef)&&!text(next.payload.fileId))))
    throw new QualityRecordError("LIBRARY_INCOMPLETE","Học liệu thư viện chỉ phát hành khi có nguồn, phiên bản, phạm vi sử dụng và nội dung/đường dẫn được phép.",422);
  // Ít nhất hai phương án khác nhau: một phương án duy nhất (hoặc trùng nhau)
  // phát hành xong sẽ bị giao diện người học lọc mất, thành bản vô hình.
  const scenarioOptionSet=new Set(text(next.payload.options).split(/\n|;/).map(x=>x.trim()).filter(Boolean));
  if(next.type==="scenario"&&next.status==="published"&&(!text(next.payload.topic)&&!text(next.payload.topicId)||scenarioOptionSet.size<2||!text(next.payload.explanation)||!text(next.payload.versionLabel)))
    throw new QualityRecordError("SCENARIO_INCOMPLETE","Tình huống chỉ phát hành khi có chủ đề, ít nhất hai phương án xử lý khác nhau, giải thích, căn cứ, nguồn và phiên bản.",422);
  // REG-03 period lock is whole unit-period, not one row: every quality
  // write carrying that period (assessment/recognition/inspection/
  // effectiveness overlap, remediation completion linked to a retest in
  // the period) is refused once any register of the unit-period is locked.
  // An identical retry of the existing row is a no-op read-back, and the
  // open->locked transition itself stays allowed so the whole period can
  // be frozen row by row. Locked rows remain readable/exportable.
  {
    const identicalRetry=!!existing&&next.status===existing.status&&JSON.stringify(next.payload)===JSON.stringify(existing.payload);
    const lockTransition=next.type==="register"&&!!existing&&existing.status==="open"&&next.status==="locked";
    if(!identicalRetry&&!lockTransition){
      const periods=new Set<string>();
      const ownPeriod=text(next.payload.period);
      // INS exception: an appeal/retest/phúc tra dossier may be opened and
      // processed for a locked period — it never rewrites the locked
      // register (register writes themselves stay blocked above/below).
      if(["register","assessment","recognition"].includes(next.type)&&REGISTER_PERIOD_RE.test(ownPeriod))periods.add(ownPeriod);
      if(existing&&["register","assessment","recognition"].includes(existing.type)&&REGISTER_PERIOD_RE.test(text(existing.payload.period)))periods.add(text(existing.payload.period));
      if(next.type==="effectiveness"){
        const ps=Date.parse(text(next.payload.periodStart)),pe=Date.parse(text(next.payload.periodEnd));
        if(Number.isFinite(ps)&&Number.isFinite(pe))for(let t=new Date(ps);t<=new Date(pe);t=new Date(t.getFullYear(),t.getMonth()+1,1))
          periods.add(`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,"0")}`);
      }
      if(next.type==="remediation"&&next.status==="completed"&&text(next.payload.retestAttemptId)){
        const retest=(ctx.confirmedResults||[]).find(x=>registerSourceKeys(x).includes(text(next.payload.retestAttemptId)));
        if(retest&&REGISTER_PERIOD_RE.test(retest.period))periods.add(retest.period);
      }
      for(const period of periods)assertRegisterPeriodOpen(all,next.unit,period);
    }
  }
  if(next.type==="register"){
    if(existing&&existing.status!=="locked"&&next.status==="locked"&&!["admin","political_officer","leader"].includes(r))
      throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới khóa kỳ sổ đăng ký.",403);
    if(!existing){
      // REG-01: client result/source/aggregate/adjustment fields are never
      // trusted; the row is recomputed from graded official attempts only.
      const ref=text(next.payload.sourceRef,160);
      delete next.payload.result;delete next.payload.source;delete next.payload.sourceRefs;
      delete next.payload.aggregate;delete next.payload.computedFrom;delete next.payload.history;
      delete next.payload.adjustmentBasis;delete next.payload.adjustmentHistory;delete next.payload.manualAdjustment;
      const resolved=resolveRegisterSource(ctx,next.learnerId,next.unit,ref,text(next.payload.period));
      // Lock check after period derivation: omitting period cannot bypass.
      assertRegisterPeriodOpen(all,next.unit,resolved.period);
      const dup=all.find(x=>x.type==="register"&&x.learnerId===next.learnerId&&x.unit===next.unit&&
        (text(x.payload.period)===resolved.period||registerRefsOf(x).some(k=>resolved.sourceRefs.includes(k)||registerSourceKeys(resolved.confirmed).includes(k))));
      if(dup&&!ctx.migration)throw new QualityRecordError("REGISTER_DUPLICATE","Người học đã có sổ đăng ký cho kỳ này; lượt kiểm tra lại được liên kết vào bản hiện hữu, không tạo bản trùng.",409);
      next.payload.period=resolved.period;next.payload.result=resolved.result;
      next.payload.source="backend:official_exam";next.payload.computedFrom="backend_confirmed_result";
      next.payload.sourceRef=resolved.confirmed.id;
      next.payload.sourceRefs=JSON.stringify(resolved.sourceRefs);
      next.payload.aggregate=JSON.stringify(resolved.aggregate);
      next.payload.history=JSON.stringify([{action:"aggregated",at:ctx.now||new Date().toISOString(),by:actor.id,sourceRef:resolved.confirmed.id,sourceRefs:resolved.sourceRefs}]);
    }else{
      // REG-03 adjustment: source identity/aggregate/history are server
      // owned. A manual result change needs authority + basis and appends
      // adjustment history; it never overwrites the source attempts.
      const resultChanged=text(next.payload.result)!==text(existing.payload.result);
      const statusChanged=next.status!==existing.status;
      const clientBasis=text(next.payload.adjustmentBasis);
      next.payload.learnerId=existing.learnerId;next.payload.period=existing.payload.period;
      next.payload.sourceRef=existing.payload.sourceRef;next.payload.sourceRefs=existing.payload.sourceRefs;
      next.payload.aggregate=existing.payload.aggregate;next.payload.source=existing.payload.source;
      next.payload.computedFrom=existing.payload.computedFrom;next.payload.history=existing.payload.history;
      next.payload.adjustmentHistory=existing.payload.adjustmentHistory;
      next.payload.manualAdjustment=existing.payload.manualAdjustment;
      next.payload.adjustmentBasis=existing.payload.adjustmentBasis;
      if(resultChanged){
        if(existing.status==="locked"||lockedRegisterPeriods(all,next.unit).has(text(existing.payload.period)))
          throw new QualityRecordError("REGISTER_LOCKED","Kỳ báo cáo đã khóa; không điều chỉnh sổ thuộc kỳ.",409);
        if(!["Giỏi","Khá","Đạt","Không đạt"].includes(text(next.payload.result)))throw new QualityRecordError("INVALID_RESULT","Kết quả điều chỉnh phải thuộc thang Giỏi/Khá/Đạt/Không đạt.",422);
        if(!["admin","political_officer"].includes(r))throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới điều chỉnh sổ đăng ký.",403);
        if(!clientBasis)throw new QualityRecordError("ADJUSTMENT_BASIS_REQUIRED","Điều chỉnh thủ công phải có căn cứ.",422);
        let adjHist:any[]=[];try{adjHist=JSON.parse(text(existing.payload.adjustmentHistory)||"[]")}catch{}
        adjHist.push({at:ctx.now||new Date().toISOString(),by:actor.id,basis:clientBasis,from:existing.payload.result,to:next.payload.result,sourceRef:existing.payload.sourceRef||"",sourceRefs:registerRefsOf(existing)});
        next.payload.adjustmentHistory=JSON.stringify(adjHist);
        next.payload.manualAdjustment="true";next.payload.adjustmentBasis=clientBasis;
      }
      if(statusChanged){
        let hist:any[]=[];try{hist=JSON.parse(text(existing.payload.history)||"[]")}catch{}
        hist.push({action:next.status,at:ctx.now||new Date().toISOString(),by:actor.id,from:existing.status,sourceRef:existing.payload.sourceRef||""});
        next.payload.history=JSON.stringify(hist);
      }
    }
  }
  if(next.type==="inspection"){
    // INS-01..04: retest/appeal link a real learner to a backend-confirmed
    // original result; phúc tra is a unit dossier with no learner. The
    // dossier never rewrites the original result or a locked register.
    const kind=text(next.payload.kind);
    if(!["retest","appeal","inspection"].includes(kind))throw new QualityRecordError("INVALID_KIND","Loại hồ sơ phải là kiểm tra lại, phúc khảo hoặc phúc tra.",422);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(text(next.payload.period)))
      throw new QualityRecordError("INSPECTION_PERIOD_INVALID","Kỳ hồ sơ phải theo dạng năm-tháng (ví dụ 2026-12).",422);
    if(kind==="inspection"&&(next.learnerId||text(next.payload.learnerId)))
      throw new QualityRecordError("INSPECTION_LEARNER_NOT_ALLOWED","Hồ sơ phúc tra theo kỳ/đơn vị, không gắn người học.",422);
    const linkedRef=text(next.payload.linkedRef,160);
    if(["retest","appeal"].includes(kind)&&(!next.learnerId||!linkedRef))
      throw new QualityRecordError("INSPECTION_LINK_REQUIRED","Kiểm tra lại/phúc khảo phải chọn người học và liên kết kết quả/hồ sơ gốc từ máy chủ; tham chiếu hồ sơ giấy không thay thế liên kết gốc.",422);
    if(text(next.payload.outcome)&&!text(next.payload.decisionBasis))
      throw new QualityRecordError("DECISION_BASIS_REQUIRED","Kết luận xử lý phải có căn cứ quyết định; hồ sơ không tự thay đổi kết quả gốc.",422);
    if(next.status==="closed"&&(!text(next.payload.outcome)||!text(next.payload.decisionBasis)))
      throw new QualityRecordError("INSPECTION_OUTCOME_REQUIRED","Đóng hồ sơ phải có kết luận xử lý và căn cứ quyết định.",422);
    if(["submitted","closed"].includes(next.status)&&!linkedRef&&!text(next.payload.dossierRef)&&!text(next.payload.evidenceRef))
      throw new QualityRecordError("INSPECTION_EVIDENCE_REQUIRED","Trình/đóng hồ sơ phải có kết quả gốc đã liên kết hoặc hồ sơ/minh chứng kèm theo.",422);
    // Resolve the selector against backend sources, never free text: an
    // official confirmed result, or an assessment/recognition/register
    // record (phúc tra may also trace a plan). Learner, unit and period
    // must all agree with the dossier.
    if(linkedRef){
      const confirmed=kind==="inspection"?undefined:(ctx.confirmedResults||[]).find(x=>x.id===linkedRef);
      const allowed=kind==="inspection"?["assessment","recognition","register","plan"]:["assessment","recognition","register"];
      const fromRecord=all.find(r=>r.id===linkedRef&&allowed.includes(r.type));
      const legacyUnchanged=!!existing&&text(existing.payload.linkedRef)===linkedRef;
      if(!confirmed&&!fromRecord&&!legacyUnchanged)
        throw new QualityRecordError("INSPECTION_SOURCE_NOT_FOUND","Kết quả/hồ sơ gốc đã liên kết không tồn tại trong dữ liệu backend hoặc không thuộc loại được liên kết.",422);
      if(confirmed||fromRecord){
        const srcLearner=confirmed?confirmed.learnerId:fromRecord!.learnerId;
        const srcPeriod=confirmed?confirmed.period:text((fromRecord!.payload as any).period);
        if(kind!=="inspection"&&srcLearner!==next.learnerId)
          throw new QualityRecordError("INSPECTION_SOURCE_MISMATCH","Kết quả/hồ sơ gốc không thuộc người học đã chọn.",422);
        if(fromRecord&&fromRecord.unit!==next.unit)
          throw new QualityRecordError("INSPECTION_SOURCE_MISMATCH","Kết quả/hồ sơ gốc không thuộc phạm vi đơn vị của hồ sơ.",422);
        if(srcPeriod&&srcPeriod!==text(next.payload.period))
          throw new QualityRecordError("INSPECTION_PERIOD_MISMATCH","Kỳ hồ sơ mâu thuẫn với kỳ của kết quả/hồ sơ gốc.",422);
        next.payload.linkedType=confirmed?"official_result":fromRecord!.type;
        next.payload.linkedPeriod=srcPeriod||text(next.payload.period);
        next.payload.linkedResult=confirmed?confirmed.result:text((fromRecord!.payload as any).result||(fromRecord!.payload as any).evidence||(fromRecord!.payload as any).title||fromRecord!.status);
        next.payload.linkedSource=confirmed?confirmed.source:"backend:"+fromRecord!.type;
      }else if(existing){
        for(const f of["linkedType","linkedPeriod","linkedResult","linkedSource"])next.payload[f]=existing.payload[f];
      }
    }else for(const f of["linkedType","linkedPeriod","linkedResult","linkedSource"])delete next.payload[f];
    if(existing){
      if(existing.status==="closed"&&JSON.stringify(next.payload)!==JSON.stringify(existing.payload))
        throw new QualityRecordError("INSPECTION_CLOSED","Hồ sơ đã đóng không sửa tại chỗ; lập hồ sơ mới nếu có căn cứ mới.",409);
      if(kind!==text(existing.payload.kind)||linkedRef!==text(existing.payload.linkedRef)||next.learnerId!==existing.learnerId)
        throw new QualityRecordError("IMMUTABLE_FIELD","Không đổi loại hồ sơ, người học hoặc kết quả gốc đã liên kết sau khi lập hồ sơ.",409);
      if(existing.status!=="prepared"&&["period","basis"].some(f=>text(next.payload[f])!==text(existing.payload[f])))
        throw new QualityRecordError("INSPECTION_CORE_LOCKED","Hồ sơ đã trình không đổi kỳ/căn cứ tại chỗ.",409);
      const outcomeChanged=text(next.payload.outcome)!==text(existing.payload.outcome);
      if((next.status==="closed"&&existing.status!=="closed"||outcomeChanged)&&!["admin","leader","political_officer"].includes(r))
        throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới ghi kết luận xử lý hoặc đóng hồ sơ.",403);
      if(next.status!==existing.status||outcomeChanged){
        let hist:any[]=[];try{hist=JSON.parse(text(existing.payload.history)||"[]")}catch{}
        hist.push({action:next.status,at:ctx.now||new Date().toISOString(),by:actor.id,from:existing.status,kind,linkedRef:linkedRef||text(existing.payload.dossierRef),outcome:text(next.payload.outcome)||undefined,decisionBasis:text(next.payload.decisionBasis)||undefined});
        next.payload.history=JSON.stringify(hist);
      }else next.payload.history=existing.payload.history;
    }else{
      if(text(next.payload.outcome)&&!["admin","leader","political_officer"].includes(r))
        throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền mới ghi kết luận xử lý.",403);
      next.payload.history=JSON.stringify([{action:"prepared",at:ctx.now||new Date().toISOString(),by:actor.id,kind,linkedRef:linkedRef||text(next.payload.dossierRef)}]);
    }
  }
  if(next.type==="resolution_task"&&!ctx.migration){
    // RES-01..04. Giao việc: cán bộ quản lý, đúng đối tượng Quy định 19 theo
    // dữ liệu hiện hữu (chưa xác định được => từ chối), gắn căn cứ + kế hoạch
    // đã phê duyệt + hạn. Người học tự nộp kế hoạch hành động/minh chứng;
    // chỉ cấp rà soát (không phải người học) xác nhận hoàn thành khi đủ.
    const dueRaw=text(next.payload.dueDate),dueMs=Date.parse(dueRaw);
    if(!Number.isFinite(dueMs))throw new QualityRecordError("RESOLUTION_DUE_INVALID","Hạn hoàn thành nhiệm vụ nghị quyết không hợp lệ.",422);
    const manager=isQualityManager(actor)&&sameUnit(actor,next);
    const own=actor.id===next.learnerId;
    const coreFields=["title","basis","planId","dueDate"];
    const coreChanged=!!existing&&coreFields.some(f=>text(next.payload[f])!==text(existing.payload[f]));
    let hist:any[]=[];try{hist=JSON.parse(text(existing?.payload.history)||"[]")}catch{}
    const stamp=(action:string,extra:any={})=>{hist.push({action,at:ctx.now||new Date().toISOString(),by:actor.id,from:existing?.status||null,...extra});next.payload.history=JSON.stringify(hist);};
    if(!existing){
      if(!manager)throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi mới giao nhiệm vụ nghị quyết.",403);
      if(dueMs+( /^\d{4}-\d{2}-\d{2}$/.test(dueRaw)?864e5:0)<=nowMs)
        throw new QualityRecordError("RESOLUTION_DUE_INVALID","Hạn hoàn thành phải sau thời gian giao nhiệm vụ.",422);
      const subj=(actor.subjectDirectory||[]).find(u=>u.id===next.learnerId);
      const audience=resolutionAudience(subj);
      if(audience.state==="unknown")
        throw new QualityRecordError("RESOLUTION_AUDIENCE_UNKNOWN","Chưa xác định được đối tượng áp dụng Quy định 19 từ dữ liệu hiện hữu (đảng viên/cán bộ); bổ sung dữ liệu gốc trước khi giao nhiệm vụ nghị quyết.",422);
      if(audience.state!=="eligible")
        throw new QualityRecordError("RESOLUTION_SCOPE","Nhiệm vụ nghị quyết chỉ giao đúng đối tượng áp dụng Quy định 19 (đảng viên/cán bộ thuộc diện).",403);
      next.payload.audienceBasis=JSON.stringify(audience.basis);
      delete next.payload.reviewedBy;delete next.payload.reviewedAt;delete next.payload.reviewNote;
      stamp("assigned",{planId:text(next.payload.planId),audienceBasis:audience.basis});
    }else if(existing.status==="completed"){
      // Hoàn thành đã xác nhận là bất biến; gửi lại cùng nội dung là idempotent.
      next.payload.history=existing.payload.history;next.payload.audienceBasis=existing.payload.audienceBasis;
      next.payload.reviewedBy=existing.payload.reviewedBy;next.payload.reviewedAt=existing.payload.reviewedAt;
      if(coreChanged||text(next.payload.actionPlan)!==text(existing.payload.actionPlan)
        ||text(next.payload.evidence)!==text(existing.payload.evidence)||text(next.payload.evidenceRef)!==text(existing.payload.evidenceRef)
        ||text(next.payload.reviewNote)!==text(existing.payload.reviewNote))
        throw new QualityRecordError("RESOLUTION_COMPLETED_IMMUTABLE","Nhiệm vụ nghị quyết đã xác nhận hoàn thành không sửa tại chỗ.",409);
    }else if(own&&!manager){
      if(next.status!=="in_progress"||coreChanged)
        throw new QualityRecordError("FORBIDDEN","Người học chỉ bắt đầu thực hiện và nộp kế hoạch hành động/minh chứng của nhiệm vụ được giao; xác nhận hoàn thành thuộc cấp rà soát.",403);
      if(!text(next.payload.actionPlan))
        throw new QualityRecordError("RESOLUTION_ACTION_PLAN_REQUIRED","Nộp nhiệm vụ nghị quyết phải có kế hoạch hành động cá nhân.",422);
      next.payload.audienceBasis=existing.payload.audienceBasis;
      next.payload.reviewNote=existing.payload.reviewNote;
      delete next.payload.reviewedBy;delete next.payload.reviewedAt;
      const changed=existing.status!==next.status||text(next.payload.actionPlan)!==text(existing.payload.actionPlan)
        ||text(next.payload.evidence)!==text(existing.payload.evidence)||text(next.payload.evidenceRef)!==text(existing.payload.evidenceRef);
      if(changed){next.payload.submittedAt=ctx.now||new Date().toISOString();stamp(resolutionEvidenceSufficient(next.payload)?"evidence_submitted":"in_progress");}
      else{next.payload.history=existing.payload.history;next.payload.submittedAt=existing.payload.submittedAt;}
    }else if(manager){
      next.payload.audienceBasis=existing.payload.audienceBasis;
      if(existing.status!=="assigned"&&coreChanged)
        throw new QualityRecordError("RESOLUTION_CORE_LOCKED","Nhiệm vụ đang thực hiện không đổi nội dung/căn cứ/kế hoạch/hạn tại chỗ.",409);
      if(next.status==="completed"){
        if(own||!["admin","leader","political_officer"].includes(r))
          throw new QualityRecordError("FORBIDDEN","Chỉ cấp rà soát trong phạm vi, không phải người học, mới xác nhận hoàn thành nhiệm vụ nghị quyết.",403);
        if(!resolutionEvidenceSufficient(next.payload))
          throw new QualityRecordError("RESOLUTION_EVIDENCE_INSUFFICIENT","Chưa đủ minh chứng để xác nhận hoàn thành: phải có kế hoạch hành động cá nhân và minh chứng thực hiện.",422);
        if(!text(next.payload.reviewNote))
          throw new QualityRecordError("RESOLUTION_REVIEW_REQUIRED","Xác nhận hoàn thành phải ghi kết luận rà soát minh chứng.",422);
        next.payload.reviewedBy=actor.id;next.payload.reviewedAt=ctx.now||new Date().toISOString();
        next.payload.submittedAt=existing.payload.submittedAt;
        stamp("completed",{reviewNote:text(next.payload.reviewNote)});
      }else{
        delete next.payload.reviewedBy;delete next.payload.reviewedAt;
        next.payload.submittedAt=existing.payload.submittedAt;
        const changed=existing.status!==next.status||coreChanged
          ||text(next.payload.actionPlan)!==text(existing.payload.actionPlan)
          ||text(next.payload.evidence)!==text(existing.payload.evidence)||text(next.payload.evidenceRef)!==text(existing.payload.evidenceRef)
          ||text(next.payload.reviewNote)!==text(existing.payload.reviewNote);
        if(changed)stamp(text(next.payload.reviewNote)&&text(next.payload.reviewNote)!==text(existing.payload.reviewNote)?"review_returned":next.status,
          text(next.payload.reviewNote)?{reviewNote:text(next.payload.reviewNote)}:{});
        else next.payload.history=existing.payload.history;
      }
    }else throw new QualityRecordError("FORBIDDEN","Không có quyền trên nhiệm vụ nghị quyết này.",403);
  }
  if(next.type==="interactive"){
    const kind=text(next.payload.kind);
    if(kind==="prompt"){
      if(!(isQualityManager(actor)&&sameUnit(actor,next)))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới phát câu hỏi tương tác.",403);
      if(!["pre","mid","post"].includes(text(next.payload.phase)))throw new QualityRecordError("INVALID_PHASE","Giai đoạn câu hỏi phải là pre/mid/post.",422);
      const opens=Date.parse(text(next.payload.opensAt)),closes=Date.parse(text(next.payload.closesAt));
      if(!Number.isFinite(opens)||!Number.isFinite(closes)||closes<=opens)throw new QualityRecordError("INVALID_WINDOW","Thời gian nhận trả lời không hợp lệ.",422);
      if(!existing&&next.status!=="question")throw new QualityRecordError("INVALID_STATUS","Câu hỏi tương tác chỉ phát ở trạng thái đang nhận trả lời.",422);
      if(existing&&(existing.status==="closed"||!["question","closed"].includes(next.status)))throw new QualityRecordError("PROMPT_CLOSED","Câu hỏi đã đóng không mở lại hoặc đổi trạng thái; hãy phát lượt mới.",409);
      // Closing an existing launch must stay possible after the session has
      // completed/been cancelled; otherwise the prompt is stuck "open"
      // forever. Close-only keeps every launch field immutable (below) and
      // skips the publish-time session/question-bank revalidation.
      const closingOnly=!!existing&&next.status==="closed";
      if(!closingOnly&&(!ctx.sessions||!ctx.questions))throw new QualityRecordError("BACKEND_CONTEXT_REQUIRED","Chưa xác minh được buổi học và ngân hàng câu hỏi trên máy chủ.",503);
      const sess=(ctx.sessions||[]).find(x=>x.id===text(next.payload.sessionId));
      if(!closingOnly&&!sess)throw new QualityRecordError("SESSION_NOT_FOUND","sessionId phải là buổi học tập trung thực tế, không dùng mã chuyên đề.",422);
      if(!closingOnly&&sess!.status!=="published")throw new QualityRecordError("SESSION_NOT_PUBLISHED","Chỉ phát câu hỏi trong buổi học đã công bố.",409);
      const ss=Date.parse(sess?.startsAt||""),se=Date.parse(sess?.endsAt||"");
      if(!closingOnly&&(!Number.isFinite(ss)||!Number.isFinite(se)||se<=ss))throw new QualityRecordError("SESSION_INVALID","Buổi học chưa có thời gian hợp lệ trên máy chủ.",422);
      if(!closingOnly&&(opens<ss-15*60000||closes>se+15*60000))throw new QualityRecordError("OUTSIDE_SESSION","Thời gian câu hỏi ngoài buổi học.",422);
      const serverNow=Date.parse(ctx.now||new Date().toISOString());
      if(!existing&&closes<=serverNow)throw new QualityRecordError("INVALID_WINDOW","Hạn nhận trả lời phải sau thời gian máy chủ khi phát câu hỏi.",422);
      const q=(ctx.questions||[]).find(x=>x.id===text(next.payload.questionId));
      if(!closingOnly&&!q)throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng câu hỏi backend.",422);
      const opts=(q?.options||[]).map(x=>text(x));
      if(!closingOnly&&(!text(q!.questionText||q!.text)||opts.length<2||opts.some(x=>!x)||new Set(opts).size!==opts.length||!Array.isArray(q!.correctAnswers)||q!.correctAnswers.length!==1||!Number.isInteger(q!.correctAnswers[0])||q!.correctAnswers[0]<0||q!.correctAnswers[0]>=opts.length))
        throw new QualityRecordError("QUESTION_INVALID","Câu hỏi ngân hàng chưa đủ nội dung, phương án phân biệt và một đáp án đúng hợp lệ.",422);
      if(existing){for(const f of ["sessionId","planId","phase","questionId","opensAt","closesAt"])if(text(existing.payload[f])!==text(next.payload[f]))throw new QualityRecordError("LAUNCH_IMMUTABLE","Không đổi buổi, giai đoạn, câu hỏi hoặc hạn trả lời của lượt đã phát; hãy đóng và phát lượt mới.",409);}
      next.payload.launchId=next.id;
      if(closingOnly){next.payload.questionText=text(existing!.payload.questionText);next.payload.optionsJson=text(existing!.payload.optionsJson);}
      else{next.payload.questionText=q!.questionText||q!.text||"";next.payload.optionsJson=JSON.stringify(opts);}
      delete next.payload.correct;delete next.payload.aggregate;
    }else if(kind==="answer"){
      if(!ctx.internal)throw new QualityRecordError("USE_INTERACTIVE_ANSWER","Trả lời tương tác phải qua endpoint backend chấm điểm.",403);
    }else throw new QualityRecordError("INVALID_KIND","Bản ghi tương tác phải là prompt hoặc answer.",422);
  }
  if(next.type==="spaced_review"&&!ctx.internal)throw new QualityRecordError("USE_SPACED_REVIEW","Lịch ôn do backend quản lý; trả lời qua endpoint ôn tập.",403);
  // --- R10 quality guards: dedupe, evidence, identity, state integrity ---
  const normText=(v:unknown)=>text(v).toLocaleLowerCase("vi").replace(/\s+/g," ");
  if(next.type==="remediation"&&!ctx.migration){
    // BUG-B3-04 linkage: source/baseline/review/retest are write-once.
    const src=text(next.payload.sourceAttemptId),base=text(next.payload.baselineAttemptId);
    if(src&&base&&src!==base)throw new QualityRecordError("REMEDIATION_LINK_MISMATCH","Lượt nguồn và lượt gốc (baseline) phải là cùng một lượt kiểm tra.",422);
    if(next.payload.baselineScore!==undefined&&!src)throw new QualityRecordError("REMEDIATION_SOURCE_REQUIRED","Điểm trước bồi dưỡng phải gắn lượt kiểm tra nguồn đã chọn.",422);
    if(text(next.payload.retestAttemptId)&&src&&text(next.payload.retestAttemptId)===src)
      throw new QualityRecordError("RETEST_SAME_AS_SOURCE","Lượt kiểm tra lại phải là lượt riêng, không trùng lượt nguồn.",422);
    if(next.payload.afterScore!==undefined&&!text(next.payload.retestAttemptId))
      throw new QualityRecordError("RETEST_EVIDENCE_REQUIRED","Điểm kiểm tra lại phải gắn lượt kiểm tra lại đã liên kết.",422);
    if(!existing&&(text(next.payload.retestAttemptId)||next.payload.afterScore!==undefined))
      throw new QualityRecordError("RETEST_BEFORE_PLAN","Kế hoạch mới chưa có lượt kiểm tra lại; không ghi trước điểm sau bồi dưỡng.",422);
    if(existing)for(const f of["topicId","sourceAttemptId","baselineAttemptId","baselineScore","reviewAssignmentId","retestAttemptId","afterScore"]){
      const before=existing.payload[f],after=next.payload[f];
      if(before!==undefined&&before!==""&&String(after??"")!==String(before))
        throw new QualityRecordError("REMEDIATION_LINK_IMMUTABLE",`Không ghi đè liên kết bồi dưỡng đã ghi nhận (${f}); kết quả gốc và lượt kiểm tra lại giữ nguyên.`,409);
    }
    if(!existing){
      const dup=all.find(r=>r.type==="remediation"&&r.learnerId===next.learnerId&&(
        (src&&text(r.payload.sourceAttemptId)===src&&text(r.payload.topicId)===text(next.payload.topicId))||
        (text(next.payload.reviewAssignmentId)&&text(r.payload.reviewAssignmentId)===text(next.payload.reviewAssignmentId))||
        (text(r.payload.topicId)===text(next.payload.topicId)&&r.status!=="completed")));
      if(dup)throw new QualityRecordError("REMEDIATION_DUPLICATE","Đã có kế hoạch bồi dưỡng cho người học, chuyên đề và lượt nguồn này; hãy cập nhật kế hoạch hiện hữu, không tạo trùng.",409);
    }
  }
  if(next.type==="remediation"&&next.status==="completed"){
    if(!text(next.payload.completionEvidence))throw new QualityRecordError("COMPLETION_EVIDENCE_REQUIRED","Hoàn thành bồi dưỡng phải ghi minh chứng hoàn thành (kết quả ôn/kiểm tra lại).",422);
    if(text(next.payload.sourceAttemptId)&&(!text(next.payload.retestAttemptId)||next.payload.afterScore===undefined))
      throw new QualityRecordError("RETEST_EVIDENCE_REQUIRED","Kế hoạch đã gắn lượt nguồn chỉ hoàn thành khi có lượt kiểm tra lại riêng đã liên kết và điểm của lượt đó.",422);
  }
  if(!existing&&!ctx.migration&&next.type==="reflection"){
    const dup=all.find(r=>r.type==="reflection"&&r.learnerId===next.learnerId&&text(r.payload.topicId)===text(next.payload.topicId)
      &&(sameReflectionScope(r)||unscopedReflection(r)||unscopedReflection(next))
      &&normText(r.payload.situationResponse)===normText(next.payload.situationResponse)&&normText(r.payload.commitment)===normText(next.payload.commitment));
    if(dup)throw new QualityRecordError("REFLECTION_DUPLICATE","Nội dung thảo luận này đã được ghi nhận; không tạo bản trùng.",409);
  }
  if(existing?.type==="reflection"&&next.status!==existing.status){
    if(next.status==="submitted"){if(actor.id!==existing.learnerId)throw new QualityRecordError("FORBIDDEN","Chỉ người học mới nộp lại nội dung đã bị trả lại.",403);}
    else if(!(isQualityManager(actor)&&sameUnit(actor,existing))||actor.id===existing.learnerId)
      throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý trong phạm vi mới duyệt/trả lại thảo luận của người học.",403);
    if(next.status==="returned"&&!text(next.payload.reviewNote))throw new QualityRecordError("REVIEW_NOTE_REQUIRED","Trả lại thảo luận phải ghi nhận xét để người học bổ sung.",422);
  }
  if(!existing&&!ctx.migration&&next.type==="inspection"){
    const dup=all.find(r=>r.type==="inspection"&&r.unit===next.unit&&text(r.payload.kind)===text(next.payload.kind)&&text(r.payload.period)===text(next.payload.period)
      &&(text(next.payload.kind)==="inspection"
        ?normText(r.payload.basis)===normText(next.payload.basis)&&text(r.payload.linkedRef)===text(next.payload.linkedRef)
        :r.learnerId===next.learnerId&&text(r.payload.linkedRef)===text(next.payload.linkedRef)));
    if(dup)throw new QualityRecordError("INSPECTION_DUPLICATE","Đã có hồ sơ cùng loại, kỳ và căn cứ/kết quả gốc; hãy cập nhật hồ sơ hiện hữu.",409);
  }
  if(!existing&&!ctx.migration&&next.type==="resolution_task"){
    const dup=all.find(r=>r.type==="resolution_task"&&r.learnerId===next.learnerId&&normText(r.payload.title)===normText(next.payload.title)&&text(r.payload.planId)===text(next.payload.planId)&&r.status!=="completed");
    if(dup)throw new QualityRecordError("RESOLUTION_TASK_DUPLICATE","Đã có nhiệm vụ nghị quyết đang mở cùng nội dung cho đối tượng này.",409);
  }
  if(!existing&&!ctx.migration&&next.type==="interactive"&&text(next.payload.kind)==="prompt"){
    // A launch whose deadline has passed is effectively closed even if its
    // stored status still says "question": it must not block a relaunch
    // forever, and a still-live (scheduled/open) launch must block a twin.
    const dup=all.find(r=>r.type==="interactive"&&r.payload.kind==="prompt"&&interactivePromptState(r,ctx.now||new Date().toISOString())!=="closed"&&text(r.payload.sessionId)===text(next.payload.sessionId)&&text(r.payload.phase)===text(next.payload.phase)&&text(r.payload.questionId)===text(next.payload.questionId));
    if(dup)throw new QualityRecordError("INTERACTIVE_DUPLICATE","Câu hỏi này đã được phát trong cùng buổi và cùng thời điểm; không phát trùng.",409);
  }
  if(!existing&&!ctx.migration&&next.type==="recognition"){
    const dup=all.find(r=>r.type==="recognition"&&r.learnerId===next.learnerId&&normText(r.payload.category)===normText(next.payload.category)
      &&text(r.payload.period)===text(next.payload.period)&&!["revoked"].includes(r.status));
    if(dup)throw new QualityRecordError("RECOGNITION_DUPLICATE","Đã có đề xuất/ghi nhận cùng nội dung và kỳ cho người học này.",409);
  }
  if(existing?.type==="recognition"&&existing.status==="announced"&&next.status==="announced"
    &&(normText(next.payload.category)!==normText(existing.payload.category)||normText(next.payload.evidence)!==normText(existing.payload.evidence)))
    throw new QualityRecordError("ANNOUNCED_IMMUTABLE","Thành tích đã biểu dương không sửa nội dung/phê duyệt lại; chỉ thu hồi khi có căn cứ.",409);
  if(next.type==="recognition"){
    if(!sameUnit(actor,next)&&next.learnerId!==actor.id)throw new QualityRecordError("FORBIDDEN","Đề xuất thi đua ngoài phạm vi đơn vị.",403);
    if(!existing&&next.status!=="proposed")throw new QualityRecordError("FORBIDDEN","Đề xuất mới phải ở trạng thái đề xuất.",403);
    if(existing&&next.status!==existing.status){
      if(next.learnerId===actor.id||!(["admin","political_officer","leader"].includes(r)&&sameUnit(actor,next)))
        throw new QualityRecordError("FORBIDDEN","Chỉ cấp có thẩm quyền trong phạm vi mới phê duyệt/công bố thi đua.",403);
    }
    if(existing&&next.status===existing.status&&existing.createdBy!==actor.id&&!(isQualityManager(actor)&&sameUnit(actor,existing)))
      throw new QualityRecordError("FORBIDDEN","Không có quyền sửa đề xuất này.",403);
    if(existing&&existing.status!=="proposed"&&next.status===existing.status&&!(["admin","political_officer","leader"].includes(r)&&sameUnit(actor,next)))
      throw new QualityRecordError("FORBIDDEN","Hồ sơ đã phê duyệt chỉ cấp có thẩm quyền mới sửa.",403);
  }
}
const canonicalJson=(v:any):string=>Array.isArray(v)?`[${v.map(canonicalJson).join(",")}]`
  :v&&typeof v==="object"?`{${Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>`${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(",")}}`
  :JSON.stringify(v)??"null";
const samePayload=(a:StoredQualityRecord,b:StoredQualityRecord)=>canonicalJson({...a,version:0,updatedAt:""})===canonicalJson({...b,version:0,updatedAt:""});
export class MemoryQualityStore{
  records=new Map<string,StoredQualityRecord>();
  constructor(public context:QualityContext={}){}
  list(actor:QualityActor){const all=[...this.records.values()];const now=this.context.now||new Date().toISOString();
    // Dedupe + effective state + myAnswered are resolved in data/state so
    // every screen renders one question with one consistent state.
    const mine=new Map(dedupeInteractiveRecords(all,now,actor.id).filter(r=>r.payload.kind==="prompt").map(r=>[r.id,r.payload]));
    return redactInteractiveRecords(all.filter(r=>canReadQualityRecord(actor,r)),all,now)
      .map(r=>r.payload.kind==="prompt"&&mine.has(r.id)?{...r,payload:{...r.payload,state:mine.get(r.id)!.state,canAnswer:mine.get(r.id)!.canAnswer,myAnswered:mine.get(r.id)!.myAnswered}}:r)
      .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
  upsert(actor:QualityActor,input:any,expectedVersion?:number,backendOrigin?:{migrationBatchId:string;imported:true}){
    const existing=this.records.get(text(input?.id,160));
    if(existing?.deletedAt)throw new QualityRecordError("RECORD_DELETED","Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.",409);
    const next=normalizeQualityRecord(actor,input,existing,this.context.now||new Date().toISOString(),backendOrigin);
    if(!existing&&next.type==="resolution_task"&&!backendOrigin){
      const norm=(v:unknown)=>text(v).toLocaleLowerCase("vi").replace(/\s+/g," ");
      const dup=[...this.records.values()].find(r=>r.type==="resolution_task"&&!r.deletedAt&&r.status!=="completed"
        &&r.learnerId===next.learnerId&&norm(r.payload.title)===norm(next.payload.title)
        &&norm(r.payload.basis)===norm(next.payload.basis)&&text(r.payload.planId)===text(next.payload.planId)
        &&text(r.payload.dueDate)===text(next.payload.dueDate));
      if(dup)return{record:dup,created:false,idempotent:true};
    }
    if(!existing&&next.type==="inspection"&&!backendOrigin){
      const norm=(v:unknown)=>text(v).toLocaleLowerCase("vi").replace(/\s+/g," ");
      const dup=[...this.records.values()].find(r=>r.type==="inspection"&&!r.deletedAt&&r.unit===next.unit
        &&r.learnerId===next.learnerId&&text(r.payload.kind)===text(next.payload.kind)
        &&text(r.payload.period)===text(next.payload.period)&&norm(r.payload.basis)===norm(next.payload.basis)
        &&text(r.payload.linkedRef)===text(next.payload.linkedRef)&&text(r.payload.dossierRef)===text(next.payload.dossierRef));
      if(dup)return{record:dup,created:false,idempotent:true};
    }
    if(!existing&&next.type==="register"&&next.status==="open"&&!backendOrigin){
      // REG-02 dedupe/idempotent: a retry (any id, sourceRef alias) for the
      // same learner/unit/period returns the existing row; a genuinely new
      // official attempt (e.g. retest) re-aggregates that same row in place,
      // preserving any manual adjustment and the original attempts.
      const resolved=resolveRegisterSource(this.context,next.learnerId,next.unit,text(next.payload.sourceRef),text(next.payload.period));
      const dup=[...this.records.values()].find(x=>x.type==="register"&&!x.deletedAt&&x.learnerId===next.learnerId&&x.unit===next.unit&&
        (text(x.payload.period)===resolved.period||registerRefsOf(x).some(k=>resolved.sourceRefs.includes(k)||registerSourceKeys(resolved.confirmed).includes(k))));
      if(dup){
        assertRegisterPeriodOpen([...this.records.values()].filter(x=>x.id!==dup.id),next.unit,resolved.period);
        if(dup.status==="locked")throw new QualityRecordError("REGISTER_LOCKED","Kỳ báo cáo đã khóa; không ghi thêm/sửa dữ liệu thuộc kỳ.",409);
        const already=resolved.sourceRefs.every(id=>registerRefsOf(dup).includes(id));
        if(already)return{record:dup,created:false,idempotent:true};
        let hist:any[]=[];try{hist=JSON.parse(text(dup.payload.history)||"[]")}catch{}
        hist.push({action:"aggregated",at:this.context.now||new Date().toISOString(),by:actor.id,sourceRef:resolved.confirmed.id,sourceRefs:resolved.sourceRefs});
        const updated:StoredQualityRecord={...dup,version:dup.version+1,updatedAt:this.context.now||new Date().toISOString(),
          payload:{...dup.payload,period:resolved.period,sourceRefs:JSON.stringify(resolved.sourceRefs),
            aggregate:JSON.stringify(resolved.aggregate),source:"backend:official_exam",computedFrom:"backend_confirmed_result",
            result:dup.payload.manualAdjustment==="true"?dup.payload.result:resolved.result,history:JSON.stringify(hist)}};
        this.records.set(dup.id,updated);
        return{record:updated,created:false,idempotent:false};
      }
    }
    assertCanWriteQuality(actor,next,existing,{...this.context,records:[...this.records.values()]});
    if(existing&&samePayload(existing,next))return{record:existing,created:false,idempotent:true};
    if(existing?.type==="reflection"&&next.status===existing.status
      &&text(next.payload.situationResponse)===text(existing.payload.situationResponse)
      &&text(next.payload.commitment)===text(existing.payload.commitment)
      &&text(next.payload.topicId)===text(existing.payload.topicId))
      return{record:existing,created:false,idempotent:true};
    if(existing&&expectedVersion!==undefined&&expectedVersion!==existing.version)
      throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);
    if(existing&&expectedVersion===undefined)
      throw new QualityRecordError("VERSION_CONFLICT","Cần phiên bản hiện tại để cập nhật bản ghi.",409);
    this.records.set(next.id,next);return{record:next,created:!existing,idempotent:false};
  }

  answerInteractive(actor:QualityActor,promptId:string,choice:number){
    // A stale/duplicate launch id resolves to the canonical launch of the
    // same session+phase+question cluster, so answering either copy is one
    // answer on one launch, never a second displayed question/answer.
    const canonicalId=canonicalInteractivePromptId([...this.records.values()],promptId);
    const prompt=this.records.get(canonicalId);
    if(!prompt||prompt.type!=="interactive"||prompt.payload.kind!=="prompt"||!canReadQualityRecord(actor,prompt))throw new QualityRecordError("PROMPT_NOT_FOUND","Không tìm thấy câu hỏi trong buổi học.",404);
    promptId=prompt.id;
    if(!this.context.sessions||!this.context.questions||!this.context.participants)throw new QualityRecordError("BACKEND_CONTEXT_REQUIRED","Chưa xác minh được buổi học, người tham dự và ngân hàng câu hỏi trên máy chủ.",503);
    const sess=this.context.sessions.find(x=>x.id===text(prompt.payload.sessionId));
    if(!sess||sess.status!=="published")throw new QualityRecordError("SESSION_NOT_PUBLISHED","Buổi học chưa công bố hoặc đã đóng.",403);
    if(this.context.participants){const part=this.context.participants.find(x=>x.sessionId===text(prompt.payload.sessionId)&&x.userId===actor.id);
      const inScope=sess?.participantUserIds?.includes(actor.id);
      if(!part&&!inScope)throw new QualityRecordError("NOT_PARTICIPANT","Người học không thuộc đối tượng buổi học này.",403);
      if(part&&["absent","excused"].includes(String(part.attendanceStatus||"")))throw new QualityRecordError("NOT_PRESENT","Người học vắng/có phép không trả lời lớp tương tác.",403);}
    const now=this.context.now||new Date().toISOString();
    const id=`interactive_answer_${prompt.id}_${actor.id}`;
    const clusterIds=interactiveClusterPromptIds([...this.records.values()],prompt.id);
    const existingRaw=this.records.get(id)||[...this.records.values()]
      .filter(r=>r.type==="interactive"&&r.payload.kind==="answer"&&clusterIds.has(text(r.payload.promptId))&&r.learnerId===actor.id&&!r.deletedAt)
      .sort((a,b)=>text(a.payload.answeredAt||a.createdAt).localeCompare(text(b.payload.answeredAt||b.createdAt))||a.id.localeCompare(b.id))[0];
    const aggOpts={participants:this.context.participants,participantIds:sess?.participantUserIds,sessionId:text(prompt.payload.sessionId)};
    if(existingRaw){const existing:StoredQualityRecord={...existingRaw,payload:{...existingRaw.payload,promptId:prompt.id,launchId:prompt.id}};
      return{record:existing,created:false,idempotent:true,correct:existing.payload.correct==="true",aggregate:interactiveAggregate([...this.records.values()],promptId,aggOpts)};}
    // Effective state is the single truth: scheduled/closed/invalid-window
    // launches accept no answer even if stored status says "question".
    if(interactivePromptState(prompt,now)!=="open")throw new QualityRecordError("OUTSIDE_WINDOW","Ngoài thời gian nhận trả lời của buổi học.",403);
    const q=this.context.questions.find(x=>x.id===text(prompt.payload.questionId));
    if(!q||!Array.isArray(q.correctAnswers)||q.correctAnswers.length!==1)throw new QualityRecordError("QUESTION_NOT_FOUND","Câu hỏi không thuộc ngân hàng backend.",422);
    if(!Number.isInteger(choice)||choice<0||choice>=(q.options||[]).length)throw new QualityRecordError("INVALID_CHOICE","Lựa chọn không hợp lệ.",422);
    const correct=q.correctAnswers[0]===choice;
    const saved=this.upsertInternal(actor,{id,type:"interactive",status:"answered",payload:{kind:"answer",promptId,launchId:prompt.id,sessionId:prompt.payload.sessionId,planId:prompt.payload.planId,phase:prompt.payload.phase,questionId:prompt.payload.questionId,choice,correct:String(correct),gradedByBackend:"true",answeredAt:now}});
    return{...saved,correct,aggregate:interactiveAggregate([...this.records.values()],promptId,aggOpts)};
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
      assertCanWriteQuality(actor,next,undefined,{...this.context,records:[...this.records.values()],migration:true});
      if(this.records.has(next.id)){skipped++;return;}
      this.records.set(next.id,next);created++;
    }catch(e:any){errors.push({index,code:e.code||"ERROR",error:e.message});}});
    return{batchId,created,skipped,errors,total:inputs.length};
  }
  rollback(actor:QualityActor,batchId:string){
    if(!isQualityManager(actor))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới rollback đợt chuyển đổi.",403);
    const batchRows=[...this.records.values()].filter(r=>r.imported&&r.migrationBatchId===batchId&&!r.deletedAt&&r.version===1&&sameUnit(actor,r));
    if(batchRows.some(r=>r.type==="register"&&(r.status==="locked"||lockedRegisterPeriods([...this.records.values()],r.unit).has(text(r.payload.period)))))
      throw new QualityRecordError("REGISTER_LOCKED","Đợt chuyển đổi chứa sổ thuộc kỳ đã khóa; không rollback dữ liệu kỳ đã khóa.",409);
    let rolledBack=0;const now=new Date().toISOString();
    for(const r of this.records.values())if(r.imported&&r.migrationBatchId===batchId&&!r.deletedAt&&r.version===1&&sameUnit(actor,r)){r.deletedAt=now;r.updatedAt=now;r.version++;rolledBack++;}
    return{batchId,rolledBack};
  }
}
export function recordsToQualityCollections(records:StoredQualityRecord[]){
  const out:any={reflections:[],remediationPlans:[],assessments:[],effectiveness:[],recognitions:[]};
  const seen=new Set<string>();
  const sorted=[...records].filter(r=>!r.deletedAt).sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||"")));
  for(const r of sorted){if(seen.has(r.id))continue;seen.add(r.id);
    const createdAt=Number.isFinite(Date.parse(r.createdAt))?r.createdAt:(Number.isFinite(Date.parse(text(r.payload.createdAt)))?text(r.payload.createdAt):r.updatedAt);
    const item={id:r.id,...r.payload,learnerId:r.learnerId,userId:r.type==="reflection"?r.learnerId:(r.payload as any).userId,nomineeId:r.type==="recognition"?r.learnerId:(r.payload as any).nomineeId,createdBy:r.createdBy,createdAt,status:r.status,version:r.version,updatedAt:r.updatedAt};
    if(r.type==="reflection")out.reflections.push(item);else if(r.type==="remediation")out.remediationPlans.push(item);
    else if(r.type==="assessment")out.assessments.push(item);else if(r.type==="effectiveness")out.effectiveness.push(item);
    else if(r.type==="recognition")out.recognitions.push(item);}
  return out;
}

const uniqueInteractiveAnswers=(records:StoredQualityRecord[],promptId?:string)=>{
  const byLearner=new Map<string,StoredQualityRecord>();
  for(const r of records.filter(x=>x.type==="interactive"&&x.payload.kind==="answer"&&!x.deletedAt&&(!promptId||text(x.payload.promptId)===promptId))
    .sort((a,b)=>text(a.payload.answeredAt||a.createdAt).localeCompare(text(b.payload.answeredAt||b.createdAt))||a.id.localeCompare(b.id))){
    const key=`${text(r.payload.promptId)}:${r.learnerId}`;if(r.learnerId&&!byLearner.has(key))byLearner.set(key,r);}
  return[...byLearner.values()];};

/** Single effective state of a launch. Stored status alone contradicts the
 * clock (expired but "question", future but "question"); every reader,
 * aggregate and answer guard derives state from status + window here. */
export type InteractivePromptState="scheduled"|"open"|"closed";
export function interactivePromptState(prompt:StoredQualityRecord|undefined,now=new Date().toISOString()):InteractivePromptState{
  if(!prompt||prompt.deletedAt||prompt.status==="closed")return"closed";
  const opens=Date.parse(text(prompt.payload.opensAt)),closes=Date.parse(text(prompt.payload.closesAt)),nowMs=Date.parse(now);
  if(!Number.isFinite(opens)||!Number.isFinite(closes)||closes<=opens||!Number.isFinite(nowMs))return"closed";
  if(nowMs>=closes)return"closed";
  if(nowMs<opens)return"scheduled";
  return"open";
}
export const interactiveRevealed=(prompt:StoredQualityRecord|undefined,now=new Date().toISOString())=>!!prompt&&interactivePromptState(prompt,now)==="closed"&&prompt.status!=="closed"
  ?Date.parse(now)>=Date.parse(text(prompt.payload.closesAt)):!!prompt&&prompt.status==="closed";
const promptKey=(r:StoredQualityRecord)=>[text(r.payload.sessionId),text(r.payload.phase),text(r.payload.questionId)].join("|");
const promptWindow=(r:StoredQualityRecord)=>({opens:Date.parse(text(r.payload.opensAt)),closes:Date.parse(text(r.payload.closesAt))});
/** Clusters of duplicate launches: same session+phase+question whose
 * windows overlap (concurrent/legacy twins). A relaunch after the previous
 * launch was closed (created after that close) or with a non-overlapping
 * window is a distinct launch and is never collapsed into history. */
function interactivePromptClusters(records:StoredQualityRecord[]){
  const prompts=records.filter(r=>r.type==="interactive"&&r.payload.kind==="prompt"&&!r.deletedAt);
  const byId=new Map<string,StoredQualityRecord>();
  for(const r of [...prompts].sort((a,b)=>(b.version-a.version)||text(b.updatedAt).localeCompare(text(a.updatedAt))))if(!byId.has(r.id))byId.set(r.id,r);
  const groups=new Map<string,StoredQualityRecord[]>();
  for(const r of byId.values()){const k=text(r.payload.sessionId)&&text(r.payload.phase)&&text(r.payload.questionId)?promptKey(r):`id:${r.id}`;
    groups.set(k,[...(groups.get(k)||[]),r]);}
  const clusters:StoredQualityRecord[][]=[];
  for(const group of groups.values()){
    const sorted=[...group].sort((a,b)=>text(a.createdAt).localeCompare(text(b.createdAt))||a.id.localeCompare(b.id));
    const local:StoredQualityRecord[][]=[];
    for(const r of sorted){
      const w=promptWindow(r);
      const target=local.find(cluster=>{
        const c=cluster[0],cw=promptWindow(c);
        const overlap=!Number.isFinite(w.opens)||!Number.isFinite(cw.opens)||(w.opens<cw.closes&&cw.opens<w.closes);
        if(!overlap)return false;
        // Relaunch created at/after the canonical launch was closed is new;
        // a twin created before that close is a duplicate of it.
        if(c.status==="closed"&&text(r.createdAt)>=text(c.updatedAt))return false;
        return true;});
      if(target)target.push(r);else local.push([r]);}
    clusters.push(...local);}
  return clusters;
}
export function canonicalInteractivePromptId(records:StoredQualityRecord[],promptId:string){
  for(const cluster of interactivePromptClusters(records))if(cluster.some(r=>r.id===promptId))return cluster[0].id;
  return promptId;
}
export function interactiveClusterPromptIds(records:StoredQualityRecord[],promptId:string){
  for(const cluster of interactivePromptClusters(records))if(cluster.some(r=>r.id===promptId))return new Set(cluster.map(r=>r.id));
  return new Set([promptId]);
}
/** Data/state dedupe for display and aggregation: one canonical prompt per
 * duplicate cluster, answers remapped to it and deduped per learner
 * (earliest wins), prompt status normalized to its effective state.
 * Non-interactive records pass through, deduped by id (latest version). */
export function dedupeInteractiveRecords(records:StoredQualityRecord[],now=new Date().toISOString(),learnerId?:string){
  const clusters=interactivePromptClusters(records);
  const canonicalOf=new Map<string,string>();
  for(const cluster of clusters)for(const r of cluster)canonicalOf.set(r.id,cluster[0].id);
  const remappedAnswers=records.filter(r=>r.type==="interactive"&&r.payload.kind==="answer")
    .map(r=>{const pid=canonicalOf.get(text(r.payload.promptId))||text(r.payload.promptId);
      return pid===text(r.payload.promptId)?r:{...r,payload:{...r.payload,promptId:pid,launchId:pid}};});
  const winners=uniqueInteractiveAnswers(remappedAnswers);
  const winnerIds=new Set(winners.map(a=>a.id));
  const answeredBy=new Set(winners.filter(a=>!learnerId||a.learnerId===learnerId).map(a=>text(a.payload.promptId)));
  // Same-id repeats (pagination overlap / retry echo): latest version wins.
  const keptById=new Map<string,StoredQualityRecord>();
  for(const r of [...records].sort((a,b)=>(b.version-a.version)||text(b.updatedAt).localeCompare(text(a.updatedAt))))
    if(!keptById.has(r.id))keptById.set(r.id,r);
  const seenIds=new Set<string>(),out:StoredQualityRecord[]=[];
  for(const r of records){
    if(seenIds.has(r.id)||keptById.get(r.id)!==r)continue;
    if(r.type==="interactive"&&r.payload.kind==="prompt"){
      if(canonicalOf.get(r.id)!==r.id)continue;
      seenIds.add(r.id);
      const state=interactivePromptState(r,now);
      out.push({...r,status:state==="closed"?"closed":"question",
        payload:{...r.payload,launchId:r.id,state,canAnswer:state==="open"&&!answeredBy.has(r.id)?"true":"false",
          ...(learnerId?{myAnswered:answeredBy.has(r.id)?"true":"false"}:{})}});
    }else if(r.type==="interactive"&&r.payload.kind==="answer"){
      if(!winnerIds.has(r.id))continue;
      seenIds.add(r.id);
      out.push(remappedAnswers.find(a=>a.id===r.id)||r);
    }else{seenIds.add(r.id);out.push(r);}}
  return out;
}
/** Learner-facing state with no contradictions: answered is derived from
 * the deduped answers, canAnswer requires open + not answered, revealed
 * requires closed. */
export function interactiveLearnerState(records:StoredQualityRecord[],promptId:string,learnerId:string,now=new Date().toISOString()){
  const deduped=dedupeInteractiveRecords(records,now,learnerId);
  const prompt=deduped.find(r=>r.id===canonicalInteractivePromptId(records,promptId)&&r.payload.kind==="prompt");
  const state=prompt?interactivePromptState(prompt,now):"closed";
  const answered=!!prompt&&uniqueInteractiveAnswers(deduped,prompt.id).some(a=>a.learnerId===learnerId);
  return{promptId:prompt?.id||promptId,state,answered,canAnswer:state==="open"&&!answered,revealed:state==="closed"};
}
export function redactInteractiveRecords(records:StoredQualityRecord[],all:StoredQualityRecord[]=records,now=new Date().toISOString()){
  const deduped=dedupeInteractiveRecords(records,now);
  const prompts=new Map(dedupeInteractiveRecords(all,now).filter(r=>r.type==="interactive"&&r.payload.kind==="prompt").map(r=>[r.id,r]));
  return deduped.map(r=>r.type==="interactive"&&r.payload.kind==="answer"&&!interactiveRevealed(prompts.get(text(r.payload.promptId)),now)
    ?{...r,payload:{...r.payload,correct:undefined,revealed:"false"}}:r);}
export interface InteractiveAggregateOptions{participants?:QualityParticipant[];participantIds?:string[];sessionId?:string;audience?:"manager"|"learner";}
const eligibleParticipantIds=(records:StoredQualityRecord[],prompt:StoredQualityRecord|undefined,opts:InteractiveAggregateOptions)=>{
  const sessionId=opts.sessionId||text(prompt?.payload.sessionId);
  if(opts.participants){
    const rows=opts.participants.filter(p=>!sessionId||p.sessionId===sessionId);
    const eligible=new Set(rows.filter(p=>!["absent","excused"].includes(String(p.attendanceStatus||""))).map(p=>p.userId).filter(Boolean));
    // Roster rows are authoritative when present; session scope ids only
    // fill in when no roster row exists for the session at all.
    if(rows.length)return{eligible,registered:new Set(rows.map(p=>p.userId).filter(Boolean))};}
  if(opts.participantIds?.length){const ids=new Set(opts.participantIds.filter(Boolean));return{eligible:ids,registered:ids};}
  return null;};
export function interactiveAggregate(records:StoredQualityRecord[],promptId:string,opts:InteractiveAggregateOptions={}){
  const deduped=dedupeInteractiveRecords(records);
  const canonicalId=canonicalInteractivePromptId(records,promptId);
  const prompt=deduped.find(r=>r.id===canonicalId&&r.payload.kind==="prompt")
    ||records.find(r=>r.id===promptId&&r.payload.kind==="prompt");
  const answers=uniqueInteractiveAnswers(deduped,canonicalId);
  let optionCount=0;try{const parsed=JSON.parse(text(prompt?.payload.optionsJson)||"[]");if(Array.isArray(parsed))optionCount=parsed.length;}catch{}
  const byChoice:Record<string,number>={};
  for(let i=0;i<optionCount;i++)byChoice[String(i)]=0;
  let correct=0;
  for(const a of answers){const c=text(a.payload.choice);byChoice[c]=(byChoice[c]||0)+1;if(a.payload.correct==="true")correct++;}
  const roster=eligibleParticipantIds(records,prompt,opts);
  const answeredIds=new Set(answers.map(a=>a.learnerId));
  const unansweredIds=roster?[...roster.eligible].filter(id=>!answeredIds.has(id)):null;
  return{promptId:canonicalId,total:answers.length,answered:answers.length,
    participants:roster?roster.eligible.size:null,registeredParticipants:roster?roster.registered.size:null,
    unanswered:unansweredIds?unansweredIds.length:null,
    answeredOutsideRoster:roster?answers.filter(a=>!roster.eligible.has(a.learnerId)).length:null,
    byChoice,options:Object.keys(byChoice).sort((a,b)=>Number(a)-Number(b)).map(k=>({choice:Number(k),count:byChoice[k]})),
    correct,incorrect:answers.length-correct,correctRate:answers.length?correct/answers.length:null};
}
export function publicInteractiveAggregate(records:StoredQualityRecord[],promptId:string,now=new Date().toISOString(),opts:InteractiveAggregateOptions={}){
  const canonicalId=canonicalInteractivePromptId(records,promptId);
  const prompt=records.find(r=>r.id===canonicalId&&r.type==="interactive"&&r.payload.kind==="prompt");
  const agg=interactiveAggregate(records,promptId,opts),revealed=interactiveRevealed(prompt,now);
  const state=interactivePromptState(prompt,now);
  if(revealed)return{...agg,state,revealed:true};
  // Pre-close: correctness never leaks. Learners also never see the live
  // per-option distribution (it reveals others' choices and herds the
  // rest); managers see distribution + participation, still no correct.
  const learner=opts.audience==="learner";
  return{...agg,state,revealed:false,correct:null,incorrect:null,correctRate:null,
    byChoice:learner?Object.fromEntries(Object.keys(agg.byChoice).map(k=>[k,null])):agg.byChoice,
    options:agg.options.map(o=>({...o,count:learner?null:o.count}))};}
export function publicInteractiveAnswer(result:any,prompt:StoredQualityRecord|undefined,records:StoredQualityRecord[],now=new Date().toISOString(),opts:InteractiveAggregateOptions={}){
  const canonicalId=prompt?canonicalInteractivePromptId(records,prompt.id):undefined;
  const canonicalPrompt=canonicalId?records.find(r=>r.id===canonicalId):prompt;
  const revealed=interactiveRevealed(canonicalPrompt,now);
  const record=result.record&&canonicalId?{...result.record,payload:{...result.record.payload,promptId:canonicalId,launchId:canonicalId}}:result.record;
  return{...result,record:redactInteractiveRecords([record],records,now)[0],correct:revealed?result.correct:null,revealed,
    state:interactivePromptState(canonicalPrompt,now),
    aggregate:canonicalPrompt?publicInteractiveAggregate(records,canonicalPrompt.id,now,{...opts,audience:"learner"}):null};}
export function dueSpacedReviews(records:StoredQualityRecord[],learnerId:string,now=new Date().toISOString()){
  return records.filter(r=>r.type==="spaced_review"&&r.learnerId===learnerId&&r.status!=="completed"&&Date.parse(text(r.payload.dueAt))<=Date.parse(now)&&!r.deletedAt);
}

/** Real backend counts. A rate/average with no denominator is null
 * (chưa có dữ liệu), never a fabricated 0 or 100. */
export function qualityCounts(records:StoredQualityRecord[],centralizedSessions:any[]=[],centralizedParticipants:any[]=[]){
  const live=records.filter(r=>!r.deletedAt);const byType:Record<string,number>={},byStatus:Record<string,number>={};
  for(const r of live){byType[r.type]=(byType[r.type]||0)+1;byStatus[`${r.type}:${r.status}`]=(byStatus[`${r.type}:${r.status}`]||0)+1;}
  const remediation=live.filter(r=>r.type==="remediation");
  const remediationCompleted=remediation.filter(r=>r.status==="completed").length;
  // Centralized-session summary comes from the centralizedSessions source of
  // truth (sessions + roster participants), never from interactive quality
  // records: a prompt/answer record is not a session and must not inflate it.
  const sessions=[...new Map((centralizedSessions||[]).filter(s=>s?.id&&!s.deletedAt).map(s=>[String(s.id),s])).values()];
  const sessionIds=new Set(sessions.map(s=>String(s.id)));
  const sessionByStatus:Record<string,number>={};
  for(const s of sessions)sessionByStatus[String(s.status||"unknown")]=(sessionByStatus[String(s.status||"unknown")]||0)+1;
  const participants=(centralizedParticipants||[]).filter(p=>sessionIds.has(String(p?.sessionId||"")));
  // Actual stats exclude cancelled/not-yet-held session personnel (see
  // attendanceStats standard); total/byStatus keep them for history.
  const bySession=sessions.map(s=>({sessionId:s.id,status:s.status||"unknown",excludedFromStats:!isActualSession(s),...attendanceStats(participants.filter(p=>String(p?.sessionId||"")===String(s.id)),[s])}));
  return{total:live.length,byType,byStatus,resolution:resolutionStats(live),
    remediation:{total:remediation.length,completed:remediationCompleted,completionRate:remediation.length?Math.round(remediationCompleted/remediation.length*1000)/10:null},
    centralizedSessions:{total:sessions.length,actualSessions:sessions.filter(isActualSession).length,cancelledSessions:sessions.filter(s=>s.status==="cancelled").length,byStatus:sessionByStatus,...attendanceStats(participants,sessions),bySession}};
}

/** Vietnamese date label that never renders "Invalid Date". */
export function qualityDateLabel(value?: string, withTime = false): string {
  if (!value) return "Chưa ghi";
  return (withTime ? formatViDateTime(value, "") : formatViDate(value)) || "Chưa ghi";
}
export const REFLECTION_STATUS_VN: Record<string, string> = { submitted: "Đã nộp, chờ duyệt", reviewed: "Đã duyệt", returned: "Trả lại bổ sung" };
export const REMEDIATION_STATUS_VN: Record<string, string> = { planned: "Đã lập kế hoạch", in_progress: "Đang bồi dưỡng", retest: "Chờ kiểm tra lại", completed: "Đã hoàn thành" };
export const RECOGNITION_STATUS_VN: Record<string, string> = { proposed: "Đang đề xuất", approved: "Đã phê duyệt", announced: "Đã biểu dương", published: "Đã biểu dương", revoked: "Không phê duyệt/thu hồi" };

/**
 * Unified mandatory-completion formula, identical in meaning to the admin
 * Overview (participationRate): validly completed due mandatory tasks /
 * due mandatory tasks x 100, always with numerator/denominator. A task is
 * due only when its deadline has passed; no denominator means no rate.
 */
export function dueMandatoryCompletion(
  topics: Array<{ id: string; required?: boolean; deadline?: string }>,
  progress: Array<{ userId: string; topicId: string; status?: string }>,
  learnerIds: string[],
  now = new Date()
) {
  const due = topics.filter(t => t.required && t.deadline && Number.isFinite(Date.parse(t.deadline)) && Date.parse(t.deadline) <= now.getTime());
  const done = new Set(progress.filter(p => String(p.status || "").toUpperCase() === "COMPLETED").map(p => `${p.userId}:${p.topicId}`));
  let numerator = 0;
  for (const learnerId of learnerIds) for (const topic of due) if (done.has(`${learnerId}:${topic.id}`)) numerator++;
  const denominator = learnerIds.length * due.length;
  return { numerator, denominator, rate: denominator ? Math.round(numerator / denominator * 1000) / 10 : null, dueTopicCount: due.length,
    formula: "Nhiệm vụ bắt buộc đã hoàn thành hợp lệ / nhiệm vụ bắt buộc đã đến hạn × 100",
    source: "Tiến độ học tập và hạn bài bắt buộc trên hệ thống (cùng công thức Tổng quan quản trị)" };
}

/**
 * Nguồn duy nhất cho hoàn thành nhiệm vụ bắt buộc đến hạn ở Tổng quan,
 * Báo cáo và Chất lượng: participation của báo cáo nhiệm vụ máy chủ
 * (nhiệm vụ bắt buộc đã giao, đến hạn, không miễn; hoàn thành hợp lệ).
 * Chưa tải/lỗi tải trả null — tuyệt đối không thay bằng định nghĩa
 * bài bắt buộc theo topics/progress (0/0) hay số 0 giả.
 */
export function resolveAssignmentCompletion(
  participation: { numerator?: unknown; denominator?: unknown } | null | undefined,
  state: "loading" | "ok" | "error"
) {
  if (state !== "ok" || !participation) return { numerator: null, denominator: null, rate: null, state };
  const numerator = Number(participation.numerator), denominator = Number(participation.denominator);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator < 0 || denominator < 0 || numerator > denominator)
    return { numerator: null, denominator: null, rate: null, state: "error" as const };
  return { numerator, denominator, rate: denominator ? Math.round(numerator / denominator * 1000) / 10 : null, state };
}

/** Real effectiveness metrics with numerator/denominator/source/period. */
export function realEffectivenessMetrics(input: {
  topics: Array<{ id: string; required?: boolean; deadline?: string }>;
  progress: Array<{ userId: string; topicId: string; status?: string }>;
  learnerIds: string[];
  /** Phạm vi lịch sử chính thức (gồm người đã ra khỏi lực lượng trong
   *  phạm vi quản lý); mặc định = learnerIds. Tách khỏi mẫu số hoàn
   *  thành nhiệm vụ của quân số hiện tại. */
  officialLearnerIds?: string[];
  examAttempts?: Array<any>;
  exams?: Array<any>;
  remediationPlans?: Array<{ status?: string }>;
  /** Hoàn thành nhiệm vụ từ báo cáo nhiệm vụ máy chủ (cùng Tổng quan/
   *  Báo cáo); có mặt thì thay định nghĩa topics/progress. */
  completionOverride?: { numerator: number; denominator: number } | null;
  periodStart: string; periodEnd: string; now?: Date;
}) {
  const completion = input.completionOverride
    ? { numerator: input.completionOverride.numerator, denominator: input.completionOverride.denominator,
        rate: input.completionOverride.denominator ? Math.round(input.completionOverride.numerator / input.completionOverride.denominator * 1000) / 10 : null }
    : dueMandatoryCompletion(input.topics, input.progress, input.learnerIds, input.now);
  const start = Date.parse(input.periodStart), end = Date.parse(input.periodEnd);
  // Cùng bộ chọn chính thức với Kiểm tra/Hồ sơ/Báo cáo (khử trùng alias,
  // loại ôn tập/thi thử/không rõ, chỉ lượt máy chủ đã xác nhận).
  const summary = officialSummary(input.examAttempts || [], input.officialLearnerIds || input.learnerIds,
    { exams: input.exams || [], from: start, toExclusive: end + 86400000 });
  const official = summary.items;
  const knowledgeScoreSum = Math.round(official.reduce((sum, a) => sum + Number(a.score), 0) * 10) / 10;
  const plans = input.remediationPlans || [];
  const remediationDone = plans.filter(p => p.status === "completed").length;
  return {
    periodStart: input.periodStart, periodEnd: input.periodEnd,
    source: "Nhiệm vụ bắt buộc đến hạn, kiểm tra chính thức do hệ thống chấm và kế hoạch bồi dưỡng trên hệ thống",
    completionNumerator: completion.numerator, completionDenominator: completion.denominator, completionRate: completion.rate,
    knowledgeScoreSum, knowledgeCount: official.length,
    knowledgeScore: official.length ? Math.round(knowledgeScoreSum / official.length * 10) / 10 : null,
    remediationNumerator: remediationDone, remediationDenominator: plans.length,
    remediationRate: plans.length ? Math.round(remediationDone / plans.length * 1000) / 10 : null
  };
}

/**
 * Evidence for a remediation plan (BUG-B3-04). The source/baseline is the
 * manager-selected graded official attempt (never an auto-picked practice,
 * mock or retest row); the after/retest is only the attempt explicitly
 * linked to this plan's review assignment with baseline = that source.
 * Unlinked later attempts never become the retest or overwrite the pair.
 */
export function remediationEvidenceFor(input: {
  learnerId: string;
  topics: Array<{ id: string; title: string; required?: boolean; deadline?: string }>;
  progress: Array<{ userId: string; topicId: string; status?: string }>;
  quizAttempts?: Array<{ id: string; userId: string; topicId?: string; score?: number; status?: string; wrongCount?: number; submittedAt?: string; startedAt?: string }>;
  examAttempts?: Array<any>;
  exams?: Array<any>;
  topicId?: string; now?: Date;
  sourceAttemptId?: string; reviewAssignmentId?: string;
}) {
  const now = input.now || new Date();
  const titleOf = (id?: string) => input.topics.find(t => t.id === id)?.title || "Chuyên đề học tập";
  const quizzes = dedupeAttemptsByIdentity((input.quizAttempts || []).filter(a => a.userId === input.learnerId && a.status === "submitted" && Number.isFinite(Number(a.score))));
  const candidates = remediationSourceCandidates({ learnerId: input.learnerId, topicId: input.topicId, examAttempts: input.examAttempts, exams: input.exams });
  const selected = input.sourceAttemptId
    ? candidates.find(c => c.keys.includes(String(input.sourceAttemptId)))
    : undefined;
  const baseline = selected?.attempt;
  // Cùng resolveRemediationOutcome với Hồ sơ/Báo cáo/CSV: kế hoạch đã gắn
  // reviewAssignmentId vẫn nhận lượt kiểm tra lại baseline-only (cấp phép).
  const outcome = selected ? resolveRemediationOutcome({ learnerId: input.learnerId,
    sourceAttemptId: selected.attemptId, reviewAssignmentId: input.reviewAssignmentId,
    baselineScore: selected.score, attempts: input.examAttempts || [] }) : null;
  const cmp = outcome?.afterScore !== undefined
    ? { after: { attemptId: outcome.retestAttemptId, score: outcome.afterScore }, delta: outcome.delta ?? null } : null;
  const lowQuizzes = quizzes.filter(a => Number(a.score) < 6 && (!input.topicId || a.topicId === input.topicId));
  const weak = new Map<string, { topicId: string; topicTitle: string; lowAttempts: number; wrongAnswers: number }>();
  for (const a of lowQuizzes.filter(q => q.topicId)) {
    const row = weak.get(a.topicId!) || { topicId: a.topicId!, topicTitle: titleOf(a.topicId), lowAttempts: 0, wrongAnswers: 0 };
    row.lowAttempts++; row.wrongAnswers += Number(a.wrongCount || 0); weak.set(a.topicId!, row);
  }
  for (const p of input.progress.filter(p => p.userId === input.learnerId && String(p.status || "").toUpperCase() === "NEED_REVIEW")) {
    const row = weak.get(p.topicId) || { topicId: p.topicId, topicTitle: titleOf(p.topicId), lowAttempts: 0, wrongAnswers: 0 };
    weak.set(p.topicId, row);
  }
  const doneTopics = new Set(input.progress.filter(p => p.userId === input.learnerId && String(p.status || "").toUpperCase() === "COMPLETED").map(p => p.topicId));
  const overdue = input.topics.filter(t => t.required && t.deadline && Date.parse(t.deadline) < now.getTime() && !doneTopics.has(t.id));
  const parts: string[] = [];
  if (selected) parts.push(`lượt nguồn ${selected.examTitle} ${formatViScore(selected.score)}${selected.submittedAt && formatViDate(selected.submittedAt) ? ` ngày ${formatViDate(selected.submittedAt)}` : ""}`);
  if (lowQuizzes.length) parts.push(`${lowQuizzes.length} lượt luyện tập điểm dưới 6`);
  if (weak.size) parts.push(`nội dung yếu: ${[...weak.values()].map(w => w.topicTitle).join("; ")}`);
  if (overdue.length) parts.push(`${overdue.length} bài bắt buộc quá hạn`);
  if (!parts.length) parts.push(candidates.length
    ? "Chọn lượt kiểm tra chính thức làm căn cứ nguồn cho kế hoạch"
    : "Chưa có lượt kiểm tra chính thức đủ điều kiện làm nguồn; cán bộ ghi rõ căn cứ quan sát trực tiếp");
  return {
    summary: parts.join(" · "),
    weakTopics: [...weak.values()],
    overdueTopicTitles: overdue.map(t => t.title),
    candidates,
    sourceAttemptId: selected?.attemptId,
    baselineScore: selected ? selected.score : undefined,
    afterScore: cmp?.after ? Number(cmp.after.score) : undefined,
    retestAttemptId: cmp?.after?.attemptId,
    delta: cmp?.delta ?? undefined,
    evidenceRefs: [...(selected ? [selected.attemptId] : []), ...lowQuizzes.map(a => a.id), ...overdue.map(t => `topic:${t.id}`)]
  };
}

/** Aggregate interactive answers by phase for result exploitation/reteach. */
export function interactivePhaseAggregate(records: StoredQualityRecord[], sessionId?: string) {
  // Duplicate launches/answers are collapsed first so phase counts and the
  // reteach list never double-count one displayed question.
  const deduped = dedupeInteractiveRecords(records);
  const prompts = deduped.filter(r => r.type === "interactive" && r.payload.kind === "prompt" && !r.deletedAt
    && (!sessionId || text(r.payload.sessionId) === sessionId));
  const answers = uniqueInteractiveAnswers(deduped);
  const phases = ["pre", "mid", "post"].map(phase => {
    const promptIds = new Set(prompts.filter(p => text(p.payload.phase) === phase).map(p => p.id));
    const rows = answers.filter(a => promptIds.has(text(a.payload.promptId)));
    const revealed = rows.filter(a => ["true","false"].includes(text(a.payload.correct)));
    const correct = revealed.filter(a => a.payload.correct === "true").length;
    return { phase, prompts: promptIds.size, answers: rows.length, revealedAnswers: revealed.length, correct,
      correctRate: revealed.length ? Math.round(correct / revealed.length * 1000) / 10 : null };
  });
  const pre = phases[0], post = phases[2];
  const reteach = prompts.map(p => {
    const rows = answers.filter(a => text(a.payload.promptId) === p.id);
    const revealed = rows.filter(a => ["true","false"].includes(text(a.payload.correct)));
    const correct = revealed.filter(a => a.payload.correct === "true").length;
    return { promptId: p.id, phase: text(p.payload.phase), questionText: text(p.payload.questionText) || "Câu hỏi trong buổi học",
      answers: rows.length, revealedAnswers: revealed.length, correct, correctRate: revealed.length ? Math.round(correct / revealed.length * 1000) / 10 : null };
  }).filter(r => r.revealedAnswers > 0 && (r.correctRate ?? 100) < 70)
    .sort((a, b) => (a.correctRate ?? 0) - (b.correctRate ?? 0));
  return { phases, reteach,
    gain: pre.correctRate !== null && post.correctRate !== null ? Math.round((post.correctRate - pre.correctRate) * 10) / 10 : null };
}
