import { AccountStatus, User, UserRole } from "../types";
import { previewEnvValue } from "../config/previewBackend";
import { apiClient, ApiError } from "./apiClient";
import { isTransientLoadError } from "../utils/loadState";
import { canonicalUnitName, isCanonicalUnitName } from "../utils/unitCatalog";
import { foldVietnamese, FORCE_STATUSES, MILITIA_CATEGORIES, normalizeForceStatus, normalizeMilitiaCategory, resolveVillage } from "../utils/militiaCatalog";
import { normalizeUserRole, roleFromPayload } from "../utils/roleCatalog";

type LoginResponse = { message: string; token: string; user: User };
type LegacyAuthAction =
  | "register"
  | "login"
  | "me"
  | "log"
  | "admin_set_role"
  | "admin_set_status"
  | "admin_list_users"
  | "admin_list_audit"
  | "change_password";

type RegisterInput = {
  fullName?: string;
  email?: string;
  phone?: string;
  password?: string;
  unitId?: string;
  name?: string;
  username?: string;
  unit?: string;
};

const viteEnv = new Proxy(((import.meta as any).env || {}) as Record<string, string | undefined>, { get: (_t, k) => previewEnvValue(String(k)) });
const LEGACY_AUTH_MODE = viteEnv.VITE_AUTH_MODE === "legacy_apps_script";
const LEGACY_AUTH_API_URL = (viteEnv.VITE_LEGACY_AUTH_API_URL || "").trim();

const persistLogin = (res: LoginResponse): { message: string; user: User } => {
  res = { ...res, user: { ...res.user, role: normalizeUserRole(res.user?.role) } };
  apiClient.setAuthToken(res.token);
  localStorage.setItem("current_user", JSON.stringify(res.user));
  return { message: res.message, user: res.user };
};

const persistLegacyLogin = (res: LoginResponse): { message: string; user: User } => {
  ["ctct_token","ctct_user","ptkv3_token","ptkv3_user"].forEach(k=>localStorage.removeItem(k));
  try {
    sessionStorage.setItem(
      "ptkv3:auth",
      JSON.stringify({
        userId: res.user.id || "",
        username: res.user.username || res.user.email || res.user.phone || res.user.id || "",
        fullName: res.user.fullName || "",
        unit: res.user.unitId || "",
      })
    );
  } catch {
    // sessionStorage may be blocked; a valid login should still continue.
  }
  return persistLogin(res);
};


const mapLegacyStatus = (status: unknown): AccountStatus => {
  const normalized = String(status || "").trim().toLowerCase();
  if (["suspended", "locked", "khóa", "khoa"].includes(normalized)) return AccountStatus.SUSPENDED;
  if (["rejected", "denied", "từ chối", "tu choi"].includes(normalized)) return AccountStatus.REJECTED;
  if (["active", "approved", "đã duyệt", "da duyet", "hoạt động", "hoat dong", "kích hoạt", "kich hoat"].includes(normalized)) {
    return AccountStatus.ACTIVE;
  }
  // Trạng thái thiếu/không rõ mặc định chờ phê duyệt, không tự coi là đã kích hoạt.
  return AccountStatus.PENDING;
};

const pickLegacyUser = (payload: any): any => {
  return payload?.user || payload?.data?.user || payload?.data || payload?.profile || payload;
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

const legacyHistory = (value: unknown): User["forceHistory"] => {
  if (Array.isArray(value)) return value as User["forceHistory"];
  if (typeof value === "string" && value.trim()) {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : undefined; } catch { return undefined; }
  }
  return undefined;
};

const normalizeLegacyUser = (payload: any): User => {
  const raw = pickLegacyUser(payload);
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
    phone: String(raw?.phone || raw?.["Số điện thoại"] || raw?.soDienThoai || raw?.sdt || ""),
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
    createdAt: String(raw?.createdAt || raw?.["Ngày tạo"] || raw?.ngayTao || now),
    updatedAt: String(raw?.updatedAt || raw?.["Cập nhật"] || raw?.capNhat || now),
    lastLoginAt: String(raw?.lastLoginAt || ""),
  };
};

