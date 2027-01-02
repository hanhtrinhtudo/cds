export type ReviewSourceType = "practice" | "mock" | "official" | "learningQuiz";

export interface ReviewAnswer {
  no: number;
  qid: string | number;
  qtext: string;
  opts: string[];
  chosen: number;
  chosenText: string;
  correctIndex: number;
  correctText: string;
  ok: boolean;
  topic?: string;
  explain?: string;
}

export interface ReviewPack {
  userId?: string;
  sourceType: ReviewSourceType;
  attemptId: string;
  title: string;
  submittedAt: string;
  score: number;
  total: number;
  correct: number;
  wrong: number;
  skip: number;
  answers: ReviewAnswer[];
  updatedAt?: string;
  topicId?: string;
  assignmentId?: string;
  lessonVersion?: string;
  /** BUG04: a locally saved pack is "pending" until the server confirms
   *  it; only "confirmed" packs count toward score/history/report. */
  syncStatus?: "pending" | "confirmed";
}

export const REVIEW_KEYS = {
  latestOfficial: "ptkv_review_latest_official",
  latestMock: "ptkv_review_latest_mock",
  latestPractice: "ptkv_review_latest_practice",
  latestLearningQuiz: "ptkv_review_latest_learning_quiz",
  history: "ptkv_review_history"
} as const;

const latestKeyByType: Record<ReviewSourceType, string> = {
  official: REVIEW_KEYS.latestOfficial,
  mock: REVIEW_KEYS.latestMock,
  practice: REVIEW_KEYS.latestPractice,
  learningQuiz: REVIEW_KEYS.latestLearningQuiz
};

let activeUserId = "";
let hydratedRemoteReviews: ReviewPack[] | null = null;
const scopedHistoryKey = (userId: string) => `${REVIEW_KEYS.history}_${userId}`;
const scopedLatestKey = (userId: string, sourceType: ReviewSourceType) => `${latestKeyByType[sourceType]}_${userId}`;

// Cache is account-scoped only: with no active account nothing is read
// from (or written to) the legacy unscoped keys, so one learner's cached
// reviews can never surface in another learner's session. The server is
// the source of truth; a failed cache write must never break hydration.
const belongsToActiveUser = (pack: ReviewPack) =>
  Boolean(activeUserId) && (!pack.userId || pack.userId === activeUserId);

const safeReadPackList = (): ReviewPack[] => {
  if (!activeUserId) return [];
  try {
    const value = JSON.parse(localStorage.getItem(scopedHistoryKey(activeUserId)) || "[]");
    return Array.isArray(value) ? value.filter(belongsToActiveUser) : [];
  } catch {
    return [];
  }
};

const cacheWrite = (write: () => void) => { try { write(); } catch { /* disposable cache */ } };

