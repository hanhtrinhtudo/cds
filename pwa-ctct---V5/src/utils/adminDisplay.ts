// Hiển thị Admin (chỉ UI): các helper thuần để KPI/bảng/cây đơn vị nhất
// quán với phần breakdown đã có số, không đổi định nghĩa thống kê/API/RBAC.
import { isMilitiaPerson, normalizeForceStatus } from "./militiaCatalog";

/** KPI chỉ hiện "--" khi đang tải VÀ chưa có dữ liệu breakdown nào; khi
 *  breakdown (theo nhóm/thôn) đã có số thì KPI hiện đúng số đó kèm trạng
 *  thái đang cập nhật, không giữ "--" chờ nguồn chậm nhất. */
export const kpiWhileLoading = (loading: boolean, hasBreakdownData: boolean, value: number): string =>
  loading && !hasBreakdownData ? "--" : String(value);

/** Quân số hiện tại thuộc phạm vi — cùng định nghĩa nghiệm thu với Báo
 *  cáo (reportService.scopeUsers): hồ sơ lực lượng thuộc Ban CHQS xã
 *  Yên Thế (có thôn/bản hoặc nhóm lực lượng + đúng đơn vị), khử trùng
 *  theo tài khoản, gồm đang phục vụ + tạm vắng, loại đã ra khỏi lực
 *  lượng. KPI "cần theo dõi" tính trên tập này nên không vượt tổng. */
/** Identity keys for one account across duplicate display rows. */
export function accountIdentityKeys(user: any): string[] {
  return [user?.id, user?.username, user?.email]
    .map(value => String(value || "").trim().toLowerCase())
    .filter(Boolean);
}

/** Display-only dedupe: the same account arriving twice (same id, username
 *  or email) is shown/counted once in Admin lists and KPIs. Server data and
 *  statistics definitions are untouched. */
export function dedupeUsersByAccount<T>(users: T[] = []): T[] {
  const seen = new Set<string>();
  return users.filter(user => {
    const keys = accountIdentityKeys(user);
    if (!keys.length) return true;
    if (keys.some(key => seen.has(key))) return false;
    keys.forEach(key => seen.add(key));
    return true;
  });
}

export function currentForceScopeUsers<T extends {
  id?: unknown; username?: unknown; email?: unknown; villageId?: unknown; village?: unknown;
  militiaCategory?: unknown; organizationName?: unknown; unitId?: unknown; forceStatus?: unknown;
}>(users: T[] = []): T[] {
  const seen = new Set<string>();
  return users.filter(user => {
    // Eligibility first: an ineligible duplicate must not suppress the later
    // eligible record of the same account.
    if (!isMilitiaPerson(user as any) || normalizeForceStatus(user.forceStatus) === "left_force") return false;
    const keys = accountIdentityKeys(user);
    if (!keys.length || keys.some(key => seen.has(key))) return false;
    keys.forEach(key => seen.add(key));
    return true;
  });
}

export interface OrganizationDisplayStats {
  memberCount: number; activeCount: number; pendingCount: number;
  directMemberCount: number; childMemberCount: number;
}

/** Số trên cây đơn vị = tài khoản đã liên kết tổ chức, tổng toàn cây con
 *  (gồm đơn vị trực thuộc). Đây không phải quân số hiện tại theo hồ sơ lực
 *  lượng; hai định nghĩa được ghi nhãn riêng ở giao diện. Thống kê máy chủ
 *  là số trực tiếp từng đơn vị và mỗi tài khoản có một liên kết tổ chức
 *  chính, nên cộng số trực tiếp của cây con không trùng người. */
export function organizationSubtreeStats(
  tree: Array<{ organizationId: string; children?: any[] }> = [],
  stats: Array<{ organizationId: string; memberCount?: number; activeCount?: number; pendingCount?: number }> = []
): Map<string, OrganizationDisplayStats> {
  const direct = new Map(stats.map(item => [item.organizationId, item]));
  const result = new Map<string, OrganizationDisplayStats>();
  const visit = (node: { organizationId: string; children?: any[] }): OrganizationDisplayStats => {
    const own = direct.get(node.organizationId);
    const total: OrganizationDisplayStats = {
      memberCount: Number(own?.memberCount) || 0,
      activeCount: Number(own?.activeCount) || 0,
      pendingCount: Number(own?.pendingCount) || 0,
      directMemberCount: Number(own?.memberCount) || 0,
      childMemberCount: 0
    };
    (node.children || []).forEach(child => {
      const childStats = visit(child);
      total.memberCount += childStats.memberCount;
      total.activeCount += childStats.activeCount;
      total.pendingCount += childStats.pendingCount;
      total.childMemberCount += childStats.memberCount;
    });
    result.set(node.organizationId, total);
    return total;
  };
  tree.forEach(visit);
  return result;
}

/** Nhãn hiển thị không trùng trong cùng danh sách chọn/thẻ.
 * Bản ghi khác nhau nhưng cùng tên vẫn được giữ (không gộp người/chuyên
 * đề khác nhau); chỉ thêm thông tin nghiệp vụ dễ hiểu để phân biệt, cuối
 * cùng mới thêm số thứ tự hiển thị. Không bao giờ dùng ID kỹ thuật. */
export function uniqueDisplayLabels(
  entries: Array<{ label?: unknown; detail?: unknown }> = []
): string[] {
  const clean = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ");
  const keyOf = (value: string) => value.toLocaleLowerCase("vi");
  const base = entries.map(entry => clean(entry.label) || "Chưa ghi tên");
  const details = entries.map(entry => clean(entry.detail));
  const baseCounts = new Map<string, number>();
  base.forEach(label => baseCounts.set(keyOf(label), (baseCounts.get(keyOf(label)) || 0) + 1));
  const withDetail = base.map((label, index) =>
    (baseCounts.get(keyOf(label)) || 0) > 1 && details[index] ? `${label} — ${details[index]}` : label);
  const seen = new Map<string, number>();
  return withDetail.map(label => {
    const key = keyOf(label);
    const next = (seen.get(key) || 0) + 1;
    seen.set(key, next);
    return next === 1 ? label : `${label} (mục ${next})`;
  });
}

/** Phân trang bảng dài phía hiển thị: trang luôn được kẹp trong khoảng
 *  hợp lệ khi dữ liệu lọc thay đổi, không hiện trang trống. */
export function paginateRows<T>(rows: T[] = [], page = 1, pageSize = 10) {
  const size = Math.max(1, Math.floor(pageSize) || 10);
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(totalPages, Math.max(1, Math.floor(page) || 1));
  const start = (current - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    page: current, totalPages, total,
    from: total ? start + 1 : 0,
    to: Math.min(total, start + size)
  };
}

/** Báo cáo nhiệm vụ ở Chất lượng: quá thời gian chờ hiển thị thì chuyển
 *  sang trạng thái lỗi tải + nút tải lại, không kẹt "Đang tải" vô hạn.
 *  Chỉ là cổng hiển thị phía client, không đổi API/thời gian máy chủ. */
export const ASSIGNMENT_REPORT_TIMEOUT_MS = 15_000;
export function withDisplayTimeout<T>(promise: Promise<T>, timeoutMs = ASSIGNMENT_REPORT_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("DISPLAY_TIMEOUT")), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}
