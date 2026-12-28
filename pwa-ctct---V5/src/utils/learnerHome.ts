// WP-04 learner home logic. Pure helpers; backend records remain SSOT.
import { dedupeExamsByBusinessKey, examAliasIds, normalizeExamTitleKey } from "./examBankLoad";
import { isDqtvTarget, isRegularForceTarget } from "./audience";
import { resolveSessionTitle, resolveTopicTitle } from "./topicTitle";
import { formatViDateTime, formatViPercent } from "./display";
export { dedupeExamsByBusinessKey };
export type ReflectionState="none"|"submitted"|"reviewed"|"returned";
export const REFLECTION_LABELS:Record<ReflectionState,string>={none:"Chưa nộp bài thu hoạch",submitted:"Đã nộp — chờ cán bộ duyệt",reviewed:"Đã được duyệt",returned:"Cần bổ sung theo nhận xét"};
export function reflectionState(record:any):ReflectionState{const s=String(record?.status||record?.payload?.status||"");if(s==="reviewed")return"reviewed";if(s==="returned")return"returned";if(s==="submitted")return"submitted";return record?"submitted":"none";}
export function reflectionRecordId(userId:string,topicId:string,assignmentId?:string):string{const clean=(v:string)=>String(v||"").replace(/[^A-Za-z0-9_-]/g,"_");return `reflection_${clean(userId)}_${clean(assignmentId||topicId)}`;}
export function pickReflection(records:any[],userId:string,topicId:string,assignmentId?:string):any|null{
 const mine=(records||[]).filter(r=>r?.type==="reflection"&&!r.deletedAt&&(r.learnerId===userId||r.payload?.userId===userId)&&String(r.payload?.topicId||"")===String(topicId));
 if(!mine.length)return null;
 const sorted=[...mine].sort((a,b)=>String(b.updatedAt||b.createdAt||"").localeCompare(String(a.updatedAt||a.createdAt||"")));
 if(assignmentId)return sorted.find(r=>String(r.payload?.assignmentId||"")===String(assignmentId))||null;
 return sorted.find(r=>!r.payload?.assignmentId)||sorted[0];
}
export interface CompletionCheck{reflectionDone:boolean;quizRequired:boolean;quizPassed:boolean;complete:boolean;missing:string[]}
export function completionCheck(input:{reflection:ReflectionState;hasQuiz:boolean;bestQuizScore:number|null;passScore?:number;reflectionRequired?:boolean;reflectionReviewRequired?:boolean}):CompletionCheck{
 const passScore=input.passScore??6;const reflectionRequired=input.reflectionRequired!==false;const reviewRequired=reflectionRequired&&input.reflectionReviewRequired!==false;
 const reflectionDone=!reflectionRequired||(reviewRequired?input.reflection==="reviewed":input.reflection==="submitted"||input.reflection==="reviewed");
 const quizPassed=!input.hasQuiz||(input.bestQuizScore!==null&&input.bestQuizScore>=passScore);const missing:string[]=[];
 if(!reflectionDone)missing.push(input.reflection==="returned"?"bổ sung bài thu hoạch theo nhận xét và nộp lại":input.reflection==="submitted"&&reviewRequired?"chờ cán bộ duyệt bài thu hoạch":"nộp bài thu hoạch/củng cố");
 if(input.hasQuiz&&!quizPassed)missing.push(`đạt bài tự kiểm tra từ ${passScore}/10`);
 return{reflectionDone,quizRequired:input.hasQuiz,quizPassed,complete:reflectionDone&&quizPassed,missing};
}
const normTitle=(v:any)=>String(v||"").trim().toLocaleLowerCase("vi").replace(/\s+/g," ");
export function bestLessonQuizScore(input:{attempts:any[];reviews:any[];userId:string;topicId:string;topicTitle?:string;lessonVersion?:string;assignmentId?:string}):number|null{
 const scores:number[]=[];
 for(const a of input.attempts||[]){
  if((a.userId||a.user_id||a.UserID)!==input.userId)continue;
  if(String(a.topicId||a.topic_id||a.TopicID||"")!==input.topicId)continue;
  if(input.assignmentId&&a.assignmentId&&String(a.assignmentId)!==input.assignmentId)continue;
  const version=String(a.lessonVersion||a.topicVersion||a.version||"");
  if(input.lessonVersion&&version&&version!==String(input.lessonVersion))continue;
  if(!["submitted","graded","reviewed"].includes(String(a.status||a.Status||"submitted").toLowerCase()))continue;
  const score=Number(a.score??a.Score);if(Number.isFinite(score))scores.push(score);
 }
 for(const r of input.reviews||[]){
  const type=String(r.sourceType||r.SourceType||"");const topic=String(r.topicId||r.TopicID||"");const title=normTitle(r.title||r.Title);
  const version=String(r.lessonVersion||r.topicVersion||r.version||"");
  if(input.lessonVersion&&version&&version!==String(input.lessonVersion))continue;
  if(type==="learningQuiz"&&(topic===input.topicId||(!topic&&input.topicTitle&&title===normTitle(input.topicTitle)))&&Number.isFinite(Number(r.score??r.Score))&&Number(r.total??r.Total)>0&&Number(r.correct??r.Correct)+Number(r.wrong??r.Wrong)+Number((r.skip??r.Skip)||0)===Number(r.total??r.Total))scores.push(Number(r.score??r.Score));
 }
 return scores.length?Math.max(...scores):null;
}
export function deriveLessonCompleted(input:{progressStatus?:string;reflection:ReflectionState;bestQuizScore:number|null;hasQuiz:boolean;reflectionRequired?:boolean;reflectionReviewRequired?:boolean}):boolean{
 const check=completionCheck({reflection:input.reflection,hasQuiz:input.hasQuiz,bestQuizScore:input.bestQuizScore,reflectionRequired:input.reflectionRequired,reflectionReviewRequired:input.reflectionReviewRequired});
 if(check.complete)return true;
 // A newer returned/pending reflection overrides a stale COMPLETED row.
 if(input.reflectionRequired!==false&&["returned","submitted"].includes(input.reflection))return false;
 return String(input.progressStatus||"").toUpperCase()==="COMPLETED"&&(!input.hasQuiz||check.quizPassed);
}
const DONE_STATUSES=["completed","equivalent","exempt"];
export const isAssignmentDone=(a:any)=>DONE_STATUSES.includes(String(a?.participantStatus||a?.status||"").toLowerCase());

