import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  MemoryQualityStore, interactiveAggregate, interactivePhaseAggregate,
  publicInteractiveAggregate, publicInteractiveAnswer, redactInteractiveRecords,
} from "../src/utils/educationQualityRecords.ts";
import { createPoller } from "../src/utils/interactivePolling.ts";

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
  assert.deepEqual(interactiveAggregate([...s.records.values()], "launch1"),
    { total: 2, byChoice: { "1": 1, "0": 1 }, correct: 1, correctRate: 0.5 });
  // Public boundary pre-close: no correct flag anywhere.
  const pub = publicInteractiveAnswer(results[0], s.records.get("launch1"), [...s.records.values()], s.context.now);
  assert.equal(pub.correct, null); assert.equal(pub.record.payload.correct, undefined);
  assert.deepEqual(pub.aggregate, { total: 2, byChoice: { "1": 1, "0": 1 }, correct: null, correctRate: null, revealed: false });
  const listed = redactInteractiveRecords([...s.records.values()], [...s.records.values()], s.context.now);
  assert.ok(listed.filter(r => r.payload.kind === "answer").every(r => r.payload.correct === undefined));
  const phase = interactivePhaseAggregate(listed, "s1");
  assert.equal(phase.phases[0].answers, 2); assert.equal(phase.phases[0].correctRate, null);
  // Deadline is exclusive and closed status blocks answers.
  s.context.now = "2026-01-01T08:30:00Z";
  assert.throws(() => s.answerInteractive(u("u3"), "launch1", 1), /Ngoài thời gian/);
  const after = publicInteractiveAggregate([...s.records.values()], "launch1", s.context.now);
  assert.deepEqual(after, { total: 2, byChoice: { "1": 1, "0": 1 }, correct: 1, correctRate: 0.5, revealed: true });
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

// Apps Script boundary functions behave the same (extracted and executed, not grep).
{
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  const slice = (a: string, b: string) => gs.slice(gs.indexOf(a), gs.indexOf(b));
  const rows: any[] = [
    { id: "launch1", type: "interactive", status: "question", learnerId: "", payload: { kind: "prompt", closesAt: new Date(Date.now() + 60000).toISOString() } },
    { id: "a1", type: "interactive", status: "answered", learnerId: "u1", createdAt: "2026-01-01T08:00:00Z", payload: { kind: "answer", promptId: "launch1", choice: 1, correct: "true", answeredAt: "2026-01-01T08:00:00Z" } },
    { id: "a1dup", type: "interactive", status: "answered", learnerId: "u1", createdAt: "2026-01-01T08:01:00Z", payload: { kind: "answer", promptId: "launch1", choice: 0, correct: "false", answeredAt: "2026-01-01T08:01:00Z" } },
    { id: "a2", type: "interactive", status: "answered", learnerId: "u2", createdAt: "2026-01-01T08:02:00Z", payload: { kind: "answer", promptId: "launch1", choice: 0, correct: "false", answeredAt: "2026-01-01T08:02:00Z" } },
  ];
  const ctx: any = { qualityRows_: () => rows, console };
  vm.createContext(ctx);
  vm.runInContext(slice("function interactiveAnswers_", "function actionInteractiveAnswer_"), ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.interactiveAggregate_("launch1"))),
    { total: 2, byChoice: { "1": 1, "0": 1 }, correct: 1, correctRate: 0.5 });
  const pubAgg = ctx.interactivePublicAggregate_(rows[0]);
  assert.equal(pubAgg.correct, null); assert.equal(pubAgg.correctRate, null); assert.equal(pubAgg.total, 2);
  const redacted = ctx.interactiveRedact_(rows);
  assert.ok(redacted.filter((r: any) => r.payload.kind === "answer").every((r: any) => r.payload.correct === undefined));
  rows[0].status = "closed";
  assert.equal(ctx.interactivePublicAggregate_(rows[0]).correct, 1);
  assert.ok(ctx.interactiveRedact_(rows).some((r: any) => r.payload.correct === "true"));
  // Whole Apps Script source parses.
  new vm.Script(gs);
}

console.log("WP03 INTERACTIVE PASS");
