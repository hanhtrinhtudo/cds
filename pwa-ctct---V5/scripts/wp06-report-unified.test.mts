import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildUnifiedReport, attemptInReportScope } from "../src/services/reportService.ts";
import { mergeExamHistory } from "../src/utils/examHistoryRestore.ts";
import { officialSummary, mockAttempts, officialAttempts, last30DaysWindow } from "../src/utils/assessment.ts";
import { realEffectivenessMetrics, resolveAssignmentCompletion } from "../src/utils/educationQualityRecords.ts";
import { buildLearnerProfile } from "../src/utils/learnerProfile.ts";
import { aggregatePracticeEvents } from "../src/utils/practiceStats.ts";

// WP-06: Báo cáo phải dùng cùng nguồn kết quả Admin với Kiểm tra/Hồ sơ/
// Chất lượng (examAttempts = getExamHistory gồm getAdminExamResults),
// không còn nguồn cũ /api/exams/:id/results thiếu kỳ ngân hàng.
const adminPanel = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
assert.ok(adminPanel.includes("examService.getAdminExamResults()"), "Báo cáo truy vấn getAdminExamResults");
assert.ok(adminPanel.includes("mergeExamHistory(fresh, examAttemptsRef.current)"), "Làm mới Báo cáo gộp dedupe attemptId với examAttempts chung; lần mở đầu tái dùng examAttempts đã gồm Admin results");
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
assert.equal(practice.metrics.find(m => m.label === "Lượt thi thử")?.value, kiemTraMock.length, "Báo cáo = Kiểm tra: lượt thi thử tách riêng");
assert.match(official.metrics[0].detail || "", /4 lượt gốc \+ 1 lượt kiểm tra lại = 5 lượt/, "Báo cáo nêu phép cộng lượt gốc + kiểm tra lại, gốc giữ nguyên");
assert.match(official.metrics[0].detail || "", /ra khỏi lực lượng: 2 lượt/, "lịch sử ra khỏi lực lượng được bảo toàn trong Báo cáo");
const quality = officialSummary(merged, ["u1", "u2", "gone"], { exams, ...window30 });
assert.equal(quality.count, official.metrics[0].value, "Chất lượng (đơn vị) = Báo cáo cùng kỳ/phạm vi");
assert.equal(officialAttempts(merged, ["u1"], { exams, ...window30 }).length, 3, "Hồ sơ u1: gốc + kiểm tra lại + kỳ khóa sổ");
assert.equal(officialAttempts(merged, ["u2"], { exams, ...window30 }).length, 1, "Hồ sơ người ra khỏi lực lượng còn lịch sử");

// Quân số hiện tại loại người ra khỏi lực lượng, lịch sử vẫn tính ở trên.
const strength = report.activity.find(m => m.label === "Quân số hiện tại thuộc phạm vi lọc")!;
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

// --- Lệch live HEAD 46c277a: Hiệu quả / quân số / Hồ sơ / practice ---
// Kỳ khóa HC-KT của người ngoài phạm vi (MEMBER Phòng HC-KT) không vào
// Hiệu quả/Chất lượng/Báo cáo; kỳ khóa trong phạm vi giữ nguyên ở trên.
const deptLocked = at("hckt-dept", "hckt", "dept", 2);
const withDeptLocked = [...merged, deptLocked];
const eff = realEffectivenessMetrics({
  topics: [], progress: [], learnerIds: ["u1"],
  officialLearnerIds: ["u1", "u2", "gone"],
  examAttempts: withDeptLocked, exams,
  periodStart: "2026-12-01", periodEnd: "2026-12-29",
});
assert.equal(eff.knowledgeCount, kiemTraOfficial.count, "Hiệu quả = Kiểm tra/Báo cáo: kỳ khóa HC-KT ngoài phạm vi không cộng");
const qualityCenter = readFileSync(new URL("../src/components/PoliticalEducationQualityCenter.tsx", import.meta.url), "utf8");
assert.ok(qualityCenter.includes("officialLearnerIds"), "Hiệu quả dùng phạm vi lịch sử chính thức riêng, không phải mọi MEMBER");
assert.ok(qualityCenter.includes("attemptInReportScope"), "Chất lượng/Hiệu quả cùng phạm vi Báo cáo/Kiểm tra");

