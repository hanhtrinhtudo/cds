// WP-06: phân trang cursor analytics phía máy chủ + client lấy đủ trang.
// Chạy hàm thật trích từ CDS_PHASE02_TEST_APPS_SCRIPT.gs (vm) với 1.250
// sự kiện ôn tập trong kỳ (> giới hạn trang 500 và >100 hồ sơ), kiểm tra
// không cắt âm thầm, lọc from/to phía máy chủ, tổng hợp trên toàn kỳ,
// cursor sai báo lỗi; client collectAnalyticsPages gộp đủ/dedupe và
// backend cũ trả đầy trang bị báo chưa đầy đủ.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { collectAnalyticsPages } from "../src/services/analyticsService";
import { aggregatePracticeEvents } from "../src/utils/practiceStats";

let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); n++; };

const src = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
const slice = (from: string, to: string) => {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  assert.ok(a >= 0 && b > a, `slice ${from}`);
  return src.slice(a, b);
};
const code = [
  slice("function analyticsLimit_", "function analyticsEventId_"),
  slice("function analyticsEventMatchesRange_", "function analyticsSanitizeMetadata_"),
  slice("function analyticsSummarize_", "function analyticsSummaryAdmin_"),
].join("\n");
const ctx: any = { console, analyticsPublicEvent_: (r: any) => r, analyticsDirectory_: () => ({}) };
vm.createContext(ctx);
vm.runInContext(code, ctx);

const base = Date.parse("2026-12-01T00:00:00.000Z");
const rows = Array.from({ length: 1250 }, (_, i) => ({
  EventID: `quiz_${String(i).padStart(5, "0")}`, UserID: `u${i % 25}`,
  Username: `learner${i % 25}`, FullName: "Synthetic", Unit: "Ban CHQS xã Yên Thế",
  Role: "member", EventType: "QUIZ_SUBMIT", ResourceType: "quiz", ResourceID: "topic-1",
  ResourceTitle: "Ôn tập", Category: "", Score: i % 11, ProgressPercent: "", Status: "",
  CreatedAt: new Date(base + i * 60_000).toISOString(),
}));
// Ngoài kỳ + loại khác phải bị lọc phía máy chủ theo from/to.
rows.push({ ...rows[0], EventID: "quiz_outside", CreatedAt: "2026-11-01T00:00:00.000Z" });
const payload = { from: "2026-12-01T00:00:00.000Z", to: "2026-12-31T00:00:00.000Z", eventType: "QUIZ_SUBMIT" };
const filtered = ctx.analyticsFilteredRows_(rows, payload);
eq(filtered.length, 1250, "server from/to filter keeps full period, drops outside");

const seen: string[] = []; let cursor: string | undefined; let pages = 0;
for (;;) {
  const page = ctx.analyticsPage_(filtered, { ...payload, pageSize: 500, cursor }, true);
  pages++; eq(page.total, 1250, "page reports total");
  page.items.forEach((r: any) => seen.push(r.EventID));
  if (!page.hasNext) { eq(page.complete, true, "last page complete"); eq(page.nextCursor, null, "last page no cursor"); break; }
  ok(page.nextCursor, "hasNext carries cursor"); cursor = page.nextCursor;
  assert.ok(pages < 10);
}
eq(pages, 3, "1250 rows = 3 pages of 500");
eq(seen.length, 1250, "all rows delivered across pages, none cut at 500");
eq(new Set(seen).size, 1250, "no duplicates across pages");
assert.throws(() => ctx.analyticsPage_(filtered, { cursor: "bogus" }, true), /INVALID_CURSOR/); n++;

// Tổng hợp phía máy chủ trên toàn kỳ (không slice 500): TB khớp client.
const summary = ctx.analyticsSummarize_(filtered);
const agg = aggregatePracticeEvents(filtered.map((r: any) => ({
  eventId: r.EventID, userId: r.UserID, eventType: r.EventType, score: r.Score, createdAt: r.CreatedAt,
})));
eq(summary.quizSubmissions, agg.scoredCount, "server summary count = client aggregate full period");
ok(Math.abs(summary.averageScore - (agg.average ?? -1)) < 1e-9, "server summary average = client aggregate");

// Client: gộp đủ trang, dedupe, backend cũ đầy trang -> lỗi chưa đầy đủ.
const mk = (i: number) => ({ eventId: `e${i}`, userId: "u1", eventType: "QUIZ_SUBMIT" as const, score: 5, createdAt: new Date(base + i * 1000).toISOString() });
const all = await collectAnalyticsPages(async (cursor) => {
  if (!cursor) return { items: [mk(3), mk(2)], total: 3, hasNext: true, nextCursor: "c1" };
  return { items: [mk(2), mk(1)], total: 3, hasNext: false, nextCursor: null };
});
eq(all.length, 3, "client collects all pages deduped by eventId");
await assert.rejects(
  collectAnalyticsPages(async () => ({ items: Array.from({ length: 500 }, (_, i) => mk(i)) })),
  /ANALYTICS_PAGINATION_UNSUPPORTED|Không thể đồng bộ/); n++;
await assert.rejects(
  collectAnalyticsPages(async () => ({ items: [mk(1)], total: 5, hasNext: false })),
  /ANALYTICS_INCOMPLETE|Không thể đồng bộ/); n++;

await assert.rejects(collectAnalyticsPages(async (cursor) => cursor === "c1"
  ? { items: [mk(2)], total: 3, hasNext: true, nextCursor: "c2" }
  : cursor === "c2" ? { items: [mk(1)], total: 3, hasNext: true, nextCursor: "c1" }
  : { items: [mk(3)], total: 3, hasNext: true, nextCursor: "c1" }), /ANALYTICS_CURSOR_INVALID|Không thể đồng bộ/); n++;
await assert.rejects(collectAnalyticsPages(async () => ({ items: [mk(2), mk(1)], total: 1, hasNext: false })), /ANALYTICS_INCOMPLETE|Không thể đồng bộ/); n++;
await assert.rejects(collectAnalyticsPages(async (cursor) => { if (cursor) throw new Error("network down"); return { items: [mk(2)], total: 2, hasNext: true, nextCursor: "c1" }; }), /network down/); n++;
ok(!readFileSync(new URL("../src/components/admin/dashboard/CommandDashboard.tsx", import.meta.url), "utf8").includes("nextSummary.recentEvents"), "dashboard no silent partial fallback");
// Wiring: các màn thống kê dùng bản lấy đủ trang, không limit 500/100.
for (const f of ["src/components/AdminPanel.tsx", "src/components/admin/dashboard/CommandDashboard.tsx",
  "src/components/admin/education/PoliticalEducationCenter.tsx",
  "src/components/admin/force/ElectronicLearningProfileV2.tsx"]) {
  const t = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  ok(t.includes("adminListEventsAll"), `${f} uses full pagination`);
  ok(!/adminListEvents\(token[^)]*limit:\s*(500|100)/.test(t), `${f} no silent 500/100 cap`);
}
ok(!src.includes("Math.min(lastRow-1, 2000)"), "backend no silent 2000-row cap");
ok(!src.includes("limit: 500 }, payload"), "backend summary no 500 slice");

console.log(`WP06 PAGINATION PASS (${n} checks)`);
