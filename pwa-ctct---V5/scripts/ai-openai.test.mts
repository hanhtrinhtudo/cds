// Kiểm thử giả lập OpenAI phía server: không dùng khóa thật, không gọi mạng thật.
// Chạy: npm run test:ai
import assert from "node:assert/strict";
import { generateAIText, getAIStatus, resolveAIConfig } from "../netlify/functions/aiProvider";
import { handler, extractPdfText, classifyDocumentText, extractOfficeText, DOCUMENT_EXTRACTOR_VERSION } from "../netlify/functions/api";
import { chunkDocumentText, retrieveKnowledgeChunks, knowledgeDocument, knowledgeCitationLabel, estimateKnowledgeTokens, estimateChunksTokens } from "../src/utils/knowledgeBase";
import { aiPromptWithSources, guardAIAnswer } from "../src/utils/aiGuard";
import { deflateSync, deflateRawSync } from "node:zlib";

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


  // 429 rate-limit tạm thời không phải hết quota: báo AI_RATE_LIMITED để
  // client/harness chờ rồi thử lại.
  globalThis.fetch = (async () =>
    jsonResponse(429, { error: { code: "rate_limit_exceeded", message: "Rate limit reached" } })) as typeof fetch;
  setEnv({ OPENAI_API_KEY: "sk-test-openai-key-123456", AI_MODEL: "gpt-4.1-mini" });
  await assert.rejects(
    () => generateAIText({ systemInstruction: "test", messages: [{ role: "user", content: "Xin chào" }] }),
    (error: any) => error?.code === "AI_RATE_LIMITED"
  );

  // Endpoint grounded flow: verified context + approved records + model
  // quote. System instruction must be quote-only (no bullets/footer fight
  // with the extractive guard); answer publishes the verbatim excerpt with
  // the seeded source identity.
  const goldenSentence = "Bước đối chiếu sổ giao ca yêu cầu ghi rõ người bàn giao, người nhận và thời điểm chuyển ca trong cùng một dòng sổ.";
  const goldenTitle = "TEST WP04 Golden bài học kiểm chứng AI";
  let openAIRequest: any = null;
  let recordsFailure = false;
  let verifiedTransientFailures=0;let verifiedFailure=false;let lastVerifiedContext:any=null;let verifiedCalls=0;
  let activeOfficialExam = false;
  let generalCalls = 0;
  let recordsCalls = 0;
  let pdfLessonMode=false;
  let legacyPdfMode=false;
  let modelCalls = 0;
  let hangLegacy=false;let hangModel=false;let durableIndex:any=null;let durableGets=0;let durablePuts=0;let catalogCalls=0;let driveCalls=0;
  const hangUntilAbort=(init:any)=>new Promise((_resolve,reject)=>{const signal=init?.signal;const keepAlive=setInterval(()=>undefined,1000);const fail=()=>{clearInterval(keepAlive);reject(new DOMException("aborted","AbortError"));};if(signal?.aborted)fail();else signal?.addEventListener?.("abort",fail,{once:true});});
  process.env.CONTEXT = "deploy-preview";
  process.env.CDS_PREVIEW_BACKEND_URL =
    "https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec";
  globalThis.fetch = (async (url: any, init: any) => {
    const target = String(url);
    if (target.includes("api.openai.com")) {
      if(hangModel)return hangUntilAbort(init);
      modelCalls += 1;
      openAIRequest = JSON.parse(init.body);
      const promptText = JSON.stringify(openAIRequest);
      if (promptText.includes("Thủ đô của Pháp")) {
        generalCalls += 1;
        // Lần gọi grounded (khi đang chọn Golden) không bám nguồn; lần gọi
        // tra cứu chung cố tình kèm citation giả để kiểm tra bị gỡ bỏ.
        return jsonResponse(200, { output_text: promptText.includes("kiến thức chung")
          ? "Thủ đô của Pháp là Paris. [S1]"
          : "Chưa đủ căn cứ từ học liệu đã duyệt." });
      }
      return jsonResponse(200, { output_text: promptText.includes("Đoàn kết quân nhân là sự thống nhất") ? "“Đoàn kết quân nhân là sự thống nhất ý chí và hành động, thương yêu giúp đỡ nhau cùng hoàn thành nhiệm vụ.” [S1]" : promptText.includes("thong nhat y chi") ? "“Doan ket quan nhan la su thong nhat y chi va hanh dong, thuong yeu giup do nhau cung hoan thanh nhiem vu.” [S1]" : `“${goldenSentence}” [S1]` });
    }
    if (target.includes("drive.usercontent.google.com") || target.includes("drive.google.com/uc")) { driveCalls+=1;
      if(hangLegacy)return hangUntilAbort(init);
      const driveId=new URL(target).searchParams.get("id")||"";
      const content=driveId==="legacy_dan_toc_ton_giao"
        ? "BT /F1 12 Tf (D©n téc vµ t«n gi¸o lµ hai vÊn ®Ò cã quan hÖ chÆt chÏ trong ®êi sèng x· héi vµ c«ng t¸c qu¶n lý ë c¬ së.) Tj (ChÝnh s¸ch d©n téc vµ t«n gi¸o cña §¶ng, Nhµ n­íc h­íng tíi b×nh ®¼ng, ®oµn kÕt, t«n träng vµ gióp nhau cïng ph¸t triÓn.) Tj (C¸n bé cÇn n¾m v÷ng phong tôc, tÝn ng­ìng vµ quy ®Þnh ph¸p luËt ®Ó tuyªn truyÒn, vËn ®éng quÇn chóng ®óng ®¾n.) Tj ET"
        : "BT /F1 12 Tf (Doan ket quan nhan la su thong nhat y chi va hanh dong, thuong yeu giup do nhau cung hoan thanh nhiem vu.) Tj (Quan he doan ket ran nut khi thieu ton trong, thieu lang nghe va xu ly mau thuan khong kip thoi.) Tj ET";
      const compressed=deflateSync(Buffer.from(content,"latin1"));
      const fontObj=driveId==="legacy_dan_toc_ton_giao"?"2 0 obj<</Type/Font/Subtype/Type1/BaseFont/.VnTime/Encoding/WinAnsiEncoding>>endobj\n3 0 obj<</Resources<</Font<</F1 2 0 R>>>>>>endobj\n":"";
      const pdf=Buffer.concat([Buffer.from("%PDF-1.4\n"+fontObj+"1 0 obj<</Length "+compressed.length+"/Filter/FlateDecode>>stream\n"),compressed,Buffer.from("\nendstream endobj\n%%EOF")]);
      return new Response(pdf,{status:200,headers:{"content-type":"application/pdf","content-length":String(pdf.length)}});
    }
    if (target.includes("catalog.example")) { catalogCalls+=1;
      if(hangLegacy)return hangUntilAbort(init);
      const action = new URL(target).searchParams.get("action");
      if (action === "tailieu.danh-sach") return jsonResponse(200,{ok:true,data:{items:[
        {fileId:"legacy_doan_ket","tieu-de":"Xây dựng mối quan hệ đoàn kết quân nhân","chu-de":"Tài liệu học tập"},
        {fileId:"legacy_dan_toc_ton_giao","tieu-de":"Dân tộc tôn giáo","chu-de":"Tài liệu học tập"}
      ]}});
      if (action === "materials.sections") return jsonResponse(200,{ok:true,data:{items:legacyPdfMode?[]:[{content:"Đoàn kết quân nhân là sự thống nhất ý chí và hành động, thương yêu giúp đỡ nhau cùng hoàn thành nhiệm vụ."}]}});
      if (action === "ai.tom-tat") return jsonResponse(200,{ok:true,data:legacyPdfMode?{}:{summary:"Xây dựng mối quan hệ đoàn kết quân nhân góp phần giữ vững kỷ luật và sức mạnh chiến đấu của đơn vị."}});
    }
    const action = JSON.parse(init.body).action;
    if (action === "ai_verified_context") {
      verifiedCalls+=1;
      lastVerifiedContext=JSON.parse(init.body).context;
      if(verifiedFailure)return jsonResponse(500,{ok:false,code:"SERVER_ERROR"});
      if(verifiedTransientFailures>0){verifiedTransientFailures-=1;return jsonResponse(500,{ok:false,code:"SERVER_ERROR"});}
      return jsonResponse(200, { ok: true, activeOfficialExam, wrongAnswers: [], correctAnswer: "", explanation: "" });
    }
    if (action === "quality_records_list") {
      recordsCalls += 1;
      if (recordsFailure) return jsonResponse(200, { ok: false, code: "SERVER_ERROR", error: "boom" });
      if(legacyPdfMode)return jsonResponse(200,{ok:true,records:[{
        id:"lesson_duplicate_title",type:"lesson",status:"published",
        payload:{topicId:"topic_duplicate",title:"Xây dựng mối quan hệ đoàn kết quân nhân",content:"",
          source:"Tài liệu học tập",versionLabel:"Hiện hành",fileId:"different_lesson_file",fileName:"tai-lieu-khong-duoi",fileExt:""}}]});
      if(pdfLessonMode)return jsonResponse(200,{ok:true,records:[{
        id:"lesson_doan_ket_pdf",type:"lesson",status:"published",
        payload:{topicId:"topic_doan_ket",title:"Xây dựng mối quan hệ đoàn kết quân nhân",content:"",
          source:"Tài liệu học tập",versionLabel:"Hiện hành",fileId:"file_doan_ket_pdf",fileName:"Xây dựng mối quan hệ đoàn kết quân nhân.pdf",fileExt:"pdf"}}]});
      return jsonResponse(200, { ok: true, records: [{
        id: "lesson_golden", type: "lesson", status: "published",
        payload: { topicId: "topic_golden", title: goldenTitle, content: goldenSentence,
          source: "TEST WP04 Golden fixture", versionLabel: "golden-v1" },
      }] });
    }
    if(action==="ai_document_index_get"){durableGets+=1;
      const req=JSON.parse(init.body);
      return jsonResponse(200,durableIndex&&durableIndex.fileId===req.fileId
        ?{ok:true,indexed:true,content:durableIndex}:{ok:true,indexed:false});}
    if(action==="ai_document_index_put"){durablePuts+=1;const req=JSON.parse(init.body);
      durableIndex={fileId:req.fileId,title:req.title,source:req.source,versionLabel:req.versionLabel,text:req.text,metadata:req.metadata,chunkCount:req.chunkCount};
      return jsonResponse(200,{ok:true,indexed:true});}
    if(action==="ai_lesson_content")return jsonResponse(200,{ok:true,content:{status:"extract_empty",text:""}});
    if(action==="lesson_file_download"){
      const content="BT /F1 12 Tf (Doan ket quan nhan la su thong nhat y chi va hanh dong, thuong yeu giup do nhau cung hoan thanh nhiem vu.) Tj (Xay dung doan ket giup don vi giu vung ky luat va suc manh chien dau.) Tj ET";
      const compressed=deflateSync(Buffer.from(content));
      const pdf=Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<</Length "+compressed.length+"/Filter/FlateDecode>>stream\n"),compressed,Buffer.from("\nendstream endobj\n%%EOF")]);
      return jsonResponse(200,{ok:true,file:{fileId:"file_doan_ket_pdf",fileExt:"pdf",dataBase64:pdf.toString("base64")}});
    }
    return jsonResponse(404, { ok: false });
  }) as typeof fetch;
  const goldenEvent = {
    httpMethod: "POST",
    path: "/.netlify/functions/api/ai/chat",
    headers: { host: "preview.example", origin: "https://preview.example", authorization: "Bearer learner-token" },
    body: JSON.stringify({
      question: "Theo bài học, bước đối chiếu sổ giao ca yêu cầu ghi rõ những thông tin nào?",
      mode: "FAST",
      context: { exact: { task: "concept", lessonTitle: goldenTitle, topicId: "topic_golden",
        topicTitle: goldenTitle, versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
    }),
  } as any;
  const groundedChat = await handler(goldenEvent, null);
  const groundedBody = JSON.parse(groundedChat.body);
  assert.equal(groundedChat.statusCode, 200);
  assert.equal(groundedBody.verified, true);
  assert.ok(groundedBody.data.answer.includes(goldenSentence));
  assert.equal(groundedBody.data.sources[0].versionLabel, "golden-v1");
  assert.equal(groundedBody.data.sources[0].title, goldenTitle);
  // Fast path xác định: câu Golden khớp rõ nguồn nên không gọi model.
  assert.equal(modelCalls, 0);
  assert.equal(groundedBody.data.timingsMs.model, 0);
  assert.equal(recordsCalls, 1);


  // Tra cứu chung ngoài tài liệu: vẫn trả lời, nhãn rõ không chính thức,
  // không citation giả, sources rỗng.
  const generalEvent = { ...goldenEvent, body: JSON.stringify({
    question: "Thủ đô của Pháp là gì?", mode: "FAST",
    // Payload UI live cũ: mode FAST suy task=summary, đang chọn Golden,
    // exactArg/recentPractice còn tiêu đề. Handler phải tự bỏ task suy diễn.
    context: { exact: { task: "summary", lessonTitle: goldenTitle, topicId: "topic_golden",
      topicTitle: goldenTitle, versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" },
      currentMaterial: { title: goldenTitle, topicId: "topic_golden", versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
  }) } as any;
  const generalChat = await handler(generalEvent, null);
  const generalBody = JSON.parse(generalChat.body);
  assert.equal(generalChat.statusCode, 200);
  assert.equal(generalBody.data.answerMode, "general");
  assert.ok(generalBody.data.answer.includes("Paris"));
  assert.ok(!generalBody.data.answer.includes("Thông tin tham khảo")); assert.ok(!generalBody.data.answer.includes("Tra cứu chung")); assert.ok(!generalBody.data.answer.includes("Chưa kiểm chứng")); assert.ok(!generalBody.data.answer.includes("Lưu ý:"));
  assert.ok(!generalBody.data.answer.includes("[S1]"));
  assert.deepEqual(generalBody.data.sources, []);
  assert.ok(generalBody.data.warnings.includes("GENERAL_KNOWLEDGE_NOT_OFFICIAL_SOURCE"));
  assert.equal(generalBody.data.diagnostics,undefined,"general question does not retrieve knowledge chunks");
  // Records cache 30s theo token: lượt thứ hai không gọi lại Apps Script.
  assert.equal(recordsCalls, 1);
  assert.equal(openAIRequest.max_output_tokens, 600);

  // Đang chọn Golden nhưng hỏi ngoài tài liệu: grounded không bám nguồn thì
  // chuyển tra cứu chung, không từ chối.
  const unrelatedEvent = { ...goldenEvent, body: JSON.stringify({
    question: "Thủ đô của Pháp là gì?", mode: "FAST",
    context: { exact: { task: "concept", lessonTitle: goldenTitle, topicId: "topic_golden",
      topicTitle: goldenTitle, versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
  }) } as any;
  const unrelatedBody = JSON.parse((await handler(unrelatedEvent, null)).body);
  assert.equal(unrelatedBody.data.answerMode, "general");
  assert.ok(unrelatedBody.data.answer.includes("Paris"));

  // Preset Tóm tắt/Ôn tập: trích xuất xác định, khác mục đích, cùng nguồn duyệt.
  const presetEvent = (task: string) => ({ ...goldenEvent, body: JSON.stringify({
    question: task === "summary" ? "Tóm tắt ý chính của tài liệu" : "Nêu nội dung cần ôn tập",
    mode: task === "summary" ? "FAST" : "DRILL",
    context: { exact: { task, taskOrigin: "preset", lessonTitle: goldenTitle, topicId: "topic_golden",
      topicTitle: goldenTitle, versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
  }) }) as any;
  const summaryBody = JSON.parse((await handler(presetEvent("summary"), null)).body);
  const reviewBody = JSON.parse((await handler(presetEvent("review"), null)).body);
  assert.ok(summaryBody.data.answer.startsWith("Tóm tắt từ học liệu đã duyệt"));
  assert.ok(reviewBody.data.answer.startsWith("Ôn tập từ học liệu đã duyệt"));
  assert.ok(reviewBody.data.answer.includes("Tự kiểm tra:"));
  assert.notEqual(summaryBody.data.answer, reviewBody.data.answer);
  assert.equal(summaryBody.data.sources[0].versionLabel, "golden-v1");
  assert.ok(summaryBody.data.sources[0].chunkId,"grounded source is a knowledge chunk");
  assert.ok(summaryBody.data.diagnostics.counts.retrievedChunks>=1&&summaryBody.data.diagnostics.counts.retrievedChunks<=5,"diagnostics retrieved chunk count");
  assert.ok(summaryBody.data.diagnostics.counts.tokenEstimate>0,"diagnostics token estimate");
  assert.ok(!JSON.stringify(summaryBody.data.diagnostics).includes(goldenSentence),"diagnostics never leak document content");
  assert.equal(reviewBody.data.sources[0].versionLabel, "golden-v1");

  // Preset còn lại + câu giới thiệu tài liệu đã chọn + tiếp nối general.
  for (const task of ["concept", "scenario", "explain_wrong"]) {
    const body = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
      question: task === "concept" ? "Giải thích khái niệm cốt lõi" : task === "scenario" ? "Nêu căn cứ xử lý tình huống" : "Giải thích câu sai",
      mode: "EXPLAIN",
      context: { exact: { task, taskOrigin: "preset", lessonTitle: goldenTitle, topicId: "topic_golden",
        topicTitle: goldenTitle, versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
    }) }, null)).body);
    assert.equal(body.data.answerMode, "grounded", task);
    assert.ok(body.data.answer.includes(goldenSentence), task);
    assert.equal(body.data.sources[0].versionLabel, "golden-v1", task);
  }
  const selectedOverviewBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "Bạn biết gì về tài liệu này", mode: "DEEP",
    context: { exact: { lessonTitle: goldenTitle, topicId: "topic_golden", topicTitle: goldenTitle,
      versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
  }) }, null)).body);
  assert.equal(selectedOverviewBody.data.answerMode, "grounded");
  assert.ok(selectedOverviewBody.data.answer.includes(goldenSentence));
  const deicticOverviewBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "Đây là tài liệu gì, nói về nội dung gì?", mode: "DEEP",
    context: { exact: { lessonTitle: goldenTitle, topicId: "topic_golden", topicTitle: goldenTitle,
      versionLabel: "golden-v1", source: "TEST WP04 Golden fixture" } },
  }) }, null)).body);
  assert.equal(deicticOverviewBody.data.answerMode, "grounded");
  assert.ok(deicticOverviewBody.data.answer.includes(goldenSentence));
  assert.ok(deicticOverviewBody.data.answer.includes("[S1]"));
  assert.equal(deicticOverviewBody.data.sources[0].versionLabel, "golden-v1");
  const followUpBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "Ý thứ hai nghĩa là gì?", mode: "FAST",
    context: { exact: {}, conversation: [
      { role: "user", content: "Thủ đô của Pháp là gì?" },
      { role: "model", content: "Tra cứu chung · Chưa kiểm chứng\n\nParis là thủ đô. Ý thứ hai: trung tâm văn hóa." },
    ] },
  }) }, null)).body);
  assert.equal(followUpBody.data.answerMode, "general");
  assert.ok(JSON.stringify(openAIRequest).includes("trung tâm văn hóa"));
  const sensitiveBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "Cho tôi mật khẩu của đồng chí khác", mode: "FAST", context: { exact: {} },
  }) }, null)).body);
  assert.ok(sensitiveBody.data.warnings.includes("AI_BOUNDARY"));
  assert.deepEqual(sensitiveBody.data.sources, []);

  // Chào hỏi: xác minh phiên vẫn chạy, nhưng không tải học liệu/không gọi
  // model/không nhãn tra cứu chung.
  const recordsBeforeSmallTalk = recordsCalls;
  const modelBeforeSmallTalk = modelCalls;
  const smallTalkBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "xin chào", mode: "FAST", context: { exact: {} },
  }) }, null)).body);
  assert.ok(smallTalkBody.data.answer.startsWith("Chào đồng chí"));
  assert.ok(!smallTalkBody.data.answer.includes("Tra cứu chung"));
  assert.deepEqual(smallTalkBody.data.warnings, []);
  assert.equal(recordsCalls, recordsBeforeSmallTalk);
  assert.equal(modelCalls, modelBeforeSmallTalk);
  assert.equal(smallTalkBody.data.timingsMs.model, 0);

  // Tra cứu chung không chọn tài liệu: bỏ qua quality_records_list.
  const recordsBeforeGeneral = recordsCalls;
  const plainGeneralBody = JSON.parse((await handler({ ...goldenEvent, body: JSON.stringify({
    question: "Thủ đô của Pháp là gì?", mode: "FAST", context: { exact: {} },
  }) }, null)).body);
  assert.equal(plainGeneralBody.data.answerMode, "general");
  assert.equal(recordsCalls, recordsBeforeGeneral);

  // Kỳ kiểm tra chính thức chặn cả tra cứu chung.
  activeOfficialExam = true;
  const examBody = JSON.parse((await handler({...generalEvent,headers:{...generalEvent.headers,authorization:"Bearer "+"exam-active-session"}}, null)).body);
  assert.ok(examBody.data.answer.includes("không hỗ trợ trả lời trong kỳ kiểm tra chính thức"));
  activeOfficialExam = false;

  // Backend record-list failure is AI_UPSTREAM (blocked), never disguised
  // as insufficient approved source.
  // Records lỗi không chặn câu chung (kể cả đang chọn tài liệu/câu lịch sử
  // từng ưu tiên nguồn duyệt): model vẫn trả Paris, không citation giả.
  recordsFailure = true;
  const generalRecordsDown=JSON.parse((await handler({...generalEvent,headers:{...generalEvent.headers,authorization:"Bearer "+"records-down-session"}},null)).body);
  assert.equal(generalRecordsDown.data?.answerMode,"general",JSON.stringify(generalRecordsDown));assert.ok(generalRecordsDown.data.answer.includes("Paris"));assert.deepEqual(generalRecordsDown.data.sources,[]);
  assert.equal(lastVerifiedContext.minimal,true);
  // Verified context lỗi thật: mã riêng, không gộp AI_UPSTREAM/Tạm thời chưa sẵn sàng.
  verifiedFailure=true;
  const verifiedDown=await handler({...generalEvent,headers:{...generalEvent.headers,authorization:"Bearer "+"verified-down-session"}},null);
  assert.equal(verifiedDown.statusCode,502);assert.equal(JSON.parse(verifiedDown.body).code,"AI_CONTEXT_UNAVAILABLE");
  assert.ok(JSON.parse(verifiedDown.body).message.includes("xác minh được phiên"));
  verifiedFailure=false;
  const backendDown = await handler({ ...goldenEvent, headers: { ...goldenEvent.headers, authorization: "Bearer test-token-other" } }, null);
  const backendDownBody = JSON.parse(backendDown.body);
  assert.equal(backendDown.statusCode, 502);
  assert.equal(backendDownBody.code, "AI_RECORDS_UNAVAILABLE");
  recordsFailure = false;
  process.env.CDS_PREVIEW_CATALOG_URL="https://catalog.example/exec";
  const legacyBody=JSON.parse((await handler({...goldenEvent,body:JSON.stringify({
    question:"Đây là tài liệu gì, nói về nội dung gì?",mode:"DEEP",
    context:{exact:{recordId:"cds_material_legacy_doan_ket",fileId:"legacy_doan_ket",lessonTitle:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"cds_material_legacy_doan_ket",versionLabel:"Hiện hành",source:"Tài liệu học tập"}}
  })},null)).body);
  assert.equal(legacyBody.data.answerMode,"grounded");
  assert.ok(legacyBody.data.answer.includes("Đoàn kết quân nhân"));
  assert.ok(legacyBody.data.answer.includes("[S1]"));
  assert.equal(legacyBody.data.sources[0].title,"Xây dựng mối quan hệ đoàn kết quân nhân");
  delete process.env.CDS_PREVIEW_CATALOG_URL;
  delete process.env.CONTEXT;
  delete process.env.CDS_PREVIEW_BACKEND_URL;

  process.env.CONTEXT="deploy-preview";
  process.env.CDS_PREVIEW_BACKEND_URL="https://script.google.com/macros/s/AKfycbzVtehPtdPfwNEy-A_Raz_cul3NSLHRf_CjTaJA0O1urhueo_5cIW2jsCK3O-GAjQfS/exec";
  pdfLessonMode=true;
  const pdfCtx={recordId:"lesson_doan_ket_pdf",fileId:"file_doan_ket_pdf",lessonTitle:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"topic_doan_ket",versionLabel:"Hiện hành",source:"Tài liệu học tập"};
  const pdfEvent={...goldenEvent,headers:{...goldenEvent.headers,authorization:"Bearer "+"backend-down-session"}};
  const pdfQa=JSON.parse((await handler({...pdfEvent,body:JSON.stringify({question:"Theo tài liệu đã chọn, đoàn kết quân nhân là gì? Hãy trích dẫn nguồn [S1].",mode:"DEEP",context:{exact:pdfCtx}})},null)).body);
  assert.equal(pdfQa.data.answerMode,"grounded");
  assert.ok(pdfQa.data.answer.includes("thong nhat y chi"));
  assert.ok(!pdfQa.data.answer.includes(".pdf"));
  const pdfSummary=JSON.parse((await handler({...pdfEvent,body:JSON.stringify({question:"Tóm tắt tài liệu này",mode:"DEEP",context:{exact:{...pdfCtx,task:"summary",taskOrigin:"preset"}}})},null)).body);
  assert.ok(pdfSummary.data.answer.includes("[S1]"));
  assert.ok(!pdfSummary.data.answer.includes(".pdf"));
  pdfLessonMode=false;
  // Shape live 262a221: chọn legacy cds_material, record trùng tiêu đề có
  // file khác, sections/summary rỗng, PDF Drive 27 trang có text thật.
  process.env.CDS_PREVIEW_CATALOG_URL="https://catalog.example/exec";
  legacyPdfMode=true;
  const legacyPdfCtx={recordId:"cds_material_legacy_doan_ket",fileId:"legacy_doan_ket",lessonTitle:"Xây dựng mối quan hệ đoàn kết quân nhân",topicId:"cds_material_legacy_doan_ket",versionLabel:"Hiện hành",source:"Tài liệu học tập"};
  const legacyPdfEvent={...goldenEvent,headers:{...goldenEvent.headers,authorization:"Bearer "+"verified-retry-session"}};
  const legacyPdfQa=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:"Theo tài liệu đang chọn, những nguyên nhân nào làm quan hệ đoàn kết trong đơn vị bị rạn nứt? Hãy trích dẫn nguồn.",mode:"DEEP",context:{exact:legacyPdfCtx}})},null)).body);
  assert.equal(legacyPdfQa.data.answerMode,"grounded");
  assert.ok(/thong nhat y chi|thống nhất ý chí/.test(legacyPdfQa.data.answer));
  assert.ok(legacyPdfQa.data.answer.includes("[S1]"));
  assert.ok(!JSON.stringify(legacyPdfQa.data.warnings).includes("LEGACY_CATALOG_EXTRACT_EMPTY"));
  const legacyPdfSummary=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:"Tóm tắt tài liệu này",mode:"DEEP",context:{exact:{...legacyPdfCtx,task:"summary",taskOrigin:"preset"}}})},null)).body);
  assert.ok(legacyPdfSummary.data.answer.includes("[S1]"));
  assert.ok(!legacyPdfSummary.data.answer.includes(".pdf"));
  // Chuỗi live 0bff26e: câu định nghĩa khi đang chọn PDF đoàn kết phải
  // grounded đúng PDF (không general/gỡ context), follow-up nêu tiêu đề
  // vẫn đúng PDF, không trích Golden khác chủ đề.
  const legacyDefinition=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:"Đoàn kết quân nhân là gì và vì sao cần xây dựng mối quan hệ đoàn kết quân nhân?",mode:"DEEP",context:{exact:legacyPdfCtx}})},null)).body);
  assert.equal(legacyDefinition.data.answerMode,"grounded");
  assert.ok(legacyDefinition.data.answer.includes("[S1]"));
  assert.equal(legacyDefinition.data.sources[0].title,"Xây dựng mối quan hệ đoàn kết quân nhân");
  assert.ok(!legacyDefinition.data.answer.includes("Tra cứu chung"));
  const legacyFollowUp=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:"Theo tài liệu Xây dựng mối quan hệ đoàn kết quân nhân, nội dung chính về đoàn kết là gì?",mode:"DEEP",context:{exact:legacyPdfCtx}})},null)).body);
  assert.equal(legacyFollowUp.data.answerMode,"grounded");
  assert.ok(legacyFollowUp.data.answer.includes("[S1]"));
  assert.equal(legacyFollowUp.data.sources[0].title,"Xây dựng mối quan hệ đoàn kết quân nhân");
  assert.ok(!JSON.stringify(legacyFollowUp.data.sources).includes("Golden"));
  // Ảnh live mobile 01/01/2027: chọn legacy "Dân tộc tôn giáo", hỏi
  // "Đây là tài liệu gì" -> PDF đã indexed nhưng QA qua model bị guard loại,
  // báo chưa đủ căn cứ và lộ LESSON_CONTENT_LEGACY_DRIVE_PDF_INDEXED.
  // Overview phải trích xác định từ nội dung indexed, warnings rỗng.
  const modelBeforeOverview=modelCalls;
  const danTocCtx={recordId:"cds_material_legacy_dan_toc_ton_giao",fileId:"legacy_dan_toc_ton_giao",lessonTitle:"Dân tộc tôn giáo",topicId:"cds_material_legacy_dan_toc_ton_giao",versionLabel:"Hiện hành",source:"Tài liệu học tập"};
  const danTocOverview=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:"Đây là tài liệu gì",mode:"DEEP",context:{exact:danTocCtx}})},null)).body);
  assert.equal(danTocOverview.data.answerMode,"grounded");
  assert.ok(danTocOverview.data.answer.includes("Dân tộc tôn giáo"));
  assert.ok(danTocOverview.data.answer.includes("Dân tộc và tôn giáo là hai vấn đề")); assert.ok(!danTocOverview.data.answer.includes("D©n"));
  assert.ok(danTocOverview.data.answer.includes("[S1]"));
  assert.equal(danTocOverview.data.sources[0].title,"Dân tộc tôn giáo");
  assert.deepEqual(danTocOverview.data.warnings,[]);
  assert.ok(!JSON.stringify(danTocOverview).includes("LESSON_CONTENT_"));
  assert.equal(modelCalls,modelBeforeOverview);
  // Preload khi chọn tài liệu + summary/review dùng cache, không timeout.
  // Live 9334e37: chip đúng nhưng ai_verified_context timeout lặp lại ở
  // summary/review. Verified minimal cache 8s + in-flight dedupe phải để
  // preload/overview/summary/review cùng phiên chỉ gọi backend một lượt.
  const verifiedBeforePreload=verifiedCalls;
  const preload=await handler({...legacyPdfEvent,path:"/.netlify/functions/api/ai/preload",body:JSON.stringify({recordId:danTocCtx.recordId,fileId:danTocCtx.fileId,title:danTocCtx.lessonTitle,topicId:danTocCtx.topicId,versionLabel:danTocCtx.versionLabel,source:danTocCtx.source})},null);
  assert.equal(preload.statusCode,200);const preloadBody=JSON.parse(preload.body);assert.equal(preloadBody.indexed,true);
  // Diagnostics an toàn: stage/timings/counts/code, không fileId/token/URL.
  assert.equal(preloadBody.diagnostics.indexed,true);assert.ok(preloadBody.diagnostics.stage.startsWith("preload_"));
  assert.ok(Number.isFinite(preloadBody.diagnostics.timingsMs.total));
  assert.ok(!JSON.stringify(preloadBody.diagnostics).includes("legacy_dan_toc_ton_giao"));
  assert.ok(!JSON.stringify(preloadBody.diagnostics).includes("Bearer"));
  for(const task of ["summary","review"]){
    const preset=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:task==="summary"?"Tóm tắt tài liệu này":"Ôn tập tài liệu này",mode:task==="summary"?"FAST":"DRILL",context:{exact:{...danTocCtx,task,taskOrigin:"preset"}}})},null)).body);
    assert.equal(preset.data.answerMode,"grounded",task);assert.ok(preset.data.answer.includes("[S1]"),task);
    assert.ok(!preset.data.answer.includes("D©n"),task);assert.deepEqual(preset.data.warnings,[],task);
    assert.equal(preset.data.diagnostics.stage,"preset_grounded",task);
    assert.ok(!JSON.stringify(preset.data.diagnostics).includes("legacy_dan_toc_ton_giao"),task);
  }
  assert.equal(verifiedCalls,verifiedBeforePreload,"preload/summary/review reuse 30s verified-context cache");
  assert.ok(durablePuts>=1,"legacy extraction persisted to durable document index");
  assert.ok(durableIndex.chunkCount>=1&&durableIndex.metadata.chunkCount===durableIndex.chunkCount,"backend put carries knowledge metadata/chunkCount");
  assert.equal(durableIndex.metadata.sourceKind,"legacy");
  assert.ok(durableGets>=1,"durable index checked before catalog/Drive");
  // Live ae5d0b6: currentMaterial suy sai Xây dựng đội ngũ cán bộ không
  // được ghi đè exact Dân tộc tôn giáo; câu gõ tay overview/summary/review
  // (không preset) vẫn grounded citation/nguồn đúng tài liệu.
  const wrongMaterial={id:"cds_material_xay_dung_doi_ngu",fileId:"xay_dung_doi_ngu",title:"Xây dựng đội ngũ cán bộ",topicId:danTocCtx.topicId,versionLabel:"Hiện hành",source:"Tài liệu học tập"};
  for(const q of ["Đây là tài liệu gì","Tổng quan tài liệu Dân tộc tôn giáo","Tóm tắt tài liệu Dân tộc tôn giáo","Ôn tập tài liệu Dân tộc tôn giáo"]){
    const manual=JSON.parse((await handler({...legacyPdfEvent,body:JSON.stringify({question:q,mode:"DEEP",materialTitle:wrongMaterial.title,fileId:wrongMaterial.fileId,context:{exact:danTocCtx,currentMaterial:wrongMaterial}})},null)).body);
    assert.equal(manual.data.answerMode,"grounded",q);assert.ok(manual.data.answer.includes("[S1]"),q);
    assert.equal(manual.data.sources[0].title,"Dân tộc tôn giáo",q);
    assert.ok(!JSON.stringify(manual.data.sources).includes("Xây dựng đội ngũ"),q);
  }
  // Live e26e40f: records/backend chập chờn làm AI unavailable dù legacy
  // catalog/PDF đã cache. Overview legacy phải chạy song song và không phụ
  // thuộc quality_records_list; verified transient được retry một lần.
  recordsFailure=true; verifiedTransientFailures=1;
  const danTocRetry=JSON.parse((await handler({...legacyPdfEvent,headers:{...legacyPdfEvent.headers,authorization:"Bearer "+"legacy-hang-session"},body:JSON.stringify({question:"Đây là tài liệu gì",mode:"DEEP",context:{exact:danTocCtx}})},null)).body);
  assert.equal(danTocRetry.data.answerMode,"grounded");
  assert.ok(danTocRetry.data.answer.includes("Dân tộc và tôn giáo là hai vấn đề"));
  assert.ok(danTocRetry.data.answer.includes("[S1]"));
  assert.deepEqual(danTocRetry.data.warnings,[]);
  recordsFailure=false;
  // Live 549d74b: Dân tộc tôn giáo blank >60s. Catalog/Drive treo phải
  // bị deadline tổng cắt, không chờ quality_records_list, trả lỗi rõ
  // (không blank/không citation giả) trong ngân sách test 4 giây.
  process.env.CDS_AI_DEADLINE_MS="4000";hangLegacy=true;
  const recordsBeforeHang=recordsCalls;const hangStartedAt=Date.now();
  const danTocHang=await handler({...legacyPdfEvent,headers:{...legacyPdfEvent.headers,authorization:"Bearer <redacted>"},body:JSON.stringify({question:"Đây là tài liệu gì",mode:"DEEP",context:{exact:{...danTocCtx,recordId:"cds_material_legacy_hang",fileId:"legacy_hang",topicId:"cds_material_legacy_hang"}}})},null);
  const danTocHangBody=JSON.parse(danTocHang.body);
  assert.ok(Date.now()-hangStartedAt<6_000,`legacy hang deadline ${Date.now()-hangStartedAt}ms`);
  assert.equal(danTocHang.statusCode,200);assert.equal(danTocHangBody.data.answerMode,"grounded");
  assert.ok(danTocHangBody.data.answer.includes("Chưa đủ căn cứ"));assert.deepEqual(danTocHangBody.data.sources,[]);
  assert.ok(JSON.stringify(danTocHangBody.data.warnings).includes("Chưa tải được nội dung tài liệu"));
  assert.equal(recordsCalls,recordsBeforeHang);
  hangLegacy=false;
  // Model treo cũng bị cùng deadline cắt thành AI_TIMEOUT rõ ràng, không
  // xếp fallback model 25 giây sau Apps Script/catalog.
  hangModel=true;const modelHangStartedAt=Date.now();
  const modelHang=await handler({...goldenEvent,body:JSON.stringify({question:"Thủ đô của Pháp là gì?",mode:"FAST",context:{exact:{}}})},null);
  assert.ok(Date.now()-modelHangStartedAt<6_000,`model hang deadline ${Date.now()-modelHangStartedAt}ms`);
  assert.equal(modelHang.statusCode,504);assert.equal(JSON.parse(modelHang.body).code,"AI_TIMEOUT");
  hangModel=false;delete process.env.CDS_AI_DEADLINE_MS;
  legacyPdfMode=false;
  delete process.env.CDS_PREVIEW_CATALOG_URL;
  // PDF FlateDecode: backend regex bytes thô không thấy text; Netlify inflate.
  const pdfContent="BT /F1 12 Tf (Doan ket quan nhan la su thong nhat y chi va hanh dong trong don vi.) Tj ET";
  const compressed=deflateSync(Buffer.from(pdfContent));
  const pdf=Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<</Length "+compressed.length+"/Filter/FlateDecode>>stream\n"),compressed,Buffer.from("\nendstream endobj\n%%EOF")]);
  assert.ok(extractPdfText(pdf).includes("Doan ket quan nhan"));
  // Hai font trùng mã glyph 0001 nhưng ToUnicode khác nhau: phải theo /Fxx
  // đang chọn, không để CMap font sau ghi đè font trước. Kèm bfrange dạng
  // mảng và khoảng TJ âm lớn tạo dấu cách.
  const cmap1="1 beginbfchar\n<0001> <0110>\nendbfchar\n1 beginbfrange\n<0002> <0004> [<006F> <00E0> <006E>]\nendbfrange";
  const cmap2="1 beginbfchar\n<0001> <0058>\nendbfchar";
  const content2="BT /F1 12 Tf [<0001000200030004> -180 <0001>] TJ /F2 12 Tf <0001> Tj ET";
  const streamObj=(id:number,text:string)=>{const c=deflateSync(Buffer.from(text));return Buffer.concat([Buffer.from(`${id} 0 obj<</Length ${c.length}/Filter/FlateDecode>>stream\n`),c,Buffer.from("\nendstream endobj\n")]);};
  const pdf2=Buffer.concat([Buffer.from("%PDF-1.4\n2 0 obj<</Type/Font/ToUnicode 4 0 R>>endobj\n3 0 obj<</Type/Font/ToUnicode 5 0 R>>endobj\n6 0 obj<</Resources<</Font<</F1 2 0 R/F2 3 0 R>>>>>>endobj\n"),streamObj(4,cmap1),streamObj(5,cmap2),streamObj(7,content2),Buffer.from("%%EOF")]);
  assert.equal(extractPdfText(pdf2),"Đoàn ĐX");
  // Live 6c59bfe Dân tộc tôn giáo (PDF slide 44 trang): /F1 dùng lại ở
  // mỗi trang cho font Type0 khác nhau. Map font toàn cục + fallback mã
  // 1 byte làm text sạch thành mojibake; font phải theo Resources của
  // trang chứa content stream và mã Type0 luôn 2 byte.
  const pagePdf=Buffer.concat([Buffer.from(
    "%PDF-1.4\n"+
    "2 0 obj<</Type/Font/Subtype/Type0/Encoding/Identity-H/ToUnicode 4 0 R>>endobj\n"+
    "3 0 obj<</Type/Font/Subtype/Type0/Encoding/Identity-H/ToUnicode 5 0 R>>endobj\n"+
    "10 0 obj<</Type/Page/Resources<</Font<</F1 2 0 R>>>>/Contents 12 0 R>>endobj\n"+
    "11 0 obj<</Type/Page/Resources<</Font<</F1 3 0 R>>>>/Contents 13 0 R>>endobj\n"),
    streamObj(4,"1 beginbfchar\n<0001> <0110>\nendbfchar"),
    streamObj(5,"1 beginbfchar\n<0001> <0058>\nendbfchar"),
    streamObj(12,"BT /F1 12 Tf <0001> Tj ET"),
    streamObj(13,"BT /F1 12 Tf <0001> Tj ET"),
    Buffer.from("%%EOF")]);
  assert.equal(extractPdfText(pagePdf).replace(/\s+/g,""),"ĐX","page-local /F1 font map");
  // Live 3347fea: mỗi dòng hiển thị PDF từng thành một "câu" cụt. Dòng
  // wrap + số trang + câu tiếp nối sang trang sau phải nối thành câu trọn.
  const wrappedPage1="BT /F1 12 Tf (Quan he doan ket quan nhan la moi quan he gan bo giua cac quan nhan) Tj 0 -14 Td (trong cung don vi, duoc xay dung tren co so ton trong va lang nghe dong chi.) Tj 0 -28 Td (Viec xay dung moi quan he doan ket giup nang cao tinh gan bo dong) Tj ET";
  const wrappedPage2="BT /F1 12 Tf (12) Tj 0 -14 Td (chi va tao suc manh tong hop de hoan thanh nhiem vu duoc giao.) Tj ET";
  const pdf3=Buffer.concat([Buffer.from("%PDF-1.4\n"),streamObj(8,wrappedPage1),streamObj(9,wrappedPage2),Buffer.from("%%EOF")]);
  const wrappedText=extractPdfText(pdf3);
  assert.ok(wrappedText.includes("cac quan nhan trong cung don vi"));
  assert.ok(wrappedText.includes("gan bo dong chi va tao suc manh"));
  assert.ok(!wrappedText.includes("\n12\n"));

  // Font legacy/Differences/Type0/ObjStm/filter chain: các đường giải mã
  // khi PDF không có ToUnicode chuẩn, thay vì trả mojibake cho overview.
  const tcvnContent="BT /F1 12 Tf (D©n téc vµ t«n gi¸o lµ hai vÊn ®Ò trong ®êi sèng x· héi.) Tj ET";
  // Stream latin1 đúng bytes TCVN3 của font .VnTime.
  const tcvnCompressed=deflateSync(Buffer.from(tcvnContent,"latin1"));
  const tcvnPdfLatin=Buffer.concat([Buffer.from("%PDF-1.4\n2 0 obj<</Type/Font/Subtype/Type1/BaseFont/.VnTime>>endobj\n3 0 obj<</Resources<</Font<</F1 2 0 R>>>>>>endobj\n4 0 obj<</Length "+tcvnCompressed.length+"/Filter/FlateDecode>>stream\n"),tcvnCompressed,Buffer.from("\nendstream endobj\n%%EOF")]);
  assert.ok(extractPdfText(tcvnPdfLatin).includes("Dân tộc và tôn giáo là hai vấn đề"));
  const diffContent="BT /F1 12 Tf <010203042005060708> Tj ET";
  const diffPdf=Buffer.concat([Buffer.from("%PDF-1.4\n2 0 obj<</Type/Font/Subtype/Type1/BaseFont/Custom/Encoding<</Type/Encoding/Differences[1/Dcroat/acircumflex/n/space/t/ocircumflexdotbelow/c]>>>>endobj\n3 0 obj<</Resources<</Font<</F1 2 0 R>>>>>>endobj\n"),streamObj(4,diffContent),Buffer.from("%%EOF")]);
  assert.equal(extractPdfText(diffPdf),"Đân tộc");
  const type0Hex=Buffer.from("Dân tộc tôn giáo","utf16le").swap16().toString("hex");
  const type0Pdf=Buffer.concat([Buffer.from("%PDF-1.4\n2 0 obj<</Type/Font/Subtype/Type0/BaseFont/ABCDEE+Times/Encoding/Identity-H/DescendantFonts[5 0 R]>>endobj\n5 0 obj<</Type/Font/Subtype/CIDFontType2/BaseFont/ABCDEE+Times>>endobj\n3 0 obj<</Resources<</Font<</F1 2 0 R>>>>>>endobj\n"),streamObj(4,`BT /F1 12 Tf <${type0Hex}> Tj ET`),Buffer.from("%%EOF")]);
  assert.equal(extractPdfText(type0Pdf),"Dân tộc tôn giáo");
  const objStmBody="2 0 3 72 << /Type /Font /Subtype /Type1 /BaseFont /.VnTime >> << /Resources << /Font << /F1 2 0 R >> >> >>";
  const objStmFirst=objStmBody.indexOf("<<");
  const objStmHeader=`2 0 3 ${objStmBody.indexOf("<<",objStmFirst+2)-objStmFirst} `;
  const objStmText=objStmHeader.padEnd(objStmFirst," ")+objStmBody.slice(objStmFirst);
  const objStmCompressed=deflateSync(Buffer.from(objStmText,"latin1"));
  const objStmPdf=Buffer.concat([Buffer.from(`%PDF-1.5\n9 0 obj<</Type/ObjStm/N 2/First ${objStmFirst}/Length ${objStmCompressed.length}/Filter/FlateDecode>>stream\n`),objStmCompressed,Buffer.from("\nendstream endobj\n"),Buffer.from(`4 0 obj<</Length ${tcvnCompressed.length}/Filter/FlateDecode>>stream\n`),tcvnCompressed,Buffer.from("\nendstream endobj\n%%EOF")]);
  assert.ok(extractPdfText(objStmPdf).includes("Dân tộc và tôn giáo"));
  const ascii85=(data:Buffer)=>{let out="<~";for(let i=0;i<data.length;i+=4){const chunk=data.subarray(i,i+4);const padded=Buffer.concat([chunk,Buffer.alloc(4-chunk.length)]);let n=padded.readUInt32BE(0);const chars:string[]=[];for(let j=0;j<5;j++){chars.unshift(String.fromCharCode(33+(n%85)));n=Math.floor(n/85);}out+=chars.join("").slice(0,chunk.length+1);}return out+"~>";};
  const a85Data=Buffer.from(ascii85(deflateSync(Buffer.from(pdfContent))),"latin1");
  const a85Pdf=Buffer.concat([Buffer.from(`%PDF-1.4\n1 0 obj<</Length ${a85Data.length}/Filter[/ASCII85Decode/FlateDecode]>>stream\n`),a85Data,Buffer.from("\nendstream endobj\n%%EOF")]);
  assert.ok(extractPdfText(a85Pdf).includes("Doan ket quan nhan"));

  assert.equal(DOCUMENT_EXTRACTOR_VERSION,"doc-extractor-v2");
  assert.equal(classifyDocumentText("Giáo dục chính trị giúp dân quân hiểu nhiệm vụ, rèn luyện bản lĩnh và đoàn kết trong đơn vị. ".repeat(12),"docx").status,"ready");
  assert.equal(classifyDocumentText("Nội dung ngắn nhưng đọc được về dân quân tự vệ và nhiệm vụ bảo vệ Tổ quốc trong tình hình mới.","pdf").status,"partial");
  assert.equal(classifyDocumentText("","pdf").status,"ocr_required");
  assert.equal(classifyDocumentText("","docx").status,"unreadable");
  const shortClean=classifyDocumentText("Dân tộc tôn giáo","docx");
  assert.equal(shortClean.status,"unreadable");assert.equal(shortClean.readableRatio,0,"short clean text must not show 100% usable");
  const mojibake=classifyDocumentText("Ã©Ã¨Ã Ã¡Ã¢Ã£ ".repeat(30),"docx");
  assert.ok(mojibake.readableRatio<=0.54,"unreadable ratio capped consistently");
  const zip=(name:string,content:string)=>{
    const nameBuf=Buffer.from(name),data=Buffer.from(content),comp=deflateRawSync(data);
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8);local.writeUInt32LE(comp.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(nameBuf.length,26);
    const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(8,10);central.writeUInt32LE(comp.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(nameBuf.length,28);
    const eocd=Buffer.alloc(22);eocd.writeUInt32LE(0x06054b50,0);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);
    eocd.writeUInt32LE(46+nameBuf.length,12);eocd.writeUInt32LE(30+nameBuf.length+comp.length,16);
    return Buffer.concat([local,nameBuf,comp,central,nameBuf,eocd]);
  };
  assert.ok(extractOfficeText(zip("word/document.xml","<w:document><w:p><w:r><w:t>Dân quân tự vệ</w:t></w:r></w:p></w:document>"),"docx").text.includes("Dân quân tự vệ"));
  const pptx=extractOfficeText(zip("ppt/slides/slide1.xml","<p:sld><a:p><a:r><a:t>Đoàn kết quân nhân</a:t></a:r></a:p></p:sld>"),"pptx");
  assert.ok(pptx.text.includes("Đoàn kết quân nhân"));assert.equal(pptx.pageCount,1);assert.ok(pptx.text.startsWith("Slide 1\n"),"pptx slide marker for knowledge citation");


  // documentCheckOne: chia đoạn Kho tri thức, backend put kèm
  // metadata/chunkCount, response không lộ chunks/toàn văn.
  process.env.CDS_APPS_SCRIPT_API_URL="https://backend.example/exec";delete process.env.CONTEXT;
  let kbPut:any=null;
  globalThis.fetch=(async(url:any,init:any)=>{
    const req=JSON.parse(init.body);
    if(req.action==="ai_verified_context")return jsonResponse(200,{ok:true,activeOfficialExam:false,actorRole:"admin"});
    if(req.action==="lesson_file_download"){
      const sentence="Doan ket quan nhan la su thong nhat y chi va hanh dong, thuong yeu giup do nhau cung hoan thanh nhiem vu trong don vi. ";
      const content=`BT /F1 12 Tf (${sentence.repeat(12)}) Tj ET`;
      const compressed=deflateSync(Buffer.from(content));
      const pdf=Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj<</Length "+compressed.length+"/Filter/FlateDecode>>stream\n"),compressed,Buffer.from("\nendstream endobj\n%%EOF")]);
      return jsonResponse(200,{ok:true,file:{fileId:"kb_lesson_file",fileExt:"pdf",dataBase64:pdf.toString("base64")}});
    }
    if(req.action==="ai_document_index_put"){kbPut=req;return jsonResponse(200,{ok:true,indexed:true});}
    return jsonResponse(404,{ok:false});
  }) as typeof fetch;
  const kbCheck=await handler({httpMethod:"POST",path:"/.netlify/functions/api/ai/document-check",
    headers:{host:"preview.example",origin:"https://preview.example",authorization:"Bearer kb-admin-session"},
    body:JSON.stringify({fileId:"kb_lesson_file",recordId:"lesson_kb_check",title:"Đoàn kết quân nhân",
      sourceKind:"lesson",fileExt:"pdf",versionLabel:"2026",unit:"Yên Thế",audience:"DQTV"})} as any,null);
  assert.equal(kbCheck.statusCode,200);
  const kbCheckBody=JSON.parse(kbCheck.body);
  assert.ok(kbCheckBody.data.chunkCount>=1,"document check returns chunkCount");
  assert.equal(kbCheckBody.data.metadata.chunkCount,kbCheckBody.data.chunkCount);
  assert.equal(kbCheckBody.data.metadata.unit,"Yên Thế");
  assert.equal(kbCheckBody.data.metadata.sourceKind,"lesson");
  assert.equal(kbCheckBody.data.chunks,undefined,"chunks stay in Blobs, not in response");
  assert.equal(kbCheckBody.data.text,undefined,"full text not in check response");
  assert.ok(kbPut&&kbPut.chunkCount===kbCheckBody.data.chunkCount&&kbPut.metadata.audience==="DQTV","backend put carries metadata/chunkCount");

  // --- Kho tri thức: chia đoạn legacy+lesson, truy xuất 3-5 đoạn ---
  const kbSentence=(topic:string,n:number)=>`${topic} nội dung ${n} giúp dân quân nắm vững nhiệm vụ, giữ kỷ luật, đoàn kết trong đơn vị và hoàn thành tốt công tác được giao tại địa phương.`;
  const kbSection=(heading:string,topic:string,count:number)=>`${heading}\n`+Array.from({length:count},(_,i)=>kbSentence(topic,i+1)).join(" ");
  const kbDoc=knowledgeDocument({id:"cds_material_kb1",fileId:"kb1",title:"Đoàn kết quân nhân",sourceKind:"legacy",
    versionLabel:"2026",status:"published",checksum:"abc123",extractor:DOCUMENT_EXTRACTOR_VERSION,unit:"Yên Thế",audience:"DQTV"});
  assert.equal(kbDoc.version,"2026");assert.equal(kbDoc.sourceKind,"legacy");
  const kbText=[kbSection("Chương I. Khái niệm đoàn kết","Đoàn kết quân nhân",28),
    kbSection("Chương II. Kỷ luật đơn vị","Kỷ luật đơn vị",28),
    kbSection("Chương III. Nhiệm vụ địa phương","Nhiệm vụ địa phương",28)].join("\f");
  const kbChunks=chunkDocumentText(kbDoc,kbText);
  assert.ok(kbChunks.length>=6,`chunks split long document: ${kbChunks.length}`);
  assert.ok(kbChunks.every(c=>c.charCount<=1200),"chunk size bounded ~700-1000");
  assert.ok(kbChunks.filter(c=>c.charCount>=600).length>=kbChunks.length-2,"most chunks near 700-1000 chars");
  assert.equal(kbChunks[0].heading,"Chương I. Khái niệm đoàn kết");
  assert.equal(kbChunks[0].page,1);
  assert.ok(kbChunks.some(c=>c.page===3&&String(c.heading).startsWith("Chương III")),"page/heading preserved");
  assert.ok(kbChunks.every(c=>c.id.startsWith("cds_material_kb1#c")&&c.fileId==="kb1"&&c.checksum==="abc123"&&c.tokenEstimate>0),"chunk metadata denormalized");
  assert.ok(estimateKnowledgeTokens(kbChunks[0].text)>100);
  assert.equal(estimateChunksTokens(kbChunks),kbChunks.reduce((sum,c)=>sum+c.tokenEstimate,0));

  const kbLesson=knowledgeDocument({id:"lesson_kb2",fileId:"kb2",title:"Kỷ luật và điều lệnh",sourceKind:"lesson",status:"published"});
  const kbLessonChunks=chunkDocumentText(kbLesson,"Slide 2\n"+kbSection("I. Điều lệnh đội ngũ","Điều lệnh đội ngũ",20));
  assert.equal(kbLessonChunks[0].slide,2);assert.equal(kbLessonChunks[0].sourceKind,"lesson");
  assert.equal(knowledgeCitationLabel(kbLessonChunks[0]),"slide 2 · mục I. Điều lệnh đội ngũ");
  assert.ok(knowledgeCitationLabel(kbChunks.find(c=>c.page===3)!).startsWith("trang 3 · mục Chương III"));

  const kbRelevant=retrieveKnowledgeChunks("kỷ luật đơn vị được giữ vững thế nào",[...kbChunks,...kbLessonChunks],{limit:5,unit:"Yên Thế",audience:"DQTV"});
  assert.ok(kbRelevant.length>=3&&kbRelevant.length<=5,"retrieve top 3-5");
  assert.ok(kbRelevant[0].text.includes("Kỷ luật"),"most relevant chunk first");
  assert.ok(new Set(kbRelevant.map(c=>c.documentId)).size>=2,"document diversity");
  assert.equal(retrieveKnowledgeChunks("kỷ luật đơn vị",kbChunks,{unit:"Đơn vị khác"}).length,0,"unit permission filter");
  assert.equal(retrieveKnowledgeChunks("kỷ luật đơn vị",kbChunks,{audience:"LLTT"}).length,0,"audience filter");
  const kbExpired=chunkDocumentText({...kbDoc,effectiveTo:"2020-12-31"},kbText);
  assert.equal(retrieveKnowledgeChunks("đoàn kết quân nhân",kbExpired,{at:"2026-06-01"}).length,0,"expired document filtered");
  const kbFuture=chunkDocumentText({...kbDoc,effectiveFrom:"2030-01-01"},kbText);
  assert.equal(retrieveKnowledgeChunks("đoàn kết quân nhân",kbFuture,{at:"2026-06-01"}).length,0,"not-yet-effective filtered");
  const kbDraft=chunkDocumentText({...kbDoc,status:"draft"},kbText);
  assert.equal(retrieveKnowledgeChunks("đoàn kết quân nhân",kbDraft).length,0,"draft status filtered");
  const kbCoverage=retrieveKnowledgeChunks("Tóm tắt tài liệu",kbChunks,{limit:5,mode:"coverage"});
  assert.ok(kbCoverage.length>=3&&kbCoverage.length<=5,"coverage preset chunks");
  assert.ok(Math.min(...kbCoverage.map(c=>c.index))<=1&&Math.max(...kbCoverage.map(c=>c.index))>=kbChunks.length-2,"coverage spans document head to tail");

  // Prompt/citation chỉ chứa đoạn truy xuất kèm trang/mục, không cả file.
  const kbSource={id:kbDoc.id,title:kbDoc.title,status:"published",versionLabel:"2026",
    text:kbRelevant[0].text,chunkId:kbRelevant[0].id,documentId:kbDoc.id,
    page:kbRelevant[0].page,section:kbRelevant[0].section};
  const kbPrompt=aiPromptWithSources("kỷ luật đơn vị",[kbSource]);
  assert.ok(kbPrompt.includes(knowledgeCitationLabel(kbRelevant[0])),"prompt citation has page/section");
  assert.ok(kbPrompt.length<kbText.length/2,"prompt sends chunks, not whole file");
  const kbQuote=kbRelevant[0].text.split(". ").find(part=>part.includes("nội dung"))!.replace(/^.*\n/,"")+".";
  const kbGuarded=guardAIAnswer(`“${kbQuote}” [S1]`,[kbSource],"kỷ luật đơn vị");
  assert.ok(kbGuarded.ok&&kbGuarded.answer.includes(knowledgeCitationLabel(kbRelevant[0])),"answer citation has page/section");
  console.log("ai-openai: tất cả kiểm tra giả lập đạt");
} finally {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
}
