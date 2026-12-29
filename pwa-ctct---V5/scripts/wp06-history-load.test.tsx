// WP06-R05B integration: the history LOAD PROCESS (idle -> loading ->
// error -> retry -> success / stale reload), not only data conversion.
// Uses the real loadState transitions App.tsx runs, the real gate
// OfficialExam renders with, and SSR first-paint of OfficialExam itself
// (effects do not run: exactly the F5 first frame).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const storage = new Map<string, string>();
const stub = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: (k: string) => { storage.delete(k); } };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: stub });
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: stub });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://deploy-preview-4--cdspct.netlify.app", hash: "#/kiem-tra" } });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });

const { beginSources, applySettledSources } = await import("../src/utils/loadState");
const { examHistoryDisplay, canStartOfficialExam } = await import("../src/utils/examHistoryLoad");
const { legacyResultsToAttempts, mergeExamHistory } = await import("../src/utils/examHistoryRestore");
const OfficialExam = (await import("../src/components/OfficialExam")).default;

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; console.log(`PASS ${m}`); };
const gate = (states: any, hasAttempt = false, eligible = true) =>
  canStartOfficialExam({ history: examHistoryDisplay(states.examHistory), hasOfficialAttempt: hasAttempt, eligible });

// Server history: official 4/10 + mock 10/10 (P1 records, preserved).
const serverHistory = mergeExamHistory(
  legacyResultsToAttempts({ attempts: [{ attemptId: "attempt_a1015565-8ec0-4d13-95cf-f529735ccec0", bankId: "TEST-WP06", userId: "u1", score: 4, correct: 2, wrong: 3, skip: 0, total: 5, ts: "2026-12-29T01:46:00+07:00", kind: "original" }] }, "official", "u1"),
  legacyResultsToAttempts({ rows: [{ attemptId: "m1", examCode: "mock_LLTT_x", score: 5, correct: 5, wrong: 0, skip: 0, total: 5, ts: "2026-12-29" }] }, "mock", "u1"),
);

// 1. F5 first frame: source not begun yet (undefined) -> blocked.
let states: any = {};
ok(examHistoryDisplay(states.examHistory).mode === "idle" && !gate(states), "idle (chưa tải): không bắt đầu");
ok(examHistoryDisplay(states.examHistory).notice === "Đang xác minh lịch sử kiểm tra…", "idle: hiện Đang xác minh lịch sử kiểm tra…");

// 2. Slow API: begun, promise unresolved -> still blocked whole wait.
states = beginSources(states, ["examHistory"]);
let resolveSlow!: (v: any) => void;
const slow = new Promise<any>(r => { resolveSlow = r; });
let settled = false; void slow.then(() => { settled = true; });
ok(examHistoryDisplay(states.examHistory).mode === "loading" && !gate(states) && !settled, "API chậm đang tải: không mở lượt trái phép");

// 3. API lỗi -> error + retry, still blocked, not "chưa có lịch sử".
states = applySettledSources(states, { examHistory: { status: "rejected", reason: new Error("network") } }).states;
const errDisplay = examHistoryDisplay(states.examHistory);
ok(errDisplay.mode === "error" && errDisplay.canRetry && !gate(states), "API lỗi: chặn bắt đầu, có thử lại");
ok(/lỗi tải, không phải chưa có kết quả/.test(errDisplay.notice || ""), "lỗi tải phân biệt chưa có lịch sử");

// 4. Retry: begin again (loading), then success with 4/10 + 10/10.
states = beginSources(states, ["examHistory"]);
ok(!gate(states), "đang thử lại: vẫn chặn");
resolveSlow(serverHistory); await slow;
states = applySettledSources(states, { examHistory: { status: "fulfilled", value: serverHistory } }).states;
ok(examHistoryDisplay(states.examHistory).verified, "tải thành công: lịch sử đã xác minh");
ok(!gate(states, true), "đã có lượt chính thức 4/10: không hiện Bắt đầu");
ok(gate(states, false), "chưa có lượt + đủ điều kiện: được bắt đầu");
ok(!gate(states, false, false), "không đủ điều kiện: không bắt đầu");
const rows = states.examHistory.data;
ok(rows.length === 2 && rows.some((r: any) => r.score === 4 && r.assessmentType === "official")
  && rows.some((r: any) => r.score === 10 && r.assessmentType === "mock"), "giữ nguyên 4/10 chính thức + 10/10 thi thử");

