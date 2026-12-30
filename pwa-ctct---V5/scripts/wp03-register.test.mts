import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords.ts";
import { buildUnifiedReport } from "../src/services/reportService.ts";
import { registerCsv } from "../src/utils/cdsV2.ts";
import { isRegisterLocked, lockedRegisterLabels, lockedRegisterUnitPeriods } from "../src/utils/registerLock.ts";

// WP-03 batch 4 REG-01..04 behavioral evidence (Express core/store + report).
const unit = "Ban CHQS xã Yên Thế";
const otherUnit = "Ban CHQS xã Khác";
const dir = [
  { id: "m1", unit, organizationName: unit, role: "admin", fullName: "Quản trị" },
  { id: "po1", unit, organizationName: unit, role: "political_officer", fullName: "Chính trị viên" },
  { id: "i1", unit, organizationName: unit, role: "instructor", fullName: "Giảng viên" },
  { id: "u1", unit, organizationName: unit, role: "member", fullName: "Học viên Một" },
  { id: "u2", unit, organizationName: unit, role: "member", fullName: "Học viên Hai" },
];
const mgr = { id: "m1", role: "admin", organizationName: unit, subjectDirectory: dir };
const officer = { id: "po1", role: "political_officer", organizationName: unit, subjectDirectory: dir };
const instructor = { id: "i1", role: "instructor", organizationName: unit, subjectDirectory: dir };
const official = (id: string, learnerId: string, score: number | null, extra: any = {}) => ({
  id, learnerId, period: "2026-12", score, result: "", source: "backend:official_exam",
  kind: "official", status: "graded", gradedByBackend: true, unit,
  submittedAt: "2026-12-10T08:00:00.000Z", ...extra,
});
const confirmed = [
  official("off-zero", "u1", 0, { aliases: ["attempt-zero"] }),
  official("off-mock", "u1", 9, { kind: "mock" }),
  official("off-practice", "u1", 9, { kind: "practice" }),
  official("off-ungraded", "u1", null, { status: "in_progress", gradedByBackend: false }),
  official("off-unknown", "u1", 9, { kind: "unknown" }),
  official("off-u2", "u2", 8),
  official("off-other-unit", "u1", 8, { unit: otherUnit }),
];
const store = new MemoryQualityStore({ now: "2026-12-15T08:00:00.000Z", confirmedResults: confirmed });
const create = (id: string, learnerId: string, sourceRef: string, payload: any = {}) =>
  store.upsert(mgr, { id, type: "register", learnerId, status: "open",
    payload: { learnerId, sourceRef, ...payload } });

// REG-01: only graded official backend attempts; real 0 is valid.
for (const bad of ["off-mock", "off-practice", "off-ungraded", "off-unknown", "missing-id"])
  assert.throws(() => create(`bad-${bad}`, "u1", bad), /chính thức|sourceRef|máy chủ/, bad);
assert.throws(() => create("bad-learner", "u1", "off-u2"), /không thuộc người học/);
assert.throws(() => create("bad-unit", "u1", "off-other-unit"), /không thuộc đơn vị/);
assert.throws(() => create("bad-period", "u1", "off-zero", { period: "2026-11" }), /mâu thuẫn/);
assert.throws(() => create("bad-period-fmt", "u1", "off-zero", { period: "12/2026" }), /YYYY-MM/);
// Assessment/recognition records are not register sources any more.
store.upsert(mgr, { id: "assess-1", type: "assessment", learnerId: "u1", status: "recorded",
  payload: { learnerId: "u1", period: "2026-12", evidence: "Biên bản", result: "Giỏi" } });
assert.throws(() => create("bad-assessment", "u1", "assess-1"), /chính thức|máy chủ/);

const reg = create("reg-u1", "u1", "attempt-zero", { result: "Giỏi", source: "nhập tay" }).record;
assert.equal(reg.payload.sourceRef, "off-zero"); // alias canonicalized
assert.equal(reg.payload.result, "Không đạt"); // 0 graded, client Giỏi discarded
assert.equal(JSON.parse(String(reg.payload.aggregate)).averageScore, 0);
assert.deepEqual(JSON.parse(String(reg.payload.sourceRefs)), ["off-zero"]);

