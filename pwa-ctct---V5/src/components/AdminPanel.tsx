import { organizationScopeLevelLabel, organizationTypeLabel, statusLabel } from "../utils/statusLabels";
import { cleanExamTitle, formatViDate, formatViDateTime, formatViMonthInText, formatViMonthLabel, formatViNumber, formatViPercent } from "../utils/display";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { User, UserRole, LearningTopic, LearningProgress, Question, Exam, ExamAttempt, QuizAttempt, AccountStatus, TopicCategory, LearningStatus, Unit } from "../types";
import { Award, CheckCircle, XCircle, AlertTriangle, Users, BookOpen, FileText, BarChart3, Plus, Trash2, ArrowLeft, ShieldAlert, Calendar, UserPlus, Clock, ToggleLeft, ToggleRight, Archive, Check, Send, Search, Link2 } from "lucide-react";
import { isLegacyAppsScriptAuthMode } from "../services/authService";
import { organizationService, flattenOrganizationTree } from "../services/organizationService";
import { OrganizationAlias, OrganizationMigrationResult, OrganizationStats, OrganizationTreeNode } from "../types/organization";
import { apiClient } from "../services/apiClient";
import { analyticsService } from "../services/analyticsService";
import { auditService } from "../services/auditService";
import { educationQualityService } from "../services/educationQualityService";
import { militiaService } from "../services/militiaService";
import {
  REPORT_CATEGORY_OPTIONS, REPORT_KIND_LABELS, REPORT_PERIOD_LABELS, REPORT_VILLAGE_OPTIONS,
  ReportFilters, ReportKind, ReportPeriodPreset, ReportSourceStatus,
  analyticsRangeForPeriod, attemptInReportScope, buildReportExportRows, buildUnifiedReport, formatReportValue, reportSectionDisplayMetrics, reportSourcesForKind, resolveReportPeriod
} from "../services/reportService";
import { downloadCsvReport } from "../utils/reportExport";
import { editorialStatusLabel } from "../services/educationQualityService";
import { permissionService } from "../services/permissionService";
import { CANONICAL_UNITS, UNKNOWN_UNIT_NAME, resolveUserUnitName } from "../utils/unitCatalog";
import { canonicalRole, roleLabelOf } from "../utils/roleCatalog";
import { ASSESSMENT_TYPE_LABELS, QUESTION_TYPE_LABELS, classifyOfficialScore, dedupeAttempts, examAssessmentType, examAvailability, last30DaysWindow, mockAttempts, officialSummary, questionBankIssues, resolveAttemptKind, roundScore } from "../utils/assessment";
import { examService } from "../services/examService";
import { mergeExamHistory } from "../utils/examHistoryRestore";
import QuestionBankPanel from "./admin/QuestionBankPanel";
import { isVerifiedTestPreview } from "../config/previewBackend";
import { quizService } from "../services/quizService";
import { examLoadDisplay } from "../utils/examBankLoad";
import { examWindowRangeLabel, resolveExamQuestionCount } from "../utils/examMeta";
import type { LoadState } from "../utils/loadState";
import { examHistoryDisplay } from "../utils/examHistoryLoad";
import { reportLoadDisplay } from "../utils/reportLoad";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { resolveTopicTitle } from "../utils/topicTitle";
import { currentForceScopeUsers, dedupeUsersByAccount, organizationSubtreeStats, paginateRows, uniqueDisplayLabels } from "../utils/adminDisplay";
import { ViDateInput, ViDateTimeInput } from "./ui/ViDateInput";
import PaginationControls, { pageView } from "./ui/PaginationControls";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; inputLabel?: string; inputRequired?: boolean; inputMultiline?: boolean; inputInitialValue?: string; onConfirm: (value?: string) => void; onCancel?: () => void };

export type AdminPanelSection = "organizations" | "users" | "topics" | "exams" | "reports";

export interface AdminPanelProps {
  currentUser: User;
  topics: LearningTopic[];
  progress: LearningProgress[];
  questions: Question[];
  exams: Exam[];
  users: User[];
  units: Unit[];
  onUpdateUserStatus: (userId: string, status: AccountStatus) => void;
  onCreateUser?: (data: { fullName: string; email: string; phone?: string; temporaryPassword: string; role: UserRole; unitId: string }) => Promise<void>;
  onResetUserPassword?: (userId: string, temporaryPassword: string) => Promise<void>;
  onChangeUserRole?: (userId: string, role: UserRole) => Promise<void>;
  onChangeUserUnit?: (userId: string, unit: string) => Promise<void>;
  onAddTopic?: (topic: LearningTopic) => void;
  onUpdateTopicAssignment?: (topicId: string, updatedFields: Partial<LearningTopic>) => void;
  onAddExam?: (newExam: Exam) => Promise<void>;
  onUpdateExam?: (examId: string, updatedFields: Partial<Exam>) => void;
  auditLogs?: any[];
  quizAttempts?: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  /** Nguồn kết quả kiểm tra lỗi tải: không hiển thị số 0 giả. */
  examAttemptsLoadError?: boolean;
  /** BUG-B3-05: trạng thái tải nguồn kết quả cho Hồ sơ học tập điện tử v2. */
  examAttemptsLoadState?: LoadState<ExamAttempt[]>;
  onRetryExamAttempts?: () => void | Promise<void>;
  /** BUG-B3-02: trạng thái tải danh sách kỳ kiểm tra (listBanks). Lỗi tải
   *  không hiển thị "(0)"/"chưa có kỳ"; kỳ đã tải vẫn chọn được ở Báo cáo. */
  examLoadState?: LoadState<Exam[]>;
  onRetryExams?: () => void | Promise<void>;
  activeSection?: AdminPanelSection;
  embedded?: boolean;
}


/** Bảng báo cáo dài: phân trang 10 dòng/trang phía hiển thị (số liệu và
 *  xuất CSV vẫn toàn bộ), trang tự kẹp khi bộ lọc đổi số dòng. */
function ReportRowsTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const [page, setPage] = useState(1);
  const rowsSignature = `${rows.length}|${rows[0]?.join("|") || ""}|${rows[rows.length - 1]?.join("|") || ""}`;
  useEffect(() => { setPage(1); }, [rowsSignature]);
  const view = paginateRows(rows, page, 10);
  return (
    <div className="space-y-2">
      <div className="app-table-scroll overflow-auto rounded-[9px] border border-[var(--app-color-divider)]" tabIndex={0} role="region" aria-label="Bảng báo cáo, cuộn ngang để xem thêm cột">
        <table className="w-full min-w-[560px] text-left text-caption">
          <thead><tr>{headers.map(header => (
            <th scope="col" key={header} className="min-w-32 whitespace-normal break-words bg-[var(--app-color-surface-soft)] px-3 py-2 align-top font-extrabold [overflow-wrap:anywhere]">{header}</th>
          ))}</tr></thead>
          <tbody>{view.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-[var(--app-color-divider)]">
              {row.map((cell, cellIndex) => <td key={cellIndex} className="min-w-32 whitespace-normal break-words px-3 py-2 align-top font-semibold [overflow-wrap:anywhere]">{cell}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {view.total > 10 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-caption font-bold text-[var(--app-color-text-muted)]">
          <span>Hiển thị {view.from}–{view.to} / {view.total} dòng · Trang {view.page}/{view.totalPages}</span>
          <span className="flex gap-2">
            <button type="button" disabled={view.page <= 1} onClick={() => setPage(view.page - 1)}
              className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 font-extrabold disabled:opacity-50">Trang trước</button>
            <button type="button" disabled={view.page >= view.totalPages} onClick={() => setPage(view.page + 1)}
              className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 font-extrabold disabled:opacity-50">Trang sau</button>
          </span>
        </div>
      )}
    </div>
  );
}

export default function AdminPanel({
  currentUser,
  topics,
  progress,
  questions,
  exams,
  users,
  units,
  onUpdateUserStatus,
  onCreateUser,
  onResetUserPassword,
  onChangeUserRole,
  onChangeUserUnit,
  onAddTopic,
  onUpdateTopicAssignment,
  onAddExam,
  onUpdateExam,
  auditLogs = [],
  quizAttempts = [],
  examAttempts = [],
  examAttemptsLoadError = false,
  examAttemptsLoadState,
  onRetryExamAttempts,
  examLoadState,
  onRetryExams,
  activeSection,
  embedded = false
}: AdminPanelProps) {
  const isStaticLegacyMode = isLegacyAppsScriptAuthMode();
  const examReadOnly = isStaticLegacyMode && !isVerifiedTestPreview();
  const canUseAdminPanel = permissionService.isManagement(currentUser);
  const canApproveAccounts = permissionService.canApproveAccounts(currentUser);
  const canManageSystem = permissionService.hasPermission(currentUser, "manage_system");
  const canEditContent = permissionService.hasPermission(currentUser, "manage_learning") || permissionService.hasPermission(currentUser, "review_content");
  const canEditExams = permissionService.canManageExams(currentUser);
  const canOpenExams = canEditExams || permissionService.canTransitionQuestionBank(currentUser);
  const canTransitionExams = permissionService.canTransitionQuestionBank(currentUser);
  const examDisplay = examLoadDisplay(examLoadState, exams.length);
  const [eligibleQuestions,setEligibleQuestions]=useState<Question[]>([]);
  const [eligibleState,setEligibleState]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const [eligibleReloadKey,setEligibleReloadKey]=useState(0);
  const [adminTab, setAdminTab] = useState<AdminPanelSection>(activeSection || "organizations");
  const [showAddUserForm, setShowAddUserForm] = useState(false);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPhone, setNewUserPhone] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>(UserRole.MEMBER);
  const [newUserUnitId, setNewUserUnitId] = useState<string>(CANONICAL_UNITS[0]);
  const [organizationTree, setOrganizationTree] = useState<OrganizationTreeNode[]>([]);
  const [organizationStats, setOrganizationStats] = useState<OrganizationStats[]>([]);
  const [organizationAliases, setOrganizationAliases] = useState<OrganizationAlias[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] = useState("ORG_YENTHE");
  const [organizationSearch, setOrganizationSearch] = useState("");
  const [newAlias, setNewAlias] = useState("");
  const [organizationLoading, setOrganizationLoading] = useState(false);
  const [organizationMessage, setOrganizationMessage] = useState("");
  const [migrationResult, setMigrationResult] = useState<OrganizationMigrationResult | null>(null);
  // R11 Báo cáo: một bộ lọc dùng chung cho mọi loại báo cáo, số liệu chỉ từ máy chủ.
  const [reportFilters, setReportFilters] = useState<ReportFilters>({ period: "30d", kind: "all" });
  // Chưa xác nhận nguồn nào thì Báo cáo đang tải ngay từ khung hình đầu:
  // không hiện số một phần như số cuối sau tải lại.
  const [reportLoading, setReportLoading] = useState(true);
  const [reportReloadKey, setReportReloadKey] = useState(0);
  const [auditVisibleCount, setAuditVisibleCount] = useState(10);
  // Bản số liệu đã xác nhận (nguồn Admin + examAttempts gộp xong) cho
  // đúng kỳ/kỳ kiểm tra; đang tải lại chỉ hiện bản này gắn nhãn cập nhật.
  const [reportConfirmedKey, setReportConfirmedKey] = useState<string | null>(null);
  // Loại báo cáo nằm trong khóa tải: mỗi loại chỉ tải nguồn của loại đó.
  const reportLoadKey = `${reportFilters.kind}|${reportFilters.period}|${reportFilters.customFrom || ""}|${reportFilters.customTo || ""}|${reportFilters.examId || ""}`;
  // Bản đã xác nhận theo khóa tải: quay lại tab/loại đã tải thì dùng lại,
  // không tải lại toàn bộ; bấm Làm mới xóa cache và tải mới.
  const reportCacheRef = useRef<Map<string, any>>(new Map());
  const reportCacheReloadRef = useRef(0);
  const examHistoryGate = examHistoryDisplay(examAttemptsLoadState);
  const examListSettled = !examLoadState
    || ["success", "empty", "error"].includes(examLoadState.status)
    || (examLoadState.status === "stale" && Boolean(examLoadState.error));
  const reportDisplay = reportLoadDisplay({
    examHistoryState: examAttemptsLoadState,
    adminSourceConfirmed: reportConfirmedKey === reportLoadKey && !reportLoading,
    reportLoading,
    hasConfirmedSnapshot: reportConfirmedKey === reportLoadKey,
  });
  const [reportData, setReportData] = useState<{
    analyticsEvents: any[]; assignmentItems: any[]; qualityRecords: any[];
    centralizedSessions: any[]; assessmentAttempts: any[]; auditLogs: any[];
    sources: Partial<Record<"analytics" | "assignments" | "quality" | "centralized" | "official" | "audit", ReportSourceStatus>>;
  }>({ analyticsEvents: [], assignmentItems: [], qualityRecords: [], centralizedSessions: [], assessmentAttempts: [], auditLogs: [], sources: {} });
  const [userSearch, setUserSearch] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "pending" | "active" | "suspended">("all");
  const [userRoleFilter, setUserRoleFilter] = useState<"all" | UserRole>("all");
  const [userUnitFilter, setUserUnitFilter] = useState<string>("all");
  const [userActionBusyId, setUserActionBusyId] = useState("");
  const [userActionMessage, setUserActionMessage] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  // Topic form states
  const [showAddTopicForm, setShowAddTopicForm] = useState(false);
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [newTopicCategory, setNewTopicCategory] = useState<TopicCategory>(TopicCategory.POLITICAL);
  const [newTopicDesc, setNewTopicDesc] = useState("");
  const [newTopicContent, setNewTopicContent] = useState("");
  const [newTopicMinutes, setNewTopicMinutes] = useState(15);
  const [newTopicRequired, setNewTopicRequired] = useState(true);
  const [newTopicObjective, setNewTopicObjective] = useState("");
  const [newTopicSituation, setNewTopicSituation] = useState("");
  const [newTopicDiscussion, setNewTopicDiscussion] = useState("");
  const [newTopicEditorialStatus, setNewTopicEditorialStatus] = useState<NonNullable<LearningTopic["editorialStatus"]>>("draft");
  const [newTopicVersion, setNewTopicVersion] = useState("1.0");
  const [newTopicReviewDueAt, setNewTopicReviewDueAt] = useState("");

  // Assignment modal states
  const [activeAssignTopic, setActiveAssignTopic] = useState<LearningTopic | null>(null);
  const [assignDeadline, setAssignDeadline] = useState("");
  const [assignUnitId, setAssignUnitId] = useState("all");
  const [assignUserId, setAssignUserId] = useState("all");
  const [assignRequired, setAssignRequired] = useState(true);

  // Exam form states
  const [showAddExamForm, setShowAddExamForm] = useState(false);
  const [questionFormOpen, setQuestionFormOpen] = useState(false);
  const [newExamTitle, setNewExamTitle] = useState("");
  const [newExamDesc, setNewExamDesc] = useState("");
  const [newExamDuration, setNewExamDuration] = useState(20);
  const [newExamType, setNewExamType] = useState<"mock" | "official">("official");
  const [newExamQuestionCount, setNewExamQuestionCount] = useState(10);
  const [newExamStart, setNewExamStart] = useState("");
  const [newExamEnd, setNewExamEnd] = useState("");
  const [newExamScope, setNewExamScope] = useState<"all" | "category">("all");
  const [newExamCategory, setNewExamCategory] = useState("");
  const [newExamSelectedTopicIds, setNewExamSelectedTopicIds] = useState<string[]>([]);
  const [questionFilter, setQuestionFilter] = useState("all");
  const [questionPage, setQuestionPage] = useState(1);
  const [pendingUserPage, setPendingUserPage] = useState(1);
  const [approvedUserPage, setApprovedUserPage] = useState(1);
  const [examOverrides, setExamOverrides] = useState<Record<string, Partial<Exam>>>({});
  const [examActionMessage, setExamActionMessage] = useState("");
  const [examActionBusyId, setExamActionBusyId] = useState("");
  // FIX-01: one create attempt = stable exam id + operationId + captured
  // open/close defaults, retained across retries (double click, lost
  // response) until success or a material form change starts a new attempt.
  const [createExamBusy, setCreateExamBusy] = useState(false);
  const createExamBusyRef = useRef(false);
  const createExamAttemptRef = useRef<{ materialKey: string; examId: string; operationId: string; startDate: string; endDate: string } | null>(null);
  const [resultExamId, setResultExamId] = useState("");
  const [retakeGrant, setRetakeGrant] = useState<{ attemptId: string; bankId: string; userId: string; learner: string; reason: string; busy: boolean; message: string; remediationDone?: boolean } | null>(null);

  useEffect(() => {
    if (activeSection) setAdminTab(activeSection);
  }, [activeSection]);

  const loadOrganizationDomain = useCallback(async () => {
    setOrganizationLoading(true);
    const [treeResult, statsResult, aliasesResult] = await Promise.allSettled([
      organizationService.getOrganizationTree(),
      organizationService.getOrganizationStats(),
      organizationService.listAliases()
    ]);
    const failures: string[] = [];
    if (treeResult.status === "fulfilled") {
      setOrganizationTree(treeResult.value);
      const flat = flattenOrganizationTree(treeResult.value);
      setSelectedOrganizationId(previous =>
        flat.some(item => item.organizationId === previous)
          ? previous
          : flat.find(item => item.organizationId === "ORG_YENTHE")?.organizationId || flat[0]?.organizationId || previous
      );
    } else failures.push(`cây tổ chức: ${treeResult.reason instanceof Error ? treeResult.reason.message : "chưa tải được"}`);
    if (statsResult.status === "fulfilled") setOrganizationStats(statsResult.value);
    else failures.push(`thống kê tổ chức: ${statsResult.reason instanceof Error ? statsResult.reason.message : "chưa tải được"}`);
    if (aliasesResult.status === "fulfilled") setOrganizationAliases(aliasesResult.value);
    else failures.push(`bí danh tổ chức: ${aliasesResult.reason instanceof Error ? aliasesResult.reason.message : "chưa tải được"}`);
    setOrganizationMessage(failures.length ? `Chưa tải được ${failures.join("; ")}.` : "");
    setOrganizationLoading(false);
    return failures.length === 0;
  }, []);

  useEffect(() => {
    void loadOrganizationDomain();
  }, [loadOrganizationDomain]);

  useEffect(() => {
    if (adminTab !== "reports") return;
    // Cổng xác nhận hai nguồn: examAttempts chưa xác minh (chưa tải/
    // đang tải/dữ liệu cũ đang tải lại/lỗi) hoặc danh sách kỳ chưa ổn
    // định thì chưa gộp, chưa công bố số nào — tránh thoáng hiện số
    // một phần sau tải lại trước khi gộp đủ nguồn Admin.
    if (!examHistoryGate.verified || !examListSettled) {
      setReportLoading(examHistoryGate.mode !== "error" && !(examHistoryGate.mode === "stale" && examHistoryGate.canRetry));
      return;
    }
    if (reportCacheReloadRef.current !== reportReloadKey) {
      reportCacheReloadRef.current = reportReloadKey;
      reportCacheRef.current.clear();
    }
    const cachedReport = reportCacheRef.current.get(reportLoadKey);
    if (cachedReport) {
      setReportData(cachedReport);
      setReportConfirmedKey(reportLoadKey);
      setReportLoading(false);
      return;
    }
    let cancelled = false;
    const loadKey = reportLoadKey;
    const loadReport = async () => {
      setReportLoading(true);
      // Không xóa bản đã xác nhận thành số một phần/rỗng trong lúc tải
      // lại: bản cũ (cùng kỳ) hiện gắn nhãn đang cập nhật, kỳ mới chưa
      // có bản xác nhận thì chỉ hiện trạng thái tải.
      const period = resolveReportPeriod(reportFilters);
      const token = apiClient.getAuthToken();
      const sourceError = (what: string): ReportSourceStatus => ({
        state: "error",
        message: `Chưa tải được ${what} từ máy chủ. Đây là lỗi tải, không phải số liệu bằng 0.`
      });
      const loadAnalytics = async () => {
        if (!token) throw new Error("no token");
        // Không health preflight, không gọi summary/events/PEQI trùng lặp:
        // một lần đọc sự kiện, lọc kỳ/phạm vi tại client như Tổng quan/Chất lượng.
        // Phân trang cursor phía máy chủ: lấy đủ sự kiện trong kỳ,
        // không cắt ở 500; thiếu trang/backend cũ -> lỗi tải rõ.
        const events = await analyticsService.adminListEventsAll(token, {
          range: analyticsRangeForPeriod(reportFilters.period),
          from: period.from.toISOString(), to: period.toExclusive.toISOString()
        });
        return { items: events, truncated: false };
      };
      const loadAssignments = async () => {
        const first: any = await militiaService.getAssignmentReport(1, 100);
        const items: any[] = [...(Array.isArray(first?.items) ? first.items : [])];
        const totalPages = Number(first?.pagination?.totalPages) || 0;
        if (totalPages > 1) {
          // Biết tổng số trang thì tải các trang còn lại song song (giữ
          // nguyên thứ tự/trần 20 trang và cờ chưa đầy đủ như trước).
          const lastPage = Math.min(totalPages, 20);
          const rest = await Promise.all(Array.from({ length: lastPage - 1 }, (_, i) =>
            militiaService.getAssignmentReport(i + 2, 100)));
          rest.forEach((result: any) => items.push(...(Array.isArray(result?.items) ? result.items : [])));
          return { items, truncated: totalPages > 20 };
        }
        let page = 1, truncated = false, result = first;
        while (result?.pagination?.hasNext) {
          if (page >= 20) { truncated = true; break; }
          page++;
          result = await militiaService.getAssignmentReport(page, 100);
          items.push(...(Array.isArray(result?.items) ? result.items : []));
        }
        return { items, truncated };
      };
      const loadOfficial = async () => {
        // Nguồn kết quả Admin thống nhất với Kiểm tra/Hồ sơ/Chất lượng:
        // examAttempts (App tải qua getExamHistory, đã gồm
        // getAdminExamResults của hai backend kỳ ngân hàng) gộp dedupe
        // theo attemptId với lần truy vấn Admin mới nhất. Không còn truy
        // vấn nguồn cũ /api/exams/:id/results — nguồn đó thiếu kết quả
        // kỳ ngân hàng Apps Script (chính thức/thi thử/kiểm tra lại) nên
        // Báo cáo lệch số với Kiểm tra cùng kỳ/cùng phạm vi.
        // BUG-B3-02: danh sách kỳ lỗi tải và chưa có kết quả nào đã tải
        // thì kết quả là chưa biết, không phải 0.
        if (examDisplay.failed && exams.length === 0 && examAttempts.length === 0)
          throw new Error("exam list failed to load");
        let fresh: ExamAttempt[] = [];
        let truncated = examDisplay.failed;
        try {
          fresh = await examService.getAdminExamResults();
        } catch {
          // Truy vấn Admin mới lỗi: chỉ dùng bản examAttempts đã tải
          // thành công trước đó (cùng nguồn với Kiểm tra) và đánh dấu
          // chưa đầy đủ; chưa có bản nào/lỗi tải lịch sử thì báo lỗi
          // tải, không giả thành 0 lượt.
          if (examAttemptsLoadError || examAttempts.length === 0)
            throw new Error("official results failed");
          truncated = true;
        }
        if (examAttemptsLoadError && fresh.length === 0 && examAttempts.length === 0)
          throw new Error("official results failed");
        const merged = mergeExamHistory(fresh, examAttempts);
        const aliases = new Set<string>(reportFilters.examId ? [String(reportFilters.examId)] : []);
        if (reportFilters.examId) exams.forEach(exam => {
          const keys = [exam.id, (exam as any).bankId].filter(k => k && String(k) !== "").map(String);
          if (keys.includes(String(reportFilters.examId))) keys.forEach(k => aliases.add(k));
        });
        const items = reportFilters.examId
          ? merged.filter(a => aliases.has(String(a.examId || (a as any).bankId || "")))
          : merged;
        return { items, truncated };
      };
      // Chỉ tải nguồn của loại đang chọn; nguồn không thuộc loại này
      // không gọi máy chủ và đánh dấu chưa sẵn sàng (không giả số 0),
      // phần hiển thị/xuất của loại đang chọn không dùng các nguồn đó.
      const neededSources = new Set(reportSourcesForKind(reportFilters.kind));
      const loaders = {
        analytics: loadAnalytics, assignments: loadAssignments,
        quality: () => educationQualityService.loadRemoteRecords(),
        centralized: () => militiaService.centralizedSessions(),
        official: loadOfficial, audit: () => auditService.getAuditLogs()
      } as const;
      const settled = await Promise.allSettled(
        (Object.keys(loaders) as Array<keyof typeof loaders>)
          .filter(key => neededSources.has(key))
          .map(async key => [key, await loaders[key]()] as const));
      if (cancelled) return;
      const bySource = new Map<string, PromiseSettledResult<any>>();
      settled.forEach(result => {
        if (result.status === "fulfilled") bySource.set(result.value[0], { status: "fulfilled", value: result.value[1] });
      });
      // Nguồn đã gọi mà lỗi: Promise.allSettled ở trên nuốt khóa; khôi phục
      // trạng thái lỗi theo đúng nguồn còn thiếu trong bySource.
      (Object.keys(loaders) as Array<keyof typeof loaders>)
        .filter(key => neededSources.has(key) && !bySource.has(key))
        .forEach(key => bySource.set(key, { status: "rejected", reason: new Error(key) }));
      const analytics = bySource.get("analytics"), assignments = bySource.get("assignments"),
        quality = bySource.get("quality"), centralized = bySource.get("centralized"),
        official = bySource.get("official"), audit = bySource.get("audit");
      const sourceStatus = (result: PromiseSettledResult<any> | undefined, what: string, truncated?: boolean): ReportSourceStatus =>
        !result ? { state: "unavailable" }
          : result.status === "fulfilled" ? { state: "ok", ...(truncated === undefined ? {} : { truncated }) }
          : sourceError(what);
      const centralizedItems = centralized?.status === "fulfilled"
        ? ((centralized.value as any)?.items || (centralized.value as any)?.sessions || []) : [];
      const nextReportData = {
        analyticsEvents: analytics?.status === "fulfilled" ? analytics.value.items : [],
        assignmentItems: assignments?.status === "fulfilled" ? assignments.value.items : [],
        qualityRecords: quality?.status === "fulfilled" ? quality.value : [],
        centralizedSessions: centralizedItems,
        assessmentAttempts: official?.status === "fulfilled" ? official.value.items : [],
        auditLogs: audit?.status === "fulfilled" ? audit.value : [],
        sources: {
          analytics: sourceStatus(analytics, "hoạt động học tập", analytics?.status === "fulfilled" ? analytics.value.truncated : undefined),
          assignments: sourceStatus(assignments, "nhiệm vụ học tập", assignments?.status === "fulfilled" ? assignments.value.truncated : undefined),
          quality: sourceStatus(quality, "hồ sơ kế hoạch/chất lượng"),
          centralized: sourceStatus(centralized, "học tập trung", centralized?.status === "fulfilled" ? centralizedItems.length >= 50 : undefined),
          official: sourceStatus(official, "kết quả kiểm tra", official?.status === "fulfilled" ? official.value.truncated : undefined),
          audit: sourceStatus(audit, "nhật ký quản trị")
        }
      };
      reportCacheRef.current.set(loadKey, nextReportData);
      setReportData(nextReportData);
      // Chỉ công bố khi gộp xong mọi nguồn của lượt tải này; lượt bị
      // thay thế (đổi kỳ/làm mới) không ghi đè bản đang xác nhận.
      setReportConfirmedKey(loadKey);
      setReportLoading(false);
    };
    void loadReport();
    return () => { cancelled = true; };
    // Chỉ tải lại khi kỳ/kỳ kiểm tra đổi, bấm Làm mới, hoặc nguồn
    // examAttempts/danh sách kỳ chuyển sang đã xác nhận. Không phụ
    // thuộc identity của exams/examAttempts: mảng cập nhật từng phần
    // không kích hoạt công bố số một phần. Các bộ lọc còn lại lọc
    // trên cùng tập dữ liệu đã xác nhận.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminTab, reportLoadKey, reportReloadKey, examHistoryGate.verified, examListSettled]);

  const report = useMemo(() => buildUnifiedReport({
    users, topics, exams,
    analyticsEvents: reportData.analyticsEvents, assignmentItems: reportData.assignmentItems,
    qualityRecords: reportData.qualityRecords, centralizedSessions: reportData.centralizedSessions,
    assessmentAttempts: reportData.assessmentAttempts, auditLogs: reportData.auditLogs,
    sources: reportData.sources, filters: reportFilters
  }), [users, topics, exams, reportData, reportFilters]);
  const reportPlanRows = reportData.qualityRecords.filter((r: any) => r.type === "plan");
  const reportPlanLabels = uniqueDisplayLabels(reportPlanRows.map((plan: any) => ({
    label: plan.payload?.title || "Kế hoạch chưa đặt tên",
    detail: [plan.unit, plan.payload?.period ? formatViMonthLabel(plan.payload.period) : "", statusLabel(plan.status)].filter(Boolean).join(" · "),
  })));
  const reportPlanOptions = reportPlanRows.map((plan: any, index: number) => ({ value: plan.id, label: reportPlanLabels[index] }));
  const reportLessonOptions = [
    ...reportData.qualityRecords.filter((r: any) => r.type === "lesson").map((r: any) => ({ value: r.id, label: r.payload?.title || "Bài giảng chưa đặt tên", detail: [r.unit, statusLabel(r.status)].filter(Boolean).join(" · ") })),
    ...topics.map(topic => ({ value: topic.id, label: topic.title, detail: [topic.category, editorialStatusLabel(topic.editorialStatus)].filter(Boolean).join(" · ") }))
  ].filter((option, index, all) => all.findIndex(item => item.value === option.value) === index);
  const reportLessonLabels = uniqueDisplayLabels(reportLessonOptions);
  const reportLessonDisplayOptions = reportLessonOptions.map((option, index) => ({ value: option.value, label: reportLessonLabels[index] }));
  const exportReport = () => {
    downloadCsvReport(
      `bao-cao-giao-duc-chinh-tri-${reportFilters.period}-${new Date().toISOString().slice(0, 10)}.csv`,
      buildReportExportRows(report, reportFilters)
    );
  };

  // Split users for approval flow
  const displayUsers = dedupeUsersByAccount(users);
  const pendingUsers = displayUsers.filter(u => u.accountStatus === "pending");
  const approvedUsers = displayUsers.filter(u => u.accountStatus !== "pending");
  const activeUsers = users.filter(u => u.accountStatus === "active");
  const normalizeSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const matchesUserFilters = (user: User) => {
    const unitName = resolveUserUnitName(user, units);
    const haystack = normalizeSearch(`${user.fullName} ${user.email || ""} ${user.phone || ""} ${unitName} ${user.unitId || ""}`);
    return (!userSearch.trim() || haystack.includes(normalizeSearch(userSearch.trim())))
      && (userStatusFilter === "all" || user.accountStatus === userStatusFilter)
      && (userRoleFilter === "all" || canonicalRole(user.role) === userRoleFilter)
      && (userUnitFilter === "all" || unitName === userUnitFilter);
  };
  const visiblePendingUsers = pendingUsers.filter(matchesUserFilters);
  const visibleApprovedUsers = approvedUsers.filter(matchesUserFilters);
  const pendingUserView = pageView(visiblePendingUsers, pendingUserPage, 20);
  const approvedUserView = pageView(visibleApprovedUsers, approvedUserPage, 20);
  useEffect(() => { setPendingUserPage(1); setApprovedUserPage(1); }, [userSearch, userStatusFilter, userRoleFilter, userUnitFilter]);
  const roleLabel = (role: UserRole | string) => roleLabelOf(role);
  const isSystemAdmin = canonicalRole(currentUser.role) === UserRole.ADMIN;
  const runUserStatusAction = async (user: User, status: AccountStatus) => {
    if (status !== AccountStatus.ACTIVE) {
      setPendingConfirm({
        title: `${status === AccountStatus.REJECTED ? "Từ chối" : "Tạm khóa"} tài khoản ${user.fullName}?`,
        description: status === AccountStatus.REJECTED
          ? `Tài khoản của ${user.fullName} sẽ bị từ chối và không đăng nhập được.`
          : `Tài khoản của ${user.fullName} sẽ bị tạm khóa và không đăng nhập được cho đến khi được mở khóa.`,
        confirmLabel: status === AccountStatus.REJECTED ? "Từ chối tài khoản" : "Tạm khóa tài khoản",
        danger: true,
        onConfirm: () => void executeUserStatusAction(user, status),
      });
      return;
    }
    await executeUserStatusAction(user, status);
  };
  const executeUserStatusAction = async (user: User, status: AccountStatus) => {
    const actionLabel = status === AccountStatus.ACTIVE ? "phê duyệt/kích hoạt" : status === AccountStatus.REJECTED ? "từ chối" : "tạm khóa";
    setUserActionBusyId(user.id);
    setUserActionMessage("");
    try {
      await onUpdateUserStatus(user.id, status);
      setUserActionMessage(`Đã ${actionLabel} tài khoản ${user.fullName}.`);
    } catch {
      setUserActionMessage(`Chưa thể ${actionLabel} tài khoản ${user.fullName}. Vui lòng thử lại.`);
    } finally {
      setUserActionBusyId("");
    }
  };
  const runUserRoleAction = async (user: User, role: UserRole) => {
    if (role === user.role || !onChangeUserRole) return;
    setPendingConfirm({
      title: `Đổi vai trò ${user.fullName} thành ${roleLabel(role)}?`,
      description: `Quyền truy cập của ${user.fullName} sẽ thay đổi theo vai trò ${roleLabel(role)} ngay sau khi xác nhận.`,
      confirmLabel: "Đổi vai trò",
      onConfirm: () => void executeUserRoleAction(user, role),
    });
  };
  const executeUserRoleAction = async (user: User, role: UserRole) => {
    if (!onChangeUserRole) return;
    setUserActionBusyId(user.id);
    setUserActionMessage("");
    try {
      await onChangeUserRole(user.id, role);
      setUserActionMessage(`Đã đổi vai trò ${user.fullName} thành ${roleLabel(role)}.`);
    } catch {
      setUserActionMessage(`Chưa thể đổi vai trò ${user.fullName}. Vui lòng thử lại.`);
    } finally {
      setUserActionBusyId("");
    }
  };
  const runUserUnitAction = async (user: User, unit: string) => {
    const currentUnit = resolveUserUnitName(user, units);
    if (unit === currentUnit || !onChangeUserUnit) return;
    setPendingConfirm({
      title: `Chuyển ${user.fullName} sang ${unit}?`,
      description: `Tài khoản của ${user.fullName} sẽ chuyển từ ${currentUnit} sang ${unit}; phạm vi quản lý và báo cáo theo đơn vị sẽ thay đổi tương ứng.`,
      confirmLabel: "Chuyển đơn vị",
      onConfirm: () => void executeUserUnitAction(user, unit),
    });
  };
  const executeUserUnitAction = async (user: User, unit: string) => {
    if (!onChangeUserUnit) return;
    setUserActionBusyId(user.id);
    setUserActionMessage("");
    try {
      await onChangeUserUnit(user.id, unit);
      setUserActionMessage(`Đã cập nhật đơn vị của ${user.fullName} thành ${unit}.`);
    } catch {
      setUserActionMessage(`Chưa thể cập nhật đơn vị của ${user.fullName}. Máy chủ cần hỗ trợ thao tác sửa đơn vị.`);
    } finally {
      setUserActionBusyId("");
    }
  };
  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateUser || !newUserName || !newUserEmail || !newUserPassword || !newUserUnitId) return;
    await onCreateUser({
      fullName: newUserName,
      email: newUserEmail,
      phone: newUserPhone,
      temporaryPassword: newUserPassword,
      role: newUserRole,
      unitId: newUserUnitId
    });
    setNewUserName("");
    setNewUserEmail("");
    setNewUserPhone("");
    setNewUserPassword("");
    setShowAddUserForm(false);
  };

  const requestPasswordReset = (user: User) => {
    if (!onResetUserPassword) return;
    setPendingConfirm({
      title: `Đặt mật khẩu khởi tạo mới cho ${user.fullName}`,
      description: `Mật khẩu hiện tại của ${user.fullName} sẽ không còn dùng được sau khi đặt lại.`,
      confirmLabel: "Đặt lại mật khẩu",
      danger: true,
      inputLabel: "Mật khẩu khởi tạo mới",
      inputRequired: true,
      onConfirm: value => { if (value) void onResetUserPassword(user.id, value); },
    });
  };

  const handleCreateTopicSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddTopic || !newTopicTitle || !newTopicContent) return;

    const topic: LearningTopic = {
      id: "t_" + Date.now(),
      title: newTopicTitle,
      category: newTopicCategory,
      description: newTopicDesc,
      content: newTopicContent,
      contentType: "document",
      estimatedMinutes: Number(newTopicMinutes),
      required: newTopicRequired,
      tags: [newTopicCategory, "Mới soạn"],
      difficulty: "Trung bình",
      objective: newTopicObjective.trim(),
      references: ["Tài liệu chính quy", "Quyết định bộ quốc phòng"],
      createdBy: currentUser.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      assignedUnitIds: [],
      assignedUserIds: [],
      editorialStatus: newTopicEditorialStatus,
      situation: newTopicSituation.trim() || undefined,
      discussionQuestions: newTopicDiscussion.split("\n").map(item => item.trim()).filter(Boolean),
      version: newTopicVersion.trim() || undefined,
      reviewedBy: newTopicEditorialStatus === "approved" || newTopicEditorialStatus === "published" ? currentUser.fullName : undefined,
      reviewedAt: newTopicEditorialStatus === "approved" || newTopicEditorialStatus === "published" ? new Date().toISOString() : undefined,
      reviewDueAt: newTopicReviewDueAt || undefined
    };

    onAddTopic(topic);
    setNewTopicTitle("");
    setNewTopicDesc("");
    setNewTopicContent("");
    setNewTopicObjective("");
    setNewTopicSituation("");
    setNewTopicDiscussion("");
    setNewTopicEditorialStatus("draft");
    setNewTopicVersion("1.0");
    setNewTopicReviewDueAt("");
    setShowAddTopicForm(false);
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAssignTopic || !onUpdateTopicAssignment) return;

    const unitIds = assignUnitId === "all" ? [] : [assignUnitId];
    const userIds = assignUserId === "all" ? [] : [assignUserId];

    onUpdateTopicAssignment(activeAssignTopic.id, {
      deadline: assignDeadline || undefined,
      required: assignRequired,
      assignedUnitIds: unitIds,
      assignedUserIds: userIds
    });

    setActiveAssignTopic(null);
    setAssignDeadline("");
    setAssignUnitId("all");
    setAssignUserId("all");
  };

