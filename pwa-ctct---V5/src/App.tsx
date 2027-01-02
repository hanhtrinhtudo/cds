import React, { useState, useEffect, Suspense } from "react";
import { lazyRoute as lazy } from "./utils/lazyRoute";
import { User, UserRole, LearningTopic, LearningProgress, QuizAttempt, ExamAttempt, AccountStatus, LearningStatus, Exam, Unit, Question, News, TopicCategory } from "./types";
import Auth from "./components/Auth";
const Dashboard = lazy(() => import("./components/Dashboard"));
import { AppCaption, AppHeading, AppLabel, ConfirmDialog } from "./components/ui";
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
const Wp03BrowserVerifier = lazy(() => import("./components/Wp03BrowserVerifier"));
const Wp04BrowserVerifier = lazy(() => import("./components/Wp04BrowserVerifier"));
const Wp04AiGoldenVerifier = lazy(() => import("./components/Wp04AiGoldenVerifier"));
const Wp05BrowserVerifier = lazy(() => import("./components/Wp05BrowserVerifier"));
const Wp06BrowserVerifier = lazy(() => import("./components/Wp06BrowserVerifier"));
const Wp05CaptureStrip = lazy(() => import("./components/Wp05CaptureStrip"));
const AdminCommandShell = lazy(() => import("./components/admin/AdminCommandShell"));
const NewsCenter = lazy(() => import("./components/NewsCenter"));
const RouteFallback = () => <div className="p-6 text-sm font-semibold text-[var(--app-color-text-muted)]" role="status" aria-live="polite" aria-busy="true">Đang tải…</div>;
const CdsLogoMark = ({ className = "" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <path d="M24 4 39 9v13c0 10.5-6.4 17.8-15 22C15.4 39.8 9 32.5 9 22V9L24 4Z" fill="currentColor" opacity=".16"/>
    <path d="M24 4 39 9v13c0 10.5-6.4 17.8-15 22C15.4 39.8 9 32.5 9 22V9L24 4Z" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"/>
    <path d="M15 17.5c3-1.3 6-1.2 9 .8 3-2 6-2.1 9-.8v15c-3-1.3-6-1.2-9 .8-3-2-6-2.1-9-.8v-15Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"/>
    <path d="M24 18.3v15" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/>
    <path d="m24 9.2 1.25 2.55 2.8.4-2.03 1.98.48 2.8-2.5-1.32-2.5 1.32.48-2.8-2.03-1.98 2.8-.4L24 9.2Z" fill="currentColor"/>
  </svg>
);
import { BookOpen, HelpCircle, MessageSquare, Award, Shield, User as UserIcon, LogOut, Bell, Menu, X, Landmark, Compass, Flame, Home, GraduationCap, ClipboardCheck, MessageCircleCode, UserSquare2, Newspaper, Scale, Trophy, FileQuestion, Target, LayoutGrid, RefreshCw, AlertTriangle } from "lucide-react";

import { apiClient, bindSession, isSessionCurrent, runIfSessionCurrent, type SessionBinding } from "./services/apiClient";
import { authService, isLegacyAppsScriptAuthMode } from "./services/authService";
import { isVerifiedTestPreview } from "./config/previewBackend";
import { userService } from "./services/userService";
import { learningService } from "./services/learningService";
import { quizService } from "./services/quizService";
import { clearExamBankListCache, examService } from "./services/examService";
import { dedupeExamsByBusinessKey, EXAM_SOURCE_TIMEOUT_MS, mergeExamLists } from "./utils/examBankLoad";
import { dedupeTopics as dedupeTopicsShared } from "./utils/learnerHome";
import { dedupeNews, NEWS_UNAVAILABLE_MESSAGE, newsService } from "./services/newsService";
import { notificationService } from "./services/notificationService";
import { auditService } from "./services/auditService";
import { permissionService } from "./services/permissionService";
import type { RankingEntry } from "./services/reportService";
import { legacyUnits } from "./data/cdsLegacyData";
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
import { offlineSyncQueue, OfflineSyncItem } from "./services/offlineSyncQueue";
import { submitPendingFirst, analyticsEventForConfirmedItem } from "./services/pendingSync";
import {
  SourceLoadStates, beginSources, applySettledSources, failedSourceKeys,
  sourceLoadMessage, settleSources, withLoadTimeout, errorState, withBoundedRetry
} from "./utils/loadState";
import { analyticsService, AnalyticsEventPayload, AnalyticsEventType } from "./services/analyticsService";
import { scrollAppToTop } from "./utils/scroll";
import { avatarInitial, displayPersonName } from "./utils/display";
import { deriveAdminLearningData } from "./utils/adminLearning";
import { publishedLibrary } from "./utils/cdsV2";

const NEWS_CACHE_KEY = "ptkv_dashboard_news_cache_v1";
const NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
const LEGACY_BOOTSTRAP_TIMEOUT_MS = 8_000;

// BUG03: bootstrap timeout is a load failure (error/stale + retry), never
// a silent fallback [] / logged-out session. BUG-B3-02: the exams source
// gets its own longer budget — listBanks on Apps Script legitimately
// takes longer than 8s, and discarding its healthy response rendered
// Admin as "0 exams" with the report select empty.
const settleBootstrap = <T,>(request: Promise<T>, label: string, timeoutMs = LEGACY_BOOTSTRAP_TIMEOUT_MS): Promise<T> =>
  withLoadTimeout(request, timeoutMs, label);

// Per-source hydrate (BUG03): every source has its own load state; a
// failure keeps previous data as stale (or error) and only that source
// is retried. Labels are what the banner names.
const SOURCE_LABELS: Record<string, string> = {
  session: "phiên đăng nhập", users: "danh sách tài khoản", units: "đơn vị",
  topics: "chuyên đề", exams: "kỳ kiểm tra", questions: "câu hỏi",
  quizHistory: "lịch sử luyện tập", examHistory: "lịch sử kiểm tra",
  news: "tin tức", notifications: "thông báo", auditLogs: "nhật ký",
  rankings: "xếp hạng", publishedLessons: "bài giảng đã phát hành",
  persistenceProgress: "tiến độ học tập", persistenceAttempts: "kết quả luyện tập",
  persistenceReviews: "bài xem lại", persistenceBookmarks: "bài đã lưu",
  adminLearning: "dữ liệu học tập toàn đơn vị", analytics: "thống kê hoạt động"
};
const DATA_SOURCE_KEYS = ["session", "users", "units", "topics", "exams", "questions", "quizHistory", "examHistory", "news", "notifications", "auditLogs", "rankings", "publishedLessons"];
const PERSISTENCE_SOURCE_KEYS = ["persistenceProgress", "persistenceAttempts", "persistenceReviews", "persistenceBookmarks", "adminLearning"];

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
const dedupeById = <T extends { id?: string }>(items: T[]): T[] => {
  const seen = new Set<string>(); const out: T[] = [];
  for (const item of items || []) { const key = String(item?.id || ""); if (key && seen.has(key)) continue; if (key) seen.add(key); out.push(item); }
  return out;
};
// One business bài: same id any version, or same normalized title under
// a second id (published lesson vs legacy topic). Caller order wins, so
// published lessons placed first stay the visible copy.
const dedupeTopics = (items: LearningTopic[]): LearningTopic[] =>
  dedupeTopicsShared((items || []).filter(item => item?.title)) as LearningTopic[];
const isLearnerVisibleTopic = (topic: LearningTopic) => topic.editorialStatus === "published";
// Bài giảng/học liệu đã phát hành (bản ghi chất lượng) thành chuyên đề học
// tập dùng chung cho Học tập, nhiệm vụ trang chủ, lớp tập trung và Ôn tập.
const publishedRecordToTopic = (record: any): LearningTopic | null => {
  const payload = record?.payload || {};
  const title = String(payload.title || "").trim();
  if (!title || record.status !== "published" || !["lesson", "library"].includes(record.type)) return null;
  // Học liệu thư viện thiếu nguồn/phiên bản/phạm vi/nội dung không thành
  // chuyên đề học tập với mô tả dự phòng; chỉ bản đủ căn cứ mới tới người học.
  if (record.type === "library" && publishedLibrary([record]).length === 0) return null;
  const legal = /pháp luật|luật|nghị định|thông tư/i.test(`${title} ${payload.topic || ""}`);
  // Bài soạn trực tiếp theo kết cấu GDCT: người học/AI đọc đủ các phần,
  // không chỉ riêng Phần hai Nội dung.
  const structuredContent = [
    ["Mở đầu", payload.opening],
    ["Phần một: Ý định bài giảng", [payload.objective && `Mục đích: ${payload.objective}`,
      payload.requirement && `Yêu cầu: ${payload.requirement}`,
      payload.outline && `Nội dung, trọng tâm, trọng điểm: ${payload.outline}`,
      payload.audience && `Đối tượng: ${payload.audience}`,
      payload.methodInstructor && `Phương pháp cán bộ giảng bài: ${payload.methodInstructor}`,
      payload.methodLearner && `Phương pháp người học: ${payload.methodLearner}`,
      payload.durationTotal && `Thời gian toàn bài: ${payload.durationTotal}`,
      payload.durationClass && `Thời gian lên lớp: ${payload.durationClass}`,
      payload.durationDiscussion && `Thời gian ôn luyện, thảo luận: ${payload.durationDiscussion}`,
      payload.place && `Địa điểm: ${payload.place}`,
      payload.references && `Tài liệu: ${payload.references}`].filter(Boolean).join("\n")],
    ["Phần hai: Nội dung", payload.content],
    ["Kết luận", payload.conclusion],
    ["Phần ba: Hướng dẫn thảo luận, ôn luyện và hoạt động bổ trợ", [
      payload.reviewQuestions && `Câu hỏi thảo luận, ôn tập: ${payload.reviewQuestions}`,
      payload.discussionMethodLeader && `Phương pháp tổ trưởng thảo luận: ${payload.discussionMethodLeader}`,
      payload.discussionMethodLearner && `Phương pháp người học thảo luận: ${payload.discussionMethodLearner}`,
      payload.discussionReadTime && `Thời gian đọc tài liệu: ${payload.discussionReadTime}`,
      payload.discussionSelfTime && `Thời gian tự ôn luyện: ${payload.discussionSelfTime}`,
      payload.discussionTime && `Thời gian thảo luận: ${payload.discussionTime}`,
      payload.discussionPlace && `Địa điểm thảo luận: ${payload.discussionPlace}`,
      payload.discussionLead && `Phụ trách thảo luận: ${payload.discussionLead}`,
      payload.supplementaryActivity && `Hoạt động bổ trợ: ${payload.supplementaryActivity}`,
      payload.author && `Người soạn bài giảng: ${payload.author}`].filter(Boolean).join("\n")],
  ].filter(([, value]) => String(value || "").trim())
    .map(([heading, value]) => `${heading}\n${String(value).trim()}`).join("\n\n");
  return {
    id: record.id, topicId: String(payload.topicId || record.id), title,
    category: legal ? TopicCategory.LEGAL : TopicCategory.POLITICAL,
    description: String(payload.source || payload.scope || "Bài giảng đã phát hành"),
    objective: String(payload.objective || payload.reviewQuestions || payload.content || "").slice(0, 400),
    content: structuredContent || String(payload.reviewQuestions || ""),
    contentType: "document", estimatedMinutes: 30, required: record.type === "lesson",
    difficulty: "Trung bình", tags: ["Bài giảng đã phát hành"],
    references: [payload.references, payload.contentRef].filter(Boolean).map(String),
    createdBy: String(payload.instructor || ""), createdAt: record.createdAt || new Date().toISOString(),
    updatedAt: record.updatedAt || new Date().toISOString(), editorialStatus: "published",
    version: payload.versionLabel ? String(payload.versionLabel) : undefined,
    versionLabel: payload.versionLabel ? String(payload.versionLabel) : undefined,
    source: payload.source ? String(payload.source) : undefined,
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
const tabFromHash = () => HASH_ROUTES[window.location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]] || "dashboard";
const NAV_CONTEXT_KEYS = ["topicId","assignmentId","examId","sessionId","reviewRecordId","lessonVersion","sourceAttemptId","kind"] as const;
const contextFromHash = () => {
  const query = window.location.hash.split("?")[1] || "";
  const params = new URLSearchParams(query);
  const context: Record<string,string> = {};
  for (const key of NAV_CONTEXT_KEYS) { const value = params.get(key); if (value) context[key] = value; }
  return Object.keys(context).length ? context : null;
};
const hashWithContext = (tab: string, arg?: any) => {
  const base = `#/${TAB_HASHES[tab] || "trang-chu"}`;
  if (!arg || typeof arg !== "object") return base;
  const params = new URLSearchParams();
  for (const key of NAV_CONTEXT_KEYS) if (arg[key]) params.set(key, String(arg[key]));
  if (!params.has("topicId") && arg.title && arg.id && ["learning","quiz","legal","aitutor"].includes(tab)) params.set("topicId", String(arg.id));
  if (!params.has("examId") && arg.title && arg.id && tab === "exams") params.set("examId", String(arg.id));
  const query = params.toString();
  return query ? `${base}?${query}` : base;
};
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
  const [notifications, setNotifications] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Layout navigation states
  const [activeTab, setActiveTab] = useState<string>(() => tabFromHash());
  const [navigationSequence, setNavigationSequence] = useState(0);
  const [navArg, setNavArg] = useState<any>(() => contextFromHash()); // auxiliary argument passed across modules
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNotificationPanel, setShowNotificationPanel] = useState(false);
  const [showMoreNav, setShowMoreNav] = useState(false);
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
  const [analyticsAvailable, setAnalyticsAvailable] = useState(false);
  // BUG03 per-source load states + BUG04 pending-sync visibility. Confirmed
  // arrays above (progress/quizAttempts/examAttempts/averageScore) only
  // ever receive server-confirmed rows; pending items live in the queue.
  const [sourceStates, setSourceStates] = useState<SourceLoadStates>({});
  const [pendingSync, setPendingSync] = useState({ pending: 0, deadLetter: 0 });
  const [syncNotice, setSyncNotice] = useState("");
  const [syncBannerCollapsed, setSyncBannerCollapsed] = useState(false);
  const [aiSyncExpanded, setAiSyncExpanded] = useState(false);
  const [aiSyncInteraction, setAiSyncInteraction] = useState(0);
  const [reviewVersion, setReviewVersion] = useState(0);
  const sourceStatesRef = React.useRef<SourceLoadStates>({});
  const qualityRecordsRef = React.useRef<any[]>([]);
  const topicsRef = React.useRef<LearningTopic[]>([]);
  const publishedTopicsRef = React.useRef<LearningTopic[]>([]);
  const publishedTopicsLoadRef = React.useRef<Promise<unknown> | null>(null);
  React.useEffect(() => { sourceStatesRef.current = sourceStates; }, [sourceStates]);
  React.useEffect(() => { topicsRef.current = topics; }, [topics]);
  React.useEffect(() => { publishedTopicsRef.current = publishedLessonTopics; }, [publishedLessonTopics]);
  const dataLoadError = sourceLoadMessage(sourceStates, SOURCE_LABELS, DATA_SOURCE_KEYS);
  const persistenceLoadError = sourceLoadMessage(sourceStates, SOURCE_LABELS, PERSISTENCE_SOURCE_KEYS);
  const newsLoadError = !newsService.isConfigured()
    ? NEWS_UNAVAILABLE_MESSAGE
    : failedSourceKeys(sourceStates, ["news"]).length
      ? "Không tải được tin tức; phần đang hiển thị có thể chưa cập nhật." : null;
  const examAttemptsLoadError = failedSourceKeys(sourceStates, ["examHistory"]).length > 0;
  const syncBannerSignature = [dataLoadError || "", persistenceLoadError || "", pendingSync.pending, pendingSync.deadLetter, isOnline ? "online" : "offline", syncNotice].join("|");
  const hasSyncBanner = Boolean(dataLoadError || persistenceLoadError || pendingSync.pending > 0 || !isOnline || syncNotice);
  const hasSeriousSyncBanner = Boolean(dataLoadError || persistenceLoadError || pendingSync.deadLetter > 0 || syncNotice);
  const syncBannerSignatureRef = React.useRef("");
  React.useEffect(() => { setAiSyncExpanded(false); }, [syncBannerSignature, activeTab]);
  // Panel chi tiết trong AI chỉ là lớp phủ tạm thời: tự thu về biểu tượng
  // cảnh báo sau khi xem, đóng khi chạm ngoài/Escape để không che hội thoại.
  // Tương tác bên trong panel đặt lại hẹn giờ; cảnh báo thu gọn vẫn còn.
  React.useEffect(() => {
    if (!aiSyncExpanded) return;
    const timer = window.setTimeout(() => setAiSyncExpanded(false), 10000);
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest(".app-sync-banners-ai")) setAiSyncExpanded(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAiSyncExpanded(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [aiSyncExpanded, aiSyncInteraction]);
  React.useEffect(() => {
    if (!hasSyncBanner) { syncBannerSignatureRef.current = ""; setSyncBannerCollapsed(false); return; }
    if (syncBannerSignatureRef.current !== syncBannerSignature) {
      syncBannerSignatureRef.current = syncBannerSignature;
      setSyncBannerCollapsed(false);
    }
    // Chỉ tự thu gọn thông báo chờ đồng bộ thông thường. Cảnh báo nghiêm
    // trọng không tự biến mất; người dùng vẫn có thể thu thành nút cảnh báo
    // để không che thao tác, rồi mở lại bất cứ lúc nào.
    if (hasSeriousSyncBanner) return;
    const timer = window.setTimeout(() => setSyncBannerCollapsed(true), 10000);
    return () => window.clearTimeout(timer);
  }, [hasSyncBanner, hasSeriousSyncBanner, syncBannerSignature]);
  const [analyticsSessionId] = useState(() => `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);

  type SourceLoader = {
    load: () => Promise<any>;
    apply: (value: any) => void;
    /** Apply whatever loaded from sibling sources when this source fails
     *  partially (error.partial); the source still lands stale/error. */
    applyPartial?: (partial: any) => void;
  };
  // Latest run per source wins: a slow earlier reload/retry resolving
  // after a newer one must not overwrite its data or load state.
  const sourceRunSeqRef = React.useRef<Record<string, number>>({});
  const sourceInFlightRef = React.useRef<Map<string, Promise<boolean>>>(new Map());
  const pickLoaders = (loaders: Record<string, SourceLoader>, keys: string[]) =>
    Object.fromEntries(keys.filter(key => loaders[key]).map(key => [key, loaders[key]]));

  // Run sources independently: fulfilled sources apply, failed sources keep
  // previous data (stale) or error -- never a silent []. Retry calls this
  // with only the failed keys, so on-screen input/state is untouched.
  // API-08: bind userId+token+generation at task start. Results arriving
  // after a logout/switch are discarded whole -- no apply, no source-state
  // overwrite of the successor session.
  const runSources = async (loaders: Record<string, SourceLoader>, binding: SessionBinding = bindSession(authService.getCurrentUser()?.id ?? null)) => {
    const keys = Object.keys(loaders);
    if (!keys.length) return { succeeded: [] as string[], failed: [] as string[] };
    if (!isSessionCurrent(binding)) return { succeeded: [] as string[], failed: keys };
    const runSeq: Record<string, number> = {};
    for (const key of keys) runSeq[key] = (sourceRunSeqRef.current[key] = (sourceRunSeqRef.current[key] || 0) + 1);
    const begun = beginSources(sourceStatesRef.current, keys);
    sourceStatesRef.current = begun;
    setSourceStates(begun);
    const succeeded: string[] = []; const failed: string[] = [];
    // Apply each source as soon as it returns; a slow Apps Script source
    // must not hold back data that is already ready on mobile.
    await Promise.all(keys.map(async key => {
      const flightKey = `${binding.generation}:${binding.userId || ""}:${key}`;
      const existingFlight = sourceInFlightRef.current.get(flightKey);
      if (existingFlight) {
        // Same source already loading for this session: join it instead of
        // firing a second Apps Script round-trip on every tab tap.
        const ok = await existingFlight.catch(() => false);
        if (isSessionCurrent(binding)) (ok ? succeeded : failed).push(key);
        return;
      }
      const flight = (async (): Promise<boolean> => {
      let result: PromiseSettledResult<unknown>;
      try { result = { status: "fulfilled", value: await loaders[key].load() }; }
      catch (reason) { result = { status: "rejected", reason }; }
      if (!isSessionCurrent(binding) || sourceRunSeqRef.current[key] !== runSeq[key]) return false;
      if (result.status === "fulfilled") {
        try { loaders[key].apply(result.value); }
        catch (error) { result = { status: "rejected", reason: error }; }
      }
      if (result.status === "rejected") {
        const partial = (result.reason as any)?.partial;
        if (partial !== undefined && loaders[key].applyPartial) {
          try { loaders[key].applyPartial(partial); } catch { /* keep previous data */ }
        }
      }
      const applied = applySettledSources(sourceStatesRef.current, { [key]: result },
        k => `Chưa tải được ${SOURCE_LABELS[k] || k}.`);
      sourceStatesRef.current = applied.states;
      setSourceStates(applied.states);
      succeeded.push(...applied.succeeded); failed.push(...applied.failed);
      return applied.succeeded.includes(key);
      })().finally(() => { if (sourceInFlightRef.current.get(flightKey) === flight) sourceInFlightRef.current.delete(flightKey); });
      sourceInFlightRef.current.set(flightKey, flight);
      await flight.catch(() => false);
    }));
    return { succeeded, failed };
  };

  // Anonymous (init) binding that is still current may adopt the session
  // user it just resolved; a binding for another account stays stale.
  const bindForUser = (userId: string, binding?: SessionBinding): SessionBinding =>
    binding && binding.userId === null && isSessionCurrent(binding) ? bindSession(userId)
      : binding ?? bindSession(userId);

  const markSourcesError = (keys: string[], message: string, binding?: SessionBinding) => {
    if (binding && !isSessionCurrent(binding)) return;
    setSourceStates(previous => {
      const next = { ...previous };
      for (const key of keys) next[key] = errorState(previous[key]?.data != null ? previous[key] : undefined, message);
      sourceStatesRef.current = next;
      return next;
    });
  };

  const refreshPendingSync = (userId: string, binding: SessionBinding = bindSession(userId)) => {
    if (!isSessionCurrent(binding) || binding.userId !== userId) return;
    try { setPendingSync(offlineSyncQueue.pendingSummary(userId)); }
    catch { if (isSessionCurrent(binding)) setSyncNotice("Không đọc được hàng đợi đồng bộ trên thiết bị; dữ liệu chờ vẫn được giữ nguyên để khôi phục."); }
  };

  // Single point where a queued write becomes confirmed (BUG04): merge the
  // server row into confirmed state, then emit analytics with the
  // deterministic eventId the backend dedupes. Pending/rejected items
  // never reach here, so score/progress/report/analytics stay clean.
  const handleConfirmedItem = (item: OfflineSyncItem, response: unknown, binding: SessionBinding) => {
    // API-08: confirmed under a session that has since switched: the server
    // row stands for its owner, but nothing merges into the successor's
    // UI/cache/score and no analytics/review mark fires under B.
    if (!isSessionCurrent(binding) || binding.userId !== item.userId) return;
    const row = (response as any)?.item;
    if (row) {
      if (item.type === "progress.upsert") {
        const confirmed = { ...mapRemoteProgress(row), userId: item.userId };
        setProgress(previous => mergeProgressRecords(previous, [confirmed]));
      } else if (item.type === "quizAttempt.save") {
        const confirmed = { ...mapRemoteQuizAttempt(row), userId: item.userId };
        setQuizAttempts(previous => mergeAttemptsById(previous, [confirmed]));
      } else if (item.type === "review.save") {
        reviewService.markReviewConfirmed(
          String(item.payload.sourceType || "practice") as any, String(item.payload.attemptId || ""), item.userId);
        setReviewVersion(previous => previous + 1);
      } else if (item.type === "bookmark.toggle") {
        const confirmed = mapRemoteBookmark(row);
        setBookmarkedTopicIds(previous => confirmed.active
          ? Array.from(new Set([...previous, confirmed.resourceId]))
          : previous.filter(id => id !== confirmed.resourceId));
      }
    }
    setPersistenceAvailable(true);
    const event = analyticsEventForConfirmedItem(item);
    const token = binding.token;
    if (event && token && isSessionCurrent(binding)) {
      void analyticsService.logEvent(token, { ...event, sessionId: analyticsSessionId }).catch(() => undefined);
    }
  };

  const flushPendingSync = async (user: User, force = false, passedBinding?: SessionBinding) => {
    const binding = bindForUser(user.id, passedBinding);
    if (!isSessionCurrent(binding) || binding.userId !== user.id) return;
    const token = binding.token;
    if (token) {
      try {
        await offlineSyncQueue.flushQueue(token, user.id, undefined, {
          force,
          isCurrent: () => isSessionCurrent(binding),
          onConfirmed: (item, response) => handleConfirmedItem(item, response, binding),
        });
      } catch {
        runIfSessionCurrent(binding, () => setSyncNotice("Không ghi được trạng thái hàng đợi đồng bộ; các mục chờ vẫn được giữ và sẽ gửi lại, không tính trùng."));
      }
    }
    refreshPendingSync(user.id, binding);
  };

  // Enqueue-first submit (BUG04): durable pending -> flush -> confirmed.
  const submitSync = async (userId: string, type: OfflineSyncItem["type"], payload: Record<string, unknown>, idempotencyKey: string) => {
    const binding = bindSession(userId);
    try {
      const outcome = await submitPendingFirst({
        userId, type, payload, idempotencyKey,
        // Born-stale submit still enqueues for its owner, sends nothing.
        token: isSessionCurrent(binding) ? binding.token : null,
        isCurrent: () => isSessionCurrent(binding),
        onConfirmed: (item, response) => handleConfirmedItem(item, response, binding),
      });
      refreshPendingSync(userId, binding);
      if (isSessionCurrent(binding)) {
        if (outcome.status === "rejected") {
          setSyncNotice("Máy chủ chưa chấp nhận một mục dữ liệu; nội dung vẫn được giữ chờ đồng bộ, chưa tính vào điểm/tiến độ/báo cáo. Đồng chí bấm Đồng bộ lại hoặc kiểm tra kết nối.");
        } else if (outcome.status === "confirmed") setSyncNotice("");
        return outcome;
      }
      // Switched mid-submit: successor UI hears "pending", never A's result.
      return { ...outcome, status: "pending" as const };
    } catch {
      refreshPendingSync(userId, binding);
      runIfSessionCurrent(binding, () => setSyncNotice("Chưa lưu được mục chờ đồng bộ trên thiết bị; nội dung đang nhập vẫn giữ trên màn hình, chưa tính vào điểm/tiến độ/báo cáo."));
      return null;
    }
  };

  const sourceLoaders = (sessionUser: User | null, binding?: SessionBinding): Record<string, SourceLoader> => {
    const token = (binding ? binding.token : apiClient.getAuthToken()) || "";
    const legacy = isLegacyAppsScriptAuthMode();
    const canViewUsers = permissionService.isManagement(sessionUser);
    const canViewAuditLogs = permissionService.canViewAuditLogs(sessionUser);
    return {
      session: {
        // PERF-02: one cold/slow Apps Script `me` response used to trip
        // the 8s bootstrap race and pin the "Chưa tải được: phiên đăng
        // nhập" banner until manual retry. Bounded-retry transient
        // failures only (timeout/network/429/5xx); auth/403 verdicts
        // resolve immediately, and exhaustion keeps previous session
        // data as stale instead of a fabricated logged-out/zero state.
        load: () => withBoundedRetry(
          () => settleBootstrap(authService.me(), SOURCE_LABELS.session),
          { maxAttempts: 3, delaysMs: [400, 1200] }),
        apply: (user: User | null) => {
          setCurrentUser(user);
          if (user) {
            reviewService.setCurrentUser(user.id);
            refreshPendingSync(user.id);
            enterManagementHomeIfDefaultRoute(user, setActiveTab);
            if (!user.mustChangePassword) void loadAllData(binding);
          }
        }
      },
      users: {
        load: () => canViewUsers ? userService.getUsers() : Promise.resolve([]),
        apply: value => setUsers(dedupeById(value))
      },
      units: { load: () => userService.getUnits(), apply: value => setUnits(value) },
      topics: {
        load: () => legacy ? settleBootstrap(learningService.getTopics(), SOURCE_LABELS.topics) : learningService.getTopics(),
        apply: (value: LearningTopic[]) => {
          const deduped = dedupeTopics(value);
          topicsRef.current = deduped;
          setTopics(deduped);
          const embedded = value.map((topic: any) => topic.progress).filter(Boolean) as LearningProgress[];
          if (embedded.length) setProgress(previous => mergeProgressRecords(previous, embedded));
        }
      },
      exams: {
        // BUG-B3-02: exams get the long listBanks budget, and a partial
        // failure merges what loaded over the previous list instead of
        // blanking Admin/report to zero.
        load: () => legacy ? settleBootstrap(examService.getExams(), SOURCE_LABELS.exams, EXAM_SOURCE_TIMEOUT_MS) : examService.getExams(),
        apply: value => setExams(dedupeExamsByBusinessKey(value || [])),
        applyPartial: (partial: Exam[]) => setExams(previous => mergeExamLists(previous, dedupeExamsByBusinessKey(partial || [])))
      },
      questions: { load: () => quizService.getQuestions(), apply: value => setAllQuestions(dedupeById(value)) },
      quizHistory: {
        load: () => quizService.getQuizHistory(),
        // Server rows are confirmed; merge so persistence-confirmed rows survive.
        apply: value => setQuizAttempts(previous => mergeAttemptsById(previous, dedupeById(value)))
      },
      examHistory: {
        load: () => examService.getExamHistory(),
        apply: value => setExamAttempts(previous => dedupeById<ExamAttempt>([...dedupeById<ExamAttempt>(value), ...previous]))
      },
      news: {
        load: () => newsService.getNews(),
        apply: value => { const unique = dedupeNews(value); setNews(unique); writeCachedNews(unique); }
      },
      notifications: { load: () => notificationService.getNotifications(), apply: value => setNotifications(value) },
      auditLogs: {
        load: () => canViewAuditLogs ? auditService.getAuditLogs() : Promise.resolve([]),
        apply: value => setAuditLogs(value)
      },
      rankings: { load: async () => (await import("./services/reportService")).reportService.getRankings(), apply: value => setRankings(dedupeById(value as any) as RankingEntry[]) },
      publishedLessons: {
        load: () => educationQualityService.loadRemoteRecords(),
        apply: (records: any[]) => {
          qualityRecordsRef.current = records;
          const topicsFromRecords = dedupeTopics(records.map(publishedRecordToTopic).filter(Boolean) as LearningTopic[]);
          publishedTopicsRef.current = topicsFromRecords;
          setPublishedLessonTopics(topicsFromRecords);
        }
      },
      persistenceProgress: {
        load: () => persistenceService.getProgress(token),
        apply: value => {
          if (!sessionUser) return;
          const owned = value.map((item: any) => ({ ...item, userId: sessionUser.id }));
          setProgress(previous => mergeProgressRecords(previous, owned));
        }
      },
      persistenceAttempts: {
        load: () => persistenceService.listQuizAttempts(token),
        apply: value => {
          if (!sessionUser) return;
          const owned = value.map((item: any) => ({ ...item, userId: sessionUser.id }));
          setQuizAttempts(previous => mergeAttemptsById(previous, owned));
        }
      },
      persistenceReviews: {
        load: () => persistenceService.listReviews(token),
        apply: value => {
          if (!sessionUser) return;
          reviewService.hydrateRemoteReviews(sessionUser.id, value);
          setReviewVersion(previous => previous + 1);
        }
      },
      persistenceBookmarks: {
        load: () => persistenceService.listBookmarks(token),
        apply: value => setBookmarkedTopicIds(value.filter((item: any) => item.active).map((item: any) => item.resourceId))
      },
      adminLearning: {
        load: () => persistenceService.adminLearningData(token),
        apply: scoped => {
          // Admin/quality/force aggregate scoped server rows for all
          // learners, never the admin's own session rows (WP01-BUG-03).
          // Reviews are server SSOT when progress/attempt rows are absent.
          const derived = deriveAdminLearningData({
            progress: scoped.progress, quizAttempts: scoped.quizAttempts, reviews: scoped.reviews,
            qualityRecords: qualityRecordsRef.current,
            topics: [...topicsRef.current, ...publishedTopicsRef.current]
          });
          setProgress(previous => mergeProgressRecords(previous, derived.progress));
          setQuizAttempts(previous => mergeAttemptsById(previous, derived.quizAttempts));
        }
      }
    };
  };

  const loadPublishedLessonTopics = (binding: SessionBinding = bindSession(authService.getCurrentUser()?.id ?? null), force = false) => {
    if (publishedTopicsLoadRef.current) return publishedTopicsLoadRef.current;
    const publishedState = sourceStatesRef.current.publishedLessons;
    if (!force && publishedState?.updatedAt && !publishedState.error && Date.now() - Date.parse(publishedState.updatedAt) < 90_000)
      return Promise.resolve({ succeeded: ["publishedLessons"], failed: [] as string[] });
    const load = runSources(pickLoaders(sourceLoaders(authService.getCurrentUser(), binding), ["publishedLessons"]), binding)
      .finally(() => { if (publishedTopicsLoadRef.current === load) publishedTopicsLoadRef.current = null; });
    publishedTopicsLoadRef.current = load;
    return load;
  };

  // R04: rankings (leaderboard action on the Kiểm tra backend) is only
  // rendered on the Xếp hạng screen, yet it loaded with every Home
  // bootstrap/refresh — a slow/failing leaderboard pinned the
  // "Chưa tải được: xếp hạng" banner on Trang chủ for TEST learners
  // who never opened Xếp hạng. Load it when that screen opens; its
  // failure still surfaces there (and on retry), never hidden.
  const loadOptionalLegacyData = async (sessionUser: User | null, binding: SessionBinding = bindSession(sessionUser?.id ?? null), tab?: string) =>
    runSources(pickLoaders(sourceLoaders(sessionUser, binding),
      ["questions", "quizHistory", "examHistory", ...(tab === "ranking" ? ["rankings"] : []), "users", "auditLogs"]), binding);

  const loadNewsInBackground = async (binding: SessionBinding = bindSession(authService.getCurrentUser()?.id ?? null)) => {
    if (!isSessionCurrent(binding)) return;
    if (!newsService.isConfigured()) { setNewsLoading(false); return; }
    const cachedNews = readCachedNews();
    if (cachedNews.length) {
      // Cached news is stale until the fetch confirms it, not fresh data.
      setNews(current => current.length ? dedupeNews(current) : cachedNews);
      if (!sourceStatesRef.current.news?.data) {
        setSourceStates(previous => {
          const next = { ...previous, news: { status: "stale" as const, data: cachedNews, error: "", updatedAt: null } };
          sourceStatesRef.current = next;
          return next;
        });
      }
    }
    setNewsLoading(true);
    try {
      await runSources(pickLoaders(sourceLoaders(authService.getCurrentUser(), binding), ["news"]), binding);
    } finally {
      runIfSessionCurrent(binding, () => setNewsLoading(false));
    }
  };

  const loadAllData = async (binding?: SessionBinding) => {
    const sessionUser = authService.getCurrentUser();
    const bound = sessionUser ? bindForUser(sessionUser.id, binding) : binding ?? bindSession(null);
    if (!isSessionCurrent(bound)) return;
    if (bound.userId !== null && sessionUser?.id !== bound.userId) return;
    if (isLegacyAppsScriptAuthMode()) {
      setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
      // First paint waits for topics only. Exams (slow Apps Script
      // listBanks, BUG-B3-02) load in the background under their own
      // load state: Admin/report show "đang tải/chưa tải được" with
      // retry instead of blocking login or rendering a false zero,
      // then populate when the response lands. Optional/persistence/
      // news sources load deferred, each with its own state (BUG03).
      // Deferred tasks keep this binding: after a switch they no-op
      // instead of running as B.
      void runSources(pickLoaders(sourceLoaders(sessionUser, bound), ["exams"]), bound);
      await runSources(pickLoaders(sourceLoaders(sessionUser, bound), ["topics"]), bound);
      if (!isSessionCurrent(bound)) return;
      deferNonCritical(() => { if (isSessionCurrent(bound)) void loadPublishedLessonTopics(bound); }, 900);
      deferNonCritical(() => { if (isSessionCurrent(bound)) void loadOptionalLegacyData(sessionUser, bound, tabFromHash()); }, 500);
      if (sessionUser) deferNonCritical(() => { if (isSessionCurrent(bound)) void hydratePersistenceData(sessionUser, undefined, bound); }, 1400);
      // Tin tải hoãn vẫn là "đang tải" ngay từ đầu: Dashboard không
      // được hiện "Chưa có tin mới" trong lúc chờ lượt tải hoãn.
      if (newsService.isConfigured()) setNewsLoading(true);
      deferNonCritical(() => { if (isSessionCurrent(bound)) void loadNewsInBackground(bound); }, 2200);
      return;
    }
    if (newsService.isConfigured()) setNewsLoading(true);
    try {
      await runSources(pickLoaders(sourceLoaders(sessionUser, bound),
        ["users", "units", "topics", "exams", "questions", "quizHistory", "examHistory",
          ...(newsService.isConfigured() ? ["news"] : []),
          "notifications", "auditLogs", "rankings"]), bound);
    } finally {
      if (isSessionCurrent(bound)) setNewsLoading(false);
    }
    if (!isSessionCurrent(bound)) return;
    deferNonCritical(() => { if (isSessionCurrent(bound)) void loadPublishedLessonTopics(bound); }, 900);
  };

  const hydratePersistenceData = async (sessionUser: User, onlyKeys?: string[], passedBinding?: SessionBinding): Promise<boolean> => {
    const binding = bindForUser(sessionUser.id, passedBinding);
    // Deferred hydration of the previous account firing after B logged in:
    // no setCurrentUser(A), no flush of A's queue with B's token, no UI.
    if (!isSessionCurrent(binding) || binding.userId !== sessionUser.id) return false;
    reviewService.setCurrentUser(sessionUser.id);
    refreshPendingSync(sessionUser.id, binding);
    const keys = onlyKeys || ["persistenceProgress", "persistenceAttempts", "persistenceReviews", "persistenceBookmarks",
      ...(permissionService.isManagement(sessionUser) ? ["adminLearning"] : [])];
    const token = binding.token;
    if (!token) {
      setPersistenceAvailable(false);
      markSourcesError(keys, "Chưa có phiên đăng nhập để tải dữ liệu học tập từ máy chủ.", binding);
      return false;
    }
    try {
      const health = await persistenceService.health();
      if (!isSessionCurrent(binding)) return false;
      if (!persistenceService.isSupported(health)) {
        setPersistenceAvailable(false);
        markSourcesError(keys, "Máy chủ chưa sẵn sàng đồng bộ dữ liệu học tập.", binding);
        return false;
      }
    } catch {
      if (!isSessionCurrent(binding)) return false;
      setPersistenceAvailable(false);
      markSourcesError(keys, "Chưa kết nối được máy chủ đồng bộ dữ liệu học tập.", binding);
      return false;
    }
    if (!isSessionCurrent(binding)) return false;
    setPersistenceAvailable(true);
    // Confirm pending writes first (exactly once, analytics after confirm),
    // then fetch authoritative confirmed rows per source.
    await flushPendingSync(sessionUser, false, binding);
    if (!isSessionCurrent(binding)) return false;
    if (keys.includes("adminLearning")
      && !["success", "empty"].includes(sourceStatesRef.current.publishedLessons?.status || "")) {
      await loadPublishedLessonTopics(binding);
      if (!isSessionCurrent(binding)) return false;
    }
    const result = await runSources(pickLoaders(sourceLoaders(sessionUser, binding), keys), binding);
    if (!onlyKeys && isSessionCurrent(binding)) void hydrateAnalyticsCapability(sessionUser, "APP_OPEN", binding);
    return isSessionCurrent(binding) && result.failed.length === 0;
  };

  const hydrateAnalyticsCapability = async (sessionUser: User, initialEvent?: AnalyticsEventType, passedBinding?: SessionBinding): Promise<boolean> => {
    const binding = bindForUser(sessionUser.id, passedBinding);
    if (!isSessionCurrent(binding) || binding.userId !== sessionUser.id) return false;
    const token = binding.token;
    if (!token) {
      setAnalyticsAvailable(false);
      markSourcesError(["analytics"], "Chưa có phiên để tải thống kê hoạt động.", binding);
      return false;
    }
    try {
      const health = await analyticsService.health(token);
      if (!isSessionCurrent(binding)) return false;
      const supported = analyticsService.isSupported(health);
      setAnalyticsAvailable(supported);
      if (supported) {
        setSourceStates(previous => {
          const next = { ...previous, analytics: { status: "success" as const, data: health, error: "", updatedAt: new Date().toISOString() } };
          sourceStatesRef.current = next;
          return next;
        });
        if (initialEvent && isSessionCurrent(binding)) {
          void analyticsService.logEvent(token, {
            eventType: initialEvent, resourceType: "app",
            sessionId: analyticsSessionId, metadata: { role: sessionUser.role }
          }).catch(() => undefined);
        }
      } else {
        markSourcesError(["analytics"], "Máy chủ chưa sẵn sàng thống kê hoạt động.", binding);
      }
      return supported;
    } catch {
      if (!isSessionCurrent(binding)) return false;
      setAnalyticsAvailable(false);
      markSourcesError(["analytics"], "Chưa tải được thống kê hoạt động.", binding);
      return false;
    }
  };

  const logAnalyticsEvent = (eventType: AnalyticsEventType, event: Partial<AnalyticsEventPayload> = {}) => {
    if (!analyticsAvailable || !currentUser) return;
    // Bind the rendering session's user (not whoever is stored later): a
    // deferred event must not be sent after logout/switch, under any token.
    const binding = bindSession(currentUser.id);
    if (!isSessionCurrent(binding) || !binding.token) return;
    const send = () => {
      if (!isSessionCurrent(binding) || !binding.token) return;
      void analyticsService.logEvent(binding.token, {
        eventType, sessionId: analyticsSessionId, ...event
      }).catch(() => undefined);
    };
    // LOGOUT is sent while its session is still current; deferring it past
    // the logout would (correctly) drop it as a stale-session event.
    if (eventType === "LOGOUT") send();
    else deferNonCritical(send, 1200);
  };

  // Reconnect: flush pending exactly once, then re-hydrate confirmed rows.
  useEffect(() => {
    if (!currentUser) return undefined;
    const binding = bindSession(currentUser.id);
    const flushWhenOnline = () => {
      if (!isSessionCurrent(binding)) return;
      void flushPendingSync(currentUser, false, binding)
        .then(() => { if (isSessionCurrent(binding)) return hydratePersistenceData(currentUser, undefined, binding); });
    };
    window.addEventListener("online", flushWhenOnline);
    return () => window.removeEventListener("online", flushWhenOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Retry only the failed sources; everything on screen (including input
  // being typed) stays exactly as it is (BUG03 preserve-input).
  const retryFailedSources = async () => {
    const failed = failedSourceKeys(sourceStatesRef.current).filter(key => key !== "analytics");
    if (!failed.length) return;
    const sessionUser = authService.getCurrentUser() || currentUser;
    const binding = bindSession(sessionUser?.id ?? null);
    if (!isSessionCurrent(binding)) return;
    const persistenceFailed = failed.filter(key => PERSISTENCE_SOURCE_KEYS.includes(key));
    const otherFailed = failed.filter(key => !PERSISTENCE_SOURCE_KEYS.includes(key) && key !== "news");
    if (otherFailed.length) await runSources(pickLoaders(sourceLoaders(sessionUser, binding), otherFailed), binding);
    if (!isSessionCurrent(binding)) return;
    if (failed.includes("news")) await loadNewsInBackground(binding);
    if (persistenceFailed.length && sessionUser && isSessionCurrent(binding)) await hydratePersistenceData(sessionUser, persistenceFailed, binding);
  };

  // Admin exam retry (BUG-B3-02): reload only the exams source; loaded
  // exams stay on screen (stale) while it runs, input untouched.
  const retryExams = async () => {
    const sessionUser = authService.getCurrentUser() || currentUser;
    const binding = bindSession(sessionUser?.id ?? null);
    if (!isSessionCurrent(binding)) return;
    await runSources(pickLoaders(sourceLoaders(sessionUser, binding), ["exams"]), binding);
  };

  // R05B: retry only the exam-history source from the Kiểm tra screen;
  // official start stays blocked until this settles successfully.
  const retryExamHistory = async () => {
    const sessionUser = authService.getCurrentUser() || currentUser;
    const binding = bindSession(sessionUser?.id ?? null);
    if (!isSessionCurrent(binding)) return;
    await runSources(pickLoaders(sourceLoaders(sessionUser, binding), ["examHistory"]), binding);
  };

  const initApp = async () => {
    const binding = bindSession(authService.getCurrentUser()?.id ?? null);
    try {
      if (isLegacyAppsScriptAuthMode()) {
        setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
        await runSources(pickLoaders(sourceLoaders(null, binding), ["session"]), binding);
      } else {
        await runSources(pickLoaders(sourceLoaders(null, binding), ["units", "session"]), binding);
      }
    } finally {
      // A successor login owns the loading state now; only clear it when
      // this session is still current or nobody is logged in.
      if (isSessionCurrent(binding) || !apiClient.getAuthToken()) setIsLoading(false);
    }
  };

  // Initialize and check current user session
  useEffect(() => { void initApp(); }, []);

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
  const confirmedReviewScores = reviewService.getReviewHistory()
    .filter(item => ["practice", "learningQuiz"].includes(item.sourceType) && Number.isFinite(item.score))
    .map(item => ({ score: Number(item.score), at: item.submittedAt }));
  return latestScore([...practiceScores, ...confirmedReviewScores]);
};

  // Headline score derives only from confirmed attempts/reviews (BUG04):
  // pending queue items and pending review packs cannot move it.
  useEffect(() => {
    if (!currentUser) { setAverageScore(null); return; }
    setAverageScore(calculateLatestResultScore(currentUser.id, quizAttempts, examAttempts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, quizAttempts, examAttempts, reviewVersion]);
  // Authentication triggers
  const handleLogin = async (user: User | null) => {
    if (user) {
      // New session: never serve the previous session's bank list.
      clearExamBankListCache();
      const binding = bindSession(user.id);
      setCurrentUser(user);
      reviewService.setCurrentUser(user.id);
      refreshPendingSync(user.id, binding);
      enterManagementHomeIfDefaultRoute(user, setActiveTab);
      if (user.mustChangePassword) return;
      if (isLegacyAppsScriptAuthMode()) {
        setUnits(legacyUnits.length ? legacyUnits : LEGACY_AUTH_UNITS);
        setIsLoading(true);
        await loadAllData(binding);
        if (isSessionCurrent(binding)) await hydrateAnalyticsCapability(user, "LOGIN", binding);
        runIfSessionCurrent(binding, () => setIsLoading(false));
        return;
      }
      setIsLoading(true);
      await loadAllData(binding);
      if (isSessionCurrent(binding)) await hydrateAnalyticsCapability(user, "LOGIN", binding);
      runIfSessionCurrent(binding, () => setIsLoading(false));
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
    if (apiClient.getAuthToken()) return; // successor session owns the UI now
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
    setSourceStates({});
    sourceStatesRef.current = {};
    // Exams are session-scoped: never carry one account's list (or its
    // bank cache) into the next session.
    clearExamBankListCache();
    setExams([]);
    setPendingSync({ pending: 0, deadLetter: 0 });
    setSyncNotice("");
    setProgress([]);
    setQuizAttempts([]);
    setExamAttempts([]);
    setTopics([]); setPublishedLessonTopics([]); setNotifications([]); setAllQuestions([]); setNews([]); setNewsLoading(false); setRankings([]); setUsers([]);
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
    if (isLegacyAppsScriptAuthMode()) {
      const user = authService.getCurrentUser();
      if (!user) return false;
      // Pending until the server confirms: progress state, completion
      // counts and analytics do not move yet (BUG04).
      const outcome = await submitSync(user.id, "progress.upsert", {
        topicId,
        status: String(status) as "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "NEED_REVIEW",
        progressPercent: percent,
        needReview: status === LearningStatus.NEED_REVIEW
      }, topicId);
      return outcome?.status === "confirmed";
    }
    try {
      const binding = bindSession(authService.getCurrentUser()?.id ?? null);
      await learningService.updateProgress(topicId, percent, status);
      if (isSessionCurrent(binding)) await loadAllData(binding);
      return isSessionCurrent(binding);
    } catch {
      runIfSessionCurrent(bindSession(currentUser?.id ?? null), () => setSyncNotice("Chưa ghi được tiến độ lên máy chủ; trạng thái hoàn thành chưa được tính, đồng chí thử lại khi có mạng."));
      return false;
    }
  };

  const handleSaveQuizAttempt = async (attempt: QuizAttempt) => {
    if (isLegacyAppsScriptAuthMode()) {
      const payload: QuizAttemptWritePayload = {
        attemptId: attempt.id,
        quizType: attempt.quizType === "remediation" ? "remediation" : attempt.topicId ? "learningQuiz" : "practice",
        topicId: attempt.topicId,
        assignmentId: attempt.assignmentId,
        sessionId: attempt.sessionId,
        questionIds: attempt.questionIds,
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
      const outcome = await submitSync(attempt.userId, "quizAttempt.save",
        payload as unknown as Record<string, unknown>, attempt.id);
      return outcome?.status === "confirmed";
    }
    try {
      const binding = bindSession(attempt.userId);
      await apiClient.post("/api/quiz/save-attempt", attempt);
      if (isSessionCurrent(binding)) await loadAllData(binding);
      return isSessionCurrent(binding);
    } catch {
      runIfSessionCurrent(bindSession(attempt.userId), () => setSyncNotice("Chưa ghi được kết quả luyện tập lên máy chủ; điểm này chưa tính vào hồ sơ/báo cáo, bài làm vẫn giữ trên màn hình."));
      return false;
    }
  };

  const handleSaveReview = async (review: ReviewWritePayload) => {
    const user = authService.getCurrentUser();
    if (!user) return false;
    // Even when persistence looks unavailable the pack is queued pending
    // (never silently dropped, never counted) and syncs on reconnect.
    const outcome = await submitSync(user.id, "review.save",
      review as unknown as Record<string, unknown>, review.attemptId);
    return outcome?.status === "confirmed";
  };

  const handleToggleBookmark = async (topicId: string, active: boolean) => {
    const user = authService.getCurrentUser();
    if (!user) return;
    await submitSync(user.id, "bookmark.toggle",
      { resourceType: "learning_topic", resourceId: topicId, active }, `learning_topic:${topicId}`);
  };

  const handleSaveExamAttempt = async (attempt: ExamAttempt) => {
    // OfficialExam submits to the backend first; only a backend-graded
    // attempt may enter confirmed score/history (BUG04).
    if (isLegacyAppsScriptAuthMode()) {
      if ((attempt as any).gradedByBackend) {
        setExamAttempts(prev => dedupeById([attempt, ...prev]));
      } else {
        setSyncNotice("Kết quả kiểm tra chưa được máy chủ xác nhận nên chưa tính vào hồ sơ/báo cáo.");
      }
      return;
    }
    try {
      const binding = bindSession(attempt.userId);
      await apiClient.post("/api/exam-attempts/save-attempt", attempt);
      if (isSessionCurrent(binding)) await loadAllData(binding);
    } catch {
      runIfSessionCurrent(bindSession(attempt.userId), () => setSyncNotice("Chưa ghi được kết quả kiểm tra lên máy chủ; điểm này chưa tính vào hồ sơ/báo cáo."));
    }
  };

  const handleAddExam = async (newExam: Exam) => {
      const created = await examService.createExam(newExam);
      setExams(previous => dedupeExamsByBusinessKey([created, ...previous]));
      await loadAllData();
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
    const onRecordsChanged = () => { void loadPublishedLessonTopics(bindSession(currentUser?.id ?? null), true); };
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
      setActiveTab(tab);
      setNavArg(contextFromHash());
      setMobileMenuOpen(false);
      setNavigationSequence(previous => previous + 1);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [currentUser]);

  // Làm mới dữ liệu hiển thị mỗi lần chuyển màn hình để bài/kỳ/kết quả vừa
  // tạo hiện ngay, không cần tải lại trang (F5).
  const refreshVisibleData = (tab?: string) => {
    if (!currentUser || currentUser.mustChangePassword) return;
    const binding = bindSession(currentUser.id);
    if (!isSessionCurrent(binding)) return;
    const stale = (key: string) => {
      const state = sourceStatesRef.current[key];
      if (state?.status === "loading") return false;
      return !state || state.status === "error" || Boolean(state.error) || !state.updatedAt || Date.now() - Date.parse(state.updatedAt) > 90_000;
    };
    if (["dashboard", "learning", "quiz", "quality", "admin"].includes(tab || "") && stale("publishedLessons")) void loadPublishedLessonTopics(binding);
    if (isLegacyAppsScriptAuthMode()) {
      const wanted: Record<string, string[]> = {
        dashboard: ["topics", "exams", "quizHistory", "examHistory"],
        learning: ["topics"], quiz: ["questions", "quizHistory"], exams: ["exams", "examHistory"],
        ranking: ["examHistory", "quizHistory", "rankings"], admin: ["topics", "exams", "questions", "users", "auditLogs", "examHistory"],
        quality: ["topics", "examHistory"], aitutor: [], news: [], news_detail: [], legal: []
      };
      const keys = (wanted[tab || "dashboard"] || []).filter(stale);
      if (keys.length) void runSources(pickLoaders(sourceLoaders(currentUser, binding), keys), binding);
    } else if (["dashboard", "learning", "quiz", "exams", "ranking", "admin", "quality"].includes(tab || "")) {
      void loadAllData(binding);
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
    refreshVisibleData(tab);
    if (tab === "admin") setPreviewAsLearner(false);
    setActiveTab(tab);
    setNavArg(arg || null);
    setMobileMenuOpen(false);
    setNavigationSequence(previous => previous + 1);
    const nextHash = hashWithContext(tab, arg);
    if (window.location.hash !== nextHash) window.history.pushState(null, "", nextHash);
    scrollAppToTop();
    logAnalyticsEvent("TAB_OPEN", {
      resourceType: "tab",
      resourceId: tab,
      resourceTitle: ({ dashboard: "Trang chủ", learning: "Học tập", quiz: "Ôn tập", exams: "Kiểm tra", ranking: "Hồ sơ", quality: "Khám phá", legal: "Pháp luật", news: "Tin tức", news_detail: "Tin tức", aitutor: "Hỏi AI", admin: "Quản trị" } as Record<string, string>)[tab] || "Chuyên mục",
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

  const renderSyncBanners = (compactAi = false) => {
    if (!hasSyncBanner) return null;
    if (compactAi) {
      const label = hasSeriousSyncBanner ? "Có cảnh báo đồng bộ" : pendingSync.pending > 0 ? `Đồng bộ: ${pendingSync.pending} mục chờ` : "Trạng thái đồng bộ";
      return (
        <div className="app-sync-banners-ai" aria-label="Thông báo đồng bộ thu gọn">
          <button type="button" aria-label={`${label}. ${aiSyncExpanded ? "Thu gọn" : "Xem chi tiết"}`} title={`${label} · ${aiSyncExpanded ? "Thu gọn" : "Xem"}`} className="app-sync-panel app-sync-panel--warning flex h-10 w-10 shrink-0 items-center justify-center gap-1 rounded-full px-0 text-sm font-extrabold sm:h-11 sm:w-auto sm:min-w-11 sm:px-2" onClick={() => setAiSyncExpanded(open => !open)} aria-expanded={aiSyncExpanded}>
            {hasSeriousSyncBanner ? <AlertTriangle size={18} aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
            <span className="hidden max-w-40 truncate sm:inline">{label}</span>
          </button>
          {aiSyncExpanded && (
            <div className="app-sync-banners-ai-panel" role="status" onPointerDown={() => setAiSyncInteraction(value => value + 1)} onFocusCapture={() => setAiSyncInteraction(value => value + 1)}>
              {(dataLoadError || persistenceLoadError) && <p>{[dataLoadError, persistenceLoadError].filter(Boolean).join(" ")}</p>}
              {pendingSync.pending > 0 && <p>Trên thiết bị còn {pendingSync.pending} mục chưa được máy chủ xác nhận{pendingSync.deadLetter > 0 ? ` (${pendingSync.deadLetter} mục đồng bộ chưa thành công)` : ""}; chưa tính vào điểm, tiến độ và báo cáo.</p>}
              {!isOnline && <p>Đang ngoại tuyến — bài làm mới được giữ chờ đồng bộ.</p>}
              {syncNotice && <p>{syncNotice}</p>}
              <div className="flex flex-wrap gap-2">
                {pendingSync.pending > 0 && <button type="button" className="min-h-11 font-bold underline" onClick={() => { if (currentUser) { const user = currentUser; const binding = bindSession(user.id); void flushPendingSync(user, true, binding).then(() => { if (isSessionCurrent(binding)) return hydratePersistenceData(user, undefined, binding); }); } }}>Đồng bộ lại</button>}
                {(dataLoadError || persistenceLoadError) && <button type="button" className="min-h-11 font-bold underline" onClick={() => void retryFailedSources()}>Thử lại phần chưa tải</button>}
                <button type="button" className="min-h-11 font-bold underline" onClick={() => setAiSyncExpanded(false)}>Thu gọn</button>
              </div>
            </div>
          )}
        </div>
      );
    }
    if (syncBannerCollapsed) {
      return (
        <div className="app-sync-banners app-sync-banners-collapsed" aria-label="Thông báo đồng bộ đã thu gọn">
          <button type="button" className="app-sync-panel app-sync-panel--warning min-h-11 rounded-full px-4 text-sm font-extrabold shadow" onClick={() => setSyncBannerCollapsed(false)} aria-expanded="false">
            {hasSeriousSyncBanner ? "Có cảnh báo đồng bộ · Xem" : pendingSync.pending > 0 ? `Đồng bộ: ${pendingSync.pending} mục chờ · Xem` : "Trạng thái đồng bộ · Xem"}
          </button>
        </div>
      );
    }
    return (
    <div className="app-sync-banners" aria-label="Thông báo đồng bộ">
      <div className="app-sync-panel flex items-center justify-between gap-3 px-4 py-1 text-sm font-extrabold">
        <span>Thông báo đồng bộ</span>
        <button type="button" className="min-h-11 shrink-0 font-bold underline" onClick={() => setSyncBannerCollapsed(true)} aria-expanded="true">Thu gọn</button>
      </div>
      {(dataLoadError || persistenceLoadError) && (
        <div role="alert" className="app-sync-panel app-sync-panel--warning flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
          <span>{[dataLoadError, persistenceLoadError].filter(Boolean).join(" ")}</span>
          <button type="button" className="min-h-11 shrink-0 font-bold underline" onClick={() => void retryFailedSources()}>Thử lại phần chưa tải</button>
        </div>
      )}
      {pendingSync.pending > 0 && (
        <div role="status" className="app-sync-panel app-sync-panel--info flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
          <span>Trên thiết bị còn {pendingSync.pending} mục chưa được máy chủ xác nhận{pendingSync.deadLetter > 0 ? ` (${pendingSync.deadLetter} mục đồng bộ chưa thành công, cần thử lại)` : " (đang chờ đồng bộ)"} — mục này chưa tính vào điểm, tiến độ và báo cáo; dữ liệu máy chủ đã hiển thị vẫn giữ nguyên.</span>
          <button type="button" className="min-h-11 shrink-0 font-bold underline" onClick={() => { if (currentUser) { const user = currentUser; const binding = bindSession(user.id); void flushPendingSync(user, true, binding).then(() => { if (isSessionCurrent(binding)) return hydratePersistenceData(user, undefined, binding); }); } }}>Đồng bộ lại</button>
        </div>
      )}
      {!isOnline && (
        <div role="status" className="app-sync-panel px-4 py-2 text-sm">Đang ngoại tuyến — bài làm mới sẽ được giữ chờ đồng bộ, chưa tính vào điểm/tiến độ/báo cáo.</div>
      )}
      {syncNotice && (
        <div role="alert" className="app-sync-panel app-sync-panel--danger flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm">
          <span>{syncNotice}</span>
          <button type="button" className="min-h-11 shrink-0 font-bold underline" onClick={() => setSyncNotice("")}>Đóng</button>
        </div>
      )}
    </div>
    );
  };

  // Conditionally render Authentication screen if not authenticated
  if (!currentUser || currentUser.mustChangePassword) {
    return (
      <>
        {renderSyncBanners()}
        <Auth currentUser={currentUser} onLogin={handleLogin} onRegister={handleRegister} units={units} />
      </>
    );
  }

  const isAdminRole = permissionService.isManagement(currentUser);
  if (isAdminRole && location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && new URLSearchParams(location.search).get("wp03_verify") === "1") {
    return <Suspense fallback={<RouteFallback />}><Wp03BrowserVerifier currentUser={currentUser} /></Suspense>;
  }
  if (isAdminRole && location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && new URLSearchParams(location.search).get("wp04_verify") === "1") {
    return <Suspense fallback={<RouteFallback />}><Wp04BrowserVerifier currentUser={currentUser} /></Suspense>;
  }
  if (isAdminRole && location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && new URLSearchParams(location.search).get("wp04_ai_golden") === "1") {
    return <Suspense fallback={<RouteFallback />}><Wp04AiGoldenVerifier currentUser={currentUser} /></Suspense>;
  }
  if ((isAdminRole || currentUser.role === UserRole.MEMBER)
      && location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && isVerifiedTestPreview()
      && new URLSearchParams(location.search).get("wp05_verify") === "1") {
    return <Suspense fallback={<RouteFallback />}><Wp05BrowserVerifier currentUser={currentUser} /></Suspense>;
  }
  if ((isAdminRole || currentUser.role === UserRole.MEMBER)
      && location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && isVerifiedTestPreview()
      && new URLSearchParams(location.search).get("wp06_verify") === "1") {
    return <Suspense fallback={<RouteFallback />}><Wp06BrowserVerifier currentUser={currentUser} /></Suspense>;
  }
  const wp04MobileWidth = Number(new URLSearchParams(location.search).get("wp04_mobile"));
  if (location.hostname === "deploy-preview-4--cdspct.netlify.app"
      && [320, 360, 375, 390, 414, 430, 670, 768, 1024, 1280, 1366, 1440, 1920].includes(wp04MobileWidth)) {
    return (
      <main className="min-h-dvh bg-slate-200 p-3" aria-label={`Xem trước mobile ${wp04MobileWidth}px`}>
        <p className="mx-auto mb-2 text-center text-sm font-bold" style={{ maxWidth: wp04MobileWidth }}>
          Kiểm chứng mobile {wp04MobileWidth}px (TEST)
        </p>
        <iframe title={`CDS mobile ${wp04MobileWidth}px`}
          src={`${location.pathname}#/trang-chu`}
          style={{ width: wp04MobileWidth, height: wp04MobileWidth >= 768 ? 1024 : 844, maxWidth: "100%" }}
          className="mx-auto block border border-slate-400 bg-white" />
      </main>
    );
  }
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
    { tab: "aitutor", label: "Hỏi AI", icon: MessageCircleCode },
    { tab: "quality", label: "Khám phá", icon: Target },
    ...(isAdminRole && !previewAsLearner ? [{ tab: "admin", label: "Quản trị", icon: Shield }] : [])
  ];
  const mobileNavItems = [
    { tab: "dashboard", label: "Trang chủ", icon: Home },
    { tab: "learning", label: "Học tập", icon: GraduationCap },
    { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck },
    { tab: "aitutor", label: "Hỏi AI", icon: MessageCircleCode },
    { tab: "more", label: "Thêm", icon: LayoutGrid }
  ];
  const mobileMoreItems = [
    { tab: "quiz", label: "Ôn tập", icon: FileQuestion },
    { tab: "ranking", label: "Hồ sơ", icon: UserSquare2 },
    { tab: "quality", label: "Khám phá", icon: Target }
  ];
  // Hỏi AI là mục trực tiếp; Pháp luật/Tin tức vẫn trong Khám phá.
  const breadcrumbLabels: Record<string, string> = {
    dashboard: "Trang chủ", learning: "Học tập", quiz: "Ôn tập", exams: "Kiểm tra",
    ranking: "Hồ sơ", quality: "Khám phá", legal: "Khám phá · Pháp luật",
    news: "Khám phá · Tin tức", news_detail: "Khám phá · Tin tức", aitutor: "Hỏi AI",
    admin: "Quản trị"
  };

  if (isAdminRole && activeTab === "admin" && !showAccessDenied) {
    return (<>
      {new URLSearchParams(location.search).has("wp05_capture") && <Suspense fallback={null}><Wp05CaptureStrip role={currentUser.role} /></Suspense>}
      <Suspense fallback={<RouteFallback />}>
      <AdminCommandShell
        topBanner={renderSyncBanners()}
        onPreviewLearner={() => { setPreviewAsLearner(true); setAccessDeniedTab(null); setActiveTab("dashboard"); window.history.pushState(null, "", "#/trang-chu"); }}
        currentUser={currentUser}
        topics={mergedTopics}
        progress={progress}
        questions={allQuestions}
        exams={exams}
        examLoadState={sourceStates.exams}
        onRetryExams={retryExams}
        users={users}
        units={units}
        onUpdateUserStatus={handleUpdateUserStatus}
        onCreateUser={isLegacyAppsScriptAuthMode() ? undefined : handleCreateUser}
        onResetUserPassword={isLegacyAppsScriptAuthMode() ? undefined : handleResetUserPassword}
        onChangeUserRole={handleChangeUserRole}
        onChangeUserUnit={handleChangeUserUnit}
        onAddTopic={isLegacyAppsScriptAuthMode() ? undefined : handleAddTopic}
        onUpdateTopicAssignment={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateTopicAssignment}
        onAddExam={!isLegacyAppsScriptAuthMode() || isVerifiedTestPreview() ? handleAddExam : undefined}
        onUpdateExam={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateExam}
        auditLogs={auditLogs}
        quizAttempts={quizAttempts}
        examAttempts={examAttempts}
        examAttemptsLoadError={examAttemptsLoadError}
        examAttemptsLoadState={sourceStates.examHistory}
        onRetryExamAttempts={retryFailedSources}
        onLogout={handleLogout}
      />
      </Suspense>
    </>);
  }

  return (<>
    {new URLSearchParams(location.search).has("wp05_capture") && <Suspense fallback={null}><Wp05CaptureStrip role={currentUser.role} /></Suspense>}
    <div className="w-full max-w-full min-h-dvh bg-[var(--app-color-bg)] flex items-stretch justify-center p-0 font-sans text-[var(--app-color-text-primary)]" id="app-root-shell">
      <div className="app-shell w-full h-dvh min-h-dvh bg-[var(--app-color-bg)] flex overflow-hidden relative">
        <aside className={`app-desktop-sidebar hidden lg:flex ${activeTab === "aitutor" ? "app-desktop-sidebar--ai-focus" : ""}`} aria-label="Điều hướng chính">
          <div className="app-desktop-brand">
            <div className="app-desktop-brand-mark" aria-hidden="true"><CdsLogoMark className="h-9 w-9" /></div>
            <div className="min-w-0">
              <p className="app-desktop-brand-title">BAN CHQS XÃ YÊN THẾ</p>
              <p className="app-desktop-brand-subtitle">Trung tâm Giáo dục Chính trị số</p>
            </div>
          </div>
          <nav className="app-desktop-nav">
            {desktopNavItems.map(item => {
              const Icon = item.icon;
              const activeTabGroup = ["news", "news_detail", "legal"].includes(activeTab) ? "quality" : activeTab;
              const active = activeTabGroup === item.tab;
              return (
                <button key={item.tab} type="button" onClick={() => handleNavigate(item.tab)} aria-current={active ? "page" : undefined} className={`app-desktop-nav-item ${active ? "is-active" : ""}`}>
                  <Icon size={20} aria-hidden="true" /><span className="font-semibold">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <p className="app-visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          Màn hình hiện tại: {breadcrumbLabels[activeTab] || "Trang chủ"}
        </p>
        {/* 1. TOP APP BAR */}
        <header className={`app-top-bar bg-[var(--app-color-brand-primary)] text-white px-3 py-1.5 lg:px-8 lg:py-3 items-center justify-between gap-2 shrink-0 z-40 relative ${activeTab === "aitutor" ? "hidden" : "flex"}`}>
          <div className="app-top-brand flex min-w-0 flex-1 items-center gap-2">
            {/* Vietnamese National Star Flag representation */}
            <div className="app-top-brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-white/20 bg-white/10 text-[#e8cd86] lg:hidden" aria-hidden="true">
              <CdsLogoMark className="h-8 w-8" />
            </div>
            <div className="app-top-brand-text min-w-0 lg:hidden">
              <p className="app-top-unit-title text-title font-extrabold uppercase leading-tight break-words">
                BAN CHQS XÃ YÊN THẾ
              </p>
              <AppCaption as="p" color="inverse" className="app-top-unit-subtitle mt-0.5 font-bold leading-tight break-words text-[#f3dfae]">
                Trung tâm Giáo dục Chính trị số
              </AppCaption>
            </div>
            <div className="hidden min-w-0 lg:block">
              <nav className="app-breadcrumb app-breadcrumb--on-dark" aria-label="Đường dẫn">
                {activeTab === "dashboard" ? <strong aria-current="page">Trang chủ</strong> : <>
                  <button type="button" onClick={() => handleNavigate("dashboard")} className="app-breadcrumb-link">Trang chủ</button>
                  <span aria-hidden="true" className="app-breadcrumb-separator">›</span>
                  <strong aria-current="page">{breadcrumbLabels[activeTab] || "Trang chủ"}</strong>
                </>}
              </nav>
            </div>
          </div>
          
          <div className="app-top-actions flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {/* Admin toggle if instructor */}
            {isAdminRole && !previewAsLearner && (
              <button
                type="button"
                aria-label="Khu vực quản trị"
                onClick={() => handleNavigate("admin")}
                className={`app-top-action app-on-dark-action w-11 h-11 rounded-[9px] transition shrink-0 cursor-pointer flex items-center justify-center ${activeTab === "admin" ? "is-active" : ""}`}
                title="Khu vực quản trị"
              >
                <Shield size={20} aria-hidden="true" />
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
                className="app-top-action app-on-dark-action flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[9px] transition"
              >
                <Bell size={20} aria-hidden="true" />
                {notifications.length > 0 && (
                    <span className="app-notification-count absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-[var(--app-color-brand-primary-dark)] bg-[#e3c47c] px-1 text-[11px] font-extrabold">
                    {notifications.length}
                  </span>
                )}
              </button>

              {/* Notification Overlay dropdown */}
              {showNotificationPanel && (
                <div className="absolute right-0 mt-2 w-64 max-w-[calc(100vw-20px)] app-overlay text-[var(--app-color-text-primary)] p-3 space-y-2.5 z-50">
                  <div className="flex justify-between items-center border-b pb-1">
                    <AppLabel as="span" color="muted" uppercase>Thông báo</AppLabel>
                    <button type="button" onClick={() => setShowNotificationPanel(false)} className="min-h-11 min-w-11 px-2 text-caption font-bold text-[var(--app-color-brand-primary)]">Đóng</button>
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {notifications.length > 0 ? (
                      notifications.map(notif => (
                        <div key={notif.id} className="p-2 bg-slate-50 rounded-lg border border-[var(--app-color-divider)] relative text-caption leading-relaxed">
                          <p className="font-bold text-[var(--app-color-text-primary)]">{notif.title}</p>
                          <p className="text-[var(--app-color-text-muted)] mt-0.5">{notif.message}</p>
                          <button type="button"
                            onClick={() => handleDismissNotification(notif.id)}
                            className="absolute top-0 right-0 flex min-h-11 min-w-11 items-center justify-center text-[var(--app-color-text-muted)] hover:text-[var(--app-color-danger-text)]"
                            aria-label={`Xóa thông báo: ${notif.title}`}
                            title="Xóa thông báo"
                          >
                            <X size={16} aria-hidden="true" />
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
                <p className="app-top-user-unit max-w-[190px] truncate text-xs">{units.find(unit => unit.id === currentUser.unitId)?.name || "Ban CHQS xã Yên Thế"}</p>
              </div>
            </div>
            {/* Logout Trigger */}
            <button
              type="button"
              aria-label="Đăng xuất"
              onClick={() => setShowLogoutConfirm(true)}
              className="app-top-action app-top-logout app-on-dark-action flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[9px] px-3 transition"
              title="Đăng xuất"
            >
              <LogOut size={20} aria-hidden="true" />
              <span className="hidden text-sm font-bold lg:inline">Đăng xuất</span>
            </button>
          </div>
        </header>
        {previewAsLearner && isAdminRole && activeTab !== "admin" && (
          <div role="status" className="app-preview-learner-bar flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-left text-[13px] font-semibold">
            <span className="min-w-0 truncate">Đang xem trước người học</span>
            <button type="button" onClick={() => { setPreviewAsLearner(false); setAccessDeniedTab(null); setActiveTab("admin"); window.history.pushState(null, "", "#/quan-tri"); }} className="min-h-9 shrink-0 rounded-lg border border-current px-2.5 text-[13px] font-extrabold">Về quản trị</button>
          </div>
        )}

        {activeTab !== "aitutor" && renderSyncBanners()}

        {/* 2. MAIN WORKSPACE VIEWPORT (With smooth fade transition animations) */}
        <div className={`app-main-viewport flex-1 min-h-0 min-w-0 max-w-full px-2.5 lg:px-8 select-text bg-[var(--app-color-bg)] ${activeTab === "aitutor" ? "overflow-hidden px-0 pb-0 pt-0 lg:px-4 lg:py-0" : "overflow-y-auto pb-2.5 pt-2.5 lg:py-6"}`} ref={mainViewportRef} id="app-main-viewport">
          <div
              key={activeTab}
              className={`${activeTab === "aitutor" ? "" : "motion-page-enter "}${activeTab === "aitutor" ? "mx-auto h-full min-h-0 w-full max-w-[1180px]" : "mx-auto w-full max-w-[1220px] pb-2"}`}
            >
              {showAccessDenied ? (
                <section className="pixel-surface mx-auto mt-8 max-w-xl p-6 text-center" role="alert" aria-labelledby="access-denied-title">
                  <Shield className="mx-auto text-[var(--app-color-brand-primary)]" size={36} aria-hidden="true" />
                  <h2 id="access-denied-title" className="mt-3 text-xl font-extrabold">Đồng chí không có quyền truy cập khu vực này</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--app-color-text-muted)]">Khu vực này dành cho cán bộ quản lý theo thẩm quyền.</p>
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
                      topicsLoadStates={[sourceStates.topics, sourceStates.publishedLessons]}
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
                      examHistoryLoadState={sourceStates.examHistory}
                      onRetryExamHistory={() => void retryExamHistory()}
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
                      topicsLoadState={sourceStates.publishedLessons}
                      onLoadTopics={() => loadPublishedLessonTopics(bindSession(currentUser.id), true)}
                      activeTopicArg={navArg}
                      onClearTopicArg={clearNavArg}
                      onAnalyticsEvent={logAnalyticsEvent}
                      onBack={() => handleNavigate("dashboard")}
                      syncSlot={renderSyncBanners(true)}
                    />
                  );
                }

                if (activeTab === "quality") {
                  return (
                    <><h1 className="mb-3 text-2xl font-extrabold">Khám phá</h1><section aria-label="Lối vào khám phá" className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {[
                        { label: "Tin tức và tra cứu văn bản chính sách", icon: Newspaper, go: () => handleNavigate("news") },
                        { label: "Pháp luật", icon: Scale, go: () => handleNavigate("legal") }
                      ].map(item => (
                        <button key={item.label} type="button" onClick={item.go} className="flex h-full min-h-11 min-w-0 items-start gap-3 overflow-hidden rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4 text-left hover:bg-[var(--app-color-surface-soft)] focus-visible:ring-2 focus-visible:ring-emerald-800/30">
                          <item.icon size={22} className="mt-0.5 shrink-0 text-[var(--app-color-brand-primary)]" aria-hidden="true" />
                          <span className="min-w-0 break-words text-body font-extrabold leading-snug text-[var(--app-color-text-primary)]">{item.label}</span>
                        </button>
                      ))}
                    </section><CdsV2Center currentUser={learnerUser} users={users} questions={allQuestions} topics={assignedTopics} area="learner-explore" previewAsLearner={previewAsLearner} /><PoliticalEducationQualityCenter
                      user={learnerUser}
                      users={previewAsLearner ? [] : users}
                      previewAsLearner={previewAsLearner}
                      topics={assignedTopics}
                      progress={progress}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                      exams={exams}
                      examAttemptsLoadError={examAttemptsLoadError}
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
                      examAttemptsLoadError={examAttemptsLoadError}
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
                      examLoadState={sourceStates.exams}
                      onRetryExams={retryExams}
                      users={users}
                      units={units}
                      onUpdateUserStatus={handleUpdateUserStatus}
                      onCreateUser={isLegacyAppsScriptAuthMode() ? undefined : handleCreateUser}
                      onResetUserPassword={isLegacyAppsScriptAuthMode() ? undefined : handleResetUserPassword}
                      onChangeUserRole={handleChangeUserRole}
                      onChangeUserUnit={handleChangeUserUnit}
                      onAddTopic={isLegacyAppsScriptAuthMode() ? undefined : handleAddTopic}
                      onUpdateTopicAssignment={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateTopicAssignment}
                      onAddExam={!isLegacyAppsScriptAuthMode() || isVerifiedTestPreview() ? handleAddExam : undefined}
                      onUpdateExam={isLegacyAppsScriptAuthMode() ? undefined : handleUpdateExam}
                      auditLogs={auditLogs}
                      quizAttempts={quizAttempts}
                      examAttempts={examAttempts}
                      examAttemptsLoadError={examAttemptsLoadError}
                      examAttemptsLoadState={sourceStates.examHistory}
                      onRetryExamAttempts={retryFailedSources}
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
            </div>
        </div>

        <ConfirmDialog
          open={showLogoutConfirm}
          title="Đăng xuất khỏi hệ thống?"
          description="Đồng chí cần đăng nhập lại để tiếp tục nhiệm vụ học tập."
          confirmLabel="Đăng xuất"
          cancelLabel="Ở lại"
          onCancel={() => setShowLogoutConfirm(false)}
          onConfirm={() => { setShowLogoutConfirm(false); void handleLogout(); }}
        />

        {/* 3. Điều hướng chính trên điện thoại: 5 mục, mục phụ trong Thêm. */}
        <nav className={`app-bottom-nav lg:hidden sticky bottom-0 bg-[var(--app-color-surface)] border-t border-[var(--app-color-divider)] shrink-0 z-30 pb-[env(safe-area-inset-bottom)] ${activeTab === "aitutor" ? "hidden app-bottom-nav--ai-focus" : ""}`} id="bottom-navigation-dock" aria-label="Điều hướng chính">
          <div className="app-bottom-nav-grid grid min-h-[58px] grid-cols-5 items-stretch px-0.5 py-0.5 text-center">
            {mobileNavItems.map(item => {
              const Icon = item.icon;
              const activeTabGroup = ["news", "news_detail", "legal"].includes(activeTab)
                ? "quality" : activeTab;
              const active = item.tab === "more" ? mobileMoreItems.some(more => more.tab === activeTabGroup) : activeTabGroup === item.tab;
              return (
                <button
                  key={item.tab}
                  type="button"
                  aria-label={item.label}
                  onClick={() => item.tab === "more" ? setShowMoreNav(value => !value) : (setShowMoreNav(false), handleNavigate(item.tab))}
                  aria-current={active && item.tab !== "more" ? "page" : undefined} aria-expanded={item.tab === "more" ? showMoreNav : undefined}
                  className={`motion-nav-item flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 px-0.5 cursor-pointer ${active ? "text-[var(--app-color-brand-primary)] font-extrabold" : "text-[var(--app-color-text-muted)] hover:text-[var(--app-color-text-secondary)]"}`}
                >
                  <Icon size={21} strokeWidth={active ? 2.4 : 2} className={active ? "text-[var(--app-color-brand-primary)]" : "text-[var(--app-color-text-muted)]"} aria-hidden="true" />
                  <AppCaption as="span" color={active ? "brand" : "muted"} className="app-bottom-nav-label whitespace-nowrap font-bold tracking-tight">{item.label}</AppCaption>
                </button>
              );
            })}
          </div>
          {showMoreNav && (
            <div className="app-mobile-more-sheet" role="menu" aria-label="Mục khác">
              {mobileMoreItems.map(item => { const Icon=item.icon; const active=(["news","news_detail","legal"].includes(activeTab)?"quality":activeTab)===item.tab; return (
                <button key={item.tab} type="button" role="menuitem" aria-current={active?"page":undefined} onClick={() => { setShowMoreNav(false); handleNavigate(item.tab); }} className={active?"is-active":""}>
                  <Icon size={22} strokeWidth={active?2.4:2} aria-hidden="true" /><span>{item.label}</span>
                </button>); })}
            </div>
          )}
        </nav>
        </div>
      </div>
    </div>
  </>);
}
