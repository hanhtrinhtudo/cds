import React from "react";

export type SurfaceVariant = "neutral" | "brandSoft" | "warningSoft" | "dangerSoft" | "successSoft" | "infoSoft";

export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SurfaceVariant;
}

const variantClass: Record<SurfaceVariant, string> = {
  neutral: "bg-[var(--app-color-surface-soft)] text-[var(--app-color-text-primary)]",
  brandSoft: "bg-[var(--brand-warm)] text-[var(--app-color-brand-primary-text)]",
  warningSoft: "bg-[var(--app-color-warning-soft)] text-[var(--app-color-warning-text)]",
  dangerSoft: "bg-[var(--app-color-danger-soft)] text-[var(--app-color-danger-text)]",
  successSoft: "bg-[var(--app-color-success-soft)] text-[var(--app-color-success-text)]",
  infoSoft: "bg-[var(--app-color-info-soft)] text-[var(--app-color-info-text)]"
};

export function Surface({ variant = "neutral", className = "", ...props }: SurfaceProps) {
  return <div {...props} className={["rounded-[10px] border border-[var(--app-color-divider)] p-3.5", variantClass[variant], className].filter(Boolean).join(" ")} />;
}

export default Surface;
