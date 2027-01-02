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

/**
 * Học tập trung (WP-05 FIX-03): backend tạo người tham dự với
 * attendanceStatus="pending" / completionStatus="pending" trước khi
 * điểm danh/xác nhận, nên "pending" ở đây không phải "Chờ duyệt".
 * Mã lạ/rỗng -> "Chưa xác định", không lộ mã thô.
 */
export const ATTENDANCE_STATUS_LABELS: Record<string, string> = {
  present: "Có mặt",
  absent: "Vắng",
  excused: "Có phép",
  pending: "Chưa điểm danh",
  registered: "Đã đăng ký",
  not_registered: "Chưa đăng ký"
};

export const attendanceStatusLabel = (value?: unknown): string => {
  const code = normalizeStatusCode(value);
  if (ATTENDANCE_STATUS_LABELS[code]) return ATTENDANCE_STATUS_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return UNKNOWN_STATUS_LABEL;
};

export const COMPLETION_STATUS_LABELS: Record<string, string> = {
  completed: "Đã hoàn thành",
  in_progress: "Đang thực hiện",
  not_started: "Chưa bắt đầu",
  pending: "Chờ xác nhận"
};

export const completionStatusLabel = (value?: unknown): string => {
  const code = normalizeStatusCode(value);
  if (COMPLETION_STATUS_LABELS[code]) return COMPLETION_STATUS_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return UNKNOWN_STATUS_LABEL;
};

/** Trạng thái buổi học tập trung: đủ draft/approved/published/completed/cancelled. */
export const SESSION_STATUS_LABELS: Record<string, string> = {
  draft: "Đang soạn thảo",
  approved: "Đã phê duyệt",
  published: "Đã phát hành",
  completed: "Đã hoàn thành",
  cancelled: "Đã hủy",
  canceled: "Đã hủy",
  scheduled: "Đã xếp lịch",
  active: "Đang thực hiện",
  closed: "Đã đóng"
};

export const sessionStatusLabel = (value?: unknown): string => {
  const code = normalizeStatusCode(value);
  if (SESSION_STATUS_LABELS[code]) return SESSION_STATUS_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return UNKNOWN_STATUS_LABEL;
};

/** Loại tổ chức (organizationType) -> nhãn tiếng Việt; mã lạ không lộ mã thô. */
export const ORGANIZATION_TYPE_LABELS: Record<string, string> = {
  military_region: "Quân khu",
  provincial_command: "Bộ CHQS tỉnh/thành phố",
  area_command: "Ban Chỉ huy PTKV",
  commune_command: "Ban CHQS xã",
  department: "Phòng",
  company: "Đại đội",
  platoon: "Trung đội",
  squad: "Tiểu đội",
  team: "Tổ/Đội",
  custom: "Loại tổ chức khác"
};

export const organizationTypeLabel = (value?: unknown): string => {
  const code = normalizeStatusCode(value);
  if (ORGANIZATION_TYPE_LABELS[code]) return ORGANIZATION_TYPE_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return UNKNOWN_STATUS_LABEL;
};

/** Phạm vi/cấp tổ chức (scopeLevel) -> nhãn tiếng Việt; mã lạ không lộ mã thô. */
export const ORGANIZATION_SCOPE_LABELS: Record<string, string> = {
  global: "Toàn hệ thống",
  military_region: "Quân khu",
  province: "Tỉnh/thành phố",
  provincial: "Tỉnh/thành phố",
  area: "Khu vực phòng thủ",
  commune: "Xã",
  department: "Phòng",
  unit: "Đơn vị",
  team: "Tổ/Đội",
  self: "Cá nhân"
};

export const organizationScopeLevelLabel = (value?: unknown): string => {
  const code = normalizeStatusCode(value);
  if (ORGANIZATION_SCOPE_LABELS[code]) return ORGANIZATION_SCOPE_LABELS[code];
  if (ORGANIZATION_TYPE_LABELS[code]) return ORGANIZATION_TYPE_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return UNKNOWN_STATUS_LABEL;
};

/** Cấp tổ chức: số -> "Cấp n", mã phạm vi/loại -> nhãn tiếng Việt, mã lạ -> "Chưa xác định". */
export const organizationLevelLabel = (value?: unknown): string => {
  if (typeof value === "number" && Number.isFinite(value)) return `Cấp ${value}`;
  const raw = String(value ?? "").trim();
  if (/^\d+$/.test(raw)) return `Cấp ${raw}`;
  return organizationScopeLevelLabel(value);
};

