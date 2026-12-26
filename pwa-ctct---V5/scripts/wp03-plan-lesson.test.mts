// WP-03 batch 1 — PLAN01-04 / LES01-04 behavioral tests.
// Exercises the shared backend rules (MemoryQualityStore, same code path as
// server.ts via educationQualityRepository) and the Apps Script mirror
// qualityPlanLessonAssert_ extracted from both TEST and Production sources.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords.ts";

const unit = "Ban CHQS xã Yên Thế";
const admin = { id: "a1", role: "admin", organizationName: unit };
const officer = { id: "o1", role: "political_officer", organizationName: unit };
const officer2 = { id: "o2", role: "political_officer", organizationName: unit };
const instructor = { id: "i1", role: "instructor", organizationName: unit };
const learner = { id: "u1", role: "member", organizationName: unit };

const planPayload = {
  title: "Kế hoạch GDCT quý I", basis: "Quy chế 1018", approver: "Ban CHQS xã",
  audience: "Dân quân tự vệ", program: "Chuyên đề 1-4",
  startsAt: "2026-01-01T08:00:00.000Z", endsAt: "2026-03-31T08:00:00.000Z",
  evidenceRef: "Quyết định phê duyệt số 01",
};
const lessonPayload = (planId: string) => ({
  title: "Bài 1: Nhiệm vụ DQTV", planId, source: "Tài liệu đã duyệt",
  instructor: "Chính trị viên", versionLabel: "Bản 1", objective: "Nắm nhiệm vụ",
  contentMethod: "direct", content: "Nội dung bài giảng.", reviewQuestions: "Nhiệm vụ chính là gì?",
});

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => void) => { try { fn(); } catch (e: any) { return e.code || e.message; } throw new Error("expected throw"); };

// ---------- PLAN01: period + completeness ----------
ok("PLAN01 approved plan needs audience/program/period/evidence", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  assert.equal(code(() => s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: { title: "K", basis: "B", approver: "A" } })), "PLAN_INCOMPLETE");
  assert.equal(code(() => s.upsert(admin, { id: "p1", type: "plan", status: "draft", payload: { ...planPayload, endsAt: "2025-12-01T08:00:00.000Z" } })), "PLAN_PERIOD_INVALID");
  const p = s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload }).record;
  assert.equal(p.status, "approved");
  assert.match(String(p.payload.history), /"action":"approved"/);
});

// ---------- PLAN02: duplicate live plan ----------
ok("PLAN02 duplicate live plan rejected, closed plan may be reissued", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload });
  assert.equal(code(() => s.upsert(admin, { id: "p2", type: "plan", status: "draft", payload: { ...planPayload, title: "  kế hoạch gdct quý i " } })), "PLAN_DUPLICATE");
  // Non-overlapping period with same title/basis is a different plan.
  s.upsert(admin, { id: "p3", type: "plan", status: "draft", payload: { ...planPayload, startsAt: "2026-04-01T08:00:00.000Z", endsAt: "2026-06-30T08:00:00.000Z" } });
});

// ---------- PLAN03: authority + immutability ----------
ok("PLAN03 instructor cannot approve; approved/closed plan immutable", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(instructor, { id: "p1", type: "plan", status: "draft", payload: planPayload });
  s.upsert(instructor, { id: "p1", type: "plan", status: "registered", payload: planPayload }, 1);
  assert.equal(code(() => s.upsert(instructor, { id: "p1", type: "plan", status: "approved", payload: planPayload }, 2)), "FORBIDDEN");
  const approved = s.upsert(officer, { id: "p1", type: "plan", status: "approved", payload: planPayload }, 2).record;
  assert.equal(code(() => s.upsert(officer, { id: "p1", type: "plan", status: "approved", payload: { ...planPayload, program: "Sửa sau duyệt" } }, approved.version)), "PLAN_APPROVED_IMMUTABLE");
  const active = s.upsert(officer, { id: "p1", type: "plan", status: "active", payload: approved.payload }, approved.version).record;
  const closed = s.upsert(officer, { id: "p1", type: "plan", status: "closed", payload: active.payload }, active.version).record;
  assert.equal(code(() => s.upsert(officer, { id: "p1", type: "plan", status: "closed", payload: { ...closed.payload, title: "Đổi tên" } }, closed.version)), "PLAN_CLOSED");
  assert.throws(() => s.upsert(learner, { id: "px", type: "plan", status: "draft", payload: planPayload }), /quản lý/);
});

