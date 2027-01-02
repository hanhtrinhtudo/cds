import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  MemoryQualityStore, dedupeInteractiveRecords, interactiveAggregate, interactiveLearnerState,
  interactivePhaseAggregate, interactivePromptState,
  publicInteractiveAggregate, publicInteractiveAnswer, redactInteractiveRecords,
} from "../src/utils/educationQualityRecords.ts";
import { createInFlightDedupe, createPoller , mapInteractiveAggregate } from "../src/utils/interactivePolling.ts";

const unit = "Ban CHQS xã Yên Thế";
const dir = ["m1", "u1", "u2", "u3"].map(id => ({ id, unit, organizationName: unit, role: id === "m1" ? "admin" : "member" }));
const mgr = { id: "m1", role: "admin", organizationName: unit, subjectDirectory: dir };
const u = (id: string) => ({ id, role: "member", organizationName: unit, subjectDirectory: dir });
const questions = [
  { id: "q1", questionText: "Câu 1?", options: ["A", "B", "C"], correctAnswers: [1] },
  { id: "qbad", questionText: "Câu hỏng?", options: ["A", "A"], correctAnswers: [0, 1] },
];
const sessions = [
  { id: "s1", status: "published", startsAt: "2026-01-01T07:00:00Z", endsAt: "2026-01-01T09:00:00Z", participantUserIds: ["u1", "u2", "u3"] },
  { id: "sDraft", status: "draft", startsAt: "2026-01-01T07:00:00Z", endsAt: "2026-01-01T09:00:00Z", participantUserIds: ["u1"] },
];
const participants = ["u1", "u2", "u3"].map(userId => ({ sessionId: "s1", userId, attendanceStatus: "present" }));
const mk = (now = "2026-01-01T08:00:00Z") => new MemoryQualityStore({ questions, sessions, participants, now });
const promptInput = (id: string, over: any = {}) => ({
  id, type: "interactive", status: "question",
  payload: { kind: "prompt", sessionId: "s1", phase: "pre", questionId: "q1",
    opensAt: "2026-01-01T07:30:00Z", closesAt: "2026-01-01T08:30:00Z", ...over },
});

// Publish only valid published session / stage / question bank; server deadline.
{
  const s = mk();
  assert.throws(() => s.upsert(mgr, promptInput("x1", { sessionId: "nope" })), /buổi học tập trung thực tế/);
  assert.throws(() => s.upsert(mgr, promptInput("x2", { sessionId: "sDraft" })), /đã công bố/);
  assert.throws(() => s.upsert(mgr, promptInput("x3", { phase: "middle" })), /pre\/mid\/post/);
  assert.throws(() => s.upsert(mgr, promptInput("x4", { questionId: "nope" })), /ngân hàng/);
  assert.throws(() => s.upsert(mgr, promptInput("x5", { questionId: "qbad" })), /một đáp án đúng/);
  assert.throws(() => s.upsert(mgr, promptInput("x6", { closesAt: "2026-01-01T07:59:00Z" })), /Hạn nhận trả lời/);
  assert.throws(() => s.upsert(mgr, promptInput("x7", { closesAt: "2026-01-01T10:00:00Z" })), /ngoài buổi học/);
  assert.throws(() => new MemoryQualityStore({ now: "2026-01-01T08:00:00Z" }).upsert(mgr, promptInput("x8")), /Chưa xác minh/);
  const p = s.upsert(mgr, promptInput("launch1", { correct: "true", aggregate: "99" })).record;
  assert.equal(p.payload.launchId, "launch1");
  assert.equal(p.payload.correct, undefined);
  assert.equal(p.payload.questionText, "Câu 1?");
  // Same open launch cannot be duplicated; retry of same launch id is idempotent.
  assert.throws(() => s.upsert(mgr, promptInput("launch2")), /không phát trùng/);
  assert.equal(s.upsert(mgr, promptInput("launch1")).idempotent, true);
  // Launch is immutable: deadline/question cannot move after publish.
  assert.throws(() => s.upsert(mgr, { ...promptInput("launch1", { closesAt: "2026-01-01T08:45:00Z" }) }, 1), /Không đổi/);
}

