import type { ExamAttempt } from "../types";
import { classifyOfficialScore, isOfficialPass, roundScore } from "./assessment";

/** WP-06 P1: kết quả Apps Script Kiểm tra/Thi thử là SSOT của kỳ ngân
 *  hàng; lịch sử khôi phục từ máy chủ sau tải lại, không phụ thuộc React
 *  state/cache/localStorage. Chuẩn hoá dòng results/myResults thành
 *  ExamAttempt; dòng thiếu attemptId/examId/tổng hợp lệ bị bỏ (không
 *  bịa lượt), thi thử giữ assessmentType=mock, không vào sổ chính thức. */
export function legacyResultToAttempt(row: any, type: "official" | "mock", currentUserId: string): ExamAttempt | null {
  const id = String(row?.attemptId || row?.id || "").trim();
  const examId = String(row?.bankId || row?.examCode || row?.bank || "").trim();
  const total = Number(row?.total ?? row?.totalQuestions ?? 0);
  const correct = Number(row?.correct ?? row?.correctCount ?? NaN);
  if (!id || !examId || !(total > 0) || !Number.isFinite(correct)) return null;
  const scoreRaw = Number(row?.score10 ?? row?.score ?? NaN);
  const score = roundScore(Number.isFinite(scoreRaw) && type === "official" ? scoreRaw : correct / total * 10);
  const skipRaw = row?.skip ?? row?.skipCount;
  const skip = skipRaw == null || skipRaw === "" ? null : Number(skipRaw);
  const wrongRaw = row?.wrong ?? row?.wrongCount;
  const wrong = wrongRaw == null || wrongRaw === "" ? null : Number(wrongRaw);
  const submittedAt = String(row?.submittedAt || row?.ts || row?.time || "");
  return {
    id, examId,
    userId: String(row?.userId || currentUserId || ""),
    startedAt: submittedAt, submittedAt,
    score, correctCount: correct,
    wrongCount: wrong != null && Number.isFinite(wrong) ? wrong : Math.max(0, total - correct - (skip || 0)),
    skipCount: skip != null && Number.isFinite(skip) ? skip : undefined,
    passed: isOfficialPass(score), classification: classifyOfficialScore(score),
    status: "submitted", assessmentType: type, totalQuestions: total,
    gradedByBackend: true,
    baselineAttemptId: row?.baselineAttemptId ? String(row.baselineAttemptId) : undefined,
    username: row?.username ? String(row.username) : undefined,
    userName: row?.userName || row?.name ? String(row.userName || row.name) : undefined,
    unit: row?.unit || row?.userUnit ? String(row.unit || row.userUnit) : undefined,
    forceStatus: row?.forceStatus ? String(row.forceStatus) : undefined,
    kind: row?.kind ? String(row.kind) : type === "mock" ? String(row?.mode || "mock") : "original",
    retakeEligible: typeof row?.retakeEligible === "boolean" ? row.retakeEligible : undefined,
    answers: {},
  } as ExamAttempt;
}

export function legacyResultsToAttempts(payload: any, type: "official" | "mock", currentUserId: string): ExamAttempt[] {
  const rows = Array.isArray(payload?.attempts) ? payload.attempts
    : Array.isArray(payload?.rows) ? payload.rows
    : Array.isArray(payload?.items) && payload.items.some((r: any) => r?.attemptId) ? payload.items : [];
  return rows.map((r: any) => legacyResultToAttempt(r, type, currentUserId)).filter(Boolean) as ExamAttempt[];
}

/** Gộp lịch sử backend Auth + Apps Script theo attemptId; bản máy chủ
 *  Apps Script thắng cho kỳ ngân hàng, không tạo lượt trùng. */
export function mergeExamHistory(...lists: ExamAttempt[][]): ExamAttempt[] {
  // Khử trùng theo mọi khóa định danh (id/attemptId/ResultID/...), không
  // chỉ id: cùng một lượt từ Auth và backend Kiểm tra mang id khác nhau
  // vẫn là một lượt. Bản giàu liên kết hơn (kind=retake/baselineAttemptId)
  // bổ sung vào bản đã giữ, điểm gốc không bị ghi đè bởi bản trùng.
  const keysOf = (a: any) => [a?.id, a?.attemptId, a?.ResultID, a?.AttemptID, a?.resultId]
    .filter(Boolean).map(String);
  const byKey = new Map<string, ExamAttempt>();
  const out: ExamAttempt[] = [];
  for (const list of lists) for (const a of list || []) {
    const keys = keysOf(a);
    if (!keys.length) continue;
    const kept = keys.map(k => byKey.get(k)).find(Boolean);
    if (kept) {
      const k: any = kept, n: any = a;
      if (!k.baselineAttemptId && n.baselineAttemptId) k.baselineAttemptId = n.baselineAttemptId;
      if (k.kind !== "retake" && n.kind === "retake") k.kind = "retake";
      if (!k.remediationAssignmentId && n.remediationAssignmentId) k.remediationAssignmentId = n.remediationAssignmentId;
      keys.forEach(key => byKey.set(key, kept));
      continue;
    }
    keys.forEach(key => byKey.set(key, a));
    out.push(a);
  }
  return out;
}