// REG-02: alias/idempotent dedupe, including concurrent retries.
const dup = create("reg-u1-retry", "u1", "off-zero");
assert.equal(dup.idempotent, true); assert.equal(dup.record.id, "reg-u1");
const concurrent = await Promise.all([
  Promise.resolve().then(() => create("reg-u1-c1", "u1", "attempt-zero")),
  Promise.resolve().then(() => create("reg-u1-c2", "u1", "off-zero")),
]);
assert.ok(concurrent.every(r => r.record.id === "reg-u1"));
assert.equal([...store.records.values()].filter(r => r.type === "register" && r.learnerId === "u1").length, 1);

// REG-03 adjustment: authority + basis + history; source never overwritten.
assert.throws(() => store.upsert(instructor, { id: "reg-u1", type: "register", learnerId: "u1", status: "open",
  payload: { ...reg.payload, result: "Đạt", adjustmentBasis: "Quyết định 1" } }, reg.version), /thẩm quyền/);
assert.throws(() => store.upsert(officer, { id: "reg-u1", type: "register", learnerId: "u1", status: "open",
  payload: { ...reg.payload, result: "Đạt" } }, reg.version), /căn cứ/);
const adj = store.upsert(officer, { id: "reg-u1", type: "register", learnerId: "u1", status: "open",
  payload: { ...reg.payload, result: "Đạt", adjustmentBasis: "Quyết định phúc khảo 01",
    sourceRef: "off-mock", history: "[]", adjustmentHistory: "[]" } }, reg.version).record;
assert.equal(adj.payload.sourceRef, "off-zero"); // tamper restored
assert.match(String(adj.payload.adjustmentHistory), /phúc khảo 01/);
assert.match(String(adj.payload.history), /aggregated/); // history not wiped
assert.equal(confirmed[0].score, 0); // original attempt untouched

// Retest is a separate linked attempt: re-aggregates same row, keeps the
// manual adjustment and both source attempts, never overwrites the first.
confirmed.push(official("off-retest", "u1", 10, {
  submittedAt: "2026-12-20T08:00:00.000Z", baselineAttemptId: "off-zero",
  remediationAssignmentId: "remed-1" }));
const reAgg = create("reg-u1-retest", "u1", "off-retest");
assert.equal(reAgg.record.id, "reg-u1"); assert.equal(reAgg.idempotent, false);
assert.deepEqual(JSON.parse(String(reAgg.record.payload.sourceRefs)), ["off-zero", "off-retest"]);
assert.equal(JSON.parse(String(reAgg.record.payload.aggregate)).averageScore, 5);
assert.equal(reAgg.record.payload.result, "Đạt"); // manual adjustment preserved
assert.match(String(reAgg.record.payload.aggregate), /baselineAttemptId/);
assert.equal(confirmed[0].score, 0);

// REG-03 whole unit-period lock: second learner row, then lock both.
const reg2 = create("reg-u2", "u2", "off-u2").record;
const locked1 = store.upsert(officer, { id: "reg-u1", type: "register", learnerId: "u1",
  status: "locked", payload: { ...reAgg.record.payload } }, reAgg.record.version).record;
assert.equal(locked1.status, "locked");
// Locking the remaining row of the same unit-period stays allowed.
const locked2 = store.upsert(officer, { id: "reg-u2", type: "register", learnerId: "u2",
  status: "locked", payload: { ...reg2.payload } }, reg2.version).record;
assert.equal(locked2.status, "locked");
// Identical retry of a locked row is a read-back, not a write.
const retry = store.upsert(officer, { id: "reg-u2", type: "register", learnerId: "u2",
  status: "locked", payload: { ...locked2.payload } }, locked2.version);
assert.equal(retry.idempotent, true);
// Every period-bearing write in the locked unit-period is refused,
// including register creation with period omitted (derived from source).
confirmed.push(official("off-u2-late", "u2", 7, { submittedAt: "2026-12-21T08:00:00.000Z" }));
assert.throws(() => create("reg-late", "u2", "off-u2-late"), /đã khóa/);
assert.throws(() => store.upsert(mgr, { id: "assess-late", type: "assessment", learnerId: "u1",
  status: "recorded", payload: { learnerId: "u1", period: "2026-12", evidence: "Muộn", result: "Đạt" } }), /đã khóa/);
assert.throws(() => store.upsert(mgr, { id: "recog-late", type: "recognition", learnerId: "u1",
  status: "proposed", payload: { nomineeId: "u1", category: "Học tập", evidence: "x", period: "2026-12" } }), /đã khóa/);
assert.throws(() => store.upsert(officer, { id: "reg-u1", type: "register", learnerId: "u1",
  status: "locked", payload: { ...locked1.payload, result: "Giỏi", adjustmentBasis: "QĐ muộn" } },
  locked1.version), /đã khóa/);
