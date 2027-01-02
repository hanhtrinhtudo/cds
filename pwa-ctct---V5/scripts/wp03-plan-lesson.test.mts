// WP-03 batch 1 — Kế hoạch/Nghị quyết đã gỡ + LES01-04 behavioral tests.
// Exercises the shared backend rules (MemoryQualityStore, same code path as
// server.ts via educationQualityRepository) and the Apps Script mirror
// qualityPlanLessonAssert_ extracted from both TEST and Production sources.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore, qualityCounts } from "../src/utils/educationQualityRecords.ts";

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
const lessonPayload = (extra: any = {}) => ({
  title: "Bài 1: Nhiệm vụ DQTV", source: "Tài liệu đã duyệt",
  instructor: "Chính trị viên", versionLabel: "Bản 1", objective: "Nắm nhiệm vụ",
  contentMethod: "direct", content: "Nội dung bài giảng.", reviewQuestions: "Nhiệm vụ chính là gì?", ...extra,
});

let passed = 0;
const ok = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };
const code = (fn: () => void) => { try { fn(); } catch (e: any) { return e.code || e.message; } throw new Error("expected throw"); };

// ---------- PLAN/RESOLUTION REMOVED ----------
ok("PLAN-REMOVED new plan/resolution writes blocked for every role", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  for (const actor of [admin, officer, instructor, learner])
    assert.equal(code(() => s.upsert(actor, { id: `p-${actor.id}`, type: "plan", status: "draft", payload: planPayload })), "FEATURE_REMOVED");
  assert.equal(code(() => s.upsert(admin, { id: "r1", type: "resolution_task", learnerId: "u1", status: "assigned",
    payload: { learnerId: "u1", title: "Nghị quyết", basis: "QĐ19", dueDate: "2026-02-01" } })), "FEATURE_REMOVED");
});
ok("PLAN-REMOVED historical migration readable but excluded from counts", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const migrated = s.migrate(admin, "batch-lich-su-plan-resolution", [
    { id: "p-history", type: "plan", status: "approved", payload: planPayload },
    { id: "r-history", type: "resolution_task", learnerId: "u1", status: "assigned",
      payload: { learnerId: "u1", title: "Nghị quyết lịch sử", basis: "QĐ19", planId: "p-history", dueDate: "2026-02-01" } },
  ]);
  assert.deepEqual([migrated.created, migrated.errors.length], [2, 0]);
  assert.ok(s.list(admin).some(r => r.id === "p-history") && s.list(admin).some(r => r.id === "r-history"));
  const counts = qualityCounts([...s.records.values()]);
  assert.deepEqual([counts.total, counts.byType.plan, counts.byType.resolution_task], [0, undefined, undefined]);
  assert.ok(!("resolution" in counts));
});
ok("PLAN-REMOVED historical records cannot be updated through normal write", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.migrate(admin, "batch-lich-su-2", [
    { id: "p-history", type: "plan", status: "approved", payload: planPayload },
    { id: "r-history", type: "resolution_task", learnerId: "u1", status: "assigned",
      payload: { learnerId: "u1", title: "Nghị quyết lịch sử", basis: "QĐ19", planId: "p-history", dueDate: "2026-02-01" } },
  ]);
  assert.equal(code(() => s.upsert(admin, { id: "p-history", type: "plan", status: "active", payload: planPayload }, 1)), "FEATURE_REMOVED");
  assert.equal(code(() => s.upsert(admin, { id: "r-history", type: "resolution_task", learnerId: "u1", status: "in_progress",
    payload: { learnerId: "u1", title: "Nghị quyết lịch sử", basis: "QĐ19", planId: "p-history", dueDate: "2026-02-01", actionPlan: "Hành động" } }, 1)), "FEATURE_REMOVED");
});
ok("PLAN-REMOVED lesson lifecycle does not need a plan; stale planId dropped", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const draft = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload({ planId: "p-history" }) }).record;
  assert.equal(draft.payload.planId, undefined);
  const sub = s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: draft.payload }, draft.version).record;
  const appr = s.upsert(admin, { id: "l1", type: "lesson", status: "approved", payload: sub.payload }, sub.version).record;
  assert.equal(s.upsert(admin, { id: "l1", type: "lesson", status: "published", payload: appr.payload }, appr.version).record.status, "published");
});