// ---------- PLAN04: close guard + expired activation ----------
ok("PLAN04 cannot close with unfinished lessons; cannot activate expired plan", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const p = s.upsert(admin, { id: "p1", type: "plan", status: "active", payload: planPayload }).record;
  s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload("p1") });
  assert.equal(code(() => s.upsert(admin, { id: "p1", type: "plan", status: "closed", payload: p.payload }, p.version)), "PLAN_HAS_UNFINISHED_LESSONS");
  const s2 = new MemoryQualityStore({ now: "2026-05-01T08:00:00.000Z" });
  assert.equal(code(() => s2.upsert(admin, { id: "p9", type: "plan", status: "active", payload: planPayload })), "PLAN_PERIOD_ENDED");
});

// ---------- LES01: completeness + content method ----------
ok("LES01 submit/publish need instructor/version/objective/content; upload needs file", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload });
  const bare = { title: "Bài trống", planId: "p1", source: "Tài liệu" };
  s.upsert(instructor, { id: "l1", type: "lesson", status: "draft", payload: bare });
  assert.equal(code(() => s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: bare }, 1)), "LESSON_INCOMPLETE");
  const uploadNoFile = { ...lessonPayload("p1"), contentMethod: "upload", content: "" };
  assert.equal(code(() => s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: uploadNoFile }, 1)), "LESSON_INCOMPLETE");
  const upload = { ...uploadNoFile, fileId: "file_1", fileName: "bai1.pdf" };
  const submitted = s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: upload }, 1).record;
  assert.equal(submitted.status, "submitted");
  // Publish additionally needs review questions.
  const noQuestions = { ...lessonPayload("p1"), reviewQuestions: "" };
  s.upsert(instructor, { id: "l2", type: "lesson", status: "draft", payload: { ...noQuestions, title: "Bài 2" } });
  s.upsert(instructor, { id: "l2", type: "lesson", status: "submitted", payload: { ...noQuestions, title: "Bài 2" } }, 1);
  s.upsert(officer, { id: "l2", type: "lesson", status: "approved", payload: { ...noQuestions, title: "Bài 2" } }, 2);
  assert.equal(code(() => s.upsert(officer, { id: "l2", type: "lesson", status: "published", payload: { ...noQuestions, title: "Bài 2" } }, 3)), "LESSON_INCOMPLETE");
});

// ---------- LES02: review authority, return note, self-approval ----------
ok("LES02 return needs note; instructor/self cannot approve", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload });
  s.upsert(officer, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload("p1") });
  const sub = s.upsert(officer, { id: "l1", type: "lesson", status: "submitted", payload: lessonPayload("p1") }, 1).record;
  assert.equal(code(() => s.upsert(instructor, { id: "l1", type: "lesson", status: "approved", payload: sub.payload }, sub.version)), "FORBIDDEN");
  assert.equal(code(() => s.upsert(officer, { id: "l1", type: "lesson", status: "approved", payload: sub.payload }, sub.version)), "FORBIDDEN"); // self-approval
  assert.equal(code(() => s.upsert(officer2, { id: "l1", type: "lesson", status: "draft", payload: sub.payload }, sub.version)), "REVIEW_NOTE_REQUIRED");
  const returned = s.upsert(officer2, { id: "l1", type: "lesson", status: "draft", payload: { ...sub.payload, reviewNote: "Bổ sung ví dụ thực tế" } }, sub.version).record;
  assert.equal(returned.payload.reviewNote, "Bổ sung ví dụ thực tế");
  assert.match(String(returned.payload.history), /Bổ sung ví dụ/);
  const resub = s.upsert(officer, { id: "l1", type: "lesson", status: "submitted", payload: returned.payload }, returned.version).record;
  const approved = s.upsert(officer2, { id: "l1", type: "lesson", status: "approved", payload: resub.payload }, resub.version).record;
  const published = s.upsert(officer2, { id: "l1", type: "lesson", status: "published", payload: approved.payload }, approved.version).record;
  assert.equal(published.status, "published");
  // Idempotent publish retry does not duplicate history/version.
  const retry = s.upsert(officer2, { id: "l1", type: "lesson", status: "published", payload: published.payload }, published.version);
  assert.equal(retry.idempotent, true);
});

