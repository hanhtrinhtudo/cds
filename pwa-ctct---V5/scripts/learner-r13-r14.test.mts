// R13 Trang chủ + R14 Học tập (người học). Pure logic + source guards.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import {
  rankTodayTasks, requiredProgress, completionCheck,
  reflectionRecordId, reflectionState, pickReflection
} from "../src/utils/learnerHome";

const now = Date.parse("2026-12-25T08:00:00+07:00");
const topics = [
  { id: "t1", title: "Bài bắt buộc quá hạn", required: true, estimatedMinutes: 30, deadline: "2026-12-20" },
  { id: "t2", title: "Bài đang học", required: true, estimatedMinutes: 20 },
  { id: "t3", title: "Bài tự học", required: false, estimatedMinutes: 15 },
  { id: "t4", title: "Bài củng cố", required: false, estimatedMinutes: 10 }
];
const progress = new Map([
  ["t2", { topicId: "t2", status: "IN_PROGRESS", progressPercent: 40 }]
]);
const assignments = [
  { id: "a-self", topicId: "t3", topicTitle: "Bài tự học", required: false, participantStatus: "not_started", deadline: "2026-12-26" },
  { id: "a-rem", topicId: "t4", topicTitle: "Bài củng cố", required: false, remediation: true, participantStatus: "not_started", deadline: "2026-12-27" },
  { id: "a-over", topicId: "t1", topicTitle: "Bài bắt buộc quá hạn", required: true, participantStatus: "overdue", deadline: "2026-12-20" },
  { id: "a-done", topicId: "t2", topicTitle: "Bài đang học", required: true, participantStatus: "completed", deadline: "2026-12-24" }
];

// Priority: overdue mandatory first, then remediation, then assigned self-study;
// a topic covered by an assignment never duplicates as a topic task.
const tasks = rankTodayTasks({ assignments, topics, progressByTopic: progress, now });
assert.equal(tasks[0].assignmentId, "a-over");
assert.equal(tasks[0].badge, "Quá hạn");
assert.equal(tasks[1].kind, "remediation");
assert.ok(!tasks.some(t => t.kind === "topic" && t.topicId === "t1"), "no duplicate topic task");
assert.ok(!tasks.some(t => t.assignmentId === "a-done"), "completed assignment not a task");
assert.equal(new Set(tasks.map(t => t.topicId)).size, tasks.length, "no duplicate topics");

// Active official exam appears, mock/submitted do not.
const withExam = rankTodayTasks({
  assignments: [], topics, progressByTopic: progress, now,
  exams: [
    { id: "e1", title: "Kiểm tra chính thức", status: "active", durationMinutes: 45, endDate: "2026-12-26" },
    { id: "e2", title: "Thi thử", status: "active", bankMode: "mock", durationMinutes: 45, endDate: "2026-12-26" },
    { id: "e3", title: "Đã nộp", status: "active", durationMinutes: 45, endDate: "2026-12-26" }
  ],
  submittedExamIds: new Set(["e3"])
});
assert.deepEqual(withExam.filter(t => t.kind === "exam").map(t => t.examId), ["e1"]);

// Real required progress from assignments (numerator/denominator), not logins.
assert.deepEqual(requiredProgress({ assignments, topics, progressByTopic: progress }),
  { done: 1, total: 2, percent: 50, basis: "assignment" });
assert.deepEqual(requiredProgress({ assignments: [], topics, progressByTopic: progress }),
  { done: 0, total: 2, percent: 0, basis: "topic" });

// Completion needs evidence: reflection + passed review quiz; open/time never counts.
assert.equal(completionCheck({ reflection: "none", hasQuiz: false, bestQuizScore: null }).complete, false);
assert.equal(completionCheck({ reflection: "submitted", hasQuiz: true, bestQuizScore: 5 }).complete, false);
assert.equal(completionCheck({ reflection: "returned", hasQuiz: true, bestQuizScore: 9 }).complete, false);
assert.equal(completionCheck({ reflection: "reviewed", hasQuiz: true, bestQuizScore: 6 }).complete, true);
assert.equal(completionCheck({ reflection: "submitted", hasQuiz: false, bestQuizScore: null }).complete, false); // WP01 pending review
assert.equal(completionCheck({ reflection: "submitted", hasQuiz: false, bestQuizScore: null, reflectionReviewRequired:false }).complete, true);
assert.ok(completionCheck({ reflection: "returned", hasQuiz: false, bestQuizScore: null })
  .missing[0].includes("bổ sung"));

// Reflection identity/state: deterministic id (anti-duplicate), status labels.
assert.equal(reflectionRecordId("u 1", "t1", "a1"), reflectionRecordId("u 1", "t1", "a1"));
assert.notEqual(reflectionRecordId("u1", "t1", "a1"), reflectionRecordId("u1", "t1", "a2"));
assert.equal(reflectionState(null), "none");
assert.equal(reflectionState({ status: "submitted" }), "submitted");
assert.equal(reflectionState({ status: "reviewed" }), "reviewed");
assert.equal(reflectionState({ status: "returned" }), "returned");
const picked = pickReflection([
  { type: "reflection", learnerId: "u1", status: "submitted", updatedAt: "2026-12-24", payload: { topicId: "t1", assignmentId: "a-old" } },
  { type: "reflection", learnerId: "u1", status: "returned", updatedAt: "2026-12-23", payload: { topicId: "t1", assignmentId: "a1", reviewNote: "Bổ sung liên hệ thực tiễn" } },
  { type: "reflection", learnerId: "u2", status: "reviewed", updatedAt: "2026-12-25", payload: { topicId: "t1" } }
], "u1", "t1", "a1");
assert.equal(picked.status, "returned", "assignment-linked reflection wins, other learner ignored");

// Source guards: no duplicate shortcuts/login metric on home, news separate,
// learner has no admin forms, preview cannot write, lessons unified in main list.
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const dashboard = read("src/components/Dashboard.tsx");
assert.ok(!dashboard.includes("quick-actions"), "no duplicate shortcut nav");
assert.ok(!dashboard.includes("Điểm trung bình"), "latest result is not labelled average");
assert.ok(!dashboard.includes("Kết quả gần nhất"));
assert.ok(dashboard.includes("Hôm nay đồng chí cần làm"));
assert.ok(dashboard.includes('aria-labelledby="dashboard-news-title"'), "news is its own section");
assert.ok(!dashboard.includes("Cần ôn lại và tin mới"), "news not mixed with review tasks");
const learning = read("src/components/LearningCenter.tsx");
assert.ok(learning.includes("reflectionRecordId"), "anti-duplicate reflection id");
assert.ok(learning.includes("completionCheck"), "evidence-based completion");
assert.ok(learning.includes("previewAsLearner"), "preview guard");
assert.ok(learning.includes("REFLECTION_LABELS"), "submitted/waiting/reviewed/returned shown");
const cds = read("src/components/CdsV2Center.tsx");
assert.ok(cds.includes('!["lesson", "library"].includes(t)'), "learner lesson list not duplicated");
assert.ok(cds.includes("!previewAsLearner &&"), "preview has no manager rights");
assert.ok(cds.includes("Đã tham gia và ghi nhận kết quả"), "interactive participation/result status");
const app = read("src/App.tsx");
assert.ok(app.indexOf("<LearningCenter") < app.indexOf('area="learner-learning"'),
  "main learning list before centralized/interactive section");
assert.ok(app.includes("publishedRecordToTopic"), "published lessons unified into main topics");

console.log("learner-r13-r14: PASS");
