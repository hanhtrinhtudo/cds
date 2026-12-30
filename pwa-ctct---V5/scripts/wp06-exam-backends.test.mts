// WP-06 Kiểm tra/Thi thử backends: vm harness with fake Sheets/Drive.
// Runs the real doGet/doPost of docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs and
// THI_THU_APPS_SCRIPT.gs against synthetic TEST data only (no network, no
// Production IDs): register/load/submit/grade/view own results, duplicate
// submit protection, auth identity (results are NOT readable by name+unit
// alone), bank-folder allowlist, DQTV/LLTT separation and leaderboards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHash } from "node:crypto";

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.equal(a, b, msg); n++; };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ---------------- Fake Sheets ----------------
class FakeRange {
  constructor(private sheet: FakeSheet, private row: number, private col: number,
    private rows: number, private cols: number) {}
  getValues() {
    const out: any[][] = [];
    for (let r = 0; r < this.rows; r++) {
      const line: any[] = [];
      for (let c = 0; c < this.cols; c++)
        line.push(this.sheet.data[this.row - 1 + r]?.[this.col - 1 + c] ?? "");
      out.push(line);
    }
    return out;
  }
  setValues(values: any[][]) {
    values.forEach((line, r) => line.forEach((v, c) => {
      const ri = this.row - 1 + r, ci = this.col - 1 + c;
      while (this.sheet.data.length <= ri) this.sheet.data.push([]);
      this.sheet.data[ri][ci] = v;
    }));
    return this;
  }
  setValue(v: any) { return this.setValues([[v]]); }
  clearContent() {
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++)
        if (this.sheet.data[this.row - 1 + r]) this.sheet.data[this.row - 1 + r][this.col - 1 + c] = "";
    return this;
  }
  setBackgrounds() { return this; }
  setFontColors() { return this; }
  setFontWeight() { return this; }
  setFontWeights() { return this; }
  setWrap() { return this; }
  setVerticalAlignment() { return this; }
  setHorizontalAlignment() { return this; }
  setHorizontalAlignments() { return this; }
  setNumberFormat() { return this; }
}
class FakeSheet {
  data: any[][] = [];
  parent: FakeSpreadsheet | null = null;
  constructor(public name: string, rows: any[][] = []) {
    this.data = rows.map((r) => [...r]);
  }
  getName() { return this.name; }
  setName(name: string) {
    if (this.parent) { this.parent.sheets.delete(this.name); this.parent.sheets.set(name, this); }
    this.name = name; return this;
  }
  getParent() { return this.parent; }
  copyTo(ss: FakeSpreadsheet) {
    const copy = new FakeSheet(`Copy of ${this.name}`, this.data);
    copy.parent = ss; ss.sheets.set(copy.name, copy); return copy;
  }
  getLastRow() {
    let last = 0;
    this.data.forEach((r, i) => { if (r.some((v) => v !== "" && v != null)) last = i + 1; });
    return last;
  }
  getLastColumn() { return Math.max(0, ...this.data.map((r) => r.length)); }
  getRange(row: number, col: number, rows = 1, cols = 1) {
    return new FakeRange(this, row, col, rows, cols);
  }
  getDataRange() {
    return new FakeRange(this, 1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1));
  }
  appendRow(row: any[]) { this.data.push([...row]); }
  setFrozenRows() {}
  insertRows(at: number, count: number) {
    for (let i = 0; i < count; i++) this.data.splice(at - 1, 0, []);
  }
  autoResizeColumn() {}
  createTextFinder(text: string) {
    const sheet = this;
    return {
      matchEntireCell() { return this; },
      findNext() {
        return sheet.data.some((r) => r.some((v) => String(v) === text)) ? {} : null;
      },
    };
  }
}
class FakeSpreadsheet {
  sheets = new Map<string, FakeSheet>();
  name: string;
  constructor(public id: string, sheets: Record<string, any[][]> = {}) {
    this.name = `${id} TEST`;
    for (const [name, rows] of Object.entries(sheets)) {
      const sh = new FakeSheet(name, rows); sh.parent = this; this.sheets.set(name, sh);
    }
  }
  getSheetByName(name: string) { return this.sheets.get(name) || null; }
  insertSheet(name: string) {
    const sh = new FakeSheet(name); sh.parent = this;
    this.sheets.set(name, sh);
    return sh;
  }
  getSheets() { return [...this.sheets.values()]; }
  getName() { return this.name; }
  getId() { return this.id; }
}

// ---------------- Fake Drive ----------------
const iterator = (items: any[]) => {
  let i = 0;
  return { hasNext: () => i < items.length, next: () => items[i++] };
};
class FakeFile {
  parents: FakeFolder[] = [];
  sheetRows: any[][] | null = null;
  constructor(public id: string, public name: string, public mime: string,
    public content = "") {}
  getId() { return this.id; }
  getName() { return this.name; }
  getMimeType() { return this.mime; }
  getLastUpdated() { return new Date("2026-12-28T00:00:00Z"); }
  getBlob() { return { getDataAsString: () => this.content }; }
  getParents() { return iterator(this.parents); }
  isTrashed() { return false; }
}
class FakeFolder {
  files: FakeFile[] = [];
  folders: FakeFolder[] = [];
  constructor(public id: string, public name: string) {}
  getId() { return this.id; }
  getName() { return this.name; }
  addFile(file: FakeFile) { file.parents.push(this); this.files.push(file); return file; }
  addFolder(folder: FakeFolder) { this.folders.push(folder); return folder; }
  getFiles() { return iterator(this.files); }
  getFolders() { return iterator(this.folders); }
  getFilesByName(name: string) { return iterator(this.files.filter((f) => f.name === name)); }
  getFilesByType(mime: string) { return iterator(this.files.filter((f) => f.mime === mime)); }
}

interface World {
  spreadsheets: Map<string, FakeSpreadsheet>;
  folders: Map<string, FakeFolder>;
  files: Map<string, FakeFile>;
  properties: Record<string, string>;
  activeSpreadsheet: FakeSpreadsheet | null;
  trashed: string[];
}
const newWorld = (): World => ({
  spreadsheets: new Map(), folders: new Map(), files: new Map(),
  properties: {}, activeSpreadsheet: null, trashed: [],
});
const registerFile = (w: World, f: FakeFile) => { w.files.set(f.id, f); return f; };

function loadBackend(file: string, w: World) {
  const pad = (v: number) => String(v).padStart(2, "0");
  const context: any = {
    console,
    ContentService: {
      MimeType: { JSON: "application/json", TEXT: "text/plain" },
      createTextOutput: (content: string) => ({
        content, mime: "",
        setMimeType(m: string) { this.mime = m; return this; },
        getContent() { return this.content; },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k: string) => w.properties[k] ?? null }),
    },
    SpreadsheetApp: {
      openById: (id: string) => {
        const ss = w.spreadsheets.get(id);
        if (!ss) throw new Error(`spreadsheet_not_found:${id}`);
        return ss;
      },
      getActiveSpreadsheet: () => w.activeSpreadsheet,
    },
    DriveApp: {
      getFolderById: (id: string) => {
        const f = w.folders.get(id);
        if (!f) throw new Error(`folder_not_found:${id}`);
        return f;
      },
      getFilesByName: (name: string) => iterator([...w.files.values()].filter((f) => f.name === name)),
      getFileById: (id: string) => {
        const f = w.files.get(id);
        if (f) return f;
        const ss = w.spreadsheets.get(id);
        if (!ss) throw new Error(`file_not_found:${id}`);
        return { getId: () => id, getName: () => ss.getName(),
          getLastUpdated: () => new Date(),
          makeCopy: (name: string) => { const copyId = `copy-${name}`;
            const copy = new FakeSpreadsheet(copyId); copy.name = name;
            for (const sh of ss.getSheets()) { const c = new FakeSheet(sh.name, sh.data); c.parent = copy; copy.sheets.set(c.name, c); }
            w.spreadsheets.set(copyId, copy);
            const file = new FakeFile(copyId, name, "application/vnd.google-apps.spreadsheet");
            w.files.set(copyId, file); return file; } };
      },
    },
    Drive: {
      Files: {
        list: (req: any) => {
          const folderId = String(req.q).match(/'([^']+)' in parents/)?.[1] || "";
          const folder = w.folders.get(folderId);
          return {
            items: (folder?.files || []).map((f) => ({
              id: f.id, title: f.name, mimeType: f.mime,
            })),
          };
        },
        copy: (_meta: any, fileId: string) => {
          const src = w.files.get(fileId);
          if (!src?.sheetRows) throw new Error("copy_failed");
          const id = `tmp-${fileId}-${w.spreadsheets.size}`;
          w.spreadsheets.set(id, new FakeSpreadsheet(id, { "Câu hỏi": src.sheetRows }));
          return { id };
        },
        get: (fileId: string) => {
          const f = w.files.get(fileId);
          return { mimeType: f?.mime || "" };
        },
        trash: (id: string) => { w.trashed.push(id); },
      },
    },
    LockService: {
      getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
      getDocumentLock: () => ({ waitLock() {}, releaseLock() {} }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "SHA_256" }, Charset: { UTF_8: "UTF_8" },
      computeDigest: (_a: string, text: string) => [...createHash("sha256").update(String(text)).digest()],
      getUuid: () => "12345678-1234-1234-1234-123456789abc",
      parseCsv: (text: string) => text.trim().split(/\r?\n/).map((l) => l.split(",")),
      formatDate: (d: Date, _tz: string, pattern: string) => pattern
        .replace("yyyy", String(d.getFullYear()))
        .replace("MM", pad(d.getMonth() + 1))
        .replace("dd", pad(d.getDate()))
        .replace("HH", pad(d.getHours()))
        .replace("mm", pad(d.getMinutes()))
        .replace("ss", pad(d.getSeconds()))
        .replace("XXX", "+07:00"),
    },
    MimeType: {
      GOOGLE_SHEETS: "application/vnd.google-apps.spreadsheet",
      PDF: "application/pdf",
    },
  };
  vm.createContext(context);
  new vm.Script(read(file), { filename: file }).runInContext(context);
  const get = (parameter: Record<string, string>) => {
    const out = context.doGet({ parameter });
    try { return JSON.parse(out.getContent()); } catch { return out.getContent(); }
  };
  const post = (body: any, parameter: Record<string, string> = {}) => {
    const out = context.doPost({ parameter, postData: { contents: JSON.stringify(body) } });
    try { return JSON.parse(out.getContent()); } catch { return out.getContent(); }
  };
  return { context, get, post };
}

