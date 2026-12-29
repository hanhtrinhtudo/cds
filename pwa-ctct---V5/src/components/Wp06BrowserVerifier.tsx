import React, { useMemo, useRef, useState } from "react";
import { Button, ConfirmDialog, Input } from "./ui";
import { apiClient } from "../services/apiClient";
import { analyticsService } from "../services/analyticsService";
import { getMockExamApiUrl, getOfficialExamApiUrl } from "../services/examService";
import { getPersistenceApiUrl } from "../services/persistenceService";
import { buildReportExportRows, buildUnifiedReport, type ReportFilters } from "../services/reportService";
import {
  isVerifiedTestPreview, previewEnvValue,
  VERIFIED_TEST_BACKEND_URL, VERIFIED_TEST_MOCK_EXAM_URL, VERIFIED_TEST_OFFICIAL_EXAM_URL,
} from "../config/previewBackend";
import { legacyResultsToAttempts } from "../utils/examHistoryRestore";
import { resolveRemediationOutcome } from "../utils/remediation";
import {
  aggregateAnalyticsEvents, buildStampProblems, contrastRatio, endpointPinned,
  extractBackupEvidence, findRemediationPair, focusOrderProblems,
  goldenEvidenceProblems, isWp06VerifierGate,
  probeRejectedNoLeak, redactWp06Text, summarizeWp06Checks,
  WP06_BACKEND_BUILD, WP06_BACKUP_RUN_ID,
  type Wp06Check, type Wp06CheckStatus,
} from "../utils/wp06LiveVerifier";
import { BUILD_INFO } from "../config/buildInfo";

/**
 * WP-06 root-cause live evidence (Deploy Preview TEST only, management
 * role, ?wp06_verify=1). Runs only on click, only against the pinned
 * VERIFIED TEST endpoints (Auth / Kiểm tra / Thi thử); fail-closed
 * anywhere else. The current session token is read via
 * apiClient.getAuthToken() and is never displayed, logged or exported.
 * Golden-25 joins the verdict only from the separate live verifier's
 * own session evidence for this exact build (commitRef + freshness +
 * 25/25 + security 5/5); otherwise BLOCKED with the exact route.
 * Learner-RBAC, viewport matrix and screen-reader stay BLOCKED here.
 * The summary is never DONE while anything is FAIL/BLOCKED.
 */
