import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, ChevronDown, MoreVertical, Sparkles, Trash2, X } from "lucide-react";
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
import { isDocumentBoundAIQuestion } from "../utils/aiGuard";

interface AITutorProps {
  user: User;
  topics: LearningTopic[];
  topicsLoadState?: { status?: string; error?: string };
  onLoadTopics?: () => Promise<unknown> | unknown;
  activeTopicArg: any;
  onClearTopicArg: () => void;
  onAnalyticsEvent?: (eventType: AnalyticsEventType, event?: Partial<AnalyticsEventPayload>) => void;
  onBack?: () => void;
  syncSlot?: React.ReactNode;
}

type TutorMessage = AIChatMessage & {
  sources?: PoliticalAISource[];
  warnings?: string[];
  prompt?: { text: string; mode: PoliticalAIMode; task?: string; selectedTopic?: LearningTopic; exactArg?: any; ignoreSelectedContext?: boolean };
};

const FAILURE_MESSAGE =
  "AI Chính trị viên chưa sẵn sàng. Đồng chí vẫn có thể học tài liệu, làm bài ôn tập và xem lại đáp án.";

const isSmallTalkQuestion = (text: string) => /^(xin chào|chào|chào bạn|chào đồng chí|hello|hi|hey|alo|cảm ơn|cảm ơn bạn|cảm ơn đồng chí|tạm biệt|hẹn gặp lại|ok|oke|vâng|dạ|uh|ừm)[!.?\s]*$/i.test(text.trim());

type AIStatus = "unconfigured" | "unverified" | "available" | "unavailable";

const fileIdFromTopic = (topic?: LearningTopic) =>
  topic?.lessonFile?.fileId || (topic?.id.startsWith("cds_material_") ? topic.id.replace(/^cds_material_/, "") : "");