const authSpreadsheet = () => new FakeSpreadsheet("auth-test", {
  "Người dùng": [
    ["ID", "Họ và tên", "Tài khoản", "Đơn vị", "Vai trò", "Trạng thái", "Đối tượng", "forceStatus"],
    ["u1", "Học Viên A", "learner.a", "Phòng Chính trị", "member", "active", "DQTV", "active"],
    ["u2", "Học Viên B", "learner.b", "Phòng Tham mưu", "member", "active", "LLTT", "active"],
    ["u3", "=HACK", "learner.c", "Phòng Chính trị", "member", "active", "", "active"],
    ["u-admin", "Quản Trị", "admin.test", "Ban CHQS", "admin", "active", "", ""],
    ["u-mgr", "Chính Trị Viên", "manager.test", "Phòng Chính trị", "political_officer", "active", "", ""],
    ["u-left", "Đã Ra Lực Lượng", "learner.left", "Phòng Chính trị", "member", "active", "DQTV", "left_force"],
  ],
  "Phiên đăng nhập": [
    ["Token", "UserID", "Hết hạn"],
    ["tok-a", "u1", "2999-01-01T00:00:00.000Z"],
    ["tok-b", "u2", "2999-01-01T00:00:00.000Z"],
    ["tok-c", "u3", "2999-01-01T00:00:00.000Z"],
    ["tok-admin", "u-admin", "2999-01-01T00:00:00.000Z"],
    ["tok-mgr", "u-mgr", "2999-01-01T00:00:00.000Z"],
    ["tok-left", "u-left", "2999-01-01T00:00:00.000Z"],
    ["tok-expired", "u1", "2000-01-01T00:00:00.000Z"],
  ],
});

