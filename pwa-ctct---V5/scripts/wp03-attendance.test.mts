// WP-03 batch 2 ATT — behavioral: roster-only, idempotent/history, unique
// denominator, present != completion, makeup linkage, WP-01-only completion,
// sync once, block after session completed/cancelled.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyAttendance, attendanceIdempotentClaim, attendanceStats, buildMakeupAssignment, makeupStats, sessionReport, syncMakeupCompletion, syncSessionCompletion, uniqueParticipants } from "../src/utils/centralizedSessions.ts";
import { completionEvidence } from "../src/utils/learningParticipation.ts";
import { qualityCounts } from "../src/utils/educationQualityRecords.ts";

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => void) => { try { fn(); } catch (e: any) { return e.code; } throw new Error("expected throw"); };
const now = "2026-12-26T02:00:00.000Z";
const session: any = { id: "s1", title: "Buổi 1", topicId: "t1", topicTitle: "Bài 1", lessonVersion: "Bản 2", status: "published", participantUserIds: ["u1", "u2", "u3"], startsAt: now, createdAt: "2026-12-25T02:00:00.000Z" };
const roster = (userId: string, extra: any = {}) => ({ id: `sp_s1_${userId}`, sessionId: "s1", userId, learnerName: userId, villageId: "YT01", militiaCategory: "mobile", attendanceStatus: "pending", completionStatus: "pending", version: 1, history: [{ action: "assigned", at: now }], ...extra });
const noEvidence = { complete: false };
const wp01 = { complete: true, hasReflection: true, reflectionApproved: true, hasPassedReview: true };

ok("ATT-01 roster only: outsider / wrong session blocked", () => {
  assert.equal(code(() => applyAttendance({ session, participant: roster("outsider"), attendanceStatus: "present", evidence: wp01, actorId: "m1", now })), "NOT_ON_ROSTER");
  assert.equal(code(() => applyAttendance({ session, participant: { ...roster("u1"), sessionId: "sX" }, attendanceStatus: "present", evidence: wp01, actorId: "m1", now })), "NOT_ON_ROSTER");
  assert.equal(code(() => applyAttendance({ session, participant: roster("u1"), attendanceStatus: "late", evidence: wp01, actorId: "m1", now })), "INVALID_ATTENDANCE");
});

ok("ATT-02 present != completion without WP-01 evidence; completes only with it", () => {
  const p1 = applyAttendance({ session, participant: roster("u1"), attendanceStatus: "present", evidence: noEvidence, actorId: "m1", now }).participant;
  assert.equal(p1.attendanceStatus, "present"); assert.equal(p1.completionStatus, "pending");
  // evidence arrives later: repeat present syncs completion once, history kept
  const p2 = applyAttendance({ session, participant: p1, attendanceStatus: "present", evidence: wp01, actorId: "m1", now }).participant;
  assert.equal(p2.completionStatus, "completed"); assert.equal(p2.completionSource, "wp01_evidence");
  assert.equal(p2.history.filter((h: any) => h.action === "attendance").length, 2);
  // WP-01 evidence itself: approved reflection + passed graded quiz, both required
  const refl = (status: string) => [{ type: "reflection", learnerId: "u1", status, createdAt: now, payload: { topicId: "t1", situationResponse: "x", commitment: "y", sessionId: "s1" } }];
  const quiz = (score: number) => [{ userId: "u1", topicId: "t1", status: "submitted", score, totalQuestions: 10, correctCount: score, gradedByBackend: true, submittedAt: now, sessionId: "s1" }];
  const ref = { id: "s1", sessionId: "s1", requireLinkedEvidence: true, createdAt: session.createdAt };
  assert.equal(completionEvidence(refl("reviewed"), quiz(8), "u1", "t1", ref).complete, true);
  assert.equal(completionEvidence(refl("submitted"), quiz(8), "u1", "t1", ref).complete, false);
  assert.equal(completionEvidence(refl("reviewed"), quiz(5), "u1", "t1", ref).complete, false);
  assert.equal(completionEvidence(refl("reviewed"), [], "u1", "t1", ref).complete, false);
});

