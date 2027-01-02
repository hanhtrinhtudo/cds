import { canonicalUnitName, isCanonicalUnitName } from "../utils/unitCatalog";
import { isVerifiedTestPreview, previewEnvValue } from "../config/previewBackend";
import { DEFAULT_VILLAGES, foldVietnamese, FORCE_STATUSES, MILITIA_CATEGORIES, normalizeForceStatus, normalizeMilitiaCategory, resolveVillage } from "../utils/militiaCatalog";
import { roleFromPayload, toAppsScriptRole } from "../utils/roleCatalog";
export class ApiError extends Error {
  status: number;
  details?: any;
  code: string;
  retryable: boolean;

  constructor(message: string, status: number, details?: any) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    this.code = String(details?.code || details?.errorCode || (status ? `HTTP_${status}` : "NETWORK_ERROR"));
    this.retryable = typeof details?.retryable === "boolean" ? details.retryable : [0, 408, 429, 500, 502, 503, 504].includes(status);
  }
}

export interface ApiRequestOptions extends RequestInit {
  /** Per-attempt timeout. 0 disables it; defaults: 30s read, 60s write. */
  timeoutMs?: number;
  /** Extra attempts for idempotent GET/HEAD only (clamped to 0..2). */
  retries?: number;
  /** "reload" bypasses fresh/stale read cache (explicit Làm mới), still joins in-flight and refreshes cache. */
  cache?: "default" | "reload";
}

const TOKEN_KEY = "app_auth_token";
const viteEnv = new Proxy(((import.meta as any).env || {}) as Record<string, string | undefined>, { get: (_t, k) => previewEnvValue(String(k)) });
const API_BASE_URL = (viteEnv.VITE_API_BASE_URL || "").replace(/\/$/, "");
const LEGACY_AUTH_MODE = viteEnv.VITE_AUTH_MODE === "legacy_apps_script";
const LEGACY_AUTH_API_URL = (viteEnv.VITE_LEGACY_AUTH_API_URL || "").trim();
export const apiStorageScope = () => {
  const raw = `${typeof location!=="undefined"?location.origin:"server"}:${LEGACY_AUTH_MODE ? `legacy:${LEGACY_AUTH_API_URL}` : `express:${API_BASE_URL}`}`;
  let hash = 0; for (let i=0;i<raw.length;i++) hash = ((hash<<5)-hash+raw.charCodeAt(i))|0;
  return `backend-${Math.abs(hash).toString(36)}`;
};

const getErrorMessage = (status: number, message?: string): string => {
  if (message) return message;
  switch (status) {
    case 400: return "Yêu cầu không hợp lệ hoặc lỗi dữ liệu đầu vào.";
    case 401: return "Đồng chí chưa đăng nhập hoặc phiên làm việc đã hết hạn.";
    case 403: return "Tài khoản của đồng chí không có quyền thực hiện chức năng này.";
    case 404: return "Không tìm thấy dữ liệu yêu cầu trên hệ thống.";
    case 408: return "Máy chủ phản hồi quá lâu. Vui lòng thử lại.";
    case 409: return "Dữ liệu đã thay đổi. Vui lòng tải lại rồi thử lại.";
    case 429: return "Hệ thống đang bận. Vui lòng chờ một lát rồi thử lại.";
    case 500: return "Lỗi máy chủ hệ thống. Vui lòng liên hệ quản trị viên.";
    case 502:
    case 503:
    case 504: return "Máy chủ tạm thời chưa phản hồi. Vui lòng thử lại sau.";
    default: return "Đã xảy ra lỗi không xác định kết nối cơ sở dữ liệu.";
  }
};

function getAuthToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

// Every request binds the auth session (token + generation) it started
// under. A switch/logout/re-login — even back to the same token string —
// bumps the generation, so in-flight results and pending retries from the
// previous session are discarded instead of crossing accounts.
let authSessionGeneration = 0;

function setAuthToken(token: string): void {
  const previous = getAuthToken();
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ }
  // Cached reads are keyed by token fingerprint, but an identity switch must
  // also retire in-flight reads started for the previous account.
  if (previous !== token) { authSessionGeneration++; clearApiCache(); }
}

function clearAuthToken(): void {
  const previous = getAuthToken();
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
  if (previous !== null) authSessionGeneration++;
  clearApiCache();
}

/** Identity a task started under (API-08). Every async/deferred task binds
 *  userId + token + generation up front; after a logout/switch/re-login the
 *  binding is stale and its results must be discarded, never applied to the
 *  successor session and never re-sent under the successor's token. */
export interface SessionBinding {
  userId: string | null;
  token: string | null;
  generation: number;
}

const storedUserId = (): string | null => {
  try {
    const raw = localStorage.getItem("current_user");
    const id = raw ? JSON.parse(raw)?.id : null;
    return id == null || id === "" ? null : String(id);
  } catch { return null; }
};

/** Bind the current session for `userId`. A binding requested for an
 *  account that is no longer the stored session user (deferred task of the
 *  previous account firing after a switch) is born stale: it can never
 *  become current, so it cannot flush/apply under the new token. */
export const bindSession = (userId?: string | null): SessionBinding => {
  const boundUserId = userId ?? null;
  const mismatched = boundUserId !== null && storedUserId() !== boundUserId;
  return {
    userId: boundUserId,
    token: getAuthToken(),
    generation: mismatched ? -1 : authSessionGeneration,
  };
};

export const isSessionCurrent = (binding?: SessionBinding | null): boolean =>
  Boolean(binding)
  && binding!.generation === authSessionGeneration
  && binding!.token === getAuthToken()
  && (binding!.userId === null || storedUserId() === binding!.userId);

/** Direct-fetch services (persistence/analytics) hold a raw token instead
 *  of going through request(): it may only be sent while it is still the
 *  current session token. */
export const isBoundTokenCurrent = (token?: string | null): boolean =>
  Boolean(token) && token === getAuthToken();

/** Run a UI/cache/analytics side effect only if its session is still the
 *  active one. Returns whether it ran. */
