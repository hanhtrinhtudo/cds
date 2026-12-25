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
