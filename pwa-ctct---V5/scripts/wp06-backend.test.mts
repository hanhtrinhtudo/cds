// WP-06 BE-01/BE-02 backend contract tests (static, no live calls).
// BE-01: every routed action in the TEST Apps Script and in the Production
// candidate calls a function defined in the same file; every action the
// frontend sends to the auth backend is routed in both files (exceptions
// listed with reasons); the Production candidate carries no TEST/staging
// identifiers, fixtures or hardcoded endpoints, and keeps its own
// Production environment configuration. FIX-01: the five quality record
// types (library/scenario/register/inspection) are ported with their guards
// and exercised below; plan/resolution_task remain schema/migration-only
// historical types whose normal writes are FEATURE_REMOVED.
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
// TEST-only WP-06 live-evidence verify actions must NOT be ported to the
// Production candidate (fail-closed TEST tooling); parity applies to all
// other routes.
const TEST_ONLY_ROUTES = new Set([
  "wp06.verify.seedpagination", "wp06.verify.backuprestorerollback", "wp06.verify.realbackuprestore",
]);
for (const a of testRoutes.keys()) {
  if (TEST_ONLY_ROUTES.has(a)) continue;
  ok(prodRoutes.has(a), `Production candidate missing TEST route ${a}`);
}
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
  ok(body.includes("requireActor_(body.token)")||body.includes("aiVerifiedActor_(ss,body.token)"),
    `${handler} guards permission via authenticated actor`);
}
ok(functionBody(prod, "actionAiVerifiedContext_").includes("actor.id"),
  "ai_verified_context scopes data to the authenticated actor");
// Live 9334e37: minimal đã deploy nhưng vẫn timeout vì requireActor_ kéo
// ensureTables_ và qbAttemptRows_/assessmentExamRows_ quét toàn bộ
// attempts/exams gồm SnapshotJSON. Fast path minimal-v3 phải tìm theo cột
// khóa, không ensure/ghi header, không quét snapshot trên critical path.
for (const [label, src] of [["TEST", read(TEST_GS)], ["Production candidate", prod]] as const) {
  const verifiedBody = functionBody(src, "actionAiVerifiedContext_");
  ok(verifiedBody.includes("aiVerifiedActor_(ss,body.token)"), `${label} ai_verified_context uses fast actor lookup`);
  ok(verifiedBody.includes("aiVerifiedActiveOfficialExam_(ss,actor.id)"), `${label} ai_verified_context uses indexed exam lookup`);
  ok(verifiedBody.includes("verifiedContextVersion:'minimal-v3'"), `${label} ai_verified_context exposes minimal-v3 marker`);
  ok(!verifiedBody.includes("qbAttemptRows_()"), `${label} ai_verified_context does not scan all attempts/snapshots`);
  ok(!verifiedBody.includes("assessmentExamRows_()"), `${label} ai_verified_context does not scan all exams`);
  ok(src.includes("createTextFinder(wanted).matchEntireCell(true)"), `${label} verified lookup uses TextFinder key columns`);
  ok(verifiedBody.includes("aiVerifiedCachedActor_(body.token)")&&src.includes("CacheService.getScriptCache()"), `${label} verified actor/exam cached across cold instances`);
  ok(src.includes("actionAiDocumentIndexGet_")&&src.includes("actionAiDocumentIndexPut_")&&src.includes("aiCatalogVerifiedRow_"), `${label} durable document index catalog-verified server-side`);
}

