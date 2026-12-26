import assert from "node:assert/strict";
import {participationRate,effectiveStatus,effectiveDeadline,legacyParticipantStatus,paginate,canLearnerProgress,completionEvidence,validDate,applyAssignmentUpdate,fetchAllPages,activeAssignmentExists,canAccessAssignment} from "../src/utils/learningParticipation.ts";
const now=new Date("2026-12-24T00:00:00Z");
assert.deepEqual(participationRate([{required:true,deadline:"2026-12-20",status:"completed"},{required:true,deadline:"2026-12-20",status:"equivalent"},{required:true,deadline:"2026-12-20",status:"in_progress"},{required:false,deadline:"2026-12-20",status:"completed"},{required:true,deadline:"2026-12-20",status:"exempt"},{required:true,deadline:"2026-12-20",status:"deferred",deferredUntil:"2026-12-30"}],now),{numerator:2,denominator:3,rate:2/3*100});
assert.equal(participationRate([],now).rate,null);
assert.equal(effectiveStatus({required:true,deadline:"2026-12-20",status:"deferred",deferredUntil:"2026-12-25"},now),"deferred");
assert.equal(effectiveStatus({required:true,deadline:"2026-12-20",status:"deferred",deferredUntil:"2026-12-24T00:00:00Z"},now),"overdue");
assert.equal(effectiveStatus({required:true,status:"deferred",deferredUntil:"invalid"},now),"deferred");
assert.equal(validDate("2026-12-24T07:00:00+07:00")?.toISOString(),"2026-12-24T00:00:00.000Z");
assert.equal(legacyParticipantStatus({status:"completed",progress_percent:100,participant_status:"not_started"}),"completed");
assert.equal(legacyParticipantStatus({status:"pending",progress_percent:40}),"in_progress");
const pg=paginate(Array.from({length:121},(_,i)=>i),3,50);assert.equal(pg.items.length,21);assert.equal(pg.pagination.totalPages,3);
assert.equal(canLearnerProgress("exempt",undefined,now),false);
assert.equal(canLearnerProgress("deferred","2026-12-30",now),false);
assert.equal(canLearnerProgress("deferred","2026-12-20",now),true);
// R03: deferred deadline survives display/business transitions and completed stats
for(const st of ["deferred","overdue","in_progress","completed"] as const){const a={required:true,deadline:"2026-12-20T00:00:00Z",status:st,deferredUntil:"2026-12-25T00:00:00Z"};assert.equal(effectiveDeadline(a)?.toISOString(),"2026-12-25T00:00:00.000Z");}
assert.deepEqual(participationRate([{required:true,deadline:"2026-12-20",status:"completed",deferredUntil:"2026-12-25"}],now),{numerator:0,denominator:0,rate:null});
assert.deepEqual(participationRate([{required:true,deadline:"2026-12-20",status:"completed",deferredUntil:"2026-12-25"}],new Date("2026-12-26")),{numerator:1,denominator:1,rate:100});
assert.equal(effectiveStatus({required:true,deadline:"2026-12-20",status:"in_progress",deferredUntil:"2026-12-25"},now),"in_progress");
// R02/R05 concurrency, permissions, dedupe, repository paging, two sessions
let shared:any={id:"a1",topicId:"t1",assignedToUserId:"u1",participantStatus:"deferred",deferredUntil:"2026-12-25",version:3,history:[{action:"deferred"}]};
const sessionA={...shared},sessionB={...shared};
shared=applyAssignmentUpdate(shared,{participantStatus:"exempt",history:[...shared.history,{action:"exempt"}]},sessionA.version);
assert.throws(()=>applyAssignmentUpdate(shared,{participantStatus:"in_progress"},sessionB.version),(e:any)=>e.status===409&&e.code==="VERSION_CONFLICT");
assert.equal(shared.participantStatus,"exempt");assert.equal(shared.deferredUntil,"2026-12-25");assert.equal(shared.history.length,2);
assert.equal(activeAssignmentExists([shared],"t1","u1"),false);assert.equal(activeAssignmentExists([{...shared,participantStatus:"in_progress"}],"t1","u1"),true);
assert.equal(canAccessAssignment({id:"u1"},shared),true);assert.equal(canAccessAssignment({id:"u2"},shared),false);assert.equal(canAccessAssignment({id:"m1"},shared,new Set(["u1"])),true);
const all=await fetchAllPages(async(from,to)=>Array.from({length:2501},(_,i)=>i).slice(from,to+1),1000);assert.equal(all.length,2501);
const pages=[1,2,51].map(page=>paginate(all,page,50));assert.deepEqual(pages.map(x=>x.items.length),[50,50,1]);assert.equal(pages[0].pagination.total,2501);
const refl=[{type:"reflection",learnerId:"u1",status:"reviewed",createdAt:"2026-12-24T01:00:00Z",payload:{topicId:"t1",situationResponse:"x",commitment:"y"}}];
assert.equal(completionEvidence(refl,[{userId:"u1",topicId:"t1",status:"submitted",score:5,correctCount:5,totalQuestions:10,submittedAt:"2026-12-24T02:00:00Z"}],"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);
assert.equal(completionEvidence([],[{userId:"u1",topicId:"t1",status:"submitted",score:10,correctCount:10,totalQuestions:10,submittedAt:"2026-12-24T02:00:00Z"}],"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);
// client-inflated score and stale/wrong-assignment evidence rejected
assert.equal(completionEvidence(refl,[{userId:"u1",topicId:"t1",status:"submitted",score:10,correctCount:1,totalQuestions:10,submittedAt:"2026-12-24T02:00:00Z"}],"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);
assert.equal(completionEvidence([{...refl[0],createdAt:"2026-12-23T00:00:00Z"}],[{userId:"u1",topicId:"t1",status:"submitted",score:6,correctCount:6,totalQuestions:10,submittedAt:"2026-12-23T01:00:00Z"}],"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);
assert.equal(completionEvidence([{...refl[0],payload:{...refl[0].payload,assignmentId:"old"}}],[{userId:"u1",topicId:"t1",status:"submitted",score:6,correctCount:6,totalQuestions:10,submittedAt:"2026-12-24T02:00:00Z"}],"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);
const passedQuiz=[{userId:"u1",topicId:"t1",status:"submitted",score:6,correctCount:6,totalQuestions:10,gradedByBackend:true,submittedAt:"2026-12-24T02:00:00Z"}];assert.equal(completionEvidence([{...refl[0],status:"submitted"}],passedQuiz,"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,false);assert.equal(completionEvidence(refl,passedQuiz,"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,true);
// PostgREST cap: passing attempt beyond first 17 rows must still be found; raw DB field names accepted, wrong learner/topic rejected
const cappedAttempts=Array.from({length:40},(_,i)=>({user_id:"u1",topic_id:"t1",status:"submitted",score:i===39?6:5,correct_count:i===39?6:5,total_questions:10,graded_by_backend:true,assessment_type:"review",submitted_at:"2026-12-24T02:00:00Z"}));
const fetchedAttempts=await fetchAllPages(async(from,to)=>cappedAttempts.slice(from,Math.min(to+1,from+17)),17);assert.equal(fetchedAttempts.length,40);assert.equal(completionEvidence(refl,fetchedAttempts,"u1","t1").hasPassedReview,true);
assert.equal(completionEvidence(refl,[{...cappedAttempts[39],user_id:"u2"}],"u1","t1").hasPassedReview,false);
assert.equal(completionEvidence(refl,[{...cappedAttempts[39],topic_id:"t2"}],"u1","t1").hasPassedReview,false);
console.log("PASS Phase02 behavioral: formula/deferred/legacy/pagination/concurrency-guard/completion-evidence");
