#!/usr/bin/env node
/**
 * WP-03 Batch 4 integrated E2E runtime check (manual, opt-in only).
 *
 * Target: ONLY the pinned TEST Apps Script parsed from
 * src/config/previewBackend.ts (VERIFIED_TEST_BACKEND_URL). There is no
 * URL override: an env/flag cannot point this script at Production.
 *
 * Modes
 *   dry-run (default): health + admin login + read-only counts. No
 *     business writes (login itself creates a session/audit row server-side).
 *   writes: requires BOTH --confirm-test-writes AND
 *     CDS_WP03_B4_ALLOW_TEST_WRITES=1. Either one alone refuses to run.
 *   --verify-existing: verify the already-created TEST fixtures only
 *     (HC-KT 2026-12 locked; Yên Thế A-D 2026-12 open; B 0 -> retest 10,
 *     register average 5; duplicate HC-KT exams exam_1798353191420 and
 *     exam_1798353196977). Default is dry/read. Forbidden-write,
 *     concurrent/retry and operation-conflict probes run ONLY with both
 *     write opt-ins above. It never creates a cohort/period, never locks
 *     Yên Thế and never unlocks HC-KT. An existing --state file may supply
 *     synthetic learner credentials; a missing state file is refused
 *     before any network call and no new state/cohort is created.
 *
 * Credentials (never logged, never written to the state file):
 *   CDS_WP03_TEST_ADMIN_USERNAME, CDS_WP03_TEST_ADMIN_PASSWORD
 *   optional synthetic learner: CDS_WP03_TEST_LEARNER_USERNAME/PASSWORD
 *   optional synthetic HC-KT learner: CDS_WP03_TEST_HCKT_USERNAME/PASSWORD
 *   (or the corresponding passwords in an existing --state file)
 *
 * Integrated flow, synthetic cohort A/B/C/D, everything prefixed
 * TEST-WP03-B4-<ts>: plan -> lesson -> questions -> assign -> centralized
 * session -> attendance -> interactive -> reflection/quiz/completion ->
 * makeup -> official exam -> register -> remediation -> retest ->
 * register re-aggregation -> appeal (phúc khảo) -> phúc tra, plus
 * reliability negatives, relogin persistence and concurrent idempotent
 * retries. Calls are sequential; retries happen only on lock-timeout /
 * transient errors and only for idempotent (deterministic-id) operations.
 *
 * REGISTER LOCK (owner choice 2026-12-27): lock a SEPARATE canonical
 * unit on TEST — Phòng HC-KT, period 2026-12 — never Ban CHQS xã Yên Thế.
 * It runs only with explicit triple opt-in on top of the write opt-in:
 * --separate-unit-lock (after the full flow incl. reliability) or
 * --separate-unit-lock-only (lock proof only, needs an existing open
 * Yên Thế register to prove Yên Thế stays writable), AND
 * CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1. The synthetic HC-KT learner is
 * created via public register (unit Phòng HC-KT, no village/category),
 * approved by a role=admin account (a Yên Thế political_officer cannot
 * approve/lock another unit), takes a dedicated official exam, is
 * aggregated into the HC-KT register, then that unit-period is locked
 * (irreversible on TEST) and further HC-KT writes must be rejected while
 * Yên Thế same-period register stays open/readable/exportable/writable.
 * Deterministic ids/username make it idempotent/resumable with the state
 * file; a locked HC-KT period owned by other rows aborts instead of
 * creating a second learner. Without the opt-in no lock is executed.
 *
 * Resume: state (ids + synthetic learner passwords) is kept in a
 * chmod-600 file under /tmp (default) or --state <path>. Re-running with
 * the same state reuses the prefix and read-back checks skip work that
 * already landed. Records are NOT cleaned up afterwards; they stay in
 * TEST under the run prefix for inspection.
 *
 * Usage:
 *   CDS_WP03_TEST_ADMIN_USERNAME=... CDS_WP03_TEST_ADMIN_PASSWORD=... \
 *     node scripts/wp03-batch4-e2e-runtime.mjs [--dry-run]
 *   CDS_WP03_TEST_ADMIN_USERNAME=... CDS_WP03_TEST_ADMIN_PASSWORD=... \
 *     node scripts/wp03-batch4-e2e-runtime.mjs --verify-existing
 *   CDS_WP03_B4_ALLOW_TEST_WRITES=1 CDS_WP03_TEST_ADMIN_USERNAME=... \
 *   CDS_WP03_TEST_ADMIN_PASSWORD=... \
 *     node scripts/wp03-batch4-e2e-runtime.mjs --verify-existing --confirm-test-writes [--state /tmp/existing.json]
 *   CDS_WP03_B4_ALLOW_TEST_WRITES=1 ... \
 *     node scripts/wp03-batch4-e2e-runtime.mjs --confirm-test-writes [--state /tmp/x.json]
 *   CDS_WP03_B4_ALLOW_TEST_WRITES=1 CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1 ... \
 *     node scripts/wp03-batch4-e2e-runtime.mjs --confirm-test-writes --separate-unit-lock [--state /tmp/x.json]
 *     (or --separate-unit-lock-only for the lock proof alone)
 */
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SEPARATE_UNIT = "Phòng HC-KT";
const YEN_THE_UNIT = "Ban CHQS xã Yên Thế";
const SEPARATE_LOCK_PERIOD = "2026-12"; // owner-chosen unit-period; never Yên Thế
const lockNote = (executed) => executed
  ? `REGISTER LOCK: ${SEPARATE_UNIT} ${SEPARATE_LOCK_PERIOD} locked on TEST (separate canonical unit, owner choice); ${YEN_THE_UNIT} was not locked.`
  : `REGISTER LOCK: not executed this run (needs --separate-unit-lock[-only] + CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1); ` +
    `owner choice is ${SEPARATE_UNIT} ${SEPARATE_LOCK_PERIOD} on TEST, never ${YEN_THE_UNIT}.`;
// Canonical unit mirror (src/utils/unitCatalog.ts / Apps Script canonicalUnitName_).
const canonicalUnit = (value) => {
  const compact = String(value || "").trim().toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "");
  if (compact.includes("thammuu")) return "Phòng Tham mưu";
  if (compact.includes("chinhtri")) return "Phòng Chính trị";
  if (compact.includes("hckt") || compact.includes("haucan")) return SEPARATE_UNIT;
  if (["banchqsxayenthe", "bchqsxayenthe", "banchihuyquansuxayenthe", "banchqsxa", "bchqsxa"].includes(compact))
    return YEN_THE_UNIT;
  return "";
};
const registerUnitOf = (r) => canonicalUnit(r?.unit || r?.payload?.unitName || r?.payload?.unit);

// ---------------------------------------------------------------- args ---
const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].replace(/^#![^\n]*\n/, ""));
  process.exit(0);
}
const KNOWN = new Set(["--dry-run", "--confirm-test-writes", "--state", "--separate-unit-lock", "--separate-unit-lock-only", "--verify-existing"]);
let stateArg = "";
for (let i = 0; i < argv.length; i++) {
  if (!KNOWN.has(argv[i])) { console.error(`Unknown argument: ${argv[i]} (see --help)`); process.exit(2); }
  if (argv[i] === "--state") { stateArg = argv[++i] || ""; if (!stateArg) { console.error("--state needs a path"); process.exit(2); } }
}
const confirmFlag = argv.includes("--confirm-test-writes");
const envAllow = process.env.CDS_WP03_B4_ALLOW_TEST_WRITES === "1";
if (confirmFlag !== envAllow) {
  console.error("Refusing: writes need BOTH --confirm-test-writes AND CDS_WP03_B4_ALLOW_TEST_WRITES=1; " +
    "one alone is not opt-in. Nothing was sent.");
  process.exit(2);
}
const WRITE = confirmFlag && envAllow;
if (WRITE && argv.includes("--dry-run")) { console.error("Refusing: --dry-run with write opt-in is contradictory."); process.exit(2); }
const separateFlag = argv.includes("--separate-unit-lock") || argv.includes("--separate-unit-lock-only");
const SEPARATE_ONLY = argv.includes("--separate-unit-lock-only");
if (argv.includes("--separate-unit-lock") && SEPARATE_ONLY) {
  console.error("Refusing: --separate-unit-lock and --separate-unit-lock-only are mutually exclusive."); process.exit(2);
}
const separateEnv = process.env.CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK === "1";
if (separateFlag !== separateEnv) {
  console.error("Refusing: separate-unit lock needs BOTH --separate-unit-lock[-only] AND " +
    "CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1; one alone is not opt-in. Nothing was sent.");
  process.exit(2);
}
const SEPARATE_LOCK = separateFlag && separateEnv;
if (SEPARATE_LOCK && !WRITE) {
  console.error("Refusing: separate-unit lock is a TEST write and also needs --confirm-test-writes " +
    "AND CDS_WP03_B4_ALLOW_TEST_WRITES=1. Nothing was sent.");
  process.exit(2);
}
const VERIFY_EXISTING = argv.includes("--verify-existing");
if (VERIFY_EXISTING && SEPARATE_LOCK) {
  console.error("Refusing: --verify-existing never creates/locks a period and cannot combine with " +
    "--separate-unit-lock[-only]. Nothing was sent.");
  process.exit(2);
}
if (VERIFY_EXISTING && stateArg && !existsSync(stateArg)) {
  console.error(`Refusing: --verify-existing --state file does not exist (${stateArg}); ` +
    "it will not create a state file or cohort. Nothing was sent.");
  process.exit(2);
}

const ADMIN_USERNAME = process.env.CDS_WP03_TEST_ADMIN_USERNAME || "";
const ADMIN_PASSWORD = process.env.CDS_WP03_TEST_ADMIN_PASSWORD || "";
if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
  console.error("Missing CDS_WP03_TEST_ADMIN_USERNAME and/or CDS_WP03_TEST_ADMIN_PASSWORD (values are never logged). Nothing was sent.");
  process.exit(2);
}
const optionalCredential = (userEnv, passEnv) => {
  const username = process.env[userEnv] || "";
  const password = process.env[passEnv] || "";
  if (!!username !== !!password) {
    console.error(`Refusing: ${userEnv} and ${passEnv} must be supplied together (values are never logged). Nothing was sent.`);
    process.exit(2);
  }
  return username ? { username, password } : null;
};
const LEARNER_CREDENTIAL = optionalCredential("CDS_WP03_TEST_LEARNER_USERNAME", "CDS_WP03_TEST_LEARNER_PASSWORD");
const HCKT_CREDENTIAL = optionalCredential("CDS_WP03_TEST_HCKT_USERNAME", "CDS_WP03_TEST_HCKT_PASSWORD");

// ------------------------------------------------- pinned TEST backend ---
// WP-06 FIX-07: the frontend TEST pin literal exists only in a
// deploy-preview bundle; the pinned TEST backend is declared in
// netlify.toml (CDS_PREVIEW_BACKEND_URL) and cross-checked against the
// preview function pin by scripts/wp02-ac.test.mts.
const netlifyToml = readFileSync(join(ROOT, "netlify.toml"), "utf8");
const urlMatch = netlifyToml.match(/CDS_PREVIEW_BACKEND_URL\s*=\s*"([^"]+)"/);
assert.ok(urlMatch, "CDS_PREVIEW_BACKEND_URL not found in netlify.toml");
const BACKEND = new URL(urlMatch[1]);
assert.equal(BACKEND.protocol, "https:");
assert.equal(BACKEND.hostname, "script.google.com", "pinned backend must be Apps Script");
assert.match(BACKEND.pathname, /^\/macros\/s\/[^/]+\/exec$/, "pinned backend must be a /macros/s/.../exec deployment");

