// WP-06 live-evidence verifier: pure helpers (unit-tested in
// scripts/wp06-live-verifier.test.mts). No endpoint literals, no secrets:
// callers pass the pinned VERIFIED constants and compare, never print them.

export const WP06_PREVIEW_HOST = "deploy-preview-4--cdspct.netlify.app";
/** Backend evidence-protocol stamp reported by all three TEST Apps Script
 *  pings. It is a protocol version, NOT a commit SHA: the frontend commit
 *  comes from the build stamp (COMMIT_REF injected by Vite), so a new
 *  frontend HEAD never makes the backend stamp look stale, and vice versa. */
export const WP06_BACKEND_BUILD = "WP06-live-evidence-v2";
export const WP06_BACKUP_RUN_ID = "wp06-live-evidence-v2";

/** Validate the Preview build stamp carried in the verifier manifest.
 *  commitRef must be the exact git SHA Netlify built (7-40 hex chars),
 *  appVersion must be present, and the deploy-preview/verified-test
 *  markers must hold. Returns the list of problems (empty = PASS). */
export function buildStampProblems(input: {
  commitRef?: string; appVersion?: string;
  deployContext?: string; backendIsolation?: string;
}): string[] {
  const problems: string[] = [];
  if (!/^[0-9a-f]{7,40}$/i.test(String(input.commitRef || "").trim()))
    problems.push("commitRef missing/not a git SHA (COMMIT_REF not injected at build)");
  if (!String(input.appVersion || "").trim())
    problems.push("appVersion missing");
  if (input.deployContext !== "deploy-preview")
    problems.push(`deployContext=${input.deployContext || "(missing)"}`);
  if (input.backendIsolation !== "verified-test")
    problems.push(`backendIsolation=${input.backendIsolation || "(missing)"}`);
  return problems;
}
/** Exact natural DOM focus sequence of the verifier controls. The run
 *  button is first; it must be probed BEFORE it is disabled by the
 *  running state, otherwise the probe measures its own side effect
 *  (live c0e022f: tabbables=3 first=(none) because wp06-run was
 *  disabled mid-run and excluded from the tabbable set). */
export const WP06_FOCUS_ORDER = [
  "wp06-run", "wp06-golden-link", "wp06-open-dialog", "wp06-sample-input",
] as const;

export interface FocusDescriptor { id: string; tabIndex: number; disabled?: boolean; visible?: boolean }

/** Strict focus-order verdict: exact expected sequence, every control
 *  enabled+visible, no positive tabindex anywhere, and the actually
 *  traversed (focused) sequence identical to the DOM sequence. */
export function focusOrderProblems(
  descriptors: FocusDescriptor[], traversedIds: string[],
): string[] {
  const problems: string[] = [];
  const ids = descriptors.map(d => d.id);
  if (ids.join(",") !== WP06_FOCUS_ORDER.join(","))
    problems.push(`sequence=${ids.join(">") || "(none)"} expected=${WP06_FOCUS_ORDER.join(">")}`);
  if (descriptors.some(d => d.tabIndex > 0))
    problems.push(`positiveTabindex=${descriptors.filter(d => d.tabIndex > 0).length}`);
  if (descriptors.some(d => d.disabled))
    problems.push(`disabled=${descriptors.filter(d => d.disabled).map(d => d.id).join(",")}`);
  if (descriptors.some(d => d.visible === false))
    problems.push(`hidden=${descriptors.filter(d => d.visible === false).map(d => d.id).join(",")}`);
  if (traversedIds.join(",") !== WP06_FOCUS_ORDER.join(","))
    problems.push(`traversed=${traversedIds.join(">") || "(none)"}`);
  return problems;
}

/** Golden-25 evidence may join the WP-06 verdict only when it is the
 *  separate live verifier's own session evidence for THIS build:
 *  exact commitRef, fresh (<=2h), 25/25 PASS, security 5/5, setup
 *  checks all PASS, TEST environment. Anything else stays BLOCKED
 *  with the exact separate route — never substituted or inferred. */
