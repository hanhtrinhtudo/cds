import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  accessibilityTreeProblems, aggregateAnalyticsEvents, buildStampProblems,
  contrastRatio, endpointPinned, extractBackupEvidence, findRemediationPair,
  focusOrderProblems, goldenEvidenceProblems, isWp06LearnerProbeGate,
  isWp06VerifierGate, learnerRbacEvidenceProblems, WP06_FOCUS_ORDER,
  probeRejectedNoLeak, redactWp06Text, summarizeWp06Checks,
  viewportFrameProblems, WP06_BACKEND_BUILD, WP06_BACKUP_RUN_ID,
  WP06_LEARNER_PROBES, WP06_PREVIEW_HOST, WP06_VIEWPORT_WIDTHS,
} from "../src/utils/wp06LiveVerifier.ts";

// WP-06 live-evidence verifier: static gate/secret/endpoint contract +
// pure-helper units. Live evidence itself only comes from clicking the
// verifier on Deploy Preview TEST; this test never calls a backend.
let n = 0;
const ok = (c: any, m: string) => { assert.ok(c, m); n++; };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const component = read("src/components/Wp06BrowserVerifier.tsx");
const util = read("src/utils/wp06LiveVerifier.ts");
const app = read("src/App.tsx");
const pkg = JSON.parse(read("package.json"));
const viteConfig = read("vite.config.ts");
const buildInfo = read("src/config/buildInfo.ts");

// --- Gate: exact host + wp06_verify=1 + verified preview + management ---
const gate = (over: any = {}) => isWp06VerifierGate({
  hostname: WP06_PREVIEW_HOST, search: "?wp06_verify=1",
  verifiedTestPreview: true, role: "admin", ...over,
});
ok(gate(), "gate opens on exact preview host + wp06_verify=1 + verified + admin");
ok(gate({ role: "political_officer" }), "gate opens for political_officer");
ok(!gate({ hostname: "cdspct.netlify.app" }), "gate closed on Production host");
ok(!gate({ hostname: "deploy-preview-5--cdspct.netlify.app" }), "gate closed on other preview");
ok(!gate({ search: "?wp06_verify=0" }) && !gate({ search: "" }), "gate closed without wp06_verify=1");
ok(!gate({ verifiedTestPreview: false }), "gate closed when build markers unverified");
ok(!gate({ role: "member" }) && !gate({ role: "" }) && !gate({ role: null }),
  "gate closed for learner/unknown role");
ok(app.includes('get("wp06_verify") === "1"') && app.includes("isVerifiedTestPreview()")
  && app.includes("Wp06BrowserVerifier") && app.includes("UserRole.MEMBER"),
  "App gate allows management or synthetic learner probe on verified Preview");
ok(component.includes("isWp06VerifierGate") && component.includes("Chỉ dùng trên Deploy Preview TEST"),
  "component re-checks the gate and fails closed");

// --- Pinned endpoints, no Production literal, no secret handling -------
ok(endpointPinned("https://x/exec", "https://x/exec"), "pinned endpoint matches exactly");
ok(!endpointPinned("https://y/exec", "https://x/exec"), "unpinned endpoint rejected");
ok(!endpointPinned("", "") && !endpointPinned("https://x/exec", ""),
  "empty pin fails closed");
for (const name of ["VERIFIED_TEST_BACKEND_URL", "VERIFIED_TEST_OFFICIAL_EXAM_URL",
  "VERIFIED_TEST_MOCK_EXAM_URL"]) {
  ok(component.includes(name), `component pins ${name}`);
}
ok(!/script\.google\.com\/macros/.test(component) && !/script\.google\.com\/macros/.test(util),
  "no Apps Script endpoint literal (TEST or Production) in verifier code");
ok(!/cdspct\.netlify\.app/.test(component.replaceAll(WP06_PREVIEW_HOST, "")),
  "no Production host reference besides the exact preview host");
