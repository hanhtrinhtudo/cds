import React, { useEffect, useRef, useState } from "react";
import { User, LearningTopic, LearningProgress, QuizAttempt, ExamAttempt, LearningStatus, Unit } from "../types";
import {
  Award,
  Calendar,
  ClipboardList,
  ChevronRight,
  Star,
  ShieldAlert,
  Settings,
  Moon,
  LogOut,
  CheckCircle,
  RefreshCw,
  Sparkles,
  BookOpen
} from "lucide-react";
import { RankingEntry } from "../services/reportService";
import { examService } from "../services/examService";
import { ReviewPack, ReviewSourceType, reviewService } from "../services/reviewService";
import { Alert, Button, EmptyState } from "./ui";
import { RankingRow, ReviewAnswerCard } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import { avatarInitial, cleanExamTitle, cleanUserFacingText, displayPersonName, displayUnitName, formatOptionText, formatPercentVi, formatViDate, formatViDateTimeSaigon, formatViMonthInText, formatViPercent, formatViScore, normalizePercentValue, overallLearningPercent, stripLeadingQuestionNumber } from "../utils/display";
import { applyRankingPrivacy, normalizeLeaderboardRow, selectLeaderboardScope } from "../utils/leaderboard";
import { permissionService } from "../services/permissionService";
import { scrollAppToTop } from "../utils/scroll";
import { authService } from "../services/authService";
import { resolveVillage } from "../utils/militiaCatalog";
import { isStrongPersonalPassword } from "../utils/passwordPolicy";
import { forceStatusDisplayLabel, militiaCategoryDisplayLabel } from "../services/militiaService";
import { learnerProfileService } from "../services/learnerProfileService";
import { buildLearnerProfile, qualifiedRanking, reconcileLearnerProfile, summarizeOfficialEntries, LearnerProfile, ProfileHistoryEntry } from "../utils/learnerProfile";
import { dedupeAttempts, last30DaysWindow } from "../utils/assessment";

type ExamOption = {
  key: string;
  bank: string;
  title: string;
  apiSource: "official" | "mock";
};

// Khử trùng dòng lịch sử khi HIỂN THỊ: cùng id, hoặc cùng loại + tiêu đề +
// thời gian (đến phút) + điểm/số câu đúng thì chỉ hiện một dòng (giữ dòng
// nhiều chi tiết xem lại hơn). Dữ liệu gốc và số liệu tổng hợp không đổi.
const normalizeDisplayTitle = (value: unknown) =>
  String(value || "").trim().toLocaleLowerCase("vi").replace(/\s+/g, " ");
const displayTimeKey = (value: unknown) => {
  const time = Date.parse(String(value || ""));
  return Number.isFinite(time) ? String(Math.round(time / 60000)) : normalizeDisplayTitle(value);
};
function dedupeDisplayRows<T>(rows: T[], keysOf: (row: T) => string[], richness?: (row: T) => number): T[] {
  const kept: T[] = [];
  const indexByKey = new Map<string, number>();
  for (const row of rows || []) {
    const keys = keysOf(row).filter(Boolean);
    const duplicateIndex = keys.map(key => indexByKey.get(key)).find(index => index !== undefined);
    if (duplicateIndex === undefined) {
      keys.forEach(key => indexByKey.set(key, kept.length));
      kept.push(row);
    } else if (richness && richness(row) > richness(kept[duplicateIndex])) {
      kept[duplicateIndex] = row;
      keys.forEach(key => indexByKey.set(key, duplicateIndex));
    }
  }
  return kept;
}
const historyEntryDisplayKeys = (entry: ProfileHistoryEntry) => [
  entry.id ? `id:${entry.kind}:${entry.id}` : "",
  entry.submittedAt
    ? `biz:${entry.kind}:${normalizeDisplayTitle(entry.title)}:${normalizeDisplayTitle(entry.topicTitle)}:${displayTimeKey(entry.submittedAt)}:${entry.score ?? ""}:${entry.correct ?? ""}/${entry.total ?? ""}`
    : ""
];

interface ResultsAndRankingProps {
  user: User;
  topics: LearningTopic[];
  progress: LearningProgress[];
  quizAttempts: QuizAttempt[];
  examAttempts: ExamAttempt[];
  examAttemptsLoadError?: boolean;
  units: Unit[];
  rankingEntries: RankingEntry[];
  onNavigate: (tab: string, arg?: any) => void;
  activeReviewArg?: ReviewPack | null;
}

