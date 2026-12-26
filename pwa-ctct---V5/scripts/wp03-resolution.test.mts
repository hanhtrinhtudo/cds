import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore, qualityCounts } from "../src/utils/educationQualityRecords.ts";
import { resolutionAudience, resolutionApplicable, resolutionEvidenceSufficient, resolutionStats } from "../src/utils/resolutionLearning.ts";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => unknown) => { try { fn(); } catch (e: any) { return e.code || e.message; } return "NO_THROW"; };

// RES-01: đối tượng Quy định 19 chỉ từ dữ liệu hiện hữu; chưa rõ => unknown.
check("RES-01 eligible from existing party/cadre data", () => {
  assert.equal(resolutionApplicable({ id: "a", isPartyMember: true }), true);
  assert.equal(resolutionApplicable({ id: "a", position: "Đảng viên" }), true);
  assert.equal(resolutionApplicable({ id: "a", position: "Bí thư chi bộ" }), true);
  assert.equal(resolutionApplicable({ id: "a", role: "political_officer" }), true);
  assert.equal(resolutionApplicable({ id: "a", role: "leader" }), true);
  assert.equal(resolutionApplicable({ id: "a", position: "Thôn đội trưởng" }), true);
  assert.equal(resolutionApplicable({ id: "a", militiaCategory: "ban_chqs_standing" }), true);
});
check("RES-01 unknown/ineligible fail closed", () => {
  assert.equal(resolutionAudience({ id: "a", role: "member" }).state, "unknown");
  assert.equal(resolutionAudience({ id: "a", role: "instructor" }).state, "unknown");
  assert.equal(resolutionAudience(null).state, "unknown");
  assert.equal(resolutionAudience({ id: "a", isPartyMember: false, position: "Đảng viên" }).state, "unknown");
  assert.equal(resolutionAudience({ id: "a", role: "member", isPartyMember: false }).state, "ineligible");
  assert.equal(resolutionAudience({ id: "a", isPartyMember: true, forceStatus: "left_force" }).state, "ineligible");
});

const unit = "Ban CHQS xã Yên Thế";
const dir = [
  { id: "o1", unit, organizationName: unit, role: "political_officer" },
  { id: "i1", unit, organizationName: unit, role: "instructor" },
  { id: "p1", unit, organizationName: unit, role: "member", isPartyMember: true },
  { id: "p2", unit, organizationName: unit, role: "leader", position: "Chỉ huy trưởng" },
  { id: "u1", unit, organizationName: unit, role: "member" },
  { id: "u2", unit, organizationName: unit, role: "member", isPartyMember: false },
];
const officer = { id: "o1", role: "political_officer", organizationName: unit, subjectDirectory: dir };
const instructor = { id: "i1", role: "instructor", organizationName: unit, subjectDirectory: dir };
const p1 = { id: "p1", role: "member", organizationName: unit, subjectDirectory: dir };
const store = new MemoryQualityStore({ now: "2026-01-01T08:00:00.000Z" });
store.upsert(officer, { id: "plan1", type: "plan", status: "approved", payload: {
  title: "Kế hoạch học tập nghị quyết", basis: "Quy định 19", approver: "Cấp trên",
  audience: "Đảng viên, cán bộ", program: "Nghiên cứu nghị quyết", startsAt: "2026-01-01T08:00:00.000Z",
  endsAt: "2026-12-31T08:00:00.000Z", evidenceRef: "Quyết định phê duyệt" } });
store.upsert(officer, { id: "plan-draft", type: "plan", status: "draft", payload: {
  title: "Kế hoạch nháp", basis: "Quy định 19", approver: "Cấp trên" } });
const task = (id: string, learnerId: string, extra: any = {}) => ({ id, type: "resolution_task", learnerId,
  status: "assigned", payload: { learnerId, title: "Nghị quyết về nhiệm vụ quốc phòng địa phương",
    basis: "Nghị quyết số 01; Quy định 19", planId: "plan1", dueDate: "2026-02-01", ...extra } });

