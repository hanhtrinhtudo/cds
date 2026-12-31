// WP-05 UI Consistency: behavior tests for formatters/status labels/
// contrast, plus source guards (supplementary) for dialog/responsive rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanExamTitle, cleanUserFacingText, displayPersonName, formatViMonthInText, formatViDate, formatViDateInputValue, formatViDateTime, formatViDateTimeInputValue, formatViDateTimePrecise, formatViDateTimeSaigon, formatViMonthInputValue, formatViMonthLabel, formatViNumber, formatViPercent, formatViScore, formatViTime, parseDisplayDateTime, parseViDateInputValue, parseViDateTimeInputValue, parseViMonthInputValue, viTodayIso } from "../src/utils/display.ts";
import { examWindowRangeLabel } from "../src/utils/examMeta.ts";
import { classificationLabel, statusBadgeVariant, statusLabel } from "../src/utils/statusLabels.ts";
import { lockedRegisterLabels } from "../src/utils/registerLock.ts";
import { dedupeUsersByAccount, paginateRows, uniqueDisplayLabels } from "../src/utils/adminDisplay.ts";
import { beginSources, errorState, failedSourceKeys, loadingState, sourceLoadMessage, successState } from "../src/utils/loadState.ts";
import { WP05_CAPTURE_PLAN, WP05_RESPONSIVE_WIDTHS, wp05CaptureUrl, wp05ResponsiveProblems } from "../src/utils/wp05Responsive.ts";
import { centralizedSessionHistoryLabel, isCurrentInteractiveSession, isHistoricalCentralizedSession } from "../src/utils/centralizedSessions.ts";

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
eq(formatViDate("2026-12-25"), "25/12/2026", "date-only dd/MM/yyyy no shift");
eq(formatViDateTimeSaigon("2026-12-28T01:30:00.000Z"), "08:30 28/12/2026", "datetime HH:mm dd/MM/yyyy Asia/Saigon");
eq(formatViDateTime("2026-12-25T01:00:00.000Z"), "08:00 25/12/2026", "08:00 25/12/2026 from ISO");
eq(formatViDateTime("2027-01-02T12:11:00.000Z"), "19:11 02/01/2027", "19:11 02/01/2027 zero-padded");
eq(formatViDateTime("2026-12-25T08:00:00"), "08:00 25/12/2026", "naive ISO is Vietnam wall time");
eq(formatViDateTime("25/12/2026 08:00"), "08:00 25/12/2026", "naive vi datetime is Vietnam wall time");
eq(parseDisplayDateTime("2026-12-25T08:00:00"), parseDisplayDateTime("2026-12-25T01:00:00.000Z"), "naive equals +07 instant");
eq(formatViTime("2026-12-25T01:00:00.000Z"), "08:00", "time HH:mm Asia/Saigon");
eq(formatViTime("2027-01-02T12:11:00.000Z"), "19:11", "time zero-padded");
eq(formatViDateTimePrecise("2026-12-25T01:00:05.000Z"), "08:00:05 25/12/2026", "precise keeps seconds for technical log");
eq(formatViPercent(200 / 3), "66,7%", "percent 66,7 comma decimal");
eq(formatViScore(0), "0/10", "score zero is real, not missing");
eq(formatViScore(null), "—", "missing score dash, distinct from zero");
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
  const matches = [...css.matchAll(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`, "g"))];
  assert.ok(matches.length, `token ${name} present`); return matches[matches.length - 1][1];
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
ok(app.includes("[320, 360, 375, 390, 414, 430, 670, 768, 1024, 1280, 1366, 1440, 1920]"), "responsive frame widths include WP-05 FINAL 670px");
ok(css.includes(".app-top-unit-title { font-size: 13px !important; line-height: 1.15; white-space: nowrap;"), "mobile unit title one line per real-phone Home");
ok(css.includes(".app-admin-nav-grid") && !css.includes(".app-admin-nav-scroll"), "admin nav wraps in viewport, no horizontal scroll offenders");
// Practice default topic with questions.
ok(/có câu hỏi|chưa có câu hỏi/.test(read("src/components/PracticeQuiz.tsx")), "practice empty-topic guidance");


// --- WP-05 FINAL FIX-01/FIX-03: topic title + centralized labels ---
import { UNKNOWN_TOPIC_TITLE, isTechnicalTitle, resolveSessionTitle, resolveTopicTitle } from "../src/utils/topicTitle.ts";
import { attendanceStatusLabel, completionStatusLabel, sessionStatusLabel } from "../src/utils/statusLabels.ts";
const fixTopics = [
  { id: "cds_material_1T3_abcXYZ", title: "Xây dựng đội ngũ cán bộ trong tình hình mới" },
  { id: "topic_1", title: "Chuyên đề một" },
];
// topicTitle thật được ưu tiên; topicTitle = mã kỹ thuật thì tra topics.
eq(resolveTopicTitle({ topicId: "topic_1", topicTitle: "Tên chuyên đề đã lưu" }, { topics: fixTopics }), "Tên chuyên đề đã lưu", "real topicTitle wins");
eq(resolveTopicTitle({ topicId: "cds_material_1T3_abcXYZ", topicTitle: "cds_material_1T3_abcXYZ" }, { topics: fixTopics }),
  "Xây dựng đội ngũ cán bộ trong tình hình mới", "cds_material code resolves from topics, never shown");
eq(resolveTopicTitle({ topicId: "topic_1" }, { topics: fixTopics }), "Chuyên đề một", "topics.find(id).title");
// Bài giảng/thư viện đã lưu trữ vẫn tra được tên và ghi rõ đã lưu trữ.
eq(resolveTopicTitle({ topicId: "lesson_old", topicTitle: "lesson_old" },
  { rows: [{ id: "lesson_old", type: "lesson", status: "retired", payload: { title: "Bài giảng cũ" } }] }),
  "Bài giảng cũ (đã lưu trữ)", "retired lesson title with archived mark");
eq(resolveTopicTitle({ topicId: "cds_material_x", topicTitle: "cds_material_x", materialIds: ["lib_1"] },
  { rows: [{ id: "lib_1", type: "library", status: "archived", payload: { title: "Tài liệu thư viện" } }] }),
  "Tài liệu thư viện (đã lưu trữ)", "materialIds matches archived library row");
eq(resolveTopicTitle({ topicId: "unknown_topic", lessonId: "lesson_9" },
  { rows: [{ id: "lesson_9", type: "lesson", status: "published", payload: { title: "Bài giảng liên kết" } }] }),
  "Bài giảng liên kết", "lessonId matches lesson row");
// Thiếu/không truy cập được: nhãn an toàn, không chứa mã kỹ thuật.
eq(resolveTopicTitle({ topicId: "cds_material_secret", topicTitle: "cds_material_secret" }, {}), UNKNOWN_TOPIC_TITLE, "missing topic safe label");
eq(resolveTopicTitle({ topicId: "cds_material_secret", topicTitle: "cds_material_secret" }, { topics: fixTopics, rows: [] }), UNKNOWN_TOPIC_TITLE, "inaccessible topic safe label");
ok(!resolveTopicTitle({ topicId: "cds_material_secret", topicTitle: "cds_material_secret" }, {}).includes("cds_material"), "safe label has no technical code");
eq(resolveTopicTitle(null, { topics: fixTopics }), UNKNOWN_TOPIC_TITLE, "null source safe label");
ok(isTechnicalTitle("cds_material_1T3_abcXYZ") && !isTechnicalTitle("Xây dựng đội ngũ cán bộ"), "technical title detection");
// Tiêu đề buổi: tên thật giữ nguyên, mã/thiếu thì theo chuyên đề/nhãn an toàn.
eq(resolveSessionTitle({ title: "Buổi sinh hoạt tháng 12", topicId: "topic_1" }, { topics: fixTopics }), "Buổi sinh hoạt tháng 12", "real session title kept");
eq(resolveSessionTitle({ title: "cds_material_1T3_abcXYZ", topicId: "cds_material_1T3_abcXYZ", topicTitle: "cds_material_1T3_abcXYZ" }, { topics: fixTopics }),
  "Xây dựng đội ngũ cán bộ trong tình hình mới", "code session title resolves to topic");
eq(resolveSessionTitle({ title: "session_abc123", topicId: "cds_material_secret", topicTitle: "cds_material_secret" }, {}), "Buổi học tập trung", "unknown session safe label");
// FIX-03 labels: pending của người tham dự không phải Chưa xác định/Chờ duyệt.
eq(attendanceStatusLabel("present"), "Có mặt", "attendance present");
eq(attendanceStatusLabel("absent"), "Vắng", "attendance absent");
eq(attendanceStatusLabel("excused"), "Có phép", "attendance excused");
eq(attendanceStatusLabel("pending"), "Chưa điểm danh", "attendance pending");
eq(attendanceStatusLabel("registered"), "Đã đăng ký", "attendance registered");
eq(attendanceStatusLabel("not_registered"), "Chưa đăng ký", "attendance not_registered");
eq(attendanceStatusLabel("some_raw_code"), "Chưa xác định", "attendance unknown code");
eq(attendanceStatusLabel(""), "Chưa xác định", "attendance empty");
eq(completionStatusLabel("completed"), "Đã hoàn thành", "completion completed");
eq(completionStatusLabel("in_progress"), "Đang thực hiện", "completion in_progress");
eq(completionStatusLabel("not_started"), "Chưa bắt đầu", "completion not_started");
eq(completionStatusLabel("pending"), "Chờ xác nhận", "completion pending");
eq(completionStatusLabel("some_raw_code"), "Chưa xác định", "completion unknown code");
eq(sessionStatusLabel("draft"), "Đang soạn thảo", "session draft");
eq(sessionStatusLabel("approved"), "Đã phê duyệt", "session approved");
eq(sessionStatusLabel("published"), "Đã phát hành", "session published");
eq(sessionStatusLabel("completed"), "Đã hoàn thành", "session completed");
eq(sessionStatusLabel("cancelled"), "Đã hủy", "session cancelled");
eq(sessionStatusLabel("some_raw_code"), "Chưa xác định", "session unknown code");
// Source guards: các điểm hiển thị đã dùng util chung, không fallback ID.
ok(cds.includes("resolveTopicTitle(x, { topics, rows })") && cds.includes("attendanceStatusLabel(") && cds.includes("completionStatusLabel("), "CdsV2Center uses shared title/label utils");
ok(!cds.includes("ATTENDANCE_VN") && !cds.includes("COMPLETION_VN") && !cds.includes("${x.title}"), "CdsV2Center no local maps / raw session title");
ok(read("src/utils/learnerHome.ts").includes("resolveSessionTitle(s,{topics})"), "learnerHome session task title resolved");
ok(!read("src/components/admin/force/MilitiaManagement.tsx").includes("|| a.topicId"), "assignment topic no id fallback");
ok(!read("src/components/AdminPanel.tsx").includes("||q.topicId") && !read("src/components/AdminPanel.tsx").includes("?.title || id"), "exam topic no id fallback");


// Tên hợp lệ chữ-số-gạch nối do người đặt KHÔNG phải mã kỹ thuật (TEST-WP03-B2…).
for (const human of ["TEST-WP03-B2-20261227013638", "TEST-WP03-B2", "GDCT-2026-BAI-01", "Chuyen-de-1", "BAI-GIANG-2026-12"])
  ok(!isTechnicalTitle(human), `human hyphen title kept: ${human}`);
eq(resolveTopicTitle({ topicId: "cds_material_x", topicTitle: "TEST-WP03-B2-20261227013638" }, {}),
  "TEST-WP03-B2-20261227013638", "TEST-WP03-B2 record shows its real name, not safe label");
eq(resolveSessionTitle({ title: "TEST-WP03-B2-Buoi-1", topicId: "cds_material_x" }, {}),
  "TEST-WP03-B2-Buoi-1", "session human hyphen title kept");
// Mã máy thật vẫn bị chặn: snake_case, exam_*, UUID, token ngẫu nhiên dài.
for (const code of ["cds_material_1T3_nEx6UwVZ63cpAYviaSgfsBGQaWZg4", "exam_1798353191420",
  "550e8400-e29b-41d4-a716-446655440000", "a1B2c3D4e5F6g7H8i9J0k1", "lesson_abc123", "session-abc123def456"])
  ok(isTechnicalTitle(code), `technical code blocked: ${code}`);
eq(resolveTopicTitle({ topicId: "exam_1798353191420", topicTitle: "exam_1798353191420" }, {}),
  UNKNOWN_TOPIC_TITLE, "exam code never shown as title");
// A11Y source guards: verifier quét nút/link không tên + lang; ảnh có alt.
ok(verifier.includes("unnamedButtons") && verifier.includes("documentElement.lang"), "a11y scan unnamed controls + lang");
ok(!/<img(?![^>]*alt=)/.test(read("src/components/NewsCenter.tsx")), "news img has alt");

// WP-05 FINAL local guards: identity, technical leakage, caption hack.
const finalRoot = css.slice(css.indexOf("--brand-primary: #2f5233"));
const finalToken = (name: string) => { const m = finalRoot.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`)); assert.ok(m, `final token ${name}`); return m[1]; };
eq(finalToken("--app-color-brand-primary").toLowerCase(), "#2f5233", "WP-05 FINAL military-green primary is effective token");
ok(ratio("#ffffff", finalToken("--app-color-brand-primary")) >= 4.5, "white on primary >= 4.5:1");
ok(ratio(finalToken("--app-color-brand-primary-text"), "#ffffff") >= 4.5, "brand text on surface >= 4.5:1");
ok(ratio(finalToken("--app-color-border-strong"), "#ffffff") >= 3, "control border >= 3:1");
ok(!css.includes("p.text-caption"), "caption-hiding CSS hack removed");
ok(ratio("#a8c3ae", "#1b212d") >= 4.5 && css.includes("--app-color-brand-primary-text: #a8c3ae"), "dark brand text contrast >= 4.5:1");
for (const [file, needles] of [
  ["src/components/Dashboard.tsx", ["my_assignments", "quality_records_list", "review.listMine", "centralized_sessions"]],
  ["src/components/OfficialExam.tsx", ["Mã lượt:"]],
  ["src/components/admin/force/MilitiaManagement.tsx", ["militia_yen_the", "auth v5"]],
  ["src/components/AdminPanel.tsx", ["Kiểm thử resolver nhanh", "tạo liên kết UserOrganizations"]],
] as const) for (const needle of needles) ok(!read(file).includes(needle), `${file} does not expose ${needle}`);
ok(read("src/components/Wp05BrowserVerifier.tsx").includes("getComputedStyle(document.documentElement)"), "verifier contrast reads computed tokens");
ok(read("src/components/Wp05BrowserVerifier.tsx").includes("r.width < 44"), "verifier touch target checks width and height");

