import assert from "node:assert/strict";import fs from "node:fs";import {DEFAULT_ORGANIZATIONS} from "../src/services/organizationService";import {completionEvidence,participationRate} from "../src/utils/learningParticipation";import {completionCheck,pickReflection,reflectionRecordId} from "../src/utils/learnerHome";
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
for(const f of ["docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"]){const s=fs.readFileSync(f,"utf8");assert.match(s,/ORG_YENTHE.*ORG_BCHQS_BN/);assert.match(s,/reflectionApproved/);assert.match(s,/qualitySameUnit_/);assert.match(s,/LockService/);assert.match(s,/payload\.history=JSON\.stringify\(hist\)/);}
const server=fs.readFileSync("server.ts","utf8");assert.match(server,/reflectionReviewRequired/);
console.log("WP01 PASS ORG SEC BR LC DI regression");
assert.match(fs.readFileSync("docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs","utf8"),/ORGANIZATION_TREE_/);
