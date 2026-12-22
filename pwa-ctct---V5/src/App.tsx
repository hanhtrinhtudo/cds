import React, { useState, useEffect } from "react";
import { User, UserRole, LearningTopic, LearningProgress, QuizAttempt, ExamAttempt, AccountStatus, LearningStatus, Exam, Unit, Question, News } from "./types";
import Auth from "./components/Auth";
import Dashboard from "./components/Dashboard";
import LearningCenter from "./components/LearningCenter";
import LegalCenter from "./components/LegalCenter";
import PracticeQuiz from "./components/PracticeQuiz";
import OfficialExam from "./components/OfficialExam";
import AITutor from "./components/AITutor";
import ResultsAndRanking from "./components/ResultsAndRanking";
import PoliticalEducationQualityCenter from "./components/PoliticalEducationQualityCenter";
import AdminPanel from "./components/AdminPanel";
import AdminCommandShell from "./components/admin/AdminCommandShell";
import NewsCenter from "./components/NewsCenter";
import { AppCaption, AppHeading, AppLabel } from "./components/ui";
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
import {
  clearDemoSession,
  createDemoDataset,
  DemoAccountRole,
  getDemoAccountUser,
  getDemoSessionRole,
  setDemoSessionRole
} from "./services/demoAccountService";
import { educationQualityService } from "./services/educationQualityService";
import { avatarInitial, displayPersonName } from "./utils/display";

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

