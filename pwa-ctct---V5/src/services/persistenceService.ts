import { previewEnvValue } from "../config/previewBackend";
import { isBoundTokenCurrent } from "./apiClient";
import { cachedRead, invalidateReadCache, tokenFingerprint } from "../utils/readCache";
import { LearningProgress, LearningStatus, QuizAttempt } from "../types";
import { ReviewPack, ReviewSourceType } from "./reviewService";

const env = previewEnvValue;
export const getPersistenceApiUrl = () =>
  env("VITE_PERSISTENCE_API_URL") ||
  env("VITE_APPS_SCRIPT_API_URL") ||
  env("VITE_LEGACY_AUTH_API_URL");
const REQUEST_TIMEOUT_MS = 12_000;

export type PersistenceAction =
  | "progress.get" | "progress.upsert"
  | "quizAttempt.save" | "quizAttempt.listMine"
  | "review.save" | "review.listMine"
  | "bookmark.list" | "bookmark.toggle" | "persistence.adminLearningData";

export interface PersistenceHealth {
  ok: boolean;
  service: "persistence";
  supportsPersistence: boolean;
  apiVersion: number;
  schemaVersion: number;
  build?: string;
  sheetsReady: boolean;
  actions?: string[];
  time?: string;
}

export interface ProgressWritePayload {
  topicId: string;
  status: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "NEED_REVIEW";
  progressPercent: number;
  needReview?: boolean;
  startedAt?: string;
  version?: number;
}

export interface QuizAttemptWritePayload {
  attemptId: string;
  quizType: "practice" | "learningQuiz" | "remediation";
  topicId?: string;
  assignmentId?: string;
  sessionId?: string;
  questionIds?: string[];
  startedAt?: string;
  submittedAt: string;
  score: number;
  correct: number;
  wrong: number;
  skip: number;
  total: number;
  answers: Record<string, number[]> | unknown[];
  device?: string;
  lessonVersion?: string;
  materialQuestions?: Array<{id:string;options:string[];correctIndex:number}>;
}

export interface ReviewWritePayload extends Omit<ReviewPack, "sourceType"> {
  sourceType: ReviewSourceType;
}

export interface BookmarkRecord {
  bookmarkId: string;
  userId: string;
  resourceType: "learning_topic";
  resourceId: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BookmarkWritePayload {
  resourceType: "learning_topic";
  resourceId: string;
  active: boolean;
}

export class PersistenceError extends Error {
  code: string;
  retryable: boolean;

  constructor(code: string, retryable = false) {
    super("Không thể đồng bộ dữ liệu học tập.");
    this.name = "PersistenceError";
    this.code = code;
    this.retryable = retryable;
  }
}

const request = async <T>(action: string, token?: string, payload: Record<string, unknown> = {}, write = false): Promise<T> => {
  // API-08: a bound token may only be sent while it is still the current
  // session token. A deferred/stale task must never send the previous
  // account's work under the successor's token (or its own after logout);
  // SESSION_CHANGED aborts the queue flush without burning attempts, so
  // the item stays queued for its own account's next login.
  if (token && !isBoundTokenCurrent(token)) throw new PersistenceError("SESSION_CHANGED", false);
  const base = getPersistenceApiUrl();
  if (!base) throw new PersistenceError("PERSISTENCE_URL_MISSING");
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const url = new URL(base);
    url.searchParams.set("action", action);
    const response = await fetch(url.toString(), {
      method: write ? "POST" : "POST",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body: JSON.stringify({ ...(token ? { token } : {}), ...payload }),
      cache: "no-store",
      signal: controller.signal
    });
    const text = await response.text();
    // Switched mid-flight: discard the result. For a write the server may
    // already hold the row; the queue item stays queued (auth-class error,
    // no attempt burned) and the idempotent re-send on the owner's next
    // login confirms it exactly once instead of confirming under B.
    if (token && !isBoundTokenCurrent(token)) throw new PersistenceError("SESSION_CHANGED", false);
    if (!response.ok) throw new PersistenceError(`HTTP_${response.status}`, response.status >= 500);
    let json: any;
    try { json = text ? JSON.parse(text) : {}; }
    catch { throw new PersistenceError("INVALID_RESPONSE", true); }
    if (json?.ok !== true) {
      const code = String(json?.error || "PERSISTENCE_REJECTED");
      const retryable = code === "PERSISTENCE_ERROR" || code === "TEMPORARY_UNAVAILABLE";
      throw new PersistenceError(code, retryable);
    }
    return json as T;
  } catch (error) {
    if (error instanceof PersistenceError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw new PersistenceError("TIMEOUT", true);
    throw new PersistenceError("NETWORK_ERROR", true);
  } finally {
    window.clearTimeout(timeout);
  }
};

const value = (row: any, camel: string, pascal: string) => row?.[camel] ?? row?.[pascal];
const bool = (input: unknown) => input === true || String(input).toLowerCase() === "true" || String(input) === "1";

export const mapRemoteBookmark = (row: any): BookmarkRecord => ({
  bookmarkId: String(value(row, "bookmarkId", "BookmarkID") || ""),
  userId: String(value(row, "userId", "UserID") || ""),
  resourceType: "learning_topic",
  resourceId: String(value(row, "resourceId", "ResourceID") || ""),
  active: bool(value(row, "active", "Active")),
  createdAt: String(value(row, "createdAt", "CreatedAt") || ""),
  updatedAt: String(value(row, "updatedAt", "UpdatedAt") || "")
});

const statusFromRemote = (status: unknown): LearningStatus => {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "COMPLETED") return LearningStatus.COMPLETED;
  if (normalized === "NEED_REVIEW") return LearningStatus.NEED_REVIEW;
  if (normalized === "IN_PROGRESS") return LearningStatus.IN_PROGRESS;
  return LearningStatus.NOT_STARTED;
};

