import React from "react";
import { Check, Copy, Pencil, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { AppCaption } from "../ui";

export interface ChatSource {
  type?: string;
  title: string;
  id?: string;
  url?: string;
  documentId?: string;
  fileId?: string;
}

export interface ChatBubbleProps {
  role: "user" | "model" | "system";
  content: React.ReactNode;
  sources?: ChatSource[];
  warnings?: string[];
  timestamp?: string;
  loading?: boolean;
  compact?: boolean;
  actions?: {
    copied?: boolean;
    feedback?: "like" | "dislike" | null;
    disabled?: boolean;
    onCopy?: () => void;
    onFeedback?: (value: "like" | "dislike") => void;
    onRegenerate?: () => void;
    onEditQuestion?: () => void;
  };
}

export function ChatBubble({
  role,
  content,
  sources = [],
  warnings = [],
  timestamp,
  loading = false,
  compact = false,
  actions
}: ChatBubbleProps) {
  const isAI = role === "model" || role === "system";
  // Hiển thị mỗi tài liệu một lần, kể cả hội thoại cũ đã lưu nguồn trùng.
  const uniqueSources = sources.filter((source, index) => {
    const key = String(source.documentId || source.fileId || source.id || "").replace(/#c\d+$/, "")
      || source.title.toLowerCase();
    return sources.findIndex(other =>
      (String(other.documentId || other.fileId || other.id || "").replace(/#c\d+$/, "")
        || other.title.toLowerCase()) === key) === index;
  });

  return (
    <div className={`motion-message mb-2 flex min-w-0 ${isAI ? "mr-auto w-full max-w-full sm:max-w-[96%]" : "ml-auto max-w-[88%] flex-row-reverse sm:max-w-[72%]"}`}>
      <div
        className={[
          "min-w-0 max-w-full overflow-wrap-anywhere rounded-[var(--app-radius-compact)]",
          compact ? "p-2" : isAI ? "px-2 py-1.5 sm:px-3" : "px-3 py-2",
          isAI ? "bg-transparent text-[var(--app-color-text-primary)]" : "bg-[var(--app-color-brand-primary)] text-white rounded-tr-md"
        ].join(" ")}
      >
        {loading ? (
          <div className="flex items-center gap-1 py-1" aria-label="AI đang trả lời" role="status">
            <span className="motion-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--app-color-brand-primary)]" />
            <span className="motion-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--app-color-brand-primary)]" />
            <span className="motion-typing-dot h-1.5 w-1.5 rounded-full bg-[var(--app-color-brand-primary)]" /><span className="ml-1 text-sm font-semibold text-[var(--app-color-text-muted)]">AI đang trả lời...</span>
          </div>
        ) : (
          content
        )}

        {timestamp && (
          <AppCaption className={isAI ? "mt-1 text-[var(--app-color-text-muted)]" : "mt-1 text-red-100"}>
            {timestamp}
          </AppCaption>
        )}

        {isAI && !loading && actions && (
          <div className="-ml-2 mt-0.5 flex items-center" aria-label="Thao tác với câu trả lời">
            {actions.onCopy && <button type="button" disabled={actions.disabled} onClick={actions.onCopy} aria-label={actions.copied ? "Đã sao chép câu trả lời" : "Sao chép câu trả lời"} title={actions.copied ? "Đã sao chép" : "Sao chép"} className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--app-color-text-muted)] hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] disabled:opacity-40">{actions.copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}</button>}
            {actions.onFeedback && <>
              <button type="button" disabled={actions.disabled} onClick={() => actions.onFeedback?.("like")} aria-label="Câu trả lời hữu ích" aria-pressed={actions.feedback === "like"} title="Hữu ích" className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] disabled:opacity-40 ${actions.feedback === "like" ? "text-[var(--app-color-brand-primary)]" : "text-[var(--app-color-text-muted)]"}`}><ThumbsUp size={17} aria-hidden="true" /></button>
              <button type="button" disabled={actions.disabled} onClick={() => actions.onFeedback?.("dislike")} aria-label="Câu trả lời chưa tốt" aria-pressed={actions.feedback === "dislike"} title="Chưa tốt" className={`flex h-11 w-11 items-center justify-center rounded-full hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] disabled:opacity-40 ${actions.feedback === "dislike" ? "text-red-700" : "text-[var(--app-color-text-muted)]"}`}><ThumbsDown size={17} aria-hidden="true" /></button>
            </>}
            {actions.onRegenerate && <button type="button" disabled={actions.disabled} onClick={actions.onRegenerate} aria-label="Tạo lại câu trả lời" title="Tạo lại" className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--app-color-text-muted)] hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] disabled:opacity-40"><RotateCcw size={17} aria-hidden="true" /></button>}
            {actions.onEditQuestion && <button type="button" disabled={actions.disabled} onClick={actions.onEditQuestion} aria-label="Chỉnh sửa câu hỏi" title="Chỉnh sửa câu hỏi" className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--app-color-text-muted)] hover:bg-[var(--app-color-surface-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)] disabled:opacity-40"><Pencil size={17} aria-hidden="true" /></button>}
          </div>
        )}

        {isAI && uniqueSources.length > 0 && (
          <details className="mt-2 border-t border-[var(--app-color-divider)] pt-1.5">
            <summary className="cursor-pointer list-none text-caption font-extrabold text-[var(--app-color-text-secondary)]">
              Nguồn tham khảo ({uniqueSources.length})
            </summary>
            <div className="motion-collapse mt-1 space-y-1">
              {uniqueSources.map((source, index) =>
                source.url ? (
                  <a
                    key={`${source.type}-${source.id || index}`}
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-xs font-bold text-[var(--app-color-brand-primary)] underline break-words"
                  >
                    {source.title}
                  </a>
                ) : (
                  <AppCaption key={`${source.type}-${source.id || index}`} className="text-[var(--app-color-text-secondary)]">
                    {source.title}
                  </AppCaption>
                )
              )}
            </div>
          </details>
        )}

        {isAI &&
          warnings.map((warning, index) => (
            <AppCaption key={index} className="mt-1.5 block rounded-lg bg-[var(--app-color-warning-soft)] px-2 py-1 text-[var(--app-color-warning)]">
              {warning}
            </AppCaption>
          ))}
      </div>
    </div>
  );
}

export default ChatBubble;
