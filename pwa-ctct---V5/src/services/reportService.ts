import { canonicalUnitName, UNKNOWN_UNIT_NAME } from "../utils/unitCatalog";
import { cleanUserFacingText, formatViDate, formatViDateTime, formatViMonthInText, formatViMonthLabel, formatViNumber, formatViPercent } from "../utils/display";
import { lockedRegisterLabels, lockedRegisterUnitPeriods, registerUnitLabel } from "../utils/registerLock";
import { DEFAULT_VILLAGES, MILITIA_CATEGORIES, isMilitiaPerson, militiaCategoryLabel, normalizeForceStatus, normalizeMilitiaCategory, resolveVillage } from "../utils/militiaCatalog";
import { attemptScore, classifyOfficialScore, dedupeAttempts, isOfficialPass, resolveAttemptKind } from "../utils/assessment";
import { dedupeAttemptsByIdentity, dedupeRemediationRows, isRemediationAssignment, remediationLinkKeys, resolveRemediationOutcome } from "../utils/remediation";
import { apiClient } from "./apiClient";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { examService } from "./examService";
import { extractLeaderboardRows, normalizeLeaderboardRow } from "../utils/leaderboard";
import { aggregatePracticeEvents } from "../utils/practiceStats";
import { isSecretKey, redactLogText } from "../utils/diagnostics";
import { attendanceStats, isActualSession, uniqueParticipants } from "../utils/centralizedSessions";

export interface PersonalReport {
  completionRate: number | null;
  completionNumerator?: number | null;
  completionDenominator?: number | null;
  completedCount: number | null;
  avgScore: number | null;
  weakTopics: string[];
  recommendations: string[];
  examAttemptsCount: number | null;
  passedExamsCount: number | null;
}

export interface InstructorReport {
  totalLearners: number;
  avgCompletionRate: number;
  totalQuizzesTaken: number;
  inactiveLearnersCount: number;
  inactiveLearners: string[];
}

export interface UnitReport {
  id: string;
  name: string;
  count: number;
  completionRate: number;
}

export interface AdminReport {
  totalUsers: number;
  pendingUsers: number;
  activeUsers: number;
  totalTopics: number;
  totalExams: number;
  totalLogs: number;
}

export interface RankingEntry {
  rank: number;
  userId: string;
  fullName: string;
  unitId: string;
  unitName: string;
  points: number;
  completionRate: number;
}

export const reportService = {
  async getRankings(): Promise<RankingEntry[]> {
    if (isLegacyAppsScriptAuthMode()) { const payload = await examService.getLeaderboard({ scope: "user", limit: 50 }); return extractLeaderboardRows(payload).map((row, i) => { const r = normalizeLeaderboardRow(row, i); return { rank: r.rank, userId: r.userId, fullName: r.fullName, unitId: r.unitId, unitName: r.unitName, points: r.points, completionRate: r.completionRate }; }); }
    return apiClient.get<RankingEntry[]>("/api/rankings");
  },
  async getPersonalReport(): Promise<PersonalReport> {
    if (isLegacyAppsScriptAuthMode()) {
      // Nguồn legacy không có endpoint báo cáo cá nhân đã xác nhận; không bịa
      // 70%/1 bài/0 điểm và không trộn điểm thi thử vào điểm chính thức.
      return { completionRate: null, completionNumerator: null, completionDenominator: null, completedCount: null, avgScore: null, weakTopics: [], recommendations: [], examAttemptsCount: null, passedExamsCount: null };
    }
    return apiClient.get<PersonalReport>("/api/reports/personal");
  },

  async getInstructorReport(): Promise<InstructorReport> {
    return apiClient.get<InstructorReport>("/api/reports/instructor");
  },

  async getUnitReport(): Promise<UnitReport[]> {
    return apiClient.get<UnitReport[]>("/api/reports/unit");
  },

  async getAdminReport(): Promise<AdminReport> {
    return apiClient.get<AdminReport>("/api/reports/admin");
  }
};
export default reportService;

// ---------------------------------------------------------------------------
// R11 Báo cáo: một nguồn số liệu thống nhất cho màn hình Báo cáo.
// Nguyên tắc: chỉ dùng dữ liệu máy chủ (analytics events, assignment report,
// quality records, centralized sessions, assessment results, audit log);
// KHÔNG dùng progress/quizAttempts/examAttempts của phiên cá nhân để suy ra
// báo cáo đơn vị. Thiếu dữ liệu => null ("Chưa có dữ liệu"), 0 thật => 0,
// lỗi tải => trạng thái error riêng, không giả thành 0/rỗng.
// ---------------------------------------------------------------------------

export const REPORT_UNIT_NAME = "Ban CHQS xã Yên Thế";
export type ReportPeriodPreset = "today" | "7d" | "30d" | "month" | "quarter" | "year" | "custom";
export type ReportKind = "all" | "plan" | "task" | "practice" | "official" | "classification" | "remediation" | "centralized" | "lesson_quality" | "effectiveness" | "register_inspection";
export const REPORT_KIND_LABELS: Record<ReportKind, string> = {
  all: "Tổng hợp", plan: "Kế hoạch", task: "Nhiệm vụ học tập", practice: "Ôn tập / thi thử",
  official: "Kiểm tra chính thức", classification: "Phân loại kết quả", remediation: "Ôn tập củng cố",
  centralized: "Học tập trung", lesson_quality: "Chất lượng bài giảng", effectiveness: "Hiệu quả giáo dục",
  register_inspection: "Sổ đăng ký / phúc tra"
};
export const REPORT_PERIOD_LABELS: Record<ReportPeriodPreset, string> = {
  today: "Hôm nay", "7d": "7 ngày", "30d": "30 ngày", month: "Tháng này",
  quarter: "Quý này", year: "Năm nay", custom: "Tùy chọn"
};
export interface ReportFilters {
  period: ReportPeriodPreset; customFrom?: string; customTo?: string;
  kind: ReportKind; planId?: string; lessonId?: string; examId?: string;
  villageId?: string; category?: string;
  /** Register/inspection unit scope; undefined = Yên Thế, "__all__" = every canonical unit the backend returned. */
  unitName?: string;
}
export interface ReportPeriod { from: Date; toExclusive: Date; label: string; valid: boolean; error?: string }
export type ReportSourceState = "ok" | "error" | "unavailable";
export interface ReportSourceStatus { state: ReportSourceState; message?: string; truncated?: boolean }
export interface ReportMetric { label: string; value: number | null; suffix?: string; detail?: string }
export interface ReportSection {
  id: Exclude<ReportKind, "all">; title: string;
  state: "ok" | "empty" | "error" | "unavailable";
  note?: string; metrics: ReportMetric[]; headers: string[]; rows: string[][];
}
export interface ReportAuditRow { actor: string; subject: string; action: string; time: string; scope: string }
export interface UnifiedReport {
  period: ReportPeriod; scopeLabel: string; generatedAt: string;
  activity: ReportMetric[]; activityState: ReportSection["state"];
  sections: ReportSection[];
  audit: { state: ReportSection["state"]; note?: string; rows: ReportAuditRow[] };
  sourceNotes: string[];
}
export type ReportSourceKey = "analytics" | "assignments" | "quality" | "centralized" | "official" | "audit";
/** Nguồn máy chủ thật sự cần cho loại báo cáo đang chọn: chọn một loại thì
 *  không tải nguồn của loại khác (Tổng hợp mới tải đủ). "quality" luôn cần
 *  cho tùy chọn lọc kế hoạch/bài giảng và nhãn phạm vi; ôn tập cần thêm kết
 *  quả thi thử, củng cố cần nhiệm vụ liên kết + kết quả kiểm tra lại. */
export function reportSourcesForKind(kind: ReportKind): ReportSourceKey[] {
  switch (kind) {
    case "all": return ["analytics", "assignments", "quality", "centralized", "official", "audit"];
    case "task": return ["assignments", "quality"];
    case "practice": return ["analytics", "quality", "official"];
    case "official": case "classification": return ["quality", "official"];
    case "remediation": return ["assignments", "quality", "official"];
    case "centralized": return ["quality", "centralized"];
    default: return ["quality"]; // plan, lesson_quality, effectiveness, register_inspection
  }
}
/** KPI hiển thị trên màn hình: bỏ chỉ số chỉ là đếm dòng/cộng cột của bảng
 *  ngay dưới (trùng bảng, làm Tổng hợp dài); giữ tỷ lệ/trung bình/chỉ số
 *  không có trong bảng. Số liệu đầy đủ vẫn ở metrics và file xuất. Bảng
 *  rỗng (chưa có dữ liệu/lỗi tải) thì giữ nguyên KPI để không mất trạng thái. */
const TABLE_DUPLICATE_METRICS: Partial<Record<ReportSection["id"], string[]>> = {
  plan: ["Kế hoạch trong kỳ", "Đã phê duyệt / đang thực hiện", "Đã đóng", "Bài giảng thuộc kế hoạch trong kỳ"],
  task: ["Nhiệm vụ trong kỳ", "Quá hạn"],
  practice: ["Lượt nộp ôn tập", "Người tham gia ôn tập"],
  official: ["Lượt kiểm tra chính thức", "Số người kiểm tra"],
  classification: ["Giỏi", "Khá", "Đạt", "Không đạt"],
  remediation: ["Kế hoạch củng cố", "Đã kiểm tra lại", "Đã hoàn thành"],
  centralized: ["Buổi học tập trung", "Lượt người tham dự", "Có mặt", "Vắng / có phép"],
  lesson_quality: ["Bản ghi bài giảng tạo/cập nhật trong kỳ", "Đã phát hành (trong số bản ghi trên)", "Đang thẩm định / chờ phê duyệt"],
  effectiveness: ["Bản ghi đo hiệu quả", "Đo ban đầu", "Đo sau"],
  register_inspection: ["Bản ghi sổ đăng ký", "Hồ sơ kiểm tra lại / phúc khảo / phúc tra", "Hồ sơ đã chuẩn bị",
    "Kiểm tra lại", "Phúc khảo", "Phúc tra", "Hồ sơ đã trình", "Hồ sơ đã đóng", "Đã có kết luận xử lý"],
};
export function reportSectionDisplayMetrics(section: ReportSection): ReportMetric[] {
  if (!section.rows.length) return section.metrics;
  const duplicate = new Set(TABLE_DUPLICATE_METRICS[section.id] || []);
  return section.metrics.filter(metric => !duplicate.has(metric.label));
}
export interface ReportInput {
  users?: any[]; topics?: any[]; exams?: any[];
  analyticsEvents?: any[]; assignmentItems?: any[]; qualityRecords?: any[];
  centralizedSessions?: any[]; assessmentAttempts?: any[]; auditLogs?: any[];
  sources?: Partial<Record<"analytics" | "assignments" | "quality" | "centralized" | "official" | "audit", ReportSourceStatus>>;
  filters: ReportFilters; now?: Date;
}