// Quality-domain parity (WP-06 FIX-01): library/scenario/register/inspection
// are ported to the Production candidate WITH their guards, not just the
// allowlist. plan/resolution_task stay in schema/fields/transitions only so
// historical records can be migrated/read; normal writes are blocked.
// Contract checks pin the types,
// fields, statuses, transitions, creation statuses and helper functions;
// the vm harness below then executes the Production candidate source
// against an isolated in-memory Sheets fake (no live calls, no real data)
// and drives create/edit/RBAC/org-scope/version-conflict/locked-period
// behaviour for the active types plus historical plan/resolution through
// the real doPost route.
// Locked-period semantics are the accepted guard semantics: the lock
// freezes period-bearing writes for the whole unit-period (register,
// assessment, recognition, effectiveness, completed remediation, official
// submit). Library/scenario carry no reporting period and
// inspection dossiers are the deliberate exception (an appeal/retest/
// phúc tra for a locked period may be processed; it never rewrites the
// locked register).
const qualityTypes = (src: string) =>
  (src.match(/QUALITY_TYPES_ = \[([^\]]+)\]/)?.[1] || "")
    .split(",").map((s) => s.trim().replace(/'/g, "")).filter(Boolean);
const testTypes = qualityTypes(read(TEST_GS));
const prodTypes = qualityTypes(prod);
ok(JSON.stringify([...prodTypes].sort()) === JSON.stringify([...testTypes].sort()),
  `quality types parity TEST=${testTypes} PROD=${prodTypes}`);
for (const t of ["library", "scenario", "register", "inspection", "resolution_task"]) {
  ok(prodTypes.includes(t), `Production candidate accepts quality type ${t}`);
  ok(prod.includes(`${t}:[`), `Production candidate defines QUALITY_FIELDS for ${t}`);
  ok(new RegExp(`${t}:\\{`).test(prod), `Production candidate defines transitions for ${t}`);
}
for (const fn of ["registerPeriodOk_", "registerClassify_", "registerScoreOf_",
  "registerAttemptPeriod_", "registerIsOfficial_", "registerAttemptKeys_",
  "registerResolveSource_", "registerRefsOf_", "registerLockedPeriods_",
  "registerAssertPeriodOpen_", "resolutionFold_", "resolutionAudience_",
  "resolutionEvidenceSufficient_", "resolutionStats_", "qualityCounts_"])
  ok(definedFunctions(prod).has(fn), `Production candidate defines dependency ${fn}`);
const guardBody = functionBody(prod, "qualityAssertWrite_");
for (const marker of ["'library','scenario','register','inspection'",
  "next.type==='register'", "next.type==='inspection'",
  "next.type==='resolution_task'", "FEATURE_REMOVED", "['plan','resolution_task']",
  "REGISTER_LOCKED", "PUBLISHED_IMMUTABLE",
  "INSPECTION_SOURCE_MISMATCH", "RESOLUTION_SCOPE", "LIBRARY_INCOMPLETE",
  "SCENARIO_INCOMPLETE", "registerAssertPeriodOpen_(allRows,next.unit,period)"])
  ok(guardBody.includes(marker), `qualityAssertWrite_ guard contains ${marker}`);
ok(functionBody(prod, "qualityUpsert_").includes("VERSION_CONFLICT"),
  "qualityUpsert_ keeps optimistic version conflict");
ok(functionBody(prod, "qbSubmitCore_").includes("registerAssertPeriodOpen_"),
  "official submit respects the locked register period");
ok(functionBody(prod, "actionQualityRollback_").includes("REGISTER_LOCKED"),
  "migration rollback refuses a locked register period");
ok(prod.includes("'isPartyMember'") && prod.includes("get('isPartyMember')"),
  "isPartyMember column is read for historical resolution migration checks");
for (const marker of ["fixture", "staging"])
  ok(!prod.toLowerCase().includes(marker), `Production candidate must not contain ${marker}`);

// ---------- Runtime harness: isolated copy of the Production candidate ----------
{
  class FakeRange {
    constructor(private sheet: any, private row: number, private col: number,
      private numRows: number, private numCols: number) {}
    getValues() {
      return Array.from({ length: this.numRows }, (_, r) =>
        Array.from({ length: this.numCols }, (_, c) =>
          this.sheet.values[this.row - 1 + r]?.[this.col - 1 + c] ?? ""));
    }
    getDisplayValues() { return this.getValues().map((row: any[]) => row.map((v: any) => String(v ?? ""))); }
    setValues(values: any[][]) {
      values.forEach((row, r) => row.forEach((value, c) => {
        const ri = this.row - 1 + r, ci = this.col - 1 + c;
        while (this.sheet.values.length <= ri) this.sheet.values.push([]);
        this.sheet.values[ri][ci] = value;
      }));
      return this;
    }
    setValue(value: any) { return this.setValues([[value]]); }
    createTextFinder(text: string) {
      const sheet = this.sheet, col = this.col, startRow = this.row;
      return {
        matchEntireCell() { return this; },
        findNext() {
          for (let r = startRow - 1; r < sheet.values.length; r++)
            if (String(sheet.values[r]?.[col - 1] ?? "") === text)
              return { getRow: () => r + 1 };
          return null;
        },
      };
    }
  }
  class FakeSheet {
    values: any[][] = [];
    constructor(public name: string) {}
    getLastRow() {
      let last = this.values.length;
      while (last > 0 && !(this.values[last - 1] || []).some((v: any) => v !== "" && v != null)) last--;
      return last;
    }
    getLastColumn() {
      return this.values.reduce((max, row) => {
        let last = row.length;
        while (last > 0 && (row[last - 1] === "" || row[last - 1] == null)) last--;
        return Math.max(max, last);
      }, 0);
    }
    getRange(row: number, col: number, numRows = 1, numCols = 1) {
      return new FakeRange(this, row, col, numRows, numCols);
    }
    getDataRange() {
      return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
    }
    appendRow(row: any[]) { this.values.push([...row]); return this; }
    setFrozenRows() { return this; }
  }
  const sheets = new Map<string, FakeSheet>();
  const ss = {
    getSheetByName: (name: string) => sheets.get(name) || null,
    insertSheet: (name: string) => { const s = new FakeSheet(name); sheets.set(name, s); return s; },
    getId: () => "isolated-copy", rename: () => {},
  };
  const seed = (name: string, headers: string[], rows: Record<string, any>[] = []) => {
    const sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    for (const row of rows) sheet.appendRow(headers.map((h) => row[h] ?? ""));
    return sheet;
  };
  const YT = "Ban CHQS xã Yên Thế", HCKT = "Phòng HC-KT";
  const userHeaders = ["ID", "Họ và tên", "Tài khoản", "Đơn vị", "Vai trò", "Trạng thái",
    "Mật khẩu (băm)", "Muối", "Ngày tạo", "Cập nhật", "email", "phone", "birthYear",
    "villageId", "villageName", "militiaCategory", "forceStatus", "position",
    "joinedForceAt", "note", "mustChangePassword", "passwordChangedAt",
    "managementScopes", "forceHistory", "activationStatus", "handoverConfirmedAt",
    "handoverConfirmedBy", "activationExpiresAt", "activationCodeHash",
    "activationCodeSalt", "isPartyMember"];
  const mkUser = (id: string, unit: string, role: string, extra: any = {}) => ({
    ID: id, "Họ và tên": `Người ${id}`, "Tài khoản": id, "Đơn vị": unit,
    "Vai trò": role, "Trạng thái": "active", "Ngày tạo": "2026-12-01T00:00:00.000Z",
    "Cập nhật": "2026-12-01T00:00:00.000Z", mustChangePassword: false,
    managementScopes: "[]", forceHistory: "[]", ...extra,
  });
  seed("Người dùng", userHeaders, [
    mkUser("admin1", YT, "admin"),
    mkUser("po1", YT, "political_officer"),
    mkUser("inst1", YT, "instructor"),
    mkUser("learner1", YT, "member", { isPartyMember: true, position: "Đảng viên" }),
    mkUser("learner2", YT, "member", { isPartyMember: false, position: "Chiến sĩ" }),
    mkUser("hcktPo", HCKT, "political_officer"),
    mkUser("hckt1", HCKT, "member", { isPartyMember: true, position: "Đảng viên" }),
    mkUser("hckt2", HCKT, "member", { isPartyMember: true, position: "Đảng viên" }),
  ]);
  seed("Phiên đăng nhập", ["Token", "UserID", "Hết hạn", "IP", "UA", "Tạo lúc"],
    ["admin1", "po1", "inst1", "learner1", "learner2", "hcktPo", "hckt1", "hckt2"]
      .map((id) => ({ Token: `tok-${id}`, UserID: id, "Hết hạn": "2999-01-01T00:00:00.000Z" })));
  seed("Nhật ký hành vi", ["Thời điểm", "UserID", "Tài khoản", "Sự kiện", "Chi tiết JSON", "IP", "UA"]);
  const resultHeaders = ["ResultID", "AttemptID", "ExamID", "UserID", "AssessmentType",
    "Score", "Correct", "Wrong", "Skip", "Total", "Classification", "AnswersJSON",
    "SubmittedAt", "GradedByBackend", "QuestionIDsJSON", "SnapshotJSON",
    "RemediationAssignmentID", "BaselineAttemptID"];
  const resultsSheet = seed("assessment_results", resultHeaders, [
    { ResultID: "res-y1", AttemptID: "att-y1", ExamID: "exam1", UserID: "learner1",
      AssessmentType: "official", Score: 8, Classification: "Giỏi",
      SubmittedAt: "2026-12-10T08:00:00.000Z", GradedByBackend: true },
    { ResultID: "res-mock", AttemptID: "att-mock", ExamID: "exam1", UserID: "learner2",
      AssessmentType: "mock", Score: 9, Classification: "Giỏi",
      SubmittedAt: "2026-12-10T08:00:00.000Z", GradedByBackend: true },
    { ResultID: "res-h1", AttemptID: "att-h1", ExamID: "exam1", UserID: "hckt1",
      AssessmentType: "official", Score: 9, Classification: "Giỏi",
      SubmittedAt: "2026-12-10T08:00:00.000Z", GradedByBackend: true },
    { ResultID: "res-h2", AttemptID: "att-h2", ExamID: "exam1", UserID: "hckt2",
      AssessmentType: "official", Score: 7, Classification: "Khá",
      SubmittedAt: "2026-12-11T08:00:00.000Z", GradedByBackend: true },
  ]);
  const properties = new Map([["SS_ID", "isolated-copy"]]);
  const { createHash, randomUUID } = await import("node:crypto");
  const context: any = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k: string) => properties.get(k) || null,
      setProperty: (k: string, v: string) => properties.set(k, v),
    }) },
    SpreadsheetApp: { openById: () => ss, open: () => ss, create: () => ss, flush: () => {} },
    DriveApp: {
      getFilesByName: () => ({ hasNext: () => false, next: () => null }),
      getFileById: () => { throw new Error("not used"); },
      getFolderById: () => { throw new Error("not used"); },
      createFolder: () => { throw new Error("not used"); },
    },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => ({
        text, setMimeType() { return this; }, getContent() { return this.text; },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
      computeDigest: (_algo: string, text: string) =>
        [...createHash("sha256").update(String(text)).digest()],
      getUuid: () => randomUUID(),
      formatDate: () => "20261228-000000",
      base64Decode: (s: string) => [...Buffer.from(s, "base64")],
      base64Encode: (bytes: number[]) => Buffer.from(bytes).toString("base64"),
      newBlob: () => ({}),
    },
    Session: { getScriptTimeZone: () => "Asia/Ho_Chi_Minh" },
    Logger: { log: () => {} },
  };
  vm.createContext(context);
  vm.runInContext(prod, context, { filename: PROD_GS });
  const call = (action: string, user: string, payload: any = {}) => {
    const out = context.doPost({
      parameter: {},
      postData: { contents: JSON.stringify({ action, token: `tok-${user}`, ...payload }) },
    });
    return JSON.parse(out.getContent());
  };
  const upsert = (user: string, record: any, expectedVersion?: number) =>
    call("quality_record_upsert", user, { record, expectedVersion });
  const mustOk = (res: any, msg: string) => { ok(res.ok === true, `${msg}: ${JSON.stringify(res)}`); return res; };
  const mustFail = (res: any, code: string, msg: string) =>
    ok(res.ok === false && String(res.error || "").includes(code),
      `${msg}: expected ${code}, got ${JSON.stringify(res)}`);

  // Plan/resolution are historical-only: normal write blocked, migration in.
  const historicalPlan = { id: "plan1", type: "plan", status: "approved", payload: {
    title: "Kế hoạch GDCT lịch sử", basis: "Nghị quyết", approver: "Chỉ huy trưởng",
    audience: "DQTV", program: "Chương trình", startsAt: "2027-01-01",
    endsAt: "2027-12-31", evidenceRef: "VB-01" } };
  mustFail(upsert("po1", historicalPlan), "FEATURE_REMOVED", "new plan write blocked");
  const historicalTask = { id: "task1", type: "resolution_task", status: "assigned", payload: {
    learnerId: "learner1", title: "Nhiệm vụ nghị quyết lịch sử", basis: "Quy định 19",
    planId: "plan1", dueDate: "2027-06-30" } };
  const historicalMig = call("quality_records_migrate", "po1", {
    confirmed: true, batchId: "batch-lich-su-plan-resolution",
    records: [historicalPlan, historicalTask] });
  ok(historicalMig.ok === true && historicalMig.created === 2 && (historicalMig.errors || []).length === 0,
    `historical plan/resolution migration: ${JSON.stringify(historicalMig)}`);

  // --- library: create/edit/approve/publish, RBAC, org scope, version ---
  const libPayload = { title: "Tài liệu A", source: "Nguồn chính thức", scope: "Toàn đơn vị",
    versionLabel: "v1", content: "Nội dung" };
  mustFail(upsert("learner1", { id: "lib-x", type: "library", status: "draft", payload: libPayload }),
    "Chỉ cán bộ quản lý", "library learner create rejected");
  mustFail(upsert("po1", { id: "lib-y", type: "library", status: "published", payload: libPayload }),
    "INVALID_INITIAL_STATUS", "library direct publish rejected");
  let lib = mustOk(upsert("po1", { id: "lib1", type: "library", status: "draft", payload: libPayload }),
    "library create").record;
  ok(lib.version === 1 && lib.unit === YT && lib.learnerId === "", "library create shape");
  mustFail(upsert("hcktPo", { id: "lib1", type: "library", status: "draft",
    payload: { ...libPayload, title: "Sửa trộm" } }, 1),
    // Unit is derived from the actor, so a cross-unit edit first trips the
    // immutable unit check; either way the write is refused.
    "IMMUTABLE_FIELD", "library cross-unit edit rejected");
  lib = mustOk(upsert("po1", { id: "lib1", type: "library", status: "draft",
    payload: { ...libPayload, title: "Tài liệu A (sửa)" } }, 1), "library edit").record;
  ok(lib.version === 2, "library edit bumps version");
  mustFail(upsert("po1", { id: "lib1", type: "library", status: "draft",
    payload: { ...libPayload, title: "Tài liệu A (cũ)" } }, 1),
    "VERSION_CONFLICT", "library stale version rejected");
  lib = mustOk(upsert("po1", { id: "lib1", type: "library", status: "approved",
    payload: lib.payload }, 2), "library approve").record;
  lib = mustOk(upsert("po1", { id: "lib1", type: "library", status: "published",
    payload: lib.payload }, 3), "library publish").record;
  ok(lib.status === "published" && lib.version === 4, "library published v4");
  mustFail(upsert("po1", { id: "lib1", type: "library", status: "published",
    payload: { ...lib.payload, title: "Đổi sau phát hành" } }, 4),
    "PUBLISHED_IMMUTABLE", "library published immutable");

  // --- scenario: create/edit/approve/publish, validation, RBAC, version ---
  const scenPayload = { title: "Tình huống A", topic: "Chủ đề", context: "Bối cảnh",
    question: "Xử lý thế nào?", options: "Phương án 1\nPhương án 2",
    guidance: "Định hướng", explanation: "Giải thích", basis: "Căn cứ",
    source: "Nguồn", versionLabel: "v1" };
  mustFail(upsert("learner1", { id: "scen-x", type: "scenario", status: "draft", payload: scenPayload }),
    "Chỉ cán bộ quản lý", "scenario learner create rejected");
  let scen = mustOk(upsert("po1", { id: "scen1", type: "scenario", status: "draft", payload: scenPayload }),
    "scenario create").record;
  scen = mustOk(upsert("po1", { id: "scen1", type: "scenario", status: "draft",
    payload: { ...scenPayload, context: "Bối cảnh sửa" } }, 1), "scenario edit").record;
  mustFail(upsert("po1", { id: "scen1", type: "scenario", status: "draft",
    payload: { ...scenPayload, context: "Bối cảnh cũ" } }, 1),
    "VERSION_CONFLICT", "scenario stale version rejected");
  scen = mustOk(upsert("po1", { id: "scen1", type: "scenario", status: "approved",
    payload: scen.payload }, 2), "scenario approve").record;
  scen = mustOk(upsert("po1", { id: "scen1", type: "scenario", status: "published",
    payload: scen.payload }, 3), "scenario publish").record;
  ok(scen.status === "published" && scen.version === 4, "scenario published v4");
  mustFail(upsert("po1", { id: "scen1", type: "scenario", status: "published",
    payload: { ...scen.payload, title: "Đổi sau phát hành" } }, 4),
    "PUBLISHED_IMMUTABLE", "scenario published immutable");
  let scen2 = mustOk(upsert("po1", { id: "scen2", type: "scenario", status: "draft",
    payload: { ...scenPayload, title: "Tình huống thiếu", options: "Chỉ một phương án" } }),
    "scenario incomplete draft").record;
  scen2 = mustOk(upsert("po1", { id: "scen2", type: "scenario", status: "approved",
    payload: scen2.payload }, 1), "scenario incomplete approve").record;
  mustFail(upsert("po1", { id: "scen2", type: "scenario", status: "published",
    payload: scen2.payload }, 2),
    "SCENARIO_INCOMPLETE", "scenario incomplete publish rejected");

  // --- register Yên Thế (stays open): aggregate, dedupe, adjust, RBAC ---
  const regPayload = { learnerId: "learner1", sourceRef: "res-y1", period: "2026-12" };
  mustFail(upsert("learner1", { id: "reg-x", type: "register", status: "open", payload: regPayload }),
    "Chỉ cán bộ quản lý", "register learner create rejected (no dedupe bypass)");
  mustFail(upsert("hcktPo", { id: "reg-y", type: "register", status: "open", payload: regPayload }),
    "Chỉ cán bộ quản lý", "register cross-unit create rejected");
  mustFail(upsert("po1", { id: "reg-mock", type: "register", status: "open",
    payload: { learnerId: "learner2", sourceRef: "res-mock", period: "2026-12" } }),
    "REGISTER_SOURCE_NOT_OFFICIAL", "register mock source rejected");
  let reg = mustOk(upsert("po1", { id: "reg-y1", type: "register", status: "open", payload: regPayload }),
    "register create").record;
  ok(reg.payload.result === "Giỏi" && reg.payload.source === "backend:official_exam"
    && JSON.parse(reg.payload.aggregate).count === 1, "register aggregates official result");
  resultsSheet.appendRow(resultHeaders.map((h) => ({
    ResultID: "res-y1b", AttemptID: "att-y1b", ExamID: "exam1", UserID: "learner1",
    AssessmentType: "official", Score: 6, Classification: "Đạt",
    SubmittedAt: "2026-12-20T08:00:00.000Z", GradedByBackend: true }[h] ?? "")));
  const reagg = mustOk(upsert("po1", { id: "reg-y1-dup", type: "register", status: "open",
    payload: { learnerId: "learner1", sourceRef: "res-y1b", period: "2026-12" } }),
    "register reaggregate on duplicate create");
  reg = reagg.record;
  ok(reg.id === "reg-y1" && reg.version === 2 && reg.payload.result === "Khá"
    && JSON.parse(reg.payload.aggregate).count === 2
    && JSON.parse(reg.payload.history).length === 2,
    "register dedupe reaggregates into existing row with history");
  mustFail(upsert("inst1", { id: "reg-y1", type: "register", status: "open",
    payload: { ...reg.payload, result: "Giỏi", adjustmentBasis: "Căn cứ điều chỉnh" } }, 2),
    "FORBIDDEN", "register adjustment by instructor rejected");
  mustFail(upsert("po1", { id: "reg-y1", type: "register", status: "open",
    payload: { ...reg.payload, result: "Giỏi", adjustmentBasis: "Căn cứ điều chỉnh" } }, 1),
    "VERSION_CONFLICT", "register stale version rejected");
  reg = mustOk(upsert("po1", { id: "reg-y1", type: "register", status: "open",
    payload: { ...reg.payload, result: "Giỏi", adjustmentBasis: "Căn cứ điều chỉnh" } }, 2),
    "register manual adjustment while period open").record;
  ok(reg.status === "open" && reg.version === 3 && reg.payload.manualAdjustment === "true"
    && JSON.parse(reg.payload.adjustmentHistory).length === 1,
    "Yên Thế register stays open and adjustable with adjustment history");

  // --- register Phòng HC-KT: lock freezes the whole unit-period ---
  let regH = mustOk(upsert("hcktPo", { id: "reg-h1", type: "register", status: "open",
    payload: { learnerId: "hckt1", sourceRef: "res-h1", period: "2026-12" } }),
    "HC-KT register create").record;
  regH = mustOk(upsert("hcktPo", { id: "reg-h1", type: "register", status: "locked",
    payload: regH.payload }, 1), "HC-KT register lock").record;
  ok(regH.status === "locked" && regH.version === 2
    && JSON.parse(regH.payload.history).some((h: any) => h.action === "locked"),
    "HC-KT register locked with history");
  mustFail(upsert("hcktPo", { id: "reg-h1", type: "register", status: "locked",
    payload: { ...regH.payload, result: "Khá", adjustmentBasis: "Sửa sau khóa" } }, 2),
    "REGISTER_LOCKED", "locked register adjustment rejected");
  mustFail(upsert("hcktPo", { id: "reg-h2", type: "register", status: "open",
    payload: { learnerId: "hckt2", sourceRef: "res-h2", period: "2026-12" } }),
    "REGISTER_LOCKED", "new register in locked unit-period rejected");
  mustFail(upsert("hcktPo", { id: "assess-h1", type: "assessment", status: "recorded",
    payload: { learnerId: "hckt1", period: "2026-12", mission: 4, evidence: "Minh chứng" } }),
    "REGISTER_LOCKED", "assessment write in locked unit-period rejected");
  mustOk(upsert("po1", { id: "assess-y1", type: "assessment", status: "recorded",
    payload: { learnerId: "learner1", period: "2026-12", mission: 4, evidence: "Minh chứng" } }),
    "assessment write in open Yên Thế period allowed");
  const mig = call("quality_records_migrate", "hcktPo", { confirmed: true, batchId: "batch-lock",
    records: [{ id: "reg-mig", type: "register", status: "open",
      payload: { learnerId: "hckt2", sourceRef: "res-h2", period: "2026-12" } }] });
  ok(mig.ok === true && mig.created === 0 && String(mig.errors?.[0]?.error || "").includes("REGISTER_LOCKED"),
    `migration into locked period rejected: ${JSON.stringify(mig)}`);

  // --- inspection: appeal linked to official result, phúc tra, RBAC ---
  const inspPayload = { kind: "appeal", period: "2026-12", basis: "Đơn phúc khảo",
    learnerId: "learner1", linkedRef: "res-y1", dossierRef: "HS-01" };
  mustFail(upsert("learner1", { id: "insp-x", type: "inspection", status: "prepared", payload: inspPayload }),
    "Chỉ cán bộ quản lý", "inspection learner create rejected");
  mustFail(upsert("po1", { id: "insp-bad", type: "inspection", status: "prepared",
    payload: { ...inspPayload, learnerId: "learner2" } }),
    "INSPECTION_SOURCE_MISMATCH", "inspection source of another learner rejected");
  let insp = mustOk(upsert("po1", { id: "insp1", type: "inspection", status: "prepared", payload: inspPayload }),
    "inspection create").record;
  ok(insp.payload.linkedType === "official_result" && insp.payload.linkedPeriod === "2026-12",
    "inspection links backend official result");
  const phucTra = mustOk(upsert("po1", { id: "insp2", type: "inspection", status: "prepared",
    payload: { kind: "inspection", period: "2026-12", basis: "Phúc tra kỳ", learnerId: "learner1" } }),
    "phúc tra create").record;
  ok(phucTra.learnerId === "" && phucTra.payload.learnerId === undefined,
    "phúc tra carries no learner");
  insp = mustOk(upsert("po1", { id: "insp1", type: "inspection", status: "submitted",
    payload: { ...insp.payload, evidenceRef: "MC-01" } }, 1), "inspection submit").record;
  ok(insp.version === 2 && JSON.parse(insp.payload.history).length === 2,
    "inspection edit bumps version and history");
  mustFail(upsert("po1", { id: "insp1", type: "inspection", status: "submitted",
    payload: { ...insp.payload, outcome: "Giữ nguyên", decisionBasis: "Căn cứ" } }, 1),
    "VERSION_CONFLICT", "inspection stale version rejected");
  mustFail(upsert("inst1", { id: "insp1", type: "inspection", status: "closed",
    payload: { ...insp.payload, outcome: "Giữ nguyên", decisionBasis: "Căn cứ" } }, 2),
    "FORBIDDEN", "inspection close by instructor rejected");
  insp = mustOk(upsert("po1", { id: "insp1", type: "inspection", status: "closed",
    payload: { ...insp.payload, outcome: "Giữ nguyên kết quả", decisionBasis: "Căn cứ quyết định" } }, 2),
    "inspection close").record;
  ok(insp.status === "closed" && insp.version === 3, "inspection closed v3");
  mustFail(upsert("po1", { id: "insp1", type: "inspection", status: "closed",
    payload: { ...insp.payload, outcome: "Đổi kết luận" } }, 3),
    "INSPECTION_CLOSED", "closed inspection immutable");
  // Deliberate exception: appeal for the locked HC-KT period may be
  // processed, without rewriting the locked register.
  mustOk(upsert("hcktPo", { id: "insp-h1", type: "inspection", status: "prepared",
    payload: { kind: "appeal", period: "2026-12", basis: "Đơn phúc khảo HC-KT",
      learnerId: "hckt1", linkedRef: "res-h1", dossierRef: "HS-H1" } }),
    "appeal for locked period allowed");
  const hcktList = mustOk(call("quality_records_list", "hcktPo", { types: ["register"] }),
    "HC-KT register list");
  const regHAfter = hcktList.records.find((r: any) => r.id === "reg-h1");
  ok(regHAfter?.status === "locked" && regHAfter?.payload?.result === "Giỏi",
    "locked HC-KT register unchanged by appeal");

  // --- resolution_task removed: new writes + historical updates blocked ---
  const taskPayload = { learnerId: "learner1", title: "Nhiệm vụ nghị quyết mới",
    basis: "Quy định 19", planId: "plan1", dueDate: "2027-06-30" };
  mustFail(upsert("learner1", { id: "task-x", type: "resolution_task", status: "assigned", payload: taskPayload }),
    "FEATURE_REMOVED", "resolution learner self-assign blocked as removed feature");
  mustFail(upsert("hcktPo", { id: "task-y", type: "resolution_task", status: "assigned", payload: taskPayload }),
    "FEATURE_REMOVED", "resolution cross-unit assign blocked as removed feature");
  mustFail(upsert("po1", { id: "task-z", type: "resolution_task", status: "assigned",
    payload: { ...taskPayload, learnerId: "learner2", title: "Nhiệm vụ ngoài diện" } }),
    "FEATURE_REMOVED", "resolution ineligible assign blocked as removed feature");
  mustFail(upsert("po1", { id: "task-new", type: "resolution_task", status: "assigned", payload: taskPayload }),
    "FEATURE_REMOVED", "resolution manager create blocked");
  mustFail(upsert("learner1", { id: "task1", type: "resolution_task", status: "in_progress",
    payload: { ...historicalTask.payload, actionPlan: "Kế hoạch hành động", evidence: "Minh chứng" } }, 1),
    "FEATURE_REMOVED", "historical resolution learner progress blocked");
  mustFail(upsert("po1", { id: "task1", type: "resolution_task", status: "completed",
    payload: { ...historicalTask.payload, reviewNote: "Minh chứng đủ" } }, 1),
    "FEATURE_REMOVED", "historical resolution completion blocked");
  mustFail(upsert("po1", { id: "plan1", type: "plan", status: "active", payload: historicalPlan.payload }, 1),
    "FEATURE_REMOVED", "historical plan update blocked");

  // --- read scope + counts: historical readable, excluded from counts ---
  const poList = mustOk(call("quality_records_list", "po1",
    { types: ["library", "scenario", "register", "inspection", "plan", "resolution_task"] }), "manager list");
  ok(poList.records.some((r: any) => r.id === "plan1") && poList.records.some((r: any) => r.id === "task1"),
    "manager still reads historical plan/resolution records");
  for (const t of ["library", "scenario", "register", "inspection"])
    ok((poList.counts?.byType?.[t] || 0) >= 1, `counts include ${t}`);
  ok(poList.counts?.byType?.plan === undefined && poList.counts?.byType?.resolution_task === undefined,
    "counts exclude historical plan/resolution_task");
  ok(!("resolution" in (poList.counts || {})), "counts have no resolution stats");
  const learner2List = mustOk(call("quality_records_list", "learner2", {}), "learner list");
  const learner2Ids = learner2List.records.map((r: any) => r.id);
  ok(learner2Ids.includes("lib1") && learner2Ids.includes("scen1"),
    "learner reads published library/scenario in own unit");
  ok(!learner2Ids.includes("reg-y1") && !learner2Ids.includes("task1"),
    "learner cannot read another learner's register/resolution task");
  const hcktAll = mustOk(call("quality_records_list", "hcktPo", {}), "HC-KT list");
  ok(!hcktAll.records.some((r: any) => r.id === "lib1"),
    "published library of another unit is not readable cross-unit");
}


