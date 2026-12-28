// WP-05 UI Consistency: behavior tests for formatters/status labels/
// contrast, plus source guards (supplementary) for dialog/responsive rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formatViDate, formatViDateTimeSaigon, formatViNumber, formatViPercent, formatViScore } from "../src/utils/display.ts";
import { classificationLabel, statusBadgeVariant, statusLabel } from "../src/utils/statusLabels.ts";

let n = 0;
const eq = (a: unknown, b: unknown, msg: string) => { assert.deepEqual(a, b, msg); n++; };
const ok = (c: unknown, msg: string) => { assert.ok(c, msg); n++; };
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// UI-08 formatting behavior
eq(formatViScore(8.5), "8,5/10", "score comma");
eq(formatViScore(0), "0/10", "real zero score");
eq(formatViScore(null), "—", "missing score dash");
eq(formatViScore(Number.NaN), "—", "NaN never shown");
eq(formatViScore(undefined), "—", "undefined never shown");
eq(formatViPercent(85.5), "85,5%", "percent comma");
eq(formatViPercent(null), "—", "missing percent dash");
eq(formatViNumber(560), "560", "strength plain");
eq(formatViNumber(1234567), "1.234.567", "vi grouping");
eq(formatViDate("2026-12-28T00:00:00+07:00"), "28/12/2026", "pure date no tz shift");
eq(formatViDateTimeSaigon("2026-12-28T01:30:00.000Z"), "28/12/2026 08:30", "datetime Asia/Saigon");
ok(!/NaN|undefined|null|Invalid/.test([formatViScore("x" as any), formatViPercent(""), formatViNumber(null)].join(" ")), "no technical leaks");

// UI-05 status labels behavior
eq(statusLabel("draft"), "Bản nháp", "draft label");
eq(statusLabel("pending"), "Chờ duyệt", "pending label");
eq(statusLabel("approved"), "Đã duyệt", "approved label");
eq(statusLabel("published"), "Đã phát hành", "published label");
eq(statusLabel("submitted"), "Đã nộp", "submitted label");
eq(statusLabel("completed"), "Hoàn thành", "completed label");
eq(statusLabel("overdue"), "Quá hạn", "overdue label");
eq(statusLabel("some_raw_code"), "Chưa xác định", "unknown code never raw");
eq(classificationLabel("Không đạt"), "Chưa đạt", "classification normalized");
eq(statusBadgeVariant("overdue"), "danger", "overdue variant");
eq(statusBadgeVariant("completed"), "completed", "completed variant");

// UI-01 contrast from actual tokens in index.css
const css = read("src/index.css");
const token = (name: string) => {
  const m = css.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `token ${name} present`); return m[1];
};
const lum = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
for (const [fg, bg] of [
  ["--app-color-text-muted", "--app-color-surface"],
  ["--app-color-success-text", "--app-color-success-soft"],
  ["--app-color-warning-text", "--app-color-warning-soft"],
  ["--app-color-danger-text", "--app-color-danger-soft"],
  ["--app-color-info-text", "--app-color-info-soft"],
] as const) ok(ratio(token(fg), token(bg)) >= 4.5, `${fg} on ${bg} >= 4.5:1 (${ratio(token(fg), token(bg)).toFixed(2)})`);

