import React from "react";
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

export function EmptyState({ variant: _variant = "default", icon, title, description, action, className = "" }: EmptyStateProps) {
  return (
    <div
      role="status"
      className={["app-empty-state motion-empty-state max-w-full rounded-[12px] border border-dashed border-[var(--app-color-border-strong)] bg-[var(--app-color-section)] px-4 py-4 text-center", className].filter(Boolean).join(" ")}
    >
      {icon && <div aria-hidden="true" className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] text-[var(--app-color-text-secondary)]">{icon}</div>}
      <AppText variant="bodyS" weight="bold" className="break-words text-[var(--app-color-text-secondary)]">{title}</AppText>
      {description && <AppText variant="bodyS" className="mx-auto mt-1 max-w-[680px] break-words text-[var(--app-color-text-muted)]">{description}</AppText>}
      {action && <div className="mt-3 flex min-w-0 flex-wrap items-center justify-center gap-2 [&>*]:max-w-full">{action}</div>}
    </div>
  );
}

export default EmptyState;