useEffect(()=>{if((!showAddExamForm&&adminTab!=="exams")||examReadOnly)return;let live=true;setEligibleState("loading");(async()=>{const first=await quizService.getQuestionBankPage({page:1,pageSize:100,bankStatus:"published",assessmentType:showAddExamForm?newExamType:undefined});const pages=Math.min(100,Math.ceil(first.total/100));const rest=pages>1?await Promise.all(Array.from({length:pages-1},(_,i)=>quizService.getQuestionBankPage({page:i+2,pageSize:100,bankStatus:"published",assessmentType:showAddExamForm?newExamType:undefined}))):[];if(live){setEligibleQuestions([...first.items,...rest.flatMap(r=>r.items)]);setEligibleState("ready");}})().catch(()=>{if(live){setEligibleState("error");setExamActionMessage("Chưa tải được ngân hàng câu hỏi đã công bố.");}});return()=>{live=false;};},[showAddExamForm,adminTab,examReadOnly,newExamType,eligibleReloadKey]);
  const handleCreateExamSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createExamBusyRef.current) return;
    if (!newExamTitle.trim() || !onAddExam) return;
    const bankQuestions = examReadOnly ? questions : eligibleQuestions;
    const bankCount = bankQuestions.filter(q => newExamSelectedTopicIds.includes(q.topicId)).length;
    if (!newExamSelectedTopicIds.length) { setExamActionMessage("Chọn ít nhất một chuyên đề cho kỳ kiểm tra."); return; }
    if (newExamQuestionCount < 1 || newExamQuestionCount > bankCount) {
      setExamActionMessage(`Số câu phải từ 1 đến ${bankCount} (số câu hiện có của chuyên đề đã chọn).`);
      return;
    }
    const startDate = newExamStart ? new Date(newExamStart) : new Date();
    const endDate = newExamEnd ? new Date(newExamEnd) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
      setExamActionMessage("Thời gian mở/đóng kỳ kiểm tra không hợp lệ.");
      return;
    }
    // FIX-01: reuse the attempt identity while the material form content
    // is unchanged, so a retry sends the identical id/operationId/dates
    // and the backend returns the already-created exam instead of a
    // duplicate. Any material edit starts a fresh attempt.
    const materialKey = JSON.stringify([newExamTitle.trim(), newExamDesc, newExamType,
      newExamDuration, newExamQuestionCount, newExamStart, newExamEnd, newExamScope,
      newExamCategory, [...newExamSelectedTopicIds].sort()]);
    if (!createExamAttemptRef.current || createExamAttemptRef.current.materialKey !== materialKey) {
      const suffix = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID().replace(/-/g, "")
        : `${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
      createExamAttemptRef.current = {
        materialKey,
        examId: `exam_${suffix.slice(0, 16)}`,
        operationId: `exam_create_${suffix}`,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
      };
    }
    const attempt = createExamAttemptRef.current;
    // Tạo mới luôn là bản nháp: phê duyệt rồi công bố là hai bước riêng
    // qua máy chủ. Sàn Đạt cố định 5 theo thang xếp loại, không nhập tay.
    const exam: Exam = {
      id: attempt.examId,
      operationId: attempt.operationId,
      title: newExamTitle.trim(),
      description: newExamDesc,
      topicIds: newExamSelectedTopicIds,
      durationMinutes: Math.max(1, Number(newExamDuration) || 20),
      questionCount: newExamQuestionCount,
      startDate: attempt.startDate,
      endDate: attempt.endDate,
      passingScore: 5,
      allowReview: true,
      status: "inactive",
      lifecycleStatus: "draft",
      assessmentType: newExamType,
      assignmentScope: newExamScope,
      assignedMilitiaCategories: newExamScope === "category" && newExamCategory ? [newExamCategory] : [],
      createdBy: currentUser.id
    };
    createExamBusyRef.current = true; setCreateExamBusy(true);
    try {
      await onAddExam(exam);
    } catch (err) {
      // Keep the attempt identity: retrying the unchanged form replays
      // the same operation instead of creating a second exam.
      setExamActionMessage(err instanceof Error ? err.message : "Chưa tạo được kỳ kiểm tra.");
      return;
    } finally {
      createExamBusyRef.current = false; setCreateExamBusy(false);
    }
    createExamAttemptRef.current = null;
    setExamActionMessage("Đã tạo bản nháp kỳ kiểm tra. Cần phê duyệt rồi mới công bố; người học chưa thấy kỳ này.");
    setNewExamTitle(""); setNewExamDesc(""); setNewExamSelectedTopicIds([]);
    setShowAddExamForm(false);
  };

  const runExamLifecycle = async (exam: Exam, action: "approve" | "publish" | "archive") => {
    setExamActionBusyId(exam.id); setExamActionMessage("");
    try {
      if (action === "archive") {
        const updated=await examService.archiveExam(exam.id);
        setExamOverrides(previous => ({ ...previous, [exam.id]: { ...previous[exam.id], status: updated.status||"expired", lifecycleStatus: updated.lifecycleStatus||"archived" } }));
        setExamActionMessage("Đã đóng/lưu trữ kỳ kiểm tra; kết quả và lịch sử vẫn giữ nguyên.");
      } else {
        const updated = action === "approve" ? await examService.approveExam(exam.id) : await examService.publishExam(exam.id);
        setExamOverrides(previous => ({ ...previous, [exam.id]: { ...previous[exam.id], lifecycleStatus: updated.lifecycleStatus, status: updated.status } }));
        setExamActionMessage(action === "approve" ? "Đã phê duyệt kỳ kiểm tra. Công bố là bước tiếp theo." : "Đã công bố kỳ kiểm tra cho đúng diện đối tượng.");
      }
    } catch (error) {
      setExamActionMessage(error instanceof Error ? error.message : "Chưa thực hiện được thao tác vòng đời kỳ kiểm tra.");
    } finally { setExamActionBusyId(""); }
  };

  const confirmExamLifecycle = (exam: Exam, action: "approve" | "publish" | "archive") => {
    const copy = {
      approve: { title: `Phê duyệt kỳ kiểm tra “${cleanExamTitle(exam.title)}”?`, description: "Kỳ kiểm tra sẽ chuyển sang trạng thái đã phê duyệt; người học vẫn chưa thấy kỳ này cho đến khi được công bố. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Phê duyệt", danger: false },
      publish: { title: `Công bố kỳ kiểm tra “${cleanExamTitle(exam.title)}”?`, description: "Kỳ kiểm tra sẽ được công bố cho đúng diện đối tượng; người học thuộc diện sẽ thấy kỳ này và làm bài theo thời gian mở đã đặt. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Công bố", danger: false },
      archive: { title: `Đóng/lưu trữ kỳ kiểm tra “${cleanExamTitle(exam.title)}”?`, description: "Kỳ kiểm tra sẽ đóng và chuyển vào lưu trữ; người học không làm bài kỳ này được nữa, kết quả và lịch sử vẫn giữ nguyên. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Đóng/lưu trữ", danger: true }
    }[action];
    setPendingConfirm({ ...copy, onConfirm: () => void runExamLifecycle(exam, action) });
  };

  const flatOrganizations = flattenOrganizationTree(organizationTree);
  const selectedOrganization =
    flatOrganizations.find(item => item.organizationId === selectedOrganizationId) ||
    flatOrganizations[0];
  // Số cây đơn vị gồm cả đơn vị trực thuộc (thống kê máy chủ là số trực
  // tiếp từng đơn vị): cha không hiện 0 khi con có quân số.
  const organizationDisplayStats = organizationSubtreeStats(organizationTree, organizationStats);
  const selectedStats = selectedOrganization
    ? organizationDisplayStats.get(selectedOrganization.organizationId)
    : undefined;
  const selectedAliases = selectedOrganization
    ? organizationAliases.filter(item => item.organizationId === selectedOrganization.organizationId)
    : [];
  const filteredOrganizations = flatOrganizations.filter(item => {
    if (!organizationSearch.trim()) return true;
    const query = organizationSearch.toLowerCase();
    return `${item.canonicalName} ${item.shortName} ${item.code}`.toLowerCase().includes(query);
  });

  const handleAddOrganizationAlias = async () => {
    if (!selectedOrganization || !newAlias.trim()) return;
    setOrganizationLoading(true);
    setOrganizationMessage("");
    try {
      const alias = await organizationService.addAlias(newAlias.trim(), selectedOrganization.organizationId);
      setOrganizationAliases(prev => [...prev.filter(item => item.normalizedAlias !== alias.normalizedAlias), alias]);
      setNewAlias("");
      await loadOrganizationDomain();
      setOrganizationMessage("Đã ghi nhận bí danh đơn vị.");
    } catch (error) {
      setOrganizationMessage(error instanceof Error ? error.message : "Chưa thực hiện được thao tác quản trị bí danh. Vui lòng thử lại.");
    } finally {
      setOrganizationLoading(false);
    }
  };

  const handleRunOrganizationMigration = async () => {
    setOrganizationLoading(true);
    setOrganizationMessage("");
    try {
      const result = await organizationService.migrateUserOrganizations();
      setMigrationResult(result);
      if (result.ok) await loadOrganizationDomain();
      setOrganizationMessage(result.message);
    } catch (error) {
      setOrganizationMessage(error instanceof Error ? error.message : "Không thể chạy đồng bộ đơn vị.");
    } finally {
      setOrganizationLoading(false);
    }
  };

  const renderOrganizationRow = (node: OrganizationTreeNode, depth = 0): React.ReactNode => {
    const stats = organizationDisplayStats.get(node.organizationId)
      || organizationSubtreeStats([node], organizationStats).get(node.organizationId);
    const children = (node.children || []).map(child => renderOrganizationRow(child, depth + 1));
    const isSelected = selectedOrganizationId === node.organizationId;
    return (
      <React.Fragment key={node.organizationId}>
        <button
          type="button"
          onClick={() => setSelectedOrganizationId(node.organizationId)}
          className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-[9px] px-3 py-2 text-left transition ${
            isSelected ? "bg-[var(--brand-warm)] text-[var(--app-color-brand-primary)]" : "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-primary)]"
          }`}
          style={{ paddingLeft: `${12 + depth * 14}px` }}
        >
          <span className="min-w-0">
            <span className="block truncate text-caption font-extrabold">{node.displayName}</span>
            <span className="block truncate text-caption font-semibold text-[var(--app-color-text-muted)]">{node.shortName} • {organizationScopeLevelLabel(node.scopeLevel)}</span>
          </span>
          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-caption font-extrabold text-[var(--app-color-text-secondary)]"
            title="Tài khoản đã liên kết tổ chức, gồm đơn vị trực thuộc" aria-label={`${stats?.memberCount || 0} tài khoản đã liên kết tổ chức gồm đơn vị trực thuộc`}>
            {stats?.memberCount || 0}
          </span>
        </button>
        {children}
      </React.Fragment>
    );
  };

  if (!canUseAdminPanel || (embedded && activeSection === "organizations" && !canManageSystem)) {
    return (
      <section className="pixel-surface mx-auto max-w-xl p-6 text-center" role="alert">
        <ShieldAlert className="mx-auto text-[var(--app-color-brand-primary)]" size={34} aria-hidden="true" />
        <h2 className="mt-3 text-lg font-extrabold">Đồng chí không có quyền truy cập khu vực này</h2>
        <p className="mt-2 text-sm text-[var(--app-color-text-muted)]">Chức năng quản trị, hệ thống và báo cáo toàn đơn vị chỉ dành cho chính trị viên, lãnh đạo hoặc quản trị viên theo thẩm quyền.</p>
      </section>
    );
  }

  return (
    <div className="space-y-3 text-xs font-sans" id="admin-panel-container">
      
      {/* SECTION HEADER BAR */}
      {!embedded && <div className="pixel-surface space-y-3 p-4">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-[var(--brand-warm)] text-[var(--app-color-brand-primary)] rounded-[9px]">
            <ShieldAlert size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-extrabold text-[var(--app-color-text-primary)] uppercase tracking-tight">Khu vực quản trị</h2>
            <p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase truncate">CÁN BỘ CHÍNH TRỊ: {currentUser.fullName}</p>
          </div>
        </div>

        {isStaticLegacyMode && (
          <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200 text-caption font-bold text-amber-900 leading-relaxed">
            Ngân hàng câu hỏi, kỳ kiểm tra và kết quả hiển thị ở mục Kỳ thi. Tạo/phê duyệt/công bố kỳ mới thực hiện qua nguồn dữ liệu chính thức của đơn vị, không tạo bản nháp giả trên thiết bị.
          </div>
        )}

        {/* Dynamic Admin Sub-tabs */}
        <div className="flex gap-1 bg-slate-100 p-1 rounded-[9px] text-caption font-extrabold uppercase tracking-wider text-center">
          <button type="button"
            onClick={() => setAdminTab("organizations")}
            className={`min-h-11 flex-1 py-2 rounded-lg cursor-pointer transition ${
              adminTab === "organizations" ? "bg-white text-[var(--app-color-brand-primary-dark)] app-shadow-low" : "text-[var(--app-color-text-muted)]"
            }`}
          >
            Tổ chức
          </button>

          <button type="button"
            onClick={() => setAdminTab("users")}
            className={`min-h-11 flex-1 py-2 rounded-lg cursor-pointer transition ${
              adminTab === "users" ? "bg-white text-[var(--app-color-brand-primary-dark)] app-shadow-low" : "text-[var(--app-color-text-muted)]"
            }`}
          >
            Quân số
          </button>
          
          <button
            type="button"
            disabled={isStaticLegacyMode || !canEditContent}
            onClick={() => !isStaticLegacyMode && canEditContent && setAdminTab("topics")}
            title={isStaticLegacyMode ? "Chức năng quản lý nội dung hiện chưa được mở" : undefined}
            className={`min-h-11 flex-1 py-2 rounded-lg cursor-pointer transition ${
              adminTab === "topics" ? "bg-white text-[var(--app-color-brand-primary-dark)] app-shadow-low" : "text-[var(--app-color-text-muted)]"
            } ${isStaticLegacyMode ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            Giáo án
          </button>

          <button
            type="button"
            disabled={!canOpenExams}
            onClick={() => canOpenExams && setAdminTab("exams")}
            title={!canOpenExams ? "Tài khoản chưa có quyền quản lý kiểm tra" : undefined}
            className={`min-h-11 flex-1 py-2 rounded-lg cursor-pointer transition ${
              adminTab === "exams" ? "bg-white text-[var(--app-color-brand-primary-dark)] app-shadow-low" : "text-[var(--app-color-text-muted)]"
            } ${isStaticLegacyMode ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            Kỳ thi
          </button>

          <button type="button"
            onClick={() => setAdminTab("reports")}
            className={`min-h-11 flex-1 py-2 rounded-lg cursor-pointer transition ${
              adminTab === "reports" ? "bg-white text-[var(--app-color-brand-primary-dark)] app-shadow-low" : "text-[var(--app-color-text-muted)]"
            }`}
          >
            Báo cáo
          </button>
        </div>
      </div>}

      {adminTab === "organizations" && (
        <div className="space-y-3 motion-fade-in" id="admin-organizations-subpanel">
          {organizationMessage && (
            <div className="rounded-[10px] bg-amber-50 p-3 text-caption font-bold leading-relaxed text-amber-900" role="status">
              {organizationMessage}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
            <div className="pixel-surface space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[var(--app-color-text-muted)]">Cây tổ chức</h3>
                {organizationLoading && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-caption font-extrabold text-amber-800" role="status">Đang tải</span>}
              </div>

              <label className="flex min-h-11 items-center gap-2 rounded-[10px] bg-[var(--app-color-surface-soft)] px-3">
                <Search size={14} className="text-[var(--app-color-text-muted)]" />
                <input
                  value={organizationSearch}
                  onChange={event => setOrganizationSearch(event.target.value)}
                  placeholder="Tìm đơn vị"
                  aria-label="Tìm kiếm đơn vị"
                  className="min-w-0 flex-1 bg-transparent text-caption font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
                />
              </label>

              <div className="max-h-96 space-y-1 overflow-y-auto pr-1">
                {organizationSearch.trim()
                  ? filteredOrganizations.map(item => renderOrganizationRow({ ...item, children: [] }))
                  : organizationTree.map(item => renderOrganizationRow(item))}
              </div>
            </div>

            <div className="pixel-surface space-y-3 p-4">
              <h4 className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">Chi tiết tổ chức</h4>

              {selectedOrganization ? (
                <>
                  <div>
                    <p className="text-label font-extrabold text-[var(--app-color-text-primary)]">{selectedOrganization.canonicalName}</p>
                    <p className="mt-1 text-caption font-semibold text-[var(--app-color-text-muted)]">{organizationTypeLabel(selectedOrganization.organizationType)} · {organizationScopeLevelLabel(selectedOrganization.scopeLevel)}</p>
                    <p className="mt-1 text-caption font-bold text-[var(--app-color-text-muted)]">{statusLabel(selectedOrganization.status)}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 border-y border-[var(--app-color-divider)] py-2">
                    <div className="text-center">
                      <p className="text-base font-extrabold text-[var(--app-color-text-primary)]">{selectedStats?.memberCount || 0}</p>
                      <p className="text-caption font-bold text-[var(--app-color-text-muted)]">Tài khoản đã liên kết tổ chức (gồm đơn vị con)</p>
                    </div>
                    <div className="text-center">
                      <p className="text-base font-extrabold text-green-700">{selectedStats?.activeCount || 0}</p>
                      <p className="text-caption font-bold text-[var(--app-color-text-muted)]">Tài khoản hoạt động</p>
                    </div>
                    <div className="text-center">
                      <p className="text-base font-extrabold text-amber-700">{selectedStats?.pendingCount || 0}</p>
                      <p className="text-caption font-bold text-[var(--app-color-text-muted)]">Tài khoản chờ duyệt</p>
                    </div>
                  </div>

                  {selectedStats && selectedStats.childMemberCount > 0 && (
                    <p className="text-caption font-semibold text-[var(--app-color-text-muted)]">
                      Trực tiếp thuộc đơn vị: {selectedStats.directMemberCount} · thuộc đơn vị con: {selectedStats.childMemberCount}
                    </p>
                  )}
                  {selectedOrganization.organizationId === "ORG_YENTHE" && (
                    <p className="rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold leading-relaxed text-[var(--app-color-text-secondary)]">
                      Quân số hiện tại theo hồ sơ lực lượng Ban CHQS xã Yên Thế (đang phục vụ + tạm vắng, loại đã ra khỏi lực lượng): {currentForceScopeUsers(users).length} người. Số {selectedStats?.memberCount || 0} ở trên là tài khoản đã liên kết tổ chức — hai định nghĩa khác nhau nên không cộng/trừ trực tiếp; chênh lệch cần rà liên kết tổ chức và đồng bộ từng tài khoản.
                    </p>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">Bí danh</p>
                    </div>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {selectedAliases.length > 0 ? selectedAliases.map(alias => (
                        <div key={`${alias.alias}_${alias.organizationId}`} className="flex min-h-9 items-center justify-between rounded-[9px] bg-[var(--app-color-surface-soft)] px-3 text-caption">
                          <span className="font-bold text-[var(--app-color-text-primary)]">{alias.alias}</span>
                          <span className="font-bold text-[var(--app-color-text-muted)]">{statusLabel(alias.status)}</span>
                        </div>
                      )) : (
                        <p className="rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold text-[var(--app-color-text-muted)]">
                          Chưa có bí danh cho đơn vị này.
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <input
                        value={newAlias}
                        onChange={event => setNewAlias(event.target.value)}
                        placeholder="Thêm bí danh đơn vị" aria-label="Thêm bí danh đơn vị"
                        className="min-h-11 min-w-0 flex-1 rounded-[9px] border border-[var(--app-color-border)] px-3 text-caption font-semibold"
                      />
                      <button
                        type="button"
                        onClick={handleAddOrganizationAlias}
                        disabled={!newAlias.trim() || organizationLoading}
                        className="inline-flex min-h-11 items-center gap-1 rounded-[9px] border border-[var(--app-color-border-strong)] bg-white px-3 text-caption font-extrabold text-[var(--app-color-text-primary)] disabled:opacity-50"
                      >
                        <Link2 size={13} />
                        Thêm
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <p className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-4 text-center text-caption font-semibold text-[var(--app-color-text-muted)]">
                  Chưa có tổ chức để hiển thị.
                </p>
              )}
            </div>
          </div>

          <div className="pixel-surface space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4 className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)]">Đồng bộ tài khoản vào tổ chức</h4>
                <p className="mt-1 text-caption font-semibold leading-relaxed text-[var(--app-color-text-muted)]">
                  Chuẩn hóa đơn vị của tài khoản theo danh mục hiện có.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunOrganizationMigration}
                disabled={organizationLoading}
                className="min-h-11 shrink-0 rounded-[9px] bg-[var(--app-color-brand-primary)] px-3 text-caption font-extrabold text-white disabled:opacity-50"
              >
                Chạy đồng bộ
              </button>
            </div>

            {!migrationResult && !organizationLoading && (
              <p className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold text-[var(--app-color-text-muted)]" role="status">
                Chưa chạy đồng bộ trong phiên này. Số tài khoản đã liên kết ở trên là số máy chủ hiện có, chưa phải kết quả đồng bộ mới.
              </p>
            )}
            {organizationLoading && (
              <p className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold text-[var(--app-color-text-muted)]" role="status" aria-busy="true">Đang xử lý đồng bộ…</p>
            )}
            {migrationResult && (
              <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold leading-relaxed text-[var(--app-color-text-secondary)]">
                <p><strong>Kết quả:</strong> {migrationResult.message}</p>
                <p>Tạo mới: {migrationResult.createdLinks} • Cập nhật: {migrationResult.updatedLinks || 0} • Bỏ qua: {migrationResult.skippedExisting}</p>
                {migrationResult.backendPatchRequired && (
                  <p className="mt-1 font-extrabold text-amber-800">Cần kết nối máy chủ để ghi dữ liệu thật.</p>
                )}
                {migrationResult.unresolvedUnits.length > 0 && (
                  <p className="mt-1">Đơn vị chưa khớp: {migrationResult.unresolvedUnits.join(", ")}</p>
                )}
                {(migrationResult.duplicateAliases?.length || 0) > 0 && (
                  <p className="mt-1">Bí danh đang thuộc tổ chức khác, chưa ghi đè: {migrationResult.duplicateAliases?.join(", ")}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1. USERS LIST & APPROVAL PANEL */}
      {adminTab === "users" && (
        <div className="space-y-3 motion-fade-in" id="admin-users-subpanel">
          <section className="space-y-3" aria-label="Khu vực tìm kiếm tài khoản người học">
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_minmax(190px,0.55fr)_minmax(190px,0.55fr)_minmax(220px,0.7fr)]">
              <label className="flex min-h-11 items-center gap-2 rounded-[9px] border border-[var(--app-color-border)] px-3">
                <Search size={16} aria-hidden="true" />
                <input value={userSearch} onChange={event => setUserSearch(event.target.value)} placeholder="Tìm họ tên, tài khoản, đơn vị" className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]" aria-label="Tìm kiếm tài khoản người học" />
              </label>
              <select value={userStatusFilter} onChange={event => setUserStatusFilter(event.target.value as typeof userStatusFilter)} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] px-3 text-sm font-bold" aria-label="Lọc tài khoản người học theo trạng thái">
                <option value="all">Tất cả trạng thái</option><option value="pending">Chờ phê duyệt</option><option value="active">Đang hoạt động</option><option value="suspended">Tạm khóa</option>
              </select>
              <select value={userRoleFilter} onChange={event => setUserRoleFilter(event.target.value as typeof userRoleFilter)} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] px-3 text-sm font-bold" aria-label="Lọc theo vai trò">
                <option value="all">Tất cả vai trò</option><option value={UserRole.MEMBER}>Học viên</option><option value={UserRole.INSTRUCTOR}>Giảng viên</option><option value={UserRole.POLITICAL_OFFICER}>Chính trị viên</option><option value={UserRole.LEADER}>Lãnh đạo / Chỉ huy</option><option value={UserRole.ADMIN}>Quản trị viên</option>
              </select>
              <select value={userUnitFilter} onChange={event => setUserUnitFilter(event.target.value)} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] px-3 text-sm font-bold" aria-label="Lọc tài khoản người học theo đơn vị">
                <option value="all">Tất cả đơn vị</option>
                {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                <option value={UNKNOWN_UNIT_NAME}>{UNKNOWN_UNIT_NAME}</option>
              </select>
            </div>
            {userActionMessage && <p className="rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-sm font-bold text-[var(--app-color-text-secondary)]" role="status">{userActionMessage}</p>}
          </section>
          {isSystemAdmin && !isStaticLegacyMode && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h3 className="text-caption font-extrabold uppercase tracking-widest text-[var(--app-color-text-muted)]">Quản lý tài khoản</h3>
                <button
                  type="button"
                  onClick={() => setShowAddUserForm(value => !value)}
                  className="py-1.5 px-3 bg-[var(--app-color-brand-primary)] text-white font-bold text-caption rounded-lg flex items-center gap-1"
                >
                  <UserPlus size={12} />
                  {showAddUserForm ? "Đóng" : "Tạo tài khoản"}
                </button>
              </div>
              {showAddUserForm && (
                <form onSubmit={handleCreateUserSubmit} className="pixel-surface space-y-2.5 p-4 text-xs">
                  <label className="block font-bold">Họ và tên <span aria-hidden="true" className="text-[var(--app-color-danger-text)]">*</span><input aria-label="Họ và tên" value={newUserName} onChange={e => setNewUserName(e.target.value)} className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] px-3 py-2" required /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block font-bold">Email <span aria-hidden="true" className="text-[var(--app-color-danger-text)]">*</span><input type="email" aria-label="Email" value={newUserEmail} onChange={e => setNewUserEmail(e.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] px-3 py-2" required /></label>
                    <label className="block font-bold">Số điện thoại<input aria-label="Số điện thoại" value={newUserPhone} onChange={e => setNewUserPhone(e.target.value)} className="mt-1 min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] px-3 py-2" /></label>
                  </div>
                  <label className="block font-bold">Mật khẩu khởi tạo <span aria-hidden="true" className="text-[var(--app-color-danger-text)]">*</span><input type="password" aria-label="Mật khẩu khởi tạo" minLength={8} value={newUserPassword} onChange={e => setNewUserPassword(e.target.value)} className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] px-3 py-2" required /></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block font-bold">Vai trò<select aria-label="Vai trò" value={newUserRole} onChange={e => setNewUserRole(e.target.value as UserRole)} className="min-w-0 px-2 py-2 border border-[var(--app-color-border)] rounded-lg">
                      <option value={UserRole.MEMBER}>Học viên</option>
                      <option value={UserRole.INSTRUCTOR}>Giảng viên</option>
                      <option value={UserRole.POLITICAL_OFFICER}>Chính trị viên</option>
                      <option value={UserRole.LEADER}>Lãnh đạo / Chỉ huy</option>
                      <option value={UserRole.ADMIN}>Quản trị viên</option>
                    </select></label>
                    <label className="block font-bold">Đơn vị <span aria-hidden="true" className="text-[var(--app-color-danger-text)]">*</span><select aria-label="Đơn vị" value={newUserUnitId} onChange={e => setNewUserUnitId(e.target.value)} className="min-w-0 px-2 py-2 border border-[var(--app-color-border)] rounded-lg" required>
                      {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                    </select></label>
                  </div>
                  <button type="submit" className="w-full py-2 bg-[var(--app-color-brand-primary)] text-white font-bold rounded-lg">Tạo tài khoản và yêu cầu đổi mật khẩu</button>
                </form>
              )}
            </div>
          )}
          
          {isStaticLegacyMode && (
            <section className="pixel-surface space-y-2 p-4 text-sm leading-relaxed" aria-label="Quy trình cấp tài khoản thật">
              <h3 className="font-extrabold text-[var(--app-color-text-primary)]">Cấp tài khoản thật</h3>
              <ol className="list-decimal space-y-1 pl-5 text-[var(--app-color-text-secondary)]">
                <li>Chính trị viên cùng đơn vị phê duyệt tài khoản người học. Chỉ quản trị viên hiện hữu mới gán vai trò chính trị viên hoặc quản trị viên.</li>
                <li>Không gửi mật khẩu qua chat. Tài khoản đầu tiên có quyền quản trị phải do đầu mối quản trị hệ thống xác thực cấp ở phía máy chủ.</li>
              </ol>
            </section>
          )}

          {/* A. Pending requests */}
          <div className="space-y-2">
            <h3 className="text-caption font-extrabold uppercase tracking-widest text-[var(--app-color-text-muted)] pl-1 flex items-center gap-1">
              <span>Yêu cầu chờ phê duyệt</span>
              <span>({pendingUsers.length})</span>
            </h3>

            {visiblePendingUsers.length > 0 ? (
              pendingUserView.rows.map(u => {
                const unitName = resolveUserUnitName(u, units);
                return (
                  <div key={u.id} className="flex flex-col gap-3 rounded-[var(--app-radius-card)] border border-amber-100 bg-amber-50/60 p-4 text-xs app-shadow-low">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-[var(--app-color-text-primary)] text-label">{u.fullName}</span>
                        <span className="px-2 py-0.5 rounded-full font-extrabold text-caption uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-200">
                          Chờ duyệt
                        </span>
                      </div>
                      <p className="text-[var(--app-color-text-muted)] font-semibold text-caption">Đơn vị đăng ký: {unitName}</p>
                      <p className="text-caption text-[var(--app-color-text-muted)] font-mono">Email: {u.email} • SĐT: {u.phone}</p>
                    </div>

                    {isSystemAdmin && onChangeUserUnit && (
                      <label className="block text-caption font-bold text-[var(--app-color-text-muted)]">
                        Đơn vị chuẩn
                        <select value={unitName === UNKNOWN_UNIT_NAME ? "" : unitName} onChange={event => void runUserUnitAction(u, event.target.value)} disabled={userActionBusyId === u.id} className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-sm font-bold" aria-label={`Đơn vị của ${u.fullName}`}>
                          <option value="" disabled>{UNKNOWN_UNIT_NAME} — chọn đơn vị</option>
                          {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                        </select>
                      </label>
                    )}
                    {canApproveAccounts && <div className="flex items-center gap-2 pt-1">
                      <button type="button" aria-label={`Phê duyệt tài khoản ${u.fullName} (${unitName})`}
                        onClick={() => void runUserStatusAction(u, AccountStatus.ACTIVE)} disabled={userActionBusyId === u.id}
                        className="flex-1 py-2.5 border border-[var(--app-color-border-strong)] bg-white text-[var(--app-color-text-primary)] font-extrabold text-caption uppercase rounded-[9px] transition flex items-center justify-center gap-1 cursor-pointer min-h-11"
                      >
                        <CheckCircle size={12} />
                        <span>{userActionBusyId === u.id ? "Đang xử lý..." : "Phê duyệt"}</span>
                      </button>
                      <button type="button" aria-label={`Từ chối tài khoản ${u.fullName} (${unitName})`}
                        onClick={() => void runUserStatusAction(u, AccountStatus.REJECTED)} disabled={userActionBusyId === u.id}
                        className="flex-1 py-2.5 bg-white hover:bg-[var(--brand-warm)] text-red-700 font-extrabold text-caption uppercase rounded-[9px] border border-red-200 transition flex items-center justify-center gap-1 cursor-pointer min-h-11"
                      >
                        <XCircle size={12} />
                        <span>Từ chối</span>
                      </button>
                    </div>}
                  </div>
                );
              })
            ) : (
              <div className="pixel-surface p-4 py-6 text-center font-semibold text-[var(--app-color-text-muted)]">
                Không có tài khoản chờ duyệt phù hợp bộ lọc.
              </div>
            )}
          </div>

          <PaginationControls {...pendingUserView} label="tài khoản chờ phê duyệt" onPageChange={setPendingUserPage} />
          {/* B. Approved military list */}
          <div className="space-y-2">
            <h3 className="text-caption font-extrabold uppercase tracking-widest text-[var(--app-color-text-muted)] pl-1">
              Tài khoản đã duyệt trong phạm vi quản lý ({visibleApprovedUsers.length}/{approvedUsers.length} tài khoản)
            </h3>

            <div className="space-y-2.5">
              {approvedUserView.rows.map(u => {
                const unitName = resolveUserUnitName(u, units);
                return (
                  <div key={u.id} className="pixel-surface flex flex-col gap-3 p-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-[var(--app-color-text-primary)] text-caption">{u.fullName}</span>
                        <span className={`px-2 py-0.5 rounded-full font-extrabold text-caption uppercase tracking-wide border ${
                          u.accountStatus === "active" ? "bg-green-50 border-green-200 text-green-700" : "bg-[var(--brand-warm)] border-red-200 text-red-800"
                        }`}>
                          {u.accountStatus === "active" ? "Kích hoạt" : "Bị khóa"}
                        </span>
                      </div>
                      <p className="text-[var(--app-color-text-muted)] font-semibold text-caption">
                        Vai trò: {roleLabel(u.role)} • {unitName}
                      </p>
                      <p className="text-caption text-[var(--app-color-text-muted)] font-mono">{u.email}</p>
                    </div>

                    {isSystemAdmin && u.id !== currentUser.id && (
                      <div className="pt-2 border-t border-[var(--app-color-divider)] flex flex-wrap items-center gap-2 justify-end">
                        <select
                          value={canonicalRole(u.role) || UserRole.MEMBER}
                          onChange={e => void runUserRoleAction(u, e.target.value as UserRole)} disabled={userActionBusyId === u.id}
                          className="mr-auto min-h-11 px-2 py-1.5 border border-[var(--app-color-border)] rounded-lg text-caption font-bold bg-white"
                          aria-label={`Vai trò của ${u.fullName}`}
                        >
                          <option value={UserRole.MEMBER}>Học viên</option>
                          <option value={UserRole.INSTRUCTOR}>Giảng viên</option>
                          <option value={UserRole.POLITICAL_OFFICER}>Chính trị viên</option>
                          <option value={UserRole.LEADER}>Lãnh đạo / Chỉ huy</option>
                          <option value={UserRole.ADMIN}>Quản trị viên</option>
                        </select>
                        {onChangeUserUnit && (
                          <select value={unitName === UNKNOWN_UNIT_NAME ? "" : unitName} onChange={event => void runUserUnitAction(u, event.target.value)} disabled={userActionBusyId === u.id} className="min-h-11 px-2 py-1.5 border border-[var(--app-color-border)] rounded-lg text-caption font-bold bg-white" aria-label={`Đơn vị của ${u.fullName}`}>
                            <option value="" disabled>{UNKNOWN_UNIT_NAME}</option>
                            {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                          </select>
                        )}
                        {!isStaticLegacyMode && (
                          <button type="button" aria-label={`Đặt lại mật khẩu cho ${u.fullName} (${unitName})`}
                            onClick={() => requestPasswordReset(u)}
                            className="min-h-11 py-1.5 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-caption uppercase rounded-lg border border-amber-100"
                          >
                            Đặt lại mật khẩu
                          </button>
                        )}
                        {u.accountStatus === "active" ? (
                          <button type="button" aria-label={`Tạm khóa tài khoản ${u.fullName} (${unitName})`}
                            onClick={() => void runUserStatusAction(u, AccountStatus.SUSPENDED)} disabled={userActionBusyId === u.id}
                            className="min-h-11 py-1.5 px-3 bg-[var(--brand-warm)] hover:bg-red-100 text-red-700 font-bold text-caption uppercase rounded-lg transition border border-red-100 cursor-pointer"
                          >
                            Tạm khóa tài khoản
                          </button>
                        ) : (
                          <button type="button" aria-label={`Mở khóa tài khoản ${u.fullName} (${unitName})`}
                            onClick={() => void runUserStatusAction(u, AccountStatus.ACTIVE)} disabled={userActionBusyId === u.id}
                            className="min-h-11 py-1.5 px-3 bg-[var(--brand-warm)] hover:bg-[var(--brand-warm)] text-[var(--app-color-brand-primary)] font-bold text-caption uppercase rounded-lg transition border border-[var(--app-color-border)] cursor-pointer"
                          >
                            Mở khóa tài khoản
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {visibleApprovedUsers.length === 0 && (
                <div className="pixel-surface p-4 py-6 text-center font-semibold text-[var(--app-color-text-muted)]">
                  Không có tài khoản phù hợp bộ lọc.
                </div>
              )}
            </div>
            <PaginationControls {...approvedUserView} label="tài khoản đã duyệt" onPageChange={setApprovedUserPage} />
          </div>
        </div>
      )}

      {/* 2. TOPICS MANAGEMENT & ASSIGNMENT */}
      {adminTab === "topics" && canEditContent && !isStaticLegacyMode && (
        <div className="space-y-3 motion-fade-in" id="admin-topics-subpanel">
          <div className="flex justify-between items-center px-1">
            <div><h2 className="text-base font-extrabold">Bài giảng và chuyên đề</h2><p className="text-caption font-semibold text-[var(--app-color-text-muted)]">{topics.length} chuyên đề/bài học trong danh mục học tập (chuyên đề gốc gộp bài giảng/học liệu đã phát hành); khác số bản ghi bài giảng quản trị mọi trạng thái ở Kế hoạch/Tổ chức giáo dục.</p></div>
            <button type="button"
              onClick={() => setShowAddTopicForm(!showAddTopicForm)}
              aria-expanded={showAddTopicForm}
              className={`min-h-11 py-1.5 px-3 font-extrabold text-caption rounded-lg transition flex items-center gap-1 cursor-pointer ${showAddTopicForm ? "border border-[var(--app-color-border-strong)] bg-white text-[var(--app-color-text-primary)]" : "bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white"}`}
            >
              <Plus size={12} />
              <span>{showAddTopicForm ? "Đóng" : "Soạn chuyên đề mới"}</span>
            </button>
          </div>

          {/* Add topic form overlay */}
          {showAddTopicForm && (
            <form onSubmit={handleCreateTopicSubmit} className="pixel-surface motion-fade-in space-y-3 p-4 text-xs">

              <div className="space-y-1">
                <label htmlFor="admin-topic-title" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Tiêu đề chuyên đề</label>
                <input
                  type="text"
                  required
                  id="admin-topic-title" value={newTopicTitle}
                  onChange={(e) => setNewTopicTitle(e.target.value)}
                  placeholder="Ví dụ: Lịch sử truyền thống Quân đội..."
                  className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30 focus:outline-none font-semibold text-[var(--app-color-text-secondary)]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-topic-category" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Phân loại học tập</label>
                <select
                  id="admin-topic-category"
                  value={newTopicCategory}
                  onChange={(e) => setNewTopicCategory(e.target.value as TopicCategory)}
                  className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30 focus:outline-none font-bold"
                >
                  {Object.values(TopicCategory).map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-topic-desc" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Mô tả tóm tắt nội dung chính</label>
                <input
                  type="text"
                  required
                  id="admin-topic-desc" value={newTopicDesc}
                  onChange={(e) => setNewTopicDesc(e.target.value)}
                  placeholder="Nêu rõ mục tiêu giáo dục..."
                  className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-topic-content" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Nội dung bài giảng</label>
                <textarea
                  required
                  rows={6}
                  id="admin-topic-content" value={newTopicContent}
                  onChange={(e) => setNewTopicContent(e.target.value)}
                  placeholder="Nhập nội dung giảng dạy tuyên truyền..."
                  className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30 font-mono leading-relaxed"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="admin-topic-objective" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Mục tiêu học tập</label>
                <textarea id="admin-topic-objective" required rows={2} value={newTopicObjective} onChange={(e) => setNewTopicObjective(e.target.value)} placeholder="Nhận thức, thái độ, hành vi cần đạt sau chuyên đề" className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30" />
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-topic-situation" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Tình huống liên hệ thực tiễn</label>
                <textarea id="admin-topic-situation" rows={3} value={newTopicSituation} onChange={(e) => setNewTopicSituation(e.target.value)} placeholder="Tình huống tại địa phương để học viên thảo luận, vận dụng" className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30" />
              </div>
              <div className="space-y-1">
                <label htmlFor="admin-topic-discussion" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Câu hỏi thảo luận, mỗi câu một dòng</label>
                <textarea id="admin-topic-discussion" rows={3} value={newTopicDiscussion} onChange={(e) => setNewTopicDiscussion(e.target.value)} className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs focus:ring-2 focus:ring-emerald-800/30" />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="space-y-1">
                  <label htmlFor="admin-topic-editorial-status" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Trạng thái thẩm định</label>
                  <select id="admin-topic-editorial-status" value={newTopicEditorialStatus} onChange={(e) => setNewTopicEditorialStatus(e.target.value as NonNullable<LearningTopic["editorialStatus"]>)} className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs font-bold">
                    <option value="draft">Đang biên soạn</option>
                    <option value="reviewing">Đang thẩm định</option>
                    <option value="approved">Đã phê duyệt</option>
                    <option value="published">Đã phát hành</option>
                    <option value="needs_update">Cần cập nhật</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="admin-topic-version" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Phiên bản</label>
                  <input id="admin-topic-version" type="text" value={newTopicVersion} onChange={(e) => setNewTopicVersion(e.target.value)} className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs" />
                </div>
                <div className="space-y-1">
                  <label htmlFor="admin-topic-review-due" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Hạn rà soát</label>
                  <ViDateInput id="admin-topic-review-due" value={newTopicReviewDueAt} onChange={setNewTopicReviewDueAt} className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label htmlFor="admin-topic-minutes" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Thời gian đọc (phút)</label>
                  <input
                    type="number"
                    id="admin-topic-minutes" value={newTopicMinutes}
                    onChange={(e) => setNewTopicMinutes(Number(e.target.value))}
                    className="w-full p-3 bg-slate-50 border border-transparent rounded-[9px] text-xs"
                  />
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input
                    type="checkbox"
                    id="newTopicRequired"
                    checked={newTopicRequired}
                    onChange={(e) => setNewTopicRequired(e.target.checked)}
                    className="w-4 h-4 text-[var(--app-color-brand-primary)] border-[var(--app-color-border-strong)] rounded cursor-pointer"
                  />
                  <label htmlFor="newTopicRequired" className="font-bold text-[var(--app-color-text-secondary)] cursor-pointer">Bắt buộc học</label>
                </div>
              </div>

              <div className="flex gap-2 pt-2 border-t border-[var(--app-color-divider)]">
                <button
                  type="button"
                  onClick={() => setShowAddTopicForm(false)}
                  className="flex-1 py-3 bg-slate-100 text-[var(--app-color-text-secondary)] font-bold rounded-[9px] text-caption min-h-11 cursor-pointer"
                >
                  Hủy soạn thảo
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-[var(--app-color-brand-primary)] text-white font-extrabold rounded-[9px] text-caption min-h-11 app-shadow-low cursor-pointer"
                >
                  Lưu trữ giáo án
                </button>
              </div>
            </form>
          )}

          {/* List of current topics with assignment capabilities */}
          <div className="space-y-2">
            {topics.map(topic => {
              const assignedToAll = (!topic.assignedUnitIds?.length && !topic.assignedUserIds?.length);
              return (
                <div key={topic.id} className="pixel-surface flex flex-col gap-3 p-4 text-xs">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-[var(--app-color-text-primary)] leading-snug">{topic.title}</p>
                      <p className="text-caption text-[var(--app-color-text-muted)] font-extrabold uppercase mt-0.5">
                        {topic.category} • {topic.estimatedMinutes} phút • {editorialStatusLabel(topic.editorialStatus)}{topic.version ? ` • Phiên bản ${topic.version}` : ""}
                      </p>
                      {topic.deadline && (
                        <p className="text-caption text-red-600 font-bold flex items-center gap-1 mt-1">
                          <Calendar size={10} />
                          <span>Hạn chót hoàn thành: {formatViDate(topic.deadline) || "Chưa ghi"}</span>
                        </p>
                      )}
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <span className={`px-2 py-0.5 rounded-full font-extrabold text-caption uppercase tracking-wide border ${
                        topic.required ? "bg-[var(--brand-warm)] border-[var(--app-color-border)] text-[var(--app-color-brand-primary-dark)] motion-status-change" : "bg-slate-100 text-[var(--app-color-text-muted)] border-transparent"
                      }`}>
                        {topic.required ? "Bắt buộc" : "Tự do"}
                      </span>
                      <span className="text-caption font-extrabold uppercase text-[var(--app-color-text-muted)] mt-1">
                        {assignedToAll ? "Tất cả chiến sĩ" : "Phân phối riêng"}
                      </span>
                    </div>
                  </div>

                  {/* Assignment distribution button */}
                  {onUpdateTopicAssignment && (
                    <div className="pt-2 border-t border-[var(--app-color-divider)] flex justify-end">
                      <button type="button"
                        onClick={() => {
                          setActiveAssignTopic(topic);
                          setAssignDeadline(topic.deadline || "");
                          setAssignRequired(topic.required);
                        }}
                        className="py-1.5 px-3 bg-[var(--brand-warm)] hover:bg-[var(--brand-warm)] text-[var(--app-color-brand-primary)] font-extrabold text-caption uppercase rounded-[9px] transition flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus size={12} />
                        <span>Phân phối huấn luyện</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Assignment Modal (Overlay) */}
          {activeAssignTopic && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm motion-dialog-backdrop flex items-end justify-center p-3 z-50 motion-fade-in sm:items-center sm:p-4" id="topic-distribution-modal">
              <form onSubmit={handleAssignSubmit} role="dialog" aria-modal="true" aria-labelledby="topic-distribution-title" className="app-overlay motion-dialog-panel max-h-[calc(100dvh-24px)] w-full max-w-sm space-y-3 overflow-y-auto overscroll-contain p-4 text-xs sm:p-5">
                <div className="flex items-center gap-2 border-b pb-2">
                  <UserPlus size={16} className="text-[var(--app-color-brand-primary)]" />
                  <h4 id="topic-distribution-title" className="break-words font-extrabold text-[var(--app-color-text-primary)] uppercase tracking-tight">Cấu hình phân phối bài học</h4>
                </div>
                
                <p className="text-caption text-[var(--app-color-text-muted)] font-semibold leading-relaxed">
                  Thiết lập đơn vị huấn luyện và hạn định cụ thể cho bài học: <strong className="text-[var(--app-color-brand-primary)]">"{activeAssignTopic.title}"</strong>
                </p>

                <div className="space-y-1">
                  <label htmlFor="admin-assign-unit" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Giao cho đơn vị</label>
                  <select
                    id="admin-assign-unit" value={assignUnitId}
                    onChange={(e) => setAssignUnitId(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border border-transparent rounded-lg font-bold"
                  >
                    <option value="all">Tất cả đơn vị</option>
                    {units.map(unit => (
                      <option key={unit.id} value={unit.id}>{unit.name}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="admin-assign-user" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Học viên cụ thể (tùy chọn)</label>
                  <select
                    id="admin-assign-user" value={assignUserId}
                    onChange={(e) => setAssignUserId(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border border-transparent rounded-lg font-bold"
                  >
                    <option value="all">Tất cả học viên</option>
                    {displayUsers.filter(u => canonicalRole(u.role) === UserRole.MEMBER).map(u => (
                      <option key={u.id} value={u.id}>{u.fullName} ({units.find(un => un.id === u.unitId)?.name || "Chưa xác định"})</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="admin-assign-deadline" className="font-extrabold text-[var(--app-color-text-muted)] uppercase text-caption">Hạn chót hoàn thành học tập</label>
                  <ViDateInput
                    required
                    id="admin-assign-deadline" value={assignDeadline}
                    onChange={setAssignDeadline}
                    className="w-full p-2.5 bg-slate-50 border border-transparent rounded-lg text-xs font-bold"
                  />
                </div>

                <div className="flex items-center gap-2 py-1">
                  <input
                    type="checkbox"
                    id="assignRequired"
                    checked={assignRequired}
                    onChange={(e) => setAssignRequired(e.target.checked)}
                    className="w-4 h-4 text-[var(--app-color-brand-primary)] border-[var(--app-color-border-strong)] rounded cursor-pointer"
                  />
                  <label htmlFor="assignRequired" className="font-bold text-[var(--app-color-text-secondary)] cursor-pointer">Bài học bắt buộc tích lũy</label>
                </div>

                <div className="flex gap-2 pt-2 border-t">
                  <button
                    type="button"
                    onClick={() => setActiveAssignTopic(null)}
                    className="flex-1 py-2.5 bg-slate-100 text-[var(--app-color-text-secondary)] font-bold rounded-[9px] uppercase tracking-wider text-caption min-h-11 cursor-pointer"
                  >
                    Quay lại
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 bg-[var(--app-color-brand-primary)] text-white font-extrabold rounded-[9px] uppercase tracking-wider text-caption min-h-11 cursor-pointer"
                  >
                    Giao nhiệm vụ
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* 3. KIỂM TRA: ngân hàng câu hỏi, kỳ kiểm tra, kết quả.
          Hiện diện ở cả chế độ nguồn Apps Script (chỉ đọc) lẫn máy chủ
          ứng dụng; sổ đăng ký/phúc tra ở khối tiếp theo, không thay thế. */}
      {adminTab === "exams" && canOpenExams && (() => {
        const lifecycleLabel: Record<string, string> = { draft: "Đang soạn thảo", approved: "Đã phê duyệt", scheduled: "Đã xếp lịch", published: "Đã công bố", archived: "Đã lưu trữ" };
        const topicTitle = (id: string) => { const q = eligibleQuestions.find(item => item.topicId === id) || questions.find(item => item.topicId === id); return q ? resolveTopicTitle(q, { topics }) : resolveTopicTitle({ topicId: id }, { topics }); };
        const learnerName = (id: string) => users.find(u => u.id === id)?.fullName || id;
        const scopedAttempts = examAttempts.filter(a => attemptInReportScope(a, users));
        const resultFilter = { exams, examId: resultExamId || undefined };
        const summary30 = officialSummary(scopedAttempts, undefined, { ...resultFilter, ...last30DaysWindow() });
        const officialResults = summary30.items;
        const mockResults = mockAttempts(scopedAttempts, undefined, { ...resultFilter, ...last30DaysWindow() });
        const results = dedupeAttempts([...officialSummary(scopedAttempts, undefined, resultFilter).items,
          ...mockAttempts(scopedAttempts, undefined, resultFilter)])
          .sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)));
        const examTitleOf = (a: any) => cleanExamTitle(exams.find(e => [e.id, (e as any).bankId].some(k => k && String(k) === String(a.examId)))?.title || a.examTitle || a.title, "Kỳ kiểm tra");
        const summaryText = `${summary30.count} lượt · ${summary30.people} người · điểm TB ${summary30.average === null ? "chưa có" : formatViNumber(summary30.average, 1)} · đạt ${summary30.passRate === null ? "chưa có" : formatViPercent(summary30.passRate, 1)} (${summary30.passed}/${summary30.count}) · Giỏi ${summary30.classification["Giỏi"]} · Khá ${summary30.classification["Khá"]} · Đạt ${summary30.classification["Đạt"]} · Không đạt ${summary30.classification["Không đạt"]}`;
        const visibleQuestions = questions.filter(q => questionFilter === "all" || (q.assessmentTypes || []).includes(questionFilter as any) || q.type === questionFilter);
        // Chưa xác minh xong nguồn kết quả thì không hiện 0 lượt/số tổng
        // hợp giả; bản cũ (stale) chỉ hiện kèm cảnh báo có thể chưa đầy đủ.
        const resultsUnverified = Boolean(examAttemptsLoadState) && !examHistoryGate.verified;
        const resultsLoading = resultsUnverified && !examHistoryGate.canRetry;
        const resultsHeading = resultsLoading
          ? "KẾT QUẢ ĐÃ GHI NHẬN 30 NGÀY GẦN NHẤT — ĐANG TẢI…"
          : resultsUnverified && !results.length
            ? "KẾT QUẢ ĐÃ GHI NHẬN 30 NGÀY GẦN NHẤT — CHƯA TẢI ĐƯỢC"
            : `KẾT QUẢ ĐÃ GHI NHẬN 30 NGÀY GẦN NHẤT — CHÍNH THỨC ${officialResults.length} LƯỢT · THI THỬ ${mockResults.length} LƯỢT`;
        const exportResults = () => downloadCsvReport(`ket-qua-kiem-tra-${new Date().toISOString().slice(0, 10)}.csv`, [
          ["Kỳ kiểm tra (bộ lọc)", resultExamId ? (cleanExamTitle(exams.find(e => e.id === resultExamId)?.title, "Kỳ đã chọn")) : "Tất cả kỳ kiểm tra"],
          ["Kết quả chính thức 30 ngày gần nhất", summaryText],
          ["Số lượt thi thử 30 ngày gần nhất (tách riêng)", mockResults.length],
          [],
          ["Loại", "Kỳ kiểm tra", "Người học", "Thời điểm nộp", "Điểm", "Xếp loại", "Đúng", "Sai", "Tổng câu", "Mã lượt"],
          ...results.map(a => [resolveAttemptKind(a, exams) === "mock" ? "Thi thử" : "Kiểm tra chính thức", examTitleOf(a), learnerName(a.userId), a.submittedAt || "", roundScore(a.score), classifyOfficialScore(a.score), a.correctCount, a.wrongCount, a.totalQuestions || "", a.id])
        ]);
        return (
        <div className="space-y-3 motion-fade-in" id="admin-exams-subpanel">
          <div className="flex flex-wrap justify-between items-center gap-2 px-1">
            <h2 className="sr-only">Kỳ kiểm tra và kết quả</h2>
            {onAddExam && !examReadOnly && canEditExams && (
              <button type="button" onClick={() => setShowAddExamForm(!showAddExamForm)} className={`min-h-11 py-1.5 px-3 font-extrabold text-caption rounded-lg flex items-center gap-1 cursor-pointer ${showAddExamForm || questionFormOpen ? "border border-[var(--app-color-border-strong)] bg-white text-[var(--app-color-text-primary)]" : "bg-[var(--app-color-brand-primary)] text-white"}`}>
                <Plus size={12} /><span>{showAddExamForm ? "Đóng" : "Soạn kỳ kiểm tra mới (bản nháp)"}</span>
              </button>
            )}
          </div>
          <p className="px-1 text-caption font-semibold text-[var(--app-color-text-muted)]">Thi thử tách riêng, không vào sổ chính thức.</p>
          {examReadOnly && <div className="p-3 rounded-[10px] bg-amber-50 border border-amber-200 text-caption font-bold text-amber-900">Tạo/phê duyệt/công bố kỳ mới thực hiện trên nguồn chính thức của đơn vị.</div>}
          {examActionMessage && <div className="p-3 rounded-[10px] bg-slate-50 border text-caption font-bold" role="status">{examActionMessage}</div>}

          {showAddExamForm && onAddExam && !examReadOnly && (
            <form onSubmit={handleCreateExamSubmit} aria-busy={createExamBusy} className="pixel-surface space-y-3 p-4 text-xs">
              <h3 className="border-b pb-2 text-base font-extrabold">Soạn kỳ kiểm tra (bản nháp)</h3>
              <div className="space-y-1"><label htmlFor="admin-exam-title" className="font-extrabold uppercase text-caption">Tên kỳ kiểm tra</label>
                <input id="admin-exam-title" type="text" required value={newExamTitle} onChange={e => setNewExamTitle(e.target.value)} className="w-full min-h-11 p-3 bg-slate-50 rounded-[9px] text-xs font-semibold" /></div>
              <div className="space-y-1"><label htmlFor="admin-exam-desc" className="font-extrabold uppercase text-caption">Mô tả/quy chế</label>
                <input id="admin-exam-desc" type="text" value={newExamDesc} onChange={e => setNewExamDesc(e.target.value)} className="w-full min-h-11 p-3 bg-slate-50 rounded-[9px] text-xs" /></div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Loại</span>
                  <select value={newExamType} onChange={e => setNewExamType(e.target.value as "mock" | "official")} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs">
                    <option value="official">Kiểm tra chính thức</option><option value="mock">Thi thử</option>
                  </select></label>
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Thời gian làm bài (phút)</span>
                  <input type="number" min={1} value={newExamDuration} onChange={e => setNewExamDuration(Number(e.target.value))} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs" /></label>
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Số câu</span>
                  <input type="number" min={1} value={newExamQuestionCount} onChange={e => setNewExamQuestionCount(Number(e.target.value))} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs" /></label>
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Phạm vi đối tượng</span>
                  <select value={newExamScope} onChange={e => setNewExamScope(e.target.value as "all" | "category")} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs">
                    <option value="all">Toàn bộ người học thuộc diện</option><option value="category">Theo nhóm lực lượng</option>
                  </select></label>
                {newExamScope === "category" && <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Nhóm lực lượng</span>
                  <select required value={newExamCategory} onChange={e => setNewExamCategory(e.target.value)} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs">
                    <option value="">Chọn nhóm</option>
                    <option value="first_year">Chiến sĩ dân quân năm thứ nhất</option><option value="mobile">Dân quân cơ động</option>
                    <option value="on_site">Dân quân tại chỗ</option><option value="specialist">Dân quân binh chủng</option>
                    <option value="standing_militia">Dân quân thường trực</option><option value="ban_chqs_standing">Lực lượng thường trực Ban CHQS</option>
                  </select></label>}
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Mở từ</span>
                  <ViDateTimeInput value={newExamStart} onChange={setNewExamStart} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs" /></label>
                <label className="space-y-1"><span className="font-extrabold uppercase text-caption">Đóng lúc</span>
                  <ViDateTimeInput value={newExamEnd} onChange={setNewExamEnd} className="w-full min-h-11 p-2.5 bg-slate-50 rounded-lg text-xs" /></label>
              </div>
              <div className="space-y-1.5">
                <span className="font-extrabold text-caption block">Chuyên đề kiểm tra</span>
                <p className="text-caption font-semibold text-[var(--app-color-text-muted)]" role="status" aria-live="polite">
                  {eligibleState === "loading" ? "Đang tải ngân hàng câu hỏi đã công bố…"
                    : eligibleState === "error" ? "Chưa tải được ngân hàng câu hỏi đã công bố; chưa kết luận là không có câu hỏi."
                    : `Đã chọn ${newExamSelectedTopicIds.length} chuyên đề · ${eligibleQuestions.filter(q => newExamSelectedTopicIds.includes(q.topicId)).length} câu đã công bố thuộc chuyên đề đã chọn.`}
                </p>
                <div className="space-y-1 bg-slate-50 p-3 rounded-[9px]">
                  {eligibleState === "loading" && <p className="py-2 font-semibold" role="status">Đang tải danh sách chuyên đề…</p>}
                  {eligibleState === "error" && (
                    <div className="flex flex-wrap items-center gap-2 py-1" role="alert">
                      <span className="font-semibold">Chưa tải được danh sách chuyên đề từ ngân hàng câu hỏi.</span>
                      <button type="button" onClick={() => setEligibleReloadKey(k => k + 1)} className="min-h-11 rounded-lg border border-[var(--app-color-border-strong)] bg-white px-3 font-extrabold">Tải lại</button>
                    </div>
                  )}
                  {eligibleState !== "loading" && eligibleState !== "error" && (() => {
                    const counts = new Map<string, number>();
                    eligibleQuestions.forEach(q => counts.set(q.topicId, (counts.get(q.topicId) || 0) + 1));
                    const optionById = new Map<string, { id: string; title: string; detail: string }>();
                    topics.forEach(t => optionById.set(t.id, {
                      id: t.id,
                      title: t.title,
                      detail: [t.category, editorialStatusLabel(t.editorialStatus), t.versionLabel || t.version ? `phiên bản ${t.versionLabel || t.version}` : "", t.estimatedMinutes ? `${t.estimatedMinutes} phút` : ""].filter(Boolean).join(" · ")
                    }));
                    eligibleQuestions.forEach(q => {
                      if (!optionById.has(q.topicId)) optionById.set(q.topicId, {
                        id: q.topicId,
                        title: resolveTopicTitle(q, { topics }),
                        detail: "chuyên đề trong ngân hàng câu hỏi"
                      });
                    });
                    const topicOptions = Array.from(optionById.values());
                    if (!topicOptions.length) return <p className="py-2 font-semibold">Chưa có chuyên đề nào để chọn. Tạo chuyên đề và công bố câu hỏi trong ngân hàng trước.</p>;
                    const topicLabels = uniqueDisplayLabels(topicOptions.map(option => ({ label: option.title, detail: option.detail })));
                    return topicOptions.map((option, index) => {
                      const count = counts.get(option.id) || 0;
                      return (
                        <label key={option.id} className={`flex min-h-11 items-center gap-2 font-semibold ${count ? "cursor-pointer" : "cursor-not-allowed opacity-70"}`}>
                          <input type="checkbox" disabled={!count} checked={newExamSelectedTopicIds.includes(option.id)} onChange={e => setNewExamSelectedTopicIds(e.target.checked ? [...newExamSelectedTopicIds, option.id] : newExamSelectedTopicIds.filter(x => x !== option.id))} className="w-4 h-4" />
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{topicLabels[index]} · {count} câu đã công bố{count ? "" : " — chưa chọn được"}</span>
                        </label>
                      );
                    });
                  })()}
                </div>
              </div>
              <div className="flex gap-2 pt-2 border-t">
                <button type="button" disabled={createExamBusy} onClick={() => setShowAddExamForm(false)} className="flex-1 min-h-11 bg-slate-100 disabled:opacity-50 font-bold rounded-[9px] text-caption">Hủy</button>
                <button type="submit" disabled={createExamBusy || newExamSelectedTopicIds.length === 0} className="flex-1 min-h-11 bg-[var(--app-color-brand-primary)] disabled:bg-slate-300 text-white font-extrabold rounded-[9px] text-caption">{createExamBusy ? "Đang lưu…" : "Lưu bản nháp"}</button>
              </div>
            </form>
          )}

          <QuestionBankPanel currentUser={currentUser} topics={topics} primarySuppressed={Boolean(onAddExam && !examReadOnly && canEditExams) || showAddExamForm} onFormOpenChange={setQuestionFormOpen} />

          <section className="space-y-2.5" aria-label="Danh sách kỳ kiểm tra">
            <h4 className="px-1 font-extrabold text-xs">{examDisplay.heading}</h4>
            {examDisplay.notice && (
              <div className="pixel-surface flex flex-wrap items-center justify-between gap-2 p-4" role={examDisplay.failed ? "alert" : "status"}>
                <p className="text-caption font-semibold">{examDisplay.notice}</p>
                {examDisplay.failed && onRetryExams && (
                  <button type="button" onClick={() => void onRetryExams()} className="min-h-11 shrink-0 rounded-[9px] border border-[var(--app-color-border-strong)] bg-white px-3 text-caption font-extrabold text-[var(--app-color-text-primary)]">Tải lại kỳ kiểm tra</button>
                )}
              </div>
            )}
            {exams.map(rawExam => {
              const exam = { ...rawExam, ...(examOverrides[rawExam.id] || {}) };
              const lifeStatus = exam.lifecycleStatus || "published";
              const availability = examAvailability(exam);
              const type = examAssessmentType(exam);
              const countResolution = resolveExamQuestionCount(exam as any);
              return (
                <div key={exam.id} className="pixel-surface flex flex-col gap-3 p-4 text-xs">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold leading-snug">{cleanExamTitle(exam.title)}</p>
                      <p className="text-caption text-[var(--app-color-text-muted)] font-semibold mt-1">{formatViMonthInText(exam.description)}</p>
                      <p className="text-caption font-bold mt-1">{type === "mock" ? "Thi thử" : "Kiểm tra chính thức"} · {exam.durationMinutes} phút · {countResolution.label} · {examWindowRangeLabel(exam as any)}</p>
                      {!countResolution.valid && <p className="text-caption font-bold text-red-700 mt-1">{countResolution.blockReason}</p>}
                      <p className="text-caption text-[var(--app-color-text-muted)]">Chuyên đề: {(exam.topicIds || []).map(topicTitle).join(", ") || "theo ngân hàng của kỳ"} · Phạm vi: {exam.assignmentScope === "category" ? `nhóm ${(exam.assignedMilitiaCategories || []).join(", ")}` : exam.assignedUserIds?.length ? `${exam.assignedUserIds.length} người được giao` : "toàn bộ người học thuộc diện"}</p>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full font-extrabold text-caption uppercase border bg-slate-50">
                      {lifecycleLabel[lifeStatus] || lifeStatus} · {availability.status === "active" ? "Đang mở" : availability.status === "scheduled" ? "Sắp mở" : availability.status === "closed" ? "Đã đóng" : "Chưa mở"}
                    </span>
                  </div>
                  {!examReadOnly && canTransitionExams && (
                    <div className="pt-2 border-t flex flex-wrap items-center gap-2">
                      {onUpdateExam && !isStaticLegacyMode && lifeStatus !== "published" && (
                        <label className="mr-auto flex min-h-11 items-center gap-1.5 font-bold text-caption uppercase cursor-pointer">
                          <input type="checkbox" checked={exam.allowReview} onChange={e => onUpdateExam(exam.id, { allowReview: e.target.checked })} className="w-4 h-4" />
                          Cho xem lại bài và đáp án
                        </label>
                      )}
                      {lifeStatus === "draft" && <button type="button" aria-label={`Phê duyệt kỳ kiểm tra ${cleanExamTitle(exam.title)} (${type === "mock" ? "thi thử" : "chính thức"}, ${examWindowRangeLabel(exam as any)})`} disabled={examActionBusyId === exam.id || !countResolution.valid} title={!countResolution.valid ? countResolution.blockReason || undefined : undefined} onClick={() => confirmExamLifecycle(exam, "approve")} className="min-h-11 px-3 border border-[var(--app-color-border-strong)] bg-white disabled:opacity-50 text-[var(--app-color-text-primary)] font-extrabold text-caption uppercase rounded-lg">Phê duyệt</button>}
                      {lifeStatus === "approved" && <button type="button" aria-label={`Công bố kỳ kiểm tra ${cleanExamTitle(exam.title)} (${type === "mock" ? "thi thử" : "chính thức"}, ${examWindowRangeLabel(exam as any)})`} disabled={examActionBusyId === exam.id || !countResolution.valid} title={!countResolution.valid ? countResolution.blockReason || undefined : undefined} onClick={() => confirmExamLifecycle(exam, "publish")} className="min-h-11 px-3 border border-[var(--app-color-border-strong)] bg-white disabled:opacity-50 text-[var(--app-color-text-primary)] font-extrabold text-caption uppercase rounded-lg">Công bố</button>}
                      {lifeStatus === "published" && exam.status === "active" && <button type="button" aria-label={`Đóng/lưu trữ kỳ kiểm tra ${cleanExamTitle(exam.title)} (${type === "mock" ? "thi thử" : "chính thức"}, ${examWindowRangeLabel(exam as any)})`} disabled={examActionBusyId === exam.id} onClick={() => confirmExamLifecycle(exam, "archive")} className="min-h-11 px-3 bg-slate-100 disabled:opacity-50 font-extrabold text-caption uppercase rounded-lg flex items-center gap-1"><Archive size={11} />Đóng/lưu trữ</button>}
                    </div>
                  )}
                </div>
              );
            })}
          </section>

          <section className="pixel-surface space-y-3 p-4" aria-label="Kết quả kiểm tra">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-extrabold text-xs">{resultsHeading}</h4>
              {results.length > 0 && !resultsUnverified && <button type="button" onClick={exportResults} className="min-h-11 px-3 rounded-lg border bg-white font-extrabold text-caption">Xuất kết quả</button>}
            </div>
            <label className="block max-w-md text-caption font-extrabold text-[var(--app-color-text-muted)]">Kỳ kiểm tra
              <select aria-label="Lọc kết quả theo kỳ kiểm tra" className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]"
                value={resultExamId} onChange={event => setResultExamId(event.target.value)}>
                <option value="">{examDisplay.reportPlaceholder || "Tất cả kỳ kiểm tra"}</option>
                {exams.map(exam => <option key={exam.id} value={exam.id}>{cleanExamTitle(exam.title)}{examAssessmentType(exam) === "mock" ? " (thi thử)" : " (chính thức)"}</option>)}
              </select>
            </label>
            {resultsLoading
              ? <p role="status" className="rounded-[9px] bg-slate-50 p-3 text-caption font-bold">Đang tải kết quả kiểm tra từ máy chủ… Chưa hiển thị số lượt khi chưa xác minh xong.{results.length ? " Danh sách bên dưới là bản đã tải trước đó, có thể chưa cập nhật." : ""}</p>
              : examAttemptsLoadError || resultsUnverified
              ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] bg-amber-50 p-3 text-caption font-bold text-amber-900">
                  <p>Chưa tải được kết quả kiểm tra từ máy chủ. Đây là lỗi tải, không phải số liệu bằng 0.{results.length ? " Danh sách bên dưới là bản đã tải trước đó, có thể chưa cập nhật." : ""}</p>
                  {onRetryExamAttempts && <button type="button" onClick={() => void onRetryExamAttempts()} className="min-h-11 shrink-0 rounded-[9px] border border-[var(--app-color-border-strong)] bg-white px-3 font-extrabold text-[var(--app-color-text-primary)]">Tải lại kết quả</button>}
                </div>
              : <p className="text-caption font-semibold text-[var(--app-color-text-muted)]">Chính thức 30 ngày: {summaryText}. Danh sách dưới gồm mọi thời gian theo bộ lọc kỳ{results.length > 100 ? `, hiển thị toàn bộ ${results.length} lượt trên trang này` : ""}; ôn tập không tính vào kết quả chính thức.</p>}
            {!results.length && !examAttemptsLoadError && !resultsUnverified && <p className="text-caption font-semibold text-[var(--app-color-text-muted)]">Chưa có kết quả kiểm tra/thi thử nào trong dữ liệu đã tải cho phạm vi quản lý này.</p>}
            {retakeGrant && (
              <form className="space-y-2 rounded-[9px] border border-[var(--app-color-border)] bg-white p-3" aria-label={`Cấp phép kiểm tra lại cho ${retakeGrant.learner}`}
                onSubmit={async event => {
                  event.preventDefault();
                  if (!retakeGrant.reason.trim()) { setRetakeGrant({ ...retakeGrant, message: "Cần ghi căn cứ nhiệm vụ/quyết định." }); return; }
                  if (!retakeGrant.remediationDone) { setRetakeGrant({ ...retakeGrant, message: "Chưa xác nhận người học đã hoàn thành nhiệm vụ khắc phục; chưa cấp phép kiểm tra lại." }); return; }
                  setRetakeGrant({ ...retakeGrant, busy: true, message: "" });
                  try {
                    const granted = await examService.grantRetake({ bankId: retakeGrant.bankId, userId: retakeGrant.userId, reason: retakeGrant.reason, remediationConfirmed: true });
                    setRetakeGrant({ ...retakeGrant, busy: false, message: granted.duplicate ? "Đã có phép kiểm tra lại đang chờ sử dụng; không cấp trùng." : "Đã cấp phép kiểm tra lại một lượt. Kết quả gốc giữ nguyên; người học mở lại kỳ kiểm tra để làm lượt kiểm tra lại." });
                  } catch (error) {
                    setRetakeGrant({ ...retakeGrant, busy: false, message: error instanceof Error ? error.message : "Chưa cấp được phép kiểm tra lại." });
                  }
                }}>
                <p className="text-xs font-extrabold">Cấp phép kiểm tra lại cho {retakeGrant.learner}</p>
                <label className="block text-caption font-bold">Căn cứ nhiệm vụ/quyết định
                  <input aria-label="Căn cứ nhiệm vụ hoặc quyết định cấp phép kiểm tra lại" className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] px-3 text-xs"
                    value={retakeGrant.reason} onChange={event => setRetakeGrant({ ...retakeGrant, reason: event.target.value })}
                    placeholder="Ví dụ: Nhiệm vụ khắc phục … / Quyết định …" />
                </label>
                <label className="flex min-h-11 items-center gap-2 text-caption font-bold">
                  <input type="checkbox" checked={Boolean(retakeGrant.remediationDone)}
                    onChange={event => setRetakeGrant({ ...retakeGrant, remediationDone: event.target.checked })} />
                  Người học đã hoàn thành nhiệm vụ khắc phục và đã được xác nhận
                </label>
                {retakeGrant.message && <p role="status" className="text-caption font-bold">{retakeGrant.message}</p>}
                <div className="flex gap-2">
                  <button type="submit" disabled={retakeGrant.busy} className="min-h-11 px-4 rounded-lg bg-[var(--app-color-brand-primary)] text-white font-extrabold text-caption disabled:opacity-50">{retakeGrant.busy ? "Đang cấp…" : "Cấp phép một lượt"}</button>
                  <button type="button" onClick={() => setRetakeGrant(null)} className="min-h-11 px-4 rounded-lg border bg-white font-extrabold text-caption">Đóng</button>
                </div>
              </form>
            )}
            <div className="space-y-2">
              {results.length > 100 && <p className="text-caption font-semibold">Hiển thị toàn bộ {results.length} lượt trên trang này (không cắt danh sách).</p>}
              {results.map(a => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] bg-slate-50 p-3 text-xs">
                  <span className="font-bold">{resolveAttemptKind(a, exams) === "mock" ? "Thi thử" : a.kind === "retake" || a.baselineAttemptId ? "Kiểm tra lại" : "Chính thức"} · {a.userName || learnerName(a.userId)} · {examTitleOf(a)}{a.forceStatus === "left_force" ? " · Đã ra khỏi lực lượng (giữ lịch sử)" : ""}</span>
                  <span>{a.submittedAt ? formatViDateTime(a.submittedAt, "Chưa ghi thời điểm") : "Chưa ghi thời điểm"}</span>
                  <span className="font-extrabold">{roundScore(a.score)}/10 · {classifyOfficialScore(a.score)} · đúng {a.correctCount} sai {a.wrongCount}{a.totalQuestions ? `/${a.totalQuestions}` : ""}</span>
                  {resolveAttemptKind(a, exams) !== "mock" && a.forceStatus !== "left_force" && a.retakeEligible !== false && (
                    <button type="button" aria-label={`Cấp phép kiểm tra lại cho ${a.userName || learnerName(a.userId)} — ${examTitleOf(a)}, điểm ${roundScore(a.score)}/10${a.submittedAt ? `, nộp ${formatViDateTime(a.submittedAt, "chưa ghi thời điểm")}` : ""}`} className="min-h-11 px-3 rounded-lg border bg-white font-extrabold text-caption"
                      onClick={() => setRetakeGrant({ attemptId: a.id, bankId: String(a.examId), userId: a.userId, learner: learnerName(a.userId), reason: "", busy: false, message: "" })}>
                      Cấp phép kiểm tra lại
                    </button>
                  )}
                </div>
              ))}
            </div>
            {quizAttempts.length > 0 && !resultsLoading && <p className="text-caption font-semibold text-[var(--app-color-text-muted)]">Ôn tập/luyện trắc nghiệm: {quizAttempts.length} lượt đã tải — tách riêng, không tính là kết quả kiểm tra chính thức.</p>}
          </section>
        </div>
        );
      })()}

      {/* 4. BÁO CÁO THỐNG NHẤT (R11) */}
      {adminTab === "reports" && (
        <div className="space-y-3 motion-fade-in" id="admin-reports-subpanel">
          <div className="pixel-surface space-y-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="sr-only">Kỳ và phạm vi báo cáo</h2>
              <div className="flex shrink-0 flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setReportReloadKey(key => key + 1)} disabled={reportLoading || !examHistoryGate.verified}
                  className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-caption font-extrabold disabled:opacity-60">
                  {reportLoading ? "Đang tải…" : "Làm mới"}
                </button>
                <button type="button" onClick={exportReport} disabled={!reportDisplay.verified || !report.period.valid}
                  className="min-h-11 rounded-[9px] bg-[var(--app-color-brand-primary)] px-3 text-caption font-extrabold text-white disabled:opacity-60">
                  Xuất báo cáo
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Loại báo cáo
                <select value={reportFilters.kind} aria-label="Loại báo cáo"
                  onChange={event => setReportFilters(f => ({ ...f, kind: event.target.value as ReportKind }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  {(Object.keys(REPORT_KIND_LABELS) as ReportKind[]).map(kind => (
                    <option key={kind} value={kind}>{REPORT_KIND_LABELS[kind]}</option>
                  ))}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Kỳ báo cáo
                <select value={reportFilters.period} aria-label="Kỳ báo cáo"
                  onChange={event => setReportFilters(f => ({ ...f, period: event.target.value as ReportPeriodPreset }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  {(Object.keys(REPORT_PERIOD_LABELS) as ReportPeriodPreset[]).map(period => (
                    <option key={period} value={period}>{REPORT_PERIOD_LABELS[period]}</option>
                  ))}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Đơn vị (sổ/phúc tra)
                <select value={reportFilters.unitName || "Ban CHQS xã Yên Thế"} aria-label="Đơn vị báo cáo sổ đăng ký và phúc tra"
                  onChange={event => setReportFilters(f => ({ ...f, unitName: event.target.value }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                  <option value="__all__">Tất cả đơn vị được cấp quyền</option>
                </select>
              </label>
            </div>
            <details>
              <summary aria-label="Bộ lọc thêm của báo cáo" className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Bộ lọc thêm</summary>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Thôn/bản
                <select value={reportFilters.villageId || ""} aria-label="Thôn/bản"
                  onChange={event => setReportFilters(f => ({ ...f, villageId: event.target.value || undefined }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  <option value="">Tất cả thôn/bản</option>
                  {REPORT_VILLAGE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Đối tượng lực lượng
                <select value={reportFilters.category || ""} aria-label="Đối tượng lực lượng"
                  onChange={event => setReportFilters(f => ({ ...f, category: event.target.value || undefined }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  <option value="">Tất cả đối tượng</option>
                  {REPORT_CATEGORY_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Lọc theo kế hoạch
                <select value={reportFilters.planId || ""} aria-label="Lọc theo kế hoạch"
                  onChange={event => setReportFilters(f => ({ ...f, planId: event.target.value || undefined }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  <option value="">Tất cả kế hoạch</option>
                  {reportPlanOptions.map(plan => <option key={plan.value} value={plan.value}>{plan.label}</option>)}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Lọc theo bài giảng / chuyên đề
                <select value={reportFilters.lessonId || ""} aria-label="Lọc theo bài giảng hoặc chuyên đề"
                  onChange={event => setReportFilters(f => ({ ...f, lessonId: event.target.value || undefined }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  <option value="">Tất cả bài giảng/chuyên đề</option>
                  {reportLessonDisplayOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
              <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Kỳ kiểm tra
                <select value={reportFilters.examId || ""} aria-label="Kỳ kiểm tra"
                  onChange={event => setReportFilters(f => ({ ...f, examId: event.target.value || undefined }))}
                  className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold text-[var(--app-color-text-primary)]">
                  <option value="">{examDisplay.reportPlaceholder || "Tất cả kỳ kiểm tra"}</option>
                  {exams.map(exam => <option key={exam.id} value={exam.id}>{cleanExamTitle(exam.title)}{exam.assessmentType === "mock" ? " (thi thử)" : " (chính thức)"}</option>)}
                </select>
                {examDisplay.failed && (
                  <span className="mt-1 flex flex-wrap items-center gap-2 font-semibold normal-case">
                    {exams.length
                      ? "Danh sách kỳ có thể chưa đầy đủ do lỗi tải; các kỳ đã tải vẫn chọn được."
                      : "Chưa tải được kỳ kiểm tra nên chưa chọn được kỳ cho báo cáo; đây không phải chưa có kỳ."}
                    {onRetryExams && (
                      <button type="button" onClick={() => void onRetryExams()} className="min-h-11 rounded-lg border border-[var(--app-color-border-strong)] bg-white px-2 font-extrabold text-[var(--app-color-text-primary)]">Tải lại</button>
                    )}
                  </span>
                )}
              </label>
              {reportFilters.period === "custom" && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Từ ngày
                    <ViDateInput value={reportFilters.customFrom || ""} aria-label="Từ ngày"
                      onChange={v => setReportFilters(f => ({ ...f, customFrom: v }))}
                      className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold" />
                  </label>
                  <label className="text-caption font-extrabold text-[var(--app-color-text-muted)]">Đến ngày
                    <ViDateInput value={reportFilters.customTo || ""} aria-label="Đến ngày"
                      onChange={v => setReportFilters(f => ({ ...f, customTo: v }))}
                      className="mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white px-2 text-caption font-bold" />
                  </label>
                </div>
              )}
              </div>
            </details>
            {!report.period.valid && (
              <div className="rounded-[10px] bg-amber-50 p-3 text-caption font-bold leading-relaxed text-amber-900" role="alert">{report.period.error}</div>
            )}
            {reportDisplay.notice && (
              <div className={`flex flex-wrap items-center justify-between gap-2 rounded-[10px] p-3 text-caption font-bold ${reportDisplay.mode === "error" ? "bg-amber-50 text-amber-900" : "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-muted)]"}`}
                role={reportDisplay.mode === "error" ? "alert" : "status"} aria-busy={reportDisplay.mode !== "error"}>
                <p>{reportDisplay.notice}</p>
                {reportDisplay.canRetry && onRetryExamAttempts && (
                  <button type="button" onClick={() => void onRetryExamAttempts()}
                    className="min-h-11 shrink-0 rounded-[9px] border border-[var(--app-color-border-strong)] bg-white px-3 font-extrabold text-[var(--app-color-text-primary)]">Thử lại tải kết quả</button>
                )}
              </div>
            )}

            {reportDisplay.showNumbers && reportFilters.kind === "all" && (<>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {report.activity.map(metric => (
                <div key={metric.label} className="border-t border-[var(--app-color-divider)] pt-2">
                  <p className="text-lg font-extrabold text-[var(--app-color-text-primary)]">{metric.value === null && (report.activityState === "error" || report.activityState === "unavailable") ? "Chưa tải được" : formatReportValue(metric.value, metric.suffix || "")}</p>
                  <p className="whitespace-normal break-words text-caption font-bold text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{metric.label}</p>
                  {metric.detail && <p className="mt-0.5 whitespace-normal break-words text-caption font-semibold leading-relaxed text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{metric.detail}</p>}
                </div>
              ))}
            </div>
            {report.activityState === "empty" && (
              <p className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-caption font-semibold text-[var(--app-color-text-muted)]">
                Chưa có hoạt động học tập được ghi nhận trong kỳ và phạm vi đã chọn (số 0 ở trên là số liệu thật).
              </p>
            )}
            {(report.activityState === "error" || report.activityState === "unavailable") && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-amber-50 p-3 text-caption font-bold text-amber-900" role="alert">
                <p>Chưa tải được hoạt động học tập từ máy chủ nên 3 chỉ số hoạt động chưa có số. Đây là lỗi tải, không phải số liệu bằng 0.</p>
                <button type="button" disabled={reportLoading} onClick={() => setReportReloadKey(key => key + 1)}
                  className="min-h-11 shrink-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 font-extrabold disabled:opacity-60">
                  {reportLoading ? "Đang tải…" : "Tải lại báo cáo"}
                </button>
              </div>
            )}
            </>)}
          </div>

          {reportDisplay.showNumbers && report.sections.map(section => {
            const displayMetrics = reportSectionDisplayMetrics(section);
            return (
            <div key={section.id} className="pixel-surface space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[var(--app-color-text-muted)]">{section.title}</h3>
                {(section.state === "error" || section.state === "unavailable") && <span className="rounded-full bg-amber-50 px-2 py-1 text-caption font-extrabold text-amber-900">{section.state === "error" ? "Lỗi tải dữ liệu" : "Nguồn chưa sẵn sàng"}</span>}
              </div>
              {section.note && (
                <p className={`rounded-[9px] p-3 text-caption font-semibold leading-relaxed ${section.state === "error" || section.state === "unavailable" ? "bg-amber-50 text-amber-900" : "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-muted)]"}`}
                  role={section.state === "error" ? "alert" : undefined}>{section.note}</p>
              )}
              {displayMetrics.length > 0 && (
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {displayMetrics.map(metric => (
                  <div key={metric.label} className="border-t border-[var(--app-color-divider)] pt-2">
                    <p className="text-base font-extrabold text-[var(--app-color-brand-primary)]">{metric.value === null && (section.state === "error" || section.state === "unavailable") ? "Chưa tải được" : formatReportValue(metric.value, metric.suffix || "")}</p>
                    <p className="whitespace-normal break-words text-caption font-bold text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{metric.label}</p>
                    {metric.detail && <p className="mt-0.5 whitespace-normal break-words text-caption font-semibold leading-relaxed text-[var(--app-color-text-muted)] [overflow-wrap:anywhere]">{metric.detail}</p>}
                  </div>
                ))}
              </div>
              )}
              {section.rows.length > 0 && (
                <ReportRowsTable headers={section.headers} rows={section.rows} />
              )}
            </div>
            );
          })}

          {reportDisplay.showNumbers && reportFilters.kind === "all" && (
          <details className="pixel-surface p-4">
            <summary aria-label="Nhật ký và nguồn số liệu của báo cáo" className="flex min-h-11 cursor-pointer items-center text-sm font-extrabold">Nhật ký và nguồn số liệu</summary>
            <div className="mt-3 space-y-3">
            {report.audit.note && (
              <p className={`rounded-[9px] p-3 text-caption font-semibold ${report.audit.state === "error" || report.audit.state === "unavailable" ? "bg-amber-50 text-amber-900" : "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-muted)]"}`}
                role={report.audit.state === "error" ? "alert" : undefined}>{report.audit.note}</p>
            )}
            {report.audit.rows.length > 0 && (<>
              <div className="space-y-2">
                {report.audit.rows.slice(0, auditVisibleCount).map((row, index) => (
                  <div key={`${row.time}-${index}`} className="rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-caption">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold">{row.actor}</span>
                      <span className="font-bold text-[var(--app-color-text-muted)]">{row.time}</span>
                    </div>
                    <p className="mt-1 font-semibold">
                      <span className="font-extrabold text-[var(--app-color-brand-primary)]">{row.action}</span>
                      {" · Đối tượng: "}{row.subject}{" · Phạm vi: "}{row.scope}
                    </p>
                  </div>
                ))}
              </div>
              {report.audit.rows.length > auditVisibleCount && (
                <button type="button" onClick={() => setAuditVisibleCount(count => count + 20)}
                  className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-caption font-extrabold">
                  Xem thêm nhật ký ({auditVisibleCount}/{report.audit.rows.length})
                </button>
              )}
            </>)}
            <div className="space-y-1">
              {report.sourceNotes.map(note => (
                <p key={note} className="text-caption font-semibold leading-relaxed text-[var(--app-color-text-muted)]">{note}</p>
              ))}
            </div>
            </div>
          </details>
          )}
        </div>
      )}
      {pendingConfirm && (
        <ConfirmDialog
          key={`${pendingConfirm.title}|${pendingConfirm.inputLabel || ""}`}
          open
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          confirmLabel={pendingConfirm.confirmLabel}
          cancelLabel="Hủy"
          danger={pendingConfirm.danger}
          input={pendingConfirm.inputLabel ? { label: pendingConfirm.inputLabel, required: pendingConfirm.inputRequired, multiline: pendingConfirm.inputMultiline, initialValue: pendingConfirm.inputInitialValue } : undefined}
          onCancel={() => { const cancel = pendingConfirm.onCancel; setPendingConfirm(null); cancel?.(); }}
          onConfirm={value => { const action = pendingConfirm.onConfirm; setPendingConfirm(null); action(value); }}
        />
      )}
    </div>
  );
}