ok(component.includes("apiClient.getAuthToken()"), "token comes from apiClient.getAuthToken");
ok(!/console\.(log|debug|info|warn|error)/.test(component), "verifier never console-logs");
ok(component.includes("redactWp06Text"), "log/evidence text is redacted");
const redacted = redactWp06Text(
  "token=abc123 https://script.google.com/macros/s/XYZ/exec secret: hunter2",
  ["abc123"]);
ok(!redacted.includes("abc123") && !redacted.includes("XYZ") && !redacted.includes("hunter2"),
  "redaction strips token, endpoint URL and secret values");

// --- Live probe contract is present, click-only -------------------------
for (const needle of ["wp06.verify.seedPagination", "WP06_VERIFY_PAGINATION", "adminListEventsAll", "adminListEventsPage",
  "getMyEventsAll", "pageSize: 500", 'range: "all"', "wp06-invalid-cursor",
  "analytics.events.adminlist", "adminResults", "wp06.verify.backupRestoreRollback", "WP06_VERIFY_BACKUP_RESTORE_ROLLBACK", "WP06_BACKUP_RUN_ID", "WP06_BACKEND_BUILD", "BUILD_INFO", "commitRef",
  "quality_records_list", "admin_assignment_report", "buildUnifiedReport",
  "buildReportExportRows", "resolveRemediationOutcome", "wp04_ai_golden=1",
  "wp06_learner_probe=1", "WP06_LEARNER_EVIDENCE_KEY", "wp06_frame=",
  "WP06_VIEWPORT_WIDTHS", "accessibilityTreeProblems", "NVDA/VoiceOver",
  "BLOCKED", "wp06-live-evidence.json"]) {
  ok(component.includes(needle), `verifier covers ${needle}`);
}
ok(!/useEffect/.test(component), "no auto-run on mount: live probes run only on click");
ok(component.includes("Wp06LearnerProbe") && component.includes("learnerRbacEvidenceProblems"),
  "learner RBAC uses separate synthetic-learner evidence, not simulation");
ok(component.includes("không hardcode attempt ID"), "remediation pair is found, not hardcoded");

// --- Pure helpers --------------------------------------------------------
const agg = aggregateAnalyticsEvents([
  { eventId: "e1", score: 8, status: "submitted", eventType: "QUIZ_SUBMIT" },
  { eventId: "e2", score: 0, status: "submitted", eventType: "QUIZ_SUBMIT" },
  { eventId: "e2", status: "viewed", eventType: "TAB_OPEN" },
  { eventId: "e3", score: "", status: "viewed", eventType: "TAB_OPEN" },
]);
ok(agg.count === 4 && agg.uniqueIds === 3 && agg.duplicateIds === 1, "aggregate ids/dupes");
ok(agg.scored === 2 && agg.scoreSum === 8 && agg.scoreAvg === 4, "aggregate scores (0 counts, empty does not)");
ok(agg.byStatus.submitted === 2 && agg.byType.TAB_OPEN === 2, "aggregate status/type histograms");

const pair = findRemediationPair([
  { attemptId: "a1", userId: "u1", score10: 0 },
  { attemptId: "a2", userId: "u1", score10: 10, baselineAttemptId: "a1" },
  { attemptId: "a3", userId: "u2", score10: 10, baselineAttemptId: "missing" },
]);
ok(pair?.baseline.attemptId === "a1" && pair?.retake.attemptId === "a2", "finds 0 -> 10 baseline-linked pair");
ok(findRemediationPair([{ attemptId: "a1", score: 0 },
  { attemptId: "a2", score: 10, baselineAttemptId: "a2" }]) === null,
  "self-linked retake is not a pair");
ok(findRemediationPair([{ attemptId: "a1", userId: "u1", score: 0 },
  { attemptId: "a2", userId: "u2", score: 10, baselineAttemptId: "a1" }]) === null,
  "cross-learner retake is not a pair");
ok(findRemediationPair([]) === null, "no attempts, no pair (no fabrication)");

