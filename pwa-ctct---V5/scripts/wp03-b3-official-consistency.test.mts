import assert from "node:assert/strict";
import fs from "node:fs";
import { last30DaysWindow, mockAttempts, officialSummary } from "../src/utils/assessment.ts";
import { buildLearnerProfile, summarizeOfficialEntries } from "../src/utils/learnerProfile.ts";
import { realEffectivenessMetrics } from "../src/utils/educationQualityRecords.ts";
import {
  attemptInReportScope, buildReportExportRows, buildUnifiedReport, formatReportValue
} from "../src/services/reportService.ts";
import { buildCsv } from "../src/utils/reportExport.ts";

// BUG-B3-03: cùng một tập kết quả phải cho cùng số chính thức 30 ngày ở
// Kiểm tra (bộ chọn + phạm vi), Chất lượng, Hồ sơ (cộng theo người) và
// Báo cáo/CSV: 3 lượt, 2 người, TB 5, đạt 66,7%, Giỏi 1 · Đạt 1 · Không đạt 1.
const now = new Date("2026-12-27T10:00:00+07:00");
const window30 = last30DaysWindow(now);
const users = [
  { id: "A", fullName: "A", role: "member", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile" },
  { id: "B", fullName: "B", role: "member", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile" },
  // Ngoài đơn vị nhưng trùng mã thôn/đối tượng: không vào phạm vi báo cáo.
  { id: "OUT", fullName: "Out", role: "member", organizationName: "Ban CHQS xã Khác", villageId: "YT01", militiaCategory: "mobile" }
];
const exams = [
  { id: "e1", bankId: "bank-e1", title: "Kiểm tra chính thức 1", assessmentType: "official" },
  { id: "e2", title: "Kiểm tra lại", assessmentType: "official" },
  { id: "e3", title: "Thi thử", assessmentType: "mock" }
];
const at = (row: any) => ({ status: "graded", gradedByBackend: true, submittedAt: "2026-12-26T08:00:00+07:00", ...row });
const attempts = [
  at({ id: "a1", examId: "e1", userId: "A", assessmentType: "official", score: 5 }),
  at({ id: "b1", ResultID: "result_b1", examId: "e1", userId: "B", assessmentType: "official", score: 0 }),
  at({ id: "b2", ResultID: "result_b2", examId: "e2", userId: "B", assessmentType: "official", score: 10, remediationAssignmentId: "remB", baselineAttemptId: "result_b1" }),
  // Trùng id và trùng alias ResultID từ nguồn thứ hai: vẫn một lượt.
  at({ id: "b2", examId: "e2", userId: "B", assessmentType: "official", score: 10 }),
  at({ id: "b2-copy", ResultID: "result_b2", examId: "e2", userId: "B", assessmentType: "official", score: 10 }),
  // Thi thử (kể cả lượt ghi official trên kỳ thi thử) tách riêng.
  at({ id: "m1", examId: "e3", userId: "B", assessmentType: "mock", score: 10 }),
  at({ id: "m2", examId: "e3", userId: "A", assessmentType: "official", score: 10 }),
  // Ôn tập / không rõ loại / chờ máy chủ xác nhận / đang làm / điểm hỏng.
  at({ id: "p1", examId: "e1", userId: "A", assessmentType: "practice", score: 10 }),
  at({ id: "r1", examId: "e1", userId: "A", assessmentType: "review", score: 10 }),
  at({ id: "u1", examId: "unknown-exam", userId: "A", score: 10 }),
  at({ id: "pend", examId: "e1", userId: "A", assessmentType: "official", score: 10, gradedByBackend: false }),
  at({ id: "prog", examId: "e1", userId: "A", assessmentType: "official", score: 10, status: "in_progress" }),
  at({ id: "null-score", examId: "e1", userId: "A", assessmentType: "official", score: null }),
  at({ id: "bad-score", examId: "e1", userId: "A", assessmentType: "official", score: 11 }),
  // Ngoài cửa sổ 30 ngày và ngoài phạm vi đơn vị.
  at({ id: "old", examId: "e1", userId: "A", assessmentType: "official", score: 10, submittedAt: "2026-11-01T08:00:00+07:00" }),
  at({ id: "out1", examId: "e1", userId: "OUT", assessmentType: "official", score: 10 })
];
const expected = { count: 3, people: 2, average: 5, passed: 2, passRate: 2 / 3 * 100 };
const expectedClass = { "Giỏi": 1, "Khá": 0, "Đạt": 1, "Không đạt": 1 };

// --- Kiểm tra (Admin): bộ chọn chung + phạm vi báo cáo ---
const scoped = attempts.filter(a => attemptInReportScope(a, users));
const examSummary = officialSummary(scoped, undefined, { exams, ...window30 });
assert.deepEqual(
  { count: examSummary.count, people: examSummary.people, average: examSummary.average, passed: examSummary.passed, passRate: examSummary.passRate },
  expected);
assert.deepEqual(examSummary.classification, expectedClass);
assert.equal(mockAttempts(scoped, undefined, { exams, ...window30 }).length, 2);

// Lọc theo kỳ (kể cả alias bankId) cho đúng tập con.
const e1 = officialSummary(scoped, undefined, { exams, examId: "bank-e1", ...window30 });
assert.deepEqual([e1.count, e1.people, e1.average, e1.passed], [2, 2, 2.5, 1]);
assert.deepEqual(e1.classification, { "Giỏi": 0, "Khá": 0, "Đạt": 1, "Không đạt": 1 });
const e2 = officialSummary(scoped, undefined, { exams, examId: "e2", ...window30 });
assert.deepEqual([e2.count, e2.people, e2.average, e2.passRate], [1, 1, 10, 100]);
assert.equal(e2.classification["Giỏi"], 1);

// --- Chất lượng: cùng bộ chọn trong kỳ đo 30 ngày ---
const quality = realEffectivenessMetrics({
  topics: [], progress: [], learnerIds: ["A", "B"], examAttempts: attempts, exams,
  periodStart: "2026-11-28", periodEnd: "2026-12-27", now
});
assert.equal(quality.knowledgeCount, 3);
assert.equal(quality.knowledgeScoreSum, 15);
assert.equal(quality.knowledgeScore, 5);

// --- Hồ sơ: 30 ngày theo từng người cộng lại khớp tổng đơn vị ---
const profileA = buildLearnerProfile({ userId: "A", examAttempts: attempts, exams, generatedAt: now.toISOString() } as any);
const profileB = buildLearnerProfile({ userId: "B", examAttempts: attempts, exams, generatedAt: now.toISOString() } as any);
assert.deepEqual(
  [profileA.summary.officialLast30Days.count, profileA.summary.officialLast30Days.average, profileA.summary.officialLast30Days.passRate],
  [1, 5, 100]);
assert.deepEqual(
  [profileB.summary.officialLast30Days.count, profileB.summary.officialLast30Days.average, profileB.summary.officialLast30Days.passRate],
  [2, 5, 50]);
assert.equal(profileA.summary.officialLast30Days.count + profileB.summary.officialLast30Days.count, expected.count);
for (const label of ["Giỏi", "Khá", "Đạt", "Không đạt"] as const) {
  assert.equal(
    profileA.summary.officialLast30Days.classification[label] + profileB.summary.officialLast30Days.classification[label],
    expectedClass[label], label);
}
// Thi thử của A nằm ở mục thi thử, không vào chính thức; lọc kỳ trong hồ sơ.
assert.equal(profileA.summary.mockCount, 1);
assert.equal(summarizeOfficialEntries(profileB.officialResults, { examId: "e1", ...window30 }).count, 1);
assert.equal(summarizeOfficialEntries(profileB.officialResults, { examId: "e2", ...window30 }).classification["Giỏi"], 1);

// --- Báo cáo 30 ngày ---
const reportInput = {
  users, topics: [], exams, assessmentAttempts: attempts,
  analyticsEvents: [], assignmentItems: [], qualityRecords: [],
  centralizedSessions: [], auditLogs: [], now
};
const report = buildUnifiedReport({ ...reportInput, filters: { period: "30d", kind: "all" } } as any);
const section = (r: any, id: string) => r.sections.find((s: any) => s.id === id);
assert.deepEqual(section(report, "official").metrics.map((m: any) => m.value), [3, 2, 5, 66.7]);
assert.deepEqual(section(report, "classification").metrics.map((m: any) => m.value), [1, 0, 1, 1]);
// Thi thử tách riêng ở mục ôn tập/thi thử, không cộng vào chính thức.
assert.equal(section(report, "practice").metrics.find((m:any)=>m.label==="Lượt thi thử")?.value, 2);
assert.equal(section(report, "practice").metrics.find((m:any)=>m.label==="Điểm thi thử trung bình")?.value, 10);

// Lọc kỳ trong Báo cáo khớp bộ chọn dùng chung.
const reportE1 = buildUnifiedReport({ ...reportInput, filters: { period: "30d", kind: "all", examId: "e1" } } as any);
assert.deepEqual(section(reportE1, "official").metrics.map((m: any) => m.value), [2, 2, 2.5, 50]);
assert.deepEqual(section(reportE1, "classification").metrics.map((m: any) => m.value), [0, 0, 1, 1]);
const reportE2 = buildUnifiedReport({ ...reportInput, filters: { period: "30d", kind: "all", examId: "e2" } } as any);
assert.deepEqual(section(reportE2, "official").metrics.map((m: any) => m.value), [1, 1, 10, 100]);

// --- CSV khớp đúng số đang hiển thị ---
const csvRows = buildReportExportRows(report, { period: "30d", kind: "all" } as any, now);
for (const s of report.sections) {
  for (const m of s.metrics) {
    assert.ok(csvRows.some(row => row[0] === m.label && row[1] === formatReportValue(m.value, m.suffix || "")),
      `CSV thiếu/khác UI: ${s.id}/${m.label}`);
  }
}
assert.ok(csvRows.some(row => row[0] === "Tỷ lệ đạt" && row[1] === "66,7%"));
assert.ok(buildCsv(csvRows).includes('"66,7%"'));

// --- Lỗi tải không giả thành 0 ---
const failed = buildUnifiedReport({
  ...reportInput, filters: { period: "30d", kind: "all" },
  sources: { official: { state: "error" } }
} as any);
assert.equal(section(failed, "official").state, "error");
assert.ok(section(failed, "official").metrics.every((m: any) => m.value === null));
assert.ok(section(failed, "classification").metrics.every((m: any) => m.value === null));
// Số thi thử lấy từ cùng nguồn kết quả: lỗi nguồn => null, không phải 0.
assert.equal(section(failed, "practice").metrics.find((m:any)=>m.label==="Lượt thi thử")?.value, null);
assert.equal(section(failed, "practice").metrics.find((m:any)=>m.label==="Điểm thi thử trung bình")?.value, null);
const failedCsv = buildReportExportRows(failed, { period: "30d", kind: "all" } as any, now);
assert.ok(failedCsv.some(row => row[0] === "Lượt kiểm tra chính thức" && row[1] === "Chưa có dữ liệu"));
assert.ok(!failedCsv.some(row => row[0] === "Lượt kiểm tra chính thức" && row[1] === "0"));

// Nguồn ôn tập lỗi nhưng kết quả kiểm tra tải được: giữ số thi thử thật.
const analyticsFailed = buildUnifiedReport({
  ...reportInput, filters: { period: "30d", kind: "all" },
  sources: { analytics: { state: "error" } }
} as any);
assert.equal(section(analyticsFailed, "practice").metrics[0].value, null);
assert.equal(section(analyticsFailed, "practice").metrics.find((m:any)=>m.label==="Lượt thi thử")?.value, 2);
assert.deepEqual(section(analyticsFailed, "official").metrics.map((m: any) => m.value), [3, 2, 5, 66.7]);

// --- Nguồn tải: đóng dấu loại, lỗi một phần là lỗi tải, không nuốt thành [] ---
const src = (p: string) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
assert.ok(src("src/services/examService.ts").includes("assessmentType:type"));
assert.ok(!src("src/services/examService.ts").includes('loadType("mock").catch'));
assert.ok(src("src/components/AdminPanel.tsx").includes('throw new Error("official results failed")'));
assert.ok(!src("src/components/AdminPanel.tsx").includes(".slice(0, 20)"));
assert.ok(src("src/components/PoliticalEducationQualityCenter.tsx").includes("officialSummary"));
assert.ok(src("src/components/PoliticalEducationQualityCenter.tsx").includes("30 ngày gần nhất"));

console.log("WP03 B3-03 official consistency PASS");