/** Learner identity used only to enforce explicit audience/org scope.
 * Callers that omit it keep the legacy unscoped behaviour (unit fixtures);
 * Dashboard always passes the signed-in learner, so an entity that names
 * another user/village/category/unit/organization never reaches Home,
 * reminders, or a progress denominator. Empty audience lists mean open. */
export interface LearnerScope{id?:string;userId?:string;unitId?:string;organizationId?:string;organizationPath?:string;villageId?:string;militiaCategory?:string}
const scopeUserId=(s?:LearnerScope)=>String(s?.id||s?.userId||"");
const asList=(v:any):string[]=>Array.isArray(v)?v.map(x=>String(x??"")).filter(Boolean):v===undefined||v===null||v===""?[]:[String(v)];
const listMatches=(values:any,mine:string)=>{const list=asList(values);return !list.length||(Boolean(mine)&&list.includes(mine));};
const scalarMatches=(value:any,allowed:string[])=>value===undefined||value===null||value===""||allowed.filter(Boolean).includes(String(value));
function audienceInScope(e:any,scope?:LearnerScope):boolean{
 if(!scope)return true;
 const uid=scopeUserId(scope);
 if(!listMatches(e?.assignedUserIds,uid))return false;
 if(!listMatches(e?.assignedVillageIds,scope.villageId||""))return false;
 if(!listMatches(e?.assignedMilitiaCategories,scope.militiaCategory||""))return false;
 // Ancestor organizations on the learner path are in scope: a kỳ/bài
 // assigned by Bộ CHQS thành phố reaches its Yên Thế learner, while a
 // sibling unit never does.
 const orgs=[scope.unitId||"",scope.organizationId||"",
  ...String(scope.organizationPath||"").split(/[/>]/).map(x=>x.trim())].filter(Boolean);
 const orgListMatches=(values:any)=>{const list=asList(values);return !list.length||list.some(v=>orgs.includes(v));};
 if(!listMatches(e?.recipientUserIds,uid))return false;
 if(!listMatches(e?.participantUserIds,uid))return false;
 if(!orgListMatches(e?.assignedUnitIds))return false;
 if(!orgListMatches(e?.assignedOrganizationIds))return false;
 if(!scalarMatches(e?.assignedToUserId,[uid]))return false;
 if(!scalarMatches(e?.assignedVillageId,[scope.villageId||""]))return false;
 if(!scalarMatches(e?.assignedMilitiaCategory,[scope.militiaCategory||""]))return false;
 if(!scalarMatches(e?.assignedToUnitId,orgs))return false;
 if(!scalarMatches(e?.assignedOrganizationId,orgs))return false;
 if(!scalarMatches(e?.organizationId,orgs))return false;
 return true;
}
export const assignmentInLearnerScope=(a:any,scope?:LearnerScope)=>Boolean(a)&&audienceInScope(a,scope)
 &&(!scope||scalarMatches(a?.learnerId,[scopeUserId(scope)])&&scalarMatches(a?.participantUserId,[scopeUserId(scope)]));
