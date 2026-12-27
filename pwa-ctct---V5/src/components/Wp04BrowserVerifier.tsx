import React, { useMemo, useRef, useState } from "react";
import { legacyTestPreviewAction } from "../services/apiClient";

type Check = { id: string; status: "PASS" | "FAIL"; detail: string };

const randomHex = (bytes = 8) => [...crypto.getRandomValues(new Uint8Array(bytes))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");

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
    try {
      check("ENV-TEST-ONLY", allowed, "exact Deploy Preview host + wp04_verify=1");
      check("ENV-ADMIN", currentUser?.role === "admin",
        `saved Admin session role=${currentUser?.role || "unknown"}`);
      const health = await call("system.health", {}, null);
      check("ENV-HEALTH", health.ok === true
        && (health.actions || []).includes("assessment_check_answer")
        && (health.actions || []).includes("ai_verified_context"),
      `TEST backend actions=${(health.actions || []).length} incl. WP-04 actions; build=${health.build || "unknown"}`);
      const persistenceHealth = await call("persistence.health", {}, null);
      check("ENV-PERSISTENCE-HEALTH", persistenceHealth.ok === true
        && (persistenceHealth.actions || []).includes("quizAttempt.save")
        && (persistenceHealth.actions || []).includes("progress.upsert"),
      `persistence actions=${(persistenceHealth.actions || []).length}`);
      const lockedSnapshot = async () => {
        const all = await call("quality_records_list");
        return (all.records || []).filter((r: any) => r.type === "register"
          && r.status === "locked" && String(r.payload?.period) === "2026-12"
          && String(r.unit || r.payload?.unit || "") === "Phòng HC-KT")
          .map((r: any) => ({ id: r.id, unit: r.unit || r.payload?.unit,
            version: r.version, payload: r.payload }))
          .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
      };
      const lockedBefore = await lockedSnapshot();
      check("UAT04-LOCK-BASELINE", lockedBefore.length >= 1,
        `locked Phòng HC-KT 2026-12 registers=${lockedBefore.length}`);
      const runId = `${Date.now().toString(36)}${randomHex(3)}`;
      const topicId = `topic_wp04_${runId}`;
      const lessonId = `lesson_wp04_${runId}`;
      const planId = `plan_wp04_${runId}`;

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
        return { id: String(row.id), username, token: session.token as string };
      };
      const learner = await makeLearner("a");
      const outsider = await makeLearner("b");

      // Published lesson + 2 published review questions (synthetic TEST content).
      await call("quality_record_upsert", { record: {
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
      await call("quality_record_upsert", { record: {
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

      const mine = mineFirst;
      check("HOME02-ASSIGNMENT-CONTEXT", (mine.items || mine.assignments || [])
        .some((a: any) => String(a.id) === assignmentId && a.topicId === topicId),
      "learner sees exact assignment/topic context");
      const outsiderMine = await call("my_assignments", {}, outsider.token);
      check("UAT04-OUTSIDER", !(outsiderMine.items || outsiderMine.assignments || [])
        .some((a: any) => String(a.id) === assignmentId), "outsider does not see assignment");

      // Self-check fail (5/10) cannot complete; pass (10/10) + reflection flow.
      const attempt = (id: string, answers: Record<string, number[]>) => call("quizAttempt.save", {
        attemptId: id, quizType: "learningQuiz", topicId, assignmentId,
        questionIds: questions.map((q) => q.id), startedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(), answers, lessonVersion: "v1",
      }, learner.token);
      const failId = `attempt_wp04_fail_${runId}`;
      const failed = await attempt(failId, { [questions[0].id]: [0], [questions[1].id]: [1] });
      check("LEARN03-FAIL-GRADED", Number(failed.item?.Score ?? failed.item?.score) === 5,
        `backend score=${failed.item?.Score ?? failed.item?.score}`);
      const retry = await attempt(failId, { [questions[0].id]: [0], [questions[1].id]: [1] });
      check("LEARN03-RETRY-IDEMPOTENT", retry.idempotent === true || retry.created === false,
        "same attempt retry deduped");
      await expectFail("LEARN03-CONFLICT",
        attempt(failId, { [questions[0].id]: [1], [questions[1].id]: [1] }), /ATTEMPT_PAYLOAD_CONFLICT/);
      await expectFail("LEARN04-NO-COMPLETE-FAIL", call("progress.upsert", {
        topicId, status: "COMPLETED", progressPercent: 100,
      }, learner.token), /COMPLETION_EVIDENCE_MISSING/);
      const checked = await call("assessment_check_answer",
        { questionId: questions[1].id, selectedAnswers: [1] }, learner.token);
      check("REV04-CHECK-ANSWER", checked.correct === false
        && JSON.stringify(checked.correctAnswers) === "[0]" && checked.explanation,
      "backend check-answer returns confirmed answer + explanation");
      const passId = `attempt_wp04_pass_${runId}`;
      const passed = await attempt(passId, { [questions[0].id]: [0], [questions[1].id]: [0] });
      check("LEARN03-PASS-GRADED", Number(passed.item?.Score ?? passed.item?.score) === 10,
        `backend score=${passed.item?.Score ?? passed.item?.score}`);
      await expectFail("LEARN04-NO-COMPLETE-NO-REFLECTION", call("progress.upsert", {
        topicId, status: "COMPLETED", progressPercent: 100,
      }, learner.token), /COMPLETION_EVIDENCE_MISSING/);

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

      // Wrong-question spaced schedule from failed attempt; not due yet -> NOT_DUE.
      const records = await call("quality_records_list", {}, learner.token);
      const spaced = (records.records || []).find((r: any) => r.type === "spaced_review"
        && r.payload?.questionId === questions[1].id);
      check("REV03-SPACED-SCHEDULED", spaced && spaced.payload?.stage === 0
        && Date.parse(spaced.payload?.dueAt) > Date.now(), `spaced dueAt=${spaced?.payload?.dueAt || "missing"}`);
      if (spaced) await expectFail("REV03-NOT-DUE", call("spaced_review_answer",
        { id: spaced.id, choice: 0, operationId: `spaced_wp04_${runId}` }, learner.token), /NOT_DUE/);

      // Official exam: fail -> remediation -> retest, original preserved.
      const examPayload = {
        id: `exam_wp04_${runId}`, operationId: `exam_create_wp04_${runId}`,
        title: `TEST-WP04-${runId}`, description: "WP-04 UAT synthetic",
        topicIds: [topicId], durationMinutes: 30, questionCount: 2, assessmentType: "official",
        allowReview: true, startDate: new Date(Date.now() - 3600e3).toISOString(),
        endDate: new Date(Date.now() + 86400e3).toISOString(),
        assignmentScope: "users", assignedUserIds: [learner.id],
        assignedVillageIds: [], assignedMilitiaCategories: [],
      };
      await call("assessment_exam_upsert", examPayload);
      await call("assessment_exam_approve", { id: examPayload.id });
      await call("assessment_exam_publish", { id: examPayload.id });
      const started = await call("assessment_exam_start", { examId: examPayload.id }, learner.token);
      const attemptId = String(started.attemptId || started.attempt?.id || started.item?.AttemptID || "");
      check("EXAM03-START", attemptId, `official attempt=${attemptId || "missing"}`);
      const wrongAnswers = { [questions[0].id]: [1], [questions[1].id]: [1] };
      await call("assessment_exam_save_draft", { attemptId, answers: wrongAnswers }, learner.token);
      const submitted = await call("assessment_submit",
        { examId: examPayload.id, attemptId, answers: wrongAnswers }, learner.token);
      const originalScore = Number(submitted.result?.Score ?? submitted.result?.score ?? submitted.score);
      check("EXAM04-FAIL", originalScore === 0, `official score=${originalScore}`);
      const originalResultId = String(submitted.resultId || submitted.item?.ResultID || attemptId);
      await expectFail("UAT04-OUTSIDER-RESULT",
        call("assessment_review", { attemptId: originalResultId }, outsider.token), /FORBIDDEN|NOT_FOUND|phạm vi|quyền/i);
      const remedial = await call("remedial_assign", { attemptId: originalResultId, topicId });
      const remediationId = String(remedial.assignment?.id || "");
      check("REV06-REMEDIATION", remediationId, `remediation=${remediationId || "missing"}`);
      const remedialAttempt = await call("quizAttempt.save", {
        attemptId: `attempt_wp04_remedial_${runId}`, quizType: "remediation", topicId,
        assignmentId: remediationId, questionIds: questions.map((q) => q.id),
        startedAt: new Date().toISOString(), submittedAt: new Date().toISOString(),
        answers: { [questions[0].id]: [0], [questions[1].id]: [0] },
      }, learner.token);
      check("REV06-PRACTICE", Number(remedialAttempt.item?.Score ?? remedialAttempt.item?.score) === 10,
        "remediation practice graded, official unchanged");
      await call("assignment_progress",
        { assignmentId: remediationId, topicId, progressPercent: 100 }, learner.token);

      // AI verified context: fabricated correct answer stripped; no active exam now.
      const aiCtx = await call("ai_verified_context", { context: {
        wrongAnswers: [{ questionText: "Câu bịa WP04", chosenText: "A", correctText: "Đáp án bịa" }],
      } }, learner.token);
      check("AI03-VERIFIED-CONTEXT", aiCtx.activeOfficialExam === false
        && !(aiCtx.wrongAnswers || []).some((w: any) => w.correctText === "Đáp án bịa"),
      "unverified AI correct-answer stripped by backend");

      const lockedAfter = await lockedSnapshot();
      check("UAT04-LOCK-PRESERVED",
        JSON.stringify(lockedAfter) === JSON.stringify(lockedBefore),
        `locked Phòng HC-KT 2026-12 unchanged (${lockedAfter.length} register)`);

      const result = {
        result: "WP04 BROWSER VERIFIER PASS", generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        runId, checks, fixture: { topicId, assignmentId, remediationId, examId: examPayload.id },
      };
      sessionStorage.setItem("wp04-browser-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`DONE ${checks.filter((c) => c.status === "PASS").length}/${checks.length} PASS`);
    } catch (error: any) {
      const result = {
        result: "WP04 BROWSER VERIFIER FAIL", generatedAt: new Date().toISOString(),
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        checks, error: clean(error?.message || error),
      };
      sessionStorage.setItem("wp04-browser-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`FAIL: ${result.error}`);
    } finally { setRunning(false); }
  };

  if (!allowed) return <main style={{ padding: 24 }}>Kiểm chứng WP-04 chỉ chạy trên Deploy Preview TEST.</main>;
  return (
    <main style={{ padding: 24, fontFamily: "system-ui", maxWidth: 960, margin: "0 auto" }}>
      <h1>Kiểm chứng WP-04 (TEST)</h1>
      <p>Chạy vòng đời người học tổng hợp trên backend TEST đã ghim. Không ghi Production,
        không khóa thêm kỳ/đơn vị, mật khẩu tổng hợp chỉ ở bộ nhớ trình duyệt.</p>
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
