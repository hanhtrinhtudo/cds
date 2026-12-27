import assert from "node:assert/strict";
import fs from "node:fs";
import {officialSummary} from "../src/utils/assessment.ts";
import {isVerifiedTestPreview} from "../src/config/previewBackend.ts";
import {buildUnifiedReport,buildReportExportRows} from "../src/services/reportService.ts";
import {buildLearnerProfile} from "../src/utils/learnerProfile.ts";
import {remediationEvidenceFor,MemoryQualityStore} from "../src/utils/educationQualityRecords.ts";
import {remediationSourceCandidates,selectRemediationComparison} from "../src/utils/remediation.ts";
const attempts=[
 {id:"a1",examId:"e1",userId:"A",assessmentType:"official",status:"graded",score:5,submittedAt:"2026-12-26T08:00:00+07:00"},
 {id:"b1",ResultID:"result_b1",examId:"e1",userId:"B",assessmentType:"official",status:"graded",score:0,submittedAt:"2026-12-26T08:00:00+07:00"},
 {id:"b2",examId:"e2",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00",remediationAssignmentId:"remB",baselineAttemptId:"result_b1"},
 {id:"m1",examId:"eMock",userId:"B",assessmentType:"mock",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00"},
 {id:"b2",examId:"e2",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00"}];
const sum=officialSummary(attempts);assert.deepEqual([sum.count,sum.people,sum.average,sum.passed,sum.passRate],[3,2,5,2,2/3*100]);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:"verified-test"}),true);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"production",VITE_BACKEND_ISOLATION:"verified-test"}),false);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:""}),false);
const users=[{id:"A",fullName:"A",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"},{id:"B",fullName:"B",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"}];
const report=buildUnifiedReport({users,topics:[{id:"t1",title:"T"}],exams:[{id:"e1",title:"Official",assessmentType:"official",passingScore:6},{id:"e2",title:"Retest",assessmentType:"official"},{id:"eMock",title:"Mock",assessmentType:"mock"}],assessmentAttempts:attempts,assignmentItems:[{id:"remB",assignedToUserId:"B",topicId:"t1",remediation:true,sourceAttemptId:"result_b1",participantStatus:"completed",deadline:"2026-12-27T00:00:00+07:00",createdAt:"2026-12-26T08:30:00+07:00"}],qualityRecords:[],analyticsEvents:[],centralizedSessions:[],auditLogs:[],now:new Date("2026-12-27T10:00:00+07:00"),filters:{period:"30d",kind:"all"}} as any);
const sec=(id:string)=>report.sections.find(s=>s.id===id)!;
assert.deepEqual(sec("official").metrics.map(m=>m.value),[3,2,5,66.7]);
assert.ok(sec("remediation").rows.some(r=>r.includes("0")&&r.includes("10")&&r.includes("+10")),JSON.stringify(sec("remediation")));
assert.ok(buildReportExportRows(report,{period:"30d",kind:"all"} as any).flat().includes("+10"));
const profileB=buildLearnerProfile({userId:"B",examAttempts:attempts.filter(a=>a.userId==="B")} as any);
assert.equal(profileB.summary.officialCount,2);assert.equal(profileB.summary.officialPassed,1);
assert.equal(profileB.retests[0].baselineScore,0);assert.equal(profileB.retests[0].score,10);assert.equal(profileB.retests[0].delta,10);
const src=(p:string)=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
assert.ok(src("src/components/admin/QuestionBankPanel.tsx").includes("getQuestionBankPage"));
assert.ok(src("src/components/AdminPanel.tsx").includes("examReadOnly"));
assert.ok(!src("src/services/examService.ts").includes("cdsLegacyService.getExamHistory()"));
assert.ok(src("src/services/apiClient.ts").includes("assessment_exam_\"+examTransition[2]"));
// Learner exam stuck-loading / QB warning regression: shared timed bank
// list, no blanking loaded list, race-guarded QB panel, Date-object window.
assert.ok(src("src/services/examService.ts").includes("sharedBankList"));
assert.ok(src("src/services/examService.ts").includes("BANK_LIST_TIMEOUT_MS"));
assert.ok(src("src/components/OfficialExam.tsx").includes("examsPropKey"));
assert.ok(!src("src/components/OfficialExam.tsx").includes("!exam.bankId && examInLearnerAudience"));
assert.ok(src("src/components/admin/QuestionBankPanel.tsx").includes("loadSeq"));
assert.ok(src("docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs").includes("qbTimeMs_(exam.StartDate)"));
assert.ok(src("docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs").includes("qbTimeMs_(view.startDate)"));

