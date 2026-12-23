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

export interface MilitiaBulkResult {
  created: User[];
  createdUsernames: string[];
  failed: Array<{ username?: string; rowNumber?: number; error: string }>;
  raw: any;
}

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
  note?: string;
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

const mapRole = (role: unknown): UserRole => {
  const normalized = String(role || "").trim().toLowerCase();
  if (normalized === "admin") return UserRole.ADMIN;
  if (["political_officer", "chi-huy", "chi_huy", "leader", "officer"].includes(normalized)) return UserRole.POLITICAL_OFFICER;
  if (normalized === "instructor") return UserRole.INSTRUCTOR;
  if (normalized === "guest") return UserRole.GUEST;
  return UserRole.MEMBER;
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
    role: mapRole(raw.role || raw["Vai trò"] || raw.vaiTro),
    accountStatus: mapAccountStatus(raw.accountStatus || raw.status || raw["Trạng thái"] || raw.trangThai),
    mustChangePassword: truthy(raw.mustChangePassword ?? raw.must_change_password ?? raw["Đổi mật khẩu lần đầu"]),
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
    total: Number(raw.total ?? raw.totalForce ?? raw.quanSo ?? raw.count) || undefined,
    byStatus: raw.byStatus || raw.statusCounts || raw.forceStatus,
    byCategory: raw.byCategory || raw.categoryCounts || raw.militiaCategories,
    matrix: asArray(raw, ["matrix", "villages", "byVillage"]),
    learning: raw.learning || raw.learningSummary,
    raw
  };
};

export const militiaService = {
  async listVillages(): Promise<VillageCatalogItem[]> {
    return normalizeVillages(await apiClient.get<any>("/api/militia/villages"));
  },

  async renameVillage(id: string, name: string): Promise<VillageCatalogItem> {
    const payload = await apiClient.patch<any>(`/api/militia/villages/${encodeURIComponent(id)}`, { name: name.trim() });
    return normalizeVillage(payload?.village || payload?.data?.village || payload?.data || payload, DEFAULT_VILLAGES.find(item => item.id === id));
  },

  async listUsers(villages: VillageCatalogItem[] = DEFAULT_VILLAGES): Promise<User[]> {
    const payload = await apiClient.get<any>("/api/militia/users");
    return asArray(payload, ["users", "militia", "people"]).map(row => normalizeMilitiaUser(row, villages)).filter(user => user.id);
  },

  async bulkCreate(users: MilitiaBulkUserInput[]): Promise<MilitiaBulkResult> {
    const aggregate: MilitiaBulkResult = { created: [], createdUsernames: [], failed: [], raw: [] };
    // Máy chủ nhận tối đa 300 dòng/lần; chia lô nhưng vẫn báo kết quả từng dòng.
    for (let offset = 0; offset < users.length; offset += 300) {
      const batch = users.slice(offset, offset + 300);
      let payload: any;
      try {
        payload = await apiClient.post<any>("/api/militia/users/bulk", {
          users: batch.map(user => ({
            ...user,
            role: user.role || "member",
            unit: "Ban CHQS xã Yên Thế",
            unitId: "Ban CHQS xã Yên Thế",
            organizationName: "Ban CHQS xã Yên Thế",
            accountStatus: "active",
            mustChangePassword: true
          }))
        });
      } catch (error) {
        // Express trả 400 kèm failed[] khi không tạo được dòng nào; giữ lỗi từng dòng thay vì mất thông tin.
        if (error instanceof ApiError && error.details && (Array.isArray(error.details.failed) || Array.isArray(error.details.created))) {
          payload = error.details;
        } else {
          throw error;
        }
      }
      aggregate.raw.push(payload);
      const resultRows = asArray(payload, ["results", "created", "users"]);
      const failedRows = asArray(payload, ["failed", "errors", "failures"]);
      const failed = failedRows.map((row: any) => ({
        username: row?.username || row?.user?.username,
        rowNumber: row?.rowNumber,
        error: String(row?.error || row?.message || "Máy chủ không tạo được dòng này.")
      }));
      const explicitCreated = resultRows.filter((row: any) => row && row.ok !== false && row.success !== false && !row.error);
      const created = explicitCreated
        .map((row: any) => normalizeMilitiaUser(row?.user || row))
        .filter(user => user.id || user.username);
      const createdUsernames = Array.from(new Set([
        ...created.map(user => user.username).filter(Boolean) as string[],
        ...explicitCreated.map((row: any) => row?.username).filter(Boolean).map(String),
        ...asArray(payload, ["handover"]).map((row: any) => row?.username).filter(Boolean).map(String)
      ]));
      const declaredCount = Number(payload?.createdCount ?? payload?.successCount ?? payload?.count);
      aggregate.created.push(...created);
      aggregate.failed.push(...failed);
      if (!createdUsernames.length && !failed.length && (!Number.isFinite(declaredCount) || declaredCount === batch.length)) {
        // Endpoint trả thành công toàn bộ nhưng không liệt kê từng người: bàn giao đúng danh sách đã gửi.
        aggregate.createdUsernames.push(...batch.map(user => user.username));
      } else {
        aggregate.createdUsernames.push(...createdUsernames);
        if (Number.isFinite(declaredCount) && declaredCount > 0 && createdUsernames.length === 0 && declaredCount !== batch.length) {
          aggregate.failed.push({ error: `Máy chủ báo tạo ${declaredCount}/${batch.length} tài khoản nhưng không trả danh sách từng dòng; chưa xuất mật khẩu bàn giao để tránh bàn giao sai.` });
        }
      }
    }
    aggregate.createdUsernames = Array.from(new Set(aggregate.createdUsernames));
    return aggregate;
  },

  async updateProfile(id: string, patch: MilitiaProfilePatch): Promise<User> {
    const payload = await apiClient.patch<any>(`/api/militia/users/${encodeURIComponent(id)}`, patch);
    return normalizeMilitiaUser(payload);
  },

  async resetPassword(id: string, temporaryPassword: string): Promise<{ message?: string; user?: User; handover?: { fullName?: string; username?: string; temporaryPassword?: string } }> {
    const payload = await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/reset-password`, {
      temporaryPassword,
      mustChangePassword: true
    });
    return {
      message: payload?.message,
      user: payload?.user || payload?.data?.user ? normalizeMilitiaUser(payload) : undefined,
      handover: payload?.handover || payload?.data?.handover
    };
  },

  async suspendUser(id: string): Promise<User> {
    return normalizeMilitiaUser(await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/suspend`));
  },

  async reactivateUser(id: string): Promise<User> {
    return normalizeMilitiaUser(await apiClient.post<any>(`/api/users/${encodeURIComponent(id)}/reactivate`));
  },

  async getReport(): Promise<MilitiaReport> {
    return normalizeReport(await apiClient.get<any>("/api/militia/report"));
  },

  async createAssignment(input: MilitiaAssignmentInput): Promise<MilitiaAssignmentResult> {
    const payload = await apiClient.post<any>("/api/militia/assignments", {
      ...input,
      targetType: input.targetType,
      assignmentScope: input.scope,
      assignedVillageId: input.villageId,
      assignedMilitiaCategory: input.militiaCategory
    });
    const count = Number(
      payload?.recipientCount ?? payload?.assignedCount ?? payload?.count ?? payload?.data?.recipientCount ?? payload?.data?.assignedCount
    );
    return {
      recipientCount: Number.isFinite(count) ? count : undefined,
      message: payload?.message || payload?.data?.message,
      raw: payload
    };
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