ok(probeRejectedNoLeak({ ok: false, error: "forbidden" }), "rejected probe, no rows");
ok(!probeRejectedNoLeak({ ok: false, attempts: [{ attemptId: "x" }] }), "leaked attempts fail the probe");
ok(!probeRejectedNoLeak({ ok: true, items: [] }), "ok=true is not a rejection");
ok(!probeRejectedNoLeak(null), "missing payload is not a rejection proof");

ok(contrastRatio("#111827", "#ffffff") >= 4.5, "contrast helper: body text on surface");
ok(contrastRatio("#5f6b7d", "#ffffff") >= 4.5, "contrast helper: muted token on surface");

const backup = extractBackupEvidence({
  ok: true, data: { checksum: "abc123", rtoMs: 1200, rpoMs: 0, restored: true },
});
ok(backup.checksum === "abc123" && backup.rtoMs === 1200 && backup.rpoMs === 0
  && backup.restored === true, "backup evidence extraction (nested, RPO 0 kept)");
ok(extractBackupEvidence({ ok: true }).checksum === undefined,
  "missing checksum stays missing (FAIL upstream, not invented)");

const summary = summarizeWp06Checks([
  { group: "a", id: "1", status: "PASS", detail: "" },
  { group: "a", id: "2", status: "BLOCKED", detail: "" },
  { group: "b", id: "3", status: "PASS", detail: "" },
]);
ok(summary.verdict === "BLOCKED" && summary.pass === 2 && summary.blocked === 1,
  "summary never DONE/PASS while BLOCKED remains");
ok(summarizeWp06Checks([{ group: "a", id: "1", status: "FAIL", detail: "" }]).verdict === "FAIL",
  "summary FAIL beats BLOCKED");
ok(summarizeWp06Checks([{ group: "a", id: "1", status: "PASS", detail: "" }]).verdict === "PASS",
  "summary PASS only when everything passed");

// --- Build stamp: bundle/manifest match the exact HEAD built -----------
// Root cause of the 996295a live FAIL: no COMMIT_REF/appVersion was ever
// injected (appVersion missing) and the backend stamp hardcoded the old
// baseline 57f8f81, so the manifest could never match the final HEAD.
ok(buildStampProblems({
  commitRef: "996295a3bdd347cd3b4264775b0774088533d437",
  appVersion: "0.0.0+996295a",
  deployContext: "deploy-preview", backendIsolation: "verified-test",
}).length === 0, "valid stamp (full SHA + appVersion + verified-test) passes");
ok(buildStampProblems({
  commitRef: "", appVersion: "",
  deployContext: "deploy-preview", backendIsolation: "verified-test",
}).length === 2, "missing commitRef + appVersion are the two stamp problems");
ok(buildStampProblems({
  commitRef: "not-a-sha", appVersion: "1.0.0",
  deployContext: "production", backendIsolation: "",
}).length === 3, "bad SHA + production context + no isolation fail the stamp");
ok(WP06_BACKEND_BUILD === "WP06-live-evidence-v2" && WP06_BACKUP_RUN_ID === "wp06-live-evidence-v2",
  "backend stamp is a protocol version, not a commit SHA");
ok(!component.includes("57f8f81") && !util.includes("57f8f81"),
  "no stale baseline SHA hardcoded in verifier");
for (const gs of ["docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs",
  "docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs", "docs/apps-script/THI_THU_APPS_SCRIPT.gs"]) {
  const src = read(gs);
  ok(src.includes("WP06-live-evidence-v2") && !src.includes("57f8f81-live-evidence"),
    `${gs} reports the protocol stamp, not the old baseline`);
}
ok(viteConfig.includes("COMMIT_REF") && viteConfig.includes("GITHUB_SHA")
  && viteConfig.includes("__CDS_COMMIT_REF__") && viteConfig.includes("__CDS_APP_VERSION__")
  && viteConfig.includes("__CDS_DEPLOY_ID__"),
  "vite injects COMMIT_REF/GITHUB_SHA + appVersion + DEPLOY_ID at build time");
ok(buildInfo.includes("__CDS_COMMIT_REF__") && buildInfo.includes("BUILD_INFO"),
  "buildInfo exposes the injected stamp");
