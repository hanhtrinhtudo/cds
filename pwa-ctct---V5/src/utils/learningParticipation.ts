export type AssignmentStatus="not_started"|"in_progress"|"completed"|"overdue"|"exempt"|"deferred"|"equivalent";
export interface ParticipationAssignment{required:boolean;deadline?:string;status:AssignmentStatus;deferredUntil?:string}
export const validDate=(v?:string)=>{if(!v)return null;const d=new Date(v);return Number.isFinite(d.getTime())?d:null};
export function effectiveDeadline(a:ParticipationAssignment){const d=validDate(a.deadline),f=validDate(a.deferredUntil);if(!f)return d;if(!d)return f;return f>d?f:d;}
export const dueDate=effectiveDeadline;
export function effectiveStatus(a:ParticipationAssignment,now=new Date()):AssignmentStatus{
 if(["completed","exempt","equivalent"].includes(a.status))return a.status;
 const due=dueDate(a); if(due&&due<=now)return"overdue"; return a.status;
}
export function participationRate(items:ParticipationAssignment[],now=new Date()){
 let numerator=0,denominator=0;
 const seen=new Set<string>();for(const a of items as any[]){const k=String(a.id||"");if(k){if(seen.has(k))continue;seen.add(k);}if(!a.required||a.status==="exempt")continue;const due=dueDate(a);if(!due||due>now)continue;denominator++;if(a.status==="completed"||a.status==="equivalent")numerator++;}
 return{numerator,denominator,rate:denominator?numerator/denominator*100:null};
}
export function legacyParticipantStatus(row:any):AssignmentStatus{
 if(row.participant_status&&row.participant_status!=="not_started")return row.participant_status;
 if(row.status==="completed")return"completed";
 if(Number(row.progress_percent)>0||row.status==="in_progress")return"in_progress";
 return"not_started";
}
export function paginate<T>(items:T[],page=1,pageSize=50){const list=Array.isArray(items)?items:[];const size=Math.min(100,Math.max(1,Math.floor(pageSize)||50));const pages=Math.max(1,Math.ceil(list.length/size));const p=Math.min(pages,Math.max(1,Math.floor(page)||1));return{items:list.slice((p-1)*size,p*size),pagination:{page:p,pageSize:size,total:list.length,totalPages:pages,hasNext:p<pages,hasPrevious:p>1}};}
export function canLearnerProgress(status:string,deferredUntil:string|undefined,now=new Date()){if(["exempt","equivalent","completed"].includes(status))return false;const d=validDate(deferredUntil);if(status==="deferred")return !!d&&d<=now;return true;}
export function applyAssignmentUpdate<T extends Record<string,any>>(current:T,updates:Partial<T>,expectedVersion?:number):T{const version=Number(current.version||1);if(expectedVersion!==undefined&&Number(expectedVersion)!==version)throw Object.assign(new Error("Assignment version conflict"),{status:409,code:"VERSION_CONFLICT"});return{...current,...updates,deferredUntil:(updates as any).deferredUntil??current.deferredUntil,history:(updates as any).history??current.history,version:version+1};}
export interface PageDiagnostic{page:number;from:number;rows:number;totalSoFar:number;durationMs:number}
// Advances by rows actually returned, so a backend cap below the requested
// size (e.g. 17) still walks the whole set. A backend that ignores the
// range and repeats the previous page would loop forever duplicating rows:
// fail fast instead, but only when every row carries a stable id (id-less
// rows may legitimately repeat content across pages). Diagnostics carry
// counts/timing only, never row data.
export async function fetchAllPages<T>(fetchPage:(from:number,to:number)=>Promise<T[]>,pageSize=1000,onPage?:(d:PageDiagnostic)=>void):Promise<T[]>{const size=Math.min(1000,Math.max(1,Math.floor(pageSize)||1000));const out:T[]=[];let previousFingerprint="";for(let from=0,pages=0;;pages++){if(pages>100000)throw new Error("Pagination did not terminate");const started=typeof performance!=="undefined"?performance.now():Date.now();const rows=await fetchPage(from,from+size-1);if(!Array.isArray(rows))throw new Error("Invalid page");if(onPage)onPage({page:pages+1,from,rows:rows.length,totalSoFar:out.length+rows.length,durationMs:Math.max(0,(typeof performance!=="undefined"?performance.now():Date.now())-started)});if(!rows.length)return out;let fingerprint="";try{if(rows.every((r:any)=>r&&typeof r==="object"&&(r.id||r.eventId)))fingerprint=JSON.stringify(rows);}catch{fingerprint="";}if(fingerprint&&fingerprint===previousFingerprint)throw new Error("Pagination did not advance: backend repeated the previous page");previousFingerprint=fingerprint;out.push(...rows);from+=rows.length;}}
export function activeAssignmentExists(items:any[],topicId:string,userId:string){return items.some(a=>a.topicId===topicId&&a.assignedToUserId===userId&&!["exempt","completed","equivalent"].includes(a.participantStatus||""));}
export function canAccessAssignment(actor:any,a:any,managerScopeIds?:Set<string>){return !!actor&&(a.assignedToUserId===actor.id||!!managerScopeIds?.has(a.assignedToUserId));}