ok("ATT-03 idempotent repeat + operationId; correction keeps history", () => {
  const a = applyAttendance({ session, participant: roster("u1"), attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now, operationId: "op1" });
  const b = applyAttendance({ session, participant: a.participant, attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now, operationId: "op1" });
  assert.equal(b.idempotent, true); assert.equal(b.participant.history.length, a.participant.history.length);
  const c = applyAttendance({ session, participant: a.participant, attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now });
  assert.equal(c.idempotent, true);
  const d = applyAttendance({ session, participant: a.participant, attendanceStatus: "excused", evidence: noEvidence, actorId: "m1", now, note: "có giấy" });
  assert.equal(d.idempotent, false);
  assert.deepEqual(d.participant.history.map((h: any) => h.attendanceStatus).filter(Boolean), ["absent", "excused"]);
});

ok("ATT-03b repeat present with new evidence persists it (phase0203 line111)", () => {
  const ev0 = { complete: false, hasReflection: false, hasPassedReview: false };
  const ev1 = { complete: false, hasReflection: true, hasPassedReview: false };
  const a = applyAttendance({ session, participant: roster("u1"), attendanceStatus: "present", evidence: ev0, actorId: "m1", now });
  assert.deepEqual([a.participant.completionStatus, a.participant.completionEvidence.hasReflection], ["pending", false]);
  const b = applyAttendance({ session, participant: a.participant, attendanceStatus: "present", evidence: ev1, actorId: "m1", now });
  assert.equal(b.idempotent, false);
  assert.deepEqual([b.participant.completionStatus, b.participant.completionEvidence.hasReflection, b.participant.completionEvidence.hasPassedReview], ["pending", true, false]);
  const c = applyAttendance({ session, participant: b.participant, attendanceStatus: "present", evidence: { ...ev1 }, actorId: "m1", now });
  assert.equal(c.idempotent, true);
});

ok("ATT-03c concurrent idempotent repeats claim version once (phase0203 line115)", () => {
  // Both concurrent requests read version 7 and are idempotent; the first
  // conditional touch bumps to 8, so the second claim must conflict.
  let store = { ...roster("u1", { attendanceStatus: "present", completionStatus: "completed", version: 7 }) };
  const claimAndTouch = (expectedVersion: number) => {
    const claim = attendanceIdempotentClaim({ participant: store, expectedVersion, operationReplay: false });
    if (claim.touch) store = { ...store, version: claim.expectedVersion! + 1 };
    return claim;
  };
  assert.equal(claimAndTouch(7).touch, true);
  assert.equal(store.version, 8);
  assert.equal(code(() => claimAndTouch(7)), "VERSION_CONFLICT");
  // Sequential repeat with the fresh version succeeds; operation replay and
  // version-less repeats stay no-ops.
  assert.equal(claimAndTouch(8).touch, true);
  assert.equal(attendanceIdempotentClaim({ participant: store, expectedVersion: 7, operationReplay: true }).touch, false);
  assert.equal(attendanceIdempotentClaim({ participant: store, expectedVersion: undefined, operationReplay: false }).touch, false);
});

ok("ATT-04 block attendance after session completed/cancelled and after participant completion", () => {
  for (const status of ["completed", "cancelled", "draft", "approved"])
    assert.equal(code(() => applyAttendance({ session: { ...session, status }, participant: roster("u1"), attendanceStatus: "present", evidence: wp01, actorId: "m1", now })), "SESSION_NOT_OPEN", status);
  const done = applyAttendance({ session, participant: roster("u1"), attendanceStatus: "present", evidence: wp01, actorId: "m1", now }).participant;
  assert.equal(code(() => applyAttendance({ session, participant: done, attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now })), "ALREADY_COMPLETED");
});