// ================= Kiểm tra chính thức =================
{
  const w = newWorld();
  w.properties = {
    KIEM_TRA_SHEET_ID: "exam-test",
    KIEM_TRA_PARENT_FOLDER_ID: "parent-test",
    KIEM_TRA_AUTH_SHEET_ID: "auth-test",
  };
  w.spreadsheets.set("auth-test", authSpreadsheet());
  const examSs = new FakeSpreadsheet("exam-test", {
    Banks: [
      ["bankId", "title", "folderId", "mode", "startAt", "endAt", "durationSec", "totalOverride", "disabled", "questionCount"],
      ["KT01", "Kiểm tra tháng 12", "folder-kt01", "exam", "", "", 1800, "", "", 3],
      ["KT02", "Kiểm tra đã đóng", "folder-kt02", "exam", "", "", 1800, "", "1", 3],
    ],
    Units: [["Đơn vị", "Quân số"], ["Phòng Chính trị", 10]],
    // R07: bảng cũ 11 cột (chưa có baselineAttemptId) + dòng lịch sử đã dùng.
    RetakeAuthorizations: [
      ["authorizationId","username","userId","bankId","target","status","createdAt","createdBy","reason","usedAttemptId","usedAt"],
      ["retake-old","learner.z","u9","KT01","","used","2026-12-01","admin.test","Cũ","att-old","2026-12-02"],
    ],
  });
  w.spreadsheets.set("exam-test", examSs);
  const parent = new FakeFolder("parent-test", "Ngân hàng kiểm tra TEST");
  w.folders.set(parent.id, parent);
  const csv = [
    "id,text,optA,optB,optC,optD,correct,topic",
    "1,Câu một,A1,B1,C1,D1,1,Chủ đề 1",
    "2,Câu hai,A2,B2,C2,D2,0,Chủ đề 1",
    "3,Câu ba,A3,B3,C3,D3,2,Chủ đề 2",
  ].join("\n");
  for (const [fid, name] of [["folder-kt01", "KT01 Kiểm tra"], ["folder-kt02", "KT02 Đã đóng"]] as const) {
    const folder = parent.addFolder(new FakeFolder(fid, name));
    w.folders.set(fid, folder);
    registerFile(w, folder.addFile(new FakeFile(`${fid}-q`, "questions.csv", "text/csv", csv)));
  }
  const api = loadBackend("docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs", w);

  const ktPing = api.get({ action: "ping" });
  eq(ktPing.ok, true, "KT ping");
  ok(ktPing.environment === "test" && ktPing.service === "kiem_tra"
    && ktPing.build === "WP06-live-evidence-v2"
    && ktPing.version === ktPing.build && ktPing.actions.includes("grantRetake"),
    `KT ping reports test/service/build/actions: ${JSON.stringify(ktPing)}`);
  eq(api.get({ action: "health" }).build, ktPing.build, "KT GET health build");
  eq(api.post({ action: "ping" }).build, ktPing.build, "KT POST ping build");
  eq(api.post({ action: "health" }).service, "kiem_tra", "KT POST health service");
  eq(api.get({ action: "scan" }).error, "unknown_action", "KT admin scan is not routed over HTTP");
  const ktReal = api.post({ action: "wp06.verify.realBackupRestore", token: "tok-admin",
    confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-kt01" });
  ok(ktReal.ok === true && ktReal.sourceUnchanged === true
    && ktReal.sourceChecksum === ktReal.backupChecksum
    && ktReal.backupChecksum === ktReal.restoredChecksum && ktReal.retakeRows >= 1,
    `KT real TEST backup copy/restore: ${JSON.stringify(ktReal).slice(0, 300)}`);
  eq(api.post({ action: "wp06.verify.realBackupRestore", token: "tok-a",
    confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-kt02" }).error,
    "forbidden", "KT real backup learner rejected");
  const banks = api.get({ action: "listBanks" });
  eq(banks.ok, true, `KT listBanks ok ${JSON.stringify(banks)}`);
  eq(banks.banks.length, 2, "KT listBanks returns both banks");
  ok(banks.banks.every((b: any) => b.folderId === ""), "KT listBanks does not leak folderId");
  eq(banks.banks.find((b: any) => b.bankId === "KT01").status, "open", "KT01 open");
  eq(banks.banks.find((b: any) => b.bankId === "KT02").status, "closed", "KT02 closed");

  eq(api.get({ action: "questions", bank: "KT01" }).error, "start_attempt_required",
    "KT GET questions closed (no unauthenticated answer leak)");
  eq(api.post({ action: "startAttempt", bankId: "KT01", attemptId: "att-kt-1" }).error, "auth_required",
    "KT startAttempt requires session");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "x" }).error,
    "invalid_attempt_id", "KT startAttempt requires valid attemptId");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT02", attemptId: "att-kt-closed" }).error,
    "bank_ended", "KT closed bank start refused");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "NOPE", attemptId: "att-kt-nope" }).error,
    "bank_not_found", "KT unknown bank start refused");
  const questions = api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-1" });
  eq(questions.ok, true, "KT startAttempt ok");
  eq(questions.questions.length, 3, "KT startAttempt total");
  eq(questions.attemptId, "att-kt-1", "KT server attempt id");
  ok(questions.questions.every((q: any) => q.correct === -1 && !("explanation" in q) && !("answer" in q)),
    "KT startAttempt never returns correct answers/explanations");
  const resumed = api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-other" });
  eq(resumed.attemptId, "att-kt-1", "KT second start resumes the server-managed in-progress attempt");
  eq(api.post({ action: "startAttempt", token: "tok-b", bankId: "KT01", attemptId: "att-kt-1" }).error,
    "attempt_id_conflict", "KT attemptId bound to account (cross-account start conflicts)");

  // Server snapshot grading: known bank answers by qid (csv correct column,
  // option permutation is server-side; snapshot in Attempts holds the key).
  const snapshot = JSON.parse(examSs.getSheetByName("Attempts")!.data[1][6]);
  const answers: Record<string, number[]> = {};
  snapshot.forEach((q: any, i: number) => {
    answers[String(q.id)] = [i < 2 ? q.correct : (q.correct + 1) % q.opts.length];
  });
  const submitBody = {
    action: "submit", token: "tok-a", attemptId: "att-kt-1", bankId: "KT01",
    userName: "Người Khác", userUnit: "Đơn vị khác", username: "learner.b",
    correct: 3, wrong: 0, skip: 0, total: 3, spentSec: 120, answers,
    extra: { target: "" },
  };
  const submitted = api.post(submitBody);
  eq(submitted.ok, true, "KT submit ok");
  eq(submitted.correct, 2, "KT server grading ignores forged correct=3");
  eq(submitted.pct, 67, "KT pct from server grading");
  const sum = examSs.getSheetByName("Results_SUM")!;
  eq(sum.getLastRow(), 2, "KT one SUM row written");
  eq(sum.data[1][3], "Học Viên A", "KT identity name from session, not payload");
  eq(sum.data[1][4], "learner.a", "KT identity username from session");
  eq(examSs.getSheetByName("Results_DET")!.getLastRow(), 4, "KT DET header + 3 detail rows");

  const duplicate = api.post(submitBody);
  eq(duplicate.duplicate, true, "KT retry same attemptId is duplicate");
  eq(sum.getLastRow(), 2, "KT duplicate writes no second row");
  eq(api.post({ ...submitBody, token: "tok-b" }).error, "attempt_id_conflict",
    "KT same attemptId by another user conflicts");
  const changedAnswers = { ...answers, [String(snapshot[0].id)]: [(snapshot[0].correct + 1) % snapshot[0].opts.length] };
  eq(api.post({ ...submitBody, answers: changedAnswers }).error, "attempt_id_conflict",
    "KT retry with different answers conflicts (fingerprint bound)");
  eq(api.post({ ...submitBody, token: "", attemptId: "att-kt-2" }).error, "auth_required",
    "KT submit without token refused");
  eq(api.post({ ...submitBody, token: "tok-expired", attemptId: "att-kt-2" }).error, "auth_required",
    "KT submit with expired token refused");
  eq(api.post({ ...submitBody, attemptId: "" }).error, "invalid_attempt_id",
    "KT submit without attemptId refused");
  eq(api.post({ ...submitBody, attemptId: "att-kt-unknown" }).error, "attempt_not_found",
    "KT submit without server attempt refused");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-1" }).error,
    "attempt_already_submitted", "KT submitted attempt cannot restart");
  // Một lượt chính thức: sau nộp không tự mở lượt hai bằng attemptId mới.
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-second" }).error,
    "official_attempt_already_completed", "KT second self-opened official attempt blocked");
  // R07: migration 11->12 cột, sao lưu trước, dòng cũ nguyên vẹn, lỗi nghiệp vụ đúng.
  const retakeSh = examSs.getSheetByName("RetakeAuthorizations")!;
  eq(retakeSh.data[0].length, 12, "R07 old RetakeAuthorizations upgraded to 12 columns");
  eq(retakeSh.data[0][11], "baselineAttemptId", "R07 baselineAttemptId at column 12");
  eq(retakeSh.data[1][0], "retake-old", "R07 historical authorization row preserved");
  eq(retakeSh.data[1][9], "att-old", "R07 historical usedAttemptId not shifted");
  const backups1 = [...examSs.sheets.keys()].filter((k) => k.startsWith("Backup_RetakeAuthorizations_"));
  eq(backups1.length, 1, "R07 backup sheet created before migration");
  eq(examSs.getSheetByName(backups1[0])!.data[0].length, 11, "R07 backup holds pre-migration 11 columns");
  eq(api.post({ action: "grantRetake", token: "tok-a", bankId: "KT01", username: "learner.a", reason: "self" }).error,
    "forbidden", "KT learner cannot grant own retake");
  eq(api.post({ action: "grantRetake", token: "tok-admin", bankId: "KT01", username: "learner.a" }).error,
    "retake_not_authorized", "KT retake grant requires task/decision reason");
  eq(api.post({ action: "grantRetake", token: "tok-admin", bankId: "KT01", username: "learner.a", reason: "Nhiệm vụ khắc phục TEST-01" }).error,
    "retake_not_authorized", "KT grant requires backend remediation confirmation");
  const grant = api.post({ action: "grantRetake", token: "tok-admin", bankId: "KT01",
    username: "learner.a", reason: "Nhiệm vụ khắc phục TEST-01", remediationConfirmed: true });
  eq(grant.ok, true, "KT manager grants retake");
  const grantRow = retakeSh.data.find((r: any[]) => r[0] === grant.authorizationId)!;
  eq(grantRow[11], "att-kt-1", "R07 grant links baselineAttemptId to original attempt");
  eq([...examSs.sheets.keys()].filter((k) => k.startsWith("Backup_RetakeAuthorizations_")).length, 1,
    "R07 second migration run is idempotent (no new backup, no duplicate column)");
  eq(retakeSh.data[0].filter((h: any) => h === "baselineAttemptId").length, 1,
    "R07 baselineAttemptId column not duplicated");
  const retake = api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-retake" });
  eq(retake.ok, true, "KT authorized retake starts");
  eq(retake.kind, "retake", "KT retake kind from backend authorization");
  const snapR = JSON.parse(examSs.getSheetByName("Attempts")!.data.find((r: any[]) => r[0] === "att-kt-retake")![6]);
  const answersR: Record<string, number[]> = {};
  snapR.forEach((q: any) => { answersR[String(q.id)] = [q.correct]; });
  const retakeSubmit = api.post({ ...submitBody, attemptId: "att-kt-retake", answers: answersR });
  eq(retakeSubmit.ok, true, "KT retake submit ok");
  eq(retakeSubmit.correct, 3, "KT retake graded by server");
  eq(sum.data[1][6], 2, "KT original result preserved after retake");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT01", attemptId: "att-kt-third" }).error,
    "official_attempt_already_completed", "KT used retake authorization cannot open another attempt");
  // Fresh attempt for payload validation (learner B, own attempt).
  const startB = api.post({ action: "startAttempt", token: "tok-b", bankId: "KT01", attemptId: "att-kt-b1" });
  eq(startB.ok, true, "KT learner B own attempt");
  const snapB = JSON.parse(examSs.getSheetByName("Attempts")!.data.find((r: any[]) => r[0] === "att-kt-b1")![6]);
  const answersB: Record<string, number[]> = {};
  snapB.forEach((q: any) => { answersB[String(q.id)] = [q.correct]; });
  eq(api.post({ ...submitBody, token: "tok-b", attemptId: "att-kt-b1", answers: answersB, total: 99 }).error,
    "invalid_submit_payload", "KT total mismatch refused");
  eq(api.post({ ...submitBody, token: "tok-b", attemptId: "att-kt-b1",
    answers: { ...answersB, "999": [0] } }).error, "question_not_in_attempt",
    "KT question outside attempt refused");
  eq(api.post({ ...submitBody, token: "tok-b", attemptId: "att-kt-b1",
    answers: snapB.map((q: any) => ({ qid: q.id, chosen: q.correct })).concat([{ qid: snapB[0].id, chosen: 0 }]) }).error,
    "duplicate_question", "KT duplicate question refused");
  const { answers: _drop, ...noAnswers } = submitBody;
  eq(api.post({ ...noAnswers, token: "tok-b", attemptId: "att-kt-b1" }).error, "invalid_submit_payload",
    "KT submit without answers refused (no client-trusted score)");
  eq(sum.getLastRow(), 3, "KT refused submits write nothing");
  ok(!("review" in submitted), "KT submit does not publish answers without reveal policy");

  // Formula injection: authenticated name starting with '=' is escaped in Sheets.
  eq(api.post({ action: "startAttempt", token: "tok-c", bankId: "KT01", attemptId: "att-kt-6" }).ok, true,
    "KT formula-name user starts own attempt");
  const snapC = JSON.parse(examSs.getSheetByName("Attempts")!.data.find((r: any[]) => r[0] === "att-kt-6")![6]);
  const answersC: Record<string, number[]> = {};
  snapC.forEach((q: any) => { answersC[String(q.id)] = [q.correct]; });
  const injected = api.post({ ...submitBody, token: "tok-c", attemptId: "att-kt-6", answers: answersC });
  eq(injected.ok, true, "KT submit for formula-name user ok");
  eq(sum.data[3][3], "'=HACK", "KT formula injection escaped");

  // Results: own only, by session token — never by name+unit alone.
  eq(api.get({ action: "results", bank: "KT01", token: "tok-a" }).error, "unknown_action",
    "KT results is POST-only (token not in URL)");
  const mine = api.post({ action: "results", bank: "KT01", token: "tok-a" });
  eq(mine.ok, true, "KT results ok for owner");
  eq(mine.itemsUser.length, 1, "KT results one summary row");
  eq(mine.itemsUser[0].userId, "u1", "KT results carries userId for frontend filter");
  eq(mine.itemsUser[0].percentAvg, 84, "KT results percentAvg includes authorized retake, original preserved");
  eq(api.post({ action: "results", bank: "KT01", user: "Học Viên A", unit: "Phòng Chính trị" }).error,
    "auth_required", "KT results by name+unit alone refused");
  eq(api.post({ action: "results", bank: "KT01", user: "Học Viên", token: "tok-b" }).itemsUser.length, 0,
    "KT results of another user are not visible (partial name ignored)");

  // R07: schema lạ dừng an toàn, báo đúng bảng/cột; bảng mới đủ 12 cột.
  const savedHeader = retakeSh.data[0][1];
  retakeSh.data[0][1] = "cotLa";
  let schemaErr = "";
  try { api.context.ensureRetakeAuthorizations_(); } catch (e: any) { schemaErr = String(e.message || e); }
  ok(schemaErr.includes("result_sheet_header_mismatch:RetakeAuthorizations:col2"),
    `R07 unknown schema stops safely naming sheet/column (${schemaErr})`);
  retakeSh.data[0][1] = savedHeader;
  examSs.sheets.delete("RetakeAuthorizations");
  const fresh = api.context.ensureRetakeAuthorizations_();
  eq(fresh.data[0].length, 12, "R07 fresh RetakeAuthorizations created with 12 columns");
  eq(fresh.data[0][11], "baselineAttemptId", "R07 fresh sheet baselineAttemptId column 12");
  // API Admin theo phạm vi: admin toàn phạm vi, quản lý chỉ đơn vị mình,
  // người học bị chặn; dedupe attemptId, loại original/retake rõ.
  eq(api.post({ action: "adminResults", token: "tok-a" }).error, "forbidden",
    "KT adminResults learner forbidden");
  const adminAll = api.post({ action: "adminResults", token: "tok-admin" });
  eq(adminAll.ok, true, "KT adminResults admin ok");
  eq(adminAll.scope, "all", "KT adminResults admin scope all");
  ok(adminAll.attempts.some((a: any) => a.attemptId === "att-kt-1" && a.kind === "original"),
    "KT adminResults original attempt kind");
  ok(adminAll.attempts.some((a: any) => a.attemptId === "att-kt-retake" && a.kind === "retake" && a.baselineAttemptId === "att-kt-1"),
    "KT adminResults retake linked to baseline, original preserved");
  eq(new Set(adminAll.attempts.map((a: any) => a.attemptId)).size, adminAll.attempts.length,
    "KT adminResults dedupe by attemptId, no duplication");
  const exactAttempt = api.post({ action: "adminResults", token: "tok-admin", attemptId: "att-kt-1" });
  eq(exactAttempt.attempts.length, 1, "KT adminResults exact attemptId returns one source result");
  eq(exactAttempt.attempts[0].attemptId, "att-kt-1", "KT adminResults exact attemptId is the remediation source");
  eq(api.post({ action: "adminResults", token: "tok-admin", attemptId: "missing" }).attempts.length, 0,
    "KT adminResults exact missing attemptId returns empty, not another result");
  const mgrView = api.post({ action: "adminResults", token: "tok-mgr" });
  eq(mgrView.scope, "unit", "KT adminResults manager scope unit");
  ok(mgrView.attempts.length > 0 && mgrView.attempts.every((a: any) => a.unit === "Phòng Chính trị"),
    "KT adminResults manager sees only own unit, nothing out of scope");
  // Người đã ra khỏi lực lượng: lịch sử giữ, không cấp phép/không thi lại.
  eq(api.post({ action: "startAttempt", token: "tok-left", bankId: "KT01", attemptId: "att-kt-left" }).error,
    "learner_left_force", "KT left-force cannot start any new official attempt");
  const leftRowSeed = [...sum.data[1]];
  leftRowSeed[0] = "att-kt-left"; leftRowSeed[3] = "Đã Ra Lực Lượng";
  leftRowSeed[4] = "learner.left"; leftRowSeed[5] = "Phòng Chính trị";
  leftRowSeed[14] = String(leftRowSeed[14] || "").replace("u1", "u-left");
  sum.data.push(leftRowSeed);
  eq(api.post({ action: "grantRetake", token: "tok-admin", bankId: "KT01",
    username: "learner.left", reason: "Nhiệm vụ khắc phục TEST", remediationConfirmed: true }).error, "learner_left_force",
    "KT left-force learner cannot be granted retake");
  eq(api.post({ action: "startAttempt", token: "tok-left", bankId: "KT01", attemptId: "att-kt-left-2" }).error,
    "learner_left_force", "KT left-force learner cannot start retake");
  const adminAfterLeft = api.post({ action: "adminResults", token: "tok-admin" });
  const leftRow = adminAfterLeft.attempts.find((a: any) => a.attemptId === "att-kt-left");
  ok(leftRow && leftRow.forceStatus === "left_force" && leftRow.retakeEligible === false,
    "KT left-force history preserved in admin query with retakeEligible=false");
  eq(api.post({ action: "results", bank: "KT01", token: "tok-left" }).attempts.length, 1,
    "KT left-force own history still readable");

  const board = api.get({ action: "leaderboard", bank: "Kiểm tra tháng 12", scope: "user", limit: "10" });
  eq(board.ok, true, "KT leaderboard ok");
  ok(board.items.some((i: any) => i.userName === "Học Viên A" && i.pct === 100), "KT leaderboard row best of original+retake");
  ok(board.items.every((i: any) => !("username" in i) && !("userId" in i)),
    "KT leaderboard exposes no username/userId");
  const unitBoard = api.get({ action: "leaderboard", scope: "unit" });
  ok(unitBoard.items.some((i: any) => i.unit === "Phòng Chính trị"), "KT unit leaderboard");
  const meta = api.get({ action: "leaderboard", meta: "exams" });
  ok(meta.exams.some((e: any) => e.title === "Kiểm tra tháng 12"), "KT leaderboard meta exams");

  // Fail-closed without TEST configuration.
  const bare = loadBackend("docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs", newWorld());
  eq(bare.get({ action: "listBanks" }).ok, false, "KT unconfigured listBanks fails closed");
  eq(bare.post(submitBody).error, "identity_not_configured", "KT unconfigured submit fails closed");
}

