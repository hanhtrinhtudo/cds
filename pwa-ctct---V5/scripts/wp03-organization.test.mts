import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  normalizeOrganization,
  normalizeOrganizationAliasRecord,
  normalizeOrganizationStats,
} from "../src/services/organizationService.ts";

// Behavioral test of the Apps Script TEST organization domain + register
// lock, executed against the real .gs source with an in-memory Sheets fake.
// This is local evidence only; live TEST still needs owner redeploy.

class FakeRange {
  constructor(private sheet: FakeSheet, private row: number, private col: number,
    private numRows: number, private numCols: number) {}
  getValues() {
    return Array.from({ length: this.numRows }, (_, r) =>
      Array.from({ length: this.numCols }, (_, c) =>
        this.sheet.values[this.row - 1 + r]?.[this.col - 1 + c] ?? ""));
  }
  getDisplayValues() { return this.getValues().map(row => row.map(v => String(v ?? ""))); }
  setValues(values: any[][]) {
    values.forEach((row, r) => row.forEach((value, c) => {
      const ri = this.row - 1 + r, ci = this.col - 1 + c;
      while (this.sheet.values.length <= ri) this.sheet.values.push([]);
      this.sheet.values[ri][ci] = value;
    }));
    return this;
  }
  setValue(value: any) { return this.setValues([[value]]); }
  createTextFinder(text: string) {
    const sheet = this.sheet, col = this.col, startRow = this.row;
    return {
      matchEntireCell() { return this; },
      findNext() {
        for (let r = startRow - 1; r < sheet.values.length; r++)
          if (String(sheet.values[r]?.[col - 1] ?? "") === text)
            return { getRow: () => r + 1 };
        return null;
      },
    };
  }
}
class FakeSheet {
  values: any[][] = [];
  constructor(public name: string) {}
  getLastRow() {
    let last = this.values.length;
    while (last > 0 && !(this.values[last - 1] || []).some(v => v !== "" && v != null)) last--;
    return last;
  }
  getLastColumn() {
    return this.values.reduce((max, row) => {
      let last = row.length;
      while (last > 0 && (row[last - 1] === "" || row[last - 1] == null)) last--;
      return Math.max(max, last);
    }, 0);
  }
  getRange(row: number, col: number, numRows = 1, numCols = 1) {
    return new FakeRange(this, row, col, numRows, numCols);
  }
  getDataRange() {
    return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
  }
  appendRow(row: any[]) { this.values.push([...row]); return this; }
  setFrozenRows() { return this; }
}
class FakeSpreadsheet {
  sheets = new Map<string, FakeSheet>();
  getSheetByName(name: string) { return this.sheets.get(name) || null; }
  insertSheet(name: string) {
    const sheet = new FakeSheet(name);
    this.sheets.set(name, sheet);
    return sheet;
  }
  getId() { return "test-spreadsheet"; }
  rename() {}
}
const ss = new FakeSpreadsheet();
const seedSheet = (name: string, headers: string[], rows: Record<string, any>[] = []) => {
  const sheet = ss.insertSheet(name);
  sheet.appendRow(headers);
  for (const row of rows) sheet.appendRow(headers.map(h => row[h] ?? ""));
  return sheet;
};
const userHeaders = ["ID", "Họ và tên", "Tài khoản", "Đơn vị", "Vai trò", "Trạng thái",
  "Mật khẩu (băm)", "Muối", "Ngày tạo", "Cập nhật", "email", "phone", "birthYear",
  "villageId", "villageName", "militiaCategory", "forceStatus", "position",
  "joinedForceAt", "note", "mustChangePassword", "passwordChangedAt",
  "managementScopes", "forceHistory", "activationStatus", "handoverConfirmedAt",
  "handoverConfirmedBy", "activationExpiresAt", "activationCodeHash",
  "activationCodeSalt", "isPartyMember"];
const now = "2026-12-27T00:00:00.000Z";
const user = (id: string, unit: string, role: string, status = "active") => ({
  ID: id, "Họ và tên": `TEST ${id}`, "Tài khoản": id, "Đơn vị": unit,
  "Vai trò": role, "Trạng thái": status, "Ngày tạo": now, "Cập nhật": now,
  mustChangePassword: false, managementScopes: "[]", forceHistory: "[]",
});
seedSheet("Người dùng", userHeaders, [
  user("admin1", "Ban CHQS xã Yên Thế", "admin"),
  user("po1", "Ban CHQS xã Yên Thế", "political_officer"),
  user("h1", "Phòng Hậu cần - Kỹ thuật", "member"),
  user("y1", "Ban CHQS xã Yên Thế", "member"),
  user("t1", "Phòng Tham mưu", "member"),
  user("u9", "Đơn vị lạ", "member", "pending"),
]);
seedSheet("Phiên đăng nhập", ["Token", "UserID", "Hết hạn", "IP", "UA", "Tạo lúc"], [
  { Token: "admin-token", UserID: "admin1", "Hết hạn": "2999-01-01T00:00:00.000Z" },
  { Token: "po-token", UserID: "po1", "Hết hạn": "2999-01-01T00:00:00.000Z" },
  { Token: "h1-token", UserID: "h1", "Hết hạn": "2999-01-01T00:00:00.000Z" },
]);
seedSheet("Nhật ký hành vi", ["Thời điểm", "UserID", "Tài khoản", "Sự kiện", "Chi tiết JSON", "IP", "UA"]);
// Legacy patch state: wrong parents + duplicate Yên Thế row must reconcile.
const orgHeaders = ["OrganizationID", "ParentOrganizationID", "Level", "Path", "Code",
  "CanonicalName", "DisplayName", "ShortName", "OrganizationType", "ScopeLevel",
  "Status", "SortOrder", "CreatedAt", "UpdatedAt"];
