import { apiClient } from "./apiClient";
import { LearningTopic, LearningProgress, LearningAssignment, LearningStatus, TopicCategory } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { cdsLegacyService } from "./cdsLegacyService";
import { cleanLessonSummary, stripFileNames } from "../utils/display";
import { previewEnvValue } from "../config/previewBackend";

type LegacyMaterialRow = Record<string, any>;
type LegacyMaterialQuizRow = Record<string, any>;

export interface MaterialQuizQuestion {
  id: string;
  question: string;
  options: string[];
  answer: string;
  explanation?: string;
  topic?: string;
}

let fallbackUsed = false;

const env = (key: string): string => previewEnvValue(key);
const learningApiUrl = () => env("VITE_LEARNING_API_URL") || env("VITE_MATERIALS_API_URL") || env("VITE_LEGACY_CDS_API_URL");

const legacyLearningAction = async <T>(action: string, payload: Record<string, unknown> = {}): Promise<T> => {
  const base = learningApiUrl();
  if (!base) throw new Error("Chưa cấu hình kết nối học tập.");

  const url = new URL(base);
  url.searchParams.set("action", action);
  url.searchParams.set("payload", JSON.stringify(payload));

  const request = url.toString().length > 1800
    ? fetch(base, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({ action, payload }),
        cache: "no-store"
      })
    : fetch(url.toString(), { method: "GET", cache: "no-store" });

  const response = await request;
  if (!response.ok) throw new Error("Không thể tải nội dung học tập.");
  const json = await response.json();
  if (json?.ok === false || json?.success === false) throw new Error("Không thể tải nội dung học tập.");
  return (json?.data ?? json) as T;
};

const cleanTitle = (value: unknown) =>
  stripFileNames(String(value || "").replace(/_+/g, " ")) || "Tài liệu học tập";