export const topicInLearnerScope=(t:any,scope?:LearnerScope)=>Boolean(t)
 &&(!t?.editorialStatus||String(t.editorialStatus).toLowerCase()==="published")&&audienceInScope(t,scope);
export const examInLearnerScope=(e:any,scope?:LearnerScope)=>{
 if(!e||!audienceInScope(e,scope))return false;
 // Bank targets name the force group: a regular-force-only kỳ never
 // reaches a DQTV learner's Home (and vice versa), matching the
 // eligible-target gate on the exam screen. Neutral targets stay open.
 const category=String(scope?.militiaCategory||"").toLowerCase();
 const targets=Array.isArray(e.targets)?e.targets:[];
 if(!category||!targets.length)return true;
 const kind=category==="ban_chqs_standing"?"regular"
  :["first_year","mobile","on_site","specialist","standing_militia"].includes(category)?"dqtv":"";
 if(!kind)return true;
 return targets.some((t:any)=>{const text=typeof t==="string"?t:`${t?.key||""} ${t?.label||""}`;
  const targetKind=isDqtvTarget(text)?"dqtv":isRegularForceTarget(text)?"regular":"";
  return !targetKind||targetKind===kind;});
};
export function sessionInLearnerScope(s:any,scope?:LearnerScope):boolean{
 if(!s)return false;
 if(!audienceInScope(s,scope))return false;
 if(!scope)return true;
 const uid=scopeUserId(scope);
 if(Array.isArray(s.participantUserIds)&&s.participantUserIds.length&&!s.participantUserIds.map(String).includes(uid))return false;
 if(s.myParticipant&&String(s.myParticipant.userId||"")!==uid)return false;
 switch(String(s.scope||"all").toLowerCase()){
  case "all":return true;
  case "village":return Boolean(scope.villageId)&&String(s.villageId||"")===scope.villageId;
  case "category":return Boolean(scope.militiaCategory)&&String(s.militiaCategory||"")===scope.militiaCategory;
  case "village_category":return Boolean(scope.villageId&&scope.militiaCategory)&&String(s.villageId||"")===scope.villageId&&String(s.militiaCategory||"")===scope.militiaCategory;
  case "users":return Array.isArray(s.participantUserIds)&&s.participantUserIds.map(String).includes(uid);
  default:return false;
 }
}

/** Stable business keys: identity only, never deadline/version/status, so
 * the same assignment/exam/session/topic cannot reappear as a "new" task
 * or reminder when its schedule or version label changes. */
export const assignmentBusinessKey=(a:any)=>`assignment:${String(a?.assignmentId||a?.id||a?.topicId||"")}${a?.assignmentId&&a?.topicId?`:${a.topicId}`:""}`;
export const examBusinessKey=(e:any)=>`exam:${String(e?.bankId||e?.id||"")}`;
export const sessionBusinessKey=(s:any)=>`session:${String(s?.id||"")}`;
export const topicBusinessKey=(t:any)=>`topic:${String(t?.id||"")}`;
/** Diacritic-insensitive title identity shared by topic/session dedupe. */
export const normalizeBusinessTitle=(v:any)=>normalizeExamTitleKey(v);
const updatedOf=(e:any)=>Date.parse(String(e?.updatedAt||e?.createdAt||""))||0;
const dayOf=(v:any)=>{const t=Date.parse(String(v||""));return Number.isFinite(t)&&t>0?Math.floor((t+7*3600e3)/86400e3):null;};
const aliasIdsOf=(e:any)=>[...new Set([e?.id,...(Array.isArray(e?.aliasIds)?e.aliasIds:[])].map(x=>String(x||"")).filter(Boolean))];
const assignmentRank=(a:any)=>{const st=String(a?.participantStatus||a?.status||"").toLowerCase();
 return ["completed","equivalent"].includes(st)?5:st==="exempt"?4:st==="in_progress"||st==="overdue"?3:st==="deferred"?2:1;};
/** Same learner work under a second assignment/participant id: same
 * topic (or same normalized topic title when ids are missing), same
 * remediation purpose, compatible plan and deadline day. A re-assignment
 * in another plan or for another deadline day is distinct work and
 * stays; remediation củng cố never collapses into the regular task. */