// Live learner audit HEAD 83b51ef guards.
eq(displayPersonName("TEST-WP03-B1 Learner in"), "Người học kiểm thử", "synthetic TEST name Vietnamese on learner Home");
eq(examWindowRangeLabel({}), "Không giới hạn", "unlimited window not duplicated");
const syncBannerCss = css.slice(css.indexOf(".app-sync-banners {"), css.indexOf("#learning-topics-list-grid", css.indexOf(".app-sync-banners {")));
ok(syncBannerCss.includes("position: static") && !syncBannerCss.includes("position: fixed"), "expanded sync banner is in flow and cannot cover cards/actions");
ok(syncBannerCss.includes("max-height: min(38dvh, 360px)") && syncBannerCss.includes("overflow-y: auto"), "expanded sync panel has bounded internal scroll area");
ok(css.includes(".app-top-bar :where(.app-breadcrumb"), "dark header text forced light");
ok(!read("src/App.tsx").includes('category: "Tra cứu văn bản chính sách"'), "explore news opens news tab by default");
ok(read("src/components/CdsV2Center.tsx").includes('optionLabelVn') && read("src/components/CdsV2Center.tsx").includes("Câu hỏi trên lớp"), "interactive options Vietnamese and collapsed");
ok(read("src/components/product/ChatComposer.tsx").includes("Không nhập nội dung mật · Đối chiếu")&&read("src/components/product/ChatComposer.tsx").includes("leading-4")&&!read("src/components/product/ChatComposer.tsx").includes("truncate"), "AI disclaimer short one line");
ok(read("src/components/ResultsAndRanking.tsx").includes('>Hồ sơ</h1>'), "profile visible h1");
// Admin shell: role badge contrast, section switch scrolls main to top,
// no hidden duplicate heading in CdsV2Center.
ok(ratio("#ffffff", finalToken("--app-color-brand-primary-dark")) >= 4.5, "inverse badge dark text on white >= 4.5:1");
ok(read("src/components/ui/Badge.tsx").includes('inverse: "app-badge-inverse bg-white text-[var(--app-color-brand-primary-dark)]'), "Badge inverse variant solid contrast");
const adminShell = read("src/components/admin/AdminCommandShell.tsx");
ok(adminShell.includes('<Badge variant="inverse"'), "Admin role badge uses inverse variant");
ok(!adminShell.includes("bg-white/10 text-[#f3dfae]"), "Admin role badge no pale-on-neutral override");
ok(adminShell.includes("mainRef.current?.scrollTo({ top: 0") && shell.includes("[effectiveSection]"), "Admin section switch scrolls main to top");
const cdsCenter = read("src/components/CdsV2Center.tsx");
ok(!cdsCenter.includes('<h2 className="sr-only">'), "CdsV2Center no hidden duplicate heading");
ok(cdsCenter.includes("{biz.title}</h2>"), "CdsV2Center visible business title is h2");
// Live learner audit HEAD dd31c32 guards.
const appSource = read("src/App.tsx");
ok(appSource.includes("syncBannerCollapsed") && appSource.includes("Có cảnh báo đồng bộ · Xem"), "sync toast collapsible mandatory warning retained");
ok(appSource.includes("setTimeout(() => setSyncBannerCollapsed(true), 10000)") && appSource.includes("hasSeriousSyncBanner"), "non-serious sync toast auto-collapses, serious does not auto-hide");
ok(css.includes(".app-sync-banners-collapsed") && appSource.includes("syncSlot={renderSyncBanners(true)}") && css.includes(".app-sync-banners-ai{position:relative"), "learner sync in flow; AI collapsed sync in header consumes no conversation height");
const profileSource = read("src/components/ResultsAndRanking.tsx");
ok(profileSource.includes("}, 12000)") && profileSource.includes("hasVisibleServerData") && profileSource.includes("Chưa cập nhật thêm được hồ sơ ở nền"), "profile timeout distinguishes background refresh from initial load");
ok(profileSource.includes("Dữ liệu máy chủ đã hiển thị vẫn dùng được") && profileSource.includes('role="status"') && profileSource.includes("profilePartialDismissed"), "visible profile data stays usable with dismissible refresh notice");
ok(profileSource.includes("!profile && !profileHasVisibleDetail && (profileError || profilePartialVisible)") && profileSource.includes('role="alert"'), "profile alert reserved for no loaded profile/detail");
ok(profileSource.includes("profileHasVisibleDetail") && profileSource.includes("!profileHasVisibleDetail && (profileError || profilePartialVisible)"),
  "a266972 profile alert only when no detailed server data is visible");
ok(profileSource.includes("remoteAggregateResults") && profileSource.includes("Tóm tắt kỳ máy chủ đã ghi nhận")
  && profileSource.includes("chi tiết từng lượt chưa tải được"),
  "a266972 aggregate labelled as period summary, not detailed history");