const drivePreviewUrl = (fileId: string) => fileId ? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview` : "";
const driveOpenUrl = (fileId: string) => fileId ? `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view` : "";

const categoryFromMaterial = (row: LegacyMaterialRow): TopicCategory => {
  const text = `${row["chu-de"] || ""} ${row.category || ""} ${row.type || ""} ${row.title || ""} ${row["tieu-de"] || ""}`.toLocaleLowerCase("vi");
  if (text.includes("kỷ luật")) return TopicCategory.MILITARY_DISCIPLINE;
  if (text.includes("điều lệnh") || text.includes("quy định")) return TopicCategory.REGULATIONS;
  if (text.includes("pháp luật đại chúng") || text.includes("pháp luật phổ thông")) return TopicCategory.PUBLIC_LEGAL;
  if (text.includes("pháp") || text.includes("luật") || text.includes("chính sách")) return TopicCategory.LEGAL;
  if (text.includes("đảng") || text.includes("ctđ") || text.includes("ctct") || text.includes("chính trị viên")) return TopicCategory.PARTY_WORK;
  if (text.includes("thời sự")) return TopicCategory.CURRENT_AFFAIRS;
  return TopicCategory.POLITICAL;
};

const materialFileId = (row: LegacyMaterialRow, index: number) => String(row.fileId || row.fileID || row.id || row.ID || `cds_material_${index}`);
const fileIdFromTopicId = (topicId: string) => topicId.replace(/^cds_material_/, "");

const mapMaterialToTopic = (row: LegacyMaterialRow, index: number, hasQuiz = false): LearningTopic => {
  const fileId = materialFileId(row, index);
  const title = cleanTitle(row["tieu-de"] || row.title || row.name || row.ten);
  const topicLabel = String(row["chu-de"] || row.topic || row.category || "Tài liệu học tập").trim();
  const description =
    stripFileNames(row.description || row.summary || row.moTa || "") || topicLabel || "Tài liệu học tập.";
  const preview = drivePreviewUrl(fileId);
  const open = driveOpenUrl(fileId);
  return {
    id: `cds_material_${fileId}`,
    title,
    category: categoryFromMaterial(row),
    description,
    objective: `Nghiên cứu tài liệu: ${title}`,
    // Không in liên kết tài liệu dạng chữ thô; tài liệu mở qua nút/khung xem.
    content: description,
    contentType: "pdf",
    estimatedMinutes: Number(row.estimatedMinutes || row.minutes || 20),
    required: row.required === true || row.required === "true",
    editorialStatus: "published",
    source: String(row.source || row.nguon || topicLabel || "Danh mục tài liệu học tập"),
    versionLabel: String(row.versionLabel || row.version || row.phienBan || "Hiện hành"),
    difficulty: "Trung bình",
    tags: [topicLabel, "Tài liệu học tập", hasQuiz ? "Có câu hỏi ôn tập" : "Chưa xác nhận câu hỏi"].filter(Boolean),
    references: [open].filter(Boolean),
    createdBy: "legacy_apps_script",
    createdAt: String(row.createdAt || row.created || new Date().toISOString()),
    updatedAt: String(row.updatedAt || row.updated || new Date().toISOString()),
    pdfUrl: preview || undefined,
    videoUrl: row.thumbnail || undefined,
    assignedUnitIds: [],
    assignedUserIds: []
  };
};

const quizHasQuestions = async (fileId: string): Promise<boolean> => {
  if (!fileId) return false;
  try {
    const payload = await legacyLearningAction<{ count?: number }>("quiz.has", { fileId });
    return Number(payload?.count || 0) > 0;
  } catch {
    return false;
  }
};

const normalizeQuizOptions = (row: LegacyMaterialQuizRow): string[] => {
  const value = row.options || row.opts || row.choices;
  // Giữ nguyên vị trí A-D (kể cả ô trống) để đáp án dạng chữ cái/số không bị lệch;
  // ô trống chỉ bị loại sau khi đã xác định đáp án đúng theo vị trí gốc.
  if (Array.isArray(value)) return value.map(item => String(item ?? "").trim());
  if (value && typeof value === "object") return ["A", "B", "C", "D"].map(key => String(value[key] ?? "").trim());
  return ["A", "B", "C", "D"].map(key => String(row[key] || row[key.toLowerCase()] || "").trim());
};

const normalizeAnswer = (answer: unknown, options: string[]): string => {
  const raw = String(answer ?? "").trim();
  if (/^[A-D]$/i.test(raw)) {
    const index = raw.toUpperCase().charCodeAt(0) - 65;
    return options[index] || raw.toUpperCase();
  }
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && options[numeric]) return options[numeric];
  if (Number.isFinite(numeric) && options[numeric - 1]) return options[numeric - 1];
  return raw;
};

const mapQuizRow = (row: LegacyMaterialQuizRow, index: number, fileId: string): MaterialQuizQuestion => {
  const rawOptions = normalizeQuizOptions(row);
  const answer = normalizeAnswer(row.answer ?? row.correct ?? row.dapAn, rawOptions);
  const options = rawOptions.filter(Boolean);
  return {
    id: String(row.id || row.qid || row.no || `${fileId}_quiz_${index + 1}`),
    question: String(row.q || row.question || row.text || row["cau-hoi"] || `Câu hỏi ${index + 1}`),
    options,
    answer,
    explanation: String(row.explanation || row.giaiThich || row["giai-thich"] || ""),
    topic: String(row.topic || row.chuDe || row["chu-de"] || "")
  };
};

const getLegacyLearningTopics = async (): Promise<LearningTopic[]> => {
  try {
    const payload = await legacyLearningAction<{ items?: LegacyMaterialRow[] }>("tailieu.danh-sach", { "tu-khoa": "" });
    const rows = Array.isArray(payload?.items) ? payload.items : [];
    fallbackUsed = false;
    // Resolve quiz availability lazily when a material is opened. Probing every
    // row here delayed first render with one extra Apps Script call per item.
    const seen=new Set<string>();return rows.map((row, index) => mapMaterialToTopic(row, index)).filter(topic=>!seen.has(topic.id)&&seen.add(topic.id));
  } catch (error) {
    // No static/demo topics as real learning content or required denominator.
    fallbackUsed = true;
    throw error;
  }
};

const getLegacySections = async (topic: LearningTopic): Promise<any[]> => {
  const fileId = fileIdFromTopicId(topic.id);
  if (!fileId || fileId === topic.id) return cdsLegacyService.getSections().filter(section => section.topicId === topic.id);
  try {
    const payload = await legacyLearningAction<{ items?: any[] }>("materials.sections", { fileId });
    const rows = Array.isArray(payload?.items) ? payload.items : [];
    return rows.map((row, index) => ({
      id: String(row.id || row.key || `${topic.id}_section_${index + 1}`),
      topicId: topic.id,
      title: stripFileNames(row.title || row.heading || row.name || "") || `Mục ${index + 1}`,
      content: cleanLessonSummary(row.content || row.text || row.summary || row.html || ""),
      order: Number(row.order || index + 1),
      required: row.required !== false
    }));
  } catch {
    return [];
  }
};

export const learningService = {
  wasFallbackUsed(): boolean {
    return fallbackUsed;
  },

  async getTopics(): Promise<LearningTopic[]> {
    if (isLegacyAppsScriptAuthMode()) return getLegacyLearningTopics();
    return apiClient.get<LearningTopic[]>("/api/learning/topics");
  },

  async hasMaterialQuiz(topicId: string): Promise<boolean> {
    if (!isLegacyAppsScriptAuthMode()) return false;
    return quizHasQuestions(fileIdFromTopicId(topicId));
  },

  async getMaterialQuiz(topicId: string, limit = 10): Promise<MaterialQuizQuestion[]> {
    if (!isLegacyAppsScriptAuthMode()) return [];
    const fileId = fileIdFromTopicId(topicId);
    if (!fileId || fileId === topicId) return [];
    const payload = await legacyLearningAction<{ items?: LegacyMaterialQuizRow[] }>("quiz.getByFile", { fileId, limit });
    const rows = Array.isArray(payload?.items) ? payload.items : [];
    const seenQ=new Set<string>();return rows
      .map((row, index) => mapQuizRow(row, index, fileId)).filter(item=>!seenQ.has(item.id)&&seenQ.add(item.id))
      // Chỉ giữ câu dùng được: đủ phương án và đáp án khớp một phương án thật.
      .filter(item => item.question && item.options.length >= 2 && item.options.includes(item.answer));
  },

  async getMaterialSummary(topicId: string): Promise<string> {
    if (!isLegacyAppsScriptAuthMode()) return "";
    const fileId = fileIdFromTopicId(topicId);
    if (!fileId || fileId === topicId) return "";
    const payload = await legacyLearningAction<any>("ai.tom-tat", { fileId });
    return cleanLessonSummary(payload?.summary || payload?.tomtat || payload?.answer || payload?.text || "");
  },

  async getTopicById(id: string): Promise<LearningTopic & { sections: any[]; progress: LearningProgress | null }> {
    if (isLegacyAppsScriptAuthMode()) {
      const topics = await getLegacyLearningTopics();
      const topic = topics.find(t => t.id === id); if (!topic) throw new Error("Không tìm thấy chuyên đề đã chọn.");
      const sections = topic ? await getLegacySections(topic) : [];
      const sectionText = sections
        .filter(section => section.content)
        .map(section => `${section.title}\n${section.content}`)
        .join("\n\n");
      const progress = cdsLegacyService.getProgress().find(p => p.topicId === topic.id) || null;
      return { ...topic, content: sectionText ? `${topic.content}\n\n${sectionText}` : topic.content, sections, progress };
    }
    return apiClient.get<LearningTopic & { sections: any[]; progress: LearningProgress | null }>(`/api/learning/topics/${id}`);
  },

  async createTopic(data: Partial<LearningTopic>): Promise<LearningTopic> {
    return apiClient.post<LearningTopic>("/api/learning/topics", data);
  },

  async updateTopic(id: string, data: Partial<LearningTopic>): Promise<LearningTopic> {
    return apiClient.patch<LearningTopic>(`/api/learning/topics/${id}`, data);
  },

  async assignTopic(id: string, assignment: { assignedUnitIds: string[]; assignedUserIds?: string[]; deadline?: string; required?: boolean }): Promise<{ message: string; topic: LearningTopic }> {
    return apiClient.post<{ message: string; topic: LearningTopic }>(`/api/learning/topics/${id}/assign`, assignment);
  },

  async getMyAssignments(): Promise<LearningAssignment[]> {
    const payload = await apiClient.get<any>("/api/learning/my-assignments");
    const items = Array.isArray(payload) ? payload : payload?.items || payload?.assignments || [];
    const seen = new Set<string>();
    return items.filter((a:any)=>a?.id&&!seen.has(a.id)&&seen.add(a.id));
  },

  async startProgress(topicId: string): Promise<LearningProgress> {
    if (isLegacyAppsScriptAuthMode()) throw new Error("Tiến độ legacy phải ghi qua persistenceService để máy chủ xác nhận.");
    return apiClient.post<LearningProgress>("/api/learning/progress/start", { topicId });
  },

  async updateProgress(topicId: string, progressPercent: number, status: LearningStatus, needReview = false): Promise<LearningProgress> {
    if (isLegacyAppsScriptAuthMode()) throw new Error("Tiến độ legacy phải ghi qua persistenceService để máy chủ xác nhận.");
    progressPercent = Math.min(100, Math.max(0, progressPercent));
    return apiClient.post<LearningProgress>("/api/learning/progress/update", { topicId, progressPercent, status, needReview });
  },

  async completeProgress(topicId: string): Promise<LearningProgress> {
    return apiClient.post<LearningProgress>("/api/learning/progress/complete", { topicId });
  }
};
export default learningService;
