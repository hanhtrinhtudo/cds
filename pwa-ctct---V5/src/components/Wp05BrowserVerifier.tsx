import React, { useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, ConfirmDialog, EmptyState, Input, Skeleton } from "./ui";
import { formatViDateTime, formatViDateTimePrecise, formatViNumber, formatViPercent, formatViScore, formatViTime } from "../utils/display";
import { statusBadgeVariant, statusLabel } from "../utils/statusLabels";

type Check = { id: string; status: "PASS" | "FAIL"; detail: string };

const luminance = (hex: string) => {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * WP-05 UI verifier (Deploy Preview TEST only, management role).
 * Pure presentation probes: no API writes, no register lock/unlock.
 */
export default function Wp05BrowserVerifier({ currentUser }: { currentUser: any }) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<any>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialogResult = useRef<string>("");
  const allowed = useMemo(() => location.hostname === "deploy-preview-4--cdspct.netlify.app"
    && new URLSearchParams(location.search).get("wp05_verify") === "1", []);

  if (!allowed) return <main className="p-6"><p role="alert">Chỉ dùng trên Deploy Preview TEST với ?wp05_verify=1.</p></main>;

  const run = async () => {
    if (running) return;
    setRunning(true); setLog([]);
    const checks: Check[] = [];
    const say = (line: string) => setLog(old => [...old, line]);
    const check = (id: string, condition: unknown, detail: string) => {
      const ok = Boolean(condition);
      checks.push({ id, status: ok ? "PASS" : "FAIL", detail });
      say(`${ok ? "PASS" : "FAIL"} ${id}: ${detail}`);
    };
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
    try {
      const root = document.getElementById("wp05-probes");
      const cs = getComputedStyle(document.documentElement);
      const tok = (name: string) => cs.getPropertyValue(name).trim();
      const pairs: Array<[string, string, string]> = [
        ["muted", tok("--app-color-text-muted"), tok("--app-color-surface")],
        ["primary", "#ffffff", tok("--app-color-brand-primary")],
        ["brand-text", tok("--app-color-brand-primary-text"), tok("--app-color-surface")],
        ["success", tok("--app-color-success-text"), tok("--app-color-success-soft")],
        ["warning", tok("--app-color-warning-text"), tok("--app-color-warning-soft")],
        ["danger", tok("--app-color-danger-text"), tok("--app-color-danger-soft")],
      ];
      check("UI01-CONTRAST", pairs.every(([, fg, bg]) => /^#[0-9a-f]{6}$/i.test(fg) && /^#[0-9a-f]{6}$/i.test(bg) && contrast(fg, bg) >= 4.5),
        pairs.map(([label, fg, bg]) => `${label} ${fg}/${bg}=${formatViNumber(contrast(fg, bg), 2)}`).join(", "));
      const lesson = root?.querySelector(".app-lesson-text") as HTMLElement | null;
      check("UI02-TYPOGRAPHY", lesson && parseFloat(getComputedStyle(lesson).fontSize) >= 16,
        `lesson font-size ${lesson ? getComputedStyle(lesson).fontSize : "missing"}`);
      const buttons = [...(root?.querySelectorAll("button") || [])] as HTMLElement[];
      check("UI03-TOUCH-TARGET", buttons.length > 0 && buttons.every(b => { const r = b.getBoundingClientRect(); return r.height >= 44 && r.width >= 44; }),
        `${buttons.length} probe buttons, sizes ${buttons.map(b => { const r = b.getBoundingClientRect(); return `${formatViNumber(r.width, 1)}x${formatViNumber(r.height, 1)}`; }).join("/")}px`);
      check("UI03-BUTTON-TYPE", buttons.every(b => (b as HTMLButtonElement).type === "button"),
        "probe buttons default type=button");
      check("UI05-STATUS-LABELS", statusLabel("published") === "Đã phát hành" && statusLabel("submitted") === "Đã nộp"
        && statusLabel("completed") === "Hoàn thành" && statusLabel("unknown_code") === "Chưa xác định"
        && statusBadgeVariant("overdue") === "danger",
        "central labels, unknown code never raw");
      check("UI08-FORMAT", formatViScore(8.5) === "8,5/10" && formatViScore(0) === "0/10" && formatViScore(null) === "—"
        && formatViPercent(85.5) === "85,5%" && formatViPercent(200 / 3) === "66,7%" && formatViNumber(560) === "560"
        && formatViDateTime("2026-12-25T01:00:00.000Z") === "08:00 25/12/2026"
        && formatViDateTime("2027-01-02T12:11:00.000Z") === "19:11 02/01/2027"
        && formatViTime("2026-12-25T01:00:00.000Z") === "08:00"
        && formatViDateTimePrecise("2026-12-25T01:00:05.000Z") === "08:00:05 25/12/2026",
        `${formatViScore(8.5)} ${formatViScore(0)} ${formatViScore(null)} ${formatViPercent(200 / 3)} ${formatViDateTime("2026-12-25T01:00:00.000Z")}`);
      const doc = document.documentElement;
      check("RWD02-NO-PAGE-OVERFLOW", doc.scrollWidth <= doc.clientWidth + 1,
        `viewport ${doc.clientWidth}px scrollWidth ${doc.scrollWidth}px`);
      const tableWrap = root?.querySelector(".app-table-scroll") as HTMLElement | null;
      check("ADMIN04-TABLE-SCROLL", tableWrap && getComputedStyle(tableWrap).overflowX === "auto"
        && tableWrap.querySelectorAll('th[scope="col"]').length >= 3
        && tableWrap.tabIndex === 0 && Boolean(tableWrap.getAttribute("aria-label")),
        `table scrolls inside focusable labelled wrapper (scrollWidth ${tableWrap?.scrollWidth} / clientWidth ${tableWrap?.clientWidth}), th scope=col`);
      const input = root?.querySelector("input") as HTMLInputElement | null;
      check("ADMIN02-INPUT-LABEL", input?.id && root?.querySelector(`label[for="${input.id}"]`)
        && input.getAttribute("aria-required") === "true",
        "label linked + required announced");
      // Dialog: open, aria-modal, Escape cancels without confirm, focus returns.
      dialogResult.current = "";
      const opener = document.getElementById("wp05-open-dialog") as HTMLButtonElement | null;
      opener?.focus(); opener?.click();
      await wait(150);
      const dialog = document.querySelector('[role="alertdialog"]');
      check("UI07-DIALOG-ARIA", dialog?.getAttribute("aria-modal") === "true" && dialog?.getAttribute("aria-labelledby"),
        "alertdialog aria-modal + labelledby");
      const dialogRect = dialog?.getBoundingClientRect();
      check("UI07-DIALOG-FITS-VIEWPORT", dialogRect
        && dialogRect.left >= 0 && dialogRect.right <= innerWidth + 1
        && dialogRect.top >= 0 && dialogRect.bottom <= innerHeight + 1,
        dialogRect ? `dialog ${Math.round(dialogRect.width)}x${Math.round(dialogRect.height)} inside ${innerWidth}x${innerHeight}` : "dialog missing");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await wait(150);
      check("UI07-DIALOG-ESCAPE-CANCEL", !document.querySelector('[role="alertdialog"]') && dialogResult.current === "",
        "Escape closed, onConfirm not fired");
      check("RWD03-FOCUS-RETURN", document.activeElement === opener, "focus returned to opener");
      // State probes: loading/empty/error/success are distinct and announced.
      const successAlert = root?.querySelector('[data-wp05-state="success"]');
      const dangerAlert = root?.querySelector('[data-wp05-state="error"]');
      const emptyState = root?.querySelector('[data-wp05-state="empty"]');
      const loadingButton = root?.querySelector('[data-wp05-state="loading"]') as HTMLButtonElement | null;
      const skeleton = root?.querySelector('[data-wp05-state="skeleton"]');
      check("UI06-STATE-ROLES",
        successAlert?.getAttribute("role") === "status"
        && dangerAlert?.getAttribute("role") === "alert"
        && emptyState?.getAttribute("role") === "status"
        && loadingButton?.disabled && loadingButton?.getAttribute("aria-busy") === "true"
        && skeleton?.getAttribute("aria-hidden") === "true",
        "success=status, error=alert, empty=status, loading disabled+aria-busy, skeleton aria-hidden");
      // Page overflow offenders named explicitly (no masking): any visible
      // element extending past the viewport fails with its box recorded.
      const offenders = [...document.querySelectorAll("body *")].filter(el => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0 && (r.right > innerWidth + 1 || r.left < -1);
      }).slice(0, 8).map(el => {
        const r = (el as HTMLElement).getBoundingClientRect();
        return `${el.tagName.toLowerCase()}#${(el as HTMLElement).id || "-"} ${Math.round(r.left)}..${Math.round(r.right)}`;
      });
      check("RWD-NO-OFFENDERS", offenders.length === 0,
        offenders.length ? `offenders at ${innerWidth}px: ${offenders.join(", ")}` : `no element past ${innerWidth}px viewport`);
      // Real-screen scan (whole document, not only probes): technical ids,
      // seconds-first datetime, dot-decimal percent, tiny main buttons,
      // images without alt, inputs without an accessible label.
      const bodyText = document.body?.innerText || "";
      check("FIX01-NO-TECHNICAL-ID", !/cds_material_[A-Za-z0-9_-]+/.test(bodyText),
        "no cds_material_* id visible on screen");
      check("FIX02-DATETIME-FORMAT", !/\b\d{2}:\d{2}:\d{2}\s+\d{1,2}\/\d{1,2}\/\d{4}\b/.test(bodyText)
        && !/\b\d+\.\d+%/.test(bodyText),
        "no HH:mm:ss date or dot-decimal percent visible");
      const mainButtons = [...document.querySelectorAll("main button, nav button")] as HTMLElement[];
      const tiny = mainButtons.filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44); });
      check("RWD-TOUCH-REAL-SCREEN", tiny.length === 0,
        `${mainButtons.length} visible buttons, ${tiny.length} under 44px`);
      const imgsNoAlt = [...document.images].filter(img => !img.hasAttribute("alt"));
      const inputsNoLabel = [...document.querySelectorAll("input, select, textarea")].filter(el => {
        const id = el.getAttribute("id");
        return !el.getAttribute("aria-label") && !el.getAttribute("aria-labelledby")
          && !(id && document.querySelector(`label[for="${id}"]`)) && !el.closest("label");
      });
      const unnamedButtons = [...document.querySelectorAll("button, a[href]")].filter(el => {
        const name = (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby")
          || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim();
        const r = (el as HTMLElement).getBoundingClientRect();
        return r.width > 0 && r.height > 0 && !name;
      });
      const langOk = Boolean(document.documentElement.lang);
      check("A11Y-REAL-SCREEN", imgsNoAlt.length === 0 && inputsNoLabel.length === 0
        && unnamedButtons.length === 0 && langOk,
        `${imgsNoAlt.length} img without alt, ${inputsNoLabel.length} fields without label, ${unnamedButtons.length} unnamed buttons/links, lang=${document.documentElement.lang || "missing"}`);
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      check("PERF-NAV-TIMING", Boolean(nav),
        nav ? `domContentLoaded ${Math.round(nav.domContentLoadedEventEnd)}ms, load ${Math.round(nav.loadEventEnd)}ms, viewport ${innerWidth}x${innerHeight}` : "no navigation timing");
    } catch (error: any) {
      check("WP05-VERIFIER-ERROR", false, String(error?.message || error));
    } finally {
      const passed = checks.filter(c => c.status === "PASS").length;
      const ev = {
        generatedAt: new Date().toISOString(), host: location.hostname,
        viewport: { width: innerWidth, height: innerHeight },
        role: currentUser?.role || "", total: checks.length, passed, checks,
      };
      setEvidence(ev); setRunning(false);
      say(`WP05 BROWSER VERIFIER ${passed}/${checks.length} PASS`);
    }
  };

  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl space-y-4 p-3 sm:p-4" aria-label="Kiểm chứng giao diện WP-05">
      <h1 className="text-xl font-extrabold">WP-05 UI Consistency — kiểm chứng trực quan (TEST)</h1>
      <p className="text-sm">Không ghi dữ liệu, không khóa/mở sổ. Chạy ở nhiều độ rộng màn hình để kiểm chứng responsive.</p>
      <Button id="wp05-run" loading={running} onClick={() => void run()}>Chạy kiểm chứng</Button>
      <section id="wp05-probes" className="space-y-3" aria-label="Mẫu thành phần giao diện">
        <p className="app-lesson-text">Nội dung bài học mẫu với tên chuyên đề rất dài để kiểm tra xuống dòng trên màn hình hẹp mà không tràn ngang hay cắt chữ quan trọng.</p>
        <div className="flex flex-wrap gap-2">
          <Button id="wp05-open-dialog" variant="danger" onClick={() => setDialogOpen(true)}>Khóa sổ (mẫu)</Button>
          <Button variant="secondary">Hủy bỏ</Button>
          <Badge variant={statusBadgeVariant("published")}>{statusLabel("published")}</Badge>
          <Badge variant={statusBadgeVariant("overdue")}>{statusLabel("overdue")}</Badge>
        </div>
        <Input label="Tên kế hoạch" required placeholder="Nhập tên kế hoạch" />
        <Alert variant="warning" title="Dữ liệu đã cũ" description="Kiểm tra lúc 08:30 28/12/2026. Bấm làm mới để cập nhật." />
        <div data-wp05-state="success"><Alert variant="success" title="Đã lưu" description="Thao tác mẫu hoàn thành." /></div>
        <div data-wp05-state="error"><Alert variant="danger" title="Chưa tải được dữ liệu" description="Lỗi tải khác trạng thái trống và khác số 0. Bấm Tải lại để thử lại." /></div>
        <div data-wp05-state="empty"><EmptyState title="Chưa có dữ liệu" description="Chưa có bản ghi nào trong phạm vi đã chọn." /></div>
        <div className="flex flex-wrap items-center gap-2">
          <Button data-wp05-state="loading" loading>Đang lưu…</Button>
          <div data-wp05-state="skeleton" aria-hidden="true" className="min-w-0 flex-1"><Skeleton variant="list" /></div>
        </div>
        <div className="app-table-scroll rounded-[10px] border" tabIndex={0} role="region" aria-label="Bảng mẫu, cuộn ngang để xem thêm cột">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead><tr><th scope="col" className="p-2">Đơn vị</th><th scope="col" className="p-2 app-numeric">Quân số</th><th scope="col" className="p-2 app-numeric">Điểm TB</th></tr></thead>
            <tbody><tr><td className="p-2">Ban CHQS xã Yên Thế</td><td className="p-2 app-numeric">560</td><td className="p-2 app-numeric">{formatViScore(8.5)}</td></tr></tbody>
          </table>
        </div>
      </section>
      <ConfirmDialog
        open={dialogOpen}
        title="Xác nhận khóa sổ kết quả"
        description="Đơn vị: Phòng HC-KT. Kỳ: Tháng 12/2026. Sau khi khóa, kết quả trong phạm vi này không được chỉnh sửa bằng thao tác thông thường. (Mẫu kiểm chứng, không ghi dữ liệu.)"
        confirmLabel="Xác nhận khóa"
        danger
        onCancel={() => setDialogOpen(false)}
        onConfirm={() => { dialogResult.current = "confirmed"; setDialogOpen(false); }}
      />
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm" aria-live="polite">{log.join("\n")}</pre>}
      {evidence && (
        <Button variant="secondary" onClick={() => {
          const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = "wp05-browser-evidence.json"; a.click();
          URL.revokeObjectURL(a.href);
        }}>Tải bằng chứng JSON</Button>
      )}
    </main>
  );
}
