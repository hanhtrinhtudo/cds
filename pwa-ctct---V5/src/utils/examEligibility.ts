import { isDqtvTarget, isRegularForceTarget } from "./audience";
import { normalizeSearchText } from "./display";

// R02/R06 shared exam-eligibility rule (Trang chủ reminders, Kiểm tra
// screen, and the Kiểm tra Apps Script startAttempt gate mirror this):
// - A target with an EMPTY key is the common question file
//   (questions.csv -> {key:"",label:"Cán bộ, QNCN"}): the label is
//   display text, not a restriction. The backend never enforced a
//   restriction for it; classifying the label as regular-force-only in
//   the UI blocked DQTV/no-category learners the backend would accept.
// - A target with a non-empty key restricts by force group: SQ/QNCN/
//   cán bộ labels are regular force, DQTV labels are militia. A learner
//   whose militiaCategory is missing/unknown cannot prove the diện, so
//   a restricted kỳ is out of scope (no Home reminder, no start).
// - Neutral keyed targets stay open. No targets at all stays open.
// - allowedUnits non-empty restricts by unit (id or name, diacritic-
//   insensitive, ancestor organization path counts); empty is open,
//   matching the backend unit gate. Unknown unit never matches.
export type ExamTargetKind = "dqtv" | "regular" | "";
export interface ExamTargetLike { key?: string; label?: string }
export interface ExamIdentity {
  militiaCategory?: string;
  unitId?: string;
  unitName?: string;
  organizationId?: string;
  organizationName?: string;
  organizationPath?: string;
}

export const userTargetKind = (identity?: ExamIdentity | null): ExamTargetKind => {
  const category = String(identity?.militiaCategory || "").toLowerCase();
  if (category === "ban_chqs_standing") return "regular";
  if (["first_year", "mobile", "on_site", "specialist", "standing_militia"].includes(category)) return "dqtv";
  return "";
};

export const examTargetKind = (target: ExamTargetLike | string): ExamTargetKind => {
  const key = typeof target === "string" ? target : String(target?.key || "");
  if (!key.trim()) return ""; // common file: label never restricts
  const text = typeof target === "string" ? target : `${key} ${target?.label || ""}`;
  if (isDqtvTarget(text)) return "dqtv";
  if (isRegularForceTarget(text) || /^(sq|qncn|cb)$/i.test(key.trim())) return "regular";
  return "";
};

const targetsOf = (exam: any): ExamTargetLike[] =>
  (Array.isArray(exam?.targets) ? exam.targets : [])
    .map((t: any) => (typeof t === "string" ? { key: t, label: t } : t))
    .filter(Boolean);

/** Targets this learner may start under; [] when the kỳ restricts diện
 *  and none matches. A kỳ with no targets returns [] but is eligible
 *  (see examEligibleForLearner) — callers must not treat [] alone as
 *  blocked unless the kỳ actually declares targets. */
export const eligibleExamTargets = (exam: any, identity?: ExamIdentity | null): ExamTargetLike[] => {
  const targets = targetsOf(exam);
  if (!targets.length) return [];
  const kind = userTargetKind(identity);
  return targets.filter(target => {
    const targetKind = examTargetKind(target);
    return targetKind === "" || (kind !== "" && targetKind === kind);
  });
};

const normUnit = (value: unknown) =>
  normalizeSearchText(String(value || "")).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

export const examUnitAllowed = (exam: any, identity?: ExamIdentity | null): boolean => {
  const allowed = (Array.isArray(exam?.allowedUnits) ? exam.allowedUnits : [])
    .map((u: any) => normUnit(u)).filter(Boolean);
  if (!allowed.length) return true;
  const mine = [identity?.unitId, identity?.unitName, identity?.organizationId,
    identity?.organizationName,
    ...String(identity?.organizationPath || "").split(/[/>]/)]
    .map(normUnit).filter(Boolean);
  return mine.some(unit => allowed.includes(unit));
};

/** Single verdict shared by Home scope and the Kiểm tra start gate. */
export const examEligibleForLearner = (exam: any, identity?: ExamIdentity | null): boolean => {
  if (!exam) return false;
  if (!examUnitAllowed(exam, identity)) return false;
  const targets = targetsOf(exam);
  if (!targets.length) return true;
  return eligibleExamTargets(exam, identity).length > 0;
};
