import { canonicalUnitName } from "./unitCatalog";

const text = (value: unknown) => String(value ?? "").trim();

export function hasSyntheticMarker(user: any) {
  return /^TEST-WP03-B4/.test(text(user?.fullName || user?.name))
    || /^twp03b4/.test(text(user?.username));
}

/**
 * The live HC-KT fixture was created through the Admin UI by moving an
 * existing synthetic TEST learner, so its name/username need not carry the
 * cohort marker. Accept it only when every independent linkage agrees:
 * member in Phòng HC-KT, owner of the locked 2026-12 register, and owner of
 * that register's official result from one of the two TEST-HC-KT exams.
 * This is deliberately stricter than a name check before password reset.
 */
export function isVerifiedSyntheticHckt(input: {
  user: any;
  register: any;
  result: any;
  duplicateExamIds: string[];
  period?: string;
}) {
  const { user, register, result, duplicateExamIds } = input;
  const period = input.period || "2026-12";
  if (!user?.id || !text(user.username) || text(user.role) !== "member") return false;
  if (hasSyntheticMarker(user)) return true;
  const userId = text(user.id);
  const sourceRef = text(register?.payload?.sourceRef);
  const resultRefs = [result?.ResultID, result?.resultId, result?.AttemptID, result?.id]
    .map(text).filter(Boolean);
  const resultUserId = text(result?.UserID || result?.userId || result?.LearnerID || result?.learnerId);
  return canonicalUnitName(user.organizationName || user.unit || user.unitId || "") === "Phòng HC-KT"
    && register?.type === "register"
    && register?.status === "locked"
    && text(register?.learnerId || register?.payload?.learnerId) === userId
    && text(register?.payload?.period) === period
    && Boolean(sourceRef)
    && resultRefs.includes(sourceRef)
    && resultUserId === userId
    && duplicateExamIds.includes(text(result?.ExamID || result?.examId));
}
