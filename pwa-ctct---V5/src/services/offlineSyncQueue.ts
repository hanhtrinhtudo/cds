import { persistenceService, PersistenceAction } from "./persistenceService";

export const OFFLINE_SYNC_QUEUE_KEY = "ptkv_offline_sync_queue_v1";
export const MAX_SYNC_ATTEMPTS = 5;

export interface OfflineSyncItem {
  id: string;
  userId: string;
  type: Extract<PersistenceAction, "progress.upsert" | "quizAttempt.save" | "review.save" | "bookmark.toggle">;
  payload: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  lastError: string;
  idempotencyKey: string;
  nextAttemptAt?: string;
  /** Monotonic per-item revision; updatedAt (ms resolution) cannot tell a
   *  payload enqueued during flush apart from the payload being sent. */
  revision?: number;
}

export interface OfflineSyncFlushResult {
  succeeded: number;
  failed: number;
  /** All items still queued for the user, dead-letter included. */
  pending: number;
  /** Subset of pending that exhausted attempts; never silently dropped. */
  deadLetter: number;
  /** Server confirmed but local bookkeeping could not be persisted; the
   *  item stays queued and will be re-sent idempotently. */
  storageError?: boolean;
  /** Confirmed-item callbacks (merge/analytics) that threw; the item is
   *  already retired, so this never causes a re-send. */
  callbackErrors?: number;
}

export interface OfflineSyncFlushOptions {
  /** Manual retry: bypass backoff and revive dead-lettered items. */
  force?: boolean;
  /** Invoked exactly once per item, only after the server confirmed it
   *  and the item was retired from the queue. Never invoked for pending
   *  or rejected items, so analytics/confirmed-state merge hang off it. */
  onConfirmed?: (item: OfflineSyncItem, response: unknown) => void;
  /** API-08 session guard: checked before every send. When it turns false
   *  (logout/switch mid-flush) the flush stops without burning attempts;
   *  unsent items stay queued for their own account. */
  isCurrent?: () => boolean;
}

/** Sends one item and resolves with the server response ({ item }). */
export type OfflineSyncSender = (item: OfflineSyncItem) => Promise<unknown>;

/** Queue data could not be read/persisted. Always surfaced, never a
 *  silent truncation/drop: the previous stored queue is left intact. */
export class OfflineSyncQueueStorageError extends Error {
  code: string;
  constructor(code: string) {
    super("Không thể lưu hàng đợi đồng bộ ngoại tuyến.");
    this.name = "OfflineSyncQueueStorageError";
    this.code = code;
  }
}

const TYPES = new Set(["progress.upsert", "quizAttempt.save", "review.save", "bookmark.toggle"]);
const now = () => new Date().toISOString();
const backoffMs = (attempts: number) => Math.min(60_000, 1000 * 2 ** Math.max(0, attempts - 1));
const revisionOf = (item: OfflineSyncItem) => (Number.isFinite(item.revision) ? Number(item.revision) : 0);

const normalize = (raw: any): OfflineSyncItem | null => {
  if (!raw || typeof raw !== "object" || !raw.id || !raw.userId || !TYPES.has(raw.type)
    || !raw.payload || typeof raw.payload !== "object" || Array.isArray(raw.payload)) return null;
  return {
    ...raw,
    attempts: Number.isFinite(raw.attempts) ? Math.max(0, raw.attempts) : 0,
    lastError: String(raw.lastError || ""),
    idempotencyKey: String(raw.idempotencyKey || raw.id),
    revision: revisionOf(raw),
  };
};

const read = (): OfflineSyncItem[] => {
  const rawText = localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
  if (!rawText) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(rawText); } catch { parsed = undefined; }
  const items = Array.isArray(parsed) ? parsed.map(normalize) : null;
  if (!items || items.some(item => item === null)) {
    // Corrupt/foreign data: preserve it verbatim for recovery and fail
    // closed instead of overwriting it with an empty queue (silent loss).
    try { localStorage.setItem(`${OFFLINE_SYNC_QUEUE_KEY}_corrupt_backup`, rawText); } catch { /* backup is best-effort */ }
    throw new OfflineSyncQueueStorageError("QUEUE_CORRUPT");
  }
  return items as OfflineSyncItem[];
};

