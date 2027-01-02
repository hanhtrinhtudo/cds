import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
// Real HTTP API evidence for WP-01. Runs only against the isolated CI app/DB
// started by education-quality-integration.sh (admin@example.test fixture).
const app = new URL(`http://127.0.0.1:${Number(process.env.PORT)}`);
assert.equal(app.hostname, "127.0.0.1");
async function api(path, { method = "GET", token, body, status = 200 } = {}) {
  const r = await fetch(new URL(path, app), { method, signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  assert.equal(r.status, status, `${method} ${path} ${r.status} ${j.code || j.error || ""}`);
  return j;
}
const login = (email, password) => api("/api/auth/login", { method: "POST", body: { email, password } });
const admin = (await login("admin@example.test", process.env.CDS_TEST_ADMIN_PASSWORD)).token;
const shared = "123456", personal = `Aa8_${randomUUID()}`;
async function makeLearner(slug) {
  const bulk = await api("/api/militia/users/bulk", { method: "POST", token: admin, status: 201, body: {
    temporaryPassword: shared, users: [{ email: `${slug}@example.test`, username: slug, fullName: `WP01 ${slug}`,
      militiaCategory: "standing_militia", villageId: "YT12", forceStatus: "active", role: "member" }] } });
  const id = bulk.created[0].id;
  await api(`/api/users/${id}/approve`, { method: "POST", token: admin });
  await api(`/api/users/${id}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
  const temp = await login(`${slug}@example.test`, shared);
  const changed = await api("/api/auth/change-password", { method: "POST", token: temp.token,
    body: { currentPassword: shared, newPassword: personal } });
  return { id, token: changed.token, email: `${slug}@example.test` };
}
const A = await makeLearner("wp01learneraa"), B = await makeLearner("wp01learnerbb");
// Outside-scope officer (Phòng Chính trị, no Ban CHQS management scope).
await api("/api/users", { method: "POST", token: admin, status: 201, body: { email: "wp01outside@example.test",
  fullName: "WP01 Outside", unit: "Phòng Chính trị", role: "political_officer", temporaryPassword: personal } });
const outsideUser = (await api("/api/users", { token: admin })).find(u => u.email === "wp01outside@example.test");
await api(`/api/users/${outsideUser.id}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
const outsideTemp = await login("wp01outside@example.test", personal);
const outside = (await api("/api/auth/change-password", { method: "POST", token: outsideTemp.token,
  body: { currentPassword: personal, newPassword: `Aa9_${randomUUID()}` } })).token;

// SEC01-03,07,10: learner cannot use admin/report APIs or escalate role.
for (const [method, path, body] of [["GET", "/api/users"], ["GET", "/api/reports/admin"],
  ["GET", "/api/militia/assignments/report"], ["POST", "/api/militia/assignments", {}],
  ["POST", "/api/learning/topics", { title: "x", category: "x", content: "x" }]])
  await api(path, { method, token: A.token, body, status: 403 });
await api(`/api/users/${B.id}`, { token: A.token, status: 403 });                    // SEC04
await api(`/api/users/${B.id}`, { method: "PATCH", token: A.token, body: { fullName: "Hijack" }, status: 403 }); // SEC05
const escalate = await fetch(new URL(`/api/users/${A.id}`, app), { method: "PATCH",
  headers: { "content-type": "application/json", authorization: `Bearer ${A.token}` },
  body: JSON.stringify({ role: "admin", managementScopes: ["militia_yen_the"] }) });
assert.ok([200, 403].includes(escalate.status));
assert.equal((await login(A.email, personal)).user.role, "member");                  // SEC07

// Topic + backend-graded quiz + assignment to A and B (unique village/category).
const topic = await api("/api/learning/topics", { method: "POST", token: admin,
  body: { title: "WP01 topic", category: "Synthetic", content: "Lesson", required: true } });
const questions = [];
for (let i = 0; i < 10; i++) questions.push(await api("/api/quiz/questions", { method: "POST", token: admin, status: 201,
  body: { topicId: topic.id, type: "single", questionText: `WP01 Q${i}`, options: ["A", "B"], correctAnswers: [0], explanation: "A" } }));
assert.equal(new Set(questions.map(q => q.id)).size, 10, "question ids must be unique");
assert.ok(questions.every(q => q.topicId === topic.id), "created questions must belong to WP01 topic");
const assignBody = { targetType: "topic", topicId: topic.id, scope: "village_category", villageId: "YT12",
  militiaCategory: "standing_militia", deadline: new Date(Date.now() - 1000).toISOString(), required: true };
const assigned = await api("/api/militia/assignments", { method: "POST", token: admin, body: assignBody });
assert.equal(assigned.assignments.filter(a => [A.id, B.id].includes(a.assignedToUserId)).length, 2);
const dupAssign = await api("/api/militia/assignments", { method: "POST", token: admin, body: assignBody });
assert.equal(dupAssign.assignments.filter(a => [A.id, B.id].includes(a.assignedToUserId)).length, 0); // DI01
const myA = async () => (await api("/api/learning/my-assignments", { token: A.token })).find(a => a.topicId === topic.id);
assert.ok(await myA()); assert.notEqual((await myA()).participantStatus, "completed"); // LC04/BR01

const attempt = await api("/api/quiz/start", { method: "POST", token: A.token, body: { topicId: topic.id } });
assert.equal(attempt.totalQuestions, 10);
const quiz = await api("/api/quiz/submit", { method: "POST", token: A.token, body: { attemptId: attempt.id,
  answers: Object.fromEntries(questions.map((q, i) => [q.id, [i < 6 ? 0 : 1]])), score: 10 } });
assert.equal(quiz.score, 6); // backend grading ignores client score
let prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: topic.id, progressPercent: 100 } });
assert.deepEqual([prog.completionEvidence.hasReflection, prog.completionEvidence.complete], [false, false]); // BR01
await api("/api/learning/progress/complete", { method: "POST", token: A.token, body: { topicId: topic.id }, status: 422 }); // BR08

const reflId = `wp01_reflection_${A.id}`;
const reflection = (commitment) => ({ id: reflId, type: "reflection", learnerId: A.id,
  payload: { userId: A.id, topicId: topic.id, situationResponse: "WP01 notes", commitment } });
const write = (token, record, expectedVersion, status = 200) =>
  api("/api/education-quality/records", { method: "POST", token, body: { record, expectedVersion }, status });
const records = async token => (await api("/api/education-quality/records", { token })).records;
// Concurrent duplicate submit of the same deterministic record: one record only.
const concurrent = await Promise.allSettled([write(A.token, reflection("v1")), write(A.token, reflection("v1"))]);
assert.ok(concurrent.some(x => x.status === "fulfilled"));
assert.equal((await records(A.token)).filter(r => r.id === reflId).length, 1);      // DI01/DI02/LC13
assert.equal((await records(B.token)).some(r => r.id === reflId), false);           // SEC04
assert.equal((await records(outside)).some(r => r.id === reflId), false);           // SEC06
// Spoofed learnerId for B must not create B's record (rejected or overwritten to A).
const spoof = await fetch(new URL("/api/education-quality/records", app), { method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${A.token}` },
  body: JSON.stringify({ record: { id: "wp01_spoof", type: "reflection", learnerId: B.id,
    payload: { userId: B.id, topicId: topic.id, situationResponse: "x", commitment: "y" } } }) });
assert.ok([200, 400, 403, 422].includes(spoof.status));
assert.equal((await records(B.token)).some(r => r.id === "wp01_spoof"), false);     // SEC05/07/DI08
prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: topic.id, progressPercent: 100 } });
assert.deepEqual([prog.completionEvidence.reflectionStatus, prog.completionEvidence.complete], ["submitted", false]); // BR02/LC01-04

async function transition(token, status, note, expectedStatus = 200) {
  const cur = (await records(admin)).find(r => r.id === reflId); assert.ok(cur);
  return api(`/api/education-quality/records/${reflId}`, { method: "PATCH", token, status: expectedStatus,
    body: { record: { ...cur, status, payload: { ...cur.payload, status, reviewNote: note } }, expectedVersion: cur.version } });
}
await transition(A.token, "reviewed", "self approve", 403);                          // LC15/SEC08
await transition(outside, "returned", "outside", 403);                               // SEC06/LC15
const returned = await transition(admin, "returned", "Bổ sung căn cứ thực tiễn");    // LC05
assert.equal(returned.record.status, "returned");
assert.equal((await records(A.token)).find(r => r.id === reflId).payload.reviewNote, "Bổ sung căn cứ thực tiễn"); // LC06
prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: topic.id, progressPercent: 100 } });
assert.deepEqual([prog.completionEvidence.reflectionStatus, prog.completionEvidence.complete], ["returned", false]); // BR03
// Resubmit same record (retry-safe), then timeout-style retry of same write.
const cur = (await records(A.token)).find(r => r.id === reflId);
const resubmitted = await write(A.token, { ...reflection("v2 supplemented"), status: "submitted" }, cur.version);
assert.equal(resubmitted.record.status, "submitted");                                // LC07
await write(A.token, { ...reflection("v2 supplemented"), status: "submitted" }, resubmitted.record.version).catch(() => {});
assert.equal((await records(A.token)).filter(r => r.id === reflId).length, 1);      // DI03 retry no duplicate
prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: topic.id, progressPercent: 100 } });
assert.deepEqual([prog.completionEvidence.reflectionStatus, prog.completionEvidence.complete], ["submitted", false]); // BR04
// Concurrent review with same expectedVersion: exactly one wins.
const beforeReview = (await records(admin)).find(r => r.id === reflId);
const reviews = await Promise.allSettled([0, 1].map(() =>
  api(`/api/education-quality/records/${reflId}`, { method: "PATCH", token: admin,
    body: { record: { ...beforeReview, status: "reviewed", payload: { ...beforeReview.payload, status: "reviewed", reviewNote: "Đạt" } },
      expectedVersion: beforeReview.version } })));
assert.equal(reviews.filter(x => x.status === "fulfilled").length, 1);              // DI02
assert.equal(reviews.filter(x => x.status === "rejected").length, 1);
const final = (await records(A.token)).find(r => r.id === reflId);
assert.equal(final.status, "reviewed");                                              // LC08
const history = JSON.parse(final.payload.history || "[]");
assert.ok(history.length >= 3, `history preserved: ${history.length}`);             // LC14
prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: topic.id, progressPercent: 100 } });
assert.deepEqual([prog.completionEvidence.reflectionStatus, prog.completionEvidence.complete], ["reviewed", true]); // BR06
assert.equal((await myA()).participantStatus, "completed");                          // LC09/BR10
const again = await api("/api/learning/progress/complete", { method: "POST", token: A.token, body: { topicId: topic.id } });
assert.equal((await api("/api/learning/my-assignments", { token: A.token })).filter(a => a.topicId === topic.id && a.participantStatus === "completed").length, 1); // BR09
const relogin = await login(A.email, personal);
assert.equal((await api("/api/learning/my-assignments", { token: relogin.token })).find(a => a.topicId === topic.id).participantStatus, "completed"); // LC10/11/DI06
assert.equal((await records(relogin.token)).find(r => r.id === reflId).status, "reviewed");

// BR07: lesson without reflection/quiz requirement completes by its own rule.
const freeTopic = await api("/api/learning/topics", { method: "POST", token: admin,
  body: { title: "WP01 no-reflection", category: "Synthetic", content: "Lesson", required: true, reflectionRequired: false, quizRequired: false } });
await api("/api/militia/assignments", { method: "POST", token: admin, body: { ...assignBody, topicId: freeTopic.id } });
prog = await api("/api/learning/progress/update", { method: "POST", token: A.token, body: { topicId: freeTopic.id, progressPercent: 100 } });
assert.equal(prog.completionEvidence.complete, true);

// DI10 rollback: migrate a batch, rollback it, replay stays tombstoned.
const batch = { batchId: "wp01_batch", confirmed: true, records: [{ id: "wp01_imported", type: "reflection", learnerId: A.id,
  payload: { userId: A.id, topicId: topic.id, situationResponse: "imported", commitment: "imported" } }] };
assert.equal((await api("/api/education-quality/migrate", { method: "POST", token: A.token, body: batch })).created, 1);
assert.equal((await api("/api/education-quality/rollback", { method: "POST", token: admin, body: { batchId: "wp01_batch" } })).rolledBack, 1);
assert.equal((await records(A.token)).some(r => r.id === "wp01_imported"), false);
assert.equal((await api("/api/education-quality/migrate", { method: "POST", token: A.token, body: batch })).skipped, 1);
// SEC09: reset revokes B's old session immediately.
await api(`/api/users/${B.id}/reset-password`, { method: "POST", token: admin, body: { temporaryPassword: shared } });
await api("/api/learning/my-assignments", { token: B.token, status: 401 });
// DI09 audit trail exists for admin-visible operations.
// LC-12: two independent sessions (separate tokens/devices) see same server state concurrently.
const session2 = await login(A.email, personal);
assert.notEqual(session2.token, relogin.token);
for (const t of [relogin.token, session2.token]) {
  assert.equal((await api("/api/learning/my-assignments", { token: t })).find(a => a.topicId === topic.id).participantStatus, "completed");
  assert.equal((await records(t)).find(r => r.id === reflId).status, "reviewed");
}
// ORG-04/SEC-10: assignment report contains in-scope A/B only; outside
// officer (other unit) is not a recipient and cannot read the report.
const assignmentReport = await api("/api/militia/assignments/report?page=1&pageSize=100", { token: admin });
const reportItems = assignmentReport.items || [];
assert.ok(reportItems.some(x => x.assignedToUserId === A.id && x.topicId === topic.id));
assert.ok(!reportItems.some(x => x.assignedToUserId === outsideUser.id));
await api("/api/militia/assignments/report", { token: outside, status: 403 });
// DI-09: six real business operations produce exact audit rows.
const audit = await api("/api/audit-logs", { token: admin });
const auditRows = audit.logs || audit.items || audit;
const adminUser = (await api("/api/users", { token: admin })).find(u => u.role === "admin");
const findAudit = (action, entityId) => auditRows.find(r => r.action === action && (!entityId || r.entityId === entityId));
const expectAudit = (row, actorId, subjectId, scopePart) => {
  assert.ok(row, "missing audit row");
  assert.equal(row.userId, actorId); assert.ok(row.userName);
  assert.ok(row.createdAt && !Number.isNaN(Date.parse(row.createdAt)));
  const meta = row.metadata || {};
  if (subjectId) assert.ok(meta.subjectId === subjectId || (meta.subjectIds || []).includes(subjectId), JSON.stringify(meta));
  assert.ok(String(meta.scopeLabel || meta.scope || "").includes(scopePart), JSON.stringify(meta));
};
expectAudit(findAudit("Giao chuyen de theo thon/doi tuong dan quan", topic.id), adminUser.id, A.id, "YT12");
expectAudit(findAudit("reflection_submitted", reflId), A.id, A.id, "YT12");
expectAudit(findAudit("reflection_returned", reflId), adminUser.id, A.id, "YT12");
expectAudit(findAudit("reflection_resubmitted", reflId), A.id, A.id, "YT12");
expectAudit(findAudit("reflection_reviewed", reflId), adminUser.id, A.id, "YT12");
expectAudit(findAudit("lesson_completed", topic.id), A.id, A.id, "YT12");
for (const action of ["reflection_submitted", "reflection_returned", "reflection_resubmitted", "reflection_reviewed"])
  assert.equal(auditRows.filter(r => r.action === action && r.entityId === reflId).length, 1, `${action} audit must not duplicate on retry/concurrent submit`);
console.log("WP01 API PASS RBAC/scope report, reflection lifecycle, dedupe/concurrent/retry/rollback, two sessions, six-operation audit exact fields");
