// UI Admin: KPI Người học không giữ "--" khi breakdown có số; Chất lượng
// báo cáo nhiệm vụ không kẹt loading và KPI cần theo dõi không vượt tổng
// quân số hiện tại; Báo cáo 3 KPI hoạt động rõ lỗi tải + bảng phân trang;
// Quản trị cây đơn vị gồm đơn vị con, alias không hiện % debug.
// Chạy: npm run test:admin-display (không chạm dữ liệu thật).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ASSIGNMENT_REPORT_TIMEOUT_MS, currentForceScopeUsers, kpiWhileLoading,
  organizationSubtreeStats, paginateRows, withDisplayTimeout
} from "../src/utils/adminDisplay";
import { collectAnalyticsPages } from "../src/services/analyticsService";
import { buildUnifiedReport } from "../src/services/reportService";

let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); n++; };
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// 1. Người học: breakdown có số -> KPI hiện số ngay cả khi còn loading.
eq(kpiWhileLoading(true, true, 67), "67", "KPI shows number while breakdown has data");
eq(kpiWhileLoading(true, false, 0), "--", "KPI keeps -- only with no data yet (no fake 0)");
eq(kpiWhileLoading(false, false, 0), "0", "loaded empty shows real 0");
const militia = src("src/components/admin/force/MilitiaManagement.tsx");
ok(!militia.includes('loading ? "--" : value'), "militia KPI not gated on whole load");
ok(militia.includes("kpiWhileLoading(loading, summaryHasBreakdownData"), "militia KPI uses breakdown gate");
ok(!militia.includes("await Promise.allSettled([\n      militiaService.checkServerHealth()"),
  "militia sources applied progressively, not one barrier");

// 2. Chất lượng: timeout hiển thị 15s + tách khỏi nguồn thi đua.
eq(ASSIGNMENT_REPORT_TIMEOUT_MS, 15_000, "assignment report display timeout 15s");
await assert.rejects(withDisplayTimeout(new Promise(() => {}), 20), /DISPLAY_TIMEOUT/); n++;
eq(await withDisplayTimeout(Promise.resolve(42), 1000), 42, "fast report passes through");
const quality = src("src/components/PoliticalEducationQualityCenter.tsx");
ok(quality.includes("withDisplayTimeout(militiaService.getAssignmentReport(1, 50))"),
  "assignment report has display timeout");
