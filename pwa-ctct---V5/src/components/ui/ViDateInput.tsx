import React, { useEffect, useState } from "react";
import {
  formatViDateInputValue, formatViDateTimeInputValue, formatViMonthInputValue,
  parseViDateInputValue, parseViDateTimeInputValue, parseViMonthInputValue,
} from "../../utils/display";

type BaseProps = {
  id?: string;
  required?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  disabled?: boolean;
};

// Text inputs with Vietnamese ordering. The stored value stays ISO
// (yyyy-mm-dd / yyyy-mm / yyyy-mm-ddThh:mm); only the visible text is
// dd/mm/yyyy, mm/yyyy or dd/mm/yyyy hh:mm, independent of browser locale.
function ViTemporalInput({ value, onChange, format, parse, placeholder, pattern, title, ...rest }: BaseProps & {
  value: string;
  onChange: (isoValue: string) => void;
  format: (value: string) => string;
  parse: (text: string) => string;
  placeholder: string;
  pattern: string;
  title: string;
}) {
  const [text, setText] = useState(() => format(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    // Resync when the parent value changes from outside (form reset / load),
    // without clobbering an in-progress entry that already parses to it.
    if (parse(text) !== value && format(value) !== text) setText(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        pattern={pattern}
        title={title}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={event => {
          const next = event.target.value;
          setText(next);
          const iso = parse(next);
          setInvalid(Boolean(next.trim()) && !iso);
          onChange(iso);
        }}
        onBlur={() => {
          const iso = parse(text);
          if (iso) { setText(format(iso)); setInvalid(false); }
        }}
      />
      {invalid && <span className="mt-1 block text-xs font-semibold text-[var(--app-color-danger-text)]">Nhập theo mẫu {placeholder}.</span>}
    </>
  );
}

export function ViDateInput(props: BaseProps & { value: string; onChange: (isoValue: string) => void }) {
  return <ViTemporalInput {...props} format={formatViDateInputValue} parse={parseViDateInputValue}
    placeholder="dd/mm/yyyy" pattern="\\d{1,2}/\\d{1,2}/\\d{4}" title="Nhập ngày theo mẫu dd/mm/yyyy, ví dụ 25/12/2026" />;
}

export function ViMonthInput(props: BaseProps & { value: string; onChange: (isoValue: string) => void }) {
  return <ViTemporalInput {...props} format={formatViMonthInputValue} parse={parseViMonthInputValue}
    placeholder="mm/yyyy" pattern="\\d{1,2}/\\d{4}" title="Nhập tháng theo mẫu mm/yyyy, ví dụ 12/2026" />;
}

export function ViDateTimeInput(props: BaseProps & { value: string; onChange: (isoValue: string) => void }) {
  return <ViTemporalInput {...props} format={formatViDateTimeInputValue} parse={parseViDateTimeInputValue}
    placeholder="dd/mm/yyyy hh:mm" pattern="\\d{1,2}/\\d{1,2}/\\d{4} \\d{1,2}:\\d{2}" title="Nhập ngày giờ theo mẫu dd/mm/yyyy hh:mm, ví dụ 25/12/2026 08:00" />;
}
