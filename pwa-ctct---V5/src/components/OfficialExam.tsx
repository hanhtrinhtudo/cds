import React, { useEffect, useState } from "react";
import { User, Exam, ExamAttempt, Question, QuestionType } from "../types";
import { AlertTriangle, ArrowLeft, Award, CheckCircle, ClipboardList, FileText, Timer } from "lucide-react";
import {
  ExamAnswerPayload,
  ExamWithBank,
  examService,
  SubmitExamPayload,
  toUiQuestion
} from "../services/examService";
import { permissionService } from "../services/permissionService";
import { reviewService, ReviewPack } from "../services/reviewService";
import { Alert, Button, EmptyState } from "./ui";
import { ExamCard } from "./product";
import { AppContainer, AppPage, AppStack } from "./layout";
import {
  cleanExamTitle,
  formatOptionText,
  formatPercentVi,
  progressPercent,
  stripLeadingQuestionNumber
} from "../utils/display";
import { scrollAppToTop } from "../utils/scroll";
import {
  audiencePriority,
  classifyAudienceFit,
  isDqtvTarget,
  isRegularForceTarget
} from "../utils/audience";

interface OfficialExamProps {
  user: User;
  userUnitName?: string;
  exams: Exam[];
  attempts: ExamAttempt[];
  allQuestions: Question[];
  onSaveExamAttempt: (attempt: ExamAttempt) => void;
  onSaveReview?: (review: ReviewPack) => void;
  activeExamArg: Exam | null;
  onClearExamArg: () => void;
  onNavigate: (tab: string, arg?: any) => void;
}

const sortedExamTargets = (exam: ExamWithBank) =>
  [...(exam.targets || [])].sort((a, b) => {
    const rank = (item: { key: string; label?: string }) =>
      isDqtvTarget(`${item.key} ${item.label || ""}`) ? 0 : isRegularForceTarget(`${item.key} ${item.label || ""}`) ? 2 : 1;
    return rank(a) - rank(b);
  });

const defaultExamTarget = (exam: ExamWithBank) => sortedExamTargets(exam)[0]?.key || "";
const examAudienceFit = (exam: ExamWithBank) =>
  classifyAudienceFit(exam.title, exam.description, exam.targets?.map(item => `${item.key} ${item.label || ""}`));

