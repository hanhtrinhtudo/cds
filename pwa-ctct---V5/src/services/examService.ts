import { apiClient } from "./apiClient";
import { isVerifiedTestPreview, previewEnvValue, VERIFIED_TEST_BACKEND_URL } from "../config/previewBackend";
import { Exam, ExamAttempt, Question, QuestionType } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { cdsLegacyService } from "./cdsLegacyService";
import { cleanExamTitle, cleanExplanation } from "../utils/display";
import { normalizeOfficialSubmitResponse } from "../utils/officialExamSubmit";
import { normalizeMockLeaderboardPayload } from "../utils/leaderboard";
import { classifyOfficialScore, examAssessmentType, isOfficialPass, roundScore } from "../utils/assessment";
export { normalizeOfficialSubmitResponse };

export interface ExamTarget {
  key: string;
  label: string;
  questionCount?: number;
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
  totalOverride: number;
  questionCount: number;
  targets: Array<string | ExamTarget>;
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
// session token; a timeout turns a hung request into a visible load error
// with retry instead of endless loading.
const BANK_LIST_TIMEOUT_MS = 25_000;
const BANK_LIST_FRESH_MS = 15_000;
const bankListCache = new Map<string, { at: number; value: ExamBank[] }>();
const bankListInFlight = new Map<string, Promise<ExamBank[]>>();
const bankListKey = (apiSource: string) => {
  let token = "";
  try { token = localStorage.getItem("app_auth_token") || ""; } catch { token = ""; }
  return `${apiSource}:${token}`;
};
const sharedBankList = (apiSource: "official" | "mock", load: () => Promise<ExamBank[]>): Promise<ExamBank[]> => {
  const key = bankListKey(apiSource);
  const cached = bankListCache.get(key);
  if (cached && Date.now() - cached.at <= BANK_LIST_FRESH_MS) return Promise.resolve(cached.value);
  const pending = bankListInFlight.get(key);
  if (pending) return pending;
  const next = load().then(value => { bankListCache.set(key, { at: Date.now(), value }); return value; })
    .finally(() => { if (bankListInFlight.get(key) === next) bankListInFlight.delete(key); });
  bankListInFlight.set(key, next);
  return next;
};
export const clearExamBankListCache = () => { bankListCache.clear(); bankListInFlight.clear(); };
const fetchWithTimeout = async (input: string, init: RequestInit = {}): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BANK_LIST_TIMEOUT_MS);
  try { return await fetch(input, { ...init, signal: controller.signal }); }
  catch (error: any) {
    if (error?.name === "AbortError") throw new Error("Máy chủ kiểm tra phản hồi quá lâu; chưa tải được danh sách kỳ kiểm tra.");
    throw error;
  } finally { clearTimeout(timer); }
};
const inFlightSubmits = new Map<string, Promise<SubmitExamResponse>>();
let mockApiError = false;
const mockBankRegistry = new Map<string, ExamBank>();

const env = (key: string) => previewEnvValue(key);
export const getOfficialExamApiUrl = () => env("VITE_EXAM_API_URL") || env("VITE_LEGACY_CDS_API_URL");
export const getMockExamApiUrl = () => env("VITE_MOCK_EXAM_API_URL") || env("VITE_TRY_EXAM_API_URL") || getOfficialExamApiUrl();

const actionUrl = (action: string, params: Record<string, unknown> = {}, apiSource: "official" | "mock" = "official") => {
  const base = apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl();
  if (!base) throw new Error("Chưa cấu hình kết nối kiểm tra.");
  const url = new URL(base);
  url.searchParams.set("action", action);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value) !== "") url.searchParams.set(key, String(value));
  });
  const finalUrl = url.toString();
  if ((import.meta as any).env?.DEV) {
    console.debug(`[examService] ${apiSource}:${action} request URL:`, finalUrl);
  }
  return finalUrl;
};

/** WP-03 EXAM-01: on Deploy Preview both exam sources are pinned to the
 * verified TEST Apps Script. That backend requires the caller's session
 * and serves the assessment bank, so requests go as POST with the token in
 * the body (never a Production exam/mock deployment, never a Drive bank). */
export const isTestExamBackend = (apiSource: "official" | "mock" = "official") =>
  (apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl()) === VERIFIED_TEST_BACKEND_URL;

