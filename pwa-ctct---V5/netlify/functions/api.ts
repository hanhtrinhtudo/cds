import { PassThrough, Writable } from "node:stream";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { generateAIText, getAIStatus, type AIMessage } from "./aiProvider";
import { retrieveApprovedSources, sensitiveRequest, normalizeAIContext, aiRetrievalQuery, aiScopeForContext, relevantSourcesForContext, insufficientAIDataMessage, aiBoundaryRefusal, groundedAIAnswer, groundedPresetAnswer, aiPromptForContext, AI_GROUNDED_SYSTEM_INSTRUCTION, isDocumentBoundAIQuestion, isHistoryPoliticsAIQuestion, AI_GENERAL_SYSTEM_INSTRUCTION, aiGeneralPrompt, formatGeneralAIAnswer, isAISmallTalk, aiSmallTalkAnswer, deterministicGroundedQuote } from "../../src/utils/aiGuard";

type NetlifyEvent = {
  httpMethod: string;
  path: string;
  rawUrl?: string;
  headers?: Record<string, string>;
  multiValueHeaders?: Record<string, string[]>;
  queryStringParameters?: Record<string, string>;
  rawQuery?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
};

type NetlifyContext = unknown;
type ExpressApp = (req: any, res: any) => void;
type FunctionResponse = { statusCode: number; headers: Record<string, string>; body: string };

let cachedApp: ExpressApp | null = null;

async function getApp(): Promise<ExpressApp | null> {
  if (cachedApp) return cachedApp;
  // Specifier dựng lúc chạy (không phải literal) để bundler của Netlify không
  // kéo dist/server.cjs vào function: bản bundle đó không export app và tự
  // listen() khi import, từng khiến function hỏng ngay từ khâu đóng gói/chạy.
  // - "./server-app.mjs": bản do scripts/build-netlify-replacement.mjs tạo,
  //   nằm cạnh api.js trong dist/netlify/functions.
  // - "../../dist/server.cjs": chỉ còn để tương thích bố cục cũ.
  const candidates = [[".", "server-app.mjs"].join("/"), ["..", "..", "dist", "server.cjs"].join("/")];
  for (const specifier of candidates) {
    try {
      // @ts-ignore runtime-only module, may not exist in source deployments
      const mod = await import(specifier);
      const app = mod?.default || mod?.app || mod;
      if (typeof app === "function") {
        cachedApp = app as ExpressApp;
        return cachedApp;
      }
    } catch {
      // Thử ứng viên tiếp theo; route AI bên dưới không phụ thuộc Express.
    }
  }
  return null;
}

function getApiPath(event: NetlifyEvent): string {
  const original = event.headers?.["x-nf-original-url"] || event.headers?.["X-Nf-Original-Url"] || event.rawUrl || event.path;
  let pathname = event.path || "/";
  let search = "";
  try {
    const url = original.startsWith("http") ? new URL(original) : new URL(original, "https://netlify.local");
    pathname = url.pathname;
    search = url.search;
  } catch {
    search = event.rawQuery ? `?${event.rawQuery}` : "";
  }

  pathname = pathname
    .replace(/^\/\.netlify\/functions\/api\/?/, "/api/")
    .replace(/^\/api\/?/, "/api/");

  if (pathname === "/api") pathname = "/api/";
  return `${pathname}${search}`;
}