ok("ATT-05 unique denominator: duplicates/events never inflate stats or report", () => {
  const dup = [
    roster("u1", { attendanceStatus: "present", completionStatus: "completed", version: 3 }),
    roster("u1", { id: "dup1", attendanceStatus: "absent", version: 1 }), // stale duplicate
    roster("u2", { attendanceStatus: "absent" }),
    roster("u3", { attendanceStatus: "pending" }),
  ];
  assert.equal(uniqueParticipants(dup).length, 3);
  const st = attendanceStats(dup);
  assert.deepEqual([st.participants, st.present, st.absent, st.pending, st.attendanceDenominator, st.attendanceRate, st.completionDenominator, st.completed], [3, 1, 1, 1, 3, 33.3, 3, 1]); // denominator = unique roster - excused; pending stays in
  const r = sessionReport([session], dup);
  assert.deepEqual([r.participants, r.attendanceDenominator, r.attendanceRate, r.completionRate], [3, 3, 33.3, 33.3]);
});

ok("ATT-06 makeup linked original session/lesson version/reason/deadline; guards", () => {
  const absent = applyAttendance({ session, participant: roster("u2"), attendanceStatus: "excused", evidence: noEvidence, actorId: "m1", now }).participant;
  const deadline = new Date(Date.now() + 7 * 864e5).toISOString();
  const a = buildMakeupAssignment({ session: { ...session, status: "completed" }, participant: absent, reason: "Ốm có giấy", deadline, actorId: "m1", now });
  assert.equal(a.id, "makeup_s1_u2"); // deterministic: re-assign dedupes
  assert.deepEqual([a.originalSessionId, a.originalParticipantId, a.lessonVersion, a.makeupReason, a.deadline, a.topicId, a.assignedToUserId, a.required, a.participantStatus],
    ["s1", "sp_s1_u2", "Bản 2", "Ốm có giấy", deadline, "t1", "u2", true, "not_started"]);
  assert.equal(code(() => buildMakeupAssignment({ session, participant: roster("u1", { attendanceStatus: "present" }), reason: "x", deadline, actorId: "m1", now })), "MAKEUP_NOT_NEEDED");
  assert.equal(code(() => buildMakeupAssignment({ session, participant: absent, reason: " ", deadline, actorId: "m1", now })), "MAKEUP_REASON_REQUIRED");
  assert.equal(code(() => buildMakeupAssignment({ session, participant: absent, reason: "x", deadline: "2020-01-01", actorId: "m1", now })), "MAKEUP_DEADLINE_INVALID");
  assert.equal(code(() => buildMakeupAssignment({ session: { ...session, lessonVersion: null }, participant: absent, reason: "x", deadline, actorId: "m1", now })), "LESSON_VERSION_REQUIRED");
  assert.equal(code(() => buildMakeupAssignment({ session: { ...session, status: "cancelled" }, participant: absent, reason: "x", deadline, actorId: "m1", now })), "SESSION_NOT_MAKEUPABLE");
});

ok("ATT-07 makeup completion only WP-01, syncs participant once, attendance preserved", () => {
  const absent = applyAttendance({ session, participant: roster("u2"), attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now }).participant;
  const a = buildMakeupAssignment({ session, participant: absent, reason: "Vắng", deadline: new Date(Date.now() + 864e5).toISOString(), actorId: "m1", now });
  const noSync = syncMakeupCompletion({ participant: absent, assignment: a, evidence: noEvidence, now });
  assert.equal(noSync.synced, false); assert.equal(noSync.participant.completionStatus, "pending");
  const synced = syncMakeupCompletion({ participant: absent, assignment: a, evidence: wp01, now });
  assert.equal(synced.synced, true);
  assert.equal(synced.participant.completionStatus, "completed");
  assert.equal(synced.participant.attendanceStatus, "absent"); // history not rewritten
  assert.equal(synced.participant.makeupAssignmentId, a.id);
  const again = syncMakeupCompletion({ participant: synced.participant, assignment: synced.assignment, evidence: wp01, now });
  assert.equal(again.idempotent, true); assert.equal(again.participant.history.length, synced.participant.history.length);
  // report counts the synced completion exactly once
  const r = sessionReport([session], [synced.participant, synced.participant]);
  assert.deepEqual([r.participants, r.completed, r.present], [1, 1, 0]);
});