const sameAssignmentBusiness=(a:any,b:any):boolean=>{
 if(Boolean(a?.remediation)!==Boolean(b?.remediation))return false;
 const ownerA=String(a?.assignedToUserId||a?.learnerId||a?.participantUserId||"");
 const ownerB=String(b?.assignedToUserId||b?.learnerId||b?.participantUserId||"");
 if(ownerA&&ownerB&&ownerA!==ownerB)return false;
 if(a?.planId&&b?.planId&&String(a.planId)!==String(b.planId))return false;
 const dueA=dayOf(a?.effectiveDeadline||a?.deadline),dueB=dayOf(b?.effectiveDeadline||b?.deadline);
 if(dueA!==null&&dueB!==null&&dueA!==dueB)return false;
 if(a?.topicId&&b?.topicId)return String(a.topicId)===String(b.topicId)
  ||Boolean(normalizeBusinessTitle(a?.topicTitle||a?.title))
   &&normalizeBusinessTitle(a?.topicTitle||a?.title)===normalizeBusinessTitle(b?.topicTitle||b?.title);
 const titleA=normalizeBusinessTitle(a?.topicTitle||a?.title),titleB=normalizeBusinessTitle(b?.topicTitle||b?.title);
 return Boolean(titleA)&&titleA===titleB;
};
/** One row per business assignment; the most advanced duplicate wins so a
 * stale not_started copy cannot reopen (or double-count) finished work.
 * Required is OR-merged and alias ids are kept for context lookups. */
export function dedupeAssignments(rows:any[]):any[]{
 const out:any[]=[];
 for(const a of rows||[]){if(!a)continue;
  const idx=out.findIndex(prev=>assignmentBusinessKey(prev)===assignmentBusinessKey(a)
   ||(a?.assignmentId&&prev?.assignmentId&&String(a.assignmentId)===String(prev.assignmentId)
     &&String(a?.topicId||"")===String(prev?.topicId||""))
   ||sameAssignmentBusiness(prev,a));
  if(idx<0){out.push(a);continue;}
  const prev=out[idx];
  const winner=assignmentRank(a)>assignmentRank(prev)
   ||(assignmentRank(a)===assignmentRank(prev)&&updatedOf(a)>updatedOf(prev))?a:prev;
  const other=winner===a?prev:a;
  out[idx]={...other,...winner,required:Boolean(prev.required||a.required),
   aliasIds:[...new Set([...aliasIdsOf(prev),...aliasIdsOf(a),
    String(prev.assignmentId||""),String(a.assignmentId||"")])].filter(id=>id&&id!==String(winner.id||""))};
 }
 return out;
}
/** One row per business topic: same id (any version), or same normalized
 * title under a different id (published lesson record vs legacy topic).
 * Caller order is priority (published lessons first in App) unless a
 * later copy is published and the kept one is not; required is
 * OR-merged and alias ids kept so progress recorded under a duplicate
 * id still counts once. Same title in a different category/plan stays. */
export function dedupeTopics(rows:any[]):any[]{
 const out:any[]=[];
 // FIX-05 perf: normalize each title once per row. Re-normalizing both
 // titles for every pair cost ~3.5ms for 23 topics and this runs on
 // every Học tập render (App merge + LearningCenter + progress).
 const outTitles:string[]=[];
 const published=(t:any)=>String(t?.editorialStatus||"published").toLowerCase()==="published";
 for(const t of rows||[]){if(!t?.id&&!t?.title)continue;
  const title=normalizeBusinessTitle(t?.title);
  const idx=out.findIndex((prev,prevIdx)=>{
   if(t?.id&&aliasIdsOf(prev).includes(String(t.id)))return true;
   if(!title||title!==outTitles[prevIdx])return false;
   if(t?.category&&prev?.category&&String(t.category)!==String(prev.category))return false;
   if(t?.planId&&prev?.planId&&String(t.planId)!==String(prev.planId))return false;
   return true;});
  if(idx<0){out.push(t);outTitles.push(title);continue;}
  const prev=out[idx];
  const winner=published(t)&&!published(prev)?t:prev;
  const other=winner===t?prev:t;
  out[idx]={...other,...winner,required:Boolean(prev.required||t.required),
   aliasIds:[...new Set([...aliasIdsOf(prev),...aliasIdsOf(t)])].filter(id=>id!==String(winner.id||""))};
  outTitles[idx]=normalizeBusinessTitle(out[idx]?.title);
 }
 return out;
}
export const dedupeTopicsById=dedupeTopics;
/** One row per business session: same id, or same normalized title at
 * the same start instant for a compatible scope/topic under a second
 * id. Same title at another time (morning/afternoon) or for another
 * village/category stays a distinct buổi học. */
