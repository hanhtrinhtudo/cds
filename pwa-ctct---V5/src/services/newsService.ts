import { apiClient } from "./apiClient";
import { previewEnvValue } from "../config/previewBackend";
import { News } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { getNewsImageUrl } from "../utils/newsImage";
import { cleanNewsText, friendlySourceName, normalizeSearchText, policyTypeLabel } from "../utils/display";
import { filterPoliticalNews, filterRelevantNews, filterTodayNews, isPoliticalNews, newsRelevanceScore } from "../utils/newsRelevance";
import { dedupePolicyDocs, normalizePolicyDoc, PolicyDoc } from "../utils/policyDoc";

export type { PolicyDoc };
export { dedupePolicyDocs, filterPoliticalNews, filterRelevantNews, filterTodayNews };

export type NewsSource =
  | "vnexpress"
  | "chinhphu"
  | "dangcongsan.hoatdong"
  | "dangcongsan.xaydung"
  | string;

export interface AppsScriptNews extends News {
  source?: string;
  link?: string;
}

export interface PolicySearchParams {
  q?: string;
  type?: string;
  range?: string;
  limit?: number;
  /** Mốc "hôm nay" cho lọc khoảng thời gian; mặc định thời điểm gọi. */
  now?: Date;
}

let fallbackUsed = false;

export const NEWS_SOURCE_UNAVAILABLE = "NEWS_SOURCE_UNAVAILABLE";
export const NEWS_UNAVAILABLE_MESSAGE =
  "Nguồn tin chưa được cấu hình trên bản kiểm thử; không dùng dữ liệu Production.";
export const isNewsSourceUnavailable = (error: unknown): boolean =>
  String((error as any)?.code || (error as any)?.message || error || "")
    .includes(NEWS_SOURCE_UNAVAILABLE);

// Governance: never read import.meta.env directly here; previewBackend is
// the single gate that pins/blocks sources on verified Deploy Preview.
const env = (key: string): string => previewEnvValue(key);
const newsApiUrl = () => env("VITE_NEWS_API_URL") || env("VITE_LEGACY_CDS_API_URL");
// Apps Script cold start + server-side RSS fetch needs more than a plain
// API read; news loads in the background / behind its own spinner. 15s
// was below the aggregate listNews budget (cold start + three official
// feeds), so live Preview news timed out even with a healthy backend;
// align with the 30s exam listBanks budget (EXAM_SOURCE_TIMEOUT_MS).
export const NEWS_REQUEST_TIMEOUT_MS = 30000;

/**
 * WP-04 DISC-02 approved news sources. A row whose source is not on this
 * list (or the exact source the caller requested) is dropped, so a stray
 * or mock payload can never present itself as official news. On verified
 * Preview the TEST Apps Script serves these from official RSS feeds:
 * Báo điện tử Chính phủ (chinhphu), Báo Nhân Dân (nhandan, for the
 * dangcongsan.* categories) and VnExpress Thời sự (vnexpress).
 */
export const APPROVED_NEWS_SOURCES = new Set([
  "vnexpress", "chinhphu", "baochinhphu", "nhandan", "qdnd", "quandoinhandan",
  "dangcongsan", "dangcongsan.hoatdong", "dangcongsan.xaydung",
  "cổng thông tin điện tử chính phủ", "báo điện tử chính phủ",
  "báo nhân dân", "báo quân đội nhân dân",
  "báo điện tử đảng cộng sản việt nam"
]);
export const isApprovedNewsSource = (value: unknown): boolean =>
  APPROVED_NEWS_SOURCES.has(String(value || "").trim().toLocaleLowerCase("vi"));

export const extractNewsRows = (payload: unknown): any[] => {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") {
    throw new Error("Nguồn tin trả dữ liệu không đúng định dạng.");
  }
  const value = payload as Record<string, unknown>;
  for (const key of ["items", "data", "results", "rows", "documents"]) {
    if (Array.isArray(value[key])) return value[key] as any[];
  }
  // A health/message payload is not an empty news list.
  throw new Error("Nguồn tin chưa hỗ trợ dữ liệu tin tức/văn bản.");
};

