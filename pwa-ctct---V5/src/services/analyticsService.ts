import { getPersistenceApiUrl } from "./persistenceService";
import { isBoundTokenCurrent } from "./apiClient";
import { canonicalUnitName } from "../utils/unitCatalog";
import { redactLogValue } from "../utils/diagnostics";

const REQUEST_TIMEOUT_MS = 30_000;

export type AnalyticsEventType =
  | "LOGIN" | "LOGOUT" | "APP_OPEN" | "TAB_OPEN"
  | "OPEN_TOPIC" | "OPEN_DOCUMENT" | "READ_PROGRESS" | "MARK_COMPLETE"
  | "BOOKMARK_ADD" | "BOOKMARK_REMOVE"
  | "QUIZ_START" | "QUIZ_SUBMIT"
  | "REVIEW_OPEN" | "REVIEW_COMPLETE"
  | "NEWS_VIEW"
  | "AI_OPEN" | "AI_PROMPT" | "AI_RESPONSE"
  | "PROFILE_OPEN" | "RESULTS_OPEN"
  | "ADMIN_OPEN" | "ADMIN_VIEW_USER" | "ADMIN_VIEW_REPORT";

export interface AnalyticsHealth {
  ok: boolean;
  service: "analytics";
  supportsAnalytics: boolean;
  apiVersion: number;
  schemaVersion: number;
  build?: string;
  sheetsReady: boolean;
  actions?: string[];
  time?: string;
}

export interface AnalyticsEventPayload {
  eventId?: string;
  eventType: AnalyticsEventType;
  resourceType?: string;
  resourceId?: string;
  resourceTitle?: string;
  category?: string;
  score?: number;
  progressPercent?: number;
  durationSeconds?: number;
  status?: string;
  metadata?: Record<string, unknown>;
  clientTime?: string;
  sessionId?: string;
  device?: string;
  appVersion?: string;
}

export interface AnalyticsEventRecord extends AnalyticsEventPayload {
  eventId: string;
  userId: string;
  username?: string;
  fullName?: string;
  unit?: string;
  role?: string;
  createdAt: string;
}

export interface AnalyticsFilters {
  // "all" + from/to: kỳ dài hơn 30 ngày lấy toàn bộ rồi lọc theo ngày ở client,
  // vì máy chủ hiện chỉ hiểu today/7d/30d và tự coi giá trị lạ là 7 ngày.
  range?: "today" | "7d" | "30d" | "all";
  from?: string;
  to?: string;
  unit?: string;
  eventType?: string;
  userId?: string;
  query?: string;
  limit?: number;
  pageSize?: number;
  cursor?: string;
}
export interface AnalyticsEventsPage { items: AnalyticsEventRecord[]; total?: number; pageSize?: number; hasNext?: boolean; nextCursor?: string | null; complete?: boolean }

export interface AnalyticsSummary {
  totalUsers?: number;
  activeToday?: number;
  loggedInToday?: number;
  loginEventsToday?: number;
  learningToday?: number;
  completedTopics?: number;
  quizSubmissions?: number;
  averageScore?: number;
  weakLearners?: number;
  units?: Array<{ unit: string; users: number; activeUsers: number; completionRate: number | null; averageScore: number | null; scoreCount?: number; peqiAverage?: number | null; completionNumerator?: number; completionDenominator?: number }>;
  recentEvents?: AnalyticsEventRecord[];
}

export interface PEQIResult {
  score: number;
  level: "Xuất sắc" | "Tốt" | "Đạt" | "Cần hỗ trợ" | "Nguy cơ thấp/chưa tham gia";
  factors: Record<string, number>;
  riskFlags: string[];
  recommendation: string;
}

export class AnalyticsError extends Error {
  code: string;
  retryable: boolean;

  constructor(code: string, retryable = false) {
    super("Không thể đồng bộ dữ liệu phân tích học tập.");
    this.name = "AnalyticsError";
    this.code = code;
    this.retryable = retryable;
  }
}