// One answer per learner per launch, idempotent under concurrency, server grading,
// no correctness leak pre-close, exact aggregate after close, relaunch is a new launch.
{
  const s = mk();
  s.upsert(mgr, promptInput("launch1"));
  const results = await Promise.all([
    Promise.resolve().then(() => s.answerInteractive(u("u1"), "launch1", 1)),
    Promise.resolve().then(() => s.answerInteractive(u("u1"), "launch1", 0)),
    Promise.resolve().then(() => s.answerInteractive(u("u1"), "launch1", 2)),
  ]);
  assert.equal(results.filter(r => r.created).length, 1);
  assert.equal(results.filter(r => r.idempotent).length, 2);
  assert.ok(results.every(r => r.record.id === "interactive_answer_launch1_u1"));
  assert.ok(results.every(r => r.record.payload.choice === 1 && r.correct === true));
  s.answerInteractive(u("u2"), "launch1", 0);
  // Legacy duplicate row for same learner/launch must not inflate counts.
  const dup: any = { ...results[0].record, id: "legacy_dup", payload: { ...results[0].record.payload, choice: 0, correct: "false", answeredAt: "2026-01-01T08:01:00Z" } };
  s.records.set(dup.id, dup);
  // Complete aggregate: per-option counts include zero-count options;
  // participants/unanswered are null (unknown), never fabricated, when no
  // roster is supplied.
  assert.deepEqual(interactiveAggregate([...s.records.values()], "launch1"),
    { promptId: "launch1", total: 2, answered: 2, participants: null, registeredParticipants: null,
      unanswered: null, answeredOutsideRoster: null, byChoice: { "0": 1, "1": 1, "2": 0 },
      options: [{ choice: 0, count: 1 }, { choice: 1, count: 1 }, { choice: 2, count: 0 }],
      correct: 1, incorrect: 1, correctRate: 0.5 });
  // Public boundary pre-close: no correct flag anywhere, and the learner
  // who just answered does not see the live per-option distribution.
  const pub = publicInteractiveAnswer(results[0], s.records.get("launch1"), [...s.records.values()], s.context.now);
  assert.equal(pub.correct, null); assert.equal(pub.record.payload.correct, undefined);
  assert.equal(pub.state, "open");
  assert.deepEqual(pub.aggregate, { promptId: "launch1", total: 2, answered: 2, participants: null,
    registeredParticipants: null, unanswered: null, answeredOutsideRoster: null,
    byChoice: { "0": null, "1": null, "2": null },
    options: [{ choice: 0, count: null }, { choice: 1, count: null }, { choice: 2, count: null }],
    correct: null, incorrect: null, correctRate: null, state: "open", revealed: false });
  const listed = redactInteractiveRecords([...s.records.values()], [...s.records.values()], s.context.now);
  assert.ok(listed.filter(r => r.payload.kind === "answer").every(r => r.payload.correct === undefined));
  const phase = interactivePhaseAggregate(listed, "s1");
  assert.equal(phase.phases[0].answers, 2); assert.equal(phase.phases[0].correctRate, null);
  // Deadline is exclusive and closed status blocks answers.
  s.context.now = "2026-01-01T08:30:00Z";
  assert.throws(() => s.answerInteractive(u("u3"), "launch1", 1), /Ngoài thời gian/);
  const after = publicInteractiveAggregate([...s.records.values()], "launch1", s.context.now);
  assert.deepEqual(after, { promptId: "launch1", total: 2, answered: 2, participants: null,
    registeredParticipants: null, unanswered: null, answeredOutsideRoster: null,
    byChoice: { "0": 1, "1": 1, "2": 0 },
    options: [{ choice: 0, count: 1 }, { choice: 1, count: 1 }, { choice: 2, count: 0 }],
    correct: 1, incorrect: 1, correctRate: 0.5, state: "closed", revealed: true });
  // Close then relaunch same session/phase/question: unique launch, learner may answer again.
  s.context.now = "2026-01-01T08:10:00Z";
  const cur = s.records.get("launch1")!;
  s.upsert(mgr, { id: "launch1", type: "interactive", status: "closed", payload: { ...cur.payload } }, cur.version);
  assert.throws(() => s.answerInteractive(u("u3"), "launch1", 1), /Ngoài thời gian/);
  s.upsert(mgr, promptInput("launch2"));
  const again = s.answerInteractive(u("u1"), "launch2", 0);
  assert.equal(again.created, true);
  assert.equal(again.record.payload.launchId, "launch2");
  assert.equal(interactiveAggregate([...s.records.values()], "launch2").total, 1);
  assert.equal(interactiveAggregate([...s.records.values()], "launch1").total, 2);
}

