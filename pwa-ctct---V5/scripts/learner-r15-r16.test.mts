import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canReviewExamAnswers, comparableProgress, confirmedExplanation, examDraftKey,
  examInLearnerAudience, explanationOrExplicitNone, keyKnowledgeOfTopic,
  learnerExamKind, NO_CONFIRMED_EXPLANATION, parseExamDraft,
  remediationAssignmentsForLearner, remainingExamSeconds, SPACED_INTERVALS_DAYS,
  spacedSchedule, summarizePracticeResult
} from "../src/utils/learnerReview.ts";
import { classifyOfficialScore } from "../src/utils/assessment.ts";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const q = (id: string, topicId: string, correct: number[], explanation = ""): any => ({
  id, topicId, type: "single", questionText: `Câu ${id}`, options: ["A", "B", "C"],
  correctAnswers: correct, explanation, difficulty: "Trung bình", reference: "", tags: []
});
const topics: any[] = [
  { id: "t1", title: "Chuyên đề 1", objective: "Nắm vững nội dung 1", discussionQuestions: ["Thảo luận 1?"], references: ["Tài liệu 1"] },
  { id: "t2", title: "Chuyên đề 2", objective: "", discussionQuestions: [], references: [] }
];

// R15: no generic explanation; explicit none when unconfirmed
assert.equal(confirmedExplanation({ explanation: "Chủ đề: Thi thử" }), "");
assert.equal(confirmedExplanation({ explanation: "Đồng chí đối chiếu đáp án đúng với nội dung tài liệu học tập của chuyên đề." }), "");
assert.equal(explanationOrExplicitNone({ explanation: "" }), NO_CONFIRMED_EXPLANATION);
assert.equal(confirmedExplanation({ explanation: "Căn cứ Điều 5 quy định…" }), "Căn cứ Điều 5 quy định…");

// R15: result correct/wrong/skip, weak groups only from data, relearn topics
const summary = summarizePracticeResult(
  [q("1", "t1", [0], "Giải thích 1"), q("2", "t1", [1]), q("3", "t2", [2])],
  { "1": [0], "2": [0] }, topics
);
assert.deepEqual([summary.correct, summary.wrong, summary.skip, summary.score], [1, 1, 1, 3.3]);
assert.equal(summary.questionsToReview.length, 2);
assert.deepEqual(summary.weakGroups.map(g => [g.label, g.wrong, g.total]), [["Chuyên đề 2", 1, 1], ["Chuyên đề 1", 1, 2]]);
assert.deepEqual(summary.relearnTopicIds.sort(), ["t1", "t2"]);
const allCorrect = summarizePracticeResult([q("1", "t1", [0])], { "1": [0] }, topics);
assert.deepEqual(allCorrect.weakGroups, []);
// Backend-redacted question graded via revealed answer after server check
const revealedSummary = summarizePracticeResult([q("9", "t1", [])], { "9": [1] }, topics,
  { "9": { correctAnswers: [1], explanation: "Giải thích máy chủ" } });
assert.equal(revealedSummary.correct, 1);
assert.equal(revealedSummary.detail[0].explanation, "Giải thích máy chủ");

// R15: progress only vs comparable previous attempt
const progress = comparableProgress(
  { quizType: "topic", topicId: "t1", totalQuestions: 10, correctCount: 8, score: 8, attemptId: "new" },
  [{ id: "old-diff", topicId: "t1", totalQuestions: 4, correctCount: 4, score: 10, submittedAt: "2026-12-24T00:00:00Z" },
   { id: "old-same", topicId: "t1", totalQuestions: 10, correctCount: 6, score: 6, submittedAt: "2026-12-23T00:00:00Z" }]
);
assert.equal(progress.comparable, true);
assert.deepEqual([progress.scoreDelta, progress.correctDelta], [2, 2]);
assert.equal(comparableProgress(
  { quizType: "topic", topicId: "t2", totalQuestions: 10, correctCount: 8, score: 8 },
  [{ id: "x", topicId: "t1", totalQuestions: 10, correctCount: 6, score: 6 }]
).comparable, false);

// R15: key knowledge only from real topic fields
assert.equal(keyKnowledgeOfTopic(topics[0]).hasContent, true);
assert.equal(keyKnowledgeOfTopic(topics[1]).hasContent, false);

// R15: spaced schedule due/next/completed, own records only, not mandatory
assert.deepEqual([...SPACED_INTERVALS_DAYS], [1, 3, 7, 21]);
const now = Date.parse("2026-12-25T08:00:00Z");
const schedule = spacedSchedule([
  { id: "s1", type: "spaced_review", learnerId: "u1", status: "scheduled", payload: { dueAt: "2026-12-25T07:00:00Z", stage: 0 } },
  { id: "s2", type: "spaced_review", learnerId: "u1", status: "scheduled", payload: { dueAt: "2026-12-28T08:00:00Z", stage: 1 } },
  { id: "s3", type: "spaced_review", learnerId: "u1", status: "completed", payload: { dueAt: "2026-12-20T08:00:00Z" } },
  { id: "s4", type: "spaced_review", learnerId: "other", status: "scheduled", payload: { dueAt: "2026-12-25T07:00:00Z" } }
], "u1", now);
assert.deepEqual(schedule.due.map(r => r.id), ["s1"]);
assert.equal(schedule.nextDueAt, "2026-12-28T08:00:00Z");
assert.equal(schedule.completedCount, 1);
assert.equal(schedule.mandatory, false);

