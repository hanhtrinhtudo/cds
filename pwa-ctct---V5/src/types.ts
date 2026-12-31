export enum UserRole {
  GUEST = "guest",
  MEMBER = "member",
  INSTRUCTOR = "instructor",
  POLITICAL_OFFICER = "political_officer",
  LEADER = "leader",
  ADMIN = "admin",
}

export enum AccountStatus {
  PENDING = "pending",
  ACTIVE = "active",
  SUSPENDED = "suspended",
  REJECTED = "rejected",
}

export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  avatar: string;
  unitId: string;
  organizationId?: string;
  organizationName?: string;
  organizationPath?: string;
  scopeLevel?: string;
  username?: string;
  birthYear?: number;
  villageId?: string;
  village?: string;
  militiaCategory?: string;
  forceStatus?: string;
  position?: string;
  joinedForceAt?: string;
  note?: string;
  passwordChangedAt?: string;
  managementScopes?: string[];
  isPartyMember?: boolean;
  forceHistory?: Array<{ changedAt: string; changedBy?: string; fromVillageId?: string; toVillageId?: string; fromCategory?: string; toCategory?: string; fromStatus?: string; toStatus?: string; note?: string }>;
  role: UserRole;
  accountStatus: AccountStatus;
  mustChangePassword?: boolean;
  activationStatus?: "pending_handover" | "ready" | "activated";
  handoverConfirmedAt?: string;
  handoverConfirmedBy?: string;
  activationExpiresAt?: string;
  activationCodeHash?: string;
  activationCodeSalt?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string;
}

export interface UserAuthRecord extends User {
  passwordHash: string;
}

export interface Unit {
  id: string;
  name: string;
  type: string;
  parentUnitId?: string;
  description: string;
}

export enum TopicCategory {
  POLITICAL = "Giáo dục chính trị",
  LEGAL = "Phổ biến giáo dục pháp luật",
  MILITARY_DISCIPLINE = "Kỷ luật Quân đội",
  PARTY_WORK = "Công tác Đảng, công tác chính trị",
  CURRENT_AFFAIRS = "Thời sự chính trị",
  REGULATIONS = "Quy định điều lệnh",
  PUBLIC_LEGAL = "Pháp luật đại chúng"
}

export enum LearningStatus {
  NOT_STARTED = "not_started",
  IN_PROGRESS = "in_progress",
  COMPLETED = "completed",
  NEED_REVIEW = "need_review",
}

export interface LearningTopic {
  id: string;
  topicId?: string;
  title: string;
  category: TopicCategory;
  description: string;
  objective: string;
  content: string; // Detail reading content or scenario explanation
  contentType: "document" | "video" | "pdf" | "slide";
  estimatedMinutes: number;
  required: boolean;
  deadline?: string;
  status?: LearningStatus;
  difficulty: "Dễ" | "Trung bình" | "Khó";
  tags: string[];
  references: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  videoUrl?: string; // placeholder text or video id
  pdfUrl?: string; // placeholder text or doc id
  assignedUnitIds?: string[];
  assignedUserIds?: string[];
  assignedVillageIds?: string[];
  assignedMilitiaCategories?: string[];
  assignmentScope?: "all" | "village" | "category" | "village_category" | "users";
  editorialStatus?: "draft" | "reviewing" | "approved" | "published" | "needs_update";
  situation?: string;
  discussionQuestions?: string[];
  version?: string;
  source?: string;
  versionLabel?: string;
  lessonFile?: { fileId: string; fileName?: string; fileMime?: string; fileSize?: number; fileExt?: string };
  reflectionRequired?: boolean;
  reflectionReviewRequired?: boolean;
  quizRequired?: boolean;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewDueAt?: string;
}

export interface LearningProgress {
  id: string;
  userId: string;
  topicId: string;
  status: LearningStatus;
  progressPercent: number;
  startedAt: string;
  completedAt?: string;
  lastAccessedAt: string;
  needReview: boolean;
  scoreImpact?: number;
}

export enum QuestionType {
  SINGLE = "single",
  MULTIPLE = "multiple",
  TRUE_FALSE = "true_false",
  SCENARIO = "scenario",
}

