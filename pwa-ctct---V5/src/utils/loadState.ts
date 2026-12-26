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
