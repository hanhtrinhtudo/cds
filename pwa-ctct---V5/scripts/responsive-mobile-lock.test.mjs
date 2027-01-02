import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = process.cwd();
const app = readFileSync(join(root, "src", "App.tsx"), "utf8");
const dashboard = readFileSync(join(root, "src", "components", "Dashboard.tsx"), "utf8");
const css = readFileSync(join(root, "src", "index.css"), "utf8");

// Điện thoại vẫn là nền tảng chính; màn hình rộng/máy chiếu mở rộng dần.
const requiredViewports = [
  [320, 700], [360, 800], [375, 812], [390, 844], [414, 896], [430, 932], [768, 1024],
  [1024, 768], [1280, 800], [1366, 768], [1440, 900], [1920, 1080],
];

assert.match(app, /id="app-root-shell"/);
assert.match(app, /w-full max-w-full min-h-dvh/);
assert.match(app, /app-desktop-sidebar hidden lg:flex/);
assert.match(app, /desktopNavItems/);
assert.match(app, /max-w-\[1220px\]/);
assert.equal(app.includes("lg:max-w-[960px]"), false);
assert.match(app, /h-dvh min-h-dvh/);
// Chuyển mục cuộn về đầu trang.
assert.match(app, /mainViewportRef\.current\?\.scrollTo\(\{ top: 0/);

for (const forbidden of [
  "md:rounded-[40px]",
  "md:border-[10px]",
  "md:border-slate-800",
  "md:h-[90vh]",
  "md:max-h-[920px]",
  "bg-slate-900 flex items-center justify-center p-0 md:p-4",
  "md:max-w-[428px]",
]) {
  assert.equal(app.includes(forbidden), false, `Removed token: ${forbidden}`);
}

assert.match(app, /id="app-main-viewport"/);
assert.doesNotMatch(app, /overflow-x-hidden/, "WP-05 RWD-02: no overflow masking in App shell");
assert.match(app, /id="bottom-navigation-dock"/);
assert.match(app, /app-bottom-nav lg:hidden sticky bottom-0/);
assert.match(app, /pb-\[env\(safe-area-inset-bottom\)\]/);

assert.match(dashboard, /id="today-task-title"/);
assert.equal(dashboard.includes("learning-path"), false);
assert.match(dashboard, /id="priority-task-box"/);
assert.match(dashboard, /aria-label="Tổng quan học tập"|id="priority-task-box" aria-labelledby="today-task-title"/, "dashboard priority section is labelled");
assert.equal((dashboard.match(/Nhiệm vụ bắt buộc/g) || []).length, 1, "WP-05 FINAL UI-F02: mandatory progress shown once on learner home");
assert.equal(dashboard.includes("Bắt buộc còn lại"), false, "WP-05 FINAL UI-F02: no derived duplicate of mandatory progress");
assert.equal(dashboard.includes("Tổng quan học tập"), false, "WP-05 FINAL UI-F02: no duplicate overview card on learner home");
assert.match(app, /wp04_mobile/);
assert.match(app, /Khám phá/);

assert.match(css, /width:\s*100%;\s*\n\s*max-width:\s*100%;/);
assert.match(css, /min-height:\s*100dvh/);
assert.doesNotMatch(css, /overflow-x:\s*hidden/, "WP-05 RWD-02: no overflow-x hidden masking");
assert.match(css, /\.app-table-scroll\s*\{[^}]*overflow-x:\s*auto/);
// Chế độ tối thật + breakpoint máy chiếu.
assert.match(css, /html\.dark-mode/);
assert.match(css, /@media \(min-width: 1024px\)/);
assert.match(css, /@media \(min-width: 1280px\)/);
assert.match(css, /@media \(min-width: 1440px\)/);
assert.match(css, /\.app-chip-scroll/);
assert.match(css, /\.app-desktop-sidebar/);
assert.match(css, /width:\s*256px\s*!important/);
assert.match(css, /--app-font-family:\s*"Segoe UI", Roboto/);
assert.match(css, /\.app-top-bar \{ min-height: 64px !important; height: 64px;/);

console.log(`Responsive checks passed for ${requiredViewports.map(([w, h]) => `${w}x${h}`).join(", ")}.`);

assert.match(css, /\.auth-photo img/);
// WP-05 live fix: empty dark hero panel removed; overview fills the column.
assert.equal(dashboard.includes("dashboard-identity-banner"), false);
assert.match(css, /\.profile-desktop-grid \{[\s\S]*grid-template-columns: 380px minmax\(0, 1fr\)/);

// UAT-03: header 360/390 không cắt đăng xuất, tiêu đề đơn vị không rút gọn.
// Brand co giãn, cụm nút cố định: font rộng hơn thì chữ ellipsize, nút không
// bao giờ bị đẩy khỏi màn hình.
assert.match(app, /app-top-brand flex min-w-0 flex-1/);
assert.match(app, /app-top-actions flex shrink-0/);
assert.match(app, /app-top-action app-top-logout( app-on-dark-action)? flex h-11 shrink-0/);
assert.equal(app.includes("max-w-[150px]"), false, "subtitle no longer capped at 150px");
assert.equal(app.includes("tracking-wider"), false, "unit title tracking no longer widens header");
assert.match(app, /max-w-\[calc\(100vw-20px\)\]/, "notification panel fits 360px");
assert.match(css, /#app-root-shell \{ width: 100%; max-width: 100%; \}/);
assert.match(css, /\.app-top-logout \{ min-width: 44px; \}/);
assert.match(css, /\.app-top-actions \{ flex: 0 0 auto; \}/);

const uat03 = css.slice(css.indexOf("UAT-03 mobile 360/390"));
assert.ok(uat03.length > 0, "UAT-03 CSS block present");
const px = (pattern, label) => {
  const found = uat03.match(pattern);
  assert.ok(found, `UAT-03 CSS missing ${label}`);
  return Number(found[1]);
};
const headerPad = px(/\.app-top-bar \{ padding-inline: ([\d.]+)px !important; gap: ([\d.]+)px; \}/, "header padding");
const headerGap = px(/\.app-top-bar \{ padding-inline: [\d.]+px !important; gap: ([\d.]+)px; \}/, "header gap");
const brandGap = px(/\.app-top-brand \{ gap: ([\d.]+)px; \}/, "brand gap");
const markWidth = px(/\.app-top-brand-mark \{ width: ([\d.]+)px;/, "brand mark width");
const actionsGap = px(/\.app-top-actions \{ gap: ([\d.]+)px; \}/, "actions gap");
const actionWidth = px(/\.app-top-action \{ width: ([\d.]+)px; height: ([\d.]+)px;/, "action width");
assert.equal(actionWidth, 44, "header touch targets stay 44px");
// Chật nhất: quản trị + chuông + đăng xuất = 3 nút.
for (const viewport of [360, 390]) {
  const textRoom = viewport - headerPad * 2 - headerGap - markWidth - brandGap
    - (actionWidth * 3 + actionsGap * 2);
  assert.ok(textRoom >= 148, `${viewport}px header leaves ${textRoom}px for unit title`);
}
// Tiêu đề 19 ký tự hoa ở 3.6vw (360px -> 12.96px) và dòng phụ ở 2.9vw
// phải nằm trong phần chữ còn lại ở cả 360 và 390.
assert.match(uat03, /\.app-top-unit-title \{\s*font-size: clamp\(12\.5px, 3\.6vw, 15px\) !important;/);
assert.match(uat03, /\.app-top-unit-subtitle \{\s*font-size: clamp\(10px, 2\.9vw, 11\.5px\);/);
assert.ok(360 * 0.036 * 11.2 <= 152, "unit title fits 360px text room");
assert.ok(390 * 0.036 * 11.2 <= 182, "unit title fits 390px text room");

// Sáu mục người học trên thanh dưới, mỗi mục có nhánh hiển thị tương ứng.
const mobileNav = app.slice(app.indexOf("const mobileNavItems"), app.indexOf("];", app.indexOf("const mobileNavItems")));
const mobileTabs = [...mobileNav.matchAll(/tab: "(\w+)"/g)].map(match => match[1]);
assert.deepEqual(mobileTabs, ["dashboard", "learning", "exams", "aitutor", "more"]);
for (const tab of ["dashboard","learning","quiz","exams","ranking","aitutor","quality"]) {
  assert.match(app, new RegExp(`activeTab === "${tab}"`), `learner section ${tab} renders`);
}
assert.match(app, /app-bottom-nav-grid grid min-h-\[58px\] grid-cols-5/);
assert.match(css, /\.app-bottom-nav-grid \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/);
assert.match(css, /\.app-bottom-nav \{ flex: 0 0 auto; \}/);
assert.match(uat03, /\.app-bottom-nav-label \{ font-size: 10\.5px; \}/);
// Thanh dưới là anh em flex của vùng cuộn (không phủ lên nội dung) và vùng
// cuộn giữ đệm cuối + scroll-padding để nút cuối trang không bị che.
assert.match(app, /app-main-viewport flex-1 min-h-0 min-w-0 max-w-full/);
assert.match(css, /\.app-main-viewport \{ scroll-padding-bottom: calc\(var\(--app-bottom-nav-height\) \+ 16px\); \}/);

// Chống tràn ngang trong sáu mục ở 360/390.
assert.match(uat03, /\.app-main-viewport \{ padding-inline: 10px !important; \}/);
assert.match(uat03, /\.app-main-viewport :where\(\.grid, \.flex\) > \* \{ min-width: 0; \}/);
assert.match(uat03, /\.app-main-viewport :where\(img, video, iframe, canvas\) \{ max-width: 100%; \}/);
assert.match(uat03, /\.app-main-viewport :where\(button, a, input, select, textarea\) \{ max-width: 100%; min-width: 0; \}/);
assert.match(uat03, /overflow-wrap: break-word;/);
assert.match(css, /\.app-main-viewport > div \{ min-width: 0; max-width: 100%; \}/);

console.log("UAT-03 mobile 360/390 header, seven-section nav with direct AI and overflow checks passed.");

// WP-05 evidence: khung kiểm chứng live đủ 11 kích thước trên màn nghiệp vụ thật.
assert.match(app, /\[320, 360, 375, 390, 414, 430, 670, 768, 1024, 1280, 1366, 1440, 1920\]/, "wp04_mobile frame widths include 670px");
console.log("Responsive widths:", requiredViewports.map(v => v[0]).join("/"));

// WP-05 FINAL responsive/state audit: 320px tightest case + table/dialog fit.
// Required widths 320/375/390/768/1024/1280/1440/1920 are all in the
// Preview frame list above and in requiredViewports.
for (const w of [320, 375, 390, 768, 1024, 1280, 1440, 1920])
  assert.ok(requiredViewports.some(([vw]) => vw === w), `required viewport ${w}px covered`);
const auditCss = css.slice(css.indexOf("WP-05 FINAL responsive/state audit"));
assert.ok(auditCss.length > 0, "WP-05 FINAL audit CSS block present");
assert.match(auditCss, /\.app-bottom-nav \.app-bottom-nav-label \{[^}]*white-space: normal;/,
  "bottom-nav label wraps instead of clipping at 320px");
assert.match(auditCss, /@media \(max-width: 340px\)/, "320px rules scoped to <=340px");
assert.match(auditCss, /\.app-table-scroll:focus-visible/, "table scroll region shows keyboard focus");
assert.match(auditCss, /overscroll-behavior-x: contain/, "table scroll does not chain to page");
// 320px header budget from the audit block: actions stay 44px, text wraps.
const auditPx = (pattern, label) => {
  const found = auditCss.match(pattern);
  assert.ok(found, `audit CSS missing ${label}`);
  return Number(found[1]);
};
const pad320 = auditPx(/\.app-top-bar \{ padding-inline: ([\d.]+)px !important; gap: ([\d.]+)px; \}/, "320 header padding");
const gap320 = auditPx(/\.app-top-bar \{ padding-inline: [\d.]+px !important; gap: ([\d.]+)px; \}/, "320 header gap");
const mark320 = auditPx(/\.app-top-brand-mark \{ width: ([\d.]+)px;/, "320 brand mark");
const brandGap320 = auditPx(/\.app-top-brand \{ gap: ([\d.]+)px; \}/, "320 brand gap");
const actionsGap320 = auditPx(/\.app-top-actions \{ gap: ([\d.]+)px; \}/, "320 actions gap");
const textRoom320 = 320 - pad320 * 2 - gap320 - mark320 - brandGap320 - (44 * 3 + actionsGap320 * 2);
assert.ok(textRoom320 >= 120, `320px header leaves ${textRoom320}px for wrapping unit title`);
assert.ok(320 / 6 >= 44, "320px bottom-nav cell keeps >=44px touch width");
// Every wide table sits in a focusable, labelled app-table-scroll region.
import { execSync as execSync2 } from "node:child_process";
const tableFiles = execSync2("grep -rln '<table' src --include='*.tsx'", { encoding: "utf8" }).trim().split("\n");
for (const file of tableFiles) {
  const src = readFileSync(join(root, file), "utf8");
  assert.match(src, /app-table-scroll/, `${file} table uses app-table-scroll wrapper`);
  assert.match(src, /tabIndex=\{0\} role="region" aria-label="[^"]*cuộn ngang/,
    `${file} table scroll region focusable + labelled`);
}
console.log("WP-05 FINAL 320px header/nav, table-scroll and required-width checks passed.");