ok(!/Promise\.allSettled\(\[[^\]]*getAssignmentReport/.test(quality),
  "assignment report not bundled behind achievement sources");
ok(quality.includes('assignmentReportState === "error"') && quality.includes("Tải lại"),
  "quality error state offers retry");

// KPI 74 > tổng 67: 67 quân số hiện tại + 7 ngoài phạm vi/đã ra/trùng.
const mkUser = (i: number, extra: any = {}) => ({
  id: `u${i}`, username: `user${i}`, role: "member",
  villageId: "YT01", militiaCategory: "on_site",
  organizationName: "Ban CHQS xã Yên Thế", forceStatus: "active", ...extra
});
const users = [
  ...Array.from({ length: 67 }, (_, i) => mkUser(i)),
  mkUser(100, { forceStatus: "left_force" }),
  mkUser(101, { forceStatus: "left_force" }),
  mkUser(102, { organizationName: "Phòng HC-KT" }),
  mkUser(103, { organizationName: "Phòng HC-KT" }),
  mkUser(104, { villageId: "", militiaCategory: "" }),
  mkUser(0), // trùng tài khoản
  mkUser(105, { username: "user1" }) // trùng username
];
eq(users.length, 74, "fixture: 74 MEMBER rows");
eq(currentForceScopeUsers(users).length, 67, "current-force scope = 67, KPI cannot exceed total");
ok(quality.includes("currentForceScopeUsers(users)"), "quality risk KPI uses current-force scope");
ok(quality.includes("${learnerRisks.length}/${riskScopeLearners.length} quân số hiện tại"),
  "quality KPI shows numerator/total");

// 3. Báo cáo: nguồn analytics lỗi -> 3 KPI trống rõ lỗi tải, không "0 lượt".
const report = buildUnifiedReport({
  users: users as any, topics: [], exams: [],
  analyticsEvents: [], assignmentItems: [], qualityRecords: [],
  centralizedSessions: [], assessmentAttempts: [], auditLogs: [],
  sources: { analytics: { state: "error", message: "Chưa tải được hoạt động học tập từ máy chủ." } },
  filters: { period: "30d", kind: "all" }
});
eq(report.activityState, "error", "activity state error");
eq(report.activity.slice(0, 3).every(m => m.value === null), true, "3 activity KPIs empty on load error, not 0");
ok(report.activity.slice(0, 3).every(m => (m.detail || "").includes("Chưa tải được")),
  "3 activity KPIs explain load error in detail");
ok(!report.activity.some(m => (m.detail || "").includes("0 lượt đăng nhập")),
  "no misleading 0-login detail on load error");
eq(report.activity[3].value, 67, "current-force KPI still shows 67");
// Dòng trùng eventId trong nguồn: nhận đủ dòng -> không báo thiếu trang.
const dup = await collectAnalyticsPages(async () => ({
  items: [
    { eventId: "e1", userId: "u1", eventType: "LOGIN", createdAt: "2026-12-30T00:00:00.000Z" },
    { eventId: "e1", userId: "u1", eventType: "LOGIN", createdAt: "2026-12-30T00:00:00.000Z" },
    { eventId: "e2", userId: "u2", eventType: "LOGIN", createdAt: "2026-12-30T00:00:00.000Z" }
  ] as any, total: 3, hasNext: false, nextCursor: null
}));
eq(dup.length, 2, "duplicate source rows deduped, complete data accepted");
await assert.rejects(collectAnalyticsPages(async () => ({
  items: [{ eventId: "e1" }] as any, total: 5, hasNext: false, nextCursor: null
})), /ANALYTICS_INCOMPLETE|Không thể đồng bộ/); n++;

// Bảng dài phân trang: kẹp trang, đủ dòng qua các trang.
const rows = Array.from({ length: 95 }, (_, i) => [String(i + 1)]);
eq(paginateRows(rows, 1, 10).rows.length, 10, "page 1 has 10 rows");
eq(paginateRows(rows, 10, 10).rows.length, 5, "last page has remainder");
eq(paginateRows(rows, 99, 10).page, 10, "page clamped to last");
eq(paginateRows(rows, 0, 10).page, 1, "page clamped to first");
eq(paginateRows([], 3, 10).from, 0, "empty table from=0");
const admin = src("src/components/AdminPanel.tsx");
ok(admin.includes("ReportRowsTable") && admin.includes("Trang trước") && admin.includes("Trang sau"),
  "report tables paginated");
ok(admin.includes("Tải lại báo cáo"), "report activity error offers reload");
ok(admin.includes('"Chưa tải được"'), "report KPI error label instead of generic missing data");

// 4. Quản trị: cha (0 trực tiếp) + con 34 -> cha hiện 34 gồm đơn vị con.
const tree = [{
  organizationId: "ORG_PARENT", children: [
    { organizationId: "ORG_CHILD", children: [] },
    { organizationId: "ORG_CHILD2", children: [{ organizationId: "ORG_GRAND", children: [] }] }
  ]
}];
const stats = organizationSubtreeStats(tree, [
  { organizationId: "ORG_PARENT", memberCount: 0, activeCount: 0, pendingCount: 0 },
  { organizationId: "ORG_CHILD", memberCount: 34, activeCount: 30, pendingCount: 4 },
  { organizationId: "ORG_CHILD2", memberCount: 2, activeCount: 2, pendingCount: 0 },
  { organizationId: "ORG_GRAND", memberCount: 1, activeCount: 1, pendingCount: 0 }
]);
eq(stats.get("ORG_PARENT")?.memberCount, 37, "parent shows subtree total, not 0");
eq(stats.get("ORG_PARENT")?.directMemberCount, 0, "direct count preserved for breakdown");
eq(stats.get("ORG_PARENT")?.childMemberCount, 37, "child count breakdown");
eq(stats.get("ORG_CHILD")?.memberCount, 34, "child keeps own 34");
ok(admin.includes("organizationSubtreeStats(organizationTree, organizationStats)"),
  "org tree uses subtree stats");
ok(admin.includes("Thành viên (gồm đơn vị con)"), "org detail labels subtree total");
ok(!admin.includes("alias.confidence"), "alias debug confidence % removed");
ok(admin.includes("statusLabel(alias.status)"), "alias shows status label instead");

console.log(`ADMIN DISPLAY PASS (${n} checks)`);
