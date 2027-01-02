// WP-06 Báo cáo load process: partial numbers (1 official / 1 practice)
// must never render as final after reload before Admin source +
// examAttempts are both confirmed and merged (15/5). Real loadState
// transitions + real gate + SSR first paint of AdminPanel reports.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const storage = new Map<string, string>();
const stub = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: (k: string) => { storage.delete(k); } };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: stub });
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: stub });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://deploy-preview-4--cdspct.netlify.app", hash: "#/quan-tri" } });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true } });

const { beginSources, applySettledSources } = await import("../src/utils/loadState");
const { reportLoadDisplay } = await import("../src/utils/reportLoad");
const AdminPanel = (await import("../src/components/AdminPanel")).default;

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; console.log(`PASS ${m}`); };
const disp = (states: any, admin = false, loading = true, snapshot = false) =>
  reportLoadDisplay({ examHistoryState: states.examHistory, adminSourceConfirmed: admin, reportLoading: loading, hasConfirmedSnapshot: snapshot });

// Partial examAttempts already on screen (1 official) is NOT confirmed.
const partial = [{ id: "a1", examId: "TEST-WP06", userId: "u1", score: 4, assessmentType: "official" }];
let states: any = {};
ok(!disp(states).showNumbers && disp(states).mode === "loading", "idle: không hiện số một phần");
states = beginSources(states, ["examHistory"]);
let resolveSlow!: (v: any) => void;
const slow = new Promise<any>(r => { resolveSlow = r; });
let settled = false; void slow.then(() => { settled = true; });
ok(!disp(states).showNumbers && !settled, "API examAttempts chậm: vẫn chỉ trạng thái tải");
ok(/Đang tải và gộp/.test(disp(states).notice || ""), "đang tải/gộp hiện trạng thái tải rõ ràng");

// examAttempts confirmed but Admin merge of this report not done yet.
const full = Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, score: 5 }));
resolveSlow(full); await slow;
states = applySettledSources(states, { examHistory: { status: "fulfilled", value: full } }).states;
ok(!disp(states, false, true).showNumbers, "examAttempts xong nhưng nguồn Admin chưa gộp: chưa hiện số");
ok(!disp(states, true, true).showNumbers, "đang gộp nguồn Admin: chưa hiện số cuối");
const done = disp(states, true, false);
ok(done.verified && done.showNumbers && !done.staleNumbers && done.notice === null, "cả hai nguồn xác nhận: hiện số cuối 15/5");

// Reload with confirmed snapshot: old numbers only, labelled updating.
states = beginSources(states, ["examHistory"]);
const updating = disp(states, false, true, true);
ok(updating.mode === "updating" && updating.showNumbers && updating.staleNumbers
  && /bản đã xác nhận trước đó, chưa phải số cuối/.test(updating.notice || ""),
  "tải lại: số cũ gắn nhãn đang cập nhật, không phải số cuối");
ok(!disp(states, false, true, false).showNumbers, "kỳ mới chưa có bản xác nhận: không mượn số kỳ cũ");

// Error distinct from empty; retry; snapshot kept labelled.
states = applySettledSources(states, { examHistory: { status: "rejected", reason: new Error("timeout") } }).states;
const errOld = disp(states, false, false, true);
ok(errOld.mode === "error" && errOld.canRetry && errOld.showNumbers && errOld.staleNumbers
  && /lỗi tải, không phải chưa có dữ liệu/.test(errOld.notice || ""), "lỗi tải lại: giữ bản cũ gắn nhãn + thử lại");
const errNone = disp(states, false, false, false);
ok(errNone.mode === "error" && !errNone.showNumbers && errNone.canRetry, "lỗi chưa có bản xác nhận: không hiện 0/số một phần");
let emptyStates: any = beginSources({}, ["examHistory"]);
emptyStates = applySettledSources(emptyStates, { examHistory: { status: "fulfilled", value: [] } }).states;
ok(disp(emptyStates, true, false).verified, "trống thật đã xác nhận: hiện số 0 thật, khác lỗi tải");

// SSR first paint of real AdminPanel Báo cáo with partial attempts.
const admin: any = { id: "admin1", username: "phase01testlearner", fullName: "Phase01 Test Learner", role: "admin", accountStatus: "active", unitId: "YT" };
const render = (examAttemptsLoadState: any) => renderToStaticMarkup(React.createElement(AdminPanel, {
  currentUser: admin, topics: [], progress: [], questions: [],
  exams: [{ id: "TEST-WP06", bankId: "TEST-WP06", title: "TEST WP06 Kiem tra synthetic", assessmentType: "official", durationMinutes: 30, topicIds: [], status: "active" }],
  users: [], units: [], onUpdateUserStatus: () => {},
  quizAttempts: [], examAttempts: partial, examAttemptsLoadState,
  onRetryExamAttempts: () => {}, activeSection: "reports", embedded: true,
} as any));
for (const [label, state] of [["idle", undefined],
  ["loading", { status: "loading", data: null, error: "", updatedAt: null }],
  ["stale", { status: "stale", data: partial, error: "", updatedAt: null }],
  ["success-chưa-gộp-Admin", { status: "success", data: partial, error: "", updatedAt: "2026-12-29T12:00:00+07:00" }]] as const) {
  const html = render(state);
  ok(html.includes("Đang tải và gộp số liệu báo cáo")
    && !html.includes("Lượt kiểm tra chính thức") && !html.includes("Lượt nộp ôn tập")
    && !html.includes("Quân số hiện tại thuộc phạm vi lọc"),
    `first paint ${label}: chỉ trạng thái tải, không số một phần`);
}
const errHtml = render({ status: "error", data: null, error: "x", updatedAt: null });
ok(errHtml.includes("Thử lại tải kết quả") && errHtml.includes("không phải chưa có dữ liệu")
  && !errHtml.includes("Lượt kiểm tra chính thức"), "first paint error: lỗi tải + thử lại, không số");

// Wiring: gate + no clear-to-partial + both mounts pass full state.
const panel = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
ok(panel.includes("reportLoadDisplay({") && panel.includes("examGateRef.current") && panel.includes("hasPartialSnapshot"),
  "Báo cáo: mục kết quả chờ cổng lịch sử, mục đủ nguồn hiện dần, xuất chờ xác nhận đủ");
ok(panel.includes("setReportConfirmedKey(loadKey)") && panel.includes("reportModuleCache"),
  "chỉ đánh dấu xác nhận/xuất khi mọi nguồn của loại báo cáo đã về; cache module giữ bản đã xác nhận");
ok(panel.includes("reportDisplay.showNumbers && report.sections.map")
  && panel.includes("disabled={!reportDisplay.verified"),
  "chỉ số/mục/xuất CSV đều chờ xác nhận");
ok((app.match(/examAttemptsLoadState=\{sourceStates\.examHistory\}/g) || []).length >= 2,
  "App truyền đầy đủ sourceStates.examHistory ở cả hai mount Admin");

console.log(`wp06-report-load: ${n} checks PASS`);
