import assert from "node:assert/strict";import {DEFAULT_ORGANIZATIONS} from "../src/services/organizationService";import {completionEvidence,participationRate} from "../src/utils/learningParticipation";import {bestLessonQuizScore,completionCheck,deriveLessonCompleted,pickReflection,reflectionRecordId} from "../src/utils/learnerHome";
const org=(id:string)=>DEFAULT_ORGANIZATIONS.find(o=>o.organizationId===id)!;
assert.equal(org("ORG_YENTHE").parentOrganizationId,"ORG_BCHQS_BN");assert.equal(org("ORG_YENTHE").path,"ORG_QK1/ORG_BCHQS_BN/ORG_YENTHE");assert.equal(org("ORG_BCHQS_BN").canonicalName,"Bộ CHQS thành phố Bắc Ninh");assert.ok(org("ORG_PTKV3"));
const quiz=[{userId:"a",topicId:"t",status:"submitted",score:8,totalQuestions:10,correctCount:8,gradedByBackend:true}];
const refl=(status:string,user="a")=>[{type:"reflection",learnerId:user,status,payload:{topicId:"t",situationResponse:"x",commitment:"y"}}];
assert.equal(completionEvidence([],quiz,"a","t").complete,false); // BR01
assert.equal(completionEvidence(refl("submitted"),quiz,"a","t").complete,false); // BR02
assert.equal(completionEvidence(refl("returned"),quiz,"a","t").complete,false); // BR03/04
assert.equal(completionEvidence(refl("reviewed"),[],"a","t").complete,false); // BR05
assert.equal(completionEvidence(refl("reviewed"),quiz,"a","t").complete,true); // BR06
assert.equal(completionEvidence([],quiz,"a","t",{reflectionRequired:false}).complete,true); // BR07
assert.equal(completionEvidence(refl("reviewed","b"),quiz,"a","t").complete,false); // SEC04/05 evidence isolation
assert.equal(completionCheck({reflection:"submitted",hasQuiz:true,bestQuizScore:10}).complete,false);
assert.equal(completionCheck({reflection:"reviewed",hasQuiz:true,bestQuizScore:10}).complete,true);
assert.equal(reflectionRecordId("a","t","as1"),reflectionRecordId("a","t","as1")); // DI01 deterministic
assert.equal(pickReflection(refl("submitted"),"b","t"),null);
assert.deepEqual(participationRate([{id:"1",required:true,status:"completed",deadline:"2020-01-01"},{id:"1",required:true,status:"completed",deadline:"2020-01-01"}] as any),{numerator:1,denominator:1,rate:100}); // BR09/DI01
// Current reflection wins: an old reviewed version must not mask a newer
// returned/resubmitted version (BR03/BR04, LC05-LC07).
const version=(status:string,updatedAt:string,version=1,assignmentId?:string)=>({id:`r-${status}-${version}`,type:"reflection",learnerId:"a",status,version,createdAt:updatedAt,updatedAt,payload:{topicId:"t",assignmentId,situationResponse:"x",commitment:"y",submittedAt:updatedAt}});
let evidence=completionEvidence([version("reviewed","2026-12-25T01:00:00Z",1),version("returned","2026-12-25T02:00:00Z",2)],quiz,"a","t");
assert.deepEqual([evidence.reflectionStatus,evidence.reflectionApproved,evidence.complete],["returned",false,false]);
evidence=completionEvidence([version("reviewed","2026-12-25T01:00:00Z",1),version("returned","2026-12-25T02:00:00Z",2),version("submitted","2026-12-25T03:00:00Z",3)],quiz,"a","t");
assert.deepEqual([evidence.reflectionStatus,evidence.complete],["submitted",false]);
evidence=completionEvidence([version("returned","2026-12-25T02:00:00Z",2),version("submitted","2026-12-25T03:00:00Z",3),version("reviewed","2026-12-25T04:00:00Z",4)],quiz,"a","t");
assert.deepEqual([evidence.reflectionStatus,evidence.complete],["reviewed",true]);
// Equal timestamps: higher version wins; conservative tie-break never lets
// reviewed mask returned at the same version/time.
assert.equal(completionEvidence([version("reviewed","2026-12-25T01:00:00Z",1),version("returned","2026-12-25T01:00:00Z",2)],quiz,"a","t").reflectionStatus,"returned");
assert.equal(completionEvidence([version("reviewed","2026-12-25T01:00:00Z",2),version("returned","2026-12-25T01:00:00Z",2)],quiz,"a","t").complete,false);
// Exact assignment linkage beats a newer unlinked/other-assignment record.
evidence=completionEvidence([version("reviewed","2026-12-25T05:00:00Z",9),version("returned","2026-12-25T02:00:00Z",2,"as1")],quiz,"a","t",{id:"as1"});
assert.deepEqual([evidence.reflectionStatus,evidence.complete],["returned",false]);
// Organization ids/paths are unique, so repeated sync cannot create a second
// Yên Thế node under PTKV3 (ORG03/ORG07 unit evidence).
assert.equal(new Set(DEFAULT_ORGANIZATIONS.map(o=>o.organizationId)).size,DEFAULT_ORGANIZATIONS.length);
assert.equal(DEFAULT_ORGANIZATIONS.filter(o=>o.organizationId==="ORG_YENTHE").length,1);
assert.notEqual(org("ORG_YENTHE").parentOrganizationId,"ORG_PTKV3");
console.log("WP01 PASS current-reflection ORG BR LC regression (API evidence in wp01-api-integration)");
// Regression CI line 112: returned transition is current even though its
// submittedAt is older than another submitted record; history time wins.
evidence=completionEvidence([
 {id:"spoof",type:"reflection",learnerId:"a",status:"submitted",version:1,updatedAt:"2026-12-25T02:00:00Z",payload:{topicId:"t",situationResponse:"x",commitment:"y",submittedAt:"2026-12-25T02:00:00Z"}},
 {id:"main",type:"reflection",learnerId:"a",status:"returned",version:2,updatedAt:"2026-12-25T03:00:00Z",payload:{topicId:"t",situationResponse:"x",commitment:"y",submittedAt:"2026-12-25T01:00:00Z",history:JSON.stringify([{action:"returned",at:"2026-12-25T03:00:00Z"}])}}
],quiz,"a","t");
assert.deepEqual([evidence.reflectionStatus,evidence.complete],["returned",false]);