// Locked rows remain readable and exportable.
const listed = store.list(mgr).filter(r => r.type === "register");
assert.equal(listed.length, 2);
assert.match(registerCsv(listed.map(r => ({ ...r.payload, learnerName: r.learnerId, status: "Đã khóa kỳ" }))), /off-zero/);

// REG-04 report/export consistency beyond 100 rows + dedupe + unit scope.
const users = Array.from({ length: 120 }, (_, i) => ({
  id: `ru${i}`, fullName: `Học viên ${i}`, organizationName: unit,
  villageId: "dong_tam", militiaCategory: "on_site" }));
const qualityRecords = users.map((u, i) => ({
  id: `rreg${i}`, type: "register", status: i < 3 ? "locked" : "open", learnerId: u.id,
  unit, createdAt: "2026-12-15T08:00:00.000Z", updatedAt: "2026-12-15T08:00:00.000Z",
  payload: { period: "2026-12", learnerId: u.id, result: "Đạt", sourceRef: `roff${i}`,
    sourceRefs: JSON.stringify([`roff${i}`]) } }));
qualityRecords.push({ ...qualityRecords[0], id: "rreg-dup", status: "open" }); // alias duplicate
qualityRecords.push({ id: "rreg-other", type: "register", status: "open", learnerId: "outsider",
  unit: otherUnit, createdAt: "2026-12-15T08:00:00.000Z", updatedAt: "2026-12-15T08:00:00.000Z",
  payload: { period: "2026-12", learnerId: "outsider", result: "Giỏi", sourceRef: "roff-x" } } as any);
const report = buildUnifiedReport({ users, qualityRecords,
  filters: { period: "quarter", kind: "register_inspection" },
  now: new Date("2026-12-27T08:00:00+07:00"),
  sources: { quality: { state: "ok" } } });
const section = report.sections.find(s => s.id === "register_inspection")!;
assert.equal(section.state, "ok");
assert.equal(section.metrics[0].value, 120);
assert.equal(section.rows.length, 120); // export rows == metric, no 100 cap
assert.equal(section.metrics[1].value, 1); // one locked period, not 3 rows
const empty = buildUnifiedReport({ users, qualityRecords: [],
  filters: { period: "month", kind: "register_inspection" },
  now: new Date("2026-12-27T08:00:00+07:00"), sources: { quality: { state: "ok" } } });
assert.equal(empty.sections[0].state, "empty"); assert.equal(empty.sections[0].metrics[0].value, 0);
const failed = buildUnifiedReport({ users, qualityRecords: [],
  filters: { period: "month", kind: "register_inspection" },
  now: new Date("2026-12-27T08:00:00+07:00"),
  sources: { quality: { state: "error", message: "Chưa tải được dữ liệu." } } });
assert.equal(failed.sections[0].state, "error"); assert.equal(failed.sections[0].metrics[0].value, null);

