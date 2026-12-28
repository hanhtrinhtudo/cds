// WP-06 Kiểm tra/Thi thử backends: vm harness with fake Sheets/Drive.
// Runs the real doGet/doPost of docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs and
// THI_THU_APPS_SCRIPT.gs against synthetic TEST data only (no network, no
// Production IDs): register/load/submit/grade/view own results, duplicate
// submit protection, auth identity (results are NOT readable by name+unit
// alone), bank-folder allowlist, DQTV/LLTT separation and leaderboards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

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
  constructor(public name: string, rows: any[][] = []) {
    this.data = rows.map((r) => [...r]);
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
  constructor(public id: string, sheets: Record<string, any[][]> = {}) {
    for (const [name, rows] of Object.entries(sheets)) this.sheets.set(name, new FakeSheet(name, rows));
  }
  getSheetByName(name: string) { return this.sheets.get(name) || null; }
  insertSheet(name: string) {
    const sh = new FakeSheet(name);
    this.sheets.set(name, sh);
    return sh;
  }
  getSheets() { return [...this.sheets.values()]; }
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
      getFileById: (id: string) => {
        const f = w.files.get(id);
        if (!f) throw new Error(`file_not_found:${id}`);
        return f;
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
    ["ID", "Họ và tên", "Tài khoản", "Đơn vị", "Vai trò", "Trạng thái"],
    ["u1", "Học Viên A", "learner.a", "Phòng Chính trị", "member", "active"],
    ["u2", "Học Viên B", "learner.b", "Phòng Tham mưu", "member", "active"],
    ["u3", "=HACK", "learner.c", "Phòng Chính trị", "member", "active"],
    ["u-admin", "Quản Trị", "admin.test", "Ban CHQS", "admin", "active"],
  ],
  "Phiên đăng nhập": [
    ["Token", "UserID", "Hết hạn"],
    ["tok-a", "u1", "2999-01-01T00:00:00.000Z"],
    ["tok-b", "u2", "2999-01-01T00:00:00.000Z"],
    ["tok-c", "u3", "2999-01-01T00:00:00.000Z"],
    ["tok-admin", "u-admin", "2999-01-01T00:00:00.000Z"],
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

  eq(api.get({ action: "ping" }).ok, true, "KT ping");
  eq(api.get({ action: "scan" }).error, "unknown_action", "KT admin scan is not routed over HTTP");
  const banks = api.get({ action: "listBanks" });
  eq(banks.ok, true, `KT listBanks ok ${JSON.stringify(banks)}`);
  eq(banks.banks.length, 2, "KT listBanks returns both banks");
  ok(banks.banks.every((b: any) => b.folderId === ""), "KT listBanks does not leak folderId");
  eq(banks.banks.find((b: any) => b.bankId === "KT01").status, "open", "KT01 open");
  eq(banks.banks.find((b: any) => b.bankId === "KT02").status, "closed", "KT02 closed");

  const questions = api.get({ action: "questions", bank: "KT01" });
  eq(questions.ok, true, "KT questions ok");
  eq(questions.questions.length, 3, "KT questions total");
  eq(api.get({ action: "questions", bank: "KT02" }).error, "bank_ended", "KT closed bank questions refused");
  eq(api.get({ action: "questions", bank: "NOPE" }).error, "bank_not_found", "KT unknown bank refused");

  // Submit: forged name/count must be ignored; server grades the answers map.
  const answers: Record<string, number[]> = {};
  questions.questions.forEach((q: any, i: number) => {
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
  eq(api.post({ ...submitBody, token: "", attemptId: "att-kt-2" }).error, "auth_required",
    "KT submit without token refused");
  eq(api.post({ ...submitBody, token: "tok-expired", attemptId: "att-kt-2" }).error, "auth_required",
    "KT submit with expired token refused");
  eq(api.post({ ...submitBody, attemptId: "att-kt-3", bankId: "KT02" }).error, "bank_ended",
    "KT submit to closed bank refused");
  eq(api.post({ ...submitBody, attemptId: "att-kt-4", total: 99 }).error, "invalid_submit_payload",
    "KT total mismatch refused");
  const { answers: _drop, ...noAnswers } = submitBody;
  eq(api.post({ ...noAnswers, attemptId: "att-kt-5" }).error, "invalid_submit_payload",
    "KT submit without answers refused (no client-trusted score)");
  eq(sum.getLastRow(), 2, "KT refused submits write nothing");

  // Formula injection: authenticated name starting with '=' is escaped in Sheets.
  const injected = api.post({ ...submitBody, token: "tok-c", attemptId: "att-kt-6" });
  eq(injected.ok, true, "KT submit for formula-name user ok");
  eq(sum.data[2][3], "'=HACK", "KT formula injection escaped");

  // Results: own only, by session token — never by name+unit alone.
  eq(api.get({ action: "results", bank: "KT01", token: "tok-a" }).error, "unknown_action",
    "KT results is POST-only (token not in URL)");
  const mine = api.post({ action: "results", bank: "KT01", token: "tok-a" });
  eq(mine.ok, true, "KT results ok for owner");
  eq(mine.itemsUser.length, 1, "KT results one summary row");
  eq(mine.itemsUser[0].userId, "u1", "KT results carries userId for frontend filter");
  eq(mine.itemsUser[0].percentAvg, 67, "KT results percentAvg");
  eq(api.post({ action: "results", bank: "KT01", user: "Học Viên A", unit: "Phòng Chính trị" }).error,
    "auth_required", "KT results by name+unit alone refused");
  eq(api.post({ action: "results", bank: "KT01", user: "Học Viên", token: "tok-b" }).itemsUser.length, 0,
    "KT results of another user are not visible (partial name ignored)");

  const board = api.get({ action: "leaderboard", bank: "Kiểm tra tháng 12", scope: "user", limit: "10" });
  eq(board.ok, true, "KT leaderboard ok");
  ok(board.items.some((i: any) => i.userName === "Học Viên A" && i.pct === 67), "KT leaderboard row");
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
  ok(api.get({}).up === true, "TT ping/root diagnostics");
  eq(api.get({ action: "nope" }).error, "unknown_action", "TT unknown action is an error, not UP");

  const banks = api.get({ action: "listBanks", folderId: "folder-dqtv" });
  eq(banks.ok, true, "TT listBanks DQTV ok");
  ok(banks.banks.some((b: any) => b.id === "file-dqtv" && b.type === "gsheet"), "TT listBanks row");
  eq(api.get({ action: "listBanks", folderId: "folder-other" }).error, "folder_not_allowed",
    "TT listBanks outside allowlist refused");
  ok(api.get({ action: "listBanks" }).banks.length >= 1, "TT listBanks defaults to configured DQTV/LLTT folders");

  const questions = api.get({ action: "questions", sheetId: "file-dqtv", tab: "Câu hỏi" });
  eq(questions.questions.length, 3, "TT questions DQTV");
  eq(questions.questions[0].answer, "B", "TT question answer letter");
  eq(api.get({ action: "questions", sheetId: "file-secret" }).error, "folder_not_allowed",
    "TT questions outside allowlist refused (no arbitrary sheet read)");
  const xlsx = api.get({ action: "questionsXlsx", fileId: "file-lltt", tab: "Câu hỏi" });
  eq(xlsx.questions.length, 2, "TT questionsXlsx LLTT");
  ok(w.trashed.length >= 1, "TT xlsx temp copy trashed");
  eq(api.get({ action: "mixQuestions", folderId: "folder-dqtv", limit: "2" }).questions.length, 2,
    "TT mixQuestions within allowlist");
  eq(api.get({ action: "mixQuestions", folderId: "folder-other" }).error, "folder_not_allowed",
    "TT mixQuestions outside allowlist refused");
  eq(api.get({ action: "materials", folderId: "folder-dqtv" }).files.length, 1, "TT materials PDF");
  eq(api.get({ action: "materials", folderId: "folder-other" }).error, "folder_not_allowed",
    "TT materials outside allowlist refused");

  // Submit DQTV: forged score/correct letters ignored, graded from bank.
  const submitBody = {
    action: "submitResult", token: "tok-a", attemptId: "att-tt-1",
    examCode: "mock_DQTV_file-dqtv", name: "Người Khác", unit: "Đơn vị khác",
    position: "", score: 3, total: 3, topic: "DQTV",
    details: [
      { index: 1, question: "Câu DQTV một", chosen: "B", correct: "A" },
      { index: 2, question: "Câu DQTV hai", chosen: "B", correct: "B" },
      { index: 3, question: "Câu DQTV ba", chosen: "", correct: "A" },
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
  eq(api.post({ ...submitBody, attemptId: "att-tt-5", examCode: "mock_DQTV_file-secret" },
    { action: "submitResult" }).error, "folder_not_allowed", "TT submit bank outside allowlist refused");
  eq(api.post({ ...submitBody, attemptId: "att-tt-6", details: submitBody.details.slice(0, 2) },
    { action: "submitResult" }).error, "invalid_submit_payload", "TT details/total mismatch refused");
  eq(api.post({
    ...submitBody, attemptId: "att-tt-7",
    details: submitBody.details.map((d, i) => i === 0 ? { ...d, question: "Câu không có trong ngân hàng" } : d),
  }, { action: "submitResult" }).error, "invalid_submit_payload", "TT unknown question refused");
  eq(sum.getLastRow(), rowsAfterDuplicate, "TT refused submits write nothing");

  // Submit LLTT (xlsx bank) for the same learner.
  const llttSubmit = api.post({
    action: "submitResult", token: "tok-a", attemptId: "att-tt-lltt",
    examCode: "mock_LLTT_file-lltt", score: 0, total: 2, topic: "LLTT",
    details: [
      { index: 1, question: "Câu LLTT một", chosen: "D", correct: "A" },
      { index: 2, question: "Câu LLTT hai", chosen: "A", correct: "B" },
    ],
  }, { action: "submitResult" });
  eq(llttSubmit.correct, 2, "TT LLTT xlsx bank graded server-side");

  // myResults: session identity only.
  eq(api.get({ action: "myResults", bank: "mock_DQTV_file-dqtv", token: "tok-a" }).error, "unknown_action",
    "TT myResults is POST-only (token not in URL)");
  const mineDqtv = api.post({ action: "myResults", bank: "mock_DQTV_file-dqtv", token: "tok-a" });
  eq(mineDqtv.rows.length, 1, "TT myResults DQTV own row only");
  eq(mineDqtv.rows[0].userId, "u1", "TT myResults carries userId");
  eq(mineDqtv.rows[0].pct, 33, "TT myResults pct");
  eq(api.post({ action: "myResults", name: "Học Viên A", unit: "Phòng Chính trị" }).error,
    "auth_required", "TT myResults by name+unit alone refused");
  const otherView = api.post({ action: "myResults", name: "Học Viên A", unit: "Phòng Chính trị", token: "tok-b" });
  ok(otherView.rows.every((r: any) => r.userId === "u2" && r.pct !== 33),
    "TT myResults cannot read another learner by name+unit (only own rows)");
  eq(api.post({ action: "myResults", token: "tok-a" }).rows.length, 2,
    "TT myResults without bank returns own DQTV+LLTT rows");

  // Leaderboards stay separated by examCode/target.
  const boardDqtv = api.get({ action: "leaderboard", bank: "mock_DQTV_file-dqtv", scope: "user" });
  eq(boardDqtv.ok, true, "TT leaderboard DQTV ok");
  ok(boardDqtv.items.some((i: any) => i.name === "Học Viên A" && i.pct === 33), "TT leaderboard DQTV A");
  ok(boardDqtv.items.some((i: any) => i.name === "Học Viên B" && i.pct === 100), "TT leaderboard DQTV B");
  ok(!boardDqtv.items.some((i: any) => i.name === "Thường Trực Cũ"),
    "TT leaderboard DQTV excludes LLTT legacy row");
  const boardLltt = api.get({ action: "leaderboard", bank: "mock_LLTT_file-lltt", scope: "user" });
  ok(boardLltt.items.some((i: any) => i.name === "Học Viên A" && i.pct === 100), "TT leaderboard LLTT A");
  ok(boardLltt.items.some((i: any) => i.name === "Thường Trực Cũ"),
    "TT leaderboard LLTT includes matching legacy row");
  eq(boardLltt.legacyRowsIncluded, 1, "TT legacy rows counted explicitly");
  ok(!boardLltt.items.some((i: any) => i.name === "Học Viên B"),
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
      .filter((v) => !v.includes("/") && !/^[A-Z_]+$/.test(v) && !/^[a-z_]+$/.test(v));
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
}

console.log(`wp06-exam-backends: ${n} checks PASS`);
