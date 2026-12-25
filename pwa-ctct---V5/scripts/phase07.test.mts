import assert from "node:assert/strict";
import {completionEvidence,fetchAllPages,paginate,canAccessAssignment} from "../src/utils/learningParticipation.ts";
const refl=(extra:any={})=>[{type:"reflection",learnerId:"u1",status:"reviewed",createdAt:"2026-12-24T02:00:00Z",payload:{topicId:"t1",situationResponse:"x",commitment:"y",...extra}}];
const quiz=(score:number,extra:any={})=>[{userId:"u1",topicId:"t1",status:"submitted",score,correctCount:score,totalQuestions:10,gradedByBackend:true,submittedAt:"2026-12-24T03:00:00Z",...extra}];
const session={id:"session1",sessionId:"session1",requireLinkedEvidence:true,createdAt:"2026-12-24T00:00:00Z"};
// Other-task / unlinked evidence cannot complete a new centralized session.
assert.equal(completionEvidence(refl(),quiz(10),"u1","t1",session).complete,false);
assert.equal(completionEvidence(refl({assignmentId:"other"}),quiz(10,{assignmentId:"other"}),"u1","t1",session).complete,false);
// Missing reflection, then linked reflection but failing quiz, then sufficient linked evidence.
assert.deepEqual(completionEvidence([],quiz(10,{sessionId:"session1"}),"u1","t1",session),{hasReflection:false,reflectionStatus:"none",reflectionApproved:false,reflectionRequired:true,reflectionReviewRequired:true,hasPassedReview:true,complete:false,passScore:6,linkedEvidenceRequired:true,sessionId:"session1"});assert.equal(completionEvidence([{...refl({sessionId:"session1"})[0],status:"submitted"}],quiz(6,{sessionId:"session1"}),"u1","t1",session).complete,false);
assert.equal(completionEvidence(refl({sessionId:"session1"}),quiz(5,{sessionId:"session1"}),"u1","t1",session).complete,false);
assert.equal(completionEvidence(refl({sessionId:"session1"}),quiz(6,{assignmentId:"session1"}),"u1","t1",session).complete,true);
// Phase02 rule unchanged when strict session linking is not requested.
assert.equal(completionEvidence(refl(),quiz(6),"u1","t1",{id:"a1",createdAt:"2026-12-24T00:00:00Z"}).complete,true);
// >1000 records with backend cap 17: no early stop, report pagination totals preserved.
const source=Array.from({length:2501},(_,i)=>({id:i}));
const fetched=await fetchAllPages(async(from,to)=>source.slice(from,Math.min(to+1,from+17)),1000);
assert.equal(fetched.length,2501);assert.equal(paginate(fetched,51,50).items.length,1);assert.equal(paginate(fetched,1,50).pagination.total,2501);
// Permission boundary helper used by assignment/report flows.
assert.equal(canAccessAssignment({id:"u1"},{assignedToUserId:"u1"}),true);
assert.equal(canAccessAssignment({id:"u2"},{assignedToUserId:"u1"},new Set(["u1"])),true);
assert.equal(canAccessAssignment({id:"u2"},{assignedToUserId:"u1"},new Set()),false);
console.log("PASS Phase07 strict-linked-session-evidence/>1000-cap17-pagination/permissions/phase02-rule-preserved");
