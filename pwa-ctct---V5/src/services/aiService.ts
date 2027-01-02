import { User } from "../types";
import { previewEnvValue } from "../config/previewBackend";

export type PoliticalAIMode = "FAST" | "DEEP" | "DRILL" | "EXPLAIN" | "POLICY" | "STUDY_PLAN";
export type AISourceType = "learning" | "policy" | "exam" | "review";

export interface PoliticalAIUser {
  role: string;
}

export interface PoliticalAIContext {
  exact?: Record<string, unknown>;
  currentMaterial?: Record<string, unknown>;
  recentReview?: Record<string, unknown>;
  weakTopics?: unknown[];
  policyDocs?: unknown[];
  questionBank?: unknown[];
  [key: string]: unknown;
}

export interface PoliticalAIRequest {
  mode: PoliticalAIMode;
  question: string;
  fileId?: string;
  materialTitle?: string;
  section?: string;
  user: PoliticalAIUser;
  context?: PoliticalAIContext;
}

export interface PoliticalAISource {
  type: AISourceType;
  title: string;
  id?: string;
  url?: string;
  versionLabel?: string;
  source?: string;
  scope?: string;
  documentId?: string;
  fileId?: string;
}

export interface PoliticalAIResponse {
  answer: string;
  sources: PoliticalAISource[];
  mode: PoliticalAIMode;
  model: string;
  provider: string;
  warnings: string[];
  answerMode?: "grounded" | "general";
}

export type AIErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_KEY_MISPLACED"
  | "AI_KEY_INVALID"
  | "AI_QUOTA"
  | "AI_MODEL_UNAVAILABLE"
  | "AI_UPSTREAM"
  | "AI_ENDPOINT_NOT_FOUND"
  | "AI_UNAUTHORIZED"
  | "AI_RATE_LIMITED"
  | "AI_TIMEOUT"
  | "AI_NETWORK"
  | "AI_EMPTY_ANSWER"
  | "AI_PROVIDER_ERROR"
  | "AI_CONTEXT_UNAVAILABLE"
  | "AI_RECORDS_UNAVAILABLE";

export class AIError extends Error {
  code: AIErrorCode;
  status?: number;
  upstreamStatus?: number;
  /** Thông điệp tiếng Việt an toàn để hiển thị cho người học. */
  userMessage: string;