const postTestJson = async <T>(action: string, params: Record<string, unknown> = {}, apiSource: "official" | "mock" = "official"): Promise<T> => {
  const base = apiSource === "mock" ? getMockExamApiUrl() : getOfficialExamApiUrl();
  let token: string | null = null;
  try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
  const response = await fetchWithTimeout(base, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, ...params, mode: apiSource === "mock" ? "mock" : "official", token }),
    cache: "no-store"
  });
  if (!response.ok) throw new Error("Không thể tải nội dung kiểm tra.");
  const payload = await response.json() as T & { ok?: boolean; error?: string };
  if (payload?.ok === false) throw new Error(String(payload.error || "Không thể tải nội dung kiểm tra."));
  return payload;
};

const getJson = async <T>(action: string, params: Record<string, unknown> = {}, apiSource: "official" | "mock" = "official"): Promise<T> => {
  if (isTestExamBackend(apiSource)) return postTestJson<T>(action, params, apiSource);
  const response = await fetchWithTimeout(actionUrl(action, params, apiSource), { method: "GET", cache: "no-store" });
  if (!response.ok) throw new Error("Không thể tải nội dung kiểm tra.");
  const payload = await response.json() as T & { ok?: boolean; error?: string };
  if (payload?.ok === false) throw new Error("Không thể tải nội dung kiểm tra.");
  return payload;
};

const getText = async (action: string, params: Record<string, unknown>, apiSource: "official" | "mock") => {
  if (isTestExamBackend(apiSource)) return JSON.stringify(await postTestJson(action, params, apiSource));
  const response = await fetchWithTimeout(actionUrl(action, params, apiSource), { method: "GET", cache: "no-store" });
  if (!response.ok) throw new Error("Không thể tải nội dung kiểm tra.");
  return response.text();
};

