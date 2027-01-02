// WP-03 batch 2 — ASSIGN + centralized SESSION behavioral tests.
// Exercises the shared backend guards (src/utils/assignSessionGuards.ts, used
// by Express server.ts) and the Apps Script mirror wp03AssignSessionAssert_
// extracted from both TEST and Production sources, plus wiring checks that
// the actions/routes actually call the guards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  resolvePlanLessonTrace, assertAssignDeadline, assertExplicitRecipients,
  assertSessionCreate, assertSessionTransition, learnerCanSeeSession,
  findOperation, operationFingerprint, legacyTopicTrace,
} from "../src/utils/assignSessionGuards.ts";

const unit = "Ban CHQS xã Yên Thế";
const actor = { id: "o1", role: "political_officer", organizationName: unit };
// Bản ghi plan chỉ còn là dữ liệu lịch sử trong kho: giao bài/học tập trung
// không được phụ thuộc trạng thái/thời gian của nó nữa.
const historicalPlan = (status = "approved", extra: any = {}) => ({
  id: "p1", type: "plan", status, unit, version: 3,
  payload: { title: "Kế hoạch lịch sử quý I", startsAt: "2026-01-01T08:00:00.000Z", endsAt: "2026-03-31T08:00:00.000Z" }, ...extra,
});
const lesson = (status = "published", extra: any = {}) => ({
  id: "l1", type: "lesson", status, unit, version: 4,
  payload: { title: "Bài 1", topicId: "t1", versionLabel: "1.0" }, ...extra,
});
const records = [historicalPlan(), lesson()];
const now = new Date("2026-01-15T08:00:00.000Z");
let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => void) => { try { fn(); } catch (e: any) { return e.code || e.message; } throw new Error("expected throw"); };

// ---------- ASSIGN: lesson trace, no plan ----------
ok("ASSIGN published lesson without plan traces lesson version only", () => {
  const t = resolvePlanLessonTrace(records, { topicId: "t1" }, actor);
  assert.deepEqual([t.planId, t.planVersion, t.planStatus, t.lessonId, t.lessonVersion, t.topicId],
    ["", "", "", "l1", "1.0", "t1"]);
  // Trạng thái plan lịch sử và planId cũ gửi kèm đều không còn là điều kiện.
  for (const status of ["draft", "registered", "approved", "active", "closed"])
    assert.equal(resolvePlanLessonTrace([historicalPlan(status), lesson()], { lessonId: "l1", planId: "pX" }, actor).lessonId, "l1");
  assert.equal(resolvePlanLessonTrace([lesson()], { topicId: "t1" }, actor).lessonId, "l1");
  // Direct lesson without topicId resolves by lesson id; stale planId ignored.
  const direct = { ...lesson(), payload: { title: "Bài 1", planId: "p1", versionLabel: "1.0" } };
  assert.equal(resolvePlanLessonTrace([historicalPlan(), direct], { topicId: "l1" }, actor).topicId, "l1");
});
ok("ASSIGN draft/retired/out-of-scope/ambiguous lesson blocked, plan state irrelevant", () => {
  assert.equal(code(() => resolvePlanLessonTrace([historicalPlan(), lesson("draft")], { topicId: "t1" }, actor)), "LESSON_NOT_PUBLISHED");
  assert.equal(code(() => resolvePlanLessonTrace([historicalPlan(), lesson("retired")], { topicId: "t1" }, actor)), "LESSON_NOT_PUBLISHED");
  assert.equal(code(() => resolvePlanLessonTrace(records, { topicId: "nope" }, actor)), "LESSON_NOT_FOUND");
  assert.equal(code(() => resolvePlanLessonTrace([{ ...lesson(), unit: "Đơn vị khác" }], { topicId: "t1" }, actor)), "LESSON_OUT_OF_SCOPE");
  const dup = { ...lesson(), id: "l2" };
  assert.equal(code(() => resolvePlanLessonTrace([historicalPlan(), lesson(), dup], { topicId: "t1" }, actor)), "LESSON_AMBIGUOUS");
  assert.equal(resolvePlanLessonTrace([historicalPlan(), lesson(), dup], { lessonId: "l2" }, actor).lessonId, "l2");
});