  constructor(code: AIErrorCode, userMessage: string, status?: number, upstreamStatus?: number) {
    super(code);
    this.name = "AIError";
    this.code = code;
    this.userMessage = userMessage;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}

const env = (key: string) => previewEnvValue(key);
const isDevelopment = () => Boolean((import.meta as any).env?.DEV);

/**
 * Đường chính: Netlify Function cùng origin (netlify/functions/api.ts) giữ
 * OPENAI_API_KEY/CHATGPT_API_KEY phía server (Gemini chỉ là dự phòng khi
 * quản trị cấu hình rõ AI_PROVIDER=gemini hoặc chỉ có GEMINI_API_KEY). Gọi thẳng /.netlify/functions/... để không phụ
 * thuộc redirect /api/* (hiện netlify.toml/_redirects chỉ có SPA fallback,
 * nên /api/* có thể trả index.html với HTTP 200).
 * Khóa AI không bao giờ đi qua biến VITE_* xuống trình duyệt.
 */
export const AI_FUNCTION_ENDPOINT = "/.netlify/functions/api/ai/chat";
export const AI_FUNCTION_STATUS_ENDPOINT = "/.netlify/functions/api/ai/status";
export const AI_FUNCTION_PRELOAD_ENDPOINT = "/.netlify/functions/api/ai/preload";
/** Đường dự phòng khi chạy server Express local hoặc khi quản trị đã cấu hình redirect /api/*. */
const AI_API_ENDPOINT = "/api/ai/chat";

export const getAIGatewayUrl = () => env("VITE_AI_GATEWAY_URL");

/** Gateway ngoài (Apps Script...) chỉ còn là đường dự phòng, không bắt buộc. */
export const isAIGatewayConfigured = (): boolean => {
  const url = getAIGatewayUrl();
  if (!url || /example\.invalid|replace-me/i.test(url)) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

// Provider/model phía client chỉ là gợi ý cho gateway dự phòng; phía server
// (Netlify Function) tự quyết định model từ biến môi trường server.
export const getAIProvider = () => env("VITE_AI_PROVIDER") || "openai";
export const getAIModel = () => env("VITE_AI_MODEL") || "gpt-4.1-mini";

const normalizeSources = (value: unknown): PoliticalAISource[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.map(item => {
    const row = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const sourceType = ["learning", "policy", "exam", "review"].includes(String(row.type))
      ? (String(row.type) as AISourceType)
      : "learning";
    const versionLabel = row.versionLabel ? String(row.versionLabel) : undefined;
    const source = row.source ? String(row.source) : undefined;
    const scope = row.scope ? String(row.scope) : undefined;
    const baseTitle = String(row.title || row.name || "Nguồn tham khảo");
    return {
      type: sourceType,
      title: [baseTitle, versionLabel ? `Phiên bản ${versionLabel}` : "", source ? `Nguồn: ${source}` : "", scope ? `Phạm vi: ${scope}` : ""]
        .filter(Boolean).join(" · "),
      id: row.id ? String(row.id) : undefined,
      documentId: row.documentId ? String(row.documentId) : undefined,
      fileId: row.fileId ? String(row.fileId) : undefined,
      url: row.url && /^https:\/\//i.test(String(row.url)) ? String(row.url) : undefined,
      versionLabel, source, scope
    };
  }).filter(source => {
    // Một tài liệu chỉ hiện một lần trong Nguồn tham khảo, kể cả khi máy
    // chủ trả nhiều đoạn của cùng tài liệu (bản cũ/cache).
    const key = String((source as any).documentId || (source as any).fileId || source.id || "")
      .replace(/#c\d+$/, "") || source.title.toLowerCase();
    const dedupeKey = source.id || (source as any).documentId || (source as any).fileId ? key : source.title.toLowerCase();
    if (seen.has(dedupeKey)) return false;
    seen.add(dedupeKey);
    return true;
  });
};

const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === "object" ? (value as Record<string, any>) : {};

/**
 * Chuẩn hóa nhiều định dạng trả lời gặp trong thực tế:
 * {ok,data:{answer}}, {answer}, {content}, {text}, {result}, {data:"..."},
 * OpenAI {choices:[{message:{content}}]}, Gemini {candidates:[{content:{parts:[{text}]}}]}.
 */
const extractAnswer = (result: unknown): { answer: string; data: Record<string, any> } => {
  if (typeof result === "string") return { answer: result.trim(), data: {} };
  const root = asRecord(result);
  const data = typeof root.data === "string" ? {} : asRecord(root.data);
  const choice = asRecord(Array.isArray(root.choices) ? root.choices[0] : undefined);
  const candidate = asRecord(Array.isArray(root.candidates) ? root.candidates[0] : undefined);
  const candidateParts = asRecord(candidate.content).parts;
  const candidateText = Array.isArray(candidateParts)
    ? candidateParts.map(part => String(asRecord(part).text || "")).join("")
    : "";
  const answer = String(
    data.answer ||
      data.content ||
      data.text ||
      root.answer ||
      root.content ||
      root.text ||
      root.result ||
      (typeof root.data === "string" ? root.data : "") ||
      asRecord(choice.message).content ||
      choice.text ||
      candidateText ||
      ""
  ).trim();
  return { answer, data: Object.keys(data).length ? data : root };
};

const errorFromStatus = (status: number, serverCode?: string, upstreamStatus?: number, serverMessage?: string): AIError => {
  if (serverCode === "AI_CONTEXT_UNAVAILABLE" || serverCode === "AI_RECORDS_UNAVAILABLE") {
    return new AIError(serverCode, serverMessage || "Máy chủ học tập tạm thời chưa xác minh được phiên. Đồng chí vui lòng thử lại sau ít phút.", status, upstreamStatus);
  }
  if (serverCode === "AI_KEY_MISPLACED") {
    return new AIError(
      "AI_KEY_MISPLACED",
      "AI Chính trị viên tạm thời chưa sẵn sàng. Đồng chí báo quản trị kiểm tra cấu hình hệ thống; trong lúc chờ vẫn có thể học tài liệu, ôn tập.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_KEY_INVALID") {
    return new AIError(
      "AI_KEY_INVALID",
      "AI Chính trị viên tạm thời chưa sẵn sàng. Đồng chí báo quản trị kiểm tra cấu hình hệ thống; trong lúc chờ vẫn có thể học tài liệu, ôn tập.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_QUOTA") {
    return new AIError(
      "AI_QUOTA",
      "AI Chính trị viên tạm thời chưa sẵn sàng. Đồng chí vui lòng thử lại sau hoặc tiếp tục học tài liệu, ôn tập.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_MODEL_UNAVAILABLE") {
    return new AIError(
      "AI_MODEL_UNAVAILABLE",
      "AI Chính trị viên tạm thời chưa sẵn sàng. Đồng chí báo quản trị kiểm tra cấu hình hệ thống; trong lúc chờ vẫn có thể học tài liệu, ôn tập.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_NOT_CONFIGURED" || status === 503) {
    return new AIError(
      "AI_NOT_CONFIGURED",
      "AI Chính trị viên hiện chưa được kích hoạt. Đồng chí vẫn có thể học tài liệu, làm bài ôn tập và xem lại đáp án.",
      status,
      upstreamStatus
    );
  }
  if (status === 401 || status === 403) {
    return new AIError(
      "AI_UNAUTHORIZED",
      "Phiên đăng nhập chưa được máy chủ AI chấp nhận. Đồng chí đăng nhập lại rồi thử gửi câu hỏi.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_RATE_LIMITED" || status === 429) {
    return new AIError(
      "AI_RATE_LIMITED",
      "AI Chính trị viên đang bận. Đồng chí chờ ít phút rồi thử lại.",
      status,
      upstreamStatus
    );
  }
  if (status === 404 || status === 405 || status === 501) {
    return new AIError(
      "AI_ENDPOINT_NOT_FOUND",
      "Chưa tìm thấy điểm kết nối AI trên máy chủ. Đồng chí thử lại sau hoặc báo quản trị kiểm tra triển khai.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_TIMEOUT" || status === 504) {
    return new AIError(
      "AI_TIMEOUT",
      "AI trả lời quá lâu nên yêu cầu đã hết thời gian chờ. Đồng chí thử lại với câu hỏi ngắn hơn.",
      status,
      upstreamStatus
    );
  }
  if (serverCode === "AI_EMPTY_ANSWER") {
    return new AIError(
      "AI_EMPTY_ANSWER",
      "AI chưa trả về nội dung cho câu hỏi này. Đồng chí thử đặt câu hỏi cụ thể hơn.",
      status,
      upstreamStatus
    );
  }
  return new AIError(
    "AI_UPSTREAM",
    "Dịch vụ AI tạm thời chưa khả dụng. Đồng chí thử lại sau hoặc tiếp tục học tài liệu, ôn tập.",
    status,
    upstreamStatus
  );
};

const buildPayload = (action: string, request: PoliticalAIRequest) => ({
  action,
  // Trường cấp cao nhất để tương thích gateway/Apps Script đọc trực tiếp,
  // đồng thời giữ payload lồng nhau như định dạng cũ.
  question: request.question,
  message: request.question,
  mode: request.mode,
  provider: getAIProvider(),
  model: getAIModel(),
  payload: {
    ...request,
    provider: getAIProvider(),
    model: getAIModel(),
    context: {
      currentMaterial: {},
      recentReview: {},
      weakTopics: [],
      policyDocs: [],
      questionBank: [],
      ...(request.context || {})
    }
  }
});

const postAI = async (
  url: string,
  action: string,
  request: PoliticalAIRequest,
  options: { sameOrigin: boolean }
): Promise<PoliticalAIResponse> => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 22000);
  let response: Response;
  try {
    const headers: Record<string, string> = {
      // text/plain tránh CORS preflight với gateway Apps Script; phía
      // Netlify Function/Express vẫn parse JSON từ body như thường.
      "Content-Type": options.sameOrigin ? "application/json" : "text/plain;charset=UTF-8"
    };
    if (options.sameOrigin) {
      // Chỉ gửi token phiên cho máy chủ cùng origin, không gửi cho gateway ngoài.
      const token = window.localStorage?.getItem("app_auth_token");
      if (token) headers.Authorization = `Bearer ${token}`;
    }
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(buildPayload(action, request)),
      cache: "no-store",
      signal: controller.signal
    });
  } catch (error) {
    if ((error as Error)?.name === "AbortError") {
      throw new AIError("AI_TIMEOUT", "AI trả lời quá lâu nên yêu cầu đã hết thời gian chờ. Đồng chí thử lại với câu hỏi ngắn hơn.");
    }
    throw new AIError("AI_NETWORK", "Không kết nối được tới dịch vụ AI. Đồng chí kiểm tra đường truyền rồi thử lại.");
  } finally {
    window.clearTimeout(timeout);
  }

  const rawText = await response.text().catch(() => "");
  const contentType = response.headers.get("content-type") || "";
  // SPA fallback trả index.html (HTTP 200) khi endpoint/function không tồn tại:
  // phải coi là "không tìm thấy endpoint", không phải câu trả lời AI.
  if (/text\/html/i.test(contentType) || /^\s*<!doctype html/i.test(rawText) || /^\s*<html[\s>]/i.test(rawText)) {
    throw errorFromStatus(404);
  }

  let result: unknown = null;
  if (rawText) {
    try {
      result = JSON.parse(rawText);
    } catch {
      result = rawText;
    }
  }
  const root = asRecord(result);
  const serverCode = String(root.code || root.errorCode || asRecord(root.error).code || "");
  const upstreamStatus = Number(root.upstreamStatus || asRecord(root.error).upstreamStatus || 0) || undefined;

  if (!response.ok || root.ok === false || root.success === false) {
    throw errorFromStatus(response.status || 502, serverCode || undefined, upstreamStatus, String(root.message || asRecord(root.error).message || ""));
  }

  const { answer, data } = extractAnswer(result);
  if (!answer) {
    throw new AIError("AI_EMPTY_ANSWER", "AI chưa trả về nội dung cho câu hỏi này. Đồng chí thử đặt câu hỏi cụ thể hơn.");
  }

  return {
    answer,
    sources: normalizeSources(data.sources),
    mode: (data.mode || request.mode) as PoliticalAIMode,
    model: String(data.model || getAIModel() || ""),
    provider: String(data.provider || getAIProvider()),
    warnings: Array.isArray(data.warnings) ? data.warnings.map(String) : [],
    answerMode: data.answerMode === "general" || data.answerMode === "grounded" ? data.answerMode : undefined
  };
};

/**
 * Chỉ chuyển đường dự phòng khi yêu cầu chắc chắn chưa tới được dịch vụ AI
 * (endpoint không tồn tại / chưa cấu hình khóa), tránh gọi trùng gây tốn quota
 * khi lỗi nằm ở nhà cung cấp, giới hạn lượt hoặc hết thời gian chờ.
 */
const shouldFallback = (error: unknown): boolean =>
  error instanceof AIError && (error.code === "AI_ENDPOINT_NOT_FOUND" || error.code === "AI_NOT_CONFIGURED");

const callAI = async (
  action: "ai.chat" | "ai.summary" | "ai.explainQuestion",
  request: PoliticalAIRequest
): Promise<PoliticalAIResponse> => {
  const attempts: Array<{ url: string; sameOrigin: boolean }> = [
    { url: AI_FUNCTION_ENDPOINT, sameOrigin: true },
    { url: AI_API_ENDPOINT, sameOrigin: true }
  ];
  // WP-04 AI-03: no external gateway fallback. Unguarded gateway answers
  // cannot prove approved-source, exam-state or privacy enforcement.

  let lastError: unknown = null;
  for (let index = 0; index < attempts.length; index += 1) {
    try {
      return await postAI(attempts[index].url, action, request, attempts[index]);
    } catch (error) {
      lastError = error;
      const isLast = index === attempts.length - 1;
      if (isLast || !shouldFallback(error)) throw error;
    }
  }
  throw lastError;
};

const logDevelopmentError = (operation: string, error: unknown) => {
  if (isDevelopment()) console.error(`[aiService] ${operation}:`, error);
};

const withSafeLogging = async (operation: string, task: () => Promise<PoliticalAIResponse>) => {
  const startedAt=Date.now();
  try {
    return await task();
  } catch (error) {
    // Backend/catalog/Drive chập chờn thường qua ở lượt hai khi cache ấm.
    // Chỉ thử lại đúng một lần với lỗi tạm thời; không retry unauthorized,
    // cấu hình, quota hay rate-limit. Tin người học không bị nhân đôi vì
    // UI chỉ thêm một tin và giữ nguyên request này.
    const retryable=error instanceof AIError&&["AI_UPSTREAM","AI_NETWORK"].includes(error.code);
    // Không tự retry sau timeout/chờ lâu: 45s + retry từng biến một lượt
    // hỏi thành >60 giây blank. Chỉ retry lỗi nhanh, tổng vẫn <~25 giây;
    // timeout hiện lỗi rõ + nút Thử lại thủ công, giữ nguyên câu hỏi.
    if(retryable&&Date.now()-startedAt<6_000){
      await new Promise(resolve=>window.setTimeout(resolve,800));
      try{return await task();}catch(retryError){logDevelopmentError(operation,retryError);throw retryError;}
    }
    logDevelopmentError(operation, error);
    throw error;
  }
};

export const toPoliticalAIUser = (user: User): PoliticalAIUser => ({ role: user.role });

export type AIConfigurationProbe = "configured" | "not_configured" | "unknown";

export const aiService = {
  /**
   * Luôn cho phép thử gửi: đường chính là Netlify Function cùng origin nên
   * không cần biến VITE_* nào. Đây KHÔNG phải khẳng định AI đang hoạt động;
   * trạng thái chỉ được xác nhận sau câu trả lời thành công đầu tiên.
   */
  isConfigured(): boolean {
    return true;
  },

  /**
   * Kiểm tra nhẹ phía máy chủ đã có khóa AI hay chưa (không gọi model,
   * không lộ khóa, không xác chứng khóa/quota/model). Chỉ kết luận
   * "not_configured" khi máy chủ trả lời rõ
   * ràng; mọi trường hợp mơ hồ đều là "unknown" để không chặn người học.
   */
  async probeConfiguration(): Promise<AIConfigurationProbe> {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(AI_FUNCTION_STATUS_ENDPOINT, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal
      });
      const contentType = response.headers.get("content-type") || "";
      if (!/application\/json/i.test(contentType)) return "unknown";
      const data = asRecord(await response.json().catch(() => null));
      if (data.configured === true) return "configured";
      if (data.configured === false) return isAIGatewayConfigured() ? "unknown" : "not_configured";
      return "unknown";
    } catch {
      return "unknown";
    } finally {
      window.clearTimeout(timeout);
    }
  },

  /** Preload/index tài liệu ngay khi chọn; lỗi preload không chặn chat. */
  preloadMaterial(material: { recordId?: string; fileId?: string; title?: string; topicId?: string; versionLabel?: string; source?: string }): void {
    if (!material.fileId) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 26000);
    const token = window.localStorage?.getItem("app_auth_token");
    void fetch(AI_FUNCTION_PRELOAD_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(material),
      cache: "no-store",
      signal: controller.signal
    }).catch(() => undefined).finally(() => window.clearTimeout(timeout));
  },

  async chatWithPoliticalAI(payload: PoliticalAIRequest): Promise<PoliticalAIResponse> {
    return withSafeLogging("chat", () => callAI("ai.chat", payload));
  },

  async summarizeMaterial(fileId: string, payload: Omit<PoliticalAIRequest, "mode" | "fileId">): Promise<PoliticalAIResponse> {
    return withSafeLogging("summary", () => callAI("ai.summary", { ...payload, mode: "FAST", fileId }));
  },

  async explainQuestion(payload: Omit<PoliticalAIRequest, "mode">): Promise<PoliticalAIResponse> {
    return withSafeLogging("explainQuestion", () => callAI("ai.explainQuestion", { ...payload, mode: "EXPLAIN" }));
  },

  async generateStudyPlan(payload: Omit<PoliticalAIRequest, "mode">): Promise<PoliticalAIResponse> {
    return withSafeLogging("studyPlan", () => callAI("ai.chat", { ...payload, mode: "STUDY_PLAN" }));
  },

  async askPolicyQuestion(payload: Omit<PoliticalAIRequest, "mode">): Promise<PoliticalAIResponse> {
    return withSafeLogging("policy", () => callAI("ai.chat", { ...payload, mode: "POLICY" }));
  }
};

export default aiService;
