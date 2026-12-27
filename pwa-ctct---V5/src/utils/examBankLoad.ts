// BUG-B3-02: Admin exam list loading (listBanks official/mock +
// assessment_exams on the verified TEST preview).
//
// Root causes fixed here, in one place so service/App/Admin share them:
//  - the App bootstrap timeout (8s) was shorter than a legitimate slow
//    Apps Script listBanks round-trip, so a healthy-but-slow response was
//    discarded and Admin rendered "0 exams";
//  - a failed official source was silently converted to [] whenever the
//    mock source succeeded (empty on TEST), i.e. failure masqueraded as
//    a real zero, with no error state and nothing to retry;
//  - the assessment merge swallowed its failure with .catch(() => []).
//
// Contract: a source failure is never an empty success. Whatever did load
// is carried as `partial` on ExamLoadError so the UI can show/select it
// while flagging the source stale/error with retry; previously loaded
// exams are preserved (merged), never blanked by a failed reload.

/** Per-attempt listBanks timeout. Apps Script cold starts take seconds;
 *  12s is generous for one attempt while leaving room for one retry. */
export const EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS = 12_000;
/** Assessment-exams enrichment call bound (parallel with listBanks). */
export const EXAM_ASSESSMENT_TIMEOUT_MS = 15_000;
/** Whole exams-source budget in App: must exceed attempt + retry + delay
 *  (12s + 0.4s + 12s) so a slow-but-healthy load is applied, not dropped. */
export const EXAM_SOURCE_TIMEOUT_MS = 30_000;
export const EXAM_BANK_LIST_FRESH_MS = 15_000;

export type ExamSourceName = "official" | "mock" | "assessment";

export class ExamLoadError extends Error {
  code: string;
  retryable: boolean;
  /** Exams that did load from sibling sources (may be empty). */
  partial: any[];
  failedSources: ExamSourceName[];
  constructor(
    message: string,
    options: {
      code?: string;
      retryable?: boolean;
      partial?: any[];
      failedSources?: ExamSourceName[];
    } = {},
  ) {
    super(message);
    this.name = "ExamLoadError";
    this.code = options.code || "EXAM_LOAD_FAILED";
    this.retryable = options.retryable === true;
    this.partial = options.partial || [];
    this.failedSources = options.failedSources || [];
  }
}

const NON_RETRYABLE_CODES = new Set([
  "SESSION_EXPIRED", "FORBIDDEN", "ACCOUNT_NOT_ACTIVE",
  "BACKEND_NOT_CONFIGURED", "EXAM_SOURCE_NOT_CONFIGURED",
  "UNSUPPORTED_ACTION", "APPS_SCRIPT_OUTDATED",
]);

/** Classify an Apps Script envelope/HTTP failure for auto-retry. Auth,
 *  permission and configuration failures never retry; transient server /
 *  network / malformed-response failures retry exactly once (reads are
 *  idempotent). A timeout does not auto-retry: the attempt already burned
 *  its whole budget, so the manual retry affordance owns the next try. */
export const examErrorRetryable = (code: string, httpStatus = 0): boolean => {
  if (NON_RETRYABLE_CODES.has(code)) return false;
  if (code === "EXAM_TIMEOUT") return false;
  if ([408, 429, 502, 503, 504].includes(httpStatus)) return true;
  if (httpStatus >= 400 && httpStatus < 500) return false;
  return true;
};

/**
 * POST one action to the TEST Apps Script exam backend with the session
 * token in the body (never in the URL). Validates the envelope: HTTP 200
 * with ok:false, a non-JSON body, or a missing token/endpoint are typed
 * failures, never data.
 */