// ---------- ASSIGN: deadline + recipients + idempotent operation ----------
ok("ASSIGN deadline valid/future (no plan window); explicit recipients in scope", () => {
  const t = resolvePlanLessonTrace(records, { topicId: "t1" }, actor);
  assert.equal(assertAssignDeadline("2026-02-01T08:00:00.000Z", t, now), "2026-02-01T08:00:00.000Z");
  assert.equal(assertAssignDeadline(undefined, t, now), undefined);
  assert.equal(code(() => assertAssignDeadline("2026-01-01T08:00:00.000Z", t, now)), "DEADLINE_PAST");
  assert.equal(code(() => assertAssignDeadline("not-a-date", t, now)), "DEADLINE_INVALID");
  assert.equal(assertAssignDeadline("2026-05-01T08:00:00.000Z", t, now), "2026-05-01T08:00:00.000Z",
    "hạn sau thời gian của plan lịch sử vẫn hợp lệ");
  assert.deepEqual(assertExplicitRecipients(["u1", "u1", "u2"], ["u1", "u2", "u3"]), ["u1", "u2"]);
  assert.equal(code(() => assertExplicitRecipients(["u9"], ["u1"])), "RECIPIENT_OUT_OF_SCOPE");
  assert.equal(code(() => assertExplicitRecipients([], ["u1"])), "RECIPIENTS_EMPTY");
  assert.equal(assertExplicitRecipients(null, ["u1"]), null);
});
ok("ASSIGN legacy catalog topic compatibility (no lesson record)", () => {
  const t = legacyTopicTrace({ id: "tLegacy", title: "Chuyên đề cũ" });
  assert.deepEqual([t.planStatus, t.topicId, t.lessonTitle], ["legacy", "tLegacy", "Chuyên đề cũ"]);
  // Already-due deadline allowed only for legacy backfill/overdue tracking.
  assert.equal(assertAssignDeadline("2026-01-01T08:00:00.000Z", t, now), "2026-01-01T08:00:00.000Z");
  assert.equal(code(() => assertAssignDeadline("not-a-date", t, now)), "DEADLINE_INVALID");
});
ok("ASSIGN/SES idempotent operation: retry dedupes, changed payload conflicts", () => {
  const fp = operationFingerprint({ lessonId: "l1", recipientIds: ["u1"] });
  const existing = [{ id: "a1", operationId: "op1", operationFingerprint: fp, history: [{ action: "assigned", operationId: "op1", operationFingerprint: fp }] }];
  assert.equal(findOperation(existing, "op1", fp)?.id, "a1");
  assert.equal(findOperation(existing, "op2", fp), null);
  assert.equal(code(() => findOperation(existing, "op1", operationFingerprint({ lessonId: "l2" }))), "OPERATION_CONFLICT");
});