ok("ATT-07b present learner later WP-01 evidence syncs session once; absent does not", () => {
  const present = applyAttendance({ session, participant: roster("u1"), attendanceStatus: "present", evidence: noEvidence, actorId: "m1", now }).participant;
  assert.equal(present.completionStatus, "pending");
  const synced = syncSessionCompletion({ participant: present, assignment: { id: "ap1" }, evidence: wp01, now });
  assert.equal(synced.synced, true); assert.equal(synced.participant.completionStatus, "completed");
  assert.equal(syncSessionCompletion({ participant: synced.participant, assignment: { id: "ap1" }, evidence: wp01, now }).idempotent, true);
  const absent = applyAttendance({ session, participant: roster("u2"), attendanceStatus: "absent", evidence: wp01, actorId: "m1", now }).participant;
  assert.equal(syncSessionCompletion({ participant: absent, assignment: { id: "ap2" }, evidence: wp01, now }).synced, false);
});

ok("ATT-08 Express + Apps Script + UI mirrors wired", () => {
  const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
  for (const needle of ["/api/centralized-sessions/:id/makeup", "applyAttendance({", "attendanceIdempotentClaim({", "buildMakeupAssignment({", "syncMakeupCompletion({", "NOT_ON_ROSTER"])
    assert.ok(server.includes(needle), `server ${needle}`);
  assert.ok(!server.includes("if(!mine)mine=await centralizedRepository.createParticipant"), "register must not expand roster");
  for (const needle of ["actionCentralizedMakeup_", "centralized_makeup", "syncCentralizedCompletion_(a,itemEvidence)", "NOT_ON_ROSTER", "SESSION_NOT_OPEN", "attendanceStats_(ps)", "centralizedWrite_(\'CentralizedParticipants\',fresh,body.expectedVersion)", "uniqueParticipants_"])
    assert.ok(gs.includes(needle), `gs ${needle}`);
  assert.ok(!gs.includes("if(!mine)mine=centralizedWrite_('CentralizedParticipants'"), "gs register must not expand roster");
  assert.ok(ui.includes('x.status !== "published"'), "ui blocks attendance after complete/cancel");
  assert.ok(ui.includes("makeupCentralizedSession"), "ui makeup");
  // UI stats use the same actual-session standard: present/(roster-excused)
  // via sessionReport, with makeup shown overall and per session (bySession).
  assert.ok(ui.includes("sessionReport(visibleSessions, participants)"), "ui attendance stats via sessionReport");
  assert.ok(ui.includes("report.attendanceDenominator") && ui.includes("report.bySession"), "ui denominator + bySession");
  assert.ok(ui.includes("x.makeupCompleted") && ui.includes("x.makeupRequired"), "ui makeup bySession display");
  assert.ok(!ui.includes("present / checked"), "ui must not use present/checked denominator");
});

ok("ATT-09 education-quality summary uses centralizedSessions, not interactive records", () => {
  const interactiveOnly = qualityCounts([{ id: "prompt1", type: "interactive", status: "closed", payload: { kind: "prompt", sessionId: "ghost" } } as any]);
  assert.deepEqual([interactiveOnly.centralizedSessions.total, interactiveOnly.centralizedSessions.participants, interactiveOnly.centralizedSessions.attendanceRate], [0, 0, null]);
  const counts = qualityCounts([], [session, session, { ...session, id: "s2", status: "completed" }], [
    roster("u1", { attendanceStatus: "present", completionStatus: "completed", version: 2 }),
    roster("u1", { id: "stale", attendanceStatus: "absent", version: 1 }),
    roster("u2", { attendanceStatus: "absent" }),
    { ...roster("u9"), sessionId: "ghost", attendanceStatus: "present" },
  ]);
  assert.deepEqual([counts.centralizedSessions.total, counts.centralizedSessions.byStatus.published, counts.centralizedSessions.byStatus.completed,
    counts.centralizedSessions.participants, counts.centralizedSessions.present, counts.centralizedSessions.absent,
    counts.centralizedSessions.attendanceRate, counts.centralizedSessions.completed, counts.centralizedSessions.completionRate],
    [2, 1, 1, 2, 1, 1, 50, 1, 50]);
  const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  assert.ok(server.includes("qualityCounts(records,centralizedSessions,centralizedParticipants)"), "Express quality summary must use centralizedSessions");
  assert.ok(gs.includes("qualityCounts_(records,centralizedSessions,centralizedParticipants)"), "Apps Script quality summary must use centralizedSessions");
});