// ---------- LES03: duplicate version / single published ----------
ok("LES03 duplicate version rejected; retire old before publishing new", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload });
  s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload("p1") });
  assert.equal(code(() => s.upsert(admin, { id: "l2", type: "lesson", status: "draft", payload: lessonPayload("p1") })), "LESSON_DUPLICATE");
  const v2 = { ...lessonPayload("p1"), versionLabel: "Bản 2", content: "Nội dung bản 2." };
  s.upsert(admin, { id: "l2", type: "lesson", status: "draft", payload: v2 });
  for (const [id, payload] of [["l1", lessonPayload("p1")], ["l2", v2]] as const) {
    s.upsert(admin, { id, type: "lesson", status: "submitted", payload }, 1);
    s.upsert(admin, { id, type: "lesson", status: "approved", payload }, 2);
  }
  const pub1 = s.upsert(admin, { id: "l1", type: "lesson", status: "published", payload: lessonPayload("p1") }, 3).record;
  assert.equal(code(() => s.upsert(admin, { id: "l2", type: "lesson", status: "published", payload: v2 }, 3)), "LESSON_VERSION_PUBLISHED");
  s.upsert(admin, { id: "l1", type: "lesson", status: "retired", payload: pub1.payload }, pub1.version);
  assert.equal(s.upsert(admin, { id: "l2", type: "lesson", status: "published", payload: v2 }, 3).record.status, "published");
});

// ---------- LES04: locked after submit ----------
ok("LES04 submitted/approved/published/retired content locked, draft editable", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(admin, { id: "p1", type: "plan", status: "approved", payload: planPayload });
  const draft = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload("p1") }).record;
  const edited = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: { ...lessonPayload("p1"), content: "Sửa khi dự thảo." } }, draft.version).record;
  const sub = s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: edited.payload }, edited.version).record;
  assert.equal(code(() => s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: { ...sub.payload, content: "Sửa sau trình duyệt" } }, sub.version)), "LESSON_LOCKED");
  const appr = s.upsert(admin, { id: "l1", type: "lesson", status: "approved", payload: sub.payload }, sub.version).record;
  assert.equal(code(() => s.upsert(admin, { id: "l1", type: "lesson", status: "published", payload: { ...appr.payload, title: "Đổi tên khi phát hành" } }, appr.version)), "LESSON_LOCKED");
  const pub = s.upsert(admin, { id: "l1", type: "lesson", status: "published", payload: appr.payload }, appr.version).record;
  const ret = s.upsert(admin, { id: "l1", type: "lesson", status: "retired", payload: pub.payload }, pub.version).record;
  assert.equal(code(() => s.upsert(admin, { id: "l1", type: "lesson", status: "retired", payload: { ...ret.payload, content: "Viết lại lịch sử" } }, ret.version)), "LESSON_LOCKED");
});

// ---------- Apps Script mirror: TEST + Production source ----------
function extractHelper(path: string) {
  const src = readFileSync(new URL(path, import.meta.url), "utf8");
  const start = src.indexOf("function qualityPlanLessonAssert_");
  assert.ok(start >= 0, `${path}: helper missing`);
  let depth = 0, i = src.indexOf("{", start);
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    if (src[j] === "}" && --depth === 0) { i = j; break; }
  }
  const body = src.slice(start, i + 1);
  return new Function("nowISO", `${body}; return qualityPlanLessonAssert_;`)(() => "2026-01-15T08:00:00.000Z");
}
for (const [label, path] of [
  ["TEST", "../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs"],
  ["PROD-source", "../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"],
] as const) {
  ok(`Apps Script ${label} mirror enforces PLAN01/LES01/LES02`, () => {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(src, /lesson:\['title','planId','source'\]/, `${label}: lesson creation must not require reviewNote/history`);
    const assertWrite = extractHelper(path);
    const rec = (type: string, status: string, payload: any, extra: any = {}) =>
      ({ id: extra.id || "x1", type, status, unit, learnerId: "", createdBy: extra.createdBy || "o1", payload });
    assert.throws(() => assertWrite(officer, rec("plan", "approved", { title: "K", basis: "B", approver: "A" }), null, []), /PLAN_INCOMPLETE/);
    const plan = rec("plan", "approved", planPayload, { id: "p1" });
    assertWrite(officer, plan, null, []);
    assert.match(String(plan.payload.history), /approved/);
    assert.throws(() => assertWrite(instructor, rec("lesson", "submitted", { title: "B", planId: "p1", source: "S" }), null, [plan]), /LESSON_INCOMPLETE/);
    const submitted = rec("lesson", "submitted", lessonPayload("p1"), { id: "l1", createdBy: "o1" });
    assert.throws(() => assertWrite(officer, rec("lesson", "approved", lessonPayload("p1"), { id: "l1", createdBy: "o1" }), submitted, [plan]), /FORBIDDEN/);
    assert.throws(() => assertWrite(officer2, rec("lesson", "draft", lessonPayload("p1"), { id: "l1", createdBy: "o1" }), submitted, [plan]), /REVIEW_NOTE_REQUIRED/);
  });
}

console.log(`WP03 PLAN-LESSON PASS ${passed}/${passed}`);
