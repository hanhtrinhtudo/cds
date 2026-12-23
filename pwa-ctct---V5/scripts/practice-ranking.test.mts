// Kiểm tra slice tự luyện/xếp hạng/tiến độ/định dạng câu hỏi.
// Chạy: npm run test:practice-ranking (tsx, dữ liệu giả lập trong test, không chạm dữ liệu thật).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  formatOptionText,
  formatPercentVi,
  formatQuestionText,
  normalizePercentValue,
  overallLearningPercent,
  progressPercent,
  stripLeadingQuestionNumber
} from "../src/utils/display";
import {
  buildWeakPracticeQuestions,
  isMaterialTopicId,
  mapMaterialQuizQuestions,
  selectRandomPracticeQuestions
} from "../src/utils/practiceQuiz";
import {
  applyRankingPrivacy,
  normalizeLeaderboardRow,
  normalizeMockLeaderboardPayload,
  selectLeaderboardScope
} from "../src/utils/leaderboard";
import { Question, QuestionType } from "../src/types";

// 1. Tiến độ theo câu đã trả lời: 0/50 và 0/9 đều 0%.
assert.equal(progressPercent(0, 50), 0);
assert.equal(progressPercent(0, 9), 0);
assert.equal(formatPercentVi(progressPercent(0, 50)), "0%");
assert.equal(formatPercentVi(progressPercent(0, 9)), "0%");
assert.equal(progressPercent(25, 50), 50);
assert.equal(progressPercent(50, 50), 100);
assert.equal(progressPercent(3, 0), 0);
// Tiến độ học tập: chưa học bài nào trong 50/9 bài bắt buộc cũng là 0%.
for (const total of [50, 9]) {
  const topics = Array.from({ length: total }, (_, index) => ({ id: `t${index}`, required: true }));
  assert.equal(overallLearningPercent(topics, [], "u1"), 0);
  assert.equal(formatPercentVi(overallLearningPercent(topics, [], "u1")), "0%");
}

// 2. Phần trăm dạng tỉ lệ thập phân và định dạng câu hỏi/phương án.
assert.equal(normalizePercentValue(0.15), 15);
assert.equal(normalizePercentValue("0,15"), 15);
assert.equal(normalizePercentValue(15), 15);
assert.equal(normalizePercentValue(1), 1);
assert.equal(formatOptionText("0.15"), "15%");
assert.equal(formatOptionText("0,125"), "12,5%");
assert.equal(formatOptionText("0.5"), "50%");
assert.equal(formatOptionText("15 %"), "15%");
assert.equal(formatOptionText("A. Nội dung đúng", 0), "Nội dung đúng");
assert.equal(formatOptionText("B.Nội dung đúng", 1), "Nội dung đúng");
assert.equal(formatOptionText("A. Nội dung", 1), "A. Nội dung", "nhãn không khớp vị trí thì giữ nguyên");
assert.equal(formatQuestionText("Câu 1.Nội dung câu hỏi"), "Câu 1. Nội dung câu hỏi");
assert.equal(formatQuestionText("Câu1: Nội dung câu hỏi"), "Câu 1: Nội dung câu hỏi");
assert.equal(formatQuestionText("1.Nội dung câu hỏi"), "1. Nội dung câu hỏi");
assert.equal(formatQuestionText("1.5 lần so với năm trước"), "1.5 lần so với năm trước");
assert.equal(stripLeadingQuestionNumber("Câu 3. Nội dung"), "Nội dung");
assert.equal(stripLeadingQuestionNumber("2.Nội dung"), "Nội dung");

// 3. Chuyên đề tài liệu thật cds_material_<fileId>: map MaterialQuizQuestion -> Question.
assert.equal(isMaterialTopicId("cds_material_abc123"), true);
assert.equal(isMaterialTopicId("cds_material_"), false);
assert.equal(isMaterialTopicId("t1"), false);
const materialTopic = { id: "cds_material_abc123", title: "Tài liệu kiểm thử" };
const mapped = mapMaterialQuizQuestions([
  { id: "q1", question: "Câu 1.Nội dung một?", options: ["0.15", "0.25"], answer: "0.15", explanation: "Giải thích", topic: "Chủ đề A" },
  { id: "q2", question: "Nội dung hai?", options: ["Phương án A", "Phương án B"], answer: "B" },
  { id: "q3", question: "Đáp án không khớp", options: ["Một", "Hai"], answer: "Ba" },
  { id: "q4", question: "Thiếu phương án", options: ["Một"], answer: "Một" }
], materialTopic);
assert.equal(mapped.length, 2, "câu đáp án không khớp/thiếu phương án bị loại, không suy đoán");
assert.equal(mapped[0].topicId, "cds_material_abc123");
assert.equal(mapped[0].id, "cds_material_abc123:q1");
assert.deepEqual(mapped[0].correctAnswers, [0]);
assert.equal(formatOptionText(mapped[0].options[0], 0), "15%");
assert.deepEqual(mapped[1].correctAnswers, [1]);
assert.equal(mapped[0].reference, "Tài liệu kiểm thử");

