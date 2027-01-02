// WP-03 REM-01..04 — remediation linked source, completion, retest separate
// + idempotent, before/after preserved. Behavioral on pure helpers +
// completionEvidence; source-mirror checks for Express / Apps Script TEST /
// client wiring (runtime TEST verification is separate, owner-deployed).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyzeRemediation, compareRemediation, findRemediationAssignment, remediationCompletionState, selectRemediationComparison, validateRetestStart } from "../src/utils/remediation.ts";
import { completionEvidence } from "../src/utils/learningParticipation.ts";

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };

const topics = [{ id: "t1", title: "Chuyên đề 1" }, { id: "t2", title: "Chuyên đề 2" }];
const questions: any[] = [
  { id: "q1", topicId: "t1", questionText: "1", options: ["A", "B"], correctAnswers: [0], explanation: "e" },
  { id: "q2", topicId: "t1", questionText: "2", options: ["A", "B"], correctAnswers: [0], explanation: "e" },
  { id: "q3", topicId: "t2", questionText: "3", options: ["A", "B"], correctAnswers: [0], explanation: "e" },
];
const source = { id: "src1", userId: "u1", examId: "exam1", status: "graded", score: 3.3, classification: "Chưa đạt", submittedAt: "2026-12-26T01:00:00.000Z", answers: { q1: [1], q2: [1], q3: [0] } };
const assignment: any = { id: "rem1", assignedToUserId: "u1", topicId: "t1", sourceAttemptId: "src1", remediation: true, required: true, participantStatus: "not_started", progressPercent: 0, createdAt: "2026-12-26T02:00:00.000Z", history: [{ action: "remedial_assigned", sourceAttemptId: "src1" }] };

ok("REM-01 weak topic from source answers only; unmapped never recommended", () => {
  const a = analyzeRemediation(source.answers, questions, topics);
  assert.deepEqual(a.weakTopics.map((x: any) => [x.topicId, x.wrong, x.total]), [["t1", 2, 2]]);
  assert.deepEqual(a.recommendations.map((x: any) => x.topicId), ["t1"]);
  const unmapped = analyzeRemediation({ qx: [1] }, [{ id: "qx", subject: "Lạ", options: ["A", "B"], correctAnswers: [0] } as any], topics);
  assert.equal(unmapped.unmappedWrongCount, 1); assert.equal(unmapped.recommendations.length, 0);
});

ok("REM-01 one remediation per learner+topic+source in any status (retry dedupes)", () => {
  for (const participantStatus of ["not_started", "in_progress", "completed", "exempt", "equivalent", "overdue"])
    assert.equal(findRemediationAssignment([{ ...assignment, participantStatus }], "u1", "t1", "src1")?.id, "rem1", participantStatus);
  assert.equal(findRemediationAssignment([assignment], "u2", "t1", "src1"), null);
  assert.equal(findRemediationAssignment([assignment], "u1", "t2", "src1"), null);
  assert.equal(findRemediationAssignment([assignment], "u1", "t1", "src2"), null);
  assert.equal(findRemediationAssignment([{ ...assignment, remediation: false, sourceAttemptId: "" }], "u1", "t1", "src1"), null);
});

ok("REM-02 completion only 100% + complete evidence on linked remediation; repeat idempotent", () => {
  assert.deepEqual(remediationCompletionState(assignment, 100, { complete: true }), { done: true, idempotent: false, participantStatus: "completed", code: null });
  assert.equal(remediationCompletionState(assignment, 100, { complete: false }).done, false);
  assert.equal(remediationCompletionState(assignment, 99, { complete: true }).done, false);
  assert.equal(remediationCompletionState({ ...assignment, sourceAttemptId: "" }, 100, { complete: true }).code, "REMEDIATION_NOT_LINKED");
  assert.deepEqual(remediationCompletionState({ ...assignment, participantStatus: "completed" }, 0, { complete: false }),
    { done: true, idempotent: true, participantStatus: "completed", code: null });
  // Evidence must post-date the assignment and be current-approved (WP-01).
  const refl = (status: string, at: string) => [{ type: "reflection", learnerId: "u1", status, createdAt: at, updatedAt: at, payload: { topicId: "t1", assignmentId: "rem1", situationResponse: "x", commitment: "y" } }];
  const quiz = (score: number, at: string) => [{ userId: "u1", topicId: "t1", status: "submitted", score, totalQuestions: 10, correctCount: score, gradedByBackend: true, submittedAt: at, assignmentId: "rem1" }];
  const after = "2026-12-26T03:00:00.000Z", before = "2026-12-26T01:30:00.000Z";
  assert.equal(completionEvidence(refl("reviewed", after), quiz(6, after), "u1", "t1", assignment).complete, true);
  assert.equal(completionEvidence(refl("reviewed", before), quiz(10, before), "u1", "t1", assignment).complete, false);
  assert.equal(completionEvidence(refl("returned", after), quiz(10, after), "u1", "t1", assignment).complete, false);
  assert.equal(completionEvidence(refl("reviewed", after), quiz(5, after), "u1", "t1", assignment).complete, false);
});

