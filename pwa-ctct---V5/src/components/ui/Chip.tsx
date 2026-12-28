import React from "react";

export type ChipVariant = "default" | "selected" | "brand" | "neutral";

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ChipVariant;
  selected?: boolean;
  icon?: React.ReactNode;
}

const variantClass: Record<ChipVariant, string> = {
  default: "bg-[var(--app-color-surface)] border-[var(--app-color-border)] text-[var(--app-color-text-secondary)] hover:bg-[var(--app-color-section)]",
  selected: "bg-[var(--app-color-brand-navy)] border-[var(--app-color-brand-navy)] text-white shadow-[0_4px_12px_rgba(16,35,63,.16)]",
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
      className={["motion-chip inline-flex min-h-[52px] min-w-11 shrink-0 items-center gap-1.5 rounded-[9px] border px-3.5 text-button font-semibold focus-visible:ring-2 focus-visible:ring-red-800/30 disabled:opacity-50", variantClass[resolvedVariant], className].filter(Boolean).join(" ")}
    >
      {icon}
      <span>{children}</span>
    </button>
  );
}

export default Chip;
