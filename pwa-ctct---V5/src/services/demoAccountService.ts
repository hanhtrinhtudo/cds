import {
  AccountStatus,
  AuditLog,
  EducationQualityRecords,
  Exam,
  ExamAttempt,
  LearningProgress,
  LearningStatus,
  LearningTopic,
  News,
  Question,
  QuestionType,
  QuizAttempt,
  TopicCategory,
  Unit,
  User,
  UserRole
} from "../types";

export type DemoAccountRole = "learner" | "political_officer";

export interface DemoRankingEntry {
  rank: number;
  userId: string;
  fullName: string;
  unitId: string;
  unitName: string;
  points: number;
  completionRate: number;
  badge: string;
}

export interface DemoDataset {
  users: User[];
  units: Unit[];
  topics: LearningTopic[];
  questions: Question[];
  progress: LearningProgress[];
  exams: Exam[];
  quizAttempts: QuizAttempt[];
  examAttempts: ExamAttempt[];
  news: News[];
  notifications: Array<{
    id: string;
    userId: string;
    title: string;
    message: string;
    type: "info" | "warning" | "success" | "exam";
    read: boolean;
    createdAt: string;
  }>;
  auditLogs: AuditLog[];
  rankings: DemoRankingEntry[];
  qualityRecords: EducationQualityRecords;
}

const DEMO_SESSION_KEY = "cdspct_demo_account_role_v1";
export const DEMO_LEARNER_ID = "demo-learner";
export const DEMO_POLITICAL_OFFICER_ID = "demo-political-officer";
export const DEMO_UNIT_ID = "demo-unit-yen-the";

/**
 * Tài khoản trình diễn chỉ được bật trên localhost hoặc tên miền xem trước
 * dạng <nhánh>--cdspct.netlify.app. Tên miền chính thức cdspct.netlify.app
 * không khớp biểu thức này, nên không có cửa vào quản trị trên bản chính thức.
 */
export const isDemoAccountsEnabled = (
  hostname: string = typeof window === "undefined" ? "" : window.location.hostname
): boolean => {
  const host = hostname.trim().toLowerCase();
  return host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    /^[a-z0-9-]+--cdspct\.netlify\.app$/.test(host);
};

export const getDemoSessionRole = (): DemoAccountRole | null => {
  if (!isDemoAccountsEnabled()) return null;
  try {
    const role = window.sessionStorage.getItem(DEMO_SESSION_KEY);
    return role === "learner" || role === "political_officer" ? role : null;
  } catch {
    return null;
  }
};

export const isDemoSessionActive = (): boolean => getDemoSessionRole() !== null;

export const setDemoSessionRole = (role: DemoAccountRole): void => {
  if (!isDemoAccountsEnabled()) throw new Error("Tài khoản trình diễn chỉ dùng trên bản xem trước.");
  window.sessionStorage.setItem(DEMO_SESSION_KEY, role);
};

export const clearDemoSession = (): void => {
  try {
    window.sessionStorage.removeItem(DEMO_SESSION_KEY);
  } catch {
    // Phiên trình diễn vẫn kết thúc trong bộ nhớ ứng dụng.
  }
};

export const assertNotDemoSession = (): void => {
  if (isDemoSessionActive()) {
    throw new Error("Tài khoản trình diễn không đồng bộ dữ liệu thật.");
  }
};

const isoDaysFromNow = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

const demoUser = (
  id: string,
  fullName: string,
  role: UserRole,
  accountStatus: AccountStatus = AccountStatus.ACTIVE,
  unitId: string = DEMO_UNIT_ID
): User => {
  const now = new Date().toISOString();
  return {
    id,
    fullName,
    email: "",
    phone: "",
    avatar: "",
    unitId,
    organizationId: "ORG_YENTHE",
    organizationName: "Ban CHQS xã Yên Thế",
    organizationPath: "ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_YENTHE",
    scopeLevel: "COMMUNE",
    role,
    accountStatus,
    isDemoAccount: id === DEMO_LEARNER_ID || id === DEMO_POLITICAL_OFFICER_ID,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now
  };
};

export const getDemoAccountUser = (role: DemoAccountRole): User =>
  role === "learner"
    ? demoUser(DEMO_LEARNER_ID, "Người học trình diễn", UserRole.MEMBER)
    : demoUser(DEMO_POLITICAL_OFFICER_ID, "Chính trị viên trình diễn", UserRole.POLITICAL_OFFICER);

