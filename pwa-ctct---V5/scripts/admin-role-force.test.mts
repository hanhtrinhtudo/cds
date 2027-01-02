import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { AccountStatus, User, UserRole } from "../src/types";
import { canonicalRole, normalizeUserRole, roleFromPayload, toAppsScriptRole } from "../src/utils/roleCatalog";
import { permissionService } from "../src/services/permissionService";
import { assessMilitiaServerHealth, normalizeMilitiaUser, MILITIA_REQUIRED_ACTIONS } from "../src/services/militiaService";
import { validateMilitiaImport } from "../src/utils/militiaCatalog";
import { normalizeMockLeaderboard, normalizeMockResults } from "../src/services/examService";
import { adminNav } from "../src/utils/cdsV2";

const read = (file: string) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

// --- Chuẩn hóa vai trò từ response đa dạng
assert.equal(canonicalRole("admin"), UserRole.ADMIN);
assert.equal(canonicalRole("Quản trị viên"), UserRole.ADMIN);
assert.equal(canonicalRole("political_officer"), UserRole.POLITICAL_OFFICER);
assert.equal(canonicalRole("Chính trị viên"), UserRole.POLITICAL_OFFICER);
// Giá trị lưu trữ cũ của chính trị viên, không được thành leader.
assert.equal(canonicalRole("chi-huy"), UserRole.POLITICAL_OFFICER);
assert.equal(canonicalRole("chỉ huy"), UserRole.POLITICAL_OFFICER);
assert.equal(canonicalRole("leader"), UserRole.LEADER);
assert.equal(canonicalRole("Lãnh đạo"), UserRole.LEADER);
assert.equal(canonicalRole("Chỉ huy trưởng"), UserRole.LEADER);
assert.equal(canonicalRole("commander"), UserRole.LEADER);
assert.equal(canonicalRole("giảng viên"), UserRole.INSTRUCTOR);
assert.equal(canonicalRole("user"), UserRole.MEMBER);
assert.equal(canonicalRole("học viên"), UserRole.MEMBER);
assert.equal(canonicalRole("khong-ro"), null);
assert.equal(normalizeUserRole("khong-ro"), UserRole.MEMBER);
assert.equal(normalizeUserRole(undefined), UserRole.MEMBER);
assert.equal(canonicalRole(["member", "leader"]), UserRole.LEADER);
assert.equal(canonicalRole({ code: "instructor" }), UserRole.INSTRUCTOR);
assert.equal(roleFromPayload({ "Vai trò": "chi-huy" }), UserRole.POLITICAL_OFFICER);
assert.equal(roleFromPayload({ roles: [{ name: "Lãnh đạo" }] }), UserRole.LEADER);
assert.equal(roleFromPayload({}), UserRole.MEMBER);
assert.equal(toAppsScriptRole(UserRole.POLITICAL_OFFICER), "political_officer");
assert.equal(toAppsScriptRole(UserRole.LEADER), "leader");

// --- Menu/route nhất quán theo vai trò
const user = (role: string): User => ({
  id: "u1", fullName: "Người kiểm thử", email: "", phone: "", avatar: "",
  unitId: "Ban CHQS xã Yên Thế", role: role as UserRole,
  accountStatus: AccountStatus.ACTIVE, createdAt: "", updatedAt: "", lastLoginAt: ""
});
assert.equal(permissionService.roleOf(user("chi-huy")), "political_officer");
assert.equal(permissionService.roleOf(user("leader")), "leader");
assert.equal(permissionService.roleOf(user("khong-ro")), "guest");
assert.equal(permissionService.canAccessRoute(user("member"), "admin"), false);
assert.equal(permissionService.canAccessRoute(user("leader"), "admin"), true);
assert.equal(permissionService.canAccessRoute(user("instructor"), "reports"), true);
assert.deepEqual(adminNav,
  ["Tổng quan", "Tổ chức giáo dục", "Kiểm tra", "Người học", "Chất lượng", "Báo cáo", "Quản trị"]);
assert.equal(adminNav.length, 7);
assert.ok(!adminNav.some(label => /kế hoạch|nghị quyết/i.test(label)));
assert.deepEqual(permissionService.adminSectionsFor(user("admin")),
  ["overview", "education", "exams", "force", "quality", "reports", "system"]);
assert.deepEqual(permissionService.adminSectionsFor(user("leader")),
  ["overview", "exams", "force", "quality", "reports"]);
assert.deepEqual(permissionService.adminSectionsFor(user("political_officer")),
  ["overview", "education", "exams", "force", "quality", "reports"]);
assert.deepEqual(permissionService.adminSectionsFor(user("member")), []);
assert.equal(permissionService.canManageMilitiaForce(user("leader")), true);
assert.equal(permissionService.canManageMilitiaForce(user("instructor")), false);

// --- User từ Apps Script giữ leader, chi-huy cũ thành chính trị viên
assert.equal(normalizeMilitiaUser({ id: "1", username: "a", role: "leader" }).role, UserRole.LEADER);
assert.equal(normalizeMilitiaUser({ id: "2", username: "b", role: "chi-huy" }).role, UserRole.POLITICAL_OFFICER);

