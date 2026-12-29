import React, { useEffect, useRef, useState } from "react";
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
import { formatViDateTime, formatViScore } from "../utils/display";
import { attemptScore, classifyOfficialScore, dedupeAttempts, examAssessmentType, examAvailability, isOfficialPass, resolveAttemptKind, roundScore } from "../utils/assessment";
import { learningService } from "../services/learningService";
import {
  canReviewExamAnswers, examDraftKey, examInLearnerAudience, LEARNER_EXAM_KIND_LABELS,
  learnerExamKind, parseExamDraft, remediationAssignmentsForLearner, remainingExamSeconds
} from "../utils/learnerReview";
import { LearningAssignment } from "../types";
import { dedupeExamsByBusinessKey, examAliasIds, examBusinessKey, examMatchesId, examStartBlockReason, isBackendExamRow, mergeExamLists } from "../utils/examBankLoad";
import { examWindowLabel, examWindowRangeLabel, examWindowTime, normalizeExamWindowValue, resolveExamQuestionCount } from "../utils/examMeta";
import { eligibleExamTargets, examEligibleForLearner } from "../utils/examEligibility";
import type { LoadState } from "../utils/loadState";
import { canStartOfficialExam, examHistoryDisplay } from "../utils/examHistoryLoad";

interface OfficialExamProps {
  user: User;
  userUnitName?: string;
  exams: Exam[];
  attempts: ExamAttempt[];
  /** Full per-source state (R05B): undefined=chưa tải, loading, success/empty=đã xác minh, error/stale=chưa xác minh. */
  examHistoryLoadState?: LoadState<ExamAttempt[]>;
  onRetryExamHistory?: () => void;
  allQuestions: Question[];
  onSaveExamAttempt: (attempt: ExamAttempt) => void;
  onSaveReview?: (review: ReviewPack) => void;
  activeExamArg: any;
  onClearExamArg: () => void;
  onNavigate: (tab: string, arg?: any) => void;
}

const sortedExamTargets = (exam: ExamWithBank) =>
  [...(Array.isArray(exam?.targets) ? exam.targets : [])].filter(Boolean).sort((a, b) => {
    const rank = (item: { key: string; label?: string }) =>
      isDqtvTarget(`${item.key} ${item.label || ""}`) ? 0 : isRegularForceTarget(`${item.key} ${item.label || ""}`) ? 2 : 1;
    return rank(a) - rank(b);
  });

type UiExam = ExamWithBank & { backendExam?: boolean };
const defaultExamTarget = (exam: ExamWithBank) => sortedExamTargets(exam)[0]?.key || "";
/** R02: diện đối tượng dùng chung một quy tắc với Trang chủ/backend
 *  (examEligibility): target key rỗng là file chung không hạn chế,
 *  target có key theo diện + allowedUnits mới hạn chế; tài khoản chưa
 *  ghi nhóm lực lượng không thuộc diện kỳ hạn chế. */
const eligibleTargets = (exam: ExamWithBank, user: User, unitName?: string) =>
  eligibleExamTargets(exam, { ...user, unitName });
const examAudienceFit = (exam: ExamWithBank) =>
  classifyAudienceFit(exam.title, exam.description, exam.targets?.map(item => `${item.key} ${item.label || ""}`));