// ---------- LES01: completeness + content method ----------
ok("LES01 submit/publish need instructor/version/objective/content; upload needs file", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const bare = { title: "Bài trống", source: "Tài liệu" };
  s.upsert(instructor, { id: "l1", type: "lesson", status: "draft", payload: bare });
  assert.equal(code(() => s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: bare }, 1)), "LESSON_INCOMPLETE");
  const uploadNoFile = { ...lessonPayload(), contentMethod: "upload", content: "" };
  assert.equal(code(() => s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: uploadNoFile }, 1)), "LESSON_INCOMPLETE");
  const upload = { ...uploadNoFile, fileId: "file_1", fileName: "bai1.pdf" };
  const submitted = s.upsert(instructor, { id: "l1", type: "lesson", status: "submitted", payload: upload }, 1).record;
  assert.equal(submitted.status, "submitted");
  // Publish additionally needs review questions.
  const noQuestions = { ...lessonPayload(), reviewQuestions: "" };
  s.upsert(instructor, { id: "l2", type: "lesson", status: "draft", payload: { ...noQuestions, title: "Bài 2" } });
  s.upsert(instructor, { id: "l2", type: "lesson", status: "submitted", payload: { ...noQuestions, title: "Bài 2" } }, 1);
  s.upsert(officer, { id: "l2", type: "lesson", status: "approved", payload: { ...noQuestions, title: "Bài 2" } }, 2);
  assert.equal(code(() => s.upsert(officer, { id: "l2", type: "lesson", status: "published", payload: { ...noQuestions, title: "Bài 2" } }, 3)), "LESSON_INCOMPLETE");
});

