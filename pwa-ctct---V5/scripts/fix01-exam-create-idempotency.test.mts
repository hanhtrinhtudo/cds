// FIX-01 — exam-create idempotency behavioral tests.
// Executes the real Apps Script QB/EXAM block (TEST + Production source)
// against an in-memory sheet fake: same operation+payload returns the
// existing exam, different payload conflicts, the operation is scoped to
// the actor, legacy rows are untouched, and the script lock serializes
// concurrent retries. Also covers the shared TS decision rules used by
// Express and the AdminPanel stable-attempt/busy wiring. No live writes.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  decideExamCreateOperation, examCreateFingerprintSource,
} from "../src/utils/examCreateOperation.ts";

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ---------- shared TS rules (Express mirror) ----------
ok("FIX01 canonical fingerprint is stable across date formats/whitespace", () => {
  const a = examCreateFingerprintSource({ id: "exam_1", title: " Kỳ A ", topicIds: ["t1"],
    durationMinutes: 30, questionCount: 10, startDate: "2026-12-27T00:00:00.000Z",
    endDate: "2027-01-03T00:00:00.000Z" });
  const b = examCreateFingerprintSource({ id: "exam_1", title: "Kỳ A", topicIds: ["t1"],
    durationMinutes: 30.9, questionCount: 10, assessmentType: "official", allowReview: true,
    startDate: "2026-12-27T07:00:00+07:00", endDate: "2027-01-03T07:00:00+07:00",
    assignedUserIds: [], assignedVillageIds: [], assignedMilitiaCategories: [] });
  assert.equal(a, b);
  assert.notEqual(a, examCreateFingerprintSource({ id: "exam_1", title: "Kỳ B", topicIds: ["t1"],
    durationMinutes: 30, questionCount: 10 }));
});

ok("FIX01 decision: retry / conflict / actor scope / legacy recompute", () => {
  const payload = { id: "exam_1", title: "Kỳ A", topicIds: ["t1"], durationMinutes: 30, questionCount: 10 };
  const hash = sha256(examCreateFingerprintSource(payload));
  const stored = [{ ...payload, createdBy: "admin1", operationId: "op1", operationFingerprint: hash }];
  const decide = (existing: any[], actorId: string, operationId: string, fingerprintHash: string) =>
    decideExamCreateOperation(existing, { actorId, operationId, fingerprintHash, hashSource: sha256 });
  assert.equal(decide(stored, "admin1", "op1", hash).kind, "retry");
  assert.equal(decide(stored, "admin1", "op1", sha256("khác")).kind, "conflict");
  assert.equal(decide(stored, "admin2", "op1", hash).kind, "new", "scoped to actor");
  assert.equal(decide(stored, "admin1", "", hash).kind, "new");
  const legacy = [{ ...payload, createdBy: "admin1", operationId: "op1" }]; // no fingerprint column value
  assert.equal(decide(legacy, "admin1", "op1", hash).kind, "retry");
});

// ---------- Apps Script mirrors ----------
const LEGACY_EXAM_HEADERS = ["ExamID", "Title", "Description", "TopicIDsJSON", "DurationMinutes",
  "QuestionCount", "AssessmentType", "LifecycleStatus", "ApprovedBy", "ApprovedAt", "PublishedAt",
  "CreatedBy", "CreatedAt", "UpdatedAt", "AllowReview", "StartDate", "EndDate", "AssignmentScope",
  "AssignedUserIdsJSON", "AssignedVillageIdsJSON", "AssignedMilitiaCategoriesJSON"];