// UAT sync: material self-check 6/10 persisted as review pack (attempt was
// rejected QUESTION_NOT_FOUND) must restore in lesson, no retake needed.
const uatTopic="cds_material_1T3_nEx6UwVZ63cpAYviaSgfsBGQaWZg4",uatTitle="Xây dựng đội ngũ cán bộ đáp ứng yêu cầu nhiệm vụ của Quân đội trong tình hình mới";
const uatReview=[{sourceType:"learningQuiz",title:uatTitle,score:6,total:10,correct:6,wrong:4,skip:0}];
assert.equal(bestLessonQuizScore({attempts:[],reviews:uatReview,userId:"phase01lifecycle",topicId:uatTopic,topicTitle:uatTitle}),6);
assert.equal(deriveLessonCompleted({progressStatus:"NOT_STARTED",reflection:"reviewed",bestQuizScore:6,hasQuiz:true}),true);
assert.equal(deriveLessonCompleted({progressStatus:"NOT_STARTED",reflection:"reviewed",bestQuizScore:5,hasQuiz:true}),false);
assert.equal(bestLessonQuizScore({attempts:[{userId:"other",topicId:uatTopic,status:"submitted",score:10}],reviews:[],userId:"phase01lifecycle",topicId:uatTopic,topicTitle:uatTitle}),null);
assert.equal(bestLessonQuizScore({attempts:[],reviews:[{...uatReview[0],topicId:uatTopic,title:"khác"}],userId:"phase01lifecycle",topicId:uatTopic,topicTitle:uatTitle}),6);
console.log("PASS WP01 lesson self-check sync restore 6/10, 5/10 blocked, isolation");

// BUG-03/05/06/07 final: weak formula 11/20 not 0/9; report unique completion + lesson filter; progress merge per user.
import { buildLearnerProfile } from "../src/utils/learnerProfile";
import { buildUnifiedReport } from "../src/services/reportService";
import { mergeProgressRecords } from "../src/services/persistenceService";
import { assertCanWriteQuality, normalizeQualityRecord } from "../src/utils/educationQualityRecords";
const prof=buildLearnerProfile({userId:"u1",topics:[{id:"t1",title:"Chuyên đề",required:true}],progress:[{userId:"u1",topicId:"t1",status:"completed"}],quizAttempts:[
 {id:"a1",userId:"u1",topicId:"t1",status:"submitted",score:5,correctCount:5,wrongCount:5,totalQuestions:10,submittedAt:"2026-12-25T01:00:00Z",answers:{}},
 {id:"a2",userId:"u1",topicId:"t1",status:"submitted",score:6,correctCount:6,wrongCount:4,totalQuestions:10,submittedAt:"2026-12-25T02:00:00Z",answers:{}}],
 reviews:[{attemptId:"a1",title:"Chuyên đề",topicId:"t1",score:5,total:10,correct:5,wrong:5,skip:0,submittedAt:"2026-12-25T01:00:00Z",answers:Array.from({length:5},(_,i)=>({questionId:`q${i}`,topicTitle:"Chuyên đề",isCorrect:false}))},
 {attemptId:"a2",title:"Chuyên đề",topicId:"t1",score:6,total:10,correct:6,wrong:4,skip:0,submittedAt:"2026-12-25T02:00:00Z",answers:Array.from({length:4},(_,i)=>({questionId:`r${i}`,topicTitle:"Chuyên đề",isCorrect:false}))}]} as any);