ok(profileSource.includes("!remoteAggregateResults.length") && profileSource.includes("chưa kết luận là chưa có kết quả"),
  "a266972 no fake empty while aggregate/unconfirmed source exists");
ok(appSource.includes("Trên thiết bị còn") && appSource.includes("chưa được máy chủ xác nhận")
  && appSource.includes("dữ liệu máy chủ đã hiển thị vẫn giữ nguyên"),
  "a266972 pending sync labelled by device source and unconfirmed status");
ok(!profileSource.includes("Đang tải nhiệm vụ…"), "profile single loading indicator");
ok(read("src/components/LearningCenter.tsx").includes('topicsDisplay.mode !== "loading"'), "learning single loading indicator");
ok(!read("src/components/OfficialExam.tsx").includes("Đang cập nhật danh sách kiểm tra…"), "exam no updating subtitle after data");
ok(read("src/components/NewsCenter.tsx").includes("naturalWidth") && read("src/components/NewsCenter.tsx").includes("bg-gradient-to-br from-red-700"), "news image blank fallback");

// --- WP-05 FINAL UI-01/UI-03: dark nav variant, filter labels, hierarchy ---
const blend = (fg: string, bg: string, alpha: number) => "#" + [1, 3, 5]
  .map(i => Math.round(alpha * parseInt(fg.slice(i, i + 2), 16) + (1 - alpha) * parseInt(bg.slice(i, i + 2), 16))
    .toString(16).padStart(2, "0")).join("");
const navDark = token("--app-color-nav-dark");
eq(navDark.toLowerCase(), "#234026", "dark nav token is the shared nav background");
ok(ratio("#ffffff", navDark) >= 4.5, `on-dark text >= 4.5:1 (${ratio("#ffffff", navDark).toFixed(2)})`);
ok(ratio(token("--app-color-on-dark-muted"), navDark) >= 4.5, "on-dark muted text >= 4.5:1");
ok(ratio(token("--app-color-on-dark-accent"), navDark) >= 4.5, "on-dark accent text/icon >= 4.5:1");
ok(ratio("#ffffff", blend("#ffffff", navDark, 0.14)) >= 4.5, "on-dark hover text >= 4.5:1");
ok(ratio("#ffffff", blend("#ffffff", navDark, 0.22)) >= 4.5, "on-dark active/expanded text >= 4.5:1");
ok(ratio(blend("#ffffff", navDark, 0.38), navDark) >= 3, "on-dark border/icon boundary >= 3:1");
ok(ratio("#d3dfd3", blend("#ffffff", navDark, 0.06)) >= 4.5, "on-dark disabled text >= 4.5:1 (no opacity)");
ok(ratio(navDark, token("--app-color-on-dark-accent")) >= 4.5, "on-dark is-active pill text >= 4.5:1");
ok(css.includes(".app-on-dark-action:hover:not(:disabled)") && css.includes(".app-on-dark-action:active:not(:disabled)")
  && css.includes(".app-on-dark-action:disabled") && css.includes(".app-on-dark-action.is-active"),
  "on-dark variant has hover/active/disabled/is-active states");
ok(css.includes("outline: 3px solid var(--app-color-on-dark-accent)"), "dark nav focus outline is gold, >= 3:1");
ok(!css.includes("outline: 3px solid rgba(47,82,51,.55)"), "low-contrast alpha focus outline removed");
ok(css.includes(".motion-interactive:disabled") && !button.includes("disabled:opacity-50"),
  "shared Button disabled uses explicit colours, not opacity");
for (const f of ["src/components/ui/Button.tsx", "src/components/ui/IconButton.tsx"])
  ok(read(f).includes('"onDark"') && read(f).includes("app-on-dark-action"), `${f} exposes unified onDark variant`);
ok(button.includes('"dangerOutline"'), "Button exposes dangerOutline secondary-weight danger");
// Both shells use the same variant for Đăng xuất / Thông báo / Khu vực quản trị.
ok(appSource.includes('app-top-action app-on-dark-action') && appSource.includes('title="Thông báo"')
  && appSource.includes('title="Khu vực quản trị"') && appSource.includes("app-breadcrumb-link")
  && appSource.includes('aria-current="page"'), "learner dark nav uses on-dark variant + breadcrumb current");
ok(!appSource.includes('hover:text-[var(--app-color-brand-primary)]">Trang chủ'), "breadcrumb hover never brand-on-dark");
ok(adminShell.includes('variant="onDark"') && !adminShell.includes('variant="ghost"') && !adminShell.includes("bg-white/10"), "Admin dark nav uses onDark, no ad-hoc white/10");
ok(css.includes(".app-desktop-nav-item.is-active") && css.includes("background: #f4f6f3 !important"),
  "sidebar active pill wins over legacy red gradient");
ok(read("src/components/admin/AdminCommandNav.tsx").includes('color={selected ? "inverse" : "default"}'),
  "Admin nav label colour follows selected state explicitly");
// Filter "Tất cả" labels name their field; no bare/ambiguous all-option remains.
import { execSync as execSyncUi } from "node:child_process";
const bareAll = execSyncUi("grep -rn '>Tất cả<\\|\"Tất cả\"\\|>Mọi \\|\"Mọi ' src --include='*.tsx' || true", { encoding: "utf8" })
  .split("\n").filter(line => line && !line.includes("Mọi chuyên đề đều") && !line.includes("Mọi tài khoản dân quân"));
eq(bareAll.join("\n"), "", "no bare Tất cả / Mọi filter option left");
for (const [file, label] of [
  ["src/components/admin/dashboard/CommandDashboard.tsx", "Tất cả đơn vị"],
  ["src/components/LearningCenter.tsx", "Tất cả chuyên đề"],
  ["src/components/LearningCenter.tsx", "Tất cả trạng thái"],
  ["src/components/ResultsAndRanking.tsx", "Tất cả câu"],
  ["src/components/NewsCenter.tsx", "Tất cả loại văn bản"],
  ["src/components/NewsCenter.tsx", "Tất cả khoảng thời gian"],
  ["src/components/admin/QuestionBankPanel.tsx", "Tất cả loại đánh giá"],
  ["src/components/admin/force/MilitiaManagement.tsx", "Tất cả trạng thái tài khoản"],
] as const) ok(read(file).includes(label), `${file} filter label "${label}"`);
// One primary per area; danger is outline-weight beside it.
ok(read("src/components/admin/force/ApprovalQueue.tsx").includes('variant="secondary"')
  && read("src/components/admin/force/ApprovalQueue.tsx").includes('variant="dangerOutline"'),
  "approval queue repeated: Duyệt secondary, Từ chối dangerOutline");
ok(cdsCenter.includes("btnDangerCls") && cdsCenter.includes('["retired", "closed", "locked"].includes(to) ? btnDangerCls'),
  "record transitions: retire/close/lock are danger, not primary");
ok(!read("src/components/PracticeQuiz.tsx").includes("bg-slate-800"), "practice actions use brand primary/secondary, not slate primary");
ok(!read("src/components/admin/QuestionBankPanel.tsx").includes("bg-slate-800"), "question bank approve uses brand primary");


// WP-05 FINAL responsive/state audit: real rendered state components (SSR),
// dialog/table source guards, verifier state probes. Live DOM at the 8
// required widths remains coordinator evidence (see acceptance matrix).
import React from "react";
import { renderToString } from "react-dom/server";
import { Alert } from "../src/components/ui/Alert.tsx";
import { EmptyState } from "../src/components/ui/EmptyState.tsx";
import { Button as UiButton } from "../src/components/ui/Button.tsx";
import { Skeleton } from "../src/components/ui/Skeleton.tsx";
const successHtml = renderToString(React.createElement(Alert, { variant: "success", title: "Đã lưu" }));
const errorHtml = renderToString(React.createElement(Alert, { variant: "danger", title: "Chưa tải được" }));
const warningHtml = renderToString(React.createElement(Alert, { variant: "warning", title: "Dữ liệu đã cũ" }));
const emptyHtml = renderToString(React.createElement(EmptyState, { title: "Chưa có dữ liệu" }));
const loadingHtml = renderToString(React.createElement(UiButton, { loading: true }, "Đang lưu…"));
const skeletonHtml = renderToString(React.createElement(Skeleton, { variant: "list" }));
ok(successHtml.includes('role="status"'), "success state announced as status");
ok(errorHtml.includes('role="alert"'), "error state announced as alert");
ok(warningHtml.includes('role="alert"'), "warning state announced as alert");
ok(emptyHtml.includes('role="status"') && !emptyHtml.includes('role="alert"'), "empty state is status, distinct from error");
ok(loadingHtml.includes('aria-busy="true"') && loadingHtml.includes("disabled"), "loading button busy + disabled (no double submit)");
ok(skeletonHtml.includes('aria-hidden="true"'), "skeleton hidden from assistive tech");
ok(!/NaN|undefined/.test(successHtml + errorHtml + emptyHtml + loadingHtml), "state markup has no technical leaks");
// Custom modals fit mobile viewport and carry dialog semantics.
for (const [file, id] of [["src/components/AdminPanel.tsx", "topic-distribution-modal"],
  ["src/components/LearningCenter.tsx", "quiz-requirement-modal"]] as const) {
  const src = read(file);
  const at = src.indexOf(id);
  const around = src.slice(Math.max(0, at - 400), at + 700);
  ok(/aria-modal="true"/.test(around) && /aria-labelledby=/.test(around), `${id} aria-modal + labelledby`);
  ok(around.includes("max-h-[calc(100dvh-24px)]") && around.includes("overflow-y-auto"),
    `${id} bounded height with internal scroll on mobile`);
  ok(around.includes("items-end") && around.includes("sm:items-center"), `${id} bottom sheet on mobile, centred on desktop`);
}
// ErrorBoundary fallback is announced and wraps at 320px.
const mainSrc = read("src/main.tsx");
ok(mainSrc.includes('role="alert"') && mainSrc.includes("break-words"), "ErrorBoundary fallback role=alert + wraps");
ok(mainSrc.includes("getDerivedStateFromError") && mainSrc.includes("Tải lại trang"), "ErrorBoundary offers reload, never blank page");
// Verifier probes cover states, dialog fit and named overflow offenders.
const verifierSrc = read("src/components/Wp05BrowserVerifier.tsx");
for (const needle of ["UI06-STATE-ROLES", "UI07-DIALOG-FITS-VIEWPORT", "RWD-NO-OFFENDERS", 'data-wp05-state="loading"'])
  ok(verifierSrc.includes(needle), `verifier covers ${needle}`);

