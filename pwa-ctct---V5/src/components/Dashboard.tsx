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
import { displayPersonName, formatPercentVi, formatViDate, formatViDateTimeSaigon, formatViScore, friendlySourceName } from "../utils/display";
import { assignedProgress, bestLessonQuizScore, dedupeAssignments, dedupeTopics, deriveLessonCompleted, pickReflection, rankTodayTasks, reflectionState, reminderTasks, requiredProgress, requiredTopicProgress, isAssignmentDone } from "../utils/learnerHome";
import { militiaService } from "../services/militiaService";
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
  const [spacedReviews, setSpacedReviews] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [sourceErrors, setSourceErrors] = useState<Record<string, boolean>>({});
  const [reloadTick, setReloadTick] = useState(0);
  useEffect(()=>{let active=true;const token=apiClient.getAuthToken();const guard=`${user.id}:${token||""}`;
    setServerReflections([]);setServerReviews([]);setSpacedReviews([]);setSessions([]);setMyAssignments([]);
    const still=()=>active&&guard===`${user.id}:${apiClient.getAuthToken()||""}`;
    Promise.allSettled([
      educationQualityService.loadRemoteRecords(),
      token?persistenceService.listReviews(token):Promise.reject(new Error("no token")),
      militiaService.centralizedSessions()
    ]).then(([records,reviews,sessionRows])=>{
      if(!still())return;
      const errors:Record<string,boolean>={};
      if(records.status==="fulfilled"){
        const rows=records.value as any[];
        setServerReflections(rows.filter(r=>r.type==="reflection"&&(r.learnerId===user.id||r.payload?.userId===user.id)));
        setSpacedReviews(rows.filter(r=>r.type==="spaced_review"&&(r.learnerId===user.id||r.payload?.learnerId===user.id)));
      }else errors.records=true;
      if(reviews.status==="fulfilled")setServerReviews(reviews.value as any[]);else errors.reviews=true;
      if(sessionRows.status==="fulfilled"){const v:any=sessionRows.value;setSessions(Array.isArray(v)?v:v?.items||v?.sessions||[]);}else errors.sessions=true;
      setSourceErrors(errors);
    });return ()=>{active=false;};},[user.id,reloadTick]);
  useEffect(()=>{let active=true;setAssignmentsLoading(true);setAssignmentsError(false);
    learningService.getMyAssignments().then((x:any)=>{if(!active)return;const items=Array.isArray(x)?x:x?.items||[];
      setMyAssignments(dedupeAssignments(items));})
    .catch(()=>{if(active)setAssignmentsError(true);}).finally(()=>{if(active)setAssignmentsLoading(false);});
    return ()=>{active=false;};},[user.id, topics.length, reloadTick]);
  const navigate = (tab: string, arg?: any) => onNavigate(tab, arg);

  const getTopicProgress = (topicId: string) => {
    return progress.find(p => p.userId === user.id && p.topicId === topicId);
  };

  const uniqueTopics = dedupeTopics(topics);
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
  const submittedExamIds = new Set(examAttempts.filter(a => a.userId === user.id && ["submitted","graded","reviewed"].includes(String((a as any).status||"submitted").toLowerCase())).map(a => a.examId));
  const todayTasks = rankTodayTasks({
    assignments: myAssignments, topics: audienceSortedTopics, progressByTopic,
    exams, submittedExamIds, sessions, spacedReviews, learner: user
  });
  const priorityTask = todayTasks[0] || null;
  // One task, one place on Home: the hero priority task is not repeated
  // in Nhắc việc, and reminded tasks are not repeated in Việc tiếp theo.
  const reminders = reminderTasks(todayTasks).filter(t => t !== priorityTask);
  const remindedKeys = new Set(reminders.map(t => t.businessKey || t.reminderKey));
  const openTask = (task: NonNullable<typeof priorityTask>) => {
    if (!task.actionable) return;
    const context={topicId:task.topicId,assignmentId:task.assignmentId,examId:task.examId,sessionId:task.sessionId,reviewRecordId:task.reviewRecordId,lessonVersion:task.lessonVersion,planId:task.planId,sourceAttemptId:task.sourceAttemptId,kind:task.kind};
    if (task.kind === "exam") navigate("exams", context);
    else if (task.kind === "remediation" || task.kind === "spaced") navigate("quiz", context);
    else if (task.kind === "session") navigate("learning", context);
    else navigate("learning", context);
  };
  // Nhãn hiển thị không lặp ý: badge "Bắt buộc" + detail "Bài bắt buộc · …"
  // chỉ giữ badge và phần detail còn lại (không đổi dữ liệu/ưu tiên nhiệm vụ).
  const taskMeta = (task: { badge: string; detail: string }) => {
    const segments = task.detail.split(" · ").map(part => part.trim()).filter(Boolean);
    const badge = task.badge.trim().toLocaleLowerCase("vi");
    const first = (segments[0] || "").toLocaleLowerCase("vi");
    const redundantFirst = Boolean(badge) && first.includes(badge) &&
      /^(bài|nhiệm vụ|ôn tập)\b/.test(first) && segments[0].split(/\s+/).length <= 5;
    return [task.badge, ...(redundantFirst ? segments.slice(1) : segments)].filter(Boolean).join(" · ");
  };
  const required = requiredProgress({ assignments: myAssignments, topics: uniqueTopics, progressByTopic, learner: user });
  const remainingRequired = Math.max(0, required.total - required.done);
  const nextAssigned = todayTasks.filter(t => (t.kind === "assignment" || t.kind === "remediation") && t !== priorityTask && !remindedKeys.has(t.businessKey || t.reminderKey));
  const nextSelfStudy = todayTasks.filter(t => ["topic","review","session","spaced","exam"].includes(t.kind) && t !== priorityTask && !remindedKeys.has(t.businessKey || t.reminderKey)).slice(0, 5);
  const assigned = assignedProgress(myAssignments, Date.now(), user);
  const requiredTopics = requiredTopicProgress(uniqueTopics, progressByTopic, user);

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
              {`${new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Saigon", weekday: "long" }).format(new Date())}, ${formatViDate(new Date())}`}
            </p>
            <h2 className="mt-1 text-[22px] font-bold leading-tight text-[var(--app-color-text-primary)] lg:text-2xl">
              Chào đồng chí {displayPersonName(user.fullName)}
            </h2>
            <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Nắm vững nội dung, liên hệ thực tiễn, hoàn thành nhiệm vụ</p>
            {previewAsLearner && <p className="mt-1 text-sm font-semibold text-amber-900" role="status">Xem trước giao diện người học: chỉ xem, không ghi dữ liệu học tập.</p>}
          </header>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(420px,0.92fr)] lg:items-stretch lg:gap-4">
          <section className="pixel-surface order-1 p-4 sm:p-5 lg:p-6" id="priority-task-box" aria-labelledby="today-task-title">
            <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-[var(--app-color-brand-primary)]">Hôm nay đồng chí cần làm</p>
            {assignmentsLoading && !priorityTask && <p className="mt-2 text-sm font-semibold" role="status">Đang tải nhiệm vụ được giao…</p>}
            {(assignmentsError || Object.keys(sourceErrors).length>0) && <div className="mt-2 text-sm font-semibold text-amber-900" role="alert"><p>Chưa tải được: {[assignmentsError ? "nhiệm vụ được giao (my_assignments)" : "", sourceErrors.records ? "bản ghi chất lượng (quality_records_list)" : "", sourceErrors.reviews ? "bài xem lại (review.listMine)" : "", sourceErrors.sessions ? "lớp tập trung (centralized_sessions)" : ""].filter(Boolean).join(", ")} (lỗi tải, không phải chưa có nhiệm vụ). Phần đã tải vẫn hiển thị.</p><button type="button" className="mt-1 min-h-11 font-bold underline" onClick={()=>setReloadTick(x=>x+1)}>Thử tải lại</button></div>}
            <h3 id="today-task-title" className="mt-2 text-lg font-bold leading-snug text-[var(--app-color-text-primary)] lg:text-xl">
              {priorityTask ? priorityTask.title : assignmentsLoading ? "Đang tải nhiệm vụ…" : assignmentsError ? "Chưa tải được nhiệm vụ" : "Đã hoàn thành các nhiệm vụ hiện có"}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--app-color-text-muted)]">
              {priorityTask ? taskMeta(priorityTask) : assignmentsLoading||assignmentsError ? "Số liệu chưa được xác nhận từ máy chủ." : "Đồng chí có thể tự học thêm hoặc ôn lại nội dung đã học."}
            </p>
            <div className="mt-4">
              <div className="flex items-center justify-between gap-3 text-sm font-semibold text-[var(--app-color-text-secondary)]">
                <span>Tiến độ bắt buộc</span>
                <span>{assignmentsLoading||assignmentsError ? "Chưa xác nhận" : `Được giao: ${assigned.total?`${assigned.done}/${assigned.total}`:"chưa có"} · Bài bắt buộc: ${requiredTopics.total?`${requiredTopics.done}/${requiredTopics.total}`:"chưa có"}`}</span>
              </div>
              {required.percent !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(required.percent)} aria-label={`Tiến độ nhiệm vụ bắt buộc ${formatPercentVi(required.percent)}`}>
                <div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, required.percent))}%` }} />
              </div>)}
            </div>
            <Button
              type="button"
              disabled={Boolean(priorityTask && !priorityTask.actionable)}
              onClick={() => priorityTask ? openTask(priorityTask) : navigate("learning")}
              variant="primary"
              rightIcon={<ChevronRight size={17} />}
              id="btn-priority-task-action"
              className="mt-4 min-h-11 w-full px-5 text-[15px] sm:w-auto"
            >
              {priorityTask && !priorityTask.actionable ? "Chưa đến giờ mở" : priorityTask?.kind === "exam" ? "Bắt đầu kiểm tra" : priorityTask?.kind === "remediation"||priorityTask?.kind==="spaced" ? "Ôn tập củng cố ngay" : priorityTask?.kind==="session" ? "Mở buổi học" : priorityTask ? "Làm nhiệm vụ này" : "Vào Học tập"}
            </Button>
            </div>
          </section>

          <aside className="order-2 grid grid-cols-3 content-center gap-2 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface-soft)] p-4 lg:grid-cols-1 lg:gap-0 lg:p-5" aria-label="Tổng quan học tập">
            <h3 className="col-span-3 text-sm font-extrabold lg:col-span-1 lg:pb-2">Tổng quan học tập</h3>
            <div className="lg:flex lg:items-center lg:justify-between lg:border-t lg:border-[var(--app-color-divider)] lg:py-3"><p className="text-[13px] text-[var(--app-color-text-muted)]">Bắt buộc còn lại</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{remainingRequired}</p></div>
            <div className="lg:flex lg:items-center lg:justify-between lg:border-t lg:border-[var(--app-color-divider)] lg:py-3"><p className="text-[13px] text-[var(--app-color-text-muted)]">Đã hoàn thành</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{required.done}/{required.total}</p></div>
            <div className="lg:flex lg:items-center lg:justify-between lg:border-t lg:border-[var(--app-color-divider)] lg:py-3"><p className="text-[13px] text-[var(--app-color-text-muted)]">Kết quả gần nhất</p><p className="mt-0.5 text-xl font-bold lg:mt-0">{averageScore === null ? "Chưa có" : formatViScore(averageScore)}</p></div>
          </aside>
          </div>

          {reminders.length > 0 && (
            <section className="rounded-[12px] border border-amber-300 bg-amber-50 p-4" aria-labelledby="reminders-title">
              <h3 id="reminders-title" className="text-sm font-extrabold">Nhắc việc</h3>
              <div className="mt-2 divide-y divide-amber-200">
                {reminders.map(task => (
                  <button key={task.businessKey || task.reminderKey} type="button" disabled={!task.actionable} onClick={() => openTask(task)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm disabled:opacity-70">
                    <span className="min-w-0"><strong className="block truncate">{task.title}</strong><span>{taskMeta(task)}</span></span>
                    <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {(nextAssigned.length > 0 || myAssignments.some(a => isAssignmentDone(a))) && (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4" aria-labelledby="assigned-tasks-title">
              <h3 id="assigned-tasks-title" className="text-sm font-extrabold">Nhiệm vụ được giao tiếp theo</h3>
              <div className="mt-2 divide-y divide-[var(--app-color-divider)]">
                {nextAssigned.map(task => (
                  <button key={task.businessKey || task.assignmentId} type="button" onClick={() => openTask(task)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                    <span className="min-w-0"><strong className="block truncate">{task.title}</strong><span className="text-[var(--app-color-text-muted)]">{taskMeta(task)}</span></span>
                    <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
                  </button>
                ))}
                {nextAssigned.length === 0 && <p className="py-2 text-sm text-[var(--app-color-text-muted)]">Không còn nhiệm vụ được giao nào đang chờ ngoài nhiệm vụ hôm nay.</p>}
              </div>
            </section>
          )}

          {nextSelfStudy.length > 0 && (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4" aria-labelledby="self-study-title">
              <h3 id="self-study-title" className="text-sm font-extrabold">Việc tiếp theo</h3>
              <div className="mt-2 divide-y divide-[var(--app-color-divider)]">
                {nextSelfStudy.map(task => (
                  <button key={task.businessKey || task.reminderKey} type="button" disabled={!task.actionable} onClick={() => openTask(task)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                    <span className="min-w-0"><strong className="block truncate">{task.title}</strong><span className="text-[var(--app-color-text-muted)]">{taskMeta(task)}</span></span>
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
                  publishedAt={formatViDateTimeSaigon(notice.publishedAt)}
                  imageUrl={getNewsImageUrl(notice)}
                  compact
                  className="shadow-none"
                  onOpen={() => navigate("news_detail", notice)}
                />
              ))}
              {dashboardNotices.length === 0 && newsLoading && (
                <div role="status" aria-live="polite" aria-busy="true">
                  <p className="py-2 text-sm font-semibold text-[var(--app-color-text-muted)]">Đang tải tin mới…</p>
                  <Skeleton variant="news" />
                </div>
              )}
              {dashboardNotices.length === 0 && !newsLoading && (
                <p className="py-2 text-sm text-[var(--app-color-text-muted)]" role={newsLoadError ? "alert" : undefined}>{newsLoadError || "Chưa có tin mới."}</p>
              )}
            </div>
          </section>
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
