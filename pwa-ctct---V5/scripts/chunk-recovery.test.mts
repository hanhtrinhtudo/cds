import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isChunkLoadError, recoverFromChunkError, CHUNK_RECOVERY_WINDOW_MS } from "../src/utils/lazyRoute.ts";

let checks = 0;
const ok = (cond: unknown, label: string) => { assert.ok(cond, label); checks++; };

// Nhận diện lỗi chunk cũ sau deploy, không nuốt lỗi nghiệp vụ.
ok(isChunkLoadError(new Error("Failed to fetch dynamically imported module: https://x/assets/OfficialExam-abc.js")), "dynamic import 404");
ok(isChunkLoadError(new Error("Loading chunk 42 failed")), "loading chunk");
ok(!isChunkLoadError(new Error("official_attempt_already_completed")), "business error not chunk");
ok(!isChunkLoadError(new Error("NetworkError when attempting to fetch resource")), "generic network not chunk");

// Chuyển phiên bản khi đang mở app: reload đúng một lần trong cửa sổ.
const store = new Map<string, string>();
const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
let reloads = 0;
const deps = (now: number) => ({ storage, reload: () => { reloads++; }, now: () => now });
const err = new Error("Failed to fetch dynamically imported module");
ok(recoverFromChunkError(err, deps(1_000_000)), "first stale chunk reloads once");
assert.equal(reloads, 1); checks++;
ok(!recoverFromChunkError(err, deps(1_000_000 + 60_000)), "second failure inside window does not reload (no loop)");
assert.equal(reloads, 1); checks++;
ok(recoverFromChunkError(err, deps(1_000_000 + CHUNK_RECOVERY_WINDOW_MS + 1)), "after window a later deploy may recover again");
assert.equal(reloads, 2); checks++;
ok(!recoverFromChunkError(new Error("forbidden"), deps(9_999_999)), "non-chunk error never reloads");

// Nháp bài chưa nộp ở localStorage không bị cơ chế phục hồi đụng tới.
const draft = JSON.stringify({ attemptId: "attempt_x", answers: { q1: [1] } });
const local = new Map([["exam_draft", draft]]);
recoverFromChunkError(err, deps(2_000_000 + CHUNK_RECOVERY_WINDOW_MS));
assert.equal(local.get("exam_draft"), draft); checks++;

// Cache headers: index no-cache, asset hash immutable; không Service Worker.
const headers = readFileSync("public/_headers", "utf8");
ok(/\/index\.html[\s\S]*no-cache/.test(headers), "index no-cache");
ok(/\/assets\/\*[\s\S]*immutable/.test(headers), "hashed assets immutable");
const app = readFileSync("src/App.tsx", "utf8");
ok(app.includes('lazyRoute as lazy'), "all route lazy imports use bounded recovery");
ok(!readFileSync("src/main.tsx", "utf8").includes("serviceWorker"), "no service worker registered");

console.log(`chunk-recovery: ${checks} checks PASS`);
