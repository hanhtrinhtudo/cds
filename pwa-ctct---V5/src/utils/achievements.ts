export const ACHIEVEMENT_TYPES=["learning_task","knowledge","progress","exemplary"] as const;
export type AchievementType=typeof ACHIEVEMENT_TYPES[number];
export const ACHIEVEMENT_LABELS:Record<AchievementType,string>={learning_task:"Hoàn thành tốt nhiệm vụ học tập",knowledge:"Kết quả kiểm tra nhận thức tốt",progress:"Có tiến bộ trong học tập",exemplary:"Thành tích tiêu biểu được xác nhận"};
const done=(a:any)=>["completed","equivalent"].includes(a.participantStatus||a.businessStatus||a.status);
const official=(a:any)=>(a.assessmentType||"official")==="official"&&["submitted","graded","reviewed"].includes(a.status)&&a.gradedByBackend!==false;
export function achievementSummary(user:any,assignments:any[],attempts:any[],now=new Date().toISOString()){
 const mineA=assignments.filter(a=>a.assignedToUserId===user.id),mineT=attempts.filter(a=>a.userId===user.id&&official(a)).sort((a,b)=>String(a.submittedAt||a.createdAt).localeCompare(String(b.submittedAt||b.createdAt)));
 const completed=mineA.filter(a=>a.required!==false&&done(a)),remedial=mineA.filter(a=>a.remediation&&done(a));
 const best=mineT.reduce((m,a)=>Math.max(m,Number(a.score||0)),0),latest=mineT[mineT.length-1],first=mineT[0];
 const delta=mineT.length>1?Math.round((Number(latest.score)-Number(first.score))*10)/10:0;
 const evidence:any={learning_task:completed.map(a=>a.id),knowledge:mineT.filter(a=>Number(a.score)>=8).map(a=>a.id),progress:delta>=1?[first.id,latest.id]:remedial.map(a=>a.id),exemplary:[]};
 const categories=[evidence.learning_task.length>0,evidence.knowledge.length>0,evidence.progress.length>0].filter(Boolean).length;
 if(categories>=2)evidence.exemplary=[...new Set([...evidence.learning_task,...evidence.knowledge,...evidence.progress])];
 const types=ACHIEVEMENT_TYPES.filter(t=>evidence[t].length);
 return {learnerId:user.id,learnerName:user.fullName,unit:user.organizationName||user.unitId,villageId:user.villageId,militiaCategory:user.militiaCategory,evaluatedAt:now,
  metrics:{requiredCompleted:completed.length,requiredTotal:mineA.filter(a=>a.required!==false).length,officialAttempts:mineT.length,bestOfficialScore:mineT.length?best:null,latestOfficialScore:latest?Number(latest.score):null,progressDelta:delta,remedialCompleted:remedial.length},
  eligibleTypes:types,evidence,
  basis:types.map(t=>({type:t,label:ACHIEVEMENT_LABELS[t],sourceRefs:evidence[t],source:"backend_assignments_official_assessments_remediation",evaluatedAt:now}))};
}
export function achievementStats(records:any[],filters:any={}){
 const rows=records.filter(r=>r.type==="recognition"&&r.payload?.phase05);
 const filtered=rows.filter(r=>(!filters.from||r.createdAt>=filters.from)&&(!filters.to||r.createdAt<=filters.to)&&(!filters.unit||r.unit===filters.unit)&&(!filters.militiaCategory||r.militiaCategory===filters.militiaCategory)&&(!filters.villageId||r.villageId===filters.villageId));
 const unique=[...new Map(filtered.map(r=>[r.id,r])).values()];
 const by=(fn:(r:any)=>string)=>Object.fromEntries([...new Set(unique.map(fn))].map(k=>[k,unique.filter(r=>fn(r)===k).length]));
 return {total:unique.length,byStatus:by(r=>r.status),byType:by(r=>String(r.payload.achievementType||"unknown")),byUnit:by(r=>r.unit||"unknown"),byCategory:by(r=>r.militiaCategory||"unknown"),items:unique};
}
