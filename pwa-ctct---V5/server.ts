import express from "express";
import path from "path";
import crypto from "crypto";
import { gradeAnswers, classifyOfficialScore, summarizeAttempts } from "./src/utils/assessment";
import { eligibleExamQuestions, examSubmitDecision, gradeExamSnapshot, normalizeBankStatus, normalizeQuestionBankInput, paginateQuestionBank, questionBankEditError, questionBankTransitionError, questionBankValidationIssues, redactSnapshotForLearner, snapshotExamQuestions, validSnapshotAnswers } from "./src/utils/questionBank.ts";
import { ACHIEVEMENT_LABELS, ACHIEVEMENT_TYPES, achievementStats, achievementSummary } from "./src/utils/achievements";
import { analyzeRemediation, findRemediationAssignment, selectRemediationComparison, validateRetestStart, validExamAnswers } from "./src/utils/remediation.ts";
import { participationRate, effectiveStatus, effectiveDeadline, paginate, validDate, canLearnerProgress, completionEvidence } from "./src/utils/learningParticipation";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { randomInt } from "crypto";
import jwt from "jsonwebtoken";
import { dbEngine } from "./src/db/dbEngine";
import { educationQualityRepository, assertOfficialPeriodOpen } from "./src/db/repositories/educationQualityRepository";
import { centralizedRepository } from "./src/db/repositories/centralizedRepository";
import { SESSION_TRANSITIONS, validSessionInput, sessionInScope, sessionReport, applyAttendance, attendanceIdempotentClaim, buildMakeupAssignment, syncMakeupCompletion, syncSessionCompletion, uniqueParticipants } from "./src/utils/centralizedSessions";
import { resolvePlanLessonTrace, legacyTopicTrace, assertAssignDeadline, assertExplicitRecipients, assertSessionCreate, assertSessionTransition, learnerCanSeeSession, operationIdOf, operationFingerprint, findOperation } from "./src/utils/assignSessionGuards";
import { decideExamCreateOperation, examCreateFingerprintSource } from "./src/utils/examCreateOperation";
import { generateAIText, getAIStatus, type AIMessage } from "./netlify/functions/aiProvider";
import { retrieveApprovedSources, sensitiveRequest, normalizeAIContext, aiRetrievalQuery, aiScopeForContext, relevantSourcesForContext, insufficientAIDataMessage, aiBoundaryRefusal, groundedAIAnswer, aiPromptForContext, sanitizeAIContextText, AI_GROUNDED_SYSTEM_INSTRUCTION } from "./src/utils/aiGuard";
import { buildLearnerProfile } from "./src/utils/learnerProfile";
import { gradePracticeAttempt, centralizedTransitionAllowed, qualityCounts } from "./src/utils/educationQualityRecords";
import { canonicalUnitName, isCanonicalUnitName } from "./src/utils/unitCatalog";
import { LoginRateLimiter, isTokenPasswordVersionCurrent, passwordVersion } from "./src/utils/authSessionPolicy";
import {
  MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE,
  PERSONAL_PASSWORD_POLICY_MESSAGE,
  isAllowedTemporaryPassword,
  isStrongPersonalPassword
} from "./src/utils/passwordPolicy";
import {
  DEFAULT_VILLAGES,
  FORCE_STATUSES,
  MILITIA_CATEGORIES,
  VillageCatalogItem,
  buildMilitiaMatrix,
  canManageMilitiaForce,
  foldVietnamese,
  generateUsername,
  isMilitiaPerson,
  normalizeForceStatus,
  normalizeMilitiaCategory,
  normalizePhone,
  parseDelimitedRows,
  resolveVillage,
  validateMilitiaImport
} from "./src/utils/militiaCatalog";
import { 
  User, UserRole, AccountStatus, LearningTopic, LearningStatus, 
  Question, QuizAttempt, Exam, ExamAttempt, ExamAnswer, News, Notification, 
  AIChatMessage, LearningAssignment, AuditLog, TopicCategory, QuestionType
} from "./src/types";

type RequestUser = Pick<
  User,
  | "id"
  | "fullName"
  | "email"
  | "phone"
  | "role"
  | "unitId"
  | "accountStatus"
  | "organizationName"
  | "username"
  | "managementScopes"
  | "villageId"
  | "militiaCategory"
>;
type LearnerQuestion = Omit<Question, "correctAnswers">;

declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// ----------------------------------------------------
// AUTHENTICATION MIDDLEWARE & HELPERS
// ----------------------------------------------------

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = "7d";
const JWT_ISSUER = "ai-chinh-tri-vien-so";
const JWT_AUDIENCE = "ai-chinh-tri-vien-so-web";

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters.");
}

const getBearerToken = (req: express.Request): string | null => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  return token || null;
};

const signAppToken = (user: User): string => {
  return jwt.sign(
    { role: user.role, accountStatus: user.accountStatus, pwdv: passwordVersion(user.passwordChangedAt) },
    JWT_SECRET,
    {
      subject: user.id,
      // Mỗi lần đăng nhập là một phiên độc lập: jti ngẫu nhiên tránh hai
      // token cấp trong cùng một giây (iat độ phân giải giây) giống hệt nhau.
      jwtid: crypto.randomUUID(),
      expiresIn: JWT_EXPIRES_IN,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithm: "HS256"
    } as jwt.SignOptions
  );
};

const getVerifiedAuthPayload = async (req: express.Request): Promise<jwt.JwtPayload | null> => {
  const token = getBearerToken(req);
  if (!token) return null;

  try {
    return jwt.verify(token, JWT_SECRET, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ["HS256"]
    }) as jwt.JwtPayload;
  } catch (error) {
    return null;
  }
};

const getAuthUser = async (req: express.Request): Promise<User | null> => {
  const payload = await getVerifiedAuthPayload(req);
  const authUserId = typeof payload?.sub === "string" ? payload.sub : null;
  if (!authUserId) return null;
  const user = (await dbEngine.getUserById(authUserId)) || null;
  if (!user) return null;
  // Thu hồi token cũ sau đổi/đặt lại mật khẩu bằng phiên bản mật khẩu
  // chính xác tới mili giây; token cấp cùng giây nhưng trước thời điểm đổi
  // vẫn bị từ chối vì pwdv không khớp passwordChangedAt hiện tại.
  if (!isTokenPasswordVersionCurrent(payload?.pwdv, user.passwordChangedAt)) {
    return null;
  }
  return user;
};

const attachRequestUser = (req: express.Request, user: User) => {
  req.user = {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    unitId: user.unitId,
    accountStatus: user.accountStatus,
    organizationName: user.organizationName,
    username: user.username,
    managementScopes: user.managementScopes,
    villageId: user.villageId,
    militiaCategory: user.militiaCategory
  };
};

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginRateLimiter = new LoginRateLimiter(LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);

const getLoginAttemptKey = (req: express.Request, login: string) => `${req.ip}:${login.toLowerCase()}`;

const isLoginRateLimited = (key: string): boolean => loginRateLimiter.isLimited(key);
const recordLoginFailure = (key: string) => loginRateLimiter.recordFailure(key);

const assertPersonalPasswordPolicy = (password: string) => {
  if (!isStrongPersonalPassword(password)) {
    throw new Error(PERSONAL_PASSWORD_POLICY_MESSAGE);
  }
};

/**
 * Chỉ truyền allowMilitiaSharedPassword=true sau khi đã xác nhận tài khoản
 * đích thuộc lực lượng dân quân và người thao tác có phạm vi Ban CHQS.
 * Khi đó mật khẩu tạm chung 123456 được chấp nhận nhưng vẫn bắt buộc đổi
 * ở lần đăng nhập đầu; mọi ngữ cảnh khác phải dùng mật khẩu mạnh.
 */
const assertTemporaryPasswordPolicy = (
  password: string,
  allowMilitiaSharedPassword = false
) => {
  if (!isAllowedTemporaryPassword(password, allowMilitiaSharedPassword)) {
    throw new Error(
      allowMilitiaSharedPassword
        ? MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE
        : PERSONAL_PASSWORD_POLICY_MESSAGE
    );
  }
};

const sanitizeUser = (user: any) => { const { activationCodeHash, activationCodeSalt, passwordHash, salt, hash, ...safe } = user || {}; return safe; };
const toPublicLoginResponse = (user: User) => ({
  message: "Dang nhap thanh cong.",
  token: signAppToken(user),
  user: sanitizeUser(user)
});

// Permission Guard
const requireRole = (allowedRoles: UserRole[]) => {
  return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = await getAuthUser(req);
    if (!user) {
      return res.status(401).json({ error: "Yeu cau dang nhap chinh quy." });
    }
    if (user.accountStatus !== AccountStatus.ACTIVE) {
      return res.status(403).json({ error: "Tai khoan chua duoc phe duyet hoac dang bi khoa." });
    }
    if (user.mustChangePassword) {
      return res.status(403).json({ error: "Dong chi phai doi mat khau truoc khi tiep tuc." });
    }
    if (!allowedRoles.includes(user.role)) {
      return res.status(403).json({ error: "Dong chi khong co tham quyen thuc hien hanh dong nay." });
    }
    attachRequestUser(req, user);
    next();
  };
};

const requireActiveUser = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Yeu cau dang nhap chinh quy." });
  }
  if (user.accountStatus !== AccountStatus.ACTIVE) {
    return res.status(403).json({ error: "Tai khoan chua duoc phe duyet hoac dang bi khoa." });
  }
  if (user.mustChangePassword) {
    return res.status(403).json({ error: "Dong chi phai doi mat khau truoc khi tiep tuc." });
  }
  attachRequestUser(req, user);
  next();
};

const requireActiveMember = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Yeu cau dang nhap chinh quy." });
  }
  if (user.accountStatus !== AccountStatus.ACTIVE) {
    return res.status(403).json({ error: "Tai khoan chua duoc phe duyet hoac dang bi khoa." });
  }
  if (user.mustChangePassword) {
    return res.status(403).json({ error: "Dong chi phai doi mat khau truoc khi tiep tuc." });
  }
  if (user.role !== UserRole.MEMBER) {
    return res.status(403).json({ error: "Chi quan nhan hoc vien moi duoc thuc hien bai thi chinh thuc." });
  }
  attachRequestUser(req, user);
  next();
};

const canReadNewsItem = (item: News, user: User | null): boolean => {
  const canReadDraftOrArchived = !!user &&
    user.accountStatus === AccountStatus.ACTIVE &&
    [UserRole.ADMIN, UserRole.POLITICAL_OFFICER].includes(user.role);
  if (canReadDraftOrArchived) return true;

  if (item.status !== "published") return false;
  if (item.visibility === "public") return true;

  return !!user && user.accountStatus === AccountStatus.ACTIVE && item.visibility === "internal";
};

const redactQuestionForLearner = (question: Question): LearnerQuestion => {
  const { correctAnswers, ...safeQuestion } = question;
  return safeQuestion;
};

const redactQuestionsForLearner = (questions: Question[]): LearnerQuestion[] =>
  questions.map(redactQuestionForLearner);

const canManageTopicRecord = (user: RequestUser, topic: LearningTopic): boolean => {
  if (user.role === UserRole.ADMIN) return true;
  if (user.role !== UserRole.INSTRUCTOR) return false;
  return topic.createdBy === user.id ||
    topic.assignedUnitIds?.includes(user.unitId) ||
    topic.assignedUserIds?.includes(user.id) ||
    false;
};

const canManageExamRecord = (user: RequestUser, exam: Exam): boolean => {
  if (user.role === UserRole.ADMIN) return true;
  if (user.role !== UserRole.INSTRUCTOR) return false;
  return exam.createdBy === user.id;
};

const canAssignLearningTargets = async (
  user: RequestUser,
  assignedUnitIds: string[] = [],
  assignedUserIds: string[] = []
): Promise<boolean> => {
  if (user.role === UserRole.ADMIN) return true;
  if (user.role !== UserRole.INSTRUCTOR) return false;
  if (assignedUnitIds.some(unitId => unitId !== user.unitId)) return false;
  if (!assignedUserIds.length) return true;
  const allUsers = await dbEngine.getUsers();
  return assignedUserIds.every(userId => allUsers.some(target => target.id === userId && target.unitId === user.unitId));
};

const canUseTopicsForExam = async (user: RequestUser, topicIds: string[]): Promise<boolean> => {
  if (user.role === UserRole.ADMIN) return true;
  if (user.role !== UserRole.INSTRUCTOR) return false;
  const topics = await Promise.all(topicIds.map(topicId => dbEngine.getTopicById(topicId)));
  return topics.every(topic => !!topic && canManageTopicRecord(user, topic));
};


// ----------------------------------------------------
// MILITIA FORCE SCOPE (Ban CHQS xã Yên Thế)
// Quản lý dân quân là phạm vi riêng: chỉ admin/chính trị viên thuộc
// Ban CHQS xã Yên Thế hoặc được cấp managementScopes
// (militia_yen_the / ban_chqs_yen_the) mới xem/sửa chi tiết dân quân.
// Admin, chính trị viên, giảng viên thuộc 3 phòng không tự có quyền này.
// ----------------------------------------------------

const BAN_CHQS_UNIT = "Ban CHQS xã Yên Thế";
const MILITIA_MANAGEMENT_SCOPES = ["militia_yen_the", "ban_chqs_yen_the"];

type UnitRow = { id: string; name: string };

interface ActorContext {
  user: User;
  units: UnitRow[];
  organizationName: string;
  canManageMilitia: boolean;
}

/** Tên đơn vị chuẩn của một tài khoản, tra qua bảng units khi unit_id là UUID. */
const resolveOrganizationName = (user: User, units: UnitRow[] = []): string => {
  const unitById = units.find(unit => unit.id === user.unitId);
  const canonical = canonicalUnitName(user.organizationName || unitById?.name || user.unitId);
  return canonical === "Chưa xác định đơn vị" ? "" : canonical;
};

const withOrganization = (user: User, units: UnitRow[] = []): User => {
  const organizationName = resolveOrganizationName(user, units);
  return sanitizeUser({
    ...user,
    unitId: organizationName || user.unitId,
    organizationName: organizationName || user.organizationName
  });
};

/** Tài khoản có chi tiết dân quân (thôn/đối tượng) cần bảo vệ theo scope. */
const hasMilitiaDetail = (user: User): boolean =>
  Boolean(user.villageId || user.village || user.militiaCategory);

const isMilitiaUser = (user: User, units: UnitRow[] = []): boolean => {
  const presented = withOrganization(user, units);
  if (isMilitiaPerson(presented)) return true;
  // Có hồ sơ thôn/đối tượng nhưng đơn vị chưa xác định được (unit_id UUID
  // không tra được trong units): vẫn coi là dân quân để không lộ chi tiết.
  return hasMilitiaDetail(user) && !presented.organizationName;
};

const getActorContext = async (req: express.Request): Promise<ActorContext | null> => {
  const cached = (req as any).militiaActorContext as ActorContext | undefined;
  if (cached) return cached;
  const user = await getAuthUser(req);
  if (!user) return null;
  const units = await dbEngine.getUnits();
  const organizationName = resolveOrganizationName(user, units);
  const context: ActorContext = {
    user,
    units,
    organizationName,
    canManageMilitia: canManageMilitiaForce({ ...user, organizationName })
  };
  (req as any).militiaActorContext = context;
  return context;
};

/** Chỉ Ban CHQS scope: dùng cho mọi endpoint /api/militia/* quản trị. */
const requireMilitiaScope = async (
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => {
  const actor = await getActorContext(req);
  if (!actor) {
    return res.status(401).json({ error: "Yeu cau dang nhap chinh quy." });
  }
  if (actor.user.accountStatus !== AccountStatus.ACTIVE) {
    return res.status(403).json({ error: "Tai khoan chua duoc phe duyet hoac dang bi khoa." });
  }
  if (actor.user.mustChangePassword) {
    return res.status(403).json({ error: "Dong chi phai doi mat khau truoc khi tiep tuc." });
  }
  if (!actor.canManageMilitia) {
    return res.status(403).json({
      error:
        "Chi quan tri vien/chinh tri vien Ban CHQS xa Yen The hoac tai khoan duoc cap pham vi quan ly dan quan moi duoc thuc hien thao tac nay."
    });
  }
  attachRequestUser(req, actor.user);
  next();
};

/**
 * Che chi tiết dân quân khi người xem không có scope Ban CHQS:
 * bỏ thôn, đối tượng, trạng thái lực lượng, chức vụ, năm sinh, ghi chú,
 * lịch sử, tên đăng nhập và thông tin liên hệ; giữ họ tên/vai trò/đơn vị/
 * trạng thái tài khoản để quản trị hệ thống vẫn nhận diện được tài khoản.
 */
const redactMilitiaDetail = (user: User): User => {
  const {
    username,
    birthYear,
    villageId,
    village,
    militiaCategory,
    forceStatus,
    position,
    joinedForceAt,
    note,
    passwordChangedAt,
    managementScopes,
    forceHistory,
    ...rest
  } = user;
  return sanitizeUser({ ...rest, email: "", phone: "" });
};

const presentUserForActor = (actor: ActorContext, target: User): User => {
  const presented = withOrganization(target, actor.units);
  if (actor.user.id === target.id || actor.canManageMilitia || !hasMilitiaDetail(target)) {
    return presented;
  }
  return redactMilitiaDetail(presented);
};

/**
 * Chặn quản trị tài khoản dân quân bởi người không có scope Ban CHQS
 * (kể cả admin hệ thống thuộc 3 phòng). Trả true nếu đã chặn.
 */
const blockMilitiaTargetWithoutScope = async (
  req: express.Request,
  res: express.Response,
  target: User
): Promise<boolean> => {
  if (!hasMilitiaDetail(target)) return false;
  const actor = await getActorContext(req);
  if (actor && (actor.canManageMilitia || actor.user.id === target.id)) return false;
  res.status(403).json({
    error:
      "Tai khoan dan quan thuoc pham vi quan ly cua Ban CHQS xa Yen The. Dong chi chua duoc cap pham vi nay."
  });
  return true;
};

/** unit_id ghi cho tài khoản dân quân: UUID của Ban CHQS nếu có trong units. */
const resolveBanChqsUnitId = (units: UnitRow[]): string =>
  units.find(unit => canonicalUnitName(unit.name) === BAN_CHQS_UNIT)?.id || BAN_CHQS_UNIT;

/** Mật khẩu tạm riêng từng người, sinh bằng nguồn ngẫu nhiên an toàn. */
const generateTemporaryPassword = (): string => {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(14);
  const body = Array.from(bytes, byte => alphabet[byte % alphabet.length]).join("");
  return `Yt${body}7`;
};

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,}$/;

const normalizeUsername = (value: unknown): string =>
  foldVietnamese(value).replace(/\s+/g, "");

type MilitiaAssignmentScope = "all" | "village" | "category" | "village_category";

interface MilitiaTargetSelection {
  scope: MilitiaAssignmentScope;
  villageIds: string[];
  categories: string[];
  targets: User[];
}

/**
 * Resolve danh sách dân quân nhận giao học tập/kỳ thi phía máy chủ theo
 * phạm vi toàn lực lượng / thôn / đối tượng / thôn+đối tượng.
 * Chỉ gồm tài khoản đang hoạt động, chưa ra khỏi lực lượng.
 */
const resolveMilitiaTargets = async (
  body: any,
  villages: VillageCatalogItem[]
): Promise<{ selection?: MilitiaTargetSelection; error?: string }> => {
  const rawScope = String(body?.scope || body?.assignmentScope || "").trim();
  const villageInputs = [
    ...(Array.isArray(body?.villageIds) ? body.villageIds : []),
    ...(Array.isArray(body?.assignedVillageIds) ? body.assignedVillageIds : []),
    ...(body?.villageId ? [body.villageId] : []),
    ...(body?.assignedVillageId ? [body.assignedVillageId] : [])
  ];
  const categoryInputs = [
    ...(Array.isArray(body?.militiaCategories) ? body.militiaCategories : []),
    ...(Array.isArray(body?.assignedMilitiaCategories) ? body.assignedMilitiaCategories : []),
    ...(body?.militiaCategory ? [body.militiaCategory] : []),
    ...(body?.assignedMilitiaCategory ? [body.assignedMilitiaCategory] : [])
  ];

  const villageIds: string[] = [];
  for (const input of villageInputs) {
    const resolved = resolveVillage(input, villages).village;
    if (!resolved) return { error: `Thon/ban khong thuoc danh muc 12 thon/ban: ${input}` };
    if (!villageIds.includes(resolved.id)) villageIds.push(resolved.id);
  }
  const categories: string[] = [];
  for (const input of categoryInputs) {
    const category = normalizeMilitiaCategory(input);
    if (!category) return { error: `Nhom luc luong khong thuoc 6 nhom chuan: ${input}` };
    if (!categories.includes(category)) categories.push(category);
  }

  let scope: MilitiaAssignmentScope;
  if (["all", "village", "category", "village_category"].includes(rawScope)) {
    scope = rawScope as MilitiaAssignmentScope;
  } else if (villageIds.length && categories.length) {
    scope = "village_category";
  } else if (villageIds.length) {
    scope = "village";
  } else if (categories.length) {
    scope = "category";
  } else {
    scope = "all";
  }

  if ((scope === "village" || scope === "village_category") && !villageIds.length) {
    return { error: "Vui long chon thon/ban de giao theo thon." };
  }
  if ((scope === "category" || scope === "village_category") && !categories.length) {
    return { error: "Vui long chon nhom luc luong de giao theo nhom." };
  }
  if (scope === "village_category" && categories.includes("ban_chqs_standing")) {
    return { error: "Luc luong thuong truc Ban CHQS khong giao theo thon/ban; hay giao theo nhom luc luong." };
  }

  const units = await dbEngine.getUnits();
  const allUsers = await dbEngine.getUsers();
  const targets = allUsers
    .map(user => withOrganization(user, units))
    .filter(
      user =>
        isMilitiaUser(user, units) &&
        user.role !== UserRole.ADMIN && user.role !== UserRole.GUEST &&
        user.accountStatus === AccountStatus.ACTIVE &&
        normalizeForceStatus(user.forceStatus) !== "left_force"
    )
    .filter(user => {
      const villageMatch =
        !villageIds.length ||
        villageIds.includes(resolveVillage(user.villageId || user.village, villages).village?.id || "");
      const categoryMatch =
        !categories.length ||
        categories.includes(normalizeMilitiaCategory(user.militiaCategory) || "");
      if (scope === "all") return true;
      if (scope === "village") return villageMatch;
      if (scope === "category") return categoryMatch;
      return villageMatch && categoryMatch;
    });

  return { selection: { scope, villageIds, categories, targets } };
};

// ----------------------------------------------------
// 1. AUTHENTICATION MODULE
// ----------------------------------------------------

