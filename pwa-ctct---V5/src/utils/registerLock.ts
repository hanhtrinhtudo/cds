import { canonicalUnitName, UNKNOWN_UNIT_NAME } from "./unitCatalog";
import { formatViMonthLabel } from "./display";

/**
 * Register lock scope is one canonical unit + one period (REG-03), never a
 * period alone: locking Phòng HC-KT 2026-12 must not hide edits, banner the
 * period as locked, or count as a locked period for Ban CHQS xã Yên Thế.
 * Backend mirrors this (lockedRegisterPeriods / registerLockedPeriods_ are
 * keyed by unit); UI and report must use the same unit-aware key.
 */
export interface RegisterLike {
  type?: string;
  status?: string;
  unit?: unknown;
  learnerId?: unknown;
  deletedAt?: unknown;
  payload?: Record<string, any> | null;
}

const fold = (value: unknown): string =>
  String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Canonical unit label for a register row. Known aliases collapse to the
 * canonical name ("HC-KT" === "Phòng HC-KT"); an unrecognized non-empty unit
 * keeps its own identity instead of merging every unknown unit into one
 * bucket, and a missing unit stays empty (never guessed).
 * `learnerUnit` lets callers resolve the unit from the learner directory
 * when the row itself carries none.
 */
export const registerUnitLabel = (record: RegisterLike, learnerUnit?: unknown): string => {
  const raw = record?.unit ?? record?.payload?.unitName ?? record?.payload?.unit ?? learnerUnit ?? "";
  const canonical = canonicalUnitName(raw);
  if (canonical !== UNKNOWN_UNIT_NAME) return canonical;
  const text = String(raw || "").trim();
  return text;
};

const unitKeyOf = (record: RegisterLike, learnerUnit?: unknown): string => {
  const label = registerUnitLabel(record, learnerUnit);
  const canonical = canonicalUnitName(label);
  // Canonical units key by canonical name; unknown units key by their own
  // folded text so two different unknown units never share a lock.
  return canonical !== UNKNOWN_UNIT_NAME ? canonical : `unknown:${fold(label)}`;
};

export const registerPeriodOf = (record: RegisterLike): string =>
  String(record?.payload?.period || "").trim();

/** `${unit}|${period}` lock key, or "" when period is missing. */
export const registerLockKey = (record: RegisterLike, learnerUnit?: unknown): string => {
  const period = registerPeriodOf(record);
  if (!period) return "";
  return `${unitKeyOf(record, learnerUnit)}|${period}`;
};

export type LearnerUnitResolver = (record: RegisterLike) => unknown;

/** Set of locked unit-period keys from register rows. */
export const lockedRegisterUnitPeriods = (
  records: RegisterLike[] = [],
  resolveLearnerUnit?: LearnerUnitResolver
): Set<string> => {
  const out = new Set<string>();
  for (const r of records || []) {
    if (r?.type !== "register" || r?.status !== "locked" || r?.deletedAt) continue;
    const key = registerLockKey(r, resolveLearnerUnit?.(r));
    if (key) out.add(key);
  }
  return out;
};

/**
 * True when this row is locked itself or another row locked its exact
 * unit-period. A locked row of a different unit in the same period does
 * NOT lock this row.
 */
export const isRegisterLocked = (
  record: RegisterLike,
  lockedUnitPeriods: Set<string>,
  learnerUnit?: unknown
): boolean => {
  if (record?.type !== "register") return false;
  if (record.status === "locked") return true;
  const key = registerLockKey(record, learnerUnit);
  return Boolean(key && lockedUnitPeriods.has(key));
};

/** Human labels like "Phòng HC-KT · tháng 12/2026", sorted, one per unit-period. */
export const lockedRegisterLabels = (
  records: RegisterLike[] = [],
  resolveLearnerUnit?: LearnerUnitResolver
): string[] => {
  const labels = new Map<string, string>();
  for (const r of records || []) {
    if (r?.type !== "register" || r?.status !== "locked" || r?.deletedAt) continue;
    const key = registerLockKey(r, resolveLearnerUnit?.(r));
    if (!key || labels.has(key)) continue;
    const unit = registerUnitLabel(r, resolveLearnerUnit?.(r)) || UNKNOWN_UNIT_NAME;
    labels.set(key, `${unit} · ${formatViMonthLabel(registerPeriodOf(r))}`);
  }
  return [...labels.values()].sort((a, b) => a.localeCompare(b, "vi"));
};
