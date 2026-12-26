// WP02 D-E: offline sync queue durability + review cache isolation.
// Run: npx tsx scripts/wp02-de.test.mts
import assert from "node:assert/strict";

class MemoryStorage {
  map = new Map<string, string>();
  failWrites = false;
  getItem(key: string) { return this.map.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key: string) { this.map.delete(key); }
}
const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;

const { offlineSyncQueue, OFFLINE_SYNC_QUEUE_KEY, MAX_SYNC_ATTEMPTS, OfflineSyncQueueStorageError } =
  await import("../src/services/offlineSyncQueue");
const { reviewService, REVIEW_KEYS } = await import("../src/services/reviewService");

const reset = () => { storage.map.clear(); storage.failWrites = false; };
const confirm = (item: any) => ({
  item: item.type === "progress.upsert"
    ? { topicId: item.payload.topicId, userId: item.userId }
    : item.type === "bookmark.toggle"
      ? { ResourceID: item.payload.resourceId, Active: item.payload.active, UserID: item.userId }
      : { attemptId: item.payload.attemptId, userId: item.userId },
});
const okSender = (seen: any[] = []) => async (item: any) => { seen.push(item); return confirm(item); };

// --- >200 items: nothing silently dropped, oldest retained ---
reset();
for (let i = 0; i < 250; i++) {
  offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: `t${i}`, status: "IN_PROGRESS", progressPercent: i % 101 }, `t${i}`);
}
assert.equal(offlineSyncQueue.list("userA").length, 250);
assert.equal(offlineSyncQueue.list("userA")[0].payload.topicId, "t0");

// --- Storage quota: enqueue fails loudly, previous queue intact ---
storage.failWrites = true;
assert.throws(
  () => offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "overflow" }, "overflow"),
  (error: any) => error instanceof OfflineSyncQueueStorageError && error.code === "QUEUE_STORAGE_FULL",
);
storage.failWrites = false;
assert.equal(offlineSyncQueue.list("userA").length, 250);

// --- Corrupt storage: fail closed, raw data preserved for recovery ---
reset();
storage.setItem(OFFLINE_SYNC_QUEUE_KEY, "{corrupt");
assert.throws(
  () => offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1" }, "t1"),
  (error: any) => error instanceof OfflineSyncQueueStorageError && error.code === "QUEUE_CORRUPT",
);
assert.equal(storage.getItem(OFFLINE_SYNC_QUEUE_KEY), "{corrupt");
assert.equal(storage.getItem(`${OFFLINE_SYNC_QUEUE_KEY}_corrupt_backup`), "{corrupt");

// --- Idempotency / account guards on enqueue ---
reset();
const first = offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
const again = offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
assert.equal(again.id, first.id);
assert.equal(again.revision, first.revision); // unchanged re-enqueue is a no-op
const changed = offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 80 }, "t1");
assert.equal(changed.id, first.id);
assert.equal(changed.revision, (first.revision || 0) + 1);
assert.equal(offlineSyncQueue.list("userA").length, 1);
const quiz = offlineSyncQueue.enqueue("userA", "quizAttempt.save", { attemptId: "a1", score: 6 }, "a1");
const quizChanged = offlineSyncQueue.enqueue("userA", "quizAttempt.save", { attemptId: "a1", score: 10 }, "a1");
assert.equal(quizChanged.payload.score, 6); // submitted attempt is immutable
assert.throws(() => offlineSyncQueue.enqueue("", "progress.upsert", { topicId: "t2" }, "t2"));
assert.throws(() => offlineSyncQueue.enqueue("userA", "review.save", { attemptId: "a2", userId: "userB" }, "a2"));

// --- Enqueue during flush: new item and newer revision both sent ---
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
const sentPercents: number[] = [];
let enqueuedDuringFlush = false;
const duringFlush = await offlineSyncQueue.flushQueue("tokenA", "userA", async (item: any) => {
  sentPercents.push(item.payload.progressPercent);
  if (!enqueuedDuringFlush) {
    enqueuedDuringFlush = true;
    // Newer payload for the in-flight item + a brand-new item, mid-flush.
    offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 100 }, "t1");
    offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t2", progressPercent: 10 }, "t2");
  }
  return confirm(item);
});
assert.deepEqual(sentPercents, [50, 100, 10]);
assert.deepEqual([duringFlush.succeeded, duringFlush.pending], [3, 0]);

