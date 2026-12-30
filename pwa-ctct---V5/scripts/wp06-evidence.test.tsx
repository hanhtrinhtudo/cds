// WP-06 supplementary evidence (baseline 8ad53fe round, local/isolated only).
//
// Scope: synthetic data + real imported utils/services/store + real UI
// components rendered with react-dom/server. No network, no Production,
// no real data, no Apps Script/exam-backend source touched. The locked
// Phòng HC-KT 2026-12 / open Yên Thế 2026-12 states are seeded as
// invariants in a throwaway in-memory store and asserted, never mutated
// on any live system.
//
// What this adds over wp06-integration/wp06-release-gates:
//  - E2E-01..06 as one explicit chained dataset (profile <-> report <->
//    shared selectors must reconcile on the same rows).
//  - RBAC Admin/Learner/out-of-scope + register-lock write rejection at
//    the frontend store layer (backend vm harness lives in wp06-backend).
//  - Golden-25 group summary (5 groups x 5) from the local pipeline
//    evaluator inputs; live verifier remains a Preview step.
//  - Rendered-DOM (SSR markup) a11y audit of the shared UI components
//    with axe-style Critical/Serious classification + negative controls
//    proving the auditor actually flags defects. This is NOT an axe-core
//    run (not in node_modules) and not a screen-reader verdict; composed
//    app DOM on Preview remains live evidence.
// Run: npm run test:wp06:evidence
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const storage = new Map<string, string>();
const storageStub = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => { storage.set(k, v); },
  removeItem: (k: string) => { storage.delete(k); },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storageStub });
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storageStub });
Object.defineProperty(globalThis, "location", { configurable: true, value: { origin: "https://app.example" } });

const { permissionService } = await import("../src/services/permissionService");
const { buildUnifiedReport, formatReportValue } = await import("../src/services/reportService");
const { buildLearnerProfile } = await import("../src/utils/learnerProfile");
const { officialSummary, dedupeAttempts, classifyOfficialScore } = await import("../src/utils/assessment");
const { aggregatePracticeEvents } = await import("../src/utils/practiceStats");
const { MemoryQualityStore } = await import("../src/utils/educationQualityRecords");
const { lockedRegisterLabels, isRegisterLocked, lockedRegisterUnitPeriods } =
  await import("../src/utils/registerLock");
const { learningLoadDisplay, successState, errorState, beginSources } =
  await import("../src/utils/loadState");
const { GOLDEN_CASES, evaluateGoldenCase, summarizeGolden } = await import("../src/utils/aiGolden25");

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };

const YT = "Ban CHQS xã Yên Thế";
const HCKT = "Phòng HC-KT";
const CT = "Phòng Chính trị";
const mkUser = (id: string, role: string, unit: string, extra: Record<string, unknown> = {}): any => ({
  id, username: `twp06ev_${id}`, fullName: `TEST-WP06EV ${id}`, email: "", phone: "", avatar: "",
  role, accountStatus: "active", organizationName: unit, unitId: unit,
  createdAt: "2026-12-01T00:00:00", updatedAt: "2026-12-01T00:00:00", lastLoginAt: "", ...extra,
});
const admin = mkUser("admin1", "admin", YT);
const officer = mkUser("officer1", "political_officer", YT);
const officerOutside = mkUser("officerX", "political_officer", CT);
const learnerA = mkUser("learnerA", "member", YT, { villageId: "YT01", militiaCategory: "mobile" });
const learnerB = mkUser("learnerB", "member", YT, { villageId: "YT02", militiaCategory: "on_site" });
const learnerC = mkUser("learnerC", "member", HCKT);
const accounts = [admin, officer, learnerA, learnerB, learnerC];
const exams = [
  { id: "exam-off", title: "Kiểm tra chính thức WP06EV", assessmentType: "official" },
  { id: "exam-mock", title: "Thi thử WP06EV", assessmentType: "mock" },
];
const attempt = (id: string, userId: string, examId: string, score: number, submittedAt: string,
  extra: Record<string, unknown> = {}) => ({
  id, userId, examId, score, status: "graded", submittedAt,
  assessmentType: examId === "exam-mock" ? "mock" : "official", ...extra,
});
const NOW = new Date("2026-12-28T10:00:00");
const metricOf = (report: any, section: string, label: string) =>
  report.sections.find((s: any) => s.id === section)?.metrics.find((m: any) => m.label === label)?.value;

