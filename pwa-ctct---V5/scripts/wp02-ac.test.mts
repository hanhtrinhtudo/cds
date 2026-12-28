// WP02 A-C behavior tests: data-source governance, apiClient fault
// injection, minimal loading states. No network, no Production.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const entries = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => entries.set(key, value),
  removeItem: (key: string) => entries.delete(key)
} });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://app.example" } });

const { apiClient, ApiError, clearApiCache } = await import("../src/services/apiClient");
const { DATA_SOURCE_PREVIEW_POLICIES, resolvePreviewEnv } =
  await import("../src/config/previewBackend");
// WP-06 FIX-07: pin literals exist only in a deploy-preview bundle, so
// outside Vite the exported pins are "". Expected values come from
// netlify.toml; resolvePreviewEnv receives them as explicit pins.
const netlifyToml = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
const VERIFIED_TEST_BACKEND_URL =
  netlifyToml.match(/CDS_PREVIEW_BACKEND_URL\s*=\s*"([^"]+)"/)?.[1] || "";
const VERIFIED_PREVIEW_CATALOG_URL =
  netlifyToml.match(/VITE_LEARNING_API_URL\s*=\s*"([^"]+)"/)?.[1] || "";
assert.ok(VERIFIED_TEST_BACKEND_URL && VERIFIED_PREVIEW_CATALOG_URL,
  "expected preview pins must be declared in netlify.toml");
const PREVIEW_PINS = { testBackendUrl: VERIFIED_TEST_BACKEND_URL,
  previewCatalogUrl: VERIFIED_PREVIEW_CATALOG_URL };

const reset = () => { entries.clear(); clearApiCache(); apiClient.setAuthToken("token-a"); clearApiCache(); };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const codeOf = (error: unknown) => error instanceof ApiError ? error.code : `not-ApiError:${String(error)}`;

