export type RemediationQuestion={id:string;topicId?:string;subjectId?:string;subject?:string;topic?:string;topicTitle?:string;questionText?:string;options?:string[];correctAnswers:number[];explanation?:string};
const fold=(v:any)=>String(v||"").trim().toLocaleLowerCase("vi");
export function remediationSubject(q:any,topics:any[]=[]){const raw=String(q?.topicId||q?.subjectId||"").trim();const label=String(q?.subject||q?.topic||q?.topicTitle||q?.chuDe||"").trim();const byId=topics.find(t=>String(t.id)===raw);if(byId)return{topicId:String(byId.id),topicTitle:byId.title,mapped:true};const byTitle=topics.find(t=>fold(t.title)===fold(label||raw));if(byTitle)return{topicId:String(byTitle.id),topicTitle:byTitle.title,mapped:true};if(raw&&!label)return{topicId:raw,topicTitle:undefined,mapped:true};return{topicId:"",topicTitle:label||undefined,mapped:false};}
const sameSet=(a:any,b:any)=>Array.isArray(a)&&Array.isArray(b)&&b.length>0&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.length===b.length&&a.every((v:any)=>b.includes(v));
export function analyzeRemediation(answers:Record<string,number[]>={},questions:RemediationQuestion[]=[],topics:any[]=[]){
 const seen=new Set<string>();const unique=(questions||[]).filter(q=>q&&q.id&&!seen.has(q.id)&&seen.add(q.id));
 const detail=unique.map(q=>{const selected=answers[q.id]||[];const subject=remediationSubject(q,topics);return{questionId:q.id,topicId:subject.topicId,subject:subject.topicTitle,subjectMapped:subject.mapped,questionText:q.questionText,options:q.options,selectedAnswers:selected,correctAnswers:q.correctAnswers,explanation:q.explanation,isCorrect:sameSet(selected,q.correctAnswers)};});
 const byTopic=new Map<string,any>();for(const d of detail){const key=d.topicId||`unmapped:${fold(d.subject)||"unknown"}`;const x=byTopic.get(key)||{topicId:d.topicId,total:0,wrong:0,correct:0,topicTitle:d.subject,subjectMapped:d.subjectMapped};x.total++;d.isCorrect?x.correct++:x.wrong++;byTopic.set(key,x);}
 const weakTopics=[...byTopic.values()].filter(x=>x.wrong>0).map(x=>({...x,accuracy:Math.round(x.correct/x.total*1000)/10,numerator:x.correct,denominator:x.total})).sort((a,b)=>a.accuracy-b.accuracy||b.wrong-a.wrong);
 const recommendations=weakTopics.filter(x=>x.subjectMapped&&x.topicId).map(x=>({topicId:x.topicId,topicTitle:x.topicTitle,materialTopicId:x.topicId,questionIds:detail.filter(d=>d.topicId===x.topicId&&!d.isCorrect).map(d=>d.questionId),reason:`Cần củng cố ${x.wrong}/${x.total} câu chưa đúng.`}));
 return{wrongAnswers:detail.filter(d=>!d.isCorrect),detail,weakTopics,recommendations,unmappedWrongCount:detail.filter(d=>!d.isCorrect&&!d.subjectMapped).length};
}
export function compareRemediation(before:any,after:any){const bs=Number(before?.score),as=Number(after?.score);const distinct=Boolean(before?.id&&after?.id&&before.id!==after.id);const valid=distinct&&Number.isFinite(bs)&&Number.isFinite(as);return{before:before?{attemptId:before.id,score:before.score,classification:before.classification,submittedAt:before.submittedAt}:null,after:after?{attemptId:after.id,score:after.score,classification:after.classification,submittedAt:after.submittedAt}:null,delta:valid?Math.round((as-bs)*10)/10:null,historyPreserved:distinct};}
export function validExamAnswers(answers:any,questions:RemediationQuestion[]){if(!answers||typeof answers!=="object"||Array.isArray(answers))return false;const ids=new Set(questions.map(q=>q.id));return Object.entries(answers).every(([id,v]:any)=>ids.has(id)&&Array.isArray(v)&&new Set(v).size===v.length&&v.every((x:any)=>Number.isInteger(x)&&x>=0&&x<(questions.find(q=>q.id===id)?.options?.length||0)));}