function loadAppsScript(path: string) {
  const src = readFileSync(new URL(path, import.meta.url), "utf8");
  const start = src.indexOf("/* ===== WP-03 QB-01..04");
  const end = src.indexOf("/* ===== WP-03 QB/EXAM END ===== */");
  assert.ok(start >= 0 && end > start, `${path}: QB/EXAM block missing`);
  const block = src.slice(start, end);
  const headerLines = src.split("\n").filter(line => /^  assessment_(questions|exams|attempts|results):/.test(line));
  assert.equal(headerLines.length, 4, `${path}: assessment headers`);
  const headers = new Function(`return {${headerLines.join("\n")}};`)();
  assert.ok(headers.assessment_exams.includes("OperationID"), "operation header declared");
  assert.ok(headers.assessment_exams.includes("OperationFingerprint"), "fingerprint header declared");

  const sheets = new Map<string, { headers: string[]; rows: any[][] }>();
  const sheetOf = (name: string) => {
    if (!sheets.has(name)) sheets.set(name, { headers: [], rows: [] });
    return sheets.get(name)!;
  };
  // Legacy assessment_exams sheet: pre-FIX-01 headers + the two published
  // duplicate rows from the evidence (must never be modified/deleted).
  const legacy = sheetOf("assessment_exams");
  legacy.headers = [...LEGACY_EXAM_HEADERS];
  for (const id of ["exam_1798353191420", "exam_1798353196977"]) {
    const row = LEGACY_EXAM_HEADERS.map(() => "");
    const set = (h: string, v: any) => { row[LEGACY_EXAM_HEADERS.indexOf(h)] = v; };
    set("ExamID", id); set("Title", "TEST-HC-KT"); set("TopicIDsJSON", '["topic1"]');
    set("DurationMinutes", 30); set("QuestionCount", 2); set("AssessmentType", "official");
    set("LifecycleStatus", "published"); set("CreatedBy", "admin1");
    legacy.rows.push(row);
  }
  const actors: Record<string, any> = {
    "tok-admin": { id: "admin1", role: "admin", villageId: "YT01", militiaCategory: "" },
    "tok-admin2": { id: "admin2", role: "admin", villageId: "YT01", militiaCategory: "" },
    "tok-officer": { id: "officer1", role: "political_officer", villageId: "YT01", militiaCategory: "" },
  };
  let uuid = 0;
  let lockHeld = false;
  let onWrite: (() => void) | null = null;
  const stubs = {
    PERSISTENCE_HEADERS_: headers,
    nowISO: () => new Date().toISOString(),
    j: (obj: any) => obj,
    sha256Hex: sha256,
    Utilities: { getUuid: () => `uuid-${++uuid}-0000-0000-0000-000000000000` },
    LockService: { getScriptLock: () => ({
      waitLock() { if (lockHeld) throw new Error("LOCK_BLOCKED"); lockHeld = true; },
      releaseLock() { lockHeld = false; },
    }) },
    getOrCreateSpreadsheet_: () => ({
      getSheetByName: (name: string) => sheets.has(name) ? { __name: name } : null,
      insertSheet: (name: string) => { sheetOf(name); return { __name: name }; },
    }),
    ensureHeaders_: (sheet: any, required: string[]) => {
      const store = sheetOf(sheet.__name);
      for (const header of required) if (!store.headers.includes(header)) store.headers.push(header);
    },
    makeRowMap_: (sheet: any) => {
      const store = sheetOf(sheet.__name);
      return { headers: store.headers, rows: store.rows.map((row, index) => {
        const obj: any = { _rowNumber: index + 2 };
        store.headers.forEach((header, i) => { obj[header] = row[i] ?? ""; });
        return obj;
      }) };
    },
    findRowByKey_: (map: any, key: any) =>
      map.rows.find((row: any) => Object.entries(key).every(([k, v]) => String(row[k]) === String(v))) || null,
    writeObjectRow_: (sheet: any, rowNumber: number | null, object: any) => {
      const store = sheetOf(sheet.__name);
      const row = store.headers.map(header => object[header] ?? "");
      if (rowNumber) store.rows[rowNumber - 2] = row; else store.rows.push(row);
      if (onWrite) { const cb = onWrite; onWrite = null; cb(); }
    },
    updateObjectRow_: (sheet: any, rowNumber: number, existing: any, changes: any) => {
      const store = sheetOf(sheet.__name);
      const merged = { ...existing, ...changes };
      store.rows[rowNumber - 2] = store.headers.map(header => merged[header] ?? "");
    },
    publicRow_: (row: any) => { const { _rowNumber, ...rest } = row; return rest; },
    requireActor_: (token: string) => {
      const actor = actors[token];
      if (!actor) throw new Error("Phiên đăng nhập đã hết hạn hoặc không hợp lệ.");
      return actor;
    },
    requireAdminActor_: (token: string, allowPolitical: boolean) => {
      const actor = stubs.requireActor_(token);
      const roles = allowPolitical ? ["admin", "political_officer", "instructor", "leader"] : ["admin"];
      if (!roles.includes(actor.role)) throw new Error("Không đủ quyền quản trị.");
      return actor;
    },
    listAllUsers_: () => Object.values(actors).map(a => ({ ...a, fullName: a.id, unit: "Ban CHQS xã Yên Thế" })),
    assignmentParticipants_: () => [],
    generateSpacedReviews_: () => [],
  };
  const names = Object.keys(stubs);
  const api = new Function(...names, `${block}
    return { actionAssessmentExamUpsert_, actionAssessmentExamTransition_, actionAssessmentExams_,
      actionAssessmentQuestionUpsert_, actionAssessmentQuestionTransition_ };`,
  )(...names.map(name => (stubs as any)[name]));
  const examRows = () => {
    const store = sheetOf("assessment_exams");
    return store.rows.map(row => Object.fromEntries(store.headers.map((h, i) => [h, row[i] ?? ""])));
  };
  return { api, sheets, examRows, setOnWrite: (cb: () => void) => { onWrite = cb; } };
}