// ------------------------------------------------------------- transport ---
const secrets = new Set([ADMIN_PASSWORD, LEARNER_CREDENTIAL?.password, HCKT_CREDENTIAL?.password].filter(Boolean));
const redact = (s) => {
  let out = String(s ?? "");
  for (const secret of secrets) if (secret) out = out.split(secret).join("[redacted]");
  return out;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TRANSIENT = /lock|timed?\s?out|timeout|429|502|503|504|fetch failed|network|econnreset|socket/i;

let queue = Promise.resolve(); // main flow is strictly sequential
function call(action, payload = {}, opts = {}) {
  const run = () => callWithRetry(action, payload, opts);
  if (opts.concurrent) return run(); // deliberate concurrent-retry probe only
  const p = queue.then(run, run);
  queue = p.then(() => {}, () => {});
  return p;
}
async function callWithRetry(action, payload, { token = null, idempotent = false, retries = 3 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(BACKEND, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action, ...payload, token }),
        signal: AbortSignal.timeout(90_000),
      });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { throw new Error(`${action}: non-JSON response (HTTP ${res.status})`); }
      // HTTP 200 with ok:false is a failure, never data.
      if (!res.ok || json?.ok === false || (typeof json?.error === "string" && json.error)) {
        const err = new Error(`${action}: [${json?.code || res.status}] ${json?.error || json?.message || "failed"}`);
        err.code = json?.code || "";
        throw err;
      }
      assert.ok(json && typeof json === "object", `${action}: response must be a JSON object`);
      return json;
    } catch (err) {
      lastErr = err;
      const transient = TRANSIENT.test(`${err.code || ""} ${err.message || err}`) || err.name === "TimeoutError" || err.name === "AbortError";
      // Retry lock timeouts / transient faults only when replay is safe:
      // reads, or writes carrying deterministic ids / operation ids.
      if (!transient || !idempotent || attempt === retries) throw new Error(redact(err.message || err));
      await sleep([2000, 5000, 10000][attempt] || 10000);
    }
  }
  throw lastErr;
}
const read = (action, payload, token) => call(action, payload, { token, idempotent: true });
const write = (action, payload, token) => call(action, payload, { token, idempotent: true });
async function expectFail(label, promise, pattern) {
  try { await promise; } catch (err) {
    if (pattern) assert.match(redact(err.message), pattern, `${label}: unexpected failure reason`);
    console.log(`  negative ok: ${label}`);
    return;
  }
  assert.fail(`${label}: expected failure but the call succeeded`);
}
const login = async (username, password) => {
  const r = await call("login", { username, account: username, password }, { idempotent: true });
  assert.ok(r.token && r.user?.id, "login: token/user missing");
  secrets.add(r.token);
  return { token: r.token, user: r.user };
};