const legacyRequest = async (action: LegacyAuthAction, payload: Record<string, any> = {}) => {
  if (!LEGACY_AUTH_API_URL) {
    throw new Error("Chưa cấu hình kết nối đăng nhập.");
  }

  const url = new URL(LEGACY_AUTH_API_URL);
  url.searchParams.set("action", action);

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
    });
  } catch {
    // PERF-02: a network drop is transient (bounded retry upstream), not
    // an auth verdict; carry status/code so callers can tell them apart.
    throw new ApiError("Lỗi kết nối mạng. Vui lòng kiểm tra đường truyền và thử lại.", 0,
      { code: "NETWORK_ERROR", retryable: true, action });
  }
  const text = await response.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError("Không thể kết nối hệ thống đăng nhập.", response.status || 502,
      { code: "INVALID_RESPONSE", retryable: response.ok || response.status >= 500, action });
  }
  if (!response.ok || json?.ok === false || json?.success === false || json?.error) {
    const detail = String(json.error || json.message || "Yêu cầu chưa được xử lý. Vui lòng thử lại.");
    const code = String(json.code || json.errorCode || "");
    if (code === "UNSUPPORTED_ACTION" || detail === "unknown_action" || foldVietnamese(detail).includes("hanh dong khong duoc ho tro")) {
      throw new ApiError(`[APPS_SCRIPT_OUTDATED] Máy chủ đăng nhập chưa có action ${action} (bản cũ/v4). Chưa ghi dữ liệu nào; chủ sở hữu Apps Script cần dán bản auth v5, triển khai Web App phiên bản mới giữ nguyên URL rồi đăng nhập lại.`,
        501, { code: "APPS_SCRIPT_OUTDATED", retryable: false, action });
    }
    const payloadStatus = Number(json.status ?? json.statusCode);
    const status = Number.isInteger(payloadStatus) && payloadStatus >= 400 && payloadStatus <= 599
      ? payloadStatus
      : response.ok ? 400 : response.status;
    throw new ApiError(code ? `[${code}] ${detail}` : detail, status,
      { code: code || `HTTP_${status}`, retryable: json.retryable, action });
  }
  return json;
};

const tokenFromLegacy = (payload: any): string => {
  return String(payload?.token || payload?.sessionToken || payload?.session || payload?.data?.token || "");
};

