// WP-03 QB-01..04 / EXAM-01..04 behavioral tests.
// Exercises the shared TS rules (src/utils/questionBank.ts, used by
// server.ts), the preview backend routing, and the Apps Script QB/EXAM
// block extracted from BOTH the TEST script and the Production source,
// run against an in-memory sheet store (no live TEST/Production writes).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  eligibleExamQuestions, examSubmitDecision, gradeExamSnapshot,
  matchesQuestionBankStatusFilter, normalizeBankStatus, paginateQuestionBank, questionBankEditError,
  questionBankTransitionError, questionBankValidationIssues,
  redactSnapshotForLearner, snapshotExamQuestions, validSnapshotAnswers,
} from "../src/utils/questionBank.ts";
import { resolvePreviewEnv } from "../src/config/previewBackend.ts";
// WP-06 FIX-07: real pin only in deploy-preview bundle; synthetic pin here.
const PREVIEW_PINS = { testBackendUrl: "https://test-pin.example/exec",
  previewCatalogUrl: "https://catalog-pin.example/exec",
    officialExamUrl: "https://official-test-pin.example/exec", mockExamUrl: "https://mock-test-pin.example/exec" };

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const throws = (fn: () => unknown, pattern: RegExp) =>
  assert.throws(fn as any, pattern);

const completeQuestion = (id: string, extra: any = {}) => ({
  id, topicId: "topic1", type: "single",
  questionText: `Câu hỏi ${id}?`, options: ["Đáp án A", "Đáp án B", "Đáp án C"],
  correctAnswers: [1], explanation: "Giải thích đã xác nhận.",
  difficulty: "Trung bình", lessonId: "lesson1", lessonTitle: "Bài 1",
  source: "Tài liệu đã duyệt", versionLabel: "Bản 1",
  assessmentTypes: ["review", "mock", "official"], ...extra,
});

// ---------- QB-01 validation (shared TS) ----------
ok("QB01 structural + complete-record validation", () => {
  assert.deepEqual(questionBankValidationIssues(completeQuestion("q1"), { complete: true }), []);
  assert.ok(questionBankValidationIssues({ topicId: "t", questionText: "Q", options: ["A"], correctAnswers: [0] })
    .includes("OPTIONS_INVALID"));
  assert.ok(questionBankValidationIssues(completeQuestion("q2", { options: ["A", "a", "B"] }))
    .includes("OPTIONS_DUPLICATED"));
  assert.ok(questionBankValidationIssues(completeQuestion("q3", { correctAnswers: [0, 1] }))
    .includes("SINGLE_ANSWER_REQUIRED"));
  assert.ok(questionBankValidationIssues(completeQuestion("q4", { correctAnswers: [9] }))
    .includes("CORRECT_ANSWERS_INVALID"));
  // phase0203 regression: empty explanation on create is invalid (400),
  // not a storable draft.
  assert.ok(questionBankValidationIssues(
    { topicId: "t", type: "single", questionText: "Bad", options: ["A", "B"], correctAnswers: [0], explanation: "" })
    .includes("EXPLANATION_REQUIRED"));
  const incomplete = questionBankValidationIssues(
    { topicId: "t", questionText: "Q", options: ["A", "B"], correctAnswers: [0], type: "single" },
    { complete: true });
  for (const code of ["LESSON_REQUIRED", "SOURCE_REQUIRED", "VERSION_REQUIRED",
    "ASSESSMENT_TYPES_REQUIRED", "EXPLANATION_REQUIRED"])
    assert.ok(incomplete.includes(code), code);
});

