import React, { useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, ConfirmDialog, EmptyState, Input, Skeleton } from "./ui";
import { formatViDateTime, formatViDateTimePrecise, formatViNumber, formatViPercent, formatViScore, formatViTime } from "../utils/display";
import { statusBadgeVariant, statusLabel } from "../utils/statusLabels";
import { BUILD_INFO } from "../config/buildInfo";
import { WP05_CAPTURE_PLAN, WP05_RESPONSIVE_WIDTHS, wp05CaptureUrl, wp05ResponsiveProblems, type Wp05FrameMeasurement } from "../utils/wp05Responsive";

type Check = { id: string; status: "PASS" | "FAIL"; detail: string };

type Rgba = { r: number; g: number; b: number; a: number };
const parseColor = (value: string): Rgba | null => {
  const text = String(value || "").trim().toLowerCase();
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split("").map(c => c + c).join("") : hex[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  const fn = text.match(/^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (fn) {
    const alpha = fn[4] === undefined ? 1 : fn[4].endsWith("%") ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
    return { r: Number(fn[1]), g: Number(fn[2]), b: Number(fn[3]), a: alpha };
  }
  return null;
};
const composite = (fg: Rgba, bg: Rgba): Rgba => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
const luminance = (c: Rgba) => [c.r, c.g, c.b].map(v => v / 255)
  .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (fg: Rgba, bg: Rgba) => {
  const solidBg = bg.a < 1 ? composite(bg, { r: 255, g: 255, b: 255, a: 1 }) : bg;
  const solidFg = fg.a < 1 ? composite(fg, solidBg) : fg;
  const [hi, lo] = [luminance(solidFg), luminance(solidBg)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const colorLabel = (c: Rgba | null) => c ? `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)}${c.a < 1 ? `,${c.a}` : ""})` : "unresolved";

/**
 * WP-05 UI verifier (Deploy Preview TEST only; run once as Admin and once
 * as Learner so responsive evidence covers both roles).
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
      // Resolve tokens through a real probe element: the browser resolves
      // var() chains and serializes the rendered colour (rgb/rgba/hex), so
      // the check measures what is actually painted in the current theme
      // instead of failing on custom-property serialization ("—" defect).
      const probe = document.createElement("span");
      probe.setAttribute("aria-hidden", "true");
      probe.style.cssText = "position:absolute;width:1px;height:1px;overflow:hidden;visibility:hidden";
      document.body.appendChild(probe);
      const resolveToken = (name: string): Rgba | null => {
        probe.style.color = "";
        probe.style.color = `var(${name})`;
        const rendered = getComputedStyle(probe).color;
        return parseColor(rendered) || parseColor(getComputedStyle(document.documentElement).getPropertyValue(name));
      };
      const pairDefs: Array<[string, string | null, string]> = [
        ["muted", "--app-color-text-muted", "--app-color-surface"],
        ["primary", null, "--app-color-brand-primary"],
        ["brand-text", "--app-color-brand-primary-text", "--app-color-surface"],
        ["success", "--app-color-success-text", "--app-color-success-soft"],
        ["warning", "--app-color-warning-text", "--app-color-warning-soft"],
        ["danger", "--app-color-danger-text", "--app-color-danger-soft"],
      ];
      const pairs = pairDefs.map(([label, fgToken, bgToken]) => {
        const fg = fgToken ? resolveToken(fgToken) : { r: 255, g: 255, b: 255, a: 1 };
        const bg = resolveToken(bgToken);
        return { label, fgToken: fgToken || "#ffffff", bgToken, fg, bg, ratio: fg && bg ? contrast(fg, bg) : null };
      });
      probe.remove();
      check("UI01-CONTRAST", pairs.every(pair => pair.ratio !== null && pair.ratio >= 4.5),
        pairs.map(pair => pair.ratio === null
          ? `${pair.label} UNRESOLVED token ${pair.fg ? pair.bgToken : pair.fgToken}`
          : `${pair.label} ${colorLabel(pair.fg)}/${colorLabel(pair.bg)}=${formatViNumber(pair.ratio, 2)}`).join(", "));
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
      // The role lives on the Alert/EmptyState root inside the probe
      // wrapper, not on the wrapper itself.
      const roleOf = (el: Element | null | undefined) =>
        el?.getAttribute("role") || el?.querySelector("[role]")?.getAttribute("role") || null;
      const stateDetail = [
        `success=${roleOf(successAlert) || "missing"}`,
        `error=${roleOf(dangerAlert) || "missing"}`,
        `empty=${roleOf(emptyState) || "missing"}`,
        `loading disabled=${Boolean(loadingButton?.disabled)} aria-busy=${loadingButton?.getAttribute("aria-busy") || "missing"}`,
        `skeleton aria-hidden=${skeleton?.getAttribute("aria-hidden") || "missing"}`,
      ].join(", ");
      check("UI06-STATE-ROLES",
        roleOf(successAlert) === "status"
        && roleOf(dangerAlert) === "alert"
        && roleOf(emptyState) === "status"
        && loadingButton?.disabled && loadingButton?.getAttribute("aria-busy") === "true"
        && skeleton?.getAttribute("aria-hidden") === "true",
        stateDetail);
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
      // Responsive evidence: render the real app (same build/session) in
      // exact-width same-origin frames for the signed-in role. Run this
      // verifier once as Admin and once as Learner; each JSON export is
      // one role's evidence and names its role/route/commit.
      const isAdmin = currentUser?.role && currentUser.role !== "member";
      const role = isAdmin ? "admin" : "learner";
      const route = isAdmin ? "#/quan-tri" : "#/trang-chu";
      const frameHost = document.getElementById("wp05-viewport-frames");
      if (!frameHost) throw new Error("WP05_FRAME_HOST_MISSING");
      const accessibleName = (doc2: Document, el: Element) => {
        const labelledby = el.getAttribute("aria-labelledby");
        const fromIds = labelledby ? labelledby.split(/\s+/).map(id => doc2.getElementById(id)?.textContent || "").join(" ") : "";
        const id = el.getAttribute("id");
        const label = id ? doc2.querySelector(`label[for="${id}"]`)?.textContent || "" : "";
        return (el.getAttribute("aria-label") || fromIds || label
          || (el as HTMLElement).innerText || el.getAttribute("alt")
          || el.getAttribute("title") || el.getAttribute("placeholder") || "").trim();
      };
      const visibleIn = (win: Window, el: Element) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        const style = win.getComputedStyle(el as HTMLElement);
        return r.width > 0 && r.height > 0 && style.display !== "none" && style.visibility !== "hidden";
      };
      const measurements: Wp05FrameMeasurement[] = [];
      for (const width of WP05_RESPONSIVE_WIDTHS) {
        const frame = document.createElement("iframe");
        frame.title = `CDS WP-05 ${role} ${width}px`;
        frame.style.cssText = `width:${width}px;height:900px;max-width:none;border:0;outline:1px solid #94a3b8;background:#fff`;
        frame.src = `${location.pathname}?wp05_frame=${width}${route}`;
        frameHost.replaceChildren(frame);
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error(`WP05_${width}_LOAD_TIMEOUT`)), 30000);
          frame.onload = () => { window.clearTimeout(timer); resolve(); };
        });
        const win = frame.contentWindow;
        const doc2 = frame.contentDocument;
        if (!win || !doc2) throw new Error(`WP05_${width}_DOCUMENT_UNAVAILABLE`);
        for (let i = 0; i < 80; i++) {
          const text = (doc2.body?.innerText || "").trim();
          const controlsNow = [...doc2.querySelectorAll("button, a[href], input, select, textarea")]
            .filter(el => visibleIn(win, el));
          const shellReady = Boolean(doc2.querySelector("nav"))
            && Boolean(doc2.querySelector("main, #admin-command-main, #app-main-viewport"))
            && [...doc2.querySelectorAll("h1")].some(el => visibleIn(win, el))
            && !doc2.querySelector("#auth-container, #app-loading-screen");
          if (shellReady && text.length >= 20 && controlsNow.length > 0) break;
          await wait(250);
        }
        const controls = [...doc2.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")]
          .filter(el => visibleIn(win, el) && (el as HTMLElement).tabIndex >= 0);
        const fields = [...doc2.querySelectorAll("input, select, textarea")].filter(el => visibleIn(win, el));
        measurements.push({
          role, route, width,
          innerWidth: win.innerWidth, innerHeight: win.innerHeight,
          scrollWidth: doc2.documentElement.scrollWidth,
          controls: controls.length,
          smallTouch: controls.filter(el => {
            const r = (el as HTMLElement).getBoundingClientRect();
            return r.width < 44 || r.height < 44;
          }).length,
          unnamed: controls.filter(el => !accessibleName(doc2, el)).length,
          fieldsNoLabel: fields.filter(el => !accessibleName(doc2, el)).length,
          h1Count: [...doc2.querySelectorAll("h1")].filter(el => visibleIn(win, el)).length,
          renderedTextLength: (doc2.body?.innerText || "").trim().length,
          overflowOffenders: [...doc2.querySelectorAll("body *")].filter(el => {
            const r = (el as HTMLElement).getBoundingClientRect();
            return r.width > 0 && r.height > 0 && (r.right > win.innerWidth + 1 || r.left < -1);
          }).slice(0, 8).map(el => {
            const r = (el as HTMLElement).getBoundingClientRect();
            return `${el.tagName.toLowerCase()}#${(el as HTMLElement).id || "-"} ${Math.round(r.left)}..${Math.round(r.right)}`;
          }),
        });
        frame.remove();
      }
      const responsiveProblems = wp05ResponsiveProblems(measurements);
      (window as any).__wp05Responsive = measurements;
      check(`RWD-EXACT-WIDTHS-${role.toUpperCase()}`, responsiveProblems.length === 0,
        `${measurements.map(m => `${m.width}:inner=${m.innerWidth}/scroll=${m.scrollWidth}/controls=${m.controls}/small=${m.smallTouch}/unnamed=${m.unnamed}/h1=${m.h1Count}`).join(" ")}${responsiveProblems.length ? ` problems=${responsiveProblems.join("; ")}` : ""}`);
      check("PERF-NAV-TIMING", Boolean(nav),
        nav ? `domContentLoaded ${Math.round(nav.domContentLoadedEventEnd)}ms, load ${Math.round(nav.loadEventEnd)}ms, viewport ${innerWidth}x${innerHeight}` : "no navigation timing");
    } catch (error: any) {
      check("WP05-VERIFIER-ERROR", false, String(error?.message || error));
    } finally {
      const passed = checks.filter(c => c.status === "PASS").length;
      const ev = {
        generatedAt: new Date().toISOString(), host: location.hostname,
        commitRef: BUILD_INFO.commitRef, deployId: BUILD_INFO.deployId,
        buildContext: BUILD_INFO.buildContext,
        viewport: { width: innerWidth, height: innerHeight },
        role: currentUser?.role || "", total: checks.length, passed, checks,
        responsive: (window as any).__wp05Responsive || [],
        capturePlan: WP05_CAPTURE_PLAN.map(item => ({
          ...item,
          url: wp05CaptureUrl(location.origin, location.pathname, item.width, item.route),
          instruction: `Đặt viewport trình duyệt đúng ${item.width}px, đăng nhập vai ${item.role}, mở URL, chờ tải xong rồi chụp toàn viewport; dải TEST trong ảnh phải ghi actual=${item.width}. Lưu tên ${item.file}.`,
        })),
        limitation: "JSON này là bằng chứng của một vai; cần chạy cả Admin và Learner. Ảnh chụp màn hình chỉ có khi chụp thật theo capturePlan, verifier không tự tạo ảnh.",
      };
      setEvidence(ev); setRunning(false);
      say(`WP05 BROWSER VERIFIER ${passed}/${checks.length} PASS`);
    }
  };

  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl space-y-4 p-3 sm:p-4" aria-label="Kiểm chứng giao diện WP-05">
      <h1 className="text-xl font-extrabold">WP-05 UI Consistency — kiểm chứng trực quan (TEST)</h1>
      <p className="text-sm">Không ghi dữ liệu, không khóa/mở sổ. Chạy một lần bằng tài khoản Admin và một lần bằng tài khoản Người học; mỗi lần đo app thật ở đúng 320/375/390/768/1024/1280/1440/1920px và xuất JSON riêng theo vai. Ảnh chụp: đặt viewport đúng bề rộng trong capturePlan của JSON, mở URL ?wp05_capture=… rồi chụp toàn viewport.</p>
      <Button id="wp05-run" loading={running} onClick={() => void run()}>Chạy kiểm chứng</Button>
      <section id="wp05-probes" className="space-y-3" aria-label="Mẫu thành phần giao diện">
        <p className="app-lesson-text">Nội dung bài học mẫu với tên chuyên đề rất dài để kiểm tra xuống dòng trên màn hình hẹp mà không tràn ngang hay cắt chữ quan trọng.</p>
        <div className="flex flex-wrap gap-2">
          <Button id="wp05-open-dialog" variant="danger" onClick={() => setDialogOpen(true)}>Khóa sổ (mẫu)</Button>
          <Button variant="secondary">Hủy bỏ</Button>
          <Badge variant={statusBadgeVariant("published")}>{statusLabel("published")}</Badge>
          <Badge variant={statusBadgeVariant("overdue")}>{statusLabel("overdue")}</Badge>
        </div>
        <Input label="Tên nhiệm vụ" required placeholder="Nhập tên nhiệm vụ" />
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
      <div id="wp05-viewport-frames" className="max-w-full min-w-0 overflow-auto" aria-label="Khung render responsive WP-05" />
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-sm" aria-live="polite">{log.join("\n")}</pre>}
      {evidence && (
        <Button variant="secondary" onClick={() => {
          const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob); a.download = `wp05-browser-evidence-${currentUser?.role === "member" ? "learner" : "admin"}.json`; a.click();
          URL.revokeObjectURL(a.href);
        }}>Tải bằng chứng JSON</Button>
      )}
    </main>
  );
}