app.post("/api/auth/register", async (req, res) => {
  const { fullName, email, phone, password, unitId, unit, username } = req.body;
  const canonicalUnit = canonicalUnitName(unit || unitId);
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = normalizePhone(phone);
  const normalizedUsername = username ? normalizeUsername(username) : "";

  if (!fullName || !email || !password || !isCanonicalUnitName(canonicalUnit)) {
    return res.status(400).json({ error: "Vui long nhap day du: ho ten, email, mat khau va don vi." });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    return res.status(400).json({ error: "Dia chi email khong dung dinh dang." });
  }

  try {
    assertPersonalPasswordPolicy(password);
    const existing = await dbEngine.getUserByEmail(normalizedEmail);
    if (existing) {
      return res.status(400).json({ error: "Email nay da duoc su dung de dang ky." });
    }
    if (normalizedPhone && await dbEngine.getAuthUserByLogin(normalizedPhone)) {
      return res.status(400).json({ error: "So dien thoai nay da duoc su dung de dang ky." });
    }
    if (normalizedUsername) {
      if (!USERNAME_PATTERN.test(normalizedUsername)) {
        return res.status(400).json({ error: "Ten dang nhap khong dung dinh dang." });
      }
      if (await dbEngine.getAuthUserByLogin(normalizedUsername)) {
        return res.status(400).json({ error: "Ten dang nhap nay da duoc su dung." });
      }
    }

    const now = new Date().toISOString();
    const newUser: User = {
      id: crypto.randomUUID(),
      fullName,
      email: normalizedEmail,
      phone: normalizedPhone,
      avatar: "",
      unitId: canonicalUnit,
      organizationName: canonicalUnit,
      username: normalizedUsername || undefined,
      role: UserRole.MEMBER,
      accountStatus: AccountStatus.PENDING,
      mustChangePassword: false,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: ""
    };

    const passwordHash = await bcrypt.hash(password, 12);
    await dbEngine.addUser(newUser, passwordHash);

    await dbEngine.addAuditLog({
      userId: newUser.id,
      userName: newUser.fullName,
      action: "Dang ky tai khoan moi",
      entityType: "user",
      entityId: newUser.id,
      metadata: { unitId: canonicalUnit }
    });

    res.json({ message: "Dang ky thanh cong! Vui long cho can bo chi huy phe duyet tai khoan.", user: sanitizeUser(newUser) });
  } catch (error: any) {
    res.status(400).json({ error: error.message || "Dang ky that bai." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, phone, emailOrPhone, username, login: loginField, password } = req.body;
  const login = String(loginField || username || emailOrPhone || email || phone || "").trim();

  if (!login || !password || login.length > 254 || typeof password !== "string" || password.length > 256) {
    return res.status(400).json({ error: "Vui lòng nhập tài khoản và mật khẩu." });
  }

  const attemptKey = getLoginAttemptKey(req, login);
  if (isLoginRateLimited(attemptKey)) {
    return res.status(429).json({ error: "Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau 15 phút." });
  }

  try {
    const authUser = await dbEngine.getAuthUserByLogin(login);
    if (!authUser || !authUser.passwordHash) {
      recordLoginFailure(attemptKey);
      return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu." });
    }

    const passwordOk = await bcrypt.compare(password, authUser.passwordHash);
    if (!passwordOk) {
      recordLoginFailure(attemptKey);
      await dbEngine.addAuditLog({
        userId: authUser.id,
        userName: authUser.fullName,
        action: "Dang nhap that bai",
        entityType: "session",
        entityId: authUser.id,
        metadata: { reason: "invalid_credentials" }
      }).catch(() => undefined);
      return res.status(401).json({ error: "Sai tài khoản hoặc mật khẩu." });
    }

    if (authUser.accountStatus === AccountStatus.PENDING) {
      return res.status(403).json({ error: "Tài khoản đang chờ phê duyệt." });
    }
    if (authUser.accountStatus === AccountStatus.SUSPENDED) {
      return res.status(403).json({ error: "Tài khoản đang bị tạm khóa." });
    }
    if (authUser.accountStatus === AccountStatus.REJECTED) {
      return res.status(403).json({ error: "Tài khoản đã bị từ chối." });
    }

    const activationStatus = authUser.activationStatus || (authUser.mustChangePassword ? "pending_handover" : "activated");
    if (authUser.mustChangePassword && activationStatus !== "ready") return res.status(403).json({ error: "Tài khoản chưa được cán bộ quản lý xác nhận bàn giao trực tiếp.", code: "HANDOVER_NOT_CONFIRMED" });
    if (authUser.mustChangePassword && (!authUser.activationExpiresAt || Date.parse(authUser.activationExpiresAt) < Date.now())) {
      await dbEngine.updateUser(authUser.id, { activationStatus: "pending_handover", handoverConfirmedAt: undefined, handoverConfirmedBy: undefined, activationExpiresAt: undefined, activationCodeHash: undefined, activationCodeSalt: undefined });
      await dbEngine.addAuditLog({ userId: authUser.id, userName: authUser.fullName, action: "Cua so dang nhap lan dau het han", entityType: "user", entityId: authUser.id, metadata: { reason: "first_login_window_expired" } }).catch(() => undefined);
      return res.status(403).json({ error: "Thời gian đăng nhập lần đầu đã hết; liên hệ cán bộ quản lý xác nhận bàn giao lại.", code: "FIRST_LOGIN_WINDOW_EXPIRED" });
    }
    const updatedUser = await dbEngine.updateUser(authUser.id, { lastLoginAt: new Date().toISOString() });
    loginRateLimiter.clear(attemptKey);
    await dbEngine.addAuditLog({
      userId: updatedUser.id,
      userName: updatedUser.fullName,
      action: "Dang nhap he thong",
      entityType: "session",
      entityId: updatedUser.id,
      metadata: { lastLoginAt: updatedUser.lastLoginAt }
    });

    res.json(toPublicLoginResponse(updatedUser));
  } catch (error: any) {
    res.status(500).json({ error: error.message || "Đăng nhập thất bại." });
  }
});

app.get("/api/auth/me", async (req, res) => {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Chưa đăng nhập." });
  }
  if (user.accountStatus !== AccountStatus.ACTIVE) {
    return res.status(403).json({ error: "Tài khoản không hoạt động." });
  }
  attachRequestUser(req, user);
  res.json(sanitizeUser(user));
});

const passwordChangeLocks=new Map<string,Promise<void>>();
app.post("/api/auth/change-password", async (req, res) => {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Chưa đăng nhập." });
  }
  if (user.accountStatus !== AccountStatus.ACTIVE) {
    return res.status(403).json({ error: "Tài khoản không hoạt động." });
  }

  const { currentPassword, newPassword } = req.body;
  try {
    assertPersonalPasswordPolicy(newPassword);
    const authUser =
      (await dbEngine.getAuthUserById(user.id)) ||
      (user.email ? await dbEngine.getAuthUserByLogin(user.email) : undefined);
    if (!authUser || !authUser.passwordHash) {
      return res.status(401).json({ error: "Không tìm thấy tài khoản." });
    }
    if (user.mustChangePassword && user.activationStatus !== "ready") return res.status(403).json({ error: "Tài khoản chưa được cán bộ quản lý xác nhận bàn giao trực tiếp.", code: "HANDOVER_NOT_CONFIRMED" });
    if (user.mustChangePassword && (!user.activationExpiresAt || Date.parse(user.activationExpiresAt) < Date.now())) { await dbEngine.updateUser(user.id, { activationStatus: "pending_handover", handoverConfirmedAt: undefined, handoverConfirmedBy: undefined, activationExpiresAt: undefined, activationCodeHash: undefined, activationCodeSalt: undefined }); return res.status(403).json({ error: "Thời gian đăng nhập lần đầu đã hết; liên hệ cán bộ quản lý xác nhận bàn giao lại.", code: "FIRST_LOGIN_WINDOW_EXPIRED" }); }
    const passwordOk = await bcrypt.compare(currentPassword || "", authUser.passwordHash);
    if (!passwordOk) {
      return res.status(401).json({ error: "Mật khẩu hiện tại không đúng." });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ error: "Mật khẩu mới phải khác mật khẩu tạm/hiện tại." });
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await dbEngine.updateUserPassword(user.id, passwordHash, false, authUser.passwordHash);
    await dbEngine.updateUser(user.id, { activationStatus: "activated", activationExpiresAt: undefined, activationCodeHash: undefined, activationCodeSalt: undefined });
    const updatedUser = await dbEngine.getUserById(user.id);
    res.json(toPublicLoginResponse(updatedUser!));
  } catch (error: any) {
    res.status(error.status || 400).json({ error: error.message || "Đổi mật khẩu thất bại." });
  }
});

app.post("/api/auth/logout", async (req, res) => {
  const user = await getAuthUser(req);
  if (user) {
    await dbEngine.addAuditLog({
      userId: user.id,
      userName: user.fullName,
      action: "Dang xuat he thong",
      entityType: "session",
      entityId: user.id
    });
  }
  res.json({ message: "Đăng xuất thành công." });
});

// ----------------------------------------------------
// 2. USER MANAGEMENT MODULE
// ----------------------------------------------------

app.get("/api/users", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER, UserRole.INSTRUCTOR]), async (req, res) => {
  const actor = (await getActorContext(req))!;
  const users = await dbEngine.getUsers();
  // Người học không vào được endpoint này (requireRole). Admin hệ thống thấy
  // toàn bộ tài khoản nhưng chi tiết dân quân bị che nếu không có scope
  // Ban CHQS; chính trị viên/giảng viên chỉ thấy cùng đơn vị, chi tiết dân
  // quân cũng bị che khi không có scope. Có scope Ban CHQS thì thấy dân quân.
  const visible = users.filter(user => {
    if (actor.canManageMilitia && isMilitiaUser(user, actor.units)) return true;
    if (actor.user.role === UserRole.ADMIN) return true;
    const presented = withOrganization(user, actor.units);
    return presented.unitId === actor.organizationName && user.role !== UserRole.ADMIN;
  });
  res.json(visible.map(user => presentUserForActor(actor, user)));
});

app.get("/api/units", async (req, res) => {
  try {
    res.json(await dbEngine.getUnits());
  } catch (error: any) {
    res.status(503).json({ error: error.message || "Khong the ket noi co so du lieu." });
  }
});

app.post("/api/users", requireRole([UserRole.ADMIN]), async (req, res) => {
  const {
    fullName, email, phone, temporaryPassword, role, unitId, unit, accountStatus,
    username, managementScopes, villageId, village, militiaCategory, forceStatus,
    birthYear, position, joinedForceAt, note
  } = req.body;
  const canonicalUnit = canonicalUnitName(unit || unitId);
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedPhone = normalizePhone(phone);
  const normalizedUsername = username ? normalizeUsername(username) : "";
  const hasMilitiaFields = Boolean(villageId || village || militiaCategory);
  if (!fullName || (!email && !normalizedUsername) || !temporaryPassword || !role || !isCanonicalUnitName(canonicalUnit)) {
    return res.status(400).json({ error: "Vui long nhap day du thong tin nguoi dung va mat khau tam thoi." });
  }

  try {
    if (!Object.values(UserRole).includes(role) || role === UserRole.GUEST) {
      return res.status(400).json({ error: "Vai tro nguoi dung khong hop le." });
    }
    if (accountStatus && !Object.values(AccountStatus).includes(accountStatus)) {
      return res.status(400).json({ error: "Trang thai tai khoan khong hop le." });
    }
    const actor = (await getActorContext(req))!;
    if (hasMilitiaFields && !actor.canManageMilitia) {
      return res.status(403).json({
        error: "Chi Ban CHQS scope moi tao duoc tai khoan co ho so dan quan. Hay dung POST /api/militia/users/bulk."
      });
    }
    // 123456 chỉ được dùng khi tạo sẵn một tài khoản dân quân (người học,
    // có hồ sơ thôn/đối tượng) bởi quản trị viên có phạm vi Ban CHQS.
    assertTemporaryPasswordPolicy(
      temporaryPassword,
      hasMilitiaFields && role !== UserRole.ADMIN
    );
    if (normalizedUsername && !USERNAME_PATTERN.test(normalizedUsername)) {
      return res.status(400).json({ error: "Ten dang nhap khong dung dinh dang." });
    }
    const safeScopes = Array.isArray(managementScopes)
      ? managementScopes.filter((scope: string) => MILITIA_MANAGEMENT_SCOPES.includes(scope))
      : undefined;
    let villageProfile: Partial<User> = {};
    if (hasMilitiaFields) {
      const villages = await dbEngine.getVillages();
      const category = normalizeMilitiaCategory(militiaCategory);
      const resolvedVillage = category === "ban_chqs_standing" ? null : resolveVillage(villageId || village, villages).village;
      if (!category || (category !== "ban_chqs_standing" && category !== "standing_militia" && !resolvedVillage) || ((villageId || village) && category !== "ban_chqs_standing" && !resolvedVillage)) {
        return res.status(400).json({ error: "Thon/ban hoac nhom luc luong khong thuoc danh muc chuan." });
      }
      if (role !== UserRole.MEMBER && category !== "ban_chqs_standing") {
        return res.status(400).json({ error: "Chi luc luong thuong truc Ban CHQS moi duoc cap vai tro quan ly." });
      }
      villageProfile = {
        villageId: resolvedVillage?.id,
        village: resolvedVillage?.name,
        militiaCategory: category,
        forceStatus: normalizeForceStatus(forceStatus),
        birthYear: birthYear ? Number(birthYear) : undefined,
        position: position || undefined,
        joinedForceAt: joinedForceAt || undefined,
        note: note || undefined
      };
    }
    if (normalizedEmail && await dbEngine.getUserByEmail(normalizedEmail)) {
      return res.status(400).json({ error: "Email nay da ton tai." });
    }
    if (normalizedPhone && await dbEngine.getAuthUserByLogin(normalizedPhone)) {
      return res.status(400).json({ error: "So dien thoai nay da ton tai." });
    }
    if (normalizedUsername && await dbEngine.getAuthUserByLogin(normalizedUsername)) {
      return res.status(400).json({ error: "Ten dang nhap nay da ton tai." });
    }

    const now = new Date().toISOString();
    const user: User = {
      id: crypto.randomUUID(),
      fullName,
      email: normalizedEmail,
      phone: normalizedPhone,
      avatar: "",
      unitId: hasMilitiaFields ? resolveBanChqsUnitId(actor.units) : actor.units.find(u => u.name === canonicalUnit)?.id,
      organizationName: hasMilitiaFields ? BAN_CHQS_UNIT : canonicalUnit,
      username: normalizedUsername || undefined,
      managementScopes: safeScopes,
      ...villageProfile,
      role,
      accountStatus: accountStatus || AccountStatus.ACTIVE,
      activationStatus: "pending_handover",
      mustChangePassword: true,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: ""
    };

    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const created = await dbEngine.addUser(user, passwordHash);
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Tao tai khoan nguoi dung",
      entityType: "user",
      entityId: created.id,
      metadata: {
        role: created.role,
        unitId: created.unitId,
        username: created.username,
        managementScopes: created.managementScopes
      }
    });
    res.status(201).json(created);
  } catch (error: any) {
    res.status(400).json({ error: error.message || "Tao nguoi dung that bai." });
  }
});

app.get("/api/users/:id", requireActiveUser, async (req, res) => {
  const targetUser = await dbEngine.getUserById(req.params.id);
  if (!targetUser) return res.status(404).json({ error: "Không tìm thấy quân nhân." });
  
  const actor = (await getActorContext(req))!;
  const requestingUser = actor.user;
  const presentedTarget = withOrganization(targetUser, actor.units);
  const canViewTarget = requestingUser.role === UserRole.ADMIN ||
    requestingUser.id === targetUser.id ||
    (actor.canManageMilitia && isMilitiaUser(targetUser, actor.units)) ||
    ([UserRole.POLITICAL_OFFICER, UserRole.INSTRUCTOR].includes(requestingUser.role) &&
      actor.organizationName !== "" &&
      actor.organizationName === presentedTarget.organizationName);
  if (!canViewTarget) {
    return res.status(403).json({ error: "Không có quyền truy cập thông tin đồng chí khác." });
  }

  // Admin/chính trị viên/giảng viên 3 phòng không có scope Ban CHQS chỉ nhận
  // bản đã che chi tiết dân quân; bản thân người dùng và Ban CHQS scope
  // nhận đầy đủ.
  res.json(presentUserForActor(actor, targetUser));
});

