import assert from "node:assert/strict";
import {
  MemoryQualityStore, dueMandatoryCompletion, realEffectivenessMetrics,
  remediationEvidenceFor, interactivePhaseAggregate, qualityDateLabel,
  recordsToQualityCollections
} from "../src/utils/educationQualityRecords";

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`PASS ${name}`); };

const directory = [
  { id: "lifecycle", fullName: "Phase01 Lifecycle Learner", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT01", militiaCategory: "mobile" },
  { id: "learner2", fullName: "Học viên Hai", organizationName: "Ban CHQS xã Yên Thế", villageId: "YT02", militiaCategory: "on_site" }
];
const officer = { id: "officer-test", fullName: "Phase01 Test", role: "political_officer", unit: "Ban CHQS xã Yên Thế", organizationName: "Ban CHQS xã Yên Thế", subjectDirectory: directory };
const learner = { id: "lifecycle", fullName: "Phase01 Lifecycle Learner", role: "member", unit: "Ban CHQS xã Yên Thế", organizationName: "Ban CHQS xã Yên Thế", subjectDirectory: directory };

check("công thức thống nhất: chỉ nhiệm vụ bắt buộc đến hạn, tử/mẫu số", () => {
  const topics = [
    { id: "t1", required: true, deadline: "2026-12-01" },
    { id: "t2", required: true, deadline: "2027-01-01" },
    { id: "t3", required: false, deadline: "2026-12-01" }
  ];
  const progress = [{ userId: "lifecycle", topicId: "t1", status: "COMPLETED" }, { userId: "learner2", topicId: "t2", status: "COMPLETED" }];
  const r = dueMandatoryCompletion(topics, progress, ["lifecycle", "learner2"], new Date("2026-12-25"));
  assert.equal(r.numerator, 1); assert.equal(r.denominator, 2); assert.equal(r.rate, 50);
  assert.equal(dueMandatoryCompletion(topics, progress, [], new Date("2026-12-25")).rate, null);
});

check("hiệu quả thật: tử/mẫu, nguồn, kỳ; không thang tùy tiện", () => {
  const m = realEffectivenessMetrics({
    topics: [{ id: "t1", required: true, deadline: "2026-12-01" }],
    progress: [{ userId: "lifecycle", topicId: "t1", status: "COMPLETED" }],
    learnerIds: ["lifecycle"],
    examAttempts: [
      { userId: "lifecycle", score: 5, status: "graded", assessmentType: "official", gradedByBackend: true, submittedAt: "2026-12-10" },
      { userId: "lifecycle", score: 9, status: "graded", assessmentType: "mock", gradedByBackend: true, submittedAt: "2026-12-10" }
    ],
    remediationPlans: [{ status: "completed" }, { status: "planned" }],
    periodStart: "2026-12-01", periodEnd: "2026-12-25", now: new Date("2026-12-25")
  });
  assert.equal(m.knowledgeCount, 1); assert.equal(m.knowledgeScore, 5);
  assert.equal(m.remediationRate, 50); assert.ok(m.source.length > 0);
  const store = new MemoryQualityStore();
  assert.throws(() => store.upsert(officer, { id: "eff1", type: "effectiveness", status: "baseline",
    payload: { cohort: "X", phase: "baseline", measuredAt: "2026-12-25", missionScore: 4 } }), /nguồn|kỳ|tử số/);
  const saved = store.upsert(officer, { id: "eff2", type: "effectiveness", status: "baseline",
    payload: { cohort: "X", phase: "baseline", measuredAt: "2026-12-25", periodStart: "2026-12-01", periodEnd: "2026-12-25",
      source: m.source, completionNumerator: 1, completionDenominator: 2, completionRate: 99, missionScore: 5 } }).record;
  assert.equal(saved.payload.completionRate, 50); // derived, client rate ignored
  assert.equal(saved.payload.missionScore, undefined);
  // Legacy effectiveness rows migrate/rollback; strict rule is for new writes.
  const legacy = new MemoryQualityStore();
  const outsideOfficer = { ...officer, id: "outside-officer", unit: "Phòng Chính trị", organizationName: "Phòng Chính trị" };
  assert.equal(legacy.migrate(outsideOfficer, "quality_test_batch", [{ id: "legacy_eff", type: "effectiveness",
    payload: { cohort: "Synthetic cohort", phase: "baseline", measuredAt: "2026-06-01", completionRate: 70 } }]).created, 1);
  assert.equal(legacy.rollback(officer, "quality_test_batch").rolledBack, 0);
  assert.equal(legacy.rollback(outsideOfficer, "quality_test_batch").rolledBack, 1);
});

check("regression: Phase01 Lifecycle 5/10, không phải Phase01 Test (actor)", () => {
  const store = new MemoryQualityStore();
  // BUG-B3-04: practice is never the auto-picked source and an unlinked
  // later exam is never the retest; only the selected official attempt is.
  const evidence = remediationEvidenceFor({
    learnerId: "lifecycle",
    topics: [{ id: "t1", title: "Bài một", required: true, deadline: "2026-12-01" }],
    progress: [],
    quizAttempts: [{ id: "a1", userId: "lifecycle", topicId: "t1", score: 5, status: "submitted", wrongCount: 5, submittedAt: "2026-12-10" }],
    examAttempts: [
      { id: "a0", userId: "lifecycle", score: 5, status: "graded", assessmentType: "official", submittedAt: "2026-12-09" },
      { id: "a2", userId: "lifecycle", score: 8, status: "graded", assessmentType: "official", submittedAt: "2026-12-20" }
    ],
    topicId: "t1", now: new Date("2026-12-25")
  });
  assert.deepEqual(evidence.candidates.map((c: any) => c.attemptId), ["a2", "a0"]);
  assert.equal(evidence.baselineScore, undefined); assert.equal(evidence.afterScore, undefined);
  const selected = remediationEvidenceFor({
    learnerId: "lifecycle",
    topics: [{ id: "t1", title: "Bài một", required: true, deadline: "2026-12-01" }],
    progress: [], quizAttempts: [],
    examAttempts: [
      { id: "a0", userId: "lifecycle", score: 5, status: "graded", assessmentType: "official", submittedAt: "2026-12-09" },
      { id: "a2", userId: "lifecycle", score: 8, status: "graded", assessmentType: "official", submittedAt: "2026-12-20" },
      { id: "a3", userId: "lifecycle", score: 8, status: "graded", assessmentType: "official", submittedAt: "2026-12-21", remediationAssignmentId: "rem1", baselineAttemptId: "a0" }
    ],
    topicId: "t1", sourceAttemptId: "a0", reviewAssignmentId: "rem1", now: new Date("2026-12-25")
  });
  assert.equal(selected.baselineScore, 5); assert.equal(selected.afterScore, 8); assert.equal(selected.delta, 3);
  const plan = store.upsert(officer, { id: "rem1", type: "remediation", learnerId: "lifecycle", status: "planned",
    payload: { learnerId: "lifecycle", learnerName: "Phase01 Test", topicId: "t1", topicTitle: "t1", reason: evidence.summary,
      action: "Ôn lại", dueDate: "2026-12-30", status: "planned", createdBy: "Phase01 Test",
      baselineScore: 5, sourceAttemptId: "a0", baselineAttemptId: "a0", evidenceSummary: selected.summary } }).record;
  assert.equal(plan.payload.learnerName, "Phase01 Lifecycle Learner");
  assert.equal(plan.payload.unitName, "Ban CHQS xã Yên Thế");
  assert.equal(plan.createdBy, "officer-test");
  assert.equal(plan.payload.topicTitle, "Bài học"); // never a raw ID as title
  // duplicate active plan blocked
  assert.throws(() => store.upsert(officer, { id: "rem2", type: "remediation", learnerId: "lifecycle", status: "planned",
    payload: { learnerId: "lifecycle", topicId: "t1", reason: "x", action: "y", dueDate: "2026-12-30", status: "planned" } }), /không tạo trùng/);
  // cannot jump planned -> completed, completion needs evidence + retest
  assert.throws(() => store.upsert(officer, { id: "rem1", type: "remediation", learnerId: "lifecycle", status: "completed",
    payload: { ...plan.payload, status: "completed", completionEvidence: "x", retestAttemptId: "a3", afterScore: 8 } }, 1), /Chuyển trạng thái/);
  const started = store.upsert(officer, { id: "rem1", type: "remediation", learnerId: "lifecycle", status: "in_progress",
    payload: { ...plan.payload, status: "in_progress" } }, 1).record;
  assert.throws(() => store.upsert(officer, { id: "rem1", type: "remediation", learnerId: "lifecycle", status: "completed",
    payload: { ...started.payload, status: "completed" } }, 2), /minh chứng|kiểm tra lại/);
  const done = store.upsert(officer, { id: "rem1", type: "remediation", learnerId: "lifecycle", status: "completed",
    payload: { ...started.payload, status: "completed", completionEvidence: "Kiểm tra lại 8/10", retestAttemptId: "a3", afterScore: 8 } }, 2).record;
  assert.equal(done.status, "completed");
});

check("thảo luận: dedupe, trạng thái duyệt/trả lại, ngày hợp lệ, tên bài", () => {
  const store = new MemoryQualityStore();
  const base = { type: "reflection", payload: { topicId: "t1", topicTitle: "Bài một", topicVersion: "v2", situationResponse: "Liên hệ", commitment: "Cam kết", createdAt: "not-a-date" } };
  const saved = store.upsert(learner, { id: "ref1", ...base }).record;
  assert.equal(saved.status, "submitted");
  assert.ok(Number.isFinite(Date.parse(saved.createdAt)));
  assert.throws(() => store.upsert(learner, { id: "ref2", ...base }), /đã được ghi nhận/);
  assert.throws(() => store.upsert(officer, { id: "ref1", type: "reflection", status: "returned",
    payload: { ...saved.payload, status: "returned" } }, 1), /nhận xét/);
  const returned = store.upsert(officer, { id: "ref1", type: "reflection", status: "returned",
    payload: { ...saved.payload, status: "returned", reviewNote: "Bổ sung liên hệ" } }, 1).record;
  assert.equal(returned.status, "returned");
  assert.equal(qualityDateLabel("invalid"), "Chưa ghi");
  const collections = recordsToQualityCollections([saved, saved]);
  assert.equal(collections.reflections.length, 1);
});

check("thi đua: chọn người học chính thức, dedupe, không phê duyệt lại đã biểu dương", () => {
  const store = new MemoryQualityStore();
  const rec = { id: "rec1", type: "recognition", learnerId: "lifecycle", status: "proposed",
    payload: { nomineeId: "lifecycle", nomineeName: "Sai tên", category: "Hoàn thành tốt nhiệm vụ học tập", period: "2026-12", evidence: "Minh chứng", status: "proposed" } };
  const created = store.upsert(officer, rec).record;
  assert.equal(created.payload.nomineeName, "Phase01 Lifecycle Learner");
  assert.throws(() => store.upsert(officer, { ...rec, id: "rec2" }), /cùng nội dung và kỳ/);
  const approved = store.upsert(officer, { ...rec, status: "approved", payload: { ...created.payload, status: "approved" } }, 1).record;
  const announced = store.upsert(officer, { ...rec, status: "announced", payload: { ...approved.payload, status: "announced" } }, 2).record;
  assert.throws(() => store.upsert(officer, { ...rec, status: "approved", payload: { ...announced.payload, status: "approved" } }, 3), /Chuyển trạng thái/);
  assert.throws(() => store.upsert(officer, { ...rec, status: "announced", payload: { ...announced.payload, evidence: "Sửa sau biểu dương" } }, 3), /đã biểu dương/);
});

check("không trùng sổ đăng ký/phúc tra/câu hỏi tương tác không plan", () => {
  const store = new MemoryQualityStore({
    questions: [{ id: "q1", questionText: "Câu 1", options: ["A", "B"], correctAnswers: [0] }],
    sessions: [{ id: "s1", status: "published", startsAt: "2026-12-25T01:00:00Z", endsAt: "2026-12-25T03:00:00Z" }],
    participants: [{ sessionId: "s1", userId: "lifecycle", attendanceStatus: "present" }],
    confirmedResults: [{ id: "exam1", learnerId: "lifecycle", period: "2026-12", result: "Đạt", source: "backend:official_exam", score: 5 }],
    now: "2026-12-25T02:00:00Z"
  });
  const register = { type: "register", learnerId: "lifecycle", status: "open",
    payload: { learnerId: "lifecycle", sourceRef: "exam1", period: "2026-12" } };
  store.upsert(officer, { id: "reg1", ...register });
  const regDup = store.upsert(officer, { id: "reg2", ...register });
  assert.equal(regDup.idempotent, true); assert.equal(regDup.record.id, "reg1");
  const inspection = { type: "inspection", status: "prepared", payload: { kind: "inspection", period: "2026-12", basis: "Kế hoạch kiểm tra" } };
  store.upsert(officer, { id: "ins1", ...inspection });
  const insDup=store.upsert(officer, { id: "ins2", ...inspection }); assert.equal(insDup.idempotent,true); assert.equal(insDup.record.id,"ins1");
  const prompt = { type: "interactive", status: "question",
    payload: { kind: "prompt", sessionId: "s1", phase: "pre", questionId: "q1", opensAt: "2026-12-25T01:30:00Z", closesAt: "2026-12-25T02:30:00Z" } };
  const storedPrompt = store.upsert(officer, { id: "prompt1", ...prompt }).record;
  assert.equal(storedPrompt.payload.planId, undefined, "interactive prompt không cần/lưu planId");
  assert.throws(() => store.upsert(officer, { id: "prompt2", ...prompt }), /không phát trùng/);
  // attendance guard + idempotent answer
  const absent = { ...learner, id: "learner2" };
  store.context.participants!.push({ sessionId: "s1", userId: "learner2", attendanceStatus: "absent" });
  assert.throws(() => store.answerInteractive(absent as any, "prompt1", 0), /vắng/);
  const first = store.answerInteractive(learner as any, "prompt1", 0);
  const retry = store.answerInteractive(learner as any, "prompt1", 1);
  assert.equal(first.correct, true); assert.equal(retry.idempotent, true); assert.equal(retry.correct, true);
  const agg = interactivePhaseAggregate([...store.records.values()], "s1");
  assert.equal(agg.phases[0].answers, 1); assert.equal(agg.phases[0].correctRate, 100);
});

check("đánh giá không cần thang điểm, phải có kết luận + minh chứng", () => {
  const store = new MemoryQualityStore();
  const saved = store.upsert(officer, { id: "ass1", type: "assessment", learnerId: "lifecycle",
    payload: { learnerId: "lifecycle", period: "2026-12", result: "Có tiến bộ sau bồi dưỡng theo minh chứng đã ghi", evidence: "5/10 lên 8/10" } }).record;
  assert.equal(saved.payload.mission, undefined);
  assert.equal(saved.payload.learnerName, "Phase01 Lifecycle Learner");
});

console.log(`R10 quality checks passed: ${passed}/${passed}.`);
