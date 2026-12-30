import React from "react";

export type ChipVariant = "default" | "selected" | "brand" | "neutral";

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ChipVariant;
  selected?: boolean;
  icon?: React.ReactNode;
}

const variantClass: Record<ChipVariant, string> = {
  default: "bg-[var(--app-color-surface)] border-[var(--app-color-border)] text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-section)]",
  selected: "bg-[var(--app-color-brand-primary)] border-[var(--app-color-brand-primary-dark)] text-white hover:bg-[var(--app-color-brand-primary-dark)]",
  brand: "bg-[var(--brand-warm)] border-[var(--app-color-border)] text-[var(--app-color-brand-primary-text)] hover:bg-[var(--app-color-section)]",
  neutral: "bg-[var(--app-color-surface-soft)] border-[var(--app-color-border)] text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-section)]"
};

export function Chip({ variant = "default", selected = false, icon, type = "button", className = "", style, children, "aria-pressed": ariaPressed, ...props }: ChipProps) {
  const resolvedVariant = selected ? "selected" : variant;
  return (
    <button
      {...props}
      type={type}
      style={{ minHeight: 52, ...style }}
      aria-pressed={ariaPressed ?? (selected || undefined)}
      className={["motion-chip inline-flex min-h-[52px] min-w-11 max-w-full shrink-0 items-center gap-1.5 rounded-[9px] border px-3.5 text-center text-button font-semibold disabled:cursor-not-allowed", variantClass[resolvedVariant], className].filter(Boolean).join(" ")}
    >
      {icon}
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
}

export default Chip;