// ---------- SES: create link/scope/time/instructor ----------
const sessionInput = {
  title: "Học tập trung tháng 1", lessonId: "l1",
  startsAt: "2026-01-20T08:00:00.000Z", endsAt: "2026-01-20T11:00:00.000Z",
  place: "Hội trường xã", instructorName: "Chính trị viên", instructorId: "o1", scope: "all",
};
ok("SES create links lesson/instructor/scope/time without plan", () => {
  const g = assertSessionCreate(sessionInput, records, ["u1", "u2"], actor, true);
  assert.deepEqual([g.trace.planId, g.trace.planVersion, g.trace.planStatus], ["", "", ""]);
  assert.equal(g.trace.lessonId, "l1"); assert.equal(g.trace.lessonVersion, "1.0");
  assert.equal(assertSessionCreate({ ...sessionInput, planId: "pX" }, records, ["u1"], actor, true).trace.lessonId, "l1",
    "planId cũ gửi kèm không chặn buổi học");
  const users = assertSessionCreate({ ...sessionInput, scope: "users", participantUserIds: ["u2"] }, records, ["u1", "u2"], actor, true);
  assert.deepEqual(users.participantUserIds, ["u2"]);
});
ok("SES create blocks incomplete/outsider/unknown instructor; date outside historical plan allowed", () => {
  assert.equal(code(() => assertSessionCreate({ ...sessionInput, instructorName: "" }, records, ["u1"], actor, true)), "SESSION_INCOMPLETE");
  assert.equal(code(() => assertSessionCreate({ ...sessionInput, endsAt: sessionInput.startsAt }, records, ["u1"], actor, true)), "SESSION_TIME_INVALID");
  assert.equal(assertSessionCreate({ ...sessionInput, startsAt: "2026-04-01T08:00:00.000Z", endsAt: "2026-04-01T11:00:00.000Z" }, records, ["u1"], actor, true).trace.lessonId, "l1");
  assert.equal(code(() => assertSessionCreate({ ...sessionInput, scope: "village" }, records, ["u1"], actor, true)), "SESSION_SCOPE_INVALID");
  assert.equal(code(() => assertSessionCreate({ ...sessionInput, scope: "users", participantUserIds: ["u9"] }, records, ["u1"], actor, true)), "RECIPIENT_OUT_OF_SCOPE");
  assert.equal(code(() => assertSessionCreate(sessionInput, records, ["u1"], actor, false)), "INSTRUCTOR_NOT_FOUND");
  assert.equal(code(() => assertSessionCreate(sessionInput, [historicalPlan(), lesson("draft")], ["u1"], actor, true)), "LESSON_NOT_PUBLISHED");
});
ok("SES legacy catalog topic compatibility; explicit lesson stays strict, stale planId ignored", () => {
  const legacyInput = { title: "Học tập trung chuyên đề cũ", topicId: "tLegacy",
    startsAt: "2026-01-20T08:00:00.000Z", endsAt: "2026-01-20T11:00:00.000Z",
    place: "Hội trường xã", instructorName: "Chính trị viên", scope: "category", militiaCategory: "specialist" };
  const legacyTopic = { id: "tLegacy", title: "Chuyên đề cũ" };
  // No lesson record + verified catalog topic + no explicit claim => legacy.
  const g = assertSessionCreate(legacyInput, records, ["u1"], actor, true, legacyTopic);
  assert.deepEqual([g.trace.planStatus, g.trace.topicId, g.trace.lessonId, g.trace.planId],
    ["legacy", "tLegacy", "", ""]);
  // Unverified / mismatched topic still 404s (no arbitrary topicId).
  assert.equal(code(() => assertSessionCreate(legacyInput, records, ["u1"], actor, true)), "LESSON_NOT_FOUND");
  assert.equal(code(() => assertSessionCreate(legacyInput, records, ["u1"], actor, true, { id: "other" })), "LESSON_NOT_FOUND");
  // Explicit lessonId claim stays strict published; stale planId is not a claim.
  assert.equal(code(() => assertSessionCreate({ ...legacyInput, lessonId: "missing" }, records, ["u1"], actor, true, legacyTopic)), "LESSON_NOT_FOUND");
  assert.equal(assertSessionCreate({ ...legacyInput, planId: "p1" }, records, ["u1"], actor, true, legacyTopic).trace.planStatus, "legacy");
  assert.equal(assertSessionCreate({ ...legacyInput, lessonId: "l1", planId: "pX" }, records, ["u1"], actor, true, legacyTopic).trace.lessonId, "l1");
  // Existing draft lesson record for the topic blocks despite legacy topic.
  const draftForTopic = { ...lesson("draft"), payload: { title: "Bài cũ", planId: "p1", topicId: "tLegacy" } };
  assert.equal(code(() => assertSessionCreate(legacyInput, [historicalPlan(), draftForTopic], ["u1"], actor, true, legacyTopic)), "LESSON_NOT_PUBLISHED");
  // Legacy session lifecycle revalidation passes with verified topic, blocks without.
  const legacySession = { id: "sLegacy", status: "approved", ...legacyInput, lessonId: "", planId: "", participantUserIds: ["u1"] };
  assert.deepEqual(assertSessionTransition(legacySession, "published", { records, actor, now, legacyTopic }), { idempotent: false });
  assert.equal(code(() => assertSessionTransition(legacySession, "published", { records, actor, now })), "LESSON_NOT_FOUND");
});