export const authService = {
  async register(data: RegisterInput): Promise<{ message: string; user: User }> {
    if (!data.password) throw new Error("Vui lòng nhập mật khẩu để đăng ký tài khoản.");
    if (LEGACY_AUTH_MODE) {
      const name = data.name || data.fullName || "";
      const username = data.username || data.email || data.phone || "";
      const unit = canonicalUnitName(data.unit || data.unitId || "");
      if (!isCanonicalUnitName(unit)) throw new Error("Vui lòng chọn đơn vị trong danh sách.");
      const payload = await legacyRequest("register", {
        name,
        username,
        unit,
        password: data.password,
      });
      return { message: "Đăng ký đã được ghi nhận. Tài khoản chờ quản trị phê duyệt trước khi đăng nhập.", user: normalizeLegacyUser(payload) };
    }
    const unit = canonicalUnitName(data.unit || data.unitId || "");
    if (!isCanonicalUnitName(unit)) throw new Error("Vui lòng chọn đơn vị trong danh sách.");
    return apiClient.post<{ message: string; user: User }>("/api/auth/register", { ...data, unit, unitId: unit });
  },

  async login(emailOrPhone: string, password?: string): Promise<{ message: string; user: User }> {
    if (!password) throw new Error("Vui lòng nhập mật khẩu.");
    if (LEGACY_AUTH_MODE) {
      const payload = await legacyRequest("login", { username: emailOrPhone, account: emailOrPhone, password });
      const token = tokenFromLegacy(payload);
      if (!token) throw new Error("Không thể đăng nhập. Vui lòng kiểm tra thông tin và thử lại.");
      const user = normalizeLegacyUser(payload);
      if (user.accountStatus === AccountStatus.PENDING) {
        throw new Error("Tài khoản đang chờ phê duyệt. Vui lòng liên hệ quản trị để được kích hoạt.");
      }
      if (user.accountStatus !== AccountStatus.ACTIVE) {
        throw new Error("Tài khoản chưa được kích hoạt. Vui lòng liên hệ quản trị.");
      }
      return persistLegacyLogin({ message: payload.message || "Đăng nhập thành công.", token, user });
    }

    const res = await apiClient.post<LoginResponse>("/api/auth/login", { emailOrPhone, password });
    apiClient.setAuthToken(res.token);
    try {
      const user = await apiClient.get<User>("/api/auth/me");
      return persistLogin({ ...res, user });
    } catch (error) {
      apiClient.clearAuthToken();
      localStorage.removeItem("current_user");
      throw error;
    }
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<{ message: string; user: User }> {
    if (LEGACY_AUTH_MODE) {
      const token = apiClient.getAuthToken();
      if (!token) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      const payload = await legacyRequest("change_password", {
        token,
        currentPassword,
        oldPassword: currentPassword,
        newPassword
      });
      const user = { ...normalizeLegacyUser(payload), mustChangePassword: false, passwordChangedAt: new Date().toISOString() };
      // Apps Script có thể cấp token mới sau khi đổi mật khẩu; nếu không, giữ token hiện tại.
      return persistLegacyLogin({ message: payload.message || "Đã đổi mật khẩu.", token: tokenFromLegacy(payload) || token, user });
    }
    const res = await apiClient.post<LoginResponse>("/api/auth/change-password", {
      currentPassword,
      newPassword,
    });
    return persistLogin(res);
  },

  async me(): Promise<User | null> {
    // API-08: bind the session this check belongs to. A late result (or
    // failure) after a switch must neither overwrite current_user nor log
    // out the successor session.
    const binding = apiClient.bindSession();
    try {
      if (!apiClient.getAuthToken()) return null;
      if (LEGACY_AUTH_MODE) {
        const payload = await legacyRequest("me", { token: binding.token });
        if (!apiClient.isSessionCurrent(binding)) return null;
        const user = normalizeLegacyUser(payload);
        localStorage.setItem("current_user", JSON.stringify(user));
        return user;
      }
      const user = await apiClient.get<User>("/api/auth/me");
      if (!apiClient.isSessionCurrent(binding)) return null;
      localStorage.setItem("current_user", JSON.stringify(user));
      return user;
    } catch (error) {
      if (!apiClient.isSessionCurrent(binding)) return null;
      // PERF-02: a transient failure (network/timeout/429/5xx) says
      // nothing about the session's validity. Keep the token and the
      // cached user (previous data) and surface a load error so the
      // caller can bounded-retry, instead of logging the user out.
      // Only an auth verdict (401/403/expired/inactive) ends the session.
      if (isTransientLoadError(error)) throw error;
      await this.logout();
      return null;
    }
  },

  async logout(): Promise<void> {
    const binding = apiClient.bindSession();
    try {
      if (!LEGACY_AUTH_MODE && apiClient.getAuthToken()) {
        await apiClient.post("/api/auth/logout");
      }
    } finally {
      // A successor login during the logout round-trip owns the stored
      // session now; clearing here would log B out.
      if (!apiClient.isSessionCurrent(binding)) return;
      apiClient.clearAuthToken();
      localStorage.removeItem("current_user");
      localStorage.removeItem("ctct_token");
      localStorage.removeItem("ctct_user");
      localStorage.removeItem("ptkv3_token");
      localStorage.removeItem("ptkv3_user");
      sessionStorage.removeItem("ptkv3:auth");
    }
  },

  getCurrentUser(): User | null {
    const raw = localStorage.getItem("current_user");
    if (!raw) return null;
    try {
      const user = JSON.parse(raw) as User;
      return { ...user, role: normalizeUserRole(user?.role) };
    } catch {
      return null;
    }
  },
};

export const isLegacyAppsScriptAuthMode = () => LEGACY_AUTH_MODE;

export default authService;