// Polling: no overlap, exponential backoff, stop + session guard.
{
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const fake = {
    setTimeoutFn: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutFn: () => {},
  };
  let calls = 0, concurrent = 0, maxConcurrent = 0, session = "a";
  const poller = createPoller({
    intervalMs: 100, maxBackoffMs: 1000, ...fake,
    shouldContinue: () => session === "a",
    task: async () => {
      calls++; concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent);
      await new Promise(r => setTimeout(r, 5)); concurrent--;
      if (calls <= 2) throw new Error("net");
    },
  });
  poller.start(); poller.start();
  assert.equal(timers.length, 1);
  const runNext = async () => { const t = timers.shift()!; t.fn(); await new Promise(r => setTimeout(r, 15)); return t.ms; };
  assert.equal(await runNext(), 100);
  assert.equal(timers[0].ms, 200); // backoff after 1st failure
  await runNext();
  assert.equal(timers[0].ms, 400); // backoff after 2nd failure
  await runNext();
  assert.equal(timers[0].ms, 100); // reset after success
  assert.equal(maxConcurrent, 1);
  session = "b"; // session changed: guard stops further polling
  await runNext();
  assert.equal(calls, 3); assert.equal(timers.length, 0); assert.equal(poller.stopped, true);
  const p2 = createPoller({ intervalMs: 100, ...fake, task: async () => { calls++; } });
  p2.start(); p2.stop();
  const t = timers.shift()!; t.fn(); await new Promise(r => setTimeout(r, 10));
  assert.equal(calls, 3);
}