// No length cap: >200 queued items are all kept. If storage quota is hit,
// setItem throws and the previous queue remains untouched; the caller sees
// OfflineSyncQueueStorageError instead of losing the oldest items silently.
const write = (items: OfflineSyncItem[]) => {
  try {
    localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(items));
  } catch {
    throw new OfflineSyncQueueStorageError("QUEUE_STORAGE_FULL");
  }
};

const operationKey = (type: OfflineSyncItem["type"], payload: Record<string, unknown>) => {
  if (type === "quizAttempt.save" || type === "review.save") return String(payload.attemptId || "");
  if (type === "progress.upsert") return String(payload.topicId || "");
  const resourceType = String(payload.resourceType || "");
  const resourceId = String(payload.resourceId || "");
  return resourceType && resourceId ? `${resourceType}:${resourceId}` : "";
};

const defaultSender = (token: string): OfflineSyncSender => (item) => {
  if (item.type === "progress.upsert") return persistenceService.upsertProgress(token, item.payload as any);
  if (item.type === "quizAttempt.save") return persistenceService.saveQuizAttempt(token, item.payload as any);
  if (item.type === "review.save") return persistenceService.saveReview(token, item.payload as any);
  return persistenceService.toggleBookmark(token, item.payload as any);
};

class UnconfirmedSaveError extends Error {
  code = "UNCONFIRMED_SAVE";
  retryable = true;
  constructor() { super("Máy chủ chưa xác nhận dữ liệu đã lưu."); this.name = "PersistenceError"; }
}

const boolValue = (value: unknown) => value === true || String(value).toLowerCase() === "true" || String(value) === "1";

/** An item leaves the queue only when the server response confirms that
 *  exact operation for that exact account; anything else stays queued. */
export const assertServerConfirmed = (item: OfflineSyncItem, result: unknown) => {
  const row: any = (result as any)?.item;
  if (!row || typeof row !== "object") throw new UnconfirmedSaveError();
  const confirmedUser = String(row.userId ?? row.UserID ?? "");
  if (confirmedUser && confirmedUser !== item.userId) throw new UnconfirmedSaveError();
  const payload = item.payload;
  if (item.type === "progress.upsert"
    && String(row.topicId ?? row.TopicID ?? "") !== String(payload.topicId || "")) throw new UnconfirmedSaveError();
  if ((item.type === "quizAttempt.save" || item.type === "review.save")
    && String(row.attemptId ?? row.AttemptID ?? row.id ?? "") !== String(payload.attemptId || "")) throw new UnconfirmedSaveError();
  if (item.type === "bookmark.toggle") {
    if (String(row.resourceId ?? row.ResourceID ?? "") !== String(payload.resourceId || "")) throw new UnconfirmedSaveError();
    if (typeof payload.active === "boolean" && boolValue(row.active ?? row.Active) !== payload.active) throw new UnconfirmedSaveError();
  }
};

const errorCode = (error: unknown) => String((error as any)?.code || "");
// Session/config failures say nothing about the queued item: abort the
// flush without burning attempts or dead-lettering the account's queue.
const isAuthError = (error: unknown) =>
  /AUTH|UNAUTHORIZED|TOKEN|SESSION/.test(errorCode(error))
  || ["HTTP_401", "HTTP_403", "PERSISTENCE_URL_MISSING"].includes(errorCode(error));

const flushing = new Map<string, Promise<OfflineSyncFlushResult>>();

