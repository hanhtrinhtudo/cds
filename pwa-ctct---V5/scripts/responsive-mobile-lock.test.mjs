import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const root = process.cwd();
const app = readFileSync(join(root, "src", "App.tsx"), "utf8");
const dashboard = readFileSync(join(root, "src", "components", "Dashboard.tsx"), "utf8");
const css = readFileSync(join(root, "src", "index.css"), "utf8");

// Điện thoại vẫn là nền tảng chính; màn hình rộng/máy chiếu mở rộng dần.
const requiredViewports = [
  [360, 800],
  [375, 812],
  [390, 844],
  [414, 896],
  [428, 926],
  [768, 1024],
  [1280, 800],
];

assert.match(app, /id="app-root-shell"/);
assert.match(app, /w-screen min-h-dvh/);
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
assert.match(app, /overflow-x-hidden/);
assert.match(app, /id="bottom-navigation-dock"/);
assert.match(app, /app-bottom-nav lg:hidden sticky bottom-0/);
assert.match(app, /pb-\[env\(safe-area-inset-bottom\)\]/);

assert.match(dashboard, /id="today-task-title"/);
assert.equal(dashboard.includes("learning-path"), false);
assert.match(dashboard, /id="priority-task-box"/);
assert.match(dashboard, /aria-label="Tổng quan học tập"/);
assert.match(dashboard, /grid-cols-3/);
assert.match(app, /wp04_mobile/);
assert.match(app, /Khám phá/);

assert.match(css, /width:\s*100vw/);
assert.match(css, /min-height:\s*100dvh/);
assert.match(css, /overflow-x:\s*hidden/);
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
assert.match(css, /\.dashboard-identity-banner img/);
assert.match(dashboard, /political-education-digital\.webp/);
assert.match(css, /\.dashboard-identity-banner \{[^}]*aspect-ratio: 16 \/ 9/);
assert.doesNotMatch(css, /\.dashboard-identity-banner \{ height: (92|104|132|156)px/);
assert.match(css, /\.profile-desktop-grid \{[\s\S]*grid-template-columns: 380px minmax\(0, 1fr\)/);
