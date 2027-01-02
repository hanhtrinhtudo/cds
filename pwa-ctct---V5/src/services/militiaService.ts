import { AccountStatus, User, UserRole } from "../types";
import {
  DEFAULT_VILLAGES,
  FORCE_STATUSES,
  MILITIA_CATEGORIES,
  MilitiaImportRow,
  MilitiaImportSheet,
  VillageCatalogItem,
  analyzeMilitiaImportSheets,
  foldVietnamese,
  normalizeForceStatus,
  normalizeMilitiaCategory,
  parseDelimitedRows,
  resolveVillage
} from "../utils/militiaCatalog";
import { canonicalUnitName } from "../utils/unitCatalog";
import {
  MILITIA_SHARED_TEMPORARY_PASSWORD,
  MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE,
  isAllowedMilitiaTemporaryPassword,
  isMilitiaSharedTemporaryPassword
} from "../utils/passwordPolicy";

export {
  MILITIA_SHARED_TEMPORARY_PASSWORD,
  MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE,
  isMilitiaSharedTemporaryPassword
};
import { ApiError, apiClient } from "./apiClient";
import { normalizeUserRole, roleFromPayload } from "../utils/roleCatalog";

export interface MilitiaProfilePatch {
  villageId?: string;
  village?: string;
  militiaCategory?: string;
  forceStatus?: string;
  position?: string;
  joinedForceAt?: string;
  note?: string;
}

export interface MilitiaBulkUserInput {
  rowNumber?: number;
  fullName: string;
  username: string;
  phone?: string;
  birthYear?: number;
  villageId?: string;
  village?: string;
  militiaCategory: string;
  role?: string;
  forceStatus?: string;
  position?: string;
  joinedForceAt?: string;
  note?: string;
  temporaryPassword: string;
}

export interface MilitiaBulkRowResult {
  username?: string;
  rowNumber?: number;
  error: string;
  code?: string;
}

export interface MilitiaBulkResult {
  created: User[];
  createdUsernames: string[];
  skipped: MilitiaBulkRowResult[];
  failed: MilitiaBulkRowResult[];
  createdCount: number;
  updatedCount: number;
  updatedUsernames: string[];
  skippedCount: number;
  failedCount: number;
  serverBuild?: string;
  serverMessage?: string;
  raw: any;
}

export interface MilitiaServerHealth {
  /** Sẵn sàng nhập hàng loạt (đủ 6 nhóm + 12 thôn + action bulk). */
  ready: boolean;
  build?: string;
  categories: number;
  villages: number;
  actions: string[];
  supportsBulkCreate: boolean;
  /** Action lực lượng/báo cáo máy chủ chưa công bố (bản cũ/v4). */
  missingActions: string[];
  warnings: string[];
  raw: any;
}

/** Action tối thiểu để màn lực lượng/nhập/báo cáo hoạt động đầy đủ. */
export const MILITIA_REQUIRED_ACTIONS = [
  "admin_list_villages",
  "admin_list_militia",
  "admin_bulk_create_militia",
  "admin_set_militia_profile",
  "admin_reset_password",
  "admin_militia_report",
  "admin_assign_militia",
  "admin_assignment_report",
  "admin_assignment_decision",
  "my_assignments"
] as const;

export interface MilitiaReport {
  total?: number;
  byStatus?: Record<string, number>;
  byCategory?: Record<string, number>;
  matrix?: Array<{ villageId?: string; villageCode?: string; villageName?: string; total?: number; byCategory?: Record<string, number> }>;
  learning?: any;
  raw: any;
}

export interface MilitiaAssignmentInput {
  targetType: "topic" | "exam";
  topicId?: string;
  examId?: string;
  scope: "all" | "village" | "category" | "village_category";
  villageId?: string;
  militiaCategory?: string;
  deadline?: string;
  required?: boolean;
  note?: string;
  lessonId?: string;
  participantUserIds?: string[];
  recipientUserIds?: string[];
}

export interface MilitiaAssignmentResult {
  recipientCount?: number;
  message?: string;
  raw: any;
}

export const militiaCategoryCode = (value: unknown) => {
  const raw = String(value || "").trim();
  return MILITIA_CATEGORIES.find(item => item.code === raw)?.code || normalizeMilitiaCategory(raw);
};

export const forceStatusCode = (value: unknown) => {
  const raw = String(value || "").trim();
  return FORCE_STATUSES.find(item => item.code === raw)?.code || normalizeForceStatus(raw);
};

export const militiaCategoryDisplayLabel = (value: unknown): string =>
  MILITIA_CATEGORIES.find(item => item.code === militiaCategoryCode(value))?.label || "Chưa xác định đối tượng";

export const forceStatusDisplayLabel = (value: unknown): string =>
  FORCE_STATUSES.find(item => item.code === forceStatusCode(value))?.label || "Đang phục vụ";

const asArray = (payload: any, keys: string[] = []): any[] => {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of keys) {
    if (Array.isArray(payload[key])) return payload[key];
    if (Array.isArray(payload.data?.[key])) return payload.data[key];
  }
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.items)) return payload.items;
  return [];
};

const truthy = (value: unknown): boolean =>
  value === true || value === 1 || ["true", "1", "yes", "co", "có", "x"].includes(foldVietnamese(value));

const parseScopes = (value: unknown): string[] | undefined => {
  if (Array.isArray(value)) return value.map(String).map(item => item.trim()).filter(Boolean);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parseScopes(parsed);
    } catch { /* chuỗi phân tách bằng dấu phẩy/chấm phẩy */ }
    return value.split(/[,;|]/).map(item => item.trim()).filter(Boolean);
  }
  return undefined;
};

const parseHistory = (value: unknown): User["forceHistory"] => {
  if (Array.isArray(value)) return value as User["forceHistory"];
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
};


const mapAccountStatus = (status: unknown): AccountStatus => {
  const normalized = foldVietnamese(status);
  if (["suspended", "locked", "khoa", "tam khoa"].includes(normalized)) return AccountStatus.SUSPENDED;
  if (["rejected", "denied", "tu choi"].includes(normalized)) return AccountStatus.REJECTED;
  if (["pending", "cho duyet", "cho phe duyet"].includes(normalized)) return AccountStatus.PENDING;
  return AccountStatus.ACTIVE;
};

