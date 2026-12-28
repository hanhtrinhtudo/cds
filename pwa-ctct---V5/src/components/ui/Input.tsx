import React, { useId } from "react";
import { AppCaption } from "./AppCaption";
import { AppLabel } from "./AppLabel";

export interface InputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

export function Input({
  label,
  helperText,
  error,
  leftIcon,
  rightIcon,
  fullWidth = true,
  id,
  required,
  className = "",
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const descriptionId = `${inputId}-description`;
  const describedBy = [ariaDescribedBy, helperText || error ? descriptionId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className={fullWidth ? "w-full min-w-0" : "min-w-0"}>
      {label && (
        <AppLabel htmlFor={inputId} className="mb-1.5 block font-bold text-[var(--app-color-text-secondary)]">
          {label}
          {required && (
            <>
              <span aria-hidden="true" className="text-[var(--app-color-danger-text)]"> *</span>
              <span className="sr-only"> (bắt buộc)</span>
            </>
          )}
        </AppLabel>
      )}
      <div className="relative">
        {leftIcon && <span aria-hidden="true" className="absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--app-color-text-muted)]">{leftIcon}</span>}
        <input
          {...props}
          id={inputId}
          required={required}
          aria-required={required || undefined}
          aria-invalid={ariaInvalid ?? (error ? true : undefined)}
          aria-describedby={describedBy}
          className={[
            "min-h-12 w-full min-w-0 max-w-full rounded-[10px] border bg-[var(--app-color-surface)] py-3 text-body text-[var(--app-color-text-primary)] shadow-[inset_0_1px_2px_rgba(16,35,63,.04)] transition placeholder:text-[var(--app-color-text-muted)] hover:border-[var(--app-color-border-strong)] focus:border-[var(--app-color-brand-navy)] focus-visible:ring-[3px]",
            leftIcon ? "pl-10" : "pl-3.5",
            rightIcon ? "pr-12" : "pr-3.5",
            error ? "border-[var(--app-color-danger)] focus-visible:ring-red-800/20" : "border-[var(--app-color-border-strong)] focus-visible:ring-[rgba(16,35,63,.18)]",
            className
          ].filter(Boolean).join(" ")}
        />
        {rightIcon && <span className="absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--app-color-text-muted)]">{rightIcon}</span>}
      </div>
      {(helperText || error) && (
        <AppCaption id={descriptionId} role={error ? "alert" : undefined} color={error ? "danger" : "muted"} className="mt-1 break-words">
          {error || helperText}
        </AppCaption>
      )}
    </div>
  );
}

export default Input;