export const mapRemoteProgress = (row: any): LearningProgress & { version?: number; updatedAt?: string } => ({
  id: String(value(row, "progressId", "ProgressID") || ""),
  userId: String(value(row, "userId", "UserID") || ""),
  topicId: String(value(row, "topicId", "TopicID") || ""),
  status: statusFromRemote(value(row, "status", "Status")),
  progressPercent: Number(value(row, "progressPercent", "ProgressPercent") || 0),
  needReview: bool(value(row, "needReview", "NeedReview")),
  startedAt: String(value(row, "startedAt", "StartedAt") || new Date().toISOString()),
  completedAt: String(value(row, "completedAt", "CompletedAt") || "") || undefined,
  lastAccessedAt: String(value(row, "lastAccessedAt", "LastAccessedAt") || value(row, "updatedAt", "UpdatedAt") || new Date().toISOString()),
  version: Number(value(row, "version", "Version") || 0),
  updatedAt: String(value(row, "updatedAt", "UpdatedAt") || "")
});

const finiteOr = (v:any, fallback:number) => v===null||v===undefined||v===""||!Number.isFinite(Number(v)) ? fallback : Number(v);
export const mapRemoteQuizAttempt = (row: any): QuizAttempt => ({
  id: String(value(row, "attemptId", "AttemptID") || ""),
  userId: String(value(row, "userId", "UserID") || ""),
  quizType: value(row, "topicId", "TopicID") ? "topic" : "random",
  topicId: String(value(row, "topicId", "TopicID") || "") || undefined,
  startedAt: String(value(row, "startedAt", "StartedAt") || ""),
  submittedAt: String(value(row, "submittedAt", "SubmittedAt") || "") || undefined,
  score: finiteOr(value(row, "score", "Score"), NaN),
  correctCount: finiteOr(value(row, "correct", "Correct"), 0),
  wrongCount: finiteOr(value(row, "wrong", "Wrong"), 0),
  totalQuestions: finiteOr(value(row, "total", "Total"), 0),
  answers: (() => {
    const raw = value(row, "answers", "AnswersJSON");
    if (raw && typeof raw === "object") return raw;
    try { return JSON.parse(String(raw || "{}")); } catch { return {}; }
  })(),
  status: (String(value(row,"status","Status")||"submitted").toLowerCase()==="in_progress" ? "in_progress" : "submitted") as QuizAttempt["status"]
});