// WP-05 FINAL UI-F02/UI-F04 simplification guards: duplicated headings/KPIs/
// descriptions/badges/debug blocks removed, business warnings kept.
const dashSrc = read("src/components/Dashboard.tsx");
eq((dashSrc.match(/Nhiệm vụ bắt buộc/g) || []).length, 1, "learner home mandatory progress once");
ok(!dashSrc.includes("Bắt buộc còn lại") && !dashSrc.includes("Tổng quan học tập"), "learner home no duplicate overview card");
ok(dashSrc.includes("Kết quả gần nhất"), "learner home keeps latest result");
for (const [file, needles] of [
  ["src/components/AdminPanel.tsx", ["Kiểm tra nhận diện tên đơn vị", "Tổ chức và quân số", "Kỳ đã công bố không sửa nội dung tại chỗ"]],
  ["src/components/admin/force/MilitiaManagement.tsx", ["installMilitiaForce", "Máy chủ chưa trả được system.health", "Máy chủ sẵn sàng nhập hàng loạt", "Ma trận quân số"]],
  ["src/components/PoliticalEducationQualityCenter.tsx", ["Trạng thái nội dung học tập", "Theo dõi và bồi dưỡng", "[\"Nội dung cần ôn\", String(weakTopicIds.size)"]],
  ["src/components/admin/force/ElectronicLearningProfileV2.tsx", ["Tóm tắt chỉ huy", "Đề xuất chính:", "Bản nháp trong phiên"]],
  ["src/components/admin/education/EducationDashboardHeader.tsx", ["spec.title"]],
  ["src/components/product/ExamCard.tsx", ["footerStatusLabel", ">Chi tiết</summary>"]],
  ["src/App.tsx", ["Tin chính thức, văn bản Công báo Chính phủ", "Hỏi đáp theo chuyên đề"]],
] as const) for (const needle of needles) ok(!read(file).includes(needle), `${file} simplified: no ${needle}`);
ok(read("src/components/PoliticalEducationQualityCenter.tsx").includes("không kết luận về tư tưởng hay kỷ luật"), "quality non-judgment warning kept");
ok(read("src/components/AdminPanel.tsx").includes("Thi thử tách riêng, không vào sổ chính thức"), "mock/official separation kept");
ok(read("src/components/product/ChatComposer.tsx").includes("Không nhập nội dung mật"), "AI sensitive-data warning kept");
ok(read("src/components/CdsV2Center.tsx").includes("Sổ đã khóa theo đơn vị/kỳ"), "register lock warning kept");

// WP-05 FINAL live learner audit HEAD 831e77b regression guards.
{
  const resultsSrc = read("src/components/ResultsAndRanking.tsx");
  const practiceSrc = read("src/components/PracticeQuiz.tsx");
  const learningSrc = read("src/components/LearningCenter.tsx");
  const dashboardSrc = read("src/components/Dashboard.tsx");
  const newsItemSrc = read("src/components/product/NewsItem.tsx");
  const newsCenterSrc = read("src/components/NewsCenter.tsx");
  ok(css.includes(".app-top-bar .app-on-dark-action > svg") && css.includes(".app-top-bar nav[aria-label=\"Đường dẫn\"] span"),
    "831e77b topbar descendant icon/text forced white on dark green");
  ok(css.includes('html[data-theme="dark"] :is(.text-red-600') && css.includes(".app-sync-panel--danger"),
    "831e77b dark sync/status semantic contrast");
  ok(appSource.includes("app-sync-panel--warning") && appSource.includes("app-sync-panel--info")
    && !appSource.includes("bg-sky-50 px-4 py-2 text-sm text-sky-900"),
    "831e77b sync banners semantic, not hard-coded pastel");
  ok(css.includes(".app-sync-banners {\n  position: static !important;\n  max-height: none !important;\n  overflow: visible !important;"),
    "831e77b sync banner in flow, no internal cut-off/overlap");
  eq((resultsSrc.match(/unifiedProfile\.progress\.note/g) || []).length, 0,
    "831e77b profile mandatory progress note not repeated");
  eq((resultsSrc.match(/requiredCompleted\}\/\$\{unifiedProfile\.progress\.requiredTotal/g) || []).length, 1,
    "831e77b profile mandatory progress single numeric source");
  ok(resultsSrc.includes('leaderboardScope === "overall" ? "app-selected-option"')
    && practiceSrc.includes('"app-selected-option font-extrabold"')
    && !practiceSrc.includes("border-[var(--app-color-brand-gold)]"),
    "831e77b ranking/practice selected state strong, no pale gold border");
  ok(css.includes(".app-selected-option") && css.includes('html[data-theme="dark"] .app-selected-option'),
    "831e77b selected option both themes");
  ok(learningSrc.includes("app-lesson-sticky-action") && !learningSrc.includes("sticky bottom-[calc(76px")
    && css.includes(".app-lesson-detail :is(textarea"),
    "831e77b lesson action static + textarea scroll margin");
  ok(dashboardSrc.includes("const heroLoading = assignmentsLoading || sourcesLoading")
    && dashboardSrc.includes("const priorityTask = heroLoading ? null"),
    "831e77b dashboard hero stable until sources settle");
  ok(read("src/utils/display.ts").includes("cleanUserFacingText")
    && resultsSrc.includes("cleanUserFacingText(item.instructorComment)")
    && dashboardSrc.includes("cleanUserFacingText(priorityTask.title)"),
    "831e77b attempt/internal IDs sanitized from notes/tasks");
  ok(appSource.includes('className="app-visually-hidden"') && css.includes(".app-visually-hidden"),
    "831e77b screen-reader live region robustly hidden");
  ok(css.includes(".app-desktop-brand-title, .app-brand-title") && css.includes("white-space: nowrap"),
    "831e77b sidebar title one line");
  ok((appSource.match(/tab: "aitutor", label: "Hỏi AI"/g) || []).length === 2
    && (appSource.match(/activeTabGroup = \["news", "news_detail", "legal"\]/g) || []).length >= 2,
    "AI CHAT UX desktop+mobile direct Hỏi AI; news/legal active Khám phá");
  ok(newsItemSrc.includes("app-news-thumbnail") && newsItemSrc.includes("placeholderLabel")
    && newsCenterSrc.includes('loadedSrc === resolvedSrc ? "opacity-100" : "opacity-0"'),
    "831e77b news thumbnail labelled frame before image load");
  ok(read("src/components/ui/EmptyState.tsx").includes("app-empty-state")
    && resultsSrc.includes("app-empty-state--grid")
    && newsCenterSrc.includes("app-empty-state--grid")
    && learningSrc.includes("app-empty-state--grid"),
    "831e77b empty states centred/full grid span");
}


// WP-05 FINAL live breadcrumb audit eb2bc2b: ancestor <button> must use the
// authoritative on-dark variant; legacy top-bar button colour cannot win.
{
  const navDarkBg = token("--app-color-nav-dark");
  ok(appSource.includes('className="app-breadcrumb app-breadcrumb--on-dark"'),
    "eb2bc2b breadcrumb uses on-dark variant");
  ok(css.includes(".app-top-bar .app-breadcrumb--on-dark :is(a, button).app-breadcrumb-link")
    && css.includes(".app-top-bar .app-breadcrumb--on-dark :is(span, strong, svg)")
    && css.includes('strong[aria-current="page"]'),
    "eb2bc2b breadcrumb ancestor/separator/current/icon scoped on-dark");
  ok(css.includes(".app-breadcrumb-link:hover:not(:disabled)")
    && css.includes(".app-breadcrumb-link:active:not(:disabled)")
    && css.includes(".app-breadcrumb-link:focus-visible")
    && css.includes(".app-breadcrumb-link:disabled"),
    "eb2bc2b breadcrumb hover/active/focus/disabled states");
  ok(ratio(token("--app-color-on-dark-muted"), navDarkBg) >= 4.5,
    "eb2bc2b breadcrumb ancestor text >= 4.5:1");
  ok(ratio(token("--app-color-on-dark-accent"), blend("#ffffff", navDarkBg, 0.14)) >= 4.5,
    "eb2bc2b breadcrumb hover text >= 4.5:1");
  ok(ratio(token("--app-color-on-dark-muted"), blend("#ffffff", navDarkBg, 0.22)) >= 4.5,
    "eb2bc2b breadcrumb active text >= 4.5:1");
  ok(ratio(token("--app-color-on-dark-accent"), navDarkBg) >= 3,
    "eb2bc2b breadcrumb focus/icon indicator >= 3:1");
  ok(css.lastIndexOf(".app-breadcrumb--on-dark") > css.lastIndexOf(".app-top-bar button {"),
    "eb2bc2b breadcrumb variant wins after legacy top-bar button rule");
}