// ================= Thi thử DQTV/LLTT =================
{
  const w = newWorld();
  w.properties = {
    THI_THU_AUTH_SHEET_ID: "auth-test",
    THI_THU_BANK_FOLDER_DQTV: "folder-dqtv",
    THI_THU_BANK_FOLDER_LLTT: "folder-lltt",
    THI_THU_RESULT_SHEET_ID: "mock-result",
  };
  w.spreadsheets.set("auth-test", authSpreadsheet());
  const resultSs = new FakeSpreadsheet("mock-result", {
    "Tổng hợp": [
      ["Thời gian", "Mã đề", "Họ và tên", "Đơn vị", "Chức vụ", "Đối tượng", "Điểm", "Tổng số câu", "attemptId", "examCode"],
      // Legacy LLTT row without examCode/username.
      ["01/12/2026 08:00:00", "0001", "Thường Trực Cũ", "Phòng Tham mưu", "", "LLTT", 2, 2, "", ""],
      ["01/12/2026 09:00:00", "0002", "Học Viên B", "Phòng Tham mưu", "", "DQTV", 3, 3, "att-old-b", "mock_DQTV_file-dqtv"],
    ],
    "Chi tiết": [
      ["Thời gian", "Mã đề", "Họ và tên", "Đơn vị", "Chức vụ", "Đối tượng", "Số thứ tự", "Câu hỏi", "Đáp án đã chọn", "Đáp án đúng", "Kết quả"],
    ],
  });
  w.spreadsheets.set("mock-result", resultSs);
  w.activeSpreadsheet = resultSs;

  const dqtvFolder = new FakeFolder("folder-dqtv", "Ngân hàng DQTV TEST");
  const llttFolder = new FakeFolder("folder-lltt", "Ngân hàng LLTT TEST");
  const otherFolder = new FakeFolder("folder-other", "Ngoài allowlist");
  for (const f of [dqtvFolder, llttFolder, otherFolder]) w.folders.set(f.id, f);

  const dqtvRows = [
    ["Câu hỏi", "A", "B", "C", "D", "Đáp án", "Giải thích"],
    ["Câu DQTV một", "a", "b", "c", "d", "B", ""],
    ["Câu DQTV hai", "a", "b", "c", "d", "A", ""],
    ["Câu DQTV ba", "a", "b", "c", "d", "C", ""],
  ];
  w.spreadsheets.set("file-dqtv", new FakeSpreadsheet("file-dqtv", { "Câu hỏi": dqtvRows }));
  registerFile(w, dqtvFolder.addFile(new FakeFile(
    "file-dqtv", "Đề DQTV 1", "application/vnd.google-apps.spreadsheet")));
  registerFile(w, dqtvFolder.addFile(new FakeFile("file-pdf", "Tài liệu.pdf", "application/pdf")));

  const llttRows = [
    ["Câu hỏi", "A", "B", "C", "D", "Đáp án", "Giải thích"],
    ["Câu LLTT một", "a", "b", "c", "d", "D", ""],
    ["Câu LLTT hai", "a", "b", "c", "d", "A", ""],
  ];
  const llttFile = registerFile(w, llttFolder.addFile(new FakeFile(
    "file-lltt", "Đề LLTT 1.xlsx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")));
  llttFile.sheetRows = llttRows;
  w.spreadsheets.set("file-secret", new FakeSpreadsheet("file-secret", { "Câu hỏi": dqtvRows }));
  registerFile(w, otherFolder.addFile(new FakeFile(
    "file-secret", "Ngoài allowlist", "application/vnd.google-apps.spreadsheet")));

  const api = loadBackend("docs/apps-script/THI_THU_APPS_SCRIPT.gs", w);
  const ttPing = api.get({ action: "ping" });
  ok(api.get({}).up === true, "TT ping/root diagnostics");
  ok(ttPing.ok === true && ttPing.environment === "test" && ttPing.service === "thi_thu"
    && ttPing.build === "WP06-live-evidence-v2"
    && ttPing.version === ttPing.build && ttPing.actions.includes("submitResult"),
    `TT ping reports test/service/build/actions: ${JSON.stringify(ttPing)}`);
  eq(api.get({ action: "health" }).build, ttPing.build, "TT GET health build");
  eq(api.post({ action: "ping" }).build, ttPing.build, "TT POST ping build");
  eq(api.post({ action: "health" }).service, "thi_thu", "TT POST health service");
  eq(api.get({ action: "nope" }).error, "unknown_action", "TT unknown action is an error, not UP");
  const ttReal = api.post({ action: "wp06.verify.realBackupRestore", token: "tok-admin",
    confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-tt01" });
  ok(ttReal.ok === true && ttReal.sourceUnchanged === true
    && ttReal.sourceChecksum === ttReal.backupChecksum
    && ttReal.backupChecksum === ttReal.restoredChecksum,
    `TT real TEST backup copy/restore: ${JSON.stringify(ttReal).slice(0, 300)}`);
  eq(api.post({ action: "wp06.verify.realBackupRestore", token: "tok-a",
    confirm: "WP06_VERIFY_REAL_BACKUP_RESTORE", runId: "wp06-real-tt02" }).error,
    "forbidden", "TT real backup learner rejected");

  const banks = api.get({ action: "listBanks", folderId: "folder-dqtv" });
  eq(banks.ok, true, "TT listBanks DQTV ok");
  ok(banks.banks.some((b: any) => b.id === "file-dqtv" && b.type === "gsheet"), "TT listBanks row");
  eq(api.get({ action: "listBanks", folderId: "folder-other" }).error, "folder_not_allowed",
    "TT listBanks outside allowlist refused");
  ok(api.get({ action: "listBanks" }).banks.length >= 1, "TT listBanks defaults to configured DQTV/LLTT folders");

  eq(api.get({ action: "questions", sheetId: "file-dqtv", tab: "Câu hỏi" }).error, "start_attempt_required",
    "TT GET questions closed (no unauthenticated answer leak)");
  eq(api.get({ action: "questionsXlsx", fileId: "file-lltt" }).error, "start_attempt_required",
    "TT GET questionsXlsx closed");
  eq(api.get({ action: "mixQuestions", folderId: "folder-dqtv" }).error, "start_attempt_required",
    "TT GET mixQuestions closed");
  eq(api.post({ action: "startAttempt", examCode: "mock_DQTV_file-dqtv", attemptId: "att-tt-1", mode: "mock" }).error,
    "auth_required", "TT startAttempt requires session");
  eq(api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-dqtv", attemptId: "x", mode: "mock" }).error,
    "invalid_attempt_id", "TT startAttempt requires valid attemptId");
  eq(api.post({ action: "startAttempt", token: "tok-b", examCode: "mock_DQTV_file-dqtv", attemptId: "att-tt-b-dqtv", mode: "mock" }).error,
    "target_mismatch", "TT LLTT learner cannot start DQTV attempt (target bound)");
  const questions = api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-dqtv", attemptId: "att-tt-1", mode: "mock" });
  eq(questions.ok, true, "TT startAttempt mock ok");
  eq(questions.questions.length, 3, "TT mock attempt total");
  ok(questions.questions.every((q: any) => q.id && !("answer" in q) && !("explanation" in q) && q.correct === -1),
    "TT mock attempt never returns answers/explanations");
  eq(new Set(questions.questions.map((q: any) => q.id)).size, 3, "TT question ids unique in attempt");
  const practice = api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-dqtv", attemptId: "att-tt-practice", mode: "practice" });
  eq(practice.ok, true, "TT startAttempt practice ok");
  ok(practice.questions.every((q: any) => ["A","B","C","D"].includes(q.answer)),
    "TT practice (tự luyện) may view answers");
  eq(api.get({ action: "materials", folderId: "folder-dqtv" }).files.length, 1, "TT materials PDF");
  eq(api.get({ action: "materials", folderId: "folder-other" }).error, "folder_not_allowed",
    "TT materials outside allowlist refused");

  // Submit DQTV: forged score/correct letters ignored, graded from bank.
  const submitBody = {
    action: "submitResult", token: "tok-a", attemptId: "att-tt-1",
    examCode: "mock_DQTV_file-dqtv", name: "Người Khác", unit: "Đơn vị khác",
    position: "", score: 3, total: 3, topic: "DQTV",
    details: [
      { index: 1, qid: questions.questions.find((q: any) => q.question === "Câu DQTV một").id, question: "Câu DQTV một", chosen: "B", correct: "A" },
      { index: 2, qid: questions.questions.find((q: any) => q.question === "Câu DQTV hai").id, question: "Câu DQTV hai", chosen: "B", correct: "B" },
      { index: 3, qid: questions.questions.find((q: any) => q.question === "Câu DQTV ba").id, question: "Câu DQTV ba", chosen: "", correct: "A" },
    ],
  };
  const submitted = api.post(submitBody, { action: "submitResult" });
  eq(submitted.ok, true, "TT submit DQTV ok");
  eq(submitted.correct, 1, "TT server grading from bank (1/3), forged score ignored");
  eq(submitted.pct, 33, "TT pct from server grading");
  const sum = resultSs.getSheetByName("Tổng hợp")!;
  const last = sum.data[sum.getLastRow() - 1];
  eq(last[2], "Học Viên A", "TT identity name from session");
  eq(last[5], "DQTV", "TT topic recorded as DQTV");
  eq(last[10], "learner.a", "TT username column appended and recorded");
  eq(sum.data[0][10], "username", "TT legacy headers extended, not overwritten");
  eq(sum.data[0][8], "attemptId", "TT legacy header order preserved");

  eq(api.post(submitBody, { action: "submitResult" }).duplicate, true, "TT duplicate attemptId");
  eq(api.post({ ...submitBody, details: submitBody.details.map((d: any, i: number) => i === 0 ? { ...d, chosen: "A" } : d) },
    { action: "submitResult" }).error, "attempt_id_conflict",
    "TT retry with different answers conflicts (fingerprint bound)");
  eq(api.post({ ...submitBody, attemptId: "" }, { action: "submitResult" }).error, "invalid_attempt_id",
    "TT submit without attemptId refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-unknown" }, { action: "submitResult" }).error, "attempt_not_found",
    "TT submit without server attempt refused");
  ok(!("review" in submitted), "TT mock submit does not publish answers");
  const rowsAfterDuplicate = sum.getLastRow();
  eq(api.post({ ...submitBody, token: "tok-b" }, { action: "submitResult" }).error,
    "attempt_id_conflict", "TT same attemptId by another user conflicts");
  eq(api.post({ ...submitBody, token: "", attemptId: "att-tt-2" }, { action: "submitResult" }).error,
    "auth_required", "TT submit without token refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-3", topic: "LLTT" }, { action: "submitResult" }).error,
    "target_mismatch", "TT DQTV bank with LLTT topic refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-4", examCode: "mock_LLTT_file-dqtv", topic: "LLTT" },
    { action: "submitResult" }).error, "target_mismatch",
    "TT DQTV file submitted as LLTT refused (DQTV/LLTT separated)");
  eq(api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-secret", attemptId: "att-tt-5", mode: "mock" }).error,
    "folder_not_allowed", "TT start bank outside allowlist refused");
  // Fresh mock attempt (practice attempt att-tt-practice is separate mode).
  const start2 = api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-dqtv", attemptId: "att-tt-6", mode: "mock" });
  eq(start2.attemptId, "att-tt-6", "TT new mock attempt after submitted one");
  const details2 = start2.questions.map((q: any, i: number) => ({ index: i + 1, qid: q.id, question: q.question, chosen: "A" }));
  eq(api.post({ ...submitBody, attemptId: "att-tt-6", details: details2.slice(0, 2) },
    { action: "submitResult" }).error, "invalid_submit_payload", "TT details/total mismatch refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-6", total: 99, details: details2 },
    { action: "submitResult" }).error, "invalid_submit_payload", "TT total mismatch refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-6",
    details: details2.map((d: any, i: number) => i === 0 ? { ...d, qid: "q_outside" } : d) },
    { action: "submitResult" }).error, "question_not_in_attempt", "TT question outside attempt refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-6",
    details: details2.map((d: any, i: number) => i === 1 ? { ...d, qid: details2[0].qid } : d) },
    { action: "submitResult" }).error, "duplicate_question", "TT duplicate question refused");
  eq(sum.getLastRow(), rowsAfterDuplicate, "TT refused submits write nothing");

  // Submit LLTT (xlsx bank) by LLTT learner B.
  const llttStart = api.post({ action: "startAttempt", token: "tok-b", examCode: "mock_LLTT_file-lltt", attemptId: "att-tt-lltt", mode: "mock" });
  eq(llttStart.ok, true, "TT LLTT startAttempt ok");
  ok(w.trashed.length >= 1, "TT xlsx temp copy trashed");
  const llttSubmit = api.post({
    action: "submitResult", token: "tok-b", attemptId: "att-tt-lltt",
    examCode: "mock_LLTT_file-lltt", score: 0, total: 2, topic: "LLTT",
    details: llttStart.questions.map((q: any, i: number) => ({
      index: i + 1, qid: q.id, question: q.question,
      chosen: q.question === "Câu LLTT một" ? "D" : "A", correct: "B",
    })),
  }, { action: "submitResult" });
  eq(llttSubmit.correct, 2, "TT LLTT xlsx bank graded server-side");

  // Practice submit: recorded as practice, review published, not ranked.
  const practiceSubmit = api.post({
    action: "submitResult", token: "tok-a", attemptId: "att-tt-practice",
    examCode: "mock_DQTV_file-dqtv", score: 0, total: 3, topic: "DQTV", mode: "practice",
    details: practice.questions.map((q: any, i: number) => ({
      index: i + 1, qid: q.id, question: q.question, chosen: q.answer,
    })),
  }, { action: "submitResult" });
  eq(practiceSubmit.correct, 3, "TT practice graded");
  eq(practiceSubmit.mode, "practice", "TT practice mode recorded");
  ok(Array.isArray(practiceSubmit.review) && practiceSubmit.review.length === 3,
    "TT practice submit publishes review answers");

  // myResults: session identity only.
  eq(api.get({ action: "myResults", bank: "mock_DQTV_file-dqtv", token: "tok-a" }).error, "unknown_action",
    "TT myResults is POST-only (token not in URL)");
  const mineDqtv = api.post({ action: "myResults", bank: "mock_DQTV_file-dqtv", token: "tok-a" });
  eq(mineDqtv.rows.length, 2, "TT myResults DQTV own mock+practice rows only");
  ok(mineDqtv.rows.every((r: any) => r.userId === "u1"), "TT myResults carries userId");
  eq(mineDqtv.rows.find((r: any) => r.mode === "mock").pct, 33, "TT myResults mock pct");
  eq(api.post({ action: "myResults", name: "Học Viên A", unit: "Phòng Chính trị" }).error,
    "auth_required", "TT myResults by name+unit alone refused");
  const otherView = api.post({ action: "myResults", name: "Học Viên A", unit: "Phòng Chính trị", token: "tok-b" });
  ok(otherView.rows.every((r: any) => r.userId === "u2" && r.pct !== 33),
    "TT myResults cannot read another learner by name+unit (only own rows)");
  eq(api.post({ action: "myResults", token: "tok-a" }).rows.length, 2,
    "TT myResults without bank returns own mock+practice rows");
  ok(api.post({ action: "myResults", token: "tok-a" }).rows.some((r: any) => r.mode === "practice"),
    "TT myResults distinguishes practice mode");

  // API Admin thi thử theo phạm vi, dedupe, mode rõ, không vào sổ chính thức.
  eq(api.post({ action: "adminResults", token: "tok-a" }).error, "forbidden",
    "TT adminResults learner forbidden");
  const ttAdmin = api.post({ action: "adminResults", token: "tok-admin" });
  eq(ttAdmin.ok, true, "TT adminResults admin ok");
  ok(ttAdmin.attempts.some((a: any) => a.attemptId === "att-tt-1" && a.mode === "mock" && a.assessmentType === "mock"),
    "TT adminResults mock attempt typed mock");
  ok(ttAdmin.attempts.some((a: any) => a.attemptId === "att-tt-practice" && a.mode === "practice"),
    "TT adminResults practice distinguished from mock");
  eq(new Set(ttAdmin.attempts.map((a: any) => a.attemptId)).size, ttAdmin.attempts.length,
    "TT adminResults dedupe by attemptId");
  const ttMgr = api.post({ action: "adminResults", token: "tok-mgr" });
  ok(ttMgr.attempts.length > 0 && ttMgr.attempts.every((a: any) => a.unit === "Phòng Chính trị"),
    "TT adminResults manager sees only own unit");

  // Leaderboards stay separated by examCode/target.
  const boardDqtv = api.get({ action: "leaderboard", bank: "mock_DQTV_file-dqtv", scope: "user" });
  eq(boardDqtv.ok, true, "TT leaderboard DQTV ok");
  ok(boardDqtv.items.some((i: any) => i.name === "Học Viên A" && i.pct === 33), "TT leaderboard DQTV A");
  ok(boardDqtv.items.some((i: any) => i.name === "Học Viên B" && i.pct === 100), "TT leaderboard DQTV B");
  ok(!boardDqtv.items.some((i: any) => i.name === "Thường Trực Cũ"),
    "TT leaderboard DQTV excludes LLTT legacy row");
  const boardLltt = api.get({ action: "leaderboard", bank: "mock_LLTT_file-lltt", scope: "user" });
  ok(boardLltt.items.some((i: any) => i.name === "Học Viên B" && i.pct === 100), "TT leaderboard LLTT B");
  ok(!boardDqtv.items.some((i: any) => i.name === "Học Viên A" && i.pct === 100),
    "TT leaderboard excludes practice 100% (mock 33% only)");
  ok(boardLltt.items.some((i: any) => i.name === "Thường Trực Cũ"),
    "TT leaderboard LLTT includes matching legacy row");
  eq(boardLltt.legacyRowsIncluded, 1, "TT legacy rows counted explicitly");
  ok(!boardLltt.items.some((i: any) => i.name === "Học Viên A"),
    "TT leaderboard LLTT excludes DQTV rows");
  eq(api.get({ action: "leaderboard", scope: "user" }).error, "bank_required",
    "TT leaderboard without bank refused (no DQTV/LLTT mixing)");
  const unitBoard = api.get({ action: "leaderboard", bank: "mock_DQTV_file-dqtv", scope: "unit" });
  ok(unitBoard.items.length >= 1, "TT unit leaderboard");

  // topWrong: management role only.
  eq(api.get({ action: "topWrong", topic: "DQTV", token: "tok-a" }).error, "forbidden",
    "TT topWrong forbidden for member");
  eq(api.get({ action: "topWrong", topic: "DQTV" }).error, "auth_required",
    "TT topWrong requires login");
  const topWrong = api.get({ action: "topWrong", topic: "DQTV", token: "tok-admin" });
  eq(topWrong.ok, true, "TT topWrong ok for admin");
  ok(topWrong.items.length >= 1, "TT topWrong items");

  const bare = loadBackend("docs/apps-script/THI_THU_APPS_SCRIPT.gs", newWorld());
  eq(bare.get({ action: "listBanks", folderId: "folder-dqtv" }).error, "bank_folder_not_configured",
    "TT unconfigured allowlist fails closed");
  eq(bare.post({ action: "myResults", name: "Học Viên A", unit: "Phòng Chính trị" }).error,
    "identity_not_configured", "TT unconfigured identity fails closed");
}