// 4. Ngẫu nhiên: chỉ từ pool tải được, khử trùng/loại câu hỏng, pool rỗng thì rỗng.
const poolQuestion = (id: string): Question => ({
  id,
  topicId: "t1",
  type: QuestionType.SINGLE,
  questionText: `Câu ${id}`,
  options: ["Đúng", "Sai"],
  correctAnswers: [0],
  explanation: "",
  difficulty: "Trung bình",
  reference: "",
  tags: []
});
const pool = [poolQuestion("a"), poolQuestion("b"), poolQuestion("a"), { ...poolQuestion("bad"), correctAnswers: [9] }];
const randomPicked = selectRandomPracticeQuestions(pool, 4, () => 0);
assert.deepEqual(randomPicked.map(q => q.id).sort(), ["a", "b"]);
assert.deepEqual(selectRandomPracticeQuestions([], 4), []);

// 5. Điểm yếu: chỉ câu chưa đúng từ bài đã nộp, ưu tiên pool, dựng lại khi pool không còn.
const weak = buildWeakPracticeQuestions([
  {
    answers: [
      { qid: "a", qtext: "Câu a", opts: ["Đúng", "Sai"], correctIndex: 0, ok: false, topic: "Chủ đề A" },
      { qid: "b", qtext: "Câu b", opts: ["Đúng", "Sai"], correctIndex: 0, ok: true },
      { qid: "cds_material_x:q9", qtext: "Câu tài liệu", opts: ["Một", "Hai"], correctIndex: 1, ok: false, explain: "Vì sao" },
      { qid: "a", qtext: "Câu a", opts: ["Đúng", "Sai"], correctIndex: 0, ok: false }
    ]
  }
], pool);
assert.deepEqual(weak.map(q => q.id), ["a", "cds_material_x:q9"]);
assert.deepEqual(weak[1].correctAnswers, [1]);
assert.deepEqual(buildWeakPracticeQuestions([], pool), [], "chưa có lịch sử sai thì không bịa điểm yếu");

// 6. Xếp hạng: chuẩn hoá khóa viết hoa + tỉ lệ thập phân; overall là tập cha của unit.
const rawRows = [
  { RANK: 1, NAME: "NGUYỄN VĂN AN", UNIT: "Ban CHQS xã Yên Thế", PCT: 0.95, ATTEMPTS: 2 },
  { rank: 2, fullName: "Trần Thị Bích", unitName: "Phòng Chính trị", pct: 90, attempts: 1 },
  { rank: 3, fullName: "Lê Văn Cường", unitName: "Ban CHQS xã Yên Thế", score: 15, total: 100, attempts: 3 }
];
const entries = rawRows.map(normalizeLeaderboardRow);
assert.equal(entries[0].fullName, "Nguyễn Văn An");
assert.equal(entries[0].points, 95);
assert.equal(entries[2].points, 15);
const overall = selectLeaderboardScope(entries, "overall", ["Ban CHQS xã Yên Thế"]);
const unitOnly = selectLeaderboardScope(entries, "unit", ["Ban CHQS xã Yên Thế"]);
assert.equal(overall.length, 3);
assert.deepEqual(unitOnly.map(entry => entry.rank), [1, 3]);
assert.ok(unitOnly.every(entry => overall.includes(entry)), "overall phải là tập cha của unit");

