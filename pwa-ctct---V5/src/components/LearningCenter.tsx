import React, { useRef, useState } from "react";
import { User, LearningTopic, LearningProgress, LearningStatus, TopicCategory, QuizAttempt } from "../types";
import { BookOpen, Search, CheckCircle, Clock, PlayCircle, FileText, ChevronRight, Bookmark, ArrowLeft, MessageSquare, Award, ExternalLink } from "lucide-react";
import { learningService, MaterialQuizQuestion } from "../services/learningService";
import { educationQualityService, editorialStatusLabel } from "../services/educationQualityService";
import { displayPersonName } from "../utils/display";
import { reviewService, ReviewPack } from "../services/reviewService";
import { LearningCard } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import { cleanLessonSummary, cleanReference, formatPercentVi, formatViDate, formatViDateTime, formatViPercent, learningObjectiveItems, normalizeSearchText, overallLearningPercent, stripFileNames } from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import {
  classifyAudienceFit,
  sortByAudiencePriority
} from "../utils/audience";
import { bestLessonQuizScore, completionCheck, dedupeTopics, deriveLessonCompleted, pickReflection, reflectionDraftKey, reflectionRecordId, reflectionState, requiredTopicProgress, REFLECTION_LABELS } from "../utils/learnerHome";
import { persistenceService } from "../services/persistenceService";
import { apiClient } from "../services/apiClient";
import { lessonFileService } from "../services/lessonFileService";
import { formatFileSize } from "../utils/lessonFile";
import { learningLoadDisplay, LoadState } from "../utils/loadState";
import { Skeleton } from "./ui/Skeleton";


interface LearningCenterProps {
  user: User;
  topics: LearningTopic[];
  progress: LearningProgress[];
  quizAttempts: QuizAttempt[];
  onUpdateProgress: (topicId: string, status: LearningStatus, percent: number) => Promise<boolean> | void;
  onSaveQuizAttempt: (attempt: QuizAttempt) => Promise<boolean> | void;
  onSaveReview: (review: ReviewPack) => Promise<boolean> | void;
  bookmarkedIds: string[];
  onToggleBookmark: (topicId: string, active: boolean) => void;
  onNavigate: (tab: string, arg?: any) => void;
  activeTopicArg: any;
  onClearTopicArg: () => void;
  previewAsLearner?: boolean;
  persistenceLoadError?: string;
  /** Load states of the merged lesson sources (topics + publishedLessons). */
  topicsLoadStates?: Array<LoadState<any> | undefined>;
}

