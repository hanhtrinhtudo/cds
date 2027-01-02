import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePreviewEnv, DATA_SOURCE_PREVIEW_POLICIES } from "../src/config/previewBackend.ts";
// WP-06 FIX-07: real pin only in deploy-preview bundle; synthetic pin here.
const PREVIEW_PINS = { testBackendUrl: "https://test-pin.example/exec",
  previewCatalogUrl: "https://catalog-pin.example/exec" };
import { congbaoArchiveUrl, dedupeNews, extractNewsRows, filterPolicyDocs, filterPoliticalNews, filterTodayNews, isApprovedNewsSource, mapNewsRows, NEWS_REQUEST_TIMEOUT_MS } from "../src/services/newsService.ts";
import { dedupePolicyDocs, normalizePolicyDoc } from "../src/utils/policyDoc.ts";
import { isPoliticalNews, saigonDateKey } from "../src/utils/newsRelevance.ts";
import { formatViDateTimeSaigon } from "../src/utils/display.ts";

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
eq(resolvePreviewEnv(preview, "VITE_NEWS_API_URL", PREVIEW_PINS), PREVIEW_PINS.testBackendUrl,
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
// Live-Preview blockers: aggregate cold-start + 3 feeds needs the 30s
// budget, and concurrent App/NewsCenter aggregate requests must share
// one in-flight request instead of double-fetching every RSS feed.
ok(NEWS_REQUEST_TIMEOUT_MS >= 30000, "news timeout covers Apps Script cold start + feeds");
ok(newsSrc.includes("inFlightNewsRequests"), "concurrent identical news requests are shared");
const newsCenterSrc = readFileSync(new URL("../src/components/NewsCenter.tsx", import.meta.url), "utf8");
ok(!newsCenterSrc.includes('getNewsBySource("dangcongsan.xaydung")'),
  "political category makes one Nhân Dân request (xaydung is its subset)");
// Policy search: token-AND like the backend, not contiguous substring.
const policyDoc = (title: string, summary = ""): any => ({
  so: "", loai: "", coquan: "", date: "27/12/2026", title, summary,
  linhvuc: "", link: "https://baochinhphu.vn/x.htm", pdf: "",
  documentKind: "related", sourceLabel: "Báo điện tử Chính phủ",
  effectiveDate: "", signer: "", statusLabel: "",
});
eq(filterPolicyDocs([policyDoc("Chính phủ ban hành quy định mới", "về quốc phòng địa phương")],
  { q: "quốc phòng chính phủ" }).length, 1, "policy query matches token-by-token");
eq(filterPolicyDocs([policyDoc("Chính phủ ban hành quy định mới")],
  { q: "quốc phòng" }).length, 0, "policy query still requires every token");
// Explicit backend related rows never become official documents.
eq(normalizePolicyDoc({
  title: "Nghị định của Chính phủ về chính sách quốc phòng", source: "chinhphu",
  documentKind: "related", date: "2026-12-27T09:00:00.000Z",
  link: "https://baochinhphu.vn/nghi-dinh.htm",
}).documentKind, "related", "related row stays related, not official");
// DISC-03 backend row (Công báo) maps to official with effective date/signer.
const congbaoDoc = normalizePolicyDoc({
  so: "434/2026/NĐ-CP", loai: "Nghị định", coquan: "CHÍNH PHỦ",
  title: "Sửa đổi, bổ sung một số điều của 06 Nghị định trong lĩnh vực quân sự, quốc phòng",
  date: "2026-12-04T00:00:00.000Z", effectiveDate: "2026-12-04T00:00:00.000Z",
  signer: "Phan Văn Giang", link: "https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-434-2026-nd-cp-1.htm",
  documentKind: "official", source: "congbao", sourceLabel: "Công báo Chính phủ",
});
eq([congbaoDoc.documentKind, congbaoDoc.sourceLabel, congbaoDoc.signer, congbaoDoc.effectiveDate],
  ["official", "Công báo Chính phủ", "Phan Văn Giang", "04/12/2026"],
  "congbao row is official with source/signer/effective date");
eq(congbaoArchiveUrl("72/2020/NĐ-CP", "NGHI_DINH"),
  "https://congbao.chinhphu.vn/tim-kiem-van-ban.htm?keyword=72%2F2020%2FN%C4%90-CP&loaiThongTin=2&loaiVB=Ngh%E1%BB%8B+%C4%91%E1%BB%8Bnh",
  "archive link-out carries keyword + exact type");

// --- Tin trong ngày: Asia/Saigon date across approved sources, not one
// fixed source and not yesterday's items under a "today" label. 17:30Z
// is already 00:30 next day in Saigon; 16:30Z is still 23:30 same day.
const saigonNow = new Date("2026-12-27T17:30:00.000Z"); // 28/12 00:30 Asia/Saigon
eq(saigonDateKey(saigonNow), "2026-12-28", "today is the Asia/Saigon date, not UTC");
eq(saigonDateKey("2026-12-27T17:30:00.000Z"), "2026-12-28", "publishedAt converted to Asia/Saigon date");
eq(saigonDateKey("27/12/2026 23:30"), "2026-12-27", "Vietnamese wall time keeps its recorded date");
eq(formatViDateTimeSaigon("2026-12-27T17:30:00.000Z"), "00:30 28/12/2026", "news time HH:mm dd/MM/yyyy Asia/Saigon");
const todayRows = mapNewsRows([
  row({ title: "Tin Chính phủ hôm nay", source: "chinhphu", link: "https://baochinhphu.vn/hom-nay.htm", publishedAt: "2026-12-27T18:00:00.000Z" }),
  row({ title: "Tin Nhân Dân hôm nay", source: "nhandan", link: "https://nhandan.vn/hom-nay.html", publishedAt: "2026-12-28T01:00:00+07:00" }),
  row({ title: "Tin VnExpress hôm qua", source: "vnexpress", link: "https://vnexpress.net/hom-qua.html", publishedAt: "2026-12-26T10:00:00+07:00" }),
  row({ title: "Tin VnExpress tối qua giờ Việt Nam", source: "vnexpress", link: "https://vnexpress.net/toi-qua.html", publishedAt: "2026-12-27T16:30:00.000Z" }),
]);
eq(filterTodayNews(todayRows, saigonNow).map((item: any) => item.title),
  ["Tin Chính phủ hôm nay", "Tin Nhân Dân hôm nay"],
  "today includes today's approved-source items, excludes 26/12 and yesterday-Saigon items");
ok(newsCenterSrc.includes("getTodayNews()") && !newsCenterSrc.includes('getNewsBySource("vnexpress")'),
  "Tin trong ngày is not pinned to VnExpress only");
ok(newsSrc.includes('getRemoteNews(undefined, "today", now)'), "today aggregates approved sources");

// --- Tin chính trị: genuinely political content, not general Nhân Dân
// items and not the verb "đang" folded to "dang".
const political = (title: string, summary = "") => ({ title, summary, source: "Báo Nhân Dân" });
eq(filterPoliticalNews([
  political("Xây dựng Đảng trong sạch, vững mạnh"),
  political("Tổng Bí thư chủ trì họp Bộ Chính trị"),
  political("Quốc hội thông qua luật mới"),
  political("Hoạt động đoàn thể tại địa phương", "Cán bộ đơn vị đang triển khai nhiệm vụ"),
  political("Hội nghị triển khai nhiệm vụ tại đơn vị", "Các đơn vị đang thực hiện kế hoạch năm"),
  political("Giá vàng tăng mạnh", "Thị trường đang biến động, đảng viên cũng quan tâm"),
  political("Chính phủ ban hành chính sách mới về quốc phòng"),
  political("Hội nghị toàn quốc quán triệt nghị quyết", "Ban Chấp hành Trung ương Đảng chủ trì hội nghị"),
]).map((item: any) => item.title), [
  "Xây dựng Đảng trong sạch, vững mạnh",
  "Tổng Bí thư chủ trì họp Bộ Chính trị",
  "Quốc hội thông qua luật mới",
  "Hội nghị toàn quốc quán triệt nghị quyết",
], "political filter keeps party/political items, drops general/policy-only items");
ok(!isPoliticalNews(political("Địa phương đang tổ chức hội nghị")), "'đang' is not 'Đảng'");
ok(newsCenterSrc.includes("getPoliticalNews()"), "political category uses political filter, not whole feed");

// --- Summary duplication: RSS summary is not copied into content, and
// cached rows with content == summary are cleaned on dedupe.
const rssOnly = mapNewsRows([row({ summary: "Tóm tắt duy nhất" })])[0] as any;
eq([rssOnly.summary, rssOnly.content], ["Tóm tắt duy nhất", ""], "summary not duplicated as content");
const distinct = mapNewsRows([row({ summary: "Tóm tắt ngắn", content: "Nội dung đầy đủ khác tóm tắt" })])[0] as any;
eq([distinct.summary, distinct.content], ["Tóm tắt ngắn", "Nội dung đầy đủ khác tóm tắt"],
  "distinct content kept once");
eq((dedupeNews([{ ...rssOnly, content: "Tóm tắt duy nhất" }] as any)[0] as any).content, "",
  "cached duplicate content stripped");
ok(newsCenterSrc.includes("detailContent") && newsCenterSrc.includes("normalizeSearchText(detailContentRaw)"),
  "article detail never renders summary twice");

// --- Policy classification: a news article mentioning a decree is
// related even without explicit documentKind; only số hiệu/tệp (or a
// stored document record) is official. Type filter matches official only.
eq(normalizePolicyDoc({
  title: "Nghị định của Chính phủ về chính sách quốc phòng", source: "chinhphu",
  date: "2026-12-27T09:00:00.000Z", link: "https://baochinhphu.vn/nghi-dinh-2.htm",
}).documentKind, "related", "decree headline from news source stays related without documentKind");
eq(normalizePolicyDoc({
  so: "12/2026/NĐ-CP", title: "Nghị định về chính sách quốc phòng", source: "chinhphu",
  date: "2026-12-27", link: "https://baochinhphu.vn/van-ban.htm",
}).documentKind, "official", "document number is official evidence");
eq(normalizePolicyDoc({
  title: "Thông tư hướng dẫn huấn luyện", pdf: "https://example.gov.vn/thong-tu.pdf",
  date: "2026-12-27",
}).documentKind, "official", "document file is official evidence");
const officialDecree: any = { ...policyDoc("Nghị định về quốc phòng"), so: "12/2026/NĐ-CP",
  loai: "Nghị định", documentKind: "official" };
const relatedDecree: any = { ...policyDoc("Nghị định của Chính phủ về quốc phòng"), loai: "Nghị định" };
eq(filterPolicyDocs([officialDecree, relatedDecree], { q: "", type: "NGHI_DINH" })
  .map((doc: any) => doc.documentKind), ["official"],
  "type filter returns official documents only, not related articles");
eq(filterPolicyDocs([officialDecree, relatedDecree], { q: "", type: "all" }).length, 2,
  "filter keeps both kinds; getPolicyDocs/UI drop related (official only)");
eq(filterPolicyDocs([{ ...officialDecree, date: "01/01/2020" }],
  { q: "", range: "month", now: new Date("2026-12-27T00:00:00+07:00") }).length, 0,
  "range filter excludes old documents");
const mergedKind = dedupePolicyDocs([
  { ...relatedDecree, link: "https://baochinhphu.vn/trung.htm" },
  { ...officialDecree, so: "", link: "https://baochinhphu.vn/trung.htm" },
]);
eq(mergedKind.map((doc: any) => doc.documentKind), ["related"],
  "dedupe merge never upgrades related to official without số hiệu/tệp");
ok(!newsCenterSrc.includes("Tin liên quan") && newsCenterSrc.includes("Văn bản chính thức")
  && newsCenterSrc.includes("Tra cứu toàn bộ kho Công báo")
  && newsCenterSrc.includes('"Ngày hiệu lực"') && newsCenterSrc.includes('"Người ký"'),
  "policy UI shows official documents only with effective date/signer + archive link-out");
ok(newsSrc.includes('doc.documentKind === "official"') && newsSrc.includes("searchPolicyDocs"),
  "getPolicyDocs drops related rows from old backend during transition");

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

// DISC-03 Công báo listing fixtures (metadata blocks + detail anchors).
const congbaoBlock = (loai: string, so: string, coquan: string, issued: string,
  trichyeu: string, signer: string, effective: string, slug: string) =>
  `<div class="doc"><a href="/van-ban/${slug}.htm">${loai} số ${so}</a>` +
  `<p>Ký hiệu: ${so} [Ban hành: ${issued}]${effective ? ` [Hiệu lực: ${effective}]` : ""}</p>` +
  `<table><tr><td>Loại văn bản</td><td>${loai}</td></tr>` +
  `<tr><td>Số, ký hiệu</td><td>${so}</td></tr>` +
  `<tr><td>Cơ quan ban hành</td><td>${coquan}</td></tr>` +
  `<tr><td>Ngày ban hành</td><td>${issued}</td></tr>` +
  `<tr><td>Trích yếu</td><td>${trichyeu}</td></tr>` +
  `<tr><td>Người ký</td><td>${signer}</td></tr>` +
  (effective ? `<tr><td>Ngày hiệu lực</td><td>${effective}</td></tr>` : `<tr><td>Ngày hiệu lực</td><td></td></tr>`) +
  `<tr><td>Công báo</td><td></td></tr></table></div>`;
const congbaoPage = (blocks: string) => `<html><body>${blocks}</body></html>`;
Object.assign(feeds, {
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Nghị định", "434/2026/NĐ-CP", "CHÍNH PHỦ", "04/12/2026",
      "Sửa đổi, bổ sung một số điều của 06 Nghị định trong lĩnh vực quân sự, quốc phòng",
      "Phan Văn Giang", "04/12/2026", "nghi-dinh-so-434-2026-nd-cp-111") +
    congbaoBlock("Quyết định", "12/2026/QĐ-TTg", "THỦ TƯỚNG CHÍNH PHỦ", "01/12/2026",
      "Về việc phê duyệt kế hoạch quốc phòng địa phương", "Phạm Gia Túc", "01/12/2026",
      "quyet-dinh-so-12-2026-qd-ttg-112") +
    congbaoBlock("Quyết định", "12/2026/QĐ-TTg", "BỘ QUỐC PHÒNG", "02/12/2026",
      "Về việc phê duyệt kế hoạch huấn luyện dân quân tự vệ", "Nguyễn Tân Cương", "02/12/2026",
      "quyet-dinh-so-12-2026-qd-ttg-113")) },
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao/nghi-dinh-l1.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Nghị định", "434/2026/NĐ-CP", "CHÍNH PHỦ", "04/12/2026",
      "Sửa đổi, bổ sung một số điều của 06 Nghị định trong lĩnh vực quân sự, quốc phòng",
      "Phan Văn Giang", "04/12/2026", "nghi-dinh-so-434-2026-nd-cp-111") +
    congbaoBlock("Quyết định", "99/QĐ-TTg", "THỦ TƯỚNG CHÍNH PHỦ", "03/12/2026",
      "Quyết định lạc loại trong trang nghị định", "Phạm Gia Túc", "03/12/2026",
      "quyet-dinh-so-99-qd-ttg-114") +
    congbaoBlock("Nghị định", "72/2020/NĐ-CP", "CHÍNH PHỦ", "30/06/2020",
      "Quy định chi tiết một số điều của Luật Dân quân tự vệ", "Nguyễn Xuân Phúc",
      "15/08/2020", "nghi-dinh-so-72-2020-nd-cp-31579")) },
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao/nghi-dinh-l1/trang-2.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Nghị định", "430/2026/NĐ-CP", "CHÍNH PHỦ", "30/11/2026",
      "Quy định về Cơ sở dữ liệu quốc gia về an sinh xã hội", "Phạm Thị Thanh Trà",
      "20/01/2027", "nghi-dinh-so-430-2026-nd-cp-115")) },
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao/quyet-dinh-l2.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Quyết định", "2436/QĐ-TTg", "THỦ TƯỚNG CHÍNH PHỦ", "14/12/2026",
      "Về việc kiện toàn Ban Chỉ đạo Quỹ vì biển, đảo Việt Nam", "Phan Văn Giang",
      "14/12/2026", "quyet-dinh-so-2436-qd-ttg-116")) },
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao/thong-tu-l3.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Thông tư", "221/2026/TT-BQP", "BỘ QUỐC PHÒNG", "08/12/2026",
      "Quy định về số hóa hồ sơ trong Bộ Quốc phòng", "Nguyễn Tân Cương",
      "01/02/2027", "thong-tu-so-221-2026-tt-bqp-117")) },
  "https://congbao.chinhphu.vn/van-ban-dang-cong-bao/cong-van-l9.htm": { code: 200, body: congbaoPage(
    congbaoBlock("Công văn", "18278/BXD-ĐKVN", "BỘ XÂY DỰNG", "12/11/2026",
      "Đính chính Văn bản hợp nhất số 127/2026/VBHN-NĐ-CP", "Nguyễn Chiến Thắng",
      "", "cong-van-so-18278-bxd-dkvn-118")) },
});