ok("ATT-10 cancelled/draft session personnel excluded; denominator = unique roster - excused; makeup per session", () => {
  const held = { ...session, id: "sHeld", status: "completed" };
  const cancelled = { ...session, id: "sCancel", status: "cancelled" };
  const draft = { ...session, id: "sDraft", status: "draft" };
  const mk = (sessionId: string, userId: string, extra: any = {}) => ({ id: `sp_${sessionId}_${userId}`, sessionId, userId, villageId: "YT01", militiaCategory: "mobile", attendanceStatus: "pending", completionStatus: "pending", version: 1, history: [], ...extra });
  const parts = [
    mk("sHeld", "u1", { attendanceStatus: "present", completionStatus: "completed", version: 2 }),
    mk("sHeld", "u2", { attendanceStatus: "absent", completionStatus: "completed", completionSource: "makeup_wp01_evidence", makeupAssignmentId: "makeup_sHeld_u2", version: 3 }),
    mk("sHeld", "u2", { id: "staleDup", attendanceStatus: "absent", version: 1 }), // duplicate: no double count
    mk("sHeld", "u3", { attendanceStatus: "excused", makeupAssignmentId: "makeup_sHeld_u3" }),
    mk("sHeld", "u4", { attendanceStatus: "absent" }),
    mk("sHeld", "u5"), // pending: stays in denominator
    mk("sCancel", "u1", { attendanceStatus: "present", completionStatus: "completed" }),
    mk("sCancel", "u6", { attendanceStatus: "absent", completionStatus: "completed", completionSource: "makeup_wp01_evidence", makeupAssignmentId: "makeup_sCancel_u6" }),
    mk("sDraft", "u7", { attendanceStatus: "present" }),
  ];
  const r = sessionReport([held, cancelled, draft], parts);
  assert.deepEqual([r.sessions, r.actualSessions, r.cancelledSessions], [3, 1, 1]); // history kept
  assert.deepEqual([r.participants, r.present, r.absent, r.excused, r.pending, r.completed], [5, 1, 2, 1, 1, 2]);
  assert.deepEqual([r.attendanceNumerator, r.attendanceDenominator, r.attendanceRate], [1, 4, 25]); // 5 roster - 1 excused
  assert.deepEqual([r.makeupRequired, r.makeupAssigned, r.makeupCompleted, r.makeupPending, r.makeupRate], [3, 2, 1, 2, 33.3]);
  assert.equal(r.items.length, 5); // cancelled/draft personnel not in actual items
  const byId = Object.fromEntries(r.bySession.map((x: any) => [x.sessionId, x]));
  assert.deepEqual([byId.sHeld.makeupRequired, byId.sHeld.makeupCompleted, byId.sHeld.makeupRate, byId.sHeld.excludedFromStats], [3, 1, 33.3, false]);
  assert.deepEqual([byId.sCancel.participants, byId.sCancel.present, byId.sCancel.makeupRequired, byId.sCancel.excludedFromStats], [0, 0, 0, true]);
  assert.equal(byId.sDraft.excludedFromStats, true);
  // qualityCounts aggregate + per-session use the same standard
  const counts = qualityCounts([], [held, cancelled], parts);
  assert.deepEqual([counts.centralizedSessions.total, counts.centralizedSessions.cancelledSessions, counts.centralizedSessions.participants,
    counts.centralizedSessions.attendanceRate, counts.centralizedSessions.makeupRequired, counts.centralizedSessions.makeupCompleted, counts.centralizedSessions.makeupRate],
    [2, 1, 5, 25, 3, 1, 33.3]);
  assert.equal(counts.centralizedSessions.bySession.find((x: any) => x.sessionId === "sCancel").participants, 0);
  // makeup completion preserves original absence and counts once even repeated
  const absent = applyAttendance({ session, participant: roster("u2"), attendanceStatus: "absent", evidence: noEvidence, actorId: "m1", now }).participant;
  const a = buildMakeupAssignment({ session, participant: absent, reason: "Vắng", deadline: new Date(Date.now() + 864e5).toISOString(), actorId: "m1", now });
  const synced = syncMakeupCompletion({ participant: absent, assignment: a, evidence: wp01, now }).participant;
  assert.equal(synced.attendanceStatus, "absent");
  assert.deepEqual(makeupStats([synced, synced, absent]), { makeupRequired: 1, makeupAssigned: 1, makeupCompleted: 1, makeupPending: 0, makeupRate: 100 });
  assert.equal(attendanceStats([synced]).attendanceRate, 0); // makeup never rewrites attendance
  assert.equal(makeupStats([]).makeupRate, null);
});