// ---------- A. Data-source governance ----------
{
  const preview = { VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test" };
  for (const [key, policy] of Object.entries(DATA_SOURCE_PREVIEW_POLICIES)) {
    const resolved = resolvePreviewEnv({ ...preview, [key]: "https://prod.example/exec" }, key, PREVIEW_PINS);
    if (policy === "blocked") assert.equal(resolved, "", `${key} must be blocked on verified preview`);
    if (policy === "pinned-test") assert.equal(resolved, VERIFIED_TEST_BACKEND_URL, `${key} must pin to TEST`);
    if (policy === "pinned-catalog") assert.equal(resolved, VERIFIED_PREVIEW_CATALOG_URL, `${key} must pin to preview catalog`);
  }
  assert.equal(resolvePreviewEnv(preview, "VITE_AUTH_MODE"), "legacy_apps_script");

  // BUG01 fail-closed matrix: only verified preview (pin/block) and
  // explicit production with no isolation claim may resolve a source.
  // Every missing/wrong/unverified/conflicting marker combination blocks
  // every data source and the auth mode — never the configured
  // (Production) value.
  const prodValue = "https://prod.example/exec";
  const contexts = [undefined, "", "preview", "deploy_preview", "branch-deploy", "PRODUCTION", "prod", "unverified", "deploy-preview", "production"];
  const isolations = [undefined, "", "unverified", "verified", "verified-prod", "VERIFIED-TEST", "verified-test"];
  for (const context of contexts) for (const isolation of isolations) {
    const env = { VITE_DEPLOY_CONTEXT: context, VITE_BACKEND_ISOLATION: isolation };
    const verified = context === "deploy-preview" && isolation === "verified-test";
    const production = context === "production" && !isolation;
    for (const [key, policy] of Object.entries(DATA_SOURCE_PREVIEW_POLICIES)) {
      if (policy === "non-source" && key !== "VITE_AUTH_MODE") continue;
      const resolved = resolvePreviewEnv({ ...env, [key]: prodValue }, key, PREVIEW_PINS);
      const label = `${key} ctx=${String(context)} iso=${String(isolation)}`;
      if (production) assert.equal(resolved, prodValue, `${label}: explicit production passes configured value`);
      else if (verified && policy === "pinned-test") assert.equal(resolved, VERIFIED_TEST_BACKEND_URL, label);
      else if (verified && policy === "pinned-catalog") assert.equal(resolved, VERIFIED_PREVIEW_CATALOG_URL, label);
      else if (verified && key === "VITE_AUTH_MODE") assert.equal(resolved, "legacy_apps_script", label);
      else assert.equal(resolved, "", `${label}: must fail closed, never Production fallback`);
    }
    // Unclassified source keys fail closed outside explicit production.
    assert.equal(resolvePreviewEnv({ ...env, VITE_NEW_SOURCE_URL: prodValue }, "VITE_NEW_SOURCE_URL"),
      production ? prodValue : "", `unclassified key ctx=${String(context)} iso=${String(isolation)}`);
  }
  // Non-source display hints still pass while sources are locked.
  assert.equal(resolvePreviewEnv({ VITE_APP_VERSION: "1.2.3" }, "VITE_APP_VERSION"), "1.2.3");
  console.log("PASS BUG01 previewBackend fail-closed matrix (missing/wrong/unverified/conflicting, no Production fallback)");

  // Preview function: the verified TEST backend is pinned in code.
  // Missing/empty configuration (netlify.toml context env does not reach
  // the function runtime; HEAD 271377e health 503) resolves to the pin;
  // any present wrong/unverified/Production value locks with 503 and
  // never calls upstream. No configuration can redirect the preview.
  const { handler: previewHandler, resolvePreviewBackend } = await import("../netlify/preview-functions/api");
  for (const configured of [undefined, "", "   "]) {
    assert.equal(resolvePreviewBackend(configured), VERIFIED_TEST_BACKEND_URL,
      `preview backend ${String(configured)} must use the code-pinned TEST backend`);
  }
  for (const configured of ["unverified", "https://prod.example/exec", `${VERIFIED_TEST_BACKEND_URL}x`,
    "https://script.google.com/macros/s/AKfycbw2RWNVrJUZCEeby0OINm3hUNxcjjmlp8hUKROYUtYen8RqEqx2zDqymeKEUBS3ELplsA/exec"]) {
    assert.equal(resolvePreviewBackend(configured), null, `preview backend ${configured} must lock, never Production fallback`);
  }
  assert.equal(resolvePreviewBackend(VERIFIED_TEST_BACKEND_URL), VERIFIED_TEST_BACKEND_URL);
  const savedBackend = process.env.CDS_PREVIEW_BACKEND_URL;
  try {
    const upstreamUrls: string[] = [];
    globalThis.fetch = async (url: unknown) => { upstreamUrls.push(String(url)); return json({ ok: true }); };
    for (const configured of ["unverified", "https://prod.example/exec"]) {
      process.env.CDS_PREVIEW_BACKEND_URL = configured;
      const locked = await previewHandler({ httpMethod: "GET", path: "/api/system/health" });
      assert.equal(locked.statusCode, 503, `preview handler ${configured} must lock`);
      assert.equal(JSON.parse(locked.body).code, "BACKEND_ISOLATION_UNVERIFIED");
    }
    assert.equal(upstreamUrls.length, 0, "locked preview must not call any backend");
    for (const configured of [undefined, "", VERIFIED_TEST_BACKEND_URL]) {
      if (configured === undefined) delete process.env.CDS_PREVIEW_BACKEND_URL;
      else process.env.CDS_PREVIEW_BACKEND_URL = configured;
      const health = await previewHandler({ httpMethod: "GET", path: "/api/system/health" });
      assert.equal(health.statusCode, 200, `preview health with ${String(configured)} must reach pinned TEST backend`);
      assert.equal(health.headers["x-cds-preview-backend"], "apps-script-test-isolated");
    }
    assert.deepEqual(upstreamUrls, [VERIFIED_TEST_BACKEND_URL, VERIFIED_TEST_BACKEND_URL, VERIFIED_TEST_BACKEND_URL],
      "every preview health call must go to the pinned TEST backend only");
  } finally {
    if (savedBackend === undefined) delete process.env.CDS_PREVIEW_BACKEND_URL;
    else process.env.CDS_PREVIEW_BACKEND_URL = savedBackend;
  }
  console.log("PASS BUG01 preview function code-pinned TEST backend; wrong/Production config locks fail-closed");

  // Every VITE_* key referenced in src/ must be classified in the registry.
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
  const referenced = new Set<string>();
  for (const file of walk("src").filter(f => /\.(ts|tsx)$/.test(f))) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/VITE_[A-Z0-9_]+/g)) referenced.add(match[0]);
    // No service may read env directly and bypass the preview gate.
    if (!file.endsWith("src/config/previewBackend.ts")) {
      assert.doesNotMatch(source, /import\.meta[^;\n]*\.env\?\.\[/, `${file} reads import.meta.env directly`);
    }
  }
  for (const key of referenced) assert.ok(key in DATA_SOURCE_PREVIEW_POLICIES, `${key} is not classified in DATA_SOURCE_PREVIEW_POLICIES`);

  const news = readFileSync("src/services/newsService.ts", "utf8");
  assert.match(news, /const env = \(key: string\): string => previewEnvValue\(key\);/);
  const cdsLegacy = readFileSync("src/services/cdsLegacyService.ts", "utf8");
  assert.match(cdsLegacy, /const defaultLegacyApi = \(\) => apiUrl\("VITE_LEGACY_CDS_API_URL"\) \|\| "";/,
    "cross-domain legacy fallback must not fall back to auth/news deployments");
  assert.doesNotMatch(cdsLegacy, /VITE_LEGACY_AUTH_API_URL"\) \|\| defaultLegacyApi/);
  console.log("PASS WP02-A source registry, preview pin/block, no direct env reads, no cross-domain fallback");
}