export default function OfficialExam({
  user,
  userUnitName,
  exams,
  attempts,
  onSaveExamAttempt,
  onSaveReview,
  activeExamArg,
  onClearExamArg,
  onNavigate
}: OfficialExamProps) {
  const [examMode, setExamMode] = useState<"list" | "runner" | "result">("list");
  const [selectedExam, setSelectedExam] = useState<ExamWithBank | null>(activeExamArg as ExamWithBank | null);
  const [activeAttempt, setActiveAttempt] = useState<ExamAttempt | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [runnerAnswers, setRunnerAnswers] = useState<Record<string, number[]>>({});
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [confirmSubmitModal, setConfirmSubmitModal] = useState(false);
  const [startingExamKey, setStartingExamKey] = useState<string | null>(null);
  const [fallback, setFallback] = useState(examService.wasFallbackUsed());
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedTargets, setSelectedTargets] = useState<Record<string, string>>({});
  const [lastReviewPack, setLastReviewPack] = useState<ReviewPack | null>(null);
  const [availableExams, setAvailableExams] = useState<ExamWithBank[]>(exams as ExamWithBank[]);
  const [mockApiUnavailable, setMockApiUnavailable] = useState(false);
  const [examsLoading, setExamsLoading] = useState(true);
  const [examsLoadError, setExamsLoadError] = useState(false);
  const [startError, setStartError] = useState("");
  const [showHistory, setShowHistory] = useState<Record<string, boolean>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingStartExam, setPendingStartExam] = useState<ExamWithBank | null>(null);
  const [confirmExitModal, setConfirmExitModal] = useState(false);

  useEffect(() => {
    let active = true;
    setExamsLoading(true);
    // Một nguồn lỗi không làm mất danh sách của nguồn còn lại.
    Promise.allSettled([examService.getMockExams(), examService.getOfficialExams()])
      .then(([mockResult, officialResult]) => {
        if (!active) return;
        const mockBanks = mockResult.status === "fulfilled" ? mockResult.value : [];
        const officialBanks = officialResult.status === "fulfilled" ? officialResult.value : [];
        const anyFailed = mockResult.status === "rejected" || officialResult.status === "rejected";
        const byId = new Map((exams as ExamWithBank[]).map(exam => [exam.bankId, exam]));
        const resolved = [...mockBanks, ...officialBanks].map(bank => byId.get(bank.bankId) || ({
          id: bank.bankId,
          bankId: bank.bankId,
          title: cleanExamTitle(bank.title),
          description: bank.mode === "mock" ? "Bài thi thử" : "Bài kiểm tra",
          topicIds: [],
          durationMinutes: Math.max(1, Math.ceil(bank.durationSec / 60)),
          questionCount: bank.totalOverride || bank.questionCount,
          startDate: bank.startAt || new Date(0).toISOString(),
          endDate: bank.endAt || new Date(8640000000000000).toISOString(),
          passingScore: 5,
          allowReview: true,
          status: bank.status === "open" ? "active" : bank.status === "closed" ? "expired" : "inactive",
          lifecycleStatus: bank.status === "open" ? "published" : "scheduled",
          createdBy: "legacy_apps_script",
          bankMode: bank.mode,
          bankStatus: bank.status,
          statusLabel: bank.statusLabel,
          startAtLocal: bank.startAtLocal,
          endAtLocal: bank.endAtLocal,
          durationSec: bank.durationSec,
          targets: bank.targets.map(item => typeof item === "string" ? { key: item, label: item } : item),
          folderId: bank.folderId,
          apiSource: bank.apiSource
        } as ExamWithBank));
        // Khử trùng cũ/mới theo nguồn+kỳ; giữ kỳ từ danh sách đã tải nếu
        // nguồn ngân hàng tạm lỗi để danh sách không trống giả.
        const seen = new Set<string>();
        const merged = [...resolved, ...(exams as ExamWithBank[])].filter(exam => {
          const key = `${exam.apiSource || exam.bankMode || ""}:${exam.bankId || exam.id}`;
          if (seen.has(key)) return false; seen.add(key); return true;
        });
        setAvailableExams(merged);
        setMockApiUnavailable(anyFailed || examService.hasMockApiError());
        setExamsLoadError(anyFailed && merged.length === 0);
      })
      .finally(() => active && setExamsLoading(false));
    return () => { active = false; };
  }, [exams, reloadKey]);

  useEffect(() => {
    if (!activeExamArg) return;
    const exam = activeExamArg as ExamWithBank;
    const alreadyAttempted = attempts.find(attempt => attempt.userId === user.id && attempt.examId === exam.id);
    setSelectedExam(exam);
    if (alreadyAttempted) {
      setActiveAttempt(alreadyAttempted);
      setExamMode("result");
    } else {
      void handleStartExam(exam);
    }
  }, [activeExamArg]);

  useEffect(() => {
    if (examMode !== "runner" || timeLeft <= 0) {
      if (timeLeft === 0 && examMode === "runner" && activeAttempt) void handleSubmitExam(true);
      return;
    }
    const timer = window.setInterval(() => setTimeLeft(previous => previous - 1), 1000);
    return () => window.clearInterval(timer);
  }, [timeLeft, examMode]);

  const handleStartExam = async (exam: ExamWithBank, confirmed = false) => {
    if (exam.bankMode === "mock" && !confirmed) { setPendingStartExam(exam); return; }
    setPendingStartExam(null);
    if (!permissionService.canTakeExams(user)) {
      setStartError("Chế độ xem trước hoặc tài khoản quản lý không làm bài kiểm tra. Chỉ tài khoản người học mới được bắt đầu và nộp bài.");
      return;
    }
    if (exam.bankStatus !== "open") return;
    const startKey = `${exam.apiSource}:${exam.bankId}`;
    if (startingExamKey) return;
    setStartingExamKey(startKey);
    setSubmitError("");
    setStartError("");
    try {
      const target = selectedTargets[startKey] || selectedTargets[exam.bankId] || defaultExamTarget(exam);
      const response = exam.apiSource === "mock"
        ? await examService.getMockExamQuestions(exam.bankId, target)
        : await examService.getExamQuestions(exam.bankId, target);
      const questions = response.questions.map(question => toUiQuestion(question, response.bankId));
      setFallback(exam.apiSource === "official" && examService.wasFallbackUsed());
      setExamQuestions(questions);
      setRunnerAnswers({});
      setCurrentQIdx(0);
      setDurationSec(Number(response.durationSec || exam.durationSec || 1800));
      setTimeLeft(Number(response.durationSec || exam.durationSec || 1800));
      setSelectedExam(exam);
      setExamMode("runner");
      scrollAppToTop();
      setActiveAttempt({
        id: `ea_${Date.now()}`,
        examId: exam.bankId,
        userId: user.id,
        startedAt: new Date().toISOString(),
        score: 0,
        correctCount: 0,
        wrongCount: 0,
        passed: false,
        status: "in_progress",
        answers: {}
      });
    } catch {
      setStartError("Chưa thể mở bài kiểm tra. Vui lòng thử lại khi kết nối ổn định.");
    } finally {
      setStartingExamKey(null);
    }
  };

  const handleOptionSelect = (questionId: string, optionIndex: number, type: QuestionType) => {
    setRunnerAnswers(previous => {
      const current = previous[questionId] || [];
      if (type !== QuestionType.MULTIPLE) return { ...previous, [questionId]: [optionIndex] };
      const next = current.includes(optionIndex) ? current.filter(index => index !== optionIndex) : [...current, optionIndex];
      return { ...previous, [questionId]: next };
    });
  };

  const buildAnswerDetail = (): ExamAnswerPayload[] => examQuestions.map((question, index) => {
    const chosen = runnerAnswers[question.id]?.[0] ?? -1;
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
      ok: chosen === correctIndex,
      topic: question.tags?.[0]
    };
  });

  const preserveReview = (payload: SubmitExamPayload, attemptId: string, score: number) => {
    const key = `ptkv_exam_review_${user.id}`;
    const record = { attemptId, bankId: payload.bankId, savedAt: new Date().toISOString(), answers: payload.answers, extra: payload.extra };
    try {
      const previous = JSON.parse(localStorage.getItem(key) || "[]");
      localStorage.setItem(key, JSON.stringify([record, ...(Array.isArray(previous) ? previous : [])].slice(0, 10)));
    } catch {
      localStorage.setItem(key, JSON.stringify([record]));
    }
    const reviewPack: ReviewPack = {
      sourceType: payload.extra?.mode === "mock" ? "mock" : "official",
      attemptId,
      title: String(payload.extra?.title || payload.bankId),
      submittedAt: new Date().toISOString(),
      score,
      total: payload.total,
      correct: payload.correct,
      wrong: payload.wrong,
      skip: payload.skip,
      answers: payload.answers.map(answer => ({
        ...answer,
        qid: answer.qid,
        explain: answer.topic ? `Chủ đề: ${answer.topic}` : ""
      }))
    };
    reviewService.saveReviewPack(reviewPack);
    onSaveReview?.(reviewPack);
    setLastReviewPack(reviewPack);
  };

  const handleSubmitExam = async (force = false) => {
    if (!selectedExam || !activeAttempt || examQuestions.length === 0) return;
    if (!force && !confirmSubmitModal) {
      setConfirmSubmitModal(true);
      return;
    }

    const detail = buildAnswerDetail();
    const correct = detail.filter(answer => answer.ok).length;
    const skip = detail.filter(answer => answer.chosen < 0).length;
    const wrong = detail.length - correct - skip;
    const spentSec = Math.max(0, durationSec - timeLeft);
    const payload: SubmitExamPayload = {
      action: "submit",
      attemptId: activeAttempt.id,
      bankId: selectedExam.bankId,
      userId: user.id,
      username: user.email,
      userName: user.fullName,
      userUnit: userUnitName || user.unitId,
      correct,
      wrong,
      skip,
      total: detail.length,
      spentSec,
      device: /Mobi|Android/i.test(navigator.userAgent) ? "mobile" : "desktop",
      userAgent: navigator.userAgent,
      answers: detail,
      extra: {
        mode: selectedExam.bankMode,
        apiSource: selectedExam.apiSource,
        title: selectedExam.title,
        target: selectedTargets[`${selectedExam.apiSource}:${selectedExam.bankId}`] || selectedTargets[selectedExam.bankId] || defaultExamTarget(selectedExam)
      }
    };

    if (selectedExam.bankId.startsWith("fallback_")) {
      setSubmitError("Bài kiểm tra hiện chưa thể ghi nhận kết quả. Vui lòng thử lại khi kết nối ổn định.");
      setConfirmSubmitModal(false);
      return;
    }

    let attemptId = activeAttempt.id;
    let submittedAt = new Date().toISOString();
    setSubmitError("");
    setSubmitting(true);
    try {
      const response = await examService.submitExamResult(payload);
      attemptId = response.attemptId || attemptId;
      submittedAt = response.ts || submittedAt;
    } catch (error) {
      const detail = error instanceof Error ? error.message.trim() : "";
      setSubmitError(detail ? `Không thể ghi nhận kết quả: ${detail.slice(0, 240)}. Vui lòng thử lại.` : "Không thể ghi nhận kết quả. Vui lòng thử lại.");
      setConfirmSubmitModal(false);
      return;
    } finally {
      setSubmitting(false);
    }

    const score = detail.length ? Number(((correct / detail.length) * 10).toFixed(1)) : 0;
    preserveReview(payload, attemptId, score);
    const finishedAttempt: ExamAttempt = {
      ...activeAttempt,
      id: attemptId,
      submittedAt,
      score,
      correctCount: correct,
      wrongCount: wrong,
      passed: score >= selectedExam.passingScore,
      status: "submitted",
      answers: runnerAnswers
    };
    onSaveExamAttempt(finishedAttempt);
    setActiveAttempt(finishedAttempt);
    setConfirmSubmitModal(false);
    setExamMode("result");
    scrollAppToTop();
  };

  const answeredQuestionCount = Object.values(runnerAnswers).filter(answer => answer.length > 0).length;
  const unansweredQuestionNumbers = examQuestions
    .map((question, index) => runnerAnswers[question.id]?.length ? null : index + 1)
    .filter((value): value is number => value !== null);
  const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const getUserAttempt = (examId: string) => activeAttempt?.examId === examId && activeAttempt.status !== "in_progress" ? activeAttempt : [...attempts].filter(attempt => attempt.userId === user.id && attempt.examId === examId && attempt.status !== "in_progress").sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)))[0];
  const handleBackToList = () => { setSelectedExam(null); setExamMode("list"); onClearExamArg(); scrollAppToTop(); };

  if (examMode === "runner" && selectedExam) {
    const currentQuestion = examQuestions[currentQIdx];
    if (!currentQuestion) return <div className="bg-white rounded-2xl p-6 text-center text-xs">Đang chuẩn bị bài kiểm tra...</div>;
    return (
      <AppPage variant="plain" id="exam-fullscreen-runner">
        <AppContainer bleed>
          <AppStack gap="md">
        {fallback && <Alert variant="warning" description="Không thể cập nhật nội dung mới. Đang hiển thị nội dung đã lưu." />}
        {submitError && <Alert variant="danger" title="Chưa nộp được bài" description={`${submitError}. Bài làm vẫn đang được giữ trên màn hình để thử lại.`} />}
        <div className="pixel-surface-flat flex min-h-11 items-center justify-between p-3">
          <div className="min-w-0"><span className="inline-flex px-2 py-0.5 bg-red-50 text-red-700 text-caption font-extrabold rounded uppercase">{selectedExam.bankMode === "mock" ? "Thi thử" : "Kiểm tra chính thức"}</span><h3 className="text-xs font-bold text-[var(--app-color-text-primary)] line-clamp-1 mt-0.5">{cleanExamTitle(selectedExam.title)}</h3></div>
          <div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => setConfirmExitModal(true)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-secondary)]">Thoát bài</button><div className="flex items-center gap-1 bg-red-700 text-white px-3 py-1.5 rounded-xl font-mono font-extrabold text-xs"><Timer size={13} />{formatTime(timeLeft)}</div></div>
        </div>
        <div className="flex items-center justify-between text-caption text-[var(--app-color-text-muted)] font-extrabold px-1" role="status"><span>Đã trả lời {answeredQuestionCount}/{examQuestions.length} · Còn {unansweredQuestionNumbers.length} câu trống</span><span>TIẾN ĐỘ {formatPercentVi(progressPercent(answeredQuestionCount, examQuestions.length))}</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`Đã trả lời ${answeredQuestionCount} trên ${examQuestions.length} câu`} aria-valuemin={0} aria-valuemax={examQuestions.length} aria-valuenow={answeredQuestionCount}><div className="h-full rounded-full bg-[var(--app-color-brand-primary)] transition-all" style={{ width: `${progressPercent(answeredQuestionCount, examQuestions.length)}%` }} /></div>
        <div className="pixel-surface space-y-3 p-3">
          <div><span className="inline-block px-1.5 py-0.5 bg-slate-100 text-[var(--app-color-text-secondary)] text-caption font-extrabold rounded uppercase">Câu {currentQIdx + 1} / {examQuestions.length}</span><h4 className="text-sm font-extrabold text-[var(--app-color-text-primary)] leading-snug mt-2">{stripLeadingQuestionNumber(currentQuestion.questionText)}</h4></div>
          <div className="space-y-2">
            {currentQuestion.options.map((option, index) => {
              const selected = runnerAnswers[currentQuestion.id]?.includes(index) || false;
              return <button key={index} type="button" aria-pressed={selected} onClick={() => handleOptionSelect(currentQuestion.id, index, currentQuestion.type)} className={`w-full p-3 rounded-2xl text-left text-xs transition min-h-[52px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] ${selected ? "bg-red-50 text-red-950 font-bold ring-1 ring-red-400" : "bg-slate-50 text-[var(--app-color-text-secondary)]"}`}><span className={`inline-flex w-5 h-5 mr-2.5 rounded-full items-center justify-center text-caption font-extrabold ${selected ? "bg-red-700 text-white" : "bg-white text-[var(--app-color-text-muted)]"}`}>{String.fromCharCode(65 + index)}</span>{formatOptionText(option, index)}</button>;
            })}
          </div>
          <div className="pt-1 flex justify-between gap-2.5">
            <button onClick={() => setCurrentQIdx(previous => Math.max(0, previous - 1))} disabled={currentQIdx === 0} className="px-4 py-3 bg-slate-100 disabled:opacity-40 text-xs font-bold rounded-xl">Câu trước</button>
            {currentQIdx < examQuestions.length - 1 ? <button onClick={() => setCurrentQIdx(previous => previous + 1)} className="px-4 py-3 bg-red-800 text-white text-xs font-bold rounded-xl">Câu tiếp theo</button> : <button onClick={() => setConfirmSubmitModal(true)} className="px-5 py-3 bg-red-700 text-white font-extrabold text-xs rounded-xl">Nộp bài</button>}
          </div>
        </div>
        <div className="pixel-surface space-y-2.5 p-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-bold text-[var(--app-color-text-muted)]" aria-label="Chú thích trạng thái câu hỏi">
            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-red-700" />Câu đang làm</span>
            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-green-200" />Đã trả lời</span>
            <span><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-slate-200" />Chưa trả lời</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-10">{examQuestions.map((question, index) => <button key={question.id} type="button" aria-label={`Câu ${index + 1}${runnerAnswers[question.id]?.length ? ", đã trả lời" : ", chưa trả lời"}`} aria-current={currentQIdx === index ? "true" : undefined} onClick={() => setCurrentQIdx(index)} className={`h-11 text-xs font-extrabold rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] ${currentQIdx === index ? "bg-red-700 text-white" : runnerAnswers[question.id]?.length ? "bg-green-50 text-green-800" : "bg-slate-50 text-[var(--app-color-text-muted)]"}`}>{index + 1}</button>)}</div>
        </div>
        {confirmExitModal && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><AlertTriangle size={32} className="text-red-600 mx-auto" /><h4 className="text-sm font-extrabold">Thoát bài đang làm?</h4><p className="text-xs text-[var(--app-color-text-muted)]">Bài làm hiện tại chưa được nộp và sẽ không ghi nhận kết quả.</p><div className="flex gap-2"><button onClick={() => setConfirmExitModal(false)} className="flex-1 py-3 bg-slate-100 rounded-xl text-xs font-bold">Tiếp tục làm</button><button onClick={() => { setConfirmExitModal(false); setActiveAttempt(null); setExamQuestions([]); setRunnerAnswers({}); handleBackToList(); }} className="flex-1 py-3 bg-red-700 text-white rounded-xl text-xs font-extrabold">Thoát, không nộp</button></div></div></div>}
        {confirmSubmitModal && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><AlertTriangle size={32} className="text-red-600 mx-auto" /><h4 className="text-sm font-extrabold">Xác nhận nộp bài?</h4><p className="text-xs text-[var(--app-color-text-muted)]">Đã trả lời {answeredQuestionCount}/{examQuestions.length} câu.{unansweredQuestionNumbers.length ? ` Câu chưa trả lời: ${unansweredQuestionNumbers.join(", ")}.` : " Tất cả câu đã có đáp án."}</p><div className="flex gap-2"><button disabled={submitting} onClick={() => setConfirmSubmitModal(false)} className="flex-1 py-3 bg-slate-100 disabled:opacity-50 rounded-xl text-xs font-bold">Rà soát lại</button><button disabled={submitting} onClick={() => void handleSubmitExam(true)} className="flex-1 py-3 bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold">{submitting ? "Đang nộp..." : "Nộp bài ngay"}</button></div></div></div>}
          </AppStack>
        </AppContainer>
      </AppPage>
    );
  }

  if (examMode === "result" && selectedExam) {
    const attempt = getUserAttempt(selectedExam.bankId);
    return (
      <AppPage variant="plain" id="exam-result-box">
        <AppContainer bleed>
          <AppStack gap="md">
        <div className="bg-white rounded-2xl p-3 flex justify-between"><button onClick={handleBackToList} className="flex items-center gap-1 text-xs font-extrabold text-red-800"><ArrowLeft size={16} />DANH SÁCH THI</button><span className="text-caption text-[var(--app-color-text-muted)] font-extrabold">KẾT QUẢ</span></div>
        {submitError && <Alert variant="warning" description={`Kết quả được giữ trên thiết bị để xem lại nhưng chưa được ghi nhận: ${submitError}`} />}
        <div className="pixel-surface space-y-3 p-3 text-center">
          <Award size={42} className={attempt?.passed ? "text-green-600 mx-auto" : "text-red-600 mx-auto"} />
          <div><h2 className="text-base font-extrabold">Kết quả {selectedExam.bankMode === "mock" ? "Thi thử" : "Kiểm tra chính thức"}</h2><p className="text-caption text-[var(--app-color-text-muted)] mt-1">{cleanExamTitle(selectedExam.title)}</p></div>
          <div className="p-2.5 rounded-2xl bg-slate-50 text-left text-caption text-[var(--app-color-text-secondary)] space-y-1">
            <p><span className="font-extrabold">Thời điểm nộp:</span> {attempt?.submittedAt ? new Date(attempt.submittedAt).toLocaleString("vi-VN") : "Chưa ghi nhận"}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl"><div><p className="text-caption uppercase text-[var(--app-color-text-muted)]">Kết luận</p><p className={attempt ? (attempt.passed ? "font-extrabold text-green-700" : "font-extrabold text-red-700") : "font-extrabold"}>{attempt ? (attempt.passed ? "ĐẠT" : "CHƯA ĐẠT") : "CHƯA CÓ KẾT QUẢ"}</p></div><div><p className="text-caption uppercase text-[var(--app-color-text-muted)]">Điểm</p><p className="font-extrabold">{attempt ? `${attempt.score}/10` : "Chưa có"}</p></div></div>
          <div className="text-left space-y-2">
            {examQuestions.map((question, index) => {
              const chosen = attempt?.answers[question.id]?.[0] ?? -1;
              const correct = question.correctAnswers[0] ?? -1;
              const ok = chosen === correct;
              return <div key={question.id} className="p-3 bg-slate-50 border rounded-2xl text-body-s space-y-1"><p className="font-bold">Câu {index + 1}. {stripLeadingQuestionNumber(question.questionText)}</p><p className={ok ? "text-green-700" : "text-red-700"}>{ok ? <CheckCircle size={12} className="inline mr-1" /> : <AlertTriangle size={12} className="inline mr-1" />}Đã chọn: {chosen >= 0 ? formatOptionText(question.options[chosen], chosen) : "Bỏ trống"}</p><p className="text-[var(--app-color-text-secondary)]">Đáp án đúng: {correct >= 0 ? formatOptionText(question.options[correct], correct) : "—"}</p><p className="text-[var(--app-color-text-muted)]">Chủ đề: {question.tags?.[0] || "—"}</p></div>;
            })}
          </div>
          <div className="grid grid-cols-1 gap-2">
            <button onClick={() => onNavigate("ranking", lastReviewPack)} className="w-full py-3 bg-red-700 text-white font-bold text-xs rounded-xl">Xem lại và giải thích</button>
            <button onClick={handleBackToList} className="w-full py-3 bg-slate-800 text-white font-bold text-xs rounded-xl">Trở lại danh sách</button>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => onNavigate("learning")} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-secondary)]">Ôn lại tài liệu</button>
              <button type="button" onClick={() => onNavigate("quiz")} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-secondary)]">Luyện trắc nghiệm</button>
            </div>
          </div>
        </div>
          </AppStack>
        </AppContainer>
      </AppPage>
    );
  }

  const grouped = [
    { mode: "mock", title: "Thi thử" },
    { mode: "exam", title: "Kiểm tra chính thức" }
  ];
  return (
    <AppPage variant="plain" id="official-exam-tab-content">
      <AppContainer bleed>
        <AppStack gap="xl">
      <header>
        <h2 className="text-2xl font-extrabold text-[var(--app-color-text-primary)]">Kiểm tra</h2>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Chọn kỳ đang mở để bắt đầu.</p>
      </header>
      {fallback && <Alert variant="warning" description="Không thể cập nhật nội dung mới. Đang hiển thị nội dung đã lưu." />}
      {mockApiUnavailable && !examsLoadError && <Alert variant="warning" description="Hiện chưa thể tải nội dung Thi thử. Vui lòng thử lại." />}
      {startError && <Alert variant="danger" title="Chưa mở được bài" description={startError} />}
      {examsLoading && (
        <div className="pixel-surface-flat p-5 text-center text-xs font-bold text-[var(--app-color-text-muted)]" role="status">
          Đang tải danh sách Thi thử và Kiểm tra chính thức...
        </div>
      )}
      {!examsLoading && examsLoadError && availableExams.length === 0 && (
        <EmptyState
          icon={<FileText size={24} />}
          title="Chưa tải được danh sách kiểm tra"
          description="Kết nối chưa ổn định nên chưa xác định được kỳ kiểm tra đang mở. Đồng chí có thể ôn trắc nghiệm, vào học tập và quay lại sau."
          action={<div className="flex flex-wrap justify-center gap-2"><Button type="button" variant="primary" size="sm" onClick={() => setReloadKey(key => key + 1)}>Tải lại danh sách</Button><Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Ôn trắc nghiệm</Button></div>}
        />
      )}
      {pendingStartExam && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><ClipboardList size={32} className="text-red-700 mx-auto" /><h4 className="text-sm font-extrabold">Bắt đầu thi thử?</h4><p className="text-xs text-[var(--app-color-text-muted)]">{cleanExamTitle(pendingStartExam.title)} · {pendingStartExam.questionCount} câu · {Math.ceil(pendingStartExam.durationSec / 60)} phút. Thời gian bắt đầu tính khi đồng chí xác nhận.</p><div className="flex gap-2"><button onClick={() => setPendingStartExam(null)} className="flex-1 py-3 bg-slate-100 rounded-xl text-xs font-bold">Chưa bắt đầu</button><button disabled={Boolean(startingExamKey)} onClick={() => void handleStartExam(pendingStartExam, true)} className="flex-1 py-3 bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold">{startingExamKey ? "Đang mở..." : "Bắt đầu"}</button></div></div></div>}
      {!examsLoading && !(examsLoadError && availableExams.length === 0) && grouped.map(group => {
        const statusOf = (exam: ExamWithBank) => {
          const now = Date.now();
          const startTime = new Date(exam.startDate).getTime();
          const endTime = new Date(exam.endDate).getTime();
          if (exam.bankStatus === "open" || (!exam.bankStatus && (exam.status === "active" || exam.lifecycleStatus === "published"))) return "active" as const;
          if (exam.bankStatus === "closed" || exam.bankStatus === "expired" || exam.status === "expired" || (exam.bankStatus && Number.isFinite(endTime) && endTime < now)) return "closed" as const;
          if (exam.bankStatus === "upcoming" || exam.bankStatus === "scheduled" || (Number.isFinite(startTime) && startTime > now)) return "scheduled" as const;
          return "unavailable" as const;
        };
        const statusOrder = { active: 0, scheduled: 1, unavailable: 2, closed: 3 } as const;
        const groupExams = availableExams
          .filter(exam => exam.bankMode === group.mode)
          .sort((a, b) => {
            const byStatus = statusOrder[statusOf(a)] - statusOrder[statusOf(b)];
            if (byStatus !== 0) return byStatus;
            const byAudience = audiencePriority(examAudienceFit(a)) - audiencePriority(examAudienceFit(b));
            if (byAudience !== 0) return byAudience;
            return new Date(b.startDate).getTime() - new Date(a.startDate).getTime();
          });
        const currentExams = groupExams.filter(exam => statusOf(exam) !== "closed");
        const historyExams = groupExams.filter(exam => statusOf(exam) === "closed");
        const renderExamCard = (exam: ExamWithBank) => {
          const attempt = getUserAttempt(exam.bankId);
          const cardStatus = statusOf(exam);
          const examKey = `${exam.apiSource}:${exam.bankId}`;
          return (
            <ExamCard
              key={examKey}
              title={cleanExamTitle(exam.title)}
              description={exam.description}
              mode={group.mode === "mock" ? "mock" : "exam"}
              status={cardStatus}
              statusLabel={cardStatus === "active" ? "Đang diễn ra" : cardStatus === "scheduled" ? "Sắp diễn ra" : cardStatus === "closed" ? "Đã kết thúc" : "Chưa mở"}
              durationMinutes={Math.ceil(exam.durationSec / 60)}
              questionCount={exam.questionCount}
              timeWindowLabel={`${exam.startAtLocal || new Date(exam.startDate).toLocaleString("vi-VN")} — ${exam.endAtLocal || new Date(exam.endDate).toLocaleString("vi-VN")}`}
              loading={startingExamKey === examKey}
              resultSummary={attempt ? (
                <Button
                  type="button"
                  onClick={event => {
                    event.stopPropagation();
                    setSelectedExam(exam);
                    setActiveAttempt(attempt);
                    setExamMode("result");
                    scrollAppToTop();
                  }}
                  variant="secondary"
                  size="sm"
                >
                  Xem kết quả
                </Button>
              ) : undefined}
              onStart={event => {
                event.stopPropagation();
                void handleStartExam(exam);
              }}
            />
          );
        };
        return (
          <section key={group.mode} className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h3 className="text-[17px] font-bold text-[var(--app-color-text-primary)]">{group.title}</h3>
              <p className="text-[13px] font-medium text-[var(--app-color-text-muted)]">{currentExams.length} kỳ đang/sắp mở · {historyExams.length} kỳ đã kết thúc</p>
            </div>
            {currentExams.length ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{currentExams.map(renderExamCard)}</div>
            ) : (
              <EmptyState
                variant={group.mode === "mock" ? "exam" : "default"}
                icon={<FileText size={24} />}
                title={group.mode === "mock" ? "Hiện chưa có kỳ thi thử đang hoặc sắp mở" : "Hiện chưa có kỳ kiểm tra chính thức đang hoặc sắp mở"}
                description={group.mode === "mock"
                  ? "Khi kỳ thi thử được mở, nội dung sẽ hiển thị tại đây. Trong lúc chờ, đồng chí có thể ôn trắc nghiệm hoặc học tài liệu."
                  : "Khi kỳ kiểm tra chính thức được mở, nội dung sẽ hiển thị tại đây. Trong lúc chờ, đồng chí có thể ôn trắc nghiệm hoặc học tài liệu."}
                action={(
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Ôn trắc nghiệm</Button>
                    <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("learning")}>Vào học tập</Button>
                  </div>
                )}
              />
            )}
            {historyExams.length > 0 && (
              <div className="pixel-surface-flat overflow-hidden">
                <button
                  type="button"
                  aria-expanded={Boolean(showHistory[group.mode])}
                  onClick={() => setShowHistory(previous => ({ ...previous, [group.mode]: !previous[group.mode] }))}
                  className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-extrabold text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-section)]"
                >
                  <span>Lịch sử {group.title.toLocaleLowerCase("vi")} đã kết thúc ({historyExams.length} kỳ)</span>
                  <span aria-hidden="true">{showHistory[group.mode] ? "Thu gọn" : "Mở lịch sử"}</span>
                </button>
                {showHistory[group.mode] && (
                  <div className="grid grid-cols-1 gap-3 border-t border-[var(--app-color-divider)] p-3 lg:grid-cols-2 xl:grid-cols-3">
                    {historyExams.map(renderExamCard)}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