ok(component.includes("buildStampProblems") && component.includes("expectedBuild="),
  "verifier checks stamp + backend protocol build explicitly");

// --- Focus order: probe before disabling wp06-run (live c0e022f FAIL) ---
// Root cause: a11y probe ran mid-run while Button loading disabled
// wp06-run, so tabbables=3 first=(none). Fix probes + traverses focus
// before setRunning(true); assertion is stricter (exact sequence).
const desc = (ids: string[], over: any = {}) =>
  ids.map(id => ({ id, tabIndex: 0, disabled: false, visible: true, ...over }));
ok(focusOrderProblems(desc([...WP06_FOCUS_ORDER]), [...WP06_FOCUS_ORDER]).length === 0,
  "exact DOM sequence + real traversal passes");
ok(focusOrderProblems(desc(["(none)", "wp06-open-dialog", "wp06-sample-input"]),
  ["(none)", "wp06-open-dialog", "wp06-sample-input"]).length > 0,
  "live c0e022f shape (run disabled/excluded, first none) still FAILS");
ok(focusOrderProblems(desc([...WP06_FOCUS_ORDER], { tabIndex: 1 }), [...WP06_FOCUS_ORDER]).length > 0,
  "positive tabindex fails");
ok(focusOrderProblems(desc([...WP06_FOCUS_ORDER]), [...WP06_FOCUS_ORDER].reverse()).length > 0,
  "traversal not in DOM order fails");
ok(component.indexOf("focusOrderProblems(focusDescriptors")
    < component.indexOf("setRunning(true)", component.indexOf("export default function Wp06BrowserVerifier")),
  "focus probe runs before setRunning(true) disables wp06-run");
for (const id of WP06_FOCUS_ORDER)
  ok(component.includes(`id="${id}"`), `verifier control id ${id} in DOM order source`);
ok(component.indexOf('id="wp06-run"') < component.indexOf('id="wp06-golden-link"')
  && component.indexOf('id="wp06-golden-link"') < component.indexOf('id="wp06-open-dialog"')
  && component.indexOf('id="wp06-open-dialog"') < component.indexOf('id="wp06-sample-input"'),
  "JSX DOM order is run > golden link > dialog > sample input");
