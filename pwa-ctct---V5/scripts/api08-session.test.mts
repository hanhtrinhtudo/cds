// API-08 session isolation: a task bound to account A (userId + token +
// generation) must never apply/send/confirm into account B's session after
// a logout/switch, and A's queue must survive untouched for A's next login.
// Behavioral: real apiClient guard, offlineSyncQueue, pendingSync,
// reviewService, persistence/analytics direct-fetch guards with fake
// storage/senders/fetch. No network, no Production.
// Run: npx tsx scripts/api08-session.test.mts
import assert from "node:assert/strict";

class MemoryStorage {
  map = new Map<string, string>();
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) { this.map.set(key, String(value)); }
  removeItem(key: string) { this.map.delete(key); }
}
const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;
(globalThis as any).window = globalThis;
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://app.example" } });

const { apiClient, bindSession, isSessionCurrent, runIfSessionCurrent } =
  await import("../src/services/apiClient.ts");
const { offlineSyncQueue } = await import("../src/services/offlineSyncQueue.ts");
const { submitPendingFirst, analyticsEventForConfirmedItem } = await import("../src/services/pendingSync.ts");
const { reviewService } = await import("../src/services/reviewService.ts");
const { persistenceService } = await import("../src/services/persistenceService.ts");
const { analyticsService } = await import("../src/services/analyticsService.ts");

const A = "userA", B = "userB", TOKEN_A = "token-a", TOKEN_B = "token-b";
const login = (userId: string, token: string) => {
  apiClient.setAuthToken(token);
  storage.setItem("current_user", JSON.stringify({ id: userId }));
  reviewService.setCurrentUser(userId);
};
const logout = () => {
  apiClient.clearAuthToken();
  storage.removeItem("current_user");
  reviewService.clearCurrentUser();
};
const reset = () => { logout(); storage.map.clear(); reviewService.clearCurrentUser(); };
const gate = () => {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
};
const confirmRow = (item: any) => ({
  item: item.type === "progress.upsert"
    ? { topicId: item.payload.topicId, userId: item.userId }
    : item.type === "bookmark.toggle"
      ? { resourceId: item.payload.resourceId, active: item.payload.active, userId: item.userId }
      : { attemptId: item.payload.attemptId, userId: item.userId },
});
const reviewPayload = (attemptId: string) => ({
  sourceType: "practice", attemptId, title: "Ôn tập", submittedAt: "2026-12-26T08:00:00.000Z",
  score: 8, total: 10, correct: 8, wrong: 2, skip: 0, answers: [],
});
const pack = (userId: string, attemptId: string) => ({
  userId, sourceType: "practice" as const, attemptId, title: "Ôn tập",
  submittedAt: "2026-12-26T08:00:00.000Z", score: 8, total: 10, correct: 8, wrong: 2, skip: 0, answers: [],
});