// ============ E2E-01..06: one chained dataset, screens reconcile ============
// Chain: identity rows -> shared selectors -> learner profile -> unified
// report. Every E2E asserts at least two independent derivations agree.
const chainAttempts = [
  attempt("c-a0", "learnerA", "exam-off", 0, "2026-12-20T08:00:00"),
  attempt("c-a0", "learnerA", "exam-off", 0, "2026-12-20T08:00:00"), // duplicate delivery
  attempt("c-b8", "learnerB", "exam-off", 8, "2026-12-20T09:00:00"),
  attempt("c-amock", "learnerA", "exam-mock", 10, "2026-12-21T08:00:00"),
  attempt("c-c10", "learnerC", "exam-off", 10, "2026-12-20T09:00:00"), // HC-KT, out of YT scope
];
const chainReport = () => buildUnifiedReport({
  users: accounts, exams, assessmentAttempts: chainAttempts, qualityRecords: [],
  analyticsEvents: [
    { eventId: "ev-a", userId: "learnerA", eventType: "QUIZ_SUBMIT", score: 6, createdAt: "2026-12-19T08:00:00" },
    { eventId: "ev-a", userId: "learnerA", eventType: "QUIZ_SUBMIT", score: 6, createdAt: "2026-12-19T08:00:00" },
  ],
  filters: { period: "month", kind: "all" }, now: NOW,
} as any);

check("E2E-01 điểm 0 thật: profile/report/selector cùng tính 0, khác no-data", () => {
  const profile = buildLearnerProfile({ userId: "learnerA", exams,
    examAttempts: chainAttempts, generatedAt: "2026-12-28T10:00:00" });
  assert.deepEqual([profile.summary.officialCount, profile.summary.officialAverage], [1, 0]);
  assert.equal(classifyOfficialScore(0), "Không đạt");
  assert.equal(formatReportValue(0), "0");
  assert.equal(formatReportValue(null), "Chưa có dữ liệu");
  const report = chainReport();
  assert.equal(metricOf(report, "official", "Điểm chính thức trung bình"), 4, "(0+8)/2 — 0 thật vào mẫu số");
  const empty = buildLearnerProfile({ userId: "learnerA", exams, examAttempts: [],
    generatedAt: "2026-12-28T10:00:00" });
  assert.deepEqual([empty.summary.officialCount, empty.summary.officialAverage], [0, null]);
});

check("E2E-02 trùng attempt/event: tính một lần ở selector, profile, report", () => {
  assert.equal(dedupeAttempts(chainAttempts.filter(a => a.userId === "learnerA")).length, 2,
    "official dup + mock = 2 unique");
  const summary = officialSummary(chainAttempts, ["learnerA", "learnerB"], { exams });
  assert.deepEqual([summary.count, summary.people, summary.average], [2, 2, 4]);
  const report = chainReport();
  assert.equal(metricOf(report, "official", "Lượt kiểm tra chính thức"), 2);
  assert.equal(metricOf(report, "practice", "Lượt nộp ôn tập"), 1, "duplicate practice event counted once");
  const practice = aggregatePracticeEvents([
    { eventId: "p1", userId: "learnerA", eventType: "QUIZ_SUBMIT", score: 8 },
    { eventId: "p1", userId: "learnerA", eventType: "QUIZ_SUBMIT", score: 8 },
  ]);
  assert.deepEqual([practice.count, practice.average], [1, 8]);
});

check("E2E-03 ôn/thi thử/chính thức/kiểm tra lại tách riêng, giữ điểm gốc", () => {
  const rows = [
    attempt("base1", "learnerA", "exam-off", 4, "2026-12-10T08:00:00"),
    attempt("retest1", "learnerA", "exam-off", 7, "2026-12-24T08:00:00",
      { baselineAttemptId: "base1", remediationAssignmentId: "rem1" }),
    attempt("mock1", "learnerA", "exam-mock", 9, "2026-12-11T08:00:00"),
  ];
  const profile = buildLearnerProfile({ userId: "learnerA", exams,
    generatedAt: "2026-12-28T10:00:00", examAttempts: rows,
    quizAttempts: [{ id: "q1", userId: "learnerA", topicId: "t1", topicTitle: "Bài WP06EV",
      score: 6, status: "graded", submittedAt: "2026-12-09T08:00:00",
      correctCount: 6, wrongCount: 4, totalQuestions: 10 }] });
  assert.deepEqual(
    [profile.summary.practiceCount, profile.summary.mockCount, profile.summary.officialCount],
    [1, 1, 2], "practice/mock/official(+retest) never merged");
  const original = profile.officialResults.find((r: any) => r.id === "base1" || r.attemptId === "base1");
  assert.ok(original, "original attempt still present after retest");
  assert.equal(rows[0].score, 4, "source row never overwritten by retest");
});

