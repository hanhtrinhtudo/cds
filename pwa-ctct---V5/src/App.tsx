import React, { useState, useEffect, lazy, Suspense } from "react";
import { User, UserRole, LearningTopic, LearningProgress, QuizAttempt, ExamAttempt, AccountStatus, LearningStatus, Exam, Unit, Question, News, TopicCategory } from "./types";
import Auth from "./components/Auth";
import Dashboard from "./components/Dashboard";
import { AppCaption, AppHeading, AppLabel } from "./components/ui";
// Heavy route screens load on first navigation instead of blocking login/home.
const LearningCenter = lazy(() => import("./components/LearningCenter"));
const LegalCenter = lazy(() => import("./components/LegalCenter"));
const PracticeQuiz = lazy(() => import("./components/PracticeQuiz"));
const OfficialExam = lazy(() => import("./components/OfficialExam"));
const AITutor = lazy(() => import("./components/AITutor"));
const ResultsAndRanking = lazy(() => import("./components/ResultsAndRanking"));
const PoliticalEducationQualityCenter = lazy(() => import("./components/PoliticalEducationQualityCenter"));
const CdsV2Center = lazy(() => import("./components/CdsV2Center"));
const AdminPanel = lazy(() => import("./components/AdminPanel"));
const AdminCommandShell = lazy(() => import("./components/admin/AdminCommandShell"));
const NewsCenter = lazy(() => import("./components/NewsCenter"));
const RouteFallback = () => <div className="p-6 text-sm font-semibold text-[var(--app-color-text-muted)]" role="status" aria-live="polite" aria-busy="true">Đang tải…</div>;
import { BookOpen, HelpCircle, MessageSquare, Award, Shield, User as UserIcon, LogOut, Bell, Menu, X, Landmark, Compass, Flame, Home, GraduationCap, ClipboardCheck, MessageCircleCode, UserSquare2, Newspaper, Scale, Trophy, FileQuestion, Target } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";

import { apiClient } from "./services/apiClient";
import { authService, isLegacyAppsScriptAuthMode } from "./services/authService";
import { userService } from "./services/userService";
import { learningService } from "./services/learningService";
import { quizService } from "./services/quizService";
import { examService } from "./services/examService";
import { dedupeNews, newsService } from "./services/newsService";
import { notificationService } from "./services/notificationService";
import { auditService } from "./services/auditService";
import { permissionService } from "./services/permissionService";
import { RankingEntry, reportService } from "./services/reportService";
import { legacyUnits } from "./data/cdsLegacyData";
import { cdsLegacyService } from "./services/cdsLegacyService";
import { reviewService } from "./services/reviewService";
import { educationQualityService } from "./services/educationQualityService";
import {
  persistenceService,
  PersistenceError,
  QuizAttemptWritePayload,
  ReviewWritePayload,
  mapRemoteBookmark,
  mapRemoteProgress,
  mapRemoteQuizAttempt,
  mergeAttemptsById,
  mergeProgressRecords
} from "./services/persistenceService";
import { offlineSyncQueue } from "./services/offlineSyncQueue";
import { analyticsService, AnalyticsEventPayload, AnalyticsEventType } from "./services/analyticsService";
import { scrollAppToTop } from "./utils/scroll";
import { avatarInitial, displayPersonName } from "./utils/display";
import { deriveAdminLearningData } from "./utils/adminLearning";

const NEWS_CACHE_KEY = "ptkv_dashboard_news_cache_v1";
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
const LEGACY_BOOTSTRAP_TIMEOUT_MS = 8_000;

const settleBootstrap = async <T,>(request: Promise<T>, fallback: T): Promise<T> => {
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<T>(resolve => { timer = window.setTimeout(() => resolve(fallback), LEGACY_BOOTSTRAP_TIMEOUT_MS); })
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
};

const deferNonCritical = (task: () => void, delayMs = 700) => {
  const run = () => { try { task(); } catch { /* background only */ } };
  const idle = (window as any).requestIdleCallback as ((cb: () => void, opts?: any) => number) | undefined;
  if (idle) window.setTimeout(() => idle(run, { timeout: 2500 }), delayMs);
  else window.setTimeout(run, delayMs);
};

const LEGACY_AUTH_UNITS: Unit[] = [
  {
    id: "legacy_unit",
    name: "Đơn vị chưa cập nhật",
    type: "legacy",
    description: "Thông tin đơn vị sẽ được cập nhật sau khi đăng nhập"
  }
];


// --- Chuẩn hoá hiển thị phía giao diện: khử trùng cũ/mới, chỉ bài đã phát
// hành mới tới người học, điểm 0 thật khác "chưa có điểm". ---
const normalizeTitleKey = (value?: string) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const dedupeById = <T extends { id?: string }>(items: T[]): T[] => {
  const seen = new Set<string>(); const out: T[] = [];
  for (const item of items || []) { const key = String(item?.id || ""); if (key && seen.has(key)) continue; if (key) seen.add(key); out.push(item); }
  return out;
};
const dedupeTopics = (items: LearningTopic[]): LearningTopic[] => {
  const seen = new Set<string>(); const out: LearningTopic[] = [];
  for (const item of items || []) {
    if (!item?.title) continue;
    const keys = [`id:${item.id}`, `title:${normalizeTitleKey(item.title)}`];
    if (keys.some(key => seen.has(key))) continue;
    keys.forEach(key => seen.add(key)); out.push(item);
  }
  return out;
};
const isLearnerVisibleTopic = (topic: LearningTopic) =>
  !topic.editorialStatus || topic.editorialStatus === "approved" || topic.editorialStatus === "published";
// Bài giảng/học liệu đã phát hành (bản ghi chất lượng) thành chuyên đề học
// tập dùng chung cho Học tập, nhiệm vụ trang chủ, lớp tập trung và Ôn tập.
const publishedRecordToTopic = (record: any): LearningTopic | null => {
  const payload = record?.payload || {};
  const title = String(payload.title || "").trim();
  if (!title || record.status !== "published" || !["lesson", "library"].includes(record.type)) return null;
  const legal = /pháp luật|luật|nghị định|thông tư/i.test(`${title} ${payload.topic || ""}`);
  return {
    id: record.id, title,
    category: legal ? TopicCategory.LEGAL : TopicCategory.POLITICAL,
    description: String(payload.source || payload.scope || "Bài giảng đã phát hành"),
    objective: String(payload.objective || payload.reviewQuestions || payload.content || "").slice(0, 400),
    content: String(payload.content || payload.reviewQuestions || ""),
    contentType: "document", estimatedMinutes: 30, required: record.type === "lesson",
    difficulty: "Trung bình", tags: ["Bài giảng đã phát hành"],
    references: payload.contentRef ? [String(payload.contentRef)] : [],
    createdBy: String(payload.instructor || ""), createdAt: record.createdAt || new Date().toISOString(),
    updatedAt: record.updatedAt || new Date().toISOString(), editorialStatus: "published",
    version: payload.versionLabel ? String(payload.versionLabel) : undefined,
    discussionQuestions: payload.reviewQuestions ? [String(payload.reviewQuestions)] : undefined,
    lessonFile: payload.fileId ? { fileId: String(payload.fileId), fileName: String(payload.fileName || title), fileMime: String(payload.fileMime || ""), fileSize: Number(payload.fileSize || 0), fileExt: String(payload.fileExt || "") } : undefined
  };
};