// ---------- SES: lifecycle + learner scope ----------
ok("SES lifecycle publish/complete/cancel-reason, terminal states, revalidation", () => {
  const base = { id: "s1", ...sessionInput, topicId: "t1", participantUserIds: ["u1"], history: [{ action: "created" }] };
  assert.deepEqual(assertSessionTransition({ ...base, status: "draft" }, "approved", { records, actor, now }), { idempotent: false });
  assert.deepEqual(assertSessionTransition({ ...base, status: "published" }, "published", { now }), { idempotent: true });
  assert.equal(code(() => assertSessionTransition({ ...base, status: "draft" }, "published", { records, actor, now })), "SESSION_TRANSITION_INVALID");
  assert.equal(code(() => assertSessionTransition({ ...base, status: "published" }, "cancelled", { now })), "SESSION_CANCEL_REASON_REQUIRED");
  assert.deepEqual(assertSessionTransition({ ...base, status: "published" }, "cancelled", { reason: "Trùng lịch trực", now }), { idempotent: false });
  assert.equal(code(() => assertSessionTransition({ ...base, status: "published" }, "completed", { now })), "SESSION_NOT_STARTED");
  assert.deepEqual(assertSessionTransition({ ...base, status: "published" }, "completed", { now: new Date("2026-01-20T09:00:00.000Z") }), { idempotent: false });
  assert.equal(code(() => assertSessionTransition({ ...base, status: "cancelled" }, "published", { records, actor, now })), "SESSION_TRANSITION_INVALID");
  // Lesson retired after draft creation blocks approval/publish.
  assert.equal(code(() => assertSessionTransition({ ...base, status: "approved" }, "published", { records: [historicalPlan(), lesson("retired")], actor, now })), "LESSON_NOT_PUBLISHED");
  assert.equal(code(() => assertSessionTransition({ ...base, status: "approved", participantUserIds: [] }, "published", { records, actor, now })), "RECIPIENTS_EMPTY");
});
ok("SES learner scope: only in-scope published/completed visible", () => {
  const inScope = (s: any, u: any) => s.scope === "all" || (s.participantUserIds || []).includes(u.id);
  const learner = { id: "u1" };
  assert.equal(learnerCanSeeSession({ status: "published", scope: "users", participantUserIds: ["u1"] }, learner, inScope), true);
  assert.equal(learnerCanSeeSession({ status: "completed", scope: "users", participantUserIds: ["u1"] }, learner, inScope), true);
  assert.equal(learnerCanSeeSession({ status: "published", scope: "users", participantUserIds: ["u2"] }, learner, inScope), false);
  assert.equal(learnerCanSeeSession({ status: "draft", scope: "all" }, learner, inScope), false);
  assert.equal(learnerCanSeeSession({ status: "cancelled", scope: "all" }, learner, inScope), false);
});