// Duplicate question display root cause: concurrent/legacy twin launches
// (different ids, same session+phase+question, overlapping window) collapse
// to one canonical question in data/state; answers on either copy count
// once, and answering the twin id is idempotent with the canonical launch.
{
  const s = mk();
  s.upsert(mgr, promptInput("launch1"));
  const twin: any = { ...s.records.get("launch1"), id: "launch1_twin",
    payload: { ...s.records.get("launch1")!.payload, launchId: "launch1_twin" } };
  s.records.set(twin.id, twin);
  // Two learners concurrently, one via the twin id, plus retries.
  const [a1, a2, retry1, retry2] = await Promise.all([
    Promise.resolve().then(() => s.answerInteractive(u("u1"), "launch1_twin", 1)),
    Promise.resolve().then(() => s.answerInteractive(u("u2"), "launch1", 0)),
    Promise.resolve().then(() => s.answerInteractive(u("u1"), "launch1", 2)),
    Promise.resolve().then(() => s.answerInteractive(u("u2"), "launch1_twin", 1)),
  ]);
  assert.equal(a1.created, true); assert.equal(a2.created, true);
  assert.equal(retry1.idempotent, true); assert.equal(retry2.idempotent, true);
  assert.equal(a1.record.payload.promptId, "launch1");
  assert.equal(retry1.record.id, a1.record.id); assert.equal(retry2.record.id, a2.record.id);
  assert.equal(a1.record.payload.choice, 1); assert.equal(a2.record.payload.choice, 0);
  // Display state: exactly one prompt, answered state consistent per learner.
  const listed = s.list(u("u1"));
  const prompts = listed.filter(r => r.payload.kind === "prompt");
  assert.equal(prompts.length, 1); assert.equal(prompts[0].id, "launch1");
  assert.equal(prompts[0].payload.state, "open");
  assert.equal(prompts[0].payload.myAnswered, "true");
  assert.equal(prompts[0].payload.canAnswer, "false");
  const listedU3 = s.list(u("u3")).filter(r => r.payload.kind === "prompt");
  assert.equal(listedU3[0].payload.myAnswered, "false");
  assert.equal(listedU3[0].payload.canAnswer, "true");
  assert.deepEqual(interactiveLearnerState([...s.records.values()], "launch1_twin", "u1", s.context.now),
    { promptId: "launch1", state: "open", answered: true, canAnswer: false, revealed: false });
  // Aggregate completeness with roster: 3 eligible, 2 answered, 1 correct,
  // per-option incl. zero, 1 unanswered. Manager pre-close sees counts but
  // no correctness; learner pre-close sees neither counts nor correctness.
  const aggOpts = { participants, sessionId: "s1" };
  const mgrAgg = publicInteractiveAggregate([...s.records.values()], "launch1_twin", s.context.now, { ...aggOpts, audience: "manager" });
  assert.equal(mgrAgg.promptId, "launch1");
  assert.equal(mgrAgg.participants, 3); assert.equal(mgrAgg.registeredParticipants, 3);
  assert.equal(mgrAgg.answered, 2); assert.equal(mgrAgg.unanswered, 1);
  assert.deepEqual(mgrAgg.byChoice, { "0": 1, "1": 1, "2": 0 });
  assert.equal(mgrAgg.correct, null); assert.equal(mgrAgg.correctRate, null); assert.equal(mgrAgg.revealed, false);
  const learnerAgg = publicInteractiveAggregate([...s.records.values()], "launch1", s.context.now, { ...aggOpts, audience: "learner" });
  assert.deepEqual(learnerAgg.byChoice, { "0": null, "1": null, "2": null });
  assert.equal(learnerAgg.answered, 2); assert.equal(learnerAgg.unanswered, 1);
  // Phase aggregate does not double-count the twin.
  const phase = interactivePhaseAggregate([...s.records.values()], "s1");
  assert.equal(phase.phases[0].prompts, 1); assert.equal(phase.phases[0].answers, 2);
  // After close the complete aggregate is revealed exactly once.
  s.context.now = "2026-01-01T08:30:00Z";
  const closedAgg = publicInteractiveAggregate([...s.records.values()], "launch1", s.context.now, aggOpts);
  assert.equal(closedAgg.state, "closed"); assert.equal(closedAgg.revealed, true);
  assert.equal(closedAgg.correct, 1); assert.equal(closedAgg.incorrect, 1);
  assert.equal(closedAgg.answered + (closedAgg.unanswered ?? 0), closedAgg.participants);
}

// Contradictory states: expired-but-"question" reads closed everywhere and
// no longer blocks relaunch; scheduled reads scheduled and accepts nothing;
// closing still works after the session completed.
{
  const s = mk();
  s.upsert(mgr, promptInput("launch1"));
  s.context.now = "2026-01-01T08:31:00Z"; // past closesAt, status still question
  assert.equal(interactivePromptState(s.records.get("launch1"), s.context.now), "closed");
  const listed = s.list(u("u1")).filter(r => r.payload.kind === "prompt");
  assert.equal(listed[0].status, "closed"); assert.equal(listed[0].payload.state, "closed");
  assert.equal(listed[0].payload.canAnswer, "false");
  assert.deepEqual(interactiveLearnerState([...s.records.values()], "launch1", "u1", s.context.now),
    { promptId: "launch1", state: "closed", answered: false, canAnswer: false, revealed: true });
  // Relaunch same session/phase/question without manual close: allowed, and
  // the expired launch remains a distinct history record.
  s.context.now = "2026-01-01T08:35:00Z";
  s.upsert(mgr, promptInput("launch2", { opensAt: "2026-01-01T08:35:00Z", closesAt: "2026-01-01T08:55:00Z" }));
  assert.equal(s.list(u("u1")).filter(r => r.payload.kind === "prompt").length, 2);
  assert.equal(s.answerInteractive(u("u1"), "launch2", 1).created, true);
  // Scheduled launch: not open, not revealed, no answer, no leak.
  const s2 = mk("2026-01-01T07:00:00Z");
  s2.upsert(mgr, promptInput("future1", { opensAt: "2026-01-01T07:30:00Z", closesAt: "2026-01-01T08:30:00Z" }));
  assert.equal(interactivePromptState(s2.records.get("future1"), s2.context.now), "scheduled");
  assert.throws(() => s2.answerInteractive(u("u1"), "future1", 1), /Ngoài thời gian/);
  const schedAgg = publicInteractiveAggregate([...s2.records.values()], "future1", s2.context.now);
  assert.equal(schedAgg.state, "scheduled"); assert.equal(schedAgg.revealed, false); assert.equal(schedAgg.correct, null);
  assert.equal(s2.list(u("u1")).find(r => r.id === "future1")!.payload.canAnswer, "false");
  // Close after session completed: not stuck open.
  const s3 = mk();
  s3.upsert(mgr, promptInput("launch1"));
  s3.context.sessions = sessions.map(x => x.id === "s1" ? { ...x, status: "completed" } : x);
  const cur = s3.records.get("launch1")!;
  const closed = s3.upsert(mgr, { id: "launch1", type: "interactive", status: "closed", payload: { ...cur.payload } }, cur.version);
  assert.equal(closed.record.status, "closed");
  assert.equal(closed.record.payload.questionText, "Câu 1?");
  // Absent roster members are registered but not eligible participants.
  const s4 = new MemoryQualityStore({ questions, sessions, now: "2026-01-01T08:00:00Z",
    participants: [{ sessionId: "s1", userId: "u1", attendanceStatus: "present" },
      { sessionId: "s1", userId: "u2", attendanceStatus: "present" },
      { sessionId: "s1", userId: "u3", attendanceStatus: "absent" }] });
  s4.upsert(mgr, promptInput("launch1"));
  const ans = s4.answerInteractive(u("u1"), "launch1", 1);
  assert.equal(ans.aggregate.participants, 2);
  assert.equal(ans.aggregate.registeredParticipants, 3);
  assert.equal(ans.aggregate.answered, 1); assert.equal(ans.aggregate.unanswered, 1);
}

