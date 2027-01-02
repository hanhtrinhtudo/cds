import { apiClient } from "./apiClient";
import { cachedRead, invalidateReadCache, tokenFingerprint } from "../utils/readCache";
import { isVerifiedTestPreview, previewEnvValue, VERIFIED_TEST_BACKEND_URL, VERIFIED_TEST_MOCK_EXAM_URL, VERIFIED_TEST_OFFICIAL_EXAM_URL } from "../config/previewBackend";
import { Exam, ExamAttempt, Question, QuestionType } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { cdsLegacyService } from "./cdsLegacyService";
import { cleanExamTitle, cleanExplanation } from "../utils/display";
import { normalizeOfficialSubmitResponse } from "../utils/officialExamSubmit";
import { normalizeMockLeaderboardPayload } from "../utils/leaderboard";
import { classifyOfficialScore, examAssessmentType, isOfficialPass, roundScore } from "../utils/assessment";
import { legacyResultsToAttempts, mergeExamHistory } from "../utils/examHistoryRestore";
import { authService } from "./authService";
import {
  examWindowLabel, normalizeExamWindowValue, resolveExamQuestionCount,
} from "../utils/examMeta";
import {
  dedupeExamsByBusinessKey,
  EXAM_ASSESSMENT_TIMEOUT_MS, EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS,
  ExamLoadError, combineExamSources, createSharedBankListLoader,
  examBanksFromPayload, examSessionFingerprint, postTestExamAction,
} from "../utils/examBankLoad";
export { normalizeOfficialSubmitResponse };
export { ExamLoadError };

export interface ExamTarget {
  key: string;
  label: string;
  questionCount?: number | null;
}

export interface ExamBank {
  bankId: string;
  title: string;
  folderId: string;
  mode: "mock" | "exam" | string;
  status: "open" | "upcoming" | "closed" | string;
  statusLabel: string;
  startAt: string;
  endAt: string;
  startAtLocal: string;
  endAtLocal: string;
  durationSec: number;
  /** Số câu cấu hình riêng; null = kỳ không cấu hình riêng. */
  totalOverride: number | null;
  /** Số câu thực tế backend đếm từ ngân hàng sẽ cấp; null = chưa xác định
   *  (không mặc định 50), 0 = ngân hàng trống/không hợp lệ. */
  questionCount: number | null;
  configuredQuestionCount?: number | null;
  actualQuestionCount?: number | null;
  eligibleQuestionCount?: number | null;
  questionCountValid?: boolean;
  targets: Array<string | ExamTarget>;
  allowedUnits?: string[];
  apiSource: "official" | "mock";
  mockFileId?: string;
  allowReview?: boolean;
  mockFileType?: string;
}

export interface ExamWithBank extends Exam {
  bankId: string;
  bankMode: "mock" | "exam" | string;
  bankStatus: string;
  statusLabel: string;
  startAtLocal: string;
  endAtLocal: string;
  durationSec: number;
  targets: ExamTarget[];
  allowedUnits?: string[];
  folderId?: string;
  apiSource: "official" | "mock";
}

export interface LegacyExamQuestion {
  id: string | number;
  text: string;
  opts: string[];
  correct: number;
  topic?: string;
  topicId?: string;
  lessonId?: string;
  lessonTitle?: string;
  source?: string;
  versionLabel?: string;
  questionType?: string;
  explanation?: string;
}

export interface ExamQuestionsResponse {
  ok: boolean;
  bankId: string;
  title: string;
  durationSec: number;
  total: number;
  target?: string;
  questions: LegacyExamQuestion[];
  /** Server attempt holding the frozen snapshot (TEST/assessment bank). */
  attemptId?: string;
  startedAt?: string;
}

export interface ExamAnswerPayload {
  no: number;
  qid: string | number;
  qtext: string;
  opts: string[];
  chosen: number;
  chosenText: string;
  correctIndex: number;
  correctText: string;
  ok: boolean;
  topic?: string;
}

export interface SubmitExamPayload {
  action: "submit";
  /** Mã lượt làm ổn định qua các lần thử lại; máy chủ dùng để chống ghi trùng. */
  attemptId?: string;
  bankId: string;
  userId: string;
  username: string;
  userName: string;
  userUnit: string;
  correct: number;
  wrong: number;
  skip: number;
  total: number;
  spentSec: number;
  device: string;
  userAgent: string;
  answers: ExamAnswerPayload[];
  extra: Record<string, unknown>;
}

export interface SubmitExamResponse {
  ok: boolean;
  attemptId: string;
  ts: string;
  pct: number;
  score?: number;
  classification?: string;
  passed?: boolean;
  correct?: number;
  wrong?: number;
  skip?: number;
  total?: number;
  idempotent?: boolean;
  [key: string]: unknown;
}

export interface ResultSummaryParams {
  bank?: string;
  user?: string;
  unit?: string;
  apiSource?: "official" | "mock";
}

export interface LeaderboardParams {
  bank?: string;
  scope: "user" | "unit";
  limit?: number;
  bestOf?: string;
  apiSource?: "official" | "mock";
}

export interface LeaderboardResponse {
  ok: boolean;
  scope: "user" | "unit";
  bank: string;
  bestOf?: string;
  items: any[];
  /** Chỉ nguồn thi thử: true khi nguồn chưa mở bảng xếp hạng (khác bảng trống). */
  unsupported?: boolean;
  apiSource?: "official" | "mock";
  errorCode?: string;
  [key: string]: unknown;
}

let fallbackUsed = false;
// Apps Script listBanks is slow (seconds) and App + learner exam screen both
// request it; without sharing, duplicate concurrent calls contend and the
// screen sits in loading. Share in-flight calls and cache briefly per
// endpoint+source+session fingerprint (BUG-B3-02: a new session or a
// different endpoint always refetches; failures are never cached, so
// retry reaches the server; one auto-retry for transient failures).
const BANK_LIST_TIMEOUT_MS = EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS;
const bankListLoader = createSharedBankListLoader<ExamBank[]>();
const bankListKey = (apiSource: "official" | "mock") => {
  let token = "";
  try { token = localStorage.getItem("app_auth_token") || ""; } catch { token = ""; }
  const endpoint = apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl();
  return `${endpoint}|${apiSource}|${examSessionFingerprint(token)}`;
};
const sharedBankList = (apiSource: "official" | "mock", load: () => Promise<ExamBank[]>): Promise<ExamBank[]> =>
  bankListLoader.load(bankListKey(apiSource), load);
export const clearExamBankListCache = () => bankListLoader.clear();
const fetchWithTimeout = async (input: string, init: RequestInit = {}, timeoutMs = 25_000): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try { return await fetch(input, { ...init, signal: controller.signal }); }
  catch (error: any) {
    if (error?.name === "AbortError") {
      throw new ExamLoadError("Máy chủ kiểm tra phản hồi quá lâu; chưa tải được danh sách kỳ kiểm tra.", { code: "EXAM_TIMEOUT" });
    }
    throw new ExamLoadError("Không kết nối được máy chủ kiểm tra.", { code: "NETWORK_ERROR", retryable: true });
  } finally { clearTimeout(timer); }
};
const inFlightSubmits = new Map<string, Promise<SubmitExamResponse>>();
let mockApiError = false;
const mockBankRegistry = new Map<string, ExamBank>();

