import { User, UserRole, AccountStatus, LearningTopic, Exam, ExamAttempt } from "../types";
import { canManageMilitiaForce as canManageMilitiaForceByScope, canViewMilitiaPerson } from "../utils/militiaCatalog";
import { canonicalRole } from "../utils/roleCatalog";
import { examWindowTime, resolveExamQuestionCount } from "../utils/examMeta";

export type AppRole = "learner" | "instructor" | "political_officer" | "leader" | "admin" | "guest";

export const permissionService = {
  isActive(user: User | null): boolean {
    return !!user && user.accountStatus === AccountStatus.ACTIVE;
  },

  roleOf(user: User | null): AppRole {
    if (!user) return "guest";
    // Chuẩn hóa cả giá trị cũ còn trong localStorage/response chưa qua mapper.
    // `chi-huy` cũ = chính trị viên; leader chỉ từ token tường minh.
    switch (canonicalRole(user.role)) {
      case UserRole.ADMIN: return "admin";
      case UserRole.LEADER: return "leader";
      case UserRole.POLITICAL_OFFICER: return "political_officer";
      case UserRole.INSTRUCTOR: return "instructor";
      case UserRole.MEMBER: return "learner";
      default: return "guest";
    }
  },

  /** Mục khu vực chỉ huy theo vai trò — nguồn duy nhất cho menu AdminCommandShell. */
  adminSectionsFor(user: User | null): string[] {
    if (!this.isManagement(user)) return [];
    switch (this.roleOf(user)) {
      case "admin": return ["overview","plan","education","exams","force","quality","reports","system"];
      case "leader": return ["overview","plan","exams","force","quality","reports"];
      default: return ["overview","plan","education","exams","force","quality","reports"];
    }
  },

  isLearner(user: User | null): boolean {
    return this.isActive(user) && this.roleOf(user) === "learner";
  },

  isManagement(user: User | null): boolean {
    return this.isActive(user) && ["instructor", "political_officer", "leader", "admin"].includes(this.roleOf(user));
  },

  isLeader(user: User | null): boolean {
    return this.isActive(user) && this.roleOf(user) === "leader";
  },

  hasPermission(user: User | null, permission: string): boolean {
    if (!this.isActive(user)) return false;
    const role = this.roleOf(user);
    const management = this.isManagement(user);
    const politicalOrAdmin = role === "political_officer" || role === "admin";
    const instructorOrAdmin = role === "instructor" || role === "admin";

    switch (permission) {
      case "view_own_quality":
      case "submit_reflection":
      case "propose_recognition":
      case "export_personal_report":
        return role !== "guest";
      case "view_unit_quality":
      case "view_reports":
      case "export_unit_report":
        return management;
      case "manage_remediation":
      case "assess_learners":
        return ["instructor", "political_officer", "admin"].includes(role);
      case "measure_effectiveness":
      case "approve_recognition":
      case "approve_accounts":
      case "publish_news":
        return politicalOrAdmin || role === "leader";
      case "view_audit_logs":
        return politicalOrAdmin;
      case "manage_militia_force":
      case "view_militia_details":
        return canManageMilitiaForceByScope(user);
      case "manage_users":
      case "manage_system":
        return role === "admin";
      case "manage_learning":
      case "manage_exams":
        return instructorOrAdmin;
      case "review_content":
        return ["instructor", "political_officer", "admin"].includes(role);
      case "approve_content":
        return politicalOrAdmin || role === "leader";
      case "take_exams":
        return role === "learner";
      default:
        return false;
    }
  },

  canAccessRoute(user: User | null, route: string): boolean {
    if (!this.isActive(user)) return false;
    switch (route) {
      case "dashboard":
      case "learning":
      case "quality":
      case "quiz":
      case "exams":
      case "legal":
      case "news":
      case "news_detail":
      case "aitutor":
      case "ranking":
        return true;
      case "admin":
      case "reports":
        return this.isManagement(user);
      default:
        return false;
    }
  },

  canManageTopic(user: User | null, topic?: LearningTopic): boolean {
    void topic;
    return this.hasPermission(user, "manage_learning") || this.hasPermission(user, "review_content");
  },

  canViewUserResult(user: User | null, targetUserId: string): boolean {
    if (!this.isActive(user)) return false;
    if (user!.id === targetUserId) return true;
    // Phạm vi đơn vị vẫn phải được máy chủ kiểm tra; giao diện chỉ mở cho vai trò quản lý.
    return this.isManagement(user);
  },

  canStartExam(user: User | null, exam: Exam): boolean {
    if (!this.isLearner(user)) return false;
    const isPublished = exam.lifecycleStatus === "published" || exam.status === "active";
    if (!isPublished) return false;
    // R01/R03: số câu chưa xác định/không hợp lệ thì không mở được;
    // mốc không giới hạn/không hợp lệ/sentinel không chặn theo năm năm tối đa JS.
    if (!resolveExamQuestionCount(exam as any).valid) return false;
    const now = Date.now();
    const start = examWindowTime(exam.startDate);
    const end = examWindowTime(exam.endDate);
    if ((start !== null && now < start) || (end !== null && now > end)) return false;
    return true;
  },

  canSubmitExamAttempt(user: User | null, attempt: ExamAttempt): boolean {
    if (!this.isLearner(user)) return false;
    if (user!.id !== attempt.userId) return false;
    if (attempt.status !== "in_progress") return false;
    return true;
  },

  canViewReport(user: User | null, reportScope: string): boolean {
    if (!this.isActive(user)) return false;
    switch (reportScope) {
      case "personal":
        return true;
      case "instructor":
      case "unit":
        return this.isManagement(user);
      case "admin":
        return this.roleOf(user) === "admin";
      default:
        return false;
    }
  },

  canViewReports(user: User | null): boolean {
    return this.hasPermission(user, "view_reports");
  },

  canManageMilitiaForce(user: User | null): boolean {
    return this.isActive(user) && canManageMilitiaForceByScope(user);
  },

  canViewMilitiaDetails(user: User | null, target?: User | null): boolean {
    if (!this.isActive(user)) return false;
    if (!target) return this.canManageMilitiaForce(user);
    return canViewMilitiaPerson(user, target);
  },

  canManageUsers(user: User | null): boolean {
    return this.hasPermission(user, "manage_users");
  },

  canApproveAccounts(user: User | null): boolean {
    return this.hasPermission(user, "approve_accounts");
  },

  canManageLearning(user: User | null): boolean {
    return this.hasPermission(user, "manage_learning");
  },

  canPublishNews(user: User | null): boolean {
    return this.hasPermission(user, "publish_news");
  },

  canViewAuditLogs(user: User | null): boolean {
    return this.hasPermission(user, "view_audit_logs");
  },

  canTakeExams(user: User | null): boolean {
    return this.hasPermission(user, "take_exams");
  },

  canManageExams(user: User | null): boolean {
    return this.hasPermission(user, "manage_exams");
  },
  canManageQuestionBank(user: User | null): boolean { return this.isActive(user) && ["admin","instructor","political_officer"].includes(this.roleOf(user)); },
  canTransitionQuestionBank(user: User | null): boolean { return this.isActive(user) && ["admin","political_officer"].includes(this.roleOf(user)); },

  canViewUnitQuality(user: User | null): boolean {
    return this.hasPermission(user, "view_unit_quality");
  },

  canManageRemediation(user: User | null): boolean {
    return this.hasPermission(user, "manage_remediation");
  },

  canAssessLearners(user: User | null): boolean {
    return this.hasPermission(user, "assess_learners");
  },

  canMeasureEffectiveness(user: User | null): boolean {
    return this.hasPermission(user, "measure_effectiveness");
  },

  canApproveRecognition(user: User | null): boolean {
    return this.hasPermission(user, "approve_recognition");
  }
};

export default permissionService;