// ---------- B. apiClient fault injection ----------
reset();
{
  // GET retries once on 503 (Retry-After honored), then succeeds.
  let calls = 0;
  globalThis.fetch = async () => (++calls === 1 ? json({ error: "busy" }, 503, { "retry-after": "0" }) : json({ ok: true }));
  assert.deepEqual(await apiClient.get("/api/news"), { ok: true });
  assert.equal(calls, 2);

  // GET retries on network failure.
  calls = 0;
  globalThis.fetch = async () => { if (++calls === 1) throw new TypeError("offline"); return json({ ok: true }); };
  assert.deepEqual(await apiClient.get("/api/news"), { ok: true });
  assert.equal(calls, 2);

  // Writes never auto-retry, even on retryable statuses.
  calls = 0;
  globalThis.fetch = async () => { calls++; return json({ error: "busy" }, 503); };
  await assert.rejects(apiClient.post("/api/quiz/save-attempt", { id: 1 }), (e: unknown) => codeOf(e) === "HTTP_503");
  assert.equal(calls, 1);

  // 4xx is not retried and server code/message surface.
  calls = 0;
  globalThis.fetch = async () => { calls++; return json({ code: "VALIDATION", message: "Thiếu trường bắt buộc." }, 400); };
  await assert.rejects(apiClient.get("/api/news"), (e: unknown) => codeOf(e) === "VALIDATION" && /Thiếu trường/.test((e as Error).message));
  assert.equal(calls, 1);
  console.log("PASS WP02-B retry only idempotent reads on transient faults");
}

reset();
{
  // Timeout is classified, bounded, and distinct from caller abort.
  const hang = (_url: unknown, options?: RequestInit) => new Promise<Response>((_resolve, reject) => {
    options?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  });
  globalThis.fetch = hang as typeof fetch;
  const started = Date.now();
  await assert.rejects(apiClient.get("/api/news", undefined, { timeoutMs: 15, retries: 0 }),
    (e: unknown) => codeOf(e) === "TIMEOUT" && (e as InstanceType<typeof ApiError>).retryable);
  assert.ok(Date.now() - started < 1_000, "timeout must bound the wait");

  let calls = 0;
  globalThis.fetch = ((url: unknown, options?: RequestInit) => { calls++; return hang(url, options); }) as typeof fetch;
  const controller = new AbortController();
  const pending = apiClient.get("/api/news", undefined, { signal: controller.signal, timeoutMs: 5_000 });
  controller.abort();
  await assert.rejects(pending, (e: unknown) => codeOf(e) === "ABORTED" && !(e as InstanceType<typeof ApiError>).retryable);
  assert.ok(calls <= 1, "caller abort must not retry");

  // Write timeout warns the outcome is unconfirmed.
  globalThis.fetch = hang as typeof fetch;
  await assert.rejects(apiClient.post("/api/quiz/save-attempt", { id: 1 }, undefined, { timeoutMs: 15 }),
    (e: unknown) => codeOf(e) === "TIMEOUT" && /chưa xác nhận/.test((e as Error).message));
  console.log("PASS WP02-B timeout vs abort classification");
}