app.patch("/api/users/:id", requireActiveUser, async (req, res) => {
  const requestingUser = req.user!;
  const targetId = req.params.id;

  if (requestingUser.role !== UserRole.ADMIN && requestingUser.id !== targetId) {
    return res.status(403).json({ error: "Đồng chí chỉ được chỉnh sửa thông tin của chính mình." });
  }

  try {
    const targetUser = await dbEngine.getUserById(targetId);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (await blockMilitiaTargetWithoutScope(req, res, targetUser)) return;
    const allowedFields = requestingUser.role === UserRole.ADMIN
      ? ["fullName", "email", "phone", "role", "unitId"]
      : ["fullName", "phone"];
    const updates = Object.fromEntries(
      Object.entries(req.body).filter(([key]) => allowedFields.includes(key))
    ) as Partial<User>;
    if (updates.role && (!Object.values(UserRole).includes(updates.role) || updates.role === UserRole.GUEST)) {
      return res.status(400).json({ error: "Vai tro nguoi dung khong hop le." });
    }
    if (updates.unitId !== undefined) {
      const canonicalUnit = canonicalUnitName(updates.unitId);
      if (!isCanonicalUnitName(canonicalUnit)) return res.status(400).json({ error: "Vui lòng chọn đơn vị trong danh sách chuẩn." });
      updates.unitId = canonicalUnit;
    }
    if (targetId === requestingUser.id && updates.role) {
      return res.status(403).json({ error: "Nguoi dung khong the tu thay doi vai tro cua minh." });
    }
    if (updates.phone !== undefined) updates.phone = normalizePhone(updates.phone);
    if (updates.unitId !== undefined) updates.organizationName = updates.unitId;
    const updated = await dbEngine.updateUser(targetId, updates);
    const actor = (await getActorContext(req))!;
    res.json(presentUserForActor(actor, updated));
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

// Cấp/thu phạm vi quản lý dân quân: chỉ admin hệ thống, ghi nhật ký.
// Đây là đường hợp lệ để admin/chính trị viên ngoài Ban CHQS được scope;
// không cấp qua giao diện tự khai của người dùng.
app.post("/api/users/:id/management-scopes", requireRole([UserRole.ADMIN]), async (req, res) => {
  const scopes = Array.isArray(req.body?.managementScopes) ? req.body.managementScopes : null;
  if (!scopes || scopes.some((scope: string) => !MILITIA_MANAGEMENT_SCOPES.includes(scope))) {
    return res.status(400).json({
      error: `managementScopes chi nhan cac gia tri: ${MILITIA_MANAGEMENT_SCOPES.join(", ")}.`
    });
  }
  try {
    const targetUser = await dbEngine.getUserById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    const user = await dbEngine.updateUser(req.params.id, {
      managementScopes: Array.from(new Set(scopes))
    });
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Cap pham vi quan ly dan quan",
      entityType: "user",
      entityId: user.id,
      metadata: { managementScopes: user.managementScopes }
    });
    res.json({ message: "Da cap nhat pham vi quan ly.", user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/users/:id/change-unit", requireRole([UserRole.ADMIN]), async (req, res) => {
  const canonicalUnit = canonicalUnitName(req.body?.unit || req.body?.unitId);
  if (!isCanonicalUnitName(canonicalUnit)) {
    return res.status(400).json({ error: "Vui lòng chọn đơn vị trong danh sách chuẩn." });
  }
  try {
    const targetUser = await dbEngine.getUserById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (await blockMilitiaTargetWithoutScope(req, res, targetUser)) return;
    const user = await dbEngine.updateUser(req.params.id, {
      unitId: canonicalUnit,
      organizationName: canonicalUnit
    });
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Chuẩn hóa đơn vị tài khoản",
      entityType: "user",
      entityId: req.params.id,
      metadata: { unitId: canonicalUnit }
    });
    res.json({ message: "Đã cập nhật đơn vị tài khoản.", user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

const canManageAccountStatus = async (req: express.Request, target: User): Promise<boolean> => {
  const actor = await getActorContext(req);
  if (!actor || actor.user.id === target.id) return false;
  if (hasMilitiaDetail(target)) {
    // Phê duyệt/tạm khóa/mở khóa dân quân thuộc Ban CHQS scope
    // (admin/chính trị viên Ban CHQS hoặc được cấp managementScopes).
    return actor.canManageMilitia;
  }
  if (actor.user.role === UserRole.ADMIN) return true;
  const presentedTarget = withOrganization(target, actor.units);
  return (
    actor.user.role === UserRole.POLITICAL_OFFICER &&
    actor.organizationName !== "" &&
    actor.organizationName === presentedTarget.organizationName &&
    target.role === UserRole.MEMBER
  );
};

app.post("/api/users/:id/approve", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const targetId = req.params.id;
  const adminUser = req.user!;

  try {
    const targetUser = await dbEngine.getUserById(targetId);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (!await canManageAccountStatus(req, targetUser)) {
      return res.status(403).json({ error: "Chi quan tri vien hoac chinh tri vien cung don vi moi duoc phe duyet hoc vien." });
    }
    const user = await dbEngine.updateUser(targetId, { accountStatus: AccountStatus.ACTIVE });
    
    // Create Audit
    await dbEngine.addAuditLog({
      userId: adminUser.id,
      userName: adminUser.fullName,
      action: "Phê duyệt quân nhân mới",
      entityType: "user",
      entityId: targetId,
      metadata: { approvedUser: user.fullName }
    });

    // Notify user
    await dbEngine.addNotification({
      id: `n_app_${Date.now()}`,
      userId: targetId,
      title: "Tài khoản của đồng chí đã được duyệt",
      message: `Chào mừng đồng chí ${user.fullName} đã chính thức gia nhập đơn vị huấn luyện. Hãy bắt đầu học tập chuyên đề đầu tiên ngay hôm nay!`,
      type: "success",
      read: false,
      createdAt: new Date().toISOString()
    });

    res.json({ message: "Phê duyệt tài khoản thành công.", user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/users/:id/reject", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const targetId = req.params.id;
  const adminUser = req.user!;

  try {
    const targetUser = await dbEngine.getUserById(targetId);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (!await canManageAccountStatus(req, targetUser)) return res.status(403).json({ error: "Khong co quyen thay doi trang thai tai khoan nay." });
    const user = await dbEngine.updateUser(targetId, { accountStatus: AccountStatus.REJECTED });

    await dbEngine.addAuditLog({
      userId: adminUser.id,
      userName: adminUser.fullName,
      action: "Từ chối duyệt tài khoản",
      entityType: "user",
      entityId: targetId,
      metadata: { rejectedUser: user.fullName }
    });

    res.json({ message: "Đã từ chối đơn đăng ký tài khoản.", user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/users/:id/suspend", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const targetId = req.params.id;
  const adminUser = req.user!;

  try {
    const targetUser = await dbEngine.getUserById(targetId);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (!await canManageAccountStatus(req, targetUser)) return res.status(403).json({ error: "Khong co quyen thay doi trang thai tai khoan nay." });
    const user = await dbEngine.updateUser(targetId, { accountStatus: AccountStatus.SUSPENDED });

    await dbEngine.addAuditLog({
      userId: adminUser.id,
      userName: adminUser.fullName,
      action: "Khóa tạm thời tài khoản",
      entityType: "user",
      entityId: targetId,
      metadata: { suspendedUser: user.fullName }
    });

    res.json({ message: "Đã tạm khóa tài khoản quân nhân.", user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/users/:id/reactivate", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  try {
    const targetUser = await dbEngine.getUserById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (!await canManageAccountStatus(req, targetUser)) return res.status(403).json({ error: "Khong co quyen thay doi trang thai tai khoan nay." });
    const user = await dbEngine.updateUser(req.params.id, { accountStatus: AccountStatus.ACTIVE });
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Kich hoat lai tai khoan",
      entityType: "user",
      entityId: user.id,
      metadata: { reactivatedUser: user.fullName }
    });
    res.json({ message: "Da kich hoat lai tai khoan.", user: sanitizeUser(user) });
  } catch (error: any) {
    res.status(404).json({ error: error.message || "Khong the kich hoat lai tai khoan." });
  }
});

app.post(
  "/api/users/:id/reset-password",
  requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]),
  async (req, res) => {
    const providedPassword = String(req.body?.temporaryPassword || "");
    try {
      const targetUser = await dbEngine.getUserById(req.params.id);
      if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
      const actor = (await getActorContext(req))!;
      if (hasMilitiaDetail(targetUser)) {
        if (!actor.canManageMilitia) {
          return res.status(403).json({
            error:
              "Chi admin/chinh tri vien Ban CHQS xa Yen The hoac tai khoan duoc cap pham vi quan ly dan quan moi dat lai mat khau dan quan."
          });
        }
      } else if (actor.user.role !== UserRole.ADMIN) {
        return res.status(403).json({
          error: "Chi quan tri vien he thong moi dat lai mat khau tai khoan khong thuoc luc luong dan quan."
        });
      }
      const generated = !providedPassword;
      const temporaryPassword = providedPassword || generateTemporaryPassword();
      assertTemporaryPasswordPolicy(temporaryPassword, hasMilitiaDetail(targetUser) && targetUser.role !== UserRole.ADMIN);
      const passwordHash = await bcrypt.hash(temporaryPassword, 12);
      // Bắt buộc đổi ở lần đăng nhập tiếp theo; updatePassword cập nhật
      // password_changed_at. Nhật ký không chứa mật khẩu.
      await dbEngine.updateUserPassword(targetUser.id, passwordHash, true);
      await dbEngine.updateUser(targetUser.id, { activationStatus: "pending_handover", handoverConfirmedAt: undefined, handoverConfirmedBy: undefined, activationExpiresAt: undefined, activationCodeHash: undefined, activationCodeSalt: undefined });
      await dbEngine.addAuditLog({
        userId: req.user!.id,
        userName: req.user!.fullName,
        action: "Dat lai mat khau tam thoi",
        entityType: "user",
        entityId: targetUser.id,
        metadata: { username: targetUser.username, generatedByServer: generated }
      });
      const user = await dbEngine.getUserById(targetUser.id);
      res.json({
        message: "Da dat lai mat khau tam thoi. Tai khoan phai doi mat khau o lan dang nhap tiep theo.",
        user: user ? presentUserForActor(actor, user) : user,
        // Chỉ trả mật khẩu do máy chủ sinh, đúng một lần trong response này.
        ...(generated
          ? {
              handover: {
                id: targetUser.id,
                fullName: targetUser.fullName,
                username: targetUser.username,
                temporaryPassword
              }
            }
          : {})
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Dat lai mat khau that bai." });
    }
  }
);

app.post("/api/users/:id/change-role", requireRole([UserRole.ADMIN]), async (req, res) => {
  const role = req.body.role as UserRole;
  if (req.params.id === req.user!.id) {
    return res.status(403).json({ error: "Nguoi dung khong the tu thay doi vai tro cua minh." });
  }
  if (!Object.values(UserRole).includes(role) || role === UserRole.GUEST) {
    return res.status(400).json({ error: "Vai tro nguoi dung khong hop le." });
  }
  try {
    const targetUser = await dbEngine.getUserById(req.params.id);
    if (!targetUser) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
    if (await blockMilitiaTargetWithoutScope(req, res, targetUser)) return;
    const user = await dbEngine.updateUser(req.params.id, { role });
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Thay doi vai tro nguoi dung",
      entityType: "user",
      entityId: user.id,
      metadata: { role }
    });
    res.json({ message: "Da thay doi vai tro nguoi dung.", user: sanitizeUser(user) });
  } catch (error: any) {
    res.status(404).json({ error: error.message || "Khong the thay doi vai tro." });
  }
});

// ----------------------------------------------------
// 2B. MILITIA FORCE MANAGEMENT (Ban CHQS xã Yên Thế)
// Mọi endpoint quản trị ở đây đều qua requireMilitiaScope:
// admin/chính trị viên Ban CHQS xã Yên Thế hoặc tài khoản được cấp
// managementScopes. Admin/chính trị viên/giảng viên 3 phòng không tự
// xem được chi tiết dân quân.
// ----------------------------------------------------

app.get("/api/militia/health", requireMilitiaScope, async (_req, res) => {
  const villages = await dbEngine.getVillages();
  res.json({
    ok: true,
    app: "cdspct-express",
    build: "2026-12-23-militia-bulk-diagnostics-v3",
    categories: MILITIA_CATEGORIES.length,
    villages: villages.length,
    actions: ["admin_list_villages", "admin_list_militia", "admin_bulk_create_militia", "admin_militia_report", "admin_assign_militia"]
  });
});

app.get("/api/militia/villages", requireActiveUser, async (req, res) => {
  try {
    const villages = await dbEngine.getVillages();
    res.json({
      villages,
      // Danh mục chuẩn đủ 12 tên thật; trường này chỉ còn báo dữ liệu cũ bất thường nếu có.
      placeholderVillages: villages.filter(village => village.isPlaceholderName)
    });
  } catch (error: any) {
    res.status(503).json({ error: error.message || "Khong the tai danh muc thon/ban." });
  }
});

app.patch("/api/militia/villages/:id", requireMilitiaScope, async (req, res) => {
  const id = String(req.params.id || "").trim().toUpperCase();
  const name = String(req.body?.name || "").trim();
  const catalogItem = DEFAULT_VILLAGES.find(item => item.id === id);
  if (!catalogItem) {
    return res.status(400).json({ error: "Ma thon/ban chi nhan YT01..YT12." });
  }
  if (!name || name.length > 120) {
    return res.status(400).json({ error: "Ten thon/ban khong hop le." });
  }
  try {
    const before = (await dbEngine.getVillages()).find(item => item.id === id);
    const village = await dbEngine.renameVillage(id, name);
    await dbEngine.addAuditLog({
      userId: req.user!.id,
      userName: req.user!.fullName,
      action: "Cap nhat ten thon/ban",
      entityType: "village_catalog",
      entityId: id,
      metadata: { code: id, oldName: before?.name, newName: name }
    });
    res.json({ message: "Da cap nhat ten thon/ban.", village });
  } catch (error: any) {
    res.status(503).json({ error: error.message || "Khong the cap nhat ten thon/ban." });
  }
});

app.get("/api/militia/users", requireMilitiaScope, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const villages = await dbEngine.getVillages();
  const villageFilter = req.query.villageId
    ? resolveVillage(String(req.query.villageId), villages).village?.id
    : undefined;
  const categoryFilter = req.query.militiaCategory
    ? normalizeMilitiaCategory(String(req.query.militiaCategory)) || undefined
    : undefined;
  const statusFilter = req.query.forceStatus
    ? normalizeForceStatus(String(req.query.forceStatus))
    : undefined;
  const query = foldVietnamese(req.query.q || "");

  const users = (await dbEngine.getUsers())
    .map(user => withOrganization(user, actor.units))
    .filter(user => isMilitiaUser(user, actor.units))
    .filter(user => !villageFilter || resolveVillage(user.villageId || user.village, villages).village?.id === villageFilter)
    .filter(user => !categoryFilter || normalizeMilitiaCategory(user.militiaCategory) === categoryFilter)
    .filter(user => !statusFilter || normalizeForceStatus(user.forceStatus) === statusFilter)
    .filter(
      user =>
        !query ||
        foldVietnamese(`${user.fullName} ${user.username || ""} ${user.phone}`).includes(query)
    )
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "vi"));

  res.json({ users: users.map(sanitizeUser), total: users.length });
});

interface MilitiaBulkRowInput {
  rowNumber: number;
  fullName: string;
  username: string;
  email: string;
  phone: string;
  birthYear?: number;
  villageInput: string;
  categoryInput: string;
  forceStatusInput: string;
  position: string;
  joinedForceAt: string;
  note: string;
  temporaryPassword: string;
  role: string;
}

const parseBulkRows = (body: any): { rows: MilitiaBulkRowInput[]; commonPassword: string } => {
  const commonPassword = String(body?.temporaryPassword || "");
  // Dạng văn bản CSV/TSV dán trực tiếp: kiểm tra bằng cùng bộ quy tắc
  // militiaCatalog như giao diện xem trước.
  const text = typeof body?.text === "string" ? body.text : typeof body?.csv === "string" ? body.csv : "";
  if (text.trim()) {
    const validated = validateMilitiaImport(parseDelimitedRows(text));
    return {
      commonPassword,
      rows: validated.map(row => ({
        rowNumber: row.rowNumber,
        fullName: row.fullName,
        username: row.username,
        email: "",
        phone: row.phone,
        birthYear: row.birthYear,
        villageInput: row.villageId || row.villageName,
        categoryInput: row.militiaCategory || row.militiaCategoryLabel,
        forceStatusInput: row.forceStatus,
        position: row.position,
        joinedForceAt: row.joinedForceAt,
        note: row.note,
        temporaryPassword: "",
        role: row.role
      }))
    };
  }
  const list = Array.isArray(body)
    ? body
    : Array.isArray(body?.users)
      ? body.users
      : Array.isArray(body?.rows)
        ? body.rows
        : Array.isArray(body?.items)
          ? body.items
          : [];
  return {
    commonPassword,
    rows: list.map((row: any, index: number) => ({
      rowNumber: Number(row?.rowNumber) || index + 2,
      fullName: String(row?.fullName || row?.name || "").trim(),
      username: String(row?.username || "").trim(),
      email: String(row?.email || "").trim().toLowerCase(),
      phone: String(row?.phone || "").trim(),
      birthYear: row?.birthYear ? Number(row.birthYear) : undefined,
      villageInput: String(row?.villageId || row?.village || row?.villageName || "").trim(),
      categoryInput: String(row?.militiaCategory || row?.category || "").trim(),
      forceStatusInput: String(row?.forceStatus || row?.status || "").trim(),
      position: String(row?.position || "").trim(),
      joinedForceAt: String(row?.joinedForceAt || "").trim(),
      note: String(row?.note || "").trim(),
      temporaryPassword: String(row?.temporaryPassword || ""),
      role: String(row?.role || "member").trim().toLowerCase()
    }))
  };
};

const KNOWN_FORCE_STATUS_INPUTS = new Set([
  ...FORCE_STATUSES.map(status => status.code),
  ...FORCE_STATUSES.map(status => foldVietnamese(status.label)),
  "tam vang",
  "vang mat",
  "da ra khoi luc luong",
  "ra khoi luc luong"
]);

app.post("/api/militia/users/bulk", requireMilitiaScope, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const { rows, commonPassword } = parseBulkRows(req.body);
  if (!rows.length) {
    return res.status(400).json({ error: "Danh sach dan quan trong. Hay gui users/rows hoac text CSV." });
  }
  if (rows.length > 300) {
    return res.status(400).json({ error: "Moi lan nhap toi da 300 dong. Hay chia nho danh sach." });
  }
  if (commonPassword) {
    try {
      assertTemporaryPasswordPolicy(commonPassword, true);
    } catch (error: any) {
      return res.status(400).json({ error: error.message });
    }
  }

  const villages = await dbEngine.getVillages();
  const existingUsers = await dbEngine.getUsers();
  const existingUsernames = new Set(
    existingUsers.flatMap(user => [user.username, user.email]).filter(Boolean).map(value => String(value).toLowerCase())
  );
  const existingEmails = new Set(
    existingUsers.map(user => user.email).filter(Boolean).map(email => email.toLowerCase())
  );
  const existingPhones = new Set(
    existingUsers.map(user => normalizePhone(user.phone)).filter(Boolean)
  );
  const seenUsernames = new Map<string, number>();
  const seenEmails = new Map<string, number>();
  const seenPhones = new Map<string, number>();
  const unitId = resolveBanChqsUnitId(actor.units);

  const created: User[] = [];
  const handover: Array<Record<string, string | undefined>> = [];
  const failed: Array<{ rowNumber: number; username?: string; error: string; code?: string }> = [];
  const skipped: Array<{ rowNumber: number; username?: string; error: string; code: string }> = [];

  for (const row of rows) {
    const errors: string[] = [];
    const duplicateErrors: string[] = [];
    const username = normalizeUsername(row.username || generateUsername(row.fullName));
    const phone = normalizePhone(row.phone);
    const email = row.email;
    const village = resolveVillage(row.villageInput, villages).village;
    const category = normalizeMilitiaCategory(row.categoryInput);
    const birthYear =
      row.birthYear && row.birthYear >= 1900 && row.birthYear <= new Date().getFullYear()
        ? row.birthYear
        : undefined;

    if (!row.fullName) errors.push("Thiếu họ và tên");
    if (row.birthYear && !birthYear) errors.push("Năm sinh không hợp lệ");
    if (!username || !USERNAME_PATTERN.test(username)) {
      errors.push("Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang");
    }
    if (phone && !/^0\d{8,10}$/.test(phone)) errors.push("Số điện thoại không đúng định dạng");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("Email không đúng định dạng");
    if (!category) errors.push("Nhóm lực lượng không thuộc 6 nhóm chuẩn");
    if (category && category !== "ban_chqs_standing" && category !== "standing_militia" && !village) errors.push("Thôn/bản không thuộc danh mục 12 thôn/bản");
    if (category === "standing_militia" && row.villageInput && !village) errors.push("Thôn/bản cư trú không thuộc danh mục 12 thôn/bản");
    const bulkRole = ["admin", "leader", "political_officer", "instructor", "member", "user"].includes(row.role) ? (row.role === "user" ? UserRole.MEMBER : row.role as UserRole) : null;
    if (!bulkRole) errors.push("Vai trò không hợp lệ");
    if (bulkRole && bulkRole !== UserRole.MEMBER && category !== "ban_chqs_standing") errors.push("Chỉ lực lượng thường trực Ban CHQS mới được cấp vai trò quản lý");
    if (bulkRole && bulkRole !== UserRole.MEMBER && actor.user.role !== UserRole.ADMIN) errors.push("Chỉ admin hệ thống mới tạo tài khoản quản lý hàng loạt");
    if (
      row.forceStatusInput &&
      !KNOWN_FORCE_STATUS_INPUTS.has(foldVietnamese(row.forceStatusInput)) &&
      !KNOWN_FORCE_STATUS_INPUTS.has(row.forceStatusInput)
    ) {
      errors.push("Trạng thái lực lượng không thuộc 3 trạng thái chuẩn");
    }
    if (username && existingUsernames.has(username)) duplicateErrors.push("Tên đăng nhập đã tồn tại trên hệ thống");
    if (email && existingEmails.has(email)) duplicateErrors.push("Email đã tồn tại trên hệ thống");
    if (phone && existingPhones.has(phone)) duplicateErrors.push("Số điện thoại đã tồn tại trên hệ thống");
    if (username && seenUsernames.has(username)) {
      duplicateErrors.push(`Tên đăng nhập trùng trong đợt nhập với dòng ${seenUsernames.get(username)}`);
    }
    if (email && seenEmails.has(email)) duplicateErrors.push(`Email trùng trong đợt nhập với dòng ${seenEmails.get(email)}`);
    if (phone && seenPhones.has(phone)) {
      duplicateErrors.push(`Số điện thoại trùng trong đợt nhập với dòng ${seenPhones.get(phone)}`);
    }
    const temporaryPassword = row.temporaryPassword || commonPassword || generateTemporaryPassword();
    if (!isAllowedTemporaryPassword(temporaryPassword, bulkRole !== UserRole.ADMIN)) {
      errors.push(bulkRole === UserRole.ADMIN
        ? "Tài khoản admin vận hành chính thức không được dùng mật khẩu khởi tạo chung"
        : MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE);
    }

    if (username && !seenUsernames.has(username)) seenUsernames.set(username, row.rowNumber);
    if (email && !seenEmails.has(email)) seenEmails.set(email, row.rowNumber);
    if (phone && !seenPhones.has(phone)) seenPhones.set(phone, row.rowNumber);

    if (errors.length || duplicateErrors.length || !category || !bulkRole) {
      if (!errors.length && duplicateErrors.length && category && bulkRole) {
        skipped.push({ rowNumber: row.rowNumber, username: username || undefined, error: duplicateErrors.join("; "), code: "DUPLICATE_ACCOUNT" });
      } else {
        failed.push({ rowNumber: row.rowNumber, username: username || undefined, error: [...errors, ...duplicateErrors].join("; "), code: "VALIDATION_ERROR" });
      }
      continue;
    }

    const now = new Date().toISOString();
    const forceStatus = normalizeForceStatus(row.forceStatusInput);
    const user: User = {
      id: crypto.randomUUID(),
      fullName: row.fullName,
      email,
      phone,
      avatar: "",
      unitId,
      organizationName: BAN_CHQS_UNIT,
      username,
      birthYear,
      villageId: category === "ban_chqs_standing" ? undefined : village?.id,
      village: category === "ban_chqs_standing" ? undefined : village?.name,
      militiaCategory: category,
      forceStatus,
      position: row.position || undefined,
      joinedForceAt: row.joinedForceAt || undefined,
      note: row.note || undefined,
      forceHistory: [
        {
          changedAt: now,
          changedBy: actor.user.id,
          toVillageId: category === "ban_chqs_standing" ? undefined : village?.id,
          toCategory: category,
          toStatus: forceStatus,
          note: "Tạo tài khoản dân quân"
        }
      ],
      role: bulkRole,
      accountStatus: AccountStatus.ACTIVE,
      activationStatus: "pending_handover",
      mustChangePassword: true,
      passwordChangedAt: now,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: ""
    };

    try {
      const passwordHash = await bcrypt.hash(temporaryPassword, 12);
      const saved = await dbEngine.addUser(user, passwordHash);
      await dbEngine.addForceHistory({
        id: `fh_${Date.now()}_${saved.id}`,
        userId: saved.id,
        changedBy: actor.user.id,
        toVillageId: category === "ban_chqs_standing" ? undefined : village?.id,
        toCategory: category,
        toStatus: forceStatus,
        note: "Tạo tài khoản dân quân",
        changedAt: now
      });
      created.push(withOrganization(saved, actor.units));
      // Bàn giao đúng một lần trong response tạo tài khoản này; mật khẩu
      // không ghi vào nhật ký, không lưu dạng rõ ở máy chủ.
      handover.push({
        id: saved.id,
        fullName: saved.fullName,
        username: saved.username,
        phone: saved.phone,
        villageId: category === "ban_chqs_standing" ? undefined : village?.id,
        village: category === "ban_chqs_standing" ? "Ban CHQS xã Yên Thế" : village?.name,
        militiaCategory: category,
        role: bulkRole,
        temporaryPassword
      });
      existingUsernames.add(username);
      if (email) existingEmails.add(email);
      if (phone) existingPhones.add(phone);
    } catch (error: any) {
      failed.push({
        rowNumber: row.rowNumber,
        username,
        error: error.message || "Không tạo được tài khoản."
      });
    }
  }

  await dbEngine.addAuditLog({
    userId: actor.user.id,
    userName: actor.user.fullName,
    action: "Tao tai khoan dan quan hang loat",
    entityType: "militia_bulk",
    entityId: `bulk_${Date.now()}`,
    metadata: {
      createdCount: created.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      usernames: created.map(user => user.username)
    }
  });

  const payload = {
    ok: true,
    build: "2026-12-23-militia-bulk-diagnostics-v3",
    categories: MILITIA_CATEGORIES.length,
    message: `Máy chủ xác nhận: tạo ${created.length}, bỏ qua ${skipped.length}, lỗi ${failed.length} trên ${rows.length} dòng.`,
    createdCount: created.length,
    skippedCount: skipped.length,
    failedCount: failed.length,
    created: created.map(sanitizeUser),
    users: created.map(sanitizeUser),
    handover,
    skipped,
    failed,
    errors: failed
  };
  if (!created.length && failed.length) {
    return res.status(400).json({
      ...payload,
      ok: false,
      code: "BULK_CREATE_FAILED",
      error: failed[0]?.error || "Không tạo được tài khoản nào."
    });
  }
  res.status(201).json(payload);
});

app.patch("/api/militia/users/:id", requireMilitiaScope, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const target = await dbEngine.getUserById(req.params.id);
  if (!target) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
  if (!isMilitiaUser(target, actor.units) && resolveOrganizationName(target, actor.units) !== BAN_CHQS_UNIT) {
    return res.status(403).json({ error: "Tài khoản không thuộc lực lượng dân quân Ban CHQS xã Yên Thế." });
  }

  const villages = await dbEngine.getVillages();
  const updates: Partial<User> = {};
  const body = req.body || {};

  if (body.fullName !== undefined) {
    const fullName = String(body.fullName).trim();
    if (!fullName) return res.status(400).json({ error: "Họ và tên không được để trống." });
    updates.fullName = fullName;
  }
  if (body.username !== undefined) {
    const username = normalizeUsername(body.username);
    if (!USERNAME_PATTERN.test(username)) {
      return res.status(400).json({ error: "Tên đăng nhập không đúng định dạng." });
    }
    const clash = await dbEngine.getAuthUserByLogin(username);
    if (clash && clash.id !== target.id) {
      return res.status(400).json({ error: "Tên đăng nhập đã tồn tại." });
    }
    updates.username = username;
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (phone && !/^0\d{8,10}$/.test(phone)) {
      return res.status(400).json({ error: "Số điện thoại không đúng định dạng." });
    }
    if (phone) {
      const clash = await dbEngine.getAuthUserByLogin(phone);
      if (clash && clash.id !== target.id) {
        return res.status(400).json({ error: "Số điện thoại đã tồn tại." });
      }
    }
    updates.phone = phone;
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Email không đúng định dạng." });
    }
    if (email) {
      const clash = await dbEngine.getUserByEmail(email);
      if (clash && clash.id !== target.id) {
        return res.status(400).json({ error: "Email đã tồn tại." });
      }
    }
    updates.email = email;
  }
  if (body.birthYear !== undefined) {
    const birthYear = body.birthYear ? Number(body.birthYear) : undefined;
    if (birthYear && (birthYear < 1900 || birthYear > new Date().getFullYear())) {
      return res.status(400).json({ error: "Năm sinh không hợp lệ." });
    }
    updates.birthYear = birthYear;
  }

  let nextCategory = target.militiaCategory;
  if (body.militiaCategory !== undefined || body.category !== undefined) {
    const category = normalizeMilitiaCategory(body.militiaCategory || body.category);
    if (!category) {
      return res.status(400).json({ error: "Nhóm lực lượng không thuộc 6 nhóm chuẩn." });
    }
    updates.militiaCategory = category;
    nextCategory = category;
  }
  let nextVillageId = target.villageId;
  if (nextCategory === "ban_chqs_standing") {
    updates.villageId = undefined;
    updates.village = undefined;
    nextVillageId = undefined;
  } else if (body.villageId !== undefined || body.village !== undefined) {
    const rawVillage = body.villageId ?? body.village;
    if (!rawVillage && nextCategory === "standing_militia") {
      updates.villageId = undefined;
      updates.village = undefined;
      nextVillageId = undefined;
    } else {
      const village = resolveVillage(rawVillage, villages).village;
      if (!village) {
        return res.status(400).json({ error: "Thôn/bản không thuộc danh mục 12 thôn/bản." });
      }
      updates.villageId = village.id;
      updates.village = village.name;
      nextVillageId = village.id;
    }
  } else if (!nextVillageId && nextCategory !== "standing_militia") {
    return res.status(400).json({ error: "Nhóm lực lượng này bắt buộc ghi thôn/bản." });
  }
  let nextStatus = target.forceStatus;
  if (body.forceStatus !== undefined || body.status !== undefined) {
    const rawStatus = String(body.forceStatus || body.status || "");
    if (!KNOWN_FORCE_STATUS_INPUTS.has(foldVietnamese(rawStatus)) && !KNOWN_FORCE_STATUS_INPUTS.has(rawStatus)) {
      return res.status(400).json({ error: "Trạng thái lực lượng không thuộc 3 trạng thái chuẩn." });
    }
    nextStatus = normalizeForceStatus(rawStatus);
    updates.forceStatus = nextStatus;
  }
  if (body.position !== undefined) updates.position = String(body.position).trim() || undefined;
  if (body.joinedForceAt !== undefined) {
    updates.joinedForceAt = String(body.joinedForceAt).trim() || undefined;
  }
  if (body.note !== undefined) updates.note = String(body.note).trim() || undefined;

  const villageChanged = nextVillageId !== target.villageId;
  const categoryChanged = !!nextCategory && nextCategory !== target.militiaCategory;
  const statusChanged = !!nextStatus && nextStatus !== target.forceStatus;
  const historyNote = String(body.historyNote || "").trim() || undefined;
  const now = new Date().toISOString();

  if (villageChanged || categoryChanged || statusChanged) {
    updates.forceHistory = [
      ...(target.forceHistory || []),
      {
        changedAt: now,
        changedBy: actor.user.id,
        fromVillageId: target.villageId,
        toVillageId: nextVillageId,
        fromCategory: target.militiaCategory,
        toCategory: nextCategory,
        fromStatus: target.forceStatus,
        toStatus: nextStatus,
        note: historyNote
      }
    ];
  }

  try {
    const updated = await dbEngine.updateUser(target.id, updates);
    if (villageChanged || categoryChanged || statusChanged) {
      await dbEngine.addForceHistory({
        id: `fh_${Date.now()}_${target.id}`,
        userId: target.id,
        changedBy: actor.user.id,
        fromVillageId: target.villageId,
        toVillageId: nextVillageId,
        fromCategory: target.militiaCategory,
        toCategory: nextCategory,
        fromStatus: target.forceStatus,
        toStatus: nextStatus,
        note: historyNote,
        changedAt: now
      });
    }
    await dbEngine.addAuditLog({
      userId: actor.user.id,
      userName: actor.user.fullName,
      action: "Cap nhat ho so dan quan",
      entityType: "user",
      entityId: target.id,
      metadata: {
        username: updated.username,
        changedFields: Object.keys(updates).filter(field => field !== "forceHistory"),
        fromVillageId: target.villageId,
        toVillageId: nextVillageId,
        fromCategory: target.militiaCategory,
        toCategory: nextCategory,
        fromStatus: target.forceStatus,
        toStatus: nextStatus
      }
    });
    res.json({ message: "Đã cập nhật hồ sơ dân quân.", user: withOrganization(updated, actor.units) });
  } catch (error: any) {
    res.status(400).json({ error: error.message || "Không cập nhật được hồ sơ dân quân." });
  }
});

app.get("/api/militia/report", requireMilitiaScope, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const villages = await dbEngine.getVillages();
  const [allUsers, topics, progress, quizAttempts, examAttempts] = await Promise.all([
    dbEngine.getUsers(),
    dbEngine.getTopics(),
    dbEngine.getProgress(),
    dbEngine.getQuizAttempts(),
    dbEngine.getExamAttempts()
  ]);
  const people = allUsers
    .map(user => withOrganization(user, actor.units))
    .filter(user => isMilitiaUser(user, actor.units));
  const matrixResult = buildMilitiaMatrix(people, villages);
  const requiredTopicCount = topics.filter(topic => topic.required).length;

  const learningFor = (group: User[]) => {
    const ids = new Set(group.map(user => user.id));
    const groupProgress = progress.filter(item => ids.has(item.userId));
    const completed = groupProgress.filter(item => item.status === LearningStatus.COMPLETED);
    const quizzes = quizAttempts.filter(item => ids.has(item.userId) && item.status === "submitted");
    const exams = examAttempts.filter(
      item => ids.has(item.userId) && ["submitted", "graded", "reviewed"].includes(item.status)
    );
    const expected = group.length * requiredTopicCount;
    return {
      people: group.length,
      activePeople: group.filter(user => normalizeForceStatus(user.forceStatus) === "active").length,
      progressRecords: groupProgress.length,
      completedProgress: completed.length,
      completionRate: expected > 0 ? Math.min(100, Math.round((completed.length / expected) * 100)) : null,
      quizAttempts: quizzes.length,
      quizAvgScore: quizzes.length
        ? Math.round((quizzes.reduce((sum, item) => sum + item.score, 0) / quizzes.length) * 10) / 10
        : null,
      examAttempts: exams.length,
      examPassed: exams.filter(item => item.passed).length,
      examAvgScore: exams.length
        ? Math.round((exams.reduce((sum, item) => sum + item.score, 0) / exams.length) * 10) / 10
        : null
    };
  };

  const matrix = matrixResult.matrix.map(row => {
    const villagePeople = people.filter(
      user => resolveVillage(user.villageId || user.village, villages).village?.id === row.village.id
    );
    const byStatus = Object.fromEntries(
      FORCE_STATUSES.map(status => [
        status.code,
        villagePeople.filter(user => normalizeForceStatus(user.forceStatus) === status.code).length
      ])
    );
    return {
      villageId: row.village.id,
      villageCode: row.village.code,
      villageName: row.village.name,
      isPlaceholderName: !!row.village.isPlaceholderName,
      total: row.total,
      byCategory: row.byCategory,
      byStatus,
      learning: learningFor(villagePeople)
    };
  });

  res.json({
    generatedAt: new Date().toISOString(),
    total: matrixResult.total,
    activeTotal: people.filter(user => normalizeForceStatus(user.forceStatus) === "active").length,
    byCategory: matrixResult.byCategory,
    byStatus: matrixResult.byStatus,
    matrix,
    placeholderVillages: villages.filter(village => village.isPlaceholderName),
    learning: {
      requiredTopicCount,
      overall: learningFor(people),
      byVillage: matrix.map(row => ({
        villageId: row.villageId,
        villageName: row.villageName,
        ...row.learning
      })),
      byCategory: MILITIA_CATEGORIES.map(category => ({
        militiaCategory: category.code,
        label: category.label,
        ...learningFor(
          people.filter(user => normalizeMilitiaCategory(user.militiaCategory) === category.code)
        )
      }))
    }
  });
});


const assignmentView=(a:any,topic?:any,user?:any)=>{const businessStatus=a.participantStatus||(a.status==="completed"?"completed":"not_started");const eff=effectiveDeadline({required:a.required,deadline:a.deadline,status:businessStatus,deferredUntil:a.deferredUntil});return{...a,topicTitle:topic?.title||a.topicTitle,learnerName:user?.fullName||a.learnerName||undefined,assignedBy:a.assignedBy,businessStatus,effectiveDeadline:eff?.toISOString(),participantStatus:effectiveStatus({required:a.required,deadline:a.deadline,status:businessStatus,deferredUntil:a.deferredUntil})};};
const assignmentReport=(items:any[],page=1,pageSize=50,unitByUser=new Map<string,string>())=>{const views=items.map(a=>assignmentView(a));const count=(st:string)=>views.filter(a=>a.participantStatus===st).length;const mapped=items.map(a=>({id:a.id,assignedToUserId:a.assignedToUserId,required:a.required,deadline:a.deadline,status:a.businessStatus||a.participantStatus,deferredUntil:a.deferredUntil}));const part=participationRate(mapped);const grouped=new Map<string,any[]>();mapped.forEach(a=>{const unit=canonicalUnitName(unitByUser.get(a.assignedToUserId));grouped.set(unit,[...(grouped.get(unit)||[]),a]);});const byUnit=Array.from(grouped.entries()).map(([unit,rows])=>{const r=participationRate(rows);return{unit,completionNumerator:r.numerator,completionDenominator:r.denominator,completionRate:r.rate};});const pg=paginate(views,page,pageSize);return{total:views.length,due:part.denominator,completed:count("completed")+count("equivalent"),incomplete:views.filter(a=>["not_started","in_progress","overdue"].includes(a.participantStatus)).length,overdue:count("overdue"),exempt:count("exempt"),deferred:count("deferred"),participation:part,byUnit,items:pg.items,pagination:pg.pagination};};
const verifyAssignmentCompletion=async(user:any,topicId:string,assignment?:any)=>{const records=await educationQualityRepository.list({id:user.id,role:user.role,unit:user.unitId,organizationName:user.organizationName,managementScopes:user.managementScopes});const attempts=await dbEngine.getQuizAttemptsForUserTopic(user.id,topicId);const topic=(await dbEngine.getTopics()).find((t:any)=>t.id===topicId);return completionEvidence(records,attempts,user.id,topicId,{...(assignment||{}),reflectionRequired:assignment?.reflectionRequired??topic?.reflectionRequired,reflectionReviewRequired:assignment?.reflectionReviewRequired??topic?.reflectionReviewRequired,quizRequired:assignment?.quizRequired??topic?.quizRequired});};
const verifyTopicCompletion=async(user:any,topicId:string)=>{const assignments=(await dbEngine.getAssignmentsForUser(user.id,"")).filter(a=>a.topicId===topicId&&a.assignedToUserId===user.id&&canLearnerProgress(a.participantStatus||"not_started",a.deferredUntil));if(!assignments.length)return verifyAssignmentCompletion(user,topicId);let last:any;for(const a of assignments){last=await verifyAssignmentCompletion(user,topicId,a);if(last.complete)return last;}return last;};
const syncAssignmentProgress=async(userId:string,topicId:string,percent:number,verified=false,user?:any)=>{
 const items=await dbEngine.getAssignmentsForUser(userId,"");
 for(const a of items.filter(x=>x.topicId===topicId&&x.assignedToUserId===userId&&canLearnerProgress(x.participantStatus||"not_started",x.deferredUntil))){
  const evidence=percent>=100&&user?await verifyAssignmentCompletion(user,topicId,a):null;
  const done=percent>=100&&(evidence?evidence.complete:verified);await dbEngine.updateAssignment(a.id,{participantStatus:done?"completed":"in_progress",progressPercent:Math.max(a.progressPercent||0,Math.min(100,percent)),status:done?"completed":"pending",completedAt:done?new Date().toISOString():undefined,completionSource:done?"reflection_and_review_quiz_verified":undefined,history:[...(a.history||[]),{action:done?"completed":"progress",percent,at:new Date().toISOString(),by:userId}]},a.version||1);
  if(done&&evidence?.complete){const parts=uniqueParticipants(await centralizedRepository.listParticipants()).filter(p=>p.userId===userId);const sessions=await centralizedRepository.listSessions();for(const part of parts){const sess=sessions.find((x:any)=>x.id===part.sessionId);const isMakeup=(a as any).makeup&&(a as any).originalSessionId===part.sessionId;if(!isMakeup&&sess?.topicId!==topicId)continue;const synced=isMakeup?syncMakeupCompletion({participant:part,assignment:a,evidence,now:new Date().toISOString()}):syncSessionCompletion({participant:part,assignment:a,evidence,now:new Date().toISOString()});if(synced.synced)await centralizedRepository.updateParticipant(part.id,synced.participant,part.version);}}
 }
};
app.post("/api/militia/assignments", requireMilitiaScope, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const body = req.body || {};
  const targetType = String(body.targetType || (body.examId ? "exam" : "topic"));
  const villages = await dbEngine.getVillages();
  const { selection, error } = await resolveMilitiaTargets(body.scope === "users" ? { ...body, scope: "all" } : body, villages);
  if (error || !selection) {
    return res.status(400).json({ error: error || "Pham vi giao khong hop le." });
  }
  if (!selection.targets.length) {
    return res.status(400).json({
      error: "Khong co dan quan dang hoat dong nao phu hop pham vi da chon. Chua giao noi dung nao."
    });
  }
  let deadline: string | undefined = body.deadline ? String(body.deadline) : undefined;
  const required = body.required !== undefined ? !!body.required : true;
  let targetUserIds = selection.targets.map(user => user.id);
  const now = new Date().toISOString();

  try {
    // WP03 ASSIGN guards: scope recipients, published lesson of approved/active
    // plan, deadline, idempotent operation, trace plan/lesson version/assigner.
    const explicit = assertExplicitRecipients(
      body.participantUserIds ?? body.recipientUserIds ?? (body.scope === "users" ? [] : null),
      selection.targets.map(user => user.id));
    if (explicit) { selection.targets = selection.targets.filter(user => explicit.includes(user.id)); targetUserIds = explicit; }
    let trace: any = null;
    if (targetType === "topic") {
      const records = await educationQualityRepository.list({ id: actor.user.id, role: actor.user.role, unit: actor.user.unitId, organizationName: actor.user.organizationName, managementScopes: actor.user.managementScopes } as any);
      try {
        trace = resolvePlanLessonTrace(records, { lessonId: body.lessonId, topicId: body.topicId || body.targetId, planId: body.planId }, actor.user);
      } catch (err: any) {
        // Compatibility: legacy catalog topic without a lesson record.
        const legacyTopic = err?.code === "LESSON_NOT_FOUND" && !body.lessonId && !body.planId
          ? await dbEngine.getTopicById(String(body.topicId || body.targetId || "")) : undefined;
        if (!legacyTopic) throw err;
        trace = legacyTopicTrace(legacyTopic);
      }
    }
    deadline = assertAssignDeadline(body.deadline, trace);
    const operationId = operationIdOf(body) || `assign_${crypto.randomUUID()}`;
    const fingerprint = operationFingerprint({ targetType, targetId: trace?.lessonId || body.examId || body.topicId, scope: selection.scope, villageIds: selection.villageIds, categories: selection.categories, deadline: deadline || "", required, recipientIds: [...targetUserIds].sort() });
    if (targetType === "topic") {
      const prior = findOperation(await dbEngine.getAssignments(), operationId, fingerprint);
      if (prior) {
        const count = (await dbEngine.getAssignments()).filter((a: any) => (a.history || []).some((h: any) => h.operationId === operationId)).length;
        return res.json({ ok: true, idempotent: true, operationId, recipientCount: count, assignedCount: count, planId: prior.planId, lessonId: prior.lessonId, message: "Yêu cầu giao đã được ghi nhận trước đó; không tạo bản trùng." });
      }
    } else {
      const priorAudit = (await dbEngine.getAuditLogs()).find((a: any) => a.metadata?.operationId === operationId);
      if (priorAudit) {
        if (priorAudit.metadata?.operationFingerprint && priorAudit.metadata.operationFingerprint !== fingerprint)
          return res.status(409).json({ error: "Mã thao tác đã dùng cho nội dung khác.", code: "OPERATION_CONFLICT" });
        return res.json({ ok: true, idempotent: true, operationId, recipientCount: priorAudit.metadata?.recipientCount, assignedCount: priorAudit.metadata?.recipientCount, message: "Yêu cầu giao đã được ghi nhận trước đó; không tạo bản trùng." });
      }
    }
    if (targetType === "exam") {
      const examId = String(body.examId || "");
      const exam = examId ? await dbEngine.getExamById(examId) : undefined;
      if (!exam) return res.status(404).json({ error: "Không tìm thấy kỳ thi chính thức." });
      const updatedExam = await dbEngine.updateExam(exam.id, {
        assignedUserIds: Array.from(new Set([...(exam.assignedUserIds || []), ...targetUserIds])),
        assignedVillageIds: selection.villageIds,
        assignedMilitiaCategories: selection.categories,
        assignmentScope: selection.scope
      } as any);
      await Promise.all(
        selection.targets.map(member =>
          dbEngine.addNotification({
            id: `n_militia_exam_${Date.now()}_${member.id}`,
            userId: member.id,
            title: "Kỳ thi chính quy mới được phân công",
            message: `Đồng chí thuộc diện tham gia kỳ thi: "${exam.title}". Vui lòng theo dõi thời gian làm bài.`,
            type: "exam",
            read: false,
            createdAt: now
          })
        )
      );
      await dbEngine.addAuditLog({
        userId: actor.user.id,
        userName: actor.user.fullName,
        action: "Giao ky thi theo thon/doi tuong dan quan",
        entityType: "exam",
        entityId: exam.id,
        metadata: {
          scope: selection.scope,
          villageIds: selection.villageIds,
          categories: selection.categories,
          recipientCount: selection.targets.length, operationId, operationFingerprint: fingerprint, deadline: deadline || "", assignedBy: actor.user.id
        }
      });
      return res.json({
        operationId,
        message: `Đã giao kỳ thi cho ${selection.targets.length} dân quân.`,
        recipientCount: selection.targets.length,
        assignedCount: selection.targets.length,
        scope: selection.scope,
        villageIds: selection.villageIds,
        militiaCategories: selection.categories,
        targetUserIds,
        targetUsers: selection.targets.map(user => ({
          id: user.id,
          fullName: user.fullName,
          username: user.username,
          villageId: user.villageId,
          militiaCategory: user.militiaCategory
        })),
        exam: updatedExam
      });
    }

    const topicId = String(trace?.topicId || body.topicId || "");
    const topic = topicId ? await dbEngine.getTopicById(topicId) : undefined;
    if (!topic && !trace) return res.status(404).json({ error: "Không tìm thấy chuyên đề học tập." });
    const updatedTopic = topic ? await dbEngine.updateTopic(topic.id, {
      assignedUserIds: Array.from(new Set([...(topic.assignedUserIds || []), ...targetUserIds])),
      assignedVillageIds: selection.villageIds,
      assignedMilitiaCategories: selection.categories,
      assignmentScope: selection.scope,
      deadline: deadline || topic.deadline,
      required
    }) : undefined;
    const existingAssignments = await dbEngine.getAssignments();
    const freshTargets = selection.targets.filter(member=>!existingAssignments.some(a=>a.topicId===topicId&&a.assignedToUserId===member.id&&!["exempt","completed","equivalent"].includes(a.participantStatus||"")));
    const assignments = await Promise.all(
      freshTargets.map(member =>
        dbEngine.addAssignment({
          id: `assign_militia_${Date.now()}_${member.id}`,
          topicId,
          planId: trace.planId, planVersion: trace.planVersion, lessonId: trace.lessonId, lessonVersion: trace.lessonVersion, operationId,
          assignedToUserId: member.id,
          assignedVillageId: member.villageId,
          assignedMilitiaCategory: normalizeMilitiaCategory(member.militiaCategory) || undefined,
          assignmentScope: selection.scope,
          assignedBy: actor.user.id,
          required,
          deadline: deadline || topic?.deadline,
          status: "pending", participantStatus: "not_started", progressPercent: 0, note: body.note,
          history: [{action:"assigned",at:now,by:actor.user.id,assignedBy:actor.user.id,required,deadline:deadline||topic?.deadline,operationId,operationFingerprint:fingerprint,planId:trace.planId,planVersion:trace.planVersion,lessonId:trace.lessonId,lessonVersion:trace.lessonVersion}],
          createdAt: now
        })
      )
    );
    await Promise.all(
      selection.targets.map(member =>
        dbEngine.addNotification({
          id: `n_militia_assign_${Date.now()}_${member.id}`,
          userId: member.id,
          title: "Chuyên đề huấn luyện bắt buộc mới",
          message: `Đồng chí được phân công chuyên đề học tập: "${topic?.title || trace.lessonTitle}". Vui lòng hoàn thành học tập trước ngày hạn định.`,
          type: "info",
          read: false,
          createdAt: now
        })
      )
    );
    await dbEngine.addAuditLog({
      userId: actor.user.id,
      userName: actor.user.fullName,
      action: "Giao chuyen de theo thon/doi tuong dan quan",
      entityType: "topic",
      entityId: topicId,
      metadata: {
        scope: selection.scope,
        scopeLabel: `${selection.villageIds.join(",")} · ${selection.categories.join(",")}`,
        villageIds: selection.villageIds,
        categories: selection.categories,
        recipientCount: assignments.length,
        subjectIds: targetUserIds,
        topicId, operationId, operationFingerprint: fingerprint, planId: trace.planId, planVersion: trace.planVersion, lessonId: trace.lessonId, lessonVersion: trace.lessonVersion, assignedBy: actor.user.id, deadline: deadline || ""
      }
    });
    return res.json({
      message: `Đã giao chuyên đề cho ${assignments.length} dân quân.`,
      recipientCount: assignments.length,
      assignedCount: assignments.length,
      eligibleCount: selection.targets.length, operationId,
      planId: trace.planId, planVersion: trace.planVersion, lessonId: trace.lessonId, lessonVersion: trace.lessonVersion, assignedBy: actor.user.id,
      scope: selection.scope,
      villageIds: selection.villageIds,
      militiaCategories: selection.categories,
      targetUserIds,
      assignments,
      topic: updatedTopic
    });
  } catch (err: any) {
    return res.status(Number(err.status) || 400).json({ error: err.message || "Giao noi dung that bai.", code: err.code });
  }
});

// ----------------------------------------------------
// 3. LEARNING MODULE
// ----------------------------------------------------


app.post("/api/users/:id/confirm-handover", requireActiveUser, async (req, res) => {
  const actor = (await getActorContext(req))!;
  const target = await dbEngine.getUserById(req.params.id);
  if (!target) return res.status(404).json({ error: "Không tìm thấy tài khoản." });
  if (!(actor.user.role === UserRole.ADMIN || (actor.canManageMilitia && isMilitiaUser(target, actor.units)))) return res.status(403).json({ error: "Không có quyền xác nhận bàn giao tài khoản này." });
  if (!target.mustChangePassword) return res.status(409).json({ error: "Tài khoản đã kích hoạt/đổi mật khẩu, không cần xác nhận bàn giao." });
  if (req.body?.identityVerified !== true) return res.status(400).json({ error: "Cần xác minh đúng người sử dụng khi bàn giao trực tiếp." });
  const now = new Date();
  const updated = await dbEngine.updateUser(target.id, { activationStatus: "ready", handoverConfirmedAt: now.toISOString(), handoverConfirmedBy: actor.user.id, activationExpiresAt: new Date(now.getTime() + 15*60*1000).toISOString(), activationCodeHash: undefined, activationCodeSalt: undefined });
  await dbEngine.addAuditLog({ userId: actor.user.id, userName: actor.user.fullName, action: "Xac nhan ban giao tai khoan", entityType: "user", entityId: target.id, metadata: { username: target.username, activationExpiresAt: updated.activationExpiresAt } });
  res.json({ message: "Đã xác nhận bàn giao. Người dùng đăng nhập bằng tài khoản và mật khẩu khởi tạo, rồi đổi mật khẩu trong 15 phút.", user: sanitizeUser(updated) });
});

// Education quality records: backend is the official source. The actor is
// derived from the verified session; identity/role in the body is ignored.
const qualityActor = async (req: express.Request) => ({
  id: req.user!.id, fullName: req.user!.fullName, role: req.user!.role, unit: req.user!.unitId,
  organizationName: req.user!.organizationName, managementScopes: req.user!.managementScopes,
  villageId: req.user!.villageId, militiaCategory: req.user!.militiaCategory,
  subjectDirectory: (await dbEngine.getUsers()).map(u => ({ id:u.id, fullName:u.fullName, unit:u.unitId, organizationName:u.organizationName, villageId:u.villageId, militiaCategory:u.militiaCategory, role:u.role, position:u.position, forceStatus:u.forceStatus, accountStatus:u.accountStatus, isPartyMember:typeof (u as any).isPartyMember==="boolean"?(u as any).isPartyMember:(/đảng viên/i.test(String(u.position||""))?true:undefined) }))
});
const qualityError = (res: express.Response, error: any) =>
  res.status(Number(error?.status) || 500).json({ error: error?.message || "Không lưu được hồ sơ chất lượng.", code: error?.code || "QUALITY_RECORD_ERROR" });
app.get("/api/education-quality/records", requireActiveUser, async (req, res) => {
  try { const actor=(await getActorContext(req))!; const [records,allSessions,allParticipants]=await Promise.all([educationQualityRepository.list(await qualityActor(req)),centralizedRepository.listSessions(),centralizedRepository.listParticipants()]); const manager=actor.canManageMilitia||actor.user.role===UserRole.ADMIN; const centralizedSessions=allSessions.filter(s=>manager||learnerCanSeeSession(s,actor.user,sessionInScope)); const visibleIds=new Set(centralizedSessions.map(s=>s.id)); const centralizedParticipants=allParticipants.filter(p=>visibleIds.has(p.sessionId)&&(manager||p.userId===actor.user.id)); res.json({ records, counts: qualityCounts(records,centralizedSessions,centralizedParticipants) }); }
  catch (error) { qualityError(res, error); }
});
const auditReflectionTransition = async (req: express.Request, result: any) => {
  const record = result?.record;
  if (!record || record.type !== "reflection") return;
  let history: any[] = [];
  try { history = JSON.parse(record.payload?.history || "[]"); } catch { history = []; }
  const last = history[history.length - 1] || {};
  // History stores status transitions: returned -> submitted is a resubmission.
  // Unchanged retries do not append history, so their last entry predates
  // updatedAt and must not create a duplicate audit row. Compare instants,
  // not strings: Postgres returns updated_at with a +00:00 offset while the
  // history timestamp is ISO-Z, so string equality silently dropped the
  // initial reflection_submitted audit row in CI.
  if (result?.idempotent) return;
  const lastAt = Date.parse(last.at || ""), updatedAt = Date.parse(record.updatedAt || "");
  if (Number.isFinite(lastAt) && Number.isFinite(updatedAt) && lastAt !== updatedAt) return;
  const action = last.action === "submitted" && last.from === "returned" ? "resubmitted" : String(last.action || record.status || "");
  if (!["submitted", "returned", "resubmitted", "reviewed"].includes(action)) return;
  const users = await dbEngine.getUsers();
  const subject = users.find(u => u.id === record.learnerId);
  const actorId = last.by || req.user!.id;
  const actor = users.find(u => u.id === actorId);
  await dbEngine.addAuditLog({
    userId: actorId, userName: actor?.fullName || req.user!.fullName,
    action: `reflection_${action}`, entityType: "reflection", entityId: record.id,
    metadata: {
      subjectId: record.learnerId, subjectName: subject?.fullName || record.payload?.userName || "",
      topicId: record.payload?.topicId || "", status: record.status,
      transitionAt: last.at || record.updatedAt || "", recordVersion: record.version,
      villageId: record.villageId || subject?.villageId || "",
      militiaCategory: record.militiaCategory || subject?.militiaCategory || "",
      unit: record.unit || subject?.organizationName || "",
      scopeLabel: `${record.villageId || subject?.villageId || ""} · ${record.militiaCategory || subject?.militiaCategory || ""}`
    }
  });
};
app.post("/api/education-quality/records", requireActiveUser, async (req, res) => {
  try { const result = await educationQualityRepository.upsert(await qualityActor(req), req.body?.record || req.body, req.body?.expectedVersion); await auditReflectionTransition(req, result); res.json(result); }
  catch (error) { qualityError(res, error); }
});
app.patch("/api/education-quality/records/:id", requireActiveUser, async (req, res) => {
  try { const result = await educationQualityRepository.upsert(await qualityActor(req), { ...(req.body?.record || req.body), id: req.params.id }, req.body?.expectedVersion); await auditReflectionTransition(req, result); res.json(result); }
  catch (error) { qualityError(res, error); }
});
app.post("/api/education-quality/migrate", requireActiveUser, async (req, res) => {
  try {
    if (req.body?.confirmed !== true) return res.status(400).json({ error: "Cần xác nhận rõ ràng trước khi chuyển dữ liệu cũ.", code: "MIGRATION_NOT_CONFIRMED" });
    res.json(await educationQualityRepository.migrate(await qualityActor(req), String(req.body?.batchId || ""), Array.isArray(req.body?.records) ? req.body.records : []));
  } catch (error) { qualityError(res, error); }
});
app.post("/api/education-quality/rollback", requireActiveUser, async (req, res) => {
  try { res.json(await educationQualityRepository.rollback(await qualityActor(req), String(req.body?.batchId || ""))); }
  catch (error) { qualityError(res, error); }
});
app.post("/api/interactive/answer", requireActiveUser, async (req,res)=>{try{res.json(await educationQualityRepository.answerInteractive(await qualityActor(req),String(req.body?.promptId||""),Number(req.body?.choice)));}catch(e){qualityError(res,e);}});
app.get("/api/interactive/:promptId/aggregate", requireActiveUser, async (req,res)=>{try{res.json(await educationQualityRepository.interactiveAggregate(await qualityActor(req),req.params.promptId));}catch(e){qualityError(res,e);}});
app.post("/api/spaced-review/answer", requireActiveUser, async (req,res)=>{try{res.json(await educationQualityRepository.answerSpacedReview(await qualityActor(req),String(req.body?.id||""),Number(req.body?.choice)));}catch(e){qualityError(res,e);}});


// Phase05 achievements: official backend evidence only; manager decides, no auto award.
const achievementTargets=async()=>{const villages=await dbEngine.getVillages();const{selection}=await resolveMilitiaTargets({scope:"all"},villages);return selection?.targets||[];};
const achievementView=(r:any)=>({id:r.id,learnerId:r.learnerId,learnerName:r.payload.nomineeName,unit:r.unit,villageId:r.villageId,militiaCategory:r.militiaCategory,status:r.status,achievementType:r.payload.achievementType,category:r.payload.category,period:r.payload.period,basis:r.payload.basis,sourceRefs:JSON.parse(r.payload.sourceRefs||"[]"),sourceSummary:r.payload.sourceSummary,evaluatedAt:r.payload.evaluatedAt,history:JSON.parse(r.payload.history||"[]"),proposedBy:r.payload.proposedBy,confirmedBy:r.payload.confirmedBy,confirmedAt:r.payload.confirmedAt,publishedAt:r.payload.publishedAt,version:r.version,createdAt:r.createdAt,updatedAt:r.updatedAt});
const achievementRecords=async(req:any)=>(await educationQualityRepository.list(await qualityActor(req))).filter((r:any)=>r.type==="recognition"&&r.payload?.phase05);
app.get("/api/achievements/candidates",requireMilitiaScope,async(req,res)=>{const targets=await achievementTargets();const assignments=await dbEngine.getAssignments();const attempts=await dbEngine.getExamAttemptsScoped({userIds:targets.map(u=>u.id),assessmentType:"official"});const all=targets.map(u=>achievementSummary(u,assignments,attempts)).filter(x=>x.eligibleTypes.length);const pg=paginate(all,Number(req.query.page||1),Number(req.query.pageSize||50));res.json({items:pg.items,total:all.length,pagination:pg.pagination,note:"Căn cứ hỗ trợ đề xuất; không phải tiêu chuẩn khen thưởng tự động."});});
app.post("/api/achievements/proposals",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const target=(await achievementTargets()).find(u=>u.id===String(req.body?.learnerId||""));if(!target)return res.status(403).json({error:"Ngoài phạm vi quản lý."});if(target.id===actor.user.id)return res.status(403).json({error:"Không tự đề xuất/xác nhận thành tích của bản thân."});const type=String(req.body?.achievementType||"");if(!(ACHIEVEMENT_TYPES as readonly string[]).includes(type))return res.status(400).json({error:"Loại thành tích không hợp lệ."});const summary=achievementSummary(target,await dbEngine.getAssignments(),await dbEngine.getExamAttemptsScoped({userId:target.id,assessmentType:"official"}));const refs=summary.evidence[type as keyof typeof summary.evidence];if(!refs.length)return res.status(422).json({error:"Chưa đủ căn cứ backend cho loại thành tích này.",code:"INSUFFICIENT_EVIDENCE",summary});const claimed=Array.isArray(req.body?.sourceRefs)?req.body.sourceRefs.map(String):[];if(claimed.some((x:string)=>!refs.includes(x)))return res.status(422).json({error:"Căn cứ không thuộc người học/loại thành tích.",code:"INVALID_EVIDENCE_REF"});const period=String(req.body?.period||new Date().toISOString().slice(0,7));const uniqueKey=`${target.id}:${type}:${period}:${[...refs].sort().join(",")}`;const existing=(await achievementRecords(req)).find((r:any)=>r.payload.uniqueKey===uniqueKey&&r.status!=="revoked");if(existing)return res.json({item:achievementView(existing),deduplicated:true});const now=new Date().toISOString();const basis=summary.basis.find(b=>b.type===type);const record={id:`achievement_${Date.now()}_${target.id}`,type:"recognition",learnerId:target.id,status:"proposed",payload:{nomineeId:target.id,nomineeName:target.fullName,category:ACHIEVEMENT_LABELS[type as keyof typeof ACHIEVEMENT_LABELS],evidence:String(req.body?.note||basis?.label||""),phase05:"true",achievementType:type,period,basis:JSON.stringify(basis),sourceRefs:JSON.stringify(refs),sourceSummary:JSON.stringify(summary.metrics),evaluatedAt:summary.evaluatedAt,history:JSON.stringify([{action:"proposed",at:now,by:actor.user.id,basis}]),uniqueKey,createdAt:now}};const saved=await educationQualityRepository.upsert(await qualityActor(req),record);res.status(201).json({item:achievementView(saved.record),summary});}catch(e:any){qualityError(res,e);}});
app.post("/api/achievements/:id/decision",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const existing=(await achievementRecords(req)).find((r:any)=>r.id===req.params.id);if(!existing)return res.status(404).json({error:"Không tìm thấy ghi nhận."});const target=(await achievementTargets()).find(u=>u.id===existing.learnerId);if(!target)return res.status(403).json({error:"Ngoài phạm vi quản lý."});if(existing.learnerId===actor.user.id)return res.status(403).json({error:"Không tự xác nhận thành tích của bản thân."});const decision=String(req.body?.decision||"");const map:any={confirm:"approved",publish:"announced",revoke:"revoked",adjust:existing.status};if(!map[decision])return res.status(400).json({error:"Quyết định không hợp lệ."});if(decision==="publish"&&existing.status!=="approved")return res.status(409).json({error:"Chỉ công bố thành tích đã xác nhận."});const now=new Date().toISOString();const history=[...JSON.parse(String(existing.payload.history||"[]")),{action:decision,at:now,by:actor.user.id,reason:String(req.body?.reason||"")}];const payload:any={...existing.payload,history:JSON.stringify(history),decisionReason:String(req.body?.reason||existing.payload.decisionReason||"")};if(decision==="confirm"){payload.confirmedBy=actor.user.id;payload.confirmedAt=now;}if(decision==="publish")payload.publishedAt=now;if(decision==="revoke"){payload.revokedBy=actor.user.id;payload.revokedAt=now;}if(decision==="adjust"&&req.body?.note)payload.evidence=String(req.body.note);const saved=await educationQualityRepository.upsert(await qualityActor(req),{id:existing.id,type:"recognition",learnerId:existing.learnerId,status:map[decision],payload},Number(req.body?.expectedVersion));res.json({item:achievementView(saved.record)});}catch(e:any){qualityError(res,e);}});
app.get("/api/achievements/mine",requireActiveUser,async(req,res)=>{const records=await achievementRecords(req);res.json({items:records.filter((r:any)=>r.learnerId===req.user!.id).map(achievementView)});});
app.get("/api/achievements/published",requireActiveUser,async(req,res)=>{const records=await achievementRecords(req);const all=records.filter((r:any)=>r.status==="announced").map(achievementView);const pg=paginate(all,Number(req.query.page||1),Number(req.query.pageSize||50));res.json({items:pg.items,total:all.length,pagination:pg.pagination});});
app.get("/api/achievements/stats",requireMilitiaScope,async(req,res)=>{const records=await achievementRecords(req);const stats=achievementStats(records,{from:String(req.query.from||""),to:String(req.query.to||""),unit:String(req.query.unit||""),militiaCategory:String(req.query.militiaCategory||""),villageId:String(req.query.villageId||"")});const pg=paginate(stats.items.map(achievementView),Number(req.query.page||1),Number(req.query.pageSize||50));res.json({...stats,items:pg.items,pagination:pg.pagination});});


