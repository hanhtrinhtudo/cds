import { PassThrough, Writable } from "node:stream";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { inflateSync, inflateRawSync } from "node:zlib";
import { generateAIText, getAIStatus, type AIMessage } from "./aiProvider";
import { connectLambda, getStore } from "@netlify/blobs";
import { chunkDocumentText, retrieveKnowledgeChunks, knowledgeDocument, estimateChunksTokens, type KnowledgeChunk } from "../../src/utils/knowledgeBase";
import type { ApprovedSource } from "../../src/utils/aiGuard";
import { retrieveApprovedSources, sensitiveRequest, normalizeAIContext, aiRetrievalQuery, aiScopeForContext, relevantSourcesForContext, insufficientAIDataMessage, aiBoundaryRefusal, groundedAIAnswer, groundedPresetAnswer, aiPromptForContext, AI_GROUNDED_SYSTEM_INSTRUCTION, isDocumentBoundAIQuestion, isSelectedDocumentQuestion, isHistoryPoliticsAIQuestion, AI_GENERAL_SYSTEM_INSTRUCTION, aiGeneralPrompt, formatGeneralAIAnswer, isAISmallTalk, aiSmallTalkAnswer, deterministicGroundedQuote, reconstructSourceText, repairVietnameseMojibake, isReadableSourceText, decodeVietnameseLegacyBytes } from "../../src/utils/aiGuard";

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
  blobs?: string;
};

type NetlifyContext = unknown;
type ExpressApp = (req: any, res: any) => void;
type FunctionResponse = { statusCode: number; headers: Record<string, string>; body: string };

let cachedApp: ExpressApp | null = null;
let appLookupDone = false;

