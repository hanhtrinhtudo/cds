import assert from "node:assert/strict";import{randomUUID}from"node:crypto";
const app=new URL(`http://127.0.0.1:${Number(process.env.PORT)}`);
async function api(path,{method="GET",token,body,status=200}={}){const r=await fetch(new URL(path,app),{method,headers:{"content-type":"application/json",...(token?{authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json().catch(()=>({}));assert.equal(r.status,status,`${method} ${path} ${r.status} ${j.error||""}`);return j;}
const login=(email,password)=>api("/api/auth/login",{method:"POST",body:{email,password}});
if(process.argv.includes("--read-after-restart")){const{token}=await login("phaselearner@example.test",process.env.CDS_PHASE_LEARNER_PASSWORD);const h=await api("/api/exam-attempts/history?assessmentType=official",{token});assert.equal(h.count,2);assert.equal(h.latest.score,10);assert.equal(h.latest.classification,"Giỏi");const mine=await api("/api/achievements/mine",{token});assert.ok(mine.items.some(x=>x.status==="announced"&&x.history.length>=4));console.log("PASS Phase03 official result + Phase05 achievement history durable after Express restart");process.exit(0);}
const{token:admin}=await login("admin@example.test",process.env.CDS_TEST_ADMIN_PASSWORD);
const shared="123456",personal=process.env.CDS_PHASE_LEARNER_PASSWORD||`Aa8_${randomUUID()}`;
const bulk=await api("/api/militia/users/bulk",{method:"POST",token:admin,status:201,body:{temporaryPassword:shared,users:[{email:"phaselearner@example.test",username:"phaselearner",fullName:"Phase Learner",militiaCategory:"specialist",villageId:"YT01",forceStatus:"active",role:"member"}]}});
const learnerId=bulk.created[0].id;await api(`/api/users/${learnerId}/approve`,{method:"POST",token:admin});
const hand=await api(`/api/users/${learnerId}/confirm-handover`,{method:"POST",token:admin,body:{identityVerified:true}});
const temp=await api("/api/auth/login",{method:"POST",body:{email:"phaselearner@example.test",password:shared,activationCode:hand.activationCode}});
const learner=(await api("/api/auth/change-password",{method:"POST",token:temp.token,body:{currentPassword:shared,newPassword:personal}})).token;
const learner2=(await login("phaselearner@example.test",personal)).token;
await api("/api/militia/assignments/report",{token:learner,status:403});
const topic=await api("/api/learning/topics",{method:"POST",token:admin,body:{title:"Phase topic",category:"Synthetic",content:"Lesson",required:true}});
const questions=[];for(let i=0;i<10;i++)questions.push(await api("/api/quiz/questions",{method:"POST",token:admin,status:201,body:{topicId:topic.id,type:"single",questionText:`Q${i}`,options:["A","B"],correctAnswers:[0],explanation:"Because A"}}));
await api("/api/quiz/questions",{method:"POST",token:admin,status:400,body:{topicId:topic.id,type:"single",questionText:"Bad",options:["A","B"],correctAnswers:[0],explanation:""}});
const assign=await api("/api/militia/assignments",{method:"POST",token:admin,body:{targetType:"topic",topicId:topic.id,scope:"category",militiaCategory:"specialist",deadline:new Date(Date.now()-1000).toISOString(),required:true}});
assert.equal(assign.assignments.length,1);
let report=await api("/api/militia/assignments/report?page=1&pageSize=50",{token:admin});assert.deepEqual([report.participation.numerator,report.participation.denominator],[0,1]);
const dup=await api("/api/militia/assignments",{method:"POST",token:admin,body:{targetType:"topic",topicId:topic.id,scope:"category",militiaCategory:"specialist",deadline:new Date(Date.now()-1000).toISOString(),required:true}});assert.equal(dup.assignments.length,0);
assert.equal((await api("/api/learning/my-assignments",{token:learner})).length,1);
await api("/api/learning/progress/start",{method:"POST",token:learner,body:{topicId:topic.id}});
let prog=await api("/api/learning/progress/update",{method:"POST",token:learner,body:{topicId:topic.id,progressPercent:100}});assert.equal(prog.completionEvidence.complete,false);
await api("/api/education-quality/records",{method:"POST",token:learner,body:{record:{id:"phase_reflection",type:"reflection",learnerId,payload:{userId:learnerId,topicId:topic.id,situationResponse:"Notes",commitment:"Apply"}}}});
prog=await api("/api/learning/progress/update",{method:"POST",token:learner,body:{topicId:topic.id,progressPercent:100}});assert.deepEqual([prog.completionEvidence.hasReflection,prog.completionEvidence.hasPassedReview],[true,false]);
async function quiz(correct,sessionId){const a=await api("/api/quiz/start",{method:"POST",token:learner,body:{topicId:topic.id,sessionId}});return api("/api/quiz/submit",{method:"POST",token:learner,body:{attemptId:a.id,answers:Object.fromEntries(questions.map((q,i)=>[q.id,[i<correct?0:1]])),score:10}});}
assert.equal((await quiz(5)).score,5);prog=await api("/api/learning/progress/update",{method:"POST",token:learner,body:{topicId:topic.id,progressPercent:100}});assert.equal(prog.completionEvidence.complete,false);
assert.equal((await quiz(6)).score,6);prog=await api("/api/learning/progress/update",{method:"POST",token:learner,body:{topicId:topic.id,progressPercent:100}});assert.equal(prog.completionEvidence.complete,true);
report=await api("/api/militia/assignments/report?page=1&pageSize=50",{token:admin});assert.deepEqual([report.participation.numerator,report.participation.denominator],[1,1]);
assert.equal((await api("/api/learning/my-assignments",{token:learner2}))[0].participantStatus,"completed");
// pagination beyond PostgREST cap 17 + decisions/version conflict
const extra=[];for(let i=0;i<35;i++){const t=await api("/api/learning/topics",{method:"POST",token:admin,body:{title:`Page ${i}`,category:"Synthetic",content:"x"}});extra.push(t);await api("/api/militia/assignments",{method:"POST",token:admin,body:{targetType:"topic",topicId:t.id,scope:"category",militiaCategory:"specialist",deadline:new Date(Date.now()+86400000).toISOString(),required:false}});}
report=await api("/api/militia/assignments/report?page=1&pageSize=50",{token:admin});assert.equal(report.total,36);assert.equal(report.items.length,36);
const target=report.items.find(a=>a.topicId===extra[0].id);
const decisions=await Promise.allSettled([0,1].map(()=>api(`/api/militia/assignments/${target.id}/decision`,{method:"POST",token:admin,body:{decision:"exempt",reason:"Synthetic",expectedVersion:target.version||1}})));
assert.equal(decisions.filter(x=>x.status==="fulfilled").length,1);assert.equal(decisions.filter(x=>x.status==="rejected").length,1);
for(const[d,decision]of[[1,"deferred"],[2,"equivalent"]]){const a=report.items.find(x=>x.topicId===extra[d].id);await api(`/api/militia/assignments/${a.id}/decision`,{method:"POST",token:admin,body:{decision,reason:"Synthetic",expectedVersion:a.version||1,deferredUntil:new Date(Date.now()+86400000).toISOString()}});}
console.log("PASS Phase02 real API assignment/evidence/report 0/1->1/1/dedupe/pagination-cap/version-conflict/decisions/two sessions");
// Phase03 lifecycle
async function makeExam(type){const e=await api("/api/exams",{method:"POST",token:admin,body:{title:`${type} exam`,topicIds:[topic.id],durationMinutes:30,questionCount:10,assessmentType:type}});assert.equal(e.lifecycleStatus,"draft");assert.ok(!(await api("/api/exams",{token:learner})).some(x=>x.id===e.id));await api("/api/exam-attempts/start",{method:"POST",token:learner,status:400,body:{examId:e.id}});await api(`/api/exams/${e.id}/publish`,{method:"POST",token:admin,status:409});await api(`/api/exams/${e.id}/approve`,{method:"POST",token:admin});await api(`/api/exams/${e.id}/publish`,{method:"POST",token:admin});return e;}
const official=await makeExam("official"),mock=await makeExam("mock");
async function take(exam,correct){const a=await api("/api/exam-attempts/start",{method:"POST",token:learner,body:{examId:exam.id}});const saved=await api("/api/exam-attempts/save-attempt",{method:"POST",token:learner,body:{...a,score:10,status:"graded",answers:{}}});assert.equal(saved.score,0);const r=await api("/api/exam-attempts/submit",{method:"POST",token:learner,body:{attemptId:a.id,answers:Object.fromEntries(questions.map((q,i)=>[q.id,[i<correct?0:1]])),score:10}});await api("/api/exam-attempts/submit",{method:"POST",token:learner,status:409,body:{attemptId:a.id,answers:{}}});return r;}
const off=await take(official,8);assert.deepEqual([off.score,off.classification,off.assessmentType],[8,"Giỏi","official"]);
const mk=await take(mock,10);assert.equal(mk.assessmentType,"mock");
let hist=await api("/api/exam-attempts/history?assessmentType=official",{token:learner2});assert.deepEqual([hist.count,hist.latest.score,hist.averageScore],[1,8,8]);
const results=await api(`/api/exams/${official.id}/results`,{token:admin});assert.equal(results.items[0].classification,"Giỏi");
await api(`/api/exams/${official.id}/results`,{token:learner,status:403});
console.log("PASS Phase03 draft-approve-publish/backend grading/classification/mock-official separation/duplicate/permissions/history");
// Phase04 remediation closed loop + Phase03 closeout pagination/concurrent/invalid answers
const review=await api(`/api/exam-attempts/${off.attempt.id}/review`,{token:learner});assert.equal(review.wrongAnswers.length,2);assert.equal(review.wrongAnswers[0].explanation,"Because A");assert.equal(review.weakTopics[0].topicId,topic.id);assert.equal(review.recommendations[0].materialTopicId,topic.id);
const remedial=await api("/api/militia/remedial-assignments",{method:"POST",token:admin,status:201,body:{attemptId:off.attempt.id,topicId:topic.id,deadline:new Date(Date.now()+86400000).toISOString()}});const remedialId=remedial.assignment.id;assert.equal(remedial.assignment.remediation,true);
await api("/api/militia/remedial-assignments",{method:"POST",token:learner,status:403,body:{attemptId:off.attempt.id,topicId:topic.id}});
assert.ok((await api("/api/learning/my-assignments",{token:learner})).some(a=>a.id===remedialId&&a.remediation));
await api("/api/education-quality/records",{method:"POST",token:learner,body:{record:{id:"phase_reflection_remedial",type:"reflection",learnerId,payload:{userId:learnerId,topicId:topic.id,situationResponse:"Remedial notes",commitment:"Apply"}}}});
assert.equal((await quiz(6)).score,6);prog=await api("/api/learning/progress/update",{method:"POST",token:learner,body:{topicId:topic.id,progressPercent:100}});assert.equal(prog.completionEvidence.complete,true);
assert.equal((await api("/api/learning/my-assignments",{token:learner2})).find(a=>a.id===remedialId).participantStatus,"completed");
const reassessExam=await makeExam("official");const ra=await api("/api/exam-attempts/start",{method:"POST",token:learner,body:{examId:reassessExam.id,remediationAssignmentId:remedialId}});assert.equal(ra.baselineAttemptId,off.attempt.id);assert.equal(ra.questionIds.length,10);
await api("/api/exam-attempts/submit",{method:"POST",token:learner,status:400,body:{attemptId:ra.id,answers:{bad:[0]}}});
const submitBody={attemptId:ra.id,answers:Object.fromEntries(questions.map(q=>[q.id,[0]])),score:0};
const concurrent=await Promise.allSettled([0,1].map(()=>api("/api/exam-attempts/submit",{method:"POST",token:learner,body:submitBody})));assert.equal(concurrent.filter(x=>x.status==="fulfilled").length,1);assert.equal(concurrent.filter(x=>x.status==="rejected").length,1);
const comparison=await api(`/api/remediation/${remedialId}/comparison`,{token:learner});assert.deepEqual([comparison.comparison.before.score,comparison.comparison.after.score,comparison.comparison.delta,comparison.comparison.historyPreserved],[8,10,2,true]);
const pagedResults=await api(`/api/exams/${official.id}/results?page=1&pageSize=1`,{token:admin});assert.deepEqual([pagedResults.total,pagedResults.items.length,pagedResults.summary.count],[1,1,1]);
hist=await api("/api/exam-attempts/history?assessmentType=official",{token:learner});assert.deepEqual([hist.count,hist.latest.score],[2,10]);
console.log("PASS Phase04 review/weak-topic/remedial-assignment/backend-confirm/reassessment-linked/before-after/history/permissions + Phase03 results-pagination/concurrent-submit/invalid-answers");
// Phase05 achievements closed loop
const candidates=await api("/api/achievements/candidates?page=1&pageSize=1",{token:admin});assert.ok(candidates.items.some(c=>c.learnerId===learnerId&&c.eligibleTypes.includes("exemplary")));
await api("/api/achievements/proposals",{method:"POST",token:learner,status:403,body:{learnerId,achievementType:"exemplary"}});
await api("/api/achievements/proposals",{method:"POST",token:admin,status:403,body:{learnerId:"00000000-0000-4000-8000-000000000099",achievementType:"knowledge"}});
await api("/api/achievements/proposals",{method:"POST",token:admin,status:422,body:{learnerId,achievementType:"knowledge",sourceRefs:["fake"]}});
const proposal=await api("/api/achievements/proposals",{method:"POST",token:admin,status:201,body:{learnerId,achievementType:"exemplary",period:"2026-12"}});assert.equal(proposal.item.status,"proposed");assert.ok(proposal.item.sourceRefs.length>=2);
assert.ok(!(await api("/api/achievements/published?page=1&pageSize=50",{token:learner})).items.some(x=>x.id===proposal.item.id));
const dupProposal=await api("/api/achievements/proposals",{method:"POST",token:admin,body:{learnerId,achievementType:"exemplary",period:"2026-12"}});assert.equal(dupProposal.deduplicated,true);assert.equal(dupProposal.item.id,proposal.item.id);
await api(`/api/achievements/${proposal.item.id}/decision`,{method:"POST",token:learner,status:403,body:{decision:"confirm",expectedVersion:proposal.item.version}});
const confirms=await Promise.allSettled([0,1].map(()=>api(`/api/achievements/${proposal.item.id}/decision`,{method:"POST",token:admin,body:{decision:"confirm",expectedVersion:proposal.item.version,reason:"Synthetic"}})));assert.equal(confirms.filter(x=>x.status==="fulfilled").length,1);assert.equal(confirms.filter(x=>x.status==="rejected").length,1);
const confirmed=confirms.find(x=>x.status==="fulfilled").value.item;assert.equal(confirmed.status,"approved");
assert.ok(!(await api("/api/achievements/published?page=1&pageSize=50",{token:learner})).items.some(x=>x.id===proposal.item.id));
const published=await api(`/api/achievements/${proposal.item.id}/decision`,{method:"POST",token:admin,body:{decision:"publish",expectedVersion:confirmed.version}});assert.equal(published.item.status,"announced");
const adjusted=await api(`/api/achievements/${proposal.item.id}/decision`,{method:"POST",token:admin,body:{decision:"adjust",expectedVersion:published.item.version,note:"Adjusted synthetic basis",reason:"Synthetic"}});assert.ok(adjusted.item.history.length>=4);
const mine=await api("/api/achievements/mine",{token:learner2});assert.ok(mine.items.some(x=>x.id===proposal.item.id&&x.status==="announced"));
const pub=await api("/api/achievements/published?page=1&pageSize=50",{token:learner});assert.ok(pub.items.some(x=>x.id===proposal.item.id&&x.status==="announced"));assert.ok(pub.items.every(x=>x.status==="announced"));
const stats=await api("/api/achievements/stats?page=1&pageSize=1&militiaCategory=specialist",{token:admin});assert.ok(stats.total>=1);assert.equal(stats.items.length,1);assert.ok(stats.byType.exemplary>=1);
const revokeProposal=await api("/api/achievements/proposals",{method:"POST",token:admin,status:201,body:{learnerId,achievementType:"knowledge",period:"2026-12"}});
const revoked=await api(`/api/achievements/${revokeProposal.item.id}/decision`,{method:"POST",token:admin,body:{decision:"revoke",expectedVersion:revokeProposal.item.version,reason:"Synthetic revoke"}});assert.equal(revoked.item.status,"revoked");assert.ok(revoked.item.history.length>=2);
const pubAfterRevoke=await api("/api/achievements/published?page=1&pageSize=50",{token:learner});assert.ok(!pubAfterRevoke.items.some(x=>x.id===revokeProposal.item.id));
console.log("PASS Phase05 candidates/proposal-basis/dedupe/self-confirm/out-scope/insufficient/concurrent-confirm/published-only-announced/adjust/revoke/mine/stats-pagination");
// Phase06 centralized session closed loop
const sessionBody={title:"Buổi học tập trung synthetic",topicId:topic.id,startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString(),place:"Hội trường synthetic",instructorName:"Giảng viên synthetic",scope:"category",militiaCategory:"specialist"};
await api("/api/centralized-sessions",{method:"POST",token:learner,status:403,body:sessionBody});
const createdSession=await api("/api/centralized-sessions",{method:"POST",token:admin,status:201,body:sessionBody});assert.equal(createdSession.item.status,"draft");assert.ok(createdSession.item.participants.some(p=>p.userId===learnerId));
assert.ok(!(await api("/api/centralized-sessions",{token:learner})).items.some(x=>x.id===createdSession.item.id));
await api(`/api/centralized-sessions/${createdSession.item.id}/transition`,{method:"POST",token:admin,status:409,body:{status:"published",expectedVersion:createdSession.item.version}});
const approvedSession=await api(`/api/centralized-sessions/${createdSession.item.id}/transition`,{method:"POST",token:admin,body:{status:"approved",expectedVersion:createdSession.item.version}});
const publishedSession=await api(`/api/centralized-sessions/${createdSession.item.id}/transition`,{method:"POST",token:admin,body:{status:"published",expectedVersion:approvedSession.item.version}});
assert.ok((await api("/api/centralized-sessions",{token:learner2})).items.some(x=>x.id===createdSession.item.id&&x.myParticipant));
const registered=await api(`/api/centralized-sessions/${createdSession.item.id}/register`,{method:"POST",token:learner});assert.equal(registered.item.registrationStatus,"registered");
await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:learner,status:403,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:registered.item.version}});
let attendance=await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"absent",expectedVersion:registered.item.version}});assert.equal(attendance.item.completionStatus,"pending");
attendance=await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:attendance.item.version}});assert.deepEqual([attendance.item.completionStatus,attendance.item.completionEvidence.hasReflection,attendance.item.completionEvidence.hasPassedReview],["pending",false,false]);
await api("/api/education-quality/records",{method:"POST",token:learner,body:{record:{id:"phase07_session_reflection",type:"reflection",learnerId,payload:{userId:learnerId,topicId:topic.id,sessionId:createdSession.item.id,assignmentId:createdSession.item.id,situationResponse:"Session notes",commitment:"Apply session"}}}});
attendance=await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:attendance.item.version}});assert.deepEqual([attendance.item.completionStatus,attendance.item.completionEvidence.hasReflection,attendance.item.completionEvidence.hasPassedReview],["pending",true,false]);
assert.equal((await quiz(5,createdSession.item.id)).score,5);attendance=await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:attendance.item.version}});assert.equal(attendance.item.completionStatus,"pending");
assert.equal((await quiz(6,createdSession.item.id)).score,6);attendance=await api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:attendance.item.version}});assert.deepEqual([attendance.item.attendanceStatus,attendance.item.completionStatus,attendance.item.completionEvidence.complete,attendance.item.completionEvidence.linkedEvidenceRequired],["present","completed",true,true]);
const concurrentAttendance=await Promise.allSettled([0,1].map(()=>api(`/api/centralized-sessions/${createdSession.item.id}/attendance`,{method:"POST",token:admin,body:{userId:learnerId,attendanceStatus:"present",expectedVersion:attendance.item.version}})));assert.equal(concurrentAttendance.filter(x=>x.status==="fulfilled").length,1);assert.equal(concurrentAttendance.filter(x=>x.status==="rejected").length,1);
const sessionReport=await api("/api/centralized-sessions/report?page=1&pageSize=50&militiaCategory=specialist",{token:admin});assert.ok(sessionReport.sessions>=1&&sessionReport.present>=1&&sessionReport.completed>=1&&sessionReport.byCategory.specialist>=1);
const latestSession=(await api("/api/centralized-sessions?page=1&pageSize=50",{token:admin})).items.find(x=>x.id===createdSession.item.id);const completedSession=await api(`/api/centralized-sessions/${createdSession.item.id}/transition`,{method:"POST",token:admin,body:{status:"completed",expectedVersion:latestSession.version}});assert.equal(completedSession.item.status,"completed");assert.ok(completedSession.item.history.length>=4);
console.log("PASS Phase06/07 linked-session-evidence missing-attendance/reflection/quiz-fail/enough/concurrent/report/history/permissions");