const normalizeTargets = (value: unknown): ExamTarget[] => {
  if (Array.isArray(value)) return value.map(item => {
    if (item && typeof item === "object") {
      const row = item as Record<string, unknown>;
      return { key: String(row.key || row.id || row.value || ""), label: String(row.label || row.name || row.key || ""), questionCount: row.questionCount === undefined ? undefined : Number(row.questionCount) };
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
    const declaredCount = Number(row.questionCount ?? row.totalQuestions ?? row.total ?? row.count);
    const questionCount = Number.isFinite(declaredCount) && declaredCount > 0 ? Math.floor(declaredCount) : 50;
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
      totalOverride: questionCount,
      questionCount,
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
      : letters.map(letter => String(optionSource && typeof optionSource === "object" ? (optionSource as Record<string, unknown>)[letter] || "" : "")).filter(Boolean);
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
  }).filter(question => question.text && question.opts.filter(Boolean).length >= 2 && Number.isInteger(question.correct) && question.correct >= 0 && question.correct < question.opts.length && question.opts[question.correct]);
  const seenQ = new Set<string>(); const uniqueQuestions = questions.filter(q=>{const k=String(q.id);if(seenQ.has(k))return false;seenQ.add(k);return true;});
  return {
    ok: uniqueQuestions.length > 0,
    bankId: bank.bankId,
    title: bank.title,
    durationSec: bank.durationSec,
    total: uniqueQuestions.length,
    target,
    questions: uniqueQuestions
  };
};

export const normalizeMockSubmitResponse = (payload: unknown, request: SubmitExamPayload): SubmitExamResponse => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const pct = request.total ? Math.round((request.correct / request.total) * 100) : 0;
  const confirmed = source.ok === true || source.success === true || Boolean(source.attemptId || source.id);
  return {
    ...source,
    ok: confirmed && source.ok !== false && source.success !== false,
    attemptId: String(source.attemptId || source.id || request.attemptId || ""),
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

const bankToExam = (bank: ExamBank): ExamWithBank => ({
  id: bank.bankId,
  bankId: bank.bankId,
  title: cleanExamTitle(bank.title),
  description: bank.mode === "mock" ? "Bài thi thử để tự đánh giá kết quả ôn luyện." : "Bài kiểm tra nhận thức theo kế hoạch của đơn vị.",
  topicIds: [],
  durationMinutes: Number(bank.durationSec) > 0 ? Math.ceil(Number(bank.durationSec) / 60) : 0,
  questionCount: Number(bank.totalOverride || bank.questionCount || 0),
  startDate: bank.startAt || new Date(0).toISOString(),
  endDate: bank.endAt || new Date(8640000000000000).toISOString(),
  passingScore: 5,
  allowReview: bank.allowReview !== false,
  status: bank.status === "open" ? "active" : bank.status === "closed" ? "expired" : "inactive",
  lifecycleStatus: bank.status === "open" ? "published" : bank.status === "closed" ? "archived" : "scheduled",
  assessmentType: bank.apiSource === "mock" || bank.mode === "mock" ? "mock" : "official",
  createdBy: "legacy_apps_script",
  bankMode: bank.mode,
  bankStatus: bank.status,
  statusLabel: bank.statusLabel,
  startAtLocal: bank.startAtLocal,
  endAtLocal: bank.endAtLocal,
  durationSec: Number(bank.durationSec || 0),
  targets: normalizeTargets(bank.targets),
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
      const payload = await getJson<{ ok: boolean; banks: ExamBank[] }>("listBanks");
      if (!Array.isArray(payload.banks)) throw new Error("Danh sách kỳ kiểm tra không đúng định dạng.");
      const seenBanks = new Set<string>();
      const banks = payload.banks.filter(bank => bank?.bankId && !seenBanks.has(String(bank.bankId)) && seenBanks.add(String(bank.bankId))).map(bank => ({ ...bank, title: cleanExamTitle(bank.title), apiSource: "official" as const }));
      fallbackUsed = false;
      return banks;
    } catch (error) {
      fallbackUsed = false;
      throw new Error(`Không tải được nguồn kiểm tra chính thức; không sử dụng đề thay thế. ${error instanceof Error ? error.message : ""}`.trim());
    }
  },

  async getMockExams(): Promise<ExamBank[]> {
    return sharedBankList("mock", () => this.getMockExamsFresh());
  },

  async getMockExamsFresh(): Promise<ExamBank[]> {
    try {
      if (isTestExamBackend("mock")) {
        const payload = await getJson<{ ok: boolean; banks: ExamBank[] }>("listBanks", {}, "mock");
        if (!Array.isArray(payload.banks)) throw new Error("Danh sách thi thử không đúng định dạng.");
        mockApiError = false;
        return payload.banks.map(bank => ({ ...bank, title: cleanExamTitle(bank.title), apiSource: "mock" as const, mode: "mock" }));
      }
      const folders = mockFolders();
      if (!folders.length) throw new Error("Chưa cấu hình nội dung thi thử.");
      const payloads = await Promise.all(folders.map(async folder => ({
        folder,
        payload: await getJson<unknown>("listBanks", { folderId: folder.folderId }, "mock")
      })));
      const banks = payloads.flatMap(({ folder, payload }) => normalizeMockBanks(payload, folder));
      mockApiError = false;
      return banks;
    } catch (error) {
      // Không trả danh sách rỗng giả: nơi gọi phân biệt lỗi tải với chưa có kỳ.
      mockApiError = true;
      throw new Error(`Không tải được danh sách Thi thử. ${error instanceof Error ? error.message : ""}`.trim());
    }
  },

  async getOfficialExams(): Promise<ExamBank[]> {
    return (await this.getBanks()).filter(bank => ["exam","official","kiem_tra","kiemtra",""].includes(String(bank.mode||"").toLowerCase()));
  },

  async getMockExamQuestions(bankId: string, target?: string): Promise<ExamQuestionsResponse> {
    if (isTestExamBackend("mock")) {
      const payload = await getJson<ExamQuestionsResponse>("questions", { bank: bankId, target }, "mock");
      if (!Array.isArray(payload.questions) || !payload.questions.length) throw new Error("Ngân hàng Thi thử không có câu hỏi");
      mockApiError = false;
      return payload;
    }
    let bank = mockBankRegistry.get(bankId);
    if (!bank) {
      await this.getMockExams();
      bank = mockBankRegistry.get(bankId);
    }
    if (!bank?.mockFileId) throw new Error("Không tìm thấy nội dung thi thử.");
    const isXlsx = bank.mockFileType === "xlsx" || /spreadsheetml|xlsx/i.test(bank.mockFileType);
    const payload = isXlsx
      ? await getJson<unknown>("questionsXlsx", { fileId: bank.mockFileId, tab: "Câu hỏi" }, "mock")
      : await getJson<unknown>("questions", { sheetId: bank.mockFileId, tab: "Câu hỏi" }, "mock");
    const normalized = normalizeMockQuestions(payload, bank, target || normalizeTargets(bank.targets)[0]?.key);
    if (!normalized.questions.length) throw new Error("Ngân hàng Thi thử không có câu hỏi");
    mockApiError = false;
    return normalized;
  },

  async getExamQuestions(bankId: string, target?: string): Promise<ExamQuestionsResponse> {
    if (bankId.startsWith("fallback_")) throw new Error("Nguồn đề dự phòng không được phép dùng cho kiểm tra chính thức.");
    try {
      const payload = await getJson<ExamQuestionsResponse>("questions", { bank: bankId, target });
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
      })).filter(q => q.text && q.opts.filter(Boolean).length >= 2 && Number.isInteger(q.correct) && (q.correct === -1 || (q.correct >= 0 && q.correct < q.opts.length))) // correct=-1: đáp án máy chủ giữ
        .filter(q => { const k = String(q.id); if (seenQ.has(k)) return false; seenQ.add(k); return true; });
      if (!questions.length) throw new Error("Ngân hàng đề không có câu hỏi hợp lệ");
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
    const run = this.submitExamResultOnce(payload);
    if (dedupeKey) { inFlightSubmits.set(dedupeKey, run); run.finally(() => inFlightSubmits.delete(dedupeKey)).catch(() => undefined); }
    return run;
  },

  async submitExamResultOnce(payload: SubmitExamPayload): Promise<SubmitExamResponse> {
    if (!(payload.total > 0) || payload.correct < 0 || payload.wrong < 0 || payload.skip < 0 || payload.correct + payload.wrong + payload.skip !== payload.total) throw new Error("Số câu đúng/sai/bỏ qua không khớp tổng số câu; chưa nộp bài.");
    if (!payload.attemptId) payload = { ...payload, attemptId: `attempt_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}` };
    const isMock = payload.extra?.apiSource === "mock" || payload.extra?.mode === "mock";
    const mockDetails = payload.answers.map(answer => ({
      index: answer.no,
      question: answer.qtext,
      chosen: answer.chosen >= 0 ? String.fromCharCode(65 + answer.chosen) : "",
      correct: answer.correctIndex >= 0 ? String.fromCharCode(65 + answer.correctIndex) : "",
      explanation: ""
    }));
    const answersMap: Record<string, number[]> = {};
    payload.answers.forEach(answer => { answersMap[String(answer.qid)] = answer.chosen >= 0 ? [answer.chosen] : []; });
    const requestBody = isMock ? {
      action: "submitResult",
      answers: answersMap,
      attemptId: payload.attemptId || "",
      examCode: payload.bankId,
      name: payload.userName,
      unit: payload.userUnit,
      position: String(payload.extra?.position || ""),
      score: payload.correct,
      total: payload.total,
      details: mockDetails,
      topic: String(payload.extra?.target || ""),
      timestamp: new Date().toISOString()
    } : {
      ...payload,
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
      score: payload.correct,
      percent: payload.total ? Math.round((payload.correct / payload.total) * 100) : 0,
      // Backend grading (EXAM-02): the server grades this answers map
      // against its frozen snapshot; correct/score above are legacy
      // compatibility fields and are never trusted by the TEST backend.
      answers: answersMap
    };
    const submitSource = isMock ? "mock" : "official";
    let token: string | null = null;
    try { token = localStorage.getItem("app_auth_token"); } catch { token = null; }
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
    if (params.apiSource === "mock") {
      const payload = await getJson<unknown>("myResults", { name: params.user, unit: params.unit }, "mock");
      return normalizeMockResults(payload);
    }
    return getJson<any>("results", { bank: params.bank, user: params.user, unit: params.unit });
  },

  async getLeaderboard(params: LeaderboardParams): Promise<LeaderboardResponse> {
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
  },

  async getLeaderboardExams(): Promise<any> {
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
    const loadType = async (type:string) => { const all:any[]=[]; for(let page=1;page<=100;page++){ const rows:any=await apiClient.get<any>(`/api/exam-attempts/history?assessmentType=${type}&page=${page}&pageSize=100`); const items=Array.isArray(rows)?rows:rows?.history||rows?.items||[]; all.push(...items); const total=Number(rows?.total??rows?.pagination?.total??all.length); if(all.length>=total||items.length<100) break; } return all; };
    const [official, mock] = await Promise.all([loadType("official"), loadType("mock").catch(() => [])]);
    const seen = new Set<string>(); return [...official,...mock].filter((a:any)=>a?.id&&!seen.has(a.id)&&seen.add(a.id));
  },

  async getExams(): Promise<Exam[]> {
    if (isLegacyAppsScriptAuthMode()) {
      const [officialResult, mockResult] = await Promise.allSettled([this.getOfficialExams(), this.getMockExams()]);
      if (officialResult.status === "rejected" && mockResult.status === "rejected") throw officialResult.reason;
      const official = officialResult.status === "fulfilled" ? officialResult.value : [];
      const mock = mockResult.status === "fulfilled" ? mockResult.value : [];
      const seen = new Set<string>();
      const banks=[...official, ...mock].filter(bank=>!seen.has(bank.bankId)&&seen.add(bank.bankId)).map(bankToExam);
      if (!isVerifiedTestPreview()) return banks;
      const assessment:any[] = await apiClient.get<any[]>("/api/exams").catch(()=>[]);
      const byId=new Map(banks.map(e=>[e.id,e]));
      for(const raw of assessment){ const prev:any=byId.get(raw.id); byId.set(raw.id,{...(prev||{}),...raw,bankId:prev?.bankId||raw.id,apiSource:prev?.apiSource||raw.assessmentType||"official",targets:prev?.targets,bankStatus:prev?.bankStatus||raw.bankStatus,statusLabel:prev?.statusLabel||raw.statusLabel,startAtLocal:prev?.startAtLocal||raw.startDate||"",endAtLocal:prev?.endAtLocal||raw.endDate||"",status:prev?.bankStatus==="open"?"active":prev?.bankStatus==="closed"?"expired":prev?"inactive":raw.status}); }
      return [...byId.values()] as Exam[];
    }
    return apiClient.get<Exam[]>("/api/exams");
  },

  async getExamById(id: string): Promise<Exam & { questions: Question[] }> {
    if (isLegacyAppsScriptAuthMode()) {
      const exams = (await this.getExams()) as ExamWithBank[];
      const exam = exams.find(item => item.id === id);
      if (!exam) throw new Error("Không tìm thấy kỳ kiểm tra đã chọn.");
      const response = exam.apiSource === "mock" ? await this.getMockExamQuestions(exam.bankId) : await this.getExamQuestions(exam.bankId);
      return { ...exam, questions: response.questions.map(question => toUiQuestion(question, exam.bankId, examAssessmentType(exam))) };
    }
    return apiClient.get<Exam & { questions: Question[] }>(`/api/exams/${id}`);
  },

  async createExam(data: Partial<Exam>): Promise<Exam> {
    return apiClient.post<Exam>("/api/exams", data);
  },

  async updateExam(id: string, data: Partial<Exam>): Promise<Exam> {
    return apiClient.patch<Exam>(`/api/exams/${id}`, data);
  },

  async startExam(examId: string, remediationAssignmentId?: string): Promise<ExamAttempt> {
    return apiClient.post<ExamAttempt>("/api/exam-attempts/start", { examId, remediationAssignmentId });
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
    return apiClient.post<{ attempt: ExamAttempt; passed: boolean; score: number; classification?: string }>("/api/exam-attempts/submit", { attemptId, answers, examId: link?.examId, remediationAssignmentId: link?.remediationAssignmentId });
  },

  /** Vòng đời kỳ kiểm tra qua endpoint phê duyệt/công bố của máy chủ;
   *  không sửa lifecycleStatus bằng PATCH (máy chủ từ chối). */
  async approveExam(id: string): Promise<Exam> { return apiClient.post<Exam>(`/api/exams/${id}/approve`, {}); },
  async publishExam(id: string): Promise<Exam> { return apiClient.post<Exam>(`/api/exams/${id}/publish`, {}); },
  async archiveExam(id: string): Promise<Exam> { return apiClient.post<Exam>(`/api/exams/${id}/archive`, {}); },
  async getExamResults(id: string): Promise<any> { return apiClient.get<any>(`/api/exams/${id}/results?page=1&pageSize=200`); }
};

export default examService;
