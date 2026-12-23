import { UserRole } from "../types";

/**
 * Chuẩn vai trò duy nhất của frontend. Mọi response (Express, Apps Script
 * auth v5, bản cũ) phải qua đây trước khi vào state/menu/route.
 *
 * Canonical: admin | political_officer | instructor | leader | member.
 * `guest` chỉ là trạng thái nội bộ "không nhận diện được", không cấp qua API.
 *
 * Tương thích ngược quan trọng: sheet cũ lưu chính trị viên là `chi-huy`
 * (admin_set_role/bulk của các bản trước ghi giá trị này), nên `chi-huy` /
 * `chi_huy` / "chỉ huy" đứng một mình = political_officer. Vai trò lãnh đạo
 * riêng dùng token tường minh `leader` (hoặc commander / lãnh đạo /
 * chỉ huy trưởng); không suy diễn leader từ `chi-huy` để tránh đổi quyền
 * hàng loạt tài khoản chính trị viên hiện có.
 */
export const CANONICAL_ROLES: UserRole[] = [
  UserRole.MEMBER,
  UserRole.INSTRUCTOR,
  UserRole.POLITICAL_OFFICER,
  UserRole.LEADER,
  UserRole.ADMIN
];

export const ROLE_LABELS: Record<UserRole, string> = {
  [UserRole.GUEST]: "Khách",
  [UserRole.MEMBER]: "Học viên",
  [UserRole.INSTRUCTOR]: "Giảng viên",
  [UserRole.POLITICAL_OFFICER]: "Chính trị viên",
  [UserRole.LEADER]: "Lãnh đạo / Chỉ huy",
  [UserRole.ADMIN]: "Quản trị viên"
};

const foldRoleText = (value: unknown): string =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const ROLE_ALIASES: Record<string, UserRole> = {
  admin: UserRole.ADMIN,
  administrator: UserRole.ADMIN,
  system_admin: UserRole.ADMIN,
  super_admin: UserRole.ADMIN,
  quan_tri: UserRole.ADMIN,
  quan_tri_vien: UserRole.ADMIN,
  quan_tri_he_thong: UserRole.ADMIN,
  political_officer: UserRole.POLITICAL_OFFICER,
  politicalofficer: UserRole.POLITICAL_OFFICER,
  chinh_tri_vien: UserRole.POLITICAL_OFFICER,
  can_bo_chinh_tri: UserRole.POLITICAL_OFFICER,
  // Giá trị lưu trữ cũ của chính trị viên; xem ghi chú tương thích ở trên.
  chi_huy: UserRole.POLITICAL_OFFICER,
  // `officer` là alias cũ của chính trị viên trong Apps Script hiện hữu.
  officer: UserRole.POLITICAL_OFFICER,
  instructor: UserRole.INSTRUCTOR,
  giang_vien: UserRole.INSTRUCTOR,
  giao_vien: UserRole.INSTRUCTOR,
  teacher: UserRole.INSTRUCTOR,
  lecturer: UserRole.INSTRUCTOR,
  leader: UserRole.LEADER,
  commander: UserRole.LEADER,
  lanh_dao: UserRole.LEADER,
  chi_huy_truong: UserRole.LEADER,
  pho_chi_huy_truong: UserRole.LEADER,
  chi_huy_don_vi: UserRole.LEADER,
  member: UserRole.MEMBER,
  user: UserRole.MEMBER,
  learner: UserRole.MEMBER,
  student: UserRole.MEMBER,
  hoc_vien: UserRole.MEMBER,
  dan_quan: UserRole.MEMBER,
  guest: UserRole.GUEST
};

const PRIVILEGE_ORDER: UserRole[] = [
  UserRole.GUEST,
  UserRole.MEMBER,
  UserRole.INSTRUCTOR,
  UserRole.POLITICAL_OFFICER,
  UserRole.LEADER,
  UserRole.ADMIN
];

/** Nhận diện một giá trị vai trò đơn; không rõ thì trả null (không tự cấp quyền). */
export const canonicalRole = (value: unknown): UserRole | null => {
  if (Array.isArray(value)) {
    // Response dạng roles: [...] — máy chủ là nguồn thẩm quyền; lấy vai trò
    // cao nhất nhận diện được, bỏ qua phần tử không rõ.
    const found = value
      .map(item => canonicalRole(item))
      .filter((role): role is UserRole => role !== null);
    if (!found.length) return null;
    return found.sort((a, b) => PRIVILEGE_ORDER.indexOf(b) - PRIVILEGE_ORDER.indexOf(a))[0];
  }
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    return canonicalRole(row.code ?? row.id ?? row.key ?? row.value ?? row.name ?? row.label);
  }
  const folded = foldRoleText(value);
  if (!folded) return null;
  return ROLE_ALIASES[folded] ?? null;
};

/**
 * Chuẩn hóa để lưu vào User.role. Giá trị thiếu/không rõ mặc định member
 * (quyền thấp nhất) — không bao giờ mặc định thành vai trò quản lý.
 */
export const normalizeUserRole = (value: unknown, fallback: UserRole = UserRole.MEMBER): UserRole =>
  canonicalRole(value) ?? fallback;

/** Lấy vai trò từ các tên trường response khác nhau của Express/Apps Script. */
export const roleFromPayload = (raw: any): UserRole =>
  normalizeUserRole(
    raw?.role ?? raw?.roles ?? raw?.userRole ?? raw?.roleCode ?? raw?.roleId ??
    raw?.["Vai trò"] ?? raw?.vaiTro ?? raw?.Role
  );

/**
 * Giá trị gửi ngược cho Apps Script auth v5. Gửi canonical tường minh;
 * v5 tự map member -> `user` khi lưu sheet để tương thích dữ liệu cũ.
 * Không gửi `chi-huy` nữa vì đó là alias lưu trữ cũ của chính trị viên.
 */
export const toAppsScriptRole = (value: unknown): string => normalizeUserRole(value);

export const roleLabelOf = (value: unknown): string => {
  const role = canonicalRole(value);
  return role ? ROLE_LABELS[role] : "Chưa xác định vai trò";
};

export const isManagementRole = (value: unknown): boolean => {
  const role = canonicalRole(value);
  return role !== null && role !== UserRole.MEMBER && role !== UserRole.GUEST;
};