/** Phạm vi đơn vị của báo cáo, dùng chung cho danh sách kết quả ở mục
 *  Kiểm tra: người thuộc đơn vị khác bị loại kể cả khi mã thôn/đối tượng
 *  trùng mã Yên Thế; đơn vị không rõ chỉ nhận diện qua thôn/đối tượng. */
export function isReportUnitScopeUser(u: any): boolean {
  if (!u) return false;
  const unit = canonicalUnitName(u.organizationName || u.unitId || u.unit);
  if (unit) return unit === REPORT_UNIT_NAME;
  return Boolean(resolveVillage(u.villageId || u.village).village?.id)
    || Boolean(normalizeMilitiaCategory(u.militiaCategory));
}
/** Lượt làm bài có thuộc phạm vi báo cáo không (người đã biết theo đơn vị;
 *  người chưa có trong danh bạ chỉ khi chính bản ghi chứng minh thôn/đối
 *  tượng thuộc phạm vi). */
/** Người đã ra khỏi lực lượng: lịch sử kết quả được bảo toàn trong
 *  Kiểm tra/Hồ sơ/Chất lượng/Báo cáo, nhưng không tính vào quân số
 *  hiện tại. Nhận diện từ chính bản ghi lượt (backend Admin trả
 *  forceStatus) hoặc hồ sơ người dùng. */
export function isLeftForceRecord(record: any): boolean {
  const v = String(record?.forceStatus || "").trim().toLowerCase();
  return v === "left_force" || v.includes("ra khỏi lực lượng") || v.includes("ra khoi luc luong");
}
export function attemptInReportScope(attempt: any, users: any[] = []): boolean {
  const user = (users || []).find(u => [u?.id, u?.username, u?.email]
    .some(k => k && String(k) === String(attempt?.userId || attempt?.learnerId || "")));
  if (user) {
    if (isReportUnitScopeUser(user)) return true;
    // Đã ra khỏi lực lượng (đơn vị hiện tại có thể đã đổi/trống): lượt
    // lịch sử thuộc phạm vi quản lý backend đã trả vẫn được giữ, trừ khi
    // bản ghi chứng minh thuộc đơn vị khác rõ ràng.
    if (isLeftForceRecord(attempt) || isLeftForceRecord(user)) {
      const unit = canonicalUnitName(attempt?.unit || attempt?.userUnit);
      return !unit || unit === REPORT_UNIT_NAME;
    }
    return false;
  }
  if (Boolean(resolveVillage(attempt?.villageId || attempt?.village).village?.id)
    || Boolean(normalizeMilitiaCategory(attempt?.militiaCategory || attempt?.category))) return true;
  // Người đã ra khỏi lực lượng không còn trong danh bạ: bản ghi lượt từ
  // API Admin (backend đã giới hạn phạm vi quản lý) là bằng chứng lịch
  // sử; giữ lại trừ khi đơn vị trên bản ghi khác phạm vi báo cáo.
  if (isLeftForceRecord(attempt)) {
    const unit = canonicalUnitName(attempt?.unit || attempt?.userUnit);
    return !unit || unit === REPORT_UNIT_NAME;
  }
  return false;
}

const DAY = 86400000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dateLabel = (d: Date) => formatViDate(d);
export function resolveReportPeriod(filters: Pick<ReportFilters, "period" | "customFrom" | "customTo">, now = new Date()): ReportPeriod {
  const today = startOfDay(now);
  let from = today, toExclusive = new Date(today.getTime() + DAY);
  if (filters.period === "7d") from = new Date(today.getTime() - 6 * DAY);
  else if (filters.period === "30d") from = new Date(today.getTime() - 29 * DAY);
  else if (filters.period === "month") { from = new Date(now.getFullYear(), now.getMonth(), 1); toExclusive = new Date(now.getFullYear(), now.getMonth() + 1, 1); }
  else if (filters.period === "quarter") { const q = Math.floor(now.getMonth() / 3); from = new Date(now.getFullYear(), q * 3, 1); toExclusive = new Date(now.getFullYear(), q * 3 + 3, 1); }
  else if (filters.period === "year") { from = new Date(now.getFullYear(), 0, 1); toExclusive = new Date(now.getFullYear() + 1, 0, 1); }
  else if (filters.period === "custom") {
    const f = filters.customFrom ? new Date(`${filters.customFrom}T00:00:00`) : null;
    const t = filters.customTo ? new Date(`${filters.customTo}T00:00:00`) : null;
    if (!f || !t || Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || t < f) {
      return { from: today, toExclusive, label: "Khoảng tùy chọn chưa hợp lệ", valid: false, error: "Vui lòng chọn ngày bắt đầu và ngày kết thúc hợp lệ (kết thúc không trước bắt đầu)." };
    }
    from = f; toExclusive = new Date(t.getTime() + DAY);
  }
  const toInclusive = new Date(toExclusive.getTime() - DAY);
  const label = filters.period === "today"
    ? `Hôm nay (${dateLabel(from)})`
    : `${REPORT_PERIOD_LABELS[filters.period]} (${dateLabel(from)} – ${dateLabel(toInclusive)})`;
  return { from, toExclusive, label, valid: true };
}
/** Server analytics chỉ nhận today/7d/30d/all; kỳ dài hơn lấy "all" rồi lọc theo ngày ở client. */
export const analyticsRangeForPeriod = (preset: ReportPeriodPreset): "today" | "7d" | "30d" | "all" =>
  preset === "today" || preset === "7d" || preset === "30d" ? preset : "all";

export const finiteReportNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
export const formatReportValue = (value: number | null | undefined, suffix = ""): string => {
  const n = finiteReportNumber(value);
  if (n === null) return "Chưa có dữ liệu";
  if (suffix === "%") return formatViPercent(n, 1);
  const text = formatViNumber(n, Number.isInteger(n) ? 0 : 1);
  return suffix ? `${text}${suffix}` : text;
};
export const safeReportDateLabel = (value: unknown): string => {
  if (!value) return "Chưa ghi thời gian";
  return formatViDateTime(value, "Chưa ghi thời gian");
};
const parseDate = (value: unknown): Date | null => {
  if (!value) return null;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
};
const round1 = (n: number) => Math.round(n * 10) / 10;
const rawAvg = (values: number[]): number | null => values.length ? values.reduce((s, v) => s + v, 0) / values.length : null;
const avg = (values: number[]): number | null => { const r = rawAvg(values); return r === null ? null : round1(r); };
const rate = (num: number, den: number): number | null => den > 0 ? round1(num / den * 100) : null;
const dedupeById = <T extends Record<string, any>>(rows: T[] = []): T[] => {
  const seen = new Set<string>();
  return rows.filter(row => {
    const id = String(row?.id || row?.eventId || "");
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id); return true;
  });
};
const STATUS_VN: Record<string, string> = {
  draft: "Đang soạn thảo", registered: "Đã đăng ký", approved: "Đã phê duyệt", active: "Đang thực hiện",
  closed: "Đã đóng", submitted: "Đã trình thông qua", published: "Đã phát hành", retired: "Đã lưu trữ",
  open: "Đang mở", locked: "Đã khóa kỳ", prepared: "Đã chuẩn bị", assigned: "Đã giao",
  in_progress: "Đang thực hiện", completed: "Đã hoàn thành", planned: "Đã lên kế hoạch", retest: "Kiểm tra lại",
  not_started: "Chưa bắt đầu", overdue: "Quá hạn", exempt: "Được miễn", deferred: "Được hoãn", equivalent: "Hoàn thành tương đương",
  present: "Có mặt", absent: "Vắng", excused: "Có phép", pending: "Chưa điểm danh",
  baseline: "Đo ban đầu", follow_up: "Đo sau", recorded: "Đã ghi nhận"
};
const statusVn = (v: unknown) => STATUS_VN[String(v || "")] || "Chưa xác định";
const REMEDIATION_STATUS_VN: Record<string, string> = { planned: "Đã lập kế hoạch", in_progress: "Đang bồi dưỡng", retest: "Chờ kiểm tra lại", completed: "Đã hoàn thành" };
const remediationStatusVn = (v: unknown) => REMEDIATION_STATUS_VN[String(v || "")] || statusVn(v);

