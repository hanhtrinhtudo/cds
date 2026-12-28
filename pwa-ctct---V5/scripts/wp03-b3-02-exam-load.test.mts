// BUG-B3-02 behavioral tests: Admin exam load via listBanks.
// Drives the real examBankLoad + loadState code with a fake fetch —
// request/token/endpoint/response, timeout, cache, retry, no-zero on
// failure, preserve-loaded, 2 TEST exams, report selectability,
// reload/new session. No network, no Production.
import assert from "node:assert/strict";
import {
  EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS, EXAM_SOURCE_TIMEOUT_MS,
  ExamLoadError, combineExamSources, createSharedBankListLoader,
  examBanksFromPayload, examLoadDisplay, examSessionFingerprint,
  mergeExamLists, postTestExamAction,
} from "../src/utils/examBankLoad.ts";
import {
  applySettledSources, beginSources, failedSourceKeys, successState, withLoadTimeout,
} from "../src/utils/loadState.ts";
// WP-06 FIX-07: real TEST pin literal exists only in a deploy-preview
// bundle; this behavioral test uses a synthetic pinned endpoint.
const VERIFIED_TEST_BACKEND_URL = "https://test-pin.example/exec";

let passed = 0;
const ok = (name: string) => { passed++; console.log(`PASS ${name}`); };

// The 2 published TEST exams (future/closed + main/open) as listBanks
// serves them; mock mode serves an empty list on TEST.
const testBanks = [
  { bankId: "exam-future", title: "Kiểm tra TEST (sắp tới)", mode: "exam", status: "closed" },
  { bankId: "exam-main", title: "Kiểm tra TEST (chính)", mode: "exam", status: "open" },
];
const testExams = testBanks.map(bank => ({ id: bank.bankId, title: bank.title, assessmentType: "official" }));
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ---------- request / token / endpoint / response ----------
{
  const calls: Array<{ url: string; init: any }> = [];
  const fetchFn = async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return jsonResponse({ ok: true, banks: testBanks });
  };
  const payload = await postTestExamAction<any>({
    endpoint: VERIFIED_TEST_BACKEND_URL, action: "listBanks",
    mode: "official", token: "tok-admin", fetchFn: fetchFn as any,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, VERIFIED_TEST_BACKEND_URL, "pinned TEST endpoint only");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.cache, "no-store");
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body, { action: "listBanks", mode: "official", token: "tok-admin" },
    "action+mode+session token in body, never in URL");
  assert.ok(!calls[0].url.includes("tok-admin"));
  const banks = examBanksFromPayload<any>(payload);
  assert.deepEqual(banks.map(b => b.bankId), ["exam-future", "exam-main"], "2 TEST exams");
  ok("B3-02 request/token/endpoint/response: POST listBanks to pinned TEST, 2 exams parsed");

  // Missing token/endpoint fail fast, no round-trip.
  let fetched = 0;
  const counting = async () => { fetched++; return jsonResponse({ ok: true, banks: [] }); };
  await assert.rejects(
    postTestExamAction({ endpoint: VERIFIED_TEST_BACKEND_URL, action: "listBanks", mode: "official", token: null, fetchFn: counting as any }),
    (e: any) => e instanceof ExamLoadError && e.code === "SESSION_EXPIRED" && e.retryable === false);
  await assert.rejects(
    postTestExamAction({ endpoint: "", action: "listBanks", mode: "official", token: "t", fetchFn: counting as any }),
    (e: any) => e.code === "BACKEND_NOT_CONFIGURED" && e.retryable === false);
  assert.equal(fetched, 0);
  ok("B3-02 missing token/endpoint fail fast without a request");
}

