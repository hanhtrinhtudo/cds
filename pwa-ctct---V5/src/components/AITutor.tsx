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
import { reviewService } from "../services/reviewService";
import { AppCaption, AppHeading, IconButton } from "./ui";
import { ChatBubble, ChatComposer } from "./product";
import { AppBottomBar, AppPage, AppScrollable, AppWorkspace } from "./layout";
import { AnalyticsEventPayload, AnalyticsEventType } from "../services/analyticsService";
import { classifyAudienceFit, sortByAudiencePriority } from "../utils/audience";
import { editorialStatusLabel } from "../services/educationQualityService";
import { permissionService } from "../services/permissionService";
import { parseTutorTextBlocks } from "../utils/aiTutorText";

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
    (!topic.editorialStatus || topic.editorialStatus === "approved" || topic.editorialStatus === "published") &&
    topics.findIndex(item => item.id === topic.id || item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()) === index);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState("");
  const [loading, setLoading] = useState(false);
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

  const recentReview = useMemo(
    () => reviewService.getReviewHistory()[0] || null,
    [messages.length]
  );

  useEffect(() => {
    if (!activeTopicArg) return;

    const matchingTopic = topics.find(topic => topic.id === activeTopicArg.id);
    if (matchingTopic) setSelectedTopicId(matchingTopic.id);

    const title = activeTopicArg.title || activeTopicArg.name || "tài liệu đang học";
    setInputText(`Tóm tắt tài liệu: "${title}". Nêu nội dung cốt lõi và câu hỏi tự ôn.`);
    onClearTopicArg();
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

  const presets: Array<{ label: string; mode: PoliticalAIMode; prompt: string }> = [
    {
      label: "Tóm tắt",
      mode: "FAST",
      prompt: "Tóm tắt tài liệu đang chọn; nêu 3 ý chính và điểm áp dụng tại địa phương."
    },
    {
      label: "Giải thích",
      mode: "EXPLAIN",
      prompt: "Giải thích nội dung khó hiểu bằng ngôn ngữ dễ hiểu và liên hệ thực tiễn tại địa phương."
    },
    {
      label: "Ôn tập",
      mode: "DRILL",
      prompt: "Tạo câu hỏi ôn tập từ tài liệu đang chọn, ưu tiên tình huống thực tiễn tại địa phương."
    },
    {
      label: "Tra cứu",
      mode: "POLICY",
      prompt: "Tra cứu và giải thích quy định liên quan đến nội dung đang học; không bịa số hiệu văn bản."
    },
    {
      label: "Kế hoạch",
      mode: "STUDY_PLAN",
      prompt: "Lập kế hoạch học tập ngắn ngày, phù hợp thời gian làm việc tại địa phương và kết quả ôn tập gần đây."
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

  const buildRequest = (question: string, requestMode: PoliticalAIMode): PoliticalAIRequest => {
    const fileId = fileIdFromTopic(selectedTopic);

    const safeReview = recentReview
      ? {
          sourceType: recentReview.sourceType,
          attemptId: recentReview.attemptId,
          title: recentReview.title,
          submittedAt: recentReview.submittedAt,
          score: recentReview.score,
          total: recentReview.total,
          correct: recentReview.correct,
          wrong: recentReview.wrong,
          skip: recentReview.skip,
          answers: recentReview.answers.slice(0, 20)
        }
      : {};

    return {
      mode: requestMode,
      question,
      fileId: fileId || undefined,
      materialTitle: selectedTopic?.title,
      section: selectedTopic?.description,
      user: toPoliticalAIUser(user),
      context: {
        currentMaterial: selectedTopic
          ? {
              id: selectedTopic.id,
              title: selectedTopic.title,
              category: selectedTopic.category,
              description: selectedTopic.description,
              objective: selectedTopic.objective,
              tags: selectedTopic.tags,
              references: selectedTopic.references
            }
          : {},
        recentReview: safeReview,
        weakTopics: topics
          .filter(topic => topic.status === LearningStatus.NEED_REVIEW)
          .map(topic => ({ id: topic.id, title: topic.title })),
        policyDocs: [],
        questionBank: [],
        conversation: messages
          .slice(-6)
          .map(message => ({ role: message.role, content: message.content }))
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
    customMode?: PoliticalAIMode
  ) => {
    event?.preventDefault();

    const question = (customPrompt || inputText).trim();
    if (!question || loading || !aiEnabled) return;

    const requestMode = customMode || detectMode(question);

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
      metadata: { mode: requestMode, hasMaterial: Boolean(selectedTopic), hasReview: Boolean(recentReview) }
    });

    try {
      const response = await requestAI(buildRequest(question, requestMode));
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
          warnings: response.warnings,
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

  const clearHistory = () => {
    if (!window.confirm("Đồng chí có muốn xóa lịch sử trò chuyện trên màn hình này?")) return;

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
                <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-700 text-white">
                  <Sparkles size={14} className="text-yellow-300" />
                  <span className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white ${aiStatus === "available" ? "bg-green-500" : aiStatus === "unverified" ? "bg-yellow-400" : "bg-slate-400"}`} />
                </div>

                <div className="min-w-0 shrink">
                  <AppHeading level="h3" variant="title" className="whitespace-nowrap leading-tight">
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
                    className="min-h-11 w-full appearance-none truncate rounded-[9px] border border-[var(--app-color-border)] bg-slate-50 py-1 pl-3 pr-7 text-xs font-bold text-[var(--app-color-text-secondary)] focus:outline-none focus:ring-2 focus:ring-red-700 sm:w-[260px] sm:max-w-[260px] lg:w-[340px] lg:max-w-[340px]"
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

                <button
                  type="button"
                  onClick={clearHistory}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-sm font-semibold text-[var(--app-color-text-muted)] transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700"
                  title="Xóa lịch sử trò chuyện"
                  aria-label="Xóa lịch sử trò chuyện"
                >
                  <Trash2 size={16} aria-hidden="true" />
                  <span className="hidden xl:inline">Xóa lịch sử</span>
                </button>
              </div>
            </div>

            <div className="border-b border-[var(--app-color-divider)] bg-[var(--app-color-surface-soft)] px-3 py-2 text-xs leading-relaxed text-[var(--app-color-text-secondary)]">
              {selectedTopic ? (
                <span><strong>Tài liệu đối chiếu:</strong> {selectedTopic.title}{permissionService.isManagement(user) ? ` · ${editorialStatusLabel(selectedTopic.editorialStatus)}${selectedTopic.version ? ` · Phiên bản ${selectedTopic.version}` : ""}` : ""}. Câu trả lời chỉ để tham khảo, cần đối chiếu tài liệu và văn bản chính thức.</span>
              ) : (
                <span>Chưa chọn tài liệu đối chiếu. Câu trả lời chỉ để tham khảo, cần đối chiếu tài liệu và văn bản chính thức; không nhập nội dung mật hoặc dữ liệu cá nhân nhạy cảm.</span>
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
                if (match) void handleSendMessage(undefined, match.prompt, match.mode);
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
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-red-700 text-white">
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
                    onClick={() => void handleSendMessage(undefined, preset.prompt, preset.mode)}
                    className="min-h-11 rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] px-3 py-2.5 text-left transition hover:border-[var(--app-color-brand-primary)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
                  >
                    <span className="block break-words text-sm font-bold leading-snug text-[var(--app-color-text-primary)]">{preset.label}</span>
                    <span className="mt-1 block break-words text-sm leading-relaxed text-[var(--app-color-text-muted)]">{preset.prompt}</span>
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
            <div className="mr-auto flex max-w-[94%] items-start gap-2 rounded-2xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </AppScrollable>
      </AppWorkspace>
    </AppPage>
  );
}