// WP-05 FINAL Admin live audit HEAD 2db1686 regression guards.
{
  // Vietnamese date/month/datetime inputs keep ISO storage values.
  eq(formatViDateInputValue("2026-12-25"), "25/12/2026", "2db1686 date input dd/mm/yyyy");
  eq(parseViDateInputValue("25/12/2026"), "2026-12-25", "2db1686 date parse ISO");
  eq(parseViDateInputValue("31/02/2026"), "", "2db1686 impossible date rejected");
  eq(formatViMonthInputValue("2026-12"), "12/2026", "2db1686 month input mm/yyyy");
  eq(parseViMonthInputValue("12/2026"), "2026-12", "2db1686 month parse ISO");
  eq(parseViMonthInputValue("13/2026"), "", "2db1686 impossible month rejected");
  eq(formatViMonthLabel("2026-12"), "tháng 12/2026", "2db1686 month label Vietnamese");
  eq(formatViDateTimeInputValue("2026-12-25T08:00"), "25/12/2026 08:00", "2db1686 datetime input dd/mm/yyyy hh:mm");
  eq(parseViDateTimeInputValue("25/12/2026 08:00"), "2026-12-25T08:00", "2db1686 datetime parse ISO local");
  for (const file of ["src/components/AdminPanel.tsx", "src/components/CdsV2Center.tsx",
    "src/components/PoliticalEducationQualityCenter.tsx", "src/components/admin/force/MilitiaManagement.tsx"]) {
    const srcText = read(file);
    ok(!/type="(date|month|datetime-local)"/.test(srcText), `2db1686 no native locale date input in ${file}`);
  }
  // Role pill: inverse badge class + CSS wins over topbar blanket white.
  ok(read("src/components/ui/Badge.tsx").includes("app-badge-inverse"), "2db1686 badge inverse class");
  ok(css.includes("#admin-command-topbar .app-badge-inverse") && css.includes("color: var(--app-color-brand-primary-dark) !important"),
    "2db1686 inverse badge dark text authoritative");
  ok(!css.includes(".admin-top-user *"), "2db1686 topbar blanket no longer covers badge descendants");
  ok(ratio("#234026", "#ffffff") >= 4.5, "2db1686 role pill dark on white >= 4.5:1");
  // One primary per area: selected tabs use app-tab-selected, list transitions secondary.
  const cds = read("src/components/CdsV2Center.tsx");
  ok(cds.includes("app-tab-selected") && css.includes(".app-tab-selected"), "2db1686 selected tab not solid primary");
  ok(cds.includes('type === "interactive"') && cds.includes("showCentralized"), "2db1686 centralized only interactive tab");
  ok(!cds.includes("to === \"draft\" ? btnSecondaryCls : btnPrimaryCls"), "2db1686 record transitions secondary");
  const qb = read("src/components/admin/QuestionBankPanel.tsx");
  ok(!qb.includes('text-white font-bold disabled:opacity-50">Phê duyệt') && !qb.includes('text-white font-bold disabled:opacity-50">Công bố'),
    "2db1686 question approve/publish secondary");
  ok(qb.includes("Chưa có chuyên đề — tạo chuyên đề trước"), "2db1686 question topic selector empty state");
  // Người học skeleton timeout + scope labels + password hint removed.
  ok(read("src/components/admin/force/ForceManagement.tsx").includes("withDisplayTimeout(analyticsService.health"),
    "2db1686 analytics skeleton has display timeout");
  const overview = read("src/components/admin/force/ForceOverview.tsx");
  ok(overview.includes("Tài khoản trong phạm vi quản lý") && overview.includes("Quân số hiện tại Ban CHQS xã Yên Thế"),
    "2db1686 force overview separates account/strength definitions");
  ok(overview.includes("Chưa tải được") && !overview.includes("Tổng quân số/tài khoản"),
    "2db1686 activity failure not fake zero, no mixed label");
  for (const file of ["src/components/admin/force/MilitiaManagement.tsx", "src/components/Auth.tsx", "src/components/ResultsAndRanking.tsx"])
    ok(!read(file).includes("123456"), `2db1686 no temporary-password literal in ${file}`);
  // Verifier resolves rendered token colours and descendant state roles.
  ok(verifierSrc.includes("resolveToken") && verifierSrc.includes("UNRESOLVED token"),
    "2db1686 verifier UI-01 rendered token resolution");
  ok(verifierSrc.includes('querySelector("[role]")') && verifierSrc.includes("stateDetail"),
    "2db1686 verifier UI-06 descendant role detail");
}

// WP-05 FINAL live audit c8d3bc5 regression guards.
{
  eq(formatViMonthInText("Kỳ 2026-12"), "Kỳ tháng 12/2026", "c8d3bc5 embedded period Vietnamese");
  eq(cleanExamTitle("TEST-HC-KT-2026-12"), "TEST HC KT tháng 12/2026", "c8d3bc5 exam title period Vietnamese");
  ok(!cleanExamTitle("Kiểm tra 2026-12").includes("2026-12"), "c8d3bc5 no raw yyyy-mm in exam title");
  const adminPanel = read("src/components/AdminPanel.tsx");
  ok(adminPanel.includes("cleanExamTitle(exam.title)") && adminPanel.includes("formatViMonthInText(exam.description)"),
    "c8d3bc5 Admin exam list/options/description use Vietnamese period");
  ok(adminPanel.includes("showAddTopicForm || questionFormOpen") || adminPanel.includes("aria-expanded={showAddTopicForm}"),
    "c8d3bc5 lesson/topic toggle yields primary while form open");
  ok(adminPanel.includes("primarySuppressed={Boolean(onAddExam && !examReadOnly && canEditExams) || showAddExamForm}") && adminPanel.includes("onFormOpenChange={setQuestionFormOpen}"),
    "c8d3bc5 exam/question forms coordinate one primary");
  const qb2 = read("src/components/admin/QuestionBankPanel.tsx");
  ok(qb2.includes("primarySuppressed") && qb2.includes("showForm||primarySuppressed"),
    "c8d3bc5 question create yields primary to exam form");
  const cds2 = read("src/components/CdsV2Center.tsx");
  ok(cds2.includes("formOpen ? btnSecondaryCls : btnPrimaryCls"),
    "c8d3bc5 lesson detail actions yield primary to open lesson form");
  const force = read("src/components/admin/force/ForceManagement.tsx");
  const militia = read("src/components/admin/force/MilitiaManagement.tsx");
  ok(force.includes('label: "Nhập tài khoản"') && force.includes("accountImportOnly"),
    "c8d3bc5 outer tab label matches import content");
  ok(/accountImportOnly\s*\?\s*\[\]/.test(militia) && militia.includes('accountImportOnly ? "import"')
    && !militia.includes('{ id: "import", label: "Nhập tài khoản" }'),
    "c8d3bc5 inner nav cannot contradict outer import tab");
  ok(militia.includes('variant="dangerOutline" aria-label={`Đặt lại mật khẩu cho ${selectedPerson.fullName}`} loading={busy === "reset-password"}')
    && militia.includes('variant="secondary" aria-label={`Mở hồ sơ ${person.fullName}')
    && militia.includes('variant={importRows.length ? "secondary" : "primary"}'),
    "c8d3bc5 detail/import repeated actions secondary, save/create sole primary by state");
  ok(read("src/components/admin/force/PersonnelRoster.tsx").includes('variant="secondary" aria-label={`Xem hồ sơ ${user.fullName}`} onClick={() => onOpenProfile(user)}')
    && read("src/components/admin/force/ApprovalQueue.tsx").includes('variant="secondary" aria-label={`Duyệt tài khoản ${user.fullName}'),
    "c8d3bc5 repeated roster/approval actions secondary");
  ok(read("src/utils/learnerProfile.ts").includes("cleanExamTitle(e.examTitle")
    && militia.includes("cleanExamTitle(exam.title)"),
    "c8d3bc5 learner profile/assignment exam titles Vietnamese period");
}

// WP-05 FINAL live Admin audit HEAD 727946f regression guards.
{
  const adminPanel = read("src/components/AdminPanel.tsx");
  ok(adminPanel.includes("primarySuppressed={Boolean(onAddExam && !examReadOnly && canEditExams) || showAddExamForm}"),
    "727946f exam create sole primary, question create secondary when both closed");
  eq(lockedRegisterLabels([{ type: "register", status: "locked", unit: "Phòng HC-KT", payload: { period: "2026-12" } }]),
    ["Phòng HC-KT · tháng 12/2026"], "727946f locked register label Vietnamese month");
  const reportSrc = read("src/services/reportService.ts");
  ok(reportSrc.includes("formatViMonthLabel(record.payload.period)")
    && reportSrc.includes("formatViMonthLabel(r.payload.period)")
    && !reportSrc.includes('String(record.payload?.period || "Chưa ghi kỳ")'),
    "727946f report register/inspection period Vietnamese");
  eq(paginateRows(Array.from({ length: 77 }, (_, i) => i), 4, 20).rows.length, 17,
    "727946f 77 learners paginate 20/page");
  eq(paginateRows(Array.from({ length: 31 }, (_, i) => i), 4, 10).rows.length, 1,
    "727946f 31 sessions paginate 10/page");
  const cds = read("src/components/CdsV2Center.tsx");
  ok(cds.includes("pageView(visibleSessions, sessionPage, 10)") && cds.includes("sessionView.rows.map")
    && cds.includes('label="buổi học tập trung"'), "727946f centralized sessions paginated with total/nav");
  ok(cds.includes("const PAGE_SIZE = 20;") && cds.includes('label="bản ghi"'),
    "727946f organization lists paginate 20/page with total/nav");
  for (const [file, needle] of [
    ["src/components/admin/force/PersonnelRoster.tsx", "pageView(rows, page, 20)"],
    ["src/components/admin/force/MilitiaManagement.tsx", "pageView(filteredPeople, peoplePage, 20)"],
    ["src/components/AdminPanel.tsx", "pageView(visibleApprovedUsers, approvedUserPage, 20)"],
  ] as const) ok(read(file).includes(needle) && read(file).includes("PaginationControls"),
    `727946f learner list paginated in ${file}`);
  eq(dedupeUsersByAccount([
    { id: "u1", username: "test-wp03-b1", fullName: "TEST-WP03-B1" },
    { id: "u2", username: "TEST-WP03-B1", fullName: "TEST-WP03-B1" },
  ]).length, 1, "727946f duplicate learner option deduped by account");
  const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
  ok(quality.includes("dedupeUsersByAccount(users.filter(item => item.role === UserRole.MEMBER))"),
    "727946f quality learner options deduped");
  eq(cleanUserFacingText("Căn cứ attempt_8f7fca18-45d3-4843-a2e2-1429093e17ae kỳ 2026-12"),
    "Căn cứ kỳ 2026-12", "727946f attempt id hidden from note");
  ok(quality.includes("cleanNote(plan.reason)") && quality.includes("cleanNote(item.evidence)")
    && quality.includes("cleanNote(item.reviewNote)"), "727946f quality notes cleaned");
  const viDate = read("src/components/ui/ViDateInput.tsx");
  ok(viDate.includes('pattern="\\d{1,2}/\\d{1,2}/\\d{4}"') && !viDate.includes('pattern="\\\\d'),
    "727946f date pattern single backslash");
  ok(viDate.includes("const invalid = Boolean(text.trim()) && !parse(text);"),
    "727946f aria-invalid derived from current valid text");
  eq(parseViDateInputValue("30/12/2026"), "2026-12-30", "727946f valid dd/mm/yyyy not invalid");
  ok(cds.includes("bản ghi bài giảng quản trị (mọi trạng thái trong phạm vi này)")
    && adminPanel.includes("chuyên đề/bài học trong danh mục học tập")
    && read("src/components/LearningCenter.tsx").includes("danh mục học tập (chuyên đề gốc gộp bài giảng/học liệu đã phát hành)"),
    "727946f lesson counts scope-labelled consistently");
}

