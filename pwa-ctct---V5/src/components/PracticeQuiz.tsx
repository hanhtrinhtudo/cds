import React, { useState, useEffect } from "react";
import { User, LearningTopic, LearningAssignment, Question, QuestionType, QuizAttempt } from "../types";
import { Award, CheckCircle, XCircle, HelpCircle, MessageSquare, ChevronRight } from "lucide-react";
import { reviewService, ReviewPack } from "../services/reviewService";
import { learningService } from "../services/learningService";
import { quizService } from "../services/quizService";
import { educationQualityService } from "../services/educationQualityService";
import {
  comparableProgress, confirmedExplanation, explanationOrExplicitNone, keyKnowledgeOfTopic,
  remediationAssignmentsForLearner, remediationBasis, spacedSchedule, spacedStageLabel,
  summarizePracticeResult, PreviousPracticeAttempt, SpacedReviewRecordLike
} from "../utils/learnerReview";
import {
  buildWeakPracticeQuestions,
  dedupePracticeQuestions,
  isMaterialTopicId,
  isValidPracticeQuestion,
  mapMaterialQuizQuestions,
  selectRandomPracticeQuestions
} from "../utils/practiceQuiz";
import {
  cleanExplanation,
  cleanReference,
  formatOptionText,
  formatPercentVi,
  formatQuestionText,
  formatViDateTime,
  formatViNumber,
  progressPercent,
  stripLeadingQuestionNumber
} from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";
import { learnerVisibleScenarios } from "../utils/cdsV2";

interface PracticeQuizProps {
  user: User;
  topics: LearningTopic[];
  allQuestions: Question[];
  activeTopicArg: any;
  onClearTopicArg: () => void;
  onSaveQuizAttempt: (attempt: QuizAttempt) => Promise<boolean> | void;
  onSaveReview: (review: ReviewPack) => Promise<boolean> | void;
  onNavigate: (tab: string, arg?: any) => void;
}

