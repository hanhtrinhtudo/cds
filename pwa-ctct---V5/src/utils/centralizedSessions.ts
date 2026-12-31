export const SESSION_TRANSITIONS:Record<string,string[]>={draft:["approved","cancelled"],approved:["published","cancelled"],published:["completed","cancelled"],completed:[],cancelled:[]};
export const SESSION_SCOPES=["all","village","category","village_category","users"];
export const validSessionInput=(b:any)=>{const scope=String(b?.scope||"all");return !!String(b?.title||"").trim()&&!!String(b?.topicId||"").trim()&&!!String(b?.place||"").trim()&&!!String(b?.instructorName||"").trim()&&Number.isFinite(Date.parse(b?.startsAt))&&Number.isFinite(Date.parse(b?.endsAt))&&Date.parse(b.endsAt)>Date.parse(b.startsAt)&&SESSION_SCOPES.includes(scope)&&(!["village","village_category"].includes(scope)||!!String(b?.villageId||"").trim())&&(!["category","village_category"].includes(scope)||!!String(b?.militiaCategory||"").trim())&&(scope!=="users"||(Array.isArray(b?.participantUserIds)&&b.participantUserIds.filter(Boolean).length>0))&&(b?.capacity===undefined||(Number.isInteger(Number(b.capacity))&&Number(b.capacity)>0));};
export const isHistoricalCentralizedSession=(s:any,now=new Date())=>{
  if(["completed","cancelled"].includes(String(s?.status||"")))return true;
  const endsAt=Date.parse(s?.endsAt||"");
  return Number.isFinite(endsAt)&&endsAt<=now.getTime();
};
export const isCurrentInteractiveSession=(s:any,now=new Date())=>s?.status==="published"&&!isHistoricalCentralizedSession(s,now);
export const centralizedSessionHistoryLabel=(s:any,now=new Date())=>{
  if(s?.status==="completed")return "Lịch sử — đã kết thúc, chỉ xem";
  if(s?.status==="cancelled")return "Lịch sử — đã hủy, chỉ xem";
  return isHistoricalCentralizedSession(s,now)?"Lịch sử — đã qua thời gian buổi học, chỉ xem":"";
};
export const canTransitionSession=(s:any,next:string,now=new Date())=>{if(!(SESSION_TRANSITIONS[s?.status]||[]).includes(next))return false;if(next==="completed"&&Number.isFinite(Date.parse(s?.startsAt))&&now.getTime()<Date.parse(s.startsAt))return false;return true;};
export const sessionInScope=(s:any,u:any)=>s.scope==="all"||(s.scope==="village"&&s.villageId===u.villageId)||(s.scope==="category"&&s.militiaCategory===u.militiaCategory)||(s.scope==="village_category"&&s.villageId===u.villageId&&s.militiaCategory===u.militiaCategory)||(s.scope==="users"&&(s.participantUserIds||[]).includes(u.id));
// Actual-attendance statistics standard (WP-03 B2): only sessions that were
// actually held/open (published/completed; legacy rows without a status)
// count. Personnel of cancelled (or not-yet-held draft/approved) sessions are
// excluded from every attendance/completion/makeup figure; the sessions
// themselves still appear in totals/byStatus/cancelledSessions for history.
// attendanceDenominator = unique roster of actual sessions minus excused
// (excused is reported separately, never penalised); unchecked (pending)
// roster members stay in the denominator so not checking absentees cannot
// inflate the rate. Makeup: required = unique absent+excused of actual
// sessions, completed = those completed via the linked makeup (original
// absent/excused attendance preserved), rate = completed/required.
export const isActualSession=(s:any)=>!["cancelled","draft","approved"].includes(String(s?.status||""));
export const sessionReport=(sessions:any[],participants:any[],f:any={})=>{
  const ss=(sessions||[]).filter(s=>(!f.from||s.startsAt>=f.from)&&(!f.to||s.startsAt<=f.to));
  const actual=ss.filter(isActualSession);
  const ids=new Set(actual.map(s=>s.id));
  const scoped=(participants||[]).filter(p=>ids.has(p.sessionId)&&(!f.unit||p.unit===f.unit)&&(!f.villageId||p.villageId===f.villageId)&&(!f.militiaCategory||p.militiaCategory===f.militiaCategory));
  const ps=uniqueParticipants(scoped);
  const count=(k:string)=>ps.reduce((m:any,p:any)=>{const v=p[k]||"unknown";m[v]=(m[v]||0)+1;return m;},{});
  const bySession=ss.map(s=>({sessionId:s.id,status:s.status||"unknown",excludedFromStats:!isActualSession(s),...attendanceStats(scoped.filter(p=>p.sessionId===s.id))}));
  return{sessions:ss.length,actualSessions:actual.length,cancelledSessions:ss.filter(s=>s.status==="cancelled").length,...attendanceStats(ps),bySession,byUnit:count("unit"),byVillage:count("villageId"),byCategory:count("militiaCategory"),items:ps};
};