ok("REM-03 retest separate: completed+topic guard, baseline=source, resume, one graded only", () => {
  const done = { ...assignment, participantStatus: "completed" };
  assert.equal(validateRetestStart({ assignment, userId: "u1", examTopicIds: ["t1"], attempts: [] }).code, "REMEDIATION_NOT_COMPLETED");
  assert.equal(validateRetestStart({ assignment: done, userId: "u2", examTopicIds: ["t1"], attempts: [] }).code, "REMEDIATION_NOT_LINKED");
  assert.equal(validateRetestStart({ assignment: done, userId: "u1", examTopicIds: ["t2"], attempts: [] }).code, "RETEST_TOPIC_MISMATCH");
  const start = validateRetestStart({ assignment: done, userId: "u1", examTopicIds: ["t1"], attempts: [source] });
  assert.deepEqual([start.ok, start.baselineAttemptId, start.resumeAttempt], [true, "src1", null]);
  const inProgress = { id: "re0", remediationAssignmentId: "rem1", baselineAttemptId: "src1", status: "in_progress" };
  assert.equal(validateRetestStart({ assignment: done, userId: "u1", examTopicIds: ["t1"], attempts: [inProgress] }).resumeAttempt?.id, "re0");
  const graded = { id: "re1", remediationAssignmentId: "rem1", baselineAttemptId: "src1", status: "graded", score: 8 };
  const again = validateRetestStart({ assignment: done, userId: "u1", examTopicIds: ["t1"], attempts: [graded] });
  assert.deepEqual([again.ok, again.code, again.existingRetest?.id], [false, "RETEST_ALREADY_DONE", "re1"]);
});

ok("REM-04 before/after: delta, history preserved, unrelated/same-id excluded, no-retest null", () => {
  const retest = { id: "re1", remediationAssignmentId: "rem1", baselineAttemptId: "src1", status: "graded", score: 8, classification: "Giỏi", submittedAt: "2026-12-26T05:00:00.000Z" };
  const c = selectRemediationComparison(assignment, source, [source, retest,
    { id: "other", remediationAssignmentId: "remX", status: "graded", score: 10, submittedAt: "2026-12-26T06:00:00.000Z" },
    { id: "wrongbase", remediationAssignmentId: "rem1", baselineAttemptId: "src9", status: "graded", score: 10, submittedAt: "2026-12-26T07:00:00.000Z" }]);
  assert.deepEqual([c.before?.attemptId, c.before?.score, c.after?.attemptId, c.after?.score, c.delta, c.historyPreserved], ["src1", 3.3, "re1", 8, 4.7, true]);
  const none = selectRemediationComparison(assignment, source, [source]);
  assert.deepEqual([none.after, none.delta, none.historyPreserved], [null, null, false]);
  assert.deepEqual([compareRemediation(source, source).delta, compareRemediation(source, source).historyPreserved], [null, false]);
  assert.equal(compareRemediation(null, retest).before, null);
});

ok("REM-01..04 Express + Apps Script TEST + client mirrors wired", () => {
  const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  for (const needle of ["findRemediationAssignment(await dbEngine.getAssignments(),target.id,topicId,attempt.id)",
    "selectRemediationComparison(assignment,before,attempts)", "validateRetestStart({assignment,userId:user.id,examTopicIds:exam.topicIds,attempts:userAttempts})",
    "RETEST_ALREADY_DONE", "sourceAttemptId:attempt.id,remediation:true"])
    assert.ok(server.includes(needle), `server: ${needle}`);
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  for (const needle of ["x.sourceAttemptId===String(r.ResultID);})[0];", // dedupe any status
    "String(r.RemediationAssignmentID||'')===remediationId", "deduplicated:true",
    "!r.RemediationAssignmentID", "historyPreserved:distinct", "BaselineAttemptID:baseline"])
    assert.ok(gs.includes(needle), `gs: ${needle}`);
  assert.ok(!gs.includes("const dup=makeRowMap_(sh).rows.some(function(r){return String(r.ExamID)===String(body.examId)&&String(r.UserID)===actor.id;});"),
    "gs: same-exam retest no longer blocked by baseline attempt");
  const svc = readFileSync(new URL("../src/services/examService.ts", import.meta.url), "utf8");
  assert.ok(svc.includes("remediationAssignmentId: link?.remediationAssignmentId"), "client sends retest link");
  const ui = readFileSync(new URL("../src/components/OfficialExam.tsx", import.meta.url), "utf8");
  assert.ok(ui.includes("remediationAssignmentId: activeAttempt.remediationAssignmentId"), "UI passes retest link");
});

console.log(`wp03-remediation: ${passed}/${passed} PASS`);
