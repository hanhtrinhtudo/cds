import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveRemediationOutcome } from "../src/utils/remediation.ts";
import { remediationEvidenceFor, REMEDIATION_STATUS_VN } from "../src/utils/educationQualityRecords.ts";
import { buildLearnerProfile } from "../src/utils/learnerProfile.ts";
import { buildUnifiedReport, buildReportExportRows } from "../src/services/reportService.ts";
import { buildCsv } from "../src/utils/reportExport.ts";

// Ca TEST-WP03-B1: lượt gốc 0/10, Nhiệm vụ bồi dưỡng đã gắn nhiệm vụ ôn tập
// liên kết (reviewAssignmentId) còn trạng thái "retest", kiểm tra lại cấp
// phép 10/10 chỉ mang baselineAttemptId (không remediationAssignmentId).
// Hồ sơ/Chất lượng/Báo cáo/CSV phải cùng: Đã hoàn thành, 0 -> 10, +10.
let n = 0; const ok = (c: any, m: string) => { assert.ok(c, m); n++; };
const BASE = "TEST-WP03-B1-original", RETAKE = "TEST-WP03-B1-retake", REVIEW = "TEST-WP03-B1-review";
const attempts = [
  { id: BASE, examId: "TEST-WP03-B1", userId: "u1", score: 0, status: "submitted", assessmentType: "official", gradedByBackend: true, kind: "original", submittedAt: "2026-12-28T08:00:00+07:00" },
  { id: RETAKE, examId: "TEST-WP03-B1", userId: "u1", score: 10, status: "submitted", assessmentType: "official", gradedByBackend: true, kind: "retake", baselineAttemptId: BASE, submittedAt: "2026-12-28T10:00:00+07:00" },
];
const exams = [{ id: "TEST-WP03-B1", title: "TEST-WP03-B1", assessmentType: "official", topicIds: ["t1"] }];
const planPayload = { learnerId: "u1", topicId: "t1", topicTitle: "Chuyên đề TEST-WP03-B1", status: "retest",
  sourceAttemptId: BASE, baselineAttemptId: BASE, baselineScore: 0, reviewAssignmentId: REVIEW, dueDate: "2026-12-29" };
const assignment = { id: REVIEW, assignedToUserId: "u1", topicId: "t1", topicTitle: "Chuyên đề TEST-WP03-B1",
  remediation: true, sourceAttemptId: BASE, participantStatus: "in_progress",
  createdAt: "2026-12-28T09:00:00+07:00", deadline: "2026-12-29" };

// Nguồn chung
const outcome = resolveRemediationOutcome({ status: "retest", learnerId: "u1", sourceAttemptId: BASE,
  reviewAssignmentId: REVIEW, baselineScore: 0, attempts });
ok(outcome.status === "completed" && REMEDIATION_STATUS_VN[outcome.status] === "Đã hoàn thành", "outcome Đã hoàn thành");
ok(outcome.beforeScore === 0 && outcome.afterScore === 10 && outcome.delta === 10, "outcome 0 -> 10 (+10), gốc giữ nguyên");

// Chất lượng (kế hoạch có reviewAssignmentId vẫn nhận retest baseline-only)
const ev = remediationEvidenceFor({ learnerId: "u1", topics: [{ id: "t1", title: "Chuyên đề TEST-WP03-B1" }],
  progress: [], examAttempts: attempts, exams, topicId: "t1", sourceAttemptId: BASE, reviewAssignmentId: REVIEW });
ok(ev.afterScore === 10 && ev.retestAttemptId === RETAKE && ev.delta === 10, "Chất lượng: sau bồi dưỡng 10/10, +10");

// JSX Chất lượng không hiển thị nguyên biểu thức định dạng điểm
const qualityCenter = readFileSync(new URL("../src/components/PoliticalEducationQualityCenter.tsx", import.meta.url), "utf8");
ok(!qualityCenter.includes("`{formatViScore"), "không còn biểu thức {formatViScore...} trong chuỗi hiển thị");
ok(qualityCenter.includes("formatViScore(Number(cmp.beforeScore))") && qualityCenter.includes("formatViScore(Number(cmp.afterScore))"),
  "điểm trước/sau render qua formatViScore thật");