// WP-03 REM-01..04 — remediation closed loop (pure, shared by Express/tests;
// Apps Script TEST mirrors the same rules).
const truthyRem=(v:any)=>v===true||String(v).toLowerCase()==="true";
export const isRemediationAssignment=(a:any)=>!!a&&(truthyRem(a.remediation)||!!a.sourceAttemptId);
// REM-01: one remediation per (learner, topic, source attempt) in ANY status —
// a retry after completion returns the same record, never a second assignment.
export function findRemediationAssignment(assignments:any[]=[],userId:string,topicId:string,sourceAttemptId:string){
 return (assignments||[]).find(a=>a&&a.assignedToUserId===userId&&a.topicId===topicId&&String(a.sourceAttemptId||"")===String(sourceAttemptId)&&isRemediationAssignment(a))||null;
}
// REM-02: completion only at 100% with complete WP-01 evidence on a
// source-linked remediation; already-completed is an idempotent no-op.
export function remediationCompletionState(assignment:any,percent:number,evidence:any){
 if(!isRemediationAssignment(assignment)||!assignment.sourceAttemptId)return{done:false,idempotent:false,participantStatus:assignment?.participantStatus||"not_started",code:"REMEDIATION_NOT_LINKED"};
 if(assignment.participantStatus==="completed")return{done:true,idempotent:true,participantStatus:"completed",code:null};
 const done=Number(percent)>=100&&evidence?.complete===true;
 return{done,idempotent:false,participantStatus:done?"completed":"in_progress",code:done?null:"COMPLETION_EVIDENCE_MISSING"};
}
const gradedRem=(a:any)=>["submitted","graded","reviewed"].includes(a?.status);
// REM-03: retest is a separate attempt linked to the completed remediation;
// one graded retest per remediation, in-progress resumes, baseline = source.
export function validateRetestStart(input:{assignment:any;userId:string;examTopicIds:string[];attempts:any[]}){
 const a=input.assignment;
 if(!a||a.assignedToUserId!==input.userId||!isRemediationAssignment(a)||!a.sourceAttemptId)return{ok:false,code:"REMEDIATION_NOT_LINKED"};
 if(a.participantStatus!=="completed")return{ok:false,code:"REMEDIATION_NOT_COMPLETED"};
 if(!(input.examTopicIds||[]).includes(a.topicId))return{ok:false,code:"RETEST_TOPIC_MISMATCH"};
 const mine=(input.attempts||[]).filter(x=>x.remediationAssignmentId===a.id);
 const graded=mine.find(gradedRem);
 if(graded)return{ok:false,code:"RETEST_ALREADY_DONE",existingRetest:graded,baselineAttemptId:a.sourceAttemptId};
 const inProgress=mine.find(x=>x.status==="in_progress");
 return{ok:true,code:null,baselineAttemptId:a.sourceAttemptId,resumeAttempt:inProgress||null};
}
// REM-04: before = source attempt, after = latest graded retest linked to this
// remediation with matching baseline; unrelated/same-id attempts never count.
export function selectRemediationComparison(assignment:any,before:any,attempts:any[]=[]){
 const after=(attempts||[]).filter(x=>x&&x.remediationAssignmentId===assignment?.id&&gradedRem(x)&&x.id!==before?.id&&(!x.baselineAttemptId||x.baselineAttemptId===assignment?.sourceAttemptId))
  .sort((x,y)=>String(y.submittedAt||"").localeCompare(String(x.submittedAt||"")))[0]||null;
 return compareRemediation(before,after);
}
