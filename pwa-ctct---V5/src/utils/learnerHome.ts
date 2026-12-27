// WP-04 learner home logic. Pure helpers; backend records remain SSOT.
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
export const isAssignmentDone=(a:any)=>DONE_STATUSES.includes(String(a?.participantStatus||a?.status||""));
export interface TodayTask{
 kind:"assignment"|"remediation"|"exam"|"topic"|"review"|"session"|"spaced"|"done";
 title:string;detail:string;badge:string;topicId?:string;assignmentId?:string;examId?:string;
 lessonVersion?:string;planId?:string;sessionId?:string;reviewRecordId?:string;sourceAttemptId?:string;
 dueAt?:string;startsAt?:string;actionable:boolean;overdue:boolean;reminderKey:string;
}
const dateLabel=(v?:string)=>{const d=v?new Date(v):null;return d&&Number.isFinite(d.getTime())?d.toLocaleString("vi-VN",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}):"";};
const timeOf=(v:any)=>{const t=Date.parse(String(v||""));return Number.isFinite(t)?t:Number.POSITIVE_INFINITY;};
const deadlineTime=(a:any)=>timeOf(a?.effectiveDeadline||a?.deadline||a?.deferredUntil);
export function rankTodayTasks(input:{
 assignments:any[];topics:any[];progressByTopic:Map<string,any>|Record<string,any>;
 exams?:any[];submittedExamIds?:Set<string>;sessions?:any[];spacedReviews?:any[];now?:number;
}):TodayTask[]{
 const now=input.now??Date.now();
 const progressOf=(topicId:string)=>input.progressByTopic instanceof Map?input.progressByTopic.get(topicId):input.progressByTopic[topicId];
 const topicById=new Map((input.topics||[]).map(t=>[t.id,t]));
 const scored:Array<{task:TodayTask;rank:number;when:number}>=[];const coveredTopics=new Set<string>();const seen=new Set<string>();
 const push=(task:TodayTask,rank:number,when=Number.POSITIVE_INFINITY)=>{if(seen.has(task.reminderKey))return;seen.add(task.reminderKey);scored.push({task,rank,when});};
 const open=(input.assignments||[]).filter(a=>{
  if(!a||isAssignmentDone(a))return false;
  if(String(a.participantStatus||"")==="deferred"&&timeOf(a.deferredUntil)>now)return false;
  return true;
 });
 for(const a of open){
  const topic=topicById.get(a.topicId);if(a.topicId)coveredTopics.add(a.topicId);
  const due=deadlineTime(a);const overdue=due<now||a.participantStatus==="overdue";
  const dueToday=Number.isFinite(due)&&due>=now&&due-now<=86400000;
  const rank=overdue&&a.required?0:overdue&&a.remediation?1:overdue?2:dueToday&&(a.required||a.remediation)?3:a.remediation?5:a.required?6:9;
  push({kind:a.remediation?"remediation":"assignment",title:a.topicTitle||topic?.title||"Bài học được giao",
   detail:[a.remediation?"Ôn tập củng cố":a.required?"Nhiệm vụ bắt buộc được giao":"Nhiệm vụ được giao",
    Number.isFinite(due)?`Hạn ${dateLabel(new Date(due).toISOString())}`:"",
    a.participantStatus==="in_progress"?"Đang thực hiện":"Chưa bắt đầu"].filter(Boolean).join(" · "),
   badge:overdue?"Quá hạn":a.remediation?"Củng cố":a.required?"Bắt buộc":"Được giao",
   topicId:a.topicId,assignmentId:a.id,lessonVersion:String(a.lessonVersion||a.topicVersion||topic?.version||topic?.versionLabel||"")||undefined,
   planId:a.planId||topic?.planId,sourceAttemptId:a.sourceAttemptId||a.sourceResultId,
   dueAt:Number.isFinite(due)?new Date(due).toISOString():undefined,actionable:true,overdue,
   reminderKey:`assignment:${a.id}:${Number.isFinite(due)?due:""}`},rank,due);
 }
 for(const exam of input.exams||[]){
  if(exam.bankMode==="mock"||exam.mode==="mock")continue;
  if(input.submittedExamIds?.has(exam.id)||(exam.bankId&&input.submittedExamIds?.has(exam.bankId)))continue;
  const starts=timeOf(exam.startDate||exam.startsAt||exam.openAt);const ends=timeOf(exam.endDate||exam.endsAt||exam.closeAt);
  const status=String(exam.status||"").toLowerCase();
  const upcoming=(Number.isFinite(starts)&&starts>now)||["scheduled","upcoming","published"].includes(status)&&Number.isFinite(starts)&&starts>now;
  const active=!upcoming&&(["active","open"].includes(status)||(starts<=now&&ends>now));
  if(!active&&!upcoming)continue;
  if(Number.isFinite(ends)&&ends<now)continue;
  push({kind:"exam",title:exam.title,
   detail:active?`Kiểm tra chính thức đang diễn ra · ${exam.durationMinutes||""} phút${Number.isFinite(ends)?` · Hạn ${dateLabel(new Date(ends).toISOString())}`:""}`
    :`Kiểm tra chính thức · Mở lúc ${dateLabel(new Date(starts).toISOString())} · ${exam.durationMinutes||""} phút`,
   badge:active?"Kiểm tra":"Sắp mở",examId:exam.id,topicId:exam.topicId,
   startsAt:Number.isFinite(starts)?new Date(starts).toISOString():undefined,
   dueAt:Number.isFinite(ends)?new Date(ends).toISOString():undefined,
   actionable:active,overdue:false,reminderKey:`exam:${exam.id}:${active?"active":starts}`},active?4:8,active?ends:starts);
 }
 for(const s of input.sessions||[]){
  const status=String(s.status||"").toLowerCase();
  if(["cancelled","canceled","draft","completed"].includes(status))continue;
  const starts=timeOf(s.startsAt||s.startAt||s.scheduledAt);const ends=timeOf(s.endsAt||s.endAt);
  if(Number.isFinite(ends)&&ends<now)continue;
  if(Number.isFinite(starts)&&starts-now>7*86400000)continue;
  const ongoing=Number.isFinite(starts)&&starts<=now&&(!Number.isFinite(ends)||ends>=now);
  push({kind:"session",title:s.title||"Buổi học tập trung",
   detail:[ongoing?"Đang diễn ra":"Buổi học tập trung",Number.isFinite(starts)?dateLabel(new Date(starts).toISOString()):"",s.place||s.location||""].filter(Boolean).join(" · "),
   badge:ongoing?"Đang học":"Lịch học",sessionId:s.id,topicId:s.topicId,
   lessonVersion:String(s.lessonVersion||"")||undefined,
   startsAt:Number.isFinite(starts)?new Date(starts).toISOString():undefined,
   dueAt:Number.isFinite(ends)?new Date(ends).toISOString():undefined,
   actionable:true,overdue:false,reminderKey:`session:${s.id}:${starts}`},ongoing?4:7,starts);
 }
 const dueSpaced=(input.spacedReviews||[]).filter(r=>{
  const p=r?.payload||r;const due=timeOf(p?.dueAt||r?.dueAt);
  return p&&!["completed","mastered","retired"].includes(String(p.status||r?.status||"").toLowerCase())&&due<=now;
 }).sort((a,b)=>timeOf((a.payload||a).dueAt)-timeOf((b.payload||b).dueAt));
 if(dueSpaced.length){
  const first=dueSpaced[0];const p=first.payload||first;
  push({kind:"spaced",title:`Ôn giãn cách: ${dueSpaced.length} câu đến hạn`,
   detail:`Củng cố kiến thức theo lịch 1–3–7–21 ngày · Hạn ${dateLabel(p.dueAt)}`,
   badge:"Ôn đến hạn",topicId:p.topicId,reviewRecordId:first.id||p.id,
   dueAt:p.dueAt,actionable:true,overdue:timeOf(p.dueAt)<now-86400000,
   reminderKey:`spaced:${dueSpaced.map(r=>r.id||(r.payload||r).id).join(",")}:${p.dueAt}`},3,timeOf(p.dueAt));
 }
 const statusOf=(t:any)=>String(progressOf(t.id)?.status||"NOT_STARTED").toUpperCase();
 const topicTasks=(input.topics||[]).filter(t=>!coveredTopics.has(t.id)&&statusOf(t)!=="COMPLETED")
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
    statusOf(topic)==="IN_PROGRESS"&&typeof progressOf(topic.id)?.progressPercent==="number"?`Tiến độ ${progressOf(topic.id).progressPercent}%`:""].filter(Boolean).join(" · "),
   badge,topicId:topic.id,lessonVersion:String(topic.version||topic.versionLabel||"")||undefined,planId:topic.planId,
   dueAt:topic.deadline,actionable:true,overdue,reminderKey:`topic:${topic.id}:${topic.version||topic.versionLabel||""}`},
   overdue&&topic.required?0:topic.required?6:10,timeOf(topic.deadline));
 }
 return scored.sort((a,b)=>a.rank-b.rank||a.when-b.when).map(x=>x.task);
}
export function reminderTasks(tasks:TodayTask[],now=Date.now()):TodayTask[]{
 const seen=new Set<string>();
 return (tasks||[]).filter(t=>{
  if(seen.has(t.reminderKey))return false;seen.add(t.reminderKey);
  const due=timeOf(t.dueAt);const starts=timeOf(t.startsAt);
  return t.overdue||t.kind==="spaced"||(Number.isFinite(due)&&due-now<=2*86400000)||(Number.isFinite(starts)&&starts-now<=86400000&&starts>=now);
 });
}
export function assignedProgress(assignments:any[],now=Date.now()){
 const rows=(assignments||[]).filter(a=>a&&a.participantStatus!=="exempt"&&!(a.participantStatus==="deferred"&&timeOf(a.deferredUntil)>now));
 const done=rows.filter(a=>["completed","equivalent"].includes(String(a.participantStatus||""))).length;
 return{done,total:rows.length,percent:rows.length?done/rows.length*100:null};
}
export function requiredTopicProgress(topics:any[],progressByTopic:Map<string,any>|Record<string,any>){
 const rows=(topics||[]).filter(t=>t.required);
 const progressOf=(id:string)=>progressByTopic instanceof Map?progressByTopic.get(id):progressByTopic[id];
 const done=rows.filter(t=>String(progressOf(t.id)?.status||"").toUpperCase()==="COMPLETED").length;
 return{done,total:rows.length,percent:rows.length?done/rows.length*100:null};
}
export function requiredProgress(input:{assignments:any[];topics:any[];progressByTopic:Map<string,any>|Record<string,any>}):{done:number;total:number;percent:number|null;basis:"assignment"|"topic"}{
 const requiredAssignments=(input.assignments||[]).filter(a=>a?.required);
 if(requiredAssignments.length){const p=assignedProgress(requiredAssignments);return{...p,basis:"assignment"};}
 return{...requiredTopicProgress(input.topics,input.progressByTopic),basis:"topic"};
}
export const reflectionDraftKey=(userId:string,topicId:string,assignmentId?:string)=>`cds_reflection_draft:${userId}:${assignmentId||topicId}`;