/** Chuẩn hóa một bản ghi người dùng từ Express hoặc Apps Script; không giữ mật khẩu/hash ở client. */
export const normalizeMilitiaUser = (payload: any, villages: VillageCatalogItem[] = DEFAULT_VILLAGES): User => {
  const raw = payload?.user || payload?.data?.user || payload?.data || payload || {};
  const now = new Date().toISOString();
  const username = String(raw.username || raw["Tài khoản"] || raw.taiKhoan || raw.account || "").trim() || undefined;
  const login = username || raw.email || raw.phone || "";
  const villageRaw = raw.villageId || raw.villageCode || raw.village || raw["Thôn/bản"] || raw["Thôn"] || raw.thonBan || raw.thon || "";
  const resolvedVillage = resolveVillage(villageRaw, villages).village;
  const category = militiaCategoryCode(raw.militiaCategory || raw.category || raw["Đối tượng"] || raw.doiTuong || "");
  const hasMilitiaProfile = Boolean(villageRaw || category);
  const unitCandidate = raw.organizationName || raw.unitId || raw.unit || raw["Đơn vị"] || raw.donVi || (hasMilitiaProfile ? "Ban CHQS xã Yên Thế" : "");
  const unit = canonicalUnitName(unitCandidate);
  const birthYear = Number(raw.birthYear || raw["Năm sinh"] || raw.namSinh || 0) || undefined;
  return {
    id: String(raw.id || raw.ID || raw.userId || login || ""),
    fullName: String(raw.fullName || raw.name || raw["Họ và tên"] || raw.hoTen || login || "Chưa có họ tên"),
    email: String(raw.email || (String(login).includes("@") ? login : "")),
    phone: String(raw.phone || raw["Số điện thoại"] || raw.soDienThoai || raw.sdt || ""),
    avatar: String(raw.avatar || ""),
    unitId: unit,
    organizationId: raw.organizationId || raw.orgId || undefined,
    organizationName: raw.organizationName || (unit !== "Chưa xác định đơn vị" ? unit : undefined),
    organizationPath: raw.organizationPath || undefined,
    scopeLevel: raw.scopeLevel || undefined,
    username,
    birthYear,
    villageId: resolvedVillage?.id || (String(villageRaw || "").trim() || undefined),
    village: resolvedVillage?.name || String(raw.village || raw["Thôn/bản"] || raw.thonBan || "").trim() || undefined,
    militiaCategory: category || undefined,
    forceStatus: hasMilitiaProfile ? forceStatusCode(raw.forceStatus || raw["Trạng thái lực lượng"] || raw.trangThaiLucLuong || raw.statusForce) : undefined,
    position: String(raw.position || raw["Chức vụ"] || raw.chucVu || "").trim() || undefined,
    joinedForceAt: String(raw.joinedForceAt || raw["Ngày vào lực lượng"] || raw.ngayVaoLucLuong || "").trim() || undefined,
    note: String(raw.note || raw["Ghi chú"] || raw.ghiChu || "").trim() || undefined,
    passwordChangedAt: String(raw.passwordChangedAt || raw.password_changed_at || "").trim() || undefined,
    managementScopes: parseScopes(raw.managementScopes || raw.management_scopes || raw.scopes),
    forceHistory: parseHistory(raw.forceHistory || raw.force_history),
    role: roleFromPayload(raw),
    accountStatus: mapAccountStatus(raw.accountStatus || raw.status || raw["Trạng thái"] || raw.trangThai),
    mustChangePassword: truthy(raw.mustChangePassword ?? raw.must_change_password ?? raw["Đổi mật khẩu lần đầu"]),
    activationStatus: raw.activationStatus || raw.activation_status || undefined,
    handoverConfirmedAt: raw.handoverConfirmedAt || undefined,
    handoverConfirmedBy: raw.handoverConfirmedBy || undefined,
    activationExpiresAt: raw.activationExpiresAt || undefined,
    createdAt: String(raw.createdAt || raw["Ngày tạo"] || now),
    updatedAt: String(raw.updatedAt || raw["Cập nhật"] || now),
    lastLoginAt: String(raw.lastLoginAt || "")
  };
};

export const normalizeVillage = (raw: any, fallback?: VillageCatalogItem): VillageCatalogItem => {
  const code = String(raw?.code || raw?.id || raw?.villageId || fallback?.code || "").trim().toUpperCase();
  const fallbackItem = fallback || DEFAULT_VILLAGES.find(item => item.code === code);
  const rawName = String(raw?.name || raw?.villageName || raw?.["Tên thôn/bản"] || "").trim();
  const genericName = /^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(rawName);
  const name = !rawName || (genericName && fallbackItem && !fallbackItem.isPlaceholderName) ? fallbackItem?.name || rawName || code : rawName;
  return {
    id: String(raw?.id || raw?.villageId || code || fallbackItem?.id || ""),
    code: code || fallbackItem?.code || "",
    name,
    aliases: Array.isArray(raw?.aliases) ? raw.aliases.map(String) : fallbackItem?.aliases,
    sortOrder: Number(raw?.sortOrder || fallbackItem?.sortOrder || Number(code.replace(/\D/g, "")) || 999),
    // Tên chờ cũ đã được thay bằng tên chuẩn ở trên nên không còn cờ chờ tên.
    isPlaceholderName: genericName && name === rawName ? true : (/^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(name))
  };
};

const normalizeVillages = (payload: any): VillageCatalogItem[] => {
  const rows = asArray(payload, ["villages"]);
  const byCode = new Map<string, VillageCatalogItem>();
  rows.forEach(row => {
    const village = normalizeVillage(row);
    if (village.code) byCode.set(village.code, village);
  });
  // Danh mục nghiệp vụ luôn đủ 12 mã; tên máy chủ trả về được ưu tiên, mã thiếu dùng tên chờ.
  return DEFAULT_VILLAGES.map(item => byCode.get(item.code) || item).sort((a, b) => a.sortOrder - b.sortOrder);
};

