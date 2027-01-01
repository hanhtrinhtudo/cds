// AI provider phía server dùng chung cho Netlify Function và Express.
// Khóa chỉ đọc từ biến môi trường server, không bao giờ trả về trình duyệt,
// không ghi khóa/câu hỏi/message gốc của nhà cung cấp vào log hoặc response.

export type AIProvider = "openai" | "gemini";
export type AIMessage = { role: "user" | "assistant"; content: string };
export type AIFailureCode =
  | "AI_NOT_CONFIGURED"
  | "AI_KEY_MISPLACED"
  | "AI_KEY_INVALID"
  | "AI_QUOTA"
  | "AI_MODEL_UNAVAILABLE"
  | "AI_RATE_LIMITED"
  | "AI_TIMEOUT"
  | "AI_UPSTREAM";

export type AIConfig = {
  provider: AIProvider;
  apiKey: string;
  configured: boolean;
  models: string[];
  configurationIssue?: "rename_gemini_key_to_openai";
};

export type AIGenerationResult = {
  text: string;
  provider: AIProvider;
  model: string;
  blocked?: boolean;
};

type ProviderFailure = {
  code: Exclude<AIFailureCode, "AI_NOT_CONFIGURED" | "AI_KEY_MISPLACED">;
  upstreamStatus?: number;
  retryable: boolean;
  fallbackModel: boolean;
  simplifiedRetry?: boolean;
};