// ---------- QB-02 lifecycle (shared TS) ----------
ok("QB02 lifecycle transitions + locked content", () => {
  const q = completeQuestion("q1");
  assert.equal(questionBankTransitionError("draft", "approved", q), null);
  assert.equal(questionBankTransitionError("approved", "published", q), null);
  assert.equal(questionBankTransitionError("published", "retired", q), null);
  assert.equal(questionBankTransitionError("draft", "published", q), "QUESTION_TRANSITION_INVALID");
  assert.equal(questionBankTransitionError("retired", "draft", q), "QUESTION_TRANSITION_INVALID");
  assert.equal(questionBankTransitionError("published", "published", q), null); // idempotent
  assert.match(String(questionBankTransitionError("draft", "approved",
    { topicId: "t", questionText: "Q", options: ["A", "B"], correctAnswers: [0] })), /^QUESTION_INCOMPLETE:/);
  assert.equal(questionBankEditError("draft"), null);
  assert.equal(questionBankEditError("published"), "QUESTION_LOCKED");
  assert.equal(normalizeBankStatus("active"), "published"); // legacy rows
  assert.equal(normalizeBankStatus(""), "published");
  assert.equal(normalizeBankStatus("bogus"), "draft");
  // Lọc "Đã duyệt": approved là giai đoạn trung gian, câu đã duyệt thường
  // đã công bố (legacy active/trống cũng đọc là published) nên lọc phải
  // gồm approved+published; trạng thái khác vẫn lọc đúng từng trạng thái.
  assert.equal(matchesQuestionBankStatusFilter("approved", "approved"), true);
  assert.equal(matchesQuestionBankStatusFilter("published", "approved"), true);
  assert.equal(matchesQuestionBankStatusFilter("active", "approved"), true);
  assert.equal(matchesQuestionBankStatusFilter("", "approved"), true);
  assert.equal(matchesQuestionBankStatusFilter("draft", "approved"), false);
  assert.equal(matchesQuestionBankStatusFilter("retired", "approved"), false);
  assert.equal(matchesQuestionBankStatusFilter("approved", "published"), false);
  assert.equal(matchesQuestionBankStatusFilter("published", "published"), true);
  assert.equal(matchesQuestionBankStatusFilter("draft", "draft"), true);
  assert.equal(matchesQuestionBankStatusFilter("published", ""), true);
  assert.equal(matchesQuestionBankStatusFilter("draft", undefined), true);
});

// ---------- QB-04 pagination >100 (shared TS) ----------
ok("QB04 pagination beyond 100 with exact totals", () => {
  const rows = Array.from({ length: 125 }, (_, i) => ({ id: `q${i + 1}` }));
  const p1 = paginateQuestionBank(rows, 1, 50);
  const p3 = paginateQuestionBank(rows, 3, 50);
  assert.deepEqual([p1.items.length, p1.total, p1.pagination.totalPages], [50, 125, 3]);
  assert.deepEqual([p3.items.length, p3.items[0].id, p3.items.at(-1).id], [25, "q101", "q125"]);
  assert.equal(paginateQuestionBank(rows, 99, 50).pagination.page, 3);
  assert.equal(paginateQuestionBank(rows, 1, 500).pagination.pageSize, 100);
  assert.equal(paginateQuestionBank([], 1, 50).pagination.totalPages, 1);
});

// ---------- EXAM snapshot/grading/idempotency (shared TS) ----------
ok("EXAM02/03/04 snapshot grading, redaction, submit decision", () => {
  const bank = [completeQuestion("a"), completeQuestion("b", { correctAnswers: [0] }),
    completeQuestion("c", { bankStatus: "draft" }), completeQuestion("d", { assessmentTypes: ["mock"] })];
  const eligible = eligibleExamQuestions(
    bank.map(q => ({ ...q, bankStatus: (q as any).bankStatus || "published" })),
    { topicIds: ["topic1"], assessmentType: "official" });
  assert.deepEqual(eligible.map(q => q.id), ["a", "b"]); // draft + mock-only excluded
  const snapshot = snapshotExamQuestions(eligible);
  const learnerView = redactSnapshotForLearner(snapshot);
  assert.ok(learnerView.every(q => q.correctAnswers.length === 0 && q.explanation === ""));
  assert.equal(validSnapshotAnswers({ a: [1], z: [0] }, snapshot), false);
  assert.equal(validSnapshotAnswers({ a: [1, 1] }, snapshot), false);
  const graded = gradeExamSnapshot(snapshot, { a: [1] });
  assert.deepEqual([graded.correct, graded.wrong, graded.skip, graded.total, graded.score, graded.classification],
    [1, 0, 1, 2, 5, "Đạt"]);
  const existing = { userId: "u1", status: "graded", answers: { a: [1], b: [0] } };
  assert.equal(examSubmitDecision(existing, "u1", { b: [0], a: [1] }), "idempotent");
  assert.equal(examSubmitDecision(existing, "u1", { a: [0] }), "conflict");
  assert.equal(examSubmitDecision(existing, "u2", { a: [1], b: [0] }), "owner-conflict");
  assert.equal(examSubmitDecision(null, "u1", {}), "create");
});

