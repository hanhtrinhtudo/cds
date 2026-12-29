import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildUnifiedReport, attemptInReportScope } from "../src/services/reportService.ts";
import { mergeExamHistory } from "../src/utils/examHistoryRestore.ts";
import { officialSummary, mockAttempts, officialAttempts, last30DaysWindow } from "../src/utils/assessment.ts";

// WP-06: Báo cáo phải dùng cùng nguồn kết quả Admin với Kiểm tra/Hồ sơ/
// Chất lượng (examAttempts = getExamHistory gồm getAdminExamResults),
// không còn nguồn cũ /api/exams/:id/results thiếu kỳ ngân hàng.
const adminPanel = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
assert.ok(adminPanel.includes("examService.getAdminExamResults()"), "Báo cáo truy vấn getAdminExamResults");
assert.ok(adminPanel.includes("mergeExamHistory(fresh, examAttempts)"), "Báo cáo gộp dedupe attemptId với examAttempts chung");
assert.ok(!/apiClient\.get\(`\/api\/exams\//.test(adminPanel), "Báo cáo không còn gọi nguồn kết quả cũ theo kỳ");

const now = new Date("2026-12-29T10:00:00+07:00");
const users = [
  { id: "u1", fullName: "Người học A", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" },
  { id: "u2", fullName: "Người đã ra khỏi lực lượng B", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT02", militiaCategory: "on_site", forceStatus: "left_force" },
  { id: "dept", fullName: "Cán bộ phòng", organizationName: "Phòng Chính trị" },
];
const exams = [
  { id: "TEST-WP06", bankId: "TEST-WP06", title: "TEST WP06 Kiem tra synthetic", assessmentType: "official" },
  { id: "mock1", bankId: "mock1", title: "Thi thử synthetic", assessmentType: "mock" },
  { id: "hckt", bankId: "hckt", title: "Kỳ đã khóa sổ HC-KT", assessmentType: "official" },
];
const at = (id: string, examId: string, userId: string, score: number, extra: any = {}) => ({
  id, examId, userId, score, status: "submitted", gradedByBackend: true,
  submittedAt: "2026-12-28T08:00:00+07:00", startedAt: "2026-12-28T08:00:00+07:00",
  assessmentType: examId === "mock1" ? "mock" : "official", ...extra,
});
// Nguồn Admin mới (getAdminExamResults) + examAttempts đã tải: trùng
// attemptId giữa hai nguồn, gốc + kiểm tra lại, thi thử, người ra khỏi
// lực lượng còn trong danh bạ, người ra khỏi lực lượng không còn danh
// bạ, kỳ khóa sổ, và người ngoài phạm vi.
const fresh = [
  at("orig1", "TEST-WP06", "u1", 4, { kind: "original" }),
  at("retake1", "TEST-WP06", "u1", 8, { kind: "retake", baselineAttemptId: "orig1" }),
  at("mock-a", "mock1", "u1", 10),
  at("left1", "TEST-WP06", "u2", 6, { forceStatus: "left_force", retakeEligible: false }),
  at("left2", "TEST-WP06", "gone", 10, { forceStatus: "left_force", unit: "Ban CHQS xã Yên Thế", userName: "Đã ra khỏi lực lượng (giữ lịch sử)" }),
  at("locked1", "hckt", "u1", 10),
  at("dept1", "TEST-WP06", "dept", 10),
];
const loaded = [at("orig1", "TEST-WP06", "u1", 4, { kind: "original" }), at("mock-a", "mock1", "u1", 10)];
const merged = mergeExamHistory(fresh as any, loaded as any);
assert.equal(merged.length, 7, "dedupe attemptId giữa nguồn Admin mới và examAttempts, không nhân bản");
assert.equal(merged.find(a => a.id === "orig1")?.score, 4, "kết quả gốc giữ nguyên");
assert.equal((merged.find(a => a.id === "retake1") as any)?.baselineAttemptId, "orig1", "kiểm tra lại liên kết gốc");

// Cùng kỳ 30 ngày, cùng phạm vi: Kiểm tra (officialSummary/mockAttempts
// trên scopedAttempts) = Báo cáo = Chất lượng (officialSummary đơn vị)
// = Hồ sơ (officialAttempts theo người học).
const scoped = merged.filter(a => attemptInReportScope(a, users));
const window30 = last30DaysWindow(now);
const kiemTraOfficial = officialSummary(scoped, undefined, { exams, ...window30 });
const kiemTraMock = mockAttempts(scoped, undefined, { exams, ...window30 });
const report = buildUnifiedReport({
  users, exams, assessmentAttempts: merged, now,
  filters: { period: "30d", kind: "all" },
  sources: { official: { state: "ok" }, analytics: { state: "ok" } },
} as any);
const official = report.sections.find(s => s.id === "official")!;
const practice = report.sections.find(s => s.id === "practice")!;
assert.equal(official.metrics[0].value, kiemTraOfficial.count, "Báo cáo = Kiểm tra: lượt chính thức cùng kỳ/phạm vi");
assert.equal(official.metrics[0].value, 5, "gốc + kiểm tra lại + 2 lịch sử ra khỏi lực lượng + kỳ khóa sổ; thi thử/phòng ngoài phạm vi không cộng");
assert.equal(official.metrics[1].value, kiemTraOfficial.people, "Báo cáo = Kiểm tra: số người");
assert.equal(practice.metrics[3].value, kiemTraMock.length, "Báo cáo = Kiểm tra: lượt thi thử tách riêng");
assert.match(official.metrics[0].detail || "", /kiểm tra lại 1 lượt/, "Báo cáo nêu kiểm tra lại, gốc giữ nguyên");
assert.match(official.metrics[0].detail || "", /ra khỏi lực lượng 2 lượt/, "lịch sử ra khỏi lực lượng được bảo toàn trong Báo cáo");
const quality = officialSummary(merged, ["u1", "u2", "gone"], { exams, ...window30 });
assert.equal(quality.count, official.metrics[0].value, "Chất lượng (đơn vị) = Báo cáo cùng kỳ/phạm vi");
assert.equal(officialAttempts(merged, ["u1"], { exams, ...window30 }).length, 3, "Hồ sơ u1: gốc + kiểm tra lại + kỳ khóa sổ");
assert.equal(officialAttempts(merged, ["u2"], { exams, ...window30 }).length, 1, "Hồ sơ người ra khỏi lực lượng còn lịch sử");

// Quân số hiện tại loại người ra khỏi lực lượng, lịch sử vẫn tính ở trên.
const strength = report.activity.find(m => m.label === "Quân số thuộc phạm vi lọc")!;
assert.equal(strength.value, 1, "quân số hiện tại chỉ u1; u2 ra khỏi lực lượng không tính, dept ngoài phạm vi");

// Lọc theo kỳ khóa sổ: số liệu kỳ khóa không sai lệch, không nhân bản.
const locked = buildUnifiedReport({
  users, exams, assessmentAttempts: merged, now,
  filters: { period: "30d", kind: "official", examId: "hckt" },
  sources: { official: { state: "ok" } },
} as any);
assert.equal(locked.sections[0].metrics[0].value, 1, "kỳ đã khóa sổ giữ đúng 1 lượt");

// Lọc thôn: lịch sử không xác định thôn không bị gán bừa vào thôn.
const village = buildUnifiedReport({
  users, exams, assessmentAttempts: merged, now,
  filters: { period: "30d", kind: "official", villageId: "YT01" },
  sources: { official: { state: "ok" } },
} as any);
assert.equal(village.sections[0].metrics[0].value, 3, "thôn YT01: gốc + kiểm tra lại + kỳ khóa của u1");

console.log("wp06-report-unified: PASS (Báo cáo=Kiểm tra=Hồ sơ=Chất lượng cùng kỳ/phạm vi, dedupe, gốc+kiểm tra lại, ra khỏi lực lượng giữ lịch sử ngoài quân số hiện tại, kỳ khóa không sai lệch)");