// RES-02: căn cứ + liên kết kế hoạch đã phê duyệt + hạn; đúng đối tượng.
check("RES-02 assignment guards", () => {
  assert.equal(code(() => store.upsert(officer, task("r-unknown", "u1"))), "RESOLUTION_AUDIENCE_UNKNOWN");
  assert.equal(code(() => store.upsert(officer, task("r-out", "u2"))), "RESOLUTION_SCOPE");
  assert.equal(code(() => store.upsert(officer, task("r-noplan", "p1", { planId: "" }))), "MISSING_FIELD");
  assert.equal(code(() => store.upsert(officer, task("r-draftplan", "p1", { planId: "plan-draft" }))), "PLAN_NOT_APPROVED");
  assert.equal(code(() => store.upsert(officer, task("r-past", "p1", { dueDate: "2025-12-31" }))), "RESOLUTION_DUE_INVALID");
  assert.equal(code(() => store.upsert(p1, task("r-selfassign", "p1"))), "FORBIDDEN");
});
const assigned = store.upsert(officer, task("r1", "p1")).record;
check("RES-02 assigned with server audience basis + history", () => {
  assert.equal(assigned.status, "assigned");
  assert.deepEqual(JSON.parse(String(assigned.payload.audienceBasis)), ["party_member"]);
  assert.equal(JSON.parse(String(assigned.payload.history))[0].action, "assigned");
});

// RES-04 idempotent: cùng ID và khác ID nhưng cùng nội dung đang mở.
check("RES-04 idempotent assignment", () => {
  const retry = store.upsert(officer, task("r1", "p1"));
  assert.equal(retry.idempotent, true); assert.equal(retry.record.version, assigned.version);
  const twin = store.upsert(officer, task("r1-twin", "p1"));
  assert.equal(twin.idempotent, true); assert.equal(twin.record.id, "r1");
  assert.equal(code(() => store.upsert(officer, task("r1-dup", "p1", { dueDate: "2026-03-01" }))), "RESOLUTION_TASK_DUPLICATE");
});

// RES-03: người học nộp kế hoạch hành động + minh chứng; không tự xác nhận.
check("RES-03 learner submission guards", () => {
  assert.equal(code(() => store.upsert(p1, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "in_progress", payload: { ...assigned.payload } }, assigned.version)), "RESOLUTION_ACTION_PLAN_REQUIRED");
  assert.equal(code(() => store.upsert(p1, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...assigned.payload, actionPlan: "Kế hoạch", evidence: "Biên bản" } },
    assigned.version)), "INVALID_TRANSITION");
});
const submitted = store.upsert(p1, { id: "r1", type: "resolution_task", learnerId: "p1", status: "in_progress",
  payload: { ...assigned.payload, actionPlan: "Nghiên cứu, liên hệ nhiệm vụ tại thôn, báo cáo chi bộ",
    evidence: "Bản thu hoạch và biên bản sinh hoạt chi bộ" } }, assigned.version).record;
check("RES-03 evidence submitted, history kept", () => {
  assert.equal(submitted.status, "in_progress");
  assert.equal(resolutionEvidenceSufficient(submitted.payload), true);
  assert.match(String(submitted.payload.history), /evidence_submitted/);
  assert.equal(code(() => store.upsert(p1, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...submitted.payload, reviewNote: "Tự xác nhận" } }, submitted.version)), "FORBIDDEN");
});

// RES-04: rà soát chỉ xác nhận khi đủ minh chứng + kết luận rà soát.
const assigned2 = store.upsert(officer, task("r2", "p2")).record;
const p2 = { id: "p2", role: "leader", organizationName: unit, subjectDirectory: dir };
const partial = store.upsert(p2, { id: "r2", type: "resolution_task", learnerId: "p2", status: "in_progress",
  payload: { ...assigned2.payload, actionPlan: "Kế hoạch hành động của chỉ huy trưởng" } }, assigned2.version).record;