export const runIfSessionCurrent = (binding: SessionBinding | null | undefined, effect: () => void): boolean => {
  if (!isSessionCurrent(binding)) return false;
  effect();
  return true;
};

// In-memory only (never persisted): duplicate page mounts share one Apps
// Script request, and short-lived GET data can render immediately while a
// background revalidation refreshes it. Any mutation invalidates everything,
// so a successful write is never followed by a pre-write cached read.
type ApiCacheEntry = { at: number; value: unknown };
const apiCache = new Map<string, ApiCacheEntry>();
const apiInFlight = new Map<string, Promise<unknown>>();
let apiCacheGeneration = 0;
export const clearApiCache = () => { apiCacheGeneration++; apiCache.clear(); apiInFlight.clear(); };
const tokenFingerprint = (boundToken?: string | null) => {
  const token = boundToken || "anonymous";
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) hash = Math.imul(hash ^ token.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
};
const cloneCached = <T,>(value: T): T => {
  try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); }
};
const cachePolicy = (endpoint: string): { freshMs: number; staleMs: number } | null => {
  if (/^https?:\/\//i.test(endpoint)) return null;
  if (endpoint.startsWith("/api/education-quality/records")) return { freshMs: 120_000, staleMs: 600_000 };
  if (endpoint.startsWith("/api/users") || endpoint.startsWith("/api/militia/users")) return { freshMs: 120_000, staleMs: 600_000 };
  if (/^\/api\/(learning|exams|quiz|rankings|militia|centralized-sessions|achievements)/.test(endpoint)) return { freshMs: 90_000, staleMs: 600_000 };
  if (endpoint.startsWith("/api/audit-logs")) return { freshMs: 60_000, staleMs: 300_000 };
  return null;
};


const mapLegacyStatus = (status: unknown): string => {
  const normalized = String(status || "").trim().toLowerCase();
  if (["suspended", "locked", "khóa", "khoa"].includes(normalized)) return "suspended";
  if (["rejected", "denied", "từ chối", "tu choi"].includes(normalized)) return "rejected";
  if (["pending", "chờ duyệt", "cho duyet"].includes(normalized)) return "pending";
  return "active";
};


const categoryCodeOf = (value: unknown) => {
  const raw = String(value || "").trim();
  return MILITIA_CATEGORIES.find(item => item.code === raw)?.code || normalizeMilitiaCategory(raw);
};
const forceStatusCodeOf = (value: unknown) => {
  const raw = String(value || "").trim();
  return FORCE_STATUSES.find(item => item.code === raw)?.code || normalizeForceStatus(raw);
};
const legacyTruthy = (value: unknown): boolean =>
  value === true || value === 1 || ["true", "1", "yes", "co", "có", "x"].includes(foldVietnamese(value));

const legacyScopes = (value: unknown): string[] | undefined => {
  if (Array.isArray(value)) return value.map(String).map(item => item.trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) {
    try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return legacyScopes(parsed); } catch { /* chuỗi phân tách */ }
    return value.split(/[,;|]/).map(item => item.trim()).filter(Boolean);
  }
  return undefined;
};

const legacyHistory = (value: unknown) => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : undefined; } catch { return undefined; }
  }
  return undefined;
};

const normalizeLegacyVillage = (raw: any, fallbackId = "") => {
  const code = String(raw?.code || raw?.id || raw?.villageId || fallbackId || "").trim().toUpperCase();
  const fallback = DEFAULT_VILLAGES.find(item => item.code === code);
  const rawName = String(raw?.name || raw?.villageName || raw?.["Tên thôn/bản"] || "").trim();
  const genericName = /^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(rawName);
  const name = !rawName || (genericName && fallback && !fallback.isPlaceholderName) ? fallback?.name || rawName || code : rawName;
  return {
    id: String(raw?.id || raw?.villageId || code || fallback?.id || ""),
    code: code || fallback?.code || "",
    name,
    aliases: Array.isArray(raw?.aliases) ? raw.aliases.map(String) : fallback?.aliases,
    sortOrder: Number(raw?.sortOrder || fallback?.sortOrder || 999),
    // Tên chờ cũ đã được thay bằng tên chuẩn ở trên nên không còn cờ chờ tên.
    isPlaceholderName: genericName && name === rawName ? true : (/^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(name))
  };
};

