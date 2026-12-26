// Pending vs confirmed (BUG04): every score/progress/review write is
// enqueued durably first (pending), then flushed. Only a server-confirmed
// item may enter confirmed state (score/progress/report) or emit
// analytics, via the queue's onConfirmed callback -- exactly once per
// operation. Pending/rejected items stay in the queue (input preserved
// across offline/reload) and are never counted.
import {
  offlineSyncQueue,
  MAX_SYNC_ATTEMPTS,
  OfflineSyncItem,
  OfflineSyncSender,
} from "./offlineSyncQueue";
import type { AnalyticsEventPayload } from "./analyticsService";

export type SyncStatus = "confirmed" | "pending" | "rejected";

export interface SyncOutcome {
  status: SyncStatus;
  itemId: string;
  pending: number;
  deadLetter: number;
}

export interface SubmitPendingFirstArgs {
  userId: string;
  type: OfflineSyncItem["type"];
  payload: Record<string, unknown>;
  idempotencyKey: string;
  /** Null/empty token (offline session): item stays pending, nothing sent. */
  token?: string | null;
  send?: OfflineSyncSender;
  /** Applied to every item this flush confirms (including older queued
   *  ones): merge into confirmed state + emit analytics. */
  onConfirmed?: (item: OfflineSyncItem, response: unknown) => void;
  /** API-08: false once the bound session is no longer active. The item is
   *  still enqueued durably for its account, but nothing is sent and no
   *  confirmed callback fires into a successor session. */
  isCurrent?: () => boolean;
}

/**
 * Enqueue-then-flush. Throws only when the queue itself cannot persist
 * (storage full/corrupt): the caller must surface that and keep the
 * user's input; nothing is counted as confirmed in that case either.
 */
export async function submitPendingFirst(args: SubmitPendingFirstArgs): Promise<SyncOutcome> {
  const item = offlineSyncQueue.enqueue(args.userId, args.type, args.payload, args.idempotencyKey);
  if (!args.token || (args.isCurrent && !args.isCurrent())) {
    const summary = offlineSyncQueue.pendingSummary(args.userId);
    return { status: "pending", itemId: item.id, ...summary };
  }
  const confirmedIds = new Set<string>();
  await offlineSyncQueue.flushQueue(args.token, args.userId, args.send, {
    isCurrent: args.isCurrent,
    onConfirmed: (confirmedItem, response) => {
      confirmedIds.add(confirmedItem.id);
      // Server confirmed + retired, but the session switched meanwhile:
      // never merge/analytics into the successor session.
      if (args.isCurrent && !args.isCurrent()) return;
      args.onConfirmed?.(confirmedItem, response);
    },
  });
  const summary = offlineSyncQueue.pendingSummary(args.userId);
  if (confirmedIds.has(item.id)) return { status: "confirmed", itemId: item.id, ...summary };
  const remaining = offlineSyncQueue.list(args.userId).find(entry => entry.id === item.id);
  const rejected = Boolean(remaining && remaining.attempts >= MAX_SYNC_ATTEMPTS);
  return { status: rejected ? "rejected" : "pending", itemId: item.id, ...summary };
}

/**
 * Analytics for a confirmed item, with a deterministic eventId the
 * backend dedupes: re-emitting after a retry/reload can never double
 * count. Returns null for items with no analytics meaning.
 */
export function analyticsEventForConfirmedItem(item: OfflineSyncItem): AnalyticsEventPayload | null {
  const payload = item.payload as Record<string, any>;
  if (item.type === "progress.upsert") {
    const completed = String(payload.status || "").toUpperCase() === "COMPLETED";
    return {
      eventType: completed ? "MARK_COMPLETE" : "READ_PROGRESS",
      eventId: completed ? `complete_${item.userId}_${payload.topicId}` : `progress_${item.id}`,
      resourceType: "learning_topic",
      resourceId: String(payload.topicId || ""),
      progressPercent: Number(payload.progressPercent || 0),
      status: String(payload.status || ""),
    };
  }
  if (item.type === "quizAttempt.save") {
    return {
      eventType: "QUIZ_SUBMIT",
      eventId: `quiz_${payload.attemptId}`,
      resourceType: payload.topicId ? "learning_topic" : "practice_quiz",
      resourceId: String(payload.topicId || payload.attemptId || ""),
      score: Number(payload.score),
      status: "submitted",
      metadata: { correct: payload.correct, wrong: payload.wrong, total: payload.total },
    };
  }
  if (item.type === "review.save") {
    return {
      eventType: "REVIEW_COMPLETE",
      eventId: `review_${payload.sourceType || "practice"}_${payload.attemptId}`,
      resourceType: String(payload.sourceType || "practice"),
      resourceId: String(payload.attemptId || ""),
      resourceTitle: payload.title ? String(payload.title) : undefined,
      score: Number(payload.score),
      metadata: { total: payload.total, correct: payload.correct, wrong: payload.wrong, skip: payload.skip },
    };
  }
  if (item.type === "bookmark.toggle") {
    return {
      eventType: payload.active ? "BOOKMARK_ADD" : "BOOKMARK_REMOVE",
      eventId: `bookmark_${item.id}`,
      resourceType: String(payload.resourceType || "learning_topic"),
      resourceId: String(payload.resourceId || ""),
      status: payload.active ? "active" : "inactive",
    };
  }
  return null;
}

/** Attempt ids still pending/rejected for a user: excluded from every
 *  score/progress/report aggregation until confirmed. */
export const pendingAttemptIds = (userId: string): Set<string> =>
  new Set(
    offlineSyncQueue.list(userId)
      .filter(item => item.type === "quizAttempt.save" || item.type === "review.save")
      .map(item => String(item.payload.attemptId || ""))
      .filter(Boolean),
  );

export const pendingTopicIds = (userId: string): Set<string> =>
  new Set(
    offlineSyncQueue.list(userId)
      .filter(item => item.type === "progress.upsert")
      .map(item => String(item.payload.topicId || ""))
      .filter(Boolean),
  );