const analyticsCache = new Map<string, { at: number; value: unknown }>();
const analyticsInFlight = new Map<string, Promise<unknown>>();
let analyticsCacheGeneration = 0;
const analyticsCacheKey = (action: string, token: string | undefined, payload: Record<string, unknown>) => {
  const raw = `${token || ""}:${action}:${JSON.stringify(payload)}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
};
const requestOnce = async <T>(action: string, token?: string, payload: Record<string, unknown> = {}): Promise<T> => {
  // API-08: never send a previous session's event/read under (or after) a
  // successor session; a deferred event bound to the old token is dropped.
  if (token && !isBoundTokenCurrent(token)) throw new AnalyticsError("SESSION_CHANGED", false);
  const base = getPersistenceApiUrl();
  if (!base) throw new AnalyticsError("ANALYTICS_URL_MISSING");
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = new URL(base);
    url.searchParams.set("action", action);
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ ...(token ? { token } : {}), ...payload }),
      cache: "no-store",
      signal: controller.signal
    });
    const text = await response.text();
    if (token && !isBoundTokenCurrent(token)) throw new AnalyticsError("SESSION_CHANGED", false);
    if (!response.ok) throw new AnalyticsError(`HTTP_${response.status}`, response.status >= 500);
    let json: any;
    try { json = text ? JSON.parse(text) : {}; }
    catch { throw new AnalyticsError("INVALID_RESPONSE", true); }
    if (json?.ok !== true || json?.error) {
      throw new AnalyticsError(String(json?.error || "ANALYTICS_REJECTED"), true);
    }
    return json as T;
  } catch (error) {
    if (error instanceof AnalyticsError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw new AnalyticsError("TIMEOUT", true);
    throw new AnalyticsError("NETWORK_ERROR", true);
  } finally {
    window.clearTimeout(timeout);
  }
};

const request = async <T>(action: string, token?: string, payload: Record<string, unknown> = {}): Promise<T> => {
  // Stale token must not even be served from the previous session's cache.
  if (token && !isBoundTokenCurrent(token)) throw new AnalyticsError("SESSION_CHANGED", false);
  const cacheable = action === "analytics.health" || action.startsWith("analytics.summary.") || action.startsWith("analytics.events.");
  if (!cacheable) {
    const result = await requestOnce<T>(action, token, payload);
    if (action === "analytics.event.log") { analyticsCacheGeneration++; analyticsCache.clear(); analyticsInFlight.clear(); }
    return result;
  }
  const key = analyticsCacheKey(action, token, payload);
  const cached = analyticsCache.get(key);
  const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
  const revalidate = () => {
    const pending = analyticsInFlight.get(key) as Promise<T> | undefined;
    if (pending) return pending;
    const generation = analyticsCacheGeneration;
    const next = requestOnce<T>(action, token, payload).then(value => {
      if (generation === analyticsCacheGeneration && (!token || isBoundTokenCurrent(token))) analyticsCache.set(key, { at: Date.now(), value: structuredClone(value) });
      return value;
    }).finally(() => { if (analyticsInFlight.get(key) === next) analyticsInFlight.delete(key); });
    analyticsInFlight.set(key, next);
    return next;
  };
  if (cached && age <= 30_000) return structuredClone(cached.value) as T;
  if (cached && age <= 180_000) { void revalidate().catch(() => undefined); return structuredClone(cached.value) as T; }
  return structuredClone(await revalidate());
};

const sanitizeEvent = (event: AnalyticsEventPayload): AnalyticsEventPayload => {
  // Deep-redact metadata for every event type: secret keys / embedded
  // credentials must never reach the analytics log, not just AI prompts.
  const metadata = redactLogValue({ ...(event.metadata || {}) }) as Record<string, unknown>;
  if (event.eventType === "AI_PROMPT" || event.eventType === "AI_RESPONSE") {
    delete metadata.prompt;
    delete metadata.question;
    delete metadata.answer;
    delete metadata.response;
    delete metadata.content;
  }
  return {
    ...event,
    metadata,
    clientTime: event.clientTime || new Date().toISOString(),
    device: event.device || "web",
    appVersion: event.appVersion || "ptkv-static"
  };
};

export const finiteAnalyticsNumber = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};
const normalizeAnalyticsSummary = (summary: AnalyticsSummary): AnalyticsSummary => {
  const grouped = new Map<string, any>();
  (summary.units || []).forEach(unit => {
    const name = canonicalUnitName(unit.unit);
    const current = grouped.get(name) || { unit: name, users: 0, activeUsers: 0, completionNumerator: 0, completionDenominator: 0, scoreWeighted: 0, scoreCount: 0, unweightedScores: [] as number[] };
    const users = Math.max(0, finiteAnalyticsNumber(unit.users) || 0);
    current.users += users;
    current.activeUsers += Math.min(users, Math.max(0, finiteAnalyticsNumber(unit.activeUsers) || 0));
    const numerator = finiteAnalyticsNumber(unit.completionNumerator);
    const denominator = finiteAnalyticsNumber(unit.completionDenominator);
    // Chỉ tính tiến độ khi backend cấp tử số/mẫu số thật; không suy từ tỷ lệ cũ.
    if (numerator !== undefined && denominator !== undefined && denominator > 0 && numerator >= 0 && numerator <= denominator) {
      current.completionNumerator += numerator;
      current.completionDenominator += denominator;
    }
    const averageScore = finiteAnalyticsNumber(unit.averageScore);
    const scoreCount = finiteAnalyticsNumber(unit.scoreCount);
    if (averageScore !== undefined && scoreCount !== undefined && scoreCount > 0) {
      current.scoreWeighted += averageScore * scoreCount;
      current.scoreCount += scoreCount;
    } else if (averageScore !== undefined) current.unweightedScores.push(averageScore);
    grouped.set(name, current);
  });
  const seenEvents = new Set<string>();
  const numericSummary: AnalyticsSummary = { ...summary };
  (["totalUsers","activeToday","loggedInToday","loginEventsToday","learningToday","completedTopics","quizSubmissions","averageScore","weakLearners"] as const)
    .forEach(key => { numericSummary[key] = finiteAnalyticsNumber(summary[key]); });
  // Backend cũ trả averageScore=0 khi chưa có điểm nào; chỉ giữ 0 khi có
  // bằng chứng scoreCount > 0, tránh hiển thị điểm 0 giả ở Tổng quan/Báo cáo.
  const totalScoreCount = (summary.units || []).reduce((sum, u) => sum + (finiteAnalyticsNumber(u.scoreCount) || 0), 0);
  if (finiteAnalyticsNumber(summary.averageScore) === 0 && totalScoreCount === 0) numericSummary.averageScore = undefined;

  return {
    ...numericSummary,
    units: Array.from(grouped.values()).map(unit => ({
      unit: unit.unit, users: unit.users, activeUsers: unit.activeUsers,
      completionNumerator: unit.completionDenominator ? unit.completionNumerator : undefined,
      completionDenominator: unit.completionDenominator || undefined,
      completionRate: unit.completionDenominator ? Math.round(unit.completionNumerator / unit.completionDenominator * 1000) / 10 : null,
      scoreCount: unit.scoreCount || undefined,
      averageScore: unit.scoreCount ? Math.round((unit.scoreWeighted / unit.scoreCount) * 10) / 10 : unit.unweightedScores.length === 1 && unit.unweightedScores[0] !== 0 ? unit.unweightedScores[0] : null
    })),
    recentEvents: normalizeAnalyticsEvents(summary.recentEvents || []).filter(event=>{const k=String(event.eventId||"");if(!k)return true;if(seenEvents.has(k))return false;seenEvents.add(k);return true;})
  };
};

export const normalizeAnalyticsEvent = (event:any):AnalyticsEventRecord=>({eventId:String(event.eventId||event.EventID||""),userId:String(event.userId||event.UserID||""),username:event.username||event.Username||undefined,fullName:event.fullName||event.FullName||undefined,unit:canonicalUnitName(event.unit||event.Unit),role:event.role||event.Role,eventType:event.eventType||event.EventType,resourceType:event.resourceType||event.ResourceType,resourceId:event.resourceId||event.ResourceID,resourceTitle:event.resourceTitle||event.ResourceTitle,category:event.category||event.Category,score:finiteAnalyticsNumber(event.score??event.Score),progressPercent:finiteAnalyticsNumber(event.progressPercent??event.ProgressPercent),status:event.status||event.Status,createdAt:event.createdAt||event.CreatedAt||""});
export const normalizeAnalyticsEvents = (events:any[]=[]):AnalyticsEventRecord[]=>{
  const seen=new Set<string>();
  return events.map(normalizeAnalyticsEvent)
    .filter(event=>{const k=String(event.eventId||"");if(!k)return true;if(seen.has(k))return false;seen.add(k);return true;})
    .sort((a,b)=>(Date.parse(b.createdAt||"")||0)-(Date.parse(a.createdAt||"")||0));
};

export async function collectAnalyticsPages(
  fetchPage: (cursor?: string) => Promise<AnalyticsEventsPage>, maxPages = 200
): Promise<AnalyticsEventRecord[]> {
  const all: AnalyticsEventRecord[] = []; const seen = new Set<string>();
  let cursor: string | undefined; const seenCursors = new Set<string>(); let expectedTotal: number | undefined;
  let rawFetched = 0;
  for (let page = 0; page < maxPages; page++) {
    const result = await fetchPage(cursor);
    const items = result.items || [];
    if (result.total !== undefined) { if (expectedTotal !== undefined && result.total !== expectedTotal) throw new AnalyticsError("ANALYTICS_INCOMPLETE", true); expectedTotal = result.total; }
    rawFetched += items.length;
    items.forEach(item => { const k = String(item.eventId || ""); if (!k || !seen.has(k)) { if (k) seen.add(k); all.push(item); } });
    if (result.hasNext === undefined && result.total === undefined) {
      // Backend chưa phân trang: trang đầy giới hạn nghĩa là có thể còn
      // dữ liệu bị cắt — báo lỗi rõ, không coi là đầy đủ.
      if (items.length >= 500) throw new AnalyticsError("ANALYTICS_PAGINATION_UNSUPPORTED", true);
      return normalizeAnalyticsEvents(all);
    }
    if (!result.hasNext) {
      // total của máy chủ là số dòng; dòng trùng eventId trong nguồn bị
      // khử trùng theo định nghĩa sự kiện duy nhất nên số duy nhất có
      // thể nhỏ hơn total mà dữ liệu vẫn đủ (đã nhận đủ mọi dòng).
      // Chỉ báo thiếu khi chưa nhận đủ dòng và số duy nhất cũng lệch.
      if (result.total !== undefined && all.length !== result.total && rawFetched !== result.total)
        throw new AnalyticsError("ANALYTICS_INCOMPLETE", true);
      return normalizeAnalyticsEvents(all);
    }
    if (!result.nextCursor || result.nextCursor === cursor || seenCursors.has(result.nextCursor))
      throw new AnalyticsError("ANALYTICS_CURSOR_INVALID", true);
    seenCursors.add(result.nextCursor); cursor = result.nextCursor;
  }
  throw new AnalyticsError("ANALYTICS_TOO_MANY_PAGES", true);
}
export const analyticsService = {
  async health(token?: string): Promise<AnalyticsHealth> {
    return request<AnalyticsHealth>("analytics.health", token);
  },

  isSupported(health: Partial<AnalyticsHealth> | null): boolean {
  return Boolean(
    health?.ok === true &&
    String(health.service || "").toLowerCase() === "analytics" &&
    health.supportsAnalytics === true &&
    health.sheetsReady === true
  );
},

  logEvent(token: string, event: AnalyticsEventPayload) {
    const payload = sanitizeEvent(event); if (!payload.eventId) payload.eventId = `evt_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`; return request<{ ok: true; created?: boolean; item?: AnalyticsEventRecord }>("analytics.event.log", token, payload as unknown as Record<string, unknown>);
  },

  async getMyEvents(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventRecord[]> {
    return (await this.getMyEventsPage(token, filters)).items;
  },
  async getMyEventsPage(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventsPage> {
    const result = await request<any>("analytics.events.mine", token, filters as Record<string, unknown>);
    return { ...result, items: normalizeAnalyticsEvents(result.items || []) };
  },
  /** Lấy ĐỦ mọi trang theo cursor máy chủ; không cắt âm thầm ở giới hạn
   * trang. Backend cũ không trả hasNext/total mà trả đúng giới hạn trang
   * thì ném lỗi chưa đầy đủ thay vì công bố số tối thiểu như số cuối. */
  async getMyEventsAll(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventRecord[]> {
    const all:any = await request<any>("analytics.events.mine", token, { ...filters, all: true } as Record<string, unknown>).catch(()=>null);
    if (all && all.complete === true && Array.isArray(all.items) && Number(all.total) === all.items.length)
      return normalizeAnalyticsEvents(all.items);
    return collectAnalyticsPages(cursor => this.getMyEventsPage(token, { ...filters, cursor, pageSize: filters.pageSize || 200 }));
  },

  async adminListEvents(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventRecord[]> {
    return (await this.adminListEventsPage(token, filters)).items;
  },
  async adminListEventsPage(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventsPage> {
    const result = await request<any>("analytics.events.adminlist", token, filters as Record<string, unknown>);
    return { ...result, items: normalizeAnalyticsEvents(result.items || []) };
  },
  async adminListEventsAll(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsEventRecord[]> {
    // Một lượt quét máy chủ trả đủ kỳ; bản cũ mỗi trang cursor lại quét
    // toàn bộ sheet. Backend chưa hỗ trợ all/complete thì rơi về cursor.
    const all:any = await request<any>("analytics.events.adminlist", token, { ...filters, all: true } as Record<string, unknown>).catch(()=>null);
    if (all && all.complete === true && Array.isArray(all.items) && Number(all.total) === all.items.length)
      return normalizeAnalyticsEvents(all.items);
    return collectAnalyticsPages(cursor => this.adminListEventsPage(token, { ...filters, cursor, pageSize: filters.pageSize || 500 }));
  },

  async getAdminSummary(token: string, filters: AnalyticsFilters = {}): Promise<AnalyticsSummary> {
    const result = await request<{ ok: true; data?: AnalyticsSummary }>("analytics.summary.admin", token, filters as Record<string, unknown>);
    return normalizeAnalyticsSummary(result.data || {});
  },

  async getUserSummary(token: string, userId: string): Promise<AnalyticsSummary> {
    const result = await request<{ ok: true; data?: AnalyticsSummary }>("analytics.summary.user", token, { userId });
    return normalizeAnalyticsSummary(result.data || {});
  },

  async getUnitSummary(token: string, unit: string): Promise<AnalyticsSummary> {
    const result = await request<{ ok: true; data?: AnalyticsSummary }>("analytics.summary.unit", token, { unit: canonicalUnitName(unit) });
    return normalizeAnalyticsSummary(result.data || {});
  },

  async getUserPEQI(token: string, userId: string): Promise<PEQIResult | null> {
    const result = await request<{ ok: true; data?: PEQIResult }>("analytics.peqi.user", token, { userId });
    return result.data || null;
  },

  async getUnitPEQI(token: string, unit: string): Promise<PEQIResult | null> {
    const result = await request<{ ok: true; data?: PEQIResult }>("analytics.peqi.unit", token, { unit: canonicalUnitName(unit) });
    return result.data || null;
  }
};

export default analyticsService;
