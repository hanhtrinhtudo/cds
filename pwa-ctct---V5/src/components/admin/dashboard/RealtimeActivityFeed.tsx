import React from "react";
import { AnalyticsEventRecord } from "../../../services/analyticsService";
import { AppCaption, AppText, EmptyState, Skeleton } from "../../ui";
import { eventLabel, finiteMetric, formatTime, resourceTitleLabel } from "./dashboardUtils";
import { formatViPercent, formatViScore } from "../../../utils/display";
import { canonicalUnitName } from "../../../utils/unitCatalog";

interface RealtimeActivityFeedProps {
  loading: boolean;
  available: boolean;
  events: AnalyticsEventRecord[];
  onSelect: (event: AnalyticsEventRecord) => void;
}

export default function RealtimeActivityFeed({ loading, available, events, onSelect }: RealtimeActivityFeedProps) {
  return (
    <section id="realtime-activity-feed" aria-label="Nhật ký hoạt động gần đây">

      {loading && <div className="mt-3 space-y-3"><Skeleton variant="list" /><Skeleton variant="list" /><Skeleton variant="list" /></div>}

      {!loading && !available && (
        <EmptyState className="mt-3" title="Chưa tải được nhật ký hoạt động" />
      )}

      {!loading && available && events.length === 0 && (
        <EmptyState className="mt-3" title="Chưa có hoạt động mới" />
      )}

      {!loading && available && events.length > 0 && (
        <div className="mt-3 divide-y divide-[var(--app-color-divider)]">
          {events.slice(0, 6).map(event => (
            <button
              key={event.eventId}
              type="button"
              onClick={() => onSelect(event)}
              className="flex min-h-14 w-full items-start justify-between gap-3 py-3 text-left transition hover:bg-[var(--app-color-surface-soft)] focus:outline-none focus:ring-2 focus:ring-emerald-800/25"
            >
              <div className="min-w-0">
                <AppText weight="bold" truncate>{event.fullName || event.username || "Học viên"}</AppText>
                <AppCaption truncate>
                  {eventLabel(event.eventType)}
                  {event.resourceTitle ? ` • ${resourceTitleLabel(event.resourceTitle)}` : ""}
                </AppCaption>
                <AppCaption truncate>{canonicalUnitName(event.unit)}</AppCaption>
              </div>
              <div className="shrink-0 text-right">
                <AppCaption>{formatTime(event.createdAt)}</AppCaption>
                {(finiteMetric(event.score) !== undefined || finiteMetric(event.progressPercent) !== undefined) && (
                  <AppCaption color="brand" className="font-bold">
                    {finiteMetric(event.score) !== undefined ? `Điểm ${formatViScore(event.score)}` : `Tiến độ ${formatViPercent(event.progressPercent, 1)}`}
                  </AppCaption>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