seedSheet("Organizations", orgHeaders, [
  { OrganizationID: "ORG_YENTHE", ParentOrganizationID: "ORG_PTKV3", Level: 4,
    Path: "ORG_QK1/ORG_BCHQS_BN/ORG_PTKV3/ORG_YENTHE", Code: "YENTHE",
    CanonicalName: "Ban CHQS xã Yên Thế", DisplayName: "Ban CHQS xã Yên Thế",
    ShortName: "Yên Thế", OrganizationType: "COMMUNE_COMMAND", ScopeLevel: "COMMUNE",
    Status: "active", SortOrder: 40, CreatedAt: now, UpdatedAt: now },
  { OrganizationID: "ORG_BCHQS_XA", ParentOrganizationID: "ORG_YENTHE", Level: 5,
    Path: "x", Code: "BCHQS_XA", CanonicalName: "Ban CHQS xã Yên Thế",
    DisplayName: "Ban CHQS xã Yên Thế", ShortName: "BCHQS xã",
    OrganizationType: "COMMUNE_COMMAND", ScopeLevel: "COMMUNE",
    Status: "active", SortOrder: 80, CreatedAt: now, UpdatedAt: now },
  { OrganizationID: "ORG_HCKT", ParentOrganizationID: "ORG_YENTHE", Level: 5,
    Path: "x", Code: "HCKT", CanonicalName: "Phòng HC-KT", DisplayName: "Phòng HC-KT",
    ShortName: "HC-KT", OrganizationType: "DEPARTMENT", ScopeLevel: "DEPARTMENT",
    Status: "active", SortOrder: 70, CreatedAt: now, UpdatedAt: now },
]);
const resultHeaders = ["ResultID", "AttemptID", "ExamID", "UserID", "AssessmentType",
  "Score", "Correct", "Wrong", "Skip", "Total", "Classification", "AnswersJSON",
  "SubmittedAt", "GradedByBackend", "QuestionIDsJSON", "SnapshotJSON",
  "RemediationAssignmentID", "BaselineAttemptID", "Status"];
seedSheet("assessment_results", resultHeaders, [
  { ResultID: "result-h1", AttemptID: "attempt-h1", ExamID: "exam-hckt", UserID: "h1",
    AssessmentType: "official", Score: 8, SubmittedAt: "2026-12-10T08:00:00.000Z",
    GradedByBackend: true, Status: "" },
  { ResultID: "result-y1", AttemptID: "attempt-y1", ExamID: "exam-yen", UserID: "y1",
    AssessmentType: "official", Score: 5, SubmittedAt: "2026-12-10T08:00:00.000Z",
    GradedByBackend: true, Status: "" },
]);

const properties = new Map([["SS_ID", "test-spreadsheet"]]);
const context: any = {
  console,
  PropertiesService: { getScriptProperties: () => ({
    getProperty: (k: string) => properties.get(k) || null,
    setProperty: (k: string, v: string) => properties.set(k, v),
  }) },
  SpreadsheetApp: {
    openById: () => ss, open: () => ss, create: () => ss, flush: () => {},
  },
  DriveApp: {
    getFilesByName: () => ({ hasNext: () => false, next: () => null }),
    getFileById: () => { throw new Error("not used"); },
    getFolderById: () => { throw new Error("not used"); },
    createFolder: () => { throw new Error("not used"); },
  },
  LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
  CacheService: { getScriptCache: () => ({ get: () => null, put: () => {}, remove: () => {} }) },
  ContentService: {
    MimeType: { JSON: "application/json" },
    createTextOutput: (text: string) => ({
      text, setMimeType() { return this; }, getContent() { return this.text; },
    }),
  },
  Utilities: {
    DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
    computeDigest: (_algo: string, text: string) =>
      [...createHash("sha256").update(String(text)).digest()],
    getUuid: () => randomUUID(),
    formatDate: () => "20261227-000000",
    base64Decode: (s: string) => [...Buffer.from(s, "base64")],
    base64Encode: (bytes: number[]) => Buffer.from(bytes).toString("base64"),
    newBlob: () => ({}),
  },
  Session: { getScriptTimeZone: () => "Asia/Ho_Chi_Minh" },
  Logger: { log: () => {} },
};
vm.createContext(context);
const gs = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
vm.runInContext(gs, context, { filename: "CDS_PHASE02_TEST_APPS_SCRIPT.gs" });
const call = (action: string, token = "admin-token", payload: any = {}) => {
  const out = context.doPost({
    parameter: {},
    postData: { contents: JSON.stringify({ action, token, ...payload }) },
  });
  return JSON.parse(out.getContent());
};
const flatten = (nodes: any[]): any[] => nodes.flatMap(n => [n, ...flatten(n.children || [])]);

