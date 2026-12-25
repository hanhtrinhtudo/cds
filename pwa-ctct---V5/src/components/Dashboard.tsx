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
import { ChevronRight } from "lucide-react";
import { Button, Skeleton } from "./ui";
import { NewsItem } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import { getNewsImageUrl } from "../utils/newsImage";
import { displayPersonName, formatPercentVi, formatViDateTime, friendlySourceName } from "../utils/display";
import { bestLessonQuizScore, deriveLessonCompleted, pickReflection, rankTodayTasks, reflectionState, requiredProgress, isAssignmentDone } from "../utils/learnerHome";
import { educationQualityService } from "../services/educationQualityService";
import { persistenceService } from "../services/persistenceService";
import { apiClient } from "../services/apiClient";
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
  streak?: number;
  averageScore: number | null;
  previewAsLearner?: boolean;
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
  averageScore,
  previewAsLearner = false
}: DashboardProps) {
  const [myAssignments, setMyAssignments] = useState<any[]>([]);
  const [assignmentsError, setAssignmentsError] = useState(false);
  const [assignmentsLoading, setAssignmentsLoading] = useState(true);
  const [serverReflections, setServerReflections] = useState<any[]>([]);
  const [serverReviews, setServerReviews] = useState<any[]>([]);
  useEffect(()=>{let active=true;const token=apiClient.getAuthToken();
    Promise.allSettled([educationQualityService.loadRemoteRecords(),token?persistenceService.listReviews(token):Promise.reject(new Error("no token"))]).then(([records,reviews])=>{
      if(!active)return;
      if(records.status==="fulfilled")setServerReflections((records.value as any[]).filter(r=>r.type==="reflection"&&(r.learnerId===user.id||r.payload?.userId===user.id)));
      if(reviews.status==="fulfilled")setServerReviews(reviews.value as any[]);
    });return ()=>{active=false;};},[user.id]);
  useEffect(()=>{let active=true;setAssignmentsLoading(true);
    learningService.getMyAssignments().then((x:any)=>{if(!active)return;const items=Array.isArray(x)?x:x?.items||[];
      const seen=new Set<string>();setMyAssignments(items.filter((a:any)=>{const k=String(a.id||`${a.topicId}-${a.deadline||""}`);if(seen.has(k))return false;seen.add(k);return true;}));setAssignmentsError(false);})
    .catch(()=>{if(active)setAssignmentsError(true);}).finally(()=>{if(active)setAssignmentsLoading(false);});
    return ()=>{active=false;};},[user.id, topics.length]);
  const navigate = (tab: string, arg?: any) => onNavigate(tab, arg);

  const getTopicProgress = (topicId: string) => {
    return progress.find(p => p.userId === user.id && p.topicId === topicId);
  };

  const uniqueTopics = topics.filter((topic, index) => topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  const audienceSortedTopics = sortByAudiencePriority(uniqueTopics, topic =>
    classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective)
  );

  // Một danh sách nhiệm vụ hôm nay đã xếp ưu tiên và khử trùng: quá hạn bắt
  // buộc → củng cố → bắt buộc đến hạn → kiểm tra chính thức → tiếp tục học.
  const progressByTopic = new Map(progress.filter(p => p.userId === user.id).map(p => [p.topicId, p]));
  // Cùng SSOT với Học tập: thu hoạch đã duyệt + tự kiểm tra đạt trên máy chủ
  // là đã hoàn thành kể cả khi hàng tiến độ cũ chưa đồng bộ.
  for (const topic of uniqueTopics) {
    const current = progressByTopic.get(topic.id);
    if (current?.status === LearningStatus.COMPLETED) continue;
    const hasQuiz = Boolean(topic.tags?.some(tag => tag.toLocaleLowerCase("vi").includes("câu hỏi")));
    if (deriveLessonCompleted({ progressStatus: current?.status, reflection: reflectionState(pickReflection(serverReflections, user.id, topic.id)), bestQuizScore: bestLessonQuizScore({ attempts: [], reviews: serverReviews, userId: user.id, topicId: topic.id, topicTitle: topic.title }), hasQuiz, reflectionRequired: (topic as any).reflectionRequired, reflectionReviewRequired: (topic as any).reflectionReviewRequired })) {
      progressByTopic.set(topic.id, { ...(current || { id: `derived_${topic.id}`, userId: user.id, topicId: topic.id, startedAt: "", lastAccessedAt: "" }), status: LearningStatus.COMPLETED, progressPercent: 100 } as LearningProgress);
    }
  }
  const submittedExamIds = new Set(examAttempts.filter(a => a.userId === user.id).map(a => a.examId));
  const todayTasks = rankTodayTasks({
    assignments: myAssignments, topics: audienceSortedTopics, progressByTopic,
    exams, submittedExamIds
  });
  const priorityTask = todayTasks[0] || null;
  const openTask = (task: NonNullable<typeof priorityTask>) => {
    if (task.kind === "exam") {
      const exam = exams.find(e => e.id === task.examId);
      navigate("exams", exam || task.examId);
    } else if (task.kind === "remediation") {
      navigate("quiz", uniqueTopics.find(t => t.id === task.topicId) || task.topicId);
    } else {
      navigate("learning", uniqueTopics.find(t => t.id === task.topicId) || task.topicId);
    }
  };
  const required = requiredProgress({ assignments: myAssignments, topics: uniqueTopics, progressByTopic });
  const remainingRequired = Math.max(0, required.total - required.done);
  const nextAssigned = todayTasks.filter(t => (t.kind === "assignment" || t.kind === "remediation") && t !== priorityTask);
  const nextSelfStudy = todayTasks.filter(t => t.kind === "topic" || t.kind === "review").slice(0, 3);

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
            {previewAsLearner && <p className="mt-1 text-sm font-semibold text-amber-900" role="status">Xem trước giao diện người học: chỉ xem, không ghi dữ liệu học tập.</p>}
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
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--app-color-brand-primary)]">Hôm nay đồng chí cần làm</p>
            {assignmentsLoading && !priorityTask && <p className="mt-2 text-sm font-semibold" role="status">Đang tải nhiệm vụ được giao…</p>}
            {assignmentsError && <p className="mt-2 text-sm font-semibold text-amber-900" role="alert">Chưa tải được nhiệm vụ được giao (lỗi tải, không phải chưa có nhiệm vụ). Bài bắt buộc vẫn hiển thị dưới đây.</p>}
            <h3 id="today-task-title" className="mt-2 text-lg font-bold leading-snug text-[var(--app-color-text-primary)] lg:text-xl">
              {priorityTask ? priorityTask.title : "Đã hoàn thành các nhiệm vụ hiện có"}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--app-color-text-muted)]">
              {priorityTask ? `${priorityTask.badge} · ${priorityTask.detail}` : "Đồng chí có thể tự học thêm hoặc ôn lại nội dung đã học."}
            </p>
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 text-sm font-semibold text-[var(--app-color-text-secondary)]">
                <span>{required.basis === "assignment" ? "Nhiệm vụ bắt buộc được giao" : "Bài bắt buộc"}</span>
                <span>{required.total ? `${required.done}/${required.total} · ${formatPercentVi(required.percent ?? 0)}` : "Chưa có nhiệm vụ bắt buộc"}</span>
              </div>
              {required.percent !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(required.percent)} aria-label={`Tiến độ nhiệm vụ bắt buộc ${formatPercentVi(required.percent)}`}>
                <div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, required.percent))}%` }} />
              </div>)}
            </div>
            <Button
              type="button"
              onClick={() => priorityTask ? openTask(priorityTask) : navigate("learning")}
              variant="primary"
              rightIcon={<ChevronRight size={17} />}
              id="btn-priority-task-action"
              className="mt-4 min-h-11 w-full px-5 text-[15px] sm:w-auto"
            >
              {priorityTask?.kind === "exam" ? "Bắt đầu kiểm tra" : priorityTask?.kind === "remediation" ? "Ôn tập củng cố ngay" : priorityTask ? "Làm nhiệm vụ này" : "Vào Học tập"}
            </Button>
            </div>
            <aside className="grid grid-cols-3 gap-2 rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 lg:p-4" aria-label="Tổng quan học tập">
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Bắt buộc còn lại</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{remainingRequired}</p></div>
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Đã hoàn thành</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{required.done}/{required.total}</p></div>
              <div className="lg:flex lg:items-center lg:justify-between lg:py-2"><p className="text-[13px] text-[var(--app-color-text-muted)]">Kết quả gần nhất</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{averageScore === null ? "Chưa có" : `${averageScore.toFixed(1)}/10`}</p></div>
            </aside>
          </section>
          </div>

          {(nextAssigned.length > 0 || myAssignments.some(a => isAssignmentDone(a))) && (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4" aria-labelledby="assigned-tasks-title">
              <h3 id="assigned-tasks-title" className="text-sm font-extrabold">Nhiệm vụ được giao tiếp theo</h3>
              <div className="mt-2 divide-y divide-[var(--app-color-divider)]">
                {nextAssigned.map(task => (
                  <button key={task.assignmentId} type="button" onClick={() => openTask(task)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                    <span className="min-w-0"><strong className="block truncate">{task.title}</strong><span className="text-[var(--app-color-text-muted)]">{task.badge} · {task.detail}</span></span>
                    <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                  </button>
                ))}
                {nextAssigned.length === 0 && <p className="py-2 text-sm text-[var(--app-color-text-muted)]">Không còn nhiệm vụ được giao nào đang chờ ngoài nhiệm vụ hôm nay.</p>}
              </div>
            </section>
          )}

          {nextSelfStudy.length > 0 && (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4" aria-labelledby="self-study-title">
              <h3 id="self-study-title" className="text-sm font-extrabold">Tự học và ôn lại</h3>
              <div className="mt-2 divide-y divide-[var(--app-color-divider)]">
                {nextSelfStudy.map(task => (
                  <button key={task.topicId} type="button" onClick={() => openTask(task)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                    <span className="min-w-0"><strong className="block truncate">{task.title}</strong><span className="text-[var(--app-color-text-muted)]">{task.badge} · {task.detail}</span></span>
                    <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4" aria-labelledby="dashboard-news-title">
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
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
