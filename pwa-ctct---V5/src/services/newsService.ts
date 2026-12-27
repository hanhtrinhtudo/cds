import { apiClient } from "./apiClient";
import { previewEnvValue } from "../config/previewBackend";
import { News } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { getNewsImageUrl } from "../utils/newsImage";
import { cleanNewsText, friendlySourceName, normalizeSearchText, policyTypeLabel } from "../utils/display";
import { filterRelevantNews, newsRelevanceScore } from "../utils/newsRelevance";
import { dedupePolicyDocs, normalizePolicyDoc, PolicyDoc } from "../utils/policyDoc";

export type { PolicyDoc };
export { dedupePolicyDocs, filterRelevantNews };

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

const requestActionOnce = async (action: string, params: Record<string, unknown> = {}): Promise<any[]> => {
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
  return extractNewsRows(payload);
};

// App background load and NewsCenter mount both request the aggregate
// listNews; without sharing, two concurrent requests each made the TEST
// Apps Script fetch all three RSS feeds (cache race: both miss), doubling
// latency/quota and causing the timeouts above. Share one in-flight
// request per action+params; rows are mapped into new objects per caller.
const inFlightNewsRequests = new Map<string, Promise<any[]>>();
const requestAction = (action: string, params: Record<string, unknown> = {}): Promise<any[]> => {
  const key = `${action}:${JSON.stringify(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)))}`;
  const existing = inFlightNewsRequests.get(key);
  if (existing) return existing;
  const promise = requestActionOnce(action, params);
  inFlightNewsRequests.set(key, promise);
  const clear = () => { if (inFlightNewsRequests.get(key) === promise) inFlightNewsRequests.delete(key); };
  promise.then(clear, clear);
  return promise;
};

const categoryForSource = (source: string): string => {
  if (source === "vnexpress") return "Tin trong ngày";
  if (source === "chinhphu" || source === "baochinhphu") return "Chính sách mới";
  if (source.startsWith("dangcongsan") || source === "nhandan") return "Tin chính trị ĐCSVN";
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
    return {
      ...item,
      title: cleanNewsText(item.title, source),
      summary: cleanNewsText(item.summary, source),
      content: cleanNewsText(item.content, source),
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
      return {
        id: String(row.id || row.ID || row.slug || stableId(link || String(row.title), index)),
        title: cleanNewsText(row.title || row.tieuDe || row.name || "Tin tức", source),
        category: categoryForSource(String(row.source || row.nguon || requestedSource || "")),
        summary: cleanNewsText(row.summary || row.description || row.moTa || row.content || "", source),
        content: cleanNewsText(row.content || row.noiDung || row.summary || row.description || "", source),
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

const mapPolicyRows = (rows: any[]): PolicyDoc[] =>
  rows.filter(row => {
    if (!row) return false;
    const status = String(row.status || row.state || row.effectiveStatus || "").toLowerCase();
    if (["draft", "expired", "retired", "archived", "repealed"].includes(status)) return false;
    const doc = normalizePolicyDoc(row);
    return Boolean(doc.title && doc.sourceLabel && doc.date && (doc.so || doc.link || doc.pdf));
  }).map(row => normalizePolicyDoc(row));

export const filterPolicyDocs = (docs: PolicyDoc[], params: PolicySearchParams): PolicyDoc[] => {
  const tokens = normalizeSearchText(params.q || "").split(" ").filter(Boolean);
  const typeLabel = params.type && params.type !== "all" ? policyTypeLabel(params.type) : "";
  return docs.filter(doc => {
    if (typeLabel && doc.loai !== typeLabel) return false;
    if (!tokens.length) return true;
    // Token-AND, matching the backend searchDocs semantics. Requiring the
    // whole query as one contiguous substring here silently emptied
    // results the backend had already matched token by token.
    const haystack = ` ${normalizeSearchText(`${doc.so} ${doc.title} ${doc.summary} ${doc.linhvuc} ${doc.coquan}`)} `;
    return tokens.every(token => haystack.includes(token));
  });
};

const getRemoteNews = async (source?: string): Promise<AppsScriptNews[]> => {
  const rows = await requestAction("listNews", source ? { source } : {});
  const mapped = mapNewsRows(rows, source);
  fallbackUsed = false;
  return prioritizeNews(filterRelevantNews(dedupeNews(mapped)));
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

  async getPolicyDocs(params: PolicySearchParams = {}): Promise<PolicyDoc[]> {
    const rows = await requestAction("searchDocs", {
      q: params.q || "",
      type: params.type || "all",
      range: params.range || "all",
      limit: params.limit ?? 20
    });
    const mapped = mapPolicyRows(rows);
    fallbackUsed = false;
    return dedupePolicyDocs(filterPolicyDocs(mapped, params)).slice(0, params.limit ?? 20);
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