ok("ATT-11 Apps Script TEST + PROD-source stats mirror behaves identically", () => {
  const extract = (path: string) => {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    const names = ["uniqueParticipants_", "isActualSession_", "makeupStats_", "attendanceStats_", "sessionStatsBySession_"];
    let code = "";
    for (const name of names) {
      const start = src.indexOf(`function ${name}`);
      assert.ok(start >= 0, `${path}: ${name} missing`);
      let depth = 0, end = -1;
      for (let j = src.indexOf("{", start); j < src.length; j++) {
        if (src[j] === "{") depth++;
        if (src[j] === "}" && --depth === 0) { end = j; break; }
      }
      code += src.slice(start, end + 1) + "\n";
    }
    return new Function(`${code}; return { attendanceStats_, sessionStatsBySession_ };`)();
  };
  const sessions = [{ id: "sHeld", status: "completed" }, { id: "sCancel", status: "cancelled" }];
  const parts = [
    { sessionId: "sHeld", userId: "u1", attendanceStatus: "present", completionStatus: "completed", version: 1 },
    { sessionId: "sHeld", userId: "u2", attendanceStatus: "absent", completionStatus: "completed", completionSource: "makeup_wp01_evidence", makeupAssignmentId: "m2", version: 2 },
    { sessionId: "sHeld", userId: "u3", attendanceStatus: "excused", version: 1 },
    { sessionId: "sHeld", userId: "u4", attendanceStatus: "pending", version: 1 },
    { sessionId: "sCancel", userId: "u5", attendanceStatus: "present", completionStatus: "completed", version: 1 },
  ];
  for (const path of ["../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"]) {
    const gs = extract(path);
    const st = gs.attendanceStats_(parts, sessions);
    assert.deepEqual([st.participants, st.present, st.excused, st.attendanceDenominator, st.attendanceRate, st.makeupRequired, st.makeupCompleted, st.makeupRate],
      [4, 1, 1, 3, 33.3, 2, 1, 50], path);
    const by = gs.sessionStatsBySession_(sessions, parts);
    assert.deepEqual([by[0].makeupRequired, by[0].makeupRate, by[1].participants, by[1].excludedFromStats], [2, 50, 0, true], path);
  }
  const testGs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  assert.ok(testGs.includes("attendanceStats_(participants,sessions)"), "TEST qualityCounts must pass sessions");
  assert.ok(testGs.includes("bySession:sessionStatsBySession_(sessions,scoped)"), "TEST report per-session stats");
  const report = readFileSync(new URL("../src/services/reportService.ts", import.meta.url), "utf8");
  assert.ok(report.includes("isActualSession(session)") && report.includes("attendanceStats("), "reportService actual-session standard");
});

console.log(`wp03-attendance: ${passed}/${passed} PASS`);
