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

/** Business identity of an exam across sources: the bank/exam id, never
 *  the source that happened to deliver it. The same kỳ arriving as a
 *  backend exam and as an Apps Script bank (or in both mock and official
 *  lists) is one exam, not two startable cards. */
export const examBusinessKey = (exam: any): string =>
  String(exam?.bankId || exam?.id || "");

/** Diacritic/punctuation-insensitive title identity. File extensions,
 *  "(n câu)" suffixes and repeated kind prefixes ("Thi thử:", "Kiểm tra
 *  chính thức:") are delivery artefacts, not a different kỳ. */
export const normalizeExamTitleKey = (value: unknown): string => {
  let text = String(value || "")
    .replace(/\.(xlsx?|docx?|pptx?|pdf|json)$/i, "")
    .replace(/\s*\(\d+\s*câu\)\s*$/i, "")
    .toLocaleLowerCase("vi").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
  const prefix = /^(de thi thu|thi thu|kiem tra chinh thuc|kiem tra)\s+/;
  while (prefix.test(text) && text.replace(prefix, "").trim()) text = text.replace(prefix, "").trim();
  return text;
};

const examKindOf = (e: any): "mock" | "official" | "unknown" => {
  const signals = [e?.assessmentType, e?.apiSource, e?.bankMode, e?.mode]
    .map(v => String(v || "").toLowerCase()).filter(Boolean);
  if (signals.includes("mock")) return "mock";
  if (signals.some(v => ["official", "exam"].includes(v))) return "official";
  return "unknown";
};
const examTime = (v: any): number | null => {
  const t = Date.parse(String(v || ""));
  // Bank rows without a window are mapped to epoch/max-date sentinels;
  // those mean "no window stated", never a real 1970/9999 kỳ.
  if (!Number.isFinite(t) || t <= 0 || t >= Date.parse("9000-01-01T00:00:00Z")) return null;
  return t;
};
const examWindow = (e: any) => ({
  start: examTime(e?.startDate || e?.startsAt || e?.openAt || e?.startAt),
  end: examTime(e?.endDate || e?.endsAt || e?.closeAt || e?.endAt),
});
/** Local (UTC+7) calendar day bucket: copies of one kỳ may carry the
 *  window minutes apart, but a same-title kỳ on another day is a
 *  different kỳ (e.g. next month) and must never collapse. */
const dayBucket = (t: number | null) => t === null ? null : Math.floor((t + 7 * 3600e3) / 86400e3);
const audienceSets = (e: any): string[][] => [
  e?.assignedUserIds, e?.recipientUserIds, e?.participantUserIds,
  e?.assignedVillageIds, e?.assignedMilitiaCategories,
  e?.assignedUnitIds, e?.assignedOrganizationIds,
].map(v => (Array.isArray(v) ? v.map(String).filter(Boolean) : []));
const targetKeys = (e: any): string[] => (Array.isArray(e?.targets) ? e.targets : [])
  .map((t: any) => normalizeExamTitleKey(typeof t === "string" ? t : `${t?.key || ""} ${t?.label || ""}`))
  .filter(Boolean);
/** Two same-title rows are the same kỳ only when kind, window and
 *  audience are compatible. A mock and an official exam sharing a title
 *  stay two cards; disjoint village/category audiences stay separate;
 *  an unstated window/audience on one copy does not split the kỳ. */