export default function OfficialExam({
  user,
  userUnitName,
  exams: examsProp,
  attempts: attemptsProp,
  examHistoryLoadState,
  onRetryExamHistory,
  onSaveExamAttempt,
  onSaveReview,
  activeExamArg,
  onClearExamArg,
  onNavigate
}: OfficialExamProps) {
  const exams = Array.isArray(examsProp) ? examsProp.filter(Boolean) : [];
  const attempts = Array.isArray(attemptsProp) ? attemptsProp.filter(Boolean) : [];
  const historyDisplay = examHistoryDisplay(examHistoryLoadState);
  const [examMode, setExamMode] = useState<"list" | "runner" | "result">("list");
  const [selectedExam, setSelectedExam] = useState<UiExam | null>(activeExamArg?.title ? activeExamArg as UiExam : null);
  const [activeAttempt, setActiveAttempt] = useState<ExamAttempt | null>(null);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [runnerAnswers, setRunnerAnswers] = useState<Record<string, number[]>>({});
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [confirmSubmitModal, setConfirmSubmitModal] = useState(false);
  const [startingExamKey, setStartingExamKey] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedTargets, setSelectedTargets] = useState<Record<string, string>>({});
  const [lastReviewPack, setLastReviewPack] = useState<ReviewPack | null>(null);
  const [availableExams, setAvailableExams] = useState<UiExam[]>([]);
  const [sourceErrors, setSourceErrors] = useState<{ mock: boolean; official: boolean }>({ mock: false, official: false });
  const [examsLoading, setExamsLoading] = useState(true);
  const [examsLoadError, setExamsLoadError] = useState(false);
  const [startError, setStartError] = useState("");
  const [showHistory, setShowHistory] = useState<Record<string, boolean>>({});
  const [reloadKey, setReloadKey] = useState(0);
  const [pendingStartExam, setPendingStartExam] = useState<UiExam | null>(null);
  const submittingRef = useRef(false);
  const autoStartArgRef = useRef<any>(null);
  const [lastResult, setLastResult] = useState<{ correct: number; wrong: number; skip: number; total: number } | null>(null);
  const [confirmExitModal, setConfirmExitModal] = useState(false);
  // Escape đóng hộp xác nhận (trừ lúc đang nộp bài) để quay lại rà soát.
  useEffect(() => {
    if (!confirmSubmitModal && !confirmExitModal && !pendingStartExam) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (confirmSubmitModal && !submittingRef.current) setConfirmSubmitModal(false);
      else if (confirmExitModal) setConfirmExitModal(false);
      else if (pendingStartExam && !startingExamKey) setPendingStartExam(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmSubmitModal, confirmExitModal, pendingStartExam, startingExamKey]);
  const [remediationTasks, setRemediationTasks] = useState<LearningAssignment[]>([]);
  const [completedRemediation, setCompletedRemediation] = useState<LearningAssignment[]>([]);
  const [draftNotice, setDraftNotice] = useState("");
  const [isOnline, setIsOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const [reviewDetail, setReviewDetail] = useState<any>(null);
  const [reviewError, setReviewError] = useState("");

  const examsPropKey = exams.map(exam => `${exam.id}:${(exam as ExamWithBank).bankStatus || exam.status}:${exam.lifecycleStatus || ""}:${exam.startDate}:${exam.endDate}`).join("|");
  useEffect(() => {
    let active = true;
    // Tải lại (kể cả sau lỗi) là đang tải: danh sách đã có vẫn giữ trên
    // màn hình, nhưng nhóm chưa có kỳ không hiện trạng thái trống/số 0
    // như kết quả đã xác nhận trong lúc chờ máy chủ.
    setExamsLoading(true);
    // Kỳ từ máy chủ ứng dụng (không có bankId Apps Script) giữ nguyên;
    // kỳ ngân hàng Apps Script chỉ lấy từ lần tải tươi này — nguồn lỗi
    // thì báo lỗi + tải lại, không lặng lẽ dùng danh sách cũ/thay thế.
    // exams prop also carries Apps Script bank rows (getExams merges
    // banks); those start via bank startAttempt, not backendExam path.
    const backendExams: UiExam[] = (exams as ExamWithBank[])
      .filter(exam => isBackendExamRow(exam) && examInLearnerAudience(exam, user))
      .map(exam => ({
        ...exam, bankId: exam.id, backendExam: true,
        bankMode: examAssessmentType(exam) === "mock" ? "mock" : "exam",
        bankStatus: examAvailability(exam).status === "active" ? "open" : examAvailability(exam).status,
        statusLabel: "", startDate: normalizeExamWindowValue(exam.startDate), endDate: normalizeExamWindowValue(exam.endDate), startAtLocal: examWindowLabel(exam.startDate), endAtLocal: examWindowLabel(exam.endDate),
        durationSec: Math.max(0, Number(exam.durationMinutes || 0) * 60),
        targets: [], apiSource: examAssessmentType(exam) === "mock" ? "mock" : "official"
      } as UiExam));
    Promise.allSettled([examService.getMockExams(), examService.getOfficialExams()])
      .then(([mockResult, officialResult]) => {
        if (!active) return;
        const banks = [
          ...(mockResult.status === "fulfilled" ? mockResult.value : []),
          ...(officialResult.status === "fulfilled" ? officialResult.value : [])
        ];
        const resolved: UiExam[] = banks.map(bank => ({
          id: bank.bankId, bankId: bank.bankId, title: cleanExamTitle(bank.title),
          description: bank.mode === "mock" ? "Bài thi thử" : "Bài kiểm tra",
          topicIds: [], durationMinutes: Math.max(1, Math.ceil(bank.durationSec / 60)),
          questionCount: resolveExamQuestionCount(bank).count ?? 0,
          totalOverride: bank.totalOverride ?? null,
          configuredQuestionCount: bank.configuredQuestionCount ?? bank.totalOverride ?? null,
          actualQuestionCount: bank.actualQuestionCount ?? bank.questionCount ?? null,
          eligibleQuestionCount: bank.eligibleQuestionCount,
          questionCountValid: bank.questionCountValid,
          startDate: normalizeExamWindowValue(bank.startAt),
          endDate: normalizeExamWindowValue(bank.endAt),
          passingScore: 5, allowReview: bank.allowReview === true,
          status: bank.status === "open" ? "active" : bank.status === "closed" ? "expired" : "inactive",
          lifecycleStatus: bank.status === "open" ? "published" : bank.status === "closed" ? "archived" : "scheduled",
          assessmentType: bank.apiSource === "mock" ? "mock" : "official",
          createdBy: "legacy_apps_script", bankMode: bank.mode, bankStatus: bank.status,
          statusLabel: bank.statusLabel, startAtLocal: examWindowLabel(bank.startAt, bank.startAtLocal), endAtLocal: examWindowLabel(bank.endAt, bank.endAtLocal),
          durationSec: bank.durationSec,
          targets: bank.targets.map(item => typeof item === "string" ? { key: item, label: item } : item),
          allowedUnits: Array.isArray(bank.allowedUnits) ? bank.allowedUnits : [],
          folderId: bank.folderId, apiSource: bank.apiSource
        } as UiExam));
        // One card per business kỳ across sources (backend + bank, mock
        // + official); source is delivery, not identity.
        const merged = dedupeExamsByBusinessKey([...resolved, ...backendExams]);
        const anySourceFailed = mockResult.status === "rejected" || officialResult.status === "rejected";
        // BUG-B3-02 preserve loaded: a failed reload merges over the
        // list already on screen instead of blanking it to zero; only a
        // fully successful load replaces it (removals then reflect).
        setAvailableExams(previous => anySourceFailed ? mergeExamLists(previous, merged) : merged);
        setSourceErrors({ mock: mockResult.status === "rejected", official: officialResult.status === "rejected" });
        setExamsLoadError(mockResult.status === "rejected" && officialResult.status === "rejected" && merged.length === 0 && availableExams.length === 0);
      })
      .finally(() => active && setExamsLoading(false));
    return () => { active = false; };
  }, [examsPropKey, reloadKey]);

  useEffect(() => {
    let active = true;
    learningService.getMyAssignments()
      .then(items => {
        if (!active) return;
        setRemediationTasks(remediationAssignmentsForLearner(items, user.id));
        setCompletedRemediation(items.filter(item => item.remediation && item.participantStatus === "completed" &&
          item.assignedToUserId === user.id));
      })
      .catch(() => { /* danh sách kỳ vẫn tải độc lập; nhiệm vụ lỗi không giả trống ở khu vực Ôn tập */ });
    const updateOnline = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => { active = false; window.removeEventListener("online", updateOnline); window.removeEventListener("offline", updateOnline); };
  }, [user.id]);

  useEffect(() => {
    if (!activeExamArg || examsLoading || autoStartArgRef.current === activeExamArg) return;
    // R05B: deep-link không tự mở kỳ chính thức trước khi lịch sử được máy chủ xác minh.
    if (!historyDisplay.verified && examAssessmentType(activeExamArg) !== "mock") return;
    autoStartArgRef.current = activeExamArg;
    // Deep-link context is only an id: the startable exam must be the row
    // from the freshly loaded, audience-filtered list, never the stale
    // object carried in navigation state.
    const wantedId = String(activeExamArg.examId || activeExamArg.bankId || activeExamArg.id || "");
    const exam = availableExams.find(item => examMatchesId(item, wantedId)) as UiExam | undefined;
    const alreadyAttempted = attempts.find(attempt => attempt.userId === user.id
      && attempt.examId === wantedId && attempt.status !== "in_progress"
      && resolveAttemptKind(attempt, exams) === "official");
    if (!exam) {
      if (alreadyAttempted && activeExamArg.title) {
        setSelectedExam(activeExamArg as UiExam);
        setActiveAttempt(alreadyAttempted);
        setExamMode("result");
      } else if (wantedId) {
        setStartError("Kỳ kiểm tra này không còn trong danh sách vừa tải từ máy chủ hoặc không thuộc diện của đồng chí. Đồng chí tải lại danh sách trước khi bắt đầu.");
      }
      return;
    }
    setSelectedExam(exam);
    if (alreadyAttempted && examAssessmentType(exam) === "official") {
      setActiveAttempt(alreadyAttempted);
      setExamMode("result");
    } else {
      void handleStartExam(exam);
    }
  }, [activeExamArg, availableExams, examsLoading, historyDisplay.verified]);

  useEffect(() => {
    if (examMode !== "runner" || timeLeft <= 0) {
      if (timeLeft === 0 && examMode === "runner" && activeAttempt) void handleSubmitExam(true);
      return;
    }
    const timer = window.setInterval(() => setTimeLeft(previous => previous - 1), 1000);
    return () => window.clearInterval(timer);
  }, [timeLeft, examMode]);

  // Giữ bài đang làm: nháp đáp án trên thiết bị (không phải kết quả) +
  // lưu tạm lên máy chủ với kỳ backend để đổi thiết bị/mất mạng vẫn còn bài.
  useEffect(() => {
    if (examMode !== "runner" || !selectedExam || !activeAttempt) return;
    const examKey = `${selectedExam.backendExam ? "backend" : selectedExam.apiSource}:${selectedExam.bankId || selectedExam.id}`;
    try {
      localStorage.setItem(examDraftKey(user.id, examKey), JSON.stringify({
        userId: user.id, examKey, attemptId: activeAttempt.id,
        answers: runnerAnswers, currentQIdx, savedAt: new Date().toISOString()
      }));
    } catch { /* nháp thiết bị không chặn làm bài */ }
    if (!selectedExam.backendExam || !isOnline) return;
    const timer = window.setTimeout(() => {
      examService.saveExamDraft({ ...activeAttempt, answers: runnerAnswers }).catch(() => {
        setDraftNotice("Chưa lưu tạm được lên máy chủ; đáp án vẫn giữ trên thiết bị này để thử lại khi có mạng.");
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [runnerAnswers, currentQIdx, examMode, selectedExam, activeAttempt, isOnline, user.id]);

  const handleStartExam = async (exam: UiExam, confirmed = false, remediationAssignmentId?: string, retakeAuthorized = false) => {
    const mode = examAssessmentType(exam);
    if (mode === "mock" && !confirmed) { setPendingStartExam(exam); return; }
    setPendingStartExam(null);
    if (mode === "official" && !historyDisplay.verified) {
      setStartError(historyDisplay.canRetry
        ? "Chưa xác minh được lịch sử kiểm tra từ máy chủ; đồng chí thử lại tải lịch sử trước khi bắt đầu."
        : "Đang xác minh lịch sử kiểm tra…");
      return;
    }
    if (!permissionService.canTakeExams(user)) {
      setStartError("Chế độ xem trước hoặc tài khoản quản lý không làm bài kiểm tra. Chỉ tài khoản người học mới được bắt đầu và nộp bài.");
      return;
    }
    const availability = examAvailability(exam);
    if (availability.status !== "active") { setStartError(availability.reason); return; }
    // EXAM-02: stale/preserved rows (backend included) and deep-link
    // objects outside the fresh list are display-only, never startable.
    const blockReason = examStartBlockReason({
      exam, mode, sourceErrors, examsLoading,
      inFreshList: availableExams.some(item => examMatchesId(item, examBusinessKey(exam)))
    });
    if (blockReason) { setStartError(blockReason); return; }
    if (!examInLearnerAudience(exam, user)) {
      setStartError("Kỳ kiểm tra này không thuộc diện đối tượng của đồng chí.");
      return;
    }
    // Kiểm tra chính thức một lượt: đã có kết quả thì xem kết quả/lịch sử,
    // kiểm tra lại đi qua hồ sơ phúc tra, không tự mở lượt mới. Thi thử
    // được làm lại để ôn luyện.
    if (mode === "official" && !remediationAssignmentId && !retakeAuthorized) {
      const done = dedupeAttempts(attempts).find(attempt => attempt.userId === user.id && examAliasIds(exam).includes(attempt.examId) && attempt.status !== "in_progress" && !attempt.remediationAssignmentId);
      if (done) { setSelectedExam(exam); setActiveAttempt(done); setExamQuestions([]); setReviewDetail(null); setExamMode("result"); scrollAppToTop(); return; }
    }
    const startKey = `${exam.backendExam ? "backend" : exam.apiSource}:${exam.bankId}`;
    if (startingExamKey) return;
    const targets = eligibleTargets(exam, user, userUnitName);
    if (!examEligibleForLearner(exam, { ...user, unitName: userUnitName })) {
      setStartError("Kỳ kiểm tra này không thuộc diện đối tượng của đồng chí.");
      return;
    }
    const target = selectedTargets[startKey] || selectedTargets[exam.bankId] || targets[0]?.key || "";
    if (targets.length > 1 && !target) { setStartError("Đồng chí chọn đúng diện đối tượng trước khi bắt đầu."); return; }
    if (target && targets.length && !targets.some(item => item.key === target)) {
      setStartError("Diện đối tượng đã chọn không thuộc phạm vi của đồng chí.");
      return;
    }
    // R01: số câu chưa xác định/0/lệch cấu hình thì không mở được, kể cả
    // deep-link; số câu phân giải theo đúng diện đã chọn.
    const countResolution = resolveExamQuestionCount(exam, target);
    if (!countResolution.valid || countResolution.count === null) {
      setStartError(countResolution.blockReason || "Chưa xác định được số câu của kỳ.");
      return;
    }
    setStartingExamKey(startKey);
    setSubmitError("");
    setStartError("");
    try {
      if (exam.backendExam) {
        // Kỳ của máy chủ ứng dụng: máy chủ mở lượt, giữ câu hỏi/đáp án và
        // chấm điểm; giao diện không tự chấm, không lưu kết quả chính thức
        // ở thiết bị.
        const attempt = await examService.startExam(exam.id, remediationAssignmentId, countResolution.count);
        const detail = await examService.getExamById(exam.id);
        const questions = (detail.questions || []).map(question => ({ ...question, correctAnswers: question.correctAnswers || [] }));
        if (!questions.length) throw new Error("Ngân hàng đề chưa có câu hỏi cho kỳ này.");
        if (questions.length !== countResolution.count)
          throw new Error(`Số câu máy chủ cấp (${questions.length} câu) không khớp số câu của kỳ (${countResolution.count} câu); chưa mở bài.`);
        const examKey = `backend:${exam.id}`;
        const draft = parseExamDraft(localStorage.getItem(examDraftKey(user.id, examKey)), user.id, examKey);
        const serverSavedAt = Date.parse(String((attempt as any).updatedAt || (attempt as any).draftSavedAt || ""));
        const draftSavedAt = Date.parse(String(draft?.savedAt || ""));
        const restoredAnswers = draft && draft.attemptId === attempt.id && Object.keys(draft.answers).length &&
          !(Number.isFinite(serverSavedAt) && Number.isFinite(draftSavedAt) && serverSavedAt > draftSavedAt)
          ? draft.answers : (attempt.answers || {});
        setDraftNotice(Object.keys(restoredAnswers).length
          ? "Đã khôi phục bài đang làm dở (đáp án đã chọn) của đúng lượt này; thời gian tính từ lúc máy chủ mở lượt."
          : "");
        setExamQuestions(questions);
        setRunnerAnswers(restoredAnswers as Record<string, number[]>);
        setCurrentQIdx(Math.min(draft?.attemptId === attempt.id ? draft.currentQIdx : 0, questions.length - 1));
        const seconds = Math.max(60, Number(exam.durationMinutes || 0) * 60 || 1800);
        setDurationSec(seconds);
        setTimeLeft(remainingExamSeconds(attempt.startedAt, seconds));
        setSelectedExam(exam); setExamMode("runner"); scrollAppToTop();
        setActiveAttempt({ ...attempt, examId: exam.id, assessmentType: mode, remediationAssignmentId: attempt.remediationAssignmentId || remediationAssignmentId });
        return;
      }
      const response = exam.apiSource === "mock"
        ? await examService.getMockExamQuestions(exam.bankId, target, countResolution.count)
        : await examService.getExamQuestions(exam.bankId, target, countResolution.count);
      const questions = response.questions.map(question => toUiQuestion(question, response.bankId, mode));
      const examKey = `${exam.apiSource}:${exam.bankId}`;
      const draft = parseExamDraft(localStorage.getItem(examDraftKey(user.id, examKey)), user.id, examKey);
      const questionIds = new Set(questions.map(question => question.id));
      const serverAnswers = (response as any).answers && typeof (response as any).answers === "object" ? (response as any).answers : {};
      const restoredAnswers = Object.keys(serverAnswers).length
        ? Object.fromEntries(Object.entries(serverAnswers).filter(([questionId]) => questionIds.has(questionId)))
        : draft
          ? Object.fromEntries(Object.entries(draft.answers).filter(([questionId]) => questionIds.has(questionId)))
          : {};
      setDraftNotice(Object.keys(restoredAnswers).length
        ? "Đã khôi phục đáp án đã chọn của bài đang làm dở trên thiết bị này; bài chưa nộp và chưa có kết quả."
        : "");
      setExamQuestions(questions);
      setRunnerAnswers(restoredAnswers as Record<string, number[]>);
      setCurrentQIdx(Math.min(draft?.currentQIdx || 0, Math.max(0, questions.length - 1)));
      const bankSeconds = Number(response.durationSec || exam.durationSec || 1800);
      setDurationSec(bankSeconds);
      setTimeLeft(response.startedAt ? remainingExamSeconds(response.startedAt, bankSeconds) : bankSeconds);
      setSelectedExam(exam);
      setExamMode("runner");
      scrollAppToTop();
      if (!response.attemptId) throw new Error("Máy chủ chưa xác nhận mã lượt làm bài; chưa mở bài để tránh nộp không có lượt.");
      setActiveAttempt({
        // Chỉ mã lượt máy chủ xác nhận; không tự tạo mã ở thiết bị.
        id: response.attemptId,
        examId: exam.bankId,
        userId: user.id,
        startedAt: response.startedAt || new Date().toISOString(),
        score: 0, correctCount: 0, wrongCount: 0, passed: false,
        status: "in_progress", answers: {}, assessmentType: mode,
        totalQuestions: questions.length, questionIds: questions.map(q => q.id)
      });
    } catch (error) {
      setStartError(error instanceof Error && error.message ? `Chưa mở được bài: ${error.message}` : "Chưa thể mở bài kiểm tra. Vui lòng thử lại khi kết nối ổn định.");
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
      ok: chosen >= 0 && correctIndex >= 0 && chosen === correctIndex,
      topic: question.tags?.[0]
    };
  });

  const preserveReview = (payload: SubmitExamPayload, attemptId: string, score: number,
    serverReview?: Array<{ qid: string | number; chosen: number; correctIndex: number; ok: boolean }>) => {
    // Đáp án chưa được máy chủ công bố không lưu vào Hồ sơ/cache/xem lại:
    // chỉ giữ review khi máy chủ trả review theo chính sách kỳ.
    if (!serverReview?.length) { setLastReviewPack(null); return; }
    const reviewByQid = new Map(serverReview.map(item => [String(item.qid), item]));
    // Kết quả chính thức không lưu ở localStorage; reviewService chỉ giữ
    // trong bộ nhớ phiên cho tới khi máy chủ xác nhận lịch sử. Thi thử
    // được giữ bản xem lại trên thiết bị.
    if (payload.extra?.mode !== "mock") {
      try { localStorage.removeItem(`ptkv_exam_review_${user.id}`); } catch { /* không chặn nộp bài */ }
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
      answers: payload.answers.map(answer => {
        const published = reviewByQid.get(String(answer.qid));
        return {
          ...answer,
          qid: answer.qid,
          correctIndex: published ? published.correctIndex : -1,
          correctText: published && published.correctIndex >= 0
            ? answer.opts[published.correctIndex] || "" : "",
          ok: published ? published.ok : false,
          explain: published
            ? examQuestions.find(question => question.id === String(answer.qid))?.explanation || "" : ""
        };
      })
    };
    reviewService.saveReviewPack(reviewPack);
    onSaveReview?.(reviewPack);
    setLastReviewPack(reviewPack);
  };

  const handleSubmitExam = async (force = false) => {
    if (!selectedExam || !activeAttempt || examQuestions.length === 0 || submittingRef.current) return;
    if (!force && !confirmSubmitModal) { setConfirmSubmitModal(true); return; }
    const mode = examAssessmentType(selectedExam);
    const detail = buildAnswerDetail();
    const skip = detail.filter(answer => answer.chosen < 0).length;
    setSubmitError("");
    submittingRef.current = true;
    setSubmitting(true);
    try {
      let finishedAttempt: ExamAttempt;
      if (selectedExam.backendExam) {
        // Máy chủ chấm và ghi lịch sử; điểm/xếp loại lấy từ máy chủ.
        const result = await examService.submitExam(activeAttempt.id, runnerAnswers, { examId: selectedExam.bankId || selectedExam.id, remediationAssignmentId: activeAttempt.remediationAssignmentId });
        const score = roundScore(Number(result.score ?? result.attempt.score));
        finishedAttempt = {
          ...result.attempt, examId: selectedExam.id, score,
          classification: result.classification || result.attempt.classification || classifyOfficialScore(score),
          passed: isOfficialPass(score), assessmentType: mode, gradedByBackend: true,
          totalQuestions: result.attempt.totalQuestions || detail.length,
          answers: runnerAnswers
        };
        setLastResult({ correct: finishedAttempt.correctCount, wrong: finishedAttempt.wrongCount,
          skip: Math.max(0, (finishedAttempt.totalQuestions || detail.length) - finishedAttempt.correctCount - finishedAttempt.wrongCount),
          total: finishedAttempt.totalQuestions || detail.length });
      } else {
        if (selectedExam.bankId.startsWith("fallback_")) throw new Error("Nguồn đề dự phòng không được dùng cho kiểm tra chính thức.");
        // Không tự chấm từ đáp án chưa công bố; correct/wrong để 0 làm
        // trường tương thích, máy chủ chấm và trả số câu xác nhận.
        const correct = 0;
        const wrong = 0;
        const payload: SubmitExamPayload = {
          action: "submit", attemptId: activeAttempt.id, bankId: selectedExam.bankId,
          userId: user.id, username: user.email, userName: user.fullName,
          userUnit: userUnitName || user.unitId, correct, wrong, skip, total: detail.length,
          spentSec: Math.max(0, durationSec - timeLeft),
          device: /Mobi|Android/i.test(navigator.userAgent) ? "mobile" : "desktop",
          userAgent: navigator.userAgent, answers: detail,
          extra: {
            mode, apiSource: selectedExam.apiSource, title: selectedExam.title,
            target: selectedTargets[`${selectedExam.apiSource}:${selectedExam.bankId}`] || selectedTargets[selectedExam.bankId] || eligibleTargets(selectedExam, user, userUnitName)[0]?.key || ""
          }
        };
        const response = await examService.submitExamResult(payload);
        // Điểm/số câu máy chủ chấm là căn cứ (đáp án đúng không xuống thiết
        // bị ở nguồn ngân hàng máy chủ); chỉ khi máy chủ không trả số câu
        // mới hiển thị số tính từ đáp án đã nộp kèm kỳ này.
        const serverCorrect = Number(response.correct);
        const serverWrong = Number(response.wrong);
        const serverSkip = Number(response.skip);
        const serverTotal = Number(response.total ?? detail.length);
        if (!response.attemptId || ![serverCorrect, serverWrong, serverSkip].every(Number.isFinite)
          || serverCorrect + serverWrong + serverSkip !== serverTotal || serverTotal !== detail.length) {
          throw new Error("Máy chủ chưa xác nhận đủ đúng/sai/bỏ trống khớp tổng số câu; bài làm vẫn được giữ để thử lại.");
        }
        const score = roundScore(Number(response.score ?? (serverTotal ? serverCorrect / serverTotal * 10 : 0)));
        preserveReview({ ...payload, correct: serverCorrect, wrong: serverWrong, skip: serverSkip },
          response.attemptId, score, (response as any).review);
        finishedAttempt = {
          ...activeAttempt, id: response.attemptId,
          submittedAt: response.ts || new Date().toISOString(), score,
          correctCount: serverCorrect, wrongCount: serverWrong, skipCount: serverSkip,
          classification: response.classification || classifyOfficialScore(score),
          passed: isOfficialPass(score), status: "submitted", answers: runnerAnswers,
          assessmentType: mode, gradedByBackend: true, totalQuestions: detail.length
        };
        setLastResult({ correct: serverCorrect, wrong: serverWrong, skip: serverSkip, total: detail.length });
      }
      try {
        const examKey = `${selectedExam.backendExam ? "backend" : selectedExam.apiSource}:${selectedExam.bankId || selectedExam.id}`;
        localStorage.removeItem(examDraftKey(user.id, examKey));
      } catch { /* nháp thiết bị không chặn kết quả đã ghi nhận */ }
      onSaveExamAttempt(finishedAttempt);
      setActiveAttempt(finishedAttempt);
      setConfirmSubmitModal(false);
      setExamMode("result");
      scrollAppToTop();
    } catch (error) {
      const message = error instanceof Error ? error.message.trim() : "";
      setSubmitError(message ? `Không thể ghi nhận kết quả: ${message.slice(0, 240)}. Bài làm vẫn được giữ để thử lại.` : "Không thể ghi nhận kết quả. Bài làm vẫn được giữ để thử lại.");
      setConfirmSubmitModal(false);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const answeredQuestionCount = Object.values(runnerAnswers).filter(answer => answer.length > 0).length;
  const unansweredQuestionNumbers = examQuestions
    .map((question, index) => runnerAnswers[question.id]?.length ? null : index + 1)
    .filter((value): value is number => value !== null);
  const formatTime = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  // Chỉ lượt đã nộp/đã chấm do máy chủ ghi nhận, đúng loại kỳ; ôn tập,
  // lượt chờ xác nhận hay điểm không hợp lệ không thành kết quả hiển thị.
  const gradedAttempt = (attempt: ExamAttempt) =>
    ["submitted", "graded", "reviewed"].includes(String(attempt.status))
    && attempt.gradedByBackend !== false && attemptScore(attempt) !== null
    && ["official", "mock"].includes(resolveAttemptKind(attempt, exams) || "");
  const userAttemptsFor = (examId: string) => dedupeAttempts([
    ...(activeAttempt?.examId === examId && activeAttempt.status !== "in_progress" ? [activeAttempt] : []),
    ...attempts.filter(attempt => attempt.userId === user.id && attempt.examId === examId && gradedAttempt(attempt))
  ]).sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)));
  const getUserAttempt = (examId: string) => userAttemptsFor(examId)[0];
  const myHistory = dedupeAttempts([
    ...(activeAttempt && activeAttempt.status !== "in_progress" ? [activeAttempt] : []),
    ...attempts.filter(attempt => attempt.userId === user.id && gradedAttempt(attempt))
  ]).sort((a, b) => String(b.submittedAt || b.startedAt).localeCompare(String(a.submittedAt || a.startedAt)));
  const handleBackToList = () => { setSelectedExam(null); setExamMode("list"); onClearExamArg(); scrollAppToTop(); };
  const resultAttempt = examMode === "result" && selectedExam ? getUserAttempt(selectedExam.bankId || selectedExam.id) : undefined;
  useEffect(() => {
    if (examMode !== "result" || !selectedExam?.backendExam || !resultAttempt || examQuestions.length) return;
    if (!canReviewExamAnswers(selectedExam)) return;
    let active = true;
    examService.getAttemptReview(resultAttempt.id)
      .then(detail => { if (active) { setReviewDetail(detail); setReviewError(""); } })
      .catch(() => { if (active) setReviewError("Chưa tải được phần xem lại từ máy chủ; điểm và xếp loại đã ghi nhận vẫn hiển thị ở trên."); });
    return () => { active = false; };
  }, [examMode, selectedExam, resultAttempt?.id, examQuestions.length]);

  if (examMode === "runner" && selectedExam) {
    const currentQuestion = examQuestions[currentQIdx];
    if (!currentQuestion) return <div className="bg-white rounded-2xl p-6 text-center text-xs">Đang chuẩn bị bài kiểm tra...</div>;
    return (
      <AppPage variant="plain" id="exam-fullscreen-runner">
        <AppContainer bleed>
          <AppStack gap="md">
        {!isOnline && <Alert variant="warning" title="Đang mất mạng" description="Đáp án đã chọn vẫn được giữ trên thiết bị này. Khi có mạng, bài sẽ lưu tạm lên máy chủ và đồng chí nộp lại; chưa có kết quả chính thức cho tới khi máy chủ ghi nhận." />}
        {draftNotice && <Alert variant="info" description={draftNotice} />}
        {submitError && <Alert variant="danger" title="Chưa nộp được bài" description={`${submitError}. Bài làm vẫn đang được giữ trên màn hình để thử lại.`} />}
        <div className="pixel-surface-flat flex min-h-11 items-center justify-between p-3">
          <div className="min-w-0"><span className="inline-flex px-2 py-0.5 bg-red-50 text-red-700 text-caption font-extrabold rounded uppercase">{examAssessmentType(selectedExam) === "mock" ? "Thi thử" : "Kiểm tra chính thức"}</span><h3 className="text-sm font-bold text-[var(--app-color-text-primary)] line-clamp-1 mt-0.5">{cleanExamTitle(selectedExam.title)}</h3></div>
          <div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => setConfirmExitModal(true)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 text-xs font-extrabold text-[var(--app-color-text-secondary)]">Thoát bài</button><div className="flex items-center gap-1 bg-red-700 text-white px-3 py-1.5 rounded-xl font-mono font-extrabold text-xs"><Timer size={13} />{formatTime(timeLeft)}</div></div>
        </div>
        <div className="flex items-center justify-between text-caption text-[var(--app-color-text-muted)] font-extrabold px-1" role="status"><span>Đã trả lời {answeredQuestionCount}/{examQuestions.length} · Còn {unansweredQuestionNumbers.length} câu trống</span><span>TIẾN ĐỘ {formatPercentVi(progressPercent(answeredQuestionCount, examQuestions.length))}</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={`Đã trả lời ${answeredQuestionCount} trên ${examQuestions.length} câu`} aria-valuemin={0} aria-valuemax={examQuestions.length} aria-valuenow={answeredQuestionCount}><div className="h-full rounded-full bg-[var(--app-color-brand-primary)] transition-all" style={{ width: `${progressPercent(answeredQuestionCount, examQuestions.length)}%` }} /></div>
        <div className="pixel-surface space-y-3 p-3">
          <div><span className="inline-block px-1.5 py-0.5 bg-slate-100 text-[var(--app-color-text-secondary)] text-caption font-extrabold rounded uppercase">Câu {currentQIdx + 1} / {examQuestions.length}</span><h4 className="app-question-text font-extrabold text-[var(--app-color-text-primary)] mt-2">{stripLeadingQuestionNumber(currentQuestion.questionText)}</h4></div>
          <div className="space-y-2">
            {(Array.isArray(currentQuestion.options) ? currentQuestion.options : []).map((option, index) => {
              const selected = runnerAnswers[currentQuestion.id]?.includes(index) || false;
              return <button key={index} type="button" aria-pressed={selected} onClick={() => handleOptionSelect(currentQuestion.id, index, currentQuestion.type)} className={`w-full p-3 rounded-2xl text-left text-base leading-relaxed transition min-h-[52px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] ${selected ? "bg-red-50 text-red-950 font-bold ring-1 ring-red-400" : "bg-slate-50 text-[var(--app-color-text-secondary)]"}`}><span className={`inline-flex w-5 h-5 mr-2.5 rounded-full items-center justify-center text-caption font-extrabold ${selected ? "bg-red-700 text-white" : "bg-white text-[var(--app-color-text-muted)]"}`}>{String.fromCharCode(65 + index)}</span>{formatOptionText(option, index)}</button>;
            })}
          </div>
          <div className="pt-1 flex justify-between gap-2.5">
            <button type="button" onClick={() => setCurrentQIdx(previous => Math.max(0, previous - 1))} disabled={currentQIdx === 0} className="px-4 py-3 bg-slate-100 disabled:opacity-40 text-xs font-bold rounded-xl">Câu trước</button>
            {currentQIdx < examQuestions.length - 1 ? <button type="button" onClick={() => setCurrentQIdx(previous => previous + 1)} className="px-4 py-3 bg-red-800 text-white text-xs font-bold rounded-xl">Câu tiếp theo</button> : <button type="button" onClick={() => setConfirmSubmitModal(true)} className="px-5 py-3 bg-red-700 text-white font-extrabold text-xs rounded-xl">Nộp bài</button>}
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
        {confirmExitModal && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div role="dialog" aria-modal="true" aria-labelledby="exam-exit-title" aria-describedby="exam-exit-desc" className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><AlertTriangle size={32} className="text-red-600 mx-auto" aria-hidden="true" /><h4 id="exam-exit-title" className="text-sm font-extrabold">Thoát bài đang làm?</h4><p id="exam-exit-desc" className="text-xs text-[var(--app-color-text-muted)]">Bài làm chưa được nộp và chưa ghi nhận kết quả. Đáp án đã chọn được giữ làm nháp để mở lại đúng lượt này trong thời gian kỳ còn mở.</p><div className="flex gap-2"><button type="button" autoFocus onClick={() => setConfirmExitModal(false)} className="flex-1 py-3 bg-slate-100 rounded-xl text-xs font-bold">Tiếp tục làm</button><button type="button" onClick={() => { setConfirmExitModal(false); handleBackToList(); }} className="flex-1 py-3 bg-red-700 text-white rounded-xl text-xs font-extrabold">Thoát, không nộp</button></div></div></div>}
        {confirmSubmitModal && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div role="dialog" aria-modal="true" aria-labelledby="exam-submit-title" aria-describedby="exam-submit-desc" className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><AlertTriangle size={32} className="text-red-600 mx-auto" aria-hidden="true" /><h4 id="exam-submit-title" className="text-sm font-extrabold">Xác nhận nộp bài?</h4><p id="exam-submit-desc" className="text-xs text-[var(--app-color-text-muted)]">Đã trả lời {answeredQuestionCount}/{examQuestions.length} câu.{unansweredQuestionNumbers.length ? ` Còn ${unansweredQuestionNumbers.length} câu chưa trả lời: ${unansweredQuestionNumbers.join(", ")}.` : " Tất cả câu đã có đáp án."} Thời gian còn lại {formatTime(timeLeft)}.</p><div className="flex gap-2"><button type="button" autoFocus disabled={submitting} onClick={() => setConfirmSubmitModal(false)} className="flex-1 py-3 bg-slate-100 disabled:opacity-50 rounded-xl text-xs font-bold">Rà soát lại</button><button type="button" disabled={submitting} onClick={() => void handleSubmitExam(true)} className="flex-1 py-3 bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold">{submitting ? "Đang nộp..." : "Nộp bài ngay"}</button></div></div></div>}
          </AppStack>
        </AppContainer>
      </AppPage>
    );
  }

  if (examMode === "result" && selectedExam) {
    const attempt = getUserAttempt(selectedExam.bankId || selectedExam.id);
    const classification = attempt ? (classifyOfficialScore(attempt.score)) : null;
    const passed = attempt ? isOfficialPass(attempt.score) : false;
    const examHistory = userAttemptsFor(selectedExam.bankId || selectedExam.id);
    return (
      <AppPage variant="plain" id="exam-result-box">
        <AppContainer bleed>
          <AppStack gap="md">
        <div className="bg-white rounded-2xl p-3 flex justify-between"><button type="button" onClick={handleBackToList} className="flex items-center gap-1 text-xs font-extrabold text-red-800"><ArrowLeft size={16} />DANH SÁCH THI</button><span className="text-caption text-[var(--app-color-text-muted)] font-extrabold">KẾT QUẢ</span></div>
        {submitError && <Alert variant="warning" description={`Kết quả được giữ trên thiết bị để xem lại nhưng chưa được ghi nhận: ${submitError}`} />}
        <div className="pixel-surface space-y-3 p-3 text-center">
          <Award size={42} className={passed ? "text-green-600 mx-auto" : "text-red-600 mx-auto"} />
          <div><h2 className="text-base font-extrabold">Kết quả {LEARNER_EXAM_KIND_LABELS[learnerExamKind({ assessmentType: examAssessmentType(selectedExam), remediationAssignmentId: attempt?.remediationAssignmentId, baselineAttemptId: attempt?.baselineAttemptId })]}</h2><p className="text-caption text-[var(--app-color-text-muted)] mt-1">{cleanExamTitle(selectedExam.title)}</p></div>
          <div className="p-2.5 rounded-2xl bg-slate-50 text-left text-caption text-[var(--app-color-text-secondary)] space-y-1">
            <p><span className="font-extrabold">Thời điểm nộp:</span> {attempt?.submittedAt ? formatViDateTime(attempt.submittedAt, "Chưa ghi nhận") : "Chưa ghi nhận"}</p>
            {attempt && <p><span className="font-extrabold">Mã lượt:</span> {attempt.id} · {LEARNER_EXAM_KIND_LABELS[learnerExamKind({ assessmentType: attempt.assessmentType || examAssessmentType(selectedExam), remediationAssignmentId: attempt.remediationAssignmentId, baselineAttemptId: attempt.baselineAttemptId })]}{examAssessmentType(selectedExam) === "mock" ? " (không vào sổ chính thức)" : ""}</p>}
            {lastResult && <p>Đúng {lastResult.correct} · Sai {lastResult.wrong} · Bỏ trống {lastResult.skip} / {lastResult.total} câu</p>}
          </div>
          <div className="grid grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl"><div><p className="text-caption uppercase text-[var(--app-color-text-muted)]">Xếp loại</p><p className={attempt ? (passed ? "font-extrabold text-green-700" : "font-extrabold text-red-700") : "font-extrabold"}>{classification || "CHƯA CÓ KẾT QUẢ"}</p></div><div><p className="text-caption uppercase text-[var(--app-color-text-muted)]">Điểm</p><p className="font-extrabold">{attempt ? formatViScore(attempt.score) : "Chưa có"}</p></div><div><p className="text-caption uppercase text-[var(--app-color-text-muted)]">Thang xếp loại</p><p className="text-caption font-bold">Giỏi 8–10 · Khá 6,6–&lt;8 · Đạt 5–&lt;6,6 · Không đạt &lt;5</p></div></div>
          {examHistory.length > 1 && <div className="text-left space-y-1"><p className="text-xs font-extrabold">Lịch sử lượt làm kỳ này ({examHistory.length})</p>{examHistory.map(item => <p key={item.id} className="text-caption text-[var(--app-color-text-secondary)]">{item.submittedAt ? formatViDateTime(item.submittedAt, "Chưa ghi thời điểm nộp") : formatViDateTime(item.startedAt, "Chưa ghi thời điểm")} · {formatViScore(item.score)} · {classifyOfficialScore(item.score)}</p>)}</div>}
          {examAssessmentType(selectedExam) === "official" && attempt && <p className="text-caption text-[var(--app-color-text-muted)]">Kiểm tra chính thức chỉ làm một lượt. Kiểm tra lại/phúc khảo thực hiện qua hồ sơ của cán bộ quản lý, không tự mở lượt mới và không tự thay đổi kết quả gốc.</p>}
          {attempt && !passed && (
            <section className="rounded-2xl bg-amber-50 p-3 text-left text-sm" aria-label="Hướng dẫn củng cố sau kiểm tra">
              <p className="font-extrabold">Nội dung cần củng cố</p>
              <p className="mt-1">{(reviewDetail?.weakTopics || []).length
                ? `Nhóm còn yếu: ${(reviewDetail.weakTopics || []).map((item: any) => item.topicTitle || item.topicId).join("; ")}.`
                : "Đồng chí ôn lại tài liệu và câu chưa đúng trong khu vực Ôn tập."}</p>
              <p className="mt-1">{remediationTasks.length
                ? `Đã có ${remediationTasks.length} nhiệm vụ khắc phục đang mở; hoàn thành nhiệm vụ trước khi kiểm tra lại theo quy trình quản lý.`
                : "Chưa có nhiệm vụ khắc phục được giao. Kiểm tra lại chỉ thực hiện khi cán bộ quản lý giao theo quy trình, không tự mở lượt mới."}</p>
              <button type="button" onClick={() => onNavigate("quiz", remediationTasks[0] ? { assignmentId: remediationTasks[0].id, topicId: remediationTasks[0].topicId, kind: "remediation" } : undefined)} className="mt-2 min-h-11 rounded-xl bg-white px-4 font-extrabold">Mở ôn tập củng cố</button>
            </section>
          )}
          {!canReviewExamAnswers(selectedExam) ? (
            <p className="rounded-2xl bg-slate-50 p-3 text-left text-sm font-semibold">
              Kỳ này không cho xem lại đáp án đúng/giải thích. Đồng chí chỉ xem điểm, xếp loại và lịch sử lượt làm đã ghi nhận; nội dung cần củng cố xem ở khu vực Ôn tập khi cán bộ giao nhiệm vụ khắc phục.
            </p>
          ) : examQuestions.length ? (
          <div className="text-left space-y-2">
            {examQuestions.map((question, index) => {
              const chosen = attempt?.answers?.[question.id]?.[0] ?? -1;
              const correct = question.correctAnswers?.[0] ?? -1;
              const ok = chosen >= 0 && correct >= 0 && chosen === correct;
              return <div key={question.id} className="p-3 bg-slate-50 border rounded-2xl text-body-s space-y-1"><p className="font-bold">Câu {index + 1}. {stripLeadingQuestionNumber(question.questionText)}</p><p className={ok ? "text-green-700" : "text-red-700"}>{ok ? <CheckCircle size={12} className="inline mr-1" /> : <AlertTriangle size={12} className="inline mr-1" />}Đã chọn: {chosen >= 0 ? formatOptionText(question.options[chosen], chosen) : "Bỏ trống"}</p><p className="text-[var(--app-color-text-secondary)]">Đáp án đúng: {correct >= 0 ? formatOptionText(question.options[correct], correct) : "Máy chủ giữ đáp án; xem giải thích ở mục Hồ sơ nếu kỳ cho phép xem lại"}</p>{question.explanation ? <p className="text-[var(--app-color-text-secondary)]">Giải thích: {question.explanation}</p> : <p className="text-[var(--app-color-text-muted)]">Chưa có giải thích đã xác nhận cho câu này.</p>}<p className="text-[var(--app-color-text-muted)]">Chủ đề: {question.topicTitle || question.tags?.[0] || "—"}{question.lessonTitle ? ` · Bài giảng: ${question.lessonTitle}` : ""}{question.source ? ` · Nguồn: ${question.source}` : ""}{question.versionLabel ? ` · Phiên bản: ${question.versionLabel}` : ""}</p></div>;
            })}
          </div>
          ) : reviewDetail ? (
            <div className="text-left space-y-2">
              <p className="text-sm font-extrabold">Câu chưa đúng cần củng cố ({reviewDetail.wrongAnswers?.length || 0})</p>
              {(reviewDetail.wrongAnswers || []).map((item: any, index: number) => (
                <div key={item.questionId || index} className="p-3 bg-slate-50 border rounded-2xl text-body-s space-y-1">
                  <p className="font-bold">{item.questionText || `Câu ${index + 1}`}</p>
                  <p className="text-red-700">Đã chọn: {item.selectedAnswers?.length ? item.selectedAnswers.map((i: number) => formatOptionText(item.options?.[i] || "", i)).join("; ") : "Bỏ trống"}</p>
                  <p>Đáp án đúng: {(item.correctAnswers || []).map((i: number) => formatOptionText(item.options?.[i] || "", i)).join("; ")}</p>
                  <p className="text-[var(--app-color-text-secondary)]">{item.explanation || "Chưa có giải thích đã xác nhận cho câu này."}</p>
                  {item.subject && <p className="text-[var(--app-color-text-muted)]">Chuyên đề: {item.subject}</p>}
                </div>
              ))}
              {(reviewDetail.weakTopics || []).length > 0 && (
                <p className="text-sm font-semibold">Nhóm còn yếu: {reviewDetail.weakTopics.map((item: any) => `${item.topicTitle || item.topicId} (${item.wrong}/${item.total} câu chưa đúng)`).join("; ")}</p>
              )}
            </div>
          ) : (
            <p className="rounded-2xl bg-slate-50 p-3 text-left text-sm font-semibold">
              {reviewError || "Phần xem lại từng câu của lượt này chưa tải được từ máy chủ; điểm, xếp loại và lịch sử ở trên là kết quả đã ghi nhận."}
            </p>
          )}
          <div className="grid grid-cols-1 gap-2">
            {canReviewExamAnswers(selectedExam) && <button type="button" onClick={() => onNavigate("ranking", lastReviewPack)} className="w-full py-3 bg-red-700 text-white font-bold text-xs rounded-xl">Xem lại và giải thích</button>}
            {examAssessmentType(selectedExam) === "official" && !selectedExam.backendExam && attempt && historyDisplay.verified && (
              <button type="button" disabled={Boolean(startingExamKey)} onClick={() => void handleStartExam(selectedExam, false, undefined, true)} className="w-full min-h-11 py-3 bg-white border border-red-700 text-red-800 font-bold text-xs rounded-xl disabled:opacity-50">
                {startingExamKey ? "Đang kiểm tra phép…" : "Kiểm tra lại (chỉ khi đã được quản lý cấp phép)"}
              </button>
            )}
            {startError && <Alert variant="danger" title="Chưa mở được lượt kiểm tra lại" description={startError} />}
            <button type="button" onClick={handleBackToList} className="w-full py-3 bg-slate-800 text-white font-bold text-xs rounded-xl">Trở lại danh sách</button>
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
        <h1 className="text-2xl font-extrabold text-[var(--app-color-text-primary)]">Kiểm tra</h1>
        <p className="mt-1 text-sm text-[var(--app-color-text-muted)]">Chọn kỳ đang mở để bắt đầu.</p>
      </header>
      {(sourceErrors.mock || sourceErrors.official) && !examsLoadError && (
        <div className="pixel-surface-flat flex flex-wrap items-center justify-between gap-2 p-3" role="alert">
          <p className="text-xs font-bold text-amber-900">{sourceErrors.mock && sourceErrors.official ? "Chưa tải được cả Thi thử và Kiểm tra chính thức từ nguồn ngân hàng." : sourceErrors.mock ? "Chưa tải được danh sách Thi thử; danh sách Kiểm tra chính thức bên dưới là dữ liệu vừa tải." : "Chưa tải được danh sách Kiểm tra chính thức; không dùng đề thay thế. Danh sách Thi thử bên dưới là dữ liệu vừa tải."}</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => setReloadKey(key => key + 1)}>Tải lại</Button>
        </div>
      )}
      {!historyDisplay.verified && historyDisplay.notice && (
        <div className="pixel-surface-flat flex flex-wrap items-center justify-between gap-2 p-3" role={historyDisplay.canRetry ? "alert" : "status"}>
          <p className="text-xs font-bold text-amber-900">{historyDisplay.notice}</p>
          {historyDisplay.canRetry && onRetryExamHistory && (
            <Button type="button" variant="secondary" size="sm" onClick={onRetryExamHistory}>Thử lại tải lịch sử</Button>
          )}
        </div>
      )}
      <p className="text-caption font-semibold text-[var(--app-color-text-muted)]">Ôn tập ở khu vực Ôn tập · Thi thử để ôn luyện, không vào sổ kết quả chính thức · Kiểm tra chính thức một lượt · Kiểm tra lại sau nhiệm vụ khắc phục đã hoàn thành. Xếp loại: Giỏi 8–10 · Khá 6,6–dưới 8 · Đạt 5–dưới 6,6 · Không đạt dưới 5.</p>
      {remediationTasks.length > 0 && (
        <div className="pixel-surface-flat flex flex-wrap items-center justify-between gap-2 p-3" role="status">
          <p className="text-xs font-bold">Đồng chí có {remediationTasks.length} nhiệm vụ khắc phục đang mở. Hoàn thành ôn tập khắc phục trước khi kiểm tra lại.</p>
          <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate("quiz")}>Vào khu vực Ôn tập</Button>
        </div>
      )}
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
      {pendingStartExam && <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4"><div role="dialog" aria-modal="true" aria-labelledby="exam-start-title" aria-describedby="exam-start-desc" className="app-overlay max-w-sm w-full p-5 space-y-4 text-center"><ClipboardList size={32} className="text-red-700 mx-auto" aria-hidden="true" /><h3 id="exam-start-title" className="text-sm font-extrabold">Bắt đầu thi thử?</h3><p id="exam-start-desc" className="text-xs text-[var(--app-color-text-muted)]">{cleanExamTitle(pendingStartExam.title)} · {resolveExamQuestionCount(pendingStartExam, selectedTargets[`${pendingStartExam.backendExam ? "backend" : pendingStartExam.apiSource}:${pendingStartExam.bankId}`] || selectedTargets[pendingStartExam.bankId] || eligibleTargets(pendingStartExam, user)[0]?.key || "").label} · {Math.ceil(pendingStartExam.durationSec / 60)} phút. Thời gian bắt đầu tính khi đồng chí xác nhận.</p><div className="flex gap-2"><button type="button" autoFocus disabled={Boolean(startingExamKey)} onClick={() => setPendingStartExam(null)} className="flex-1 py-3 bg-slate-100 disabled:opacity-50 rounded-xl text-xs font-bold">Chưa bắt đầu</button><button type="button" disabled={Boolean(startingExamKey)} onClick={() => void handleStartExam(pendingStartExam, true)} className="flex-1 py-3 bg-red-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold">{startingExamKey ? "Đang mở..." : "Bắt đầu"}</button></div></div></div>}
      {!(examsLoadError && availableExams.length === 0) && grouped.map(group => {
        const statusOf = (exam: UiExam) => examAvailability(exam).status;
        const statusOrder = { active: 0, scheduled: 1, unavailable: 2, closed: 3 } as const;
        const groupExams = availableExams
          .filter(exam => (group.mode === "mock") === (examAssessmentType(exam) === "mock"))
          .sort((a, b) => {
            const byStatus = statusOrder[statusOf(a)] - statusOrder[statusOf(b)];
            if (byStatus !== 0) return byStatus;
            const byAudience = audiencePriority(examAudienceFit(a)) - audiencePriority(examAudienceFit(b));
            if (byAudience !== 0) return byAudience;
            return (examWindowTime(b.startDate) ?? 0) - (examWindowTime(a.startDate) ?? 0);
          });
        const currentExams = groupExams.filter(exam => statusOf(exam) !== "closed");
        const historyExams = groupExams.filter(exam => statusOf(exam) === "closed");
        const renderExamCard = (exam: UiExam) => {
          const attempt = getUserAttempt(exam.bankId || exam.id);
          const cardStatus = statusOf(exam);
          const examKey = `${exam.backendExam ? "backend" : exam.apiSource}:${exam.bankId}`;
          const targets = eligibleTargets(exam, user, userUnitName);
          const selectedTarget = selectedTargets[examKey] || selectedTargets[exam.bankId] || targets[0]?.key || "";
          const scopeBlocked = !examEligibleForLearner(exam, { ...user, unitName: userUnitName });
          const startBlockReason = examStartBlockReason({
            exam, mode: group.mode === "mock" ? "mock" : "official", sourceErrors, examsLoading
          });
          const countResolution = resolveExamQuestionCount(exam, selectedTarget);
          const footer = (
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              {targets.length > 1 && cardStatus === "active" && (
                <label className="mr-auto text-caption font-bold">Diện đối tượng
                  <select aria-label={`Diện đối tượng cho ${cleanExamTitle(exam.title)}`} className="ml-2 min-h-11 rounded-lg border bg-white px-2" value={selectedTarget} onChange={event => setSelectedTargets(previous => ({ ...previous, [examKey]: event.target.value }))}>
                    {targets.map(target => <option key={target.key} value={target.key}>{target.label || target.key}</option>)}
                  </select>
                </label>
              )}
              {scopeBlocked && <span className="mr-auto text-caption font-bold text-red-700">Không thuộc diện đối tượng của đồng chí</span>}
              {attempt && (
                <Button type="button" variant="secondary" size="sm" onClick={event => { event.stopPropagation(); setSelectedExam(exam); setActiveAttempt(attempt); setLastResult(null); setExamQuestions([]); setReviewDetail(null); setReviewError(""); setExamMode("result"); scrollAppToTop(); }}>
                  Xem kết quả ({formatViScore(attempt.score)} · {classifyOfficialScore(attempt.score)})
                </Button>
              )}
              {cardStatus === "active" && !scopeBlocked && !startBlockReason && countResolution.valid && group.mode !== "mock" && attempt && historyDisplay.verified && exam.backendExam &&
                completedRemediation.filter(task => (exam.topicIds || []).includes(task.topicId)).map(task => (
                  <Button key={task.id} type="button" variant="primary" size="sm" loading={startingExamKey === examKey}
                    onClick={event => { event.stopPropagation(); void handleStartExam(exam, true, task.id); }}>
                    Kiểm tra lại sau khắc phục
                  </Button>
                ))}
              {cardStatus === "active" && !scopeBlocked && !startBlockReason && countResolution.valid && group.mode !== "mock" && attempt && historyDisplay.verified && !exam.backendExam && completedRemediation.length > 0 && (
                <Button type="button" variant="primary" size="sm" loading={startingExamKey === examKey}
                  onClick={event => { event.stopPropagation(); void handleStartExam(exam, true, completedRemediation[0].id, true); }}>
                  Kiểm tra lại (chỉ khi đã được quản lý cấp phép)
                </Button>
              )}
              {cardStatus === "active" && group.mode !== "mock" && !attempt && !historyDisplay.verified && (
                <span className="mr-auto text-caption font-bold text-amber-900">{historyDisplay.canRetry ? "Chưa xác minh được lịch sử kiểm tra — thử lại tải lịch sử trước khi bắt đầu." : "Đang xác minh lịch sử kiểm tra…"}</span>
              )}
              {cardStatus === "active" && !startBlockReason && countResolution.valid && (group.mode === "mock"
                ? !scopeBlocked
                : canStartOfficialExam({ history: historyDisplay, hasOfficialAttempt: Boolean(attempt), eligible: !scopeBlocked })) && (
                <Button type="button" variant="primary" size="sm" loading={startingExamKey === examKey} onClick={event => { event.stopPropagation(); void handleStartExam(exam); }}>
                  {group.mode === "mock" ? (attempt ? "Thi thử lại" : "Bắt đầu thi thử") : "Bắt đầu kiểm tra chính thức"}
                </Button>
              )}
              {cardStatus === "active" && startBlockReason && <span className="mr-auto text-caption font-bold text-amber-900">Chưa xác nhận lại danh sách từ máy chủ — tải lại trước khi bắt đầu.</span>}
              {cardStatus === "active" && !countResolution.valid && <span className="mr-auto text-caption font-bold text-red-700">{countResolution.blockReason}</span>}
              {cardStatus !== "active" && !attempt && <span className="text-caption font-bold text-[var(--app-color-text-muted)]">{examAvailability(exam).reason}</span>}
            </div>
          );
          return (
            <ExamCard
              key={examKey}
              title={cleanExamTitle(exam.title)}
              description={`${exam.description} ${group.mode === "mock" ? "Thi thử được làm lại, không vào sổ chính thức." : "Kiểm tra chính thức làm một lượt; kiểm tra lại qua nhiệm vụ khắc phục đã hoàn thành."} ${canReviewExamAnswers(exam) ? "Được xem lại đáp án sau khi nộp." : "Không xem lại đáp án đúng sau khi nộp."} Xếp loại Giỏi 8–10 · Khá 6,6–dưới 8 · Đạt 5–dưới 6,6 · Không đạt dưới 5.`}
              mode={group.mode === "mock" ? "mock" : "exam"}
              status={cardStatus}
              statusLabel={cardStatus === "active" ? "Đang diễn ra" : cardStatus === "scheduled" ? "Sắp diễn ra" : cardStatus === "closed" ? "Đã kết thúc" : "Chưa mở"}
              durationMinutes={Math.ceil(exam.durationSec / 60)}
              questionCount={countResolution.count ?? undefined}
              questionCountLabel={countResolution.label}
              timeWindowLabel={`${examWindowRangeLabel(exam)}${targets.length ? ` · Diện: ${targets.map(t => t.label || t.key).join(", ")}` : ""}`}
              loading={startingExamKey === examKey}
              footer={footer}
            />
          );
        };
        return (
          <section key={group.mode} className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h3 className="text-[17px] font-bold text-[var(--app-color-text-primary)]">{group.title}</h3>
              <p className="text-[13px] font-medium text-[var(--app-color-text-muted)]">{examsLoading && groupExams.length === 0 ? "Đang tải danh sách…" : `${currentExams.length} kỳ đang/sắp mở · ${historyExams.length} kỳ đã kết thúc`}</p>
            </div>
            {currentExams.length ? (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{currentExams.map(renderExamCard)}</div>
            ) : examsLoading ? (
              <div className="pixel-surface-flat p-5 text-center text-xs font-bold text-[var(--app-color-text-muted)]" role="status" aria-live="polite" aria-busy="true">
                Đang tải danh sách {group.title}…
              </div>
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
      {!examsLoading && myHistory.length > 0 && (
        <section className="space-y-2" aria-label="Lịch sử kết quả của tôi">
          <h3 className="text-[17px] font-bold">Lịch sử kết quả của tôi</h3>
          <div className="pixel-surface-flat divide-y">
            {myHistory.map(item => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <span className="font-bold">{LEARNER_EXAM_KIND_LABELS[learnerExamKind(item)]} · {availableExams.find(exam => (exam.bankId || exam.id) === item.examId)?.title || item.examId}</span>
                <span>{item.submittedAt ? formatViDateTime(item.submittedAt, "Chưa ghi thời điểm nộp") : "Chưa ghi thời điểm nộp"}</span>
                <span className="font-extrabold">{formatViScore(item.score)} · {classifyOfficialScore(item.score)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
        </AppStack>
      </AppContainer>
    </AppPage>
  );
}