export const postTestExamAction = async <T>(options: {
  endpoint: string;
  action: string;
  mode: "official" | "mock";
  token: string | null;
  params?: Record<string, unknown>;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<T> => {
  const { endpoint, action, mode, token } = options;
  if (!endpoint) {
    throw new ExamLoadError("Chưa cấu hình kết nối kiểm tra.", {
      code: "BACKEND_NOT_CONFIGURED",
    });
  }
  if (!token) {
    // The TEST backend requires the caller's session; fail fast instead
    // of a slow round-trip that can only answer SESSION_EXPIRED.
    throw new ExamLoadError("Phiên đăng nhập đã hết hạn hoặc không hợp lệ.", {
      code: "SESSION_EXPIRED",
    });
  }
  const fetchFn = options.fetchFn || fetch;
  const timeoutMs = options.timeoutMs ?? EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...(options.params || {}), mode, token }),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error: any) {
    if (error?.name === "AbortError") {
      throw new ExamLoadError(
        "Máy chủ kiểm tra phản hồi quá lâu; chưa tải được danh sách kỳ kiểm tra.",
        { code: "EXAM_TIMEOUT" },
      );
    }
    throw new ExamLoadError("Không kết nối được máy chủ kiểm tra.", {
      code: "NETWORK_ERROR",
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text().catch(() => "");
  let payload: any;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ExamLoadError("Máy chủ kiểm tra trả về dữ liệu không đúng định dạng.", {
      code: "INVALID_RESPONSE",
      retryable: examErrorRetryable("INVALID_RESPONSE", response.status),
    });
  }
  if (!response.ok || payload?.ok === false) {
    const code = String(payload?.code || payload?.errorCode || `HTTP_${response.status}`);
    const detail = String(payload?.error || payload?.message || "Không thể tải nội dung kiểm tra.");
    throw new ExamLoadError(detail, {
      code,
      retryable: examErrorRetryable(code, response.status),
    });
  }
  return payload as T;
};

/** Validate a listBanks payload: banks must be an array (empty is a real
 *  empty only when the server actually said so). */
export const examBanksFromPayload = <T>(payload: unknown): T[] => {
  const banks = (payload as any)?.banks;
  if (!Array.isArray(banks)) {
    throw new ExamLoadError("Danh sách kỳ kiểm tra không đúng định dạng.", {
      code: "INVALID_RESPONSE",
      retryable: true,
    });
  }
  return banks as T[];
};

export interface SharedBankListLoader<T> {
  load: (key: string, loader: () => Promise<T>) => Promise<T>;
  clear: () => void;
}

/**
 * Shared in-flight + short fresh cache for bank lists, keyed by
 * endpoint+source+session fingerprint (caller's key). Concurrent callers
 * share one request; a success is cached briefly; a failure is never
 * cached, so manual retry always reaches the server. One automatic retry
 * for transient failures (error.retryable), never for auth/config/timeout.
 * A new key (new session/endpoint) always refetches.
 */
export const createSharedBankListLoader = <T>(options: {
  freshMs?: number;
  retryDelayMs?: number;
  now?: () => number;
  delay?: (ms: number) => Promise<void>;
} = {}): SharedBankListLoader<T> => {
  const freshMs = options.freshMs ?? EXAM_BANK_LIST_FRESH_MS;
  const retryDelayMs = options.retryDelayMs ?? 400;
  const now = options.now || Date.now;
  const delay = options.delay || ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const cache = new Map<string, { at: number; value: T }>();
  const inFlight = new Map<string, Promise<T>>();

  const loadWithRetry = async (loader: () => Promise<T>): Promise<T> => {
    try {
      return await loader();
    } catch (error: any) {
      if (error?.retryable !== true) throw error;
      await delay(retryDelayMs);
      return loader();
    }
  };

  return {
    load(key, loader) {
      const cached = cache.get(key);
      if (cached && now() - cached.at <= freshMs) return Promise.resolve(cached.value);
      const pending = inFlight.get(key);
      if (pending) return pending;
      const next = loadWithRetry(loader)
        .then(value => {
          cache.set(key, { at: now(), value });
          return value;
        })
        .finally(() => {
          if (inFlight.get(key) === next) inFlight.delete(key);
        });
      inFlight.set(key, next);
      return next;
    },
    clear() {
      cache.clear();
      inFlight.clear();
    },
  };
};

/** Fingerprint so cache keys never hold a raw session token. */
export const examSessionFingerprint = (token: string): string => {
  let hash = 2166136261;
  for (let i = 0; i < token.length; i++) {
    hash = Math.imul(hash ^ token.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(36);
};

/** Merge a (possibly partial) fresh list over previously loaded exams:
 *  fresh rows win, previously loaded rows missing from a partial reload
 *  are preserved instead of blanked. */
export const mergeExamLists = <T extends { id?: string }>(previous: T[], next: T[]): T[] => {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const exam of [...(next || []), ...(previous || [])]) {
    const key = String(exam?.id || "");
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(exam);
  }
  return out;
};

/**
 * Fold settled exam-source results into either the full list or an
 * ExamLoadError carrying whatever loaded. A rejected source is a failure
 * even when a sibling returned an empty list — never a fabricated zero.
 * `notConfigured` sources (e.g. mock folders unset on Production) are
 * excluded by the caller before this fold.
 */
export const combineExamSources = <T extends { id?: string }>(options: {
  exams: T[];
  failures: Array<{ source: ExamSourceName; reason: unknown }>;
}): T[] => {
  const { exams, failures } = options;
  if (!failures.length) return exams;
  const labels: Record<ExamSourceName, string> = {
    official: "kiểm tra chính thức",
    mock: "thi thử",
    assessment: "danh sách kỳ kiểm tra của máy chủ",
  };
  const failedSources = failures.map(failure => failure.source);
  throw new ExamLoadError(
    `Chưa tải được ${failedSources.map(source => labels[source]).join(", ")}; ` +
      "danh sách đang hiển thị có thể chưa đầy đủ, không đồng nghĩa chưa có kỳ kiểm tra.",
    {
      code: "EXAM_SOURCE_FAILED",
      retryable: failures.some(failure => (failure.reason as any)?.retryable === true),
      partial: exams,
      failedSources,
    },
  );
};

export interface ExamLoadDisplay {
  /** True when the source failed (error, or stale-with-error). */
  failed: boolean;
  /** True while the first load is still in flight. */
  loading: boolean;
  heading: string;
  /** Message for the exams section; null when a real list/empty renders. */
  notice: string | null;
  /** Report exam select placeholder; null when exams are selectable. */
  reportPlaceholder: string | null;
}

/**
 * How Admin must present the exam list for a given load state. Failure
 * with nothing loaded is "chưa tải được", never "(0)" / "chưa có kỳ";
 * failure with data loaded keeps the count and flags it stale; a real
 * server-empty list is the only "(0)".
 */
export const examLoadDisplay = (
  state: { status?: string; error?: string } | undefined,
  examCount: number,
): ExamLoadDisplay => {
  const status = state?.status || "";
  const failed = status === "error" || (status === "stale" && Boolean(state?.error));
  const loading = status === "loading" || (status === "stale" && !state?.error && examCount === 0);
  if (failed && examCount === 0) {
    return {
      failed,
      loading: false,
      heading: "KỲ KIỂM TRA (chưa tải được)",
      notice: "Chưa tải được danh sách kỳ kiểm tra từ máy chủ. Đây là lỗi tải, không phải chưa có kỳ kiểm tra nào.",
      reportPlaceholder: "Chưa tải được kỳ kiểm tra",
    };
  }
  if (failed) {
    return {
      failed,
      loading: false,
      heading: `KỲ KIỂM TRA (${examCount})`,
      notice: "Chưa tải lại được danh sách kỳ kiểm tra; danh sách dưới đây là bản đã tải trước đó và có thể chưa đầy đủ.",
      reportPlaceholder: null,
    };
  }
  if (loading && examCount === 0) {
    return {
      failed: false,
      loading: true,
      heading: "KỲ KIỂM TRA (đang tải…)",
      notice: "Đang tải danh sách kỳ kiểm tra từ máy chủ…",
      reportPlaceholder: "Đang tải kỳ kiểm tra…",
    };
  }
  return {
    failed: false,
    loading: false,
    heading: `KỲ KIỂM TRA (${examCount})`,
    notice: examCount === 0 ? "Chưa có kỳ kiểm tra nào trong dữ liệu đã tải." : null,
    reportPlaceholder: null,
  };
};