const topic = (
  id: string,
  title: string,
  category: TopicCategory,
  description: string,
  objective: string,
  content: string,
  editorialStatus: NonNullable<LearningTopic["editorialStatus"]>,
  deadlineDays: number,
  situation: string,
  discussionQuestions: string[]
): LearningTopic => {
  const now = new Date().toISOString();
  return {
    id,
    title,
    category,
    description,
    objective,
    content,
    contentType: "document",
    estimatedMinutes: 25,
    required: true,
    deadline: isoDaysFromNow(deadlineDays),
    status: LearningStatus.NOT_STARTED,
    difficulty: "Trung bình",
    tags: ["Tài liệu trình diễn", "Giáo dục chính trị"],
    references: ["Tài liệu minh họa phục vụ trình diễn, cần thẩm định trước khi phát hành chính thức"],
    createdBy: DEMO_POLITICAL_OFFICER_ID,
    createdAt: now,
    updatedAt: now,
    assignedUnitIds: [DEMO_UNIT_ID],
    editorialStatus,
    situation,
    discussionQuestions,
    version: "Bản trình diễn 1.0",
    reviewedBy: editorialStatus === "published" || editorialStatus === "approved" ? "Chính trị viên trình diễn" : undefined,
    reviewedAt: editorialStatus === "published" || editorialStatus === "approved" ? now : undefined,
    reviewDueAt: isoDaysFromNow(90)
  };
};

const question = (
  id: string,
  topicId: string,
  questionText: string,
  options: string[],
  correctAnswers: number[],
  explanation: string
): Question => ({
  id,
  topicId,
  type: QuestionType.SINGLE,
  questionText,
  options,
  correctAnswers,
  explanation,
  difficulty: "Trung bình",
  reference: "Câu hỏi minh họa phục vụ trình diễn",
  tags: ["Trình diễn", "Tự kiểm tra"]
});

