// Nhiệm vụ nghị quyết đã gỡ khỏi UI/luồng CDS: ghi mới bị FEATURE_REMOVED,
// dữ liệu lịch sử chỉ còn đọc/migration và không tính vào qualityCounts.
// resolutionLearning helpers remain covered as historical-data logic only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as cdsV2 from "../src/utils/cdsV2.ts";
import { MemoryQualityStore, qualityCounts } from "../src/utils/educationQualityRecords.ts";
import { resolutionAudience, resolutionApplicable, resolutionEvidenceSufficient, resolutionStats } from "../src/utils/resolutionLearning.ts";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => unknown) => { try { fn(); } catch (e: any) { return e.code || e.message; } return "NO_THROW"; };

check("historical audience helper still classifies existing data", () => {
  assert.equal(resolutionApplicable({ id: "a", isPartyMember: true }), true);
  assert.equal(resolutionApplicable({ id: "a", position: "Bí thư chi bộ" }), true);
  assert.equal(resolutionApplicable({ id: "a", role: "political_officer" }), true);
  assert.equal(resolutionAudience({ id: "a", role: "member" }).state, "unknown");
  assert.equal(resolutionAudience({ id: "a", role: "member", isPartyMember: false }).state, "ineligible");
  assert.equal(resolutionAudience({ id: "a", isPartyMember: true, forceStatus: "left_force" }).state, "ineligible");
  assert.equal(resolutionEvidenceSufficient({ actionPlan: "Nghiên cứu", evidence: "Biên bản" }), true);
  assert.equal(resolutionEvidenceSufficient({ actionPlan: "Nghiên cứu" }), false);
});

const unit = "Ban CHQS xã Yên Thế";
const dir = [
  { id: "o1", unit, organizationName: unit, role: "political_officer" },
  { id: "p1", unit, organizationName: unit, role: "member", isPartyMember: true },
  { id: "p2", unit, organizationName: unit, role: "leader", position: "Chỉ huy trưởng" },
  { id: "u1", unit, organizationName: unit, role: "member" },
];
const officer = { id: "o1", role: "political_officer", organizationName: unit, subjectDirectory: dir };
const p1 = { id: "p1", role: "member", organizationName: unit, subjectDirectory: dir };
const u1 = { id: "u1", role: "member", organizationName: unit, subjectDirectory: dir };
const planPayload = {
  title: "Kế hoạch học tập nghị quyết lịch sử", basis: "Quy định 19", approver: "Cấp trên",
  audience: "Đảng viên, cán bộ", program: "Nghiên cứu nghị quyết",
  startsAt: "2025-01-01T08:00:00.000Z", endsAt: "2025-12-31T08:00:00.000Z",
  evidenceRef: "Quyết định phê duyệt",
};
const task = (id: string, learnerId: string, extra: any = {}) => ({
  id, type: "resolution_task", learnerId, status: "assigned",
  payload: { learnerId, title: "Nghị quyết lịch sử", basis: "Nghị quyết số 01; Quy định 19",
    planId: "plan-history", dueDate: "2025-02-01", ...extra },
});

const store = new MemoryQualityStore({ now: "2026-01-01T08:00:00.000Z" });

check("new plan/resolution writes are FEATURE_REMOVED for manager and learner", () => {
  assert.equal(code(() => store.upsert(officer, { id: "plan-new", type: "plan", status: "approved", payload: planPayload })), "FEATURE_REMOVED");
  assert.equal(code(() => store.upsert(officer, task("r-new", "p1"))), "FEATURE_REMOVED");
  assert.equal(code(() => store.upsert(p1, task("r-self", "p1"))), "FEATURE_REMOVED");
  assert.equal(code(() => store.upsert(officer, task("r-unknown", "u1"))), "FEATURE_REMOVED");
});

