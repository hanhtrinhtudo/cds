export type AssignmentStatus="not_started"|"in_progress"|"completed"|"overdue"|"exempt"|"deferred"|"equivalent";
export interface ParticipationAssignment{required:boolean;deadline?:string;status:AssignmentStatus;deferredUntil?:string}
export function effectiveStatus(a:ParticipationAssignment,now=new Date()):AssignmentStatus{
 if(["completed","exempt","equivalent"].includes(a.status))return a.status;
 const due=a.status==="deferred"&&a.deferredUntil?a.deferredUntil:a.deadline;
 if(due&&new Date(due)<now)return"overdue";
 return a.status;
}
export function participationRate(items:ParticipationAssignment[],now=new Date()){
 let numerator=0,denominator=0;
 for(const a of items){if(!a.required||a.status==="exempt")continue;const due=a.status==="deferred"&&a.deferredUntil?a.deferredUntil:a.deadline;if(!due||new Date(due)>now)continue;denominator++;if(a.status==="completed"||a.status==="equivalent")numerator++;}
 return{numerator,denominator,rate:denominator?numerator/denominator*100:null};
}