export function buildUnifiedReport(input: ReportInput): UnifiedReport {
  const now = input.now || new Date();
  const filters = input.filters;
  const period = resolveReportPeriod(filters, now);
  const inPeriod = (value: unknown): boolean => {
    const d = parseDate(value);
    return Boolean(d && d >= period.from && d < period.toExclusive);
  };
  const users = dedupeById(input.users || []);
  const directory = new Map<string, any>();
  users.forEach(u => [u.id, u.username, u.email].forEach(k => { if (k) directory.set(String(k), u); }));
  const userVillageId = (u: any): string => resolveVillage(u?.villageId || u?.village).village?.id || "";
  const userCategory = (u: any): string => normalizeMilitiaCategory(u?.militiaCategory) || "";
  // Phạm vi báo cáo là Ban CHQS xã Yên Thế: người có thôn/bản hoặc đối tượng
  // lực lượng thuộc phạm vi; cán bộ các phòng cấp trên không đưa vào báo cáo.
  const inUnitScope = isReportUnitScopeUser;
  // Quân số hiện tại: một định nghĩa duy nhất với màn hình Người học/
  // Quản lý lực lượng — hồ sơ lực lượng thuộc Ban CHQS xã Yên Thế
  // (isMilitiaPerson: có thôn/bản hoặc nhóm lực lượng + đúng đơn vị),
  // khử trùng theo tài khoản, gồm đang phục vụ + tạm vắng, loại đã ra
  // khỏi lực lượng. Tài khoản quản lý/không có hồ sơ lực lượng không
  // cộng vào quân số; lịch sử kết quả người ra khỏi lực lượng vẫn tính
  // ở các mục kiểm tra/thi thử bên dưới.
  const militiaPeople = (() => {
    const seen = new Set<string>();
    return users.filter(u => {
      const key = String(u?.username || u?.id || "").toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return isMilitiaPerson(u);
    });
  })();
  const scopeUsers = militiaPeople.filter(u => normalizeForceStatus(u.forceStatus) !== "left_force");
  const matchVillageCategory = (villageId: string, category: string): boolean =>
    (!filters.villageId || villageId === filters.villageId) &&
    (!filters.category || category === filters.category);
  /** Người học có thuộc bộ lọc thôn/đối tượng không; không rõ người => không tính vào báo cáo đơn vị. */
  const learnerInScope = (learnerId: unknown, recordVillage?: unknown, recordCategory?: unknown, record?: any): any | null => {
    const user = directory.get(String(learnerId || ""));
    const leftForce = isLeftForceRecord(record) || isLeftForceRecord(user);
    if (user) {
      if (!inUnitScope(user) && !leftForce) return null;
      if (leftForce && !inUnitScope(user)) {
        const unit = canonicalUnitName(record?.unit || record?.userUnit);
        if (unit && unit !== REPORT_UNIT_NAME) return null;
      }
      // Lọc thôn/đối tượng: dùng thông tin lịch sử trên hồ sơ/bản ghi;
      // không xác định được thì không gán vào thôn/đối tượng nào.
      const villageId = userVillageId(user) || resolveVillage(recordVillage).village?.id || "";
      const category = userCategory(user) || normalizeMilitiaCategory(recordCategory) || "";
      if ((filters.villageId && !villageId) || (filters.category && !category)) return null;
      return matchVillageCategory(villageId, category) ? user : null;
    }
    const villageId = resolveVillage(recordVillage).village?.id || "";
    const category = normalizeMilitiaCategory(recordCategory) || "";
    if ((filters.villageId && !villageId) || (filters.category && !category)) return null;
    if (!villageId && !category) {
      // Lịch sử người đã ra khỏi lực lượng không còn trong danh bạ và
      // bản ghi không ghi thôn/đối tượng: vẫn giữ trong tổng kỳ/phạm vi
      // (backend Admin đã giới hạn phạm vi), không tính quân số hiện tại.
      if (!leftForce) return null;
      const unit = canonicalUnitName(record?.unit || record?.userUnit);
      if (unit && unit !== REPORT_UNIT_NAME) return null;
      return { id: String(learnerId || ""), villageId: "", militiaCategory: "", forceStatus: "left_force" };
    }
    return matchVillageCategory(villageId, category)
      ? { id: String(learnerId || ""), villageId, militiaCategory: category, ...(leftForce ? { forceStatus: "left_force" } : {}) }
      : null;
  };
  const villageNameOf = (user: any, fallback?: unknown): string =>
    resolveVillage(user?.villageId || user?.village || fallback).village?.name || "Chưa xác định thôn/bản";
  const categoryLabelOf = (user: any, fallback?: unknown): string => {
    const code = normalizeMilitiaCategory(user?.militiaCategory || fallback);
    return code ? militiaCategoryLabel(code) : "Chưa xác định đối tượng";
  };

  const quality = dedupeById((input.qualityRecords || []).filter(r => !r.deletedAt));
  const lessons = quality.filter(r => r.type === "lesson");
  const selectedLesson = lessons.find(r => r.id === filters.lessonId);
  const selectedTopic = (input.topics || []).find((t: any) => t.id === filters.lessonId);
  const normTitle = (v: unknown) => String(v || "").trim().toLocaleLowerCase("vi").replace(/\s+/g, " ");
  const selectedTitle = normTitle(selectedLesson?.payload?.title || selectedTopic?.title);
  // A published lesson record and its material topic are different IDs for
  // the same lesson; analytics/reflection evidence carries the material ID.
  // Alias by exact title (topics + reflection topicTitle) so the lesson
  // filter does not silently return 0 for evidence that exists.
  const lessonIds = new Set<string>([String(filters.lessonId || ""), String(selectedLesson?.payload?.topicId || "")].filter(Boolean));
  if (selectedTitle) {
    (input.topics || []).forEach((t: any) => { if (normTitle(t.title) === selectedTitle) lessonIds.add(String(t.id)); });
    quality.forEach(r => { if (normTitle(r.payload?.topicTitle) === selectedTitle && r.payload?.topicId) lessonIds.add(String(r.payload.topicId)); });
    lessons.forEach(r => { if (normTitle(r.payload?.title) === selectedTitle) { lessonIds.add(String(r.id)); if (r.payload?.topicId) lessonIds.add(String(r.payload.topicId)); } });
  }
  const matchPlan = (planId: unknown): boolean => !filters.planId || String(planId || "") === filters.planId;
  const matchLesson = (...ids: unknown[]): boolean => !filters.lessonId || ids.some(id => lessonIds.has(String(id || "")));
  const selectedExamAliases = new Set<string>(filters.examId ? [String(filters.examId)] : []);
  if (filters.examId) (input.exams || []).forEach((e: any) => {
    const keys = [e?.id, e?.bankId].filter(k => k !== null && k !== undefined && String(k) !== "").map(String);
    if (keys.includes(String(filters.examId))) keys.forEach(k => selectedExamAliases.add(k));
  });
  const matchExam = (examId: unknown): boolean => !filters.examId || selectedExamAliases.has(String(examId || ""));
  const noLinkNote = (what: string) => `Bộ lọc ${what} không có liên kết với mục này nên không hiển thị số liệu không liên quan.`;

  const sourceState = (key: keyof NonNullable<ReportInput["sources"]>): ReportSection["state"] => {
    const s = input.sources?.[key];
    if (!s || s.state === "ok") return "ok";
    return s.state;
  };
  const section = (
    id: ReportSection["id"], title: string, source: keyof NonNullable<ReportInput["sources"]>,
    hasData: boolean, metrics: ReportMetric[], headers: string[], rows: string[][], note?: string
  ): ReportSection => {
    const st = sourceState(source);
    if (st !== "ok") {
      return { id, title, state: st, note: input.sources?.[source]?.message || (st === "error" ? "Chưa tải được dữ liệu từ máy chủ. Đây là lỗi tải, không phải số liệu bằng 0." : "Nguồn dữ liệu chưa sẵn sàng."), metrics: metrics.map(m => ({ ...m, value: null })), headers, rows: [] };
    }
    return { id, title, state: hasData ? "ok" : "empty", note: note || (hasData ? undefined : "Chưa có dữ liệu trong kỳ và phạm vi đã chọn."), metrics, headers, rows };
  };

  // --- Hoạt động học tập (cùng tập sự kiện máy chủ với Tổng quan/Chất lượng) ---
  const events = dedupeById(input.analyticsEvents || [])
    .filter(e => inPeriod(e.createdAt))
    .filter(e => learnerInScope(e.userId || e.username, undefined, undefined) || (!filters.villageId && !filters.category && canonicalUnitName(e.unit) === REPORT_UNIT_NAME))
    // Lesson filter applies to activity metrics too (BUG-07: 4 stayed 4).
    .filter(e => !filters.lessonId || !["MARK_COMPLETE","QUIZ_SUBMIT","OPEN_TOPIC","READ_PROGRESS"].includes(e.eventType) || matchLesson(e.resourceId));
  const uniqueCompletions = new Map<string, any>();
  events.filter(e => e.eventType === "MARK_COMPLETE").forEach(e => {
    const key = `${e.userId || e.username || ""}:${e.resourceId || ""}`;
    if (!uniqueCompletions.has(key)) uniqueCompletions.set(key, e);
  });
  const distinctPeople = (rows: any[]) => new Set(rows.map(e => String(e.userId || e.username || "")).filter(Boolean)).size;
  const loginEvents = events.filter(e => e.eventType === "LOGIN");
  const learningEvents = events.filter(e => ["OPEN_TOPIC", "READ_PROGRESS", "MARK_COMPLETE", "QUIZ_SUBMIT"].includes(e.eventType));
  const activityState = sourceState("analytics") !== "ok" ? sourceState("analytics") : events.length ? "ok" : "empty";
  const activity: ReportMetric[] = [
    // Nguồn hoạt động lỗi: 3 chỉ số để trống (không phải 0) và chi tiết
    // ghi rõ lỗi tải, không hiện "0 lượt" gây hiểu nhầm thiếu số thật.
    { label: "Người đã đăng nhập", value: activityState === "ok" ? distinctPeople(loginEvents) : activityState === "empty" ? 0 : null, detail: activityState === "ok" || activityState === "empty" ? `${loginEvents.length} lượt đăng nhập` : "Chưa tải được hoạt động học tập từ máy chủ" },
    { label: "Người có hoạt động học", value: activityState === "ok" ? distinctPeople(learningEvents) : activityState === "empty" ? 0 : null, detail: activityState === "ok" || activityState === "empty" ? undefined : "Chưa tải được hoạt động học tập từ máy chủ" },
    { label: "Cặp người học–bài đã hoàn thành (duy nhất)", value: activityState === "ok" ? uniqueCompletions.size : activityState === "empty" ? 0 : null, detail: activityState === "ok" || activityState === "empty" ? `${events.filter(e => e.eventType === "MARK_COMPLETE").length} sự kiện ghi nhận trong kỳ/phạm vi đã chọn; đây là số cặp người học–bài, không phải số bài giảng/chuyên đề` : "Chưa tải được hoạt động học tập từ máy chủ" },
    { label: "Quân số hiện tại thuộc phạm vi lọc", value: scopeUsers.filter(u => matchVillageCategory(userVillageId(u), userCategory(u))).length,
      detail: `Đang phục vụ ${scopeUsers.filter(u => matchVillageCategory(userVillageId(u), userCategory(u)) && normalizeForceStatus(u.forceStatus) === "active").length} · tạm vắng ${scopeUsers.filter(u => matchVillageCategory(userVillageId(u), userCategory(u)) && normalizeForceStatus(u.forceStatus) === "temporarily_absent").length}; đã ra khỏi lực lượng ${militiaPeople.filter(u => matchVillageCategory(userVillageId(u), userCategory(u)) && normalizeForceStatus(u.forceStatus) === "left_force").length} không tính vào quân số hiện tại (lịch sử kết quả vẫn giữ)` }
  ];

  // --- Kế hoạch ---
  const plans = quality.filter(r => r.type === "plan" && matchPlan(r.id) && !filters.examId && matchLesson(r.payload?.lessonId, r.payload?.topicId))
    .filter(r => {
      const start = parseDate(r.payload?.startsAt) || parseDate(r.createdAt);
      const end = parseDate(r.payload?.endsAt) || start;
      return Boolean(start && end && start < period.toExclusive && end >= period.from);
    });
  const planLessons = lessons.filter(r => plans.some(p => p.id === r.payload?.planId));
  const planSection = section("plan", REPORT_KIND_LABELS.plan, "quality", plans.length > 0, [
    { label: "Kế hoạch trong kỳ", value: plans.length },
    { label: "Đã phê duyệt / đang thực hiện", value: plans.filter(r => ["approved", "active"].includes(r.status)).length },
    { label: "Đã đóng", value: plans.filter(r => r.status === "closed").length },
    { label: "Bài giảng thuộc kế hoạch trong kỳ", value: planLessons.length, detail: "Chỉ bài giảng gắn với kế hoạch trong kỳ/phạm vi đã chọn; không phải tổng bản ghi bài giảng trong kỳ" }
  ], ["Kế hoạch", "Trạng thái", "Thời gian", "Bài giảng"], plans.map(p => [
    String(p.payload?.title || "Kế hoạch chưa ghi tên"), statusVn(p.status),
    `${safeReportDateLabel(p.payload?.startsAt || p.createdAt)} – ${safeReportDateLabel(p.payload?.endsAt)}`,
    String(lessons.filter(r => r.payload?.planId === p.id).length)
  ]), filters.examId ? noLinkNote("kỳ kiểm tra") : undefined);

  // --- Nhiệm vụ học tập ---
  const assignments = dedupeById(input.assignmentItems || [])
    .filter(a => inPeriod(a.effectiveDeadline || a.deadline || a.createdAt))
    .filter(a => matchLesson(a.topicId) && matchPlan(a.planId) && !filters.examId)
    .map(a => ({ item: a, user: learnerInScope(a.assignedToUserId, a.assignedVillageId, a.assignedMilitiaCategory) }))
    .filter(x => x.user);
  const dueMandatory = assignments.filter(({ item }) => item.required && item.participantStatus !== "exempt" &&
    parseDate(item.effectiveDeadline || item.deadline) && (parseDate(item.effectiveDeadline || item.deadline) as Date) < period.toExclusive &&
    (parseDate(item.effectiveDeadline || item.deadline) as Date) <= now);
  const dueDone = dueMandatory.filter(({ item }) => ["completed", "equivalent"].includes(item.participantStatus)).length;
  const dueMandatorySet = new Set(dueMandatory.map(x => x.item));
  const taskGroups = new Map<string, { village: string; category: string; total: number; due: number; done: number; overdue: number }>();
  assignments.forEach(({ item, user }) => {
    const village = villageNameOf(user, item.assignedVillageId), category = categoryLabelOf(user, item.assignedMilitiaCategory);
    const key = `${village}|${category}`;
    const g = taskGroups.get(key) || { village, category, total: 0, due: 0, done: 0, overdue: 0 };
    g.total++;
    if (dueMandatorySet.has(item)) { g.due++; if (["completed", "equivalent"].includes(item.participantStatus)) g.done++; }
    if (item.participantStatus === "overdue") g.overdue++;
    taskGroups.set(key, g);
  });
  const taskSection = section("task", REPORT_KIND_LABELS.task, "assignments", assignments.length > 0, [
    { label: "Nhiệm vụ trong kỳ", value: assignments.length },
    { label: "Hoàn thành nhiệm vụ bắt buộc đến hạn", value: rate(dueDone, dueMandatory.length), suffix: "%", detail: `${dueDone}/${dueMandatory.length} nhiệm vụ` },
    { label: "Quá hạn", value: assignments.filter(({ item }) => item.participantStatus === "overdue").length },
    { label: "Chưa hoàn thành", value: assignments.filter(({ item }) => ["not_started", "in_progress", "overdue"].includes(item.participantStatus)).length },
    { label: "Miễn / hoãn", value: assignments.filter(({ item }) => ["exempt", "deferred"].includes(item.participantStatus)).length }
  ], ["Thôn/bản", "Đối tượng", "Tổng nhiệm vụ", "Đến hạn bắt buộc", "Đã hoàn thành", "Quá hạn"],
    Array.from(taskGroups.values()).sort((a, b) => a.village.localeCompare(b.village, "vi"))
      .map(g => [g.village, g.category, String(g.total), String(g.due), String(g.done), String(g.overdue)]),
    filters.examId ? noLinkNote("kỳ kiểm tra") : undefined);

  // --- Ôn tập / thi thử (tách khỏi kiểm tra chính thức) ---
  const practiceAgg = aggregatePracticeEvents(events.filter(e => matchLesson(e.resourceId) && matchPlan(e.planId) && !filters.examId));
  const practiceEvents = practiceAgg.events;
  const practiceSubmitted = practiceAgg.submittedEvents;
  const practiceScores = practiceEvents.map(e => Number(e.score));
  const attempts = dedupeAttempts(input.assessmentAttempts || [])
    .filter(a => inPeriod(a.submittedAt || a.startedAt || a.createdAt))
    .filter(a => ["submitted", "graded", "reviewed"].includes(String(a.status || "submitted")))
    // Chờ máy chủ xác nhận (gradedByBackend=false) không vào số chính thức.
    .filter(a => a.gradedByBackend !== false)
    .map(a => ({ item: a, user: learnerInScope(a.userId || a.learnerId, a.villageId, a.militiaCategory, a), score: attemptScore(a) }))
    .filter(x => x.user && x.score !== null);
  // Cùng bộ chọn loại với Kiểm tra/Chất lượng/Hồ sơ: kỳ đã biết quyết định,
  // không rõ loại thì không tính vào sổ chính thức hay thi thử.
  const examById = new Map<string, any>();
  (input.exams || []).forEach((e: any) => [e?.id, e?.bankId].forEach(k => { if (k) examById.set(String(k), e); }));
  const examTypeOf = (a: any): string => resolveAttemptKind(a, input.exams || []) || "unknown";
  const mockAttempts = attempts.filter(({ item }) => examTypeOf(item) === "mock" && matchExam(item.examId) && matchLesson(item.topicId, ...(examById.get(String(item.examId))?.topicIds || [])) && matchPlan(item.planId));
  const practiceGroups = new Map<string, { village: string; turns: number; people: Set<string>; scores: number[] }>();
  practiceSubmitted.forEach(e => {
    const user = learnerInScope(e.userId || e.username);
    const village = villageNameOf(user);
    const g = practiceGroups.get(village) || { village, turns: 0, people: new Set<string>(), scores: [] };
    g.turns++; if (e.userId || e.username) g.people.add(String(e.userId || e.username));
    const s = finiteReportNumber(e.score); if (s !== null && s >= 0 && s <= 10) g.scores.push(s);
    practiceGroups.set(village, g);
  });
  // Nhãn kỳ/phạm vi/loại lượt ngay tại chỉ số để đối chiếu cùng kỳ,
  // cùng phạm vi với Kiểm tra/Chất lượng/Hồ sơ; giới hạn bản ghi đã
  // tải phải hiện tại chỉ số, không để số sai âm thầm.
  const practiceScopeLabel = `${period.label} · phạm vi ${filters.unitName === "__all__" ? "tất cả đơn vị được cấp quyền" : REPORT_UNIT_NAME}${filters.villageId ? ` · thôn/bản đã chọn` : " · tất cả thôn/bản"}${filters.category ? " · đối tượng đã chọn" : " · tất cả đối tượng"}${filters.examId ? " · theo kỳ kiểm tra đã chọn" : ""}`;
  const analyticsTruncated = Boolean(input.sources?.analytics?.truncated);
  const officialTruncated = Boolean(input.sources?.official?.truncated);
  const truncatedNote = analyticsTruncated
    ? " Nguồn ôn tập đã chạm giới hạn bản ghi máy chủ trả về (500 sự kiện đã tải): số ôn tập dưới đây là tối thiểu trong kỳ, có thể chưa gồm bản ghi cũ hơn — không dùng như tổng đầy đủ."
    : "";
  const practiceSection = section("practice", REPORT_KIND_LABELS.practice, "analytics",
    practiceSubmitted.length > 0 || mockAttempts.length > 0, [
      { label: "Lượt nộp ôn tập", value: practiceAgg.submittedCount, detail: `${practiceScopeLabel}; loại lượt: ôn tập (QUIZ_SUBMIT). Trong đó ${practiceAgg.scoredCount} lượt có điểm, ${practiceAgg.submittedCount - practiceAgg.scoredCount} lượt chưa/không có điểm${analyticsTruncated ? "; tối thiểu do giới hạn bản ghi đã tải" : ""}` },
      { label: "Lượt ôn tập có điểm", value: practiceAgg.scoredCount, detail: practiceScopeLabel },
      { label: "Người tham gia ôn tập", value: distinctPeople(practiceSubmitted), detail: practiceScopeLabel },
      { label: "Điểm ôn tập trung bình", value: practiceAgg.average, detail: `${practiceScores.length ? `Từ ${practiceScores.length} lượt có điểm` : "Chưa có lượt ôn tập có điểm"} · ${practiceScopeLabel}${analyticsTruncated ? " · TB trên bản ghi đã tải, chưa đầy đủ" : ""}` },
      { label: "Lượt thi thử", value: mockAttempts.length, detail: `${practiceScopeLabel}; loại lượt: thi thử (tách riêng, không vào sổ chính thức)${officialTruncated ? "; nguồn kết quả chạm giới hạn bản ghi đã tải, số là tối thiểu" : ""}` },
      { label: "Điểm thi thử trung bình", value: avg(mockAttempts.map(x => x.score as number)), detail: practiceScopeLabel }
    ], ["Thôn/bản", "Lượt nộp ôn tập", "Số người", "Điểm ôn tập TB (lượt có điểm)"],
    Array.from(practiceGroups.values()).sort((a, b) => a.village.localeCompare(b.village, "vi"))
      .map(g => [g.village, String(g.turns), String(g.people.size), formatReportValue(avg(g.scores))]),
    `Ôn tập và thi thử chỉ để luyện tập, không cộng vào kết quả kiểm tra chính thức. Kỳ/phạm vi: ${practiceScopeLabel}.${truncatedNote}`);
  if (sourceState("official") !== "ok") {
    // Lượt thi thử lấy từ nguồn kết quả kiểm tra: nguồn lỗi => chưa có số,
    // không hiển thị 0 lượt thi thử.
    practiceSection.metrics = practiceSection.metrics.map(m =>
      m.label.includes("thi thử") ? { ...m, value: null, detail: "Chưa tải được kết quả kiểm tra từ máy chủ" } : m);
    if (sourceState("analytics") === "ok") {
      practiceSection.state = practiceSubmitted.length ? "ok" : "error";
      practiceSection.note = "Chưa tải được kết quả thi thử từ máy chủ. Đây là lỗi tải, không phải 0 lượt thi thử.";
    }
  } else if (sourceState("analytics") !== "ok") {
    // Nguồn ôn tập lỗi nhưng thi thử đã tải: giữ số thi thử thật.
    practiceSection.metrics = practiceSection.metrics.map(m =>
      m.label === "Lượt thi thử" ? { ...m, value: mockAttempts.length }
      : m.label === "Điểm thi thử trung bình" ? { ...m, value: avg(mockAttempts.map(x => x.score as number)) }
      : { ...m, value: null });
  }

  // --- Kiểm tra chính thức + phân loại ---
  const officialAttempts = attempts.filter(({ item }) => examTypeOf(item) === "official" && matchExam(item.examId) && matchLesson(item.topicId, ...(examById.get(String(item.examId))?.topicIds || [])) && matchPlan(item.planId));
  const officialPassed = officialAttempts.filter(({ score }) => isOfficialPass(score as number)).length;
  const officialByExam = new Map<string, { title: string; turns: number; people: Set<string>; scores: number[]; passed: number }>();
  officialAttempts.forEach(({ item, score }) => {
    const title = String(examById.get(String(item.examId))?.title || item.examTitle || "Kỳ kiểm tra chính thức");
    const g = officialByExam.get(title) || { title, turns: 0, people: new Set<string>(), scores: [], passed: 0 };
    g.turns++; g.people.add(String(item.userId || item.learnerId)); g.scores.push(score as number);
    if (isOfficialPass(score as number)) g.passed++;
    officialByExam.set(title, g);
  });
  const retakeAttempts = officialAttempts.filter(({ item }) =>
    item.kind === "retake" || item.baselineAttemptId);
  const leftForceOfficial = officialAttempts.filter(({ item, user }) =>
    isLeftForceRecord(item) || isLeftForceRecord(user));
  const officialSection = section("official", REPORT_KIND_LABELS.official, "official", officialAttempts.length > 0, [
    { label: "Lượt kiểm tra chính thức", value: officialAttempts.length, detail: `${officialAttempts.length - retakeAttempts.length} lượt gốc + ${retakeAttempts.length} lượt kiểm tra lại = ${officialAttempts.length} lượt trong kỳ/phạm vi đã chọn; kết quả gốc giữ nguyên, lượt kiểm tra lại là lượt riêng đã liên kết. Lịch sử người đã ra khỏi lực lượng: ${leftForceOfficial.length} lượt, không tính vào quân số hiện tại` },
    { label: "Số người kiểm tra", value: new Set(officialAttempts.map(({ item }) => String(item.userId || item.learnerId))).size },
    { label: "Điểm chính thức trung bình", value: avg(officialAttempts.map(x => x.score as number)) },
    { label: "Tỷ lệ đạt", value: rate(officialPassed, officialAttempts.length), suffix: "%", detail: `${officialPassed}/${officialAttempts.length} lượt đạt từ 5 điểm` }
  ], ["Kỳ kiểm tra", "Lượt", "Số người", "Điểm TB", "Đạt"],
    Array.from(officialByExam.values()).map(g => [g.title, String(g.turns), String(g.people.size), formatReportValue(avg(g.scores)), `${g.passed}/${g.turns}`]));
  const classifications = ["Giỏi", "Khá", "Đạt", "Không đạt"] as const;
  const classificationCounts = classifications.map(label => ({
    label, count: officialAttempts.filter(({ score }) => classifyOfficialScore(score as number) === label).length
  }));
  const classificationSection = section("classification", REPORT_KIND_LABELS.classification, "official", officialAttempts.length > 0,
    classificationCounts.map(c => ({ label: c.label, value: c.count, detail: officialAttempts.length ? `${formatReportValue(rate(c.count, officialAttempts.length), "%")} trong ${officialAttempts.length} lượt` : undefined })),
    ["Phân loại", "Số lượt", "Tỷ lệ"],
    classificationCounts.map(c => [c.label, String(c.count), formatReportValue(rate(c.count, officialAttempts.length), "%")]),
    "Phân loại theo điểm kiểm tra chính thức: Giỏi từ 8, Khá từ 6,6, Đạt từ 5, dưới 5 là Không đạt.");

  // --- Ôn tập củng cố ---
  const remediation = quality.filter(r => r.type === "remediation" && (inPeriod(r.createdAt) || inPeriod(r.payload?.dueDate)))
    .filter(r => matchLesson(r.payload?.topicId) && matchPlan(r.payload?.planId) && !filters.examId)
    .map(r => ({ record: r, user: learnerInScope(r.learnerId || r.payload?.learnerId, r.villageId, r.militiaCategory) }))
    .filter(x => x.user);
  const allAttemptsRaw = dedupeAttemptsByIdentity(input.assessmentAttempts || []);
  const allLinkedAssignments = dedupeRemediationRows((input.assignmentItems || []).filter((a:any)=>isRemediationAssignment(a)));
  const linkedRemediation = allLinkedAssignments.filter((a:any)=>matchLesson(a.topicId)&&matchPlan(a.planId)&&!filters.examId)
    .map((a:any)=>({assignment:a,user:learnerInScope(a.assignedToUserId||a.userId||a.learnerId,a.villageId,a.militiaCategory)}))
    .filter((x:any)=>x.user && (inPeriod(x.assignment.createdAt)||inPeriod(x.assignment.deadline)||allAttemptsRaw.some((t:any)=>t.remediationAssignmentId===x.assignment.id&&inPeriod(t.submittedAt||t.startedAt))))
    .map(({assignment,user}:any)=>{const outcome=resolveRemediationOutcome({status:assignment.participantStatus||assignment.status,learnerId:String(user.id),sourceAttemptId:assignment.sourceAttemptId,assignmentId:assignment.id,attempts:allAttemptsRaw});return{assignment,user,outcome,beforeScore:outcome.beforeScore??null,afterScore:outcome.afterScore??null,delta:outcome.delta??null};});
  // A quality plan and its review assignment are one row (matched by
  // assignment id OR learner+topic+source), even when period filters keep
  // only one side in scope; duplicate plans collapse the same way.
  const linkedKeys=new Set(allLinkedAssignments.flatMap((a:any)=>remediationLinkKeys(a)));
  const qualityOnly=dedupeRemediationRows(remediation.filter(({record}:any)=>!remediationLinkKeys(record).some(k=>linkedKeys.has(k)))
    .map(({record,user}:any)=>({id:record.id,record,user,payload:record.payload,learnerId:record.learnerId})))
    .map(({record,user}:any)=>{const outcome=resolveRemediationOutcome({status:record.status,learnerId:String(user.id),sourceAttemptId:record.payload?.sourceAttemptId,baselineAttemptId:record.payload?.baselineAttemptId,reviewAssignmentId:record.payload?.reviewAssignmentId,baselineScore:record.payload?.baselineScore,afterScore:record.payload?.afterScore,retestAttemptId:record.payload?.retestAttemptId,attempts:allAttemptsRaw});return{record,user,outcome,beforeScore:outcome.beforeScore??null,afterScore:outcome.afterScore??null,delta:outcome.delta??null};});
  // Trạng thái/điểm/chênh lệch một nguồn resolveRemediationOutcome với Hồ
  // sơ/Chất lượng; CSV xuất từ chính các hàng/metrics này nên luôn khớp.
  const remediationOutcomes=[...linkedRemediation,...qualityOnly];
  const remediationRows=[
    ...linkedRemediation.map((x:any)=>[String(x.user.fullName||"Người học"),villageNameOf(x.user,x.assignment.villageId),String(x.assignment.topicTitle||x.assignment.title||"Ôn tập củng cố"),remediationStatusVn(x.outcome.status),safeReportDateLabel(x.assignment.deadline),x.beforeScore===null?"Chưa có":formatReportValue(x.beforeScore),x.afterScore===null?"Chưa có lượt kiểm tra lại":formatReportValue(x.afterScore),x.delta===null?"":`${x.delta>0?"+":""}${formatReportValue(x.delta)}`]),
    ...qualityOnly.map((x:any)=>[String(x.user.fullName||x.record.payload?.learnerName||"Người học"),villageNameOf(x.user,x.record.villageId),String(x.record.payload?.topicTitle||x.record.payload?.action||"Ôn tập củng cố"),remediationStatusVn(x.outcome.status),safeReportDateLabel(x.record.payload?.dueDate),x.beforeScore===null?"Chưa có":formatReportValue(x.beforeScore),x.afterScore===null?"Chưa có lượt kiểm tra lại":formatReportValue(x.afterScore),x.delta===null?"":`${x.delta>0?"+":""}${formatReportValue(x.delta)}`])
  ];
  const deltas=remediationOutcomes.map((x:any)=>x.delta).filter((v:any)=>v!==null);
  const remediationTotal=linkedRemediation.length+qualityOnly.length;
  const remediationSection = section("remediation", REPORT_KIND_LABELS.remediation, "quality", remediationTotal > 0, [
    { label: "Kế hoạch củng cố", value: remediationTotal },
    { label: "Đã kiểm tra lại", value: remediationOutcomes.filter((x:any)=>x.afterScore!==null).length },
    { label: "Chênh lệch trung bình", value: deltas.length?deltas.reduce((a:number,b:number)=>a+b,0)/deltas.length:null, detail: deltas.length?`Từ ${deltas.length} cặp trước/sau`:"Chưa có cặp trước/sau" },
    { label: "Đã hoàn thành", value: remediationOutcomes.filter((x:any)=>x.outcome.status==="completed").length }
  ], ["Người học", "Thôn/bản", "Nội dung củng cố", "Trạng thái", "Hạn", "Điểm trước", "Điểm kiểm tra lại", "Chênh lệch"],
    remediationRows.slice(0,100), remediationRows.length>100?`Chỉ hiển thị/xuất 100/${remediationRows.length} bản ghi đầu tiên.`:"Điểm trước là lượt gốc, điểm kiểm tra lại là lượt riêng đã liên kết; kết quả gốc không bị ghi đè.");
  if (sourceState("official") !== "ok") {
    remediationSection.metrics = remediationSection.metrics.map(m =>
      ["Đã kiểm tra lại", "Chênh lệch trung bình"].includes(m.label)
        ? { ...m, value: null, detail: "Chưa tải được kết quả kiểm tra từ máy chủ" } : m);
  }
  // --- Học tập trung ---
  const sessions = dedupeById(input.centralizedSessions || [])
    .filter(s => inPeriod(s.startsAt || s.createdAt) && matchLesson(s.topicId) && matchPlan(s.planId) && !filters.examId)
    .map(s => ({
      session: s,
      participants: uniqueParticipants(dedupeById(s.participants || []).map((p:any)=>({sessionId:s.id,...p})))
        .map((p: any) => ({ item: p, user: learnerInScope(p.userId, p.villageId, p.militiaCategory) }))
        .filter((x: any) => x.user)
    }))
    .filter(({ session, participants }) => participants.length > 0 || (!filters.villageId && !filters.category && canonicalUnitName(session.unit || REPORT_UNIT_NAME) === REPORT_UNIT_NAME));
  // Actual-attendance standard: cancelled/not-yet-held sessions and their
  // personnel are excluded from every figure below (kept only as a count);
  // denominator = unique roster minus excused. See attendanceStats.
  const actualSessions = sessions.filter(({ session }) => isActualSession(session));
  const cancelledSessions = sessions.filter(({ session }) => session.status === "cancelled").length;
  const allParticipants = actualSessions.flatMap(s => s.participants);
  const att = attendanceStats(allParticipants.map(({ item }) => item));
  const centralizedSection = section("centralized", REPORT_KIND_LABELS.centralized, "centralized", sessions.length > 0, [
    { label: "Buổi học tập trung", value: actualSessions.length },
    ...(cancelledSessions ? [{ label: "Buổi đã hủy (không tính điểm danh)", value: cancelledSessions }] : []),
    { label: "Lượt người tham dự", value: att.participants },
    { label: "Có mặt", value: att.present },
    { label: "Vắng / có phép", value: att.absent + att.excused, detail: `Vắng ${att.absent}, có phép ${att.excused}` },
    { label: "Tỷ lệ có mặt", value: att.attendanceRate, suffix: "%", detail: `${att.attendanceNumerator}/${att.attendanceDenominator} quân số phải có mặt (trừ có phép)` },
    { label: "Hoàn thành buổi học", value: att.completed },
    { label: "Học bù hoàn thành", value: att.makeupCompleted, detail: `${att.makeupCompleted}/${att.makeupRequired} phải học bù${att.makeupRate === null ? "" : ` (${formatViPercent(att.makeupRate, 1)})`}` }
  ], ["Buổi học", "Thời gian", "Tham dự", "Có mặt", "Vắng/có phép", "Học bù (xong/phải bù)"],
    actualSessions.map(({ session, participants }) => {
      const sAtt = attendanceStats(participants.map(({ item }) => item));
      return [
        String(session.title || session.topicTitle || "Buổi học tập trung"), safeReportDateLabel(session.startsAt),
        String(sAtt.participants), String(sAtt.present), String(sAtt.absent + sAtt.excused),
        `${sAtt.makeupCompleted}/${sAtt.makeupRequired}`
      ];
    }), filters.examId ? noLinkNote("kỳ kiểm tra") : undefined);

  // --- Chất lượng bài giảng ---
  const lessonRecords = lessons.filter(r => (inPeriod(r.createdAt) || inPeriod(r.updatedAt)) && matchPlan(r.payload?.planId) && matchLesson(r.id, r.payload?.topicId) && !filters.examId);
  const interactiveSeen = new Set<string>();
  const interactiveAnswers = quality.filter(r => r.type === "interactive" && r.payload?.kind === "answer" && inPeriod(r.createdAt || r.payload?.answeredAt))
    .filter(r => learnerInScope(r.learnerId, r.villageId, r.militiaCategory))
    .sort((a, b) => String(a.payload?.answeredAt || a.createdAt).localeCompare(String(b.payload?.answeredAt || b.createdAt)))
    .filter(r => { const k = `${r.payload?.promptId}:${r.learnerId}`; return !interactiveSeen.has(k) && !!interactiveSeen.add(k); });
  const promptPhase = new Map(quality.filter(r => r.type === "interactive" && r.payload?.kind === "prompt").map(r => [r.id, String(r.payload?.phase || "")]));
  const phaseRate = (phase: string): { value: number | null; raw: number | null; detail: string } => {
    const rows = interactiveAnswers.filter(r => promptPhase.get(String(r.payload?.promptId || "")) === phase);
    // Correctness is revealed only after a launch closes; unrevealed answers
    // count as participation, never as wrong answers in the rate denominator.
    const revealed = rows.filter(r => r.payload?.correct === true || r.payload?.correct === false || ["true", "false"].includes(String(r.payload?.correct)));
    const correct = revealed.filter(r => r.payload?.correct === true || r.payload?.correct === "true").length;
    const raw = revealed.length ? correct / revealed.length * 100 : null;
    return { value: rate(correct, revealed.length), raw, detail: revealed.length ? `${correct}/${revealed.length} trả lời đúng` : rows.length ? `${rows.length} trả lời, chờ đóng để công bố kết quả` : "Chưa có trả lời ở giai đoạn này" };
  };
  const pre = phaseRate("pre"), post = phaseRate("post");
  const planTitleById = new Map(quality.filter(r => r.type === "plan").map(r => [String(r.id), String(r.payload?.title || "")]));
  const lessonSection = section("lesson_quality", REPORT_KIND_LABELS.lesson_quality, "quality",
    lessonRecords.length > 0 || interactiveAnswers.length > 0, [
      { label: "Bản ghi bài giảng tạo/cập nhật trong kỳ", value: lessonRecords.length, detail: "Gồm mọi trạng thái/phiên bản tạo hoặc cập nhật trong kỳ/phạm vi đã chọn; không phải số chuyên đề đang phát hành và không phải số bài giảng thuộc kế hoạch" },
      { label: "Đã phát hành (trong số bản ghi trên)", value: lessonRecords.filter(r => r.status === "published").length, detail: "Chỉ tính bản ghi bài giảng tạo/cập nhật trong kỳ có trạng thái đã phát hành" },
      { label: "Đang thẩm định / chờ phê duyệt", value: lessonRecords.filter(r => ["submitted", "approved"].includes(r.status)).length },
      { label: "Trả lời tương tác", value: interactiveAnswers.length },
      { label: "Đúng trước bài giảng", value: pre.value, suffix: "%", detail: pre.detail },
      { label: "Đúng sau bài giảng", value: post.value, suffix: "%", detail: post.detail },
      { label: "Chênh lệch sau – trước", value: pre.raw !== null && post.raw !== null ? round1(post.raw - pre.raw) : null, suffix: " điểm %" }
    ], ["Bài giảng", "Trạng thái", "Kế hoạch", "Cập nhật"],
    lessonRecords.map(r => [
      String(r.payload?.title || "Bài giảng chưa ghi tên"), statusVn(r.status),
      String(planTitleById.get(String(r.payload?.planId || "")) || "Chưa liên kết kế hoạch"),
      safeReportDateLabel(r.updatedAt || r.createdAt)
    ]), "Số liệu phản ánh bài giảng và trả lời của người học; không tự kết luận năng lực người giảng chỉ từ điểm người học.");

  // --- Hiệu quả giáo dục ---
  const effectiveness = quality.filter(r => r.type === "effectiveness" && (inPeriod(r.payload?.measuredAt) || inPeriod(r.createdAt)))
    .filter(r => matchPlan(r.payload?.planId) && matchLesson(r.payload?.topicId, r.payload?.lessonId) && !filters.examId);
  const effRawAvg = (phase: string, field: string) => rawAvg(effectiveness
    .filter(r => r.status === phase || r.payload?.phase === phase)
    .map(r => finiteReportNumber(r.payload?.[field])).filter((n): n is number => n !== null));
  const baseKnowledgeRaw = effRawAvg("baseline", "knowledgeScore"), followKnowledgeRaw = effRawAvg("follow_up", "knowledgeScore");
  const baseCompletionRaw = effRawAvg("baseline", "completionRate"), followCompletionRaw = effRawAvg("follow_up", "completionRate");
  const baseKnowledge = baseKnowledgeRaw === null ? null : round1(baseKnowledgeRaw);
  const followKnowledge = followKnowledgeRaw === null ? null : round1(followKnowledgeRaw);
  const effectivenessSection = section("effectiveness", REPORT_KIND_LABELS.effectiveness, "quality", effectiveness.length > 0, [
    { label: "Bản ghi đo hiệu quả", value: effectiveness.length },
    { label: "Đo ban đầu", value: effectiveness.filter(r => r.status === "baseline" || r.payload?.phase === "baseline").length },
    { label: "Đo sau", value: effectiveness.filter(r => r.status === "follow_up" || r.payload?.phase === "follow_up").length },
    { label: "Điểm nhận thức ban đầu", value: baseKnowledge },
    { label: "Điểm nhận thức đo sau", value: followKnowledge },
    { label: "Thay đổi điểm nhận thức", value: baseKnowledgeRaw !== null && followKnowledgeRaw !== null ? round1(followKnowledgeRaw - baseKnowledgeRaw) : null },
    { label: "Thay đổi tỷ lệ hoàn thành", value: baseCompletionRaw !== null && followCompletionRaw !== null ? round1(followCompletionRaw - baseCompletionRaw) : null, suffix: " điểm %" }
  ], ["Nhóm đo", "Giai đoạn", "Thời điểm đo", "Điểm nhận thức", "Tỷ lệ hoàn thành"],
    effectiveness.map(r => [
      String(r.payload?.cohort || "Nhóm chưa ghi"), statusVn(r.status || r.payload?.phase),
      safeReportDateLabel(r.payload?.measuredAt || r.createdAt),
      formatReportValue(finiteReportNumber(r.payload?.knowledgeScore)),
      formatReportValue(finiteReportNumber(r.payload?.completionRate), "%")
    ]), baseKnowledge === null || followKnowledge === null
      ? "Chưa đủ cặp đo ban đầu – đo sau nên chưa kết luận hiệu quả."
      : "Hiệu quả chỉ kết luận từ cặp đo ban đầu – đo sau cùng phạm vi.");

  // --- Sổ đăng ký / phúc tra ---
  // REG-04: one row per learner/unit/period (alias/sourceRefs duplicates
  // collapse, locked row wins), period filter by month-range intersection,
  // other-unit registers never enter this unit report, and rows are never
  // truncated so screen metrics and CSV export always agree (>100 rows).
  const registerPeriodInRange = (value: unknown): boolean => {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(value || ""));
    if (!m) return false;
    const monthStart = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    const monthEnd = new Date(Number(m[1]), Number(m[2]), 1);
    return monthStart < period.toExclusive && monthEnd > period.from;
  };
  const registerSeen = new Set<string>();
  const registerLearnerUnit = (r: any): string => {
    const learner = directory.get(String(r.learnerId || r.payload?.learnerId || ""));
    return String(learner?.organizationName || learner?.unit || learner?.unitId || "");
  };
  const selectedReportUnit = filters.unitName === "__all__" ? "__all__"
    : canonicalUnitName(filters.unitName || REPORT_UNIT_NAME);
  const recordUnitName = (r: any) => canonicalUnitName(registerUnitLabel(r, registerLearnerUnit(r)));
  const inSelectedReportUnit = (r: any): boolean => {
    const unit = recordUnitName(r);
    if (selectedReportUnit === "__all__") return unit !== UNKNOWN_UNIT_NAME;
    // Legacy Yên Thế rows may carry no unit; never let that legacy bucket
    // leak into another unit's report.
    return unit === selectedReportUnit
      || (selectedReportUnit === REPORT_UNIT_NAME && unit === UNKNOWN_UNIT_NAME
        && !String(registerUnitLabel(r, registerLearnerUnit(r)) || "").trim());
  };
  const selectedUnitLearner = (r: any): any | null => {
    const learnerId = r.learnerId || r.payload?.learnerId;
    const user = directory.get(String(learnerId || ""));
    if (user) {
      const unit = canonicalUnitName(user.organizationName || user.unit || user.unitId);
      const unitOk = selectedReportUnit === "__all__" ? unit !== UNKNOWN_UNIT_NAME
        : unit === selectedReportUnit || (selectedReportUnit === REPORT_UNIT_NAME && isReportUnitScopeUser(user));
      return unitOk && matchVillageCategory(userVillageId(user), userCategory(user)) ? user : null;
    }
    if (filters.villageId || filters.category) return null;
    return inSelectedReportUnit(r) ? { id: String(learnerId || "") } : null;
  };
  const registers = quality.filter(r => r.type === "register"
      // Lock/report scope is unit+period: another canonical unit's register
      // (e.g. locked Phòng HC-KT 2026-12) never enters this Yên Thế report
      // and must not consume a dedupe key that hides the Yên Thế row.
      && inSelectedReportUnit(r)
      && (registerPeriodInRange(r.payload?.period)
        || (!/^\d{4}-\d{2}$/.test(String(r.payload?.period || "")) && inPeriod(r.createdAt))))
    .filter(r => matchPlan(r.payload?.planId) && matchLesson(r.payload?.topicId) && matchExam(r.payload?.examId))
    .sort((a, b) => (b.status === "locked" ? 1 : 0) - (a.status === "locked" ? 1 : 0)
      || String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")))
    .filter(r => {
      let refs: string[] = []; try { refs = JSON.parse(r.payload?.sourceRefs || "[]"); } catch { refs = []; }
      const unitLabel = recordUnitName(r);
      const keys = [
        r.payload?.period ? `period:${r.learnerId || r.payload?.learnerId}:${unitLabel}:${r.payload.period}` : "",
        ...[r.payload?.sourceRef, ...(Array.isArray(refs) ? refs : [])].filter(Boolean)
          .map(ref => `ref:${r.learnerId || r.payload?.learnerId}:${unitLabel}:${ref}`)
      ].filter(Boolean);
      if (keys.some(k => registerSeen.has(k))) return false;
      keys.forEach(k => registerSeen.add(k)); return true;
    })
    .map(r => ({ record: r, user: selectedUnitLearner(r) }))
    .filter(x => x.user);
  const inspections = quality.filter(r => r.type === "inspection"
      && inSelectedReportUnit(r)
      && (registerPeriodInRange(r.payload?.period) || inPeriod(r.createdAt)))
    .filter(r => matchPlan(r.payload?.planId) && !filters.examId)
    .filter(r => {
      const learnerId = r.learnerId || r.payload?.learnerId;
      if (!learnerId) return !filters.villageId && !filters.category;
      return !!selectedUnitLearner(r);
    });
  const inspectionKindVn = (k: unknown) => ({ retest: "Kiểm tra lại", appeal: "Phúc khảo", inspection: "Phúc tra" } as Record<string, string>)[String(k || "")] || "Chưa xác định";
  const lockedPeriodCount = lockedRegisterUnitPeriods(
    registers.map(({ record }) => record), registerLearnerUnit).size;
  const lockedLabels = lockedRegisterLabels(
    registers.map(({ record }) => record), registerLearnerUnit);
  const registerSection = section("register_inspection", REPORT_KIND_LABELS.register_inspection, "quality",
    registers.length > 0 || inspections.length > 0, [
      { label: "Bản ghi sổ đăng ký", value: registers.length },
      { label: "Đơn vị/kỳ đã khóa sổ", value: lockedPeriodCount, detail: lockedLabels.join("; ") || undefined },
      { label: "Hồ sơ kiểm tra lại / phúc khảo / phúc tra", value: inspections.length },
      { label: "Hồ sơ đã chuẩn bị", value: inspections.filter(r => r.status === "prepared").length },
      { label: "Kiểm tra lại", value: inspections.filter(r => r.payload?.kind === "retest").length },
      { label: "Phúc khảo", value: inspections.filter(r => r.payload?.kind === "appeal").length },
      { label: "Phúc tra", value: inspections.filter(r => r.payload?.kind === "inspection").length },
      { label: "Hồ sơ đã trình", value: inspections.filter(r => r.status === "submitted").length },
      { label: "Hồ sơ đã đóng", value: inspections.filter(r => r.status === "closed").length },
      { label: "Đã có kết luận xử lý", value: inspections.filter(r => String(r.payload?.outcome || "").trim()).length }
    ], ["Loại hồ sơ", "Đơn vị / kỳ", "Người học / căn cứ", "Kết quả / trạng thái"],
    [
      ...registers.map(({ record, user }) => ["Sổ đăng ký kết quả",
        `${registerUnitLabel(record, registerLearnerUnit(record)) || REPORT_UNIT_NAME} · ${record.payload?.period ? formatViMonthLabel(record.payload.period) : "Chưa ghi kỳ"}`,
        String(user?.fullName || record.payload?.learnerName || "Người học"),
        `${cleanUserFacingText(formatViMonthInText(record.payload?.result)) || "Chưa ghi kết quả"} · ${statusVn(record.status)}`]),
      ...inspections.map(r => {
        const learner = directory.get(String(r.learnerId || r.payload?.learnerId || ""));
        const subject = learner?.fullName || r.payload?.learnerName || "Theo kỳ/đơn vị";
        const linked = cleanUserFacingText(formatViMonthInText(r.payload?.linkedResult)) || (r.payload?.linkedType || r.payload?.linkedRef ? "Đã liên kết hồ sơ gốc" : "Chưa liên kết");
        const outcome = r.payload?.outcome ? `${cleanUserFacingText(formatViMonthInText(r.payload.outcome))} (căn cứ: ${cleanUserFacingText(formatViMonthInText(r.payload?.decisionBasis)) || "—"})` : "Chưa có kết luận";
        return [inspectionKindVn(r.payload?.kind),
          `${registerUnitLabel(r, registerLearnerUnit(r)) || REPORT_UNIT_NAME} · ${r.payload?.period ? formatViMonthLabel(r.payload.period) : "Chưa ghi kỳ"}`,
          `${subject} · Căn cứ: ${cleanUserFacingText(formatViMonthInText(r.payload?.basis)) || "Chưa ghi căn cứ"} · Liên kết gốc: ${linked}`,
          `${statusVn(r.status)} · ${outcome}`];
      })
    ], registers.length > 100
      ? `Hiển thị và xuất toàn bộ ${registers.length} bản ghi sổ; chỉ số tổng hợp khớp số dòng xuất.`
      : undefined);

  const allSections = [planSection, taskSection, practiceSection, officialSection, classificationSection,
    remediationSection, centralizedSection, lessonSection, effectivenessSection, registerSection];
  const sections = filters.kind === "all" ? allSections : allSections.filter(s => s.id === filters.kind);

  const villageLabel = filters.villageId ? DEFAULT_VILLAGES.find(v => v.id === filters.villageId)?.name || filters.villageId : "Tất cả thôn/bản";
  const categoryLabel = filters.category ? militiaCategoryLabel(filters.category) : "Tất cả đối tượng";
  const planLabel = filters.planId ? String(quality.find(r => r.id === filters.planId)?.payload?.title || "Kế hoạch đã chọn") : "Tất cả kế hoạch";
  const lessonLabel = filters.lessonId
    ? String(selectedLesson?.payload?.title || (input.topics || []).find(t => t.id === filters.lessonId)?.title || "Bài giảng đã chọn")
    : "Tất cả bài giảng/chuyên đề";
  const examLabel = filters.examId
    ? String((input.exams || []).find(e => e.id === filters.examId)?.title || "Kỳ kiểm tra đã chọn")
    : "Tất cả kỳ kiểm tra";
  const scopeLabel = `${selectedReportUnit === "__all__" ? "Tất cả đơn vị được cấp quyền" : selectedReportUnit} · ${villageLabel} · ${categoryLabel} · ${planLabel} · ${lessonLabel} · ${examLabel}`;

  const auditInScope = normalizeAuditRows(input.auditLogs || [], users)
    .filter(row => {
      const d = parseDate(row.rawTime);
      if (!d || d < period.from || d >= period.toExclusive) return false;
      // SEC-10/ORG-04: audit/CSV obey the same unit scope as every other
      // section. A known other-unit subject is excluded even when its
      // village/category codes collide with Yên Thế, with or without
      // village/category filters. Unknown subjects are only kept when the
      // audit detail itself proves Yên Thế unit; subject-less admin rows
      // only when the actor is in scope.
      const subject = directory.get(row.subjectKey);
      if (subject) return inUnitScope(subject) && matchVillageCategory(userVillageId(subject), userCategory(subject));
      if (row.subjectKey) {
        return canonicalUnitName(row.detailUnit) === REPORT_UNIT_NAME &&
          matchVillageCategory(resolveVillage(row.detailVillageId).village?.id || "", normalizeMilitiaCategory(row.detailCategory) || "");
      }
      const actor = directory.get(row.actorKey);
      return Boolean(actor && inUnitScope(actor) && matchVillageCategory(userVillageId(actor), userCategory(actor)));
    });
  const auditRows = auditInScope.slice(0, 100)
    .map(({ actor, subject, action, time, scope }) => ({ actor, subject, action, time, scope }));
  const auditState = sourceState("audit") !== "ok" ? sourceState("audit") : auditRows.length ? "ok" : "empty";

  const sourceNotes: string[] = [
    "Nguồn: dữ liệu máy chủ (hoạt động học tập, nhiệm vụ, hồ sơ chất lượng, học tập trung, kết quả kiểm tra, nhật ký quản trị). Không dùng dữ liệu phiên cá nhân của tài khoản đang đăng nhập để tính báo cáo đơn vị.",
    "Ôn tập/thi thử tách riêng khỏi kiểm tra chính thức; phân loại chỉ tính từ kiểm tra chính thức."
  ];
  const SOURCE_LABELS: Record<string, string> = { analytics: "hoạt động/ôn tập", assignments: "nhiệm vụ học tập", quality: "hồ sơ chất lượng", centralized: "học tập trung", official: "kết quả kiểm tra/thi thử", audit: "nhật ký quản trị" };
  (Object.entries(input.sources || {}) as Array<[string, ReportSourceStatus]>).forEach(([key, s]) => {
    if (s?.truncated) sourceNotes.push(`Nguồn ${SOURCE_LABELS[key] || key} chạm giới hạn số bản ghi máy chủ trả về; số liệu liên quan là tối thiểu trong kỳ đã chọn, có thể chưa gồm bản ghi cũ hơn — đối chiếu cùng kỳ/phạm vi phải ghi nhận giới hạn này.`);
    if (s?.state === "error" && s.message) sourceNotes.push(s.message);
  });

  return {
    period, scopeLabel, generatedAt: now.toISOString(),
    activity, activityState, sections,
    audit: { state: auditState, rows: auditRows, note: auditState === "empty" ? "Chưa có nhật ký quản trị trong kỳ và phạm vi đã chọn." : auditState !== "ok" ? "Chưa tải được nhật ký quản trị từ máy chủ." : auditInScope.length > auditRows.length ? `Chỉ hiển thị/xuất ${auditRows.length}/${auditInScope.length} nhật ký mới nhất trong phạm vi.` : undefined },
    sourceNotes: Array.from(new Set(sourceNotes))
  };
}