// ================= R01/R03: số câu thực tế + cửa sổ không giới hạn =================
{
  // Thi thử: đề thật 5 câu -> listBanks questionCount=5; ngân hàng trống/
  // thiếu phương án -> null + valid=false; expected/limit lệch -> không mở.
  const w = newWorld();
  w.properties = {
    THI_THU_AUTH_SHEET_ID: "auth-test",
    THI_THU_BANK_FOLDER_DQTV: "folder-dqtv",
    THI_THU_BANK_FOLDER_LLTT: "folder-lltt",
    THI_THU_RESULT_SHEET_ID: "mock-result",
  };
  w.spreadsheets.set("auth-test", authSpreadsheet());
  const resultSs = new FakeSpreadsheet("mock-result", {
    "Tổng hợp": [["Thời gian", "Mã đề", "Họ và tên", "Đơn vị", "Chức vụ", "Đối tượng", "Điểm", "Tổng số câu", "attemptId", "examCode", "username", "mode"]],
    "Chi tiết": [["Thời gian", "Mã đề", "Họ và tên", "Đơn vị", "Chức vụ", "Đối tượng", "Số thứ tự", "Câu hỏi", "Đáp án đã chọn", "Đáp án đúng", "Kết quả"]],
  });
  w.spreadsheets.set("mock-result", resultSs);
  w.activeSpreadsheet = resultSs;
  const dqtvFolder = new FakeFolder("folder-dqtv", "DQTV");
  const llttFolder = new FakeFolder("folder-lltt", "LLTT");
  for (const f of [dqtvFolder, llttFolder]) w.folders.set(f.id, f);
  const header = ["Câu hỏi", "A", "B", "C", "D", "Đáp án", "Giải thích"];
  const fiveRows = [header, ...[1, 2, 3, 4, 5].map(i =>
    [`Câu ${i}`, "a", "b", "c", "d", "B", ""])];
  w.spreadsheets.set("file-five", new FakeSpreadsheet("file-five", { "Câu hỏi": fiveRows }));
  registerFile(w, dqtvFolder.addFile(new FakeFile(
    "file-five", "Đề thi thử 5 câu", "application/vnd.google-apps.spreadsheet")));
  w.spreadsheets.set("file-empty", new FakeSpreadsheet("file-empty", { "Câu hỏi": [header] }));
  registerFile(w, dqtvFolder.addFile(new FakeFile(
    "file-empty", "Đề trống", "application/vnd.google-apps.spreadsheet")));
  w.spreadsheets.set("file-broken", new FakeSpreadsheet("file-broken",
    { "Câu hỏi": [header, ["Câu thiếu phương án", "a", "", "c", "d", "B", ""]] }));
  registerFile(w, llttFolder.addFile(new FakeFile(
    "file-broken", "Đề thiếu phương án", "application/vnd.google-apps.spreadsheet")));
  const api = loadBackend("docs/apps-script/THI_THU_APPS_SCRIPT.gs", w);
  const banks = api.get({ action: "listBanks" }).banks;
  const five = banks.find((b: any) => b.id === "file-five");
  eq(five.questionCount, 5, "R01 TT listBanks counts actual 5 questions");
  eq(five.totalOverride, 5, "R01 TT configured equals actual");
  eq(five.questionCountValid, true, "R01 TT 5-question bank valid");
  const empty = banks.find((b: any) => b.id === "file-empty");
  eq(empty.questionCount, null, "R01 TT empty bank count null, not 50");
  eq(empty.questionCountValid, false, "R01 TT empty bank invalid");
  const broken = banks.find((b: any) => b.id === "file-broken");
  eq(broken.questionCount, null, "R01 TT broken-option bank count null");
  eq(broken.questionCountValid, false, "R01 TT broken-option bank invalid");
  eq(api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-five",
    attemptId: "att-r01-mismatch", mode: "mock", expectedQuestionCount: 50 }).error,
    "invalid_bank", "R01 TT expected 50 vs actual 5 cannot open");
  eq(api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-five",
    attemptId: "att-r01-limit", mode: "mock", limit: 3 }).error,
    "invalid_bank", "R01 TT limit smaller than card count cannot open");
  const started = api.post({ action: "startAttempt", token: "tok-a",
    examCode: "mock_DQTV_file-five", attemptId: "att-r01-ok", mode: "mock",
    expectedQuestionCount: 5 });
  eq(started.ok, true, "R01 TT start with matching expected count ok");
  eq(started.total, 5, "R01 TT grading denominator is actual 5");
  eq(api.post({ action: "startAttempt", token: "tok-a", examCode: "mock_DQTV_file-empty",
    attemptId: "att-r01-empty", mode: "mock" }).error,
    "invalid_bank", "R01 TT empty bank cannot open");
  // R07 Thi thử: Tổng hợp cũ 12 cột -> 14 cột có sao lưu, chạy lại idempotent.
  const ttSum = resultSs.getSheetByName("Tổng hợp")!;
  api.context.ensureHeaders(ttSum, ["Thời gian","Mã đề","Họ và tên","Đơn vị","Chức vụ","Đối tượng","Điểm","Tổng số câu","attemptId","examCode","username","mode","Sai","Bỏ trống"]);
  eq(ttSum.data[0].length, 14, "R07 TT old SUM upgraded to 14 columns");
  eq(ttSum.data[0][13], "Bỏ trống", "R07 TT SUM last column Bỏ trống");
  api.context.ensureHeaders(ttSum, ["Thời gian","Mã đề","Họ và tên","Đơn vị","Chức vụ","Đối tượng","Điểm","Tổng số câu","attemptId","examCode","username","mode","Sai","Bỏ trống"]);
  eq([...resultSs.sheets.keys()].filter((k) => k.startsWith("Backup_")).length, 1,
    "R07 TT migration backup once, idempotent");
}
{
  // Kiểm tra chính thức: questionCount lưu sẵn cũ bị bỏ qua, đếm lại theo
  // diện; totalOverride vượt ngân hàng -> invalid + không mở; sentinel/
  // ngày không hợp lệ -> "Không giới hạn".
  const w = newWorld();
  w.properties = {
    KIEM_TRA_SHEET_ID: "exam-test",
    KIEM_TRA_PARENT_FOLDER_ID: "parent-test",
    KIEM_TRA_AUTH_SHEET_ID: "auth-test",
  };
  w.spreadsheets.set("auth-test", authSpreadsheet());
  const sentinel = new Date(8640000000000000).toISOString();
  const examSs = new FakeSpreadsheet("exam-test", {
    Banks: [
      ["bankId", "title", "folderId", "mode", "startAt", "endAt", "durationSec", "totalOverride", "disabled", "questionCount"],
      ["KT5", "Kiểm tra 5 câu", "folder-kt5", "exam", "", sentinel, 1800, "", "", 50],
      ["KT50", "Kiểm tra cấu hình 50", "folder-kt50", "exam", "", "31/02/2026", 1800, 50, "", 50],
      ["KTTGT", "Kiểm tra theo diện", "folder-kttgt", "exam", "", "", 1800, "", "", 99],
      ["KT0", "Kiểm tra trống", "folder-kt0", "exam", "", "", 1800, "", "", 0],
    ],
    Units: [["Đơn vị", "Quân số"]],
  });
  w.spreadsheets.set("exam-test", examSs);
  const parent = new FakeFolder("parent-test", "Ngân hàng kiểm tra TEST");
  w.folders.set(parent.id, parent);
  const csvOf = (count: number) => [
    "id,text,optA,optB,optC,optD,correct,topic",
    ...Array.from({ length: count }, (_, i) => `${i + 1},Câu ${i + 1},A,B,C,D,1,Chủ đề`),
  ].join("\n");
  const addBank = (fid: string, name: string, files: Array<[string, string]>) => {
    const folder = parent.addFolder(new FakeFolder(fid, name));
    w.folders.set(fid, folder);
    for (const [fileName, content] of files) {
      registerFile(w, folder.addFile(new FakeFile(`${fid}-${fileName}`, fileName, "text/csv", content)));
    }
  };
  addBank("folder-kt5", "KT5 Kiểm tra", [["questions.csv", csvOf(5)]]);
  addBank("folder-kt50", "KT50 Kiểm tra", [["questions.csv", csvOf(5)]]);
  addBank("folder-kttgt", "KTTGT Kiểm tra",
    [["questions_sq.csv", csvOf(10)], ["questions_qncn.csv", csvOf(5)]]);
  addBank("folder-kt0", "KT0 Kiểm tra", [["questions.csv", csvOf(0)]]);
  const api = loadBackend("docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs", w);
  const banks = api.get({ action: "listBanks" }).banks;
  const kt5 = banks.find((b: any) => b.bankId === "KT5");
  eq(kt5.questionCount, 5, "R01 KT recounts actual 5, ignores stored 50");
  eq(kt5.questionCountValid, true, "R01 KT 5-question bank valid");
  eq(kt5.endAt, "", "R03 KT sentinel endAt normalized empty");
  eq(kt5.endAtLocal, "Không giới hạn", "R03 KT sentinel end label unlimited");
  ok(!JSON.stringify(kt5).includes("275760"), "R03 KT bank payload has no sentinel year");
  const kt50 = banks.find((b: any) => b.bankId === "KT50");
  eq(kt50.totalOverride, 50, "R01 KT configured 50 preserved");
  eq(kt50.questionCount, null, "R01 KT configured 50 over actual 5 is invalid count");
  eq(kt50.questionCountValid, false, "R01 KT mismatch invalid flag");
  eq(kt50.endAtLocal, "Không giới hạn", "R03 KT invalid date label unlimited");
  const kttgt = banks.find((b: any) => b.bankId === "KTTGT");
  eq(kttgt.questionCount, null, "R01 KT differing target counts not summed");
  eq(kttgt.targets.find((t: any) => t.key === "SQ").questionCount, 10, "R01 KT SQ count 10");
  eq(kttgt.targets.find((t: any) => t.key === "QNCN").questionCount, 5, "R01 KT QNCN count 5");
  eq(kttgt.questionCountValid, true, "R01 KT per-target bank valid");
  const kt0 = banks.find((b: any) => b.bankId === "KT0");
  eq(kt0.questionCountValid, false, "R01 KT empty bank invalid");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT50",
    attemptId: "att-r01-kt50" }).error, "invalid_bank",
    "R01 KT configured over bank cannot open");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT5",
    attemptId: "att-r01-kt5-mismatch", expectedQuestionCount: 50 }).error, "invalid_bank",
    "R01 KT expected 50 vs actual 5 cannot open");
  const started = api.post({ action: "startAttempt", token: "tok-a", bankId: "KT5",
    attemptId: "att-r01-kt5", expectedQuestionCount: 5 });
  eq(started.ok, true, "R01 KT start matching count ok");
  eq(started.total, 5, "R01 KT grading denominator actual 5");
  eq(api.post({ action: "startAttempt", token: "tok-a", bankId: "KT0",
    attemptId: "att-r01-kt0" }).error, "invalid_bank", "R01 KT empty bank cannot open");
}