reset();
{
  // Malformed / empty success bodies are errors, not fake empty data.
  globalThis.fetch = async () => new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } });
  await assert.rejects(apiClient.get("/api/news", undefined, { retries: 0 }), (e: unknown) => codeOf(e) === "INVALID_RESPONSE");
  globalThis.fetch = async () => new Response("", { status: 200 });
  await assert.rejects(apiClient.get("/api/news", undefined, { retries: 0 }), (e: unknown) => codeOf(e) === "INVALID_RESPONSE");
  // Empty write success (204-style) stays a success.
  globalThis.fetch = async () => new Response(null, { status: 204 });
  assert.deepEqual(await apiClient.post("/api/auth/logout"), {});

  // 401 clears token + session profile.
  entries.set("current_user", JSON.stringify({ id: "u1" }));
  globalThis.fetch = async () => json({ error: "expired" }, 401);
  await assert.rejects(apiClient.get("/api/news"), (e: unknown) => (e as InstanceType<typeof ApiError>).status === 401);
  assert.equal(apiClient.getAuthToken(), null);
  assert.equal(entries.has("current_user"), false);
  console.log("PASS WP02-B malformed/empty responses and 401 session clearing");
}

reset();
{
  // Token never follows an untrusted absolute or protocol-relative URL.
  let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ ok: true }); };
  await assert.rejects(apiClient.get("https://evil.example/api/users"), (e: unknown) => codeOf(e) === "UNTRUSTED_ENDPOINT");
  await assert.rejects(apiClient.get("//evil.example/api/users"), (e: unknown) => codeOf(e) === "UNTRUSTED_ENDPOINT");
  assert.equal(calls, 0, "untrusted endpoint must be rejected before fetch");

  // Same-origin absolute URL is allowed and carries the token.
  let seenAuth = "";
  globalThis.fetch = async (_url, options) => { seenAuth = new Headers(options?.headers).get("authorization") || ""; return json({ ok: true }); };
  assert.deepEqual(await apiClient.get("https://app.example/api/news"), { ok: true });
  assert.equal(seenAuth, "Bearer token-a");
  console.log("PASS WP02-B token confined to trusted origins");
}

reset();
{
  // Cacheable GET dedupes concurrent mounts and serves fresh cache;
  // a write (even a failed one) invalidates it.
  let gets = 0;
  globalThis.fetch = async (_url, options) => {
    if ((options?.method || "GET") === "GET") { gets++; await new Promise(r => setTimeout(r, 10)); return json([{ id: gets }]); }
    return json({ ok: true });
  };
  const [a, b] = await Promise.all([apiClient.get("/api/users"), apiClient.get("/api/users")]);
  assert.deepEqual(a, b);
  assert.equal(gets, 1, "concurrent identical GETs share one request");
  await apiClient.get("/api/users");
  assert.equal(gets, 1, "fresh cache serves without a request");
  await apiClient.post("/api/users", { id: "u2" });
  await apiClient.get("/api/users");
  assert.equal(gets, 2, "write invalidates cached read");

  globalThis.fetch = async (_url, options) => {
    if ((options?.method || "GET") === "GET") { gets++; return json([{ id: gets }]); }
    return json({ error: "boom" }, 500);
  };
  await assert.rejects(apiClient.post("/api/users", { id: "u3" }));
  await apiClient.get("/api/users");
  assert.equal(gets, 3, "failed write still invalidates (it may have landed)");

  // Identity switch retires the previous account's cached reads.
  apiClient.setAuthToken("token-b");
  await apiClient.get("/api/users");
  assert.equal(gets, 4);
  console.log("PASS WP02-B dedupe, fresh cache, write/token invalidation");
}

