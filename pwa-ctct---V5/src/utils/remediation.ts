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
 // BUG-B3-04: retest must be explicitly linked BOTH ways (assignment +
 // baseline = source), graded official, distinct identity from the source,
 // not earlier than it. Earliest valid retest wins: a later duplicate or
 // second sitting never overwrites the recorded before/after pair.
 const sourceKeys=new Set([assignment?.sourceAttemptId,...attemptKeys(before)].filter(Boolean).map(String));
 const after=dedupeAttemptsByIdentity(attempts||[]).filter(x=>x&&x.remediationAssignmentId===assignment?.id&&gradedRem(x)
   &&String(x.assessmentType||"official")==="official"
   &&x.baselineAttemptId&&sourceKeys.has(String(x.baselineAttemptId))
   &&!attemptKeys(x).some(k=>sourceKeys.has(k))
   &&Number.isFinite(Number(x.score))
   &&(!attemptTime(before)||!attemptTime(x)||attemptTime(x)>=attemptTime(before)))
  .sort((x,y)=>attemptTime(x).localeCompare(attemptTime(y)))[0]||null;
 return compareRemediation(before,after);
}

// Kiểm tra lại cấp phép qua backend Kiểm tra chỉ mang baselineAttemptId
// (= lượt gốc) + kind=retake, không mang remediationAssignmentId của kế
// hoạch Auth. Liên kết theo baseline + đúng người học là đủ để đối chiếu
// trước/sau; lượt gốc và lượt khác người không bao giờ tính.
export function selectBaselineRetest(sourceAttemptId:any,learnerId:any,attempts:any[]=[]){
 const source=String(sourceAttemptId||"");if(!source)return null;
 return dedupeAttemptsByIdentity(attempts||[]).filter(x=>x&&gradedRem(x)
   &&String(x.baselineAttemptId||"")===source
   &&(x.kind==="retake"||x.remediationAssignmentId)
   &&String(x.assessmentType||"official")==="official"
   &&(!learnerId||String(x.userId||x.learnerId||"")===String(learnerId))
   &&!attemptKeys(x).includes(source)
   &&Number.isFinite(Number(x.score)))
  .sort((x,y)=>attemptTime(x).localeCompare(attemptTime(y)))[0]||null;
}

// BUG-B3-04 — one identity/linkage vocabulary for Quality plan, review
// assignment, source attempt and retest. Attempt rows arrive with different
// id aliases (id / ResultID / AttemptID / resultId) and may be duplicated by
// merged sources: first row wins, a later alias twin never overwrites the
// original score (B 0 must stay 0 beside the separate retest 10).
export const attemptKeys=(a:any):string[]=>[...new Set([a?.id,a?.ResultID,a?.AttemptID,a?.resultId,a?.attemptId].filter(Boolean).map(String))];
export function dedupeAttemptsByIdentity<T=any>(attempts:T[]=[]):T[]{
 const seen=new Set<string>();const out:T[]=[];
 for(const a of attempts||[]){if(!a)continue;const keys=attemptKeys(a);if(keys.some(k=>seen.has(k)))continue;keys.forEach(k=>seen.add(k));out.push(a);}
 return out;
}
export const attemptByIdentity=(attempts:any[]=[])=>{const m=new Map<string,any>();for(const a of dedupeAttemptsByIdentity(attempts))for(const k of attemptKeys(a))if(!m.has(k))m.set(k,a);return m;};
const attemptTime=(a:any)=>String(a?.submittedAt||a?.startedAt||a?.SubmittedAt||"");
// Eligible remediation sources: the learner's own graded OFFICIAL attempts
// that are not themselves retests, on the chosen topic when the exam/attempt
// topic is known. Practice, mock, in-progress and other learners' rows are
// never auto-picked as the baseline.
export function remediationSourceCandidates(input:{learnerId:string;topicId?:string;examAttempts?:any[];exams?:any[]}){
 const examById=new Map((input.exams||[]).filter(e=>e?.id).map(e=>[String(e.id),e]));
 return dedupeAttemptsByIdentity(input.examAttempts||[])
  .filter(a=>String(a.userId||a.learnerId||"")===String(input.learnerId)
   &&gradedRem(a)&&Number.isFinite(Number(a.score))
   &&String(a.assessmentType||examById.get(String(a.examId))?.assessmentType||"official")==="official"
   &&!a.remediationAssignmentId&&!a.baselineAttemptId)
  .filter(a=>{if(!input.topicId)return true;const topics=[...(examById.get(String(a.examId))?.topicIds||[]),a.topicId].filter(Boolean).map(String);
   return !topics.length||topics.includes(String(input.topicId));})
  .sort((x,y)=>attemptTime(y).localeCompare(attemptTime(x)))
  .map(a=>({attempt:a,attemptId:String(a.id||a.ResultID||a.AttemptID||a.resultId),keys:attemptKeys(a),
   score:Number(a.score),submittedAt:attemptTime(a),examId:String(a.examId||""),
   examTitle:String(a.examTitle||a.title||examById.get(String(a.examId))?.title||"Kiểm tra chính thức"),
   classification:String(a.classification||"")}));
}
// Plan <-> assignment identity: explicit review assignment first, else the
// (learner, topic, source attempt) triple. Two rows sharing a key are the
// same remediation shown twice, never two plans.
export function remediationLinkKeys(row:any):string[]{
 const p=row?.payload||row||{};const keys:string[]=[];
 const review=p.reviewAssignmentId||p.assignmentId;if(review)keys.push(`assignment:${review}`);
 if(row?.id&&isRemediationAssignment(row))keys.push(`assignment:${row.id}`);
 const learner=p.learnerId||p.assignedToUserId||p.userId||row?.learnerId;
 const source=p.sourceAttemptId||p.baselineAttemptId;
 if(learner&&p.topicId&&source)keys.push(`source:${learner}:${p.topicId}:${source}`);
 return keys;
}
export function dedupeRemediationRows<T=any>(rows:T[]=[]):T[]{
 const seen=new Set<string>();const out:T[]=[];
 for(const r of rows||[]){const keys=remediationLinkKeys(r);const idKey=(r as any)?.id?`id:${(r as any).id}`:"";
  if((idKey&&seen.has(idKey))||keys.some(k=>seen.has(k)))continue;
  if(idKey)seen.add(idKey);keys.forEach(k=>seen.add(k));out.push(r);}
 return out;
}