export const reviewService = {
  setCurrentUser(userId: string): void {
    if (activeUserId !== userId) hydratedRemoteReviews = null;
    activeUserId = userId;
  },

  clearCurrentUser(): void {
    activeUserId = "";
    hydratedRemoteReviews = null;
  },

  hydrateRemoteReviews(userId: string, reviews: ReviewPack[]): void {
    // API-08: a stale hydration for the previous account must not steal
    // the active-user slot (or cache) from the successor session. Login
    // sets the active user first, so a mismatch here is always stale.
    if (activeUserId && activeUserId !== userId) return;
    activeUserId = userId;
    const seen = new Set<string>();
    // Server rows are confirmed; local pending packs the server does not
    // have yet are preserved (input not lost) but stay pending/un-counted.
    const confirmedKeys = new Set(reviews.map(pack => `${pack.sourceType}:${pack.attemptId}`));
    // In-memory pending packs are adopted only for their own account (a
    // pack saved with no active account must never leak into the next
    // login); scoped-cache packs already belong to this account.
    const localPending = [
      ...(hydratedRemoteReviews || []).filter(pack => pack.userId === userId),
      ...safeReadPackList(),
    ].filter(pack => pack.syncStatus !== "confirmed" && !confirmedKeys.has(`${pack.sourceType}:${pack.attemptId}`));
    hydratedRemoteReviews = [...reviews.map(pack => ({ ...pack, syncStatus: "confirmed" as const })), ...localPending]
      .filter(pack => !pack.userId || pack.userId === userId)
      .sort((a,b)=>String(b.submittedAt||"").localeCompare(String(a.submittedAt||""))).filter(pack=>{const k=`${pack.sourceType}:${pack.attemptId}`;if(seen.has(k))return false;seen.add(k);return true;});
    // Official packs are server-confirmed only: never persisted to localStorage.
    const cacheable = hydratedRemoteReviews.filter(pack => pack.sourceType !== "official");
    cacheWrite(() => {
      localStorage.setItem(scopedHistoryKey(userId), JSON.stringify(cacheable.slice(0, 50)));
      (["mock","practice","learningQuiz"] as ReviewSourceType[]).forEach(type=>{const latest=cacheable.find(pack=>pack.sourceType===type&&pack.syncStatus==="confirmed");if(latest)localStorage.setItem(scopedLatestKey(userId,type),JSON.stringify(latest));else localStorage.removeItem(scopedLatestKey(userId,type));});
      localStorage.removeItem(scopedLatestKey(userId,"official"));
    });
  },

  saveReviewPack(input: ReviewPack): void {
    // Saving locally never confirms: default to pending unless the caller
    // already holds a server-confirmed pack.
    const pack: ReviewPack = {
      ...input,
      userId: input.userId || activeUserId || undefined,
      syncStatus: input.syncStatus === "confirmed" ? "confirmed" : "pending",
    };
    const keyOf = (item: ReviewPack) => `${item.sourceType}:${item.attemptId}`;
    if (pack.userId && activeUserId && pack.userId !== activeUserId) return; // another account's pack
    if (pack.sourceType === "official" || !activeUserId) {
      // In-memory only: official packs until server hydration confirms
      // them, and any pack while no account is active (never unscoped).
      const base = hydratedRemoteReviews || safeReadPackList().filter(item=>item.sourceType!=="official");
      hydratedRemoteReviews = [pack, ...base.filter(item => keyOf(item) !== keyOf(pack))].slice(0, 50);
      return;
    }
    const previous = safeReadPackList().filter(item=>item.sourceType!=="official");
    const next = [pack, ...previous.filter(item => keyOf(item) !== keyOf(pack))].slice(0, 30);
    cacheWrite(() => {
      // Latest-review slot holds the last confirmed pack only; a pending
      // pack must not evict it before the server confirms.
      if (pack.syncStatus === "confirmed") localStorage.setItem(scopedLatestKey(activeUserId, pack.sourceType), JSON.stringify(pack));
      localStorage.setItem(scopedHistoryKey(activeUserId), JSON.stringify(next));
    });
    if (hydratedRemoteReviews) hydratedRemoteReviews = [pack, ...hydratedRemoteReviews.filter(item => keyOf(item) !== keyOf(pack))].slice(0,50);
  },

  /** Confirmed packs only: pending/rejected local packs never count
   *  toward score, history, weak-topic or report aggregation. */
  getReviewHistory(): ReviewPack[] {
    const all = hydratedRemoteReviews || safeReadPackList().filter(item=>item.sourceType!=="official");
    return all.filter(item => item.syncStatus === "confirmed");
  },

  getPendingReviews(): ReviewPack[] {
    const all = hydratedRemoteReviews || safeReadPackList();
    return all.filter(item => item.syncStatus !== "confirmed");
  },

  markReviewConfirmed(sourceType: ReviewSourceType, attemptId: string, expectedUserId?: string): void {
    // API-08: confirmation belongs to its own account only; under a
    // successor session it is a no-op (server row re-hydrates on the
    // owner's next login), never a mark on the new account's cache.
    if (expectedUserId && expectedUserId !== activeUserId) return;
    const keyOf = (item: ReviewPack) => `${item.sourceType}:${item.attemptId}`;
    const target = `${sourceType}:${attemptId}`;
    if (hydratedRemoteReviews) {
      hydratedRemoteReviews = hydratedRemoteReviews.map(item =>
        keyOf(item) === target && (!item.userId || item.userId === activeUserId)
          ? { ...item, syncStatus: "confirmed" as const } : item);
    }
    if (!activeUserId) return;
    const cached = safeReadPackList();
    const confirmedPack = cached.find(item => keyOf(item) === target)
      || hydratedRemoteReviews?.find(item => keyOf(item) === target);
    if (cached.some(item => keyOf(item) === target)) {
      cacheWrite(() => localStorage.setItem(scopedHistoryKey(activeUserId),
        JSON.stringify(cached.map(item => keyOf(item) === target ? { ...item, syncStatus: "confirmed" as const } : item))));
    }
    if (confirmedPack && sourceType !== "official") {
      cacheWrite(() => localStorage.setItem(scopedLatestKey(activeUserId, sourceType),
        JSON.stringify({ ...confirmedPack, syncStatus: "confirmed" as const })));
    }
  },

  getLatestReview(sourceType: ReviewSourceType): ReviewPack | null {
    if (sourceType === "official") return hydratedRemoteReviews?.find(pack=>pack.sourceType==="official" && pack.syncStatus==="confirmed") || null;
    if (!activeUserId) return null;
    try {
      const value = localStorage.getItem(scopedLatestKey(activeUserId, sourceType));
      const pack = value ? JSON.parse(value) as ReviewPack : null;
      return pack && belongsToActiveUser(pack) && pack.syncStatus === "confirmed" ? pack : null;
    } catch {
      return null;
    }
  }
};

export default reviewService;