reset();
{
  // A read that started before a write must not return pre-write data.
  let releaseFirst!: (value: Response) => void;
  let gets = 0;
  globalThis.fetch = async (_url, options) => {
    if ((options?.method || "GET") !== "GET") return json({ ok: true });
    gets++;
    if (gets === 1) return new Promise<Response>(resolve => { releaseFirst = resolve; });
    return json({ version: 2 });
  };
  const pending = apiClient.get("/api/learning/topics");
  await new Promise(r => setTimeout(r, 5));
  await apiClient.post("/api/learning/progress/t1/complete", {});
  releaseFirst(json({ version: 1 }));
  assert.deepEqual(await pending, { version: 2 }, "stale in-flight read must re-read after a write");
  assert.equal(gets, 2);
  console.log("PASS WP02-B in-flight read re-reads after concurrent write");
}

reset();
{
  // BUG02 response contract: HTTP 200 with ok=false / success=false /
  // top-level error is a failure with the server code, never data, and is
  // not retried by default. Shape violations are INVALID_RESPONSE.
  let calls = 0;
  globalThis.fetch = async () => { calls++; return json({ ok: false, code: "BACKEND_ISOLATION_UNVERIFIED", error: "Chưa xác minh nguồn dữ liệu." }); };
  await assert.rejects(apiClient.get("/api/news"),
    (e: unknown) => codeOf(e) === "BACKEND_ISOLATION_UNVERIFIED" && /Chưa xác minh/.test((e as Error).message) && !(e as InstanceType<typeof ApiError>).retryable);
  assert.equal(calls, 1, "200 ok=false must not retry by default");
  assert.equal(apiClient.getAuthToken(), "token-a", "envelope failure must not clear the session");

  globalThis.fetch = async () => json({ success: false, message: "Thất bại nghiệp vụ." });
  await assert.rejects(apiClient.post("/api/quiz/save-attempt", { id: 1 }),
    (e: unknown) => codeOf(e) === "API_NOT_OK" && /Thất bại nghiệp vụ/.test((e as Error).message));
  globalThis.fetch = async () => json({ error: "Lỗi kèm HTTP 200." });
  await assert.rejects(apiClient.get("/api/news", undefined, { retries: 0 }),
    (e: unknown) => codeOf(e) === "API_NOT_OK" && /HTTP 200/.test((e as Error).message));
  // Payload-carried transient status is honored for retry classification.
  globalThis.fetch = async () => json({ ok: false, status: 503, code: "BUSY", error: "Bận." });
  await assert.rejects(apiClient.get("/api/news", undefined, { retries: 0 }),
    (e: unknown) => codeOf(e) === "BUSY" && (e as InstanceType<typeof ApiError>).status === 503 && (e as InstanceType<typeof ApiError>).retryable);
  for (const body of [{ ok: "false" }, { success: "true" }, null, "ok", 42, true]) {
    globalThis.fetch = async () => json(body);
    await assert.rejects(apiClient.get("/api/news", undefined, { retries: 0 }),
      (e: unknown) => codeOf(e) === "INVALID_RESPONSE", `body ${JSON.stringify(body)} must violate the contract`);
  }
  globalThis.fetch = async () => json({ ok: true, items: [] });
  assert.deepEqual(await apiClient.get("/api/news"), { ok: true, items: [] });
  console.log("PASS BUG02 HTTP 200 envelope contract (ok/success/error/shape)");
}

reset();
{
  // BUG02 session binding: switching account mid-request discards the
  // previous account's result; the request itself carried only token-a.
  let release!: (value: Response) => void;
  let seenAuth = "";
  globalThis.fetch = async (_url, options) => {
    seenAuth = new Headers(options?.headers).get("authorization") || "";
    return new Promise<Response>(resolve => { release = resolve; });
  };
  const pending = apiClient.get("/api/news");
  await new Promise(r => setTimeout(r, 5));
  apiClient.setAuthToken("token-b");
  release(json({ owner: "a" }));
  await assert.rejects(pending, (e: unknown) => codeOf(e) === "SESSION_CHANGED" && !(e as InstanceType<typeof ApiError>).retryable);
  assert.equal(seenAuth, "Bearer token-a");
  // The new session is not poisoned by the discarded result.
  globalThis.fetch = async (_url, options) => json({ owner: "b", auth: new Headers(options?.headers).get("authorization") });
  assert.deepEqual(await apiClient.get("/api/news"), { owner: "b", auth: "Bearer token-b" });
  console.log("PASS BUG02 switch during request discards previous session result");
}