// Nguồn duy nhất cho trạng thái/kết quả bồi dưỡng ở Hồ sơ, Chất lượng,
// Báo cáo và CSV: lượt kiểm tra lại hợp lệ là lượt riêng đã chấm chính thức
// liên kết theo nhiệm vụ ôn tập (remediationAssignmentId) HOẶC theo lượt gốc
// (baselineAttemptId = source, kind=retake từ backend Kiểm tra cấp phép) —
// kế hoạch có reviewAssignmentId vẫn nhận lượt baseline-only. Kiểm tra lại
// đạt (>=5) => Đã hoàn thành dù bản ghi kế hoạch còn "retest"; chưa đạt thì
// giữ trạng thái đã lưu. Điểm gốc không bao giờ bị ghi đè.
export interface RemediationOutcome {
  status: string; beforeScore?: number; afterScore?: number;
  delta?: number; retestAttemptId?: string; completedByRetest: boolean;
}
export function resolveRemediationOutcome(input: {
  status?: string; learnerId?: string;
  sourceAttemptId?: string; baselineAttemptId?: string;
  reviewAssignmentId?: string; assignmentId?: string;
  baselineScore?: unknown; afterScore?: unknown; retestAttemptId?: string;
  attempts?: any[];
}): RemediationOutcome {
  const attempts = dedupeAttemptsByIdentity(input.attempts || [])
    .filter(a => !input.learnerId || !String(a.userId || a.learnerId || "")
      || String(a.userId || a.learnerId) === String(input.learnerId));
  const byId = attemptByIdentity(attempts);
  const sourceId = String(input.sourceAttemptId || input.baselineAttemptId || "");
  const before = sourceId ? byId.get(sourceId) : undefined;
  const storedBefore = Number(input.baselineScore);
  const beforeScore = before && Number.isFinite(Number(before.score)) ? Number(before.score)
    : input.baselineScore !== null && input.baselineScore !== undefined && input.baselineScore !== "" && Number.isFinite(storedBefore) ? storedBefore : undefined;
  const assignmentId = String(input.reviewAssignmentId || input.assignmentId || "");
  const linked = assignmentId && before
    ? selectRemediationComparison({ id: assignmentId, sourceAttemptId: sourceId }, before, attempts).after : null;
  const baselineRetest = sourceId ? selectBaselineRetest(sourceId, input.learnerId, attempts) : null;
  const candidates = [
    linked ? { attemptId: String(linked.attemptId), score: Number(linked.score), at: String(linked.submittedAt || "") } : null,
    baselineRetest ? { attemptId: String(baselineRetest.id || baselineRetest.attemptId), score: Number(baselineRetest.score), at: attemptTime(baselineRetest) } : null
  ].filter((c): c is { attemptId: string; score: number; at: string } => !!c && Number.isFinite(c.score))
    .sort((a, b) => a.at.localeCompare(b.at));
  const storedAfter = Number(input.afterScore);
  const after = candidates[0] || (input.retestAttemptId && String(input.retestAttemptId) !== sourceId
    && input.afterScore !== null && input.afterScore !== undefined && input.afterScore !== "" && Number.isFinite(storedAfter)
    ? { attemptId: String(input.retestAttemptId), score: storedAfter, at: "" } : undefined);
  const afterScore = after?.score;
  const stored = String(input.status || "planned");
  const completedByRetest = afterScore !== undefined && Math.round(afterScore * 10) / 10 >= 5;
  return {
    status: stored === "completed" || completedByRetest ? "completed" : stored,
    beforeScore, afterScore,
    delta: beforeScore !== undefined && afterScore !== undefined
      ? Math.round((afterScore - beforeScore) * 10) / 10 : undefined,
    retestAttemptId: after?.attemptId,
    completedByRetest
  };
}
