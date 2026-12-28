import React, { useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, ConfirmDialog, EmptyState, Input } from "./ui";
import { formatViNumber, formatViPercent, formatViScore } from "../utils/display";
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
      check("UI01-CONTRAST", contrast("#5f6b7d", "#ffffff") >= 4.5 && contrast("#15803d", "#ecfdf3") >= 4.5
        && contrast("#b45309", "#fff7ed") >= 4.5 && contrast("#b91c1c", "#fef2f2") >= 4.5,
        `muted ${contrast("#5f6b7d", "#ffffff").toFixed(2)}, success ${contrast("#15803d", "#ecfdf3").toFixed(2)}, warning ${contrast("#b45309", "#fff7ed").toFixed(2)}, danger ${contrast("#b91c1c", "#fef2f2").toFixed(2)}`);
      const lesson = root?.querySelector(".app-lesson-text") as HTMLElement | null;
      check("UI02-TYPOGRAPHY", lesson && parseFloat(getComputedStyle(lesson).fontSize) >= 16,
        `lesson font-size ${lesson ? getComputedStyle(lesson).fontSize : "missing"}`);
      const buttons = [...(root?.querySelectorAll("button") || [])] as HTMLElement[];
      check("UI03-TOUCH-TARGET", buttons.length > 0 && buttons.every(b => b.getBoundingClientRect().height >= 44),
        `${buttons.length} probe buttons, heights ${buttons.map(b => b.getBoundingClientRect().height.toFixed(1)).join("/")}px`);
      check("UI03-BUTTON-TYPE", buttons.every(b => (b as HTMLButtonElement).type === "button"),
        "probe buttons default type=button");
      check("UI05-STATUS-LABELS", statusLabel("published") === "Đã phát hành" && statusLabel("submitted") === "Đã nộp"
        && statusLabel("completed") === "Hoàn thành" && statusLabel("unknown_code") === "Chưa xác định"
        && statusBadgeVariant("overdue") === "danger",
        "central labels, unknown code never raw");
      check("UI08-FORMAT", formatViScore(8.5) === "8,5/10" && formatViScore(0) === "0/10" && formatViScore(null) === "—"
        && formatViPercent(85.5) === "85,5%" && formatViNumber(560) === "560",
        `${formatViScore(8.5)} ${formatViScore(0)} ${formatViScore(null)} ${formatViPercent(85.5)}`);
      const doc = document.documentElement;
      check("RWD02-NO-PAGE-OVERFLOW", doc.scrollWidth <= doc.clientWidth + 1,
        `viewport ${doc.clientWidth}px scrollWidth ${doc.scrollWidth}px`);
      const tableWrap = root?.querySelector(".app-table-scroll") as HTMLElement | null;
      check("ADMIN04-TABLE-SCROLL", tableWrap && getComputedStyle(tableWrap).overflowX === "auto"
        && tableWrap.querySelectorAll('th[scope="col"]').length >= 3,
        "table scrolls inside wrapper, th scope=col");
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
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await wait(150);
      check("UI07-DIALOG-ESCAPE-CANCEL", !document.querySelector('[role="alertdialog"]') && dialogResult.current === "",
        "Escape closed, onConfirm not fired");
      check("RWD03-FOCUS-RETURN", document.activeElement === opener, "focus returned to opener");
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
    <main className="mx-auto max-w-3xl space-y-4 p-4" aria-label="Kiểm chứng giao diện WP-05">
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
        <EmptyState title="Chưa có dữ liệu" description="Chưa có bản ghi nào trong phạm vi đã chọn." />
        <div className="app-table-scroll rounded-xl border">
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
      {log.length > 0 && <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm" aria-live="polite">{log.join("\n")}</pre>}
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
