import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { AppCaption, AppHeading, AppText, Button, EmptyState } from "../../ui";
import { DrillDownPanelProps } from "./dashboardTypes";
import { eventLabel, finiteMetric, formatTime, metricText, resourceTitleLabel } from "./dashboardUtils";
import { canonicalUnitName } from "../../../utils/unitCatalog";
import { formatViScore } from "../../../utils/display";

const readString = (value: unknown, key: string): string => {
  if (!value || typeof value !== "object") return "";
  const result = (value as Record<string, unknown>)[key];
  return typeof result === "string" ? result : "";
};

const learnerId = (learner: unknown) => readString(learner, "userId") || readString(learner, "id");
const learnerUnit = (learner: unknown) =>
  canonicalUnitName(readString(learner, "unit") || readString(learner, "organizationName") || readString(learner, "unitId"));

export default function DrillDownPanel({ selection, events, onClose, onOpenLearner }: DrillDownPanelProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!selection) return;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); if (openerRef.current && document.contains(openerRef.current)) openerRef.current.focus(); };
  }, [selection, onClose]);
  if (!selection) return null;

  const relatedEvents = events.filter(event => {
    if (selection.mode === "event") return event.eventId === selection.event?.eventId;
    if (selection.mode === "unit") return event.unit === selection.unit?.unit;
    if (selection.mode === "learner") return event.userId === learnerId(selection.learner);
    if (selection.mode === "kpi" && (selection.kpiId === "submissions" || selection.kpiId === "averageScore")) return event.eventType === "QUIZ_SUBMIT";
    if (selection.mode === "kpi" && selection.kpiId === "learningToday") return ["OPEN_TOPIC", "READ_PROGRESS", "MARK_COMPLETE"].includes(event.eventType);
    if (selection.mode === "kpi" && selection.kpiId === "completedToday") return event.eventType === "MARK_COMPLETE";
    if (selection.mode === "kpi" && selection.kpiId === "loggedInToday") return event.eventType === "LOGIN";
    // Other KPIs (plans, participation, overdue, weak learners) are not
    // derived from this event list; showing unrelated events would mislead.
    if (selection.mode === "kpi") return false;
    return true;
  }).slice(0, 12);

  return (
    <aside role="dialog" aria-modal="false" aria-label={selection.title} className="fixed inset-x-0 bottom-0 z-[var(--app-z-modal)] max-h-[78dvh] overflow-y-auto rounded-t-[var(--app-radius-sheet)] bg-[var(--app-color-surface)] p-4 shadow-[var(--app-shadow-overlay)] ring-1 ring-[var(--app-color-border)] md:absolute md:inset-y-4 md:right-4 md:left-auto md:w-[380px] md:rounded-[var(--app-radius-card)]" id="drill-down-panel">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <AppHeading level="h2" variant="title" truncate>{selection.title}</AppHeading>
        </div>
        <Button ref={closeRef} type="button" variant="ghost" size="sm" onClick={onClose} aria-label="Đóng chi tiết"><span aria-hidden="true" className="inline-flex"><X size={17} /></span></Button>
      </div>

      <div className="mt-4 space-y-3">
        {selection.mode === "kpi" && selection.kpiDescription && (
          <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3">
            <AppCaption>{selection.kpiDescription}</AppCaption>
          </div>
        )}
        {selection.mode === "unit" && selection.unit && (
          <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3">
            <AppText weight="black">{canonicalUnitName(selection.unit.unit)}</AppText>
            <AppCaption>{(finiteMetric(selection.unit.completionDenominator)||0) > 0 ? `Hoàn thành ${metricText(selection.unit.completionNumerator)}/${metricText(selection.unit.completionDenominator)} nhiệm vụ bắt buộc đến hạn (${metricText(selection.unit.completionRate, "%")})` : "Chưa có nhiệm vụ bắt buộc đến hạn để tính tiến độ"} • Điểm ôn tập trung bình {finiteMetric(selection.unit.averageScore) !== undefined ? formatViScore(selection.unit.averageScore) : "--"}</AppCaption>
          </div>
        )}

        {selection.mode === "learner" && selection.learner && (
          <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3">
            <AppText weight="black">{selection.learner.fullName}</AppText>
            <AppCaption>{learnerUnit(selection.learner)}</AppCaption>
          </div>
        )}

        {selection.mode === "event" && selection.event && (
          <div className="rounded-[10px] bg-[var(--app-color-surface-soft)] p-3">
            <div className="flex items-center justify-between gap-2">
              <AppText weight="black">{eventLabel(selection.event.eventType)}</AppText>
              <AppCaption>{formatTime(selection.event.createdAt)}</AppCaption>
            </div>
            <AppCaption>{selection.event.fullName || selection.event.username || "Học viên"} • {canonicalUnitName(selection.event.unit)}</AppCaption>
            {selection.event.resourceTitle && <AppCaption color="brand" className="mt-1 font-bold">{resourceTitleLabel(selection.event.resourceTitle)}</AppCaption>}
          </div>
        )}

        <div>
          <AppText weight="black">Hoạt động liên quan</AppText>
          {relatedEvents.length === 0 ? (
            <EmptyState className="mt-2" title="Chưa có hoạt động liên quan" description="Khi có dữ liệu phù hợp, danh sách sẽ hiển thị tại đây." />
          ) : (
            <div className="mt-2 divide-y divide-[var(--app-color-divider)] rounded-[10px] bg-[var(--app-color-surface-soft)] px-3">
              {relatedEvents.map(event => (
                <button type="button" key={event.eventId} onClick={() => event.userId && onOpenLearner?.(event.userId)} disabled={!event.userId || !onOpenLearner} className="min-h-11 w-full py-3 text-left disabled:cursor-default">
                  <AppText weight="bold" truncate>{event.fullName || event.username || "Học viên"}</AppText>
                  <AppCaption truncate>{eventLabel(event.eventType)}{event.resourceTitle ? ` • ${resourceTitleLabel(event.resourceTitle)}` : ""}</AppCaption>
                  <AppCaption>{formatTime(event.createdAt)}</AppCaption>
                </button>
              ))}
            </div>
          )}
        </div>

      </div>
    </aside>
  );
}
