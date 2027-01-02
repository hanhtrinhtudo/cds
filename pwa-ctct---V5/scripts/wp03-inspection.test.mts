import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords.ts";
import { buildUnifiedReport } from "../src/services/reportService.ts";

// WP-03 batch 4 INS-01..04 — inspection / retest / appeal dossiers.
const unit = "Ban CHQS xã Yên Thế";
const dir = [
  { id: "officer1", fullName: "Chính trị viên", unit, organizationName: unit, role: "political_officer" },
  { id: "instr1", fullName: "Cán bộ giảng dạy", unit, organizationName: unit, role: "instructor" },
  { id: "u1", fullName: "Nguyễn Văn A", unit, organizationName: unit, role: "member", villageId: "YT01", militiaCategory: "mobile" },
  { id: "u2", fullName: "Trần Văn B", unit, organizationName: unit, role: "member", villageId: "YT02", militiaCategory: "on_site" },
];
const officer = { id: "officer1", role: "political_officer", organizationName: unit, subjectDirectory: dir };
const instructor = { id: "instr1", role: "instructor", organizationName: unit, subjectDirectory: dir };
const learner = { id: "u1", role: "member", organizationName: unit, subjectDirectory: dir };
const outsider = { id: "o9", role: "political_officer", organizationName: "Phòng Chính trị", subjectDirectory: dir };
const store = new MemoryQualityStore({
  now: "2026-12-20T08:00:00.000Z",
  confirmedResults: [
    { id: "off-u1", learnerId: "u1", period: "2026-12", score: 4, result: "Không đạt", source: "backend:official_exam" },
    { id: "off-u2", learnerId: "u2", period: "2026-12", score: 8, result: "Giỏi", source: "backend:official_exam" },
  ],
});
const appeal = (id: string, extra: any = {}) => ({
  id, type: "inspection", learnerId: "u1", status: "prepared",
  payload: { kind: "appeal", learnerId: "u1", linkedRef: "off-u1", period: "2026-12", basis: "Đơn phúc khảo của người học", ...extra },
});

// INS-01/02: selector must resolve to a backend source of this learner/period.
assert.throws(() => store.upsert(officer, appeal("bad1", { linkedRef: "" })), /liên kết kết quả/);
assert.throws(() => store.upsert(officer, appeal("bad2", { linkedRef: "", dossierRef: "HS-giấy-01" })), /không thay thế liên kết gốc/);
assert.throws(() => store.upsert(officer, appeal("bad3", { linkedRef: "không-tồn-tại" })), /không tồn tại trong dữ liệu backend/);
assert.throws(() => store.upsert(officer, appeal("bad4", { linkedRef: "off-u2" })), /không thuộc người học/);
assert.throws(() => store.upsert(officer, appeal("bad5", { period: "2026-11" })), /mâu thuẫn với kỳ/);
assert.throws(() => store.upsert(officer, appeal("bad6", { period: "12/2026" })), /năm-tháng/);
assert.throws(() => store.upsert(officer, { ...appeal("bad7"), learnerId: "ghost", payload: { ...appeal("x").payload, learnerId: "ghost" } }), /không tồn tại/);
assert.throws(() => store.upsert(learner, appeal("bad8")), /quản lý/);
assert.throws(() => store.upsert(outsider, appeal("bad9")), /quản lý|phạm vi/);
assert.throws(() => store.upsert(officer, { ...appeal("bad10"), status: "submitted" }), /không được tạo trực tiếp/);

const created = store.upsert(officer, appeal("ins-appeal")).record;
assert.equal(created.learnerId, "u1");
assert.equal(created.payload.learnerName, "Nguyễn Văn A"); // backend identity, not client text
assert.equal(created.payload.linkedType, "official_result");
assert.equal(created.payload.linkedResult, "Không đạt");
assert.equal(created.payload.linkedPeriod, "2026-12");
assert.match(String(created.payload.history), /prepared/);