const fetched: string[] = [];
const fetchAllCalls: string[][] = [];
const cache = new Map<string, string>();
const stubs = {
  UrlFetchApp: {
    fetch: (url: string) => {
      fetched.push(url);
      const feed = feeds[url] || { code: 404, body: "" };
      return { getResponseCode: () => feed.code, getContentText: () => feed.body };
    },
    // Live TEST: fetchAll exists but its permission was never granted to
    // the deployed web app; sequential UrlFetchApp.fetch is authorized.
    fetchAll: (requests: any[]) => {
      fetchAllCalls.push(requests.map((r: any) => r.url));
      throw new Error("You do not have permission to call UrlFetchApp.fetchAll");
    },
  },
  CacheService: {
    getScriptCache: () => ({
      get: (key: string) => cache.get(key) ?? null,
      put: (key: string, value: string) => { cache.set(key, value); },
    }),
  },
};
const backend = new Function("UrlFetchApp", "CacheService", "Logger",
  `${gs.slice(start, end)}\nreturn { actionListNews_, actionSearchDocs_, authorizeNewsExternalRequest, newsParseRss_, newsParseDate_, newsCachePut_, newsIsPolitical_, congbaoParseDocs_, NEWS_FEEDS_ };`,
)(stubs.UrlFetchApp, stubs.CacheService, { log: () => undefined });

