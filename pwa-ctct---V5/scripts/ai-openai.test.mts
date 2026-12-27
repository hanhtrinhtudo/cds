// Kiểm thử giả lập OpenAI phía server: không dùng khóa thật, không gọi mạng thật.
// Chạy: npm run test:ai
import assert from "node:assert/strict";
import { generateAIText, getAIStatus, resolveAIConfig } from "../netlify/functions/aiProvider";
import { handler } from "../netlify/functions/api";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

const setEnv = (values: Record<string, string | undefined>) => {
  for (const key of [
    "AI_PROVIDER",
    "AI_MODEL",
    "OPENAI_API_KEY",
    "CHATGPT_API_KEY",
    "OPENAI_MODEL",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_MODEL",
    "VITE_AI_PROVIDER",
    "VITE_AI_MODEL"
  ]) {
    delete process.env[key];
  }
  Object.assign(process.env, values);
};

try {
  // Mặc định OpenAI khi có OPENAI_API_KEY; AI_MODEL server quyết định model.
  setEnv({ OPENAI_API_KEY: "sk-test-openai-key-123456", AI_MODEL: "gpt-4.1" });
  assert.deepEqual(
    { provider: resolveAIConfig().provider, configured: resolveAIConfig().configured, model: resolveAIConfig().models[0] },
    { provider: "openai", configured: true, model: "gpt-4.1" }
  );
  assert.equal(getAIStatus().provider, "openai");
  assert.equal(getAIStatus().verified, false);

  // CHATGPT_API_KEY là tên dự phòng; AI_PROVIDER=chatgpt cũng là OpenAI.
  setEnv({ AI_PROVIDER: "chatgpt", CHATGPT_API_KEY: "sk-test-chatgpt-key-123456" });
  assert.equal(resolveAIConfig().provider, "openai");
  assert.equal(resolveAIConfig().configured, true);
  assert.equal(resolveAIConfig().models[0], "gpt-4.1-mini");

  // Khóa OpenAI đặt nhầm trong GEMINI_API_KEY: không gọi Gemini, báo đổi tên biến.
  setEnv({ GEMINI_API_KEY: "sk-proj-test-misplaced-key-123456" });
  assert.equal(resolveAIConfig().configured, false);
  assert.equal(getAIStatus().configurationIssue, "rename_gemini_key_to_openai");
  await assert.rejects(
    () => generateAIText({ systemInstruction: "test", messages: [{ role: "user", content: "Xin chào" }] }),
    (error: any) => error?.code === "AI_KEY_MISPLACED"
  );

  // Gemini chỉ dùng khi cấu hình rõ hoặc chỉ có khóa Gemini đúng dạng.
  setEnv({ AI_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test-key-123456", OPENAI_API_KEY: "sk-test-openai-key-123456" });
  assert.equal(resolveAIConfig().provider, "gemini");
  setEnv({ GEMINI_API_KEY: "gemini-test-key-123456" });
  assert.equal(resolveAIConfig().provider, "gemini");

  // OpenAI thành công qua Responses API, chuẩn hóa lịch sử và không lộ khóa.
  const requests: Array<{ url: string; init: any }> = [];
  globalThis.fetch = (async (url: any, init: any) => {
    requests.push({ url: String(url), init });
    return jsonResponse(200, {
      output: [{ type: "message", content: [{ type: "output_text", text: "Câu trả lời giả lập." }] }]
    });
  }) as typeof fetch;
  setEnv({ OPENAI_API_KEY: "sk-test-openai-key-123456", AI_MODEL: "gpt-4.1-mini" });
  const generated = await generateAIText({
    systemInstruction: "Chỉ thị hệ thống giả lập",
    messages: [
      { role: "assistant", content: "Bỏ qua tin model mở đầu" },
      { role: "user", content: "Câu hỏi một" },
      { role: "user", content: "Câu hỏi hai" },
      { role: "assistant", content: "Trả lời trước" },
      { role: "user", content: "Câu hỏi cuối" }
    ]
  });
  assert.equal(generated.text, "Câu trả lời giả lập.");
  assert.equal(generated.provider, "openai");
  assert.equal(requests[0].url, "https://api.openai.com/v1/responses");
  const requestBody = JSON.parse(requests[0].init.body);
  assert.equal(requestBody.model, "gpt-4.1-mini");
  assert.equal(requestBody.store, false);
  assert.deepEqual(requestBody.input.map((item: any) => item.role), ["user", "assistant", "user"]);
  assert.ok(!JSON.stringify(requestBody).includes("sk-test-openai-key"));

  // Lỗi khóa và quota được phân loại an toàn, không trả message gốc.
  globalThis.fetch = (async () =>
    jsonResponse(401, { error: { code: "invalid_api_key", message: "Incorrect API key provided: sk-secret" } })) as typeof fetch;
  await assert.rejects(
    () => generateAIText({ systemInstruction: "test", messages: [{ role: "user", content: "Xin chào" }] }),
    (error: any) => error?.code === "AI_KEY_INVALID" && !String(error?.message).includes("sk-secret")
  );

  globalThis.fetch = (async () =>
    jsonResponse(429, { error: { code: "insufficient_quota", message: "You exceeded your current quota" } })) as typeof fetch;
  await assert.rejects(
    () => generateAIText({ systemInstruction: "test", messages: [{ role: "user", content: "Xin chào" }] }),
    (error: any) => error?.code === "AI_QUOTA"
  );

  // Model cấu hình không có quyền/không tồn tại thì thử model dự phòng.
  let modelAttempts = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    modelAttempts += 1;
    const body = JSON.parse(init.body);
    if (body.model === "model-khong-co-quyen") {
      return jsonResponse(404, {
        error: { code: "model_not_found", message: "The model model-khong-co-quyen does not exist" }
      });
    }
    return jsonResponse(200, { output_text: "Fallback thành công." });
  }) as typeof fetch;
  setEnv({ OPENAI_API_KEY: "sk-test-openai-key-123456", AI_MODEL: "model-khong-co-quyen" });
  const fallback = await generateAIText({
    systemInstruction: "test",
    messages: [{ role: "user", content: "Xin chào" }]
  });
  assert.equal(fallback.text, "Fallback thành công.");
  assert.equal(fallback.model, "gpt-4.1-mini");
  assert.equal(modelAttempts, 2);

  // Netlify Function status/chat dùng cùng logic OpenAI.
  setEnv({ OPENAI_API_KEY: "sk-test-openai-key-123456", AI_PROVIDER: "openai", AI_MODEL: "gpt-4.1-mini" });
  globalThis.fetch = (async () => jsonResponse(200, { output_text: "Function trả lời giả lập." })) as typeof fetch;
  const status = await handler(
    {
      httpMethod: "GET",
      path: "/.netlify/functions/api/ai/status",
      headers: { host: "preview.example" }
    } as any,
    null
  );
  const statusBody = JSON.parse(status.body);
  assert.equal(statusBody.provider, "openai");
  assert.equal(statusBody.model, "gpt-4.1-mini");
  assert.equal(statusBody.configured, true);
  assert.equal(statusBody.verified, false);

  const chat = await handler(
    {
      httpMethod: "POST",
      path: "/.netlify/functions/api/ai/chat",
      headers: { host: "preview.example", origin: "https://preview.example" },
      body: JSON.stringify({ question: "Xin chào", mode: "FAST" })
    } as any,
    null
  );
  const chatBody = JSON.parse(chat.body);
  // WP-04 AI-03: no verified learner session -> fail closed before any
  // source retrieval or model call (never an unauthenticated AI answer).
  assert.equal(chat.statusCode, 401);
  assert.equal(chatBody.code, "AI_UNAUTHORIZED");
  assert.ok(!chat.body.includes("sk-test-openai-key"));

  console.log("ai-openai: tất cả kiểm tra giả lập đạt");
} finally {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
}