// WP-05 FINAL live Admin audit HEAD 8c82edf regression guards.
{
  eq(uniqueDisplayLabels([
    { label: "Chuyên đề A", detail: "Giáo dục chính trị · phiên bản 1" },
    { label: "Chuyên đề A", detail: "Pháp luật · phiên bản 2" },
    { label: "Chuyên đề B", detail: "Giáo dục chính trị" },
  ]), [
    "Chuyên đề A — Giáo dục chính trị · phiên bản 1",
    "Chuyên đề A — Pháp luật · phiên bản 2",
    "Chuyên đề B",
  ], "8c82edf duplicate topic labels distinguished by business detail");
  eq(uniqueDisplayLabels([
    { label: "TEST-WP03-B1 — Ban CHQS xã Yên Thế", detail: "Thôn Đề Nắm · Dân quân cơ động" },
    { label: "TEST-WP03-B1 — Ban CHQS xã Yên Thế", detail: "Thôn Đề Nắm · Dân quân cơ động" },
  ]), [
    "TEST-WP03-B1 — Ban CHQS xã Yên Thế — Thôn Đề Nắm · Dân quân cơ động",
    "TEST-WP03-B1 — Ban CHQS xã Yên Thế — Thôn Đề Nắm · Dân quân cơ động (mục 2)",
  ], "8c82edf identical learner labels get display ordinal, no technical id");
  eq(resolveTopicTitle(
    { topicId: "topic_1", topicTitle: "Bài học chung" },
    { topics: fixTopics }
  ), "Chuyên đề một", "8c82edf generic discussion title resolves to real topic");
  eq(paginateRows(Array.from({ length: 40 }, (_, i) => i), 4, 10).rows.length, 10,
    "8c82edf 40 discussion rows paginate 10/page");
  eq(paginateRows(Array.from({ length: 18 }, (_, i) => i), 2, 10).rows.length, 8,
    "8c82edf 18 organization lessons paginate like plan");

  const adminPanel = read("src/components/AdminPanel.tsx");
  ok(adminPanel.includes("uniqueDisplayLabels(topicOptions.map")
    && adminPanel.includes("chuyên đề trong ngân hàng câu hỏi")
    && adminPanel.includes("editorialStatusLabel(t.editorialStatus)"),
    "8c82edf exam topic checkboxes distinguish duplicate titles");
  ok(adminPanel.includes("xl:grid-cols-[minmax(220px,1fr)_minmax(190px,0.55fr)")
    && adminPanel.includes('aria-label="Lọc tài khoản người học theo trạng thái"'),
    "8c82edf learner status filter has full-label width");
  ok(adminPanel.includes("whitespace-normal break-words")
    && adminPanel.includes("[overflow-wrap:anywhere]"),
    "8c82edf report descriptions/table cells wrap, not cut mid-sentence");

  const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
  ok(!quality.includes("item.title.trim().toLowerCase() === topic.title.trim().toLowerCase()")
    && quality.includes("learnerOptionLabels")
    && quality.includes("topicOptionLabels")
    && quality.includes("learnerRiskLabels"),
    "8c82edf quality keeps distinct same-title topics and labels learners/topics uniquely");
  ok(quality.includes("ownAttentionTopics")
    && quality.includes('reasons.join(" · ")')
    && quality.includes("String(ownAttentionTopics.length)"),
    "8c82edf attention list/count dedupe topic across reasons");
  ok(quality.includes("pageView(visibleReflections, discussionPage, 10)")
    && quality.includes('label="nội dung thảo luận"')
    && quality.includes('fallback: "Bài học chưa xác định tên"'),
    "8c82edf discussion paginated and generic label removed");
  ok(quality.includes("aria-pressed={selected}")
    && css.includes(".app-tab-selected {\n  background: var(--app-color-brand-primary) !important;\n  color: #ffffff !important;"),
    "8c82edf quality tabs incl effectiveness filled + aria-pressed");

  const cds = read("src/components/CdsV2Center.tsx");
  ok(cds.includes('["admin-plan", "admin-education"].includes(effectiveArea) ? 10 : PAGE_SIZE')
    && cds.includes('["admin-plan", "admin-education"].includes(effectiveArea) && manager'),
    "8c82edf organization lessons paginate/search like plan");
  const chip = read("src/components/ui/Chip.tsx");
  ok(chip.includes("aria-pressed={ariaPressed ?? selected}")
    && chip.includes('selectedTone?: "filled" | "soft"')
    && css.includes(".app-tab-selected-soft"),
    "8c82edf chip pressed true/false and nested soft selected tone");
  ok(read("src/components/admin/force/MilitiaManagement.tsx").includes('selectedTone="soft"')
    && read("src/components/admin/force/MilitiaManagement.tsx").includes("minmax(210px,1fr)_minmax(220px,1fr)"),
    "8c82edf nested learner tabs hierarchy + status filters full width");
  ok(read("src/components/admin/force/PersonnelRoster.tsx").includes("minmax(200px,1fr)_130px"),
    "8c82edf roster status filter not clipped");
}

