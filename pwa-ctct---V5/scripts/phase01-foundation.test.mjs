import assert from "node:assert/strict";
import fs from "node:fs";
const read=(f)=>fs.readFileSync(new URL(`../${f}`,import.meta.url),"utf8");
const server=read("server.ts");
const gs=fs.readFileSync(new URL("../../../../files/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs",import.meta.url),"utf8");
// Express: mustChange blocked in all guards, rate limit, bcrypt, token revocation, admin shared guard
assert.match(server,/LOGIN_MAX_ATTEMPTS = 5/);
assert.match(server,/bcrypt\.hash\(password, 12\)/);
assert.match(server,/issuedAt < changedAt - 1000/);
assert.match(server,/hasMilitiaFields && role !== UserRole\.ADMIN/);
assert.match(server,/targetUser\.role !== UserRole\.ADMIN/);
assert.match(server,/bulkRole !== UserRole\.ADMIN/);
for(const g of ["requireRole","requireActiveUser","requireActiveMember","requireMilitiaScope"])
  assert.ok(server.includes(g),g);
assert.ok((server.match(/user\.mustChangePassword/g)||[]).length>=3);
assert.ok((server.match(/actor\.user\.mustChangePassword/g)||[]).length>=1);
// Apps Script
assert.doesNotMatch(gs,/Math\.random/);
assert.match(gs,/Utilities\.getUuid\(\)\.replace/);
assert.match(gs,/function requireActor_\(token, allowMustChangePassword\)/);
assert.match(gs,/actor\.mustChangePassword && !allowMustChangePassword/);
assert.match(gs,/requireActor_\(body\.token, true\)/);
assert.match(gs,/MUST_CHANGE_PASSWORD/);
assert.match(gs,/LOGIN_MAX_FAILURES_ = 5/);
assert.match(gs,/CacheService\.getScriptCache/);
assert.match(gs,/admin vận hành chính thức không được dùng mật khẩu khởi tạo chung/);
assert.doesNotMatch(gs,/counts:\{users:/);
assert.match(gs,/mustChangePassword:true/);
assert.match(gs,/revokeSessions_\(target\.id, ''\)/);
assert.match(gs,/hashPassword_\(/);
assert.doesNotMatch(gs,/createDefaultAdmin/);
console.log("Phase 01 foundation/security checks passed.");