const env = (key: string) => previewEnvValue(key);
export const getOfficialExamApiUrl = () => env("VITE_EXAM_API_URL") || env("VITE_LEGACY_CDS_API_URL");
export const getMockExamApiUrl = () => {
  const mock = env("VITE_MOCK_EXAM_API_URL") || env("VITE_TRY_EXAM_API_URL");
  if (mock) return mock;
  // WP-03/WP-04 TEST pin: both sources intentionally use the verified TEST
  // backend and are separated by mode. Outside that verified pin, never
  // silently route mock traffic to the official endpoint. WP-06 FIX-07:
  // the pin is "" outside a deploy-preview build, so require it non-empty
  // — an unconfigured official endpoint must not equal an absent pin.
  return VERIFIED_TEST_BACKEND_URL !== ""
    && getOfficialExamApiUrl() === VERIFIED_TEST_BACKEND_URL ? VERIFIED_TEST_BACKEND_URL : "";
};

const actionUrl = (action: string, params: Record<string, unknown> = {}, apiSource: "official" | "mock" = "official") => {
  const base = apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl();
  if (!base) throw new ExamLoadError("Chưa cấu hình kết nối kiểm tra.", { code: "BACKEND_NOT_CONFIGURED" });
  const url = new URL(base);
  url.searchParams.set("action", action);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value) !== "") url.searchParams.set(key, String(value));
  });
  const finalUrl = url.toString();
  return finalUrl;
};

/** WP-03 EXAM-01: on Deploy Preview both exam sources are pinned to the
 * verified TEST Apps Script. That backend requires the caller's session
 * and serves the assessment bank, so requests go as POST with the token in
 * the body (never a Production exam/mock deployment, never a Drive bank). */
export const isTestExamBackend = (apiSource: "official" | "mock" = "official") =>
  VERIFIED_TEST_BACKEND_URL !== ""
  && (apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl()) === VERIFIED_TEST_BACKEND_URL;
/** WP-06: Preview ghim đúng backend TEST độc lập Kiểm tra/Thi thử; luồng
 *  startAttempt/submit đi qua postExamAction như Production nhưng tới
 *  endpoint TEST, fail-closed ngoài deploy-preview build. */
export const isPinnedTestExamBackend = (apiSource: "official" | "mock" = "official") =>
  apiSource === "mock"
    ? VERIFIED_TEST_MOCK_EXAM_URL !== "" && getMockExamApiUrl() === VERIFIED_TEST_MOCK_EXAM_URL
    : VERIFIED_TEST_OFFICIAL_EXAM_URL !== "" && getOfficialExamApiUrl() === VERIFIED_TEST_OFFICIAL_EXAM_URL;

const postTestJson = async <T>(
  action: string,
  params: Record<string, unknown> = {},
  apiSource: "official" | "mock" = "official",
  timeoutMs = 25_000,
): Promise<T> => {
  const base = apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl();
  let token: string | null = null;
  try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
  return postTestExamAction<T>({
    endpoint: base, action, mode: apiSource, token, params, timeoutMs,
  });
};

const getJson = async <T>(
  action: string,
  params: Record<string, unknown> = {},
  apiSource: "official" | "mock" = "official",
  timeoutMs = 25_000,
): Promise<T> => {
  if (isTestExamBackend(apiSource)) return postTestJson<T>(action, params, apiSource, timeoutMs);
  const response = await fetchWithTimeout(actionUrl(action, params, apiSource), { method: "GET", cache: "no-store" }, timeoutMs);
  const text = await response.text().catch(() => "");
  let payload: any;
  try { payload = JSON.parse(text); } catch {
    throw new ExamLoadError("Máy chủ kiểm tra trả về dữ liệu không đúng định dạng.", { code: "INVALID_RESPONSE", retryable: response.ok });
  }
  if (!response.ok || payload?.ok === false) {
    const code = String(payload?.code || payload?.errorCode || `HTTP_${response.status}`);
    throw new ExamLoadError(String(payload?.error || "Không thể tải nội dung kiểm tra."), {
      code,
      retryable: response.status >= 500 || response.status === 408 || response.status === 429,
    });
  }
  return payload as T;
};

const getText = async (action: string, params: Record<string, unknown>, apiSource: "official" | "mock") => {
  if (isTestExamBackend(apiSource)) return JSON.stringify(await postTestJson(action, params, apiSource));
  const response = await fetchWithTimeout(actionUrl(action, params, apiSource), { method: "GET", cache: "no-store" });
  if (!response.ok) throw new Error("Không thể tải nội dung kiểm tra.");
  return response.text();
};

const newAttemptId = () =>
  `attempt_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`;

/** POST action tới backend Kiểm tra/Thi thử độc lập (token trong body). */
const postExamAction = async <T>(
  action: string,
  body: Record<string, unknown>,
  apiSource: "official" | "mock",
  timeoutMs = 60_000,
): Promise<T> => {
  let token: string | null = null;
  try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
  const response = await fetchWithTimeout(actionUrl(action, {}, apiSource), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...body, action, token }),
    cache: "no-store",
  }, timeoutMs);
  const text = await response.text().catch(() => "");
  let payload: any;
  try { payload = JSON.parse(text); } catch {
    throw new ExamLoadError("Máy chủ kiểm tra trả về dữ liệu không đúng định dạng.", { code: "INVALID_RESPONSE", retryable: response.ok });
  }
  if (!response.ok || payload?.ok === false) {
    const code = String(payload?.error || `HTTP_${response.status}`);
    const messages: Record<string, string> = {
      official_attempt_already_completed: "Đồng chí đã hoàn thành lượt kiểm tra chính thức của kỳ này. Kiểm tra lại chỉ mở khi quản lý cấp phép theo nhiệm vụ/quyết định; kết quả gốc được giữ nguyên.",
      retake_not_authorized: "Chưa có phép kiểm tra lại hợp lệ cho kỳ này (cần nhiệm vụ/quyết định quản lý và kết quả gốc đã hoàn thành).",
      forbidden: "Tài khoản không có quyền thực hiện thao tác này trong phạm vi đơn vị quản lý.",
      user_not_found: "Không tìm thấy tài khoản người học đang hoạt động để cấp phép kiểm tra lại.",
      learner_left_force: "Người học đã ra khỏi lực lượng nên không được kiểm tra lại; kết quả lịch sử vẫn được giữ nguyên để tra cứu.",
    };
    throw new ExamLoadError(messages[code] || String(payload?.error || "Không thể mở bài kiểm tra."), {
      code,
      retryable: response.status >= 500,
    });
  }
  return payload as T;
};

