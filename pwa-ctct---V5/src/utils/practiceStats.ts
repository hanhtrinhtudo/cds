// Single definition of practice results shared by Overview and Report:
// valid, unique QUIZ_SUBMIT attempts with a 0-10 score. Other analytics
// events carrying a score (REVIEW_COMPLETE, mock/official, activity) never
// count. No intermediate rounding; callers round only for display.
export interface PracticeAggregate { count: number; total: number; average: number | null; events: any[]; byUser: Map<string, { count: number; total: number; average: number | null }> }
// Any stable event/attempt id identifies one attempt (quiz_*, evt_*, …):
// a retry reuses it, distinct attempts never share it. Only id-less rows
// fall back to a composite, at full timestamp precision so two real
// attempts in the same minute are not merged.
export const practiceAttemptKey = (e: any): string => {
  const id = String(e?.eventId || e?.id || "").trim();
  return id || `${e?.userId || e?.username || ""}:${e?.resourceId || ""}:${e?.score}:${String(e?.createdAt || "")}`;
};
export function aggregatePracticeEvents(events: any[] = []): PracticeAggregate {
  const seen = new Set<string>(); const valid: any[] = [];
  for (const e of events || []) {
    if (!e || e.eventType !== "QUIZ_SUBMIT") continue;
    const score = e.score === null || e.score === undefined || e.score === "" || typeof e.score === "boolean" ? NaN : Number(e.score);
    if (!Number.isFinite(score) || score < 0 || score > 10) continue;
    const key = practiceAttemptKey(e);
    if (seen.has(key)) continue;
    seen.add(key); valid.push(e);
  }
  const total = valid.reduce((s, e) => s + Number(e.score), 0);
  const byUser = new Map<string, { count: number; total: number; average: number | null }>();
  valid.forEach(e => {
    const id = String(e.userId || e.username || ""); if (!id) return;
    const g = byUser.get(id) || { count: 0, total: 0, average: null };
    g.count++; g.total += Number(e.score); g.average = g.total / g.count; byUser.set(id, g);
  });
  return { count: valid.length, total, average: valid.length ? total / valid.length : null, events: valid, byUser };
}