const cleanEnvSecret = (value: unknown): string => {
  let cleaned = String(value || "").trim();
  if (
    cleaned.length >= 2 &&
    ((cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\s+/g, "");
};

const cleanEnvValue = (value: unknown): string => String(value || "").trim();

const looksLikeOpenAIKey = (value: string): boolean => /^sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}$/.test(value);

const normalizeProvider = (value: unknown): AIProvider | null => {
  const normalized = cleanEnvValue(value).toLowerCase();
  if (["openai", "chatgpt", "chat-gpt"].includes(normalized)) return "openai";
  if (["gemini", "google", "google-gemini"].includes(normalized)) return "gemini";
  return null;
};

const unique = (values: string[]): string[] => [...new Set(values.filter(Boolean))];

const openAIModelCandidates = (env: NodeJS.ProcessEnv): string[] => {
  const configured = [env.AI_MODEL, env.OPENAI_MODEL, env.VITE_AI_MODEL]
    .map(cleanEnvValue)
    .filter(value => value && !/^gemini-/i.test(value) && /^[\w.-]+$/.test(value));
  return unique([
    ...configured,
    "gpt-4.1-mini",
    "gpt-4o-mini",
    "gpt-4.1",
    "gpt-5-mini"
  ]);
};

const geminiModelCandidates = (env: NodeJS.ProcessEnv): string[] => {
  const configured = [env.AI_MODEL, env.GEMINI_MODEL, env.VITE_AI_MODEL]
    .map(cleanEnvValue)
    .filter(value => /^gemini-[\w.-]+$/i.test(value));
  return unique([
    ...configured,
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-flash-latest",
    "gemini-2.0-flash"
  ]);
};

/**
 * Chọn provider theo thứ tự an toàn:
 * 1. AI_PROVIDER tường minh (openai/chatgpt hoặc gemini/google).
 * 2. Có OPENAI_API_KEY/CHATGPT_API_KEY thì mặc định OpenAI.
 * 3. Chỉ có GEMINI_API_KEY/GOOGLE_API_KEY đúng dạng Gemini thì dùng Gemini.
 * Khóa trông giống OpenAI nhưng đặt trong GEMINI_API_KEY không bị đem gọi
 * Gemini và cũng không tự suy đoán dùng như OpenAI: báo quản trị đổi tên biến.
 */
export const resolveAIConfig = (env: NodeJS.ProcessEnv = process.env): AIConfig => {
  const explicitProvider = normalizeProvider(env.AI_PROVIDER);
  const openAIKey = cleanEnvSecret(env.OPENAI_API_KEY) || cleanEnvSecret(env.CHATGPT_API_KEY);
  const geminiKey = cleanEnvSecret(env.GEMINI_API_KEY) || cleanEnvSecret(env.GOOGLE_API_KEY);
  const geminiKeyLooksOpenAI = Boolean(geminiKey && looksLikeOpenAIKey(geminiKey));

  if (explicitProvider === "openai") {
    return {
      provider: "openai",
      apiKey: openAIKey,
      configured: Boolean(openAIKey),
      models: openAIModelCandidates(env),
      ...(!openAIKey && geminiKeyLooksOpenAI
        ? { configurationIssue: "rename_gemini_key_to_openai" as const }
        : {})
    };
  }

  if (explicitProvider === "gemini") {
    const usableGeminiKey = geminiKeyLooksOpenAI ? "" : geminiKey;
    return {
      provider: "gemini",
      apiKey: usableGeminiKey,
      configured: Boolean(usableGeminiKey),
      models: geminiModelCandidates(env),
      ...(!usableGeminiKey && geminiKeyLooksOpenAI
        ? { configurationIssue: "rename_gemini_key_to_openai" as const }
        : {})
    };
  }

  if (openAIKey) {
    return {
      provider: "openai",
      apiKey: openAIKey,
      configured: true,
      models: openAIModelCandidates(env)
    };
  }

  if (geminiKeyLooksOpenAI) {
    return {
      provider: "openai",
      apiKey: "",
      configured: false,
      models: openAIModelCandidates(env),
      configurationIssue: "rename_gemini_key_to_openai"
    };
  }

  return {
    provider: "gemini",
    apiKey: geminiKey,
    configured: Boolean(geminiKey),
    models: geminiModelCandidates(env)
  };
};

export const getAIStatus = (env: NodeJS.ProcessEnv = process.env) => {
  const config = resolveAIConfig(env);
  return {
    ok: true,
    configured: config.configured,
    // Có khóa không đồng nghĩa khóa/quota/model còn dùng được. Không gọi model
    // tại endpoint status để tránh tốn quota; chỉ câu trả lời thành công mới
    // xác chứng kết nối.
    verified: false,
    verification: "not_checked",
    provider: config.provider,
    model: config.models[0],
    ...(config.configurationIssue ? { configurationIssue: config.configurationIssue } : {})
  };
};

const aiFailureError = (
  code: AIFailureCode,
  provider: AIProvider,
  details: { upstreamStatus?: number; retryable?: boolean } = {}
) =>
  Object.assign(new Error(code), {
    code,
    provider,
    upstreamStatus: details.upstreamStatus,
    retryable: details.retryable ?? false
  });

const normalizeMessages = (messages: AIMessage[], simplified: boolean): AIMessage[] => {
  const usable = messages
    .map(message => ({
      role: message.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: String(message.content || "").trim().slice(0, 11000)
    }))
    .filter(message => message.content);
  if (simplified) {
    const lastUser = [...usable].reverse().find(message => message.role === "user");
    return lastUser ? [lastUser] : [];
  }

  const normalized: AIMessage[] = [];
  for (const message of usable.slice(-8)) {
    if (!normalized.length && message.role === "assistant") continue;
    const previous = normalized[normalized.length - 1];
    if (previous?.role === message.role) {
      previous.content = `${previous.content}\n\n${message.content}`.slice(0, 12000);
    } else {
      normalized.push({ ...message });
    }
  }
  return normalized;
};

const safeErrorFields = (data: any) => {
  const error = data?.error && typeof data.error === "object" ? data.error : {};
  return {
    code: String(error.code || "").toLowerCase(),
    type: String(error.type || "").toLowerCase(),
    param: String(error.param || "").toLowerCase(),
    message: String(error.message || "").toLowerCase(),
    status: String(error.status || "").toUpperCase(),
    reason: Array.isArray(error.details)
      ? error.details
          .map((item: any) => String(item?.reason || "").toUpperCase())
          .find((item: string) => /^[A-Z][A-Z0-9_]{2,80}$/.test(item)) || ""
      : ""
  };
};

const classifyOpenAIFailure = (status: number, data: any, model: string): ProviderFailure => {
  const fields = safeErrorFields(data);
  const combined = `${fields.code} ${fields.type} ${fields.param} ${fields.message}`;
  const modelMentioned = combined.includes(model.toLowerCase()) || /\bmodel\b/.test(combined);

  if (
    status === 429 &&
    /insufficient_quota|quota|billing|credit|exceeded your current quota/.test(combined)
  ) {
    return { code: "AI_QUOTA", upstreamStatus: status, retryable: true, fallbackModel: false };
  }
  if (
    status === 401 ||
    /invalid_api_key|incorrect api key|invalid api key|authentication/.test(combined)
  ) {
    return { code: "AI_KEY_INVALID", upstreamStatus: status, retryable: false, fallbackModel: false };
  }
  if (
    status === 404 ||
    /model_not_found|model.*(not found|does not exist|not available|unsupported)|does not have access to model/.test(combined)
  ) {
    return { code: "AI_MODEL_UNAVAILABLE", upstreamStatus: status, retryable: false, fallbackModel: true };
  }
  if (status === 403) {
    if (modelMentioned && /permission|access|not available|not enabled|unsupported/.test(combined)) {
      return { code: "AI_MODEL_UNAVAILABLE", upstreamStatus: status, retryable: false, fallbackModel: true };
    }
    return { code: "AI_KEY_INVALID", upstreamStatus: status, retryable: false, fallbackModel: false };
  }
  if (status === 429) {
    // Rate limit tạm thời (không phải hết quota/billing): thử model dự
    // phòng, và báo AI_RATE_LIMITED để client/harness chờ rồi thử lại thay
    // vì kết luận hết hạn mức.
    return { code: "AI_RATE_LIMITED", upstreamStatus: status, retryable: true, fallbackModel: true };
  }
  if (status === 400) {
    if (modelMentioned && /unsupported|not supported|invalid.*model/.test(combined)) {
      return { code: "AI_MODEL_UNAVAILABLE", upstreamStatus: status, retryable: false, fallbackModel: true };
    }
    return {
      code: "AI_UPSTREAM",
      upstreamStatus: status,
      retryable: false,
      fallbackModel: false,
      simplifiedRetry: true
    };
  }
  return {
    code: "AI_UPSTREAM",
    upstreamStatus: status,
    retryable: status >= 500,
    fallbackModel: status >= 500
  };
};

const extractOpenAIText = (data: any): { text: string; blocked: boolean } => {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return { text: data.output_text.trim(), blocked: false };
  }
  const output = Array.isArray(data?.output) ? data.output : [];
  const texts: string[] = [];
  let blocked = false;
  for (const item of output) {
    const content = Array.isArray(item?.content) ? item.content : [];
    for (const part of content) {
      if (part?.type === "refusal") blocked = true;
      if ((part?.type === "output_text" || part?.type === "text") && typeof part?.text === "string") {
        texts.push(part.text);
      }
    }
  }
  // Tương thích dự phòng nếu gateway/model trả định dạng Chat Completions.
  const choice = Array.isArray(data?.choices) ? data.choices[0] : undefined;
  const choiceText = choice?.message?.content || choice?.text;
  if (typeof choiceText === "string") texts.push(choiceText);
  if (choice?.finish_reason === "content_filter") blocked = true;
  return { text: texts.join("").trim(), blocked };
};