// The owner-run authorization helper must itself call UrlFetchApp.fetch;
// running an unrelated helper cannot grant script.external_request.
eq(backend.authorizeNewsExternalRequest(), { ok: true, source: "chinhphu", status: 200, items: 1 },
  "authorization helper fetches an approved feed and reports parsed rows");

// Date formats: Báo Chính phủ US format is Asia/Saigon, RFC 822 keeps offset.
eq(backend.newsParseDate_("12/27/2026 9:16:48 PM"), "2026-12-27T14:16:48.000Z", "baochinhphu date = +07");
eq(backend.newsParseDate_("Sun, 27 Dec 2026 20:00:00 +07:00"), "2026-12-27T13:00:00.000Z", "RFC822 date");
eq(backend.newsParseDate_("không rõ"), "", "invalid date rejected");

// Aggregate: chinh-tri 404 falls to kinh-te on same official host,
// vnexpress 500 is reported in sourcesFailed, rows deduped/validated.
const all = backend.actionListNews_({});
eq(all.environment, "test", "backend reports TEST environment");
eq(all.sourcesFailed, ["vnexpress"], "partial feed failure reported, not hidden");
eq(all.sourceErrors, { vnexpress: "HTTP 500" }, "partial failure carries its reason for live diagnosis");
ok(fetchAllCalls.length >= 1 && fetchAllCalls[0].length === 3 && fetched.length >= 3,
  "fetchAll permission failure falls back to authorized sequential fetch");