// Concurrent/idempotent create: exact retry (new id or same id) is one record.
const retry = store.upsert(officer, appeal("ins-appeal-retry"));
assert.equal(retry.idempotent, true); assert.equal(retry.record.id, "ins-appeal");
assert.equal(store.upsert(officer, appeal("ins-appeal")).idempotent, true);
assert.equal([...store.records.values()].filter(r => r.type === "inspection").length, 1);
// Same learner+source, different basis is a real duplicate, not a new dossier.
assert.throws(() => store.upsert(officer, appeal("ins-dup", { basis: "Căn cứ khác" })), /cùng loại, kỳ và căn cứ/);
// Another learner with the same basis text is legitimate.
const other = store.upsert(officer, {
  id: "ins-retest-u2", type: "inspection", learnerId: "u2", status: "prepared",
  payload: { kind: "retest", learnerId: "u2", linkedRef: "off-u2", period: "2026-12", basis: "Đơn phúc khảo của người học" },
}).record;
assert.equal(other.payload.kind, "retest");

// INS-03: phúc tra carries no learner (fake learner stripped), needs
// evidence before submit, and a linked register/plan must exist in unit.
const phucTra = store.upsert(officer, {
  id: "ins-unit", type: "inspection", learnerId: "ghost", status: "prepared",
  payload: { kind: "phuc_tra", learnerId: "ghost", period: "2026-12", basis: "Kế hoạch phúc tra quý IV" },
}).record;
assert.equal(phucTra.learnerId, ""); assert.equal(phucTra.payload.learnerId, undefined);
assert.equal(phucTra.unit, unit);
assert.throws(() => store.upsert(officer, {
  id: "ins-unit", type: "inspection", status: "submitted", payload: { ...phucTra.payload },
}, 1), /minh chứng/);
assert.throws(() => store.upsert(officer, {
  id: "ins-unit-bad", type: "inspection", status: "prepared",
  payload: { kind: "inspection", period: "2026-12", basis: "Phúc tra khác", linkedRef: "off-u1", dossierRef: "HS-1" },
}), /mâu thuẫn với kỳ|không tồn tại/); // official result of a learner is not a unit dossier link target mismatch guard

// INS-04: transitions, authority, history, version, original preserved.
assert.throws(() => store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...created.payload, outcome: "Giữ nguyên", decisionBasis: "Biên bản 01" } }, 1), /Chuyển trạng thái/);
const submitted = store.upsert(instructor, { ...appeal("ins-appeal"), status: "submitted", payload: { ...created.payload } }, 1).record;
assert.equal(submitted.version, 2);
assert.throws(() => store.upsert(officer, { ...appeal("ins-appeal"), status: "submitted", payload: { ...submitted.payload, basis: "Đổi căn cứ" } }, 2), /không đổi kỳ\/căn cứ/);
assert.throws(() => store.upsert(instructor, { ...appeal("ins-appeal"), status: "closed", payload: { ...submitted.payload, outcome: "Giữ nguyên kết quả gốc", decisionBasis: "Biên bản phúc khảo 01" } }, 2), /thẩm quyền/);
assert.throws(() => store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...submitted.payload } }, 2), /kết luận xử lý/);
assert.throws(() => store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...submitted.payload, outcome: "Giữ nguyên", decisionBasis: "Biên bản 01" } }, 1), /thay đổi trên máy chủ|phiên bản/);
const closed = store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...submitted.payload, outcome: "Giữ nguyên kết quả gốc", decisionBasis: "Biên bản phúc khảo 01" } }, 2).record;
const history = JSON.parse(String(closed.payload.history));
assert.deepEqual(history.map((h: any) => h.action), ["prepared", "submitted", "closed"]);
assert.equal(history[2].by, "officer1"); assert.equal(history[2].linkedRef, "off-u1");
assert.throws(() => store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...closed.payload, outcome: "Nâng điểm" } }, 3), /đã đóng/);
// Same-status exact retry of the closed dossier stays idempotent.
assert.equal(store.upsert(officer, { ...appeal("ins-appeal"), status: "closed", payload: { ...closed.payload } }, 1).idempotent, true);