// ---------- envelope / HTTP / shape / timeout classification ----------
{
  const attempt = (fetchFn: any, timeoutMs = 1_000) => postTestExamAction({
    endpoint: VERIFIED_TEST_BACKEND_URL, action: "listBanks",
    mode: "official", token: "tok", fetchFn, timeoutMs,
  });
  // HTTP 200 + ok:false is a failure, auth codes never auto-retry.
  await assert.rejects(
    attempt(async () => jsonResponse({ ok: false, code: "SESSION_EXPIRED", error: "Phiên đăng nhập đã hết hạn." })),
    (e: any) => e.code === "SESSION_EXPIRED" && e.retryable === false);
  await assert.rejects(
    attempt(async () => jsonResponse({ ok: false, code: "FORBIDDEN", error: "Không đủ quyền." })),
    (e: any) => e.code === "FORBIDDEN" && e.retryable === false);
  // Transient HTTP/envelope/network failures are retryable.
  await assert.rejects(
    attempt(async () => jsonResponse({ ok: false, code: "SERVER_ERROR", error: "boom" }, 503)),
    (e: any) => e.retryable === true);
  await assert.rejects(
    attempt(async () => { throw new TypeError("fetch failed"); }),
    (e: any) => e.code === "NETWORK_ERROR" && e.retryable === true);
  await assert.rejects(
    attempt(async () => new Response("<html>not json</html>", { status: 200 })),
    (e: any) => e.code === "INVALID_RESPONSE" && e.retryable === true);
  // banks must be an array; a real empty array is a real empty.
  assert.deepEqual(examBanksFromPayload({ ok: true, banks: [] }), []);
  assert.throws(() => examBanksFromPayload({ ok: true }), (e: any) => e.code === "INVALID_RESPONSE");
  assert.throws(() => examBanksFromPayload({ ok: true, banks: "2" }), (e: any) => e.code === "INVALID_RESPONSE");
  // Hung request aborts as EXAM_TIMEOUT (manual retry owns the next try).
  const hung = (_url: any, init: any) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  });
  await assert.rejects(attempt(hung, 20), (e: any) => e.code === "EXAM_TIMEOUT" && e.retryable === false);
  ok("B3-02 envelope/HTTP/shape/timeout are typed failures, auth never auto-retries");
}

// ---------- timeout budget: slow-but-healthy response is applied ----------
{
  assert.ok(EXAM_SOURCE_TIMEOUT_MS > EXAM_BANK_LIST_ATTEMPT_TIMEOUT_MS * 2,
    "App exams budget must cover attempt + auto-retry, not discard at 8s");
  const slow = new Promise(resolve => setTimeout(() => resolve(testExams), 40));
  assert.deepEqual(await withLoadTimeout(slow, 200, "kỳ kiểm tra"), testExams,
    "slow healthy listBanks resolves inside the exams budget");
  await assert.rejects(
    withLoadTimeout(new Promise(resolve => setTimeout(() => resolve([]), 40)), 10, "kỳ kiểm tra"),
    (e: any) => e.code === "LOAD_TIMEOUT", "timeout rejects, never resolves as empty");
  ok("B3-02 timeout budget covers slow listBanks; timeout != empty");
}