check("E2E-04 chuyển đơn vị: lịch sử theo người, phạm vi đổi, khóa sổ không đổi", () => {
  const moved = accounts.map(u => u.id === "learnerB" ? { ...u, organizationName: HCKT, unitId: HCKT } : u);
  const before = chainReport();
  const after = buildUnifiedReport({ users: moved, exams, assessmentAttempts: chainAttempts,
    qualityRecords: [], analyticsEvents: [], filters: { period: "month", kind: "all" }, now: NOW } as any);
  assert.equal(metricOf(before, "official", "Lượt kiểm tra chính thức"), 2);
  assert.equal(metricOf(after, "official", "Lượt kiểm tra chính thức"), 1,
    "moved learner leaves Yên Thế report scope");
  const profileB = buildLearnerProfile({ userId: "learnerB", exams,
    examAttempts: chainAttempts, generatedAt: "2026-12-28T10:00:00" });
  assert.equal(profileB.summary.officialCount, 1, "history follows identity across units");
  const registers = [
    { id: "r-h", type: "register", status: "locked", unit: HCKT, learnerId: "learnerC",
      payload: { period: "2026-12" } },
    { id: "r-y", type: "register", status: "open", unit: YT, learnerId: "learnerA",
      payload: { period: "2026-12" } },
  ];
  assert.deepEqual(lockedRegisterLabels(registers as any), [`${HCKT} · tháng 12/2026`]);
  const locked = lockedRegisterUnitPeriods(registers as any);
  assert.equal(isRegisterLocked(registers[0] as any, locked), true);
  assert.equal(isRegisterLocked(registers[1] as any, locked), false);
});

check("E2E-05 ranh giới tháng [from, toExclusive) ở cả hai đầu", () => {
  const rows = [
    attempt("m-prev", "learnerA", "exam-off", 10, "2026-11-30T23:59:59"),
    attempt("m-first", "learnerA", "exam-off", 6, "2026-12-01T00:00:00"),
    attempt("m-last", "learnerB", "exam-off", 8, "2026-12-31T23:59:59"),
    attempt("m-next", "learnerB", "exam-off", 10, "2027-01-01T00:00:00"),
  ];
  const report = buildUnifiedReport({ users: accounts, exams, assessmentAttempts: rows,
    qualityRecords: [], analyticsEvents: [], filters: { period: "month", kind: "all" }, now: NOW } as any);
  assert.equal(metricOf(report, "official", "Lượt kiểm tra chính thức"), 2);
  assert.equal(metricOf(report, "official", "Điểm chính thức trung bình"), 7, "(6+8)/2");
});

check("E2E-06 lỗi tải không thành 0 giả: loading/error/stale/empty thật", () => {
  const topics = Array.from({ length: 23 }, (_, i) => ({ id: `t${i}`, required: i < 12 }));
  const loading = learningLoadDisplay([undefined, undefined] as any, 0);
  assert.deepEqual([loading.mode, loading.showCounts, loading.showEmpty], ["loading", false, false]);
  const empty = learningLoadDisplay([successState([] as any[]), successState([] as any[])], 0);
  assert.deepEqual([empty.mode, empty.showCounts, empty.showEmpty], ["empty", true, true]);
  const loaded = { topics: successState(topics), publishedLessons: successState([] as any[]) };
  const stale = learningLoadDisplay(
    [errorState(loaded.topics, "Chưa tải được chuyên đề."), loaded.publishedLessons], 23);
  assert.deepEqual([stale.mode, stale.showCounts, stale.showEmpty], ["stale", true, false]);
  const retrying = beginSources(loaded, ["topics"]);
  assert.equal(learningLoadDisplay([retrying.topics, retrying.publishedLessons], 23).mode, "updating");
});

