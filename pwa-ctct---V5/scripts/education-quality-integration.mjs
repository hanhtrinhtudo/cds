import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const app = new URL(`http://127.0.0.1:${Number(process.env.PORT)}`);
const rest = new URL(process.env.SUPABASE_URL || "");
assert.equal(rest.hostname, "127.0.0.1");
assert.ok(process.env.CDS_TEST_ADMIN_PASSWORD && process.env.CDS_TEST_REST_SIGNING_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);

async function api(path, { method = "GET", token, body, status = 200 } = {}) {
  const response = await fetch(new URL(path, app), {
    method, redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  assert.equal(response.status, status, `${method} ${path} returned ${response.status} (${result.code || result.error || "no error code"})`);
  return result;
}
const login = (email, password) => api("/api/auth/login", { method: "POST", body: { email, password } });
const { token: admin, user: adminUser } = await login("admin@example.test", process.env.CDS_TEST_ADMIN_PASSWORD);
const qualityPrefix = "/api/education-quality";
const records = token => api(qualityPrefix + "/records", { token }).then(result => result.records);

if (process.argv.includes("--read-after-restart")) {
  const saved = (await records(admin)).find(record => record.id === "test_official");
  assert.equal(saved?.payload.commitment, "Updated course commitment");
  assert.equal(saved?.version, 2);
  console.log("PASS durable official record after Express restart");
  process.exit(0);
}

const shared = "123456";
const personal = `Aa8_${randomUUID()}`;
const pending = await api("/api/militia/users/bulk", { method: "POST", token: admin, status: 201, body: {
  temporaryPassword: shared,
  users: [{ email: "learner@example.test", username: "syntheticlearner", fullName: "Synthetic Learner", militiaCategory: "mobile", villageId: "YT01", forceStatus: "active", role: "member" }]
} });
const learnerId = pending.created?.[0]?.id ?? pending.users?.[0]?.id;
assert.ok(learnerId);
await api("/api/auth/login", { method: "POST", status: 403, body: { email: "learner@example.test", password: shared } });
await api(`/api/users/${learnerId}/approve`, { method: "POST", token: admin });
await api("/api/auth/login", { method: "POST", status: 403, body: { email: "learner@example.test", password: shared } });
const handover = await api(`/api/users/${learnerId}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
assert.equal(handover.activationCode, undefined);
assert.ok(Date.parse(handover.user.activationExpiresAt) - Date.now() <= 15*60*1000);
await api("/api/auth/login", { method: "POST", status: 401, body: { email: "learner@example.test", password: "wrong-shared" } });
// Expire the 15-minute window in the isolated DB; login must close it back to pending_handover.
await fetch(new URL(`/rest/v1/users?id=eq.${learnerId}`, rest), { method: "PATCH", headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ activation_expires_at: new Date(Date.now()-1000).toISOString() }) });
await api("/api/auth/login", { method: "POST", status: 403, body: { email: "learner@example.test", password: shared } });
await api(`/api/users/${learnerId}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
const [temporary, concurrentTemporary] = await Promise.all([
  api("/api/auth/login", { method: "POST", body: { email: "learner@example.test", password: shared } }),
  api("/api/auth/login", { method: "POST", body: { email: "learner@example.test", password: shared } })
]);
assert.equal(temporary.user.mustChangePassword, true);
await api(qualityPrefix + "/records", { token: temporary.token, status: 403 });
const concurrentChanges = await Promise.allSettled([temporary, concurrentTemporary].map(session => api("/api/auth/change-password", { method: "POST", token: session.token, body: { currentPassword: shared, newPassword: personal } })));
assert.equal(concurrentChanges.filter(x => x.status === "fulfilled").length, 1);
assert.equal(concurrentChanges.filter(x => x.status === "rejected").length, 1);
const changed = concurrentChanges.find(x => x.status === "fulfilled").value;
await api("/api/auth/login", { method: "POST", status: 401, body: { email: "learner@example.test", password: shared } });
await api("/api/auth/login", { method: "POST", body: { email: "learner@example.test", password: personal } });
await api("/api/users", { method: "POST", token: changed.token, status: 403, body: {} });
await api(`/api/users/${learnerId}/reset-password`, { method: "POST", token: admin, body: { temporaryPassword: shared } });
await api(qualityPrefix + "/records", { token: changed.token, status: 401 });
await api("/api/auth/login", { method: "POST", status: 403, body: { email: "learner@example.test", password: shared } });
const resetHandover = await api(`/api/users/${learnerId}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
const reset = await api("/api/auth/login", { method: "POST", body: { email: "learner@example.test", password: shared } });
assert.equal(reset.user.mustChangePassword, true);
const learner = (await api("/api/auth/change-password", { method: "POST", token: reset.token, body: {
  currentPassword: shared, newPassword: personal
} })).token;
console.log("PASS account provisioning, approval, mandatory password changes, reset and Admin role guard");

async function createOfficer(email, unit) {
  await api("/api/users", { method: "POST", token: admin, status: 201, body: {
    email, fullName: "Synthetic Manager", unit, role: "political_officer", temporaryPassword: personal
  } });
  const createdOfficer = await api("/api/users", { method: "GET", token: admin }).then(r => (r.users||r).find(u=>u.email===email));
  const officerHandover = await api(`/api/users/${createdOfficer.id}/confirm-handover`, { method: "POST", token: admin, body: { identityVerified: true } });
  const loginResult = await api("/api/auth/login", { method: "POST", body: { email, password: personal } });
  return (await api("/api/auth/change-password", { method: "POST", token: loginResult.token, body: {
    currentPassword: personal, newPassword: `Aa9_${randomUUID()}`
  } })).token;
}
const manager = await createOfficer("manager@example.test", "Ban CHQS xã Yên Thế");
const outside = await createOfficer("outside@example.test", "Phòng Chính trị");
const reflection = (id, commitment = "Synthetic course review") => ({
  id, type: "reflection", learnerId, payload: { userId: learnerId, topicId: "local_topic", situationResponse: "Synthetic course notes", commitment }
});
const write = (token, record, expectedVersion) => api(qualityPrefix + "/records", { method: "POST", token, body: { record, expectedVersion } });
const migrate = (token, records) => api(qualityPrefix + "/migrate", {
  method: "POST", token, body: { batchId: "quality_test_batch", confirmed: true, records }
});
const rollback = token => api(qualityPrefix + "/rollback", { method: "POST", token, body: { batchId: "quality_test_batch" } });
assert.equal((await write(learner, reflection("test_official"))).created, true);
const imported = await migrate(learner, [reflection("test_official", "Archived text"), reflection("test_imported"), reflection("test_updated_import")]);
assert.deepEqual([imported.created, imported.skipped, imported.errors.length], [2, 1, 0]);
assert.equal((await migrate(learner, [reflection("test_imported")])).skipped, 1);
assert.equal((await records(learner)).find(row => row.id === "test_official").payload.commitment, "Synthetic course review");
assert.equal((await write(learner, reflection("test_updated_import", "Edited official record"), 1)).record.version, 2);
assert.equal((await write(learner, reflection("test_official", "Updated course commitment"), 1)).record.version, 2);

const recognition = { id: "test_award", type: "recognition", learnerId, status: "proposed", payload: {
  nomineeId: learnerId, category: "Hoàn thành tốt nhiệm vụ học tập", evidence: "Completed the synthetic course"
} };
await write(learner, recognition);
await write(manager, { ...recognition, status: "approved" }, 1);
assert.ok((await records(manager)).some(row => row.id === recognition.id));
assert.equal((await records(outside)).length, 0);

const outsideUser = await api("/api/users", { token: admin }).then(r => (r.users||r).find(u=>u.email==="outside@example.test"));
const outsideRecord = { id: "test_outside_effectiveness", type: "effectiveness", payload: {
  createdBy: outsideUser.id, cohort: "Synthetic cohort", phase: "baseline", measuredAt: "2026-06-01", completionRate: 70
} };
assert.equal((await migrate(outside, [outsideRecord])).created, 1);
assert.equal((await rollback(manager)).rolledBack, 1);
assert.ok((await records(outside)).some(row => row.id === outsideRecord.id));
assert.equal((await rollback(manager)).rolledBack, 0);
assert.ok((await records(learner)).some(row => row.id === "test_updated_import"));
assert.equal((await migrate(learner, [reflection("test_imported")])).skipped, 1);
assert.equal((await records(learner)).some(row => row.id === "test_imported"), false);
console.log("PASS scoped read and approval, insert-only migration, scoped rollback and tombstone replay");

const fixtureRows = Array.from({ length: 35 }, (_, index) => ({
  id: `z_outside_${index}`, record_type: "effectiveness", unit: "Phòng Chính trị", created_by: adminUser.id,
  status: "baseline", payload: { phase: "baseline", measuredAt: "2026-06-01" }
})).concat(Array.from({ length: 22 }, (_, index) => ({
  id: `zz_visible_${index}`, record_type: "effectiveness", unit: "Ban CHQS xã Yên Thế", created_by: adminUser.id,
  status: "baseline", payload: { phase: "baseline", measuredAt: "2026-06-01" }
})));
const fixture = await fetch(new URL("/rest/v1/education_quality_records", rest), {
  method: "POST", redirect: "error", headers: {
    authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json"
  }, body: JSON.stringify(fixtureRows)
});
assert.equal(fixture.status, 201);
const scoped = await records(manager);
assert.equal(scoped.filter(row => row.id.startsWith("zz_visible_")).length, 22);
assert.equal(scoped.filter(row => row.id.startsWith("z_outside_")).length, 0);
console.log("PASS database scoping before pagination across a PostgREST page cap of 17");