// ---------- LES01b: upload có file không bắt objective/reviewQuestions; direct vẫn bắt ----------
const LESSON_KEYS = "opening,requirement,outline,methodInstructor,methodLearner,durationTotal,durationClass,durationDiscussion,place,references,conclusion,discussionMethodLeader,discussionMethodLearner,discussionReadTime,discussionSelfTime,discussionTime,discussionPlace,discussionLead,supplementaryActivity,author,audience,unitName,effectiveFrom,effectiveTo,knowledgeUnit,knowledgeAudience,aiIndexStatus,aiIndexLabel,aiIndexTextChars,aiIndexReadableRatio,aiIndexChecksum,aiExtractorVersion,aiIndexedAt,aiChunkCount".split(",");
ok("LES01b upload+file submitted/approved/published without objective/reviewQuestions; keys preserved", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const structured: Record<string, string> = {};
  for (const k of LESSON_KEYS) structured[k] = `v-${k}`;
  const upload = { title: "Bài tải file", source: "Tài liệu đã duyệt",
    instructor: "Chính trị viên", versionLabel: "Bản 1", contentMethod: "upload",
    fileId: "file_1", fileName: "bai.pdf", objective: "", reviewQuestions: "", ...structured };
  const draft = s.upsert(admin, { id: "lu", type: "lesson", status: "draft", payload: upload }).record;
  for (const k of LESSON_KEYS) assert.equal(draft.payload[k], `v-${k}`, `whitelist drops ${k}`);
  const sub = s.upsert(admin, { id: "lu", type: "lesson", status: "submitted", payload: upload }, draft.version).record;
  const appr = s.upsert(admin, { id: "lu", type: "lesson", status: "approved", payload: sub.payload }, sub.version).record;
  assert.equal(s.upsert(admin, { id: "lu", type: "lesson", status: "published", payload: appr.payload }, appr.version).record.status, "published");
  // Upload không file vẫn thiếu nội dung dù bỏ objective.
  assert.equal(code(() => s.upsert(admin, { id: "lu2", type: "lesson", status: "submitted",
    payload: { ...upload, title: "Bài tải file 2", versionLabel: "Bản 2", fileId: "", fileName: "" } })), "LESSON_INCOMPLETE");
});
ok("LES01c direct submitted needs objective+content, published needs reviewQuestions", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const direct = { ...lessonPayload(), reviewQuestions: "" };
  assert.equal(code(() => s.upsert(admin, { id: "ld", type: "lesson", status: "submitted", payload: { ...direct, objective: "" } })), "LESSON_INCOMPLETE");
  assert.equal(code(() => s.upsert(admin, { id: "ld", type: "lesson", status: "submitted", payload: { ...direct, content: "", contentRef: "" } })), "LESSON_INCOMPLETE");
  const draft = s.upsert(admin, { id: "ld", type: "lesson", status: "draft", payload: direct }).record;
  const sub = s.upsert(admin, { id: "ld", type: "lesson", status: "submitted", payload: direct }, draft.version).record;
  const appr = s.upsert(admin, { id: "ld", type: "lesson", status: "approved", payload: sub.payload }, sub.version).record;
  assert.equal(code(() => s.upsert(admin, { id: "ld", type: "lesson", status: "published", payload: appr.payload }, appr.version)), "LESSON_INCOMPLETE");
});
ok("LES04b structured keys locked after submit; aiIndex metadata may refresh", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const payload = { ...lessonPayload(), opening: "Mở đầu", discussionLead: "Chính trị viên", aiIndexStatus: "ready" };
  const draft = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload }).record;
  const sub = s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload }, draft.version).record;
  assert.equal(code(() => s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: { ...sub.payload, opening: "Sửa mở đầu" } }, sub.version)), "LESSON_LOCKED");
  assert.equal(code(() => s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: { ...sub.payload, discussionLead: "Người khác" } }, sub.version)), "LESSON_LOCKED");
  const refreshed = s.upsert(admin, { id: "l1", type: "lesson", status: "submitted", payload: { ...sub.payload, aiIndexStatus: "partial", aiChunkCount: "3" } }, sub.version).record;
  assert.equal(refreshed.payload.aiIndexStatus, "partial");
});

// ---------- LES02: review authority, return note, self-approval ----------
ok("LES02 return needs note; instructor/self cannot approve", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  s.upsert(officer, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload() });
  const sub = s.upsert(officer, { id: "l1", type: "lesson", status: "submitted", payload: lessonPayload() }, 1).record;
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
  s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload() });
  assert.equal(code(() => s.upsert(admin, { id: "l2", type: "lesson", status: "draft", payload: lessonPayload() })), "LESSON_DUPLICATE");
  const v2 = { ...lessonPayload(), versionLabel: "Bản 2", content: "Nội dung bản 2." };
  s.upsert(admin, { id: "l2", type: "lesson", status: "draft", payload: v2 });
  for (const [id, payload] of [["l1", lessonPayload()], ["l2", v2]] as const) {
    s.upsert(admin, { id, type: "lesson", status: "submitted", payload }, 1);
    s.upsert(admin, { id, type: "lesson", status: "approved", payload }, 2);
  }
  const pub1 = s.upsert(admin, { id: "l1", type: "lesson", status: "published", payload: lessonPayload() }, 3).record;
  assert.equal(code(() => s.upsert(admin, { id: "l2", type: "lesson", status: "published", payload: v2 }, 3)), "LESSON_VERSION_PUBLISHED");
  s.upsert(admin, { id: "l1", type: "lesson", status: "retired", payload: pub1.payload }, pub1.version);
  assert.equal(s.upsert(admin, { id: "l2", type: "lesson", status: "published", payload: v2 }, 3).record.status, "published");
});