ok(all.items.every((r: any) => !("content" in r)), "rows carry no duplicate content copy of summary");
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

// Political category on the backend: hoatdong/xaydung return genuinely
// political Nhân Dân items only; the general đoàn thể item and the verb
// "đang" never qualify.
eq(backend.actionListNews_({ source: "dangcongsan.hoatdong" }).items.map((r: any) => r.title),
  ["Xây dựng Đảng trong sạch vững mạnh"], "hoatdong filters political items, not whole Nhân Dân home feed");
ok(!backend.newsIsPolitical_({ title: "Địa phương đang tổ chức hội nghị", summary: "Cán bộ đang triển khai" }),
  "backend: 'đang' is not 'Đảng'");
ok(backend.newsIsPolitical_({ title: "Tổng Bí thư chủ trì họp Bộ Chính trị", summary: "" }),
  "backend: party leadership is political");

// Unknown source and total feed failure are explicit errors, no fallback.
assert.throws(() => backend.actionListNews_({ source: "trang-la" }), /NEWS_SOURCE_UNSUPPORTED/); n++;
cache.clear();
feeds["https://vnexpress.net/rss/thoi-su.rss"] = { code: 500, body: "error" };
assert.throws(() => backend.actionListNews_({ source: "vnexpress" }),
  /NEWS_FEED_UNAVAILABLE.*vnexpress: HTTP 500/); n++;