reset();
{
  // Switch during the retry wait: the retry is never sent — not under the
  // old token, and never under the new account's token.
  const auths: string[] = [];
  globalThis.fetch = async (_url, options) => {
    auths.push(new Headers(options?.headers).get("authorization") || "");
    return json({ error: "busy" }, 503);
  };
  const pending = apiClient.get("/api/news");
  await new Promise(r => setTimeout(r, 30)); // first attempt failed; retry waits ~200ms
  apiClient.setAuthToken("token-b");
  await assert.rejects(pending, (e: unknown) => codeOf(e) === "SESSION_CHANGED");
  assert.deepEqual(auths, ["Bearer token-a"], "retry after switch must not be sent");
  console.log("PASS BUG02 switch during retry discards, retry never sent");
}

reset();
{
  // Cacheable read switched mid-flight: result discarded and not cached
  // for the new account; logout mid-write also discards the outcome.
  let release!: (value: Response) => void;
  let gets = 0;
  globalThis.fetch = async () => { gets++; return new Promise<Response>(resolve => { release = resolve; }); };
  const pending = apiClient.get("/api/users");
  await new Promise(r => setTimeout(r, 5));
  apiClient.setAuthToken("token-b");
  release(json([{ id: "a-only" }]));
  await assert.rejects(pending, (e: unknown) => codeOf(e) === "SESSION_CHANGED");
  globalThis.fetch = async () => { gets++; return json([{ id: "b" }]); };
  assert.deepEqual(await apiClient.get("/api/users"), [{ id: "b" }]);
  assert.equal(gets, 2, "discarded read must not serve from cache");

  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  const write = apiClient.post("/api/quiz/save-attempt", { id: 1 });
  await new Promise(r => setTimeout(r, 5));
  apiClient.clearAuthToken();
  release(json({ ok: true }));
  await assert.rejects(write, (e: unknown) => codeOf(e) === "SESSION_CHANGED");
  console.log("PASS BUG02 switch during cacheable read / logout during write discard");
}

reset();
{
  // A stale 401 arriving after a switch must not clear the new session.
  let release!: (value: Response) => void;
  entries.set("current_user", JSON.stringify({ id: "b" }));
  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  const pending = apiClient.get("/api/news");
  await new Promise(r => setTimeout(r, 5));
  apiClient.setAuthToken("token-b");
  release(json({ error: "expired" }, 401));
  await assert.rejects(pending, (e: unknown) => codeOf(e) === "SESSION_CHANGED");
  assert.equal(apiClient.getAuthToken(), "token-b", "stale 401 must not clear successor token");
  assert.equal(entries.has("current_user"), true);
  console.log("PASS BUG02 stale 401 after switch preserves new session");
}

// ---------- C. Minimal loading states ----------
{
  const app = readFileSync("src/App.tsx", "utf8");
  assert.match(app, /role="status" aria-live="polite" aria-busy="true">Đang tải…/);
  assert.match(app, /id="app-loading-screen" role="status" aria-live="polite" aria-busy="true"/);
  assert.match(app, /Đang tải dữ liệu…/);
  assert.doesNotMatch(app, /ĐANG ĐỒNG BỘ DỮ LIỆU/);
  for (const file of ["src/components/ui/Button.tsx", "src/components/ui/IconButton.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /aria-busy=\{loading \|\| undefined\}/, `${file} must expose aria-busy while loading`);
  }
  const skeleton = readFileSync("src/components/ui/Skeleton.tsx", "utf8");
  assert.equal((skeleton.match(/aria-hidden="true"/g) || []).length, 5, "every skeleton variant is decorative");
  assert.match(readFileSync("src/components/NewsCenter.tsx", "utf8"), /role="status" aria-live="polite" aria-busy="true">Đang tải tin tức…/);
  console.log("PASS WP02-C minimal accessible loading states");
}

console.log("WP02 A-C PASS");
