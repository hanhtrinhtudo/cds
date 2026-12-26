import assert from "node:assert/strict";
import fs from "node:fs";
import {officialSummary} from "../src/utils/assessment.ts";
import {isVerifiedTestPreview} from "../src/config/previewBackend.ts";
import {buildUnifiedReport,buildReportExportRows} from "../src/services/reportService.ts";
import {buildLearnerProfile} from "../src/utils/learnerProfile.ts";
const attempts=[
 {id:"a1",examId:"e1",userId:"A",assessmentType:"official",status:"graded",score:5,submittedAt:"2026-12-26T08:00:00+07:00"},
 {id:"b1",ResultID:"result_b1",examId:"e1",userId:"B",assessmentType:"official",status:"graded",score:0,submittedAt:"2026-12-26T08:00:00+07:00"},
 {id:"b2",examId:"e2",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00",remediationAssignmentId:"remB",baselineAttemptId:"result_b1"},
 {id:"m1",examId:"e1",userId:"B",assessmentType:"mock",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00"},
 {id:"b2",examId:"e2",userId:"B",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-12-26T09:00:00+07:00"}];
const sum=officialSummary(attempts);assert.deepEqual([sum.count,sum.people,sum.average,sum.passed,sum.passRate],[3,2,5,2,2/3*100]);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:"verified-test"}),true);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"production",VITE_BACKEND_ISOLATION:"verified-test"}),false);
assert.equal(isVerifiedTestPreview({VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:""}),false);
const users=[{id:"A",fullName:"A",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"},{id:"B",fullName:"B",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"}];
const report=buildUnifiedReport({users,topics:[{id:"t1",title:"T"}],exams:[{id:"e1",title:"Official",assessmentType:"official",passingScore:6},{id:"e2",title:"Retest",assessmentType:"official"}],assessmentAttempts:attempts,assignmentItems:[{id:"remB",assignedToUserId:"B",topicId:"t1",remediation:true,sourceAttemptId:"result_b1",participantStatus:"completed",deadline:"2026-12-27T00:00:00+07:00",createdAt:"2026-12-26T08:30:00+07:00"}],qualityRecords:[],analyticsEvents:[],centralizedSessions:[],auditLogs:[],now:new Date("2026-12-27T10:00:00+07:00"),filters:{period:"30d",kind:"all"}} as any);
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
console.log("WP03 B3 remediation PASS");