for (const [label, path] of [
  ["TEST", "../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"],
  ["PROD-source", "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"],
] as const) {
  const { api, sheets, examRows, setOnWrite } = loadAppsScript(path);
  const admin = { token: "tok-admin" }, admin2 = { token: "tok-admin2" }, officer = { token: "tok-officer" };
  const payload = { id: "exam_fix01", operationId: "exam_create_fix01", title: "Kỳ kiểm tra FIX-01",
    description: "", topicIds: ["topic1"], durationMinutes: 30, questionCount: 2,
    assessmentType: "official", allowReview: true,
    startDate: "2026-12-27T00:00:00.000Z", endDate: "2027-01-03T00:00:00.000Z",
    assignmentScope: "all", assignedMilitiaCategories: [] };

  ok(`FIX01 Apps Script ${label}: create + identical retry = one exam`, () => {
    const first = api.actionAssessmentExamUpsert_({ ...admin, ...payload });
    assert.equal(first.item.id, "exam_fix01");
    assert.equal(first.operationId, "exam_create_fix01");
    const retry = api.actionAssessmentExamUpsert_({ ...admin, ...payload });
    assert.equal(retry.idempotent, true);
    assert.equal(retry.item.id, "exam_fix01");
    assert.equal(examRows().filter(r => r.ExamID === "exam_fix01").length, 1);
    const stored = examRows().find(r => r.ExamID === "exam_fix01")!;
    assert.equal(stored.OperationID, "exam_create_fix01");
    assert.equal(stored.OperationActorID, "admin1");
    assert.equal(stored.OperationAction, "assessment_exam_upsert");
    assert.match(stored.OperationFingerprint, /^[0-9a-f]{64}$/, "hashed fingerprint only");
    assert.ok(!stored.OperationFingerprint.includes("FIX-01"));
    // Header extension appended to the legacy sheet, legacy rows intact.
    const store = sheets.get("assessment_exams")!;
    assert.deepEqual(store.headers.slice(0, LEGACY_EXAM_HEADERS.length), LEGACY_EXAM_HEADERS);
    for (const id of ["exam_1798353191420", "exam_1798353196977"]) {
      const row = examRows().find(r => r.ExamID === id)!;
      assert.equal(row.Title, "TEST-HC-KT");
      assert.equal(row.LifecycleStatus, "published");
      assert.equal(row.OperationID ?? "", "");
    }
  });

  ok(`FIX01 Apps Script ${label}: same operation + different payload conflicts`, () => {
    assert.throws(() => api.actionAssessmentExamUpsert_({ ...admin, ...payload, title: "Tên khác" }),
      /OPERATION_CONFLICT/);
    assert.throws(() => api.actionAssessmentExamUpsert_({ ...admin, ...payload, id: "exam_other" }),
      /OPERATION_CONFLICT/);
    assert.equal(examRows().filter(r => r.ExamID === "exam_other").length, 0);
    // A fresh operation may not hijack the existing exam id either.
    assert.throws(() => api.actionAssessmentExamUpsert_({ ...admin, ...payload, operationId: "exam_create_new" }),
      /OPERATION_CONFLICT/);
  });

  ok(`FIX01 Apps Script ${label}: operation scoped to actor`, () => {
    const other = api.actionAssessmentExamUpsert_({ ...admin2, ...payload, id: "exam_fix01_b" });
    assert.equal(other.item.id, "exam_fix01_b", "same operationId, other actor = distinct operation");
    const retry = api.actionAssessmentExamUpsert_({ ...admin2, ...payload, id: "exam_fix01_b" });
    assert.equal(retry.idempotent, true);
  });

  ok(`FIX01 Apps Script ${label}: retry after publish returns existing; edit preserves operation`, () => {
    // Draft edit without operationId (PATCH path) keeps operation fields.
    api.actionAssessmentExamUpsert_({ ...admin, ...payload, operationId: undefined, description: "Đã sửa nháp" });
    const stored = examRows().find(r => r.ExamID === "exam_fix01")!;
    assert.equal(stored.OperationID, "exam_create_fix01");
    for (const qid of ["fix01-q1", "fix01-q2"]) {
      api.actionAssessmentQuestionUpsert_({ ...admin, question: { id: qid, topicId: "topic1",
        type: "single", questionText: `Câu ${qid}?`, options: ["A", "B"], correctAnswers: [0],
        explanation: "Giải thích.", difficulty: "Trung bình", lessonId: "lesson1",
        lessonTitle: "Bài 1", topicTitle: "Chuyên đề 1", source: "Tài liệu",
        versionLabel: "Bản 1", assessmentTypes: ["official"] } });
      api.actionAssessmentQuestionTransition_({ ...officer, id: qid, status: "approved" });
      api.actionAssessmentQuestionTransition_({ ...officer, id: qid, status: "published" });
    }
    api.actionAssessmentExamTransition_({ ...officer, id: "exam_fix01" }, "approved");
    api.actionAssessmentExamTransition_({ ...officer, id: "exam_fix01" }, "published");
    const retry = api.actionAssessmentExamUpsert_({ ...admin, ...payload });
    assert.equal(retry.idempotent, true, "published retry is idempotent, not EXAM_LOCKED");
    assert.equal(retry.item.lifecycleStatus, "published");
    assert.equal(examRows().filter(r => r.ExamID === "exam_fix01").length, 1);
  });

  ok(`FIX01 Apps Script ${label}: concurrent retry serializes on the script lock`, () => {
    const concurrent = { ...payload, id: "exam_fix01_c", operationId: "exam_create_fix01_c" };
    let blocked = "";
    setOnWrite(() => {
      // A second execution arriving mid-write must wait on the lock;
      // the fake surfaces that as LOCK_BLOCKED instead of interleaving.
      try { api.actionAssessmentExamUpsert_({ ...admin, ...concurrent }); }
      catch (err: any) { blocked = String(err?.message || err); }
    });
    const first = api.actionAssessmentExamUpsert_({ ...admin, ...concurrent });
    assert.equal(first.item.id, "exam_fix01_c");
    assert.equal(blocked, "LOCK_BLOCKED", "second execution cannot interleave the check-then-write");
    const retry = api.actionAssessmentExamUpsert_({ ...admin, ...concurrent });
    assert.equal(retry.idempotent, true);
    assert.equal(examRows().filter(r => r.ExamID === "exam_fix01_c").length, 1);
  });

  ok(`FIX01 Apps Script ${label}: no operationId keeps legacy upsert behaviour`, () => {
    const created = api.actionAssessmentExamUpsert_({ ...admin, title: "Kỳ cũ", topicIds: ["topic1"],
      durationMinutes: 20, questionCount: 1 });
    assert.ok(created.item.id.startsWith("exam_"));
    assert.equal(examRows().find(r => r.ExamID === created.item.id)!.OperationID ?? "", "");
  });
}

