import { lazy, type ComponentType } from "react";

/**
 * WP-06: sau deploy, tab đang mở giữ index/chunk hash cũ; chunk lazy bị
 * 404 ("Failed to fetch dynamically imported module"). Không có Service
 * Worker trong app — nguyên nhân là HTTP cache + hash đổi. Phục hồi có
 * giới hạn: tải lại trang tối đa MỘT lần trong cửa sổ 5 phút (sessionStorage),
 * lần lỗi tiếp theo ném lên ErrorBoundary để người dùng chủ động tải lại,
 * không reload vô hạn. Nháp bài chưa nộp nằm ở localStorage (examDraftKey)
 * nên reload không mất bài; lượt máy chủ giữ nguyên attemptId.
 */
export const CHUNK_RECOVERY_KEY = "cds_chunk_recovery_at";
export const CHUNK_RECOVERY_WINDOW_MS = 5 * 60 * 1000;

export const isChunkLoadError = (error: unknown): boolean => {
  const message = String((error as { message?: unknown })?.message || error || "");
  return /dynamically imported module|loading chunk|chunkloaderror|failed to fetch.*\.js|importing a module script failed/i.test(message);
};

export interface ChunkRecoveryDeps {
  storage: Pick<Storage, "getItem" | "setItem">;
  reload: () => void;
  now: () => number;
}

/** true nếu đã kích hoạt reload phục hồi; false nếu phải báo lỗi lên UI. */
export const recoverFromChunkError = (error: unknown, deps: ChunkRecoveryDeps): boolean => {
  if (!isChunkLoadError(error)) return false;
  let last = 0;
  try { last = Number(deps.storage.getItem(CHUNK_RECOVERY_KEY) || 0); } catch { /* storage bị chặn: không reload mù */ return false; }
  if (Number.isFinite(last) && last > 0 && deps.now() - last < CHUNK_RECOVERY_WINDOW_MS) return false;
  try { deps.storage.setItem(CHUNK_RECOVERY_KEY, String(deps.now())); } catch { return false; }
  deps.reload();
  return true;
};

const browserDeps = (): ChunkRecoveryDeps => ({
  storage: window.sessionStorage,
  reload: () => window.location.reload(),
  now: () => Date.now(),
});

/** lazy() có phục hồi phiên bản: lỗi chunk cũ -> reload một lần có giới hạn. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const lazyRoute = <T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) =>
  lazy(async () => {
    try {
      return await factory();
    } catch (error) {
      if (typeof window !== "undefined" && recoverFromChunkError(error, browserDeps())) {
        // Reload đang diễn ra; giữ Suspense fallback thay vì nháy lỗi.
        return new Promise<{ default: T }>(() => { /* chờ reload */ });
      }
      throw error;
    }
  });
