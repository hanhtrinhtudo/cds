import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePreviewEnv, VERIFIED_TEST_BACKEND_URL, DATA_SOURCE_PREVIEW_POLICIES } from "../src/config/previewBackend.ts";
import { dedupeNews, extractNewsRows, isApprovedNewsSource, mapNewsRows } from "../src/services/newsService.ts";

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); n++; };

// --- Isolation: Preview news is pinned to the verified TEST backend;
// the configured Production news URL is never used there, legacy
// news/policy/CDS keys stay blocked, unverified contexts fail closed,
// and explicit Production keeps its configured value unchanged.
const preview = {
  VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test",
  VITE_NEWS_API_URL: "https://prod.example/news",
  VITE_LEGACY_NEWS_API_URL: "https://prod.example/legacy-news",
  VITE_LEGACY_POLICY_API_URL: "https://prod.example/policy",
  VITE_LEGACY_CDS_API_URL: "https://prod.example/cds",
};
eq(resolvePreviewEnv(preview, "VITE_NEWS_API_URL"), VERIFIED_TEST_BACKEND_URL,
  "Preview news pinned to TEST Apps Script, not Production news deployment");
eq(DATA_SOURCE_PREVIEW_POLICIES.VITE_NEWS_API_URL, "pinned-test", "news classified pinned-test");
for (const key of ["VITE_LEGACY_NEWS_API_URL", "VITE_LEGACY_POLICY_API_URL", "VITE_LEGACY_CDS_API_URL"]) {
  eq(resolvePreviewEnv(preview, key), "", `${key} stays blocked on Preview`);
}
eq(resolvePreviewEnv({ VITE_NEWS_API_URL: "https://prod.example/news" }, "VITE_NEWS_API_URL"), "",
  "unverified context never falls back to configured Production news");
eq(resolvePreviewEnv(
  { VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "unverified", VITE_NEWS_API_URL: "https://prod.example/news" },
  "VITE_NEWS_API_URL"), "", "unverified isolation blocks news");
eq(resolvePreviewEnv(
  { VITE_DEPLOY_CONTEXT: "production", VITE_NEWS_API_URL: "https://prod.example/news" },
  "VITE_NEWS_API_URL"), "https://prod.example/news", "Production news config unchanged");

// --- Frontend mapping: source/date/link mandatory, approved source only.
const row = (extra: any = {}) => ({
  title: "Hội nghị triển khai nhiệm vụ quốc phòng địa phương",
  summary: "Nội dung tóm tắt", source: "chinhphu",
  link: "https://baochinhphu.vn/hoi-nghi-102261227000000001.htm",
  publishedAt: "2026-12-27T09:00:00+07:00", status: "published", ...extra,
});
const mapped = mapNewsRows([
  row(),
  row({ title: "Tin trùng link", link: "https://baochinhphu.vn/hoi-nghi-102261227000000001.htm?utm=1" }),
  row({ title: "Thiếu ngày", link: "https://baochinhphu.vn/a.htm", publishedAt: "không rõ" }),
  row({ title: "Thiếu link", link: "", publishedAt: "2026-12-27T09:00:00+07:00" }),
  row({ title: "Link http", link: "http://baochinhphu.vn/b.htm" }),
  row({ title: "Nguồn lạ", source: "trang-tin-la", link: "https://example.com/c.htm" }),
  row({ title: "Không nguồn", source: "", link: "https://baochinhphu.vn/d.htm" }),
  row({ title: "Bản nháp", status: "draft", link: "https://baochinhphu.vn/e.htm" }),
  row({ title: "Tin Nhân Dân về xây dựng Đảng", source: "nhandan", link: "https://nhandan.vn/tin-post1.html" }),
]);
eq(mapped.map((item: any) => item.title), [
  "Hội nghị triển khai nhiệm vụ quốc phòng địa phương",
  "Tin trùng link",
  "Tin Nhân Dân về xây dựng Đảng",
], "only approved source + valid date + https link rows survive");
eq(mapped[0].source, "Cổng Thông tin điện tử Chính phủ", "source label shown, not slug");
eq(mapped[2].source, "Báo Nhân Dân", "nhandan labelled honestly, not dangcongsan");
eq(mapped[2].category, "Tin chính trị ĐCSVN", "nhandan maps to political category");
ok(isApprovedNewsSource("baochinhphu") && !isApprovedNewsSource("example.com"), "approved source allowlist");
// Requested source fills a missing row source only when it is approved.
eq(mapNewsRows([row({ source: "" })], "chinhphu").length, 1, "requested approved source fills row");
eq(mapNewsRows([row({ source: "" })], "nguon-la").length, 0, "unapproved requested source does not fill row");

