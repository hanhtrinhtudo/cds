import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPoller, mapInteractiveAggregate } from "../utils/interactivePolling";
import { educationQualityService } from "../services/educationQualityService";
import { militiaService } from "../services/militiaService";
import { learnerVisibleScenarios, publishedLibrary, scenarioOptions, registerCsv, inspectionKind, resolutionApplicable, resolutionStats } from "../utils/cdsV2";
import { interactivePhaseAggregate, qualityDateLabel } from "../utils/educationQualityRecords";
import { attemptScore, dedupeAttempts, resolveAttemptKind } from "../utils/assessment";
import { centralizedSessionHistoryLabel, isCurrentInteractiveSession, isHistoricalCentralizedSession, sessionReport } from "../utils/centralizedSessions";
import { lessonFileService, documentLibraryService, type DocumentAICheck } from "../services/lessonFileService";
import { LESSON_FILE_ACCEPT, formatFileSize, validateLessonFile } from "../utils/lessonFile";
import { isRegisterLocked, lockedRegisterLabels, lockedRegisterUnitPeriods, registerUnitLabel } from "../utils/registerLock";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { resolveSessionTitle, resolveTopicTitle } from "../utils/topicTitle";
import { attendanceStatusLabel, completionStatusLabel, sessionStatusLabel } from "../utils/statusLabels";
import { cleanUserFacingText, formatViDate, formatViMonthInText, formatViMonthLabel, formatViPercent, formatViScore } from "../utils/display";
import PaginationControls, { pageView } from "./ui/PaginationControls";
import { dedupeUsersByAccount, uniqueDisplayLabels } from "../utils/adminDisplay";
import { ViDateInput, ViDateTimeInput, ViMonthInput } from "./ui/ViDateInput";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; inputLabel?: string; inputRequired?: boolean; inputMultiline?: boolean; inputInitialValue?: string; onConfirm: (value?: string) => void; onCancel?: () => void };

type Area = "admin-plan" | "admin-education" | "admin-exams" | "learner-learning" | "learner-review" | "learner-explore";
type RecType = "plan" | "lesson" | "library" | "interactive" | "spaced_review" | "scenario" | "register" | "inspection" | "resolution_task";
type FieldKind = "text" | "textarea" | "plan" | "lesson" | "learner" | "partyLearner" | "question" | "session" | "topic" | "datetime" | "date" | "month" | "phase" | "inspectionKind" | "result" | "sourceRef" | "linkedRef";
interface Field { key: string; label: string; kind?: FieldKind; required?: boolean; placeholder?: string }
interface Business { type: RecType; label: string; title: string; createLabel: string; fields: Field[]; transitions: Array<[string, string, string]> }

const AREAS: Record<Area, { heading: string; types: RecType[] }> = {
  "admin-plan": { heading: "Kế hoạch giáo dục", types: ["plan", "resolution_task"] },
  "admin-education": { heading: "Tổ chức giáo dục", types: ["lesson", "library", "interactive", "scenario"] },
  "admin-exams": { heading: "Sổ đăng ký và phúc tra", types: ["register", "inspection"] },
  "learner-learning": { heading: "Bài giảng và lớp học", types: ["lesson", "library", "interactive", "resolution_task"] },
  "learner-review": { heading: "Ôn tập củng cố", types: ["spaced_review", "scenario"] },
  "learner-explore": { heading: "Thư viện và tình huống học tập", types: ["library", "scenario"] },
};