export default function LearningCenter({
  user,
  topics,
  progress,
  quizAttempts,
  onUpdateProgress,
  onSaveQuizAttempt,
  onSaveReview,
  bookmarkedIds,
  onToggleBookmark,
  onNavigate,
  activeTopicArg,
  onClearTopicArg,
  previewAsLearner = false,
  persistenceLoadError = "",
  topicsLoadStates
}: LearningCenterProps) {
  // Khử trùng cũ/mới và không hiện bài đang soạn thảo cho người học.
  topics = dedupeTopics(topics.filter(topic => topic.editorialStatus === "published"));
  // FIX-03: chưa tải xong thì không hiện 0 bài/Chưa có bài bắt buộc như kết quả thật.
  const topicsDisplay = learningLoadDisplay(topicsLoadStates ?? [], topics.length);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [selectedStatus, setSelectedStatus] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [detailTopic, setDetailTopic] = useState<LearningTopic | null>(activeTopicArg?.title ? activeTopicArg : null);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | undefined>(activeTopicArg?.assignmentId);
  const [quizAttemptId, setQuizAttemptId] = useState("");
  const [quizStartedAt, setQuizStartedAt] = useState("");
  const [quizBusy, setQuizBusy] = useState(false);
  const [quizUnknown, setQuizUnknown] = useState(false);
  const [showQuizWarning, setShowQuizWarning] = useState(false);
  const [learningFallback, setLearningFallback] = useState(learningService.wasFallbackUsed());
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSections, setDetailSections] = useState<any[]>([]);
  const [detailSummary, setDetailSummary] = useState("");
  const [detailHasQuiz, setDetailHasQuiz] = useState(false);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizQuestions, setQuizQuestions] = useState<MaterialQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState<number | null>(null);
  const [quizError, setQuizError] = useState("");
  const [lastLearningReview, setLastLearningReview] = useState<ReviewPack | null>(null);
  const [quizSync, setQuizSync] = useState<"pending" | "confirmed">("pending");
  const [pdfLoading, setPdfLoading] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [detailLoadError, setDetailLoadError] = useState("");
  // Mã lượt mở bài: kết quả của bài cũ về muộn không được ghi đè bài đang xem
  // (nguyên nhân banner "đang chuẩn bị" còn sót sau khi PDF đã hiện).
  const detailRequestRef = useRef(0);
  const [reflectionResponse, setReflectionResponse] = useState("");
  const [reflectionCommitment, setReflectionCommitment] = useState("");
  const [reflectionMessage, setReflectionMessage] = useState("");
  const [myAssignments, setMyAssignments] = useState<any[]>([]);
  const [myReflections, setMyReflections] = useState<any[]>([]);
  const [reflectionBusy, setReflectionBusy] = useState(false);
  const [completionMissing, setCompletionMissing] = useState<string[]>([]);
  const [serverReviews, setServerReviews] = useState<any[]>([]);
  const [recordsLoadError, setRecordsLoadError] = useState("");
  const [completionMessage, setCompletionMessage] = useState("");
  const syncedCompletionRef = useRef<Set<string>>(new Set());
  const loadLearnerRecords = React.useCallback(async () => {
    const token = apiClient.getAuthToken();
    const [assignments, records, reviews] = await Promise.allSettled([
      learningService.getMyAssignments(),
      educationQualityService.loadRemoteRecords(),
      token ? persistenceService.listReviews(token) : Promise.reject(new Error("no token"))
    ]);
    if (assignments.status === "fulfilled") setMyAssignments(assignments.value as any[]);
    if (records.status === "fulfilled") {
      setMyReflections((records.value as any[]).filter(r => r.type === "reflection" &&
        (r.learnerId === user.id || r.payload?.userId === user.id)));
    }
    if (reviews.status === "fulfilled") setServerReviews(reviews.value as any[]);
    // Lỗi tải khác hẳn "chưa học/chưa làm": giữ dữ liệu cũ và báo rõ.
    setRecordsLoadError([assignments, records, reviews].some(r => r.status === "rejected")
      ? "Chưa tải được đầy đủ kết quả học tập từ máy chủ; trạng thái dưới đây có thể chưa cập nhật. Đồng chí tải lại trang hoặc thử lại khi có mạng."
      : "");
  }, [user.id]);
  React.useEffect(() => { void loadLearnerRecords(); }, [loadLearnerRecords]);
  const assignmentFor = (topicId: string) => {
    if (selectedAssignmentId) {
      const exact = myAssignments.find(a => String(a.id) === String(selectedAssignmentId));
      if (exact && exact.topicId === topicId) return exact;
      if (exact) return undefined;
    }
    return myAssignments.find(a => a.topicId === topicId && !["completed", "equivalent", "exempt"].includes(String(a.participantStatus || ""))) ||
      myAssignments.find(a => a.topicId === topicId);
  };
  const reflectionFor = (topicId: string) =>
    pickReflection(myReflections, user.id, topicId, assignmentFor(topicId)?.id);
  const topicHasQuiz = (topic: LearningTopic) => detailTopic?.id === topic.id ? detailHasQuiz : Boolean(topic.tags?.some(tag => tag.toLocaleLowerCase("vi").includes("câu hỏi")));
  const bestQuizScoreForTopic = (topic: LearningTopic) =>
    // Server-confirmed score only (BUG04): a just-submitted local score is
    // pending and must not complete the lesson or move progress yet.
    bestLessonQuizScore({ attempts: quizAttempts, reviews: serverReviews, userId: user.id, topicId: topic.id, topicTitle: topic.title, lessonVersion: topic.version, assignmentId: assignmentFor(topic.id)?.id });
  const effectiveStatus = (topic: LearningTopic): LearningStatus => {
    // Progress recorded under a duplicate topic id counts for the one
    // deduped bài, matching Home denominator alias handling.
    const topicIds = [topic.id, ...(((topic as any).aliasIds || []) as string[])];
    const prog = progress.find(p => p.userId === user.id && topicIds.includes(p.topicId)
      && p.status === LearningStatus.COMPLETED)
      || progress.find(p => p.userId === user.id && topicIds.includes(p.topicId));
    const reflection = reflectionState(reflectionFor(topic.id));
    const bestQuizScore = bestQuizScoreForTopic(topic);
    if (deriveLessonCompleted({ progressStatus: prog?.status, reflection, bestQuizScore, hasQuiz: topicHasQuiz(topic), reflectionRequired: (topic as any).reflectionRequired, reflectionReviewRequired: (topic as any).reflectionReviewRequired })) return LearningStatus.COMPLETED;
    if (prog?.status && prog.status !== LearningStatus.NOT_STARTED) return prog.status;
    // Đã có điểm tự kiểm tra hoặc bài thu hoạch là đã bắt đầu học, kể cả khi
    // hàng tiến độ còn ghi chưa học (chưa đồng bộ) — tránh bước sau đã xong
    // mà nhãn vẫn "Chưa học/Chưa bắt đầu".
    if (bestQuizScore !== null || reflection !== "none") return LearningStatus.IN_PROGRESS;
    return prog?.status || LearningStatus.NOT_STARTED;
  };
  // Minh chứng máy chủ đã đủ nhưng hàng tiến độ chưa ghi (lỗi đồng bộ cũ):
  // ghi lại đúng một lần để Trang chủ/Hồ sơ/Báo cáo cùng trạng thái.
  React.useEffect(() => {
    if (previewAsLearner) return;
    for (const topic of topics) {
      const prog = progress.find(p => p.userId === user.id && p.topicId === topic.id);
      if (prog?.status === LearningStatus.COMPLETED || syncedCompletionRef.current.has(topic.id)) continue;
      if (effectiveStatus(topic) === LearningStatus.COMPLETED) {
        syncedCompletionRef.current.add(topic.id);
        void Promise.resolve(onUpdateProgress(topic.id, LearningStatus.COMPLETED, 100)).then(ok => { if (ok === false) syncedCompletionRef.current.delete(topic.id); });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics, progress, myReflections, serverReviews, quizAttempts]);

  // Sync prop changes for detail view (e.g. navigation from dashboard)
  React.useEffect(() => {
    if (activeTopicArg) {
      setSelectedAssignmentId(activeTopicArg.assignmentId);
      const topicId = typeof activeTopicArg === "string" ? activeTopicArg : activeTopicArg.topicId || activeTopicArg.id;
      const topic = topics.find(item => item.id === topicId && (!activeTopicArg.lessonVersion || String(item.version || "") === String(activeTopicArg.lessonVersion)))
        || (activeTopicArg.title && activeTopicArg.editorialStatus === "published" ? activeTopicArg : undefined);
      if (topic) void openTopicDetail(topic, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTopicArg, topics.length]);

  React.useEffect(() => {
    if (!detailTopic) return;
    const fresh = topics.find(item => item.id === detailTopic.id);
    if (fresh && (fresh.title !== detailTopic.title || fresh.content !== detailTopic.content)) setDetailTopic(fresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics]);

  const toggleBookmark = (topicId: string) => {
    if (previewAsLearner) return; // xem trước: không ghi dữ liệu bằng quyền quản trị
    onToggleBookmark(topicId, !bookmarkedIds.includes(topicId));
  };

  const getTopicProgress = (topicId: string) => {
    return progress.find(p => p.userId === user.id && p.topicId === topicId);
  };

  const resetMaterialQuiz = () => {
    setQuizQuestions([]);
    setQuizAnswers({});
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizError("");
    setLastLearningReview(null);
  };

  const openTopicDetail = async (topic: LearningTopic, shouldStartProgress = true) => {
    const requestId = detailRequestRef.current + 1;
    detailRequestRef.current = requestId;
    const isCurrentRequest = () => detailRequestRef.current === requestId;
    const prog = getTopicProgress(topic.id);
    if (!previewAsLearner && shouldStartProgress && effectiveStatus(topic) === LearningStatus.NOT_STARTED) {
      onUpdateProgress(topic.id, LearningStatus.IN_PROGRESS, 1);
    }
    setDetailTopic(topic);
    setPdfLoading(Boolean(topic.pdfUrl));
    scrollAppToTop();
    setDetailLoading(true);
    setSummaryLoading(false);
    setDetailLoadError("");
    setDetailSections([]);
    setDetailSummary("");
    setDetailHasQuiz(topic.tags?.some(tag => tag.toLocaleLowerCase("vi").includes("câu hỏi")) || false);
    setLearningFallback(learningService.wasFallbackUsed());
    resetMaterialQuiz();
    const existingReflection = reflectionFor(topic.id);
    let draft:any = null;
    try { draft = JSON.parse(localStorage.getItem(reflectionDraftKey(user.id, topic.id, assignmentFor(topic.id)?.id || selectedAssignmentId)) || "null"); } catch {}
    setReflectionResponse(String(draft?.situationResponse || existingReflection?.payload?.situationResponse || ""));
    setReflectionCommitment(String(draft?.commitment || existingReflection?.payload?.commitment || ""));
    setQuizUnknown(false);
    setReflectionMessage("");
    void loadLearnerRecords();
    try {
      const detail = await learningService.getTopicById(topic.id);
      if (!isCurrentRequest()) return;
      setDetailTopic(detail);
      setDetailSections(Array.isArray(detail.sections) ? detail.sections : []);
      if (!detail.pdfUrl) setPdfLoading(false);
      else if (detail.pdfUrl !== topic.pdfUrl) setPdfLoading(true);
      // Tài liệu (gồm khung PDF) đã hiện: tắt trạng thái chuẩn bị ngay,
      // không chờ tóm tắt/câu hỏi tải xong mới tắt.
      setDetailLoading(false);
      setSummaryLoading(true);
      const [hasQuizResult, summaryResult] = await Promise.allSettled([
        learningService.hasMaterialQuiz(topic.id),
        learningService.getMaterialSummary(topic.id)
      ]);
      if (!isCurrentRequest()) return;
      setDetailHasQuiz(hasQuizResult.status === "fulfilled" ? hasQuizResult.value : false);
      setQuizUnknown(hasQuizResult.status !== "fulfilled");
      setDetailSummary(summaryResult.status === "fulfilled" ? summaryResult.value : "");
      setLearningFallback(learningService.wasFallbackUsed());
    } catch {
      if (!isCurrentRequest()) return;
      setDetailLoadError("Chưa tải được đầy đủ nội dung bài học. Đồng chí vẫn đọc được phần đang hiển thị hoặc thử tải lại.");
    } finally {
      if (isCurrentRequest()) {
        setDetailLoading(false);
        setSummaryLoading(false);
      }
    }
  };

  React.useEffect(() => {
    if (!detailTopic || previewAsLearner) return;
    const key = reflectionDraftKey(user.id, detailTopic.id, assignmentFor(detailTopic.id)?.id || selectedAssignmentId);
    if (reflectionResponse || reflectionCommitment) localStorage.setItem(key, JSON.stringify({ situationResponse: reflectionResponse, commitment: reflectionCommitment, savedAt: new Date().toISOString() }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailTopic?.id, reflectionResponse, reflectionCommitment, selectedAssignmentId]);

  const saveReflection = async () => {
    if (!detailTopic || !reflectionResponse.trim() || !reflectionCommitment.trim() || reflectionBusy) return;
    if (previewAsLearner) {
      setReflectionMessage("Chế độ xem trước người học chỉ để xem giao diện; không nộp bài thu hoạch bằng tài khoản quản trị.");
      return;
    }
    const assignment = assignmentFor(detailTopic.id);
    const existing = reflectionFor(detailTopic.id);
    if (existing && reflectionState(existing) === "reviewed") {
      setReflectionMessage("Bài thu hoạch đã được duyệt; không nộp bản trùng. Cần bổ sung thêm, đồng chí trao đổi với cán bộ phụ trách.");
      return;
    }
    setReflectionBusy(true);
    try {
      // Mã xác định theo người học + nhiệm vụ/bài: nộp lại cập nhật cùng một
      // bản ghi (kèm phiên bản), máy chủ cũng từ chối nội dung trùng.
      await educationQualityService.saveRecord("reflection", {
        id: existing?.id || reflectionRecordId(user.id, detailTopic.id, assignment?.id),
        version: existing?.version,
        status: "submitted",
        userId: user.id,
        userName: displayPersonName(user.fullName), topicId: detailTopic.id, topicTitle: detailTopic.title,
        topicVersion: detailTopic.version || "Hiện hành",
        assignmentId: assignment?.id,
        situationResponse: reflectionResponse.trim(), commitment: reflectionCommitment.trim(),
        history: [...(Array.isArray(existing?.payload?.history) ? existing.payload.history : []),
          { action: existing ? "resubmitted" : "submitted", at: new Date().toISOString(), by: user.id }],
        createdAt: existing?.createdAt || new Date().toISOString()
      });
      localStorage.removeItem(reflectionDraftKey(user.id, detailTopic.id, assignment?.id));
      setReflectionMessage("Đã nộp bài thu hoạch lên máy chủ — trạng thái: đã nộp, chờ cán bộ duyệt.");
      await loadLearnerRecords();
    } catch (error: any) {
      setReflectionMessage(/trùng|DUPLICATE/i.test(String(error?.message || ""))
        ? "Nội dung này đã được ghi nhận trước đó; hệ thống không tạo bản trùng."
        : "Chưa nộp được lên máy chủ. Nội dung đang giữ làm bản nháp trên thiết bị, chưa phải hồ sơ chính thức; đồng chí thử nộp lại khi có mạng.");
    } finally {
      setReflectionBusy(false);
    }
  };

  const handleStartTopic = (topic: LearningTopic) => {
    void openTopicDetail(topic);
  };


  const handleCompleteTopic = (topic: LearningTopic) => {
    if (previewAsLearner) {
      setCompletionMissing(["thoát chế độ xem trước và đăng nhập bằng tài khoản người học để ghi nhận hoàn thành"]);
      setShowQuizWarning(true);
      return;
    }
    // Hoàn thành theo minh chứng: bài thu hoạch đã nộp + tự kiểm tra đạt
    // (nếu bài có câu hỏi). Mở bài/đăng nhập/thời gian học không tính.
    if (quizUnknown) { setCompletionMissing(["tải lại để xác định bài có câu hỏi tự kiểm tra hay không"]); setShowQuizWarning(true); return; }
    const check = completionCheck({
      reflection: reflectionState(reflectionFor(topic.id)),
      hasQuiz: detailHasQuiz,
      bestQuizScore: bestQuizScoreForTopic(topic), reflectionRequired:(topic as any).reflectionRequired, reflectionReviewRequired:(topic as any).reflectionReviewRequired
    });
    if (!check.complete) {
      setCompletionMissing(check.missing);
      setShowQuizWarning(true);
      return;
    }
    void Promise.resolve(onUpdateProgress(topic.id, LearningStatus.COMPLETED, 100)).then(ok => {
      setCompletionMessage(ok === false
        ? "Minh chứng đã đủ nhưng chưa đồng bộ được trạng thái hoàn thành lên máy chủ; đồng chí thử lại khi có mạng, không cần làm lại bài tự kiểm tra."
        : "Đã ghi nhận hoàn thành trên máy chủ.");
    });
  };

  const handleBackToList = () => {
    detailRequestRef.current += 1;
    setDetailLoading(false);
    setSummaryLoading(false);
    setPdfLoading(false);
    setDetailTopic(null);
    onClearTopicArg();
    scrollAppToTop();
  };

  const startMaterialQuiz = async () => {
    if (!detailTopic || quizLoading || quizBusy) return;
    setQuizAttemptId(`learning_quiz_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`);
    setQuizStartedAt(new Date().toISOString());
    setQuizLoading(true);
    setQuizError("");
    setQuizSubmitted(false);
    setQuizScore(null);
    setQuizAnswers({});
    try {
      const questions = await learningService.getMaterialQuiz(detailTopic.id, 10);
      setQuizQuestions(questions);
      if (!questions.length) setQuizError("Chưa có câu hỏi ôn tập cho tài liệu này.");
    } catch {
      setQuizError("Không thể tải câu hỏi ôn tập. Vui lòng thử lại.");
      setQuizQuestions([]);
    } finally {
      setQuizLoading(false);
    }
  };

  const submitMaterialQuiz = () => {
    if (!detailTopic || !quizQuestions.length || quizBusy) return;
    setQuizBusy(true);
    if (previewAsLearner) { setQuizError("Chế độ xem trước người học chỉ để xem; không ghi kết quả ôn tập bằng tài khoản quản trị."); return; }
    const correct = quizQuestions.filter(question => quizAnswers[question.id] === question.answer).length;
    const score = Number(((correct / quizQuestions.length) * 10).toFixed(1));
    const skip = quizQuestions.filter(question => !quizAnswers[question.id]).length;
    const wrong = quizQuestions.length - correct - skip;
    const reviewPayload: ReviewPack = {
      sourceType: "learningQuiz",
      attemptId: quizAttemptId || `learning_quiz_${Date.now()}`,
      topicId: detailTopic.id,
      lessonVersion: detailTopic.version || "Hiện hành",
      title: detailTopic.title,
      submittedAt: new Date().toISOString(),
      assignmentId: assignmentFor(detailTopic.id)?.id,
      score,
      total: quizQuestions.length,
      correct,
      wrong,
      skip,
      answers: quizQuestions.map((question, index) => {
        const chosenText = quizAnswers[question.id] || "";
        const chosen = question.options.findIndex(option => option === chosenText);
        const correctIndex = question.options.findIndex(option => option === question.answer);
        return {
        no: index + 1,
        qid: question.id,
        qtext: question.question,
        opts: question.options,
        chosen,
        chosenText,
        correctIndex,
        correctText: question.answer,
        ok: chosenText === question.answer,
        topic: question.topic || detailTopic.title,
        explain: question.explanation || ""
        };
      })
    };
    reviewService.saveReviewPack(reviewPayload);
    void onSaveReview(reviewPayload);
    setQuizSync("pending");
    void Promise.resolve(onSaveQuizAttempt({
      id: reviewPayload.attemptId,
      userId: user.id,
      quizType: "topic",
      topicId: detailTopic.id,
      startedAt: quizStartedAt || reviewPayload.submittedAt,
      submittedAt: reviewPayload.submittedAt,
      score,
      correctCount: correct,
      wrongCount: wrong,
      totalQuestions: quizQuestions.length,
      answers: Object.fromEntries(quizQuestions.map(question => {
        const selected = quizAnswers[question.id] || "";
        const index = question.options.findIndex(option => option === selected);
        return [question.id, index >= 0 ? [index] : []];
      })),
      status: "submitted",
      assignmentId: assignmentFor(detailTopic.id)?.id,
      questionIds: quizQuestions.map(question => question.id),
      lessonVersion: detailTopic.version || "Hiện hành",
      materialQuestions: quizQuestions.map(question => ({ id: question.id, options: question.options, correctIndex: question.options.findIndex(option => option === question.answer) }))
    })).then(ok => { if (ok === true) setQuizSync("confirmed"); }).finally(() => setQuizBusy(false));
    setLastLearningReview(reviewPayload);
    setQuizScore(score);
    setQuizSubmitted(true);
  };

  const topicAudienceFit = (topic: LearningTopic) =>
    classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective);
  const audienceSortedTopics = sortByAudiencePriority(topics, topicAudienceFit);

  // Filters logic
  const filteredTopics = audienceSortedTopics.filter(t => {
    const prog = getTopicProgress(t.id);
    const status = effectiveStatus(t);

    const matchesCategory = selectedCategory === "All" || t.category === selectedCategory;
    const matchesStatus = selectedStatus === "All" || 
      (selectedStatus === "not_started" && status === LearningStatus.NOT_STARTED) ||
      (selectedStatus === "in_progress" && status === LearningStatus.IN_PROGRESS) ||
      (selectedStatus === "completed" && status === LearningStatus.COMPLETED) ||
      (selectedStatus === "need_review" && status === LearningStatus.NEED_REVIEW);

    const needle = normalizeSearchText(searchQuery);
    const matchesSearch = !needle ||
      normalizeSearchText(`${t.title} ${t.description} ${t.category} ${t.tags.join(" ")}`).includes(needle);

    return matchesCategory && matchesStatus && matchesSearch;
  });

  const statusCounts = {
    All: topics.length,
    not_started: topics.filter(topic => effectiveStatus(topic) === LearningStatus.NOT_STARTED).length,
    in_progress: topics.filter(topic => effectiveStatus(topic) === LearningStatus.IN_PROGRESS).length,
    completed: topics.filter(topic => effectiveStatus(topic) === LearningStatus.COMPLETED).length,
    need_review: topics.filter(topic => effectiveStatus(topic) === LearningStatus.NEED_REVIEW).length
  };
  const continueTopic =
    audienceSortedTopics.find(topic => effectiveStatus(topic) === LearningStatus.NEED_REVIEW) ||
    audienceSortedTopics.find(topic => effectiveStatus(topic) === LearningStatus.IN_PROGRESS) ||
    audienceSortedTopics.find(topic => topic.required && effectiveStatus(topic) !== LearningStatus.COMPLETED);
  const hasActiveFilter = Boolean(searchQuery.trim()) || selectedCategory !== "All" || selectedStatus !== "All" ;
  const clearFilters = () => {
    setSearchQuery("");
    setSelectedCategory("All");
    setSelectedStatus("All");
  };

  // Chỉ hiện bộ lọc có bài học thật để tránh chọn vào kết quả trống.
  const presentCategories = new Set(topics.map(topic => topic.category));
  const categoriesList = [
    "All",
    ...Object.values(TopicCategory).filter(category => presentCategories.has(category)),
    ...[...presentCategories].filter(category => !Object.values(TopicCategory).includes(category))
  ];

  if (detailTopic) {
    const prog = getTopicProgress(detailTopic.id);
    const status = effectiveStatus(detailTopic);
    const progressPercent = status === LearningStatus.COMPLETED ? 100 : prog ? prog.progressPercent : 0;
    // Trình tự học suy ra từ yêu cầu thật của bài: bài không yêu cầu thu
    // hoạch chỉ có một bước Hoàn thành duy nhất, không trùng số thứ tự.
    const reflectionRequired = (detailTopic as any).reflectionRequired !== false;
    const stepCheck = completionCheck({ reflection: reflectionState(reflectionFor(detailTopic.id)), hasQuiz: detailHasQuiz, bestQuizScore: bestQuizScoreForTopic(detailTopic), reflectionRequired: (detailTopic as any).reflectionRequired, reflectionReviewRequired: (detailTopic as any).reflectionReviewRequired });
    const lessonCompleted = status === LearningStatus.COMPLETED;
    const detailBestQuizScore = bestQuizScoreForTopic(detailTopic);
    const detailReflectionState = reflectionState(reflectionFor(detailTopic.id));
    const hasLearningEvidence = detailBestQuizScore !== null || detailReflectionState !== "none";
    const started = lessonCompleted || status !== LearningStatus.NOT_STARTED || progressPercent > 0
      || hasLearningEvidence || assignmentFor(detailTopic.id)?.participantStatus === "in_progress";
    const quizStepDone = lessonCompleted || (detailHasQuiz ? stepCheck.quizPassed : started);
    const lessonSteps = [
      { label: "Mục tiêu", done: started },
      { label: "Tài liệu/nội dung", done: lessonCompleted || quizStepDone || hasLearningEvidence || (reflectionRequired && stepCheck.reflectionDone) },
      { label: "Tự kiểm tra", done: quizStepDone },
      ...(reflectionRequired ? [{ label: "Bài thu hoạch", done: lessonCompleted || stepCheck.reflectionDone }] : []),
      { label: "Hoàn thành", done: lessonCompleted },
    ];
    const currentStepIndex = lessonSteps.findIndex(step => !step.done);

    return (
      <AppPage variant="plain" id="learning-topic-detail-view">
        <AppContainer bleed>
          <AppStack gap="lg" className="relative">
        {/* Sticky Header with Back Button */}
        <div className="sticky top-0 bg-slate-50/95 backdrop-blur-md flex items-center justify-between py-2 border-b border-[var(--app-color-divider)] z-20">
          <button type="button"
            onClick={handleBackToList}
            className="flex min-h-11 items-center gap-1.5 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:text-[var(--app-color-brand-primary-dark)] transition cursor-pointer"
          >
            <ArrowLeft size={16} />
            <span>DANH SÁCH BÀI HỌC</span>
          </button>
          
          <button
            type="button"
            aria-label={bookmarkedIds.includes(detailTopic.id) ? "Bỏ lưu trữ bài học này" : "Lưu trữ bài học này"}
            aria-pressed={bookmarkedIds.includes(detailTopic.id)}
            onClick={() => toggleBookmark(detailTopic.id)}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border transition cursor-pointer ${
              bookmarkedIds.includes(detailTopic.id)
                ? "bg-amber-50 text-amber-500 border-amber-200"
                : "bg-white text-[var(--app-color-text-muted)] border-[var(--app-color-border)] hover:text-[var(--app-color-text-secondary)]"
            }`}
            title="Lưu trữ học tập"
          >
            <Bookmark size={14} className={bookmarkedIds.includes(detailTopic.id) ? "fill-current" : ""} />
          </button>
        </div>

        {/* Visual Topic Banner */}
        <div className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-5">
          <span className="text-xs font-bold text-[var(--app-color-brand-primary)]">
            {detailTopic.category}
          </span>
          <h1 className="mt-2 text-xl font-extrabold leading-snug text-[var(--app-color-text-primary)] lg:text-2xl">
            {stripFileNames(detailTopic.title) || detailTopic.title}
          </h1>
          {stripFileNames(detailTopic.description) && (
          <p className="mt-2 text-base leading-relaxed text-[var(--app-color-text-secondary)]">
            {stripFileNames(detailTopic.description)}
          </p>
          )}
        </div>

        {detailLoading && !(detailTopic.pdfUrl && !pdfLoading) && (
          <div className="bg-white border border-[var(--app-color-divider)] rounded-2xl p-3 text-body-s font-bold text-[var(--app-color-text-muted)]" role="status">
            Đang chuẩn bị tài liệu học tập...
          </div>
        )}
        {(recordsLoadError || persistenceLoadError) && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-body-s font-bold text-amber-900" role="alert">{recordsLoadError || persistenceLoadError}</div>
        )}
        {completionMessage && <p role="status" className="text-sm font-semibold text-emerald-700">{completionMessage}</p>}
        {detailLoadError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-body-s font-bold text-amber-900" role="alert">
            <span>{detailLoadError}</span>
            <button type="button" onClick={() => void openTopicDetail(detailTopic, false)} className="min-h-11 rounded-[9px] bg-white px-3 font-extrabold text-amber-900">Tải lại</button>
          </div>
        )}

        <ol className="flex flex-wrap gap-2 text-base font-bold" aria-label="Trình tự học">
          {lessonSteps.map((step, index) => {
            const isCurrent = index === (currentStepIndex === -1 ? lessonSteps.length - 1 : currentStepIndex);
            return (
              <li
                key={step.label}
                aria-current={isCurrent ? "step" : undefined}
                className={`rounded-full px-3 py-2 ${step.done ? "bg-emerald-50 text-emerald-800" : isCurrent ? "bg-[var(--app-color-brand-primary)] text-white" : "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-secondary)]"}`}
              >
                {step.done ? "✓ " : `${index + 1}. `}{step.label}
                <span className="sr-only">{step.done ? " (đã xong)" : isCurrent ? " (bước hiện tại)" : " (chưa tới)"}</span>
              </li>
            );
          })}
        </ol>
        <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">
          {[assignmentFor(detailTopic.id) ? (assignmentFor(detailTopic.id).required ? "Nhiệm vụ bắt buộc được giao" : "Nhiệm vụ được giao") : detailTopic.required ? "Bài bắt buộc" : "Bài tự học", `${detailTopic.estimatedMinutes} phút`, status === LearningStatus.COMPLETED ? "Đã hoàn thành" : status === LearningStatus.IN_PROGRESS ? (progressPercent > 0 ? `Đang học ${formatViPercent(progressPercent, 1)}` : "Đang học") : status === LearningStatus.NEED_REVIEW ? "Cần ôn lại" : "Chưa học", editorialStatusLabel(detailTopic.editorialStatus), detailTopic.version ? `Phiên bản ${detailTopic.version}` : "", (assignmentFor(detailTopic.id)?.effectiveDeadline || assignmentFor(detailTopic.id)?.deadline || detailTopic.deadline) ? `Hạn ${formatViDate(assignmentFor(detailTopic.id)?.effectiveDeadline || assignmentFor(detailTopic.id)?.deadline || detailTopic.deadline as string) || "Chưa ghi"}` : ""].filter(Boolean).join(" · ")}
        </p>
        {(() => {
          const assignment = assignmentFor(detailTopic.id);
          const reflection = reflectionFor(detailTopic.id);
          const rState = reflectionState(reflection);
          const check = completionCheck({ reflection: rState, hasQuiz: detailHasQuiz, bestQuizScore: bestQuizScoreForTopic(detailTopic), reflectionRequired:(detailTopic as any).reflectionRequired, reflectionReviewRequired:(detailTopic as any).reflectionReviewRequired });
          const participation = status === LearningStatus.COMPLETED ? "Đã hoàn thành"
            : assignment?.participantStatus === "overdue" ? "Tham gia: quá hạn, chưa hoàn thành"
            : status === LearningStatus.IN_PROGRESS || assignment?.participantStatus === "in_progress" || rState !== "none" || bestQuizScoreForTopic(detailTopic) !== null ? "Đang tham gia học"
            : "Chưa bắt đầu";
          return (
            <section className="rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4 text-base" aria-label="Nhiệm vụ và điều kiện hoàn thành">
              <h2 className="font-extrabold !text-[17px] !leading-[1.42]">Nhiệm vụ của bài học</h2>
              <p className="mt-1 text-[var(--app-color-text-secondary)]">
                {assignment?.remediation ? "Ôn tập củng cố theo kết quả trước. " : ""}
                Đọc tài liệu{(detailTopic as any).reflectionRequired === false ? "" : ", nộp bài thu hoạch/củng cố"}{detailHasQuiz ? " và đạt bài tự kiểm tra từ 6/10" : ""} để hoàn thành.
                Mở bài, đăng nhập hoặc thời gian học không tự tính hoàn thành.
              </p>
              <ul className="mt-2 space-y-1 font-semibold">
                <li>{participation}</li>
                {(detailTopic as any).reflectionRequired !== false && <li>{check.reflectionDone ? "✓" : "○"} Bài thu hoạch: {REFLECTION_LABELS[rState]}</li>}
                {detailHasQuiz && <li>{check.quizPassed ? "✓" : "○"} Tự kiểm tra: {bestQuizScoreForTopic(detailTopic) === null ? (recordsLoadError || persistenceLoadError ? "chưa tải được kết quả" : "chưa làm") : `điểm cao nhất ${bestQuizScoreForTopic(detailTopic)}/10`}</li>}
              </ul>
              {reflection?.payload?.reviewNote && (
                <p className="mt-2 rounded-[8px] bg-amber-50 p-3"><strong>Nhận xét của cán bộ:</strong> {reflection.payload.reviewNote}</p>
              )}
              {Array.isArray(reflection?.payload?.history) && reflection.payload.history.length > 0 && (
                <p className="mt-2 text-[var(--app-color-text-muted)]">Lịch sử nộp: {reflection.payload.history.map((h: any) => `${h.action === "resubmitted" ? "Nộp lại" : "Đã nộp"} ${h.at ? formatViDateTime(h.at, "") : ""}`).join(" · ")}</p>
              )}
            </section>
          );
        })()}

        {/* Primary reading resource doc */}
        <div className="pixel-surface space-y-4 p-4">
          <div className="flex items-center gap-1 text-[var(--app-color-brand-primary)] font-extrabold text-xs border-b pb-2">
            <FileText size={14} />
            <span>Tài liệu học tập</span>
          </div>

          <section className="rounded-[10px] bg-[var(--app-color-surface-soft)] px-3 py-3" aria-labelledby="lesson-objective-title">
            <h3 id="lesson-objective-title" className="text-sm font-bold">Mục tiêu học tập</h3>
            <ul className="mt-1.5 list-disc space-y-1.5 pl-5 text-base leading-relaxed text-[var(--app-color-text-secondary)]">
              {learningObjectiveItems(detailTopic.objective, {
                title: detailTopic.title,
                category: detailTopic.category,
                description: detailTopic.description
              }).map(item => <li key={item}>{item}</li>)}
            </ul>
          </section>

          <section className="rounded-[10px] bg-[var(--app-color-surface-soft)] px-3 py-3" aria-labelledby="lesson-core-title">
            <h3 id="lesson-core-title" className="text-sm font-bold">Nội dung cốt lõi</h3>
            <p className="mt-1 whitespace-pre-line text-base leading-relaxed text-[var(--app-color-text-secondary)]">
              {cleanLessonSummary(detailSummary) || (summaryLoading
                ? "Đang tải tóm tắt nội dung cốt lõi; đồng chí có thể đọc tài liệu học tập bên dưới trước."
                : "Đồng chí đọc tài liệu học tập bên dưới và ghi lại những ý chính cần nắm vững.")}
            </p>
          </section>

          <section className="rounded-[10px] border border-[var(--app-color-border)] px-3 py-3" aria-labelledby="lesson-practice-title">
            <h3 id="lesson-practice-title" className="text-sm font-bold">Liên hệ thực tiễn</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-base leading-relaxed text-[var(--app-color-text-secondary)]">
              <li>Nội dung này đặt ra yêu cầu gì đối với nhiệm vụ của đồng chí tại địa phương?</li>
              <li>Trong thực tiễn công tác, đồng chí cần vận dụng nội dung đã học vào việc gì?</li>
              <li>Điểm nào còn chưa rõ để trao đổi với cán bộ phụ trách trong buổi học tập, sinh hoạt?</li>
            </ul>
            {detailTopic.situation && <p className="mt-3 rounded-[8px] bg-[var(--app-color-surface-soft)] p-3 text-base leading-relaxed"><strong>Tình huống:</strong> {detailTopic.situation}</p>}
            {(detailTopic.discussionQuestions || []).length > 0 && (
              <ul className="mt-3 list-disc space-y-1 pl-5 text-base leading-relaxed text-[var(--app-color-text-secondary)]">
                {detailTopic.discussionQuestions?.map(question => <li key={question}>{question}</li>)}
              </ul>
            )}
            <div className="mt-4 space-y-3" hidden={(detailTopic as any).reflectionRequired === false}>
              <div>
                <label htmlFor="lesson-reflection-response" className="block text-base font-bold">Nhận thức và cách xử lý tình huống</label>
                <textarea id="lesson-reflection-response" rows={4} value={reflectionResponse} disabled={reflectionState(reflectionFor(detailTopic.id)) === "reviewed"} onChange={event => setReflectionResponse(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] px-3 py-2 text-base outline-none focus:border-[var(--app-color-brand-primary)]" />
              </div>
              <div>
                <label htmlFor="lesson-reflection-commitment" className="block text-base font-bold">Liên hệ trách nhiệm và cam kết hành động</label>
                <textarea id="lesson-reflection-commitment" rows={3} value={reflectionCommitment} disabled={reflectionState(reflectionFor(detailTopic.id)) === "reviewed"} onChange={event => setReflectionCommitment(event.target.value)} className="mt-1 min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] px-3 py-2 text-base outline-none focus:border-[var(--app-color-brand-primary)]" />
              </div>
              <button type="button" onClick={saveReflection} disabled={reflectionBusy || reflectionState(reflectionFor(detailTopic.id)) === "reviewed" || !reflectionResponse.trim() || !reflectionCommitment.trim()} className="min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 text-sm font-bold text-white disabled:opacity-50">{reflectionBusy ? "Đang nộp…" : reflectionState(reflectionFor(detailTopic.id)) === "reviewed" ? "Bài thu hoạch đã được duyệt" : reflectionState(reflectionFor(detailTopic.id)) === "returned" ? "Bổ sung và nộp lại" : reflectionState(reflectionFor(detailTopic.id)) === "submitted" ? "Cập nhật bài đã nộp" : "Nộp bài thu hoạch"}</button>
              {reflectionMessage && <p role="status" className="text-sm font-semibold text-emerald-700">{reflectionMessage}</p>}
            </div>
          </section>

          <div className="prose max-w-none text-base leading-relaxed text-[var(--app-color-text-secondary)] whitespace-pre-line space-y-3" id="document-content-text">
            {cleanLessonSummary(detailTopic.content || "")
              .split("\n")
              .filter(line => !/https?:\/\//i.test(line) && !/google drive/i.test(line))
              .join("\n")
              .trim()}
          </div>

          {detailSections.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-caption font-extrabold uppercase tracking-wider text-[var(--app-color-text-muted)] !text-[13px] !leading-[19px]">Mục nội dung từ tài liệu</h3>
              {detailSections.map((section, index) => (
                <div key={section.id || index} className="p-3 rounded-xl bg-slate-50 border border-[var(--app-color-divider)] text-base text-[var(--app-color-text-secondary)]">
                  <p className="font-extrabold text-[var(--app-color-text-primary)]">{stripFileNames(section.title) || `Mục ${index + 1}`}</p>
                  {cleanLessonSummary(section.content) && <p className="mt-1 whitespace-pre-line leading-relaxed">{cleanLessonSummary(section.content)}</p>}
                </div>
              ))}
            </div>
          )}

          {detailTopic.pdfUrl && (
            <div className="relative mt-4 min-h-[420px] overflow-hidden rounded-2xl border border-[var(--app-color-border)] bg-slate-50" aria-busy={pdfLoading}>
              {pdfLoading && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--app-color-surface)]/95 p-6 text-center" role="status">
                  <span className="h-10 w-10 animate-spin rounded-full border-4 border-[var(--app-color-border)] border-t-[var(--app-color-brand-primary)]" aria-hidden="true" />
                  <p className="text-xs font-extrabold text-[var(--app-color-text-primary)]">Đang tải tài liệu PDF...</p>
                  <p className="max-w-sm text-[11px] font-semibold leading-relaxed text-[var(--app-color-text-muted)]">Nếu tài liệu tải chậm, đồng chí chờ thêm hoặc mở tài liệu học tập ở phần tham khảo.</p>
                </div>
              )}
              <iframe
                key={`${detailTopic.id}-${detailTopic.pdfUrl}`}
                title={detailTopic.title}
                src={detailTopic.pdfUrl}
                className="w-full min-h-[420px] bg-white"
                allow="autoplay"
                onLoad={() => setPdfLoading(false)}
                onError={() => setPdfLoading(false)}
              />
            </div>
          )}

          {detailTopic.lessonFile?.fileId && (
            <section className="mt-4 rounded-2xl border bg-slate-50 p-4" aria-label="Tài liệu bài giảng">
              <strong>Tài liệu bài giảng</strong>
              <p className="mt-1 text-sm">{detailTopic.lessonFile.fileName} · {formatFileSize(detailTopic.lessonFile.fileSize)}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="min-h-11 rounded-xl bg-[var(--app-color-brand-primary)] px-4 text-sm font-extrabold text-white" onClick={async () => { try { await lessonFileService.open(detailTopic.lessonFile!.fileId, detailTopic.lessonFile!.fileName); } catch (e:any) { alert(e.message || "Không mở được tài liệu."); } }}>Mở tài liệu</button>
                <button type="button" className="min-h-11 rounded-xl border bg-white px-4 text-sm font-extrabold" onClick={async () => { try { await lessonFileService.save(detailTopic.lessonFile!.fileId, detailTopic.lessonFile!.fileName); } catch (e:any) { alert(e.message || "Không tải được tài liệu."); } }}>Tải tài liệu</button>
              </div>
              <p className="mt-2 text-sm">Mở hoặc tải file chưa xác nhận hoàn thành; đồng chí vẫn thực hiện câu hỏi củng cố/bài thu hoạch theo yêu cầu.</p>
            </section>
          )}
          {/* References Section inside the same card */}
          {detailTopic.references && detailTopic.references.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[var(--app-color-divider)]">
              <h3 className="text-caption font-bold text-[var(--app-color-text-muted)] uppercase tracking-wider mb-1.5 !text-[13px] !leading-[19px]">Tài liệu tham khảo đối chiếu:</h3>
              <div className="flex flex-wrap gap-2">
                {detailTopic.references.map((ref, idx) => {
                  const isUrl = /^https?:\/\//i.test(ref);
                  if (isUrl) {
                    return (
                      <a
                        key={idx}
                        href={ref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-xs font-extrabold text-red-800 hover:bg-red-100"
                      >
                        <ExternalLink size={13} />
                        Mở tài liệu học tập{detailTopic.references.length > 1 ? ` ${idx + 1}` : ""}
                      </a>
                    );
                  }
                  const label = cleanReference(ref);
                  return label ? (
                    <span key={idx} className="inline-flex min-h-11 items-center rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-[var(--app-color-text-secondary)]">
                      {label}
                    </span>
                  ) : null;
                })}
              </div>
            </div>
          )}
        </div>

        {detailHasQuiz && (
          <div className="pixel-surface space-y-3 p-4" id="material-quiz-panel">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--app-color-divider)] pb-2">
              <div className="flex items-center gap-1 text-[var(--app-color-brand-primary)] font-extrabold text-xs">
                <Award size={14} />
                <span>Tự kiểm tra sau bài học</span>
              </div>
              <button
                type="button"
                onClick={startMaterialQuiz}
                disabled={quizLoading}
                className="min-h-11 py-2 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-caption rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              >
                <PlayCircle size={13} />
                <span>{quizLoading ? "Đang chuẩn bị câu hỏi..." : quizQuestions.length ? "Làm lại bài ôn tập" : "Bắt đầu ôn tập"}</span>
              </button>
            </div>

            {quizError && <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-body-s text-amber-900 font-bold">{quizError}</div>}

            {quizQuestions.length > 0 && (
              <div className="space-y-3">
                {quizQuestions.map((question, index) => (
                  <div key={question.id} className="p-3 rounded-2xl border border-[var(--app-color-divider)] bg-slate-50 space-y-2 text-base">
                    <p className="font-extrabold text-[var(--app-color-text-primary)]">Câu {index + 1}. {question.question}</p>
                    <div className="space-y-1.5">
                      {question.options.map(option => {
                        const selected = quizAnswers[question.id] === option;
                        const correctAfterSubmit = quizSubmitted && option === question.answer;
                        const wrongAfterSubmit = quizSubmitted && selected && option !== question.answer;
                        return (
                          <label
                            key={option}
                            className={`flex items-start gap-2 rounded-xl border p-2.5 cursor-pointer ${
                              correctAfterSubmit ? "bg-green-50 border-green-300 text-green-900" :
                              wrongAfterSubmit ? "bg-red-50 border-red-200 text-red-900" :
                              selected ? "bg-blue-50 border-blue-300 text-blue-950" : "bg-white border-[var(--app-color-border)] text-[var(--app-color-text-secondary)]"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`material-quiz-${question.id}`}
                              checked={selected}
                              disabled={quizSubmitted}
                              onChange={() => setQuizAnswers(previous => ({ ...previous, [question.id]: option }))}
                              className="mt-0.5"
                            />
                            <span>{option}</span>
                          </label>
                        );
                      })}
                    </div>
                    {quizSubmitted && (
                      <div className="text-base text-[var(--app-color-text-secondary)]">
                        <p className="font-bold">Đáp án đúng: {question.answer}</p>
                        {question.explanation && <p className="mt-1">Giải thích: {question.explanation}</p>}
                      </div>
                    )}
                  </div>
                ))}

                {!quizSubmitted ? (
                  <button
                    type="button"
                    onClick={submitMaterialQuiz}
                    disabled={quizBusy}
                    className="w-full py-3 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white font-extrabold text-xs rounded-xl disabled:opacity-60"
                  >
                    {quizBusy ? "Đang nộp…" : "Nộp bài ôn tập"}
                  </button>
                ) : (
                  <div className="bg-green-50 border border-green-200 rounded-2xl p-3 text-center text-green-900 text-base font-bold">
                    Kết quả: {quizScore}/10. {quizSync === "confirmed" ? "Đã ghi nhận trên máy chủ." : "Chờ đồng bộ — điểm này chưa tính vào tiến độ/báo cáo cho đến khi máy chủ xác nhận; bài làm đã được giữ."}
                    {quizSync !== "confirmed" && <button type="button" disabled={quizBusy} onClick={submitMaterialQuiz} className="mt-2 w-full py-2 bg-white border border-green-200 rounded-xl text-green-900 font-extrabold disabled:opacity-60">{quizBusy ? "Đang gửi lại…" : "Gửi lại cùng lượt làm"}</button>}
                    <button type="button" onClick={() => onNavigate("ranking", lastLearningReview)} className="mt-2 w-full py-2 bg-white border border-green-200 rounded-xl text-green-900 font-extrabold">
                      Xem lại và giải thích
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {!detailHasQuiz && (
          <section className="pixel-surface space-y-2 p-4" aria-labelledby="lesson-self-check-title">
            <h3 id="lesson-self-check-title" className="text-sm font-bold">Tự kiểm tra sau bài học</h3>
            <p className="text-sm leading-relaxed text-[var(--app-color-text-muted)]">
              Bài học này chưa có câu hỏi tự kiểm tra. Đồng chí đối chiếu mục tiêu học tập, ghi lại ý chính và nội dung cần trao đổi thêm.
            </p>
          </section>
        )}

        {/* Bottom Interactive Learning Panel */}
        <div className="sticky bottom-2 z-20 flex flex-col gap-3 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4 shadow-[0_8px_24px_rgba(16,35,63,0.12)] md:flex-row md:items-center md:justify-between">
          <p className="text-base font-bold text-[var(--app-color-text-primary)]">Hoàn thành bài học</p>
          
          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button"
              onClick={() => onNavigate("aitutor", detailTopic)}
              className="min-h-11 py-2 px-4 bg-white hover:bg-slate-100 text-[var(--app-color-text-secondary)] font-bold text-xs rounded-xl transition border border-[var(--app-color-border)] flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare size={14} className="text-[var(--app-color-brand-primary)]" />
              <span>Hỏi AI</span>
            </button>

            {detailHasQuiz && (
              <button type="button"
                onClick={startMaterialQuiz}
                className="min-h-11 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              >
                <Award size={14} />
                <span>Ôn tập</span>
              </button>
            )}

            {status !== LearningStatus.COMPLETED && (
              <button type="button"
                onClick={() => handleCompleteTopic(detailTopic)}
                className="min-h-11 py-2 px-4 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white font-bold text-xs rounded-xl transition shadow flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle size={14} />
                <span>Xác nhận hoàn thành</span>
              </button>
            )}
          </div>
        </div>

        {/* MD3-style Quiz Requirement Warning Overlay Modal */}
        {showQuizWarning && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm motion-dialog-backdrop flex items-center justify-center p-4 z-50 motion-fade-in" id="quiz-requirement-modal">
            <div className="app-overlay w-full max-w-xs space-y-4 p-6 text-center">
              <div className="mx-auto w-12 h-12 bg-amber-50 text-amber-600 rounded-full flex items-center justify-center">
                <Award size={24} className="motion-status-change" />
              </div>
              <div className="space-y-1">
                <h3 className="font-extrabold text-[var(--app-color-text-primary)] text-base uppercase">Chưa đủ điều kiện hoàn thành</h3>
                <p className="text-base text-[var(--app-color-text-muted)] leading-relaxed font-semibold">
                  Đồng chí cần: {completionMissing.join("; ") || "nộp bài thu hoạch và đạt bài tự kiểm tra"}. Hoàn thành được ghi nhận theo minh chứng trên máy chủ, không theo việc mở bài hay thời gian học.
                </p>
              </div>
              <div className="flex flex-col gap-1.5 pt-2">
                <button type="button"
                  onClick={() => {
                    setShowQuizWarning(false);
                    void startMaterialQuiz();
                  }}
                  className="w-full py-3 bg-[var(--app-color-brand-primary)] text-white font-extrabold text-caption uppercase rounded-xl transition cursor-pointer hover:bg-[var(--app-color-brand-primary-dark)] active:scale-95 min-h-[44px]"
                >
                  Làm bài ôn tập ngay
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuizWarning(false)}
                  className="w-full py-2.5 bg-slate-100 text-[var(--app-color-text-secondary)] font-bold text-caption uppercase rounded-xl transition cursor-pointer hover:bg-slate-200 min-h-11"
                >
                  Quay lại đọc tiếp
                </button>
              </div>
            </div>
          </div>
        )}
          </AppStack>
        </AppContainer>
      </AppPage>
    );
  }

  return (
    <AppPage variant="plain" id="learning-center-tab-content">
      <AppContainer bleed>
        <AppStack gap="xl">
      {learningFallback && (
        <div className="bg-amber-50 rounded-2xl p-2.5 text-body-s font-bold text-amber-900">
          Không thể cập nhật nội dung mới. Đang hiển thị nội dung đã lưu.
        </div>
      )}

      <header className="pt-1">
        <h2 id="learning-overview-title" className="text-2xl font-bold text-[var(--app-color-text-primary)]">Học tập</h2>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Tiến độ bài bắt buộc: {topicsDisplay.mode === "loading" || topicsDisplay.mode === "updating" ? "đang cập nhật…" : topicsDisplay.mode === "error" || topicsDisplay.mode === "stale" ? "chưa xác nhận (chưa tải được đầy đủ)" : (() => { const p = requiredTopicProgress(topics, new Map(topics.map(t => [t.id, { status: effectiveStatus(t) }]))); return p.total ? `${p.done}/${p.total} · ${formatPercentVi(p.percent ?? 0)}` : "Chưa có bài bắt buộc"; })()}</p>
        {topicsDisplay.notice && <p role="status" className="mt-1 text-sm font-semibold text-[var(--app-color-text-secondary)]">{topicsDisplay.notice}</p>}
      </header>
      {continueTopic && (
        <section className="pixel-surface flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between lg:p-5" aria-label="Tiếp tục học">
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--app-color-brand-primary)]">Tiếp tục học</p>
            <p className="mt-1 text-base font-extrabold leading-snug text-[var(--app-color-text-primary)]">{stripFileNames(continueTopic.title) || continueTopic.title}</p>
            <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">{continueTopic.estimatedMinutes} phút</p>
          </div>
          <button type="button" onClick={() => handleStartTopic(continueTopic)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 text-sm font-bold text-white hover:bg-[var(--app-color-brand-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]">
            Mở bài <ChevronRight size={15} />
          </button>
        </section>
      )}

      {/* Search and Category Filters */}
      <div className="pixel-surface space-y-2 p-3">
        {/* Search Input */}
        <div className="relative">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-[var(--app-color-text-muted)]">
            <Search size={16} />
          </span>
          <input
            type="search"
            aria-label="Tìm kiếm bài học"
            placeholder="Tìm bài học"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="min-h-11 w-full py-2.5 pl-9.5 pr-4 text-[15px] bg-slate-50 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-800 focus:bg-white transition"
          />
        </div>

        {/* Category horizontal scroll */}
        <div className="space-y-1.5">
          <div className="app-chip-scroll flex gap-1.5 overflow-x-auto pb-1 scrollbar-none -mx-2 px-2">
            {categoriesList.map(cat => (
              <button
                key={cat}
                type="button"
                aria-pressed={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-body-s font-bold rounded-full whitespace-nowrap shrink-0 transition cursor-pointer min-h-11 ${
                  selectedCategory === cat
                    ? "bg-[var(--app-color-brand-primary)] text-white"
                    : "bg-slate-50 text-[var(--app-color-text-secondary)] hover:bg-slate-100"
                }`}
              >
                {cat === "All" ? "Tất cả" : cat}
              </button>
            ))}
          </div>
        </div>

        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold text-[var(--app-color-text-secondary)]">Lọc theo trạng thái</summary>
          <div className="app-chip-scroll flex gap-1 overflow-x-auto scrollbar-none">
            {[
              { id: "All", name: "Tất cả" },
              { id: "not_started", name: "Chưa học" },
              { id: "in_progress", name: "Đang học" },
              { id: "completed", name: "Đã học" },
              { id: "need_review", name: "Cần ôn tập" }
            ].map(st => (
              <button
                key={st.id}
                type="button"
                aria-pressed={selectedStatus === st.id}
                onClick={() => setSelectedStatus(st.id)}
                className={`px-3 py-1 rounded-full font-bold transition cursor-pointer shrink-0 min-h-11 ${
                  selectedStatus === st.id
                    ? "bg-slate-800 text-white"
                    : "bg-slate-50 text-[var(--app-color-text-secondary)] hover:bg-slate-100"
                }`}
              >
                {st.name}
              </button>
            ))}
          </div>
        </details>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1" role="status" aria-live="polite">
        <p className="text-sm font-semibold text-[var(--app-color-text-secondary)]">{topicsDisplay.showCounts ? `${filteredTopics.length} bài học` : topicsDisplay.countLabel}</p>
        {hasActiveFilter && <button type="button" onClick={clearFilters} className="min-h-11 px-2 text-xs font-extrabold text-[var(--app-color-brand-primary)] hover:underline">Xóa tìm kiếm và bộ lọc</button>}
      </div>

      {(() => {
        const renderTopicCard = (topic: LearningTopic) => {
          const prog = getTopicProgress(topic.id);
          const status = effectiveStatus(topic);
          const progressPercent = status === LearningStatus.COMPLETED ? 100 : prog ? prog.progressPercent : 0;
          const isBookmarked = bookmarkedIds.includes(topic.id);
          const actionLabel =
            status === LearningStatus.COMPLETED ? "Xem lại bài học" :
            status === LearningStatus.IN_PROGRESS ? "Tiếp tục học" :
            status === LearningStatus.NEED_REVIEW ? "Ôn lại bài" :
            "Mở bài học";
          const assignment = assignmentFor(topic.id);
          const rState = reflectionState(reflectionFor(topic.id));
          return (
            <div key={topic.id} className="space-y-1">
            <LearningCard
              title={stripFileNames(topic.title) || topic.title}
              description={stripFileNames(topic.description)}
              category={topic.category}
              required={topic.required}
              estimatedMinutes={topic.estimatedMinutes}
              difficulty={topic.difficulty}
              statusLabel={status === LearningStatus.COMPLETED ? "Đã hoàn thành" : status === LearningStatus.IN_PROGRESS ? "Đang học" : status === LearningStatus.NEED_REVIEW ? "Cần ôn lại" : "Chưa học"}
              progressPercent={progressPercent}
              hasQuiz={topic.tags?.some(tag => tag.toLocaleLowerCase("vi").includes("câu hỏi"))}
              pdfAvailable={Boolean(topic.pdfUrl)}
              actionLabel={actionLabel}
              onOpen={() => handleStartTopic(topic)}
              showBookmark
              bookmarked={isBookmarked}
              bookmarkAriaLabel={isBookmarked ? `Bỏ lưu ${topic.title}` : `Lưu ${topic.title}`}
              onToggleBookmark={() => toggleBookmark(topic.id)}
            />
            <p className="px-1 text-[13px] font-semibold text-[var(--app-color-text-muted)]">
              {[assignment ? (assignment.remediation ? "Ôn tập củng cố được giao" : assignment.required ? "Được giao · Bắt buộc" : "Được giao") : topic.required ? "Bắt buộc" : "Tự học",
                (assignment?.effectiveDeadline || assignment?.deadline || topic.deadline) ? `Hạn ${formatViDate(assignment?.effectiveDeadline || assignment?.deadline || topic.deadline as string) || "Chưa ghi"}` : "",
                topic.version ? `Phiên bản ${topic.version}` : "",
                rState !== "none" ? REFLECTION_LABELS[rState] : ""].filter(Boolean).join(" · ")}
            </p>
            </div>
          );
        };
        const primaryTopics = filteredTopics.filter(topic => topicAudienceFit(topic) !== "regular_reference");
        const referenceTopics = filteredTopics.filter(topic => topicAudienceFit(topic) === "regular_reference");
        return (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" id="learning-topics-list-grid">
              {primaryTopics.length > 0 ? primaryTopics.map(renderTopicCard) : topicsDisplay.mode === "loading" ? (
                <div className="space-y-3 py-4" id="learning-loading-state" role="status" aria-busy="true" aria-label="Đang tải danh sách bài học">
                  <Skeleton variant="card" /><Skeleton variant="card" /><Skeleton variant="card" />
                </div>
              ) : topicsDisplay.mode === "error" ? (
                <div className="app-surface-soft flex flex-col items-center gap-2 py-8 text-center text-[var(--app-color-text-muted)]" id="learning-load-error-state" role="alert">
                  <BookOpen size={32} className="text-[var(--app-color-text-muted)]" />
                  <p className="text-xs font-bold text-[var(--app-color-text-secondary)]">Chưa tải được danh sách bài học</p>
                  <p className="text-caption max-w-xs text-[var(--app-color-text-muted)] px-4">Đồng chí bấm “Thử lại phần chưa tải” ở thông báo phía trên hoặc tải lại trang khi có mạng.</p>
                </div>
              ) : (
                <div className="app-surface-soft flex flex-col items-center gap-2 py-8 text-center text-[var(--app-color-text-muted)]" id="learning-empty-state">
                  <BookOpen size={32} className="text-[var(--app-color-text-muted)]" />
                  <p className="text-xs font-bold text-[var(--app-color-text-secondary)]">{topics.length ? "Chưa có bài học phù hợp với bộ lọc" : "Chưa có bài học đã phát hành"}</p>
                  <p className="text-caption max-w-xs text-[var(--app-color-text-muted)] px-4">{topics.length ? "Đồng chí thử thay đổi từ khóa hoặc bộ lọc; các bài học khác nằm ở mục Xem thêm." : "Khi bài giảng được phát hành, nội dung sẽ hiển thị tại đây."}</p>
                  {hasActiveFilter && <button type="button" onClick={clearFilters} className="mt-2 min-h-11 rounded-[10px] bg-[var(--app-color-brand-primary)] px-4 text-xs font-extrabold text-white">Xóa bộ lọc</button>}
                </div>
              )}
            </div>
            {referenceTopics.length > 0 && (
              <details className="group rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)]">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
                  Xem thêm bài học khác ({referenceTopics.length} bài)
                  <ChevronRight size={18} className="transition group-open:rotate-90" aria-hidden="true" />
                </summary>
                <div className="border-t border-[var(--app-color-divider)] p-3">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{referenceTopics.map(renderTopicCard)}</div>
                </div>
              </details>
            )}
          </>
        );
      })()}
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
