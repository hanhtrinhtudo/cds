import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronDown, Sparkles, Trash2 } from "lucide-react";
import { AIChatMessage, LearningStatus, LearningTopic, User } from "../types";
import {
  AIError,
  aiService,
  PoliticalAIMode,
  PoliticalAIRequest,
  PoliticalAISource,
  toPoliticalAIUser
} from "../services/aiService";
import { learnerProfileService } from "../services/learnerProfileService";
import type { LearnerProfile } from "../utils/learnerProfile";
import { AppCaption, AppHeading, IconButton } from "./ui";
import { ChatBubble, ChatComposer } from "./product";
import { AppBottomBar, AppPage, AppScrollable, AppWorkspace } from "./layout";
import { AnalyticsEventPayload, AnalyticsEventType } from "../services/analyticsService";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";
import { editorialStatusLabel } from "../services/educationQualityService";
import { permissionService } from "../services/permissionService";
import { parseTutorTextBlocks } from "../utils/aiTutorText";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { formatViScore } from "../utils/display";

interface AITutorProps {
  user: User;
  topics: LearningTopic[];
  activeTopicArg: any;
  onClearTopicArg: () => void;
  onAnalyticsEvent?: (eventType: AnalyticsEventType, event?: Partial<AnalyticsEventPayload>) => void;
}

type TutorMessage = AIChatMessage & {
  sources?: PoliticalAISource[];
  warnings?: string[];
};

const FAILURE_MESSAGE =
  "AI Chính trị viên chưa sẵn sàng. Đồng chí vẫn có thể học tài liệu, làm bài ôn tập và xem lại đáp án.";

type AIStatus = "unconfigured" | "unverified" | "available" | "unavailable";

const fileIdFromTopic = (topic?: LearningTopic) =>
  topic?.id.startsWith("cds_material_") ? topic.id.replace(/^cds_material_/, "") : "";

function renderInlineMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);

  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-extrabold">
          {part.slice(2, -2)}
        </strong>
      );
    }

    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

