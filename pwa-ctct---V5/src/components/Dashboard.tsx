import React from "react";
import {
  User,
  LearningTopic,
  LearningProgress,
  Exam,
  News,
  LearningStatus,
  ExamAttempt
} from "../types";
import {
  BookOpen,
  Calendar,
  Award,
  AlertTriangle,
  ChevronRight,
  MessageSquare,
  HelpCircle,
  Star,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  Target
} from "lucide-react";
import { AppCaption, AppHeading, AppText, Badge, Button, EmptyState, SectionHeader, Skeleton } from "./ui";
import { NewsItem } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import { getNewsImageUrl } from "../utils/newsImage";
import { displayPersonName, formatPercentVi, friendlySourceName, overallLearningPercent } from "../utils/display";
import { dedupeNews, filterRelevantNews, prioritizeNews } from "../services/newsService";

interface DashboardProps {
  user: User;
  topics: LearningTopic[];
  progress: LearningProgress[];
  exams: Exam[];
  examAttempts: ExamAttempt[];
  news: News[];
  newsLoading?: boolean;
  newsLoadError?: string | null;
  onNavigate: (tab: string, arg?: any) => void;
  streak: number;
  averageScore: number;
}

export default function Dashboard({
  user,
  topics,
  progress,
  exams,
  examAttempts,
  news,
  newsLoading = false,
  newsLoadError = null,
  onNavigate,
  streak,
  averageScore
}: DashboardProps) {
  const getTopicProgress = (topicId: string) => {
    return progress.find(p => p.userId === user.id && p.topicId === topicId);
  };

  const getPriorityTask = () => {
    const activeExam = exams.find(e => {
      if ((e as Exam & { bankMode?: string }).bankMode === "mock") return false;
      if (e.status !== "active") return false;
      const submitted = examAttempts?.some(
        att => att.userId === user.id && att.examId === e.id
      );
      return !submitted;
    });

    if (activeExam) {
      return {
        type: "exam",
        title: "Kiểm tra đang diễn ra",
        description: activeExam.title,
        detail: `${activeExam.durationMinutes} phút • Hạn: ${new Date(
          activeExam.endDate
        ).toLocaleDateString("vi-VN")}`,
        actionText: "Bắt đầu kiểm tra",
        target: "exams",
        targetArg: activeExam,
        badgeColor: "bg-red-50 text-red-700 border-red-200",
        badgeText: "Đang diễn ra"
      };
    }

    const notStartedRequired = topics.find(t => {
      if (!t.required) return false;
      const prog = getTopicProgress(t.id);
      return !prog || prog.status === LearningStatus.NOT_STARTED;
    });

    if (notStartedRequired) {
      return {
        type: "topic",
        title: "Bài học bắt buộc chưa hoàn thành",
        description: notStartedRequired.title,
        detail: `${notStartedRequired.estimatedMinutes} phút${
          notStartedRequired.deadline
            ? ` • Hạn: ${new Date(notStartedRequired.deadline).toLocaleDateString("vi-VN")}`
            : ""
        }`,
        actionText: "Mở bài học",
        target: "learning",
        targetArg: notStartedRequired,
        badgeColor: "bg-amber-50 text-amber-700 border-amber-200",
        badgeText: "Cần học"
      };
    }

    const needReviewTopic = topics.find(t => {
      const prog = getTopicProgress(t.id);
      return prog?.status === LearningStatus.NEED_REVIEW;
    });

    if (needReviewTopic) {
      return {
        type: "review",
        title: "Nội dung cần ôn lại",
        description: needReviewTopic.title,
        detail: "Kết quả tự luyện cho thấy cần củng cố thêm nội dung này.",
        actionText: "Ôn lại bài",
        target: "learning",
        targetArg: needReviewTopic,
        badgeColor: "bg-orange-50 text-orange-700 border-orange-200",
        badgeText: "Cần ôn"
      };
    }

    const inProgressRequired = topics.find(t => {
      if (!t.required) return false;
      const prog = getTopicProgress(t.id);
      return prog?.status === LearningStatus.IN_PROGRESS;
    });

    if (inProgressRequired) {
      const prog = getTopicProgress(inProgressRequired.id);
      return {
        type: "topic",
        title: "Tiếp tục bài đang học",
        description: inProgressRequired.title,
        detail: `Tiến độ: ${prog?.progressPercent || 0}% • ${inProgressRequired.estimatedMinutes} phút`,
        actionText: "Mở bài học",
        target: "learning",
        targetArg: inProgressRequired,
        badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
        badgeText: "Cần học"
      };
    }

    const anyNotCompleted = topics.find(t => {
      const prog = getTopicProgress(t.id);
      return !prog || prog.status !== LearningStatus.COMPLETED;
    });

    if (anyNotCompleted) {
      return {
        type: "topic",
        title: "Bài học đề xuất",
        description: anyNotCompleted.title,
        detail: `Chuyên mục: ${anyNotCompleted.category}`,
        actionText: "Mở bài học",
        target: "learning",
        targetArg: anyNotCompleted,
        badgeColor: "bg-slate-50 text-[var(--app-color-text-secondary)] border-[var(--app-color-border)]",
        badgeText: "Đề xuất"
      };
    }

    return {
      type: "done",
      title: "Đã hoàn thành nhiệm vụ học tập",
      description: "Đồng chí đã hoàn thành các nội dung được giao.",
      detail: "Có thể tiếp tục ôn luyện hoặc trao đổi với AI Chính trị viên để mở rộng kiến thức.",
      actionText: "Trao đổi với AI Chính trị viên",
      target: "aitutor",
      targetArg: null,
      badgeColor: "bg-green-50 text-green-700 border-green-200",
      badgeText: "Hoàn thành"
    };
  };

  const priorityTask = getPriorityTask();

  const completionRate = overallLearningPercent(topics, progress, user.id);

  const requiredTopics = topics.filter(topic => topic.required);
  const completedRequired = requiredTopics.filter(topic => getTopicProgress(topic.id)?.status === LearningStatus.COMPLETED).length;
  const inProgressCount = topics.filter(topic => getTopicProgress(topic.id)?.status === LearningStatus.IN_PROGRESS).length;
  const needReviewCount = topics.filter(topic => getTopicProgress(topic.id)?.status === LearningStatus.NEED_REVIEW).length;
  const remainingRequired = Math.max(0, requiredTopics.length - completedRequired);
  const nextStepText = priorityTask.type === "exam"
    ? "Ưu tiên hoàn thành kỳ kiểm tra đang mở trước khi chuyển sang nội dung khác."
    : priorityTask.type === "review"
      ? "Ôn lại nội dung chưa vững, sau đó làm bài trắc nghiệm để kiểm chứng kết quả."
      : remainingRequired > 0
        ? `Còn ${remainingRequired} bài bắt buộc chưa hoàn thành. Hoàn thành bài ưu tiên rồi tự ôn để củng cố.`
        : "Các bài bắt buộc đã hoàn thành. Duy trì ôn luyện và theo dõi kết quả gần nhất.";

  const weakTopics = topics.filter(t => {
    const prog = getTopicProgress(t.id);
    return prog?.status === LearningStatus.NEED_REVIEW;
  });

  const uniqueNews = prioritizeNews(
    filterRelevantNews(dedupeNews(news.filter(item => item?.title) as any[])).map(item => ({
      ...item,
      imageUrl: getNewsImageUrl(item)
    }))
  );

  const latestNotices = uniqueNews
    .filter(n => n.category === "Thông báo đơn vị" || n.category === "Tin tức huấn luyện")
    .slice(0, 2);

  const dashboardNotices =
    latestNotices.length > 0 ? latestNotices : uniqueNews.slice(0, 3);

  return (
    <AppPage variant="plain" id="dashboard-tab-content">
      <AppContainer bleed>
        <AppStack gap="md" className="pb-3 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5">
      {/* Greeting */}
      <div
        className="relative overflow-hidden rounded-[14px] border border-[#d8b978]/35 bg-[linear-gradient(125deg,#641418_0%,#8f1d22_48%,#10233f_100%)] p-4 text-white shadow-[0_14px_34px_rgba(10,23,43,.16)] lg:col-span-2 lg:p-7"
        id="dashboard-banner"
      >
        <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none translate-y-4 translate-x-3">
          <BookOpen size={86} />
        </div>

        <div className="relative space-y-2">
          <div>
            <AppCaption as="span" overline className="inline-flex items-center rounded-[7px] border border-[#d8b978]/60 bg-[#10233f]/55 px-2.5 py-1 font-extrabold uppercase tracking-[0.12em] text-[#f3dfae]">
              Nhiệm vụ hôm nay
            </AppCaption>

            <AppHeading level="h2" variant="headingM" color="inverse" className="tracking-tight mt-1.5 leading-tight">
              Chào đồng chí,
            </AppHeading>

            <AppHeading level="h3" variant="headingM" className="leading-snug text-[#f3dfae] break-words">
              {displayPersonName(user.fullName)}
            </AppHeading>

            <AppCaption color="inverse" className="text-red-50 mt-1 leading-relaxed">
              {`Hôm nay là ${new Date().toLocaleDateString("vi-VN", {
                weekday: "long",
                day: "numeric",
                month: "numeric"
              })}. Hãy hoàn thành các nội dung học tập, ôn luyện và kiểm tra theo kế hoạch.`}
            </AppCaption>
          </div>

          <div className="grid grid-cols-2 gap-0 overflow-hidden rounded-[11px] border border-white/15 bg-[#0a172b]/42">
            <div className="px-4 py-3 text-left">
              <AppCaption overline className="font-extrabold uppercase tracking-[0.12em] text-[#e3c47c]">
                Tiến độ học tập
              </AppCaption>
              <p className="mt-1.5 text-2xl font-extrabold leading-none text-white">
                {formatPercentVi(completionRate)}
              </p>
            </div>

            <div className="border-l border-white/15 px-4 py-3 text-left">
              <AppCaption overline className="font-extrabold uppercase tracking-[0.12em] text-[#e3c47c]">
                Kết quả gần nhất
              </AppCaption>
              <p className="mt-1.5 text-2xl font-extrabold leading-none text-white">
                {averageScore > 0 ? averageScore.toFixed(1) : "Chưa có"}
              </p>
            </div>
          </div>

          <div className="space-y-1.5" aria-label={`Tiến độ học tập ${formatPercentVi(completionRate)}`}>
            <div className="flex items-center justify-between gap-3 text-[11px] font-bold text-red-50">
              <span>{completedRequired}/{requiredTopics.length} bài bắt buộc đã hoàn thành</span>
              <span>{remainingRequired > 0 ? `Còn ${remainingRequired} bài` : "Đã hoàn thành mục tiêu bắt buộc"}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(completionRate)}>
              <div className="h-full rounded-full bg-[#e3c47c] transition-all" style={{ width: `${Math.min(100, Math.max(0, completionRate))}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* Priority task */}
      <div className="pixel-surface space-y-3 border-t-[3px] border-t-[var(--app-color-brand-primary)] p-4 lg:p-5" id="priority-task-box">
        <div className="flex items-center justify-between gap-2">
          <AppCaption overline className="font-extrabold uppercase tracking-widest text-[var(--app-color-text-muted)]">
            Hôm nay cần làm gì?
          </AppCaption>

          <Badge className={`shrink-0 ${priorityTask.badgeColor}`}>
            {priorityTask.badgeText}
          </Badge>
        </div>

        <div className="flex items-start gap-3 rounded-[11px] border border-[var(--app-color-divider)] bg-[var(--app-color-section)] p-3.5">
          <div
            className={`p-2.5 rounded-2xl shrink-0 ${
              priorityTask.type === "exam"
                ? "bg-red-50 text-red-600"
                : priorityTask.type === "review"
                  ? "bg-orange-50 text-orange-600"
                  : "bg-red-50 text-red-700"
            }`}
          >
            {priorityTask.type === "exam" ? <Calendar size={18} /> : <BookOpen size={18} />}
          </div>

          <div className="flex-1 min-w-0 space-y-1">
            <AppCaption overline className="font-bold text-[var(--app-color-text-muted)] uppercase tracking-wide leading-snug">
              {priorityTask.title}
            </AppCaption>
            <AppText variant="body" weight="black" className="text-[var(--app-color-text-primary)] leading-snug">
              {priorityTask.description}
            </AppText>
            <AppCaption className="text-[var(--app-color-text-muted)] font-medium leading-relaxed">
              {priorityTask.detail}
            </AppCaption>
          </div>
        </div>

        <p className="flex items-start gap-2 rounded-[10px] bg-[var(--app-color-section)] px-3 py-2.5 text-xs font-semibold leading-relaxed text-[var(--app-color-text-secondary)]">
          <Target size={15} className="mt-0.5 shrink-0 text-[var(--app-color-brand-primary)]" aria-hidden="true" />
          <span><strong className="text-[var(--app-color-text-primary)]">Bước tiếp theo:</strong> {nextStepText}</span>
        </p>

        <Button
          type="button"
          onClick={() => onNavigate(priorityTask.target, priorityTask.targetArg)}
          variant={priorityTask.type === "review" ? "warning" : "primary"}
          fullWidth
          rightIcon={<ChevronRight size={18} />}
          id="btn-priority-task-action"
        >
          {priorityTask.actionText}
        </Button>
      </div>

      <section className="pixel-surface space-y-3 p-4 lg:p-5" id="learning-path" aria-labelledby="learning-path-title">
        <SectionHeader title="Lộ trình học tập" compact />
        <p id="learning-path-title" className="sr-only">Lộ trình học tập</p>
        <ol className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {[
            { label: "1. Học tài liệu", detail: inProgressCount ? `${inProgressCount} bài đang học` : `${remainingRequired} bài bắt buộc còn lại`, tab: "learning", icon: BookOpen, done: remainingRequired === 0 && requiredTopics.length > 0 },
            { label: "2. Tự ôn", detail: needReviewCount ? `${needReviewCount} nội dung cần củng cố` : "Kiểm chứng kiến thức", tab: "quiz", icon: RotateCcw, done: false },
            { label: "3. Kiểm tra", detail: exams.some(exam => exam.status === "active") ? "Có kỳ đang diễn ra" : "Theo lịch của đơn vị", tab: "exams", icon: ClipboardCheck, done: false },
            { label: "4. Xem kết quả", detail: averageScore > 0 ? `Gần nhất ${averageScore.toFixed(1)}/10` : "Chưa có kết quả", tab: "ranking", icon: Award, done: averageScore > 0 }
          ].map(step => {
            const Icon = step.icon;
            return (
              <li key={step.label}>
                <button type="button" onClick={() => onNavigate(step.tab)} className="flex min-h-[76px] w-full items-start gap-2.5 rounded-[11px] border border-[var(--app-color-border)] bg-white p-3 text-left transition hover:border-[var(--app-color-brand-brass)] hover:bg-[var(--app-color-section)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] ${step.done ? "bg-green-50 text-green-700" : "bg-[#f7e8e8] text-[var(--app-color-brand-primary)]"}`}>
                    {step.done ? <CheckCircle2 size={17} /> : <Icon size={17} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-extrabold text-[var(--app-color-text-primary)]">{step.label}</span>
                    <span className="mt-0.5 block text-[11px] font-semibold leading-snug text-[var(--app-color-text-muted)]">{step.detail}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Quick actions */}
      <div className="pixel-surface space-y-3 p-4 lg:col-span-2 lg:p-5" id="quick-actions">
        <SectionHeader title="Truy cập nhanh" compact />

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <button
            onClick={() => onNavigate("learning")}
            className="flex min-h-[64px] items-center gap-3 rounded-[11px] border border-[var(--app-color-border)] bg-white p-3 text-left transition hover:border-[var(--app-color-brand-brass)] hover:bg-[var(--app-color-section)] active:scale-[0.99]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#f7e8e8] text-[var(--app-color-brand-primary)]">
              <BookOpen size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[var(--app-color-text-primary)] truncate">Học tập</p>
              <AppCaption truncate className="text-[var(--app-color-text-muted)]">Mở tài liệu</AppCaption>
            </div>
          </button>

          <button
            onClick={() => onNavigate("quiz")}
            className="flex min-h-[64px] items-center gap-3 rounded-[11px] border border-[var(--app-color-border)] bg-white p-3 text-left transition hover:border-[var(--app-color-brand-brass)] hover:bg-[var(--app-color-section)] active:scale-[0.99]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#e8eef7] text-[var(--app-color-brand-navy)]">
              <HelpCircle size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[var(--app-color-text-primary)] truncate">Ôn trắc nghiệm</p>
              <AppCaption truncate className="text-[var(--app-color-text-muted)]">Tự luyện câu hỏi</AppCaption>
            </div>
          </button>

          <button
            onClick={() => onNavigate("exams")}
            className="flex min-h-[64px] items-center gap-3 rounded-[11px] border border-[var(--app-color-border)] bg-white p-3 text-left transition hover:border-[var(--app-color-brand-brass)] hover:bg-[var(--app-color-section)] active:scale-[0.99]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#f6ead2] text-[#7a5a16]">
              <Calendar size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[var(--app-color-text-primary)] truncate">Kiểm tra</p>
              <AppCaption truncate className="text-[var(--app-color-text-muted)]">Thi thử, kiểm tra</AppCaption>
            </div>
          </button>

          <button
            onClick={() => onNavigate("aitutor")}
            className="flex min-h-[64px] items-center gap-3 rounded-[11px] border border-[var(--app-color-border)] bg-white p-3 text-left transition hover:border-[var(--app-color-brand-brass)] hover:bg-[var(--app-color-section)] active:scale-[0.99]"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] bg-[#e8eef7] text-[var(--app-color-brand-navy)]">
              <MessageSquare size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-[var(--app-color-text-primary)] truncate">AI Chính trị viên</p>
              <AppCaption truncate className="text-[var(--app-color-text-muted)]">Hỏi, tóm tắt, giải thích</AppCaption>
            </div>
          </button>
        </div>
      </div>

      {/* Weak topics */}
      <div className="pixel-surface space-y-3 p-4 lg:p-5" id="weak-topics-box">
        <SectionHeader title="Nội dung cần củng cố" compact action={<AlertTriangle className="text-orange-500" size={16} />} />

        {weakTopics.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--app-color-text-muted)] leading-relaxed">
              Các nội dung dưới đây cần được ôn lại để nâng cao kết quả học tập.
            </p>

            {weakTopics.map(t => (
              <div
                key={t.id}
                className="p-2.5 bg-orange-50/80 rounded-2xl flex items-center justify-between gap-2 text-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-2 h-2 bg-orange-500 rounded-full shrink-0" />
                  <p className="font-bold text-[var(--app-color-text-primary)] truncate">{t.title}</p>
                </div>

                <button
                  onClick={() => onNavigate("learning", t)}
                  className="text-orange-800 text-xs font-extrabold shrink-0 flex items-center hover:underline"
                >
                  <span>Ôn lại</span>
                  <ChevronRight size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Star size={20} className="text-amber-400 fill-amber-400" />}
            title="Chưa có nội dung cần củng cố"
            description="Tiếp tục duy trì học tập và ôn luyện thường xuyên."
            className="py-3"
          />
        )}
      </div>

      {/* News */}
      <div className="pixel-surface space-y-3 p-4 lg:col-span-2 lg:p-5" id="notices-box">
        <SectionHeader
          title="Tin tức và thông báo"
          compact
          className="pb-0.5"
          action={<button
            onClick={() => onNavigate("news")}
            className="inline-flex min-h-11 items-center gap-0.5 text-xs text-red-700 font-extrabold hover:underline"
          >
            <span>Xem tất cả</span>
            <ChevronRight size={13} />
          </button>}
        />

        <div className="space-y-1.5 lg:grid lg:grid-cols-3 lg:gap-3 lg:space-y-0">
          {dashboardNotices.map(notice => (
            <NewsItem
              key={notice.id}
              title={notice.title}
              summary={notice.summary}
              category={notice.category}
              source={friendlySourceName((notice as any).source)}
              imageUrl={getNewsImageUrl(notice)}
              compact
              className="bg-slate-50 shadow-none hover:border-red-100 hover:bg-red-50/40"
              onOpen={() => onNavigate("news_detail", notice)}
            />
          ))}

          {dashboardNotices.length === 0 && newsLoading && (
            <Skeleton variant="news" />
          )}

          {dashboardNotices.length === 0 && !newsLoading && (
            <EmptyState
              variant="news"
              title={newsLoadError ? "Không thể tải tin tức" : "Hiện chưa có tin tức mới"}
              description={newsLoadError ? "Vui lòng mở chuyên mục Tin tức và thử lại." : "Tin tức mới sẽ được hiển thị tại đây."}
              action={<Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("news")}>Xem tin tức</Button>}
            />
          )}
        </div>
      </div>
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
