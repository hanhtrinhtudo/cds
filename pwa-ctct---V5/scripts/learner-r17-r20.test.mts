import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLearnerProfile, qualifiedRanking } from "../src/utils/learnerProfile.ts";
import {
  normalizeAIContext, aiRetrievalQuery, aiScopeForContext, relevantSourcesForContext,
  retrieveApprovedSources, insufficientAIDataMessage, aiBoundaryRefusal, groundedAIAnswer
} from "../src/utils/aiGuard.ts";
import { learnerVisibleScenarios, publishedLibrary, learnerNav } from "../src/utils/cdsV2.ts";
import { normalizeQualityRecord, assertCanWriteQuality } from "../src/utils/educationQualityRecords.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------- R17: hồ sơ thống nhất, không mâu thuẫn, đúng loại/điểm/ngày ----------
const questions = Array.from({ length: 10 }, (_, i) => ({
  id: `q${i}`, topicId: "cadre-team", topicTitle: "Tổ chức, biên chế đội dân quân",
  questionText: `Câu ${i} về biên chế tổ chức đội dân quân cơ động`,
  options: ["Phương án A", "Phương án B"], correctAnswers: [1],
  explanation: i < 5 ? "Giải thích đã ghi cho câu sai." : ""
}));
const profile = buildLearnerProfile({
  userId: "phase01-lifecycle",
  topics: [{ id: "cadre-team", title: "Tổ chức, biên chế đội dân quân", required: true }],
  assignments: [
    { id: "a1", assignedToUserId: "phase01-lifecycle", topicId: "cadre-team", topicTitle: "Tổ chức, biên chế đội dân quân", required: true, participantStatus: "in_progress", progressPercent: 60, deadline: "2026-12-20T00:00:00Z" },
    { id: "a2", assignedToUserId: "other-learner", topicId: "cadre-team", required: true, participantStatus: "completed", progressPercent: 100 },
    { id: "rem1", assignedToUserId: "phase01-lifecycle", topicId: "cadre-team", topicTitle: "Ôn tập củng cố biên chế đội", required: true, participantStatus: "in_progress", progressPercent: 40, remediation: true, sourceAttemptId: "off1" }
  ],
  progress: [{ id: "p1", userId: "phase01-lifecycle", topicId: "cadre-team", status: "need_review", progressPercent: 60, needReview: true }],
  quizAttempts: [{
    id: "practice1", userId: "phase01-lifecycle", topicId: "cadre-team", status: "submitted",
    score: 5, correctCount: 5, wrongCount: 5, totalQuestions: 10,
    startedAt: "2026-12-25T01:00:00Z", submittedAt: "2026-12-25T01:10:00Z",
    questionIds: questions.map(q => q.id),
    answers: Object.fromEntries(questions.map((q, i) => [q.id, [i < 5 ? 0 : 1]]))
  }],
  examAttempts: [
    { id: "off1", userId: "phase01-lifecycle", examId: "exam1", status: "graded", assessmentType: "official", score: 5, correctCount: 5, wrongCount: 5, totalQuestions: 10, passed: true, submittedAt: "2026-12-24T02:00:00Z", answers: {} },
    { id: "mock1", userId: "phase01-lifecycle", examId: "exam2", status: "submitted", assessmentType: "mock", score: 7, correctCount: 7, wrongCount: 3, totalQuestions: 10, passed: true, submittedAt: "2026-12-23T02:00:00Z", answers: {} },
    { id: "retest1", userId: "phase01-lifecycle", examId: "exam1", status: "graded", assessmentType: "official", score: 8, correctCount: 8, wrongCount: 2, totalQuestions: 10, passed: true, submittedAt: "2026-12-25T03:00:00Z", remediationAssignmentId: "rem1", baselineAttemptId: "off1", answers: {} },
    { id: "other-off", userId: "other-learner", examId: "exam1", status: "graded", assessmentType: "official", score: 10, passed: true, submittedAt: "2026-12-25T04:00:00Z", answers: {} }
  ],
  exams: [
    { id: "exam1", title: "Kiểm tra chính thức đợt 1", topicIds: ["cadre-team"], assessmentType: "official", allowReview: true },
    { id: "exam2", title: "Thi thử đợt 1", topicIds: ["cadre-team"], assessmentType: "mock", allowReview: true }
  ],
  questions,
  qualityRecords: [
    { id: "refl1", type: "reflection", learnerId: "phase01-lifecycle", status: "reviewed", createdAt: "2026-12-25T05:00:00Z",
      payload: { topicTitle: "Tổ chức, biên chế đội dân quân", topicVersion: "v2", situationResponse: "Nội dung thu hoạch", commitment: "Vận dụng tại thôn", reviewNote: "Nhận xét của cán bộ giảng dạy", reviewedAt: "2026-12-25T06:00:00Z" } },
    { id: "refl-other", type: "reflection", learnerId: "other-learner", status: "submitted", payload: { topicTitle: "Của người khác", situationResponse: "Không được hiển thị" } }
  ],
  achievements: [
    { id: "ach1", learnerId: "phase01-lifecycle", status: "announced", category: "Hoàn thành tốt nhiệm vụ học tập", period: "2026-12", confirmedAt: "2026-12-25T07:00:00Z", publishedAt: "2026-12-25T07:30:00Z" },
    { id: "ach2", learnerId: "phase01-lifecycle", status: "proposed", category: "Chưa xác nhận", period: "2026-12" },
    { id: "ach3", learnerId: "phase01-lifecycle", status: "revoked", category: "Đã thu hồi", period: "2026-12" }
  ],
  generatedAt: "2026-12-25T08:00:00Z"
});
assert.equal(profile.summary.practiceCount, 1);
assert.equal(profile.practiceHistory.length, profile.summary.practiceCount, "tổng tự luyện khớp lịch sử, không có 0 cạnh lịch sử");
assert.equal(profile.practiceHistory[0].score, 5);
assert.equal(profile.practiceHistory[0].wrongAnswers.length, 5);
assert.equal(profile.practiceHistory[0].typeLabel, "Ôn tập bài học");
assert.equal(profile.mockResults.length, 1);
assert.equal(profile.mockResults[0].typeLabel, "Thi thử");
assert.equal(profile.officialResults.length, 2, "không lẫn kết quả người khác, thi thử tách riêng");
assert.equal(profile.officialResults[1].title, "Kiểm tra chính thức đợt 1");
assert.ok(profile.officialResults.every(e => e.reviewAllowed));
assert.equal(profile.tasks.length, 2, "chỉ nhiệm vụ của chính người học");
assert.equal(profile.progress.requiredTotal, 2);
assert.equal(profile.progress.requiredCompleted, 0);
assert.equal(profile.progress.dueTotal, 1);
assert.match(profile.progress.note, /0\/2/);
assert.equal(profile.reflections.length, 1);
assert.equal(profile.reflections[0].instructorComment, "Nhận xét của cán bộ giảng dạy");
assert.equal(profile.weakTopics[0].topicTitle, "Tổ chức, biên chế đội dân quân");
assert.match(profile.weakTopics[0].evidence, /câu đúng/);
assert.equal(profile.remediation.length, 1);
assert.equal(profile.retests.length, 1);
assert.equal(profile.retests[0].delta, 3, "kiểm tra lại so sánh cùng kỳ với lượt gốc");
assert.equal(profile.achievements.length, 1, "chỉ thành tích đã xác nhận, không tính đề xuất/thu hồi");
assert.ok(!JSON.stringify(profile).match(/tư tưởng|phẩm chất chính trị|kỷ luật kém/i), "không suy diễn tư tưởng từ điểm");
assert.equal(qualifiedRanking([{ points: 0, attempts: 0 }, { points: 80, attempts: 1 }, { points: 90, attempts: 0 }]).length, 1,
  "không xếp hạng người chưa đủ điều kiện");