// Apps Script TEST source in-repo (the owner deploy copy lives outside the
// repository and must not be read here — CI has no such path) and UI guards.
for (const path of ["../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"]) {
  const gs = readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(gs, /registerResolveSource_/);
  assert.match(gs, /REGISTER_SOURCE_NOT_OFFICIAL/);
  assert.match(gs, /registerAssertPeriodOpen_/);
  assert.ok(!gs.includes("next.payload.source='backend:'+fromRecord"), "register must not aggregate assessment/recognition records");
}
const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
assert.match(ui, /resolveAttemptKind\(a\) === "official"/);
assert.match(ui, /PAGE_SIZE = 20/);
assert.match(ui, /lockedRegisterUnitPeriods/);
assert.match(ui, /isRegisterLocked\(r, lockedUnitPeriods/);
assert.ok(!/lockedPeriods\.has/.test(ui), "UI lock check must be unit+period, never period-only");
const repo = readFileSync(new URL("../src/db/repositories/educationQualityRepository.ts", import.meta.url), "utf8");
assert.match(repo, /withQualityWriteLock/);
assert.match(repo, /resolveAttemptKind\(a,exams\)/);

// REG-03 unit-aware lock (owner choice: lock Phòng HC-KT 2026-12 on TEST,
// never Yên Thế): a locked HC-KT row in the same period must not lock,
// hide, or be counted against the open Yên Thế register.
const hckt = "Phòng HC-KT";
const lockRows = [
  { id: "reg-hckt-locked", type: "register", status: "locked", learnerId: "h1",
    unit: hckt, payload: { period: "2026-12", learnerId: "h1", result: "Đạt", sourceRef: "off-h1" } },
  { id: "reg-yen-open", type: "register", status: "open", learnerId: "u1",
    unit, payload: { period: "2026-12", learnerId: "u1", result: "Đạt", sourceRef: "off-u1" } },
  { id: "reg-hckt-open-sibling", type: "register", status: "open", learnerId: "h2",
    unit: "HC-KT", payload: { period: "2026-12", learnerId: "h2", result: "Đạt", sourceRef: "off-h2" } },
];
const lockedKeys = lockedRegisterUnitPeriods(lockRows as any);
assert.equal(lockedKeys.size, 1);
assert.equal(isRegisterLocked(lockRows[1] as any, lockedKeys), false,
  "Yên Thế open row stays editable when HC-KT same period is locked");
assert.equal(isRegisterLocked(lockRows[2] as any, lockedKeys), true,
  "HC-KT alias row is inside the locked HC-KT unit-period");
assert.deepEqual(lockedRegisterLabels(lockRows as any), ["Phòng HC-KT · tháng 12/2026"]);
// Report: HC-KT locked row (even sharing learner/source alias keys with the
// Yên Thế row) is excluded before dedupe, so the Yên Thế open row survives
// and the locked count stays 0 for Yên Thế.
const unitReport = buildUnifiedReport({
  users: [...users, { id: "h1", fullName: "Học viên HC-KT", organizationName: hckt }],
  qualityRecords: [
    { id: "rreg-hckt", type: "register", status: "locked", learnerId: "ru0", unit: hckt,
      createdAt: "2026-12-15T08:00:00.000Z", updatedAt: "2026-12-16T08:00:00.000Z",
      payload: { period: "2026-12", learnerId: "ru0", result: "Giỏi", sourceRef: "roff0",
        sourceRefs: JSON.stringify(["roff0"]) } },
    { id: "rreg-yen", type: "register", status: "open", learnerId: "ru0", unit,
      createdAt: "2026-12-15T08:00:00.000Z", updatedAt: "2026-12-15T08:00:00.000Z",
      payload: { period: "2026-12", learnerId: "ru0", result: "Đạt", sourceRef: "roff0",
        sourceRefs: JSON.stringify(["roff0"]) } },
    { id: "rreg-hckt-learner", type: "register", status: "locked", learnerId: "h1", unit: hckt,
      villageId: "dong_tam", militiaCategory: "on_site",
      createdAt: "2026-12-15T08:00:00.000Z", updatedAt: "2026-12-15T08:00:00.000Z",
      payload: { period: "2026-12", learnerId: "h1", result: "Giỏi", sourceRef: "roff-h1" } },
  ],
  filters: { period: "quarter", kind: "register_inspection" },
  now: new Date("2026-12-27T08:00:00+07:00"), sources: { quality: { state: "ok" } } });
const unitSection = unitReport.sections.find(s => s.id === "register_inspection")!;
assert.equal(unitSection.metrics[0].value, 1, "only the Yên Thế register enters the Yên Thế report");
assert.equal(unitSection.metrics[1].value, 0, "locked HC-KT period is not a locked Yên Thế period");
assert.equal(unitSection.rows.length, 1);
assert.match(unitSection.rows[0][1], /Ban CHQS xã Yên Thế · tháng 12\/2026/);
assert.match(unitSection.rows[0][3], /Đang mở/);
assert.ok(!JSON.stringify(unitSection.rows).includes(hckt));

// E2E harness separate-unit lock guards (owner choice HC-KT 2026-12).
const e2e = readFileSync(new URL("./wp03-batch4-e2e-runtime.mjs", import.meta.url), "utf8");
assert.match(e2e, /SEPARATE_UNIT = "Phòng HC-KT"/);
assert.match(e2e, /SEPARATE_LOCK_PERIOD = "2026-12"/);
assert.match(e2e, /--separate-unit-lock-only/);
assert.match(e2e, /CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK/);
assert.match(e2e, /assert\.notEqual\(SEPARATE_UNIT, YEN_THE_UNIT/);
assert.match(e2e, /twp03b4hckt202612/);
assert.match(e2e, /yenTheStatusAfterLock/);
assert.ok(!/status: "locked"[^}]*YEN_THE/.test(e2e), "harness must never lock Yên Thế");

console.log("WP03 REGISTER REG-01..04 PASS");