export const offlineSyncQueue = {
  list(userId?: string): OfflineSyncItem[] {
    const items = read();
    return userId ? items.filter(item => item.userId === userId) : items;
  },

  deadLetter(userId: string): OfflineSyncItem[] {
    return read().filter(item => item.userId === userId && item.attempts >= MAX_SYNC_ATTEMPTS);
  },

  /** Explicit recovery for dead-lettered items of this account only. */
  retryDeadLetter(userId: string, id?: string): number {
    const items = read();
    let reset = 0;
    const next = items.map(item => {
      if (item.userId !== userId || item.attempts < MAX_SYNC_ATTEMPTS || (id && item.id !== id)) return item;
      reset++;
      return { ...item, attempts: 0, lastError: "", nextAttemptAt: undefined, updatedAt: now(), revision: revisionOf(item) + 1 };
    });
    if (reset) write(next);
    return reset;
  },

  enqueue(userId: string, type: OfflineSyncItem["type"], payload: Record<string, unknown>, idempotencyKey?: string): OfflineSyncItem {
    if (!userId) throw new Error("offlineSyncQueue.enqueue: userId is required");
    if (!TYPES.has(type) || !payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("offlineSyncQueue.enqueue: invalid type or payload");
    }
    const payloadUser = payload.userId == null ? "" : String(payload.userId);
    if (payloadUser && payloadUser !== userId) {
      throw new Error("offlineSyncQueue.enqueue: payload belongs to another account");
    }
    const key = idempotencyKey || operationKey(type, payload) || crypto.randomUUID();
    const items = read();
    const duplicateIndex = items.findIndex(item => item.userId === userId && item.type === type && item.idempotencyKey === key);
    if (duplicateIndex >= 0) {
      const existing = items[duplicateIndex];
      const changed = JSON.stringify(existing.payload) !== JSON.stringify(payload);
      // Idempotent re-enqueue of the same payload is a no-op: it must not
      // bump revision, or an in-flight flush could not retire the item.
      if (!changed) return existing;
      // A submitted quiz attempt is immutable: a different payload under the
      // same attemptId never replaces the queued one, unless that item is
      // dead-lettered and this enqueue is the explicit corrected retry.
      if (type === "quizAttempt.save" && existing.attempts < MAX_SYNC_ATTEMPTS) return existing;
      const item: OfflineSyncItem = {
        ...existing, payload, updatedAt: now(), attempts: 0, nextAttemptAt: undefined,
        lastError: "", revision: revisionOf(existing) + 1,
      };
      items[duplicateIndex] = item;
      write(items);
      return item;
    }
    const timestamp = now();
    const item: OfflineSyncItem = {
      id: crypto.randomUUID(), userId, type, payload, createdAt: timestamp,
      updatedAt: timestamp, attempts: 0, lastError: "", idempotencyKey: key, revision: 0,
    };
    items.push(item);
    write(items);
    return item;
  },

  pendingSummary(userId: string): { pending: number; deadLetter: number } {
    const items = read().filter(item => item.userId === userId);
    return { pending: items.length, deadLetter: items.filter(item => item.attempts >= MAX_SYNC_ATTEMPTS).length };
  },

  flushQueue(token: string, userId: string, send?: OfflineSyncSender, options?: OfflineSyncFlushOptions): Promise<OfflineSyncFlushResult> {
    // Stale-born flush (deferred task of the previous account): touch
    // nothing -- no dead-letter revival, no send under the new token.
    if (options?.isCurrent && !options.isCurrent()) {
      const summary = offlineSyncQueue.pendingSummary(userId);
      return Promise.resolve({ succeeded: 0, failed: 0, ...summary });
    }
    const inFlight = flushing.get(userId);
    if (inFlight) {
      // Concurrent flush joins, never double-sends. A forced manual retry
      // runs once more after the in-flight pass so backoff/dead-letter
      // items it skipped are still attempted.
      return options?.force ? inFlight.then(() => offlineSyncQueue.flushQueue(token, userId, send, options)) : inFlight;
    }
    if (options?.force) offlineSyncQueue.retryDeadLetter(userId);
    const run = (async (): Promise<OfflineSyncFlushResult> => {
      const work = () => flushOnce(token, userId, send || defaultSender(token), options);
      // Serialize across tabs of the same account when Web Locks exist;
      // other accounts flush independently and only touch their own items.
      const locks = (globalThis as any).navigator?.locks;
      return locks?.request ? locks.request(`ptkv_offline_sync_${userId}`, work) : work();
    })();
    flushing.set(userId, run);
    return run.finally(() => { if (flushing.get(userId) === run) flushing.delete(userId); });
  },
};

