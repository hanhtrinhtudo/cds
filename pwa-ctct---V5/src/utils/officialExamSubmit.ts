export interface OfficialSubmitRequestSummary { correct: number; total: number }
export interface OfficialSubmitResponse { ok: boolean; attemptId: string; ts: string; pct: number; [key: string]: unknown }

export const normalizeOfficialSubmitResponse = (payload: unknown, request: OfficialSubmitRequestSummary): OfficialSubmitResponse => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rawError = String(source.error || source.message || "").trim();
  const attemptId = String(source.attemptId || source.attempt_id || source.id || "");
  const accepted = source.ok === true || source.success === true || Boolean(attemptId);
  if (!accepted) {
    const known: Record<string, string> = {
      unknown_action: "Apps Script Kiểm tra chưa có action nộp bài (unknown_action)",
      bank_ended: "Kỳ kiểm tra đã kết thúc trên máy chủ (bank_ended)",
      bank_not_found: "Máy chủ không tìm thấy kỳ kiểm tra (bank_not_found)",
      duplicate: "Bài làm đã được ghi nhận trước đó (duplicate)"
    };
    throw new Error(known[rawError] || rawError || "Máy chủ kiểm tra không xác nhận đã ghi kết quả");
  }
  const pct = request.total ? Math.round((request.correct / request.total) * 100) : 0;
  return { ...source, ok: true, attemptId: attemptId || `official_${Date.now()}`,
    ts: String(source.ts || source.timestamp || source.submittedAt || new Date().toISOString()),
    pct: Number(source.pct ?? source.percent ?? source.percentAvg ?? pct) };
};