// DISC-03 searchDocs: official Công báo documents only.
// Parser: metadata blocks, detail anchor association, mismatched type
// dropped fail-closed, Công văn without effective date kept.
const parsedNd = backend.congbaoParseDocs_(
  feeds["https://congbao.chinhphu.vn/van-ban-dang-cong-bao/nghi-dinh-l1.htm"].body, "Nghị định");
eq(parsedNd.map((r: any) => r.so), ["434/2026/NĐ-CP", "72/2020/NĐ-CP"],
  "parser keeps nghị định blocks, drops mismatched quyết định block");
eq([parsedNd[0].coquan, parsedNd[0].signer, parsedNd[0].documentKind, parsedNd[0].sourceLabel],
  ["CHÍNH PHỦ", "Phan Văn Giang", "official", "Công báo Chính phủ"],
  "parser carries cơ quan/người ký/official/source");
ok(parsedNd[0].link === "https://congbao.chinhphu.vn/van-ban/nghi-dinh-so-434-2026-nd-cp-111.htm"
  && parsedNd[1].link.endsWith("nghi-dinh-so-72-2020-nd-cp-31579.htm"),
  "detail anchor associated with its own document block");
eq([parsedNd[0].date, parsedNd[0].effectiveDate],
  ["2026-12-04T00:00:00+07:00", "2026-12-04T00:00:00+07:00"],
  "ban hành/hiệu lực keep Công báo calendar date (+07), never previous day");
