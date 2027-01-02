import type { LoadState } from "./loadState";

// WP06-R05B: official start is fail-closed until the server history
// source has settled successfully in this session. Undefined (not yet
// begun), loading, error and stale (old data being reloaded or kept
// after a failed reload) are all UNVERIFIED: the learner may already
// have an official attempt the screen has not confirmed, so no start
// button may render — not even for one frame on F5 into Kiểm tra.
export type ExamHistoryMode = "idle" | "loading" | "success" | "empty" | "error" | "stale";

export interface ExamHistoryDisplay {
  mode: ExamHistoryMode;
  /** Backend confirmed the history (success or truly empty). */
  verified: boolean;
  /** A failed load the learner can retry. */
  canRetry: boolean;
  /** Banner text; null once verified. */
  notice: string | null;
}

export const examHistoryDisplay = (
  state: LoadState<unknown> | undefined,
): ExamHistoryDisplay => {
  if (!state) return {
    mode: "idle", verified: false, canRetry: false,
    notice: "Đang xác minh lịch sử kiểm tra…",
  };
  switch (state.status) {
    case "success":
    case "empty":
      return { mode: state.status, verified: true, canRetry: false, notice: null };
    case "error":
      return {
        mode: "error", verified: false, canRetry: true,
        notice: "Chưa tải được lịch sử kết quả kiểm tra từ máy chủ. Đây là lỗi tải, không phải chưa có kết quả; chưa thể bắt đầu kiểm tra chính thức cho đến khi xác minh được lịch sử.",
      };
    case "stale":
      return state.error
        ? {
          mode: "stale", verified: false, canRetry: true,
          notice: "Chưa tải lại được lịch sử kết quả kiểm tra; phần đang hiển thị là bản tải trước đó và có thể chưa đầy đủ. Chưa thể bắt đầu kiểm tra chính thức cho đến khi xác minh lại được lịch sử.",
        }
        : {
          mode: "stale", verified: false, canRetry: false,
          notice: "Đang xác minh lịch sử kiểm tra…",
        };
    default:
      return {
        mode: "loading", verified: false, canRetry: false,
        notice: "Đang xác minh lịch sử kiểm tra…",
      };
  }
};

/**
 * Single gate for rendering AND invoking an official start (including
 * retake): verified history, no existing official attempt (retake
 * passes hasAttempt=false only with a management authorization), and
 * learner eligibility. Mock exams never use this gate.
 */
export const canStartOfficialExam = (input: {
  history: ExamHistoryDisplay;
  hasOfficialAttempt: boolean;
  eligible: boolean;
}): boolean =>
  input.history.verified && !input.hasOfficialAttempt && input.eligible;