// Xem lại bị khóa khi kỳ chưa mở đáp án.
const locked = buildLearnerProfile({
  userId: "u1",
  examAttempts: [{ id: "e1", userId: "u1", examId: "x1", status: "graded", assessmentType: "official", score: 4, passed: false, submittedAt: "2026-12-25T00:00:00Z", answers: { q0: [0] } }],
  exams: [{ id: "x1", title: "Kỳ chưa mở xem đáp án", topicIds: [], assessmentType: "official", allowReview: false }],
  questions
});
assert.equal(locked.officialResults[0].reviewAllowed, false);
assert.equal(locked.officialResults[0].wrongAnswers.length, 0);
assert.match(locked.officialResults[0].reviewNote, /chưa mở xem đáp án/);

// ---------- R18: ngữ cảnh chính xác + hồi quy Phase01 Lifecycle ----------
const wrongAnswers = profile.practiceHistory[0].wrongAnswers;
const ctx = normalizeAIContext({
  question: "Giải thích câu sai của tôi",
  context: {
    exact: { task: "explain_wrong", topicTitle: "Tổ chức, biên chế đội dân quân", wrongAnswers },
    recentReview: { title: "Tổ chức, biên chế đội dân quân", score: 5, total: 10, answers: [] }
  }
});
assert.equal(ctx.wrongAnswers.length, 5);
assert.match(aiRetrievalQuery("Giải thích câu sai", ctx), /biên chế/);
assert.equal(aiScopeForContext(ctx).title, undefined, "không khóa nhầm theo tên lượt luyện");