// Phase06 centralized sessions: manager-organized, backend attendance/completion evidence.
const sessionView=(s:any,participants:any[],userId?:string)=>{const ps=uniqueParticipants(participants.filter(p=>p.sessionId===s.id));return{...s,participants:ps,myParticipant:ps.find(p=>p.userId===userId)||null};};
app.post("/api/centralized-sessions",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const targets=await achievementTargets();const users=await dbEngine.getUsers();const instructor=req.body?.instructorId?users.find((u:any)=>u.id===String(req.body.instructorId)&&u.accountStatus==="active"):actor.user;const records=await educationQualityRepository.list({id:actor.user.id,role:actor.user.role,unit:actor.user.unitId,organizationName:actor.user.organizationName,managementScopes:actor.user.managementScopes} as any);const legacyTopic=!req.body?.lessonId&&!req.body?.planId&&(req.body?.topicId||req.body?.targetId)?await dbEngine.getTopicById(String(req.body.topicId||req.body.targetId)):undefined;const guard=assertSessionCreate(req.body,records,targets.map((u:any)=>u.id),actor.user,!!instructor,legacyTopic);const trace=guard.trace;const scope=guard.scope;let selected=targets.filter((u:any)=>sessionInScope({scope,villageId:req.body.villageId,militiaCategory:req.body.militiaCategory,participantUserIds:req.body.participantUserIds||[]},u));if(guard.participantUserIds)selected=selected.filter((u:any)=>guard.participantUserIds!.includes(u.id));if(!selected.length)return res.status(422).json({error:"Không có người học thuộc phạm vi đã chọn.",code:"RECIPIENTS_EMPTY"});const operationId=operationIdOf(req.body)||`session_${crypto.randomUUID()}`;const fingerprint=operationFingerprint({title:req.body.title,lessonId:trace.lessonId,planId:trace.planId,startsAt:req.body.startsAt,endsAt:req.body.endsAt,place:req.body.place,instructorId:instructor.id,scope,villageId:req.body.villageId||"",militiaCategory:req.body.militiaCategory||"",recipientIds:selected.map((u:any)=>u.id).sort()});const prior=findOperation(await centralizedRepository.listSessions(),operationId,fingerprint);if(prior)return res.json({item:sessionView(prior,await centralizedRepository.listParticipants(),actor.user.id),idempotent:true,operationId});const now=new Date().toISOString();const session=await centralizedRepository.createSession({id:`session_${Date.now()}_${crypto.randomUUID().slice(0,8)}`,title:String(req.body.title).trim(),topicId:trace.topicId,topicTitle:req.body.topicTitle||trace.lessonTitle||trace.topicId,lessonId:trace.lessonId,lessonVersion:trace.lessonVersion,planId:trace.planId,planVersion:trace.planVersion,materialIds:Array.isArray(req.body.materialIds)?req.body.materialIds:(trace.lessonId?[trace.lessonId]:[trace.topicId]),startsAt:req.body.startsAt,endsAt:req.body.endsAt,place:String(req.body.place).trim(),instructorName:String(req.body.instructorName).trim(),instructorId:instructor.id,scope,villageId:req.body.villageId||null,militiaCategory:req.body.militiaCategory||null,participantUserIds:selected.map((u:any)=>u.id),status:"draft",operationId,operationFingerprint:fingerprint,history:[{action:"created",at:now,by:actor.user.id,operationId,planId:trace.planId,planVersion:trace.planVersion,lessonId:trace.lessonId,lessonVersion:trace.lessonVersion,instructorId:instructor.id}],createdBy:actor.user.id,createdAt:now});const participants=[];for(const u of selected)participants.push(await centralizedRepository.createParticipant({id:`sp_${session.id}_${u.id}`,sessionId:session.id,userId:u.id,learnerName:u.fullName,unit:u.organizationName||u.unitId,villageId:u.villageId,militiaCategory:u.militiaCategory,status:"assigned",registrationStatus:"assigned",attendanceStatus:"pending",completionStatus:"pending",planId:trace.planId,lessonId:trace.lessonId,history:[{action:"assigned",at:now,by:actor.user.id,operationId}],createdAt:now}));res.status(201).json({item:sessionView(session,participants,actor.user.id),operationId});}catch(e:any){res.status(e.status||500).json({error:e.message,code:e.code});}});
app.get("/api/centralized-sessions",requireActiveUser,async(req,res)=>{const actor=(await getActorContext(req))!;const[sessions,participants]=await Promise.all([centralizedRepository.listSessions(),centralizedRepository.listParticipants()]);const manager=actor.canManageMilitia||actor.user.role===UserRole.ADMIN;const all=sessions.filter(s=>manager||(learnerCanSeeSession(s,actor.user,sessionInScope))).map(s=>sessionView(s,manager?participants:participants.filter(p=>p.userId===actor.user.id),actor.user.id));const pg=paginate(all,Number(req.query.page||1),Number(req.query.pageSize||50));res.json({items:pg.items,total:all.length,pagination:pg.pagination});});
app.post("/api/centralized-sessions/:id/transition",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const session=(await centralizedRepository.listSessions()).find((s:any)=>s.id===req.params.id);if(!session)return res.status(404).json({error:"Không tìm thấy buổi học.",code:"SESSION_NOT_FOUND"});const next=String(req.body?.status||"");const records=["approved","published"].includes(next)?await educationQualityRepository.list({id:actor.user.id,role:actor.user.role,unit:actor.user.unitId,organizationName:actor.user.organizationName,managementScopes:actor.user.managementScopes} as any):undefined;const legacyTopic=!session.lessonId&&!session.planId&&session.topicId?await dbEngine.getTopicById(String(session.topicId)):undefined;const guard=assertSessionTransition(session,next,{reason:req.body?.reason,records,actor:actor.user,legacyTopic});if(guard.idempotent)return res.json({item:session,idempotent:true});const now=new Date().toISOString();const saved=await centralizedRepository.updateSession(session.id,{...session,status:next,cancelReason:next==="cancelled"?String(req.body?.reason||"").trim():(session.cancelReason||""),history:[...(session.history||[]),{action:next,at:now,by:actor.user.id,reason:String(req.body?.reason||"").trim()}]},req.body?.expectedVersion===undefined?session.version:Number(req.body.expectedVersion));res.json({item:saved});}catch(e:any){res.status(e.status||500).json({error:e.message,code:e.code});}});
app.post("/api/centralized-sessions/:id/register",requireActiveUser,async(req,res)=>{try{const actor=(await getActorContext(req))!;const session=(await centralizedRepository.listSessions()).find(s=>s.id===req.params.id);if(!session||session.status!=="published")return res.status(404).json({error:"Buổi học chưa công bố."});const eligible=await achievementTargets();if(!eligible.some((u:any)=>u.id===actor.user.id)||!sessionInScope(session,actor.user))return res.status(403).json({error:"Ngoài phạm vi tham dự.",code:"RECIPIENT_OUT_OF_SCOPE"});const participants=await centralizedRepository.listParticipants();let mine=participants.find(p=>p.sessionId===session.id&&p.userId===actor.user.id);const now=new Date().toISOString();if(!mine)return res.status(403).json({error:"Không thuộc danh sách buổi học.",code:"NOT_ON_ROSTER"});else if(mine.registrationStatus!=="registered")mine=await centralizedRepository.updateParticipant(mine.id,{...mine,status:"registered",registrationStatus:"registered",history:[...(mine.history||[]),{action:"registered",at:now,by:actor.user.id}]},mine.version);res.json({item:mine});}catch(e:any){res.status(e.status||500).json({error:e.message,code:e.code});}});
app.post("/api/centralized-sessions/:id/attendance",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const session=(await centralizedRepository.listSessions()).find(s=>s.id===req.params.id);if(!session)return res.status(404).json({error:"Không tìm thấy buổi học."});const participants=uniqueParticipants(await centralizedRepository.listParticipants());const part=participants.find(p=>p.sessionId===session.id&&(p.id===req.body?.participantId||p.userId===req.body?.userId));if(!part)return res.status(404).json({error:"Không thuộc danh sách buổi học.",code:"NOT_ON_ROSTER"});const targets=await achievementTargets();const target=targets.find(u=>u.id===part.userId);if(!target)return res.status(403).json({error:"Ngoài phạm vi quản lý."});const attendance=String(req.body?.attendanceStatus||"");let evidence:any={complete:false};if(attendance==="present"&&session.status==="published")evidence=await verifyAssignmentCompletion(target,session.topicId,{id:session.id,sessionId:session.id,requireLinkedEvidence:true,createdAt:session.createdAt||session.startsAt});const out=applyAttendance({session,participant:part,attendanceStatus:attendance,evidence,actorId:actor.user.id,now:new Date().toISOString(),note:req.body?.note||"",operationId:String(req.body?.operationId||req.body?.idempotencyKey||"")});if(out.idempotent){const claim=attendanceIdempotentClaim({participant:part,expectedVersion:req.body?.expectedVersion,operationReplay:(out as any).operationReplay});const item=claim.touch?await centralizedRepository.updateParticipant(part.id,part,claim.expectedVersion):part;return res.json({item,idempotent:true});}const saved=await centralizedRepository.updateParticipant(part.id,out.participant,req.body?.expectedVersion===undefined?part.version:Number(req.body.expectedVersion));res.json({item:saved});}catch(e:any){res.status(e.status||500).json({error:e.message,code:e.code});}});
app.post("/api/centralized-sessions/:id/makeup",requireMilitiaScope,async(req,res)=>{try{const actor=(await getActorContext(req))!;const session=(await centralizedRepository.listSessions()).find(s=>s.id===req.params.id);if(!session)return res.status(404).json({error:"Không tìm thấy buổi học."});const part=uniqueParticipants(await centralizedRepository.listParticipants()).find(p=>p.sessionId===session.id&&(p.id===req.body?.participantId||p.userId===req.body?.userId));if(!part)return res.status(404).json({error:"Không thuộc danh sách buổi học.",code:"NOT_ON_ROSTER"});const targets=await achievementTargets();if(!targets.some(u=>u.id===part.userId))return res.status(403).json({error:"Ngoài phạm vi quản lý."});const draft=buildMakeupAssignment({session,participant:part,reason:req.body?.reason,deadline:req.body?.deadline,lessonVersion:req.body?.lessonVersion,actorId:actor.user.id,now:new Date().toISOString()});const existing=(await dbEngine.getAssignments()).find((a:any)=>a.id===draft.id||(a.makeup&&a.originalSessionId===session.id&&a.assignedToUserId===part.userId&&!["completed","exempt","equivalent"].includes(a.participantStatus||"")));if(existing)return res.json({item:existing,participant:part,idempotent:true});const assignment=await dbEngine.addAssignment(draft as any);const savedPart=await centralizedRepository.updateParticipant(part.id,{...part,makeupAssignmentId:assignment.id,makeupReason:draft.makeupReason,makeupDeadline:draft.deadline,lessonVersion:draft.lessonVersion,history:[...(part.history||[]),{action:"makeup_assigned",assignmentId:assignment.id,originalSessionId:session.id,lessonVersion:draft.lessonVersion,reason:draft.makeupReason,deadline:draft.deadline,at:draft.createdAt,by:actor.user.id}]},part.version);res.status(201).json({item:assignment,participant:savedPart});}catch(e:any){res.status(e.status||500).json({error:e.message,code:e.code});}});
app.get("/api/centralized-sessions/report",requireMilitiaScope,async(req,res)=>{const[sessions,participants]=await Promise.all([centralizedRepository.listSessions(),centralizedRepository.listParticipants()]);const report=sessionReport(sessions,participants,{from:String(req.query.from||""),to:String(req.query.to||""),unit:String(req.query.unit||""),villageId:String(req.query.villageId||""),militiaCategory:String(req.query.militiaCategory||"")});const pg=paginate(report.items,Number(req.query.page||1),Number(req.query.pageSize||50));res.json({...report,items:pg.items,pagination:pg.pagination});});

