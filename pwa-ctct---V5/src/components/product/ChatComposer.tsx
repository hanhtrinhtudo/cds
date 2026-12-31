import React, { useEffect, useRef } from "react";
import { Plus, Send } from "lucide-react";
import { IconButton, AppCaption } from "../ui";

export interface ChatPreset { label: string; value?: string; }
export interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event?: React.FormEvent) => void;
  disabled?: boolean;
  loading?: boolean;
  placeholder?: string;
  presets?: ChatPreset[];
  onPresetClick?: (preset: ChatPreset) => void;
  showDisclaimer?: boolean;
  disclaimer?: string;
  onOpenTools?: () => void;
  onFocus?: () => void;
}

export function ChatComposer({
  value, onChange, onSubmit, disabled = false, loading = false,
  placeholder = "Nhập câu hỏi...", showDisclaimer = true,
  disclaimer = "Không nhập nội dung mật · Đối chiếu nguồn chính thức.",
  onOpenTools, onFocus
}: ChatComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const lineHeight = 24;
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), lineHeight * 5 + 20)}px`;
  }, [value]);
  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || composingRef.current || (event.nativeEvent as any).isComposing) return;
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    if (coarse || (typeof window !== "undefined" && window.innerWidth < 768)) return;
    event.preventDefault();
    if (value.trim() && !disabled && !loading) onSubmit();
  };
  return (
    <div className="shrink-0 overflow-hidden bg-[var(--app-color-surface)]">
      <div className="ai-composer-shell border-t border-[var(--app-color-divider)] px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-1.5 sm:px-3">
        <form onSubmit={onSubmit} className="ai-composer-form mx-auto flex w-full max-w-[1040px] items-end gap-1.5">
          <IconButton type="button" disabled={disabled || loading} variant="ghost" size="md"
            icon={<Plus size={22} />} aria-label="Mở công cụ hỗ trợ học tập" title="Công cụ hỗ trợ học tập"
            onClick={onOpenTools} className="shrink-0" />
          <textarea id="ai-question-input" ref={textareaRef} value={value} rows={1}
            onChange={event => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onCompositionStart={() => { composingRef.current = true; }}
            onCompositionEnd={() => { composingRef.current = false; }}
            onFocus={onFocus}
            disabled={disabled || loading} placeholder={placeholder}
            aria-label="Nhập câu hỏi cho AI Chính trị viên" enterKeyHint="enter" autoComplete="off"
            className="ai-composer-textarea motion-interactive max-h-[140px] min-h-11 min-w-0 flex-1 resize-none overflow-y-auto rounded-[18px] border-0 bg-[var(--app-color-surface-soft)] px-3.5 py-2.5 text-base leading-6 shadow-none outline-none focus:outline-none focus:ring-2 focus:ring-emerald-800/40" />
          <IconButton type="submit" disabled={!value.trim() || disabled || loading} variant="primary" size="md"
            icon={<Send size={20} />} id="btn-ai-send" aria-label="Gửi câu hỏi cho AI Chính trị viên" className="ai-composer-send h-12 w-12 min-w-12 shrink-0 touch-manipulation" />
        </form>
        {showDisclaimer && <AppCaption align="center" aria-label={disclaimer} className="ai-composer-disclaimer mx-auto mt-0.5 block max-w-[1040px] truncate whitespace-nowrap px-2 text-center text-[10.5px] leading-4 text-[var(--app-color-text-muted)] sm:text-[11px]">{disclaimer}</AppCaption>}
      </div>
    </div>
  );
}
export default ChatComposer;