export function dedupeSessionsById(rows:any[]):any[]{
 const out:any[]=[];
 const score=(x:any)=>String(x?.status||"").toLowerCase()==="published"?2:String(x?.status||"").toLowerCase()==="approved"?1:0;
 const startOf=(x:any)=>Date.parse(String(x?.startsAt||x?.startAt||x?.scheduledAt||""));
 for(const s of rows||[]){if(!s?.id&&!s?.title)continue;
  const idx=out.findIndex(prev=>{
   if(s?.id&&aliasIdsOf(prev).includes(String(s.id)))return true;
   const title=normalizeBusinessTitle(s?.title);
   if(!title||title!==normalizeBusinessTitle(prev?.title))return false;
   const a=startOf(s),b=startOf(prev);
   if(!Number.isFinite(a)||!Number.isFinite(b)||a!==b)return false;
   if(s?.topicId&&prev?.topicId&&String(s.topicId)!==String(prev.topicId))return false;
   for(const f of ["scope","villageId","militiaCategory","place","location"]){
    if(s?.[f]&&prev?.[f]&&String(s[f])!==String(prev[f]))return false;}
   const pa=Array.isArray(s?.participantUserIds)?s.participantUserIds.map(String):[];
   const pb=Array.isArray(prev?.participantUserIds)?prev.participantUserIds.map(String):[];
   if(pa.length&&pb.length&&!pa.some((v:string)=>pb.includes(v)))return false;
   return true;});
  if(idx<0){out.push(s);continue;}
  const prev=out[idx];
  const winner=score(s)>score(prev)||(score(s)===score(prev)&&updatedOf(s)>updatedOf(prev))?s:prev;
  const other=winner===s?prev:s;
  out[idx]={...other,...winner,
   aliasIds:[...new Set([...aliasIdsOf(prev),...aliasIdsOf(s)])].filter(id=>id!==String(winner.id||""))};
 }
 return out;
}