check("RES-04 confirm only when sufficient", () => {
  assert.equal(code(() => store.upsert(officer, { id: "r2", type: "resolution_task", learnerId: "p2",
    status: "completed", payload: { ...partial.payload, reviewNote: "Đã rà soát" } }, partial.version)),
    "RESOLUTION_EVIDENCE_INSUFFICIENT");
  assert.equal(code(() => store.upsert(officer, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...submitted.payload } }, submitted.version)), "RESOLUTION_REVIEW_REQUIRED");
  assert.equal(code(() => store.upsert(instructor, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...submitted.payload, reviewNote: "Đủ minh chứng" } }, submitted.version)), "FORBIDDEN");
});
const completed = store.upsert(officer, { id: "r1", type: "resolution_task", learnerId: "p1", status: "completed",
  payload: { ...submitted.payload, reviewNote: "Minh chứng đủ, đối chiếu kế hoạch plan1" } }, submitted.version).record;
check("RES-04 confirmed + immutable + idempotent retry", () => {
  assert.equal(completed.status, "completed");
  assert.equal(completed.payload.reviewedBy, "o1");
  const retry = store.upsert(officer, { id: "r1", type: "resolution_task", learnerId: "p1", status: "completed",
    payload: { ...completed.payload } }, submitted.version);
  assert.equal(retry.idempotent, true); assert.equal(retry.record.version, completed.version);
  assert.equal(code(() => store.upsert(officer, { id: "r1", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...completed.payload, evidence: "Sửa minh chứng" } }, completed.version)),
    "RESOLUTION_COMPLETED_IMMUTABLE");
});

// RES-04 stats: nhiệm vụ duy nhất, hoàn thành thiếu minh chứng tách riêng.
check("RES-04 stats exact, no double count", () => {
  const legacy = { id: "r-legacy", type: "resolution_task", learnerId: "p2", status: "completed",
    payload: { title: "Nghị quyết cũ", planId: "plan1", dueDate: "2025-01-01" }, updatedAt: "2025-01-02" };
  const st = resolutionStats([...store.records.values(), legacy, { ...completed, id: "r1-copy" }], "2026-03-01T00:00:00.000Z");
  assert.equal(st.total, 3); assert.equal(st.completed, 1); assert.equal(st.completedUnverified, 1);
  assert.equal(st.inProgress, 1); assert.equal(st.overdue, 1);
  assert.equal(st.uniqueLearners, 2); assert.equal(st.completedLearners, 1);
  assert.equal(st.completionRate, 33.3);
  assert.equal(qualityCounts([...store.records.values()]).resolution.completed, 1);
  assert.equal(resolutionStats([]).completionRate, null);
});

// Apps Script TEST mirror: cùng phân loại/thống kê và mã lỗi.
check("RES Apps Script TEST mirror parity", () => {
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  for (const needle of ["resolutionAudience_", "resolutionStats_", "RESOLUTION_AUDIENCE_UNKNOWN",
    "RESOLUTION_EVIDENCE_INSUFFICIENT", "RESOLUTION_TASK_DUPLICATE", "resolution:resolutionStats_(records)"])
    assert.ok(gs.includes(needle), `Apps Script TEST missing ${needle}`);
  const start = gs.indexOf("function resolutionFold_");
  const end = gs.indexOf("function qualityCounts_");
  const helpers = new Function(`${gs.slice(start, end)}; return {resolutionAudience_, resolutionStats_};`)();
  assert.equal(helpers.resolutionAudience_({ id: "a", role: "member" }).state, "unknown");
  assert.equal(helpers.resolutionAudience_({ id: "a", role: "leader" }).state, "eligible");
  assert.equal(helpers.resolutionStats_([...store.records.values()]).completed, 1);
  const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
  assert.ok(ui.includes("resolutionApplicable(u)") && ui.includes("resolutionStats(rows)"));
});

console.log(`WP03 RESOLUTION PASS ${passed}/${passed}`);
