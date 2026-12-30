import React from "react";
import { Bookmark, Bot } from "lucide-react";
import { Badge, Button, Card, IconButton, AppCaption, AppText } from "../ui";

export interface LearningCardProps {
  title: string;
  description?: string;
  category?: string;
  audienceLabel?: string;
  required?: boolean;
  estimatedMinutes?: number;
  difficulty?: string;
  statusLabel?: string;
  progressPercent?: number;
  hasQuiz?: boolean;
  pdfAvailable?: boolean;
  onOpen?: () => void;
  onAskAI?: () => void;
  actionLabel?: string;
  bookmarked?: boolean;
  onToggleBookmark?: () => void;
  bookmarkAriaLabel?: string;
  showBookmark?: boolean;
  className?: string;
}

export function LearningCard({
  title,
  description,
  category,
  audienceLabel,
  required,
  estimatedMinutes,
  difficulty,
  statusLabel,
  progressPercent,
  hasQuiz,
  pdfAvailable,
  onOpen,
  onAskAI,
  actionLabel = "Mở bài học",
  bookmarked = false,
  onToggleBookmark,
  bookmarkAriaLabel,
  showBookmark = false,
  className = ""
}: LearningCardProps) {
  const displaysBookmark = showBookmark && Boolean(onToggleBookmark);

  return (
    <Card className={["relative flex h-full flex-col space-y-2.5 p-4", className].filter(Boolean).join(" ")}>
      <div className="flex min-w-0 items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <AppText variant="bodyS" weight="bold" className="break-words text-[16px] leading-snug text-[var(--app-color-text-primary)] line-clamp-3">{title}</AppText>
          {description && <AppCaption className="mt-1 break-words line-clamp-2 text-[var(--app-color-text-secondary)]">{description}</AppCaption>}
        </div>
        {displaysBookmark && (
        <IconButton
          type="button"
          size="sm"
          variant="ghost"
          aria-label={bookmarkAriaLabel || (bookmarked ? `Bỏ lưu ${title}` : `Lưu ${title}`)}
          aria-pressed={bookmarked}
          title={bookmarked ? "Bỏ lưu bài học" : "Lưu bài học"}
          icon={<Bookmark size={16} className={bookmarked ? "fill-amber-400 text-amber-500" : ""} />}
          className={[
            "shrink-0",
            bookmarked ? "text-[var(--app-color-warning)]" : "text-[var(--app-color-text-muted)]"
          ].join(" ")}
          onClick={(event) => {
            event.stopPropagation();
            onToggleBookmark?.();
          }}
        />
        )}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {statusLabel && <Badge variant={statusLabel === "Đã hoàn thành" ? "success" : statusLabel === "Cần ôn lại" ? "warning" : statusLabel === "Đang học" ? "info" : "neutral"} className="max-w-full whitespace-normal break-words text-left leading-tight">{statusLabel}</Badge>}
        <AppCaption className="min-w-0 break-words font-semibold text-[var(--app-color-text-muted)]">{[category, audienceLabel, required ? "Bắt buộc" : "", estimatedMinutes ? `${estimatedMinutes} phút` : ""].filter(Boolean).join(" · ")}</AppCaption>
      </div>

      {typeof progressPercent === "number" && progressPercent > 0 && progressPercent < 100 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--app-color-divider)]" role="progressbar" aria-label={`Tiến độ ${Math.round(progressPercent)} phần trăm`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent)}><div className="h-full rounded-full bg-[var(--app-color-brand-primary)]" style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }} /></div>
      )}

      <div className="mt-auto flex gap-1.5 pt-1">
        <Button type="button" size="sm" variant="secondary" className="text-[var(--app-color-brand-primary)]" onClick={(event) => { event.stopPropagation(); onOpen?.(); }}>
          {actionLabel}
        </Button>
        {onAskAI && (
          <Button type="button" size="sm" variant="secondary" onClick={(event) => { event.stopPropagation(); onAskAI(); }} leftIcon={<Bot size={14} />}>
            Hỏi AI
          </Button>
        )}
      </div>
    </Card>
  );
}

export default LearningCard;
