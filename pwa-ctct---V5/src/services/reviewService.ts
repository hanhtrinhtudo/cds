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
  lessonVersion?: string;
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

const safeReadPackList = (): ReviewPack[] => {
  try {
    const raw = activeUserId
      ? localStorage.getItem(scopedHistoryKey(activeUserId))
      : localStorage.getItem(REVIEW_KEYS.history);
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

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
    activeUserId = userId;
    const seen = new Set<string>();
    hydratedRemoteReviews = [...reviews].sort((a,b)=>String(b.submittedAt||"").localeCompare(String(a.submittedAt||""))).filter(pack=>{const k=`${pack.sourceType}:${pack.attemptId}`;if(seen.has(k))return false;seen.add(k);return true;});
    // Official packs are server-confirmed only: never persisted to localStorage.
    const cacheable = hydratedRemoteReviews.filter(pack => pack.sourceType !== "official");
    localStorage.setItem(scopedHistoryKey(userId), JSON.stringify(cacheable.slice(0, 50)));
    (["mock","practice","learningQuiz"] as ReviewSourceType[]).forEach(type=>{const latest=cacheable.find(pack=>pack.sourceType===type);if(latest)localStorage.setItem(scopedLatestKey(userId,type),JSON.stringify(latest));else localStorage.removeItem(scopedLatestKey(userId,type));});
    localStorage.removeItem(scopedLatestKey(userId,"official"));
  },

  saveReviewPack(pack: ReviewPack): void {
    const keyOf = (item: ReviewPack) => `${item.sourceType}:${item.attemptId}`;
    if (pack.sourceType === "official") {
      // In-memory only until server hydration confirms it; not official local data.
      const base = hydratedRemoteReviews || safeReadPackList().filter(item=>item.sourceType!=="official");
      hydratedRemoteReviews = [pack, ...base.filter(item => keyOf(item) !== keyOf(pack))].slice(0, 50);
      return;
    }
    const latestKey = activeUserId ? scopedLatestKey(activeUserId, pack.sourceType) : latestKeyByType[pack.sourceType];
    const historyKey = activeUserId ? scopedHistoryKey(activeUserId) : REVIEW_KEYS.history;
    localStorage.setItem(latestKey, JSON.stringify(pack));
    const previous = safeReadPackList().filter(item=>item.sourceType!=="official");
    const next = [pack, ...previous.filter(item => keyOf(item) !== keyOf(pack))].slice(0, 30);
    localStorage.setItem(historyKey, JSON.stringify(next));
    if (hydratedRemoteReviews) hydratedRemoteReviews = [pack, ...hydratedRemoteReviews.filter(item => keyOf(item) !== keyOf(pack))].slice(0,50);
  },

  getReviewHistory(): ReviewPack[] {
    return hydratedRemoteReviews || safeReadPackList().filter(item=>item.sourceType!=="official");
  },

  getLatestReview(sourceType: ReviewSourceType): ReviewPack | null {
    if (sourceType === "official") return hydratedRemoteReviews?.find(pack=>pack.sourceType==="official") || null;
    try {
      const value = activeUserId
        ? localStorage.getItem(scopedLatestKey(activeUserId, sourceType))
        : localStorage.getItem(latestKeyByType[sourceType]);
      return value ? JSON.parse(value) as ReviewPack : null;
    } catch {
      return null;
    }
  }
};

export default reviewService;