const normalizeLegacyUser = (rawInput: any) => {
  const raw = rawInput?.user || rawInput?.data?.user || rawInput?.data || rawInput || {};
  const now = new Date().toISOString();
  const username = String(raw?.username || raw?.["Tài khoản"] || raw?.taiKhoan || raw?.account || "").trim() || undefined;
  const login = username || raw?.email || raw?.phone || "";
  const villageRaw = raw?.villageId || raw?.villageCode || raw?.village || raw?.["Thôn/bản"] || raw?.["Thôn"] || raw?.thonBan || raw?.thon || "";
  const village = resolveVillage(villageRaw).village;
  const category = categoryCodeOf(raw?.militiaCategory || raw?.category || raw?.["Đối tượng"] || raw?.doiTuong || "");
  const hasMilitiaProfile = Boolean(villageRaw || category);
  const unit = canonicalUnitName(raw?.organizationName || raw?.unitId || raw?.unit || raw?.["Đơn vị"] || raw?.donVi || (hasMilitiaProfile ? "Ban CHQS xã Yên Thế" : ""));
  return {
    id: String(raw?.id || raw?.ID || raw?.userId || login || ""),
    fullName: String(raw?.fullName || raw?.name || raw?.["Họ và tên"] || raw?.hoTen || raw?.displayName || login || "Người dùng"),
    email: String(raw?.email || (String(login).includes("@") ? login : "")),
    phone: String(raw?.phone || raw?.["Số điện thoại"] || raw?.soDienThoai || raw?.sdt || (!String(login).includes("@") && login !== username ? login : "")),
    avatar: "",
    unitId: unit,
    organizationId: raw?.organizationId || raw?.OrganizationID || raw?.orgId || undefined,
    organizationName: raw?.organizationName || raw?.OrganizationName || raw?.canonicalOrganizationName || (unit !== "Chưa xác định đơn vị" ? unit : undefined),
    organizationPath: raw?.organizationPath || raw?.OrganizationPath || undefined,
    scopeLevel: raw?.scopeLevel || raw?.ScopeLevel || undefined,
    username,
    birthYear: Number(raw?.birthYear || raw?.["Năm sinh"] || raw?.namSinh || 0) || undefined,
    villageId: village?.id || (String(villageRaw || "").trim() || undefined),
    village: village?.name || String(raw?.village || raw?.["Thôn/bản"] || raw?.thonBan || "").trim() || undefined,
    militiaCategory: category || undefined,
    forceStatus: hasMilitiaProfile ? forceStatusCodeOf(raw?.forceStatus || raw?.["Trạng thái lực lượng"] || raw?.trangThaiLucLuong) : undefined,
    position: String(raw?.position || raw?.["Chức vụ"] || raw?.chucVu || "").trim() || undefined,
    joinedForceAt: String(raw?.joinedForceAt || raw?.["Ngày vào lực lượng"] || raw?.ngayVaoLucLuong || "").trim() || undefined,
    note: String(raw?.note || raw?.["Ghi chú"] || raw?.ghiChu || "").trim() || undefined,
    passwordChangedAt: String(raw?.passwordChangedAt || raw?.password_changed_at || "").trim() || undefined,
    managementScopes: legacyScopes(raw?.managementScopes || raw?.management_scopes || raw?.scopes),
    forceHistory: legacyHistory(raw?.forceHistory || raw?.force_history),
    role: roleFromPayload(raw),
    accountStatus: mapLegacyStatus(raw?.accountStatus || raw?.status || raw?.["Trạng thái"] || raw?.trangThai),
    mustChangePassword: legacyTruthy(raw?.mustChangePassword ?? raw?.must_change_password ?? raw?.["Đổi mật khẩu lần đầu"]),
    activationStatus: raw?.activationStatus || raw?.activation_status || undefined,
    handoverConfirmedAt: raw?.handoverConfirmedAt || undefined,
    handoverConfirmedBy: raw?.handoverConfirmedBy || undefined,
    activationExpiresAt: raw?.activationExpiresAt || undefined,
    createdAt: String(raw?.createdAt || raw?.["Ngày tạo"] || raw?.ngayTao || now),
    updatedAt: String(raw?.updatedAt || raw?.["Cập nhật"] || raw?.capNhat || now),
    lastLoginAt: String(raw?.lastLoginAt || "")
  };
};

const requireLegacyUserPayload = (payload: any, action: string): any => {
  const user = payload?.user || payload?.data?.user || payload?.data;
  if (!user || typeof user !== "object" || !(user.id || user.ID || user.userId || user.username)) {
    throw new ApiError(
      `[APPS_SCRIPT_OUTDATED] Máy chủ trả thành công cho ${action} nhưng không kèm bản ghi tài khoản để đối chiếu (bản cũ/v4). ` +
      "Chưa xác nhận được thay đổi trên giao diện; hãy tải lại danh sách để kiểm tra trước khi thao tác lại, và đề nghị chủ sở hữu triển khai auth v5.",
      501, { code: "APPS_SCRIPT_OUTDATED", action }
    );
  }
  return payload;
};

const legacyPayloadList = (payload: any): any[] => {
  const value = payload?.users || payload?.villages || payload?.militia || payload?.people || payload?.audit || payload?.logs || payload?.data?.users || payload?.data?.villages || payload?.data?.audit || payload?.data || payload;
  return Array.isArray(value) ? value : [];
};

// Response contract, shared by the Express and Apps Script paths: a 2xx
// body must be a JSON object/array; ok/success, when present, must be
// booleans; ok=false, success=false or a top-level error is a failure
// even on HTTP 200 — never data. Envelope failures are not retried unless
// the payload says retryable or carries a transient status.
const assertResponseShape = (data: any, action?: string): void => {
  const invalid = () => new ApiError("Máy chủ trả về dữ liệu không đúng định dạng; chưa xác nhận kết quả.", 502, { code: "INVALID_RESPONSE", retryable: true, action });
  if (!data || typeof data !== "object") throw invalid();
  if (("ok" in data && typeof data.ok !== "boolean") || ("success" in data && typeof data.success !== "boolean")) throw invalid();
};
const isEnvelopeFailure = (data: any): boolean =>
  data?.ok === false || data?.success === false ||
  (typeof data?.error === "string" && data.error.trim() !== "") ||
  (data?.error !== null && typeof data?.error === "object");
const envelopeFailure = (data: any, httpStatus: number, action?: string): ApiError => {
  const payloadStatus = Number(data?.status ?? data?.statusCode);
  const status = Number.isInteger(payloadStatus) && payloadStatus >= 400 && payloadStatus <= 599 ? payloadStatus : httpStatus;
  const code = String(data?.code || data?.errorCode || data?.error?.code || "").trim() || "API_NOT_OK";
  const detail = String(
    (typeof data?.error === "string" && data.error) || data?.error?.message || data?.message || "Yêu cầu thất bại."
  ).trim();
  return new ApiError(detail, status, {
    ...(data && typeof data === "object" ? data : {}), action, code,
    retryable: typeof data?.retryable === "boolean" ? data.retryable : [408, 429, 500, 502, 503, 504].includes(status),
  });
};