// ---- BUG-B3-04 integrated: source selection, plan/source/evidence/retest
// linkage, Quality/Profile/Report B 0 -> 10 (+10), no overwrite, no dup ----
const dupAttempts=[...attempts,
 {id:"bx",ResultID:"result_b1",examId:"e1",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T08:00:00+07:00"},
 {id:"b3",examId:"e2",userId:"B",assessmentType:"official",status:"graded",score:4,submittedAt:"2026-12-26T10:00:00+07:00",remediationAssignmentId:"remB",baselineAttemptId:"result_b1"},
 {id:"b4",examId:"e1",userId:"B",assessmentType:"official",status:"graded",score:9,submittedAt:"2026-12-26T11:00:00+07:00"}];
// Source candidates: only B's graded official non-retest attempts; the alias
// twin (score 10) and retest/mock rows never become or overwrite the source.
const cand=remediationSourceCandidates({learnerId:"B",topicId:"t1",examAttempts:dupAttempts,exams:[{id:"e1",title:"Official",assessmentType:"official",topicIds:["t1"]},{id:"e2",title:"Retest",assessmentType:"official",topicIds:["t1"]}]});
assert.deepEqual(cand.map(c=>[c.attemptId,c.score]),[["b4",9],["b1",0]]);
const evNone=remediationEvidenceFor({learnerId:"B",topics:[{id:"t1",title:"T"}],progress:[],quizAttempts:[{id:"q1",userId:"B",topicId:"t1",score:2,status:"submitted",submittedAt:"2026-12-26T07:00:00+07:00"}],examAttempts:dupAttempts,topicId:"t1"});
assert.equal(evNone.sourceAttemptId,undefined);assert.equal(evNone.afterScore,undefined);
const evB=remediationEvidenceFor({learnerId:"B",topics:[{id:"t1",title:"T"}],progress:[],quizAttempts:[],examAttempts:dupAttempts,topicId:"t1",sourceAttemptId:"result_b1",reviewAssignmentId:"remB"});
assert.deepEqual([evB.sourceAttemptId,evB.baselineScore,evB.afterScore,evB.delta],["b1",0,10,10]);
// Comparison: earliest linked retest wins; missing-baseline retest excluded.
const cmp=selectRemediationComparison({id:"remB",sourceAttemptId:"result_b1"},attempts[1],dupAttempts);
assert.deepEqual([cmp.before?.score,cmp.after?.score,cmp.delta,cmp.historyPreserved],[0,10,10,true]);
assert.equal(selectRemediationComparison({id:"remB",sourceAttemptId:"result_b1"},attempts[1],
 [{id:"z1",userId:"B",status:"graded",score:10,remediationAssignmentId:"remB",submittedAt:"2026-12-26T09:30:00+07:00"}]).after,null);
// Report: duplicate assignment + linked plan + same-source plan collapse to
// one row; alias twin does not overwrite B 0; official stays 3/2/5.0/66.7
// (b3/b4 are extra sittings, so use the original attempt set + alias twin).
const report2=buildUnifiedReport({users,topics:[{id:"t1",title:"T"}],exams:[{id:"e1",title:"Official",assessmentType:"official",passingScore:6},{id:"e2",title:"Retest",assessmentType:"official"},{id:"eMock",title:"Mock",assessmentType:"mock"}],
 assessmentAttempts:[...attempts,{id:"bx",ResultID:"result_b1",examId:"e1",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T08:00:00+07:00"}],
 assignmentItems:[
  {id:"remB",assignedToUserId:"B",topicId:"t1",remediation:true,sourceAttemptId:"result_b1",participantStatus:"completed",deadline:"2026-12-27T00:00:00+07:00",createdAt:"2026-12-26T08:30:00+07:00"},
  {id:"remB-dup",assignedToUserId:"B",topicId:"t1",remediation:true,sourceAttemptId:"result_b1",participantStatus:"completed",deadline:"2026-12-27T00:00:00+07:00",createdAt:"2026-12-26T08:31:00+07:00"}],
 qualityRecords:[
  {id:"planB",type:"remediation",learnerId:"B",status:"completed",createdAt:"2026-12-26T08:30:00+07:00",payload:{learnerId:"B",topicId:"t1",topicTitle:"T",sourceAttemptId:"result_b1",baselineScore:0,reviewAssignmentId:"remB",retestAttemptId:"b2",afterScore:10,dueDate:"2026-12-27"}},
  {id:"planB2",type:"remediation",learnerId:"B",status:"planned",createdAt:"2026-12-26T08:32:00+07:00",payload:{learnerId:"B",topicId:"t1",topicTitle:"T",sourceAttemptId:"result_b1",baselineScore:0,dueDate:"2026-12-27"}}],
 analyticsEvents:[],centralizedSessions:[],auditLogs:[],now:new Date("2026-12-27T10:00:00+07:00"),filters:{period:"30d",kind:"all"}} as any);
const sec2=(id:string)=>report2.sections.find(s=>s.id===id)!;
assert.equal(sec2("remediation").rows.length,1,JSON.stringify(sec2("remediation")));
assert.ok(sec2("remediation").rows[0].includes("0")&&sec2("remediation").rows[0].includes("10")&&sec2("remediation").rows[0].includes("+10"));
assert.equal(sec2("remediation").metrics[0].value,1);
// Profile: plan + task = one remediation; one retest 0 -> 10 (+10).
const profile2=buildLearnerProfile({userId:"B",examAttempts:dupAttempts.filter(a=>a.userId==="B"),
 assignments:[{id:"remB",assignedToUserId:"B",topicId:"t1",remediation:true,sourceAttemptId:"result_b1",participantStatus:"completed"}],
 qualityRecords:[{id:"planB",type:"remediation",learnerId:"B",status:"in_progress",payload:{learnerId:"B",topicId:"t1",topicTitle:"T",sourceAttemptId:"result_b1",reviewAssignmentId:"remB"}}]} as any);
assert.equal(profile2.remediation.length,1,JSON.stringify(profile2.remediation));
assert.equal(profile2.remediation[0].status,"completed");
assert.equal(profile2.retests.length,1,JSON.stringify(profile2.retests));
assert.deepEqual([profile2.retests[0].baselineScore,profile2.retests[0].score,profile2.retests[0].delta],[0,10,10]);
// Quality store: dup source (any status), prefilled retest, linkage
// overwrite and completion without linked retest all rejected.
const officer={id:"off1",role:"political_officer",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế",
 subjectDirectory:[{id:"B",fullName:"B",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"}]};
const store=new MemoryQualityStore();
const planPayload={learnerId:"B",topicId:"t1",topicTitle:"T",reason:"r",action:"a",dueDate:"2026-12-30",status:"planned",
 sourceAttemptId:"result_b1",baselineAttemptId:"result_b1",baselineScore:0};
assert.throws(()=>store.upsert(officer,{id:"p0",type:"remediation",learnerId:"B",status:"planned",payload:{...planPayload,retestAttemptId:"b2",afterScore:10}}),/chưa có lượt kiểm tra lại/);
const savedPlan=store.upsert(officer,{id:"planB",type:"remediation",learnerId:"B",status:"planned",payload:planPayload}).record;
assert.throws(()=>store.upsert(officer,{id:"planB2",type:"remediation",learnerId:"B",status:"planned",payload:planPayload}),/không tạo trùng/);
const linked=store.upsert(officer,{id:"planB",type:"remediation",learnerId:"B",status:"in_progress",payload:{...savedPlan.payload,status:"in_progress",reviewAssignmentId:"remB"}},1).record;
assert.throws(()=>store.upsert(officer,{id:"planB",type:"remediation",learnerId:"B",status:"in_progress",payload:{...linked.payload,sourceAttemptId:"b4",baselineAttemptId:"b4",baselineScore:9}},2),/Không ghi đè/);
assert.throws(()=>store.upsert(officer,{id:"planB",type:"remediation",learnerId:"B",status:"completed",payload:{...linked.payload,status:"completed",completionEvidence:"x"}},2),/kiểm tra lại/);
const donePlan=store.upsert(officer,{id:"planB",type:"remediation",learnerId:"B",status:"completed",payload:{...linked.payload,status:"completed",completionEvidence:"Kiểm tra lại 10/10",retestAttemptId:"b2",afterScore:10}},2).record;
assert.equal(donePlan.status,"completed");
assert.throws(()=>store.upsert(officer,{id:"planB3",type:"remediation",learnerId:"B",status:"planned",payload:planPayload}),/không tạo trùng/);
// UI + GS TEST wiring mirrors.
assert.ok(src("src/components/PoliticalEducationQualityCenter.tsx").includes('id="remediation-source"'));
assert.ok(src("src/components/PoliticalEducationQualityCenter.tsx").includes("result?.assignment?.id"));
assert.ok(src("docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs").includes("'reviewAssignmentId','retestAttemptId','afterScore','completionEvidence'"));
assert.ok(src("docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs").includes("REMEDIATION_LINK_IMMUTABLE"));
console.log("BUG-B3-04 integrated PASS");
console.log("WP03 B3 remediation PASS");