async function callOpenAI(
  config: AIConfig,
  model: string,
  systemInstruction: string,
  messages: AIMessage[],
  timeoutMs: number,
  simplified: boolean,
  maxOutputTokens = 800
): Promise<{ text?: string; blocked?: boolean; failure?: ProviderFailure }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  let response: Response;
  try {
    // Responses API là định dạng hiện hành của OpenAI. Khóa chỉ ở header
    // phía server; không gửi khóa/model bí mật nào xuống trình duyệt.
    response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`
      },
      body: JSON.stringify({
        model,
        instructions: systemInstruction,
        input: normalizeMessages(messages, simplified).map(message => ({
          role: message.role,
          content: message.content
        })),
        max_output_tokens: maxOutputTokens,
        store: false
      }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }

  const data: any = await response.json().catch(() => null);
  if (!response.ok) return { failure: classifyOpenAIFailure(response.status, data, model) };
  const extracted = extractOpenAIText(data);
  return { text: extracted.text, blocked: extracted.blocked && !extracted.text };
}

const classifyGeminiFailure = (status: number, data: any, model: string): ProviderFailure => {
  const fields = safeErrorFields(data);
  const combined = `${fields.code} ${fields.type} ${fields.message}`;
  const modelMentioned = combined.includes(model.toLowerCase()) || /\bmodel\b/.test(combined);

  if (status === 429 || fields.status === "RESOURCE_EXHAUSTED" || /quota|rate limit|resource exhausted/.test(combined)) {
    // RESOURCE_EXHAUSTED của Gemini thường là giới hạn theo phút; chỉ coi
    // là hết quota khi thông điệp nói rõ quota/billing/credit.
    const quota = /insufficient_quota|billing|credit|exceeded your current quota/.test(combined);
    return quota
      ? { code: "AI_QUOTA", upstreamStatus: status, retryable: true, fallbackModel: false }
      : { code: "AI_RATE_LIMITED", upstreamStatus: status, retryable: true, fallbackModel: true };
  }
  if (
    status === 401 ||
    fields.reason === "API_KEY_INVALID" ||
    /api key not valid|api_key_invalid|invalid api key|key.*leaked|reported as leaked/.test(combined)
  ) {
    return { code: "AI_KEY_INVALID", upstreamStatus: status, retryable: false, fallbackModel: false };
  }
  if (status === 404 || /model.*(not found|not supported|unavailable|does not exist)|not found.*model/.test(combined)) {
    return { code: "AI_MODEL_UNAVAILABLE", upstreamStatus: status, retryable: false, fallbackModel: true };
  }
  if (status === 403 || fields.status === "PERMISSION_DENIED") {
    if (modelMentioned && /permission|access|not available|not enabled|unsupported/.test(combined)) {
      return { code: "AI_MODEL_UNAVAILABLE", upstreamStatus: status, retryable: false, fallbackModel: true };
    }
    return { code: "AI_KEY_INVALID", upstreamStatus: status, retryable: false, fallbackModel: false };
  }
  if (status === 400) {
    return {
      code: "AI_UPSTREAM",
      upstreamStatus: status,
      retryable: false,
      fallbackModel: false,
      simplifiedRetry: true
    };
  }
  return {
    code: "AI_UPSTREAM",
    upstreamStatus: status,
    retryable: status >= 500,
    fallbackModel: status >= 500
  };
};

async function callGemini(
  config: AIConfig,
  model: string,
  systemInstruction: string,
  messages: AIMessage[],
  timeoutMs: number,
  simplified: boolean,
  maxOutputTokens = 800
): Promise<{ text?: string; blocked?: boolean; failure?: ProviderFailure }> {
  const contents = normalizeMessages(messages, simplified).map(message => ({
    role: message.role === "assistant" ? "model" : "user",
    parts: [{ text: message.content }]
  }));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: { temperature: 0.1, maxOutputTokens }
        }),
        signal: controller.signal
      }
    );
  } finally {
    clearTimeout(timeout);
  }

  const data: any = await response.json().catch(() => null);
  if (!response.ok) return { failure: classifyGeminiFailure(response.status, data, model) };

  const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : undefined;
  const parts = candidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts
        .filter((part: any) => !part?.thought)
        .map((part: any) => String(part?.text || ""))
        .join("")
        .trim()
    : "";
  const finishReason = String(candidate?.finishReason || "");
  const blocked =
    Boolean(data?.promptFeedback?.blockReason) ||
    ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"].includes(finishReason);
  return { text, blocked: blocked && !text };
}

export async function generateAIText(options: {
  systemInstruction: string;
  messages: AIMessage[];
  env?: NodeJS.ProcessEnv;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<AIGenerationResult> {
  const config = resolveAIConfig(options.env);
  if (config.configurationIssue === "rename_gemini_key_to_openai") {
    throw aiFailureError("AI_KEY_MISPLACED", config.provider);
  }
  if (!config.configured || !config.apiKey) {
    throw aiFailureError("AI_NOT_CONFIGURED", config.provider);
  }

  const deadline = Date.now() + Math.min(12_000,Math.max(1_500,options.timeoutMs||10_000));
  const queue = [...config.models];
  const transientRetries = new Map<string, number>();
  let simplifiedRetryUsed = false;
  let lastFailure: ProviderFailure | null = null;

  while (queue.length) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 2000) {
      throw aiFailureError("AI_TIMEOUT", config.provider, {
        upstreamStatus: lastFailure?.upstreamStatus,
        retryable: true
      });
    }

    const model = queue.shift() as string;
    try {
      const result =
        config.provider === "openai"
          ? await callOpenAI(
              config,
              model,
              options.systemInstruction,
              options.messages,
              Math.min(8_000, remainingMs - 300),
              simplifiedRetryUsed,
              options.maxOutputTokens
            )
          : await callGemini(
              config,
              model,
              options.systemInstruction,
              options.messages,
              Math.min(8_000, remainingMs - 300),
              simplifiedRetryUsed,
              options.maxOutputTokens
            );

      if (result.text) {
        return { text: result.text, provider: config.provider, model };
      }
      if (result.blocked) {
        return {
          text: "AI chưa thể trả lời nội dung này. Đồng chí thử diễn đạt lại câu hỏi theo hướng học tập, ôn luyện hoặc tra cứu văn bản chính thức.",
          provider: config.provider,
          model,
          blocked: true
        };
      }

      const failure =
        result.failure ||
        ({
          code: "AI_UPSTREAM",
          upstreamStatus: 200,
          retryable: true,
          fallbackModel: true
        } satisfies ProviderFailure);
      lastFailure = failure;
      console.error(
        `[ai] provider=${config.provider} failure code=${failure.code} upstreamStatus=${failure.upstreamStatus || "unknown"} model=${model}`
      );

      if (failure.simplifiedRetry && !simplifiedRetryUsed) {
        simplifiedRetryUsed = true;
        queue.unshift(model);
        continue;
      }
      if (failure.fallbackModel && queue.length && deadline - Date.now() > 3000) continue;
      if (failure.code === "AI_UPSTREAM" && failure.retryable) {
        const retries = transientRetries.get(model) || 0;
        if (retries < 1 && deadline - Date.now() > 4000) {
          transientRetries.set(model, retries + 1);
          await new Promise(resolve => setTimeout(resolve, 400));
          queue.unshift(model);
          continue;
        }
        if (queue.length && deadline - Date.now() > 4000) continue;
      }
      throw aiFailureError(failure.code, config.provider, {
        upstreamStatus: failure.upstreamStatus,
        retryable: failure.retryable
      });
    } catch (error: any) {
      if (error?.code && String(error.code).startsWith("AI_")) throw error;
      if (error?.name === "AbortError") {
        lastFailure = {
          code: "AI_TIMEOUT",
          retryable: true,
          fallbackModel: true
        };
        console.error(`[ai] provider=${config.provider} timeout model=${model}`);
        if (queue.length && deadline - Date.now() > 4000) continue;
        throw aiFailureError("AI_TIMEOUT", config.provider, { retryable: true });
      }
      console.error(`[ai] provider=${config.provider} request failed:`, error?.name || "unknown");
      lastFailure = {
        code: "AI_UPSTREAM",
        retryable: true,
        fallbackModel: true
      };
      if (queue.length && deadline - Date.now() > 4000) continue;
      throw aiFailureError("AI_UPSTREAM", config.provider, { retryable: true });
    }
  }

  throw aiFailureError(lastFailure?.code || "AI_UPSTREAM", config.provider, {
    upstreamStatus: lastFailure?.upstreamStatus,
    retryable: lastFailure?.retryable ?? true
  });
}