const legacyRequestTransport = async (action: string, payload: Record<string, any> = {}, signal?: AbortSignal, boundToken?: string | null) => {
  if (!LEGACY_AUTH_API_URL) throw new ApiError("Thiếu VITE_LEGACY_AUTH_API_URL cho chế độ legacy_apps_script.", 500, { code: "BACKEND_NOT_CONFIGURED" });
  let response: Response;
  try {
    response = await fetch(LEGACY_AUTH_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...payload, token: boundToken ?? null }),
      signal
    });
  } catch (error: any) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("Lỗi kết nối mạng. Vui lòng kiểm tra đường truyền và thử lại.", 0, { code: "NETWORK_ERROR", retryable: true, action });
  }
  const text = await response.text().catch(() => "");
  let json: any = {};
  try {
    if (!text.trim()) throw new Error("empty");
    json = JSON.parse(text);
  } catch {
    throw new ApiError("Máy chủ trả về dữ liệu không phải JSON; chưa xác nhận kết quả.", response.status || 502, { code: "INVALID_RESPONSE", retryable: response.ok, action });
  }
  assertResponseShape(json, action);
  if (!response.ok || isEnvelopeFailure(json)) {
    const failure = envelopeFailure(json, response.status || 500, action);
    if (failure.code === "UNSUPPORTED_ACTION" || failure.message === "unknown_action" || foldVietnamese(failure.message).includes("hanh dong khong duoc ho tro")) {
      throw new ApiError(
        `[APPS_SCRIPT_OUTDATED] Máy chủ chưa có action ${action} (bản cũ hoặc chưa triển khai bản mới). ` +
        "Chưa ghi dữ liệu nào cho thao tác này; " +
        (isVerifiedTestPreview()
          ? "chủ sở hữu cần dán bản TEST mới vào project V6_PRO_SHEET_API_REBUILT_STAGING, triển khai New version giữ nguyên URL rồi thử lại."
          : "chủ sở hữu Apps Script cần dán bản auth v5 (PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs), triển khai Web App phiên bản mới giữ nguyên URL, đăng xuất/đăng nhập lại rồi thử lại."),
        501, { ...json, action, code: "APPS_SCRIPT_OUTDATED" }
      );
    }
    // Keep the [CODE] prefix callers already surface for Apps Script errors.
    throw new ApiError(
      failure.code === "API_NOT_OK" ? failure.message : `[${failure.code}] ${failure.message}`,
      failure.status, failure.details
    );
  }
  return json;
};

/**
 * WP-03 browser verification only. This deliberately has no Production
 * path: it runs only on the verified Deploy Preview (pinned TEST backend)
 * and keeps the current/learner tokens inside the browser session.
 */
export const legacyTestPreviewAction = async (
  action: string,
  payload: Record<string, any> = {},
  tokenOverride?: string | null,
): Promise<any> => {
  if (!isVerifiedTestPreview() || !LEGACY_AUTH_MODE) {
    throw new ApiError("Kiểm chứng WP-03 chỉ chạy trên Deploy Preview TEST đã xác minh.", 403, {
      code: "TEST_PREVIEW_REQUIRED", action,
    });
  }
  const token = tokenOverride === undefined ? getAuthToken() : tokenOverride;
  return legacyRequestTransport(action, payload, undefined, token);
};

