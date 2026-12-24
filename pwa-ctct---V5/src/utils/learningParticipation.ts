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
 for(const a of items){if(!a.required||a.status==="exempt")continue;const due=dueDate(a);if(!due||due>now)continue;denominator++;if(a.status==="completed"||a.status==="equivalent")numerator++;}
 return{numerator,denominator,rate:denominator?numerator/denominator*100:null};
}
export function legacyParticipantStatus(row:any):AssignmentStatus{
 if(row.participant_status&&row.participant_status!=="not_started")return row.participant_status;
 if(row.status==="completed"||Number(row.progress_percent)>=100)return"completed";
 if(Number(row.progress_percent)>0||row.status==="in_progress")return"in_progress";
 return"not_started";
}
export function paginate<T>(items:T[],page=1,pageSize=50){const size=Math.min(100,Math.max(1,Math.floor(pageSize)||50));const pages=Math.max(1,Math.ceil(items.length/size));const p=Math.min(pages,Math.max(1,Math.floor(page)||1));return{items:items.slice((p-1)*size,p*size),pagination:{page:p,pageSize:size,total:items.length,totalPages:pages,hasNext:p<pages,hasPrevious:p>1}};}
export function canLearnerProgress(status:string,deferredUntil:string|undefined,now=new Date()){if(["exempt","equivalent","completed"].includes(status))return false;const d=validDate(deferredUntil);if(status==="deferred")return !!d&&d<=now;return true;}
export function applyAssignmentUpdate<T extends Record<string,any>>(current:T,updates:Partial<T>,expectedVersion?:number):T{const version=Number(current.version||1);if(expectedVersion!==undefined&&Number(expectedVersion)!==version)throw Object.assign(new Error("Assignment version conflict"),{status:409,code:"VERSION_CONFLICT"});return{...current,...updates,deferredUntil:(updates as any).deferredUntil??current.deferredUntil,history:(updates as any).history??current.history,version:version+1};}
export async function fetchAllPages<T>(fetchPage:(from:number,to:number)=>Promise<T[]>,pageSize=1000):Promise<T[]>{const out:T[]=[];for(let from=0;;){const rows=await fetchPage(from,from+pageSize-1);if(!rows.length)return out;out.push(...rows);from+=rows.length;}}
export function activeAssignmentExists(items:any[],topicId:string,userId:string){return items.some(a=>a.topicId===topicId&&a.assignedToUserId===userId&&!["exempt","completed","equivalent"].includes(a.participantStatus||""));}
export function canAccessAssignment(actor:any,a:any,managerScopeIds?:Set<string>){return !!actor&&(a.assignedToUserId===actor.id||!!managerScopeIds?.has(a.assignedToUserId));}

export const REVIEW_PASS_SCORE=6;
export interface CompletionAssignmentRef{id?:string;sessionId?:string;requireLinkedEvidence?:boolean;createdAt?:string;assignedAt?:string}
const evidenceTime=(v:any)=>validDate(v?.submittedAt||v?.createdAt||v?.updatedAt||v?.payload?.submittedAt);
export function backendGradedQuiz(a:any){const total=Number(a.totalQuestions??a.total??a.Total),correct=Number(a.correctCount??a.correct??a.Correct),score=Number(a.score??a.Score);return a.gradedByBackend===true&&total>0&&Number.isFinite(correct)&&correct>=0&&correct<=total&&Math.abs(score-Math.round(correct/total*100)/10)<=0.05;}
export function completionEvidence(reflections:any[],quizAttempts:any[],userId:string,topicId:string,assignment?:CompletionAssignmentRef){
 const since=validDate(assignment?.assignedAt||assignment?.createdAt);
 const inPeriod=(v:any)=>{const t=evidenceTime(v);return !since||(!!t&&t>=since);};
 const assignmentMatches=(v:any)=>{const ids=[v.assignmentId,v.sessionId,v.payload?.assignmentId,v.payload?.sessionId].filter(Boolean);const target=assignment?.sessionId||assignment?.id;if(assignment?.requireLinkedEvidence)return !!target&&ids.includes(target);return !ids.length||!target||ids.includes(target);};
 const hasReflection=reflections.some(r=>r.type==="reflection"&&!r.deletedAt&&(r.learnerId===userId||r.payload?.userId===userId)&&r.payload?.topicId===topicId&&String(r.payload?.situationResponse||"").trim()&&String(r.payload?.commitment||"").trim()&&inPeriod(r)&&assignmentMatches(r));
 const hasPassedReview=quizAttempts.some(a=>(a.userId||a.UserID)===userId&&(a.topicId||a.TopicID)===topicId&&String(a.status||a.Status).toLowerCase()==="submitted"&&Number(a.score??a.Score)>=REVIEW_PASS_SCORE&&backendGradedQuiz(a)&&inPeriod(a)&&assignmentMatches(a));
 return{hasReflection,hasPassedReview,complete:hasReflection&&hasPassedReview,passScore:REVIEW_PASS_SCORE,linkedEvidenceRequired:!!assignment?.requireLinkedEvidence,sessionId:assignment?.sessionId||null};
}