const LEGACY_AUTH_UNITS: Unit[] = [
  {
    id: "legacy_unit",
    name: "Đơn vị chưa cập nhật",
    type: "legacy",
    description: "Thông tin đơn vị sẽ được cập nhật sau khi đăng nhập"
  }
];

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

  // Streak & Performance variables (derived / persistent)
  const [userStreak] = useState(0);
  const [averageScore, setAverageScore] = useState(0);
  const [bookmarkedTopicIds, setBookmarkedTopicIds] = useState<string[]>([]);
  const [persistenceAvailable, setPersistenceAvailable] = useState(false);
  const [analyticsAvailable, setAnalyticsAvailable] = useState(false);
  const [analyticsSessionId] = useState(() => `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  // Initialize and check current user session
  useEffect(() => {
    const initApp = async () => {
      try {
        const demoRole = getDemoSessionRole();
        if (demoRole) {
          applyDemoDataset(demoRole);
          return;
        }
        clearDemoSession();
        if (isLegacyAppsScriptAuthMode()) {
          setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
          const user = await settleBootstrap(authService.me(), null);
          if (user) {
            setCurrentUser(user);
            if (!user.mustChangePassword) await loadAllData();
          }
          return;
        }
        const availableUnits = await userService.getUnits();
        setUnits(availableUnits);
        const user = await settleBootstrap(authService.me(), null);
        if (user) {
          setCurrentUser(user);
          if (!user.mustChangePassword) await loadAllData();
        }
      } catch (err) {
        console.error("Lỗi khởi tạo phiên đăng nhập:", err);
      } finally {
        setIsLoading(false);
      }
    };
    initApp();
  }, []);

  const applyDemoDataset = (role: DemoAccountRole) => {
    const dataset = createDemoDataset();
    const user = getDemoAccountUser(role);
    const existingQuality = educationQualityService.load("demo");
    if (!existingQuality.reflections.length && !existingQuality.remediationPlans.length && !existingQuality.assessments.length && !existingQuality.effectiveness.length && !existingQuality.recognitions.length) {
      educationQualityService.save(dataset.qualityRecords, "demo");
    }
    setUsers(dataset.users);
    setUnits(dataset.units);
    setTopics(dataset.topics);
    setAllQuestions(dataset.questions);
    setProgress(dataset.progress);
    setExams(dataset.exams);
    setQuizAttempts(dataset.quizAttempts);
    setExamAttempts(dataset.examAttempts);
    setNews(dataset.news);
    setNotifications(dataset.notifications);
    setAuditLogs(dataset.auditLogs);
    setRankings(dataset.rankings);
    setBookmarkedTopicIds([]);
    setPersistenceAvailable(false);
    setAnalyticsAvailable(false);
    setAverageScore(role === "learner" ? 7.5 : 0);
    setPreviewAsLearner(false);
    setAccessDeniedTab(null);
    setNavArg(null);
    setActiveTab(role === "learner" ? "dashboard" : "admin");
    setCurrentUser(user);
    reviewService.setCurrentUser(user.id);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/${role === "learner" ? "trang-chu" : "quan-tri"}`);
  };

  const clearRealAuthStorage = () => {
    apiClient.clearAuthToken();
    localStorage.removeItem("current_user");
    localStorage.removeItem("ctct_token");
    localStorage.removeItem("ctct_user");
    localStorage.removeItem("ptkv3_token");
    localStorage.removeItem("ptkv3_user");
    sessionStorage.removeItem("ptkv3:auth");
  };

  const handleDemoLogin = (role: DemoAccountRole) => {
    clearRealAuthStorage();
    setDemoSessionRole(role);
    applyDemoDataset(role);
    setIsLoading(false);
  };

  const handleSwitchDemoAccount = () => {
    if (!currentUser?.isDemoAccount) return;
    const nextRole: DemoAccountRole = currentUser.role === UserRole.MEMBER ? "political_officer" : "learner";
    setDemoSessionRole(nextRole);
    const nextUser = getDemoAccountUser(nextRole);
    setCurrentUser(nextUser);
    setPreviewAsLearner(false);
    setAccessDeniedTab(null);
    setNavArg(null);
    setActiveTab(nextRole === "learner" ? "dashboard" : "admin");
    setAverageScore(nextRole === "learner" ? 7.5 : 0);
    reviewService.setCurrentUser(nextUser.id);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/${nextRole === "learner" ? "trang-chu" : "quan-tri"}`);
    scrollAppToTop();
  };

  const loadAllData = async () => {
  if (getDemoSessionRole()) return;
  if (isLegacyAppsScriptAuthMode()) {
    const sessionUser = authService.getCurrentUser();
    const [fetchedTopics, fetchedExams] = await Promise.all([
      settleBootstrap(learningService.getTopics().catch(() => []), [] as LearningTopic[]),
      settleBootstrap(examService.getExams().catch(() => []), [] as Exam[])
    ]);

    setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
    setTopics(fetchedTopics);
    setExams(fetchedExams);
    setNotifications([]);
    setProgress(
      sessionUser
        ? cdsLegacyService
            .getProgress()
            .map(item => ({ ...item, userId: sessionUser.id }))
        : []
    );

    void loadOptionalLegacyData(sessionUser);
    if (sessionUser) void hydratePersistenceData(sessionUser);
    void loadNewsInBackground();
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
      ] = await Promise.all([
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
      ]);

      setUsers(fetchedUsers);
      setUnits(fetchedUnits);
      setTopics(fetchedTopics);
      setExams(fetchedExams);
      setAllQuestions(fetchedQuestions);
      setQuizAttempts(fetchedQuizHistory);
      setExamAttempts(fetchedExamHistory);
      setNews(dedupeNews(fetchedNews));
      setNotifications(fetchedNotifications);
      setAuditLogs(fetchedAuditLogs);
      setRankings(fetchedRankings);

      const meUser = authService.getCurrentUser();
      if (meUser) {
        const progresses = fetchedTopics.map((t: any) => t.progress).filter(Boolean) as LearningProgress[];
        setProgress(progresses);

        setAverageScore(calculateLatestResultScore(meUser.id, fetchedQuizHistory, fetchedExamHistory));
      }
    } catch (err) {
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
    setProgress(ownedProgress);
    setQuizAttempts(ownedAttempts);
    reviewService.hydrateRemoteReviews(sessionUser.id, remoteReviews);
    setBookmarkedTopicIds(remoteBookmarks.filter(item => item.active).map(item => item.resourceId));
    setAverageScore(calculateLatestResultScore(sessionUser.id, ownedAttempts, examAttempts));
    await hydrateAnalyticsCapability(sessionUser, "APP_OPEN");
    return true;
  } catch (error) {
    setPersistenceAvailable(false);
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
  void analyticsService.logEvent(token, {
    eventType,
    sessionId: analyticsSessionId,
    ...event
  }).catch(() => undefined);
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
  if (questionsResult.status === "fulfilled") setAllQuestions(questionsResult.value);
  if (quizHistoryResult.status === "fulfilled") setQuizAttempts(quizHistoryResult.value);
  if (examHistoryResult.status === "fulfilled") setExamAttempts(examHistoryResult.value);
  if (sessionUser) {
    const realQuizAttempts = quizHistoryResult.status === "fulfilled"
      ? quizHistoryResult.value.filter(item => item.userId === sessionUser.id && item.status === "submitted")
      : [];
    const realExamAttempts = examHistoryResult.status === "fulfilled"
      ? examHistoryResult.value.filter(item => item.userId === sessionUser.id && item.status !== "in_progress")
      : [];
    setAverageScore(calculateLatestResultScore(sessionUser.id, realQuizAttempts, realExamAttempts));
  }
  if (rankingsResult.status === "fulfilled") setRankings(rankingsResult.value);
  if (usersResult.status === "fulfilled") setUsers(usersResult.value);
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
  return valid.length ? Number(valid[0].score.toFixed(1)) : 0;
};

const calculateLatestResultScore = (userId: string, quizzes: QuizAttempt[], exams: ExamAttempt[]) => {
  const submittedExams = exams
    .filter(item => item.userId === userId && item.status !== "in_progress" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt || item.startedAt }));
  const officialReviews = reviewService.getReviewHistory()
    .filter(item => item.sourceType === "official" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  const latestOfficial = latestScore([...submittedExams, ...officialReviews]);
  if (latestOfficial > 0) return latestOfficial;

  const mockReviews = reviewService.getReviewHistory()
    .filter(item => item.sourceType === "mock" && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  const latestMock = latestScore(mockReviews);
  if (latestMock > 0) return latestMock;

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
    if (currentUser?.isDemoAccount) {
      clearDemoSession();
      clearRealAuthStorage();
      setCurrentUser(null);
      setUsers([]);
      setTopics([]);
      setAllQuestions([]);
      setProgress([]);
      setExams([]);
      setQuizAttempts([]);
      setExamAttempts([]);
      setNews([]);
      setNotifications([]);
      setAuditLogs([]);
      setRankings([]);
      setNavArg(null);
      setActiveTab("dashboard");
      setMobileMenuOpen(false);
      setShowLogoutConfirm(false);
      setPreviewAsLearner(false);
      setPersistenceAvailable(false);
      setAnalyticsAvailable(false);
      setBookmarkedTopicIds([]);
      reviewService.clearCurrentUser();
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/trang-chu`);
      return;
    }
    logAnalyticsEvent("LOGOUT", { resourceType: "auth" });
    await authService.logout();
    setCurrentUser(null);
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
    if (currentUser?.isDemoAccount) {
      setUsers(previous => previous.map(user => user.id === userId ? { ...user, accountStatus: status, updatedAt: new Date().toISOString() } : user));
      return;
    }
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
    if (currentUser?.isDemoAccount) {
      const now = new Date().toISOString();
      setUsers(previous => [...previous, {
        id: `demo-user-${Date.now()}`,
        fullName: data.fullName,
        email: "",
        phone: "",
        avatar: "",
        unitId: data.unitId,
        role: data.role,
        accountStatus: AccountStatus.ACTIVE,
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now
      }]);
      return;
    }
    await userService.createUser(data);
    await loadAllData();
  };

  const handleResetUserPassword = async (userId: string, temporaryPassword: string) => {
    if (currentUser?.isDemoAccount) return;
    await userService.resetPassword(userId, temporaryPassword);
    await loadAllData();
  };

  const handleChangeUserRole = async (userId: string, role: UserRole) => {
    if (currentUser?.isDemoAccount) {
      setUsers(previous => previous.map(user => user.id === userId ? { ...user, role, updatedAt: new Date().toISOString() } : user));
      return;
    }
    await userService.changeRole(userId, role);
    await loadAllData();
  };

  const handleAddTopic = async (newTopic: LearningTopic) => {
    if (currentUser?.isDemoAccount) {
      setTopics(previous => [newTopic, ...previous]);
      return;
    }
    try {
      await learningService.createTopic(newTopic);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateTopicAssignment = async (topicId: string, updatedFields: Partial<LearningTopic>) => {
    if (currentUser?.isDemoAccount) {
      setTopics(previous => previous.map(topic => topic.id === topicId ? { ...topic, ...updatedFields, updatedAt: new Date().toISOString() } : topic));
      return;
    }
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
    if (currentUser?.isDemoAccount) {
      setProgress(previous => {
        const existing = previous.find(item => item.topicId === topicId && item.userId === currentUser.id);
        const updated: LearningProgress = {
          id: existing?.id || `demo-progress-${topicId}-${currentUser.id}`,
          userId: currentUser.id,
          topicId,
          status,
          progressPercent: percent,
          startedAt: existing?.startedAt || new Date().toISOString(),
          completedAt: status === LearningStatus.COMPLETED ? new Date().toISOString() : existing?.completedAt,
          lastAccessedAt: new Date().toISOString(),
          needReview: status === LearningStatus.NEED_REVIEW
        };
        return existing ? previous.map(item => item.id === existing.id ? updated : item) : [...previous, updated];
      });
      return;
    }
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
        if (persistenceAvailable && token) {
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
          } catch (error) {
            if (!(error instanceof PersistenceError) || error.retryable) {
              offlineSyncQueue.enqueue(user.id, "progress.upsert", payload, topicId);
            }
          }
        }
        logAnalyticsEvent(status === LearningStatus.COMPLETED ? "MARK_COMPLETE" : "READ_PROGRESS", {
          resourceType: "learning_topic",
          resourceId: topicId,
          progressPercent: percent,
          status: String(status)
        });
        return;
      }
      await learningService.updateProgress(topicId, percent, status);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveQuizAttempt = async (attempt: QuizAttempt) => {
    if (currentUser?.isDemoAccount) {
      setQuizAttempts(previous => [attempt, ...previous.filter(item => item.id !== attempt.id)]);
      setAverageScore(attempt.score);
      return;
    }
    try {
      if (isLegacyAppsScriptAuthMode()) {
        setQuizAttempts(prev => {
          const next = [attempt, ...prev.filter(item => item.id !== attempt.id)];
          setAverageScore(calculateLatestResultScore(attempt.userId, next, examAttempts));
          return next;
        });
        const token = apiClient.getAuthToken();
        if (persistenceAvailable && token) {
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
            device: "web"
          };
          try {
            const result = await persistenceService.saveQuizAttempt(token, payload);
            const confirmed = { ...mapRemoteQuizAttempt(result.item), userId: attempt.userId };
            setQuizAttempts(previous => mergeAttemptsById(previous, [confirmed]));
          } catch (error) {
            if (!(error instanceof PersistenceError) || error.retryable) {
              offlineSyncQueue.enqueue(attempt.userId, "quizAttempt.save", payload as unknown as Record<string, unknown>, attempt.id);
            }
          }
        }
        logAnalyticsEvent("QUIZ_SUBMIT", {
          resourceType: attempt.topicId ? "learning_topic" : "practice_quiz",
          resourceId: attempt.topicId || attempt.id,
          score: attempt.score,
          status: attempt.status,
          metadata: { correct: attempt.correctCount, wrong: attempt.wrongCount, total: attempt.totalQuestions }
        });
        return;
      }
      await apiClient.post("/api/quiz/save-attempt", attempt);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveReview = async (review: ReviewWritePayload) => {
    if (currentUser?.isDemoAccount) return;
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
    if (currentUser?.isDemoAccount) {
      setBookmarkedTopicIds(previous => active ? Array.from(new Set([...previous, topicId])) : previous.filter(id => id !== topicId));
      return;
    }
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
    if (currentUser?.isDemoAccount) {
      setExamAttempts(previous => [attempt, ...previous.filter(item => item.id !== attempt.id)]);
      setAverageScore(attempt.score);
      return;
    }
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
    if (currentUser?.isDemoAccount) {
      setExams(previous => [newExam, ...previous]);
      return;
    }
    try {
      await examService.createExam(newExam);
      await loadAllData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateExam = async (examId: string, updatedFields: Partial<Exam>) => {
    if (currentUser?.isDemoAccount) {
      setExams(previous => previous.map(exam => exam.id === examId ? { ...exam, ...updatedFields } : exam));
      return;
    }
    try {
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
      setActiveTab(tab);
      setNavArg(null);
      setMobileMenuOpen(false);
      setNavigationSequence(previous => previous + 1);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [currentUser]);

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
    if (currentUser?.isDemoAccount) {
      setNotifications(previous => previous.filter(item => item.id !== id));
      return;
    }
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
      <div className="min-h-screen bg-[var(--app-color-brand-primary-dark)] flex flex-col items-center justify-center text-white" id="app-loading-screen">
        <div className="w-12 h-12 border-4 border-[var(--app-color-brand-gold)] border-t-transparent rounded-full motion-spinner mb-4"></div>
        <p className="text-sm font-bold font-sans tracking-wide">ĐANG ĐỒNG BỘ DỮ LIỆU BAN CHQS XÃ YÊN THẾ...</p>
      </div>
    );
  }

  // Conditionally render Authentication screen if not authenticated
  if (!currentUser || currentUser.mustChangePassword) {
    return <Auth currentUser={currentUser} onLogin={handleLogin} onRegister={handleRegister} onDemoLogin={handleDemoLogin} units={units} />;
  }

  const isAdminRole = permissionService.isManagement(currentUser);
  const showAccessDenied = Boolean(accessDeniedTab || !permissionService.canAccessRoute(currentUser, activeTab));
  const desktopNavItems = [
    { tab: "dashboard", label: "Trang chủ", icon: Home },
    { tab: "learning", label: "Học tập", icon: GraduationCap },
    { tab: "quality", label: "Chất lượng", icon: Target },
    { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck },
    { tab: "aitutor", label: "Hỏi AI", icon: MessageCircleCode },
    { tab: "ranking", label: "Cá nhân", icon: Trophy }
  ];
  const mobileNavItems = [
    { tab: "dashboard", label: "Trang chủ", icon: Home },
    { tab: "learning", label: "Học tập", icon: GraduationCap },
    { tab: "quality", label: "Chất lượng", icon: Target },
    { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck },
    { tab: "aitutor", label: "Hỏi AI", icon: MessageCircleCode },
    { tab: "ranking", label: "Cá nhân", icon: UserSquare2 }
  ];
  const desktopMoreItems = [
    { tab: "quiz", label: "Luyện tập", icon: FileQuestion },
    { tab: "legal", label: "Pháp luật", icon: Scale },
    { tab: "news", label: "Tin tức", icon: Newspaper },
    ...(isAdminRole && !previewAsLearner ? [{ tab: "admin", label: "Quản trị", icon: Shield }] : [])
  ];
  const allDesktopNavItems = [...desktopNavItems, ...desktopMoreItems];

  if (isAdminRole && !previewAsLearner) {
    return (
      <AdminCommandShell
        onSwitchDemoAccount={currentUser.isDemoAccount ? handleSwitchDemoAccount : undefined}
        onPreviewLearner={() => { setPreviewAsLearner(true); setAccessDeniedTab(null); setActiveTab("dashboard"); window.history.pushState(null, "", "#/trang-chu"); }}
        currentUser={currentUser}
        topics={topics}
        progress={progress}
        questions={allQuestions}
        exams={exams}
        users={users}
        units={units}
        onUpdateUserStatus={handleUpdateUserStatus}
        onCreateUser={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleCreateUser : undefined}
        onResetUserPassword={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleResetUserPassword : undefined}
        onChangeUserRole={handleChangeUserRole}
        onAddTopic={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleAddTopic : undefined}
        onUpdateTopicAssignment={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleUpdateTopicAssignment : undefined}
        onAddExam={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleAddExam : undefined}
        onUpdateExam={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleUpdateExam : undefined}
        auditLogs={auditLogs}
        quizAttempts={quizAttempts}
        examAttempts={examAttempts}
        onLogout={handleLogout}
      />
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
            <details className="app-desktop-more" open={desktopMoreItems.some(item => item.tab === activeTab || (item.tab === "news" && activeTab === "news_detail")) || undefined}>
              <summary>Khám phá</summary>
              {desktopMoreItems.map(item => {
                const Icon = item.icon;
                const active = activeTab === item.tab || (item.tab === "news" && activeTab === "news_detail");
                return (
                  <button key={item.tab} type="button" onClick={() => handleNavigate(item.tab)} aria-current={active ? "page" : undefined} className={`app-desktop-nav-item app-desktop-nav-item-secondary ${active ? "is-active" : ""}`}>
                    <Icon size={18} aria-hidden="true" /><span>{item.label}</span>
                  </button>
                );
              })}
            </details>
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        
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
                  <strong>{allDesktopNavItems.find(item => item.tab === activeTab || (item.tab === "news" && activeTab === "news_detail"))?.label || "Trang chủ"}</strong>
                </>}
              </nav>
            </div>
          </div>
          
          <div className="flex items-center gap-2.5">
            {/* Admin toggle if instructor */}
            {isAdminRole && !previewAsLearner && (
              <button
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
        {currentUser.isDemoAccount && (
          <div role="status" className="flex shrink-0 flex-wrap items-center justify-center gap-3 bg-amber-50 px-4 py-2 text-center text-sm font-bold text-amber-950">
            <span>Tài khoản trình diễn — dữ liệu minh họa tách riêng, không đồng bộ hồ sơ chính thức.</span>
            <button type="button" onClick={handleSwitchDemoAccount} className="min-h-11 rounded-[9px] border border-amber-700 px-3 font-extrabold">{currentUser.role === UserRole.MEMBER ? "Chuyển sang chính trị viên trình diễn" : "Chuyển sang người học trình diễn"}</button>
          </div>
        )}
        {previewAsLearner && isAdminRole && (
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
                  <p className="mt-2 text-sm leading-relaxed text-[var(--app-color-text-muted)]">Tính năng quản trị chỉ hiển thị và sử dụng với tài khoản chính trị viên, lãnh đạo hoặc quản trị viên. Tài khoản người học sử dụng nhiệm vụ, học tập, chất lượng cá nhân, luyện tập, kiểm tra, tra cứu, tin tức và Hỏi AI.</p>
                  <button type="button" onClick={() => handleNavigate("dashboard")} className="mt-5 min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-5 font-extrabold text-white">Về trang chủ người học</button>
                </section>
              ) : null}
              {!showAccessDenied && (() => {
                // Filter topics assigned to current user if member
                const assignedTopics = topics.filter(t => {
                  if (!previewAsLearner && currentUser.role !== "member") return true;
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
                      user={currentUser}
                      topics={assignedTopics}
                      progress={progress}
                      exams={exams}
                      examAttempts={examAttempts}
                      news={news}
                      newsLoading={newsLoading}
                      newsLoadError={newsLoadError}
                      onNavigate={handleNavigate}
                      streak={userStreak}
                      averageScore={averageScore}
                    />
                  );
                }

                if (activeTab === "learning") {
                  return (
                    <LearningCenter
                      user={currentUser}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      demoQuestions={currentUser.isDemoAccount ? allQuestions : []}
                      onUpdateProgress={handleUpdateTopicProgress}
                      onSaveQuizAttempt={handleSaveQuizAttempt}
                      onSaveReview={handleSaveReview}
                      bookmarkedIds={bookmarkedTopicIds}
                      onToggleBookmark={handleToggleBookmark}
                      onNavigate={handleNavigate}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                    />
                  );
                }

                if (activeTab === "legal") {
                  return (
                    <LegalCenter
                      user={currentUser}
                      topics={assignedTopics}
                      onNavigate={handleNavigate}
                    />
                  );
                }

                if (activeTab === "quiz") {
                  return (
                    <PracticeQuiz
                      user={currentUser}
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
                      user={currentUser}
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
                      user={currentUser}
                      topics={assignedTopics}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                      onAnalyticsEvent={logAnalyticsEvent}
                    />
                  );
                }

                if (activeTab === "quality") {
                  return (
                    <PoliticalEducationQualityCenter
                      user={currentUser}
                      users={previewAsLearner ? [] : users}
                      previewAsLearner={previewAsLearner}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                      onNavigate={handleNavigate}
                    />
                  );
                }

                if (activeTab === "ranking") {
                  return (
                    <ResultsAndRanking
                      user={currentUser}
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
                      topics={topics}
                      progress={progress}
                      questions={allQuestions}
                      exams={exams}
                      users={users}
                      units={units}
                      onUpdateUserStatus={handleUpdateUserStatus}
                      onCreateUser={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleCreateUser : undefined}
                      onResetUserPassword={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleResetUserPassword : undefined}
                      onChangeUserRole={handleChangeUserRole}
                      onAddTopic={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleAddTopic : undefined}
                      onUpdateTopicAssignment={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleUpdateTopicAssignment : undefined}
                      onAddExam={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleAddExam : undefined}
                      onUpdateExam={currentUser.isDemoAccount || !isLegacyAppsScriptAuthMode() ? handleUpdateExam : undefined}
                      auditLogs={auditLogs}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                    />
                  );
                }

                return null;
              })()}

              {!showAccessDenied && activeTab === "news" && (
                <NewsCenter
                  demoMode={Boolean(currentUser.isDemoAccount)}
                  news={news}
                  activeNewsArg={navArg}
                  onClearNewsArg={clearNavArg}
                  onNavigate={handleNavigate}
                />
              )}

              {!showAccessDenied && activeTab === "news_detail" && (
                <NewsCenter
                  demoMode={Boolean(currentUser.isDemoAccount)}
                  news={news}
                  activeNewsArg={navArg}
                  onClearNewsArg={clearNavArg}
                  onNavigate={handleNavigate}
                />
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
