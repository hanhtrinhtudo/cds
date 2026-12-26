import React from "react";
import { AppCaption } from "./AppCaption";
import { AppText } from "./AppText";

export type EmptyStateVariant = "default" | "search" | "results" | "ranking" | "exam" | "learning" | "news" | "error";

export interface EmptyStateProps {
  variant?: EmptyStateVariant;
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className = "" }: EmptyStateProps) {
  return (
    <div className={["motion-empty-state rounded-[12px] border border-dashed border-[var(--app-color-border-strong)] bg-[var(--app-color-section)] px-3 py-3 text-center", className].filter(Boolean).join(" ")}>
      {icon && <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--app-color-border)] bg-white text-[var(--app-color-brand-navy)]">{icon}</div>}
      <AppText variant="bodyS" weight="bold" className="text-[var(--app-color-text-secondary)]">{title}</AppText>
      {description && <AppCaption className="mx-auto mt-1 max-w-[680px] text-[var(--app-color-text-muted)]">{description}</AppCaption>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export default EmptyState;