// Quân số hiện tại một định nghĩa với Người học: hồ sơ lực lượng Yên Thế
// đang phục vụ + tạm vắng; quản lý không hồ sơ lực lượng và trùng tài
// khoản không cộng; ra khỏi lực lượng loại khỏi quân số, giữ lịch sử.
const strengthReport = buildUnifiedReport({
  users: [
    ...users,
    { id: "u3", username: "u3", fullName: "Tạm vắng", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT03", militiaCategory: "mobile", forceStatus: "temporarily_absent" },
    { id: "mgr", username: "mgr", fullName: "Cán bộ quản lý", organizationName: "Ban CHQS xã Yên Thế", role: "political_officer" },
    { id: "u1dup", username: "u1", fullName: "Trùng tài khoản", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" },
    { id: "u1", username: "u1", fullName: "Người học A", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" },
  ],
  exams, assessmentAttempts: merged, now,
  filters: { period: "30d", kind: "all" },
  sources: { official: { state: "ok" }, analytics: { state: "ok" } },
} as any);
const strength2 = strengthReport.activity.find(m => m.label === "Quân số hiện tại thuộc phạm vi lọc")!;
assert.equal(strength2.value, 2, "quân số hiện tại = đang phục vụ u1 + tạm vắng u3; quản lý/trùng/ra khỏi lực lượng không cộng");
assert.match(strength2.detail || "", /ra khỏi lực lượng 1/, "chi tiết quân số nêu người ra khỏi lực lượng không tính");

// Practice: lượt nộp gồm lượt không điểm, điểm TB chỉ từ lượt có điểm.
const practiceEvents = [
  { id: "p1", eventType: "QUIZ_SUBMIT", userId: "u1", resourceId: "t1", score: 6, createdAt: "2026-12-28T08:00:00+07:00" },
  { id: "p2", eventType: "QUIZ_SUBMIT", userId: "u1", resourceId: "t1", score: null, createdAt: "2026-12-28T09:00:00+07:00" },
  { id: "p1", eventType: "QUIZ_SUBMIT", userId: "u1", resourceId: "t1", score: 6, createdAt: "2026-12-28T08:00:00+07:00" },
];
const agg = aggregatePracticeEvents(practiceEvents as any);
assert.equal(agg.submittedCount, 2, "practice lượt nộp gồm lượt không điểm, dedupe");
assert.equal(agg.scoredCount, 1, "practice lượt có điểm tách riêng");
assert.equal(agg.average, 6, "practice TB chỉ từ lượt có điểm");
const practiceReport = buildUnifiedReport({
  users, exams, assessmentAttempts: merged, analyticsEvents: practiceEvents, now,
  filters: { period: "30d", kind: "practice" },
  sources: { official: { state: "ok" }, analytics: { state: "ok" } },
} as any);
const practiceSection2 = practiceReport.sections.find(s => s.id === "practice")!;
assert.equal(practiceSection2.metrics.find(m => m.label === "Lượt nộp ôn tập")?.value, 2, "Báo cáo lượt nộp ôn tập = lịch sử 2 lượt");
assert.equal(practiceSection2.metrics.find(m => m.label === "Lượt ôn tập có điểm")?.value, 1, "Báo cáo nhãn rõ lượt có điểm");
assert.equal(practiceSection2.metrics.find(m => m.label === "Điểm ôn tập trung bình")?.value, 6, "Báo cáo TB ôn tập từ lượt có điểm");

// Hồ sơ: tóm tắt dùng cùng lịch sử chính thức/thi thử đã hiển thị.
const profile = buildLearnerProfile({ userId: "u1", exams, examAttempts: merged });
assert.equal(profile.summary.officialCount, 3, "Hồ sơ tóm tắt chính thức khớp lịch sử (gốc+kiểm tra lại+kỳ khóa)");
assert.equal(profile.summary.mockCount, 1, "Hồ sơ tóm tắt thi thử khớp lịch sử");
assert.notEqual(profile.summary.officialAverage, null, "Hồ sơ điểm TB không còn -- khi lịch sử có lượt");
const profileV2 = readFileSync(new URL("../src/components/admin/force/ElectronicLearningProfileV2.tsx", import.meta.url), "utf8");
assert.ok(profileV2.includes("buildLearnerProfile"), "Tóm tắt/rủi ro Hồ sơ đọc cùng lịch sử kiểm tra");
assert.ok(profileV2.includes("deriveRisks(peqi, summary, events, examHistory)"), "Rủi ro Hồ sơ xét lịch sử kiểm tra/thi thử");


// --- Lệch live HEAD 434e793: Hồ sơ TB từ thi thử nhưng lịch sử trống;
// practice Báo cáo thiếu nhãn kỳ/phạm vi, giới hạn bản ghi âm thầm ---
const mock4 = [10, 0, 2, 10].map((score, i) => at(`mock-p${i}`, "mock1", "u1", score));
const profileMock = buildLearnerProfile({ userId: "u1", exams, examAttempts: mock4 });
assert.equal(profileMock.summary.mockCount, 4, "Hồ sơ tóm tắt 4 lượt thi thử");
assert.equal(profileMock.summary.mockAverage, 5.5, "Hồ sơ TB thi thử 5,5");
assert.equal(profileMock.mockResults.length, 4, "Lịch sử thi thử cùng nguồn tóm tắt: 4 dòng, không Chưa có");
const quizHistory = readFileSync(new URL("../src/components/admin/force/ProfileQuizHistory.tsx", import.meta.url), "utf8");
assert.ok(quizHistory.includes("examHistory"), "Khối Lịch sử kiểm tra/ôn tập nhận examHistory cùng nguồn tóm tắt");
assert.ok(quizHistory.includes("Lịch sử kiểm tra/ôn tập"), "Nhãn khối lịch sử gồm kiểm tra và ôn tập");
assert.ok(profileV2.includes("examHistory={examHistory}"), "Hồ sơ truyền examHistory xuống khối lịch sử");
const practiceTruncated = buildUnifiedReport({
  users, exams, assessmentAttempts: merged, analyticsEvents: practiceEvents, now,
  filters: { period: "30d", kind: "practice" },
  sources: { official: { state: "ok" }, analytics: { state: "ok", truncated: true } },
} as any);
const pt = practiceTruncated.sections.find(s => s.id === "practice")!;
assert.match(pt.metrics.find(m => m.label === "Lượt nộp ôn tập")?.detail || "", /30 ngày/, "Báo cáo practice nhãn kỳ");
assert.match(pt.metrics.find(m => m.label === "Lượt nộp ôn tập")?.detail || "", /phạm vi/, "Báo cáo practice nhãn phạm vi");
assert.match(pt.metrics.find(m => m.label === "Lượt nộp ôn tập")?.detail || "", /tối thiểu do giới hạn/, "Giới hạn bản ghi hiện tại chỉ số, không sai âm thầm");
assert.match(pt.note || "", /giới hạn bản ghi/, "Ghi chú mục practice nêu giới hạn tải");
assert.ok(practiceTruncated.sourceNotes.some(n => n.includes("hoạt động/ôn tập")), "Cảnh báo giới hạn nêu đúng nguồn ôn tập");
assert.equal(pt.metrics.find(m => m.label === "Lượt thi thử")?.value, 1, "Cùng kỳ/phạm vi thi thử Báo cáo khớp Kiểm tra");

// --- Lệch live HEAD 94919ac: Chất lượng nhiệm vụ 0/0 vs Tổng quan/
// Báo cáo 2/4; thẻ Hồ sơ hiện % thi thử dưới nhãn kỳ kiểm tra ---
assert.deepEqual(resolveAssignmentCompletion({ numerator: 2, denominator: 4 }, "ok"),
  { numerator: 2, denominator: 4, rate: 50, state: "ok" }, "Chất lượng = Tổng quan/Báo cáo: 2/4 50%");
assert.equal(resolveAssignmentCompletion({ numerator: 2, denominator: 4 }, "loading").numerator, null, "đang tải không hiện 0/0");
assert.equal(resolveAssignmentCompletion(null, "error").denominator, null, "lỗi tải không giả 0 nhiệm vụ");
assert.equal(resolveAssignmentCompletion({ numerator: 5, denominator: 4 }, "ok").state, "error", "tử>mẫu là dữ liệu sai, không công bố");
const effOverride = realEffectivenessMetrics({
  topics: [], progress: [], learnerIds: ["u1"], examAttempts: [], exams,
  completionOverride: { numerator: 2, denominator: 4 },
  periodStart: "2026-12-01", periodEnd: "2026-12-29",
});
assert.equal(effOverride.completionNumerator, 2, "Hiệu quả dùng participation máy chủ, không topics/progress 0/0");
assert.equal(effOverride.completionDenominator, 4, "Hiệu quả mẫu số 4 khớp Báo cáo");
assert.equal(effOverride.completionRate, 50, "Hiệu quả 50% khớp Tổng quan/Báo cáo");
assert.ok(qualityCenter.includes("resolveAssignmentCompletion(assignmentReport?.participation, assignmentReportState)"), "Chất lượng một nguồn báo cáo nhiệm vụ");
assert.ok(!qualityCenter.includes("localUnitCompletion"), "Chất lượng không còn fallback định nghĩa topics/progress cho đơn vị");
assert.ok(qualityCenter.includes("completionOverride"), "Hiệu quả nhận cùng participation");
assert.ok(qualityCenter.includes("[reloadKey, canManageQuality]"), "đổi phạm vi quản trị tải lại báo cáo nhiệm vụ, không giữ bản rỗng 0/0");
const resultsCard = readFileSync(new URL("../src/components/ResultsAndRanking.tsx", import.meta.url), "utf8");
assert.ok(resultsCard.includes('result.apiSource === "mock" ? "Thi thử" : "Kiểm tra chính thức"'), "thẻ Kết quả nhãn rõ loại lượt từng dòng");
assert.ok(resultsCard.includes('options.find(option => option.apiSource === "official")'), "mặc định kỳ chính thức, thi thử phải chọn rõ");
assert.ok(!resultsCard.includes('cleanExamTitle(result.bankTitle || result.title) || "Kỳ kiểm tra"}'), "không còn nhãn Kỳ kiểm tra chung gây lẫn chính thức/thi thử");
const profileOfficial0 = buildLearnerProfile({ userId: "u1", exams, examAttempts: mock4 });
assert.equal(profileOfficial0.summary.officialCount, 0, "chính thức 0 lượt giữ nguyên");
assert.equal(profileOfficial0.summary.mockCount, 4, "phần trăm/điểm thi thử chỉ thuộc thi thử");

console.log("wp06-report-unified: PASS (Báo cáo=Kiểm tra=Hồ sơ=Chất lượng cùng kỳ/phạm vi, dedupe, gốc+kiểm tra lại, ra khỏi lực lượng giữ lịch sử ngoài quân số hiện tại, kỳ khóa không sai lệch)");