const normalizeReport = (payload: any): MilitiaReport => {
  const raw = payload?.report || payload?.data?.report || payload?.data || payload || {};
  return {
    total: (()=>{const n=Number(raw.total ?? raw.totalForce ?? raw.quanSo ?? raw.count);return Number.isFinite(n)&&n>=0?n:undefined;})(),
    byStatus: raw.byStatus || raw.statusCounts || raw.forceStatus,
    byCategory: raw.byCategory || raw.categoryCounts || raw.militiaCategories,
    matrix: asArray(raw, ["matrix", "villages", "byVillage"]),
    learning: raw.learning || raw.learningSummary,
    raw
  };
};

const countValue = (value: unknown): number => {
  if (Array.isArray(value)) return value.length;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
};

export const assessMilitiaServerHealth = (payload: any): MilitiaServerHealth => {
  const raw = payload?.data || payload || {};
  const categories = countValue(raw.categories ?? raw.categoryCount ?? raw.militiaCategories);
  const villages = countValue(raw.villages ?? raw.villageCount);
  const actions = Array.isArray(raw.actions) ? raw.actions.map(String) : [];
  const supportsBulkCreate = actions.includes("admin_bulk_create_militia");
  const missingActions = MILITIA_REQUIRED_ACTIONS.filter(action => !actions.includes(action));
  const warnings: string[] = [];
  if (categories < MILITIA_CATEGORIES.length) {
    warnings.push(`Máy chủ mới có ${categories}/${MILITIA_CATEGORIES.length} nhóm lực lượng; chưa nhận đủ Dân quân thường trực và Lực lượng thường trực Ban CHQS.`);
  }
  if (villages < DEFAULT_VILLAGES.length) {
    warnings.push(`Máy chủ mới có ${villages}/${DEFAULT_VILLAGES.length} thôn/bản.`);
  }
  if (!supportsBulkCreate) {
    warnings.push("Máy chủ chưa công bố action admin_bulk_create_militia.");
  }
  const otherMissing = missingActions.filter(action => action !== "admin_bulk_create_militia");
  if (otherMissing.length) {
    warnings.push(`Máy chủ chưa công bố action: ${otherMissing.join(", ")} (bản cũ/v4 hoặc chưa triển khai auth v5); các màn tương ứng sẽ báo lỗi rõ và không ghi dữ liệu.`);
  }
  return {
    // ready = đủ điều kiện nhập hàng loạt; thiếu action báo cáo/giao việc
    // vẫn hiện cảnh báo ở trên nhưng không chặn nhập nếu bulk đã sẵn sàng.
    ready: categories >= MILITIA_CATEGORIES.length && villages >= DEFAULT_VILLAGES.length && supportsBulkCreate,
    missingActions,
    build: String(raw.build || raw.version || "").trim() || undefined,
    categories,
    villages,
    actions,
    supportsBulkCreate,
    warnings,
    raw: payload
  };
};

const isDuplicateRowError = (row: any): boolean => {
  const code = foldVietnamese(row?.code || row?.errorCode || "");
  const error = foldVietnamese(row?.error || row?.message || row?.reason || "");
  return code.includes("duplicate") || code.includes("already_exists")
    || error.includes("da ton tai") || error.includes("trung trong dot nhap")
    || error.includes("trung voi dong") || error.includes("already exists");
};

const normalizeBulkRowResult = (row: any): MilitiaBulkRowResult => ({
  username: row?.username || row?.user?.username || undefined,
  rowNumber: Number(row?.rowNumber || row?.row || 0) || undefined,
  error: String(row?.error || row?.message || row?.reason || "Máy chủ không tạo được dòng này."),
  code: String(row?.code || row?.errorCode || "").trim() || undefined
});

export const parseMilitiaBulkPayload = (payload: any, batch: MilitiaBulkUserInput[]) => {
  const resultRows = [...asArray(payload, ["results"]), ...asArray(payload, ["created"]), ...asArray(payload, ["users"])];
  const explicitSkipped = [
    ...asArray(payload, ["skipped", "duplicates"]),
    ...resultRows.filter((row: any) => row?.skipped === true || row?.status === "skipped")
  ].map(normalizeBulkRowResult);
  const failedRows = [
    ...asArray(payload, ["failed", "errors", "failures"]),
    ...resultRows.filter((row: any) => row && (row.ok === false || row.success === false || row.error) && row.skipped !== true && row.status !== "skipped")
  ];
  const skipped = [...explicitSkipped];
  const failed: MilitiaBulkRowResult[] = [];
  failedRows.forEach((row: any) => {
    const normalized = normalizeBulkRowResult(row);
    if (isDuplicateRowError(row)) skipped.push(normalized);
    else failed.push(normalized);
  });

  const explicitCreated = resultRows.filter((row: any) =>
    row && row.ok !== false && row.success !== false && !row.error && row.skipped !== true && row.status !== "skipped"
  );
  const created = explicitCreated
    .map((row: any) => normalizeMilitiaUser(row?.user || row))
    .filter(user => user.id || user.username);
  const createdUsernames = Array.from(new Set([
    ...created.map(user => user.username).filter(Boolean) as string[],
    ...explicitCreated.map((row: any) => row?.username).filter(Boolean).map(String),
    ...asArray(payload, ["handover"]).map((row: any) => row?.username).filter(Boolean).map(String)
  ]));
  const updatedUsernames = Array.from(new Set(asArray(payload, ["updated"]).map((row: any) => row?.username).filter(Boolean).map(String)));
  const declaredUpdated = Number(payload?.updatedCount);
  const declaredCreated = Number(payload?.createdCount ?? payload?.successCount ?? payload?.count);
  const declaredSkipped = Number(payload?.skippedCount ?? payload?.duplicateCount);
  const declaredFailed = Number(payload?.failedCount ?? payload?.errorCount);

  if (!createdUsernames.length && !skipped.length && !failed.length
    && (!Number.isFinite(declaredCreated) || declaredCreated === batch.length)) {
    // Endpoint cũ trả thành công toàn bộ nhưng không liệt kê từng người.
    createdUsernames.push(...batch.map(user => user.username));
  } else if (Number.isFinite(declaredCreated) && declaredCreated > 0 && createdUsernames.length === 0) {
    failed.push({
      code: "CREATED_LIST_MISSING",
      error: `Máy chủ báo tạo ${declaredCreated}/${batch.length} tài khoản nhưng không trả danh sách từng dòng; chưa xuất mật khẩu bàn giao để tránh bàn giao sai.`
    });
  }
  if (!createdUsernames.length && !skipped.length && !failed.length) {
    failed.push({
      code: "EMPTY_BULK_RESPONSE",
      error: String(payload?.message || payload?.error || "Máy chủ trả phản hồi rỗng, không xác nhận tạo, bỏ qua hay lỗi dòng nào.")
    });
  }

  const dedupRows=(rows:MilitiaBulkRowResult[])=>{const seen=new Set<string>();return rows.filter(r=>{const k=`${r.username||""}:${r.rowNumber||""}:${r.code||r.error}`;if(seen.has(k))return false;seen.add(k);return true;});};
  const skippedUnique=dedupRows(skipped), failedUnique=dedupRows(failed).filter(r=>!skippedUnique.some(s=>s.username&&s.username===r.username&&s.rowNumber===r.rowNumber));
  const createdUnique=[...new Map(created.filter(u=>u.username||u.id).map(u=>[String(u.username||u.id).toLowerCase(),u])).values()];
  return {
    created: createdUnique,
    createdUsernames: Array.from(new Set(createdUsernames)),
    skipped: skippedUnique,
    failed: failedUnique,
    // Ưu tiên danh sách từng dòng đã phân loại lại (trùng = bỏ qua)
    // hơn số đếm máy chủ cũ gộp chung vào failedCount.
    createdCount: createdUsernames.length || (Number.isFinite(declaredCreated) ? declaredCreated : 0),
    updatedCount: updatedUsernames.length || (Number.isFinite(declaredUpdated) ? declaredUpdated : 0),
    updatedUsernames,
    skippedCount: skippedUnique.length || (Number.isFinite(declaredSkipped) && declaredSkipped>0 ? declaredSkipped : 0),
    failedCount: failedUnique.length || (Number.isFinite(declaredFailed) && declaredFailed>0 && !skippedUnique.length ? declaredFailed : 0),
    serverBuild: String(payload?.build || payload?.serverBuild || "").trim() || undefined,
    serverMessage: String(payload?.message || "").trim() || undefined
  };
};

