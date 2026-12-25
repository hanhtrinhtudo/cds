import { AccountStatus, Exam, ExamAttempt, LearningProgress, LearningTopic, QuizAttempt, User, UserRole } from "../../../types";
import { AnalyticsEventRecord, AnalyticsSummary, PEQIResult } from "../../../services/analyticsService";

export type ForceTab = "militia" | "militia_accounts" | "overview" | "roster" | "profile" | "approval" | "permissions";

export interface LearnerProfileData {
  summary: AnalyticsSummary;
  peqi: PEQIResult | null;
  events: AnalyticsEventRecord[];
}

export type ProfileLoadState = "loading" | "live" | "unavailable";

export interface ForceSharedProps {
  currentUser?: User;
  users: User[];
  topics: LearningTopic[];
  exams?: Exam[];
  progress: LearningProgress[];
  quizAttempts?: QuizAttempt[];
  examAttempts?: ExamAttempt[];
  units: Array<{ id: string; name: string }>;
  onUpdateUserStatus: (userId: string, status: AccountStatus) => void;
  onChangeUserRole?: (userId: string, role: UserRole) => Promise<void>;
  onChangeUserUnit?: (userId: string, unit: string) => Promise<void>;
}

export interface ProfileSectionProps {
  user: User;
  data: LearnerProfileData;
  state: ProfileLoadState;
}