const health = call("system.health", "");
assert.equal(health.ok, true);
for (const action of ["organization_tree", "organization_stats", "organization_alias_list",
  "organization_alias_add", "organization_members", "admin_migrate_user_organizations"])
  assert.ok(health.actions.includes(action), `health lists ${action}`);

const tree = call("organization_tree");
assert.equal(tree.ok, true, JSON.stringify(tree));
const flat = flatten(tree.tree);
assert.equal(flat.length, 10, "canonical organization tree, no duplicate Yên Thế");
const byId = Object.fromEntries(flat.map((o: any) => [o.organizationId, o]));
assert.equal(byId.ORG_YENTHE.parentOrganizationId, "ORG_BCHQS_BN");
assert.equal(byId.ORG_HCKT.parentOrganizationId, "ORG_PTKV3");
assert.equal(byId.ORG_HCKT.canonicalName, "Phòng HC-KT");
assert.ok(!byId.ORG_BCHQS_XA, "legacy duplicate retired");

const statsBefore = call("organization_stats");
assert.equal(statsBefore.items.find((s: any) => s.organizationId === "ORG_HCKT").memberCount, 0);

const officerSync = call("admin_migrate_user_organizations", "po-token");
assert.equal(officerSync.ok, false, "non-admin cannot run organization sync");
assert.match(officerSync.error, /admin hệ thống/);

const sync1 = call("admin_migrate_user_organizations");
assert.equal(sync1.ok, true, JSON.stringify(sync1));
assert.equal(sync1.createdLinks, 5);
assert.equal(sync1.updatedLinks, 0);
assert.deepEqual(sync1.unresolvedUnits, ["Đơn vị lạ"]);
const sync2 = call("admin_migrate_user_organizations");
assert.equal(sync2.createdLinks, 0, "sync retry creates no duplicate links");
assert.equal(sync2.updatedLinks, 0);
assert.equal(sync2.skippedExisting, 5);

const stats = call("organization_stats");
const stat = (id: string) => stats.items.find((s: any) => s.organizationId === id);
assert.deepEqual([stat("ORG_HCKT").memberCount, stat("ORG_HCKT").activeCount], [1, 1]);
assert.equal(stat("ORG_YENTHE").memberCount, 3);
assert.equal(stat("ORG_THAMMUU").memberCount, 1);
assert.equal(stat("ORG_TUDO").memberCount, 0, "unresolved user is not falsely linked");

const members = call("organization_members", "admin-token", { organizationId: "ORG_HCKT" });
assert.deepEqual(members.items.map((u: any) => u.id), ["h1"]);
assert.equal(call("organization_members", "po-token", { organizationId: "ORG_HCKT" }).ok, false,
  "manager outside unit cannot list HC-KT members");
assert.equal(call("organization_members", "po-token", { organizationId: "ORG_YENTHE" }).total, 3);
assert.equal(call("organization_tree", "h1-token").ok, false, "learner cannot read admin org domain");

const resolved = call("organization_resolve", "admin-token", { input: "Phòng Hậu cần - Kỹ thuật" });
assert.equal(resolved.result.organizationId, "ORG_HCKT");
const aliasConflict = call("organization_alias_add", "admin-token",
  { alias: "Phòng HC-KT", organizationId: "ORG_YENTHE" });
assert.equal(aliasConflict.ok, false);
assert.match(aliasConflict.error, /ORGANIZATION_ALIAS_CONFLICT/);
const aliasAdd = call("organization_alias_add", "admin-token",
  { alias: "Hậu cần kỹ thuật xã", organizationId: "ORG_HCKT" });
assert.equal(aliasAdd.ok, true, JSON.stringify(aliasAdd));
assert.equal(call("organization_alias_add", "admin-token",
  { alias: "Hậu cần kỹ thuật xã", organizationId: "ORG_HCKT" }).idempotent, true);

