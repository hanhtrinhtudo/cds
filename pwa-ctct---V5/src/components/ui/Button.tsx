import React from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "warning" | "success";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: "border border-[var(--app-color-brand-primary-dark)] bg-[var(--app-color-brand-primary)] text-white shadow-[0_5px_14px_rgba(100,20,24,.16)] hover:bg-[var(--app-color-brand-primary-dark)] focus-visible:ring-red-800/30",
  secondary: "border border-[var(--app-color-border-strong)] bg-[var(--app-color-surface)] text-[var(--app-color-text-primary)] hover:bg-[var(--app-color-surface-soft)] focus-visible:ring-slate-400/40",
  ghost: "bg-transparent text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-surface-soft)] focus-visible:ring-slate-400/40",
  danger: "bg-[var(--app-color-danger)] text-white hover:brightness-90 focus-visible:ring-red-700/30",
  warning: "bg-[var(--app-color-warning)] text-white hover:brightness-90 focus-visible:ring-amber-600/30",
  success: "bg-[var(--app-color-success)] text-white hover:brightness-90 focus-visible:ring-green-700/30"
};

const sizeClass: Record<ButtonSize, string> = {
  sm: "min-h-[52px] min-w-11 px-3.5 py-2 text-button rounded-[9px]",
  md: "min-h-[52px] min-w-11 px-4 py-2.5 text-button rounded-[10px]",
  lg: "min-h-[52px] min-w-11 px-5 py-3 text-button rounded-[10px]"
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  fullWidth = false,
  ref,
  type = "button",
  className = "",
  style,
  children,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;
  return (
    <button
      {...props}
      ref={ref}
      type={type}
      style={{ minHeight: 52, ...style }}
      aria-busy={loading || undefined}
      disabled={isDisabled}
      className={[
        "motion-interactive inline-flex max-w-full items-center justify-center gap-2 text-center font-bold focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
        variantClass[variant],
        sizeClass[size],
        fullWidth ? "w-full" : "",
        className
      ].filter(Boolean).join(" ")}
    >
      {loading && <span className="motion-spinner h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {!loading && leftIcon}
      <span className="min-w-0 break-words">{children}</span>
      {!loading && rightIcon}
    </button>
  );
}

export default Button;