// In-flight submit dedupe: concurrent same-key calls share one request;
// different keys (other learner/launch) never merge; key frees on settle.
{
  const dedupe = createInFlightDedupe();
  let calls = 0;
  const task = async () => { const n = ++calls; await new Promise(r => setTimeout(r, 5)); return n; };
  const [r1, r2, r3] = await Promise.all([dedupe.run("s:launch1", task), dedupe.run("s:launch1", task), dedupe.run("s:launch2", task)]);
  assert.equal(r1, r2); assert.notEqual(r1, r3); assert.equal(calls, 2);
  assert.equal(dedupe.size, 0);
  await dedupe.run("s:launch1", task); assert.equal(calls, 3);
  await assert.rejects(Promise.all([dedupe.run("bad", async () => { throw new Error("net"); }),
    dedupe.run("bad", async () => 1)]), /net/);
  assert.equal(dedupe.size, 0);
}

// Apps Script boundary functions behave the same (extracted and executed, not grep).
{
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  const slice = (a: string, b: string) => gs.slice(gs.indexOf(a), gs.indexOf(b));
  const opensAt = new Date(Date.now() - 60000).toISOString();
  const closesAt = new Date(Date.now() + 60000).toISOString();
  const promptPayload = { kind: "prompt", sessionId: "s1", phase: "pre", questionId: "q1", opensAt, closesAt, optionsJson: JSON.stringify(["A", "B", "C"]) };
  const rows: any[] = [
    { id: "launch1", type: "interactive", status: "question", learnerId: "", createdAt: "2026-01-01T07:59:00Z", version: 1, payload: { ...promptPayload } },
    // Legacy twin launch: same session+phase+question, overlapping window.
    { id: "launch1_twin", type: "interactive", status: "question", learnerId: "", createdAt: "2026-01-01T07:59:30Z", version: 1, payload: { ...promptPayload, launchId: "launch1_twin" } },
    { id: "a1", type: "interactive", status: "answered", learnerId: "u1", createdAt: "2026-01-01T08:00:00Z", payload: { kind: "answer", promptId: "launch1_twin", choice: 1, correct: "true", answeredAt: "2026-01-01T08:00:00Z" } },
    { id: "a1dup", type: "interactive", status: "answered", learnerId: "u1", createdAt: "2026-01-01T08:01:00Z", payload: { kind: "answer", promptId: "launch1", choice: 0, correct: "false", answeredAt: "2026-01-01T08:01:00Z" } },
    { id: "a2", type: "interactive", status: "answered", learnerId: "u2", createdAt: "2026-01-01T08:02:00Z", payload: { kind: "answer", promptId: "launch1", choice: 0, correct: "false", answeredAt: "2026-01-01T08:02:00Z" } },
  ];
  const roster = [
    { sessionId: "s1", userId: "u1", attendanceStatus: "present" },
    { sessionId: "s1", userId: "u2", attendanceStatus: "present" },
    { sessionId: "s1", userId: "u3", attendanceStatus: "present" },
    { sessionId: "s1", userId: "u4", attendanceStatus: "absent" },
  ];
  const ctx: any = { qualityRows_: () => rows, console };
  vm.createContext(ctx);
  vm.runInContext(slice("function interactivePromptState_", "function actionInteractiveAnswer_"), ctx);
  // Canonical + dedupe + complete aggregate: twin collapses, duplicate answer
  // counts once, per-option zeros present, roster eligible excludes absent.
  assert.equal(ctx.interactiveCanonicalPromptId_(rows, "launch1_twin"), "launch1");
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.interactiveAggregate_("launch1_twin", { records: rows, participants: roster, sessionId: "s1" }))),
    { promptId: "launch1", total: 2, answered: 2, participants: 3, registeredParticipants: 4,
      unanswered: 1, answeredOutsideRoster: 0, byChoice: { "0": 1, "1": 1, "2": 0 },
      options: [{ choice: 0, count: 1 }, { choice: 1, count: 1 }, { choice: 2, count: 0 }],
      correct: 1, incorrect: 1, correctRate: 0.5 });
  // No roster supplied and no centralized source: participants unknown, not 0.
  assert.equal(ctx.interactiveAggregate_("launch1", { records: rows }).participants, null);
  // Learner pre-close: no correctness and no live per-option distribution.
  const learnerAgg = ctx.interactivePublicAggregate_(rows[0], { records: rows, participants: roster, sessionId: "s1", audience: "learner" });
  assert.equal(learnerAgg.correct, null); assert.equal(learnerAgg.correctRate, null);
  assert.deepEqual(JSON.parse(JSON.stringify(learnerAgg.byChoice)), { "0": null, "1": null, "2": null });
  assert.deepEqual([learnerAgg.participants, learnerAgg.answered, learnerAgg.unanswered, learnerAgg.state, learnerAgg.revealed], [3, 2, 1, "open", false]);
  // Manager pre-close: distribution + participation, still no correctness.
  const managerAgg = ctx.interactivePublicAggregate_(rows[1], { records: rows, participants: roster, sessionId: "s1", audience: "manager" });
  assert.deepEqual(JSON.parse(JSON.stringify(managerAgg.byChoice)), { "0": 1, "1": 1, "2": 0 });
  assert.equal(managerAgg.correct, null); assert.equal(managerAgg.promptId, "launch1");
  // Redact/dedupe/effective state: one prompt, myAnswered consistent, no leak.
  const redacted = ctx.interactiveRedact_(rows, "u1");
  const prompts = redacted.filter((r: any) => r.payload.kind === "prompt");
  assert.equal(prompts.length, 1); assert.equal(prompts[0].id, "launch1");
  assert.deepEqual([prompts[0].payload.state, prompts[0].payload.myAnswered, prompts[0].payload.canAnswer], ["open", "true", "false"]);
  assert.ok(redacted.filter((r: any) => r.payload.kind === "answer").every((r: any) => r.payload.correct === undefined && r.payload.promptId === "launch1"));
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.interactiveLearnerState_(rows, "launch1_twin", "u3"))),
    { promptId: "launch1", state: "open", answered: false, canAnswer: true, revealed: false });
  // Expired-but-"question" reads closed everywhere and reveals exactly once.
  rows[0].payload.closesAt = new Date(Date.now() - 1000).toISOString();
  rows[1].payload.closesAt = rows[0].payload.closesAt;
  const expired = ctx.interactiveRedact_(rows, "u1").filter((r: any) => r.payload.kind === "prompt");
  assert.deepEqual([expired[0].status, expired[0].payload.state, expired[0].payload.canAnswer], ["closed", "closed", "false"]);
  const closedAgg = ctx.interactivePublicAggregate_(rows[0], { records: rows, participants: roster, sessionId: "s1", audience: "learner" });
  assert.deepEqual([closedAgg.state, closedAgg.revealed, closedAgg.correct, closedAgg.incorrect], ["closed", true, 1, 1]);
  assert.ok(ctx.interactiveRedact_(rows, "u1").some((r: any) => r.payload.correct === "true"));
  // Duplicate guard only blocks still-live launches; quality_record_upsert
  // path is serialized by LockService inside qualityUpsert_ (non-internal).
  assert.ok(gs.includes("r.status!=='closed'&&Date.parse(r.payload.closesAt)>Date.now()"), "duplicate guard closesAt>now");
  assert.ok(gs.includes("const lock=actor.__internal?null:LockService.getScriptLock();if(lock)lock.waitLock(30000);"), "quality upsert lock");
  assert.ok(gs.includes("audience:'learner'") && gs.includes("audience:'manager'"), "answer learner / aggregate manager audience");
  // Concurrent answers: per-execution quality-row cache (invalidated on
  // write) + 45s lock wait, so 2 learners + retries do not lock-timeout.
  assert.ok(gs.includes("l.waitLock(45000)"), "interactive lock wait 45s");
  assert.ok(gs.includes("QUALITY_ROWS_CACHE_=null;"), "quality cache invalidated on write");
  assert.ok(gs.includes("interactiveRedact_([saved.record],actor.id,all.concat([saved.record]))"), "answer redact reuses records");
  // Whole Apps Script source parses.
  new vm.Script(gs);
  // Express repository mirrors roster+audience wiring.
  const repo = readFileSync(new URL("../src/db/repositories/educationQualityRepository.ts", import.meta.url), "utf8");
  assert.ok(repo.includes("interactiveRosterOpts(records,promptId,context)"), "Express aggregate roster");
  assert.ok(repo.includes('audience:"manager"'), "Express aggregate manager audience");
  assert.ok(repo.includes("interactiveRosterOpts(records,promptId,store.context)"), "Express answer roster");
  assert.ok(repo.includes("interactiveRosterOpts(racedRecords,promptId,raced.context)"), "Express raced answer roster");
}

