// WP-06 FIX-02/04/06/07 local evidence (no network, no Production, no
// real data, no secrets printed):
//  FIX-02 Kiểm tra/Thi thử Apps Script identity + BLOCKED owner inputs.
//  FIX-04 E2E-01..06 / RBAC / Golden-25 local evidence inventory (the
//         behavioral checks live in wp06-integration + wp04-ai-golden;
//         live Admin/Learner clicks remain a separate live step).
//  FIX-06 Pre-release evidence for the 7 Release Gates on an isolated
//         local copy: migration dry-run idempotent + checksum, and a
//         synchronized frontend/Apps Script/config/data rollback
//         rehearsal that preserves transactions arising after backup,
//         with RTO/RPO measured from the rehearsal itself.
//  FIX-07 RC runbook/backend versions/artifact checksum, simulated-env
//         Preview vs Production bundle endpoint isolation, and
//         package.json duplicate script-key check.
// The 7 Release Gates themselves stay PENDING PRODUCTION AUTHORIZATION:
// this file proves the local pre-release mechanics only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync, copyFileSync, cpSync, existsSync, mkdirSync,
  mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };

// ================= FIX-02: Kiểm tra / Thi thử identity + BLOCKED ==========
check("FIX-02 Kiểm tra/Thi thử: project/env/host identified, originals absent, patches only", () => {
  const examService = read("src/services/examService.ts");
  assert.match(examService, /env\("VITE_EXAM_API_URL"\)/, "Kiểm tra env VITE_EXAM_API_URL");
  assert.match(examService, /env\("VITE_MOCK_EXAM_API_URL"\)/, "Thi thử env VITE_MOCK_EXAM_API_URL");
  assert.match(examService, /env\("VITE_TRY_EXAM_API_URL"\)/, "Thi thử fallback VITE_TRY_EXAM_API_URL");
  const previewBackend = read("src/config/previewBackend.ts");
  for (const key of ["VITE_EXAM_API_URL", "VITE_MOCK_EXAM_API_URL", "VITE_TRY_EXAM_API_URL"])
    assert.ok(previewBackend.includes(`"${key}"`), `${key} pinned to TEST on preview`);
  // Endpoint host (never the full deployment id in logs/docs evidence):
  const toml = read("netlify.toml");
  const testPin = toml.match(/CDS_PREVIEW_BACKEND_URL\s*=\s*"([^"]+)"/)?.[1] || "";
  assert.equal(new URL(testPin).hostname, "script.google.com", "Apps Script endpoint host");
  const officialPatch = read("docs/apps-script/KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs");
  const mockPatch = read("docs/apps-script/THI_THU_LEADERBOARD_LLTT_PATCH.gs");
  assert.match(officialPatch, /project Apps Script "Kiểm tra" \(VITE_EXAM_API_URL\)/);
  assert.match(mockPatch, /Thi thử \(VITE_MOCK_EXAM_API_URL \/ VITE_TRY_EXAM_API_URL\)/);
  // Patches are not originals: neither defines the project's own
  // listBanks/questions entry points, so parity cannot be proven here.
  assert.ok(!/^function doGet\s*\(/m.test(officialPatch), "Kiểm tra patch has no original doGet");
  assert.ok(!/^function handleMockListBanks_/m.test(mockPatch), "Thi thử patch has no original listBanks");
  const readme = read("docs/apps-script/README.md");
  assert.match(readme, /BE-02: ĐÃ DEPLOY TEST THẬT/, "README records BE-02 deployed TEST");
  assert.ok((readme.match(/Thiếu source gốc/g) || []).length >= 2,
    "both Kiểm tra and Thi thử originals recorded missing");
  for (const needed of ["startAttempt", "start_attempt_required", "questionsXlsx",
    "sao lưu", "giữ nguyên URL"])
    assert.ok(readme.includes(needed), `owner input list mentions ${needed}`);
});