const AUDIT_ACTION_VN: Record<string, string> = {
  login_ok: "Đăng nhập thành công", login_fail: "Đăng nhập không thành công", register: "Đăng ký tài khoản",
  change_password: "Đổi mật khẩu", admin_set_role: "Đổi vai trò tài khoản", admin_set_status: "Đổi trạng thái tài khoản",
  admin_set_unit: "Đổi đơn vị tài khoản", admin_reset_password: "Đặt lại mật khẩu khởi tạo",
  admin_rename_village: "Đổi tên thôn/bản", admin_bulk_create_militia: "Nhập danh sách lực lượng",
  admin_set_militia_profile: "Cập nhật hồ sơ lực lượng", admin_confirm_handover: "Xác nhận bàn giao tài khoản",
  remedial_assign: "Giao ôn tập củng cố"
};
const SECRET_KEY = { test: (k: string) => isSecretKey(k) || /code/i.test(k) };
/** Chuẩn hóa nhật ký quản trị: người thực hiện, đối tượng, hành động, thời gian, phạm vi. Không lộ thông tin đăng nhập. */
export function normalizeAuditRows(logs: any[] = [], users: any[] = []) {
  const directory = new Map<string, any>();
  users.forEach(u => [u.id, u.username, u.email].forEach(k => { if (k) directory.set(String(k), u); }));
  const nameOf = (key: unknown, fallback?: unknown): string => {
    const user = directory.get(String(key || ""));
    if (user?.fullName) return String(user.fullName);
    const text = typeof fallback === "string" ? fallback.trim() : "";
    const safe = redactLogText(text);
    return safe && safe !== "[đã ẩn]" ? safe : "Chưa xác định";
  };
  return dedupeById(logs.map((log, i) => ({ ...log, id: log.id || log.ID || `audit_${i}_${log.time || log.createdAt || ""}` })))
    .map(log => {
      let detail: Record<string, any> = {};
      const rawDetail = log.detail ?? log.details ?? log.metadata;
      if (rawDetail && typeof rawDetail === "object") detail = rawDetail;
      else if (typeof rawDetail === "string" && rawDetail.trim().startsWith("{")) {
        try { detail = JSON.parse(rawDetail); } catch { detail = {}; }
      }
      const safeDetail = Object.fromEntries(Object.entries(detail).filter(([k]) => !SECRET_KEY.test(k)));
      const subjectKey = String(safeDetail.subjectId || safeDetail.learnerId || safeDetail.username || safeDetail.targetUsername || log.target || "");
      const subjectUser = directory.get(subjectKey);
      const rawTime = log.time || log.createdAt || log.timestamp || log.ts || "";
      const actionKey = String(log.event || log.action || "");
      return {
        actor: nameOf(log.userId || log.username || log.userName || log.actor, log.userName || log.username || log.actor),
        actorKey: String(log.userId || log.username || log.actor || ""),
        subject: subjectKey ? nameOf(subjectKey, safeDetail.subjectName || safeDetail.fullName || safeDetail.name) : "Chưa xác định",
        subjectKey,
        detailUnit: safeDetail.unit || safeDetail.organizationName || log.unit || "",
        detailVillageId: safeDetail.villageId || safeDetail.toVillageId || "",
        detailCategory: safeDetail.militiaCategory || safeDetail.toCategory || "",
        action: AUDIT_ACTION_VN[actionKey] || (actionKey && !SECRET_KEY.test(actionKey) ? actionKey : "Hoạt động quản trị"),
        time: safeReportDateLabel(rawTime),
        rawTime,
        scope: subjectUser
          ? `${resolveVillage(subjectUser.villageId || subjectUser.village).village?.name || "Chưa xác định thôn/bản"} · ${categoryLabelSafe(subjectUser.militiaCategory)}`
          : redactLogText(String(safeDetail.scopeLabel || safeDetail.scope || "Chưa xác định"))
      };
    })
    .sort((a, b) => (parseDate(b.rawTime)?.getTime() || 0) - (parseDate(a.rawTime)?.getTime() || 0));
}
const categoryLabelSafe = (value: unknown): string => {
  const code = normalizeMilitiaCategory(value);
  return code ? militiaCategoryLabel(code) : "Chưa xác định đối tượng";
};
export const REPORT_VILLAGE_OPTIONS = DEFAULT_VILLAGES.map(v => ({ value: v.id, label: v.name }));
export const REPORT_CATEGORY_OPTIONS = MILITIA_CATEGORIES.map(c => ({ value: c.code, label: c.label }));

