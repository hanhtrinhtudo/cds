import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildReportExportRows, buildUnifiedReport } from "../src/services/reportService.ts";
import { registerCsv } from "../src/utils/cdsV2.ts";
import { buildCsv } from "../src/utils/reportExport.ts";
import { isVerifiedSyntheticHckt } from "../src/utils/wp03SyntheticFixture.ts";

const users = [
  ...Array.from({ length: 105 }, (_, i) => ({
    id: `yen-${i}`, fullName: `TEST Yên Thế ${i}`, username: `yen${i}`,
    organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile",
  })),
  { id: "hckt-1", fullName: "TEST HC-KT", username: "hckt1",
    organizationName: "Phòng HC-KT" },
];
const qualityRecords = [
  ...Array.from({ length: 105 }, (_, i) => ({
    id: `reg-yen-${i}`, type: "register", status: "open", learnerId: `yen-${i}`,
    unit: "Ban CHQS xã Yên Thế", createdAt: "2026-12-15T08:00:00+07:00",
    payload: { period: "2026-12", learnerId: `yen-${i}`, result: i === 0 ? "Đạt" : "Giỏi",
      source: "máy chủ", sourceRef: `result-yen-${i}`,
      sourceRefs: i === 0 ? JSON.stringify(["result-b-0", "result-b-10"]) : "[]",
      adjustmentBasis: i === 0 ? "TEST quyết định" : "",
      adjustmentHistory: i === 0 ? JSON.stringify([{ from: "Không đạt", to: "Đạt" }]) : "[]" },
  })),
  { id: "reg-hckt", type: "register", status: "locked", learnerId: "hckt-1",
    unit: "HC-KT", createdAt: "2026-12-15T08:00:00+07:00",
    payload: { period: "2026-12", learnerId: "hckt-1", result: "Đạt",
      source: "máy chủ", sourceRef: "result-hckt" } },
  { id: "appeal-yen", type: "inspection", status: "closed", learnerId: "yen-0",
    unit: "Ban CHQS xã Yên Thế", createdAt: "2026-12-16T08:00:00+07:00",
    payload: { kind: "appeal", period: "2026-12", learnerId: "yen-0",
      basis: "TEST đơn", linkedRef: "result-b-0", outcome: "Giữ nguyên",
      decisionBasis: "TEST biên bản" } },
  { id: "phuc-tra-yen", type: "inspection", status: "closed",
    unit: "Ban CHQS xã Yên Thế", createdAt: "2026-12-16T08:00:00+07:00",
    payload: { kind: "inspection", period: "2026-12", basis: "TEST kế hoạch",
      linkedRef: "reg-yen-0", outcome: "Khớp", decisionBasis: "TEST biên bản" } },
];
const reportFor = (unitName: string) => buildUnifiedReport({
  users, qualityRecords,
  filters: { period: "custom", customFrom: "2026-12-01", customTo: "2026-12-31",
    kind: "register_inspection", unitName },
  sources: { quality: { state: "ok" } },
  now: new Date("2026-12-27T12:00:00+07:00"),
});
const metric = (report: any, label: string) =>
  report.sections[0].metrics.find((m: any) => m.label === label)?.value;

const yen = reportFor("Ban CHQS xã Yên Thế");
assert.equal(metric(yen, "Bản ghi sổ đăng ký"), 105, ">100 register rows are not truncated");
assert.equal(metric(yen, "Đơn vị/kỳ đã khóa sổ"), 0, "HC-KT lock does not enter Yên Thế");
assert.equal(metric(yen, "Hồ sơ đã đóng"), 2);
assert.equal(yen.sections[0].rows.filter((r: string[]) => r[0] === "Sổ đăng ký kết quả").length, 105);

const hckt = reportFor("Phòng HC-KT");
assert.equal(metric(hckt, "Bản ghi sổ đăng ký"), 1);
assert.equal(metric(hckt, "Đơn vị/kỳ đã khóa sổ"), 1);
assert.equal(metric(hckt, "Hồ sơ kiểm tra lại / phúc khảo / phúc tra"), 0);
assert.match(hckt.scopeLabel, /Phòng HC-KT/);

const all = reportFor("__all__");
assert.equal(metric(all, "Bản ghi sổ đăng ký"), 106);
assert.equal(metric(all, "Đơn vị/kỳ đã khóa sổ"), 1, "one unit-period, not locked learner count");
assert.equal(metric(all, "Hồ sơ đã đóng"), 2);
const reportCsv = buildCsv(buildReportExportRows(all,
  { period: "custom", customFrom: "2026-12-01", customTo: "2026-12-31",
    kind: "register_inspection", unitName: "__all__" }));