export interface TodayTask{
 kind:"assignment"|"remediation"|"exam"|"topic"|"review"|"session"|"spaced"|"done";
 title:string;detail:string;badge:string;topicId?:string;assignmentId?:string;examId?:string;
 lessonVersion?:string;planId?:string;sessionId?:string;reviewRecordId?:string;sourceAttemptId?:string;
 dueAt?:string;startsAt?:string;actionable:boolean;overdue:boolean;reminderKey:string;businessKey?:string;
}
const dateLabel=(v?:string)=>v?formatViDateTime(v,""):"";
const timeOf=(v:any)=>{const t=Date.parse(String(v||""));return Number.isFinite(t)?t:Number.POSITIVE_INFINITY;};
const deadlineTime=(a:any)=>timeOf(a?.effectiveDeadline||a?.deadline||a?.deferredUntil);
export function rankTodayTasks(input:{
 assignments:any[];topics:any[];progressByTopic:Map<string,any>|Record<string,any>;
 exams?:any[];submittedExamIds?:Set<string>;sessions?:any[];spacedReviews?:any[];now?:number;
 learner?:LearnerScope;scope?:LearnerScope;
}):TodayTask[]{
 const now=input.now??Date.now();
 const scope=input.learner||input.scope;
 const progressOf=(topicId:string)=>input.progressByTopic instanceof Map?input.progressByTopic.get(topicId):input.progressByTopic[topicId];
 const topics=dedupeTopicsById((input.topics||[]).filter(t=>topicInLearnerScope(t,scope)));
 const topicById=new Map<string,any>();
 for(const t of topics)for(const id of aliasIdsOf(t))topicById.set(id,t);
 const assignments=dedupeAssignments((input.assignments||[]).filter(a=>assignmentInLearnerScope(a,scope)
  &&!["cancelled","canceled","archived","revoked"].includes(String(a?.participantStatus||a?.status||"").toLowerCase())));
 const scored:Array<{task:TodayTask;rank:number;when:number}>=[];const seen=new Set<string>();
 // Any in-scope assignment (open, done, exempt, deferred) covers its topic:
 // the same lesson must not resurface as a separate topic task.
 const coveredTopics=new Set<string>();
 for(const a of assignments){
  const covered=topicById.get(String(a.topicId||""))
   ||topics.find(t=>normalizeBusinessTitle(t.title)
     &&normalizeBusinessTitle(t.title)===normalizeBusinessTitle(a.topicTitle||a.title));
  if(covered)for(const id of aliasIdsOf(covered))coveredTopics.add(id);
  else if(a.topicId)coveredTopics.add(String(a.topicId));
 }
 const push=(task:TodayTask,rank:number,when=Number.POSITIVE_INFINITY)=>{task.businessKey=task.businessKey||task.reminderKey;if(seen.has(task.businessKey))return;seen.add(task.businessKey);scored.push({task,rank,when});};
 const open=assignments.filter(a=>{
  if(isAssignmentDone(a))return false;
  if(String(a.participantStatus||"")==="deferred"&&timeOf(a.deferredUntil)>now)return false;
  return true;
 });
 for(const a of open){
  const topic=topicById.get(a.topicId);
  const due=deadlineTime(a);const overdue=due<now||a.participantStatus==="overdue";
  const dueToday=Number.isFinite(due)&&due>=now&&due-now<=86400000;
  const rank=overdue&&a.required?0:overdue&&a.remediation?1:overdue?2:dueToday&&(a.required||a.remediation)?3:a.remediation?5:a.required?6:9;
  push({kind:a.remediation?"remediation":"assignment",title:resolveTopicTitle(a,{topics:topic?[topic,...topics]:topics},{fallback:"Bài học được giao"}),
   detail:[a.remediation?"Ôn tập củng cố":a.required?"Nhiệm vụ bắt buộc được giao":"Nhiệm vụ được giao",
    Number.isFinite(due)?`Hạn ${dateLabel(new Date(due).toISOString())}`:"",
    a.participantStatus==="in_progress"?"Đang thực hiện":"Chưa bắt đầu"].filter(Boolean).join(" · "),
   badge:overdue?"Quá hạn":a.remediation?"Củng cố":a.required?"Bắt buộc":"Được giao",
   topicId:a.topicId,assignmentId:a.id,lessonVersion:String(a.lessonVersion||a.topicVersion||topic?.version||topic?.versionLabel||"")||undefined,
   planId:a.planId||topic?.planId,sourceAttemptId:a.sourceAttemptId||a.sourceResultId,
   dueAt:Number.isFinite(due)?new Date(due).toISOString():undefined,actionable:true,overdue,
   reminderKey:assignmentBusinessKey(a)},rank,due);
 }
 for(const exam of dedupeExamsByBusinessKey(input.exams||[])){
  if(!examInLearnerScope(exam,scope))continue;
  const kind=String(exam.assessmentType||exam.apiSource||exam.bankMode||exam.mode||"").toLowerCase();
  if(kind==="mock")continue;
  if(String(exam.bankId||exam.id||"").startsWith("fallback_"))continue;
  if(["draft","approved","archived"].includes(String(exam.lifecycleStatus||"").toLowerCase()))continue;
  if(["expired","closed","cancelled","canceled"].includes(String(exam.status||"").toLowerCase()))continue;
  if(examAliasIds(exam).some(id=>input.submittedExamIds?.has(id)))continue;
  const starts=timeOf(exam.startDate||exam.startsAt||exam.openAt);const ends=timeOf(exam.endDate||exam.endsAt||exam.closeAt);
  const status=String(exam.status||"").toLowerCase();
  const upcoming=Number.isFinite(starts)&&starts>now;
  const active=!upcoming&&(["active","open"].includes(status)||(starts<=now&&ends>now));
  if(!active&&!upcoming)continue;
  if(Number.isFinite(ends)&&ends<now)continue;
  push({kind:"exam",title:exam.title,
   detail:active?`Kiểm tra chính thức đang diễn ra · ${exam.durationMinutes||""} phút${Number.isFinite(ends)?` · Hạn ${dateLabel(new Date(ends).toISOString())}`:""}`
    :`Kiểm tra chính thức · Mở lúc ${dateLabel(new Date(starts).toISOString())} · ${exam.durationMinutes||""} phút`,
   badge:active?"Kiểm tra":"Sắp mở",examId:exam.bankId||exam.id,topicId:exam.topicId,
   startsAt:Number.isFinite(starts)?new Date(starts).toISOString():undefined,
   dueAt:Number.isFinite(ends)?new Date(ends).toISOString():undefined,
   actionable:active,overdue:false,reminderKey:examBusinessKey(exam)},active?4:8,active?ends:starts);
 }
 for(const s of dedupeSessionsById(input.sessions||[])){
  if(!sessionInLearnerScope(s,scope))continue;
  const status=String(s.status||"").toLowerCase();
  if(status&&status!=="published")continue;
  const starts=timeOf(s.startsAt||s.startAt||s.scheduledAt);const ends=timeOf(s.endsAt||s.endAt);
  if(Number.isFinite(ends)&&ends<now)continue;
  if(Number.isFinite(starts)&&starts-now>7*86400000)continue;
  const ongoing=Number.isFinite(starts)&&starts<=now&&(!Number.isFinite(ends)||ends>=now);
  push({kind:"session",title:resolveSessionTitle(s,{topics}),
   detail:[ongoing?"Đang diễn ra":"Buổi học tập trung",Number.isFinite(starts)?dateLabel(new Date(starts).toISOString()):"",s.place||s.location||""].filter(Boolean).join(" · "),
   badge:ongoing?"Đang học":"Lịch học",sessionId:s.id,topicId:s.topicId,
   lessonVersion:String(s.lessonVersion||"")||undefined,
   startsAt:Number.isFinite(starts)?new Date(starts).toISOString():undefined,
   dueAt:Number.isFinite(ends)?new Date(ends).toISOString():undefined,
   actionable:true,overdue:false,reminderKey:sessionBusinessKey(s)},ongoing?4:7,starts);
 }
 // Spaced identity is learner+topic+question, never the record id:
 // duplicate records for one question count once, and a completed/
 // mastered copy beats a stale due copy. With a learner scope, an
 // unowned record is out of scope, not everyone's ôn tập.
 const spacedByKey=new Map<string,any>();
 const spacedRank=(r:any)=>{const st=String((r?.payload||r)?.status||r?.status||"").toLowerCase();
  return ["completed","mastered","retired"].includes(st)?2:1;};
 for(const r of input.spacedReviews||[]){
  const p=r?.payload||r;if(!p)continue;
  const owner=String(r?.learnerId||p?.learnerId||p?.userId||"");
  if(scope&&owner!==scopeUserId(scope))continue;
  const questionId=String(p.questionId||p.qid||p.sourceQuestionId||"");
  const key=questionId?`spaced:${owner}:${p.topicId||""}:${questionId}`
   :r?.id||p?.id?`spaced-id:${r?.id||p?.id}`
   :`spaced:${owner}:${p.topicId||""}:${normalizeBusinessTitle(p.questionText||p.title)}`;
  const prev=spacedByKey.get(key);
  if(!prev||spacedRank(r)>spacedRank(prev)
   ||(spacedRank(r)===spacedRank(prev)&&updatedOf(r)>updatedOf(prev)))spacedByKey.set(key,r);
 }
 const dueSpaced=[...spacedByKey.values()].filter(r=>{
  const p=r?.payload||r;const due=timeOf(p?.dueAt||r?.dueAt);
  return p&&![ "completed","mastered","retired"].includes(String(p.status||r?.status||"").toLowerCase())&&due<=now;
 }).sort((a,b)=>timeOf((a.payload||a).dueAt||a.dueAt)-timeOf((b.payload||b).dueAt||b.dueAt));
 if(dueSpaced.length){
  const first=dueSpaced[0];const p=first.payload||first;
  push({kind:"spaced",title:`Ôn giãn cách: ${dueSpaced.length} câu đến hạn`,
   detail:`Củng cố kiến thức theo lịch 1–3–7–21 ngày · Hạn ${dateLabel(p.dueAt||first.dueAt)}`,
   badge:"Ôn đến hạn",topicId:p.topicId,reviewRecordId:first.id||p.id,
   dueAt:p.dueAt||first.dueAt,actionable:true,overdue:timeOf(p.dueAt||first.dueAt)<now-86400000,
   reminderKey:"spaced:due"},3,timeOf(p.dueAt||first.dueAt));
 }
 const statusOf=(t:any)=>{
  const statuses=aliasIdsOf(t).map(id=>String(progressOf(id)?.status||"").toUpperCase()).filter(Boolean);
  return statuses.includes("COMPLETED")?"COMPLETED":statuses[0]||"NOT_STARTED";};
 const topicTasks=topics.filter(t=>!coveredTopics.has(t.id)&&statusOf(t)!=="COMPLETED")
  .sort((a,b)=>{
   const rank=(t:any)=>t.required&&statusOf(t)==="NEED_REVIEW"?0:t.required&&statusOf(t)==="IN_PROGRESS"?1:t.required?2:statusOf(t)==="NEED_REVIEW"?3:statusOf(t)==="IN_PROGRESS"?4:5;
   return rank(a)-rank(b)||timeOf(a.deadline)-timeOf(b.deadline);
  }).slice(0,6);
 for(const topic of topicTasks){
  const overdue=Boolean(topic.deadline)&&Date.parse(topic.deadline)<now;
  const badge=overdue?"Quá hạn":statusOf(topic)==="NEED_REVIEW"?"Cần ôn lại":statusOf(topic)==="IN_PROGRESS"?"Tiếp tục học":topic.required?"Bắt buộc":"Tự học";
  push({kind:statusOf(topic)==="NEED_REVIEW"?"review":"topic",title:topic.title,
   detail:[topic.required?"Bài bắt buộc":"Bài tự học",topic.estimatedMinutes?`${topic.estimatedMinutes} phút`:"",
    topic.deadline?`Hạn ${dateLabel(topic.deadline)}`:"",
    statusOf(topic)==="IN_PROGRESS"&&typeof progressOf(topic.id)?.progressPercent==="number"?`Tiến độ ${formatViPercent(progressOf(topic.id).progressPercent,1)}`:""].filter(Boolean).join(" · "),
   badge,topicId:topic.id,lessonVersion:String(topic.version||topic.versionLabel||"")||undefined,planId:topic.planId,
   dueAt:topic.deadline,actionable:true,overdue,reminderKey:topicBusinessKey(topic)},
   overdue&&topic.required?0:topic.required?6:10,timeOf(topic.deadline));
 }
 return scored.sort((a,b)=>a.rank-b.rank||a.when-b.when).map(x=>x.task);
}
/** Business key of a task, derived from identity fields so even legacy
 * reminderKeys carrying a deadline/version suffix dedupe to one reminder. */
