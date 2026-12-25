import assert from "node:assert/strict";
import fs from "node:fs";
import {
  DEFAULT_VILLAGES,
  buildMilitiaMatrix,
  canManageMilitiaForce,
  normalizeMilitiaCategory,
  resolveVillage,
  validateMilitiaImport
} from "../src/utils/militiaCatalog";
import { assessMilitiaServerHealth, parseMilitiaBulkPayload } from "../src/services/militiaService";
import {
  MILITIA_SHARED_TEMPORARY_PASSWORD,
  isAllowedMilitiaTemporaryPassword,
  isAllowedTemporaryPassword,
  isStrongPersonalPassword
} from "../src/utils/passwordPolicy";

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const server = read("server.ts");
const schema = read("schema.sql");
const userRepository = read("src/db/repositories/userRepository.ts");
const militiaRepository = read("src/db/repositories/militiaRepository.ts");
const learningRepository = read("src/db/repositories/learningRepository.ts");
const examRepository = read("src/db/repositories/examRepository.ts");
const appsScriptDoc = read("docs/apps-script-militia-force-patch.md");

// --- Danh mục thôn: đủ 12 tên thật, YT12 là Thôn Đồng Tâm
const expectedNames = [
  "Thôn Đề Nắm",
  "Thôn Hoàng Hoa Thám",
  "Thôn Phồn Xương",
  "Thôn Tân Hiệp",
  "Bản Đồng Thép",
  "Thôn Tam Hiệp",
  "Thôn Đồng Nhân",
  "Thôn Đồng Lạc",
  "Thôn Dầm Chúc",
  "Thôn Tân Sỏi",
  "Thôn Yên Cư",
  "Thôn Đồng Tâm"
];
assert.equal(DEFAULT_VILLAGES.length, 12);
expectedNames.forEach((name, index) => {
  assert.equal(DEFAULT_VILLAGES[index].name, name);
  assert.equal(DEFAULT_VILLAGES[index].isPlaceholderName, false);
  assert.match(schema, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(appsScriptDoc, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
assert.equal(DEFAULT_VILLAGES[11].code, "YT12");
assert.equal(DEFAULT_VILLAGES[11].name, "Thôn Đồng Tâm");
assert.equal(DEFAULT_VILLAGES[11].isPlaceholderName, false);
assert.ok(DEFAULT_VILLAGES.every(village => !village.isPlaceholderName));
assert.match(schema, /'YT12', 'YT12', 'Thôn Đồng Tâm'.*false\)/s);
assert.match(appsScriptDoc, /YT12 \| Thôn Đồng Tâm \| Tên thật/);
assert.doesNotMatch(appsScriptDoc, /YT12 \| Thôn\/bản 12 \(chờ bổ sung tên\)/);

// --- Resolve thôn/đối tượng từ cách ghi nhập liệu
assert.equal(resolveVillage("Đề Nắm").village?.id, "YT01");
assert.equal(resolveVillage("YT05").village?.name, "Bản Đồng Thép");
assert.equal(resolveVillage("thon tan soi").village?.id, "YT10");
assert.equal(resolveVillage("Đồng Tâm").village?.id, "YT12");
assert.equal(resolveVillage("thon dong tam").village?.name, "Thôn Đồng Tâm");
assert.equal(resolveVillage("YT12").village?.name, "Thôn Đồng Tâm");
assert.equal(resolveVillage("Thôn Không Có").village, null);
assert.equal(normalizeMilitiaCategory("Dân quân cơ động"), "mobile");
assert.equal(normalizeMilitiaCategory("năm thứ nhất"), "first_year");
assert.equal(normalizeMilitiaCategory("không rõ"), null);
assert.equal(normalizeMilitiaCategory("Dân quân thường trực"), "standing_militia");
assert.equal(normalizeMilitiaCategory("Lực lượng thường trực Ban CHQS xã Yên Thế"), "ban_chqs_standing");
assert.equal(normalizeMilitiaCategory("thường trực"), null);
assert.match(schema, /standing_militia/);
assert.match(schema, /ban_chqs_standing/);
assert.match(appsScriptDoc, /Dân quân thường trực/);
assert.match(appsScriptDoc, /Lực lượng thường trực Ban CHQS/);

// --- Scope: admin 3 phòng không tự có quyền; Ban CHQS và scope được cấp thì có
assert.equal(
  canManageMilitiaForce({ role: "admin", organizationName: "Phòng Chính trị", accountStatus: "active" }),
  false
);
assert.equal(
  canManageMilitiaForce({ role: "political_officer", organizationName: "Phòng Tham mưu", accountStatus: "active" }),
  false
);
assert.equal(
  canManageMilitiaForce({ role: "instructor", organizationName: "Ban CHQS xã Yên Thế", accountStatus: "active" }),
  false
);
assert.equal(
  canManageMilitiaForce({ role: "political_officer", organizationName: "Ban CHQS xã Yên Thế", accountStatus: "active" }),
  true
);
assert.equal(
  canManageMilitiaForce({
    role: "admin",
    organizationName: "Phòng HC-KT",
    managementScopes: ["militia_yen_the"],
    accountStatus: "active"
  }),
  true
);
assert.equal(
  canManageMilitiaForce({ role: "member", organizationName: "Ban CHQS xã Yên Thế", accountStatus: "active" }),
  false
);

// --- Ma trận quân số
const matrix = buildMilitiaMatrix([
  { organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" },
  { organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "on_site", forceStatus: "temporarily_absent" },
  { organizationName: "Phòng Chính trị", villageId: "YT01", militiaCategory: "mobile", forceStatus: "active" }
]);
assert.equal(matrix.total, 2);
assert.equal(matrix.matrix[0].total, 2);
assert.equal(matrix.byCategory.mobile, 1);
assert.equal(matrix.byStatus.temporarily_absent, 1);

// --- Kiểm tra nhập hàng loạt: trùng username/điện thoại, thôn sai
const rows = validateMilitiaImport(
  [
    ["Họ và tên", "Tên đăng nhập", "Số điện thoại", "Thôn/bản", "Đối tượng dân quân"],
    ["Nguyễn Văn A", "vana", "0900000001", "Thôn Đề Nắm", "Cơ động"],
    ["Trần Văn B", "vana", "0900000001", "Thôn Không Có", "Tại chỗ"]
  ],
  DEFAULT_VILLAGES,
  [{ username: "existing", phone: "0900000002" }]
);
assert.equal(rows[0].errors.length, 0);
assert.ok(rows[1].errors.some(error => error.includes("trùng")));
assert.ok(rows[1].errors.some(error => error.includes("danh mục")));

// --- Chính sách mật khẩu tạm dân quân 123456
assert.equal(MILITIA_SHARED_TEMPORARY_PASSWORD, "123456");
assert.equal(isAllowedMilitiaTemporaryPassword("123456"), true);
assert.equal(isAllowedTemporaryPassword("123456", true), true);
assert.equal(isAllowedTemporaryPassword("123456", false), false);
assert.equal(isAllowedTemporaryPassword("123456"), false);
assert.equal(isStrongPersonalPassword("123456"), false);
assert.equal(isStrongPersonalPassword("Matkhau123"), true);
assert.equal(isStrongPersonalPassword("12345678"), false);
assert.equal(isStrongPersonalPassword("matkhaumanh"), false);
assert.equal(isAllowedMilitiaTemporaryPassword("abc123"), false);
assert.equal(isAllowedMilitiaTemporaryPassword("Matkhau123"), true);

// --- Server: endpoint + scope + bàn giao một lần + audit không mật khẩu
for (const route of [
  '"/api/militia/villages"',
  '"/api/militia/villages/:id"',
  '"/api/militia/users"',
  '"/api/militia/users/bulk"',
  '"/api/militia/users/:id"',
  '"/api/militia/report"',
  '"/api/militia/assignments"',
  '"/api/users/:id/management-scopes"'
]) {
  assert.ok(server.includes(route), `missing route ${route}`);
}
assert.match(server, /requireMilitiaScope/);
assert.match(server, /canManageMilitiaForce\(\{ \.\.\.user, organizationName \}\)/);
assert.match(server, /redactMilitiaDetail/);
assert.match(server, /presentUserForActor/);
assert.match(server, /handover\.push\(/);
assert.match(server, /mustChangePassword: true/);
assert.match(server, /bcrypt\.hash\(temporaryPassword, 12\)/);
assert.match(server, /crypto\.randomBytes\(14\)/);
// Nhật ký không được chứa mật khẩu tạm
assert.doesNotMatch(server, /addAuditLog\(\{[^}]*temporaryPassword/s);
assert.match(server, /assertPersonalPasswordPolicy\(password\)/);
assert.match(server, /assertPersonalPasswordPolicy\(newPassword\)/);
assert.match(server, /ban_chqs_standing/);
assert.match(server, /standing_militia/);
assert.match(server, /assertTemporaryPasswordPolicy\(temporaryPassword, hasMilitiaDetail\(targetUser\) && targetUser\.role !== UserRole\.ADMIN\)/);
assert.match(server, /assertTemporaryPasswordPolicy\(commonPassword, true\)/);
assert.match(server, /isAllowedTemporaryPassword\(temporaryPassword, bulkRole !== UserRole\.ADMIN\)/);

// --- Repository: map trường mới, login username/email/phone, password_changed_at
for (const column of [
  "username",
  "birth_year",
  "village_id",
  "village_name",
  "militia_category",
  "force_status",
  "joined_force_at",
  "password_changed_at",
  "management_scopes",
  "force_history"
]) {
  assert.ok(userRepository.includes(column), `userRepository missing ${column}`);
  assert.ok(schema.includes(column), `schema missing ${column}`);
}
assert.match(userRepository, /column: "username"/);
assert.match(userRepository, /password_changed_at: now/);
assert.match(militiaRepository, /village_catalog/);
assert.match(militiaRepository, /militia_force_history/);
assert.match(learningRepository, /assigned_village_ids/);
assert.match(learningRepository, /assigned_militia_category/);
assert.match(examRepository, /assigned_village_ids/);

// --- Schema: bảng/cột/check/RLS idempotent
for (const fragment of [
  "CREATE TABLE IF NOT EXISTS village_catalog",
  "CREATE TABLE IF NOT EXISTS militia_force_history",
  "ADD COLUMN IF NOT EXISTS username",
  "ADD COLUMN IF NOT EXISTS assigned_village_id",
  "users_militia_category_check",
  "users_force_status_check",
  "idx_users_username_unique",
  "idx_users_phone_unique",
  "app_can_manage_militia_force",
  "village_catalog_manage_militia_scope",
  "militia_force_history_select_self_or_scope",
  "ON CONFLICT (id) DO UPDATE"
]) {
  assert.ok(schema.includes(fragment), `schema missing ${fragment}`);
}

// --- Docs Apps Script: action bắt buộc
for (const action of [
  "admin_bulk_create_militia",
  "admin_set_militia_profile",
  "admin_reset_password",
  "admin_list_villages",
  "admin_rename_village",
  "admin_list_militia",
  "change_password",
  "admin_militia_report",
  "admin_assign_militia"
]) {
  assert.ok(appsScriptDoc.includes(action), `apps script doc missing ${action}`);
}
assert.match(appsScriptDoc, /Không tự triển khai/);
assert.match(appsScriptDoc, /handover/);
assert.match(appsScriptDoc, /mật khẩu tạm chung\s*`123456`/);
assert.match(appsScriptDoc, /không áp dụng cho `register`/);
assert.match(appsScriptDoc, /không được giữ nguyên\s*`123456`/);

// --- Health: Apps Script cũ 4 nhóm bị chặn trước nhập; bản mới 6 nhóm sẵn sàng
const oldHealth = assessMilitiaServerHealth({
  ok: true, build: "old", categories: 4, villages: 12,
  actions: ["admin_bulk_create_militia"]
});
assert.equal(oldHealth.ready, false);
assert.match(oldHealth.warnings.join(" "), /4\/6 nhóm/);
const newHealth = assessMilitiaServerHealth({
  ok: true, build: "2026-12-23-real-operation-v3-bulk-diagnostics", categories: 6, villages: 12,
  actions: ["admin_bulk_create_militia", "admin_militia_report", "admin_assign_militia"]
});
assert.equal(newHealth.ready, true);

// --- Bulk 14 dòng Ban CHQS: tạo/bỏ qua/lỗi tách riêng, gồm thiếu quyền vai trò quản lý
const batch14 = Array.from({ length: 14 }, (_, index) => ({
  rowNumber: index + 2,
  fullName: `Người kiểm thử ${index + 1}`,
  username: `kiemthu${index + 1}`,
  militiaCategory: "ban_chqs_standing",
  role: index < 4 ? "political_officer" : index < 8 ? "instructor" : "member",
  temporaryPassword: "123456"
}));
const parsed14 = parseMilitiaBulkPayload({
  ok: true,
  build: "2026-12-23-real-operation-v3-bulk-diagnostics",
  createdCount: 6, skippedCount: 0, failedCount: 8,
  created: batch14.slice(8).map(row => ({ id: `U_${row.username}`, username: row.username, militiaCategory: row.militiaCategory })),
  users: batch14.slice(8).map(row => ({ id: `U_${row.username}`, username: row.username })),
  handover: batch14.slice(8).map(row => ({ username: row.username })),
  skipped: [],
  failed: batch14.slice(0, 8).map(row => ({
    rowNumber: row.rowNumber, username: row.username, code: "VALIDATION_ERROR",
    error: "Chỉ admin hệ thống mới tạo tài khoản quản lý hàng loạt"
  }))
}, batch14);
assert.equal(parsed14.createdCount, 6);
assert.equal(parsed14.skippedCount, 0);
assert.equal(parsed14.failedCount, 8);
assert.match(parsed14.failed[0].error, /admin hệ thống/);

// --- Chạy lại file đã tạo: trùng tài khoản là bỏ qua, không phải lỗi chung
const parsedDuplicates = parseMilitiaBulkPayload({
  ok: true, createdCount: 0, failedCount: 14,
  created: [], users: [], handover: [],
  failed: batch14.map(row => ({
    rowNumber: row.rowNumber, username: row.username,
    error: "Tên đăng nhập đã tồn tại trên hệ thống"
  }))
}, batch14);
assert.equal(parsedDuplicates.createdCount, 0);
assert.equal(parsedDuplicates.skippedCount, 14);
assert.equal(parsedDuplicates.failedCount, 0);

// --- Phản hồi rỗng không còn bị hiểu là thành công
const parsedEmpty = parseMilitiaBulkPayload({ ok: true, createdCount: 0, created: [], failed: [] }, batch14);
assert.equal(parsedEmpty.failedCount, 1);
assert.equal(parsedEmpty.failed[0].code, "EMPTY_BULK_RESPONSE");

// --- Frontend đồng bộ action Apps Script, không còn báo chưa nối báo cáo/giao học tập
const apiClient = read("src/services/apiClient.ts");
const militiaService = read("src/services/militiaService.ts");
assert.match(apiClient, /legacyRequest\("system\.health"\)/);
assert.match(apiClient, /legacyRequest\("admin_bulk_create_militia"/);
assert.match(apiClient, /legacyRequest\("admin_militia_report"\)/);
assert.match(apiClient, /legacyRequest\("admin_assign_militia"/);
assert.doesNotMatch(apiClient, /chưa được nối với Apps Script/);
assert.match(militiaService, /APPS_SCRIPT_OUTDATED/);
assert.match(server, /"\/api\/militia\/health"/);
assert.match(server, /DUPLICATE_ACCOUNT/);

console.log("Militia backend checks passed.");