// ================= FIX-04: E2E / RBAC / Golden-25 local inventory =========
const { GOLDEN_CASES } = await import("../src/utils/aiGolden25.ts");
check("FIX-04 E2E-01..06 + RBAC backend-local + Golden-25 evidence inventory", () => {
  const integration = read("scripts/wp06-integration.test.mts");
  for (const id of ["E2E-1", "E2E-2", "E2E-3", "E2E-4", "E2E-5", "E2E-6"])
    assert.ok(integration.includes(`check("${id} `), `${id} behavioral check exists`);
  assert.ok((integration.match(/check\("SEC-01 /g) || []).length >= 3,
    "SEC-01 RBAC matrix + exam/militia scope + backend-local store checks exist");
  assert.match(integration, /LIVE-REMAINDER: Preview browser session\/banner \+ Admin\/Learner clicks \+ deployed TEST backend RBAC/,
    "live remainder (Admin/Learner clicks, deployed TEST RBAC) stated in script");
  assert.equal(GOLDEN_CASES.length, 25, "Golden-25 fixed case set");
  const goldenTest = read("scripts/wp04-ai-golden.test.mts");
  assert.match(goldenTest, /GOLDEN_CASES/, "Golden-25 local evaluator test exists");
  assert.ok(existsSync(join(ROOT, "src/components/Wp04AiGoldenVerifier.tsx")),
    "Golden-25 live verifier component exists (wp04_ai_golden=1, live step)");
  assert.ok(existsSync(join(ROOT, "src/components/Wp03BrowserVerifier.tsx")),
    "browser verifier exists for live Admin/Learner evidence (wp03_verify=1)");
  const evidence = read("scripts/wp06-evidence.test.tsx");
  for (const id of ["E2E-01", "E2E-02", "E2E-03", "E2E-04", "E2E-05", "E2E-06"])
    assert.ok(evidence.includes(`check("${id} `), `${id} chained evidence check exists`);
  assert.match(evidence, /REGISTER_LOCKED|đã khóa/, "register-lock RBAC evidence exists");
  assert.match(evidence, /renderToStaticMarkup/, "rendered-DOM (SSR) a11y audit exists");
  assert.match(evidence, /negative control/i, "a11y auditor negative controls exist");
});

// ================= FIX-06: isolated-copy rehearsal ========================
const { MemoryQualityStore } = await import("../src/utils/educationQualityRecords.ts");
const { canonicalRole } = await import("../src/utils/roleCatalog.ts");

const work = mkdtempSync(join(tmpdir(), "wp06-release-gates-"));
try {
  const live = join(work, "live");
  const backup = join(work, "backup");
  const layers = ["frontend", "apps-script", "config", "data"] as const;
  for (const layer of layers) mkdirSync(join(live, layer), { recursive: true });

  // Frontend layer: real index.html title + versioned synthetic asset.
  const indexHtml = read("index.html");
  assert.match(indexHtml, /Trung tâm Giáo dục Chính trị số/);
  writeFileSync(join(live, "frontend/index.html"), indexHtml);
  writeFileSync(join(live, "frontend/app.js"), "/* cds frontend v1 */\n");
  // Apps Script layer: real repo sources (TEST + Production candidate +
  // Kiểm tra/Thi thử patches) copied, never deployed.
  for (const f of ["CDS_PHASE02_TEST_APPS_SCRIPT.gs", "PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs",
    "KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs", "THI_THU_LEADERBOARD_LLTT_PATCH.gs"])
    copyFileSync(join(ROOT, "docs/apps-script", f), join(live, "apps-script", f));
  // Config layer: names/structure only (.env.example carries placeholders).
  copyFileSync(join(ROOT, "netlify.toml"), join(live, "config/netlify.toml"));
  copyFileSync(join(ROOT, ".env.example"), join(live, "config/env.example"));
  // Data layer: synthetic v1 tables (accounts/orgs/attempts/registers).
  const dataV1 = {
    schemaVersion: 1,
    accounts: [
      { id: "u-admin", username: "admin.synthetic", role: "admin", unit: "Yên Thế" },
      { id: "u-learner", username: "learner.synthetic", role: "chi-huy", unit: "Yên Thế" },
      { id: "u-member", username: "member.synthetic", role: "member", unit: "Yên Thế" },
    ],
    organizations: [
      { id: "org-yt", name: "Yên Thế", parentId: null },
      { id: "org-hckt", name: "Phòng HC-KT", parentId: null },
    ],
    force: { militia: { firstYear: 3, mobile: 2, onSite: 4, specialist: 1 }, standing: 2 },
    attempts: [{ attemptId: "at-1", learnerId: "u-member", kind: "official", score: 8 }],
    registers: [
      { id: "reg-hckt", unit: "Phòng HC-KT", period: "2026-12", status: "locked" },
      { id: "reg-yt", unit: "Yên Thế", period: "2026-12", status: "open" },
    ],
    qualityRecords: [] as unknown[],
    audit: [] as unknown[],
  };
  const dataPath = join(live, "data/tables.json");
  const writeData = (d: unknown) => writeFileSync(dataPath, JSON.stringify(d, null, 2) + "\n");
  const readData = () => JSON.parse(readFileSync(dataPath, "utf8"));
  writeData(dataV1);

  const manifest = (base: string) => {
    const entries: Array<[string, string]> = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir).sort()) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) walk(p);
        else entries.push([relative(base, p), sha256(readFileSync(p))]);
      }
    };
    walk(base);
    return { entries, digest: sha256(entries.map(([p, h]) => `${p} ${h}`).join("\n")) };
  };
  const layerDigest = (base: string, layer: string) => manifest(join(base, layer)).digest;

  // --- Gate pre-release local checks ORG-05/ORG-06 (synthetic only) ---
  check("FIX-06 ORG-05/ORG-06 pre-release: account-link + force-count reconciliation on copy", () => {
    const d = readData();
    assert.equal(new Set(d.accounts.map((a: any) => a.username)).size, d.accounts.length,
      "no duplicate username");
    assert.equal(new Set(d.accounts.map((a: any) => a.id)).size, d.accounts.length, "no duplicate id");
    const orgNames = new Set(d.organizations.map((o: any) => o.name));
    assert.ok(d.accounts.every((a: any) => orgNames.has(a.unit)), "no orphan account unit");
    const militiaTotal = Object.values(d.force.militia as Record<string, number>)
      .reduce((s, n) => s + n, 0);
    assert.equal(militiaTotal + d.force.standing, 12, "force categories reconcile to total");
  });

  // --- Backup snapshot (all four layers) with checksum manifest ---
  const backupStartedAt = performance.now();
  cpSync(live, backup, { recursive: true });
  const backupManifest = manifest(backup);
  writeFileSync(join(work, "backup-manifest.json"), JSON.stringify(backupManifest, null, 2));
  assert.equal(manifest(live).digest, backupManifest.digest, "backup checksum equals live at snapshot");

  // --- BR-11/DI-07: migration dry-run idempotent + checksum ---
  const legacyQuality = [
    { id: "mig-reflection", type: "reflection",
      payload: { topicId: "t1", topicTitle: "Bài", situationResponse: "Liên hệ", commitment: "Cam kết" } },
    { id: "mig-recognition", type: "recognition", status: "proposed", learnerId: "u-member",
      payload: { nomineeId: "u-member", category: "Học tốt", evidence: "Kết quả", status: "proposed" } },
  ];
  const migrateData = (d: any) => {
    // v1 -> v2: canonical roles + quality history import. Additive only:
    // v1 readers ignore canonicalRole/qualityRecords additions.
    let changes = 0;
    for (const a of d.accounts) {
      const canonical = canonicalRole(a.role);
      if (a.canonicalRole !== canonical) { a.canonicalRole = canonical; changes++; }
    }
    if (d.schemaVersion !== 2) { d.schemaVersion = 2; changes++; }
    const store = new MemoryQualityStore({ now: "2026-12-28T10:00:00" });
    for (const r of d.qualityRecords) store.records.set(r.id, r);
    const actor = { id: "u-learner", role: "member", unit: "Yên Thế", organizationName: "Yên Thế",
      subjectDirectory: d.accounts.map((a: any) => ({ id: a.id, fullName: a.username, organizationName: a.unit })) };
    const result = store.migrate(actor as any, "wp06_gate_batch", legacyQuality as any);
    changes += result.created;
    d.qualityRecords = [...store.records.values()];
    return { changes, created: result.created, skipped: result.skipped };
  };
  let migrationEvidence = "";
  check("FIX-06 BR-11 migration dry-run: no write, apply idempotent, checksum stable", () => {
    const beforeDigest = sha256(readFileSync(dataPath));
    const dry = migrateData(JSON.parse(JSON.stringify(readData())));
    assert.ok(dry.changes > 0 && dry.created === 2, "dry-run plan reports real changes");
    assert.equal(sha256(readFileSync(dataPath)), beforeDigest, "dry-run writes nothing (checksum unchanged)");
    const appliedData = readData();
    const applied = migrateData(appliedData);
    assert.equal(applied.created, 2);
    writeData(appliedData);
    const afterFirst = sha256(readFileSync(dataPath));
    const secondData = readData();
    const second = migrateData(secondData);
    assert.deepEqual([second.changes, second.created, second.skipped], [0, 0, 2],
      "second migration run is a no-op (idempotent)");
    writeData(secondData);
    assert.equal(sha256(readFileSync(dataPath)), afterFirst, "checksum identical after re-migration");
    const d = readData();
    assert.equal(d.accounts.find((a: any) => a.id === "u-learner").canonicalRole, "political_officer",
      "legacy chi-huy canonicalized without becoming leader");
    assert.equal(d.registers.find((r: any) => r.id === "reg-hckt").status, "locked",
      "locked HC-KT register untouched by migration");
    assert.equal(d.registers.find((r: any) => r.id === "reg-yt").status, "open",
      "Yên Thế register stays open");
    migrationEvidence = `dry-run changes=${dry.changes}, apply created=${applied.created}, ` +
      `re-run changes=0, data sha256 ${beforeDigest.slice(0, 12)}… -> ${afterFirst.slice(0, 12)}…`;
  });
  console.log(`FIX-06 migration evidence: ${migrationEvidence}`);

  // --- Release v2 across all four layers (synchronized) ---
  writeFileSync(join(live, "frontend/app.js"), "/* cds frontend v2 RC */\n");
  appendFileSync(join(live, "apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"), "\n// RC v2 rehearsal marker\n");
  appendFileSync(join(live, "config/netlify.toml"), "\n# RC v2 rehearsal marker\n");
  const v2Digest = manifest(live).digest;
  assert.notEqual(v2Digest, backupManifest.digest, "v2 differs from backup in frontend/apps-script/config/data");

  // --- Transactions arising after backup (journaled, one duplicate) ---
  const journalPath = join(work, "journal.jsonl");
  const transactions = [
    { txId: "tx-attempt-2", type: "attempt", at: Date.now(),
      record: { attemptId: "at-2", learnerId: "u-member", kind: "official", score: 0 } },
    { txId: "tx-quality-1", type: "quality", at: Date.now(),
      record: { id: "q-live-1", type: "reflection", status: "submitted", learnerId: "u-member" } },
    { txId: "tx-org-1", type: "audit", at: Date.now(),
      record: { id: "audit-1", event: "org_scope_checked", unit: "Yên Thế" } },
  ];
  const applyTx = (d: any, tx: any) => {
    const bucket = tx.type === "attempt" ? d.attempts
      : tx.type === "quality" ? d.qualityRecords : d.audit;
    const key = tx.type === "attempt" ? "attemptId" : "id";
    if (bucket.some((r: any) => r[key] === tx.record[key])) return false;
    bucket.push(tx.record);
    return true;
  };
  {
    const d = readData();
    for (const tx of [...transactions, transactions[0]]) { // duplicate delivery
      appendFileSync(journalPath, JSON.stringify(tx) + "\n");
      applyTx(d, tx);
    }
    writeData(d);
    assert.equal(d.attempts.filter((a: any) => a.attemptId === "at-2").length, 1,
      "duplicate transaction delivery applied once");
  }

  // --- Incident + synchronized rollback rehearsal (ORG-08/DI-10/DI-11) ---
  const incidentAt = performance.now();
  writeFileSync(join(live, "frontend/index.html"), "<html>truncated");
  rmSync(join(live, "apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"));
  writeFileSync(join(live, "config/netlify.toml"), "corrupt = [");
  writeFileSync(dataPath, "{ truncated");
  const rollbackStartedAt = performance.now();
  for (const layer of ["frontend", "apps-script", "config", "data"] as const) {
    rmSync(join(live, layer), { recursive: true, force: true });
    cpSync(join(backup, layer), join(live, layer), { recursive: true });
  }
  // Replay journaled transactions onto the rolled-back data, twice:
  // first replay preserves them, second must be a no-op.
  const journal = readFileSync(journalPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const restored = readData();
  let replayed = 0;
  for (const tx of journal) if (applyTx(restored, tx)) replayed++;
  writeData(restored);
  const afterReplayDigest = sha256(readFileSync(dataPath));
  const restoredAgain = readData();
  let replayedSecond = 0;
  for (const tx of journal) if (applyTx(restoredAgain, tx)) replayedSecond++;
  writeData(restoredAgain);
  const verifiedAt = performance.now();

  const rtoMs = verifiedAt - incidentAt; // incident declaration -> verified
  const rollbackMs = verifiedAt - rollbackStartedAt;
  const backupAgeMs = incidentAt - backupStartedAt;
  const lostTransactions = transactions.length - replayed;
  const rpoMs = lostTransactions === 0 ? 0 : backupAgeMs;
  check("FIX-06 ORG-08/DI-10/DI-11 rollback rehearsal: 4 layers checksum + transactions preserved", () => {
    for (const layer of ["frontend", "apps-script", "config"] as const)
      assert.equal(layerDigest(live, layer), layerDigest(backup, layer),
        `${layer} rolled back to backup checksum`);
    assert.match(readFileSync(join(live, "frontend/index.html"), "utf8"),
      /Trung tâm Giáo dục Chính trị số/, "frontend title restored (not just HTTP 200)");
    assert.equal(replayed, transactions.length, "every post-backup transaction preserved");
    assert.equal(replayedSecond, 0, "journal replay idempotent");
    assert.equal(sha256(readFileSync(dataPath)), afterReplayDigest, "data checksum stable after re-replay");
    const d = readData();
    assert.equal(d.attempts.find((a: any) => a.attemptId === "at-2")?.score, 0,
      "post-backup score-0 attempt preserved as real 0");
    assert.ok(d.qualityRecords.some((r: any) => r.id === "q-live-1"), "post-backup quality record preserved");
    assert.ok(d.audit.some((r: any) => r.id === "audit-1"), "post-backup audit preserved");
    assert.equal(d.registers.find((r: any) => r.id === "reg-hckt").status, "locked",
      "locked register still locked after rollback");
    assert.equal(d.registers.find((r: any) => r.id === "reg-yt").status, "open",
      "Yên Thế register still open after rollback");
    assert.ok(rtoMs >= 0 && lostTransactions === 0, "measured RTO, zero lost transactions");
  });
  console.log(`FIX-06 rehearsal measured: RTO=${rtoMs.toFixed(1)}ms (incident->verified rollback+replay; ` +
    `rollback+replay itself=${rollbackMs.toFixed(1)}ms), ` +
    `RPO=${rpoMs}ms / ${lostTransactions} lost transactions (journal replay), ` +
    `backup age at incident=${backupAgeMs.toFixed(1)}ms, journal entries=${journal.length} ` +
    `(incl. 1 duplicate), backup manifest sha256=${backupManifest.digest.slice(0, 16)}…`);
  console.log("FIX-06 limitation: rehearsal on isolated local copy with synthetic data; " +
    "real RPO depends on journal/backup being stored separately from the failed system. " +
    "7 Release Gates remain PENDING PRODUCTION AUTHORIZATION.");
} finally {
  rmSync(work, { recursive: true, force: true });
}

