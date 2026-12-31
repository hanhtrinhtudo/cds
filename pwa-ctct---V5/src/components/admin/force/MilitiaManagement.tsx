import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccountStatus,
  Exam,
  ExamAttempt,
  LearningProgress,
  LearningStatus,
  LearningTopic,
  QuizAttempt,
  User
} from "../../../types";
import {
  DEFAULT_VILLAGES,
  FORCE_STATUSES,
  MILITIA_CATEGORIES,
  STANDING_MILITIA_PLAN,
  VILLAGE_FORCE_CATEGORIES,
  forceGroupRequiresVillage,
  MilitiaImportAnalysis,
  MilitiaImportRow,
  VillageCatalogItem,
  analyzeMilitiaImportSheets,
  buildMilitiaMatrix,
  foldVietnamese,
  resolveVillage
} from "../../../utils/militiaCatalog";
import { canonicalUnitName } from "../../../utils/unitCatalog";
import { permissionService } from "../../../services/permissionService";
import { ApiError } from "../../../services/apiClient";
import {
  MilitiaHandoffRow,
  MilitiaReport,
  MilitiaServerHealth,
  downloadTextFile,
  forceStatusCode,
  forceStatusDisplayLabel,
  MILITIA_SHARED_TEMPORARY_PASSWORD,
  MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE,
  generateTemporaryPassword,
  isMilitiaSharedTemporaryPassword,
  militiaCategoryCode,
  militiaCategoryDisplayLabel,
  importRowToBulkInput,
  isValidTemporaryPassword,
  militiaHandoffCsv,
  militiaImportTemplateCsv,
  standingMilitiaSquadTemplateCsv,
  militiaService,
  parseMilitiaImportWorkbook
} from "../../../services/militiaService";
import { Alert, AppCaption, AppHeading, Badge, Button, Chip, EmptyState } from "../../ui";
import { canonicalRole } from "../../../utils/roleCatalog";
import { educationQualityService } from "../../../services/educationQualityService";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { cleanExamTitle, formatViDate, formatViDateTime, formatViPercent, formatViScore } from "../../../utils/display";
import { resolveTopicTitle } from "../../../utils/topicTitle";
import { dedupeUsersByAccount, kpiWhileLoading } from "../../../utils/adminDisplay";
import { ViDateInput, ViDateTimeInput } from "../../ui/ViDateInput";
import PaginationControls, { pageView } from "../../ui/PaginationControls";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };

export type MilitiaSubtab = "overview" | "list" | "import" | "assignment" | "villages";

interface MilitiaManagementProps {
  currentUser?: User;
  users: User[];
  topics: LearningTopic[];
  exams?: Exam[];
  progress: LearningProgress[];
  quizAttempts?: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  initialSubtab?: MilitiaSubtab;
  /** Outer Người học tab owns this mode; inner nav must not contradict it. */
  accountImportOnly?: boolean;
}

type Summary = ReturnType<typeof buildMilitiaMatrix>;

const inputClass = "min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-white px-3 text-sm text-[var(--app-color-text-primary)] focus:border-[var(--app-color-brand-navy)] focus:outline-none focus:ring-2 focus:ring-slate-200";
const labelClass = "mb-1 block text-xs font-extrabold uppercase tracking-wide text-[var(--app-color-text-muted)]";

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const isMilitiaLike = (user: User): boolean => {
  if (!user.villageId && !user.village && !user.militiaCategory) return false;
  const unit = canonicalUnitName(user.organizationName || user.unitId);
  return unit === "Ban CHQS xã Yên Thế" || unit === "Chưa xác định đơn vị";
};

const withMilitiaUnit = (user: User): User => ({
  ...user,
  organizationName: "Ban CHQS xã Yên Thế",
  unitId: "Ban CHQS xã Yên Thế"
});

const accountLabel = (user: User): string => {
  if (user.activationStatus === "pending_handover") return "Chờ xác nhận bàn giao";
  if (user.activationStatus === "ready") return "Đã bàn giao, chờ kích hoạt";
  if (user.mustChangePassword) return "Chờ đổi mật khẩu lần đầu";
  if (user.accountStatus === AccountStatus.ACTIVE) return "Đang hoạt động";
  if (user.accountStatus === AccountStatus.PENDING) return "Chờ phê duyệt";
  if (user.accountStatus === AccountStatus.SUSPENDED) return "Đã khóa";
  if (user.accountStatus === AccountStatus.REJECTED) return "Đã từ chối";
  return "Chưa xác định";
};

const formatDate = (value?: string): string => {
  if (!value) return "Chưa ghi";
  return formatViDate(value) || "Chưa ghi";
};

const percent = (value: number | null): string => value === null || !Number.isFinite(value) ? "--" : formatViPercent(Math.round(value), 0);
const scoreText = (value: number | null): string => value === null || !Number.isFinite(value) ? "--" : formatViScore(value);

