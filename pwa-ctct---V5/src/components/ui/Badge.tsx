import React from "react";

export type BadgeVariant = "active" | "pending" | "completed" | "review" | "locked" | "expired" | "success" | "warning" | "danger" | "info" | "neutral" | "inverse";

export interface BadgeProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  variant?: BadgeVariant;
  /** Nhãn chữ bắt buộc: trạng thái không được chỉ thể hiện bằng màu. */
  children: React.ReactNode;
}

const variantClass: Record<BadgeVariant, string> = {
  active: "bg-[var(--brand-warm)] text-[var(--app-color-brass-text)] border-[var(--app-color-border-strong)]",
  pending: "bg-[var(--app-color-warning-soft)] text-[var(--app-color-warning-text)] border-[var(--app-color-warning-border)]",
  completed: "bg-[var(--app-color-success-soft)] text-[var(--app-color-success-text)] border-[var(--app-color-success-border)]",
  review: "bg-[var(--app-color-warning-soft)] text-[var(--app-color-warning-text)] border-[var(--app-color-warning-border)]",
  locked: "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-muted)] border-[var(--app-color-border)]",
  expired: "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-muted)] border-[var(--app-color-border)]",
  success: "bg-[var(--app-color-success-soft)] text-[var(--app-color-success-text)] border-[var(--app-color-success-border)]",
  warning: "bg-[var(--app-color-warning-soft)] text-[var(--app-color-warning-text)] border-[var(--app-color-warning-border)]",
  danger: "bg-[var(--app-color-danger-soft)] text-[var(--app-color-danger-text)] border-[var(--app-color-danger-border)]",
  info: "bg-[var(--app-color-info-soft)] text-[var(--app-color-info-text)] border-[var(--app-color-info-border)]",
  neutral: "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-secondary)] border-[var(--app-color-border)]",
  // On the dark Admin header only. Solid light background + dark brand text
  // keeps contrast >= 4.5:1; never layer pale text over the neutral variant
  // via className (utility cascade order made "Quản trị viên" unreadable).
  inverse: "app-badge-inverse bg-white text-[var(--app-color-brand-primary-dark)] border-white font-extrabold"
};

export function Badge({ variant = "neutral", className = "", children, ...props }: BadgeProps) {
  return (
    <span {...props} className={["motion-status inline-flex min-h-6 max-w-full items-center gap-1 break-words rounded-[7px] border px-2.5 py-0.5 text-caption font-semibold leading-snug", variantClass[variant], className].filter(Boolean).join(" ")}>
      {children}
    </span>
  );
}

export default Badge;