export default function ResultsAndRanking({
  user,
  topics,
  progress,
  quizAttempts,
  examAttempts,
  examAttemptsLoadError = false,
  units,
  onNavigate,
  activeReviewArg
}: ResultsAndRankingProps) {
  // Đồng bộ hiển thị hồ sơ/báo cáo: khử trùng cũ-mới ngay tại màn hình.
  topics = topics.filter((topic, index) => topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  progress = progress.filter((item, index) => progress.findIndex(x => x.id === item.id || (x.userId === item.userId && x.topicId === item.topicId)) === index);
  quizAttempts = quizAttempts.filter((item, index) => quizAttempts.findIndex(x => x.id === item.id) === index);
  examAttempts = dedupeAttempts(examAttempts);
  // Tabs: profile, leaderboard
  const [subTab, setSubTab] = useState<"profile" | "leaderboard">("profile");
  const [leaderboardScope, setLeaderboardScope] = useState<"overall" | "unit">("unit");
  const [examOptions, setExamOptions] = useState<ExamOption[]>([]);
  const [selectedBank, setSelectedBank] = useState("");
  const [remoteResults, setRemoteResults] = useState<any[]>([]);
  const [remoteLeaderboard, setRemoteLeaderboard] = useState<any[]>([]);
  const [remoteFallback, setRemoteFallback] = useState(false);
  const [remoteResultsEmpty, setRemoteResultsEmpty] = useState(false);
  const [remoteLeaderboardEmpty, setRemoteLeaderboardEmpty] = useState(false);
  const [remoteLeaderboardUnsupported, setRemoteLeaderboardUnsupported] = useState(false);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [reviewHistory, setReviewHistory] = useState<ReviewPack[]>([]);
  const [selectedReview, setSelectedReview] = useState<ReviewPack | null>(null);
  const [reviewFilter, setReviewFilter] = useState<"all" | "correct" | "wrong" | "skipped">("all");
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [profileRefreshNotice, setProfileRefreshNotice] = useState("");
  const [profilePartialDismissed, setProfilePartialDismissed] = useState(false);
  const [profileReload, setProfileReload] = useState(0);
  const profileLoadedForRef = useRef("");
  const [selectedEntry, setSelectedEntry] = useState<ProfileHistoryEntry | null>(null);
  
  // Interactive settings state
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem("ptkv_dark_mode") === "1"; } catch { return false; }
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark-mode", darkMode);
    try { localStorage.setItem("ptkv_dark_mode", darkMode ? "1" : "0"); } catch { /* bỏ qua */ }
  }, [darkMode]);
  const [historyOpen, setHistoryOpen] = useState(() => typeof window !== "undefined" && window.innerWidth >= 1024);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordChangedAt, setPasswordChangedAt] = useState(user.passwordChangedAt || "");

  const ownVillage = resolveVillage(user.villageId || user.village).village;
  const handleChangePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setPasswordMessage("");
    setPasswordError("");
    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("Vui lòng nhập đủ mật khẩu hiện tại, mật khẩu mới và xác nhận mật khẩu mới.");
      return;
    }
    if (!isStrongPersonalPassword(newPassword)) {
      setPasswordError("Mật khẩu mới phải ít nhất 8 ký tự, gồm cả chữ và số, và không được giữ nguyên mật khẩu tạm.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Mật khẩu mới và xác nhận mật khẩu không trùng khớp.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }
    setPasswordBusy(true);
    try {
      const result = await authService.changePassword(currentPassword, newPassword);
      setPasswordChangedAt(result.user.passwordChangedAt || new Date().toISOString());
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage(result.message || "Đã đổi mật khẩu.");
    } catch (error) {
      setPasswordError(error instanceof Error && error.message ? error.message : "Không thể đổi mật khẩu. Vui lòng thử lại.");
    } finally {
      setPasswordBusy(false);
    }
  };

  const extractRows = (payload: any): any[] => {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== "object") return [];
    const direct = [payload.items, payload.rankings, payload.leaderboard, payload.results, payload.itemsUser, payload.exams, payload.banks];
    const nested = [payload.data?.items, payload.data?.rankings, payload.data?.leaderboard, payload.data?.results, payload.data];
    const found = [...direct, ...nested].find(Array.isArray);
    return Array.isArray(found) ? found : [];
  };

  const loadReviewHistory = () => {
    const history = reviewService.getReviewHistory();
    setReviewHistory(history);
    setSelectedReview(current => current || history[0] || null);
  };

  useEffect(() => {
    loadReviewHistory();
  }, [quizAttempts.length, examAttempts.length]);

  useEffect(() => {
    if (activeReviewArg?.answers?.length) {
      setSubTab("profile");
      setSelectedReview(activeReviewArg);
      loadReviewHistory();
    }
  }, [activeReviewArg]);

  useEffect(() => {
    let active = true;
    examService.getLeaderboardExams().then(payload => {
      if (!active) return;
      const rows = extractRows(payload);
      const options = rows.map((row: any) => {
        const apiSource = row.apiSource === "mock" ? "mock" as const : "official" as const;
        const bank = String(row.bank || row.bankId || row.id || row.title || "");
        const title = cleanExamTitle(row.title || row.bankTitle) || (apiSource === "mock" ? "Kỳ thi thử" : "Kỳ kiểm tra chính thức");
        return {
          key: `${apiSource}::${bank}`,
          bank,
          title,
          apiSource
        };
      }).filter((row: ExamOption) => row.bank);
      setExamOptions(options.filter((option, index) => options.findIndex(item => item.key === option.key) === index));
      // Mặc định kỳ kiểm tra chính thức; thi thử chỉ khi người học chọn
      // rõ, tránh thẻ Kết quả hiện phần trăm thi thử như kết quả chính thức.
      if (options.length) setSelectedBank(previous => previous || (options.find(option => option.apiSource === "official") || options[0]).key);
    }).catch(error => {
      if (!active) return;
      if ((import.meta as any).env?.DEV) console.warn("[ResultsAndRanking] Không tải được danh sách kỳ thi:", error);
      setRemoteFallback(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!selectedBank && examOptions.length === 0) {
      setRemoteLoading(false);
      return () => { active = false; };
    }
    setRemoteLoading(true);
    const unitName = units.find(unit => unit.id === user.unitId)?.name || user.unitId;
    const selectedOption = examOptions.find(option => option.key === selectedBank)
      || examOptions.find(option => option.title === selectedBank || option.bank === selectedBank);
    const apiSource = selectedOption?.apiSource || "official";
    const bank = selectedOption?.bank || selectedBank;
    // Một danh sách tất cả học viên duy nhất: phạm vi đơn vị lọc từ danh sách
    // này nên "Tất cả học viên" luôn là tập cha của phạm vi đơn vị.
    // Kết quả cá nhân và xếp hạng xử lý độc lập: thi thử chưa mở xếp hạng
    // không làm mất kết quả của chính học viên.
    Promise.allSettled([
      examService.getResultSummary({ bank, user: user.fullName, unit: unitName, apiSource }),
      examService.getLeaderboard({ bank, scope: "user", limit: 100, apiSource })
    ]).then(([resultOutcome, leaderboardOutcome]) => {
      if (!active) return;
      let hadFailure = false;
      if (resultOutcome.status === "fulfilled") {
        const results = extractRows(resultOutcome.value)
          .filter((row: any) => String(row.userId || row.learnerId || "") === user.id)
          .map((row: any) => ({ ...row, apiSource }));
        setRemoteResults(results);
        setRemoteResultsEmpty(results.length === 0);
      } else {
        hadFailure = true;
        if ((import.meta as any).env?.DEV) console.warn("[ResultsAndRanking] Không tải được kết quả:", resultOutcome.reason);
        setRemoteResults([]);
        setRemoteResultsEmpty(false);
      }
      if (leaderboardOutcome.status === "fulfilled") {
        const payload = leaderboardOutcome.value;
        if (payload?.unsupported) {
          // Nguồn thi thử chưa mở bảng xếp hạng: báo rõ, không giả vờ bảng trống.
          setRemoteLeaderboard([]);
          setRemoteLeaderboardEmpty(false);
          setRemoteLeaderboardUnsupported(true);
        } else {
          const leaderboardItems = extractRows(payload);
          setRemoteLeaderboard(leaderboardItems);
          setRemoteLeaderboardEmpty(leaderboardItems.length === 0);
          setRemoteLeaderboardUnsupported(false);
        }
      } else {
        hadFailure = true;
        if ((import.meta as any).env?.DEV) console.warn("[ResultsAndRanking] Không tải được xếp hạng:", leaderboardOutcome.reason);
        setRemoteLeaderboard([]);
        setRemoteLeaderboardEmpty(false);
        setRemoteLeaderboardUnsupported(false);
      }
      setRemoteFallback(hadFailure);
    }).finally(() => active && setRemoteLoading(false));
    return () => { active = false; };
  }, [selectedBank, user.fullName, user.unitId, units, examOptions]);

  const remoteResultsKey = remoteResults.map((r: any) => [
    r?.attemptId || r?.id || "aggregate", r?.apiSource || "", r?.bankId || r?.bank || r?.bankTitle || r?.title || "",
    r?.attemptsUsed ?? r?.attempts ?? "", r?.pct ?? r?.percentAvg ?? r?.percent ?? r?.score ?? "",
    r?.ts || r?.date || r?.submittedAt || "",
  ].join(":")).sort().join("|");
  useEffect(() => {
    let active = true;
    if (profileLoadedForRef.current && profileLoadedForRef.current !== user.id) {
      profileLoadedForRef.current = "";
      setProfile(null);
    }
    setProfileLoading(true);
    setProfileError("");
    setProfileRefreshNotice("");
    setProfilePartialDismissed(false);
    // Phân biệt hai tình huống hiển thị:
    // - Chưa từng có hồ sơ/dữ liệu máy chủ để xem: timeout/lỗi là cảnh báo
    //   "chưa tải được" kèm Tải lại.
    // - Đã có hồ sơ hoặc dữ liệu máy chủ đang hiển thị: đây chỉ là cập nhật
    //   nền chưa xong/thất bại; dữ liệu đã hiện vẫn dùng được, không báo như
    //   thể toàn bộ hồ sơ chưa sẵn sàng.
    const hasVisibleServerData = profileLoadedForRef.current === user.id
      || progress.some(item => item.userId === user.id)
      || quizAttempts.some(item => item.userId === user.id)
      || examAttempts.some(item => item.userId === user.id)
      || remoteResults.length > 0;
    const reportProfileRefreshFailure = (initialMessage: string) => {
      setProfileLoading(false);
      if (hasVisibleServerData) {
        setProfileError("");
        setProfileRefreshNotice("Chưa cập nhật thêm được hồ sơ ở nền. Dữ liệu máy chủ đã hiển thị vẫn dùng được; đồng chí có thể tải lại khi cần.");
      } else {
        setProfileRefreshNotice("");
        setProfileError(initialMessage);
      }
    };
    // Không để trạng thái tải treo vô hạn khi dịch vụ hồ sơ chậm: sau 12 giây
    // kết thúc chỉ báo tải. Kết quả đến muộn vẫn được nhận và xóa thông báo.
    const timeout = window.setTimeout(() => {
      if (!active) return;
      reportProfileRefreshFailure("Chưa tải được hồ sơ từ máy chủ. Đồng chí bấm Tải lại hồ sơ.");
    }, 12000);
    learnerProfileService.load(user.id, {
      topics, progress, quizAttempts, examAttempts, remoteResults
    }).then(loaded => {
      if (!active) return;
      window.clearTimeout(timeout);
      profileLoadedForRef.current = user.id;
      setProfile(loaded);
      setProfileError("");
      setProfileRefreshNotice("");
      setProfileLoading(false);
    }).catch(() => {
      if (!active) return;
      window.clearTimeout(timeout);
      reportProfileRefreshFailure("Chưa tải được hồ sơ từ máy chủ. Đồng chí bấm Tải lại hồ sơ.");
    });
    return () => { active = false; window.clearTimeout(timeout); };
    // Tải lại khi mở hồ sơ, khi kết quả kỳ thi về, hoặc khi bấm Tải lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, profileReload, remoteResultsKey]);

  // Một nguồn số liệu duy nhất cho mọi mục trong hồ sơ.
  const unifiedProfile = reconcileLearnerProfile(profile || buildLearnerProfile({
    userId: user.id, topics, progress, quizAttempts, examAttempts,
    reviews: reviewHistory, remoteResults, source: "dang-dong-bo",
    unavailable: profileLoading ? [] : ["hồ sơ máy chủ"]
  }), {
    userId: user.id, topics, progress, quizAttempts, examAttempts, remoteResults,
  });

  const displayTasks = dedupeDisplayRows(unifiedProfile.tasks, task => [
    task.id ? `id:task:${task.id}` : "",
    `biz:task:${normalizeDisplayTitle(task.title)}:${task.status}:${task.progressPercent}:${task.remediation ? "remediation" : "regular"}:${displayTimeKey(task.completedAt || task.deadline)}`
  ]);
  const historyRichness = (entry: ProfileHistoryEntry) => entry.wrongAnswers.length + (entry.reviewAllowed ? 1 : 0);
  const displayPracticeHistory = dedupeDisplayRows(unifiedProfile.practiceHistory, historyEntryDisplayKeys, historyRichness);
  const displayMockResults = dedupeDisplayRows(unifiedProfile.mockResults, historyEntryDisplayKeys, historyRichness);
  const displayOfficialResults = dedupeDisplayRows(unifiedProfile.officialResults, historyEntryDisplayKeys, historyRichness);
  const displayReflections = dedupeDisplayRows(unifiedProfile.reflections, item => [
    item.id ? `id:reflection:${item.id}` : "",
    item.submittedAt ? `biz:reflection:${normalizeDisplayTitle(item.topicTitle)}:${displayTimeKey(item.submittedAt)}:${item.status}` : ""
  ]);
  const displayRemediation = dedupeDisplayRows(unifiedProfile.remediation, item => [
    item.id ? `id:remediation:${item.id}` : "",
    `biz:remediation:${normalizeDisplayTitle(item.title)}:${item.status}:${displayTimeKey(item.deadline)}:${normalizeDisplayTitle(item.sourceTitle)}`
  ]);
  const displayRetests = dedupeDisplayRows(unifiedProfile.retests, item => [
    item.id ? `id:retest:${item.id}` : "",
    item.submittedAt ? `biz:retest:${normalizeDisplayTitle(item.title)}:${displayTimeKey(item.submittedAt)}:${item.score ?? ""}` : ""
  ]);
  const displayRemoteResults = dedupeDisplayRows(remoteResults, (result: any) => [
    result.attemptId || result.id ? `id:remote:${result.apiSource === "mock" ? "mock" : "official"}:${result.attemptId || result.id}` : "",
    `biz:remote:${result.apiSource === "mock" ? "mock" : "official"}:${normalizeDisplayTitle(cleanExamTitle(result.bankTitle || result.title))}:${displayTimeKey(result.ts || result.date || result.submittedAt)}:${result.pct ?? result.PCT ?? result.percentAvg ?? result.percent ?? result.score ?? ""}`
  ]);
  const remoteAggregateResults = displayRemoteResults.filter((result: any) => !result.attemptId);
  const officialAggregate = remoteAggregateResults.find((result: any) => result.apiSource !== "mock");
  const mockAggregate = remoteAggregateResults.find((result: any) => result.apiSource === "mock");
  const aggregateAttempts = (result: any) => {
    const value = Number(result?.attemptsUsed ?? result?.attempts ?? result?.attemptsTotal);
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const aggregatePercent = (result: any) => {
    const value = Number(result?.pct ?? result?.PCT ?? result?.percentAvg ?? result?.percent);
    return Number.isFinite(value) ? normalizePercentValue(value) : null;
  };
  const profileHasVisibleDetail = Boolean(
    unifiedProfile.tasks.length || unifiedProfile.practiceHistory.length
    || unifiedProfile.mockResults.length || unifiedProfile.officialResults.length
    || unifiedProfile.reflections.length || unifiedProfile.remediation.length
    || displayRemoteResults.length,
  );
  const profileUnavailable = unifiedProfile.unavailable.filter(label => {
    if (label === "hồ sơ máy chủ" && profileHasVisibleDetail) return false;
    if (label === "kết quả kiểm tra" && (unifiedProfile.officialResults.length || unifiedProfile.mockResults.length || remoteAggregateResults.length)) return false;
    if (label === "nhiệm vụ học tập" && unifiedProfile.tasks.length) return false;
    if (label === "bài thu hoạch/nhận xét" && unifiedProfile.reflections.length) return false;
    if (label === "thành tích đã công bố" && unifiedProfile.achievements.length) return false;
    if (label === "lịch sử tự luyện" && unifiedProfile.practiceHistory.length) return false;
    return true;
  });
  const profilePartialVisible = profileUnavailable.length > 0;
  const displayReviewHistory = dedupeDisplayRows(reviewHistory, pack => [
    pack.attemptId ? `id:review:${pack.attemptId}` : "",
    pack.submittedAt ? `biz:review:${pack.sourceType}:${normalizeDisplayTitle(pack.title)}:${displayTimeKey(pack.submittedAt)}:${pack.score}:${pack.correct}/${pack.total}` : ""
  ]);

  // User metrics calculation
  const userProgress = progress.filter(p => p.userId === user.id);
  const userQuizAttempts = quizAttempts.filter(q => q.userId === user.id && q.status === "submitted" && Number.isFinite(q.score));
  const userExamAttempts = examAttempts.filter(e => e.userId === user.id && e.status !== "in_progress" && Number.isFinite(e.score));

  const completedCount = userProgress.filter(p => p.status === LearningStatus.COMPLETED).length;
  const inProgressCount = userProgress.filter(p => p.status === LearningStatus.IN_PROGRESS).length;
  const needReviewCount = userProgress.filter(p => p.status === LearningStatus.NEED_REVIEW).length;

  const totalRequired = topics.filter(t => t.required).length;
  const completedRequired = topics.filter(t => {
    if (!t.required) return false;
    const p = userProgress.find(pr => pr.topicId === t.id);
    return p && p.status === LearningStatus.COMPLETED;
  }).length;

  // Cùng công thức với trang chủ: trung bình % từng bài bắt buộc, bài đang học dở cũng được tính.
  const reqCompletionPercent = overallLearningPercent(topics, progress, user.id);

  // Average quiz scores
  const totalQuizScore = userQuizAttempts.reduce((acc, q) => acc + q.score, 0);
  const avgQuizScore = userQuizAttempts.length > 0 ? Math.round((totalQuizScore / userQuizAttempts.length + Number.EPSILON) * 10) / 10 : null;

  // Exams passed count
  const examsPassedCount = unifiedProfile.summary.officialPassed;
  const official30 = unifiedProfile.summary.officialLast30Days
    || summarizeOfficialEntries(unifiedProfile.officialResults, last30DaysWindow());

  // Nội dung chưa vững, lượt gần nhất và mục tiêu đều từ hồ sơ thống nhất.
  const weakTopics = unifiedProfile.weakTopics;
  const latestQuizAttempt = unifiedProfile.summary.latestPractice;
  const latestExamAttempt = unifiedProfile.summary.latestOfficial;
  const weakTopicObject = weakTopics.length ? topics.find(t => t.id === weakTopics[0].topicId) : undefined;
  const suggestion = unifiedProfile.suggestions?.[0];
  const nextGoal = suggestion
    ? { title: suggestion.title, detail: suggestion.evidence, action: "Thực hiện", tab: suggestion.action, arg: { topicId: suggestion.topicId, assignmentId: suggestion.assignmentId } }
    : weakTopics.length
    ? { title: "Củng cố nội dung chưa vững", detail: `${weakTopics[0].topicTitle} · ${weakTopics[0].evidence}`, action: weakTopicObject ? "Ôn lại bài" : "Ôn trắc nghiệm", tab: weakTopicObject ? "learning" : "quiz", arg: weakTopicObject }
    : unifiedProfile.progress.requiredTotal > 0 && unifiedProfile.progress.requiredCompleted < unifiedProfile.progress.requiredTotal
      ? { title: "Hoàn thành nhiệm vụ bắt buộc còn lại", detail: "Mở Học tập để làm bài bắt buộc tiếp theo.", action: "Vào học tập", tab: "learning", arg: undefined }
      : unifiedProfile.summary.practiceCount === 0
        ? { title: "Làm bài tự luyện đầu tiên", detail: "Kết quả tự luyện giúp xác định nội dung cần củng cố.", action: "Bắt đầu tự luyện", tab: "quiz", arg: undefined }
        : { title: "Duy trì ôn luyện định kỳ", detail: "Xem lại câu sai gần nhất và luyện thêm để giữ vững kiến thức.", action: "Luyện trắc nghiệm", tab: "quiz", arg: undefined };

  const leaderboard = qualifiedRanking(remoteLeaderboard.map(normalizeLeaderboardRow))
    .sort((a, b) => (b.points - a.points) || (b.attempts - a.attempts))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
  const myUnitName = units.find(unit => unit.id === user.unitId)?.name || user.organizationName || "";
  const scopedLeaderboard = selectLeaderboardScope(leaderboard, leaderboardScope, [
    user.unitId,
    myUnitName,
    user.organizationName
  ]);
  // Quyền riêng tư tối thiểu: học viên thấy tối đa 10 vị trí đầu đã ẩn danh
  // người khác, cộng vị trí của chính mình; vai trò quản lý xem đầy đủ.
  const isManagementViewer = permissionService.isManagement(user);
  const visibleLeaderboard = applyRankingPrivacy(scopedLeaderboard, {
    isManagement: isManagementViewer,
    selfKeys: [user.id, user.username, user.email],
    selfName: user.fullName,
    limit: 10
  });

  const reviewSourceLabel: Record<ReviewSourceType, string> = {
    practice: "Ôn trắc nghiệm",
    mock: "Thi thử",
    official: "Kiểm tra chính thức",
    learningQuiz: "Ôn tập bài học"
  };

  const filteredReviewAnswers = selectedReview?.answers.filter(answer => {
    if (reviewFilter === "correct") return answer.ok;
    if (reviewFilter === "wrong") return !answer.ok && answer.chosen >= 0;
    if (reviewFilter === "skipped") return answer.chosen < 0;
    return true;
  }) || [];

  // SVG circular progress parameters
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (reqCompletionPercent / 100) * circumference;

  return (
    <AppPage variant="plain" id="results-and-ranking-tab">
      <AppContainer bleed>
        <AppStack gap="md"><h1 className="text-2xl font-extrabold text-[var(--app-color-text-primary)]">Hồ sơ</h1>
      
      {/* Dynamic Sub-tab selector */}
      <div className="pixel-surface-flat mx-auto flex w-full max-w-[520px] shrink-0 p-1 text-center text-sm font-semibold lg:mx-0">
        <button type="button"
          aria-pressed={subTab === "profile"}
          onClick={() => { setSubTab("profile"); scrollAppToTop(); }}
          className={`flex-1 rounded-[9px] py-2.5 transition cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px] ${
            subTab === "profile" 
              ? "bg-[var(--app-color-brand-primary)] text-white" 
              : "text-[var(--app-color-text-muted)] hover:bg-slate-50"
          }`}
        >
          <Award size={14} />
          <span>Cá nhân</span>
        </button>
        <button type="button"
          aria-pressed={subTab === "leaderboard"}
          onClick={() => { setSubTab("leaderboard"); scrollAppToTop(); }}
          className={`flex-1 rounded-[9px] py-2.5 transition cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px] ${
            subTab === "leaderboard" 
              ? "bg-[var(--app-color-brand-primary)] text-white" 
              : "text-[var(--app-color-text-muted)] hover:bg-slate-50"
          }`}
        >
          <Star size={14} />
          <span>Xếp hạng</span>
        </button>
      </div>

      {subTab === "leaderboard" && remoteFallback && (
        <Alert
          variant="warning"
          description="Không thể cập nhật kết quả mới. Một số thông tin có thể chưa được hiển thị."
        />
      )}
      {subTab === "profile" && profileLoading && !profile && (
        <p role="status" className="text-sm font-semibold text-[var(--app-color-text-muted)]">{displayTasks.length || displayRemoteResults.length ? "Đang cập nhật hồ sơ…" : "Đang đồng bộ hồ sơ học tập…"}</p>
      )}
      {subTab === "profile" && !profileLoading && profileRefreshNotice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-slate-50 p-3 text-sm font-semibold text-slate-800">
          <span>{profileRefreshNotice}</span>
          <span className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={() => setProfileReload(key => key + 1)} className="min-h-11 rounded-[9px] border bg-[var(--app-color-surface)] px-3 font-extrabold">Tải lại</button>
            <button type="button" onClick={() => setProfileRefreshNotice("")} className="min-h-11 rounded-[9px] px-3 font-extrabold underline">Đóng</button>
          </span>
        </div>
      )}
      {subTab === "profile" && !profileLoading && !profileRefreshNotice && profilePartialVisible && !profilePartialDismissed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-slate-50 p-3 text-sm font-semibold text-slate-800">
          <span>Chưa cập nhật thêm được: {profileUnavailable.join(", ")}. Các mục máy chủ đã tải và đang hiển thị vẫn dùng được.</span>
          <span className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={() => setProfileReload(key => key + 1)} className="min-h-11 rounded-[9px] border bg-[var(--app-color-surface)] px-3 font-extrabold">Tải lại</button>
            <button type="button" onClick={() => setProfilePartialDismissed(true)} className="min-h-11 rounded-[9px] px-3 font-extrabold underline">Đóng</button>
          </span>
        </div>
      )}
      {subTab === "profile" && !profileLoading && !profile && !profileHasVisibleDetail && (profileError || profilePartialVisible) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-amber-50 p-3 text-sm font-semibold text-amber-950">
          <span>{profileError || `Chưa tải được: ${profileUnavailable.join(", ")}. Mục chưa tải được không có nghĩa là chưa có dữ liệu.`}</span>
          <button type="button" onClick={() => setProfileReload(key => key + 1)} className="min-h-11 rounded-[9px] border bg-[var(--app-color-surface)] px-3 font-extrabold">Tải lại hồ sơ</button>
        </div>
      )}
     
      {subTab === "leaderboard" && (
      <div className="pixel-surface-flat space-y-2 p-3">
        <label htmlFor="results-bank" className="block text-caption font-extrabold uppercase text-[var(--app-color-text-muted)]">Nội dung đánh giá</label>
        <select
          id="results-bank"
          value={selectedBank}
          onChange={event => setSelectedBank(event.target.value)}
          className="w-full min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3 text-base sm:text-sm"
        >
          <option value="">Tất cả kỳ kiểm tra</option>
          {examOptions.map(option => <option key={option.key} value={option.key}>{option.apiSource === "mock" ? "Thi thử — " : "Kiểm tra chính thức — "}{cleanExamTitle(option.title)}</option>)}
        </select>
        {remoteLoading && remoteResults.length === 0 && remoteLeaderboard.length === 0 && <p className="text-caption text-[var(--app-color-text-muted)]">Đang tải kết quả...</p>}
      </div>
      )}

      {subTab === "profile" ? (
        <div className="profile-desktop-grid mx-auto flex w-full max-w-[1220px] flex-col gap-3 motion-fade-in" id="profile-subtab-container">
          {displayRemoteResults.length > 0 && (
            <div className="profile-area-results order-4 pixel-surface space-y-2 p-3 lg:p-4">
              <h2 className="text-sm font-extrabold text-[var(--app-color-text-muted)]">{remoteAggregateResults.length && displayRemoteResults.every((result: any) => !result.attemptId) ? "Tóm tắt kỳ máy chủ đã ghi nhận" : "Kết quả của tôi"} — {displayRemoteResults[0]?.apiSource === "mock" ? "thi thử" : "kiểm tra chính thức"}</h2>
              {displayRemoteResults.map((result, index) => (
                <div key={String(result.attemptId || result.id || index)} className="p-2.5 bg-slate-50 rounded-[9px] text-body-s flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-extrabold leading-snug text-[var(--app-color-text-primary)] line-clamp-2">{result.apiSource === "mock" ? "Thi thử" : "Kiểm tra chính thức"} — {cleanExamTitle(result.bankTitle || result.title) || (result.apiSource === "mock" ? "Kỳ thi thử" : "Kỳ kiểm tra chính thức")}</p>
                    {formatViDate(result.ts || result.date || result.submittedAt) && (
                      <p className="text-caption text-[var(--app-color-text-muted)] mt-1">{formatViDate(result.ts || result.date || result.submittedAt)}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-extrabold text-[var(--app-color-brand-primary)]">{(() => { const pct = result.pct ?? result.PCT ?? result.percentAvg ?? result.percent ?? (result.total && (result.correct ?? result.score) != null ? (Number(result.correct ?? result.score) / Number(result.total)) * 100 : null); return pct === null || !Number.isFinite(Number(pct)) ? "Chưa có điểm" : formatViPercent(normalizePercentValue(pct)); })()}</p>
                    {(result.attemptsUsed ?? result.attempts) != null && <p className="text-caption text-[var(--app-color-text-muted)]">{result.attemptId ? `${result.attemptsUsed ?? result.attempts} lượt` : `Trung bình ${result.attemptsUsed ?? result.attempts} lượt đã ghi nhận`}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {!remoteLoading && !remoteFallback && remoteResultsEmpty && !profileLoading && !profilePartialVisible && !unifiedProfile.officialResults.length && !unifiedProfile.mockResults.length && !remoteAggregateResults.length && (
            <EmptyState
              variant="results"
              title="Chưa có kết quả"
              description="Hiện chưa có kết quả cho nội dung đã chọn."
              className="profile-area-results order-4 bg-[var(--app-color-surface)]"
            />
          )}
          
          {/* MD3 Profile Header card */}
          <div className="profile-area-header order-1 pixel-surface relative flex items-center gap-3 overflow-hidden p-4">

            {/* User Avatar Badge with initial letters */}
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-base font-bold text-white flex items-center justify-center shrink-0">
              {avatarInitial(displayPersonName(user.fullName))}
            </div>

            <div className="min-w-0">
              <h2 className="text-lg font-bold text-[var(--app-color-text-primary)] leading-tight">{displayPersonName(user.fullName)}</h2>
              <p className="mt-0.5 truncate text-sm text-[var(--app-color-text-muted)]">
                {displayUnitName(units.find(u => u.id === user.unitId)?.name || user.organizationName || "Ban CHQS xã Yên Thế")}
              </p>
            </div>
          </div>

          <section className="profile-area-goal order-2 pixel-surface space-y-3 border-t-[3px] border-t-[var(--app-color-brand-brass)] p-4" aria-labelledby="next-goal-title">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 id="next-goal-title" className=" text-sm font-extrabold text-[var(--app-color-text-primary)]">{cleanUserFacingText(nextGoal.title)}</h3>
                <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--app-color-text-muted)]">{cleanUserFacingText(nextGoal.detail)}</p>
              </div>
              <Button type="button" onClick={() => onNavigate(nextGoal.tab, nextGoal.arg)}>{nextGoal.action}</Button>
            </div>
            <div className="grid gap-3 border-t border-[var(--app-color-divider)] pt-3 text-xs sm:grid-cols-2">
              <div>
                <p className="font-extrabold text-[var(--app-color-text-primary)]">Tự luyện gần nhất</p>
                <p className="mt-1 text-[var(--app-color-text-muted)]">{latestQuizAttempt ? `${formatViScore(latestQuizAttempt.score)} · ${latestQuizAttempt.correct ?? "—"}/${latestQuizAttempt.total ?? "—"} câu đúng · ${formatViDate(latestQuizAttempt.submittedAt) || "chưa ghi ngày"}` : "Chưa có lượt tự luyện."}</p>
              </div>
              <div>
                <p className="font-extrabold text-[var(--app-color-text-primary)]">Kiểm tra gần nhất</p>
                <p className="mt-1 text-[var(--app-color-text-muted)]">{latestExamAttempt ? `${latestExamAttempt.title} · ${formatViScore(latestExamAttempt.score)}${latestExamAttempt.passed === null ? "" : latestExamAttempt.passed ? " · Đạt" : " · Chưa đạt"} · ${formatViDate(latestExamAttempt.submittedAt) || "chưa ghi ngày"}` : officialAggregate && aggregateAttempts(officialAggregate) > 0 ? `Máy chủ đã ghi nhận ${aggregateAttempts(officialAggregate)} lượt${aggregatePercent(officialAggregate) !== null ? ` · trung bình ${formatViPercent(aggregatePercent(officialAggregate) as number)}` : ""}; chi tiết từng lượt chưa tải được.` : profileLoading || profilePartialVisible || examAttemptsLoadError ? "Kết quả kiểm tra chính thức chưa tải được; chưa kết luận là chưa có kết quả." : "Chưa có kết quả kiểm tra chính thức."}</p>
              </div>
            </div>
            {(unifiedProfile.suggestions || []).length > 1 && (
              <div className="space-y-2">
                  {(unifiedProfile.suggestions || []).slice(1).map(item => (
                  <button key={item.id} type="button" onClick={() => onNavigate(item.action, { topicId: item.topicId, assignmentId: item.assignmentId })} className="block min-h-11 w-full rounded-[10px] bg-[var(--app-color-section)] p-3 text-left text-sm">
                    <strong>{cleanUserFacingText(item.title)}</strong><span className="block text-xs text-[var(--app-color-text-muted)]">{cleanUserFacingText(item.evidence)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="profile-area-progress order-3 pixel-surface p-4" aria-label="Tiến độ học tập">
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>Tiến độ bài bắt buộc</span>
              <span>{unifiedProfile.progress.requiredTotal ? `${unifiedProfile.progress.requiredCompleted}/${unifiedProfile.progress.requiredTotal} · ${formatPercentVi(unifiedProfile.progress.requiredPercent ?? 0)}` : "Chưa có nhiệm vụ bắt buộc"}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(unifiedProfile.progress.requiredPercent ?? 0)}>
              <div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, unifiedProfile.progress.requiredPercent ?? 0))}%` }} />
            </div>

            <div className="mt-4 border-t border-[var(--app-color-divider)] pt-4">
              <h3 className="text-sm font-extrabold">Hồ sơ dân quân của tôi</h3>
              {(user.villageId || user.village || user.militiaCategory) ? (
                <div className="mt-2 grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-bold uppercase text-[var(--app-color-text-muted)]">Thôn/bản</p>
                    <p className="mt-1 font-extrabold">{ownVillage?.name || user.village || "Chưa cập nhật"}</p>
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase text-[var(--app-color-text-muted)]">Đối tượng</p>
                    <p className="mt-1 font-extrabold">{militiaCategoryDisplayLabel(user.militiaCategory)}</p>
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase text-[var(--app-color-text-muted)]">Trạng thái lực lượng</p>
                    <p className="mt-1 font-extrabold">{forceStatusDisplayLabel(user.forceStatus)}</p>
                  </div>
                </div>
              ) : (
                <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Chưa cập nhật thôn/bản và đối tượng dân quân. Liên hệ Ban CHQS xã Yên Thế nếu thông tin chưa đúng.</p>
              )}
              {(user.position || user.joinedForceAt) && (
                <p className="mt-2 text-sm text-[var(--app-color-text-muted)]">
                  {user.position ? `Chức vụ/biên chế: ${user.position}` : ""}
                  {user.position && user.joinedForceAt ? " · " : ""}
                  {user.joinedForceAt ? `Ngày vào lực lượng: ${formatViDate(user.joinedForceAt) || "chưa ghi"}` : ""}
                </p>
              )}
            </div>


          </section>


          <section className="order-3 pixel-surface space-y-3 p-4" aria-label="Nhiệm vụ học tập">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold">Nhiệm vụ học tập</h3>
              
            </div>
            {displayTasks.length ? (
              <div className="space-y-2">
                {displayTasks.slice(0, 8).map(task => (
                  <div key={task.id || task.title} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--app-color-section)] p-3 text-sm">
                    <div className="min-w-0">
                      <p className="font-bold leading-snug">{cleanUserFacingText(task.title)}</p>
                      <p className="mt-0.5 text-xs text-[var(--app-color-text-muted)]">
                        {task.required ? "Bắt buộc" : "Tự chọn"}{task.remediation ? " · Ôn tập củng cố" : ""}
                        {task.deadline ? ` · Hạn ${formatViDate(task.deadline) || "chưa ghi"}` : ""}
                        {task.completedAt ? ` · Hoàn thành ${formatViDate(task.completedAt) || ""}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--app-color-surface)] px-2.5 py-1 text-xs font-extrabold">{task.statusLabel} · {formatViPercent(task.progressPercent, 0)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[var(--app-color-text-muted)]">{profileLoading && !profile ? "Nhiệm vụ sẽ hiển thị khi đồng bộ xong." : "Chưa có nhiệm vụ học tập được giao."}</p>
            )}
            <div className="grid gap-3 border-t border-[var(--app-color-divider)] pt-3 text-center text-xs sm:grid-cols-3">
              <div><p className="text-base font-extrabold">{unifiedProfile.summary.practiceCount}</p><p>Tự luyện{unifiedProfile.summary.practiceAverage !== null ? ` · TB ${formatViScore(unifiedProfile.summary.practiceAverage)}` : ""}</p></div>
              <div><p className="text-base font-extrabold">{examAttemptsLoadError && !unifiedProfile.summary.mockCount ? "—" : unifiedProfile.summary.mockCount}</p><p>Thi thử{!unifiedProfile.summary.mockCount && mockAggregate && aggregateAttempts(mockAggregate) > 0 ? ` · máy chủ ghi nhận ${aggregateAttempts(mockAggregate)} lượt, chi tiết chưa tải được` : examAttemptsLoadError && !unifiedProfile.summary.mockCount ? " · chưa tải được" : unifiedProfile.summary.mockAverage !== null && unifiedProfile.summary.mockAverage !== undefined ? ` · TB ${formatViScore(unifiedProfile.summary.mockAverage)}` : ""}</p></div>
              <div><p className="text-base font-extrabold">{examAttemptsLoadError && !unifiedProfile.summary.officialCount ? "—" : unifiedProfile.summary.officialCount}</p><p>Kiểm tra chính thức{!unifiedProfile.summary.officialCount && officialAggregate && aggregateAttempts(officialAggregate) > 0 ? ` · máy chủ ghi nhận ${aggregateAttempts(officialAggregate)} lượt${aggregatePercent(officialAggregate) !== null ? `, trung bình ${formatViPercent(aggregatePercent(officialAggregate) as number)}` : ""}; chi tiết chưa tải được` : examAttemptsLoadError && !unifiedProfile.summary.officialCount ? " · chưa tải được (lỗi tải, không phải 0 lượt)" : ` · 30 ngày: ${official30.count} lượt${official30.average !== null ? ` · TB ${formatViScore(official30.average)}` : ""}${official30.passRate !== null ? ` · đạt ${formatViPercent(official30.passRate)}` : ""}`}</p></div>
            </div>
          </section>

          <section className="order-4 pixel-surface space-y-3 p-4" aria-label="Điểm danh học tập trung">
            <h3 className="text-sm font-extrabold">Điểm danh học tập trung</h3>
            {unifiedProfile.attendance?.unavailable
              ? <p className="text-sm text-amber-900">Chưa tải được dữ liệu điểm danh; đây là lỗi tải, không phải 0 buổi.</p>
              : <p className="text-sm">Có mặt {unifiedProfile.attendance?.present ?? 0}/{unifiedProfile.attendance?.total ?? 0} buổi{unifiedProfile.attendance?.rate !== null && unifiedProfile.attendance?.rate !== undefined ? ` (${formatViPercent(unifiedProfile.attendance.rate)})` : ""} · Vắng {unifiedProfile.attendance?.absent ?? 0} · Có phép {unifiedProfile.attendance?.excused ?? 0} · Học bù chưa hoàn thành {unifiedProfile.attendance?.makeupPending ?? 0}</p>}
          </section>

          {displayReflections.length > 0 && <section className="order-4 pixel-surface space-y-3 p-4" aria-label="Bài thu hoạch và nhận xét">
            <h3 className="text-sm font-extrabold">Bài thu hoạch và nhận xét</h3>
            {displayReflections.length ? displayReflections.slice(0, 5).map(item => (
              <article key={item.id} className="rounded-[10px] bg-[var(--app-color-section)] p-3 text-sm">
                <p className="font-bold">{cleanUserFacingText(item.topicTitle)}{item.topicVersion ? ` · Phiên bản ${item.topicVersion}` : ""}</p>
                <p className="mt-0.5 text-xs text-[var(--app-color-text-muted)]">{cleanUserFacingText(item.statusLabel)}{item.submittedAt ? ` · ${formatViDate(item.submittedAt) || ""}` : ""}</p>
                {item.content && <p className="mt-2 leading-relaxed">{cleanUserFacingText(item.content)}</p>}
                {item.commitment && <p className="mt-1 leading-relaxed"><strong>Cam kết vận dụng:</strong> {cleanUserFacingText(item.commitment)}</p>}
                {item.instructorComment
                  ? <p className="mt-2 rounded-[8px] bg-[var(--app-color-surface)] p-2.5"><strong>Nhận xét của cán bộ:</strong> {cleanUserFacingText(item.instructorComment)}{item.commentedAt ? ` (${formatViDate(item.commentedAt) || ""})` : ""}</p>
                  : <p className="mt-2 text-xs text-[var(--app-color-text-muted)]">Chưa có nhận xét của cán bộ.</p>}
              </article>
            )) : null}
          </section>}

          {(displayRemediation.length > 0 || displayRetests.length > 0) && <section className="order-4 pixel-surface space-y-3 p-4" aria-label="Ôn tập củng cố và kiểm tra lại">
            <h3 className="text-sm font-extrabold">Ôn tập củng cố và kiểm tra lại</h3>
            {displayRemediation.length || displayRetests.length ? (
              <div className="space-y-2 text-sm">
                {displayRemediation.map(item => (
                  <div key={item.id || item.title} className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                    <p className="font-bold">{cleanUserFacingText(item.title)}</p>
                    <p className="mt-0.5 text-xs text-[var(--app-color-text-muted)]">{cleanUserFacingText(item.statusLabel)}{item.beforeScore !== null && item.beforeScore !== undefined ? ` · Trước ${formatViScore(item.beforeScore)}` : ""}{item.afterScore !== null && item.afterScore !== undefined ? ` · Kiểm tra lại ${formatViScore(item.afterScore)}${item.delta !== null && item.delta !== undefined ? ` (${item.delta >= 0 ? "+" : ""}${formatViScore(item.delta, 0)})` : ""}` : ""}{item.deadline ? ` · Hạn ${formatViDate(item.deadline) || "chưa ghi"}` : ""}{item.sourceTitle ? ` · ${cleanUserFacingText(item.sourceTitle)}` : ""}</p>
                  </div>
                ))}
                {displayRetests.map(item => (
                  <div key={item.id} className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                    <p className="font-bold">Kiểm tra lại: {cleanUserFacingText(item.title)}</p>
                    <p className="mt-0.5 text-xs text-[var(--app-color-text-muted)]">
                      {item.score !== null ? formatViScore(item.score) : "Chưa có điểm"}{item.submittedAt ? ` · ${formatViDate(item.submittedAt) || ""}` : ""}
                      {item.delta !== null ? ` · Thay đổi ${item.delta >= 0 ? "+" : ""}${formatViScore(item.delta, 0)} điểm so với lượt gốc` : ` · ${cleanUserFacingText(item.note)}`}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </section>}

          {unifiedProfile.achievements.length > 0 && <section className="order-4 pixel-surface space-y-3 p-4" aria-label="Thành tích đã công bố">
            <h3 className="text-sm font-extrabold">Thành tích đã công bố</h3>
            {unifiedProfile.achievements.length ? unifiedProfile.achievements.map(item => (
              <div key={item.id || item.title} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--app-color-section)] p-3 text-sm">
                <div><p className="font-bold">{cleanUserFacingText(item.title)}</p>
                  <p className="mt-0.5 text-xs text-[var(--app-color-text-muted)]">{item.period ? `Kỳ ${formatViMonthInText(item.period).replace(/^tháng /, "")} · ` : ""}{item.statusLabel}{item.confirmedAt ? ` · Xác nhận ${formatViDate(item.confirmedAt) || ""}` : ""}</p></div>
                <Award size={18} className="text-[var(--app-color-brand-primary)]" aria-hidden="true" />
              </div>
            )) : <p className="text-sm text-[var(--app-color-text-muted)]">Chưa có thành tích đã biểu dương/công bố.</p>}
          </section>}


          <section className="order-5 pixel-surface space-y-3 p-4" aria-label="Tài khoản và mật khẩu">
            <h3 className="text-sm font-extrabold">Tài khoản và mật khẩu</h3>
            <p className="text-sm text-[var(--app-color-text-muted)]">
              Tài khoản: <strong className="text-[var(--app-color-text-primary)]">{user.username || user.email || "Chưa cập nhật"}</strong>
              {user.mustChangePassword ? " · Đang dùng mật khẩu tạm, cần đổi ngay." : " · Mật khẩu cá nhân đã được thiết lập."}
            </p>
          <div className="space-y-3 border-t border-[var(--app-color-divider)] pt-3">
            <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider flex items-center gap-1.5 pb-1">
              <Settings size={14} className="text-[var(--app-color-text-muted)] shrink-0" />
              <span>Cài đặt hiển thị</span>
            </h4>

            <div className="space-y-3">
              {/* Dark mode toggle */}
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <Moon size={14} className="text-[var(--app-color-text-muted)]" />
                  <span className="font-bold text-[var(--app-color-text-secondary)]">Chế độ hiển thị tối</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={darkMode}
                  aria-label="Chế độ hiển thị tối"
                  onClick={() => setDarkMode(!darkMode)}
                  className="app-switch cursor-pointer"
                >
                  <div className="app-switch-thumb" />
                </button>
              </div>

            </div>
          </div>
            <details className="mt-4 rounded-[10px] border border-[var(--app-color-border)] bg-white" open={Boolean(user.mustChangePassword)}>
              <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-sm font-extrabold">Đổi mật khẩu</summary>
              <form onSubmit={handleChangePassword} className="space-y-3 border-t border-[var(--app-color-divider)] p-3">
                {user.mustChangePassword && <Alert variant="warning" description="Đồng chí đang dùng mật khẩu tạm. Hãy đổi mật khẩu cá nhân ngay." />}
                {passwordMessage && <Alert variant="success" description={passwordMessage} />}
                {passwordError && <Alert variant="danger" description={passwordError} />}
                <label className="block text-sm font-bold">Mật khẩu hiện tại
                  <input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3" />
                </label>
                <label className="block text-sm font-bold">Mật khẩu mới
                  <input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="Ít nhất 8 ký tự, gồm chữ và số" className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3" />
                </label>
                <label className="block text-sm font-bold">Xác nhận mật khẩu mới
                  <input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3" />
                </label>
                {passwordChangedAt && <p className="text-xs text-[var(--app-color-text-muted)]">Lần đổi mật khẩu gần nhất: {formatViDate(passwordChangedAt) || "chưa ghi"}</p>}
                <Button type="submit" loading={passwordBusy}>Đổi mật khẩu</Button>
              </form>
            </details>
          </section>

          <details className="profile-area-history order-5 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)]" open={historyOpen} onToggle={event => setHistoryOpen((event.currentTarget as HTMLDetailsElement).open)}>
            <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold">Lịch sử kết quả</summary>
            <div className="space-y-3 border-t border-[var(--app-color-divider)] p-3">
          <div className="pixel-surface space-y-2.5 p-3">
            <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider flex items-center gap-1.5 pb-1">
              <ShieldAlert size={14} className="text-[var(--app-color-brand-primary)] shrink-0" />
              <span>Nội dung cần ôn lại</span>
            </h4>
            {weakTopics.length > 0 ? (
              <div className="space-y-2.5">
                {weakTopics.map(item => {
                  const topicObject = topics.find(t => t.id === item.topicId);
                  const wrongAnswers = [...displayPracticeHistory, ...displayOfficialResults]
                    .flatMap(entry => entry.wrongAnswers)
                    .filter(w => !w.topicTitle || w.topicTitle === item.topicTitle).slice(0, 5);
                  return (
                  <div key={item.topicId || item.topicTitle} className="p-2.5 bg-[var(--brand-warm)]/50 rounded-[10px] text-xs space-y-2">
                    <div>
                      <p className="font-bold text-[var(--app-color-text-primary)] leading-snug">{item.topicTitle}</p>
                      <p className="text-caption text-red-700 font-bold mt-0.5">{item.evidence}{item.accuracyPercent !== null ? ` (${formatViPercent(item.accuracyPercent)})` : ""}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {topicObject && <button type="button" onClick={() => onNavigate("learning", topicObject)} className="min-h-11 rounded-full bg-white px-3 text-caption font-extrabold text-[var(--app-color-brand-primary)]">Ôn lại bài</button>}
                      <button type="button"
                        onClick={() => onNavigate("aitutor", {
                          title: item.topicTitle, topicId: item.topicId, topicTitle: item.topicTitle,
                          versionLabel: topicObject?.version, source: topicObject?.references?.[0],
                          wrongAnswers
                        })}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full bg-white px-3 text-caption font-extrabold text-[var(--app-color-brand-primary)]">
                        <Sparkles size={10} /><span>Hỏi AI về câu sai</span>
                      </button>
                    </div>
                  </div>);
                })}
              </div>
            ) : (
              unifiedProfile.summary.practiceCount + unifiedProfile.summary.officialCount > 0 ? (
                <div className="p-3 rounded-[10px] bg-green-50/50 text-center text-xs space-y-2 text-green-800 font-bold">
                  <CheckCircle size={20} className="mx-auto text-green-600" />
                  <p>Chưa phát hiện nội dung cần ôn lại từ kết quả đã ghi nhận. Đồng chí tiếp tục duy trì ôn luyện thường xuyên.</p>
                </div>
              ) : (
                <div className="p-3 rounded-[10px] bg-slate-50 text-center text-xs space-y-2 text-[var(--app-color-text-secondary)] font-bold">
                  <BookOpen size={20} className="mx-auto text-[var(--app-color-text-muted)]" />
                  <p>Chưa đủ dữ liệu để xác định nội dung cần củng cố. Đồng chí hoàn thành bài học hoặc bài ôn tập đầu tiên.</p>
                </div>
              )
            )}
          </div>

          <div className="space-y-2.5">
            <h4 className="text-sm font-extrabold">Theo loại kết quả</h4>
            {([
              { label: "Tự luyện", entries: displayPracticeHistory, empty: "Chưa thực hiện tự luyện nào.", action: () => onNavigate("quiz"), actionLabel: "Bắt đầu tự luyện" },
              { label: "Thi thử", entries: displayMockResults, empty: mockAggregate && aggregateAttempts(mockAggregate) > 0 ? "Máy chủ đã ghi nhận kết quả thi thử; chi tiết từng lượt chưa tải được." : profileLoading || profilePartialVisible || examAttemptsLoadError ? "Kết quả thi thử chưa tải được; chưa kết luận là chưa có kết quả." : "Chưa có kết quả thi thử.", action: () => onNavigate("exams"), actionLabel: "Xem kỳ thi thử" },
              { label: "Kiểm tra chính thức", entries: displayOfficialResults, empty: officialAggregate && aggregateAttempts(officialAggregate) > 0 ? "Máy chủ đã ghi nhận kết quả kiểm tra chính thức; chi tiết từng lượt chưa tải được." : profileLoading || profilePartialVisible || examAttemptsLoadError ? "Kết quả kiểm tra chính thức chưa tải được; chưa kết luận là chưa có kết quả." : "Chưa có kết quả kiểm tra chính thức.", action: () => onNavigate("exams"), actionLabel: "Xem kỳ kiểm tra" }
            ]).map(group => (
              <div key={group.label} className="pixel-surface space-y-2 p-3">
                <p className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider">
                  {group.label} ({group.entries.length})
                </p>
                {group.entries.length ? (
                  <div className="space-y-2">
                    {group.entries.slice(0, 10).map((entry, entryIndex, shown) => {
                      // Hai lượt thật cùng ngày/điểm phải phân biệt được:
                      // hiện giờ nộp; trùng cả phút thì thêm số lượt.
                      const signature = (e: ProfileHistoryEntry) => `${e.title}|${e.typeLabel}|${displayTimeKey(e.submittedAt)}|${e.correct ?? ""}/${e.total ?? ""}|${e.score ?? ""}`;
                      const sameMinute = shown.filter(e => signature(e) === signature(entry));
                      const turnLabel = sameMinute.length > 1 ? ` · Lượt ${sameMinute.indexOf(entry) + 1}` : "";
                      const when = entry.submittedAt
                        ? (/[T ]\d{1,2}:\d{2}/.test(entry.submittedAt) ? formatViDateTimeSaigon(entry.submittedAt, "chưa ghi ngày") : formatViDate(entry.submittedAt) || "chưa ghi ngày")
                        : "chưa ghi ngày";
                      return (
                      <button key={`${entry.kind}:${entry.id}`} type="button"
                        onClick={() => setSelectedEntry(selectedEntry?.id === entry.id ? null : entry)}
                        className="flex w-full min-h-11 items-center justify-between gap-3 rounded-[9px] bg-slate-50 p-2.5 text-left text-body-s">
                        <span className="min-w-0">
                          <span className="block font-bold leading-snug text-[var(--app-color-text-primary)]">{entry.title}</span>
                          <span className="mt-0.5 block text-caption text-[var(--app-color-text-muted)]">
                            {entry.typeLabel}{entry.topicTitle && entry.topicTitle !== entry.title ? ` · ${entry.topicTitle}` : ""}
                            {` · ${when}${turnLabel}`}
                            {entry.correct !== null && entry.total !== null ? ` · ${entry.correct}/${entry.total} câu đúng` : ""}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-caption font-extrabold ${entry.score !== null && entry.score >= 6 ? "bg-green-100 text-green-800" : "bg-red-100 text-[var(--app-color-brand-primary)]"}`}>
                          {entry.score !== null ? formatViScore(entry.score) : "Chưa có điểm"}{entry.passed === null ? "" : entry.passed ? " · Đạt" : " · Chưa đạt"}
                        </span>
                      </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-2 text-center">
                    <p className="text-caption text-[var(--app-color-text-muted)]">{group.empty}</p>
                    <button type="button" onClick={group.action} className="mt-1 min-h-11 px-2 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:underline">{group.actionLabel}</button>
                  </div>
                )}
              </div>
            ))}
            {selectedEntry && (
              <div className="pixel-surface space-y-2 p-3" aria-label="Chi tiết bài đã chọn">
                <p className="text-sm font-extrabold">{selectedEntry.title} · {selectedEntry.typeLabel} · {formatViScore(selectedEntry.score)}</p>
                <p className="text-xs text-[var(--app-color-text-muted)]">
                  {selectedEntry.submittedAt ? formatViDate(selectedEntry.submittedAt) : "Chưa ghi ngày"}
                  {selectedEntry.correct !== null ? ` · Đúng ${selectedEntry.correct}` : ""}
                  {selectedEntry.wrong !== null ? ` · Sai ${selectedEntry.wrong}` : ""}
                  {selectedEntry.skip !== null ? ` · Bỏ qua ${selectedEntry.skip}` : ""}
                  {selectedEntry.total !== null ? ` · Tổng ${selectedEntry.total} câu` : ""}
                </p>
                {!selectedEntry.reviewAllowed
                  ? <p className="text-sm font-semibold">{selectedEntry.reviewNote || "Kỳ này chưa mở xem đáp án."}</p>
                  : selectedEntry.wrongAnswers.length
                    ? selectedEntry.wrongAnswers.map((answer, index) => (
                        <div key={index} className="rounded-[10px] bg-[var(--app-color-section)] p-3 text-sm">
                          <p className="font-bold">{stripLeadingQuestionNumber(answer.questionText)}</p>
                          <p className="mt-1">Đã chọn: {answer.chosenText || "Chưa chọn"}</p>
                          <p>Đáp án đúng: {answer.correctText || "Chưa ghi"}</p>
                          {answer.explanation && <p className="mt-1 text-[var(--app-color-text-muted)]">Giải thích: {answer.explanation}</p>}
                          {answer.topicTitle && <p className="mt-1 text-xs text-[var(--app-color-text-muted)]">Chuyên đề: {answer.topicTitle}</p>}
                        </div>
                      ))
                    : <p className="text-sm text-[var(--app-color-text-muted)]">Không có câu sai được ghi nhận trong lượt này, hoặc chi tiết đáp án chưa được đồng bộ.</p>}
                {selectedEntry.reviewAllowed && selectedEntry.wrongAnswers.length > 0 && (
                  <button type="button" onClick={() => onNavigate("aitutor", {
                    title: selectedEntry.title, topicTitle: selectedEntry.topicTitle || selectedEntry.title,
                    wrongAnswers: selectedEntry.wrongAnswers
                  })} className="min-h-11 rounded-[9px] bg-[var(--app-color-brand-primary)] px-3 text-sm font-extrabold text-white">
                    Hỏi AI về câu sai
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="pixel-surface space-y-2.5 p-3">
            <div className="flex items-start justify-between gap-3 pb-1">
              <div>
                <h4 className="text-sm font-extrabold">Xem lại chi tiết</h4>
              </div>
              <Button type="button" onClick={loadReviewHistory} variant="secondary" size="sm">
                Làm mới
              </Button>
            </div>

            {displayReviewHistory.length > 0 ? (
              <div className="space-y-3">
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {displayReviewHistory.map(pack => (
                    <button
                      key={pack.attemptId}
                      type="button"
                      onClick={() => {
                        setSelectedReview(pack);
                        setReviewFilter("all");
                        scrollAppToTop();
                      }}
                      className={`min-w-[172px] text-left p-2.5 rounded-[10px] text-xs ${
                        selectedReview?.attemptId === pack.attemptId
                          ? "bg-[var(--brand-warm)] text-[var(--app-color-brand-primary-dark)]"
                          : "bg-slate-50 text-[var(--app-color-text-secondary)]"
                      }`}
                    >
                      <p className="text-caption font-extrabold uppercase text-[var(--app-color-text-muted)]">{reviewSourceLabel[pack.sourceType]}</p>
                      <p className="font-extrabold leading-snug line-clamp-2 mt-1">{pack.title}</p>
                      <p className="text-caption mt-1">Điểm {formatViScore(pack.score)} • {pack.correct}/{pack.total} đúng</p>
                      <p className="text-caption text-[var(--app-color-text-muted)] mt-1">{formatViDate(pack.submittedAt) || "Chưa ghi thời gian"}</p>
                    </button>
                  ))}
                </div>

                {selectedReview && (
                  <div className="space-y-3">
                    <div className="p-2.5 rounded-[10px] bg-slate-900 text-white">
                      <p className="text-caption font-extrabold uppercase text-yellow-300">{reviewSourceLabel[selectedReview.sourceType]}</p>
                      <h5 className="font-extrabold text-sm mt-1">{selectedReview.title}</h5>
                      <div className="grid grid-cols-4 gap-2 mt-3 text-center text-caption">
                        <div className="bg-white/10 rounded-[9px] p-2"><p className="font-extrabold">{formatViScore(selectedReview.score)}</p><p>Điểm</p></div>
                        <div className="bg-white/10 rounded-[9px] p-2"><p className="font-extrabold">{selectedReview.correct}</p><p>Đúng</p></div>
                        <div className="bg-white/10 rounded-[9px] p-2"><p className="font-extrabold">{selectedReview.wrong}</p><p>Sai</p></div>
                        <div className="bg-white/10 rounded-[9px] p-2"><p className="font-extrabold">{selectedReview.skip}</p><p>Bỏ qua</p></div>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1 bg-[var(--app-color-surface-soft)] p-1 rounded-[10px] text-caption font-extrabold" role="group" aria-label="Lọc câu trả lời">
                      {[
                        ["all", "Tất cả câu"],
                        ["correct", "Đúng"],
                        ["wrong", "Sai"],
                        ["skipped", "Bỏ qua"]
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          aria-pressed={reviewFilter === key}
                          onClick={() => setReviewFilter(key as "all" | "correct" | "wrong" | "skipped")}
                          className={`min-h-11 py-2 rounded-[9px] ${reviewFilter === key ? "bg-white text-[var(--app-color-brand-primary)]" : "text-[var(--app-color-text-muted)]"}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                      {filteredReviewAnswers.map(answer => (
                        <ReviewAnswerCard
                          key={`${selectedReview.attemptId}-${answer.no}`}
                          index={answer.no}
                          question={stripLeadingQuestionNumber(answer.qtext)}
                          selectedAnswer={answer.chosen >= 0 ? formatOptionText(answer.chosenText, answer.chosen) : "Chưa chọn"}
                          correctAnswer={formatOptionText(answer.correctText, answer.correctIndex)}
                          explanation={answer.explain}
                          isCorrect={answer.ok}
                          isSkipped={answer.chosen < 0}
                          topic={answer.topic}
                          sourceType={reviewSourceLabel[selectedReview.sourceType]}
                        />
                      ))}
                      {filteredReviewAnswers.length === 0 && (
                        <p className="text-center text-caption text-[var(--app-color-text-muted)] py-4">Hiện chưa có câu hỏi phù hợp với bộ lọc.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <EmptyState
                variant="results"
                title="Chưa có bài xem lại"
                
              />
            )}
          </div>

            </div>
          </details>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[1220px] space-y-3 motion-fade-in" id="leaderboard-subtab-container">
          
          {/* Header & Leaderboard scale scope switcher */}
          <div className="pixel-surface space-y-2.5 p-3">
            <div className="flex items-center justify-between">
              <div>
              </div>

              {/* Scope filter chips */}
              <div className="flex gap-1 bg-[var(--app-color-surface-soft)] p-1 rounded-[9px] text-caption font-extrabold">
                <button
                  type="button"
                  aria-pressed={leaderboardScope === "overall"}
                  onClick={() => { setLeaderboardScope("overall"); scrollAppToTop(); }}
                  className={`min-h-11 px-3 py-1.5 rounded-lg cursor-pointer transition ${leaderboardScope === "overall" ? "app-selected-option" : "app-unselected-option"}`}
                >
                  Tất cả học viên
                </button>
                <button
                  type="button"
                  aria-pressed={leaderboardScope === "unit"}
                  onClick={() => { setLeaderboardScope("unit"); scrollAppToTop(); }}
                  className={`min-h-11 px-3 py-1.5 rounded-lg cursor-pointer transition ${leaderboardScope === "unit" ? "app-selected-option" : "app-unselected-option"}`}
                >
                  Ban CHQS xã Yên Thế
                </button>
              </div>
            </div>
          </div>

          {!isManagementViewer && !remoteLeaderboardUnsupported && visibleLeaderboard.length > 0 && (
            <p className="text-xs font-medium text-[var(--app-color-text-muted)]">
              Bảng xếp hạng hiển thị tối đa 10 vị trí đầu; họ tên học viên khác được ẩn. Vị trí của đồng chí chỉ hiển thị khi đã có kết quả đủ điều kiện.
            </p>
          )}

          {/* Leaderboard mobile scroll list */}
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 lg:gap-3">
            {visibleLeaderboard.map((entry) => (
              <RankingRow
                key={`${entry.rank}-${entry.userId}`}
                rank={entry.rank}
                fullName={entry.fullName}
                unit={entry.unitName}
                score={formatViPercent(entry.points)}
                badge={entry.badge}
                completionRate={entry.completionRate}
                highlight={Boolean(entry.isSelf)}
              />
            ))}
            {!remoteLoading && remoteLeaderboardUnsupported && (
              <EmptyState
                variant="ranking"
                title="Thi thử chưa có bảng xếp hạng"
                description="Kết quả thi thử xem ở mục Cá nhân."
                action={(
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setSubTab("profile")}>Xem kết quả của tôi</Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Ôn trắc nghiệm</Button>
                  </div>
                )}
                className="app-empty-state--grid bg-[var(--app-color-surface)]"
              />
            )}
            {!remoteLoading && !remoteLeaderboardUnsupported && visibleLeaderboard.length === 0 && (
              <EmptyState
                variant="ranking"
                title={leaderboardScope === "unit" ? "Đơn vị chưa có kết quả xếp hạng" : "Chưa có kết quả xếp hạng"}
                description={remoteFallback
                  ? "Chưa cập nhật được dữ liệu xếp hạng. Đồng chí thử lại sau hoặc tiếp tục học tập, ôn luyện."
                  : leaderboardScope === "unit"
                    ? "Chưa có kết quả trong kỳ/nội dung đang chọn. Đồng chí có thể xem tất cả học viên hoặc tham gia kiểm tra khi kỳ được mở."
                    : "Chưa có kết quả trong kỳ/nội dung đang chọn. Bảng xếp hạng sẽ xuất hiện sau khi có bài nộp được ghi nhận."}
                action={(
                  <div className="flex flex-wrap justify-center gap-2">
                    {leaderboardScope === "unit" && <Button type="button" variant="secondary" size="sm" onClick={() => setLeaderboardScope("overall")}>Xem tất cả học viên</Button>}
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("exams")}>Xem kỳ kiểm tra</Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Ôn trắc nghiệm</Button>
                  </div>
                )}
                className="app-empty-state--grid bg-[var(--app-color-surface)]"
              />
            )}
          </div>

        </div>
      )}

        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
