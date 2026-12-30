import { apiClient } from "./apiClient";
import { educationQualityService } from "./educationQualityService";
import { examService } from "./examService";
import { persistenceService } from "./persistenceService";
import { militiaService } from "./militiaService";
import { buildLearnerProfile, LearnerProfile, reconcileLearnerProfile } from "../utils/learnerProfile";
import { withBoundedRetry, withLoadTimeout } from "../utils/loadState";

// Hồ sơ thống nhất từ máy chủ: ưu tiên endpoint tổng hợp; khi máy chủ chưa
// có endpoint đó (bản triển khai cũ), tổng hợp từ chính các nguồn máy chủ
// đã có (nhiệm vụ, hồ sơ chất lượng, thành tích, tiến độ/lượt luyện/xem lại
// đã đồng bộ, lịch sử kiểm tra). Không dùng dữ liệu chỉ lưu trên thiết bị
// làm kết quả chính thức; phần nào chưa tải được ghi rõ trong `unavailable`
// thay vì hiển thị như "chưa có".
export interface LearnerProfileFallback {
  topics?: any[]; progress?: any[]; quizAttempts?: any[]; examAttempts?: any[];
  exams?: any[]; remoteResults?: any[];
}

const rowsOf = (value: any): any[] =>
  Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : [];

export const learnerProfileService = {
  async load(userId: string, fallback: LearnerProfileFallback = {}): Promise<LearnerProfile> {
    try {
      const profile = await withLoadTimeout(apiClient.get<LearnerProfile>("/api/learner/profile"), 4000, "hồ sơ tổng hợp");
      if (profile && Array.isArray(profile.practiceHistory) && Array.isArray(profile.officialResults)) {
        // Một nguồn attempts duy nhất: chi tiết trong hồ sơ tổng hợp được
        // bổ sung attempts máy chủ đã tải, rồi summary tính lại từ chính
        // danh sách đó. Aggregate không attemptId không thành lượt giả.
        return reconcileLearnerProfile(profile, {
          userId,
          topics: fallback.topics,
          progress: fallback.progress,
          quizAttempts: fallback.quizAttempts,
          examAttempts: fallback.examAttempts,
          exams: fallback.exams,
          remoteResults: fallback.remoteResults,
        });
      }
    } catch {
      // Máy chủ cũ chưa có endpoint tổng hợp: chuyển sang tổng hợp bên dưới.
    }

    const unavailable: string[] = [];
    const token = apiClient.getAuthToken() || "";
    // Mỗi nguồn có hạn chờ + một lần thử lại lỗi tạm thời: một nguồn treo
    // không giữ toàn bộ hồ sơ ở trạng thái đồng bộ vô hạn, và lỗi thật vẫn
    // được ghi đúng tên mục trong `unavailable` (không giấu cảnh báo).
    const settle = async <T,>(label: string, request: () => Promise<T>, empty: T): Promise<T> => {
      try {
        return await withBoundedRetry(
          () => withLoadTimeout(request(), 7000, label),
          { maxAttempts: 2, delaysMs: [500] },
        );
      } catch { unavailable.push(label); return empty; }
    };

    const [assignments, qualityRecords, achievements, examHistory, sessions] = await Promise.all([
      settle("nhiệm vụ học tập", () => apiClient.get<any>("/api/learning/my-assignments").then(rowsOf), [] as any[]),
      settle("bài thu hoạch/nhận xét", () => educationQualityService.loadRemoteRecords(), [] as any[]),
      settle("thành tích đã công bố", () => apiClient.get<any>("/api/achievements/mine").then(rowsOf), [] as any[]),
      settle("kết quả kiểm tra", () => examService.getExamHistory(), [] as any[]),
      settle("điểm danh học tập trung", () => militiaService.centralizedSessions().then((v:any)=>rowsOf(v?.items ? v : {items:v?.sessions || v})), [] as any[])
    ]);

    let progress = fallback.progress || [];
    let quizAttempts = fallback.quizAttempts || [];
    let reviews: any[] = [];
    if (token) {
      const [remoteProgress, remoteAttempts, remoteReviews] = await Promise.all([
        settle("tiến độ học tập", () => persistenceService.getProgress(token), null as any),
        settle("lịch sử tự luyện", () => persistenceService.listQuizAttempts(token), null as any),
        settle("nội dung xem lại bài đã nộp", () => persistenceService.listReviews(token), null as any)
      ]);
      if (remoteProgress) progress = remoteProgress.map((p: any) => ({ ...p, userId }));
      if (remoteAttempts) quizAttempts = remoteAttempts.map((q: any) => ({ ...q, userId }));
      if (remoteReviews) reviews = remoteReviews;
    } else {
      unavailable.push("tiến độ/lịch sử đã đồng bộ");
    }

    return buildLearnerProfile({
      userId,
      topics: fallback.topics, exams: fallback.exams,
      assignments, progress, quizAttempts,
      examAttempts: examHistory.length ? examHistory : (fallback.examAttempts || []),
      qualityRecords, achievements, reviews, sessions,
      remoteResults: fallback.remoteResults,
      source: "backend-aggregated", unavailable
    });
  }
};

export default learnerProfileService;