const BUSINESS: Record<RecType, Business> = {
  plan: { type: "plan", label: "Kế hoạch", title: "Kế hoạch", createLabel: "Tạo kế hoạch", fields: [
    { key: "title", label: "Tên kế hoạch", required: true }, { key: "basis", label: "Căn cứ", required: true }, { key: "approver", label: "Cấp phê duyệt", required: true },
    { key: "audience", label: "Đối tượng", required: true }, { key: "program", label: "Nội dung/chương trình", kind: "textarea", required: true },
    { key: "startsAt", label: "Bắt đầu", kind: "datetime", required: true }, { key: "endsAt", label: "Kết thúc", kind: "datetime", required: true }, { key: "evidenceRef", label: "Minh chứng phê duyệt được phép lưu", required: true }],
    transitions: [["draft", "registered", "Đăng ký kế hoạch"], ["registered", "approved", "Ghi nhận phê duyệt"], ["approved", "active", "Đưa vào thực hiện"], ["active", "closed", "Đóng kế hoạch"]] },
  lesson: { type: "lesson", label: "Bài giảng", title: "Bài giảng", createLabel: "Thêm bài giảng", fields: [
    { key: "title", label: "Tên bài giảng", required: true }, { key: "planId", label: "Kế hoạch đã phê duyệt", kind: "plan", required: true },
    { key: "source", label: "Nguồn tài liệu", required: true }, { key: "instructor", label: "Cán bộ giảng dạy", required: true }, { key: "versionLabel", label: "Phiên bản", required: true },
    { key: "objective", label: "Mục tiêu bài học", kind: "textarea", required: true }, { key: "content", label: "Nội dung bài giảng (khi soạn trực tiếp)", kind: "textarea" }, { key: "contentRef", label: "Đường dẫn học liệu được phép" }, { key: "reviewQuestions", label: "Câu hỏi củng cố", kind: "textarea", required: true }, { key: "lessonsLearned", label: "Rút kinh nghiệm", kind: "textarea" },
    { key: "effectiveFrom", label: "Hiệu lực từ", kind: "date" }, { key: "effectiveTo", label: "Hiệu lực đến", kind: "date" },
    { key: "unitName", label: "Đơn vị áp dụng" }, { key: "audience", label: "Đối tượng áp dụng" }],
    transitions: [["draft", "submitted", "Trình thông qua"], ["submitted", "approved", "Phê duyệt"], ["submitted", "draft", "Trả lại bổ sung"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  library: { type: "library", label: "Thư viện", title: "Thư viện", createLabel: "Tải tài liệu lên", fields: [
    { key: "title", label: "Tên học liệu", placeholder: "Tự lấy từ tên file" }, { key: "source", label: "Nguồn", placeholder: "Tự điền theo đơn vị" }, { key: "scope", label: "Phạm vi sử dụng", placeholder: "Tự điền theo đơn vị" },
    { key: "versionLabel", label: "Phiên bản", placeholder: "Bản 1" }, { key: "content", label: "Nội dung học liệu", kind: "textarea" }, { key: "contentRef", label: "Đường dẫn được phép" }],
    transitions: [["draft", "approved", "Phê duyệt"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  interactive: { type: "interactive", label: "Lớp tương tác", title: "Câu hỏi trong buổi học", createLabel: "Phát câu hỏi", fields: [
    { key: "sessionId", label: "Buổi học tập trung đã công bố", kind: "session", required: true }, { key: "planId", label: "Kế hoạch đã phê duyệt", kind: "plan" },
    { key: "questionId", label: "Câu hỏi từ ngân hàng", kind: "question", required: true }, { key: "phase", label: "Thời điểm", kind: "phase", required: true },
    { key: "opensAt", label: "Mở nhận trả lời", kind: "datetime", required: true }, { key: "closesAt", label: "Đóng nhận trả lời", kind: "datetime", required: true }],
    transitions: [["question", "closed", "Đóng câu hỏi"]] },
  spaced_review: { type: "spaced_review", label: "Ôn ngắt quãng", title: "Câu hỏi đến hạn ôn", createLabel: "", fields: [], transitions: [] },
  scenario: { type: "scenario", label: "Tình huống", title: "Bài tập tình huống", createLabel: "Soạn tình huống", fields: [
    { key: "title", label: "Tên tình huống", required: true }, { key: "topic", label: "Chủ đề", required: true }, { key: "context", label: "Bối cảnh", kind: "textarea", required: true },
    { key: "question", label: "Câu hỏi", kind: "textarea", required: true }, { key: "options", label: "Phương án xử lý (mỗi phương án một dòng)", kind: "textarea", required: true },
    { key: "guidance", label: "Hướng xử lý đúng", kind: "textarea", required: true },
    { key: "explanation", label: "Giải thích", kind: "textarea", required: true }, { key: "basis", label: "Căn cứ", required: true }, { key: "source", label: "Nguồn", required: true }, { key: "versionLabel", label: "Phiên bản", required: true }],
    transitions: [["draft", "approved", "Phê duyệt"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  register: { type: "register", label: "Sổ đăng ký", title: "Sổ đăng ký", createLabel: "Tổng hợp vào sổ", fields: [
    { key: "learnerId", label: "Người học", kind: "learner", required: true },
    { key: "sourceRef", label: "Kết quả đã được ghi nhận", kind: "sourceRef", required: true },
    { key: "period", label: "Kỳ báo cáo", kind: "month" }, { key: "result", label: "Kết quả (chỉ điều chỉnh khi có căn cứ)", kind: "result" },
    { key: "adjustmentBasis", label: "Căn cứ điều chỉnh thủ công" }],
    transitions: [["open", "locked", "Khóa kỳ"]] },
  inspection: { type: "inspection", label: "Hồ sơ phúc tra", title: "Phúc tra", createLabel: "Lập hồ sơ", fields: [
    { key: "kind", label: "Loại hồ sơ", kind: "inspectionKind", required: true },
    { key: "learnerId", label: "Người học (bắt buộc với kiểm tra lại/phúc khảo)", kind: "learner" },
    { key: "linkedRef", label: "Kết quả/hồ sơ gốc đã liên kết", kind: "linkedRef" },
    { key: "period", label: "Kỳ", kind: "month", required: true },
    { key: "basis", label: "Căn cứ", required: true }, { key: "dossierRef", label: "Hồ sơ/minh chứng kèm theo" },
    { key: "evidenceRef", label: "Minh chứng bổ sung" },
    { key: "outcome", label: "Kết luận xử lý (khi có quyết định)" },
    { key: "decisionBasis", label: "Căn cứ quyết định xử lý" }],
    transitions: [["prepared", "submitted", "Trình hồ sơ"], ["submitted", "closed", "Đóng hồ sơ"]] },
  resolution_task: { type: "resolution_task", label: "Nhiệm vụ nghị quyết", title: "Nhiệm vụ nghị quyết", createLabel: "Giao nhiệm vụ", fields: [
    { key: "learnerId", label: "Đảng viên/cán bộ thuộc diện", kind: "partyLearner", required: true }, { key: "title", label: "Nội dung nghị quyết", required: true },
    { key: "basis", label: "Căn cứ (nghị quyết/Quy định 19)", required: true }, { key: "planId", label: "Kế hoạch đã phê duyệt", kind: "plan", required: true },
    { key: "dueDate", label: "Hạn hoàn thành", kind: "date", required: true }, { key: "actionPlan", label: "Kế hoạch hành động cá nhân", kind: "textarea" },
    { key: "evidence", label: "Minh chứng thực hiện", kind: "textarea" }, { key: "evidenceRef", label: "Tham chiếu hồ sơ minh chứng" },
    { key: "reviewNote", label: "Kết luận rà soát (khi xác nhận/trả lại bổ sung)", kind: "textarea" }],
    transitions: [["in_progress", "completed", "Rà soát, xác nhận hoàn thành"]] },
};

const STATUS_VN: Record<string, string> = { cancelled: "Đã hủy", reviewed: "Đã duyệt", returned: "Trả lại bổ sung", proposed: "Đang đề xuất", announced: "Đã biểu dương", revoked: "Không phê duyệt/thu hồi", draft: "Đang soạn thảo", registered: "Đã đăng ký", approved: "Đã phê duyệt", active: "Đang thực hiện", closed: "Đã đóng", submitted: "Đã trình thông qua", published: "Đã phát hành", retired: "Đã lưu trữ", open: "Đang mở", question: "Đang nhận trả lời", answered: "Đã trả lời", scheduled: "Đã xếp lịch ôn", due: "Đến hạn ôn", completed: "Đã hoàn thành", locked: "Đã khóa kỳ", prepared: "Đã chuẩn bị", assigned: "Đã giao", in_progress: "Đang thực hiện" };
const PHASE_VN: Record<string, string> = { pre: "Đầu buổi", mid: "Giữa buổi", post: "Cuối buổi" };
const statusVn = (v?: string) => STATUS_VN[String(v || "")] || "Chưa xác định";
const optionLabelVn = (value: string) => ({ correct: "Đúng", wrong: "Sai", true: "Đúng", false: "Sai" } as Record<string,string>)[value.trim().toLowerCase()] || value;
const normKey = (v?: string) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const dedupeRows = (rows: any[]) => {
  const sorted = [...rows].sort((a, b) => (b.type === "register" && b.status === "locked" ? 1 : 0) - (a.type === "register" && a.status === "locked" ? 1 : 0)
    || String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
  const seen = new Set<string>(); const out: any[] = [];
  for (const r of sorted) {
    const keys = [`id:${r.id}`];
    if (["lesson", "library", "scenario"].includes(r.type) && r.payload?.title) keys.push(`${r.type}:${normKey(r.payload.title)}`);
    if (r.type === "register") {
      let refs: string[] = []; try { refs = JSON.parse(r.payload?.sourceRefs || "[]"); } catch { refs = []; }
      if (r.payload?.period) keys.push(`register-period:${r.learnerId}:${registerUnitLabel(r)}:${r.payload.period}`);
      [r.payload?.sourceRef, ...(Array.isArray(refs) ? refs : [])].filter(Boolean)
        .forEach(ref => keys.push(`register-ref:${r.learnerId}:${registerUnitLabel(r)}:${ref}`));
    }
    if (r.type === "inspection") keys.push(r.payload?.kind === "inspection"
      ? `inspection:inspection:${r.payload?.period}:${normKey(r.payload?.basis)}:${r.payload?.linkedRef || ""}`
      : `inspection:${r.payload?.kind}:${r.learnerId || r.payload?.learnerId || ""}:${r.payload?.linkedRef || ""}:${r.payload?.period}`);
    if (r.type === "resolution_task" && r.status !== "completed") keys.push(`resolution:${r.learnerId}:${normKey(r.payload?.title)}:${r.payload?.planId || ""}`);
    if (keys.some(k => seen.has(k))) continue;
    keys.forEach(k => seen.add(k)); out.push(r);
  }
  return out;
};
const inputCls = "mt-1 min-h-11 w-full rounded-[9px] border border-[var(--app-color-border)] bg-white p-2 text-base font-normal sm:text-sm";
const btnCls = "inline-flex min-h-11 items-center justify-center rounded-[9px] px-3 text-center font-bold leading-snug";
// One primary action per area; secondary = bordered surface, danger =
// bordered danger (never a second solid primary beside the main action).
const btnPrimaryCls = `${btnCls} bg-[var(--app-color-brand-primary)] text-white hover:bg-[var(--app-color-brand-primary-dark)]`;
const btnSecondaryCls = `${btnCls} border border-[var(--app-color-border-strong)] bg-white text-[var(--app-color-text-primary)] hover:bg-[var(--app-color-surface-soft)]`;
const btnDangerCls = `${btnCls} border border-[var(--app-color-danger)] bg-white text-[var(--app-color-danger-text)] hover:bg-[var(--app-color-danger-soft)]`;
// Nhãn nguồn sổ đăng ký cho người dùng: mã kỹ thuật backend:* không lộ ra UI/CSV.
const registerSourceLabel = (source?: string) => {
  const value = String(source || "").trim();
  if (!value) return "Máy chủ";
  if (value === "backend:official_exam" || value.startsWith("backend:official")) return "Kết quả kiểm tra chính thức đã ghi nhận";
  if (value.startsWith("backend:mock")) return "Kết quả thi thử đã ghi nhận";
  if (value.startsWith("backend:")) return "Dữ liệu đã ghi nhận trên máy chủ";
  return value;
};
const fmtDate = (v?: string) => qualityDateLabel(v, true) === "Chưa ghi" ? "Chưa ghi thời gian" : qualityDateLabel(v, true);
const toLocalInput = (v?: string) => { if (!v) return ""; const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
// Kho tri thức CDS: một danh sách chung cho tài liệu gốc (legacy) và bài
// giảng file; metadata đọc từ bản ghi/catalog và kết quả kiểm tra AI.
const knowledgeText = (...values: any[]) => {
  for (const value of values) {
    const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : String(value ?? "").trim();
    if (text) return text;
  }
  return "";
};
const knowledgeCount = (...values: any[]) => {
  for (const value of values) {
    const count = Number(value);
    if (value != null && value !== "" && Number.isFinite(count) && count >= 0) return Math.trunc(count);
  }
  return undefined;
};
const knowledgeMeta = (item: any, check?: DocumentAICheck | null) => {
  const meta = check?.metadata || {};
  return {
    source: knowledgeText(check?.source, meta.source, item?.source),
    versionLabel: knowledgeText(check?.versionLabel, meta.versionLabel, item?.versionLabel, item?.version),
    effectiveFrom: knowledgeText(check?.effectiveFrom, meta.effectiveFrom, item?.effectiveFrom, item?.validFrom),
    effectiveTo: knowledgeText(check?.effectiveTo, meta.effectiveTo, item?.effectiveTo, item?.validTo),
    effectiveLabel: knowledgeText(check?.effectiveLabel, meta.effectiveLabel, item?.effectiveLabel),
    unitName: knowledgeText(check?.unitName, meta.unitName, check?.unit, meta.unit, item?.unitName, item?.unit, item?.assignedUnitIds),
    audience: knowledgeText(check?.audience, meta.audience, check?.scope, meta.scope, item?.audience, item?.scope),
    chunkCount: knowledgeCount(check?.chunkCount, item?.chunkCount, item?.aiChunkCount),
    textChars: knowledgeCount(check?.textChars, item?.textChars, item?.aiIndexTextChars),
  };
};
const effectiveLabel = (meta: ReturnType<typeof knowledgeMeta>) => {
  if (meta.effectiveLabel) return meta.effectiveLabel;
  const from = meta.effectiveFrom ? formatViDate(meta.effectiveFrom) || meta.effectiveFrom : "";
  const to = meta.effectiveTo ? formatViDate(meta.effectiveTo) || meta.effectiveTo : "";
  return from && to ? `${from} – ${to}` : from ? `Từ ${from}` : to ? `Đến ${to}` : "Chưa ghi";
};
const titleFromFileName = (fileName: string) =>
  String(fileName || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
// Form Thêm bài giảng tối thiểu: file + tiêu đề/kế hoạch/mục tiêu/câu hỏi
// củng cố hiện ngay; phần còn lại thu gọn trong "Thông tin bổ sung".
const LESSON_ADVANCED_KEYS = ["source", "instructor", "versionLabel", "contentRef", "lessonsLearned",
  "effectiveFrom", "effectiveTo", "unitName", "audience"];
// Bản nháp form Thêm bài giảng của giáo viên: giữ qua reload trên cùng trình
// duyệt/tài khoản để không mất công nhập. Chỉ lưu trường biểu mẫu trong
// whitelist (không token/mật khẩu/File object), hết hạn 7 ngày, xóa khi lưu
// thành công hoặc giáo viên chủ động đóng biểu mẫu. File đã tải lên giữ
// metadata để lưu tiếp; file mới chọn chưa tải thì phải chọn lại sau reload
// (trình duyệt không cho lưu File), biểu mẫu nhắc rõ việc này.
const LESSON_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LESSON_DRAFT_KEYS = ["title","planId","source","instructor","versionLabel","objective","content","contentRef",
  "reviewQuestions","lessonsLearned","effectiveFrom","effectiveTo","unitName","audience",
  "fileId","fileName","fileMime","fileSize","fileExt","fileSha256","fileUploadedAt","fileUploadedBy","previousFiles",
  "aiIndexStatus","aiIndexLabel","aiIndexTextChars","aiChunkCount","aiIndexReadableRatio","aiIndexChecksum",
  "aiExtractorVersion","aiIndexedAt"];
const lessonDraftKey = (userId: any) => `cds_lesson_form_draft:${String(userId || "")}`;
const lessonDraftMeaningful = (form: any) =>
  ["title","planId","source","objective","content","contentRef","reviewQuestions","lessonsLearned","fileId"]
    .some(key => String(form?.[key] || "").trim());
function readLessonDraft(userId: any): { form: any; method: "upload"|"direct"; pendingFileName: string } | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(lessonDraftKey(userId));
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (draft?.v !== 1 || draft.userId !== String(userId)
      || !draft.savedAt || Date.now() - Number(draft.savedAt) > LESSON_DRAFT_TTL_MS
      || !draft.form || typeof draft.form !== "object") {
      localStorage.removeItem(lessonDraftKey(userId)); return null;
    }
    const form: any = {};
    for (const key of LESSON_DRAFT_KEYS)
      if (typeof draft.form[key] === "string" && draft.form[key]) form[key] = draft.form[key].slice(0, 60000);
    if (!lessonDraftMeaningful(form)) return null;
    return { form, method: draft.method === "direct" ? "direct" : "upload",
      pendingFileName: String(draft.pendingFileName || "").slice(0, 300) };
  } catch { return null; }
}
function writeLessonDraft(userId: any, form: any, method: string, pendingFileName: string) {
  if (!userId) return;
  try {
    if (!lessonDraftMeaningful(form)) { localStorage.removeItem(lessonDraftKey(userId)); return; }
    const clean: any = {};
    for (const key of LESSON_DRAFT_KEYS)
      if (typeof form?.[key] === "string" && form[key]) clean[key] = form[key].slice(0, 60000);
    const raw = JSON.stringify({ v: 1, userId: String(userId), savedAt: Date.now(),
      method: method === "direct" ? "direct" : "upload",
      pendingFileName: clean.fileId ? "" : String(pendingFileName || "").slice(0, 300), form: clean });
    if (raw.length <= 240000) localStorage.setItem(lessonDraftKey(userId), raw);
  } catch {}
}
function clearLessonDraft(userId: any) {
  try { if (userId) localStorage.removeItem(lessonDraftKey(userId)); } catch {}
}

export default function CdsV2Center({ currentUser, users = [], questions = [], topics = [], examAttempts = [], area, previewAsLearner = false, onNavigate }: { currentUser: any; users?: any[]; questions?: any[]; topics?: any[]; examAttempts?: any[]; area?: Area; previewAsLearner?: boolean; onNavigate?: (tab: string, arg?: any) => void }) {
  const manager = !previewAsLearner && ["admin", "leader", "political_officer", "instructor"].includes(String(currentUser?.role || "").toLowerCase());
  const effectiveArea: Area = area || (manager ? "admin-education" : "learner-learning");
  // Người học: bài giảng/học liệu đã phát hành nằm trong danh sách Học tập
  // chính (không lặp danh sách/biểu mẫu quản trị ở đây); mục này giữ buổi
  // học tập trung, câu hỏi tương tác, tình huống và nhiệm vụ của mình.
  const types = manager ? AREAS[effectiveArea].types
    : AREAS[effectiveArea].types.filter(t => !["lesson", "library"].includes(t));
  const [rows, setRows] = useState<any[]>([]);
  const [type, setType] = useState<RecType>(types[0]);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sessionsError, setSessionsError] = useState("");
  const [initialLessonDraft] = useState(() =>
    manager && types[0] === "lesson" ? readLessonDraft(currentUser?.id) : null);
  const [formOpen, setFormOpen] = useState(Boolean(initialLessonDraft));
  const [sessionForm, setSessionForm] = useState<any>({ title: "", topicId: "", startsAt: "", endsAt: "", place: "", instructorName: "", scope: "all", villageId: "", militiaCategory: "" });
  const [form, setForm] = useState<any>(() => initialLessonDraft?.form || {});
  const [editing, setEditing] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [interactiveAggregates, setInteractiveAggregates] = useState<Record<string, { status: "loading" | "ready" | "error"; data: any | null }>>({});
  const [opened, setOpened] = useState<any>(null);
  const [takeaway, setTakeaway] = useState("");
  const [scenarioChoice, setScenarioChoice] = useState("");
  const [scenarioRevealed, setScenarioRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [listPage, setListPage] = useState(1);
  const [sessionPage, setSessionPage] = useState(1);
  const [listSearch, setListSearch] = useState("");
  const [listStatusFilter, setListStatusFilter] = useState("all");
  const [makeupForm, setMakeupForm] = useState<any>({});
  const [lessonMethod, setLessonMethod] = useState<"upload"|"direct">(initialLessonDraft?.method || "upload");
  const [selectedLessonFile, setSelectedLessonFile] = useState<File|null>(null);
  const [fileStatus, setFileStatus] = useState(() => initialLessonDraft
    ? initialLessonDraft.form.fileId
      ? `Đã khôi phục bản nháp bài giảng chưa lưu${initialLessonDraft.form.aiIndexLabel ? ` · AI: ${initialLessonDraft.form.aiIndexLabel}` : ""}. Kiểm tra lại rồi lưu.`
      : `Đã khôi phục bản nháp bài giảng chưa lưu.${initialLessonDraft.pendingFileName ? ` File “${initialLessonDraft.pendingFileName}” chưa tải lên nên cần chọn lại file.` : ""}`
    : "");
  const [documentCheck, setDocumentCheck] = useState<DocumentAICheck|null>(() =>
    initialLessonDraft?.form.aiIndexStatus ? { fileId: initialLessonDraft.form.fileId, title: initialLessonDraft.form.title,
      sourceKind: "lesson", status: initialLessonDraft.form.aiIndexStatus,
      label: initialLessonDraft.form.aiIndexLabel || initialLessonDraft.form.aiIndexStatus, message: "",
      textChars: Number(initialLessonDraft.form.aiIndexTextChars || 0),
      chunkCount: knowledgeCount(initialLessonDraft.form.aiChunkCount),
      readableRatio: Number(initialLessonDraft.form.aiIndexReadableRatio || 0),
      checksum: initialLessonDraft.form.aiIndexChecksum || "",
      extractorVersion: initialLessonDraft.form.aiExtractorVersion || "",
      preview: "", indexedAt: initialLessonDraft.form.aiIndexedAt || "" } : null);
  const [documentText, setDocumentText] = useState("");
  const [lessonAdvancedOpen, setLessonAdvancedOpen] = useState(false);
  const autoLessonTitleRef = useRef("");
  const libraryAuditKey = `cds_document_library_audit:${currentUser?.id || ""}`;
  const [libraryAudit, setLibraryAudit] = useState<Record<string,DocumentAICheck>>(() => {
    try { return JSON.parse(localStorage.getItem(libraryAuditKey) || "{}"); } catch { return {}; }
  });
  const [libraryProgress, setLibraryProgress] = useState("");
  const mergeLibraryAudit = (items: DocumentAICheck[]) => {
    if (!items.length) return;
    setLibraryAudit(cur => { const next = { ...cur, ...Object.fromEntries(items.map(x => [x.fileId, x])) };
      try { localStorage.setItem(libraryAuditKey, JSON.stringify(next)); } catch {} return next; });
  };
  const [libraryBusy, setLibraryBusy] = useState(false);
  type LibraryUploadItem = { id:string; file:File; title:string; stage:"waiting"|"uploading"|"checking"|"saving"|"done"|"error";
    message:string; meta?:any; check?:DocumentAICheck; recordId?:string };
  const [libraryUploads, setLibraryUploads] = useState<LibraryUploadItem[]>([]);
  const [libraryDragOver, setLibraryDragOver] = useState(false);
  const libraryUploadBusyRef = useRef(false);
  const [queuedAnswers, setQueuedAnswers] = useState<any[]>(() => { try { return JSON.parse(localStorage.getItem(`cds_interactive_queue:${currentUser?.id || ""}`) || "[]"); } catch { return []; } });
  const businessLabel = (id: RecType) => BUSINESS[id].label;
  const businessTitle = (id: RecType) => BUSINESS[id].title;
  const biz = { ...BUSINESS[type], label: businessLabel(type), title: businessTitle(type) };

  const sessionGuard = () => `${currentUser?.id || ""}:${localStorage.getItem("app_auth_token") || ""}`;
  const loadSessions = async (guard = sessionGuard()) => {
    if (guard === sessionGuard()) setSessionsError("");
    try { const r:any = await militiaService.centralizedSessions(); if (guard !== sessionGuard()) return false; const items = r.items || r.sessions || [];
      const seen = new Set<string>(); setSessions(items.filter((x:any) => !seen.has(x.id) && seen.add(x.id))); setSessionsError(""); return true; }
    catch { if (guard === sessionGuard()) setSessionsError("Chưa tải được lịch học tập trung. Đây là lỗi tải, không phải chưa có buổi học."); return false; }
  };
  const load = async (silent = false): Promise<boolean> => {
    const guard = sessionGuard();
    if (!silent) { setLoading(true); setLoadError(""); }
    let ok = true;
    try { const records = await educationQualityService.loadRemoteRecords(); if (guard !== sessionGuard()) return false; setRows(dedupeRows(records)); setLoadError("");
      // INT-03: official aggregate from backend per launch; never derive
      // eligible/unanswered from the full session participant list.
      const promptIds = Array.from(new Set(records.filter((r:any) => r.type === "interactive" && r.payload?.kind === "prompt").map((r:any) => r.id)));
      // Stale is per prompt/source: reload clears that prompt's old error
      // and keeps its last confirmed aggregate visible while loading.
      if (guard === sessionGuard()) setInteractiveAggregates(previous => Object.fromEntries(promptIds.map(id => [id, { status: "loading" as const, data: previous[id]?.data || null }])));
      const entries = await Promise.all(promptIds.map(async (id:string) => {
        try {
          const data = mapInteractiveAggregate(await educationQualityService.interactiveAggregate(id));
          return [id, data ? { status: "ready" as const, data } : { status: "error" as const, data: null }] as const;
        } catch { return [id, { status: "error" as const, data: null }] as const; }
      }));
      if (guard === sessionGuard()) setInteractiveAggregates(previous => Object.fromEntries(entries.map(([id, next]) => [id,
        next.status === "ready" ? next : { status: "error" as const, data: previous[id]?.data || null }]))); }
    catch { ok = false; if (guard === sessionGuard() && !silent) setLoadError("Chưa tải được dữ liệu. Đây là lỗi tải, không phải mục trống; đồng chí thử tải lại."); }
    finally { if (!silent && guard === sessionGuard()) setLoading(false); }
    return (await loadSessions(guard)) && ok;
  };
  const loadRef = useRef(load); loadRef.current = load;
  const notifyChanged = () => window.dispatchEvent(new Event("cds:records-changed"));
  useEffect(() => { loadRef.current(); }, [currentUser?.id]);
  const resetDocumentFormState = () => { setDocumentCheck(null); setDocumentText(""); setSelectedLessonFile(null); setFileStatus(""); setLessonAdvancedOpen(false); autoLessonTitleRef.current = ""; };
  const mountedAreaRef = useRef(effectiveArea);
  useEffect(() => {
    // Lần mount đầu không reset: bản nháp giáo viên vừa khôi phục sau reload
    // phải giữ nguyên; chỉ reset khi thật sự chuyển khu vực.
    if (mountedAreaRef.current === effectiveArea) return;
    mountedAreaRef.current = effectiveArea;
    setType(types[0]); setEditing(null); setForm({}); setFormOpen(false); setOpened(null); setListPage(1); setSessionPage(1); setListSearch(""); setListStatusFilter("all"); resetDocumentFormState();
  }, [effectiveArea]);
  // Lưu nháp liên tục khi giáo viên đang thêm bài giảng mới (không lưu bản
  // đang sửa bản ghi đã có để tránh ghi đè dữ liệu cũ sau reload).
  useEffect(() => {
    if (!manager || type !== "lesson" || editing || !formOpen) return;
    writeLessonDraft(currentUser?.id, form, lessonMethod, selectedLessonFile?.name || "");
  }, [manager, type, editing, formOpen, form, lessonMethod, selectedLessonFile, currentUser?.id]);
  const closeFormDiscardingDraft = () => {
    if (type === "lesson" && !editing) clearLessonDraft(currentUser?.id);
    setEditing(null); setForm({}); setFormOpen(false); resetDocumentFormState();
  };
  useEffect(() => {
    if (!["interactive", "spaced_review"].includes(type)) return;
    const guard = sessionGuard();
    const poller = createPoller({ intervalMs: 3000, maxBackoffMs: 30000,
      shouldContinue: () => guard === sessionGuard() && document.visibilityState !== "hidden",
      task: () => loadRef.current(true) });
    poller.start();
    const on = () => { if (guard === sessionGuard()) void loadRef.current(true); };
    window.addEventListener("online", on);
    return () => { poller.stop(); window.removeEventListener("online", on); };
  }, [type, currentUser?.id]);

  const plans = rows.filter(r => r.type === "plan" && ["approved", "active"].includes(r.status));
  const lessons = rows.filter(r => r.type === "lesson");
  const visible = useMemo(() => rows.filter(r => {
    if (r.type !== type) return false;
    if (type === "interactive" && r.payload?.kind !== "prompt") return false;
    if (manager) return true;
    // Người học chỉ thấy nội dung đã phát hành/công bố và việc của chính mình.
    if (type === "library") return publishedLibrary([r]).length > 0;
    if (type === "scenario") return learnerVisibleScenarios([r]).length > 0;
    if (type === "lesson") return r.status === "published";
    if (type === "resolution_task" || type === "spaced_review") return !r.learnerId || r.learnerId === currentUser?.id;
    return true;
  }), [rows, type, manager, currentUser?.id]);
  const learnerName = (id?: string) => users.find(u => u.id === id)?.fullName || (id === currentUser?.id ? currentUser.fullName : "Người học");
  const planTitle = (id?: string) => plans.find(p => p.id === id)?.payload?.title || rows.find(r => r.id === id)?.payload?.title || "—";
  const sessionTitle = (id?: string) => { const found = sessions.find(t => t.id === id); return found ? resolveSessionTitle(found, { topics, rows }) : "Buổi học tập trung"; };

  const startCreate = () => {
    setEditing(null); setFormOpen(true); resetDocumentFormState();
    if (type === "lesson") {
      const draft = readLessonDraft(currentUser?.id);
      if (draft) {
        setLessonMethod(draft.method); setForm(draft.form);
        setFileStatus(draft.form.fileId
          ? `Đã khôi phục bản nháp bài giảng chưa lưu${draft.form.aiIndexLabel ? ` · AI: ${draft.form.aiIndexLabel}` : ""}. Kiểm tra lại rồi lưu.`
          : `Đã khôi phục bản nháp bài giảng chưa lưu.${draft.pendingFileName ? ` File “${draft.pendingFileName}” chưa tải lên nên cần chọn lại file.` : ""}`);
        if (draft.form.aiIndexStatus) setDocumentCheck({ fileId: draft.form.fileId, title: draft.form.title,
          sourceKind: "lesson", status: draft.form.aiIndexStatus,
          label: draft.form.aiIndexLabel || draft.form.aiIndexStatus, message: "",
          textChars: Number(draft.form.aiIndexTextChars || 0),
          chunkCount: knowledgeCount(draft.form.aiChunkCount),
          readableRatio: Number(draft.form.aiIndexReadableRatio || 0),
          checksum: draft.form.aiIndexChecksum || "", extractorVersion: draft.form.aiExtractorVersion || "",
          preview: "", indexedAt: draft.form.aiIndexedAt || "" });
        return;
      }
    }
    setLessonMethod(type === "lesson" ? "upload" : "direct");
    const now = new Date();
    setForm(type === "interactive" ? { launchId: educationQualityService.createId(type), phase: "pre", opensAt: toLocalInput(now.toISOString()), closesAt: toLocalInput(new Date(now.getTime() + 10 * 60000).toISOString()) }
      : type === "inspection" ? { kind: "inspection" }
      : type === "lesson" ? { instructor: currentUser?.fullName || "", unitName: knowledgeText(currentUser?.organizationName, currentUser?.unitName, currentUser?.unit, currentUser?.unitId), versionLabel: "Bản 1" }
      : type === "library" ? libraryDefaults() : {});
  };
  const startEdit = (r: any) => { setEditing(r); setForm({ ...r.payload }); setFormOpen(true); setSelectedLessonFile(null); setLessonAdvancedOpen(false); autoLessonTitleRef.current = "";
    setFileStatus(r.payload?.fileId ? `Đã lưu: ${r.payload.fileName} (${formatFileSize(r.payload.fileSize)})${r.payload?.aiIndexLabel ? ` · AI: ${r.payload.aiIndexLabel}` : ""}${knowledgeCount(r.payload?.aiChunkCount) != null ? ` · ${knowledgeCount(r.payload?.aiChunkCount)!.toLocaleString("vi-VN")} đoạn` : ""}` : "");
    setLessonMethod(r.payload?.contentMethod === "direct" ? "direct" : "upload");
    setDocumentCheck(r.payload?.aiIndexStatus ? { fileId:r.payload.fileId, title:r.payload.title, sourceKind:"lesson", status:r.payload.aiIndexStatus,
      label:r.payload.aiIndexLabel||r.payload.aiIndexStatus, message:"", textChars:Number(r.payload.aiIndexTextChars||0),
      chunkCount:knowledgeCount(r.payload.aiChunkCount),
      readableRatio:Number(r.payload.aiIndexReadableRatio||0), checksum:r.payload.aiIndexChecksum||"", extractorVersion:r.payload.aiExtractorVersion||"",
      preview:"", indexedAt:r.payload.aiIndexedAt||"",
      metadata:{ source:r.payload.source, versionLabel:r.payload.versionLabel, effectiveFrom:r.payload.effectiveFrom,
        effectiveTo:r.payload.effectiveTo, unitName:r.payload.unitName, audience:r.payload.audience } } : null); setDocumentText(""); };
  const payloadFromForm = () => {
    const payload = { ...form, ...(type === "lesson" ? { contentMethod: lessonMethod } : {}) };
    for (const f of biz.fields) if (f.kind === "datetime" && payload[f.key]) payload[f.key] = new Date(payload[f.key]).toISOString();
    if (type === "lesson") {
      // Chỉ lưu số đoạn/metadata khi thật sự có giá trị; trường trống không
      // ghi đè dữ liệu đã kiểm tra trước đó.
      if (knowledgeCount(payload.aiChunkCount) == null) delete payload.aiChunkCount;
      else payload.aiChunkCount = String(knowledgeCount(payload.aiChunkCount));
      for (const key of ["effectiveFrom", "effectiveTo", "unitName", "audience"])
        if (!String(payload[key] || "").trim()) delete payload[key];
      // Backend whitelist dùng knowledgeUnit/knowledgeAudience.
      if (payload.unitName) payload.knowledgeUnit = payload.unitName;
      if (payload.audience) payload.knowledgeAudience = payload.audience;
    }
    if (type === "interactive") payload.kind = "prompt";
    if (type === "register" && !payload.result) delete payload.result;
    if (type === "inspection" && payload.kind === "inspection") { delete payload.learnerId; delete payload.learnerName; }
    return payload;
  };

  const applyDocumentCheck = (check: DocumentAICheck) => {
    setDocumentCheck(check); setDocumentText(check.text || check.preview || "");
    const meta = knowledgeMeta({}, check);
    setForm((cur:any) => ({ ...cur, aiIndexStatus: check.status, aiIndexLabel: check.label,
      aiIndexTextChars: String(check.textChars), aiIndexReadableRatio: String(check.readableRatio),
      ...(meta.chunkCount != null ? { aiChunkCount: String(meta.chunkCount) } : {}),
      aiIndexChecksum: check.checksum, aiExtractorVersion: check.extractorVersion, aiIndexedAt: check.indexedAt,
      // Metadata hiệu lực/đơn vị/đối tượng từ máy chủ chỉ bổ sung khi giáo
      // viên chưa nhập; không ghi đè thông tin đã chốt trên biểu mẫu.
      ...(meta.effectiveFrom && !cur.effectiveFrom ? { effectiveFrom: meta.effectiveFrom } : {}),
      ...(meta.effectiveTo && !cur.effectiveTo ? { effectiveTo: meta.effectiveTo } : {}),
      ...(meta.unitName && !cur.unitName ? { unitName: meta.unitName } : {}),
      ...(meta.audience && !cur.audience ? { audience: meta.audience } : {}),
      ...(meta.source && !cur.source ? { source: meta.source } : {}),
      ...(meta.versionLabel && !cur.versionLabel ? { versionLabel: meta.versionLabel } : {}) }));
    setFileStatus(`AI: ${check.label}${meta.chunkCount != null ? ` · ${meta.chunkCount.toLocaleString("vi-VN")} đoạn` : ""} · ${check.textChars.toLocaleString("vi-VN")} ký tự${check.status !== "ready" && check.message ? ` · ${check.message}` : ""}`);
  };
  const checkCurrentDocument = async (mode: "check"|"reindex"|"text", payload:any = form) => {
    if (!payload.fileId) { setFileStatus("Chưa có file để kiểm tra AI."); return; }
    setBusy(true); setFileStatus(mode === "reindex" ? "Đang lập chỉ mục lại…" : "File lưu riêng tư, chưa chia sẻ công khai. Đang kiểm tra AI đọc tài liệu…");
    try {
      const input = { fileId: payload.fileId, fileName: payload.fileName, fileExt: payload.fileExt, fileSha256: payload.fileSha256,
        title: payload.title || payload.fileName, recordId: editing?.id || "", sourceKind: "lesson",
        source: payload.source, versionLabel: payload.versionLabel, effectiveFrom: payload.effectiveFrom,
        effectiveTo: payload.effectiveTo, unitName: payload.unitName, audience: payload.audience };
      const check = mode === "reindex" ? await documentLibraryService.reindex(input)
        : mode === "text" ? await documentLibraryService.text(input) : await documentLibraryService.check(input);
      applyDocumentCheck(check);
    } catch (e:any) { setFileStatus(e.message || "Chưa kiểm tra được AI đọc tài liệu."); }
    finally { setBusy(false); }
  };
  const libraryItems = useMemo(() => {
    const seen = new Set<string>(); const items:any[] = [];
    rows.filter((r:any)=>["lesson","library"].includes(r.type)&&r.payload?.fileId).forEach((r:any)=>{ if(seen.has(r.payload.fileId))return; seen.add(r.payload.fileId);
      const p = r.payload;
      items.push({ key:p.fileId, recordId:r.id, title:p.title||p.fileName, fileId:p.fileId,
        fileName:p.fileName, fileExt:p.fileExt, fileSha256:p.fileSha256, sourceKind:r.type,
        status:p.aiIndexStatus, label:p.aiIndexLabel, recordStatus:r.status,
        source:p.source, versionLabel:p.versionLabel, effectiveFrom:p.effectiveFrom, effectiveTo:p.effectiveTo,
        unitName:knowledgeText(p.unitName, p.knowledgeUnit, p.unit, r.unitName, r.unit), audience:knowledgeText(p.audience, p.knowledgeAudience, p.scope),
        aiChunkCount:knowledgeCount(p.aiChunkCount), aiIndexTextChars:knowledgeCount(p.aiIndexTextChars) }); });
    (topics||[]).filter((t:any)=>String(t.id||"").startsWith("cds_material_")).forEach((t:any)=>{
      const fileId=String(t.lessonFile?.fileId||t.id.replace(/^cds_material_/,"")); if(!fileId||seen.has(fileId))return; seen.add(fileId);
      items.push({ key:fileId, title:t.title||t.name||"Tài liệu học tập", fileId, fileName:t.lessonFile?.fileName||t.fileName||"", fileExt:t.lessonFile?.fileExt||t.fileExt||"pdf", sourceKind:"legacy",
        recordStatus:t.editorialStatus||t.status, source:t.source, versionLabel:t.versionLabel||t.version,
        effectiveFrom:t.effectiveFrom||t.validFrom, effectiveTo:t.effectiveTo||t.validTo, effectiveLabel:t.effectiveLabel,
        unitName:knowledgeText(t.unitName, t.unit, t.assignedUnitIds), audience:knowledgeText(t.audience, t.scope, t.category),
        aiChunkCount:knowledgeCount(t.aiChunkCount, t.chunkCount), aiIndexTextChars:knowledgeCount(t.aiIndexTextChars, t.textChars) }); });
    return items;
  }, [rows, topics]);
  const auditLibrary = async () => {
    // Snapshot toàn kho tại thời điểm bấm: bài giảng có file + catalog legacy.
    // Nút bị khóa khi dữ liệu bài giảng còn đang tải để không rà soát thiếu.
    const snapshot = [...libraryItems];
    setLibraryBusy(true); let done = 0; const failed: string[] = [];
    try {
      for (let i=0;i<snapshot.length;i+=5) {
        const batch = snapshot.slice(i,i+5);
        setLibraryProgress(`Đang rà soát ${Math.min(i+batch.length,snapshot.length)}/${snapshot.length} tài liệu…`);
        try {
          const result = await documentLibraryService.audit(batch);
          mergeLibraryAudit(result.items); done += result.items.length;
          const returned = new Set(result.items.map((x:any)=>x.fileId));
          for (const item of batch.filter((x:any)=>!returned.has(x.fileId))) {
            try { const one = await documentLibraryService.check(item); mergeLibraryAudit([one]); done += 1; }
            catch { failed.push(item.title); }
          }
        } catch {
          // Lô lỗi không làm mất tài liệu nào: thử lại từng file, gồm bài giảng.
          for (const item of batch) {
            try { const one = await documentLibraryService.check(item); mergeLibraryAudit([one]); done += 1; }
            catch { failed.push(item.title); }
          }
        }
      }
      setMsg(failed.length ? `Đã rà soát ${done}/${snapshot.length} tài liệu; chưa kiểm tra được: ${failed.join(", ")}. Trạng thái đã kiểm tra được lưu lại, bấm Rà soát toàn kho để thử tiếp.`
        : `Đã rà soát ${snapshot.length} tài liệu trong kho.`);
    } finally{ setLibraryBusy(false); setLibraryProgress(""); }
  };
  // Reload: khôi phục trạng thái từ chỉ mục bền vững phía máy chủ, không
  // chỉ dựa vào bộ nhớ phiên trình duyệt.
  useEffect(() => {
    if (!manager || effectiveArea !== "admin-education" || !["lesson","library"].includes(type) || !libraryItems.length) return;
    let alive = true;
    (async () => { for (let i=0;i<libraryItems.length;i+=5) {
      try { const r = await documentLibraryService.status(libraryItems.slice(i,i+5)); if (!alive) return; mergeLibraryAudit(r.items); } catch {}
    } })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manager, effectiveArea, type, libraryItems.map((x:any)=>x.fileId).join("|")]);
  const libraryItemAction = async (item:any, mode:"check"|"reindex"|"text") => {
    setLibraryBusy(true);
    try {
      const check = mode==="reindex" ? await documentLibraryService.reindex(item)
        : mode==="text" ? await documentLibraryService.text(item) : await documentLibraryService.check(item);
      mergeLibraryAudit([check]); setDocumentCheck(check); setDocumentText(check.text||check.preview||"");
    } catch(e:any){ setMsg(e.message||"Chưa kiểm tra được tài liệu."); }
    finally{ setLibraryBusy(false); }
  };

  const libraryDefaults = () => {
    const unitName = knowledgeText(currentUser?.organizationName, currentUser?.unitName, currentUser?.unit, currentUser?.unitId);
    return { source: unitName ? `Tài liệu của ${unitName}` : "Tài liệu học tập",
      scope: unitName ? `Người học thuộc ${unitName}` : "Người học trong đơn vị",
      versionLabel: "Bản 1", unitName, audience: "Người học trong đơn vị" };
  };
  const uniqueLibraryTitle = (base:string, taken:Set<string>) => {
    let title = base || "Tài liệu học tập"; let n = 2;
    while (taken.has(normKey(title))) title = `${base} (${n++})`;
    taken.add(normKey(title)); return title;
  };
  const processLibraryUploads = async (items:LibraryUploadItem[]) => {
    if (libraryUploadBusyRef.current || !items.length) return;
    libraryUploadBusyRef.current = true; setLibraryBusy(true);
    const patch = (id:string, next:Partial<LibraryUploadItem>) =>
      setLibraryUploads(cur => cur.map(x => x.id === id ? { ...x, ...next } : x));
    let done = 0; const failed:string[] = [];
    try {
      for (const item of items) {
        try {
          const validation = validateLessonFile(item.file);
          if (validation) throw new Error(validation);
          let meta = item.meta;
          if (!meta) {
            patch(item.id, { stage:"uploading", message:"Đang tải lên…" });
            meta = await lessonFileService.upload(item.file);
            patch(item.id, { meta });
          }
          let check = item.check;
          if (!check) {
            patch(item.id, { stage:"checking", meta, message:"Đã tải lên. Đang kiểm tra AI, chia đoạn và lập chỉ mục…" });
            const defaults = { ...libraryDefaults(), ...Object.fromEntries(
              ["source","scope","versionLabel","unitName","audience"].filter(k=>String(form[k]||"").trim()).map(k=>[k,form[k]])) };
            check = await documentLibraryService.check({ fileId:meta.fileId, fileName:meta.fileName,
              fileExt:meta.fileExt, fileSha256:meta.fileSha256, title:item.title,
              recordId:item.recordId || "", sourceKind:"library", source:defaults.source,
              versionLabel:defaults.versionLabel, unitName:defaults.unitName, audience:defaults.audience });
            patch(item.id, { check, meta });
          }
          if (!item.recordId) {
            patch(item.id, { stage:"saving", meta, check, message:"Đang lưu vào Thư viện để chờ duyệt…" });
            const defaults = { ...libraryDefaults(), ...Object.fromEntries(
              ["source","scope","versionLabel","unitName","audience"].filter(k=>String(form[k]||"").trim()).map(k=>[k,form[k]])) };
            const recordId = educationQualityService.createId("library");
            await educationQualityService.saveRecord("library" as any, { id:recordId, status:"draft",
              title:item.title, source:defaults.source, scope:defaults.scope,
              versionLabel:defaults.versionLabel, unitName:defaults.unitName, audience:defaults.audience,
              knowledgeUnit:defaults.unitName, knowledgeAudience:defaults.audience,
              content:"", contentRef:"", fileId:meta.fileId, fileName:meta.fileName,
              fileMime:meta.fileMime, fileSize:String(meta.fileSize), fileExt:meta.fileExt,
              fileSha256:meta.fileSha256 || check.checksum || "", fileUploadedAt:meta.uploadedAt,
              fileUploadedBy:meta.uploadedBy, aiIndexStatus:check.status, aiIndexLabel:check.label,
              aiIndexTextChars:String(check.textChars), aiChunkCount:String(check.chunkCount ?? 0),
              aiIndexReadableRatio:String(check.readableRatio), aiIndexChecksum:check.checksum,
              aiExtractorVersion:check.extractorVersion, aiIndexedAt:check.indexedAt });
            patch(item.id, { recordId });
            item.recordId = recordId;
          }
          mergeLibraryAudit([check]);
          patch(item.id, { stage:"done", meta, check,
            message:`Đã đưa vào Thư viện, chờ duyệt · AI: ${check.label}${check.chunkCount != null ? ` · ${check.chunkCount.toLocaleString("vi-VN")} đoạn` : ""} · ${check.textChars.toLocaleString("vi-VN")} ký tự` });
          done += 1;
        } catch (e:any) {
          failed.push(item.file.name);
          patch(item.id, { stage:"error", message:e?.message || "Chưa tải được tài liệu; hãy thử lại." });
        }
      }
      await load(); notifyChanged();
      setMsg(failed.length ? `Đã xử lý ${done}/${items.length} tài liệu; chưa xong: ${failed.join(", ")}. Bấm Thử lại ở từng file lỗi.`
        : `Đã đưa ${done} tài liệu vào Thư viện, chờ duyệt.`);
    } finally { libraryUploadBusyRef.current = false; setLibraryBusy(false); }
  };
  const addLibraryFiles = (files:FileList|File[]) => {
    const selected = Array.from(files || []).slice(0, 20);
    if (!selected.length) return;
    const taken = new Set(rows.filter(r=>["lesson","library"].includes(r.type)).map(r=>normKey(r.payload?.title)));
    libraryUploads.forEach(x=>taken.add(normKey(x.title)));
    const items:LibraryUploadItem[] = selected.map((file,i)=>({
      id:`${Date.now()}-${i}-${file.name}`, file,
      title:uniqueLibraryTitle(titleFromFileName(file.name), taken),
      stage:"waiting", message:"Chờ xử lý…" }));
    setLibraryUploads(cur=>[...items, ...cur].slice(0,50));
    void processLibraryUploads(items);
  };
  const uploadLessonFile = async () => {
    if (!selectedLessonFile) { setFileStatus("Chưa chọn file bài giảng."); return; }
    const error = validateLessonFile(selectedLessonFile);
    if (error) { setFileStatus(error); return; }
    setBusy(true); setDocumentCheck(null); setDocumentText("");
    setForm((cur:any)=>({ ...cur, aiIndexStatus:"", aiIndexLabel:"", aiIndexTextChars:"", aiChunkCount:"", aiIndexReadableRatio:"", aiIndexChecksum:"", aiExtractorVersion:"", aiIndexedAt:"" }));
    setFileStatus(`Đang tải ${selectedLessonFile.name} (${formatFileSize(selectedLessonFile.size)})…`);
    try {
      const meta = await lessonFileService.upload(selectedLessonFile);
      setForm((cur:any) => {
        const previous = cur.fileId && cur.fileId !== meta.fileId ? JSON.stringify([...(() => { try { return JSON.parse(cur.previousFiles || "[]"); } catch { return []; } })(), { fileId: cur.fileId, fileName: cur.fileName, fileSize: cur.fileSize, fileExt: cur.fileExt, fileMime: cur.fileMime, fileSha256: cur.fileSha256, replacedAt: new Date().toISOString() }]) : cur.previousFiles;
        const versionLabel = cur.fileId && cur.fileId !== meta.fileId
          ? (/^Bản\s+(\d+)$/.test(String(cur.versionLabel || "")) ? `Bản ${Number(String(cur.versionLabel).match(/\d+/)![0]) + 1}` : cur.versionLabel || "Bản 2")
          : cur.versionLabel || "Bản 1";
        const autoTitle = titleFromFileName(meta.fileName);
        return { ...cur, contentMethod: "upload",
          title: !cur.title || cur.title === autoLessonTitleRef.current ? autoTitle : cur.title,
          source: cur.source || meta.fileName,
          instructor: cur.instructor || currentUser?.fullName || "",
          unitName: cur.unitName || knowledgeText(currentUser?.organizationName, currentUser?.unitName, currentUser?.unit, currentUser?.unitId),
          fileId: meta.fileId, fileName: meta.fileName, fileMime: meta.fileMime, fileSize: String(meta.fileSize), fileExt: meta.fileExt, fileSha256: meta.fileSha256 || "", fileUploadedAt: meta.uploadedAt, fileUploadedBy: meta.uploadedBy, previousFiles: previous, versionLabel };
      });
      setFileStatus(`Đã tải ${meta.fileName} (lưu riêng tư, chưa chia sẻ công khai); đang kiểm tra/lập chỉ mục AI…`);
      const check = await documentLibraryService.check({ fileId: meta.fileId, fileName: meta.fileName, fileExt: meta.fileExt,
        fileSha256: meta.fileSha256, title: form.title || titleFromFileName(meta.fileName), recordId: editing?.id || "", sourceKind: "lesson",
        source: form.source || meta.fileName, versionLabel: form.versionLabel, effectiveFrom: form.effectiveFrom,
        effectiveTo: form.effectiveTo, unitName: form.unitName, audience: form.audience });
      applyDocumentCheck(check); setLessonAdvancedOpen(false);
    } catch (e:any) { setFileStatus(e.message || "Tải file thất bại; bài giảng chưa được ghi nhận có file."); }
    finally { setBusy(false); }
  };
  const openLessonFile = async (payload:any, download=false) => {
    try { if (download) await lessonFileService.save(payload.fileId, payload.fileName); else await lessonFileService.open(payload.fileId, payload.fileName); }
    catch (e:any) { setMsg(e.message || "Không mở được tài liệu bài giảng."); }
  };
  const save = async (status?: string) => {
    if (type === "register" && !editing && form.result) {
      setMsg("Khi tổng hợp vào sổ, kết quả lấy từ máy chủ theo kết quả gốc đã chọn, không nhập tay. Điều chỉnh thực hiện sau, kèm căn cứ."); return;
    }
    if (type === "register" && editing && form.result && form.result !== editing.payload?.result && !String(form.adjustmentBasis || "").trim()) {
      setMsg("Điều chỉnh kết quả thủ công bắt buộc ghi căn cứ quyết định."); return;
    }
    if (type === "inspection" && ["retest", "appeal"].includes(form.kind) && (!form.learnerId || !form.linkedRef)) {
      setMsg("Kiểm tra lại/phúc khảo phải chọn người học và liên kết kết quả/hồ sơ gốc từ danh sách máy chủ; hồ sơ giấy kèm theo không thay thế liên kết gốc."); return;
    }
    if (type === "inspection" && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(form.period || ""))) {
      setMsg("Chọn kỳ hồ sơ theo tháng."); return;
    }
    if (type === "inspection" && form.outcome && !String(form.decisionBasis || "").trim()) {
      setMsg("Kết luận xử lý phải ghi căn cứ quyết định; hồ sơ không tự thay đổi kết quả gốc."); return;
    }
    if (type === "plan" && form.startsAt && form.endsAt && new Date(form.endsAt) < new Date(form.startsAt)) { setMsg("Thời gian kế hoạch không hợp lệ: kết thúc phải sau hoặc bằng bắt đầu."); return; }
    if (type === "lesson") {
      if (lessonMethod === "upload" && !form.fileId) { setMsg("Hãy tải file bài giảng lên và chờ thông báo thành công trước khi lưu dự thảo."); return; }
      if (lessonMethod === "direct" && !String(form.content || "").trim() && !String(form.contentRef || "").trim()) { setMsg("Soạn nội dung trực tiếp hoặc nhập đường dẫn học liệu được phép."); return; }
      // Trường nâng cao thu gọn không dùng required ẩn của trình duyệt:
      // kiểm tra tại đây, mở mục bổ sung và nêu rõ trường còn thiếu.
      const missing = BUSINESS.lesson.fields.filter(f => f.required && !String(form[f.key] || "").trim());
      if (missing.length) {
        if (missing.some(f => LESSON_ADVANCED_KEYS.includes(f.key))) setLessonAdvancedOpen(true);
        setMsg(`Còn thiếu: ${missing.map(f => f.label).join(", ")}.`); return;
      }
      if (form.effectiveFrom && form.effectiveTo && form.effectiveTo < form.effectiveFrom) {
        setLessonAdvancedOpen(true); setMsg("Hiệu lực đến phải sau hoặc bằng hiệu lực từ."); return;
      }
    }
    if (busy) return;
    setBusy(true);
    try {
      const initialStatus = type === "interactive" ? "question" : type === "register" ? "open" : type === "inspection" ? "prepared" : type === "resolution_task" ? "assigned" : "draft";
      const record = editing
        ? { id: editing.id, version: editing.version, learnerId: editing.learnerId || form.learnerId, status: status || editing.status, ...payloadFromForm() }
        : { id: form.launchId || educationQualityService.createId(type), learnerId: type === "inspection" && form.kind === "inspection" ? undefined : form.learnerId, status: status || initialStatus, ...payloadFromForm() };
      await educationQualityService.saveRecord(type as any, record);
      setMsg(editing ? "Đã cập nhật và hiển thị ngay bên dưới." : "Đã tạo và hiển thị ngay bên dưới.");
      if (type === "lesson" && !editing) clearLessonDraft(currentUser?.id);
      setEditing(null); setForm({}); setFormOpen(false); resetDocumentFormState(); await load(); notifyChanged();
    } catch (e: any) { setMsg(e.message || "Không lưu được dữ liệu."); }
    finally { setBusy(false); }
  };
  const executeTransition = async (r: any, status: string, payload: any) => {
    try {
      await educationQualityService.saveRecord(r.type as any, { id: r.id, version: r.version, learnerId: r.learnerId, status, ...payload });
      setMsg("Đã chuyển trạng thái trên cùng bản ghi."); await load(); notifyChanged();
      setOpened((cur: any) => cur?.id === r.id ? { ...cur, status } : cur);
    } catch (e: any) { setMsg(e.message || "Không chuyển được trạng thái."); }
  };
  const transition = (r: any, status: string) => {
    const payload = { ...r.payload };
    if (((r.type === "lesson" && payload.contentMethod === "upload") || (r.type === "library" && payload.fileId))
      && status === "published"
      && !(["ready","partial"].includes(String(payload.aiIndexStatus||"")) && payload.aiIndexChecksum === payload.fileSha256 && payload.aiExtractorVersion)) {
      setMsg("Chưa phát hành được: tài liệu chưa đạt kiểm tra AI đọc được hoặc đã thay file sau kiểm tra. Hãy mở bài giảng, kiểm tra/lập chỉ mục lại rồi lưu trước khi phát hành."); return;
    }
    const recordName = r.type === "register"
      ? `Sổ đăng ký ${learnerName(payload.learnerId || r.learnerId)} kỳ ${payload.period ? formatViMonthLabel(payload.period) : "chưa ghi"}${registerUnitLabel(r) ? ` (${registerUnitLabel(r)})` : ""}`
      : r.type === "inspection"
        ? `${inspectionKind(payload.kind)} kỳ ${payload.period ? formatViMonthLabel(payload.period) : "chưa ghi"}`
        : String(payload.title || payload.questionText || payload.learnerName || BUSINESS[r.type as RecType]?.label || "bản ghi");
    if (r.type === "resolution_task" && status === "completed") {
      if (!String(payload.actionPlan || "").trim() || (!String(payload.evidence || "").trim() && !String(payload.evidenceRef || "").trim())) {
        setMsg("Chưa đủ minh chứng: cần kế hoạch hành động cá nhân và minh chứng thực hiện trước khi xác nhận."); return;
      }
      setPendingConfirm({
        title: `Xác nhận hoàn thành “${recordName}”?`,
        description: "Nhiệm vụ sẽ được xác nhận hoàn thành kèm kết luận rà soát minh chứng; để trống hoặc hủy bỏ sẽ không ghi dữ liệu.",
        confirmLabel: "Xác nhận hoàn thành",
        inputLabel: "Kết luận rà soát minh chứng (bắt buộc)",
        inputRequired: true,
        inputMultiline: true,
        inputInitialValue: String(payload.reviewNote || ""),
        onCancel: () => setMsg("Xác nhận hoàn thành phải ghi kết luận rà soát."),
        onConfirm: value => {
          const note = value?.trim();
          if (!note) { setMsg("Xác nhận hoàn thành phải ghi kết luận rà soát."); return; }
          void executeTransition(r, status, { ...payload, reviewNote: note });
        },
      });
      return;
    }
    if (r.type === "inspection" && status === "submitted" && !payload.linkedRef && !String(payload.dossierRef || "").trim() && !String(payload.evidenceRef || "").trim()) {
      setMsg("Trình hồ sơ phải có kết quả gốc đã liên kết hoặc hồ sơ/minh chứng kèm theo; hãy chỉnh sửa bổ sung trước."); return;
    }
    if (r.type === "inspection" && status === "closed") {
      const askBasis = (outcome: string) => {
        const existingBasis = String(payload.decisionBasis || "").trim();
        if (existingBasis) {
          setPendingConfirm({
            title: `Đóng hồ sơ “${recordName}”?`,
            description: `Hồ sơ sẽ được đóng với kết luận “${outcome}”, căn cứ “${existingBasis}”; việc đóng hồ sơ không tự thay đổi kết quả gốc. Hủy bỏ sẽ không ghi dữ liệu.`,
            confirmLabel: "Đóng hồ sơ",
            danger: true,
            onConfirm: () => void executeTransition(r, status, { ...payload, outcome, decisionBasis: existingBasis }),
          });
          return;
        }
        setPendingConfirm({
          title: `Đóng hồ sơ “${recordName}” — căn cứ quyết định`,
          description: "Hồ sơ sẽ được đóng kèm căn cứ quyết định; việc đóng hồ sơ không tự thay đổi kết quả gốc. Để trống hoặc hủy bỏ sẽ không ghi dữ liệu.",
          confirmLabel: "Đóng hồ sơ",
          danger: true,
          inputLabel: "Căn cứ quyết định xử lý (bắt buộc)",
          inputRequired: true,
          inputMultiline: true,
          onCancel: () => setMsg("Đóng hồ sơ phải ghi căn cứ quyết định."),
          onConfirm: value => {
            const decisionBasis = value?.trim();
            if (!decisionBasis) { setMsg("Đóng hồ sơ phải ghi căn cứ quyết định."); return; }
            void executeTransition(r, status, { ...payload, outcome, decisionBasis });
          },
        });
      };
      const existingOutcome = String(payload.outcome || "").trim();
      if (existingOutcome) { askBasis(existingOutcome); return; }
      setPendingConfirm({
        title: `Đóng hồ sơ “${recordName}” — kết luận xử lý`,
        description: "Kết luận xử lý không tự thay đổi kết quả gốc. Để trống hoặc hủy bỏ sẽ không ghi dữ liệu.",
        confirmLabel: "Tiếp tục",
        inputLabel: "Kết luận xử lý (bắt buộc, không tự thay đổi kết quả gốc)",
        inputRequired: true,
        inputMultiline: true,
        onCancel: () => setMsg("Đóng hồ sơ phải ghi kết luận xử lý."),
        onConfirm: value => {
          const outcome = value?.trim();
          if (!outcome) { setMsg("Đóng hồ sơ phải ghi kết luận xử lý."); return; }
          askBasis(outcome);
        },
      });
      return;
    }
    if (r.type === "lesson" && r.status === "submitted" && status === "draft") {
      setPendingConfirm({
        title: `Trả lại bài giảng “${recordName}” để bổ sung?`,
        description: "Bài giảng sẽ trở về trạng thái nháp kèm nhận xét bổ sung. Để trống hoặc hủy bỏ sẽ không ghi dữ liệu.",
        confirmLabel: "Trả lại bổ sung",
        inputLabel: "Nhận xét trả lại bài giảng để bổ sung (bắt buộc)",
        inputRequired: true,
        inputMultiline: true,
        onCancel: () => setMsg("Trả lại bài giảng phải ghi nhận xét để bổ sung."),
        onConfirm: value => {
          const note = value?.trim();
          if (!note) { setMsg("Trả lại bài giảng phải ghi nhận xét để bổ sung."); return; }
          void executeTransition(r, status, { ...payload, reviewNote: note });
        },
      });
      return;
    }
    const transitionLabel = BUSINESS[r.type as RecType]?.transitions.find(([from, to]) => from === r.status && to === status)?.[2] || statusVn(status);
    const consequence: Record<string, string> = {
      registered: "Kế hoạch sẽ được đăng ký làm căn cứ truy vết bài giảng, nhiệm vụ và buổi học.",
      approved: "Bản ghi sẽ được ghi nhận đã phê duyệt; chưa phát hành/công bố cho người học ở bước này.",
      active: "Kế hoạch sẽ chuyển sang đang thực hiện.",
      closed: r.type === "interactive" ? "Câu hỏi sẽ đóng nhận trả lời; người học không trả lời thêm được và kết quả tổng hợp được công bố." : "Bản ghi sẽ chuyển sang đã đóng.",
      submitted: r.type === "inspection" ? "Hồ sơ sẽ được trình để xử lý; việc trình hồ sơ không tự thay đổi kết quả gốc." : "Bản ghi sẽ được trình thông qua để cấp có thẩm quyền xem xét phê duyệt.",
      published: "Nội dung sẽ được phát hành; người học thuộc diện sẽ thấy và học được nội dung này.",
      retired: "Nội dung sẽ chuyển vào lưu trữ và không còn phát hành cho người học; bản ghi và lịch sử vẫn giữ nguyên.",
      locked: "Sổ của đơn vị/kỳ này sẽ bị khóa: chỉ đọc và xuất, không ghi thêm hoặc điều chỉnh được nữa. Đơn vị khác cùng kỳ không bị ảnh hưởng."
    };
    setPendingConfirm({
      title: `${transitionLabel} “${recordName}”?`,
      description: `${consequence[status] || `Bản ghi sẽ chuyển sang trạng thái ${statusVn(status)}.`} Hủy bỏ sẽ không ghi dữ liệu.`,
      confirmLabel: transitionLabel,
      danger: ["retired", "closed", "locked"].includes(status),
      onConfirm: () => void executeTransition(r, status, payload),
    });
  };
  const answer = async (r: any, choice: number) => {
    if (busy) return;
    if (previewAsLearner) { setMsg("Chế độ xem trước người học chỉ để xem; không ghi câu trả lời bằng tài khoản quản trị."); return; }
    setBusy(true);
    try {
      const res = type === "interactive" ? await educationQualityService.answerInteractive(r.id, choice) : await educationQualityService.answerSpacedReview(r.id, choice);
      setMsg(type === "interactive" && res.correct == null ? "Đã ghi nhận câu trả lời. Kết quả công bố sau khi đóng câu hỏi."
        : res.correct ? "Đã ghi nhận: trả lời đúng." : "Đã ghi nhận: chưa đúng." + (res.explanation ? " " + res.explanation : ""));
      await load();
    } catch (e: any) {
      if (type === "interactive" && !navigator.onLine) {
        // Offline: keep a clearly-marked device draft only. It is NOT an
        // official answer and is not counted until the backend accepts it.
        const queue = [...queuedAnswers.filter(q => q.promptId !== r.id), { promptId: r.id, choice, queuedAt: new Date().toISOString() }];
        setQueuedAnswers(queue);
        try { localStorage.setItem(`cds_interactive_queue:${currentUser?.id || ""}`, JSON.stringify(queue)); } catch {}
        setMsg("Đang mất mạng: câu trả lời đã lưu nháp trên thiết bị, chưa ghi nhận chính thức và chưa tính vào tổng hợp. Khi có mạng, bấm Gửi lại để hệ thống chấm.");
      } else setMsg(e.message || "Chưa ghi nhận được câu trả lời; vui lòng thử lại.");
    } finally { setBusy(false); }
  };
  const retryQueuedAnswers = async () => {
    if (busy || !queuedAnswers.length) return;
    setBusy(true);
    const remaining: any[] = [];
    for (const item of queuedAnswers) {
      try { await educationQualityService.answerInteractive(item.promptId, item.choice); }
      catch { remaining.push(item); }
    }
    setQueuedAnswers(remaining);
    try { localStorage.setItem(`cds_interactive_queue:${currentUser?.id || ""}`, JSON.stringify(remaining)); } catch {}
    setMsg(remaining.length ? `${remaining.length} câu trả lời nháp chưa gửi được (có thể đã đóng thời gian nhận); chưa tính vào tổng hợp.` : "Đã gửi lại và ghi nhận chính thức các câu trả lời nháp.");
    setBusy(false);
    await load();
  };

  const renderField = (f: Field, requiredOverride?: boolean) => {
    const required = requiredOverride ?? f.required;
    const value = f.kind === "datetime" ? toLocalInput(form[f.key]) : (form[f.key] || "");
    const set = (v: string) => setForm({ ...form, [f.key]: v });
    let control: React.ReactNode;
    if (f.kind === "textarea") control = <textarea className={inputCls} rows={3} value={value} required={required} placeholder={f.placeholder} onChange={e => set(e.target.value)} />;
    else if (f.kind === "plan") {
      const labels = uniqueDisplayLabels(plans.map(p => ({ label: p.payload?.title || "Kế hoạch chưa đặt tên", detail: [p.payload?.approver, p.payload?.audience, statusVn(p.status), fmtDate(p.payload?.startsAt)].filter(Boolean).join(" · ") })));
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}><option value="">Chọn kế hoạch đã phê duyệt</option>{plans.map((p, index) => <option key={p.id} value={p.id}>{labels[index]}</option>)}</select>;
    }
    else if (f.kind === "lesson") {
      const labels = uniqueDisplayLabels(lessons.map(p => ({ label: p.payload?.title || "Bài giảng chưa đặt tên", detail: [planTitle(p.payload?.planId), p.payload?.source, p.payload?.versionLabel, statusVn(p.status)].filter(Boolean).join(" · ") })));
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}><option value="">Chọn bài giảng</option>{lessons.map((p, index) => <option key={p.id} value={p.id}>{labels[index]}</option>)}</select>;
    }
    else if (f.kind === "learner" || f.kind === "partyLearner") {
      const options = dedupeUsersByAccount(users.filter(u => f.kind !== "partyLearner" || resolutionApplicable(u)));
      const labels = uniqueDisplayLabels(options.map(u => ({
        label: `${u.fullName || "Người học chưa ghi tên"}${u.unitName || u.organizationName ? ` — ${u.unitName || u.organizationName}` : ""}`,
        detail: [u.village, u.militiaCategory, u.position, u.unit].filter(Boolean).join(" · ")
      })));
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} disabled={type === "inspection" && form.kind === "inspection"} onChange={e => setForm({ ...form, [f.key]: e.target.value, ...(type === "inspection" ? { linkedRef: "" } : {}) })}><option value="">{type === "inspection" && form.kind === "inspection" ? "Phúc tra theo kỳ/đơn vị — không gắn người học" : "Chọn người học"}</option>{options.map((u, index) => <option key={u.id} value={u.id}>{labels[index]}</option>)}</select>;
    }
    else if (f.kind === "question") {
      const labels = uniqueDisplayLabels(questions.map(q => ({ label: q.questionText || q.question || q.title || "Câu hỏi chưa ghi nội dung", detail: [resolveTopicTitle(q, { topics }), q.category, q.bankStatus || q.status].filter(Boolean).join(" · ") })));
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}><option value="">Chọn câu hỏi từ ngân hàng</option>{questions.map((q, index) => <option key={q.id} value={q.id}>{labels[index]}</option>)}</select>;
    }
    else if (f.kind === "session") {
      const publishedSessions = sessions.filter(t => isCurrentInteractiveSession(t));
      const labels = uniqueDisplayLabels(publishedSessions.map(t => ({ label: `${resolveSessionTitle(t, { topics, rows })} · ${fmtDate(t.startsAt)}${t.place ? ` · ${t.place}` : ""}`, detail: [resolveTopicTitle(t, { topics, rows }), t.instructorName, sessionStatusLabel(t.status)].filter(Boolean).join(" · ") })));
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}><option value="">Chọn buổi học tập trung đã công bố</option>{publishedSessions.map((t, index) => <option key={t.id} value={t.id}>{labels[index]}</option>)}</select>;
    }
    else if (f.kind === "phase") control = <select className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}>{Object.entries(PHASE_VN).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
    else if (f.kind === "inspectionKind") control = <select className={inputCls} value={value} required={required} disabled={!!editing} onChange={e => setForm({ ...form, kind: e.target.value, linkedRef: "", ...(e.target.value === "inspection" ? { learnerId: "", learnerName: "" } : {}) })}><option value="retest">Kiểm tra lại</option><option value="appeal">Phúc khảo</option><option value="inspection">Phúc tra</option></select>;
    else if (f.kind === "sourceRef" || f.kind === "linkedRef") {
      const unitDossier = type === "inspection" && form.kind === "inspection";
      const attemptOpts = unitDossier ? [] : dedupeAttempts(examAttempts).filter(a => resolveAttemptKind(a) === "official"
        && ["submitted", "graded", "reviewed"].includes(String(a.status || ""))
        && a.gradedByBackend !== false && attemptScore(a) !== null
        && (!form.learnerId || a.userId === form.learnerId));
      const recordOpts = f.kind === "sourceRef" ? []
        : rows.filter(r => (unitDossier ? ["assessment", "recognition", "register", "plan"] : ["assessment", "recognition", "register"]).includes(r.type) && (unitDossier || !form.learnerId || r.learnerId === form.learnerId));
      const optionLabels = uniqueDisplayLabels([
        ...attemptOpts.map(a => ({ label: `${learnerName(a.userId)} · Kiểm tra chính thức · ${formatViScore(a.score)}${a.classification ? ` · ${a.classification}` : ""} · ${a.submittedAt ? fmtDate(a.submittedAt) : "chưa ghi thời điểm"}`, detail: a.examTitle || a.title || "" })),
        ...recordOpts.map(r => ({ label: `${r.learnerId ? `${learnerName(r.learnerId)} · ` : ""}${r.type === "register" ? "Sổ đăng ký kết quả" : r.type === "plan" ? "Kế hoạch" : "Hồ sơ đã ghi nhận"} · ${r.payload?.period ? `Kỳ ${formatViMonthLabel(r.payload.period)}` : "Kỳ chưa ghi"} · ${cleanUserFacingText(formatViMonthInText(r.payload?.result || r.payload?.title || r.payload?.evidence)) || statusVn(r.status)}`, detail: [registerUnitLabel(r), statusVn(r.status), fmtDate(r.updatedAt || r.createdAt)].filter(Boolean).join(" · ") }))
      ]);
      control = <select aria-label={`${f.label} — ${biz.label}`} className={inputCls} value={value} required={required} onChange={e => set(e.target.value)}>
        <option value="">{f.kind === "sourceRef" ? "Chọn kết quả kiểm tra chính thức đã ghi nhận" : "Chọn kết quả/hồ sơ gốc"}</option>
        {attemptOpts.map((a, index) => <option key={a.id} value={a.id}>{optionLabels[index]}</option>)}
        {recordOpts.map((r, index) => <option key={r.id} value={r.id}>{optionLabels[attemptOpts.length + index]}</option>)}
      </select>;
      if (!attemptOpts.length && !recordOpts.length) control = <><p className="mt-1 text-sm font-semibold text-amber-800">Chưa có kết quả chính thức đã ghi nhận cho người học đã chọn trong dữ liệu đã tải; không nhập mã/kết quả thủ công.</p>{control}</>;
    }
    else if (f.kind === "result") control = <select className={inputCls} value={value} onChange={e => set(e.target.value)}><option value="">Theo kết quả đã ghi nhận (không điều chỉnh)</option>{["Giỏi", "Khá", "Đạt", "Không đạt"].map(v => <option key={v} value={v}>{v}</option>)}</select>;
    else if (f.kind === "datetime") control = <ViDateTimeInput className={inputCls} value={value} required={required} onChange={set} />;
    else if (f.kind === "date") control = <ViDateInput className={inputCls} value={value} required={required} onChange={set} />;
    else if (f.kind === "month") control = <ViMonthInput className={inputCls} value={value} required={required} onChange={set} />;
    else control = <input type="text" className={inputCls} value={value} required={required} placeholder={f.placeholder} onChange={e => set(e.target.value)} />;
    return <label key={f.key} className="block text-sm font-semibold">{f.label}{required && <span aria-hidden="true" className="text-[var(--app-color-danger-text)]"> *</span>}{control}</label>;
  };

  const recordSummary = (r: any) => {
    const p = r.payload || {};
    if (type === "plan") return `${fmtDate(p.startsAt)} – ${fmtDate(p.endsAt)} · Đối tượng: ${p.audience || "—"} · Phê duyệt: ${p.approver || "—"}`;
    if (type === "lesson") return `Kế hoạch: ${planTitle(p.planId)} · Nguồn: ${p.source || "—"} · Giảng dạy: ${p.instructor || "—"}${p.fileName ? ` · File: ${p.fileName} (${formatFileSize(p.fileSize)})` : ""}${r.status === "draft" && p.reviewNote ? ` · Nhận xét trả lại: ${p.reviewNote}` : ""}`;
    if (type === "library") return `Nguồn: ${p.source || "—"} · Phạm vi: ${p.scope || "—"}`;
    if (type === "scenario") return `Chủ đề: ${p.topic || "—"} · ${p.context || ""}`;
    if (type === "register") {
      let aggregate: any = null; try { aggregate = JSON.parse(p.aggregate || "null"); } catch { /* sổ cũ chưa có tổng hợp */ }
      let adjustments: any[] = []; try { adjustments = JSON.parse(p.adjustmentHistory || "[]"); } catch { /* lịch sử cũ */ }
      return `${registerUnitLabel(r) ? `${registerUnitLabel(r)} · ` : ""}Kỳ ${p.period ? formatViMonthLabel(p.period) : "—"} · ${learnerName(p.learnerId || r.learnerId)} · Kết quả: ${p.result || "Chưa có kết quả đã ghi nhận"} · Nguồn: ${registerSourceLabel(p.source)}${aggregate ? ` · Tổng hợp ${aggregate.count} kết quả${aggregate.averageScore != null ? `, điểm bình quân ${formatViScore(aggregate.averageScore)}` : ""}` : ""}${adjustments.length ? ` · Đã điều chỉnh ${adjustments.length} lần (gần nhất: ${formatViScore(adjustments[adjustments.length - 1].from, 0)} → ${formatViScore(adjustments[adjustments.length - 1].to, 0)}, căn cứ: ${adjustments[adjustments.length - 1].basis})` : ""}${r.status === "locked" ? " · Đã khóa kỳ" : ""}`;
    }
    if (type === "inspection") {
      let history: any[] = []; try { history = JSON.parse(p.history || "[]"); } catch { /* hồ sơ cũ */ }
      return `${inspectionKind(p.kind)}${p.learnerId || r.learnerId ? ` · ${learnerName(p.learnerId || r.learnerId)}` : ""} · Kỳ ${p.period ? formatViMonthLabel(p.period) : "—"} · Căn cứ: ${p.basis || "—"} · Liên kết gốc: ${p.linkedResult ? `${p.linkedResult} (${p.linkedPeriod || p.period ? formatViMonthLabel(p.linkedPeriod || p.period) : ""})` : p.linkedRef || p.dossierRef ? "đã liên kết hồ sơ gốc" : "chưa liên kết"}${p.outcome ? ` · Kết luận: ${p.outcome} (căn cứ: ${p.decisionBasis || "—"})` : " · Chưa có kết luận xử lý"} · Lịch sử ${history.length} bước · Không tự thay đổi kết quả gốc`;
    }
    if (type === "resolution_task") return `${learnerName(p.learnerId || r.learnerId)} · Căn cứ: ${p.basis || "—"} · Kế hoạch: ${planTitle(p.planId)} · Hạn: ${formatViDate(p.dueDate) || "—"} · Kế hoạch hành động: ${p.actionPlan ? "đã có" : "chưa có"} · Minh chứng: ${p.evidence || p.evidenceRef ? "đã nộp" : "chưa nộp"}${p.reviewNote ? ` · Rà soát: ${p.reviewNote}` : ""}`;
    return p.source || p.basis || "";
  };

  const answerRows = (type === "interactive" || type === "spaced_review")
    ? visible.filter(r => type === "spaced_review" ? r.status !== "completed" && Date.parse(r.payload?.dueAt || "") <= Date.now() : true)
        // One card per launch: retries/legacy rows sharing a launchId must
        // not render the same question twice.
        .filter((r, i, arr) => arr.findIndex(x => (x.payload?.launchId || x.id) === (r.payload?.launchId || r.id)) === i)
    : [];
  const answerLabels = uniqueDisplayLabels(answerRows.map(r => ({
    label: r.payload?.questionText || r.payload?.title || (type === "interactive" ? "Câu hỏi trong buổi học" : "Câu hỏi ôn tập"),
    detail: [type === "interactive" ? sessionTitle(r.payload?.sessionId) : "", PHASE_VN[r.payload?.phase] || "", fmtDate(r.payload?.closesAt || r.payload?.dueAt)].filter(Boolean).join(" · ")
  })));
  // A prompt is current only while its centralized session is published
  // and its scheduled end has not passed. A past published session is
  // history even if nobody recorded the completed transition. Once
  // sessions have loaded successfully, prompts whose session ended, was
  // cancelled, or no longer exists are history — never presented as a live
  // class question. While loading / on session-load error the scope is
  // unverified, so prompts are not reclassified as history on a guess.
  const currentInteractiveSessionIds = new Set(sessions.filter((x: any) => isCurrentInteractiveSession(x)).map((x: any) => x.id));
  const interactiveScopeKnown = type !== "interactive" || (!loading && !sessionsError);
  const isHistoricalInteractive = (r: any) => type === "interactive" && interactiveScopeKnown
    && !currentInteractiveSessionIds.has(r.payload?.sessionId);
  const currentAnswerRows = answerRows.filter(r => !isHistoricalInteractive(r));
  const historicalAnswerRows = answerRows.filter(r => isHistoricalInteractive(r));
  const renderAnswerCards = (rowsToRender: any[], historical = false) => (
    <div className="space-y-2">
      {rowsToRender.map(r => {
        const answerIndex = answerRows.indexOf(r);
        let opts: string[] = []; try { opts = JSON.parse(r.payload?.optionsJson || "[]"); } catch { /* backend prompt without options */ }
        // Unique answers only: earliest answer per learner counts, legacy
        // duplicate rows for the same learner/launch never inflate totals.
        const seenLearner = new Set<string>();
        const answers = rows.filter(x => x.payload?.kind === "answer" && x.payload?.promptId === r.id)
          .sort((a, b) => String(a.payload?.answeredAt || a.createdAt || "").localeCompare(String(b.payload?.answeredAt || b.createdAt || "")))
          .filter(x => { const k = String(x.learnerId || x.id); return !seenLearner.has(k) && seenLearner.add(k); });
        const aggState = type === "interactive" ? interactiveAggregates[r.id] : undefined;
        const agg = aggState?.data || null;
        const myAnswer = answers.find(x => x.learnerId === currentUser.id);
        const mine = Boolean(myAnswer);
        const nowMs = Date.now();
        const notYetOpen = type === "interactive" && Number.isFinite(Date.parse(r.payload?.opensAt || "")) && Date.parse(r.payload.opensAt) > nowMs;
        const closed = type === "interactive" && (r.status === "closed" || (Number.isFinite(Date.parse(r.payload?.closesAt || "")) && Date.parse(r.payload.closesAt) <= nowMs));
        const open = !historical && (type !== "interactive" || (!closed && !notYetOpen));
        // Single derived state label: never "đang nhận" once closed/not yet
        // open, and never for a historical prompt with no current session.
        const stateLabel = historical ? "Lịch sử — không còn phiên hiện tại"
          : type !== "interactive" ? "Đến hạn ôn" : closed ? "Đã đóng nhận trả lời" : notYetOpen ? `Chưa mở (mở lúc ${fmtDate(r.payload?.opensAt)})` : "Đang nhận trả lời";
        const myCorrectKnown = myAnswer && ["true", "false", true, false].includes(myAnswer.payload?.correct);
        const showAggregate = type === "interactive" && manager;
        return <article key={r.id} aria-label={`${biz.label}: ${answerLabels[answerIndex]}`} className="rounded-[10px] border bg-white p-4">
          <strong className="break-words [overflow-wrap:anywhere]">{answerLabels[answerIndex]}</strong>
          <p className="text-sm">{type === "interactive" ? `${sessionTitle(r.payload?.sessionId)} · ${PHASE_VN[r.payload?.phase] || ""} · Nhận trả lời tới ${fmtDate(r.payload?.closesAt)}` : `Đến hạn ôn: ${fmtDate(r.payload?.dueAt)}`}</p>
          <p className="mt-1 text-sm font-semibold">Trạng thái: {stateLabel}{mine ? " · Đồng chí đã trả lời" : type === "interactive" && open ? " · Đồng chí chưa trả lời" : ""}</p>
          {historical && <p className="mt-1 text-sm font-semibold">Câu hỏi lịch sử của buổi đã kết thúc hoặc không còn phiên hiện tại; chỉ xem lại, không phải câu hỏi đang mở.</p>}
          <div className="mt-2 flex flex-wrap gap-2">{opts.map((o, i) => <button type="button" key={i} disabled={mine || !open || busy} onClick={() => answer(r, i)} aria-pressed={mine && Number(myAnswer.payload?.choice) === i} className={`${btnCls} border disabled:opacity-50 ${mine && Number(myAnswer.payload?.choice) === i ? "bg-[var(--app-color-brand-primary)] text-white" : ""}`}>{optionLabelVn(o)}{mine && Number(myAnswer.payload?.choice) === i ? " (đã chọn)" : ""}</button>)}</div>
          {mine && <p className="mt-2 text-sm font-semibold">{type === "interactive" && !closed ? "Đã tham gia và ghi nhận câu trả lời; kết quả công bố sau khi đóng câu hỏi."
            : myCorrectKnown ? `Đã tham gia và ghi nhận kết quả: ${myAnswer.payload.correct === "true" || myAnswer.payload.correct === true ? "trả lời đúng" : "trả lời chưa đúng"}.`
            : "Đã tham gia và ghi nhận kết quả."} Không trả lời lại để tránh ghi trùng.</p>}
          {!mine && closed && <p className="mt-2 text-sm font-semibold">Câu hỏi đã đóng; đồng chí chưa trả lời câu này.</p>}
          {manager && type === "interactive" && open && !historical && <button type="button" aria-label={`Đóng câu hỏi: ${answerLabels[answerIndex]}`} disabled={busy} onClick={() => transition(r, "closed")} className={`${btnCls} border bg-white mt-2 disabled:opacity-50`}>Đóng câu hỏi</button>}
          {showAggregate && (
            <div className="mt-3 rounded-lg bg-[var(--app-color-surface-soft)] p-3 text-sm" role="region" aria-label={`Tổng hợp ẩn danh: ${answerLabels[answerIndex]}`}>
              <p className="font-bold">Tổng hợp ẩn danh{closed ? "" : " (đang nhận trả lời; đúng/sai công bố sau khi đóng)"}</p>
              {agg ? <>
              <p>Quân số đăng ký: {agg.registered ?? "chưa xác định"} · Đủ điều kiện trả lời: {agg.eligible ?? "chưa xác định"} · Đã trả lời: {agg.answered ?? "chưa xác định"} · Chưa trả lời: {agg.unanswered ?? "chưa xác định"}</p>
              <p>Tỷ lệ tham gia tương tác: {agg.participationRate == null ? "chưa xác định" : formatViPercent(agg.participationRate * 100, 1)}</p>
              {agg.revealed
                ? <p>Trả lời đúng: {agg.correct ?? "—"}/{agg.answered ?? "—"}{agg.correctRate == null ? " (chưa có trả lời)" : ` (${formatViPercent(agg.correctRate * 100, 1)})`}{agg.answered > 0 && (agg.correctRate ?? 1) < 0.7 ? " · Cần giảng lại nội dung này" : ""}</p>
                : <p>Chưa công bố số trả lời đúng khi câu hỏi còn mở.</p>}
              <ul className="mt-1 list-disc pl-5">
                {opts.map((o, i) => { const n = agg.byChoice[String(i)]; return <li key={i}>{optionLabelVn(o)}: {n == null ? "chưa công bố" : `${n} lượt${agg.answered ? ` (${formatViPercent(n / agg.answered * 100, 1)} số đã trả lời)` : ""}`}</li>; })}
              </ul>{aggState?.status === "loading" && <p role="status">Đang cập nhật tổng hợp; số liệu đã tải trước đó vẫn hiển thị.</p>}
              {aggState?.status === "error" && <p role="alert">Chưa cập nhật được tổng hợp của câu hỏi này; đang hiển thị bản đã tải trước đó. <button type="button" onClick={() => void load()} className={`${btnCls} border bg-white ml-2`}>Tải lại tổng hợp</button></p>}</>
              : aggState?.status === "loading" || !aggState ? <p role="status">Đang tải tổng hợp chính thức của câu hỏi này…</p>
              : <p role="alert">Chưa tải được tổng hợp chính thức của câu hỏi này từ máy chủ; không tự tính từ danh sách tham dự. <button type="button" onClick={() => void load()} className={`${btnCls} border bg-white ml-2`}>Tải lại tổng hợp</button></p>}
            </div>
          )}
        </article>;
      })}
    </div>
  );
  const answerCards = (type === "interactive" || type === "spaced_review") && (
    <div className="space-y-3">
      {currentAnswerRows.length > 0 && renderAnswerCards(currentAnswerRows)}
      {type === "interactive" && interactiveScopeKnown && !currentAnswerRows.length && historicalAnswerRows.length > 0 && (
        <p className="rounded-[10px] border bg-white p-4 text-center font-semibold">Chưa có câu hỏi của phiên học hiện tại.</p>
      )}
      {historicalAnswerRows.length > 0 && (
        <details className="rounded-[10px] border bg-white">
          <summary aria-label={`Câu hỏi lịch sử lớp tương tác (${historicalAnswerRows.length} câu)`} className="flex min-h-11 cursor-pointer items-center px-4 py-3 font-extrabold">
            Câu hỏi lịch sử ({historicalAnswerRows.length}) — buổi đã kết thúc/không còn phiên hiện tại
          </summary>
          <div className="space-y-2 border-t border-[var(--app-color-divider)] p-3">{renderAnswerCards(historicalAnswerRows, true)}</div>
        </details>
      )}
    </div>
  );

  // Attendance/centralized sessions belong to the interactive-class tab only;
  // repeating the block on Bài giảng/Thư viện/Tình huống tabs was the live defect.
  const showCentralized = (effectiveArea === "admin-education" || effectiveArea === "learner-learning") && type === "interactive";
  const visibleSessions = sessions.filter((x: any) => manager || ["published", "completed"].includes(x.status))
    .slice().sort((a: any, b: any) => Number(isHistoricalCentralizedSession(a)) - Number(isHistoricalCentralizedSession(b))
      || String(isHistoricalCentralizedSession(a) ? b.startsAt || "" : a.startsAt || "").localeCompare(String(isHistoricalCentralizedSession(a) ? a.startsAt || "" : b.startsAt || "")));
  const sessionView = pageView(visibleSessions, sessionPage, 10);
  const sessionTopicTitle = (x: any) => resolveTopicTitle(x, { topics, rows });
  const sessionDisplayTitle = (x: any) => resolveSessionTitle(x, { topics, rows });
  const sessionLabels = uniqueDisplayLabels(sessionView.rows.map((x: any) => ({
    label: sessionDisplayTitle(x),
    detail: [sessionTopicTitle(x), fmtDate(x.startsAt), x.place, x.instructorName, centralizedSessionHistoryLabel(x) || sessionStatusLabel(x.status)].filter(Boolean).join(" · ")
  })));
  const sessionTopicOptions = [
    ...topics.map((t: any) => ({ value: t.id, label: t.title || "Chuyên đề chưa đặt tên", detail: [t.category, t.versionLabel || t.version, t.estimatedMinutes ? `${t.estimatedMinutes} phút` : ""].filter(Boolean).join(" · ") })),
    ...lessons.filter((l: any) => l.status === "published").map((l: any) => ({ value: l.id, label: `${l.payload?.title || "Bài giảng chưa đặt tên"} (bài giảng đã phát hành)`, detail: [planTitle(l.payload?.planId), l.payload?.source, l.payload?.versionLabel].filter(Boolean).join(" · ") }))
  ];
  const sessionTopicLabels = uniqueDisplayLabels(sessionTopicOptions);
  const centralizedSection = showCentralized && (
    <section className="rounded-[10px] border bg-white p-4" aria-label={`Học tập trung — ${AREAS[effectiveArea].heading}`}>
      <h3 className="text-lg font-extrabold">Học tập trung</h3>
      
      {sessionsError && <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm font-semibold" role="alert">{sessionsError} <button type="button" onClick={() => void loadSessions()} className={`${btnCls} border bg-white ml-2`}>Tải lại</button></div>}
      {manager && (
        <details className="mt-3"><summary aria-label={`Tạo buổi học — ${AREAS[effectiveArea].heading}`} className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Tạo buổi học</summary>
        <form className="mt-3 grid gap-3 md:grid-cols-2" onSubmit={async e => { e.preventDefault();
          try { const chosenLesson = lessons.find((l: any) => l.id === sessionForm.topicId && l.status === "published"); await militiaService.createCentralizedSession({ ...sessionForm, lessonId: chosenLesson?.id, planId: chosenLesson?.payload?.planId, startsAt: new Date(sessionForm.startsAt).toISOString(), endsAt: new Date(sessionForm.endsAt).toISOString() });
            setMsg("Đã tạo buổi học ở trạng thái đang soạn thảo và hiển thị ngay bên dưới.");
            setSessionForm({ title: "", topicId: "", lessonVersion: "", startsAt: "", endsAt: "", place: "", instructorName: "", scope: "all", villageId: "", militiaCategory: "" });
            await loadSessions(); }
          catch { setMsg("Chưa tạo được buổi học; kiểm tra chuyên đề, thời gian và phạm vi."); } }}>
          <label className="block text-sm font-semibold">Tên buổi học *<input required className={inputCls} value={sessionForm.title} onChange={e => setSessionForm({ ...sessionForm, title: e.target.value })} /></label>
          <label className="block text-sm font-semibold">Chuyên đề / bài giảng đã phát hành *
            <select aria-label="Chuyên đề hoặc bài giảng đã phát hành cho buổi học" required className={inputCls} value={sessionForm.topicId} onChange={e => { const l = lessons.find((x: any) => (x.payload?.topicId || x.id) === e.target.value); setSessionForm({ ...sessionForm, topicId: e.target.value, lessonVersion: l?.payload?.versionLabel || "" }); }}>
              <option value="">Chọn chuyên đề</option>
              {sessionTopicOptions.map((option, index) => <option key={`${option.value}-${index}`} value={option.value}>{sessionTopicLabels[index]}</option>)}
            </select></label>
          <label className="block text-sm font-semibold">Bắt đầu *<ViDateTimeInput required className={inputCls} value={sessionForm.startsAt} onChange={v => setSessionForm({ ...sessionForm, startsAt: v })} /></label>
          <label className="block text-sm font-semibold">Kết thúc *<ViDateTimeInput required className={inputCls} value={sessionForm.endsAt} onChange={v => setSessionForm({ ...sessionForm, endsAt: v })} /></label>
          <label className="block text-sm font-semibold">Địa điểm *<input required className={inputCls} value={sessionForm.place} onChange={e => setSessionForm({ ...sessionForm, place: e.target.value })} /></label>
          <label className="block text-sm font-semibold">Người giảng *<input required className={inputCls} value={sessionForm.instructorName} onChange={e => setSessionForm({ ...sessionForm, instructorName: e.target.value })} /></label>
          <label className="block text-sm font-semibold">Phạm vi
            <select aria-label="Phạm vi buổi học tập trung" className={inputCls} value={sessionForm.scope} onChange={e => setSessionForm({ ...sessionForm, scope: e.target.value })}>
              <option value="all">Tất cả lực lượng</option><option value="village">Theo thôn/bản</option><option value="category">Theo đối tượng</option>
            </select></label>
          {sessionForm.scope !== "all" && <label className="block text-sm font-semibold">{sessionForm.scope === "village" ? "Thôn/bản" : "Đối tượng"}
            <input className={inputCls} value={sessionForm.scope === "village" ? sessionForm.villageId : sessionForm.militiaCategory}
              onChange={e => setSessionForm(sessionForm.scope === "village" ? { ...sessionForm, villageId: e.target.value } : { ...sessionForm, militiaCategory: e.target.value })} /></label>}
          <div className="md:col-span-2"><button type="submit" className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>Lưu buổi học</button></div>
        </form></details>
      )}
      <div className="mt-4 space-y-3">
        {sessionView.rows.map((x: any, sessionIndex: number) => { const historicalSession = isHistoricalCentralizedSession(x); const historyLabel = centralizedSessionHistoryLabel(x); return (
          <article key={x.id} aria-label={`Buổi học tập trung: ${sessionLabels[sessionIndex]}`} className="rounded-lg border p-3 text-sm">
            <strong className="break-words [overflow-wrap:anywhere]">{sessionLabels[sessionIndex]}</strong>
            <p>{sessionTopicTitle(x)} · {fmtDate(x.startsAt)} · {x.place || "Địa điểm chưa ghi"} · {x.instructorName || "Người giảng chưa ghi"}</p>
            <p>Trạng thái: {historyLabel || sessionStatusLabel(x.status)}{historicalSession && x.status === "published" ? " · Bản ghi gốc: Đã phát hành" : ""}{manager && Array.isArray(x.participants) ? ` · Tham dự: ${x.participants.length}` : ""}{x.myParticipant ? ` · Của tôi: ${attendanceStatusLabel(x.myParticipant.attendanceStatus)} / ${completionStatusLabel(x.myParticipant.completionStatus)}` : ""}</p>
            {historicalSession && <p className="mt-1 font-semibold">Buổi học lịch sử chỉ để xem lại; không kết thúc, hủy, đăng ký, điểm danh hoặc giao học bù trên bản ghi này.</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {manager && !historicalSession && x.status === "draft" && <button type="button" className={btnSecondaryCls} onClick={() => setPendingConfirm({ title: `Phê duyệt buổi học “${sessionDisplayTitle(x)}”?`, description: "Buổi học sẽ chuyển sang đã phê duyệt; người học vẫn chưa thấy buổi này cho đến khi được công bố. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Phê duyệt", onConfirm: () => void (async () => { await militiaService.transitionCentralizedSession(x.id, "approved", x.version); await loadSessions(); })() })}>Phê duyệt</button>}
              {manager && !historicalSession && x.status === "approved" && <button type="button" className={btnSecondaryCls} onClick={() => setPendingConfirm({ title: `Công bố buổi học “${sessionDisplayTitle(x)}”?`, description: "Buổi học sẽ được công bố; người học thuộc diện sẽ thấy lịch buổi học và xác nhận tham dự được. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Công bố", onConfirm: () => void (async () => { await militiaService.transitionCentralizedSession(x.id, "published", x.version); await loadSessions(); })() })}>Công bố</button>}
              {!manager && !historicalSession && x.status === "published" && x.myParticipant && x.myParticipant.registrationStatus !== "registered" && <button type="button" className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`} onClick={async () => { if (previewAsLearner) { setMsg("Chế độ xem trước người học chỉ để xem; không đăng ký tham dự bằng tài khoản quản trị."); return; } await militiaService.registerCentralizedSession(x.id); await loadSessions(); }}>Xác nhận tham dự</button>}
              {manager && !historicalSession && x.status === "published" && <button type="button" className={btnDangerCls} onClick={() => setPendingConfirm({ title: `Kết thúc buổi học “${sessionDisplayTitle(x)}”?`, description: "Buổi học sẽ chuyển sang đã kết thúc; không điểm danh trực tiếp trên buổi này nữa, lịch sử điểm danh và học bù vẫn giữ nguyên. Hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Kết thúc buổi", danger: true, onConfirm: () => void (async () => { await militiaService.transitionCentralizedSession(x.id, "completed", x.version); await loadSessions(); })() })}>Kết thúc buổi</button>}
              {manager && !historicalSession && ["draft", "approved", "published"].includes(x.status) && <button type="button" className={btnDangerCls} onClick={() => setPendingConfirm({ title: `Hủy buổi học “${sessionDisplayTitle(x)}”?`, description: "Buổi học sẽ bị hủy; lịch sử buổi học được giữ nguyên. Để trống hoặc hủy bỏ sẽ không ghi dữ liệu.", confirmLabel: "Hủy buổi học", danger: true, inputLabel: "Lý do hủy buổi học (bắt buộc, lịch sử được giữ nguyên)", inputRequired: true, inputMultiline: true, onConfirm: value => { const reason = value?.trim(); if (!reason) return; void (async () => { await militiaService.transitionCentralizedSession(x.id, "cancelled", x.version, reason); await loadSessions(); })(); } })}>Hủy buổi</button>}
            </div>
            {manager && x.participants?.map((pt: any) => (
              <div key={pt.id || pt.userId} className="mt-2 flex flex-wrap items-center gap-2">
                <span>{pt.learnerName || "Người học"}: {attendanceStatusLabel(pt.attendanceStatus)} / {completionStatusLabel(pt.completionStatus)}</span>
                {!historicalSession && ["present", "absent", "excused"].map(a => <button key={a} type="button" disabled={busy || pt.attendanceStatus === a || x.status !== "published" || pt.completionStatus === "completed"} className={`${btnCls} border bg-white disabled:opacity-50`} onClick={async () => {
                  if (busy || pt.attendanceStatus === a) return;
                  setBusy(true);
                  try { await militiaService.attendanceCentralizedSession(x.id, pt.userId, a, pt.version); setMsg(`Đã điểm danh ${pt.learnerName || "người học"}: ${attendanceStatusLabel(a)}.`); await loadSessions(); }
                  catch (e: any) { setMsg(e.message || "Chưa điểm danh được; tải lại danh sách rồi thử lại để tránh ghi trùng."); await loadSessions(); }
                  finally { setBusy(false); }
                }}>{attendanceStatusLabel(a)}</button>)}
                {!historicalSession && ["absent", "excused"].includes(pt.attendanceStatus) && pt.completionStatus !== "completed" && !pt.makeupAssignmentId && ["published", "completed"].includes(x.status) && (() => { const k = `${x.id}:${pt.userId}`; const mf = makeupForm[k] || {}; return (
                  <span className="flex flex-wrap items-center gap-2">
                    <input aria-label={`Lý do học bù cho ${pt.learnerName || "người học"} — ${sessionLabels[sessionIndex]}`} placeholder="Lý do học bù *" className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white p-2 text-base font-normal sm:w-56 sm:text-sm" value={mf.reason || ""} onChange={e => setMakeupForm({ ...makeupForm, [k]: { ...mf, reason: e.target.value } })} />
                    <ViDateTimeInput aria-label={`Hạn học bù cho ${pt.learnerName || "người học"} — ${sessionLabels[sessionIndex]}`} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white p-2 text-base font-normal sm:w-56 sm:text-sm" value={mf.deadline || ""} onChange={v => setMakeupForm({ ...makeupForm, [k]: { ...mf, deadline: v } })} />
                    <button type="button" disabled={busy || !mf.reason?.trim() || !mf.deadline} className={`${btnCls} border bg-white disabled:opacity-50`} onClick={async () => { setBusy(true); try { await militiaService.makeupCentralizedSession(x.id, pt.userId, mf.reason.trim(), new Date(mf.deadline).toISOString(), x.lessonVersion || undefined); setMsg(`Đã giao học bù cho ${pt.learnerName || "người học"}.`); await loadSessions(); } catch (e: any) { setMsg(e.message || "Chưa giao được học bù."); } finally { setBusy(false); } }}>Giao học bù</button>
                  </span>); })()}
                {pt.makeupAssignmentId && <span className="font-semibold">Học bù: {pt.makeupReason || "đã giao"}{pt.makeupDeadline ? ` · hạn ${fmtDate(pt.makeupDeadline)}` : ""}{pt.lessonVersion ? ` · bài giảng ${pt.lessonVersion}` : ""}</span>}
              </div>
            ))}
          </article>
        ); })}
        {!loading && !sessionsError && !visibleSessions.length && <p className="rounded-lg bg-[var(--app-color-surface-soft)] p-4 text-center font-semibold">{manager ? "Chưa có buổi học tập trung nào." : "Chưa có buổi học tập trung đã công bố."}</p>}
      </div>
      <div className="mt-3"><PaginationControls {...sessionView} label="buổi học tập trung" onPageChange={setSessionPage} /></div>
      {manager && visibleSessions.length > 0 && (() => {
        const currentPromptIds = new Set(currentAnswerRows.map((r: any) => r.id));
        const agg = interactivePhaseAggregate(rows.filter((r: any) => r.type !== "interactive"
          || (r.payload?.kind === "prompt" ? currentPromptIds.has(r.id) : currentPromptIds.has(r.payload?.promptId))));
        // Same standard as report/backend: actual sessions only (draft/
        // approved/cancelled personnel excluded), denominator is the unique
        // roster minus excused — never present/checked, which would hide
        // pending roster members and inflate the rate.
        const participants = visibleSessions.flatMap((x: any) => (Array.isArray(x.participants) ? x.participants : []).map((pt: any) => ({ ...pt, sessionId: x.id })));
        const report = sessionReport(visibleSessions, participants);
        const actualBySession = report.bySession.filter((x: any) => !x.excludedFromStats);
        return (
          <div className="mt-4 rounded-lg bg-[var(--app-color-surface-soft)] p-3 text-sm" role="region" aria-label={`Khai thác kết quả học tập trung — ${AREAS[effectiveArea].heading}`}>
            <h4 className="font-extrabold">Khai thác kết quả buổi học</h4>
            <p className="mt-1">Điểm danh buổi thực tế: {report.attendanceDenominator ? `${report.present}/${report.attendanceDenominator} có mặt (${formatViPercent(report.attendanceRate, 1)})` : "Chưa có mẫu số điểm danh"} · danh sách {report.participants} · vắng {report.absent} · có phép {report.excused} · chưa điểm danh {report.pending}</p>
            <p className="mt-1">Học bù: {report.makeupCompleted}/{report.makeupRequired} đã hoàn thành{report.makeupRate == null ? " (chưa có trường hợp phải học bù)" : ` (${formatViPercent(report.makeupRate, 1)})`} · đã giao {report.makeupAssigned} · còn chờ {report.makeupPending}</p>
            {actualBySession.length > 0 && (
              <ul className="mt-1 list-disc pl-5" aria-label={`Học bù theo buổi — ${AREAS[effectiveArea].heading}`}>
                {actualBySession.map((x: any) => <li key={x.sessionId}>{(() => { const s = visibleSessions.find((v: any) => v.id === x.sessionId); return s ? sessionDisplayTitle(s) : "Buổi học"; })()}: điểm danh {x.present}/{x.attendanceDenominator}{x.attendanceRate == null ? "" : ` (${formatViPercent(x.attendanceRate, 1)})`} · học bù {x.makeupCompleted}/{x.makeupRequired}{x.makeupRate == null ? "" : ` (${formatViPercent(x.makeupRate, 1)})`} · đã giao {x.makeupAssigned} · còn chờ {x.makeupPending}</li>)}
              </ul>
            )}
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {agg.phases.map(phase => (
                <div key={phase.phase} className="rounded-lg border bg-white p-2">
                  <strong>{PHASE_VN[phase.phase]}</strong>
                  <p>{phase.correctRate != null ? `${phase.correct}/${phase.revealedAnswers} trả lời đúng (${formatViPercent(phase.correctRate, 1)})` : phase.answers ? `${phase.answers} trả lời, chờ đóng để công bố kết quả` : "Chưa có trả lời"} · {phase.prompts} câu hỏi</p>
                </div>
              ))}
            </div>
            {agg.gain !== null && <p className="mt-2">Thay đổi đúng đầu buổi → cuối buổi: {agg.gain >= 0 ? "+" : ""}{agg.gain} điểm phần trăm (chỉ so sánh khi cùng cách phát câu hỏi).</p>}
            {agg.reteach.length > 0 && (
              <div className="mt-2">
                <p className="font-bold">Nội dung cần giảng lại (dưới 70% trả lời đúng):</p>
                <ul className="list-disc pl-5">
                  {agg.reteach.map(item => <li key={item.promptId}>{item.questionText} — {item.correct}/{item.answers} đúng ({item.correctRate}%), {PHASE_VN[item.phase] || "trong buổi"}</li>)}
                </ul>
              </div>
            )}
          </div>
        );
      })()}
    </section>
  );

  const listRows = visible.filter(r => !["spaced_review", "interactive"].includes(type));
  // Lock scope is unit+period: a locked Phòng HC-KT period must not hide
  // edits on an open Ban CHQS xã Yên Thế row of the same period.
  const learnerUnitOf = (r: any) => { const u = (users || []).find((x: any) => String(x.id) === String(r.learnerId || r.payload?.learnerId || "")); return u?.organizationName || u?.unit || u?.unitId || ""; };
  const lockedUnitPeriods = lockedRegisterUnitPeriods(rows, learnerUnitOf);
  const lockedLabels = lockedRegisterLabels(rows, learnerUnitOf);
  const PAGE_SIZE = 20;
  // Tổ chức giáo dục dùng cùng nhịp phân trang/tìm-lọc 10 bản ghi/trang
  // như Kế hoạch (bài giảng 18 bản ghi không còn dồn một trang dài).
  const pageSize = ["admin-plan", "admin-education"].includes(effectiveArea) ? 10 : PAGE_SIZE;
  const planListTools = ["admin-plan", "admin-education"].includes(effectiveArea) && manager;
  // Thư viện quản trị: MỘT danh sách chung duy nhất — tài liệu có file
  // (bài giảng/thư viện/tài liệu gốc, kèm trạng thái AI) hợp nhất với bản
  // ghi Thư viện chưa có file; bản ghi Thư viện gắn vào đúng tài liệu để
  // giữ duyệt/phát hành/chỉnh sửa trên cùng một dòng, không còn danh sách
  // Kho tri thức riêng + danh sách bản ghi riêng trùng nhau.
  const unifiedLibrary = manager && effectiveArea === "admin-education" && type === "library";
  const unifiedLibraryItems = !unifiedLibrary ? [] : [
    ...libraryItems.map((item: any) => ({ ...item,
      record: rows.find((r: any) => r.type === "library" && r.payload?.fileId === item.fileId) || null })),
    ...visible.filter((r: any) => !r.payload?.fileId)
      .map((r: any) => ({ key: `record:${r.id}`, title: r.payload?.title || "Tài liệu chưa đặt tên",
        fileId: "", sourceKind: "library", recordStatus: r.status, record: r }))
  ];
  const filteredUnifiedLibrary = unifiedLibraryItems.filter((item: any) => {
    if (listStatusFilter !== "all" && String(item.recordStatus || "") !== listStatusFilter) return false;
    const query = normKey(listSearch);
    if (!query) return true;
    const haystack = normKey([item.title, item.fileName, statusVn(item.recordStatus),
      libraryAudit[item.fileId]?.label || item.label].filter(Boolean).join(" "));
    return query.split(" ").every(word => haystack.includes(word));
  });
  const unifiedPageCount = Math.max(1, Math.ceil(filteredUnifiedLibrary.length / pageSize));
  const unifiedSafePage = Math.min(listPage, unifiedPageCount);
  const pagedUnifiedLibrary = filteredUnifiedLibrary.slice((unifiedSafePage - 1) * pageSize, unifiedSafePage * pageSize);
  const pagedUnifiedLabels = uniqueDisplayLabels(pagedUnifiedLibrary.map((item: any) => ({
    label: item.title || "Tài liệu chưa đặt tên",
    detail: [item.sourceKind === "lesson" ? "Bài giảng" : item.sourceKind === "legacy" ? "Tài liệu gốc" : "Thư viện",
      item.recordStatus ? statusVn(item.recordStatus) : ""].filter(Boolean).join(" · ")
  })));
  const listStatusOptions = Array.from(new Set(
    (unifiedLibrary ? unifiedLibraryItems.map((item: any) => String(item.recordStatus || ""))
      : listRows.map(r => String(r.status || ""))))).filter(Boolean);
  const filteredRows = !planListTools ? listRows : listRows.filter(r => {
    if (listStatusFilter !== "all" && String(r.status || "") !== listStatusFilter) return false;
    const query = normKey(listSearch);
    if (!query) return true;
    const p = r.payload || {};
    const haystack = normKey([p.title, p.questionText, p.basis, p.audience, p.approver, p.source, p.instructor, p.topic, p.period, p.result,
      learnerName(p.learnerId || r.learnerId), statusVn(r.status), recordSummary(r)].filter(Boolean).join(" "));
    return query.split(" ").every(word => haystack.includes(word));
  });
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(listPage, pageCount);
  const pagedRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const recordBaseTitle = (r: any) => type === "register"
    ? `Sổ đăng ký ${learnerName(r.payload?.learnerId || r.learnerId)}${r.payload?.period ? ` kỳ ${formatViMonthLabel(r.payload.period)}` : " kỳ chưa ghi"}${registerUnitLabel(r) ? ` (${registerUnitLabel(r)})` : ""}`
    : r.payload?.title || r.payload?.questionText || `${biz.label} chưa đặt tên`;
  const pagedRecordLabels = uniqueDisplayLabels(pagedRows.map(r => ({
    label: recordBaseTitle(r),
    detail: [statusVn(r.status), cleanUserFacingText(formatViMonthInText(recordSummary(r))), fmtDate(r.updatedAt || r.createdAt)].filter(Boolean).join(" · ")
  })));
  const listStatusLabels = uniqueDisplayLabels(listStatusOptions.map(status => ({ label: statusVn(status) })));
  return (
    <section className="mx-auto w-full min-w-0 max-w-6xl space-y-3 px-0 py-1 sm:px-2" aria-label={`Nghiệp vụ ${AREAS[effectiveArea].heading}`}>
      {/* No sr-only heading here: the page h1 plus this section's aria-label
          already name the area; a hidden duplicate polluted heading
          navigation. The visible business title below is the h2. */}
      <nav className="flex flex-wrap gap-2" aria-label={`Chọn nghiệp vụ ${AREAS[effectiveArea].heading}`}>{types.map(id => <button type="button" key={id} onClick={() => { setType(id); setEditing(null); setForm({}); setFormOpen(false); setOpened(null); setListPage(1); setSessionPage(1); setListSearch(""); setListStatusFilter("all"); resetDocumentFormState(); }} aria-label={`Mục ${businessLabel(id)} trong ${AREAS[effectiveArea].heading}`} aria-pressed={type === id} className={`${btnCls} ${type === id ? "app-tab-selected font-extrabold" : "border bg-white"}`}>{businessLabel(id)}</button>)}</nav>
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">{msg}</p>}
      {loading && rows.length === 0 && <p role="status" className="rounded-lg bg-[var(--app-color-surface-soft)] p-3 text-sm font-semibold">Đang tải dữ liệu…</p>}
      {!loading && loadError && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">{loadError} <button type="button" onClick={() => void load()} className={`${btnCls} border bg-white ml-2`}>Tải lại</button></div>}
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-extrabold">{biz.title}</h2></div>
        {manager && biz.createLabel && !formOpen && <button type="button" onClick={startCreate} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>{biz.createLabel}</button>}</div>
      {manager && formOpen && biz.fields.length > 0 && (
        <form aria-label={`Biểu mẫu ${biz.label}`} className="grid gap-3 rounded-[10px] border bg-white p-4 md:grid-cols-2" onSubmit={e => { e.preventDefault(); if (!(type === "library" && !editing)) save(); }} onKeyDown={e => { if (e.key === "Escape" && !busy) closeFormDiscardingDraft(); }}>
          {editing && <p className="font-bold md:col-span-2">Chỉnh sửa: {recordBaseTitle(editing)}</p>}
          {type === "lesson" && (
            <fieldset className="rounded-lg border p-3 md:col-span-2">
              <legend className="px-1 text-sm font-extrabold">Phương thức thêm bài giảng</legend>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setLessonMethod("upload")} aria-pressed={lessonMethod === "upload"} className={`${btnCls} ${lessonMethod === "upload" ? "app-tab-selected font-extrabold" : "border bg-white"}`}>Tải bài giảng có sẵn</button>
                <button type="button" onClick={() => setLessonMethod("direct")} aria-pressed={lessonMethod === "direct"} className={`${btnCls} ${lessonMethod === "direct" ? "app-tab-selected font-extrabold" : "border bg-white"}`}>Soạn nội dung trực tiếp</button>
              </div>
              {lessonMethod === "upload" ? (
                <div className="mt-3 space-y-2">
                  <label className="block text-sm font-semibold">File Word, PDF hoặc PowerPoint (tối đa 10 MB)
                    <input type="file" accept={LESSON_FILE_ACCEPT} className={inputCls} onChange={e => { const f = e.target.files?.[0] || null; setSelectedLessonFile(f); setDocumentCheck(null); setDocumentText("");
                      if (f) { const autoTitle = titleFromFileName(f.name);
                        setForm((cur:any) => ({ ...cur,
                          title: !cur.title || cur.title === autoLessonTitleRef.current ? autoTitle : cur.title,
                          source: cur.source || f.name, versionLabel: cur.versionLabel || "Bản 1",
                          instructor: cur.instructor || currentUser?.fullName || "",
                          unitName: cur.unitName || knowledgeText(currentUser?.organizationName, currentUser?.unitName, currentUser?.unit, currentUser?.unitId) }));
                        autoLessonTitleRef.current = autoTitle; }
                      setFileStatus(f ? `${f.name} · ${formatFileSize(f.size)} · Chưa tải lên` : ""); }} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || !selectedLessonFile} onClick={() => void uploadLessonFile()} className={`${btnSecondaryCls} disabled:opacity-50`}>{form.fileId ? "Thay thế file" : "Tải file lên"}</button>
                    {form.fileId && <button type="button" onClick={() => void openLessonFile(form)} className={`${btnCls} border bg-white`}>Xem trước / mở kiểm tra</button>}
                    {form.fileId && <button type="button" onClick={() => void openLessonFile(form, true)} className={`${btnCls} border bg-white`}>Tải xuống kiểm tra</button>}
                    {form.fileId && <button type="button" disabled={busy} onClick={() => void checkCurrentDocument("reindex")} className={`${btnCls} border bg-white disabled:opacity-50`}>Kiểm tra lại</button>}
                    {form.fileId && <button type="button" disabled={busy} onClick={() => void checkCurrentDocument("text")} className={`${btnCls} border bg-white disabled:opacity-50`}>Xem nội dung AI đọc</button>}
                  </div>
                  {fileStatus && <p role="status" className="rounded-lg bg-amber-50 p-2 text-sm font-semibold">{fileStatus}</p>}
                  {documentCheck && documentText && <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Nội dung AI đọc được</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-[var(--app-color-surface-soft)] p-3 text-sm">{documentText}</pre></details>}
                  
                </div>
              ) : null}
            </fieldset>
          )}
          {type === "lesson" ? <>
            {biz.fields.filter(f => !LESSON_ADVANCED_KEYS.includes(f.key) && (lessonMethod === "direct" || f.key !== "content")).map(f => renderField(f))}
            <details className="rounded-lg border p-3 md:col-span-2" open={lessonAdvancedOpen}
              onToggle={e => setLessonAdvancedOpen(e.currentTarget.open)}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-extrabold">Thông tin bổ sung</summary>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {biz.fields.filter(f => LESSON_ADVANCED_KEYS.includes(f.key) || (lessonMethod !== "direct" && f.key === "content"))
                  .map(f => renderField(f, lessonAdvancedOpen ? undefined : false))}
              </div>
            </details>
          </> : type === "library" ? <>
            {!editing && (
              <div className="md:col-span-2">
                <label
                  onDragOver={e=>{e.preventDefault();setLibraryDragOver(true);}}
                  onDragLeave={()=>setLibraryDragOver(false)}
                  onDrop={e=>{e.preventDefault();setLibraryDragOver(false);addLibraryFiles(e.dataTransfer.files);}}
                  className={`flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border-2 border-dashed p-6 text-center ${libraryDragOver ? "border-[var(--app-color-brand-primary)] bg-[var(--app-color-surface-soft)]" : "border-[var(--app-color-border-strong)] bg-white"}`}>
                  <span className="text-base font-extrabold">Kéo thả tài liệu vào đây hoặc bấm để chọn file</span>
                  <span className="text-sm font-semibold text-[var(--app-color-text-muted)]">Word, PDF hoặc PowerPoint · chọn nhiều file cùng lúc · tối đa 10 MB/file</span>
                  <span className="text-sm">Tự kiểm tra AI và lập chỉ mục.</span>
                  <input type="file" multiple accept={LESSON_FILE_ACCEPT} className="sr-only"
                    aria-label="Chọn tài liệu Word PDF PowerPoint để tải lên Thư viện"
                    onChange={e=>{addLibraryFiles(e.target.files || []);e.currentTarget.value="";}} />
                </label>
                {libraryUploads.length > 0 && (
                  <div className="mt-3 grid gap-2" aria-label="Tiến độ tải tài liệu">
                    {libraryUploads.map(item=>(
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                        <div className="min-w-0 flex-1 basis-64">
                          <p className="break-words font-bold">{item.title}</p>
                          <p className="text-sm">{item.file.name} · {formatFileSize(item.file.size)}</p>
                          <p role="status" className="text-sm font-semibold">{item.message}</p>
                        </div>
                        {item.stage === "error" && <button type="button" disabled={libraryBusy}
                          onClick={()=>void processLibraryUploads([item])}
                          className={`${btnSecondaryCls} disabled:opacity-50`}>Thử lại</button>}
                      </div>))}
                  </div>)}
              </div>)}
            {editing?.payload?.fileId && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold md:col-span-2">
              File: {editing.payload.fileName} · {formatFileSize(editing.payload.fileSize)}
              {editing.payload.aiIndexLabel ? ` · AI: ${editing.payload.aiIndexLabel}` : ""}
              {knowledgeCount(editing.payload.aiChunkCount) != null ? ` · ${knowledgeCount(editing.payload.aiChunkCount)!.toLocaleString("vi-VN")} đoạn` : ""}
            </p>}
            <details className="rounded-lg border p-3 md:col-span-2" open={Boolean(editing)}>
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-extrabold">
                {editing ? "Thông tin tài liệu" : "Thông tin mặc định (không bắt buộc)"}
              </summary>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                {biz.fields.map(f => renderField(f))}
              </div>
            </details>
          </> : biz.fields.map(f => renderField(f))}
          <div className="flex flex-wrap gap-2 md:col-span-2">
            {!(type === "library" && !editing) && <button type="submit" disabled={busy} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white disabled:opacity-50`}>{busy ? "Đang lưu…" : editing ? "Lưu thay đổi" : biz.createLabel}</button>}
            <button type="button" onClick={closeFormDiscardingDraft} className={`${btnCls} border bg-white`}>Đóng biểu mẫu</button>
          </div>
        </form>
      )}

      {unifiedLibrary && (
        <section aria-label="Danh sách Thư viện" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">{unifiedLibraryItems.length} tài liệu · Đạt {unifiedLibraryItems.filter((x:any)=>(libraryAudit[x.fileId]?.status||x.status)==="ready").length} · Đọc một phần {unifiedLibraryItems.filter((x:any)=>(libraryAudit[x.fileId]?.status||x.status)==="partial").length} · Cần OCR {unifiedLibraryItems.filter((x:any)=>(libraryAudit[x.fileId]?.status||x.status)==="ocr_required").length} · Không đọc được {unifiedLibraryItems.filter((x:any)=>(libraryAudit[x.fileId]?.status||x.status)==="unreadable").length} · Chưa kiểm tra {unifiedLibraryItems.filter((x:any)=>!["ready","partial","ocr_required","unreadable"].includes(libraryAudit[x.fileId]?.status||x.status)).length}</p>
            <button type="button" disabled={libraryBusy||loading||!libraryItems.length} onClick={() => void auditLibrary()} className={`${btnSecondaryCls} disabled:opacity-50`}>{libraryBusy ? (libraryProgress || "Đang rà soát…") : loading ? "Đang tải kho…" : "Rà soát toàn kho"}</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end" role="search" aria-label="Tìm và lọc thư viện">
            <label className="block min-w-0 text-sm font-semibold">Tìm kiếm
              <input type="search" value={listSearch} placeholder="Tên tài liệu, trạng thái…"
                onChange={e => { setListSearch(e.target.value); setListPage(1); }} className={inputCls} />
            </label>
            <label className="block min-w-0 text-sm font-semibold">Trạng thái
              <select value={listStatusFilter} onChange={e => { setListStatusFilter(e.target.value); setListPage(1); }} className={inputCls}>
                <option value="all">Tất cả trạng thái</option>
                {listStatusOptions.map((status, index) => <option key={status} value={status}>{listStatusLabels[index]}</option>)}
              </select>
            </label>
            {(listSearch || listStatusFilter !== "all") && <button type="button" className={`${btnCls} border bg-white`}
              onClick={() => { setListSearch(""); setListStatusFilter("all"); setListPage(1); }}>Xóa lọc</button>}
            <p className="text-sm font-semibold sm:col-span-3" role="status">
              {loading && !unifiedLibraryItems.length ? "Đang tải danh sách…"
                : filteredUnifiedLibrary.length ? `Hiển thị ${(unifiedSafePage - 1) * pageSize + 1}–${Math.min(unifiedSafePage * pageSize, filteredUnifiedLibrary.length)}/${filteredUnifiedLibrary.length} tài liệu${filteredUnifiedLibrary.length !== unifiedLibraryItems.length ? ` (tổng ${unifiedLibraryItems.length})` : ""} · Trang ${unifiedSafePage}/${unifiedPageCount}`
                : unifiedLibraryItems.length ? `Không có tài liệu phù hợp tìm kiếm/bộ lọc (tổng ${unifiedLibraryItems.length} tài liệu).` : "Chưa có tài liệu nào trong Thư viện."}
            </p>
          </div>
          <div className="space-y-2">
            {pagedUnifiedLibrary.map((item:any, itemIndex:number)=>{ const check=libraryAudit[item.fileId]; const label=check?.label||item.label||"Chưa kiểm tra"; const meta=knowledgeMeta(item, check); const record=item.record;
              return <article key={item.key} aria-label={`Thư viện: ${pagedUnifiedLabels[itemIndex]}`} className="rounded-[10px] border bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-64"><strong className="break-words [overflow-wrap:anywhere]">{pagedUnifiedLabels[itemIndex]}</strong>
                    <p className="text-sm">{item.sourceKind === "lesson" ? "Bài giảng" : item.sourceKind === "legacy" ? "Tài liệu gốc" : "Thư viện"}{item.recordStatus ? ` · Trạng thái: ${statusVn(item.recordStatus)}` : ""}</p>
                    <p className="text-sm font-semibold">{item.fileId ? `AI: ${label}${meta.chunkCount != null ? ` · ${meta.chunkCount.toLocaleString("vi-VN")} đoạn` : ""}` : "Chưa có file đính kèm"}</p></div>
                  <div className="flex flex-wrap items-start gap-2">
                    {record?.status === "published" && <button type="button" onClick={() => { setOpened(record); setScenarioChoice(""); setScenarioRevealed(false); setTakeaway(""); }} aria-label={`Mở nội dung học: ${pagedUnifiedLabels[itemIndex]}`} className={btnSecondaryCls}>Mở nội dung học</button>}
                    {item.fileId && <button type="button" disabled={libraryBusy} onClick={() => void libraryItemAction(item,"text")} className={`${btnCls} border bg-white disabled:opacity-50`}>Xem nội dung AI đọc</button>}
                    {item.fileId && <button type="button" disabled={libraryBusy} onClick={() => void libraryItemAction(item,"reindex")} className={`${btnCls} border bg-white disabled:opacity-50`}>Kiểm tra lại</button>}
                    {record && record.status !== "published" && <button type="button" onClick={() => startEdit(record)} aria-label={`Chỉnh sửa ${pagedUnifiedLabels[itemIndex]}`} className={`${btnCls} border bg-white`}>Chỉnh sửa</button>}
                    {record && biz.transitions.filter(([from]) => from === record.status).map(([, to, transitionLabel]) => <button type="button" key={to} onClick={() => transition(record, to)} aria-label={`${transitionLabel}: ${pagedUnifiedLabels[itemIndex]}`} className={["retired", "closed", "locked"].includes(to) ? btnDangerCls : btnSecondaryCls}>{transitionLabel}</button>)}
                  </div>
                </div>
              </article>; })}
          </div>
          {filteredUnifiedLibrary.length > 0 && <PaginationControls page={unifiedSafePage} totalPages={unifiedPageCount} total={filteredUnifiedLibrary.length} from={(unifiedSafePage - 1) * pageSize + 1} to={Math.min(unifiedSafePage * pageSize, filteredUnifiedLibrary.length)} label="tài liệu" onPageChange={setListPage} />}
          {documentCheck && documentText && <details open><summary className="flex min-h-11 cursor-pointer items-center font-bold">Nội dung AI đọc: {documentCheck.title} · {documentCheck.label}</summary><pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-[var(--app-color-surface-soft)] p-3 text-sm">{documentText}</pre></details>}
        </section>
      )}
      {centralizedSection}
      {queuedAnswers.length > 0 && (
        <div className="rounded-[10px] border border-amber-200 bg-amber-50 p-3 text-sm font-semibold" role="status">
          Có {queuedAnswers.length} câu trả lời nháp trên thiết bị chưa ghi nhận chính thức.
          <button type="button" disabled={busy} onClick={() => void retryQueuedAnswers()} className={`${btnCls} border bg-white ml-2 disabled:opacity-50`}>Gửi lại khi có mạng</button>
        </div>
      )}
      {answerCards && type === "interactive" && !manager ? (
        <details className="rounded-[10px] border bg-white" open={currentAnswerRows.some(r => r.status !== "closed")}>
          <summary aria-label={`Câu hỏi trên lớp phiên hiện tại (${currentAnswerRows.length} câu)`} className="flex min-h-11 cursor-pointer items-center px-4 py-3 font-extrabold">Câu hỏi trên lớp ({currentAnswerRows.length})</summary>
          <div className="space-y-2 border-t border-[var(--app-color-divider)] p-3">{answerCards}</div>
        </details>
      ) : answerCards}
      {opened && ["lesson","library","scenario"].includes(type) && (
        <article aria-label={`${biz.label} đã mở: ${opened.payload?.title || biz.label}`} className="rounded-[10px] border bg-white p-4">
          <h3 className="text-lg font-extrabold">{opened.payload?.title}</h3>
          {type !== "scenario" && <p className="text-sm">Phiên bản: {opened.payload?.versionLabel || "—"} · Nguồn: {opened.payload?.source || "—"}{opened.payload?.scope ? ` · Phạm vi: ${opened.payload.scope}` : ""}{opened.payload?.topic ? ` · Chủ đề: ${opened.payload.topic}` : ""}</p>}
          {type === "scenario" && (
            <div className="mt-3 space-y-3">
              <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">Bài tập tình huống tự luyện, không phải thi thử hay kiểm tra chính thức và không ghi điểm chính thức.</p>
              <div><strong>Bối cảnh</strong><p className="mt-1 whitespace-pre-wrap">{opened.payload?.context}</p></div>
              <div><strong>Câu hỏi</strong><p className="mt-1 whitespace-pre-wrap">{opened.payload?.question}</p></div>
              <div className="space-y-2" role="radiogroup" aria-label={`Phương án xử lý tình huống: ${opened.payload?.title || biz.label}`}>
                {scenarioOptions(opened).map((option, index) => (
                  <label key={index} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border bg-white p-3 text-sm">
                    <input type="radio" name="scenario-option" checked={scenarioChoice === option} onChange={() => { setScenarioChoice(option); setScenarioRevealed(false); }} />
                    <span>{option}</span>
                  </label>
                ))}
              </div>
              <button type="button" disabled={!scenarioChoice} onClick={() => setScenarioRevealed(true)} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white disabled:opacity-50`}>Xem hướng xử lý và giải thích</button>
              {scenarioRevealed && (
                <div className="space-y-2 rounded-lg bg-[var(--app-color-surface-soft)] p-3 text-sm">
                  <p><strong>Phương án đồng chí chọn:</strong> {scenarioChoice}</p>
                  <p><strong>Hướng xử lý:</strong> {opened.payload?.guidance}</p>
                  <p><strong>Giải thích:</strong> {opened.payload?.explanation}</p>
                  <p><strong>Căn cứ:</strong> {opened.payload?.basis} · <strong>Nguồn:</strong> {opened.payload?.source} · <strong>Phiên bản:</strong> {opened.payload?.versionLabel}</p>
                  {onNavigate && <button type="button" onClick={() => onNavigate("aitutor", {
                    title: opened.payload?.title, topicTitle: opened.payload?.topic,
                    versionLabel: opened.payload?.versionLabel, source: opened.payload?.source,
                    questionText: opened.payload?.question, chosenAnswer: scenarioChoice,
                    correctAnswer: opened.payload?.guidance, explanation: opened.payload?.explanation
                  })} className={`${btnCls} border bg-white`}>Hỏi AI về tình huống này</button>}
                </div>
              )}
            </div>
          )}
          {type !== "scenario" && opened.payload?.content && <div className="mt-3 whitespace-pre-wrap">{opened.payload.content}</div>}
          {opened.payload?.contentRef && (/^https?:\/\//.test(opened.payload.contentRef)
            ? <a className="mt-2 inline-block font-bold underline" href={opened.payload.contentRef} target="_blank" rel="noreferrer">Mở học liệu được phép</a>
            : <p className="mt-2 text-sm">{opened.payload.contentRef}</p>)}
          {opened.payload?.fileId && <div className="mt-3 flex flex-wrap gap-2"><span className="w-full text-sm font-semibold">Tài liệu bài giảng: {opened.payload.fileName} · {formatFileSize(opened.payload.fileSize)}</span><button type="button" onClick={() => void openLessonFile(opened.payload)} className={formOpen ? btnSecondaryCls : btnPrimaryCls}>Mở tài liệu</button><button type="button" onClick={() => void openLessonFile(opened.payload, true)} className={`${btnCls} border bg-white`}>Tải tài liệu</button></div>}
          {opened.payload?.objective && <div className="mt-3 border-t border-[var(--app-color-divider)] pt-3"><strong>Mục tiêu bài học</strong><p className="whitespace-pre-wrap">{opened.payload.objective}</p></div>}
          {opened.payload?.reviewQuestions && <div className="mt-3 border-t border-[var(--app-color-divider)] pt-3"><strong>Câu hỏi củng cố</strong><p className="whitespace-pre-wrap">{opened.payload.reviewQuestions}</p></div>}
          {!manager && type !== "scenario" && <form className="mt-3 space-y-2" onSubmit={async e => { e.preventDefault();
            if (previewAsLearner) { setMsg("Chế độ xem trước người học chỉ để xem; không nộp bài thu hoạch bằng tài khoản quản trị."); return; }
            try { await educationQualityService.saveRecord("reflection" as any, { id: `reflection_${currentUser.id}_${String((form as any).topicId || (form as any).lessonId || "topic")}`, status: "submitted",
              topicId: opened.payload?.topicId || opened.id, topicTitle: opened.payload?.title, topicVersion: opened.payload?.versionLabel || "Hiện hành", situationResponse: takeaway,
              commitment: `Đã học ${opened.payload?.title} phiên bản ${opened.payload?.versionLabel || "hiện hành"}`, assignmentId: opened.id });
              setMsg("Đã lưu bài thu hoạch gắn đúng phiên bản học liệu trên hệ thống."); setTakeaway(""); await load(); notifyChanged(); }
            catch (err:any) { setMsg(err.message || "Chưa lưu được bài thu hoạch."); } }}>
            <label className="block text-sm font-semibold">Bài thu hoạch / trả lời câu hỏi củng cố
              <textarea className={inputCls} rows={3} required value={takeaway} onChange={e => setTakeaway(e.target.value)} /></label>
            <button type="submit" className={formOpen ? btnSecondaryCls : btnPrimaryCls}>Nộp bài thu hoạch</button>
          </form>}
        </article>
      )}
      {type === "resolution_task" && (() => { const st = resolutionStats(rows); return (
        <p className="rounded-[10px] border bg-white p-4 text-sm font-semibold">Tổng hợp nhiệm vụ nghị quyết: {st.completed}/{st.total} đã xác nhận hoàn thành{st.completionRate == null ? " (chưa có nhiệm vụ)" : ` (${formatViPercent(st.completionRate, 1)})`} · Đang thực hiện {st.inProgress} · Đã giao {st.assigned} · Quá hạn {st.overdue} · {st.completedLearners}/{st.uniqueLearners} đảng viên/cán bộ{st.completedUnverified ? ` · ${st.completedUnverified} bản hoàn thành cũ thiếu minh chứng, không tính vào tỷ lệ` : ""}</p>); })()}
      {planListTools && !unifiedLibrary && !["interactive", "spaced_review"].includes(type) && (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end" role="search" aria-label={`Tìm và lọc ${biz.title.toLocaleLowerCase("vi")}`}>
          <label className="block min-w-0 text-sm font-semibold">Tìm kiếm
            <input type="search" value={listSearch} placeholder="Tên, căn cứ, đối tượng, người học…"
              onChange={e => { setListSearch(e.target.value); setListPage(1); }} className={inputCls} />
          </label>
          <label className="block min-w-0 text-sm font-semibold">Trạng thái
            <select value={listStatusFilter} onChange={e => { setListStatusFilter(e.target.value); setListPage(1); }} className={inputCls}>
              <option value="all">Tất cả trạng thái</option>
              {listStatusOptions.map((status, index) => <option key={status} value={status}>{listStatusLabels[index]}</option>)}
            </select>
          </label>
          {(listSearch || listStatusFilter !== "all") && <button type="button" className={`${btnCls} border bg-white`}
            onClick={() => { setListSearch(""); setListStatusFilter("all"); setListPage(1); }}>Xóa lọc</button>}
          <p className="text-sm font-semibold sm:col-span-3" role="status">
            {loading && !listRows.length ? "Đang tải danh sách…"
              : filteredRows.length ? `Hiển thị ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, filteredRows.length)}/${filteredRows.length} bản ghi${filteredRows.length !== listRows.length ? ` (tổng ${listRows.length})` : ""} · Trang ${safePage}/${pageCount}`
              : listRows.length ? `Không có bản ghi phù hợp tìm kiếm/bộ lọc (tổng ${listRows.length} bản ghi).` : "Chưa có bản ghi nào trong mục này."}
          </p>
        </div>
      )}
      <div className="space-y-2">
        {!unifiedLibrary && pagedRows.map((r, recordIndex) => (
          <article key={r.id} aria-label={`${biz.label}: ${pagedRecordLabels[recordIndex]}`} className="rounded-[10px] border bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64"><strong className="break-words [overflow-wrap:anywhere]">{pagedRecordLabels[recordIndex]}</strong>
                <p className="text-sm">Trạng thái: {statusVn(r.status)}</p>
                <p className="break-words text-sm [overflow-wrap:anywhere]">{cleanUserFacingText(formatViMonthInText(recordSummary(r)))}</p></div>
              <div className="flex flex-wrap items-start gap-2">
                {(["lesson","library","scenario"].includes(type) && (r.status === "published" || (manager && type === "lesson"))) && <button type="button" onClick={() => { setOpened(r); setScenarioChoice(""); setScenarioRevealed(false); setTakeaway(""); }} aria-label={`${type === "scenario" ? "Làm bài tình huống" : "Mở nội dung học"}: ${pagedRecordLabels[recordIndex]}`} className={manager ? btnSecondaryCls : btnPrimaryCls}>{type === "scenario" ? "Làm bài tình huống" : "Mở nội dung học"}</button>}
              {manager && <div className="flex flex-wrap gap-2">
                {!((type === "resolution_task" && r.status === "completed") || (type === "register" && isRegisterLocked(r, lockedUnitPeriods, learnerUnitOf(r))) || (type === "inspection" && r.status === "closed") || (type === "lesson" && r.status !== "draft") || (type === "plan" && !["draft", "registered"].includes(r.status)) || (["library","scenario"].includes(type) && r.status === "published")) && <button type="button" onClick={() => startEdit(r)} aria-label={`Chỉnh sửa ${pagedRecordLabels[recordIndex]}`} className={`${btnCls} border bg-white`}>Chỉnh sửa</button>}
                {biz.transitions.filter(([from]) => from === r.status).map(([, to, label]) => <button type="button" key={to} onClick={() => transition(r, to)} aria-label={`${label}: ${pagedRecordLabels[recordIndex]}`} className={["retired", "closed", "locked"].includes(to) ? btnDangerCls : btnSecondaryCls}>{label}</button>)}
              </div>}</div>
            </div>
            {type === "resolution_task" && !manager && r.learnerId === currentUser?.id && r.status !== "completed" && (
              <form className="mt-3 grid gap-3 md:grid-cols-2" onSubmit={async e => { e.preventDefault();
                if (previewAsLearner) { setMsg("Chế độ xem trước người học chỉ để xem; không nộp minh chứng bằng tài khoản quản trị."); return; }
                const fd = new FormData(e.currentTarget);
                try { await educationQualityService.saveRecord("resolution_task" as any, { id: r.id, version: r.version, learnerId: r.learnerId, status: "in_progress",
                  ...r.payload, actionPlan: String(fd.get("actionPlan") || ""), evidence: String(fd.get("evidence") || ""), evidenceRef: String(fd.get("evidenceRef") || "") });
                  setMsg("Đã nộp kế hoạch hành động/minh chứng; chờ cấp rà soát xác nhận."); await load(); notifyChanged(); }
                catch (err: any) { setMsg(err.message || "Chưa nộp được minh chứng."); } }}>
                <label className="block text-sm font-semibold">Kế hoạch hành động cá nhân *<textarea name="actionPlan" required rows={3} className={inputCls} defaultValue={r.payload?.actionPlan || ""} /></label>
                <label className="block text-sm font-semibold">Minh chứng thực hiện<textarea name="evidence" rows={3} className={inputCls} defaultValue={r.payload?.evidence || ""} /></label>
                <label className="block text-sm font-semibold">Tham chiếu hồ sơ minh chứng<input name="evidenceRef" className={inputCls} defaultValue={r.payload?.evidenceRef || ""} /></label>
                <div className="flex items-end"><button type="submit" className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>Nộp kế hoạch hành động / minh chứng</button></div>
              </form>
            )}
          </article>
        ))}
        {!loading && !loadError && !filteredRows.length && !planListTools && !unifiedLibrary && !(type === "interactive" || type === "spaced_review") && <p className="rounded-[10px] border bg-white p-6 text-center font-semibold">{manager ? (listRows.length ? "Không có bản ghi phù hợp tìm kiếm/bộ lọc hiện tại." : "Chưa có dữ liệu cho mục này.") : type === "library" ? "Chưa có học liệu thư viện đã phát hành đủ nguồn, phiên bản và phạm vi." : type === "scenario" ? "Chưa có tình huống đã phát hành đủ chủ đề, phương án, giải thích và căn cứ." : "Chưa có nội dung đã phát hành cho mục này."}</p>}
        {!loading && !loadError && (type === "interactive" || type === "spaced_review") && !currentAnswerRows.length && !historicalAnswerRows.length && <p className="rounded-[10px] border bg-white p-6 text-center font-semibold">{type === "spaced_review" ? "Chưa có câu hỏi đến hạn ôn." : "Chưa có câu hỏi trong buổi học đang mở."}</p>}
      </div>
      {!unifiedLibrary && filteredRows.length > 0 && <PaginationControls page={safePage} totalPages={pageCount} total={filteredRows.length} from={(safePage - 1) * pageSize + 1} to={Math.min(safePage * pageSize, filteredRows.length)} label="bản ghi" onPageChange={setListPage} />}
      {type === "register" && lockedLabels.length > 0 && <p className="text-sm font-semibold">Sổ đã khóa theo đơn vị/kỳ: {lockedLabels.join("; ")}. Đơn vị/kỳ đã khóa chỉ đọc/xuất, không ghi thêm hoặc điều chỉnh; đơn vị khác cùng kỳ vẫn ghi được.</p>}
      {type === "register" && visible.length > 0 && <button type="button" className={`${btnCls} border bg-white`} onClick={() => { const blob = new Blob([registerCsv(visible.map(r => ({ ...r.payload, source: registerSourceLabel(r.payload?.source), learnerName: learnerName(r.payload?.learnerId || r.learnerId), status: statusVn(r.status) })))], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "so-dang-ky-ket-qua.csv"; a.click(); }}>Xuất sổ đăng ký CSV</button>}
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
    </section>
  );
}
