import React, { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  BookOpenCheck,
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
import { educationQualityService, editorialStatusLabel, emptyQualityRecords, QualitySaveError } from "../services/educationQualityService";
import { permissionService } from "../services/permissionService";
import { downloadCsvReport } from "../utils/reportExport";
import { displayPersonName, formatPercentVi, overallLearningPercent } from "../utils/display";
import { Button, EmptyState } from "./ui";

type QualityTab = "overview" | "remediation" | "discussion" | "assessment" | "effectiveness" | "recognition";

interface Props {
  user: User;
  users?: User[];
  topics: LearningTopic[];
  progress: LearningProgress[];
  quizAttempts?: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  adminMode?: boolean;
  previewAsLearner?: boolean;
  onNavigate?: (tab: string, arg?: any) => void;
}

const tabs: Array<{ id: QualityTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: "overview", label: "Tổng quan", icon: BarChart3 },
  { id: "remediation", label: "Bồi dưỡng", icon: HeartHandshake },
  { id: "discussion", label: "Thảo luận", icon: MessageSquareText },
  { id: "assessment", label: "Đánh giá", icon: ClipboardCheck },
  { id: "effectiveness", label: "Hiệu quả", icon: Target },
  { id: "recognition", label: "Thi đua", icon: Award }
];

const inputClass = "min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3 py-2 text-sm text-[var(--app-color-text-primary)] outline-none focus:border-[var(--app-color-brand-primary)] focus:ring-2 focus:ring-[var(--app-color-brand-primary)]/20";
const labelClass = "block text-sm font-bold text-[var(--app-color-text-primary)]";
const cardClass = "pixel-surface p-4 sm:p-5";
const today = () => new Date().toISOString().slice(0, 10);
const dateLabel = (value?: string) => value ? new Date(value).toLocaleDateString("vi-VN") : "Chưa ghi";
const numberOrUndefined = (value: string) => value.trim() === "" ? undefined : Number(value);