ok(qualityCenter.includes("remediationPlans: visibleRemediationPlans"), "Hiệu quả đếm cùng trạng thái đã suy như thẻ Bồi dưỡng/CSV");

// Hồ sơ: kế hoạch + nhiệm vụ liên kết là một dòng duy nhất
const profile = buildLearnerProfile({ userId: "u1", exams, examAttempts: attempts,
  assignments: [assignment],
  qualityRecords: [{ id: "plan-b1", type: "remediation", learnerId: "u1", status: "retest", payload: planPayload }] } as any);
ok(profile.remediation.length === 1, `Hồ sơ đúng 1 dòng bồi dưỡng (thấy ${profile.remediation.length})`);
ok(profile.remediation[0].status === "completed" && profile.remediation[0].statusLabel === "Đã hoàn thành", "Hồ sơ Đã hoàn thành");
ok(profile.remediation[0].beforeScore === 0 && profile.remediation[0].afterScore === 10 && profile.remediation[0].delta === 10,
  "Hồ sơ 0 -> 10 (+10)");

// Báo cáo + CSV: cùng một dòng/metrics, không nhân bản kế hoạch-nhiệm vụ
const report = buildUnifiedReport({
  users: [{ id: "u1", fullName: "Người học B1", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" }],
  exams, assessmentAttempts: attempts, assignmentItems: [assignment],
  qualityRecords: [{ id: "plan-b1", type: "remediation", learnerId: "u1", status: "retest",
    createdAt: "2026-12-28T09:00:00+07:00", payload: planPayload }],
  now: new Date("2026-12-29T10:00:00+07:00"),
  filters: { period: "30d", kind: "all" },
  sources: { official: { state: "ok" }, quality: { state: "ok" }, assignments: { state: "ok" } },
} as any);
const section = report.sections.find(s => s.id === "remediation")!;
ok(section.rows.length === 1, `Báo cáo đúng 1 dòng bồi dưỡng (thấy ${section.rows.length})`);
ok(section.rows[0][3] === "Đã hoàn thành" && section.rows[0][5] === "0" && section.rows[0][6] === "10" && section.rows[0][7] === "+10",
  `Báo cáo Đã hoàn thành 0 -> 10 (+10): ${section.rows[0].join(" | ")}`);
ok(section.metrics.find(m => m.label === "Đã hoàn thành")?.value === 1
  && section.metrics.find(m => m.label === "Đã kiểm tra lại")?.value === 1
  && section.metrics.find(m => m.label === "Chênh lệch trung bình")?.value === 10,
  "metrics Báo cáo khớp dòng chi tiết");
const csv = buildCsv(buildReportExportRows(report, { period: "30d", kind: "all" } as any));
ok(csv.includes("Đã hoàn thành") && csv.includes("+10"), "CSV Báo cáo cùng Đã hoàn thành/+10 với màn hình");

// Kiểm tra lại chưa đạt: mọi bề mặt giữ Chờ kiểm tra lại, không hoàn thành giả
const failedAttempts = attempts.map(a => a.id === RETAKE ? { ...a, score: 4 } : a);
const failed = resolveRemediationOutcome({ status: "retest", learnerId: "u1", sourceAttemptId: BASE,
  reviewAssignmentId: REVIEW, baselineScore: 0, attempts: failedAttempts });
ok(failed.status === "retest" && failed.afterScore === 4 && failed.delta === 4, "chưa đạt vẫn Chờ kiểm tra lại, delta +4");
// Lượt người khác / thi thử không thành minh chứng hoàn thành
const alien = resolveRemediationOutcome({ status: "retest", learnerId: "u1", sourceAttemptId: BASE, attempts: [
  attempts[0], { ...attempts[1], id: "alien", userId: "u2" }, { ...attempts[1], id: "mock", assessmentType: "mock" }] });
ok(alien.status === "retest" && alien.afterScore === undefined, "lượt người khác/thi thử không tính kiểm tra lại");

console.log(`wp06-remediation-unified: ${n} checks PASS`);
