import React, { useEffect, useState } from "react";
import {
  User,
  LearningTopic,
  LearningProgress,
  Exam,
  News,
  LearningStatus,
  ExamAttempt
} from "../types";
import { BookOpen, ChevronRight, ClipboardCheck, HelpCircle, Target } from "lucide-react";
import { Button, Skeleton } from "./ui";
import { NewsItem } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import { getNewsImageUrl } from "../utils/newsImage";
import { displayPersonName, formatPercentVi, formatViDateTime, friendlySourceName, overallLearningPercent } from "../utils/display";
import { dedupeNews, filterRelevantNews } from "../services/newsService";
import { sortNewsByPublishedAtDesc } from "../utils/newsRelevance";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";
import { learningService } from "../services/learningService";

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
  averageScore: number | null;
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
  // Panel "cần ôn lại + tin mới" do trạng thái này điều khiển: đóng ngay
  // trước khi đổi route để không còn mở phủ lên màn hình đích/khi quay lại.
  const [morePanelOpen, setMorePanelOpen] = useState(false);
  const [myAssignments, setMyAssignments] = useState<any[]>([]);
  const [assignmentsError, setAssignmentsError] = useState(false);
  const [assignmentsLoading, setAssignmentsLoading] = useState(true);
  useEffect(()=>{let active=true;setAssignmentsLoading(true);
    learningService.getMyAssignments().then((x:any)=>{if(!active)return;const items=Array.isArray(x)?x:x?.items||[];
      const seen=new Set<string>();setMyAssignments(items.filter((a:any)=>{const k=String(a.id||`${a.topicId}-${a.deadline||""}`);if(seen.has(k))return false;seen.add(k);return true;}));setAssignmentsError(false);})
    .catch(()=>{if(active)setAssignmentsError(true);}).finally(()=>{if(active)setAssignmentsLoading(false);});
    return ()=>{active=false;};},[user.id, topics.length]);
  const navigate = (tab: string, arg?: any) => {
    setMorePanelOpen(false);
    onNavigate(tab, arg);
  };

  const getTopicProgress = (topicId: string) => {
    return progress.find(p => p.userId === user.id && p.topicId === topicId);
  };

  const uniqueTopics = topics.filter((topic, index) => topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  const audienceSortedTopics = sortByAudiencePriority(uniqueTopics, topic =>
    classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective)
  );

  const getPriorityTask = () => {
    const activeExam = exams.find(e => {
      if ((e as Exam & { bankMode?: string }).bankMode === "mock") return false;
      if (e.status !== "active") return false;
      const submitted = examAttempts?.some(
        att => att.userId === user.id && (att.examId === e.id || att.examId === (e as any).bankId)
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

    const notStartedRequired = audienceSortedTopics.find(t => {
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

    const needReviewTopic = audienceSortedTopics.find(t => {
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

    const inProgressRequired = audienceSortedTopics.find(t => {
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
        detail: `${typeof prog?.progressPercent === "number" ? `Tiến độ: ${prog.progressPercent}% • ` : ""}${inProgressRequired.estimatedMinutes} phút`,
        actionText: "Mở bài học",
        target: "learning",
        targetArg: inProgressRequired,
        badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
        badgeText: "Cần học"
      };
    }

    const anyNotCompleted = audienceSortedTopics.find(t => {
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
      detail: "Có thể tiếp tục ôn luyện hoặc trao đổi với AI Chính trị viên.",
      actionText: "Trao đổi với AI Chính trị viên",
      target: "aitutor",
      targetArg: null,
      badgeColor: "bg-green-50 text-green-700 border-green-200",
      badgeText: "Hoàn thành"
    };
  };

  const priorityTask = getPriorityTask();

  const completionRate = overallLearningPercent(uniqueTopics, progress, user.id);

  const requiredTopics = uniqueTopics.filter(topic => topic.required);
  const completedRequired = requiredTopics.filter(topic => getTopicProgress(topic.id)?.status === LearningStatus.COMPLETED).length;
  const remainingRequired = Math.max(0, requiredTopics.length - completedRequired);

  const weakTopics = uniqueTopics.filter(t => {
    const prog = getTopicProgress(t.id);
    return prog?.status === LearningStatus.NEED_REVIEW;
  });

  const overdueTopics = requiredTopics.filter(topic =>
    topic.deadline && new Date(topic.deadline).getTime() < Date.now() &&
    getTopicProgress(topic.id)?.status !== LearningStatus.COMPLETED
  );
  const dueSoonTopics = requiredTopics.filter(topic => {
    if (!topic.deadline) return false;
    const diff = new Date(topic.deadline).getTime() - Date.now();
    return diff >= 0 && diff <= 7 * 24 * 60 * 60 * 1000 &&
      getTopicProgress(topic.id)?.status !== LearningStatus.COMPLETED;
  });

  const uniqueNews = sortNewsByPublishedAtDesc(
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
        <AppStack gap="md" className="mx-auto max-w-[1220px] pb-4">
          <header className="pt-1 lg:pt-2">
            <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">
              {new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "numeric" })}
            </p>
            <h2 className="mt-1 text-[22px] font-bold leading-tight text-[var(--app-color-text-primary)] lg:text-2xl">
              Chào đồng chí {displayPersonName(user.fullName)}
            </h2>
            <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Nắm vững nội dung, liên hệ thực tiễn, hoàn thành nhiệm vụ</p>
          </header>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.92fr)] lg:items-stretch lg:gap-4">
          <figure className="dashboard-identity-banner order-1 lg:order-2" aria-hidden="true">
            <img
              src="/images/political-education-digital.webp"
              srcSet="/images/political-education-digital-mobile.webp 900w, /images/political-education-digital.webp 1600w"
              sizes="(max-width: 1023px) 100vw, 560px"
              alt=""
              loading="lazy"
            />
          </figure>

          <section className="pixel-surface order-2 grid gap-5 p-4 sm:p-5 lg:order-1 lg:items-center lg:p-6" id="priority-task-box" aria-labelledby="today-task-title">
            <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--app-color-brand-primary)]">Nhiệm vụ hôm nay</p>
            <h3 id="today-task-title" className="mt-2 text-lg font-bold leading-snug text-[var(--app-color-text-primary)] lg:text-xl">
              {priorityTask.description}
            </h3>
            {priorityTask.detail && (
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--app-color-text-muted)]">{priorityTask.detail}</p>
            )}
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 text-sm font-semibold text-[var(--app-color-text-secondary)]">
                <span>Tiến độ bài bắt buộc</span>
                <span>{completedRequired}/{requiredTopics.length} bài · {formatPercentVi(completionRate)}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(completionRate)} aria-label={`Tiến độ bài bắt buộc ${formatPercentVi(completionRate)}`}>
                <div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, completionRate))}%` }} />
              </div>
            </div>
            <Button
              type="button"
              onClick={() => navigate(priorityTask.target, priorityTask.targetArg)}
              variant="primary"
              rightIcon={<ChevronRight size={17} />}
              id="btn-priority-task-action"
              className="mt-4 min-h-11 w-full px-5 text-[15px] sm:w-auto"
            >
              {priorityTask.type === "exam" ? "Bắt đầu kiểm tra" : priorityTask.type === "done" ? "Hỏi AI" : "Tiếp tục học"}
            </Button>
            </div>
            <aside className="grid grid-cols-3 gap-2 rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 lg:p-4" aria-label="Tổng quan học tập">
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Bài còn lại</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{remainingRequired}</p></div>
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Đã hoàn thành</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{completedRequired}/{requiredTopics.length}</p></div>
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Điểm trung bình</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{averageScore === null ? "Chưa có" : averageScore.toFixed(1)}</p></div>
            </aside>
          </section>
          </div>

          <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:gap-3" id="quick-actions" aria-label="Lối tắt chính">
            {[
              { tab: "learning", label: "Học tập", icon: BookOpen },
              { tab: "quality", label: "Chất lượng", icon: Target },
              { tab: "quiz", label: "Luyện tập", icon: HelpCircle },
              { tab: "exams", label: "Kiểm tra", icon: ClipboardCheck }
            ].map(action => {
              const Icon = action.icon;
              const isQuality = action.tab === "quality";
              return (
                <button key={action.tab} type="button" onClick={() => navigate(action.tab)} className={`flex min-h-12 items-center justify-center gap-2 rounded-[10px] border px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] ${isQuality ? "border-[var(--app-color-brand-primary)] bg-[#f7e8e8] text-[var(--app-color-brand-primary-dark)] hover:bg-[#f3dddd]" : "border-[var(--app-color-border)] bg-[var(--app-color-surface)] text-[var(--app-color-text-primary)] hover:border-[var(--app-color-brand-primary)]"}`}>
                  <Icon size={18} className="text-[var(--app-color-brand-primary)]" aria-hidden="true" />
                  {action.label}
                </button>
              );
            })}
          </nav>

{(assignmentsLoading || assignmentsError || myAssignments.length > 0) && (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4">
              <h3 className="text-sm font-extrabold">Nhiệm vụ học tập được giao</h3>
              {assignmentsLoading && <p className="mt-2 text-sm text-[var(--app-color-text-muted)]" role="status">Đang tải nhiệm vụ…</p>}
              {!assignmentsLoading && assignmentsError && <p className="mt-2 text-sm font-semibold text-amber-900" role="alert">Chưa tải được nhiệm vụ được giao. Đây là lỗi tải, không phải chưa có nhiệm vụ; bài bắt buộc vẫn hiển thị ở nhiệm vụ hôm nay.</p>}
              <div className="mt-2 space-y-2">{myAssignments.map(a => {
                const topic = uniqueTopics.find(t => t.id === a.topicId);
                const title = a.topicTitle || topic?.title || "Bài học được giao";
                const statusLabel = ({not_started:"Chưa bắt đầu",in_progress:"Đang thực hiện",completed:"Đã hoàn thành",overdue:"Quá hạn",exempt:"Được miễn",deferred:"Được hoãn",equivalent:"Hoàn thành tương đương"} as any)[a.participantStatus] || "Chưa xác định";
                return (<div key={a.id} className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
                  <strong>{a.remediation ? "Ôn tập củng cố: " : ""}{title}</strong> · {a.required ? "Bắt buộc" : "Tự học"} · {statusLabel}
                  {a.deadline ? ` · Hạn ${new Date(a.deadline).toLocaleDateString("vi-VN")}` : ""}
                  {typeof a.progressPercent === "number" ? ` · Tiến độ ${a.progressPercent}%` : ""}
                  {a.decisionReason ? ` · Căn cứ: ${a.decisionReason}` : ""}
                  <div className="mt-2"><Button type="button" size="sm" onClick={() => navigate(a.remediation ? "quiz" : "learning", topic || a.topicId)}>{a.participantStatus === "completed" || a.participantStatus === "equivalent" ? "Xem lại bài học" : a.remediation ? "Ôn tập củng cố ngay" : "Tiếp tục học"}</Button></div>
                </div>);
              })}</div>
            </section>
          )}
          {(overdueTopics.length > 0 || dueSoonTopics.length > 0) && (
            <section className="rounded-[12px] border border-amber-200 bg-amber-50 p-4" aria-labelledby="learning-reminders-title">
              <h3 id="learning-reminders-title" className="text-sm font-extrabold text-amber-950">Nhắc nhiệm vụ học tập</h3>
              <div className="mt-2 space-y-2">
                {overdueTopics.map(topic => (
                  <button key={topic.id} type="button" onClick={() => navigate("learning", topic)} className="block min-h-11 w-full rounded-[10px] bg-white/80 p-3 text-left text-sm text-amber-950">
                    <strong>Quá hạn:</strong> {topic.title} · Hạn {new Date(topic.deadline as string).toLocaleDateString("vi-VN")}
                  </button>
                ))}
                {dueSoonTopics.map(topic => (
                  <button key={topic.id} type="button" onClick={() => navigate("learning", topic)} className="block min-h-11 w-full rounded-[10px] bg-white/80 p-3 text-left text-sm text-amber-950">
                    <strong>Sắp đến hạn:</strong> {topic.title} · Hạn {new Date(topic.deadline as string).toLocaleDateString("vi-VN")}
                  </button>
                ))}
              </div>
            </section>
          )}

          {(weakTopics.length > 0 || dashboardNotices.length > 0 || newsLoading || newsLoadError) && (
            <details
              className="group rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)]"
              open={morePanelOpen}
              onToggle={event => setMorePanelOpen(event.currentTarget.open)}
            >
              <summary
                className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-bold text-[var(--app-color-text-primary)] [&::-webkit-details-marker]:hidden"
                aria-expanded={morePanelOpen}
                aria-controls="dashboard-more-panel"
              >
                <span className="min-w-0">
                  <span className="block">Cần ôn lại và tin mới</span>
                  <span className="mt-0.5 block text-[13px] font-semibold text-[var(--app-color-text-muted)]">
                    {[
                      weakTopics.length > 0 ? `${weakTopics.length} bài cần ôn lại` : "",
                      dashboardNotices.length > 0 ? `${dashboardNotices.length} tin mới nhất` : newsLoading ? "Đang tải tin" : newsLoadError ? "Chưa tải được tin" : ""
                    ].filter(Boolean).join(" · ")}
                  </span>
                </span>
                <ChevronRight size={18} className="shrink-0 transition group-open:rotate-90" aria-hidden="true" />
              </summary>
              <div id="dashboard-more-panel" className="space-y-5 border-t border-[var(--app-color-divider)] px-4 py-4">
                {weakTopics.length > 0 && (
                  <section aria-labelledby="weak-topics-title">
                    <h3 id="weak-topics-title" className="text-sm font-extrabold">Cần ôn lại</h3>
                    <div className="mt-2 divide-y divide-[var(--app-color-divider)]">
                      {weakTopics.map(topic => (
                        <button key={topic.id} type="button" onClick={() => navigate("learning", topic)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm font-semibold">
                          <span className="line-clamp-2">{topic.title}</span>
                          <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                <section aria-labelledby="dashboard-news-title">
                  <div className="flex items-center justify-between gap-3">
                    <h3 id="dashboard-news-title" className="text-sm font-extrabold">Tin mới</h3>
                    <button type="button" onClick={() => navigate("news")} className="min-h-11 px-2 text-sm font-bold text-[var(--app-color-brand-primary)] hover:underline">Tất cả tin</button>
                  </div>
                  <div className="mt-1 space-y-1">
                    {dashboardNotices.slice(0, 2).map(notice => (
                      <NewsItem
                        key={notice.id}
                        title={notice.title}
                        summary={notice.summary}
                        category={notice.category}
                        source={friendlySourceName((notice as any).source)}
                        publishedAt={formatViDateTime(notice.publishedAt)}
                        imageUrl={getNewsImageUrl(notice)}
                        compact
                        className="shadow-none"
                        onOpen={() => navigate("news_detail", notice)}
                      />
                    ))}
                    {dashboardNotices.length === 0 && newsLoading && <Skeleton variant="news" />}
                    {dashboardNotices.length === 0 && !newsLoading && (
                      <p className="py-2 text-sm text-[var(--app-color-text-muted)]">{newsLoadError ? "Không thể tải tin tức." : "Chưa có tin mới."}</p>
                    )}
                  </div>
                </section>
              </div>
            </details>
          )}
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
