import { apiClient } from "./apiClient";
import { isLegacyAppsScriptAuthMode } from "./authService";
import { examService } from "./examService";
import { extractLeaderboardRows, normalizeLeaderboardRow } from "../utils/leaderboard";

export interface PersonalReport {
  completionRate: number | null;
  completionNumerator?: number | null;
  completionDenominator?: number | null;
  completedCount: number | null;
  avgScore: number | null;
  weakTopics: string[];
  recommendations: string[];
  examAttemptsCount: number | null;
  passedExamsCount: number | null;
}

export interface InstructorReport {
  totalLearners: number;
  avgCompletionRate: number;
  totalQuizzesTaken: number;
  inactiveLearnersCount: number;
  inactiveLearners: string[];
}

export interface UnitReport {
  id: string;
  name: string;
  count: number;
  completionRate: number;
}

export interface AdminReport {
  totalUsers: number;
  pendingUsers: number;
  activeUsers: number;
  totalTopics: number;
  totalExams: number;
  totalLogs: number;
}

export interface RankingEntry {
  rank: number;
  userId: string;
  fullName: string;
  unitId: string;
  unitName: string;
  points: number;
  completionRate: number;
}

export const reportService = {
  async getRankings(): Promise<RankingEntry[]> {
    if (isLegacyAppsScriptAuthMode()) { const payload = await examService.getLeaderboard({ scope: "user", limit: 50 }); return extractLeaderboardRows(payload).map((row, i) => { const r = normalizeLeaderboardRow(row, i); return { rank: r.rank, userId: r.userId, fullName: r.fullName, unitId: r.unitId, unitName: r.unitName, points: r.points, completionRate: r.completionRate }; }); }
    return apiClient.get<RankingEntry[]>("/api/rankings");
  },
  async getPersonalReport(): Promise<PersonalReport> {
    if (isLegacyAppsScriptAuthMode()) {
      // Nguồn legacy không có endpoint báo cáo cá nhân đã xác nhận; không bịa
      // 70%/1 bài/0 điểm và không trộn điểm thi thử vào điểm chính thức.
      return { completionRate: null, completionNumerator: null, completionDenominator: null, completedCount: null, avgScore: null, weakTopics: [], recommendations: [], examAttemptsCount: null, passedExamsCount: null };
    }
    return apiClient.get<PersonalReport>("/api/reports/personal");
  },

  async getInstructorReport(): Promise<InstructorReport> {
    return apiClient.get<InstructorReport>("/api/reports/instructor");
  },

  async getUnitReport(): Promise<UnitReport[]> {
    return apiClient.get<UnitReport[]>("/api/reports/unit");
  },

  async getAdminReport(): Promise<AdminReport> {
    return apiClient.get<AdminReport>("/api/reports/admin");
  }
};
export default reportService;