// ---------- EXAM-01 preview isolation routing ----------
ok("EXAM01 preview exam/mock/news pinned to TEST, folders blocked", () => {
  const penv = {
    VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test",
    VITE_EXAM_API_URL: "https://prod.example/exec",
    VITE_MOCK_EXAM_API_URL: "https://prod-mock.example/exec",
    VITE_BANK_DQTV: "prod-folder", VITE_NEWS_API_URL: "https://prod.example/news",
  };
  assert.equal(resolvePreviewEnv(penv, "VITE_EXAM_API_URL", PREVIEW_PINS), PREVIEW_PINS.officialExamUrl);
  for (const key of ["VITE_MOCK_EXAM_API_URL", "VITE_TRY_EXAM_API_URL"])
    assert.equal(resolvePreviewEnv(penv, key, PREVIEW_PINS), PREVIEW_PINS.mockExamUrl, key);
  assert.equal(resolvePreviewEnv(penv, "VITE_BANK_DQTV"), "");
  assert.equal(resolvePreviewEnv(penv, "VITE_NEWS_API_URL", PREVIEW_PINS), PREVIEW_PINS.testBackendUrl,
    "DISC-02: Preview news pinned to TEST Apps Script, never Production news");
  // Unverified context never falls back to configured Production values.
  assert.equal(resolvePreviewEnv({ VITE_EXAM_API_URL: "https://prod.example/exec" }, "VITE_EXAM_API_URL"), "");
  assert.equal(resolvePreviewEnv(
    { VITE_DEPLOY_CONTEXT: "production", VITE_EXAM_API_URL: "https://prod.example/exec" },
    "VITE_EXAM_API_URL"), "https://prod.example/exec");
  const examService = readFileSync(new URL("../src/services/examService.ts", import.meta.url), "utf8");
  assert.match(examService, /isTestExamBackend/);
  assert.match(examService, /answers: answersMap/);
  const admin = readFileSync(new URL("../src/components/AdminPanel.tsx", import.meta.url), "utf8");
  assert.ok(!admin.includes("visibleQuestions.slice(0, 100)"), "bank must paginate, not truncate at 100");
  const qbPanel = readFileSync(new URL("../src/components/admin/QuestionBankPanel.tsx", import.meta.url), "utf8");
  assert.match(qbPanel, /Trang \$\{page\}\/\$\{pages\}/);
});

