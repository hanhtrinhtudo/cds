import React from "react";
import { X } from "lucide-react";
import { AppText } from "./AppText";
import IconButton from "./IconButton";

export type AlertVariant = "info" | "success" | "warning" | "danger" | "neutral";

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: AlertVariant;
  title?: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  onDismiss?: () => void;
}

const variantClass: Record<AlertVariant, string> = {
  info: "bg-[var(--app-color-info-soft)] border-[var(--app-color-info-border)] text-[var(--app-color-info-text)]",
  success: "bg-[var(--app-color-success-soft)] border-[var(--app-color-success-border)] text-[var(--app-color-success-text)]",
  warning: "bg-[var(--app-color-warning-soft)] border-[var(--app-color-warning-border)] text-[var(--app-color-warning-text)]",
  danger: "bg-[var(--app-color-danger-soft)] border-[var(--app-color-danger-border)] text-[var(--app-color-danger-text)]",
  neutral: "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] text-[var(--app-color-text-primary)]"
};

export function Alert({ variant = "neutral", title, description, icon, onDismiss, role, className = "", children, ...props }: AlertProps) {
  const resolvedRole = role ?? (variant === "danger" || variant === "warning" ? "alert" : "status");
  return (
    <div {...props} role={resolvedRole} className={["motion-status flex max-w-full items-start gap-2.5 rounded-[10px] border border-l-4 p-3.5 shadow-[var(--app-shadow-low)]", variantClass[variant], className].filter(Boolean).join(" ")}>
      {icon && <span className="mt-0.5 shrink-0" aria-hidden="true">{icon}</span>}
      <div className="min-w-0 flex-1 break-words">
        {title && <AppText variant="bodyS" weight="bold" className="text-current">{title}</AppText>}
        {description && <AppText variant="bodyS" className="text-current">{description}</AppText>}
        {children}
      </div>
      {onDismiss && <IconButton aria-label="Đóng thông báo" size="sm" variant="ghost" icon={<X size={14} />} onClick={onDismiss} className="-m-1 text-current" />}
    </div>
  );
}

export default Alert;