// Unchanged re-enqueue during send does not resurrect the item.
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
let sends = 0;
const unchanged = await offlineSyncQueue.flushQueue("tokenA", "userA", async (item: any) => {
  sends++;
  offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
  return confirm(item);
});
assert.deepEqual([sends, unchanged.succeeded, unchanged.pending], [1, 1, 0]);

// --- Concurrent flush: same account joins one run, no double-send ---
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
let release!: () => void;
const gate = new Promise<void>(resolve => { release = resolve; });
let concurrentSends = 0;
const gatedSender = async (item: any) => { concurrentSends++; await gate; return confirm(item); };
const flush1 = offlineSyncQueue.flushQueue("tokenA", "userA", gatedSender);
const flush2 = offlineSyncQueue.flushQueue("tokenA", "userA", gatedSender);
release();
const [result1, result2] = await Promise.all([flush1, flush2]);
assert.equal(concurrentSends, 1);
assert.deepEqual([result1.succeeded, result2.succeeded, result1.pending], [1, 1, 0]);

// --- Account isolation: flush sends only that account's items ---
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
offlineSyncQueue.enqueue("userB", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
const seenUsers: string[] = [];
const [flushA, flushB] = await Promise.all([
  offlineSyncQueue.flushQueue("tokenA", "userA", okSender(seenUsers as any)),
  offlineSyncQueue.flushQueue("tokenB", "userB", okSender(seenUsers as any)),
]);
assert.deepEqual([flushA.succeeded, flushB.succeeded], [1, 1]);
assert.deepEqual([...seenUsers.map((item: any) => item.userId)].sort(), ["userA", "userB"]);
offlineSyncQueue.enqueue("userB", "progress.upsert", { topicId: "t9", progressPercent: 5 }, "t9");
const noToken = await offlineSyncQueue.flushQueue("", "userB", okSender());
assert.deepEqual([noToken.succeeded, noToken.pending], [0, 1]); // no send, no attempt burned
assert.equal(offlineSyncQueue.list("userB")[0].attempts, 0);

// --- Server-confirmed only: wrong/missing confirmation keeps the item ---
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
for (const bad of [{}, { item: { topicId: "other", userId: "userA" } }, { item: { topicId: "t1", userId: "userB" } }]) {
  const res = await offlineSyncQueue.flushQueue("tokenA", "userA", async () => bad);
  assert.deepEqual([res.succeeded, res.pending], [0, 1]);
  // Clear backoff so the next confirmation case is due immediately.
  const items = JSON.parse(storage.getItem(OFFLINE_SYNC_QUEUE_KEY)!);
  items[0].nextAttemptAt = undefined;
  storage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(items));
}
assert.equal(offlineSyncQueue.list("userA")[0].attempts, 3);
assert.match(offlineSyncQueue.list("userA")[0].lastError, /UNCONFIRMED_SAVE/);
offlineSyncQueue.enqueue("userA", "bookmark.toggle", { resourceType: "learning_topic", resourceId: "t1", active: true }, "learning_topic:t1");
const bookmarkRes = await offlineSyncQueue.flushQueue("tokenA", "userA", async (item: any) =>
  item.type === "bookmark.toggle" ? { item: { ResourceID: "t1", Active: false, UserID: "userA" } } : confirm(item));
assert.equal(bookmarkRes.succeeded, 1); // progress confirmed, bookmark state mismatch kept
assert.equal(offlineSyncQueue.list("userA")[0].type, "bookmark.toggle");