/** Loại hoạt động (eventType) -> nhãn tiếng Việt; mã lạ không lộ mã thô. */
export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  login: "Đăng nhập",
  logout: "Đăng xuất",
  app_open: "Mở ứng dụng",
  tab_open: "Mở chuyên mục",
  open_topic: "Mở chuyên đề",
  open_document: "Mở tài liệu",
  read_progress: "Cập nhật tiến độ",
  mark_complete: "Hoàn thành bài học",
  bookmark_add: "Lưu bài học",
  bookmark_remove: "Bỏ lưu bài học",
  quiz_start: "Bắt đầu ôn tập",
  quiz_submit: "Nộp bài",
  review_open: "Xem lại đáp án",
  review_complete: "Hoàn thành xem lại",
  news_view: "Xem tin",
  ai_open: "Mở trợ lý học tập",
  ai_prompt: "Hỏi trợ lý học tập",
  ai_response: "Trợ lý học tập phản hồi",
  profile_open: "Mở hồ sơ",
  results_open: "Mở kết quả",
  admin_open: "Mở quản trị",
  admin_view_user: "Xem học viên",
  admin_view_report: "Xem báo cáo"
};

export const activityTypeLabel = (value?: unknown, fallback = "Hoạt động học tập"): string => {
  const code = normalizeStatusCode(value);
  if (ACTIVITY_TYPE_LABELS[code]) return ACTIVITY_TYPE_LABELS[code];
  const raw = String(value ?? "").trim();
  if (raw && /[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  return fallback;
};

/**
 * Metadata hoạt động (resourceTitle/resourceType/category, mã chuyên mục):
 * mã chuyên mục/loại nội dung -> nhãn tiếng Việt, tiêu đề thật giữ nguyên,
 * mã thô một token lạ -> nhãn dự phòng, không lộ mã thô.
 */
export const ACTIVITY_RESOURCE_LABELS: Record<string, string> = {
  dashboard: "Trang chủ",
  home: "Trang chủ",
  trang_chu: "Trang chủ",
  learning: "Học tập",
  learn: "Học tập",
  hoc_tap: "Học tập",
  quiz: "Ôn tập",
  on_tap: "Ôn tập",
  luyen_tap: "Luyện tập",
  exams: "Kiểm tra",
  exam: "Kiểm tra",
  kiem_tra: "Kiểm tra",
  ranking: "Hồ sơ",
  results: "Kết quả",
  result: "Kết quả",
  profile: "Hồ sơ",
  ho_so: "Hồ sơ",
  ca_nhan: "Hồ sơ",
  admin: "Quản trị",
  quan_tri: "Quản trị",
  news: "Tin tức",
  news_detail: "Chi tiết tin tức",
  tin_tuc: "Tin tức",
  legal: "Pháp luật",
  phap_luat: "Pháp luật",
  chinh_sach: "Chính sách",
  aitutor: "Hỏi AI",
  ai_tutor: "Hỏi AI",
  ai: "Trợ lý học tập",
  hoi_ai: "Hỏi AI",
  quality: "Khám phá",
  discover: "Khám phá",
  kham_pha: "Khám phá",
  chat_luong: "Chất lượng",
  tab: "Chuyên mục",
  topic: "Chuyên đề",
  topics: "Chuyên đề",
  document: "Tài liệu",
  documents: "Tài liệu",
  lesson: "Bài học",
  lessons: "Bài học",
  user: "Học viên",
  unit: "Đơn vị",
  report: "Báo cáo",
  unknown: UNKNOWN_STATUS_LABEL
};

export const activityResourceLabel = (value?: unknown, fallback: string = UNKNOWN_STATUS_LABEL): string => {
  const raw = String(value ?? "").trim();
  if (!raw) return fallback;
  const code = normalizeStatusCode(raw);
  if (ACTIVITY_RESOURCE_LABELS[code]) return ACTIVITY_RESOURCE_LABELS[code];
  if (ACTIVITY_TYPE_LABELS[code]) return ACTIVITY_TYPE_LABELS[code];
  if (/[à-ỹÀ-Ỹ]/.test(raw)) return raw;
  // Tiêu đề thật nhiều từ (kể cả không dấu) giữ nguyên; mã thô một token thì ẩn.
  if (/\s/.test(raw)) return raw;
  return fallback;
};

/** Alias cho metadata hoạt động nói chung (category/resourceType/resourceTitle). */
export const activityMetadataLabel = activityResourceLabel;