const HASH_ROUTES: Record<string, string> = {
  "": "dashboard",
  "trang-chu": "dashboard",
  "hoc-tap": "learning",
  "luyen-tap": "quiz",
  "kiem-tra": "exams",
  "chinh-sach": "legal",
  "tin-tuc": "news",
  "hoi-ai": "aitutor",
  "ca-nhan": "ranking",
  "chat-luong": "quality",
  "quan-tri": "admin"
};
const TAB_HASHES: Record<string, string> = {
  dashboard: "trang-chu",
  learning: "hoc-tap",
  quiz: "luyen-tap",
  exams: "kiem-tra",
  legal: "chinh-sach",
  news: "tin-tuc",
  news_detail: "tin-tuc",
  aitutor: "hoi-ai",
  ranking: "ca-nhan",
  quality: "chat-luong",
  admin: "quan-tri"
};
const tabFromHash = () => HASH_ROUTES[window.location.hash.replace(/^#\/?/, "").split("/")[0]] || "dashboard";
// Tài khoản quản lý vào thẳng khu vực chỉ huy khi không có deep-link tường
// minh; link học tập/chất lượng/... vẫn mở đúng màn đó, menu Quản trị luôn
// hiển thị để quay lại. Không ép shell lên mọi route như trước.
const enterManagementHomeIfDefaultRoute = (user: User | null, setTab: (tab: string) => void) => {
  if (!user || user.mustChangePassword || !permissionService.isManagement(user)) return;
  const hash = window.location.hash.replace(/^#\/?/, "").split("/")[0];
  if (hash && hash !== "trang-chu") return;
  setTab("admin");
  window.history.replaceState(null, "", "#/quan-tri");
};

export default function App() {
  const prefersReducedMotion = useReducedMotion();
  // App state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [topics, setTopics] = useState<LearningTopic[]>([]);
  const [allQuestions, setAllQuestions] = useState<Question[]>([]);
  const [progress, setProgress] = useState<LearningProgress[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [examAttempts, setExamAttempts] = useState<ExamAttempt[]>([]);
  const [news, setNews] = useState<News[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsLoadError, setNewsLoadError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Layout navigation states
  const [activeTab, setActiveTab] = useState<string>(() => tabFromHash());
  const [navigationSequence, setNavigationSequence] = useState(0);
  const [navArg, setNavArg] = useState<any>(null); // auxiliary argument passed across modules
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNotificationPanel, setShowNotificationPanel] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [previewAsLearner, setPreviewAsLearner] = useState(false);
  const [accessDeniedTab, setAccessDeniedTab] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);

  useEffect(() => {
    setShowNotificationPanel(false);
    setMobileMenuOpen(false);
  }, [activeTab, navigationSequence]);

  // Streak & Performance variables (derived / persistent)
  const [averageScore, setAverageScore] = useState<number | null>(null);
  const [publishedLessonTopics, setPublishedLessonTopics] = useState<LearningTopic[]>([]);
  const [bookmarkedTopicIds, setBookmarkedTopicIds] = useState<string[]>([]);
  const [persistenceAvailable, setPersistenceAvailable] = useState(false);
  const [persistenceLoadError, setPersistenceLoadError] = useState("");
  const [dataLoadError, setDataLoadError] = useState("");
  const [analyticsAvailable, setAnalyticsAvailable] = useState(false);
  const [analyticsSessionId] = useState(() => `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  // Initialize and check current user session
  useEffect(() => {
    const initApp = async () => {
      try {
        if (isLegacyAppsScriptAuthMode()) {
          setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
          const user = await settleBootstrap(authService.me(), null);
          if (user) {
            setCurrentUser(user);
            enterManagementHomeIfDefaultRoute(user, setActiveTab);
            if (!user.mustChangePassword) void loadAllData();
          }
          return;
        }
        const availableUnits = await userService.getUnits();
        setUnits(availableUnits);
        const user = await settleBootstrap(authService.me(), null);
        if (user) {
          setCurrentUser(user);
          enterManagementHomeIfDefaultRoute(user, setActiveTab);
          if (!user.mustChangePassword) void loadAllData();
        }
      } catch (err) {
        console.error("Lỗi khởi tạo phiên đăng nhập:", err);
      } finally {
        setIsLoading(false);
      }
    };
    initApp();
  }, []);

  const loadPublishedLessonTopics = async () => {
    try {
      const records = await educationQualityService.loadRemoteRecords();
      setPublishedLessonTopics(dedupeTopics((records as any[]).map(publishedRecordToTopic).filter(Boolean) as LearningTopic[]));
    } catch { /* giữ danh sách đang hiển thị; lỗi tải không biến thành "chưa có bài" */ }
  };

  const loadAllData = async () => {
  if (isLegacyAppsScriptAuthMode()) {
    const sessionUser = authService.getCurrentUser();
    const [topicsResult, examsResult] = await Promise.allSettled([
      settleBootstrap(learningService.getTopics(), [] as LearningTopic[]),
      settleBootstrap(examService.getExams(), [] as Exam[])
    ]);
    const fetchedTopics = topicsResult.status === "fulfilled" ? topicsResult.value : topics;
    const fetchedExams = examsResult.status === "fulfilled" ? examsResult.value : exams;
    setDataLoadError(topicsResult.status === "rejected" || examsResult.status === "rejected" ? "Một phần dữ liệu chưa tải được; số liệu hiển thị có thể chưa cập nhật, không đồng nghĩa bằng 0." : "");

    setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
    setTopics(dedupeTopics(fetchedTopics));
    setExams(dedupeById(fetchedExams));
    void loadPublishedLessonTopics();
    setNotifications([]);
    setProgress(
      sessionUser
        ? cdsLegacyService
            .getProgress()
            .map(item => ({ ...item, userId: sessionUser.id }))
        : []
    );

    // First paint uses topics/exams already loaded. Questions/users/history,
    // persistence and news are useful but must not compete with the first
    // Apps Script calls or block the home/admin screen.
    deferNonCritical(() => { void loadOptionalLegacyData(sessionUser); }, 500);
    if (sessionUser) deferNonCritical(() => { void hydratePersistenceData(sessionUser); }, 1400);
    deferNonCritical(() => { void loadNewsInBackground(); }, 2200);
    return;
  }
    try {
      const sessionUser = authService.getCurrentUser();
      const canViewUsers = permissionService.isManagement(sessionUser);
      const canViewAuditLogs = permissionService.canViewAuditLogs(sessionUser);
      const [
        fetchedUsers,
        fetchedUnits,
        fetchedTopics,
        fetchedExams,
        fetchedQuestions,
        fetchedQuizHistory,
        fetchedExamHistory,
        fetchedNews,
        fetchedNotifications,
        fetchedAuditLogs,
        fetchedRankings
      ] = (await Promise.allSettled([
        canViewUsers ? userService.getUsers() : Promise.resolve([]),
        userService.getUnits(),
        learningService.getTopics(),
        examService.getExams(),
        quizService.getQuestions(),
        quizService.getQuizHistory(),
        examService.getExamHistory(),
        newsService.getNews(),
        notificationService.getNotifications(),
        canViewAuditLogs ? auditService.getAuditLogs() : Promise.resolve([]),
        reportService.getRankings()
      ])).map((r:any)=>r.status==="fulfilled"?r.value:[]) as any;

      setUsers(dedupeById(fetchedUsers));
      setUnits(fetchedUnits);
      setTopics(dedupeTopics(fetchedTopics));
      setExams(dedupeById(fetchedExams));
      setAllQuestions(dedupeById(fetchedQuestions));
      setQuizAttempts(dedupeById(fetchedQuizHistory));
      setExamAttempts(dedupeById(fetchedExamHistory));
      setNews(dedupeNews(fetchedNews));
      setNotifications(fetchedNotifications);
      setAuditLogs(fetchedAuditLogs);
      setRankings(dedupeById(fetchedRankings as any) as RankingEntry[]);

      void loadPublishedLessonTopics();
      const meUser = authService.getCurrentUser();
      if (meUser) {
        const progresses = fetchedTopics.map((t: any) => t.progress).filter(Boolean) as LearningProgress[];
        setProgress(progresses);

        setAverageScore(calculateLatestResultScore(meUser.id, fetchedQuizHistory, fetchedExamHistory));
      }
    } catch (err) {
      setDataLoadError("Chưa tải được dữ liệu hệ thống; dữ liệu đang hiển thị có thể chưa cập nhật.");
      console.error("Lỗi đồng bộ dữ liệu hệ thống:", err);
    }
  };

const hydratePersistenceData = async (sessionUser: User): Promise<boolean> => {
  reviewService.setCurrentUser(sessionUser.id);
  const token = apiClient.getAuthToken();
  if (!token) {
    setPersistenceAvailable(false);
    return false;
  }
  try {
    const health = await persistenceService.health();
    if (!persistenceService.isSupported(health)) {
      setPersistenceAvailable(false);
      return false;
    }
    setPersistenceAvailable(true);
    let [remoteProgress, remoteAttempts, remoteReviews, remoteBookmarks] = await Promise.all([
      persistenceService.getProgress(token),
      persistenceService.listQuizAttempts(token),
      persistenceService.listReviews(token),
      persistenceService.listBookmarks(token)
    ]);
    const syncResult = await offlineSyncQueue.flushQueue(token, sessionUser.id);
    if (syncResult.succeeded > 0) {
      [remoteProgress, remoteAttempts, remoteReviews, remoteBookmarks] = await Promise.all([
        persistenceService.getProgress(token),
        persistenceService.listQuizAttempts(token),
        persistenceService.listReviews(token),
        persistenceService.listBookmarks(token)
      ]);
    }
    const ownedProgress = remoteProgress.map(item => ({ ...item, userId: sessionUser.id }));
    const ownedAttempts = remoteAttempts.map(item => ({ ...item, userId: sessionUser.id }));
    // Admin/quality/force screens must aggregate scoped server rows for all
    // learners, never the admin's own session rows (WP01-BUG-03).
    let scopedProgress: LearningProgress[] = [], scopedAttempts: QuizAttempt[] = [];
    if (permissionService.isManagement(sessionUser)) {
      const [scoped, qualityRecords, fetchedTopics] = await Promise.all([
        persistenceService.adminLearningData(token),
        educationQualityService.loadRemoteRecords().catch(() => [] as any[]),
        learningService.getTopics().catch(() => [] as LearningTopic[])
      ]);
      // Reviews are server SSOT when progress/attempt rows are absent
      // (material self-checks): derive attempts + evidence-based completion
      // so Force/Learner/Quality/Overview match Report (WP01 final blocker).
      const derived = deriveAdminLearningData({ progress: scoped.progress, quizAttempts: scoped.quizAttempts, reviews: scoped.reviews, qualityRecords, topics: [...fetchedTopics, ...publishedLessonTopics] });
      scopedProgress = derived.progress; scopedAttempts = derived.quizAttempts;
    }
    setPersistenceLoadError("");
    setProgress(previous => mergeProgressRecords(previous, [...ownedProgress, ...scopedProgress]));
    setQuizAttempts(previous => mergeAttemptsById(previous, [...ownedAttempts, ...scopedAttempts]));
    reviewService.hydrateRemoteReviews(sessionUser.id, remoteReviews);
    setBookmarkedTopicIds(remoteBookmarks.filter(item => item.active).map(item => item.resourceId));
    setAverageScore(calculateLatestResultScore(sessionUser.id, ownedAttempts, examAttempts));
    await hydrateAnalyticsCapability(sessionUser, "APP_OPEN");
    return true;
  } catch (error) {
    setPersistenceAvailable(false);
    setPersistenceLoadError("Chưa tải được tiến độ và kết quả tự kiểm tra từ máy chủ; trạng thái hiển thị có thể chưa cập nhật, không đồng nghĩa chưa học.");
    if ((import.meta as any).env?.DEV) console.warn("[persistence] Hydration unavailable", error);
    return false;
  }
};

const hydrateAnalyticsCapability = async (sessionUser: User, initialEvent?: AnalyticsEventType): Promise<boolean> => {
  const token = apiClient.getAuthToken();
  if (!token) {
    setAnalyticsAvailable(false);
    return false;
  }
  try {
    const health = await analyticsService.health(token);
    const supported = analyticsService.isSupported(health);
    setAnalyticsAvailable(supported);
    if (supported && initialEvent) {
      void analyticsService.logEvent(token, {
        eventType: initialEvent,
        resourceType: "app",
        sessionId: analyticsSessionId,
        metadata: { role: sessionUser.role }
      }).catch(() => undefined);
    }
    return supported;
  } catch {
    setAnalyticsAvailable(false);
    return false;
  }
};

const logAnalyticsEvent = (eventType: AnalyticsEventType, event: Partial<AnalyticsEventPayload> = {}) => {
  if (!analyticsAvailable) return;
  const token = apiClient.getAuthToken();
  if (!token) return;
  // Analytics writes are non-critical and Apps Script is slow: never compete
  // with the data request for the screen the user just opened.
  deferNonCritical(() => { void analyticsService.logEvent(token, {
    eventType,
    sessionId: analyticsSessionId,
    ...event
  }).catch(() => undefined); }, 1200);
};

  useEffect(() => {
    if (!currentUser || !persistenceAvailable) return undefined;
    const flushWhenOnline = () => {
      const token = apiClient.getAuthToken();
      if (token) void offlineSyncQueue.flushQueue(token, currentUser.id);
    };
    window.addEventListener("online", flushWhenOnline);
    return () => window.removeEventListener("online", flushWhenOnline);
  }, [currentUser, persistenceAvailable]);
const loadOptionalLegacyData = async (sessionUser: User | null) => {
  const canViewUsers = permissionService.isManagement(sessionUser);
  const canViewAuditLogs = permissionService.canViewAuditLogs(sessionUser);
  const [questionsResult, quizHistoryResult, examHistoryResult, rankingsResult, usersResult, auditResult] = await Promise.allSettled([
    quizService.getQuestions(), quizService.getQuizHistory(), examService.getExamHistory(), reportService.getRankings(),
    canViewUsers ? userService.getUsers() : Promise.resolve([]),
    canViewAuditLogs ? auditService.getAuditLogs() : Promise.resolve([])
  ]);
  if (questionsResult.status === "fulfilled") setAllQuestions(dedupeById(questionsResult.value));
  if (quizHistoryResult.status === "fulfilled") setQuizAttempts(previous => dedupeById([...previous, ...quizHistoryResult.value]));
  if (examHistoryResult.status === "fulfilled") setExamAttempts(previous => dedupeById([...previous, ...examHistoryResult.value]));
  if (sessionUser) {
    const realQuizAttempts = quizHistoryResult.status === "fulfilled"
      ? quizHistoryResult.value.filter(item => item.userId === sessionUser.id && item.status === "submitted")
      : [];
    const realExamAttempts = examHistoryResult.status === "fulfilled"
      ? examHistoryResult.value.filter(item => item.userId === sessionUser.id && item.status !== "in_progress")
      : [];
    setAverageScore(calculateLatestResultScore(sessionUser.id, realQuizAttempts, realExamAttempts));
  }
  if (rankingsResult.status === "fulfilled") setRankings(dedupeById(rankingsResult.value as any) as RankingEntry[]);
  if (usersResult.status === "fulfilled") setUsers(dedupeById(usersResult.value));
  if (auditResult.status === "fulfilled") setAuditLogs(auditResult.value);
};

const loadNewsInBackground = async () => {
  const cachedNews = readCachedNews();
  if (cachedNews.length) {
    setNews(current => current.length ? dedupeNews(current) : cachedNews);
  }
  setNewsLoading(true);
  setNewsLoadError(null);
  try {
    const fetchedNews = await newsService.getNews();
    const uniqueNews = dedupeNews(fetchedNews);
    setNews(uniqueNews);
    writeCachedNews(uniqueNews);
  } catch (err) {
    console.warn("Không tải được tin tức nền:", err);
    setNewsLoadError("Không tải được tin tức.");
  } finally {
    setNewsLoading(false);
  }
};

const readCachedNews = (): News[] => {
  try {
    const raw = localStorage.getItem(NEWS_CACHE_KEY) || sessionStorage.getItem(NEWS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { savedAt?: number; items?: News[] };
    if (!parsed.savedAt || Date.now() - parsed.savedAt > NEWS_CACHE_TTL_MS) return [];
    return dedupeNews(Array.isArray(parsed.items) ? parsed.items : []);
  } catch {
    return [];
  }
};

const writeCachedNews = (items: News[]) => {
  try {
    const payload = JSON.stringify({ savedAt: Date.now(), items: dedupeNews(items).slice(0, 40) });
    localStorage.setItem(NEWS_CACHE_KEY, payload);
    sessionStorage.setItem(NEWS_CACHE_KEY, payload);
  } catch {
    // Storage can be unavailable in some browser modes.
  }
};

const scoreTimestamp = (value?: string) => {
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
};

const latestScore = (scores: Array<{ score: number; at?: string }>) => {
  const valid = scores
    .filter(item => Number.isFinite(item.score))
    .sort((a, b) => scoreTimestamp(b.at) - scoreTimestamp(a.at));
  return valid.length ? Number(valid[0].score.toFixed(1)) : null;
};

const calculateLatestResultScore = (userId: string, quizzes: QuizAttempt[], exams: ExamAttempt[]) => {
  const submittedExams = exams
    .filter(item => item.userId === userId && item.status !== "in_progress" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt || item.startedAt }));
  const officialReviews = reviewService.getReviewHistory()
    .filter(item => item.sourceType === "official" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  const latestOfficial = latestScore([...submittedExams, ...officialReviews]);
  if (latestOfficial !== null) return latestOfficial;

  const mockReviews = reviewService.getReviewHistory()
    .filter(item => item.sourceType === "mock" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  const latestMock = latestScore(mockReviews);
  if (latestMock !== null) return latestMock;

  const practiceScores = quizzes
    .filter(item => item.userId === userId && item.status === "submitted" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt || item.startedAt }));
  const localReviewScores = reviewService.getReviewHistory()
    .filter(item => ["practice", "learningQuiz"].includes(item.sourceType) && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  return latestScore([...practiceScores, ...localReviewScores]);
};
  // Authentication triggers
  const handleLogin = async (user: User | null) => {
    if (user) {
      setCurrentUser(user);
      enterManagementHomeIfDefaultRoute(user, setActiveTab);
      if (user.mustChangePassword) return;
      if (isLegacyAppsScriptAuthMode()) {
        setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
        setIsLoading(true);
        await loadAllData();
        await hydrateAnalyticsCapability(user, "LOGIN");
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      await loadAllData();
      await hydrateAnalyticsCapability(user, "LOGIN");
      setIsLoading(false);
    } else {
      await authService.logout();
      setCurrentUser(null);
    }
  };

  const handleRegister = () => {
    // Auth.tsx now handles register directly via authService
  };

  const handleLogout = async () => {
    logAnalyticsEvent("LOGOUT", { resourceType: "auth" });
    await authService.logout();
    setCurrentUser(null);
    setPreviewAsLearner(false);
    setAccessDeniedTab(null);
    setNavArg(null);
    setActiveTab("dashboard");
    setMobileMenuOpen(false);
    setShowLogoutConfirm(false);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/trang-chu`);
    setPersistenceAvailable(false);
    setAnalyticsAvailable(false);
    setBookmarkedTopicIds([]);
    reviewService.clearCurrentUser();
  };

  // State update handlers
  const handleUpdateUserStatus = async (userId: string, status: AccountStatus) => {
    try {
      if (status === AccountStatus.ACTIVE) {
        const targetUser = users.find(user => user.id === userId);
        if (targetUser?.accountStatus === AccountStatus.SUSPENDED || targetUser?.accountStatus === AccountStatus.REJECTED) {
          await userService.reactivateUser(userId);
        } else {
          await userService.approveUser(userId);
        }
      } else if (status === AccountStatus.REJECTED) {
        await userService.rejectUser(userId);
      } else if (status === AccountStatus.SUSPENDED) {
        await userService.suspendUser(userId);
      } else {
        await userService.updateUser(userId, { accountStatus: status });
      }
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleCreateUser = async (data: {
    fullName: string;
    email: string;
    phone?: string;
    temporaryPassword: string;
    role: UserRole;
    unitId: string;
  }) => {
    await userService.createUser(data);
    await loadAllData();
  };

  const handleResetUserPassword = async (userId: string, temporaryPassword: string) => {
    await userService.resetPassword(userId, temporaryPassword);
    await loadAllData();
  };

  const handleChangeUserRole = async (userId: string, role: UserRole) => {
    await userService.changeRole(userId, role);
    await loadAllData();
  };

  const handleChangeUserUnit = async (userId: string, unit: string) => {
    await userService.changeUnit(userId, unit);
    await loadAllData();
  };

  const handleAddTopic = async (newTopic: LearningTopic) => {
    try {
      setTopics(previous => dedupeTopics([newTopic, ...previous]));
      await learningService.createTopic(newTopic);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateTopicAssignment = async (topicId: string, updatedFields: Partial<LearningTopic>) => {
    try {
      await learningService.assignTopic(topicId, {
        assignedUnitIds: updatedFields.assignedUnitIds || [],
        assignedUserIds: updatedFields.assignedUserIds || [],
        deadline: updatedFields.deadline,
        required: updatedFields.required
      });
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateTopicProgress = async (topicId: string, status: LearningStatus, percent: number) => {
    try {
      if (isLegacyAppsScriptAuthMode()) {
        const user = authService.getCurrentUser();
        if (!user) return;
        setProgress(prev => {
          const existing = prev.find(p => p.topicId === topicId && p.userId === user.id);
          const updated: LearningProgress = {
            id: existing?.id || `legacy_progress_${topicId}_${user.id}`,
            userId: user.id,
            topicId,
            status,
            progressPercent: percent,
            startedAt: existing?.startedAt || new Date().toISOString(),
            completedAt: status === LearningStatus.COMPLETED ? new Date().toISOString() : existing?.completedAt,
            lastAccessedAt: new Date().toISOString(),
            needReview: status === LearningStatus.NEED_REVIEW
          };
          return existing
            ? prev.map(p => (p.id === existing.id ? updated : p))
            : [...prev, updated];
        });
        const token = apiClient.getAuthToken();
        let confirmedOnServer = false;
        if (token) {
          const payload = {
            topicId,
            status: String(status) as "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "NEED_REVIEW",
            progressPercent: percent,
            needReview: status === LearningStatus.NEED_REVIEW
          };
          try {
            const result = await persistenceService.upsertProgress(token, payload);
            const confirmed = { ...mapRemoteProgress(result.item), userId: user.id };
            setProgress(previous => mergeProgressRecords(previous, [confirmed]));
            setPersistenceAvailable(true); setPersistenceLoadError("");
            confirmedOnServer = true;
          } catch (error) {
            if (!(error instanceof PersistenceError) || error.retryable) {
              offlineSyncQueue.enqueue(user.id, "progress.upsert", payload, topicId);
            }
          }
        }
        logAnalyticsEvent(status === LearningStatus.COMPLETED ? "MARK_COMPLETE" : "READ_PROGRESS", {
          eventId: status === LearningStatus.COMPLETED ? `complete_${user.id}_${topicId}` : undefined,
          resourceType: "learning_topic",
          resourceId: topicId,
          progressPercent: percent,
          status: String(status)
        });
        return confirmedOnServer;
      }
      await learningService.updateProgress(topicId, percent, status);
      await loadAllData();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  const handleSaveQuizAttempt = async (attempt: QuizAttempt) => {
    try {
      if (isLegacyAppsScriptAuthMode()) {
        setQuizAttempts(prev => {
          const next = [attempt, ...prev.filter(item => item.id !== attempt.id)];
          setAverageScore(calculateLatestResultScore(attempt.userId, next, examAttempts));
          return next;
        });
        const token = apiClient.getAuthToken();
        let confirmedOnServer = false;
        if (token) {
          const payload: QuizAttemptWritePayload = {
            attemptId: attempt.id,
            quizType: attempt.topicId ? "learningQuiz" : "practice",
            topicId: attempt.topicId,
            startedAt: attempt.startedAt,
            submittedAt: attempt.submittedAt || new Date().toISOString(),
            score: attempt.score,
            correct: attempt.correctCount,
            wrong: attempt.wrongCount,
            skip: Math.max(0, attempt.totalQuestions - attempt.correctCount - attempt.wrongCount),
            total: attempt.totalQuestions,
            answers: attempt.answers,
            device: "web",
            lessonVersion: attempt.lessonVersion,
            materialQuestions: attempt.materialQuestions
          };
          try {
            const result = await persistenceService.saveQuizAttempt(token, payload);
            const confirmed = { ...mapRemoteQuizAttempt(result.item), userId: attempt.userId };
            setQuizAttempts(previous => mergeAttemptsById(previous, [confirmed]));
            setPersistenceAvailable(true); setPersistenceLoadError("");
            confirmedOnServer = true;
          } catch (error) {
            if (!(error instanceof PersistenceError) || error.retryable) {
              offlineSyncQueue.enqueue(attempt.userId, "quizAttempt.save", payload as unknown as Record<string, unknown>, attempt.id);
            }
          }
        }
        logAnalyticsEvent("QUIZ_SUBMIT", {
          eventId: `quiz_${attempt.id}`,
          resourceType: attempt.topicId ? "learning_topic" : "practice_quiz",
          resourceId: attempt.topicId || attempt.id,
          score: attempt.score,
          status: attempt.status,
          metadata: { correct: attempt.correctCount, wrong: attempt.wrongCount, total: attempt.totalQuestions }
        });
        return confirmedOnServer;
      }
      await apiClient.post("/api/quiz/save-attempt", attempt);
      await loadAllData();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  const handleSaveReview = async (review: ReviewWritePayload) => {
    const user = authService.getCurrentUser();
    const token = apiClient.getAuthToken();
    if (!user || !persistenceAvailable || !token) return;
    try {
      await persistenceService.saveReview(token, review);
      logAnalyticsEvent("REVIEW_COMPLETE", {
        resourceType: review.sourceType,
        resourceId: review.attemptId,
        resourceTitle: review.title,
        score: review.score,
        metadata: { total: review.total, correct: review.correct, wrong: review.wrong, skip: review.skip }
      });
    } catch (error) {
      if (!(error instanceof PersistenceError) || error.retryable) {
        offlineSyncQueue.enqueue(user.id, "review.save", review as unknown as Record<string, unknown>, review.attemptId);
      }
    }
  };

  const handleToggleBookmark = async (topicId: string, active: boolean) => {
    const user = authService.getCurrentUser();
    if (!user) return;
    setBookmarkedTopicIds(previous => active
      ? Array.from(new Set([...previous, topicId]))
      : previous.filter(id => id !== topicId));
    const token = apiClient.getAuthToken();
    if (!persistenceAvailable || !token) return;
    const payload = { resourceType: "learning_topic" as const, resourceId: topicId, active };
    logAnalyticsEvent(active ? "BOOKMARK_ADD" : "BOOKMARK_REMOVE", {
      resourceType: "learning_topic",
      resourceId: topicId,
      status: active ? "active" : "inactive"
    });
    try {
      const result = await persistenceService.toggleBookmark(token, payload);
      const confirmed = mapRemoteBookmark(result.item);
      setBookmarkedTopicIds(previous => confirmed.active
        ? Array.from(new Set([...previous, confirmed.resourceId]))
        : previous.filter(id => id !== confirmed.resourceId));
    } catch (error) {
      if (!(error instanceof PersistenceError) || error.retryable) {
        offlineSyncQueue.enqueue(user.id, "bookmark.toggle", payload, `learning_topic:${topicId}`);
      }
    }
  };

  const handleSaveExamAttempt = async (attempt: ExamAttempt) => {
    try {
      if (isLegacyAppsScriptAuthMode()) {
        setExamAttempts(prev => {
          const next = [attempt, ...prev.filter(item => item.id !== attempt.id)];
          setAverageScore(calculateLatestResultScore(attempt.userId, quizAttempts, next));
          return next;
        });
        return;
      }
      await apiClient.post("/api/exam-attempts/save-attempt", attempt);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddExam = async (newExam: Exam) => {
    try {
      setExams(previous => dedupeById([newExam, ...previous]));
      await examService.createExam(newExam);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateExam = async (examId: string, updatedFields: Partial<Exam>) => {
    try {
      setExams(previous => previous.map(exam => exam.id === examId ? { ...exam, ...updatedFields } : exam));
      await examService.updateExam(examId, updatedFields);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const mainViewportRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    mainViewportRef.current?.scrollTo({ top: 0, behavior: "auto" });
    scrollAppToTop();
  }, [activeTab, navigationSequence]);

  React.useEffect(() => {
    const onRecordsChanged = () => { void loadPublishedLessonTopics(); };
    window.addEventListener("cds:records-changed", onRecordsChanged);
    return () => window.removeEventListener("cds:records-changed", onRecordsChanged);
  }, [currentUser?.id]);

  React.useEffect(() => {
    const updateOnlineStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);
    return () => {
      window.removeEventListener("online", updateOnlineStatus);
      window.removeEventListener("offline", updateOnlineStatus);
    };
  }, []);

  React.useEffect(() => {
    const onHashChange = () => {
      const tab = tabFromHash();
      if (!currentUser) return;
      if (!permissionService.canAccessRoute(currentUser, tab)) {
        setAccessDeniedTab(tab);
        setActiveTab(tab);
        setNavArg(null);
        setMobileMenuOpen(false);
        setNavigationSequence(previous => previous + 1);
        return;
      }
      setAccessDeniedTab(null);
      if (tab === "admin") setPreviewAsLearner(false);
      void loadPublishedLessonTopics();
      setActiveTab(tab);
      setNavArg(null);
      setMobileMenuOpen(false);
      setNavigationSequence(previous => previous + 1);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [currentUser]);

  // Làm mới dữ liệu hiển thị mỗi lần chuyển màn hình để bài/kỳ/kết quả vừa
  // tạo hiện ngay, không cần tải lại trang (F5).
  const refreshVisibleData = () => {
    if (!currentUser || currentUser.mustChangePassword) return;
    void loadPublishedLessonTopics();
    if (isLegacyAppsScriptAuthMode()) {
      void Promise.allSettled([learningService.getTopics(), examService.getExams()]).then(([topicsResult, examsResult]) => {
        if (topicsResult.status === "fulfilled") setTopics(dedupeTopics(topicsResult.value));
        if (examsResult.status === "fulfilled") setExams(dedupeById(examsResult.value));
      });
      void loadOptionalLegacyData(currentUser);
    } else {
      void loadAllData();
    }
  };

  const handleNavigate = (tab: string, arg?: any) => {
    if (!permissionService.canAccessRoute(currentUser, tab)) {
      setAccessDeniedTab(tab);
      setActiveTab(tab);
      setNavArg(null);
      setMobileMenuOpen(false);
      setNavigationSequence(previous => previous + 1);
      const deniedHash = `#/${TAB_HASHES[tab] || "trang-chu"}`;
      if (window.location.hash !== deniedHash) window.history.pushState(null, "", deniedHash);
      scrollAppToTop();
      return;
    }
    setAccessDeniedTab(null);
    refreshVisibleData();
    if (tab === "admin") setPreviewAsLearner(false);
    setActiveTab(tab);
    setNavArg(arg || null);
    setMobileMenuOpen(false);
    setNavigationSequence(previous => previous + 1);
    const nextHash = `#/${TAB_HASHES[tab] || "trang-chu"}`;
    if (window.location.hash !== nextHash) window.history.pushState(null, "", nextHash);
    scrollAppToTop();
    logAnalyticsEvent("TAB_OPEN", {
      resourceType: "tab",
      resourceId: tab,
      resourceTitle: tab,
      metadata: arg?.id || arg?.title ? { targetId: arg.id, targetTitle: arg.title } : {}
    });
    if (tab === "admin") logAnalyticsEvent("ADMIN_OPEN", { resourceType: "admin" });
    if (tab === "ranking") logAnalyticsEvent("RESULTS_OPEN", { resourceType: "profile" });
    if (tab === "news_detail" && arg) {
      logAnalyticsEvent("NEWS_VIEW", {
        resourceType: "news",
        resourceId: arg.id,
        resourceTitle: arg.title,
        category: arg.category
      });
    }
  };

  const clearNavArg = () => {
    setNavArg(null);
  };

  const handleDismissNotification = async (id: string) => {
    try {
      await notificationService.markAsRead(id);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  // Loading Indicator for backend hydration
  if (isLoading) {
    return (
      <div className="min-h-screen bg-[var(--app-color-brand-primary-dark)] flex flex-col items-center justify-center text-white" id="app-loading-screen" role="status" aria-live="polite" aria-busy="true">
        <div className="w-12 h-12 border-4 border-[var(--app-color-brand-gold)] border-t-transparent rounded-full motion-spinner mb-4" aria-hidden="true"></div>
        <p className="text-sm font-bold font-sans tracking-wide">Đang tải dữ liệu…</p>
      </div>
    );
  }

  // Conditionally render Authentication screen if not authenticated
  if (!currentUser || currentUser.mustChangePassword) {
    return <Auth currentUser={currentUser} onLogin={handleLogin} onRegister={handleRegister} units={units} />;
  }

  const isAdminRole = permissionService.isManagement(currentUser);
  // Bài đã phát hành đứng trước bản cũ trùng tên/mã để khử trùng cũ-mới.
  const mergedTopics = dedupeTopics([...publishedLessonTopics, ...topics]);
  const learnerUser: User = previewAsLearner ? { ...currentUser, role: UserRole.MEMBER } : currentUser;
  const showAccessDenied = Boolean(accessDeniedTab || !permissionService.canAccessRoute(currentUser, activeTab));
  const desktopNavItems = [
    { tab: "dashboard", label: "Trang chủ", icon: Home },
    { tab: "learning", label: "Học tập", icon: GraduationCap },
    { tab: "quiz", label: "Ôn tập", icon: FileQuestion },
    { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck },
    { tab: "ranking", label: "Hồ sơ", icon: Trophy },
    { tab: "quality", label: "Khám phá", icon: Target },
    ...(isAdminRole && !previewAsLearner ? [{ tab: "admin", label: "Quản trị", icon: Shield }] : [])
  ];
  const mobileNavItems = [
    { tab: "dashboard", label: "Trang chủ", icon: Home },
    { tab: "learning", label: "Học tập", icon: GraduationCap },
    { tab: "quiz", label: "Ôn tập", icon: FileQuestion },
    { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck },
    { tab: "ranking", label: "Hồ sơ", icon: UserSquare2 },
    { tab: "quality", label: "Khám phá", icon: Target }
  ];
  // Pháp luật/Tin tức/Hỏi AI nằm trong Khám phá, không thêm mục điều hướng.
  const breadcrumbLabels: Record<string, string> = {
    dashboard: "Trang chủ", learning: "Học tập", quiz: "Ôn tập", exams: "Kiểm tra",
    ranking: "Hồ sơ", quality: "Khám phá", legal: "Khám phá · Pháp luật",
    news: "Khám phá · Tin tức", news_detail: "Khám phá · Tin tức", aitutor: "Khám phá · Hỏi AI",
    admin: "Quản trị"
  };

  if (isAdminRole && activeTab === "admin" && !showAccessDenied) {
    return (
      <Suspense fallback={<RouteFallback />}>
      <AdminCommandShell
        onPreviewLearner={() => { setPreviewAsLearner(true); setAccessDeniedTab(null); setActiveTab("dashboard"); window.history.pushState(null, "", "#/trang-chu"); }}
        currentUser={currentUser}
        topics={mergedTopics}
        progress={progress}
        questions={allQuestions}
        exams={exams}
        users={users}
        units={units}
        onUpdateUserStatus={handleUpdateUserStatus}
        onCreateUser={isLegacyAppsScriptAuthMode() ? undefined : handleCreateUser}
        onResetUserPassword={isLegacyAppsScriptAuthMode() ? undefined : handleResetUserPassword}
        onChangeUserRole={handleChangeUserRole}
        onChangeUserUnit={handleChangeUserUnit}
        onAddTopic={isLegacyAppsScriptAuthMode() ? undefined : handleAddTopic}
        onUpdateTopicAssignment={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateTopicAssignment}
        onAddExam={isLegacyAppsScriptAuthMode() ? undefined : handleAddExam}
        onUpdateExam={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateExam}
        auditLogs={auditLogs}
        quizAttempts={quizAttempts}
        examAttempts={examAttempts}
        onLogout={handleLogout}
      />
      </Suspense>
    );
  }

  return (
    <div className="w-screen min-h-dvh bg-[var(--app-color-bg)] flex items-stretch justify-center p-0 font-sans text-[var(--app-color-text-primary)] overflow-x-hidden" id="app-root-shell">
      <div className="app-shell w-full h-dvh min-h-dvh bg-[var(--app-color-bg)] flex overflow-hidden relative">
        <aside className="app-desktop-sidebar hidden lg:flex" aria-label="Điều hướng chính">
          <div className="app-desktop-brand">
            <div className="app-desktop-brand-mark" aria-hidden="true"><span>★</span></div>
            <div className="min-w-0">
              <p className="app-desktop-brand-title">BAN CHQS XÃ YÊN THẾ</p>
              <p className="app-desktop-brand-subtitle">Trung tâm Giáo dục Chính trị số</p>
            </div>
          </div>
          <nav className="app-desktop-nav">
            {desktopNavItems.map(item => {
              const Icon = item.icon;
              const active = activeTab === item.tab;
              return (
                <button key={item.tab} type="button" onClick={() => handleNavigate(item.tab)} aria-current={active ? "page" : undefined} className={`app-desktop-nav-item ${active ? "is-active" : ""}`}>
                  <Icon size={20} aria-hidden="true" /><span className="font-semibold">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        
        {(dataLoadError||persistenceLoadError)&&<div role="alert" className="flex items-center justify-between gap-3 bg-amber-50 px-4 py-2 text-sm text-amber-900"><span>{dataLoadError||persistenceLoadError}</span><button type="button" className="font-bold underline" onClick={()=>{setDataLoadError("");void loadAllData();if(currentUser)void hydratePersistenceData(currentUser);}}>Thử lại</button></div>}
        {/* 1. TOP APP BAR */}
        <header className={`app-top-bar bg-[var(--app-color-brand-primary)] text-white px-3 py-1.5 lg:px-8 lg:py-3 items-center justify-between shrink-0 z-40 relative ${activeTab === "aitutor" ? "hidden lg:flex" : "flex"}`}>
          <div className="flex items-center gap-2">
            {/* Vietnamese National Star Flag representation */}
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] border border-[#d8b978]/70 bg-[#641418] text-lg font-black text-[#e3c47c] shadow-inner lg:hidden" aria-hidden="true">
              ★
            </div>
            <div className="min-w-0 lg:hidden">
              <AppHeading level="h1" variant="title" color="inverse" truncate className="uppercase tracking-wider leading-none">
                BAN CHQS XÃ YÊN THẾ
              </AppHeading>
              <AppCaption as="p" color="inverse" truncate className="mt-0.5 max-w-[210px] font-bold leading-tight text-[#f3dfae]">
                Trung tâm Giáo dục Chính trị số
              </AppCaption>
            </div>
            <div className="hidden min-w-0 lg:block">
              <nav className="app-breadcrumb" aria-label="Đường dẫn">
                {activeTab === "dashboard" ? <strong>Trang chủ</strong> : <>
                  <button type="button" onClick={() => handleNavigate("dashboard")} className="min-h-11 font-medium hover:text-[var(--app-color-brand-primary)]">Trang chủ</button>
                  <span aria-hidden="true">›</span>
                  <strong>{breadcrumbLabels[activeTab] || "Trang chủ"}</strong>
                </>}
              </nav>
            </div>
          </div>
          
          <div className="flex items-center gap-2.5">
            {/* Admin toggle if instructor */}
            {isAdminRole && !previewAsLearner && (
              <button
                type="button"
                aria-label="Khu vực quản trị"
                onClick={() => handleNavigate("admin")}
                className={`w-11 h-11 rounded-xl transition shrink-0 cursor-pointer flex items-center justify-center ${activeTab === "admin" ? "bg-[var(--app-color-brand-gold)] text-red-950" : "bg-red-950/35 hover:bg-red-950/50 text-yellow-100"}`}
                title="Khu vực chỉ huy"
              >
                <Shield size={14} />
              </button>
            )}

            {/* Notification Bell with indicator */}
            <div className="relative shrink-0">
              <button
                type="button"
                aria-label={notifications.length ? `Thông báo, có ${notifications.length} thông báo` : "Thông báo"}
                title="Thông báo"
                aria-expanded={showNotificationPanel}
                onClick={() => setShowNotificationPanel(!showNotificationPanel)}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-[9px] border border-white/15 bg-white/10 transition hover:bg-white/15"
              >
                <Bell size={20} />
                {notifications.length > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-[#641418] bg-[#e3c47c] px-1 text-[10px] font-extrabold text-[#641418]">
                    {notifications.length}
                  </span>
                )}
              </button>

              {/* Notification Overlay dropdown */}
              {showNotificationPanel && (
                <div className="absolute right-0 mt-2 w-64 app-overlay text-[var(--app-color-text-primary)] p-3 space-y-2.5 z-50">
                  <div className="flex justify-between items-center border-b pb-1">
                    <AppLabel as="span" color="muted" uppercase>Thông báo</AppLabel>
                    <button onClick={() => setShowNotificationPanel(false)} className="text-caption font-bold text-[var(--app-color-brand-primary)]">Đóng</button>
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {notifications.length > 0 ? (
                      notifications.map(notif => (
                        <div key={notif.id} className="p-2 bg-slate-50 rounded-lg border border-[var(--app-color-divider)] relative text-caption leading-relaxed">
                          <p className="font-bold text-[var(--app-color-text-primary)]">{notif.title}</p>
                          <p className="text-[var(--app-color-text-muted)] mt-0.5">{notif.message}</p>
                          <button
                            onClick={() => handleDismissNotification(notif.id)}
                            className="absolute top-1.5 right-1.5 text-[var(--app-color-text-muted)] hover:text-red-500"
                            title="Xóa thông báo"
                          >
                            <X size={10} />
                          </button>
                        </div>
                      ))
                    ) : (
                      <AppCaption align="center" className="text-[var(--app-color-text-muted)] py-2">Không có cảnh báo mới.</AppCaption>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="app-top-user" aria-label="Tài khoản đang đăng nhập">
              <div className="app-top-avatar" aria-hidden="true">{avatarInitial(displayPersonName(currentUser.fullName))}</div>
              <div className="min-w-0 leading-tight">
                <p className="max-w-[190px] truncate text-sm font-bold">{currentUser.fullName}</p>
                <p className="max-w-[190px] truncate text-xs text-[var(--app-color-text-muted)]">{units.find(unit => unit.id === currentUser.unitId)?.name || "Ban CHQS xã Yên Thế"}</p>
              </div>
            </div>
            {/* Logout Trigger */}
            <button
              type="button"
              aria-label="Đăng xuất"
              onClick={() => setShowLogoutConfirm(true)}
              className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[9px] border border-white/15 bg-white/10 px-3 text-[#f3dfae] transition hover:bg-white/15 hover:text-white"
              title="Đăng xuất"
            >
              <LogOut size={18} />
              <span className="hidden text-sm font-bold lg:inline">Đăng xuất</span>
            </button>
          </div>
        </header>
        {previewAsLearner && isAdminRole && activeTab !== "admin" && (
          <div role="status" className="flex shrink-0 flex-wrap items-center justify-center gap-3 bg-amber-50 px-4 py-2 text-center text-sm font-semibold text-amber-950">
            <span>Chế độ xem trước giao diện người học. Quyền quản trị không được áp dụng trong màn hình này.</span>
            <button type="button" onClick={() => { setPreviewAsLearner(false); setAccessDeniedTab(null); setActiveTab("admin"); window.history.pushState(null, "", "#/quan-tri"); }} className="min-h-11 rounded-[9px] border border-amber-700 px-3 font-extrabold">Về khu vực quản trị</button>
          </div>
        )}
        {!isOnline && (
          <div role="status" className="shrink-0 bg-amber-50 px-4 py-2 text-center text-sm font-semibold text-amber-900">
            Mất kết nối mạng. Nội dung đã tải vẫn hiển thị; một số thao tác sẽ đồng bộ khi có mạng trở lại.
          </div>
        )}

        {/* 2. MAIN WORKSPACE VIEWPORT (With smooth fade transition animations) */}
        <div className={`app-main-viewport flex-1 min-h-0 overflow-x-hidden px-2.5 lg:px-8 select-text bg-[var(--app-color-bg)] ${activeTab === "aitutor" ? "overflow-hidden pb-0 pt-0 lg:py-6" : "overflow-y-auto pb-2.5 pt-2.5 lg:py-6"}`} ref={mainViewportRef} id="app-main-viewport">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${navigationSequence}`}
              initial={{ opacity: 0, y: prefersReducedMotion ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: prefersReducedMotion ? 0 : -4 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
              className={activeTab === "aitutor" ? "mx-auto h-full min-h-0 w-full max-w-[1180px]" : "mx-auto w-full max-w-[1220px] pb-2"}
            >
              {showAccessDenied ? (
                <section className="pixel-surface mx-auto mt-8 max-w-xl p-6 text-center" role="alert" aria-labelledby="access-denied-title">
                  <Shield className="mx-auto text-[var(--app-color-brand-primary)]" size={36} aria-hidden="true" />
                  <h2 id="access-denied-title" className="mt-3 text-xl font-extrabold">Đồng chí không có quyền truy cập khu vực này</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--app-color-text-muted)]">Tính năng quản trị chỉ hiển thị và sử dụng với tài khoản giảng viên, chính trị viên, lãnh đạo/chỉ huy hoặc quản trị viên theo thẩm quyền. Tài khoản người học sử dụng nhiệm vụ, học tập, chất lượng cá nhân, luyện tập, kiểm tra, tra cứu, tin tức và Hỏi AI.</p>
                  <button type="button" onClick={() => handleNavigate("dashboard")} className="mt-5 min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-5 font-extrabold text-white">Về trang chủ người học</button>
                </section>
              ) : null}
              {!showAccessDenied && <Suspense fallback={<RouteFallback />}>{(() => {
                // Filter topics assigned to current user if member
                const assignedTopics = mergedTopics.filter(t => {
                  if (!previewAsLearner && permissionService.isManagement(currentUser)) return true;
                  if (!isLearnerVisibleTopic(t)) return false;
                  const hasUnitAssign = t.assignedUnitIds && t.assignedUnitIds.length > 0;
                  const hasUserAssign = t.assignedUserIds && t.assignedUserIds.length > 0;
                  if (!hasUnitAssign && !hasUserAssign) return true;
                  const matchesUnit = hasUnitAssign && t.assignedUnitIds!.includes(currentUser.unitId);
                  const matchesUser = hasUserAssign && t.assignedUserIds!.includes(currentUser.id);
                  return matchesUnit || matchesUser;
                });

                if (activeTab === "dashboard") {
                  return (
                    <Dashboard
                      user={learnerUser}
                      topics={assignedTopics}
                      progress={progress}
                      exams={exams}
                      examAttempts={examAttempts}
                      news={news}
                      newsLoading={newsLoading}
                      newsLoadError={newsLoadError}
                      onNavigate={handleNavigate}
                      averageScore={averageScore}
                      previewAsLearner={previewAsLearner}
                    />
                  );
                }

                if (activeTab === "learning") {
                  return (
                    <><LearningCenter
                      user={learnerUser}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      onUpdateProgress={handleUpdateTopicProgress}
                      onSaveQuizAttempt={handleSaveQuizAttempt}
                      onSaveReview={handleSaveReview}
                      bookmarkedIds={bookmarkedTopicIds}
                      onToggleBookmark={handleToggleBookmark}
                      onNavigate={handleNavigate}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                      previewAsLearner={previewAsLearner}
                      persistenceLoadError={persistenceLoadError}
                    /><CdsV2Center currentUser={learnerUser} users={users} questions={allQuestions} topics={assignedTopics} area="learner-learning" previewAsLearner={previewAsLearner} /></>
                  );
                }

                if (activeTab === "legal") {
                  return (
                    <LegalCenter
                      user={learnerUser}
                      topics={assignedTopics}
                      onNavigate={handleNavigate}
                    />
                  );
                }

                if (activeTab === "quiz") {
                  return (
                    <PracticeQuiz
                      user={learnerUser}
                      topics={assignedTopics}
                      allQuestions={allQuestions}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                      onSaveQuizAttempt={handleSaveQuizAttempt}
                      onSaveReview={handleSaveReview}
                      onNavigate={handleNavigate}
                    />
                  );
                }

                if (activeTab === "exams") {
                  return (
                    <OfficialExam
                      user={learnerUser}
                      userUnitName={units.find(unit => unit.id === currentUser.unitId)?.name}
                      exams={exams}
                      allQuestions={allQuestions}
                      attempts={examAttempts}
                      onSaveExamAttempt={handleSaveExamAttempt}
                      onSaveReview={handleSaveReview}
                      activeExamArg={navArg}
                      onClearExamArg={clearNavArg}
                      onNavigate={handleNavigate}
                    />
                  );
                }

                if (activeTab === "aitutor") {
                  return (
                    <AITutor
                      user={learnerUser}
                      topics={assignedTopics}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                      onAnalyticsEvent={logAnalyticsEvent}
                    />
                  );
                }

                if (activeTab === "quality") {
                  return (
                    <><CdsV2Center currentUser={learnerUser} users={users} questions={allQuestions} topics={assignedTopics} area="learner-explore" previewAsLearner={previewAsLearner} /><PoliticalEducationQualityCenter
                      user={learnerUser}
                      users={previewAsLearner ? [] : users}
                      previewAsLearner={previewAsLearner}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                      onNavigate={handleNavigate}
                    /></>
                  );
                }

                if (activeTab === "ranking") {
                  return (
                    <ResultsAndRanking
                      user={learnerUser}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                      onNavigate={handleNavigate}
                      activeReviewArg={navArg}
                      units={units}
                      rankingEntries={rankings}
                    />
                  );
                }

                if (activeTab === "admin" && isAdminRole) {
                  return (
                    <AdminPanel
                      currentUser={currentUser}
                      topics={mergedTopics}
                      progress={progress}
                      questions={allQuestions}
                      exams={exams}
                      users={users}
                      units={units}
                      onUpdateUserStatus={handleUpdateUserStatus}
                      onCreateUser={isLegacyAppsScriptAuthMode() ? undefined : handleCreateUser}
                      onResetUserPassword={isLegacyAppsScriptAuthMode() ? undefined : handleResetUserPassword}
                      onChangeUserRole={handleChangeUserRole}
                      onChangeUserUnit={handleChangeUserUnit}
                      onAddTopic={isLegacyAppsScriptAuthMode() ? undefined : handleAddTopic}
                      onUpdateTopicAssignment={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateTopicAssignment}
                      onAddExam={isLegacyAppsScriptAuthMode() ? undefined : handleAddExam}
                      onUpdateExam={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateExam}
                      auditLogs={auditLogs}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                    />
                  );
                }

                return null;
              })()}</Suspense>}

              {!showAccessDenied && activeTab === "news" && (
                <Suspense fallback={<RouteFallback />}><NewsCenter
                  news={news}
                  activeNewsArg={navArg}
                  onClearNewsArg={clearNavArg}
                  onNavigate={handleNavigate}
                /></Suspense>
              )}

              {!showAccessDenied && activeTab === "news_detail" && (
                <Suspense fallback={<RouteFallback />}><NewsCenter
                  news={news}
                  activeNewsArg={navArg}
                  onClearNewsArg={clearNavArg}
                  onNavigate={handleNavigate}
                /></Suspense>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {showLogoutConfirm && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-labelledby="logout-confirm-title">
            <div className="app-overlay w-full max-w-sm space-y-4 p-5 text-center">
              <LogOut className="mx-auto text-[var(--app-color-brand-primary)]" size={30} aria-hidden="true" />
              <div>
                <h2 id="logout-confirm-title" className="text-base font-extrabold text-[var(--app-color-text-primary)]">Đăng xuất khỏi hệ thống?</h2>
                <p className="mt-1 text-xs leading-relaxed text-[var(--app-color-text-muted)]">Đồng chí cần đăng nhập lại để tiếp tục nhiệm vụ học tập.</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setShowLogoutConfirm(false)} className="min-h-11 rounded-[10px] border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-secondary)]">Ở lại</button>
                <button type="button" onClick={() => void handleLogout()} className="min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-3 text-xs font-extrabold text-white">Đăng xuất</button>
              </div>
            </div>
          </div>
        )}

        {/* 3. Điều hướng chính trên điện thoại: 6 mục, Chất lượng luôn hiển thị. */}
        <nav className="app-bottom-nav lg:hidden sticky bottom-0 bg-[var(--app-color-surface)] border-t border-[var(--app-color-divider)] shrink-0 z-30 pb-[env(safe-area-inset-bottom)]" id="bottom-navigation-dock" aria-label="Điều hướng chính">
          <div className="grid min-h-[58px] grid-cols-6 items-stretch px-0.5 py-0.5 text-center">
            {mobileNavItems.map(item => {
              const Icon = item.icon;
              const active = activeTab === item.tab;
              return (
                <button
                  key={item.tab}
                  type="button"
                  aria-label={item.label}
                  onClick={() => handleNavigate(item.tab)}
                  aria-current={active ? "page" : undefined}
                  className={`motion-nav-item flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 cursor-pointer ${active ? "text-[var(--app-color-brand-primary)] font-extrabold" : "text-[var(--app-color-text-muted)] hover:text-[var(--app-color-text-secondary)]"}`}
                >
                  <Icon size={18} className={active ? "text-[var(--app-color-brand-primary)]" : "text-[var(--app-color-text-muted)]"} aria-hidden="true" />
                  <AppCaption as="span" className="app-bottom-nav-label whitespace-nowrap font-bold tracking-tight">{item.label}</AppCaption>
                </button>
              );
            })}
          </div>
        </nav>
        </div>
      </div>
    </div>
  );
}