async function getApp(): Promise<ExpressApp | null> {
  if (cachedApp || appLookupDone) return cachedApp;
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
  appLookupDone = true;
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

type AIErrorDetails = { upstreamStatus?: number; retryable?: boolean; reason?: string; diagnostics?: Record<string, unknown> };
// Diagnostics an toàn cho preload/chat: chỉ stage/timing/count/code, tuyệt
// đối không fileId/title/token/URL/nội dung tài liệu.
type AIDiagnostics={stage:string;timingsMs:Record<string,number>;counts?:Record<string,number>;code?:string;indexed?:boolean};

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
    message,
    ...(details.reason ? { reason: details.reason } : {}),
    ...(details.upstreamStatus ? { upstreamStatus: details.upstreamStatus } : {}),
    ...(details.retryable !== undefined ? { retryable: details.retryable } : {}),
    ...(details.diagnostics ? { diagnostics: details.diagnostics } : {})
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
  if (event.body.length > 15_000_000) return null;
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
  | { status: "unauthorized"; reason: "missing_token" | "session_rejected" }
  | { status: "unavailable"; reason: "backend_not_configured" | "backend_timeout" | "backend_unavailable" };
const backendToken=(event:NetlifyEvent)=>headerValue(event,"authorization").replace(/^Bearer\s+/i,"");
const sleepMs=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
// Netlify Blobs là cache bền qua instance lạnh (Map chỉ sống trong instance
// ấm, nguyên nhân vòng lặp preload/summary timeout). Store tách Preview/
// Production vì getStore site-wide dùng chung mọi deploy context; key luôn
// hash backend/token/file, không lưu token thô. Blobs lỗi/chưa cấu hình
// thì fallback backend, không nới RBAC: verified chỉ cache kết quả ok tối
// đa 15 giây (bằng TTL exam backend), document chỉ ghi sau catalog xác minh
// và chỉ dùng sau verified ok ở handleAIRequest.
const blobStore=()=>{if(!(globalThis as any).netlifyBlobsContext&&!process.env.NETLIFY_BLOBS_CONTEXT)return null;try{return getStore({name:process.env.CONTEXT==="deploy-preview"?"cds-ai-preview-v1":"cds-ai-production-v1",consistency:"strong"});}catch{return null;}};
async function blobGetJson(key:string,timeoutMs=1_200):Promise<any|null>{
  const store=blobStore();if(!store)return null;
  try{return await Promise.race([store.get(key,{type:"json"}),sleepMs(timeoutMs).then(()=>null)]);}catch{return null;}
}
async function blobSetJson(key:string,value:any,timeoutMs=1_500){
  const store=blobStore();if(!store)return;
  try{await Promise.race([store.setJSON(key,value),sleepMs(timeoutMs)]);}catch{/* cache bền là tối ưu */}
}
// Ngân sách tổng một lượt AI: Netlify/Apps Script/catalog/Drive/model không
// được xếp timeout nối tiếp thành >60 giây. Mọi chặng dùng chung deadline;
// chặng sau chỉ nhận phần còn lại và fallback xác định chạy trước hạn.
const aiDeadlineMs=()=>Math.min(22_000,Math.max(4_000,Number(process.env.CDS_AI_DEADLINE_MS||18_000)||18_000));
const remainingMs=(deadline:number,reserveMs=700)=>Math.max(0,deadline-Date.now()-reserveMs);
const boundedTimeout=(deadline:number,capMs:number,reserveMs=700)=>Math.max(250,Math.min(capMs,remainingMs(deadline,reserveMs)||250));
async function backendAction(event:NetlifyEvent,payload:Record<string,any>,timeoutMs=12_000,retries=0,deadline?:number,retryOnTimeout=true){
  const url=aiBackendUrl();const token=backendToken(event);
  if(!url||!token)return null;
  let lastError:unknown=null;
  for(let attempt=0;attempt<=retries;attempt++){
    try{
      const attemptTimeout=deadline?Math.max(250,Math.min(timeoutMs,remainingMs(deadline,700)||250)):timeoutMs;
      const r=await fetch(url,{method:"POST",headers:{"content-type":"text/plain;charset=utf-8"},
        signal:AbortSignal.timeout(attemptTimeout),
        body:JSON.stringify({...payload,token})});
      const data:any=await r.json().catch(()=>null);
      const transient=r.status>=500||["SERVER_ERROR","BACKEND_TIMEOUT","TEMPORARILY_UNAVAILABLE"].includes(String(data?.code||""));
      if(transient&&attempt<retries){await sleepMs(300*(attempt+1));continue;}
      return {r,data,url};
    }catch(error:any){
      lastError=error;
      // Retry một lượt đã timeout chỉ nhân đôi tải Apps Script đang chậm;
      // verified-context tắt retry timeout, vẫn retry lỗi 5xx trả nhanh.
      if(!retryOnTimeout&&(error?.name==="TimeoutError"||error?.name==="AbortError"))throw error;
      if(attempt>=retries)throw error;
      await sleepMs(300*(attempt+1));
    }
  }
  throw lastError;
}
// Cache verified-context minimal tối đa 30 giây theo backend + hash token
// trong instance ấm, khử trùng preload -> overview/summary/review. Backend
// minimal-v3 còn CacheService actor 5 phút/exam 15-60 giây qua instance
// lạnh. Chỉ cache kết quả ok không kèm câu sai/đáp án; hết TTL xác minh
// lại phiên + kỳ kiểm tra chính thức. Không cache unauthorized/unavailable.
const verifiedContextCache=new Map<string,{at:number;data:any}>();
const verifiedContextInFlight=new Map<string,Promise<VerifiedResult>>();
async function fetchVerifiedAIContextOnce(event:NetlifyEvent,ctx:any,deadline:number):Promise<VerifiedResult>{
  const minimal=!ctx.questionText&&!(Array.isArray(ctx.wrongAnswers)&&ctx.wrongAnswers.length);
  try{
    const out=await backendAction(event,{action:"ai_verified_context",
      context:{minimal,wrongAnswers:minimal?[]:ctx.wrongAnswers,questionText:minimal?"":ctx.questionText}},boundedTimeout(deadline,12_000,2_500),remainingMs(deadline,7_000)>0?1:0,deadline,false);
    if(!out)return {status:"unavailable",reason:"backend_unavailable"};
    const {r,data}=out;
    if(data?.ok===false&&["SESSION_EXPIRED","FORBIDDEN","ACCOUNT_NOT_ACTIVE","UNAUTHORIZED"].includes(String(data.code||"")))
      return {status:"unauthorized",reason:"session_rejected"};
    if(!r.ok||data?.ok===false||typeof data?.activeOfficialExam!=="boolean")
      return {status:"unavailable",reason:"backend_unavailable"};
    return {status:"ok",data};
  }catch(error:any){
    return {status:"unavailable",reason:error?.name==="TimeoutError"||error?.name==="AbortError"?"backend_timeout":"backend_unavailable"};
  }
}
async function fetchVerifiedAIContext(event:NetlifyEvent,ctx:any,deadline=Date.now()+aiDeadlineMs()):Promise<VerifiedResult>{
  if(!backendToken(event))return {status:"unauthorized",reason:"missing_token"};
  if(!aiBackendUrl())return {status:"unavailable",reason:"backend_not_configured"};
  const minimal=!ctx.questionText&&!(Array.isArray(ctx.wrongAnswers)&&ctx.wrongAnswers.length);
  if(!minimal)return fetchVerifiedAIContextOnce(event,ctx,deadline);
  const cacheKey=createHash("sha256").update(`${aiBackendUrl()}\0${backendToken(event)}\0minimal`).digest("hex");
  const cached=verifiedContextCache.get(cacheKey);
  if(cached&&Date.now()-cached.at<15_000)
    return {status:"ok",data:JSON.parse(JSON.stringify(cached.data))};
  const blobCached=await blobGetJson(`verified/${cacheKey}`);
  if(blobCached?.data&&typeof blobCached.data.activeOfficialExam==="boolean"&&Date.now()-Number(blobCached.at||0)<15_000){
    verifiedContextCache.set(cacheKey,{at:Number(blobCached.at),data:blobCached.data});
    return {status:"ok",data:JSON.parse(JSON.stringify(blobCached.data))};
  }
  let pending=verifiedContextInFlight.get(cacheKey);
  if(!pending){
    pending=fetchVerifiedAIContextOnce(event,ctx,deadline).then(async result=>{
      if(result.status==="ok"){
        const at=Date.now();verifiedContextCache.set(cacheKey,{at,data:JSON.parse(JSON.stringify(result.data))});
        await blobSetJson(`verified/${cacheKey}`,{at,data:result.data});
        if(verifiedContextCache.size>50)verifiedContextCache.delete(verifiedContextCache.keys().next().value as string);
      }
      return result;
    }).finally(()=>{verifiedContextInFlight.delete(cacheKey);});
    verifiedContextInFlight.set(cacheKey,pending);
  }
  // Lượt join preload không chờ vượt deadline của chính nó; request gốc
  // vẫn tiếp tục và nạp cache cho summary/review ngay sau.
  return Promise.race([
    pending,
    sleepMs(Math.max(250,remainingMs(deadline,700))).then(()=>({status:"unavailable",reason:"backend_timeout"} as VerifiedResult)),
  ]);
}
// Hồ sơ đã duyệt cho AI: tài liệu đang chọn tra đúng recordId/fileId
// (backend lọc một bản ghi, không quét + tính counts/học tập trung như
// quality_records_list cũ), cache bền Blobs theo backend+hash token+
// record để instance lạnh không bắt đầu từ số 0. Kết quả chỉ được dùng
// sau khi phiên/kỳ kiểm tra xác minh ok ở handleAIRequest; cache cũ tối
// đa 30 phút chỉ là fallback khi máy chủ chậm/lỗi, không nới RBAC vì
// key gắn token và bản ghi đã qua qualityCanRead_ của chính tài khoản.
const qualityRecordsCache=new Map<string,{at:number;records:any[]}>();
const qualityRecordsInFlight=new Map<string,Promise<any[]|null>>();
async function fetchQualityRecords(event:NetlifyEvent,deadline=Date.now()+aiDeadlineMs(),ctx:any={}):Promise<any[]|null>{
  const recordId=String(ctx.recordId||"").trim();
  const fileId=String(ctx.fileId||"").trim();
  const exact=Boolean((recordId&&!recordId.startsWith("cds_material_"))||fileId);
  const cacheKey=createHash("sha256").update(
    `${aiBackendUrl()}\0${backendToken(event)}\0${exact?`exact:${recordId}:${fileId}`:"list"}`).digest("hex");
  const cached=qualityRecordsCache.get(cacheKey);
  const freshMs=exact?5*60_000:120_000;
  if(cached&&Date.now()-cached.at<freshMs)return cached.records;
  const pending=qualityRecordsInFlight.get(cacheKey);
  if(pending)return pending;
  const request=(async()=>{
    let blobCached:{at:number;records:any[]}|null=null;
    if(exact){
      const hit=await blobGetJson(`quality/${cacheKey}`);
      if(hit&&Array.isArray(hit.records)&&hit.records.length){
        blobCached={at:Number(hit.at||0),records:hit.records};
        if(Date.now()-blobCached.at<freshMs){
          qualityRecordsCache.set(cacheKey,blobCached);
          return blobCached.records;
        }
      }
    }
    const stale=()=>[cached,blobCached].filter(Boolean)
      .sort((a,b)=>(b!.at-a!.at))[0]||null;
    try{
      const payload=exact
        ?{action:"quality_records_list",types:["lesson","library","scenario"],includeCounts:false,
          ...(recordId&&!recordId.startsWith("cds_material_")?{recordId}:{}),...(fileId?{fileId}:{})}
        :{action:"quality_records_list",types:["lesson","library","scenario"],includeCounts:false};
      const out=await backendAction(event,payload,boundedTimeout(deadline,9_000,2_500),
        remainingMs(deadline,7_000)>0?1:0,deadline,false);
      if(!out||!out.r.ok||out.data?.ok===false||!Array.isArray(out.data?.records)){
        const old=stale();
        return old&&Date.now()-old.at<30*60_000?old.records:null;
      }
      let records=out.data.records;
      if(exact&&!records.length&&(ctx.lessonTitle||ctx.title)){
        // Chọn theo tiêu đề/chuyên đề mà recordId không khớp bản ghi:
        // rơi về danh sách nhẹ một lần thay vì báo chưa tải được học liệu.
        const list=await fetchQualityRecords(event,deadline,{});
        if(list)records=list;
      }
      if(records.length){
        qualityRecordsCache.set(cacheKey,{at:Date.now(),records});
        if(qualityRecordsCache.size>50)qualityRecordsCache.delete(qualityRecordsCache.keys().next().value as string);
        if(exact)await blobSetJson(`quality/${cacheKey}`,{at:Date.now(),records});
      }
      return records;
    }catch{
      const old=stale();
      return old&&Date.now()-old.at<30*60_000?old.records:null;
    }
    finally{qualityRecordsInFlight.delete(cacheKey);}
  })();
  qualityRecordsInFlight.set(cacheKey,request);
  return request;
}
let lastLessonContentDiagnostic="not_attempted";
let lastKnowledgeCounts:Record<string,number>={};
let lastAIDiagnostics:AIDiagnostics={stage:"not_attempted",timingsMs:{}};
const lessonPdfTextCache=new Map<string,string>();
// PDF thật hầu như luôn nén content stream bằng FlateDecode; regex trên bytes
// thô (backend Apps Script) không thấy Tj/TJ nên trả extract_empty. Netlify
// tải file đã xác thực quyền qua lesson_file_download rồi inflate stream và
// giải mã ToUnicode CMap tại đây. PDF scan không có text layer vẫn trả rỗng
// để báo OCR required, không bịa nội dung từ metadata.
export function extractPdfText(bytes:Uint8Array):string{
  const buf=Buffer.from(bytes);
  const raw=buf.toString("latin1");
  type PdfStream={dict:string;body:string;id?:number};
  // Stream ảnh/font/metadata chiếm phần lớn PDF slide (44 trang, 5MB):
  // giải nén chúng chỉ tốn CPU vài giây rồi bị bỏ, đẩy chat qua deadline.
  const isNonTextStream=(dict:string)=>/\/Subtype\s*\/Image\b|\/Type\s*\/(?:Metadata|EmbeddedFile)\b|\/FontFile[23]?\b|\/Subtype\s*\/Type1C\b/.test(dict);
  // Filter chain: PDF cũ/mới có thể ASCII85/ASCIIHex/RunLength trước
  // FlateDecode. Chỉ inflate trực tiếp (bản cũ) làm stream thành rác và
  // font/ToUnicode trong object stream không đọc được.
  const decodeStreamData=(dict:string,data:Buffer):string=>{
    let bytes:Buffer=data;
    const filterText=dict.match(/\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/)?.[1]||"";
    const filters=[...filterText.matchAll(/\/([A-Za-z0-9]+)/g)].map(x=>x[1]);
    try{
      for(const filter of filters){
        if(filter==="FlateDecode"||filter==="Fl"){
          let done=false;
          for(const fn of [inflateSync,inflateRawSync]){try{bytes=fn(bytes);done=true;break;}catch{}}
          if(!done)return data.toString("latin1");
        }else if(filter==="ASCII85Decode"||filter==="A85"){
          const text=bytes.toString("latin1").replace(/^<~/,"").replace(/~>[\s\S]*$/,"").replace(/\s+/g,"");
          const out:number[]=[];let group:number[]=[];
          for(const ch of text){
            if(ch==="z"&&!group.length){out.push(0,0,0,0);continue;}
            const value=ch.charCodeAt(0)-33;if(value<0||value>84)continue;group.push(value);
            if(group.length===5){let n=0;for(const v of group)n=n*85+v;out.push((n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255);group=[];}
          }
          if(group.length>1){while(group.length<5)group.push(84);let n=0;for(const v of group)n=n*85+v;const tail=[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];out.push(...tail.slice(0,group.length-1));}
          bytes=Buffer.from(out);
        }else if(filter==="ASCIIHexDecode"||filter==="AHx"){
          const hex=bytes.toString("latin1").replace(/>[\s\S]*$/,"").replace(/[^0-9A-Fa-f]/g,"");
          bytes=Buffer.from(hex.length%2?hex+"0":hex,"hex");
        }else if(filter==="RunLengthDecode"||filter==="RL"){
          const out:number[]=[];
          for(let i=0;i<bytes.length;){const len=bytes[i++];if(len===128)break;
            if(len<128){out.push(...bytes.slice(i,i+len+1));i+=len+1;}
            else{const value=bytes[i++];for(let j=0;j<257-len;j++)out.push(value);}}
          bytes=Buffer.from(out);
        }
      }
      return bytes.toString("latin1");
    }catch{return data.toString("latin1");}
  };
  const streams:PdfStream[]=[];
  const streamRe=/stream\r?\n([\s\S]*?)\r?\nendstream/g;let m:RegExpExecArray|null;
  while((m=streamRe.exec(raw))){
    const before=raw.slice(Math.max(0,m.index-1200),m.index);
    const dict=before.slice(before.lastIndexOf("<<"));
    const data=Buffer.from(m[1],"latin1");
    const objHead=[...before.matchAll(/(?:^|\n)(\d+)\s+\d+\s+obj\b/g)].pop();
    streams.push({dict,body:isNonTextStream(dict)?"":decodeStreamData(dict,data),id:objHead?Number(objHead[1]):undefined});
  }
  // Object map để nối đúng /Fxx -> font object -> /ToUnicode object. Gộp mọi
  // CMap vào một Map (bản cũ) làm font sau ghi đè font trước khi trùng mã
  // glyph — nguyên nhân chính text tiếng Việt lỗi dấu/ký tự dù PDF có text.
  const objects=new Map<number,{dict:string;stream?:string}>();
  for(const obj of raw.matchAll(/(?:^|\n)(\d+)\s+\d+\s+obj\b([\s\S]*?)\bendobj/g)){
    const body=obj[2],streamAt=body.search(/\bstream\r?\n/);
    let stream:string|undefined;
    if(streamAt>=0){
      const start=body.indexOf("\n",streamAt)+1,end=body.lastIndexOf("endstream");
      const data=Buffer.from(body.slice(start,end).replace(/\r?\n$/,""),"latin1");
      stream=isNonTextStream(body.slice(0,streamAt))?"":decodeStreamData(body.slice(0,streamAt),data);
    }
    objects.set(Number(obj[1]),{dict:streamAt>=0?body.slice(0,streamAt):body,stream});
  }
  // PDF 1.5+ nén font/encoding/ToUnicode references trong object stream;
  // không mở ObjStm thì extractor tưởng font không có ToUnicode và trả
  // mojibake dù file có đủ thông tin giải mã.
  for(const obj of [...objects.values()]){
    if(!/\/Type\s*\/ObjStm\b/.test(obj.dict)||!obj.stream)continue;
    const count=Number(obj.dict.match(/\/N\s+(\d+)/)?.[1]||0);
    const first=Number(obj.dict.match(/\/First\s+(\d+)/)?.[1]||0);
    if(!count||!first||first>obj.stream.length)continue;
    const header=obj.stream.slice(0,first).trim().split(/\s+/).map(Number);
    for(let i=0;i<count&&i*2+1<header.length;i++){
      const id=header[i*2],offset=header[i*2+1];
      const next=i+1<count?header[i*2+3]:obj.stream.length-first;
      if(!Number.isFinite(id)||!Number.isFinite(offset))continue;
      const body=obj.stream.slice(first+offset,first+next);
      if(!objects.has(id))objects.set(id,{dict:body});
    }
  }
  const unicodeFromHex=(hex:string)=>{
    const clean=hex.replace(/\s+/g,"");let text="";
    if(clean.length>=4&&clean.length%4===0){
      for(let i=0;i<clean.length;i+=4)text+=String.fromCharCode(parseInt(clean.slice(i,i+4),16));
    }else for(let i=0;i+1<clean.length;i+=2)text+=String.fromCharCode(parseInt(clean.slice(i,i+2),16));
    return text;
  };
  const parseCMap=(text:string)=>{
    const cmap=new Map<number,string>();
    for(const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for(const pair of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g))
        cmap.set(parseInt(pair[1],16),unicodeFromHex(pair[2]));
    for(const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)){
      for(const r of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/g)){
        const a=parseInt(r[1],16),targets=[...r[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map(x=>unicodeFromHex(x[1]));
        targets.forEach((dst,i)=>cmap.set(a+i,dst));
      }
      for(const r of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)){
        const a=parseInt(r[1],16),b=parseInt(r[2],16),dst=unicodeFromHex(r[3]);
        if(b-a>=0&&b-a<4000&&dst)for(let code=a;code<=b;code++)
          cmap.set(code,dst.slice(0,-1)+String.fromCharCode(dst.charCodeAt(dst.length-1)+code-a));
      }
    }
    return cmap;
  };
  const cmapsByObject=new Map<number,Map<number,string>>();
  const cmapCodeBytes=new Map<number,number>();
  for(const [id,obj] of objects)if(obj.stream&&/beginbf(?:char|range)/.test(obj.stream)){
    cmapsByObject.set(id,parseCMap(obj.stream));
    const codeHex=obj.stream.match(/begincodespacerange\s*<([0-9A-Fa-f]+)>/)?.[1]
      ||obj.stream.match(/beginbf(?:char|range)\s*<([0-9A-Fa-f]+)>/)?.[1]||"";
    cmapCodeBytes.set(id,codeHex.length>=4?2:1);
  }
  // Fallback chỉ dùng mã có ánh xạ duy nhất trên toàn PDF; mã mơ hồ không đoán.
  const uniqueCMap=new Map<number,string>(),ambiguous=new Set<number>();
  for(const cmap of cmapsByObject.values())for(const [code,text] of cmap){
    if(uniqueCMap.has(code)&&uniqueCMap.get(code)!==text)ambiguous.add(code);else uniqueCMap.set(code,text);
  }
  for(const code of ambiguous)uniqueCMap.delete(code);
  // Font-aware decoding: ToUnicode là chuẩn nhất; thiếu nó thì dùng
  // Encoding/Differences (glyph name), tên font legacy Việt Nam
  // (.VnTime/TCVN3, VISCII, VNI/BKHCM) và Type0 Identity-H. Bản cũ chỉ
  // WinAnsi nên font cũ trả "D©n téc t«n gi¸o" rồi overview trích rác.
  type PdfFont={cmap?:Map<number,string>;differences?:Map<number,string>;
    legacy?:"tcvn3"|"viscii"|"windows-1258";type0?:boolean};
  const glyphNameToUnicode=(name:string):string=>{
    const clean=name.replace(/^\//,"");
    const uni=clean.match(/^uni([0-9A-Fa-f]{4}(?:[0-9A-Fa-f]{4})*)$/);
    if(uni){let out="";for(let i=0;i<uni[1].length;i+=4)out+=String.fromCharCode(parseInt(uni[1].slice(i,i+4),16));return out;}
    const u=clean.match(/^u([0-9A-Fa-f]{4,6})$/);
    if(u)return String.fromCodePoint(parseInt(u[1],16));
    const named:Record<string,string>={space:" ",hyphen:"-",minus:"-",period:".",comma:",",colon:":",semicolon:";",
      question:"?",exclam:"!",parenleft:"(",parenright:")",bracketleft:"[",bracketright:"]",quoteleft:"“",quoteright:"”",
      quotedblleft:"“",quotedblright:"”",quotesingle:"'",quotedbl:'"',dcroat:"đ",Dcroat:"Đ",dbar:"đ",Dbar:"Đ",
      ohorn:"ơ",Ohorn:"Ơ",uhorn:"ư",Uhorn:"Ư",abreve:"ă",Abreve:"Ă",acircumflex:"â",Acircumflex:"Â",
      ecircumflex:"ê",Ecircumflex:"Ê",ocircumflex:"ô",Ocircumflex:"Ô"};
    if(named[clean])return named[clean];
    const base=clean.match(/^([A-Za-z])(.*)$/);if(!base)return "";
    let rest=base[2],marks="";
    const markNames:[string,string][]=[["circumflex","̂"],["breve","̆"],["horn","̛"],
      ["acute","́"],["grave","̀"],["hookabove","̉"],["tilde","̃"],["dotbelow","̣"],
      ["dieresis","̈"],["ring","̊"],["cedilla","̧"],["ogonek","̨"],["caron","̌"],["macron","̄"]];
    let progressed=true;
    while(rest&&progressed){progressed=false;
      for(const [label,mark] of markNames)if(rest.toLowerCase().startsWith(label)){
        marks+=mark;rest=rest.slice(label.length);progressed=true;break;
      }
    }
    return rest?"":(base[1]+marks).normalize("NFC");
  };
  const parseDifferences=(dict:string)=>{
    const map=new Map<number,string>();
    const block=dict.match(/\/Differences\s*\[([\s\S]*?)\]/)?.[1];if(!block)return map;
    let code=-1;
    for(const token of block.matchAll(/(\d+)|\/([A-Za-z0-9_.-]+)/g)){
      if(token[1]!==undefined)code=Number(token[1]);
      else if(code>=0){const text=glyphNameToUnicode(token[2]);if(text)map.set(code,text);code++;}
    }
    return map;
  };
  const fontInfoForObject=(fontId:number):PdfFont=>{
    const font=objects.get(fontId);if(!font)return {};
    const descendantId=Number(font.dict.match(/\/DescendantFonts\s*\[\s*(\d+)\s+\d+\s+R/)?.[1]||0);
    const descendant=descendantId?objects.get(descendantId):undefined;
    const dicts=[font.dict,descendant?.dict||""].join("\n");
    const toUnicode=font.dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
    const cmap=toUnicode?cmapsByObject.get(Number(toUnicode[1])):undefined;
    const baseFont=(dicts.match(/\/BaseFont\s*\/([^\s/<>\[\]()]+)/)?.[1]||"")
      .replace(/#([0-9A-Fa-f]{2})/g,(_m,h)=>String.fromCharCode(parseInt(h,16)))
      .replace(/^[A-Z]{6}\+/,"");
    const encodingRef=Number(dicts.match(/\/Encoding\s+(\d+)\s+\d+\s+R/)?.[1]||0);
    const encodingDict=encodingRef?objects.get(encodingRef)?.dict||"":"";
    const differences=parseDifferences(`${dicts}\n${encodingDict}`);
    const legacy=/(?:^|[._-])vn(?:time|arial|helvet|book|century|pala|garamond|symbol)|tcvn|abcviet|vietabc/i.test(baseFont)?"tcvn3"
      :/viscii/i.test(baseFont)?"viscii"
      :/vni|bkhcm|vietkey|vps/i.test(baseFont)?"windows-1258":undefined;
    return {cmap,differences:differences.size?differences:undefined,legacy,
      type0:/\/Subtype\s*\/Type0\b/.test(dicts)||/Identity-[HV]/.test(dicts)||Boolean(toUnicode&&cmapCodeBytes.get(Number(toUnicode[1]))===2)};
  };
  const fontInfos=new Map<string,PdfFont>();
  const resourceText=`${raw}\n${[...objects.values()].map(o=>o.dict).join("\n")}`;
  for(const match of resourceText.matchAll(/\/([A-Za-z][A-Za-z0-9_-]*)\s+(\d+)\s+\d+\s+R/g)){
    const obj=objects.get(Number(match[2]));
    if(obj&&/\/Type\s*\/Font\b|\/Subtype\s*\/(?:Type0|Type1|TrueType|CIDFontType[02]|MMType1)\b/.test(obj.dict))
      fontInfos.set(match[1],fontInfoForObject(Number(match[2])));
  }
  // Resource name (/F1, /F2...) chỉ có nghĩa trong từng trang: PDF slide
  // 44 trang dùng lại /F1 cho font khác nhau, map toàn cục "last wins" làm
  // ToUnicode của trang sau giải mã trang trước -> mojibake dù text layer
  // sạch (Dân tộc tôn giáo: pdftotext sạch, extractor cũ trả rác).
  const contentFontInfos=new Map<number,Map<string,PdfFont>>();
  for(const page of objects.values()){
    if(!/\/Type\s*\/Page\b/.test(page.dict))continue;
    const local=new Map<string,PdfFont>();
    for(const match of page.dict.matchAll(/\/([A-Za-z][A-Za-z0-9_-]*)\s+(\d+)\s+\d+\s+R/g)){
      const obj=objects.get(Number(match[2]));
      if(obj&&/\/Type\s*\/Font\b|\/Subtype\s*\/(?:Type0|Type1|TrueType|CIDFontType[02]|MMType1)\b/.test(obj.dict))
        local.set(match[1],fontInfoForObject(Number(match[2])));
    }
    if(!local.size)continue;
    const contents=page.dict.match(/\/Contents\s+(\[[^\]]*\]|\d+\s+\d+\s+R)/)?.[1]||"";
    for(const ref of contents.matchAll(/(\d+)\s+\d+\s+R/g))contentFontInfos.set(Number(ref[1]),local);
  }
  const winAnsi:Record<number,string>={0x80:"€",0x82:"‚",0x83:"ƒ",0x84:"„",0x85:"…",0x86:"†",0x87:"‡",0x88:"ˆ",0x89:"‰",0x8a:"Š",0x8b:"‹",0x8c:"Œ",0x8e:"Ž",0x91:"‘",0x92:"’",0x93:"“",0x94:"”",0x95:"•",0x96:"–",0x97:"—",0x98:"˜",0x99:"™",0x9a:"š",0x9b:"›",0x9c:"œ",0x9e:"ž",0x9f:"Ÿ"};
  const decodeBytes=(data:number[],font?:PdfFont)=>{
    const cmap=font?.cmap;
    // Type0 Identity-H thiếu ToUnicode: mã 2 byte thường là Unicode trực
    // tiếp. Chỉ dùng khi đa số cặp nằm vùng Latin/Việt Nam hợp lý; CID
    // subset tùy ý sẽ bị cổng đọc được loại, không đoán thành chữ Hán rác.
    if(font?.type0&&!cmap&&data.length>=4&&data.length%2===0){
      const pairs:number[]=[];for(let i=0;i<data.length;i+=2)pairs.push((data[i]<<8)|data[i+1]);
      const plausible=pairs.filter(code=>code===10||code===13||(code>=32&&code<=0x2fff)||(code>=0x1e00&&code<=0x1fff)||code>=0xff00).length;
      if(plausible/pairs.length>=0.85)return pairs.map(code=>String.fromCharCode(code)).join("");
    }
    if(font?.legacy&&!cmap&&!font.differences)return decodeVietnameseLegacyBytes(data,font.legacy);
    // Type0/Identity-H: mã glyph luôn 2 byte. Fallback 1 byte (bản cũ)
    // khớp nhầm nửa mã CID với cmap của font khác, biến "Dân" thành
    // "Tân", "tôn" thành "íôn" dù ToUnicode đúng. Font 1 byte cũng không
    // được ghép cặp byte literal thành mã CID.
    if(font?.type0){
      let out="";
      for(let i=0;i+1<data.length;i+=2){
        const code=(data[i]<<8)|data[i+1];
        out+=cmap?.get(code)||uniqueCMap.get(code)||" ";
      }
      return out;
    }
    let out="";
    for(let i=0;i<data.length;){
      if(cmap?.has(data[i])){out+=cmap.get(data[i]);i++;continue;}
      if(font?.differences?.has(data[i])){out+=font.differences.get(data[i]);i++;continue;}
      const code=data[i++];
      out+=winAnsi[code]||(code>=32&&code!==127?String.fromCharCode(code):" ");
    }
    return out;
  };
  const decodeHex=(hex:string,font?:PdfFont)=>{
    const clean=hex.replace(/\s+/g,""),data:number[]=[];
    for(let i=0;i+1<clean.length;i+=2)data.push(parseInt(clean.slice(i,i+2),16));
    return decodeBytes(data,font);
  };
  const literalBytes=(value:string)=>{
    const data:number[]=[];
    for(let i=0;i<value.length;i++){
      const ch=value[i];
      if(ch!=="\\"){data.push(ch.charCodeAt(0)&255);continue;}
      const next=value[++i]||"";
      if(/[0-7]/.test(next)){
        let oct=next;while(oct.length<3&&/[0-7]/.test(value[i+1]||""))oct+=value[++i];
        data.push(parseInt(oct,8)&255);
      }else if(next==="n"||next==="r"||next==="f")data.push(10);
      else if(next==="t")data.push(9);
      else if(next!=="\n"&&next!=="\r")data.push(next.charCodeAt(0)&255);
    }
    return data;
  };
  const normalize=(text:string)=>text.normalize("NFC")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd\ue000-\uf8ff]/g,"")
    .replace(/([A-Za-zÀ-ỹ])\s+([\u0300-\u036f])/g,"$1$2")
    .replace(/([.!?])([A-ZÀ-ỸĐ])/g,"$1 $2").replace(/\s+([,.;:!?%)\]])/g,"$1").replace(/([(\[])\s+/g,"$1")
    .replace(/[ \t]+/g," ").replace(/ ?\n ?/g,"\n").replace(/\n{3,}/g,"\n\n").trim();
  const out:string[]=[];let outChars=0;
  for(const {body:stream,id:streamId} of streams){
    const streamFonts=(streamId!==undefined&&contentFontInfos.get(streamId))||fontInfos;
    if(outChars>70000)break; // đủ cho index 45k, không quét toàn bộ PDF dài
    if(!/(Tj|TJ|Tf|BT)/.test(stream)||/beginbf(?:char|range)/.test(stream))continue;
    let font:PdfFont|undefined;let fontSize=12;
    const append=(text:string)=>{if(text){out.push(text);outChars+=text.length;}};
    const lineBreak=(paragraph=false)=>{
      const tail=out[out.length-1]||"";
      if(!out.length||tail.endsWith("\n\n"))return;
      out.push(paragraph?"\n\n":tail.endsWith("\n")?"":"\n");
    };
    const tokenRe=/\/([A-Za-z][A-Za-z0-9_-]*)\s+([\d.]+)\s+Tf|\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]]*)\]\s*TJ|<([0-9A-Fa-f\s]{2,})>\s*Tj|\bT\*|-?[\d.]+\s+(-?[\d.]+)\s+T[dD]\b|\bBT\b|\bET\b/g;
    for(const token of stream.matchAll(tokenRe)){
      const t=token[0];
      if(token[1]){font=streamFonts.get(token[1])||fontInfos.get(token[1]);fontSize=Number(token[2])||fontSize;continue;}
      if(t==="BT"||t==="T*"){lineBreak();continue;}
      if(t==="ET")continue; // block end is not a paragraph/page sentence break
      if(/\bT[dD]$/.test(t)){lineBreak(Math.abs(Number(token[4]||0))>fontSize*1.8);continue;}
      if(token[3]){append(decodeHex(token[3],font));continue;}
      if(t.trimEnd().endsWith("TJ")){
        const parts:string[]=[];
        for(const part of t.matchAll(/\((?:\\.|[^\\()])*\)|<([0-9A-Fa-f\s]{2,})>|(-?\d+(?:\.\d+)?)/g)){
          if(part[1])parts.push(decodeHex(part[1],font));
          else if(part[2]!==undefined){if(Number(part[2])<=-120)parts.push(" ");}
          else parts.push(decodeBytes(literalBytes(part[0].slice(1,-1)),font));
        }
        append(parts.join(""));continue;
      }
      const literal=t.match(/^\((?:\\.|[^\\()])*\)/);
      if(literal)append(decodeBytes(literalBytes(literal[0].slice(1,-1)),font));
    }
    lineBreak(); // page/stream break: single newline, sentence may continue
  }
  // Join visual lines/pages into paragraphs before caching: a PDF line is
  // not a sentence, and page numbers/running headers must not split one.
  const rebuilt=reconstructSourceText(normalize(out.join("")));
  if(rebuilt.length<=45000)return rebuilt;
  const cut=rebuilt.slice(0,45000);
  const lastEnd=Math.max(cut.lastIndexOf(". "),cut.lastIndexOf("! "),cut.lastIndexOf("? "));
  return lastEnd>40000?cut.slice(0,lastEnd+1):cut;
}
const substantiveLessonText=(text:string,title="")=>{
  // Phục hồi mã hóa cũ trước, rồi cổng đọc được: PDF font custom/scan
  // vẫn mojibake thì trả rỗng để diagnostic OCR required, không indexed
  // text rác rồi trích citation không đọc được (live Dân tộc tôn giáo).
  const repaired=repairVietnameseMojibake(String(text||""));
  const clean=repaired.replace(/\s+/g," ").trim();
  if(clean.length<80||!isReadableSourceText(repaired))return "";
  const folded=clean.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d");
  const titleFolded=String(title||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/\.pdf$/,"").trim();
  const withoutMeta=folded.replace(titleFolded,"").replace(/tai lieu bai giang dinh kem[^.]*\./g,"").replace(/[a-z0-9 _-]+\.pdf/g,"").trim();
  return withoutMeta.length>=60?repaired.trim():"";
};
const legacyCatalogCache=new Map<string,{at:number;text:string;row:any;diagnostic:string}>();
const legacyCatalogInFlight=new Map<string,{promise:Promise<{text:string;row:any;diagnostic:string;diagnostics?:AIDiagnostics}>;deadline:number}>();