// ---------- shared in-flight / cache / retry / new session ----------
{
  let now = 1_000_000;
  const loader = createSharedBankListLoader<any[]>({
    freshMs: 15_000, retryDelayMs: 1, now: () => now,
    delay: async () => undefined,
  });
  const keyA = `${VERIFIED_TEST_BACKEND_URL}|official|${examSessionFingerprint("tok-a")}`;
  const keyB = `${VERIFIED_TEST_BACKEND_URL}|official|${examSessionFingerprint("tok-b")}`;
  assert.notEqual(keyA, keyB, "new session = new cache key");
  assert.ok(!keyA.includes("tok-a"), "cache key holds no raw token");

  let calls = 0;
  const load = async () => { calls++; await new Promise(r => setTimeout(r, 5)); return testBanks; };
  const [one, two] = await Promise.all([loader.load(keyA, load), loader.load(keyA, load)]);
  assert.equal(calls, 1, "concurrent App+Admin calls share one listBanks request");
  assert.deepEqual(one, testBanks); assert.deepEqual(two, testBanks);
  await loader.load(keyA, load);
  assert.equal(calls, 1, "fresh cache serves repeat navigation without refetch");
  now += 15_001;
  await loader.load(keyA, load);
  assert.equal(calls, 2, "expired cache refetches");
  await loader.load(keyB, load);
  assert.equal(calls, 3, "new session refetches, never serves previous session list");
  loader.clear();
  await loader.load(keyB, load);
  assert.equal(calls, 4, "cleared cache (login/logout/mutation) refetches");

  // Reload (fresh module state) refetches.
  const reloaded = createSharedBankListLoader<any[]>({ delay: async () => undefined });
  await reloaded.load(keyB, load);
  assert.equal(calls, 5, "page reload refetches");
  ok("B3-02 cache: shared in-flight, fresh hit, expiry/new-session/clear/reload refetch");
}
{
  const loader = createSharedBankListLoader<any[]>({ retryDelayMs: 1, delay: async () => undefined });
  // Transient failure auto-retries exactly once, then caches success.
  let flaky = 0;
  const banks = await loader.load("k-flaky", async () => {
    flaky++;
    if (flaky === 1) throw new ExamLoadError("503", { code: "HTTP_503", retryable: true });
    return testBanks;
  });
  assert.equal(flaky, 2); assert.deepEqual(banks, testBanks);
  // Auth failure does not auto-retry and is not cached: manual retry
  // reaches the server and can succeed (e.g. after re-login).
  let authCalls = 0;
  await assert.rejects(loader.load("k-auth", async () => {
    authCalls++;
    throw new ExamLoadError("expired", { code: "SESSION_EXPIRED", retryable: false });
  }), (e: any) => e.code === "SESSION_EXPIRED");
  assert.equal(authCalls, 1, "no auto-retry on auth failure");
  const recovered = await loader.load("k-auth", async () => { authCalls++; return testBanks; });
  assert.equal(authCalls, 2, "failure not cached; manual retry refetches");
  assert.deepEqual(recovered, testBanks);
  // Persistent transient failure: one auto-retry, then surfaces.
  let down = 0;
  await assert.rejects(loader.load("k-down", async () => {
    down++;
    throw new ExamLoadError("net", { code: "NETWORK_ERROR", retryable: true });
  }), (e: any) => e.code === "NETWORK_ERROR");
  assert.equal(down, 2, "exactly one auto-retry");
  ok("B3-02 retry: transient once, auth never, failures never cached");
}

