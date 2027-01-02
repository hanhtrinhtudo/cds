import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button";

export interface ConfirmDialogInput {
  label: string;
  required?: boolean;
  multiline?: boolean;
  initialValue?: string;
  placeholder?: string;
  helperText?: string;
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  /** Có trường nhập: nhận chuỗi đã cắt khoảng trắng thừa. Không có: gọi không tham số. */
  onConfirm: (value?: string) => void;
  onCancel: () => void;
  input?: ConfirmDialogInput;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Hộp xác nhận dùng chung thay cho window.confirm / window.prompt.
 * - role="alertdialog", aria-modal, gắn nhãn/mô tả cho trình đọc màn hình.
 * - Bẫy tiêu điểm trong hộp, Escape hoặc bấm nền = hủy (trừ khi đang xử lý).
 * - Mở: tiêu điểm vào trường nhập (nếu có) hoặc nút Hủy; đóng: trả tiêu điểm
 *   về phần tử đã mở hộp.
 * - Nút xác nhận chỉ kích hoạt một lần cho mỗi lần mở (chống bấm đúp);
 *   sửa nội dung nhập hoặc kết thúc một lượt loading thì được bấm lại.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Hủy",
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
  input
}: ConfirmDialogProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const titleId = `confirm-dialog-title-${uid}`;
  const descriptionId = `confirm-dialog-description-${uid}`;
  const inputId = `confirm-dialog-input-${uid}`;
  const inputErrorId = `confirm-dialog-input-error-${uid}`;

  const panelRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const firedRef = useRef(false);
  const wasLoadingRef = useRef(false);

  const [value, setValue] = useState("");
  const [inputError, setInputError] = useState("");

  const hasInput = Boolean(input);
  const initialValue = input?.initialValue ?? "";

  useEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firedRef.current = false;
    setValue(initialValue);
    setInputError("");
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      (hasInput ? fieldRef.current : cancelRef.current)?.focus();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      const opener = openerRef.current;
      if (opener && document.contains(opener)) opener.focus();
    };
    // Chỉ chạy khi mở/đóng hộp; initialValue lấy tại thời điểm mở.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (wasLoadingRef.current && !loading) firedRef.current = false;
    wasLoadingRef.current = loading;
  }, [loading]);

  // Escape/Tab bắt ở cấp document: kể cả khi tiêu điểm lỡ nằm ngoài panel
  // (vd ngay sau khi mở) vẫn hủy được và không thoát khỏi hộp.
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!loading) onCancel();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)
      ).filter(element => element.offsetParent !== null || element === document.activeElement);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const cancel = () => {
    if (loading) return;
    onCancel();
  };

  const confirm = () => {
    if (loading || firedRef.current) return;
    if (input?.required && !value.trim()) {
      setInputError(`Vui lòng nhập ${input.label.toLocaleLowerCase("vi")}.`);
      fieldRef.current?.focus();
      return;
    }
    firedRef.current = true;
    if (hasInput) onConfirm(value.trim());
    else onConfirm();
  };


  const fieldClassName =
    "min-h-12 w-full min-w-0 max-w-full rounded-[10px] border border-[var(--app-color-border-strong)] bg-[var(--app-color-surface)] px-3.5 py-3 text-body text-[var(--app-color-text-primary)] placeholder:text-[var(--app-color-text-muted)] focus:border-[var(--app-color-brand-primary)] focus-visible:ring-[3px] focus-visible:ring-[rgba(47,82,51,.22)] disabled:opacity-50";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-6"
      onMouseDown={event => {
        if (event.target === event.currentTarget) cancel();
      }}
    >
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        aria-busy={loading || undefined}
        className="motion-dialog-panel max-h-[calc(100dvh-24px)] w-full max-w-full overflow-y-auto rounded-[12px] border border-[var(--app-color-border)] bg-[var(--app-color-surface)] p-4 shadow-[var(--app-shadow-high)] sm:max-w-md sm:p-5"
      >
        <h2 id={titleId} className="app-wrap-anywhere text-title font-bold text-[var(--app-color-text-primary)]">
          {title}
        </h2>
        {description && (
          <div id={descriptionId} className="app-wrap-anywhere mt-2 text-body-s text-[var(--app-color-text-secondary)]">
            {description}
          </div>
        )}

        {input && (
          <div className="mt-4">
            <label htmlFor={inputId} className="mb-1.5 block text-label font-bold text-[var(--app-color-text-secondary)]">
              {input.label}
              {input.required && (
                <>
                  <span aria-hidden="true" className="text-[var(--app-color-danger-text)]"> *</span>
                  <span className="sr-only"> (bắt buộc)</span>
                </>
              )}
            </label>
            {input.multiline ? (
              <textarea
                ref={element => {
                  fieldRef.current = element;
                }}
                id={inputId}
                value={value}
                rows={3}
                required={input.required}
                aria-required={input.required || undefined}
                aria-invalid={inputError ? true : undefined}
                aria-describedby={inputError ? inputErrorId : undefined}
                placeholder={input.placeholder}
                disabled={loading}
                onChange={event => {
                  setValue(event.target.value);
                  setInputError("");
                  firedRef.current = false;
                }}
                className={fieldClassName}
              />
            ) : (
              <input
                ref={element => {
                  fieldRef.current = element;
                }}
                id={inputId}
                type="text"
                value={value}
                required={input.required}
                aria-required={input.required || undefined}
                aria-invalid={inputError ? true : undefined}
                aria-describedby={inputError ? inputErrorId : undefined}
                placeholder={input.placeholder}
                disabled={loading}
                onChange={event => {
                  setValue(event.target.value);
                  setInputError("");
                  firedRef.current = false;
                }}
                onKeyDown={event => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    confirm();
                  }
                }}
                className={fieldClassName}
              />
            )}
            {input.helperText && !inputError && (
              <p className="mt-1 break-words text-caption text-[var(--app-color-text-muted)]">{input.helperText}</p>
            )}
            {inputError && (
              <p id={inputErrorId} role="alert" className="mt-1 break-words text-caption font-semibold text-[var(--app-color-danger-text)]">
                {inputError}
              </p>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            disabled={loading}
            onClick={cancel}
            className="w-full sm:w-auto"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={danger ? "danger" : "primary"}
            loading={loading}
            disabled={loading}
            onClick={confirm}
            className="w-full sm:w-auto"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default ConfirmDialog;