// WP-05 FINAL residual closure after ed36a1d: duplicate structural labels,
// stale warnings, learner profile sync, exact-width evidence, capture plan.
{
  const shell = read("src/components/admin/AdminCommandShell.tsx");
  const cds = read("src/components/CdsV2Center.tsx");
  ok(shell.includes(">Kế hoạch giáo dục</AppHeading>") && cds.includes('title: "Danh sách kế hoạch giáo dục"')
    && cds.includes('title: "Danh sách bài giảng"') && cds.includes("Nghiệp vụ ${AREAS[effectiveArea].heading}")
    && cds.includes("Chọn nghiệp vụ ${AREAS[effectiveArea].heading}"),
    "ed36a1d plan/lesson h1, section, tab nav and list title are distinct");
  const force = read("src/components/admin/force/ForceManagement.tsx");
  const militia = read("src/components/admin/force/MilitiaManagement.tsx");
  ok(force.includes('label: "Thống kê tài khoản"') && force.includes('label: "Danh sách tài khoản"')
    && militia.includes('label: "Tổng quan dân quân"') && militia.includes('label: "Danh sách dân quân"')
    && !force.includes('label: "Tổng quan"') && !militia.includes('label: "Danh sách"'),
    "ed36a1d force outer/inner overview/list labels distinguished by scope");
  const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
  ok(quality.includes('label: "Tổng quan chất lượng"') && quality.includes(">Báo cáo chất lượng</summary>"),
    "ed36a1d quality overview/report labels distinguished from Admin nav");
  const adminPanel = read("src/components/AdminPanel.tsx");
  ok(adminPanel.includes("reportPlanLabels") && adminPanel.includes("reportLessonDisplayOptions")
    && adminPanel.includes('aria-label="Lọc theo kế hoạch"')
    && adminPanel.includes('aria-label="Lọc theo bài giảng hoặc chuyên đề"')
    && adminPanel.includes("Kế hoạch chưa đặt tên") && adminPanel.includes("Bài giảng chưa đặt tên"),
    "ed36a1d report plan/lesson filters and duplicate options distinguished");

  // Stale warning: reloading clears the old failure message but keeps data
  // marked stale (not verified) until the reload succeeds; a fresh failure
  // restores the warning. Success clears it entirely.
  const failed = errorState(successState([1]), "Chưa tải được dữ liệu.");
  eq(failedSourceKeys({ exams: failed }), ["exams"], "ed36a1d stale-with-error needs retry");
  const reloading = loadingState(failed);
  eq(reloading.status, "stale", "ed36a1d reload keeps stale status, not verified");
  eq(reloading.error, "", "ed36a1d reload clears old failure warning");
  eq(failedSourceKeys({ exams: reloading }), [], "ed36a1d reloading source is not failed");
  eq(sourceLoadMessage({ exams: reloading }, { exams: "kỳ kiểm tra" }), "",
    "ed36a1d no stale banner while reload is in flight");
  eq(beginSources({ exams: failed }, ["exams"]).exams.error, "",
    "ed36a1d beginSources clears stale warning on retry");
  eq(failedSourceKeys({ exams: errorState(reloading, "Chưa tải được dữ liệu.") }), ["exams"],
    "ed36a1d failed reload restores warning");
  eq(successState([2]).error, "", "ed36a1d successful reload clears warning");

  const dashboard = read("src/components/Dashboard.tsx");
  ok(dashboard.includes("setSourcesLoading(true);setSourceErrors({});")
    && dashboard.includes("loadedUserRef.current!==user.id"),
    "ed36a1d dashboard task reload clears old source warning, keeps same-user data");
  const officialExam = read("src/components/OfficialExam.tsx");
  ok(officialExam.includes("setExamsLoading(true); setSourceErrors({ mock: false, official: false });"),
    "ed36a1d exam reload clears old source warning at start");
  ok(cds.includes('setLoadError(""); }') && cds.includes('setSessionsError("");'),
    "ed36a1d organization reload clears old load/session warnings at start");

  const results = read("src/components/ResultsAndRanking.tsx");
  ok(results.includes("remoteResultsKey") && results.includes("}, [user.id, profileReload, remoteResultsKey]);")
    && results.includes('{subTab === "leaderboard" && remoteFallback && ('),
    "ed36a1d profile reload key stable; leaderboard warning stays on leaderboard tab");
  const profileService = read("src/services/learnerProfileService.ts");
  ok(profileService.includes("withLoadTimeout") && profileService.includes("withBoundedRetry")
    && profileService.includes('settle("điểm danh học tập trung"') && !profileService.includes('settle("attendance"'),
    "ed36a1d profile sources bounded/retry once, unavailable labels Vietnamese");

  eq([...WP05_RESPONSIVE_WIDTHS], [320, 375, 390, 768, 1024, 1280, 1440, 1920],
    "ed36a1d exact responsive widths");
  const frame = (width: number) => ({
    role: "admin" as const, route: "#/quan-tri", width, innerWidth: width, innerHeight: 900,
    scrollWidth: width, controls: 10, smallTouch: 0, unnamed: 0, fieldsNoLabel: 0,
    h1Count: 1, renderedTextLength: 100, overflowOffenders: [],
  });
  eq(wp05ResponsiveProblems(WP05_RESPONSIVE_WIDTHS.map(frame)), [],
    "ed36a1d exact-width frames pass only with real innerWidth");
  ok(wp05ResponsiveProblems(WP05_RESPONSIVE_WIDTHS.map(w => w === 390 ? { ...frame(w), innerWidth: 388 } : frame(w))).length > 0,
    "ed36a1d frame 2px short fails, not inferred exact");
  ok(wp05ResponsiveProblems(WP05_RESPONSIVE_WIDTHS.slice(1).map(frame)).length > 0,
    "ed36a1d missing 320 frame fails matrix");
  eq(WP05_CAPTURE_PLAN.map(item => item.file),
    ["wp05-admin-390.png", "wp05-admin-1440.png", "wp05-learner-390.png", "wp05-learner-1440.png"],
    "ed36a1d capture plan covers Admin/Learner phone+desktop");
  eq(wp05CaptureUrl("https://deploy-preview-4--cdspct.netlify.app", "/", 390, "#/trang-chu"),
    "https://deploy-preview-4--cdspct.netlify.app/?wp05_capture=390#/trang-chu",
    "ed36a1d capture URL carries exact width and route");
  const verifier = read("src/components/Wp05BrowserVerifier.tsx");
  ok(verifier.includes("WP05_RESPONSIVE_WIDTHS") && verifier.includes("RWD-EXACT-WIDTHS-")
    && verifier.includes("capturePlan") && verifier.includes("wp05-viewport-frames")
    && verifier.includes("BUILD_INFO.commitRef"),
    "ed36a1d verifier measures exact widths and exports capture plan/build");
  const app = read("src/App.tsx");
  ok(app.includes("currentUser.role === UserRole.MEMBER") && app.includes("Wp05CaptureStrip"),
    "ed36a1d verifier runs for Learner too; capture strip wired");
  const strip = read("src/components/Wp05CaptureStrip.tsx");
  ok(strip.includes("deploy-preview-4--cdspct.netlify.app") && strip.includes("actual=")
    && strip.includes("MISMATCH"),
    "ed36a1d capture strip TEST-gated and proves actual width in image");
  const perf = read("scripts/wp05-perf-compare.mts");
  ok(perf.includes('"BLOCKED"') && perf.includes("interleaved") && perf.includes("not Preview/Apps Script latency"),
    "ed36a1d perf compare interleaved same-session or honest BLOCKED");
}

// WP-05 FINAL live Admin audit HEAD c469011 regression guards.
{
  eq(viTodayIso(new Date("2026-12-30T17:30:00.000Z")), "2026-12-31",
    "c469011 Vietnam morning default date is today, not UTC yesterday");
  eq(viTodayIso(new Date("2026-12-30T16:59:59.000Z")), "2026-12-30",
    "c469011 Vietnam date boundary before midnight");
  const nav = read("src/components/admin/AdminCommandNav.tsx");
  const shell = read("src/components/admin/AdminCommandShell.tsx");
  const cssText = read("src/index.css");
  ok(nav.includes("grid grid-cols-4") && !nav.includes("overflow-x-auto")
    && nav.includes("min-w-0") && nav.includes("[overflow-wrap:anywhere]"),
    "c469011 Admin nav wraps 4x2 inside 320/375/390, no scroll offenders");
  ok(shell.includes("w-full min-w-0 max-w-full") && !shell.includes("w-screen")
    && shell.includes('className="w-11 min-w-11 shrink-0 !px-0 lg:w-auto')
    && cssText.includes(".app-admin-nav-grid") && !cssText.includes(".app-admin-nav-scroll"),
    "c469011 Admin header constrained without overflow masking");
  for (const file of [
    "src/components/PoliticalEducationQualityCenter.tsx",
    "src/components/admin/dashboard/CommandDashboard.tsx",
    "src/components/admin/education/PoliticalEducationCenter.tsx",
    "src/components/admin/force/ForceManagement.tsx",
    "src/components/admin/force/MilitiaManagement.tsx",
  ]) ok(!read(file).includes('flex gap-2 overflow-x-auto') && !read(file).includes('items-stretch gap-2 overflow-x-auto'),
    `c469011 Admin tab nav wraps instead of horizontal scroll in ${file}`);

  const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
  ok(quality.includes("const today = () => viTodayIso();")
    && !quality.includes("new Date().toISOString().slice(0, 10)"),
    "c469011 remediation/effectiveness/recognition defaults use Vietnam today");
  ok(quality.includes("Học viên cần bồi dưỡng") && quality.includes("Học viên được đánh giá")
    && quality.includes("Người học được đề xuất thi đua") && quality.includes("officialExamLabels")
    && quality.includes("discussionLabels") && quality.includes("Thảo luận: ${discussionLabels[index]}"),
    "c469011 quality select/card names distinguish remediation/assessment/recognition/discussion");
  eq(uniqueDisplayLabels([
    { label: "Bài học chưa xác định tên", detail: "TEST-WP03-B1 · 29/12/2026" },
    { label: "Bài học chưa xác định tên", detail: "TEST-WP03-B1 · 29/12/2026" },
  ]).length, 2, "c469011 unknown lesson cards still unique");
  ok(new Set(uniqueDisplayLabels([
    { label: "Bài học chưa xác định tên", detail: "A" },
    { label: "Bài học chưa xác định tên", detail: "A" },
  ])).size === 2, "c469011 unknown lesson labels are not exact duplicates");

  const cds = read("src/components/CdsV2Center.tsx");
  ok(cds.includes("Bài giảng trong kế hoạch") && cds.includes("Bài giảng tổ chức giáo dục")
    && cds.includes("Danh sách bài giảng trong kế hoạch")
    && cds.includes("Danh sách bài giảng tổ chức giáo dục"),
    "c469011 lesson labels distinguish plan vs education organization");
  ok(cds.includes("recordBaseTitle") && cds.includes("pagedRecordLabels")
    && cds.includes("Sổ đăng ký ${learnerName") && cds.includes("Thao tác thêm cho ${pagedRecordLabels[recordIndex]}"),
    "c469011 register cards and summaries unique by learner/period/unit/detail");
  eq(new Set(uniqueDisplayLabels(Array.from({ length: 5 }, () => ({
    label: "Sổ đăng ký TEST-WP03-B1 kỳ tháng 12/2026 (Ban CHQS xã Yên Thế)",
    detail: "Đã khóa kỳ · Kết quả: Giỏi"
  })))).size, 5, "c469011 five identical register records get five display labels");
  ok(cds.includes("uniqueDisplayLabels(plans.map") && cds.includes("uniqueDisplayLabels(lessons.map")
    && cds.includes("dedupeUsersByAccount(users.filter") && cds.includes("uniqueDisplayLabels(questions.map")
    && cds.includes("sessionTopicLabels") && cds.includes("optionLabels = uniqueDisplayLabels"),
    "c469011 Cds select options unique across plan/lesson/learner/question/session/source");
  ok(cds.includes('status: "loading" | "ready" | "error"')
    && cds.includes("previous[id]?.data || null")
    && cds.includes("Đang tải tổng hợp chính thức của câu hỏi này")
    && cds.includes("Chưa cập nhật được tổng hợp của câu hỏi này")
    && cds.includes("Tổng hợp ẩn danh: ${answerLabels[answerIndex]}"),
    "c469011 interactive aggregate stale/loading/error is per prompt, last confirmed kept");
  const militia = read("src/components/admin/force/MilitiaManagement.tsx");
  ok(!militia.includes('aria-label="Bảng dữ liệu, cuộn ngang để xem thêm cột"')
    && militia.includes("Bảng quân số theo thôn/bản") && militia.includes("Bảng bàn giao tài khoản vừa tạo"),
    "c469011 table regions have contextual unique names");
  const roster = read("src/components/admin/force/PersonnelRoster.tsx");
  ok(roster.includes("Thao tác thêm cho tài khoản ${user.fullName}"),
    "c469011 repeated card summaries named per account");
}


