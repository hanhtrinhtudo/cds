import React, { useId } from "react";
import { AppCaption } from "./AppCaption";
import { AppLabel } from "./AppLabel";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> {
  label?: string;
  helperText?: string;
  error?: string;
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function Select({
  label,
  helperText,
  error,
  options,
  value,
  onChange,
  placeholder,
  id,
  required,
  className = "",
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  ...props
}: SelectProps) {
  const generatedId = useId();
  const selectId = id || generatedId;
  const descriptionId = `${selectId}-description`;
  const describedBy = [ariaDescribedBy, helperText || error ? descriptionId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className="w-full min-w-0">
      {label && (
        <AppLabel htmlFor={selectId} className="mb-1 block font-bold text-[var(--app-color-text-secondary)]">
          {label}
          {required && (
            <>
              <span aria-hidden="true" className="text-[var(--app-color-danger-text)]"> *</span>
              <span className="sr-only"> (bắt buộc)</span>
            </>
          )}
        </AppLabel>
      )}
      <select
        {...props}
        id={selectId}
        value={value}
        required={required}
        aria-required={required || undefined}
        onChange={event => onChange(event.target.value)}
        aria-invalid={ariaInvalid ?? (error ? true : undefined)}
        aria-describedby={describedBy}
        className={["motion-interactive min-h-11 w-full min-w-0 max-w-full rounded-[9px] border bg-[var(--app-color-surface)] px-3 text-body-s text-[var(--app-color-text-primary)] focus-visible:ring-2 focus-visible:ring-emerald-800/30", error ? "border-[var(--app-color-danger)]" : "border-[var(--app-color-border)]", className].filter(Boolean).join(" ")}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      </select>
      {(helperText || error) && (
        <AppCaption id={descriptionId} role={error ? "alert" : undefined} color={error ? "danger" : "muted"} className="mt-1 break-words">
          {error || helperText}
        </AppCaption>
      )}
    </div>
  );
}

export default Select;