// R15 backend: spaced 1-3-7-21 progression, wrong resets, other learner refused
const store = new MemoryQualityStore({
  now: "2026-12-25T08:00:00.000Z",
  questions: [{ id: "q1", topicId: "t1", questionText: "Q1", options: ["A", "B"], correctAnswers: [0], explanation: "Vì A" }]
});
const actor = { id: "u1", role: "member", unit: "Ban CHQS xã Yên Thế", organizationName: "Ban CHQS xã Yên Thế" };
const generated = store.generateSpacedReviews(actor as any, "attempt-1",
  [{ id: "q1", topicId: "t1", questionText: "Q1", options: ["A", "B"], correctAnswers: [0] }], { q1: [1] });
assert.equal(generated.length, 1);
assert.equal(String(generated[0].payload.dueAt), "2026-12-26T08:00:00.000Z"); // +1 day
assert.throws(() => store.answerSpacedReview({ ...actor, id: "other" } as any, generated[0].id, 0), /Không tìm thấy/);
assert.throws(() => store.answerSpacedReview(actor as any, generated[0].id, 0), /chưa đến hạn/);

// R15: remediation only for the assigned learner, open tasks only
const tasks = remediationAssignmentsForLearner([
  { id: "a1", topicId: "t1", remediation: true, assignedToUserId: "u1", participantStatus: "not_started" },
  { id: "a2", topicId: "t1", remediation: true, assignedToUserId: "other", participantStatus: "not_started" },
  { id: "a3", topicId: "t1", remediation: true, assignedToUserId: "u1", participantStatus: "completed" },
  { id: "a4", topicId: "t1", remediation: false, assignedToUserId: "u1", participantStatus: "not_started" }
] as any, "u1");
assert.deepEqual(tasks.map(t => t.id), ["a1"]);

// R16: kind distinction practice/mock/official/retest
assert.equal(learnerExamKind({ assessmentType: "review" }), "practice");
assert.equal(learnerExamKind({ assessmentType: "mock" }), "mock");
assert.equal(learnerExamKind({ assessmentType: "official" }), "official");
assert.equal(learnerExamKind({ assessmentType: "official", remediationAssignmentId: "a1" }), "retest");

// R16: classification Quy chế 1018 bands
for (const [score, label] of [[10, "Giỏi"], [8, "Giỏi"], [7.9, "Khá"], [6.6, "Khá"], [6.5, "Đạt"], [5, "Đạt"], [4.9, "Không đạt"]] as const)
  assert.equal(classifyOfficialScore(score), label);

// R16: remaining time from server start, review gating, audience
assert.equal(remainingExamSeconds("2026-12-25T08:00:00Z", 1800, Date.parse("2026-12-25T08:10:00Z")), 1200);
assert.equal(remainingExamSeconds("2026-12-25T08:00:00Z", 1800, Date.parse("2026-12-25T09:00:00Z")), 0);
assert.equal(canReviewExamAnswers({ allowReview: false }), false);
assert.equal(canReviewExamAnswers({ allowReview: true }), true);
assert.equal(examInLearnerAudience({ assignedVillageIds: ["v1"] }, { id: "u1", villageId: "v2" }), false);
assert.equal(examInLearnerAudience({ assignedMilitiaCategories: ["mobile"] }, { id: "u1", militiaCategory: "mobile" }), true);
assert.equal(examInLearnerAudience({}, { id: "u1" }), true);

// R16: offline draft keeps answers only, scoped to user+exam, no result fields
const draft = parseExamDraft(JSON.stringify({
  userId: "u1", examKey: "backend:e1", attemptId: "ea1",
  answers: { q1: [0, 0], q2: ["x"] }, currentQIdx: 2, score: 10
}), "u1", "backend:e1");
assert.deepEqual(draft?.answers, { q1: [0] });
assert.equal(parseExamDraft(JSON.stringify({ userId: "other", examKey: "backend:e1", answers: {} }), "u1", "backend:e1"), null);
assert.ok(examDraftKey("u1", "backend:e1").includes("u1"));

// Source guards: unified learner review area, no generic explanation, no
// official result in localStorage, backend rights/time/anti-duplicate intact.
const practice = read("../src/components/PracticeQuiz.tsx");
for (const label of ["Câu chưa đúng", "Kiến thức trọng tâm", "Ôn ngắt quãng", "Tình huống", "Nhiệm vụ khắc phục",
  "Nhóm nội dung còn yếu", "Làm lại", "Chưa có giải thích đã xác nhận", "không phải nhiệm vụ bắt buộc"])
  assert.ok(practice.includes(label), label);
assert.ok(!practice.includes("đối chiếu đáp án đúng với nội dung tài liệu"));
assert.ok(practice.includes("checkPracticeAnswer"));
const official = read("../src/components/OfficialExam.tsx");
for (const label of ["canReviewExamAnswers", "examDraftKey", "saveExamDraft", "Kiểm tra lại sau khắc phục",
  "Đang mất mạng", "remainingExamSeconds", "getAttemptReview"])
  assert.ok(official.includes(label), label);
assert.ok(!official.includes("explain: answer.topic"));
const examService = read("../src/services/examService.ts");
assert.ok(!examService.includes("Chủ đề: ${question.topic}"));
assert.ok(examService.includes("inFlightSubmits")); // anti-duplicate submit preserved
const server = read("../server.ts");
for (const guard of ["/api/quiz/check-answer", "NOT_REVIEW_QUESTION", "examInAudience",
  "EXAM_TIME_EXPIRED", "ALREADY_SUBMITTED", "remediationBasis", "skipCount"])
  assert.ok(server.includes(guard), guard);
console.log("LEARNER R15-R16 PASS");
