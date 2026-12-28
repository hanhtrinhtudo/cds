import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eligibleExamTargets, examEligibleForLearner, examTargetKind } from "../src/utils/examEligibility.ts";
import { examInLearnerScope, rankTodayTasks } from "../src/utils/learnerHome.ts";

let n = 0; const ok = (v: any, m: string) => { assert.ok(v, m); n++; };
const eq = (a: any, b: any, m: string) => { assert.deepEqual(a, b, m); n++; };

// R06 synthetic kỳ: common file target, open units.
const synthetic = { id: "wp06", title: "WP06 Kiem tra synthetic", status: "active",
  startDate: new Date(Date.now() - 3600e3).toISOString(), endDate: new Date(Date.now() + 86400e3).toISOString(),
  durationMinutes: 30, targets: [{ key: "", label: "Cán bộ, QNCN" }], allowedUnits: [] };
const learnerHcKt = { id: "phase01lifecycle", unitId: "Phòng HC-KT" }; // no militiaCategory
const dqtv = { id: "u-dqtv", militiaCategory: "mobile", unitId: "Ban CHQS xã Yên Thế" };
const regular = { id: "u-reg", militiaCategory: "ban_chqs_standing", unitId: "Phòng HC-KT" };

eq(examTargetKind({ key: "", label: "Cán bộ, QNCN" }), "", "empty key = common, label never restricts");
ok(examEligibleForLearner(synthetic, learnerHcKt), "R06: TEST learner HC-KT in scope (common target, allowedUnits=[])");
ok(examEligibleForLearner(synthetic, dqtv), "common target open to DQTV (backend parity)");
ok(examInLearnerScope(synthetic, learnerHcKt), "Home scope matches start gate for synthetic kỳ");

// R02 restricted diện: keyed targets.
const sqOnly = { ...synthetic, targets: [{ key: "SQ", label: "Sĩ quan" }] };
ok(!examEligibleForLearner(sqOnly, learnerHcKt), "no militiaCategory -> not eligible for SQ kỳ");
ok(!examEligibleForLearner(sqOnly, dqtv), "DQTV -> not eligible for SQ kỳ");
ok(examEligibleForLearner(sqOnly, regular), "ban_chqs_standing -> eligible for SQ kỳ");
eq(eligibleExamTargets(sqOnly, learnerHcKt), [], "no eligible target for unknown diện");
const dqtvOnly = { ...synthetic, targets: [{ key: "DQTV", label: "Dân quân tự vệ" }] };
ok(examEligibleForLearner(dqtvOnly, dqtv) && !examEligibleForLearner(dqtvOnly, regular)
  && !examEligibleForLearner(dqtvOnly, learnerHcKt), "DQTV kỳ: only DQTV diện");
const mixed = { ...synthetic, targets: [{ key: "SQ", label: "Sĩ quan" }, { key: "", label: "Cán bộ, QNCN" }] };
ok(examEligibleForLearner(mixed, learnerHcKt), "mixed with common file stays open");

// allowedUnits gate (diacritic-insensitive, unknown unit fails).
const unitOnly = { ...synthetic, allowedUnits: ["Phong HC-KT"] };
ok(examEligibleForLearner(unitOnly, learnerHcKt), "allowedUnits match HC-KT");
ok(!examEligibleForLearner(unitOnly, dqtv), "allowedUnits blocks other unit");
ok(!examEligibleForLearner(unitOnly, {}), "allowedUnits blocks unknown unit");

// Home reminder: ineligible gets no start task; eligible does.
const tasksFor = (learner: any, exam: any) => rankTodayTasks({
  assignments: [], topics: [], progressByTopic: new Map(), exams: [exam],
  submittedExamIds: new Set(), sessions: [], spacedReviews: [], learner } as any)
  .filter((t: any) => t.kind === "exam");
eq(tasksFor(learnerHcKt, sqOnly).length, 0, "R02: ineligible learner gets no Home start reminder");
eq(tasksFor(learnerHcKt, synthetic).length, 1, "R06: eligible TEST learner gets Home reminder");
eq(tasksFor(dqtv, unitOnly).length, 0, "R02: unit-restricted kỳ gives no reminder outside unit");

// Backend mirror + R04 wiring (static contract checks).
const backend = readFileSync(new URL("../docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs", import.meta.url), "utf8");
ok(backend.includes("function targetKind_") && backend.includes("keys.indexOf(tgt) < 0"),
  "backend: selected target must be declared (invented SQ on common kỳ rejected)");
ok(backend.includes("actorTargetKind_") && backend.includes("unit_not_allowed"),
  "backend: diện + allowedUnits gates mirror frontend");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
ok(app.includes('tab === "ranking" ? ["rankings"] : []'),
  "R04: rankings/leaderboard loads only on Xếp hạng, not Trang chủ bootstrap");
const dash = readFileSync(new URL("../src/components/Dashboard.tsx", import.meta.url), "utf8");
ok(dash.includes("my_assignments") && dash.includes("quality_records_list")
  && dash.includes("centralized_sessions"), "R04: Dashboard warning names the failing API");
const official = readFileSync(new URL("../src/components/OfficialExam.tsx", import.meta.url), "utf8");
ok(official.includes("examEligibleForLearner") && official.includes("allowedUnits: Array.isArray(bank.allowedUnits)"),
  "Kiểm tra screen uses shared helper + allowedUnits plumbing");

console.log(`r02-r04-r06-exam-eligibility: ${n} checks PASS`);