// 7. Quyền riêng tư: học viên thấy top giới hạn đã ẩn danh + bản thân; quản lý thấy đầy đủ.
const manyEntries = Array.from({ length: 15 }, (_, index) =>
  normalizeLeaderboardRow(
    { rank: index + 1, userId: `u${index + 1}`, fullName: `Học Viên ${["An","Bình","Cường","Dũng","Hà","Hùng","Khánh","Lan","Minh","Nam","Phúc","Quân","Sơn","Tuấn","Vinh"][index]}`, unitName: "Ban CHQS xã Yên Thế", pct: 100 - index },
    index
  )
);
const learnerView = applyRankingPrivacy(manyEntries, { isManagement: false, selfKeys: ["u14"], limit: 10 });
assert.equal(learnerView.length, 11, "10 vị trí đầu + vị trí của bản thân ngoài top");
assert.ok(learnerView.slice(0, 10).every(entry => entry.fullName === "Học viên ẩn danh"));
assert.equal(learnerView[10].rank, 14);
assert.equal(learnerView[10].fullName, "Học Viên Tuấn");
assert.equal(learnerView[10].isSelf, true);
const nameOnlyView = applyRankingPrivacy(manyEntries, { isManagement: false, selfKeys: [], selfName: "Học Viên Tuấn", limit: 10 });
assert.equal(nameOnlyView.filter(entry => entry.isSelf).length, 1, "khớp theo họ tên tối đa một hàng");
assert.equal(nameOnlyView[nameOnlyView.length - 1].rank, 14);
const managerView = applyRankingPrivacy(manyEntries, { isManagement: true, selfKeys: ["u14"], limit: 10 });
assert.equal(managerView.length, 15, "vai trò quản lý không bị giới hạn/ẩn danh");
assert.equal(managerView[0].fullName, "Học Viên An");

// 8. Contract bảng xếp hạng thi thử: chưa hỗ trợ khác với bảng trống hợp lệ.
for (const payload of [{}, { ok: false, error: "unknown_action" }, { transportResponse: "<html>..." }, null]) {
  const normalized = normalizeMockLeaderboardPayload(payload, { bank: "mock_bank", scope: "user" });
  assert.equal(normalized.unsupported, true, `payload ${JSON.stringify(payload)} phải là unsupported`);
  assert.equal(normalized.ok, false);
  assert.deepEqual(normalized.items, []);
}
const supportedEmpty = normalizeMockLeaderboardPayload({ ok: true, items: [] }, { bank: "mock_bank", scope: "user" });
assert.equal(supportedEmpty.unsupported, false);
assert.equal(supportedEmpty.ok, true);
const supportedRows = normalizeMockLeaderboardPayload(
  { rows: [{ NAME: "Nguyễn Văn An", UNIT: "Ban CHQS xã Yên Thế", PCT: 0.15 }] },
  { bank: "mock_bank", scope: "user" }
);
assert.equal(supportedRows.unsupported, false);
assert.equal(normalizeLeaderboardRow(supportedRows.items[0], 0).points, 15);

// 9. Mã nguồn giao diện thuộc slice dùng đúng logic trên, không còn đường bịa dữ liệu.
const root = process.cwd();
const practice = readFileSync(join(root, "src/components/PracticeQuiz.tsx"), "utf8");
assert.match(practice, /learningService\.getMaterialQuiz\(tId, 20\)/);
assert.match(practice, /mapMaterialQuizQuestions/);
assert.match(practice, /buildWeakPracticeQuestions\(reviewService\.getReviewHistory\(\)/);
assert.match(practice, /selectRandomPracticeQuestions\(pool, 4\)/);
assert.match(practice, /progressPercent\(answeredCount, questions\.length\)/);
assert.ok(!practice.includes('q.topicId === "t5"'), "điểm yếu không còn bịa theo chuyên đề cứng");
assert.ok(!practice.includes("audienceSortedQuestions.slice(0, 3)"), "không còn lấy câu chuyên đề khác thay thế");
const results = readFileSync(join(root, "src/components/ResultsAndRanking.tsx"), "utf8");
assert.match(results, /selectLeaderboardScope\(leaderboard, leaderboardScope/);
assert.match(results, /applyRankingPrivacy\(scopedLeaderboard/);
assert.match(results, /permissionService\.isManagement\(user\)/);
assert.match(results, /remoteLeaderboardUnsupported/);
assert.match(results, /Thi thử chưa có bảng xếp hạng/);
const official = readFileSync(join(root, "src/components/OfficialExam.tsx"), "utf8");
assert.match(official, /progressPercent\(answeredQuestionCount, examQuestions\.length\)/);
assert.ok(!official.includes("(currentQIdx + 1) / examQuestions.length"), "tiến độ không tính câu đang xem");
const examService = readFileSync(join(root, "src/services/examService.ts"), "utf8");
assert.match(examService, /normalizeMockLeaderboardPayload\(payload, params\)/);

console.log("practice-ranking: tất cả kiểm tra đạt");