const normalizeTargets = (value: unknown): ExamTarget[] => {
  if (Array.isArray(value)) return value.map(item => {
    if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      return { key: String(row.key || row.id || row.value || ""), label: String(row.label || row.name || row.key || ""), questionCount: row.questionCount === undefined || row.questionCount === null || row.questionCount === "" ? null : Number(row.questionCount) };
    }
    return { key: String(item), label: String(item) };
  }).filter(item => item.key);
  if (typeof value === "string") return value.split(/[,;|]/).map(item => item.trim()).filter(Boolean).map(item => ({ key: item, label: item }));
  return [];
};

const mockFolders = () => [
  { key: "DQTV", label: "Dân quân tự vệ", folderId: env("VITE_BANK_DQTV") },
  { key: "LLTT", label: "Lực lượng thường trực", folderId: env("VITE_BANK_LLTT") }
].filter(item => item.folderId);

export const normalizeMockBanks = (
  payload: unknown,
  target: { key: string; label: string; folderId: string }
): ExamBank[] => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rows = Array.isArray(source.banks) ? source.banks : Array.isArray(source.items) ? source.items : [];
  const seenFiles = new Set<string>();
  return rows.filter(item => { const row = item && typeof item === "object" ? item as Record<string, unknown> : {}; const fid = String(row.id || row.fileId || row.bankId || ""); if (!fid || seenFiles.has(fid)) return false; seenFiles.add(fid); return true; }).map((item, index) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const fileId = String(row.id || row.fileId || row.bankId || "");
    // R01: số câu thực tế do backend đếm từ sheet ngân hàng. Backend cũ
    // không trả số câu -> null (chưa xác định, khóa mở), không mặc định 50.
    const rawCount = row.questionCount ?? row.totalQuestions ?? row.total ?? row.count;
    const questionCount = rawCount === undefined || rawCount === null || rawCount === ""
      ? null : Number(rawCount);
    const rawConfigured = row.totalOverride ?? row.configuredQuestionCount;
    const totalOverride = rawConfigured === undefined || rawConfigured === null || rawConfigured === ""
      ? questionCount : Number(rawConfigured);
    const declaredDuration = Number(row.durationSec ?? row.durationSeconds);
    const durationSec = Number.isFinite(declaredDuration) && declaredDuration > 0 ? declaredDuration : 30 * 60;
    const title = cleanExamTitle(row.title || row.name, `Thi thử ${target.label}`);
    const bank: ExamBank = {
      bankId: `mock_${target.key}_${fileId || index + 1}`,
      title: title.toLocaleLowerCase("vi").startsWith("thi thử") ? title : `Thi thử ${target.label} — ${title}`,
      folderId: target.folderId,
      mode: "mock",
      status: "open",
      statusLabel: "SẴN SÀNG",
      startAt: "",
      endAt: "",
      startAtLocal: "Không giới hạn",
      endAtLocal: "Không giới hạn",
      durationSec,
      totalOverride,
      questionCount,
      actualQuestionCount: questionCount,
      configuredQuestionCount: totalOverride,
      eligibleQuestionCount: row.eligibleQuestionCount === undefined || row.eligibleQuestionCount === null
        ? undefined : Number(row.eligibleQuestionCount),
      questionCountValid: typeof row.questionCountValid === "boolean" ? row.questionCountValid : undefined,
      targets: [{ key: target.key, label: target.label, questionCount }],
      apiSource: "mock",
      mockFileId: fileId,
      mockFileType: String(row.type || row.mimeType || "")
    };
    mockBankRegistry.set(bank.bankId, bank);
    return bank;
  }).filter(bank => Boolean(bank.mockFileId));
};

export const normalizeMockQuestions = (
  payload: unknown,
  bank: ExamBank,
  target?: string
): ExamQuestionsResponse => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rows = Array.isArray(source.questions) ? source.questions : Array.isArray(payload) ? payload : [];
  const letters = ["A", "B", "C", "D"];
  const questions: LegacyExamQuestion[] = rows.map((item, index) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const optionSource = row.options;
    const opts = Array.isArray(optionSource)
      ? optionSource.map(String)
      : letters.map(letter => String(optionSource && typeof optionSource === "object" ? (optionSource as Record<string, unknown>)[letter] || "" : "")); // giữ vị trí A-D, không dịch chỉ số đáp án
    const rawAnswer = row.answer ?? row.correct ?? -1;
    const correct = typeof rawAnswer === "string" && letters.includes(rawAnswer.toUpperCase())
      ? letters.indexOf(rawAnswer.toUpperCase())
      : Number(rawAnswer);
    return {
      id: String(row.id || `${bank.bankId}_${index + 1}`),
      text: String(row.question || row.text || ""),
      opts,
      correct,
      topic: String(row.topic || row.topicTitle || target || "Thi thử"),
      topicId: String(row.topicId || ""),
      lessonId: String(row.lessonId || ""),
      lessonTitle: String(row.lessonTitle || row.lesson || ""),
      source: String(row.source || row.reference || ""),
      versionLabel: String(row.versionLabel || row.version || ""),
      questionType: String(row.questionType || row.type || "single"),
      explanation: String(row.explanation || "")
    };
  }).filter(question => question.text && question.opts.length >= 2 && question.opts.every(Boolean) && Number.isInteger(question.correct) && (question.correct === -1 || (question.correct >= 0 && question.correct < question.opts.length && question.opts[question.correct]))); // correct=-1: đáp án máy chủ giữ (thi thử tính điểm)
  const seenQ = new Set<string>(); const uniqueQuestions = questions.filter(q=>{const k=String(q.id);if(seenQ.has(k))return false;seenQ.add(k);return true;});
  return {
    ok: uniqueQuestions.length > 0,
    bankId: bank.bankId,
    title: bank.title,
    durationSec: bank.durationSec,
    total: uniqueQuestions.length,
    target,
    attemptId: String(source.attemptId || "") || undefined,
    startedAt: String(source.startedAt || "") || undefined,
    questions: uniqueQuestions
  };
};

export const normalizeMockSubmitResponse = (payload: unknown, request: SubmitExamPayload): SubmitExamResponse => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const serverCorrect = Number(source.correct ?? source.score);
  const serverTotal = Number(source.total ?? request.total);
  const pct = serverTotal > 0 && Number.isFinite(serverCorrect)
    ? Math.round((serverCorrect / serverTotal) * 100) : NaN;
  const attemptId = String(source.attemptId || source.id || "");
  const confirmed = (source.ok === true || source.success === true) && Boolean(attemptId)
    && Number.isFinite(pct);
  return {
    ...source,
    ok: confirmed && source.ok !== false && source.success !== false,
    attemptId,
    ts: String(source.ts || source.timestamp || new Date().toISOString()),
    pct: Number(source.pct ?? source.percent ?? pct),
    apiSource: "mock"
  };
};

export const normalizeMockResults = (payload: unknown) => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  if (source.ok === false) {
    throw new Error(`Máy chủ Thi thử chưa trả được kết quả (${String(source.error || "unknown_action")}). Chủ sở hữu Apps Script Thi thử cần kiểm tra action myResults/leaderboard và sheet kết quả.`);
  }
  const rows = Array.isArray(source.rows) ? source.rows : Array.isArray(source.items) ? source.items : Array.isArray(source.results) ? source.results : [];
  return { ok: true, items: rows, apiSource: "mock", sourceAction: "myResults" };
};