const incompleteBackendError = (what: string): ApiError => new ApiError(
  `[APPS_SCRIPT_OUTDATED] Máy chủ trả thành công nhưng thiếu dữ liệu ${what} để đối chiếu (bản cũ/v4 hoặc action chưa triển khai). ` +
  "Chưa coi là đã ghi/đã tải; chủ sở hữu Apps Script cần triển khai auth v5 giữ nguyên URL rồi tải lại.",
  501, { code: "APPS_SCRIPT_OUTDATED" }
);

const hasListShape = (payload: any, keys: string[]): boolean =>
  Array.isArray(payload) || keys.some(key => Array.isArray(payload?.[key]) || Array.isArray(payload?.data?.[key]));

export const militiaService = {
  async checkServerHealth(): Promise<MilitiaServerHealth> {
    return assessMilitiaServerHealth(await apiClient.get<any>("/api/militia/health"));
  },

  async listVillages(): Promise<VillageCatalogItem[]> {
    const payload = await apiClient.get<any>("/api/militia/villages");
    if (!hasListShape(payload, ["villages"])) throw incompleteBackendError("danh mục thôn/bản");
    return normalizeVillages(payload);
  },

  async renameVillage(id: string, name: string): Promise<VillageCatalogItem> {
    const payload = await apiClient.patch<any>(`/api/militia/villages/${encodeURIComponent(id)}`, { name: name.trim() });
    return normalizeVillage(payload?.village || payload?.data?.village || payload?.data || payload, DEFAULT_VILLAGES.find(item => item.id === id));
  },

  async listUsers(villages: VillageCatalogItem[] = DEFAULT_VILLAGES): Promise<User[]> {
    const payload = await apiClient.get<any>("/api/militia/users");
    if (!hasListShape(payload, ["users", "militia", "people"])) throw incompleteBackendError("danh sách lực lượng");
    const seen=new Set<string>();return asArray(payload, ["users", "militia", "people"]).map(row => normalizeMilitiaUser(row, villages)).filter(user=>{if(!user.id)return false;const k=String(user.username||user.id).toLowerCase();if(seen.has(k))return false;seen.add(k);return true;});
  },

  async bulkCreate(users: MilitiaBulkUserInput[]): Promise<MilitiaBulkResult> {
    let health: MilitiaServerHealth;
    try {
      health = await this.checkServerHealth();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "không gọi được system.health";
      throw new ApiError(
        `[APPS_SCRIPT_OUTDATED] Chưa tạo tài khoản nào. Máy chủ chưa trả được system.health (${detail}). ` +
        "Hãy dán bản PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs mới nhất, chạy installMilitiaForce, triển khai Web App phiên bản mới giữ nguyên URL, đăng xuất/đăng nhập lại admin rồi nhập thử 1 dòng.",
        error instanceof ApiError ? error.status : 501,
        { code: "APPS_SCRIPT_OUTDATED", cause: error instanceof ApiError ? error.details : undefined }
      );
    }
    if (!health.ready) {
      throw new ApiError(
        `[APPS_SCRIPT_OUTDATED] Chưa tạo tài khoản nào. ${health.warnings.join(" ")} ` +
        `Bản máy chủ hiện tại: ${health.build || "không báo build"}. ` +
        "Hãy dán bản Apps Script vận hành thật mới nhất, chạy installMilitiaForce, triển khai Web App phiên bản mới giữ nguyên URL, đăng xuất/đăng nhập lại admin rồi nhập thử 1 dòng.",
        501,
        { code: "APPS_SCRIPT_OUTDATED", health }
      );
    }

    const aggregate: MilitiaBulkResult = {
      created: [], createdUsernames: [], skipped: [], failed: [],
      createdCount: 0, updatedCount: 0, updatedUsernames: [], skippedCount: 0, failedCount: 0,
      serverBuild: health.build, raw: []
    };
    // Máy chủ nhận tối đa 300 dòng/lần; chia lô nhưng vẫn báo kết quả từng dòng.
    for (let offset = 0; offset < users.length; offset += 300) {
      const batch = users.slice(offset, offset + 300);
      let payload: any;
      try {
        payload = await apiClient.post<any>("/api/militia/users/bulk", {
          users: batch.map(user => ({
            ...user,
            role: normalizeUserRole(user.role),
            unit: "Ban CHQS xã Yên Thế",
            unitId: "Ban CHQS xã Yên Thế",
            organizationName: "Ban CHQS xã Yên Thế",
            accountStatus: "active",
            mustChangePassword: true
          }))
        });
      } catch (error) {
        // Express trả 400 kèm failed[]/skipped[] khi không tạo được dòng nào;
        // giữ lỗi từng dòng thay vì mất thông tin.
        if (error instanceof ApiError && error.details
          && (Array.isArray(error.details.failed) || Array.isArray(error.details.skipped) || Array.isArray(error.details.created))) {
          payload = error.details;
        } else if (aggregate.createdUsernames.length || aggregate.skipped.length || aggregate.failed.length) {
          // Đứt giữa các lô: báo phần đã xác nhận để không nhập lại mù.
          // Lô đã tạo khi nhập lại sẽ được máy chủ bỏ qua theo username trùng.
          const detail = error instanceof Error ? error.message : "lỗi không xác định";
          throw new ApiError(
            `[BULK_PARTIAL] Đã xác nhận tạo ${aggregate.createdUsernames.length}, bỏ qua ${aggregate.skipped.length}, lỗi ${aggregate.failed.length} ở các lô trước; ` +
            `lô tiếp theo chưa xác nhận (${detail}). Kiểm tra danh sách lực lượng trước khi nhập lại; dòng đã tạo sẽ bị bỏ qua do trùng tên đăng nhập.`,
            error instanceof ApiError ? error.status : 500,
            { code: "BULK_PARTIAL", partial: { createdUsernames: aggregate.createdUsernames, skipped: aggregate.skipped, failed: aggregate.failed } }
          );
        } else {
          throw error;
        }
      }
      aggregate.raw.push(payload);
      const parsed = parseMilitiaBulkPayload(payload, batch);
      aggregate.created.push(...parsed.created);
      aggregate.createdUsernames.push(...parsed.createdUsernames);
      aggregate.skipped.push(...parsed.skipped);
      aggregate.failed.push(...parsed.failed);
      aggregate.createdCount += parsed.createdCount;
      aggregate.updatedCount += parsed.updatedCount;
      aggregate.updatedUsernames.push(...parsed.updatedUsernames);
      aggregate.skippedCount += parsed.skippedCount;
      aggregate.failedCount += parsed.failedCount;
      aggregate.serverBuild = parsed.serverBuild || aggregate.serverBuild;
      aggregate.serverMessage = parsed.serverMessage || aggregate.serverMessage;
    }
    aggregate.createdUsernames = Array.from(new Set(aggregate.createdUsernames));
    // Số đếm hiển thị phải khớp danh sách tên đăng nhập thực tế được xác nhận.
    aggregate.createdCount = aggregate.createdUsernames.length;
    aggregate.updatedUsernames = Array.from(new Set(aggregate.updatedUsernames));
    aggregate.updatedCount = aggregate.updatedUsernames.length;
    aggregate.skippedCount = aggregate.skipped.length;
    aggregate.failedCount = aggregate.failed.length;
    return aggregate;
  },

  async updateProfile(id: string, patch: MilitiaProfilePatch): Promise<User> {
    const payload = await apiClient.patch<any>(`/api/militia/users/${encodeURIComponent(id)}`, patch);
    const updated = normalizeMilitiaUser(payload);
    if (!updated.id || updated.id !== id) throw incompleteBackendError("hồ sơ sau khi cập nhật");
    return updated;
  },

  async confirmHandover(id: string): Promise<{ message?: string; user?: User }> {
    return apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/confirm-handover`, { identityVerified: true });
  },

  async resetPassword(id: string, temporaryPassword: string): Promise<{ message?: string; user?: User; handover?: { fullName?: string; username?: string; temporaryPassword?: string } }> {
    const payload = await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/reset-password`, {
      temporaryPassword,
      mustChangePassword: true
    });
    if (!payload?.message && !payload?.user && !payload?.data?.user && !payload?.handover && !payload?.data?.handover) {
      throw incompleteBackendError("xác nhận đặt lại mật khẩu");
    }
    return {
      message: payload?.message,
      user: payload?.user || payload?.data?.user ? normalizeMilitiaUser(payload) : undefined,
      handover: payload?.handover || payload?.data?.handover
    };
  },

  async suspendUser(id: string): Promise<User> {
    const updated = normalizeMilitiaUser(await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/suspend`));
    if (!updated.id || updated.id !== id) throw incompleteBackendError("xác nhận khóa tài khoản");
    return updated;
  },

  async reactivateUser(id: string): Promise<User> {
    const updated = normalizeMilitiaUser(await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/reactivate`));
    if (!updated.id || updated.id !== id) throw incompleteBackendError("xác nhận mở khóa tài khoản");
    return updated;
  },

  async getReport(): Promise<MilitiaReport> {
    const payload = await apiClient.get<any>("/api/militia/report");
    const report = normalizeReport(payload);
    if (report.total === undefined && !report.byCategory && !(report.matrix && report.matrix.length)) {
      throw incompleteBackendError("báo cáo tổng hợp lực lượng");
    }
    return report;
  },

  async createAssignment(input: MilitiaAssignmentInput & { idempotencyKey?: string }): Promise<MilitiaAssignmentResult> {
    const payload = await apiClient.post<any>("/api/militia/assignments", {
      ...input,
      idempotencyKey: input.idempotencyKey || `assign_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`,
      targetType: input.targetType,
      assignmentScope: input.scope,
      assignedVillageId: input.villageId,
      assignedMilitiaCategory: input.militiaCategory
    });
    const count = Number(
      payload?.recipientCount ?? payload?.assignedCount ?? payload?.count ?? payload?.data?.recipientCount ?? payload?.data?.assignedCount
    );
    if (!Number.isFinite(count) && !payload?.message && !payload?.data?.message && !payload?.assignmentId) {
      throw incompleteBackendError("xác nhận giao học tập (số người nhận); kiểm tra danh sách giao trước khi giao lại để tránh trùng");
    }
    return {
      recipientCount: Number.isFinite(count) && count >= 0 ? Math.floor(count) : undefined,
      message: payload?.message || payload?.data?.message,
      raw: payload
    };
  },
  async getAssignmentReport(page=1,pageSize=50): Promise<any> { const p=Math.max(1,Math.floor(page)||1),ps=Math.min(100,Math.max(1,Math.floor(pageSize)||50)); return apiClient.get<any>(`/api/militia/assignments/report?page=${p}&pageSize=${ps}`); },
  /** Báo cáo: một lượt quét máy chủ trả đủ nhiệm vụ (compact bỏ history),
   *  thay vì mỗi trang 100 lại quét toàn bộ người dùng + nhiệm vụ. */
  async getAssignmentReportAll(force=false): Promise<any> { return apiClient.get<any>("/api/militia/assignments/report?all=1&compact=1",undefined,force?{cache:"reload"}:{}); },
  async achievementCandidates(page=1,pageSize=50){return apiClient.get<any>(`/api/achievements/candidates?page=${page}&pageSize=${pageSize}`);},
  async proposeAchievement(learnerId:string,achievementType:string,period?:string,idempotencyKey?:string){return apiClient.post<any>("/api/achievements/proposals",{learnerId,achievementType,period,idempotencyKey:idempotencyKey||`ach_${learnerId}_${achievementType}_${period||"current"}`});},
  async decideAchievement(id:string,decision:string,expectedVersion:number,reason=""){return apiClient.post<any>(`/api/achievements/${encodeURIComponent(id)}/decision`,{decision,expectedVersion,reason});},
  async myAchievements(){return apiClient.get<any>("/api/achievements/mine");},
  async publishedAchievements(){return apiClient.get<any>("/api/achievements/published?page=1&pageSize=50");},
  async achievementStats(){return apiClient.get<any>("/api/achievements/stats?page=1&pageSize=50");},
  async centralizedSessions(){return apiClient.get<any>("/api/centralized-sessions?page=1&pageSize=50");},
  async centralizedSessionsAllCompact(force=false){return apiClient.get<any>("/api/centralized-sessions?all=1&compact=1",undefined,force?{cache:"reload"}:{});},
  async createCentralizedSession(body:any){return apiClient.post<any>("/api/centralized-sessions",{...body,idempotencyKey:body?.idempotencyKey||`session_${globalThis.crypto?.randomUUID?.()||Date.now()}`});},
  async transitionCentralizedSession(id:string,status:string,expectedVersion:number,reason?:string){return apiClient.post<any>(`/api/centralized-sessions/${encodeURIComponent(id)}/transition`,{status,expectedVersion,reason});},
  async registerCentralizedSession(id:string){return apiClient.post<any>(`/api/centralized-sessions/${encodeURIComponent(id)}/register`,{});},
  async attendanceCentralizedSession(id:string,userId:string,attendanceStatus:string,expectedVersion:number){return apiClient.post<any>(`/api/centralized-sessions/${encodeURIComponent(id)}/attendance`,{userId,attendanceStatus,expectedVersion,operationId:`att_${id}_${userId}_${attendanceStatus}_${expectedVersion}`});},
  async makeupCentralizedSession(id:string,userId:string,reason:string,deadline:string,lessonVersion?:string){return apiClient.post<any>(`/api/centralized-sessions/${encodeURIComponent(id)}/makeup`,{userId,reason,deadline,lessonVersion});},
  async centralizedReport(){return apiClient.get<any>("/api/centralized-sessions/report?page=1&pageSize=50");},
  async assignRemedial(attemptId:string,topicId?:string,deadline?:string){return apiClient.post<any>("/api/militia/remedial-assignments",{attemptId,topicId,deadline,idempotencyKey:`remedial_${attemptId}_${topicId||"weakest"}`});},
  async getExamReview(attemptId:string){return apiClient.get<any>(`/api/exam-attempts/${encodeURIComponent(attemptId)}/review`);},
  async getRemediationComparison(assignmentId:string){return apiClient.get<any>(`/api/remediation/${encodeURIComponent(assignmentId)}/comparison`);},
  async decideAssignment(id:string, decision:string, reason:string, deferredUntil?:string, expectedVersion?:number): Promise<any> {
    return apiClient.post<any>(`/api/militia/assignments/${encodeURIComponent(id)}/decision`, {decision,reason,deferredUntil,expectedVersion});
  }
};

