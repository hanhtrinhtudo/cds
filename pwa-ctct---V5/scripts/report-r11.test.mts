import assert from "node:assert/strict";
import {
  analyticsRangeForPeriod, buildReportExportRows, buildUnifiedReport, REPORT_KIND_LABELS, reportSectionDisplayMetrics, reportSourcesForKind,
  formatReportValue, normalizeAuditRows, resolveReportPeriod, safeReportDateLabel
} from "../src/services/reportService.ts";

const now = new Date("2026-12-25T10:00:00+07:00");
// Kỳ báo cáo theo lịch
assert.equal(resolveReportPeriod({ period: "today" }, now).from.getDate(), 25);
assert.equal(resolveReportPeriod({ period: "7d" }, now).from.getDate(), 19);
assert.equal(resolveReportPeriod({ period: "month" }, now).from.getDate(), 1);
assert.equal(resolveReportPeriod({ period: "quarter" }, now).from.getMonth(), 9);
assert.equal(resolveReportPeriod({ period: "year" }, now).from.getMonth(), 0);
assert.equal(resolveReportPeriod({ period: "custom", customFrom: "2026-12-01", customTo: "2026-12-10" }, now).valid, true);
assert.equal(resolveReportPeriod({ period: "custom", customFrom: "2026-12-10", customTo: "2026-12-01" }, now).valid, false);
assert.equal(analyticsRangeForPeriod("quarter"), "all");
assert.equal(analyticsRangeForPeriod("7d"), "7d");
// 0 thật khác chưa có dữ liệu; không NaN/Invalid Date
assert.equal(formatReportValue(0), "0");
assert.equal(formatReportValue(null), "Chưa có dữ liệu");
assert.equal(formatReportValue(Number.NaN), "Chưa có dữ liệu");
assert.equal(safeReportDateLabel("không-phải-ngày"), "Chưa ghi thời gian");
assert.equal(safeReportDateLabel(""), "Chưa ghi thời gian");