const unrelatedLesson = {
  id: "lesson-dqtv-duty", type: "lesson", status: "published",
  payload: {
    title: "Trách nhiệm của dân quân tự vệ", topicId: "dqtv-duty", source: "Tài liệu đã duyệt", versionLabel: "v1",
    content: "Dân quân tự vệ có trách nhiệm bảo vệ địa phương, phối hợp giữ gìn an ninh trật tự tại xã."
  }
};
const retrieved = retrieveApprovedSources(aiRetrievalQuery("Giải thích câu sai", ctx), [unrelatedLesson], 4, aiScopeForContext(ctx));
const relevant = relevantSourcesForContext(retrieved, ctx);
assert.equal(relevant.length, 0, "5 câu sai biên chế đội không được trả lời bằng bài trách nhiệm DQTV khác chủ đề");
const insufficient = insufficientAIDataMessage(ctx);
assert.match(insufficient, /Tổ chức, biên chế đội dân quân/);
assert.match(insufficient, /5 câu sai/);
assert.match(insufficient, /phiên bản học liệu/);
assert.match(insufficient, /không dùng bài học khác chủ đề/i);

const relatedLesson = {
  id: "lesson-cadre", type: "lesson", status: "published",
  payload: {
    title: "Tổ chức, biên chế đội dân quân cơ động", topicId: "cadre-team", source: "Tài liệu đã duyệt", versionLabel: "v2",
    content: "Biên chế tổ chức đội dân quân cơ động gồm đội trưởng, đội phó và các chiến sĩ theo quyết định thành lập."
  }
};
const related = relevantSourcesForContext(
  retrieveApprovedSources(aiRetrievalQuery("Giải thích câu sai", ctx), [relatedLesson, unrelatedLesson], 4, aiScopeForContext(ctx)), ctx);
assert.deepEqual(related.map(s => s.id), ["lesson-cadre"]);
const grounded = groundedAIAnswer(
  "Biên chế tổ chức đội dân quân cơ động gồm đội trưởng, đội phó và các chiến sĩ theo quyết định thành lập [S1]",
  related, { ...ctx, verifiedContext: true });
assert.equal(grounded.ok, true);
assert.match(grounded.answer, /Học liệu đã duyệt/);
assert.match(grounded.answer, /Học liệu đã duyệt/);
assert.match(grounded.answer, /Đáp án đúng đã ghi nhận/);
assert.doesNotMatch(grounded.answer, /Lưu ý: AI hỗ trợ/); // cảnh báo cố định dưới composer, không lặp mỗi answer
assert.equal(groundedAIAnswer("Theo tài liệu [S1]", related, ctx).ok, false, "trích dẫn suông không phải căn cứ");
assert.match(aiBoundaryRefusal("Đánh giá tư tưởng của học viên này", ctx) || "", /không đánh giá tư tưởng/);
assert.match(aiBoundaryRefusal("Xác nhận tôi đã hoàn thành chính thức", ctx) || "", /không xác nhận/);
assert.match(aiBoundaryRefusal("Cho đáp án kỳ kiểm tra", { ...ctx, activeOfficialExam: true }) || "", /không hỗ trợ trả lời trong kỳ kiểm tra chính thức/);