export const mapRemoteReview = (row: any): ReviewPack => ({
  userId: String(value(row, "userId", "UserID") || "") || undefined,
  sourceType: String(value(row, "sourceType", "SourceType") || "practice") as ReviewSourceType,
  attemptId: String(value(row, "attemptId", "AttemptID") || ""),
  title: String(value(row, "title", "Title") || ""),
  submittedAt: String(value(row, "submittedAt", "SubmittedAt") || ""),
  score: Number(value(row, "score", "Score") || 0),
  total: Number(value(row, "total", "Total") || 0),
  correct: Number(value(row, "correct", "Correct") || 0),
  wrong: Number(value(row, "wrong", "Wrong") || 0),
  skip: Number(value(row, "skip", "Skip") || 0),
  updatedAt: String(value(row, "updatedAt", "UpdatedAt") || value(row, "submittedAt", "SubmittedAt") || ""),
  topicId: String(value(row, "topicId", "TopicID") || "") || undefined,
  lessonVersion: String(value(row, "lessonVersion", "LessonVersion") || "") || undefined,
  answers: (() => {
    const raw = value(row, "answers", "AnswersJSON");
    if (Array.isArray(raw)) return raw;
    try { const parsed = JSON.parse(String(raw || "[]")); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  })()
});

type VersionedProgress = LearningProgress & { version?: number; updatedAt?: string };

export const resolveProgressConflict = (local: VersionedProgress | undefined, remote: VersionedProgress): VersionedProgress => {
  if (!local) return remote;
  if (local.status === LearningStatus.COMPLETED && remote.status !== LearningStatus.COMPLETED) return local;
  if (remote.status === LearningStatus.COMPLETED && local.status !== LearningStatus.COMPLETED) return remote;
  if (remote.progressPercent !== local.progressPercent) return remote.progressPercent > local.progressPercent ? remote : local;
  const remoteVersion = Number(remote.version || 0);
  const localVersion = Number(local.version || 0);
  if (remoteVersion !== localVersion) return remoteVersion > localVersion ? remote : local;
  return Date.parse(remote.updatedAt || remote.lastAccessedAt || "") >= Date.parse(local.updatedAt || local.lastAccessedAt || "") ? remote : local;
};

export const mergeProgressRecords = (local: VersionedProgress[], remote: VersionedProgress[]): VersionedProgress[] => {
  const key = (item: VersionedProgress) => `${item.userId}:${item.topicId}`;
  const merged = new Map(local.map(item => [key(item), item]));
  remote.forEach(item => merged.set(key(item), resolveProgressConflict(merged.get(key(item)), item)));
  return Array.from(merged.values());
};

export const mergeAttemptsById = (local: QuizAttempt[], remote: QuizAttempt[]): QuizAttempt[] => {
  const merged = new Map(local.filter(item=>item.id).map(item => [item.id, item]));
  remote.filter(item=>item.id).forEach(item => merged.set(item.id, item)); // persisted immutable row is authoritative
  return Array.from(merged.values()).sort((a, b) => Date.parse(b.submittedAt || b.startedAt) - Date.parse(a.submittedAt || a.startedAt));
};

export const mergeReviewsByAttempt = (local: ReviewPack[], remote: ReviewPack[]): ReviewPack[] => {
  const merged = new Map(local.filter(item=>item.attemptId).map(item => [`${item.sourceType}:${item.attemptId}`, item]));
  remote.forEach(item => {
    const current = merged.get(`${item.sourceType}:${item.attemptId}`);
    if (!current || Date.parse(item.updatedAt || item.submittedAt) >= Date.parse(current.updatedAt || current.submittedAt)) merged.set(`${item.sourceType}:${item.attemptId}`, item);
  });
  return Array.from(merged.values()).sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt));
};

export const resolveBookmarkConflict = (local: BookmarkRecord | undefined, remote: BookmarkRecord): BookmarkRecord => {
  if (!local) return remote;
  return Date.parse(remote.updatedAt || remote.createdAt) >= Date.parse(local.updatedAt || local.createdAt) ? remote : local;
};

