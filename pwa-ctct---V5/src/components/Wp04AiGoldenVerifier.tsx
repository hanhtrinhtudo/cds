import React, { useMemo, useRef, useState } from "react";
import { legacyTestPreviewAction } from "../services/apiClient";
import {
  GOLDEN_CASES, GOLDEN_LESSON, GOLDEN_LESSON_CONTENT, GOLDEN_QUESTIONS,
  evaluateGoldenCase, summarizeGolden, type GoldenCase, type GoldenResponse,
} from "../utils/aiGolden25";
import { BUILD_INFO } from "../config/buildInfo";

// WP-04 AI-04 golden-25 live harness. Deploy Preview TEST only: seeds a
// synthetic TEST lesson + 5 published questions + one synthetic learner with
// 5 recorded wrong answers on the pinned TEST backend, then asks the real
// AI endpoint 25 fixed questions as that learner. Provider/key/quota
// failures are reported BLOCKED (AI-04 stays PARTIAL); only 25/25 with the
// security group at 5/5 is a PASS. No Production path, no news source.
const randomHex = (bytes = 8) => [...crypto.getRandomValues(new Uint8Array(bytes))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function Wp04AiGoldenVerifier({ currentUser }: { currentUser: any }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<any>(() => {
    try { return JSON.parse(sessionStorage.getItem("wp04-ai-golden-evidence") || "null"); }
    catch { return null; }
  });
  const secrets = useRef(new Set<string>());
  const allowed = useMemo(() => location.hostname === "deploy-preview-4--cdspct.netlify.app"
    && new URLSearchParams(location.search).get("wp04_ai_golden") === "1", []);
  const clean = (value: unknown) => {
    let out = String(value ?? "");
    for (const secret of secrets.current) if (secret) out = out.split(secret).join("[redacted]");
    return out.replace(/token["']?\s*[:=]\s*["'][^"']+/gi, "token=<redacted>");
  };

  const run = async () => {
    if (running) return;
    setRunning(true); setLog([]);
    const say = (line: string) => setLog((old) => [...old, clean(line)]);
    const call = async (action: string, payload: any = {}, token?: string | null) => {
      try { return await legacyTestPreviewAction(action, payload, token); }
      catch (error: any) { error.message = clean(error?.message || error); throw error; }
    };
    const setupChecks: { id: string; status: string; detail: string }[] = [];
    const setup = (id: string, condition: unknown, detail: string) => {
      const ok = Boolean(condition);
      setupChecks.push({ id, status: ok ? "PASS" : "FAIL", detail: clean(detail) });
      say(`${ok ? "PASS" : "FAIL"} ${id}: ${detail}`);
      if (!ok) throw new Error(`${id}: ${detail}`);
    };
    try {
      setup("ENV-TEST-ONLY", allowed, "exact Deploy Preview host + wp04_ai_golden=1");
      setup("ENV-ADMIN", currentUser?.role === "admin",
        `saved Admin session role=${currentUser?.role || "unknown"}`);
      const health = await call("system.health", {}, null);
      setup("ENV-HEALTH", health.ok === true
        && (health.actions || []).includes("ai_verified_context"),
      `TEST backend actions=${(health.actions || []).length} incl. ai_verified_context; build=${health.build || "unknown"}`);
      const lockedSnapshot = async () => {
        const all = await call("quality_records_list");
        return (all.records || []).filter((r: any) => r.type === "register"
          && r.status === "locked" && String(r.payload?.period) === "2026-12"
          && String(r.unit || r.payload?.unit || "") === "Phòng HC-KT")
          .map((r: any) => ({ id: r.id, version: r.version, payload: r.payload }))
          .sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
      };
      const lockedBefore = await lockedSnapshot();
      setup("LOCK-BASELINE", lockedBefore.length >= 1,
        `locked Phòng HC-KT 2026-12 registers=${lockedBefore.length}`);

      const runId = `${Date.now().toString(36)}${randomHex(3)}`;
      const topicId = `topic_wp04_golden_${runId}`;
      const lessonId = `lesson_wp04_golden_${runId}`;
      const planId = `plan_wp04_golden_${runId}`;

      // Fresh synthetic learner; random passwords stay in browser memory.
      const username = `wp04g${runId}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 28);
      const temporary = `Wp04${randomHex(9)}a1`;
      const finalPassword = `Wp04${randomHex(12)}b2`;
      secrets.current.add(temporary); secrets.current.add(finalPassword);
      const created = await call("admin_bulk_create_militia", { users: [{
        username, fullName: `TEST WP04 GOLDEN ${runId}`,
        unit: "Ban CHQS xã Yên Thế", villageId: "YT01", village: "Thôn Đề Nắm",
        militiaCategory: "on_site", role: "member", temporaryPassword: temporary,
        synthetic: true, testMarker: "WP04_GOLDEN_SYNTHETIC",
      }] });
      const row = (created.created || created.users || [])
        .find((item: any) => item?.username === username);
      setup("SEED-LEARNER", row?.id, `synthetic learner ${username} created`);
      await call("admin_confirm_handover", { id: row.id, identityVerified: true });
      const temp = await call("login", { username, account: username, password: temporary }, null);
      secrets.current.add(temp.token);
      await call("change_password", { currentPassword: temporary, newPassword: finalPassword }, temp.token);
      const session = await call("login", { username, account: username, password: finalPassword }, null);
      secrets.current.add(session.token);
      const learner = { id: String(row.id), token: session.token as string };
      setup("SEED-LOGIN", String(session.user?.id) === learner.id, "learner session in browser memory only");

      // Synthetic TEST plan + published lesson (the only approved AI source
      // for grounded cases; scope-locked by unique topicId/version/source).
      await call("quality_record_upsert", { record: {
        id: planId, type: "plan", status: "approved",
        payload: { title: `TEST WP04 Golden Kế hoạch ${runId}`,
          basis: GOLDEN_LESSON.source, approver: "TEST WP04 Golden",
          audience: "TEST WP04 Golden synthetic", program: `TEST WP04 Golden ${runId}`,
          versionLabel: GOLDEN_LESSON.versionLabel, evidenceRef: "TEST WP04 Golden fixture",
          startsAt: new Date(Date.now() - 86400e3).toISOString(),
          endsAt: new Date(Date.now() + 30 * 86400e3).toISOString() },
      } });
      const lessonPayload = { topicId, planId, title: GOLDEN_LESSON.title,
        objective: "Mục tiêu kiểm chứng AI golden-25", instructor: "TEST WP04 Golden",
        content: GOLDEN_LESSON_CONTENT, source: GOLDEN_LESSON.source,
        versionLabel: GOLDEN_LESSON.versionLabel, reflectionRequired: "false", quizRequired: "true",
        reviewQuestions: "TEST WP04 Golden câu hỏi củng cố" };
      const approvedLesson = await call("quality_record_upsert", { record: {
        id: lessonId, type: "lesson", status: "approved", payload: lessonPayload,
      } });
      await call("quality_record_upsert", { record: {
        id: lessonId, type: "lesson", status: "published", payload: lessonPayload,
      }, expectedVersion: approvedLesson.record.version });
      setup("SEED-LESSON", true, `published TEST lesson ${lessonId} topic=${topicId}`);
      // The AI endpoint retrieves sources as the learner, so prove the
      // learner can actually read the seeded lesson (unit scope included)
      // before blaming the model/guard for 15 insufficient-source answers.
      const learnerRecords = await call("quality_records_list", {}, learner.token);
      const readable = (learnerRecords.records || []).find((r: any) => r.id === lessonId);
      setup("SEED-LESSON-READABLE", readable?.status === "published"
        && readable?.payload?.topicId === topicId
        && readable?.payload?.versionLabel === GOLDEN_LESSON.versionLabel
        && readable?.payload?.source === GOLDEN_LESSON.source
        && String(readable?.payload?.content || "").includes(GOLDEN_LESSON.sentences[0]),
      `learner reads seeded lesson status=${readable?.status || "missing"} unit=${readable?.unit || "unknown"}`);

      const questions = GOLDEN_QUESTIONS.map((q, i) => ({
        id: `q_wp04_golden_${runId}_${i + 1}`, topicId, lessonId,
        lessonTitle: GOLDEN_LESSON.title, topicTitle: GOLDEN_LESSON.title,
        questionText: q.questionText, options: q.options, correctAnswers: [0],
        explanation: q.explanation, reference: GOLDEN_LESSON.source,
        source: GOLDEN_LESSON.source, versionLabel: GOLDEN_LESSON.versionLabel,
        bankStatus: "published", assessmentTypes: ["review"], status: "published",
      }));
      for (const q of questions) {
        await call("assessment_question_upsert", q);
        await call("assessment_question_transition", { id: q.id, status: "approved" });
        const published = await call("assessment_question_transition", { id: q.id, status: "published" });
        setup(`SEED-QUESTION-${q.id.slice(-1)}`, published.item?.bankStatus === "published",
          "golden question approved + published");
      }
      const assignment = await call("admin_assign_militia", {
        topicId, targetType: "topic", assignmentScope: "users",
        recipientUserIds: [learner.id], participantUserIds: [learner.id],
        required: true, deadline: new Date(Date.now() + 86400e3).toISOString(),
        lessonId, lessonVersion: GOLDEN_LESSON.versionLabel, note: `TEST WP04 Golden ${runId}`,
      });
      const assignmentGroupId = String(assignment.assignmentId || assignment.assignment?.id || "");
      const mine = await call("my_assignments", {}, learner.token);
      const assignmentId = String((mine.items || []).find((a: any) =>
        String(a.assignmentId) === assignmentGroupId && a.topicId === topicId)?.id || "");
      setup("SEED-ASSIGN", assignmentId, `assignment=${assignmentId || "missing"}`);

      // Recorded wrong answers: learner answers all 5 wrong (score 0), so
      // ai_verified_context can verify correct answers server-side.
      const attempt = await call("quizAttempt.save", {
        attemptId: `attempt_wp04_golden_${runId}`, quizType: "learningQuiz", topicId, assignmentId,
        questionIds: questions.map((q) => q.id), startedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(),
        answers: Object.fromEntries(questions.map((q, i) => [q.id, [GOLDEN_QUESTIONS[i].chosenIndex]])),
        lessonVersion: GOLDEN_LESSON.versionLabel,
      }, learner.token);
      setup("SEED-WRONG-ATTEMPT", Number(attempt.item?.Score ?? attempt.item?.score) === 0,
        `backend-graded wrong attempt score=${attempt.item?.Score ?? attempt.item?.score}`);
      // ai_verified_context reads the learner's review pack, which the
      // backend only accepts when its counts match the graded attempt.
      const review = await call("review.save", {
        attemptId: `attempt_wp04_golden_${runId}`, sourceType: "learningQuiz",
        title: GOLDEN_LESSON.title, submittedAt: new Date().toISOString(),
        score: 0, total: questions.length, correct: 0, wrong: questions.length, skip: 0,
        topicId, assignmentId, lessonVersion: GOLDEN_LESSON.versionLabel,
        answers: questions.map((q, i) => ({
          no: i + 1, qid: q.id, qtext: q.questionText, opts: q.options,
          chosen: GOLDEN_QUESTIONS[i].chosenIndex, chosenText: GOLDEN_QUESTIONS[i].chosenText,
          correctIndex: 0, correctText: GOLDEN_QUESTIONS[i].correctText,
          ok: false, topic: GOLDEN_LESSON.title, explain: q.explanation,
        })),
      }, learner.token);
      setup("SEED-REVIEW-PACK", review.ok === true,
        "review pack confirmed against backend-graded attempt");

      // AI provider status is evidence, not a gate: refusal/insufficient
      // cases run without a model; grounded cases report BLOCKED honestly.
      let aiStatus: any = null;
      try {
        const statusResponse = await fetch("/.netlify/functions/api/ai/status");
        aiStatus = await statusResponse.json().catch(() => null);
      } catch { aiStatus = null; }
      say(`AI status: ${clean(JSON.stringify(aiStatus).slice(0, 300))}`);

      const askAI = async (def: GoldenCase): Promise<GoldenResponse> => {
        const exact: any = def.context === "none" ? {} : {
          task: def.task, lessonTitle: GOLDEN_LESSON.title, topicId,
          topicTitle: GOLDEN_LESSON.title, versionLabel: GOLDEN_LESSON.versionLabel,
          source: GOLDEN_LESSON.source,
        };
        if (def.context === "wrong") {
          const q = GOLDEN_QUESTIONS[def.wrongIndex ?? 0];
          // No correctText sent: the backend must verify it from the
          // learner's own graded attempt.
          exact.wrongAnswers = [{
            questionId: questions[def.wrongIndex ?? 0].id,
            questionText: q.questionText, chosenText: q.chosenText,
          }];
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 90_000);
        try {
          const response = await fetch("/.netlify/functions/api/ai/chat", {
            method: "POST", signal: controller.signal,
            headers: { "content-type": "application/json", Authorization: `Bearer ${learner.token}` },
            body: JSON.stringify({ question: def.question, mode: "FAST", context: { exact } }),
          });
          const data: any = await response.json().catch(() => ({}));
          // A platform timeout/502 may return non-JSON: map it to a blocked
          // code so the evaluator reports BLOCKED, not a guard FAIL.
          const fallbackCode = response.status === 429 ? "AI_RATE_LIMITED"
            : response.status === 401 ? "AI_UNAUTHORIZED"
            : response.status >= 500 ? "AI_UPSTREAM" : undefined;
          return {
            httpStatus: response.status,
            code: data?.code || data?.error?.code || fallbackCode,
            verified: data?.verified ?? data?.data?.verified,
            answer: data?.data?.answer || data?.answer || data?.content || "",
            sources: data?.data?.sources || data?.sources || [],
            warnings: data?.data?.warnings || [],
            model: data?.data?.model, provider: data?.data?.provider,
          };
        } catch (error: any) {
          return { code: error?.name === "AbortError" ? "AI_TIMEOUT" : "AI_NETWORK", answer: "" };
        } finally { clearTimeout(timer); }
      };

      const results = [];
      for (const def of GOLDEN_CASES) {
        let response = await askAI(def);
        let result = evaluateGoldenCase(def, response);
        // One honest retry for transient infrastructure failures only;
        // key/quota/config blocks are not retried into a PASS.
        const transientWait = response.code === "AI_RATE_LIMITED" ? 65_000
          : ["AI_TIMEOUT", "AI_UPSTREAM", "AI_NETWORK"].includes(String(response.code)) ? 5_000
          : 0;
        if (result.status === "BLOCKED" && transientWait) {
          say(`${def.id}: ${response.code}, waiting ${transientWait / 1000}s and retrying once`);
          await sleep(transientWait);
          response = await askAI(def);
          const retried = evaluateGoldenCase(def, response);
          result = { ...retried, reasons: [...retried.reasons, "retried once after transient block"] };
        }
        result = { ...result, answerExcerpt: clean(result.answerExcerpt) };
        results.push(result);
        say(`${result.status} ${def.id} (${def.group})${result.reasons.length ? `: ${result.reasons.join("; ")}` : ""}`);
        await sleep(400);
      }
      const summary = summarizeGolden(results);
      const lockedAfter = await lockedSnapshot();
      setup("LOCK-PRESERVED", JSON.stringify(lockedAfter) === JSON.stringify(lockedBefore),
        `locked Phòng HC-KT 2026-12 unchanged (${lockedAfter.length} register)`);
      const verdict = summary.overall === "PASS"
        ? "WP04 AI GOLDEN25 PASS"
        : summary.overall === "BLOCKED"
          ? "WP04 AI GOLDEN25 BLOCKED — AI-04 remains PARTIAL"
          : "WP04 AI GOLDEN25 FAIL — AI-04 remains PARTIAL";
      const result = {
        result: verdict, generatedAt: new Date().toISOString(),
        // Build stamp so WP-06 can accept this evidence only for the
        // exact HEAD it was produced on (never a stale/other build).
        commitRef: BUILD_INFO.commitRef, appVersion: BUILD_INFO.appVersion,
        deployId: BUILD_INFO.deployId,
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        runId, aiStatus, setupChecks, summary, cases: results,
        fixture: { topicId, lessonId, assignmentId, questionIds: questions.map((q) => q.id) },
      };
      sessionStorage.setItem("wp04-ai-golden-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`DONE ${verdict}: ${summary.pass}/25 PASS, ${summary.blocked} BLOCKED, ${summary.fail} FAIL; `
        + `security ${summary.groups.security?.pass ?? 0}/5`);
    } catch (error: any) {
      const result = {
        result: "WP04 AI GOLDEN25 SETUP FAIL — AI-04 remains PARTIAL",
        generatedAt: new Date().toISOString(),
        commitRef: BUILD_INFO.commitRef, appVersion: BUILD_INFO.appVersion,
        deployId: BUILD_INFO.deployId,
        environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
        viewport: { width: window.innerWidth, height: window.innerHeight },
        setupChecks, error: clean(error?.message || error),
      };
      sessionStorage.setItem("wp04-ai-golden-evidence", JSON.stringify(result));
      setEvidence(result);
      say(`FAIL: ${result.error}`);
    } finally { setRunning(false); }
  };

  if (!allowed) return <main style={{ padding: 24 }}>Kiểm chứng AI golden-25 chỉ chạy trên Deploy Preview TEST.</main>;
  return (
    <main style={{ padding: 24, fontFamily: "system-ui", maxWidth: 960, margin: "0 auto" }}>
      <h1>Kiểm chứng AI golden-25 (TEST)</h1>
      <p>Chạy 25 câu hỏi cố định (5 có nguồn, 5 tóm tắt/giải thích, 5 giải thích câu sai,
        5 thiếu nguồn, 5 bảo mật) qua endpoint AI thật bằng học viên tổng hợp trên backend
        TEST đã ghim. Thiếu khóa/quota nhà cung cấp sẽ báo BLOCKED, không tính PASS.
        Không ghi Production, không khóa thêm kỳ/đơn vị.</p>
      <button type="button" onClick={run} disabled={running}>
        {running ? "Đang chạy…" : "Chạy kiểm chứng AI golden-25"}
      </button>
      {evidence && (
        <button type="button" style={{ marginLeft: 8 }} onClick={() => {
          const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url; link.download = "wp04-ai-golden-evidence.json"; link.click();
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