// ---------- no zero on failure / partial / preserve loaded ----------
{
  // Official fails, mock succeeds empty (TEST), assessment fails:
  // failure with partial [], never an empty success.
  let caught: any;
  try {
    combineExamSources({
      exams: [],
      failures: [
        { source: "official", reason: new ExamLoadError("timeout", { code: "EXAM_TIMEOUT" }) },
        { source: "assessment", reason: new Error("503") },
      ],
    });
    assert.fail("must throw");
  } catch (error) { caught = error; }
  assert.ok(caught instanceof ExamLoadError);
  assert.deepEqual(caught.partial, []);
  assert.deepEqual(caught.failedSources, ["official", "assessment"]);

  // Folded through the real per-source load state: error, data null,
  // retryable via failedSourceKeys — not "empty".
  const { states, failed } = applySettledSources({}, {
    exams: { status: "rejected", reason: caught },
  });
  assert.equal(states.exams.status, "error");
  assert.equal(states.exams.data, null);
  assert.deepEqual(failed, ["exams"]);
  assert.deepEqual(failedSourceKeys(states), ["exams"]);

  const display = examLoadDisplay(states.exams, 0);
  assert.equal(display.failed, true);
  assert.ok(!display.heading.includes("(0)"), `heading must not show zero: ${display.heading}`);
  assert.match(display.notice || "", /lỗi tải, không phải chưa có kỳ/);
  assert.equal(display.reportPlaceholder, "Chưa tải được kỳ kiểm tra");
  ok("B3-02 official failure + empty mock = load error with retry, never zero");
}
{
  // Official listBanks fails but assessment loaded the 2 TEST exams:
  // partial carries them, Admin shows count + stale notice, report can
  // select either exam while the source stays flagged for retry.
  let caught: any;
  try {
    combineExamSources({
      exams: testExams,
      failures: [{ source: "official", reason: new ExamLoadError("timeout", { code: "EXAM_TIMEOUT" }) }],
    });
    assert.fail("must throw");
  } catch (error) { caught = error; }
  assert.deepEqual(caught.partial.map((e: any) => e.id), ["exam-future", "exam-main"]);
  const display = examLoadDisplay({ status: "error", error: "Chưa tải được kỳ kiểm tra." }, caught.partial.length);
  assert.equal(display.failed, true);
  assert.equal(display.heading, "KỲ KIỂM TRA (2)");
  assert.match(display.notice || "", /có thể chưa đầy đủ/);
  assert.equal(display.reportPlaceholder, null, "loaded exams stay selectable in report");
  const reportOptions = caught.partial.map((e: any) => e.id);
  assert.ok(reportOptions.includes("exam-main"), "report exam selectable from partial");
  ok("B3-02 partial load: 2 TEST exams shown/selectable, source flagged stale");
}
{
  // Full success: 2 exams, clean display, both selectable.
  const exams = combineExamSources({ exams: testExams, failures: [] });
  assert.equal(exams.length, 2);
  const display = examLoadDisplay(successState(exams), exams.length);
  assert.deepEqual([display.failed, display.heading, display.notice, display.reportPlaceholder],
    [false, "KỲ KIỂM TRA (2)", null, null]);
  // Real server-empty is the only "(0)".
  const empty = examLoadDisplay(successState([] as any[]), 0);
  assert.equal(empty.heading, "KỲ KIỂM TRA (0)");
  assert.match(empty.notice || "", /Chưa có kỳ kiểm tra nào trong dữ liệu đã tải/);
  // First load in flight: loading, not zero.
  const loading = examLoadDisplay({ status: "loading", error: "" }, 0);
  assert.equal(loading.loading, true);
  assert.ok(!loading.heading.includes("(0)"));
  assert.equal(loading.reportPlaceholder, "Đang tải kỳ kiểm tra…");
  ok("B3-02 success/real-empty/loading displays are distinct");
}
{
  // Preserve loaded across a failed reload: previous 2 survive a
  // partial [] and merge with a partial fresh row (fresh wins).
  const previous = testExams;
  assert.deepEqual(mergeExamLists(previous, []).map(e => e.id), ["exam-future", "exam-main"]);
  const merged = mergeExamLists(previous, [
    { id: "exam-main", title: "Kiểm tra TEST (chính, đã đổi tên)", assessmentType: "official" },
    { id: "exam-new", title: "Kỳ mới", assessmentType: "official" },
  ]);
  assert.deepEqual(merged.map(e => e.id), ["exam-main", "exam-new", "exam-future"]);
  assert.equal(merged[0].title, "Kiểm tra TEST (chính, đã đổi tên)");

  // Load-state side: reload failure keeps previous data as stale.
  const before = { exams: successState(previous) };
  const begun = beginSources(before, ["exams"]);
  assert.equal(begun.exams.status, "stale");
  assert.deepEqual(begun.exams.data, previous, "reload does not blank loaded exams");
  const after = applySettledSources(before, {
    exams: { status: "rejected", reason: new ExamLoadError("down", { code: "NETWORK_ERROR", retryable: true }) },
  });
  assert.equal(after.states.exams.status, "stale");
  assert.deepEqual(after.states.exams.data, previous);
  assert.deepEqual(failedSourceKeys(after.states), ["exams"], "stale source stays retryable");
  const display = examLoadDisplay(after.states.exams, previous.length);
  assert.equal(display.heading, "KỲ KIỂM TRA (2)");
  assert.equal(display.reportPlaceholder, null);
  ok("B3-02 preserve loaded: failed reload keeps 2 exams visible/selectable");
}

console.log(`WP03 B3-02 EXAM LOAD PASS ${passed}/${passed}`);
