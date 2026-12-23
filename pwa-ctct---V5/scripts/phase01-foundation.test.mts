import assert from "node:assert/strict";
import fs from "node:fs";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  LoginRateLimiter,
  canAccessBusiness,
  isTokenPasswordVersionCurrent,
  passwordVersion
} from "../src/utils/authSessionPolicy";
import {
  isAllowedTemporaryPassword,
  isStrongPersonalPassword
} from "../src/utils/passwordPolicy";

let passed = 0;
const check = (name: string, fn: () => void | Promise<void>) =>
  Promise.resolve(fn()).then(() => { passed++; console.log(`PASS ${name}`); });

// Môi trường giả lập cục bộ, không ghi dữ liệu thật.
const secret = "phase01-local-test-secret-at-least-32-chars";
const user: any = {
  id: "u1", role: "member", accountStatus: "active",
  mustChangePassword: true,
  passwordChangedAt: "2026-12-23T10:00:00.100Z",
  passwordHash: await bcrypt.hash("123456", 12)
};
const sign = (u: any) => jwt.sign(
  { role: u.role, pwdv: passwordVersion(u.passwordChangedAt) },
  secret, { subject: u.id, expiresIn: "7d" }
);
const verifyCurrent = (token: string, u: any) => {
  const payload = jwt.verify(token, secret) as jwt.JwtPayload;
  return isTokenPasswordVersionCurrent(payload.pwdv, u.passwordChangedAt);
};

await check("đăng nhập lần đầu bằng mật khẩu khởi tạo", async () => {
  assert.equal(await bcrypt.compare("123456", user.passwordHash), true);
});
await check("chưa đổi mật khẩu thì không truy cập nghiệp vụ", () => {
  assert.equal(canAccessBusiness(user), false);
});
const firstToken = sign(user);
await check("đổi mật khẩu thành công và mật khẩu khởi tạo vô hiệu", async () => {
  assert.equal(isStrongPersonalPassword("MatKhauMoi123"), true);
  user.passwordHash = await bcrypt.hash("MatKhauMoi123", 12);
  user.mustChangePassword = false;
  // Cùng giây với token đầu, chỉ khác mili giây.
  user.passwordChangedAt = "2026-12-23T10:00:00.900Z";
  assert.equal(await bcrypt.compare("123456", user.passwordHash), false);
  assert.equal(await bcrypt.compare("MatKhauMoi123", user.passwordHash), true);
  assert.equal(canAccessBusiness(user), true);
});
await check("token cũ cấp cùng giây bị thu hồi, token mới hợp lệ", () => {
  assert.equal(verifyCurrent(firstToken, user), false);
  assert.equal(verifyCurrent(sign(user), user), true);
});
const secondToken = sign(user);
await check("admin đặt lại mật khẩu buộc đổi lại và thu hồi token cũ", async () => {
  user.passwordHash = await bcrypt.hash("123456", 12);
  user.mustChangePassword = true;
  user.passwordChangedAt = "2026-12-23T10:00:01.100Z";
  assert.equal(canAccessBusiness(user), false);
  assert.equal(verifyCurrent(secondToken, user), false);
});
await check("giới hạn đăng nhập sai liên tục", () => {
  let now = 1000;
  const limiter = new LoginRateLimiter(5, 15 * 60 * 1000, () => now);
  for (let i = 0; i < 5; i++) limiter.recordFailure("ip:user");
  assert.equal(limiter.isLimited("ip:user"), true);
  now += 15 * 60 * 1000 + 1;
  assert.equal(limiter.isLimited("ip:user"), false);
});
await check("người học không có vai trò admin và admin không dùng mật khẩu chung", () => {
  assert.notEqual(user.role, "admin");
  assert.equal(isAllowedTemporaryPassword("123456", true), true);
  assert.equal(isAllowedTemporaryPassword("123456", false), false);
});
await check("mật khẩu lưu dạng hash bcrypt, không phải văn bản thuần", () => {
  assert.match(user.passwordHash, /^\$2[aby]\$12\$/);
  assert.notEqual(user.passwordHash, "123456");
});

// Contract Apps Script chuẩn nằm trong repository, tái lập khi clone riêng lẻ.
const gs = fs.readFileSync(
  new URL("../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs", import.meta.url),
  "utf8"
);
await check("Apps Script trong repo chặn mustChangePassword và rate limit", () => {
  assert.match(gs, /actor\.mustChangePassword && !allowMustChangePassword/);
  assert.match(gs, /MUST_CHANGE_PASSWORD/);
  assert.match(gs, /LOGIN_MAX_FAILURES_ = 5/);
  assert.doesNotMatch(gs, /createDefaultAdmin/);
});
const server = fs.readFileSync(new URL("../server.ts", import.meta.url), "utf8");
await check("Express dùng pwdv và guard mustChangePassword", () => {
  assert.match(server, /pwdv: passwordVersion\(user\.passwordChangedAt\)/);
  assert.match(server, /isTokenPasswordVersionCurrent\(payload\?\.pwdv/);
  assert.ok((server.match(/mustChangePassword/g) || []).length >= 4);
});
console.log(`Phase 01 behavior checks passed: ${passed}/${passed}.`);
