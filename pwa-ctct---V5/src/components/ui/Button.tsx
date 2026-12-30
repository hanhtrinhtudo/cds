import React from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "dangerOutline" | "warning" | "success" | "onDark";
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
  primary: "border border-[var(--app-color-brand-primary-dark)] bg-[var(--app-color-brand-primary)] text-white hover:bg-[var(--app-color-brand-primary-dark)] active:bg-[var(--app-color-brand-primary-dark)]",
  secondary: "border border-[var(--app-color-border-strong)] bg-[var(--app-color-surface)] text-[var(--app-color-text-primary)] hover:bg-[var(--app-color-surface-soft)] active:bg-[var(--app-color-section)]",
  ghost: "border border-transparent bg-transparent text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-surface-soft)] active:bg-[var(--app-color-section)]",
  danger: "border border-[var(--app-color-danger)] bg-[var(--app-color-danger)] text-white hover:brightness-90 active:brightness-90",
  // Secondary-weight destructive action: never a second solid primary beside
  // the area's one main action, but still unmistakably danger.
  dangerOutline: "border border-[var(--app-color-danger)] bg-[var(--app-color-surface)] text-[var(--app-color-danger-text)] hover:bg-[var(--app-color-danger-soft)] active:bg-[var(--app-color-danger-soft)]",
  warning: "border border-[var(--app-color-warning)] bg-[var(--app-color-warning)] text-white hover:brightness-90 active:brightness-90",
  success: "border border-[var(--app-color-success)] bg-[var(--app-color-success)] text-white hover:brightness-90 active:brightness-90",
  // Unified dark-nav action (learner top bar / Admin top bar / sidebar):
  // states live in .app-on-dark-action so raw nav buttons share them exactly.
  onDark: "app-on-dark-action"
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
        "motion-interactive inline-flex max-w-full items-center justify-center gap-2 text-center font-bold disabled:cursor-not-allowed",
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