async function flushOnce(token: string, userId: string, send: OfflineSyncSender, options?: OfflineSyncFlushOptions): Promise<OfflineSyncFlushResult> {
  let succeeded = 0;
  let failed = 0;
  let storageError = false;
  let callbackErrors = 0;
  const result = (): OfflineSyncFlushResult => {
    const remaining = read().filter(item => item.userId === userId);
    return {
      succeeded, failed, pending: remaining.length,
      deadLetter: remaining.filter(item => item.attempts >= MAX_SYNC_ATTEMPTS).length,
      ...(storageError ? { storageError: true } : {}),
      ...(callbackErrors ? { callbackErrors } : {}),
    };
  };
  // No credentials: send nothing and burn no attempts toward dead-letter.
  if (!token || !userId) return result();

  const attempted = new Set<string>(); // id:revision already tried in this flush
  for (;;) {
    // Re-scan storage every pass so items enqueued during the flush (new
    // ids, or a newer revision of an item just sent) are picked up here
    // instead of waiting for the next online/hydrate trigger.
    const due = read()
      .filter(entry => entry.userId === userId && entry.attempts < MAX_SYNC_ATTEMPTS
        && (options?.force || !(entry.nextAttemptAt && Date.parse(entry.nextAttemptAt) > Date.now()))
        && !attempted.has(`${entry.id}:${revisionOf(entry)}`))
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    if (!due.length) break;
    const snapshot = due[0];
    // Re-read immediately before sending; another tab/account may have
    // changed storage since the scan. Only this account's item is sent.
    const item = read().find(entry => entry.id === snapshot.id && entry.userId === userId);
    if (!item || item.attempts >= MAX_SYNC_ATTEMPTS) continue;
    // Session switched since this flush started: stop before sending the
    // next item; it stays queued untouched for its own account.
    if (options?.isCurrent && !options.isCurrent()) break;
    attempted.add(`${item.id}:${revisionOf(item)}`);
    let confirmedResponse: unknown;
    try {
      const response = await send(item);
      assertServerConfirmed(item, response);
      confirmedResponse = response;
    } catch (error) {
      failed++;
      // Expired/wrong-account token: stop without burning attempts or
      // dead-lettering this account's queue.
      if (isAuthError(error)) break;
      try {
        const items = read();
        const index = items.findIndex(entry => entry.id === item.id && revisionOf(entry) === revisionOf(item));
        if (index >= 0) {
          const nonRetryable = (error as any)?.retryable === false;
          const attempts = nonRetryable ? MAX_SYNC_ATTEMPTS : items[index].attempts + 1;
          items[index] = {
            ...items[index], attempts, updatedAt: now(), revision: revisionOf(items[index]) + 1,
            lastError: `${error instanceof Error ? error.name : "SyncError"}${errorCode(error) ? `:${errorCode(error)}` : ""}`,
            nextAttemptAt: attempts >= MAX_SYNC_ATTEMPTS
              ? undefined
              : new Date(Date.now() + backoffMs(attempts)).toISOString(),
          };
          write(items);
        }
        // Revision moved on (newer payload enqueued during send): leave the
        // newer revision untouched; the loop will send it.
      } catch (bookkeepingError) {
        if (bookkeepingError instanceof OfflineSyncQueueStorageError) { storageError = true; break; }
        throw bookkeepingError;
      }
      continue;
    }
    succeeded++;
    try {
      // Retire only the exact revision the server confirmed; a newer
      // payload enqueued during the send stays queued for the next pass.
      write(read().filter(entry => !(entry.id === item.id && revisionOf(entry) === revisionOf(item))));
    } catch (bookkeepingError) {
      if (bookkeepingError instanceof OfflineSyncQueueStorageError) { storageError = true; break; }
      throw bookkeepingError;
    }
    // Server confirmed and the item is retired: this is the single point
    // where confirmed state/analytics may be applied for this operation.
    if (options?.onConfirmed) {
      try { options.onConfirmed(item, confirmedResponse); } catch { callbackErrors++; }
    }
  }
  return result();
}

export const flushQueue = (token: string, userId: string, send?: OfflineSyncSender, options?: OfflineSyncFlushOptions) =>
  offlineSyncQueue.flushQueue(token, userId, send, options);
export default offlineSyncQueue;