// ---------- Apps Script mirrors (TEST + Production source) ----------
function loadAppsScript(path: string) {
  const src = readFileSync(new URL(path, import.meta.url), "utf8");
  const start = src.indexOf("/* ===== WP-03 QB-01..04");
  const end = src.indexOf("/* ===== WP-03 QB/EXAM END ===== */");
  assert.ok(start >= 0 && end > start, `${path}: QB/EXAM block missing`);
  const block = src.slice(start, end);
  const headerLines = src.split("\n").filter(line => /^  assessment_(questions|exams|attempts|results):/.test(line));
  assert.equal(headerLines.length, 4, `${path}: assessment headers`);
  const headers = new Function(`return {${headerLines.join("\n")}};`)();

  const sheets = new Map<string, { headers: string[]; rows: any[][] }>();
  const sheetOf = (name: string) => {
    if (!sheets.has(name)) sheets.set(name, { headers: [], rows: [] });
    return sheets.get(name)!;
  };
  const actors: Record<string, any> = {
    "tok-admin": { id: "admin1", role: "admin", villageId: "YT01", militiaCategory: "" },
    "tok-officer": { id: "officer1", role: "political_officer", villageId: "YT01", militiaCategory: "" },
    "tok-instructor": { id: "inst1", role: "instructor", villageId: "YT01", militiaCategory: "" },
    "tok-learner": { id: "u1", role: "member", villageId: "YT01", militiaCategory: "mobile" },
    "tok-outsider": { id: "u2", role: "member", villageId: "YT99", militiaCategory: "mobile" },
  };
  let uuid = 0;
  const stubs = {
    PERSISTENCE_HEADERS_: headers,
    nowISO: () => new Date().toISOString(),
    sha256Hex: (s: string) => createHash("sha256").update(String(s)).digest("hex"),
    j: (obj: any) => obj,
    Utilities: { getUuid: () => `uuid-${++uuid}-0000-0000-0000-000000000000` },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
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
      return {
        headers: store.headers,
        rows: store.rows.map((row, index) => {
          const obj: any = { _rowNumber: index + 2 };
          store.headers.forEach((header, i) => { obj[header] = row[i] ?? ""; });
          return obj;
        }),
      };
    },
    findRowByKey_: (map: any, key: any) =>
      map.rows.find((row: any) => Object.entries(key).every(([k, v]) => String(row[k]) === String(v))) || null,
    writeObjectRow_: (sheet: any, rowNumber: number | null, object: any) => {
      const store = sheetOf(sheet.__name);
      const row = store.headers.map(header => object[header] ?? "");
      if (rowNumber) store.rows[rowNumber - 2] = row; else store.rows.push(row);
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
    return { actionAssessmentQuestionsList_, actionAssessmentQuestionUpsert_,
      actionAssessmentQuestionTransition_, actionAssessmentExamUpsert_,
      actionAssessmentExamTransition_, actionAssessmentExams_,
      actionAssessmentExamDetail_, actionAssessmentExamStart_,
      actionAssessmentExamSaveDraft_, actionAssessmentSubmit_,
      actionAssessmentResults_, actionAssessmentReview_,
      qbLegacyBanks_, qbLegacyQuestions_, qbLegacySubmit_, qbLegacyResults_ };`,
  )(...names.map(name => (stubs as any)[name]));
  return { api, sheets, src };
}

for (const [label, path] of [
  ["TEST", "../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"],
  ["PROD-source", "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"],
] as const) {
  const { api, sheets, src } = loadAppsScript(path);
  const admin = { token: "tok-admin" }, officer = { token: "tok-officer" },
    instructor = { token: "tok-instructor" }, learner = { token: "tok-learner" },
    outsider = { token: "tok-outsider" };

  ok(`Apps Script ${label} QB01/QB02 validation + lifecycle`, () => {
    throws(() => api.actionAssessmentQuestionUpsert_({ ...admin, question: { topicId: "topic1", questionText: "Q", options: ["A"], correctAnswers: [0] } }),
      /QUESTION_INVALID:.*OPTIONS_INVALID/);
    throws(() => api.actionAssessmentQuestionUpsert_({ ...admin, question: { topicId: "topic1", type: "single", questionText: "Bad", options: ["A", "B"], correctAnswers: [0], explanation: "" } }),
      /QUESTION_INVALID:.*EXPLANATION_REQUIRED/);
    const created = api.actionAssessmentQuestionUpsert_({ ...instructor, question: completeQuestion("qb1") }).item;
    assert.equal(created.bankStatus, "draft"); // never smuggled to published
    throws(() => api.actionAssessmentQuestionTransition_({ ...officer, id: "qb1", status: "published" }),
      /QUESTION_TRANSITION_INVALID/);
    throws(() => api.actionAssessmentQuestionTransition_({ ...instructor, id: "qb1", status: "approved" }),
      /FORBIDDEN/);
    const approved = api.actionAssessmentQuestionTransition_({ ...officer, id: "qb1", status: "approved" }).item;
    assert.equal(approved.bankStatus, "approved");
    throws(() => api.actionAssessmentQuestionTransition_({ ...officer, id: "qb1", status: "draft" }),
      /REVIEW_NOTE_REQUIRED/);
    const published = api.actionAssessmentQuestionTransition_({ ...officer, id: "qb1", status: "published" }).item;
    assert.equal(published.bankStatus, "published");
    assert.ok(published.history.length >= 3);
    // Idempotent transition retry + locked content edit.
    assert.equal(api.actionAssessmentQuestionTransition_({ ...officer, id: "qb1", status: "published" }).idempotent, true);
    throws(() => api.actionAssessmentQuestionUpsert_({ ...admin, question: completeQuestion("qb1", { questionText: "Sửa sau công bố?" }) }),
      /QUESTION_LOCKED/);
    // Incomplete record cannot be approved.
    api.actionAssessmentQuestionUpsert_({ ...admin, question: { id: "qb-bare", topicId: "topic1", type: "single", questionText: "Q?", options: ["A", "B"], correctAnswers: [0], explanation: "Giải thích." } });
    throws(() => api.actionAssessmentQuestionTransition_({ ...officer, id: "qb-bare", status: "approved" }),
      /QUESTION_INCOMPLETE:/);
    // Self-approval by a non-admin creator is refused.
    api.actionAssessmentQuestionUpsert_({ ...officer, question: completeQuestion("qb-self") });
    throws(() => api.actionAssessmentQuestionTransition_({ ...officer, id: "qb-self", status: "approved" }),
      /FORBIDDEN/);
  });

  ok(`Apps Script ${label} QB03/QB04 visibility + pagination >100`, () => {
    for (let i = 1; i <= 125; i++)
      api.actionAssessmentQuestionUpsert_({ ...admin, question: completeQuestion(`page-${String(i).padStart(3, "0")}`) });
    const page1 = api.actionAssessmentQuestionsList_({ ...admin, page: 1, pageSize: 50 });
    const page3 = api.actionAssessmentQuestionsList_({ ...admin, page: 3, pageSize: 50 });
    assert.ok(page1.total >= 125 && page1.items.length === 50);
    assert.equal(page3.pagination.page, 3);
    assert.ok(page3.items.length >= 25);
    const ids = new Set([...page1.items, ...api.actionAssessmentQuestionsList_({ ...admin, page: 2, pageSize: 50 }).items, ...page3.items].map((q: any) => q.id));
    assert.ok(ids.size >= 125, "every bank question reachable across pages");
    assert.equal(api.actionAssessmentQuestionsList_({ ...admin, page: 1, pageSize: 500 }).pagination.pageSize, 100);
    // Lọc "Đã duyệt" gồm approved (chờ công bố) + published (đã duyệt và
    // công bố), không gồm nháp; lọc "Đã công bố" vẫn đúng riêng published.
    api.actionAssessmentQuestionUpsert_({ ...admin, question: completeQuestion("qb-approved") });
    api.actionAssessmentQuestionTransition_({ ...officer, id: "qb-approved", status: "approved" });
    const approvedFilter = api.actionAssessmentQuestionsList_({ ...admin, bankStatus: "approved", search: "Câu hỏi qb", page: 1, pageSize: 100 });
    assert.deepEqual(approvedFilter.items.map((q: any) => q.id).sort(), ["qb-approved", "qb1"],
      "Đã duyệt = approved + published, drafts excluded");
    assert.equal(approvedFilter.total, 2);
    const publishedFilter = api.actionAssessmentQuestionsList_({ ...admin, bankStatus: "published", search: "Câu hỏi qb", page: 1, pageSize: 100 });
    assert.deepEqual(publishedFilter.items.map((q: any) => q.id), ["qb1"],
      "Đã công bố stays exact published");
    const draftFilter = api.actionAssessmentQuestionsList_({ ...admin, bankStatus: "draft", search: "Câu hỏi qb", page: 1, pageSize: 100 });
    assert.deepEqual(draftFilter.items.map((q: any) => q.id), ["qb-self"],
      "Nháp stays exact draft");
    // Learner: published review only, answers/explanation redacted.
    const learnerList = api.actionAssessmentQuestionsList_({ ...learner, page: 1, pageSize: 100 });
    assert.ok(learnerList.items.length >= 1);
    assert.ok(learnerList.items.every((q: any) => q.bankStatus === "published" && !("correctAnswers" in q) && !("explanation" in q)));
    assert.ok(!learnerList.items.some((q: any) => q.id.startsWith("page-")), "drafts hidden from learner");
  });

  // Publish a 2-question official exam + 1-question mock for EXAM tests.
  for (const [id, correct] of [["ex1", 1], ["ex2", 0]] as const) {
    api.actionAssessmentQuestionUpsert_({ ...admin, question: completeQuestion(id, { correctAnswers: [correct] }) });
    api.actionAssessmentQuestionTransition_({ ...officer, id, status: "approved" });
    api.actionAssessmentQuestionTransition_({ ...officer, id, status: "published" });
  }
  api.actionAssessmentExamUpsert_({ ...admin, id: "exam-official", title: "Kiểm tra chính thức TEST",
    topicIds: ["topic1"], durationMinutes: 30, questionCount: 2, assessmentType: "official",
    assignedVillageIds: ["YT01"] });
  api.actionAssessmentExamUpsert_({ ...admin, id: "exam-mock", title: "Thi thử TEST",
    topicIds: ["topic1"], durationMinutes: 30, questionCount: 2, assessmentType: "mock" });
  api.actionAssessmentExamUpsert_({ ...admin, id: "exam-short", title: "Đề thiếu câu",
    topicIds: ["topic1"], durationMinutes: 30, questionCount: 50, assessmentType: "official" });

  ok(`Apps Script ${label} EXAM exam lifecycle + audience isolation`, () => {
    throws(() => api.actionAssessmentExamTransition_({ ...officer, id: "exam-short" }, "approved"),
      /QUESTION_BANK_NOT_CONFIGURED/);
    // Draft exam invisible/unstartable for learner.
    assert.ok(!api.actionAssessmentExams_({ ...learner }).items.some((e: any) => e.id === "exam-official"));
    throws(() => api.actionAssessmentExamStart_({ ...learner, examId: "exam-official" }), /EXAM_NOT_PUBLISHED/);
    api.actionAssessmentExamTransition_({ ...officer, id: "exam-official" }, "approved");
    api.actionAssessmentExamTransition_({ ...officer, id: "exam-official" }, "published");
    api.actionAssessmentExamTransition_({ ...officer, id: "exam-mock" }, "approved");
    api.actionAssessmentExamTransition_({ ...officer, id: "exam-mock" }, "published");
    assert.ok(api.actionAssessmentExams_({ ...learner }).items.some((e: any) => e.id === "exam-official"));
    // Outsider village cannot see or start the assigned official exam.
    assert.ok(!api.actionAssessmentExams_({ ...outsider }).items.some((e: any) => e.id === "exam-official"));
    throws(() => api.actionAssessmentExamStart_({ ...outsider, examId: "exam-official" }), /FORBIDDEN/);
    // Legacy bank protocol lists only published exams of that mode.
    assert.deepEqual(api.qbLegacyBanks_({ ...learner }, "official").banks.map((b: any) => b.bankId), ["exam-official"]);
    assert.deepEqual(api.qbLegacyBanks_({ ...learner }, "mock").banks.map((b: any) => b.bankId), ["exam-mock"]);
    throws(() => api.qbLegacyBanks_({ token: "tok-unknown" }, "official"), /hết hạn/);
  });

  ok(`Apps Script ${label} EXAM02/03 snapshot + backend grading`, () => {
    const started = api.qbLegacyQuestions_({ ...learner, bank: "exam-official" }, "official");
    assert.equal(started.total, 2);
    assert.ok(started.attemptId);
    assert.ok(started.questions.every((q: any) => q.correct === -1 && q.explanation === ""),
      "correct answers never reach the learner");
    // Resume returns the same attempt + frozen snapshot.
    const resumed = api.qbLegacyQuestions_({ ...learner, bank: "exam-official" }, "official");
    assert.equal(resumed.attemptId, started.attemptId);
    assert.deepEqual(resumed.questions.map((q: any) => q.id), started.questions.map((q: any) => q.id));
    const detail = api.actionAssessmentExamDetail_({ ...learner, id: "exam-official" }).item;
    assert.equal(detail.attemptId, started.attemptId);
    assert.ok(detail.questions.every((q: any) => q.correctAnswers.length === 0));
    // Draft save validates against the snapshot.
    throws(() => api.actionAssessmentExamSaveDraft_({ ...learner, attemptId: started.attemptId, answers: { nope: [0] } }),
      /INVALID_ANSWERS/);
    api.actionAssessmentExamSaveDraft_({ ...learner, attemptId: started.attemptId, answers: { ex1: [1] } });
    // Retiring a bank question after start must not change grading.
    api.actionAssessmentQuestionTransition_({ ...officer, id: "ex1", status: "retired" });
    // Client-sent score/correct are ignored; backend grades the snapshot.
    const answers = { ex1: [1], ex2: [1] }; // ex1 correct, ex2 wrong (correct=0)
    const submitted = api.qbLegacySubmit_({ ...learner, bankId: "exam-official",
      attemptId: started.attemptId, answers, correct: 2, score: 10, pct: 100 }, "official");
    assert.deepEqual([submitted.correct, submitted.wrong, submitted.skip, submitted.total, submitted.score, submitted.classification],
      [1, 1, 0, 2, 5, "Đạt"]);
    assert.equal(submitted.gradedByBackend, true);
    (globalThis as any)[`__qbAttempt_${label}`] = { attemptId: started.attemptId, answers };
  });

  ok(`Apps Script ${label} EXAM04 idempotent submit + one official attempt`, () => {
    const { attemptId, answers } = (globalThis as any)[`__qbAttempt_${label}`];
    const retry = api.qbLegacySubmit_({ ...learner, bankId: "exam-official", attemptId, answers }, "official");
    assert.equal(retry.idempotent, true);
    assert.equal(retry.score, 5);
    const results = api.actionAssessmentResults_({ ...learner, assessmentType: "official" });
    assert.equal(results.items.filter((r: any) => r.examId === "exam-official").length, 1,
      "exactly one official record after retry");
    throws(() => api.qbLegacySubmit_({ ...learner, bankId: "exam-official", attemptId, answers: { ex1: [0], ex2: [0] } }, "official"),
      /ALREADY_SUBMITTED/);
    throws(() => api.qbLegacySubmit_({ ...outsider, bankId: "exam-official", attemptId, answers }, "official"),
      /ATTEMPT_ID_CONFLICT|FORBIDDEN/);
    throws(() => api.actionAssessmentExamStart_({ ...learner, examId: "exam-official" }), /ALREADY_SUBMITTED/);
    // Review reads the frozen snapshot even though ex1 was retired.
    const review = api.actionAssessmentReview_({ ...learner, id: attemptId });
    assert.equal(review.wrongAnswers.length, 1);
    assert.equal(review.wrongAnswers[0].questionId, "ex2");
    // Mock: retake allowed, separate from official records.
    const mockStart = api.qbLegacyQuestions_({ ...learner, bank: "exam-mock" }, "mock");
    // ex1 was retired, so the mock snapshot is drawn from remaining
    // published questions; answer exactly the served set.
    const knownCorrect: Record<string, number> = { ex1: 1, ex2: 0, qb1: 1 };
    const mockAnswers = Object.fromEntries(mockStart.questions.map((q: any) => [q.id, [knownCorrect[q.id]]]));
    const mockSubmit = api.qbLegacySubmit_({ ...learner, bankId: "exam-mock",
      attemptId: mockStart.attemptId, answers: mockAnswers }, "mock");
    assert.equal(mockSubmit.score, 10);
    const mockRetry = api.qbLegacySubmit_({ ...learner, bankId: "exam-mock",
      attemptId: mockStart.attemptId, answers: mockAnswers }, "mock");
    assert.equal(mockRetry.idempotent, true);
    const mockAgain = api.qbLegacyQuestions_({ ...learner, bank: "exam-mock" }, "mock");
    assert.notEqual(mockAgain.attemptId, mockStart.attemptId);
    assert.equal(api.qbLegacyResults_({ ...learner }, "mock").items.length, 1);
    assert.equal(api.actionAssessmentResults_({ ...learner, assessmentType: "official" }).total, 1);
    void sheets;
  });

  ok(`Apps Script ${label} routes + health advertise QB/EXAM actions`, () => {
    for (const action of ["assessment_questions_list", "assessment_question_transition",
      "assessment_exam_start", "assessment_exam_save_draft", "listbanks", "submitresult"])
      assert.ok(src.includes(`action === '${action}'`), action);
  });
}

console.log(`WP03 QB-EXAM PASS ${passed}/${passed}`);