export default function PracticeQuiz({
  user,
  topics,
  allQuestions,
  activeTopicArg,
  onClearTopicArg,
  onSaveQuizAttempt,
  onSaveReview,
  onNavigate
}: PracticeQuizProps) {
  // Bài đã phát hành vào danh sách ôn tập; khử trùng cũ/mới, bỏ bài soạn thảo.
  topics = topics.filter((topic, index) =>
    topic.editorialStatus === "published" &&
    topics.findIndex(item => item.id === topic.id && String((item as any).version || "") === String((topic as any).version || "")) === index);
  allQuestions = dedupePracticeQuestions(allQuestions);
  const topicAudienceFit = (topic?: LearningTopic) =>
    classifyAudienceFit(topic?.title, topic?.description, topic?.category, topic?.tags, topic?.objective, topic?.content);
  const questionAudienceFit = (question: Question) => {
    const topic = topics.find(item => item.id === question.topicId);
    return classifyAudienceFit(question.questionText, question.explanation, question.tags, question.reference, topic?.title, topic?.tags);
  };
  const audienceSortedTopics = sortByAudiencePriority(topics, topicAudienceFit);
  const audienceSortedQuestions = sortByAudiencePriority(allQuestions, questionAudienceFit);
  // Câu backend bị ẩn đáp án đúng cho tới khi kiểm tra (máy chủ chấm từng câu);
  // câu tài liệu/legacy có đáp án tại thiết bị. Cả hai đều luyện được.
  const isServable = (question: Question) => isValidPracticeQuestion(question);
  const servableCountByTopic = new Map<string, number>();
  for (const question of audienceSortedQuestions) {
    if (isServable(question)) servableCountByTopic.set(question.topicId, (servableCountByTopic.get(question.topicId) || 0) + 1);
  }
  const topicQuestionCount = (topicId: string) => servableCountByTopic.get(topicId) || 0;
  // Mặc định chọn chuyên đề thật sự có câu hỏi dùng được (ưu tiên câu đã có
  // sẵn, sau đó chuyên đề tài liệu tải câu khi bắt đầu), không mặc định vào
  // chuyên đề trống khiến nút bắt đầu bị khóa ngay khi mở trang.
  const firstTopicWithQuestions =
    audienceSortedTopics.find(topic => topicQuestionCount(topic.id) > 0) ||
    audienceSortedTopics.find(topic => isMaterialTopicId(topic.id)) ||
    audienceSortedTopics[0];
  const explicitTopicId = typeof activeTopicArg === "string" ? activeTopicArg : activeTopicArg?.topicId || activeTopicArg?.id;

  // Config state
  const [quizMode, setQuizMode] = useState<"setup" | "running" | "ended">("setup");
  const [quizType, setQuizType] = useState<"topic" | "random" | "weak" | "spaced" | "scenario" | "remediation">("topic");
  const [selectedTopicId, setSelectedTopicId] = useState<string>(explicitTopicId || firstTopicWithQuestions?.id || "");
  const [topicManuallyChosen, setTopicManuallyChosen] = useState(false);
  
  // Running state
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([]); // chosen options for current question
  const [checkedAnswer, setCheckedAnswer] = useState(false); // has checked current question?
  const [quizScore, setQuizScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [answersHistory, setAnswersHistory] = useState<{ [qId: string]: number[] }>({});
  const [lastReviewPack, setLastReviewPack] = useState<ReviewPack | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const [sourceLabel, setSourceLabel] = useState("");
  const [runningTopicId, setRunningTopicId] = useState("");
  const [revealed, setRevealed] = useState<Record<string, { correctAnswers: number[]; explanation?: string; reference?: string; lessonTitle?: string }>>({});
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const [runningAssignmentId, setRunningAssignmentId] = useState("");
  const [previousAttempts, setPreviousAttempts] = useState<PreviousPracticeAttempt[]>([]);
  const [qualityRecords, setQualityRecords] = useState<SpacedReviewRecordLike[]>([]);
  const [recordsError, setRecordsError] = useState("");
  const [assignments, setAssignments] = useState<LearningAssignment[]>([]);
  const [assignmentsError, setAssignmentsError] = useState("");
  const [spacedFeedback, setSpacedFeedback] = useState<Record<string, string>>({});
  const [lastSpacedFeedback, setLastSpacedFeedback] = useState("");
  const [spacedBusy, setSpacedBusy] = useState("");
  const [endedSummary, setEndedSummary] = useState<ReturnType<typeof summarizePracticeResult> | null>(null);
  // BUG04: result is pending until the server confirms the attempt.
  const [attemptSync, setAttemptSync] = useState<"pending" | "confirmed">("pending");
  const [attemptId, setAttemptId] = useState("");
  const [attemptStartedAt, setAttemptStartedAt] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [pendingAttempt, setPendingAttempt] = useState<QuizAttempt | null>(null);
  const [historyError, setHistoryError] = useState("");

  // Câu chưa đúng từ lịch sử đã đồng bộ máy chủ (cache chỉ là bản tạm).
  const weakQuestions = buildWeakPracticeQuestions(reviewService.getReviewHistory(), audienceSortedQuestions, 10);
  const materialTopics = audienceSortedTopics.filter(topic => isMaterialTopicId(topic.id));
  const schedule = spacedSchedule(qualityRecords, user.id);
  const publishedScenarios = learnerVisibleScenarios(qualityRecords as any[]);
  const remediationTasks = remediationAssignmentsForLearner(assignments, user.id);
  const scenarioQuestions = audienceSortedQuestions.filter(question => question.type === QuestionType.SCENARIO && question.bankStatus === "published" && isServable(question));

  // Lịch ôn ngắt quãng, tình huống đã phát hành và nhiệm vụ khắc phục đều lấy
  // từ máy chủ nên đồng bộ giữa các thiết bị; lỗi tải báo rõ, không giả trống.
  const loadLearnerReviewData = async () => {
    const [recordsResult, assignmentsResult, historyResult] = await Promise.allSettled([
      educationQualityService.loadRemoteRecords(),
      learningService.getMyAssignments(),
      quizService.getQuizHistory()
    ]);
    if (recordsResult.status === "fulfilled") { setQualityRecords(recordsResult.value as SpacedReviewRecordLike[]); setRecordsError(""); }
    else setRecordsError("Chưa tải được lịch ôn ngắt quãng/tình huống từ máy chủ. Đây là lỗi tải, không phải chưa có lịch ôn.");
    if (assignmentsResult.status === "fulfilled") { setAssignments(assignmentsResult.value); setAssignmentsError(""); }
    else setAssignmentsError("Chưa tải được nhiệm vụ khắc phục được giao từ máy chủ. Đây là lỗi tải, không phải chưa có nhiệm vụ.");
    if (historyResult.status === "fulfilled") { setPreviousAttempts(historyResult.value); setHistoryError(""); }
    else setHistoryError("Chưa tải được lịch sử luyện tập từ máy chủ; chưa kết luận đồng chí chưa có câu sai.");
  };
  useEffect(() => { void loadLearnerReviewData(); }, [user.id]);

  // Pool ngẫu nhiên khi bộ câu hỏi hiện có trống: tải câu ôn tập của một số
  // tài liệu thật (giới hạn số tài liệu để không chờ lâu), ghi rõ nguồn.
  const loadMaterialPool = async (): Promise<{ pool: Question[]; source: string }> => {
    const candidates = materialTopics.slice(0, 6);
    const settled = await Promise.allSettled(
      candidates.map(async topic =>
        mapMaterialQuizQuestions(await learningService.getMaterialQuiz(topic.id, 10), topic)
      )
    );
    const pool = settled.flatMap(result => (result.status === "fulfilled" ? result.value : []));
    const loadedTopics = settled.filter(
      (result): result is PromiseFulfilledResult<Question[]> => result.status === "fulfilled" && result.value.length > 0
    ).length;
    return {
      pool,
      source: loadedTopics
        ? `Nguồn câu hỏi: câu ôn tập của ${loadedTopics} tài liệu học tập đã tải.`
        : ""
    };
  };

  const startQuiz = async (type: "topic" | "random" | "weak" | "scenario" | "remediation", topicId?: string, assignment?: LearningAssignment, preset?: Question[]) => {
    if (starting) return;
    const tId = topicId || selectedTopicId;
    setQuizType(type);
    if (type === "topic") setSelectedTopicId(tId);
    setStarting(true);
    setStartError("");
    try {
      let list: Question[] = [];
      let source = "";

      if (type === "topic") {
        const topic = topics.find(item => item.id === tId);
        if (isMaterialTopicId(tId)) {
          // Chuyên đề tài liệu thật: tải câu hỏi của chính tài liệu đó.
          const materialQuestions = await learningService.getMaterialQuiz(tId, 20);
          list = mapMaterialQuizQuestions(materialQuestions, {
            id: tId,
            title: topic?.title || "Tài liệu học tập"
          });
          source = topic ? `Nguồn câu hỏi: tài liệu “${topic.title}”.` : "";
          if (!list.length) {
            setStartError("Tài liệu này chưa có câu hỏi ôn tập dùng được. Đồng chí chọn chuyên đề khác hoặc vào Học tập để nghiên cứu tài liệu.");
            return;
          }
        } else {
          list = audienceSortedQuestions.filter(q => q.topicId === tId && isServable(q));
          source = topic ? `Nguồn câu hỏi: chuyên đề “${topic.title}”.` : "";
          if (!list.length) {
            setStartError("Chuyên đề này chưa có câu hỏi ôn tập. Đồng chí chọn chuyên đề khác hoặc vào Học tập.");
            return;
          }
        }
      } else if (preset?.length) {
        list = preset.filter(isServable);
        source = "Nguồn câu hỏi: câu chưa đúng trong lượt luyện vừa rồi.";
        if (!list.length) { setStartError("Chưa có câu chưa đúng để làm lại."); return; }
      } else if (type === "scenario") {
        list = scenarioQuestions.slice(0, 10);
        source = "Nguồn câu hỏi: câu hỏi tình huống trong ngân hàng ôn tập.";
        if (!list.length) {
          setStartError(publishedScenarios.length
            ? "Chưa có câu hỏi tình huống dạng trắc nghiệm; đồng chí nghiên cứu tình huống đã phát hành ở mục Tình huống bên dưới."
            : "Hiện chưa có câu hỏi tình huống đã phát hành. Đồng chí luyện theo chuyên đề hoặc câu chưa đúng.");
          return;
        }
      } else if (type === "remediation") {
        const task = assignment || remediationTasks[0];
        if (!task) { setStartError("Đồng chí chưa có nhiệm vụ khắc phục đang mở được giao."); return; }
        if (task.assignedToUserId && task.assignedToUserId !== user.id) {
          setStartError("Nhiệm vụ này không thuộc tài khoản của đồng chí; không ghi nhận hoàn thành thay người khác.");
          return;
        }
        const topic = topics.find(item => item.id === task.topicId);
        if (isMaterialTopicId(task.topicId)) {
          list = mapMaterialQuizQuestions(await learningService.getMaterialQuiz(task.topicId, 20),
            { id: task.topicId, title: topic?.title || task.topicTitle || "Tài liệu học tập" });
        } else {
          list = audienceSortedQuestions.filter(q => q.topicId === task.topicId && isServable(q));
        }
        source = `Nhiệm vụ khắc phục: ${task.topicTitle || topic?.title || "chuyên đề được giao"}.`;
        if (!list.length) {
          setStartError("Chuyên đề khắc phục chưa có câu hỏi ôn tập dùng được. Đồng chí vào Học tập nghiên cứu tài liệu của chuyên đề và báo cán bộ quản lý.");
          return;
        }
        setRunningAssignmentId(task.id);
      } else if (type === "weak") {
        list = weakQuestions;
        source = "Nguồn câu hỏi: câu chưa đúng trong lịch sử đã đồng bộ từ máy chủ.";
        if (!list.length) {
          setStartError(historyError || "Chưa đủ dữ liệu để xác định điểm yếu: đồng chí chưa có câu sai/bỏ qua trong lịch sử đã đồng bộ. Hãy luyện theo chuyên đề hoặc luyện ngẫu nhiên trước.");
          return;
        }
      } else {
        let pool = audienceSortedQuestions;
        source = pool.length ? `Nguồn câu hỏi: bộ câu hỏi ôn tập hợp lệ hiện có (${dedupePracticeQuestions(pool).length} câu).` : "";
        if (!pool.length && materialTopics.length) {
          const loaded = await loadMaterialPool();
          pool = loaded.pool;
          source = loaded.source;
        }
        list = selectRandomPracticeQuestions(pool, 4);
        if (!list.length) {
          setStartError("Hiện chưa tải được câu hỏi ôn tập. Đồng chí vào Học tập để nghiên cứu tài liệu và quay lại sau.");
          return;
        }
      }

      setQuestions(dedupePracticeQuestions(list).slice(0, type === "random" ? 4 : 20));
      setAttemptId(`qa_${globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`}`);
      setAttemptStartedAt(new Date().toISOString());
      setPendingAttempt(null);
      setSourceLabel(source);
      setRevealed({});
      setCheckError("");
      setEndedSummary(null);
      if (type !== "remediation") setRunningAssignmentId("");
      setRunningTopicId(type === "topic" || type === "remediation" ? (type === "remediation" ? (assignment?.topicId || remediationTasks[0]?.topicId || "") : tId) : "");
      setCurrentIdx(0);
      setSelectedAnswers([]);
      setCheckedAnswer(false);
      setQuizScore(0);
      setCorrectCount(0);
      setWrongCount(0);
      setAnswersHistory({});
      setLastReviewPack(null);
      setQuizMode("running");
      scrollAppToTop();
    } catch {
      setStartError("Không thể tải câu hỏi ôn tập. Vui lòng thử lại khi kết nối ổn định.");
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (quizMode !== "setup" || !firstTopicWithQuestions) return;
    const selectedTopic = topics.find(topic => topic.id === selectedTopicId);
    const selectedHasQuestions = Boolean(selectedTopic) &&
      (isMaterialTopicId(selectedTopicId) || topicQuestionCount(selectedTopicId) > 0);
    if (!selectedTopic || (!topicManuallyChosen && !explicitTopicId && !selectedHasQuestions)) {
      if (selectedTopicId !== firstTopicWithQuestions.id) setSelectedTopicId(firstTopicWithQuestions.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics.length, allQuestions.length, quizMode]);

  // Trigger topic-based setup from prop if activeTopicArg is set
  useEffect(() => {
    if (activeTopicArg) {
      const topicId = typeof activeTopicArg === "string" ? activeTopicArg : activeTopicArg.topicId || activeTopicArg.id;
      if (activeTopicArg.reviewRecordId || activeTopicArg.kind === "spaced") { setQuizType("spaced"); return; }
      if (activeTopicArg.assignmentId) {
        const task = remediationTasks.find(item => String(item.id) === String(activeTopicArg.assignmentId));
        if (task) { setQuizType("remediation"); void startQuiz("remediation", task.topicId, task); }
        else if (!assignmentsError) setStartError("Chưa tìm thấy nhiệm vụ khắc phục được giao cho tài khoản này.");
        return;
      }
      if (topicId) { setQuizType("topic"); setSelectedTopicId(topicId); void startQuiz("topic", topicId); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTopicArg, assignments.length]);

  const handleOptionClick = (idx: number, type: QuestionType) => {
    if (checkedAnswer) return; // already submitted current question

    if (type === QuestionType.SINGLE || type === QuestionType.TRUE_FALSE || type === QuestionType.SCENARIO) {
      setSelectedAnswers([idx]);
    } else {
      // multiple choice
      setSelectedAnswers(prev => 
        prev.includes(idx) ? prev.filter(i => i !== idx) : [...prev, idx]
      );
    }
  };

  const correctAnswersOf = (question: Question) =>
    question.correctAnswers?.length ? question.correctAnswers : revealed[question.id]?.correctAnswers || [];

  const handleCheckAnswer = async () => {
    if (checking) return;
    const currentQ = questions[currentIdx];
    setCheckError("");
    // Câu ngân hàng backend: đáp án đúng chỉ lộ sau khi máy chủ chấm câu này.
    let effectiveCorrect = correctAnswersOf(currentQ);
    if (!effectiveCorrect.length && selectedAnswers.length) {
      setChecking(true);
      try {
        const result = await quizService.checkPracticeAnswer(currentQ.id, selectedAnswers);
        effectiveCorrect = result.correctAnswers;
        setRevealed(previous => ({ ...previous, [currentQ.id]: { correctAnswers: result.correctAnswers, explanation: result.explanation, reference: result.reference, lessonTitle: result.lessonTitle } }));
      } catch {
        setCheckError("Chưa chấm được câu này do kết nối/máy chủ. Đáp án đã chọn vẫn được giữ; đồng chí bấm Kiểm tra đáp án để thử lại.");
        setChecking(false);
        return;
      }
      setChecking(false);
    }
    const isCorrect = effectiveCorrect.length === selectedAnswers.length &&
      effectiveCorrect.every(ans => selectedAnswers.includes(ans));

    if (isCorrect) {
      setCorrectCount(prev => prev + 1);
    } else {
      setWrongCount(prev => prev + 1);
    }

    // Save answers history
    setAnswersHistory(prev => ({
      ...prev,
      [currentQ.id]: selectedAnswers
    }));

    setCheckedAnswer(true);
  };

  const handleNext = () => {
    if (currentIdx < questions.length - 1) {
      setCurrentIdx(prev => prev + 1);
      setSelectedAnswers([]);
      setCheckedAnswer(false);
      scrollAppToTop();
    } else {
      // End Quiz
      const finalAnswers = {
        ...answersHistory,
        [questions[currentIdx].id]: selectedAnswers
      };
      const isAnswerCorrect = (question: Question) => {
        const submitted = finalAnswers[question.id] || [];
        const correct = correctAnswersOf(question);
        return correct.length > 0 && correct.length === submitted.length &&
          correct.every(answer => submitted.includes(answer));
      };
      const finalCorrect = questions.filter(isAnswerCorrect).length;
      const finalSkip = questions.filter(question => !(finalAnswers[question.id] || []).length).length;
      const finalWrong = questions.length - finalCorrect - finalSkip;
      const calculatedScore = Math.round((finalCorrect / questions.length) * 100) / 10;
      setQuizScore(calculatedScore);
      setQuizMode("ended");
      scrollAppToTop();

      // Save quiz attempt record to parent state
      const finalAttempt: QuizAttempt = {
        id: attemptId || ("qa_" + Date.now()),
        userId: user.id,
        quizType: quizType === "spaced" ? "weak" : quizType,
        topicId: quizType === "topic" || quizType === "remediation" ? (runningTopicId || selectedTopicId) : undefined,
        startedAt: attemptStartedAt || new Date().toISOString(),
        submittedAt: new Date().toISOString(),
        score: calculatedScore,
        correctCount: finalCorrect,
        wrongCount: finalWrong,
        totalQuestions: questions.length,
        answers: finalAnswers,
        status: "submitted",
        questionIds: questions.map(question => question.id),
        skipCount: finalSkip,
        assignmentId: runningAssignmentId || undefined,
        materialQuestions: questions.filter(question => question.correctAnswers?.length).map(question => ({ id: question.id, options: question.options, correctIndex: question.correctAnswers[0] })),
        assessmentType: "review"
      };
      setEndedSummary(summarizePracticeResult(questions, finalAnswers, topics, revealed));

      const reviewPack: ReviewPack = {
        sourceType: "practice",
        attemptId: finalAttempt.id,
        title: quizType === "topic" ? topics.find(topic => topic.id === (runningTopicId || selectedTopicId))?.title || "Ôn trắc nghiệm" : "Ôn trắc nghiệm",
        submittedAt: finalAttempt.submittedAt || new Date().toISOString(),
        score: finalAttempt.score,
        total: questions.length,
        correct: finalCorrect,
        wrong: finalWrong,
        skip: finalSkip,
        answers: questions.map((question, index) => {
          const chosen = (finalAnswers[question.id] || [])[0] ?? -1;
          const correctIndex = correctAnswersOf(question)[0] ?? -1;
          return {
            no: index + 1,
            qid: question.id,
            qtext: question.questionText,
            opts: question.options,
            chosen,
            chosenText: chosen >= 0 ? question.options[chosen] || "" : "",
            correctIndex,
            correctText: correctIndex >= 0 ? question.options[correctIndex] || "" : "",
            ok: isAnswerCorrect(question),
            topic: question.tags?.[0] || topics.find(item => item.id === question.topicId)?.title || "Ôn trắc nghiệm",
            explain: confirmedExplanation(question) || confirmedExplanation({ explanation: revealed[question.id]?.explanation || "" })
          };
        })
      };
      reviewService.saveReviewPack(reviewPack);
      void onSaveReview(reviewPack);
      window.setTimeout(() => void loadLearnerReviewData(), 1200);
      setLastReviewPack(reviewPack);
      setAttemptSync("pending");
      setPendingAttempt(finalAttempt);
      setSubmitBusy(true);
      void Promise.resolve(onSaveQuizAttempt(finalAttempt)).then(ok => {
        if (ok === true) setAttemptSync("confirmed");
      }).finally(() => setSubmitBusy(false));
    }
  };

  const isCurrentCorrect = () => {
    const currentQ = questions[currentIdx];
    if (!currentQ) return false;
    const correct = correctAnswersOf(currentQ);
    return correct.length > 0 && correct.length === selectedAnswers.length &&
      correct.every(ans => selectedAnswers.includes(ans));
  };

  const handleExitQuiz = () => {
    setQuizMode("setup");
    onClearTopicArg();
    scrollAppToTop();
  };
  if (quizMode === "running") {
    const currentQuestion = questions[currentIdx];
    const answeredCount = Object.values(answersHistory).filter(answer => answer.length > 0).length;
    // Tiến độ tính theo câu đã trả lời, không tính câu đang xem: 0 câu đã trả lời là 0%.
    const percentage = progressPercent(answeredCount, questions.length);

    return (
      <div className="space-y-4" id="quiz-runner-box"><h1 className="sr-only">Ôn tập</h1>
        {/* Top Header Panel */}
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-[var(--app-color-text-secondary)]" role="status">Câu {currentIdx + 1}/{questions.length} · Đã trả lời {answeredCount}/{questions.length} · {formatPercentVi(percentage)}</p>
          <button type="button" onClick={handleExitQuiz} className="min-h-11 px-2 text-sm font-bold text-[var(--app-color-text-muted)] hover:text-[var(--app-color-text-primary)]">Thoát</button>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden shadow-inner" role="progressbar" aria-label={`Đang ở câu ${currentIdx + 1} trên ${questions.length}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)}>
          <div className="h-full bg-[var(--app-color-brand-primary)] transition-all duration-300" style={{ width: `${percentage}%` }}></div>
        </div>

        {sourceLabel && <p className="text-xs font-medium text-[var(--app-color-text-muted)]">{sourceLabel}</p>}
        {checkError && <p role="alert" className="rounded-[9px] bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{checkError}</p>}

        {/* Primary Question Container Card */}
        <div className="pixel-surface space-y-4 p-5">
          <div className="space-y-2">
            <h2 className="text-base font-bold text-[var(--app-color-text-primary)] leading-relaxed lg:text-lg">
              {stripLeadingQuestionNumber(currentQuestion.questionText) || formatQuestionText(currentQuestion.questionText)}
            </h2>
          </div>

          {/* Large touch-target option buttons */}
          <div className="space-y-2.5">
            {currentQuestion.options.map((option, idx) => {
              const isSelected = selectedAnswers.includes(idx);
              const isCorrectOpt = correctAnswersOf(currentQuestion).includes(idx);

              let optionStyle = "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] text-[var(--app-color-text-secondary)] active:scale-98 hover:brightness-95/70";
              if (isSelected && !checkedAnswer) {
                optionStyle = "bg-[var(--brand-warm)] border-[var(--app-color-brand-primary)] text-[var(--app-color-brand-primary-dark)] font-bold app-shadow-low";
              } else if (checkedAnswer) {
                if (isCorrectOpt) {
                  optionStyle = "bg-green-100 border-green-500 text-green-950 font-extrabold app-shadow-low";
                } else if (isSelected && !isCorrectOpt) {
                  optionStyle = "bg-red-50 border-red-400 text-red-950 font-bold";
                } else {
                  optionStyle = "bg-[var(--app-color-surface-soft)]/50 border-[var(--app-color-divider)] text-[var(--app-color-text-muted)] opacity-50";
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleOptionClick(idx, currentQuestion.type)}
                  disabled={checkedAnswer}
                  className={`flex min-h-[52px] w-full cursor-pointer items-start gap-3 rounded-[10px] border p-4 text-left text-base leading-relaxed transition ${optionStyle}`}
                >
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center font-extrabold text-caption shrink-0 ${
                    isSelected ? "bg-[var(--app-color-brand-primary)] text-white" : "bg-white border text-[var(--app-color-text-muted)]"
                  }`}>
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="leading-snug pt-0.5">{formatOptionText(option, idx)}</span>
                </button>
              );
            })}
          </div>

          {/* Action check button / next button controls */}
          <div className="pt-3.5 border-t border-[var(--app-color-divider)] flex flex-col gap-3">
            
            {checkedAnswer && (
              <div role="status" className={`p-3 rounded-[9px] text-xs font-bold flex items-center gap-1.5 ${
                isCurrentCorrect() ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
              }`}>
                {isCurrentCorrect() ? (
                  <>
                    <CheckCircle size={15} className="text-green-600" />
                    <span>Chính xác. Đã chọn: {selectedAnswers.map(i => String.fromCharCode(65 + i)).join(", ")}.</span>
                  </>
                ) : (
                  <>
                    <XCircle size={15} className="text-red-600" />
                    <span>Chưa chính xác. Đã chọn: {selectedAnswers.map(i => String.fromCharCode(65 + i)).join(", ")} · Đáp án đúng: {correctAnswersOf(currentQuestion).map(i => String.fromCharCode(65 + i)).join(", ")}.</span>
                  </>
                )}
              </div>
            )}

            <div className="sticky bottom-2 z-20 flex items-center justify-end gap-3 rounded-[12px] border border-[var(--app-color-divider)] bg-[var(--app-color-surface)]/95 p-2 shadow-[0_10px_28px_rgba(10,23,43,.16)] backdrop-blur">
              {!checkedAnswer ? (
                <button type="button"
                  onClick={() => void handleCheckAnswer()}
                  disabled={selectedAnswers.length === 0 || checking}
                  className="w-full py-3 px-5 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] disabled:opacity-50 text-white font-extrabold text-xs rounded-[9px] transition  cursor-pointer min-h-[44px]"
                  id="btn-quiz-check"
                >
                  Kiểm tra đáp án
                </button>
              ) : (
                <button type="button"
                  onClick={handleNext}
                  className="w-full py-3 px-5 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] text-white font-extrabold text-xs rounded-[9px] transition  flex items-center justify-center gap-1 cursor-pointer min-h-[44px]"
                  id="btn-quiz-next"
                >
                  <span>{currentIdx < questions.length - 1 ? "Câu tiếp theo" : "Nộp bài tự luyện"}</span>
                  <ChevronRight size={14} />
                </button>
              )}
            </div>

          </div>

          {/* Detailed Solution Explanation Box */}
          {checkedAnswer && (
            <div className="p-4 bg-amber-50/70 border border-amber-200/50 rounded-[10px] space-y-2 motion-fade-in" id="quiz-explanation-box">
              <p className="text-caption font-extrabold uppercase tracking-widest text-amber-900 flex items-center gap-1">
                <HelpCircle size={13} />
                <span>Giải thích</span>
              </p>
              <p className="text-body-s text-[var(--app-color-text-secondary)] leading-relaxed font-medium">
                {explanationOrExplicitNone({ explanation: confirmedExplanation(currentQuestion) || revealed[currentQuestion.id]?.explanation || "" })}
              </p>
              {topics.some(topic => topic.id === currentQuestion.topicId) && (
                <button type="button" onClick={() => onNavigate("learning", topics.find(topic => topic.id === currentQuestion.topicId))}
                  className="min-h-11 text-sm font-bold text-[var(--app-color-brand-primary)]">
                  Mở tài liệu liên quan: {topics.find(topic => topic.id === currentQuestion.topicId)?.title}
                </button>
              )}
              {cleanReference(currentQuestion.reference) && (
                <p className="text-caption text-[var(--app-color-text-muted)] font-bold italic border-t border-amber-100 pt-1">
                  Tài liệu tham khảo: {cleanReference(currentQuestion.reference)}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (quizMode === "ended") {
    const summary = endedSummary || summarizePracticeResult(questions, answersHistory, topics, revealed);
    const finalScore = summary.score;
    const passed = finalScore >= 6;
    const progress = comparableProgress(
      { quizType, topicId: runningTopicId || undefined, totalQuestions: summary.total, correctCount: summary.correct, score: finalScore, attemptId: lastReviewPack?.attemptId },
      previousAttempts
    );
    const optionLabel = (question: Question, indexes: number[]) =>
      indexes.length ? indexes.map(index => `${String.fromCharCode(65 + index)}. ${formatOptionText(question.options[index] || "", index)}`).join("; ") : "Bỏ qua";

    return (
      <div className="space-y-4" id="quiz-ended-box"><h1 className="sr-only">Kết quả ôn tập</h1>
        <div className="bg-white border border-[var(--app-color-divider)] rounded-[10px] p-6 app-shadow-low text-center space-y-4">
          <div className="flex flex-col items-center gap-2">
            <div className={`p-4 rounded-full ${passed ? "bg-green-50 text-green-600" : "bg-orange-50 text-orange-600"}`}>
              <Award size={48} />
            </div>
            <h2 className="text-xl font-extrabold text-[var(--app-color-text-primary)]">Kết quả luyện tập</h2>
            <p className="text-xs font-semibold text-[var(--app-color-text-muted)]">Điểm luyện tập, không phải điểm kiểm tra chính thức.</p>
            <p role="status" className={`text-xs font-bold ${attemptSync === "confirmed" ? "text-green-700" : "text-amber-700"}`}>{attemptSync === "confirmed" ? "Đã ghi nhận trên máy chủ." : "Chờ đồng bộ — điểm này chưa tính vào hồ sơ/báo cáo cho đến khi máy chủ xác nhận; bài làm đã được giữ."}</p>
          </div>
          <div className="grid grid-cols-3 gap-3 border-y border-[var(--app-color-divider)] py-3">
            <div><p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase">Điểm luyện</p><p className={`text-2xl font-extrabold ${passed ? "text-green-700" : "text-orange-700"}`}>{String(finalScore).replace(".", ",")}/10</p></div>
            <div><p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase">Đúng</p><p className="text-2xl font-extrabold">{summary.correct}/{summary.total}</p></div>
            <div><p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase">Sai / bỏ qua</p><p className="text-2xl font-extrabold">{summary.wrong}/{summary.skip}</p></div>
          </div>
          <p className={`text-sm font-bold ${passed ? "text-green-700" : "text-orange-700"}`}>{passed ? "Đạt yêu cầu luyện tập" : "Cần ôn lại"}</p>
          <p className="text-sm text-[var(--app-color-text-secondary)]">
            {progress.comparable
              ? `${progress.reason} Điểm ${progress.scoreDelta! > 0 ? "tăng" : progress.scoreDelta! < 0 ? "giảm" : "không đổi"} ${formatViNumber(Math.abs(progress.scoreDelta!), 1)} (${progress.correctDelta! >= 0 ? "+" : ""}${progress.correctDelta} câu đúng).`
              : progress.reason}
          </p>
          {startError && <p role="alert" className="rounded-[9px] bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{startError}</p>}
          <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-2">
            {summary.questionsToReview.length > 0 && (
              <button type="button" onClick={() => void startQuiz("weak", undefined, undefined, summary.questionsToReview.map(item => item.question))}
                disabled={starting}
                className="flex-1 min-h-11 py-2 bg-[var(--app-color-brand-primary)] disabled:opacity-50 text-white font-bold text-xs rounded-[9px] transition cursor-pointer">
                Làm lại {summary.questionsToReview.length} câu chưa đúng
              </button>
            )}
            <button type="button" onClick={() => void startQuiz(quizType === "spaced" ? "weak" : quizType, runningTopicId || selectedTopicId)}
              disabled={starting}
              className="flex-1 min-h-11 py-2 bg-white hover:bg-[var(--app-color-surface-soft)] disabled:opacity-50 text-[var(--app-color-text-primary)] border border-[var(--app-color-border-strong)] font-bold text-xs rounded-[9px] transition cursor-pointer">
              {starting ? "Đang tải câu hỏi..." : "Luyện tập lại bài này"}
            </button>
            <button type="button" onClick={() => onNavigate("aitutor", quizType === "topic" ? topics.find(t => t.id === (runningTopicId || selectedTopicId)) : null)}
              className="flex-1 min-h-11 py-2 bg-white hover:bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-secondary)] border border-[var(--app-color-border)] font-bold text-xs rounded-[9px] transition flex items-center justify-center gap-1 cursor-pointer">
              <MessageSquare size={14} className="text-[var(--app-color-brand-primary)]" />
              <span>Hỏi AI về câu chưa đúng</span>
            </button>
            <button type="button" onClick={handleExitQuiz}
              className="flex-1 min-h-11 py-2 bg-slate-100 hover:bg-slate-200 text-[var(--app-color-text-secondary)] font-bold text-xs rounded-[9px] transition cursor-pointer">
              Về khu vực Ôn tập
            </button>
          </div>
        </div>

        {summary.weakGroups.length > 0 ? (
          <section className="pixel-surface space-y-3 p-4" aria-label="Nhóm nội dung còn yếu">
            <h3 className="text-base font-extrabold">Nhóm nội dung còn yếu</h3>
            {summary.weakGroups.map(group => (
              <div key={`${group.topicId}-${group.label}`} className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3">
                <p className="text-sm font-semibold">{group.label}: sai/bỏ qua {group.wrong}/{group.total} câu · đúng {String(group.accuracyPercent).replace(".", ",")}%</p>
                {topics.some(topic => topic.id === group.topicId) && (
                  <button type="button" onClick={() => onNavigate("learning", topics.find(topic => topic.id === group.topicId))}
                    className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold">
                    Học lại nội dung này
                  </button>
                )}
              </div>
            ))}
          </section>
        ) : (
          <p className="text-sm font-semibold text-[var(--app-color-text-muted)]">Không có câu sai/bỏ qua trong lượt này.</p>
        )}

        <details className="pixel-surface p-4">
          <summary className="flex min-h-11 cursor-pointer items-center text-base font-extrabold">Xem lại từng câu ({summary.detail.length})</summary>
          <div className="mt-3 space-y-3">
          {summary.detail.map((item, index) => (
            <article key={item.question.id} className="space-y-1 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-left">
              <p className="text-base font-bold">Câu {index + 1}. {stripLeadingQuestionNumber(item.question.questionText)}</p>
              <p className={`text-sm font-semibold ${item.status === "correct" ? "text-green-700" : "text-red-700"}`}>
                {item.status === "correct" ? "Đúng" : item.status === "skip" ? "Bỏ qua" : "Chưa đúng"} · Đã chọn: {optionLabel(item.question, item.selected)}
              </p>
              <p className="text-base">Đáp án đúng: {optionLabel(item.question, item.correctAnswers)}</p>
              <p className="text-sm text-[var(--app-color-text-secondary)]">{item.explanation || "Chưa có giải thích đã xác nhận cho câu này."}</p>
              {topics.some(topic => topic.id === item.topicId) && (
                <button type="button" onClick={() => onNavigate("learning", topics.find(topic => topic.id === item.topicId))}
                  className="min-h-11 text-sm font-bold text-[var(--app-color-brand-primary)]">
                  Mở tài liệu liên quan: {topics.find(topic => topic.id === item.topicId)?.title}
                </button>
              )}
            </article>
          ))}
          </div>
        </details>
      </div>
    );
  }

  // Mọi chuyên đề đều chọn được: chuyên đề tài liệu tải câu hỏi khi bắt đầu,
  // chuyên đề thường dùng bộ câu hỏi hiện có. Không thay câu của chuyên đề khác.
  const selectedIsMaterial = isMaterialTopicId(selectedTopicId);
  const topicPoolCount = topicQuestionCount(selectedTopicId);
  const canStart = !starting && (
    quizType === "topic"
      ? selectedIsMaterial || topicPoolCount > 0
      : quizType === "weak"
        ? weakQuestions.length > 0
        : quizType === "scenario"
          ? scenarioQuestions.length > 0
          : quizType === "remediation"
            ? remediationTasks.length > 0
            : quizType === "spaced"
              ? false
              : allQuestions.length > 0 || materialTopics.length > 0
  );
  const selectedTopic = topics.find(topic => topic.id === selectedTopicId);
  const keyKnowledge = keyKnowledgeOfTopic(selectedTopic);
  const previewText = quizType === "topic"
    ? selectedIsMaterial
      ? "Câu hỏi ôn tập của tài liệu đã chọn sẽ được tải khi bắt đầu · Có giải thích sau mỗi câu"
      : topicPoolCount
        ? `${topicPoolCount} câu · Có giải thích sau mỗi câu`
        : "Chuyên đề này chưa có câu hỏi. Đồng chí chọn chuyên đề khác hoặc vào Học tập."
    : quizType === "weak"
      ? weakQuestions.length
        ? `${weakQuestions.length} câu chưa đúng trong các bài đã nộp · Có giải thích sau mỗi câu`
        : "Chưa đủ dữ liệu câu chưa đúng. Đồng chí luyện theo chuyên đề hoặc luyện ngẫu nhiên trước."
      : quizType === "spaced"
        ? schedule.due.length
          ? `${schedule.due.length} câu đến hạn ôn hôm nay · Lịch 1–3–7–21 ngày, đồng bộ giữa các thiết bị`
          : schedule.nextDueAt
            ? `Chưa có câu đến hạn. Mốc ôn tiếp theo: ${formatViDateTime(schedule.nextDueAt, "Chưa ghi mốc")}.`
            : "Chưa có lịch ôn ngắt quãng; lịch tự sinh từ câu trả lời chưa đúng trong bài luyện đã nộp."
        : quizType === "scenario"
          ? scenarioQuestions.length
            ? `${scenarioQuestions.length} câu hỏi tình huống · Có giải thích sau mỗi câu`
            : publishedScenarios.length
              ? `${publishedScenarios.length} tình huống đã phát hành để nghiên cứu bên dưới; chưa có câu trắc nghiệm tình huống.`
              : "Hiện chưa có tình huống đã phát hành."
          : quizType === "remediation"
            ? remediationTasks.length
              ? `${remediationTasks.length} nhiệm vụ khắc phục đang mở được giao cho đồng chí.`
              : "Đồng chí chưa có nhiệm vụ khắc phục đang mở được giao."
      : allQuestions.length
        ? `Tối đa ${Math.min(4, allQuestions.length)} câu ngẫu nhiên từ bộ câu hỏi ôn tập hiện có (${allQuestions.length} câu) · Có giải thích sau mỗi câu`
        : materialTopics.length
          ? "Câu hỏi ngẫu nhiên từ câu ôn tập của các tài liệu học tập, tải khi bắt đầu · Có giải thích sau mỗi câu"
          : "Hiện chưa có câu hỏi ôn tập. Đồng chí vào Học tập để nghiên cứu tài liệu và quay lại sau.";

  // Setup view / Selection view
  return (
    <div className="space-y-6" id="quiz-setup-view">
      <header>
        <h1 className="text-2xl font-bold text-[var(--app-color-text-primary)]">Ôn tập</h1>
      </header>

      <div className="w-full">
        {/* Setup Configuration Card */}
        <div className="pixel-surface space-y-4 p-4 lg:p-5">

          {/* Mode selections */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[var(--app-color-text-secondary)]">Hình thức tự luyện</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                type="button"
                aria-pressed={quizType === "topic"}
                onClick={() => setQuizType("topic")}
                className={`p-3 rounded-[9px] border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "topic"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] hover:brightness-95 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Luyện theo chuyên đề</span>
              </button>

              <button
                type="button"
                aria-pressed={quizType === "random"}
                onClick={() => setQuizType("random")}
                className={`p-3 rounded-[9px] border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "random"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] hover:brightness-95 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Luyện ngẫu nhiên</span>
              </button>

              <button
                type="button"
                aria-pressed={quizType === "weak"}
                onClick={() => setQuizType("weak")}
                className={`p-3 rounded-[9px] border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "weak"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] hover:brightness-95 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Câu chưa đúng</span>
              </button>

              {([
                ["spaced", `Ôn ngắt quãng${schedule.due.length ? ` (${schedule.due.length} đến hạn)` : ""}`],
                ["scenario", "Tình huống"],
                ["remediation", `Nhiệm vụ khắc phục${remediationTasks.length ? ` (${remediationTasks.length})` : ""}`]
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={quizType === mode}
                  onClick={() => setQuizType(mode)}
                  className={`p-3 rounded-[9px] border text-left transition flex flex-col gap-1 cursor-pointer ${
                    quizType === mode
                      ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                      : "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] hover:brightness-95 text-[var(--app-color-text-secondary)]"
                  }`}
                >
                  <span className="text-sm font-semibold">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Topic Selector */}
          {quizType === "topic" && (
            <div className="space-y-1.5">
              <label htmlFor="practice-topic" className="block text-sm font-semibold text-[var(--app-color-text-secondary)]">Chuyên đề học tập</label>
              <select
                id="practice-topic"
                value={selectedTopicId}
                onChange={(e) => { setTopicManuallyChosen(true); setSelectedTopicId(e.target.value); }}
                className="min-h-11 w-full rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-2.5 text-base focus:outline-none focus:ring-2 focus:ring-[var(--app-color-brand-primary)]/25 sm:text-sm"
              >
                {audienceSortedTopics.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title}{isMaterialTopicId(t.id) ? " · tải câu hỏi khi bắt đầu" : topicQuestionCount(t.id) > 0 ? ` · ${topicQuestionCount(t.id)} câu` : " · chưa có câu hỏi"}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Kiến thức trọng tâm của chuyên đề đã phát hành */}
          {quizType === "topic" && selectedTopic && (
            <details className="rounded-[9px] bg-[var(--app-color-surface-soft)] p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-extrabold">Kiến thức trọng tâm</summary>
              <div className="mt-2 space-y-2">
              {keyKnowledge.hasContent ? (
                <>
                  {keyKnowledge.objective && <p className="text-sm"><span className="font-bold">Mục tiêu:</span> {keyKnowledge.objective}</p>}
                  {keyKnowledge.situation && <p className="text-sm"><span className="font-bold">Tình huống:</span> {keyKnowledge.situation}</p>}
                  {keyKnowledge.discussionQuestions.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {keyKnowledge.discussionQuestions.map((item, index) => <li key={index}>{item}</li>)}
                    </ul>
                  )}
                  {keyKnowledge.references.length > 0 && <p className="text-xs text-[var(--app-color-text-muted)]">Tài liệu: {keyKnowledge.references.join("; ")}</p>}
                </>
              ) : (
                <p className="text-sm text-[var(--app-color-text-secondary)]">Chuyên đề chưa ghi mục tiêu/kiến thức trọng tâm đã xác nhận. Đồng chí mở tài liệu để nghiên cứu trước khi luyện.</p>
              )}
              <button type="button" onClick={() => onNavigate("learning", selectedTopic)}
                className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold">
                Mở bài học
              </button>
              </div>
            </details>
          )}

          {/* Lịch ôn ngắt quãng 1–3–7–21: máy chủ giữ lịch, đồng bộ thiết bị */}
          {quizType === "spaced" && (
            <section className="space-y-3" aria-label="Lịch ôn ngắt quãng">
              <p className="text-sm text-[var(--app-color-text-secondary)]">
                Ôn lại câu chưa đúng theo mốc 1–3–7–21 ngày. Đây là gợi ý tự luyện, không phải nhiệm vụ bắt buộc.
                {schedule.completedCount > 0 ? ` Đã hoàn thành ${schedule.completedCount} câu trong lịch.` : ""}
              </p>
              {lastSpacedFeedback && <p role="status" className="rounded-[9px] bg-green-50 px-3 py-2 text-sm font-semibold text-green-900">{lastSpacedFeedback}</p>}
              {historyError && <p role="alert" className="text-sm font-semibold text-amber-900">{historyError}</p>}
      {recordsError && <p role="alert" className="rounded-[9px] bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{recordsError} <button type="button" className="font-extrabold underline" onClick={() => void loadLearnerReviewData()}>Tải lại</button></p>}
              {schedule.due.map(record => {
                let options: string[] = [];
                try { options = JSON.parse(String(record.payload?.optionsJson || "[]")); } catch { options = []; }
                return (
                  <article key={record.id} className="space-y-2 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3">
                    <p className="text-xs font-bold text-[var(--app-color-text-muted)]">Đến hạn {record.payload?.dueAt ? formatViDateTime(String(record.payload.dueAt), "") : ""} · {spacedStageLabel(record)}</p>
                    <p className="text-sm font-bold">{String(record.payload?.questionText || "Câu hỏi ôn tập")}</p>
                    <div className="flex flex-wrap gap-2">
                      {options.map((option, index) => (
                        <button key={index} type="button" disabled={spacedBusy === record.id}
                          onClick={async () => {
                            setSpacedBusy(record.id);
                            try {
                              const result = await educationQualityService.answerSpacedReview(record.id, index, `spaced_${record.id}_${String(record.payload?.dueAt || "")}_${index}`);
                              const feedback = `${result.correct ? "Đúng." : "Chưa đúng."}${result.explanation ? ` ${result.explanation}` : " Chưa có giải thích đã xác nhận cho câu này."} ${result.completed ? "Đã hoàn thành lịch ôn câu này." : `Mốc ôn tiếp theo: ${formatViDateTime(result.dueAt, "Chưa ghi mốc")}.`}`;
                              setSpacedFeedback(previous => ({ ...previous, [record.id]: feedback }));
                              setLastSpacedFeedback(feedback);
                              await loadLearnerReviewData();
                            } catch (error) {
                              setSpacedFeedback(previous => ({ ...previous, [record.id]: error instanceof Error ? error.message : "Chưa ghi nhận được câu trả lời; đồng chí thử lại." }));
                            } finally { setSpacedBusy(""); }
                          }}
                          className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-sm font-semibold disabled:opacity-50">
                          {String.fromCharCode(65 + index)}. {formatOptionText(option, index)}
                        </button>
                      ))}
                    </div>
                    {spacedFeedback[record.id] && <p role="status" className="text-sm font-semibold">{spacedFeedback[record.id]}</p>}
                  </article>
                );
              })}
              {!schedule.due.length && !recordsError && (
                <p className="text-sm font-semibold">{schedule.nextDueAt
                  ? `Chưa có câu đến hạn. Mốc ôn tiếp theo: ${formatViDateTime(schedule.nextDueAt, "Chưa ghi mốc")} (${schedule.upcoming.length} câu đang trong lịch).`
                  : "Chưa có câu trong lịch ôn. Câu chưa đúng trong bài luyện đã nộp sẽ tự vào lịch."}</p>
              )}
              {schedule.upcoming.length > 0 && (
                <div className="space-y-1">
                  <p className="text-sm font-extrabold">Sắp tới ({schedule.upcoming.length})</p>
                  {schedule.upcoming.slice(0, 5).map(record => (
                    <p key={record.id} className="text-xs text-[var(--app-color-text-secondary)]">
                      {record.payload?.dueAt ? formatViDateTime(String(record.payload.dueAt), "Chưa ghi mốc") : "Chưa ghi mốc"} · {spacedStageLabel(record)} · {String(record.payload?.questionText || "").slice(0, 90)}
                    </p>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Tình huống đã phát hành */}
          {quizType === "scenario" && publishedScenarios.length > 0 && (
            <section className="space-y-3" aria-label="Tình huống đã phát hành">
              {publishedScenarios.map((record: any) => (
                <article key={record.id} className="space-y-1 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3">
                  <p className="text-sm font-extrabold">{record.payload?.title || "Tình huống"}</p>
                  {record.payload?.context && <p className="text-sm">{record.payload.context}</p>}
                  {record.payload?.question && <p className="text-sm font-semibold">{record.payload.question}</p>}
                  {record.payload?.guidance && <p className="text-sm"><span className="font-bold">Hướng xử lý:</span> {record.payload.guidance}</p>}
                  <p className="text-xs text-[var(--app-color-text-muted)]">
                    {record.payload?.explanation ? `Giải thích: ${record.payload.explanation}` : "Chưa có giải thích đã xác nhận cho tình huống này."}
                    {record.payload?.basis ? ` · Căn cứ: ${record.payload.basis}` : ""}
                    {record.payload?.source ? ` · Nguồn: ${record.payload.source}` : ""}
                  </p>
                </article>
              ))}
            </section>
          )}

          {/* Nhiệm vụ khắc phục được giao cho đúng người học */}
          {quizType === "remediation" && (
            <section className="space-y-3" aria-label="Nhiệm vụ khắc phục được giao">
              {assignmentsError && <p role="alert" className="rounded-[9px] bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{assignmentsError} <button type="button" className="font-extrabold underline" onClick={() => void loadLearnerReviewData()}>Tải lại</button></p>}
              {remediationTasks.map(task => (
                <article key={task.id} className="space-y-2 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3">
                  <p className="text-sm font-extrabold">{task.topicTitle || topics.find(topic => topic.id === task.topicId)?.title || "Chuyên đề khắc phục"}</p>
                  <p className="text-sm"><span className="font-bold">Căn cứ:</span> {remediationBasis(task)}</p>
                  <p className="text-sm"><span className="font-bold">Hạn hoàn thành:</span> {task.effectiveDeadline || task.deadline ? formatViDateTime(task.effectiveDeadline || task.deadline!, "Chưa ghi hạn; đồng chí hỏi cán bộ quản lý.") : "Chưa ghi hạn; đồng chí hỏi cán bộ quản lý."}
                    {" "}· <span className="font-bold">Trạng thái:</span> {task.participantStatus === "overdue" ? "Quá hạn" : task.participantStatus === "in_progress" ? "Đang thực hiện" : "Chưa bắt đầu"}</p>
                  <details><summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Hướng dẫn khắc phục</summary><p className="text-sm">{(task as LearningAssignment & { guidance?: string }).guidance || "Nghiên cứu lại tài liệu, luyện câu hỏi ôn tập, sau đó báo cán bộ quản lý để được kiểm tra lại."}</p><p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Kết quả luyện tập không thay đổi kết quả kiểm tra gốc.</p></details>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={starting} onClick={() => void startQuiz("remediation", task.topicId, task)}
                      className="min-h-11 rounded-[9px] bg-[var(--app-color-brand-primary)] px-3 text-xs font-extrabold text-white disabled:opacity-50">
                      Luyện khắc phục chuyên đề này
                    </button>
                    {topics.some(topic => topic.id === task.topicId) && (
                      <button type="button" onClick={() => onNavigate("learning", topics.find(topic => topic.id === task.topicId))}
                        className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold">
                        Học lại tài liệu
                      </button>
                    )}
                  </div>
                </article>
              ))}
              {!remediationTasks.length && !assignmentsError && (
                <p className="text-sm font-semibold">Đồng chí chưa có nhiệm vụ khắc phục đang mở. Khi cán bộ giao dựa trên kết quả kiểm tra, nhiệm vụ sẽ hiện tại đây kèm căn cứ và hạn hoàn thành.</p>
              )}
            </section>
          )}

          <p className="text-sm text-[var(--app-color-text-secondary)]">{previewText}</p>

          {quizType === "topic" && !selectedIsMaterial && topicPoolCount === 0 && (
            <div className="rounded-[9px] bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900" role="status">
              <p>{selectedTopic
                ? `Chuyên đề “${selectedTopic.title}” chưa có câu hỏi ôn tập nên chưa bắt đầu luyện được.`
                : "Chưa chọn được chuyên đề có câu hỏi ôn tập."}
                {firstTopicWithQuestions && firstTopicWithQuestions.id !== selectedTopicId
                  ? " Đồng chí chuyển sang chuyên đề đã có câu hỏi, hoặc chọn chuyên đề khác trong danh sách phía trên (dòng ghi số câu)."
                  : " Đồng chí chọn chuyên đề khác trong danh sách phía trên (dòng ghi số câu), hoặc vào Học tập nghiên cứu tài liệu trước."}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {firstTopicWithQuestions && firstTopicWithQuestions.id !== selectedTopicId && (
                  <button type="button"
                    onClick={() => { setTopicManuallyChosen(true); setSelectedTopicId(firstTopicWithQuestions.id); setStartError(""); }}
                    className="min-h-11 rounded-[9px] bg-[var(--app-color-brand-primary)] px-3 text-xs font-extrabold text-white">
                    Chuyển sang: {firstTopicWithQuestions.title}
                  </button>
                )}
                <button type="button" onClick={() => onNavigate("learning", selectedTopic)}
                  className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-primary)]">
                  Vào Học tập
                </button>
              </div>
            </div>
          )}

          {startError && (
            <p role="alert" className="rounded-[9px] bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {startError}
            </p>
          )}
          {quizType !== "spaced" && (
          <button type="button"
            onClick={() => void startQuiz(quizType)}
            disabled={!canStart}
            className="flex min-h-11 w-full items-center justify-center gap-1 rounded-[10px] bg-[var(--app-color-brand-primary)] px-5 py-2.5 text-[15px] font-semibold text-white transition hover:bg-[var(--app-color-brand-primary-dark)] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:w-auto"
            id="btn-quiz-start"
          >
            <span>{starting ? "Đang tải câu hỏi..." : quizType === "remediation" ? "Bắt đầu luyện khắc phục" : "Bắt đầu luyện tập"}</span>
            <ChevronRight size={14} />
          </button>
          )}
        </div>

      </div>
    </div>
  );
}