const parsedCv = backend.congbaoParseDocs_(
  feeds["https://congbao.chinhphu.vn/van-ban-dang-cong-bao/cong-van-l9.htm"].body, "Công văn");
eq([parsedCv.length, parsedCv[0].effectiveDate], [1, ""],
  "công văn without effective date kept, date left empty");

// Initial load (all types): official docs, deduped across latest+type
// pages, same số hiệu from different authorities both kept.
cache.clear();
const docs = backend.actionSearchDocs_({ q: "", type: "all", range: "all", limit: "20" });
ok(docs.items.length >= 4 && docs.items.every((r: any) =>
  r.documentKind === "official" && r.so && r.coquan && r.date &&
  r.link.startsWith("https://congbao.chinhphu.vn/")),
  "initial policy load returns official congbao documents only");
eq(docs.items.filter((r: any) => r.so === "434/2026/NĐ-CP").length, 1,
  "same document on latest + category page deduped");
eq(docs.items.filter((r: any) => r.so === "12/2026/QĐ-TTg").length, 2,
  "same số hiệu, different cơ quan: both kept");
ok(docs.archiveSearchUrl.startsWith("https://congbao.chinhphu.vn/tim-kiem-van-ban.htm"),
  "response carries official archive search link-out");

// Type search returns only that type; số hiệu search ranks exact first;
// keyword token-AND over trích yếu; range filters by ngày ban hành.
const decrees = backend.actionSearchDocs_({ q: "", type: "NGHI_DINH", range: "all", limit: "10" });
ok(decrees.items.length >= 1 && decrees.items.every((r: any) => r.loai === "Nghị định"),
  "type search returns official nghị định only");
eq(backend.actionSearchDocs_({ q: "72/2020/NĐ-CP", type: "NGHI_DINH", limit: "10" }).items[0]?.so,
  "72/2020/NĐ-CP", "số hiệu search finds exact document first");
eq(backend.actionSearchDocs_({ q: "dân quân tự vệ", type: "NGHI_DINH", limit: "10" })
  .items.map((r: any) => r.so), ["72/2020/NĐ-CP"],
  "keyword token-AND matches trích yếu");
eq(backend.actionSearchDocs_({ q: "không tồn tại xyz", type: "NGHI_DINH", limit: "10" }).items, [],
  "no match in recent listing is legitimate empty, not an error");
ok(backend.actionSearchDocs_({ q: "", type: "NGHI_DINH", range: "month", limit: "10" })
  .items.every((r: any) => Date.parse(r.date) >= Date.now() - 30 * 86400000),
  "range=month filters by ngày ban hành");
// Partial page failure (trang-3..8 unstubbed 404 during q search) is
// reported while matched rows still return.
const partial = backend.actionSearchDocs_({ q: "quân sự quốc phòng", type: "NGHI_DINH", limit: "10" });
ok(partial.items.some((r: any) => r.so === "434/2026/NĐ-CP")
  && partial.sourcesFailed.includes("congbao") && partial.sourceErrors.congbao,
  "partial congbao page failure reported, rows still returned");