export default function AITutor({
  user,
  topics,
  activeTopicArg,
  onClearTopicArg,
  onAnalyticsEvent
}: AITutorProps) {
  topics = topics.filter((topic, index) =>
    topic.editorialStatus === "published" &&
    topics.findIndex(item => item.id === topic.id && String((item as any).version || "") === String((topic as any).version || "")) === index);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const draftKey = `cds_ai_draft:${user.id}`;
  const [inputText, setInputText] = useState(() => {
    try { return sessionStorage.getItem(draftKey) || ""; } catch { return ""; }
  });
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [exactArg, setExactArg] = useState<any>(null);
  const [lastQuestion, setLastQuestion] = useState<{ text: string; mode: PoliticalAIMode } | null>(null);
  useEffect(() => {
    try {
      if (inputText) sessionStorage.setItem(draftKey, inputText);
      else sessionStorage.removeItem(draftKey);
    } catch { /* nháp chỉ để khôi phục khi tải lại trang */ }
  }, [draftKey, inputText]);
  useEffect(() => {
    let active = true;
    learnerProfileService.load(user.id, { topics }).then(loaded => { if (active) setProfile(loaded); }).catch(() => undefined);
    return () => { active = false; };
    // Chỉ tải hồ sơ của chính người học một lần khi mở AI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const conversationRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const forceScrollRef = useRef(false);
  // Trạng thái ban đầu luôn là "chưa kiểm chứng": chỉ khi AI trả lời thành
  // công mới được ghi là đang hoạt động, không suy ra từ cấu hình phía client.
  const [aiStatus, setAiStatus] = useState<AIStatus>("unverified");
  const [, setAiErrorCode] = useState("");
  const aiEnabled = aiStatus !== "unconfigured";
  const statusCaption =
    aiStatus === "available"
      ? "Sẵn sàng hỗ trợ"
      : aiStatus === "unverified"
        ? "Sẵn sàng tiếp nhận câu hỏi"
        : aiStatus === "unavailable"
          ? "Tạm thời chưa sẵn sàng"
          : "Chưa được kích hoạt";

  useEffect(() => {
    let cancelled = false;
    // Kiểm tra nhẹ máy chủ đã có khóa AI chưa; kết quả mơ hồ không chặn gửi
    // câu hỏi và cũng không được coi là đã kết nối thành công.
    void aiService.probeConfiguration().then(probe => {
      if (!cancelled && probe === "not_configured") setAiStatus("unconfigured");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedTopic = useMemo(
    () => topics.find(topic => topic.id === selectedTopicId),
    [selectedTopicId, topics]
  );

  const recentPractice = profile?.summary.latestPractice || null;
  const ownWrongAnswers = useMemo(() => {
    const fromArg = Array.isArray(exactArg?.wrongAnswers) ? exactArg.wrongAnswers : [];
    if (fromArg.length) return fromArg;
    return recentPractice?.wrongAnswers || [];
  }, [exactArg, recentPractice]);

  useEffect(() => {
    if (!activeTopicArg) return;
    const matchingTopic = topics.find(topic => topic.id === activeTopicArg.id || topic.id === activeTopicArg.topicId);
    if (matchingTopic) setSelectedTopicId(matchingTopic.id);
    // Ngữ cảnh chính xác từ bài học/tình huống/tin tức/câu sai được giữ nguyên
    // để máy chủ truy xuất đúng phạm vi, không suy từ tiêu đề chung chung.
    setExactArg(activeTopicArg);
    const title = activeTopicArg.title || activeTopicArg.name || activeTopicArg.topicTitle || "tài liệu đang học";
    if (activeTopicArg.questionText || activeTopicArg.wrongAnswers?.length) {
      setInputText("Giải thích câu sai của tôi trong chuyên đề này.");
    } else if (!inputText) {
      setInputText(`Tóm tắt tài liệu: "${title}". Nêu nội dung cốt lõi và câu hỏi tự ôn.`);
    }
    onClearTopicArg();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTopicArg, onClearTopicArg, topics]);

  const hasUserMessage = useMemo(
    () => messages.some(message => message.role === "user"),
    [messages]
  );

  const handleConversationScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const viewport = event.currentTarget;
    isNearBottomRef.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 140;
  };

  const scrollConversationToBottom = (behavior: ScrollBehavior = "smooth") => {
    const scroll = () => {
      messagesEndRef.current?.scrollIntoView({
        behavior,
        block: "end"
      });
    };

    window.requestAnimationFrame(scroll);
    window.setTimeout(scroll, 0);
  };

  useEffect(() => {
    if (!forceScrollRef.current && !isNearBottomRef.current) return;

    const forced = forceScrollRef.current;
    scrollConversationToBottom(forced ? "auto" : "smooth");
    forceScrollRef.current = false;
    isNearBottomRef.current = true;

    return undefined;
  }, [messages.length, loading]);

  const presets: Array<{ label: string; mode: PoliticalAIMode; prompt: string; task: string }> = [
    {
      label: "Giải thích câu sai",
      mode: "EXPLAIN", task: "explain_wrong",
      prompt: ownWrongAnswers.length
        ? `Giải thích ${ownWrongAnswers.length} câu sai gần nhất của tôi${recentPractice ? ` trong “${recentPractice.title}” (${formatViScore(recentPractice.score)})` : ""}: vì sao đáp án đã chọn chưa đúng và cần ôn nội dung nào.`
        : "Giải thích câu sai gần nhất của tôi: vì sao đáp án đã chọn chưa đúng và cần ôn nội dung nào."
    },
    {
      label: "Giải thích khái niệm",
      mode: "EXPLAIN", task: "concept",
      prompt: "Giải thích khái niệm cốt lõi của bài/chuyên đề đang chọn bằng ngôn ngữ dễ hiểu, kèm ví dụ tại địa phương."
    },
    {
      label: "Tóm tắt",
      mode: "FAST", task: "summary",
      prompt: "Tóm tắt bài/chuyên đề đang chọn; nêu 3 ý chính và điểm áp dụng tại địa phương."
    },
    {
      label: "Ôn tập",
      mode: "DRILL", task: "review",
      prompt: "Tạo câu hỏi ôn tập từ bài/chuyên đề đang chọn, ưu tiên nội dung tôi còn chưa vững."
    },
    {
      label: "Tình huống",
      mode: "DEEP", task: "scenario",
      prompt: "Đưa một tình huống thực tiễn thuộc bài/chuyên đề đang chọn và hướng xử lý để tôi tự đối chiếu."
    }
  ];

  const detectMode = (question: string): PoliticalAIMode => {
    const text = question.toLowerCase();

    if (text.includes("tóm tắt") || text.includes("ý chính") || text.includes("nội dung cốt lõi")) {
      return "FAST";
    }

    if (
      text.includes("câu hỏi") ||
      text.includes("ôn tập") ||
      text.includes("trắc nghiệm") ||
      text.includes("kiểm tra nhanh")
    ) {
      return "DRILL";
    }

    if (
      text.includes("câu sai") ||
      text.includes("lỗi sai") ||
      text.includes("đáp án") ||
      text.includes("vì sao") ||
      text.includes("giải thích")
    ) {
      return "EXPLAIN";
    }

    if (
      text.includes("văn bản") ||
      text.includes("chính sách") ||
      text.includes("quy định") ||
      text.includes("nghị định") ||
      text.includes("thông tư") ||
      text.includes("luật")
    ) {
      return "POLICY";
    }

    if (text.includes("kế hoạch") || text.includes("lộ trình") || text.includes("5 ngày")) {
      return "STUDY_PLAN";
    }

    return selectedTopic ? "DEEP" : "FAST";
  };

  const buildRequest = (question: string, requestMode: PoliticalAIMode, task?: string): PoliticalAIRequest => {
    const fileId = fileIdFromTopic(selectedTopic);
    const inferredTask = task || (question.toLowerCase().includes("câu sai") ? "explain_wrong"
      : requestMode === "FAST" ? "summary" : requestMode === "DRILL" ? "review" : "concept");
    const exact = {
      task: inferredTask,
      lessonTitle: exactArg?.lessonTitle || selectedTopic?.title || exactArg?.title,
      topicId: exactArg?.topicId || selectedTopic?.id,
      topicTitle: exactArg?.topicTitle || recentPractice?.topicTitle || recentPractice?.title || selectedTopic?.title,
      versionLabel: exactArg?.versionLabel || selectedTopic?.version,
      source: exactArg?.source || (selectedTopic?.description && !/^https?:\/\//i.test(selectedTopic.description) ? selectedTopic.description : undefined),
      scope: exactArg?.scope,
      questionText: exactArg?.questionText,
      chosenAnswer: exactArg?.chosenAnswer,
      correctAnswer: exactArg?.correctAnswer,
      explanation: exactArg?.explanation,
      wrongAnswers: inferredTask === "explain_wrong" ? ownWrongAnswers : (exactArg?.wrongAnswers || []),
      remediationTitle: profile?.remediation?.[0]?.title,
      activeOfficialExam: Boolean(profile?.activeOfficialExam)
    };
    return {
      mode: requestMode,
      question,
      fileId: fileId || undefined,
      materialTitle: selectedTopic?.title || exactArg?.title,
      section: selectedTopic?.description || exactArg?.description,
      user: toPoliticalAIUser(user),
      context: {
        exact,
        currentMaterial: selectedTopic
          ? {
              id: selectedTopic.id, topicId: selectedTopic.id,
              title: selectedTopic.title, category: selectedTopic.category,
              description: selectedTopic.description, objective: selectedTopic.objective,
              tags: selectedTopic.tags, references: selectedTopic.references,
              versionLabel: selectedTopic.version, source: selectedTopic.description && !/^https?:\/\//i.test(selectedTopic.description) ? selectedTopic.description : undefined
            }
          : (exactArg ? { title: exactArg.title, topicId: exactArg.topicId, versionLabel: exactArg.versionLabel, source: exactArg.source, scope: exactArg.scope } : {}),
        weakTopics: (profile?.weakTopics || []).map(item => ({ id: item.topicId, title: item.topicTitle })),
        policyDocs: [],
        questionBank: [],
        conversation: messages.slice(-6).map(message => ({ role: message.role, content: message.content }))
      }
    };
  };

  const requestAI = async (payload: PoliticalAIRequest) => {
    if (payload.mode === "FAST" && payload.fileId) {
      const { mode: _mode, fileId, ...summaryPayload } = payload;
      return aiService.summarizeMaterial(fileId, summaryPayload);
    }

    if (payload.mode === "EXPLAIN") {
      const { mode: _mode, ...explainPayload } = payload;
      return aiService.explainQuestion(explainPayload);
    }

    if (payload.mode === "POLICY") {
      const { mode: _mode, ...policyPayload } = payload;
      return aiService.askPolicyQuestion(policyPayload);
    }

    if (payload.mode === "STUDY_PLAN") {
      const { mode: _mode, ...planPayload } = payload;
      return aiService.generateStudyPlan(planPayload);
    }

    return aiService.chatWithPoliticalAI(payload);
  };

  const handleSendMessage = async (
    event?: React.FormEvent,
    customPrompt?: string,
    customMode?: PoliticalAIMode,
    customTask?: string
  ) => {
    event?.preventDefault();

    const question = (customPrompt || inputText).trim();
    if (!question || loading || !aiEnabled) return;
    if (profile?.activeOfficialExam) {
      setErrorMsg("Đồng chí đang trong kỳ kiểm tra chính thức. AI không hỗ trợ trả lời trong kỳ kiểm tra; sau khi nộp bài, AI có thể giúp ôn lại câu sai nếu kỳ mở xem đáp án.");
      return;
    }
    const requestMode = customMode || detectMode(question);
    setLastQuestion({ text: question, mode: requestMode });
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrorMsg("Đang mất kết nối mạng. Câu hỏi đã được giữ lại; khi có mạng, đồng chí bấm Thử lại để gửi.");
      setInputText(question);
      return;
    }

    setErrorMsg("");
    setInputText("");

    const userMessage: TutorMessage = {
      id: `msg_${Date.now()}`,
      userId: user.id,
      role: "user",
      content: question,
      createdAt: new Date().toISOString()
    };

    forceScrollRef.current = true;
    setMessages(previous => [...previous, userMessage]);
    setLoading(true);
    scrollConversationToBottom("auto");
    onAnalyticsEvent?.("AI_PROMPT", {
      resourceType: "ai",
      resourceId: selectedTopic?.id,
      resourceTitle: selectedTopic?.title,
      category: selectedTopic?.category,
      metadata: { mode: requestMode, hasMaterial: Boolean(selectedTopic), hasReview: Boolean(recentPractice) }
    });

    try {
      const response = await requestAI(buildRequest(question, requestMode, customTask));
      setAiStatus("available");
      setAiErrorCode("");
      onAnalyticsEvent?.("AI_RESPONSE", {
        resourceType: "ai",
        resourceId: selectedTopic?.id,
        resourceTitle: selectedTopic?.title,
        category: selectedTopic?.category,
        metadata: {
          mode: requestMode,
          sourceCount: response.sources?.length || 0,
          warningCount: response.warnings?.length || 0,
          model: response.model,
          provider: response.provider
        }
      });

      setMessages(previous => [
        ...previous,
        {
          id: `msg_ai_${Date.now()}`,
          userId: user.id,
          role: "model",
          content: response.answer,
          sources: response.sources,
          warnings: (response.warnings || []).map(w => w === "NO_APPROVED_SOURCE"
                ? "Chưa đủ học liệu đã duyệt đúng chủ đề; AI không dùng nguồn khác chủ đề."
                : w === "AI_BOUNDARY" ? "Nội dung ngoài phạm vi hỗ trợ của AI." : w),
          createdAt: new Date().toISOString()
        }
      ]);
    } catch (error) {
      const notConfigured = error instanceof AIError && error.code === "AI_NOT_CONFIGURED";
      setAiStatus(notConfigured ? "unconfigured" : "unavailable");
      setAiErrorCode(error instanceof AIError ? error.code : "AI_UPSTREAM");
      setErrorMsg(error instanceof AIError ? error.userMessage : FAILURE_MESSAGE);
      // Giữ lại câu hỏi để đồng chí gửi lại mà không phải gõ lại.
      setInputText(previous => previous || question);
    } finally {
      setLoading(false);
    }
  };

  const clearHistory = () => setConfirmClearHistory(true);
  const executeClearHistory = () => {
    setConfirmClearHistory(false);
    setMessages([]);
    setErrorMsg("");
    forceScrollRef.current = true;
  };

  const renderText = (text: string) =>
    parseTutorTextBlocks(text).map((block, index) => {
      if (block.kind === "bulletList" || block.kind === "numberedList") {
        const ListTag = block.kind === "bulletList" ? "ul" : "ol";
        return (
          <ListTag
            key={index}
            className={`mt-1 space-y-1 pl-5 text-body leading-relaxed ${block.kind === "bulletList" ? "list-disc" : "list-decimal"}`}
          >
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} className="break-words">{renderInlineMarkdown(item)}</li>
            ))}
          </ListTag>
        );
      }
      if (block.kind === "heading") {
        return (
          <p key={index} className="mt-2 text-body font-extrabold leading-relaxed">
            {renderInlineMarkdown(block.text)}
          </p>
        );
      }
      return (
        <p key={index} className="mt-1 whitespace-pre-wrap break-words text-body leading-relaxed">
          {renderInlineMarkdown(block.text)}
        </p>
      );
    });

  return (
    <AppPage variant="workspace" className="ai-workspace flex h-full min-h-0 flex-col overflow-hidden bg-white" id="ai-chat-screen-layout">
      <AppWorkspace
        className="h-full min-h-0 overflow-hidden bg-white"
        topSlot={
          <>
            <div className="pixel-toolbar ai-toolbar-compact flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 py-1.5" style={{ maxHeight: "none" }}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-white">
                  <Sparkles size={14} className="text-yellow-300" />
                  <span className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white ${aiStatus === "available" ? "bg-green-500" : aiStatus === "unverified" ? "bg-yellow-400" : "bg-slate-400"}`} />
                </div>

                <div className="min-w-0 shrink">
                  <AppHeading level="h1" variant="title" className="whitespace-nowrap leading-tight">
                    AI Chính trị viên
                  </AppHeading>
                  <AppCaption className="whitespace-nowrap text-[var(--app-color-text-muted)] leading-tight">{statusCaption}</AppCaption>
                </div>
              </div>

              <div className="flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0">
                <label className="relative block min-w-0 flex-1 sm:flex-none">
                  <span className="sr-only">Tài liệu học tập</span>
                  <select
                    value={selectedTopicId}
                    onChange={event => setSelectedTopicId(event.target.value)}
                    className="min-h-11 w-full appearance-none truncate rounded-[9px] border border-[var(--app-color-border)] bg-slate-50 py-1 pl-3 pr-7 text-base font-bold text-[var(--app-color-text-secondary)] focus:outline-none sm:text-sm focus:ring-2 focus:ring-emerald-800/30 sm:w-[260px] sm:max-w-[260px] lg:w-[340px] lg:max-w-[340px]"
                    aria-label="Tài liệu học tập (không bắt buộc)"
                    title={selectedTopic?.title || "Chọn tài liệu học tập (không bắt buộc)"}
                  >
                    <option value="">Chọn tài liệu</option>
                    {sortByAudiencePriority(topics, topic => classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective)).map(topic => (
                      <option key={topic.id} value={topic.id}>
                        {topic.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={13} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--app-color-text-muted)]" />
                </label>

                {messages.length > 0 && <button
                  type="button"
                  onClick={clearHistory}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-sm font-semibold text-[var(--app-color-text-muted)] transition hover:bg-[var(--brand-warm)] hover:text-[var(--app-color-brand-primary-dark)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-800/40"
                  title="Xóa lịch sử trò chuyện"
                  aria-label="Xóa lịch sử trò chuyện"
                >
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="hidden xl:inline">Xóa lịch sử</span>
                </button>}
              </div>
            </div>

            <div className="border-b border-[var(--app-color-divider)] bg-[var(--app-color-surface-soft)] px-3 py-2 text-xs leading-relaxed text-[var(--app-color-text-secondary)]">
              {profile?.activeOfficialExam ? (
                <span><strong>Đang trong kỳ kiểm tra chính thức:</strong> AI không hỗ trợ trả lời trong kỳ kiểm tra.</span>
              ) : selectedTopic || exactArg?.title ? (
                <span><strong>Ngữ cảnh đối chiếu:</strong> {selectedTopic?.title || exactArg.title}
                  {(selectedTopic?.version || exactArg?.versionLabel) ? ` · Phiên bản ${selectedTopic?.version || exactArg.versionLabel}` : ""}
                  {(selectedTopic?.references?.[0] || exactArg?.source) ? ` · Nguồn: ${selectedTopic?.references?.[0] || exactArg.source}` : ""}
                  {ownWrongAnswers.length ? ` · ${ownWrongAnswers.length} câu sai đã ghi nhận` : ""}.
                  Câu trả lời tách căn cứ đã duyệt khỏi phần giải thích tham khảo; AI không thay cán bộ giảng dạy.</span>
              ) : (
                <span>Chưa chọn tài liệu đối chiếu. AI chỉ trả lời khi có học liệu đã duyệt đúng chủ đề; không nhập nội dung mật hoặc dữ liệu cá nhân nhạy cảm.</span>
              )}
            </div>
            {aiStatus === "unconfigured" && (
              <div className="px-3 py-1.5 border-b border-amber-100 bg-amber-50 text-xs font-semibold text-amber-800">
                AI chưa được kích hoạt.
              </div>
            )}
            {aiStatus === "unavailable" && (
              <div className="px-3 py-1.5 border-b border-red-100 bg-red-50 text-xs font-semibold text-red-800">
                {errorMsg || "AI Chính trị viên tạm thời chưa khả dụng. Vui lòng thử lại sau hoặc tiếp tục học tài liệu, ôn tập."}
              </div>
            )}
          </>
        }
        bottomSlot={
          <AppBottomBar safeArea={false} elevated={false} className="shrink-0 border-t border-[var(--app-color-divider)]">
            <ChatComposer
              value={inputText}
              onChange={setInputText}
              onSubmit={handleSendMessage}
              disabled={!aiEnabled}
              loading={loading}
              placeholder={aiEnabled ? undefined : "AI chưa được kích hoạt"}
              presets={[]}
              showDisclaimer={!hasUserMessage}
              onPresetClick={preset => {
                const match = presets.find(item => item.label === preset.label);
                if (match) void handleSendMessage(undefined, match.prompt, match.mode, match.task);
              }}
            />
          </AppBottomBar>
        }
      >
        <AppScrollable
          ref={conversationRef}
          hideScrollbar
          onScroll={handleConversationScroll}
          className="ai-conversation-scroll overflow-x-hidden bg-white px-2.5 pb-2 pt-2"
          id="ai-messages-viewport"
        >
          {!hasUserMessage && messages.length === 0 && (
            <div className="mx-auto flex w-full max-w-[820px] lg:max-w-[1040px] flex-col items-center justify-center px-2 py-8 text-center">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-white">
                <Sparkles size={16} className="text-yellow-300" />
              </div>
              <p className="text-lg font-bold text-[var(--app-color-text-primary)]">Đồng chí cần hỗ trợ nội dung nào?</p>
              <p className="mt-2 text-sm text-[var(--app-color-text-muted)]">Không nhập thông tin mật. Đối chiếu câu trả lời với tài liệu chính thức.</p>
              <div className="mt-5 grid w-full max-w-[680px] lg:max-w-[920px] gap-2 text-left sm:grid-cols-2" aria-label="Câu hỏi gợi ý">
                {presets.map(preset => (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={!aiEnabled || loading}
                    onClick={() => void handleSendMessage(undefined, preset.prompt, preset.mode, preset.task)}
                    className="min-h-11 rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3 py-2.5 text-left transition hover:border-[var(--app-color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
                  >
                    <span className="block break-words text-sm font-bold leading-snug text-[var(--app-color-text-primary)]">{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map(message => (
            <ChatBubble
              key={message.id}
              role={message.role === "model" ? "model" : "user"}
              content={renderText(message.content)}
              sources={message.sources}
              warnings={message.warnings}
            />
          ))}

          {loading && <ChatBubble role="model" content={null} loading />}

          {errorMsg && (
            <div className="mr-auto flex max-w-[94%] flex-wrap items-center gap-2 rounded-[10px] bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
              {lastQuestion && !profile?.activeOfficialExam && (
                <button type="button" disabled={loading} onClick={() => void handleSendMessage(undefined, lastQuestion.text, lastQuestion.mode)}
                  className="min-h-11 rounded-[9px] border border-red-200 bg-white px-3 font-extrabold disabled:opacity-50">Thử lại</button>
              )}
            </div>
          )}

          <div ref={messagesEndRef} />
        </AppScrollable>
      </AppWorkspace>
      <ConfirmDialog
        open={confirmClearHistory}
        title="Xóa lịch sử trò chuyện?"
        description="Toàn bộ lịch sử trò chuyện đang hiển thị trên màn hình này sẽ bị xóa và không khôi phục được."
        confirmLabel="Xóa lịch sử"
        cancelLabel="Hủy"
        danger
        onCancel={() => setConfirmClearHistory(false)}
        onConfirm={executeClearHistory}
      />
    </AppPage>
  );
}
