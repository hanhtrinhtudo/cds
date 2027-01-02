import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cachedRead, invalidateReadCache } from "../src/utils/readCache";
import { buildUnifiedReport } from "../src/services/reportService";
import { reportLoadDisplay } from "../src/utils/reportLoad";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let checks = 0;
const ok = (value: unknown, label: string) => { assert.ok(value, label); checks++; };

// --- Người học: direct reads share one request and render from cache ---
let calls = 0;
const loader = async () => { calls++; await new Promise(r => setTimeout(r, 5)); return [{ id: calls }]; };
const [a, b] = await Promise.all([
  cachedRead("perf:test:reviews", 90_000, loader),
  cachedRead("perf:test:reviews", 90_000, loader),
]);
assert.deepEqual(a, b);
assert.equal(calls, 1, "concurrent tab mounts join one Apps Script request"); checks++;
const c = await cachedRead("perf:test:reviews", 90_000, loader);
assert.equal(calls, 1, "tab return within TTL does not reload"); checks++;
assert.deepEqual(c, a);
invalidateReadCache("perf:test:");
await cachedRead("perf:test:reviews", 90_000, loader);
assert.equal(calls, 2, "write invalidation forces a fresh read"); checks++;

const apiClient = read("src/services/apiClient.ts");
ok(apiClient.includes("freshMs: 120_000") && apiClient.includes("freshMs: 90_000"),
  "apiClient fresh window covers normal tab returns");
ok(apiClient.includes('cache?: "default" | "reload"') && apiClient.includes('cacheMode !== "reload"'),
  "explicit Làm mới bypasses read cache");
const app = read("src/App.tsx");
ok(app.includes("sourceInFlightRef") && app.includes("existingFlight"),
  "App joins in-flight sources instead of duplicate calls");
ok(app.includes("key={activeTab}") && !app.includes("key={`${activeTab}-${navigationSequence}`}"),
  "same-tab navigation does not remount the screen");
ok(!app.includes("void loadPublishedLessonTopics(bindSession(currentUser.id));\n      setActiveTab(tab);"),
  "hash change does not reload published lessons unconditionally");
const persistence = read("src/services/persistenceService.ts");
ok((persistence.match(/cachedRead\(/g) || []).length >= 4 && persistence.includes("invalidateReadCache"),
  "persistence progress/quiz/reviews/bookmarks cached, writes invalidate");
const exam = read("src/services/examService.ts");
ok(exam.includes("leaderboard:") && exam.includes("leaderboardExams") && exam.includes('invalidateReadCache("exam:")'),
  "leaderboard cached, submit invalidates");

// --- Báo cáo: progressive sections, no duplicate official query ---
const admin = read("src/components/AdminPanel.tsx");
ok(admin.includes("reportModuleCache") && admin.includes("120_000"),
  "report cache survives tab remount for 2 minutes");
ok(admin.includes("if (force) {") && admin.includes("examService.getAdminExamResults()"),
  "official results re-queried only on explicit Làm mới");
ok(admin.includes("getAssignmentReportAll") && admin.includes("centralizedSessionsAllCompact")
  && admin.includes("loadRemoteRecords({ compact: true, force })"),
  "report sources use one-scan compact endpoints");
ok(!admin.includes("if (!examHistoryGate.verified || !examListSettled)"),
  "non-official report sources no longer wait for exam-history gate");

const filters: any = { period: "30d", kind: "all" };
const partial = buildUnifiedReport({
  users: [], topics: [], exams: [], filters,
  analyticsEvents: [], assignmentItems: [], qualityRecords: [],
  centralizedSessions: [], assessmentAttempts: [], auditLogs: [],
  sources: {
    analytics: { state: "ok" }, assignments: { state: "loading" },
    quality: { state: "ok" }, centralized: { state: "loading" },
    official: { state: "loading" }, audit: { state: "loading" },
  },
});
const lesson = partial.sections.find(s => s.id === "lesson_quality")!;
assert.equal(lesson.state, "empty", "section with all sources ready publishes"); checks++;
const official = partial.sections.find(s => s.id === "official")!;
assert.equal(official.state, "loading", "section missing a source stays loading"); checks++;
assert.ok(official.metrics.every(m => m.value === null), "loading section shows no partial numbers"); checks++;
assert.equal(official.rows.length, 0); checks++;
const display = reportLoadDisplay({
  examHistoryState: { status: "success", data: [], updatedAt: new Date().toISOString() } as any,
  adminSourceConfirmed: false, reportLoading: true,
  hasConfirmedSnapshot: false, hasPartialSnapshot: true,
});
assert.equal(display.showNumbers, true, "ready sections show while others load"); checks++;
assert.equal(display.verified, false, "partial report is not final/exportable"); checks++;

// --- Backend: one-scan + lightweight modes in TEST and candidate ---
for (const file of ["docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs",
  "docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"]) {
  const backend = read(file);
  ok(backend.includes("payload.all === true") && backend.includes("complete: true") || backend.includes("complete: payload.all"),
    `${file}: analytics all-in-one-scan`);
  ok(backend.includes("body.includeCounts===false") && backend.includes("qualityCompactRecord_")
    && backend.includes("exactId") && backend.includes("exactFileId"),
    `${file}: quality exact/lightweight/compact`);
  ok(backend.includes("lastRow - count + 1") && backend.includes("truncated:lastRow - 1 > count"),
    `${file}: audit reads latest bounded rows, not first 1000`);
  ok(backend.includes("body.all===true") && backend.includes("body.compact===true"),
    `${file}: assignment/centralized all+compact`);
  ok(!backend.includes("try{requireMilitiaScope_(body.token);manager=true;}"),
    `${file}: quality/centralized no duplicate token re-auth`);
}
const analytics = read("src/services/analyticsService.ts");
ok((analytics.match(/all: true/g) || []).length >= 2 && analytics.includes("collectAnalyticsPages"),
  "analytics tries one-scan all, falls back to cursor on old backend");

// --- AI: exact approved record, durable cache, preload warm ---
const aiApi = read("netlify/functions/api.ts");
ok(aiApi.includes('types:["lesson","library","scenario"],includeCounts:false')
  && !aiApi.includes('"scenario","plan"'), "AI records lightweight, no obsolete plan");
ok(aiApi.includes("recordId") && aiApi.includes("quality/${cacheKey}")
  && aiApi.includes("fetchQualityRecords(event,preloadDeadline,preloadCtx)"),
  "AI exact record + Blobs cache + preload warm");
ok(aiApi.includes("boundedTimeout(deadline,9_000,2_500)"),
  "AI records timeout fits cold Apps Script within total deadline");

console.log(`PERF REGRESSION PASS ${checks}/${checks}`);