export const taskBusinessKey=(t:TodayTask):string=>{
 if(t.businessKey)return t.businessKey;
 if(t.kind==="assignment"||t.kind==="remediation")return `assignment:${t.assignmentId||t.topicId||t.reminderKey}`;
 if(t.kind==="exam")return `exam:${t.examId||t.reminderKey}`;
 if(t.kind==="session")return `session:${t.sessionId||t.reminderKey}`;
 if(t.kind==="spaced")return "spaced:due";
 return `topic:${t.topicId||t.reminderKey}`;
};
export function reminderTasks(tasks:TodayTask[],now=Date.now()):TodayTask[]{
 const seen=new Set<string>();
 return (tasks||[]).filter(t=>{
  if(!t||t.kind==="done")return false;
  const key=taskBusinessKey(t);
  // Legacy/duplicate tasks for one kỳ/bài under a second id still remind
  // once: same kind + normalized title + due/start day.
  const titleKey=`${t.kind}:${normalizeBusinessTitle(t.title)}:${dayOf(t.dueAt||t.startsAt)??""}`;
  if(seen.has(key)||(normalizeBusinessTitle(t.title)&&seen.has(titleKey)))return false;
  seen.add(key);seen.add(titleKey);
  const due=timeOf(t.dueAt);const starts=timeOf(t.startsAt);
  const ongoing=Number.isFinite(starts)&&starts<=now&&(!Number.isFinite(due)||due>=now);
  return t.overdue||t.kind==="spaced"||ongoing
   ||(Number.isFinite(due)&&due>=now&&due-now<=2*86400000)
   ||(Number.isFinite(due)&&due<now&&t.actionable)
   ||(Number.isFinite(starts)&&starts-now<=86400000&&starts>=now);
 });
}
/** Denominator = unique in-scope business assignments. Exempt and
 * not-yet-due deferred rows are excluded; duplicates never inflate it. */