export const generateTemporaryPassword = (): string => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const body = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
  // Bảo đảm có chữ và số, không dùng thông tin cá nhân.
  return `Yt${body}7`;
};

/**
 * Chỉ dùng trong quản lý dân quân: chấp nhận mật khẩu tạm chung 123456
 * hoặc mật khẩu mạnh. Tài khoản vẫn bắt buộc đổi mật khẩu lần đầu.
 */
export const isValidTemporaryPassword = (value: string): boolean =>
  isAllowedMilitiaTemporaryPassword(value);

const csvCell = (value: unknown): string => {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};

export const militiaImportTemplateCsv = (): string => [
  "Họ và tên,Tên đăng nhập,Mật khẩu tạm,Số điện thoại,Năm sinh,Thôn/bản,Nhóm lực lượng,Trạng thái lực lượng,Chức vụ,Vai trò,Ngày vào lực lượng,Ghi chú",
  ",,123456,,,,,,,,,"
].join("\r\n");

export const standingMilitiaSquadTemplateCsv = (): string => [
  "Họ và tên,Tên đăng nhập,Mật khẩu tạm,Số điện thoại,Năm sinh,Thôn/bản,Nhóm lực lượng,Chức vụ/biên chế,Trạng thái lực lượng,Ngày vào lực lượng,Bắt buộc đổi mật khẩu lần đầu,Ghi chú",
  ",,123456,,,,Dân quân thường trực,Tiểu đội trưởng,Đang phục vụ,,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027",
  ",,123456,,,,Dân quân thường trực,Tiểu đội phó,Đang phục vụ,,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027",
  ",,123456,,,,Dân quân thường trực,Chiến sĩ,Đang phục vụ,,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027"
].join("\r\n");