// ================= Static contract / hygiene =================
{
  const kt = read("docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs");
  const tt = read("docs/apps-script/THI_THU_APPS_SCRIPT.gs");
  for (const [name, src] of [["Kiểm tra", kt], ["Thi thử", tt]] as const) {
    new vm.Script(src, { filename: name });
    ok(src.includes("Script Properties"), `${name}: TEST config via Script Properties documented`);
    ok(src.includes("requireAuth_"), `${name}: session auth guard present`);
    ok(src.includes("attempt_id_conflict"), `${name}: duplicate-submit conflict present`);
    // No hard-coded Drive/Sheets IDs: long quoted literals may only be
    // Script Property names or MIME types.
    const longLiterals = [...src.matchAll(/'([A-Za-z0-9_./-]{30,})'/g)]
      .map((m) => m[1])
      .filter((v) => !v.includes("/") && !/^[A-Z0-9_]+$/.test(v) && !/^[a-z_]+$/.test(v));
    eq(longLiterals.length, 0, `${name}: no hard-coded long ID literals`);
  }
  for (const prop of ["KIEM_TRA_SHEET_ID", "KIEM_TRA_PARENT_FOLDER_ID", "KIEM_TRA_AUTH_SHEET_ID"])
    ok(kt.includes(prop), `Kiểm tra config placeholder ${prop}`);
  for (const prop of ["THI_THU_AUTH_SHEET_ID", "THI_THU_BANK_FOLDER_DQTV",
    "THI_THU_BANK_FOLDER_LLTT", "THI_THU_RESULT_SHEET_ID"])
    ok(tt.includes(prop), `Thi thử config placeholder ${prop}`);

  const examService = read("src/services/examService.ts");
  ok(examService.includes('JSON.stringify({ action, bank: params.bank || "", token })'),
    "frontend results/myResults send session token in POST body, not URL");
  ok((examService.match(/action: "submit(Result)?",\s*\n\s*token,/g) || []).length >= 1 &&
    examService.includes("token,\n      action: \"submit\""),
    "frontend submit/submitResult send session token");
  ok(examService.includes('postExamAction<ExamQuestionsResponse>("startAttempt"') &&
    examService.includes('postExamAction<unknown>("startAttempt"'),
    "frontend opens official/mock attempts via POST startAttempt");
  ok(!examService.includes('"questionsXlsx", { fileId: bank.mockFileId'),
    "frontend no longer GETs mock questions with answers");
  ok(examService.includes("isPinnedTestExamBackend") &&
    examService.includes("VERIFIED_TEST_OFFICIAL_EXAM_URL") &&
    examService.includes("VERIFIED_TEST_MOCK_EXAM_URL"),
    "Preview pins official/mock startAttempt to deployed TEST backends");
  ok(!examService.includes("payload = { ...payload, attemptId: newAttemptId() }"),
    "frontend never creates attemptId at submit time");
  const officialExam = read("src/components/OfficialExam.tsx");
  ok(officialExam.includes("ok: chosen >= 0 && correctIndex >= 0 && chosen === correctIndex"),
    "blank answer is never marked correct (unpublished correct=-1)");
  ok(officialExam.includes("serverCorrect + serverWrong + serverSkip !== serverTotal"),
    "UI result requires server correct+wrong+skip = total");
  ok(officialExam.includes("if (!serverReview?.length)"),
    "unpublished answers are not preserved to profile/cache/review");
  ok(officialExam.includes("handleSubmitExam(true)"),
    "timeout auto-submit uses same server attempt (retry-safe)");
}