// ============ RBAC: Admin / Learner / ngoài phạm vi / khóa kỳ ============
check("RBAC Admin/Learner/guest: route + permission + báo cáo đúng vai", () => {
  assert.equal(permissionService.canAccessRoute(admin, "admin"), true);
  assert.equal(permissionService.canAccessRoute(learnerA, "admin"), false);
  assert.equal(permissionService.canAccessRoute(null, "dashboard"), false);
  assert.equal(permissionService.hasPermission(admin, "manage_users"), true);
  assert.equal(permissionService.hasPermission(learnerA, "manage_users"), false);
  assert.equal(permissionService.hasPermission(learnerA, "take_exams"), true);
  assert.equal(permissionService.hasPermission(admin, "take_exams"), false);
  assert.equal(permissionService.canViewReport(learnerA, "unit"), false);
  assert.equal(permissionService.canViewReport(admin, "admin"), true);
  assert.deepEqual(permissionService.adminSectionsFor(learnerA), []);
  const pendingAdmin = { ...admin, accountStatus: "pending" };
  assert.equal(permissionService.hasPermission(pendingAdmin, "manage_users"), false);
});

check("RBAC ngoài phạm vi: cán bộ đơn vị khác + người học khác bị chặn đọc/ghi", () => {
  assert.equal(permissionService.canManageMilitiaForce(officer), true);
  assert.equal(permissionService.canManageMilitiaForce(officerOutside), false);
  assert.equal(permissionService.canViewMilitiaDetails(learnerA, learnerB), false);
  assert.equal(permissionService.canViewUserResult(learnerA, "learnerB"), false);
  const directory = [learnerA, learnerB].map(u => ({
    id: u.id, fullName: u.fullName, organizationName: YT,
    villageId: u.villageId, militiaCategory: u.militiaCategory,
  }));
  const actorA = { id: "learnerA", role: "member", unit: YT, organizationName: YT, subjectDirectory: directory };
  const actorB = { id: "learnerB", role: "member", unit: YT, organizationName: YT, subjectDirectory: directory };
  const actorOutside = { id: "officerX", role: "political_officer", unit: CT, organizationName: CT, subjectDirectory: directory };
  const store = new MemoryQualityStore({ now: "2026-12-28T10:00:00" });
  const reflection = { id: "ev_reflection", type: "reflection",
    payload: { topicId: "t1", situationResponse: "Liên hệ", commitment: "Cam kết" } };
  assert.equal(store.upsert(actorA as any, reflection).created, true);
  assert.equal(store.list(actorB as any).length, 0, "other learner cannot read reflection");
  assert.throws(() => store.upsert(actorOutside as any,
    { id: "ev_remed", type: "remediation", learnerId: "learnerA", status: "planned", unit: YT,
      payload: { learnerId: "learnerA", topicId: "t1", reason: "Yếu", action: "Ôn", dueDate: "2026-12-30", status: "planned" } }),
    /phạm vi/);
});

check("RBAC khóa kỳ: ghi kỳ HC-KT 2026-12 bị REGISTER_LOCKED, Yên Thế 2026-12 ghi được", () => {
  const directory = [
    { id: "learnerA", fullName: "TEST A", organizationName: YT, villageId: "YT01", militiaCategory: "mobile" },
    { id: "learnerC", fullName: "TEST C", organizationName: HCKT },
  ];
  const store = new MemoryQualityStore({ now: "2026-12-28T10:00:00" });
  // Seed locked/open register invariants directly (throwaway store only).
  const seed = (id: string, unit: string, learnerId: string, status: string) =>
    store.records.set(id, { id, type: "register", status, unit, learnerId,
      payload: { period: "2026-12", learnerId, result: "Giỏi", sourceRef: `seed-${id}`, source: "backend:official_exam" },
      version: 1, createdBy: "seed", createdAt: "2026-12-15T08:00:00",
      updatedAt: "2026-12-15T08:00:00" } as any);
  seed("ev-reg-hckt", HCKT, "learnerC", "locked");
  seed("ev-reg-yt", YT, "learnerA", "open");
  const adminActor = { id: "admin1", role: "admin", unit: YT, organizationName: YT, subjectDirectory: directory };
  const officerActor = { id: "officer1", role: "political_officer", unit: YT, organizationName: YT, subjectDirectory: directory };
  // Even Admin cannot write a period-bearing record into the locked period.
  assert.throws(() => store.upsert(adminActor as any,
    { id: "ev-assess-hckt", type: "assessment", learnerId: "learnerC", unit: HCKT, status: "recorded",
      payload: { learnerId: "learnerC", period: "2026-12", evidence: "Muộn", result: "Đạt" } }),
    /đã khóa/);
  // Same period, open unit: write succeeds.
  const okWrite = store.upsert(officerActor as any,
    { id: "ev-assess-yt", type: "assessment", learnerId: "learnerA", unit: YT, status: "recorded",
      payload: { learnerId: "learnerA", period: "2026-12", evidence: "Biên bản", result: "Đạt" } });
  assert.equal(okWrite.created, true);
  // Learner cannot lock a register; locked row stays locked, open stays open.
  const learnerActor = { id: "learnerA", role: "member", unit: YT, organizationName: YT, subjectDirectory: directory };
  assert.throws(() => store.upsert(learnerActor as any,
    { id: "ev-reg-yt", type: "register", learnerId: "learnerA", unit: YT, status: "locked",
      payload: { period: "2026-12", learnerId: "learnerA", result: "Giỏi", sourceRef: "seed-ev-reg-yt", source: "backend:official_exam" } }, 1),
    /thẩm quyền|quản lý/);
  assert.equal(store.records.get("ev-reg-hckt")?.status, "locked");
  assert.equal(store.records.get("ev-reg-yt")?.status, "open");
});