/** Hàng xuất CSV khớp đúng số liệu đang hiển thị, kèm tiêu đề/kỳ/phạm vi/thời gian xuất. */
export function buildReportExportRows(report: UnifiedReport, filters: ReportFilters, exportedAt = new Date()): string[][] {
  // Báo cáo theo loại chỉ xuất phần đang chọn; hoạt động chung + nhật ký
  // chỉ thuộc Tổng hợp (khớp đúng phần đang hiển thị trên màn hình).
  const rows: string[][] = [
    [`Báo cáo ${REPORT_KIND_LABELS[filters.kind].toLocaleLowerCase("vi")} giáo dục chính trị`, filters.unitName === "__all__" ? "Tất cả đơn vị được cấp quyền" : canonicalUnitName(filters.unitName || REPORT_UNIT_NAME)],
    ["Kỳ báo cáo", report.period.label],
    ["Phạm vi", report.scopeLabel],
    ["Thời gian xuất", formatViDateTime(exportedAt)],
    ...(filters.kind === "all" ? [
      [],
      ["Hoạt động học tập trong kỳ", report.activityState === "error" || report.activityState === "unavailable" ? "Chưa tải được dữ liệu máy chủ" : ""],
      ...report.activity.map(m => [m.label, formatReportValue(m.value, m.suffix || ""), m.detail || ""])
    ] : [])
  ];
  report.sections.forEach(s => {
    rows.push([], [s.title, s.state === "error" ? "Lỗi tải dữ liệu" : s.state === "unavailable" ? "Nguồn chưa sẵn sàng" : s.state === "empty" ? "Chưa có dữ liệu" : ""]);
    if (s.note) rows.push(["Ghi chú", s.note]);
    s.metrics.forEach(m => rows.push([m.label, formatReportValue(m.value, m.suffix || ""), m.detail || ""]));
    if (s.rows.length) rows.push(s.headers, ...s.rows);
  });
  if (filters.kind === "all") {
    rows.push([], ["Nhật ký hoạt động quản trị", report.audit.note || ""]);
    if (report.audit.rows.length) {
      rows.push(["Người thực hiện", "Đối tượng", "Hành động", "Thời gian", "Phạm vi"]);
      report.audit.rows.forEach(r => rows.push([r.actor, r.subject, r.action, r.time, r.scope]));
    }
  }
  rows.push([], ["Nguồn và lưu ý"], ...report.sourceNotes.map(n => [n]));
  return rows;
}