function createRequest(event: NetlifyEvent): any {
  const body = event.body
    ? Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8")
    : Buffer.alloc(0);
  const req = new PassThrough() as any;
  req.url = getApiPath(event);
  req.originalUrl = req.url;
  req.method = event.httpMethod;
  req.headers = Object.fromEntries(Object.entries(event.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
  req.connection = { encrypted: true, remoteAddress: req.headers["x-nf-client-connection-ip"] || req.headers["client-ip"] || "" };
  req.socket = req.connection;
  req.ip = req.connection.remoteAddress;
  req.protocol = "https";
  req.secure = true;
  req.push(body);
  req.push(null);
  return req;
}

function createResponse(): { res: any; done: Promise<any> } {
  const chunks: Buffer[] = [];
  const emitter = new EventEmitter();
  const headers = new Map<string, string | string[]>();
  const res = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      callback();
    },
  }) as any;

  res.statusCode = 200;
  res.statusMessage = "OK";
  res.headersSent = false;
  res.setHeader = (name: string, value: string | string[]) => {
    headers.set(name.toLowerCase(), value);
    return res;
  };
  res.getHeader = (name: string) => headers.get(name.toLowerCase());
  res.getHeaders = () => Object.fromEntries(headers);
  res.removeHeader = (name: string) => headers.delete(name.toLowerCase());
  res.writeHead = (statusCode: number, statusMessageOrHeaders?: string | Record<string, string>, maybeHeaders?: Record<string, string>) => {
    res.statusCode = statusCode;
    const nextHeaders = typeof statusMessageOrHeaders === "string" ? maybeHeaders : statusMessageOrHeaders;
    Object.entries(nextHeaders || {}).forEach(([name, value]) => res.setHeader(name, value));
    res.headersSent = true;
    return res;
  };
  const originalEnd = res.end.bind(res);
  res.end = (chunk?: any, encoding?: BufferEncoding, callback?: () => void) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    originalEnd(callback);
    emitter.emit("finish");
    return res;
  };

  return {
    res,
    done: new Promise(resolve => {
      emitter.once("finish", () => {
        const responseHeaders = Object.fromEntries(headers);
        resolve({
          statusCode: res.statusCode,
          headers: responseHeaders,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    }),
  };
}

// ---------------------------------------------------------------------------
// AI Chính trị viên: endpoint tự chứa trong Netlify Function.
//
// Trước đây frontend chỉ gọi gateway ngoài (VITE_AI_GATEWAY_URL) còn backend
// AI trong server.ts không được gọi tới, và function này lại import bản
// bundle Express không export app. Nay route AI chạy độc lập tại đây:
// OPENAI_API_KEY/CHATGPT_API_KEY (hoặc GEMINI_API_KEY khi cấu hình Gemini)
// chỉ đọc phía server, không bao giờ trả về trình duyệt.
// Frontend gọi POST /.netlify/functions/api/ai/chat (không cần redirect /api/*).
//
// Lưu ý xác thực: phiên đăng nhập hiện tại có thể là token Apps Script
// (legacy) chứ không phải JWT ký bằng JWT_SECRET, nên chưa ép kiểm tra JWT
// tại đây để tránh chặn toàn bộ người học. Thay vào đó kiểm tra Origin cùng
// host + giới hạn tần suất theo IP + giới hạn độ dài. Quản trị nên bổ sung
// xác thực khớp với chế độ đăng nhập chính thức khi chốt kiến trúc.
// ---------------------------------------------------------------------------

const AI_MODES = ["FAST", "DEEP", "DRILL", "EXPLAIN", "POLICY", "STUDY_PLAN"] as const;
type AIMode = (typeof AI_MODES)[number];

const jsonResponse = (statusCode: number, body: unknown): FunctionResponse => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  body: JSON.stringify(body)
});

type AIErrorDetails = { upstreamStatus?: number; retryable?: boolean };

const aiError = (
  statusCode: number,
  code: string,
  message: string,
  details: AIErrorDetails = {}
): FunctionResponse =>
  jsonResponse(statusCode, {
    ok: false,
    code,
    error: message,
    ...(details.upstreamStatus ? { upstreamStatus: details.upstreamStatus } : {}),
    ...(details.retryable !== undefined ? { retryable: details.retryable } : {})
  });

const headerValue = (event: NetlifyEvent, name: string): string => {
  const headers = event.headers || {};
  const key = Object.keys(headers).find(item => item.toLowerCase() === name);
  return key ? String(headers[key] || "") : "";
};

/** Chỉ chấp nhận Origin cùng host với trang (trình duyệt luôn gửi Origin khi POST fetch). */
const isSameOriginRequest = (event: NetlifyEvent): boolean => {
  const origin = headerValue(event, "origin");
  if (!origin) return true; // Không có Origin: để giới hạn tần suất xử lý, tránh chặn nhầm client hợp lệ.
  const host = headerValue(event, "x-forwarded-host") || headerValue(event, "host");
  if (!host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 40;
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

const isRateLimited = (event: NetlifyEvent): boolean => {
  const ip =
    headerValue(event, "x-nf-client-connection-ip") ||
    headerValue(event, "client-ip") ||
    headerValue(event, "x-forwarded-for").split(",")[0].trim() ||
    "unknown";
  const now = Date.now();
  const bucket = rateLimitBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    rateLimitBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX;
};

const truncate = (value: unknown, maxLength: number): string => String(value ?? "").slice(0, maxLength);

const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === "object" ? (value as Record<string, any>) : {};

const buildContextText = (payload: Record<string, any>): string => {
  const context = asRecord(payload.context);
  const material = asRecord(context.currentMaterial);
  const review = asRecord(context.recentReview);
  const lines: string[] = [];
  const materialTitle = truncate(payload.materialTitle || material.title, 300);
  if (materialTitle) lines.push(`Tài liệu đang học: ${materialTitle}`);
  if (material.category) lines.push(`Danh mục: ${truncate(material.category, 200)}`);
  const materialDetail = truncate(payload.section || material.description || material.objective, 1200);
  if (materialDetail) lines.push(`Mô tả/mục tiêu tài liệu: ${materialDetail}`);
  if (Array.isArray(context.weakTopics) && context.weakTopics.length) {
    const titles = context.weakTopics
      .slice(0, 10)
      .map((item: any) => truncate(asRecord(item).title || item, 160))
      .filter(Boolean);
    if (titles.length) lines.push(`Chủ đề cần ôn lại: ${titles.join("; ")}`);
  }
  if (review.title) {
    lines.push(
      `Kết quả ôn tập gần nhất: ${truncate(review.title, 200)}` +
        (review.score !== undefined ? `, điểm ${truncate(review.score, 20)}/${truncate(review.total, 20)}` : "")
    );
  }
  return lines.join("\n").slice(0, 3000);
};

const parseRequestBody = (event: NetlifyEvent): Record<string, any> | null => {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  try {
    return asRecord(JSON.parse(raw));
  } catch {
    return null;
  }
};

/** Chuẩn hóa lịch sử hội thoại dùng chung cho OpenAI/Gemini phía server. */
const normalizeConversation = (
  payload: Record<string, any>,
  question: string
): AIMessage[] => {
  const context = asRecord(payload.context);
  const conversation = Array.isArray(context.conversation) ? context.conversation.slice(-6) : [];
  const normalized: AIMessage[] = [];

  for (const item of conversation) {
    const row = asRecord(item);
    const role = row.role === "model" || row.role === "assistant" ? "assistant" : "user";
    const content = truncate(row.content || row.text, 1000).trim();
    if (!content) continue;
    if (!normalized.length && role === "assistant") continue;
    const previous = normalized[normalized.length - 1];
    if (previous?.role === role) {
      previous.content = `${previous.content}\n${content}`.slice(0, 2000);
    } else {
      normalized.push({ role, content });
    }
  }

  const contextText = buildContextText(payload);
  const finalText = contextText
    ? `[Ngữ cảnh học tập]\n${contextText}\n\n[Câu hỏi]\n${question}`
    : question;
  const previous = normalized[normalized.length - 1];
  if (previous?.role === "user") {
    previous.content = `${previous.content}\n\n${finalText}`.slice(0, 11000);
  } else {
    normalized.push({ role: "user", content: finalText });
  }
  return normalized;
};


// WP-06 FIX-07: this is the Production function, so it must not carry the
// TEST endpoint literal. The deploy-preview wrapper
// (netlify/preview-functions/api.ts) pins the verified TEST backend and
// passes it via CDS_PREVIEW_BACKEND_URL with CONTEXT=deploy-preview; here
// that value is accepted only if its SHA-256 fingerprint matches the
// verified TEST deployment, otherwise the AI backend locks (""). A leaked
// CDS_PREVIEW_BACKEND_URL in Production (CONTEXT!=deploy-preview) is
// ignored entirely and can never redirect Production AI traffic to TEST.
const VERIFIED_TEST_BACKEND_SHA256="32881675d489093e4c657336b9ec4c3abda90a3a8cc07079c8c3e59db80ff435";
function isVerifiedTestBackendUrl(value:string){
  return value!==""&&createHash("sha256").update(value).digest("hex")===VERIFIED_TEST_BACKEND_SHA256;
}
function aiBackendUrl(){
  if(process.env.CONTEXT==="deploy-preview"){
    const configured=String(process.env.CDS_PREVIEW_BACKEND_URL||"").trim();
    return isVerifiedTestBackendUrl(configured)?configured:"";
  }
  return process.env.CDS_APPS_SCRIPT_API_URL||process.env.VITE_APPS_SCRIPT_API_URL||process.env.VITE_LEGACY_AUTH_API_URL||"";
}
// Backend failure is not "no approved source" and not "unauthorized":
// distinguishing them keeps a backend outage from being reported to the
// learner (and to the golden-25 evaluator) as an insufficient-source or
// guard failure. Only a missing/expired session is AI_UNAUTHORIZED.
type VerifiedResult =
  | { status: "ok"; data: any }
  | { status: "unauthorized" }
  | { status: "unavailable" };
const backendToken=(event:NetlifyEvent)=>headerValue(event,"authorization").replace(/^Bearer\s+/i,"");
async function backendAction(event:NetlifyEvent,payload:Record<string,any>){
  const url=aiBackendUrl();const token=backendToken(event);
  if(!url||!token)return null;
  const r=await fetch(url,{method:"POST",headers:{"content-type":"text/plain;charset=utf-8"},
    signal:AbortSignal.timeout(20_000),
    body:JSON.stringify({...payload,token})});
  const data:any=await r.json().catch(()=>null);
  return {r,data,url};
}
async function fetchVerifiedAIContext(event:NetlifyEvent,ctx:any):Promise<VerifiedResult>{
  if(!backendToken(event))return {status:"unauthorized"};
  if(!aiBackendUrl())return {status:"unavailable"};
  try{
    const out=await backendAction(event,{action:"ai_verified_context",
      context:{wrongAnswers:ctx.wrongAnswers,questionText:ctx.questionText}});
    if(!out)return {status:"unavailable"};
    const {r,data}=out;
    if(data?.ok===false&&["SESSION_EXPIRED","FORBIDDEN","ACCOUNT_NOT_ACTIVE"].includes(String(data.code||"")))
      return {status:"unauthorized"};
    if(!r.ok||data?.ok===false||typeof data?.activeOfficialExam!=="boolean")
      return {status:"unavailable"};
    return {status:"ok",data};
  }catch{return {status:"unavailable"};}
}
// Returns null on backend failure (distinct from an empty record list).
// Cache ngắn theo backend + hash token trong instance ấm: quality_records_list
// là lượt Apps Script nặng nhất và lặp lại mỗi câu hỏi. 30 giây đủ cắt các
// lượt hỏi liên tiếp; xác minh phiên/kỳ kiểm tra không cache.
const qualityRecordsCache=new Map<string,{at:number;records:any[]}>();
async function fetchQualityRecords(event:NetlifyEvent):Promise<any[]|null>{
  const cacheKey=createHash("sha256").update(`${aiBackendUrl()}\0${backendToken(event)}`).digest("hex");
  const cached=qualityRecordsCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<30_000)return cached.records;
  try{
    const out=await backendAction(event,{action:"quality_records_list",
      types:["lesson","library","scenario","plan"]});
    if(!out||!out.r.ok||out.data?.ok===false||!Array.isArray(out.data?.records))return null;
    qualityRecordsCache.set(cacheKey,{at:Date.now(),records:out.data.records});
    if(qualityRecordsCache.size>50)qualityRecordsCache.delete(qualityRecordsCache.keys().next().value as string);
    return out.data.records;
  }catch{return null;}
}
let lastLessonContentDiagnostic="not_attempted";
async function enrichLessonFileContent(event:NetlifyEvent,records:any[],ctx:any){
  lastLessonContentDiagnostic="not_attempted";
  const titleNorm=(v:any)=>String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").trim();
  const scoped=records.filter((r:any)=>r?.type==="lesson"&&r?.status==="published"&&r?.payload?.fileId
    &&String(r.payload.content||"").trim().length<30
    &&(!ctx.recordId&&!ctx.fileId&&!ctx.lessonTitle
      ||String(r.id)===String(ctx.recordId||"")
      ||String(r.payload.fileId)===String(ctx.fileId||"")
      ||titleNorm(r.payload.title)===titleNorm(ctx.lessonTitle||ctx.topicTitle))).slice(0,3);
  if(!scoped.length){
    // Tài liệu đoàn kết trong picker là legacy material cds_material_<fileId>
    // (version "Hiện hành", source "Tài liệu học tập"), không phải lesson
    // record. Xác minh file thuộc catalog rồi đọc sections/tóm tắt legacy.
    const fileId=String(ctx.fileId||String(ctx.recordId||"").replace(/^cds_material_/,"")).trim();
    const catalogUrl=process.env.CONTEXT==="deploy-preview"?String(process.env.CDS_PREVIEW_CATALOG_URL||""):String(process.env.VITE_LEARNING_API_URL||process.env.VITE_MATERIALS_API_URL||"");
    if(fileId&&catalogUrl){
      try{
        const call=async(action:string,payload:any)=>{
          const u=new URL(catalogUrl);u.searchParams.set("action",action);u.searchParams.set("payload",JSON.stringify(payload));
          const r=await fetch(u,{signal:AbortSignal.timeout(20_000)});const d:any=await r.json().catch(()=>null);
          return d?.data??d;
        };
        const catalog=await call("tailieu.danh-sach",{"tu-khoa":ctx.lessonTitle||""});
        const rows=Array.isArray(catalog?.items)?catalog.items:[];
        const row=rows.find((x:any)=>String(x.fileId||x.fileID||x.id||x.ID||"")===fileId);
        if(row){
          const [sections,summary]=await Promise.all([
            call("materials.sections",{fileId}).catch(()=>null),
            call("ai.tom-tat",{fileId}).catch(()=>null)
          ]);
          const sectionText=(Array.isArray(sections?.items)?sections.items:[])
            .map((x:any)=>String(x.content||x.text||x.summary||"").trim()).filter(Boolean).join("\n");
          const summaryText=String(summary?.summary||summary?.tomtat||summary?.answer||summary?.text||"").trim();
          const text=[sectionText,summaryText].filter(Boolean).join("\n").slice(0,45000);
          if(text.length>=30){
            lastLessonContentDiagnostic="legacy_catalog_indexed";
            return [...records,{id:`cds_material_${fileId}`,type:"lesson",status:"published",payload:{
              title:String(row["tieu-de"]||row.title||ctx.lessonTitle||"Tài liệu học tập"),
              topicId:`cds_material_${fileId}`,source:String(row.source||row.nguon||row["chu-de"]||"Tài liệu học tập"),
              versionLabel:String(row.versionLabel||row.version||"Hiện hành"),fileId,content:text,contentExtracted:true}}];
          }
          lastLessonContentDiagnostic="legacy_catalog_extract_empty";
        }else lastLessonContentDiagnostic="legacy_catalog_no_matching_file";
      }catch{lastLessonContentDiagnostic="legacy_catalog_timeout_or_network";}
    }else lastLessonContentDiagnostic="no_matching_published_lesson_file";
    return records;
  }
  await Promise.all(scoped.map(async(r:any)=>{
    try{
      const out=await backendAction(event,{action:"ai_lesson_content",recordId:r.id,fileId:r.payload.fileId});
      const text=String(out?.data?.content?.text||"").trim();
      lastLessonContentDiagnostic=String(out?.data?.content?.status||out?.data?.code||(out?.r.ok?"empty_response":"backend_http_error")).slice(0,80);
      if(out?.r.ok&&out.data?.ok!==false&&text.length>=30){
        r.payload={...r.payload,content:text,contentExtracted:true,
          contentSha256:String(out.data.content.sha256||r.payload.fileSha256||"")};
        lastLessonContentDiagnostic="indexed";
      }
    }catch{lastLessonContentDiagnostic="backend_timeout_or_network";}
  }));
  return records;
}
function approvedSourcesFromRecords(records:any[],question:string,ctx:any){
  const allowTestSources=isVerifiedTestBackendUrl(aiBackendUrl());
  const found=retrieveApprovedSources(aiRetrievalQuery(question,ctx),records,3,aiScopeForContext(ctx),{allowTestSources});
  return relevantSourcesForContext(found,ctx,question);
}
async function handleAIRequest(event: NetlifyEvent, pathname: string): Promise<FunctionResponse> {
  if (pathname === "/api/ai/status") {
    if (event.httpMethod !== "GET") return aiError(405, "AI_METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ.");
    return jsonResponse(200, getAIStatus());
  }

  if (pathname !== "/api/ai/chat" && pathname !== "/api/ai/chat/message") {
    return aiError(404, "AI_ENDPOINT_NOT_FOUND", "Không tìm thấy điểm kết nối AI.");
  }
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: { "cache-control": "no-store" }, body: "" };
  }
  if (event.httpMethod !== "POST") {
    return aiError(405, "AI_METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ.");
  }
  if (!isSameOriginRequest(event)) {
    return aiError(403, "AI_FORBIDDEN_ORIGIN", "Yêu cầu AI chỉ chấp nhận từ chính trang web này.");
  }
  if (isRateLimited(event)) {
    return aiError(429, "AI_RATE_LIMITED", "Đã vượt giới hạn lượt hỏi trong thời gian ngắn. Vui lòng chờ ít phút rồi thử lại.", {
      retryable: true
    });
  }

  const body = parseRequestBody(event);
  if (!body) return aiError(400, "AI_BAD_REQUEST", "Dữ liệu gửi tới AI không đúng định dạng JSON.");
  // Chấp nhận cả {question|message, mode, context} và định dạng cũ {action, payload:{...}}.
  const payload = { ...body, ...asRecord(body.payload) };
  const question = truncate(payload.question || payload.message, 8000).trim();
  if (!question) return aiError(400, "AI_BAD_REQUEST", "Câu hỏi không được để trống.");
  const mode = (AI_MODES as readonly string[]).includes(String(payload.mode))
    ? (String(payload.mode) as AIMode)
    : "FAST";

  const startedAt=Date.now();
  const aiCtx=normalizeAIContext(payload);
  // Bản UI cũ/cache suy task summary/review/concept từ mode cho mọi câu tự
  // do. Chỉ preset rõ ràng (hoặc explain_wrong từ ngữ cảnh câu sai) mới giữ
  // task; còn lại bỏ task để phân loại theo chính câu hỏi, tránh khóa câu
  // tra cứu chung và tránh canonical hóa câu Golden tự do thành concept.
  if(aiCtx.task&&aiCtx.taskOrigin!=="preset"&&!(aiCtx.task==="explain_wrong"&&aiCtx.taskOrigin==="context"))delete aiCtx.task;
  // Verified context and the source record list are independent backend
  // calls; running them in parallel keeps two Apps Script round-trips from
  // stacking in front of the model call inside the function time budget.
  const documentBoundEarly=isDocumentBoundAIQuestion(question,aiCtx);
  const hasSelectedContext=Boolean(aiCtx.topicId||aiCtx.lessonTitle||aiCtx.versionLabel||aiCtx.source||aiCtx.questionText||aiCtx.wrongAnswers.length);
  const needsRecords=documentBoundEarly||hasSelectedContext||isHistoryPoliticsAIQuestion(question);
  const recordsStartedAt=Date.now();
  const recordsPromise=needsRecords?fetchQualityRecords(event):Promise.resolve(null);
  const verifiedStartedAt=Date.now();
  const verifiedResult=await fetchVerifiedAIContext(event,aiCtx);
  const verifiedMs=Date.now()-verifiedStartedAt;
  if(verifiedResult.status==="unauthorized")
    return aiError(401,"AI_UNAUTHORIZED","Chưa xác minh được phiên học tập với máy chủ. Đồng chí đăng nhập lại rồi thử gửi câu hỏi.");
  if(verifiedResult.status!=="ok")
    return aiError(502,"AI_UPSTREAM","Máy chủ học tập tạm thời chưa xác minh được ngữ cảnh. Đồng chí vui lòng thử lại sau ít phút.",{retryable:true});
  const verified=verifiedResult.data;
  aiCtx.activeOfficialExam=verified.activeOfficialExam===true;
  aiCtx.verifiedContext=true;
  if(Array.isArray(verified.wrongAnswers))aiCtx.wrongAnswers=verified.wrongAnswers;
  if(!verified.correctAnswer){delete aiCtx.correctAnswer;delete aiCtx.explanation;}
  else{aiCtx.correctAnswer=String(verified.correctAnswer);aiCtx.explanation=String(verified.explanation||"");}
  const refusal=sensitiveRequest(question)
    ? "AI không xử lý nội dung mật hoặc thông tin đăng nhập. Đồng chí chỉ hỏi nội dung học tập đã công bố."
    : aiBoundaryRefusal(question,aiCtx);
  if(refusal)return jsonResponse(200,{ok:true,verified:false,data:{answer:refusal,sources:[],mode,warnings:["AI_BOUNDARY"],timingsMs:{verified:verifiedMs,total:Date.now()-startedAt}},answer:refusal,content:refusal});
  // Chào hỏi/cảm ơn: đã xác minh phiên + kỳ kiểm tra ở trên, trả lời xác
  // định ngay, không tải học liệu, không gọi model, không nhãn tra cứu.
  if(isAISmallTalk(question)&&!documentBoundEarly){
    const answer=aiSmallTalkAnswer(question);
    return jsonResponse(200,{ok:true,verified:false,data:{answer,sources:[],mode,answerMode:"general",warnings:[],timingsMs:{verified:verifiedMs,records:0,model:0,total:Date.now()-startedAt}},answer,content:answer});
  }
  const documentBound=documentBoundEarly;
  const records=await recordsPromise;
  const recordsMs=needsRecords?Date.now()-recordsStartedAt:0;
  if(records===null&&documentBound)
    return aiError(502,"AI_UPSTREAM","Máy chủ học tập tạm thời chưa tải được học liệu đã duyệt. Đồng chí vui lòng thử lại sau ít phút.",{retryable:true});
  const enrichedRecords=records===null?null:await enrichLessonFileContent(event,records,aiCtx);
  const aiSources=enrichedRecords===null?[]:approvedSourcesFromRecords(enrichedRecords,question,aiCtx);
  if(documentBound&&!aiSources.length){const answer=insufficientAIDataMessage(aiCtx);return jsonResponse(200,{ok:true,verified:false,data:{answer,sources:[],mode,answerMode:"grounded",warnings:["NO_APPROVED_SOURCE",`LESSON_CONTENT_${lastLessonContentDiagnostic.toUpperCase()}`]},answer,content:answer});}
  try {
    // Nguồn liên quan -> thử grounded trước. Không nguồn, hoặc câu tra cứu
    // chung không bám được nguồn (kể cả khi đang chọn tài liệu khác chủ đề)
    // -> kiến thức chung có nhãn rõ, không giả citation. Preset/câu gắn tài
    // liệu không rơi xuống tra cứu chung khi guard từ chối.
    if(aiSources.length&&(aiCtx.task==="summary"||aiCtx.task==="review")&&aiCtx.taskOrigin==="preset"){
      const preset=groundedPresetAnswer(aiCtx.task,aiSources,aiCtx);
      return jsonResponse(200,{ok:true,verified:preset.ok,data:{answer:preset.answer,sources:preset.citations,mode,answerMode:"grounded",warnings:preset.ok?[]:["UNGROUNDED"]},answer:preset.answer,content:preset.answer});
    }
    if(aiSources.length){
      const deterministic=deterministicGroundedQuote(question,aiSources,aiCtx);
      if(deterministic){
        return jsonResponse(200,{ok:true,verified:true,data:{answer:deterministic.answer,sources:deterministic.citations,mode,answerMode:"grounded",warnings:[],timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer:deterministic.answer,content:deterministic.answer});
      }
      const modelStartedAt=Date.now();
      const generated = await generateAIText({
        systemInstruction: AI_GROUNDED_SYSTEM_INSTRUCTION,
        messages: [{role:"user",content:aiPromptForContext(question,aiSources,aiCtx)}],
        maxOutputTokens: 240
      });
      const modelMs=Date.now()-modelStartedAt;
      const guarded=groundedAIAnswer(generated.text||"",aiSources,aiCtx,question);
      if(guarded.ok||documentBound){
        return jsonResponse(200, {
          ok: true,
          verified: guarded.ok,
          data: {
            answer: guarded.answer,
            sources: guarded.citations,
            mode,
            answerMode: "grounded",
            model: generated.model,
            provider: generated.provider,
            warnings: generated.blocked
              ? ["Nội dung bị bộ lọc an toàn của nhà cung cấp chặn."]
              : guarded.ok ? [] : ["UNGROUNDED"],
            timingsMs:{verified:verifiedMs,records:recordsMs,model:modelMs,total:Date.now()-startedAt}
          },
          answer: guarded.answer,
          content: guarded.answer
        });
      }
    }
    const conversation=Array.isArray(asRecord(payload.context).conversation)?asRecord(payload.context).conversation:[];
    const modelStartedAt=Date.now();
    const generated = await generateAIText({
      systemInstruction: AI_GENERAL_SYSTEM_INSTRUCTION,
      messages: [{role:"user",content:aiGeneralPrompt(question,conversation)}],
      maxOutputTokens: mode==="FAST"?600:900
    });
    const modelMs=Date.now()-modelStartedAt;
    const answer=formatGeneralAIAnswer(generated.blocked?"":generated.text||"");
    return jsonResponse(200, {
      ok: true,
      verified: false,
      data: {
        answer,
        sources: [],
        mode,
        answerMode: "general",
        model: generated.model,
        provider: generated.provider,
        warnings: generated.blocked
          ? ["Nội dung bị bộ lọc an toàn của nhà cung cấp chặn."]
          : ["GENERAL_KNOWLEDGE_NOT_OFFICIAL_SOURCE"],
        timingsMs:{verified:verifiedMs,records:recordsMs,model:modelMs,total:Date.now()-startedAt}
      },
      answer,
      content: answer
    });
  } catch (error: any) {
    const failure = {
      code: String(error?.code || "AI_UPSTREAM"),
      upstreamStatus: Number(error?.upstreamStatus || 0) || undefined,
      retryable: Boolean(error?.retryable)
    };
  if (failure.code === "AI_KEY_MISPLACED") {
    return aiError(
      503,
      "AI_KEY_MISPLACED",
      "Khóa OpenAI/ChatGPT đang đặt nhầm tên biến GEMINI_API_KEY. Quản trị cần đổi tên biến thành OPENAI_API_KEY trên Netlify rồi triển khai lại; không gửi khóa qua chat.",
      { retryable: false }
    );
  }
  if (failure.code === "AI_NOT_CONFIGURED") {
    return aiError(503, "AI_NOT_CONFIGURED", "AI chưa được kích hoạt phía máy chủ (thiếu OPENAI_API_KEY hoặc cấu hình provider tương ứng).");
  }
  if (failure.code === "AI_TIMEOUT") {
    return aiError(504, "AI_TIMEOUT", "AI trả lời quá lâu nên yêu cầu đã hết thời gian chờ.", {
      upstreamStatus: failure.upstreamStatus,
      retryable: true
    });
  }
  if (failure.code === "AI_KEY_INVALID") {
    return aiError(
      503,
      "AI_KEY_INVALID",
      "AI chưa dùng được do khóa hoặc quyền truy cập phía máy chủ. Quản trị cần kiểm tra khóa OpenAI/ChatGPT, quyền API, quota/billing và model phía máy chủ.",
      { upstreamStatus: failure.upstreamStatus, retryable: false }
    );
  }
  if (failure.code === "AI_RATE_LIMITED") {
    return aiError(
      429,
      "AI_RATE_LIMITED",
      "AI đang chạm giới hạn lượt gọi trong thời gian ngắn. Đồng chí vui lòng chờ ít phút rồi thử lại.",
      { upstreamStatus: failure.upstreamStatus, retryable: true }
    );
  }
  if (failure.code === "AI_QUOTA") {
    return aiError(
      429,
      "AI_QUOTA",
      "AI đã chạm giới hạn lượt dùng hoặc hạn mức của dự án. Quản trị cần kiểm tra quota/billing; học viên vui lòng thử lại sau.",
      { upstreamStatus: failure.upstreamStatus, retryable: true }
    );
  }
  if (failure.code === "AI_MODEL_UNAVAILABLE") {
    return aiError(
      502,
      "AI_MODEL_UNAVAILABLE",
      "Model AI cấu hình hiện không khả dụng với khóa/dự án này. Quản trị cần kiểm tra tên model và quyền model phía máy chủ.",
      { upstreamStatus: failure.upstreamStatus, retryable: false }
    );
  }
  return aiError(502, "AI_UPSTREAM", "Dịch vụ AI tạm thời chưa khả dụng. Đồng chí vui lòng thử lại sau ít phút.", {
    upstreamStatus: failure.upstreamStatus,
    retryable: true
  });
  }
}

export async function handler(event: NetlifyEvent, _context: NetlifyContext) {
  const pathname = getApiPath(event).split("?")[0];
  if (pathname.startsWith("/api/ai/")) {
    return handleAIRequest(event, pathname);
  }

  const app = await getApp();
  if (!app) {
    return jsonResponse(502, {
      ok: false,
      code: "API_BACKEND_UNAVAILABLE",
      error: "Backend API chưa được đóng gói trong bản triển khai này."
    });
  }
  const req = createRequest(event);
  const { res, done } = createResponse();
  app(req, res);
  return done;
}
