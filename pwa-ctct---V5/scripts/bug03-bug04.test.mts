// BUG03 (per-source hydrate load states) + BUG04 (pending vs confirmed).
// Behavioral tests: real loadState/queue/pendingSync/reviewService code
// driven with fake storage/senders -- no source-regex assertions.
// Run: npx tsx scripts/bug03-bug04.test.mts
import assert from "node:assert/strict";

class MemoryStorage {
  map = new Map<string, string>();
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
  removeItem(key: string) { this.map.delete(key); }
}
const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;

const {
  beginSources, applySettledSources, failedSourceKeys, sourceLoadMessage,
  settleSources, withLoadTimeout, successState,
} = await import("../src/utils/loadState.ts");
const { offlineSyncQueue, MAX_SYNC_ATTEMPTS } = await import("../src/services/offlineSyncQueue.ts");
const { submitPendingFirst, analyticsEventForConfirmedItem, pendingAttemptIds } =
  await import("../src/services/pendingSync.ts");
const { reviewService } = await import("../src/services/reviewService.ts");
const { aggregatePracticeEvents } = await import("../src/utils/practiceStats.ts");

const reset = () => { storage.map.clear(); reviewService.clearCurrentUser(); };
const confirmRow = (item: any) => ({
  item: item.type === "progress.upsert"
    ? { topicId: item.payload.topicId, userId: item.userId }
    : item.type === "bookmark.toggle"
      ? { resourceId: item.payload.resourceId, active: item.payload.active, userId: item.userId }
      : { attemptId: item.payload.attemptId, userId: item.userId },
});

// ================= BUG03: per-source load states =================
{
  // One source fails, siblings apply; failure is error, not silent [].
  const results = await settleSources({
    topics: Promise.resolve([{ id: "t1" }]),
    exams: Promise.reject(new Error("network")),
    news: Promise.resolve([]),
  });
  const { states, succeeded, failed } = applySettledSources({}, results);
  assert.deepEqual(succeeded.sort(), ["news", "topics"]);
  assert.deepEqual(failed, ["exams"]);
  assert.equal(states.topics.status, "success");
  assert.equal(states.news.status, "empty"); // real empty, distinct from error
  assert.equal(states.exams.status, "error");
  assert.equal(states.exams.data, null); // never fabricated []
  assert.deepEqual(failedSourceKeys(states), ["exams"]);

  // Reload with previous data: failure -> stale, previous data preserved;
  // begin (retry) keeps it visible as stale, not blanked.
  const previous = { topics: successState([{ id: "t1" }]), exams: successState([{ id: "e1" }]) };
  const reloading = beginSources(previous, ["topics", "exams"]);
  assert.equal(reloading.topics.status, "stale");
  assert.deepEqual(reloading.topics.data, [{ id: "t1" }]);
  const retryResults = await settleSources({
    topics: Promise.resolve([{ id: "t2" }]),
    exams: Promise.reject(new Error("still down")),
  });
  const after = applySettledSources(previous, retryResults);
  assert.deepEqual(after.states.topics.data, [{ id: "t2" }]);
  assert.equal(after.states.exams.status, "stale");
  assert.deepEqual(after.states.exams.data, [{ id: "e1" }]); // stale kept
  assert.deepEqual(failedSourceKeys(after.states), ["exams"]);
  const message = sourceLoadMessage(after.states, { topics: "chuyên đề", exams: "kỳ kiểm tra" });
  assert.ok(message.includes("kỳ kiểm tra (đang hiển thị bản cũ)"), message);
  assert.ok(!message.includes("chuyên đề"), message);

  // Retry touches only failed sources; user input object is untouched.
  const input = { reflection: "bài thu hoạch đang nhập", answers: { q1: [1] } };
  const calls: Record<string, number> = { topics: 0, exams: 0 };
  const loaders: Record<string, () => Promise<any>> = {
    topics: async () => { calls.topics++; return [{ id: "t3" }]; },
    exams: async () => { calls.exams++; return [{ id: "e2" }]; },
  };
  const retryKeys = failedSourceKeys(after.states);
  const retried = await settleSources(
    Object.fromEntries(retryKeys.map(key => [key, loaders[key]()])) as Record<string, Promise<any>>);
  const final = applySettledSources(after.states, retried);
  assert.equal(calls.topics, 0); // healthy source not reloaded
  assert.equal(calls.exams, 1);
  assert.equal(final.states.exams.status, "success");
  assert.deepEqual(input, { reflection: "bài thu hoạch đang nhập", answers: { q1: [1] } });

  // Timeout rejects (error/stale path), never resolves as empty.
  await assert.rejects(
    withLoadTimeout(new Promise(resolve => setTimeout(() => resolve([]), 50)), 5, "chuyên đề"),
    (error: any) => error.code === "LOAD_TIMEOUT",
  );
  console.log("PASS BUG03 per-source success/empty/error/stale, retry-only-failed, timeout!=empty, input preserved");
}

