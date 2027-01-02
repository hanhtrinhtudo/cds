// WP02 F-H: stats/report/pagination/audit diagnostics.
// Every expected value below is hand-computed from the fixture, never
// derived by calling the production formula under test.
import assert from "node:assert/strict";
import { aggregatePracticeEvents } from "../src/utils/practiceStats.ts";
import { fetchAllPages, paginate } from "../src/utils/learningParticipation.ts";
import { buildCsv, escapeCsvCell } from "../src/utils/reportExport.ts";
import { measureAsync, measureSync, redactLogText, redactLogValue } from "../src/utils/diagnostics.ts";
import { buildReportExportRows, buildUnifiedReport, normalizeAuditRows } from "../src/services/reportService.ts";

// --- F: practice stats dedupe -------------------------------------------
// Hand count: evt_a(6) + evt_b(8) + quiz_c(10) + two id-less(4,4) = 5
// attempts, total 32, average 6.4. Retry of evt_a, exact id-less repeat,
// REVIEW_COMPLETE, score 11 and boolean score never count.
{
  const agg = aggregatePracticeEvents([
    { eventId: "evt_a", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 6, createdAt: "2026-12-20T08:00:10+07:00" },
    { eventId: "evt_a", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 6, createdAt: "2026-12-20T08:05:10+07:00" },
    { eventId: "evt_b", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 8, createdAt: "2026-12-20T08:00:40+07:00" },
    { eventId: "quiz_c", userId: "u2", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 10, createdAt: "2026-12-20T08:01:00+07:00" },
    { userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t2", score: 4, createdAt: "2026-12-20T09:00:00+07:00" },
    { userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t2", score: 4, createdAt: "2026-12-20T09:00:30+07:00" },
    { userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t2", score: 4, createdAt: "2026-12-20T09:00:00+07:00" },
    { eventId: "evt_r", userId: "u1", eventType: "REVIEW_COMPLETE", resourceId: "t1", score: 10, createdAt: "2026-12-20T09:10:00+07:00" },
    { eventId: "evt_x", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 11, createdAt: "2026-12-20T09:11:00+07:00" },
    { eventId: "evt_y", userId: "u1", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: true, createdAt: "2026-12-20T09:12:00+07:00" }
  ] as any);
  assert.equal(agg.count, 5);
  assert.equal(agg.total, 32);
  assert.equal(agg.average, 6.4);
  assert.deepEqual(agg.byUser.get("u1"), { count: 4, total: 22, average: 5.5 });
  assert.deepEqual(agg.byUser.get("u2"), { count: 1, total: 10, average: 10 });
  assert.equal(aggregatePracticeEvents([]).average, null);
  console.log("PASS WP02-F practice dedupe by any stable id, id-less same-minute kept");
}

// --- G: pagination, 2501 rows -------------------------------------------
// Hand values: 0..2500 sum = 2500*2501/2 = 3,126,250. Cap 17 per backend
// page => 147 full pages (2499) + 1 page of 2 + 1 empty terminator = 149.
{
  const source = Array.from({ length: 2501 }, (_, i) => i);
  const diagnostics: any[] = [];
  const fetched = await fetchAllPages(
    async (from, to) => source.slice(from, Math.min(to + 1, from + 17)),
    1000,
    d => diagnostics.push(d)
  );
  assert.equal(fetched.length, 2501);
  assert.equal(new Set(fetched).size, 2501);
  assert.equal(fetched.reduce((s, n) => s + n, 0), 3126250);
  assert.deepEqual([fetched[0], fetched[2500]], [0, 2500]);
  assert.equal(diagnostics.length, 149);
  assert.deepEqual(
    [diagnostics[0].page, diagnostics[0].rows, diagnostics[147].rows, diagnostics[148].rows, diagnostics[148].totalSoFar],
    [1, 17, 2, 0, 2501]
  );
  assert.ok(diagnostics.every(d => !("items" in d) && d.durationMs >= 0));

  const union: number[] = [];
  for (let page = 1; page <= 51; page++) union.push(...paginate(fetched, page, 50).items);
  assert.equal(union.length, 2501);
  assert.equal(new Set(union).size, 2501);
  assert.deepEqual(paginate(fetched, 51, 50).items, [2500]);
  assert.equal(paginate(fetched, 52, 50).pagination.page, 51);
  assert.equal(paginate(fetched, 0, 50).pagination.page, 1);
  assert.equal(paginate(fetched, 1, 0).pagination.pageSize, 50);
  assert.equal(paginate(fetched, 1, Number.NaN).pagination.pageSize, 50);
  const wide = paginate(fetched, 26, 10000);
  assert.deepEqual([wide.pagination.pageSize, wide.pagination.totalPages, wide.items], [100, 26, [2500]]);
  assert.deepEqual(paginate([], 3, 50).pagination, { page: 1, pageSize: 50, total: 0, totalPages: 1, hasNext: false, hasPrevious: false });

  // Exact multiple terminates on the empty page; a backend ignoring the
  // range (repeating page 1) fails fast instead of duplicating forever.
  const exact = await fetchAllPages(async (from, to) => source.slice(0, 2000).slice(from, to + 1), 1000);
  assert.equal(exact.length, 2000);
  await assert.rejects(
    fetchAllPages(async () => [{ id: "same" }], 1000),
    /did not advance/
  );
  await assert.rejects(fetchAllPages(async () => null as any, 10), /Invalid page/);
  // Id-less rows may legitimately repeat content across pages (40 identical
  // attempts, cap 17): must not trip the repeat-page guard.
  const identical = Array.from({ length: 40 }, () => ({ user_id: "u1", score: 5 }));
  assert.equal((await fetchAllPages(async (from, to) => identical.slice(from, Math.min(to + 1, from + 17)), 17)).length, 40);
  console.log("PASS WP02-G 2501 pagination cap-17, clamping, repeat-page guard");
}

// --- H: CSV escaping + log redaction / perf helper -----------------------
{
  for (const prefix of ["", " ", "\t", " \t ", "\t\t"]) {
    for (const formula of ["=SUM(A1:A2)", "+SUM(A1:A2)", "-SUM(A1:A2)", "@SUM(A1:A2)"]) {
      const cell = `${prefix}${formula}`;
      assert.equal(escapeCsvCell(cell), `"'${cell}"`, JSON.stringify(cell));
    }
  }
  assert.equal(escapeCsvCell("|calc"), '"\'|calc"');
  assert.equal(escapeCsvCell(-5), '"-5"'); // real negative number stays numeric
  assert.equal(escapeCsvCell("-5"), '"\'-5"'); // string is formula-guarded
  assert.equal(buildCsv([["a", 'b"c']]), '"a","b""c"');

  const cyclic: any = { name: "x", password: "p1", nested: { apiKey: "k1", authorization: "Bearer t1", cookie: "c1", sessionId: "s1", keep: 3 } };
  cyclic.self = cyclic;
  const redacted = JSON.stringify(redactLogValue(cyclic));
  for (const secret of ["p1", "k1", "t1", "c1", "s1"]) assert.ok(!redacted.includes(secret), secret);
  assert.ok(redacted.includes("[circular]") && redacted.includes('"keep":3'));
  assert.equal(
    redactLogText("Bearer abc.def password=hunter2 mail a@b.example phone 0912 345 678"),
    "Bearer [đã ẩn] password=[đã ẩn] mail [đã ẩn] phone [đã ẩn]"
  );
  const err = redactLogValue(new Error("token=abc123 failed")) as any;
  assert.deepEqual(err, { name: "Error", message: "token=[đã ẩn] failed" });
  assert.equal((redactLogValue(Array.from({ length: 60 }, (_, i) => i)) as any[]).length, 51);

  let tick = 100;
  assert.deepEqual(measureSync(() => 42, () => (tick += 7)), { value: 42, durationMs: 7 });
  tick = 0;
  assert.deepEqual(await measureAsync(async () => "ok", () => (tick += 5)), { value: "ok", durationMs: 5 });
  console.log("PASS WP02-H CSV formula guard, deep redaction, perf helper");
}

// --- F/H: report scope, CSV scope, audit redaction -----------------------
// Hand values (unfiltered): practice 2 attempts avg 7 (outsider 10 excluded),
// official 2 attempts avg 5.5, 1/2 passed = 50%, due mandatory 2 done 1
// = 50%, unique completions 1 from 2 events. Filtered YT01/mobile:
// headcount 1, official 1 attempt avg 7.
{
  const now = new Date("2026-12-26T12:00:00+07:00");
  const at = "2026-12-20T08:00:00+07:00";
  const users = [
    { id: "in", fullName: "In Learner", villageId: "YT01", militiaCategory: "mobile", organizationName: "Ban CHQS xã Yên Thế" },
    { id: "in2", fullName: "Second Learner", villageId: "YT02", militiaCategory: "on_site", organizationName: "Ban CHQS xã Yên Thế" },
    { id: "in3", fullName: "Third Learner", villageId: "YT03", militiaCategory: "specialist", organizationName: "Ban CHQS xã Yên Thế" },
    { id: "out", fullName: "Outside Learner", villageId: "YT01", militiaCategory: "mobile", organizationName: "Phòng Chính trị" }
  ];
  const base: any = {
    now, users, topics: [{ id: "t1", title: "Topic" }],
    exams: [
      { id: "e1", title: "Official", assessmentType: "official", passingScore: 5 },
      { id: "e2", title: "Mock", assessmentType: "mock", passingScore: 5 }
    ],
    analyticsEvents: [
      { eventId: "evt1", userId: "in", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 6, createdAt: at },
      { eventId: "evt2", userId: "in", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 8, createdAt: at },
      { eventId: "evt3", userId: "out", eventType: "QUIZ_SUBMIT", resourceId: "t1", score: 10, createdAt: at },
      { eventId: "mc1", userId: "in", eventType: "MARK_COMPLETE", resourceId: "t1", createdAt: at },
      { eventId: "mc2", userId: "in", eventType: "MARK_COMPLETE", resourceId: "t1", createdAt: at },
      { eventId: "mc3", userId: "out", eventType: "MARK_COMPLETE", resourceId: "t1", createdAt: at }
    ],
    assignmentItems: [
      { id: "a1", assignedToUserId: "in", topicId: "t1", required: true, participantStatus: "completed", deadline: at },
      { id: "a2", assignedToUserId: "in2", topicId: "t1", required: true, participantStatus: "overdue", deadline: at },
      { id: "a3", assignedToUserId: "out", topicId: "t1", required: true, participantStatus: "completed", deadline: at },
      { id: "a4", assignedToUserId: "in", topicId: "t1", required: true, participantStatus: "exempt", deadline: at }
    ],
    assessmentAttempts: [
      { id: "o1", examId: "e1", userId: "in", status: "graded", score: 7, submittedAt: at },
      { id: "o2", examId: "e1", userId: "in2", status: "graded", score: 4, submittedAt: at },
      { id: "o3", examId: "e1", userId: "out", status: "graded", score: 10, submittedAt: at },
      { id: "o4", examId: "unknown", userId: "in", status: "graded", score: 10, submittedAt: at },
      { id: "m1", examId: "e2", userId: "in", status: "graded", score: 9, submittedAt: at }
    ],
    qualityRecords: [
      // Effectiveness: 6.24 -> 6.26 is +0.02 => 0.0 after final rounding,
      // not +0.1 from subtracting pre-rounded 6.2/6.3.
      { id: "eff1", type: "effectiveness", status: "baseline", createdAt: at, payload: { cohort: "A", measuredAt: at, knowledgeScore: 6.24, completionRate: 50.04 } },
      { id: "eff2", type: "effectiveness", status: "follow_up", createdAt: at, payload: { cohort: "A", measuredAt: at, knowledgeScore: 6.26, completionRate: 50.06 } },
      // Lesson interaction: pre 1/3, post 2/3 => raw diff 33.3 points,
      // not 33.4 from rounded 66.7 - 33.3.
      { id: "les1", type: "lesson", status: "published", createdAt: at, updatedAt: at, payload: { title: "Lesson" } },
      { id: "pr_pre", type: "interactive", status: "closed", createdAt: at, payload: { kind: "prompt", phase: "pre" } },
      { id: "pr_post", type: "interactive", status: "closed", createdAt: at, payload: { kind: "prompt", phase: "post" } },
      ...[true, false, false].map((correct, i) => ({ id: `ans_pre${i}`, type: "interactive", learnerId: ["in","in2","in3"][i], createdAt: at, payload: { kind: "answer", promptId: "pr_pre", correct } })),
      ...[true, true, false].map((correct, i) => ({ id: `ans_post${i}`, type: "interactive", learnerId: ["in","in2","in3"][i], createdAt: at, payload: { kind: "answer", promptId: "pr_post", correct } }))
    ],
    auditLogs: [
      { id: "au1", userId: "in", action: "admin_set_status", createdAt: at, metadata: { subjectId: "in", password: "pw-secret", authorization: "Bearer tok-secret", apiKey: "key-secret" } },
      { id: "au2", userId: "in", action: "admin_set_status", createdAt: at, metadata: { subjectId: "out", subjectName: "Outside Learner" } },
      { id: "au3", userId: "in", action: "admin_set_status", createdAt: at, metadata: { subjectId: "ghost", subjectName: "Ghost Outside", unit: "Phòng Chính trị", villageId: "YT01", militiaCategory: "mobile" } },
      { id: "au4", userId: "in", action: "admin_set_status", createdAt: at, metadata: { subjectId: "ghost2", subjectName: "ghost2@example.com", unit: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile", scopeLabel: "Bearer scope-secret 0912345678" } }
    ]
  };
  const report = buildUnifiedReport({ ...base, filters: { period: "month", kind: "all" } });
  const metric = (sectionId: string, label: string) =>
    report.sections.find(s => s.id === sectionId)!.metrics.find(m => m.label === label)!.value;
  assert.equal(metric("practice", "Lượt nộp ôn tập"), 2);
  assert.equal(metric("practice", "Điểm ôn tập trung bình"), 7);
  assert.equal(metric("practice", "Lượt thi thử"), 1);
  assert.equal(metric("official", "Lượt kiểm tra chính thức"), 2);
  assert.equal(metric("official", "Điểm chính thức trung bình"), 5.5);
  assert.equal(metric("official", "Tỷ lệ đạt"), 50);
  assert.equal(metric("task", "Hoàn thành nhiệm vụ bắt buộc đến hạn"), 50);
  assert.equal(report.activity.find(m => m.label.includes("duy nhất"))!.value, 1);
  assert.match(report.activity.find(m => m.label.includes("duy nhất"))!.detail!, /2 sự kiện/);
  assert.equal(metric("effectiveness", "Thay đổi điểm nhận thức"), 0);
  assert.equal(metric("effectiveness", "Thay đổi tỷ lệ hoàn thành"), 0);
  assert.equal(metric("lesson_quality", "Chênh lệch sau – trước"), 33.3);

  const filtered = buildUnifiedReport({ ...base, filters: { period: "month", kind: "all", villageId: "YT01", category: "mobile" } });
  assert.equal(filtered.activity.find(m => m.label.includes("Quân số"))!.value, 1);
  assert.equal(filtered.sections.find(s => s.id === "official")!.metrics[0].value, 1);
  assert.equal(filtered.sections.find(s => s.id === "official")!.metrics[2].value, 7);
  // Audit scope: in-scope subject + Yên Thế-proven unknown; outsider and
  // other-unit ghost excluded, secrets/PII redacted in rows and CSV alike.
  assert.equal(filtered.audit.rows.length, 2);
  const csv = buildCsv(buildReportExportRows(filtered, { period: "month", kind: "all", villageId: "YT01", category: "mobile" }, now));
  assert.ok(csv.includes("In Learner"));
  for (const leak of ["Outside Learner", "Ghost Outside", "pw-secret", "tok-secret", "key-secret", "scope-secret", "ghost2@example.com", "0912345678"]) {
    assert.ok(!csv.includes(leak), leak);
    assert.ok(!JSON.stringify(filtered).includes(leak), leak);
  }
  assert.match(csv, /Phạm vi/);
  console.log("PASS WP02-F/H report+CSV scope exact, audit redaction, no intermediate rounding");
}

// --- H: audit truncation is disclosed, not silent ------------------------
{
  const now = new Date("2026-12-26T12:00:00+07:00");
  const users = [{ id: "in", fullName: "In Learner", villageId: "YT01", militiaCategory: "mobile", organizationName: "Ban CHQS xã Yên Thế" }];
  const auditLogs = Array.from({ length: 101 }, (_, i) => ({
    id: `au${i}`, userId: "in", action: "admin_set_status",
    createdAt: `2026-12-20T08:${String(i % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}+07:00`,
    metadata: { subjectId: "in" }
  }));
  const report = buildUnifiedReport({ now, users, auditLogs, filters: { period: "month", kind: "all" } } as any);
  assert.equal(report.audit.rows.length, 100);
  assert.match(report.audit.note || "", /100\/101/);
  const csv = buildCsv(buildReportExportRows(report, { period: "month", kind: "all" }, now));
  assert.ok(csv.includes("100/101"));

  const rows = normalizeAuditRows(
    [{ id: "x", userId: "in", action: "admin_set_status", createdAt: "2026-12-20T08:00:00+07:00", detail: JSON.stringify({ username: "someone@example.com", cookie: "c-secret", session: "s-secret" }) }],
    users
  );
  assert.equal(rows[0].subject, "Chưa xác định");
  assert.ok(!JSON.stringify(rows).includes("c-secret") && !JSON.stringify(rows).includes("s-secret"));
  console.log("PASS WP02-H audit 100/101 truncation disclosed in report and CSV");
}

console.log("WP02 F-H PASS");