// Total source failure throws; never related-RSS/mock fallback.
cache.clear();
const congbaoUrls = Object.keys(feeds).filter((u) => u.includes("congbao"));
const savedCongbao = congbaoUrls.map((u) => [u, feeds[u]] as const);
congbaoUrls.forEach((u) => { feeds[u] = { code: 500, body: "error" }; });
assert.throws(() => backend.actionSearchDocs_({ q: "", type: "all", limit: "20" }),
  /POLICY_SOURCE_UNAVAILABLE/); n++;
savedCongbao.forEach(([u, v]) => { feeds[u] = v; });
cache.clear();
ok(gs.includes("POLICY_SOURCE_UNAVAILABLE") && gs.includes("congbao.chinhphu.vn"),
  "backend policy source is Công báo with explicit unavailable error");

// Real feed link shapes: self-closing <link href/>, http://, root-relative
// and description-anchor-only links must resolve on the feed's own host;
// related-article anchor text must not pollute the summary.
const shapes = backend.newsParseRss_(rss(
  `<item><title><![CDATA[Hội nghị quốc phòng địa phương]]></title>` +
  `<link href="https://baochinhphu.vn/hoi-nghi-1.htm"/>` +
  `<description><![CDATA[<a href="https://baochinhphu.vn/hoi-nghi-1.htm"><img src="https://baochinhphu.vn/a.jpg"/></a>Tóm tắt hội nghị - <a href="https://baochinhphu.vn/lien-quan.htm">Tin liên quan ma túy</a>]]></description>` +
  `<pubDate>12/27/2026 9:00:00 AM</pubDate></item>` +
  `<item><title><![CDATA[Chính sách mới của Chính phủ]]></title>` +
  `<link>http://baochinhphu.vn/chinh-sach-2.htm</link>` +
  `<description><![CDATA[Tóm tắt chính sách]]></description>` +
  `<pubDate>12/27/2026 8:00:00 AM</pubDate></item>` +
  `<item><title><![CDATA[Thủ tướng chỉ đạo nhiệm vụ]]></title>` +
  `<link>/thu-tuong-3.htm</link>` +
  `<description><![CDATA[Tóm tắt chỉ đạo]]></description>` +
  `<pubDate>12/27/2026 7:00:00 AM</pubDate></item>` +
  `<item><title><![CDATA[Quốc hội thông qua nghị quyết]]></title>` +
  `<description><![CDATA[<a href="https://baochinhphu.vn/quoc-hoi-4.htm"><img src="https://baochinhphu.vn/b.jpg"/></a>Tóm tắt nghị quyết]]></description>` +
  `<pubDate>12/27/2026 6:00:00 AM</pubDate></item>` +
  `<item><title><![CDATA[Tin ngoài host qua anchor]]></title>` +
  `<description><![CDATA[<a href="https://example.com/x.htm">x</a>Tóm tắt]]></description>` +
  `<pubDate>12/27/2026 5:00:00 AM</pubDate></item>`),
  backend.NEWS_FEEDS_.chinhphu);
eq(shapes.map((r: any) => r.link), [
  "https://baochinhphu.vn/hoi-nghi-1.htm",
  "https://baochinhphu.vn/chinh-sach-2.htm",
  "https://baochinhphu.vn/thu-tuong-3.htm",
  "https://baochinhphu.vn/quoc-hoi-4.htm",
], "self-closing/http/relative/anchor links resolve on-host, off-host dropped");
ok(!shapes[0].summary.includes("ma túy") && shapes[0].summary.includes("Tóm tắt hội nghị"),
  "related-article anchor text stripped from summary");

// Cache values are trimmed to fit CacheService instead of put() throwing
// and silently losing the cache (every request refetching all feeds).
backend.newsCachePut_("disc02_test_trim",
  Array.from({ length: 30 }, (_, i) => ({ id: i, summary: "x".repeat(4000) })));
const trimmed = cache.get("disc02_test_trim") || "";
ok(trimmed.length > 0 && trimmed.length <= 60000 && Array.isArray(JSON.parse(trimmed)),
  "oversized cache value trimmed to fit, not dropped");

console.log(`wp04-news.test.mts: ${n} assertions PASS`);