// ---------- WP-06 live evidence: TEST-only verify actions (vm harness) ----------
// Exercises the real doPost/doGet of the TEST Apps Script against an
// isolated in-memory spreadsheet: ping/health build marker, fail-closed
// guards (confirm marker, admin-only, spreadsheet name contains TEST),
// idempotent 650-event pagination seed (incl. partial re-seed), cursor
// pagination >500 admin / >100 personal, and isolated backup/restore/
// rollback on a hidden per-runId sheet with checksum/RTO/RPO evidence.
// No live calls, no Production data, locked registers untouched.
{
  const WP06_BUILD = "WP06-live-evidence-v2";
  // Route parity exception: verify actions exist ONLY in TEST, never in the
  // Production candidate.
  for (const a of ["wp06.verify.seedpagination", "wp06.verify.backuprestorerollback"]) {
    ok(testRoutes.has(a), `TEST routes ${a}`);
    ok(!prodRoutes.has(a), `Production candidate must not route TEST-only ${a}`);
  }
  ok(!prod.includes("wp06.verify") && !prod.includes("WP06_VERIFY"),
    "Production candidate contains no WP-06 verify code");

  class VRange {
    constructor(private sheet: any, private row: number, private col: number,
      private numRows: number, private numCols: number) {}
    getValues() {
      return Array.from({ length: this.numRows }, (_, r) =>
        Array.from({ length: this.numCols }, (_, c) =>
          this.sheet.values[this.row - 1 + r]?.[this.col - 1 + c] ?? ""));
    }
    getDisplayValues() { return this.getValues().map((row: any[]) => row.map((v: any) => String(v ?? ""))); }
    setValues(values: any[][]) {
      values.forEach((row, r) => row.forEach((value, c) => {
        const ri = this.row - 1 + r, ci = this.col - 1 + c;
        while (this.sheet.values.length <= ri) this.sheet.values.push([]);
        this.sheet.values[ri][ci] = value;
      }));
      return this;
    }
    setValue(value: any) { return this.setValues([[value]]); }
    createTextFinder(text: string) {
      const sheet = this.sheet, col = this.col, startRow = this.row;
      return {
        matchEntireCell() { return this; },
        findNext() {
          for (let r = startRow - 1; r < sheet.values.length; r++)
            if (String(sheet.values[r]?.[col - 1] ?? "") === text)
              return { getRow: () => r + 1 };
          return null;
        },
      };
    }
  }
  class VSheet {
    values: any[][] = [];
    hidden = false;
    constructor(public name: string) {}
    getName() { return this.name; }
    hideSheet() { this.hidden = true; return this; }
    isSheetHidden() { return this.hidden; }
    getLastRow() {
      let last = this.values.length;
      while (last > 0 && !(this.values[last - 1] || []).some((v: any) => v !== "" && v != null)) last--;
      return last;
    }
    getLastColumn() {
      return this.values.reduce((max, row) => {
        let last = row.length;
        while (last > 0 && (row[last - 1] === "" || row[last - 1] == null)) last--;
        return Math.max(max, last);
      }, 0);
    }
    getRange(row: number, col: number, numRows = 1, numCols = 1) {
      return new VRange(this, row, col, numRows, numCols);
    }
    getDataRange() {
      return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
    }
    appendRow(row: any[]) { this.values.push([...row]); return this; }
    setFrozenRows() { return this; }
  }
  const loadAuthTest = async (spreadsheetName: string) => {
    const sheets = new Map<string, VSheet>();
    const ss: any = {
      getName: () => spreadsheetName,
      getSheetByName: (name: string) => sheets.get(name) || null,
      insertSheet: (name: string) => { const s = new VSheet(name); sheets.set(name, s); return s; },
      getSheets: () => [...sheets.values()],
      getId: () => "wp06-verify-isolated", rename: () => {},
    };
    const seedSheet = (name: string, headers: string[], rows: Record<string, any>[] = []) => {
      const sheet = ss.insertSheet(name);
      sheet.appendRow(headers);
      for (const row of rows) sheet.appendRow(headers.map((h) => row[h] ?? ""));
      return sheet;
    };
    const YT = "Ban CHQS xã Yên Thế";
    const userHeaders = ["ID", "Họ và tên", "Tài khoản", "Đơn vị", "Vai trò", "Trạng thái",
      "Mật khẩu (băm)", "Muối", "Ngày tạo", "Cập nhật", "email", "phone", "birthYear",
      "villageId", "villageName", "militiaCategory", "forceStatus", "position",
      "joinedForceAt", "note", "mustChangePassword", "passwordChangedAt",
      "managementScopes", "forceHistory", "activationStatus", "handoverConfirmedAt",
      "handoverConfirmedBy", "activationExpiresAt", "activationCodeHash",
      "activationCodeSalt", "isPartyMember"];
    const mkUser = (id: string, role: string) => ({
      ID: id, "Họ và tên": `Synthetic ${id}`, "Tài khoản": id, "Đơn vị": YT,
      "Vai trò": role, "Trạng thái": "active", "Ngày tạo": "2026-12-01T00:00:00.000Z",
      "Cập nhật": "2026-12-01T00:00:00.000Z", mustChangePassword: false,
      managementScopes: "[]", forceHistory: "[]",
    });
    seedSheet("Người dùng", userHeaders, [
      mkUser("wp06admin", "admin"), mkUser("wp06po", "political_officer"),
      mkUser("wp06learner", "member"),
    ]);
    seedSheet("Phiên đăng nhập", ["Token", "UserID", "Hết hạn", "IP", "UA", "Tạo lúc"],
      ["wp06admin", "wp06po", "wp06learner"].map((id) =>
        ({ Token: `tok-${id}`, UserID: id, "Hết hạn": "2999-01-01T00:00:00.000Z" })));
    seedSheet("Nhật ký hành vi", ["Thời điểm", "UserID", "Tài khoản", "Sự kiện", "Chi tiết JSON", "IP", "UA"]);
    const properties = new Map([["SS_ID", "wp06-verify-isolated"]]);
    const copies = new Map<string, any>(); const files = new Map<string, any>();
    const { createHash, randomUUID } = await import("node:crypto");
    const context: any = {
      console,
      PropertiesService: { getScriptProperties: () => ({
        getProperty: (k: string) => properties.get(k) || null,
        setProperty: (k: string, v: string) => properties.set(k, v),
      }) },
      SpreadsheetApp: { openById: (id: string) => copies.get(id) || ss, open: () => ss, create: () => ss, flush: () => {} },
      DriveApp: {
        getFilesByName: (name: string) => { const f = [...files.values()].find((x: any) => x.name === name);
          return { hasNext: () => !!f, next: () => f || null }; },
        getFileById: () => ({ getName: () => spreadsheetName, getLastUpdated: () => new Date(),
          makeCopy: (name: string) => { const copySheets = new Map<string, VSheet>();
            for (const [n, sh] of sheets) { const c = new VSheet(n); c.values = sh.values.map((r: any[]) => [...r]); copySheets.set(n, c); }
            const copy: any = { getName: () => name, getId: () => `copy-${name}`,
              getSheetByName: (n: string) => copySheets.get(n) || null,
              insertSheet: (n: string) => { const c = new VSheet(n); copySheets.set(n, c); return c; },
              getSheets: () => [...copySheets.values()] };
            copies.set(copy.getId(), copy);
            const file = { name, getId: () => copy.getId(), getName: () => name, getLastUpdated: () => new Date() };
            files.set(copy.getId(), file); return file; } }),
        getFolderById: () => { throw new Error("not used"); },
        createFolder: () => { throw new Error("not used"); },
      },
      LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
      CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
      ContentService: {
        MimeType: { JSON: "application/json" },
        createTextOutput: (text: string) => ({
          text, setMimeType() { return this; }, getContent() { return this.text; },
        }),
      },
      Utilities: {
        DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
        computeDigest: (_algo: string, text: string) =>
          [...createHash("sha256").update(String(text)).digest()],
        getUuid: () => randomUUID(),
        formatDate: () => "20261229-000000",
        base64Decode: (s: string) => [...Buffer.from(s, "base64")],
        base64Encode: (bytes: number[]) => Buffer.from(bytes).toString("base64"),
        newBlob: () => ({}),
      },
      Session: { getScriptTimeZone: () => "Asia/Ho_Chi_Minh" },
      Logger: { log: () => {} },
    };
    vm.createContext(context);
    vm.runInContext(read(TEST_GS), context, { filename: TEST_GS });
    const call = (action: string, user: string, payload: any = {}) => {
      const out = context.doPost({ parameter: {},
        postData: { contents: JSON.stringify({ action, token: `tok-${user}`, ...payload }) } });
      return JSON.parse(out.getContent());
    };
    const get = (parameter: Record<string, string>) =>
      JSON.parse(context.doGet({ parameter }).getContent());
    return { context, sheets, ss, call, get };
  };

  const w = await loadAuthTest("PTKV3_AUTH_PHASE01_TEST_20261224");
  // Ping/health: environment/service/build/version + verify actions.
  for (const [label, res] of [
    ["POST ping", w.call("ping", "wp06admin")],
    ["GET ping", w.get({ action: "ping" })],
    ["GET ?ping=1", w.get({ ping: "1" })],
    ["system.health", w.call("system.health", "wp06admin")],
    ["analytics.health", w.call("analytics.health", "wp06admin")],
    ["persistence.health", w.call("persistence.health", "wp06admin")],
  ] as const) {
    ok(res.ok === true && res.environment === "test" && res.build === WP06_BUILD
      && res.version === WP06_BUILD && typeof res.service === "string" && res.service.length > 0,
      `Auth ${label} reports test/build/service: ${JSON.stringify(res).slice(0, 200)}`);
  }
  ok(w.call("ping", "wp06admin").actions.includes("wp06.verify.seedPagination"),
    "Auth ping advertises verify actions");

  const seed = (user: string, payload: any = {}) =>
    w.call("wp06.verify.seedPagination", user, { confirm: "WP06_VERIFY_PAGINATION", ...payload });
  // Guards: wrong confirm, non-admin (learner + political_officer).
  ok(seed("wp06admin", { confirm: "WRONG" }).error?.includes("WP06_VERIFY_CONFIRM_REQUIRED"),
    "seed wrong confirm rejected");
  ok(seed("wp06learner").error?.includes("WP06_VERIFY_FORBIDDEN"), "seed learner rejected");
  ok(seed("wp06po").error?.includes("WP06_VERIFY_FORBIDDEN"), "seed non-admin management rejected");
  ok(!w.sheets.has("learning_events") || w.sheets.get("learning_events")!.getLastRow() <= 1,
    "rejected seed wrote no analytics events");

  const first = seed("wp06admin");
  ok(first.ok === true && first.created === 650 && first.existing === 0 && first.total === 650,
    `seed creates 650: ${JSON.stringify(first)}`);
  ok(/^[0-9a-f]{64}$/.test(first.checksum), "seed checksum is sha256 of IDs");
  ok(first.within30d === true && first.unit === "Ban CHQS xã Yên Thế", "seed unit/within30d");
  const events = w.sheets.get("learning_events")!;
  const headers = events.values[0].map(String);
  const col = (h: string) => headers.indexOf(h);
  const markerRows = () => events.values.slice(1)
    .filter((r) => String(r[col("ResourceTitle")]) === "WP06_VERIFY_PAGINATION");
  ok(markerRows().length === 650, "650 marker rows in learning_events");
  ok(markerRows().every((r) => r[col("EventType")] === "REVIEW_COMPLETE"
    && r[col("Score")] === "" && r[col("UserID")] === "wp06admin"
    && String(r[col("EventID")]).startsWith("wp06_verify_pagination_")),
    "marker rows REVIEW_COMPLETE/no score/actor user/deterministic IDs");
  const stamps = markerRows().map((r) => Date.parse(String(r[col("CreatedAt")])));
  ok(new Set(stamps).size === 650
    && Math.min(...stamps) >= Date.now() - 30 * 24 * 3600 * 1000
    && Math.max(...stamps) <= Date.now() + 60 * 1000,
    "marker timestamps unique and within 30d");
  // Idempotent re-run: nothing created, checksum identical.
  const second = seed("wp06admin");
  ok(second.ok === true && second.created === 0 && second.existing === 650
    && second.total === 650 && second.checksum === first.checksum && markerRows().length === 650,
    "seed re-run idempotent");
  ok(second.fastPath === true && second.scannedColumns === 5 && second.userId === "wp06admin"
    && typeof second.elapsedMs === "number",
    "seed complete re-run uses narrow-column fast path");
  // Partial re-seed: simulate 7 missing rows, only those are recreated with
  // the same deterministic timestamps as the first seed.
  const removed = markerRows().slice(100, 107)
    .map((r) => [String(r[col("EventID")]), String(r[col("CreatedAt")])]);
  const removedIds = new Set(removed.map(([id]) => id));
  events.values = events.values.filter((r, i) =>
    i === 0 || !removedIds.has(String(r[col("EventID")])));
  const third = seed("wp06admin");
  ok(third.created === 7 && third.existing === 643 && third.total === 650
    && third.checksum === first.checksum, `partial re-seed fills missing only: ${JSON.stringify(third)}`);
  ok(removed.every(([id, ts]) => markerRows().some((r) =>
    String(r[col("EventID")]) === id && String(r[col("CreatedAt")]) === ts)),
    "partial re-seed restores deterministic timestamps");

  // Duplicate/conflicting marker ID: fail-closed, never overwrite/delete.
  events.values.push([...markerRows()[0]]);
  ok(seed("wp06admin").error?.includes("WP06_VERIFY_SEED_CONFLICT"),
    "seed duplicate marker ID rejected");
  events.values.pop();
  const victim = markerRows()[0];
  const victimUser = victim[col("UserID")];
  victim[col("UserID")] = "someone-else";
  ok(seed("wp06admin").error?.includes("WP06_VERIFY_SEED_CONFLICT"),
    "seed marker ID owned by another user rejected");
  victim[col("UserID")] = victimUser;

  // Cursor pagination over the seeded marker set: admin >500, personal >100.
  const collect = (action: string, pageSize: number) => {
    const ids: string[] = []; let cursor: string | null = null; let total = 0;
    for (let guard = 0; guard < 20; guard++) {
      const page = w.call(action, "wp06admin",
        { range: "30d", query: "WP06_VERIFY_PAGINATION", pageSize, cursor });
      ok(page.ok === true, `${action} page ok`);
      total = page.total;
      ids.push(...page.items.map((i: any) => i.eventId));
      if (!page.hasNext) break;
      cursor = page.nextCursor;
    }
    return { ids, total };
  };
  const adminPages = collect("analytics.events.adminList", 500);
  ok(adminPages.total === 650 && adminPages.ids.length === 650
    && new Set(adminPages.ids).size === 650, "admin pagination collects 650 unique (>500)");
  const minePages = collect("analytics.events.mine", 200);
  ok(minePages.total === 650 && minePages.ids.length === 650
    && new Set(minePages.ids).size === 650, "personal pagination collects 650 unique (>100)");

  // Backup/restore/rollback drill on isolated hidden sheet.
  const backup = (user: string, payload: any = {}) =>
    w.call("wp06.verify.backupRestoreRollback", user,
      { confirm: "WP06_VERIFY_BACKUP_RESTORE_ROLLBACK", runId: "wp06-live-0001", ...payload });
  ok(backup("wp06admin", { confirm: "WRONG" }).error?.includes("WP06_VERIFY_CONFIRM_REQUIRED"),
    "backup wrong confirm rejected");
  ok(backup("wp06learner").error?.includes("WP06_VERIFY_FORBIDDEN"), "backup learner rejected");
  ok(backup("wp06admin", { runId: "bad run!" }).error?.includes("WP06_VERIFY_RUN_ID_INVALID"),
    "backup invalid runId rejected");
  const drill = backup("wp06admin");
  ok(drill.ok === true && drill.existing === false && drill.rowCount === 650
    && drill.sheetName === "WP06_VERIFY_BACKUP_wp06-live-0001" && drill.hidden === true,
    `backup drill created isolated sheet: ${JSON.stringify(drill).slice(0, 300)}`);
  ok(/^[0-9a-f]{64}$/.test(drill.checksum) && drill.mutatedChecksum !== drill.checksum
    && drill.restoredChecksum === drill.checksum && drill.rolledBackChecksum === drill.checksum,
    "backup mutate/restore/rollback checksums");
  ok(drill.sourceUnchanged === true && drill.sourceChecksumBefore === drill.sourceChecksumAfter
    && markerRows().length === 650, "source learning_events untouched by drill");
  ok(typeof drill.rtoMs === "number" && drill.rtoMs >= 0
    && typeof drill.rpoSeconds === "number" && drill.rpoSeconds >= 0,
    "drill reports RTO/RPO");
  ok(w.sheets.get(drill.sheetName)!.hidden === true, "backup sheet is hidden");
  const realBackup = w.call("wp06.verify.realBackupRestore", "wp06admin",
    { confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-0001" });
  ok(realBackup.ok === true && realBackup.sourceUnchanged === true
    && realBackup.sourceChecksum === realBackup.backupChecksum
    && realBackup.backupChecksum === realBackup.restoredChecksum
    && realBackup.sheetCount >= 4 && realBackup.totalRows >= 650,
    `real TEST backup copy/restore: ${JSON.stringify(realBackup).slice(0, 300)}`);
  ok(w.call("wp06.verify.realBackupRestore", "wp06learner",
    { confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-0002" })
    .error?.includes("WP06_VERIFY_FORBIDDEN"), "real backup learner rejected");
  const replay = backup("wp06admin");
  ok(replay.ok === true && replay.existing === true && replay.checksum === drill.checksum
    && replay.completedAt === drill.completedAt, "backup replay idempotent by runId");

  // Non-TEST spreadsheet: fail-closed before any marker write.
  const prodLike = await loadAuthTest("PTKV3_AUTH");
  const blocked = prodLike.call("wp06.verify.seedPagination", "wp06admin",
    { confirm: "WP06_VERIFY_PAGINATION" });
  ok(blocked.ok === false && blocked.error?.includes("WP06_VERIFY_TEST_SPREADSHEET_REQUIRED"),
    `non-TEST spreadsheet seed rejected: ${JSON.stringify(blocked)}`);
  ok(!prodLike.sheets.has("learning_events"), "non-TEST guard wrote no learning_events sheet");
  const blockedBackup = prodLike.call("wp06.verify.backupRestoreRollback", "wp06admin",
    { confirm: "WP06_VERIFY_BACKUP_RESTORE_ROLLBACK", runId: "wp06-live-0001" });
  ok(blockedBackup.ok === false
    && blockedBackup.error?.includes("WP06_VERIFY_TEST_SPREADSHEET_REQUIRED"),
    "non-TEST spreadsheet backup rejected");

  // Backup before seed: marker rows required, nothing created.
  const fresh = await loadAuthTest("PTKV3_AUTH_PHASE01_TEST_20261224");
  const tooEarly = fresh.call("wp06.verify.backupRestoreRollback", "wp06admin",
    { confirm: "WP06_VERIFY_BACKUP_RESTORE_ROLLBACK", runId: "wp06-live-0002" });
  ok(tooEarly.ok === false && tooEarly.error?.includes("WP06_VERIFY_MARKER_ROWS_REQUIRED"),
    `backup before seed rejected: ${JSON.stringify(tooEarly)}`);
  ok(!fresh.sheets.has("WP06_VERIFY_BACKUP_wp06-live-0002"),
    "backup before seed created no backup sheet");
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

// Remediation linked review: official source may live in Kiểm tra backend,
// not Auth assessment_results. Auth must verify exact attemptId server-side
// with the manager session before creating the assignment.
{
  const src = read(TEST_GS);
  const body = functionBody(src, "externalOfficialResult_") + functionBody(src, "actionRemedialAssign_");
  ok(body.includes("action:'adminResults'") && body.includes("attemptId:attemptId") && body.includes("token:body.token"),
    "Auth remedial_assign verifies exact official attempt in Kiểm tra backend with manager session");
  ok(body.includes("assessmentResult_(body.attemptId)||externalOfficialResult_(body)"),
    "Auth remedial_assign accepts Auth or Kiểm tra official source, not frontend score claims");
  ok(body.includes("REMEDIATION_SOURCE_UNVERIFIED") && body.includes("Chuyên đề ôn tập liên kết không tồn tại"),
    "Auth remedial_assign fails closed when external source/topic cannot be verified");
  ok(body.includes("sourceAttemptId:String(r.ResultID)"),
    "Auth remedial_assign preserves external attemptId as sourceAttemptId for dedupe/linkage");
}
console.log(`wp06-backend: ${n} checks PASS (FE actions=${feActions.size}, routes TEST=${testRoutes.size} PROD=${prodRoutes.size})`);