const fileIdFromExactArg = (arg: any) =>
  arg?.lessonFile?.fileId || arg?.fileId || (String(arg?.id || "").startsWith("cds_material_") ? String(arg.id).replace(/^cds_material_/, "") : "");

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
  topicsLoadState,
  onLoadTopics,
  activeTopicArg,
  onClearTopicArg,
  onAnalyticsEvent,
  onBack,
  syncSlot
}: AITutorProps) {
  topics = topics.filter((topic, index) =>
    topic.editorialStatus === "published" &&
    topics.findIndex(item => item.id === topic.id && String((item as any).version || "") === String((topic as any).version || "")) === index);
  const conversationKey = `cds_ai_conversation:${user.id}`;
  const [messages, setMessages] = useState<TutorMessage[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(conversationKey) || "[]");
      return Array.isArray(saved) ? saved.filter((m:any)=>m&&(m.role==="user"||m.role==="model")&&typeof m.content==="string").slice(-20) : [];
    } catch { return []; }
  });
  const draftKey = `cds_ai_draft:${user.id}`;
  const [inputText, setInputText] = useState(() => {
    try { return sessionStorage.getItem(draftKey) || ""; } catch { return ""; }
  });
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const contextKey = `cds_ai_context:${user.id}`;
  const [exactArg, setExactArg] = useState<any>(() => {
    try { return JSON.parse(sessionStorage.getItem(contextKey) || "null")?.exactArg || null; } catch { return null; }
  });
  const [lastQuestion, setLastQuestion] = useState<{ text: string; mode: PoliticalAIMode; task?: string; selectedTopic?: LearningTopic; exactArg?: any; ignoreSelectedContext?: boolean } | null>(null);
  useEffect(() => {
    try {
      if (inputText) sessionStorage.setItem(draftKey, inputText);
      else sessionStorage.removeItem(draftKey);
    } catch { /* nháp chỉ để khôi phục khi tải lại trang */ }
  }, [draftKey, inputText]);
  useEffect(() => {
    // Reload giữ hội thoại trong cùng phiên tab; chỉ text/citation đã hiện,
    // không prompt/câu sai/đáp án. Xóa lịch sử sẽ xóa cả bản lưu này.
    try {
      const clean = messages.slice(-20).map(({prompt, ...message}) => message);
      if (clean.length) sessionStorage.setItem(conversationKey, JSON.stringify(clean));
      else sessionStorage.removeItem(conversationKey);
    } catch { /* thiết bị chặn lưu trữ */ }
  }, [conversationKey, messages]);
  useEffect(() => {
    const viewport = window.visualViewport;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const height = viewport?.height || window.innerHeight;
        const offsetTop = viewport?.offsetTop || 0;
        const keyboardInset = Math.max(0, window.innerHeight - height - offsetTop);
        const root = document.documentElement;
        root.style.setProperty("--ai-visual-viewport-height", `${height}px`);
        root.style.setProperty("--ai-visual-viewport-top", `${offsetTop}px`);
        root.style.setProperty("--ai-keyboard-inset", `${keyboardInset}px`);
        root.classList.toggle("ai-keyboard-open", keyboardInset > 80);
      });
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      const root = document.documentElement;
      root.classList.remove("ai-keyboard-open");
      root.style.removeProperty("--ai-visual-viewport-height");
      root.style.removeProperty("--ai-visual-viewport-top");
      root.style.removeProperty("--ai-keyboard-inset");
    };
  }, []);
  useEffect(() => {
    let active = true;
    learnerProfileService.load(user.id, { topics }).then(loaded => { if (active) setProfile(loaded); }).catch(() => undefined);
    return () => { active = false; };
    // Chỉ tải hồ sơ của chính người học một lần khi mở AI.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);
  const [selectedTopicId, setSelectedTopicId] = useState(() => {
    try { return String(JSON.parse(sessionStorage.getItem(contextKey) || "null")?.selectedTopicId || ""); } catch { return ""; }
  });
  const [loading, setLoading] = useState(false);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextDetailOpen, setContextDetailOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [copiedMessageId, setCopiedMessageId] = useState("");
  const [canScrollDown, setCanScrollDown] = useState(false);
  const feedbackKey = `cds_ai_feedback:${user.id}`;
  const [feedback, setFeedback] = useState<Record<string, "like" | "dislike">>(() => {
    try { return JSON.parse(localStorage.getItem(feedbackKey) || "{}"); } catch { return {}; }
  });
  const conversationRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const toolsButtonRef = useRef<HTMLButtonElement>(null);
  const toolsCloseRef = useRef<HTMLButtonElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const forceScrollRef = useRef(false);
  // Trạng thái ban đầu luôn là "chưa kiểm chứng": chỉ khi AI trả lời thành
  // công mới được ghi là đang hoạt động, không suy ra từ cấu hình phía client.
  const [aiStatus, setAiStatus] = useState<AIStatus>("unverified");
  const [, setAiErrorCode] = useState("");
  const aiEnabled = aiStatus !== "unconfigured";
  const statusCaption = profile?.activeOfficialExam
    ? "Đang trong kỳ kiểm tra chính thức"
    : aiStatus === "unavailable" ? "Tạm thời chưa sẵn sàng"
    : aiStatus === "unconfigured" ? "Chưa được kích hoạt" : "";

  const topicsLoading = topicsLoadState?.status === "loading";
  const topicsLoadError = topicsLoadState?.status === "error" || topicsLoadState?.status === "stale"
    ? (topicsLoadState.error || "Chưa tải được tài liệu đã phát hành.") : "";
  const loadTopics = React.useCallback(() => { void onLoadTopics?.(); }, [onLoadTopics]);
  // Vào Hỏi AI trực tiếp phải tự nạp bài đã phát hành, không phụ thuộc
  // việc người học đã mở Học tập trước đó.
  const initialTopicsLoadRef = useRef(false);
  useEffect(() => {
    if (initialTopicsLoadRef.current) return;
    initialTopicsLoadRef.current = true;
    loadTopics();
  }, [loadTopics]);
  const openTools = React.useCallback(() => { loadTopics(); setToolsOpen(true); }, [loadTopics]);
  useEffect(() => {
    if (toolsOpen) toolsCloseRef.current?.focus();
  }, [toolsOpen]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (toolsOpen) { setToolsOpen(false); toolsButtonRef.current?.focus(); }
      else if (menuOpen) { setMenuOpen(false); menuButtonRef.current?.focus(); }
      else if (contextDetailOpen) setContextDetailOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [toolsOpen, menuOpen, contextDetailOpen]);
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

  useEffect(() => {
    // Reload không mất chip tài liệu: chỉ lưu định danh exact đã làm sạch
    // trong sessionStorage theo user, không lưu câu sai/đáp án/nội dung.
    try {
      if (!selectedTopicId && !exactArg?.title && !exactArg?.id) { sessionStorage.removeItem(contextKey); return; }
      const cleanExact = exactArg ? {
        id: exactArg.id, recordId: exactArg.recordId,
        fileId: fileIdFromExactArg(exactArg) || undefined,
        lessonFile: fileIdFromExactArg(exactArg) ? { fileId: fileIdFromExactArg(exactArg) } : undefined,
        title: exactArg.title, lessonTitle: exactArg.lessonTitle, topicId: exactArg.topicId,
        topicTitle: exactArg.topicTitle, versionLabel: exactArg.versionLabel, version: exactArg.version,
        source: exactArg.source, scope: exactArg.scope
      } : null;
      sessionStorage.setItem(contextKey, JSON.stringify({ selectedTopicId, exactArg: cleanExact }));
      // Chip cũng nằm trên URL theo mã tài liệu để reload/
      // chia sẻ link khôi phục exact tài liệu kể cả sessionStorage bị xóa.
      const urlTopicId = selectedTopicId || cleanExact?.id || (cleanExact?.fileId ? `cds_material_${cleanExact.fileId}` : "");
      if (urlTopicId && window.location.hash.startsWith("#/hoi-ai")) {
        const params = new URLSearchParams(); params.set("topicId", urlTopicId);
        window.history.replaceState(null, "", `#/hoi-ai?${params.toString()}`);
      }
    } catch { /* thiết bị chặn lưu trữ: chip chỉ sống trong phiên trang */ }
  }, [contextKey, exactArg, selectedTopicId]);

  const preloadedTopicRef = useRef("");
  useEffect(() => {
    // Ngữ cảnh exact từ bài đang học thắng selectedTopic suy ra: live
    // ae5d0b6 chip hiện "Xây dựng đội ngũ cán bộ" khi vào từ bài
    // "Dân tộc tôn giáo" vì hai bài dùng chung topicId/category.
    const recordId = exactArg?.id || exactArg?.recordId || selectedTopic?.id;
    const fileId = fileIdFromExactArg(exactArg) || fileIdFromTopic(selectedTopic);
    const key = `${recordId || ""}:${fileId}`;
    if (!fileId || preloadedTopicRef.current === key) return;
    preloadedTopicRef.current = key;
    aiService.preloadMaterial({
      recordId, fileId, title: exactArg?.title || exactArg?.lessonTitle || selectedTopic?.title,
      topicId: exactArg?.topicId || selectedTopic?.topicId || recordId,
      versionLabel: exactArg?.versionLabel || exactArg?.version || selectedTopic?.versionLabel || selectedTopic?.version,
      source: exactArg?.source || selectedTopic?.source
    });
  }, [exactArg, selectedTopic]);

  const recentPractice = profile?.summary.latestPractice || null;
  const contextTitle = exactArg?.title || exactArg?.lessonTitle || exactArg?.topicTitle || selectedTopic?.title || "";
  const contextVersion = exactArg?.versionLabel || exactArg?.version || selectedTopic?.versionLabel || selectedTopic?.version || "";
  const contextSource = exactArg?.source || selectedTopic?.source || "";
  const ownWrongAnswers = useMemo(() => {
    const fromArg = Array.isArray(exactArg?.wrongAnswers) ? exactArg.wrongAnswers : [];
    if (fromArg.length) return fromArg;
    const recent = recentPractice?.wrongAnswers || [];
    if (!contextTitle) return recent;
    // Khi đã chọn đúng tài liệu (vd Golden), không trộn câu sai của lượt
    // luyện khác chủ đề vào preset: chúng làm lệch truy xuất và guard.
    const norm = (value: unknown) => String(value || "").trim().toLowerCase();
    return recent.filter((item: any) =>
      norm(item.topicTitle) === norm(contextTitle) ||
      norm(recentPractice?.topicTitle) === norm(contextTitle) ||
      norm(recentPractice?.title) === norm(contextTitle));
  }, [contextTitle, exactArg, recentPractice]);

  useEffect(() => {
    if (!activeTopicArg) return;
    // Khớp exact theo thứ tự id -> fileId -> tiêu đề; topicId chỉ dùng khi
    // duy nhất. Nhiều legacy dùng chung topicId/category nên find theo
    // topicId từng chọn nhầm bài đầu danh sách (chip sai tài liệu).
    const activeFileId = fileIdFromExactArg(activeTopicArg);
    const activeTitle = String(activeTopicArg.title || activeTopicArg.lessonTitle || activeTopicArg.topicTitle || "").trim().toLowerCase();
    const byTopicId = activeTopicArg.topicId ? topics.filter(topic => topic.topicId === activeTopicArg.topicId || topic.id === activeTopicArg.topicId) : [];
    const matchingTopic =
      topics.find(topic => activeTopicArg.id && topic.id === activeTopicArg.id) ||
      topics.find(topic => activeFileId && fileIdFromTopic(topic) === activeFileId) ||
      topics.find(topic => activeTitle && topic.title.trim().toLowerCase() === activeTitle) ||
      (byTopicId.length === 1 && (!activeTitle || byTopicId[0].title.trim().toLowerCase() === activeTitle) ? byTopicId[0] : undefined);
    const urlTopicId = String(activeTopicArg.topicId || activeTopicArg.id || "");
    const storedExact = exactArg && (exactArg.id === urlTopicId || fileIdFromExactArg(exactArg) === activeFileId ||
      (urlTopicId.startsWith("cds_material_") && fileIdFromExactArg(exactArg) === urlTopicId.replace(/^cds_material_/, ""))) ? exactArg : null;
    const resolvedExact = activeTopicArg.title || activeTopicArg.lessonTitle || activeTopicArg.questionText
      ? activeTopicArg
      : storedExact || (matchingTopic ? {
          id: matchingTopic.id, fileId: fileIdFromTopic(matchingTopic) || undefined,
          lessonFile: fileIdFromTopic(matchingTopic) ? { fileId: fileIdFromTopic(matchingTopic) } : undefined,
          title: matchingTopic.title, topicId: matchingTopic.topicId || matchingTopic.id,
          versionLabel: matchingTopic.versionLabel || matchingTopic.version, source: matchingTopic.source
        } : urlTopicId.startsWith("cds_material_") ? {
          id: urlTopicId, fileId: urlTopicId.replace(/^cds_material_/, ""),
          lessonFile: { fileId: urlTopicId.replace(/^cds_material_/, "") }, topicId: urlTopicId
        } : activeTopicArg);
    setSelectedTopicId(matchingTopic?.id || (urlTopicId.startsWith("cds_material_") ? urlTopicId : ""));
    // Ngữ cảnh chính xác từ bài học/tình huống/tin tức/câu sai được giữ nguyên
    // để máy chủ truy xuất đúng phạm vi, không suy từ tiêu đề chung chung.
    // Reload chỉ còn mã tài liệu trên URL không ghi đè exact đã lưu.
    setExactArg(resolvedExact);
    const title = resolvedExact.title || resolvedExact.name || resolvedExact.topicTitle || matchingTopic?.title || "tài liệu đang học";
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
    const remaining = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    isNearBottomRef.current = remaining < 140;
    setCanScrollDown(remaining > 180);
  };
  const copyAnswer = async (message: TutorMessage) => {
    const text = message.content.replace(/^(?:Tra cứu chung · (?:Không phải nguồn chính thức|Chưa kiểm chứng)|Thông tin tham khảo · Ngoài học liệu đã duyệt)\s*/, "");
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = document.createElement("textarea");
      area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select(); document.execCommand("copy"); area.remove();
    }
    setCopiedMessageId(message.id);
    window.setTimeout(() => setCopiedMessageId(current => current === message.id ? "" : current), 1800);
  };
  const saveFeedback = (messageId: string, value: "like" | "dislike") => {
    setFeedback(previous => {
      const next = { ...previous };
      if (next[messageId] === value) delete next[messageId]; else next[messageId] = value;
      // Chưa có endpoint feedback AI: chỉ lưu trên thiết bị này, không giả
      // là đã gửi máy chủ. Giới hạn 100 mục để không phình localStorage.
      const entries = Object.entries(next).slice(-100);
      try { localStorage.setItem(feedbackKey, JSON.stringify(Object.fromEntries(entries))); } catch { /* thiết bị chặn lưu trữ */ }
      return Object.fromEntries(entries);
    });
  };
  const editQuestion = (question: string) => {
    setInputText(question);
    window.setTimeout(() => document.getElementById("ai-question-input")?.focus(), 0);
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

  const exactContextLabel = contextTitle
    ? `tài liệu “${contextTitle}”${contextVersion ? `, phiên bản ${contextVersion}` : ""}${contextSource ? `, nguồn ${contextSource}` : ""}`
    : "tài liệu đang chọn";
  const groundedOnly = "Chỉ bám đúng học liệu đã duyệt của tài liệu này; nêu căn cứ nguyên văn trong học liệu, không thêm ví dụ/ý ngoài nguồn.";
  const presets: Array<{ label: string; mode: PoliticalAIMode; prompt: string; task: string }> = [
    {
      label: "Giải thích câu sai",
      mode: "EXPLAIN", task: "explain_wrong",
      prompt: ownWrongAnswers.length
        ? `Dựa đúng ${exactContextLabel}, giải thích câu sai: “${ownWrongAnswers[0].questionText}”. ${groundedOnly}`
        : contextTitle
          ? `Dựa đúng ${exactContextLabel}, nêu nội dung cốt lõi cần nắm để tránh trả lời sai. ${groundedOnly}`
          : "Giải thích câu sai gần nhất của tôi dựa đúng học liệu đã duyệt của chuyên đề câu sai; nêu căn cứ nguyên văn trong học liệu, không thêm ý ngoài nguồn."
    },
    {
      label: "Giải thích khái niệm",
      mode: "EXPLAIN", task: "concept",
      prompt: `Giải thích khái niệm cốt lõi trong ${exactContextLabel}. ${groundedOnly}`
    },
    {
      label: "Tóm tắt",
      mode: "FAST", task: "summary",
      prompt: `Tóm tắt ý chính của ${exactContextLabel}. ${groundedOnly}`
    },
    {
      label: "Ôn tập",
      mode: "DRILL", task: "review",
      prompt: `Nêu nội dung cần ôn tập trong ${exactContextLabel}. ${groundedOnly}`
    },
    {
      label: "Tình huống",
      mode: "DEEP", task: "scenario",
      prompt: `Nêu căn cứ xử lý tình huống thuộc ${exactContextLabel}. ${groundedOnly}`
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

  const buildRequest = (question: string, requestMode: PoliticalAIMode, task?: string, ignoreSelectedContext = false, contextSnapshot?: { selectedTopic?: LearningTopic; exactArg?: any }): PoliticalAIRequest => {
    const selectedTopicForRequest = ignoreSelectedContext ? undefined : contextSnapshot ? contextSnapshot.selectedTopic : selectedTopic;
    const exactArgForRequest = ignoreSelectedContext ? null : contextSnapshot ? contextSnapshot.exactArg : exactArg;
    const fileId = fileIdFromExactArg(exactArgForRequest) || fileIdFromTopic(selectedTopicForRequest);
    // Chỉ preset (task truyền rõ) mới là yêu cầu gắn tài liệu. Câu hỏi tự do
    // không được suy thành summary/review/concept theo mode: handler từng xếp
    // mọi câu tra cứu chung vào document-bound và từ chối NO_APPROVED_SOURCE.
    const inferredTask = task || (question.toLowerCase().includes("câu sai") ? "explain_wrong" : undefined);
    const exact = {
      recordId: exactArgForRequest?.id || exactArgForRequest?.recordId || selectedTopicForRequest?.id, fileId: fileId || undefined,
      task: inferredTask,
      taskOrigin: task ? "preset" : inferredTask ? "context" : undefined,
      lessonTitle: exactArgForRequest?.lessonTitle || exactArgForRequest?.title || selectedTopicForRequest?.title,
      topicId: exactArgForRequest?.topicId || selectedTopicForRequest?.topicId || selectedTopicForRequest?.id,
      topicTitle: ignoreSelectedContext ? undefined : exactArgForRequest?.topicTitle || exactArgForRequest?.title || selectedTopicForRequest?.title || recentPractice?.topicTitle || recentPractice?.title,
      versionLabel: exactArgForRequest?.versionLabel || exactArgForRequest?.version || selectedTopicForRequest?.versionLabel || selectedTopicForRequest?.version,
      source: exactArgForRequest?.source || selectedTopicForRequest?.source || (selectedTopicForRequest?.description && !/^https?:\/\//i.test(selectedTopicForRequest.description) ? selectedTopicForRequest.description : undefined),
      scope: exactArgForRequest?.scope,
      questionText: inferredTask === "explain_wrong" ? exactArgForRequest?.questionText : undefined,
      chosenAnswer: inferredTask === "explain_wrong" ? exactArgForRequest?.chosenAnswer : undefined,
      correctAnswer: inferredTask === "explain_wrong" ? exactArgForRequest?.correctAnswer : undefined,
      explanation: inferredTask === "explain_wrong" ? exactArgForRequest?.explanation : undefined,
      wrongAnswers: inferredTask === "explain_wrong" ? ownWrongAnswers : [],
      remediationTitle: profile?.remediation?.[0]?.title,
      activeOfficialExam: Boolean(profile?.activeOfficialExam)
    };
    return {
      mode: requestMode,
      question,
      fileId: fileId || undefined,
      materialTitle: exactArgForRequest?.title || exactArgForRequest?.lessonTitle || selectedTopicForRequest?.title,
      section: exactArgForRequest?.description || selectedTopicForRequest?.description,
      user: toPoliticalAIUser(user),
      context: {
        exact,
        // Payload gọn: server chỉ cần định danh/phiên bản/nguồn + hội thoại
        // gần nhất cho câu tiếp nối; mô tả/mục tiêu/tags dài không gửi lặp.
        currentMaterial: exactArgForRequest?.title || exactArgForRequest?.id
          ? { id: exactArgForRequest.id || exactArgForRequest.recordId, fileId: fileId || undefined, title: exactArgForRequest.title || exactArgForRequest.lessonTitle, topicId: exactArgForRequest.topicId, versionLabel: exactArgForRequest.versionLabel || exactArgForRequest.version, source: exactArgForRequest.source, scope: exactArgForRequest.scope }
          : selectedTopicForRequest
            ? {
                id: selectedTopicForRequest.id, fileId: fileId || undefined, topicId: selectedTopicForRequest.topicId || selectedTopicForRequest.id,
                title: selectedTopicForRequest.title,
                versionLabel: selectedTopicForRequest.versionLabel || selectedTopicForRequest.version, source: selectedTopicForRequest.source || (selectedTopicForRequest.description && !/^https?:\/\//i.test(selectedTopicForRequest.description) ? selectedTopicForRequest.description : undefined)
              }
            : {},
        conversation: messages.slice(-4).map(message => ({ role: message.role, content: message.content.slice(0, 500) }))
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
    customTask?: string,
    reuseExistingMessage = false,
    contextSnapshot?: { selectedTopic?: LearningTopic; exactArg?: any; ignoreSelectedContext?: boolean }
  ) => {
    event?.preventDefault();

    const question = (customPrompt || inputText).trim();
    if (!question || loading || !aiEnabled) return;
    if (profile?.activeOfficialExam) {
      setErrorMsg("Đồng chí đang trong kỳ kiểm tra chính thức. AI không hỗ trợ trả lời trong kỳ kiểm tra; sau khi nộp bài, AI có thể giúp ôn lại câu sai nếu kỳ mở xem đáp án.");
      return;
    }
    const requestMode = customMode || detectMode(question);
    // Câu tự do không nhắc tài liệu/bài học/chuyên đề là tra cứu chung:
    // gỡ tài liệu đang chọn ngay trước khi gửi để header không còn hiện
    // chuyên đề không liên quan (vd Phan Bội Châu cạnh tài liệu đoàn kết).
    // Preset, chào hỏi và câu nhắc rõ tài liệu này vẫn giữ ngữ cảnh.
    const lastModelMessage = [...messages].reverse().find(message => message.role === "model");
    const followUpToGrounded = Boolean(lastModelMessage?.sources?.length) &&
      /(ý (thứ )?(nhất|hai|ba|tư|năm|đó|này)|nội dung (đó|này|trên|chính)|câu trả lời trên|tiếp tục|giải thích thêm|nói rõ hơn|vì sao vậy|thế còn|còn .{0,40}thì sao|(vai trò|ý nghĩa|nguyên nhân|giải pháp) của nó)/i.test(question);
    const selectedForClassification = contextSnapshot ? contextSnapshot.selectedTopic : selectedTopic;
    const exactForClassification = contextSnapshot ? contextSnapshot.exactArg : exactArg;
    const documentBoundQuestion = Boolean(customTask) || isSmallTalkQuestion(question) || followUpToGrounded || Boolean(contextSnapshot?.selectedTopic || contextSnapshot?.exactArg?.title) ||
      isDocumentBoundAIQuestion(question, {
        task: customTask, taskOrigin: customTask ? "preset" : undefined,
        lessonTitle: exactForClassification?.lessonTitle || exactForClassification?.title || selectedForClassification?.title,
        topicId: exactForClassification?.topicId || selectedForClassification?.topicId || selectedForClassification?.id,
        topicTitle: exactForClassification?.topicTitle || exactForClassification?.title || selectedForClassification?.title,
        wrongAnswers: []
      });
    const clearSelectedForGeneral = contextSnapshot ? Boolean(contextSnapshot.ignoreSelectedContext) : !documentBoundQuestion && Boolean(selectedTopic || exactArg?.title);
    if (clearSelectedForGeneral) {
      setSelectedTopicId("");
      setExactArg(null);
      setContextDetailOpen(false);
    }
    setLastQuestion({ text: question, mode: requestMode, task: customTask, selectedTopic: clearSelectedForGeneral ? undefined : contextSnapshot ? contextSnapshot.selectedTopic : selectedTopic, exactArg: clearSelectedForGeneral ? null : contextSnapshot ? contextSnapshot.exactArg : exactArg, ignoreSelectedContext: clearSelectedForGeneral });
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrorMsg("Đang mất kết nối mạng. Câu hỏi đã được giữ lại; khi có mạng, đồng chí bấm Thử lại để gửi.");
      if (!reuseExistingMessage) {
        setMessages(previous => [...previous, { id: `msg_${Date.now()}`, userId: user.id, role: "user", content: question, createdAt: new Date().toISOString() }]);
        setInputText("");
      }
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
    if (!reuseExistingMessage) setMessages(previous => [...previous, userMessage]);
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
      const response = await requestAI(buildRequest(question, requestMode, customTask, clearSelectedForGeneral, contextSnapshot));
      // Câu tra cứu chung không dùng tài liệu đang chọn thì gỡ ngữ cảnh cũ
      // khỏi header/payload lượt sau, tránh hiển thị chuyên đề không liên
      // quan (vd Dân tộc tôn giáo) cạnh câu hỏi Hoàng Hoa Thám. Preset và
      // câu grounded vẫn giữ đúng tài liệu; chào hỏi không làm mất ngữ cảnh.
      if (response.answerMode === "general" && !documentBoundQuestion && !customTask && !isSmallTalkQuestion(question)) {
        setSelectedTopicId("");
        setExactArg(null);
        setContextDetailOpen(false);
      }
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
          prompt: { text: question, mode: requestMode, task: customTask, selectedTopic: clearSelectedForGeneral ? undefined : contextSnapshot ? contextSnapshot.selectedTopic : selectedTopic, exactArg: clearSelectedForGeneral ? null : contextSnapshot ? contextSnapshot.exactArg : exactArg, ignoreSelectedContext: clearSelectedForGeneral },
          // Answer thiếu học liệu đã tự giải thích đầy đủ; không lặp lại
          // cùng cảnh báo thành hộp cam phía dưới.
          warnings: [...new Set((response.warnings || []).filter(w => w !== "GENERAL_KNOWLEDGE_NOT_OFFICIAL_SOURCE" && !/^LESSON_CONTENT_.*_INDEXED$/.test(w) && !((w === "NO_APPROVED_SOURCE" || w === "UNGROUNDED") && /^Chưa đủ (căn cứ|học liệu)/.test(response.answer))).map(w => w === "NO_APPROVED_SOURCE"
                ? "Chưa đủ học liệu đã duyệt đúng chủ đề; AI không dùng nguồn khác chủ đề."
                : w === "AI_BOUNDARY" ? "Nội dung ngoài phạm vi hỗ trợ của AI."
                : w === "UNGROUNDED" ? "Chưa đủ căn cứ từ học liệu đã duyệt cho nội dung gắn tài liệu này."
                : /^LESSON_CONTENT_/.test(w) || /^[A-Z][A-Z0-9_]{5,}$/.test(w) ? "Chưa đọc được nội dung tài liệu đã chọn; đồng chí đối chiếu tài liệu gốc hoặc báo cán bộ giảng dạy." : w))],
          createdAt: new Date().toISOString()
        }
      ]);
    } catch (error) {
      const notConfigured = error instanceof AIError && error.code === "AI_NOT_CONFIGURED";
      setAiStatus(notConfigured ? "unconfigured" : "unavailable");
      setAiErrorCode(error instanceof AIError ? error.code : "AI_UPSTREAM");
      setErrorMsg(error instanceof AIError ? error.userMessage : FAILURE_MESSAGE);
      // Câu hỏi đã nằm trong hội thoại; Thử lại dùng lại tin nhắn này, không nhân đôi.
    } finally {
      setLoading(false);
    }
  };

  const clearHistory = () => setConfirmClearHistory(true);
  const executeClearHistory = () => {
    setConfirmClearHistory(false);
    setMenuOpen(false);
    setMessages([]);
    try { sessionStorage.removeItem(conversationKey); } catch { /* ignore */ }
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
            className={`mt-1 space-y-0.5 pl-5 text-[14.5px] leading-[22px] sm:text-body sm:leading-relaxed ${block.kind === "bulletList" ? "list-disc" : "list-decimal"}`}
          >
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} className="whitespace-pre-line break-words">{renderInlineMarkdown(item)}</li>
            ))}
          </ListTag>
        );
      }
      if (block.kind === "heading") {
        return (
          <p key={index} className="mt-2 text-[14.5px] font-extrabold leading-[22px] sm:text-body sm:leading-relaxed">
            {renderInlineMarkdown(block.text)}
          </p>
        );
      }
      return (
        <p key={index} className="mt-1 whitespace-pre-wrap break-words text-[14.5px] leading-[22px] sm:text-body sm:leading-relaxed">
          {renderInlineMarkdown(block.text)}
        </p>
      );
    });

  return (
    <AppPage variant="workspace" className="ai-workspace flex h-[var(--ai-visual-viewport-height,100dvh)] max-h-full min-h-0 flex-col overflow-hidden bg-white lg:h-full" id="ai-chat-screen-layout">
      <AppWorkspace
        className="h-full min-h-0 overflow-hidden bg-white"
        topSlot={
          <header className="ai-chat-header relative flex min-h-14 shrink-0 items-center gap-0.5 border-b border-[var(--app-color-divider)] bg-[var(--app-color-surface)] px-1 sm:gap-1 sm:px-3" aria-label="AI Chính trị viên">
            <button type="button" onClick={onBack} aria-label="Quay lại" title="Quay lại" className="flex h-11 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] sm:w-11"><ArrowLeft size={21} aria-hidden="true" /></button>
            <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-white min-[380px]:flex"><Sparkles size={16} className="text-yellow-300" aria-hidden="true" /></div>
            <div className="min-w-0 flex-1">
              <AppHeading level="h1" variant="title" className="ai-chat-title whitespace-nowrap py-0.5">AI Chính trị viên</AppHeading>
              {(statusCaption || selectedTopic || exactArg?.title) && (
                <button type="button" disabled={!selectedTopic && !exactArg?.title} onClick={() => setContextDetailOpen(open => !open)} aria-expanded={contextDetailOpen}
                  className="block max-w-full truncate text-left text-xs font-semibold leading-4 text-[var(--app-color-text-muted)] disabled:cursor-default"
                  title={contextTitle || statusCaption}>
                  {statusCaption || `Tài liệu đang chọn: ${contextTitle}`}
                </button>
              )}
              {contextDetailOpen && (selectedTopic || exactArg?.title) && (
                <div className="absolute left-2 right-2 top-14 z-50 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-3 text-sm shadow-lg sm:left-auto sm:right-3 sm:w-96" role="status">
                  <p className="font-extrabold">{contextTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--app-color-text-secondary)]">
                    {contextVersion ? `Phiên bản ${contextVersion}. ` : ""}
                    {(contextSource || selectedTopic?.references?.[0]) ? `Nguồn: ${contextSource || selectedTopic?.references?.[0]}. ` : ""}
                    {ownWrongAnswers.length ? `${ownWrongAnswers.length} câu sai đã ghi nhận.` : ""}
                  </p>
                  <div className="mt-1 flex gap-2">
                    <button type="button" onClick={() => { setContextDetailOpen(false); openTools(); }} className="min-h-11 font-extrabold text-[var(--app-color-brand-primary)]">Đổi tài liệu</button>
                    <button type="button" onClick={() => { setSelectedTopicId(""); setExactArg(null); setContextDetailOpen(false); }} className="min-h-11 font-extrabold">Bỏ chọn tài liệu</button>
                  </div>
                </div>
              )}
            </div>
            {syncSlot}
            {/* Menu phụ chỉ có một chức năng thật là xóa lịch sử: chưa có
                tin nhắn nào thì không hiện nút ⋮ để tránh menu trống. */}
            {messages.length > 0 && <div className="relative shrink-0">
              <button ref={menuButtonRef} type="button" onClick={() => setMenuOpen(open => !open)} aria-label="Menu thao tác phụ" aria-expanded={menuOpen} className="flex h-11 w-10 items-center justify-center rounded-full hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] sm:w-11"><MoreVertical size={21} aria-hidden="true" /></button>
              {menuOpen && <div className="absolute right-0 top-12 z-50 w-56 rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-1.5 shadow-lg" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); clearHistory(); }} className="flex min-h-11 w-full items-center gap-2 rounded-[9px] px-3 text-left text-sm font-bold hover:bg-[var(--app-color-surface-soft)]"><Trash2 size={16} aria-hidden="true" />Xóa lịch sử trò chuyện</button>
              </div>}
            </div>}
          </header>
        }
        bottomSlot={
          <AppBottomBar safeArea={false} elevated={false} className="shrink-0">
            <ChatComposer
              value={inputText}
              onChange={setInputText}
              onSubmit={handleSendMessage}
              disabled={!aiEnabled}
              loading={loading}
              placeholder={aiEnabled ? "Nhập câu hỏi..." : "AI chưa được kích hoạt"}
              presets={[]}
              showDisclaimer
              onFocus={() => { isNearBottomRef.current = true; forceScrollRef.current = true; }}
              onOpenTools={() => { toolsButtonRef.current = menuButtonRef.current; openTools(); }}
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
          className="ai-conversation-scroll relative mx-auto w-full max-w-[1040px] overflow-x-hidden bg-white px-2.5 pb-2 pt-2 sm:px-3"
          id="ai-messages-viewport"
        >
          {!hasUserMessage && messages.length === 0 && (
            <div className="mx-auto flex w-full max-w-[820px] lg:max-w-[1040px] flex-col items-center justify-center px-2 py-8 text-center">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-[var(--app-color-brand-primary)] text-white">
                <Sparkles size={16} className="text-yellow-300" />
              </div>
<p className="text-lg font-bold text-[var(--app-color-text-primary)]">Đồng chí cần hỗ trợ nội dung nào?</p>
              <div className="mt-4 flex max-w-full flex-wrap justify-center gap-2" aria-label="Thao tác nhanh">
                {(selectedTopic || exactArg?.title) ? presets.slice(2,4).map(preset => <button key={preset.label} type="button" disabled={!aiEnabled || loading} onClick={() => void handleSendMessage(undefined, preset.prompt, preset.mode, preset.task)} className="min-h-11 rounded-full border border-[var(--app-color-border)] bg-white px-4 text-sm font-extrabold text-[var(--app-color-brand-primary)] disabled:opacity-50">{preset.label}</button>) : <button type="button" onClick={openTools} className="min-h-11 rounded-full border border-[var(--app-color-border)] bg-white px-4 text-sm font-extrabold text-[var(--app-color-brand-primary)]">Chọn tài liệu để tóm tắt, ôn tập</button>}
              </div>
            </div>
          )}

          {messages.map((message, index) => {
            const previousUser = [...messages.slice(0, index)].reverse().find(item => item.role === "user");
            const prompt = message.prompt || (previousUser ? { text: previousUser.content, mode: detectMode(previousUser.content) } : undefined);
            return (
              <ChatBubble
                key={message.id}
                role={message.role === "model" ? "model" : "user"}
                content={renderText(message.content)}
                sources={message.sources}
                warnings={message.warnings}
                actions={message.role === "model" && prompt && !isSmallTalkQuestion(prompt.text) && !/^Chào đồng chí\. Đồng chí cần tra cứu hay ôn tập nội dung nào\?$/.test(message.content.trim()) ? {
                  copied: copiedMessageId === message.id,
                  feedback: feedback[message.id] || null,
                  disabled: loading,
                  onCopy: () => void copyAnswer(message),
                  onFeedback: value => saveFeedback(message.id, value),
                  onRegenerate: prompt ? () => void handleSendMessage(undefined, prompt.text, prompt.mode, prompt.task, true, prompt) : undefined,
                  onEditQuestion: prompt ? () => editQuestion(prompt.text) : undefined
                } : undefined}
              />
            );
          })}

          {loading && <ChatBubble role="model" content={null} loading />}

          {errorMsg && (
            <div className="mr-auto flex max-w-[94%] flex-wrap items-center gap-2 rounded-[10px] bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
              {lastQuestion && !profile?.activeOfficialExam && (
                <button type="button" disabled={loading} onClick={() => void handleSendMessage(undefined, lastQuestion.text, lastQuestion.mode, lastQuestion.task, true, lastQuestion)}
                  className="min-h-11 rounded-[9px] border border-red-200 bg-white px-3 font-extrabold disabled:opacity-50">Thử lại</button>
              )}
            </div>
          )}

          {canScrollDown && !loading && (
            <button type="button" onClick={() => { forceScrollRef.current = true; scrollConversationToBottom("smooth"); setCanScrollDown(false); }}
              aria-label="Cuộn xuống nội dung mới nhất" title="Xuống nội dung mới nhất"
              className="ai-scroll-down sticky bottom-2 z-20 ml-auto mr-1 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--app-color-border)] bg-[var(--app-color-surface)]/90 shadow-sm backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]">
              <ChevronDown size={18} aria-hidden="true" />
            </button>
          )}
          <div ref={messagesEndRef} />
        </AppScrollable>
      </AppWorkspace>
      {toolsOpen && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center" role="presentation" onClick={() => setToolsOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Tài liệu và gợi ý" className="max-h-[88dvh] w-full overflow-y-auto rounded-t-[18px] bg-[var(--app-color-surface)] p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:max-w-[560px] sm:rounded-[18px]" onClick={event => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">Tài liệu và gợi ý</h2>
              <button ref={toolsCloseRef} type="button" onClick={() => { setToolsOpen(false); toolsButtonRef.current?.focus(); }} aria-label="Đóng công cụ" className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--app-color-surface-soft)]"><X size={20} aria-hidden="true" /></button>
            </div>
            <label className="relative block">
              <span className="mb-1 block text-sm font-extrabold">Tài liệu học tập <span className="font-semibold text-[var(--app-color-text-muted)]">(không bắt buộc)</span></span>
              <select disabled={topicsLoading} value={selectedTopicId} onChange={event => { setSelectedTopicId(event.target.value); setExactArg(null); setContextDetailOpen(false); setErrorMsg(""); }} aria-label="Tài liệu học tập (không bắt buộc)" className="min-h-11 w-full appearance-none truncate rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface-soft)] py-2 pl-3 pr-9 text-base font-bold focus:outline-none focus:ring-2 focus:ring-emerald-800/30">
                <option value="">{topicsLoading ? "Đang tải tài liệu..." : "Không chọn tài liệu"}</option>
                {sortByAudiencePriority(topics, topic => classifyAudienceFit(topic.title, topic.description, topic.category, topic.tags, topic.objective)).map(topic => <option key={topic.id} value={topic.id}>{topic.title}</option>)}
              </select>
              <ChevronDown size={16} className="pointer-events-none absolute bottom-3.5 right-3 text-[var(--app-color-text-muted)]" aria-hidden="true" />
            </label>
            {topicsLoading && <p role="status" className="mt-2 text-sm font-semibold text-[var(--app-color-text-muted)]">Đang tải tài liệu đã phát hành...</p>}
            {!topicsLoading && topicsLoadError && <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-[10px] bg-red-50 px-3 py-2 text-sm font-semibold text-red-800"><span>{topicsLoadError}</span><button type="button" onClick={loadTopics} className="min-h-11 rounded-[9px] border border-red-200 bg-white px-3 font-extrabold">Thử lại</button></div>}
            {!topicsLoading && !topicsLoadError && topics.length === 0 && <p role="status" className="mt-2 text-sm font-semibold text-[var(--app-color-text-muted)]">Chưa có tài liệu đã phát hành để chọn.</p>}
            {selectedTopic && <button type="button" onClick={() => { setToolsOpen(false); toolsButtonRef.current?.focus(); }} className="mt-2 min-h-11 w-full rounded-[10px] bg-[var(--app-color-brand-primary)] px-3 font-extrabold text-white">Dùng tài liệu này</button>}
            {errorMsg && <p role="alert" className="mt-3 rounded-[10px] bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{errorMsg}</p>}
            <div className="mt-4 grid gap-2" aria-label="Câu hỏi gợi ý">
              {presets.map(preset => (
                <button key={preset.label} type="button" disabled={!aiEnabled || loading}
                  onClick={() => {
                    if ((!selectedTopic && !exactArg?.title) && (preset.task !== "explain_wrong" || !ownWrongAnswers.length)) {
                      setErrorMsg("Đồng chí chọn tài liệu học tập trước, rồi bấm lại gợi ý để AI trả lời đúng nguồn đã duyệt.");
                      return;
                    }
                    setToolsOpen(false); void handleSendMessage(undefined, preset.prompt, preset.mode, preset.task);
                  }}
                  className="min-h-11 rounded-[10px] border border-[var(--app-color-border)] px-3 py-2.5 text-left text-sm font-bold hover:border-[var(--app-color-brand-primary)] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]">{preset.label}</button>
              ))}
            </div>
          </section>
        </div>
      )}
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