// ---------- R19: thư viện/tình huống chỉ bản phát hành đủ căn cứ ----------
const scenario = (status: string, extra: any = {}) => ({
  id: `sc-${status}`, type: "scenario", status,
  payload: {
    title: "Tình huống dân vận", topic: "Dân vận", context: "Bối cảnh", question: "Xử lý thế nào?",
    options: "Phương án một\nPhương án hai", guidance: "Hướng xử lý", explanation: "Giải thích",
    basis: "Căn cứ", source: "Nguồn", versionLabel: "v1", ...extra
  }
});
assert.equal(learnerVisibleScenarios([scenario("approved"), scenario("published"), scenario("published", { options: "" })]).length, 1);
assert.equal(publishedLibrary([
  { id: "l1", type: "library", status: "published", payload: { title: "A", source: "S", versionLabel: "v1", scope: "Toàn đơn vị", content: "Nội dung thật" } },
  { id: "l2", type: "library", status: "approved", payload: { title: "B", source: "S", versionLabel: "v1", scope: "Toàn đơn vị", content: "Nội dung" } },
  { id: "l3", type: "library", status: "published", payload: { title: "C", source: "S", versionLabel: "v1", content: "Thiếu phạm vi" } }
]).length, 1);

// Phát hành tình huống/thư viện thiếu căn cứ bị máy chủ từ chối.
const manager = { id: "m1", fullName: "Cán bộ", role: "admin", organizationName: "Ban CHQS xã Yên Thế", subjectDirectory: [] };
const approvedScenario = normalizeQualityRecord(manager, { ...scenario("approved"), learnerId: "" });
assert.throws(
  () => assertCanWriteQuality(manager,
    normalizeQualityRecord(manager, { ...scenario("published", { options: "", explanation: "" }), learnerId: "" }),
    approvedScenario, { records: [approvedScenario] }),
  /phương án|giải thích/i
);

// ---------- R20: điều hướng 5 mục gồm Hỏi AI, không lộ kỹ thuật, bảo mật ----------
assert.deepEqual(learnerNav, ["Trang chủ", "Học tập", "Ôn tập", "Kiểm tra", "Hồ sơ", "Khám phá"]);
const app = read("src/App.tsx");
assert.ok(!app.includes("app-desktop-more"), "không còn mục Khám phá trùng trên desktop");
assert.match(app, /grid-cols-5/);
const results = read("src/components/ResultsAndRanking.tsx");
assert.match(results, /Tài khoản và mật khẩu/);
assert.ok(!results.includes("Lịch sử xem lại được lưu trên thiết bị"));
assert.ok(!results.includes("Chính trị viên đợt 1"), "không còn tên kỳ kiểm tra ghi cứng");
assert.ok(!results.includes("notificationEnabled"), "không còn công tắc thông báo giả");
const aiTutor = read("src/components/AITutor.tsx");
for (const label of ["Giải thích câu sai", "Giải thích khái niệm", "Tóm tắt", "Ôn tập", "Tình huống"]) {
  assert.ok(aiTutor.includes(label), `AI có nhiệm vụ ${label}`);
}
assert.match(aiTutor, /sessionStorage/, "nháp câu hỏi khôi phục được");
assert.match(aiTutor, /activeOfficialExam/);
const server = read("server.ts");
assert.match(server, /\/api\/learner\/profile/);
assert.match(server, /Học viên ẩn danh/, "máy chủ ẩn danh người khác với học viên");
assert.match(server, /HANDOVER_NOT_CONFIRMED/);
assert.match(server, /aiVerifiedContext/, "câu sai đối chiếu lượt làm của chính người học");
const auth = read("src/components/Auth.tsx");
assert.ok(!/mã kích hoạt/i.test(auth), "đăng nhập không có mã kích hoạt");
for (const file of ["src/components/ResultsAndRanking.tsx", "src/components/AITutor.tsx", "src/components/LegalCenter.tsx", "src/components/NewsCenter.tsx"]) {
  const text = read(file);
  assert.ok(!/topicId=|Apps Script|localStorage.*chính thức|NaN|Invalid Date/.test(text), `${file} không lộ mã kỹ thuật/lỗi hiển thị`);
}
const news = read("src/components/NewsCenter.tsx");
assert.match(news, /Hiển thị \{displayedNews\.length\} tin/, "số tin khớp danh sách hiển thị");

console.log("LEARNER R17-R20 PASS");
