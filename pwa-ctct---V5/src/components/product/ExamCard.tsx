import React from "react";
import { ChevronRight } from "lucide-react";
import { Badge, Button, Card, Select, AppCaption, AppText } from "../ui";

export type ExamCardMode = "mock" | "exam" | "practice" | "unknown";
export type ExamCardStatus = "active" | "scheduled" | "completed" | "closed" | "unavailable";

export interface ExamTargetOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ExamCardProps {
  title: string;
  description?: string;
  mode: ExamCardMode;
  status: ExamCardStatus;
  statusLabel?: string;
  durationMinutes?: number;
  questionCount?: number;
  timeWindowLabel?: string;
  targetAudienceLabel?: string;
  selectedTarget?: string;
  targetOptions?: ExamTargetOption[];
  onTargetChange?: (value: string) => void;
  onStart?: (event: React.MouseEvent<HTMLButtonElement>) => void;
  loading?: boolean;
  disabled?: boolean;
  resultSummary?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

const statusVariant = {
  active: "success",
  scheduled: "pending",
  completed: "completed",
  closed: "expired",
  unavailable: "neutral"
} as const;

const defaultStatusLabel = {
  active: "Đang diễn ra",
  scheduled: "Sắp diễn ra",
  completed: "Hoàn thành",
  closed: "Đã kết thúc",
  unavailable: "Chưa mở"
} as const;

/** Dòng trạng thái ở chân thẻ phải khớp trạng thái thật của kỳ kiểm tra. */
const footerStatusLabel = {
  active: "Kỳ kiểm tra đang diễn ra",
  scheduled: "Kỳ kiểm tra chưa diễn ra",
  completed: "Kỳ kiểm tra đã hoàn thành",
  closed: "Kỳ kiểm tra đã kết thúc",
  unavailable: "Kỳ kiểm tra hiện chưa mở"
} as const;

const modeLabel = {
  mock: "Bắt đầu thi thử",
  exam: "Bắt đầu kiểm tra chính thức",
  practice: "Bắt đầu luyện tập",
  unknown: "Bắt đầu kiểm tra chính thức"
} as const;

const displayTargetLabel = (label: string) => {
  const normalized = label.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (["sq", "siquan"].includes(normalized)) return "SQ";
  if (normalized === "qncn") return "QNCN";
  if (["dqtv", "danquantuve"].includes(normalized)) return "Dân quân tự vệ (DQTV)";
  if (["all", "cbqncn", "canboqncn", "canbo", "lltt", "lucluongthuongtruc"].includes(normalized)) return "Tham khảo lực lượng thường trực";
  return label.replace(/\s*\(\d+\s*câu\)\s*$/i, "").trim();
};

export function ExamCard({
  title,
  description,
  mode,
  status,
  statusLabel,
  durationMinutes,
  questionCount,
  timeWindowLabel,
  targetAudienceLabel,
  selectedTarget = "",
  targetOptions = [],
  onTargetChange,
  onStart,
  loading = false,
  disabled = false,
  resultSummary,
  footer,
  className = ""
}: ExamCardProps) {
  const canStart = status === "active" && !disabled;
  const metricText = [
    durationMinutes ? `${durationMinutes} phút` : "",
    typeof questionCount === "number" ? `${questionCount} câu` : ""
  ].filter(Boolean).join(" · ");

  return (
    <Card variant="default" className={["flex h-full flex-col space-y-2.5 p-4", className].filter(Boolean).join(" ")}>
      <div className="flex justify-between gap-2">
        <Badge variant={statusVariant[status]}>{statusLabel || defaultStatusLabel[status]}</Badge>
        {metricText && <AppCaption className="font-bold text-[var(--app-color-text-muted)]">{metricText}</AppCaption>}
      </div>

      <div>
        <AppText variant="bodyS" weight="bold" className="text-[16px] leading-snug text-[var(--app-color-text-primary)] line-clamp-3">{title}</AppText>
        {description && <AppCaption className="mt-1 line-clamp-2 text-[var(--app-color-text-secondary)]">{description}</AppCaption>}
        {(timeWindowLabel || targetAudienceLabel) && (
          <details className="mt-2 text-sm text-[var(--app-color-text-secondary)]">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Chi tiết</summary>
            {timeWindowLabel && <AppCaption>{timeWindowLabel}</AppCaption>}
            {targetAudienceLabel && <AppCaption>Đối tượng: {displayTargetLabel(targetAudienceLabel)}</AppCaption>}
          </details>
        )}
      </div>

      {targetOptions.length > 0 && onTargetChange && (
        <Select
          label="Đối tượng"
          value={selectedTarget}
          onChange={onTargetChange}
          options={targetOptions.map(option => ({ ...option, label: displayTargetLabel(option.label) }))}
        />
      )}

      <div className="mt-auto flex justify-end pt-1">
        {resultSummary || footer || (
          canStart ? (
            <Button
              type="button"
              size="sm"
              loading={loading}
              disabled={disabled}
              onClick={onStart}
              rightIcon={<ChevronRight size={12} />}
            >
              {modeLabel[mode]}
            </Button>
          ) : (
            <AppCaption className="font-bold text-[var(--app-color-text-muted)]">{footerStatusLabel[status]}</AppCaption>
          )
        )}
      </div>
    </Card>
  );
}

export default ExamCard;