// ---------- frontend + Express wiring ----------
ok("FIX01 AdminPanel: busy guard + stable attempt identity", () => {
  const admin = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
  assert.match(admin, /createExamBusyRef\.current\) return/, "re-entry guard");
  assert.match(admin, /createExamAttemptRef/, "attempt retained in ref");
  assert.match(admin, /materialKey/, "reset on material form change");
  assert.match(admin, /id: attempt\.examId/, "stable exam id per attempt");
  assert.match(admin, /operationId: attempt\.operationId/, "stable operationId per attempt");
  assert.match(admin, /startDate: attempt\.startDate/, "captured default dates per attempt");
  assert.match(admin, /disabled=\{createExamBusy \|\|/, "submit disabled while busy");
  assert.match(admin, /createExamAttemptRef\.current = null/, "reset after success");
  assert.ok(!admin.includes('id: "exam_" + Date.now()'), "no per-submit regenerated exam id");
});

ok("FIX01 Express: POST /api/exams mirrors operation decision", () => {
  const server = readFileSync(new URL("../server.ts", import.meta.url), "utf8");
  assert.match(server, /decideExamCreateOperation\(await dbEngine\.getExams\(\)/);
  assert.match(server, /code: "OPERATION_CONFLICT"/);
  assert.match(server, /id: requestedId \|\|/, "honours stable client exam id");
  const repo = readFileSync(new URL("../src/db/repositories/examRepository.ts", import.meta.url), "utf8");
  assert.match(repo, /operation_id: exam\.operationId/);
  assert.match(repo, /operation_fingerprint: exam\.operationFingerprint/);
});

console.log(`\nFIX-01 exam-create idempotency: ${passed} passed`);