const sameExamBusiness = (a: any, b: any): boolean => {
  const title = normalizeExamTitleKey(a?.title);
  if (!title || title !== normalizeExamTitleKey(b?.title)) return false;
  const ka = examKindOf(a), kb = examKindOf(b);
  if ((ka === "mock") !== (kb === "mock")) return false;
  const wa = examWindow(a), wb = examWindow(b);
  if (dayBucket(wa.start) !== null && dayBucket(wb.start) !== null
    && dayBucket(wa.start) !== dayBucket(wb.start)) return false;
  if (dayBucket(wa.end) !== null && dayBucket(wb.end) !== null
    && dayBucket(wa.end) !== dayBucket(wb.end)) return false;
  const setsA = audienceSets(a), setsB = audienceSets(b);
  for (let i = 0; i < setsA.length; i++) {
    if (setsA[i].length && setsB[i].length && !setsA[i].some(v => setsB[i].includes(v))) return false;
  }
  const ta = targetKeys(a), tb = targetKeys(b);
  if (ta.length && tb.length && !ta.some(v => tb.includes(v))) return false;
  return true;
};
/** A row delivered by an Apps Script bank (listBanks -> bankToExam) is
 *  started via that bank backend's startAttempt, never via the app
 *  backend's exam-attempts/start (which knows only assessment exams and
 *  answers EXAM_NOT_FOUND for bank ids). Only assessment rows created
 *  in the app backend are backend exams. */
export const isBackendExamRow = (exam: any): boolean =>
  Boolean(exam) && exam.createdBy !== "legacy_apps_script"
  && !exam.bankMode && !exam.bankStatus;

export const examAliasIds = (exam: any): string[] => [...new Set([
  exam?.bankId, exam?.id, ...(Array.isArray(exam?.duplicateIds) ? exam.duplicateIds : []),
].map(v => String(v || "")).filter(Boolean))];
export const examMatchesId = (exam: any, id: unknown): boolean =>
  Boolean(id) && examAliasIds(exam).includes(String(id));

const mergeExamDuplicate = (prev: any, exam: any, preferFirst: boolean): any => {
  // A mock signal on any same-id duplicate wins: an ambiguous bank is
  // never presented (or started) as an official exam. (Same-title
  // mock/official pairs never reach here; they stay separate cards.)
  const mock = examKindOf(prev) === "mock" || examKindOf(exam) === "mock";
  const score = (e: any) => (e?.backendExam ? 4 : 0)
    + (audienceSets(e).some(s => s.length) ? 2 : 0)
    + (["published", "active", "open"].includes(String(e?.lifecycleStatus || e?.status || "").toLowerCase()) ? 1 : 0);
  const winner = preferFirst ? prev
    : score(exam) > score(prev) ? exam
    : score(prev) > score(exam) ? prev
    : (Date.parse(String(exam?.updatedAt || "")) || 0) > (Date.parse(String(prev?.updatedAt || "")) || 0) ? exam : prev;
  const other = winner === exam ? prev : exam;
  const union = (x: any, y: any) => [...new Set([...(Array.isArray(x) ? x : []), ...(Array.isArray(y) ? y : [])].map(String).filter(Boolean))];
  const merged: any = { ...other, ...winner };
  // Fill/union audience + targets so merging never narrows who the kỳ
  // is for, and keep every alias id so attempts/deep-links recorded
  // against a duplicate copy still resolve to the one card.
  for (const field of ["assignedUserIds", "recipientUserIds", "participantUserIds",
    "assignedVillageIds", "assignedMilitiaCategories", "assignedUnitIds", "assignedOrganizationIds"]) {
    const values = union(winner[field], other[field]);
    if (values.length) merged[field] = values;
  }
  // allowedUnits: empty means open, so an open copy wins over a
  // restricted duplicate; two restricted copies union (never narrow).
  const winnerUnits = Array.isArray(winner.allowedUnits) ? winner.allowedUnits : [];
  const otherUnits = Array.isArray(other.allowedUnits) ? other.allowedUnits : [];
  merged.allowedUnits = (!winnerUnits.length || !otherUnits.length) ? [] : union(winnerUnits, otherUnits);
  const targets = [...(Array.isArray(winner.targets) ? winner.targets : []),
    ...(Array.isArray(other.targets) ? other.targets : [])];
  merged.targets = targets.filter((t: any, i: number) =>
    targets.findIndex((x: any) => normalizeExamTitleKey(typeof x === "string" ? x : `${x?.key || ""} ${x?.label || ""}`)
      === normalizeExamTitleKey(typeof t === "string" ? t : `${t?.key || ""} ${t?.label || ""}`)) === i);
  if (!examWindow(merged).start && examWindow(other).start) {
    merged.startDate = other.startDate || other.startsAt || other.openAt || other.startAt;
  }
  if (!examWindow(merged).end && examWindow(other).end) {
    merged.endDate = other.endDate || other.endsAt || other.closeAt || other.endAt;
  }
  merged.duplicateIds = [...new Set([...examAliasIds(prev), ...examAliasIds(exam)])]
    .filter(id => id !== examBusinessKey(merged));
  if (mock) { merged.assessmentType = "mock"; merged.apiSource = "mock"; merged.bankMode = "mock"; }
  return merged;
};