const legacyApiRequest = async <T>(endpoint: string, options: RequestInit = {}, boundToken?: string | null): Promise<T | undefined> => {
  if (!LEGACY_AUTH_MODE || /^https?:\/\//i.test(endpoint)) return undefined;
  const method = (options.method || "GET").toUpperCase();
  const parsedEndpoint = new URL(endpoint, "http://cds.local");
  const pathname = parsedEndpoint.pathname;
  let body: any = {};
  if (typeof options.body === "string" && options.body) {
    try { body = JSON.parse(options.body); }
    catch { throw new ApiError("Dữ liệu gửi lên không phải JSON hợp lệ.", 400, { code: "INVALID_REQUEST_BODY" }); }
  } else if (options.body) {
    throw new ApiError("Định dạng dữ liệu gửi lên chưa được hỗ trợ.", 400, { code: "UNSUPPORTED_REQUEST_BODY" });
  }
  const legacyRequest = (action: string, payload: Record<string, any> = {}) => legacyRequestTransport(action, payload, options.signal || undefined, boundToken);
  const statusMatch = pathname.match(/^\/api\/users\/([^/]+)\/(approve|reject|suspend|reactivate)$/);
  const roleMatch = pathname.match(/^\/api\/users\/([^/]+)\/change-role$/);

  const villageMatch = pathname.match(/^\/api\/militia\/villages\/([^/]+)$/);
  const militiaUserMatch = pathname.match(/^\/api\/militia\/users\/([^/]+)$/);
  const confirmHandoverMatch = pathname.match(/^\/api\/users\/([^/]+)\/confirm-handover$/);
  if (method === "POST" && confirmHandoverMatch) {
    return await legacyRequest("admin_confirm_handover", { id: decodeURIComponent(confirmHandoverMatch[1]), identityVerified: body?.identityVerified === true }) as T;
  }
  const resetPasswordMatch = pathname.match(/^\/api\/users\/([^/]+)\/reset-password$/);
  const decodeId = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

  if (method === "GET" && pathname === "/api/militia/health") {
    return await legacyRequest("system.health") as T;
  }
  if (method === "GET" && pathname === "/api/militia/villages") {
    const payload = await legacyRequest("admin_list_villages");
    const rawRows = legacyPayloadList(payload);
    if (!rawRows.length) throw new ApiError("[APPS_SCRIPT_OUTDATED] Máy chủ chưa trả danh mục thôn/bản.", 501, { code: "APPS_SCRIPT_OUTDATED" });
    const rows = rawRows.map(row => normalizeLegacyVillage(row));
    const byCode = new Map(rows.map(row => [row.code, row]));
    return DEFAULT_VILLAGES.map(item => byCode.get(item.code) || item) as T;
  }
  if (method === "PATCH" && villageMatch) {
    const id = decodeId(villageMatch[1]);
    const payload = await legacyRequest("admin_rename_village", { id, villageId: id, code: id, name: body.name });
    return normalizeLegacyVillage(payload?.village || payload?.data?.village || payload?.data || payload, id) as T;
  }
  if (method === "GET" && pathname === "/api/militia/users") {
    const payload = await legacyRequest("admin_list_militia");
    return legacyPayloadList(payload).map(normalizeLegacyUser) as T;
  }
  if (method === "POST" && pathname === "/api/militia/users/bulk") {
    const payload = await legacyRequest("admin_bulk_create_militia", { users: body.users || [] });
    const createdRows = Array.isArray(payload?.created)
      ? payload.created
      : Array.isArray(payload?.users)
        ? payload.users
        : [];
    const created = createdRows.map(normalizeLegacyUser);
    return { ...payload, created, users: created } as T;
  }
  if (method === "PATCH" && militiaUserMatch) {
    const id = decodeId(militiaUserMatch[1]);
    const payload = requireLegacyUserPayload(await legacyRequest("admin_set_militia_profile", { id, userId: id, ...body, profile: body }), "admin_set_militia_profile");
    return normalizeLegacyUser(payload) as T;
  }
  if (method === "POST" && resetPasswordMatch) {
    const id = decodeId(resetPasswordMatch[1]);
    const payload = await legacyRequest("admin_reset_password", {
      id,
      userId: id,
      temporaryPassword: body.temporaryPassword,
      password: body.temporaryPassword,
      mustChangePassword: true
    });
    return { message: payload?.message || "Đã đặt lại mật khẩu tạm.", user: (payload?.user||payload?.data?.user) ? normalizeLegacyUser(payload) : undefined } as T;
  }
  if (method === "POST" && pathname === "/api/auth/change-password") {
    const payload = await legacyRequest("change_password", {
      currentPassword: body.currentPassword,
      oldPassword: body.currentPassword,
      newPassword: body.newPassword
    });
    return { message: payload?.message || "Đã đổi mật khẩu.", token: payload?.token || boundToken, user: (payload?.user||payload?.data?.user) ? normalizeLegacyUser(payload) : undefined } as T;
  }
  if (method === "GET" && pathname === "/api/militia/report") {
    return await legacyRequest("admin_militia_report") as T;
  }
  if (method === "POST" && pathname === "/api/militia/assignments") {
    return await legacyRequest("admin_assign_militia", {
      targetType: body.targetType,
      targetId: body.targetId || body.topicId || body.examId,
      topicId: body.topicId,
      examId: body.examId,
      scope: body.scope || body.assignmentScope,
      villageId: body.villageId || body.assignedVillageId,
      militiaCategory: body.militiaCategory || body.assignedMilitiaCategory,
      deadline: body.deadline,
      required: body.required,
      note: body.note,
      lessonId: body.lessonId,
      participantUserIds: body.participantUserIds,
      recipientUserIds: body.recipientUserIds,
      operationId: body.operationId,
      idempotencyKey: body.idempotencyKey
    }) as T;
  }


  if (method === "GET" && pathname === "/api/learning/my-assignments") { const r:any=await legacyRequest("my_assignments"); return (Array.isArray(r)?r:r?.items||r?.assignments||[]) as T; }
  if (method === "GET" && pathname === "/api/militia/assignments/report") { const q=parsedEndpoint.searchParams; return await legacyRequest("admin_assignment_report",{page:Number(q.get("page")||1),pageSize:Number(q.get("pageSize")||50),all:q.get("all")==="1",compact:q.get("compact")==="1"}) as T; }
  const decisionMatch = pathname.match(/^\/api\/militia\/assignments\/([^/]+)\/decision$/);
  if (method === "POST" && decisionMatch) return await legacyRequest("admin_assignment_decision", { id: decodeId(decisionMatch[1]), ...body }) as T;
  if (method === "POST" && pathname.startsWith("/api/learning/progress/")) {
    return await legacyRequest("assignment_progress", { topicId: body.topicId, progressPercent: pathname.endsWith("/complete") ? 100 : pathname.endsWith("/start") ? 10 : body.progressPercent }) as T;
  }
  if (method === "POST" && pathname === "/api/quiz/check-answer") return await legacyRequest("assessment_check_answer", body) as T;
  if (method === "POST" && pathname === "/api/quiz/questions") return (await legacyRequest("assessment_question_upsert",{question:body}))?.item as T;
  if (method === "GET" && pathname === "/api/quiz/questions") return await legacyRequest("assessment_questions_list",Object.fromEntries(parsedEndpoint.searchParams)) as T;
  const questionTransition=pathname.match(/^\/api\/quiz\/questions\/([^/]+)\/transition$/);
  if (method === "POST" && questionTransition) return (await legacyRequest("assessment_question_transition",{id:decodeId(questionTransition[1]),...body}))?.item as T;
  const questionPatch=pathname.match(/^\/api\/quiz\/questions\/([^/]+)$/);
  if (method === "PATCH" && questionPatch) return (await legacyRequest("assessment_question_upsert",{question:{id:decodeId(questionPatch[1]),...body}}))?.item as T;
  if (method === "GET" && pathname === "/api/exams") { const r:any=await legacyRequest("assessment_exams"); const items=Array.isArray(r)?r:r?.items; if(!Array.isArray(items)) throw new ApiError("[APPS_SCRIPT_OUTDATED] Máy chủ chưa trả danh sách kỳ kiểm tra.",501,{code:"APPS_SCRIPT_OUTDATED"}); return items as T; }
  if (method === "POST" && pathname === "/api/exams") return (await legacyRequest("assessment_exam_upsert",body))?.item as T;
  const examTransition=pathname.match(/^\/api\/exams\/([^/]+)\/(approve|publish|archive)$/);
  if (method === "POST" && examTransition) return (await legacyRequest("assessment_exam_"+examTransition[2],{id:decodeId(examTransition[1])}))?.item as T;
  const examDetail=pathname.match(/^\/api\/exams\/([^/]+)$/);
  if (method === "GET" && examDetail) return (await legacyRequest("assessment_exam_detail",{id:decodeId(examDetail[1])}))?.item as T;
  if ((method === "PATCH" || method === "PUT") && examDetail) return (await legacyRequest("assessment_exam_upsert",{...body,id:decodeId(examDetail[1])}))?.item as T;
  if (method === "POST" && pathname === "/api/exam-attempts/start") { const r:any=await legacyRequest("assessment_exam_start",body); return {...r.attempt,questions:r.questions,exam:r.exam,resumed:r.resumed} as T; }
  if (method === "POST" && pathname === "/api/exam-attempts/save-attempt") return (await legacyRequest("assessment_exam_save_draft",{attemptId:body.id||body.attemptId,answers:body.answers||{}}))?.attempt as T;
  const examResults=pathname.match(/^\/api\/exams\/([^/]+)\/results$/);
  if (method === "GET" && examResults) return await legacyRequest("assessment_results",{examId:decodeId(examResults[1]),page:Number(parsedEndpoint.searchParams.get("page")||1),pageSize:Number(parsedEndpoint.searchParams.get("pageSize")||50)}) as T;
  const examReview=pathname.match(/^\/api\/exam-attempts\/([^/]+)\/review$/);if(method==="GET"&&examReview)return await legacyRequest("assessment_review",{id:decodeId(examReview[1])}) as T;
  if(method==="GET"&&pathname==="/api/achievements/candidates")return await legacyRequest("achievement_candidates",{page:Number(parsedEndpoint.searchParams.get("page")||1),pageSize:Number(parsedEndpoint.searchParams.get("pageSize")||50)}) as T;
  if(method==="POST"&&pathname==="/api/achievements/proposals")return await legacyRequest("achievement_propose",body) as T;
  const achievementDecision=pathname.match(/^\/api\/achievements\/([^/]+)\/decision$/);if(method==="POST"&&achievementDecision)return await legacyRequest("achievement_decision",{id:decodeId(achievementDecision[1]),...body}) as T;
  if(method==="GET"&&pathname==="/api/achievements/mine")return await legacyRequest("achievement_mine") as T;
  if(method==="GET"&&pathname==="/api/achievements/published")return await legacyRequest("achievement_published",{page:Number(parsedEndpoint.searchParams.get("page")||1),pageSize:Number(parsedEndpoint.searchParams.get("pageSize")||50)}) as T;
  if(method==="GET"&&pathname==="/api/achievements/stats")return await legacyRequest("achievement_stats",Object.fromEntries(parsedEndpoint.searchParams)) as T;
  if(method==="GET"&&pathname==="/api/centralized-sessions/report")return await legacyRequest("centralized_report",Object.fromEntries(parsedEndpoint.searchParams)) as T;
  if(method==="GET"&&pathname==="/api/centralized-sessions")return await legacyRequest("centralized_sessions",{page:Number(parsedEndpoint.searchParams.get("page")||1),pageSize:Number(parsedEndpoint.searchParams.get("pageSize")||50),all:parsedEndpoint.searchParams.get("all")==="1",compact:parsedEndpoint.searchParams.get("compact")==="1"}) as T;
  if(method==="POST"&&pathname==="/api/centralized-sessions")return await legacyRequest("centralized_create",body) as T;
  const sessionAction=pathname.match(/^\/api\/centralized-sessions\/([^/]+)\/(transition|register|attendance|makeup)$/);if(method==="POST"&&sessionAction)return await legacyRequest("centralized_"+sessionAction[2],{id:decodeId(sessionAction[1]),...body}) as T;
  if(method==="POST"&&pathname==="/api/militia/remedial-assignments")return await legacyRequest("remedial_assign",body) as T;
  const remedialComparison=pathname.match(/^\/api\/remediation\/([^/]+)\/comparison$/);if(method==="GET"&&remedialComparison)return await legacyRequest("remediation_comparison",{assignmentId:decodeId(remedialComparison[1])}) as T;
  if (method === "POST" && pathname === "/api/exam-attempts/submit") { const r:any=await legacyRequest("assessment_submit",body); return {attempt:r.attempt,passed:r.passed,score:r.score,classification:r.classification,assessmentType:r.assessmentType,idempotent:r.idempotent===true} as T; }
  if (method === "GET" && pathname === "/api/exam-attempts/history") { const r:any=await legacyRequest("assessment_results",{assessmentType:parsedEndpoint.searchParams.get("assessmentType")||"official",page:Number(parsedEndpoint.searchParams.get("page")||1),pageSize:Number(parsedEndpoint.searchParams.get("pageSize")||100)}); return r as T; }
  if (method === "GET" && pathname === "/api/education-quality/records") {
    const q=parsedEndpoint.searchParams; return await legacyRequest("quality_records_list",{...(q.get("includeCounts")==="0"?{includeCounts:false}:{}),...(q.get("compact")==="1"?{compact:true}:{}),...(q.get("types")?{types:q.get("types")!.split(",").filter(Boolean)}:{})}) as T;
  }
  if (method === "POST" && pathname === "/api/lesson-files/upload") return await legacyRequest("lesson_file_upload", body) as T;
  if (method === "POST" && pathname === "/api/lesson-files/download") return await legacyRequest("lesson_file_download", body) as T;
  if (method === "POST" && pathname === "/api/education-quality/records") {
    return await legacyRequest("quality_record_upsert", { record: body.record || body, expectedVersion: body.expectedVersion }) as T;
  }
  if (method === "POST" && pathname === "/api/education-quality/migrate") {
    return await legacyRequest("quality_records_migrate", { batchId: body.batchId, records: body.records || [], confirmed: body.confirmed === true }) as T;
  }
  if(method==="POST"&&pathname==="/api/interactive/answer")return await legacyRequest("interactive_answer",body) as T;
  if(method==="POST"&&pathname==="/api/spaced-review/answer")return await legacyRequest("spaced_review_answer",body) as T;
  const agg=pathname.match(/^\/api\/interactive\/([^/]+)\/aggregate$/);if(method==="GET"&&agg)return await legacyRequest("interactive_aggregate",{promptId:decodeId(agg[1])}) as T;
  if (method === "POST" && pathname === "/api/education-quality/rollback") {
    return await legacyRequest("quality_records_rollback", { batchId: body.batchId }) as T;
  }
  if (method === "GET" && pathname === "/api/users") {
    const payload = await legacyRequest("admin_list_users");
    return legacyPayloadList(payload).map(normalizeLegacyUser) as T;
  }
  if (method === "GET" && pathname === "/api/audit-logs") {
    const q=parsedEndpoint.searchParams; const payload = await legacyRequest("admin_list_audit",{...(q.get("from")?{from:q.get("from")}:{}),...(q.get("to")?{to:q.get("to")}:{}),...(q.get("limit")?{limit:Number(q.get("limit"))}:{})});
    return legacyPayloadList(payload) as T;
  }
  if (method === "POST" && statusMatch) {
    const statusByAction: Record<string, string> = {
      approve: "active",
      reject: "rejected",
      suspend: "suspended",
      reactivate: "active"
    };
    const payload = requireLegacyUserPayload(await legacyRequest("admin_set_status", { id: decodeId(statusMatch[1]), userId: decodeId(statusMatch[1]), status: statusByAction[statusMatch[2]] }), "admin_set_status");
    return normalizeLegacyUser(payload?.user || payload?.data || payload) as T;
  }
  const unitMatch = pathname.match(/^\/api\/users\/([^/]+)\/change-unit$/);
  if (method === "POST" && unitMatch) {
    const unit = canonicalUnitName(body.unit || body.unitId);
    if (!isCanonicalUnitName(unit)) throw new ApiError("Vui lòng chọn đơn vị trong danh sách chuẩn.", 400);
    const payload = requireLegacyUserPayload(await legacyRequest("admin_set_unit", { id: decodeId(unitMatch[1]), userId: decodeId(unitMatch[1]), unit }), "admin_set_unit");
    return normalizeLegacyUser(payload?.user || payload?.data || payload) as T;
  }
  if (method === "POST" && roleMatch) {
    const payload = requireLegacyUserPayload(await legacyRequest("admin_set_role", { id: decodeId(roleMatch[1]), userId: decodeId(roleMatch[1]), role: toAppsScriptRole(body.role) }), "admin_set_role");
    return normalizeLegacyUser(payload?.user || payload?.data || payload) as T;
  }
  if (pathname === "/api/auth/logout") {
    return {} as T;
  }
  const patchUserMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (method === "PATCH" && patchUserMatch && (body.unitId !== undefined || body.unit !== undefined)) {
    const unit = canonicalUnitName(body.unit || body.unitId);
    if (!isCanonicalUnitName(unit)) throw new ApiError("Vui lòng chọn đơn vị trong danh sách chuẩn.", 400);
    const payload = requireLegacyUserPayload(await legacyRequest("admin_set_unit", { id: decodeId(patchUserMatch[1]), userId: decodeId(patchUserMatch[1]), unit }), "admin_set_unit");
    return normalizeLegacyUser(payload?.user || payload?.data || payload) as T;
  }
  if (
    (method === "POST" && pathname === "/api/users") ||
    (method === "PATCH" && /^\/api\/users\/[^/]+$/.test(pathname))
  ) {
    throw new ApiError(
      "Chức năng này chưa được nối với hệ thống tài khoản Apps Script. Hãy đăng ký tài khoản thật, chờ phê duyệt; quản trị viên hiện hữu gán vai trò trong mục Quản lý tài khoản.",
      501
    );
  }
  return undefined;
};

const trustedEndpointUrl = (endpoint: string): string => {
  if (/^https?:\/\//i.test(endpoint)) {
    let target: URL;
    try { target = new URL(endpoint); } catch { throw new ApiError("Địa chỉ máy chủ không hợp lệ.", 400, { code: "UNTRUSTED_ENDPOINT" }); }
    const trustedOrigins = new Set<string>();
    if (typeof location !== "undefined" && location.origin) trustedOrigins.add(location.origin);
    if (API_BASE_URL) { try { trustedOrigins.add(new URL(API_BASE_URL).origin); } catch { /* validated below for relative calls */ } }
    // The bearer token must never follow an arbitrary absolute URL.
    if (!trustedOrigins.has(target.origin)) throw new ApiError("Địa chỉ máy chủ không thuộc nguồn dữ liệu đã cấu hình.", 400, { code: "UNTRUSTED_ENDPOINT" });
    return endpoint;
  }
  if (!endpoint.startsWith("/") || endpoint.startsWith("//")) {
    throw new ApiError("Địa chỉ máy chủ không thuộc nguồn dữ liệu đã cấu hình.", 400, { code: "UNTRUSTED_ENDPOINT" });
  }
  return `${API_BASE_URL}${endpoint}`;
};

const retryAfterMs = (response: Response): number | undefined => {
  const raw = response.headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 2_000) : undefined;
};