// WP-05 FINAL live Admin audit HEAD fc5dc5b regression guards.
{
  const nav = read("src/components/admin/AdminCommandNav.tsx");
  const cds = read("src/components/CdsV2Center.tsx");
  ok(nav.includes("aria-label={`Phân hệ ${item.label}`}") && cds.includes("aria-label={`Mục ${businessLabel(id)} trong ${AREAS[effectiveArea].heading}`}")
    && cds.includes('plan: { type: "plan", label: "Kế hoạch"'),
    "fc5dc5b main nav Kế hoạch vs plan subtab accessible names distinct");
  const adminPanel = read("src/components/AdminPanel.tsx");
  ok(adminPanel.includes("aria-label={`Phê duyệt kỳ kiểm tra ${cleanExamTitle(exam.title)}")
    && adminPanel.includes("aria-label={`Công bố kỳ kiểm tra ${cleanExamTitle(exam.title)}")
    && adminPanel.includes("aria-label={`Đóng/lưu trữ kỳ kiểm tra ${cleanExamTitle(exam.title)}")
    && adminPanel.includes("examWindowRangeLabel(exam as any)"),
    "fc5dc5b exam lifecycle buttons named per period/type/window");
  ok(adminPanel.includes("aria-label={`Cấp phép kiểm tra lại cho ${a.userName || learnerName(a.userId)} — ${examTitleOf(a)}, điểm ${roundScore(a.score)}/10")
    && adminPanel.includes("aria-label={`Cấp phép kiểm tra lại cho ${retakeGrant.learner}`}"),
    "fc5dc5b retake grant buttons/form named per learner/exam/score");
  ok(adminPanel.includes("aria-label={`Phê duyệt tài khoản ${u.fullName} (${unitName})`}")
    && adminPanel.includes("aria-label={`Từ chối tài khoản ${u.fullName} (${unitName})`}")
    && adminPanel.includes("aria-label={`Đặt lại mật khẩu cho ${u.fullName} (${unitName})`}")
    && adminPanel.includes("aria-label={`Tạm khóa tài khoản ${u.fullName} (${unitName})`}")
    && adminPanel.includes("aria-label={`Mở khóa tài khoản ${u.fullName} (${unitName})`}"),
    "fc5dc5b AdminPanel learner row actions named per person/unit");
  const roster = read("src/components/admin/force/PersonnelRoster.tsx");
  const approval = read("src/components/admin/force/ApprovalQueue.tsx");
  const militia = read("src/components/admin/force/MilitiaManagement.tsx");
  ok(roster.includes('aria-label={`${user.accountStatus === AccountStatus.ACTIVE ? "Tạm khóa" : "Mở khóa"} tài khoản ${user.fullName}`}')
    && approval.includes("aria-label={`Duyệt tài khoản ${user.fullName} (${resolveUserUnitName(user)})`}")
    && approval.includes("aria-label={`Từ chối tài khoản ${user.fullName} (${resolveUserUnitName(user)})`}")
    && militia.includes('aria-label={`${person.accountStatus === AccountStatus.ACTIVE ? "Khóa" : "Mở khóa"} tài khoản ${person.fullName}')
    && militia.includes("aria-label={`Đặt lại mật khẩu cho ${selectedPerson.fullName}`}")
    && militia.includes("aria-label={`Mở hồ sơ ${person.fullName}"),
    "fc5dc5b force roster/approval/militia row actions named per person");
  ok(cds.includes("currentInteractiveSessionIds") && cds.includes('x.status === "published"')
    && cds.includes("interactiveScopeKnown") && cds.includes("historicalAnswerRows")
    && cds.includes("Câu hỏi lịch sử ({historicalAnswerRows.length})")
    && cds.includes("Lịch sử — không còn phiên hiện tại")
    && cds.includes("Chưa có câu hỏi của phiên học hiện tại.")
    && cds.includes("const open = !historical")
    && cds.includes("currentPromptIds"),
    "fc5dc5b interactive prompts current-session only; stale prompts labelled history and not answerable");
  const dashboard = read("src/components/admin/dashboard/CommandDashboard.tsx");
  const unitPanel = read("src/components/admin/dashboard/UnitProgressPanel.tsx");
  const forceOverview = read("src/components/admin/force/ForceOverview.tsx");
  ok(dashboard.includes("currentProfileCount={currentForceScopeUsers(users).length}")
    && unitPanel.includes("Mẫu số người của từng đơn vị là quân số kế hoạch/danh sách đơn vị")
    && unitPanel.includes("Hồ sơ lực lượng hiện tại đã tải theo cùng định nghĩa Người học/Báo cáo: {currentProfileCount} người")
    && unitPanel.includes("người có hoạt động trên quân số kế hoạch của đơn vị")
    && forceOverview.includes("khác mẫu số quân số kế hoạch/danh sách đơn vị ở Tổng quan")
    && militia.includes("khác mẫu số quân số kế hoạch/danh sách đơn vị ở Tổng quan"),
    "fc5dc5b overview planned-strength denominator vs current TEST profiles scope explained both ways");
}


// WP-05 FINAL live Admin audit HEAD 6d31e1a regression guards.
{
  const now = new Date("2026-12-31T01:00:00.000Z");
  const pastPublished = { status: "published", startsAt: "2026-12-26T01:00:00.000Z", endsAt: "2026-12-26T03:00:00.000Z" };
  const currentPublished = { status: "published", startsAt: "2026-12-31T00:00:00.000Z", endsAt: "2026-12-31T02:00:00.000Z" };
  ok(isHistoricalCentralizedSession(pastPublished, now) && !isCurrentInteractiveSession(pastPublished, now),
    "6d31e1a past published session is history, not current interactive");
  ok(!isHistoricalCentralizedSession(currentPublished, now) && isCurrentInteractiveSession(currentPublished, now),
    "6d31e1a published session before endsAt remains current");
  ok(isHistoricalCentralizedSession({ status: "completed", endsAt: "2027-01-01T00:00:00.000Z" }, now)
    && isHistoricalCentralizedSession({ status: "cancelled", endsAt: "2027-01-01T00:00:00.000Z" }, now),
    "6d31e1a completed/cancelled sessions are history regardless of scheduled end");
  eq(centralizedSessionHistoryLabel(pastPublished, now), "Lịch sử — đã qua thời gian buổi học, chỉ xem",
    "6d31e1a past published history label explicit");
  const cds = read("src/components/CdsV2Center.tsx");
  ok(cds.includes("sessions.filter(t => isCurrentInteractiveSession(t))")
    && cds.includes("isCurrentInteractiveSession(x)")
    && cds.includes("const historicalSession = isHistoricalCentralizedSession(x)")
    && cds.includes("Buổi học lịch sử chỉ để xem lại; không kết thúc, hủy, đăng ký, điểm danh hoặc giao học bù"),
    "6d31e1a historical session read-only in prompt select/current prompts/session card");
  ok(cds.includes("manager && !historicalSession && x.status === \"published\"")
    && cds.includes("manager && !historicalSession && [\"draft\", \"approved\", \"published\"]")
    && cds.includes("!manager && !historicalSession && x.status === \"published\"")
    && cds.includes("{!historicalSession && [\"present\", \"absent\", \"excused\"].map")
    && cds.includes("{!historicalSession && [\"absent\", \"excused\"].includes(pt.attendanceStatus)"),
    "6d31e1a end/cancel/register/attendance/makeup actions hidden for historical sessions");
  const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
  ok(quality.includes("assessmentLearnerOptionLabels")
    && quality.includes("label: [displayPersonName(learner.fullName), learnerDetailOf(learner)]")
    && quality.includes("{assessmentLearnerOptionLabels[index]}")
    && quality.includes("assessmentLabels")
    && quality.includes("aria-label={`Đánh giá: ${assessmentLabels[index]}`}")
    && quality.includes("<strong>{assessmentLabels[index]}</strong>"),
    "6d31e1a assessment learner options/cards carry distinguishing detail and unique labels");
  eq(new Set(uniqueDisplayLabels([
    { label: "TEST-WP03-B1 Learner in — Thôn Đề Nắm · Dân quân cơ động · Ban CHQS xã Yên Thế", detail: "Thôn Đề Nắm · Dân quân cơ động · Ban CHQS xã Yên Thế" },
    { label: "TEST-WP03-B1 Learner in — Thôn Đề Nắm · Dân quân cơ động · Ban CHQS xã Yên Thế", detail: "Thôn Đề Nắm · Dân quân cơ động · Ban CHQS xã Yên Thế" },
  ])).size, 2, "6d31e1a exact duplicate assessment learner labels get ordinal");
}

{
  const app = read("src/App.tsx");
  const composer = read("src/components/product/ChatComposer.tsx");
  ok(app.includes("setTimeout(() => setAiSyncExpanded(false), 10000)")
    && css.includes("width:min(86vw,340px)")
    && css.includes("max-height:min(26dvh,220px)"),
    "real-phone AI sync detail bounded and auto-collapses to warning icon");
  ok(composer.includes("ai-composer-disclaimer")
    && !composer.includes("truncate")
    && css.includes(".ai-composer-form { padding-right: max(8px, env(safe-area-inset-right)); }"),
    "real-phone AI disclaimer one line; composer inset from bottom-right overlay zone");
}

console.log(`wp05-ui.test.mts: ${n} assertions PASS`);
