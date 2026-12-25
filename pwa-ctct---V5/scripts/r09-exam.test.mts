import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyOfficialScore, isOfficialPass, examAssessmentType, examAvailability, questionBankIssues, dedupeAttempts, gradeAnswers } from "../src/utils/assessment.ts";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords.ts";
import { registerCsv, inspectionKind } from "../src/utils/cdsV2.ts";

// Classification: Giỏi 8-10, Khá 6.6-<8, Đạt 5-<6.6, Không đạt <5 (not 6)
for (const [score, label] of [[8,"Giỏi"],[7.9,"Khá"],[6.6,"Khá"],[6.5,"Đạt"],[5,"Đạt"],[4.9,"Không đạt"]] as const)
  assert.equal(classifyOfficialScore(score), label);
assert.equal(isOfficialPass(5), true); assert.equal(isOfficialPass(5.9), true); assert.equal(isOfficialPass(4.9), false);
const graded = gradeAnswers([{id:"a",correctAnswers:[0]},{id:"b",correctAnswers:[1]}], {a:[0]});
assert.deepEqual([graded.correctCount, graded.wrongCount, graded.score, graded.classification], [1,0,5,"Đạt"]);

// Practice/mock vs official from every legacy mode spelling
assert.equal(examAssessmentType({bankMode:"mock"}), "mock");
for (const mode of ["exam","official","kiem_tra","kiemtra",""]) assert.equal(examAssessmentType({bankMode:mode, apiSource:"official"}), "official", mode);
assert.equal(examAssessmentType({assessmentType:"mock", bankMode:"exam"}), "mock");

// Draft/approved never active; window and archive respected
const now = Date.parse("2026-06-01T00:00:00Z");
assert.equal(examAvailability({lifecycleStatus:"draft",status:"active"}, now).status, "unavailable");
assert.equal(examAvailability({lifecycleStatus:"approved",status:"active"}, now).status, "unavailable");
assert.equal(examAvailability({lifecycleStatus:"published",status:"active",startDate:"2026-07-01T00:00:00Z",endDate:"2026-07-02T00:00:00Z"}, now).status, "scheduled");
assert.equal(examAvailability({lifecycleStatus:"published",status:"active",startDate:"2026-05-01T00:00:00Z",endDate:"2026-05-02T00:00:00Z"}, now).status, "closed");
assert.equal(examAvailability({lifecycleStatus:"published",status:"expired"}, now).status, "closed");
assert.equal(examAvailability({bankStatus:"open"}, now).status, "active");

// Question bank distinction flags, no invented metadata
assert.deepEqual(questionBankIssues({questionText:"Q",options:["A","B"],topicId:"t",lessonTitle:"Bài 1",source:"Tài liệu",versionLabel:"v1",assessmentTypes:["official"],type:"single"}), []);
const issues = questionBankIssues({questionText:"Q",options:["A","B"],topicId:"t",type:"single"});
assert.ok(issues.some(i=>i.includes("bài giảng")) && issues.some(i=>i.includes("nguồn")) && issues.some(i=>i.includes("phiên bản")) && issues.some(i=>i.includes("phân loại")));
assert.equal(dedupeAttempts([{id:"1"},{id:"1"},{id:"2"}]).length, 2);