// ----------------------------------------------------------------- state ---
const tsOf = (d = new Date()) => d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
let statePath = stateArg;
let state = null;
if (statePath && existsSync(statePath)) {
  state = JSON.parse(readFileSync(statePath, "utf8"));
  assert.match(String(state.prefix || ""), /^TEST-WP03-B4-\d{14}$/, "state prefix is not a WP03-B4 run");
  for (const learner of Object.values(state.learners || {})) if (learner?.password) secrets.add(learner.password);
  if (state.separateLock?.password) secrets.add(state.separateLock.password);
} else if (WRITE && !VERIFY_EXISTING) {
  const ts = tsOf();
  state = { prefix: `TEST-WP03-B4-${ts}`, ts, createdAt: new Date().toISOString(), learners: {}, ids: {}, results: {}, done: {} };
  statePath = statePath || `/tmp/cds-wp03-b4-${ts}.json`;
}
const saveState = () => {
  if (!state) return;
  const tmp = `${statePath}.tmp`;
  const snapshot = JSON.parse(JSON.stringify(state, (k, v) => (k === "token" ? undefined : v)));
  writeFileSync(tmp, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
  renameSync(tmp, statePath);
  chmodSync(statePath, 0o600);
};
const step = async (name, fn) => {
  const out = await fn();
  if (state) { state.done[name] = new Date().toISOString(); saveState(); }
  console.log(`PASS ${name}`);
  return out;
};

// ------------------------------------------------------- verify-existing ---
const VERIFY_PERIOD = "2026-12";
const VERIFY_PREFIX = "TEST-WP03-B4-20261227013638";
const VERIFY_SLUG = VERIFY_PREFIX.toLowerCase();
const VERIFY_HCKT_EXAM_IDS = ["exam_1798353191420", "exam_1798353196977"];
const verifyProbeIds = [
  "verify-existing-hckt-register-reaggregate",
  "verify-existing-hckt-assessment",
  "verify-existing-hckt-appeal-mismatch",
  `${VERIFY_SLUG}-register-b-verify-same-op`,
  `${VERIFY_SLUG}-register-b-verify-retry-1`,
  `${VERIFY_SLUG}-register-b-verify-retry-2`,
  `${VERIFY_SLUG}-register-b-verify-retry-3`,
];
async function verifyExisting() {
  const skipped = [];
  const parseJson = (value, fallback) => {
    try { const parsed = JSON.parse(String(value || "")); return parsed ?? fallback; }
    catch { return fallback; }
  };
  const refsOf = (row) => [...new Set([row?.payload?.sourceRef,
    ...parseJson(row?.payload?.sourceRefs, [])].filter(Boolean).map(String))];
  const resultIdOf = (r) => String(r?.ResultID || r?.resultId || "");
  const attemptIdOf = (r) => String(r?.AttemptID || r?.id || "");
  const csvCell = (value) => {
    let s = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  const registerCsv = (rows, names) => [
    "Kỳ báo cáo,Mã người học,Kết quả,Nguồn,Họ tên người học,Trạng thái sổ,Nguồn kết quả liên kết,Các nguồn liên kết,Cách tổng hợp,Căn cứ điều chỉnh,Lịch sử điều chỉnh",
    ...rows.map((r) => [r.payload?.period, r.learnerId, r.payload?.result, r.payload?.source,
      names.get(String(r.learnerId)) || r.payload?.learnerName || "",
      r.status === "locked" ? "Đã khóa" : r.status === "open" ? "Đang mở" : r.status,
      r.payload?.sourceRef, r.payload?.sourceRefs, r.payload?.computedFrom,
      r.payload?.adjustmentBasis, r.payload?.adjustmentHistory].map(csvCell).join(",")),
  ].join("\n");
  const inspectionCsv = (rows, names) => [
    "Loại hồ sơ,Đơn vị / kỳ,Người học / căn cứ,Kết quả / trạng thái",
    ...rows.map((r) => [
      { retest: "Kiểm tra lại", appeal: "Phúc khảo", inspection: "Phúc tra" }[r.payload?.kind] || r.payload?.kind,
      `${registerUnitOf(r) || r.unit || ""} · ${r.payload?.period || ""}`,
      `${names.get(String(r.learnerId)) || r.payload?.learnerName || "Theo kỳ/đơn vị"} · Căn cứ: ${r.payload?.basis || ""} · Liên kết gốc: ${r.payload?.linkedResult || r.payload?.linkedType || r.payload?.linkedRef || ""}`,
      `${r.status} · ${r.payload?.outcome || "Chưa có kết luận"}`,
    ].map(csvCell).join(",")),
  ].join("\n");
  const allPages = async (action, payload, token) => {
    const items = [];
    let total = null;
    for (let page = 1; page <= 100; page++) {
      const r = await read(action, { ...payload, page, pageSize: 100 }, token);
      items.push(...(r.items || []));
      total = r.total ?? items.length;
      if (items.length >= total || !(r.items || []).length) return { items, total, summary: r.summary || null, raw: r };
    }
    throw new Error(`${action}: pagination did not terminate`);
  };

  const health = await read("system.health", {});
  assert.equal(health.ok, true, "system.health not ok");
  const requiredActions = ["login", "me", "admin_list_militia", "admin_assign_militia",
    "admin_assignment_report", "assessment_exams", "assessment_results", "assessment_submit",
    "centralized_report", "quality_records_list", "quality_record_upsert"];
  const missingActions = requiredActions.filter((a) => !(health.actions || []).includes(a));
  assert.deepEqual(missingActions, [], `TEST backend missing actions: ${missingActions.join(", ")}`);
  assert.equal((await read("persistence.health", {})).ok, true, "persistence.health not ok");
  const admin = await login(ADMIN_USERNAME, ADMIN_PASSWORD);
  assert.ok(["admin", "political_officer"].includes(admin.user.role),
    `admin account role must be admin/political_officer, got ${admin.user.role}`);

  const snapshot = async (fullReport = false) => {
    const quality = await read("quality_records_list", {}, admin.token);
    const records = quality.records || [];
    const exams = (await read("assessment_exams", {}, admin.token)).items || [];
    const official = await allPages("assessment_results", { assessmentType: "official" }, admin.token);
    const duplicateResults = {};
    for (const examId of VERIFY_HCKT_EXAM_IDS)
      duplicateResults[examId] = await allPages("assessment_results",
        { assessmentType: "official", examId }, admin.token);
    const report = fullReport ? {
      assignment: await allPages("admin_assignment_report", {}, admin.token),
      centralized: await read("centralized_report", {}, admin.token),
      users: admin.user.role === "admin"
        ? ((await read("admin_list_users", {}, admin.token)).users || []) : [],
    } : null;
    return { records, qualityCounts: quality.counts || null, exams, official, duplicateResults, report };
  };
  const fixtureOf = (data) => {
    const byId = new Map(data.records.map((r) => [r.id, r]));
    const yen = ["a", "b", "c", "d"].map((k) => byId.get(`${VERIFY_SLUG}-register-${k}`));
    assert.ok(yen.every(Boolean), "existing Yên Thế A-D register rows are missing");
    for (const row of yen) {
      assert.equal(registerUnitOf(row), YEN_THE_UNIT, `${row.id} is not Yên Thế`);
      assert.equal(String(row.payload?.period), VERIFY_PERIOD, `${row.id} period`);
      assert.equal(row.status, "open", `${row.id} must remain open (never lock Yên Thế)`);
    }
    assert.equal(new Set(yen.map((r) => String(r.learnerId))).size, 4, "Yên Thế A-D learners must be distinct");
    assert.deepEqual(yen.map((r) => r.payload?.result), ["Giỏi", "Đạt", "Đạt", "Đạt"],
      "Yên Thế A-D register results");
    assert.ok(!data.records.some((r) => r.type === "register" && r.status === "locked" &&
      registerUnitOf(r) === YEN_THE_UNIT && String(r.payload?.period) === VERIFY_PERIOD),
      "Yên Thế 2026-12 must not be locked");

    const b = yen[1];
    const bAggregate = parseJson(b.payload?.aggregate, {});
    assert.equal(bAggregate.averageScore, 5, "learner B register average must be 5");
    assert.deepEqual((bAggregate.results || []).map((r) => Number(r.score)), [0, 10],
      "learner B aggregate must preserve original 0 then retest 10");
    const bRefs = refsOf(b);
    assert.equal(bRefs.length, 2, "learner B register must link exactly original + retest results");
    const resultByKey = new Map();
    for (const r of data.official.items) {
      if (resultIdOf(r)) resultByKey.set(resultIdOf(r), r);
      if (attemptIdOf(r)) resultByKey.set(attemptIdOf(r), r);
    }
    const bResults = bRefs.map((ref) => resultByKey.get(ref));
    assert.ok(bResults.every(Boolean), "learner B linked official results must be readable");
    assert.deepEqual(bResults.map((r) => Number(r.score)).sort((x, y) => x - y), [0, 10],
      "learner B official scores must be original 0 and retest 10");
    assert.ok(bResults.every((r) => String(r.userId || r.UserID) === String(b.learnerId)),
      "learner B results must belong to learner B");

    const hcktLocked = data.records.filter((r) => r.type === "register" && r.status === "locked" &&
      registerUnitOf(r) === SEPARATE_UNIT && String(r.payload?.period) === VERIFY_PERIOD);
    assert.ok(hcktLocked.length >= 1,
      "HC-KT 2026-12 locked register is not readable (role=admin may be required for cross-unit scope)");
    const hckt = hcktLocked[0];
    const hcktResult = resultByKey.get(String(hckt.payload?.sourceRef || ""));
    assert.ok(hcktResult, "HC-KT locked register source official result must be readable");
    assert.equal(String(hcktResult.userId || hcktResult.UserID), String(hckt.learnerId),
      "HC-KT source result learner mismatch");

    const duplicateExams = VERIFY_HCKT_EXAM_IDS.map((id) => data.exams.find((e) => e.id === id));
    assert.ok(duplicateExams.every(Boolean),
      `duplicate HC-KT exams must both exist: ${VERIFY_HCKT_EXAM_IDS.join(", ")}`);
    assert.ok(VERIFY_HCKT_EXAM_IDS.includes(String(hcktResult.examId || hcktResult.ExamID)),
      "HC-KT locked register source must come from one of the duplicate HC-KT exams");
    const duplicateResultIds = new Set(Object.values(data.duplicateResults)
      .flatMap((x) => x.items.map(resultIdOf)));
    assert.ok(duplicateResultIds.has(resultIdOf(hcktResult)),
      "per-exam assessment_results filter must return the HC-KT source result");

    const appeal = byId.get(`${VERIFY_SLUG}-appeal-b`);
    const phucTra = byId.get(`${VERIFY_SLUG}-phuc-tra`);
    assert.ok(appeal && phucTra, "existing appeal/phúc tra inspection rows are missing");
    assert.deepEqual([appeal.payload?.kind, appeal.status, String(appeal.payload?.period)],
      ["appeal", "closed", VERIFY_PERIOD], "learner B appeal fixture");
    assert.deepEqual([phucTra.payload?.kind, phucTra.status, String(phucTra.payload?.period)],
      ["inspection", "closed", VERIFY_PERIOD], "phúc tra fixture");
    assert.ok(!phucTra.learnerId, "phúc tra must not carry a fake learner");
    assert.ok(!data.records.some((r) => verifyProbeIds.includes(r.id)),
      "a verify-existing probe record already exists; inspect TEST before probing again");
    assert.ok(!data.official.items.some((r) => attemptIdOf(r) === "verify-existing-hckt-after-lock"),
      "verify-existing official-submit probe result already exists; inspect TEST first");
    return { yen, b, bAggregate, bRefs, bResults, hcktLocked, hckt, hcktResult,
      duplicateExams, appeal, phucTra };
  };

  const initial = await snapshot(true);
  const fixture = fixtureOf(initial);
  const names = new Map();
  for (const u of initial.report.users) names.set(String(u.id), u.fullName || u.name || "");
  for (const p of initial.report.assignment.items)
    if (p.assignedToUserId && p.learnerName) names.set(String(p.assignedToUserId), p.learnerName);
  const inspections = initial.records.filter((r) => r.type === "inspection" &&
    String(r.payload?.period) === VERIFY_PERIOD &&
    (registerUnitOf(r) === YEN_THE_UNIT || registerUnitOf(r) === SEPARATE_UNIT));
  const dump = {
    backend: "pinned TEST (src/config/previewBackend.ts)",
    build: health.build || null,
    adminRole: admin.user.role,
    period: VERIFY_PERIOD,
    duplicateHcktExams: fixture.duplicateExams.map((e) => ({
      id: e.id, title: e.title, assessmentType: e.assessmentType,
      lifecycleStatus: e.lifecycleStatus, status: e.status,
      assignedUserCount: (e.assignedUserIds || []).length,
      officialResultCount: initial.duplicateResults[e.id].total,
    })),
    yenTheRegisters: fixture.yen.map((r) => ({
      id: r.id, learnerId: r.learnerId, learnerName: names.get(String(r.learnerId)) || "",
      unit: registerUnitOf(r), period: r.payload?.period, status: r.status,
      result: r.payload?.result, sourceRef: r.payload?.sourceRef, sourceRefs: refsOf(r),
      aggregate: parseJson(r.payload?.aggregate, null), version: r.version,
    })),
    learnerBResults: fixture.bResults.map((r) => ({
      resultId: resultIdOf(r), attemptId: attemptIdOf(r), examId: r.examId || r.ExamID,
      learnerId: r.userId || r.UserID, score: Number(r.score), classification: r.classification,
      submittedAt: r.submittedAt || r.SubmittedAt,
    })).sort((a, b) => a.score - b.score),
    hcktLockedRegisters: fixture.hcktLocked.map((r) => ({
      id: r.id, learnerId: r.learnerId, learnerName: names.get(String(r.learnerId)) || "",
      unit: registerUnitOf(r), period: r.payload?.period, status: r.status,
      result: r.payload?.result, sourceRef: r.payload?.sourceRef, sourceRefs: refsOf(r),
      version: r.version,
    })),
    inspections: inspections.map((r) => ({
      id: r.id, kind: r.payload?.kind, unit: registerUnitOf(r) || r.unit,
      period: r.payload?.period, status: r.status, learnerId: r.learnerId || "",
      linkedRef: r.payload?.linkedRef || "", linkedType: r.payload?.linkedType || "",
      outcome: r.payload?.outcome || "", version: r.version,
    })),
    reportSummary: {
      qualityCounts: initial.qualityCounts,
      yenTheRegisterOpen: fixture.yen.filter((r) => r.status === "open").length,
      yenTheRegisterLocked: 0,
      hcktRegisterLocked: fixture.hcktLocked.length,
      inspectionFixtureClosed: [fixture.appeal, fixture.phucTra].filter((r) => r.status === "closed").length,
      assignmentReport: {
        total: initial.report.assignment.total,
        completed: initial.report.assignment.raw.completed ?? null,
        incomplete: initial.report.assignment.raw.incomplete ?? null,
      },
      centralizedReport: {
        sessions: initial.report.centralized.sessions ?? null,
        participants: initial.report.centralized.participants ?? null,
        present: initial.report.centralized.present ?? null,
        absent: initial.report.centralized.absent ?? null,
        excused: initial.report.centralized.excused ?? null,
      },
      examsTotal: initial.exams.length,
      officialResultsTotal: initial.official.total,
    },
    csvEquivalent: {
      registerCsv: registerCsv([...fixture.yen, ...fixture.hcktLocked], names),
      inspectionReportCsv: inspectionCsv(inspections, names),
    },
  };

  await expectFail("invalid token me (verify-existing)",
    call("me", {}, { token: "verify-existing-invalid-token" }), /phiên|SESSION|hết hạn|không hợp lệ/i);

  const stateLearner = state?.learners?.D?.username && state?.learners?.D?.password
    ? state.learners.D : null;
  const learnerCredential = LEARNER_CREDENTIAL || stateLearner;
  let learner = null;
  let learnerReflection = null;
  if (learnerCredential) {
    learner = await login(learnerCredential.username, learnerCredential.password);
    if (learner.user.role !== "member") {
      skipped.push(`learner RBAC/self-review: supplied credential role is ${learner.user.role}, not synthetic member`);
      learner = null;
    } else {
      await expectFail("learner calls admin_list_militia (verify-existing)",
        call("admin_list_militia", {}, { token: learner.token }), /quyền|FORBIDDEN|phạm vi/i);
      await expectFail("learner calls admin_assignment_report (verify-existing)",
        call("admin_assignment_report", { page: 1, pageSize: 1 }, { token: learner.token }),
        /quyền|FORBIDDEN|phạm vi/i);
      const own = initial.records.filter((r) => r.type === "reflection" &&
        String(r.learnerId) === String(learner.user.id));
      learnerReflection = own.find((r) => r.status === "submitted") || own[0] || null;
      if (!learnerReflection)
        skipped.push("reflection self-review: synthetic learner has no existing reflection in TEST data");
    }
  } else {
    skipped.push("learner RBAC/reflection self-review: credential-dependent " +
      "(supply CDS_WP03_TEST_LEARNER_USERNAME/PASSWORD or existing --state with learners.D)");
  }

  const stateHckt = state?.separateLock?.username && state?.separateLock?.password
    ? state.separateLock : null;
  const hcktCredential = HCKT_CREDENTIAL || stateHckt;
  let hcktLearner = null;
  if (hcktCredential) {
    hcktLearner = await login(hcktCredential.username, hcktCredential.password);
    assert.equal(String(hcktLearner.user.id), String(fixture.hckt.learnerId),
      "supplied HC-KT credential does not belong to the locked-register learner");
  }

  if (!WRITE) {
    skipped.push("concurrent/retry register B, locked HC-KT forbidden writes, operation conflict, " +
      "reflection self-review and official-submit probes: write opt-ins missing " +
      "(need BOTH --confirm-test-writes AND CDS_WP03_B4_ALLOW_TEST_WRITES=1)");
  } else {
    // Concurrent/retry register B: same record/source, then different
    // record ids ("different op") with ResultID/AttemptID aliases for the
    // same learner+period business key. Backend must return the one row.
    const bRetest = fixture.bResults.find((r) => Number(r.score) === 10);
    const bOriginal = fixture.bResults.find((r) => Number(r.score) === 0);
    // quality_record_upsert has no operationId field: the deterministic
    // retry record id + sourceRef is the operation identity here.
    const sameOp = await Promise.all([0, 1, 2].map(() =>
      call("quality_record_upsert", { record: {
        id: `${VERIFY_SLUG}-register-b-verify-same-op`, type: "register",
        learnerId: fixture.b.learnerId, status: "open",
        payload: { learnerId: fixture.b.learnerId, sourceRef: resultIdOf(bRetest) },
      } }, { token: admin.token, idempotent: true, concurrent: true })));
    assert.ok(sameOp.every((r) => r.record?.id === fixture.b.id && r.record?.status === "open"),
      "same-op concurrent register B retries must return the existing open row");
    const aliasRefs = [resultIdOf(bRetest), attemptIdOf(bRetest), attemptIdOf(bOriginal)];
    const diffOp = await Promise.all(aliasRefs.map((sourceRef, i) =>
      call("quality_record_upsert", { record: {
        id: `${VERIFY_SLUG}-register-b-verify-retry-${i + 1}`, type: "register",
        learnerId: fixture.b.learnerId, status: "open",
        payload: { learnerId: fixture.b.learnerId, sourceRef },
      } }, { token: admin.token, idempotent: true, concurrent: true })));
    assert.ok(diffOp.every((r) => r.record?.id === fixture.b.id && r.record?.status === "open"),
      "different-op/alias concurrent register B retries must dedupe to the existing open row");
    console.log("  concurrent/retry register B ok: same op + different ids + ResultID/AttemptID aliases -> one row");

    // Forbidden writes into locked HC-KT 2026-12. None of these may lock
    // Yên Thế, unlock HC-KT, or create a new period/cohort.
    const hckt = fixture.hckt;
    await expectFail("adjust locked HC-KT register (verify-existing)",
      call("quality_record_upsert", { record: {
        id: hckt.id, type: "register", learnerId: hckt.learnerId, status: "locked",
        payload: { ...hckt.payload,
          result: hckt.payload?.result === "Giỏi" ? "Đạt" : "Giỏi",
          adjustmentBasis: "verify-existing quyết định muộn" },
      }, expectedVersion: hckt.version }, { token: admin.token }), /REGISTER_LOCKED|đã khóa/);
    await expectFail("re-aggregate into locked HC-KT register (verify-existing)",
      call("quality_record_upsert", { record: {
        id: "verify-existing-hckt-register-reaggregate", type: "register",
        learnerId: hckt.learnerId, status: "open",
        payload: { learnerId: hckt.learnerId, sourceRef: hckt.payload?.sourceRef },
      } }, { token: admin.token }), /REGISTER_LOCKED|đã khóa/);
    await expectFail("period-bearing official assessment record in locked HC-KT period (verify-existing)",
      call("quality_record_upsert", { record: {
        id: "verify-existing-hckt-assessment", type: "assessment",
        learnerId: hckt.learnerId, status: "recorded",
        payload: { learnerId: hckt.learnerId, period: VERIFY_PERIOD, mission: 5,
          evidence: "verify-existing biên bản muộn" },
      } }, { token: admin.token }), /REGISTER_LOCKED|đã khóa/);
    // Inspection dossiers may be opened for a locked period by design, but
    // a mismatched linkage must be rejected and must never rewrite the
    // locked register.
    await expectFail("inspection appeal with mismatched locked-period linkage (verify-existing)",
      call("quality_record_upsert", { record: {
        id: "verify-existing-hckt-appeal-mismatch", type: "inspection",
        learnerId: hckt.learnerId, status: "prepared",
        payload: { kind: "appeal", learnerId: hckt.learnerId,
          linkedRef: resultIdOf(bOriginal), period: VERIFY_PERIOD,
          basis: "verify-existing đơn phúc khảo sai liên kết" },
      } }, { token: admin.token }),
      /INSPECTION_SOURCE_MISMATCH|INSPECTION_SOURCE_NOT_FOUND|FORBIDDEN|không thuộc|phạm vi/i);
    if (!hcktLearner) {
      skipped.push("official assessment_submit into locked HC-KT: credential-dependent " +
        "(supply CDS_WP03_TEST_HCKT_USERNAME/PASSWORD or existing --state separateLock)");
    } else if (new Date().toISOString().slice(0, 7) !== VERIFY_PERIOD) {
      skipped.push(`official assessment_submit into locked HC-KT: current period is not ${VERIFY_PERIOD}; ` +
        "submitting now could create a new period, so it is not probed");
    } else {
      await expectFail("new official submit in locked HC-KT period (verify-existing)",
        call("assessment_submit", {
          examId: String(fixture.hcktResult.examId || fixture.hcktResult.ExamID),
          attemptId: "verify-existing-hckt-after-lock", answers: {},
        }, { token: hcktLearner.token }), /REGISTER_LOCKED|đã khóa/);
    }

    // Operation conflict: reuse the existing cohort assignment operationId
    // with a different deadline. Only probed when that operation is proven
    // to exist in the assignment report, so it cannot create an assignment.
    const participants = initial.report.assignment.items.filter(
      (p) => p.operationId === `${VERIFY_SLUG}-assign`);
    const bParticipant = participants.find((p) => String(p.assignedToUserId) === String(fixture.b.learnerId));
    if (!bParticipant) {
      skipped.push("operation conflict: existing cohort assignment operationId not found in assignment report");
    } else {
      const plan = initial.records.find((r) => r.id === bParticipant.planId);
      const planEnds = Date.parse(plan?.payload?.endsAt || "");
      const existingDeadline = Date.parse(bParticipant.deadline || "");
      let candidate = Math.max(existingDeadline + 864e5, Date.now() + 3600e3);
      if (Number.isFinite(planEnds) && candidate > planEnds) candidate = planEnds - 3600e3;
      if (!Number.isFinite(candidate) || candidate <= Date.now() || candidate === existingDeadline) {
        skipped.push("operation conflict: no future deadline remains inside the existing plan window");
      } else {
        await expectFail("assign operationId reused with different payload (verify-existing)",
          call("admin_assign_militia", {
            targetType: "topic", topicId: bParticipant.topicId, lessonId: bParticipant.lessonId,
            planId: bParticipant.planId, scope: "users",
            recipientUserIds: fixture.yen.map((r) => r.learnerId),
            participantUserIds: fixture.yen.map((r) => r.learnerId),
            deadline: new Date(candidate).toISOString(), required: true,
            operationId: `${VERIFY_SLUG}-assign`, note: VERIFY_PREFIX,
          }, { token: admin.token }), /OPERATION_CONFLICT/);
      }
    }

    if (learner && learnerReflection) {
      await expectFail("learner self-reviews reflection (verify-existing)",
        call("quality_record_upsert", { record: {
          id: learnerReflection.id, type: "reflection", learnerId: learner.user.id,
          status: "reviewed", payload: learnerReflection.payload,
        }, expectedVersion: learnerReflection.version }, { token: learner.token }),
        /REFLECTION_SELF_REVIEW_FORBIDDEN|tự duyệt|quản lý/i);
    } else if (learnerCredential && !learnerReflection) {
      // Already recorded above as state-dependent.
    }

    const after = await snapshot(false);
    const afterFixture = fixtureOf(after);
    assert.equal(afterFixture.b.version, fixture.b.version, "register B version must not change on retries");
    assert.equal(afterFixture.hckt.version, fixture.hckt.version, "locked HC-KT register version must not change");
    assert.equal(afterFixture.hckt.payload?.result, fixture.hckt.payload?.result,
      "locked HC-KT register result must not change");
    assert.equal(after.records.filter((r) => r.type === "register" &&
      String(r.learnerId) === String(fixture.b.learnerId) &&
      String(r.payload?.period) === VERIFY_PERIOD).length, 1,
      "exactly one register B row after concurrent retries");
    assert.equal(after.records.filter((r) => r.type === "register" &&
      String(r.learnerId) === String(fixture.hckt.learnerId) &&
      String(r.payload?.period) === VERIFY_PERIOD).length,
      initial.records.filter((r) => r.type === "register" &&
        String(r.learnerId) === String(fixture.hckt.learnerId) &&
        String(r.payload?.period) === VERIFY_PERIOD).length,
      "HC-KT register row count must not change on forbidden probes");
    for (const examId of VERIFY_HCKT_EXAM_IDS)
      assert.equal(after.duplicateResults[examId].total, initial.duplicateResults[examId].total,
        `${examId} official result count must not change`);
    console.log("  read-back ok: Yên Thế A-D open, HC-KT locked unchanged, no probe records/results created");
  }

  console.log(JSON.stringify({
    result: skipped.length
      ? "WP03 BATCH4 VERIFY-EXISTING PASS WITH SKIPS"
      : "WP03 BATCH4 VERIFY-EXISTING PASS",
    mode: WRITE ? "verify-existing with write probes" : "verify-existing dry/read",
    skipped,
    dump,
    cleanup: "none (existing TEST fixtures only; no cohort/period created, Yên Thế not locked, HC-KT not unlocked)",
  }, null, 2));
  console.log(lockNote(true));
}
if (VERIFY_EXISTING) {
  await verifyExisting();
  process.exit(0);
}

// --------------------------------------------------------------- dry-run ---
const REQUIRED_ACTIONS = [
  "login", "me", "change_password", "admin_list_militia", "admin_bulk_create_militia",
  "admin_confirm_handover", "admin_assign_militia", "my_assignments", "admin_assignment_report",
  "assignment_progress", "assessment_questions_list", "assessment_question_upsert",
  "assessment_question_transition", "assessment_exam_upsert", "assessment_exam_approve",
  "assessment_exam_publish", "assessment_exams", "assessment_exam_start", "assessment_submit",
  "assessment_results", "remedial_assign", "remediation_comparison", "centralized_create",
  "centralized_sessions", "centralized_transition", "centralized_register",
  "centralized_attendance", "centralized_makeup", "centralized_report", "interactive_answer",
  "interactive_aggregate", "quality_records_list", "quality_record_upsert",
];
async function preflight() {
  const health = await read("system.health", {});
  assert.equal(health.ok, true, "system.health not ok");
  const required = SEPARATE_LOCK
    ? [...REQUIRED_ACTIONS, "register", "admin_list_users", "admin_set_status", "admin_reset_password"]
    : REQUIRED_ACTIONS;
  const missing = required.filter((a) => !(health.actions || []).includes(a));
  assert.deepEqual(missing, [], `TEST backend missing actions (deploy current TEST Apps Script first): ${missing.join(", ")}`);
  const persistence = await read("persistence.health", {});
  assert.equal(persistence.ok, true, "persistence.health not ok");
  const admin = await login(ADMIN_USERNAME, ADMIN_PASSWORD);
  assert.ok(["admin", "political_officer"].includes(admin.user.role),
    `admin account role must be admin/political_officer, got ${admin.user.role}`);
  const [militia, quality, questions, exams, sessions, report, results] = [
    await read("admin_list_militia", {}, admin.token),
    await read("quality_records_list", {}, admin.token),
    await read("assessment_questions_list", { page: 1, pageSize: 1 }, admin.token),
    await read("assessment_exams", {}, admin.token),
    await read("centralized_sessions", { page: 1, pageSize: 1 }, admin.token),
    await read("admin_assignment_report", { page: 1, pageSize: 1 }, admin.token),
    await read("assessment_results", { assessmentType: "official", page: 1, pageSize: 1 }, admin.token),
  ];
  const byType = {};
  for (const r of quality.records || []) byType[r.type] = (byType[r.type] || 0) + 1;
  const period = new Date().toISOString().slice(0, 7);
  // Lock scope is unit+period: HC-KT locked must never read as Yên Thế locked.
  const lockedUnitPeriod = (unit, p) => (quality.records || []).some(
    (r) => r.type === "register" && r.status === "locked" && !r.deletedAt &&
      registerUnitOf(r) === unit && String(r.payload?.period || "") === p);
  const lockedNow = lockedUnitPeriod(YEN_THE_UNIT, period);
  const separateLockedNow = lockedUnitPeriod(SEPARATE_UNIT, SEPARATE_LOCK_PERIOD);
  console.log(JSON.stringify({
    mode: WRITE ? "write" : "dry-run",
    backend: "pinned TEST (src/config/previewBackend.ts)",
    build: health.build || null, adminRole: admin.user.role,
    counts: {
      militia: (militia.users || []).length, qualityRecords: (quality.records || []).length,
      qualityByType: byType, questions: questions.total ?? null,
      exams: exams.total ?? (exams.items || []).length,
      sessions: sessions.total ?? (sessions.items || []).length,
      assignmentParticipants: report.total ?? null, officialResults: results.total ?? null,
    },
    currentPeriod: period,
    yenTheCurrentPeriodRegisterLocked: lockedNow,
    separateUnitLock: {
      unit: SEPARATE_UNIT, period: SEPARATE_LOCK_PERIOD, alreadyLocked: separateLockedNow,
      optIn: SEPARATE_LOCK, only: SEPARATE_ONLY,
      adminRoleOk: admin.user.role === "admin",
      periodIsCurrent: period === SEPARATE_LOCK_PERIOD,
    },
  }, null, 2));
  console.log(lockNote(false));
  return { admin, lockedNow, period, separateLockedNow };
}

if (!WRITE) {
  await preflight();
  console.log("DRY-RUN PASS: health/login/read counts only; no business writes. " +
    "To run writes: --confirm-test-writes AND CDS_WP03_B4_ALLOW_TEST_WRITES=1.");
  process.exit(0);
}

// ------------------------------------------------------------ write flow ---
const { admin, lockedNow, period: currentPeriod } = await preflight();
assert.equal(lockedNow, false,
  `${YEN_THE_UNIT} current-period register is already locked on shared TEST; official exam/register writes would be refused. ` +
  "Do not unlock from here — wait for the next period or use an isolated TEST.");
if (SEPARATE_LOCK) {
  assert.equal(currentPeriod, SEPARATE_LOCK_PERIOD,
    `separate-unit lock is owner-chosen for ${SEPARATE_UNIT} ${SEPARATE_LOCK_PERIOD} only; ` +
    `current period is ${currentPeriod}, so a new owner choice is needed before locking. Nothing was locked.`);
  assert.equal(admin.user.role, "admin",
    "separate-unit lock needs a role=admin TEST account: a Yên Thế political_officer cannot approve " +
    `a ${SEPARATE_UNIT} learner or write/lock another unit's register. Nothing was locked.`);
  assert.notEqual(SEPARATE_UNIT, YEN_THE_UNIT);
}
saveState();
const P = state.prefix;                       // TEST-WP03-B4-<ts>
const slug = P.toLowerCase();                 // deterministic id stem
const topicId = `${slug}-topic`;
const ids = state.ids;
ids.plan ||= `${slug}-plan`;
ids.lesson ||= `${slug}-lesson`;
ids.exam ||= `${slug}-exam`;
ids.prompt ||= `${slug}-prompt`;
ids.questionIds ||= Array.from({ length: 10 }, (_, i) => `${slug}-q${String(i + 1).padStart(2, "0")}`);
const now = Date.now();
state.times ||= {
  planStarts: new Date(now - 864e5).toISOString(), planEnds: new Date(now + 30 * 864e5).toISOString(),
  sessionStarts: new Date(now - 30 * 60e3).toISOString(), sessionEnds: new Date(now + 2 * 3600e3).toISOString(),
  promptOpens: new Date(now - 5 * 60e3).toISOString(), promptCloses: new Date(now + 30 * 60e3).toISOString(),
  examStarts: new Date(now - 3600e3).toISOString(), examEnds: new Date(now + 864e5).toISOString(),
  deadline: new Date(now + 7 * 864e5).toISOString(),
};
saveState();
console.log(`run ${P} state ${statePath} (chmod 600)`);

const qualityList = async (token = admin.token) => (await read("quality_records_list", {}, token)).records || [];
const findRecord = async (id, token) => (await qualityList(token)).find((r) => r.id === id) || null;
async function listSessions() {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const r = await read("centralized_sessions", { page, pageSize: 200 }, admin.token);
    out.push(...(r.items || []));
    if (out.length >= (r.total ?? out.length) || !(r.items || []).length) break;
  }
  return out;
}
async function upsertRecord(token, record, expectedVersion) {
  const r = await write("quality_record_upsert", { record, expectedVersion }, token);
  assert.ok(r.record?.id, `quality_record_upsert ${record.id}: record missing in response`);
  return r.record;
}
/** Create if absent, then walk the status chain with read-back each hop. */
async function ensureRecord(token, base, chain, patchFor = () => ({})) {
  let cur = await findRecord(base.id, token);
  if (!cur) cur = await upsertRecord(token, { ...base, status: chain[0] });
  for (const target of chain) {
    cur = (await findRecord(base.id, token)) || cur;
    if (chain.indexOf(cur.status) >= chain.indexOf(target)) continue;
    cur = await upsertRecord(token,
      { id: cur.id, type: cur.type, learnerId: cur.learnerId, status: target,
        payload: { ...cur.payload, ...patchFor(target, cur) } }, cur.version);
    assert.equal(cur.status, target, `${base.id}: expected status ${target}`);
  }
  return (await findRecord(base.id, token)) || cur;
}

// Cohort A/B/C/D ------------------------------------------------------------
const COHORT = [
  { key: "A", villageId: "YT01", militiaCategory: "mobile", attendance: "present", examCorrect: 10, quizCorrect: 8 },
  { key: "B", villageId: "YT02", militiaCategory: "on_site", attendance: "present", examCorrect: 0, quizCorrect: 6 },
  { key: "C", villageId: "YT03", militiaCategory: "first_year", attendance: "absent", examCorrect: 5, quizCorrect: 7 },
  { key: "D", villageId: "YT04", militiaCategory: "specialist", attendance: "excused", examCorrect: 4, quizCorrect: 5 },
];
for (const c of COHORT) {
  state.learners[c.key] ||= {
    username: `twp03b4${state.ts}${c.key.toLowerCase()}`,
    password: `B4${randomBytes(9).toString("hex")}a1`,
  };
  secrets.add(state.learners[c.key].password);
}
saveState();

// Separate-unit lock proof (owner choice): Phòng HC-KT 2026-12 only.
// Deterministic synthetic ids/username => idempotent and resumable; the
// Yên Thế register is asserted open/writable afterwards, never locked.
async function separateUnitLockStep() {
  assert.equal(SEPARATE_LOCK, true);
  assert.notEqual(SEPARATE_UNIT, YEN_THE_UNIT, "separate lock unit must never be Yên Thế");
  const stem = "test-wp03-b4-hckt-202612";
  const topicIdH = `${stem}-topic`;
  const examIdH = `${stem}-exam`;
  const attemptIdH = `${stem}-exam-attempt`;
  const registerIdH = `${stem}-register`;
  const questionIdsH = Array.from({ length: 10 }, (_, i) => `${stem}-q${String(i + 1).padStart(2, "0")}`);
  const answersH = (correct) => Object.fromEntries(questionIdsH.map((q, i) => [q, [i < correct ? 1 : 0]]));
  state.separateLock ||= {
    unit: SEPARATE_UNIT, period: SEPARATE_LOCK_PERIOD,
    username: "twp03b4hckt202612",
    password: `B4${randomBytes(9).toString("hex")}a1`,
  };
  const SL = state.separateLock;
  assert.equal(SL.unit, SEPARATE_UNIT); assert.equal(SL.period, SEPARATE_LOCK_PERIOD);
  secrets.add(SL.password); saveState();

  let records = await qualityList();
  const lockedHckt = records.filter((r) => r.type === "register" && r.status === "locked" &&
    registerUnitOf(r) === SEPARATE_UNIT && String(r.payload?.period || "") === SEPARATE_LOCK_PERIOD);
  let registerRow = records.find((r) => r.id === registerIdH) || null;
  if (lockedHckt.length && !registerRow) {
    throw new Error(`${SEPARATE_UNIT} ${SEPARATE_LOCK_PERIOD} is already locked by other register row(s) ` +
      `(${lockedHckt.map((r) => r.id).join(", ")}); refusing to create a second synthetic learner. ` +
      "Resume with the original state file or inspect TEST first. Yên Thế was not touched.");
  }
  if (registerRow) {
    assert.equal(registerUnitOf(registerRow), SEPARATE_UNIT, "deterministic register row is not HC-KT; aborting");
    assert.equal(String(registerRow.payload?.period || ""), SEPARATE_LOCK_PERIOD);
  }
  assert.ok(!records.some((r) => r.type === "register" && r.status === "locked" &&
    registerUnitOf(r) === YEN_THE_UNIT && String(r.payload?.period || "") === SEPARATE_LOCK_PERIOD),
    "Yên Thế register is locked; this harness must never lock or rely on locking Yên Thế");

  // Create/activate the synthetic HC-KT learner (public register creates a
  // pending member in the canonical unit, no village/category; admin approves).
  const listUsers = async () => (await read("admin_list_users", {}, admin.token)).users || [];
  let user = (await listUsers()).find((u) => u.username === SL.username) || null;
  if (!user) {
    await write("register", {
      name: "TEST-WP03-B4 HC-KT Học viên tổng hợp", username: SL.username,
      unit: SEPARATE_UNIT, password: SL.password,
    }, null);
    user = (await listUsers()).find((u) => u.username === SL.username) || null;
  }
  assert.ok(user?.id, "synthetic HC-KT learner not found after register");
  assert.match(String(user.fullName || user.name || ""), /^TEST-WP03-B4 HC-KT/,
    "deterministic username belongs to a non-synthetic account; refusing to activate/reset it");
  assert.equal(canonicalUnit(user.organizationName || user.unit || user.unitId), SEPARATE_UNIT,
    "synthetic learner is not in Phòng HC-KT; refusing to move accounts between units");
  if (user.status !== "active") {
    await write("admin_set_status", { id: user.id, status: "active" }, admin.token);
    user = (await listUsers()).find((u) => u.id === user.id) || user;
    assert.equal(user.status, "active", "synthetic HC-KT learner was not activated");
  }
  SL.id = user.id; saveState();
  if (registerRow) assert.equal(String(registerRow.learnerId), String(user.id),
    "deterministic HC-KT register belongs to another learner; aborting");
  let session;
  try {
    session = await login(SL.username, SL.password);
  } catch {
    // Resume after state loss / handover pending: admin resets ONLY this
    // verified synthetic account, confirms handover, learner sets the
    // state-file password. No credential is guessed or logged.
    const temporary = `B4${randomBytes(9).toString("hex")}a1`;
    secrets.add(temporary);
    await write("admin_reset_password", { id: user.id, temporaryPassword: temporary }, admin.token);
    await write("admin_confirm_handover", { id: user.id, identityVerified: true }, admin.token);
    const temp = await login(SL.username, temporary);
    await write("change_password", { currentPassword: temporary, newPassword: SL.password }, temp.token);
    session = await login(SL.username, SL.password);
  }
  assert.equal(session.user.id, user.id);
  assert.equal(canonicalUnit(session.user.organizationName || session.user.unit || session.user.unitId), SEPARATE_UNIT);

  // Dedicated official exam for the HC-KT learner (cohort exam audience is
  // the Yên Thế cohort and published exams are immutable).
  const listedQ = await read("assessment_questions_list", { topicId: topicIdH, page: 1, pageSize: 100 }, admin.token);
  const byIdQ = new Map((listedQ.items || []).map((q) => [q.id, q]));
  for (const [i, qid] of questionIdsH.entries()) {
    if (!byIdQ.has(qid)) {
      await write("assessment_question_upsert", { question: {
        id: qid, topicId: topicIdH, type: "single", questionText: `TEST-WP03-B4 HC-KT Câu ${i + 1}?`,
        options: ["Sai", "Đúng", "Chưa rõ"], correctAnswers: [1],
        explanation: `TEST-WP03-B4 HC-KT giải thích ${i + 1}`, difficulty: "Trung bình",
        source: "TEST-WP03-B4 tài liệu kiểm thử", versionLabel: "B4-HCKT-1",
        assessmentTypes: ["review", "mock", "official"],
      } }, admin.token);
      byIdQ.set(qid, { id: qid, bankStatus: "draft" });
    }
    for (const target of ["approved", "published"]) {
      const cur = byIdQ.get(qid);
      if (["approved", "published"].indexOf(cur.bankStatus) >= ["approved", "published"].indexOf(target)) continue;
      const r = await write("assessment_question_transition", { id: qid, status: target }, admin.token);
      byIdQ.set(qid, r.item);
    }
    assert.equal(byIdQ.get(qid).bankStatus, "published", `${qid} not published`);
  }
  let exam = ((await read("assessment_exams", {}, admin.token)).items || []).find((e) => e.id === examIdH) || null;
  if (!exam) {
    exam = (await write("assessment_exam_upsert", {
      id: examIdH, title: "TEST-WP03-B4 HC-KT Kiểm tra chính thức", description: "TEST-WP03-B4 separate-unit lock proof",
      topicIds: [topicIdH], durationMinutes: 60, questionCount: 10, assessmentType: "official",
      startDate: state.times.examStarts, endDate: state.times.examEnds,
      assignmentScope: "users", assignedUserIds: [user.id], allowReview: true,
    }, admin.token)).item;
  }
  for (const action of ["assessment_exam_approve", "assessment_exam_publish"]) {
    const cur = ((await read("assessment_exams", {}, admin.token)).items || []).find((e) => e.id === examIdH);
    const target = action.endsWith("approve") ? "approved" : "published";
    if (["approved", "published"].indexOf(cur.lifecycleStatus) >= ["approved", "published"].indexOf(target)) continue;
    await write(action, { id: examIdH }, admin.token);
  }

  // Official result (resume: reuse the recorded attempt, never re-grade).
  const prior = ((await read("assessment_results",
    { assessmentType: "official", examId: examIdH, page: 1, pageSize: 100 }, admin.token)).items || [])
    .find((r) => r.id === attemptIdH) || null;
  let resultId;
  if (prior) {
    assert.equal(String(prior.userId || prior.UserID || user.id), String(user.id));
    assert.equal(prior.score, 8, "recorded HC-KT official score");
    resultId = prior.ResultID || `result_${attemptIdH}`;
  } else {
    assert.ok(!registerRow || registerRow.status !== "locked",
      "HC-KT register is locked but its official result is missing; inconsistent TEST state, inspect first");
    const started = await write("assessment_exam_start", { examId: examIdH, attemptId: attemptIdH }, session.token);
    assert.equal(started.attempt.id, attemptIdH);
    const submitted = await write("assessment_submit",
      { examId: examIdH, attemptId: attemptIdH, answers: answersH(8) }, session.token);
    assert.equal(submitted.score, 8); assert.equal(submitted.gradedByBackend, true);
    resultId = submitted.resultId;
  }
  SL.resultId = resultId; SL.examId = examIdH; SL.registerId = registerIdH; saveState();

  // Register aggregate, then lock the whole HC-KT unit-period.
  registerRow = await findRecord(registerIdH);
  if (!registerRow) {
    registerRow = await upsertRecord(admin.token, {
      id: registerIdH, type: "register", learnerId: user.id, status: "open",
      payload: { learnerId: user.id, sourceRef: resultId },
    });
  }
  assert.equal(registerUnitOf(registerRow), SEPARATE_UNIT);
  assert.equal(String(registerRow.payload.period), SEPARATE_LOCK_PERIOD);
  assert.equal(String(registerRow.learnerId), String(user.id));
  if (registerRow.status === "open") {
    registerRow = await upsertRecord(admin.token,
      { id: registerIdH, type: "register", learnerId: user.id, status: "locked", payload: registerRow.payload },
      registerRow.version);
  }
  assert.equal(registerRow.status, "locked", "HC-KT register must be locked after the lock transition");
  SL.lockedAt = SL.lockedAt || new Date().toISOString(); saveState();

  // Writes into the locked HC-KT unit-period are rejected.
  const lockedNowRow = await findRecord(registerIdH);
  await expectFail("adjust locked HC-KT register",
    call("quality_record_upsert", { record: { id: registerIdH, type: "register", learnerId: user.id,
      status: "locked", payload: { ...lockedNowRow.payload, result: "Giỏi",
        adjustmentBasis: "TEST-WP03-B4 quyết định muộn" } }, expectedVersion: lockedNowRow.version },
      { token: admin.token }), /REGISTER_LOCKED|đã khóa/);
  await expectFail("re-aggregate into locked HC-KT register",
    call("quality_record_upsert", { record: { id: `${registerIdH}-retry`, type: "register",
      learnerId: user.id, status: "open", payload: { learnerId: user.id, sourceRef: resultId } } },
      { token: admin.token }), /REGISTER_LOCKED|đã khóa/);
  await expectFail("period-bearing assessment record in locked HC-KT period",
    call("quality_record_upsert", { record: { id: `${stem}-assessment-late`, type: "assessment",
      learnerId: user.id, status: "recorded",
      payload: { learnerId: user.id, period: SEPARATE_LOCK_PERIOD,
        evidence: "TEST-WP03-B4 biên bản muộn", result: "Đạt" } } }, { token: admin.token }),
    /REGISTER_LOCKED|đã khóa/);
  await expectFail("new official submit in locked HC-KT period",
    call("assessment_submit", { examId: examIdH, attemptId: `${stem}-exam-after-lock`, answers: answersH(10) },
      { token: session.token }), /REGISTER_LOCKED|đã khóa/);

  // Locked HC-KT register stays readable/exportable (client CSV shape).
  records = await qualityList();
  const lockedRead = records.find((r) => r.id === registerIdH);
  assert.equal(lockedRead.status, "locked");
  const csvOf = (rows) => ["Kỳ báo cáo,Mã người học,Kết quả,Nguồn,Họ tên người học,Trạng thái sổ,Nguồn kết quả liên kết",
    ...rows.map((r) => [r.payload?.period, r.learnerId, r.payload?.result, r.payload?.source,
      r.payload?.learnerName || "", r.status, r.payload?.sourceRef].join(","))].join("\n");
  assert.match(csvOf([lockedRead]), new RegExp(`${SEPARATE_LOCK_PERIOD}.*${resultId}`));

  // Yên Thế same period: still open, readable, exportable and writable
  // (idempotent re-aggregation of its own source returns the same open row).
  const yenRows = records.filter((r) => r.type === "register" &&
    registerUnitOf(r) === YEN_THE_UNIT && String(r.payload?.period || "") === SEPARATE_LOCK_PERIOD);
  assert.ok(yenRows.length, `no ${YEN_THE_UNIT} register row in ${SEPARATE_LOCK_PERIOD} to prove it stays open; run the full flow first`);
  assert.ok(yenRows.every((r) => r.status !== "locked"), "Yên Thế register must not be locked");
  // Writable proof only on a synthetic cohort row, never by re-aggregating
  // an arbitrary pre-existing Yên Thế register.
  const yenOpen = yenRows.find((r) => r.id === state.results?.B?.registerId && r.status === "open") ||
    yenRows.find((r) => r.status === "open" && r.payload?.sourceRef &&
      String(r.id).startsWith("test-wp03-b4-"));
  assert.ok(yenOpen, "no open synthetic Yên Thế register row; run the full flow (not --separate-unit-lock-only) first");
  const yenRecheck = await upsertRecord(admin.token, {
    id: `${yenOpen.id}-hckt-lock-recheck`, type: "register", learnerId: yenOpen.learnerId,
    status: "open", payload: { learnerId: yenOpen.learnerId, sourceRef: yenOpen.payload.sourceRef },
  });
  assert.equal(yenRecheck.id, yenOpen.id, "Yên Thế re-aggregation must dedupe to the same row");
  assert.equal(yenRecheck.status, "open", "Yên Thế register stays open after HC-KT lock");
  assert.equal(registerUnitOf(yenRecheck), YEN_THE_UNIT);
  assert.match(csvOf(yenRows), new RegExp(`${SEPARATE_LOCK_PERIOD}.*${yenOpen.payload.sourceRef}`));
  SL.yenTheRegisterId = yenOpen.id; SL.yenTheStatusAfterLock = yenRecheck.status; saveState();
  console.log(`  separate-unit lock ok: ${SEPARATE_UNIT} ${SEPARATE_LOCK_PERIOD} locked ` +
    `(register ${registerIdH}, result ${resultId}); ${YEN_THE_UNIT} register ${yenOpen.id} still open/writable`);
}

if (SEPARATE_ONLY) {
  await step("separate-unit-lock-hckt", separateUnitLockStep);
  saveState();
  console.log(JSON.stringify({
    result: "WP03 BATCH4 SEPARATE-UNIT LOCK PASS", prefix: P, stateFile: statePath,
    separateLock: { unit: SEPARATE_UNIT, period: SEPARATE_LOCK_PERIOD,
      registerId: state.separateLock.registerId, resultId: state.separateLock.resultId,
      yenTheRegisterId: state.separateLock.yenTheRegisterId,
      yenTheStatusAfterLock: state.separateLock.yenTheStatusAfterLock },
    cleanup: "none (synthetic records remain in TEST; HC-KT unit-period lock is irreversible on TEST)",
  }, null, 2));
  console.log(lockNote(true));
  process.exit(0);
}

await step("cohort-create-activate", async () => {
  const existing = (await read("admin_list_militia", {}, admin.token)).users || [];
  const missing = COHORT.filter((c) => !existing.some((u) => u.username === state.learners[c.key].username));
  if (missing.length) {
    const bulk = await write("admin_bulk_create_militia", {
      temporaryPassword: "123456",
      users: missing.map((c) => ({
        username: state.learners[c.key].username, fullName: `${P} Học viên ${c.key}`,
        villageId: c.villageId, militiaCategory: c.militiaCategory, forceStatus: "active", role: "member",
        note: P,
      })),
    }, admin.token);
    assert.equal(bulk.failedCount || 0, 0, `bulk create failed: ${JSON.stringify(bulk.failed || [])}`);
  }
  const users = (await read("admin_list_militia", {}, admin.token)).users || [];
  for (const c of COHORT) {
    const u = users.find((x) => x.username === state.learners[c.key].username);
    assert.ok(u?.id, `cohort ${c.key} not found after bulk create`);
    state.learners[c.key].id = u.id;
    if (u.mustChangePassword) {
      await write("admin_confirm_handover", { id: u.id, identityVerified: true }, admin.token);
      const temp = await login(state.learners[c.key].username, "123456");
      await write("change_password",
        { currentPassword: "123456", newPassword: state.learners[c.key].password }, temp.token);
    }
    const session = await login(state.learners[c.key].username, state.learners[c.key].password);
    assert.equal(session.user.id, u.id);
    state.learners[c.key].token = session.token;
  }
  saveState();
});
const L = (k) => state.learners[k];
const cohortIds = COHORT.map((c) => L(c.key).id);

// Plan -> lesson -> questions ----------------------------------------------
await step("plan-approved-active", () => ensureRecord(admin.token, {
  id: ids.plan, type: "plan",
  payload: {
    title: `${P} Kế hoạch giáo dục chính trị`, basis: `${P} căn cứ kiểm thử`, approver: "Ban CHQS xã",
    audience: "Dân quân tự vệ", program: `${P} chuyên đề`, startsAt: state.times.planStarts,
    endsAt: state.times.planEnds, evidenceRef: `${P} quyết định phê duyệt`,
  },
}, ["draft", "registered", "approved", "active"]));

await step("lesson-published", () => ensureRecord(admin.token, {
  id: ids.lesson, type: "lesson",
  payload: {
    title: `${P} Bài giảng`, planId: ids.plan, topicId, source: `${P} tài liệu đã duyệt`,
    instructor: "Chính trị viên", versionLabel: "B4-1", objective: `${P} mục tiêu`,
    contentMethod: "direct", content: `${P} nội dung bài giảng.`,
    reviewQuestions: `${P} câu hỏi củng cố?`, reflectionRequired: "true",
    reflectionReviewRequired: "true", quizRequired: "true",
  },
}, ["draft", "submitted", "approved", "published"]));

await step("questions-published", async () => {
  const listed = await read("assessment_questions_list", { topicId, page: 1, pageSize: 100 }, admin.token);
  const byId = new Map((listed.items || []).map((q) => [q.id, q]));
  for (const [i, qid] of ids.questionIds.entries()) {
    if (!byId.has(qid)) {
      await write("assessment_question_upsert", { question: {
        id: qid, topicId, type: "single", questionText: `${P} Câu ${i + 1}?`,
        options: ["Sai", "Đúng", "Chưa rõ"], correctAnswers: [1],
        explanation: `${P} giải thích ${i + 1}`, difficulty: "Trung bình",
        lessonId: ids.lesson, lessonTitle: `${P} Bài giảng`, source: `${P} tài liệu đã duyệt`,
        versionLabel: "B4-1", assessmentTypes: ["review", "mock", "official"],
      } }, admin.token);
      byId.set(qid, { id: qid, bankStatus: "draft" });
    }
    for (const target of ["approved", "published"]) {
      const cur = byId.get(qid);
      if (["approved", "published"].indexOf(cur.bankStatus) >= ["approved", "published"].indexOf(target)) continue;
      const r = await write("assessment_question_transition", { id: qid, status: target }, admin.token);
      byId.set(qid, r.item);
    }
    assert.equal(byId.get(qid).bankStatus, "published", `${qid} not published`);
  }
});

// Assign --------------------------------------------------------------------
const assignPayload = {
  targetType: "topic", topicId, lessonId: ids.lesson, planId: ids.plan, scope: "users",
  recipientUserIds: cohortIds, participantUserIds: cohortIds, deadline: state.times.deadline,
  required: true, operationId: `${slug}-assign`, note: P,
};
await step("assign-cohort", async () => {
  const r = await write("admin_assign_militia", assignPayload, admin.token);
  assert.equal(r.planId, ids.plan); assert.equal(r.lessonId, ids.lesson);
  for (const c of COHORT) {
    const mine = (await read("my_assignments", {}, L(c.key).token)).items || [];
    const part = mine.find((a) => a.topicId === topicId && a.operationId === assignPayload.operationId);
    assert.ok(part, `cohort ${c.key}: assignment participant missing`);
    L(c.key).assignmentParticipantId = part.id;
  }
  saveState();
});

// Centralized session + attendance + interactive ----------------------------
await step("session-published", async () => {
  let sessions = await listSessions();
  let session = sessions.find((s) => s.operationId === `${slug}-session`);
  if (!session) {
    const r = await write("centralized_create", {
      title: `${P} Buổi học tập trung`, topicId, lessonId: ids.lesson, planId: ids.plan,
      startsAt: state.times.sessionStarts, endsAt: state.times.sessionEnds,
      place: `${P} hội trường`, instructorName: "Chính trị viên", scope: "users",
      participantUserIds: cohortIds, operationId: `${slug}-session`,
    }, admin.token);
    session = r.item;
  }
  ids.session = session.id; saveState();
  for (const target of ["approved", "published"]) {
    sessions = await listSessions();
    session = sessions.find((s) => s.id === ids.session);
    if (["approved", "published", "completed"].indexOf(session.status) >= ["approved", "published"].indexOf(target)) continue;
    session = (await write("centralized_transition",
      { id: ids.session, status: target, expectedVersion: session.version }, admin.token)).item;
  }
  assert.ok(["published", "completed"].includes(session.status), `session status ${session.status}`);
  assert.deepEqual([...session.participantUserIds].sort(), [...cohortIds].sort());
});

await step("attendance", async () => {
  const before = (await listSessions()).find((s) => s.id === ids.session);
  if (before?.status === "published") {
    for (const k of ["A", "B"]) await write("centralized_register", { id: ids.session }, L(k).token);
  }
  for (const c of COHORT) {
    const already = (before?.participants || []).find((p) => p.userId === L(c.key).id);
    if (already?.attendanceStatus === c.attendance) continue; // resume read-back
    assert.equal(before?.status, "published", "attendance needs a published session");
    const r = await write("centralized_attendance", {
      id: ids.session, userId: L(c.key).id, attendanceStatus: c.attendance,
      operationId: `${slug}-att-${c.key.toLowerCase()}`, note: P,
    }, admin.token);
    assert.equal(r.item.attendanceStatus, c.attendance, `attendance ${c.key}`);
    // Present alone is not completion (no WP-01 evidence yet at this point,
    // unless a resumed run already completed the learner).
    if (c.attendance !== "present") assert.notEqual(r.item.completionStatus, "completed");
  }
});

await step("interactive", async () => {
  const existing = await findRecord(ids.prompt);
  if (!existing) {
    await upsertRecord(admin.token, {
      id: ids.prompt, type: "interactive", status: "question",
      payload: { kind: "prompt", sessionId: ids.session, planId: ids.plan, phase: "mid",
        questionId: ids.questionIds[0], opensAt: state.times.promptOpens, closesAt: state.times.promptCloses },
    });
  }
  const promptNow = await findRecord(ids.prompt);
  let agg;
  if (promptNow.status !== "closed") {
  const a = await write("interactive_answer", { promptId: ids.prompt, choice: 1 }, L("A").token);
  assert.equal(a.correct, null, "correctness must stay hidden before close");
  await write("interactive_answer", { promptId: ids.prompt, choice: 0 }, L("B").token);
  const retry = await write("interactive_answer", { promptId: ids.prompt, choice: 0 }, L("A").token);
  assert.equal(retry.idempotent, true, "second answer must be idempotent, earliest wins");
  await expectFail("absent learner answers interactive",
    call("interactive_answer", { promptId: ids.prompt, choice: 1 }, { token: L("C").token }), /NOT_PRESENT|Vắng/);
  await expectFail("excused learner answers interactive",
    call("interactive_answer", { promptId: ids.prompt, choice: 1 }, { token: L("D").token }), /NOT_PRESENT|Vắng/);
  agg = await read("interactive_aggregate", { promptId: ids.prompt }, admin.token);
  assert.deepEqual([agg.registeredParticipants, agg.participants, agg.answered, agg.unanswered], [4, 2, 2, 0]);
  assert.equal(agg.correct, null, "manager aggregate must hide correctness before close");
  }
  const prompt = await findRecord(ids.prompt);
  if (prompt.status !== "closed") {
    await upsertRecord(admin.token,
      { id: prompt.id, type: "interactive", learnerId: prompt.learnerId, status: "closed", payload: prompt.payload },
      prompt.version);
  }
  agg = await read("interactive_aggregate", { promptId: ids.prompt }, admin.token);
  assert.deepEqual([agg.answered, agg.correct, agg.incorrect], [2, 1, 1]);
});

// Reflection + quiz + completion ---------------------------------------------
async function reflection(learnerKey, suffix, assignmentId, { review = true, returnedFirst = false } = {}) {
  const id = `${slug}-refl-${suffix}`;
  let cur = await findRecord(id, L(learnerKey).token);
  if (!cur) {
    cur = await upsertRecord(L(learnerKey).token, {
      id, type: "reflection", learnerId: L(learnerKey).id, status: "submitted",
      payload: { userId: L(learnerKey).id, topicId, assignmentId,
        situationResponse: `${P} liên hệ thực tiễn ${suffix}`, commitment: `${P} cam kết ${suffix}` },
    });
  }
  if (returnedFirst && cur.status === "submitted" && !state.done[`refl-returned-${suffix}`]) {
    cur = await upsertRecord(admin.token, { id, type: "reflection", learnerId: L(learnerKey).id,
      status: "returned", payload: { ...cur.payload, reviewNote: `${P} bổ sung căn cứ` } }, cur.version);
    state.done[`refl-returned-${suffix}`] = new Date().toISOString(); saveState();
  }
  if (cur.status === "returned") {
    cur = await upsertRecord(L(learnerKey).token, { id, type: "reflection", learnerId: L(learnerKey).id,
      status: "submitted", payload: { ...cur.payload, commitment: `${P} cam kết bổ sung ${suffix}` } }, cur.version);
  }
  if (review && cur.status === "submitted") {
    cur = await upsertRecord(admin.token, { id, type: "reflection", learnerId: L(learnerKey).id,
      status: "reviewed", payload: { ...cur.payload, reviewNote: `${P} đạt` } }, cur.version);
  }
  return cur;
}
const answersFor = (correctCount) => Object.fromEntries(
  ids.questionIds.map((qid, i) => [qid, [i < correctCount ? 1 : 0]]));
async function quiz(learnerKey, suffix, assignmentId, correctCount) {
  const attemptId = `${slug}-quiz-${suffix}`;
  const r = await write("quizattempt.save", {
    attemptId, quizType: "practice", topicId, questionIds: ids.questionIds,
    answers: answersFor(correctCount), assignmentId,
    startedAt: new Date().toISOString(), submittedAt: new Date().toISOString(), device: P,
  }, L(learnerKey).token);
  assert.equal(Number(r.item.Score), correctCount, `quiz ${suffix} backend score`);
  return r.item;
}
const myAssignment = async (learnerKey, participantId) =>
  ((await read("my_assignments", {}, L(learnerKey).token)).items || []).find((a) => a.id === participantId);

await step("reflection-quiz-completion", async () => {
  await reflection("A", "a", L("A").assignmentParticipantId, { returnedFirst: true });
  await reflection("B", "b", L("B").assignmentParticipantId);
  await reflection("D", "d", L("D").assignmentParticipantId, { review: false });
  await quiz("A", "a", L("A").assignmentParticipantId, 8);
  await quiz("B", "b", L("B").assignmentParticipantId, 6);
  await quiz("D", "d", L("D").assignmentParticipantId, 5);
  for (const k of ["A", "B", "D"]) {
    await write("assignment_progress", { topicId, progressPercent: 100 }, L(k).token);
  }
  assert.equal((await myAssignment("A", L("A").assignmentParticipantId)).participantStatus, "completed");
  assert.equal((await myAssignment("B", L("B").assignmentParticipantId)).participantStatus, "completed");
  assert.notEqual((await myAssignment("D", L("D").assignmentParticipantId)).participantStatus, "completed",
    "D: unreviewed reflection + quiz 5/10 must not complete");
});

// Makeup for absent C, then session completion -------------------------------
await step("makeup-c", async () => {
  const r = await write("centralized_makeup", {
    id: ids.session, userId: L("C").id, reason: `${P} vắng buổi tập trung`,
    deadline: state.times.deadline, lessonVersion: "B4-1",
  }, admin.token);
  ids.makeupC = r.item.id; saveState();
  await reflection("C", "c-makeup", ids.makeupC);
  await quiz("C", "c-makeup", ids.makeupC, 7);
  await write("assignment_progress", { topicId, progressPercent: 100 }, L("C").token);
  assert.equal((await myAssignment("C", ids.makeupC)).participantStatus, "completed");
  assert.notEqual((await myAssignment("C", L("C").assignmentParticipantId)).participantStatus, "completed",
    "makeup evidence must not silently complete the generic assignment");
  const sessions = await listSessions();
  const session = sessions.find((s) => s.id === ids.session);
  const partC = (session.participants || []).find((p) => p.userId === L("C").id);
  assert.equal(partC.attendanceStatus, "absent", "original absence is preserved");
  assert.equal(partC.completionStatus, "completed");
  assert.equal(partC.makeupAssignmentId, ids.makeupC);
  if (session.status === "published") {
    await write("centralized_transition",
      { id: ids.session, status: "completed", expectedVersion: session.version }, admin.token);
  }
  const report = await read("centralized_report", {}, admin.token);
  const mine = (report.bySession || []).find((s) => s.sessionId === ids.session);
  assert.ok(mine, "centralized report must include the run session");
  assert.deepEqual([mine.participants, mine.present, mine.absent, mine.excused], [4, 2, 1, 1]);
  assert.equal(mine.attendanceDenominator, 3);
  assert.equal(mine.makeupRequired, 2); assert.equal(mine.makeupCompleted, 1);
});

// Official exam ---------------------------------------------------------------
await step("official-exam", async () => {
  const exams = (await read("assessment_exams", {}, admin.token)).items || [];
  let exam = exams.find((e) => e.id === ids.exam);
  if (!exam) {
    exam = (await write("assessment_exam_upsert", {
      id: ids.exam, title: `${P} Kiểm tra chính thức`, description: P, topicIds: [topicId],
      durationMinutes: 60, questionCount: 10, assessmentType: "official",
      startDate: state.times.examStarts, endDate: state.times.examEnds,
      assignmentScope: "users", assignedUserIds: cohortIds, allowReview: true,
    }, admin.token)).item;
  }
  for (const action of ["assessment_exam_approve", "assessment_exam_publish"]) {
    const cur = ((await read("assessment_exams", {}, admin.token)).items || []).find((e) => e.id === ids.exam);
    const target = action.endsWith("approve") ? "approved" : "published";
    if (["approved", "published"].indexOf(cur.lifecycleStatus) >= ["approved", "published"].indexOf(target)) continue;
    await write(action, { id: ids.exam }, admin.token);
  }
  const priorResults = ((await read("assessment_results",
    { assessmentType: "official", examId: ids.exam, page: 1, pageSize: 100 }, admin.token)).items || []);
  for (const c of COHORT) {
    const attemptId = `${slug}-exam-${c.key.toLowerCase()}`;
    const prior = priorResults.find((r) => r.id === attemptId);
    if (prior) {
      assert.equal(prior.score, c.examCorrect, `exam ${c.key} recorded score`);
      state.results[c.key] = { attemptId, resultId: prior.ResultID || `result_${attemptId}`,
        score: prior.score, classification: prior.classification, submittedAt: prior.submittedAt };
      continue;
    }
    const started = await write("assessment_exam_start", { examId: ids.exam, attemptId }, L(c.key).token);
    assert.equal(started.attempt.id, attemptId);
    assert.equal(started.questions.length, 10);
    assert.ok(started.questions.every((q) => !q.correctAnswers?.length), "snapshot must redact answers");
    const submitted = await write("assessment_submit",
      { examId: ids.exam, attemptId, answers: answersFor(c.examCorrect) }, L(c.key).token);
    assert.equal(submitted.score, c.examCorrect, `exam ${c.key} score`);
    assert.equal(submitted.gradedByBackend, true);
    state.results[c.key] = { attemptId, resultId: submitted.resultId, score: submitted.score,
      classification: submitted.classification, submittedAt: submitted.submittedAt };
  }
  saveState();
  const retry = await write("assessment_submit",
    { examId: ids.exam, attemptId: state.results.B.attemptId, answers: answersFor(0) }, L("B").token);
  assert.equal(retry.idempotent, true);
  await expectFail("exam resubmit with different answers",
    call("assessment_submit", { examId: ids.exam, attemptId: state.results.B.attemptId, answers: answersFor(10) },
      { token: L("B").token }), /ALREADY_SUBMITTED/);
});

// Register (Yên Thế rows stay open; lock is separate-unit only) ----------------
const registerId = (k) => `${slug}-register-${k.toLowerCase()}`;
async function registerFrom(learnerKey, sourceRef, idSuffix = "") {
  const r = await write("quality_record_upsert", { record: {
    id: registerId(learnerKey) + idSuffix, type: "register", learnerId: L(learnerKey).id,
    status: "open", payload: { learnerId: L(learnerKey).id, sourceRef },
  } }, admin.token);
  return r.record;
}
await step("register-aggregate", async () => {
  for (const c of COHORT) {
    const reg = await registerFrom(c.key, state.results[c.key].resultId);
    assert.equal(reg.status, "open", "Yên Thế register row must stay open (never locked by this harness)");
    assert.equal(reg.payload.sourceRef, state.results[c.key].resultId);
    assert.equal(reg.payload.result, state.results[c.key].classification);
    assert.match(String(reg.payload.period), /^\d{4}-\d{2}$/);
    state.results[c.key].registerId = reg.id;
    state.results[c.key].period = reg.payload.period;
  }
  saveState();
  await expectFail("register from missing/mock source",
    call("quality_record_upsert", { record: { id: `${slug}-register-bad`, type: "register",
      learnerId: L("A").id, status: "open",
      payload: { learnerId: L("A").id, sourceRef: `${slug}-nonexistent` } } }, { token: admin.token }),
    /REGISTER|chính thức|máy chủ|sourceRef/i);
  // Adjustment needs authority + basis; source attempt is never overwritten.
  const regD = await findRecord(state.results.D.registerId);
  if (regD.payload.manualAdjustment !== "true") {
    await expectFail("register adjustment without basis",
      call("quality_record_upsert", { record: { id: regD.id, type: "register", learnerId: L("D").id,
        status: "open", payload: { ...regD.payload, result: "Đạt" } }, expectedVersion: regD.version },
        { token: admin.token }), /ADJUSTMENT_BASIS_REQUIRED|căn cứ/);
    const adj = await upsertRecord(admin.token, { id: regD.id, type: "register", learnerId: L("D").id,
      status: "open", payload: { ...regD.payload, result: "Đạt", adjustmentBasis: `${P} quyết định điều chỉnh` } },
      regD.version);
    assert.equal(adj.payload.result, "Đạt");
    assert.equal(adj.payload.sourceRef, state.results.D.resultId, "adjustment must not overwrite source");
    assert.match(String(adj.payload.adjustmentHistory), new RegExp(P));
  }
});

// Remediation + retest for B ---------------------------------------------------
await step("remediation-retest-b", async () => {
  const assigned = await write("remedial_assign", {
    attemptId: state.results.B.resultId, topicId, deadline: state.times.deadline,
  }, admin.token);
  ids.remediationB = assigned.assignment.id; saveState();
  assert.equal(assigned.assignment.sourceAttemptId, state.results.B.resultId);
  const again = await write("remedial_assign", {
    attemptId: state.results.B.resultId, topicId, deadline: state.times.deadline,
  }, admin.token);
  assert.equal(again.assignment.id, ids.remediationB, "remedial assign must dedupe");
  await reflection("B", "b-remediation", ids.remediationB);
  await quiz("B", "b-remediation", ids.remediationB, 9);
  await write("assignment_progress", { topicId, progressPercent: 100 }, L("B").token);
  assert.equal((await myAssignment("B", ids.remediationB)).participantStatus, "completed",
    "remediation completes only with linked reflection+quiz evidence");
  const attemptId = `${slug}-retest-b`;
  const priorRetest = ((await read("assessment_results",
    { assessmentType: "official", examId: ids.exam, page: 1, pageSize: 100 }, admin.token)).items || [])
    .find((r) => r.id === attemptId);
  let retest;
  if (priorRetest) {
    retest = { score: priorRetest.score, resultId: priorRetest.ResultID || `result_${attemptId}` };
  } else {
    await write("assessment_exam_start",
      { examId: ids.exam, attemptId, remediationAssignmentId: ids.remediationB }, L("B").token);
    retest = await write("assessment_submit",
      { examId: ids.exam, attemptId, remediationAssignmentId: ids.remediationB, answers: answersFor(10) },
      L("B").token);
  }
  assert.equal(retest.score, 10);
  state.results.B.retest = { attemptId, resultId: retest.resultId, score: retest.score };
  saveState();
  const cmp = await read("remediation_comparison", { assignmentId: ids.remediationB }, admin.token);
  assert.deepEqual([cmp.comparison.before.score, cmp.comparison.after.score, cmp.comparison.delta,
    cmp.comparison.historyPreserved], [0, 10, 10, true]);
  // Re-aggregation: same register row, both source attempts, average 5.
  const reg = await registerFrom("B", retest.resultId, "-retest");
  assert.equal(reg.id, state.results.B.registerId, "retest must re-aggregate the same register row");
  const refs = JSON.parse(reg.payload.sourceRefs);
  assert.ok(refs.includes(state.results.B.resultId) && refs.includes(retest.resultId));
  assert.equal(JSON.parse(reg.payload.aggregate).averageScore, 5);
  const original = ((await read("assessment_results",
    { assessmentType: "official", examId: ids.exam, page: 1, pageSize: 100 }, admin.token)).items || [])
    .find((r) => r.id === state.results.B.attemptId);
  assert.equal(original.score, 0, "baseline attempt must never be overwritten by retest");
});

// Appeal (phúc khảo) + phúc tra -------------------------------------------------
await step("appeal-phuc-tra", async () => {
  const period = state.results.B.period;
  await expectFail("appeal linked to another learner's result",
    call("quality_record_upsert", { record: { id: `${slug}-appeal-bad`, type: "inspection",
      learnerId: L("A").id, status: "prepared",
      payload: { kind: "appeal", learnerId: L("A").id, linkedRef: state.results.B.resultId,
        period, basis: `${P} đơn phúc khảo sai người` } } }, { token: admin.token }),
    /INSPECTION_SOURCE_MISMATCH|không thuộc người học/);
  const appeal = await ensureRecord(admin.token, {
    id: `${slug}-appeal-b`, type: "inspection", learnerId: L("B").id,
    payload: { kind: "appeal", learnerId: L("B").id, linkedRef: state.results.B.resultId,
      period, basis: `${P} đơn phúc khảo của người học` },
  }, ["prepared", "submitted", "closed"],
  (target) => target === "closed"
    ? { outcome: "Giữ nguyên kết quả gốc", decisionBasis: `${P} biên bản phúc khảo` } : {});
  assert.equal(appeal.payload.linkedType, "official_result");
  assert.match(String(appeal.payload.history), /prepared/);
  const phucTra = await ensureRecord(admin.token, {
    id: `${slug}-phuc-tra`, type: "inspection",
    payload: { kind: "phuc_tra", linkedRef: state.results.B.registerId, period,
      basis: `${P} kế hoạch phúc tra kỳ`, evidenceRef: `${P} hồ sơ phúc tra` },
  }, ["prepared", "submitted", "closed"],
  (target) => target === "closed"
    ? { outcome: `${P} sổ đăng ký khớp kết quả gốc`, decisionBasis: `${P} biên bản phúc tra` } : {});
  assert.equal(phucTra.payload.kind, "inspection", "phuc_tra alias must normalize to inspection");
  assert.ok(!phucTra.learnerId, "phúc tra is a unit dossier with no learner");
  assert.equal(phucTra.payload.linkedType, "register");
});

// Reliability: negatives, relogin, concurrent idempotent retries --------------
await step("reliability", async () => {
  await expectFail("learner calls admin_list_militia",
    call("admin_list_militia", {}, { token: L("A").token }), /quyền|FORBIDDEN|phạm vi/i);
  await expectFail("learner creates plan",
    call("quality_record_upsert", { record: { id: `${slug}-plan-bad`, type: "plan", status: "draft",
      payload: { title: `${P} kế hoạch trái quyền`, basis: P, approver: P } } }, { token: L("A").token }),
    /quản lý|FORBIDDEN|quyền/i);
  await expectFail("invalid token me",
    call("me", {}, { token: `${slug}-invalid-token` }), /phiên|SESSION|hết hạn|không hợp lệ/i);
  await expectFail("assign operationId reused with different payload",
    call("admin_assign_militia",
      { ...assignPayload, deadline: new Date(Date.now() + 8 * 864e5).toISOString() }, { token: admin.token }),
    /OPERATION_CONFLICT/);
  await expectFail("learner self-approves reflection",
    (async () => {
      const cur = await findRecord(`${slug}-refl-d`, L("D").token);
      return call("quality_record_upsert", { record: { id: cur.id, type: "reflection",
        learnerId: L("D").id, status: "reviewed", payload: cur.payload },
        expectedVersion: cur.version }, { token: L("D").token });
    })(), /quản lý|FORBIDDEN|quyền/i);

  // Relogin persistence (fresh sessions see the same server state).
  const admin2 = await login(ADMIN_USERNAME, ADMIN_PASSWORD);
  const a2 = await login(L("A").username, L("A").password);
  const mine = ((await read("my_assignments", {}, a2.token)).items || [])
    .find((x) => x.id === L("A").assignmentParticipantId);
  assert.equal(mine.participantStatus, "completed");
  const refl = await findRecord(`${slug}-refl-a`, a2.token);
  assert.equal(refl.status, "reviewed");
  assert.ok((await qualityList(admin2.token)).some((r) => r.id === state.results.B.registerId));

  // Concurrent retries of the same idempotent operations: one record each.
  const assigns = await Promise.all([0, 1, 2].map(() =>
    call("admin_assign_militia", assignPayload, { token: admin.token, idempotent: true, concurrent: true })));
  assert.ok(assigns.every((r) => r.operationId === assignPayload.operationId));
  const submits = await Promise.all([0, 1, 2].map(() =>
    call("assessment_submit", { examId: ids.exam, attemptId: state.results.B.retest.attemptId,
      remediationAssignmentId: ids.remediationB, answers: answersFor(10) },
      { token: L("B").token, idempotent: true, concurrent: true })));
  assert.ok(submits.every((r) => r.resultId === state.results.B.retest.resultId && r.score === 10));
  const registers = await Promise.all([0, 1, 2].map(() =>
    call("quality_record_upsert", { record: { id: `${registerId("B")}-retest`, type: "register",
      learnerId: L("B").id, status: "open",
      payload: { learnerId: L("B").id, sourceRef: state.results.B.retest.resultId } } },
      { token: admin.token, idempotent: true, concurrent: true })));
  assert.ok(registers.every((r) => r.record.id === state.results.B.registerId));
  const all = await qualityList();
  assert.equal(all.filter((r) => r.id === state.results.B.registerId).length, 1);
  assert.equal(all.filter((r) => r.type === "register" && r.learnerId === L("B").id &&
    String(r.payload.period) === state.results.B.period).length, 1,
    "exactly one register row per learner+period after concurrent retries");
});

if (SEPARATE_LOCK) await step("separate-unit-lock-hckt", separateUnitLockStep);

saveState();
console.log(JSON.stringify({
  result: "WP03 BATCH4 E2E RUNTIME PASS", prefix: P, stateFile: statePath,
  period: state.results.B.period,
  examScores: Object.fromEntries(COHORT.map((c) => [c.key, state.results[c.key].score])),
  retestB: state.results.B.retest.score,
  registerIds: Object.fromEntries(COHORT.map((c) => [c.key, state.results[c.key].registerId])),
  sessionId: ids.session, makeupC: ids.makeupC, remediationB: ids.remediationB,
  separateLock: SEPARATE_LOCK ? { unit: SEPARATE_UNIT, period: SEPARATE_LOCK_PERIOD,
    registerId: state.separateLock.registerId, resultId: state.separateLock.resultId,
    yenTheRegisterId: state.separateLock.yenTheRegisterId,
    yenTheStatusAfterLock: state.separateLock.yenTheStatusAfterLock } : null,
  cleanup: "none (synthetic records remain in TEST under the run prefix for inspection)",
}, null, 2));
console.log(lockNote(SEPARATE_LOCK));