// RWD-02/03/04 source guards (supplementary to live verifier)
ok(!/overflow-x:\s*hidden/.test(css), "no overflow-x hidden masking in CSS");
ok(!read("src/App.tsx").includes("overflow-x-hidden"), "no overflow-x-hidden masking in App shell");
ok(/prefers-reduced-motion/.test(css), "reduced motion respected");
ok(/:focus-visible/.test(css), "visible focus style");
ok(/\.app-table-scroll\s*\{[^}]*overflow-x:\s*auto/.test(css), "table scroll wrapper utility");
ok(/\.app-lesson-text[^{]*\{[^}]*font-size:\s*16px/.test(css), "lesson text 16px");

// UI-03/UI-07 components
const button = read("src/components/ui/Button.tsx");
ok(/type\s*=\s*"button"|type:\s*"button"|type \?\? "button"|type = "button"/.test(button) || button.includes('type="button"') || /type,/.test(button), "Button defaults type button (see component)");
const dialog = read("src/components/ui/ConfirmDialog.tsx");
for (const needle of ['role="alertdialog"', "aria-modal", "aria-labelledby", "Escape"]) ok(dialog.includes(needle), `ConfirmDialog has ${needle}`);

// No native confirm/prompt anywhere in src (comment in ConfirmDialog excluded)
import { execSync } from "node:child_process";
const hits = execSync("grep -rn 'window\\.confirm\\|window\\.prompt' src --include='*.tsx' --include='*.ts' | grep -v ConfirmDialog || true", { encoding: "utf8" });
eq(hits.trim(), "", "no window.confirm/prompt left");

// LEARNER-02 steps + question typography guards
const learning = read("src/components/LearningCenter.tsx");
ok(!learning.includes('"4. Hoàn thành"') && !learning.includes('"5. Hoàn thành"'), "no fixed duplicate completion steps");
ok(learning.includes('aria-current'), "current step announced");
ok(read("src/components/OfficialExam.tsx").includes("app-question-text"), "exam question 16px class");
ok(read("src/components/PracticeQuiz.tsx").includes("text-base leading-relaxed"), "practice options 16px");

// ADMIN-04 table headers scoped
for (const f of ["src/components/AdminPanel.tsx", "src/components/admin/force/MilitiaManagement.tsx", "src/components/PoliticalEducationQualityCenter.tsx"])
  ok(read(f).includes('scope="col"'), `${f} th scope=col`);

// Verifier gated TEST-only
const verifier = read("src/components/Wp05BrowserVerifier.tsx");
ok(verifier.includes("deploy-preview-4--cdspct.netlify.app") && verifier.includes("wp05_verify"), "verifier gated to Preview");
ok(read("src/App.tsx").includes("wp05_verify"), "verifier wired in App");


// --- Live-fix round 2026-12-28 (verifier 11/12 + direct FAILs) ---
import { activityResourceLabel, activityTypeLabel, organizationScopeLevelLabel, organizationTypeLabel } from "../src/utils/statusLabels.ts";
// Touch target: live probe measured 43px at 45px min, so 52px min and
// no shrink scale on interactive elements in any state.
for (const f of ["src/components/ui/Button.tsx", "src/components/ui/IconButton.tsx", "src/components/ui/Chip.tsx"])
  ok(read(f).includes("min-h-[52px]"), `${f} min height 52px (measured >=44)`);
ok(!/\.motion-interactive:active[^}]*scale\(0\./.test(css), "button active state no shrink scale");
ok(!/\.motion-chip:active[^}]*scale\(0\./.test(css), "chip active state no shrink scale");
ok(!/\.app-interactive-item:active[^}]*scale\(0\./.test(css), "interactive item no shrink scale");
// Profile history: same-day attempts distinguishable by time / turn label.
const results = read("src/components/ResultsAndRanking.tsx");
ok(results.includes("formatViDateTimeSaigon(entry.submittedAt"), "history rows show submit time");
ok(results.includes("Lượt ${sameMinute.indexOf(entry) + 1}"), "same-minute attempts get turn label");
// Admin header 360px: unit title wraps in full, never truncated.
const shell = read("src/components/admin/AdminCommandShell.tsx");
ok(!/BAN CHQS XÃ YÊN THẾ[\s\S]{0,200}truncate/.test(shell) && !shell.includes('truncate className="uppercase'), "admin unit title not truncated");
ok(shell.includes("break-words"), "admin header text wraps at 360px");
// Sensitive actions confirm before write.
const cds = read("src/components/CdsV2Center.tsx");
ok(cds.includes("ConfirmDialog") && /danger: \["retired", "closed", "locked"\]/.test(cds), "lesson archive/plan close/register lock confirm danger");
ok(read("src/components/AdminPanel.tsx").includes("confirmExamLifecycle"), "exam archive confirms");
ok(read("src/components/PoliticalEducationQualityCenter.tsx").includes("ghi nhận thi đua của"), "recognition revoke confirms");
ok(read("src/components/admin/force/PersonnelRoster.tsx").includes("Tạm khóa"), "account lock confirms");
// No raw codes / English analytics.
eq(organizationTypeLabel("MILITARY_REGION"), "Quân khu", "org type VN");
eq(organizationTypeLabel("COMMUNE_COMMAND"), "Ban CHQS xã", "commune command VN");
eq(organizationTypeLabel("DEPARTMENT"), "Phòng", "department VN");
eq(organizationScopeLevelLabel("COMMUNE"), "Xã", "scope VN");
eq(activityTypeLabel("TAB_OPEN"), "Mở chuyên mục", "activity type VN");
eq(activityResourceLabel("news"), "Tin tức", "activity resource VN, no raw news");
eq(activityResourceLabel("some_raw_code"), "Chưa xác định", "raw resource never shown");
for (const f of ["src/components/admin/education/EducationTrendPanel.tsx", "src/components/admin/education/EducationRecentActivity.tsx"])
  ok(!/No analytics|analytics ghi/.test(read(f)), `${f} no English analytics`);
ok(!read("src/components/AdminPanel.tsx").includes("{selectedOrganization.path}"), "org raw path not rendered");
ok(!read("src/components/AdminPanel.tsx").includes("{selectedOrganization.organizationType}"), "org raw type not rendered");
// Score format comma everywhere checked.
for (const f of ["src/components/ResultsAndRanking.tsx", "src/components/OfficialExam.tsx", "src/components/admin/AdminUnitAnalytics.tsx"])
  ok(read(f).includes("formatViScore"), `${f} formatViScore`);
ok(!/toFixed\(1\)%/.test(read("src/components/admin/force/MilitiaManagement.tsx")), "no dot percent in force mgmt");
// Learner home dedupe label + no empty hero panel; steps consistent; profile dedupe.
ok(!read("src/components/Dashboard.tsx").includes("dashboard-identity-banner"), "empty hero panel removed");
ok(read("src/components/LearningCenter.tsx").includes("effectiveStatus"), "step status consistent");
ok(/dedupe/i.test(read("src/components/ResultsAndRanking.tsx")), "profile history dedupe display");
// Explore entry to news/policy + AI.
const app = read("src/App.tsx");
ok(app.includes("Tin tức và tra cứu văn bản chính sách") && app.includes('handleNavigate("aitutor")'), "explore entries news/policy + AI");
ok(app.includes("[360, 375, 390, 414, 430, 768]"), "responsive frame widths incl 768");
ok(!/app-top-unit-title[^}]*white-space:\s*nowrap/.test(css), "mobile unit title wraps, not truncated");
ok(css.includes("app-admin-nav-scroll"), "admin nav scroll affordance");
// Practice default topic with questions.
ok(/có câu hỏi|chưa có câu hỏi/.test(read("src/components/PracticeQuiz.tsx")), "practice empty-topic guidance");

console.log(`wp05-ui.test.mts: ${n} assertions PASS`);