export interface Question {
  id: string;
  topicId: string;
  type: QuestionType;
  questionText: string;
  options: string[];
  correctAnswers: number[]; // Index of correct option(s)
  explanation: string;
  difficulty: "Dễ" | "Trung bình" | "Khó";
  reference: string;
  tags: string[];
  /** Phân biệt ngân hàng câu hỏi: bài giảng/chuyên đề, nguồn, phiên bản,
   *  loại đánh giá được phép dùng. Thiếu = chưa ghi, không tự suy diễn. */
  lessonId?: string;
  lessonTitle?: string;
  topicTitle?: string;
  source?: string;
  versionLabel?: string;
  assessmentTypes?: Array<"review" | "mock" | "official">;
  bankStatus?: "draft" | "approved" | "published" | "retired";
  createdBy?: string;
  history?: Array<{ action: string; at: string; by: string; from?: string; reviewNote?: string }>;
}

export interface QuizAttempt {
  id: string;
  userId: string;
  quizType: "topic" | "random" | "weak" | "scenario" | "remediation";
  topicId?: string;
  startedAt: string;
  submittedAt?: string;
  score: number; // 0 to 10
  correctCount: number;
  wrongCount: number;
  totalQuestions: number;
  answers: { [questionId: string]: number[] }; // Key questionId, value array of chosen option indexes
  status: "in_progress" | "submitted";
  assessmentType?: "review" | "mock" | "official";
  gradedByBackend?: boolean;
  classification?: string;
  assignmentId?: string;
  sessionId?: string;
  /** Bộ câu đã phục vụ cho lượt này; máy chủ chấm đúng bộ này. */
  questionIds?: string[];
  skipCount?: number;
  lessonVersion?: string;
  materialQuestions?: Array<{id:string;options:string[];correctIndex:number}>;
}

export interface Exam {
  id: string;
  title: string;
  description: string;
  topicIds: string[];
  durationMinutes: number;
  /** Số câu sẽ cấp; 0 = chưa xác định/không hợp lệ (không mặc định 50). */
  questionCount: number;
  /** Số câu cấu hình riêng của kỳ (totalOverride ngân hàng), nếu có. */
  totalOverride?: number | null;
  configuredQuestionCount?: number | null;
  actualQuestionCount?: number | null;
  eligibleQuestionCount?: number | null;
  questionCountValid?: boolean;
  targets?: Array<{ key: string; label: string; questionCount?: number | null }>;
  startDate: string;
  endDate: string;
  passingScore: number; // e.g., 5.0 or 7.0 or 8.0 (scale of 10)
  allowReview: boolean;
  status: "active" | "inactive" | "expired";
  lifecycleStatus?: "draft" | "approved" | "scheduled" | "published" | "archived";
  assessmentType?: "mock" | "official";
  assignedUserIds?: string[];
  assignedVillageIds?: string[];
  assignedMilitiaCategories?: string[];
  assignmentScope?: "all" | "village" | "category" | "village_category" | "users";
  approvedBy?: string;
  approvedAt?: string;
  publishedAt?: string;
  createdBy: string;
  /** FIX-01: stable per-attempt idempotency key for exam creation.
   *  Retained across retries of the same form attempt so a double
   *  submit / lost response cannot create a duplicate exam. */
  operationId?: string;
  /** Server-side SHA-256 fingerprint of the create payload (Express). */
  operationFingerprint?: string;
}

export interface ExamAttempt {
  id: string;
  examId: string;
  userId: string;
  startedAt: string;
  submittedAt?: string;
  score: number; // 0 to 10
  correctCount: number;
  wrongCount: number;
  passed: boolean;
  status: "in_progress" | "submitted" | "graded" | "reviewed" | "expired";
  assessmentType?: "mock" | "official";
  totalQuestions?: number;
  gradedByBackend?: boolean;
  classification?: string; questionIds?: string[]; remediationAssignmentId?: string; baselineAttemptId?: string; skipCount?: number;
  username?: string; userName?: string; unit?: string; forceStatus?: string;
  kind?: string; retakeEligible?: boolean;
  answers: { [questionId: string]: number[] };
  /** Frozen served set; backend grades this snapshot, never a re-drawn bank. */
  questionSnapshot?: Question[];
}

export interface News {
  id: string;
  title: string;
  category: string;
  summary: string;
  content: string;
  imageUrl?: string;
  source?: string;
  externalUrl?: string;
  visibility: "public" | "internal";
  status: "draft" | "published";
  authorId: string;
  publishedAt: string;
  createdAt: string;
}

export interface AIChatMessage {
  id: string;
  userId: string;
  topicId?: string;
  role: "user" | "model";
  content: string;
  createdAt: string;
  safetyLevel?: string;
  referenceUsed?: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: "info" | "warning" | "success" | "exam";
  read: boolean;
  createdAt: string;
}

