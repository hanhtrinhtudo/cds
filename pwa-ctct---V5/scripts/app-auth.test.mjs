import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const server = read("server.ts");
const schema = read("schema.sql");
const seed = read("seed.sql");
const frontend = [
  read("src/services/apiClient.ts"),
  read("src/services/authService.ts"),
  read("src/components/Auth.tsx")
].join("\n");
const userRepository = read("src/db/repositories/userRepository.ts");
const provisioningDoc = read("docs/real-account-provisioning.md");

assert.match(schema, /CREATE TABLE IF NOT EXISTS users\s*\(/);
assert.match(schema, /id UUID PRIMARY KEY DEFAULT gen_random_uuid\(\)/);
assert.match(schema, /unit_id UUID REFERENCES units\(id\)/);
assert.match(schema, /password_hash TEXT NOT NULL/);
assert.match(schema, /account_status TEXT NOT NULL DEFAULT 'pending' CHECK/);
assert.match(schema, /must_change_password BOOLEAN NOT NULL DEFAULT false/);
assert.doesNotMatch(schema, /users_profile/);

assert.match(server, /bcrypt\.hash\(password, 12\)/);
assert.match(server, /bcrypt\.compare\(password, authUser\.passwordHash\)/);
assert.match(server, /jwt\.sign\(/);
assert.match(server, /jwt\.verify\(/);
assert.match(server, /algorithms: \["HS256"\]/);
assert.match(server, /accountStatus: user\.accountStatus/);
assert.match(server, /expiresIn: JWT_EXPIRES_IN/);
assert.match(server, /const JWT_EXPIRES_IN = "7d"/);
assert.match(server, /req\.user =/);
assert.match(server, /\/api\/users\/:id\/reactivate/);
assert.match(server, /\/api\/users\/:id\/reset-password/);
assert.match(server, /\/api\/users\/:id\/change-role/);
assert.doesNotMatch(server, /dev-only-change-me-jwt-secret/);
assert.doesNotMatch(`${server}\n${frontend}`, /supabase\.auth|auth\.admin/);
assert.doesNotMatch(frontend, /SUPABASE_SERVICE_ROLE_KEY|JWT_SECRET/);
assert.match(userRepository, /const LEGACY_USER_COLUMNS =\s*"id,full_name,email,phone,unit_id,role,account_status,must_change_password,created_at,updated_at,last_login_at"/);
assert.match(userRepository, /username,birth_year,village_id,village_name,militia_category,force_status/);
assert.match(userRepository, /password_changed_at,management_scopes,force_history/);
assert.doesNotMatch(userRepository.match(/const USER_COLUMNS = ([^;]+)/)?.[1] || "", /password_hash/);

assert.doesNotMatch(seed, /INSERT INTO users|example\.com/);
console.log("App-managed auth checks passed.");

assert.match(server, /canManageAccountStatus/);
assert.match(server, /actor\.user\.role === UserRole\.POLITICAL_OFFICER/);
assert.match(server, /target\.role === UserRole\.MEMBER/);
assert.match(frontend, /Chức năng này chưa được nối với hệ thống tài khoản Apps Script/);
assert.match(frontend, /\["instructor", "giang-vien", "giảng viên"\]\.includes\(normalized\)\) return "instructor"/);
assert.match(provisioningDoc, /Đăng ký công khai chỉ tạo tài khoản người học/);
assert.match(provisioningDoc, /Chỉ quản trị viên hiện hữu/);