ok(!/tabIndex=\{[1-9]|tabindex="[1-9]/.test(app),
  "Admin/learner shell (App.tsx) has no positive tabindex");

// --- Golden evidence joins verdict only same-build/fresh/25-25 --------
const goldenOk = {
  result: "WP04 AI GOLDEN25 PASS", generatedAt: new Date(1_700_000_000_000).toISOString(),
  commitRef: "c0e022f884f87e5e893b9755e3f8a4a3f82cf8cb",
  environment: "Deploy Preview TEST / V6_PRO_SHEET_API_REBUILT_STAGING",
  setupChecks: [{ id: "ENV", status: "PASS" }],
  summary: { pass: 25, fail: 0, blocked: 0, total: 25, overall: "PASS",
    groups: { security: { pass: 5, total: 5 } } },
};
ok(goldenEvidenceProblems(goldenOk, goldenOk.commitRef, 1_700_000_060_000).length === 0,
  "same-HEAD fresh Golden 25/25 security 5/5 accepted");
ok(goldenEvidenceProblems(null, goldenOk.commitRef).length > 0,
  "missing Golden evidence stays BLOCKED");
ok(goldenEvidenceProblems(goldenOk, "996295a3bdd347cd3b4264775b0774088533d437", 1_700_000_060_000).length > 0,
  "other-build Golden evidence rejected");
ok(goldenEvidenceProblems(goldenOk, goldenOk.commitRef, 1_700_000_000_000 + 3 * 3600_000).length > 0,
  "stale Golden evidence rejected");
ok(goldenEvidenceProblems({ ...goldenOk, summary: { ...goldenOk.summary, pass: 24 } },
  goldenOk.commitRef, 1_700_000_060_000).length > 0,
  "24/25 Golden evidence rejected");
const goldenComponent = read("src/components/Wp04AiGoldenVerifier.tsx");
ok(goldenComponent.includes("commitRef: BUILD_INFO.commitRef")
  && component.includes("goldenEvidenceProblems(goldenEvidence, BUILD_INFO.commitRef)"),
  "Golden verifier stamps commitRef; WP-06 validates it");
for (const route of ["wp06_learner_probe=1", "NVDA/VoiceOver", "Người học synthetic", "accessibility-tree equivalent"])
  ok(component.includes(route), `closure route recorded: ${route}`);

// --- Learner RBAC / viewport matrix / accessibility tree closure -------
ok(isWp06LearnerProbeGate({ hostname: WP06_PREVIEW_HOST,
  search: "?wp06_verify=1&wp06_learner_probe=1", verifiedTestPreview: true, role: "member" }),
  "learner probe gate opens only member + exact Preview + probe flag");
ok(!isWp06LearnerProbeGate({ hostname: WP06_PREVIEW_HOST,
  search: "?wp06_verify=1&wp06_learner_probe=1", verifiedTestPreview: true, role: "admin" }),
  "learner probe gate closed for admin (no simulated learner)");
ok(!isWp06LearnerProbeGate({ hostname: "cdspct.netlify.app",
  search: "?wp06_verify=1&wp06_learner_probe=1", verifiedTestPreview: true, role: "member" }),
  "learner probe gate closed on Production");
const learnerOk = {
  result: "WP06 LEARNER RBAC PASS", generatedAt: new Date(1_700_000_000_000).toISOString(),
  commitRef: "dd74f9d000000000000000000000000000000000", role: "member",
  environment: "Deploy Preview TEST",
  probes: WP06_LEARNER_PROBES.map(id => ({ id, denied: true, leakedRows: 0 })),
};
ok(learnerRbacEvidenceProblems(learnerOk, learnerOk.commitRef, 1_700_000_060_000).length === 0,
  "same-build fresh learner evidence, all probes denied/no leak, accepted");
ok(learnerRbacEvidenceProblems(null, learnerOk.commitRef).length > 0,
  "missing learner evidence stays BLOCKED");
ok(learnerRbacEvidenceProblems({ ...learnerOk, probes: learnerOk.probes.map((p, i) =>
  i === 0 ? { ...p, denied: false, leakedRows: 1 } : p) },
  learnerOk.commitRef, 1_700_000_060_000).length > 0,
  "allowed/leaking learner probe rejected");
ok(learnerRbacEvidenceProblems(learnerOk, "c0e022f884f87e5e893b9755e3f8a4a3f82cf8cb", 1_700_000_060_000).length > 0,
  "other-build learner evidence rejected");
const frames = WP06_VIEWPORT_WIDTHS.map(width => ({
  width, innerWidth: width, scrollWidth: width, controls: 10, smallTouch: 0,
  unnamed: 0, fields: 1, fieldsNoLabel: 0, focusable: 10, focusOk: true,
  renderedTextLength: 200,
}));
ok(viewportFrameProblems(frames).length === 0, "all 7 exact viewport frames pass");
ok(viewportFrameProblems(frames.slice(1)).length > 0, "missing 360 frame fails matrix");
ok(viewportFrameProblems(frames.map(f => f.width === 390 ? { ...f, scrollWidth: 430 } : f)).length > 0,
  "horizontal overflow at 390 fails matrix");
ok(viewportFrameProblems(frames.map(f => f.width === 768 ? { ...f, smallTouch: 1, unnamed: 1 } : f)).length > 0,
  "small/unnamed controls fail matrix");
const tree = [
  { tag: "header", role: "banner", name: "Đầu trang", landmark: "banner" },
  { tag: "nav", role: "navigation", name: "Điều hướng", landmark: "navigation" },
  { tag: "main", role: "main", name: "Nội dung", landmark: "main" },
  { tag: "h1", role: "heading", name: "Trang chủ", level: 1 },
  { tag: "h2", role: "heading", name: "Nhiệm vụ", level: 2 },
  { tag: "button", role: "button", name: "Bắt đầu", focusable: true, tabIndex: 0, id: "start" },
  { tag: "input", role: "textbox", name: "Tìm kiếm", labelled: true, focusable: true, tabIndex: 0, id: "q" },
  { tag: "img", role: "img", name: "Minh họa", alt: "Minh họa" },
  { tag: "div", role: "status", name: "Đã tải", live: "polite" },
];
ok(accessibilityTreeProblems(tree).length === 0, "semantic tree landmarks/headings/names/live passes");
ok(accessibilityTreeProblems(tree.filter(n => n.landmark !== "navigation")).length > 0,
  "missing navigation landmark fails tree");
ok(accessibilityTreeProblems(tree.map(n => n.tag === "button" ? { ...n, name: "" } : n)).length > 0,
  "unnamed button fails tree");
ok(accessibilityTreeProblems([...tree, { tag: "h4", role: "heading", name: "Sâu", level: 4 }]).length > 0,
  "heading skip fails tree");

// --- Package wiring ------------------------------------------------------
ok(pkg.scripts["test:wp06:live-verifier"] === "tsx scripts/wp06-live-verifier.test.mts",
  "package script test:wp06:live-verifier");
ok(pkg.scripts["test:wp06"].includes("test:wp06:live-verifier"),
  "test:wp06 includes the live-verifier test");

// --- Live FAIL 6e86a78: viewport border / small touch / h1 / live region --
const css = read("src/index.css");
const adminShell = read("src/components/admin/AdminCommandShell.tsx");
ok(component.includes("border:0;outline:1px solid")
  && !component.includes("border:1px solid #94a3b8"),
  "viewport iframe has no border eating 2px of innerWidth");
ok(component.includes("#auth-container, #app-loading-screen")
  && component.includes("shellReady"),
  "viewport matrix waits for authenticated shell, not Auth/loading transient");
ok(component.includes("smallTouchDetails") && component.includes("h1Texts")
  && component.includes("liveRegions"),
  "evidence names small controls, h1 texts and live regions");
ok(!adminShell.includes('<AppHeading level="h1" variant="title"')
  && adminShell.includes('role="status" aria-live="polite"'),
  "admin brand is not a second h1; persistent live region present");
ok(!app.includes('<AppHeading level="h1" variant="title"')
  && app.includes('Màn hình hiện tại:'),
  "learner brand is not a second h1; persistent live region present");
ok(css.includes("#admin-command-shell :where(button")
  && css.includes("#app-root-shell :where(button")
  && css.includes("min-height: 44px;\n  min-width: 44px;")
  && !css.includes("button{min-height:40px}"),
  "admin/learner/auth controls have 44x44 touch target floor");
ok(viewportFrameProblems(frames.map(f => ({ ...f, innerWidth: f.width - 2 }))).length > 0,
  "innerWidth 2px short still fails (assertion not relaxed)");
ok(accessibilityTreeProblems([...tree,
  { tag: "h1", role: "heading", name: "Thương hiệu", level: 1 }]).length > 0,
  "second h1 still fails tree audit");
ok(accessibilityTreeProblems(tree.filter(n2 => n2.role !== "status")).length > 0,
  "missing live region still fails tree audit");

// --- Live FAIL 7a12cf2: 670px viewport, scrollWidth 910 -----------------
// Long unbroken evidence strings (probes=auth:...,...) in a pre-wrap log
// do not break without overflow-wrap:anywhere and pushed the page wide.
ok(component.includes("[overflow-wrap:anywhere]")
  && component.includes('id="wp06-verifier" className="mx-auto w-full min-w-0 max-w-3xl')
  && component.includes('id="wp06-viewport-frames" className="max-w-full min-w-0 overflow-auto"'),
  "verifier log wraps unbroken evidence strings; shell/frame host shrinkable");
ok(css.includes("#wp06-verifier :where(pre, code)")
  && css.includes("overflow-wrap: anywhere;")
  && css.includes("@media (max-width: 1023px)")
  && css.includes("#admin-command-shell :where(.flex, .grid) > *")
  && !/overflow-x:\s*hidden/.test(css),
  "670px/tablet CSS wraps log text and shrinks flex/grid children, no overflow masking");
ok(component.includes("horizontalOffenders") && component.includes("offenders=[")
  && component.includes("overflowOffenders: horizontalOffenders(doc2)"),
  "evidence names horizontal-overflow offender elements on page and viewport frames");
const overflowProblems = viewportFrameProblems(frames.map(f => f.width === 768
  ? { ...f, scrollWidth: 910, overflowOffenders: [{ descriptor: "pre.log", left: 16, right: 654, clientWidth: 638, scrollWidth: 910 }] }
  : f));
ok(overflowProblems.some(x => x.includes("768:overflow=910>768") && x.includes("pre.log")),
  "overflow frame still FAILs and names the offender element");

// --- Live FAIL 64b9010: mobile header buttons compressed to 43x52 ------
// The <=1023px overflow rule (min-width:0 on flex/grid children, ID
// specificity) overrode the earlier 44px floor for the Admin header
// icon buttons, so flex shrink squeezed them below 44px wide at
// 360/390/430 despite min-w-11/border-box. The floor must be reasserted
// after that rule, and header action clusters must not shrink.
const shrinkRuleAt = css.indexOf("#admin-command-shell :where(.flex, .grid) > *");
const touchFloorAt = css.indexOf("WP-06 live FAIL 64b9010");
ok(shrinkRuleAt >= 0 && touchFloorAt > shrinkRuleAt
  && css.slice(touchFloorAt).includes("box-sizing: border-box;")
  && css.slice(touchFloorAt).includes("min-height: 44px;\n  min-width: 44px;")
  && css.slice(touchFloorAt).includes("#admin-command-shell :where(button")
  && css.slice(touchFloorAt).includes("#app-root-shell :where(button")
  && css.slice(touchFloorAt).includes(".auth-shell :where(button"),
  "44x44 touch floor reasserted after <=1023px flex/grid shrink rule");
ok(css.slice(touchFloorAt).includes("#admin-command-topbar .admin-top-actions > button")
  && css.slice(touchFloorAt).includes(".app-top-actions > button")
  && css.slice(touchFloorAt).includes("flex-shrink: 0;"),
  "Admin/learner header action buttons cannot flex-shrink below 44px");
ok(adminShell.includes('className="admin-top-actions flex shrink-0')
  && adminShell.includes('className="w-11 min-w-11 shrink-0 !px-0 lg:w-auto')
  && adminShell.includes('className="w-11 min-w-11 shrink-0 !px-0 sm:w-auto'),
  "preview-learner and logout header buttons stay 44px icon-only until labels fit");
ok(viewportFrameProblems(frames.map(f => [360, 390, 430].includes(f.width)
  ? { ...f, smallTouch: 2, smallTouchDetails: ["Xem trước giao diện người học 43x52", "Đăng xuất 43x52"] }
  : f)).length > 0,
  "43px-wide header buttons at 360/390/430 still FAIL matrix (assertion not relaxed)");

// Live timeout c8d3bc5: seed progress + one idempotent retry, full 650 kept.
ok(component.includes("SEED-PAGINATION attempt=${attempt}/2")
  && component.includes("thử lại cùng thao tác idempotent, không hạ tiêu chí 650 dòng")
  && component.includes("seeded >= 650")
  && component.includes("fastPath=${body?.fastPath === true}")
  && !component.includes('authAction("wp06.verify.seedPagination", { confirm: "WP06_VERIFY_PAGINATION" }, token, 120_000)'),
  "seed timeout retries idempotently with progress and keeps 650 criterion");
ok(component.includes("ADMINLIST: lấy từng trang 500")
  && component.includes("MINE-AND-ADMIN-USERID: lấy đủ trang"),
  "pagination fetch stages report progress");

console.log(`wp06-live-verifier: ${n} checks PASS`);