export interface MilitiaHandoffRow {
  fullName: string;
  username: string;
  temporaryPassword: string;
  villageName: string;
  militiaCategoryLabel: string;
}

export const militiaHandoffCsv = (rows: MilitiaHandoffRow[]): string => [
  ["Họ và tên", "Tên đăng nhập", "Mật khẩu tạm", "Thôn/bản", "Nhóm lực lượng", "Yêu cầu"].map(csvCell).join(","),
  ...rows.map(row => [row.fullName, row.username, row.temporaryPassword, row.villageName, row.militiaCategoryLabel, "Đổi mật khẩu ngay lần đăng nhập đầu"].map(csvCell).join(","))
].join("\r\n");

export const downloadTextFile = (filename: string, content: string, type = "text/csv;charset=utf-8"): void => {
  const blob = new Blob(["\uFEFF", content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const decodeText = (buffer: ArrayBuffer): string => {
  const utf8 = new TextDecoder("utf-8").decode(buffer);
  if (!utf8.includes("\uFFFD")) return utf8;
  try {
    return new TextDecoder("windows-1258").decode(buffer);
  } catch {
    return utf8;
  }
};

const columnIndex = (reference: string): number => {
  const letters = reference.replace(/[^A-Z]/gi, "").toUpperCase();
  return letters.split("").reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
};

const excelSerialToDate = (value: string): string => {
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return value;
  const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
  return date.toISOString().slice(0, 10);
};

const normalizeDateColumns = (table: string[][]): string[][] => {
  if (!table.length) return table;
  // Hàng cột có thể không ở dòng đầu (file bàn giao có tiêu đề/ghi chú phía trên).
  let headerRowIndex = 0;
  let bestScore = -1;
  table.slice(0, 50).forEach((row, rowIndex) => {
    const headers = row.map(header => foldVietnamese(header).replace(/\s+/g, ""));
    const score = headers.filter(header =>
      ["hovaten", "hoten", "tendangnhap", "taikhoan", "thonban", "mathonban", "doituong", "doituongdanquan"].includes(header)
    ).length;
    if (score > bestScore) { bestScore = score; headerRowIndex = rowIndex; }
  });
  const headers = (table[headerRowIndex] || []).map(header => foldVietnamese(header).replace(/\s+/g, ""));
  const dateColumns = headers.map((header, index) => header.includes("ngay") ? index : -1).filter(index => index >= 0);
  const phoneColumns = headers.map((header, index) => ["sodienthoai", "dienthoai", "phone", "sdt"].includes(header) ? index : -1).filter(index => index >= 0);
  if (!dateColumns.length && !phoneColumns.length) return table;
  return table.map((row, rowIndex) => rowIndex <= headerRowIndex ? row : row.map((cell, column) => {
    if (dateColumns.includes(column)) return excelSerialToDate(cell);
    // Excel thường lưu số điện thoại dạng số và làm mất số 0 đầu.
    if (phoneColumns.includes(column) && /^[1-9]\d{8}$/.test(cell.trim())) return `0${cell.trim()}`;
    return cell;
  }));
};

const parseSpreadsheetXmlSheets = (text: string): MilitiaImportSheet[] => {
  const documentXml = new DOMParser().parseFromString(text, "application/xml");
  if (documentXml.querySelector("parsererror")) throw new Error("File .xls XML không đọc được. Hãy lưu lại thành .xlsx hoặc .csv.");
  const worksheets = Array.from(documentXml.getElementsByTagNameNS("*", "Worksheet"));
  const sheetNodes = worksheets.length ? worksheets : [documentXml.documentElement];
  const sheets = sheetNodes.map((worksheet, sheetIndex) => {
    const name = worksheet.getAttribute("ss:Name") ||
      worksheet.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "Name") ||
      `Trang ${sheetIndex + 1}`;
    const table: string[][] = [];
    Array.from(worksheet.getElementsByTagNameNS("*", "Row")).forEach((row, fallbackIndex) => {
      const indexAttribute = row.getAttribute("ss:Index") ||
        row.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "Index");
      const targetRow = indexAttribute ? Number(indexAttribute) - 1 : fallbackIndex;
      while (table.length < targetRow) table.push([]);
      const cells: string[] = [];
      Array.from(row.getElementsByTagNameNS("*", "Cell")).forEach(cell => {
        const cellIndexAttribute = cell.getAttribute("ss:Index") || cell.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "Index");
        const target = cellIndexAttribute ? Number(cellIndexAttribute) - 1 : cells.length;
        while (cells.length < target) cells.push("");
        cells[target] = cell.textContent?.trim() || "";
      });
      table[targetRow] = cells;
    });
    return { name, table: normalizeDateColumns(table) };
  }).filter(sheet => sheet.table.some(row => row.some(Boolean)));
  if (!sheets.length) throw new Error("File .xls XML không có dòng dữ liệu.");
  return sheets;
};