// Index bền vững ở backend (AI_LESSON_TEXT_INDEX + CacheService chunk,
// TTL sheet 7 ngày): cache Map trong Netlify mất khi instance lạnh nên
// preload một instance, summary instance khác từng tải catalog/PDF lại
// từ số 0. Backend tự xác minh catalog khi put, client không ghi text giả.
async function durableDocumentIndexGet(event:NetlifyEvent,fileId:string,title:string,deadline:number){
  try{
    const out=await backendAction(event,{action:"ai_document_index_get",fileId,title},
      boundedTimeout(deadline,4_000,1_500),0,deadline,false);
    const content=out?.data?.content;
    const text=substantiveLessonText(String(content?.text||""),title);
    if(!out?.r.ok||out.data?.ok===false||!out.data?.indexed||!text)return null;
    return{text,row:{"tieu-de":String(content.title||title),title:String(content.title||title),
      source:String(content.source||"Tài liệu học tập"),versionLabel:String(content.versionLabel||"Hiện hành")},
      diagnostic:"legacy_durable_index_hit",checksum:String(content.checksum||content.sha256||""),updatedAt:String(content.updatedAt||"")};
  }catch{return null;}
}
async function durableDocumentIndexPut(event:NetlifyEvent,catalogUrl:string,fileId:string,title:string,
  result:{text:string;row:any;diagnostic:string},deadline:number){
  if(!result.text||!result.row)return;
  // Metadata Kho tri thức đi kèm index bền: backend lưu chunkCount/metadata
  // để biết tài liệu đã chia bao nhiêu đoạn mà không cần tải lại toàn văn.
  const knowledgeDoc=knowledgeDocument({id:`cds_material_${fileId}`,fileId,sourceKind:"legacy",
    title:String(result.row["tieu-de"]||result.row.title||title),status:"published",
    versionLabel:String(result.row.versionLabel||result.row.version||"Hiện hành"),
    source:String(result.row.source||result.row.nguon||result.row["chu-de"]||"Tài liệu học tập"),
    unit:result.row.unit||result.row.unitId,audience:result.row.audience,
    effectiveFrom:result.row.effectiveFrom,effectiveTo:result.row.effectiveTo,
    checksum:result.row.checksum||result.row.sha256,extractor:DOCUMENT_EXTRACTOR_VERSION});
  const chunkCount=chunkDocumentText(knowledgeDoc,result.text.slice(0,45000)).length;
  try{
    await backendAction(event,{action:"ai_document_index_put",catalogUrl,fileId,
      title:knowledgeDoc.title,text:result.text.slice(0,45000),
      source:knowledgeDoc.source,versionLabel:knowledgeDoc.version,
      metadata:{...knowledgeDoc,chunkCount},chunkCount},
      boundedTimeout(deadline,4_000,700),0,deadline,false);
  }catch{/* index bền là tối ưu; lỗi put không chặn câu trả lời đã grounded */}
}
async function legacyCatalogText(event:NetlifyEvent,ctx:any,fileId:string,title:string,deadline=Date.now()+aiDeadlineMs()):Promise<{text:string;row:any;diagnostic:string;diagnostics?:AIDiagnostics}>{
  const catalogUrl=process.env.CONTEXT==="deploy-preview"?String(process.env.CDS_PREVIEW_CATALOG_URL||""):String(process.env.VITE_LEARNING_API_URL||process.env.VITE_MATERIALS_API_URL||"");
  const startedAt=Date.now();
  if(!catalogUrl)return{text:"",row:null,diagnostic:"legacy_catalog_not_configured",diagnostics:{stage:"catalog_not_configured",timingsMs:{total:0},code:"legacy_catalog_not_configured",indexed:false}};
  const cacheKey=createHash("sha256").update(`${catalogUrl}\0${fileId}\0${String(title||"").trim().toLowerCase()}`).digest("hex");
  const cached=legacyCatalogCache.get(cacheKey);
  if(cached?.text&&Date.now()-cached.at<10*60_000)return {...cached,diagnostics:{stage:"memory_cache_hit",timingsMs:{total:Date.now()-startedAt},counts:{textChars:cached.text.length},code:cached.diagnostic,indexed:true}};
  const pending=legacyCatalogInFlight.get(cacheKey);
  // Lượt preload có deadline dài hơn: lượt hỏi sau join đúng promise đó.
  // Promise cũ đã hết ngân sách thì không bắt lượt mới chờ kết quả fail.
  if(pending&&pending.deadline>Date.now()+500)return pending.promise;
  const uncached=legacyCatalogTextUncached(catalogUrl,fileId,title,deadline);
  const blobIndex=blobGetJson(`document/${cacheKey}`).then((hit:any)=>{
    const text=substantiveLessonText(String(hit?.text||""),title);
    return text&&hit?.row&&Date.now()-Number(hit.at||0)<7*86400000
      ?{text,row:hit.row,diagnostic:"legacy_blob_index_hit",fromDurable:true}:null;
  });
  const durable=Promise.any([blobIndex,durableDocumentIndexGet(event,fileId,title,deadline)])
    .catch(()=>null);
  const raced=new Promise<any>(resolve=>{
    let pending=2;let settled=false;
    const done=(result:any)=>{if(settled)return;
      if(result?.text){settled=true;resolve(result);}
      else if(--pending===0){settled=true;resolve(result||{text:"",row:null,diagnostic:"legacy_catalog_timeout_or_network"});}};
    durable.then(hit=>done(hit?{...hit,fromDurable:true}:null)).catch(()=>done(null));
    uncached.then(result=>done({...result,fromDurable:false})).catch(()=>done(null));
  });
  // Lượt thua vẫn hoàn tất nền: uncached thắng thì ghi index bền; durable
  // thắng thì không chờ catalog/Drive nữa.
  const request=raced.then(async result=>{
    result.diagnostics=result.diagnostics||{stage:result.text?(result.fromDurable?"durable_index_hit":"catalog_drive_indexed"):"catalog_drive_failed",timingsMs:{total:Date.now()-startedAt},counts:{textChars:String(result.text||"").length},code:result.diagnostic,indexed:Boolean(result.text)};
    if(result.text){
      legacyCatalogCache.set(cacheKey,{at:Date.now(),...result});
      if(result.row)await Promise.all([
        blobSetJson(`document/${cacheKey}`,{at:Date.now(),text:result.text,row:result.row}),
        result.fromDurable?Promise.resolve():Promise.race([durableDocumentIndexPut(event,catalogUrl,fileId,title,result,Date.now()+2_000),sleepMs(1_500)])
      ]);
      if(legacyCatalogCache.size>30)legacyCatalogCache.delete(legacyCatalogCache.keys().next().value as string);
      return result;
    }
    // Catalog/Drive chập chờn: dùng text đã xác minh trước đó trong cùng
    // instance ấm thay vì biến overview thành AI unavailable.
    return cached?.text&&Date.now()-cached.at<60*60_000?cached:result;
  }).finally(()=>{if(legacyCatalogInFlight.get(cacheKey)?.promise===request)legacyCatalogInFlight.delete(cacheKey);});
  legacyCatalogInFlight.set(cacheKey,{promise:request,deadline});
  return request;
}
async function legacyCatalogTextUncached(catalogUrl:string,fileId:string,title:string,deadline=Date.now()+aiDeadlineMs()):Promise<{text:string;row:any;diagnostic:string;diagnostics?:AIDiagnostics}>{
  const startedAt=Date.now();const timingsMs:Record<string,number>={};const counts:Record<string,number>={};
  const diag=(stage:string,code:string,text=""):AIDiagnostics=>({stage,timingsMs:{...timingsMs,total:Date.now()-startedAt},counts:{...counts,textChars:text.length},code,indexed:Boolean(text)});
  const call=async(action:string,payload:any,capMs=8_000,retries=1,reserveMs=700)=>{
    const callStartedAt=Date.now();let lastError:unknown=null;
    for(let attempt=0;attempt<=retries;attempt++){
      // Retry phải trừ deadline tổng: bản cũ dùng lại timeout 4s cho lượt
      // hai nên catalog riêng đã ăn >8s, summary/review vượt client 20s.
      if(attempt>0&&remainingMs(deadline,reserveMs+500)<=0)break;
      try{
        const u=new URL(catalogUrl);u.searchParams.set("action",action);u.searchParams.set("payload",JSON.stringify(payload));
        const r=await fetch(u,{signal:AbortSignal.timeout(boundedTimeout(deadline,capMs,reserveMs))});const d:any=await r.json().catch(()=>null);
        if(r.status>=500||d?.ok===false||d?.success===false)throw new Error(action);
        timingsMs[action==="tailieu.danh-sach"?"catalogList":action==="materials.sections"?"catalogSections":"catalogSummary"]=Date.now()-callStartedAt;
        return d?.data??d;
      }catch(error){lastError=error;if(attempt<retries&&remainingMs(deadline,reserveMs+500)>0)await sleepMs(Math.min(300*(attempt+1),remainingMs(deadline,reserveMs)));}
    }
    throw lastError;
  };
  const collect=(value:any,depth=0):string[]=>{
    if(depth>4||value==null)return[];
    if(typeof value==="string")return[value];
    if(Array.isArray(value))return value.flatMap(x=>collect(x,depth+1));
    if(typeof value==="object"){
      const preferred=["content","text","summary","tomtat","answer","html","body","description","moTa"];
      const picked=preferred.flatMap(k=>k in value?collect(value[k],depth+1):[]);
      return picked.length?picked:Object.values(value).flatMap(x=>collect(x,depth+1));
    }
    return[];
  };
  try{
    // Sections/summary theo exact fileId chạy song song với danh sách xác
    // minh catalog; kết quả chỉ dùng khi row khớp file ở dưới. Trước đây
    // chờ danh sách xong mới gọi sections nên cộng dồn 2 lượt Apps Script.
    const firstClean=(promises:Promise<string>[])=>new Promise<string>(resolve=>{
      let pending=promises.length;if(!pending)resolve("");
      for(const promise of promises)promise.then(text=>{if(text)resolve(text);else if(--pending===0)resolve("");}).catch(()=>{if(--pending===0)resolve("");});
    });
    const catalogTextPromise=fileId?firstClean([
      call("materials.sections",{fileId},2_500,0,1_500).then(sections=>substantiveLessonText(collect(sections?.items??sections).join("\n"),title).slice(0,45000)).catch(()=> ""),
      call("ai.tom-tat",{fileId},2_500,0,1_500).then(summary=>substantiveLessonText(collect(summary).join("\n"),title).slice(0,45000)).catch(()=> "")
    ]):Promise.resolve("");
    // Drive exact fileId tải song song ngay từ đầu (chỉ dùng sau khi
    // catalog row khớp exact fileId ở dưới; row khác file thì bỏ bản
    // speculative). Trước đây Drive chỉ bắt đầu sau sections 2,5s +
    // danh sách 4-8s nên cộng dồn vượt deadline chat 18s.
    const downloadDrivePdf=async(driveFileId:string):Promise<{text:string;sawPdf:boolean}>=>{
      const pdfCacheKey=`legacy:${driveFileId}`;
      const hit=lessonPdfTextCache.get(pdfCacheKey)||"";
      if(hit)return{text:hit,sawPdf:true};
      let sawPdf=false;
      // Một lượt tải duy nhất, fallback tuần tự: tải song song hai bản
      // 5MB rồi trích xuất cả hai từng nhân đôi băng thông/CPU.
      const download=async(url:string)=>{
        const driveStartedAt=Date.now();
        const r=await fetch(url,{signal:AbortSignal.timeout(boundedTimeout(deadline,10_000,700)),redirect:"follow"});
        const declared=Number(r.headers.get("content-length")||0);
        if(!r.ok||declared>12_000_000)throw new Error("download_failed");
        const bytes=new Uint8Array(await r.arrayBuffer());
        timingsMs.driveDownload=(timingsMs.driveDownload||0)+Date.now()-driveStartedAt;counts.driveBytes=bytes.length;
        if(bytes.length>12_000_000||Buffer.from(bytes.slice(0,5)).toString("latin1")!=="%PDF-")throw new Error("not_pdf");
        sawPdf=true;
        const extractStartedAt=Date.now();
        const text=substantiveLessonText(extractPdfText(bytes),title);
        timingsMs.pdfExtract=Date.now()-extractStartedAt;
        if(!text)throw new Error("extract_empty");
        return text;
      };
      try{
        const text=await download(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`)
          .catch(()=>download(`https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveFileId)}`));
        lessonPdfTextCache.set(pdfCacheKey,text);
        if(lessonPdfTextCache.size>20)lessonPdfTextCache.delete(lessonPdfTextCache.keys().next().value as string);
        return{text,sawPdf:true};
      }catch{return{text:"",sawPdf};}
    };
    const speculativeDrivePromise=fileId?downloadDrivePdf(fileId):null;
    const catalogPromise=call("tailieu.danh-sach",{"tu-khoa":title||""},4_000,remainingMs(deadline,7_000)>0?1:0,2_000);
    catalogPromise.catch(()=>null);
    // Exact fileId: sections/summary của chính catalog là nguồn trực tiếp,
    // không bắt chờ danh sách xác minh (Apps Script chậm) mới dùng. Chỉ
    // nhận text sạch có khái niệm tiêu đề; rỗng/mojibake mới chờ danh
    // sách + Drive PDF + encoding repair, cuối cùng OCR-required rõ ràng.
    if(fileId&&title){
      const direct=await Promise.race([catalogTextPromise,sleepMs(Math.min(2_600,remainingMs(deadline,1_500))).then(()=> "")]);
      const fold=(v:string)=>v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d");
      const titleTokens=fold(title).split(/[^a-z0-9]+/).filter(w=>w.length>=3);
      if(direct&&titleTokens.some(w=>fold(direct).includes(w)))
        return{text:direct,row:{fileId,"tieu-de":title,title,source:"Tài liệu học tập",versionLabel:"Hiện hành"},diagnostic:"legacy_catalog_direct_indexed",diagnostics:diag("catalog_direct_indexed","legacy_catalog_direct_indexed",direct)};
    }
    const catalog=await catalogPromise;
    const rows=Array.isArray(catalog?.items)?catalog.items:Array.isArray(catalog)?catalog:[];
    const norm=(v:any)=>String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/\.pdf$/,"").trim();
    const row=rows.find((x:any)=>fileId&&String(x.fileId||x.fileID||x.id||x.ID||"")===fileId)
      ||rows.find((x:any)=>title&&norm(x["tieu-de"]||x.title||x.name)===norm(title));
    counts.catalogRows=rows.length;if(!row)return{text:"",row:null,diagnostic:"legacy_catalog_no_matching_file",diagnostics:diag("catalog_no_matching_file","legacy_catalog_no_matching_file")};
    const legacyFileId=String(row.fileId||row.fileID||row.id||row.ID||fileId);
    const cachedPdf=lessonPdfTextCache.get(`legacy:${legacyFileId}`)||"";
    if(cachedPdf)return{text:cachedPdf.slice(0,45000),row,diagnostic:"legacy_catalog_indexed",diagnostics:diag("pdf_memory_cache_hit","legacy_catalog_indexed",cachedPdf)};
    // Nếu row khớp theo tiêu đề nhưng fileId khác exact đã chọn, sections
    // speculative theo fileId cũ không được dùng; gọi lại đúng legacyFileId.
    const verifiedCatalogTextPromise=legacyFileId===fileId?catalogTextPromise:firstClean([
      call("materials.sections",{fileId:legacyFileId},2_500,0,1_500).then(sections=>substantiveLessonText(collect(sections?.items??sections).join("\n"),title).slice(0,45000)).catch(()=> ""),
      call("ai.tom-tat",{fileId:legacyFileId},2_500,0,1_500).then(summary=>substantiveLessonText(collect(summary).join("\n"),title).slice(0,45000)).catch(()=> "")
    ]);
    // Live đoàn kết: catalog khớp đúng file và viewer Drive hiện PDF 27
    // trang, nhưng sections/summary rỗng. Chỉ sau khi catalog xác minh
    // fileId thuộc danh mục học liệu mới tải PDF legacy từ Drive, kiểm
    // magic bytes/dung lượng rồi inflate text; không dùng metadata.
    const drivePromise=legacyFileId===fileId&&speculativeDrivePromise?speculativeDrivePromise:downloadDrivePdf(legacyFileId);
    const first=await Promise.race([
      verifiedCatalogTextPromise.then(text=>({kind:"catalog" as const,text})),
      drivePromise.then(result=>({kind:"drive" as const,...result}))
    ]);
    if(first.kind==="catalog"&&first.text)return{text:first.text,row,diagnostic:"legacy_catalog_indexed",diagnostics:diag("catalog_indexed","legacy_catalog_indexed",first.text)};
    const drive=first.kind==="drive"?first:await drivePromise;
    if(drive.text){
      // Drive có thể về trước nhưng text không dấu/kém hơn sections; cho
      // catalog một khoảng chờ ngắn để ưu tiên bản sạch, vẫn trong deadline.
      const catalogSoon=await Promise.race([verifiedCatalogTextPromise,sleepMs(Math.min(700,remainingMs(deadline,500))).then(()=> "")]);
      if(catalogSoon)return{text:catalogSoon,row,diagnostic:"legacy_catalog_indexed",diagnostics:diag("catalog_indexed","legacy_catalog_indexed",catalogSoon)};
      return{text:drive.text.slice(0,45000),row,diagnostic:"legacy_drive_pdf_indexed",diagnostics:diag("drive_pdf_indexed","legacy_drive_pdf_indexed",drive.text)};
    }
    const catalogText=await verifiedCatalogTextPromise;
    if(catalogText)return{text:catalogText,row,diagnostic:"legacy_catalog_indexed",diagnostics:diag("catalog_indexed","legacy_catalog_indexed",catalogText)};
    const code=drive.sawPdf?"legacy_drive_pdf_extract_empty_ocr_required":"legacy_drive_pdf_download_failed";return{text:"",row,diagnostic:code,diagnostics:diag(drive.sawPdf?"pdf_extract_empty":"drive_download_failed",code)};
  }catch{return{text:"",row:null,diagnostic:"legacy_catalog_timeout_or_network",diagnostics:diag("catalog_timeout_or_network","legacy_catalog_timeout_or_network")};}
}

// ===== Kho tài liệu: kiểm tra AI ngay khi tải lên + chỉ mục bền vững =====
export const DOCUMENT_EXTRACTOR_VERSION="doc-extractor-v2";
export type DocumentAIStatus="ready"|"partial"|"ocr_required"|"unreadable";
export function classifyDocumentText(rawText:string,fileExt=""){
  const text=repairVietnameseMojibake(String(rawText||"")).trim();
  const tokens=text.split(/\s+/).filter(Boolean);
  const readableTokens=tokens.filter(t=>/[A-Za-zÀ-ỹĐđ]/.test(t)&&!/�|Ã.|Æ.|â€|Ä‘|áº|á»/.test(t)).length;
  const readableRatio=tokens.length?Math.round((readableTokens/tokens.length)*1000)/1000:0;
  const ext=String(fileExt||"").toLowerCase().replace(/^\./,"");
  let status:DocumentAIStatus;
  const clean=isReadableSourceText(text);
  if(text.length>=500&&readableRatio>=0.85&&clean)status="ready";
  else if(text.length>=80&&readableRatio>=0.55&&clean)status="partial";
  else if(ext==="pdf")status="ocr_required";
  else status="unreadable";
  // Tỷ lệ hiển thị là tỷ lệ nội dung dùng được cho AI, không phải tỷ lệ
  // token có chữ: đoạn quá ngắn/mojibake không được hiện 100% rồi lại
  // kết luận Không đọc được/Cần OCR.
  const usableRatio=status==="ready"||status==="partial"?readableRatio:(text.length<80?0:Math.min(readableRatio,0.54));
  const labels={ready:"Đạt",partial:"Đọc một phần",ocr_required:"Cần OCR",unreadable:"Không đọc được"};
  const messages={ready:"AI đọc được nội dung tài liệu.",partial:"AI đọc được một phần; cán bộ cần rà soát trước khi phát hành.",ocr_required:"Tài liệu chưa có lớp chữ đọc được; cần OCR hoặc bản có chữ.",unreadable:"Chưa đọc được nội dung; hãy thay file chuẩn Word/PDF/PowerPoint có chữ."};
  return{status,label:labels[status],message:messages[status],text,textChars:text.length,readableRatio:usableRatio};
}
function unzipEntries(bytes:Uint8Array){
  const buf=Buffer.from(bytes);const out=new Map<string,Buffer>();
  let eocd=-1;for(let i=buf.length-22;i>=Math.max(0,buf.length-66000);i--){if(buf.readUInt32LE(i)===0x06054b50){eocd=i;break;}}
  if(eocd<0)return out;let off=buf.readUInt32LE(eocd+16);const count=buf.readUInt16LE(eocd+10);
  for(let n=0;n<count&&off+46<=buf.length;n++){
    if(buf.readUInt32LE(off)!==0x02014b50)break;
    const method=buf.readUInt16LE(off+10),compSize=buf.readUInt32LE(off+20),nameLen=buf.readUInt16LE(off+28),extraLen=buf.readUInt16LE(off+30),commentLen=buf.readUInt16LE(off+32),localOff=buf.readUInt32LE(off+42);
    const name=buf.subarray(off+46,off+46+nameLen).toString("utf8");
    if(localOff+30<=buf.length&&buf.readUInt32LE(localOff)===0x04034b50){
      const ln=buf.readUInt16LE(localOff+26),le=buf.readUInt16LE(localOff+28),start=localOff+30+ln+le;
      const comp=buf.subarray(start,start+compSize);
      try{out.set(name,method===0?Buffer.from(comp):method===8?inflateRawSync(comp):Buffer.alloc(0));}catch{}
    }
    off+=46+nameLen+extraLen+commentLen;
  }return out;
}
const xmlText=(xml:string)=>xml.replace(/<a:br\s*\/?>/g,"\n").replace(/<\/(?:w:p|a:p|w:tr)>/g,"\n").replace(/<[^>]+>/g," ")
  .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,"&")
  .replace(/[ \t]+/g," ").replace(/\n\s+/g,"\n").trim();
export function extractOfficeText(bytes:Uint8Array,fileExt=""){
  const ext=String(fileExt||"").toLowerCase().replace(/^\./,"");
  if(ext==="docx"||ext==="pptx"){
    const entries=unzipEntries(bytes);
    const slideNo=(n:string)=>Number(n.match(/slide(\d+)\.xml$/)?.[1]||0);
    const names=[...entries.keys()].filter(n=>ext==="docx"?/^word\/(document|header\d*|footer\d*)\.xml$/.test(n):/^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/.test(n))
      .sort((a,b)=>ext==="pptx"?slideNo(a)-slideNo(b)||a.localeCompare(b):a.localeCompare(b));
    // Marker "Slide N" để Kho tri thức giữ đúng số slide cho citation;
    // chunkDocumentText tiêu thụ marker, không đưa vào câu trích.
    const parts=names.map(n=>{const body=xmlText(entries.get(n)!.toString("utf8"));
      return body&&ext==="pptx"&&n.includes("/slides/")?`Slide ${slideNo(n)}\n${body}`:body;}).filter(Boolean);
    return{text:parts.join("\n\n").slice(0,45000),pageCount:ext==="pptx"?names.filter(n=>n.includes("/slides/")).length:undefined};
  }
  if(ext==="doc"||ext==="ppt"){
    const buf=Buffer.from(bytes);const runs:string[]=[];
    for(const m of buf.toString("utf16le").matchAll(/[\u0020-\u024F\u1E00-\u1EFF]{4,}/g))runs.push(m[0]);
    return{text:repairVietnameseMojibake(runs.join("\n")).slice(0,45000),pageCount:undefined};
  }
  return{text:"",pageCount:undefined};
}
const documentIndexKey=(fileId:string,checksum:string)=>"document-index/"+createHash("sha256").update(`${fileId}\0${checksum}\0${DOCUMENT_EXTRACTOR_VERSION}`).digest("hex");
const documentLatestKey=(fileId:string)=>"document-latest/"+createHash("sha256").update(`${fileId}\0${DOCUMENT_EXTRACTOR_VERSION}`).digest("hex");
async function documentCheckOne(event:NetlifyEvent,input:any,deadline:number,includeText=false){
  const fileId=String(input.fileId||"").trim(),title=String(input.title||input.fileName||"Tài liệu").trim();
  const sourceKind=input.sourceKind==="legacy"?"legacy":input.sourceKind==="library"?"library":"lesson";
  let checksum=String(input.fileSha256||input.checksum||"").trim().toLowerCase();
  if(!fileId)throw new Error("Thiếu tài liệu cần kiểm tra.");
  if(checksum&&input.force!==true){
    const hit=await blobGetJson(documentIndexKey(fileId,checksum),1_500);
    if(hit?.extractorVersion===DOCUMENT_EXTRACTOR_VERSION&&hit?.checksum===checksum&&hit?.status
      &&Array.isArray(hit.chunks)&&typeof hit.chunkCount==="number"){
      const {text,chunks,...rest}=hit;return{...rest,fileId,title,sourceKind,...(includeText?{text:String(text||"").slice(0,45000)}:{})};
    }
  }
  let text="",pageCount:number|undefined,fileExt=String(input.fileExt||"").toLowerCase().replace(/^\./,"");
  if(sourceKind==="legacy"){
    const legacy=await legacyCatalogText(event,{},fileId,title,deadline);text=legacy.text||"";fileExt=fileExt||"pdf";
    if(!checksum)checksum=createHash("sha256").update(text||fileId).digest("hex");
  }else{
    const out=await backendAction(event,{action:"lesson_file_download",fileId},boundedTimeout(deadline,12_000,700),0,deadline,false);
    const encoded=String(out?.data?.file?.dataBase64||"");
    if(!out?.r.ok||out.data?.ok===false||!encoded)throw new Error(String(out?.data?.error||"Chưa tải được file để kiểm tra AI."));
    const bytes=Buffer.from(encoded,"base64");
    checksum=createHash("sha256").update(bytes).digest("hex");
    fileExt=String(out.data.file.fileExt||fileExt||"").toLowerCase();
    if(bytes.subarray(0,5).toString("latin1")==="%PDF-"){
      text=extractPdfText(bytes);pageCount=(bytes.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length||undefined;fileExt="pdf";
    }else{const office=extractOfficeText(bytes,fileExt);text=office.text;pageCount=office.pageCount;}
  }
  const classified=classifyDocumentText(text,fileExt);
  // Kho tri thức: chia đoạn ngay khi kiểm tra/index, lưu chunks+metadata
  // vào Blobs để lượt hỏi AI chỉ truy xuất 3-5 đoạn liên quan. Tài liệu
  // chưa đọc được (ocr_required/unreadable) không tạo đoạn rác.
  const knowledgeDoc=knowledgeDocument({id:String(input.recordId||(sourceKind==="legacy"?`cds_material_${fileId}`:fileId)),
    fileId,title,sourceKind,status:classified.status,checksum,extractor:DOCUMENT_EXTRACTOR_VERSION,
    versionLabel:String(input.versionLabel||"Hiện hành"),unit:input.unit||input.unitId||input.unitName||input.knowledgeUnit,
    audience:input.audience||input.knowledgeAudience,effectiveFrom:input.effectiveFrom,effectiveTo:input.effectiveTo,
    source:String(input.source||"Tài liệu học tập"),topicId:input.topicId});
  const chunks:KnowledgeChunk[]=(classified.status==="ready"||classified.status==="partial")
    ?chunkDocumentText(knowledgeDoc,classified.text.slice(0,45000)):[];
  const metadata={...knowledgeDoc,chunkCount:chunks.length};
  const result:any={fileId,title,sourceKind,fileExt,status:classified.status,label:classified.label,message:classified.message,
    textChars:classified.textChars,readableRatio:classified.readableRatio,pageCount,checksum,
    extractorVersion:DOCUMENT_EXTRACTOR_VERSION,preview:classified.text.slice(0,1200),indexedAt:new Date().toISOString(),
    chunkCount:chunks.length,metadata};
  const stored={...result,text:classified.text.slice(0,45000),chunks};
  await Promise.all([blobSetJson(documentIndexKey(fileId,checksum),stored,2_000),blobSetJson(documentLatestKey(fileId),stored,2_000)]);
  // Chỉ mục backend bền vững (sheet) cho ready/partial; lỗi ghi không đổi kết quả kiểm tra.
  if(classified.text.length>=80){
    try{
      const catalogUrl=process.env.CONTEXT==="deploy-preview"?String(process.env.CDS_PREVIEW_CATALOG_URL||""):String(process.env.VITE_LEARNING_API_URL||process.env.VITE_MATERIALS_API_URL||"");
      await backendAction(event,{action:"ai_document_index_put",catalogUrl,fileId,title,recordId:String(input.recordId||""),
        sourceKind,status:classified.status,checksum,extractorVersion:DOCUMENT_EXTRACTOR_VERSION,fileExt,
        text:classified.text.slice(0,45000),source:"Tài liệu học tập",versionLabel:String(input.versionLabel||"Hiện hành"),
        metadata,chunkCount:chunks.length,unit:metadata.unit,audience:metadata.audience,effectiveFrom:metadata.effectiveFrom,effectiveTo:metadata.effectiveTo},
        boundedTimeout(deadline,5_000,500),0,deadline,false);
    }catch{}
  }
  return includeText?{...result,text:classified.text.slice(0,45000)}:result;
}
async function documentStoredStatus(event:NetlifyEvent,input:any,deadline:number){
  const fileId=String(input.fileId||"").trim(),title=String(input.title||input.fileName||"Tài liệu").trim();
  const sourceKind=input.sourceKind==="legacy"?"legacy":input.sourceKind==="library"?"library":"lesson";
  const hit=await blobGetJson(documentLatestKey(fileId),1_500);
  if(hit?.extractorVersion===DOCUMENT_EXTRACTOR_VERSION&&hit?.status){
    const {text,chunks,...rest}=hit;
    const chunkCount=typeof hit.chunkCount==="number"?hit.chunkCount:Array.isArray(chunks)?chunks.length:0;
    return{...rest,fileId,title,sourceKind,chunkCount,
      metadata:hit.metadata||{id:String(input.recordId||fileId),fileId,title,sourceKind,status:hit.status,
        checksum:String(hit.checksum||""),extractor:DOCUMENT_EXTRACTOR_VERSION,chunkCount}};}
  try{
    const out=await durableDocumentIndexGet(event,fileId,title,deadline);
    if(out?.text){const c=classifyDocumentText(out.text,String(input.fileExt||"pdf"));
      const knowledgeDoc=knowledgeDocument({id:String(input.recordId||(sourceKind==="legacy"?`cds_material_${fileId}`:fileId)),
        fileId,title,sourceKind,status:c.status,checksum:String(out.checksum||input.fileSha256||""),
        extractor:DOCUMENT_EXTRACTOR_VERSION,versionLabel:String(input.versionLabel||"Hiện hành")});
      const chunkCount=(c.status==="ready"||c.status==="partial")?chunkDocumentText(knowledgeDoc,c.text).length:0;
      return{fileId,title,sourceKind,fileExt:String(input.fileExt||"pdf"),status:c.status,label:c.label,message:c.message,
        textChars:c.textChars,readableRatio:c.readableRatio,checksum:knowledgeDoc.checksum,
        extractorVersion:DOCUMENT_EXTRACTOR_VERSION,preview:c.text.slice(0,1200),indexedAt:String(out.updatedAt||""),
        chunkCount,metadata:{...knowledgeDoc,chunkCount}};}
  }catch{}
  return null;
}
async function handleDocumentLibraryRequest(event:NetlifyEvent,pathname:string,body:any){
  const deadline=Date.now()+25_000;
  const verified=await fetchVerifiedAIContext(event,{},deadline);
  if(verified.status==="unauthorized")return aiError(401,"AI_UNAUTHORIZED","Chưa xác minh được phiên đăng nhập.");
  if(verified.status!=="ok")return aiError(502,"AI_CONTEXT_UNAVAILABLE","Máy chủ học tập tạm thời chưa xác minh được phiên.",{retryable:true});
  const role=String(verified.data.actorRole||verified.data.role||"").toLowerCase();
  if(!["admin","leader","political_officer","instructor"].includes(role))
    return aiError(403,"DOCUMENT_LIBRARY_FORBIDDEN","Chỉ giáo viên/cán bộ quản lý mới kiểm tra kho tài liệu.");
  try{
    if(pathname==="/api/ai/catalog-audit"||pathname==="/api/ai/document-status"){
      // Lô nhỏ + song song có giới hạn + deadline từng tài liệu: một file
      // chậm/hỏng trả trạng thái riêng, không làm mất cả lô/banner lỗi.
      const items=(Array.isArray(body.items)?body.items:[]).slice(0,5);const results:any[]=new Array(items.length);
      let cursor=0;
      const worker=async()=>{while(cursor<items.length){const i=cursor++;const item=items[i];
        try{
          const work=pathname==="/api/ai/document-status"
            ?documentStoredStatus(event,{...item,sourceKind:item.sourceKind||"legacy"},Date.now()+8_000)
            :documentCheckOne(event,{...item,sourceKind:item.sourceKind||"legacy"},Date.now()+12_000);
          results[i]=await Promise.race([work,new Promise((_,rej)=>setTimeout(()=>rej(new Error("Tài liệu kiểm tra quá lâu; hãy kiểm tra lại riêng tài liệu này.")),pathname==="/api/ai/document-status"?8_000:12_000))]);
        }catch(e:any){results[i]={fileId:String(item.fileId||""),title:String(item.title||"Tài liệu"),sourceKind:item.sourceKind||"legacy",status:item.fileExt==="pdf"||item.sourceKind==="legacy"?"ocr_required":"unreadable",label:item.fileExt==="pdf"||item.sourceKind==="legacy"?"Cần OCR":"Không đọc được",message:String(e?.message||"Chưa kiểm tra được tài liệu."),textChars:0,readableRatio:0,checksum:"",extractorVersion:DOCUMENT_EXTRACTOR_VERSION,preview:"",indexedAt:new Date().toISOString()};}
      }};
      await Promise.all([worker(),worker(),worker()]);
      const found=results.filter(Boolean);
      const counts={ready:0,partial:0,ocr_required:0,unreadable:0};found.forEach(r=>counts[r.status as DocumentAIStatus]++);
      return jsonResponse(200,{ok:true,data:{items:found,counts,extractorVersion:DOCUMENT_EXTRACTOR_VERSION}});
    }
    const includeText=pathname==="/api/ai/document-text";
    const data=await documentCheckOne(event,{...body,force:pathname==="/api/ai/document-index"?true:body.force},deadline,includeText);
    return jsonResponse(200,{ok:true,data});
  }catch(e:any){return aiError(400,"DOCUMENT_CHECK_FAILED",String(e?.message||"Chưa kiểm tra được tài liệu."),{retryable:true});}
}

async function enrichLessonFileContent(event:NetlifyEvent,records:any[],ctx:any,deadline=Date.now()+aiDeadlineMs()){
  lastLessonContentDiagnostic="not_attempted";
  const titleNorm=(v:any)=>String(v||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").trim();
  // Tài liệu người học chọn là legacy cds_material_<fileId>: exact file đó
  // thắng lesson record trùng tiêu đề. Trước đây code enrich record trùng
  // tiêu đề, sections legacy rỗng rồi dừng, không hề tải PDF đang xem.
  const selectedFileId=String(ctx.fileId||String(ctx.recordId||"").replace(/^cds_material_/,"")).trim();
  if(String(ctx.recordId||"").startsWith("cds_material_")&&selectedFileId){
    const legacy=await legacyCatalogText(event,ctx,selectedFileId,String(ctx.lessonTitle||ctx.topicTitle||""),deadline);
    lastLessonContentDiagnostic=legacy.diagnostic;
    if(legacy.diagnostics)lastAIDiagnostics=legacy.diagnostics;
    if(legacy.text&&legacy.row){
      return [...records,{id:String(ctx.recordId),type:"lesson",status:"published",payload:{
        title:String(legacy.row["tieu-de"]||legacy.row.title||ctx.lessonTitle||"Tài liệu học tập"),
        topicId:String(ctx.topicId||ctx.recordId),source:String(legacy.row.source||legacy.row.nguon||legacy.row["chu-de"]||ctx.source||"Tài liệu học tập"),
        versionLabel:String(legacy.row.versionLabel||legacy.row.version||ctx.versionLabel||"Hiện hành"),fileId:selectedFileId,content:legacy.text,contentExtracted:true}}];
    }
  }
  const scoped=records.filter((r:any)=>["lesson","library"].includes(r?.type)&&r?.status==="published"&&r?.payload?.fileId
    &&String(r.payload.content||"").trim().length<30
    &&(!ctx.recordId&&!ctx.fileId&&!ctx.lessonTitle
      ||String(r.id)===String(ctx.recordId||"")
      ||String(r.payload.fileId)===String(ctx.fileId||"")
      ||titleNorm(r.payload.title)===titleNorm(ctx.lessonTitle||ctx.topicTitle))).slice(0,ctx.recordId||ctx.fileId?1:2);
  if(scoped.length){
    for(const r of scoped){
      const title=String(r.payload.title||ctx.lessonTitle||"");
      try{
        const out=await backendAction(event,{action:"ai_lesson_content",recordId:r.id,fileId:r.payload.fileId},boundedTimeout(deadline,4_000,1_500),0);
        const text=substantiveLessonText(String(out?.data?.content?.text||""),title);
        lastLessonContentDiagnostic=String(out?.data?.content?.status||out?.data?.code||(out?.r.ok?"empty_response":"backend_http_error")).slice(0,80);
        if(out?.r.ok&&out.data?.ok!==false&&text){
          r.payload={...r.payload,content:text,contentExtracted:true,
            contentSha256:String(out.data.content.sha256||r.payload.fileSha256||"")};
          lastLessonContentDiagnostic="indexed";continue;
        }
      }catch{lastLessonContentDiagnostic="backend_timeout_or_network";}
      // Backend Apps Script không inflate PDF: tải file đã xác thực quyền và
      // trích xuất tại Netlify. Cache theo fileId+sha trong instance ấm.
      // Không tin fileExt/fileName (live có thể thiếu/lệch): luôn thử tải
      // file hiện hành đã xác thực quyền và sniff magic bytes %PDF-.
      {
        const cacheKey=`${r.payload.fileId}:${r.payload.fileSha256||""}`;
        let text=lessonPdfTextCache.get(cacheKey)||"";
        if(!text){
          try{
            const out=await backendAction(event,{action:"lesson_file_download",fileId:r.payload.fileId},boundedTimeout(deadline,6_000,700),0);
            const encoded=String(out?.data?.file?.dataBase64||"");
            if(out?.r.ok&&out.data?.ok!==false&&encoded){
              const bytes=Buffer.from(encoded,"base64");
              if(bytes.slice(0,5).toString("latin1")==="%PDF-")text=substantiveLessonText(extractPdfText(bytes),title);
              else lastLessonContentDiagnostic="lesson_file_not_pdf";
              if(text){lessonPdfTextCache.set(cacheKey,text);if(lessonPdfTextCache.size>20)lessonPdfTextCache.delete(lessonPdfTextCache.keys().next().value as string);}
            }else lastLessonContentDiagnostic=String(out?.data?.code||"lesson_file_download_failed").slice(0,80);
          }catch{lastLessonContentDiagnostic="lesson_file_download_timeout";}
        }
        if(text){
          r.payload={...r.payload,content:text,contentExtracted:true};
          lastLessonContentDiagnostic="pdf_inflated_indexed";continue;
        }
        if(lastLessonContentDiagnostic==="extract_empty")lastLessonContentDiagnostic="pdf_extract_empty_ocr_required";
      }
      const legacy=await legacyCatalogText(event,ctx,String(ctx.fileId||r.payload.fileId||""),title,deadline);
      if(legacy.text){
        r.payload={...r.payload,content:legacy.text,contentExtracted:true};
        lastLessonContentDiagnostic=legacy.diagnostic;
      }else if(lastLessonContentDiagnostic==="not_attempted"||lastLessonContentDiagnostic==="extract_empty")lastLessonContentDiagnostic=legacy.diagnostic;
      else lastLessonContentDiagnostic=`${lastLessonContentDiagnostic}+${legacy.diagnostic}`.slice(0,120);
    }
    return records;
  }
  const fileId=String(ctx.fileId||String(ctx.recordId||"").replace(/^cds_material_/,"")).trim();
  if(fileId||ctx.lessonTitle){
    const legacy=await legacyCatalogText(event,ctx,fileId,String(ctx.lessonTitle||ctx.topicTitle||""),deadline);
    lastLessonContentDiagnostic=legacy.diagnostic;
    if(legacy.text&&legacy.row){
      return [...records,{id:String(ctx.recordId||`cds_material_${fileId}`),type:"lesson",status:"published",payload:{
        title:String(legacy.row["tieu-de"]||legacy.row.title||ctx.lessonTitle||"Tài liệu học tập"),
        topicId:String(ctx.topicId||`cds_material_${fileId}`),source:String(legacy.row.source||legacy.row.nguon||legacy.row["chu-de"]||ctx.source||"Tài liệu học tập"),
        versionLabel:String(legacy.row.versionLabel||legacy.row.version||ctx.versionLabel||"Hiện hành"),fileId,content:legacy.text,contentExtracted:true}}];
    }
  }else lastLessonContentDiagnostic="no_matching_published_lesson_file";
  return records;
}
function friendlyLessonContentWarning(){
  // Diagnostic nội bộ (vd legacy_drive_pdf_indexed = đã đọc được PDF)
  // không bao giờ hiện cho người học. Chỉ một câu thân thiện khi thật sự
  // chưa trích được nội dung; thành công thì warnings rỗng.
  const d=String(lastLessonContentDiagnostic||"");
  if(!d||d==="not_attempted"||d.endsWith("_indexed")||d==="indexed"||d==="pdf_inflated_indexed")return [];
  if(/ocr_required|extract_empty/.test(d))return ["Tài liệu dạng ảnh quét hoặc font mã hóa cũ chưa đọc được chữ tự động; đồng chí mở tài liệu gốc để đối chiếu hoặc báo cán bộ giảng dạy bổ sung bản có chữ."];
  if(/timeout|network|download_failed|backend/.test(d))return ["Chưa tải được nội dung tài liệu lúc này; đồng chí thử lại sau ít phút."];
  return ["Chưa đọc được nội dung tài liệu đã chọn; đồng chí đối chiếu tài liệu gốc hoặc báo cán bộ giảng dạy."];
}
function approvedSourcesFromRecords(records:any[],question:string,ctx:any){
  const allowTestSources=isVerifiedTestBackendUrl(aiBackendUrl());
  const found=retrieveApprovedSources(aiRetrievalQuery(question,ctx),records,3,aiScopeForContext(ctx),{allowTestSources});
  const documents=relevantSourcesForContext(found,ctx,question);
  if(!documents.length){lastKnowledgeCounts={knowledgeChunks:0,retrievedChunks:0,tokenEstimate:0};return documents;}
  // Kho tri thức: tài liệu đã duyệt được chia đoạn và chỉ 3-5 đoạn liên
  // quan nhất đi tiếp vào deterministic/preset/prompt, không gửi cả file.
  // Tóm tắt/Ôn tập/tổng quan lấy đoạn bao phủ đa dạng đầu-giữa-cuối; câu
  // hỏi cụ thể lấy đoạn khớp câu hỏi. Câu tra cứu chung không qua đây:
  // đường general giữ nguyên, không truy xuất, không citation.
  const presetCoverage=(ctx.task==="summary"||ctx.task==="review")&&ctx.taskOrigin==="preset"
    ||isSelectedDocumentQuestion(question,ctx);
  const chunksBySource=documents.map(source=>chunkDocumentText(knowledgeDocument({
    id:source.documentId||source.id,fileId:source.fileId,title:source.title,
    sourceKind:source.sourceKind||(String(source.id).startsWith("cds_material_")?"legacy":source.type==="library"?"library":"lesson"),
    status:source.status,versionLabel:source.versionLabel,source:source.source,topicId:source.topicId,
    effectiveFrom:source.effectiveFrom,effectiveTo:source.effectiveTo,
    unit:source.unit,audience:source.audience,checksum:source.checksum,extractor:source.extractor,
  }),source.text));
  const allChunks=chunksBySource.flat();
  const retrieveOptions={limit:5,unit:ctx.unit||undefined,audience:ctx.audience||undefined};
  let retrieved=retrieveKnowledgeChunks(aiRetrievalQuery(question,ctx),allChunks,
    {...retrieveOptions,mode:presetCoverage?"coverage":"relevant"} as const);
  if(!retrieved.length&&!presetCoverage){
    // Tài liệu đã chọn nhưng câu hỏi không trùng từ khóa đoạn nào (vd hỏi
    // vòng): lấy đoạn bao phủ để deterministic/preset vẫn có căn cứ thật,
    // vẫn qua cùng bộ lọc hiệu lực/quyền/trạng thái, không nới quyền.
    retrieved=retrieveKnowledgeChunks(aiRetrievalQuery(question,ctx),allChunks,
      {...retrieveOptions,mode:"coverage"} as const);
  }
  lastKnowledgeCounts={knowledgeChunks:allChunks.length,retrievedChunks:retrieved.length,
    tokenEstimate:estimateChunksTokens(retrieved)};
  if(!retrieved.length)return [];
  const sourceByDocument=new Map(documents.map((source,i)=>[chunksBySource[i][0]?.documentId||source.id,source]));
  return retrieved.map((chunk):ApprovedSource=>{
    const source=sourceByDocument.get(chunk.documentId)||documents[0];
    return {...source,text:chunk.text,chunkId:chunk.id,documentId:chunk.documentId,
      sourceKind:chunk.sourceKind,page:chunk.page,slide:chunk.slide,
      section:chunk.section,heading:chunk.heading,version:chunk.version,
      effectiveFrom:chunk.effectiveFrom,effectiveTo:chunk.effectiveTo,
      unit:chunk.unit,audience:chunk.audience,checksum:chunk.checksum,extractor:chunk.extractor};
  });
}
async function handleAIRequest(event: NetlifyEvent, pathname: string): Promise<FunctionResponse> {
  if (pathname === "/api/ai/status") {
    if (event.httpMethod !== "GET") return aiError(405, "AI_METHOD_NOT_ALLOWED", "Phương thức không được hỗ trợ.");
    return jsonResponse(200, {...getAIStatus(),backendConfigured:Boolean(aiBackendUrl()),contextVerification:aiBackendUrl()?"configured":"not_configured",verifiedCacheMs:15_000,durableDocumentIndex:true,durableBlobCache:true,verifiedContextVersion:"minimal-v3+blobs",deadlineMs:aiDeadlineMs()});
  }

  if (!["/api/ai/chat","/api/ai/chat/message","/api/ai/preload","/api/ai/document-check","/api/ai/document-index","/api/ai/document-text","/api/ai/catalog-audit","/api/ai/document-status"].includes(pathname)) {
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
  if(pathname.startsWith("/api/ai/document-")||pathname==="/api/ai/catalog-audit"||pathname==="/api/ai/document-status")return handleDocumentLibraryRequest(event,pathname,body);
  if(pathname==="/api/ai/preload"){
    // Chọn tài liệu là preload/index ngay trong lúc người học đọc tiêu đề/
    // gõ câu hỏi; lượt overview/summary/review sau join in-flight hoặc hit
    // cache thay vì bắt đầu catalog+Drive từ số 0 rồi timeout >20s.
    const preloadDeadline=Date.now()+25_000;
    const preloadCtx={recordId:String(body.recordId||""),fileId:String(body.fileId||""),lessonTitle:String(body.title||body.lessonTitle||""),topicId:String(body.topicId||body.recordId||""),versionLabel:String(body.versionLabel||""),source:String(body.source||""),wrongAnswers:[]};
    const preloadStartedAt=Date.now();lastAIDiagnostics={stage:"preload_started",timingsMs:{}};
    if(!preloadCtx.fileId&&!preloadCtx.recordId)return jsonResponse(200,{ok:true,indexed:false,diagnostics:{stage:"preload_no_file",timingsMs:{total:0},indexed:false}});
    // Verified và index chạy song song: bản cũ chờ verified xong mới bắt
    // đầu catalog/Drive nên verified timeout là preload không index được
    // gì, summary sau lại bắt đầu từ số 0. Kết quả index chỉ báo dùng
    // được khi phiên/kỳ kiểm tra xác minh ok; ghi index bền vẫn cần actor
    // hợp lệ ở backend put.
    const verifiedStartedAt=Date.now();
    const [verifiedResult,records]=await Promise.all([
      fetchVerifiedAIContext(event,{},preloadDeadline),
      (async()=>{
        // Làm ấm đúng bản ghi đã duyệt + nội dung file ngay khi chọn tài
        // liệu; Tóm tắt/Ôn tập sau đó hit cache thay vì chờ
        // quality_records_list toàn bảng trong deadline câu hỏi.
        const approved=await fetchQualityRecords(event,preloadDeadline,preloadCtx).catch(()=>null);
        return enrichLessonFileContent(event,approved||[],preloadCtx,preloadDeadline).catch(()=>approved||[] as any[]);
      })()
    ]);
    const indexed=records.some((record:any)=>String(record?.payload?.content||"").trim().length>=80);
    const diagnostics:AIDiagnostics={stage:verifiedResult.status!=="ok"?"preload_verified_"+verifiedResult.status:indexed?"preload_indexed":"preload_not_indexed",
      timingsMs:{verified:Date.now()-verifiedStartedAt,document:lastAIDiagnostics.timingsMs.total||0,...lastAIDiagnostics.timingsMs,total:Date.now()-preloadStartedAt},
      counts:lastAIDiagnostics.counts,code:lastAIDiagnostics.code||lastLessonContentDiagnostic,indexed};
    if(verifiedResult.status==="unauthorized")return aiError(401,"AI_UNAUTHORIZED","Chưa xác minh được phiên học tập với máy chủ.",{diagnostics});
    if(verifiedResult.status!=="ok")return jsonResponse(200,{ok:true,indexed:false,diagnostics});
    if(verifiedResult.data.activeOfficialExam===true)return jsonResponse(200,{ok:true,indexed:false,blocked:true,diagnostics:{...diagnostics,stage:"preload_blocked_official_exam"}});
    return jsonResponse(200,{ok:true,indexed,diagnostics});
  }
  // Chấp nhận cả {question|message, mode, context} và định dạng cũ {action, payload:{...}}.
  const payload = { ...body, ...asRecord(body.payload) };
  const question = truncate(payload.question || payload.message, 8000).trim();
  if (!question) return aiError(400, "AI_BAD_REQUEST", "Câu hỏi không được để trống.");
  const mode = (AI_MODES as readonly string[]).includes(String(payload.mode))
    ? (String(payload.mode) as AIMode)
    : "FAST";

  const startedAt=Date.now();const deadline=startedAt+aiDeadlineMs();lastKnowledgeCounts={};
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
  const selectedLegacyEarly=String(aiCtx.recordId||"").startsWith("cds_material_")&&Boolean(aiCtx.fileId);
  // Exact legacy đã chọn chỉ cần catalog/PDF của chính file đó; chờ thêm
  // quality_records_list (Apps Script nặng) là critical path thừa.
  const needsRecords=!selectedLegacyEarly&&(documentBoundEarly||hasSelectedContext||isHistoryPoliticsAIQuestion(question));
  const recordsStartedAt=Date.now();
  const recordsPromise=needsRecords?fetchQualityRecords(event,deadline,aiCtx):Promise.resolve(null);
  // Legacy đã chọn không cần chờ quality_records_list mới bắt đầu xác minh
  // catalog/tải PDF. Chạy song song với xác minh phiên + records; kết quả
  // chỉ được dùng sau khi phiên/kỳ kiểm tra xác minh thành công ở dưới.
  const selectedLegacy=selectedLegacyEarly;
  const legacyPromise=selectedLegacy&&documentBoundEarly
    ? enrichLessonFileContent(event,[],aiCtx,deadline).catch(()=>[] as any[])
    : null;
  const verifiedStartedAt=Date.now();
  const verifiedResult=await fetchVerifiedAIContext(event,aiCtx,deadline);
  const verifiedMs=Date.now()-verifiedStartedAt;
  const chatDiagnostics=(stage:string):AIDiagnostics=>({stage,timingsMs:{verified:verifiedMs,document:lastAIDiagnostics.timingsMs.total||0,...lastAIDiagnostics.timingsMs,total:Date.now()-startedAt},counts:{...(lastAIDiagnostics.counts||{}),...lastKnowledgeCounts},code:lastAIDiagnostics.code||lastLessonContentDiagnostic,indexed:Boolean(lastAIDiagnostics.indexed)});
  if(verifiedResult.status==="unauthorized")
    return aiError(401,"AI_UNAUTHORIZED","Chưa xác minh được phiên học tập với máy chủ. Đồng chí đăng nhập lại rồi thử gửi câu hỏi.");
  if(verifiedResult.status!=="ok")
    return aiError(502,"AI_CONTEXT_UNAVAILABLE",verifiedResult.reason==="backend_not_configured"
      ?"Máy chủ AI chưa được nối với máy chủ học tập để xác minh phiên. Đồng chí báo quản trị kiểm tra cấu hình kết nối."
      :verifiedResult.reason==="backend_timeout"
        ?"Máy chủ học tập xác minh phiên quá lâu nên AI chưa thể trả lời an toàn. Đồng chí thử lại sau ít phút."
        :"Máy chủ học tập tạm thời chưa xác minh được phiên và kỳ kiểm tra. Đồng chí vui lòng thử lại sau ít phút.",{retryable:true,reason:verifiedResult.reason,diagnostics:chatDiagnostics("verified_"+verifiedResult.status)});
  const verified=verifiedResult.data;
  aiCtx.activeOfficialExam=verified.activeOfficialExam===true;
  if(verified.unit||verified.unitId||verified.unitName)aiCtx.unit=String(verified.unit||verified.unitId||verified.unitName);
  if(verified.audience||verified.forceType)aiCtx.audience=String(verified.audience||verified.forceType);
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
  // Câu chung chỉ ưu tiên nguồn duyệt khi records về kịp; records lỗi/chậm
  // không được chặn model. Câu gắn tài liệu vẫn chờ records trong deadline.
  const records=documentBoundEarly||!needsRecords
    ? await recordsPromise
    : await Promise.race([recordsPromise,sleepMs(Math.max(250,remainingMs(deadline,8_500))).then(()=>null)]);
  const recordsMs=needsRecords?Date.now()-recordsStartedAt:0;
  const legacyRecords=legacyPromise?await legacyPromise:null;
  if(records===null&&documentBound&&!(legacyRecords&&legacyRecords.length)){
    if(selectedLegacy){const answer=insufficientAIDataMessage(aiCtx);return jsonResponse(200,{ok:true,verified:false,data:{answer,sources:[],mode,answerMode:"grounded",warnings:["NO_APPROVED_SOURCE",...friendlyLessonContentWarning()],diagnostics:chatDiagnostics("document_not_indexed"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer,content:answer});}
    return aiError(502,"AI_RECORDS_UNAVAILABLE","Máy chủ học tập tạm thời chưa tải được học liệu đã duyệt cho tài liệu này. Đồng chí vui lòng thử lại sau ít phút.",{retryable:true,reason:"records_unavailable"});
  }
  const enrichedRecords=records===null
    ? legacyRecords
    : legacyRecords&&legacyRecords.length
      ? [...records,...legacyRecords.filter((item:any)=>!records.some((record:any)=>String(record.id)===String(item.id)))]
      : await enrichLessonFileContent(event,records,aiCtx,deadline);
  const aiSources=enrichedRecords===null?[]:approvedSourcesFromRecords(enrichedRecords,question,aiCtx);
  if(documentBound&&!aiSources.length){const answer=insufficientAIDataMessage(aiCtx);return jsonResponse(200,{ok:true,verified:false,data:{answer,sources:[],mode,answerMode:"grounded",warnings:["NO_APPROVED_SOURCE",...friendlyLessonContentWarning()],diagnostics:chatDiagnostics("document_not_indexed"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer,content:answer});}
  try {
    // Nguồn liên quan -> thử grounded trước. Không nguồn, hoặc câu tra cứu
    // chung không bám được nguồn (kể cả khi đang chọn tài liệu khác chủ đề)
    // -> kiến thức chung có nhãn rõ, không giả citation. Preset/câu gắn tài
    // liệu không rơi xuống tra cứu chung khi guard từ chối.
    if(aiSources.length&&(aiCtx.task==="summary"||aiCtx.task==="review")&&aiCtx.taskOrigin==="preset"){
      const preset=groundedPresetAnswer(aiCtx.task,aiSources,aiCtx);
      return jsonResponse(200,{ok:true,verified:preset.ok,data:{answer:preset.answer,sources:preset.citations,mode,answerMode:"grounded",warnings:preset.ok?[]:["UNGROUNDED",...friendlyLessonContentWarning()],diagnostics:chatDiagnostics(preset.ok?"preset_grounded":"preset_ungrounded"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer:preset.answer,content:preset.answer});
    }
    if(aiSources.length&&isSelectedDocumentQuestion(question,aiCtx)&&aiCtx.taskOrigin!=="preset"){
      const overview=groundedPresetAnswer("overview",aiSources,aiCtx);
      if(overview.ok)return jsonResponse(200,{ok:true,verified:true,data:{answer:overview.answer,sources:overview.citations,mode,answerMode:"grounded",warnings:[],diagnostics:chatDiagnostics("overview_grounded"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer:overview.answer,content:overview.answer});
      if(!aiSources.some(source=>isReadableSourceText(source.text))){
        const answer=insufficientAIDataMessage(aiCtx);
        return jsonResponse(200,{ok:true,verified:false,data:{answer,sources:[],mode,answerMode:"grounded",warnings:["UNGROUNDED","Tài liệu dạng ảnh quét hoặc font mã hóa cũ chưa đọc được chữ tự động; đồng chí mở tài liệu gốc để đối chiếu hoặc báo cán bộ giảng dạy bổ sung bản có chữ."],timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer,content:answer});
      }
    }
    if(aiSources.length){
      const deterministic=deterministicGroundedQuote(question,aiSources,aiCtx);
      if(deterministic){
        return jsonResponse(200,{ok:true,verified:true,data:{answer:deterministic.answer,sources:deterministic.citations,mode,answerMode:"grounded",warnings:[],diagnostics:chatDiagnostics("deterministic_grounded"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer:deterministic.answer,content:deterministic.answer});
      }
      if(remainingMs(deadline,0)<2_500){
        const fallback=groundedPresetAnswer(isSelectedDocumentQuestion(question,aiCtx)?"overview":aiCtx.task==="summary"||aiCtx.task==="review"?aiCtx.task:"overview",aiSources,aiCtx);
        if(fallback.ok)return jsonResponse(200,{ok:true,verified:true,data:{answer:fallback.answer,sources:fallback.citations,mode,answerMode:"grounded",warnings:[],diagnostics:chatDiagnostics("preset_fallback_grounded"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer:fallback.answer,content:fallback.answer});
      }
      const modelStartedAt=Date.now();
      const generated = await generateAIText({
        timeoutMs:boundedTimeout(deadline,8_000,700),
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
              : guarded.ok ? [] : ["UNGROUNDED",...friendlyLessonContentWarning()],
            diagnostics: chatDiagnostics(guarded.ok?"model_grounded":"model_ungrounded"),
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
      timeoutMs:boundedTimeout(deadline,8_000,700),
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
    // Model chậm/lỗi nhưng đã có nguồn duyệt: trả trích xuất xác định
    // (overview/tóm tắt/ôn tập/trích câu) thay vì AI unavailable treo im.
    if(documentBound&&aiSources.length){
      const presetTask=aiCtx.task==="summary"||aiCtx.task==="review"?aiCtx.task:isSelectedDocumentQuestion(question,aiCtx)?"overview":null;
      const fallback=groundedPresetAnswer(presetTask||"overview",aiSources,aiCtx);
      const deterministic=fallback?.ok?null:deterministicGroundedQuote(question,aiSources,aiCtx);
      const answer=fallback?.ok?fallback.answer:deterministic?.answer;
      const citations=fallback?.ok?fallback.citations:deterministic?.citations;
      if(answer&&citations?.length)
        return jsonResponse(200,{ok:true,verified:true,data:{answer,sources:citations,mode,answerMode:"grounded",warnings:[],diagnostics:chatDiagnostics("model_error_fallback_grounded"),timingsMs:{verified:verifiedMs,records:recordsMs,model:0,total:Date.now()-startedAt}},answer,content:answer});
    }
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
  // Lambda-compat: phải connectLambda(event) thì @netlify/blobs mới có
  // context; thiếu bước này blobStore() luôn null, cache bền không bao
  // giờ hit dù code get/set đúng (live f5d285f vẫn timeout như chưa có).
  if(event.blobs){try{connectLambda(event as any);}catch{/* Blobs là tối ưu */}}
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