export interface LearningSection {
  id: string;
  topicId: string;
  title: string;
  content: string;
  order: number;
  required: boolean;
}

export interface LearningAssignment {
  id: string;
  topicId: string;
  assignedToUserId?: string;
  assignedToUnitId?: string;
  assignedVillageId?: string;
  assignedMilitiaCategory?: string;
  assignmentScope?: "all" | "village" | "category" | "village_category" | "users";
  assignedBy: string;
  required: boolean;
  deadline?: string;
  status: "pending" | "completed" | "overdue";
  participantStatus?: "not_started"|"in_progress"|"completed"|"overdue"|"exempt"|"deferred"|"equivalent";
  progressPercent?: number; completedAt?: string; completionSource?: string;
  decisionReason?: string; decisionBy?: string; decisionAt?: string; deferredUntil?: string;
  history?: Array<Record<string,unknown>>; topicTitle?: string; learnerName?: string; note?: string; version?: number; sourceAttemptId?: string; remediation?: boolean; remediationBasis?: string; guidance?: string; retestExamId?: string; effectiveDeadline?: string; businessStatus?: string;
  planId?: string; planVersion?: string; lessonId?: string; lessonVersion?: string; operationId?: string;
  createdAt: string; updatedAt?: string;
}

export interface ExamAnswer {
  id: string;
  examAttemptId: string;
  questionId: string;
  selectedAnswers: number[];
  isCorrect: boolean;
  answeredAt: string;
}

export interface ReportSnapshot {
  id: string;
  title: string;
  type: "personal" | "instructor" | "unit" | "admin";
  generatedBy: string;
  data: any;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: any;
  createdAt: string;
}

export interface QualityReflection {
  id: string;
  userId: string;
  userName: string;
  topicId: string;
  topicTitle: string;
  situationResponse: string;
  commitment: string;
  createdAt: string;
  topicVersion?: string;
  assignmentId?: string;
  sessionId?: string;
  status?: "submitted" | "reviewed" | "returned";
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  version?: number;
}

export interface RemediationPlan {
  id: string;
  learnerId: string;
  learnerName: string;
  topicId: string;
  topicTitle: string;
  reason: string;
  action: string;
  dueDate: string;
  status: "planned" | "in_progress" | "retest" | "completed";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  unitName?: string;
  sourceAttemptId?: string;
  evidenceSummary?: string;
  evidenceRefs?: string;
  weakTopics?: string;
  baselineScore?: number;
  baselineAttemptId?: string;
  reviewAssignmentId?: string;
  retestAttemptId?: string;
  afterScore?: number;
  completionEvidence?: string;
  version?: number;
}

export interface ComprehensiveAssessment {
  id: string;
  learnerId: string;
  learnerName: string;
  period: string;
  mission?: number;
  result?: string;
  evidence: string;
  sourceRefs?: string;
  unitName?: string;
  version?: number;
  assessorName: string;
  createdAt: string;
}

export interface EffectivenessSnapshot {
  id: string;
  cohort: string;
  phase: "baseline" | "follow_up";
  measuredAt: string;
  completionRate?: number;
  knowledgeScore?: number;
  missionScore?: number;
  periodStart?: string;
  periodEnd?: string;
  source?: string;
  completionNumerator?: number;
  completionDenominator?: number;
  knowledgeScoreSum?: number;
  knowledgeCount?: number;
  remediationNumerator?: number;
  remediationDenominator?: number;
  remediationRate?: number;
  attendanceNumerator?: number;
  attendanceDenominator?: number;
  attendanceRate?: number;
  note: string;
  version?: number;
  createdBy: string;
}

export interface RecognitionRecord {
  id: string;
  nomineeId?: string;
  nomineeName: string;
  period?: string;
  basis?: string;
  sourceRefs?: string;
  version?: number;
  category: string;
  evidence: string;
  status: "proposed" | "approved" | "announced" | "revoked";
  proposedBy: string;
  createdAt: string;
}

export interface EducationQualityRecords {
  reflections: QualityReflection[];
  remediationPlans: RemediationPlan[];
  assessments: ComprehensiveAssessment[];
  effectiveness: EffectivenessSnapshot[];
  recognitions: RecognitionRecord[];
}

export type {
  Organization,
  OrganizationAlias,
  OrganizationAuditEntry,
  OrganizationMigrationResult,
  OrganizationResolveResult,
  OrganizationScope,
  OrganizationScopeLevel,
  OrganizationStats,
  OrganizationStatus,
  OrganizationTreeNode,
  OrganizationType,
  UserOrganization
} from "./types/organization";