export function goldenEvidenceProblems(
  evidence: any, commitRef: string, nowMs: number = Date.now(),
): string[] {
  if (!evidence || typeof evidence !== "object")
    return ["no session evidence (chạy riêng ?wp04_ai_golden=1 trong cùng tab rồi quay lại ?wp06_verify=1)"];
  const problems: string[] = [];
  if (evidence.result !== "WP04 AI GOLDEN25 PASS")
    problems.push(`result=${String(evidence.result || "(missing)")}`);
  if (!commitRef || String(evidence.commitRef || "") !== commitRef)
    problems.push(`commitRef=${String(evidence.commitRef || "(missing)")} != HEAD ${commitRef || "(missing)"} (evidence của build khác)`);
  const generated = Date.parse(String(evidence.generatedAt || ""));
  if (!Number.isFinite(generated) || nowMs - generated > 2 * 60 * 60 * 1000 || generated > nowMs + 60_000)
    problems.push(`generatedAt=${String(evidence.generatedAt || "(missing)")} stale/invalid (>2h)`);
  const sum = evidence.summary || {};
  if (!(sum.pass === 25 && sum.fail === 0 && sum.blocked === 0 && sum.total === 25
    && sum.overall === "PASS" && sum.groups?.security?.pass === 5
    && sum.groups?.security?.total === 5))
    problems.push(`summary pass=${sum.pass}/25 fail=${sum.fail} blocked=${sum.blocked} security=${sum.groups?.security?.pass}/5`);
  const setup = Array.isArray(evidence.setupChecks) ? evidence.setupChecks : [];
  if (!setup.length || setup.some((c: any) => c?.status !== "PASS"))
    problems.push("setupChecks not all PASS");
  if (!/Deploy Preview TEST/.test(String(evidence.environment || "")))
    problems.push(`environment=${String(evidence.environment || "(missing)")}`);
  return problems;
}

export const WP06_MANAGEMENT_ROLES = ["admin", "political_officer", "leader", "instructor"];

export type Wp06CheckStatus = "PASS" | "FAIL" | "BLOCKED";
export interface Wp06Check { group: string; id: string; status: Wp06CheckStatus; detail: string }

/** Fail-closed gate: exact Deploy Preview host + ?wp06_verify=1 +
 *  verified-test build markers + management role. Anything else: no run. */
export function isWp06VerifierGate(input: {
  hostname: string; search: string; verifiedTestPreview: boolean; role?: string | null;
}): boolean {
  return input.hostname === WP06_PREVIEW_HOST
    && new URLSearchParams(input.search || "").get("wp06_verify") === "1"
    && input.verifiedTestPreview === true
    && WP06_MANAGEMENT_ROLES.includes(String(input.role || ""));
}

/** A configured endpoint is usable only when it exactly equals the pinned
 *  VERIFIED constant for this build (empty pin = fail closed). */
export const endpointPinned = (actual: string, pinned: string): boolean =>
  pinned !== "" && actual !== "" && actual === pinned;

/** Strip tokens/secrets and full endpoint URLs from anything logged or
 *  exported as evidence. */
