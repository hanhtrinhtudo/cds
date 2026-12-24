import React, { useEffect, useState } from "react";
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
  Bell,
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
import { avatarInitial, cleanExamTitle, displayPersonName, displayUnitName, formatOptionText, formatPercentVi, formatViDate, normalizePercentValue, overallLearningPercent, stripLeadingQuestionNumber } from "../utils/display";
import { applyRankingPrivacy, normalizeLeaderboardRow, selectLeaderboardScope } from "../utils/leaderboard";
import { permissionService } from "../services/permissionService";
import { scrollAppToTop } from "../utils/scroll";
import { authService } from "../services/authService";
import { resolveVillage } from "../utils/militiaCatalog";
import { isStrongPersonalPassword } from "../utils/passwordPolicy";
import { forceStatusDisplayLabel, militiaCategoryDisplayLabel } from "../services/militiaService";

type ExamOption = {
  key: string;
  bank: string;
  title: string;
  apiSource: "official" | "mock";
};

interface ResultsAndRankingProps {
  user: User;
  topics: LearningTopic[];
  progress: LearningProgress[];
  quizAttempts: QuizAttempt[];
  examAttempts: ExamAttempt[];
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
  units,
  onNavigate,
  activeReviewArg
}: ResultsAndRankingProps) {
  // Đồng bộ hiển thị hồ sơ/báo cáo: khử trùng cũ-mới ngay tại màn hình.
  topics = topics.filter((topic, index) => topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  progress = progress.filter((item, index) => progress.findIndex(x => x.id === item.id || (x.userId === item.userId && x.topicId === item.topicId)) === index);
  quizAttempts = quizAttempts.filter((item, index) => quizAttempts.findIndex(x => x.id === item.id) === index);
  examAttempts = examAttempts.filter((item, index) => examAttempts.findIndex(x => x.id === item.id) === index);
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
  const [notificationEnabled, setNotificationEnabled] = useState(true);
  const [dailyReminder, setDailyReminder] = useState(true);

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
      setPasswordError("Mật khẩu mới phải ít nhất 8 ký tự, gồm cả chữ và số, và không được là 123456.");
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
      if (options.length) setSelectedBank(previous => previous || options[0].key);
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
        const results = extractRows(resultOutcome.value);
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
  const avgQuizScore = userQuizAttempts.length > 0 ? Number((totalQuizScore / userQuizAttempts.length).toFixed(1)) : null;

  // Exams passed count
  const examsPassedCount = userExamAttempts.filter(e => e.passed).length;

  // Weak topics detection & recommendations
  const getWeakTopics = () => {
    // Topics marked as NEED_REVIEW or where quiz score < 6
    const weakList: { topic: LearningTopic; reason: string }[] = [];
    
    topics.forEach(topic => {
      const p = userProgress.find(pr => pr.topicId === topic.id);
      const quizzesForTopic = userQuizAttempts.filter(q => q.topicId === topic.id);
      const lowestScore = quizzesForTopic.length > 0 ? Math.min(...quizzesForTopic.map(q => q.score)) : null;

      if (p && p.status === LearningStatus.NEED_REVIEW) {
        weakList.push({ topic, reason: "Được đánh dấu cần nghiên cứu sâu thêm" });
      } else if (lowestScore !== null && lowestScore < 6) {
        weakList.push({ topic, reason: `Điểm trắc nghiệm thấp nhất đạt ${lowestScore}/10` });
      }
    });

    return weakList.slice(0, 2); // Show top 2 weak topics
  };

  const weakTopics = getWeakTopics();
  const latestQuizAttempt = [...userQuizAttempts].sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)))[0];
  const latestExamAttempt = [...userExamAttempts].sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)))[0];
  const nextGoal = weakTopics.length
    ? { title: "Củng cố nội dung chưa vững", detail: weakTopics[0].topic.title, action: "Ôn lại bài", tab: "learning", arg: weakTopics[0].topic }
    : completedRequired < totalRequired
      ? { title: "Hoàn thành bài bắt buộc còn lại", detail: `Đã hoàn thành ${completedRequired}/${totalRequired} bài bắt buộc.`, action: "Vào học tập", tab: "learning", arg: undefined }
      : userQuizAttempts.length === 0
        ? { title: "Làm bài tự luyện đầu tiên", detail: "Kết quả tự luyện giúp xác định nội dung cần củng cố.", action: "Bắt đầu tự luyện", tab: "quiz", arg: undefined }
        : { title: "Duy trì ôn luyện định kỳ", detail: "Xem lại câu sai gần nhất và luyện thêm để giữ vững kiến thức.", action: "Luyện trắc nghiệm", tab: "quiz", arg: undefined };

  const leaderboard = remoteLeaderboard
    .map(normalizeLeaderboardRow)
    .sort((a, b) => (a.rank - b.rank) || (b.points - a.points));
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
        <AppStack gap="md">
      
      {/* Dynamic Sub-tab selector */}
      <div className="pixel-surface-flat mx-auto flex w-full max-w-[520px] shrink-0 p-1 text-center text-sm font-semibold lg:mx-0">
        <button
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
        <button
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

      {remoteFallback && (
        <Alert
          variant="warning"
          description="Không thể cập nhật kết quả mới. Một số thông tin có thể chưa được hiển thị."
        />
      )}
     
      {subTab === "leaderboard" && (
      <div className="pixel-surface-flat space-y-2 p-3">
        <label className="block text-caption font-extrabold uppercase text-[var(--app-color-text-muted)]">Nội dung đánh giá</label>
        <select
          value={selectedBank}
          onChange={event => setSelectedBank(event.target.value)}
          className="w-full min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs"
        >
          <option value="">Tất cả kỳ kiểm tra</option>
          {examOptions.map(option => <option key={option.key} value={option.key}>{option.apiSource === "mock" ? "Thi thử — " : "Kiểm tra chính thức — "}{cleanExamTitle(option.title)}</option>)}
        </select>
        {remoteLoading && <p className="text-caption text-[var(--app-color-text-muted)]">Đang tải kết quả...</p>}
      </div>
      )}

      {subTab === "profile" ? (
        <div className="profile-desktop-grid mx-auto flex w-full max-w-[1220px] flex-col gap-3 motion-fade-in" id="profile-subtab-container">
          {remoteResults.length > 0 && (
            <div className="profile-area-results order-4 pixel-surface space-y-2 p-3 lg:p-4">
              <h3 className="text-caption font-extrabold uppercase text-[var(--app-color-text-muted)]">Kết quả của tôi</h3>
              {remoteResults.map((result, index) => (
                <div key={String(result.attemptId || result.id || index)} className="p-2.5 bg-slate-50 rounded-xl text-body-s flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-extrabold leading-snug text-[var(--app-color-text-primary)] line-clamp-2">{cleanExamTitle(result.bankTitle || result.title) || "Kỳ kiểm tra"}</p>
                    {formatViDate(result.ts || result.date || result.submittedAt) && (
                      <p className="text-caption text-[var(--app-color-text-muted)] mt-1">{formatViDate(result.ts || result.date || result.submittedAt)}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-extrabold text-red-800">{(() => { const pct = result.pct ?? result.PCT ?? result.percentAvg ?? result.percent ?? (result.total && (result.correct ?? result.score) != null ? (Number(result.correct ?? result.score) / Number(result.total)) * 100 : null); return pct === null || !Number.isFinite(Number(pct)) ? "Chưa có điểm" : formatPercentVi(normalizePercentValue(pct)); })()}</p>
                    {(result.attemptsUsed ?? result.attempts) != null && <p className="text-caption text-[var(--app-color-text-muted)]">{result.attemptsUsed ?? result.attempts} lượt</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
          {!remoteLoading && !remoteFallback && remoteResultsEmpty && (
            <EmptyState
              variant="results"
              title="Chưa có kết quả"
              description="Hiện chưa có kết quả cho nội dung đã chọn."
              className="profile-area-results order-4 bg-white"
            />
          )}
          
          {/* MD3 Profile Header card */}
          <div className="profile-area-header order-1 pixel-surface relative flex items-center gap-3 overflow-hidden p-4 lg:p-5">
            <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-br from-red-500/10 to-[var(--app-color-brand-primary)]/5 rounded-full -mr-8 -mt-8" />
            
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

          <section className="profile-area-goal order-2 pixel-surface space-y-3 border-t-[3px] border-t-[var(--app-color-brand-brass)] p-4 lg:p-5" aria-labelledby="next-goal-title">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--app-color-brand-primary)]">Mục tiêu tiếp theo</p>
                <h3 id="next-goal-title" className="mt-1 text-sm font-extrabold text-[var(--app-color-text-primary)]">{nextGoal.title}</h3>
                <p className="mt-1 text-xs font-medium leading-relaxed text-[var(--app-color-text-muted)]">{nextGoal.detail}</p>
              </div>
              <Button type="button" onClick={() => onNavigate(nextGoal.tab, nextGoal.arg)}>{nextGoal.action}</Button>
            </div>
            <div className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                <p className="font-extrabold text-[var(--app-color-text-primary)]">Tự luyện gần nhất</p>
                <p className="mt-1 text-[var(--app-color-text-muted)]">{latestQuizAttempt ? `${latestQuizAttempt.score}/10 · ${latestQuizAttempt.correctCount}/${latestQuizAttempt.totalQuestions} câu đúng` : "Chưa có lượt tự luyện."}</p>
              </div>
              <div className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                <p className="font-extrabold text-[var(--app-color-text-primary)]">Kiểm tra gần nhất</p>
                <p className="mt-1 text-[var(--app-color-text-muted)]">{latestExamAttempt ? `${latestExamAttempt.score}/10 · ${latestExamAttempt.passed ? "Đạt" : "Chưa đạt"}` : "Chưa có kết quả kiểm tra."}</p>
              </div>
            </div>
          </section>

          <section className="profile-area-progress order-3 pixel-surface p-4 lg:p-5" aria-label="Tiến độ học tập">
            <div className="flex items-center justify-between gap-3 text-sm font-semibold">
              <span>Tiến độ bài bắt buộc</span>
              <span>{totalRequired ? `${completedRequired}/${totalRequired} bài · ${formatPercentVi(reqCompletionPercent)}` : "Chưa có bài bắt buộc"}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(reqCompletionPercent)}>
              <div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, reqCompletionPercent))}%` }} />
            </div>

            <div className="mt-4 border-t border-[var(--app-color-divider)] pt-4">
              <h3 className="text-sm font-extrabold">Hồ sơ dân quân của tôi</h3>
              {(user.villageId || user.village || user.militiaCategory) ? (
                <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
                  <div className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                    <p className="text-xs font-bold uppercase text-[var(--app-color-text-muted)]">Thôn/bản</p>
                    <p className="mt-1 font-extrabold">{ownVillage?.name || user.village || "Chưa cập nhật"}</p>
                  </div>
                  <div className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                    <p className="text-xs font-bold uppercase text-[var(--app-color-text-muted)]">Đối tượng</p>
                    <p className="mt-1 font-extrabold">{militiaCategoryDisplayLabel(user.militiaCategory)}</p>
                  </div>
                  <div className="rounded-[10px] bg-[var(--app-color-section)] p-3">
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
                  {user.joinedForceAt ? `Ngày vào lực lượng: ${formatViDate(user.joinedForceAt) || user.joinedForceAt}` : ""}
                </p>
              )}
            </div>

            <details className="mt-4 rounded-[10px] border border-[var(--app-color-border)] bg-white" open={Boolean(user.mustChangePassword)}>
              <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-sm font-extrabold">Đổi mật khẩu</summary>
              <form onSubmit={handleChangePassword} className="space-y-3 border-t border-[var(--app-color-divider)] p-3">
                {user.mustChangePassword && <Alert variant="warning" description="Đồng chí đang dùng mật khẩu tạm. Hãy đổi mật khẩu cá nhân ngay." />}
                {passwordMessage && <Alert variant="success" description={passwordMessage} />}
                {passwordError && <Alert variant="danger" description={passwordError} />}
                <label className="block text-sm font-bold">Mật khẩu hiện tại
                  <input type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-white px-3" />
                </label>
                <label className="block text-sm font-bold">Mật khẩu mới
                  <input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="Ít nhất 8 ký tự, gồm chữ và số" className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-white px-3" />
                </label>
                <label className="block text-sm font-bold">Xác nhận mật khẩu mới
                  <input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-white px-3" />
                </label>
                {passwordChangedAt && <p className="text-xs text-[var(--app-color-text-muted)]">Lần đổi mật khẩu gần nhất: {formatViDate(passwordChangedAt) || passwordChangedAt}</p>}
                <Button type="submit" loading={passwordBusy}>Đổi mật khẩu</Button>
              </form>
            </details>
          </section>

          <details className="profile-area-history order-5 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)]" open={historyOpen} onToggle={event => setHistoryOpen((event.currentTarget as HTMLDetailsElement).open)}>
            <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-bold">Lịch sử, xem lại và cài đặt</summary>
            <div className="space-y-3 border-t border-[var(--app-color-divider)] p-3">
          {/* Weak Topics & Smart Recommendations Section */}
          <div className="pixel-surface space-y-2.5 p-3">
            <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider flex items-center gap-1.5 pb-1">
              <ShieldAlert size={14} className="text-red-500 shrink-0" />
              <span>Nội dung cần ôn lại</span>
            </h4>

            {weakTopics.length > 0 ? (
              <div className="space-y-2.5">
                {weakTopics.map(item => (
                  <div key={item.topic.id} className="p-2.5 bg-red-50/50 rounded-2xl text-xs space-y-2">
                    <div>
                      <p className="font-bold text-[var(--app-color-text-primary)] leading-snug">{item.topic.title}</p>
                      <p className="text-caption text-red-700 font-bold mt-0.5">{item.reason}</p>
                    </div>
                    <button
                      onClick={() => onNavigate("aitutor", item.topic)}
                      className="inline-flex items-center gap-1 text-caption font-extrabold uppercase text-[var(--app-color-brand-primary)] hover:text-[var(--app-color-brand-primary-dark)] bg-white px-2.5 py-1 rounded-full cursor-pointer"
                    >
                      <Sparkles size={10} />
                      <span>Hỏi AI</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              userQuizAttempts.length + userExamAttempts.length + completedCount > 0 ? (
                <div className="p-3 rounded-2xl bg-green-50/50 text-center text-xs space-y-2 text-green-800 font-bold">
                  <CheckCircle size={20} className="mx-auto text-green-600" />
                  <p>Chưa phát hiện nội dung cần ôn lại từ kết quả gần đây. Đồng chí tiếp tục duy trì ôn luyện thường xuyên.</p>
                </div>
              ) : (
                <div className="p-3 rounded-2xl bg-slate-50 text-center text-xs space-y-2 text-[var(--app-color-text-secondary)] font-bold">
                  <BookOpen size={20} className="mx-auto text-[var(--app-color-text-muted)]" />
                  <p>Chưa đủ dữ liệu để đánh giá. Đồng chí hoàn thành bài học hoặc bài ôn tập đầu tiên để hệ thống gợi ý nội dung cần củng cố.</p>
                </div>
              )
            )}
          </div>

          {/* Detailed Logs Accordion Card (Quiz & Official exam attempts) */}
          <div className="space-y-2.5">
            <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-widest pl-1">Lịch sử bài đã nộp</h4>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Quiz Log */}
              <div className="pixel-surface space-y-2 p-3">
                <p className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider pb-1 flex items-center gap-1.5">
                  <ClipboardList size={12} className="text-[var(--app-color-brand-primary)]" />
                  <span>Trắc nghiệm nhanh ({userQuizAttempts.length})</span>
                </p>
                {userQuizAttempts.length > 0 ? (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {userQuizAttempts.map(attempt => {
                      const topic = topics.find(t => t.id === attempt.topicId);
                      return (
                        <div key={attempt.id} className="p-2 bg-slate-50 rounded-xl text-body-s flex justify-between items-center gap-2">
                          <span className="font-bold leading-snug text-[var(--app-color-text-primary)] line-clamp-2">{topic?.title || "Ôn tập tổng hợp"}</span>
                          <span className={`px-2 py-0.5 rounded-full font-extrabold text-caption uppercase shrink-0 ${
                            attempt.score >= 6 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                          }`}>
                            {attempt.score}/10
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="py-3 text-center"><p className="text-caption text-[var(--app-color-text-muted)]">Chưa thực hiện tự luyện nào.</p><button type="button" onClick={() => onNavigate("quiz")} className="mt-1 min-h-11 px-2 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:underline">Bắt đầu tự luyện</button></div>
                )}
              </div>

              {/* Official Exam Log */}
              <div className="pixel-surface space-y-2 p-3">
                <p className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider pb-1 flex items-center gap-1.5">
                  <Calendar size={12} className="text-red-700" />
                  <span>Kiểm tra chính thức ({userExamAttempts.length})</span>
                </p>
                {userExamAttempts.length > 0 ? (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {userExamAttempts.map(attempt => (
                      <div key={attempt.id} className="p-2 bg-slate-50 rounded-xl text-body-s flex justify-between items-center gap-2">
                        <span className="font-bold text-[var(--app-color-text-primary)] truncate leading-none">Chính trị viên đợt 1</span>
                        <span className={`px-2 py-0.5 rounded-full font-extrabold text-caption uppercase shrink-0 ${
                          attempt.passed ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
                        }`}>
                          {attempt.score}/10 {attempt.passed ? "Đạt" : "Chưa đạt"}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-3 text-center"><p className="text-caption text-[var(--app-color-text-muted)]">Chưa có kết quả kiểm tra.</p><button type="button" onClick={() => onNavigate("exams")} className="mt-1 min-h-11 px-2 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:underline">Xem kỳ kiểm tra</button></div>
                )}
              </div>
            </div>
          </div>

          
          <div className="pixel-surface space-y-2.5 p-3">
            <div className="flex items-start justify-between gap-3 pb-1">
              <div>
                <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider">Xem lại bài đã nộp</h4>
                <p className="text-caption text-[var(--app-color-text-muted)] mt-1 leading-relaxed">
                  Lịch sử xem lại được lưu trên thiết bị đang sử dụng.
                </p>
              </div>
              <Button type="button" onClick={loadReviewHistory} variant="secondary" size="sm">
                Làm mới
              </Button>
            </div>

            {reviewHistory.length > 0 ? (
              <div className="space-y-3">
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {reviewHistory.map(pack => (
                    <button
                      key={pack.attemptId}
                      type="button"
                      onClick={() => {
                        setSelectedReview(pack);
                        setReviewFilter("all");
                        scrollAppToTop();
                      }}
                      className={`min-w-[172px] text-left p-2.5 rounded-2xl text-xs ${
                        selectedReview?.attemptId === pack.attemptId
                          ? "bg-red-50 text-red-900"
                          : "bg-slate-50 text-[var(--app-color-text-secondary)]"
                      }`}
                    >
                      <p className="text-caption font-extrabold uppercase text-[var(--app-color-text-muted)]">{reviewSourceLabel[pack.sourceType]}</p>
                      <p className="font-extrabold leading-snug line-clamp-2 mt-1">{pack.title}</p>
                      <p className="text-caption mt-1">Điểm {pack.score}/10 • {pack.correct}/{pack.total} đúng</p>
                      <p className="text-caption text-[var(--app-color-text-muted)] mt-1">{new Date(pack.submittedAt).toLocaleString("vi-VN")}</p>
                    </button>
                  ))}
                </div>

                {selectedReview && (
                  <div className="space-y-3">
                    <div className="p-2.5 rounded-2xl bg-slate-900 text-white">
                      <p className="text-caption font-extrabold uppercase text-yellow-300">{reviewSourceLabel[selectedReview.sourceType]}</p>
                      <h5 className="font-extrabold text-sm mt-1">{selectedReview.title}</h5>
                      <div className="grid grid-cols-4 gap-2 mt-3 text-center text-caption">
                        <div className="bg-white/10 rounded-xl p-2"><p className="font-extrabold">{selectedReview.score}/10</p><p>Điểm</p></div>
                        <div className="bg-white/10 rounded-xl p-2"><p className="font-extrabold">{selectedReview.correct}</p><p>Đúng</p></div>
                        <div className="bg-white/10 rounded-xl p-2"><p className="font-extrabold">{selectedReview.wrong}</p><p>Sai</p></div>
                        <div className="bg-white/10 rounded-xl p-2"><p className="font-extrabold">{selectedReview.skip}</p><p>Bỏ qua</p></div>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-2xl text-caption font-extrabold">
                      {[
                        ["all", "Tất cả"],
                        ["correct", "Đúng"],
                        ["wrong", "Sai"],
                        ["skipped", "Bỏ qua"]
                      ].map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setReviewFilter(key as "all" | "correct" | "wrong" | "skipped")}
                          className={`min-h-11 py-2 rounded-xl ${reviewFilter === key ? "bg-white text-red-800" : "text-[var(--app-color-text-muted)]"}`}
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
                description="Sau khi nộp bài ôn tập, Thi thử hoặc Kiểm tra chính thức, nội dung xem lại sẽ xuất hiện ở đây."
              />
            )}
          </div>

          {/* Interactive Simulated MD3 App settings & Dark mode */}
          <div className="pixel-surface space-y-3 p-3">
            <h4 className="text-caption font-extrabold text-[var(--app-color-text-muted)] uppercase tracking-wider flex items-center gap-1.5 pb-1">
              <Settings size={14} className="text-[var(--app-color-text-muted)] shrink-0" />
              <span>Cài đặt</span>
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

              {/* Notification toggle */}
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <Bell size={14} className="text-[var(--app-color-text-muted)]" />
                  <span className="font-bold text-[var(--app-color-text-secondary)]">Thông báo từ ban chỉ huy</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notificationEnabled}
                  aria-label="Thông báo từ ban chỉ huy"
                  onClick={() => setNotificationEnabled(!notificationEnabled)}
                  className="app-switch cursor-pointer"
                >
                  <div className="app-switch-thumb" />
                </button>
              </div>

              {/* Daily Reminder toggle */}
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <BookOpen size={14} className="text-[var(--app-color-text-muted)]" />
                  <span className="font-bold text-[var(--app-color-text-secondary)]">Nhắc nhở học tập hàng ngày</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={dailyReminder}
                  aria-label="Nhắc nhở học tập hằng ngày"
                  onClick={() => setDailyReminder(!dailyReminder)}
                  className="app-switch cursor-pointer"
                >
                  <div className="app-switch-thumb" />
                </button>
              </div>
            </div>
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
                <div><h3 className="text-lg font-extrabold text-[var(--app-color-text-primary)]">Xếp hạng</h3><p className="mt-1 text-[13px] text-[var(--app-color-text-muted)]">Kết quả học tập và kiểm tra.</p></div>
              </div>

              {/* Scope filter chips */}
              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl text-caption font-extrabold uppercase tracking-wide">
                <button
                  type="button"
                  aria-pressed={leaderboardScope === "overall"}
                  onClick={() => { setLeaderboardScope("overall"); scrollAppToTop(); }}
                  className={`px-2.5 py-1.5 rounded-lg cursor-pointer transition ${
                    leaderboardScope === "overall" ? "bg-white text-[var(--app-color-text-primary)]" : "text-[var(--app-color-text-muted)]"
                  }`}
                >
                  Tất cả học viên
                </button>
                <button
                  type="button"
                  aria-pressed={leaderboardScope === "unit"}
                  onClick={() => { setLeaderboardScope("unit"); scrollAppToTop(); }}
                  className={`px-2.5 py-1.5 rounded-lg cursor-pointer transition ${
                    leaderboardScope === "unit" ? "bg-white text-[var(--app-color-text-primary)]" : "text-[var(--app-color-text-muted)]"
                  }`}
                >
                  Ban CHQS xã Yên Thế
                </button>
              </div>
            </div>
          </div>

          {!isManagementViewer && !remoteLeaderboardUnsupported && visibleLeaderboard.length > 0 && (
            <p className="text-xs font-medium text-[var(--app-color-text-muted)]">
              Bảng xếp hạng hiển thị tối đa 10 vị trí đầu; họ tên học viên khác được ẩn, vị trí của đồng chí vẫn hiển thị.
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
                score={formatPercentVi(entry.points)}
                badge={entry.badge}
                completionRate={entry.completionRate}
                highlight={Boolean(entry.isSelf)}
              />
            ))}
            {!remoteLoading && remoteLeaderboardUnsupported && (
              <EmptyState
                variant="ranking"
                title="Thi thử chưa có bảng xếp hạng"
                description="Kết quả thi thử của đồng chí vẫn được ghi nhận và xem ở mục Cá nhân. Bảng xếp hạng cho nội dung thi thử này chưa được mở."
                action={(
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setSubTab("profile")}>Xem kết quả của tôi</Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Ôn trắc nghiệm</Button>
                  </div>
                )}
                className="bg-[var(--app-color-surface)]"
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
                className="bg-[var(--app-color-surface)]"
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
