// Per-source load states (BUG03): a failed source is never silently
// converted to [] / 0. It becomes "error" (nothing loaded yet) or "stale"
// (previous data kept, flagged), while sibling sources still apply.
// "empty" means the server really returned an empty list.
export type LoadStatus = "loading" | "success" | "empty" | "stale" | "error";
export interface LoadState<T> { status: LoadStatus; data: T | null; error: string; updatedAt: string | null }
export type SourceLoadStates = Record<string, LoadState<any>>;

export const loadingState = <T>(previous?: LoadState<T>): LoadState<T> =>
  previous?.data != null
    ? { ...previous, status: "stale" }
    : { status: "loading", data: null, error: "", updatedAt: null };

export const successState = <T>(data: T, now = new Date()): LoadState<T> => ({
  status: Array.isArray(data) && data.length === 0 ? "empty" : "success",
  data, error: "", updatedAt: now.toISOString(),
});

export const errorState = <T>(previous: LoadState<T> | undefined, message = "Chưa tải được dữ liệu."): LoadState<T> =>
  previous?.data != null
    ? { ...previous, status: "stale", error: message }
    : { status: "error", data: null, error: message, updatedAt: null };

export async function settleSources<T extends Record<string, Promise<unknown>>>(sources: T) {
  const entries = Object.entries(sources);
  const settled = await Promise.allSettled(entries.map(([, p]) => p));
  return Object.fromEntries(entries.map(([k], i) => [k, settled[i]])) as { [K in keyof T]: PromiseSettledResult<Awaited<T[K]>> };
}

/** Mark sources as (re)loading; previous data stays visible as stale. */
export const beginSources = (previous: SourceLoadStates, keys: string[]): SourceLoadStates => {
  const next = { ...previous };
  for (const key of keys) next[key] = loadingState(previous[key]);
  return next;
};

/**
 * Fold settled per-source results into load states. Fulfilled sources get
 * their real value (empty stays "empty"); rejected sources keep previous
 * data as "stale" or become "error" -- never a fabricated [].
 */
export const applySettledSources = (
  previous: SourceLoadStates,
  results: Record<string, PromiseSettledResult<unknown>>,
  messageFor: (key: string, reason: unknown) => string = () => "Chưa tải được dữ liệu.",
): { states: SourceLoadStates; succeeded: string[]; failed: string[] } => {
  const states = { ...previous };
  const succeeded: string[] = [];
  const failed: string[] = [];
  for (const [key, result] of Object.entries(results)) {
    if (result.status === "fulfilled") {
      states[key] = successState(result.value);
      succeeded.push(key);
    } else {
      states[key] = errorState(previous[key]?.data != null ? previous[key] : undefined, messageFor(key, result.reason));
      failed.push(key);
    }
  }
  return { states, succeeded, failed };
};

/** Sources that need retry: hard error, or stale-with-error. A stale source
 *  that is merely reloading (no error) is not failed. */
export const failedSourceKeys = (states: SourceLoadStates, only?: string[]): string[] =>
  Object.entries(states)
    .filter(([key, state]) => (!only || only.includes(key)) && (state.status === "error" || (state.status === "stale" && Boolean(state.error))))
    .map(([key]) => key);

export const sourceLoadMessage = (
  states: SourceLoadStates,
  labels: Record<string, string>,
  only?: string[],
): string => {
  const failed = failedSourceKeys(states, only);
  if (!failed.length) return "";
  const names = failed.map(key => {
    const label = labels[key] || key;
    return states[key].status === "stale" ? `${label} (đang hiển thị bản cũ)` : label;
  });
  return `Chưa tải được: ${names.join(", ")}. Số liệu hiển thị có thể chưa cập nhật, không đồng nghĩa bằng 0 hoặc chưa có dữ liệu.`;
};

export class LoadTimeoutError extends Error {
  code = "LOAD_TIMEOUT";
  retryable = true;
  constructor(label = "dữ liệu") {
    super(`Quá thời gian chờ tải ${label}.`);
    this.name = "LoadTimeoutError";
  }
}