// --- Import: leader tường minh + suy từ chức vụ chỉ huy trưởng; vai trò lạ lỗi
const importRows = validateMilitiaImport([
  ["Họ và tên", "Tên đăng nhập", "Nhóm lực lượng", "Chức vụ", "Vai trò"],
  ["Người Một", "nguoimot", "Lực lượng thường trực Ban CHQS", "Chỉ huy trưởng", "leader"],
  ["Người Hai", "nguoihai", "Lực lượng thường trực Ban CHQS", "Chỉ huy trưởng", ""],
  ["Người Ba", "nguoiba", "Lực lượng thường trực Ban CHQS", "Chính trị viên", "vai-tro-la"]
]);
assert.equal(importRows[0].role, "leader");
assert.equal(importRows[0].errors.length, 0);
assert.equal(importRows[1].role, "leader");
assert.ok(importRows[2].errors.some(error => error.includes("không hợp lệ")));

// --- Health backend cũ/v4 vs auth v5
const v4 = assessMilitiaServerHealth({ ok: true, build: "v4", categories: 4, villages: 12, actions: [] });
assert.equal(v4.ready, false);
assert.equal(v4.supportsBulkCreate, false);
assert.deepEqual(v4.missingActions, [...MILITIA_REQUIRED_ACTIONS]);
assert.match(v4.warnings.join(" "), /4\/6 nhóm/);
assert.match(v4.warnings.join(" "), /admin_militia_report/);
const v5 = assessMilitiaServerHealth({
  ok: true, build: "2026-12-23-phase01-remediation03-v5-role-leader",
  categories: 6, villages: 12, actions: [...MILITIA_REQUIRED_ACTIONS]
});
assert.equal(v5.ready, true);
assert.deepEqual(v5.missingActions, []);
assert.deepEqual(v5.warnings, []);
const bulkOnly = assessMilitiaServerHealth({
  ok: true, categories: 6, villages: 12, actions: ["admin_bulk_create_militia"]
});
assert.equal(bulkOnly.ready, true);
assert.ok(bulkOnly.missingActions.includes("admin_militia_report"));
assert.match(bulkOnly.warnings.join(" "), /chưa công bố action/);

// --- Mock leaderboard/myResults: lỗi cấu hình phải rõ, không rỗng im lặng
const unsupportedLeaderboard = normalizeMockLeaderboard(
  { ok: false, error: "mock_result_sheet_not_configured" },
  { scope: "user", bank: "mock_LLTT_x" }
) as any;
assert.equal(unsupportedLeaderboard.unsupported, true);
assert.equal(unsupportedLeaderboard.errorCode, "mock_result_sheet_not_configured");
assert.throws(() => normalizeMockResults({ ok: false, error: "unknown_action" }), /chưa trả được kết quả/);
assert.equal(normalizeMockLeaderboard({ ok: true, items: [] }, { scope: "user", bank: "mock_LLTT_x" }).items.length, 0);

// --- App entry: shell chỉ ở route admin, quản lý vào thẳng khi route mặc định
const app = read("src/App.tsx");
assert.match(app, /enterManagementHomeIfDefaultRoute/);
assert.match(app, /isAdminRole && activeTab === "admin"/);
assert.doesNotMatch(app, /if \(isAdminRole && !previewAsLearner\) \{\s*return \(\s*<AdminCommandShell/);
for (const file of ["src/App.tsx", "src/services/authService.ts", "src/services/permissionService.ts", "src/services/apiClient.ts"]) {
  assert.doesNotMatch(read(file), /demo|backdoor/i, `${file} must not contain demo/backdoor entry`);
}

// --- Apps Script: cú pháp .gs + hợp đồng patch
for (const file of fs.readdirSync(new URL("../docs/apps-script", import.meta.url))) {
  if (!file.endsWith(".gs")) continue;
  const source = read(`docs/apps-script/${file}`);
  new vm.Script(source, { filename: file }); // parse-only, không thực thi
}
const authGs = read("docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs");
assert.match(authGs, /function normalizeRole_/);
assert.match(authGs, /'leader','commander','lanh_dao','chi_huy_truong'/);
assert.match(authGs, /function storedRole_/);
assert.doesNotMatch(authGs, /'Vai trò':row\.role === 'political_officer' \? 'chi-huy'/);
assert.match(authGs, /roles:\['admin','political_officer','instructor','leader','member'\]/);
const submitGs = read("docs/apps-script/KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs");
assert.match(submitGs, /attempt_id_conflict/);
assert.match(submitGs, /result_sheet_header_mismatch/);
assert.match(submitGs, /correct \+ wrong \+ skip !== total/);
const mockGs = read("docs/apps-script/THI_THU_LEADERBOARD_LLTT_PATCH.gs");
assert.match(mockGs, /MOCK_LLTT_/);
assert.match(mockGs, /mock_result_sheet_not_configured/);
assert.match(mockGs, /legacyRowsIncluded/);
assert.match(mockGs, /handleMockLeaderboard_/);
const readme = read("docs/apps-script/README.md");
assert.match(readme, /không tự deploy Apps Script/);
assert.match(readme, /Thiếu source gốc/);
assert.match(readme, /Rollback/);
assert.match(readme, /Privacy/);

console.log("admin-role-force: PASS");
