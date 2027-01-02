import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  CalendarClock,
  ClipboardCheck,
  Download,
  HeartHandshake,
  MessageSquareText,
  Printer,
  ShieldCheck,
  Target,
  Users
} from "lucide-react";
import type {
  ComprehensiveAssessment,
  EducationQualityRecords,
  EffectivenessSnapshot,
  Exam,
  ExamAttempt,
  LearningProgress,
  LearningTopic,
  QualityReflection,
  QuizAttempt,
  RecognitionRecord,
  RemediationPlan,
  User
} from "../types";
import { LearningStatus, UserRole } from "../types";
import { militiaService } from "../services/militiaService";
import { educationQualityService } from "../services/educationQualityService";
import { permissionService } from "../services/permissionService";
import { downloadCsvReport } from "../utils/reportExport";
import { cleanUserFacingText, displayPersonName, formatPercentVi, formatViDateTime, formatViMonthInText, formatViMonthLabel, formatViNumber, formatViPercent, formatViScore, viTodayIso } from "../utils/display";
import { ViDateInput, ViMonthInput } from "./ui/ViDateInput";
import { dueMandatoryCompletion, qualityDateLabel, resolveAssignmentCompletion, realEffectivenessMetrics, remediationEvidenceFor, REFLECTION_STATUS_VN, REMEDIATION_STATUS_VN, RECOGNITION_STATUS_VN } from "../utils/educationQualityRecords";
import { isOfficialPass, last30DaysWindow, officialAttempts, officialSummary, resolveAttemptKind } from "../utils/assessment";
import { attemptByIdentity, dedupeAttemptsByIdentity, dedupeRemediationRows } from "../utils/remediation";
import { attemptInReportScope, isLeftForceRecord, isReportUnitScopeUser } from "../services/reportService";
import { Button, EmptyState } from "./ui";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { resolveTopicTitle } from "../utils/topicTitle";
import { accountIdentityKeys, currentForceScopeUsers, dedupeUsersByAccount, uniqueDisplayLabels, withDisplayTimeout } from "../utils/adminDisplay";
import { militiaCategoryLabel } from "../utils/militiaCatalog";
import PaginationControls, { pageView } from "./ui/PaginationControls";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };

type QualityTab = "overview" | "remediation" | "discussion" | "assessment" | "effectiveness" | "recognition";

interface Props {
  user: User;
  users?: User[];
  topics: LearningTopic[];
  progress: LearningProgress[];
  quizAttempts?: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  exams?: Exam[];
  /** Nguồn kết quả kiểm tra lỗi tải: không hiển thị số 0 giả. */
  examAttemptsLoadError?: boolean;
  adminMode?: boolean;
  previewAsLearner?: boolean;
  onNavigate?: (tab: string, arg?: any) => void;
}

const tabs: Array<{ id: QualityTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "overview", label: "Tổng quan chất lượng", icon: BarChart3 },
  { id: "remediation", label: "Bồi dưỡng", icon: HeartHandshake },
  { id: "discussion", label: "Thảo luận", icon: MessageSquareText },
  { id: "assessment", label: "Đánh giá", icon: ClipboardCheck },
  { id: "effectiveness", label: "Hiệu quả", icon: Target },
  { id: "recognition", label: "Thi đua", icon: Award }
];

const inputClass = "min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3 py-2 text-sm text-[var(--app-color-text-primary)] outline-none focus:border-[var(--app-color-brand-primary)] focus:ring-2 focus:ring-[var(--app-color-brand-primary)]/20";
const labelClass = "block text-sm font-bold text-[var(--app-color-text-primary)]";
const cardClass = "pixel-surface p-4 sm:p-5";
const today = () => viTodayIso();
const dateLabel = (value?: string) => qualityDateLabel(value);
const cleanNote = (value?: unknown) => cleanUserFacingText(formatViMonthInText(value));
const numberOrUndefined = (value: string) => value.trim() === "" ? undefined : Number(value);

