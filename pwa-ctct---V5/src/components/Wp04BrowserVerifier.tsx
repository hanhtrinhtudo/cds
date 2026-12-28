import React, { useMemo, useRef, useState } from "react";
import { legacyTestPreviewAction } from "../services/apiClient";
import newsService from "../services/newsService";
import { offlineSyncQueue, OFFLINE_SYNC_QUEUE_KEY } from "../services/offlineSyncQueue";
import {
  mapRemoteProgress, mapRemoteQuizAttempt, mapRemoteReview,
} from "../services/persistenceService";
import { publishedLibrary } from "../utils/cdsV2";
import { buildLearnerProfile } from "../utils/learnerProfile";
import {
  examDraftKey, parseExamDraft, remainingExamSeconds,
} from "../utils/learnerReview";

type Check = { id: string; status: "PASS" | "FAIL"; detail: string };

const randomHex = (bytes = 8) => [...crypto.getRandomValues(new Uint8Array(bytes))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => {
  if (!item || typeof item !== "object" || Array.isArray(item)) return item;
  return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
});

/**
 * WP-04 live runtime verifier (Deploy Preview TEST only).
 *
 * One synthetic flow, in order:
 * centralized session -> interactive answer -> attendance -> practice
 * wrong answers (+ offline-queue review pack) -> spaced schedule ->
 * official exam (draft save / fresh-login resume / submit retry) ->
 * remediation -> retest, with the original official result preserved.
 * It also compares two fresh-login session equivalents for
 * wrong-answer/spaced sync, learner-vs-admin profile data through the
 * same buildLearnerProfile used by the UI, and live library/policy
 * access. Synthetic TEST data only; published synthetic fixtures are
 * retired/archived/closed and synthetic learners suspended at the end.
 * It never locks/unlocks a register, never resets an existing user's
 * password, and never exports a token or synthetic password.
 */