// PERF-02: the "Chưa tải được: phiên đăng nhập" banner came from a single
// 8s bootstrap race against a cold Apps Script `me` call -- one slow (but
// healthy) response discarded the session source with no retry, and a
// transient network/5xx failure inside authService.me() logged the user
// out instead of surfacing as a load error. Transient failures of an
// idempotent read get a bounded retry; auth/permission/validation
// failures never retry (retrying cannot fix them and must not mask a
// revoked session as a loading state).
const NON_RETRYABLE_CODES = new Set([
  "UNAUTHORIZED", "FORBIDDEN", "SESSION_CHANGED", "SESSION_EXPIRED",
  "AUTH_REQUIRED", "ACCOUNT_NOT_ACTIVE", "APPS_SCRIPT_OUTDATED", "ABORTED",
  "VALIDATION_ERROR", "OPERATION_CONFLICT", "VERSION_CONFLICT",
  "REGISTER_LOCKED", "UNTRUSTED_ENDPOINT", "BACKEND_NOT_CONFIGURED",
]);
const TRANSIENT_CODE = /NETWORK|TIMEOUT|UPSTREAM|UNAVAILABLE|RATE_LIMIT|INVALID_RESPONSE|UNCONFIRMED/;
const NON_RETRYABLE_MESSAGE =
  /^\[?(FORBIDDEN|UNAUTHORIZED|SESSION_EXPIRED|AUTH_REQUIRED|ACCOUNT_NOT_ACTIVE)\b|phiên đăng nhập đã hết hạn|chưa đăng nhập|không có quyền|tài khoản chưa được kích hoạt|đang chờ phê duyệt/i;
const TRANSIENT_MESSAGE =
  /lỗi kết nối mạng|không thể kết nối|quá thời gian|máy chủ tạm thời|hệ thống đang bận|failed to fetch|networkerror|load failed/i;

/** True only for failures a bounded retry of an idempotent read can fix:
 *  network drop, timeout, 408/429/5xx, malformed transient payload.
 *  400/401/403/404/409/422 and auth/permission codes are never transient. */
export const isTransientLoadError = (error: unknown): boolean => {
  if (error instanceof LoadTimeoutError) return true;
  const row = (error && typeof error === "object" ? error : {}) as Record<string, any>;
  const message = String(row.message ?? error ?? "");
  const code = String(row.code || row.errorCode || message.match(/^\[([A-Z_]+)\]/)?.[1] || "").toUpperCase();
  if (NON_RETRYABLE_CODES.has(code) || NON_RETRYABLE_MESSAGE.test(message)) return false;
  const status = Number(row.status ?? row.statusCode);
  if ([400, 401, 403, 404, 409, 422].includes(status)) return false;
  if (status === 408 || status === 429 || status >= 500) return true;
  if (row.retryable === true) return true;
  if (TRANSIENT_CODE.test(code)) return true;
  if (row.name === "AbortError") return false; // caller cancelled; not a server fault
  if (error instanceof TypeError) return true; // fetch network failure
  return TRANSIENT_MESSAGE.test(message);
};

export interface BoundedRetryOptions {
  /** Total attempts including the first (clamped to 1..5). */
  maxAttempts?: number;
  /** Delay before attempt 2, 3, ...; the last value repeats. */
  delaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
  shouldRetry?: (error: unknown) => boolean;
}

/** Bounded retry for idempotent reads only. Exhaustion rethrows the last
 *  error so the source lands in error/stale (previous data kept) instead
 *  of a fabricated empty/zero result. */
export async function withBoundedRetry<T>(
  task: () => Promise<T>,
  options: BoundedRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.min(5, Math.max(1, Math.floor(options.maxAttempts ?? 3)));
  const delays = options.delaysMs?.length ? options.delaysMs : [400, 1200];
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const shouldRetry = options.shouldRetry ?? isTransientLoadError;
  let attempt = 0;
  for (;;) {
    attempt++;
    try {
      return await task();
    } catch (error) {
      if (attempt >= maxAttempts || !shouldRetry(error)) throw error;
      const delay = Math.max(0, delays[Math.min(attempt - 1, delays.length - 1)] || 0);
      if (delay) await sleep(delay);
    }
  }
}

/** Timeout is a failure, not an empty result: it rejects so the source
 *  lands in error/stale instead of masquerading as []. */
export const withLoadTimeout = async <T>(request: Promise<T>, timeoutMs: number, label?: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new LoadTimeoutError(label)), timeoutMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

// FIX-03 (WP-06): the Học tập list merges two sources (topics +
// publishedLessons). Before either settles the merged array is still []
// and the screen flashed "0 bài học / Chưa có bài bắt buộc" as if that
// were a real result, then jumped to the real list. This decides how
// the list may present itself: counts/empty only after every source
// settled successfully; while any source is pending the screen is
// loading (nothing yet) or updating (cache kept, labelled); a failed
// source with nothing loaded is an error, never a fabricated empty.
export type LearningLoadMode = "loading" | "updating" | "stale" | "error" | "empty" | "ready";
export interface LearningLoadDisplay {
  mode: LearningLoadMode;
  /** Real counts (incl. a real 0) may be shown. */
  showCounts: boolean;
  /** The "chưa có bài" empty state may be shown. */
  showEmpty: boolean;
  /** Label for the count line when counts must not render. */
  countLabel: string | null;
  /** Banner/notice under the header; null when fully settled. */
  notice: string | null;
}

export const learningLoadDisplay = (
  states: Array<{ status?: string; error?: string } | undefined>,
  topicCount: number,
): LearningLoadDisplay => {
  const list = states || [];
  const pending = list.some(state =>
    !state || state.status === "loading" || (state.status === "stale" && !state.error));
  const failed = list.some(state =>
    state?.status === "error" || (state?.status === "stale" && Boolean(state.error)));
  if (topicCount > 0) {
    if (failed) return {
      mode: "stale", showCounts: true, showEmpty: false, countLabel: null,
      notice: "Chưa tải lại được đầy đủ danh sách bài học; phần dưới đây là bản đã tải trước đó và có thể chưa đầy đủ.",
    };
    if (pending) return {
      mode: "updating", showCounts: true, showEmpty: false, countLabel: null,
      notice: "Đang cập nhật danh sách bài học…",
    };
    return { mode: "ready", showCounts: true, showEmpty: false, countLabel: null, notice: null };
  }
  if (pending) return {
    mode: "loading", showCounts: false, showEmpty: false,
    countLabel: "Đang tải bài học…", notice: "Đang tải danh sách bài học từ máy chủ…",
  };
  if (failed) return {
    mode: "error", showCounts: false, showEmpty: false,
    countLabel: "Chưa tải được bài học",
    notice: "Chưa tải được danh sách bài học từ máy chủ. Đây là lỗi tải, không phải chưa có bài học nào.",
  };
  return { mode: "empty", showCounts: true, showEmpty: true, countLabel: null, notice: null };
};