export default function MilitiaManagement({
  currentUser,
  users,
  topics,
  exams = [],
  progress,
  quizAttempts = [],
  examAttempts = [],
  initialSubtab = "overview",
  accountImportOnly = false
}: MilitiaManagementProps) {
  const canManage = permissionService.canManageMilitiaForce(currentUser || null);
  const [subtab, setSubtab] = useState<MilitiaSubtab>(initialSubtab);
  const [villages, setVillages] = useState<VillageCatalogItem[]>(DEFAULT_VILLAGES);
  const [people, setPeople] = useState<User[]>(() => canManage ? users.filter(isMilitiaLike).map(withMilitiaUnit) : []);
  const [report, setReport] = useState<MilitiaReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState("");
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const [query, setQuery] = useState("");
  const [villageFilter, setVillageFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [forceStatusFilter, setForceStatusFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [selectedId, setSelectedId] = useState("");
  const [peoplePage, setPeoplePage] = useState(1);
  const [draft, setDraft] = useState({ villageId: "", militiaCategory: "", forceStatus: "active", position: "", joinedForceAt: "", note: "" });
  const [resetPassword, setResetPassword] = useState("");
  const [resetHandoff, setResetHandoff] = useState<{ fullName: string; username: string; temporaryPassword: string } | null>(null);

  const [importRows, setImportRows] = useState<MilitiaImportRow[]>([]);
  const [importAnalysis, setImportAnalysis] = useState<MilitiaImportAnalysis | null>(null);
  const [importFileName, setImportFileName] = useState("");
  const [passwordMode, setPasswordMode] = useState<"generated" | "shared">("shared");
  const [sharedPassword, setSharedPassword] = useState(MILITIA_SHARED_TEMPORARY_PASSWORD);
  const [handoffRows, setHandoffRows] = useState<MilitiaHandoffRow[]>([]);
  const [importFailures, setImportFailures] = useState<string[]>([]);
  const [serverHealth, setServerHealth] = useState<MilitiaServerHealth | null>(null);
  const [serverHealthError, setServerHealthError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [assignmentType, setAssignmentType] = useState<"topic" | "exam">("topic");
  const [assignmentTargetId, setAssignmentTargetId] = useState("");
  const [assignmentScope, setAssignmentScope] = useState<"all" | "village" | "category" | "village_category" | "users">("all");
  const [assignmentPlanId, setAssignmentPlanId] = useState("");
  const [assignmentLessonId, setAssignmentLessonId] = useState("");
  const [assignmentRecords, setAssignmentRecords] = useState<any[]>([]);
  const [assignmentRecordsError, setAssignmentRecordsError] = useState("");
  const [assignmentLearnerIds, setAssignmentLearnerIds] = useState<string[]>([]);
  const [assignmentLearnerQuery, setAssignmentLearnerQuery] = useState("");
  const [assignmentReportError, setAssignmentReportError] = useState("");
  const [assignmentOpKey, setAssignmentOpKey] = useState(() => `assign_${Date.now()}_${Math.random().toString(36).slice(2)}`);
  const [assignmentVillageId, setAssignmentVillageId] = useState(DEFAULT_VILLAGES[0].id);
  const [assignmentCategory, setAssignmentCategory] = useState<string>(MILITIA_CATEGORIES[0].code);
  const [assignmentDeadline, setAssignmentDeadline] = useState("");
  const [assignmentNote, setAssignmentNote] = useState("");
  const [assignmentRequired, setAssignmentRequired] = useState(true);
  const [assignmentReport, setAssignmentReport] = useState<any>(null);
  const [deferDates, setDeferDates] = useState<Record<string, string>>({});
  const loadAssignmentReport=async(page=1)=>{try{setAssignmentReport(await militiaService.getAssignmentReport(page,50));setAssignmentReportError("");}catch{setAssignmentReport(null);setAssignmentReportError("Chưa tải được danh sách theo dõi giao học tập. Đây là lỗi tải, không phải chưa có nhiệm vụ.");}};
  const loadAssignmentRecords=async()=>{try{setAssignmentRecords(await educationQualityService.loadRemoteRecords());setAssignmentRecordsError("");}catch{setAssignmentRecords([]);setAssignmentRecordsError("Chưa tải được kế hoạch/bài giảng từ máy chủ. Đây là lỗi tải, không phải chưa có kế hoạch đã phê duyệt.");}};
  useEffect(()=>{if(subtab==="assignment"){void loadAssignmentReport();void loadAssignmentRecords();}},[subtab]);

  const [villageDrafts, setVillageDrafts] = useState<Record<string, string>>({});

  useEffect(() => { setSubtab(accountImportOnly ? "import" : initialSubtab === "import" ? "overview" : initialSubtab); }, [initialSubtab, accountImportOnly]);
  useEffect(() => {
    setVillageDrafts(Object.fromEntries(villages.map(village => [village.id, village.name])));
  }, [villages]);

  const load = async () => {
    setLoading(true);
    const errors: string[] = [];
    // Áp dụng từng nguồn ngay khi về (không chờ nguồn chậm nhất): KPI và
    // breakdown cập nhật dần, không giữ "--" trong khi đã có số liệu.
    let nextVillages = villages;
    const remapPeople = (rows: User[], catalog: VillageCatalogItem[]) => rows.map(user => {
      const village = resolveVillage(user.villageId || user.village, catalog).village;
      return village ? { ...user, villageId: village.id, village: village.name } : user;
    });
    const healthTask = militiaService.checkServerHealth()
      .then(value => { setServerHealth(value); setServerHealthError(""); })
      .catch(reason => {
        setServerHealth(null);
        setServerHealthError(errorMessage(reason, "Máy chủ chưa phản hồi."));
      });
    const villagesTask = militiaService.listVillages()
      .then(value => {
        nextVillages = value;
        setVillages(value);
        setPeople(current => remapPeople(current, value));
      })
      .catch(reason => {
        errors.push(`Chưa tải được danh mục thôn từ máy chủ: ${errorMessage(reason, "lỗi không xác định")}`);
      });
    const usersTask = (canManage ? militiaService.listUsers(villages) : Promise.resolve(null))
      .then(value => {
        if (canManage && value) setPeople(remapPeople(value, nextVillages));
      })
      .catch(reason => {
        if (canManage) errors.push(`Chưa tải được danh sách dân quân từ máy chủ: ${errorMessage(reason, "lỗi không xác định")}. Số liệu dưới đây chỉ từ dữ liệu đã có trong phiên.`);
      });
    const reportTask = militiaService.getReport()
      .then(value => setReport(value))
      .catch(reason => {
        if (canManage || !(reason instanceof ApiError && reason.status === 403)) {
          errors.push(`Chưa tải được báo cáo tổng hợp từ máy chủ: ${errorMessage(reason, "lỗi không xác định")}. Số liệu dưới đây chỉ từ dữ liệu đã có trong phiên, không phải báo cáo máy chủ.`);
        }
      });
    await Promise.allSettled([healthTask, villagesTask, usersTask, reportTask]);
    setLoadErrors(errors);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // Chỉ tải khi mở màn hình hoặc quyền thay đổi; nút Tải lại dùng cho lần sau.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  const aggregatePeople = useMemo(() => {
    const rows = canManage ? people : users.filter(isMilitiaLike).map(withMilitiaUnit);
    return dedupeUsersByAccount(rows.filter(person => person.id));
  }, [canManage, people, users]);

  const summary: Summary = useMemo(() => {
    const local = buildMilitiaMatrix(
      aggregatePeople.map(person => ({
        ...person,
        militiaCategory: militiaCategoryDisplayLabel(person.militiaCategory),
        forceStatus: forceStatusDisplayLabel(person.forceStatus)
      })),
      villages
    );
    if (canManage || !report?.total || local.total >= report.total) return local;
    const byCategory = Object.fromEntries(MILITIA_CATEGORIES.map(category => [category.code, 0])) as Summary["byCategory"];
    Object.entries(report.byCategory || {}).forEach(([key, value]) => {
      const code = militiaCategoryCode(key);
      if (code) byCategory[code] += Number(value) || 0;
    });
    const byStatus = Object.fromEntries(FORCE_STATUSES.map(status => [status.code, 0])) as Summary["byStatus"];
    Object.entries(report.byStatus || {}).forEach(([key, value]) => {
      byStatus[forceStatusCode(key)] += Number(value) || 0;
    });
    const matrix = villages.map(village => {
      const row = report.matrix?.find(item =>
        item.villageId === village.id || item.villageCode === village.code || resolveVillage(item.villageName, villages).village?.id === village.id
      );
      const rowByCategory = Object.fromEntries(MILITIA_CATEGORIES.map(category => [category.code, 0])) as Summary["matrix"][number]["byCategory"];
      Object.entries(row?.byCategory || {}).forEach(([key, value]) => {
        const code = militiaCategoryCode(key);
        if (code) rowByCategory[code] += Number(value) || 0;
      });
      const categoryTotal = Object.values(rowByCategory).reduce((sum, value) => sum + value, 0); return { village, total: categoryTotal > 0 ? categoryTotal : (Number(row?.total) || 0), byCategory: rowByCategory };
    });
    return { total: report.total, villageTotal: matrix.reduce((sum, row) => sum + row.total, 0), noVillageTotal: Math.max(0, report.total - matrix.reduce((sum, row) => sum + row.total, 0)), byCategory, byStatus, matrix };
  }, [aggregatePeople, canManage, report, villages]);

  const requiredTopics = useMemo(() => topics.filter(topic => topic.required), [topics]);

  const learningByPerson = useMemo(() => {
    const map = new Map<string, { completion: number | null; completedRequired: number; requiredTotal: number; averageScore: number | null; needsSupport: boolean }>();
    aggregatePeople.forEach(person => {
      const personProgress = progress.filter(item => item.userId === person.id);
      const completed = requiredTopics.length ? requiredTopics.filter(topic =>
        personProgress.some(item => item.topicId === topic.id && item.status === LearningStatus.COMPLETED)
      ).length : new Set(personProgress.filter(item => item.status === LearningStatus.COMPLETED).map(item => item.topicId)).size;
      const completion = requiredTopics.length ? completed / requiredTopics.length * 100 : null;
      const seenAttempts = new Set<string>();
      const scores = [
        ...quizAttempts.filter(item => item.userId === person.id && item.status === "submitted"),
        ...examAttempts.filter(item => item.userId === person.id && ["submitted", "graded", "reviewed"].includes(item.status))
      ].filter(item => { const k = String(item.id || ""); if (k && seenAttempts.has(k)) return false; if (k) seenAttempts.add(k); return Number.isFinite(item.score) && item.score >= 0 && item.score <= 10; }).map(item => item.score);
      const averageScore = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
      const needsSupport = personProgress.some(item => item.needReview || item.status === LearningStatus.NEED_REVIEW)
        || (averageScore !== null && averageScore < 6)
        || (completion !== null && completion < 50);
      map.set(person.id, { completion, completedRequired: completed, requiredTotal: requiredTopics.length, averageScore, needsSupport });
    });
    return map;
  }, [aggregatePeople, examAttempts, progress, quizAttempts, requiredTopics]);

  const learningGroup = (groupPeople: User[]) => {
    if (!groupPeople.length) return { total: 0, completion: null as number | null, completionNumerator: 0, completionDenominator: 0, averageScore: null as number | null, needsSupport: 0 };
    const values = groupPeople.map(person => learningByPerson.get(person.id)).filter(Boolean) as Array<{ completion: number | null; completedRequired: number; requiredTotal: number; averageScore: number | null; needsSupport: boolean }>;
    const scores = values.map(item => item.averageScore).filter((score): score is number => score !== null);
    const numerator = values.reduce((sum, item) => sum + item.completedRequired, 0);
    const denominator = values.reduce((sum, item) => sum + item.requiredTotal, 0);
    return {
      total: groupPeople.length,
      completion: denominator ? numerator / denominator * 100 : null,
      completionNumerator: numerator, completionDenominator: denominator,
      averageScore: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
      needsSupport: values.filter(item => item.needsSupport).length
    };
  };

  const villageLearning = villages.map(village => ({
    village,
    ...learningGroup(aggregatePeople.filter(person => resolveVillage(person.villageId || person.village, villages).village?.id === village.id))
  }));
  const categoryLearning = MILITIA_CATEGORIES.map(category => ({
    category,
    ...learningGroup(aggregatePeople.filter(person => militiaCategoryCode(person.militiaCategory) === category.code))
  }));
  const overallLearning = learningGroup(aggregatePeople);
  const placeholderVillages = villages.filter(village => village.isPlaceholderName);

  const displayPeople = useMemo(() => dedupeUsersByAccount(people), [people]);
  const filteredPeople = useMemo(() => displayPeople.filter(person => {
    const village = resolveVillage(person.villageId || person.village, villages).village;
    const text = foldVietnamese(`${person.fullName} ${person.username || ""} ${person.email} ${person.phone} ${village?.name || person.village || ""} ${militiaCategoryDisplayLabel(person.militiaCategory)} ${person.position || ""}`);
    const accountMatches = accountFilter === "all"
      || (accountFilter === "must_change" ? person.mustChangePassword : String(person.accountStatus) === accountFilter);
    return (!query || text.includes(foldVietnamese(query)))
      && (villageFilter === "all" || (villageFilter === "no_village" ? !village : village?.id === villageFilter))
      && (categoryFilter === "all" || militiaCategoryCode(person.militiaCategory) === categoryFilter)
      && (forceStatusFilter === "all" || forceStatusCode(person.forceStatus) === forceStatusFilter)
      && accountMatches;
  }).sort((a, b) =>
    String(a.villageId || "").localeCompare(String(b.villageId || ""))
    || String(a.militiaCategory || "").localeCompare(String(b.militiaCategory || ""))
    || a.fullName.localeCompare(b.fullName, "vi")
  ), [accountFilter, categoryFilter, displayPeople, forceStatusFilter, query, villageFilter, villages]);

  const peopleView = pageView(filteredPeople, peoplePage, 20);
  const selectedPerson = people.find(person => person.id === selectedId) || null;
  useEffect(() => {
    if (!selectedPerson) return;
    setDraft({
      villageId: resolveVillage(selectedPerson.villageId || selectedPerson.village, villages).village?.id || "",
      militiaCategory: militiaCategoryCode(selectedPerson.militiaCategory) || "",
      forceStatus: forceStatusCode(selectedPerson.forceStatus),
      position: selectedPerson.position || "",
      joinedForceAt: selectedPerson.joinedForceAt?.slice(0, 10) || "",
      note: selectedPerson.note || ""
    });
    setResetPassword("");
    setResetHandoff(null);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const runAction = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setActionError("");
    setNotice("");
    try {
      await action();
    } catch (error) {
      setActionError(errorMessage(error, "Chưa thực hiện được. Vui lòng thử lại."));
    } finally {
      setBusy("");
    }
  };

  const saveProfile = () => {
    if (!selectedPerson) return;
    if (!draft.militiaCategory || (forceGroupRequiresVillage(draft.militiaCategory) && !draft.villageId)) {
      setActionError("Vui lòng chọn nhóm lực lượng và thôn/bản đối với nhóm bắt buộc ghi thôn/bản.");
      return;
    }
    const village = villages.find(item => item.id === draft.villageId);
    void runAction("save-profile", async () => {
      const updated = await militiaService.updateProfile(selectedPerson.id, {
        villageId: draft.militiaCategory === "ban_chqs_standing" ? "" : draft.villageId,
        village: draft.militiaCategory === "ban_chqs_standing" ? "" : village?.name,
        militiaCategory: draft.militiaCategory,
        forceStatus: draft.forceStatus,
        position: draft.position.trim(),
        joinedForceAt: draft.joinedForceAt || undefined,
        note: draft.note.trim()
      });
      setPeople(current => current.map(person => person.id === updated.id ? { ...person, ...updated } : person));
      setNotice(`Đã cập nhật hồ sơ ${selectedPerson.fullName}.`);
    });
  };

  const toggleAccount = (person: User) => {
    const suspend = person.accountStatus === AccountStatus.ACTIVE;
    setPendingConfirm({
      title: suspend ? `Khóa tài khoản của ${person.fullName}?` : `Mở khóa tài khoản của ${person.fullName}?`,
      description: suspend
        ? `${person.fullName} sẽ không đăng nhập được cho đến khi tài khoản được mở khóa.`
        : `${person.fullName} sẽ đăng nhập lại được ngay sau khi mở khóa.`,
      confirmLabel: suspend ? "Khóa tài khoản" : "Mở khóa tài khoản",
      danger: suspend,
      onConfirm: () => executeToggleAccount(person, suspend),
    });
  };
  const executeToggleAccount = (person: User, suspend: boolean) => {
    void runAction(`account-${person.id}`, async () => {
      const updated = suspend ? await militiaService.suspendUser(person.id) : await militiaService.reactivateUser(person.id);
      setPeople(current => current.map(item => item.id === person.id ? { ...item, ...updated, accountStatus: suspend ? AccountStatus.SUSPENDED : AccountStatus.ACTIVE } : item));
      setNotice(suspend ? `Đã khóa tài khoản ${person.fullName}.` : `Đã mở khóa tài khoản ${person.fullName}.`);
    });
  };

  const resetPersonPassword = () => {
    if (!selectedPerson) return;
    const temporaryPassword = resetPassword.trim() || generateTemporaryPassword();
    if (!isValidTemporaryPassword(temporaryPassword)) {
      setActionError(MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE);
      return;
    }
    const person = selectedPerson;
    setPendingConfirm({
      title: `Đặt lại mật khẩu tạm cho ${person.fullName}?`,
      description: `Mật khẩu cũ của ${person.fullName} sẽ không còn dùng được; đồng chí phải bàn giao mật khẩu tạm mới trực tiếp.`,
      confirmLabel: "Đặt lại mật khẩu",
      danger: true,
      onConfirm: () => executeResetPersonPassword(person, temporaryPassword),
    });
  };
  const executeResetPersonPassword = (selectedPerson: User, temporaryPassword: string) => {
    void runAction("reset-password", async () => {
      await militiaService.resetPassword(selectedPerson.id, temporaryPassword);
      setPeople(current => current.map(person => person.id === selectedPerson.id ? { ...person, mustChangePassword: true } : person));
      setResetHandoff({ fullName: selectedPerson.fullName, username: selectedPerson.username || selectedPerson.email || selectedPerson.id, temporaryPassword });
      setResetPassword("");
      setNotice("Đã đặt lại mật khẩu tạm. Bàn giao trực tiếp và xóa khỏi màn hình sau khi bàn giao.");
    });
  };

  const chooseImportFile = async (file: File | undefined) => {
    if (!file) return;
    setActionError("");
    setNotice("");
    setImportFailures([]);
    setBusy("parse-import");
    try {
      const workbook = await parseMilitiaImportWorkbook(file);
      // Tự chọn sheet danh sách đầy đủ nhất và tự tìm hàng cột, kể cả file
      // bàn giao có tiêu đề/ghi chú/dòng trống phía trên hàng cột.
      const analysis = analyzeMilitiaImportSheets(workbook.sheets, villages, people);
      setImportAnalysis(analysis);
      setImportRows(analysis.rows);
      setImportFileName(file.name);
      if (!analysis.rows.length) {
        setActionError(analysis.missingColumns.length
          ? `Chưa nhận diện được cột bắt buộc: ${analysis.missingColumns.join(", ")}. Hãy kiểm tra hàng tiêu đề của file.`
          : "File chưa có người nào để nhập.");
      } else if (analysis.missingColumns.length) {
        setActionError(`File thiếu cột bắt buộc: ${analysis.missingColumns.join(", ")}. Các dòng liên quan đã được đánh dấu lỗi ở phần xem trước.`);
      }
    } catch (error) {
      setImportRows([]);
      setImportAnalysis(null);
      setImportFileName(file.name);
      setActionError(errorMessage(error, "Không đọc được file nhập."));
    } finally {
      setBusy("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const validImportRows = importRows.filter(row => row.errors.length === 0);
  const invalidImportRows = importRows.filter(row => row.errors.length > 0);

  const createImportedAccounts = () => {
    if (!validImportRows.length) {
      setActionError("Chưa có dòng hợp lệ để tạo tài khoản.");
      return;
    }
    if (passwordMode === "shared" && !isValidTemporaryPassword(sharedPassword.trim())) {
      setActionError(MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE);
      return;
    }
    const managementRoleRows = validImportRows.filter(row => row.role && row.role !== "member" && row.role !== "user");
    const managementWarning = managementRoleRows.length && canonicalRole(currentUser?.role) !== "admin"
      ? `\n\nLưu ý: ${managementRoleRows.length} dòng có vai trò quản lý. Chỉ admin hệ thống mới tạo được các dòng này; tài khoản hiện tại không phải admin hệ thống nên máy chủ sẽ báo lỗi các dòng đó.`
      : "";
    const rowsSnapshot = validImportRows;
    const sharedSnapshot = sharedPassword;
    const modeSnapshot = passwordMode;
    setPendingConfirm({
      title: `Tạo ${rowsSnapshot.length} tài khoản lực lượng?`,
      description: `Hệ thống sẽ tạo tài khoản từ ${rowsSnapshot.length} dòng hợp lệ trong file đã chọn.${managementWarning}`,
      confirmLabel: "Tạo tài khoản",
      onConfirm: () => executeCreateImportedAccounts(rowsSnapshot, sharedSnapshot, modeSnapshot),
    });
  };
  const executeCreateImportedAccounts = (validImportRows: typeof importRows, sharedPassword: string, passwordMode: "generated" | "shared") => {
    const prepared = validImportRows.map(row => ({
      row,
      // File bàn giao/nhập chuẩn có mật khẩu tạm thì dùng đúng mật khẩu đó;
      // chỉ sinh/áp mật khẩu chung khi file không ghi mật khẩu.
      temporaryPassword: row.temporaryPassword || (passwordMode === "shared" ? sharedPassword.trim() : generateTemporaryPassword())
    }));
    void runAction("bulk-create", async () => {
      try {
        const result = await militiaService.bulkCreate(prepared.map(item => importRowToBulkInput(item.row, item.temporaryPassword)));
        const createdUsernames = new Set(result.createdUsernames.map(username => foldVietnamese(username)));
        const createdPrepared = prepared.filter(item => createdUsernames.has(foldVietnamese(item.row.username)));
        setHandoffRows(createdPrepared.map(item => ({
          fullName: item.row.fullName,
          username: item.row.username,
          temporaryPassword: item.temporaryPassword,
          villageName: item.row.villageName || "Ban CHQS xã Yên Thế",
          militiaCategoryLabel: militiaCategoryDisplayLabel(item.row.militiaCategory)
        })));
        setImportRows(current => current.filter(row => !createdUsernames.has(foldVietnamese(row.username))));
        setImportAnalysis(current => current ? {
          ...current,
          rows: current.rows.filter(row => !createdUsernames.has(foldVietnamese(row.username))),
          validCount: current.rows.filter(row => !createdUsernames.has(foldVietnamese(row.username)) && row.errors.length === 0).length,
          invalidCount: current.rows.filter(row => !createdUsernames.has(foldVietnamese(row.username)) && row.errors.length > 0).length,
          warningCount: current.rows.filter(row => !createdUsernames.has(foldVietnamese(row.username)) && row.warnings.length > 0).length,
          categoryCounts: Object.fromEntries(MILITIA_CATEGORIES.map(category => [
            category.code,
            current.rows.filter(row => !createdUsernames.has(foldVietnamese(row.username)) && row.errors.length === 0 && row.militiaCategory === category.code).length
          ])) as MilitiaImportAnalysis["categoryCounts"]
        } : current);
        const formatRowResult = (label: string, item: { username?: string; rowNumber?: number; error: string; code?: string }) =>
          `${label}${item.rowNumber ? ` dòng ${item.rowNumber}` : ""}${item.username ? ` (${item.username})` : ""}: ${item.code ? `[${item.code}] ` : ""}${item.error}`;
        const failures = [
          ...result.skipped.map(item => formatRowResult("Bỏ qua", item)),
          ...result.failed.map(item => formatRowResult("Lỗi", item))
        ];
        const accountedUsernames = new Set([
          ...createdUsernames,
          ...result.updatedUsernames.map(username => foldVietnamese(username)),
          ...result.skipped.map(item => foldVietnamese(item.username || "")),
          ...result.failed.map(item => foldVietnamese(item.username || ""))
        ]);
        const notAccounted = prepared.filter(item => !accountedUsernames.has(foldVietnamese(item.row.username)));
        if (notAccounted.length) {
          failures.push(`Máy chủ chưa xác nhận kết quả cho ${notAccounted.length} tài khoản; các dòng này vẫn ở phần xem trước.`);
        }
        setImportFailures(failures);
        setNotice(
          `Máy chủ xác nhận: tạo ${result.createdCount}, gắn hồ sơ tài khoản có sẵn ${result.updatedCount}, bỏ qua ${result.skippedCount}, lỗi ${result.failedCount} trên ${prepared.length} dòng.` +
          (createdPrepared.length ? " Xuất file bàn giao một lần rồi xóa mật khẩu khỏi màn hình." : " Xem nguyên nhân từng dòng ở cảnh báo bên dưới.")
        );
        if (createdPrepared.length || result.updatedCount) {
          try {
            setPeople(await militiaService.listUsers(villages));
          } catch {
            // Kết quả tạo đã được xác nhận; lỗi tải lại không làm mất file bàn giao.
          }
        }
      } catch (error) {
        const message = errorMessage(error, "Máy chủ không xác nhận tạo tài khoản.");
        const partial = error instanceof ApiError ? (error.details as any)?.partial : undefined;
        setImportFailures([message]);
        setNotice(partial?.createdUsernames?.length
          ? `Đã tạo ${partial.createdUsernames.length} tài khoản ở các lô trước khi lỗi; chưa xuất bàn giao cho phần còn lại. Kiểm tra danh sách trước khi nhập lại.`
          : "Chưa xác nhận tạo được tài khoản nào trong lần nhập này. Nguyên nhân máy chủ trả về ở cảnh báo bên dưới.");
        throw error;
      } finally {
        setSharedPassword(MILITIA_SHARED_TEMPORARY_PASSWORD);
      }
    });
  };

  const exportHandoff = () => {
    if (!handoffRows.length) return;
    downloadTextFile(`ban-giao-tai-khoan-dan-quan-${new Date().toISOString().slice(0, 10)}.csv`, militiaHandoffCsv(handoffRows));
    setHandoffRows([]);
    setNotice("Đã xuất file bàn giao và xóa mật khẩu tạm khỏi màn hình. Lưu file ở nơi bảo mật, bàn giao xong phải xóa.");
  };

  const assignmentPlans = assignmentRecords.filter(r => r.type === "plan" && ["approved", "active"].includes(r.status));
  const assignmentLessons = assignmentRecords.filter(r => r.type === "lesson" && r.status === "published" && (!assignmentPlanId || r.payload?.planId === assignmentPlanId));
  const assignmentLesson = assignmentLessons.find(r => r.id === assignmentLessonId);
  const assignmentPlan = assignmentPlans.find(r => r.id === (assignmentPlanId || assignmentLesson?.payload?.planId));
  const eligibleLearners = people.filter(person => forceStatusCode(person.forceStatus) !== "left_force" && person.accountStatus === AccountStatus.ACTIVE && !["admin", "guest"].includes(canonicalRole(person.role) || ""));
  const assignmentRecipients = people.filter(person => {
    if (forceStatusCode(person.forceStatus) === "left_force" || person.accountStatus !== AccountStatus.ACTIVE || ["admin", "guest"].includes(canonicalRole(person.role) || "")) return false;
    if (assignmentScope === "users") return assignmentLearnerIds.includes(person.id);
    const villageMatches = assignmentScope === "all" || assignmentScope === "category"
      || resolveVillage(person.villageId || person.village, villages).village?.id === assignmentVillageId;
    const categoryMatches = assignmentScope === "all" || assignmentScope === "village"
      || militiaCategoryCode(person.militiaCategory) === assignmentCategory;
    return villageMatches && categoryMatches;
  });

  const createAssignment = () => {
    const targetId = assignmentTargetId;
    if (assignmentType === "topic" && (!assignmentPlanId || !assignmentLesson)) {
      setActionError("Chọn kế hoạch đã phê duyệt và bài giảng đã phát hành thuộc kế hoạch đó (danh sách lấy từ máy chủ).");
      return;
    }
    if (!targetId) {
      setActionError(assignmentType === "topic" ? "Chưa chọn bài giảng đã phát hành để giao." : "Chưa chọn bài kiểm tra để giao.");
      return;
    }
    if (!assignmentRecipients.length) {
      setActionError(assignmentScope === "users" ? "Chọn ít nhất một người học cụ thể." : "Phạm vi đã chọn chưa có người nhận đủ điều kiện.");
      return;
    }
    if (assignmentType === "topic" && !assignmentDeadline) {
      setActionError("Nhập hạn hoàn thành cho nhiệm vụ bài giảng.");
      return;
    }
    const planEndsAt = assignmentPlan?.payload?.endsAt ? new Date(assignmentPlan.payload.endsAt).getTime() : NaN;
    if (assignmentDeadline && Number.isFinite(planEndsAt) && new Date(assignmentDeadline).getTime() > planEndsAt) {
      setActionError("Hạn hoàn thành vượt thời gian kế hoạch đã phê duyệt.");
      return;
    }
    if (assignmentDeadline && new Date(assignmentDeadline).getTime() <= Date.now()) {
      setActionError("Hạn hoàn thành phải ở thời gian sau hiện tại.");
      return;
    }
    const recipientsSnapshot = assignmentRecipients;
    const opKeySnapshot = assignmentOpKey;
    const contentName = assignmentType === "topic"
      ? (assignmentLesson?.payload?.title || "bài giảng đã chọn")
      : (exams.find(exam => exam.id === targetId)?.title || "bài kiểm tra đã chọn");
    setPendingConfirm({
      title: `Giao “${contentName}” cho ${recipientsSnapshot.length} đồng chí?`,
      description: `Nội dung sẽ được giao cho dự kiến ${recipientsSnapshot.length} đồng chí đang phục vụ thuộc phạm vi đã chọn${assignmentDeadline ? `, hạn hoàn thành ${formatViDateTime(assignmentDeadline, "Chưa ghi hạn")}` : ""}.`,
      confirmLabel: "Giao nội dung",
      onConfirm: () => executeCreateAssignment(targetId, recipientsSnapshot, opKeySnapshot),
    });
  };
  const executeCreateAssignment = (targetId: string, assignmentRecipients: typeof people, assignmentOpKey: string) => {
    void runAction("assignment", async () => {
      const result = await militiaService.createAssignment({
        targetType: assignmentType,
        topicId: assignmentType === "topic" ? targetId : undefined,
        examId: assignmentType === "exam" ? targetId : undefined,
        planId: assignmentType === "topic" ? assignmentPlanId : undefined,
        lessonId: assignmentType === "topic" ? assignmentLessonId : undefined,
        scope: assignmentScope,
        villageId: assignmentScope === "village" || assignmentScope === "village_category" ? assignmentVillageId : undefined,
        militiaCategory: assignmentScope === "category" || assignmentScope === "village_category" ? assignmentCategory : undefined,
        participantUserIds: assignmentScope === "users" ? assignmentRecipients.map(person => person.id) : undefined,
        recipientUserIds: assignmentScope === "users" ? assignmentRecipients.map(person => person.id) : undefined,
        deadline: assignmentDeadline ? new Date(assignmentDeadline).toISOString() : undefined,
        required: assignmentRequired,
        note: assignmentNote.trim() || undefined,
        idempotencyKey: assignmentOpKey
      } as any);
      setAssignmentOpKey(`assign_${Date.now()}_${Math.random().toString(36).slice(2)}`);
      await loadAssignmentReport(1);
      setNotice(result.recipientCount !== undefined
        ? `Đã giao học tập cho ${result.recipientCount} đồng chí.`
        : "Máy chủ đã nhận yêu cầu giao học tập nhưng không trả số người nhận; kiểm tra lại danh sách giao trước khi giao tiếp.");
    });
  };

  const saveVillage = (village: VillageCatalogItem) => {
    const name = (villageDrafts[village.id] || "").trim();
    if (!name) {
      setActionError(`Tên ${village.code} không được để trống.`);
      return;
    }
    if (/^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(name)) {
      setActionError(`${village.code} vẫn là tên chờ. Hãy nhập tên thôn/bản thật trước khi lưu.`);
      return;
    }
    void runAction(`village-${village.id}`, async () => {
      const updated = await militiaService.renameVillage(village.id, name);
      setVillages(current => current.map(item => item.id === village.id ? { ...item, ...updated, isPlaceholderName: false } : item));
      setPeople(current => current.map(person =>
        resolveVillage(person.villageId || person.village, villages).village?.id === village.id
          ? { ...person, villageId: village.id, village: updated.name }
          : person
      ));
      setNotice(`Đã lưu ${village.code}: ${updated.name}. Mã thôn/bản được giữ nguyên.`);
    });
  };

  const saveChangedVillages = () => {
    const changed = villages.filter(village => (villageDrafts[village.id] || "").trim() !== village.name);
    if (!changed.length) {
      setNotice("Chưa có tên thôn/bản nào thay đổi.");
      return;
    }
    const invalid = changed.find(village => {
      const name = (villageDrafts[village.id] || "").trim();
      return !name || /^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(name);
    });
    if (invalid) {
      setActionError(`${invalid.code} chưa có tên thật hợp lệ.`);
      return;
    }
    void runAction("villages-all", async () => {
      for (const village of changed) {
        const updated = await militiaService.renameVillage(village.id, villageDrafts[village.id].trim());
        setVillages(current => current.map(item => item.id === village.id ? { ...item, ...updated, isPlaceholderName: false } : item));
      }
      setNotice(`Đã lưu ${changed.length} tên thôn/bản; các mã YT01–YT12 được giữ nguyên.`);
    });
  };

  const visibleSubtabs: Array<{ id: MilitiaSubtab; label: string }> = accountImportOnly
    ? []
    : canManage
    ? [
        { id: "overview", label: "Tổng quan dân quân" },
        { id: "list", label: "Danh sách dân quân" },
        { id: "assignment", label: "Giao học tập" },
        { id: "villages", label: "Danh mục thôn" }
      ]
    : [
        { id: "overview", label: "Tổng quan dân quân" },
        { id: "villages", label: "Danh mục thôn" }
      ];
  const effectiveSubtab = accountImportOnly ? "import" : visibleSubtabs.some(item => item.id === subtab) ? subtab : "overview";
  // Breakdown theo nhóm/thôn đã có số thì KPI hiện số ngay (kèm "Đang cập
  // nhật"), chỉ giữ "--" khi chưa có dữ liệu nào để tránh số 0 giả.
  const summaryHasBreakdownData = summary.total > 0
    || Object.values(summary.byCategory).some(value => value > 0)
    || summary.matrix.some(row => row.total > 0);

  return (
    <section className="space-y-3" id="militia-management">
      <div className="flex justify-end">
        <Button type="button" variant="secondary" size="sm" loading={loading} onClick={() => void load()}>Tải lại</Button>
      </div>

      {!canManage && (
        <Alert
          variant="info"
          title="Ngoài phạm vi quản lý chi tiết"
          description="Tài khoản hiện tại chưa có phạm vi quản lý dân quân Ban CHQS xã Yên Thế nên chỉ xem số liệu tổng hợp và danh mục thôn, không xem danh sách hay hồ sơ cá nhân. Cần được cấp phạm vi quản lý dân quân Yên Thế hoặc thuộc Ban CHQS xã Yên Thế với vai trò quản lý."
        />
      )}
      {serverHealthError && effectiveSubtab !== "import" && (
        <Alert variant="danger" title="Máy chủ lực lượng chưa sẵn sàng"
          description={`${serverHealthError} Số liệu hiển thị chỉ từ phiên hiện tại; nhập tài khoản/giao học tập sẽ bị chặn hoặc báo lỗi cho tới khi máy chủ được cập nhật.`} />
      )}
      {serverHealth && serverHealth.warnings.length > 0 && effectiveSubtab !== "import" && (
        <Alert variant="warning" title="Máy chủ chưa đủ khả năng"
          description={serverHealth.warnings.join(" ")} />
      )}
      {loadErrors.map(message => <Alert key={message} variant="warning" description={message} />)}
      {actionError && <Alert variant="danger" description={actionError} onDismiss={() => setActionError("")} />}
      {notice && <Alert variant="success" description={notice} onDismiss={() => setNotice("")} />}

      {visibleSubtabs.length > 0 && <nav aria-label="Chức năng quản lý dân quân" className="flex flex-wrap gap-2 pb-1">
        {visibleSubtabs.map(item => (
          <Chip key={item.id} selected={effectiveSubtab === item.id} selectedTone="soft" onClick={() => setSubtab(item.id)} className="font-extrabold">
            {item.label}
          </Chip>
        ))}
      </nav>}

      {effectiveSubtab === "overview" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[
              ["Tổng hồ sơ lực lượng (gồm đã ra khỏi lực lượng)", summary.total],
              ["Đang phục vụ", summary.byStatus.active],
              ["Tạm vắng", summary.byStatus.temporarily_absent],
              ["Đã ra khỏi lực lượng", summary.byStatus.left_force]
            ].map(([label, value]) => (
              <div key={String(label)} className="pixel-surface-flat p-3">
                <AppCaption>{label}</AppCaption>
                <p className="mt-1 text-2xl font-extrabold">{kpiWhileLoading(loading, summaryHasBreakdownData, Number(value))}</p>
                {loading && summaryHasBreakdownData && <AppCaption className="mt-1 block">Đang cập nhật…</AppCaption>}
              </div>
            ))}
          </div>

          <p className="text-sm font-semibold text-[var(--app-color-text-secondary)]">Quân số hiện tại (đang phục vụ + tạm vắng, loại đã ra khỏi lực lượng): {summary.byStatus.active + summary.byStatus.temporarily_absent} người. Tổng hồ sơ ở trên gồm cả người đã ra khỏi lực lượng nên lớn hơn quân số hiện tại. Quân số hiện tại theo hồ sơ đã tải khác mẫu số quân số kế hoạch/danh sách đơn vị ở Tổng quan; hai phạm vi không đối chiếu trực tiếp.</p>
          <p className="text-sm font-semibold text-[var(--app-color-text-secondary)]">{MILITIA_CATEGORIES.map(category => `${category.label}: ${summary.byCategory[category.code]}`).join(" · ")}</p>

          <details className="pixel-surface-flat p-3 md:p-4" open={summary.byCategory.standing_militia > 0}>
            <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2"><span className="font-extrabold">Tiểu đội dân quân thường trực · {summary.byCategory.standing_militia} đồng chí</span><span className="text-sm text-[var(--app-color-text-muted)]">{summary.byCategory.standing_militia === 0 ? STANDING_MILITIA_PLAN.statusLabel : "Đã ghi nhận quân số"}</span></summary>
            <div className="mt-3 space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              {STANDING_MILITIA_PLAN.positions.map(position => {
                const assigned = people.filter(person => person.militiaCategory === "standing_militia" && foldVietnamese(person.position).includes(foldVietnamese(position)));
                return (
                  <div key={position} className="rounded-[10px] border border-[var(--app-color-border)] bg-white p-3">
                    <AppCaption>{position}</AppCaption>
                    <p className="mt-1 font-extrabold">{assigned.length ? assigned.map(person => person.fullName).join(", ") : "Chưa bổ sung"}</p>
                  </div>
                );
              })}
            </div>
            </div>
          </details>

          <section className="pixel-surface-flat space-y-3 p-3 md:p-4">
            <div>
              <AppHeading level="h3" variant="title">Quân số theo thôn/bản</AppHeading>
              <AppCaption>Dân quân thường trực có ghi thôn/bản cư trú được tính vào thôn; lực lượng thường trực Ban CHQS không tính vào ma trận thôn.</AppCaption>
            </div>
            <div className="app-table-scroll hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label="Bảng quân số theo thôn/bản, cuộn ngang để xem thêm cột">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--app-color-border)] text-left">
                    <th scope="col" className="p-2">Thôn/bản</th>
                    {VILLAGE_FORCE_CATEGORIES.map(category => <th scope="col" key={category.code} className="p-2 text-center">{category.shortLabel}</th>)}
                    <th scope="col" className="p-2 text-center">Tổng</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.matrix.map(row => (
                    <tr key={row.village.id} className="border-b border-[var(--app-color-divider)]">
                      <th className="p-2 text-left font-bold">
                        {row.village.name}
                        {row.village.isPlaceholderName && <Badge variant="pending" className="ml-2">Chờ tên thật</Badge>}
                      </th>
                      {VILLAGE_FORCE_CATEGORIES.map(category => <td key={category.code} className="p-2 text-center">{row.byCategory[category.code]}</td>)}
                      <td className="p-2 text-center font-extrabold">{row.total}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-extrabold">
                    <th className="p-2 text-left">Tổng dân quân theo thôn/bản</th>
                    {VILLAGE_FORCE_CATEGORIES.map(category => <td key={category.code} className="p-2 text-center">{summary.byCategory[category.code]}</td>)}
                    <td className="p-2 text-center">{summary.matrix.reduce((total, row) => total + row.total, 0)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="grid gap-2 md:hidden">
              {summary.matrix.map(row => (
                <article key={row.village.id} className="rounded-[10px] border border-[var(--app-color-border)] bg-white p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-extrabold">{row.village.name}</p>
                    <span className="font-extrabold">{row.total} đồng chí</span>
                  </div>
                  {row.village.isPlaceholderName && <p className="mt-1 text-xs font-bold text-amber-700">Chờ bổ sung tên thật</p>}
                  <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                    {VILLAGE_FORCE_CATEGORIES.map(category => (
                      <div key={category.code} className="rounded-lg bg-[var(--app-color-section)] p-2">
                        <AppCaption>{category.shortLabel}</AppCaption>
                        <p className="font-extrabold">{row.byCategory[category.code]}</p>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <details className="pixel-surface-flat p-3 md:p-4">
            <summary className="flex min-h-11 cursor-pointer items-center font-extrabold">Học tập lực lượng · {overallLearning.needsSupport} cần bồi dưỡng</summary>
            <div className="mt-3 space-y-3">
            <div>
              <AppCaption>
                Cần bồi dưỡng: chưa đạt 50% bài bắt buộc, điểm TB dưới 6 hoặc cần ôn lại.
              </AppCaption>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-[10px] bg-[var(--app-color-section)] p-3"><AppCaption>Hoàn thành TB</AppCaption><p className="text-xl font-extrabold">{percent(overallLearning.completion)}</p></div>
              <div className="rounded-[10px] bg-[var(--app-color-section)] p-3"><AppCaption>Điểm TB</AppCaption><p className="text-xl font-extrabold">{scoreText(overallLearning.averageScore)}</p></div>
            </div>
            <div className="grid min-w-0 gap-3 xl:grid-cols-2">
              <div className="app-table-scroll min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng học tập theo thôn/bản, cuộn ngang để xem thêm cột">
                <p className="mb-2 font-extrabold">Theo thôn/bản</p>
                <table className="w-full min-w-[460px] border-collapse text-sm">
                  <thead><tr className="border-b text-left"><th scope="col" className="p-2">Thôn/bản</th><th scope="col" className="p-2 text-center">Quân số</th><th scope="col" className="p-2 text-center">Hoàn thành</th><th scope="col" className="p-2 text-center">Điểm TB</th><th scope="col" className="p-2 text-center">Cần bồi dưỡng</th></tr></thead>
                  <tbody>{villageLearning.map(row => (
                    <tr key={row.village.id} className="border-b border-[var(--app-color-divider)]">
                      <th className="p-2 text-left font-semibold">{row.village.name}</th>
                      <td className="p-2 text-center">{row.total}</td>
                      <td className="p-2 text-center">{percent(row.completion)}</td>
                      <td className="p-2 text-center">{scoreText(row.averageScore)}</td>
                      <td className="p-2 text-center font-bold">{row.needsSupport}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="app-table-scroll min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng học tập theo đối tượng, cuộn ngang để xem thêm cột">
                <p className="mb-2 font-extrabold">Theo đối tượng</p>
                <table className="w-full min-w-[460px] border-collapse text-sm">
                  <thead><tr className="border-b text-left"><th scope="col" className="p-2">Đối tượng</th><th scope="col" className="p-2 text-center">Quân số</th><th scope="col" className="p-2 text-center">Hoàn thành</th><th scope="col" className="p-2 text-center">Điểm TB</th><th scope="col" className="p-2 text-center">Cần bồi dưỡng</th></tr></thead>
                  <tbody>{categoryLearning.map(row => (
                    <tr key={row.category.code} className="border-b border-[var(--app-color-divider)]">
                      <th className="p-2 text-left font-semibold">{row.category.label}</th>
                      <td className="p-2 text-center">{row.total}</td>
                      <td className="p-2 text-center">{percent(row.completion)}</td>
                      <td className="p-2 text-center">{scoreText(row.averageScore)}</td>
                      <td className="p-2 text-center font-bold">{row.needsSupport}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </div>
            </div>
          </details>
        </div>
      )}

      {canManage && effectiveSubtab === "list" && (
        <div className="space-y-3">
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_minmax(180px,1fr)_minmax(190px,1fr)_minmax(210px,1fr)_minmax(220px,1fr)]">
            <input value={query} onChange={event => { setQuery(event.target.value); setPeoplePage(1); }} placeholder="Tìm họ tên, tài khoản, điện thoại, chức vụ" aria-label="Tìm dân quân" className={`${inputClass} xl:col-span-2`} />
            <select value={villageFilter} onChange={event => { setVillageFilter(event.target.value); setPeoplePage(1); }} aria-label="Lọc thôn/bản" className={inputClass}>
              <option value="all">Tất cả thôn/bản</option>
                  <option value="no_village">Không theo thôn/bản</option>
              {villages.map(village => <option key={village.id} value={village.id}>{village.name}</option>)}
            </select>
            <select value={categoryFilter} onChange={event => { setCategoryFilter(event.target.value); setPeoplePage(1); }} aria-label="Lọc đối tượng" className={inputClass}>
              <option value="all">Tất cả đối tượng</option>
              {MILITIA_CATEGORIES.map(category => <option key={category.code} value={category.code}>{category.label}</option>)}
            </select>
            <select value={forceStatusFilter} onChange={event => { setForceStatusFilter(event.target.value); setPeoplePage(1); }} aria-label="Lọc trạng thái lực lượng" className={`${inputClass} min-w-0`}>
              <option value="all">Tất cả trạng thái lực lượng</option>
              {FORCE_STATUSES.map(status => <option key={status.code} value={status.code}>{status.label}</option>)}
            </select>
            <select value={accountFilter} onChange={event => { setAccountFilter(event.target.value); setPeoplePage(1); }} aria-label="Lọc tài khoản" className={`${inputClass} min-w-0`}>
              <option value="all">Tất cả trạng thái tài khoản</option>
              <option value="active">Đang hoạt động</option>
              <option value="pending">Chờ phê duyệt</option>
              <option value="suspended">Đã khóa</option>
              <option value="must_change">Chờ đổi mật khẩu</option>
            </select>
          </div>
          <AppCaption>Hiển thị {filteredPeople.length}/{displayPeople.length} hồ sơ lực lượng (gồm đã ra khỏi lực lượng trừ khi lọc trạng thái; đã khử trùng tài khoản).</AppCaption>

          {selectedPerson && (
            <section className="pixel-surface-flat space-y-3 border-l-4 border-l-[var(--app-color-brand-primary)] p-3 md:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <AppHeading level="h3" variant="title">{selectedPerson.fullName}</AppHeading>
                  <AppCaption>
                    {selectedPerson.username || selectedPerson.email || "Chưa có tên đăng nhập"}
                    {selectedPerson.birthYear ? ` · Sinh năm ${selectedPerson.birthYear}` : ""}
                    {selectedPerson.phone ? ` · ${selectedPerson.phone}` : ""}
                    {` · ${accountLabel(selectedPerson)}`}
                  </AppCaption>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedId("")}>Đóng hồ sơ</Button>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <label><span className={labelClass}>Thôn/bản cư trú</span>
                  <select value={draft.villageId} onChange={event => setDraft(current => ({ ...current, villageId: event.target.value }))} className={inputClass}>
                    <option value="">Không theo thôn/bản</option>
                    {villages.map(village => <option key={village.id} value={village.id}>{village.name} ({village.code})</option>)}
                  </select>
                </label>
                <label><span className={labelClass}>Nhóm lực lượng</span>
                  <select value={draft.militiaCategory} onChange={event => setDraft(current => ({ ...current, militiaCategory: event.target.value }))} className={inputClass}>
                    <option value="">Chọn nhóm lực lượng</option>
                    {MILITIA_CATEGORIES.map(category => <option key={category.code} value={category.code}>{category.label}</option>)}
                  </select>
                </label>
                <label><span className={labelClass}>Trạng thái lực lượng</span>
                  <select value={draft.forceStatus} onChange={event => setDraft(current => ({ ...current, forceStatus: event.target.value }))} className={inputClass}>
                    {FORCE_STATUSES.map(status => <option key={status.code} value={status.code}>{status.label}</option>)}
                  </select>
                </label>
                <label><span className={labelClass}>Chức vụ/biên chế</span>
                  <input value={draft.position} onChange={event => setDraft(current => ({ ...current, position: event.target.value }))} className={inputClass} placeholder="Ví dụ: Tiểu đội trưởng" />
                </label>
                <label><span className={labelClass}>Ngày vào lực lượng</span>
                  <ViDateInput value={draft.joinedForceAt || ""} onChange={v => setDraft(current => ({ ...current, joinedForceAt: v }))} className={inputClass} />
                </label>
                <label><span className={labelClass}>Ghi chú</span>
                  <input value={draft.note} onChange={event => setDraft(current => ({ ...current, note: event.target.value }))} className={inputClass} placeholder="Ghi chú quản lý tối thiểu" />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" loading={busy === "save-profile"} onClick={saveProfile}>Lưu hồ sơ</Button>
                {(selectedPerson.activationStatus === "pending_handover" || (!selectedPerson.activationStatus && selectedPerson.mustChangePassword)) && (
                  <Button type="button" variant="secondary" loading={busy === "confirm-handover"} onClick={() => void runAction("confirm-handover", async () => {
                    const result = await militiaService.confirmHandover(selectedPerson.id);
                    setPeople(current => current.map(person => person.id === selectedPerson.id ? { ...person, activationStatus: "ready", handoverConfirmedAt: result.user?.handoverConfirmedAt, activationExpiresAt: result.user?.activationExpiresAt } : person));
                    setNotice(result.message || "Đã xác nhận bàn giao. Người dùng đăng nhập và đổi mật khẩu trong 15 phút.");
                  })}>Xác nhận đã bàn giao trực tiếp</Button>
                )}
                <Button type="button" aria-label={`${selectedPerson.accountStatus === AccountStatus.ACTIVE ? "Khóa" : "Mở khóa"} tài khoản ${selectedPerson.fullName}`} variant={selectedPerson.accountStatus === AccountStatus.ACTIVE ? "dangerOutline" : "secondary"} loading={busy === `account-${selectedPerson.id}`} onClick={() => toggleAccount(selectedPerson)}>
                  {selectedPerson.accountStatus === AccountStatus.ACTIVE ? "Khóa tài khoản" : "Mở khóa tài khoản"}
                </Button>
              </div>

              <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3">
                <p className="font-extrabold text-amber-900">Đặt lại mật khẩu tạm</p>
                <p className="mt-1 text-sm text-amber-800">Nhập mật khẩu tạm chung theo quy định của đơn vị để cấp lại, hoặc để trống để hệ thống sinh mật khẩu riêng. Tài khoản bắt buộc đổi mật khẩu ở lần đăng nhập đầu.</p>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={resetPassword}
                    onChange={event => setResetPassword(event.target.value)}
                    placeholder="Mật khẩu tạm chung, hoặc để trống để sinh mật khẩu riêng"
                    aria-label="Mật khẩu tạm mới"
                    className={inputClass}
                  />
                  <Button type="button" variant="dangerOutline" aria-label={`Đặt lại mật khẩu cho ${selectedPerson.fullName}`} loading={busy === "reset-password"} onClick={resetPersonPassword}>Đặt lại mật khẩu</Button>
                </div>
                {isMilitiaSharedTemporaryPassword(resetPassword.trim()) && (
                  <p className="mt-2 text-sm font-bold text-red-700">Cảnh báo: mật khẩu tạm chung chỉ dùng để đăng nhập lần đầu và bắt buộc đổi ngay; bàn giao trực tiếp, không gửi qua chat.</p>
                )}
                {resetHandoff && (
                  <div className="mt-3 rounded-[10px] bg-white p-3 text-sm">
                    <p><strong>{resetHandoff.fullName}</strong> · Tài khoản: <code>{resetHandoff.username}</code></p>
                    <p className="mt-1">Mật khẩu tạm: <code className="select-all font-extrabold">{resetHandoff.temporaryPassword}</code></p>
                    <p className="mt-1 font-bold text-red-700">Bàn giao trực tiếp, yêu cầu đổi ngay lần đăng nhập đầu, rồi xóa khỏi màn hình.</p>
                    <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={() => setResetHandoff(null)}>Đã bàn giao, xóa khỏi màn hình</Button>
                  </div>
                )}
              </div>

              <div>
                <p className="font-extrabold">Lịch sử thay đổi lực lượng</p>
                {selectedPerson.forceHistory?.length ? (
                  <ul className="mt-2 space-y-2 text-sm">
                    {[...selectedPerson.forceHistory].reverse().map((item, index) => (
                      <li key={`${item.changedAt}-${index}`} className="rounded-[10px] bg-[var(--app-color-section)] p-3">
                        <strong>{formatDate(item.changedAt)}</strong>
                        {item.changedBy ? ` · ${item.changedBy}` : ""}
                        <span className="block text-[var(--app-color-text-muted)]">
                          {[
                            item.fromVillageId || item.toVillageId ? `${item.fromVillageId || "--"} → ${item.toVillageId || "--"}` : "",
                            item.fromCategory || item.toCategory ? `${militiaCategoryDisplayLabel(item.fromCategory)} → ${militiaCategoryDisplayLabel(item.toCategory)}` : "",
                            item.fromStatus || item.toStatus ? `${forceStatusDisplayLabel(item.fromStatus)} → ${forceStatusDisplayLabel(item.toStatus)}` : "",
                            item.note || ""
                          ].filter(Boolean).join(" · ") || "Đã cập nhật hồ sơ"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <AppCaption>Chưa có lịch sử thay đổi được máy chủ trả về.</AppCaption>}
              </div>
            </section>
          )}

          {filteredPeople.length ? (
            <div className="grid gap-2 lg:grid-cols-2">
              {peopleView.rows.map(person => {
                const village = resolveVillage(person.villageId || person.village, villages).village;
                const learning = learningByPerson.get(person.id);
                return (
                  <article key={person.id} className="pixel-surface-flat p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words font-extrabold">{person.fullName}</p>
                        <AppCaption>{person.username || person.email || "Chưa có tên đăng nhập"}{person.birthYear ? ` · ${person.birthYear}` : ""}{person.phone ? ` · ${person.phone}` : ""}</AppCaption>
                      </div>
                      <Badge variant={person.accountStatus === AccountStatus.ACTIVE ? "success" : person.accountStatus === AccountStatus.PENDING ? "pending" : "locked"}>
                        {accountLabel(person)}
                      </Badge>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                      <div><AppCaption>Thôn/bản</AppCaption><p className="font-semibold">{village?.name || person.village || "Chưa xác định"}</p></div>
                      <div><AppCaption>Đối tượng</AppCaption><p className="font-semibold">{militiaCategoryDisplayLabel(person.militiaCategory)}</p></div>
                      <div><AppCaption>Lực lượng</AppCaption><p className="font-semibold">{forceStatusDisplayLabel(person.forceStatus)}</p></div>
                      <div><AppCaption>Học tập</AppCaption><p className="font-semibold">{learning ? `${percent(learning.completion)} · ${scoreText(learning.averageScore)}` : "--"}</p></div>
                    </div>
                    {(person.position || person.joinedForceAt) && <AppCaption className="mt-2 block">{person.position || "Chưa ghi chức vụ"} · Vào lực lượng: {formatDate(person.joinedForceAt)}</AppCaption>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="secondary" aria-label={`Mở hồ sơ ${person.fullName}${village?.name ? ` (${village.name})` : ""}`} onClick={() => setSelectedId(person.id)}>Mở hồ sơ</Button>
                      <Button type="button" size="sm" aria-label={`${person.accountStatus === AccountStatus.ACTIVE ? "Khóa" : "Mở khóa"} tài khoản ${person.fullName}${village?.name ? ` (${village.name})` : ""}`} variant={person.accountStatus === AccountStatus.ACTIVE ? "dangerOutline" : "secondary"} loading={busy === `account-${person.id}`} onClick={() => toggleAccount(person)}>
                        {person.accountStatus === AccountStatus.ACTIVE ? "Khóa" : "Mở khóa"}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState title="Chưa có hồ sơ phù hợp" />
          )}
          <PaginationControls {...peopleView} label="hồ sơ người học" onPageChange={setPeoplePage} />
        </div>
      )}

      {canManage && effectiveSubtab === "import" && (
        <div className="space-y-3">
          <section className="pixel-surface-flat space-y-3 p-3 md:p-4">
            <div>
              <AppHeading level="h3" variant="title">Nhập tài khoản dân quân hàng loạt</AppHeading>
              <AppCaption>Nhận file CSV/Excel; kiểm tra lỗi từng dòng trước khi tạo tài khoản.</AppCaption>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => downloadTextFile("mau-nhap-dan-quan-yen-the.csv", militiaImportTemplateCsv())}>
                Tải mẫu CSV
              </Button>
              <Button type="button" variant="secondary" onClick={() => downloadTextFile("mau-tieu-doi-dan-quan-thuong-truc-du-kien-2027.csv", standingMilitiaSquadTemplateCsv())}>
                Tải mẫu tiểu đội thường trực 2027
              </Button>
              <Button type="button" variant={importRows.length ? "secondary" : "primary"} loading={busy === "parse-import"} onClick={() => fileInputRef.current?.click()}>
                Chọn file CSV/Excel
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls"
                className="hidden"
                aria-label="Chọn file nhập dân quân"
                onChange={event => void chooseImportFile(event.target.files?.[0])}
              />
              {importFileName && <AppCaption className="self-center">File: {importFileName}</AppCaption>}
            </div>
            <Alert
              variant="info"
              description="Cột bắt buộc: Họ và tên, Nhóm lực lượng. Thôn/bản bắt buộc với 4 đối tượng dân quân theo thôn; dân quân thường trực ghi thôn/bản cư trú nếu có; lực lượng thường trực Ban CHQS không ghi thôn/bản. Ghi rõ “Dân quân thường trực” hoặc “Lực lượng thường trực Ban CHQS”, không ghi chung “thường trực”. Số điện thoại trống chỉ cảnh báo."
            />
            {serverHealth && !serverHealth.ready && (
              <Alert variant="danger" title="Máy chủ chưa sẵn sàng nhập hàng loạt"
                description={`${serverHealth.warnings.join(" ")} Liên hệ quản trị hệ thống để cập nhật, sau đó đăng nhập lại và nhập thử một dòng.`} />
            )}
            {serverHealth?.ready && serverHealth.warnings.length > 0 && (
              <Alert variant="warning" description={serverHealth.warnings.join(" ")} />
            )}
            {!serverHealth && (
              <Alert variant="danger" title="Chưa kiểm tra được máy chủ"
                description="Chưa nhập được hàng loạt. Liên hệ quản trị hệ thống, sau đó đăng nhập lại và nhập thử một dòng." />
            )}
            <div className="grid gap-3 md:grid-cols-2">
              <label><span className={labelClass}>Cách cấp mật khẩu tạm</span>
                <select value={passwordMode} onChange={event => setPasswordMode(event.target.value as "generated" | "shared")} className={inputClass}>
                  <option value="shared">Mật khẩu tạm chung của đơn vị</option>
                  <option value="generated">Sinh riêng cho từng người</option>
                </select>
              </label>
              {passwordMode === "shared" && (
                <label><span className={labelClass}>Mật khẩu tạm chung</span>
                  <input type="password" autoComplete="new-password" value={sharedPassword} onChange={event => setSharedPassword(event.target.value)} className={inputClass} placeholder="Mật khẩu tạm chung hoặc mật khẩu mạnh ít nhất 8 ký tự" />
                </label>
              )}
            </div>
            {passwordMode === "shared" && (
              <Alert
                variant="warning"
                title="Đang dùng mật khẩu tạm chung"
                description="Mật khẩu này chỉ để đăng nhập lần đầu. Mọi tài khoản dân quân được tạo đều bắt buộc đổi sang mật khẩu cá nhân ít nhất 8 ký tự, gồm cả chữ và số; không được giữ nguyên mật khẩu tạm."
              />
            )}
          </section>

          {importRows.length > 0 && (
            <section className="pixel-surface-flat space-y-3 p-3 md:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <AppHeading level="h3" variant="title">Xem trước dữ liệu nhập</AppHeading>
                  <AppCaption>{validImportRows.length} dòng hợp lệ · {invalidImportRows.length} dòng lỗi · {importRows.filter(row => row.warnings.length).length} dòng có cảnh báo.</AppCaption>
                  {importAnalysis && (
                    <AppCaption className="mt-1 block">
                      Đã nhận diện trang “{importAnalysis.sheetName || "CSV"}”, hàng cột dòng {importAnalysis.headerRowNumber}. Quân số hợp lệ: {MILITIA_CATEGORIES.map(category => `${category.shortLabel} ${importAnalysis.categoryCounts[category.code]}`).join(" · ")}.
                      {importAnalysis.mappedColumns.length > 0 && <> Cột đã nhận diện: {importAnalysis.mappedColumns.map(item => item.header === item.label ? item.label : `${item.header} → ${item.label}`).join(", ")}.</>}
                      {importAnalysis.unmappedColumns.length > 0 && <> Cột chưa nhận diện (không dùng khi tạo): {importAnalysis.unmappedColumns.join(", ")}.</>}
                      {importAnalysis.missingColumns.length > 0 && <> Thiếu cột bắt buộc: {importAnalysis.missingColumns.join(", ")}.</>}
                    </AppCaption>
                  )}
                </div>
                <Button type="button" loading={busy === "bulk-create"} disabled={!validImportRows.length || Boolean(serverHealthError) || (serverHealth !== null && !serverHealth.ready)} onClick={createImportedAccounts}>
                  Tạo {validImportRows.length} tài khoản hợp lệ
                </Button>
              </div>
              <div className="app-table-scroll min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng xem trước nhập tài khoản dân quân, cuộn ngang để xem thêm cột">
                <table className="w-full min-w-[920px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b text-left">
                      <th scope="col" className="p-2">Dòng</th><th scope="col" className="p-2">Họ tên</th><th scope="col" className="p-2">Tài khoản</th><th scope="col" className="p-2">Thôn/bản</th>
                      <th scope="col" className="p-2">Đối tượng</th><th scope="col" className="p-2">Trạng thái</th><th scope="col" className="p-2">Kiểm tra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 300).map(row => (
                      <tr key={row.rowNumber} className={`border-b border-[var(--app-color-divider)] ${row.errors.length ? "bg-red-50/60" : ""}`}>
                        <td className="p-2">{row.rowNumber}</td>
                        <td className="p-2 font-semibold">{row.fullName || "--"}{row.birthYear ? ` (${row.birthYear})` : ""}</td>
                        <td className="p-2">{row.username || "--"}{row.phone ? <span className="block text-xs text-[var(--app-color-text-muted)]">{row.phone}</span> : null}</td>
                        <td className="p-2">{row.villageName || "Chưa xác định thôn/bản"}</td>
                        <td className="p-2">{row.militiaCategory ? militiaCategoryDisplayLabel(row.militiaCategory) : row.militiaCategoryLabel || "--"}</td>
                        <td className="p-2">{forceStatusDisplayLabel(row.forceStatus)}</td>
                        <td className="p-2">
                          {row.errors.length ? <span className="font-semibold text-red-700">{row.errors.join("; ")}</span> : <span className="font-semibold text-green-700">Hợp lệ</span>}
                          {row.warnings.length > 0 && <span className="block text-amber-700">{row.warnings.join("; ")}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importRows.length > 300 && <AppCaption>Chỉ hiển thị 300 dòng đầu để tránh nặng máy; toàn bộ {importRows.length} dòng vẫn được kiểm tra và dòng hợp lệ vẫn được tạo.</AppCaption>}
            </section>
          )}

          {importFailures.length > 0 && (
            <Alert variant="warning" title="Một số tài khoản chưa được tạo" description={importFailures.join(" ")} />
          )}

          {handoffRows.length > 0 && (
            <section className="rounded-[12px] border border-red-200 bg-red-50 p-3 md:p-4">
              <AppHeading level="h3" variant="title">Bàn giao tài khoản vừa tạo</AppHeading>
              <p className="mt-1 text-sm font-bold text-red-800">
                Mật khẩu tạm chỉ hiển thị lần này và không lưu trên trình duyệt. Xuất CSV một lần, lưu nơi bảo mật, bàn giao trực tiếp; sau khi xuất, mật khẩu sẽ bị xóa khỏi màn hình.
              </p>
              <div className="app-table-scroll mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng bàn giao tài khoản vừa tạo, cuộn ngang để xem thêm cột">
                <table className="w-full min-w-[680px] border-collapse bg-white text-sm">
                  <thead><tr className="border-b text-left"><th scope="col" className="p-2">Họ tên</th><th scope="col" className="p-2">Tài khoản</th><th scope="col" className="p-2">Mật khẩu tạm</th><th scope="col" className="p-2">Thôn/bản</th></tr></thead>
                  <tbody>{handoffRows.map(row => (
                    <tr key={row.username} className="border-b">
                      <td className="p-2 font-semibold">{row.fullName}</td>
                      <td className="p-2"><code>{row.username}</code></td>
                      <td className="p-2"><code className="select-all font-extrabold">{row.temporaryPassword}</code></td>
                      <td className="p-2">{row.villageName}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="dangerOutline" onClick={exportHandoff}>Xuất CSV bàn giao và xóa khỏi màn hình</Button>
                <Button type="button" variant="secondary" onClick={() => setHandoffRows([])}>Xóa khỏi màn hình không xuất</Button>
              </div>
            </section>
          )}
        </div>
      )}

      {canManage && effectiveSubtab === "assignment" && (
        <section className="pixel-surface-flat space-y-3 p-3 md:p-4">
          <div>
            <AppHeading level="h3" variant="title">Giao học tập cho dân quân</AppHeading>
            <AppCaption>Chỉ giao cho tài khoản đang hoạt động, chưa ra khỏi lực lượng.</AppCaption>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label><span className={labelClass}>Loại nội dung</span>
              <select value={assignmentType} onChange={event => { setAssignmentType(event.target.value as "topic" | "exam"); setAssignmentTargetId(""); setAssignmentPlanId(""); setAssignmentLessonId(""); }} className={inputClass}>
                <option value="topic">Bài giảng theo kế hoạch</option>
                <option value="exam">Bài kiểm tra</option>
              </select>
            </label>
            {assignmentType === "topic" ? (<>
            <label><span className={labelClass}>Kế hoạch đã phê duyệt (máy chủ) *</span>
              <select required value={assignmentPlanId} onChange={event => { setAssignmentPlanId(event.target.value); setAssignmentLessonId(""); setAssignmentTargetId(""); }} className={inputClass}>
                <option value="">Chọn kế hoạch đã phê duyệt/đang thực hiện</option>
                {assignmentPlans.map(plan => <option key={plan.id} value={plan.id}>{plan.payload?.title}{plan.payload?.endsAt ? ` · đến ${formatDate(plan.payload.endsAt)}` : ""}</option>)}
              </select>
            </label>
            <label><span className={labelClass}>Bài giảng đã phát hành thuộc kế hoạch *</span>
              <select required disabled={!assignmentPlanId} value={assignmentLessonId} onChange={event => { const lesson = assignmentLessons.find(r => r.id === event.target.value); setAssignmentLessonId(event.target.value); setAssignmentTargetId(lesson?.payload?.topicId || lesson?.id || ""); }} className={inputClass}>
                <option value="">{assignmentPlanId ? "Chọn bài giảng đã phát hành" : "Chọn kế hoạch trước"}</option>
                {assignmentLessons.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.payload?.title} · {lesson.payload?.versionLabel || "phiên bản hiện hành"}</option>)}
              </select>
            </label>
            {assignmentRecordsError && <div className="md:col-span-2"><Alert variant="warning" description={assignmentRecordsError} /></div>}
            {!assignmentRecordsError && assignmentPlanId && !assignmentLessons.length && <div className="md:col-span-2"><Alert variant="warning" description="Kế hoạch đã chọn chưa có bài giảng đã phát hành trên máy chủ; không giao bài giảng đang soạn/chưa duyệt." /></div>}
            </>) : (
            <label><span className={labelClass}>Bài kiểm tra</span>
              <select value={assignmentTargetId} onChange={event => setAssignmentTargetId(event.target.value)} className={inputClass}>
                <option value="">Chọn bài kiểm tra</option>
                {exams.map(exam => <option key={exam.id} value={exam.id}>{cleanExamTitle(exam.title)}</option>)}
              </select>
            </label>)}
            <label><span className={labelClass}>Phạm vi giao</span>
              <select value={assignmentScope} onChange={event => setAssignmentScope(event.target.value as typeof assignmentScope)} className={inputClass}>
                <option value="all">Tất cả thôn/bản (toàn xã)</option>
                <option value="village">Theo thôn/bản</option>
                <option value="category">Theo đối tượng</option>
                <option value="village_category">Thôn/bản + đối tượng</option>
                <option value="users">Từng người học cụ thể</option>
              </select>
            </label>
            <label><span className={labelClass}>Hạn hoàn thành{assignmentType === "topic" ? " *" : ""}</span>
              <ViDateTimeInput value={assignmentDeadline} onChange={setAssignmentDeadline} className={inputClass} />
            </label>
            {(assignmentScope === "village" || assignmentScope === "village_category") && (
              <label><span className={labelClass}>Thôn/bản cư trú</span>
                <select value={assignmentVillageId} onChange={event => setAssignmentVillageId(event.target.value)} className={inputClass}>
                  {villages.map(village => <option key={village.id} value={village.id}>{village.name} ({village.code})</option>)}
                </select>
              </label>
            )}
            {(assignmentScope === "category" || assignmentScope === "village_category") && (
              <label><span className={labelClass}>Nhóm lực lượng</span>
                <select value={assignmentCategory} onChange={event => setAssignmentCategory(event.target.value)} className={inputClass}>
                  {MILITIA_CATEGORIES.map(category => <option key={category.code} value={category.code}>{category.label}</option>)}
                </select>
              </label>
            )}
            {assignmentScope === "users" && (
              <fieldset className="md:col-span-2 rounded-lg border p-3">
                <legend className="px-1 text-sm font-extrabold">Người học cụ thể * (đã chọn {assignmentRecipients.length}/{eligibleLearners.length} đủ điều kiện)</legend>
                <input aria-label="Tìm người học" placeholder="Tìm theo họ tên, thôn/bản, nhóm lực lượng" value={assignmentLearnerQuery} onChange={e => setAssignmentLearnerQuery(e.target.value)} className={inputClass} />
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={() => setAssignmentLearnerIds(eligibleLearners.map(person => person.id))}>Chọn tất cả đủ điều kiện</Button>
                  <Button type="button" variant="secondary" onClick={() => setAssignmentLearnerIds([])}>Bỏ chọn tất cả</Button>
                </div>
                <div className="mt-2 grid max-h-64 gap-1 overflow-y-auto md:grid-cols-2">
                  {eligibleLearners.filter(person => !assignmentLearnerQuery.trim() || foldVietnamese(`${person.fullName} ${person.village || ""} ${militiaCategoryDisplayLabel(person.militiaCategory)}`).includes(foldVietnamese(assignmentLearnerQuery))).map(person => (
                    <label key={person.id} className="flex min-h-11 items-center gap-2 rounded border px-2 text-sm">
                      <input type="checkbox" checked={assignmentLearnerIds.includes(person.id)} onChange={e => setAssignmentLearnerIds(e.target.checked ? Array.from(new Set([...assignmentLearnerIds, person.id])) : assignmentLearnerIds.filter(id => id !== person.id))} />
                      <span>{person.fullName} · {person.village || "Chưa ghi thôn/bản"} · {militiaCategoryDisplayLabel(person.militiaCategory)}</span>
                    </label>
                  ))}
                  {!eligibleLearners.length && <p className="text-sm font-semibold">Chưa có người học đủ điều kiện trong danh sách đã tải.</p>}
                </div>
              </fieldset>
            )}
            <label className="md:col-span-2"><span className={labelClass}>Ghi chú giao nhiệm vụ</span>
              <input value={assignmentNote} onChange={event => setAssignmentNote(event.target.value)} className={inputClass} placeholder="Ví dụ: Hoàn thành trước buổi sinh hoạt đơn vị" />
            </label>
          </div>
          <Alert variant="info" description={`Xem trước phạm vi: dự kiến ${assignmentRecipients.length} đồng chí nhận nội dung (${{all:"toàn xã",village:"theo thôn/bản đã chọn",category:"theo nhóm lực lượng đã chọn",village_category:"thôn/bản + nhóm lực lượng đã chọn",users:"từng người học đã chọn"}[assignmentScope]}), chỉ gồm tài khoản đang hoạt động, chưa ra khỏi lực lượng. Số người nhận cuối cùng do máy chủ xác nhận.`} />
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={assignmentRequired} onChange={e=>setAssignmentRequired(e.target.checked)} /> Nhiệm vụ bắt buộc (bỏ chọn: tự học)</label>
          <Button type="button" loading={busy === "assignment"} disabled={Boolean(serverHealthError) || Boolean(serverHealth?.missingActions.includes("admin_assign_militia"))} onClick={createAssignment}>Giao học tập</Button>{assignmentReportError && <Alert variant="warning" description={assignmentReportError} />}
          {assignmentReport && (
            <div className="mt-4 space-y-2 text-sm" aria-label="Theo dõi giao học tập">
              <p><strong>Theo dõi nhiệm vụ đã giao:</strong> tổng {assignmentReport.total ?? "--"} lượt người nhận · đến hạn tính tỷ lệ {assignmentReport.due ?? "--"} · hoàn thành {assignmentReport.completed ?? "--"} · chưa hoàn thành {assignmentReport.incomplete ?? "--"} · quá hạn {assignmentReport.overdue ?? "--"} · miễn {assignmentReport.exempt ?? "--"} · hoãn {assignmentReport.deferred ?? "--"} · tỷ lệ hoàn thành {assignmentReport.participation?.rate == null ? "chưa có dữ liệu" : `${assignmentReport.participation.numerator}/${assignmentReport.participation.denominator} = ${formatViPercent(assignmentReport.participation.rate, 1)}`} · đang hiển thị {(() => { const seen = new Set<string>(); return (assignmentReport.items || []).filter((a: any) => { const k = String(a.id || `${a.assignedToUserId}|${a.topicId || a.lessonId || a.planId || ""}|${a.deadline || ""}`); if (seen.has(k)) return false; seen.add(k); return true; }).length; })()}/{assignmentReport.total ?? "--"} lượt (dòng trùng cùng nhiệm vụ/người nhận chỉ hiển thị một lần; tổng máy chủ giữ nguyên)</p>
              {(() => { const seen = new Set<string>(); return (assignmentReport.items || []).filter((a: any) => { const k = String(a.id || `${a.assignedToUserId}|${a.topicId || a.lessonId || a.planId || ""}|${a.deadline || ""}`); if (seen.has(k)) return false; seen.add(k); return true; }); })().map((a: any) => {
                const person = people.find(x => x.id === a.assignedToUserId);
                const plan = assignmentRecords.find(r => r.id === a.planId);
                const statusLabel = ({ not_started: "Chưa bắt đầu", in_progress: "Đang thực hiện", completed: "Đã hoàn thành", overdue: "Quá hạn", exempt: "Được miễn", deferred: "Được hoãn", equivalent: "Hoàn thành tương đương" } as any)[a.participantStatus] || "Đang cập nhật";
                return (
                  <div key={a.id} className="flex flex-wrap items-center gap-2 rounded border p-2">
                    <span className="min-w-48 flex-1">
                      <strong>{a.learnerName || person?.fullName || "Người học chưa đồng bộ"}</strong>
                      {` · ${person?.village || a.assignedVillageId || "Chưa ghi thôn/bản"} · ${militiaCategoryDisplayLabel(a.assignedMilitiaCategory || person?.militiaCategory)}`}
                      {` · ${resolveTopicTitle(a, { topics, rows: assignmentRecords }, { fallback: "Nội dung học tập" })}`}
                      {plan ? ` · Kế hoạch: ${plan.payload?.title}` : ""}{a.lessonVersion ? ` · Bài giảng ${a.lessonVersion}` : ""}
                      {` · ${a.required ? "Bắt buộc" : "Tự học"} · Trạng thái: ${statusLabel} · Tiến độ: ${a.progressPercent == null ? "--" : formatViPercent(a.progressPercent, 1)}`}
                      {a.deadline ? ` · Hạn: ${formatDate(a.effectiveDeadline || a.deadline)}` : " · Chưa ghi hạn"}
                      {a.deferredUntil ? ` · Hoãn đến: ${formatDate(a.deferredUntil)}` : ""}
                      {a.createdAt ? ` · Giao ngày: ${formatDate(a.createdAt)}` : ""}
                      {a.note ? ` · Ghi chú: ${a.note}` : ""}
                    </span>
                    <input id={`basis-${a.id}`} aria-label="Căn cứ quyết định" placeholder="Căn cứ quyết định" className="min-h-11 rounded-lg border px-2" />
                    <ViDateInput id={`defer-${a.id}`} aria-label="Hoãn đến ngày" value={deferDates[a.id] || ""} onChange={v => setDeferDates(current => ({ ...current, [a.id]: v }))} className="min-h-11 rounded-lg border px-2" />
                    {["completed", "exempt", "deferred", "equivalent"].map(d => (
                      <Button key={d} type="button" variant="secondary" onClick={async () => {
                        const reason = (document.getElementById(`basis-${a.id}`) as HTMLInputElement)?.value.trim();
                        if (!reason) { window.alert("Vui lòng nhập căn cứ quyết định."); return; }
                        const deferredUntil = deferDates[a.id] || undefined;
                        if (d === "deferred" && !deferredUntil) { window.alert("Vui lòng chọn ngày hoãn đến."); return; }
                        await militiaService.decideAssignment(a.id, d, reason, deferredUntil ? new Date(deferredUntil).toISOString() : undefined, Number(a.version || 1));
                        await loadAssignmentReport(assignmentReport.pagination?.page || 1);
                      }}>{({ completed: "Xác nhận hoàn thành", exempt: "Miễn", deferred: "Hoãn", equivalent: "Tương đương" } as any)[d]}</Button>
                    ))}
                  </div>
                );
              })}
              {!(assignmentReport.items || []).length && <p className="rounded border p-3 text-center font-semibold">Chưa có nhiệm vụ đã giao trong danh sách theo dõi.</p>}
              {assignmentReport.pagination && (
                <div className="flex items-center gap-2">
                  <Button type="button" variant="secondary" disabled={!assignmentReport.pagination.hasPrevious} onClick={() => loadAssignmentReport(assignmentReport.pagination.page - 1)}>Trang trước</Button>
                  <span>Trang {assignmentReport.pagination.page}/{assignmentReport.pagination.totalPages}</span>
                  <Button type="button" variant="secondary" disabled={!assignmentReport.pagination.hasNext} onClick={() => loadAssignmentReport(assignmentReport.pagination.page + 1)}>Trang sau</Button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {effectiveSubtab === "villages" && (
        <section className="pixel-surface-flat space-y-3 p-3 md:p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <AppHeading level="h3" variant="title">Danh mục 12 thôn/bản</AppHeading>
              <AppCaption>Đủ 12 thôn/bản.</AppCaption>
            </div>
            {canManage && <Button type="button" loading={busy === "villages-all"} onClick={saveChangedVillages}>Lưu các tên đã sửa</Button>}
          </div>
          {placeholderVillages.length > 0 && (
            <Alert
              variant="warning"
              description={`Dữ liệu cũ còn ${placeholderVillages.length} thôn/bản dùng tên chờ: ${placeholderVillages.map(village => village.code).join(", ")}. Danh mục chuẩn đã đủ 12 tên thật, YT12 là Thôn Đồng Tâm.`}
            />
          )}
          <div className="grid gap-2 lg:grid-cols-2">
            {villages.map(village => (
              <div key={village.id} className={`rounded-[10px] border p-3 ${village.isPlaceholderName ? "border-amber-300 bg-amber-50" : "border-[var(--app-color-border)] bg-white"}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-extrabold">{village.code}</p>
                  {village.isPlaceholderName
                    ? <Badge variant="pending">Chờ bổ sung tên thật</Badge>
                    : <Badge variant="success">Tên thật</Badge>}
                </div>
                {canManage ? (
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={villageDrafts[village.id] ?? village.name}
                      onChange={event => setVillageDrafts(current => ({ ...current, [village.id]: event.target.value }))}
                      aria-label={`Tên thôn/bản ${village.code}`}
                      placeholder="Tên thôn/bản"
                      className={inputClass}
                    />
                    <Button type="button" variant="secondary" loading={busy === `village-${village.id}`} onClick={() => saveVillage(village)}>Lưu</Button>
                  </div>
                ) : (
                  <p className="mt-1 font-semibold">{village.name}</p>
                )}
                <AppCaption className="mt-1 block">Quân số hiện ghi nhận: {summary.matrix.find(row => row.village.id === village.id)?.total ?? 0} đồng chí.</AppCaption>
              </div>
            ))}
          </div>
        </section>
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