interface ZipEntry { name: string; method: number; compressedSize: number; localOffset: number }

const readZipEntries = (view: DataView, bytes: Uint8Array): ZipEntry[] => {
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error("File .xlsx không đúng định dạng ZIP/Excel.");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder("utf-8");
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.slice(offset + 46, offset + 46 + nameLength));
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
};

const unzipEntry = async (entry: ZipEntry, view: DataView, bytes: Uint8Array): Promise<Uint8Array> => {
  const offset = entry.localOffset;
  if (view.getUint32(offset, true) !== 0x04034b50) throw new Error("File .xlsx bị lỗi cấu trúc.");
  const nameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  const start = offset + 30 + nameLength + extraLength;
  const compressed = bytes.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return compressed;
  if (entry.method !== 8) throw new Error("File .xlsx dùng cách nén chưa được hỗ trợ. Hãy lưu lại bằng Excel hoặc xuất CSV.");
  const DecompressionStreamCtor = (globalThis as any).DecompressionStream;
  if (!DecompressionStreamCtor) throw new Error("Trình duyệt chưa hỗ trợ đọc .xlsx trực tiếp. Hãy dùng Chrome/Edge mới hoặc xuất CSV.");
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStreamCtor("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
};

const parseXlsxSheets = async (buffer: ArrayBuffer): Promise<MilitiaImportSheet[]> => {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const entries = readZipEntries(view, bytes);
  const byName = new Map(entries.map(entry => [entry.name, entry]));
  const readText = async (name: string): Promise<string> => {
    const entry = byName.get(name);
    if (!entry) return "";
    return new TextDecoder("utf-8").decode(await unzipEntry(entry, view, bytes));
  };
  const workbookText = await readText("xl/workbook.xml");
  const relsText = await readText("xl/_rels/workbook.xml.rels");
  const sheetRefs: Array<{ name: string; path: string }> = [];
  if (workbookText && relsText) {
    const workbook = new DOMParser().parseFromString(workbookText, "application/xml");
    const rels = new DOMParser().parseFromString(relsText, "application/xml");
    const relations = new Map(
      Array.from(rels.getElementsByTagNameNS("*", "Relationship"))
        .map(item => [item.getAttribute("Id") || "", item.getAttribute("Target") || ""])
    );
    Array.from(workbook.getElementsByTagNameNS("*", "sheet")).forEach((sheet, index) => {
      const relId = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || "";
      const target = relations.get(relId) || "";
      const path = target
        ? target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target.replace(/^\.\//, "")}`
        : `xl/worksheets/sheet${index + 1}.xml`;
      sheetRefs.push({ name: sheet.getAttribute("name") || `Trang ${index + 1}`, path });
    });
  }
  if (!sheetRefs.length) sheetRefs.push({ name: "Trang 1", path: "xl/worksheets/sheet1.xml" });

  const sharedText = await readText("xl/sharedStrings.xml");
  const sharedStrings = sharedText
    ? Array.from(new DOMParser().parseFromString(sharedText, "application/xml").getElementsByTagNameNS("*", "si")).map(item => item.textContent || "")
    : [];

  const sheets: MilitiaImportSheet[] = [];
  for (const ref of sheetRefs) {
    const sheetText = await readText(ref.path);
    if (!sheetText) continue;
    const sheet = new DOMParser().parseFromString(sheetText, "application/xml");
    if (sheet.querySelector("parsererror")) continue;
    const table: string[][] = [];
    Array.from(sheet.getElementsByTagNameNS("*", "row")).forEach((row, fallbackIndex) => {
      const rowNumber = Number(row.getAttribute("r"));
      const targetRow = Number.isFinite(rowNumber) && rowNumber > 0 ? rowNumber - 1 : fallbackIndex;
      while (table.length < targetRow) table.push([]);
      const cells: string[] = [];
      Array.from(row.getElementsByTagNameNS("*", "c")).forEach(cell => {
        const reference = cell.getAttribute("r") || "";
        const target = reference ? columnIndex(reference) : cells.length;
        while (cells.length < target) cells.push("");
        const type = cell.getAttribute("t");
        const value = cell.getElementsByTagNameNS("*", "v")[0]?.textContent || "";
        const inline = cell.getElementsByTagNameNS("*", "is")[0]?.textContent || "";
        cells[target] = type === "s" ? sharedStrings[Number(value)] || "" : type === "inlineStr" ? inline : value;
      });
      table[targetRow] = cells.map(cell => String(cell || "").trim());
    });
    if (table.some(row => row.some(Boolean))) {
      sheets.push({ name: ref.name, table: normalizeDateColumns(table) });
    }
  }
  if (!sheets.length) throw new Error("Không tìm thấy trang tính có dữ liệu trong file .xlsx.");
  return sheets;
};

export interface MilitiaImportWorkbook {
  sheets: MilitiaImportSheet[];
}

/** Đọc mọi trang tính để tầng kiểm tra tự chọn sheet danh sách đầy đủ nhất. */
export const parseMilitiaImportWorkbook = async (file: File): Promise<MilitiaImportWorkbook> => {
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  const buffer = await file.arrayBuffer();
  if (extension === "xlsx") return { sheets: await parseXlsxSheets(buffer) };
  const text = decodeText(buffer);
  if (extension === "xls" || text.trimStart().startsWith("<?xml")) {
    if (!text.includes("<Workbook") && !text.includes(":Workbook")) {
      throw new Error("File .xls nhị phân chưa được hỗ trợ. Hãy lưu lại thành .xlsx hoặc .csv rồi nhập lại.");
    }
    return { sheets: parseSpreadsheetXmlSheets(text) };
  }
  if (!["csv", "tsv", "txt"].includes(extension)) {
    throw new Error("Chỉ nhận file .csv, .tsv, .xlsx hoặc .xls XML.");
  }
  const rows = parseDelimitedRows(text);
  if (!rows.some(row => row.some(Boolean))) throw new Error("File không có dữ liệu.");
  return { sheets: [{ name: "CSV", table: normalizeDateColumns(rows) }] };
};

/** Tương thích ngược: trả bảng của sheet danh sách được nhận diện tốt nhất. */
export const parseMilitiaImportFile = async (file: File): Promise<string[][]> => {
  const workbook = await parseMilitiaImportWorkbook(file);
  const analysis = analyzeMilitiaImportSheets(workbook.sheets);
  return workbook.sheets.find(sheet => sheet.name === analysis.sheetName)?.table || workbook.sheets[0]?.table || [];
};

export const importRowToBulkInput = (row: MilitiaImportRow, temporaryPassword: string): MilitiaBulkUserInput => ({
  rowNumber: row.rowNumber,
  fullName: row.fullName,
  username: row.username,
  phone: row.phone || undefined,
  birthYear: row.birthYear,
  villageId: row.villageId || undefined,
  village: row.villageName || undefined,
  role: row.role,
  militiaCategory: row.militiaCategory,
  forceStatus: row.forceStatus,
  position: row.position || undefined,
  joinedForceAt: row.joinedForceAt || undefined,
  note: row.note || undefined,
  temporaryPassword
});

export default militiaService;
