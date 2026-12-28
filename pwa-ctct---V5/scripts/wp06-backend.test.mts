// WP-06 BE-01/BE-02 backend contract tests (static, no live calls).
// BE-01: every routed action in the TEST Apps Script and in the Production
// candidate calls a function defined in the same file; every action the
// frontend sends to the auth backend is routed in both files (exceptions
// listed with reasons); the Production candidate carries no TEST/staging
// identifiers, fixtures or hardcoded endpoints, and keeps its own
// Production environment configuration.
// BE-02: Kiểm tra / Thi thử original sources are NOT in this repo (owner
// must export them); only patches exist. Their idempotency/identity
// contract markers are pinned here so the patches cannot silently regress.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const TEST_GS = "docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs";
const PROD_GS = "docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs";

// ---------- Apps Script parsing helpers ----------
const definedFunctions = (src: string) =>
  new Set([...src.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)].map((m) => m[1]));

// Route map action(lowercase) -> handler function name, from:
//  - `action === 'x' ... return handler_(` dispatch lines (doGet/doPost/legacy)
//  - ORGANIZATION_ACTIONS_ list -> actionOrganization_
//  - PERSISTENCE_ACTIONS_ list -> handlePersistenceAction_
//  - analytics.* literals inside handleAnalyticsAction_
function routeMap(src: string): Map<string, string> {
  const routes = new Map<string, string>();
  for (const m of src.matchAll(/action\s*===\s*['"]([^'"]+)['"]/g)) {
    const seg = src.slice(m.index, m.index + 400);
    const call = seg.match(/return\s+(?:j\(\s*)?([A-Za-z_$][\w$]*)\s*\(/)
      || seg.match(/\b(action[A-Z][\w$]*)\s*\(/);
    const key = m[1].toLowerCase();
    if (call && !routes.has(key)) routes.set(key, call[1]);
    else if (!routes.has(key)) routes.set(key, "");
  }
  const listActions = (constName: string, handler: string) => {
    const m = src.match(new RegExp(`${constName}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
    if (!m) return;
    for (const a of m[1].matchAll(/'([^']+)'/g)) routes.set(a[1].toLowerCase(), handler);
  };
  listActions("ORGANIZATION_ACTIONS_", "actionOrganization_");
  listActions("PERSISTENCE_ACTIONS_", "handlePersistenceAction_");
  const analyticsBody = src.match(/function handleAnalyticsAction_[\s\S]*?\nfunction /)?.[0] || "";
  for (const a of analyticsBody.matchAll(/['"](analytics\.[a-z.]+)['"]/g))
    if (!routes.has(a[1])) routes.set(a[1], "handleAnalyticsAction_");
  return routes;
}

const healthActions = (src: string): string[] => {
  const m = src.match(/actions:\s*\[([\s\S]*?)\]\}/);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1].toLowerCase()) : [];
};

const functionBody = (src: string, name: string): string => {
  const i = src.indexOf(`function ${name}(`);
  if (i < 0) return "";
  const next = src.indexOf("\nfunction ", i + 1);
  return src.slice(i, next < 0 ? undefined : next);
};

for (const file of [TEST_GS, PROD_GS]) {
  const src = read(file);
  new vm.Script(src, { filename: file }); // parse-only
  const defined = definedFunctions(src);
  const routes = routeMap(src);
  ok(routes.size >= 100, `${file}: expected >=100 routed actions, got ${routes.size}`);
  // Every route calls a defined handler (organization/persistence/analytics
  // dispatchers included). Inline `return j({...})` routes resolve to j.
  for (const [action, handler] of routes) {
    ok(handler !== "", `${file}: route ${action} has no identifiable handler`);
    ok(defined.has(handler), `${file}: route ${action} -> ${handler} is not defined`);
  }
  // No call to an undefined *_ helper anywhere (typeof-guarded or not):
  // a missing handler must fail here, not silently degrade at runtime.
  const undefinedCalls = new Set<string>();
  for (const m of src.matchAll(/\b([A-Za-z_$][\w$]*_)\s*\(/g))
    if (!defined.has(m[1])) undefinedCalls.add(m[1]);
  ok(undefinedCalls.size === 0,
    `${file}: calls to undefined functions: ${[...undefinedCalls].join(", ")}`);
  // Health must not advertise actions that are not routed.
  for (const a of healthActions(src))
    ok(routes.has(a), `${file}: system.health advertises unrouted action ${a}`);
}

// Route parity TEST <-> Production candidate (BE-01).
const testRoutes = routeMap(read(TEST_GS));
const prodRoutes = routeMap(read(PROD_GS));
for (const a of testRoutes.keys())
  ok(prodRoutes.has(a), `Production candidate missing TEST route ${a}`);
for (const a of prodRoutes.keys())
  ok(testRoutes.has(a), `Production candidate has route ${a} absent from TEST`);

// ---------- Frontend action inventory ----------
function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(new URL(`../${dir}`, import.meta.url))) {
    const rel = join(dir, e);
    const abs = new URL(`../${rel}`, import.meta.url);
    if (statSync(abs).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(e)) out.push(rel);
  }
  return out;
}
const feActions = new Map<string, string>(); // action -> first file
const fePatterns = [
  /legacyRequest\(\s*["']([a-zA-Z0-9_.]+)["']/g,
  /callLegacyAction(?:<[^>]*>)?\(\s*["']([a-zA-Z0-9_.]+)["']/g,
  /\bcall\(\s*["']([a-zA-Z0-9_.]+)["']/g,
  /\brequestAction(?:Payload)?\(\s*["']([a-zA-Z0-9_.]+)["']/g,
  /["']((?:progress|quizAttempt|review|bookmark|analytics|persistence)\.[a-zA-Z.]+)["']/g,
  /["'](organization_[a-z_]+)["']/g,
  /action:\s*["'](submitResult|submit)["']/g,
  /actionUrl\(\s*["']([a-zA-Z]+)["']/g,
  /getJson\(\s*["']([a-zA-Z]+)["']/g,
  /getText\(\s*["']([a-zA-Z]+)["']/g,
];
// Only call sites: services + components (verifiers included). Static data
// files contain look-alike strings (e.g. review.html) that are not actions.
for (const file of [...walk("src/services"), ...walk("src/components")]) {
  const text = read(file);
  for (const re of fePatterns) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(text)); ) {
      const a = m[1].replace(/\.$/, "").toLowerCase();
      if (!feActions.has(a)) feActions.set(a, file);
    }
  }
}
// Dynamic concatenations in apiClient: "assessment_exam_" + approve|publish|
// archive and "centralized_" + transition|register|attendance|makeup.
for (const a of ["assessment_exam_approve", "assessment_exam_publish",
  "assessment_exam_archive", "centralized_transition", "centralized_register",
  "centralized_attendance", "centralized_makeup"])
  if (!feActions.has(a)) feActions.set(a, "src/services/apiClient.ts (dynamic)");

// Actions the frontend sends somewhere other than the auth Apps Script.
// Each exception names its real destination; anything else must be routed.
const FE_EXCEPTIONS: Record<string, string> = {
  materials: "cdsLegacyService -> VITE_LEGACY_MATERIALS_API_URL (legacy CDS endpoint, not auth backend)",
  searchpolicydocs: "cdsLegacyService -> VITE_LEGACY_POLICY_API_URL (legacy CDS endpoint; auth backend action is searchDocs)",
  "analytics.summary": "prefix only; concrete analytics.summary.* actions are routed",
  "analytics.events": "prefix only; concrete analytics.events.* actions are routed",
  "assessment_exam_": "dynamic prefix in apiClient; expanded to approve/publish/archive above",
  "centralized_": "dynamic prefix in apiClient; expanded to transition/register/attendance/makeup above",
};
for (const [action, file] of feActions) {
  if (FE_EXCEPTIONS[action]) continue;
  ok(prodRoutes.has(action),
    `frontend action ${action} (${file}) not routed in Production candidate`);
  ok(testRoutes.has(action),
    `frontend action ${action} (${file}) not routed in TEST Apps Script`);
}
for (const [action, reason] of Object.entries(FE_EXCEPTIONS))
  ok(reason.length > 20, `exception ${action} must carry a reason`);

// ---------- Production candidate hygiene ----------
const prod = read(PROD_GS);
for (const marker of ["testMarker", "PTKV3_AUTH_PHASE01_TEST",
  "V6_PRO_SHEET_API_REBUILT_STAGING", "CDS_BAI_GIANG_TEST",
  "LESSON_FILE_FOLDER_ID_TEST", "environment: 'test'",
  "script.google.com/macros", "wp03_verify", "wp04_verify", "wp05_verify"])
  ok(!prod.includes(marker), `Production candidate must not contain ${marker}`);
// Production environment configuration stays its own.
ok(prod.includes("SPREADSHEET_NAME: 'PTKV3_AUTH'"),
  "Production candidate keeps PTKV3_AUTH spreadsheet");
ok(prod.includes("LESSON_FILE_FOLDER_ID_PRODUCTION"),
  "Production candidate keeps Production lesson-folder pin");
ok(prod.includes("LESSON_FILE_ENV_='production'"),
  "Production candidate lesson-file environment is production");

// ai_verified_context + assessment_check_answer: handler exists in the
// Production candidate and is permission-guarded server-side (requireActor_
// on the caller's token; results scoped to the actor's own records).
for (const [action, handler] of [["ai_verified_context", "actionAiVerifiedContext_"],
  ["assessment_check_answer", "actionAssessmentCheckAnswer_"]] as const) {
  ok(prodRoutes.get(action) === handler, `${action} routes to ${handler}`);
  const body = functionBody(prod, handler);
  ok(body.length > 0, `${handler} defined in Production candidate`);
  ok(body.includes("requireActor_(body.token)"),
    `${handler} guards permission via requireActor_(body.token)`);
}
ok(functionBody(prod, "actionAiVerifiedContext_").includes("actor.id"),
  "ai_verified_context scopes data to the authenticated actor");

// Quality-domain parity gap kept explicit (not silently assumed): these
// record types are accepted by TEST but intentionally not yet ported to the
// Production candidate, because their write guards (register lock,
// inspection/resolution rules) live in the diverged qualityAssertWrite_.
// quality_record_upsert routes exist in both; owner decision needed before
// porting the types without their guards. Remove an entry here only when
// the type AND its guard land in the Production candidate.
const qualityTypes = (src: string) =>
  (src.match(/QUALITY_TYPES_ = \[([^\]]+)\]/)?.[1] || "")
    .split(",").map((s) => s.trim().replace(/'/g, "")).filter(Boolean);
const testTypes = qualityTypes(read(TEST_GS));
const prodTypes = qualityTypes(prod);
for (const t of ["interactive", "spaced_review"])
  ok(prodTypes.includes(t), `Production candidate accepts quality type ${t} (ported handlers write it)`);
for (const t of ["library", "scenario", "register", "inspection", "resolution_task"]) {
  ok(testTypes.includes(t), `TEST accepts quality type ${t}`);
  ok(!prodTypes.includes(t),
    `quality type ${t} documented as not-yet-ported; if ported with guards, update this exception`);
}

// ---------- BE-02: Kiểm tra / Thi thử patches, missing originals ----------
const readme = read("docs/apps-script/README.md");
ok((readme.match(/Thiếu source gốc/g) || []).length >= 2,
  "README records missing original source for both Kiểm tra and Thi thử (BE-02 BLOCKED)");
const officialPatch = read("docs/apps-script/KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs");
const mockPatch = read("docs/apps-script/THI_THU_LEADERBOARD_LLTT_PATCH.gs");
for (const [name, patch] of [["Kiểm tra", officialPatch], ["Thi thử", mockPatch]] as const) {
  new vm.Script(patch, { filename: name });
  ok(patch.includes("attempt_id_conflict"),
    `${name} patch: same attemptId with different bank/person is a conflict`);
  ok(patch.includes("duplicate"),
    `${name} patch: retry with same attemptId returns duplicate, no second row`);
  ok(patch.includes("idempotent:false") || patch.includes("idempotent: false"),
    `${name} patch: missing attemptId is explicitly non-idempotent`);
  ok(/KHÔNG có trong repo|không có trong repo/i.test(patch),
    `${name} patch states original source is not in this repo`);
}
ok(officialPatch.includes("bank_ended") || officialPatch.includes("bank_not_found"),
  "Kiểm tra patch keeps bank-open validation with the original project (owner export needed)");
ok(mockPatch.includes("handleMockLeaderboard_") && mockPatch.includes("handleMockMyResults_"),
  "Thi thử patch defines leaderboard/myResults handlers");
ok(mockPatch.includes("legacyRowsIncluded"),
  "Thi thử leaderboard counts legacy rows explicitly instead of mixing LLTT/DQTV");

console.log(`wp06-backend: ${n} checks PASS (FE actions=${feActions.size}, routes TEST=${testRoutes.size} PROD=${prodRoutes.size})`);