// ===== 1. A loading -> logout -> B login: A's result is discarded =====
{
  reset(); login(A, TOKEN_A);
  const bindingA = bindSession(A);
  assert.equal(isSessionCurrent(bindingA), true);

  // In-flight apiClient read bound to A.
  const held = gate();
  let fetchCalls = 0;
  (globalThis as any).fetch = async () => {
    fetchCalls++;
    await held.promise;
    return new Response(JSON.stringify({ id: A }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const inflight = apiClient.get<any>("/api/auth/me");
  const inflightAssertion = assert.rejects(inflight, (e: any) => e.code === "SESSION_CHANGED");

  // Deferred source apply (runSources pattern) bound to A.
  const ui: string[] = ["B-screen"];
  const deferredApply = (async () => { await held.promise; return runIfSessionCurrent(bindingA, () => ui.push("A-data")); })();
  await new Promise(resolve => setImmediate(resolve)); // request actually in flight
  assert.equal(fetchCalls, 1);

  logout(); login(B, TOKEN_B);
  assert.equal(isSessionCurrent(bindingA), false);
  assert.equal(isSessionCurrent(bindSession(A)), false, "binding for A born after switch is stale");
  assert.equal(isSessionCurrent(bindSession(B)), true);
  held.release();
  await inflightAssertion;
  assert.equal(await deferredApply, false, "stale apply must not run");
  assert.deepEqual(ui, ["B-screen"], "B UI untouched by A's late result");
  assert.equal(fetchCalls, 1, "no retry re-sent under B's token");
  console.log("PASS API08-1 A loading, logout, B login: result discarded, no re-send");
}

// ===== 2. A deferred hydration after B login: no flush, no setCurrentUser(A) =====
{
  reset(); login(A, TOKEN_A);
  const bindingA = bindSession(A);
  offlineSyncQueue.enqueue(A, "review.save", reviewPayload("rev_2"), "rev_2");
  const queueBefore = storage.getItem("ptkv_offline_sync_queue_v1");

  logout(); login(B, TOKEN_B);
  reviewService.saveReviewPack(pack(B, "rev_b"));

  // App hydratePersistenceData guard: stale binding returns before
  // setCurrentUser/flush; the queue-level guard is the second wall.
  let sends = 0;
  const flushed = await offlineSyncQueue.flushQueue(TOKEN_B, A, async (item: any) => { sends++; return confirmRow(item); },
    { force: true, isCurrent: () => isSessionCurrent(bindingA) });
  assert.equal(sends, 0, "A queue never flushed with B token");
  assert.equal(flushed.succeeded, 0);
  assert.equal(storage.getItem("ptkv_offline_sync_queue_v1"), queueBefore, "A queue byte-identical (no dead-letter revival)");

  // Review hydration for A cannot steal B's active slot/cache.
  reviewService.hydrateRemoteReviews(A, [{ ...pack(A, "rev_2"), syncStatus: "confirmed" }]);
  assert.deepEqual(reviewService.getReviewHistory(), [], "A reviews not in B history");
  assert.deepEqual(reviewService.getPendingReviews().map(p => p.attemptId), ["rev_b"], "still B's session");

  // Direct-fetch services refuse the stale token before any fetch.
  let fetches = 0;
  (globalThis as any).fetch = async () => { fetches++; throw new Error("must not fetch"); };
  await assert.rejects(persistenceService.getProgress(TOKEN_A), (e: any) => e.code === "SESSION_CHANGED");
  await assert.rejects(persistenceService.saveReview(TOKEN_A, reviewPayload("rev_2") as any), (e: any) => e.code === "SESSION_CHANGED");
  await assert.rejects(analyticsService.logEvent(TOKEN_A, { eventType: "TAB_OPEN" }), (e: any) => e.code === "SESSION_CHANGED");
  await assert.rejects(analyticsService.health(TOKEN_A), (e: any) => e.code === "SESSION_CHANGED");
  assert.equal(fetches, 0, "deferred analytics/persistence sends after switch: none");
  console.log("PASS API08-2 deferred hydration A after B: no flush with B token, no setCurrentUser(A), no stale fetch");
}

// ===== 3. A syncing, B logs in before response: server A once, callback silent under B =====
{
  reset(); login(A, TOKEN_A);
  const bindingA = bindSession(A);
  reviewService.saveReviewPack(pack(A, "rev_3"));
  const serverRecords = new Map<string, any>();
  let sends = 0;
  const held = gate();
  let entered!: () => void;
  const senderEntered = new Promise<void>(resolve => { entered = resolve; });
  const uiMerges: string[] = [];
  const analytics: string[] = [];
  const outcomePromise = submitPendingFirst({
    userId: A, type: "review.save", payload: reviewPayload("rev_3"), idempotencyKey: "rev_3",
    token: bindingA.token, isCurrent: () => isSessionCurrent(bindingA),
    send: async (item: any) => {
      sends++; entered();
      await held.promise; // response arrives after the switch
      if (!serverRecords.has(item.payload.attemptId)) serverRecords.set(item.payload.attemptId, { userId: item.userId });
      return confirmRow(item);
    },
    onConfirmed: (item: any) => {
      uiMerges.push(item.id);
      const event = analyticsEventForConfirmedItem(item);
      if (event) analytics.push(String(event.eventId));
      reviewService.markReviewConfirmed("practice", "rev_3", item.userId);
    },
  });
  await senderEntered;
  // A second A item queued while the first is in flight.
  offlineSyncQueue.enqueue(A, "progress.upsert", { topicId: "t_3", status: "COMPLETED", progressPercent: 100 }, "t_3");
  logout(); login(B, TOKEN_B);
  reviewService.saveReviewPack(pack(B, "rev_3")); // same attemptId, B's own pending pack
  held.release();
  const outcome = await outcomePromise;

  assert.equal(sends, 1, "exactly one send, of A's item under A's session");
  assert.deepEqual([...serverRecords.values()], [{ userId: A }], "server record belongs to A, once");
  assert.deepEqual(uiMerges, [], "no UI merge into B");
  assert.deepEqual(analytics, [], "no analytics emitted under B");
  assert.deepEqual(reviewService.getReviewHistory(), [], "B review not confirmed by A's callback");
  assert.deepEqual(reviewService.getPendingReviews().map(p => p.userId), [B], "B pack still pending");
  reviewService.markReviewConfirmed("practice", "rev_3", A); // direct stale callback
  assert.deepEqual(reviewService.getReviewHistory(), [], "markReviewConfirmed(expected=A) is a no-op under B");
  const remainingA = offlineSyncQueue.list(A);
  assert.equal(remainingA.length, 1, "confirmed item retired; queued-behind item preserved");
  assert.equal(remainingA[0].type, "progress.upsert");
  assert.equal(remainingA[0].attempts, 0, "unsent item burned no attempt");
  assert.equal(outcome.status, "confirmed");
  console.log("PASS API08-3 sync in flight across switch: A recorded once, callback/UI/analytics/review silent under B");
}

// ===== 4. A waiting retry, switch B: A queue untouched, B flush sends only B =====
{
  reset(); login(A, TOKEN_A);
  const bindingA = bindSession(A);
  offlineSyncQueue.enqueue(A, "quizAttempt.save", {
    attemptId: "qa_4", quizType: "practice", score: 5, correct: 5, wrong: 5, skip: 0, total: 10,
    answers: {}, submittedAt: "2026-12-26T08:00:00.000Z",
  }, "qa_4");
  const failed = await offlineSyncQueue.flushQueue(TOKEN_A, A, async () => {
    throw Object.assign(new Error("offline"), { code: "NETWORK_ERROR", retryable: true });
  }, { isCurrent: () => isSessionCurrent(bindingA) });
  assert.equal(failed.failed, 1);
  const aBefore = JSON.stringify(offlineSyncQueue.list(A));
  assert.equal(offlineSyncQueue.list(A)[0].attempts, 1);
  assert.ok(offlineSyncQueue.list(A)[0].nextAttemptAt, "waiting for retry backoff");

  logout(); login(B, TOKEN_B);
  const bindingB = bindSession(B);
  offlineSyncQueue.enqueue(B, "progress.upsert", { topicId: "t_b", status: "IN_PROGRESS", progressPercent: 40 }, "t_b");
  const sentUsers: string[] = [];
  const flushedB = await offlineSyncQueue.flushQueue(TOKEN_B, B, async (item: any) => {
    sentUsers.push(item.userId); return confirmRow(item);
  }, { force: true, isCurrent: () => isSessionCurrent(bindingB) });
  assert.deepEqual(sentUsers, [B], "B flush sends only B items");
  assert.equal(flushedB.succeeded, 1);
  assert.equal(offlineSyncQueue.list(B).length, 0);
  assert.equal(JSON.stringify(offlineSyncQueue.list(A)), aBefore, "A queue untouched by B flush (attempts/backoff intact)");

  // Even a forced stale flush attempt for A under B's token sends nothing.
  let staleSends = 0;
  await offlineSyncQueue.flushQueue(TOKEN_B, A, async (item: any) => { staleSends++; return confirmRow(item); },
    { force: true, isCurrent: () => isSessionCurrent(bindingA) });
  assert.equal(staleSends, 0);
  assert.equal(JSON.stringify(offlineSyncQueue.list(A)), aBefore);
  console.log("PASS API08-4 A waiting retry: queue preserved untouched, B flush only B");
}

// ===== 5. A relogin resumes sync exactly once (even with the same token string) =====
{
  reset(); login(A, TOKEN_A);
  const bindingA1 = bindSession(A);
  offlineSyncQueue.enqueue(A, "review.save", reviewPayload("rev_5"), "rev_5");
  logout(); login(B, TOKEN_B);
  offlineSyncQueue.enqueue(B, "progress.upsert", { topicId: "t_b5", status: "COMPLETED", progressPercent: 100 }, "t_b5");
  await offlineSyncQueue.flushQueue(TOKEN_B, B, async (item: any) => confirmRow(item),
    { isCurrent: () => isSessionCurrent(bindSession(B)) });
  assert.equal(offlineSyncQueue.list(A).length, 1, "A item still waiting through B session");

  logout(); login(A, TOKEN_A); // same token string, new generation
  assert.equal(isSessionCurrent(bindingA1), false, "old binding stale despite identical token");
  const bindingA2 = bindSession(A);
  assert.equal(isSessionCurrent(bindingA2), true);
  const serverRecords = new Map<string, any>();
  let sends = 0, callbacks = 0;
  const send = async (item: any) => {
    sends++;
    if (!serverRecords.has(item.payload.attemptId)) serverRecords.set(item.payload.attemptId, { userId: item.userId });
    return confirmRow(item);
  };
  const first = await offlineSyncQueue.flushQueue(TOKEN_A, A, send,
    { force: true, isCurrent: () => isSessionCurrent(bindingA2), onConfirmed: () => { callbacks++; } });
  assert.equal(first.succeeded, 1);
  assert.equal(sends, 1);
  assert.equal(callbacks, 1, "confirmed callback exactly once, under A");
  assert.equal(serverRecords.size, 1);
  assert.equal(offlineSyncQueue.list(A).length, 0);
  const second = await offlineSyncQueue.flushQueue(TOKEN_A, A, send,
    { force: true, isCurrent: () => isSessionCurrent(bindingA2), onConfirmed: () => { callbacks++; } });
  assert.equal(second.succeeded, 0);
  assert.equal(sends, 1, "re-flush sends nothing again");
  assert.equal(callbacks, 1);
  console.log("PASS API08-5 A relogin resumes sync exactly once");
}

console.log("API08 session isolation: 5/5 scenarios PASS");