const requestActionOnce = async (action: string, params: Record<string, unknown> = {}): Promise<any> => {
  const baseUrl = newsApiUrl();
  if (!baseUrl) {
    const error = new Error(NEWS_UNAVAILABLE_MESSAGE) as Error & { code?: string };
    error.code = NEWS_SOURCE_UNAVAILABLE;
    throw error;
  }

  const url = new URL(baseUrl);
  url.searchParams.set("action", action);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), NEWS_REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url.toString(), { method: "GET", cache: "no-store", signal: controller.signal });
  } catch (cause) {
    const error = new Error("Không thể tải tin tức.") as Error & { code?: string };
    error.code = "NEWS_FEED_UNAVAILABLE";
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok || (payload as any)?.ok === false || (payload as any)?.success === false) {
    // Preserve the backend code (e.g. NEWS_FEED_UNAVAILABLE) so the UI can
    // tell a feed outage from an unconfigured source; never fall back to
    // mock or Production data on error.
    const error = new Error("Không thể tải tin tức.") as Error & { code?: string };
    error.code = String((payload as any)?.code || `HTTP_${response.status}`);
    throw error;
  }
  extractNewsRows(payload); // shape gate: health/message payload is not an empty list
  return payload;
};

// App background load and NewsCenter mount both request the aggregate
// listNews; without sharing, two concurrent requests each made the TEST
// Apps Script fetch all three RSS feeds (cache race: both miss), doubling
// latency/quota and causing the timeouts above. Share one in-flight
// request per action+params; rows are mapped into new objects per caller.
const inFlightNewsRequests = new Map<string, Promise<any>>();
const requestActionPayload = (action: string, params: Record<string, unknown> = {}): Promise<any> => {
  const key = `${action}:${JSON.stringify(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)))}`;
  const existing = inFlightNewsRequests.get(key);
  if (existing) return existing;
  const promise = requestActionOnce(action, params);
  inFlightNewsRequests.set(key, promise);
  const clear = () => { if (inFlightNewsRequests.get(key) === promise) inFlightNewsRequests.delete(key); };
  promise.then(clear, clear);
  return promise;
};
const requestAction = async (action: string, params: Record<string, unknown> = {}): Promise<any[]> =>
  extractNewsRows(await requestActionPayload(action, params));

// Nguồn tự thân không quyết định chuyên mục: VnExpress không mặc định
// là "Tin trong ngày" (tin cũ vẫn bị gắn nhãn hôm nay) và Nhân Dân không
// mặc định là tin chính trị. Chuyên mục suy từ nội dung + ngày đăng.
const categoryForRow = (row: any, source: string, publishedAt: unknown): string => {
  const item = {
    title: String(row.title || row.tieuDe || row.name || ""),
    summary: String(row.summary || row.description || row.moTa || "")
  };
  if (isPoliticalNews(item)) return "Tin chính trị ĐCSVN";
  if (source === "chinhphu" || source === "baochinhphu") return "Chính sách mới";
  if (filterTodayNews([{ ...item, publishedAt: String(publishedAt || "") }]).length) return "Tin trong ngày";
  return "Tin theo thời gian";
};

const stableId = (value: string, index: number) => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return `apps_news_${hash || index}`;
};

