import { apiClient } from "./apiClient";
import { Question, QuizAttempt } from "../types";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { cdsLegacyService } from "./cdsLegacyService";
import { examService } from "./examService";
import { learningService } from "./learningService";
import { isMaterialTopicId, mapMaterialQuizQuestions } from "../utils/practiceQuiz";

export const quizService = {
  async createQuestion(question: Question): Promise<Question> {
    return apiClient.post<Question>("/api/quiz/questions", question);
  },

  async updateQuestion(id: string, updates: Partial<Question>): Promise<Question> {
    return apiClient.patch<Question>(`/api/quiz/questions/${id}`, updates);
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
    if (isLegacyAppsScriptAuthMode()) return cdsLegacyService.getQuizHistory();
    const rows = await apiClient.get<any>("/api/quiz/history");
    const items = Array.isArray(rows) ? rows : rows?.items || [];
    const seen = new Set<string>();
    return items.filter((a:any)=>a?.id&&!seen.has(a.id)&&seen.add(a.id));
  }
};
export default quizService;