const users = [
  { id: "u1", fullName: "Nguyễn Văn A", username: "a", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile" },
  { id: "u2", fullName: "Trần Văn B", username: "b", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT02", militiaCategory: "on_site" },
  { id: "dept", fullName: "Cán bộ phòng", username: "dept", organizationName: "Phòng Chính trị" }
];
const base = {
  users, topics: [{ id: "t1", title: "Chuyên đề 1" }],
  exams: [
    { id: "e1", title: "Kiểm tra chính thức", assessmentType: "official", passingScore: 5 },
    { id: "e2", title: "Thi thử", assessmentType: "mock", passingScore: 5 }
  ],
  analyticsEvents: [
    { eventId: "ev1", userId: "u1", eventType: "LOGIN", createdAt: "2026-12-24T08:00:00+07:00" },
    { eventId: "ev1", userId: "u1", eventType: "LOGIN", createdAt: "2026-12-24T08:00:00+07:00" },
    { eventId: "ev2", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 8, createdAt: "2026-12-24T09:00:00+07:00" },
    { eventId: "ev3", userId: "dept", eventType: "QUIZ_SUBMIT", score: 10, createdAt: "2026-12-24T09:00:00+07:00" },
    { eventId: "ev4", userId: "u2", eventType: "MARK_COMPLETE", createdAt: "2026-12-24T10:00:00+07:00" }
  ],
  assignmentItems: [
    { id: "a1", assignedToUserId: "u1", topicId: "t1", required: true, participantStatus: "completed", deadline: "2026-12-20T00:00:00+07:00" },
    { id: "a2", assignedToUserId: "u2", topicId: "t1", required: true, participantStatus: "overdue", deadline: "2026-12-20T00:00:00+07:00" },
    { id: "a3", assignedToUserId: "u2", topicId: "t1", required: true, participantStatus: "exempt", deadline: "2026-12-20T00:00:00+07:00" }
  ],
  qualityRecords: [
    { id: "p1", type: "plan", status: "active", createdAt: "2026-12-01T08:00:00+07:00", payload: { title: "Kế hoạch lịch sử tháng 12", startsAt: "2026-12-01T08:00:00+07:00", endsAt: "2026-12-31T08:00:00+07:00" } },
    { id: "res1", type: "resolution_task", status: "completed", learnerId: "u1", createdAt: "2026-12-04T08:00:00+07:00", payload: { learnerId: "u1", title: "Nhiệm vụ nghị quyết lịch sử", basis: "Quy định 19", planId: "p1", dueDate: "2026-12-20T08:00:00+07:00" } },
    { id: "l1", type: "lesson", status: "published", createdAt: "2026-12-02T08:00:00+07:00", updatedAt: "2026-12-03T08:00:00+07:00", payload: { title: "Bài giảng 1", planId: "p1", topicId: "t1" } },
    { id: "r1", type: "remediation", status: "in_progress", learnerId: "u2", createdAt: "2026-12-10T08:00:00+07:00", payload: { learnerId: "u2", topicId: "t1", topicTitle: "Chuyên đề 1", dueDate: "2026-12-20T08:00:00+07:00" } },
    { id: "reg1", type: "register", status: "locked", learnerId: "u1", createdAt: "2026-12-15T08:00:00+07:00", payload: { period: "2026-12", learnerId: "u1", result: "Giỏi" } },
    { id: "ins1", type: "inspection", status: "prepared", createdAt: "2026-12-16T08:00:00+07:00", payload: { kind: "inspection", period: "2026-12", basis: "Kế hoạch kiểm tra" } },
    { id: "eff1", type: "effectiveness", status: "baseline", createdAt: "2026-12-05T08:00:00+07:00", payload: { cohort: "DQ cơ động", measuredAt: "2026-12-05T08:00:00+07:00", knowledgeScore: 6, completionRate: 50 } }
  ],
  centralizedSessions: [{
    id: "s1", title: "Buổi học tập trung", topicId: "t1", startsAt: "2026-12-18T08:00:00+07:00",
    participants: [
      { id: "sp1", userId: "u1", villageId: "YT01", militiaCategory: "mobile", attendanceStatus: "present", completionStatus: "completed" },
      { id: "sp2", userId: "u2", villageId: "YT02", militiaCategory: "on_site", attendanceStatus: "absent", completionStatus: "pending" },
      { id: "sp3", userId: "u2", villageId: "YT02", militiaCategory: "on_site", attendanceStatus: "pending", completionStatus: "pending" }
    ]
  }],
  assessmentAttempts: [
    { id: "at1", examId: "e1", userId: "u1", status: "graded", score: 8.5, submittedAt: "2026-12-22T08:00:00+07:00" },
    { id: "at1", examId: "e1", userId: "u1", status: "graded", score: 8.5, submittedAt: "2026-12-22T08:00:00+07:00" },
    { id: "at2", examId: "e1", userId: "u2", status: "graded", score: 4, submittedAt: "2026-12-22T08:00:00+07:00" },
    { id: "at3", examId: "e2", userId: "u1", status: "graded", score: 10, submittedAt: "2026-12-22T09:00:00+07:00" },
    { id: "at4", examId: "e1", userId: "dept", status: "graded", score: 10, submittedAt: "2026-12-22T09:00:00+07:00" }
  ],
  auditLogs: [
    { time: "2026-12-23T08:00:00+07:00", userId: "u1", username: "a", event: "admin_set_status", detail: JSON.stringify({ username: "b", status: "active", password: "secret-value", token: "secret-token" }) },
    { time: "sai-ngày", userId: "u1", event: "login_ok", detail: "{}" }
  ],
  now
};
const report = buildUnifiedReport({ ...base, filters: { period: "month", kind: "all" } });
const section = (id: string) => report.sections.find(s => s.id === id)!;
assert.equal(report.sections.length, 9);
assert.deepEqual(report.sections.map(s => s.id),
  ["task", "practice", "official", "classification", "remediation", "centralized", "lesson_quality", "effectiveness", "register_inspection"]);
assert.ok(!("plan" in REPORT_KIND_LABELS) && !("resolution_task" in REPORT_KIND_LABELS),
  "report kinds không còn plan/resolution_task");
assert.ok(report.sections.every(s => !s.headers.some(h => /kế hoạch|nghị quyết/i.test(h))),
  "report không còn cột Kế hoạch/Nhiệm vụ nghị quyết");
assert.ok(!JSON.stringify(report.sections).includes("Kế hoạch lịch sử tháng 12")
  && !JSON.stringify(report.sections).includes("Nhiệm vụ nghị quyết lịch sử"),
  "bản ghi lịch sử plan/resolution không hiện trong báo cáo");
// Cùng dữ liệu nhưng bỏ hẳn plan/resolution lịch sử (và planId cũ trên bài
// giảng) phải cho đúng cùng số liệu: lịch sử không vỡ/không đội số báo cáo.
const withoutHistoricalPlan = buildUnifiedReport({
  ...base,
  qualityRecords: base.qualityRecords
    .filter((r: any) => !["plan", "resolution_task"].includes(r.type))
    .map((r: any) => r.type === "lesson" ? { ...r, payload: { ...r.payload, planId: undefined } } : r),
  filters: { period: "month", kind: "all" }
});
assert.deepEqual(
  { activity: report.activity, sections: report.sections, scopeLabel: report.scopeLabel },
  { activity: withoutHistoricalPlan.activity, sections: withoutHistoricalPlan.sections, scopeLabel: withoutHistoricalPlan.scopeLabel },
  "plan/resolution lịch sử không làm thay đổi số liệu báo cáo");
assert.equal(report.activity[0].value, 1); // đăng nhập đếm theo người, khử trùng sự kiện
assert.match(report.activity[0].detail || "", /1 lượt/);
assert.equal(section("task").metrics[1].value, 50); // 1/2 nhiệm vụ bắt buộc đến hạn, miễn không vào mẫu số
assert.equal(section("task").metrics[1].detail, "1/2 nhiệm vụ");
assert.equal(section("practice").metrics[0].value, 1); // không tính cán bộ phòng cấp trên
assert.equal(section("practice").metrics.find((m:any)=>m.label==="Lượt thi thử")?.value, 1); // thi thử tách riêng
assert.equal(section("official").metrics[0].value, 2); // khử trùng + không cộng thi thử/phòng
assert.equal(section("official").metrics[2].value, 6.3);
assert.equal(section("classification").metrics[0].value, 1); // Giỏi
assert.equal(section("classification").metrics[3].value, 1); // Không đạt
assert.equal(section("centralized").metrics[4].value, 50); // 1/(1 có mặt+1 vắng), chưa điểm danh không vào mẫu số
assert.equal(section("effectiveness").metrics[5].value, null); // chưa có cặp đo sau
assert.equal(section("register_inspection").metrics[0].value, 1);
assert.equal(report.audit.rows.length, 1); // nhật ký sai ngày bị loại khỏi kỳ
assert.equal(report.audit.rows[0].actor, "Nguyễn Văn A");
assert.equal(report.audit.rows[0].subject, "Trần Văn B");
assert.equal(report.audit.rows[0].action, "Đổi trạng thái tài khoản");
assert.ok(!JSON.stringify(report).includes("secret-value") && !JSON.stringify(report).includes("secret-token"));
assert.ok(!JSON.stringify(report).includes("NaN") && !JSON.stringify(report).includes("Invalid Date"));

// Lọc thôn/đối tượng/bài giảng/kỳ kiểm tra trên cùng một màn hình (không lọc kế hoạch)
const filtered = buildUnifiedReport({ ...base, filters: { period: "month", kind: "official", villageId: "YT01", category: "mobile", examId: "e1" } });
assert.equal(filtered.sections.length, 1);
assert.equal(filtered.sections[0].metrics[0].value, 1);
assert.match(filtered.scopeLabel, /Thôn Đề Nắm/);
assert.match(filtered.scopeLabel, /Dân quân cơ động/);
const byLesson = buildUnifiedReport({ ...base, filters: { period: "month", kind: "lesson_quality", lessonId: "l1" } });
assert.equal(byLesson.sections[0].metrics[0].value, 1);
assert.deepEqual(byLesson.sections[0].headers, ["Bài giảng", "Trạng thái", "Cập nhật"]);
// planId cũ còn sót trong request lọc (client cũ) không tạo lại bộ lọc/kết quả theo kế hoạch.
const stalePlanFilter = buildUnifiedReport({ ...base, filters: { period: "month", kind: "lesson_quality", lessonId: "l1", planId: "p1" } as any });
assert.deepEqual(stalePlanFilter.sections, byLesson.sections);

// Rỗng thật = 0 + empty; lỗi tải = error + null, không giả 0
const empty = buildUnifiedReport({ users, filters: { period: "today", kind: "all" }, now });
assert.equal(empty.activityState, "empty");
assert.equal(empty.activity[0].value, 0);
assert.equal(empty.sections.find(s => s.id === "official")!.state, "empty");
assert.equal(empty.sections.find(s => s.id === "official")!.metrics[2].value, null);
const failed = buildUnifiedReport({
  users, filters: { period: "today", kind: "all" }, now,
  sources: { analytics: { state: "error" }, official: { state: "error" } }
});
assert.equal(failed.activityState, "error");
assert.equal(failed.activity[0].value, null);
assert.equal(failed.sections.find(s => s.id === "official")!.state, "error");
assert.equal(failed.sections.find(s => s.id === "official")!.metrics[0].value, null);

// Xuất khớp hiển thị: tiêu đề, kỳ, phạm vi, thời gian xuất, cùng chỉ số
const rows = buildReportExportRows(report, { period: "month", kind: "all" }, now);
const flat = rows.map(r => r.join("|")).join("\n");
assert.match(flat, /Báo cáo tổng hợp giáo dục chính trị/);
assert.match(flat, /Kỳ báo cáo/);
assert.match(flat, /Phạm vi\|Ban CHQS xã Yên Thế/);
assert.match(flat, /Thời gian xuất/);
assert.match(flat, /Hoàn thành nhiệm vụ bắt buộc đến hạn\|50%/);
assert.match(flat, /Nhật ký hoạt động quản trị/);
assert.ok(!flat.includes("secret"));

// Báo cáo theo loại: chỉ tải nguồn của loại đang chọn, chỉ xuất phần đó;
// KPI trùng bảng bị bỏ khỏi hiển thị nhưng số liệu gốc/xuất giữ nguyên.
assert.deepEqual(reportSourcesForKind("official"), ["quality", "official"]);
assert.ok(!Object.keys(REPORT_KIND_LABELS).some(kind => /plan|resolution/.test(kind)),
  "không còn loại báo cáo plan/resolution để chọn nguồn");
assert.equal(reportSourcesForKind("all").length, 6);
const officialOnly = buildUnifiedReport({ ...base, filters: { period: "month", kind: "official" } });
const officialCsv = buildReportExportRows(officialOnly, { period: "month", kind: "official" }, now).flat().join("|");
assert.ok(!officialCsv.includes("Hoạt động học tập trong kỳ"), "loại riêng không xuất KPI hoạt động chung");
assert.ok(!officialCsv.includes("Nhật ký hoạt động quản trị"), "loại riêng không xuất nhật ký");
assert.match(officialCsv, /Lượt kiểm tra chính thức\|2/, "số liệu loại đang chọn giữ nguyên trong file xuất");
assert.deepEqual(reportSectionDisplayMetrics(section("classification")), [], "KPI phân loại trùng bảng bị bỏ");
assert.deepEqual(reportSectionDisplayMetrics(section("official")).map(m => m.label),
  ["Điểm chính thức trung bình", "Tỷ lệ đạt"], "chỉ giữ KPI không có trong bảng");
assert.equal(section("official").metrics.length, 4, "metrics gốc không bị cắt");

// Audit normalize độc lập: không lộ thông tin đăng nhập
const audit = normalizeAuditRows(base.auditLogs, users);
assert.ok(!JSON.stringify(audit).includes("secret"));

console.log("REPORT R11 PASS");