export default function PoliticalEducationQualityCenter({
  user,
  users = [],
  topics,
  progress,
  quizAttempts = [],
  examAttempts = [],
  adminMode = false,
  previewAsLearner = false,
  onNavigate
}: Props) {
  const [tab, setTab] = useState<QualityTab>("overview");
  const [records, setRecords] = useState<EducationQualityRecords>(emptyQualityRecords);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const canManageQuality = !previewAsLearner && permissionService.canViewUnitQuality(user);
  const canManageRemediation = canManageQuality && permissionService.canManageRemediation(user);
  const canAssessLearners = canManageQuality && permissionService.canAssessLearners(user);
  const canMeasureEffectiveness = canManageQuality && permissionService.canMeasureEffectiveness(user);
  const canApproveRecognition = canManageQuality && permissionService.canApproveRecognition(user);
  const visibleTabs = tabs
    .filter(item => canManageQuality || item.id !== "effectiveness")
    .map(item => ({
      ...item,
      label: canManageQuality ? item.label : item.id === "remediation" ? "Bồi dưỡng của tôi" : item.id === "assessment" ? "Đánh giá của tôi" : item.label
    }));

  const learners = useMemo(() => {
    if (!canManageQuality) return [user];
    const members = users.filter(item => item.role === UserRole.MEMBER);
    return members.length ? members : [];
  }, [canManageQuality, user, users]);

  const [remediation, setRemediation] = useState({
    learnerId: learners[0]?.id || user.id,
    topicId: topics[0]?.id || "",
    reason: "",
    action: "",
    dueDate: today()
  });
  const [reflection, setReflection] = useState({ topicId: topics[0]?.id || "", situationResponse: "", commitment: "" });
  const [assessment, setAssessment] = useState({
    learnerId: learners[0]?.id || user.id,
    period: "",
    learningScore: "",
    evidence: ""
  });
  const [effectiveness, setEffectiveness] = useState({
    phase: "baseline" as EffectivenessSnapshot["phase"],
    measuredAt: today(),
    completionRate: "",
    knowledgeScore: "",
    note: ""
  });
  const [recognition, setRecognition] = useState({ nomineeId: user.id, category: "Hoàn thành tốt nhiệm vụ học tập", evidence: "" });

  useEffect(() => {
    let cancelled = false;
    educationQualityService.loadRemote()
      .then(remote => { if (!cancelled) setRecords(remote); })
      .catch(() => { if (!cancelled) setMessage("Chưa tải được hồ sơ từ máy chủ; hãy tải lại để thử lại."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);
  const [saving, setSaving] = useState(false);
  const [migrationBatchId, setMigrationBatchId] = useState("");
  const migrateLegacy = async () => {
    if (loading || saving || !window.confirm("Chuyển thảo luận cũ của tài khoản này lên máy chủ? Bản trên thiết bị sẽ được giữ lại.")) return;
    const batchId = migrationBatchId || educationQualityService.createId("legacy_reflection");
    setMigrationBatchId(batchId);
    setSaving(true);
    try {
      const result = await educationQualityService.migrateLegacyReflections(user.id, batchId);
      setRecords(await educationQualityService.loadRemote());
      setMessage(`Đã chuyển ${result.created}, bỏ qua ${result.skipped}, lỗi ${result.failed}. Mã đợt ${batchId}.`);
    } catch {
      setMessage(`Chưa hoàn thành chuyển dữ liệu. Có thể thử lại với mã đợt ${batchId}.`);
    } finally {
      setSaving(false);
    }
  };
  const persist = async (type: "reflection" | "remediation" | "assessment" | "effectiveness" | "recognition", item: any, success: string) => {
    if (loading || saving) return;
    setSaving(true);
    try {
      const saved = await educationQualityService.saveRecord(user.id, type, item);
      const collection = {
        reflection: "reflections", remediation: "remediationPlans", assessment: "assessments",
        effectiveness: "effectiveness", recognition: "recognitions"
      }[type] as keyof EducationQualityRecords;
      setRecords(current => ({ ...current, [collection]: [saved, ...current[collection].filter(row => row.id !== saved.id)] }));
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof QualitySaveError && error.draftSaved
        ? "Chưa lưu được lên máy chủ. Nội dung đã giữ làm bản nháp trên thiết bị."
        : "Chưa lưu được lên máy chủ. Kiểm tra phiên đăng nhập và thử lại.");
    } finally {
      setSaving(false);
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
  const ownScores = [
    ...quizAttempts.filter(item => item.userId === user.id).map(item => item.score),
    ...examAttempts.filter(item => item.userId === user.id).map(item => item.score)
  ];
  const averageScore = ownScores.length ? ownScores.reduce((sum, score) => sum + score, 0) / ownScores.length : undefined;
  const approvedTopics = topics.filter(topic => topic.editorialStatus === "approved" || topic.editorialStatus === "published").length;
  const contentNeedingReview = topics.filter(topic => !topic.editorialStatus || topic.editorialStatus === "draft" || topic.editorialStatus === "reviewing" || topic.editorialStatus === "needs_update").length;

  const learnerRisks = learners.map(learner => {
    const learnerProgress = progress.filter(item => item.userId === learner.id);
    const completed = requiredTopics.filter(topic =>
      learnerProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
    ).length;
    const weakAttempts = quizAttempts.filter(item => item.userId === learner.id && item.score < 6).length;
    const overdue = requiredTopics.filter(topic =>
      topic.deadline && new Date(topic.deadline).getTime() < Date.now() &&
      !learnerProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
    ).length;
    return { learner, completed, weakAttempts, overdue, inactive: learnerProgress.length === 0 };
  }).filter(item => item.inactive || item.weakAttempts > 0 || item.overdue > 0 || item.completed < requiredTopics.length);

  const visibleRemediationPlans = canManageQuality
    ? records.remediationPlans
    : records.remediationPlans.filter(item => item.learnerId === user.id);
  const visibleReflections = canManageQuality
    ? records.reflections
    : records.reflections.filter(item => item.userId === user.id);
  const visibleAssessments = canManageQuality
    ? records.assessments
    : records.assessments.filter(item => item.learnerId === user.id);
  const visibleRecognitions = canManageQuality
    ? records.recognitions
    : records.recognitions.filter(item => item.nomineeId === user.id || item.proposedBy === displayPersonName(user.fullName));
  const unitCompletedSlots = learners.reduce((sum, learner) => sum + requiredTopics.filter(topic =>
    progress.some(item => item.userId === learner.id && item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
  ).length, 0);
  const unitRequiredSlots = learners.length * requiredTopics.length;
  const unitCompletionPercent = unitRequiredSlots ? (unitCompletedSlots / unitRequiredSlots) * 100 : 0;
  const unitScores = [
    ...quizAttempts.map(item => item.score),
    ...examAttempts.map(item => item.score)
  ];
  const unitAverageScore = unitScores.length ? unitScores.reduce((sum, score) => sum + score, 0) / unitScores.length : undefined;

  const baseline = [...records.effectiveness].reverse().find(item => item.phase === "baseline");
  const followUp = [...records.effectiveness].reverse().find(item => item.phase === "follow_up");
  const effectivenessRows: Array<[string, keyof EffectivenessSnapshot, string]> = [
    ["Tỷ lệ hoàn thành", "completionRate", "%"],
    ["Điểm học tập", "knowledgeScore", "điểm"]
  ];

  const solutionStatus = [
    ["Lãnh đạo, chỉ đạo, tổ chức", canManageQuality ? "Theo dõi toàn đơn vị, báo cáo và chỉ đạo bồi dưỡng" : "Theo dõi nhiệm vụ và tiến độ cá nhân"],
    ["Nội dung, chuyên đề", `${approvedTopics}/${topics.length} bài đã ghi phê duyệt hoặc phát hành`],
    ["Phương pháp học tập", "Mục tiêu, nội dung cốt lõi, liên hệ, tự kiểm tra"],
    ["Tự học giữa các buổi tập trung", `${overdueTopics.length} bài quá hạn, ${dueSoonTopics.length} bài sắp đến hạn`],
    ["Nắm tư tưởng, bồi dưỡng", `${visibleRemediationPlans.length} kế hoạch bồi dưỡng trong phạm vi của đồng chí`],
    ["Kiểm tra, đánh giá", `${visibleAssessments.length} lượt đánh giá trong phạm vi của đồng chí`],
    ["Thông tin định hướng", "Tin tức, pháp luật và Hỏi AI có cảnh báo tham khảo"],
    ["Môi trường, thi đua", `${visibleRecognitions.length} đề xuất, ghi nhận thi đua trong phạm vi hiển thị`],
    ["Hồ sơ, báo cáo", canManageQuality ? "Xuất báo cáo toàn đơn vị từ dữ liệu đang hiển thị" : "Xuất báo cáo cá nhân từ dữ liệu của mình"],
    ["Bảo mật, kỷ luật số", "Phân quyền theo vai trò, không xuất đáp án hoặc mật khẩu"],
    ["Đo hiệu quả", canManageQuality ? (baseline && followUp ? "Đã có mốc đầu vào và đầu ra" : "Chưa đủ mốc đầu vào, đầu ra") : "Theo dõi tiến bộ cá nhân qua học tập và kiểm tra"]
  ];

  const exportReport = () => {
    const rows: Array<Array<string | number>> = [
      ["Báo cáo chất lượng giáo dục chính trị", "BAN CHQS XÃ YÊN THẾ"],
      ["Ngày xuất", new Date().toLocaleString("vi-VN")],
      ["Phạm vi", canManageQuality ? "Toàn đơn vị" : `Cá nhân: ${displayPersonName(user.fullName)}`],
      [],
      ["Chỉ tiêu", "Kết quả"],
      ["Bài bắt buộc hoàn thành", canManageQuality ? `${unitCompletedSlots}/${unitRequiredSlots} lượt học viên-bài` : `${completedRequired}/${requiredTopics.length}`],
      ["Tiến độ bài bắt buộc", formatPercentVi(canManageQuality ? unitCompletionPercent : overallLearningPercent(topics, progress, user.id))],
      ["Điểm trung bình đã ghi nhận", (canManageQuality ? unitAverageScore : averageScore) === undefined ? "Chưa có dữ liệu" : (canManageQuality ? unitAverageScore : averageScore)!.toFixed(1)],
      ["Bài quá hạn", overdueTopics.length],
      ["Bài sắp đến hạn", dueSoonTopics.length],
      ["Nội dung cần ôn, bồi dưỡng", weakTopicIds.size],
      ["Bài đã ghi phê duyệt hoặc phát hành", `${approvedTopics}/${topics.length}`],
      [],
      ["Kế hoạch bồi dưỡng", "Học viên", "Bài học", "Hạn", "Trạng thái"],
      ...visibleRemediationPlans.map(item => ["", item.learnerName, item.topicTitle, dateLabel(item.dueDate), item.status]),
      [],
      ["Kết quả học tập", "Học viên", "Kỳ", "Điểm học tập"],
      ...visibleAssessments.map(item => ["", item.learnerName, item.period, item.learningScore ?? ""]),
      [],
      ["Đo hiệu quả", "Nhóm", "Mốc", "Ngày đo", "Hoàn thành", "Điểm học tập"],
      ...(canManageQuality ? records.effectiveness : []).map(item => ["", item.cohort, item.phase === "baseline" ? "Đầu vào" : "Đầu ra", dateLabel(item.measuredAt), item.completionRate ?? "", item.knowledgeScore ?? ""]),
      [],
      ["Thi đua", "Cá nhân, tập thể", "Nội dung", "Trạng thái"],
      ...visibleRecognitions.map(item => ["", item.nomineeName, item.category, item.status])
    ];
    downloadCsvReport("bao-cao-chat-luong-giao-duc-chinh-tri", rows);
    setMessage("Đã xuất báo cáo CSV. Tệp không chứa mật khẩu, đáp án hoặc dữ liệu cá nhân không cần thiết.");
  };

  const submitRemediation = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canManageRemediation) return;
    const learner = learners.find(item => item.id === remediation.learnerId) || user;
    const topic = topics.find(item => item.id === remediation.topicId);
    if (!topic || !remediation.reason.trim() || !remediation.action.trim()) return;
    const now = new Date().toISOString();
    const plan: RemediationPlan & { unit?: string } = { unit: learner.unitId,
      id: educationQualityService.createId("remediation"),
      learnerId: learner.id,
      learnerName: displayPersonName(learner.fullName),
      topicId: topic.id,
      topicTitle: topic.title,
      reason: remediation.reason.trim(),
      action: remediation.action.trim(),
      dueDate: remediation.dueDate,
      status: "planned",
      createdBy: displayPersonName(user.fullName),
      createdAt: now,
      updatedAt: now
    };
    void persist("remediation", plan, "Đã lưu kế hoạch bồi dưỡng lên máy chủ.");
    setRemediation(current => ({ ...current, reason: "", action: "" }));
  };

  const updateRemediationStatus = (id: string, status: RemediationPlan["status"]) => {
    if (!canManageRemediation) return;
    const changed = records.remediationPlans.find(item => item.id === id);
    if (changed) void persist("remediation", { ...changed, status, updatedAt: new Date().toISOString() }, "Đã cập nhật trạng thái bồi dưỡng trên máy chủ.");
  };

  const submitReflection = (event: React.FormEvent) => {
    event.preventDefault();
    const topic = topics.find(item => item.id === reflection.topicId);
    if (!topic || !reflection.situationResponse.trim() || !reflection.commitment.trim()) return;
    const item: QualityReflection = {
      id: educationQualityService.createId("reflection"),
      userId: user.id,
      userName: displayPersonName(user.fullName),
      topicId: topic.id,
      topicTitle: topic.title,
      situationResponse: reflection.situationResponse.trim(),
      commitment: reflection.commitment.trim(),
      createdAt: new Date().toISOString()
    };
    void persist("reflection", item, "Đã lưu nội dung thảo luận lên máy chủ.");
    setReflection(current => ({ ...current, situationResponse: "", commitment: "" }));
  };

  const submitAssessment = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canAssessLearners) return;
    const learner = learners.find(item => item.id === assessment.learnerId) || user;
    if (!assessment.period.trim() || !assessment.evidence.trim()) return;
    const item: ComprehensiveAssessment & { unit?: string } = { unit: learner.unitId,
      id: educationQualityService.createId("assessment"),
      learnerId: learner.id,
      learnerName: displayPersonName(learner.fullName),
      period: assessment.period.trim(),
      learningScore: numberOrUndefined(assessment.learningScore),
      evidence: assessment.evidence.trim(),
      assessorName: displayPersonName(user.fullName),
      createdAt: new Date().toISOString()
    };
    void persist("assessment", item, "Đã lưu kết quả học tập lên máy chủ.");
    setAssessment(current => ({ ...current, evidence: "" }));
  };

  const submitEffectiveness = (event: React.FormEvent) => {
    event.preventDefault();
    if (!canMeasureEffectiveness) return;
    const item: EffectivenessSnapshot = {
      id: educationQualityService.createId("effectiveness"),
      cohort: user.organizationName || user.unitId,
      phase: effectiveness.phase,
      measuredAt: effectiveness.measuredAt,
      completionRate: numberOrUndefined(effectiveness.completionRate),
      knowledgeScore: numberOrUndefined(effectiveness.knowledgeScore),
      note: effectiveness.note.trim(),
      createdBy: displayPersonName(user.fullName)
    };
    void persist("effectiveness", item, "Đã lưu mốc đo hiệu quả lên máy chủ.");
  };

  const submitRecognition = (event: React.FormEvent) => {
    event.preventDefault();
    if (!recognition.evidence.trim()) return;
    const nominee = learners.find(candidate => candidate.id === recognition.nomineeId) || user;
    const item: RecognitionRecord = {
      id: educationQualityService.createId("recognition"),
      nomineeId: nominee.id,
      nomineeName: displayPersonName(nominee.fullName),
      category: recognition.category,
      evidence: recognition.evidence.trim(),
      status: "proposed",
      proposedBy: displayPersonName(user.fullName),
      createdAt: new Date().toISOString()
    };
    void persist("recognition", item, "Đã lưu đề xuất thi đua lên máy chủ. Việc biểu dương cần cấp có thẩm quyền phê duyệt.");
    setRecognition(current => ({ ...current, nomineeId: user.id, evidence: "" }));
  };

  const updateRecognitionStatus = (id: string, status: RecognitionRecord["status"]) => {
    if (!canApproveRecognition) return;
    const changed = records.recognitions.find(item => item.id === id);
    if (changed) void persist("recognition", { ...changed, status }, "Đã cập nhật trạng thái thi đua trên máy chủ.");
  };

  return (
    <section className="space-y-4" id="political-education-quality-center">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-[var(--app-color-brand-primary)]">Chất lượng giáo dục chính trị</p>
          <h2 className="mt-1 text-2xl font-bold text-[var(--app-color-text-primary)]">{canManageQuality ? "Theo dõi, bồi dưỡng, đánh giá toàn đơn vị" : "Chất lượng học tập của tôi"}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-relaxed text-[var(--app-color-text-muted)]">
            {canManageQuality ? "Nắm tình hình toàn đơn vị, phát hiện nội dung yếu, tổ chức bồi dưỡng và đo hiệu quả." : "Theo dõi tiến độ, nội dung cần ôn, thảo luận, cam kết và kết quả của chính đồng chí."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" leftIcon={<Download size={17} />} onClick={exportReport}>{canManageQuality ? "Xuất báo cáo đơn vị" : "Xuất báo cáo cá nhân"}</Button>
          <Button type="button" variant="secondary" leftIcon={<Printer size={17} />} onClick={() => window.print()}>In báo cáo</Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled={loading || saving} onClick={migrateLegacy}>Chuyển thảo luận cũ</Button>
        {educationQualityService.listDrafts(user.id).map(draft => (
          <Button key={draft.record.id} type="button" variant="secondary" disabled={loading || saving}
            onClick={() => void persist(draft.record.type, {
              ...draft.record.payload, id: draft.record.id, learnerId: draft.record.learnerId,
              status: draft.record.status, version: draft.expectedVersion
            }, "Đã lưu bản nháp lên máy chủ.")}>
            Thử lưu bản nháp {String(draft.record.payload.topicTitle || draft.record.payload.nomineeName || draft.record.id)}
          </Button>
        ))}
      </div>
      <div className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950">
        {canManageQuality ? "Khu vực quản lý: biểu mẫu bồi dưỡng, đánh giá, hiệu quả và thi đua lưu trên máy chủ làm hồ sơ chính thức; bản nháp được giữ trên thiết bị theo tài khoản." : "Khu vực cá nhân: đồng chí chỉ xem dữ liệu của mình, ghi thảo luận, cam kết và đề xuất thi đua. Kế hoạch bồi dưỡng, đánh giá và đo hiệu quả toàn đơn vị do chính trị viên, lãnh đạo thực hiện."}
      </div>
      {message && <div role="status" className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">{message}</div>}

      <nav className="no-scrollbar flex gap-2 overflow-x-auto pb-1" aria-label="Chức năng chất lượng giáo dục chính trị">
        {visibleTabs.map(item => {
          const Icon = item.icon;
          const selected = tab === item.id;
          return (
            <button key={item.id} type="button" aria-current={selected ? "page" : undefined} onClick={() => setTab(item.id)}
              className={`flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] border px-3 text-sm font-bold ${selected ? "border-[var(--app-color-brand-primary)] bg-[var(--app-color-brand-primary)] text-white" : "border-[var(--app-color-border)] bg-[var(--app-color-surface)] text-[var(--app-color-text-secondary)]"}`}>
              <Icon size={17} />{item.label}
            </button>
          );
        })}
      </nav>

      {tab === "overview" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {(canManageQuality ? [
              ["Tiến độ toàn đơn vị", formatPercentVi(unitCompletionPercent), `${unitCompletedSlots}/${unitRequiredSlots} lượt học viên-bài bắt buộc`],
              ["Điểm trung bình đơn vị", unitAverageScore === undefined ? "Chưa có" : unitAverageScore.toFixed(1), `${unitScores.length} lượt luyện tập, kiểm tra đã ghi nhận`],
              ["Học viên cần theo dõi", String(learnerRisks.length), "Chưa học, quá hạn, điểm thấp hoặc chưa hoàn thành"],
              ["Nội dung đã phê duyệt", `${approvedTopics}/${topics.length}`, `${contentNeedingReview} bài cần ghi trạng thái hoặc cập nhật`]
            ] : [
              ["Tiến độ của tôi", formatPercentVi(overallLearningPercent(topics, progress, user.id)), `${completedRequired}/${requiredTopics.length} bài hoàn thành`],
              ["Điểm của tôi", averageScore === undefined ? "Chưa có" : averageScore.toFixed(1), `${ownScores.length} lượt luyện tập, kiểm tra`],
              ["Việc cần xử lý", String(overdueTopics.length + dueSoonTopics.length + weakTopicIds.size), "Quá hạn, sắp đến hạn hoặc cần ôn"],
              ["Nội dung cần ôn", String(weakTopicIds.size), "Theo tiến độ và kết quả của chính đồng chí"]
            ]).map(([label, value, helper]) => (
              <article key={label} className={cardClass}>
                <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">{label}</p>
                <p className="mt-2 text-3xl font-extrabold text-[var(--app-color-text-primary)]">{value}</p>
                <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">{helper}</p>
              </article>
            ))}
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.75fr)]">
            <section className={cardClass} aria-labelledby="solution-status-title">
              <h3 id="solution-status-title" className="text-lg font-extrabold">Đối chiếu hệ giải pháp</h3>
              <div className="mt-3 divide-y divide-[var(--app-color-divider)]">
                {solutionStatus.map(([title, status], index) => (
                  <div key={title} className="grid gap-1 py-3 sm:grid-cols-[42px_minmax(0,1fr)_minmax(220px,0.9fr)] sm:items-center">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-sm font-extrabold text-white">{index + 1}</span>
                    <p className="font-bold">{title}</p>
                    <p className="text-sm text-[var(--app-color-text-muted)]">{status}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className={cardClass} aria-labelledby="attention-title">
              <h3 id="attention-title" className="flex items-center gap-2 text-lg font-extrabold"><CalendarClock size={20} /> Việc cần xử lý</h3>
              <div className="mt-3 space-y-3 text-sm">
                {canManageQuality && learnerRisks.slice(0, 6).map(item => (
                  <div key={item.learner.id} className="rounded-[10px] border border-amber-200 bg-amber-50 p-3">
                    <strong>{displayPersonName(item.learner.fullName)}</strong>
                    <p className="mt-1 text-[var(--app-color-text-muted)]">{item.inactive ? "Chưa có hoạt động học. " : `Hoàn thành ${item.completed}/${requiredTopics.length} bài. `}{item.overdue ? `${item.overdue} bài quá hạn. ` : ""}{item.weakAttempts ? `${item.weakAttempts} lượt điểm dưới 6.` : ""}</p>
                  </div>
                ))}
                {!canManageQuality && overdueTopics.map(topic => <button key={topic.id} type="button" onClick={() => onNavigate?.("learning", topic)} className="block w-full rounded-[10px] border border-red-200 bg-red-50 p-3 text-left"><strong>Quá hạn:</strong> {topic.title}</button>)}
                {!canManageQuality && dueSoonTopics.map(topic => <button key={topic.id} type="button" onClick={() => onNavigate?.("learning", topic)} className="block w-full rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-left"><strong>Sắp đến hạn:</strong> {topic.title}</button>)}
                {!canManageQuality && topics.filter(topic => weakTopicIds.has(topic.id)).map(topic => <button key={topic.id} type="button" onClick={() => onNavigate?.("learning", topic)} className="block w-full rounded-[10px] border border-[var(--app-color-border)] p-3 text-left"><strong>Cần ôn:</strong> {topic.title}</button>)}
                {(canManageQuality ? learnerRisks.length === 0 : !overdueTopics.length && !dueSoonTopics.length && !weakTopicIds.size) && <p className="text-[var(--app-color-text-muted)]">{canManageQuality ? "Chưa phát hiện học viên cần theo dõi từ dữ liệu hiện có." : "Chưa phát hiện bài quá hạn, sắp đến hạn hoặc nội dung cần ôn từ dữ liệu hiện có."}</p>}
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <Button type="button" variant="secondary" leftIcon={<BookOpenCheck size={17} />} onClick={() => onNavigate?.("learning")}>Học tập</Button>
                <Button type="button" variant="secondary" leftIcon={<ClipboardCheck size={17} />} onClick={() => onNavigate?.("exams")}>Kiểm tra</Button>
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === "remediation" && (
        <div className={canManageRemediation ? "grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]" : "grid gap-4"}>
          {canManageRemediation && <form onSubmit={submitRemediation} className={`${cardClass} space-y-4`}>
            <h3 className="text-lg font-extrabold">Kế hoạch bồi dưỡng</h3>
            <div><label className={labelClass} htmlFor="remediation-learner">Học viên</label>
              <select id="remediation-learner" className={inputClass} value={remediation.learnerId} onChange={event => setRemediation({ ...remediation, learnerId: event.target.value })}>
                {learners.map(learner => <option key={learner.id} value={learner.id}>{displayPersonName(learner.fullName)}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="remediation-topic">Bài học, chuyên đề</label>
              <select id="remediation-topic" className={inputClass} value={remediation.topicId} onChange={event => setRemediation({ ...remediation, topicId: event.target.value })}>
                {topics.map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="remediation-reason">Căn cứ xác định</label>
              <textarea id="remediation-reason" required rows={3} className={inputClass} value={remediation.reason} onChange={event => setRemediation({ ...remediation, reason: event.target.value })} placeholder="Chưa học, quá hạn, điểm thấp hoặc nội dung còn yếu" /></div>
            <div><label className={labelClass} htmlFor="remediation-action">Biện pháp bồi dưỡng</label>
              <textarea id="remediation-action" required rows={3} className={inputClass} value={remediation.action} onChange={event => setRemediation({ ...remediation, action: event.target.value })} placeholder="Học lại, trao đổi, giao bài bổ sung, kiểm tra lại" /></div>
            <div><label className={labelClass} htmlFor="remediation-due">Hạn hoàn thành</label>
              <input id="remediation-due" type="date" required className={inputClass} value={remediation.dueDate} onChange={event => setRemediation({ ...remediation, dueDate: event.target.value })} /></div>
            <Button type="submit" disabled={loading || saving} variant="primary" className="w-full">Ghi kế hoạch</Button>
          </form>}

          <section className={cardClass}>
            <h3 className="flex items-center gap-2 text-lg font-extrabold"><Users size={20} /> Theo dõi bồi dưỡng</h3>
            {canManageQuality && learnerRisks.length > 0 && (
              <div className="mt-3 space-y-2">
                {learnerRisks.slice(0, 8).map(item => (
                  <div key={item.learner.id} className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
                    <strong>{displayPersonName(item.learner.fullName)}</strong>
                    <p className="mt-1 text-[var(--app-color-text-muted)]">
                      {item.inactive ? "Chưa có hoạt động học. " : `Hoàn thành ${item.completed}/${requiredTopics.length} bài bắt buộc. `}
                      {item.overdue ? `${item.overdue} bài quá hạn. ` : ""}
                      {item.weakAttempts ? `${item.weakAttempts} lượt điểm dưới 6.` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 space-y-3">
              {visibleRemediationPlans.length ? visibleRemediationPlans.map(plan => (
                <article key={plan.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><strong>{plan.learnerName}</strong><p className="mt-1">{plan.topicTitle}</p></div>
                    <span className="rounded-full bg-[var(--app-color-surface-soft)] px-2 py-1 text-xs font-bold">
                      {plan.status === "planned" ? "Đã lập kế hoạch" : plan.status === "in_progress" ? "Đang bồi dưỡng" : plan.status === "retest" ? "Chờ kiểm tra lại" : "Đã hoàn thành"}
                    </span>
                  </div>
                  <p className="mt-2 text-[var(--app-color-text-muted)]"><strong>Căn cứ:</strong> {plan.reason}</p>
                  <p className="mt-1 text-[var(--app-color-text-muted)]"><strong>Biện pháp:</strong> {plan.action} · Hạn {dateLabel(plan.dueDate)}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canManageRemediation && <Button type="button" size="sm" variant="secondary" onClick={() => updateRemediationStatus(plan.id, "in_progress")}>Bắt đầu</Button>}
                    {canManageRemediation && <Button type="button" size="sm" variant="secondary" onClick={() => updateRemediationStatus(plan.id, "retest")}>Kiểm tra lại</Button>}
                    <Button type="button" size="sm" variant="secondary" onClick={() => onNavigate?.("quiz")}>Ôn tập</Button>
                    {canManageRemediation && <Button type="button" size="sm" variant="primary" onClick={() => updateRemediationStatus(plan.id, "completed")}>Hoàn thành</Button>}
                  </div>
                </article>
              )) : <EmptyState title="Chưa có kế hoạch bồi dưỡng" description={canManageRemediation ? "Lập kế hoạch khi phát hiện học viên chưa học, quá hạn hoặc nội dung còn yếu." : "Khi chính trị viên lập kế hoạch bồi dưỡng cho đồng chí, nội dung sẽ hiển thị tại đây."} />}
            </div>
          </section>
        </div>
      )}

      {tab === "discussion" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitReflection} className={`${cardClass} space-y-4`}>
            <h3 className="text-lg font-extrabold">Thảo luận, liên hệ thực tiễn</h3>
            <div><label className={labelClass} htmlFor="reflection-topic">Bài học</label>
              <select id="reflection-topic" className={inputClass} value={reflection.topicId} onChange={event => setReflection({ ...reflection, topicId: event.target.value })}>
                {topics.map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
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
            <Button type="submit" disabled={loading || saving} variant="primary" className="w-full">Ghi nội dung thảo luận</Button>
          </form>
          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">Nội dung đã ghi</h3>
            <div className="mt-3 space-y-3">
              {visibleReflections.length ? visibleReflections.map(item => (
                <article key={item.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <strong>{item.topicTitle}</strong>
                  <p className="mt-1 text-[var(--app-color-text-muted)]">{item.userName} · {new Date(item.createdAt).toLocaleString("vi-VN")}</p>
                  <p className="mt-2 whitespace-pre-line">{item.situationResponse}</p>
                  <p className="mt-2 whitespace-pre-line"><strong>Cam kết:</strong> {item.commitment}</p>
                </article>
              )) : <EmptyState title="Chưa có nội dung thảo luận" description="Ghi nhận thức, cách xử lý tình huống và cam kết hành động sau mỗi chuyên đề." />}
            </div>
          </section>
        </div>
      )}

      {tab === "assessment" && (
        <div className={canAssessLearners ? "grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]" : "grid gap-4"}>
          {canAssessLearners && <form onSubmit={submitAssessment} className={`${cardClass} space-y-4`}>
            <h3 className="text-lg font-extrabold">Ghi nhận kết quả học tập</h3>
            <p className="text-sm text-[var(--app-color-text-muted)]">Ghi điểm và minh chứng từ hoạt động học tập.</p>
            <div><label className={labelClass} htmlFor="assessment-learner">Học viên</label>
              <select id="assessment-learner" className={inputClass} value={assessment.learnerId} onChange={event => setAssessment({ ...assessment, learnerId: event.target.value })}>
                {learners.map(learner => <option key={learner.id} value={learner.id}>{displayPersonName(learner.fullName)}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="assessment-period">Kỳ đánh giá</label>
              <input id="assessment-period" required className={inputClass} value={assessment.period} onChange={event => setAssessment({ ...assessment, period: event.target.value })} placeholder="Ví dụ: Quý I năm 2026" /></div>
            <div><label className={labelClass} htmlFor="assessment-score">Điểm học tập (0–10)</label>
              <input id="assessment-score" type="number" min="0" max="10" step="0.1" className={inputClass}
                value={assessment.learningScore} onChange={event => setAssessment({ ...assessment, learningScore: event.target.value })} /></div>
            <div><label className={labelClass} htmlFor="assessment-evidence">Minh chứng, nhận xét</label>
              <textarea id="assessment-evidence" required rows={4} className={inputClass} value={assessment.evidence} onChange={event => setAssessment({ ...assessment, evidence: event.target.value })} /></div>
            <Button type="submit" disabled={loading || saving} variant="primary" className="w-full">Ghi đánh giá</Button>
          </form>}
          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">Kết quả đã ghi</h3>
            <div className="mt-3 space-y-3">
              {visibleAssessments.length ? visibleAssessments.map(item => (
                <article key={item.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <strong>{item.learnerName} · {item.period}</strong>
                  {item.learningScore !== undefined && <p>Điểm học tập {item.learningScore}/10</p>}
                  <p className="mt-2 whitespace-pre-line text-[var(--app-color-text-muted)]">{item.evidence}</p>
                  <p className="mt-1 text-xs text-[var(--app-color-text-muted)]">Người ghi: {item.assessorName}</p>
                </article>
              )) : <EmptyState title="Chưa có kết quả học tập" description={canAssessLearners ? "Ghi kết quả học tập kèm minh chứng." : "Đánh giá của chính trị viên, lãnh đạo về đồng chí sẽ hiển thị tại đây khi được công bố."} />}
            </div>
          </section>
        </div>
      )}

      {tab === "effectiveness" && canManageQuality && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitEffectiveness} className={`${cardClass} space-y-4`}>
            <h3 className="text-lg font-extrabold">Ghi mốc đo hiệu quả</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={labelClass} htmlFor="effectiveness-phase">Mốc đo</label>
                <select id="effectiveness-phase" className={inputClass} value={effectiveness.phase} onChange={event => setEffectiveness({ ...effectiveness, phase: event.target.value as EffectivenessSnapshot["phase"] })}>
                  <option value="baseline">Đầu vào</option><option value="follow_up">Đầu ra</option>
                </select></div>
              <div><label className={labelClass} htmlFor="effectiveness-date">Ngày đo</label>
                <input id="effectiveness-date" type="date" required className={inputClass} value={effectiveness.measuredAt} onChange={event => setEffectiveness({ ...effectiveness, measuredAt: event.target.value })} /></div>
            </div>
            {([
              ["completionRate", "Tỷ lệ hoàn thành (%)", "0", "100"],
              ["knowledgeScore", "Điểm học tập (0–10)", "0", "10"]
            ] as const).map(([field, label, min, max]) => (
              <div key={field}><label className={labelClass} htmlFor={`effectiveness-${field}`}>{label}</label>
                <input id={`effectiveness-${field}`} type="number" min={min} max={max} step="0.1" className={inputClass}
                  value={effectiveness[field]} onChange={event => setEffectiveness({ ...effectiveness, [field]: event.target.value })} placeholder="Để trống nếu chưa đo" /></div>
            ))}
            <div><label className={labelClass} htmlFor="effectiveness-note">Phương pháp, phạm vi đo</label>
              <textarea id="effectiveness-note" rows={3} className={inputClass} value={effectiveness.note} onChange={event => setEffectiveness({ ...effectiveness, note: event.target.value })} /></div>
            <Button type="submit" disabled={loading || saving} variant="primary" className="w-full">Ghi mốc đo</Button>
          </form>

          <section className={cardClass}>
            <h3 className="text-lg font-extrabold">So sánh đầu vào, đầu ra</h3>
            {!baseline || !followUp ? (
              <div className="mt-3"><EmptyState title="Chưa đủ dữ liệu để kết luận hiệu quả" description="Cần ghi mốc đầu vào trước thí điểm và mốc đầu ra sau thí điểm bằng cùng phương pháp đo." /></div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead><tr className="border-b border-[var(--app-color-divider)]"><th className="py-2">Chỉ tiêu</th><th>Đầu vào</th><th>Đầu ra</th><th>Chênh lệch</th></tr></thead>
                  <tbody>
                    {effectivenessRows.map(([label, field, unit]) => {
                      const before = baseline[field] as number | undefined;
                      const after = followUp[field] as number | undefined;
                      const delta = before === undefined || after === undefined ? undefined : after - before;
                      return <tr key={field} className="border-b border-[var(--app-color-divider)]">
                        <td className="py-3 font-bold">{label}</td>
                        <td>{before === undefined ? "Chưa đo" : `${before} ${unit}`}</td>
                        <td>{after === undefined ? "Chưa đo" : `${after} ${unit}`}</td>
                        <td className={delta === undefined ? "" : delta >= 0 ? "font-bold text-emerald-700" : "font-bold text-red-700"}>{delta === undefined ? "--" : `${delta > 0 ? "+" : ""}${delta.toFixed(1)}`}</td>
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
                  <p className="mt-1 text-[var(--app-color-text-muted)]">{dateLabel(item.measuredAt)}{item.note ? ` · ${item.note}` : ""}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === "recognition" && (
        <div className="grid gap-4 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
          <form onSubmit={submitRecognition} className={`${cardClass} space-y-4`}>
            <h3 className="text-lg font-extrabold">Đề xuất thi đua, nêu gương</h3>
            <div><label className={labelClass} htmlFor="recognition-name">Học viên</label>
              <select id="recognition-name" className={inputClass} value={recognition.nomineeId} onChange={event => setRecognition({ ...recognition, nomineeId: event.target.value })}>
                {[user, ...learners.filter(learner => learner.id !== user.id)].map(learner => <option key={learner.id} value={learner.id}>{displayPersonName(learner.fullName)}</option>)}
              </select></div>
            <div><label className={labelClass} htmlFor="recognition-category">Nội dung thi đua</label>
              <select id="recognition-category" className={inputClass} value={recognition.category} onChange={event => setRecognition({ ...recognition, category: event.target.value })}>
                <option>Hoàn thành tốt nhiệm vụ học tập</option>
                <option>Tiến bộ rõ rệt sau bồi dưỡng</option>
              </select></div>
            <div><label className={labelClass} htmlFor="recognition-evidence">Thành tích, minh chứng</label>
              <textarea id="recognition-evidence" required rows={5} className={inputClass} value={recognition.evidence} onChange={event => setRecognition({ ...recognition, evidence: event.target.value })} /></div>
            <Button type="submit" disabled={loading || saving} variant="primary" className="w-full">Gửi đề xuất</Button>
          </form>
          <section className={cardClass}>
            <h3 className="flex items-center gap-2 text-lg font-extrabold"><ShieldCheck size={20} /> Ghi nhận thi đua</h3>
            <div className="mt-3 space-y-3">
              {visibleRecognitions.length ? visibleRecognitions.map(item => (
                <article key={item.id} className="rounded-[10px] border border-[var(--app-color-border)] p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><strong>{item.nomineeName}</strong><p className="mt-1">{item.category}</p></div>
                    <span className="rounded-full bg-[var(--app-color-surface-soft)] px-2 py-1 text-xs font-bold">
                      {item.status === "proposed" ? "Đang đề xuất" : item.status === "approved" ? "Đã phê duyệt" : "Đã biểu dương"}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[var(--app-color-text-muted)]">{item.evidence}</p>
                  {canApproveRecognition && <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="secondary" onClick={() => updateRecognitionStatus(item.id, "approved")}>Phê duyệt</Button>
                    <Button type="button" size="sm" variant="primary" onClick={() => updateRecognitionStatus(item.id, "announced")}>Đã biểu dương</Button>
                  </div>}
                </article>
              )) : <EmptyState title="Chưa có đề xuất thi đua" description="Đề xuất dựa trên tiến bộ và minh chứng thực tế, không chạy theo điểm số." />}
            </div>
          </section>
        </div>
      )}

      {canManageQuality && <section className={cardClass}>
        <h3 className="text-base font-extrabold">Trạng thái nội dung học tập</h3>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {topics.slice(0, 8).map(topic => (
            <div key={topic.id} className="flex items-start justify-between gap-3 rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm">
              <span className="font-semibold">{topic.title}</span>
              <span className="shrink-0 text-xs font-bold text-[var(--app-color-text-muted)]">{editorialStatusLabel(topic.editorialStatus)}</span>
            </div>
          ))}
        </div>
      </section>}
    </section>
  );
}
