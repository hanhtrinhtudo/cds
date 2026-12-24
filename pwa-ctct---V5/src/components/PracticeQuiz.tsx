import React, { useState, useEffect } from "react";
import { User, LearningTopic, Question, LearningStatus, QuestionType, QuizAttempt } from "../types";
import { Award, CheckCircle, XCircle, HelpCircle, MessageSquare, ChevronRight } from "lucide-react";
import { reviewService, ReviewPack } from "../services/reviewService";
import { learningService } from "../services/learningService";
import {
  buildWeakPracticeQuestions,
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
  progressPercent,
  stripLeadingQuestionNumber
} from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";

interface PracticeQuizProps {
  user: User;
  topics: LearningTopic[];
  allQuestions: Question[];
  activeTopicArg: LearningTopic | null;
  onClearTopicArg: () => void;
  onSaveQuizAttempt: (attempt: QuizAttempt) => void;
  onSaveReview: (review: ReviewPack) => void;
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
    (!topic.editorialStatus || topic.editorialStatus === "approved" || topic.editorialStatus === "published") &&
    topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  allQuestions = allQuestions.filter((question, index) => allQuestions.findIndex(item => item.id === question.id) === index);
  const topicAudienceFit = (topic?: LearningTopic) =>
    classifyAudienceFit(topic?.title, topic?.description, topic?.category, topic?.tags, topic?.objective, topic?.content);
  const questionAudienceFit = (question: Question) => {
    const topic = topics.find(item => item.id === question.topicId);
    return classifyAudienceFit(question.questionText, question.explanation, question.tags, question.reference, topic?.title, topic?.tags);
  };
  const audienceSortedTopics = sortByAudiencePriority(topics, topicAudienceFit);
  const audienceSortedQuestions = sortByAudiencePriority(allQuestions, questionAudienceFit);

  // Config state
  const [quizMode, setQuizMode] = useState<"setup" | "running" | "ended">("setup");
  const [quizType, setQuizType] = useState<"topic" | "random" | "weak">("topic");
  const [selectedTopicId, setSelectedTopicId] = useState<string>((typeof activeTopicArg === "string" ? activeTopicArg : activeTopicArg?.id) || audienceSortedTopics[0]?.id || "");
  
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

  // Câu chưa đúng từ các bài đã nộp trên thiết bị: cơ sở thật cho chế độ khắc phục điểm yếu.
  const weakQuestions = buildWeakPracticeQuestions(reviewService.getReviewHistory(), audienceSortedQuestions, 10);
  const materialTopics = audienceSortedTopics.filter(topic => isMaterialTopicId(topic.id));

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