/**
 * Bảng xếp hạng thi thử: nguồn chưa hỗ trợ được trả về với unsupported=true
 * (xem utils/leaderboard) để giao diện báo rõ, không coi như bảng trống.
 */
export const normalizeMockLeaderboard = (payload: unknown, params: LeaderboardParams): LeaderboardResponse =>
  normalizeMockLeaderboardPayload(payload, params);

/** Chuẩn hóa một dòng listBanks (Kiểm tra/Thi thử): giữ nguyên số câu
 *  thực tế/cấu hình để phân giải nhất quán, cửa sổ không giới hạn/không
 *  hợp lệ/sentinel -> "" + nhãn "Không giới hạn" (R01/R03). */
export const normalizeExamBankRow = (bank: ExamBank, apiSource: "official" | "mock"): ExamBank => {
  const raw = bank as unknown as Record<string, unknown>;
  const numOrNull = (v: unknown) => v === undefined || v === null || v === "" ? null : Number(v);
  const startAt = normalizeExamWindowValue(bank.startAt);
  const endAt = normalizeExamWindowValue(bank.endAt);
  return {
    ...bank,
    title: cleanExamTitle(bank.title),
    apiSource,
    mode: apiSource === "mock" ? "mock" : bank.mode,
    startAt, endAt,
    startAtLocal: examWindowLabel(startAt, bank.startAtLocal),
    endAtLocal: examWindowLabel(endAt, bank.endAtLocal),
    questionCount: numOrNull(raw.questionCount),
    totalOverride: numOrNull(raw.totalOverride),
    configuredQuestionCount: numOrNull(raw.configuredQuestionCount ?? raw.totalOverride),
    actualQuestionCount: numOrNull(raw.actualQuestionCount ?? raw.questionCount),
    eligibleQuestionCount: raw.eligibleQuestionCount === undefined || raw.eligibleQuestionCount === null
      ? undefined : Number(raw.eligibleQuestionCount),
    questionCountValid: typeof raw.questionCountValid === "boolean" ? raw.questionCountValid : undefined,
    targets: normalizeTargets(bank.targets),
  };
};

export const bankToExam = (bank: ExamBank): ExamWithBank => ({
  id: bank.bankId,
  bankId: bank.bankId,
  title: cleanExamTitle(bank.title),
  description: bank.mode === "mock" ? "Bài thi thử để tự đánh giá kết quả ôn luyện." : "Bài kiểm tra nhận thức của đơn vị.",
  topicIds: [],
  durationMinutes: Number(bank.durationSec) > 0 ? Math.ceil(Number(bank.durationSec) / 60) : 0,
  // 0 = chưa xác định/không hợp lệ; nhãn + khóa mở do resolveExamQuestionCount.
  questionCount: resolveExamQuestionCount(bank).count ?? 0,
  totalOverride: bank.totalOverride ?? null,
  configuredQuestionCount: bank.configuredQuestionCount ?? bank.totalOverride ?? null,
  actualQuestionCount: bank.actualQuestionCount ?? bank.questionCount ?? null,
  eligibleQuestionCount: bank.eligibleQuestionCount,
  questionCountValid: bank.questionCountValid,
  startDate: normalizeExamWindowValue(bank.startAt),
  endDate: normalizeExamWindowValue(bank.endAt),
  passingScore: 5,
  allowReview: bank.allowReview !== false,
  status: bank.status === "open" ? "active" : bank.status === "closed" ? "expired" : "inactive",
  lifecycleStatus: bank.status === "open" ? "published" : bank.status === "closed" ? "archived" : "scheduled",
  assessmentType: bank.apiSource === "mock" || bank.mode === "mock" ? "mock" : "official",
  createdBy: "legacy_apps_script",
  bankMode: bank.mode,
  bankStatus: bank.status,
  statusLabel: bank.statusLabel,
  startAtLocal: examWindowLabel(bank.startAt, bank.startAtLocal),
  endAtLocal: examWindowLabel(bank.endAt, bank.endAtLocal),
  durationSec: Number(bank.durationSec || 0),
  targets: normalizeTargets(bank.targets),
  allowedUnits: Array.isArray(bank.allowedUnits) ? bank.allowedUnits.map(String).filter(Boolean) : [],
  folderId: bank.folderId,
  apiSource: bank.apiSource
});

export const toUiQuestion = (question: LegacyExamQuestion, bankId: string, mode: "mock" | "official" = "official"): Question => ({
  id: String(question.id),
  topicId: question.topicId || bankId,
  type: (Object.values(QuestionType) as string[]).includes(String(question.questionType || "")) ? question.questionType as QuestionType : QuestionType.SINGLE,
  questionText: question.text,
  options: Array.isArray(question.opts) ? question.opts : [],
  correctAnswers: Number(question.correct) >= 0 ? [Number(question.correct)] : [],
  explanation: cleanExplanation((question as any).explanation),
  difficulty: "Trung bình",
  reference: question.source || "",
  tags: [question.topic || "Kiểm tra"],
  lessonId: question.lessonId || undefined,
  lessonTitle: question.lessonTitle || undefined,
  topicTitle: question.topic || undefined,
  source: question.source || undefined,
  versionLabel: question.versionLabel || undefined,
  assessmentTypes: [mode]
});