const migrated = store.migrate(officer, "batch-lich-su-resolution", [
  { id: "plan-history", type: "plan", status: "approved", payload: planPayload },
  task("r-history", "p1"),
  task("r-history-2", "p2"),
]);
check("historical migration succeeds and remains readable in scope", () => {
  assert.deepEqual([migrated.created, migrated.errors.length], [3, 0]);
  assert.ok(store.list(officer).some(r => r.id === "plan-history"));
  assert.ok(store.list(officer).some(r => r.id === "r-history"));
  assert.ok(store.list(p1).some(r => r.id === "r-history"), "người nhận vẫn đọc được nhiệm vụ lịch sử của mình");
  assert.ok(!store.list(u1).some(r => r.id === "r-history"), "người học khác không đọc được nhiệm vụ lịch sử của p1");
});

check("historical resolution cannot be submitted/confirmed through normal write", () => {
  const current = [...store.records.values()].find(r => r.id === "r-history")!;
  assert.equal(code(() => store.upsert(p1, { id: "r-history", type: "resolution_task", learnerId: "p1",
    status: "in_progress", payload: { ...current.payload, actionPlan: "Hành động", evidence: "Biên bản" } },
    current.version)), "FEATURE_REMOVED");
  assert.equal(code(() => store.upsert(officer, { id: "r-history", type: "resolution_task", learnerId: "p1",
    status: "completed", payload: { ...current.payload, reviewNote: "Đã rà soát" } },
    current.version)), "FEATURE_REMOVED");
  assert.equal(code(() => store.upsert(officer, { id: "plan-history", type: "plan", status: "closed",
    payload: planPayload }, 1)), "FEATURE_REMOVED");
});

check("qualityCounts excludes historical plan/resolution entirely", () => {
  const counts = qualityCounts([...store.records.values()]);
  assert.equal(counts.total, 0);
  assert.equal(counts.byType.plan, undefined);
  assert.equal(counts.byType.resolution_task, undefined);
  assert.ok(!("resolution" in counts), "không còn thống kê resolution trong qualityCounts");
  // Helper lịch sử vẫn tính đúng trên dữ liệu cũ khi được gọi riêng.
  const stats = resolutionStats([...store.records.values(),
    { id: "r-legacy-completed", type: "resolution_task", learnerId: "p2", status: "completed",
      payload: { title: "Nghị quyết cũ", planId: "plan-history", dueDate: "2025-01-01",
        actionPlan: "Nghiên cứu", evidence: "Biên bản", reviewNote: "Đã rà soát" } }],
    "2026-03-01T00:00:00.000Z");
  assert.equal(stats.total, 3);
  assert.equal(stats.completed, 1);
});

check("UI/nav/cdsV2 no longer expose resolution feature", () => {
  assert.ok(!("resolutionApplicable" in cdsV2), "cdsV2 không export resolutionApplicable");
  assert.deepEqual(cdsV2.adminNav, ["Tổng quan", "Tổ chức giáo dục", "Kiểm tra", "Người học", "Chất lượng", "Báo cáo", "Quản trị"]);
  const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
  for (const needle of ["resolutionApplicable", "resolutionStats", "resolution_task", "Nhiệm vụ nghị quyết", "admin-plan"])
    assert.ok(!ui.includes(needle), `CdsV2Center còn ${needle}`);
});

check("Apps Script mirrors block new writes and exclude historical counts", () => {
  for (const path of ["../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs",
                      "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"]) {
    const gs = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.ok(gs.includes("FEATURE_REMOVED") && gs.includes("['plan','resolution_task']"), `${path}: thiếu guard FEATURE_REMOVED`);
    assert.ok(!gs.includes("resolution:resolutionStats_(records)"), `${path}: counts còn resolution`);
    assert.match(gs, /qualityCounts_[\s\S]{0,600}\['plan','resolution_task'\]/, `${path}: qualityCounts_ chưa lọc plan/resolution_task`);
  }
});

console.log(`WP03 RESOLUTION-REMOVED PASS ${passed}/${passed}`);
