import type { LoadState } from "./loadState";
import { examHistoryDisplay } from "./examHistoryLoad";

// WP-06 Báo cáo: số liệu chỉ là số cuối khi CẢ HAI nguồn đã xác nhận —
// examAttempts (sourceStates.examHistory, gồm lịch sử Auth + API Admin
// đã gộp ở getExamHistory) và lần truy vấn Admin mới của chính Báo cáo
// (getAdminExamResults gộp dedupe attemptId). Trước đó Báo cáo thoáng
// hiện số một phần (1 lượt chính thức/1 practice) sau tải lại rồi mới
// gộp đủ (15/5): số một phần không được hiện như số cuối. Đang tải/gộp
// chỉ hiện trạng thái tải, hoặc bản đã xác nhận trước đó gắn nhãn đang
// cập nhật; lỗi tải phân biệt với chưa có dữ liệu.
export type ReportLoadMode = "loading" | "updating" | "success" | "error";

export interface ReportLoadDisplay {
  mode: ReportLoadMode;
  /** Cả examAttempts lẫn nguồn Admin của Báo cáo đã xác nhận. */
  verified: boolean;
  /** Được hiện số: số cuối đã xác nhận, hoặc bản cũ gắn nhãn cập nhật. */
  showNumbers: boolean;
  /** Số đang hiện là bản cũ chưa phải số cuối. */
  staleNumbers: boolean;
  canRetry: boolean;
  notice: string | null;
}

export const reportLoadDisplay = (input: {
  examHistoryState: LoadState<unknown> | undefined;
  /** Lần tải Báo cáo hiện tại đã gộp xong nguồn Admin + examAttempts. */
  adminSourceConfirmed: boolean;
  reportLoading: boolean;
  /** Đã có bản số liệu xác nhận cho cùng kỳ/kỳ kiểm tra đang chọn. */
  hasConfirmedSnapshot: boolean;
  /** Ít nhất một nguồn của lượt tải hiện tại đã về (hiện từng mục đã đủ nguồn). */
  hasPartialSnapshot?: boolean;
}): ReportLoadDisplay => {
  const history = examHistoryDisplay(input.examHistoryState);
  const old = input.hasConfirmedSnapshot;
  if (history.mode === "error" || (history.mode === "stale" && history.canRetry)) {
    return {
      mode: "error", verified: false, showNumbers: old, staleNumbers: old,
      canRetry: true,
      notice: old
        ? "Chưa tải lại được kết quả kiểm tra từ máy chủ. Số bên dưới là bản đã xác nhận trước đó, có thể chưa cập nhật; đây là lỗi tải, không phải chưa có dữ liệu."
        : "Chưa tải được kết quả kiểm tra từ máy chủ. Đây là lỗi tải, không phải chưa có dữ liệu hay số liệu bằng 0.",
    };
  }
  if (!history.verified || input.reportLoading || !input.adminSourceConfirmed) {
    const partial = Boolean(input.hasPartialSnapshot);
    return {
      mode: old ? "updating" : "loading", verified: false,
      showNumbers: old || partial, staleNumbers: old, canRetry: false,
      notice: old
        ? "Đang cập nhật số liệu báo cáo… Số bên dưới là bản đã xác nhận trước đó, chưa phải số cuối."
        : partial
          ? "Đang tải báo cáo… Mục nào đủ nguồn đã hiện số; mục còn lại đang tải, chưa phải số cuối và chưa xuất được."
          : "Đang tải và gộp số liệu báo cáo từ máy chủ…",
    };
  }
  return {
    mode: "success", verified: true, showNumbers: true,
    staleNumbers: false, canRetry: false, notice: null,
  };
};