export function assignedProgress(assignments:any[],now=Date.now(),scope?:LearnerScope){
 const statusOfRow=(a:any)=>String(a?.participantStatus||a?.status||"").toLowerCase();
 const rows=dedupeAssignments((assignments||[]).filter(a=>assignmentInLearnerScope(a,scope)
  &&!["cancelled","canceled","archived","revoked"].includes(statusOfRow(a))))
  .filter(a=>statusOfRow(a)!=="exempt"
   &&!(statusOfRow(a)==="deferred"&&timeOf(a.deferredUntil)>now));
 const done=rows.filter(a=>["completed","equivalent"].includes(statusOfRow(a))).length;
 return{done,total:rows.length,percent:rows.length?done/rows.length*100:null};
}
export function requiredTopicProgress(topics:any[],progressByTopic:Map<string,any>|Record<string,any>,scope?:LearnerScope){
 const rows=dedupeTopicsById((topics||[]).filter(t=>topicInLearnerScope(t,scope))).filter(t=>t.required);
 const progressOf=(id:string)=>progressByTopic instanceof Map?progressByTopic.get(id):progressByTopic[id];
 const done=rows.filter(t=>aliasIdsOf(t).some(id=>
  String(progressOf(id)?.status||"").toUpperCase()==="COMPLETED")).length;
 return{done,total:rows.length,percent:rows.length?done/rows.length*100:null};
}
export function requiredProgress(input:{assignments:any[];topics:any[];progressByTopic:Map<string,any>|Record<string,any>;learner?:LearnerScope;scope?:LearnerScope;now?:number}):{done:number;total:number;percent:number|null;basis:"assignment"|"topic"}{
 const scope=input.learner||input.scope;
 const requiredAssignments=dedupeAssignments((input.assignments||[])
  .filter(a=>a?.required&&assignmentInLearnerScope(a,scope)
   &&!["cancelled","canceled","archived","revoked"].includes(String(a?.participantStatus||a?.status||"").toLowerCase())));
 // Only exempt/not-yet-due deferred required rows leave an empty
 // assignment denominator; fall back to required topics instead of
 // reporting 0/0 while required bài exist.
 if(requiredAssignments.length){
  const p=assignedProgress(requiredAssignments,input.now??Date.now(),scope);
  if(p.total>0)return{...p,basis:"assignment"};}
 return{...requiredTopicProgress(input.topics,input.progressByTopic,scope),basis:"topic"};
}
export const reflectionDraftKey=(userId:string,topicId:string,assignmentId?:string)=>`cds_reflection_draft:${userId}:${assignmentId||topicId}`;