// ================= FIX-07: RC manifest / versions / bundle / package ======
check("FIX-07 package.json: no duplicate script keys", () => {
  const raw = read("package.json");
  const scriptsBlock = raw.match(/"scripts":\s*\{([\s\S]*?)\n  \},/)?.[1] || "";
  assert.ok(scriptsBlock, "scripts block found");
  const keys = [...scriptsBlock.matchAll(/^\s*"([^"]+)":/gm)].map((m) => m[1]);
  const dupes = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepEqual(dupes, [], `duplicate script keys: ${dupes.join(", ")}`);
  const pkg = JSON.parse(raw);
  for (const s of ["test:wp06:backend", "test:wp06:integration", "test:wp06:release", "test:wp06"])
    assert.ok(pkg.scripts[s], `${s} script exists`);
  console.log(`FIX-07 package.json scripts=${keys.length} keys, duplicates=0`);
});

check("FIX-07 backend versions + runbook RC structure", () => {
  const versions: Record<string, string> = {};
  for (const [label, file] of [["TEST", "docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"],
    ["PROD-candidate", "docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"]] as const) {
    const src = read(file);
    for (const name of ["PERSISTENCE_BUILD_", "ANALYTICS_BUILD_", "MILITIA_BUILD_"]) {
      const v = src.match(new RegExp(`${name}\\s*=\\s*['"]([^'"]+)['"]`))?.[1];
      assert.ok(v, `${label} ${name} present`);
      versions[`${label}.${name}`] = v!;
    }
  }
  console.log(`FIX-07 backend versions: ${Object.entries(versions).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  const runbook = read("docs/wp06-release-runbook.md");
  for (const marker of ["RC manifest", "GO / NO-GO", "Rollback", "Smoke checklist",
    "VITE_EXAM_API_URL", "VITE_MOCK_EXAM_API_URL", "VITE_TRY_EXAM_API_URL"])
    assert.ok(runbook.includes(marker), `runbook contains ${marker}`);
});

check("FIX-07 artifact checksum re-measured from dist (if present)", () => {
  const dist = join(ROOT, "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.log("FIX-07 dist absent locally; checksum must be measured at RC cut (runbook).");
    return;
  }
  assert.match(readFileSync(join(dist, "index.html"), "utf8"),
    /Trung tâm Giáo dục Chính trị số/, "dist index title");
  const entries: Array<[string, string, number]> = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir).sort()) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p);
      else entries.push([relative(dist, p), sha256(readFileSync(p)), statSync(p).size]);
    }
  };
  walk(dist);
  const digest = sha256(entries.map(([p, h]) => `${p} ${h}`).join("\n"));
  const mainJs = entries.filter(([p]) => /^assets\/index-.*\.js$/.test(p))
    .sort((a, b) => b[2] - a[2])[0];
  console.log(`FIX-07 dist re-measured: files=${entries.length}, manifest sha256=${digest}, ` +
    `main JS=${mainJs?.[0]} ${mainJs?.[2]} bytes`);
});

check("FIX-07 bundle isolation mechanism: TEST pin only in deploy-preview build", () => {
  const previewBackend = read("src/config/previewBackend.ts");
  assert.match(previewBackend, /VITE_DEPLOY_CONTEXT === "deploy-preview"/,
    "pin gated on deploy-preview build context");
  const prodFunction = read("netlify/functions/api.ts");
  assert.ok(!prodFunction.includes("script.google.com/macros"),
    "Production function carries no Apps Script endpoint literal");
  assert.match(prodFunction, /VERIFIED_TEST_BACKEND_SHA256/,
    "Production function verifies preview backend by fingerprint only");
  const toml = read("netlify.toml");
  const testPin = toml.match(/CDS_PREVIEW_BACKEND_URL\s*=\s*"([^"]+)"/)?.[1] || "";
  const fingerprint = prodFunction.match(/VERIFIED_TEST_BACKEND_SHA256="([0-9a-f]{64})"/)?.[1];
  assert.equal(fingerprint, sha256(testPin), "fingerprint matches pinned TEST backend");
  const previewFunction = read("netlify/preview-functions/api.ts");
  assert.ok(previewFunction.includes(testPin), "preview function pin matches netlify.toml");
});

if (process.env.WP06_SKIP_BUNDLE_CHECK === "1") {
  console.log("FIX-07 bundle build check SKIPPED via WP06_SKIP_BUNDLE_CHECK=1 (not evidence).");
} else {
  const bundleWork = mkdtempSync(join(tmpdir(), "wp06-bundle-"));
  try {
    const toml = read("netlify.toml");
    const testPin = toml.match(/CDS_PREVIEW_BACKEND_URL\s*=\s*"([^"]+)"/)?.[1] || "";
    const catalogPin = toml.match(/VITE_LEARNING_API_URL\s*=\s*"([^"]+)"/)?.[1] || "";
    const build = (name: string, env: Record<string, string>) => {
      const outDir = join(bundleWork, name);
      execFileSync("npx", ["vite", "build", "--outDir", outDir, "--emptyOutDir"], {
        cwd: ROOT, stdio: "pipe", timeout: 240_000,
        env: { ...process.env, ...env },
      });
      let files = 0, testHits = 0, catalogHits = 0, prodMarkerHits = 0, officialTestHits = 0, mockTestHits = 0;
      const walk = (dir: string) => {
        for (const e of readdirSync(dir)) {
          const p = join(dir, e);
          if (statSync(p).isDirectory()) walk(p);
          else {
            files++;
            const data = readFileSync(p);
            if (data.includes(Buffer.from(testPin))) testHits++;
            if (data.includes(Buffer.from(catalogPin))) catalogHits++;
            if (data.includes(Buffer.from("prod-exam.example.invalid"))) prodMarkerHits++;
            if (data.includes(Buffer.from("AKfycbw71CoTwRDRH19Rw8JEqj6sDMP"))) officialTestHits++;
            if (data.includes(Buffer.from("AKfycbyDFGlBYHZqlzhNDQltcr4khIVubici"))) mockTestHits++;
          }
        }
      };
      walk(outDir);
      return { files, testHits, catalogHits, prodMarkerHits, officialTestHits, mockTestHits };
    };
    const simulated = {
      VITE_EXAM_API_URL: "https://prod-exam.example.invalid/exec",
      VITE_MOCK_EXAM_API_URL: "https://prod-mock.example.invalid/exec",
      VITE_LEGACY_AUTH_API_URL: "https://prod-auth.example.invalid/exec",
    };
    const prod = build("production", { ...simulated, VITE_DEPLOY_CONTEXT: "production" });
    const preview = build("preview", { ...simulated,
      VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test" });
    check("FIX-07 simulated-env bundles: TEST endpoint absent from Production, pinned in Preview", () => {
      assert.equal(prod.testHits, 0, "Production bundle must not contain TEST endpoint");
      assert.equal(prod.catalogHits, 0, "Production bundle must not contain preview catalog endpoint");
      assert.ok(prod.prodMarkerHits >= 1, "Production bundle carries configured Production endpoint");
      assert.ok(preview.testHits >= 1, "Preview bundle carries pinned TEST endpoint");
      assert.ok(preview.catalogHits >= 1, "Preview bundle carries pinned catalog endpoint");
      assert.equal(prod.officialTestHits, 0, "Production bundle must not contain Kiểm tra TEST endpoint");
      assert.equal(prod.mockTestHits, 0, "Production bundle must not contain Thi thử TEST endpoint");
      assert.ok(preview.officialTestHits >= 1, "Preview bundle pins Kiểm tra TEST startAttempt");
      assert.ok(preview.mockTestHits >= 1, "Preview bundle pins Thi thử TEST startAttempt");
    });
    console.log(`FIX-07 bundle measured: production files=${prod.files} testHits=${prod.testHits} ` +
      `catalogHits=${prod.catalogHits}; preview files=${preview.files} testHits=${preview.testHits} ` +
      `catalogHits=${preview.catalogHits} (configured Production values may appear in Preview ` +
      `env object but routing pins/blocks them — see runbook).`);
  } finally {
    rmSync(bundleWork, { recursive: true, force: true });
  }
}

console.log(`WP06 release-gates checks passed: ${passed}/${passed}.`);
console.log("WP06 LIVE-REMAINDER: Admin/Learner clicks on Preview, deployed TEST backend RBAC, " +
  "Golden-25 live verifier, and all 7 Release Gates on Production need separate live/owner steps.");
