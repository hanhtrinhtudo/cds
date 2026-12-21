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

export function Input({ label, helperText, error, leftIcon, rightIcon, fullWidth = true, id, className = "", ...props }: InputProps) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const descriptionId = `${inputId}-description`;
  return (
    <div className={fullWidth ? "w-full" : ""}>
      {label && <AppLabel htmlFor={inputId} className="mb-1.5 block font-bold text-[var(--app-color-text-secondary)]">{label}</AppLabel>}
      <div className="relative">
        {leftIcon && <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--app-color-text-muted)]">{leftIcon}</span>}
        <input
          {...props}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={helperText || error ? descriptionId : undefined}
          className={[
            "min-h-12 w-full rounded-[10px] border bg-white py-3 text-body shadow-[inset_0_1px_2px_rgba(16,35,63,.04)] transition placeholder:text-[var(--app-color-text-muted)] hover:border-[var(--app-color-border-strong)] focus:border-[var(--app-color-brand-navy)] focus:outline-none focus:ring-[3px]",
            leftIcon ? "pl-10" : "pl-3.5",
            rightIcon ? "pr-12" : "pr-3.5",
            error ? "border-red-400 focus:ring-red-800/15" : "border-[var(--app-color-border-strong)] focus:ring-[rgba(16,35,63,.14)]",
            className
          ].filter(Boolean).join(" ")}
        />
        {rightIcon && <span className="absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--app-color-text-muted)]">{rightIcon}</span>}
      </div>
      {(helperText || error) && <AppCaption id={descriptionId} color={error ? "danger" : "muted"} className="mt-1">{error || helperText}</AppCaption>}
    </div>
  );
}

export default Input;