// --- Retry/backoff, auth abort, dead-letter + explicit retry ---
reset();
offlineSyncQueue.enqueue("userA", "progress.upsert", { topicId: "t1", progressPercent: 50 }, "t1");
const retryable = Object.assign(new Error("net"), { name: "PersistenceError", code: "NETWORK_ERROR", retryable: true });
let attemptsSent = 0;
const failing = async () => { attemptsSent++; throw retryable; };
await offlineSyncQueue.flushQueue("tokenA", "userA", failing);
assert.equal(offlineSyncQueue.list("userA")[0].attempts, 1);
await offlineSyncQueue.flushQueue("tokenA", "userA", failing); // backoff: not due yet
assert.equal(attemptsSent, 1);
const authError = Object.assign(new Error("auth"), { name: "PersistenceError", code: "HTTP_401", retryable: false });
const items = JSON.parse(storage.getItem(OFFLINE_SYNC_QUEUE_KEY)!);
items[0].nextAttemptAt = undefined;
storage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(items));
await offlineSyncQueue.flushQueue("tokenA", "userA", async () => { throw authError; });
assert.equal(offlineSyncQueue.list("userA")[0].attempts, 1); // auth failure burns nothing
const invalid = Object.assign(new Error("bad"), { name: "PersistenceError", code: "INVALID_QUIZ_COUNTS", retryable: false });
const dead = await offlineSyncQueue.flushQueue("tokenA", "userA", async () => { throw invalid; });
assert.deepEqual([dead.pending, dead.deadLetter], [1, 1]); // kept, visible, not dropped
assert.equal(offlineSyncQueue.deadLetter("userA")[0].attempts, MAX_SYNC_ATTEMPTS);
let deadSends = 0;
await offlineSyncQueue.flushQueue("tokenA", "userA", async (item: any) => { deadSends++; return confirm(item); });
assert.equal(deadSends, 0); // dead-letter is not retried implicitly
assert.equal(offlineSyncQueue.retryDeadLetter("userB"), 0); // other account cannot reset it
assert.equal(offlineSyncQueue.retryDeadLetter("userA"), 1);
const recovered = await offlineSyncQueue.flushQueue("tokenA", "userA", okSender());
assert.deepEqual([recovered.succeeded, recovered.pending, recovered.deadLetter], [1, 0, 0]);

// --- Review cache: account-scoped, official never persisted, quota-safe ---
reset();
const pack = (sourceType: string, attemptId: string, userId?: string) => ({
  sourceType, attemptId, userId, title: "Bài", submittedAt: "2026-12-26T00:00:00Z",
  score: 8, total: 10, correct: 8, wrong: 2, skip: 0, answers: [],
}) as any;
storage.setItem(REVIEW_KEYS.history, JSON.stringify([pack("practice", "legacy")]));
reviewService.clearCurrentUser();
assert.deepEqual(reviewService.getReviewHistory(), []); // legacy unscoped cache never surfaces
assert.equal(reviewService.getLatestReview("practice"), null);
reviewService.saveReviewPack(pack("practice", "no-account"));
assert.equal(storage.getItem(REVIEW_KEYS.latestPractice), null); // never written unscoped
reviewService.hydrateRemoteReviews("userA", [pack("official", "o1", "userA"), pack("practice", "p1", "userA"), pack("practice", "p2", "userB")]);
assert.deepEqual(reviewService.getReviewHistory().map(p => p.attemptId).sort(), ["o1", "p1"]); // other account filtered
const cachedHistory = JSON.parse(storage.getItem(`${REVIEW_KEYS.history}_userA`)!);
assert.deepEqual(cachedHistory.map((p: any) => p.attemptId), ["p1"]); // official not persisted
reviewService.setCurrentUser("userB");
assert.deepEqual(reviewService.getReviewHistory(), []);
assert.equal(reviewService.getLatestReview("practice"), null);
storage.failWrites = true;
reviewService.hydrateRemoteReviews("userB", [pack("practice", "p3", "userB")]); // quota must not break hydration
storage.failWrites = false;
assert.deepEqual(reviewService.getReviewHistory().map(p => p.attemptId), ["p3"]);

console.log("WP02-DE PASS queue >200/quota/corrupt, enqueue-during-flush, concurrent+isolation, deadletter/retry, server-confirmed, review cache isolation");