export function redactWp06Text(value: unknown, secrets: Iterable<string> = []): string {
  let out = String(value ?? "");
  for (const secret of secrets) if (secret) out = out.split(secret).join("[redacted]");
  return out
    .replace(/https:\/\/script\.google\.com\/[^\s"']+/gi, "[endpoint-redacted]")
    .replace(/(token|secret|password|api[_-]?key)["']?\s*[:=]\s*["']?[^"',\s}]+/gi, "$1=[redacted]");
}

export function summarizeWp06Checks(checks: Wp06Check[]) {
  const groups = new Map<string, { pass: number; fail: number; blocked: number }>();
  for (const c of checks) {
    const g = groups.get(c.group) || { pass: 0, fail: 0, blocked: 0 };
    if (c.status === "PASS") g.pass++; else if (c.status === "FAIL") g.fail++; else g.blocked++;
    groups.set(c.group, g);
  }
  const pass = checks.filter(c => c.status === "PASS").length;
  const fail = checks.filter(c => c.status === "FAIL").length;
  const blocked = checks.filter(c => c.status === "BLOCKED").length;
  return {
    total: checks.length, pass, fail, blocked,
    groups: Object.fromEntries(groups),
    // Never DONE while anything is FAIL or BLOCKED/UNVERIFIED.
    verdict: fail > 0 ? "FAIL" : blocked > 0 ? "BLOCKED" : checks.length ? "PASS" : "BLOCKED",
  };
}

/** Independent aggregate over analytics events (count / scored count /
 *  score sum+avg / status histogram), recomputed from raw rows so the
 *  verifier does not trust a server-side summary. */
export function aggregateAnalyticsEvents(events: any[] = []) {
  const ids = new Set<string>();
  let duplicateIds = 0, scored = 0, scoreSum = 0;
  const byStatus: Record<string, number> = {};
  const byType: Record<string, number> = {};
  for (const e of events || []) {
    const id = String(e?.eventId || e?.EventID || "");
    if (id) { if (ids.has(id)) duplicateIds++; ids.add(id); }
    const score = Number(e?.score ?? e?.Score);
    if (e?.score !== null && e?.score !== undefined && e?.score !== "" && Number.isFinite(score)) {
      scored++; scoreSum += score;
    }
    const status = String(e?.status || e?.Status || "(none)");
    byStatus[status] = (byStatus[status] || 0) + 1;
    const type = String(e?.eventType || e?.EventType || "(none)");
    byType[type] = (byType[type] || 0) + 1;
  }
  return {
    count: (events || []).length, uniqueIds: ids.size, duplicateIds,
    scored, scoreSum: Math.round(scoreSum * 10) / 10,
    scoreAvg: scored ? Math.round((scoreSum / scored) * 100) / 100 : null,
    byStatus, byType,
  };
}

const attemptIdOf = (a: any) => String(a?.attemptId || a?.id || a?.AttemptID || a?.resultId || "");
const scoreOf = (a: any) => {
  const raw = a?.score10 ?? a?.score;
  return raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
};

/** Find (never hardcode) the remediation evidence pair in live official
 *  attempts: baseline scored 0/10 and a distinct retake scored 10/10 whose
 *  baselineAttemptId links back to that baseline (same learner when both
 *  rows carry a userId). */
export function findRemediationPair(attempts: any[] = []) {
  const rows = (attempts || []).filter(a => attemptIdOf(a));
  for (const retake of rows) {
    if (scoreOf(retake) !== 10) continue;
    const baselineId = String(retake?.baselineAttemptId || "");
    if (!baselineId || baselineId === attemptIdOf(retake)) continue;
    const baseline = rows.find(a => attemptIdOf(a) === baselineId && scoreOf(a) === 0
      && (!a?.userId || !retake?.userId || String(a.userId) === String(retake.userId)));
    if (baseline) return { baseline, retake };
  }
  return null;
}

/** RBAC probe verdict: rejected (ok !== true) AND no leaked rows. */
export function probeRejectedNoLeak(payload: any): boolean {
  if (!payload || typeof payload !== "object") return false;
  if (payload.ok === true || payload.success === true) return false;
  const leaked = [payload.attempts, payload.items, payload.rows, payload.events,
    payload.data?.attempts, payload.data?.items]
    .some(v => Array.isArray(v) && v.length > 0);
  return !leaked;
}

const luminance = (hex: string) => {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
};
export const contrastRatio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Pull checksum / RTO / RPO evidence out of a backupRestoreRollback
 *  payload without assuming one exact field naming. */
export function extractBackupEvidence(payload: any) {
  const found: Record<string, unknown> = {};
  const walk = (node: any, depth: number) => {
    if (!node || typeof node !== "object" || depth > 4) return;
    for (const [key, value] of Object.entries(node)) {
      const k = key.toLowerCase();
      if (found.checksum === undefined && /checksum|sha256|digest/.test(k)
        && (typeof value === "string" || typeof value === "number")) found.checksum = value;
      if (found.rtoMs === undefined && /^rto/.test(k) && Number.isFinite(Number(value))) found.rtoMs = Number(value);
      if (found.rpoMs === undefined && /^rpo/.test(k) && Number.isFinite(Number(value))) found.rpoMs = Number(value);
      if (found.restored === undefined && /restored|rollback.*(ok|done|verified)|verified/.test(k)
        && typeof value === "boolean") found.restored = value;
      if (value && typeof value === "object") walk(value, depth + 1);
    }
  };
  walk(payload, 0);
  return found as { checksum?: string | number; rtoMs?: number; rpoMs?: number; restored?: boolean };
}
