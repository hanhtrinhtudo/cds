import { apiClient } from "./apiClient";
import { Question, QuizAttempt } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { cdsLegacyService } from "./cdsLegacyService";
import { examService } from "./examService";
import { learningService } from "./learningService";
import { persistenceService } from "./persistenceService";
import { apiClient as authApiClient } from "./apiClient";
import { isMaterialTopicId, mapMaterialQuizQuestions } from "../utils/practiceQuiz";

export const quizService = {
  async createQuestion(question: Question): Promise<Question> {
    return apiClient.post<Question>("/api/quiz/questions", question);
  },

  async updateQuestion(id: string, updates: Partial<Question>): Promise<Question> {
    return apiClient.patch<Question>(`/api/quiz/questions/${encodeURIComponent(id)}`, updates);
  },

  /** QB-02 lifecycle transition (draft→approved→published→retired). */
  async transitionQuestion(id: string, status: string, reviewNote?: string): Promise<Question> {
    return apiClient.post<Question>(`/api/quiz/questions/${encodeURIComponent(id)}/transition`, { status, reviewNote });
  },

  /** QB-04: one page of the question bank with exact totals, so banks
   *  larger than 100 questions are fully reachable page by page. */
  async getQuestionBankPage(params: { page?: number; pageSize?: number; topicId?: string; bankStatus?: string; assessmentType?: string; type?: string; search?: string } = {}): Promise<{
    items: Question[]; total: number;
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }> {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== "") query.set(key, String(value));
    });
    const payload = await apiClient.get<any>(`/api/quiz/questions?${query.toString()}`);
    const items = Array.isArray(payload) ? payload : payload?.items || [];
    const total = Number(payload?.total ?? items.length);
    return {
      items,
      total,
      pagination: payload?.pagination || { page: 1, pageSize: items.length || 50, total, totalPages: 1 },
    };
  },
  async getQuestions(): Promise<Question[]> {
    // Ôn tập dùng bộ câu hỏi luyện tập biên dịch sẵn; không tải file câu hỏi công khai.
    if (isLegacyAppsScriptAuthMode()) return cdsLegacyService.getQuestions();
    return apiClient.get<Question[]>("/api/quiz/questions");
  },

  async getPracticeQuestions(): Promise<Question[]> {
    return this.getQuestions();
  },

  async getMockExamBanks() {
    return examService.getMockExams();
  },

  async getOfficialExamBanks() {
    return examService.getOfficialExams();
  },

  async getQuestionsByTopic(topicId: string, topicTitle = ""): Promise<Question[]> {
    // Chuyên đề tài liệu thật (cds_material_<fileId>) lấy câu hỏi ôn tập
    // của chính tài liệu đó; không thay bằng câu hỏi chuyên đề khác.
    if (isMaterialTopicId(topicId)) {
      const materialQuestions = await learningService.getMaterialQuiz(topicId, 20);
      return mapMaterialQuizQuestions(materialQuestions, { id: topicId, title: topicTitle || "Tài liệu học tập" });
    }
    if (isLegacyAppsScriptAuthMode()) {
      const questions = await cdsLegacyService.getQuestions();
      return questions.filter(q => q.topicId === topicId);
    }
    return apiClient.get<Question[]>(`/api/quiz/by-topic/${encodeURIComponent(topicId)}`);
  },

  async startQuiz(topicId: string): Promise<QuizAttempt> {
    return apiClient.post<QuizAttempt>("/api/quiz/start", { topicId });
  },

  async submitQuiz(attemptId: string, answers: { [questionId: string]: number[] }): Promise<{ attempt: QuizAttempt; isPassed: boolean; score: number }> {
    return apiClient.post<{ attempt: QuizAttempt; isPassed: boolean; score: number }>("/api/quiz/submit", { attemptId, answers });
  },

  /** Chấm một câu ôn tập phía máy chủ: ngân hàng backend không gửi đáp án
   *  đúng xuống thiết bị trước khi người học trả lời; máy chủ từ chối câu
   *  chỉ dùng cho kiểm tra chính thức. */
  async checkPracticeAnswer(questionId: string, selectedAnswers: number[]): Promise<{
    correct: boolean; correctAnswers: number[]; explanation: string;
    reference: string; topicId: string; lessonTitle?: string;
  }> {
    return apiClient.post("/api/quiz/check-answer", { questionId, selectedAnswers });
  },

  async getQuizHistory(): Promise<QuizAttempt[]> {
    if (isLegacyAppsScriptAuthMode()) {
      const token = authApiClient.getAuthToken();
      if (!token) throw new Error("SESSION_EXPIRED");
      return persistenceService.listQuizAttempts(token);
    }
    const rows = await apiClient.get<any>("/api/quiz/history");
    const items = Array.isArray(rows) ? rows : rows?.items || [];
    const seen = new Set<string>();
    return items.filter((a:any)=>a?.id&&!seen.has(a.id)&&seen.add(a.id));
  }
};
export default quizService;