// ---- Live-shaped listBanks -> start routing (EXAM_NOT_FOUND regression) ----
// Preview list showed synthetic banks but Start answered EXAM_NOT_FOUND:
// bank rows merged into exams prop were reclassified backendExam and
// started via app-backend exam-attempts/start. Bank rows must stay on
// bank startAttempt with bankId (official) / mock_<target>_<fileId>.
{
  const { isBackendExamRow, dedupeExamsByBusinessKey } = await import("../src/utils/examBankLoad.ts");
  const { normalizeMockBanks } = await import("../src/services/examService.ts");
  const officialBankRow = { id: "TEST-WP06", bankId: "TEST-WP06",
    title: "TEST WP06 - Kiem tra synthetic", createdBy: "legacy_apps_script",
    bankMode: "exam", bankStatus: "open", apiSource: "official" };
  ok(!isBackendExamRow(officialBankRow), "live official bank row is not backendExam");
  for (const target of ["DQTV", "LLTT"]) {
    const banks = normalizeMockBanks({ banks: [{ id: `file-${target.toLowerCase()}`,
      title: `TEST WP06 - Thi thu ${target} synthetic`, type: "gsheet",
      folderId: `folder-${target.toLowerCase()}`, target }] },
      { key: target, label: target, folderId: `folder-${target.toLowerCase()}` });
    eq(banks[0].bankId, `mock_${target}_file-${target.toLowerCase()}`,
      `live ${target} listBanks maps to startAttempt examCode`);
    const propRow = { id: banks[0].bankId, bankId: banks[0].bankId, title: banks[0].title,
      createdBy: "legacy_apps_script", bankMode: "mock", bankStatus: "open", apiSource: "mock" };
    ok(!isBackendExamRow(propRow), `live ${target} bank row is not backendExam`);
    const merged = dedupeExamsByBusinessKey([{ ...propRow }, propRow]);
    ok(!(merged[0] as any).backendExam, `live ${target} merged card starts via bank`);
  }
  ok(isBackendExamRow({ id: "exam_1", createdBy: "admin-1", assessmentType: "official" }),
    "assessment exam row remains backendExam");
}

console.log(`wp06-exam-backends: ${n} checks PASS`);