// 5. Reload with data on screen -> stale (unverified) blocks start;
//    failed reload keeps old rows, offers retry, still blocks.
states = beginSources(states, ["examHistory"]);
ok(examHistoryDisplay(states.examHistory).mode === "stale" && !gate(states, false), "tải lại dữ liệu cũ (stale): chặn bắt đầu");
states = applySettledSources(states, { examHistory: { status: "rejected", reason: new Error("timeout") } }).states;
ok(examHistoryDisplay(states.examHistory).canRetry && states.examHistory.data.length === 2 && !gate(states, false),
  "tải lại lỗi: giữ bản cũ, có thử lại, vẫn chặn");
states = beginSources(states, ["examHistory"]);
states = applySettledSources(states, { examHistory: { status: "fulfilled", value: serverHistory } }).states;
ok(states.examHistory.data.length === 2, "xác minh lại không phát sinh bản ghi trùng");

// 6. Truly empty history is verified-empty, distinct from error.
let emptyStates: any = beginSources({}, ["examHistory"]);
emptyStates = applySettledSources(emptyStates, { examHistory: { status: "fulfilled", value: [] } }).states;
ok(examHistoryDisplay(emptyStates.examHistory).mode === "empty" && gate(emptyStates), "lịch sử trống thật: đã xác minh, được bắt đầu");

// 7. SSR first paint of the real screen in each unverified state:
//    verifying/retry visible, official start button absent.
const user: any = { id: "u1", username: "testorg04", fullName: "TEST ORG04", role: "member", accountStatus: "active", unitId: "YT", militiaCategory: "mobile" };
const render = (examHistoryLoadState: any) => renderToStaticMarkup(React.createElement(OfficialExam, {
  user, exams: [], attempts: [], examHistoryLoadState, onRetryExamHistory: () => {},
  allQuestions: [], onSaveExamAttempt: () => {}, activeExamArg: null,
  onClearExamArg: () => {}, onNavigate: () => {},
} as any));
for (const [label, state] of [["idle", undefined], ["loading", { status: "loading", data: null, error: "", updatedAt: null }],
  ["stale", { status: "stale", data: serverHistory, error: "", updatedAt: null }]] as const) {
  const html = render(state);
  ok(html.includes("Đang xác minh lịch sử kiểm tra…") && !html.includes("Bắt đầu kiểm tra chính thức"),
    `first paint ${label}: Đang xác minh, không nút Bắt đầu`);
}
const errHtml = render({ status: "error", data: null, error: "x", updatedAt: null });
ok(errHtml.includes("Thử lại tải lịch sử") && !errHtml.includes("Bắt đầu kiểm tra chính thức"),
  "first paint error: có Thử lại tải lịch sử, không nút Bắt đầu");
const okHtml = render({ status: "success", data: serverHistory, error: "", updatedAt: "2026-12-29T01:46:00+07:00" });
ok(!okHtml.includes("Đang xác minh lịch sử kiểm tra"), "đã xác minh: không còn thông báo xác minh");

// 8. Wiring: App passes the full state + retry; no boolean-only prop.
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const screen = readFileSync(new URL("../src/components/OfficialExam.tsx", import.meta.url), "utf8");
ok(app.includes("examHistoryLoadState={sourceStates.examHistory}"), "App truyền đầy đủ sourceStates.examHistory");
ok(app.includes("onRetryExamHistory") && app.includes('["examHistory"]'), "App thử lại đúng nguồn examHistory");
ok(!screen.includes("attemptsLoadError") && screen.includes("canStartOfficialExam"), "OfficialExam dùng gate, bỏ boolean attemptsLoadError");
ok(screen.includes('mode === "official" && !historyDisplay.verified'), "handleStartExam chặn chính thức khi chưa xác minh (kể cả deep-link/kiểm tra lại)");

console.log(`wp06-history-load: ${n} checks PASS`);