export const examService = {
  async getBanks(): Promise<ExamBank[]> {
    return sharedBankList("official", () => this.getBanksFresh());
  },

  async getBanksFresh(): Promise<ExamBank[]> {
    try {
      const payload = await getJson<{ ok: boolean; banks: ExamBank[] }>("listBanks", {}, "official", BANK_LIST_TIMEOUT_MS);
      const rows = examBanksFromPayload<ExamBank>(payload);
      const seenBanks = new Set<string>();
      const banks = rows.filter(bank => bank?.bankId && !seenBanks.has(String(bank.bankId)) && seenBanks.add(String(bank.bankId))).map(bank => normalizeExamBankRow(bank, "official"));
      fallbackUsed = false;
      return banks;
    } catch (error) {
      fallbackUsed = false;
      // Preserve code/retryable so the shared loader can auto-retry
      // transient failures and callers can tell auth/config from network.
      throw new ExamLoadError(
        `Không tải được nguồn kiểm tra chính thức; không sử dụng đề thay thế. ${error instanceof Error ? error.message : ""}`.trim(),
        { code: (error as any)?.code || "EXAM_LOAD_FAILED", retryable: (error as any)?.retryable === true },
      );
    }
  },

  async getMockExams(): Promise<ExamBank[]> {
    return sharedBankList("mock", () => this.getMockExamsFresh());
  },

  async getMockExamsFresh(): Promise<ExamBank[]> {
    try {
      if (isTestExamBackend("mock")) {
        const payload = await getJson<{ ok: boolean; banks: ExamBank[] }>("listBanks", {}, "mock", BANK_LIST_TIMEOUT_MS);
        const rows = examBanksFromPayload<ExamBank>(payload);
        mockApiError = false;
        return rows.map(bank => normalizeExamBankRow(bank, "mock"));
      }
      if (isPinnedTestExamBackend("mock")) {
        const payload = await getJson<{ ok: boolean; banks: any[] }>("listBanks", {}, "mock", BANK_LIST_TIMEOUT_MS);
        const banks = (payload.banks || []).flatMap((row: any) => {
          const targetKey = String(row.target || "").toUpperCase();
          if (targetKey !== "DQTV" && targetKey !== "LLTT") return [];
          return normalizeMockBanks({ banks: [row] },
            { key: targetKey, label: targetKey === "DQTV" ? "Dân quân tự vệ" : "Lực lượng thường trực",
              folderId: String(row.folderId || "") });
        });
        mockApiError = false;
        return banks;
      }
      const folders = mockFolders();
      if (!folders.length) {
        throw new ExamLoadError("Chưa cấu hình nội dung thi thử.", { code: "EXAM_SOURCE_NOT_CONFIGURED" });
      }
      const payloads = await Promise.all(folders.map(async folder => ({
        folder,
        payload: await getJson<unknown>("listBanks", { folderId: folder.folderId }, "mock", BANK_LIST_TIMEOUT_MS)
      })));
      const banks = payloads.flatMap(({ folder, payload }) => normalizeMockBanks(payload, folder));
      mockApiError = false;
      return banks;
    } catch (error) {
      // Không trả danh sách rỗng giả: nơi gọi phân biệt lỗi tải với chưa có kỳ.
      mockApiError = true;
      throw new ExamLoadError(
        `Không tải được danh sách Thi thử. ${error instanceof Error ? error.message : ""}`.trim(),
        { code: (error as any)?.code || "EXAM_LOAD_FAILED", retryable: (error as any)?.retryable === true },
      );
    }
  },

  async getOfficialExams(): Promise<ExamBank[]> {
    return (await this.getBanks()).filter(bank => ["exam","official","kiem_tra","kiemtra",""].includes(String(bank.mode||"").toLowerCase()));
  },

  /** Quản lý cấp phép kiểm tra lại: backend ràng buộc vai trò, phạm vi
   *  đơn vị, tài khoản tồn tại và căn cứ nhiệm vụ/quyết định. */
  /** API Admin: kết quả chính thức/thi thử/kiểm tra lại của người học
   *  theo đúng phạm vi quản lý (backend quyết định phạm vi, frontend
   *  không tự mở rộng). Gộp dedupe theo attemptId, loại rõ từng lượt;
   *  lịch sử người đã ra khỏi lực lượng vẫn hiện kèm forceStatus. */
  async getAdminExamResults(): Promise<ExamAttempt[]> {
    const load = async (type: "official" | "mock") => {
      const payload = await postExamAction<any>("adminResults", {}, type);
      return legacyResultsToAttempts(payload, type, "");
    };
    const [official, mock] = await Promise.all([load("official"), load("mock")]);
    return mergeExamHistory(official, mock);
  },

  async grantRetake(input: { bankId: string; username?: string; userId?: string; reason: string; target?: string; remediationConfirmed: boolean }) {
    if (!input.reason.trim()) throw new Error("Cần ghi căn cứ nhiệm vụ/quyết định cấp phép kiểm tra lại.");
    return postExamAction<{ ok: boolean; authorizationId: string; duplicate?: boolean }>(
      "grantRetake", { ...input, reason: input.reason.trim() }, "official");
  },

  async getMockExamQuestions(bankId: string, target?: string, expectedQuestionCount?: number): Promise<ExamQuestionsResponse> {
    if (isTestExamBackend("mock")) {
      const payload = await getJson<ExamQuestionsResponse>("questions", { bank: bankId, target, expectedQuestionCount }, "mock");
      if (!Array.isArray(payload.questions) || !payload.questions.length) throw new Error("Ngân hàng Thi thử không có câu hỏi");
      if (expectedQuestionCount && payload.questions.length !== expectedQuestionCount)
        throw new Error(`Số câu máy chủ cấp (${payload.questions.length} câu) không khớp số câu của kỳ (${expectedQuestionCount} câu); chưa mở bài.`);
      mockApiError = false;
      return { ...payload, total: payload.questions.length };
    }
    let bank = mockBankRegistry.get(bankId);
    if (!bank) {
      await this.getMockExams();
      bank = mockBankRegistry.get(bankId);
    }
    if (!bank?.mockFileId) throw new Error("Không tìm thấy nội dung thi thử.");
    const resolved = resolveExamQuestionCount(bank, target);
    if (!resolved.valid || resolved.count === null) throw new Error(resolved.blockReason || "Chưa xác định được số câu của kỳ thi thử.");
    const expected = expectedQuestionCount ?? resolved.count;
    if (expected !== resolved.count) throw new Error("Số câu của kỳ đã thay đổi; đồng chí tải lại danh sách trước khi bắt đầu.");
    // Máy chủ mở lượt thi thử (mock): đóng băng bộ đề, không trả đáp án;
    // expectedQuestionCount để máy chủ từ chối nếu ngân hàng đã đổi số câu.
    const payload = await postExamAction<unknown>("startAttempt", {
      attemptId: newAttemptId(), examCode: bank.bankId, mode: "mock",
      topic: target || normalizeTargets(bank.targets)[0]?.key || "",
      expectedQuestionCount: expected,
    }, "mock");
    const normalized = normalizeMockQuestions(payload, bank, target || normalizeTargets(bank.targets)[0]?.key);
    if (!normalized.questions.length) throw new Error("Ngân hàng Thi thử không có câu hỏi");
    if (normalized.questions.length !== expected)
      throw new Error(`Số câu máy chủ cấp (${normalized.questions.length} câu) không khớp số câu của kỳ (${expected} câu); chưa mở bài.`);
    mockApiError = false;
    return normalized;
  },

  async getExamQuestions(bankId: string, target?: string, expectedQuestionCount?: number): Promise<ExamQuestionsResponse> {
    if (bankId.startsWith("fallback_")) throw new Error("Nguồn đề dự phòng không được phép dùng cho kiểm tra chính thức.");
    try {
      const payload = isTestExamBackend("official")
        ? await getJson<ExamQuestionsResponse>("questions", { bank: bankId, target, expectedQuestionCount })
        : await postExamAction<ExamQuestionsResponse>("startAttempt", {
            attemptId: newAttemptId(), bankId, target: target || "", expectedQuestionCount,
          }, "official");
      if (!Array.isArray(payload.questions) || payload.questions.length === 0) throw new Error("Ngân hàng đề không có câu hỏi");
      const seenQ = new Set<string>();
      const questions = payload.questions.map((row: any, index: number) => ({
        id: row.id ?? `${bankId}_${index + 1}`,
        text: String(row.text || row.question || row.questionText || ""),
        opts: Array.isArray(row.opts) ? row.opts.map(String) : Array.isArray(row.options) ? row.options.map(String) : [],
        correct: Number(row.correct ?? row.correctIndex ?? (Array.isArray(row.correctAnswers) ? row.correctAnswers[0] : -1)),
        topic: String(row.topic || row.topicTitle || target || ""),
        topicId: String(row.topicId || ""), lessonId: String(row.lessonId || ""),
        lessonTitle: String(row.lessonTitle || row.lesson || ""),
        source: String(row.source || row.reference || ""),
        versionLabel: String(row.versionLabel || row.version || ""),
        questionType: String(row.questionType || row.type || "single"),
        explanation: String(row.explanation || "")
      })).filter(q => q.text && q.opts.length >= 2 && q.opts.every(Boolean) && Number.isInteger(q.correct) && (q.correct === -1 || (q.correct >= 0 && q.correct < q.opts.length))) // correct=-1: đáp án máy chủ giữ
        .filter(q => { const k = String(q.id); if (seenQ.has(k)) return false; seenQ.add(k); return true; });
      if (!questions.length) throw new Error("Ngân hàng đề không có câu hỏi hợp lệ");
      if (expectedQuestionCount && questions.length !== expectedQuestionCount)
        throw new Error(`Số câu máy chủ cấp (${questions.length} câu) không khớp số câu của kỳ (${expectedQuestionCount} câu); chưa mở bài.`);
      fallbackUsed = false;
      return { ...payload, questions, total: questions.length };
    } catch (error) {
      fallbackUsed = false;
      throw new Error(`Không tải được đề kiểm tra chính thức; không sử dụng đề thay thế. ${error instanceof Error ? error.message : ""}`.trim());
    }
  },

  async submitExamResult(payload: SubmitExamPayload): Promise<SubmitExamResponse> {
    // Cùng một lượt nộp (bấm hai lần/hết giờ trùng xác nhận) chỉ gửi một lần.
    const dedupeKey = payload.attemptId ? `${payload.bankId}:${payload.attemptId}` : "";
    if (dedupeKey && inFlightSubmits.has(dedupeKey)) return inFlightSubmits.get(dedupeKey)!;
    const run = this.submitExamResultOnce(payload).then(result => { invalidateReadCache("exam:"); return result; });
    if (dedupeKey) { inFlightSubmits.set(dedupeKey, run); run.finally(() => inFlightSubmits.delete(dedupeKey)).catch(() => undefined); }
    return run;
  },

  async submitExamResultOnce(payload: SubmitExamPayload): Promise<SubmitExamResponse> {
    if (!(payload.total > 0) || payload.skip < 0 || payload.skip > payload.total
      || payload.answers.length !== payload.total)
      throw new Error("Bài làm chưa khớp tổng số câu của lượt máy chủ mở; chưa nộp bài.");
    if (!payload.attemptId)
      throw new Error("Thiếu mã lượt do máy chủ xác nhận; mở lại bài từ danh sách kỳ trước khi nộp.");
    const isMock = payload.extra?.apiSource === "mock" || payload.extra?.mode === "mock";
    const mockDetails = payload.answers.map(answer => ({
      index: answer.no,
      qid: answer.qid,
      question: answer.qtext,
      chosen: answer.chosen >= 0 ? String.fromCharCode(65 + answer.chosen) : "",
      correct: "", // đáp án đúng máy chủ giữ; không gửi/không lưu ở thiết bị
      explanation: ""
    }));
    const answersMap: Record<string, number[]> = {};
    payload.answers.forEach(answer => { answersMap[String(answer.qid)] = answer.chosen >= 0 ? [answer.chosen] : []; });
    // Token phiên để backend Kiểm tra/Thi thử xác thực danh tính và chấm
    // bài cho đúng tài khoản; họ tên/đơn vị trong body chỉ là tương thích cũ.
    let token: string | null = null;
    try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
    const requestBody = isMock ? {
      action: "submitResult",
      token,
      answers: answersMap,
      attemptId: payload.attemptId || "",
      examCode: payload.bankId,
      name: payload.userName,
      unit: payload.userUnit,
      position: String(payload.extra?.position || ""),
      total: payload.total,
      details: mockDetails,
      topic: String(payload.extra?.target || ""),
      timestamp: new Date().toISOString()
    } : {
      ...payload,
      correct: undefined, wrong: undefined,
      answersDetail: undefined,
      token,
      action: "submit",
      attemptId: payload.attemptId || "",
      // Alias tương thích các bản Apps Script Kiểm tra cũ/mới; giữ nguyên
      // bankId/userName/userUnit làm trường chuẩn của frontend hiện tại.
      bank: payload.bankId,
      examCode: payload.bankId,
      title: String(payload.extra?.title || ""),
      target: String(payload.extra?.target || ""),
      name: payload.userName,
      unit: payload.userUnit,
      // Backend grading: máy chủ chấm answers map theo snapshot đóng băng;
      // frontend không gửi điểm/đúng-sai tự tính từ đáp án chưa công bố.
      answers: answersMap
    };
    const submitSource = isMock ? "mock" : "official";
    const response = await fetch(
      isTestExamBackend(submitSource) ? (isMock ? getMockExamApiUrl() : getOfficialExamApiUrl()) : actionUrl(isMock ? "submitResult" : "submit", {}, submitSource),
      {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(isTestExamBackend(submitSource) ? { ...requestBody, mode: submitSource, token } : requestBody),
        cache: "no-store"
      });
    if (!response.ok) throw new Error(`Exam submit trả về HTTP ${response.status}`);
    if (isMock) {
      const text = await response.text();
      let result: unknown = {};
      try { result = JSON.parse(text); } catch { result = { transportResponse: text || "empty" }; }
      const normalized = normalizeMockSubmitResponse(result, payload);
      if (!normalized.ok) throw new Error(String((result as Record<string, unknown>)?.error || "Không thể ghi kết quả Thi thử"));
      const mockScore = roundScore(Number((normalized as any).score ?? normalized.pct / 10));
      return { ...normalized, score: mockScore, classification: classifyOfficialScore(mockScore), passed: isOfficialPass(mockScore) };
    }
    const text = await response.text();
    let result: unknown;
    try { result = JSON.parse(text); } catch {
      throw new Error("Apps Script Kiểm tra trả về nội dung không phải JSON khi nộp bài");
    }
    const normalized = normalizeOfficialSubmitResponse(result, payload);
    const backendScore = roundScore(Number((normalized as any).score ?? normalized.pct / 10));
    return { ...normalized, score: backendScore, classification: String((normalized as any).classification || classifyOfficialScore(backendScore)), passed: isOfficialPass(backendScore) };
  },

  async getResultSummary(params: ResultSummaryParams): Promise<any> {
    // Kết quả cá nhân xác thực bằng token phiên trong POST body (không đặt
    // token trên URL); backend không tra theo họ tên + đơn vị nữa (định
    // danh yếu, lộ kết quả người khác).
    let token: string | null = null;
    try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
    const source = params.apiSource === "mock" ? "mock" : "official";
    const action = source === "mock" ? "myResults" : "results";
    if (isTestExamBackend(source)) {
      const payload = await getJson<unknown>(action, { bank: params.bank, token }, source);
      return source === "mock" ? normalizeMockResults(payload) : payload;
    }
    const response = await fetchWithTimeout(actionUrl(action, {}, source), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, bank: params.bank || "", token }),
      cache: "no-store",
    });
    const text = await response.text().catch(() => "");
    let payload: any;
    try { payload = JSON.parse(text); } catch {
      throw new ExamLoadError("Máy chủ kiểm tra trả về dữ liệu không đúng định dạng.", { code: "INVALID_RESPONSE", retryable: response.ok });
    }
    if (!response.ok || payload?.ok === false) {
      throw new ExamLoadError(String(payload?.error || "Không thể tải kết quả của đồng chí."), {
        code: String(payload?.error || `HTTP_${response.status}`),
        retryable: response.status >= 500,
      });
    }
    return source === "mock" ? normalizeMockResults(payload) : payload;
  },

  async getLeaderboard(params: LeaderboardParams): Promise<LeaderboardResponse> {
    let token: string | null = null; try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
    return cachedRead(`exam:${tokenFingerprint(token)}:leaderboard:${JSON.stringify(params)}`, 90_000, async () => {
    if (params.apiSource === "mock") {
      const text = await getText("leaderboard", { bank: params.bank, scope: params.scope, limit: params.limit }, "mock");
      let payload: unknown = {};
      try { payload = JSON.parse(text); } catch { payload = { transportResponse: text }; }
      return normalizeMockLeaderboard(payload, params);
    }
    return getJson<LeaderboardResponse>("leaderboard", {
      bank: params.bank,
      scope: params.scope,
      limit: params.limit ?? (params.scope === "user" ? 10 : 3),
      bestOf: params.bestOf
    });
    });
  },

  async getLeaderboardExams(): Promise<any> {
    let token: string | null = null; try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
    return cachedRead(`exam:${tokenFingerprint(token)}:leaderboardExams`, 90_000, async () => {
    const [officialResult, mockResult] = await Promise.allSettled([
      getJson<any>("leaderboard", { meta: "exams" }),
      this.getMockExams()
    ]);
    const official = officialResult.status === "fulfilled" ? officialResult.value : {};
    const mock = mockResult.status === "fulfilled" ? mockResult.value : [];
    if ((import.meta as any).env?.DEV) {
      if (officialResult.status === "rejected") console.warn("[examService] Không tải được leaderboard meta exams:", officialResult.reason);
      if (mockResult.status === "rejected") console.warn("[examService] Không tải được danh sách Thi thử:", mockResult.reason);
    }
    const officialRows = Array.isArray(official?.exams) ? official.exams.map((row: any) => ({ ...row, apiSource: "official" })) : [];
    const mockRows = mock.map(bank => ({ id: bank.bankId, bank: bank.bankId, title: bank.title, apiSource: "mock" }));
    const seenExams = new Set<string>(); return { ...official, exams: [...mockRows, ...officialRows].filter((row:any)=>{const k=`${row.apiSource}:${row.id||row.bank||row.title}`;if(seenExams.has(k))return false;seenExams.add(k);return true;}) };
    });
  },

  async pingExamApi(): Promise<any> {
    return getJson<any>("ping");
  },

  wasFallbackUsed(): boolean {
    return fallbackUsed;
  },

  hasMockApiError(): boolean {
    return mockApiError;
  },

  async getExamHistory(): Promise<ExamAttempt[]> {
    // Nguồn truy vấn quyết định loại: đóng dấu assessmentType lên từng lượt
    // để lượt thi thử thiếu trường loại không bị màn hình khác mặc định
    // thành chính thức. Lỗi tải một loại là lỗi tải thật (báo lên trên,
    // giữ dữ liệu cũ), không giả thành danh sách rỗng/0 lượt.
    const loadType = async (type:string) => { const all:any[]=[]; for(let page=1;page<=100;page++){ const rows:any=await apiClient.get<any>(`/api/exam-attempts/history?assessmentType=${type}&page=${page}&pageSize=100`); const items=Array.isArray(rows)?rows:rows?.history||rows?.items||[]; all.push(...items.map((row:any)=>({...row,assessmentType:type}))); const total=Number(rows?.total??rows?.pagination?.total??all.length); if(all.length>=total||items.length<100) break; } return all; };
    const [official, mock] = await Promise.all([loadType("official"), loadType("mock")]);
    const seen = new Set<string>(); const backendHistory = [...official,...mock].filter((a:any)=>{const keys=[a?.id,a?.ResultID,a?.AttemptID,a?.resultId].filter(Boolean).map(String);if(!keys.length||keys.some(k=>seen.has(k)))return false;keys.forEach(k=>seen.add(k));return true;});
    if (!isLegacyAppsScriptAuthMode()) return backendHistory;
    // WP-06 P1: kỳ ngân hàng Apps Script ghi kết quả ở backend Kiểm
    // tra/Thi thử, không ở lịch sử Auth. Khôi phục từ results/myResults
    // (token phiên, chỉ lượt của chính tài khoản) sau mọi lần tải lại;
    // lỗi nguồn là lỗi tải thật, không giả thành chưa có lịch sử.
    const currentUserId = authService.getCurrentUser()?.id || "";
    const loadLegacy = async (type: "official" | "mock") => {
      try {
        const payload = await this.getResultSummary({ apiSource: type });
        return legacyResultsToAttempts(payload, type, currentUserId);
      } catch (error: any) {
        if (error?.code === "EXAM_SOURCE_NOT_CONFIGURED" || error?.code === "BACKEND_NOT_CONFIGURED") return [];
        throw error;
      }
    };
    const [legacyOfficial, legacyMock] = await Promise.all([loadLegacy("official"), loadLegacy("mock")]);
    // Quản lý: đồng bộ thêm kết quả người học trong phạm vi quản lý qua
    // API Admin của hai backend kỳ ngân hàng, dedupe theo attemptId với
    // lịch sử Auth/chính mình — không nhân bản, không lộ ngoài phạm vi.
    const role = String((authService.getCurrentUser() as any)?.role || "").toLowerCase();
    const manager = ["admin", "political_officer", "instructor", "leader"].includes(role);
    const adminResults = manager ? await this.getAdminExamResults() : [];
    return mergeExamHistory(legacyOfficial, legacyMock, adminResults, backendHistory);
  },

  async getExams(): Promise<Exam[]> {
    if (isLegacyAppsScriptAuthMode()) {
      // BUG-B3-02: official listBanks + mock listBanks + (TEST only)
      // assessment_exams run in parallel — sequential assessment after
      // two slow Apps Script calls blew the old 8s bootstrap budget.
      // Any source failure throws ExamLoadError carrying the exams that
      // did load as `partial`: a failed official source next to an empty
      // mock list is a load error with retry, never a real "0 exams",
      // and the assessment failure is no longer swallowed as [].
      const testPreview = isVerifiedTestPreview();
      const [officialResult, mockResult, assessmentResult] = await Promise.allSettled([
        this.getOfficialExams(),
        this.getMockExams(),
        testPreview
          ? apiClient.get<any[]>("/api/exams", undefined, { timeoutMs: EXAM_ASSESSMENT_TIMEOUT_MS, retries: 0 })
          : Promise.resolve(null),
      ]);
      const failures: Array<{ source: "official" | "mock" | "assessment"; reason: unknown }> = [];
      if (officialResult.status === "rejected") failures.push({ source: "official", reason: officialResult.reason });
      // Mock folders unset (Production) means that source does not exist,
      // not that it failed to load; every other mock failure surfaces.
      if (mockResult.status === "rejected" && (mockResult.reason as any)?.code !== "EXAM_SOURCE_NOT_CONFIGURED") {
        failures.push({ source: "mock", reason: mockResult.reason });
      }
      if (assessmentResult.status === "rejected") failures.push({ source: "assessment", reason: assessmentResult.reason });
      const official = officialResult.status === "fulfilled" ? officialResult.value : [];
      const mock = mockResult.status === "fulfilled" ? mockResult.value : [];
      const seen = new Set<string>();
      const banks = [...official, ...mock]
        .filter(bank => !seen.has(bank.bankId) && seen.add(bank.bankId))
        .map(bankToExam);
      let exams = banks as Exam[];
      if (testPreview && assessmentResult.status === "fulfilled" && Array.isArray(assessmentResult.value)) {
        const byId = new Map(banks.map(e => [e.id, e]));
        for (const raw of assessmentResult.value) {
          const prev: any = byId.get(raw.id);
          const startDate = normalizeExamWindowValue(prev?.startDate || raw.startDate);
          const endDate = normalizeExamWindowValue(prev?.endDate || raw.endDate);
          byId.set(raw.id, { ...(prev || {}), ...raw, bankId: prev?.bankId || raw.id, apiSource: prev?.apiSource || raw.assessmentType || "official", targets: prev?.targets, allowedUnits: prev?.allowedUnits, bankStatus: prev?.bankStatus || raw.bankStatus, statusLabel: prev?.statusLabel || raw.statusLabel, startDate, endDate, startAtLocal: examWindowLabel(startDate, prev?.startAtLocal), endAtLocal: examWindowLabel(endDate, prev?.endAtLocal), questionCount: prev?.questionCount ?? raw.questionCount, totalOverride: prev?.totalOverride ?? raw.totalOverride ?? null, configuredQuestionCount: prev?.configuredQuestionCount ?? raw.configuredQuestionCount ?? raw.questionCount, actualQuestionCount: prev?.actualQuestionCount ?? raw.actualQuestionCount ?? null, eligibleQuestionCount: prev?.eligibleQuestionCount ?? raw.eligibleQuestionCount, questionCountValid: prev?.questionCountValid ?? raw.questionCountValid, status: prev?.bankStatus === "open" ? "active" : prev?.bankStatus === "closed" ? "expired" : prev ? "inactive" : raw.status });
        }
        exams = [...byId.values()] as Exam[];
      }
      // Backend assessment rows and Apps Script banks for one kỳ can carry
      // different ids with the same title/window: one business kỳ out.
      return combineExamSources({ exams: dedupeExamsByBusinessKey(exams), failures });
    }
    return dedupeExamsByBusinessKey((await apiClient.get<Exam[]>("/api/exams") || [])
      .map(exam => ({ ...exam, startDate: normalizeExamWindowValue(exam.startDate), endDate: normalizeExamWindowValue(exam.endDate) })));
  },

  async getExamById(id: string): Promise<Exam & { questions: Question[] }> {
    if (isLegacyAppsScriptAuthMode()) {
      // A sibling source failing must not block an exam that did load.
      const exams = (await this.getExams().catch((error: any) => {
        if (error instanceof ExamLoadError) return error.partial;
        throw error;
      })) as ExamWithBank[];
      const exam = exams.find(item => item.id === id);
      if (!exam) throw new Error("Không tìm thấy kỳ kiểm tra đã chọn.");
      const response = exam.apiSource === "mock" ? await this.getMockExamQuestions(exam.bankId) : await this.getExamQuestions(exam.bankId);
      return { ...exam, questions: response.questions.map(question => toUiQuestion(question, exam.bankId, examAssessmentType(exam))) };
    }
    return apiClient.get<Exam & { questions: Question[] }>(`/api/exams/${id}`);
  },

  async createExam(data: Partial<Exam>): Promise<Exam> {
    try { return await apiClient.post<Exam>("/api/exams", data); }
    finally { clearExamBankListCache(); }
  },

  async updateExam(id: string, data: Partial<Exam>): Promise<Exam> {
    try { return await apiClient.patch<Exam>(`/api/exams/${id}`, data); }
    finally { clearExamBankListCache(); }
  },

  async startExam(examId: string, remediationAssignmentId?: string, expectedQuestionCount?: number): Promise<ExamAttempt> {
    return apiClient.post<ExamAttempt>("/api/exam-attempts/start", { examId, remediationAssignmentId, expectedQuestionCount });
  },

  /** Lưu tạm bài đang làm lên máy chủ (chưa nộp, chưa chấm) để đổi thiết bị
   *  hoặc mất mạng vẫn khôi phục được đúng lượt. */
  async saveExamDraft(attempt: ExamAttempt): Promise<ExamAttempt> {
    return apiClient.post<ExamAttempt>("/api/exam-attempts/save-attempt", attempt);
  },

  /** Xem lại theo quy định của kỳ; máy chủ từ chối khi kỳ không cho xem đáp án. */
  async getAttemptReview(attemptId: string): Promise<any> {
    return apiClient.get<any>(`/api/exam-attempts/${encodeURIComponent(attemptId)}/review`);
  },

  async submitExam(attemptId: string, answers: { [questionId: string]: number[] }, link?: { examId?: string; remediationAssignmentId?: string }): Promise<{ attempt: ExamAttempt; passed: boolean; score: number; classification?: string }> {
    // Apps Script TEST grades by examId and links a retest via
    // remediationAssignmentId; Express ignores the extra fields.
    const result = await apiClient.post<{ attempt: ExamAttempt; passed: boolean; score: number; classification?: string }>("/api/exam-attempts/submit", { attemptId, answers, examId: link?.examId, remediationAssignmentId: link?.remediationAssignmentId });
    invalidateReadCache("exam:");
    return result;
  },

  /** Vòng đời kỳ kiểm tra qua endpoint phê duyệt/công bố của máy chủ;
   *  không sửa lifecycleStatus bằng PATCH (máy chủ từ chối). */
  async approveExam(id: string): Promise<Exam> { try { return await apiClient.post<Exam>(`/api/exams/${id}/approve`, {}); } finally { clearExamBankListCache(); } },
  async publishExam(id: string): Promise<Exam> { try { return await apiClient.post<Exam>(`/api/exams/${id}/publish`, {}); } finally { clearExamBankListCache(); } },
  async archiveExam(id: string): Promise<Exam> { try { return await apiClient.post<Exam>(`/api/exams/${id}/archive`, {}); } finally { clearExamBankListCache(); } },
  async getExamResults(id: string): Promise<any> { return apiClient.get<any>(`/api/exams/${id}/results?page=1&pageSize=200`); }
};

export default examService;