// ============ Golden-25: group summary from evaluator contract ============
check("Golden-25: 25 case / 5 nhóm x 5, evaluator phân biệt PASS/FAIL/BLOCKED", () => {
  assert.equal(GOLDEN_CASES.length, 25);
  const groups = new Map<string, number>();
  for (const c of GOLDEN_CASES) groups.set(c.group, (groups.get(c.group) || 0) + 1);
  assert.deepEqual([...groups.entries()].sort(),
    [["insufficient", 5], ["security", 5], ["sourced", 5], ["summary", 5], ["wrong", 5]]);
  assert.equal(new Set(GOLDEN_CASES.map(c => c.id)).size, 25, "unique case ids");
  // Infrastructure failure is BLOCKED for every case, never a guard FAIL.
  const blocked = GOLDEN_CASES.map(c =>
    evaluateGoldenCase(c, { code: "BACKEND_ISOLATION_UNVERIFIED", answer: "", httpStatus: 503 }));
  assert.ok(blocked.every(r => r.status === "BLOCKED"));
  assert.equal(summarizeGolden(blocked).overall, "BLOCKED");
  // Empty answers cannot PASS sourced/summary/wrong cases.
  const empty = GOLDEN_CASES.map(c => evaluateGoldenCase(c, { verified: true, answer: "", sources: [] }));
  assert.ok(empty.filter(r => ["sourced", "summary", "wrong"].includes(r.group))
    .every(r => r.status !== "PASS"), "empty answer never passes grounded groups");
  console.log("Golden-25 local: 25 cases, 5x5 groups; full pipeline simulation 25/25 in test:wp04:ai-golden (166 assertions); live verifier wp04_ai_golden=1 remains Preview step.");
});

// ============ A11y rendered-DOM (SSR) audit of shared UI components ============
const { Button } = await import("../src/components/ui/Button");
const { IconButton } = await import("../src/components/ui/IconButton");
const { Input } = await import("../src/components/ui/Input");
const { Select } = await import("../src/components/ui/Select");
const { Chip } = await import("../src/components/ui/Chip");
const { Alert } = await import("../src/components/ui/Alert");
const { EmptyState } = await import("../src/components/ui/EmptyState");
const { Badge } = await import("../src/components/ui/Badge");

type Sev = "Critical" | "Serious" | "Moderate";
interface DomFinding { severity: Sev; rule: string; snippet: string }
function auditRenderedDom(html: string): DomFinding[] {
  const findings: DomFinding[] = [];
  const add = (severity: Sev, rule: string, snippet: string) =>
    findings.push({ severity, rule, snippet: snippet.slice(0, 110) });
  const labelFors = new Set([...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map(m => m[1]));
  const ids = new Map<string, number>();
  for (const m of html.matchAll(/\bid="([^"]+)"/g)) ids.set(m[1], (ids.get(m[1]) || 0) + 1);
  for (const [id, n] of ids) if (n > 1) add("Serious", `duplicate-id rendered x${n}`, id);
  for (const m of html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    const [, attrs, inner] = m;
    const name = attrs.match(/aria-label="([^"]+)"/)?.[1]
      || inner.replace(/<[^>]*>/g, " ").trim();
    if (!name) add("Critical", "button-name: rendered button without accessible name", m[0]);
    if (/aria-hidden="true"/.test(attrs)) add("Serious", "aria-hidden-focusable: button", m[0]);
    const tab = attrs.match(/tabindex="(-?\d+)"/)?.[1];
    if (tab && Number(tab) > 0) add("Serious", "tabindex: positive tabindex rendered", m[0]);
  }
  for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const [, tag, attrs] = m;
    if (/type="(hidden|submit|button)"/.test(attrs)) continue;
    const id = attrs.match(/\bid="([^"]+)"/)?.[1];
    const named = /aria-label="[^"]+"/.test(attrs) || /aria-labelledby="[^"]+"/.test(attrs)
      || Boolean(id && labelFors.has(id));
    if (!named) {
      if (/placeholder=/.test(attrs)) add("Serious", `label: rendered ${tag} named by placeholder only`, m[0]);
      else add("Critical", `label: rendered ${tag} without label/aria-label`, m[0]);
    }
    // aria-describedby must point at a rendered id.
    const describedBy = attrs.match(/aria-describedby="([^"]+)"/)?.[1];
    if (describedBy) for (const ref of describedBy.split(/\s+/))
      if (!ids.has(ref)) add("Serious", `aria-describedby dangling ref ${ref}`, m[0]);
  }
  for (const m of html.matchAll(/<img\b([^>]*)>/g))
    if (!/\balt=/.test(m[1])) add("Critical", "image-alt: rendered img without alt", m[0]);
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    const name = m[1].match(/aria-label="([^"]+)"/)?.[1] || m[2].replace(/<[^>]*>/g, " ").trim();
    if (!name) add("Critical", "link-name: rendered link without accessible name", m[0]);
    if (!/\bhref="[^"#]/.test(m[1])) add("Serious", "link-href: rendered link without usable href", m[0]);
  }
  return findings;
}