// --- Dedupe by link (query stripped), title (folded) and id.
const deduped = dedupeNews([
  ...mapped,
  { ...mapped[0], id: "other-id", title: "Tiêu đề khác hẳn" },
  { ...mapped[0], id: "x2", link: "https://baochinhphu.vn/khac.htm", externalUrl: "https://baochinhphu.vn/khac.htm" },
] as any);
eq(deduped.length, 2, "dedupe by normalized link and folded title");

// --- Payload shape / error: health payload is not an empty list.
eq(extractNewsRows({ ok: true, items: [1, 2] }).length, 2, "items payload");
assert.throws(() => extractNewsRows({ ok: true, message: "PTKV3 AUTH API" }), /chưa hỗ trợ/); n++;
assert.throws(() => extractNewsRows(null), /không đúng định dạng/); n++;

// --- No mock / Production fallback in the service source.
const newsSrc = readFileSync(new URL("../src/services/newsService.ts", import.meta.url), "utf8");
ok(!newsSrc.includes("legacyNews") && !newsSrc.includes("legacyPolicyDocs"), "no bundled mock news/policy");
ok(newsSrc.includes("NEWS_FEED_UNAVAILABLE") && newsSrc.includes("error.code"),
  "feed error code preserved, no silent fallback");

// --- TEST Apps Script backend block, exercised with stubbed UrlFetchApp.
const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
const start = gs.indexOf("/* ===== WP-04 DISC-02 NEWS START =====");
const end = gs.indexOf("/* ===== WP-04 DISC-02 NEWS END ===== */");
ok(start >= 0 && end > start, "DISC-02 backend block present in TEST Apps Script");
ok(gs.includes("action === 'listnews'") && gs.includes("action === 'searchdocs'"), "doGet routes listNews/searchDocs");
ok(gs.includes("'listNews','searchDocs'"), "health actions include listNews/searchDocs");
const prodGs = readFileSync(new URL("../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs", import.meta.url), "utf8");
ok(!prodGs.includes("DISC-02 NEWS"), "Production Apps Script source untouched");

const rss = (items: string) => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const item = (title: string, link: string, date: string, desc = "Tóm tắt chính sách quốc phòng") =>
  `<item><title><![CDATA[${title}]]></title><link>${link}</link>` +
  `<description><![CDATA[<p>${desc}</p>]]></description><pubDate>${date}</pubDate></item>`;
const feeds: Record<string, { code: number; body: string }> = {
  "https://baochinhphu.vn/chinh-tri.rss": { code: 404, body: "not found" },
  "https://baochinhphu.vn/kinh-te.rss": { code: 200, body: rss(
    item("Chính phủ ban hành chính sách mới về quốc phòng", "https://baochinhphu.vn/chinh-sach-1.htm", "12/27/2026 9:16:48 AM") +
    item("Chính phủ ban hành chính sách mới về quốc phòng", "https://baochinhphu.vn/chinh-sach-1.htm", "12/27/2026 9:16:48 AM") +
    item("Tin ngoài host", "https://example.com/x.htm", "12/27/2026 8:00:00 AM") +
    item("Tin thiếu ngày", "https://baochinhphu.vn/thieu-ngay.htm", "không rõ")) },
  "https://nhandan.vn/rss/home.rss": { code: 200, body: rss(
    item("Xây dựng Đảng trong sạch vững mạnh", "https://nhandan.vn/xay-dung-dang-post2.html", "Sun, 27 Dec 2026 20:00:00 +07:00") +
    item("Hoạt động đoàn thể tại địa phương", "https://nhandan.vn/hoat-dong-post3.html", "Sun, 27 Dec 2026 19:00:00 +07:00")) },
  "https://vnexpress.net/rss/thoi-su.rss": { code: 500, body: "error" },
};
const fetched: string[] = [];
const cache = new Map<string, string>();
const stubs = {
  UrlFetchApp: {
    fetch: (url: string) => {
      fetched.push(url);
      const feed = feeds[url] || { code: 404, body: "" };
      return { getResponseCode: () => feed.code, getContentText: () => feed.body };
    },
  },
  CacheService: {
    getScriptCache: () => ({
      get: (key: string) => cache.get(key) ?? null,
      put: (key: string, value: string) => { cache.set(key, value); },
    }),
  },
};
const backend = new Function("UrlFetchApp", "CacheService",
  `${gs.slice(start, end)}\nreturn { actionListNews_, actionSearchDocs_, newsParseRss_, newsParseDate_, NEWS_FEEDS_ };`,
)(stubs.UrlFetchApp, stubs.CacheService);