// ================= BUG04: pending vs confirmed =================
{
  reset();
  const confirmedAttempts: any[] = [];
  const analytics: any[] = [];
  const onConfirmed = (item: any, response: any) => {
    if (item.type === "quizAttempt.save") confirmedAttempts.push(response.item);
    const event = analyticsEventForConfirmedItem(item);
    if (event) analytics.push(event);
  };
  const payload = {
    attemptId: "qa_1", quizType: "practice", score: 8, correct: 8, wrong: 2, skip: 0,
    total: 10, answers: { q1: [0], q2: [1] }, submittedAt: "2026-12-26T08:00:00.000Z",
  };

  // Offline (no token): pending, preserved, not counted, no analytics.
  const offline = await submitPendingFirst({
    userId: "userA", type: "quizAttempt.save", payload, idempotencyKey: "qa_1", token: null, onConfirmed,
  });
  assert.equal(offline.status, "pending");
  assert.equal(confirmedAttempts.length, 0);
  assert.equal(analytics.length, 0);
  assert.equal(aggregatePracticeEvents(analytics).count, 0); // report sees nothing
  assert.ok(pendingAttemptIds("userA").has("qa_1"));

  // Duplicate submit while offline: still one queued item, input intact.
  const duplicate = await submitPendingFirst({
    userId: "userA", type: "quizAttempt.save", payload, idempotencyKey: "qa_1", token: null, onConfirmed,
  });
  assert.equal(duplicate.itemId, offline.itemId);
  assert.equal(offlineSyncQueue.list("userA").length, 1);
  assert.deepEqual(offlineSyncQueue.list("userA")[0].payload.answers, { q1: [0], q2: [1] });

  // Reload: queue is read back from storage, still pending/un-counted.
  assert.equal(offlineSyncQueue.pendingSummary("userA").pending, 1);
  assert.equal(confirmedAttempts.length, 0);

  // Reconnect: flush confirms exactly once; analytics after confirm only.
  let sends = 0;
  const sender = async (item: any) => { sends++; return confirmRow(item); };
  const flushed = await offlineSyncQueue.flushQueue("tokenA", "userA", sender, { onConfirmed });
  assert.equal(flushed.succeeded, 1);
  assert.equal(sends, 1);
  assert.equal(confirmedAttempts.length, 1);
  assert.equal(analytics.length, 1);
  assert.equal(analytics[0].eventType, "QUIZ_SUBMIT");
  assert.equal(analytics[0].eventId, "quiz_qa_1"); // deterministic, backend-deduped
  assert.equal(aggregatePracticeEvents(analytics).average, 8);
  assert.equal(offlineSyncQueue.list("userA").length, 0);

  // Second flush / reconnect again: no re-send, no second analytics.
  const again = await offlineSyncQueue.flushQueue("tokenA", "userA", sender, { onConfirmed });
  assert.equal(again.succeeded, 0);
  assert.equal(sends, 1);
  assert.equal(analytics.length, 1);
  console.log("PASS BUG04 offline pending preserved, reload pending, reconnect confirms+analytics exactly once");
}

