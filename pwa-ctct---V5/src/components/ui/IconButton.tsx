import React from "react";

export type IconButtonVariant = "default" | "ghost" | "primary" | "danger";
export type IconButtonSize = "sm" | "md" | "lg";

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  "aria-label": string;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  loading?: boolean;
  icon: React.ReactNode;
}

const variantClass: Record<IconButtonVariant, string> = {
  default: "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-section)] focus-visible:ring-slate-400/40",
  ghost: "bg-transparent text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-surface-soft)] focus-visible:ring-slate-400/40",
  primary: "bg-[var(--app-color-brand-primary)] text-white hover:bg-[var(--app-color-brand-primary-dark)] focus-visible:ring-emerald-800/30",
  danger: "bg-[var(--app-color-danger-soft)] text-[var(--app-color-danger-text)] hover:brightness-95 focus-visible:ring-red-700/30"
};

const sizeClass: Record<IconButtonSize, string> = {
  sm: "h-12 w-11 min-h-[52px] min-w-11 rounded-xl",
  md: "h-12 w-11 min-h-[52px] min-w-11 rounded-2xl",
  lg: "h-12 w-12 min-h-[52px] min-w-11 rounded-2xl"
};

export function IconButton({
  variant = "default",
  size = "md",
  loading = false,
  disabled,
  icon,
  type = "button",
  className = "",
  style,
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      style={{ minHeight: 52, ...style }}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={[
        "motion-interactive inline-flex shrink-0 items-center justify-center focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
        variantClass[variant],
        sizeClass[size],
        className
      ].filter(Boolean).join(" ")}
    >
      {loading ? <span className="motion-spinner h-4 w-4 rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : icon}
    </button>
  );
}

export default IconButton;