// ---------- LES04: locked after submit ----------
ok("LES04 submitted/approved/published/retired content locked, draft editable", () => {
  const s = new MemoryQualityStore({ now: "2026-01-15T08:00:00.000Z" });
  const draft = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: lessonPayload() }).record;
  const edited = s.upsert(admin, { id: "l1", type: "lesson", status: "draft", payload: { ...lessonPayload(), content: "Sửa khi dự thảo." } }, draft.version).record;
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
  ok(`Apps Script ${label} mirror enforces PLAN-REMOVED/LES01/LES02`, () => {
    const src = readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(src, /lesson:\['title','source'\]/, `${label}: lesson creation không còn yêu cầu planId`);
    assert.ok(src.includes("FEATURE_REMOVED") && src.includes("['plan','resolution_task']"), `${label}: chặn ghi mới plan/resolution_task`);
    assert.ok(src.includes("delete next.payload.planId"), `${label}: xóa planId lịch sử khỏi lesson/interactive/register`);
    const assertWrite = extractHelper(path);
    const rec = (type: string, status: string, payload: any, extra: any = {}) =>
      ({ id: extra.id || "x1", type, status, unit, learnerId: "", createdBy: extra.createdBy || "o1", payload });
    const historicalPlan = rec("plan", "approved", planPayload, { id: "p-history" });
    assert.throws(() => assertWrite(instructor, rec("lesson", "submitted", { title: "B", source: "S" }), null, [historicalPlan]), /LESSON_INCOMPLETE/);
    assertWrite(instructor, rec("lesson", "draft", lessonPayload({ planId: "p-history" }), { id: "l-history" }), null, [historicalPlan]);
    const submitted = rec("lesson", "submitted", lessonPayload(), { id: "l1", createdBy: "o1" });
    assert.throws(() => assertWrite(officer, rec("lesson", "approved", lessonPayload(), { id: "l1", createdBy: "o1" }), submitted, [historicalPlan]), /FORBIDDEN/);
    assert.throws(() => assertWrite(officer2, rec("lesson", "draft", lessonPayload(), { id: "l1", createdBy: "o1" }), submitted, [historicalPlan]), /REVIEW_NOTE_REQUIRED/);
    // Whitelist lesson đủ 34 keys cấu trúc/AI index.
    const lessonFields = src.match(/lesson:\[([^\]]*)\]/)?.[1] || "";
    for (const k of LESSON_KEYS) assert.ok(lessonFields.includes(`'${k}'`), `${label}: lesson whitelist missing ${k}`);
    // Upload có file: published không objective/reviewQuestions vẫn qua; direct thì không.
    const uploadPub = { ...lessonPayload(), title: "Bài tải file", contentMethod: "upload", content: "",
      fileId: "file_1", fileName: "bai.pdf", objective: "", reviewQuestions: "", opening: "Mở đầu" };
    const approvedUpload = rec("lesson", "approved", uploadPub, { id: "lu", createdBy: "o1" });
    assertWrite(admin, rec("lesson", "published", { ...uploadPub }, { id: "lu", createdBy: "o1" }), approvedUpload, [historicalPlan]);
    assert.throws(() => assertWrite(admin, rec("lesson", "published", { ...uploadPub, opening: "Sửa" }, { id: "lu", createdBy: "o1" }), approvedUpload, [historicalPlan]), /LESSON_LOCKED/);
    assert.throws(() => assertWrite(admin, rec("lesson", "submitted", { ...lessonPayload(), objective: "" }, { id: "ld" }), null, [historicalPlan]), /LESSON_INCOMPLETE/);
    assert.throws(() => assertWrite(admin, rec("lesson", "published", { ...lessonPayload(), reviewQuestions: "" }, { id: "ld" }),
      rec("lesson", "approved", { ...lessonPayload(), reviewQuestions: "" }, { id: "ld" }), [historicalPlan]), /LESSON_INCOMPLETE/);
  });
}

console.log(`WP03 PLAN-REMOVED + LESSON PASS ${passed}/${passed}`);