// Locked register + original result are never rewritten by a dossier.
const reg = store.upsert(officer, { id: "reg-u2", type: "register", learnerId: "u2", status: "open", payload: { learnerId: "u2", sourceRef: "off-u2", period: "2026-12" } }).record;
const locked = store.upsert(officer, { id: "reg-u2", type: "register", learnerId: "u2", status: "locked", payload: { ...reg.payload } }, 1).record;
const linkedToRegister = store.upsert(officer, {
  id: "ins-appeal-reg", type: "inspection", learnerId: "u2", status: "prepared",
  payload: { kind: "appeal", learnerId: "u2", linkedRef: "reg-u2", period: "2026-12", basis: "Phúc khảo sổ đã khóa" },
}).record;
assert.equal(linkedToRegister.payload.linkedType, "register");
// INS03-D: in a locked period, a mismatched appeal linkage must surface
// INSPECTION_SOURCE_MISMATCH (not be masked by REGISTER_LOCKED), while a
// valid dossier above may open without rewriting the locked register.
assert.throws(() => store.upsert(officer, {
  id: "ins-appeal-locked-mismatch", type: "inspection", learnerId: "u2", status: "prepared",
  payload: { kind: "appeal", learnerId: "u2", linkedRef: "off-u1", period: "2026-12", basis: "Phúc khảo sai liên kết kỳ đã khóa" },
}), /INSPECTION_SOURCE_MISMATCH|không thuộc người học/);
assert.equal(store.records.get("reg-u2")?.status, "locked");
assert.equal(store.records.get("reg-u2")?.payload.result, locked.payload.result);

// Report reflects kind/status/outcome/learner and the dossier period.
const report = buildUnifiedReport({
  users: dir, now: new Date("2026-12-25T10:00:00+07:00"),
  filters: { period: "month", kind: "register_inspection" },
  qualityRecords: [...store.records.values()].map(r => ({ ...r, createdAt: "2026-11-05T08:00:00+07:00" })),
} as any);
const section = report.sections.find(s => s.id === "register_inspection")!;
const metric = (label: string) => section.metrics.find(m => m.label === label)?.value;
assert.equal(metric("Hồ sơ kiểm tra lại / phúc khảo / phúc tra"), 4);
assert.equal(metric("Kiểm tra lại"), 1);
assert.equal(metric("Phúc khảo"), 2);
assert.equal(metric("Phúc tra"), 1);
assert.equal(metric("Hồ sơ đã đóng"), 1);
assert.equal(metric("Đã có kết luận xử lý"), 1);
assert.ok(section.rows.some(r => r.join("|").includes("Nguyễn Văn A") && r.join("|").includes("Giữ nguyên kết quả gốc")));
assert.ok(section.rows.some(r => r.join("|").includes("Phúc tra") && !r.join("|").includes("ghost")));

// E2E-04 runtime finding (2026-12-27): learner self-approving a reflection
// must be rejected explicitly, never silently downgraded to a resubmission.
const refl = store.upsert(learner, { id: "refl-self", type: "reflection", learnerId: "u1", status: "submitted",
  payload: { topicId: "topic-1", situationResponse: "Tình huống", commitment: "Cam kết" } }).record;
assert.throws(() => store.upsert(learner, { id: "refl-self", type: "reflection", learnerId: "u1",
  status: "reviewed", payload: { ...refl.payload } }, 1), /không tự duyệt/);
assert.throws(() => store.upsert(learner, { id: "refl-self", type: "reflection", learnerId: "u1",
  status: "returned", payload: { ...refl.payload } }, 1), /không tự duyệt/);
assert.equal(store.upsert(officer, { id: "refl-self", type: "reflection", learnerId: "u1",
  status: "reviewed", payload: { ...refl.payload } }, 1).record.status, "reviewed");

// Apps Script TEST mirror carries the same guards (source parity).
const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
assert.ok(!gs.includes("['register','assessment','recognition','inspection']"),
  "Apps Script period lock must exclude inspection dossiers (INS exception parity)");
assert.match(gs, /INS exception \(parity with educationQualityRecords\.ts\)/);
for (const marker of ["INSPECTION_LINK_REQUIRED", "INSPECTION_SOURCE_NOT_FOUND", "INSPECTION_SOURCE_MISMATCH",
  "INSPECTION_PERIOD_MISMATCH", "INSPECTION_OUTCOME_REQUIRED", "INSPECTION_CLOSED", "INSPECTION_DUPLICATE",
  "linkedRef", "decisionBasis", "REFLECTION_SELF_REVIEW_FORBIDDEN"]) assert.ok(gs.includes(marker), `Apps Script thiếu ${marker}`);
const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
assert.ok(ui.includes("linkedRef") && ui.includes("inspection"), "UI thiếu bộ chọn kết quả gốc");

console.log("WP03 INS-01..04 inspection checks passed.");