// INT-03 UI mapping: backend aggregate verbatim — registered 3, eligible 2
// (1 absent), answered 2, unanswered 0, participation 100%, correct 1/2=50%.
{
  const view = mapInteractiveAggregate({ registeredParticipants: 3, participants: 2, answered: 2, total: 2,
    unanswered: 0, byChoice: { "0": 1, "1": 1, "2": 0 }, correct: 1, incorrect: 1, correctRate: 0.5,
    revealed: true, state: "closed" })!;
  assert.deepEqual([view.registered, view.eligible, view.answered, view.unanswered,
    view.participationRate, view.correct, view.correctRate], [3, 2, 2, 0, 1, 1, 0.5]);
  // Pre-close learner aggregate: correctness + distribution stay withheld.
  const pre = mapInteractiveAggregate({ registeredParticipants: 3, participants: 2, answered: 1,
    unanswered: 1, byChoice: { "0": null, "1": null }, correct: null, correctRate: null,
    revealed: false, state: "open" })!;
  assert.deepEqual([pre.participationRate, pre.correct, pre.correctRate, pre.byChoice["0"]], [0.5, null, null, null]);
  // Even a leaked correct value is never shown before reveal.
  assert.equal(mapInteractiveAggregate({ participants: 2, answered: 2, correct: 2, correctRate: 1, revealed: false })!.correct, null);
  assert.equal(mapInteractiveAggregate(null), null);
  const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
  assert.ok(ui.includes("educationQualityService.interactiveAggregate(id)"), "UI fetches backend aggregate");
  assert.ok(ui.includes("mapInteractiveAggregate"), "UI maps backend aggregate");
  assert.ok(!ui.includes("participantIds.length - answers.length"), "UI never self-computes unanswered");
  assert.ok(ui.includes("Quân số đăng ký") && ui.includes("Đủ điều kiện trả lời") && ui.includes("Tỷ lệ tham gia tương tác"), "UI labels registered/eligible/participation");
}
console.log("WP03 INTERACTIVE PASS");