export default function PoliticalEducationQualityCenter({
  user,
  users = [],
  topics,
  progress,
  quizAttempts = [],
  examAttempts = [],
  exams = [],
  examAttemptsLoadError = false,
  adminMode = false,
  previewAsLearner = false,
  onNavigate
}: Props) {
  // Chỉ khử trùng cùng bản ghi (id). Hai chuyên đề khác nhau trùng tên vẫn
  // là hai lựa chọn thật và được phân biệt bằng nhãn hiển thị bên dưới.
  topics = topics.filter((topic, index) => topics.findIndex(item => item.id === topic.id) === index);
  const [tab, setTab] = useState<QualityTab>("remediation");
  const [discussionPage, setDiscussionPage] = useState(1);
  const [records, setRecords] = useState<EducationQualityRecords>(() => educationQualityService.load());
  const [message, setMessage] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [recordsLoading, setRecordsLoading] = useState(true);
  const [recordsError, setRecordsError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [officialExamId, setOfficialExamId] = useState("");
  const canManageQuality = !previewAsLearner && permissionService.canViewUnitQuality(user);
  React.useEffect(() => { if (canManageQuality) setTab(current => current === "remediation" ? "overview" : current); }, [canManageQuality]);
  const canManageRemediation = canManageQuality && permissionService.canManageRemediation(user);
  const canAssessLearners = canManageQuality && permissionService.canAssessLearners(user);
  const canMeasureEffectiveness = canManageQuality && permissionService.canMeasureEffectiveness(user);
  const canApproveRecognition = canManageQuality && permissionService.canApproveRecognition(user);
  const visibleTabs = tabs
    .filter(item => canManageQuality || ["remediation", "assessment", "recognition"].includes(item.id))
    .map(item => ({
      ...item,
      label: canManageQuality ? item.label : item.id === "remediation" ? "Bồi dưỡng của tôi" : item.id === "assessment" ? "Đánh giá của tôi" : item.label
    }));

  const learners = useMemo(() => {
    if (!canManageQuality) return [user];
    const members = dedupeUsersByAccount(users.filter(item => item.role === UserRole.MEMBER));
    return members.length ? members : [];
  }, [canManageQuality, user, users]);

  const [remediation, setRemediation] = useState({
    learnerId: learners[0]?.id || user.id,
    topicId: topics[0]?.id || "",
    sourceAttemptId: "",
    reason: "",
    action: "",
    dueDate: today()
  });
  const [reflection, setReflection] = useState({ topicId: topics[0]?.id || "", situationResponse: "", commitment: "" });
  const [assessment, setAssessment] = useState({
    learnerId: learners[0]?.id || user.id,
    period: "",
    result: "Hoàn thành nhiệm vụ học tập theo minh chứng đã ghi",
    evidence: ""
  });
  const [completionEvidence, setCompletionEvidence] = useState<Record<string, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [assignmentReport, setAssignmentReport] = useState<any>(null);
  const [assignmentReportState, setAssignmentReportState] = useState<"loading" | "ok" | "error">("loading");
  const [candidateUnit, setCandidateUnit] = useState("");
  const [effectiveness, setEffectiveness] = useState({
    cohort: "Ban CHQS xã Yên Thế",
    phase: "baseline" as EffectivenessSnapshot["phase"],
    measuredAt: today(),
    periodStart: today().slice(0, 8) + "01",
    periodEnd: today(),
    note: ""
  });
  const [achievements,setAchievements]=useState<any>({candidates:[],published:[],mine:[]});
  const [recognition, setRecognition] = useState({ nomineeId: "", category: "Hoàn thành tốt nhiệm vụ học tập", period: today().slice(0, 7), evidence: "" });

  useEffect(() => {
    let cancelled = false;
    setRecordsLoading(true);
    educationQualityService.loadRemote()
      .then(remote => { if (!cancelled) { setRecords(remote); setRecordsError(false); } })
      .catch(() => { if (!cancelled) { setRecordsError(true); setMessage("Chưa tải được hồ sơ từ máy chủ. Đây là lỗi tải, không phải hồ sơ trống."); } })
      .finally(() => { if (!cancelled) setRecordsLoading(false); });
    // Báo cáo nhiệm vụ tải độc lập, không chờ nguồn thi đua chậm nhất;
    // quá 15 giây chuyển sang lỗi tải + tải lại, không kẹt "Đang tải".
    if (canManageQuality) {
      setAssignmentReportState("loading");
      withDisplayTimeout(militiaService.getAssignmentReport(1, 50))
        .then((ar: any) => {
          if (cancelled) return;
          if (ar?.participation) { setAssignmentReport(ar); setAssignmentReportState("ok"); }
          else setAssignmentReportState("error");
        })
        .catch(() => { if (!cancelled) setAssignmentReportState("error"); });
    }
    Promise.allSettled([canManageQuality?militiaService.achievementCandidates():Promise.resolve({items:[]}),militiaService.publishedAchievements(),canManageQuality?Promise.resolve({items:[]}):militiaService.myAchievements()]).then(([c,p,m]:any[])=>{if(!cancelled)setAchievements({candidates:c.status==="fulfilled"?c.value.items||[]:[],published:p.status==="fulfilled"?p.value.items||[]:[],mine:m.status==="fulfilled"?m.value.items||[]:[]});});
    return () => { cancelled = true; };
    // canManageQuality đổi (xem trước người học -> quản trị) phải tải lại
    // báo cáo nhiệm vụ; bản rỗng của phạm vi cũ không được giữ thành 0/0.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, canManageQuality]);
  useEffect(() => {
    setRemediation(current => ({ ...current, topicId: topics.some(t => t.id === current.topicId) ? current.topicId : topics[0]?.id || "", learnerId: learners.some(l => l.id === current.learnerId) ? current.learnerId : learners[0]?.id || user.id }));
    setReflection(current => ({ ...current, topicId: topics.some(t => t.id === current.topicId) ? current.topicId : topics[0]?.id || "" }));
    setAssessment(current => ({ ...current, learnerId: learners.some(l => l.id === current.learnerId) ? current.learnerId : learners[0]?.id || user.id }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics.length, learners.length]);

  const persist = async (type: "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition", item: any, next: EducationQualityRecords, success: string) => {
    try {
      const saved = await educationQualityService.saveRecord(type, item);
      const replace = (rows: any[]) => rows.map(row => row.id === saved.id ? saved : row);
      const confirmed = { reflections: replace(next.reflections), remediationPlans: replace(next.remediationPlans), assessments: replace(next.assessments), effectiveness: replace(next.effectiveness), recognitions: replace(next.recognitions) };
      setRecords(confirmed); educationQualityService.saveCache(confirmed); setMessage(success);
      return saved;
    } catch (error: any) {
      setMessage(error?.message ? `${error.message} Nội dung chưa phải hồ sơ chính thức.` : "Chưa lưu được lên máy chủ. Nội dung đã giữ làm bản nháp trên thiết bị, chưa phải hồ sơ chính thức.");
      return null;
    }
  };

  const requiredTopics = topics.filter(topic => topic.required);
  const ownProgress = progress.filter(item => item.userId === user.id);
  const completedRequired = requiredTopics.filter(topic =>
    ownProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
  ).length;
  const overdueTopics = requiredTopics.filter(topic => {
    if (!topic.deadline || new Date(topic.deadline).getTime() >= Date.now()) return false;
    return !ownProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED);
  });
  const dueSoonTopics = requiredTopics.filter(topic => {
    if (!topic.deadline) return false;
    const diff = new Date(topic.deadline).getTime() - Date.now();
    return diff >= 0 && diff <= 7 * 24 * 60 * 60 * 1000 &&
      !ownProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED);
  });
  const weakTopicIds = new Set([
    ...ownProgress.filter(item => item.status === LearningStatus.NEED_REVIEW).map(item => item.topicId),
    ...quizAttempts.filter(item => item.userId === user.id && item.score < 6 && item.topicId).map(item => item.topicId as string)
  ]);
  const ownAttentionTopics = (() => {
    const byTopic = new Map<string, { topic: LearningTopic; reasons: string[] }>();
    const add = (topic: LearningTopic, reason: string) => {
      const current = byTopic.get(topic.id) || { topic, reasons: [] };
      if (!current.reasons.includes(reason)) current.reasons.push(reason);
      byTopic.set(topic.id, current);
    };
    overdueTopics.forEach(topic => add(topic, "Quá hạn"));
    dueSoonTopics.forEach(topic => add(topic, "Sắp đến hạn"));
    topics.filter(topic => weakTopicIds.has(topic.id)).forEach(topic => add(topic, "Cần ôn"));
    return Array.from(byTopic.values());
  })();
  const officialOf = (rows: ExamAttempt[]) => officialAttempts(rows, undefined, { exams });
  // Cùng cửa sổ 30 ngày + bộ chọn chính thức với Báo cáo/Hồ sơ/Kiểm tra.
  const window30 = last30DaysWindow();
  const officialFilter = { exams, examId: officialExamId || undefined, ...window30 };
  const ownSummary = officialSummary(examAttempts, [user.id], officialFilter);
  const ownOfficial = ownSummary.items;
  const ownPractice = quizAttempts.filter(item => item.userId === user.id && item.status === "submitted" && Number.isFinite(item.score));
  const averageScore = ownSummary.average ?? undefined;
  const officialSummaryText = (summary: typeof ownSummary) =>
    `${summary.count} lượt · ${summary.people} người · đạt ${summary.passRate === null ? "chưa có" : formatPercentVi(Math.round(summary.passRate * 10) / 10)} (${summary.passed}/${summary.count}) · Giỏi ${summary.classification["Giỏi"]} · Khá ${summary.classification["Khá"]} · Đạt ${summary.classification["Đạt"]} · Không đạt ${summary.classification["Không đạt"]} — 30 ngày gần nhất${officialExamId ? ", theo kỳ đã chọn" : ""}; ôn tập/thi thử tính riêng`;
  const officialLoadNote = examAttemptsLoadError
    ? "Chưa tải được kết quả kiểm tra từ máy chủ. Đây là lỗi tải, không phải số liệu bằng 0."
    : "";
  const approvedTopics = topics.filter(topic => topic.editorialStatus === "approved" || topic.editorialStatus === "published").length;
  const contentNeedingReview = topics.filter(topic => !topic.editorialStatus || topic.editorialStatus === "draft" || topic.editorialStatus === "reviewing" || topic.editorialStatus === "needs_update").length;

  // KPI "Học viên cần theo dõi" tính trên quân số hiện tại thuộc phạm vi
  // (cùng định nghĩa Báo cáo: hồ sơ lực lượng Yên Thế, khử trùng, loại đã
  // ra khỏi lực lượng) — không tính trên mọi tài khoản MEMBER nên không
  // vượt tổng quân số hiện tại.
  const riskScopeLearners = canManageQuality ? currentForceScopeUsers(users) : dedupeUsersByAccount(learners);
  const learnerRisks = riskScopeLearners.map(learner => {
    const learnerProgress = progress.filter(item => item.userId === learner.id);
    const completed = requiredTopics.length ? requiredTopics.filter(topic =>
      learnerProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
    ).length : new Set(learnerProgress.filter(item => item.status === LearningStatus.COMPLETED).map(item => item.topicId)).size;
    const weakAttempts = quizAttempts.filter(item => item.userId === learner.id && item.score < 6).length;
    const overdue = requiredTopics.filter(topic =>
      topic.deadline && new Date(topic.deadline).getTime() < Date.now() &&
      !learnerProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
    ).length;
    const hasActivity = learnerProgress.length > 0 || quizAttempts.some(item => item.userId === learner.id) || records.reflections.some(item => item.userId === learner.id);
    return { learner, completed, weakAttempts, overdue, inactive: !hasActivity };
  }).filter(item => item.inactive || item.weakAttempts > 0 || item.overdue > 0 || item.completed < requiredTopics.length)
    .filter((item, index, all) => {
      const keys = accountIdentityKeys(item.learner);
      return all.findIndex(other => accountIdentityKeys(other.learner).some(key => keys.includes(key))) === index;
    });

  const remediationTopicTitle = (plan: RemediationPlan) =>
    resolveTopicTitle(plan, { topics }, { fallback: "Chuyên đề bồi dưỡng" });
  const remediationLearnerName = (plan: RemediationPlan) =>
    displayPersonName(users.find(item => item.id === plan.learnerId)?.fullName || plan.learnerName || "Người học");
  const remediationStatusVn = (status: string) => REMEDIATION_STATUS_VN[status] || "Chưa xác định";
  const recognitionStatusVn = (status: string) => RECOGNITION_STATUS_VN[status] || "Chưa xác định";
  const personName = (id?: string, fallback?: string) => displayPersonName(users.find(item => item.id === id)?.fullName || (id === user.id ? user.fullName : fallback) || "Người học");
  const unitLabelOf = (person?: User) => person?.organizationName || person?.village || "Đơn vị chưa ghi";
  const learnerDetailOf = (person: User) => [
    person.village,
    person.militiaCategory ? militiaCategoryLabel(person.militiaCategory) : "",
    person.position,
    unitLabelOf(person)
  ].filter(Boolean).join(" · ");
  const learnerOptionLabels = uniqueDisplayLabels(learners.map(learner => ({
    label: `${displayPersonName(learner.fullName)} — ${unitLabelOf(learner)}`,
    detail: learnerDetailOf(learner)
  })));
  // Assessment choices always carry the distinguishing business detail
  // (village / force group / position / unit), not only when the base
  // name+unit happens to collide; exact duplicates still get an ordinal.
  const assessmentLearnerOptionLabels = uniqueDisplayLabels(learners.map(learner => ({
    label: [displayPersonName(learner.fullName), learnerDetailOf(learner)].filter(Boolean).join(" — "),
    detail: learnerDetailOf(learner)
  })));
  const topicOptionLabels = uniqueDisplayLabels(topics.map(topic => ({
    label: topic.title,
    detail: [topic.category, topic.versionLabel || topic.version ? `phiên bản ${topic.versionLabel || topic.version}` : "", topic.estimatedMinutes ? `${topic.estimatedMinutes} phút` : ""].filter(Boolean).join(" · ")
  })));
  const learnerRiskLabels = uniqueDisplayLabels(learnerRisks.map(item => ({
    label: displayPersonName(item.learner.fullName),
    detail: learnerDetailOf(item.learner)
  })));
  const officialExamOptions = exams.filter(e => resolveAttemptKind({ examId: e.id }, exams) !== "mock");
  const officialExamLabels = uniqueDisplayLabels(officialExamOptions.map(e => ({
    label: e.title || "Kỳ kiểm tra chính thức chưa đặt tên",
    detail: [e.startDate ? dateLabel(e.startDate) : "", e.endDate ? dateLabel(e.endDate) : "", e.status].filter(Boolean).join(" · ")
  })));
  const rawRemediationPlans = dedupeRemediationRows(
    canManageQuality ? records.remediationPlans : records.remediationPlans.filter(item => item.learnerId === user.id));
  // Before/after derived from the linked attempts themselves (first row wins
  // on alias duplicates); stored plan scores are only a fallback.
  const attemptMap = attemptByIdentity(examAttempts);
  const planComparison = (plan: RemediationPlan) => {
    const ev = remediationEvidenceFor({ learnerId: plan.learnerId, topics, progress, quizAttempts, examAttempts,
      topicId: plan.topicId, sourceAttemptId: plan.sourceAttemptId, reviewAssignmentId: plan.reviewAssignmentId });
    const before = plan.sourceAttemptId ? attemptMap.get(String(plan.sourceAttemptId)) : undefined;
    return {
      beforeScore: before && Number.isFinite(Number(before.score)) ? Number(before.score) : plan.baselineScore,
      afterScore: ev.afterScore ?? (plan.retestAttemptId && plan.retestAttemptId !== plan.sourceAttemptId ? plan.afterScore : undefined),
      retestAttemptId: ev.retestAttemptId || plan.retestAttemptId,
      delta: ev.delta
    };
  };
  // Kiểm tra lại liên kết đã đạt = minh chứng hoàn thành từ máy chủ: kế
  // hoạch hiển thị Đã hoàn thành, không treo "Chờ kiểm tra lại".
  const visibleRemediationPlans = rawRemediationPlans.map(plan => {
    if (plan.status === "completed") return plan;
    const cmp = planComparison(plan);
    return cmp.afterScore !== undefined && isOfficialPass(cmp.afterScore)
      ? { ...plan, status: "completed" as const, afterScore: cmp.afterScore, retestAttemptId: cmp.retestAttemptId }
      : plan;
  });
  const formEvidence = remediationEvidenceFor({ learnerId: remediation.learnerId, topics, progress, quizAttempts, examAttempts,
    topicId: remediation.topicId, sourceAttemptId: remediation.sourceAttemptId || undefined });
  const visibleReflections = (canManageQuality ? records.reflections : records.reflections.filter(item => item.userId === user.id))
    .filter((item, index, rows) => rows.findIndex(x => x.id === item.id) === index);
  const discussionView = pageView(visibleReflections, discussionPage, 10);
  const discussionLabels = uniqueDisplayLabels(discussionView.rows.map(item => ({
    label: resolveTopicTitle(item, { topics }, { fallback: "Bài học chưa xác định tên" }),
    detail: [personName(item.userId, item.userName), qualityDateLabel(item.createdAt, true), item.topicVersion ? `phiên bản ${item.topicVersion}` : ""].filter(Boolean).join(" · ")
  })));
  const visibleAssessments = canManageQuality
    ? records.assessments
    : records.assessments.filter(item => item.learnerId === user.id);
  const assessmentLabels = uniqueDisplayLabels(visibleAssessments.map(item => ({
    label: `${personName(item.learnerId, item.learnerName)} · ${cleanNote(item.period) || "Kỳ chưa ghi"}`,
    detail: [item.unitName || unitLabelOf(users.find(person => person.id === item.learnerId)), item.result, item.assessorName].filter(Boolean).join(" · ")
  })));
  const visibleRecognitions = canManageQuality
    ? records.recognitions
    : records.recognitions.filter(item => item.status !== "proposed" || item.proposedBy === user.id || (item as any).nomineeId === user.id);
  // Unified with admin Overview: due mandatory tasks only, numerator/denominator.
  // Prefer the backend assignment report (same source as Overview); fall back
  // to the identical formula over topics/progress when it is unavailable.
  // Một nguồn duy nhất với Tổng quan/Báo cáo: participation của báo cáo
  // nhiệm vụ máy chủ. Đang tải/lỗi hiện trạng thái tải, không thay bằng
  // định nghĩa bài bắt buộc topics/progress (gây 0/0 lệch 2/4).
  const unitCompletion = resolveAssignmentCompletion(assignmentReport?.participation, assignmentReportState);
  const unitCompletedSlots = unitCompletion.numerator;
  const unitRequiredSlots = unitCompletion.denominator;
  const unitCompletionPercent = unitCompletion.rate;
  const unitCompletionValue = unitCompletion.state === "loading" ? "Đang tải…"
    : unitCompletion.state === "error" ? "Chưa tải được"
    : unitCompletionPercent === null ? "Chưa có nhiệm vụ đến hạn" : formatPercentVi(unitCompletionPercent);
  const unitCompletionDetail = unitCompletion.state === "loading" ? "Đang tải báo cáo nhiệm vụ bắt buộc từ máy chủ…"
    : unitCompletion.state === "error" ? "Chưa tải được báo cáo nhiệm vụ từ máy chủ (hoặc quá 15 giây). Đây là lỗi tải, không phải 0 nhiệm vụ — bấm Tải lại để thử lại."
    : `${unitCompletedSlots}/${unitRequiredSlots} nhiệm vụ bắt buộc đã đến hạn · Nguồn: báo cáo nhiệm vụ học tập bắt buộc trên hệ thống, cùng nguồn với Tổng quan và Báo cáo`;
  const completionSource = "Nguồn: báo cáo nhiệm vụ học tập bắt buộc trên hệ thống, cùng nguồn với Tổng quan và Báo cáo";
  const ownCompletion = dueMandatoryCompletion(topics, progress, [user.id]);
  // Phạm vi đơn vị khớp Báo cáo/mục Kiểm tra (không chỉ MEMBER): lịch sử
  // chính thức gồm người thuộc phạm vi Yên Thế + lịch sử người đã ra
  // khỏi lực lượng do backend Admin trả trong phạm vi; lượt kỳ khóa
  // HC-KT của người ngoài phạm vi không cộng vào Hiệu quả/Chất lượng.
  const unitScopeIds = users.filter(isReportUnitScopeUser).map(u => u.id);
  const officialScopeIds = [...new Set([
    ...unitScopeIds,
    ...examAttempts.filter(a => attemptInReportScope(a, users)).map(a => String(a.userId || (a as any).learnerId || "")).filter(Boolean)
  ])];
  const unitSummary = officialSummary(examAttempts, officialScopeIds.length ? officialScopeIds : learners.map(l => l.id), officialFilter);
  const unitOfficial = unitSummary.items;
  const unitPractice = quizAttempts.filter(item => item.status === "submitted" && Number.isFinite(item.score));
  const unitAverageScore = unitSummary.average ?? undefined;
  // Hoàn thành nhiệm vụ: quân số hiện tại thuộc phạm vi (loại ra khỏi
  // lực lượng); điểm chính thức Hiệu quả: cùng phạm vi lịch sử ở trên.
  const currentForceIds = users.filter(u => isReportUnitScopeUser(u) && !isLeftForceRecord(u)).map(u => u.id);
  const liveMetrics = realEffectivenessMetrics({ topics, progress,
    learnerIds: currentForceIds.length ? currentForceIds : learners.map(l => l.id),
    officialLearnerIds: officialScopeIds.length ? officialScopeIds : learners.map(l => l.id),
    examAttempts, exams,
    remediationPlans: visibleRemediationPlans,
    completionOverride: canManageQuality && unitCompletion.state === "ok"
      ? { numerator: unitCompletion.numerator!, denominator: unitCompletion.denominator! } : null,
    periodStart: effectiveness.periodStart, periodEnd: effectiveness.periodEnd });

  const baseline = [...records.effectiveness].reverse().find(item => item.phase === "baseline");
  const followUp = [...records.effectiveness].reverse().find(item => item.phase === "follow_up");
  const effectivenessRows: Array<[string, keyof EffectivenessSnapshot, string, (item: EffectivenessSnapshot) => string]> = [
    ["Hoàn thành nhiệm vụ bắt buộc đến hạn", "completionRate", "%", item => item.completionDenominator ? `${item.completionNumerator}/${item.completionDenominator} nhiệm vụ` : "Chưa ghi tử/mẫu số"],
    ["Điểm kiểm tra chính thức trung bình", "knowledgeScore", "điểm", item => item.knowledgeCount ? `Tổng ${formatViNumber(item.knowledgeScoreSum, 1)} điểm / ${item.knowledgeCount} lượt chính thức` : "Chưa ghi số lượt"],
    ["Hoàn thành bồi dưỡng", "remediationRate", "%", item => item.remediationDenominator ? `${item.remediationNumerator}/${item.remediationDenominator} nhiệm vụ bồi dưỡng` : "Chưa ghi tử/mẫu số"]
  ];

  const weakTopicRows = topics.map(topic => ({
    topic,
    lowAttempts: quizAttempts.filter(item => item.topicId === topic.id && item.status === "submitted" && (item.score < 6 || Number(item.wrongCount || 0) > 0)).length,
    needReview: progress.filter(item => item.topicId === topic.id && item.status === LearningStatus.NEED_REVIEW).length
  })).filter(row => row.lowAttempts > 0 || row.needReview > 0).sort((a, b) => (b.lowAttempts + b.needReview) - (a.lowAttempts + a.needReview));

  const exportReport = () => {
    const rows: Array<Array<string | number>> = [
      ["Báo cáo chất lượng giáo dục chính trị", "BAN CHQS XÃ YÊN THẾ"],
      ["Ngày xuất", formatViDateTime(new Date())],
      ["Phạm vi", canManageQuality ? "Toàn đơn vị" : `Cá nhân: ${displayPersonName(user.fullName)}`],
      [],
      ["Chỉ tiêu", "Kết quả"],
      ["Nhiệm vụ bắt buộc đến hạn đã hoàn thành", canManageQuality ? (unitCompletion.state === "ok" ? `${unitCompletedSlots}/${unitRequiredSlots}` : unitCompletion.state === "loading" ? "Đang tải" : "Chưa tải được (lỗi tải, không phải 0)") : `${ownCompletion.numerator}/${ownCompletion.denominator}`],
      ["Công thức", "Nhiệm vụ bắt buộc đã hoàn thành hợp lệ / nhiệm vụ bắt buộc đã đến hạn × 100"],
      ["Nguồn", canManageQuality ? completionSource : ownCompletion.source],
      ["Tỷ lệ hoàn thành nhiệm vụ đến hạn", canManageQuality ? unitCompletionValue : (ownCompletion.rate === null ? "Chưa có nhiệm vụ đến hạn" : formatPercentVi(ownCompletion.rate))],
      ["Kỳ kiểm tra chính thức (bộ lọc)", officialExamId ? (exams.find(e => e.id === officialExamId)?.title || "Kỳ đã chọn") : "Tất cả kỳ kiểm tra"],
      ["Khoảng thời gian kết quả chính thức", "30 ngày gần nhất"],
      ...(examAttemptsLoadError && !(canManageQuality ? unitSummary : ownSummary).count
        ? [["Kết quả kiểm tra chính thức", "Chưa tải được dữ liệu máy chủ (lỗi tải, không phải số liệu bằng 0)"]]
        : (() => { const summary = canManageQuality ? unitSummary : ownSummary; return [
          ["Điểm kiểm tra chính thức trung bình (30 ngày)", summary.average === null ? "Chưa có dữ liệu" : formatViScore(summary.average)],
          ["Số lượt kiểm tra chính thức (30 ngày)", summary.count],
          ["Số người kiểm tra chính thức (30 ngày)", summary.people],
          ["Tỷ lệ đạt kiểm tra chính thức (30 ngày)", summary.passRate === null ? "Chưa có dữ liệu" : formatPercentVi(Math.round(summary.passRate * 10) / 10)],
          ["Phân loại Giỏi (30 ngày)", summary.classification["Giỏi"]],
          ["Phân loại Khá (30 ngày)", summary.classification["Khá"]],
          ["Phân loại Đạt (30 ngày)", summary.classification["Đạt"]],
          ["Phân loại Không đạt (30 ngày)", summary.classification["Không đạt"]]
        ]; })()),
      ["Số lượt luyện tập toàn bộ dữ liệu đã ghi nhận (không tính vào điểm chính thức)", canManageQuality ? unitPractice.length : ownPractice.length],
      ["Bài quá hạn", overdueTopics.length],
      ["Bài sắp đến hạn", dueSoonTopics.length],
      ["Nội dung cần ôn, bồi dưỡng", weakTopicIds.size],
      ["Bài đã ghi phê duyệt hoặc phát hành", `${approvedTopics}/${topics.length}`],
      [],
      ["Nhiệm vụ bồi dưỡng", "Học viên", "Bài học", "Hạn", "Trạng thái", "Điểm trước", "Điểm kiểm tra lại", "Chênh lệch"],
      ...visibleRemediationPlans.map(item => { const cmp = planComparison(item);
        const delta = cmp.delta ?? (cmp.beforeScore !== undefined && cmp.afterScore !== undefined ? Math.round((cmp.afterScore - cmp.beforeScore) * 10) / 10 : undefined);
        return ["", remediationLearnerName(item), remediationTopicTitle(item), dateLabel(item.dueDate), remediationStatusVn(item.status),
          cmp.beforeScore === undefined ? "" : cmp.beforeScore, cmp.afterScore === undefined ? "" : cmp.afterScore,
          delta === undefined ? "" : `${delta > 0 ? "+" : ""}${delta}`]; }),
      [],
      ["Đánh giá toàn diện", "Học viên", "Kỳ", "Kết luận kèm minh chứng"],
      ...visibleAssessments.map(item => ["", personName(item.learnerId, item.learnerName), item.period, item.result || item.evidence]),
      [],
      ["Đo hiệu quả", "Nhóm", "Mốc", "Kỳ đo", "Nguồn", "Hoàn thành (tử/mẫu)", "Điểm chính thức (tổng/lượt)", "Bồi dưỡng (tử/mẫu)"],
      ...(canManageQuality ? records.effectiveness : []).map(item => ["", item.cohort, item.phase === "baseline" ? "Đầu vào" : "Đầu ra", `${dateLabel(item.periodStart)} – ${dateLabel(item.periodEnd)}`, item.source || "Chưa ghi nguồn", item.completionDenominator ? `${item.completionNumerator}/${item.completionDenominator} (${formatViPercent(item.completionRate, 1)})` : "", item.knowledgeCount ? `${item.knowledgeScoreSum}/${item.knowledgeCount} (${formatViNumber(item.knowledgeScore, 1)} điểm)` : "", item.remediationDenominator ? `${item.remediationNumerator}/${item.remediationDenominator} (${formatViPercent(item.remediationRate, 1)})` : ""]),
      [],
      ["Thi đua", "Cá nhân, tập thể", "Nội dung", "Trạng thái"],
      ...visibleRecognitions.map(item => ["", personName(item.nomineeId, item.nomineeName), item.category, recognitionStatusVn(item.status)])
    ];
    downloadCsvReport("bao-cao-chat-luong-giao-duc-chinh-tri", rows);
    setMessage("Đã xuất báo cáo CSV. Tệp không chứa mật khẩu, đáp án hoặc dữ liệu cá nhân không cần thiết.");
  };

  const submitRemediation = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageRemediation) return;
    const learner = learners.find(item => item.id === remediation.learnerId);
    const topic = topics.find(item => item.id === remediation.topicId);
    if (!learner || !topic || !remediation.action.trim()) { setMessage("Chọn đúng người học, chuyên đề và ghi biện pháp bồi dưỡng."); return; }
    const evidence = remediationEvidenceFor({ learnerId: learner.id, topics, progress, quizAttempts, examAttempts, topicId: topic.id, sourceAttemptId: remediation.sourceAttemptId || undefined });
    if (evidence.candidates.length && !evidence.sourceAttemptId) {
      setMessage("Chọn lượt kiểm tra chính thức làm căn cứ nguồn trước khi ghi nhiệm vụ bồi dưỡng."); return;
    }
    if (records.remediationPlans.some(plan => plan.learnerId === learner.id && plan.topicId === topic.id &&
        (plan.status !== "completed" || (evidence.sourceAttemptId && plan.sourceAttemptId === evidence.sourceAttemptId)))) {
      setMessage("Đã có nhiệm vụ bồi dưỡng cho người học, chuyên đề và lượt nguồn này; hãy cập nhật nhiệm vụ hiện hữu, không tạo trùng."); return;
    }
    const now = new Date().toISOString();
    const plan: RemediationPlan & { unit?: string } = { unit: learner.unitId,
      id: educationQualityService.createId("remediation"),
      learnerId: learner.id,
      learnerName: displayPersonName(learner.fullName),
      topicId: topic.id,
      topicTitle: topic.title,
      reason: remediation.reason.trim() || evidence.summary,
      action: remediation.action.trim(),
      dueDate: remediation.dueDate,
      status: "planned",
      createdBy: user.id,
      unitName: unitLabelOf(learner),
      sourceAttemptId: evidence.sourceAttemptId,
      baselineAttemptId: evidence.sourceAttemptId,
      baselineScore: evidence.baselineScore,
      evidenceSummary: evidence.summary,
      evidenceRefs: JSON.stringify(evidence.evidenceRefs),
      weakTopics: JSON.stringify(evidence.weakTopics.map(w => w.topicTitle)),
      createdAt: now,
      updatedAt: now
    };
    void (async () => {
      const saved = await persist("remediation", plan, { ...records, remediationPlans: [plan, ...records.remediationPlans] }, "Đã lưu nhiệm vụ bồi dưỡng lên máy chủ.");
      // Link plan -> review assignment in the same flow (deduped server-side
      // by learner+topic+source); failure leaves the manual button available.
      if (saved && plan.sourceAttemptId) await assignLinkedReview({ ...plan, ...(saved as any) }, [plan, ...records.remediationPlans]);
    })();
    setRemediation(current => ({ ...current, reason: "", action: "", sourceAttemptId: "" }));
  };

  const updateRemediationStatus = (id: string, status: RemediationPlan["status"]) => {
    if (!canManageRemediation) return;
    const changed = records.remediationPlans.find(item => item.id === id);
    if (!changed) return;
    const cmp = planComparison(changed);
    const completion = status === "completed" ? (completionEvidence[id] || "").trim() : changed.completionEvidence;
    if (status === "completed" && !completion) { setMessage("Ghi minh chứng hoàn thành trước khi xác nhận hoàn thành bồi dưỡng."); return; }
    if (status === "completed" && changed.sourceAttemptId && (!cmp.retestAttemptId || cmp.afterScore === undefined)) {
      setMessage("Chưa có lượt kiểm tra lại riêng đã liên kết với nhiệm vụ bồi dưỡng; chưa thể xác nhận hoàn thành."); return;
    }
    const next = { ...changed, status, updatedAt: new Date().toISOString(), completionEvidence: completion,
      afterScore: changed.afterScore ?? cmp.afterScore, retestAttemptId: changed.retestAttemptId || cmp.retestAttemptId };
    void persist("remediation", next, { ...records, remediationPlans: records.remediationPlans.map(item => item.id === id ? next : item) }, "Đã cập nhật trạng thái bồi dưỡng trên máy chủ.");
  };
  const assignLinkedReview = async (plan: RemediationPlan, basePlans?: RemediationPlan[]) => {
    if (!plan.sourceAttemptId) { setMessage("Nhiệm vụ bồi dưỡng chưa gắn lượt làm bài nguồn để giao ôn tập liên kết."); return; }
    if (plan.reviewAssignmentId) return;
    try {
      const result: any = await militiaService.assignRemedial(plan.sourceAttemptId, plan.topicId, plan.dueDate);
      const assignmentId = result?.assignment?.id || result?.assignmentId || result?.id || result?.data?.assignment?.id || result?.data?.assignmentId;
      if (!assignmentId) { setMessage("Máy chủ chưa trả nhiệm vụ ôn tập liên kết; nhiệm vụ bồi dưỡng vẫn giữ lượt nguồn để giao lại."); return; }
      const next = { ...plan, reviewAssignmentId: assignmentId, status: "in_progress" as const, updatedAt: new Date().toISOString() };
      const base = basePlans || records.remediationPlans;
      await persist("remediation", next, { ...records, remediationPlans: base.map(item => item.id === plan.id ? next : item) },
        result?.deduplicated ? "Nhiệm vụ ôn tập liên kết đã tồn tại; đã gắn vào nhiệm vụ bồi dưỡng, không tạo trùng." : "Đã giao nhiệm vụ ôn tập liên kết cho người học.");
    } catch (error: any) { setMessage(error?.message || "Chưa giao được nhiệm vụ ôn tập liên kết. Nhiệm vụ bồi dưỡng và lượt nguồn đã lưu, có thể giao lại."); }
  };

  const submitReflection = (event: React.FormEvent) => {
    event.preventDefault();
    const topic = topics.find(item => item.id === reflection.topicId);
    if (!topic || !reflection.situationResponse.trim() || !reflection.commitment.trim()) return;
    if (records.reflections.some(item => item.userId === user.id && item.topicId === topic.id
      && item.situationResponse.trim() === reflection.situationResponse.trim() && item.commitment.trim() === reflection.commitment.trim())) {
      setMessage("Nội dung thảo luận này đã được ghi nhận; không tạo bản trùng."); return;
    }
    const existingReflection = records.reflections.find(item => item.userId === user.id && item.topicId === topic.id);
    if (existingReflection?.status === "reviewed") { setMessage("Bài thu hoạch đã được duyệt; không ghi đè trạng thái đã duyệt."); return; }
    const item: QualityReflection = {
      id: existingReflection?.id || `reflection_${user.id}_${topic.id}`, version: existingReflection?.version,
      userId: user.id,
      userName: displayPersonName(user.fullName),
      topicId: topic.id,
      topicTitle: topic.title,
      topicVersion: topic.version || "Hiện hành",
      situationResponse: reflection.situationResponse.trim(),
      commitment: reflection.commitment.trim(),
      status: "submitted" as const,
      createdAt: new Date().toISOString()
    };
    void persist("reflection", item, { ...records, reflections: [item, ...records.reflections] }, "Đã lưu nội dung thảo luận lên máy chủ.");
    setReflection(current => ({ ...current, situationResponse: "", commitment: "" }));
  };

  const reviewReflection = (item: QualityReflection, status: "reviewed" | "returned") => {
    if (!canManageQuality) return;
    const note = (reviewNotes[item.id] || "").trim();
    if (status === "returned" && !note) { setMessage("Ghi nhận xét trước khi trả lại thảo luận để người học bổ sung."); return; }
    const next = { ...item, status, reviewNote: note || item.reviewNote };
    void persist("reflection", next, { ...records, reflections: records.reflections.map(row => row.id === item.id ? next : row) },
      status === "reviewed" ? "Đã duyệt nội dung thảo luận." : "Đã trả lại thảo luận để người học bổ sung.");
  };

  const submitAssessment = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canAssessLearners) return;
    const learner = learners.find(item => item.id === assessment.learnerId);
    if (!learner || !assessment.period.trim() || !assessment.evidence.trim() || !assessment.result.trim()) { setMessage("Chọn đúng người học, ghi kỳ, kết luận và minh chứng đánh giá."); return; }
    const learnerOfficial = officialOf(examAttempts.filter(item => item.userId === learner.id));
    const item: ComprehensiveAssessment & { unit?: string } = { unit: learner.unitId,
      id: educationQualityService.createId("assessment"),
      learnerId: learner.id,
      learnerName: displayPersonName(learner.fullName),
      unitName: unitLabelOf(learner),
      period: assessment.period.trim(),
      result: assessment.result.trim(),
      evidence: assessment.evidence.trim(),
      sourceRefs: JSON.stringify(learnerOfficial.map(item => item.id)),
      assessorName: displayPersonName(user.fullName),
      createdAt: new Date().toISOString()
    };
    void persist("assessment", item, { ...records, assessments: [item, ...records.assessments] }, "Đã lưu đánh giá toàn diện lên máy chủ.");
    setAssessment(current => ({ ...current, evidence: "" }));
  };

  const submitEffectiveness = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canMeasureEffectiveness) return;
    if (!effectiveness.cohort.trim() || !effectiveness.periodStart || !effectiveness.periodEnd || effectiveness.periodEnd < effectiveness.periodStart) {
      setMessage("Ghi đúng nhóm đo và kỳ đo (từ ngày đến ngày)."); return;
    }
    if (!liveMetrics.completionDenominator && !liveMetrics.knowledgeCount && !liveMetrics.remediationDenominator) {
      setMessage("Chưa có chỉ số thật trong kỳ (nhiệm vụ đến hạn, kiểm tra chính thức hoặc nhiệm vụ bồi dưỡng) để ghi mốc hiệu quả."); return;
    }
    const item: EffectivenessSnapshot = {
      id: educationQualityService.createId("effectiveness"),
      cohort: effectiveness.cohort.trim(),
      phase: effectiveness.phase,
      measuredAt: effectiveness.measuredAt,
      periodStart: effectiveness.periodStart,
      periodEnd: effectiveness.periodEnd,
      source: liveMetrics.source,
      completionNumerator: liveMetrics.completionDenominator ? liveMetrics.completionNumerator : undefined,
      completionDenominator: liveMetrics.completionDenominator || undefined,
      completionRate: liveMetrics.completionRate ?? undefined,
      knowledgeScoreSum: liveMetrics.knowledgeCount ? liveMetrics.knowledgeScoreSum : undefined,
      knowledgeCount: liveMetrics.knowledgeCount || undefined,
      knowledgeScore: liveMetrics.knowledgeScore ?? undefined,
      remediationNumerator: liveMetrics.remediationDenominator ? liveMetrics.remediationNumerator : undefined,
      remediationDenominator: liveMetrics.remediationDenominator || undefined,
      remediationRate: liveMetrics.remediationRate ?? undefined,
      note: effectiveness.note.trim(),
      createdBy: user.id
    };
    void persist("effectiveness", item, { ...records, effectiveness: [item, ...records.effectiveness] }, "Đã lưu mốc đo hiệu quả lên máy chủ.");
  };

  const submitRecognition = (event: React.FormEvent) => {
    event.preventDefault();
    const nominee = canManageQuality ? learners.find(item => item.id === recognition.nomineeId) : user;
    if (!nominee || !recognition.evidence.trim() || !recognition.period.trim()) { setMessage("Chọn đúng người học, ghi kỳ và minh chứng thi đua."); return; }
    if (records.recognitions.some(item => item.nomineeId === nominee.id && item.category === recognition.category && item.period === recognition.period && item.status !== "revoked")) {
      setMessage("Đã có đề xuất/ghi nhận cùng nội dung và kỳ cho người học này."); return;
    }
    const item: RecognitionRecord = {
      id: educationQualityService.createId("recognition"),
      nomineeId: nominee.id,
      nomineeName: displayPersonName(nominee.fullName),
      category: recognition.category,
      period: recognition.period.trim(),
      evidence: recognition.evidence.trim(),
      status: "proposed",
      proposedBy: user.id,
      createdAt: new Date().toISOString()
    };
    void persist("recognition", item, { ...records, recognitions: [item, ...records.recognitions] }, "Đã lưu đề xuất thi đua lên máy chủ. Việc biểu dương cần cấp có thẩm quyền phê duyệt, không tự động khen thưởng.");
    setRecognition(current => ({ ...current, evidence: "" }));
  };

  const updateRecognitionStatus = (id: string, status: RecognitionRecord["status"]) => {
    if (!canApproveRecognition) return;
    const changed = records.recognitions.find(item => item.id === id);
    if (!changed) return;
    if (changed.status === "announced" && status !== "revoked") { setMessage("Thành tích đã biểu dương không phê duyệt lại."); return; }
    if (changed.status === status) return;
    const next = { ...changed, status };
    void persist("recognition", next, { ...records, recognitions: records.recognitions.map(item => item.id === id ? next : item) }, "Đã cập nhật trạng thái thi đua trên máy chủ.");
  };

  return (
    <section className="space-y-3" id="political-education-quality-center">
      {canManageQuality && <header className="flex justify-end">
        <details className="relative"><summary className="flex min-h-11 cursor-pointer items-center rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-sm font-bold">Báo cáo chất lượng</summary><div className="mt-2 flex flex-wrap gap-2"><Button type="button" variant="secondary" leftIcon={<Download size={17} aria-hidden="true" />} onClick={exportReport}>{canManageQuality ? "Xuất báo cáo đơn vị" : "Xuất báo cáo cá nhân"}</Button><Button type="button" variant="secondary" leftIcon={<Printer size={17} aria-hidden="true" />} onClick={() => window.print()}>In báo cáo</Button></div></details>
      </header>}

      {message && <div role="status" className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{message}</div>}
      {recordsLoading && <p role="status" className="text-sm font-semibold text-[var(--app-color-text-muted)]">Đang tải hồ sơ chất lượng…</p>}
      {!recordsLoading && recordsError && <div role="alert" className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">Chưa tải được hồ sơ. <button type="button" onClick={() => setReloadKey(key => key + 1)} className="ml-2 min-h-11 rounded-[9px] border bg-white px-3 font-extrabold">Tải lại</button></div>}

      {canManageQuality && assignmentReportState === "error" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">
          <span>Chưa tải được báo cáo nhiệm vụ từ máy chủ. Đây là lỗi tải, không phải 0 nhiệm vụ.</span>
          <button type="button" onClick={() => setReloadKey(key => key + 1)} className="min-h-11 rounded-[9px] border bg-white px-3 font-extrabold">Tải lại</button>
        </div>
      )}

      <nav className="grid grid-cols-3 gap-2 pb-1 sm:flex sm:flex-wrap" aria-label="Chức năng chất lượng giáo dục chính trị">
        {visibleTabs.map(item => {
          const Icon = item.icon;
          const selected = tab === item.id;
          return (
            <button key={item.id} type="button" aria-current={selected ? "page" : undefined} aria-pressed={selected} onClick={() => { setTab(item.id); setDiscussionPage(1); }}
              className={`flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-[10px] border px-2 text-center text-sm font-bold [overflow-wrap:anywhere] sm:justify-start sm:gap-2 sm:px-3 ${selected ? "app-tab-selected font-extrabold" : "border-[var(--app-color-border)] bg-[var(--app-color-surface)] text-[var(--app-color-text-secondary)]"}`}>
              <span aria-hidden="true" className="inline-flex"><Icon size={17} /></span>{item.label}
            </button>
          );
        })}
      </nav>

      {tab === "overview" && (
        <div className="space-y-3">
          {exams.length > 0 && (
            <label className="block max-w-md text-sm font-bold">Kỳ kiểm tra chính thức (30 ngày)
              <select aria-label="Kỳ kiểm tra chính thức" className={`${inputClass} mt-1`} value={officialExamId}
                onChange={event => setOfficialExamId(event.target.value)}>
                <option value="">Tất cả kỳ kiểm tra</option>
                {officialExamOptions.map((e, index) => <option key={e.id} value={e.id}>{officialExamLabels[index]}</option>)}
              </select>
            </label>
          )}
          {officialLoadNote && <div role="alert" className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950">{officialLoadNote}{(canManageQuality ? unitSummary : ownSummary).count ? " Số liệu chính thức bên dưới là bản đã tải trước đó, có thể chưa cập nhật." : ""}</div>}
          <div className={`grid gap-3 sm:grid-cols-2 ${canManageQuality ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
            {(canManageQuality ? [
              ["Hoàn thành nhiệm vụ đến hạn", unitCompletionValue, unitCompletionDetail],
              ["Điểm kiểm tra chính thức (30 ngày)", examAttemptsLoadError && !unitSummary.count ? "Chưa tải được" : unitAverageScore === undefined ? "Chưa có" : formatViScore(unitAverageScore), officialSummaryText(unitSummary)],
              ["Học viên cần theo dõi", String(learnerRisks.length), `${learnerRisks.length}/${riskScopeLearners.length} quân số hiện tại thuộc phạm vi`],
              ["Bồi dưỡng đang mở", String(visibleRemediationPlans.filter(plan => plan.status !== "completed").length), `${visibleRemediationPlans.filter(plan => plan.status === "completed").length}/${visibleRemediationPlans.length} nhiệm vụ bồi dưỡng đã hoàn thành`]
            ] : [
              ["Hoàn thành nhiệm vụ đến hạn của tôi", ownCompletion.rate === null ? "Chưa có nhiệm vụ đến hạn" : formatPercentVi(ownCompletion.rate), `${ownCompletion.numerator}/${ownCompletion.denominator} nhiệm vụ bắt buộc đã đến hạn`],
              ["Điểm kiểm tra chính thức của tôi (30 ngày)", examAttemptsLoadError && !ownSummary.count ? "Chưa tải được" : averageScore === undefined ? "Chưa có" : formatViScore(averageScore), officialSummaryText(ownSummary)],
              ["Việc cần xử lý", String(ownAttentionTopics.length), "Bài duy nhất quá hạn, sắp đến hạn hoặc cần ôn"]
            ]).map(([label, value, helper]) => (
              <article key={label} className={cardClass}>
                <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">{label}</p>
                <p className="mt-2 text-3xl font-extrabold text-[var(--app-color-text-primary)]">{value}</p>
                <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">{helper}</p>
              </article>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
            <section className={cardClass} aria-labelledby="weak-topics-title">
              <h3 id="weak-topics-title" className="text-lg font-extrabold">Nội dung cần củng cố, giảng lại</h3>
              <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Từ câu sai và bài cần ôn; không kết luận về tư tưởng hay kỷ luật.</p>
              <div className="mt-3 divide-y divide-[var(--app-color-divider)]">
                {weakTopicRows.length ? weakTopicRows.slice(0, 8).map(row => (
                  <div key={row.topic.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div><p className="font-bold">{row.topic.title}</p>
                      <p className="text-sm text-[var(--app-color-text-muted)]">{row.lowAttempts} lượt điểm dưới 6 · {row.needReview} lượt cần ôn</p></div>
                    <Button type="button" size="sm" variant="secondary" onClick={() => canManageQuality ? setTab("remediation") : onNavigate?.("learning", row.topic)}>
                      {canManageQuality ? "Lập bồi dưỡng" : "Ôn lại bài"}
                    </Button>
                  </div>
                )) : <p className="py-3 text-sm text-[var(--app-color-text-muted)]">Chưa phát hiện nội dung yếu từ dữ liệu hiện có.</p>}
              </div>
            </section>

            <section className={cardClass} aria-labelledby="attention-title">
              <h3 id="attention-title" className="flex items-center gap-2 text-lg font-extrabold"><CalendarClock size={20} /> Việc cần xử lý</h3>
              <div className="mt-3 space-y-3 text-sm">
                {canManageQuality && learnerRisks.slice(0, 6).map((item, index) => (
                  <div key={item.learner.id} className="rounded-[10px] border border-amber-200 bg-amber-50 p-3">
                    <strong className="break-words [overflow-wrap:anywhere]">{learnerRiskLabels[index]}</strong>
                    <p className="mt-1 break-words text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{learnerDetailOf(item.learner)}</p>
                    <p className="mt-1 text-[var(--app-color-text-muted)]">{item.inactive ? "Chưa có hoạt động học. " : `Hoàn thành ${item.completed}/${requiredTopics.length || "--"} bài. `}{item.overdue ? `${item.overdue} bài quá hạn. ` : ""}{item.weakAttempts ? `${item.weakAttempts} lượt điểm dưới 6.` : ""}</p>
                  </div>
                ))}
                {!canManageQuality && ownAttentionTopics.map(({ topic, reasons }) => <button key={topic.id} type="button" onClick={() => onNavigate?.("learning", topic)} className={`block w-full rounded-[10px] border p-3 text-left ${reasons.includes("Quá hạn") ? "border-red-200 bg-red-50" : reasons.includes("Sắp đến hạn") ? "border-amber-200 bg-amber-50" : "border-[var(--app-color-border)]"}`}><strong>{reasons.join(" · ")}:</strong> <span className="break-words [overflow-wrap:anywhere]">{topic.title}</span></button>)}
                {(canManageQuality ? learnerRisks.length === 0 : ownAttentionTopics.length === 0) && <p className="text-[var(--app-color-text-muted)]">{canManageQuality ? "Chưa phát hiện học viên cần theo dõi từ dữ liệu hiện có." : "Chưa phát hiện bài quá hạn, sắp đến hạn hoặc nội dung cần ôn từ dữ liệu hiện có."}</p>}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === "remediation" && (
        <div className={canManageRemediation ? "grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]" : "grid gap-4"}>
          {canManageRemediation && <form onSubmit={submitRemediation} className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-extrabold">Nhiệm vụ bồi dưỡng</h3>
            <div><label className={labelClass} htmlFor="remediation-learner">Học viên cần bồi dưỡng</label>
              <select id="remediation-learner" className={inputClass} value={remediation.learnerId} onChange={event => setRemediation({ ...remediation, learnerId: event.target.value, sourceAttemptId: "" })}>
                {learners.map((learner, index) => <option key={learner.id} value={learner.id}>{learnerOptionLabels[index]}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="remediation-topic">Bài học, chuyên đề bồi dưỡng</label>
              <select id="remediation-topic" className={inputClass} value={remediation.topicId} onChange={event => setRemediation({ ...remediation, topicId: event.target.value, sourceAttemptId: "" })}>
                {topics.map((topic, index) => <option key={topic.id} value={topic.id}>{topicOptionLabels[index]}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="remediation-source">Lượt kiểm tra nguồn</label>
              <select id="remediation-source" className={inputClass} value={remediation.sourceAttemptId}
                onChange={event => setRemediation({ ...remediation, sourceAttemptId: event.target.value })}>
                <option value="">{formEvidence.candidates.length ? "Chọn lượt kiểm tra chính thức làm căn cứ" : "Chưa có lượt kiểm tra chính thức đủ điều kiện"}</option>
                {uniqueDisplayLabels(formEvidence.candidates.map(c => ({
                  label: `${c.examTitle} — ${formatViScore(c.score)}${c.submittedAt ? ` — ${dateLabel(c.submittedAt)}` : ""}${c.classification ? ` — ${c.classification}` : ""}`,
                  detail: c.classification || ""
                }))).map((label, index) => (
                  <option key={formEvidence.candidates[index].attemptId} value={formEvidence.candidates[index].attemptId}>{label}</option>
                ))}
              </select></div>
            <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
              <strong>Căn cứ từ dữ liệu của người học:</strong>{" "}
              {cleanNote(formEvidence.summary)}
            </div>
            <div><label className={labelClass} htmlFor="remediation-reason">Căn cứ bổ sung (nếu có)</label>
              <textarea id="remediation-reason" required rows={3} className={inputClass} value={remediation.reason} onChange={event => setRemediation({ ...remediation, reason: event.target.value })} placeholder="Để trống nếu dùng căn cứ hệ thống ở trên" /></div>
            <div><label className={labelClass} htmlFor="remediation-action">Biện pháp bồi dưỡng</label>
              <textarea id="remediation-action" required rows={3} className={inputClass} value={remediation.action} onChange={event => setRemediation({ ...remediation, action: event.target.value })} placeholder="Học lại, trao đổi, giao bài bổ sung, kiểm tra lại" /></div>
            <div><label className={labelClass} htmlFor="remediation-due">Hạn hoàn thành</label>
              <ViDateInput id="remediation-due" required className={inputClass} value={remediation.dueDate} onChange={v => setRemediation({ ...remediation, dueDate: v })} /></div>
            <Button type="submit" variant="primary" className="w-full">Ghi nhiệm vụ bồi dưỡng</Button>
          </form>}

          <section className={cardClass}>
            <h3 className="flex items-center gap-2 text-lg font-extrabold"><Users size={20} /> Theo dõi bồi dưỡng</h3>
            {canManageQuality && learnerRisks.length > 0 && (
              <div className="mt-3 space-y-2">
                {learnerRisks.slice(0, 8).map((item, index) => (
                  <div key={item.learner.id} className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
                    <strong className="break-words [overflow-wrap:anywhere]">{learnerRiskLabels[index]}</strong>
                    <p className="mt-1 break-words text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{learnerDetailOf(item.learner)}</p>
                    <p className="mt-1 text-[var(--app-color-text-muted)]">
                      {item.inactive ? "Chưa có hoạt động học. " : `Hoàn thành ${item.completed}/${requiredTopics.length || "--"} bài bắt buộc. `}
                      {item.overdue ? `${item.overdue} bài quá hạn. ` : ""}
                      {item.weakAttempts ? `${item.weakAttempts} lượt điểm dưới 6.` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 space-y-3">
              {dedupeAttemptsByIdentity(examAttempts)
                .filter((a:any)=>a.remediationAssignmentId&&a.baselineAttemptId&&["submitted","graded","reviewed"].includes(a.status)
                  &&resolveAttemptKind(a,exams)==="official"&&a.gradedByBackend!==false&&Number.isFinite(Number(a.score)))
                .filter((a:any)=>canManageQuality||a.userId===user.id)
                .filter((a:any,index:number,rows:any[])=>rows.findIndex(x=>x.remediationAssignmentId===a.remediationAssignmentId)===index)
                .filter((a:any)=>!visibleRemediationPlans.some(plan=>plan.reviewAssignmentId===a.remediationAssignmentId
                  ||(plan.learnerId===a.userId&&plan.sourceAttemptId&&String(plan.sourceAttemptId)===String(a.baselineAttemptId))))
                .map((a:any)=>{const base=attemptMap.get(String(a.baselineAttemptId));
                  const validBase=base&&String(base.id)!==String(a.id)&&Number.isFinite(Number(base.score))?base:undefined;
                  const delta=validBase?Math.round((Number(a.score)-Number(validBase.score))*10)/10:null;
                  return <article key={a.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm"><strong>{displayPersonName(users.find(u=>u.id===a.userId)?.fullName||a.userId)}</strong><p className="mt-1"><strong>Điểm trước:</strong> {validBase?formatViScore(Number(validBase.score)):"Chưa có"} · <strong>Điểm kiểm tra lại:</strong> {formatViScore(Number(a.score))}{delta!==null?` (${delta>=0?"+":""}${formatViNumber(delta, 1)})`:""}</p><p className="mt-1 text-[var(--app-color-text-muted)]">Lượt kiểm tra lại riêng biệt; kết quả gốc giữ nguyên.</p></article>;})}
              {visibleRemediationPlans.length ? visibleRemediationPlans.map(plan => (
                <article key={plan.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><strong>{remediationLearnerName(plan)}</strong><p className="mt-1">{remediationTopicTitle(plan)}</p></div>
                    <span className="rounded-full bg-[var(--app-color-surface-soft)] px-2 py-1 text-xs font-bold">
                      {remediationStatusVn(plan.status)}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--app-color-text-muted)]">
                    {unitLabelOf(users.find(item => item.id === plan.learnerId))}{plan.unitName ? ` · ${plan.unitName}` : ""} · Người lập: {personName(plan.createdBy, "Cán bộ quản lý")}
                  </p>
                  <p className="mt-2 text-[var(--app-color-text-muted)]"><strong>Căn cứ:</strong> {cleanNote(plan.evidenceSummary || plan.reason)}</p>
                  {plan.reason && plan.evidenceSummary && plan.reason !== plan.evidenceSummary && <p className="mt-1 text-[var(--app-color-text-muted)]"><strong>Ghi chú cán bộ:</strong> {cleanNote(plan.reason)}</p>}
                  <p className="mt-1 text-[var(--app-color-text-muted)]"><strong>Biện pháp:</strong> {cleanNote(plan.action)} · Hạn {dateLabel(plan.dueDate)}</p>
                  {(() => { const cmp = planComparison(plan); const delta = cmp.delta ?? (cmp.beforeScore !== undefined && cmp.afterScore !== undefined ? Math.round((cmp.afterScore - cmp.beforeScore) * 10) / 10 : undefined);
                    return <p className="mt-1 text-[var(--app-color-text-muted)]">
                    <strong>Trước bồi dưỡng:</strong> {cmp.beforeScore === undefined ? "Chưa có điểm nguồn" : formatViScore(Number(cmp.beforeScore))}
                    {" · "}<strong>Sau bồi dưỡng:</strong> {cmp.afterScore === undefined ? "Chưa có lượt kiểm tra lại" : formatViScore(Number(cmp.afterScore))}
                    {delta !== undefined ? ` (${delta >= 0 ? "+" : ""}${formatViNumber(delta, 1)})` : ""}
                  </p>; })()}
                  {plan.completionEvidence && <p className="mt-1 text-[var(--app-color-text-muted)]"><strong>Minh chứng hoàn thành:</strong> {cleanNote(plan.completionEvidence)}</p>}
                  {canManageRemediation && plan.status !== "completed" && (
                    <div className="mt-3">
                      <label className={labelClass} htmlFor={`completion-evidence-${plan.id}`}>Minh chứng hoàn thành</label>
                      <input id={`completion-evidence-${plan.id}`} className={inputClass} value={completionEvidence[plan.id] || ""}
                        onChange={event => setCompletionEvidence({ ...completionEvidence, [plan.id]: event.target.value })}
                        placeholder="Kết quả ôn/kiểm tra lại, nội dung đã nắm" />
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canManageRemediation && plan.status === "planned" && <Button type="button" size="sm" variant="secondary" onClick={() => updateRemediationStatus(plan.id, "in_progress")}>Bắt đầu bồi dưỡng</Button>}
                    {canManageRemediation && plan.status !== "completed" && plan.sourceAttemptId && !plan.reviewAssignmentId && <Button type="button" size="sm" variant="secondary" onClick={() => void assignLinkedReview(plan)}>Giao ôn tập liên kết</Button>}
                    {canManageRemediation && (plan.status === "planned" || plan.status === "in_progress") && <Button type="button" size="sm" variant="secondary" onClick={() => setPendingConfirm({ title: "Chuyển sang kiểm tra lại?", description: "Nhiệm vụ bồi dưỡng sẽ chuyển sang giai đoạn kiểm tra lại. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.", confirmLabel: "Chuyển kiểm tra lại", onConfirm: () => updateRemediationStatus(plan.id, "retest") })}>Chuyển kiểm tra lại</Button>}
                    {plan.status === "retest" && <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate?.("exams")}>Kiểm tra lại</Button>}
                    <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate?.("quiz")}>Ôn tập</Button>
                    {canManageRemediation && (plan.status === "in_progress" || plan.status === "retest") && <Button type="button" size="sm" variant="secondary" onClick={() => setPendingConfirm({ title: "Xác nhận hoàn thành bồi dưỡng?", description: "Nhiệm vụ bồi dưỡng sẽ chuyển sang hoàn thành theo minh chứng đã ghi. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.", confirmLabel: "Xác nhận hoàn thành", onConfirm: () => updateRemediationStatus(plan.id, "completed") })}>Xác nhận hoàn thành</Button>}
                  </div>
                </article>
              )) : <EmptyState title="Chưa có nhiệm vụ bồi dưỡng" />}
            </div>
          </section>
        </div>
      )}

      {tab === "discussion" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitReflection} className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-extrabold">Thảo luận, liên hệ thực tiễn</h3>
            <div><label className={labelClass} htmlFor="reflection-topic">Bài học thảo luận</label>
              <select id="reflection-topic" className={inputClass} value={reflection.topicId} onChange={event => setReflection({ ...reflection, topicId: event.target.value })}>
                {topics.map((topic, index) => <option key={topic.id} value={topic.id}>{topicOptionLabels[index]}</option>)}
              </select></div>
            {topics.find(topic => topic.id === reflection.topicId)?.situation && (
              <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm"><strong>Tình huống:</strong> {topics.find(topic => topic.id === reflection.topicId)?.situation}</div>
            )}
            {(topics.find(topic => topic.id === reflection.topicId)?.discussionQuestions || []).length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--app-color-text-muted)]">
                {topics.find(topic => topic.id === reflection.topicId)?.discussionQuestions?.map(question => <li key={question}>{question}</li>)}
              </ul>
            )}
            <div><label className={labelClass} htmlFor="reflection-response">Nhận thức và cách xử lý tình huống</label>
              <textarea id="reflection-response" required rows={5} className={inputClass} value={reflection.situationResponse} onChange={event => setReflection({ ...reflection, situationResponse: event.target.value })} /></div>
            <div><label className={labelClass} htmlFor="reflection-commitment">Liên hệ trách nhiệm và cam kết hành động</label>
              <textarea id="reflection-commitment" required rows={4} className={inputClass} value={reflection.commitment} onChange={event => setReflection({ ...reflection, commitment: event.target.value })} /></div>
            <Button type="submit" variant="primary" className="w-full">Ghi nội dung thảo luận</Button>
          </form>
          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">Nội dung đã ghi</h3>
            <div className="mt-3 space-y-3">
              {visibleReflections.length ? discussionView.rows.map((item, index) => (
                <article key={item.id} aria-label={`Thảo luận: ${discussionLabels[index]}`} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <strong className="break-words [overflow-wrap:anywhere]">{discussionLabels[index]}</strong>
                    <span className="rounded-full bg-[var(--app-color-surface-soft)] px-2 py-1 text-xs font-bold">{REFLECTION_STATUS_VN[item.status || "submitted"] || "Đã nộp, chờ duyệt"}</span>
                  </div>
                  <p className="mt-1 text-[var(--app-color-text-muted)]">{personName(item.userId, item.userName)} · {qualityDateLabel(item.createdAt, true)}{item.topicVersion ? ` · Phiên bản bài: ${item.topicVersion}` : ""}</p>
                  <p className="mt-2 whitespace-pre-line">{item.situationResponse}</p>
                  <p className="mt-2 whitespace-pre-line"><strong>Cam kết:</strong> {item.commitment}</p>
                  {item.reviewNote && <p className="mt-2 whitespace-pre-line text-[var(--app-color-text-muted)]"><strong>Nhận xét duyệt:</strong> {cleanNote(item.reviewNote)}</p>}
                  {canManageQuality && item.userId !== user.id && (item.status || "submitted") === "submitted" && (
                    <div className="mt-3 space-y-2">
                      <label className={labelClass} htmlFor={`review-note-${item.id}`}>Nhận xét duyệt</label>
                      <input id={`review-note-${item.id}`} className={inputClass} value={reviewNotes[item.id] || ""} onChange={event => setReviewNotes({ ...reviewNotes, [item.id]: event.target.value })} placeholder="Nhận xét khi duyệt hoặc lý do trả lại bổ sung" />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="secondary" onClick={() => reviewReflection(item, "reviewed")}>Duyệt</Button>
                        <Button type="button" size="sm" variant="secondary" onClick={() => reviewReflection(item, "returned")}>Trả lại bổ sung</Button>
                      </div>
                    </div>
                  )}
                </article>
              )) : <EmptyState title="Chưa có nội dung thảo luận" />}
              {visibleReflections.length > 0 && <PaginationControls {...discussionView} label="nội dung thảo luận" onPageChange={setDiscussionPage} />}
              {!canManageQuality && visibleReflections.length > 0 && <p className="text-sm text-[var(--app-color-text-muted)]">Lịch sử thảo luận của đồng chí: {visibleReflections.length} nội dung · {visibleReflections.filter(item => item.status === "reviewed").length} đã duyệt · {visibleReflections.filter(item => item.status === "returned").length} trả lại bổ sung.</p>}
            </div>
          </section>
        </div>
      )}

      {tab === "assessment" && (
        <div className={canAssessLearners ? "grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]" : "grid gap-4"}>
          {canAssessLearners && <form onSubmit={submitAssessment} className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-extrabold">Đánh giá toàn diện</h3>
            <p className="text-sm text-[var(--app-color-text-muted)]">Kết luận phải kèm minh chứng thật, không suy từ thang điểm.</p>
            <div><label className={labelClass} htmlFor="assessment-learner">Học viên được đánh giá</label>
              <select id="assessment-learner" className={inputClass} value={assessment.learnerId} onChange={event => setAssessment({ ...assessment, learnerId: event.target.value })}>
                {learners.map((learner, index) => <option key={`${learner.id}-${index}`} value={learner.id}>{assessmentLearnerOptionLabels[index]}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="assessment-period">Kỳ đánh giá</label>
              <input id="assessment-period" required className={inputClass} value={assessment.period} onChange={event => setAssessment({ ...assessment, period: event.target.value })} placeholder="Ví dụ: Quý I năm 2026" /></div>
            <div><label className={labelClass} htmlFor="assessment-result">Kết luận đánh giá</label>
              <select id="assessment-result" className={inputClass} value={assessment.result} onChange={event => setAssessment({ ...assessment, result: event.target.value })}>
                <option>Hoàn thành nhiệm vụ học tập theo minh chứng đã ghi</option>
                <option>Có tiến bộ sau bồi dưỡng theo minh chứng đã ghi</option>
                <option>Cần tiếp tục bồi dưỡng theo minh chứng đã ghi</option>
                <option>Chưa đủ minh chứng để kết luận</option>
              </select></div>
            <div><label className={labelClass} htmlFor="assessment-evidence">Minh chứng, nhận xét</label>
              <textarea id="assessment-evidence" required rows={4} className={inputClass} value={assessment.evidence} onChange={event => setAssessment({ ...assessment, evidence: event.target.value })} /></div>
            <Button type="submit" variant="primary" className="w-full">Ghi đánh giá</Button>
          </form>}
          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">Kết quả đã ghi</h3>
            <div className="mt-3 space-y-3">
              {visibleAssessments.length ? visibleAssessments.map((item, index) => (
                <article key={item.id} aria-label={`Đánh giá: ${assessmentLabels[index]}`} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <strong>{assessmentLabels[index]}</strong>
                  <p className="mt-1 text-[var(--app-color-text-muted)]">{item.unitName || unitLabelOf(users.find(person => person.id === item.learnerId))}</p>
                  <p className="mt-2"><strong>Kết luận:</strong> {item.result || "Bản ghi cũ chưa có kết luận kèm minh chứng"}</p>
                  <p className="mt-2 whitespace-pre-line text-[var(--app-color-text-muted)]">{cleanNote(item.evidence)}</p>
                  <p className="mt-1 text-xs text-[var(--app-color-text-muted)]">Người ghi: {item.assessorName}</p>
                </article>
              )) : <EmptyState title="Chưa có đánh giá toàn diện" description={canAssessLearners ? "Ghi kết luận kèm minh chứng kết quả học tập, bồi dưỡng và nhiệm vụ đã quan sát." : "Đánh giá của chính trị viên, lãnh đạo về đồng chí sẽ hiển thị tại đây khi được công bố."} />}
            </div>
          </section>
        </div>
      )}

      {tab === "effectiveness" && canManageQuality && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitEffectiveness} className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-extrabold">Ghi mốc đo hiệu quả</h3>
            <div><label className={labelClass} htmlFor="effectiveness-cohort">Đơn vị, nhóm thí điểm</label>
              <input id="effectiveness-cohort" required className={inputClass} value={effectiveness.cohort} onChange={event => setEffectiveness({ ...effectiveness, cohort: event.target.value })} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelClass} htmlFor="effectiveness-phase">Mốc đo</label>
                <select id="effectiveness-phase" className={inputClass} value={effectiveness.phase} onChange={event => setEffectiveness({ ...effectiveness, phase: event.target.value as EffectivenessSnapshot["phase"] })}>
                  <option value="baseline">Đầu vào</option><option value="follow_up">Đầu ra</option>
                </select></div>
              <div><label className={labelClass} htmlFor="effectiveness-date">Ngày đo</label>
                <ViDateInput id="effectiveness-date" required className={inputClass} value={effectiveness.measuredAt} onChange={v => setEffectiveness({ ...effectiveness, measuredAt: v })} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelClass} htmlFor="effectiveness-from">Kỳ đo từ ngày</label>
                <ViDateInput id="effectiveness-from" required className={inputClass} value={effectiveness.periodStart} onChange={v => setEffectiveness({ ...effectiveness, periodStart: v })} /></div>
              <div><label className={labelClass} htmlFor="effectiveness-to">Đến ngày</label>
                <ViDateInput id="effectiveness-to" required className={inputClass} value={effectiveness.periodEnd} onChange={v => setEffectiveness({ ...effectiveness, periodEnd: v })} /></div>
            </div>
            <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm space-y-1">
              <p><strong>Chỉ số thật trong kỳ (hệ thống tự tính, không nhập tay):</strong></p>
              <p>Hoàn thành nhiệm vụ đến hạn: {canManageQuality && unitCompletion.state !== "ok" ? unitCompletionValue : liveMetrics.completionDenominator ? `${liveMetrics.completionNumerator}/${liveMetrics.completionDenominator} (${formatPercentVi(liveMetrics.completionRate || 0)})` : "Chưa có nhiệm vụ bắt buộc đến hạn"}</p>
              <p>Điểm kiểm tra chính thức: {liveMetrics.knowledgeCount ? `tổng ${formatViNumber(liveMetrics.knowledgeScoreSum, 1)} điểm / ${liveMetrics.knowledgeCount} lượt = ${formatViNumber(liveMetrics.knowledgeScore, 1)} điểm` : "Chưa có lượt kiểm tra chính thức trong kỳ"} (kỳ đo {dateLabel(effectiveness.periodStart)} – {dateLabel(effectiveness.periodEnd)}, phạm vi Ban CHQS xã Yên Thế gồm lịch sử người đã ra khỏi lực lượng; kỳ khóa sổ ngoài phạm vi không cộng)</p>
              <p>Hoàn thành bồi dưỡng: {liveMetrics.remediationDenominator ? `${liveMetrics.remediationNumerator}/${liveMetrics.remediationDenominator} nhiệm vụ (${formatPercentVi(liveMetrics.remediationRate || 0)})` : "Chưa có nhiệm vụ bồi dưỡng"}</p>
              <p className="text-[var(--app-color-text-muted)]">Nguồn: {liveMetrics.source}. Không dùng thang điểm tự đặt và không kết luận hiệu quả khi chưa đủ mốc đầu vào/đầu ra cùng kỳ đo, cùng nguồn.</p>
            </div>
            <div><label className={labelClass} htmlFor="effectiveness-note">Phương pháp, phạm vi đo</label>
              <textarea id="effectiveness-note" rows={3} className={inputClass} value={effectiveness.note} onChange={event => setEffectiveness({ ...effectiveness, note: event.target.value })} /></div>
            <Button type="submit" variant="primary" className="w-full">Ghi mốc đo</Button>
          </form>

          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">So sánh đầu vào, đầu ra</h3>
            {!baseline || !followUp ? (
              <div className="mt-3"><EmptyState title="Chưa đủ dữ liệu để kết luận hiệu quả" description="Cần ghi mốc đầu vào trước thí điểm và mốc đầu ra sau thí điểm bằng cùng phương pháp đo." /></div>
            ) : (
              <div className="app-table-scroll mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng chất lượng, cuộn ngang để xem thêm cột">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead><tr className="border-b border-[var(--app-color-divider)]"><th scope="col" className="py-2">Chỉ tiêu</th><th scope="col">Đầu vào</th><th scope="col">Đầu ra</th><th scope="col">Chênh lệch</th></tr></thead>
                  <tbody>
                    {effectivenessRows.map(([label, field, unit, detail]) => {
                      const before = baseline[field] as number | undefined;
                      const after = followUp[field] as number | undefined;
                      const delta = before === undefined || after === undefined ? undefined : after - before;
                      return <tr key={field} className="border-b border-[var(--app-color-divider)]">
                        <td className="py-3 font-bold">{label}</td>
                        <td>{before === undefined ? "Chưa đo" : `${before} ${unit}`}<span className="block text-xs text-[var(--app-color-text-muted)]">{detail(baseline)}</span></td>
                        <td>{after === undefined ? "Chưa đo" : `${after} ${unit}`}<span className="block text-xs text-[var(--app-color-text-muted)]">{detail(followUp)}</span></td>
                        <td className={delta === undefined ? "" : delta >= 0 ? "font-bold text-emerald-700" : "font-bold text-red-700"}>{delta === undefined ? "--" : `${delta > 0 ? "+" : ""}${formatViNumber(delta, 1)}`}</td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4 space-y-2 text-sm">
              {records.effectiveness.map(item => (
                <div key={item.id} className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3">
                  <strong>{item.cohort} · {item.phase === "baseline" ? "Đầu vào" : "Đầu ra"}</strong>
                  <p className="mt-1 text-[var(--app-color-text-muted)]">Kỳ {dateLabel(item.periodStart)} – {dateLabel(item.periodEnd)} · Nguồn: {item.source || "Chưa ghi nguồn"}{item.note ? ` · ${cleanNote(item.note)}` : ""}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}


      {tab === "recognition" && (
        <section className={cardClass}>
          <h3 className="text-lg font-extrabold">Ghi nhận kết quả, biểu dương</h3>
          <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Cán bộ có thẩm quyền quyết định; phần mềm không tự động khen thưởng, kỷ luật hay kết luận tư tưởng.</p>
          {canManageQuality && (
            <div className="mt-3 space-y-3">
              <div>
                <label className={labelClass} htmlFor="candidate-unit">Lọc ứng viên theo đơn vị/thôn</label>
                <select id="candidate-unit" className={inputClass} value={candidateUnit} onChange={event => setCandidateUnit(event.target.value)}>
                  <option value="">Tất cả đơn vị/thôn</option>
                  {(() => {
                    const units = [...new Set(achievements.candidates.map((c: any) => c.unit || unitLabelOf(users.find(u => u.id === c.learnerId))))] as string[];
                    const labels = uniqueDisplayLabels(units.map(unit => ({ label: unit || "Đơn vị chưa ghi" })));
                    return units.map((unit, index) => <option key={`${unit}-${index}`} value={unit}>{labels[index]}</option>);
                  })()}
                </select>
              </div>
              {achievements.candidates
                .filter((c: any) => !candidateUnit || (c.unit || unitLabelOf(users.find(u => u.id === c.learnerId))) === candidateUnit)
                .map((c: any) => (
                <article key={c.learnerId} aria-label={`Ứng viên thi đua: ${personName(c.learnerId, c.learnerName)} — ${c.unit || unitLabelOf(users.find(u => u.id === c.learnerId))}`} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <strong>{personName(c.learnerId, c.learnerName)}</strong>
                  <p className="text-[var(--app-color-text-muted)]">{c.unit || unitLabelOf(users.find(u => u.id === c.learnerId))}</p>
                  <p>Hoàn thành {c.metrics.requiredCompleted}/{c.metrics.requiredTotal} nhiệm vụ · Điểm chính thức cao nhất {c.metrics.bestOfficialScore ?? "—"} · Tiến bộ {c.metrics.progressDelta ?? "—"}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(c.basis || []).map((b: any) => (
                      <Button key={b.type} size="sm" variant="secondary" onClick={async () => {
                        try { await militiaService.proposeAchievement(c.learnerId, b.type); setMessage("Đã tạo đề xuất ghi nhận từ căn cứ đã ghi nhận."); setReloadKey(key => key + 1); }
                        catch { setMessage("Chưa tạo được đề xuất; kiểm tra căn cứ/phạm vi hoặc đề xuất đã tồn tại."); }
                      }}>{b.label}</Button>
                    ))}
                  </div>
                </article>
              ))}
              {!achievements.candidates.length && <p className="text-sm text-[var(--app-color-text-muted)]">Chưa có ứng viên đủ căn cứ từ nhiệm vụ/kiểm tra chính thức/tiến bộ đã ghi nhận.</p>}
            </div>
          )}
          <h4 className="mt-4 font-bold">Thành tích đã biểu dương</h4>
          <div className="mt-2 space-y-2">
            {achievements.published.length ? achievements.published.map((a: any) => (
              <article key={a.id} className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
                <strong>{personName(a.learnerId, a.learnerName)}</strong> · {a.category}
                <p className="text-[var(--app-color-text-muted)]">{a.unit || ""}{a.period ? ` · Kỳ ${formatViMonthLabel(a.period)}` : ""} · {recognitionStatusVn(a.status)}</p>
                {a.evidence && <p className="mt-1 whitespace-pre-line">{cleanNote(a.evidence)}</p>}
              </article>
            )) : <p className="text-sm text-[var(--app-color-text-muted)]">Chưa có thành tích đã biểu dương.</p>}
          </div>
          {!canManageQuality && (
            <>
              <h4 className="mt-4 font-bold">Hồ sơ thành tích của tôi</h4>
              <div className="mt-2 space-y-2">
                {achievements.mine.length ? achievements.mine.map((a: any) => (
                  <article key={a.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                    <strong>{a.category}</strong>
                    <p className="text-[var(--app-color-text-muted)]">{recognitionStatusVn(a.status)} · {dateLabel(a.createdAt)}{a.period ? ` · Kỳ ${formatViMonthLabel(a.period)}` : ""}</p>
                    {a.evidence && <p className="mt-1 whitespace-pre-line">{cleanNote(a.evidence)}</p>}
                  </article>
                )) : <p className="text-sm text-[var(--app-color-text-muted)]">Đồng chí chưa có hồ sơ thành tích.</p>}
              </div>
            </>
          )}
        </section>
      )}
{tab === "recognition" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitRecognition} className={`${cardClass} space-y-3`}>
            <h3 className="text-lg font-extrabold">Đề xuất thi đua, nêu gương</h3>
            {canManageQuality ? (
              <div><label className={labelClass} htmlFor="recognition-learner">Người học được đề xuất thi đua</label>
                <select id="recognition-learner" required className={inputClass} value={recognition.nomineeId} onChange={event => setRecognition({ ...recognition, nomineeId: event.target.value })}>
                  <option value="">Chọn người học</option>
                  {learners.map((learner, index) => <option key={learner.id} value={learner.id}>{learnerOptionLabels[index]}</option>)}
                </select></div>
            ) : <p className="text-sm text-[var(--app-color-text-muted)]">Đề xuất cho chính đồng chí: <strong>{displayPersonName(user.fullName)}</strong> — {unitLabelOf(user)}</p>}
            <div><label className={labelClass} htmlFor="recognition-period">Kỳ thi đua</label>
              <ViMonthInput id="recognition-period" required className={inputClass} value={recognition.period} onChange={v => setRecognition({ ...recognition, period: v })} /></div>
            <div><label className={labelClass} htmlFor="recognition-category">Nội dung thi đua</label>
              <select id="recognition-category" className={inputClass} value={recognition.category} onChange={event => setRecognition({ ...recognition, category: event.target.value })}>
                <option>Hoàn thành tốt nhiệm vụ học tập</option>
                <option>Tiến bộ rõ rệt sau bồi dưỡng</option>
                <option>Hoàn thành tốt nhiệm vụ địa bàn</option>
                <option>Hoàn thành tốt nhiệm vụ được giao kèm minh chứng</option>
              </select></div>
            <div><label className={labelClass} htmlFor="recognition-evidence">Thành tích, minh chứng</label>
              <textarea id="recognition-evidence" required rows={5} className={inputClass} value={recognition.evidence} onChange={event => setRecognition({ ...recognition, evidence: event.target.value })} /></div>
            <Button type="submit" variant="primary" className="w-full">Gửi đề xuất</Button>
          </form>
          <section className={cardClass}>
            <h3 className="flex items-center gap-2 text-lg font-extrabold"><ShieldCheck size={20} /> Ghi nhận thi đua</h3>
            <div className="mt-3 space-y-3">
              {visibleRecognitions.length ? visibleRecognitions.map(item => (
                <article key={item.id} aria-label={`Thi đua: ${personName(item.nomineeId, item.nomineeName)} · ${cleanNote(item.category)}${item.period ? ` · ${formatViMonthLabel(item.period)}` : ""}`} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><strong>{personName(item.nomineeId, item.nomineeName)}</strong><p className="mt-1">{cleanNote(item.category)}{item.period ? ` · Kỳ ${formatViMonthLabel(item.period)}` : ""}</p><p className="text-[var(--app-color-text-muted)]">{unitLabelOf(users.find(person => person.id === item.nomineeId))}</p></div>
                    <span className="rounded-full bg-[var(--app-color-surface-soft)] px-2 py-1 text-xs font-bold">
                      {recognitionStatusVn(item.status)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[var(--app-color-text-muted)]">{cleanNote(item.evidence)}</p>
                  {canApproveRecognition && item.status !== "revoked" && <div className="mt-3 flex flex-wrap gap-2">
                    {item.status === "proposed" && <Button type="button" size="sm" variant="secondary" onClick={() => setPendingConfirm({ title: `Phê duyệt ghi nhận thi đua của ${personName(item.nomineeId, item.nomineeName)}?`, description: `Đề xuất “${item.category}”${item.period ? ` kỳ ${formatViMonthLabel(item.period)}` : ""} sẽ chuyển sang đã phê duyệt. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.`, confirmLabel: "Phê duyệt", onConfirm: () => updateRecognitionStatus(item.id, "approved") })}>Phê duyệt</Button>}
                    {item.status === "approved" && <Button type="button" size="sm" variant="secondary" onClick={() => setPendingConfirm({ title: `Biểu dương ${personName(item.nomineeId, item.nomineeName)}?`, description: `Ghi nhận “${item.category}”${item.period ? ` kỳ ${formatViMonthLabel(item.period)}` : ""} sẽ được công bố biểu dương. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.`, confirmLabel: "Biểu dương", onConfirm: () => updateRecognitionStatus(item.id, "announced") })}>Biểu dương</Button>}
                    <Button type="button" size="sm" variant="secondary" onClick={() => { const revoking = item.status === "announced"; const label = revoking ? "Thu hồi" : "Không phê duyệt"; setPendingConfirm({ title: `${label} ghi nhận thi đua của ${personName(item.nomineeId, item.nomineeName)}?`, description: revoking ? `Ghi nhận “${item.category}”${item.period ? ` kỳ ${formatViMonthLabel(item.period)}` : ""} đã biểu dương sẽ bị thu hồi và không còn hiệu lực ghi nhận. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.` : `Đề xuất “${item.category}”${item.period ? ` kỳ ${formatViMonthLabel(item.period)}` : ""} sẽ bị ghi nhận là không phê duyệt. Hủy bỏ sẽ giữ nguyên trạng thái hiện tại.`, confirmLabel: label, danger: true, onConfirm: () => updateRecognitionStatus(item.id, "revoked") }); }}>{item.status === "announced" ? "Thu hồi" : "Không phê duyệt"}</Button>
                  </div>}
                </article>
              )) : <EmptyState title="Chưa có đề xuất thi đua" />}
            </div>
          </section>
        </div>
      )}
      {pendingConfirm && (
        <ConfirmDialog
          key={pendingConfirm.title}
          open
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          confirmLabel={pendingConfirm.confirmLabel}
          cancelLabel="Hủy"
          danger={pendingConfirm.danger}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => { const action = pendingConfirm.onConfirm; setPendingConfirm(null); action(); }}
        />
      )}
    </section>
  );
}