app.get("/api/learning/topics", requireActiveUser, async (req, res) => {
  const user = req.user!;
  const topics = await dbEngine.getTopics();
  const progressList = await dbEngine.getProgressForUser(user.id);

  // Map progress status onto topics dynamically
  const enrichedTopics = topics.map(t => {
    const prog = progressList.find(p => p.topicId === t.id);
    return {
      ...t,
      status: prog ? prog.status : LearningStatus.NOT_STARTED,
      progressPercent: prog ? prog.progressPercent : 0,
      needReview: prog ? prog.needReview : false
    };
  });

  res.json(enrichedTopics);
});

app.get("/api/learning/topics/:id", requireActiveUser, async (req, res) => {
  const topic = await dbEngine.getTopicById(req.params.id);
  if (!topic) return res.status(404).json({ error: "Không tìm thấy chuyên đề học tập." });

  const user = req.user!;
  const sections = await dbEngine.getSectionsByTopicId(topic.id);
  const prog = (await dbEngine.getProgressForUser(user.id)).find(p => p.topicId === topic.id);

  res.json({
    ...topic,
    sections,
    progress: prog || null
  });
});

app.post("/api/learning/topics", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR]), async (req, res) => {
  const { title, category, description, objective, content, difficulty, estimatedMinutes, required, reflectionRequired, reflectionReviewRequired, quizRequired } = req.body;
  if (!title || !category || !content) {
    return res.status(400).json({ error: "Tiêu đề, phân loại chính và nội dung bài học bắt buộc phải cung cấp." });
  }

  const currentUser = req.user!;
  const newTopic: LearningTopic = {
    id: `t_${Date.now()}`,
    title,
    category,
    description: description || "",
    objective: objective || "",
    content,
    contentType: "document",
    estimatedMinutes: Number(estimatedMinutes) || 15,
    required: !!required,
    reflectionRequired: reflectionRequired !== false,
    reflectionReviewRequired: reflectionReviewRequired !== false,
    quizRequired: quizRequired !== false,
    difficulty: difficulty || "Trung bình",
    tags: [category, "Mới soạn"],
    references: ["Tài liệu học tập chính quy"],
    createdBy: currentUser.id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    assignedUnitIds: [],
    assignedUserIds: []
  };

  await dbEngine.addTopic(newTopic);

  await dbEngine.addAuditLog({
    userId: currentUser.id,
    userName: currentUser.fullName,
    action: "Soạn thảo bài giảng mới",
    entityType: "topic",
    entityId: newTopic.id,
    metadata: { title }
  });

  res.json(newTopic);
});

app.patch("/api/learning/topics/:id", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR]), async (req, res) => {
  const currentUser = req.user!;
  try {
    const existingTopic = await dbEngine.getTopicById(req.params.id);
    if (!existingTopic) return res.status(404).json({ error: "Không tìm thấy chuyên đề học tập." });
    if (!canManageTopicRecord(currentUser, existingTopic)) {
      return res.status(403).json({ error: "Không có quyền chỉnh sửa chuyên đề ngoài phạm vi đơn vị." });
    }
    if (
      req.body?.assignedVillageIds !== undefined ||
      req.body?.assignedMilitiaCategories !== undefined ||
      req.body?.assignmentScope !== undefined
    ) {
      const actor = await getActorContext(req);
      if (!actor?.canManageMilitia) {
        return res.status(403).json({
          error: "Chi Ban CHQS scope moi giao chuyen de theo thon/doi tuong dan quan."
        });
      }
    }
    const updated = await dbEngine.updateTopic(req.params.id, req.body);
    
    await dbEngine.addAuditLog({
      userId: currentUser.id,
      userName: currentUser.fullName,
      action: "Chỉnh sửa bài giảng",
      entityType: "topic",
      entityId: updated.id,
      metadata: { title: updated.title }
    });

    res.json(updated);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/learning/topics/:id/assign", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const topicId = req.params.id;
  const { assignedUnitIds, assignedUserIds, deadline, required } = req.body;
  const militiaScopeRequested =
    req.body?.assignmentScope !== undefined ||
    req.body?.scope !== undefined ||
    req.body?.assignedVillageIds !== undefined ||
    req.body?.assignedMilitiaCategories !== undefined ||
    req.body?.villageId !== undefined ||
    req.body?.militiaCategory !== undefined;
  const currentUser = req.user!;
  const safeAssignedUnitIds = Array.isArray(assignedUnitIds) ? assignedUnitIds : [];
  const safeAssignedUserIds = Array.isArray(assignedUserIds) ? assignedUserIds : [];

  try {
    const existingTopic = await dbEngine.getTopicById(topicId);
    if (!existingTopic) return res.status(404).json({ error: "Không tìm thấy chuyên đề học tập." });
    // Giao theo thôn/đối tượng dân quân: chỉ Ban CHQS scope, danh sách
    // người nhận do máy chủ resolve (không tin assignedUserIds từ client).
    let militiaSelection: MilitiaTargetSelection | null = null;
    if (militiaScopeRequested) {
      const actor = await getActorContext(req);
      if (!actor?.canManageMilitia) {
        return res.status(403).json({
          error: "Chi Ban CHQS scope moi giao chuyen de theo thon/doi tuong dan quan."
        });
      }
      const villages = await dbEngine.getVillages();
      const resolved = await resolveMilitiaTargets(req.body, villages);
      if (resolved.error || !resolved.selection) {
        return res.status(400).json({ error: resolved.error || "Pham vi giao khong hop le." });
      }
      militiaSelection = resolved.selection;
    } else {
      if (!canManageTopicRecord(currentUser, existingTopic)) {
        return res.status(403).json({ error: "Không có quyền phân phối chuyên đề ngoài phạm vi đơn vị." });
      }
      if (!await canAssignLearningTargets(currentUser, safeAssignedUnitIds, safeAssignedUserIds)) {
        return res.status(403).json({ error: "Giảng viên chỉ được phân công trong phạm vi đơn vị được duyệt." });
      }
    }
    const resolvedUserIds = militiaSelection
      ? militiaSelection.targets.map(user => user.id)
      : safeAssignedUserIds;
    const topic = await dbEngine.updateTopic(topicId, {
      assignedUnitIds: safeAssignedUnitIds,
      assignedUserIds: resolvedUserIds,
      ...(militiaSelection
        ? {
            assignedVillageIds: militiaSelection.villageIds,
            assignedMilitiaCategories: militiaSelection.categories,
            assignmentScope: militiaSelection.scope
          }
        : {}),
      deadline: deadline || undefined,
      required: required !== undefined ? !!required : true
    });

    // Create assignments records in DB
    const assignmentWrites: Promise<LearningAssignment>[] = [];
    if (assignedUnitIds && Array.isArray(assignedUnitIds)) {
      assignedUnitIds.forEach((unitId) => {
        assignmentWrites.push(dbEngine.addAssignment({
          id: `assign_${Date.now()}_${unitId}`,
          topicId,
          assignedToUnitId: unitId,
          assignedBy: currentUser.id,
          required: topic.required,
          deadline: topic.deadline,
          status: "pending",
          createdAt: new Date().toISOString()
        }));
      });
    }
    const existingTopicAssignments = await dbEngine.getAssignments();
    resolvedUserIds.filter(userId=>!existingTopicAssignments.some(a=>a.topicId===topicId&&a.assignedToUserId===userId&&!["exempt","completed","equivalent"].includes(a.participantStatus||""))).forEach((userId) => {
      const member = militiaSelection?.targets.find(user => user.id === userId);
      assignmentWrites.push(dbEngine.addAssignment({
        id: `assign_${Date.now()}_${userId}`,
        topicId,
        assignedToUserId: userId,
        assignedVillageId: member?.villageId,
        assignedMilitiaCategory: member
          ? normalizeMilitiaCategory(member.militiaCategory) || undefined
          : undefined,
        assignmentScope: militiaSelection?.scope,
        assignedBy: currentUser.id,
        required: topic.required,
        deadline: topic.deadline,
        status: "pending", participantStatus: "not_started", progressPercent: 0,
        history: [{action:"assigned",at:new Date().toISOString(),by:currentUser.id,required:topic.required,deadline:topic.deadline}],
        createdAt: new Date().toISOString()
      }));
    });
    await Promise.all(assignmentWrites);

    // Log Audit
    await dbEngine.addAuditLog({
      userId: currentUser.id,
      userName: currentUser.fullName,
      action: "Phân phối giáo trình huấn luyện",
      entityType: "topic",
      entityId: topicId,
      metadata: {
        title: topic.title,
        assignedUnits: assignedUnitIds,
        ...(militiaSelection
          ? {
              scope: militiaSelection.scope,
              villageIds: militiaSelection.villageIds,
              categories: militiaSelection.categories,
              recipientCount: militiaSelection.targets.length
            }
          : {})
      }
    });

    // Create notifications for members in units
    const allUsers = await dbEngine.getUsers();
    const members = militiaSelection
      ? militiaSelection.targets
      : allUsers.filter(u => u.role === UserRole.MEMBER &&
          (assignedUnitIds?.includes(u.unitId) || assignedUserIds?.includes(u.id))
        );

    await Promise.all(members.map((member) => dbEngine.addNotification({
        id: `n_assign_${Date.now()}_${member.id}`,
        userId: member.id,
        title: "Chuyên đề huấn luyện bắt buộc mới",
        message: `Đồng chí được phân công chuyên đề học tập: "${topic.title}". Vui lòng hoàn thành học tập trước ngày hạn định.`,
        type: "info",
        read: false,
        createdAt: new Date().toISOString()
      })));

    res.json({
      message: "Phân phối học tập thành công.",
      topic,
      ...(militiaSelection
        ? {
            recipientCount: militiaSelection.targets.length,
            targetUserIds: resolvedUserIds,
            scope: militiaSelection.scope
          }
        : {})
    });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.get("/api/learning/my-assignments", requireActiveUser, async (req, res) => {
  const user = req.user!;
  const items=await dbEngine.getAssignmentsForUser(user.id, user.unitId);
  const topics=await dbEngine.getTopics();const progress=await dbEngine.getProgressForUser(user.id);
  res.json(items.filter(a=>a.assignedToUserId===user.id).map(a=>assignmentView({...a,progressPercent:Math.max(a.progressPercent||0,progress.find(p=>p.topicId===a.topicId)?.progressPercent||0)},topics.find(t=>t.id===a.topicId),user)));
});
app.get("/api/militia/assignments/report", requireMilitiaScope, async (req,res)=>{
 const villages=await dbEngine.getVillages();const {selection}=await resolveMilitiaTargets({scope:"all"},villages);
 const ids=new Set(selection?.targets.map(u=>u.id)||[]);const users=await dbEngine.getUsers();const topics=await dbEngine.getTopics();
 const items=(await dbEngine.getAssignments()).filter(a=>a.assignedToUserId&&ids.has(a.assignedToUserId)).map(a=>assignmentView(a,topics.find(t=>t.id===a.topicId),users.find(u=>u.id===a.assignedToUserId)));
 res.json(assignmentReport(items,Number(req.query.page||1),Number(req.query.pageSize||50),new Map(users.map(u=>[u.id,canonicalUnitName(u.organizationName||u.unitId)]))));
});
app.post("/api/militia/assignments/:id/decision", requireMilitiaScope, async (req,res)=>{
 const actor=(await getActorContext(req))!;const a=(await dbEngine.getAssignments()).find(x=>x.id===req.params.id);
 if(!a||!a.assignedToUserId)return res.status(404).json({error:"Không tìm thấy nhiệm vụ."});
 const villages=await dbEngine.getVillages();const {selection}=await resolveMilitiaTargets({scope:"all"},villages);
 if(!selection?.targets.some(u=>u.id===a.assignedToUserId))return res.status(403).json({error:"Ngoài phạm vi quản lý."});
 const decision=String(req.body?.decision||"");const reason=String(req.body?.reason||"").trim();
 if(!["exempt","deferred","equivalent","completed"].includes(decision)||!reason)return res.status(400).json({error:"Cần quyết định và căn cứ hợp lệ."});
 const deferredUntil=decision==="deferred"?String(req.body?.deferredUntil||""):a.deferredUntil;
 const deferredDate=validDate(deferredUntil);if(decision==="deferred"&&(!deferredDate||deferredDate<=new Date()))return res.status(400).json({error:"Thời hạn hoãn không hợp lệ hoặc phải ở tương lai."});
 const now=new Date().toISOString();
 let updated;try{updated=await dbEngine.updateAssignment(a.id,{participantStatus:decision as any,status:decision==="completed"||decision==="equivalent"?"completed":"pending",decisionReason:reason,decisionBy:actor.user.id,decisionAt:now,deferredUntil,completedAt:decision==="completed"||decision==="equivalent"?now:undefined,completionSource:decision==="completed"?"manager_confirm":decision==="equivalent"?"equivalent_confirm":undefined,history:[...(a.history||[]),{action:decision,reason,deferredUntil,at:now,by:actor.user.id}]},Number(req.body?.expectedVersion??a.version??1));
}catch(e:any){return res.status(e.status||500).json({error:e.message,code:e.code});}
 await dbEngine.addAuditLog({userId:actor.user.id,userName:actor.user.fullName,action:"Quyết định nhiệm vụ học tập",entityType:"learning_assignment",entityId:a.id,metadata:{decision,reason,deferredUntil}});
 res.json(assignmentView(updated));
});

app.post("/api/learning/progress/start", requireActiveUser, async (req, res) => {
  const { topicId, assignmentId, sessionId } = req.body;
  const user = req.user!;
  if (!topicId) return res.status(400).json({ error: "Mục tiêu bài học cần thiết." });

  const prog = await dbEngine.updateProgress(user.id, topicId, 10, LearningStatus.IN_PROGRESS);
  await syncAssignmentProgress(user.id,topicId,10);res.json(prog);
});

app.post("/api/learning/progress/update", requireActiveUser, async (req, res) => {
  const { topicId, progressPercent, status, needReview } = req.body;
  const user = req.user!;
  if (!topicId) return res.status(400).json({ error: "Thông tin bài giảng không đúng." });

  const pct=Math.max(0,Math.min(100,Number(progressPercent)||0));
  const evidence=pct>=100?await verifyTopicCompletion(user,topicId):null;
  const prog = await dbEngine.updateProgress(user.id, topicId, pct, evidence?.complete?LearningStatus.COMPLETED:LearningStatus.IN_PROGRESS, !!needReview);
  await syncAssignmentProgress(user.id,topicId,pct,!!evidence?.complete,user);res.json({...prog,completionEvidence:evidence});
});

app.post("/api/learning/progress/complete", requireActiveUser, async (req, res) => {
  const { topicId, assignmentId, sessionId } = req.body;
  const user = req.user!;
  if (!topicId) return res.status(400).json({ error: "Thông tin bài giảng không đúng." });

  const evidence=await verifyTopicCompletion(user,topicId);
  if(!evidence.complete)return res.status(422).json({error:"Chưa đủ bài thu hoạch và bài ôn tập đạt 6/10 để hoàn thành.",code:"COMPLETION_EVIDENCE_MISSING",completionEvidence:evidence});
  const prog = await dbEngine.updateProgress(user.id, topicId, 100, LearningStatus.COMPLETED);
  await syncAssignmentProgress(user.id,topicId,100,true,user);

  // Audit completed lesson
  const topic = await dbEngine.getTopicById(topicId);
  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "lesson_completed",
    entityType: "topic",
    entityId: topicId,
    metadata: { title: topic?.title, subjectId: user.id, subjectName: user.fullName, topicId,
      villageId: user.villageId || "", militiaCategory: user.militiaCategory || "",
      unit: user.organizationName || "", scopeLabel: `${user.villageId || ""} · ${user.militiaCategory || ""}` }
  });

  res.json(prog);
});

// ----------------------------------------------------
// 4. QUIZ / TRẮC NGHIỆM TỰ LUYỆN
// ----------------------------------------------------

app.get("/api/quiz/questions", requireActiveUser, async (req, res) => {
  const manager = [UserRole.ADMIN, UserRole.INSTRUCTOR, UserRole.POLITICAL_OFFICER].includes(req.user!.role);
  const rows = (await dbEngine.getQuestions())
    .filter(q => !req.query.topicId || q.topicId === String(req.query.topicId))
    .filter(q => !req.query.bankStatus || normalizeBankStatus(q.bankStatus) === normalizeBankStatus(String(req.query.bankStatus)))
    .filter(q => !req.query.assessmentType || !(q.assessmentTypes?.length) || q.assessmentTypes.includes(String(req.query.assessmentType) as any))
    .filter(q => !req.query.type || q.type === String(req.query.type))
    .filter(q => { const needle=String(req.query.search||"").trim().toLowerCase(); return !needle || [q.questionText,q.topicTitle,q.lessonTitle,q.source,q.reference,...(q.tags||[])].join(" ").toLowerCase().includes(needle); })
    // Learners only see published review questions, answers redacted.
    .filter(q => manager || (normalizeBankStatus(q.bankStatus) === "published" &&
      (!(q.assessmentTypes?.length) || q.assessmentTypes.includes("review"))))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const visible = manager ? rows : redactQuestionsForLearner(rows);
  if (req.query.page !== undefined || req.query.pageSize !== undefined) {
    return res.json(paginateQuestionBank(visible, req.query.page, req.query.pageSize));
  }
  res.json(visible);
});

app.get("/api/quiz/by-topic/:topicId", requireActiveUser, async (req, res) => {
  const topicId = req.params.topicId;
  const questions = await dbEngine.getQuestionsByTopic(topicId);
  res.json(redactQuestionsForLearner(questions));
});

app.post("/api/quiz/check-answer", requireActiveUser, async (req, res) => {
  // Chấm từng câu ôn tập phía máy chủ: đáp án đúng không gửi xuống thiết bị
  // trước khi trả lời; câu chỉ dành cho kiểm tra chính thức/thi thử bị từ chối
  // để không lộ đáp án kỳ kiểm tra qua đường ôn tập.
  const question = (await dbEngine.getQuestions()).find(q => q.id === String(req.body?.questionId || ""));
  if (!question) return res.status(404).json({ error: "Không tìm thấy câu hỏi ôn tập." });
  if (question.assessmentTypes?.length && !question.assessmentTypes.includes("review"))
    return res.status(403).json({ error: "Câu hỏi này không thuộc ngân hàng ôn tập.", code: "NOT_REVIEW_QUESTION" });
  if (normalizeBankStatus(question.bankStatus) !== "published")
    return res.status(403).json({ error: "Câu hỏi chưa được phê duyệt/phát hành cho ôn tập.", code: "QUESTION_NOT_PUBLISHED" });
  const selected = req.body?.selectedAnswers;
  if (!Array.isArray(selected) || !selected.length || selected.some((v:any)=>!Number.isInteger(v)||v<0||v>=question.options.length))
    return res.status(400).json({ error: "Đáp án lựa chọn không hợp lệ." });
  const correct = selected.length === question.correctAnswers.length &&
    question.correctAnswers.every(v => selected.includes(v));
  res.json({ correct, correctAnswers: question.correctAnswers, explanation: question.explanation || "",
    reference: question.reference || "", topicId: question.topicId, lessonTitle: question.lessonTitle });
});

app.post("/api/quiz/questions", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const normalized = normalizeQuestionBankInput(req.body || {});
  const issues = questionBankValidationIssues(normalized);
  if (issues.length) return res.status(400).json({ error: "Dữ liệu câu hỏi không hợp lệ.", code: "QUESTION_INVALID", issues });
  const topic = await dbEngine.getTopicById(normalized.topicId);
  if (!topic) return res.status(404).json({ error: "Không tìm thấy chuyên đề cho câu hỏi." });
  if (!canManageTopicRecord(req.user!, topic) && req.user!.role !== UserRole.POLITICAL_OFFICER) {
    return res.status(403).json({ error: "Không có quyền tạo câu hỏi ngoài phạm vi chuyên đề được duyệt." });
  }
  const id = normalized.id || `q_${crypto.randomUUID()}`;
  if ((await dbEngine.getQuestions()).some(q => q.id === id))
    return res.status(409).json({ error: "Mã câu hỏi đã tồn tại.", code: "QUESTION_DUPLICATE" });
  // New bank questions always start as draft; approval/publication go
  // through the lifecycle transition, never smuggled into creation.
  const question: Question = {
    ...normalized, id, type: normalized.type as QuestionType,
    difficulty: normalized.difficulty as Question["difficulty"],
    bankStatus: "draft", createdBy: req.user!.id,
    history: [{ action: "created", at: new Date().toISOString(), by: req.user!.id }]
  };
  const created = await dbEngine.addQuestion(question);
  await dbEngine.addAuditLog({ userId: req.user!.id, userName: req.user!.fullName,
    action: "Tạo câu hỏi (bản nháp)", entityType: "question", entityId: created.id,
    metadata: { topicId: normalized.topicId } });
  res.status(201).json(created);
});