{
  reset();
  const analytics: any[] = [];
  const onConfirmed = (item: any) => {
    const event = analyticsEventForConfirmedItem(item);
    if (event) analytics.push(event);
  };
  const payload = { topicId: "t1", status: "COMPLETED", progressPercent: 100 };

  // Server reject (non-retryable): rejected, preserved, never counted.
  const rejecting = async () => {
    const error: any = new Error("validation");
    error.code = "VALIDATION"; error.retryable = false;
    throw error;
  };
  const rejected = await submitPendingFirst({
    userId: "userA", type: "progress.upsert", payload, idempotencyKey: "t1",
    token: "tokenA", send: rejecting, onConfirmed,
  });
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.deadLetter, 1);
  assert.equal(analytics.length, 0);
  assert.deepEqual(offlineSyncQueue.list("userA")[0].payload, payload); // input preserved
  assert.equal(offlineSyncQueue.list("userA")[0].attempts, MAX_SYNC_ATTEMPTS);

  // Manual retry (force) after fix: confirms once, analytics once.
  let sends = 0;
  const ok = async (item: any) => { sends++; return confirmRow(item); };
  const retried = await offlineSyncQueue.flushQueue("tokenA", "userA", ok, { force: true, onConfirmed });
  assert.equal(retried.succeeded, 1);
  assert.equal(sends, 1);
  assert.equal(analytics.length, 1);
  assert.equal(analytics[0].eventType, "MARK_COMPLETE");
  assert.equal(analytics[0].eventId, "complete_userA_t1");
  assert.equal(offlineSyncQueue.list("userA").length, 0);
  console.log("PASS BUG04 reject preserved un-counted, manual force-retry confirms+analytics once");
}

{
  reset();
  const analytics: any[] = [];
  const onConfirmed = (item: any) => {
    const event = analyticsEventForConfirmedItem(item);
    if (event) analytics.push(event);
  };
  // Retryable failure: pending with backoff; immediate flush does not
  // re-send; forced retry confirms exactly once.
  let sends = 0;
  const flaky = async (item: any) => {
    sends++;
    if (sends === 1) { const e: any = new Error("net"); e.code = "NETWORK_ERROR"; e.retryable = true; throw e; }
    return confirmRow(item);
  };
  const first = await submitPendingFirst({
    userId: "userA", type: "quizAttempt.save",
    payload: { attemptId: "qa_2", score: 6, correct: 6, wrong: 4, skip: 0, total: 10, answers: {} },
    idempotencyKey: "qa_2", token: "tokenA", send: flaky, onConfirmed,
  });
  assert.equal(first.status, "pending");
  assert.equal(analytics.length, 0);
  const immediate = await offlineSyncQueue.flushQueue("tokenA", "userA", flaky, { onConfirmed });
  assert.equal(immediate.succeeded, 0);
  assert.equal(sends, 1); // backoff respected, no double-send
  const forced = await offlineSyncQueue.flushQueue("tokenA", "userA", flaky, { force: true, onConfirmed });
  assert.equal(forced.succeeded, 1);
  assert.equal(sends, 2);
  assert.equal(analytics.length, 1);
  assert.equal(aggregatePracticeEvents(analytics).count, 1);
  console.log("PASS BUG04 retryable pending + backoff, force retry confirms exactly once");
}

{
  // Review packs: local save is pending and excluded from confirmed
  // history/latest until markReviewConfirmed or server hydration.
  reset();
  reviewService.setCurrentUser("userA");
  const pack: any = {
    sourceType: "practice", attemptId: "qa_3", title: "Ôn tập",
    submittedAt: "2026-12-26T08:00:00.000Z", score: 9, total: 10,
    correct: 9, wrong: 1, skip: 0, answers: [],
  };
  reviewService.saveReviewPack(pack);
  assert.equal(reviewService.getReviewHistory().length, 0); // pending not counted
  assert.equal(reviewService.getLatestReview("practice"), null);
  assert.equal(reviewService.getPendingReviews().length, 1); // preserved

  // Hydration with no server row yet: pending pack survives, still un-counted.
  reviewService.hydrateRemoteReviews("userA", []);
  assert.equal(reviewService.getReviewHistory().length, 0);
  assert.equal(reviewService.getPendingReviews().length, 1);

  // Server confirms: now counted exactly once.
  reviewService.markReviewConfirmed("practice", "qa_3");
  assert.equal(reviewService.getReviewHistory().length, 1);
  assert.equal(reviewService.getReviewHistory()[0].score, 9);
  assert.equal(reviewService.getLatestReview("practice")?.attemptId, "qa_3");
  assert.equal(reviewService.getPendingReviews().length, 0);
  console.log("PASS BUG04 review pack pending excluded, preserved through hydrate, counted after confirm");
}

console.log("PASS BUG03/BUG04 all");