assert.match(reportCsv, /Tất cả đơn vị được cấp quyền/);
assert.match(reportCsv, /Phòng HC-KT · tháng 12\/2026/);
assert.match(reportCsv, /TEST Yên Thế 104/);
assert.ok(!reportCsv.includes("�"), "CSV has no replacement-character mojibake");

const csv = registerCsv(qualityRecords.filter((r) => r.type === "register").map((r: any) => ({
  ...r.payload,
  learnerName: users.find((u) => u.id === r.learnerId)?.fullName,
  status: r.status === "locked" ? "Đã khóa kỳ" : "Đang mở",
})));
assert.equal(csv.split("\n").length, 107, "register CSV keeps header + all 106 rows");
assert.match(csv, /result-b-0/);
assert.match(csv, /result-b-10/);
assert.match(csv, /Đã khóa kỳ/);
assert.match(csv, /TEST quyết định/);

const failed = buildUnifiedReport({ users, qualityRecords: [],
  filters: { period: "custom", customFrom: "2026-12-01", customTo: "2026-12-31",
    kind: "register_inspection", unitName: "Phòng HC-KT" },
  sources: { quality: { state: "error", message: "load failed" } } });
assert.equal(failed.sections[0].state, "error");
assert.ok(failed.sections[0].metrics.every((m: any) => m.value === null),
  "load error never becomes zero");

// Live HC-KT fixture: existing synthetic learner moved via Admin UI, so no
// TEST-WP03-B4/twp03b4 marker. Linkage must verify it; any mismatch refuses
// before the verifier resets a password.
const hcktFixture = {
  user: { id: "u-hckt", username: "phase01synthetic", fullName: "Học viên kiểm thử",
    role: "member", organizationName: "Phòng HC-KT" },
  register: { type: "register", status: "locked", learnerId: "u-hckt",
    payload: { period: "2026-12", learnerId: "u-hckt", sourceRef: "result-hckt-live" } },
  result: { ResultID: "result-hckt-live", AttemptID: "attempt-hckt-live",
    UserID: "u-hckt", ExamID: "exam_1798353191420" },
  duplicateExamIds: ["exam_1798353191420", "exam_1798353196977"],
};
assert.equal(isVerifiedSyntheticHckt(hcktFixture), true,
  "unmarked HC-KT fixture verifies by locked register + result + exam linkage");
for (const broken of [
  { ...hcktFixture, user: { ...hcktFixture.user, organizationName: "Ban CHQS xã Yên Thế" } },
  { ...hcktFixture, user: { ...hcktFixture.user, role: "admin" } },
  { ...hcktFixture, user: { ...hcktFixture.user, username: "" } },
  { ...hcktFixture, register: { ...hcktFixture.register, status: "open" } },
  { ...hcktFixture, register: { ...hcktFixture.register, learnerId: "someone-else" } },
  { ...hcktFixture, result: { ...hcktFixture.result, UserID: "someone-else" } },
  { ...hcktFixture, result: { ...hcktFixture.result, ResultID: "other-result" } },
  { ...hcktFixture, result: { ...hcktFixture.result, ExamID: "exam-other" } },
]) assert.equal(isVerifiedSyntheticHckt(broken), false,
  "HC-KT linkage mismatch must refuse synthetic verification");
assert.equal(isVerifiedSyntheticHckt({ ...hcktFixture,
  user: { ...hcktFixture.user, username: "twp03b4hckt202612" } }), true,
  "deterministic synthetic username still verifies");

const verifier = readFileSync(new URL("../src/components/Wp03BrowserVerifier.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const api = readFileSync(new URL("../src/services/apiClient.ts", import.meta.url), "utf8");
const admin = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
assert.match(app, /deploy-preview-4--cdspct\.netlify\.app/);
assert.match(app, /wp03_verify/);
assert.match(api, /legacyTestPreviewAction/);
assert.match(api, /TEST_PREVIEW_REQUIRED/);
assert.match(verifier, /admin_reset_password/);
assert.match(verifier, /REFLECTION_SELF_REVIEW_FORBIDDEN/);
assert.match(verifier, /10 concurrent same-operation/);
assert.match(verifier, /quality_records_migrate/);
assert.ok(!verifier.includes("CDS_WP03_TEST_ADMIN_PASSWORD"),
  "browser verifier does not depend on credential env vars");
assert.match(admin, /Đơn vị \(sổ\/phúc tra\)/);
assert.match(admin, /Tất cả đơn vị được cấp quyền/);

console.log("WP03 BROWSER VERIFIER + REG04 UNIT FILTER PASS");
