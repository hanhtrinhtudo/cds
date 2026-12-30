import React from "react";
import { AlertTriangle } from "lucide-react";
import { AppCaption, AppHeading, AppText, Badge, EmptyState, Skeleton } from "../../ui";
import { CommandAlert } from "./dashboardTypes";

interface CommandAlertsPanelProps {
  loading: boolean;
  available: boolean;
  alerts: CommandAlert[];
  onSelect?: (alert: CommandAlert) => void;
}

const severityVariant = {
  info: "info",
  warning: "warning",
  danger: "danger"
} as const;

export default function CommandAlertsPanel({ loading, available, alerts, onSelect }: CommandAlertsPanelProps) {
  return (
    <section className="pixel-surface p-3" id="command-alerts-panel">
      <div className="flex items-center justify-between gap-3">
        <div>
          <AppHeading level="h2" variant="title">Cảnh báo</AppHeading>
        </div>
        <span aria-hidden="true" className="inline-flex"><AlertTriangle size={18} className="text-orange-500" /></span>
      </div>

      {loading && <div className="mt-3 space-y-3"><Skeleton variant="list" /><Skeleton variant="list" /></div>}
      {!loading && available && alerts.length === 0 && <EmptyState className="mt-3" title="Chưa đủ dữ liệu để phát hiện cảnh báo" description="Hệ thống sẽ hiển thị nội dung cần xử lý khi có dữ liệu phù hợp." />}

      {!loading && available && alerts.length > 0 && (
        <div className="mt-3 space-y-2">
          {alerts.map(alert => (
            <button type="button" key={alert.id} onClick={() => onSelect?.(alert)} className="min-h-11 w-full rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-left focus:outline-none focus:ring-2 focus:ring-emerald-800/25">
              <div className="flex items-start justify-between gap-2">
                <AppText weight="black">{alert.title}</AppText>
                {alert.severity !== "info" && <Badge variant={severityVariant[alert.severity]}>{alert.severity === "danger" ? "Cần hỗ trợ" : "Cần xử lý"}</Badge>}
              </div>
              <AppCaption className="mt-1">{alert.description}</AppCaption>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