// Unit change moves the single primary link; changing back reactivates it.
const usersSheet = ss.getSheetByName("Người dùng")!;
const unitCol = userHeaders.indexOf("Đơn vị");
const h1Row = usersSheet.values.findIndex(r => r[0] === "h1");
usersSheet.values[h1Row][unitCol] = "Ban CHQS xã Yên Thế";
const syncMove = call("admin_migrate_user_organizations");
assert.equal(syncMove.createdLinks, 1);
assert.ok(syncMove.updatedLinks >= 1);
assert.equal(call("organization_stats").items
  .find((s: any) => s.organizationId === "ORG_HCKT").memberCount, 0);
usersSheet.values[h1Row][unitCol] = "Phòng HC-KT";
call("admin_migrate_user_organizations");
assert.equal(call("organization_stats").items
  .find((s: any) => s.organizationId === "ORG_HCKT").memberCount, 1);

// Register lock: HC-KT 2026-12 locks, Yên Thế same period stays open/writable.
const upsert = (record: any, expectedVersion?: number) =>
  call("quality_record_upsert", "admin-token", { record, expectedVersion });
const regH = upsert({ id: "reg-h1", type: "register", learnerId: "h1", status: "open",
  payload: { learnerId: "h1", sourceRef: "result-h1", period: "2026-12" } });
assert.equal(regH.ok, true, JSON.stringify(regH));
assert.equal(regH.record.unit, "Phòng HC-KT");
const lockedH = upsert({ id: "reg-h1", type: "register", learnerId: "h1", status: "locked",
  payload: regH.record.payload }, regH.record.version);
assert.equal(lockedH.ok, true, JSON.stringify(lockedH));
assert.equal(lockedH.record.status, "locked");
const adjustLocked = upsert({ id: "reg-h1", type: "register", learnerId: "h1", status: "locked",
  payload: { ...lockedH.record.payload, result: "Giỏi", adjustmentBasis: "QĐ muộn" } },
  lockedH.record.version);
assert.equal(adjustLocked.ok, false);
assert.match(adjustLocked.error, /REGISTER_LOCKED/);
// INS03-D/G Apps Script parity: locked period must not mask appeal source
// mismatch as REGISTER_LOCKED; a valid dossier may open, locked row intact.
const appealMismatch = upsert({ id: "ins-h1-mismatch", type: "inspection", learnerId: "h1",
  status: "prepared", payload: { kind: "appeal", learnerId: "h1", linkedRef: "result-y1",
    period: "2026-12", basis: "TEST phúc khảo sai liên kết" } });
assert.equal(appealMismatch.ok, false, JSON.stringify(appealMismatch));
assert.match(appealMismatch.error, /INSPECTION_SOURCE_MISMATCH/);
assert.doesNotMatch(appealMismatch.error, /REGISTER_LOCKED/);
const appealValid = upsert({ id: "ins-h1-valid", type: "inspection", learnerId: "h1",
  status: "prepared", payload: { kind: "appeal", learnerId: "h1", linkedRef: "result-h1",
    period: "2026-12", basis: "TEST phúc khảo hợp lệ kỳ đã khóa" } });
assert.equal(appealValid.ok, true, JSON.stringify(appealValid));
assert.equal(appealValid.record.payload.linkedType, "official_result");
const regY = upsert({ id: "reg-y1", type: "register", learnerId: "y1", status: "open",
  payload: { learnerId: "y1", sourceRef: "result-y1", period: "2026-12" } });
assert.equal(regY.ok, true, `Yên Thế register stays writable after HC-KT lock: ${JSON.stringify(regY)}`);
assert.equal(regY.record.status, "open");
assert.equal(regY.record.unit, "Ban CHQS xã Yên Thế");

// Frontend normalization accepts legacy PascalCase rows without losing fields.
assert.equal(normalizeOrganization({ OrganizationID: "ORG_HCKT", CanonicalName: "Phòng HC-KT",
  ParentOrganizationID: "ORG_PTKV3", Status: "active" }).organizationId, "ORG_HCKT");
assert.equal(normalizeOrganizationAliasRecord({ Alias: "HC-KT", OrganizationID: "ORG_HCKT" }).organizationId, "ORG_HCKT");
assert.equal(normalizeOrganizationStats({ OrganizationID: "ORG_HCKT", MemberCount: 2 }).memberCount, 2);

// UI guards: one failed org source must not blank the others; sync reloads.
const adminPanel = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
assert.match(adminPanel, /Promise\.allSettled\(\[\s*organizationService\.getOrganizationTree/);
assert.match(adminPanel, /if \(result\.ok\) await loadOrganizationDomain\(\)/);
const service = readFileSync(new URL("../src/services/organizationService.ts", import.meta.url), "utf8");
assert.ok(!service.includes("Using local organization tree fallback"),
  "backend failure must not be masked as a local organization tree");

console.log("WP03 ORGANIZATION SYNC + HC-KT LOCK PASS");