app.patch("/api/quiz/questions/:id", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const existingQuestion = (await dbEngine.getQuestions()).find(question => question.id === req.params.id);
  if (!existingQuestion) return res.status(404).json({ error: "Không tìm thấy câu hỏi." });
  if (req.body?.bankStatus !== undefined && normalizeBankStatus(req.body.bankStatus) !== normalizeBankStatus(existingQuestion.bankStatus))
    return res.status(400).json({ error: "Dùng quy trình duyệt/công bố/ngừng sử dụng câu hỏi.", code: "QUESTION_TRANSITION_REQUIRED" });
  const editError = questionBankEditError(existingQuestion.bankStatus);
  if (editError) return res.status(409).json({ error: "Câu hỏi đã duyệt/công bố không sửa tại chỗ; hãy ngừng sử dụng rồi soạn bản mới.", code: editError });
  const merged = normalizeQuestionBankInput({ ...existingQuestion, ...req.body, id: existingQuestion.id });
  const issues = questionBankValidationIssues(merged);
  if (issues.length) return res.status(400).json({ error: "Dữ liệu câu hỏi không hợp lệ.", code: "QUESTION_INVALID", issues });
  const topic = await dbEngine.getTopicById(merged.topicId);
  if (!topic) return res.status(404).json({ error: "Không tìm thấy chuyên đề cho câu hỏi." });
  if (!canManageTopicRecord(req.user!, topic) && req.user!.role !== UserRole.POLITICAL_OFFICER) {
    return res.status(403).json({ error: "Không có quyền cập nhật câu hỏi ngoài phạm vi chuyên đề được duyệt." });
  }
  const updated = await dbEngine.updateQuestion(req.params.id, {
    ...merged, type: merged.type as QuestionType,
    difficulty: merged.difficulty as Question["difficulty"], bankStatus: "draft",
    history: [...(existingQuestion.history || []), { action: "updated", at: new Date().toISOString(), by: req.user!.id }]
  });
  await dbEngine.addAuditLog({ userId: req.user!.id, userName: req.user!.fullName,
    action: "Cập nhật câu hỏi (bản nháp)", entityType: "question", entityId: updated.id });
  res.json(updated);
});

app.post("/api/quiz/questions/:id/transition", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const existingQuestion = (await dbEngine.getQuestions()).find(question => question.id === req.params.id);
  if (!existingQuestion) return res.status(404).json({ error: "Không tìm thấy câu hỏi." });
  const next = String(req.body?.status || req.body?.bankStatus || "").toLowerCase();
  if (next === normalizeBankStatus(existingQuestion.bankStatus))
    return res.json({ ...existingQuestion, idempotent: true });
  const transitionError = questionBankTransitionError(existingQuestion.bankStatus, next, existingQuestion);
  if (transitionError) return res.status(transitionError.startsWith("QUESTION_INCOMPLETE") ? 422 : 409)
    .json({ error: "Chuyển trạng thái câu hỏi không hợp lệ hoặc hồ sơ câu hỏi chưa đầy đủ.", code: transitionError });
  if ((next === "approved" || next === "published") && req.user!.role !== UserRole.ADMIN &&
      existingQuestion.createdBy === req.user!.id)
    return res.status(403).json({ error: "Người soạn không tự phê duyệt/công bố câu hỏi của mình.", code: "FORBIDDEN" });
  if (next === "draft" && !String(req.body?.reviewNote || "").trim())
    return res.status(400).json({ error: "Trả lại bản nháp phải ghi nhận xét.", code: "REVIEW_NOTE_REQUIRED" });
  const updated = await dbEngine.updateQuestion(req.params.id, {
    bankStatus: next as Question["bankStatus"],
    history: [...(existingQuestion.history || []), {
      action: next, at: new Date().toISOString(), by: req.user!.id,
      from: normalizeBankStatus(existingQuestion.bankStatus),
      reviewNote: String(req.body?.reviewNote || "") || undefined
    }]
  });
  await dbEngine.addAuditLog({ userId: req.user!.id, userName: req.user!.fullName,
    action: `Chuyển trạng thái câu hỏi: ${next}`, entityType: "question", entityId: updated.id });
  res.json(updated);
});

app.post("/api/quiz/start", requireActiveUser, async (req, res) => {
  const { topicId, assignmentId, sessionId } = req.body;
  const user = req.user!;
  const questions = await dbEngine.getQuestionsByTopic(topicId);
  if(!questions.length)return res.status(422).json({error:"Chuyên đề chưa có câu hỏi backend để luyện tập.",code:"QUESTION_BANK_NOT_CONFIGURED"});
  if(sessionId){const session=(await centralizedRepository.listSessions()).find(x=>x.id===sessionId);if(!session||session.status!=="published"||session.topicId!==topicId||!sessionInScope(session,user))return res.status(403).json({error:"Buổi học tập trung không hợp lệ hoặc ngoài phạm vi."});}
  if(assignmentId){const assignment=(await dbEngine.getAssignmentsForUser(user.id,"")).find(x=>x.id===assignmentId);if(!assignment||assignment.topicId!==topicId)return res.status(403).json({error:"Nhiệm vụ học tập không hợp lệ hoặc ngoài phạm vi."});}

  const attempt: QuizAttempt = {
    id: `qa_${crypto.randomUUID()}`,
    userId: user.id,
    quizType: "topic",
    topicId,
    startedAt: new Date().toISOString(),
    score: 0,
    correctCount: 0,
    wrongCount: 0,
    totalQuestions: questions.length,
    answers: {}, assignmentId:assignmentId||undefined, sessionId:sessionId||undefined,
    status: "in_progress"
  };

  await dbEngine.addQuizAttempt(attempt);
  res.json(attempt);
});

app.post("/api/quiz/save-attempt", requireActiveUser, async (req, res) => {
  const attempt = req.body as QuizAttempt;
  const user = req.user!;
  attempt.userId = user.id;

  if (!attempt.id) {
    return res.status(400).json({ error: "Lượt tự luyện không hợp lệ." });
  }

  // Check if there is an existing attempt with status 'submitted'
  const existing = await dbEngine.getQuizAttemptById(attempt.id);
  if (existing && existing.userId !== user.id) {
    return res.status(404).json({ error: "Không tìm thấy lượt tự luyện này." });
  }
  if (existing && existing.status === "submitted") {
    return res.status(400).json({ error: "Không thể nộp bài hai lần." });
  }
  if (existing) {
    attempt.topicId = existing.topicId;
    attempt.startedAt = existing.startedAt; attempt.assignmentId=existing.assignmentId; attempt.sessionId=existing.sessionId;
  }

  // Grade and compute score server-side if status is submitted
  let isPassed = false;
  if (attempt.status === "submitted") {
    // Grade exactly the practiced set (answers/questionIds), not the whole
    // topic bank: a served 10-question practice scored 5/10 must stay 5.0 in
    // assessment, remediation, profile and report — all read this record.
    let graded:any;
    try{graded=gradePracticeAttempt(attempt.topicId?await dbEngine.getQuestionsByTopic(attempt.topicId):await dbEngine.getQuestions(),attempt.answers||{},(attempt as any).questionIds);}
    catch(e:any){return res.status(e.status||422).json({error:e.message,code:e.code||"PRACTICE_GRADE_FAILED"});}
    if(attempt.topicId&&graded.questions.some((q:any)=>q.topicId!==attempt.topicId))
      return res.status(422).json({error:"Câu hỏi luyện tập không thuộc chuyên đề đã ghi.",code:"QUESTION_TOPIC_MISMATCH"});
    const {correctCount,wrongCount,totalQuestions:total,score}=graded;
    isPassed = score >= 6.0;
    attempt.score = score; attempt.gradedByBackend=true; attempt.assessmentType="review"; attempt.classification=graded.classification;
    attempt.correctCount = correctCount; attempt.wrongCount = wrongCount; attempt.totalQuestions = total;
    (attempt as any).skipCount=graded.skipCount; (attempt as any).questionIds=graded.questionIds;
    attempt.submittedAt = new Date().toISOString();
    await dbEngine.addQuizAttempt(attempt);
    try{await educationQualityRepository.generateSpacedReviews(await qualityActor(req),attempt.id,graded.questions,attempt.answers||{});}catch(e:any){return res.status(500).json({error:e.message||"Không tạo được lịch ôn tập.",code:"SPACED_REVIEW_FAILED"});}
    await dbEngine.addNotification({
      id: `n_quiz_${Date.now()}`, userId: user.id,
      title: isPassed ? "Chúc mừng đồng chí đạt yêu cầu tự luyện" : "Kết quả tự luyện cần cố gắng thêm",
      message: `Đồng chí vừa hoàn thành trắc nghiệm tự học với kết quả ${score}/10 điểm (${correctCount}/${total} câu đúng). ${isPassed ? "Chuyên đề này đã đủ chuẩn hoàn tất học tập." : "Hãy ôn luyện lại bài để củng cố kiến thức."}`,
      type: isPassed ? "success" : "warning", read: false, createdAt: new Date().toISOString()
    });
  }

  if (attempt.status !== "submitted") await dbEngine.addQuizAttempt(attempt);

  // Add backend audit log
  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Nộp bài trắc nghiệm tự luyện",
    entityType: "quiz_attempt",
    entityId: attempt.id,
    metadata: { score: attempt.score, status: attempt.status }
  });

  res.json(attempt);
});

app.post("/api/quiz/submit", requireActiveUser, async (req, res) => {
  const { attemptId, answers } = req.body;
  const user = req.user!;

  const attempt = await dbEngine.getQuizAttemptById(attemptId);
  if (attempt && attempt.userId !== user.id) return res.status(404).json({ error: "Không tìm thấy lượt tự luyện này." });
  if (!attempt) return res.status(404).json({ error: "Không tìm thấy lượt tự luyện này." });

  if (attempt.status === "submitted") {
    return res.status(400).json({ error: "Không thể nộp bài hai lần." });
  }

  let graded:any;
  try{graded=gradePracticeAttempt(attempt.topicId?await dbEngine.getQuestionsByTopic(attempt.topicId):await dbEngine.getQuestions(),answers||{},(attempt as any).questionIds?.length?(attempt as any).questionIds:req.body?.questionIds);}
  catch(e:any){return res.status(e.status||422).json({error:e.message,code:e.code||"PRACTICE_GRADE_FAILED"});}
  if(attempt.topicId&&graded.questions.some((q:any)=>q.topicId!==attempt.topicId))
    return res.status(422).json({error:"Câu hỏi luyện tập không thuộc chuyên đề đã ghi.",code:"QUESTION_TOPIC_MISMATCH"});
  const {correctCount,wrongCount,totalQuestions:total,score}=graded;
  const isPassed = score >= 6.0;
  attempt.submittedAt = new Date().toISOString();
  attempt.score = score; attempt.gradedByBackend=true; attempt.assessmentType="review"; attempt.classification=graded.classification;
  attempt.correctCount = correctCount; attempt.wrongCount = wrongCount; attempt.totalQuestions = total;
  (attempt as any).skipCount=graded.skipCount; (attempt as any).questionIds=graded.questionIds;
  attempt.answers = answers; attempt.status = "submitted";
  await dbEngine.addQuizAttempt(attempt);
  try{await educationQualityRepository.generateSpacedReviews(await qualityActor(req),attempt.id,graded.questions,answers||{});}catch(e:any){return res.status(500).json({error:e.message||"Không tạo được lịch ôn tập.",code:"SPACED_REVIEW_FAILED"});}

  // Auto-update progress based on the persisted quiz result
  const progressList = await dbEngine.getProgressForUser(user.id);
  const currentProg = progressList.find(p => p.topicId === attempt.topicId);
  const statusToSet = isPassed ? LearningStatus.COMPLETED : LearningStatus.NEED_REVIEW;
  await dbEngine.updateProgress(user.id, attempt.topicId!, currentProg?.progressPercent || 100, statusToSet, !isPassed);

  // Log audit
  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Nộp bài tự luyện chuyên đề",
    entityType: "quiz",
    entityId: attemptId,
    metadata: { topicId: attempt.topicId, score, passed: isPassed }
  });

  // Notify
  await dbEngine.addNotification({
    id: `n_quiz_${Date.now()}`,
    userId: user.id,
    title: isPassed ? "Chúc mừng đồng chí đạt yêu cầu tự luyện" : "Kết quả tự luyện cần cố gắng thêm",
    message: `Đồng chí vừa hoàn thành trắc nghiệm tự học với kết quả ${score}/10 điểm (${correctCount}/${total} câu đúng). ${isPassed ? "Chuyên đề này đã đủ chuẩn hoàn tất học tập." : "Hãy ôn luyện lại bài để củng cố kiến thức."}`,
    type: isPassed ? "success" : "warning",
    read: false,
    createdAt: new Date().toISOString()
  });

  res.json({ attempt, isPassed, score });
});

app.get("/api/quiz/history", requireActiveUser, async (req, res) => {
  const user = req.user!;
  res.json(await dbEngine.getQuizAttemptsForUser(user.id));
});

// ----------------------------------------------------
// 5. OFFICIAL EXAMS MODULE
// ----------------------------------------------------

// R01/R03: số câu cấu hình phải nguyên 1..500 và ngân hàng đủ câu mới
// phê duyệt/công bố/mở/chấm được; mốc sentinel/không hợp lệ = không giới hạn.
const configuredQuestionCountOf=(exam:any)=>{const n=Number(exam?.questionCount);return Number.isInteger(n)&&n>=1&&n<=500?n:null;};
const examWindowIso=(v:any)=>{const t=Date.parse(String(v||""));return Number.isFinite(t)&&t>0&&new Date(t).getUTCFullYear()<=2100?new Date(t).toISOString():"";};
const examViewWithCounts=(exam:any,questions:any[])=>{const configured=configuredQuestionCountOf(exam);const eligible=eligibleExamQuestions(questions,exam).length;return{...exam,startDate:examWindowIso(exam.startDate),endDate:examWindowIso(exam.endDate),configuredQuestionCount:configured,eligibleQuestionCount:eligible,questionCountValid:configured!==null&&eligible>=configured};};
const examInAudience=(exam:any,user:any)=>(!exam.assignedUserIds?.length||exam.assignedUserIds.includes(user.id))&&(!exam.assignedVillageIds?.length||exam.assignedVillageIds.includes(user.villageId||""))&&(!exam.assignedMilitiaCategories?.length||exam.assignedMilitiaCategories.includes(user.militiaCategory||""));
app.get("/api/exams", requireActiveUser, async (req, res) => { const all=await dbEngine.getExams(); const questions=await dbEngine.getQuestions(); const manager=[UserRole.ADMIN,UserRole.INSTRUCTOR,UserRole.POLITICAL_OFFICER].includes(req.user!.role); const visible=manager?all:all.filter(e=>e.lifecycleStatus==="published"&&examInAudience(e,req.user!)); res.json(visible.map(e=>examViewWithCounts(e,questions))); });

app.get("/api/exams/:id", requireActiveUser, async (req, res) => {
  const exam = await dbEngine.getExamById(req.params.id);
  if (!exam) return res.status(404).json({ error: "Không tìm thấy kỳ thi chính thức." }); if(req.user!.role===UserRole.MEMBER&&(exam.lifecycleStatus!=="published"||!examInAudience(exam,req.user!)))return res.status(403).json({error:"Kỳ kiểm tra chưa công bố hoặc không thuộc diện đối tượng của đồng chí."});
  const attempt = (await dbEngine.getExamAttemptsForUser(req.user!.id))
    .find(a => a.examId === exam.id && a.status === "in_progress");
  const questions = await dbEngine.getQuestions();
  const configured = configuredQuestionCountOf(exam);
  const eligible = eligibleExamQuestions(questions, exam);
  if (!attempt?.questionSnapshot?.length && (configured === null || eligible.length < configured)) {
    return res.status(422).json({ error: "Số câu cấu hình không hợp lệ hoặc ngân hàng câu hỏi đã công bố chưa đủ cho kỳ này.", code: "QUESTION_BANK_NOT_CONFIGURED" });
  }
  const snapshot = attempt?.questionSnapshot?.length
    ? attempt.questionSnapshot
    : snapshotExamQuestions(eligible.slice(0, configured as number));
  res.json({ ...examViewWithCounts(exam, questions), attemptId: attempt?.id, questions: redactSnapshotForLearner(snapshot as any) });
});