// WP-03 ATT: attendance is roster-only, idempotent, and never completion by
// itself; completion requires WP-01 evidence (approved reflection + passed
// review quiz) verified by the backend caller.
export const ATTENDANCE_STATUSES=["present","absent","excused"];
const attErr=(code:string,msg:string,status=409)=>Object.assign(new Error(msg),{code,status});
export const uniqueParticipants=(participants:any[]=[]):any[]=>{const by=new Map<string,any>();for(const p of participants||[]){const k=`${p?.sessionId||""}:${p?.userId||p?.id||""}`;if(!p?.userId&&!p?.id){by.set(`${k}:${by.size}`,p);continue;}const prev=by.get(k);const rank=(x:any)=>[Number(x?.version||0),(["present","absent","excused"].includes(x?.attendanceStatus)?2:0)+(x?.completionStatus==="completed"?1:0),Date.parse(x?.updatedAt||"")||0,(x?.history||[]).length];const a=rank(p),b=prev?rank(prev):null;if(!prev||a.some((v,i)=>v>b[i]&&a.slice(0,i).every((w,j)=>w===b[j]))||a.every((v,i)=>v===b[i]))by.set(k,p);}return [...by.values()];};
export const makeupStats=(participants:any[]=[] )=>{
  const ps=uniqueParticipants(participants);
  const requiredPs=ps.filter(p=>["absent","excused"].includes(p.attendanceStatus));
  // Completed only via the linked makeup assignment; the original
  // absent/excused attendance is preserved, so each person counts once in
  // required and at most once in completed (duplicates already deduped).
  const completed=requiredPs.filter(p=>p.completionStatus==="completed"&&(p.completionSource==="makeup_wp01_evidence"||!!p.makeupAssignmentId)).length;
  const assigned=requiredPs.filter(p=>!!p.makeupAssignmentId).length;
  return{makeupRequired:requiredPs.length,makeupAssigned:assigned,makeupCompleted:completed,makeupPending:requiredPs.length-completed,makeupRate:requiredPs.length?Math.round(completed/requiredPs.length*1000)/10:null};
};
export const attendanceStats=(participants:any[]=[],sessions?:any[])=>{
  let rows=participants||[];
  if(sessions){const actualIds=new Set((sessions||[]).filter(isActualSession).map(s=>String(s.id)));rows=rows.filter(p=>actualIds.has(String(p?.sessionId||"")));}
  else rows=rows.filter(p=>!["cancelled","draft","approved"].includes(String(p?.sessionStatus||"")));
  const ps=uniqueParticipants(rows);const n=(s:string)=>ps.filter(p=>p.attendanceStatus===s).length;
  const present=n("present"),absent=n("absent"),excused=n("excused"),completed=ps.filter(p=>p.completionStatus==="completed").length;
  const checked=present+absent+excused;
  const attendanceDenominator=ps.length-excused;
  return{participants:ps.length,present,absent,excused,pending:ps.length-checked,checked,completed,attendanceNumerator:present,attendanceDenominator,attendanceRate:attendanceDenominator?Math.round(present/attendanceDenominator*1000)/10:null,completionNumerator:completed,completionDenominator:ps.length,completionRate:ps.length?Math.round(completed/ps.length*1000)/10:null,...makeupStats(ps)};
};
export const applyAttendance=({session,participant,attendanceStatus,evidence,actorId,now,note="",operationId=""}:any)=>{
  if(!session||session.status!=="published")throw attErr("SESSION_NOT_OPEN","Chỉ điểm danh buổi đã công bố và chưa kết thúc/hủy.");
  if(!participant||participant.sessionId!==session.id)throw attErr("NOT_ON_ROSTER","Người học không thuộc danh sách buổi học.",404);
  if(Array.isArray(session.participantUserIds)&&session.participantUserIds.length&&!session.participantUserIds.includes(participant.userId))throw attErr("NOT_ON_ROSTER","Người học không thuộc danh sách buổi học.",404);
  if(!ATTENDANCE_STATUSES.includes(attendanceStatus))throw attErr("INVALID_ATTENDANCE","Trạng thái điểm danh không hợp lệ.",400);
  const history=participant.history||[];
  if(operationId&&history.some((h:any)=>h.operationId===operationId))return{participant,idempotent:true,operationReplay:true};
  const completion=attendanceStatus==="present"&&evidence?.complete?"completed":"pending";
  if(participant.completionStatus==="completed"&&attendanceStatus!==participant.attendanceStatus)throw attErr("ALREADY_COMPLETED","Đã hoàn thành bằng minh chứng; không đổi điểm danh.");
  // Same attendance/completion is only idempotent when the verified
  // evidence is unchanged too: a repeat "present" after the learner
  // submits a reflection / passes the review quiz must persist the new
  // completionEvidence (pending -> hasReflection), not replay stale state.
  const stable=(v:any):string=>v&&typeof v==="object"?Array.isArray(v)?`[${v.map(stable).join(",")}]`:`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`:JSON.stringify(v??null);
  if(participant.attendanceStatus===attendanceStatus&&participant.completionStatus===completion&&stable(participant.completionEvidence||{complete:false})===stable(evidence||{complete:false}))return{participant,idempotent:true};
  const at=now||new Date().toISOString();
  return{idempotent:false,participant:{...participant,status:completion==="completed"?"completed":attendanceStatus,attendanceStatus,completionStatus:completion,completionEvidence:evidence||{complete:false},completionSource:completion==="completed"?"wp01_evidence":participant.completionSource||"",completedAt:completion==="completed"?(participant.completedAt||at):null,checkedInAt:attendanceStatus==="present"?(participant.checkedInAt||at):participant.checkedInAt||null,checkedInBy:actorId,history:[...history,{action:"attendance",attendanceStatus,completionStatus:completion,at,by:actorId,note,operationId:operationId||undefined}]}};
};
// An idempotent repeat that carries expectedVersion must still claim that
// version atomically (conditional touch in the repository): two concurrent
// repeats with the same expectedVersion then yield one success and one
// VERSION_CONFLICT, instead of both succeeding because neither wrote.
// Operation-ID replay is exempt: retrying the same operation stays a no-op.
export const attendanceIdempotentClaim=({participant,expectedVersion,operationReplay}:any)=>{
  if(operationReplay||expectedVersion===undefined||expectedVersion===null)return{touch:false};
  if(Number(expectedVersion)!==Number(participant?.version))throw attErr("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.");
  return{touch:true,expectedVersion:Number(expectedVersion)};
};
export const buildMakeupAssignment=({session,participant,reason,deadline,lessonVersion,actorId,now}:any)=>{
  if(!session||!["published","completed"].includes(session.status))throw attErr("SESSION_NOT_MAKEUPABLE","Chỉ giao học bù cho buổi đã công bố hoặc đã kết thúc.");
  if(!participant||participant.sessionId!==session.id)throw attErr("NOT_ON_ROSTER","Người học không thuộc danh sách buổi học.",404);
  if(!["absent","excused"].includes(participant.attendanceStatus))throw attErr("MAKEUP_NOT_NEEDED","Chỉ giao học bù cho người vắng/có phép.");
  if(participant.completionStatus==="completed")throw attErr("ALREADY_COMPLETED","Đã hoàn thành; không giao học bù.");
  const why=String(reason||"").trim();if(!why)throw attErr("MAKEUP_REASON_REQUIRED","Cần lý do học bù.",400);
  const due=Date.parse(deadline||"");if(!Number.isFinite(due)||due<=Date.now())throw attErr("MAKEUP_DEADLINE_INVALID","Hạn học bù phải ở tương lai.",400);
  const version=String(lessonVersion||session.lessonVersion||session.versionLabel||"").trim();if(!version)throw attErr("LESSON_VERSION_REQUIRED","Cần phiên bản bài giảng của buổi gốc.",400);
  const at=now||new Date().toISOString();
  return{id:`makeup_${session.id}_${participant.userId}`,topicId:session.topicId,topicTitle:session.topicTitle||"",assignedToUserId:participant.userId,learnerName:participant.learnerName||"",assignedVillageId:participant.villageId,assignedMilitiaCategory:participant.militiaCategory,assignmentScope:"users",assignedBy:actorId,required:true,deadline:new Date(due).toISOString(),status:"pending",participantStatus:"not_started",progressPercent:0,makeup:true,originalSessionId:session.id,originalParticipantId:participant.id,lessonVersion:version,makeupReason:why,note:`Học bù buổi ${session.title||session.id}: ${why}`,history:[{action:"makeup_assigned",at,by:actorId,originalSessionId:session.id,lessonVersion:version,reason:why,deadline:new Date(due).toISOString()}],createdAt:at};
};
// Sync makeup completion into the original participant exactly once; the
// original absent/excused attendance is preserved (present != completion).
export const syncMakeupCompletion=({participant,assignment,evidence,now}:any)=>{
  if(!evidence?.complete)return{participant,assignment,idempotent:false,synced:false};
  if(participant.completionStatus==="completed"&&participant.makeupAssignmentId===assignment.id)return{participant,assignment,idempotent:true,synced:false};
  const at=now||new Date().toISOString();
  return{idempotent:false,synced:true,assignment:{...assignment,participantStatus:"completed",status:"completed",completedAt:assignment.completedAt||at,completionSource:"wp01_evidence"},participant:{...participant,status:"completed",completionStatus:"completed",completionEvidence:evidence,completionSource:"makeup_wp01_evidence",makeupAssignmentId:assignment.id,completedAt:participant.completedAt||at,history:[...(participant.history||[]),{action:"makeup_completed",assignmentId:assignment.id,originalSessionId:assignment.originalSessionId,lessonVersion:assignment.lessonVersion,at}]}};
};

// Present learner who later completes WP-01 evidence syncs session completion
// exactly once; absent only via linked makeup (syncMakeupCompletion).
export const syncSessionCompletion=({participant,assignment,evidence,now}:any)=>{
  if(!evidence?.complete||participant.attendanceStatus!=="present")return{participant,idempotent:false,synced:false};
  if(participant.completionStatus==="completed")return{participant,idempotent:true,synced:false};
  const at=now||new Date().toISOString();
  return{idempotent:false,synced:true,participant:{...participant,status:"completed",completionStatus:"completed",completionEvidence:evidence,completionSource:"wp01_evidence",completedAt:participant.completedAt||at,history:[...(participant.history||[]),{action:"session_completed",assignmentId:assignment?.id,at}]}};
};