// Date formats: Báo Chính phủ US format is Asia/Saigon, RFC 822 keeps offset.
eq(backend.newsParseDate_("12/27/2026 9:16:48 PM"), "2026-12-27T14:16:48.000Z", "baochinhphu date = +07");
eq(backend.newsParseDate_("Sun, 27 Dec 2026 20:00:00 +07:00"), "2026-12-27T13:00:00.000Z", "RFC822 date");
eq(backend.newsParseDate_("không rõ"), "", "invalid date rejected");

// Aggregate: chinh-tri 404 falls to kinh-te on same official host,
// vnexpress 500 is reported in sourcesFailed, rows deduped/validated.
const all = backend.actionListNews_({});
eq(all.environment, "test", "backend reports TEST environment");
eq(all.sourcesFailed, ["vnexpress"], "partial feed failure reported, not hidden");
eq(all.items.map((r: any) => [r.source, r.title]), [
  ["nhandan", "Xây dựng Đảng trong sạch vững mạnh"],
  ["nhandan", "Hoạt động đoàn thể tại địa phương"],
  ["chinhphu", "Chính phủ ban hành chính sách mới về quốc phòng"],
], "aggregate deduped, host/date validated, newest first");
ok(all.items.every((r: any) => /^https:\/\//.test(r.link) && Number.isFinite(Date.parse(r.publishedAt))),
  "every backend row has https link + valid date");
ok(fetched.every((url) => !url.includes("prod")), "backend never fetches a Production deployment");

// Cache: second call for a cached feed does not refetch it.
const before = fetched.length;
backend.actionListNews_({ source: "chinhphu" });
eq(fetched.length, before, "cached official feed reused within TTL");

// Category mapping + honest labels.
const party = backend.actionListNews_({ source: "dangcongsan.xaydung" });
eq(party.items.map((r: any) => r.title), ["Xây dựng Đảng trong sạch vững mạnh"],
  "xaydung filters Đảng-building items from Nhân Dân feed");
ok(party.items.every((r: any) => r.source === "nhandan"), "xaydung rows labelled nhandan, not dangcongsan");

// Unknown source and total feed failure are explicit errors, no fallback.
assert.throws(() => backend.actionListNews_({ source: "trang-la" }), /NEWS_SOURCE_UNSUPPORTED/); n++;
cache.clear();
feeds["https://vnexpress.net/rss/thoi-su.rss"] = { code: 500, body: "error" };
assert.throws(() => backend.actionListNews_({ source: "vnexpress" }), /NEWS_FEED_UNAVAILABLE/); n++;

// searchDocs: related policy news only, query + limit honoured.
const docs = backend.actionSearchDocs_({ q: "Chính phủ ban hành", limit: "10" });
eq(docs.items.map((r: any) => [r.source, r.documentKind]), [["chinhphu", "related"]],
  "searchDocs returns related official-feed rows, not fake official documents");
ok(docs.items[0].date && docs.items[0].link.startsWith("https://baochinhphu.vn/"),
  "searchDocs row carries date + official link");

console.log(`wp04-news.test.mts: ${n} assertions PASS`);