async function request<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  // Bind this request (and every retry) to the session it started under.
  const boundToken = getAuthToken();
  const boundGeneration = authSessionGeneration;
  const sessionChanged = () => boundGeneration !== authSessionGeneration || getAuthToken() !== boundToken;
  const assertSessionCurrent = () => {
    if (sessionChanged()) throw new ApiError(
      "Phiên đăng nhập đã thay đổi; kết quả yêu cầu của phiên trước đã bị loại bỏ, chưa xác nhận kết quả.",
      401, { code: "SESSION_CHANGED", retryable: false }
    );
  };
  const policy = method === "GET" ? cachePolicy(endpoint) : null;
  const cacheKey = policy ? `${boundGeneration}:${tokenFingerprint(boundToken)}:${endpoint}` : "";
  const { timeoutMs: requestedTimeout, retries: requestedRetries, signal: callerSignal, cache: cacheMode, ...fetchOptions } = options;
  const timeoutMs = requestedTimeout === undefined ? (method === "GET" || method === "HEAD" ? 30_000 : 60_000) : Math.max(0, requestedTimeout);
  const maxRetries = method === "GET" || method === "HEAD" ? Math.min(2, Math.max(0, requestedRetries ?? 1)) : 0;

  const executeOnce = async (): Promise<T> => {
    const url = trustedEndpointUrl(endpoint);
    const controller = new AbortController();
    let timedOut = false;
    let clearedOwnSession = false;
    const onCallerAbort = () => controller.abort();
    if (callerSignal?.aborted) controller.abort();
    else callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : undefined;
    try {
      assertSessionCurrent();
      if (controller.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      const legacyResult = await legacyApiRequest<T>(endpoint, { ...fetchOptions, method, signal: controller.signal }, boundToken);
      if (legacyResult !== undefined) { assertSessionCurrent(); return legacyResult; }
      assertSessionCurrent();
      if (controller.signal.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      const headers = new Headers(fetchOptions.headers || {});
      if (boundToken) headers.set("Authorization", `Bearer ${boundToken}`);
      else headers.delete("Authorization");
      if (fetchOptions.body && !(fetchOptions.body instanceof FormData) && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      const response = await fetch(url, { ...fetchOptions, method, headers, signal: controller.signal });
      const text = await response.text().catch(() => "");
      // Discard whatever arrived if the account/session changed meanwhile;
      // in particular a stale 401 must not clear the new session below.
      assertSessionCurrent();
      let data: any = undefined;
      if (text.trim()) {
        try { data = JSON.parse(text); }
        catch {
          if (response.ok) throw new ApiError("Máy chủ trả về dữ liệu không phải JSON; chưa xác nhận kết quả.", 502, { code: "INVALID_RESPONSE", retryable: true });
        }
      }
      if (!response.ok) {
        if (response.status === 401) {
          // Session was verified current above, so this clears only the
          // bound session, never a successor account's token.
          clearedOwnSession = true;
          clearAuthToken();
          try { localStorage.removeItem("current_user"); } catch { /* storage unavailable */ }
        }
        const message = typeof data?.error === "string" ? data.error : typeof data?.message === "string" ? data.message : undefined;
        throw new ApiError(getErrorMessage(response.status, message), response.status, {
          ...(data && typeof data === "object" ? data : {}),
          code: String(data?.code || data?.errorCode || `HTTP_${response.status}`),
          retryAfterMs: retryAfterMs(response)
        });
      }
      if (data === undefined) {
        if (method === "GET") throw new ApiError("Máy chủ không trả dữ liệu; chưa xác nhận kết quả.", 502, { code: "INVALID_RESPONSE", retryable: true });
        return {} as T;
      }
      // HTTP 200 is not success by itself: enforce the envelope contract.
      assertResponseShape(data);
      if (isEnvelopeFailure(data)) throw envelopeFailure(data, response.status);
      return data as T;
    } catch (error: any) {
      // Any outcome of the previous session is discarded, not retried or
      // surfaced as the new account's result. (This request's own 401
      // clearing above is not a switch; keep its 401.)
      if (!clearedOwnSession) assertSessionCurrent();
      if (error instanceof ApiError) throw error;
      if (timedOut) {
        throw new ApiError(
          method === "GET" || method === "HEAD"
            ? "Máy chủ phản hồi quá lâu. Vui lòng thử lại."
            : "Máy chủ phản hồi quá lâu; chưa xác nhận thao tác đã được ghi. Vui lòng kiểm tra lại trước khi thử lại.",
          408, { code: "TIMEOUT", retryable: method === "GET" || method === "HEAD" }
        );
      }
      if (callerSignal?.aborted || error?.name === "AbortError") {
        throw new ApiError("Yêu cầu đã bị hủy.", 0, { code: "ABORTED", retryable: false });
      }
      throw new ApiError("Lỗi kết nối mạng. Vui lòng kiểm tra đường truyền và thử lại.", 0, { code: "NETWORK_ERROR", retryable: true });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }
  };

  const execute = async (): Promise<T> => {
    let attempt = 0;
    for (;;) {
      try { return await executeOnce(); }
      catch (error: any) {
        const retryable = error instanceof ApiError && error.retryable && error.code !== "ABORTED";
        if (!retryable || attempt >= maxRetries) throw error;
        // A retry belongs to the bound session only: if the account
        // changed, discard instead of re-sending under either token.
        assertSessionCurrent();
        attempt++;
        const delay = Math.min(2_000, Math.max(0, Number(error.details?.retryAfterMs ?? 200 * attempt) || 0));
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        assertSessionCurrent();
        if (callerSignal?.aborted) throw new ApiError("Yêu cầu đã bị hủy.", 0, { code: "ABORTED", retryable: false });
      }
    }
  };

  if (!policy) {
    try { return await execute(); }
    finally {
      // Even a failed/timed-out write may have landed server-side; never let
      // a pre-write cached read survive it.
      if (method !== "GET" && method !== "HEAD") clearApiCache();
    }
  }
  for (let round = 0; round < 3; round++) {
    const cached = apiCache.get(cacheKey);
    const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
    const revalidate = () => {
      const pending = apiInFlight.get(cacheKey) as Promise<T> | undefined;
      if (pending) return pending;
      const generation = apiCacheGeneration;
      const next = execute().then(value => {
        if (generation === apiCacheGeneration) apiCache.set(cacheKey, { at: Date.now(), value: cloneCached(value) });
        return value;
      }).finally(() => { if (apiInFlight.get(cacheKey) === next) apiInFlight.delete(cacheKey); });
      apiInFlight.set(cacheKey, next);
      return next;
    };
    if (cacheMode !== "reload" && cached && age <= policy.freshMs) return cloneCached(cached.value) as T;
    if (cacheMode !== "reload" && cached && age <= policy.staleMs) {
      void revalidate().catch(() => undefined);
      return cloneCached(cached.value) as T;
    }
    const generation = apiCacheGeneration;
    const value = await revalidate();
    // A mutation/token switch landed while this read was in flight: the
    // value may predate it, so read again instead of returning stale data.
    if (generation === apiCacheGeneration) return cloneCached(value);
  }
  return cloneCached(await execute());
}

export const apiClient = {
  getAuthToken,
  setAuthToken,
  clearAuthToken,
  bindSession,
  isSessionCurrent,
  isBoundTokenCurrent,
  request,

  get<T>(endpoint: string, headers?: any, options: ApiRequestOptions = {}): Promise<T> {
    return request<T>(endpoint, { ...options, method: "GET", headers });
  },

  post<T>(endpoint: string, data?: any, headers?: any, options: ApiRequestOptions = {}): Promise<T> {
    return request<T>(endpoint, { ...options, method: "POST", body: data !== undefined ? JSON.stringify(data) : undefined, headers });
  },

  patch<T>(endpoint: string, data?: any, headers?: any, options: ApiRequestOptions = {}): Promise<T> {
    return request<T>(endpoint, { ...options, method: "PATCH", body: data !== undefined ? JSON.stringify(data) : undefined, headers });
  },

  delete<T>(endpoint: string, headers?: any, options: ApiRequestOptions = {}): Promise<T> {
    return request<T>(endpoint, { ...options, method: "DELETE", headers });
  }
};