  const startQuiz = async (type: "topic" | "random" | "weak", topicId?: string) => {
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
          list = audienceSortedQuestions.filter(q => q.topicId === tId && isValidPracticeQuestion(q));
          source = topic ? `Nguồn câu hỏi: chuyên đề “${topic.title}”.` : "";
          if (!list.length) {
            setStartError("Chuyên đề này chưa có câu hỏi ôn tập. Đồng chí chọn chuyên đề khác hoặc vào Học tập.");
            return;
          }
        }
      } else if (type === "weak") {
        list = weakQuestions;
        source = "Nguồn câu hỏi: câu chưa đúng trong các bài đồng chí đã nộp trên thiết bị này.";
        if (!list.length) {
          setStartError("Chưa đủ dữ liệu để xác định điểm yếu: đồng chí chưa có câu sai/bỏ qua trong bài đã nộp trên thiết bị này. Hãy luyện theo chuyên đề hoặc luyện ngẫu nhiên trước.");
          return;
        }
      } else {
        let pool = audienceSortedQuestions;
        source = pool.length ? `Nguồn câu hỏi: bộ câu hỏi ôn tập hiện có (${pool.length} câu).` : "";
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

      setQuestions(list);
      setSourceLabel(source);
      setRunningTopicId(type === "topic" ? tId : "");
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
    if ((!selectedTopicId || !topics.some(topic => topic.id === selectedTopicId)) && audienceSortedTopics[0]) setSelectedTopicId(audienceSortedTopics[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics.length]);

  // Trigger topic-based setup from prop if activeTopicArg is set
  useEffect(() => {
    if (activeTopicArg) {
      const topicId = typeof activeTopicArg === "string" ? activeTopicArg : activeTopicArg.id;
      setQuizType("topic");
      setSelectedTopicId(topicId);
      void startQuiz("topic", topicId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTopicArg]);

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

  const handleCheckAnswer = () => {
    if (selectedAnswers.length === 0) return;

    const currentQ = questions[currentIdx];
    const isCorrect = currentQ.correctAnswers.length === selectedAnswers.length &&
      currentQ.correctAnswers.every(ans => selectedAnswers.includes(ans));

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
        return question.correctAnswers.length === submitted.length &&
          question.correctAnswers.every(answer => submitted.includes(answer));
      };
      const finalCorrect = questions.filter(isAnswerCorrect).length;
      const finalSkip = questions.filter(question => !(finalAnswers[question.id] || []).length).length;
      const finalWrong = questions.length - finalCorrect - finalSkip;
      const calculatedScore = Math.round((finalCorrect / questions.length) * 10);
      setQuizScore(calculatedScore);
      setQuizMode("ended");
      scrollAppToTop();

      // Save quiz attempt record to parent state
      const finalAttempt: QuizAttempt = {
        id: "qa_" + Date.now(),
        userId: user.id,
        quizType: quizType,
        topicId: quizType === "topic" ? (runningTopicId || selectedTopicId) : undefined,
        startedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(),
        score: calculatedScore,
        correctCount: finalCorrect,
        wrongCount: finalWrong,
        totalQuestions: questions.length,
        answers: finalAnswers,
        status: "submitted"
      };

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
          const correctIndex = question.correctAnswers[0] ?? -1;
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
            explain: cleanExplanation(question.explanation)
          };
        })
      };
      reviewService.saveReviewPack(reviewPack);
      onSaveReview(reviewPack);
      setLastReviewPack(reviewPack);
      onSaveQuizAttempt(finalAttempt);
    }
  };

  const isCurrentCorrect = () => {
    const currentQ = questions[currentIdx];
    if (!currentQ) return false;
    return currentQ.correctAnswers.length === selectedAnswers.length &&
      currentQ.correctAnswers.every(ans => selectedAnswers.includes(ans));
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
      <div className="space-y-4" id="quiz-runner-box">
        {/* Top Header Panel */}
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-[var(--app-color-text-secondary)]" role="status">Câu {currentIdx + 1}/{questions.length} · Đã trả lời {answeredCount}/{questions.length} · {formatPercentVi(percentage)}</p>
          <button type="button" onClick={handleExitQuiz} className="min-h-11 px-2 text-sm font-bold text-[var(--app-color-text-muted)] hover:text-[var(--app-color-text-primary)]">Thoát</button>
        </div>
        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden shadow-inner" role="progressbar" aria-label={`Đang ở câu ${currentIdx + 1} trên ${questions.length}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)}>
          <div className="h-full bg-[var(--app-color-brand-primary)] transition-all duration-300" style={{ width: `${percentage}%` }}></div>
        </div>

        {sourceLabel && <p className="text-xs font-medium text-[var(--app-color-text-muted)]">{sourceLabel}</p>}

        {/* Primary Question Container Card */}
        <div className="pixel-surface space-y-4 p-5">
          <div className="space-y-2">
            <h3 className="text-base font-bold text-[var(--app-color-text-primary)] leading-relaxed lg:text-lg">
              {stripLeadingQuestionNumber(currentQuestion.questionText) || formatQuestionText(currentQuestion.questionText)}
            </h3>
          </div>

          {/* Large touch-target option buttons */}
          <div className="space-y-2.5">
            {currentQuestion.options.map((option, idx) => {
              const isSelected = selectedAnswers.includes(idx);
              const isCorrectOpt = currentQuestion.correctAnswers.includes(idx);

              let optionStyle = "bg-slate-50 border-[var(--app-color-border)] text-[var(--app-color-text-secondary)] active:scale-98 hover:bg-slate-100/70";
              if (isSelected && !checkedAnswer) {
                optionStyle = "bg-[var(--brand-warm)] border-[var(--app-color-brand-primary)] text-[var(--app-color-brand-primary-dark)] font-bold app-shadow-low";
              } else if (checkedAnswer) {
                if (isCorrectOpt) {
                  optionStyle = "bg-green-100 border-green-500 text-green-950 font-extrabold app-shadow-low";
                } else if (isSelected && !isCorrectOpt) {
                  optionStyle = "bg-red-50 border-red-400 text-red-950 font-bold";
                } else {
                  optionStyle = "bg-slate-50/50 border-[var(--app-color-divider)] text-[var(--app-color-text-muted)] opacity-50";
                }
              }

              return (
                <button
                  key={idx}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleOptionClick(idx, currentQuestion.type)}
                  disabled={checkedAnswer}
                  className={`flex min-h-[52px] w-full cursor-pointer items-start gap-3 rounded-[10px] border p-4 text-left text-sm transition ${optionStyle}`}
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
              <div role="status" className={`p-3 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                isCurrentCorrect() ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"
              }`}>
                {isCurrentCorrect() ? (
                  <>
                    <CheckCircle size={15} className="text-green-600" />
                    <span>Chính xác.</span>
                  </>
                ) : (
                  <>
                    <XCircle size={15} className="text-red-600" />
                    <span>Chưa chính xác.</span>
                  </>
                )}
              </div>
            )}

            <div className="sticky bottom-2 z-20 flex items-center justify-end gap-3 rounded-[12px] border border-[var(--app-color-divider)] bg-[var(--app-color-surface)]/95 p-2 shadow-[0_10px_28px_rgba(10,23,43,.16)] backdrop-blur">
              {!checkedAnswer ? (
                <button
                  onClick={handleCheckAnswer}
                  disabled={selectedAnswers.length === 0}
                  className="w-full py-3 px-5 bg-[var(--app-color-brand-primary)] hover:bg-[var(--app-color-brand-primary-dark)] disabled:opacity-50 text-white font-extrabold text-xs rounded-xl transition shadow active:scale-95 cursor-pointer min-h-[44px]"
                  id="btn-quiz-check"
                >
                  Kiểm tra đáp án
                </button>
              ) : (
                <button
                  onClick={handleNext}
                  className="w-full py-3 px-5 bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs rounded-xl transition shadow active:scale-95 flex items-center justify-center gap-1 cursor-pointer min-h-[44px]"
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
            <div className="p-4 bg-amber-50/70 border border-amber-200/50 rounded-2xl space-y-2 motion-fade-in" id="quiz-explanation-box">
              <p className="text-caption font-extrabold uppercase tracking-widest text-amber-900 flex items-center gap-1">
                <HelpCircle size={13} />
                <span>Giải thích</span>
              </p>
              <p className="text-body-s text-[var(--app-color-text-secondary)] leading-relaxed font-medium">
                {cleanExplanation(currentQuestion.explanation) || "Đồng chí đối chiếu đáp án đúng với nội dung tài liệu học tập của chuyên đề."}
              </p>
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
    const finalScore = Math.round((correctCount / questions.length) * 10);
    const passed = finalScore >= 6;

    return (
      <div className="bg-white border border-[var(--app-color-divider)] rounded-2xl p-6 app-shadow-low text-center max-w-lg mx-auto space-y-6" id="quiz-ended-box">
        <div className="flex flex-col items-center gap-2">
          <div className={`p-4 rounded-full ${passed ? "bg-green-50 text-green-600" : "bg-orange-50 text-orange-600"}`}>
            <Award size={48} />
          </div>
          <h2 className="text-xl font-extrabold text-[var(--app-color-text-primary)]">Bài luyện tập hoàn tất!</h2>
        </div>

        {/* Scorecard */}
        <div className="grid grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-[var(--app-color-divider)]">
          <div>
            <p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase tracking-wide">Điểm</p>
            <p className={`text-2xl font-extrabold ${passed ? "text-green-700" : "text-orange-700"}`}>{finalScore}/10</p>
          </div>
          <div>
            <p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase tracking-wide">Số câu đúng</p>
            <p className="text-2xl font-extrabold text-[var(--app-color-text-primary)]">{correctCount}</p>
          </div>
          <div>
            <p className="text-caption text-[var(--app-color-text-muted)] font-bold uppercase tracking-wide">Số câu sai</p>
            <p className="text-2xl font-extrabold text-[var(--app-color-text-primary)]">{wrongCount}</p>
          </div>
        </div>

        <p className={`text-sm font-bold ${passed ? "text-green-700" : "text-orange-700"}`}>{passed ? "Đạt yêu cầu" : "Cần ôn lại"}</p>
        {startError && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{startError}</p>}

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-2 pt-2">
          <button
            onClick={() => {
              void startQuiz(quizType, runningTopicId || selectedTopicId);
            }}
            disabled={starting}
            className="flex-1 py-2 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white font-bold text-xs rounded-xl transition shadow cursor-pointer"
          >
            {starting ? "Đang tải câu hỏi..." : "Luyện tập lại bài này"}
          </button>

          <button
            onClick={() => onNavigate("aitutor", quizType === "topic" ? topics.find(t => t.id === (runningTopicId || selectedTopicId)) : null)}
            className="flex-1 py-2 bg-white hover:bg-slate-50 text-[var(--app-color-text-secondary)] border border-[var(--app-color-border)] font-bold text-xs rounded-xl transition flex items-center justify-center gap-1 cursor-pointer"
          >
            <MessageSquare size={14} className="text-[var(--app-color-brand-primary)]" />
            <span>Trao đổi với AI Chính trị viên về lỗi sai</span>
          </button>

          <button
            onClick={() => onNavigate("ranking", lastReviewPack)}
            className="flex-1 py-2 bg-white hover:bg-slate-50 text-[var(--app-color-text-secondary)] border border-[var(--app-color-border)] font-bold text-xs rounded-xl transition cursor-pointer"
          >
            Xem lại và giải thích
          </button>

          <button
            onClick={handleExitQuiz}
            className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-[var(--app-color-text-secondary)] font-bold text-xs rounded-xl transition cursor-pointer"
          >
            Về trang chủ tự luyện
          </button>
        </div>
      </div>
    );
  }

  // Mọi chuyên đề đều chọn được: chuyên đề tài liệu tải câu hỏi khi bắt đầu,
  // chuyên đề thường dùng bộ câu hỏi hiện có. Không thay câu của chuyên đề khác.
  const selectedIsMaterial = isMaterialTopicId(selectedTopicId);
  const topicPoolCount = allQuestions.filter(question => question.topicId === selectedTopicId).length;
  const canStart = !starting && (
    quizType === "topic"
      ? selectedIsMaterial || topicPoolCount > 0
      : quizType === "weak"
        ? weakQuestions.length > 0
        : allQuestions.length > 0 || materialTopics.length > 0
  );
  const previewText = quizType === "topic"
    ? selectedIsMaterial
      ? "Câu hỏi ôn tập của tài liệu đã chọn sẽ được tải khi bắt đầu · Có giải thích sau mỗi câu"
      : topicPoolCount
        ? `${topicPoolCount} câu · Có giải thích sau mỗi câu`
        : "Chuyên đề này chưa có câu hỏi. Đồng chí chọn chuyên đề khác hoặc vào Học tập."
    : quizType === "weak"
      ? weakQuestions.length
        ? `${weakQuestions.length} câu chưa đúng trong bài đã nộp trên thiết bị này · Có giải thích sau mỗi câu`
        : "Chưa đủ dữ liệu điểm yếu trên thiết bị này. Đồng chí luyện theo chuyên đề hoặc luyện ngẫu nhiên trước."
      : allQuestions.length
        ? `Tối đa ${Math.min(4, allQuestions.length)} câu ngẫu nhiên từ bộ câu hỏi ôn tập hiện có (${allQuestions.length} câu) · Có giải thích sau mỗi câu`
        : materialTopics.length
          ? "Câu hỏi ngẫu nhiên từ câu ôn tập của các tài liệu học tập, tải khi bắt đầu · Có giải thích sau mỗi câu"
          : "Hiện chưa có câu hỏi ôn tập. Đồng chí vào Học tập để nghiên cứu tài liệu và quay lại sau.";

  // Setup view / Selection view
  return (
    <div className="space-y-6" id="quiz-setup-view">
      <header>
        <h2 className="text-2xl font-bold text-[var(--app-color-text-primary)]">Luyện tập</h2>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Chọn nội dung và bắt đầu.</p>
      </header>

      <div className="w-full">
        {/* Setup Configuration Card */}
        <div className="pixel-surface space-y-4 p-4 lg:p-5">

          {/* Mode selections */}
          <div className="space-y-2">
            <label className="block text-sm font-semibold text-[var(--app-color-text-secondary)]">Hình thức tự luyện</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                aria-pressed={quizType === "topic"}
                onClick={() => setQuizType("topic")}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "topic"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-slate-50 border-[var(--app-color-border)] hover:bg-slate-100 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Luyện theo chuyên đề</span>
              </button>

              <button
                type="button"
                aria-pressed={quizType === "random"}
                onClick={() => setQuizType("random")}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "random"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-slate-50 border-[var(--app-color-border)] hover:bg-slate-100 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Luyện ngẫu nhiên</span>
              </button>

              <button
                type="button"
                aria-pressed={quizType === "weak"}
                onClick={() => setQuizType("weak")}
                className={`p-3 rounded-xl border text-left transition flex flex-col gap-1 cursor-pointer ${
                  quizType === "weak"
                    ? "bg-[var(--brand-warm)] border-[var(--app-color-brand-gold)] text-[var(--app-color-brand-primary-dark)] font-medium"
                    : "bg-slate-50 border-[var(--app-color-border)] hover:bg-slate-100 text-[var(--app-color-text-secondary)]"
                }`}
              >
                <span className="text-sm font-semibold">Khắc phục điểm yếu</span>
              </button>
            </div>
          </div>

          {/* Topic Selector */}
          {quizType === "topic" && (
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-[var(--app-color-text-secondary)]">Chuyên đề học tập</label>
              <select
                value={selectedTopicId}
                onChange={(e) => setSelectedTopicId(e.target.value)}
                className="w-full p-2.5 bg-slate-50 border border-[var(--app-color-border)] rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-red-800 transition"
              >
                {audienceSortedTopics.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <p className="text-sm text-[var(--app-color-text-secondary)]">{previewText}</p>

          {startError && (
            <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {startError}
            </p>
          )}
          <button
            onClick={() => void startQuiz(quizType)}
            disabled={!canStart}
            className="flex min-h-11 w-full items-center justify-center gap-1 rounded-[10px] bg-[var(--app-color-brand-primary)] px-5 py-2.5 text-[15px] font-semibold text-white transition hover:bg-[var(--app-color-brand-primary-dark)] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 sm:w-auto"
            id="btn-quiz-start"
          >
            <span>{starting ? "Đang tải câu hỏi..." : "Bắt đầu luyện tập"}</span>
            <ChevronRight size={14} />
          </button>
        </div>

      </div>
    </div>
  );
}
