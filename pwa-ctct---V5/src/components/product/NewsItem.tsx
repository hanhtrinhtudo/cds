import React, { useEffect, useState } from "react";
import { Card, AppCaption, AppText } from "../ui";
import { getNewsImageUrl } from "../../utils/newsImage";
import { cleanNewsText, friendlySourceName, normalizeSearchText } from "../../utils/display";

export interface NewsItemProps {
  title: string;
  summary?: string;
  category?: string;
  source?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  thumbnail?: string;
  image?: string;
  coverUrl?: string;
  cover?: string;
  photoUrl?: string;
  photo?: string;
  featuredImage?: string;
  mediaUrl?: string;
  publishedAt?: string;
  onOpen?: () => void;
  compact?: boolean;
  className?: string;
}

export function NewsItem({ title, summary, category, source, imageUrl, thumbnailUrl, thumbnail, image, coverUrl, cover, photoUrl, photo, featuredImage, mediaUrl, publishedAt, onOpen, compact = false, className = "" }: NewsItemProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const resolvedImage = getNewsImageUrl({ imageUrl, thumbnailUrl, thumbnail, image, coverUrl, cover, photoUrl, photo, featuredImage, mediaUrl });
  const sourceLabel = source ? friendlySourceName(source) : "";
  const showSource = Boolean(sourceLabel && normalizeSearchText(sourceLabel) !== normalizeSearchText(category || ""));
  const placeholderLabel = category || sourceLabel || "Tin tức";
  const cleanTitle = cleanNewsText(title, sourceLabel);
  const cleanSummary = cleanNewsText(summary, sourceLabel);

  useEffect(() => setImageFailed(false), [resolvedImage]);
  return (
    <Card variant={onOpen ? "interactive" : "default"} className={["overflow-hidden", compact ? "p-2.5" : "flex h-full flex-col p-3.5", className].filter(Boolean).join(" ")} onClick={onOpen}>
      <div className={compact ? "flex min-h-11 gap-2" : "flex flex-1 flex-col gap-2.5"}>
        <div className={compact ? "app-news-thumbnail h-11 w-12 shrink-0 rounded-[8px]" : "app-news-thumbnail aspect-[16/9] max-h-44 min-h-32 w-full rounded-[8px]"} aria-hidden="true">
          <span className="app-news-thumbnail-label">{placeholderLabel}</span>
          {resolvedImage && !imageFailed && (
            <img
              src={resolvedImage}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              width={compact ? 48 : 640}
              height={compact ? 44 : 320}
              className="absolute inset-0 h-full w-full object-cover"
            />
          )}
        </div>

        <div className="min-w-0">
          <AppText variant="bodyS" weight="bold" className={compact ? "line-clamp-2 text-[var(--app-color-text-primary)]" : "line-clamp-2 text-[16px] text-[var(--app-color-text-primary)]"}>{cleanTitle}</AppText>
          {cleanSummary && !compact && <AppCaption className="mt-1 line-clamp-2 text-[var(--app-color-text-secondary)]">{cleanSummary}</AppCaption>}
          {(sourceLabel || publishedAt) && <AppCaption className="mt-1 text-[var(--app-color-text-muted)]">{[sourceLabel, publishedAt].filter(Boolean).join(" · ")}</AppCaption>}
        </div>
      </div>
    </Card>
  );
}

export default NewsItem;