// ---------- Apps Script mirror: TEST + Production source ----------
function extractGuard(path: string) {
  const src = readFileSync(new URL(path, import.meta.url), "utf8");
  const start = src.indexOf("function wp03AssignSessionAssert_");
  assert.ok(start >= 0, `${path}: guard missing`);
  let depth = 0, end = -1;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    if (src[j] === "}" && --depth === 0) { end = j; break; }
  }
  return new Function(`${src.slice(start, end + 1)}; return wp03AssignSessionAssert_;`)();
}
for (const [label, path] of [
  ["TEST", "../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"],
  ["PROD-source", "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"],
] as const) {
  ok(`Apps Script ${label} mirror enforces ASSIGN+SES guards`, () => {
    const guard = extractGuard(path);
    const at = "2026-01-15T08:00:00.000Z";
    const a = guard("assign", { topicId: "t1", deadline: "2026-02-01T08:00:00.000Z", participantUserIds: ["u1"] }, records, ["u1", "u2"], actor, at);
    assert.deepEqual([a.trace.planId, a.trace.planVersion, a.trace.lessonId, a.trace.lessonVersion], ["", "", "l1", "1.0"]);
    assert.equal(guard("assign", { topicId: "t1", deadline: "2026-05-01T08:00:00.000Z", participantUserIds: ["u1"] },
      [historicalPlan("closed"), lesson()], ["u1"], actor, at).trace.lessonId, "l1",
      "plan lịch sử đã đóng + hạn ngoài plan không chặn giao bài");
    assert.throws(() => guard("assign", { topicId: "t1", deadline: "2026-01-01T08:00:00.000Z" }, records, ["u1"], actor, at), /DEADLINE_PAST/);
    assert.throws(() => guard("assign", { topicId: "t1", participantUserIds: ["u9"] }, records, ["u1"], actor, at), /RECIPIENT_OUT_OF_SCOPE/);
    const s = guard("sessionCreate", sessionInput, records, ["u1"], actor, at, true);
    assert.deepEqual([s.trace.planId, s.trace.lessonId], ["", "l1"]);
    const legacy = guard("sessionCreate", { title: "Buổi cũ", topicId: "tLegacy", startsAt: sessionInput.startsAt, endsAt: sessionInput.endsAt, place: "Hội trường", instructorName: "CTV", scope: "all" }, records, ["u1"], actor, at, true);
    assert.deepEqual([legacy.trace.planStatus, legacy.trace.topicId, legacy.trace.lessonId], ["legacy", "tLegacy", ""]);
    assert.throws(() => guard("sessionCreate", { title: "Buổi cũ", topicId: "tLegacy", lessonId: "missing", startsAt: sessionInput.startsAt, endsAt: sessionInput.endsAt, place: "Hội trường", instructorName: "CTV", scope: "all" }, records, ["u1"], actor, at, true), /LESSON_NOT_FOUND/);
    // Apps Script legacy fallback applies when the client sends no planId at
    // all (the current client no longer sends one); an explicit stale planId
    // is still treated as a strict lesson claim by the backend guard.
    assert.throws(() => guard("sessionCreate", { title: "Buổi cũ", topicId: "tLegacy", planId: "p1", startsAt: sessionInput.startsAt, endsAt: sessionInput.endsAt, place: "Hội trường", instructorName: "CTV", scope: "all" }, records, ["u1"], actor, at, true), /LESSON_NOT_FOUND/);
    assert.equal(guard("sessionTransition", { session: { id: "sL", status: "approved", topicId: "tLegacy", lessonId: "", planId: "", instructorName: "CTV", place: "Hội trường", startsAt: sessionInput.startsAt, endsAt: sessionInput.endsAt, participantUserIds: ["u1"] }, next: "published" }, records, [], actor, at).idempotent, false);
    assert.throws(() => guard("sessionCreate", { ...sessionInput, scope: "users", participantUserIds: ["u9"] }, records, ["u1"], actor, at, true), /RECIPIENT_OUT_OF_SCOPE/);
    const sess = { id: "s1", status: "published", ...sessionInput, topicId: "t1", participantUserIds: ["u1"] };
    assert.throws(() => guard("sessionTransition", { session: sess, next: "cancelled" }, records, [], actor, at), /SESSION_CANCEL_REASON_REQUIRED/);
    assert.throws(() => guard("sessionTransition", { session: sess, next: "completed" }, records, [], actor, at), /SESSION_NOT_STARTED/);
    assert.equal(guard("sessionTransition", { session: sess, next: "published" }, records, [], actor, at).idempotent, true);
  });
}

// ---------- Wiring: actions/routes actually call the guards ----------
ok("Wiring: Express + Apps Script + client forward guard fields", () => {
  const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  for (const needle of ["resolvePlanLessonTrace(records", "assertAssignDeadline(body.deadline, trace)",
    "assertSessionCreate(req.body,records", "assertSessionTransition(session,next",
    "learnerCanSeeSession(s,actor.user,sessionInScope)", "findOperation(await dbEngine.getAssignments()",
    "findOperation(await centralizedRepository.listSessions()"])
    assert.ok(server.includes(needle), `server.ts missing ${needle}`);
  const testGs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  for (const needle of ["wp03AssignSessionAssert_('assign'", "wp03AssignSessionAssert_('sessionCreate'",
    "wp03AssignSessionAssert_('sessionTransition'", "OPERATION_CONFLICT", "cancelReason"])
    assert.ok(testGs.includes(needle), `TEST gs missing ${needle}`);
  const prodGs = readFileSync(new URL("../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs", import.meta.url), "utf8");
  assert.ok(prodGs.includes("wp03AssignSessionAssert_('assign'"), "PROD gs assign guard missing");
  // Version labels like "1.0" must stay text in Sheets, not coerce to 1.
  for (const [label, gs] of [["TEST", testGs], ["PROD", prodGs]] as const)
    assert.ok(gs.includes("setNumberFormat('@')") && gs.includes("setVersionTextCell_"), `${label} gs version text cell missing`);
  assert.ok(testGs.includes("vh.lessonVersion"), "TEST gs restores version label from history");
  const client = readFileSync(new URL("../src/services/apiClient.ts", import.meta.url), "utf8");
  for (const needle of ["lessonId: body.lessonId", "participantUserIds: body.participantUserIds"])
    assert.ok(client.includes(needle), `apiClient missing ${needle}`);
  assert.ok(!client.includes("planId: body.planId"), "apiClient không còn gửi planId khi giao nhiệm vụ");
});

console.log(`WP03 ASSIGN-SESSION PASS ${passed}/${passed}`);