app.post("/api/exams", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR]), async (req, res) => {
  const { title, description, topicIds, durationMinutes, questionCount, assessmentType, startDate, endDate, allowReview, assignmentScope, assignedMilitiaCategories, assignedVillageIds, assignedUserIds } = req.body;
  // FIX-01: mirror of Apps Script assessment_exam_upsert idempotency —
  // stable client exam id + operationId scoped to the actor, SHA-256
  // fingerprint of the canonical payload stored on the exam record.
  const operationId = operationIdOf(req.body);
  if (operationId.length > 128) return res.status(400).json({ error: "Mã thao tác không hợp lệ.", code: "EXAM_INVALID" });
  const requestedId = typeof req.body?.id === "string" && /^exam_[A-Za-z0-9_-]{1,80}$/.test(req.body.id.trim()) ? req.body.id.trim() : "";
  if (!title || !Array.isArray(topicIds) || !topicIds.length) {
    return res.status(400).json({ error: "Vui lòng nhập tên kỳ thi và chọn ít nhất 1 chuyên đề khảo thí." });
  }

  const currentUser = req.user!;
  if (!await canUseTopicsForExam(currentUser, topicIds)) {
    return res.status(403).json({ error: "Không có quyền tạo kỳ thi với chuyên đề ngoài phạm vi được duyệt." });
  }
  const configuredCount = Number(questionCount);
  if (!Number.isInteger(configuredCount) || configuredCount < 1 || configuredCount > 500) {
    return res.status(400).json({ error: "Số câu phải là số nguyên từ 1 đến 500.", code: "EXAM_INVALID" });
  }
  const start = startDate ? new Date(startDate) : new Date();
  const end = endDate ? new Date(endDate) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const saneWindow = (d: Date) => Number.isFinite(d.getTime()) && d.getTime() > 0 && d.getUTCFullYear() <= 2100;
  if (!saneWindow(start) || !saneWindow(end) || end <= start) {
    return res.status(400).json({ error: "Thời gian mở/đóng kỳ kiểm tra không hợp lệ." });
  }
  if ((assignedMilitiaCategories?.length || assignedVillageIds?.length || assignmentScope) && !(await getActorContext(req))?.canManageMilitia) {
    return res.status(403).json({ error: "Chỉ phạm vi Ban CHQS mới giao kỳ kiểm tra theo thôn/nhóm lực lượng." });
  }
  const newExam: Exam = {
    id: requestedId || `exam_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
    title,
    description: description || "",
    topicIds,
    durationMinutes: Math.min(600, Math.max(1, Number(durationMinutes) || 15)),
    questionCount: configuredCount,
    startDate: start.toISOString(),
    endDate: end.toISOString(),
    // Sàn Đạt cố định 5 theo thang Giỏi/Khá/Đạt/Không đạt; không nhận
    // ngưỡng nhập tay (6/7) làm sai xếp loại chính thức.
    passingScore: 5,
    allowReview: allowReview !== false,
    status: "inactive",
    lifecycleStatus: "draft",
    assessmentType: assessmentType==="mock"?"mock":"official",
    assignmentScope: assignmentScope || undefined,
    assignedMilitiaCategories: Array.isArray(assignedMilitiaCategories) ? assignedMilitiaCategories : [],
    assignedVillageIds: Array.isArray(assignedVillageIds) ? assignedVillageIds : [],
    assignedUserIds: Array.isArray(assignedUserIds) ? assignedUserIds : [],
    createdBy: currentUser.id,
    operationId: operationId || undefined
  };
  const fingerprintHash = crypto.createHash("sha256")
    .update(examCreateFingerprintSource(newExam)).digest("hex");
  if (operationId) newExam.operationFingerprint = fingerprintHash;
  const hashSource = (source: string) =>
    crypto.createHash("sha256").update(source).digest("hex");
  const conflict = () => res.status(409).json({
    error: "Mã thao tác đã dùng cho nội dung khác; hãy tải lại trước khi tạo lại.",
    code: "OPERATION_CONFLICT",
  });
  if (operationId) {
    const decision = decideExamCreateOperation(await dbEngine.getExams(), {
      actorId: currentUser.id, operationId, fingerprintHash, hashSource,
    });
    if (decision.kind === "conflict") return conflict();
    if (decision.kind === "retry")
      return res.json({ ...decision.exam, idempotent: true, operationId });
  }
  if (requestedId) {
    const existing = await dbEngine.getExamById(requestedId);
    if (existing) {
      // Same stable id: an identical replay returns the existing exam;
      // anything else is a conflict, never a silent second exam/update.
      const samePayload = hashSource(examCreateFingerprintSource(existing)) === fingerprintHash;
      if (existing.createdBy === currentUser.id && samePayload &&
          (!existing.operationId || existing.operationId === operationId))
        return res.json({ ...existing, idempotent: true, operationId: operationId || existing.operationId });
      return conflict();
    }
  }

  let created: Exam;
  try {
    // addExam upserts ignore-duplicates on the exam id primary key, so
    // concurrent identical retries converge on the one stored row.
    created = await dbEngine.addExam(newExam);
  } catch (err: any) {
    // Unique (created_by, operation_id) lost a concurrent race with a
    // different exam id: re-decide against the winning row.
    if (!operationId || !/operation|unique|duplicate/i.test(String(err?.message || ""))) throw err;
    const decision = decideExamCreateOperation(await dbEngine.getExams(), {
      actorId: currentUser.id, operationId, fingerprintHash, hashSource,
    });
    if (decision.kind === "retry")
      return res.json({ ...decision.exam, idempotent: true, operationId });
    return conflict();
  }
  if (operationId && created.id === newExam.id && created.operationId &&
      created.operationId !== operationId) return conflict();
  // Bản nháp chưa thông báo cho người học; thông báo khi công bố.

  try {
    await dbEngine.addAuditLog({
      ...(operationId ? { id: `log_exam_create_${operationId}` } : {}),
      userId: currentUser.id,
      userName: currentUser.fullName,
      action: "Soạn bản nháp kỳ kiểm tra",
      entityType: "exam",
      entityId: created.id,
      metadata: { title, operationId: operationId || undefined }
    } as any);
  } catch (err: any) {
    // Deterministic audit id: a concurrent identical retry already
    // logged this operation; the exam itself is created exactly once.
    if (!operationId || !/duplicate|unique|already exists/i.test(String(err?.message || ""))) throw err;
  }

  res.json(created);
});

app.patch("/api/exams/:id", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR]), async (req, res) => {
  const currentUser = req.user!;
  try {
    const existingExam = await dbEngine.getExamById(req.params.id);
    if (!existingExam) return res.status(404).json({ error: "Không tìm thấy kỳ thi chính thức." });
    if (!canManageExamRecord(currentUser, existingExam)) {
      return res.status(403).json({ error: "Không có quyền chỉnh sửa kỳ thi ngoài phạm vi được duyệt." });
    }
    if (req.body.topicIds && (!Array.isArray(req.body.topicIds) || !await canUseTopicsForExam(currentUser, req.body.topicIds))) {
      return res.status(403).json({ error: "Không có quyền gắn chuyên đề ngoài phạm vi được duyệt vào kỳ thi." });
    }
    if (
      req.body?.assignedVillageIds !== undefined ||
      req.body?.assignedMilitiaCategories !== undefined ||
      req.body?.assignmentScope !== undefined
    ) {
      const actor = await getActorContext(req);
      if (!actor?.canManageMilitia) {
        return res.status(403).json({
          error: "Chi Ban CHQS scope moi giao ky thi theo thon/doi tuong dan quan."
        });
      }
    }
    if(req.body.questionCount!==undefined&&configuredQuestionCountOf({questionCount:req.body.questionCount})===null)return res.status(400).json({error:"Số câu phải là số nguyên từ 1 đến 500.",code:"EXAM_INVALID"});
    if((req.body.startDate!==undefined&&req.body.startDate&&!examWindowIso(req.body.startDate))||(req.body.endDate!==undefined&&req.body.endDate&&!examWindowIso(req.body.endDate)))return res.status(400).json({error:"Thời gian mở/đóng kỳ kiểm tra không hợp lệ.",code:"EXAM_INVALID"});
    if(req.body.lifecycleStatus&&req.body.lifecycleStatus!==existingExam.lifecycleStatus)return res.status(400).json({error:"Dùng quy trình phê duyệt/công bố đề."});
    if(existingExam.lifecycleStatus==="published"&&["title","topicIds","questionCount","durationMinutes","startDate","endDate"].some(k=>req.body[k]!==undefined&&JSON.stringify(req.body[k])!==JSON.stringify((existingExam as any)[k])))return res.status(409).json({error:"Kỳ đã công bố không sửa nội dung tại chỗ; đóng kỳ rồi soạn kỳ mới."});
    const {assessmentType:_ignoredType,approvedBy:_ignoredBy,approvedAt:_ignoredAt,publishedAt:_ignoredPub,...safeExamBody}=req.body; if(safeExamBody.passingScore!==undefined)safeExamBody.passingScore=5; const updated = await dbEngine.updateExam(req.params.id, safeExamBody);
    
    await dbEngine.addAuditLog({
      userId: currentUser.id,
      userName: currentUser.fullName,
      action: "Cập nhật kỳ thi chính quy",
      entityType: "exam",
      entityId: updated.id,
      metadata: { title: updated.title }
    });

    res.json(updated);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.post("/api/exams/:id/approve", requireRole([UserRole.ADMIN,UserRole.POLITICAL_OFFICER]), async(req,res)=>{const exam=await dbEngine.getExamById(req.params.id);if(!exam)return res.status(404).json({error:"Không tìm thấy đề."});if(exam.lifecycleStatus==="approved"||exam.lifecycleStatus==="published")return res.json({...exam,idempotent:true});if(exam.lifecycleStatus!=="draft")return res.status(409).json({error:"Chỉ phê duyệt đề ở trạng thái soạn thảo."});const questions=eligibleExamQuestions(await dbEngine.getQuestions(),exam);const configured=configuredQuestionCountOf(exam);if(configured===null||questions.length<configured)return res.status(422).json({error:"Ngân hàng câu hỏi đã công bố chưa đủ cho kỳ này.",code:"QUESTION_BANK_NOT_CONFIGURED"});res.json(await dbEngine.updateExam(exam.id,{lifecycleStatus:"approved",approvedBy:req.user!.id,approvedAt:new Date().toISOString()}));});
app.post("/api/exams/:id/publish", requireRole([UserRole.ADMIN,UserRole.POLITICAL_OFFICER]), async(req,res)=>{const exam=await dbEngine.getExamById(req.params.id);if(!exam)return res.status(404).json({error:"Không tìm thấy đề."});if(exam.lifecycleStatus==="published")return res.json({...exam,idempotent:true});if(exam.lifecycleStatus!=="approved")return res.status(409).json({error:"Đề phải được phê duyệt trước khi công bố."});const configured=configuredQuestionCountOf(exam);if(configured===null||eligibleExamQuestions(await dbEngine.getQuestions(),exam).length<configured)return res.status(422).json({error:"Ngân hàng câu hỏi đã công bố chưa đủ cho kỳ này.",code:"QUESTION_BANK_NOT_CONFIGURED"});const published=await dbEngine.updateExam(exam.id,{lifecycleStatus:"published",status:"active",publishedAt:new Date().toISOString()});const members=(await dbEngine.getUsers()).filter(u=>u.role===UserRole.MEMBER&&(!exam.assignedUserIds?.length||exam.assignedUserIds.includes(u.id))&&(!exam.assignedVillageIds?.length||exam.assignedVillageIds.includes(u.villageId||""))&&(!exam.assignedMilitiaCategories?.length||exam.assignedMilitiaCategories.includes(u.militiaCategory||"")));await Promise.all(members.map(member=>dbEngine.addNotification({id:`n_exam_${Date.now()}_${member.id}`,userId:member.id,title:exam.assessmentType==="mock"?"Kỳ thi thử mới được công bố":"Kỳ kiểm tra chính thức mới được công bố",message:`Mở kỳ: "${exam.title}". Thời lượng: ${exam.durationMinutes} phút.`,type:"exam",read:false,createdAt:new Date().toISOString()})));res.json(published);});
app.get("/api/exams/:id/results", requireRole([UserRole.ADMIN,UserRole.POLITICAL_OFFICER,UserRole.INSTRUCTOR]), async(req,res)=>{const exam=await dbEngine.getExamById(req.params.id);if(!exam)return res.status(404).json({error:"Không tìm thấy đề."});if(req.user!.role===UserRole.INSTRUCTOR&&!canManageExamRecord(req.user!,exam))return res.status(403).json({error:"Ngoài phạm vi quản lý."});const page=Number(req.query.page||1),pageSize=Number(req.query.pageSize||50);const scoped=await dbEngine.getExamAttemptsPage({examId:exam.id,assessmentType:exam.assessmentType||"official"},page,pageSize);res.json({examId:exam.id,assessmentType:exam.assessmentType||"official",summary:summarizeAttempts(scoped.all),items:scoped.items,total:scoped.total,pagination:scoped.pagination});});
const remediationAnalysis=async(attempt:any)=>{const exam=await dbEngine.getExamById(attempt.examId);const all=await dbEngine.getQuestions();const ids=attempt.questionIds?.length?attempt.questionIds:all.filter(q=>exam?.topicIds.includes(q.topicId)).slice(0,exam?.questionCount||0).map(q=>q.id);const qs=ids.map((id:string)=>all.find(q=>q.id===id)).filter(Boolean);return{exam,questions:qs,...analyzeRemediation(attempt.answers||{},qs,await dbEngine.getTopics())};};
app.get("/api/exam-attempts/:id/review",requireActiveUser,async(req,res)=>{const attempt=await dbEngine.getExamAttemptById(req.params.id);if(!attempt)return res.status(404).json({error:"Không tìm thấy kết quả."});const manager=[UserRole.ADMIN,UserRole.POLITICAL_OFFICER].includes(req.user!.role);if(attempt.userId!==req.user!.id&&!manager)return res.status(403).json({error:"Ngoài phạm vi truy cập."});if(!["submitted","graded","reviewed"].includes(attempt.status))return res.status(409).json({error:"Chưa có kết quả để xem lại."});const a=await remediationAnalysis(attempt);if(attempt.userId===req.user!.id&&a.exam&&a.exam.allowReview===false)return res.status(403).json({error:"Chưa được phép xem đáp án."});res.json({attempt:{id:attempt.id,examId:attempt.examId,score:attempt.score,classification:attempt.classification,assessmentType:attempt.assessmentType},wrongAnswers:a.wrongAnswers,weakTopics:a.weakTopics,recommendations:a.recommendations});});
app.post("/api/militia/remedial-assignments",requireMilitiaScope,async(req,res)=>{const actor=(await getActorContext(req))!;const attempt=await dbEngine.getExamAttemptById(String(req.body?.attemptId||""));if(!attempt||!["submitted","graded","reviewed"].includes(attempt.status))return res.status(404).json({error:"Không tìm thấy kết quả kiểm tra."});const villages=await dbEngine.getVillages();const{selection}=await resolveMilitiaTargets({scope:"all"},villages);const target=selection?.targets.find(u=>u.id===attempt.userId);if(!target)return res.status(403).json({error:"Ngoài phạm vi quản lý."});const a=await remediationAnalysis(attempt);const topicId=String(req.body?.topicId||a.weakTopics[0]?.topicId||"");if(!a.weakTopics.some(x=>x.topicId===topicId))return res.status(422).json({error:"Chuyên đề không thuộc nội dung cần củng cố từ kết quả này."});const existing=findRemediationAssignment(await dbEngine.getAssignments(),target.id,topicId,attempt.id);if(existing)return res.json({assignment:assignmentView(existing,undefined,target),deduplicated:true,recommendations:a.recommendations});const now=new Date().toISOString();const assignment=await dbEngine.addAssignment({id:`remedial_${Date.now()}_${target.id}`,topicId,assignedToUserId:target.id,assignedVillageId:target.villageId,assignedMilitiaCategory:normalizeMilitiaCategory(target.militiaCategory)||undefined,assignmentScope:"users",assignedBy:actor.user.id,learnerName:target.fullName,required:true,deadline:req.body?.deadline||undefined,status:"pending",participantStatus:"not_started",progressPercent:0,note:String(req.body?.note||"Ôn tập củng cố sau kiểm tra"),remediationBasis:String(req.body?.basis||`Kết quả kiểm tra ${attempt.score}/10 (${attempt.classification||""}); chuyên đề còn yếu: ${a.weakTopics.find(x=>x.topicId===topicId)?.wrong||0}/${a.weakTopics.find(x=>x.topicId===topicId)?.total||0} câu chưa đúng.`),guidance:String(req.body?.guidance||"Nghiên cứu lại tài liệu của chuyên đề, luyện câu hỏi ôn tập trong khu vực Ôn tập, sau đó báo cán bộ quản lý để được kiểm tra lại."),retestExamId:req.body?.retestExamId||undefined,sourceAttemptId:attempt.id,remediation:true,history:[{action:"remedial_assigned",at:now,by:actor.user.id,sourceAttemptId:attempt.id}],createdAt:now} as any);res.status(201).json({assignment:assignmentView(assignment,undefined,target),recommendations:a.recommendations});});
app.get("/api/remediation/:assignmentId/comparison",requireActiveUser,async(req,res)=>{const assignment=(await dbEngine.getAssignments()).find(x=>x.id===req.params.assignmentId);if(!assignment?.sourceAttemptId)return res.status(404).json({error:"Không tìm thấy nhiệm vụ ôn tập."});const manager=[UserRole.ADMIN,UserRole.POLITICAL_OFFICER].includes(req.user!.role);if(assignment.assignedToUserId!==req.user!.id&&!manager)return res.status(403).json({error:"Ngoài phạm vi truy cập."});const before=await dbEngine.getExamAttemptById(assignment.sourceAttemptId);const attempts=await dbEngine.getExamAttemptsScoped({userId:assignment.assignedToUserId});res.json({assignment:assignmentView(assignment),comparison:selectRemediationComparison(assignment,before,attempts)});});
app.post("/api/exam-attempts/start", requireActiveMember, async (req, res) => {
  const { examId, remediationAssignmentId } = req.body;
  const user = req.user!;
  if (!examId) return res.status(400).json({ error: "Thiếu mã đề thi." });

  // Get the exam details
  const exam = await dbEngine.getExamById(examId);
  if (!exam) return res.status(404).json({ error: "Không tìm thấy kỳ thi." });

  // Cannot take draft or archived exam
  // Kỳ thi đã giao theo diện (thôn/đối tượng/người dùng) chỉ người thuộc
  // danh sách máy chủ resolve mới được bắt đầu làm bài.
  if (exam.assignedUserIds?.length && !exam.assignedUserIds.includes(user.id)) {
    return res.status(403).json({ error: "Đồng chí không thuộc diện được phân công kỳ thi này." });
  }
  if (exam.assignedVillageIds?.length && !exam.assignedVillageIds.includes(user.villageId || "")) {
    return res.status(403).json({ error: "Đồng chí không thuộc thôn/bản được phân công kỳ kiểm tra này." });
  }
  if (exam.assignedMilitiaCategories?.length && !exam.assignedMilitiaCategories.includes(user.militiaCategory || "")) {
    return res.status(403).json({ error: "Đồng chí không thuộc nhóm lực lượng được phân công kỳ kiểm tra này." });
  }
  // Lifecycle là guard gốc: bản nháp/chưa phê duyệt luôn inactive, nên phải
  // chặn 400 trước guard đóng kỳ 409 dành cho kỳ đã công bố nhưng inactive.
  const lifecycle = (exam.lifecycleStatus || "").toUpperCase();
  if (lifecycle !== "PUBLISHED") {
    return res.status(400).json({ error: "Kỳ thi chưa sẵn sàng hoặc đã được lưu trữ." });
  }
  if (exam.status !== "active") {
    return res.status(409).json({ error: "Kỳ kiểm tra đã đóng hoặc chưa mở." });
  }

  // Cửa sổ thời gian của kỳ kiểm tra trước khi mở lượt mới.
  const windowStart = examWindowIso(exam.startDate);
  const windowEnd = examWindowIso(exam.endDate);
  if (windowStart || windowEnd) {
    const now = new Date().toISOString();
    if (windowStart && now < windowStart) {
      return res.status(400).json({ error: "Kỳ thi chưa đến thời gian bắt đầu học tập và làm bài." });
    }
    if (windowEnd && now > windowEnd) {
      return res.status(400).json({ error: "Kỳ thi đã kết thúc thời gian đăng ký làm bài." });
    }
  }

  // Lượt đang làm dở được khôi phục đúng lượt (kể cả đổi thiết bị); thi thử
  // được làm lại lượt mới, kiểm tra chính thức một lượt, kiểm tra lại chỉ qua
  // nhiệm vụ khắc phục đã hoàn thành và chưa dùng cho lượt kiểm tra lại nào.
  const examType = exam.assessmentType || "official";
  const userAttempts = await dbEngine.getExamAttemptsForUser(user.id);
  const sameExam = userAttempts.filter(att => att.examId === examId && (att.assessmentType || "official") === examType);
  const inProgress = sameExam.find(att => att.status === "in_progress" &&
    (remediationAssignmentId ? att.remediationAssignmentId === remediationAssignmentId : !att.remediationAssignmentId));
  if (inProgress) {
    const elapsedMinutes = (Date.now() - new Date(inProgress.startedAt).getTime()) / (1000 * 60);
    if (elapsedMinutes > exam.durationMinutes) {
      inProgress.status = "expired";
      await dbEngine.addExamAttempt(inProgress);
      return res.status(400).json({ error: "Thời gian làm bài đã kết thúc (quá giờ).", attempt: inProgress });
    }
    return res.json(inProgress);
  }
  if (examType === "official" && !remediationAssignmentId &&
      sameExam.some(att => ["submitted", "graded", "reviewed"].includes(att.status) && !att.remediationAssignmentId)) {
    return res.status(400).json({ error: "Đồng chí đã hoàn thành bài kiểm tra chính thức này. Kiểm tra lại thực hiện qua nhiệm vụ khắc phục/hồ sơ của cán bộ quản lý." });
  }
  let baselineAttemptId:string|undefined;if(remediationAssignmentId){const assignment=(await dbEngine.getAssignments()).find(x=>x.id===remediationAssignmentId);const check=validateRetestStart({assignment,userId:user.id,examTopicIds:exam.topicIds,attempts:userAttempts});if(!check.ok&&check.code==="RETEST_ALREADY_DONE")return res.status(400).json({error:"Nhiệm vụ khắc phục này đã được dùng cho một lượt kiểm tra lại; không mở lượt thứ hai từ cùng nhiệm vụ.",code:check.code,existingRetestId:check.existingRetest?.id});if(!check.ok)return res.status(403).json({error:"Nhiệm vụ ôn tập chưa hoàn thành hoặc không khớp đề đánh giá lại.",code:check.code});baselineAttemptId=check.baselineAttemptId;}
  const configuredCount=configuredQuestionCountOf(exam);
  if(configuredCount===null)return res.status(422).json({error:"Số câu cấu hình của kỳ không hợp lệ; chưa mở được bài.",code:"QUESTION_BANK_NOT_CONFIGURED"});
  if(req.body?.expectedQuestionCount!==undefined&&req.body?.expectedQuestionCount!==null&&Number(req.body.expectedQuestionCount)!==configuredCount)return res.status(422).json({error:"Số câu của kỳ đã thay đổi; tải lại danh sách trước khi bắt đầu.",code:"QUESTION_BANK_NOT_CONFIGURED"});
  const snapshotQuestions=eligibleExamQuestions(await dbEngine.getQuestions(),exam).slice(0,configuredCount);if(snapshotQuestions.length<configuredCount)return res.status(422).json({error:"Ngân hàng câu hỏi chưa đủ cho đề đã công bố."});
  const newAttempt: ExamAttempt = {
    id: `ea_${Date.now()}`,
    examId,
    userId: user.id,
    startedAt: new Date().toISOString(),
    score: 0,
    correctCount: 0,
    wrongCount: 0,
    passed: false,
    status: "in_progress",
    answers: {}, assessmentType: exam.assessmentType||"official", totalQuestions: exam.questionCount, gradedByBackend:false, questionIds:snapshotQuestions.map(q=>q.id), questionSnapshot:snapshotExamQuestions(snapshotQuestions) as unknown as Question[], remediationAssignmentId:remediationAssignmentId||undefined, baselineAttemptId
  };

  await dbEngine.addExamAttempt(newAttempt);
  res.json(newAttempt);
});

app.post("/api/exam-attempts/save-attempt", requireActiveMember, async (req, res) => {
  const attempt = req.body as ExamAttempt;
  const user = req.user!;
  attempt.userId = user.id;

  if (!attempt.id) {
    return res.status(400).json({ error: "Phiên làm bài thi không hợp lệ." });
  }

  const existing = await dbEngine.getExamAttemptById(attempt.id);
  if (!existing) {
    return res.status(404).json({ error: "Không tìm thấy phiên làm bài thi." });
  }
  if (existing.userId !== user.id) {
    return res.status(404).json({ error: "Không tìm thấy phiên làm bài thi." });
  }
  if (existing.status === "submitted" || existing.status === "graded" || existing.status === "expired") {
    return res.status(400).json({ error: "Bài thi đã nộp hoặc đã hết giờ, không thể sửa đổi." });
  }
  if (!validSnapshotAnswers(attempt.answers || {}, (existing.questionSnapshot?.length ? existing.questionSnapshot : snapshotExamQuestions((await dbEngine.getQuestions()).filter(q => (existing.questionIds || []).includes(q.id)))) as any)) return res.status(400).json({ error: "Đáp án không hợp lệ.", code: "INVALID_ANSWERS" });
  attempt.examId = existing.examId; attempt.startedAt = existing.startedAt; attempt.questionIds = existing.questionIds; attempt.questionSnapshot = existing.questionSnapshot; attempt.status="in_progress"; attempt.score=0; attempt.correctCount=0; attempt.wrongCount=0; attempt.passed=false; attempt.gradedByBackend=false; attempt.assessmentType=existing.assessmentType;

  // Store or overwrite
  await dbEngine.addExamAttempt(attempt);

  // Add backend audit log
  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Lưu bài thi chính thức",
    entityType: "exam_attempt",
    entityId: attempt.id,
    metadata: { score: attempt.score, status: attempt.status }
  });

  res.json(attempt);
});

app.post("/api/exam-attempts/submit", requireActiveMember, async (req, res) => {
  const { attemptId, answers } = req.body;
  const user = req.user!;

  if (!attemptId) return res.status(400).json({ error: "Thiếu mã phiên làm bài thi." });

  const attempt = await dbEngine.getExamAttemptById(attemptId);
  if (attempt && attempt.userId !== user.id) return res.status(404).json({ error: "Không tìm thấy phiên làm bài thi." });
  if (!attempt) return res.status(404).json({ error: "Không tìm thấy phiên làm bài thi." });

  const submitDecision = examSubmitDecision(attempt, user.id, answers || {});
  if (submitDecision === "idempotent") {
    return res.json({ attempt, passed: attempt.passed, score: attempt.score,
      classification: attempt.classification, assessmentType: attempt.assessmentType, idempotent: true });
  }
  if (submitDecision === "conflict" || attempt.status === "reviewed") {
    return res.status(409).json({ error: "Bài đã nộp với đáp án khác; kết quả gốc được giữ nguyên.", code: "ALREADY_SUBMITTED" });
  }

  const exam = await dbEngine.getExamById(attempt.examId);
  if (!exam) return res.status(404).json({ error: "Kỳ thi không tồn tại." });
  // REG-03: a locked register period freezes new official results for the
  // whole unit-period (idempotent retry above already returned the record).
  if ((attempt.assessmentType || "official") === "official") {
    try { await assertOfficialPeriodOpen(String(user.organizationName || user.unitId || ""), new Date().toISOString().slice(0, 7)); }
    catch (e: any) { return res.status(Number(e?.status) || 409).json({ error: e?.message || "Kỳ báo cáo đã khóa.", code: e?.code || "REGISTER_LOCKED" }); }
  }

  // Load questions for exam topics
  const allQuestions = await dbEngine.getQuestions();
  if(exam.lifecycleStatus!=="published"||(attempt.assessmentType||"official")!==(exam.assessmentType||"official"))return res.status(409).json({error:"Đề đã công bố không khớp phiên làm bài."});
  const snapshot = attempt.questionSnapshot?.length ? attempt.questionSnapshot
    : snapshotExamQuestions((attempt.questionIds?.length
        ? attempt.questionIds.map(id => allQuestions.find(q => q.id === id)).filter(Boolean)
        : eligibleExamQuestions(allQuestions, exam).slice(0, exam.questionCount)) as Question[]);
  const examQuestions = snapshot as unknown as Question[];
  if(configuredQuestionCountOf(exam)===null||examQuestions.length!==configuredQuestionCountOf(exam))return res.status(409).json({error:"Câu hỏi của đề đã thay đổi, không thể chấm nhất quán."});
  if(!validExamAnswers(answers,examQuestions))return res.status(400).json({error:"Đáp án không hợp lệ."});

  // Thời gian làm bài do máy chủ giữ: nộp quá thời lượng (cộng 120 giây
  // dung sai truyền mạng) thì lượt hết giờ, không chấm như bài đúng hạn.
  const elapsedSec = (Date.now() - new Date(attempt.startedAt).getTime()) / 1000;
  if (elapsedSec > exam.durationMinutes * 60 + 120) {
    attempt.status = "expired";
    await dbEngine.addExamAttempt(attempt);
    return res.status(409).json({ error: "Đã hết thời gian làm bài; bài nộp muộn không được ghi nhận kết quả.", code: "EXAM_TIME_EXPIRED" });
  }
  const graded = gradeExamSnapshot(snapshot as any, answers || {});
  const correctCount = graded.correct;
  const wrongCount = graded.wrong;
  const skipCount = graded.skip;
  const score = graded.score;
  const passed = graded.passed;

  // Grade update
  attempt.submittedAt = new Date().toISOString();
  attempt.score = score; attempt.gradedByBackend=true; attempt.classification=classifyOfficialScore(score);
  attempt.correctCount = correctCount;
  attempt.wrongCount = wrongCount;
  (attempt as any).skipCount = skipCount;
  attempt.passed = passed;
  attempt.status = "graded";
  attempt.answers = answers;

  const answerRows: ExamAnswer[] = examQuestions.map(question => {
    const selectedAnswers = answers[question.id] || [];
    const isCorrect = selectedAnswers.length === question.correctAnswers.length &&
      selectedAnswers.every((value: number) => question.correctAnswers.includes(value));
    return {
      id: `answer_${attempt.id}_${question.id}`,
      examAttemptId: attempt.id,
      questionId: question.id,
      selectedAnswers,
      isCorrect,
      answeredAt: attempt.submittedAt!
    };
  });
  const submitted=await dbEngine.submitExamAttempt(attempt);
  if(!submitted){
    // Concurrent submit won the race: same answers -> idempotent result,
    // different answers -> conflict, original record preserved either way.
    const recorded=await dbEngine.getExamAttemptById(attempt.id);
    if(recorded&&examSubmitDecision(recorded,user.id,answers||{})==="idempotent")
      return res.json({attempt:recorded,passed:recorded.passed,score:recorded.score,classification:recorded.classification,assessmentType:recorded.assessmentType,idempotent:true});
    return res.status(409).json({error:"Bài đã được nộp đồng thời trước đó.",code:"ALREADY_SUBMITTED"});
  }
  Object.assign(attempt,submitted);
  await dbEngine.addExamAnswers(answerRows);
  if (exam.allowReview !== false) {
    try { await educationQualityRepository.generateSpacedReviews(await qualityActor(req), attempt.id, examQuestions, answers); }
    catch (e:any) { console.error("SPACED_REVIEW_AFTER_EXAM_FAILED", e?.message || e); }
  }

  // Record audit logs
  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Hoàn tất bài kiểm tra chính thức",
    entityType: "exam",
    entityId: exam.id,
    metadata: { score, passed }
  });

  // Notify user
  await dbEngine.addNotification({
    id: `n_exam_res_${Date.now()}`,
    userId: user.id,
    title: "Kết quả chấm bài thi tự động",
    message: `Đồng chí đã hoàn tất kỳ thi "${exam.title}" với số điểm ${score}/10 (${passed ? "ĐẠT" : "CHƯA ĐẠT"}).`,
    type: passed ? "success" : "warning",
    read: false,
    createdAt: new Date().toISOString()
  });

  res.json({ attempt, passed, score, classification:attempt.classification, assessmentType:attempt.assessmentType });
});

app.get("/api/exam-attempts/history", requireActiveUser, async (req, res) => {const all=await dbEngine.getExamAttemptsForUser(req.user!.id);const type=String(req.query.assessmentType||"official");res.json(summarizeAttempts(all.filter(a=>(a.assessmentType||"official")===type)));});

// ----------------------------------------------------
// 6. ANALYTICAL REPORTS MODULE (Calculated dynamically!)
// ----------------------------------------------------

// Hồ sơ người học thống nhất: chỉ dữ liệu của chính tài khoản đăng nhập,
// tổng hợp một lần để nhiệm vụ/tiến độ/lịch sử/kết quả/thu hoạch/ôn tập/
// thành tích không mâu thuẫn nhau; đồng bộ giữa thiết bị qua máy chủ.
app.get("/api/learner/profile", requireActiveUser, async (req, res) => {
  const user = req.user!;
  const [topics, assignments, progress, quizAttempts, examAttempts, exams, questions, qualityRecords] = await Promise.all([
    dbEngine.getTopics(),
    dbEngine.getAssignmentsForUser(user.id, user.unitId),
    dbEngine.getProgressForUser(user.id),
    dbEngine.getQuizAttemptsForUser(user.id),
    dbEngine.getExamAttemptsForUser(user.id),
    dbEngine.getExams(),
    dbEngine.getQuestions(),
    educationQualityRepository.list(await qualityActor(req))
  ]);
  const ownRecords = qualityRecords.filter((r:any) => !r.learnerId || r.learnerId === user.id);
  const achievements = ownRecords
    .filter((r:any) => r.type === "recognition" && r.payload?.phase05)
    .map((r:any) => achievementView(r));
  res.json(buildLearnerProfile({
    userId: user.id, topics,
    assignments: assignments.filter((a:any) => a.assignedToUserId === user.id)
      .map((a:any) => assignmentView(a, topics.find(t => t.id === a.topicId), user)),
    progress, quizAttempts, examAttempts, exams, questions,
    qualityRecords: ownRecords, achievements, source: "backend"
  }));
});

app.get("/api/reports/personal", requireActiveUser, async (req, res) => {
  const user = req.user!;
  const topics = await dbEngine.getTopics();
  const progressList = await dbEngine.getProgressForUser(user.id);
  const quizHistory = await dbEngine.getQuizAttemptsForUser(user.id);
  const examHistory = await dbEngine.getExamAttemptsForUser(user.id);

  const totalRequired = topics.filter(t => t.required).length;
  const completedRequired = topics.filter(t => t.required).filter(t => {
    const p = progressList.find(pr => pr.topicId === t.id);
    return p && p.status === LearningStatus.COMPLETED;
  }).length;

  const completionRate = totalRequired > 0 ? Math.round((completedRequired / totalRequired) * 100) : null;
  const gradedQuiz = quizHistory.filter(q => q.status === "submitted" && q.gradedByBackend !== false && Number.isFinite(q.score));
  const totalScores = gradedQuiz.reduce((sum, current) => sum + current.score, 0);
  const avgScore = gradedQuiz.length > 0 ? Math.round((totalScores / gradedQuiz.length) * 10) / 10 : null;
  const weakTopicIds = gradedQuiz.filter(q => q.score < 6).map(q => q.topicId).filter(Boolean) as string[];
  
  const weakTopics: string[] = [];
  for (const id of Array.from(new Set(weakTopicIds))) {
    const topic = await dbEngine.getTopicById(id);
    if (topic) weakTopics.push(topic.title);
  }

  // Formulate Recommendations
  const recommendations: string[] = [];
  if (completionRate !== null && completionRate < 100) {
    recommendations.push("Hoàn thành các chuyên đề bắt buộc chưa tích lũy lý luận.");
  }
  if (weakTopics.length > 0) {
    recommendations.push(`Tập trung ôn tập lại chuyên đề yếu: "${weakTopics[0]}".`);
  } else {
    recommendations.push("Tiếp tục duy trì vững vàng học tập chính trị, tham gia các kỳ thi sát hạch.");
  }

  res.json({
    completionRate,
    completedCount: progressList.filter(p => p.status === LearningStatus.COMPLETED).length,
    avgScore,
    weakTopics,
    recommendations,
    examAttemptsCount: examHistory.length,
    passedExamsCount: examHistory.filter(e => e.passed).length
  });
});

app.get("/api/reports/instructor", requireRole([UserRole.ADMIN, UserRole.INSTRUCTOR]), async (req, res) => {
  const allUsers = await dbEngine.getUsers();
  const users = allUsers.filter(u => u.role === UserRole.MEMBER &&
    (req.user!.role === UserRole.ADMIN || u.unitId === req.user!.unitId));
  const visibleUserIds = new Set(users.map(user => user.id));
  const progress = (await dbEngine.getProgress()).filter(item => visibleUserIds.has(item.userId));
  const quizAttempts = (await dbEngine.getQuizAttempts()).filter(item => visibleUserIds.has(item.userId));

  // Metric calculation
  const totalLearners = users.length;
  
  // Calculate average completion rate for all learners
  let totalCompRateSum = 0;
  const topics = await dbEngine.getTopics();
  const topicsCount = topics.filter(t => t.required).length;

  users.forEach(u => {
    const uProg = progress.filter(p => p.userId === u.id && p.status === LearningStatus.COMPLETED);
    const rate = topicsCount > 0 ? (uProg.length / topicsCount) * 100 : null;
    if (rate !== null) totalCompRateSum += Math.min(rate, 100);
  });

  const avgCompletionRate = totalLearners > 0 && topicsCount > 0 ? Math.round(totalCompRateSum / totalLearners) : null;

  // Inactive users (no progress or login)
  const inactiveLearners = users.filter(u => !u.lastLoginAt || u.accountStatus !== AccountStatus.ACTIVE);

  res.json({
    totalLearners,
    avgCompletionRate,
    totalQuizzesTaken: quizAttempts.length,
    inactiveLearnersCount: inactiveLearners.length,
    inactiveLearners: inactiveLearners.map(l => l.fullName)
  });
});

app.get("/api/reports/unit", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER, UserRole.INSTRUCTOR]), async (req, res) => {
  const allUnits = await dbEngine.getUnits();
  const units = req.user!.role === UserRole.ADMIN
    ? allUnits
    : allUnits.filter(unit => unit.id === req.user!.unitId);
  const allUsers = await dbEngine.getUsers();
  const users = allUsers.filter(u => u.role === UserRole.MEMBER && units.some(unit => unit.id === u.unitId));
  const visibleUserIds = new Set(users.map(user => user.id));
  const progress = (await dbEngine.getProgress()).filter(item => visibleUserIds.has(item.userId));
  const topics = await dbEngine.getTopics();
  const topicsCount = topics.filter(t => t.required).length;

  // Calculate stats for each unit
  const unitStats = units.map(unit => {
    const unitUsers = users.filter(u => u.unitId === unit.id);
    if (!unitUsers.length) return { id: unit.id, name: unit.name, count: 0, completionRate: null };

    let completedSum = 0;
    unitUsers.forEach(u => {
      const compl = progress.filter(p => p.userId === u.id && p.status === LearningStatus.COMPLETED).length;
      completedSum += compl;
    });

    const totalExpected = unitUsers.length * topicsCount;
    const rate = totalExpected > 0 ? Math.round((completedSum / totalExpected) * 100) : null;

    return {
      id: unit.id,
      name: unit.name,
      count: unitUsers.length,
      completionRate: rate === null ? null : Math.min(rate, 100)
    };
  });

  res.json(unitStats);
});

app.get("/api/rankings", requireActiveUser, async (req, res) => {
  const [users, units, topics, progress, quizAttempts, examAttempts] = await Promise.all([
    dbEngine.getUsers(), dbEngine.getUnits(), dbEngine.getTopics(),
    dbEngine.getProgress(), dbEngine.getQuizAttempts(), dbEngine.getExamAttempts()
  ]);
  const requiredTopicIds = new Set(topics.filter(topic => topic.required).map(topic => topic.id));
  const totalRequired = requiredTopicIds.size;
  // Chỉ xếp hạng người đã có kết quả kiểm tra chính thức đã ghi nhận; không
  // xếp hạng người chưa đủ điều kiện, không dùng điểm thưởng trò chơi hóa.
  const entries = users
    .filter(user => user.accountStatus === AccountStatus.ACTIVE)
    .map(user => {
      const completedRequired = progress.filter(item =>
        item.userId === user.id && item.status === LearningStatus.COMPLETED && requiredTopicIds.has(item.topicId)).length;
      const exams = examAttempts.filter(item => item.userId === user.id &&
        (item.assessmentType || "official") === "official" &&
        ["submitted", "graded", "reviewed"].includes(item.status) && Number.isFinite(item.score));
      const average = exams.length ? exams.reduce((sum, item) => sum + item.score, 0) / exams.length : null;
      return {
        userId: user.id, fullName: user.fullName, unitId: user.unitId,
        unitName: units.find(unit => unit.id === user.unitId)?.name || "",
        points: average === null ? null : Math.round(average * 100) / 10,
        score: average === null ? null : Math.round(average * 10) / 10,
        attempts: exams.length,
        completionRate: totalRequired > 0 ? Math.round((completedRequired / totalRequired) * 100) : null,
        completionNumerator: completedRequired, completionDenominator: totalRequired
      };
    })
    .filter(entry => entry.attempts > 0 && entry.points !== null && entry.points > 0)
    .sort((a, b) => (b.points! - a.points!) || (b.attempts - a.attempts))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
  const manager = [UserRole.ADMIN, UserRole.POLITICAL_OFFICER, UserRole.INSTRUCTOR, UserRole.LEADER].includes(req.user!.role);
  if (manager) return res.json(entries);
  // Học viên: tối đa 10 vị trí đầu đã ẩn danh người khác + vị trí của mình.
  const visible = entries.slice(0, 10).map(entry =>
    entry.userId === req.user!.id ? entry : { ...entry, userId: "", fullName: "Học viên ẩn danh" });
  const self = entries.find(entry => entry.userId === req.user!.id);
  if (self && !visible.some(entry => entry.userId === self.userId)) visible.push(self);
  res.json(visible);
});

app.get("/api/reports/admin", requireRole([UserRole.ADMIN]), async (req, res) => {
  const users = await dbEngine.getUsers();
  const topics = await dbEngine.getTopics();
  const exams = await dbEngine.getExams();
  const logs = await dbEngine.getAuditLogs();
  
  res.json({
    totalUsers: users.length,
    pendingUsers: users.filter(u => u.accountStatus === AccountStatus.PENDING).length,
    activeUsers: users.filter(u => u.accountStatus === AccountStatus.ACTIVE).length,
    totalTopics: topics.length,
    totalExams: exams.length,
    totalLogs: logs.length
  });
});

// ----------------------------------------------------
// 7. NOTIFICATION MODULE
// ----------------------------------------------------

app.get("/api/notifications", requireActiveUser, async (req, res) => {
  const user = req.user!;
  res.json(await dbEngine.getNotificationsForUser(user.id));
});

app.post("/api/notifications/:id/read", requireActiveUser, async (req, res) => {
  try {
    const updated = await dbEngine.markNotificationRead(req.params.id, req.user!.id);
    res.json(updated);
  } catch (err: any) {
    res.status(404).json({ error: "Không tìm thấy thông báo." });
  }
});

// ----------------------------------------------------
// 8. NEWS / BẢN TIN TUYÊN TRUYỀN MODULE
// ----------------------------------------------------

app.get("/api/news", async (req, res) => {
  const user = await getAuthUser(req);
  const list = await dbEngine.getNews();
  res.json(list.filter(item => canReadNewsItem(item, user)));
});

app.get("/api/news/:id", async (req, res) => {
  const user = await getAuthUser(req);
  const item = await dbEngine.getNewsById(req.params.id);
  if (!item) return res.status(404).json({ error: "Không tìm thấy tin tức." });
  if (!canReadNewsItem(item, user)) return res.status(404).json({ error: "Không tìm thấy tin tức." });
  res.json(item);
});

app.post("/api/news", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const { title, category, summary, content, imageUrl, visibility } = req.body;
  if (!title || !content) {
    return res.status(400).json({ error: "Tiêu đề và nội dung tin tức bắt buộc nhập." });
  }

  const user = req.user!;
  const newItem: News = {
    id: `n_${Date.now()}`,
    title,
    category: category || "Tin tức",
    summary: summary || "",
    content,
    imageUrl: imageUrl || "https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=600",
    visibility: visibility || "public",
    status: "published",
    authorId: user.id,
    publishedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };

  await dbEngine.addNews(newItem);

  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Xuất bản tin tức mới",
    entityType: "news",
    entityId: newItem.id,
    metadata: { title }
  });

  res.json(newItem);
});

app.patch("/api/news/:id", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const user = req.user!;
  try {
    const updated = await dbEngine.updateNews(req.params.id, req.body);
    
    await dbEngine.addAuditLog({
      userId: user.id,
      userName: user.fullName,
      action: "Chỉnh sửa bản tin",
      entityType: "news",
      entityId: updated.id,
      metadata: { title: updated.title }
    });

    res.json(updated);
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

app.delete("/api/news/:id", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const user = req.user!;
  await dbEngine.deleteNews(req.params.id);

  await dbEngine.addAuditLog({
    userId: user.id,
    userName: user.fullName,
    action: "Xóa tin tức bản tin",
    entityType: "news",
    entityId: req.params.id
  });

  res.json({ message: "Xóa bản tin thành công." });
});

// ----------------------------------------------------
// 9. AUDIT LOG MODULE
// ----------------------------------------------------

app.get("/api/audit-logs", requireRole([UserRole.ADMIN, UserRole.POLITICAL_OFFICER]), async (req, res) => {
  const logs = await dbEngine.getAuditLogs();
  if (req.user!.role === UserRole.ADMIN) return res.json(logs);
  const unitUserIds = new Set(
    (await dbEngine.getUsers())
      .filter(user => user.unitId === req.user!.unitId)
      .map(user => user.id)
  );
  res.json(logs.filter(log => unitUserIds.has(log.userId)));
});

// ----------------------------------------------------
// 10. INTELLIGENT AI LEARNING ASSISTANT
// ----------------------------------------------------


// Provider/model do server quyết định: mặc định OpenAI khi có
// OPENAI_API_KEY/CHATGPT_API_KEY; Gemini chỉ dùng khi AI_PROVIDER=gemini
// hoặc chỉ có GEMINI_API_KEY đúng dạng. Logic dùng chung với Netlify Function.
const generateAITextFromContents = async (contents: any[], systemInstruction: string) => {
  const messages: AIMessage[] = contents
    .map(item => ({
      role: item?.role === "model" || item?.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: Array.isArray(item?.parts)
        ? item.parts.map((part: any) => String(part?.text || "")).join("\n").trim()
        : String(item?.content || item?.text || "").trim()
    }))
    .filter(message => message.content);
  const generated = await generateAIText({ systemInstruction, messages });
  return { text: generated.text, model: generated.model, provider: generated.provider };
};

const sendAIError = (res: express.Response, error: any) => {
  const code = String(error?.code || "AI_UPSTREAM");
  const upstreamStatus = Number(error?.upstreamStatus || 0) || undefined;
  const retryable = Boolean(error?.retryable);
  if (code === "AI_NOT_CONFIGURED") {
    return res.status(503).json({ ok: false, code, error: "AI chưa được kích hoạt phía máy chủ (thiếu cấu hình khóa AI)." });
  }
  if (code === "AI_KEY_MISPLACED") {
    return res.status(503).json({
      ok: false,
      code,
      retryable: false,
      error: "Khóa OpenAI/ChatGPT đang đặt nhầm tên biến GEMINI_API_KEY. Quản trị cần đổi tên biến thành OPENAI_API_KEY rồi triển khai lại; không gửi khóa qua chat."
    });
  }
  if (code === "AI_KEY_INVALID") {
    return res.status(503).json({
      ok: false,
      code,
      upstreamStatus,
      retryable: false,
      error: "AI chưa dùng được do khóa hoặc quyền truy cập phía máy chủ. Quản trị cần kiểm tra khóa OpenAI/ChatGPT, quyền API, quota/billing và model phía máy chủ."
    });
  }
  if (code === "AI_QUOTA") {
    return res.status(429).json({
      ok: false,
      code,
      upstreamStatus,
      retryable: true,
      error: "AI đã chạm giới hạn lượt dùng hoặc hạn mức của dự án. Quản trị cần kiểm tra quota/billing; học viên vui lòng thử lại sau."
    });
  }
  if (code === "AI_MODEL_UNAVAILABLE") {
    return res.status(502).json({
      ok: false,
      code,
      upstreamStatus,
      retryable: false,
      error: "Model AI cấu hình hiện không khả dụng với khóa/dự án này. Quản trị cần kiểm tra tên model và quyền model phía máy chủ."
    });
  }
  if (code === "AI_TIMEOUT") {
    return res.status(504).json({
      ok: false,
      code,
      upstreamStatus,
      retryable: true,
      error: "AI trả lời quá lâu nên yêu cầu đã hết thời gian chờ."
    });
  }
  return res.status(502).json({
    ok: false,
    code: "AI_UPSTREAM",
    upstreamStatus,
    retryable,
    error: "Dịch vụ AI tạm thời chưa khả dụng."
  });
};

const aiSourcesFor=async(req:any,question:string,ctx:any)=>{
  const found=retrieveApprovedSources(aiRetrievalQuery(question,ctx),
    await educationQualityRepository.list(await qualityActor(req)),4,aiScopeForContext(ctx));
  return relevantSourcesForContext(found,ctx);
};
// Câu sai/đáp án đúng chỉ tin khi khớp lượt làm của chính người học trên máy
// chủ; phần không đối chiếu được bị gỡ đáp án/giải thích để không bịa căn cứ.
const aiVerifiedContext=async(req:any,ctx:any)=>{
  const attempts=await dbEngine.getExamAttemptsForUser(req.user!.id);
  const activeOfficialExam=attempts.some((a:any)=>a.status==="in_progress"&&(a.assessmentType||"official")==="official");
  if(!ctx.wrongAnswers?.length)return{...ctx,activeOfficialExam,verifiedContext:true,correctAnswer:"",explanation:""};
  const [quizAttempts,questions]=await Promise.all([dbEngine.getQuizAttemptsForUser(req.user!.id),dbEngine.getQuestions()]);
  const ownProfile=buildLearnerProfile({userId:req.user!.id,quizAttempts,examAttempts:attempts,questions,
    exams:await dbEngine.getExams(),topics:await dbEngine.getTopics()});
  const ownWrong=[...ownProfile.practiceHistory,...ownProfile.officialResults,...ownProfile.mockResults]
    .flatMap(e=>e.wrongAnswers);
  const normText=(v:string)=>String(v||"").trim().toLocaleLowerCase("vi");
  const wrongAnswers=ctx.wrongAnswers.map((w:any)=>{
    const match=ownWrong.find(o=>normText(o.questionText)===normText(w.questionText));
    return match?{...w,chosenText:match.chosenText,correctText:match.correctText,explanation:match.explanation,topicTitle:match.topicTitle||w.topicTitle}
      :{...w,correctText:"",explanation:""};
  });
  const questionMatch=ctx.questionText?ownWrong.find(o=>normText(o.questionText)===normText(ctx.questionText)):undefined;
  return{...ctx,wrongAnswers,activeOfficialExam,verifiedContext:true,
    correctAnswer:questionMatch?.correctText||"",
    explanation:questionMatch?.explanation||""};
};
app.get("/api/ai/status", async (_req, res) => {
  res.json(getAIStatus());
});

app.get("/api/ai/chat/history", requireActiveUser, async (req, res) => {
  const user = req.user!;
  res.json(await dbEngine.getChatHistory(user.id));
});

// Backward compatibility + Extended AI message save API
app.post("/api/ai/chat/message", requireActiveUser, async (req, res) => {
  const user = req.user!;
  const { message, topicContext, isLawContext } = req.body;

  if (!message) {
    return res.status(400).json({ error: "Yêu cầu cung cấp nội dung tin nhắn." });
  }
  const aiCtx=await aiVerifiedContext(req,normalizeAIContext({...req.body,context:{...(req.body?.context||{}),currentMaterial:topicContext||req.body?.context?.currentMaterial}}));
  const refusal=sensitiveRequest(String(message))
    ? "AI không xử lý nội dung mật hoặc thông tin đăng nhập. Đồng chí chỉ hỏi nội dung học tập đã công bố."
    : aiBoundaryRefusal(String(message),aiCtx);
  if(refusal)return res.json({ok:true,data:{answer:refusal,sources:[],warnings:["AI_BOUNDARY"]},answer:refusal,content:refusal});
  const aiSources=await aiSourcesFor(req,String(message),aiCtx);
  if(!aiSources.length){const answer=insufficientAIDataMessage(aiCtx);return res.json({ok:true,data:{answer,sources:[],warnings:["NO_APPROVED_SOURCE"]},answer,content:answer});}

  try {
    const systemInstruction = AI_GROUNDED_SYSTEM_INSTRUCTION;

    const userHistory = await dbEngine.getChatHistory(user.id);
    const contents: any[] = [];
    
    // Use last 10 messages from persistent chat history to save tokens and maintain flow
    userHistory.slice(-10).forEach(msg => {
      contents.push({
        role: msg.role === "user" ? "user" : "model",
        parts: [{ text: sanitizeAIContextText(String(msg.content||"")) }]
      });
    });

    // Handle topic context
    let promptWithContext = message;
    if (topicContext) {
      promptWithContext = `[Ngữ cảnh chủ đề học tập đang xem: "${topicContext.title}" thuộc danh mục "${topicContext.category}"]\n\nYêu cầu người dùng: ${message}`;
    }

    contents.push({
      role: "user",
      parts: [{ text: aiPromptForContext(String(message),aiSources,aiCtx) }]
    });

    const generated = await generateAITextFromContents(contents, systemInstruction);
    const guarded=groundedAIAnswer(generated.text||"",aiSources,aiCtx,String(message));
    const replyText = guarded.answer;

    // Persist messages in database
    await dbEngine.addChatMessage({
      id: `chat_${Date.now()}_u`,
      userId: user.id,
      topicId: topicContext?.id,
      role: "user",
      content: message,
      createdAt: new Date().toISOString()
    });

    await dbEngine.addChatMessage({
      id: `chat_${Date.now()}_m`,
      userId: user.id,
      topicId: topicContext?.id,
      role: "model",
      content: replyText,
      createdAt: new Date().toISOString()
    });

    // Log AI usage in Audit Log
    await dbEngine.addAuditLog({
      userId: user.id,
      userName: user.fullName,
      action: "Sử dụng Trợ lý ảo AI",
      entityType: "ai_chat",
      entityId: user.id,
      metadata: { topicId: topicContext?.id }
    });

    res.json({
      ok: true,
      data: { answer: replyText, sources: guarded.citations, model: generated.model, provider: generated.provider, warnings: guarded.ok?[]:["NO_APPROVED_SOURCE"] },
      answer: replyText,
      content: replyText
    });
  } catch (error: any) {
    sendAIError(res, error);
  }
});

// Route chat chính cho frontend: nhận cả {question|message, mode, context}
// và định dạng cũ {action, payload:{...}}.
app.post("/api/ai/chat", requireActiveUser, async (req, res) => {
  const body = req.body || {};
  const payload = { ...body, ...(body.payload && typeof body.payload === "object" ? body.payload : {}) };
  const question = String(payload.question || payload.message || "").slice(0, 8000).trim();
  if (!question) {
    return res.status(400).json({ ok: false, code: "AI_BAD_REQUEST", error: "Câu hỏi không được để trống." });
  }
  const mode = ["FAST", "DEEP", "DRILL", "EXPLAIN", "POLICY", "STUDY_PLAN"].includes(String(payload.mode))
    ? String(payload.mode)
    : "FAST";
  const aiCtx=await aiVerifiedContext(req,normalizeAIContext(payload));
  const refusal=sensitiveRequest(question)
    ? "AI không xử lý nội dung mật hoặc thông tin đăng nhập. Đồng chí chỉ hỏi nội dung học tập đã công bố."
    : aiBoundaryRefusal(question,aiCtx);
  if(refusal)return res.json({ok:true,data:{answer:refusal,sources:[],mode,warnings:["AI_BOUNDARY"]},answer:refusal,content:refusal});
  const aiSources=await aiSourcesFor(req,question,aiCtx);
  if(!aiSources.length){const answer=insufficientAIDataMessage(aiCtx);return res.json({ok:true,data:{answer,sources:[],mode,warnings:["NO_APPROVED_SOURCE"]},answer,content:answer});}
  const prompt = aiPromptForContext(question,aiSources,aiCtx);
  try {
    const systemInstruction = AI_GROUNDED_SYSTEM_INSTRUCTION;
    const generated = await generateAITextFromContents(
      [{ role: "user", parts: [{ text: prompt }] }],
      systemInstruction
    );
    const guarded=groundedAIAnswer(generated.text||"",aiSources,aiCtx,question);const replyText=guarded.answer;
    res.json({
      ok: true,
      data: { answer: replyText, sources: guarded.citations, mode, model: generated.model, provider: generated.provider, warnings: guarded.ok?[]:["NO_APPROVED_SOURCE"] },
      answer: replyText,
      content: replyText
    });
  } catch (error: any) {
    sendAIError(res, error);
  }
});

// ----------------------------------------------------
// VITE OR STATIC FILE SERVING
// ----------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