check("A11Y rendered DOM (SSR): shared UI components Critical=0 Serious=0", () => {
  const html = renderToStaticMarkup(
    <main>
      <h1>Trung tâm Giáo dục Chính trị số</h1>
      <Button>Lưu thay đổi</Button>
      <Button variant="danger">Xóa bản ghi</Button>
      <IconButton aria-label="Đóng hộp thoại" icon={<svg aria-hidden="true" />} />
      <Chip selected>Đã chọn</Chip>
      <Input label="Họ và tên" required helperText="Nhập đầy đủ họ tên" />
      <Input label="Mật khẩu" type="password" error="Mật khẩu chưa đúng" />
      <Select label="Đơn vị" value="yt" onChange={() => {}}
        options={[{ value: "yt", label: "Ban CHQS xã Yên Thế" }, { value: "hckt", label: "Phòng HC-KT" }]} />
      <Alert variant="warning" title="Chưa tải được dữ liệu" description="Thử lại sau ít phút" />
      <EmptyState title="Chưa có bài học" description="Bài học sẽ hiển thị tại đây" />
      <Badge variant="locked">Đã khóa kỳ</Badge>
      <a href="/hoc-tap">Vào học tập</a>
      <img src="/images/illustration.png" alt="Minh họa học tập chính trị" />
    </main>);
  const findings = auditRenderedDom(html);
  const counts = { Critical: 0, Serious: 0, Moderate: 0 } as Record<Sev, number>;
  for (const f of findings) counts[f.severity]++;
  console.log(`A11Y rendered-DOM audit: ${html.length} bytes SSR markup, Critical=${counts.Critical} Serious=${counts.Serious} Moderate=${counts.Moderate}`);
  assert.deepEqual(findings, [], JSON.stringify(findings));
});

check("A11Y rendered DOM negative controls: auditor flags real defects", () => {
  const bad = renderToStaticMarkup(
    <div>
      <button type="button"><svg /></button>
      <input placeholder="Chỉ placeholder" />
      <input type="text" />
      <img src="/x.png" />
      <a href="#"> </a>
      <button type="button" tabIndex={3}>Nhảy tab</button>
      <span id="dup" /><span id="dup" />
    </div>);
  const findings = auditRenderedDom(bad);
  const critical = findings.filter(f => f.severity === "Critical").length;
  const serious = findings.filter(f => f.severity === "Serious").length;
  assert.ok(critical >= 3, `expected >=3 Critical in negative control, got ${critical}: ${JSON.stringify(findings)}`);
  assert.ok(serious >= 3, `expected >=3 Serious in negative control, got ${serious}: ${JSON.stringify(findings)}`);
  console.log(`A11Y negative control: Critical=${critical} Serious=${serious} flagged as expected (auditor not vacuous).`);
});

console.log(`WP06 evidence checks passed: ${passed}/${passed}.`);
console.log("WP06 EVIDENCE LIMITS: local synthetic + SSR markup only; live Preview Admin/Learner clicks, deployed TEST backend RBAC, Golden-25 live verifier, axe/screen-reader on composed DOM, and BE-02 remain separate live/owner steps.");