export const persistenceService = {
  async health(): Promise<PersistenceHealth> {
    return request<PersistenceHealth>("persistence.health");
  },

  isSupported(health: Partial<PersistenceHealth> | null): boolean {
    return Boolean(health?.ok && health.service === "persistence" && health.supportsPersistence && Number(health.apiVersion) >= 1 && Number(health.schemaVersion) >= 1 && health.sheetsReady);
  },

  async getProgress(token: string, topicId?: string): Promise<LearningProgress[]> {
    return cachedRead(`persistence:${tokenFingerprint(token)}:progress:${topicId||"all"}`, 90_000, async () => {
    const result = await request<{ ok: true; items: any[] }>("progress.get", token, topicId ? { topicId } : {});
    if (!Array.isArray(result.items)) throw new PersistenceError("INVALID_RESPONSE", true);
    const byTopic = new Map<string, LearningProgress>();
    result.items.map(mapRemoteProgress).filter(item=>item.topicId).forEach(item=>byTopic.set(item.topicId, resolveProgressConflict(byTopic.get(item.topicId) as any, item as any)));
    return [...byTopic.values()];
    });
  },

  async upsertProgress(token: string, payload: ProgressWritePayload) {
    const result = await request<{ ok: true; created: boolean; item: any }>("progress.upsert", token, payload as unknown as Record<string, unknown>, true);
    if (!result.item || String(result.item.topicId || result.item.TopicID || "") !== payload.topicId) throw new PersistenceError("UNCONFIRMED_SAVE", true);
    invalidateReadCache(`persistence:${tokenFingerprint(token)}:`);
    return result;
  },

  async saveQuizAttempt(token: string, payload: QuizAttemptWritePayload) {
    if (!payload.attemptId || !(payload.total > 0) || payload.correct < 0 || payload.wrong < 0 || payload.skip < 0 || payload.correct + payload.wrong + payload.skip !== payload.total || !Number.isFinite(payload.score)) throw new PersistenceError("INVALID_QUIZ_COUNTS");
    const result = await request<{ ok: true; created: boolean; item: any }>("quizAttempt.save", token, payload as unknown as Record<string, unknown>, true);
    const confirmedId = String(result.item?.attemptId || result.item?.AttemptID || result.item?.id || "");
    if (!result.item || confirmedId !== payload.attemptId) throw new PersistenceError("UNCONFIRMED_SAVE", true);
    invalidateReadCache(`persistence:${tokenFingerprint(token)}:`);
    return result;
  },

  async listQuizAttempts(token: string): Promise<QuizAttempt[]> {
    return cachedRead(`persistence:${tokenFingerprint(token)}:quizAttempts`, 90_000, async () => {
      const result = await request<{ ok: true; items: any[] }>("quizAttempt.listMine", token);
      if (!Array.isArray(result.items)) throw new PersistenceError("INVALID_RESPONSE", true);
      return mergeAttemptsById([], result.items.map(mapRemoteQuizAttempt));
    });
  },

  async saveReview(token: string, payload: ReviewWritePayload) {
    if (!payload.attemptId || !(payload.total > 0) || payload.correct + payload.wrong + payload.skip !== payload.total) throw new PersistenceError("INVALID_REVIEW_COUNTS");
    const result = await request<{ ok: true; created: boolean; item: any }>("review.save", token, payload as unknown as Record<string, unknown>, true);
    const confirmedId = String(result.item?.attemptId || result.item?.AttemptID || result.item?.id || "");
    if (!result.item || confirmedId !== payload.attemptId) throw new PersistenceError("UNCONFIRMED_SAVE", true);
    invalidateReadCache(`persistence:${tokenFingerprint(token)}:`);
    return result;
  },

  async listReviews(token: string): Promise<ReviewPack[]> {
    return cachedRead(`persistence:${tokenFingerprint(token)}:reviews`, 90_000, async () => {
      const result = await request<{ ok: true; items: any[] }>("review.listMine", token);
      if (!Array.isArray(result.items)) throw new PersistenceError("INVALID_RESPONSE", true);
      return mergeReviewsByAttempt([], result.items.map(mapRemoteReview));
    });
  },

  async listBookmarks(token: string): Promise<BookmarkRecord[]> {
    return cachedRead(`persistence:${tokenFingerprint(token)}:bookmarks`, 90_000, async () => {
    const result = await request<{ ok: true; items: any[] }>("bookmark.list", token);
    if (!Array.isArray(result.items)) throw new PersistenceError("INVALID_RESPONSE", true);
    const byResource = new Map<string, BookmarkRecord>();
    result.items.map(mapRemoteBookmark).filter(item=>item.resourceId).forEach(item=>byResource.set(item.resourceId, resolveBookmarkConflict(byResource.get(item.resourceId), item)));
    return [...byResource.values()];
    });
  },

  async toggleBookmark(token: string, payload: BookmarkWritePayload) {
    const result = await request<{ ok: true; created: boolean; item: any }>("bookmark.toggle", token, payload as unknown as Record<string, unknown>, true);
    // Server-confirmed only, like progress/quiz/review writes: the returned
    // row must be this resource in the requested state.
    const confirmed = result.item ? mapRemoteBookmark(result.item) : null;
    if (!confirmed || confirmed.resourceId !== payload.resourceId || confirmed.active !== payload.active) {
      throw new PersistenceError("UNCONFIRMED_SAVE", true);
    }
    invalidateReadCache(`persistence:${tokenFingerprint(token)}:`);
    return result;
  },

  /** Admin-only scoped learning rows (server enforces role + unit scope). */
  async adminLearningData(token: string): Promise<{ progress: LearningProgress[]; quizAttempts: QuizAttempt[]; reviews: ReviewPack[] }> {
    const result = await request<{ ok: true; progress?: any[]; quizAttempts?: any[]; reviews?: any[] }>("persistence.adminLearningData", token);
    if (!Array.isArray(result.progress) || !Array.isArray(result.quizAttempts)) throw new PersistenceError("INVALID_RESPONSE", true);
    return {
      progress: mergeProgressRecords([], result.progress.map(mapRemoteProgress)),
      quizAttempts: mergeAttemptsById([], result.quizAttempts.map(mapRemoteQuizAttempt)),
      reviews: mergeReviewsByAttempt([], (result.reviews || []).map(mapRemoteReview))
    };
  }
};

export default persistenceService;