export default function Wp06BrowserVerifier({ currentUser }: { currentUser: any }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<any>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogResult = useRef<string>("");
  const runningRef = useRef(false);
  const allowed = useMemo(() => isWp06VerifierGate({
    hostname: location.hostname, search: location.search,
    verifiedTestPreview: isVerifiedTestPreview(), role: currentUser?.role,
  }), [currentUser?.role]);

  if (!allowed) {
    return (
      <main className="p-6">
        <p role="alert">Chỉ dùng trên Deploy Preview TEST đã xác minh, tài khoản quản lý, với ?wp06_verify=1.</p>
      </main>
    );
  }

  const run = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    // Focus-order probe FIRST, while wp06-run is still enabled: probing
    // mid-run excluded the disabled run button and reported the false
    // FAIL tabbables=3 first=(none) at c0e022f. Clear stale evidence,
    // let the download button unmount, then traverse focus for real in
    // natural DOM order and restore focus to the run button.
    setLog([]); setEvidence(null);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const focusRoot = document.getElementById("wp06-verifier");
    const focusTabbables = [...(focusRoot?.querySelectorAll(
      'button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])') || [])]
      .filter(el => (el as HTMLElement).getBoundingClientRect().height > 0) as HTMLElement[];
    const focusDescriptors = focusTabbables.map(el => ({
      id: el.id || "(none)", tabIndex: el.tabIndex,
      disabled: (el as HTMLButtonElement).disabled === true, visible: true,
    }));
    const traversedIds: string[] = [];
    for (const el of focusTabbables) {
      el.focus();
      traversedIds.push(document.activeElement === el ? (el.id || "(none)") : `(not-focused:${el.id || "none"})`);
    }
    document.getElementById("wp06-run")?.focus();
    const focusProblems = focusOrderProblems(focusDescriptors, traversedIds);
    setRunning(true);
    const checks: Wp06Check[] = [];
    const token = apiClient.getAuthToken();
    const authUrl = previewEnvValue("VITE_LEGACY_AUTH_API_URL") || getPersistenceApiUrl();
    const officialUrl = getOfficialExamApiUrl();
    const mockUrl = getMockExamApiUrl();
    const secrets = [token || "", authUrl, officialUrl, mockUrl,
      VERIFIED_TEST_BACKEND_URL, VERIFIED_TEST_OFFICIAL_EXAM_URL, VERIFIED_TEST_MOCK_EXAM_URL];
    const clean = (v: unknown) => redactWp06Text(v, secrets);
    const say = (line: string) => setLog(old => [...old, clean(line)]);
    const check = (group: string, id: string, status: Wp06CheckStatus, detail: string) => {
      checks.push({ group, id, status, detail: clean(detail) });
      say(`${status} [${group}] ${id}: ${detail}`);
    };
    const passFail = (group: string, id: string, ok: unknown, detail: string) =>
      check(group, id, ok ? "PASS" : "FAIL", detail);
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

    // Direct pinned-endpoint transport. Auth: action in body. Analytics:
    // action in query (analyticsService convention). Exam backends:
    // action in query + body (postExamAction convention). Returns the
    // parsed envelope without throwing on ok=false so RBAC probes can
    // inspect rejections; throws only on network/parse failure.
    const postJson = async (endpoint: string, action: string,
      payload: Record<string, unknown>, useToken: string | null,
      mode: "auth" | "analytics" | "exam", timeoutMs = 60_000) => {
      const url = new URL(endpoint);
      if (mode !== "auth") url.searchParams.set("action", action);
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url.toString(), {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({
            ...(mode === "analytics" ? {} : { action }),
            ...payload,
            ...(useToken ? { token: useToken } : {}),
          }),
          cache: "no-store", signal: controller.signal,
        });
        const text = await response.text();
        let json: any = {};
        try { json = text ? JSON.parse(text) : {}; }
        catch { throw new Error(`INVALID_RESPONSE http=${response.status}`); }
        return { httpStatus: response.status, json };
      } finally { window.clearTimeout(timer); }
    };
    const authAction = (action: string, payload: Record<string, unknown> = {},
      useToken: string | null = token, timeoutMs?: number) =>
      postJson(authUrl, action, payload, useToken, "auth", timeoutMs);
    const analyticsAction = (action: string, payload: Record<string, unknown> = {},
      useToken: string | null = token) =>
      postJson(authUrl, action, payload, useToken, "analytics");
    const examAction = (source: "official" | "mock", action: string,
      payload: Record<string, unknown> = {}, useToken: string | null = token) =>
      postJson(source === "official" ? officialUrl : mockUrl, action, payload, useToken, "exam");
    const pingExam = async (source: "official" | "mock") => {
      const url = new URL(source === "official" ? officialUrl : mockUrl);
      url.searchParams.set("action", "ping");
      const response = await fetch(url.toString(), { method: "GET", cache: "no-store" });
      const text = await response.text();
      let json: any = {};
      try { json = text ? JSON.parse(text) : {}; } catch { /* handled by caller */ }
      return { httpStatus: response.status, json };
    };
    const errText = (e: any) => clean(e?.code || e?.message || e);
    const field = (json: any, names: string[]) => {
      for (const n of names) {
        const v = json?.[n] ?? json?.data?.[n];
        if (v !== undefined && v !== null && v !== "") return String(v);
      }
      return "";
    };

    const manifest: Record<string, unknown> = {};
    let officialAdmin: any = null;
    let mockAdmin: any = null;

    try {
      // ---- 1. Manifest + pinned endpoints + backend ping -------------
      const env = (import.meta as any).env || {};
      Object.assign(manifest, {
        host: location.hostname, generatedAt: new Date().toISOString(),
        viewport: { width: innerWidth, height: innerHeight },
        role: String(currentUser?.role || ""),
        buildEnv: {
          deployContext: String(env.VITE_DEPLOY_CONTEXT || ""),
          backendIsolation: String(env.VITE_BACKEND_ISOLATION || ""),
          // Build stamp injected by Vite from Netlify COMMIT_REF/DEPLOY_ID
          // (src/config/buildInfo.ts): commitRef is the exact HEAD built,
          // appVersion falls back to package version + short SHA, so the
          // manifest can never carry a stale hardcoded baseline.
          commitRef: BUILD_INFO.commitRef,
          appVersion: BUILD_INFO.appVersion || String(env.VITE_APP_VERSION || ""),
          deployId: BUILD_INFO.deployId,
          buildContext: BUILD_INFO.buildContext,
          backendBuildProtocol: WP06_BACKEND_BUILD,
        },
        endpointsPinned: {
          auth: endpointPinned(authUrl, VERIFIED_TEST_BACKEND_URL),
          officialExam: endpointPinned(officialUrl, VERIFIED_TEST_OFFICIAL_EXAM_URL),
          mockExam: endpointPinned(mockUrl, VERIFIED_TEST_MOCK_EXAM_URL),
        },
      });
      passFail("manifest", "GATE-EXACT-PREVIEW", allowed,
        `host=${location.hostname} role=${manifest.role} viewport=${innerWidth}x${innerHeight} at=${manifest.generatedAt}`);
      const stampProblems = buildStampProblems({
        commitRef: BUILD_INFO.commitRef,
        appVersion: BUILD_INFO.appVersion || String(env.VITE_APP_VERSION || ""),
        deployContext: String(env.VITE_DEPLOY_CONTEXT || ""),
        backendIsolation: String(env.VITE_BACKEND_ISOLATION || ""),
      });
      passFail("manifest", "BUILD-ENV-VERIFIED-TEST", stampProblems.length === 0,
        `deployContext=${env.VITE_DEPLOY_CONTEXT || "(missing)"} isolation=${env.VITE_BACKEND_ISOLATION || "(missing)"} commitRef=${BUILD_INFO.commitRef || "(missing)"} appVersion=${BUILD_INFO.appVersion || env.VITE_APP_VERSION || "(missing)"} deployId=${BUILD_INFO.deployId || "(not injected)"}${stampProblems.length ? ` problems=${stampProblems.join("; ")}` : ""}`);
      const pinned = manifest.endpointsPinned as Record<string, boolean>;
      passFail("manifest", "ENDPOINTS-PINNED-VERIFIED",
        pinned.auth && pinned.officialExam && pinned.mockExam && Boolean(token),
        `auth pinned=${pinned.auth} kiểm-tra pinned=${pinned.officialExam} thi-thử pinned=${pinned.mockExam} session token present=${Boolean(token)} (giá trị không hiển thị)`);
      if (!(pinned.auth && pinned.officialExam && pinned.mockExam) || !token) {
        check("manifest", "LIVE-RUN", "BLOCKED",
          "fail-closed: endpoint không khớp VERIFIED constants hoặc chưa có phiên đăng nhập; không gọi backend nào");
        throw new Error("BLOCKED_PINNED_ENDPOINTS");
      }
      const pingDetail = (label: string, r: { httpStatus: number; json: any }) => {
        const environment = field(r.json, ["environment", "env"]);
        const service = field(r.json, ["service", "name"]);
        const build = field(r.json, ["build", "version", "apiVersion"]);
        (manifest.backends as any) = {
          ...((manifest.backends as any) || {}),
          [label]: { httpStatus: r.httpStatus, ok: r.json?.ok === true, environment, service, build },
        };
        const envOk = !environment || /test|staging|preview/i.test(environment);
        // Backend build is an evidence-protocol version (not a commit):
        // it must equal WP06_BACKEND_BUILD on every TEST backend, so an
        // old deployment is a real FAIL (redeploy), never a false FAIL
        // from comparing it against the frontend HEAD.
        const buildOk = build === WP06_BACKEND_BUILD;
        passFail("manifest", `PING-${label.toUpperCase()}`,
          r.json?.ok === true && envOk && buildOk,
          `http=${r.httpStatus} ok=${r.json?.ok === true} environment=${environment || "(not reported)"} service=${service || "(not reported)"} build=${build || "(not reported)"} expectedBuild=${WP06_BACKEND_BUILD}${buildOk ? "" : " (backend chưa deploy bản stamp mới)"}`);
      };
      try { pingDetail("auth", await authAction("system.health", {}, null)); }
      catch (e: any) { check("manifest", "PING-AUTH", "FAIL", errText(e)); }
      try {
        const r = await analyticsAction("analytics.health", {}, token);
        pingDetail("auth-analytics", r);
      } catch (e: any) { check("manifest", "PING-AUTH-ANALYTICS", "FAIL", errText(e)); }
      try { pingDetail("kiem-tra", await pingExam("official")); }
      catch (e: any) { check("manifest", "PING-KIEM-TRA", "FAIL", errText(e)); }
      try { pingDetail("thi-thu", await pingExam("mock")); }
      catch (e: any) { check("manifest", "PING-THI-THU", "FAIL", errText(e)); }

      // ---- 2. Pagination: seed + adminListEventsAll ------------------
      let marker = "";
      let seedUserId = String(currentUser?.id || "");
      try {
        const seed = await authAction("wp06.verify.seedPagination", { confirm: "WP06_VERIFY_PAGINATION" }, token, 120_000);
        const body = seed.json?.data && typeof seed.json.data === "object" ? seed.json.data : seed.json;
        marker = String(body?.marker || body?.query || body?.seedMarker || "");
        seedUserId = String(body?.userId || body?.seedUserId || seedUserId);
        const seeded = Number(body?.seeded ?? body?.count ?? body?.total ?? NaN);
        if (seed.json?.ok === true) {
          passFail("pagination", "SEED-PAGINATION", true,
            `seedPagination ok seeded=${Number.isFinite(seeded) ? seeded : "(not reported)"} marker=${marker || "(not returned)"} seedUser=${seedUserId ? "present" : "missing"}`);
          if (!marker) check("pagination", "SEED-MARKER", "BLOCKED",
            "seedPagination không trả marker/query; truy vấn dưới đây không lọc marker nên chưa chứng minh đúng tập seed");
        } else {
          const code = String(seed.json?.error || seed.json?.code || `http=${seed.httpStatus}`);
          check("pagination", "SEED-PAGINATION",
            /unknown_action|unsupported|not.*found/i.test(code) ? "BLOCKED" : "FAIL",
            `seedPagination bị từ chối: ${code}`);
        }
      } catch (e: any) {
        check("pagination", "SEED-PAGINATION", "FAIL", errText(e));
      }
      try {
        // Page-by-page (counts pages) + the shared All helper, same query.
        const filters = { query: marker || undefined, range: "all" as const, pageSize: 500 };
        const paged: any[] = [];
        let cursor: string | undefined;
        let pages = 0;
        let serverTotal: number | undefined;
        for (let i = 0; i < 50; i++) {
          const page = await analyticsService.adminListEventsPage(token!, { ...filters, cursor });
          pages++;
          paged.push(...(page.items || []));
          if (page.total !== undefined) serverTotal = page.total;
          if (!page.hasNext) break;
          if (!page.nextCursor || page.nextCursor === cursor) throw new Error("ANALYTICS_CURSOR_INVALID");
          cursor = page.nextCursor;
        }
        const all = await analyticsService.adminListEventsAll(token!, filters);
        const agg = aggregateAnalyticsEvents(all);
        const total = serverTotal ?? all.length;
        passFail("pagination", "ADMINLIST-TOTAL-PAGES-UNIQUE",
          total >= 650 && pages >= 2 && agg.uniqueIds === agg.count && agg.count === total
            && paged.length === all.length,
          `query marker=${marker || "(none)"} range=all pageSize=500 total=${total} pages=${pages} fetched=${all.length} uniqueIds=${agg.uniqueIds} duplicates=${agg.duplicateIds}`);
        passFail("pagination", "AGGREGATE-INDEPENDENT",
          agg.count === total && agg.uniqueIds === agg.count,
          `count=${agg.count} scored=${agg.scored} scoreSum=${agg.scoreSum} scoreAvg=${agg.scoreAvg ?? "n/a"} byStatus=${JSON.stringify(agg.byStatus)} byType=${JSON.stringify(agg.byType)}`);
      } catch (e: any) {
        check("pagination", "ADMINLIST-TOTAL-PAGES-UNIQUE", "FAIL", errText(e));
      }
      try {
        const mine = await analyticsService.getMyEventsAll(token!,
          { query: marker || undefined, range: "all", pageSize: 500 });
        const byAdminUser = await analyticsService.adminListEventsAll(token!,
          { query: marker || undefined, range: "all", pageSize: 500, userId: seedUserId });
        passFail("pagination", "MINE-AND-ADMIN-USERID-OVER-100",
          mine.length > 100 && byAdminUser.length > 100,
          `getMyEventsAll=${mine.length} adminListEventsAll(userId)=${byAdminUser.length} (cả hai phải >100)`);
      } catch (e: any) {
        check("pagination", "MINE-AND-ADMIN-USERID-OVER-100", "FAIL", errText(e));
      }
      try {
        await analyticsService.adminListEventsPage(token!,
          { query: marker || undefined, range: "all", pageSize: 500, cursor: "wp06-invalid-cursor-!!!" });
        check("pagination", "INVALID-CURSOR-REJECTED", "FAIL",
          "cursor không hợp lệ được chấp nhận (phải bị lỗi)");
      } catch (e: any) {
        passFail("pagination", "INVALID-CURSOR-REJECTED", true, `bị lỗi đúng: ${errText(e)}`);
      }

      // ---- 3. RBAC probes (valid admin / no token / invalid token) ---
      // No learner token is available in this session, so learner-role
      // denial is NOT simulated; only no/invalid-token + valid-admin
      // probes run, and that limit is recorded explicitly.
      check("rbac", "LEARNER-PROBE-SCOPE", "BLOCKED",
        "không có token learner trong phiên Admin này: chỉ probe no-token/invalid-token + valid admin, không giả lập learner. Đường chạy riêng: đăng nhập Người học synthetic đang phục vụ trên cùng Preview, gọi API quản trị (adminResults/analytics adminlist) phải bị từ chối không lộ dữ liệu, ghi kết quả kèm HEAD; hoặc cấp token learner TEST qua kho bảo mật cho phiên probe riêng");
      const rbacValid = async (id: string, runProbe: () => Promise<{ httpStatus: number; json: any }>,
        rowsOf: (json: any) => number) => {
        try {
          const r = await runProbe();
          passFail("rbac", id, r.json?.ok === true,
            `valid admin http=${r.httpStatus} ok=${r.json?.ok === true} rows=${rowsOf(r.json)}`);
          return r.json;
        } catch (e: any) { check("rbac", id, "FAIL", errText(e)); return null; }
      };
      const rbacDenied = async (id: string, runProbe: () => Promise<{ httpStatus: number; json: any }>) => {
        try {
          const r = await runProbe();
          passFail("rbac", id, probeRejectedNoLeak(r.json),
            `http=${r.httpStatus} ok=${r.json?.ok === true} error=${String(r.json?.error || r.json?.code || "(none)")} leakedRows=${probeRejectedNoLeak(r.json) ? 0 : ">0 hoặc không bị từ chối"}`);
        } catch (e: any) {
          // A transport-level rejection with no payload also proves denial
          // only if it is an auth-class error; anything else is FAIL.
          passFail("rbac", id, /401|403|auth|forbidden|unauthorized/i.test(errText(e)),
            `rejected: ${errText(e)}`);
        }
      };
      await rbacValid("VALID-ADMIN-ANALYTICS-ADMINLIST",
        () => analyticsAction("analytics.events.adminlist", { range: "all", pageSize: 5 }, token),
        j => (j?.items || []).length);
      officialAdmin = await rbacValid("VALID-ADMIN-KIEM-TRA-ADMINRESULTS",
        () => examAction("official", "adminResults", {}, token),
        j => (j?.attempts || []).length);
      mockAdmin = await rbacValid("VALID-ADMIN-THI-THU-ADMINRESULTS",
        () => examAction("mock", "adminResults", {}, token),
        j => (j?.attempts || []).length);
      const invalid = "wp06-invalid-token-probe";
      await rbacDenied("NO-TOKEN-ANALYTICS-ADMINLIST",
        () => analyticsAction("analytics.events.adminlist", { range: "all", pageSize: 5 }, null));
      await rbacDenied("INVALID-TOKEN-ANALYTICS-ADMINLIST",
        () => analyticsAction("analytics.events.adminlist", { range: "all", pageSize: 5 }, invalid));
      await rbacDenied("NO-TOKEN-KIEM-TRA-ADMINRESULTS",
        () => examAction("official", "adminResults", {}, null));
      await rbacDenied("INVALID-TOKEN-KIEM-TRA-ADMINRESULTS",
        () => examAction("official", "adminResults", {}, invalid));
      await rbacDenied("NO-TOKEN-THI-THU-ADMINRESULTS",
        () => examAction("mock", "adminResults", {}, null));
      await rbacDenied("INVALID-TOKEN-THI-THU-ADMINRESULTS",
        () => examAction("mock", "adminResults", {}, invalid));

      // ---- 4. Remediation surfaces from live attempts ----------------
      try {
        const officialRows: any[] = officialAdmin?.attempts || [];
        const pair = findRemediationPair(officialRows);
        if (!pair) {
          check("remediation", "BASELINE-0-RETAKE-10-PAIR", "FAIL",
            `không tìm thấy cặp baseline 0/10 + retake 10/10 (baselineAttemptId) trong ${officialRows.length} lượt adminResults Kiểm tra; không hardcode attempt ID`);
        } else {
          const baselineId = String(pair.baseline.attemptId || pair.baseline.id);
          const learnerId = String(pair.retake.userId || pair.baseline.userId || "");
          passFail("remediation", "BASELINE-0-RETAKE-10-PAIR", true,
            `tìm thấy cặp sống: baseline 0/10, retake 10/10 liên kết baselineAttemptId, cùng người học=${Boolean(learnerId)} (attempt ID không xuất trong evidence)`);
          const attempts = [
            ...legacyResultsToAttempts(officialAdmin, "official", ""),
            ...legacyResultsToAttempts(mockAdmin || {}, "mock", ""),
          ];
          const outcome = resolveRemediationOutcome({
            status: "retest", learnerId, sourceAttemptId: baselineId,
            baselineScore: 0, attempts,
          });
          passFail("remediation", "RESOLVE-OUTCOME-COMPLETED-PLUS10",
            outcome.status === "completed" && outcome.beforeScore === 0
              && outcome.afterScore === 10 && outcome.delta === 10,
            `resolveRemediationOutcome status=${outcome.status} before=${outcome.beforeScore} after=${outcome.afterScore} delta=${outcome.delta}`);
          // Report/CSV surface: live users + quality records + assignment
          // report through apiClient; insufficient live input = BLOCKED,
          // never fabricated rows.
          try {
            const [usersRaw, qualityRaw] = await Promise.all([
              apiClient.get<any>("/api/users"),
              apiClient.get<any>("/api/education-quality/records"),
            ]);
            const users = Array.isArray(usersRaw) ? usersRaw : usersRaw?.users || [];
            const qualityRecords = Array.isArray(qualityRaw) ? qualityRaw
              : qualityRaw?.records || [];
            const assignmentItems: any[] = [];
            for (let page = 1; page <= 20; page++) {
              const r: any = await apiClient.get(
                `/api/militia/assignments/report?page=${page}&pageSize=100`);
              assignmentItems.push(...(Array.isArray(r?.items) ? r.items : []));
              if (!r?.pagination?.hasNext) break;
            }
            if (!users.length) throw new Error("BLOCKED_NO_LIVE_USERS");
            const day = (v: any, offsetDays: number) => {
              const d = new Date(String(v || ""));
              const base = Number.isNaN(d.getTime()) ? new Date() : d;
              return new Date(base.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);
            };
            const filters: ReportFilters = {
              period: "custom", kind: "all",
              customFrom: day(pair.baseline.submittedAt || pair.baseline.ts, -1),
              customTo: day(pair.retake.submittedAt || pair.retake.ts, 1),
            };
            const exams = [...new Map(attempts.map(a => [String(a.examId), {
              id: String(a.examId), title: String(a.examId),
              assessmentType: a.assessmentType,
            }])).values()];
            const buildRows = (f: ReportFilters) => buildReportExportRows(buildUnifiedReport({
              users, exams, assessmentAttempts: attempts, assignmentItems, qualityRecords,
              sources: {
                official: { state: "ok" }, quality: { state: "ok" },
                assignments: { state: "ok" }, analytics: { state: "unavailable" },
                centralized: { state: "unavailable" }, audit: { state: "unavailable" },
              },
              filters: f,
            }), f);
            const hasEvidenceRow = (rows: string[][]) => rows.some(row =>
              row.includes("Đã hoàn thành") && row.includes("+10")
              && row.includes("0") && row.includes("10"));
            let rows = buildRows(filters);
            let scope = "Yên Thế (mặc định)";
            if (!hasEvidenceRow(rows)) {
              rows = buildRows({ ...filters, unitName: "__all__" });
              scope = "__all__ (mọi đơn vị backend trả)";
            }
            passFail("remediation", "REPORT-CSV-0-10-PLUS10-COMPLETED",
              hasEvidenceRow(rows),
              `buildUnifiedReport/buildReportExportRows users=${users.length} quality=${qualityRecords.length} assignments=${assignmentItems.length} attempts=${attempts.length} csvRows=${rows.length} scope=${scope} row(0,10,+10,Đã hoàn thành)=${hasEvidenceRow(rows)}`);
          } catch (e: any) {
            const msg = errText(e);
            check("remediation", "REPORT-CSV-0-10-PLUS10-COMPLETED",
              msg.includes("BLOCKED") ? "BLOCKED" : "FAIL",
              `không đủ input live qua apiClient (quality_records_list/admin_assignment_report/users): ${msg}; không fake dữ liệu báo cáo`);
          }
        }
      } catch (e: any) {
        check("remediation", "REMEDIATION-SURFACES", "FAIL", errText(e));
      }

      // ---- 5. Golden-25: separate live evidence, same build only -----
      // Accepted into this verdict ONLY from ?wp04_ai_golden=1 session
      // evidence stamped with this exact commitRef, fresh, 25/25,
      // security 5/5, setup PASS. Absent/stale/other-build = BLOCKED
      // with the exact route; never inferred from WP-06 probes.
      let goldenEvidence: any = null;
      try { goldenEvidence = JSON.parse(sessionStorage.getItem("wp04-ai-golden-evidence") || "null"); }
      catch { goldenEvidence = null; }
      const goldenProblems = goldenEvidenceProblems(goldenEvidence, BUILD_INFO.commitRef);
      (manifest as any).golden = goldenEvidence ? {
        result: String(goldenEvidence.result || ""), generatedAt: String(goldenEvidence.generatedAt || ""),
        commitRef: String(goldenEvidence.commitRef || ""),
        pass: goldenEvidence.summary?.pass, securityPass: goldenEvidence.summary?.groups?.security?.pass,
      } : null;
      if (goldenProblems.length === 0) {
        passFail("golden", "GOLDEN-25", true,
          `evidence riêng ?wp04_ai_golden=1 cùng HEAD commitRef=${BUILD_INFO.commitRef} generatedAt=${goldenEvidence.generatedAt} 25/25 PASS security 5/5 setup PASS`);
      } else {
        check("golden", "GOLDEN-25", "BLOCKED",
          `chưa có bằng chứng Golden hợp lệ cho HEAD này: ${goldenProblems.join("; ")}. Đường chạy riêng: mở link Golden-25 bên dưới (cùng tab, Admin synthetic), chạy xong quay lại ?wp06_verify=1 chạy lại`);
      }

      // ---- 6. Accessibility on the real DOM --------------------------
      try {
        const root = document.getElementById("wp06-verifier");
        const imgsNoAlt = [...document.images].filter(img => !img.hasAttribute("alt"));
        const fieldsNoLabel = [...document.querySelectorAll("input, select, textarea")].filter(el => {
          const id = el.getAttribute("id");
          return !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")
            && !(id && document.querySelector(`label[for="${id}"]`)) && !el.closest("label");
        });
        const unnamed = [...(root?.querySelectorAll("button, a[href]") || [])].filter(el => {
          const name = (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")
            || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim();
          const r = (el as HTMLElement).getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !name;
        });
        passFail("a11y", "LANG-ALT-LABELS-NAMES",
          Boolean(document.documentElement.lang) && imgsNoAlt.length === 0
            && fieldsNoLabel.length === 0 && unnamed.length === 0,
          `lang=${document.documentElement.lang || "(missing)"} imgNoAlt=${imgsNoAlt.length} fieldsNoLabel=${fieldsNoLabel.length} unnamedControls=${unnamed.length}`);
        // Focus order was probed before wp06-run was disabled (see run());
        // assertion is stricter than before: exact sequence + real focus
        // traversal + no positive tabindex + none disabled/hidden.
        const tabbables = focusTabbables;
        const positiveTabindex = focusDescriptors.filter(d => d.tabIndex > 0).length;
        passFail("a11y", "FOCUS-ORDER", focusProblems.length === 0,
          `tabbables=${tabbables.length} first=${focusDescriptors[0]?.id || "(none)"} sequence=${focusDescriptors.map(d => d.id).join(">")} traversed=${traversedIds.join(">")} positiveTabindex=${positiveTabindex}${focusProblems.length ? ` problems=${focusProblems.join("; ")}` : " (thứ tự DOM tự nhiên, focus thật từng control)"}`);
        const smallTouch = tabbables.filter(el => {
          const r = el.getBoundingClientRect();
          return r.height < 44 || r.width < 44;
        });
        passFail("a11y", "TOUCH-TARGET-44", smallTouch.length === 0,
          `${tabbables.length} controls, ${smallTouch.length} dưới 44px ở viewport hiện tại`);
        const doc = document.documentElement;
        passFail("a11y", "NO-HORIZONTAL-OVERFLOW",
          doc.scrollWidth <= doc.clientWidth + 1,
          `viewport=${doc.clientWidth}x${innerHeight} scrollWidth=${doc.scrollWidth}`);
        const tokenValue = (name: string, fallback: string) => {
          const v = getComputedStyle(doc).getPropertyValue(name).trim();
          return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
        };
        const pairs: Array<[string, string, string]> = [
          ["text-muted/surface", tokenValue("--app-color-text-muted", "#5f6b7d"), tokenValue("--app-color-surface", "#ffffff")],
          ["success/success-soft", tokenValue("--app-color-success-text", "#15803d"), tokenValue("--app-color-success-soft", "#ecfdf3")],
          ["warning/warning-soft", tokenValue("--app-color-warning-text", "#b45309"), tokenValue("--app-color-warning-soft", "#fff7ed")],
          ["danger/danger-soft", tokenValue("--app-color-danger-text", "#b91c1c"), tokenValue("--app-color-danger-soft", "#fef2f2")],
        ];
        const ratios = pairs.map(([label, fg, bg]) => `${label}=${contrastRatio(fg, bg).toFixed(2)}`);
        passFail("a11y", "CONTRAST-TOKENS-4.5",
          pairs.every(([, fg, bg]) => contrastRatio(fg, bg) >= 4.5),
          ratios.join(" "));
        // Dialog keyboard probe: open, Escape cancels, focus returns.
        dialogResult.current = "";
        const opener = document.getElementById("wp06-open-dialog") as HTMLButtonElement | null;
        opener?.focus(); opener?.click();
        await wait(200);
        const dialog = document.querySelector('[role="alertdialog"]');
        passFail("a11y", "DIALOG-ARIA",
          dialog?.getAttribute("aria-modal") === "true" && Boolean(dialog?.getAttribute("aria-labelledby")),
          "alertdialog aria-modal + labelledby");
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        await wait(200);
        passFail("a11y", "DIALOG-ESCAPE-FOCUS-RETURN",
          !document.querySelector('[role="alertdialog"]') && dialogResult.current === ""
            && document.activeElement === opener,
          `Escape đóng dialog, onConfirm không chạy, focus trả về nút mở=${document.activeElement === opener}`);
        check("a11y", "VIEWPORT-MATRIX", "BLOCKED",
          "đường chạy riêng: ?wp05_verify=1 tại từng viewport 360/390/430/768/1024/1366/1920 (DevTools device toolbar hoặc ?wp04_mobile=<width>), ghi PASS từng kích thước; lượt này chỉ chứng minh viewport hiện tại");
        check("a11y", "SCREEN-READER", "BLOCKED",
          "screen reader manual UNVERIFIED: đường chạy riêng thủ công NVDA/VoiceOver trên Admin + Người học (heading/landmark, tên nút/trường, thứ tự Tab, thông báo lỗi tải), ghi người kiểm/công cụ/kết quả; không suy từ DOM probes");
      } catch (e: any) {
        check("a11y", "A11Y-DOM", "FAIL", errText(e));
      }

      // ---- 7. Backup / restore / rollback (Auth) ---------------------
      try {
        const started = performance.now();
        const r = await authAction("wp06.verify.backupRestoreRollback", { confirm: "WP06_VERIFY_BACKUP_RESTORE_ROLLBACK", runId: WP06_BACKUP_RUN_ID }, token, 180_000);
        const elapsedMs = Math.round(performance.now() - started);
        if (r.json?.ok !== true) {
          const code = String(r.json?.error || r.json?.code || `http=${r.httpStatus}`);
          check("backup", "BACKUP-RESTORE-ROLLBACK",
            /unknown_action|unsupported|not.*found/i.test(code) ? "BLOCKED" : "FAIL",
            `backupRestoreRollback bị từ chối: ${code}`);
        } else {
          const ev = extractBackupEvidence(r.json);
          const checksum = ev.checksum === undefined ? "" : String(ev.checksum);
          passFail("backup", "BACKUP-RESTORE-ROLLBACK",
            Boolean(checksum) && ev.rtoMs !== undefined && ev.rpoMs !== undefined,
            `ok=true elapsedMs=${elapsedMs} checksum=${checksum ? `${checksum.slice(0, 16)}…` : "(missing)"} RTO=${ev.rtoMs ?? "(missing)"} RPO=${ev.rpoMs ?? "(missing)"} restored/verified=${ev.restored ?? "(not reported)"}`);
        }
      } catch (e: any) {
        check("backup", "BACKUP-RESTORE-ROLLBACK", "FAIL", errText(e));
      }
    } catch (e: any) {
      if (String(e?.message || e) !== "BLOCKED_PINNED_ENDPOINTS") {
        check("manifest", "VERIFIER-ERROR", "FAIL", errText(e));
      }
    } finally {
      const summary = summarizeWp06Checks(checks);
      for (const [group, g] of Object.entries(summary.groups)) {
        say(`GROUP ${group}: PASS=${g.pass} FAIL=${g.fail} BLOCKED=${g.blocked}`);
      }
      say(`WP06 LIVE VERIFIER ${summary.pass}/${summary.total} PASS, FAIL=${summary.fail}, BLOCKED=${summary.blocked} — verdict=${summary.verdict} (không DONE khi còn FAIL/BLOCKED)`);
      setEvidence({
        generatedAt: new Date().toISOString(),
        manifest, summary, checks,
        note: "Token/secret/full endpoint URL không nằm trong evidence. Golden chỉ PASS từ evidence riêng cùng HEAD; learner-RBAC/viewport-matrix/screen-reader là BLOCKED/UNVERIFIED cho đến khi chạy riêng theo đường ghi trong từng check.",
      });
      setRunning(false);
      runningRef.current = false;
    }
  };

  return (
    <main id="wp06-verifier" className="mx-auto max-w-3xl space-y-4 p-4" aria-label="Kiểm chứng live WP-06">
      <h1 className="text-xl font-extrabold">WP-06 — kiểm chứng live evidence (TEST)</h1>
      <p className="text-sm">
        Chỉ chạy khi bấm nút, trên Deploy Preview TEST đã xác minh với tài khoản quản lý.
        Seed phân trang và backup/restore/rollback ghi vào backend TEST; không chạm Production,
        không hiển thị token hay URL đầy đủ.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button id="wp06-run" loading={running} onClick={() => void run()}>
          Chạy kiểm chứng live WP-06
        </Button>
        <a
          id="wp06-golden-link"
          className="inline-flex min-h-11 min-w-11 items-center rounded-xl border px-4 text-sm font-bold underline"
          href={`${location.pathname}?wp04_ai_golden=1`}
        >
          Mở Golden-25 (?wp04_ai_golden=1)
        </a>
        <Button id="wp06-open-dialog" variant="secondary" onClick={() => setDialogOpen(true)}>
          Mở hộp thoại mẫu (a11y)
        </Button>
      </div>
      <section className="space-y-3" aria-label="Mẫu kiểm chứng khả năng tiếp cận">
        <img
          alt="Ảnh mẫu có văn bản thay thế cho kiểm chứng khả năng tiếp cận"
          width={44}
          height={44}
          src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Crect width='44' height='44' fill='%23a41919'/%3E%3C/svg%3E"
        />
        <Input id="wp06-sample-input" label="Trường mẫu có nhãn" placeholder="Nhập thử để kiểm tra nhãn" />
      </section>
      <ConfirmDialog
        open={dialogOpen}
        title="Hộp thoại mẫu WP-06"
        description="Mẫu kiểm chứng bàn phím: Escape phải đóng hộp thoại và trả focus về nút mở, không xác nhận thao tác nào."
        confirmLabel="Xác nhận mẫu"
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => { dialogResult.current = "confirmed"; setDialogOpen(false); }}
      />
      {log.length > 0 && (
        <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm" aria-live="polite">
          {log.join("\n")}
        </pre>
      )}
      {evidence && (
        <Button
          id="wp06-download-evidence"
          variant="secondary"
          onClick={() => {
            const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = "wp06-live-evidence.json";
            a.click();
            URL.revokeObjectURL(a.href);
          }}
        >
          Tải bằng chứng JSON
        </Button>
      )}
    </main>
  );
}