export const REVIEW_PASS_SCORE=6;
export interface CompletionAssignmentRef{id?:string;assignmentId?:string;sessionId?:string;requireLinkedEvidence?:boolean;createdAt?:string;assignedAt?:string;reflectionRequired?:boolean;reflectionReviewRequired?:boolean;quizRequired?:boolean}
const evidenceTime=(v:any)=>validDate(v?.payload?.submittedAt||v?.submittedAt||v?.submitted_at||v?.updatedAt||v?.updated_at||v?.createdAt||v?.created_at);
export function backendGradedQuiz(a:any){const total=Number(a.totalQuestions??a.total_questions??a.total??a.Total),correct=Number(a.correctCount??a.correct_count??a.correct??a.Correct),score=Number(a.score??a.Score);return (a.gradedByBackend===true||a.graded_by_backend===true)&&total>0&&Number.isFinite(correct)&&correct>=0&&correct<=total&&Math.abs(score-Math.round(correct/total*100)/10)<=0.05;}
export function completionEvidence(reflections:any[],quizAttempts:any[],userId:string,topicId:string,assignment?:CompletionAssignmentRef){
 const since=validDate(assignment?.assignedAt||assignment?.createdAt);
 const inPeriod=(v:any)=>{const t=evidenceTime(v);return !since||(!!t&&t>=since);};
 const assignmentMatches=(v:any)=>{const ids=[v.assignmentId,v.assignment_id,v.sessionId,v.session_id,v.payload?.assignmentId,v.payload?.sessionId].filter(Boolean);const targets=[assignment?.sessionId,assignment?.id,assignment?.assignmentId].filter(Boolean);if(assignment?.requireLinkedEvidence)return targets.some(t=>ids.includes(t));return !ids.length||!targets.length||targets.some(t=>ids.includes(t));};
 const reflectionRequired=assignment?.reflectionRequired!==false;const reviewRequired=reflectionRequired&&assignment?.reflectionReviewRequired!==false;const matchingReflections=reflections.filter(r=>r.type==="reflection"&&!r.deletedAt&&(r.learnerId===userId||r.payload?.userId===userId)&&r.payload?.topicId===topicId&&String(r.payload?.situationResponse||"").trim()&&String(r.payload?.commitment||"").trim()&&inPeriod(r)&&assignmentMatches(r));const hasReflection=!reflectionRequired||matchingReflections.length>0;const targets=[assignment?.sessionId,assignment?.id,assignment?.assignmentId].filter(Boolean);const exactReflections=targets.length?matchingReflections.filter(r=>[r.assignmentId,r.assignment_id,r.sessionId,r.session_id,r.payload?.assignmentId,r.payload?.sessionId].some(v=>targets.includes(v))):[];const currentPool=exactReflections.length?exactReflections:matchingReflections;const reflectionTime=(r:any)=>{let hist:any[]=[];try{hist=typeof r.payload?.history==="string"?JSON.parse(r.payload.history):(r.payload?.history||[])}catch{}const times=[r.updatedAt,r.updated_at,r.payload?.reviewedAt,hist[hist.length-1]?.at,r.payload?.submittedAt,r.createdAt].map(v=>validDate(v)?.getTime()||0);return Math.max(...times)};const statusRank=(r:any)=>r.status==="returned"?3:r.status==="submitted"?2:r.status==="reviewed"?1:0;const currentReflection=[...currentPool].sort((a,b)=>reflectionTime(b)-reflectionTime(a)||Number(b.version||b.payload?.version||0)-Number(a.version||a.payload?.version||0)||statusRank(b)-statusRank(a))[0];const reflectionStatus=currentReflection?(["reviewed","returned"].includes(currentReflection.status)?currentReflection.status:"submitted"):"none";const reflectionApproved=!reviewRequired||reflectionStatus==="reviewed";
 const hasPassedReview=quizAttempts.some(a=>(a.userId||a.user_id||a.UserID)===userId&&(a.topicId||a.topic_id||a.TopicID)===topicId&&(!(a.assessmentType||a.assessment_type)||["review","practice","learningQuiz"].includes(a.assessmentType||a.assessment_type))&&String(a.status||a.Status).toLowerCase()==="submitted"&&Number(a.score??a.Score)>=REVIEW_PASS_SCORE&&backendGradedQuiz(a)&&inPeriod(a)&&assignmentMatches(a));
 return{hasReflection,reflectionStatus,reflectionApproved,reflectionRequired,reflectionReviewRequired:reviewRequired,hasPassedReview,complete:hasReflection&&reflectionApproved&&(assignment?.quizRequired===false||hasPassedReview),passScore:REVIEW_PASS_SCORE,linkedEvidenceRequired:!!assignment?.requireLinkedEvidence,sessionId:assignment?.sessionId||null};
}