assert.deepEqual([prof.weakTopics[0].correct,prof.weakTopics[0].total,prof.weakTopics[0].accuracyPercent],[11,20,55]);
assert.deepEqual([prof.summary.practiceCount,prof.summary.practiceAverage],[2,5.5]);
const merged=mergeProgressRecords([{id:"p1",userId:"u1",topicId:"t1",status:"COMPLETED",progressPercent:100} as any],[{id:"p2",userId:"u2",topicId:"t1",status:"IN_PROGRESS",progressPercent:10} as any]);
assert.equal(merged.length,2);
const report=buildUnifiedReport({users:[{id:"u1",fullName:"U1",villageId:"YT01",militiaCategory:"mobile",organizationName:"Ban CHQS xã Yên Thế"}],topics:[{id:"t1",title:"Chuyên đề"}],
 analyticsEvents:[1,2,3,4].map(i=>({eventId:`e${i}`,userId:"u1",eventType:"MARK_COMPLETE",resourceId:"t1",unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T03:00:00Z"})),
 filters:{period:"30d",kind:"all",lessonId:"t1",villageId:"YT01"},now:new Date("2026-12-25T12:00:00")});
assert.equal(report.activity.find(m=>m.label.includes("duy nhất"))?.value,1);
const reportOther=buildUnifiedReport({users:[{id:"u1",villageId:"YT01",militiaCategory:"mobile",organizationName:"Ban CHQS xã Yên Thế"}],
 analyticsEvents:[{eventId:"e1",userId:"u1",eventType:"MARK_COMPLETE",resourceId:"t1",createdAt:"2026-12-25T03:00:00Z"}],
 filters:{period:"30d",kind:"all",lessonId:"other"},now:new Date("2026-12-25T12:00:00")});
assert.equal(reportOther.activity.find(m=>m.label.includes("duy nhất"))?.value,0);
// Reflection duplicate guard (different id, identical content)
const actor:any={id:"u1",role:"member",unit:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"};
const first=normalizeQualityRecord(actor,{id:"r1",type:"reflection",status:"submitted",payload:{topicId:"t9",situationResponse:"x",commitment:"y"}});
const dup=normalizeQualityRecord(actor,{id:"r2",type:"reflection",status:"submitted",payload:{topicId:"t9",situationResponse:"x",commitment:"y"}});
assert.throws(()=>assertCanWriteQuality(actor,dup,undefined,{records:[first]}),/đã được ghi nhận/);
// CI phase0203 line 58: a remedial assignment on the same topic is distinct
// from the earlier reviewed unscoped reflection and must not 409.
const reviewed={...first,id:"r-reviewed",status:"reviewed"};
const remedial=normalizeQualityRecord(actor,{id:"r-remedial",type:"reflection",status:"submitted",payload:{topicId:"t9",assignmentId:"remedial-1",situationResponse:"Remedial notes",commitment:"y"}});
assert.doesNotThrow(()=>assertCanWriteQuality(actor,remedial,undefined,{records:[reviewed]}));
// Distinct session/topic are also legitimate; identical content is allowed
// only when both records carry explicit distinct assignment/session scope.
const sessionA={...first,id:"r-session-a",status:"reviewed",payload:{...first.payload,sessionId:"session-a"}};
const sessionB=normalizeQualityRecord(actor,{id:"r-session-b",type:"reflection",status:"submitted",payload:{topicId:"t9",sessionId:"session-b",situationResponse:"x",commitment:"y"}});
assert.doesNotThrow(()=>assertCanWriteQuality(actor,sessionB,undefined,{records:[sessionA]}));
const otherTopic=normalizeQualityRecord(actor,{id:"r-other-topic",type:"reflection",status:"submitted",payload:{topicId:"t10",situationResponse:"x",commitment:"y"}});
assert.doesNotThrow(()=>assertCanWriteQuality(actor,otherTopic,undefined,{records:[reviewed]}));
// BUG-06 preserved: same assignment scope cannot create a second record
// after review, and an exact-content retry that drops scope is blocked.
const reviewedAssignment={...first,id:"r-reviewed-assignment",status:"reviewed",payload:{...first.payload,assignmentId:"assignment-1"}};
const sameAssignment=normalizeQualityRecord(actor,{id:"r-same-assignment",type:"reflection",status:"submitted",payload:{topicId:"t9",assignmentId:"assignment-1",situationResponse:"different",commitment:"y"}});
assert.throws(()=>assertCanWriteQuality(actor,sameAssignment,undefined,{records:[reviewedAssignment]}),/đã được ghi nhận/);
assert.throws(()=>assertCanWriteQuality(actor,dup,undefined,{records:[reviewedAssignment]}),/đã được ghi nhận/);
console.log("PASS WP01 BUG03/05/06/07 weak 11/20, unique completion, lesson filter, per-user progress, reflection dedupe");

// Final blocker: adminLearningData reviews=4 progress=0 attempts=0 must
// derive attempts/progress so Force/Learner/Quality/Overview match Report.
import { deriveAdminLearningData } from "../src/utils/adminLearning";
import { deriveLearners } from "../src/components/admin/dashboard/dashboardUtils";
const fbTopic="cds_material_1T3_nEx6UwVZ63cpAYviaSgfsBGQaWZg4";
const fbReviews=[
 {userId:"lc",sourceType:"learningQuiz",attemptId:"lc1",title:uatTitle,score:5,total:10,correct:5,wrong:5,skip:0,submittedAt:new Date().toISOString(),answers:[]},
 {userId:"lc",sourceType:"learningQuiz",attemptId:"lc2",title:uatTitle,score:6,total:10,correct:6,wrong:4,skip:0,submittedAt:new Date().toISOString(),answers:[]},
 {userId:"o1",sourceType:"practice",attemptId:"o1a",title:"Khác",topicId:"t-other",score:7,total:10,correct:7,wrong:3,skip:0,submittedAt:new Date().toISOString(),answers:[]},
 {userId:"o2",sourceType:"practice",attemptId:"o2a",title:"Khác",topicId:"t-other",score:8,total:10,correct:8,wrong:2,skip:0,submittedAt:new Date().toISOString(),answers:[]}];
const fbQuality=[{id:"refl-lc",type:"reflection",learnerId:"lc",status:"reviewed",updatedAt:new Date().toISOString(),payload:{userId:"lc",topicId:fbTopic,situationResponse:"x",commitment:"y"}}];
const fb=deriveAdminLearningData({progress:[],quizAttempts:[],reviews:fbReviews as any,qualityRecords:fbQuality,topics:[{id:fbTopic,title:uatTitle}]});
assert.equal(fb.quizAttempts.length,4); // Quality practice = Report 4
const lcAttempts=fb.quizAttempts.filter(a=>a.userId==="lc");
assert.deepEqual([lcAttempts.length,lcAttempts.reduce((s,a)=>s+a.score,0)/lcAttempts.length],[2,5.5]);
assert.equal(lcAttempts[0].topicId,fbTopic); // legacy title match -> weak rows
assert.ok(lcAttempts.some(a=>a.wrongCount>0));
const lcProgress=fb.progress.filter(p=>p.userId==="lc"&&String(p.status)==="completed");
assert.equal(lcProgress.length,1); assert.equal(Math.round(lcProgress.length/10*100),10); // 1/10 village/category/person
// No reviewed reflection -> no invented completion; returned current blocks.
const fb2=deriveAdminLearningData({reviews:fbReviews as any,qualityRecords:[{...fbQuality[0],status:"returned"}],topics:[{id:fbTopic,title:uatTitle}]});
assert.equal(fb2.progress.filter(p=>String(p.status)==="completed").length,0);
// Overview learner list uses the same event source as the practice KPI and
// Báo cáo (valid unique scored QUIZ_SUBMIT in the selected range/scope).
// quizAttempts/progress from other scopes are NOT merged: that wrong display
// source showed a learner at 0/10 while the KPI showed 5,88/10.
const lcUser={id:"lc",fullName:"Phase01 Lifecycle Learner",email:"lc@test",role:"member",organizationName:"Ban CHQS xã Yên Thế"} as any;
const lcEvents=[
 {eventId:"quiz_lc1",userId:"lc",eventType:"QUIZ_SUBMIT",resourceId:fbTopic,score:5,createdAt:new Date().toISOString(),unit:"Ban CHQS xã Yên Thế"},
 {eventId:"quiz_lc2",userId:"lc",eventType:"QUIZ_SUBMIT",resourceId:fbTopic,score:6,createdAt:new Date().toISOString(),unit:"Ban CHQS xã Yên Thế"},
 {eventId:"quiz_lc2",userId:"lc",eventType:"QUIZ_SUBMIT",resourceId:fbTopic,score:6,createdAt:new Date().toISOString(),unit:"Ban CHQS xã Yên Thế"},
 {eventId:"done1",userId:"lc",eventType:"MARK_COMPLETE",resourceId:fbTopic,createdAt:new Date().toISOString(),unit:"Ban CHQS xã Yên Thế"},
 {eventId:"done2",userId:"lc",eventType:"MARK_COMPLETE",resourceId:fbTopic,createdAt:new Date().toISOString(),unit:"Ban CHQS xã Yên Thế"}] as any;
const learners=deriveLearners(lcEvents,[lcUser]);
assert.deepEqual([learners[0]?.averageScore,learners[0]?.scoreCount,learners[0]?.completedTopics],[5.5,2,1]);
assert.deepEqual(deriveLearners([],[lcUser]),[]); // no events -> no invented learner score/completion
console.log("PASS WP01 final blocker reviews->attempts/progress 1/10=10%, practice4, weak, overview learner from KPI event source");

// Final technical: learner weak content from server review packs only
// (no quizAttempts rows) — 5/10 + 6/10 must show 11/20, latest 4 wrong.
const profReviewsOnly=buildLearnerProfile({userId:"lc",topics:[{id:fbTopic,title:uatTitle,required:true}],quizAttempts:[],reviews:fbReviews.filter(r=>r.userId==="lc").map((r,i)=>({...r,sourceType:"learningQuiz",submittedAt:new Date(Date.now()+i*60000).toISOString()}))} as any);
assert.deepEqual([profReviewsOnly.weakTopics[0]?.correct,profReviewsOnly.weakTopics[0]?.total,profReviewsOnly.weakTopics[0]?.accuracyPercent],[11,20,55]);
assert.match(profReviewsOnly.weakTopics[0].evidence,/còn 4 câu sai chưa củng cố/);
assert.deepEqual([profReviewsOnly.summary.practiceCount,profReviewsOnly.summary.practiceAverage],[2,5.5]);
// Latest all-correct remediates: no weak topic.
const profFixed=buildLearnerProfile({userId:"lc",topics:[{id:fbTopic,title:uatTitle,required:true}],quizAttempts:[],reviews:[...fbReviews.filter(r=>r.userId==="lc"),{userId:"lc",sourceType:"learningQuiz",attemptId:"lc3",title:uatTitle,score:10,total:10,correct:10,wrong:0,skip:0,submittedAt:new Date(Date.now()+60000).toISOString(),answers:[]}]} as any);
assert.equal(profFixed.weakTopics.length,0);
// Scope labels: Overview KPI states its range, distinct from Quality all-time.
import { deriveKpis } from "../src/components/admin/dashboard/dashboardUtils";
const kpi30=deriveKpis({averageScore:5.9,quizSubmissions:4} as any,true,{}, "30d");
assert.match(String(kpi30.find(k=>k.id==="submissions")?.description),/30 ngày/);
assert.match(String(kpi30.find(k=>k.id==="averageScore")?.description),/cùng định nghĩa với Báo cáo/);
console.log("PASS WP01 final technical learner weak from reviews 11/20 + scope labels");

// Admin Tổng quan reconciliation: KPI 5,88/10 (4 scored practice attempts)
// must equal the weighted learner averages from the same events; an official
// 0/10, a mock score, a duplicate and an invalid score never enter either.
// Login/lesson labels mirror Báo cáo definitions and scope; historical
// plan totals no longer create an overview KPI.
{
  const at=new Date().toISOString();
  const ev=(eventId:string,userId:string,eventType:string,score?:number,resourceId="t1")=>({eventId,userId,eventType,resourceId,score,createdAt:at,unit:"Ban CHQS xã Yên Thế"});
  const events=[ev("quiz_a1","lc","QUIZ_SUBMIT",5),ev("quiz_a2","lc","QUIZ_SUBMIT",6),
    ev("quiz_b1","tl","QUIZ_SUBMIT",10),ev("quiz_b2","tl","QUIZ_SUBMIT",2.5),
    ev("quiz_a2","lc","QUIZ_SUBMIT",6),ev("off0","lc","OFFICIAL_SUBMIT",0),
    ev("mock9","tl","MOCK_SUBMIT",9),ev("bad","tl","QUIZ_SUBMIT",99),
    ev("login1","lc","LOGIN"),ev("login2","lc","LOGIN"),ev("login3","tl","LOGIN"),
    ev("done1","lc","MARK_COMPLETE",undefined,"t1"),ev("done2","lc","MARK_COMPLETE",undefined,"t1"),
    ev("done3","tl","MARK_COMPLETE",undefined,"t1")] as any;
  const users=[lcUser,{id:"tl",fullName:"Learner TL",email:"tl@test",role:"member",organizationName:"Ban CHQS xã Yên Thế"} as any];
  const rows=deriveLearners(events,users);
  const kpis=deriveKpis({loggedInToday:1,loginEventsToday:1,completedTopics:99} as any,true,{plansActive:1,plansTotal:3} as any,"30d",events);
  const kpiAvg=Number(kpis.find(k=>k.id==="averageScore")?.value);
  assert.equal(Math.round(kpiAvg*100)/100,5.88);
  assert.equal(kpis.find(k=>k.id==="averageScore")?.label,"Điểm ôn tập trung bình");
  assert.equal(kpis.find(k=>k.id==="submissions")?.value,4);
  assert.equal(kpis.find(k=>k.id==="submissions")?.label,"Lượt ôn tập có điểm");
  const weighted=rows.reduce((s,r)=>s+(r.averageScore||0)*(r.scoreCount||0),0)/rows.reduce((s,r)=>s+(r.scoreCount||0),0);
  assert.equal(Math.round(weighted*100)/100,5.88); // learner rows reconcile with KPI, no 0/10 leak
  assert.deepEqual(rows.map(r=>[r.userId,r.averageScore,r.scoreCount,r.completedTopics]).sort(),
    [["lc",5.5,2,1],["tl",6.25,2,1]]);
  const login=kpis.find(k=>k.id==="loggedInToday");
  assert.deepEqual([login?.label,login?.value],["Người đã đăng nhập",2]); // distinct people in range, not today-only summary
  assert.match(String(login?.description),/3 lượt đăng nhập/);
  assert.match(String(login?.description),/30 ngày qua/);
  const done=kpis.find(k=>k.id==="completedToday");
  assert.deepEqual([done?.label,done?.value],["Bài học đã hoàn thành (duy nhất)",2]); // unique, not 3 events / summary 99
  assert.match(String(done?.description),/3 sự kiện ghi nhận/);
  assert.equal(kpis.find(k=>k.id==="plans"),undefined);
  assert.ok(!kpis.some(k=>/kế hoạch|nghị quyết/i.test(`${k.label} ${k.description || ""}`)),
    "Tổng quan không còn KPI Kế hoạch/Nhiệm vụ nghị quyết dù dữ liệu lịch sử còn plansActive/plansTotal");
  // Legacy summary fallback labels state what the value actually counts.
  const legacy=deriveKpis({loggedInToday:2,loginEventsToday:9,completedTopics:7} as any,true,{},"30d");
  assert.equal(legacy.find(k=>k.id==="loggedInToday")?.label,"Người đã đăng nhập hôm nay");
  assert.equal(legacy.find(k=>k.id==="completedToday")?.label,"Sự kiện hoàn thành bài học");
  console.log("PASS Admin Tổng quan KPI/learner/Báo cáo reconciliation 5,88 + login/lesson labels, no plan KPI");
}

// BUG-08: Netlify UI env overriding netlify.toml must not strip preview backend
{
  const { resolvePreviewEnv } = await import("../src/config/previewBackend.ts");
  // WP-06 FIX-07: real pin literals live only in deploy-preview bundles;
  // unit-test the routing logic with synthetic pins.
  const pins = { testBackendUrl: "https://test-pin.example/exec",
    previewCatalogUrl: "https://catalog-pin.example/exec",
    officialExamUrl: "https://official-test-pin.example/exec", mockExamUrl: "https://mock-test-pin.example/exec" };
  const env = { VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test" };
  assert.equal(resolvePreviewEnv(env, "VITE_AUTH_MODE", pins), "legacy_apps_script");
  assert.equal(resolvePreviewEnv(env, "VITE_LEGACY_AUTH_API_URL", pins), pins.testBackendUrl);
  assert.equal(resolvePreviewEnv({ ...env, VITE_LEGACY_AUTH_API_URL: "https://prod.example/exec" }, "VITE_LEGACY_AUTH_API_URL", pins), pins.testBackendUrl);
  assert.equal(resolvePreviewEnv({}, "VITE_LEGACY_AUTH_API_URL"), "");
  console.log("BUG-08 preview env pinning: PASS");
}

// Final closure BUG-03: Overview and Report share one practice definition.
{
  const { aggregatePracticeEvents } = await import("../src/utils/practiceStats.ts");
  const ev=(userId:string,score:number,id:string,eventType="QUIZ_SUBMIT",createdAt="2026-12-25T01:00:00Z")=>({eventId:id,userId,eventType,resourceId:"t1",score,createdAt,unit:"Ban CHQS xã Yên Thế"});
  const events=[ev("lc",5,"quiz_a1"),ev("lc",6,"quiz_a2"),ev("tl",10,"quiz_b1"),ev("tl",2.5,"quiz_b2"),
    ev("lc",6,"quiz_a2"), // duplicate attempt
    ev("lc",6,"rev1","REVIEW_COMPLETE"), ev("tl",9,"mock1","MOCK_SUBMIT"), ev("tl",7.5,"off1","OFFICIAL_SUBMIT"),
    ev("lc",99,"bad1"), ev("lc",5,"login1","LOGIN")];
  const agg=aggregatePracticeEvents(events as any);
  assert.deepEqual([agg.count,Math.round((agg.average||0)*10)/10],[4,5.9]);
  assert.deepEqual([agg.byUser.get("lc")?.count,agg.byUser.get("lc")?.average],[2,5.5]);
  assert.deepEqual([agg.byUser.get("tl")?.count,agg.byUser.get("tl")?.average],[2,6.25]); // displays 6.3, no intermediate rounding
  const kpis=deriveKpis({averageScore:6.1,quizSubmissions:99} as any,true,{},"30d",events as any);
  assert.equal(Math.round(Number(kpis.find(k=>k.id==="averageScore")?.value)*10)/10,5.9);
  assert.equal(kpis.find(k=>k.id==="submissions")?.value,4);
  assert.match(String(kpis.find(k=>k.id==="averageScore")?.description),/cùng định nghĩa với Báo cáo/);
  // No data -> null/undefined, not fake zero average.
  assert.equal(aggregatePracticeEvents([]).average,null);
  const emptyKpi=deriveKpis({} as any,true,{},"today",[]);
  assert.equal(emptyKpi.find(k=>k.id==="averageScore")?.value,undefined);
  assert.equal(emptyKpi.find(k=>k.id==="submissions")?.value,0);
  // Range filters are applied by caller/backend; aggregation respects given set.
  for (const range of ["today","7d","30d"] as const) {
    const k=deriveKpis({} as any,true,{},range,events as any);
    assert.equal(k.find(x=>x.id==="submissions")?.value,4);
  }
  console.log("PASS WP01 closure BUG-03 unified practice 4 avg5.9 lc5.5 tl6.25->6.3");
}

// Independent acceptance closure: same village/category outsider must not
// leak into report/CSV; aggregates assert exact in-scope values only.
{
  const { buildUnifiedReport, buildReportExportRows, REPORT_VILLAGE_OPTIONS, REPORT_CATEGORY_OPTIONS, normalizeAuditRows } = await import("../src/services/reportService.ts");
  for (const v of REPORT_VILLAGE_OPTIONS) for (const c of REPORT_CATEGORY_OPTIONS) {
    const users=[{id:"in",fullName:"In Scope",villageId:v.value,militiaCategory:c.value,organizationName:"Ban CHQS xã Yên Thế"},
      {id:"out",fullName:"Outside Same Codes",villageId:v.value,militiaCategory:c.value,organizationName:"Phòng Chính trị"}];
    const r=buildUnifiedReport({users,topics:[],filters:{period:"30d",villageId:v.value,category:c.value}} as any);
    assert.equal(r.activity.find(m=>m.label.includes("Quân số"))?.value,1,`${v.value}/${c.value}`);
  }
  const now=new Date(); const at=new Date(now.getTime()-3600e3).toISOString();
  const users=[{id:"in",fullName:"In Scope Learner",villageId:"YT01",militiaCategory:"mobile",organizationName:"Ban CHQS xã Yên Thế"},
    {id:"out",fullName:"Outside Secret Learner",villageId:"YT01",militiaCategory:"mobile",organizationName:"Phòng Chính trị"}];
  const rep=buildUnifiedReport({now,users,topics:[{id:"t1",title:"Topic"}],filters:{period:"30d",kind:"all",villageId:"YT01",category:"mobile"},
    analyticsEvents:[
      {id:"e1",eventId:"quiz_a1",userId:"in",eventType:"QUIZ_SUBMIT",resourceId:"t1",score:6,createdAt:at},
      {id:"e2",eventId:"quiz_a2",userId:"in",eventType:"QUIZ_SUBMIT",resourceId:"t1",score:8,createdAt:at},
      {id:"e3",eventId:"quiz_out",userId:"out",eventType:"QUIZ_SUBMIT",resourceId:"t1",score:10,createdAt:at},
      {id:"e4",eventId:"complete_in",userId:"in",eventType:"MARK_COMPLETE",resourceId:"t1",createdAt:at},
      {id:"e5",eventId:"complete_out",userId:"out",eventType:"MARK_COMPLETE",resourceId:"t1",createdAt:at}],
    assignmentItems:[
      {id:"as1",assignedToUserId:"in",assignedVillageId:"YT01",assignedMilitiaCategory:"mobile",topicId:"t1",required:true,participantStatus:"completed",deadline:at,createdAt:at},
      {id:"as2",assignedToUserId:"out",assignedVillageId:"YT01",assignedMilitiaCategory:"mobile",topicId:"t1",required:true,participantStatus:"completed",deadline:at,createdAt:at}],
    assessmentAttempts:[
      {id:"off_in",userId:"in",assessmentType:"official",status:"submitted",score:7,submittedAt:at},
      {id:"off_out",userId:"out",assessmentType:"official",status:"submitted",score:10,submittedAt:at}],
    qualityRecords:[
      {id:"r_in",type:"reflection",learnerId:"in",status:"reviewed",createdAt:at,payload:{topicId:"t1"}},
      {id:"r_out",type:"reflection",learnerId:"out",status:"reviewed",createdAt:at,payload:{topicId:"t1"}}],
    auditLogs:[
      {id:"au_in",userId:"admin1",userName:"Admin One",action:"reflection_reviewed",createdAt:at,metadata:{subjectId:"in",subjectName:"In Scope Learner",unit:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile",scopeLabel:"YT01 · mobile"}},
      {id:"au_out",userId:"admin1",userName:"Admin One",action:"reflection_reviewed",createdAt:at,metadata:{subjectId:"out",subjectName:"Outside Secret Learner",unit:"Phòng Chính trị",villageId:"YT01",militiaCategory:"mobile",scopeLabel:"YT01 · mobile"}},
      {id:"au_unknown_out",userId:"admin1",userName:"Admin One",action:"reflection_reviewed",createdAt:at,metadata:{subjectId:"ghost",subjectName:"Ghost Outside",unit:"Phòng Chính trị",villageId:"YT01",militiaCategory:"mobile"}}]} as any);
  assert.equal(rep.activity.find(m=>m.label.includes("Quân số"))?.value,1);
  assert.equal(rep.activity.find(m=>m.label.includes("duy nhất"))?.value,1);
  const practice=rep.sections.find(x=>x.id==="practice")!;
  assert.equal(practice.metrics.find(m=>m.label==="Lượt nộp ôn tập")?.value,2);
  assert.equal(practice.metrics.find(m=>m.label==="Điểm ôn tập trung bình")?.value,7);
  const official=rep.sections.find(x=>x.id==="official")!;
  assert.equal(official.metrics.find(m=>m.label==="Lượt kiểm tra chính thức")?.value,1);
  assert.equal(official.metrics.find(m=>m.label==="Điểm chính thức trung bình")?.value,7);
  const csv=buildReportExportRows(rep,{period:"30d",kind:"all",villageId:"YT01",category:"mobile"} as any).flat().join("|");
  assert.ok(!csv.includes("Outside Secret Learner"));
  // SEC-10 audit: in-scope log appears, same-code outsider/unknown-unit
  // logs never appear — filtered and unfiltered, report and CSV alike.
  assert.equal(rep.audit.rows.length,1);
  assert.equal(rep.audit.rows[0].subject,"In Scope Learner");
  assert.ok(csv.includes("In Scope Learner")&&!csv.includes("Ghost Outside"));
  const repAll=buildUnifiedReport({now,users:[...users,{id:"admin1",fullName:"Admin One",organizationName:"Ban CHQS xã Yên Thế"}],topics:[],filters:{period:"30d",kind:"all"},
    auditLogs:[
      {id:"au_in",userId:"admin1",action:"reflection_reviewed",createdAt:at,metadata:{subjectId:"in"}},
      {id:"au_out",userId:"admin1",action:"reflection_reviewed",createdAt:at,metadata:{subjectId:"out"}}]} as any);
  assert.deepEqual(repAll.audit.rows.map(r=>r.subject),["In Scope Learner"]);
  const csvAll=buildReportExportRows(repAll,{period:"30d",kind:"all"} as any).flat().join("|");
  assert.ok(csvAll.includes("In Scope Learner")&&!csvAll.includes("Outside Secret Learner"));
  // DI-05 actual sync merge used by App hydration (mergeProgressRecords).
  const stale=mergeProgressRecords([{id:"p",userId:"u",topicId:"t",status:"IN_PROGRESS",progressPercent:10,updatedAt:"2026-01-01T00:00:00Z"} as any],
    [{id:"p",userId:"u",topicId:"t",status:"COMPLETED",progressPercent:100,updatedAt:"2026-01-02T00:00:00Z"} as any]);
  assert.equal(stale[0].status,"COMPLETED");
  const staleRemote=mergeProgressRecords([{id:"p",userId:"u",topicId:"t",status:"COMPLETED",progressPercent:100,updatedAt:"2026-01-02T00:00:00Z"} as any],
    [{id:"p",userId:"u",topicId:"t",status:"IN_PROGRESS",progressPercent:10,updatedAt:"2026-01-01T00:00:00Z"} as any]);
  assert.equal(staleRemote[0].status,"COMPLETED");
  // DI-09 normalization: exact actor/subject/action/time/scope, no defaults.
  const ops=["assign","reflection_submitted","reflection_returned","reflection_resubmitted","reflection_reviewed","lesson_completed"].map((a,i)=>({
    id:`a${i}`,userId:i===1||i===3||i===5?"in":"admin1",userName:i===1||i===3||i===5?"In Scope Learner":"Admin One",
    action:a,createdAt:`2026-01-0${i+1}T00:00:00Z`,metadata:{subjectId:"in",subjectName:"In Scope Learner",scopeLabel:"YT01 · mobile"}}));
  const rows=normalizeAuditRows(ops,[...users,{id:"admin1",fullName:"Admin One",organizationName:"Ban CHQS xã Yên Thế"}]);
  assert.equal(rows.length,6);
  assert.ok(rows.every(r=>r.subject==="In Scope Learner"&&r.scope.includes("Đề Nắm")&&r.time&&r.action));
  assert.equal(normalizeAuditRows([{id:"x",action:"assign",createdAt:at}],users)[0].subject,"Chưa xác định");
  console.log("PASS ORG-04 same-code outsider excluded, SEC-10 report/CSV exact aggregates, DI-05 sync merge, DI-09 audit exact/no-default");
}

// Direct UAT regression (HEAD 4d59f68): practice must not be labelled
// official, Đề Nắm practice average is 5.5 (not 8.5 from unknown-type
// attempts defaulting to official), and selecting the published lesson
// record must match material-topic evidence instead of returning 0.
{
  const users=[{id:"lc",fullName:"Lifecycle",villageId:"YT01",militiaCategory:"mobile",organizationName:"Ban CHQS xã Yên Thế"},
    {id:"tl",fullName:"Test",organizationName:"Ban CHQS xã Yên Thế"}];
  const qualityRecords=[
    {id:"lesson_pub",type:"lesson",status:"published",payload:{title:uatTitle}},
    {id:"refl_lc",type:"reflection",learnerId:"lc",status:"reviewed",payload:{userId:"lc",topicId:fbTopic,topicTitle:uatTitle}}];
  const analyticsEvents=[
    ...[1,2,3,4,5].map(i=>({eventId:`mc${i}`,userId:"lc",eventType:"MARK_COMPLETE",resourceId:fbTopic,unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T03:00:00Z"})),
    {eventId:"quiz_lc1",userId:"lc",eventType:"QUIZ_SUBMIT",resourceId:fbTopic,score:5,unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T01:00:00Z"},
    {eventId:"quiz_lc2",userId:"lc",eventType:"QUIZ_SUBMIT",resourceId:fbTopic,score:6,unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T02:00:00Z"},
    {eventId:"quiz_tl1",userId:"tl",eventType:"QUIZ_SUBMIT",resourceId:"qa1",score:10,unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T01:00:00Z"},
    {eventId:"quiz_tl2",userId:"tl",eventType:"QUIZ_SUBMIT",resourceId:"qa2",score:2.5,unit:"Ban CHQS xã Yên Thế",createdAt:"2026-12-25T02:00:00Z"}];
  // Unknown-type attempts (10 + 7) previously defaulted to official => 8.5.
  const assessmentAttempts=[10,7].map((score,i)=>({id:`unk${i}`,userId:"lc",examId:"unknown_exam",status:"submitted",score,submittedAt:"2026-12-25T04:00:00Z"}));
  const base={users,topics:[{id:fbTopic,title:uatTitle,required:true}],qualityRecords,analyticsEvents,assessmentAttempts,now:new Date("2026-12-25T12:00:00")} as any;
  const deNam=buildUnifiedReport({...base,filters:{period:"30d",kind:"all",villageId:"YT01"}});
  assert.equal(deNam.activity.find(m=>m.label.includes("duy nhất"))?.value,1);
  assert.match(String(deNam.activity.find(m=>m.label.includes("duy nhất"))?.detail),/5 sự kiện/);
  const practice=deNam.sections.find(s=>s.id==="practice")!;
  assert.deepEqual([practice.metrics.find(m=>m.label==="Lượt nộp ôn tập")?.value,practice.metrics.find(m=>m.label==="Điểm ôn tập trung bình")?.value],[2,5.5]);
  const official=deNam.sections.find(s=>s.id==="official")!;
  assert.deepEqual([official.metrics[0].value,official.metrics[2].value],[0,null]);
  const byLesson=buildUnifiedReport({...base,filters:{period:"30d",kind:"all",villageId:"YT01",lessonId:"lesson_pub"}});
  assert.equal(byLesson.activity.find(m=>m.label.includes("duy nhất"))?.value,1);
  assert.deepEqual([byLesson.sections.find(s=>s.id==="practice")!.metrics.find(m=>m.label==="Lượt nộp ôn tập")?.value,
    byLesson.sections.find(s=>s.id==="practice")!.metrics.find(m=>m.label==="Điểm ôn tập trung bình")?.value],[2,5.5]);
  const { resolvePreviewEnv } = await import("../src/config/previewBackend.ts");
  const pins = { testBackendUrl: "https://test-pin.example/exec",
    previewCatalogUrl: "https://catalog-pin.example/exec",
    officialExamUrl: "https://official-test-pin.example/exec", mockExamUrl: "https://mock-test-pin.example/exec" };
  const penv={VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:"verified-test",
    VITE_LEARNING_API_URL:"https://preview-learning.example/exec",VITE_EXAM_API_URL:"https://prod.example/exec"};
  // Catalog pinned to the verified preview deployment even when the UI
  // variable is missing (966d779 bundle) or points elsewhere/Production.
  assert.equal(resolvePreviewEnv(penv,"VITE_LEARNING_API_URL",pins),pins.previewCatalogUrl);
  assert.equal(resolvePreviewEnv({VITE_DEPLOY_CONTEXT:"deploy-preview",VITE_BACKEND_ISOLATION:"verified-test"},"VITE_MATERIALS_API_URL",pins),pins.previewCatalogUrl);
  // WP-03 EXAM-01: exam/mock route to the pinned TEST Apps Script, never Production.
  assert.equal(resolvePreviewEnv(penv,"VITE_EXAM_API_URL",pins),pins.officialExamUrl);
  assert.equal(resolvePreviewEnv(penv,"VITE_MOCK_EXAM_API_URL",pins),pins.mockExamUrl);
  assert.equal(resolvePreviewEnv({...penv,VITE_LEARNING_API_URL:"https://script.google.com/macros/s/AKfycbzqMdQxvITlXYnjDSyEsvlEqxHKbOQ0y3ldQMsz04pHOJ4itsf-s3gNQhkj6i5YYfe2/exec"},"VITE_LEARNING_API_URL",pins),pins.previewCatalogUrl);
  console.log("PASS WP01 direct UAT practice/official labels, Đề Nắm 5.5, lesson alias, preview catalog env");
}

// Lifecycle List/Quality 0/1 regression: catalog dedupes to 1 published
// lesson (record id) while completion evidence carries the materials id
// (cds_material_...) for the same title, and the mandatory denominator is
// the 10 materials lessons. Alias must canonicalise to the published id.
{
  const materials = Array.from({length:10},(_,i)=>({id:i===0?fbTopic:`cds_material_m${i}`,title:i===0?uatTitle:`Bài bắt buộc ${i+1}`,required:true}));
  const published = {id:"lesson_pub",title:uatTitle,required:true};
  const catalog = [published,...materials]; // title dedupe -> 10 mandatory
  const requiredCatalog = catalog.filter((t,i)=>catalog.findIndex(x=>x.title===t.title)===i);
  const alias = deriveAdminLearningData({progress:[],quizAttempts:[],
    reviews:fbReviews.filter(r=>r.userId==="lc") as any,
    qualityRecords:[...fbQuality,{id:"lesson_pub",type:"lesson",status:"published",payload:{title:uatTitle}}],
    topics:catalog});
  const done = alias.progress.filter(p=>p.userId==="lc"&&String(p.status)==="completed");
  assert.equal(requiredCatalog.length,10);
  assert.deepEqual(done.map(p=>p.topicId),["lesson_pub"]); // not cds_material alias
  assert.equal(Math.round(done.length/requiredCatalog.length*100),10); // 1/10=10%
  const lcA = alias.quizAttempts.filter(a=>a.userId==="lc");
  assert.deepEqual([lcA.length,lcA.reduce((s,a)=>s+a.score,0)/lcA.length],[2,5.5]);
  assert.ok(lcA.every(a=>a.topicId==="lesson_pub"));
  console.log("PASS WP01 lifecycle alias canonicalised, List/Quality 1/10=10% avg5.5");
}

// 966d779 regression: catalog fetch empty (no learning env baked) and
// published topics not yet hydrated. Legacy packs (title, no topicId) must
// still join the reviewed reflection (topicId+topicTitle): attempts get
// the materials topicId, completion derives, average is 5.5 not "--".
{
  const orphan = deriveAdminLearningData({progress:[],quizAttempts:[],
    reviews:fbReviews.filter(r=>r.userId==="lc") as any,
    qualityRecords:[{id:"refl-lc",type:"reflection",learnerId:"lc",status:"reviewed",updatedAt:new Date().toISOString(),
      payload:{userId:"lc",topicId:fbTopic,topicTitle:uatTitle,situationResponse:"x",commitment:"y"}}],
    topics:[]});
  const oa = orphan.quizAttempts.filter(a=>a.userId==="lc");
  assert.deepEqual([oa.length,oa.reduce((s,a)=>s+a.score,0)/oa.length],[2,5.5]);
  assert.ok(oa.every(a=>a.topicId===fbTopic));
  assert.deepEqual(orphan.progress.filter(p=>String(p.status)==="completed").map(p=>p.topicId),[fbTopic]);
  console.log("PASS WP01 966d779 catalog-missing evidence joins via reflection alias avg5.5");
}