export default function Wp04BrowserVerifier({ currentUser }: { currentUser: any }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<any>(() => {
    try { return JSON.parse(sessionStorage.getItem("wp04-browser-evidence") || "null"); }
    catch { return null; }
  });
  const secrets = useRef(new Set<string>());
  const allowed = useMemo(() => location.hostname === "deploy-preview-4--cdspct.netlify.app"
    && new URLSearchParams(location.search).get("wp04_verify") === "1", []);
  const clean = (value: unknown) => {
    let out = String(value ?? "");
    for (const secret of secrets.current) if (secret) out = out.split(secret).join("[redacted]");
    return out.replace(/token["']?\s*[:=]\s*["'][^"']+/gi, "token=<redacted>");
  };

  const run = async () => {
    if (running) return;
    setRunning(true); setLog([]);
    const checks: Check[] = [];
    const fixture: Record<string, unknown> = {};
    const localDraftKeys: string[] = [];
    let queueUserId = "";
    const say = (line: string) => setLog((old) => [...old, clean(line)]);
    const check = (id: string, condition: unknown, detail: string) => {
      const ok = Boolean(condition);
      checks.push({ id, status: ok ? "PASS" : "FAIL", detail: clean(detail) });
      say(`${ok ? "PASS" : "FAIL"} ${id}: ${detail}`);
      if (!ok) throw new Error(`${id}: ${detail}`);
    };
    const call = async (action: string, payload: any = {}, token?: string | null) => {
      try { return await legacyTestPreviewAction(action, payload, token); }
      catch (error: any) { error.message = clean(error?.message || error); throw error; }
    };
    const expectFail = async (id: string, promise: Promise<any>, pattern: RegExp) => {
      try {
        const value = await promise;
        check(id, false, `expected rejection, got ${JSON.stringify(value).slice(0, 200)}`);
      } catch (error: any) {
        check(id, pattern.test(clean(error?.message || error)), `rejected: ${error?.message || error}`);
      }
    };
    const allPages = async (action: string, payload: any = {}, token?: string | null) => {
      const items: any[] = [];
      for (let page = 1; page <= 100; page++) {
        const result = await call(action, { ...payload, page, pageSize: 100 }, token);
        items.push(...(result.items || []));
        if (items.length >= Number(result.total ?? items.length) || !(result.items || []).length) {
          return items;
        }
      }
      throw new Error(`${action}: pagination did not terminate`);
    };
    const limitations = [
      "Two-context proof is a session equivalent: two fresh logins with distinct tokens in this browser, "
        + "with no learner token/draft read from or left in localStorage. It is not two physical devices "
        + "or two isolated browser profiles; a literal second-context run is still a manual audit step.",
      "Offline proof simulates the network failure at the offline-queue sender boundary and then flushes "
        + "through the real TEST backend. It does not toggle the OS/browser network and deliberately does "
        + "not dispatch a global online event (that could flush the signed-in Admin's real queue).",
      "Exam reload proof is server-draft save + fresh-login resume (same attemptId/startedAt/answers) "
        + "plus the real local ExamDraft parser on a synthetic-namespaced key that is removed afterwards. "
        + "It does not reload this verifier page mid-run, which would lose the in-memory synthetic session.",
      "Profile consistency compares independently fetched learner-scoped and admin-scoped backend rows "
        + "through the same buildLearnerProfile the UI uses; it does not render the learner/Admin screens.",
      "Attempt/result/reflection/assignment history rows are intentionally preserved (no delete API is "
        + "used); cleanup retires/archives/closes published synthetic fixtures and suspends synthetic "
        + "learners. On a mid-run FAIL, fixture ids in the evidence identify what needs manual TEST cleanup.",
    ];
    try {
      check("ENV-TEST-ONLY", allowed, "exact Deploy Preview host + wp04_verify=1");
      check("ENV-ADMIN", currentUser?.role === "admin",
        `saved Admin session role=${currentUser?.role || "unknown"}`);
      const health = await call("system.health", {}, null);
      const healthActions: string[] = health.actions || [];
      check("ENV-HEALTH", health.ok === true
        && ["assessment_check_answer", "ai_verified_context", "centralized_create",
          "centralized_attendance", "interactive_answer", "interactive_aggregate",
          "assessment_exam_save_draft", "remedial_assign", "remediation_comparison",
          "searchDocs"].every((action) => healthActions.includes(action)),
      `TEST backend actions=${healthActions.length} incl. WP-04/UAT-02 actions; build=${health.build || "unknown"}`);
      const persistenceHealth = await call("persistence.health", {}, null);
      check("ENV-PERSISTENCE-HEALTH", persistenceHealth.ok === true
        && (persistenceHealth.actions || []).includes("quizAttempt.save")
        && (persistenceHealth.actions || []).includes("progress.upsert")
        && (persistenceHealth.actions || []).includes("review.save")
        && (persistenceHealth.actions || []).includes("review.listMine"),
      `persistence actions=${(persistenceHealth.actions || []).length}`);
      // Register preservation baseline: HC-KT 2026-12 locked exactly as-is,
      // Yên Thế 2026-12 registers exactly as-is and none locked (open).
      const registerSnapshot = async () => {
        const all = await call("quality_records_list");
        const rows = (all.records || []).filter((r: any) => r.type === "register"
          && String(r.payload?.period) === "2026-12")
          .map((r: any) => ({ id: r.id, learnerId: r.learnerId,
            unit: r.unit || r.payload?.unit, status: r.status,
            version: r.version, payload: r.payload }))
          .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
        return {
          hcktLocked: rows.filter((r: any) => r.status === "locked" && r.unit === "Phòng HC-KT"),
          yenThe: rows.filter((r: any) => r.unit === "Ban CHQS xã Yên Thế"),
        };
      };
      const registersBefore = await registerSnapshot();
      check("UAT04-LOCK-BASELINE", registersBefore.hcktLocked.length >= 1,
        `locked Phòng HC-KT 2026-12 registers=${registersBefore.hcktLocked.length}`);
      check("UAT04-YENTHE-OPEN-BASELINE",
        registersBefore.yenThe.every((r: any) => r.status !== "locked"),
        `Yên Thế 2026-12 registers=${registersBefore.yenThe.length}, locked=0 (open)`);
      const runId = `${Date.now().toString(36)}${randomHex(3)}`;
      const topicId = `topic_wp04_${runId}`;
      const lessonId = `lesson_wp04_${runId}`;
      const planId = `plan_wp04_${runId}`;
      const libraryId = `library_wp04_${runId}`;
      const promptId = `interactive_wp04_${runId}`;
      Object.assign(fixture, { runId, topicId, lessonId, planId, libraryId, promptId });

      // Fresh synthetic learners only; random passwords stay in browser memory.
      const makeLearner = async (label: string) => {
        const username = `wp04${label}${runId}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 28);
        const temporary = `Wp04${randomHex(9)}a1`;
        const finalPassword = `Wp04${randomHex(12)}b2`;
        secrets.current.add(temporary); secrets.current.add(finalPassword);
        const created = await call("admin_bulk_create_militia", { users: [{
          username, fullName: `TEST WP04 ${label.toUpperCase()} ${runId}`,
          unit: "Ban CHQS xã Yên Thế", villageId: "YT01", village: "Thôn Đề Nắm",
          militiaCategory: "on_site", role: "member", temporaryPassword: temporary,
          synthetic: true, testMarker: "WP04_SYNTHETIC",
        }] });
        const row = (created.created || created.users || [])
          .find((item: any) => item?.username === username);
        const createErrors = [...(created.failed || []), ...(created.skipped || [])]
          .map((item: any) => item?.error || item?.code).filter(Boolean).join("; ");
        check(`UAT01-CREATE-${label}`, row?.id,
          row?.id ? `synthetic learner ${username} created`
            : `synthetic learner ${username} not created${createErrors ? `: ${createErrors}` : ""}`);
        await call("admin_confirm_handover", { id: row.id, identityVerified: true });
        const temp = await call("login", { username, account: username, password: temporary }, null);
        secrets.current.add(temp.token);
        await call("change_password", { currentPassword: temporary, newPassword: finalPassword }, temp.token);
        const session = await call("login", { username, account: username, password: finalPassword }, null);
        secrets.current.add(session.token);
        check(`UAT01-LOGIN-${label}`, String(session.user?.id) === String(row.id),
          `${label} session in browser memory only`);
        return { id: String(row.id), username, token: session.token as string, password: finalPassword };
      };
      const learner = await makeLearner("a");
      const outsider = await makeLearner("b");
      queueUserId = learner.id;
      fixture.learnerId = learner.id;
      fixture.outsiderId = outsider.id;
      // Fresh-login session equivalent: a brand-new login for the same
      // synthetic learner. The token must differ and nothing about this
      // learner may be read from localStorage.
      const freshLogin = async (label: string) => {
        const session = await call("login",
          { username: learner.username, account: learner.username, password: learner.password }, null);
        secrets.current.add(session.token);
        const me = await call("me", {}, session.token);
        check(`SYNC-FRESH-LOGIN-${label}`,
          String(session.user?.id || me.user?.id || me.id) === learner.id
            && session.token !== learner.token,
          `${label}: fresh login, distinct token, same synthetic learner, token not exported`);
        return session.token as string;
      };

      // Published lesson + 2 published review questions (synthetic TEST content).
      const planCreated = await call("quality_record_upsert", { record: {
        id: planId, type: "plan", status: "approved",
        payload: { title: `TEST WP04 Kế hoạch ${runId}`,
          basis: `TEST WP04 fixture ${runId}`, approver: "TEST WP04",
          audience: "TEST WP04 synthetic", program: `TEST WP04 ${runId}`,
          evidenceRef: "TEST WP04 fixture",
          startsAt: new Date(Date.now() - 86400e3).toISOString(),
          endsAt: new Date(Date.now() + 30 * 86400e3).toISOString() },
      } });
      const lessonPayload = { topicId, planId, title: `TEST WP04 Bài học ${runId}`,
        objective: "Mục tiêu kiểm chứng WP-04", instructor: "TEST WP04",
        content: "Nội dung tổng hợp chỉ dùng kiểm chứng TEST.", source: "TEST WP04 fixture",
        versionLabel: "v1", reflectionRequired: "true", quizRequired: "true",
        reviewQuestions: "TEST WP04 câu hỏi củng cố" };
      const approvedLesson = await call("quality_record_upsert", { record: {
        id: lessonId, type: "lesson", status: "approved", payload: lessonPayload,
      } });
      const publishedLesson = await call("quality_record_upsert", { record: {
        id: lessonId, type: "lesson", status: "published", payload: lessonPayload,
      }, expectedVersion: approvedLesson.record.version });
      const questions = [1, 2].map((n) => ({
        id: `q_wp04_${runId}_${n}`, topicId, lessonId, lessonTitle: `TEST WP04 Bài học ${runId}`, topicTitle: `TEST WP04 ${runId}`,
        questionText: `TEST WP04 câu ${n}: phương án đúng là A?`,
        options: ["Đúng", "Sai một", "Sai hai", "Sai ba"], correctAnswers: [0],
        explanation: "Giải thích TEST WP04.", reference: "TEST WP04 fixture",
        source: "TEST WP04 fixture", versionLabel: "v1", bankStatus: "published",
        assessmentTypes: ["review", "official"], status: "published",
      }));
      for (const q of questions) {
        const saved = await call("assessment_question_upsert", q);
        await call("assessment_question_transition", { id: q.id, status: "approved" });
        const published = await call("assessment_question_transition", { id: q.id, status: "published" });
        check(`LEARN01-QUESTION-${q.id.slice(-1)}`, saved.item?.id === q.id
          && published.item?.bankStatus === "published", "question approved + published");
      }
      const assignment = await call("admin_assign_militia", {
        topicId, targetType: "topic", assignmentScope: "users", recipientUserIds: [learner.id], participantUserIds: [learner.id],
        required: true, deadline: new Date(Date.now() + 86400e3).toISOString(),
        lessonId, lessonVersion: "v1", note: `TEST WP04 ${runId}`,
      });
      const assignmentGroupId = String(assignment.assignmentId || assignment.assignment?.id || "");
      const mineFirst = await call("my_assignments", {}, learner.token);
      const assignmentId = String((mineFirst.items || []).find((a: any) =>
        String(a.assignmentId) === assignmentGroupId && a.topicId === topicId)?.id || "");
      check("UAT01-ASSIGN", assignmentId, `assignment=${assignmentId || "missing"}`);
      fixture.assignmentId = assignmentId;

      const mine = mineFirst;
      check("HOME02-ASSIGNMENT-CONTEXT", (mine.items || mine.assignments || [])
        .some((a: any) => String(a.id) === assignmentId && a.topicId === topicId),
      "learner sees exact assignment/topic context");
      const outsiderMine = await call("my_assignments", {}, outsider.token);
      check("UAT04-OUTSIDER", !(outsiderMine.items || outsiderMine.assignments || [])
        .some((a: any) => String(a.id) === assignmentId), "outsider does not see assignment");

      // ---- UAT-02 step 1: centralized session for exactly this learner.
      const sessionStartsAt = new Date(Date.now() - 30 * 60e3).toISOString();
      const sessionEndsAt = new Date(Date.now() + 2 * 3600e3).toISOString();
      const sessionPayload = {
        title: `TEST WP04 Học tập trung ${runId}`, topicId, lessonId, planId,
        startsAt: sessionStartsAt, endsAt: sessionEndsAt,
        place: "TEST WP04 (synthetic)", instructorName: "TEST WP04",
        instructorId: String(currentUser.id), scope: "users",
        participantUserIds: [learner.id],
        operationId: `session_wp04_${runId}`,
      };
      const sessionCreated = await call("centralized_create", sessionPayload);
      const sessionId = String(sessionCreated.item?.id || "");
      fixture.sessionId = sessionId;
      check("UAT02-SESSION-CREATE", sessionId && sessionCreated.item?.status === "draft"
        && (sessionCreated.item?.participantUserIds || []).map(String).join(",") === learner.id,
      `centralized session=${sessionId || "missing"} draft, roster=synthetic learner only`);
      const sessionRetry = await call("centralized_create", sessionPayload);
      check("UAT02-SESSION-RETRY-IDEMPOTENT",
        String(sessionRetry.item?.id) === sessionId && sessionRetry.idempotent === true,
        "same session operation retry returns the same session, no duplicate roster");
      const sessionApproved = await call("centralized_transition",
        { id: sessionId, status: "approved", expectedVersion: sessionCreated.item.version });
      const sessionPublished = await call("centralized_transition",
        { id: sessionId, status: "published", expectedVersion: sessionApproved.item.version });
      check("UAT02-SESSION-PUBLISHED", sessionPublished.item?.status === "published",
        "session draft -> approved -> published");
      const learnerSessions = await allPages("centralized_sessions", {}, learner.token);
      const learnerSession = learnerSessions.find((s: any) => String(s.id) === sessionId);
      check("UAT02-SESSION-LEARNER-VISIBLE", learnerSession?.status === "published"
        && String(learnerSession?.myParticipant?.userId) === learner.id,
      "learner sees published session with own roster row");
      const outsiderSessions = await allPages("centralized_sessions", {}, outsider.token);
      check("UAT02-SESSION-OUTSIDER-HIDDEN",
        !outsiderSessions.some((s: any) => String(s.id) === sessionId),
        "outsider does not see the users-scoped session");
      const registered = await call("centralized_register", { id: sessionId }, learner.token);
      check("UAT02-SESSION-REGISTER",
        String(registered.item?.userId) === learner.id
          && registered.item?.registrationStatus === "registered",
        "learner registered for the centralized session");

      // ---- UAT-02 step 2: interactive prompt inside the published session.
      const promptPayload = {
        kind: "prompt", sessionId, planId, phase: "pre",
        questionId: questions[0].id,
        opensAt: sessionStartsAt, closesAt: sessionEndsAt,
      };
      const promptCreated = await call("quality_record_upsert", { record: {
        id: promptId, type: "interactive", status: "question", payload: promptPayload,
      } });
      check("UAT02-INTERACTIVE-PROMPT", promptCreated.record?.id === promptId
        && promptCreated.record?.payload?.correct === undefined
        && promptCreated.record?.payload?.questionText === questions[0].questionText,
      "interactive prompt published from bank question, no correct answer in payload");
      const learnerRecordsAtPrompt = await call("quality_records_list", {}, learner.token);
      const learnerPrompt = (learnerRecordsAtPrompt.records || [])
        .find((r: any) => r.id === promptId);
      check("UAT02-INTERACTIVE-LEARNER-VISIBLE", Boolean(learnerPrompt)
        && learnerPrompt.payload?.correct === undefined,
      "learner sees open prompt without correctness leak");
      const interactiveAnswer = await call("interactive_answer",
        { promptId, choice: 0 }, learner.token);
      check("UAT02-INTERACTIVE-ANSWER", interactiveAnswer.ok === true
        && interactiveAnswer.correct === null && interactiveAnswer.revealed === false
        && Number(interactiveAnswer.record?.payload?.choice) === 0,
      "backend recorded interactive answer; correctness hidden before close");
      const interactiveRetry = await call("interactive_answer",
        { promptId, choice: 1 }, learner.token);
      check("UAT02-INTERACTIVE-RETRY-IDEMPOTENT",
        interactiveRetry.idempotent === true
          && Number(interactiveRetry.record?.payload?.choice) === 0,
        "second interactive answer cannot overwrite the first");
      await expectFail("UAT02-INTERACTIVE-OUTSIDER",
        call("interactive_answer", { promptId, choice: 0 }, outsider.token),
        /NOT_PARTICIPANT|NOT_PRESENT|FORBIDDEN|PROMPT_NOT_FOUND/);
      const aggregateOpenAdmin = await call("interactive_aggregate", { promptId });
      check("UAT02-INTERACTIVE-AGGREGATE-OPEN",
        Number(aggregateOpenAdmin.total) === 1
          && Number(aggregateOpenAdmin.participants) === 1
          && Number(aggregateOpenAdmin.registeredParticipants) === 1
          && Number(aggregateOpenAdmin.unanswered) === 0
          && aggregateOpenAdmin.correct === null && aggregateOpenAdmin.revealed === false,
        `admin aggregate answered=${aggregateOpenAdmin.total}/${aggregateOpenAdmin.participants}, correctness hidden pre-close`);
      const aggregateOpenLearner = await call("interactive_aggregate",
        { promptId }, learner.token);
      check("UAT02-INTERACTIVE-AGGREGATE-LEARNER-REDACTED",
        aggregateOpenLearner.correct === null
          && (aggregateOpenLearner.options || []).every((o: any) => o.count === null),
        "learner aggregate hides live distribution and correctness pre-close");

      // ---- UAT-02 step 3: attendance (present), idempotent retry, report.
      const attendanceOperationId = `attendance_wp04_${runId}`;
      const attendance = await call("centralized_attendance", {
        id: sessionId, userId: learner.id, attendanceStatus: "present",
        operationId: attendanceOperationId, note: "TEST WP04 synthetic",
      });
      check("UAT02-ATTENDANCE-PRESENT",
        String(attendance.item?.userId) === learner.id
          && attendance.item?.attendanceStatus === "present",
        "attendance present recorded by Admin");
      const attendanceRetry = await call("centralized_attendance", {
        id: sessionId, userId: learner.id, attendanceStatus: "present",
        operationId: attendanceOperationId, note: "TEST WP04 synthetic",
      });
      check("UAT02-ATTENDANCE-RETRY-IDEMPOTENT", attendanceRetry.idempotent === true
        && attendanceRetry.item?.attendanceStatus === "present",
        "same attendance operation retry is idempotent");
      const sessionReport = await call("centralized_report", {});
      const sessionStats = (sessionReport.bySession || [])
        .find((row: any) => String(row.sessionId) === sessionId);
      check("UAT02-ATTENDANCE-REPORT", sessionStats
        && Number(sessionStats.participants) === 1
        && Number(sessionStats.present) === 1
        && Number(sessionStats.attendanceNumerator) === 1
        && Number(sessionStats.attendanceDenominator) === 1
        && Number(sessionStats.attendanceRate) === 100,
      `centralized report present=${sessionStats?.present}/${sessionStats?.attendanceDenominator} rate=${sessionStats?.attendanceRate}`);
      // Close the prompt: only now may correctness/aggregate be revealed.
      const promptClosed = await call("quality_record_upsert", { record: {
        id: promptId, type: "interactive", status: "closed", payload: promptPayload,
      }, expectedVersion: promptCreated.record.version });
      const aggregateClosed = await call("interactive_aggregate", { promptId });
      check("UAT02-INTERACTIVE-CLOSED-REVEALED", promptClosed.record?.status === "closed"
        && aggregateClosed.revealed === true
        && Number(aggregateClosed.total) === 1
        && Number(aggregateClosed.correct) === 1
        && Number(aggregateClosed.correctRate) === 1,
      "closed prompt reveals backend aggregate correct=1/1");

      // ---- UAT-02 step 4: practice wrong answers -> spaced schedule.
      // Self-check fail (5/10) cannot complete; pass (10/10) + reflection flow.
      const attempt = (id: string, answers: Record<string, number[]>, extra: any = {}) =>
        call("quizAttempt.save", {
          attemptId: id, quizType: "learningQuiz", topicId, assignmentId,
          questionIds: questions.map((q) => q.id), startedAt: new Date().toISOString(),
          submittedAt: new Date().toISOString(), answers, lessonVersion: "v1", ...extra,
        }, learner.token);
      const failId = `attempt_wp04_fail_${runId}`;
      fixture.practiceFailAttemptId = failId;
      const failed = await attempt(failId,
        { [questions[0].id]: [0], [questions[1].id]: [1] }, { sessionId });
      check("LEARN03-FAIL-GRADED", Number(failed.item?.Score ?? failed.item?.score) === 5,
        `backend score=${failed.item?.Score ?? failed.item?.score}`);
      const retry = await attempt(failId,
        { [questions[0].id]: [0], [questions[1].id]: [1] }, { sessionId });
      check("LEARN03-RETRY-IDEMPOTENT", retry.idempotent === true || retry.created === false,
        "same attempt retry deduped");
      await expectFail("LEARN03-CONFLICT",
        attempt(failId, { [questions[0].id]: [1], [questions[1].id]: [1] }, { sessionId }),
        /ATTEMPT_PAYLOAD_CONFLICT/);
      await expectFail("LEARN04-NO-COMPLETE-FAIL", call("progress.upsert", {
        topicId, status: "COMPLETED", progressPercent: 100,
      }, learner.token), /COMPLETION_EVIDENCE_MISSING/);
      const checked = await call("assessment_check_answer",
        { questionId: questions[1].id, selectedAnswers: [1] }, learner.token);
      check("REV04-CHECK-ANSWER", checked.correct === false
        && JSON.stringify(checked.correctAnswers) === "[0]" && checked.explanation,
      "backend check-answer returns confirmed answer + explanation");

      // Wrong-answer review pack through the real offline queue: first a
      // simulated offline flush (sender boundary), then an online flush
      // to the TEST backend. The item must stay queued while offline and
      // retire only after server confirmation.
      const reviewPack = {
        attemptId: failId, sourceType: "learningQuiz",
        title: `TEST WP04 Bài học ${runId}`,
        submittedAt: new Date().toISOString(),
        score: 5, total: 2, correct: 1, wrong: 1, skip: 0,
        topicId, lessonVersion: "v1",
        answers: [
          { qid: questions[0].id, ok: true, qtext: questions[0].questionText,
            chosen: 0, chosenText: "Đúng", correctText: "Đúng",
            explain: "Giải thích TEST WP04.", topic: `TEST WP04 ${runId}` },
          { qid: questions[1].id, ok: false, qtext: questions[1].questionText,
            chosen: 1, chosenText: "Sai một", correctText: "Đúng",
            explain: "Giải thích TEST WP04.", topic: `TEST WP04 ${runId}` },
        ],
      };
      const queued = offlineSyncQueue.enqueue(learner.id, "review.save", reviewPack);
      check("OFFLINE-QUEUE-ENQUEUED",
        offlineSyncQueue.list(learner.id).some((item) => item.id === queued.id),
        "wrong-answer review pack queued for synthetic learner only");
      const offlineFlush = await offlineSyncQueue.flushQueue(learner.token, learner.id,
        async () => {
          throw Object.assign(new Error("simulated offline (sender boundary)"),
            { code: "NETWORK_ERROR", retryable: true });
        });
      const stillQueued = offlineSyncQueue.list(learner.id)
        .find((item) => item.id === queued.id);
      check("OFFLINE-QUEUE-RETAINED", offlineFlush.succeeded === 0
        && offlineFlush.failed === 1 && Boolean(stillQueued)
        && Number(stillQueued?.attempts) === 1,
      `offline flush kept item queued attempts=${stillQueued?.attempts}, nothing confirmed`);
      const onlineFlush = await offlineSyncQueue.flushQueue(learner.token, learner.id,
        (item) => call(item.type, item.payload, learner.token), { force: true });
      check("OFFLINE-QUEUE-ONLINE-CONFIRMED", onlineFlush.succeeded === 1
        && onlineFlush.pending === 0
        && !offlineSyncQueue.list(learner.id).some((item) => item.id === queued.id),
      "online flush confirmed by TEST backend and retired the queue item");
      const reviewsAfterFlush = await call("review.listMine", {}, learner.token);
      check("OFFLINE-REVIEW-SERVER-READBACK",
        (reviewsAfterFlush.items || []).some((r: any) =>
          String(r.AttemptID || r.attemptId) === failId),
        "review pack readable from backend after online flush");

      const passId = `attempt_wp04_pass_${runId}`;
      const passed = await attempt(passId, { [questions[0].id]: [0], [questions[1].id]: [0] });
      check("LEARN03-PASS-GRADED", Number(passed.item?.Score ?? passed.item?.score) === 10,
        `backend score=${passed.item?.Score ?? passed.item?.score}`);
      await expectFail("LEARN04-NO-COMPLETE-NO-REFLECTION", call("progress.upsert", {
        topicId, status: "COMPLETED", progressPercent: 100,
      }, learner.token), /COMPLETION_EVIDENCE_MISSING/);

      // Spaced schedule from the failed practice attempt; not due yet.
      const records = await call("quality_records_list", {}, learner.token);
      const spaced = (records.records || []).find((r: any) => r.type === "spaced_review"
        && r.payload?.questionId === questions[1].id);
      check("REV03-SPACED-SCHEDULED", spaced && spaced.payload?.stage === 0
        && Date.parse(spaced.payload?.dueAt) > Date.now(), `spaced dueAt=${spaced?.payload?.dueAt || "missing"}`);
      if (spaced) await expectFail("REV03-NOT-DUE", call("spaced_review_answer",
        { id: spaced.id, choice: 0, operationId: `spaced_wp04_${runId}` }, learner.token), /NOT_DUE/);

      // Two fresh-login session equivalents must read identical
      // wrong-answer + spaced state from the backend, with no shared
      // localStorage learner state.
      const wrongSpacedSnapshot = async (token: string) => {
        const [attempts, reviews, quality] = await Promise.all([
          call("quizAttempt.listMine", {}, token),
          call("review.listMine", {}, token),
          call("quality_records_list", {}, token),
        ]);
        const failAttempt = (attempts.items || [])
          .find((r: any) => String(r.AttemptID || r.attemptId || r.id) === failId);
        const failReview = (reviews.items || [])
          .find((r: any) => String(r.AttemptID || r.attemptId) === failId);
        const reviewAnswers = (() => {
          const raw = failReview?.answers ?? failReview?.AnswersJSON;
          if (Array.isArray(raw)) return raw;
          try { return JSON.parse(String(raw || "[]")); } catch { return []; }
        })();
        const spacedRows = (quality.records || [])
          .filter((r: any) => r.type === "spaced_review"
            && questions.some((q) => q.id === r.payload?.questionId))
          .map((r: any) => ({ id: r.id, status: r.status,
            questionId: r.payload?.questionId, stage: r.payload?.stage,
            dueAt: r.payload?.dueAt, sourceAttemptId: r.payload?.sourceAttemptId }))
          .sort((a: any, b: any) => String(a.questionId).localeCompare(String(b.questionId)));
        return {
          failScore: Number(failAttempt?.Score ?? failAttempt?.score),
          failAnswers: (() => {
            const raw = failAttempt?.AnswersJSON ?? failAttempt?.answers;
            if (raw && typeof raw === "object") return raw;
            try { return JSON.parse(String(raw || "{}")); } catch { return {}; }
          })(),
          wrong: reviewAnswers.filter((a: any) => a?.ok === false)
            .map((a: any) => ({ qid: a.qid, chosenText: a.chosenText,
              correctText: a.correctText, explain: a.explain })),
          spaced: spacedRows,
        };
      };
      const contextA = await wrongSpacedSnapshot(learner.token);
      const contextBToken = await freshLogin("B");
      const contextB = await wrongSpacedSnapshot(contextBToken);
      const learnerDraftKey = examDraftKey(learner.id, `exam_wp04_${runId}`);
      check("SYNC-WRONG-SPACED-TWO-SESSIONS",
        canonical(contextA) === canonical(contextB)
          && contextA.failScore === 5 && contextA.wrong.length === 1
          && contextA.spaced.length >= 1
          && localStorage.getItem(learnerDraftKey) === null
          && offlineSyncQueue.list(learner.id).length === 0,
        `fresh-login B reads identical wrong-answer/spaced state `
          + `(wrong=${contextB.wrong.length}, spaced=${contextB.spaced.length}); `
          + `no learner draft/queue left in localStorage`);

      const reflectionId = `reflection_wp04_${runId}`;
      const reflection = (status: string, extra: any = {}) => ({
        record: { id: reflectionId, type: "reflection", learnerId: learner.id, status,
          payload: { topicId, assignmentId, lessonVersion: "v1",
            content: "Bài thu hoạch tổng hợp TEST WP04.",
            situationResponse: "Liên hệ tình huống TEST WP04.",
            commitment: "Cam kết hành động TEST WP04.", ...extra } },
      });
      const submittedReflection = await call("quality_record_upsert", reflection("submitted"), learner.token);
      await expectFail("LEARN05-SELF-REVIEW",
        call("quality_record_upsert", reflection("reviewed"), learner.token),
        /REFLECTION_SELF_REVIEW_FORBIDDEN/);
      const returnedReflection = await call("quality_record_upsert",
        { ...reflection("returned", { reviewComment: "Bổ sung liên hệ thực tiễn (TEST)." }),
          expectedVersion: submittedReflection.record.version });
      const afterReturn = await call("quality_records_list", {}, learner.token);
      check("LEARN05-RETURNED", (afterReturn.records || []).some((r: any) =>
        r.id === reflectionId && r.status === "returned"
        && String(r.payload?.reviewComment || r.payload?.reviewNote || "").includes("Bổ sung")),
      "learner sees returned reflection + comment");
      const resubmittedReflection = await call("quality_record_upsert",
        { ...reflection("submitted", {
            situationResponse: "Liên hệ tình huống đã bổ sung (TEST WP04).",
            commitment: "Cam kết hành động đã bổ sung (TEST WP04)." }),
          expectedVersion: returnedReflection.record.version }, learner.token);
      await call("quality_record_upsert",
        { ...reflection("reviewed", { reviewComment: "Đạt (TEST)." }),
          expectedVersion: resubmittedReflection.record.version });
      const completed = await call("progress.upsert", {
        topicId, status: "COMPLETED", progressPercent: 100,
      }, learner.token);
      check("LEARN04-COMPLETE", completed.ok === true, "completion confirmed with quiz pass + approved reflection");
      const progress = await call("assignment_progress",
        { assignmentId, topicId, progressPercent: 100 }, learner.token);
      check("UAT01-ASSIGNMENT-PROGRESS", progress.ok === true && progress.updated === 1
        && progress.completionEvidence?.complete === true,
      `assignment progress updated=${progress.updated} complete=${progress.completionEvidence?.complete}`);
      // Attendance + completion evidence must converge on the roster row.
      const adminSessionsAfterComplete = await allPages("centralized_sessions");
      const rosterAfterComplete = adminSessionsAfterComplete
        .find((s: any) => String(s.id) === sessionId)?.participants
        ?.find((p: any) => String(p.userId) === learner.id);
      check("UAT02-ATTENDANCE-COMPLETION-SYNC",
        rosterAfterComplete?.attendanceStatus === "present"
          && rosterAfterComplete?.completionStatus === "completed",
        "present roster row completed only after reflection + passed self-check evidence");
      const sessionCompleted = await call("centralized_transition",
        { id: sessionId, status: "completed" });
      check("UAT02-SESSION-COMPLETED", sessionCompleted.item?.status === "completed",
        "centralized session completed after attendance/interactive/practice evidence");

      // ---- Live library access: draft hidden, published readable.
      const libraryPayload = {
        title: `TEST WP04 Thư viện ${runId}`, topicId,
        source: "TEST WP04 fixture", versionLabel: "v1",
        scope: "Ban CHQS xã Yên Thế",
        content: "Học liệu tổng hợp chỉ dùng kiểm chứng TEST WP04.",
      };
      const libraryDraft = await call("quality_record_upsert", { record: {
        id: libraryId, type: "library", status: "draft", payload: libraryPayload,
      } });
      const learnerAtLibraryDraft = await call("quality_records_list", {}, learner.token);
      check("DISC-LIBRARY-DRAFT-HIDDEN",
        !(learnerAtLibraryDraft.records || []).some((r: any) => r.id === libraryId),
        "learner cannot see draft library material");
      const libraryApproved = await call("quality_record_upsert", { record: {
        id: libraryId, type: "library", status: "approved", payload: libraryPayload,
      }, expectedVersion: libraryDraft.record.version });
      const libraryPublished = await call("quality_record_upsert", { record: {
        id: libraryId, type: "library", status: "published", payload: libraryPayload,
      }, expectedVersion: libraryApproved.record.version });
      const learnerAtLibrary = await call("quality_records_list", {}, learner.token);
      const learnerLibrary = publishedLibrary(learnerAtLibrary.records || [])
        .find((r: any) => r.id === libraryId);
      check("DISC-LIBRARY-LIVE-ACCESS", libraryPublished.record?.status === "published"
        && Boolean(learnerLibrary)
        && String(learnerLibrary.payload?.content || "").includes("TEST WP04"),
      "learner reads published library material with source/version/scope/content");

      // ---- DISC-03 live policy lookup through the same service the UI
      // uses (preview-pinned TEST searchDocs over Công báo Chính phủ;
      // official documents only, no related news, no mock/Production).
      let policyDocs: any[] = [];
      let decreeDocs: any[] = [];
      let policyError = "";
      try {
        policyDocs = await newsService.getPolicyDocs({ q: "", type: "all", range: "all", limit: 20 });
        decreeDocs = await newsService.getPolicyDocs({ q: "", type: "NGHI_DINH", range: "all", limit: 10 });
      } catch (error: any) {
        policyError = clean(error?.message || error);
      }
      const policyLinks = policyDocs.map((doc: any) => String(doc.link || doc.pdf || ""))
        .filter(Boolean);
      const isOfficialCongbao = (doc: any) => doc.documentKind === "official"
        && doc.so && doc.coquan && doc.date && doc.sourceLabel
        && /^https:\/\/congbao\.chinhphu\.vn\//i.test(String(doc.link || ""));
      check("DISC-POLICY-LIVE-ACCESS", !policyError && policyDocs.length >= 1
        && policyDocs.every(isOfficialCongbao)
        && new Set(policyLinks).size === policyLinks.length
        && decreeDocs.length >= 1
        && decreeDocs.every((doc: any) => isOfficialCongbao(doc) && doc.loai === "Nghị định"),
      policyError
        ? `policy searchDocs failed live: ${policyError}`
        : `official congbao docs=${policyDocs.length}, nghi-dinh=${decreeDocs.length}, all so/coquan/date/congbao-link, deduped`);

      // ---- UAT-02 step 5: official exam with draft reload/resume.
      const examPayload = {
        id: `exam_wp04_${runId}`, operationId: `exam_create_wp04_${runId}`,
        title: `TEST-WP04-${runId}`, description: "WP-04 UAT synthetic",
        topicIds: [topicId], durationMinutes: 30, questionCount: 2, assessmentType: "official",
        allowReview: true, startDate: new Date(Date.now() - 3600e3).toISOString(),
        endDate: new Date(Date.now() + 86400e3).toISOString(),
        assignmentScope: "users", assignedUserIds: [learner.id],
        assignedVillageIds: [], assignedMilitiaCategories: [],
      };
      fixture.examId = examPayload.id;
      await call("assessment_exam_upsert", examPayload);
      await call("assessment_exam_approve", { id: examPayload.id });
      await call("assessment_exam_publish", { id: examPayload.id });
      const started = await call("assessment_exam_start", { examId: examPayload.id }, learner.token);
      const attemptId = String(started.attempt?.id || started.attemptId || started.item?.AttemptID || "");
      const examStartedAt = String(started.attempt?.startedAt || "");
      check("EXAM03-START", attemptId && examStartedAt
        && (started.questions || []).length === 2
        && (started.questions || []).every((q: any) =>
          !(q.correctAnswers || []).length && !q.explanation),
      `official attempt=${attemptId || "missing"}, snapshot questions redacted`);
      fixture.officialAttemptId = attemptId;
      const wrongAnswers = { [questions[0].id]: [1], [questions[1].id]: [1] };
      // Local draft (real parser, synthetic-namespaced key, removed after):
      // this is the device-side half of reload recovery; the server draft
      // below is the cross-session half.
      const draftKey = examDraftKey(learner.id, examPayload.id);
      localDraftKeys.push(draftKey);
      localStorage.setItem(draftKey, JSON.stringify({
        userId: learner.id, examKey: examPayload.id, attemptId,
        answers: wrongAnswers, currentQIdx: 1, savedAt: new Date().toISOString(),
      }));
      const parsedDraft = parseExamDraft(localStorage.getItem(draftKey), learner.id, examPayload.id);
      const foreignDraft = parseExamDraft(localStorage.getItem(draftKey), outsider.id, examPayload.id);
      localStorage.removeItem(draftKey);
      check("EXAM03-LOCAL-DRAFT-PARSER", parsedDraft?.attemptId === attemptId
        && canonical(parsedDraft?.answers) === canonical(wrongAnswers)
        && foreignDraft === null && localStorage.getItem(draftKey) === null,
      "local exam draft parses for owner only and was removed after the check");
      const draftSaved = await call("assessment_exam_save_draft",
        { attemptId, answers: wrongAnswers }, learner.token);
      check("EXAM03-DRAFT-SAVED",
        canonical(draftSaved.attempt?.answers) === canonical(wrongAnswers)
          && String(draftSaved.attempt?.startedAt) === examStartedAt,
        "server draft saved with answers, startedAt unchanged");
      await expectFail("EXAM03-DRAFT-STALE-CONFLICT",
        call("assessment_exam_save_draft", {
          attemptId,
          answers: { [questions[0].id]: [0], [questions[1].id]: [0] },
          draftSavedAt: new Date(Date.parse(examStartedAt) - 1000).toISOString(),
        }, learner.token), /DRAFT_VERSION_CONFLICT/);
      // Reload equivalent: fresh login (context B) resumes the same attempt.
      const resumed = await call("assessment_exam_start",
        { examId: examPayload.id }, contextBToken);
      const resumedDetail = await call("assessment_exam_detail",
        { id: examPayload.id }, contextBToken);
      const remaining = remainingExamSeconds(examStartedAt, 30 * 60);
      check("EXAM03-DRAFT-RESUME-FRESH-LOGIN", resumed.resumed === true
        && String(resumed.attempt?.id) === attemptId
        && String(resumed.attempt?.startedAt) === examStartedAt
        && canonical(resumed.attempt?.answers) === canonical(wrongAnswers)
        && String(resumedDetail.item?.attemptId) === attemptId
        && remaining > 0 && remaining <= 30 * 60,
      `fresh login resumed same attempt/draft; remaining=${remaining}s from original startedAt (timer not reset)`);
      const submitted = await call("assessment_submit",
        { examId: examPayload.id, attemptId, answers: wrongAnswers }, contextBToken);
      const originalScore = Number(submitted.result?.Score ?? submitted.result?.score ?? submitted.score);
      check("EXAM04-FAIL", originalScore === 0, `official score=${originalScore}`);
      const originalResultId = String(submitted.resultId || submitted.item?.ResultID || attemptId);
      fixture.originalResultId = originalResultId;
      const submitRetry = await call("assessment_submit",
        { examId: examPayload.id, attemptId, answers: wrongAnswers }, learner.token);
      check("EXAM04-SUBMIT-RETRY-IDEMPOTENT", submitRetry.idempotent === true
        && Number(submitRetry.score) === 0
        && String(submitRetry.resultId) === originalResultId,
      "online submit retry returns the same recorded result, no duplicate");
      await expectFail("EXAM04-SUBMIT-CONFLICT-PRESERVES-ORIGINAL",
        call("assessment_submit", {
          examId: examPayload.id, attemptId,
          answers: { [questions[0].id]: [0], [questions[1].id]: [0] },
        }, learner.token), /ALREADY_SUBMITTED/);
      await expectFail("UAT04-OUTSIDER-RESULT",
        call("assessment_review", { attemptId: originalResultId }, outsider.token), /FORBIDDEN|NOT_FOUND|phạm vi|quyền/i);
      const officialReview = await call("assessment_review",
        { attemptId: originalResultId }, learner.token);
      check("EXAM06-OFFICIAL-WRONG-REVIEW",
        (officialReview.wrongAnswers || []).length === 2
          && (officialReview.weakTopics || []).some((row: any) => row.topicId === topicId),
        `official review wrong=${(officialReview.wrongAnswers || []).length}, weak topic linked`);

      // ---- UAT-02 step 6: remediation, then retest preserving original.
      const remedial = await call("remedial_assign", { attemptId: originalResultId, topicId });
      const remediationId = String(remedial.assignment?.id || "");
      fixture.remediationId = remediationId;
      check("REV06-REMEDIATION", remediationId
        && String(remedial.assignment?.sourceAttemptId) === originalResultId,
      `remediation=${remediationId || "missing"} linked to original result`);
      const comparisonBefore = await call("remediation_comparison",
        { assignmentId: remediationId }, learner.token);
      check("REV06-COMPARISON-BEFORE-RETEST",
        Number(comparisonBefore.comparison?.before?.score) === 0
          && comparisonBefore.comparison?.after === null
          && comparisonBefore.comparison?.delta === null,
        "comparison before retest: original 0, no retest yet, no fabricated delta");
      const remedialAttempt = await call("quizAttempt.save", {
        attemptId: `attempt_wp04_remedial_${runId}`, quizType: "remediation", topicId,
        assignmentId: remediationId, questionIds: questions.map((q) => q.id),
        startedAt: new Date().toISOString(), submittedAt: new Date().toISOString(),
        answers: { [questions[0].id]: [0], [questions[1].id]: [0] },
      }, learner.token);
      check("REV06-PRACTICE", Number(remedialAttempt.item?.Score ?? remedialAttempt.item?.score) === 10,
        "remediation practice graded, official unchanged");
      // WP-01 completion evidence is assignment-scoped and must post-date
      // this remediation assignment: the earlier topic reflection cannot
      // complete it. Submit a remediation-linked reflection and have the
      // manager approve it before confirming progress (same closed loop as
      // Phase04 remediation), otherwise backend correctly keeps it open.
      const remediationReflectionId = `reflection_wp04_remediation_${runId}`;
      const remediationReflection = (status: string, extra: any = {}) => ({
        record: { id: remediationReflectionId, type: "reflection",
          learnerId: learner.id, status,
          payload: { topicId, assignmentId: remediationId, lessonVersion: "v1",
            content: "Bài thu hoạch củng cố TEST WP04.",
            situationResponse: "Liên hệ nội dung cần củng cố TEST WP04.",
            commitment: "Cam kết khắc phục nội dung chưa đạt TEST WP04.",
            ...extra } },
      });
      const submittedRemediationReflection = await call("quality_record_upsert",
        remediationReflection("submitted"), learner.token);
      const approvedRemediationReflection = await call("quality_record_upsert",
        { ...remediationReflection("reviewed",
            { reviewComment: "Đạt củng cố (TEST)." }),
          expectedVersion: submittedRemediationReflection.record.version });
      check("REV06-REFLECTION-APPROVED",
        approvedRemediationReflection.record?.status === "reviewed"
          && String(approvedRemediationReflection.record?.payload?.assignmentId)
            === remediationId,
        "remediation-linked reflection approved after assignment creation");
      const remediationProgress = await call("assignment_progress",
        { assignmentId: remediationId, topicId, progressPercent: 100 }, learner.token);
      const mineAfterRemediation = await call("my_assignments", {}, learner.token);
      const remediationRow = (mineAfterRemediation.items || [])
        .find((a: any) => String(a.id) === remediationId);
      check("REV06-REMEDIATION-COMPLETED", remediationProgress.ok === true
        && remediationProgress.updated === 1
        && remediationProgress.completionEvidence?.complete === true
        && remediationRow?.participantStatus === "completed",
      `remediation completed before retest: updated=${remediationProgress.updated} `
        + `status=${remediationRow?.participantStatus || "missing"} `
        + `evidence=${JSON.stringify(remediationProgress.completionEvidence || {})}`);
      const retestStarted = await call("assessment_exam_start",
        { examId: examPayload.id, remediationAssignmentId: remediationId }, learner.token);
      const retestAttemptId = String(retestStarted.attempt?.id || "");
      fixture.retestAttemptId = retestAttemptId;
      check("UAT02-RETEST-START", retestAttemptId && retestAttemptId !== attemptId
        && String(retestStarted.attempt?.remediationAssignmentId) === remediationId
        && String(retestStarted.attempt?.baselineAttemptId) === originalResultId,
      `retest attempt=${retestAttemptId || "missing"} linked to remediation + original baseline`);
      const correctAnswers = { [questions[0].id]: [0], [questions[1].id]: [0] };
      await call("assessment_exam_save_draft",
        { attemptId: retestAttemptId, answers: correctAnswers }, learner.token);
      const retestResumed = await call("assessment_exam_start",
        { examId: examPayload.id, remediationAssignmentId: remediationId }, contextBToken);
      check("UAT02-RETEST-DRAFT-RESUME", retestResumed.resumed === true
        && String(retestResumed.attempt?.id) === retestAttemptId
        && canonical(retestResumed.attempt?.answers) === canonical(correctAnswers),
      "fresh login resumes the retest draft, not a new attempt");
      const retestSubmitted = await call("assessment_submit", {
        examId: examPayload.id, attemptId: retestAttemptId,
        remediationAssignmentId: remediationId, answers: correctAnswers,
      }, contextBToken);
      const retestScore = Number(retestSubmitted.score
        ?? retestSubmitted.result?.Score ?? retestSubmitted.result?.score);
      const retestResultId = String(retestSubmitted.resultId || retestSubmitted.item?.ResultID || "");
      fixture.retestResultId = retestResultId;
      check("UAT02-RETEST-GRADED", retestScore === 10 && retestResultId
        && retestResultId !== originalResultId,
      `retest score=${retestScore}, distinct result=${retestResultId || "missing"}`);
      const retestRetry = await call("assessment_submit", {
        examId: examPayload.id, attemptId: retestAttemptId,
        remediationAssignmentId: remediationId, answers: correctAnswers,
      }, learner.token);
      check("UAT02-RETEST-RETRY-IDEMPOTENT", retestRetry.idempotent === true
        && String(retestRetry.resultId) === retestResultId,
      "retest submit retry is idempotent");
      const comparisonAfter = await call("remediation_comparison",
        { assignmentId: remediationId }, learner.token);
      check("UAT02-RETEST-COMPARISON", Number(comparisonAfter.comparison?.before?.score) === 0
        && Number(comparisonAfter.comparison?.after?.score) === 10
        && Number(comparisonAfter.comparison?.delta) === 10
        && comparisonAfter.comparison?.historyPreserved === true,
      "comparison 0 -> 10 (+10), history preserved");
      const officialResultsLearner = await allPages("assessment_results",
        { assessmentType: "official", examId: examPayload.id }, learner.token);
      const originalRow = officialResultsLearner
        .find((r: any) => String(r.ResultID || r.resultId) === originalResultId);
      const retestRow = officialResultsLearner
        .find((r: any) => String(r.ResultID || r.resultId) === retestResultId);
      check("UAT02-ORIGINAL-PRESERVED", officialResultsLearner.length === 2
        && Number(originalRow?.score) === 0 && !originalRow?.remediationAssignmentId
        && Number(retestRow?.score) === 10
        && String(retestRow?.remediationAssignmentId) === remediationId
        && String(retestRow?.baselineAttemptId) === originalResultId,
      "exactly two official results: original 0 preserved beside linked retest 10");

      // AI verified context: fabricated correct answer stripped; no active exam now.
      const aiCtx = await call("ai_verified_context", { context: {
        wrongAnswers: [{ questionText: "Câu bịa WP04", chosenText: "A", correctText: "Đáp án bịa" }],
      } }, learner.token);
      check("AI03-VERIFIED-CONTEXT", aiCtx.activeOfficialExam === false
        && !(aiCtx.wrongAnswers || []).some((w: any) => w.correctText === "Đáp án bịa"),
      "unverified AI correct-answer stripped by backend");

      // ---- Learner vs Admin profile consistency.
      // Independently fetched learner-scoped vs admin-scoped rows, mapped
      // with the real persistence mappers, summarized by the same
      // buildLearnerProfile the UI uses. Topic/exam/question metadata is
      // the shared synthetic fixture (titles only, no scores).
      const profileTopics = [{ id: topicId, title: `TEST WP04 ${runId}`, required: true }];
      const profileExams = [{ id: examPayload.id, title: examPayload.title,
        assessmentType: "official", allowReview: true, topicIds: [topicId] }];
      const summarizeProfile = (profile: any) => ({
        tasks: profile.tasks.map((t: any) => ({ id: t.id, status: t.status,
          progressPercent: t.progressPercent, required: t.required,
          remediation: t.remediation }))
          .sort((a: any, b: any) => a.id.localeCompare(b.id)),
        progress: { requiredCompleted: profile.progress.requiredCompleted,
          requiredTotal: profile.progress.requiredTotal,
          requiredPercent: profile.progress.requiredPercent,
          completedTopics: profile.progress.completedTopics },
        practice: profile.practiceHistory.map((e: any) => ({ id: e.id, score: e.score,
          correct: e.correct, wrong: e.wrong, total: e.total,
          wrongAnswers: e.wrongAnswers.length }))
          .sort((a: any, b: any) => a.id.localeCompare(b.id)),
        official: profile.officialResults.map((e: any) => ({ id: e.id, score: e.score,
          passed: e.passed, classification: e.classification, isRetest: e.isRetest }))
          .sort((a: any, b: any) => a.id.localeCompare(b.id)),
        summary: { practiceCount: profile.summary.practiceCount,
          practiceAverage: profile.summary.practiceAverage,
          officialCount: profile.summary.officialCount,
          officialPassed: profile.summary.officialPassed,
          officialAverage: profile.summary.officialAverage,
          officialPassRate: profile.summary.officialPassRate,
          officialClassification: profile.summary.officialClassification },
        attendance: profile.attendance,
        reflections: profile.reflections.map((r: any) => ({ status: r.status })),
        remediation: profile.remediation.map((r: any) => ({ id: r.id, status: r.status }))
          .sort((a: any, b: any) => a.id.localeCompare(b.id)),
        retests: profile.retests.map((r: any) => ({ id: r.id, score: r.score,
          baselineScore: r.baselineScore, delta: r.delta, comparable: r.comparable })),
      });
      const learnerProfileInput = async () => {
        const [assignments, progressRows, quizRows, reviewRows, quality, sessions] =
          await Promise.all([
            call("my_assignments", {}, learner.token),
            call("progress.get", {}, learner.token),
            call("quizAttempt.listMine", {}, learner.token),
            call("review.listMine", {}, learner.token),
            call("quality_records_list", {}, learner.token),
            allPages("centralized_sessions", {}, learner.token),
          ]);
        return {
          userId: learner.id, topics: profileTopics, exams: profileExams,
          questions, assignments: assignments.items || [],
          progress: (progressRows.items || []).map(mapRemoteProgress),
          quizAttempts: (quizRows.items || []).map(mapRemoteQuizAttempt),
          reviews: (reviewRows.items || []).map(mapRemoteReview),
          examAttempts: officialResultsLearner,
          qualityRecords: quality.records || [],
          sessions: sessions.filter((s: any) => String(s.id) === sessionId),
        };
      };
      const adminProfileInput = async () => {
        const [assignmentRows, learning, quality, sessions, officialAdmin] =
          await Promise.all([
            allPages("admin_assignment_report"),
            call("persistence.adminLearningData"),
            call("quality_records_list"),
            allPages("centralized_sessions"),
            allPages("assessment_results",
              { assessmentType: "official", examId: examPayload.id }),
          ]);
        const own = (row: any) => String(row?.UserID || row?.userId || "") === learner.id;
        return {
          userId: learner.id, topics: profileTopics, exams: profileExams,
          questions,
          assignments: assignmentRows
            .filter((a: any) => String(a.assignedToUserId) === learner.id),
          progress: (learning.progress || []).filter(own).map(mapRemoteProgress),
          quizAttempts: (learning.quizAttempts || []).filter(own).map(mapRemoteQuizAttempt),
          reviews: (learning.reviews || []).filter(own).map(mapRemoteReview),
          examAttempts: officialAdmin.filter(own),
          qualityRecords: (quality.records || [])
            .filter((r: any) => String(r.learnerId) === learner.id),
          sessions: sessions.filter((s: any) => String(s.id) === sessionId),
        };
      };
      const learnerProfile = buildLearnerProfile(await learnerProfileInput());
      const adminProfile = buildLearnerProfile(await adminProfileInput());
      const learnerSummary = summarizeProfile(learnerProfile);
      const adminSummary = summarizeProfile(adminProfile);
      check("PROFILE-LEARNER-EXPECTED",
        learnerSummary.summary.practiceCount === 3
          && learnerSummary.summary.practiceAverage === 8.3
          && learnerSummary.summary.officialCount === 2
          && learnerSummary.summary.officialAverage === 5
          && learnerSummary.summary.officialPassed === 1
          && learnerSummary.attendance.present === 1
          && learnerSummary.attendance.total === 1
          && learnerSummary.retests.length === 1
          && learnerSummary.retests[0].delta === 10,
        `learner profile practice=${learnerSummary.summary.practiceCount} avg=${learnerSummary.summary.practiceAverage}, `
          + `official=${learnerSummary.summary.officialCount} avg=${learnerSummary.summary.officialAverage}, `
          + `attendance=${learnerSummary.attendance.present}/${learnerSummary.attendance.total}, retest delta=${learnerSummary.retests[0]?.delta}`);
      check("PROFILE-LEARNER-ADMIN-CONSISTENT",
        canonical(learnerSummary) === canonical(adminSummary),
        canonical(learnerSummary) === canonical(adminSummary)
          ? "learner-scoped and admin-scoped rows produce identical profile summary"
          : `profile mismatch learner=${canonical(learnerSummary).slice(0, 400)} admin=${canonical(adminSummary).slice(0, 400)}`);

      // ---- Cleanup: retire/archive/close published synthetic fixtures
      // and suspend synthetic learners. History rows stay (see limitations).
      const examArchived = await call("assessment_exam_archive", { id: examPayload.id });
      const learnerExamsAfterArchive = await call("assessment_exams", {}, learner.token);
      check("CLEANUP-EXAM-ARCHIVED",
        String(examArchived.item?.lifecycleStatus || examArchived.item?.status) === "archived"
          && !(learnerExamsAfterArchive.items || [])
            .some((e: any) => String(e.id) === examPayload.id),
        "synthetic exam archived and no longer learner-visible");
      for (const q of questions) {
        const retired = await call("assessment_question_transition",
          { id: q.id, status: "retired" });
        check(`CLEANUP-QUESTION-${q.id.slice(-1)}-RETIRED`,
          retired.item?.bankStatus === "retired", "synthetic question retired");
      }
      const lessonRetired = await call("quality_record_upsert", { record: {
        id: lessonId, type: "lesson", status: "retired", payload: lessonPayload,
      }, expectedVersion: publishedLesson.record.version });
      const libraryRetired = await call("quality_record_upsert", { record: {
        id: libraryId, type: "library", status: "retired", payload: libraryPayload,
      }, expectedVersion: libraryPublished.record.version });
      const planActive = await call("quality_record_upsert", { record: {
        id: planId, type: "plan", status: "active",
        payload: planCreated.record.payload,
      }, expectedVersion: planCreated.record.version });
      const planClosed = await call("quality_record_upsert", { record: {
        id: planId, type: "plan", status: "closed",
        payload: planCreated.record.payload,
      }, expectedVersion: planActive.record.version });
      check("CLEANUP-CONTENT-RETIRED", lessonRetired.record?.status === "retired"
        && libraryRetired.record?.status === "retired"
        && planClosed.record?.status === "closed",
      "synthetic lesson/library retired, plan closed");
      for (const synthetic of [learner, outsider]) {
        const suspended = await call("admin_set_status",
          { id: synthetic.id, status: "suspended" });
        check(`CLEANUP-SYNTHETIC-${synthetic.username === learner.username ? "A" : "B"}-SUSPENDED`,
          String(suspended.user?.status) === "suspended",
          "synthetic learner suspended (sessions revoked by backend)");
      }
      await expectFail("CLEANUP-SUSPENDED-LOGIN-BLOCKED",
        call("login", { username: learner.username, account: learner.username,
          password: learner.password }, null),
        /khóa|từ chối|không đúng/i);

      const registersAfter = await registerSnapshot();
      check("UAT04-LOCK-PRESERVED",
        canonical(registersAfter.hcktLocked) === canonical(registersBefore.hcktLocked),
        `locked Phòng HC-KT 2026-12 unchanged (${registersAfter.hcktLocked.length} register)`);
      check("UAT04-YENTHE-OPEN-PRESERVED",
        canonical(registersAfter.yenThe) === canonical(registersBefore.yenThe)
          && registersAfter.yenThe.every((r: any) => r.status !== "locked"),
        `Yên Thế 2026-12 registers unchanged and still open (${registersAfter.yenThe.length})`);

      const result = {
        result: "WP04 BROWSER VERIFIER PASS", generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        runId, checks, fixture,
        flow: ["centralized session", "interactive answer", "attendance",
          "practice wrong answers", "offline-queue review pack", "spaced schedule",
          "official exam draft/resume", "remediation", "retest preserving original",
          "learner/admin profile consistency", "library/policy live access", "cleanup"],
        profileSummary: learnerSummary,
        limitations,
      };
      sessionStorage.setItem("wp04-browser-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`DONE ${checks.filter((c) => c.status === "PASS").length}/${checks.length} PASS`);
    } catch (error: any) {
      const result = {
        result: "WP04 BROWSER VERIFIER FAIL", generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        checks, fixture, limitations, error: clean(error?.message || error),
      };
      sessionStorage.setItem("wp04-browser-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`FAIL: ${result.error}`);
    } finally {
      // Local cleanup only, synthetic-namespaced: never touch the signed-in
      // Admin's storage or another account's queue items.
      try {
        for (const key of localDraftKeys) localStorage.removeItem(key);
        if (queueUserId) {
          const raw = localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
          if (raw) {
            const items = JSON.parse(raw);
            if (Array.isArray(items)) {
              const kept = items.filter((item: any) => String(item?.userId) !== queueUserId);
              if (kept.length !== items.length) {
                localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(kept));
              }
            }
          }
        }
      } catch { /* best-effort local cleanup; server evidence already recorded */ }
      setRunning(false);
    }
  };

  if (!allowed) return <main style={{ padding: 24 }}>Kiểm chứng WP-04 chỉ chạy trên Deploy Preview TEST.</main>;
  return (
    <main style={{ padding: 24, fontFamily: "system-ui", maxWidth: 960, margin: "0 auto" }}>
      <h1>Kiểm chứng WP-04 (TEST)</h1>
      <p>Chạy một vòng đời người học tổng hợp trên backend TEST đã ghim: buổi học tập trung →
        tương tác → điểm danh → luyện sai → ôn ngắt quãng → kiểm tra chính thức (nháp/tiếp tục) →
        khắc phục → kiểm tra lại giữ nguyên kết quả gốc, kèm đồng bộ hai phiên đăng nhập,
        đối chiếu hồ sơ người học/quản trị và truy cập thư viện/chính sách.
        Không ghi Production, không khóa/mở khóa kỳ nào, không đặt lại mật khẩu người dùng hiện hữu,
        mật khẩu/token tổng hợp chỉ ở bộ nhớ trình duyệt và không xuất vào bằng chứng.</p>
      <button type="button" onClick={run} disabled={running}>
        {running ? "Đang chạy…" : "Chạy kiểm chứng WP-04"}
      </button>
      {evidence && (
        <button type="button" style={{ marginLeft: 8 }} onClick={() => {
          const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url; link.download = "wp04-browser-evidence.json"; link.click();
          URL.revokeObjectURL(url);
        }}>Tải JSON</button>
      )}
      <pre style={{ whiteSpace: "pre-wrap", marginTop: 16 }}>{log.join("\n")}</pre>
      {evidence && (
        <>
          <h2>Bằng chứng (JSON đã loại bí mật)</h2>
          <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(evidence, null, 2)}</pre>
        </>
      )}
    </main>
  );
}