export const createDemoDataset = (): DemoDataset => {
  const now = new Date().toISOString();
  const units: Unit[] = [
    { id: DEMO_UNIT_ID, name: "Ban CHQS xã Yên Thế (trình diễn)", type: "demo", description: "Đơn vị minh họa, không phải dữ liệu quân số thật." },
    { id: "demo-unit-to-1", name: "Tổ dân quân trình diễn 1", type: "demo", parentUnitId: DEMO_UNIT_ID, description: "Tổ minh họa." },
    { id: "demo-unit-to-2", name: "Tổ dân quân trình diễn 2", type: "demo", parentUnitId: DEMO_UNIT_ID, description: "Tổ minh họa." }
  ];

  const learners = [
    getDemoAccountUser("learner"),
    demoUser("demo-learner-02", "Học viên minh họa 02", UserRole.MEMBER, AccountStatus.ACTIVE, "demo-unit-to-1"),
    demoUser("demo-learner-03", "Học viên minh họa 03", UserRole.MEMBER, AccountStatus.ACTIVE, "demo-unit-to-1"),
    demoUser("demo-learner-04", "Học viên minh họa 04", UserRole.MEMBER, AccountStatus.ACTIVE, "demo-unit-to-2"),
    demoUser("demo-learner-05", "Học viên minh họa 05", UserRole.MEMBER, AccountStatus.ACTIVE, "demo-unit-to-2"),
    demoUser("demo-learner-06", "Học viên minh họa 06", UserRole.MEMBER, AccountStatus.ACTIVE, DEMO_UNIT_ID),
    demoUser("demo-pending-01", "Tài khoản chờ duyệt minh họa 01", UserRole.MEMBER, AccountStatus.PENDING, DEMO_UNIT_ID),
    demoUser("demo-pending-02", "Tài khoản chờ duyệt minh họa 02", UserRole.MEMBER, AccountStatus.PENDING, "demo-unit-to-1")
  ];
  const users = [getDemoAccountUser("political_officer"), ...learners];

  const topics = [
    topic(
      "demo-topic-01",
      "Nâng cao nhận thức, trách nhiệm trong thực hiện nhiệm vụ tại địa phương",
      TopicCategory.POLITICAL,
      "Chuyên đề minh họa về mục tiêu, nội dung cốt lõi và liên hệ thực tiễn.",
      "Hiểu đúng vai trò, trách nhiệm; biết liên hệ nhiệm vụ tại địa phương và tự kiểm tra sau bài học.",
      "Nội dung cốt lõi minh họa: nhận thức đúng là cơ sở của hành động đúng. Mỗi học viên cần nắm mục tiêu học tập, liên hệ với nhiệm vụ được giao, chấp hành kỷ luật và báo cáo kịp thời những vấn đề phát sinh. Đây là nội dung trình diễn, không thay tài liệu đã thẩm định.",
      "published",
      5,
      "Khi nhận nhiệm vụ tại địa bàn, học viên cần xác định rõ mục đích, trách nhiệm, thời hạn và đầu mối báo cáo.",
      ["Nội dung nào cần nắm chắc trước khi thực hiện nhiệm vụ?", "Đồng chí sẽ liên hệ nội dung bài học với nhiệm vụ của mình như thế nào?"]
    ),
    topic(
      "demo-topic-02",
      "Kỷ luật, đoàn kết và chấp hành quy định trong sinh hoạt, huấn luyện",
      TopicCategory.MILITARY_DISCIPLINE,
      "Chuyên đề minh họa về kỷ luật tự giác, đoàn kết và trách nhiệm nêu gương.",
      "Nhận thức đúng ý nghĩa của kỷ luật; biết tự kiểm tra hành vi và cam kết chấp hành quy định.",
      "Nội dung cốt lõi minh họa: kỷ luật là sức mạnh của tổ chức. Học viên cần chấp hành thời gian, quy định huấn luyện, giữ đoàn kết và chủ động nhắc nhở nhau thực hiện đúng nhiệm vụ. Đây là nội dung trình diễn, cần thẩm định trước khi phát hành chính thức.",
      "approved",
      9,
      "Một học viên thường xuyên đến muộn nhưng cho rằng chỉ chậm ít phút. Tổ cần trao đổi, nhắc nhở và theo dõi chuyển biến.",
      ["Vì sao kỷ luật phải bắt đầu từ việc nhỏ?", "Tổ nên bồi dưỡng học viên chưa chấp hành tốt thời gian như thế nào?"]
    ),
    topic(
      "demo-topic-03",
      "Nhận diện thông tin sai lệch và giữ vững định hướng tư tưởng",
      TopicCategory.CURRENT_AFFAIRS,
      "Chuyên đề minh họa về kiểm chứng nguồn tin và ứng xử trên môi trường số.",
      "Biết kiểm tra nguồn, đối chiếu văn bản chính thức và không chia sẻ thông tin chưa kiểm chứng.",
      "Nội dung cốt lõi minh họa: khi tiếp nhận thông tin, cần kiểm tra nguồn, thời gian, bối cảnh và đối chiếu với thông tin chính thức. Không chia sẻ nội dung chưa kiểm chứng; khi phát hiện thông tin sai lệch cần báo cáo đầu mối phụ trách. Đây là nội dung trình diễn.",
      "reviewing",
      14,
      "Một tin nhắn lan truyền thông tin chưa rõ nguồn về nhiệm vụ địa phương. Học viên cần dừng chia sẻ, kiểm chứng và báo cáo.",
      ["Ba bước kiểm chứng thông tin là gì?", "Khi chưa chắc chắn, học viên nên ứng xử thế nào?"]
    ),
    topic(
      "demo-topic-04",
      "Liên hệ thực tiễn và cam kết hành động sau học tập",
      TopicCategory.PARTY_WORK,
      "Chuyên đề minh họa chuyển nhận thức thành hành động và kết quả nhiệm vụ.",
      "Xác định việc cần làm sau bài học, thời hạn và minh chứng hoàn thành.",
      "Nội dung cốt lõi minh họa: học tập chỉ có ý nghĩa khi chuyển thành hành động. Học viên cần ghi cam kết cụ thể, thực hiện đúng hạn và để tổ, chính trị viên kiểm tra kết quả. Đây là nội dung trình diễn.",
      "draft",
      20,
      "Sau buổi học, mỗi học viên chọn một việc cụ thể để cải thiện kỷ luật, học tập hoặc nhiệm vụ địa bàn.",
      ["Cam kết hành động cần có những yếu tố nào?", "Minh chứng nào cho thấy cam kết đã được thực hiện?"]
    )
  ];

  const questions = [
    question("demo-q-01", "demo-topic-01", "Mục đích trực tiếp của việc xác định mục tiêu học tập là gì?", ["Học cho đủ số lượng", "Biết rõ nhận thức và hành động cần đạt", "Thay thế kiểm tra", "Giảm thời gian học"], [1], "Mục tiêu giúp học viên biết cần hiểu gì, làm gì và tự kiểm tra kết quả."),
    question("demo-q-02", "demo-topic-01", "Khi nhận nhiệm vụ, nội dung nào cần xác định rõ?", ["Mục đích, trách nhiệm, thời hạn, đầu mối báo cáo", "Chỉ cần biết địa điểm", "Chỉ cần biết người đi cùng", "Không cần báo cáo"], [0], "Rõ mục đích, trách nhiệm, thời hạn và đầu mối báo cáo giúp thực hiện đúng nhiệm vụ."),
    question("demo-q-03", "demo-topic-02", "Kỷ luật tự giác được thể hiện trước hết ở đâu?", ["Chấp hành đúng quy định kể cả việc nhỏ", "Chỉ chấp hành khi có kiểm tra", "Làm theo thói quen cá nhân", "Chờ nhắc nhở mới thực hiện"], [0], "Kỷ luật tự giác bắt đầu từ việc nhỏ và không phụ thuộc kiểm tra."),
    question("demo-q-04", "demo-topic-02", "Khi đồng đội chưa chấp hành tốt thời gian, cách ứng xử phù hợp là gì?", ["Bỏ qua", "Trao đổi, nhắc nhở và theo dõi chuyển biến", "Phê bình trước đám đông", "Không giao nhiệm vụ nữa"], [1], "Bồi dưỡng cần đúng người, có trao đổi và kiểm tra lại chuyển biến."),
    question("demo-q-05", "demo-topic-03", "Khi gặp thông tin chưa rõ nguồn, việc đầu tiên nên làm là gì?", ["Chia sẻ ngay", "Bình luận phản đối", "Dừng chia sẻ và kiểm chứng nguồn", "Xóa mọi thông tin"], [2], "Không lan truyền thông tin chưa kiểm chứng."),
    question("demo-q-06", "demo-topic-03", "Căn cứ nào đáng tin cậy để đối chiếu thông tin?", ["Tin nhắn truyền miệng", "Văn bản, thông tin chính thức", "Tiêu đề giật gân", "Số lượt chia sẻ"], [1], "Cần đối chiếu nguồn chính thức và bối cảnh đầy đủ."),
    question("demo-q-07", "demo-topic-04", "Cam kết hành động sau học tập cần có yếu tố nào?", ["Việc cụ thể, thời hạn và minh chứng", "Khẩu hiệu chung chung", "Không cần thời hạn", "Chỉ ghi trong suy nghĩ"], [0], "Cam kết phải đo được bằng việc làm, thời hạn và minh chứng."),
    question("demo-q-08", "demo-topic-04", "Điều gì cho thấy học tập đã chuyển thành kết quả?", ["Đăng nhập nhiều lần", "Hoàn thành cam kết và nhiệm vụ tốt hơn", "Đọc nhanh tài liệu", "Có nhiều lượt xem"], [1], "Hiệu quả thể hiện ở hành vi và kết quả nhiệm vụ, không chỉ lượt truy cập."),
    question("demo-q-09", "demo-topic-01", "Tự kiểm tra sau bài học giúp điều gì?", ["Phát hiện nội dung chưa hiểu để ôn lại", "Thay thế hoàn toàn đánh giá", "Không cần học tiếp", "Tăng điểm tự động"], [0], "Tự kiểm tra giúp phát hiện điểm yếu và định hướng ôn tập."),
    question("demo-q-10", "demo-topic-02", "Đoàn kết trong tổ được củng cố bằng cách nào?", ["Tôn trọng, hỗ trợ và nhắc nhở nhau thực hiện nhiệm vụ", "Tránh trao đổi", "Chỉ quan tâm việc cá nhân", "Không góp ý"], [0], "Đoàn kết gắn với trách nhiệm chung và hỗ trợ lẫn nhau.")
  ];

  const progress: LearningProgress[] = [
    { id: "demo-progress-learner-01", userId: DEMO_LEARNER_ID, topicId: "demo-topic-01", status: LearningStatus.COMPLETED, progressPercent: 100, startedAt: isoDaysFromNow(-3), completedAt: isoDaysFromNow(-2), lastAccessedAt: isoDaysFromNow(-2), needReview: false },
    { id: "demo-progress-learner-02", userId: DEMO_LEARNER_ID, topicId: "demo-topic-02", status: LearningStatus.IN_PROGRESS, progressPercent: 55, startedAt: isoDaysFromNow(-1), lastAccessedAt: now, needReview: false },
    { id: "demo-progress-learner-03", userId: DEMO_LEARNER_ID, topicId: "demo-topic-03", status: LearningStatus.NEED_REVIEW, progressPercent: 35, startedAt: isoDaysFromNow(-4), lastAccessedAt: isoDaysFromNow(-1), needReview: true },
    { id: "demo-progress-02-01", userId: "demo-learner-02", topicId: "demo-topic-01", status: LearningStatus.COMPLETED, progressPercent: 100, startedAt: isoDaysFromNow(-4), completedAt: isoDaysFromNow(-3), lastAccessedAt: isoDaysFromNow(-3), needReview: false },
    { id: "demo-progress-02-02", userId: "demo-learner-02", topicId: "demo-topic-02", status: LearningStatus.COMPLETED, progressPercent: 100, startedAt: isoDaysFromNow(-2), completedAt: isoDaysFromNow(-1), lastAccessedAt: isoDaysFromNow(-1), needReview: false },
    { id: "demo-progress-03-01", userId: "demo-learner-03", topicId: "demo-topic-01", status: LearningStatus.IN_PROGRESS, progressPercent: 30, startedAt: isoDaysFromNow(-2), lastAccessedAt: isoDaysFromNow(-2), needReview: true },
    { id: "demo-progress-04-01", userId: "demo-learner-04", topicId: "demo-topic-01", status: LearningStatus.COMPLETED, progressPercent: 100, startedAt: isoDaysFromNow(-5), completedAt: isoDaysFromNow(-4), lastAccessedAt: isoDaysFromNow(-4), needReview: false },
    { id: "demo-progress-05-01", userId: "demo-learner-05", topicId: "demo-topic-01", status: LearningStatus.IN_PROGRESS, progressPercent: 70, startedAt: isoDaysFromNow(-2), lastAccessedAt: now, needReview: false }
  ];

  const exams = [
    {
      id: "demo-exam-mock",
      bankId: "demo-exam-mock",
      bankMode: "mock",
      bankStatus: "open",
      apiSource: "mock",
      title: "Thi thử trình diễn: Nhận thức và trách nhiệm",
      description: "Bài thi thử minh họa, kết quả chỉ lưu trong phiên trình diễn trên thiết bị.",
      topicIds: ["demo-topic-01", "demo-topic-02"],
      durationMinutes: 10,
      durationSec: 600,
      questionCount: 10,
      startDate: isoDaysFromNow(-1),
      endDate: isoDaysFromNow(30),
      passingScore: 5,
      allowReview: true,
      status: "active",
      lifecycleStatus: "published",
      createdBy: DEMO_POLITICAL_OFFICER_ID,
      targets: [{ key: "demo", label: "Tài khoản trình diễn" }]
    },
    {
      id: "demo-exam-official",
      bankId: "demo-exam-official",
      bankMode: "official",
      bankStatus: "open",
      apiSource: "official",
      title: "Kiểm tra trình diễn: Kỷ luật và định hướng tư tưởng",
      description: "Mô phỏng luồng kiểm tra; không ghi nhận kết quả chính thức.",
      topicIds: ["demo-topic-02", "demo-topic-03"],
      durationMinutes: 15,
      durationSec: 900,
      questionCount: 10,
      startDate: isoDaysFromNow(-1),
      endDate: isoDaysFromNow(30),
      passingScore: 5,
      allowReview: true,
      status: "active",
      lifecycleStatus: "published",
      createdBy: DEMO_POLITICAL_OFFICER_ID,
      targets: [{ key: "demo", label: "Tài khoản trình diễn" }]
    }
  ] as unknown as Exam[];

  const quizAttempts: QuizAttempt[] = [
    { id: "demo-quiz-learner-01", userId: DEMO_LEARNER_ID, quizType: "topic", topicId: "demo-topic-01", startedAt: isoDaysFromNow(-2), submittedAt: isoDaysFromNow(-2), score: 8, correctCount: 8, wrongCount: 2, totalQuestions: 10, answers: {}, status: "submitted" },
    { id: "demo-quiz-learner-03", userId: DEMO_LEARNER_ID, quizType: "topic", topicId: "demo-topic-03", startedAt: isoDaysFromNow(-1), submittedAt: isoDaysFromNow(-1), score: 5, correctCount: 5, wrongCount: 5, totalQuestions: 10, answers: {}, status: "submitted" },
    { id: "demo-quiz-02", userId: "demo-learner-02", quizType: "topic", topicId: "demo-topic-02", startedAt: isoDaysFromNow(-1), submittedAt: isoDaysFromNow(-1), score: 9, correctCount: 9, wrongCount: 1, totalQuestions: 10, answers: {}, status: "submitted" },
    { id: "demo-quiz-03", userId: "demo-learner-03", quizType: "topic", topicId: "demo-topic-01", startedAt: isoDaysFromNow(-2), submittedAt: isoDaysFromNow(-2), score: 4, correctCount: 4, wrongCount: 6, totalQuestions: 10, answers: {}, status: "submitted" }
  ];

  const examAttempts: ExamAttempt[] = [
    { id: "demo-exam-attempt-learner", examId: "demo-exam-mock", userId: DEMO_LEARNER_ID, startedAt: isoDaysFromNow(-1), submittedAt: isoDaysFromNow(-1), score: 7.5, correctCount: 8, wrongCount: 2, passed: true, status: "submitted", answers: {} },
    { id: "demo-exam-attempt-02", examId: "demo-exam-mock", userId: "demo-learner-02", startedAt: isoDaysFromNow(-1), submittedAt: isoDaysFromNow(-1), score: 9, correctCount: 9, wrongCount: 1, passed: true, status: "submitted", answers: {} }
  ];

  const news: News[] = [
    {
      id: "demo-news-01",
      title: "Bản tin minh họa: Tổ chức học tập chính trị gắn với nhiệm vụ địa phương",
      category: "Tin theo thời gian",
      summary: "Nội dung minh họa phục vụ trình diễn luồng tin tức, không phải bản tin thật.",
      content: "Đây là bản tin minh họa. Khi vận hành chính thức, hệ thống sử dụng nguồn tin đã được cấu hình và kiểm tra.",
      source: "Dữ liệu trình diễn",
      visibility: "internal",
      status: "published",
      authorId: DEMO_POLITICAL_OFFICER_ID,
      publishedAt: now,
      createdAt: now
    },
    {
      id: "demo-news-02",
      title: "Bản tin minh họa: Kiểm chứng thông tin trước khi chia sẻ",
      category: "Chính sách mới",
      summary: "Nhắc học viên đối chiếu nguồn chính thức và không lan truyền thông tin chưa kiểm chứng.",
      content: "Nội dung minh họa phục vụ trình diễn. Không sử dụng làm căn cứ chính sách.",
      source: "Dữ liệu trình diễn",
      visibility: "internal",
      status: "published",
      authorId: DEMO_POLITICAL_OFFICER_ID,
      publishedAt: isoDaysFromNow(-1),
      createdAt: isoDaysFromNow(-1)
    }
  ];

  const rankings: DemoRankingEntry[] = learners
    .filter(user => user.accountStatus === AccountStatus.ACTIVE)
    .map((user, index) => ({
      rank: index + 1,
      userId: user.id,
      fullName: user.fullName,
      unitId: user.unitId,
      unitName: units.find(unit => unit.id === user.unitId)?.name || "Đơn vị trình diễn",
      points: [86, 92, 58, 81, 74, 66][index] || 60,
      completionRate: [72, 88, 38, 76, 64, 52][index] || 50,
      badge: "Dữ liệu minh họa"
    }))
    .sort((a, b) => b.points - a.points)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));

  const qualityRecords: EducationQualityRecords = {
    reflections: [
      {
        id: "demo-reflection-01",
        userId: DEMO_LEARNER_ID,
        userName: "Người học trình diễn",
        topicId: "demo-topic-01",
        topicTitle: topics[0].title,
        situationResponse: "Xác định rõ mục đích, trách nhiệm, thời hạn và đầu mối báo cáo trước khi thực hiện nhiệm vụ.",
        commitment: "Hoàn thành chuyên đề kỷ luật đúng hạn và ghi lại minh chứng thực hiện.",
        createdAt: isoDaysFromNow(-1)
      }
    ],
    remediationPlans: [
      {
        id: "demo-remediation-01",
        learnerId: DEMO_LEARNER_ID,
        learnerName: "Người học trình diễn",
        topicId: "demo-topic-03",
        topicTitle: topics[2].title,
        reason: "Kết quả tự kiểm tra minh họa còn thấp, cần ôn lại cách kiểm chứng thông tin.",
        action: "Ôn lại bài, thảo luận tình huống và làm lại câu hỏi tự kiểm tra.",
        dueDate: isoDaysFromNow(4).slice(0, 10),
        status: "in_progress",
        createdBy: "Chính trị viên trình diễn",
        createdAt: now,
        updatedAt: now
      },
      {
        id: "demo-remediation-02",
        learnerId: "demo-learner-03",
        learnerName: "Học viên minh họa 03",
        topicId: "demo-topic-01",
        topicTitle: topics[0].title,
        reason: "Tiến độ và điểm tự kiểm tra minh họa thấp.",
        action: "Chính trị viên trao đổi, giao bài bổ sung và kiểm tra lại.",
        dueDate: isoDaysFromNow(3).slice(0, 10),
        status: "planned",
        createdBy: "Chính trị viên trình diễn",
        createdAt: now,
        updatedAt: now
      }
    ],
    assessments: [
      {
        id: "demo-assessment-01",
        learnerId: DEMO_LEARNER_ID,
        learnerName: "Người học trình diễn",
        period: "Đợt trình diễn",
        attitude: 4,
        behavior: 4,
        discipline: 4,
        mission: 4,
        evidence: "Minh chứng minh họa: hoàn thành bài đầu, có cam kết hành động và tham gia thảo luận.",
        assessorName: "Chính trị viên trình diễn",
        createdAt: now
      }
    ],
    effectiveness: [
      {
        id: "demo-effectiveness-baseline",
        cohort: "Nhóm trình diễn minh họa",
        phase: "baseline",
        measuredAt: isoDaysFromNow(-14).slice(0, 10),
        completionRate: 45,
        knowledgeScore: 5.8,
        attitudeScore: 3.4,
        behaviorScore: 3.5,
        disciplineScore: 3.6,
        missionScore: 3.5,
        note: "Số liệu minh họa để trình diễn cách so sánh, không phải kết quả thật.",
        createdBy: "Chính trị viên trình diễn"
      },
      {
        id: "demo-effectiveness-follow-up",
        cohort: "Nhóm trình diễn minh họa",
        phase: "follow_up",
        measuredAt: now.slice(0, 10),
        completionRate: 68,
        knowledgeScore: 7.1,
        attitudeScore: 3.9,
        behaviorScore: 4,
        disciplineScore: 4.1,
        missionScore: 4,
        note: "Số liệu minh họa; chưa được dùng để khẳng định hiệu quả thật.",
        createdBy: "Chính trị viên trình diễn"
      }
    ],
    recognitions: [
      {
        id: "demo-recognition-01",
        nomineeName: "Học viên minh họa 02",
        category: "Hoàn thành tốt nhiệm vụ học tập",
        evidence: "Minh chứng minh họa: hoàn thành hai chuyên đề và kết quả tự kiểm tra tốt.",
        proposedBy: "Người học trình diễn",
        status: "proposed",
        createdAt: now
      }
    ]
  };

  return {
    users,
    units,
    topics,
    questions,
    progress,
    exams,
    quizAttempts,
    examAttempts,
    news,
    notifications: [
      {
        id: "demo-notification-01",
        userId: DEMO_LEARNER_ID,
        title: "Nhiệm vụ trình diễn sắp đến hạn",
        message: "Hoàn thành chuyên đề kỷ luật và tự kiểm tra trước thời hạn minh họa.",
        type: "warning",
        read: false,
        createdAt: now
      }
    ],
    auditLogs: [
      {
        id: "demo-audit-01",
        userId: DEMO_POLITICAL_OFFICER_ID,
        userName: "Chính trị viên trình diễn",
        action: "Mở phiên trình diễn",
        entityType: "demo",
        entityId: "demo-session",
        metadata: { scope: "Dữ liệu minh họa, không đồng bộ hệ thống thật" },
        createdAt: now
      }
    ],
    rankings,
    qualityRecords
  };
};
