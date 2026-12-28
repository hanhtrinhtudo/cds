import type { BadgeVariant } from "../components/ui/Badge";

/**
 * Nhãn trạng thái tiếng Việt dùng chung cho toàn bộ giao diện.
 * Mã trạng thái thô (draft, in_progress, COMPLETED…) không bao giờ hiển thị
 * trực tiếp cho người dùng: mã lạ trả nhãn dự phòng an toàn.
 */

export const UNKNOWN_STATUS_LABEL = "Chưa xác định";

export const STATUS_LABELS = {
  draft: "Bản nháp",
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  published: "Đã phát hành",
  not_started: "Chưa thực hiện",
  in_progress: "Đang thực hiện",
  completed: "Hoàn thành",
  overdue: "Quá hạn",
  submitted: "Đã nộp",
  returned: "Trả lại",
  retired: "Ngừng sử dụng",
  cancelled: "Đã hủy",
  locked: "Đã khóa",
  // Xếp loại kết quả
  gioi: "Giỏi",
  kha: "Khá",
  dat: "Đạt",
  chua_dat: "Chưa đạt",
  // Trạng thái thường gặp khác trong hệ thống
  active: "Đang hoạt động",
  inactive: "Ngừng hoạt động",
  expired: "Hết hạn",
  rejected: "Đã từ chối",
  closed: "Đã đóng",
  open: "Đang mở",
  archived: "Đã lưu trữ",
  assigned: "Đã giao",
  suspended: "Tạm khóa",
  scheduled: "Đã lên lịch",
  due: "Đến hạn",
  answered: "Đã trả lời",
  proposed: "Đang đề xuất",
  registered: "Đã đăng ký",
  prepared: "Đã chuẩn bị",
  reviewed: "Đã duyệt",
  revoked: "Đã thu hồi",
  announced: "Đã biểu dương"
} as const;

export type KnownStatusCode = keyof typeof STATUS_LABELS;

export const STATUS_BADGE_VARIANTS: Record<KnownStatusCode, BadgeVariant> = {
  draft: "neutral",
  pending: "pending",
  approved: "success",
  published: "success",
  not_started: "neutral",
  in_progress: "info",
  completed: "completed",
  overdue: "danger",
  submitted: "review",
  returned: "warning",
  retired: "neutral",
  cancelled: "danger",
  locked: "locked",
  gioi: "success",
  kha: "info",
  dat: "completed",
  chua_dat: "danger",
  active: "active",
  inactive: "neutral",
  expired: "expired",
  rejected: "danger",
  closed: "neutral",
  open: "active",
  archived: "neutral",
  assigned: "info",
  suspended: "warning",
  scheduled: "info",
  due: "warning",
  answered: "success",
  proposed: "pending",
  registered: "info",
  prepared: "info",
  reviewed: "success",
  revoked: "danger",
  announced: "success"
};

/** Mã đồng nghĩa / dạng viết khác của cùng một trạng thái. */
const STATUS_ALIASES: Record<string, KnownStatusCode> = {
  pending_approval: "pending",
  awaiting_approval: "pending",
  waiting_approval: "pending",
  cho_duyet: "pending",
  da_duyet: "approved",
  da_phe_duyet: "approved",
  da_phat_hanh: "published",
  chua_thuc_hien: "not_started",
  notstarted: "not_started",
  dang_thuc_hien: "in_progress",
  inprogress: "in_progress",
  doing: "in_progress",
  hoan_thanh: "completed",
  da_hoan_thanh: "completed",
  done: "completed",
  qua_han: "overdue",
  da_nop: "submitted",
  tra_lai: "returned",
  tra_lai_bo_sung: "returned",
  ngung_su_dung: "retired",
  canceled: "cancelled",
  da_huy: "cancelled",
  da_khoa: "locked",
  khong_dat: "chua_dat",
  excellent: "gioi",
  good: "kha",
  pass: "dat",
  passed: "dat",
  fail: "chua_dat",
  failed: "chua_dat",
  dang_hoat_dong: "active",
  het_han: "expired",
  da_tu_choi: "rejected",
  da_dong: "closed",
  dang_mo: "open",
  da_luu_tru: "archived",
  da_giao: "assigned",
  tam_khoa: "suspended"
};

/** Chuẩn hoá mã: bỏ dấu, chữ thường, khoảng trắng/gạch ngang thành gạch dưới. */
export const normalizeStatusCode = (value?: unknown): string =>
  String(value ?? "")
    .trim()
    .toLocaleLowerCase("vi")
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

const resolveStatusCode = (value?: unknown): KnownStatusCode | null => {
  const code = normalizeStatusCode(value);
  if (!code) return null;
  if (code in STATUS_LABELS) return code as KnownStatusCode;
  return STATUS_ALIASES[code] ?? null;
};

/**
 * Nhãn tiếng Việt cho một mã trạng thái.
 * - Mã đã biết (kể cả viết hoa, gạch ngang, đồng nghĩa): nhãn chuẩn.
 * - Chuỗi đã là tiếng Việt có dấu: giữ nguyên (đã là chữ hiển thị).
 * - Mã lạ/rỗng: nhãn dự phòng, không lộ mã thô.
 */
export const statusLabel = (value?: unknown, fallback: string = UNKNOWN_STATUS_LABEL): string => {
  const code = resolveStatusCode(value);
  if (code) return STATUS_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return fallback;
};

/** Biến thể Badge tương ứng; mã lạ dùng neutral. */
export const statusBadgeVariant = (value?: unknown): BadgeVariant => {
  const code = resolveStatusCode(value);
  return code ? STATUS_BADGE_VARIANTS[code] : "neutral";
};

/** Nhãn xếp loại (Giỏi/Khá/Đạt/Chưa đạt); chưa có kết quả thì ghi rõ. */
export const classificationLabel = (value?: unknown): string =>
  statusLabel(value, "Chưa xếp loại");

export const classificationBadgeVariant = statusBadgeVariant;