// Register: backend-linked, no default Giỏi, duplicate refused, adjustment
// history, lock authority; inspection kinds distinct/linked/immutable/no auto change
const unit = "Ban CHQS xã Yên Thế";
const dir = [{id:"m1",unit,organizationName:unit,role:"admin"},{id:"i1",unit,organizationName:unit,role:"instructor"},{id:"u1",unit,organizationName:unit,role:"member"}];
const mgr = {id:"m1",role:"admin",organizationName:unit,subjectDirectory:dir};
const instructor = {id:"i1",role:"instructor",organizationName:unit,subjectDirectory:dir};
const store = new MemoryQualityStore({now:"2026-06-01T08:00:00.000Z",confirmedResults:[{id:"off-1",learnerId:"u1",period:"2026-06",score:5.5,result:"Đạt",source:"backend:official_exam"}]});
const reg = store.upsert(mgr,{id:"reg1",type:"register",learnerId:"u1",status:"open",payload:{learnerId:"u1",sourceRef:"off-1",result:"Giỏi"}}).record;
assert.equal(reg.payload.result, "Đạt");
assert.throws(()=>store.upsert(mgr,{id:"reg2",type:"register",learnerId:"u1",status:"open",payload:{learnerId:"u1",sourceRef:"off-1"}}),/đã được tổng hợp/);
assert.throws(()=>store.upsert(mgr,{id:"reg1",type:"register",learnerId:"u1",status:"open",payload:{...reg.payload,result:"Xuất sắc",adjustmentBasis:"QĐ 1"}},1),/thang/);
const adj = store.upsert(mgr,{id:"reg1",type:"register",learnerId:"u1",status:"open",payload:{...reg.payload,result:"Khá",adjustmentBasis:"Quyết định phúc khảo 01"}},1).record;
assert.match(String(adj.payload.adjustmentHistory),/phúc khảo/);
assert.throws(()=>store.upsert(instructor,{id:"reg1",type:"register",learnerId:"u1",status:"locked",payload:{...adj.payload}},2),/khóa kỳ/);
const locked = store.upsert(mgr,{id:"reg1",type:"register",learnerId:"u1",status:"locked",payload:{...adj.payload}},2).record;
assert.match(String(locked.payload.history),/locked/);
assert.match(registerCsv([{period:"2026-06",learnerId:"u1",learnerName:"Học viên",result:"Khá",source:"backend:official_exam",status:"Đã khóa kỳ",sourceRef:"off-1",adjustmentHistory:adj.payload.adjustmentHistory}]),/off-1/);

assert.equal(inspectionKind("retest"), "Kiểm tra lại");
assert.throws(()=>store.upsert(mgr,{id:"insp-bad",type:"inspection",status:"prepared",payload:{kind:"appeal",period:"2026-06",basis:"Đơn"}}),/liên kết/);
const insp = store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"prepared",payload:{kind:"appeal",learnerId:"u1",linkedRef:"off-1",period:"2026-06",basis:"Đơn phúc khảo"}}).record;
assert.equal(insp.learnerId, "u1"); assert.match(String(insp.payload.history),/prepared/);
assert.throws(()=>store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"submitted",payload:{...insp.payload,kind:"retest"}},1),/Không đổi loại/);
assert.throws(()=>store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"submitted",payload:{...insp.payload,outcome:"Nâng điểm"}},1),/căn cứ quyết định/);
const submitted = store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"submitted",payload:{...insp.payload}},1).record;
const closed = store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"closed",payload:{...submitted.payload,outcome:"Giữ nguyên kết quả gốc",decisionBasis:"Biên bản phúc khảo 02"}},2).record;
assert.match(String(closed.payload.history),/closed/);
assert.throws(()=>store.upsert(mgr,{id:"insp1",type:"inspection",learnerId:"u1",status:"closed",payload:{...closed.payload,outcome:"Đổi kết quả"}},3),/đã đóng/);
// Original register result untouched by inspection lifecycle
assert.equal(store.records.get("reg1")?.payload.result, "Khá");

// Source guards: no official localStorage, no 6/7 official floor in exam UI/server
const officialExam = readFileSync(new URL("../src/components/OfficialExam.tsx", import.meta.url), "utf8");
assert.ok(!officialExam.includes("score >= selectedExam.passingScore"));
assert.ok(officialExam.includes('payload.extra?.mode !== "mock"'));
const admin = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
assert.ok(admin.includes('lifecycleStatus: "draft"') && admin.includes("NGÂN HÀNG CÂU HỎI") && admin.includes("KẾT QUẢ ĐÃ GHI NHẬN"));
assert.ok(!admin.includes("useState(7)"));
const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
assert.ok(server.includes("const passed = score >= 5"));
assert.ok(!server.includes("score >= exam.passingScore"));
console.log("R09 EXAM PASS");