/** One row per business kỳ: same bank/exam id, or same normalized title
 *  with compatible kind/window/audience under a different id (backend
 *  exam vs Apps Script bank, or a kỳ created twice). A backend row
 *  (audience/window SSOT) wins over a bank row; bank targets and every
 *  alias id are preserved. Same title on another day, for a disjoint
 *  audience, or as mock vs official remains a distinct kỳ. */
export const dedupeExamsByBusinessKey = <T extends Record<string, any>>(rows: T[]): T[] => {
  const out: any[] = [];
  for (const exam of rows || []) {
    if (!exam || !examBusinessKey(exam)) continue;
    const idx = out.findIndex(prev =>
      examAliasIds(prev).includes(examBusinessKey(exam))
      || examAliasIds(exam).includes(examBusinessKey(prev))
      || sameExamBusiness(prev, exam));
    if (idx < 0) out.push(exam);
    else out[idx] = mergeExamDuplicate(out[idx], exam, false);
  }
  return out as T[];
};

/** Merge a (possibly partial) fresh list over previously loaded exams:
 *  fresh rows win by business kỳ (id or same-title identity), previously
 *  loaded rows missing from a partial reload are preserved instead of
 *  blanked. Preserved rows are stale: callers must not start them while
 *  their source is failed. */
export const mergeExamLists = <T extends { id?: string }>(previous: T[], next: T[]): T[] => {
  const out: any[] = [];
  for (const exam of [...(next || []), ...(previous || [])]) {
    if (!exam || !examBusinessKey(exam)) { if (exam) out.push(exam); continue; }
    const idx = out.findIndex(prev =>
      examAliasIds(prev).includes(examBusinessKey(exam))
      || examAliasIds(exam).includes(examBusinessKey(prev))
      || sameExamBusiness(prev, exam));
    if (idx < 0) out.push(exam);
    else out[idx] = mergeExamDuplicate(out[idx], exam, true);
  }
  return out as T[];
};

/** EXAM-02 start gate: a stale/preserved list is display-only. Starting
 *  requires the exam's own source to have loaded successfully in this
 *  session (backend exams included), a non-fallback bank for official
 *  exams, and a finished list load. Returns a block reason or null. */
export const examStartBlockReason = (input: {
  exam: any;
  mode: "official" | "mock";
  sourceErrors: { mock: boolean; official: boolean };
  examsLoading?: boolean;
  inFreshList?: boolean;
}): string | null => {
  const { exam, mode, sourceErrors } = input;
  if (!exam || !examBusinessKey(exam)) return "Kỳ kiểm tra chưa được xác nhận từ máy chủ.";
  if (mode === "official" && examBusinessKey(exam).startsWith("fallback_"))
    return "Nguồn đề dự phòng không được dùng cho kiểm tra chính thức.";
  if (input.examsLoading)
    return "Danh sách kỳ đang tải; đồng chí chờ xác nhận từ máy chủ trước khi bắt đầu.";
  if (input.inFreshList === false)
    return "Kỳ kiểm tra này không còn trong danh sách vừa tải từ máy chủ. Đồng chí tải lại danh sách trước khi bắt đầu.";
  if ((mode === "official" && sourceErrors.official) || (mode === "mock" && sourceErrors.mock))
    return "Danh sách kỳ đang hiển thị chưa được xác nhận lại từ máy chủ. Đồng chí tải lại danh sách trước khi bắt đầu.";
  return null;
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