const normalizeKeyPart = (value: unknown): string =>
  String(value || "")
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export const dedupeNews = <T extends AppsScriptNews>(items: T[]): T[] => {
  const seenTitles = new Set<string>();
  const seenLinks = new Set<string>();
  const seenIds = new Set<string>();
  const cleaned = items.map(item => {
    const source = friendlySourceName(item.source || "");
    const title = cleanNewsText(item.title, source);
    const summary = cleanNewsText(item.summary, source);
    const content = cleanNewsText(item.content, source);
    return {
      ...item,
      title,
      // Tóm tắt trùng tiêu đề và nội dung trùng tóm tắt là bản sao,
      // không phải hai đoạn nội dung: bỏ bản lặp ở mọi nguồn dữ liệu
      // (kể cả tin đã lưu trong bộ nhớ đệm của bản cũ).
      summary: normalizeSearchText(summary) === normalizeSearchText(title) ? "" : summary,
      content: normalizeSearchText(content) === normalizeSearchText(summary) ||
        normalizeSearchText(content) === normalizeSearchText(title) ? "" : content,
      source
    } as T;
  });
  return cleaned.filter(item => {
    const titleKey = normalizeKeyPart(item.title);
    const link = String(item.externalUrl || item.link || "").split(/[?#]/)[0].replace(/\/+$/, "").trim().toLocaleLowerCase();
    const id = String(item.id || "").trim();
    if (!titleKey) return false;
    if (seenTitles.has(titleKey)) return false;
    if (link && seenLinks.has(link)) return false;
    if (id && seenIds.has(id)) return false;
    seenTitles.add(titleKey);
    if (link) seenLinks.add(link);
    if (id) seenIds.add(id);
    return true;
  });
};

/** Ưu tiên tin chính trị/quốc phòng/đơn vị lên trước; việc loại tin không liên quan do filterRelevantNews. */
export const prioritizeNews = <T extends AppsScriptNews>(items: T[]): T[] =>
  [...items].sort((a, b) => {
    const byScore = newsRelevanceScore(b) - newsRelevanceScore(a);
    if (byScore !== 0) return byScore;
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });

export const mapNewsRows = (rows: any[], requestedSource = ""): AppsScriptNews[] =>
  rows
    .filter(row => {
      if (!row || !(row.title || row.tieuDe || row.name)) return false;
      const status = String(row.status || row.state || "published").toLowerCase();
      if (!["published", "public", "active"].includes(status)) return false;
      const rawSource = String(row.source || row.nguon || requestedSource || "").trim();
      const source = friendlySourceName(rawSource);
      const link = String(row.link || row.url || row.href || "").trim();
      const publishedAt = row.ts || row.dateISO || row.publishedAt || row.date || row.createdAt;
      // Source/date/link are mandatory, and the source must be approved:
      // unapproved or unlabelled rows are dropped, never relabelled.
      return isApprovedNewsSource(rawSource) && source !== "Chưa ghi nguồn" &&
        /^https:\/\//i.test(link) && Number.isFinite(Date.parse(String(publishedAt || "")));
    })
    .map((row, index) => {
      const source = friendlySourceName(row.source || row.nguon || requestedSource || "");
      const link = String(row.link || row.url || row.href || "").trim();
      const publishedAt = row.ts || row.dateISO || row.publishedAt || row.date || row.createdAt;
      const title = cleanNewsText(row.title || row.tieuDe || row.name || "Tin tức", source);
      // RSS chỉ có tóm tắt: không sao chép tóm tắt thành "nội dung" rồi
      // hiển thị hai lần ở trang chi tiết. Chỉ giữ nội dung riêng khi
      // nguồn thật sự gửi trường nội dung khác tóm tắt/tiêu đề.
      const summary = cleanNewsText(row.summary || row.description || row.moTa || "", source);
      const rawContent = cleanNewsText(row.content || row.noiDung || "", source);
      const content = normalizeSearchText(rawContent) === normalizeSearchText(summary) ||
        normalizeSearchText(rawContent) === normalizeSearchText(title) ? "" : rawContent;
      return {
        id: String(row.id || row.ID || row.slug || stableId(link || String(row.title), index)),
        title,
        category: categoryForRow(row, String(row.source || row.nguon || requestedSource || ""), publishedAt),
        summary: normalizeSearchText(summary) === normalizeSearchText(title) ? "" : summary || content,
        content: summary ? content : "",
        imageUrl: getNewsImageUrl(row) || undefined,
        visibility: "public",
        status: "published",
        authorId: "legacy_apps_script",
        publishedAt: String(publishedAt),
        createdAt: String(row.createdAt || publishedAt),
        source,
        link,
        externalUrl: link || undefined
      };
    });

// DISC-03: tra cứu văn bản chính sách chỉ trả văn bản chính thức có số
// hiệu, cơ quan, ngày ban hành và link https. Hàng "related" từ backend
// cũ (giai đoạn chuyển đổi) bị loại, không hiển thị thay văn bản.
const mapPolicyRows = (rows: any[]): PolicyDoc[] =>
  rows.filter(row => {
    if (!row) return false;
    const status = String(row.status || row.state || row.effectiveStatus || "").toLowerCase();
    if (["draft", "expired", "retired", "archived", "repealed"].includes(status)) return false;
    const doc = normalizePolicyDoc(row);
    return doc.documentKind === "official" && Boolean(
      doc.title && doc.so && doc.coquan && doc.sourceLabel && doc.date &&
      /^https:\/\//i.test(doc.link || doc.pdf));
  }).map(row => normalizePolicyDoc(row));

/** Link tra cứu toàn bộ kho Công báo Chính phủ theo từ khóa/loại hiện tại. */
export const congbaoArchiveUrl = (q = "", type = "all"): string => {
  const typeLabel = type && type !== "all" ? policyTypeLabel(type) : "";
  const url = new URL("https://congbao.chinhphu.vn/tim-kiem-van-ban.htm");
  url.searchParams.set("keyword", q);
  url.searchParams.set("loaiThongTin", "2");
  if (typeLabel && typeLabel !== "Văn bản khác") url.searchParams.set("loaiVB", typeLabel);
  return url.toString();
};

export const filterPolicyDocs = (docs: PolicyDoc[], params: PolicySearchParams): PolicyDoc[] => {
  const tokens = normalizeSearchText(params.q || "").split(" ").filter(Boolean);
  const typeLabel = params.type && params.type !== "all" ? policyTypeLabel(params.type) : "";
  const now = (params.now || new Date()).getTime();
  const cutoff = params.range === "month" ? now - 30 * 86400000
    : params.range === "year" ? now - 365 * 86400000 : 0;
  return docs.filter(doc => {
    // Chọn một loại văn bản cụ thể là tra văn bản chính thức loại đó:
    // bài liên quan nhắc tới nghị định/thông tư trong tiêu đề không
    // được tính là văn bản loại đó.
    if (typeLabel && (doc.documentKind !== "official" || doc.loai !== typeLabel)) return false;
    if (cutoff) {
      const [day, month, year] = String(doc.date || "").split("/").map(Number);
      const issued = day && month && year ? new Date(year, month - 1, day).getTime() : NaN;
      if (!Number.isFinite(issued) || issued < cutoff) return false;
    }
    if (!tokens.length) return true;
    // Token-AND, matching the backend searchDocs semantics. Requiring the
    // whole query as one contiguous substring here silently emptied
    // results the backend had already matched token by token.
    const haystack = ` ${normalizeSearchText(`${doc.so} ${doc.title} ${doc.summary} ${doc.linhvuc} ${doc.coquan} ${doc.loai} ${doc.signer}`)} `;
    return tokens.every(token => haystack.includes(token));
  });
};

type RemoteNewsMode = "relevant" | "today" | "political";
const getRemoteNews = async (
  source?: string,
  mode: RemoteNewsMode = "relevant",
  now: Date = new Date()
): Promise<AppsScriptNews[]> => {
  const rows = await requestAction("listNews", source ? { source } : {});
  const mapped = dedupeNews(mapNewsRows(rows, source));
  fallbackUsed = false;
  // "Tin trong ngày" là tin của hôm nay (Asia/Saigon) từ mọi nguồn đã
  // phê duyệt, không phải một nguồn cố định và không qua lọc liên quan
  // rộng (lọc đó từng loại hết tin hôm nay, chỉ còn tin cũ một nguồn).
  // "Tin chính trị" lọc theo nội dung chính trị thật, không theo nguồn.
  if (mode === "today") return prioritizeNews(filterTodayNews(mapped, now));
  if (mode === "political") return prioritizeNews(filterPoliticalNews(mapped));
  return prioritizeNews(filterRelevantNews(mapped));
};

export const newsService = {
  isConfigured(): boolean {
    return Boolean(newsApiUrl()) || !isLegacyAppsScriptAuthMode();
  },
  async getNews(source?: NewsSource): Promise<AppsScriptNews[]> {
    if (isLegacyAppsScriptAuthMode()) return getRemoteNews(source);
    if (source) return getRemoteNews(source);
    const items = await apiClient.get<News[]>("/api/news");
    const valid = (items as AppsScriptNews[]).filter(item =>
      item.status === "published" && item.visibility === "public" &&
      isApprovedNewsSource(item.source || "") &&
      friendlySourceName(item.source || "") !== "Chưa ghi nguồn" &&
      /^https:\/\//i.test(String(item.externalUrl || item.link || "")) &&
      Number.isFinite(Date.parse(String(item.publishedAt || ""))));
    return prioritizeNews(filterRelevantNews(dedupeNews(valid)));
  },

  async getLatestNews(): Promise<AppsScriptNews[]> {
    return getRemoteNews();
  },

  async getNewsBySource(source: NewsSource): Promise<AppsScriptNews[]> {
    return getRemoteNews(source);
  },

  /** Tin đăng hôm nay theo Asia/Saigon, gộp mọi nguồn đã phê duyệt. */
  async getTodayNews(now: Date = new Date()): Promise<AppsScriptNews[]> {
    return getRemoteNews(undefined, "today", now);
  },

  /** Tin chính trị thật từ nguồn Đảng (Nhân Dân), lọc theo nội dung. */
  async getPoliticalNews(): Promise<AppsScriptNews[]> {
    return getRemoteNews("dangcongsan.hoatdong", "political");
  },

  async searchPolicyDocs(params: PolicySearchParams = {}): Promise<{ docs: PolicyDoc[]; archiveSearchUrl: string }> {
    const payload = await requestActionPayload("searchDocs", {
      q: params.q || "",
      type: params.type || "all",
      range: params.range || "all",
      limit: params.limit ?? 20
    });
    const mapped = mapPolicyRows(extractNewsRows(payload));
    fallbackUsed = false;
    const docs = dedupePolicyDocs(filterPolicyDocs(mapped, params))
      .filter(doc => doc.documentKind === "official")
      .slice(0, params.limit ?? 20);
    const archiveSearchUrl = /^https:\/\/congbao\.chinhphu\.vn\//i.test(String(payload?.archiveSearchUrl || ""))
      ? String(payload.archiveSearchUrl)
      : congbaoArchiveUrl(params.q || "", params.type || "all");
    return { docs, archiveSearchUrl };
  },

  async getPolicyDocs(params: PolicySearchParams = {}): Promise<PolicyDoc[]> {
    return (await this.searchPolicyDocs(params)).docs;
  },

  wasFallbackUsed(): boolean {
    return fallbackUsed;
  },

  async getNewsById(id: string): Promise<News> {
    if (isLegacyAppsScriptAuthMode()) {
      const news = await this.getLatestNews();
      const item = news.find(entry => entry.id === id);
      if (!item) throw new Error("Không tìm thấy bản tin.");
      return item;
    }
    return apiClient.get<News>(`/api/news/${encodeURIComponent(id)}`);
  },

  async createNews(data: Partial<News>): Promise<News> {
    return apiClient.post<News>("/api/news", data);
  },

  async updateNews(id: string, data: Partial<News>): Promise<News> {
    return apiClient.patch<News>(`/api/news/${encodeURIComponent(id)}`, data);
  },

  async deleteNews(id: string): Promise<{ message: string }> {
    return apiClient.delete<{ message: string }>(`/api/news/${encodeURIComponent(id)}`);
  }
};

export default newsService;
