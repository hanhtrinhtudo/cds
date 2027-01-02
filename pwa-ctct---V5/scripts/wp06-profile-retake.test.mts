import assert from "node:assert";
import { buildLearnerProfile, reconcileLearnerProfile } from "../src/utils/learnerProfile.ts";
import { legacyResultsToAttempts, mergeExamHistory } from "../src/utils/examHistoryRestore.ts";
import { remediationEvidenceFor } from "../src/utils/educationQualityRecords.ts";
let n = 0; const ok = (c: any, m: string) => { assert.ok(c, m); n++; };

// Ca live HEAD effb78b: gốc 0/10 17:42 + kiểm tra lại 10/10 17:55.
const BASE = "attempt_8f7fca18-45d3-4843-a2e2-1429093e17ae";
const RETAKE = "attempt_646a015b-257b-4c8d-aa40-1cc97315bd29";
const payload = {
  // items = dòng tổng hợp kỳ của backend Kiểm tra (percentAvg 50 -> 5/10),
  // không phải lượt làm bài; attempts = lượt thật.
  items: [{ userId: "u1", bankTitle: "TEST WP06 Kiem tra synthetic", percentAvg: 50, pct: 50, score10: 5, attemptsUsed: 2, attemptsTotal: 2, ts: "2026-12-29T17:55:00+07:00" }],
  attempts: [
    { attemptId: BASE, bankId: "TEST-WP06", userId: "u1", score: 0, correct: 0, wrong: 5, skip: 0, total: 5, kind: "original", ts: "2026-12-29T17:42:00+07:00", bankTitle: "TEST WP06 Kiem tra synthetic" },
    { attemptId: RETAKE, bankId: "TEST-WP06", userId: "u1", score: 10, correct: 5, wrong: 0, skip: 0, total: 5, kind: "retake", baselineAttemptId: BASE, ts: "2026-12-29T17:55:00+07:00", bankTitle: "TEST WP06 Kiem tra synthetic" },
  ],
};
const attempts = legacyResultsToAttempts(payload, "official", "u1");
ok(attempts.length === 2, "chỉ 2 lượt thật từ attempts");

// Cùng lượt từ Auth mang id khác nhưng attemptId trùng: khử trùng identity,
// bổ sung liên kết kiểm tra lại, không ghi đè điểm.
const authTwin: any = { id: "auth-row-2", attemptId: RETAKE, examId: "TEST-WP06", userId: "u1", score: 10, status: "submitted", assessmentType: "official", gradedByBackend: true, totalQuestions: 5, correctCount: 5, submittedAt: "2026-12-29T17:55:00+07:00", answers: {} };
const merged = mergeExamHistory(attempts, [authTwin]);
ok(merged.length === 2, "khử trùng theo attemptId dù id khác");
ok((merged.find(a => a.id === RETAKE) as any)?.kind === "retake", "giữ loại kiểm tra lại");

const exams = [{ id: "TEST-WP06", bankId: "TEST-WP06", title: "TEST WP06 Kiem tra synthetic", assessmentType: "official", topicIds: ["t1"] }];
const profile = buildLearnerProfile({
  userId: "u1", exams, examAttempts: merged,
  // Hồ sơ nhận cả dòng tổng hợp qua remoteResults: phải bị loại.
  remoteResults: [...payload.items.map((r: any) => ({ ...r, apiSource: "official" })),
    ...payload.attempts.map((r: any) => ({ ...r, apiSource: "official", submittedAt: r.ts }))],
  qualityRecords: [{ id: "plan1", type: "remediation", learnerId: "u1", status: "retest",
    payload: { learnerId: "u1", topicId: "t1", topicTitle: "Chuyên đề", status: "retest", sourceAttemptId: BASE, baselineAttemptId: BASE, baselineScore: 0 } }],
} as any);
ok(profile.officialResults.length === 2, `Hồ sơ đúng 2 lượt (thấy ${profile.officialResults.length})`);
ok(!profile.officialResults.some(e => e.score === 5), "không còn lượt ma 5/10");
const avg = profile.officialResults.reduce((s, e) => s + (e.score || 0), 0) / profile.officialResults.length;
ok(avg === 5 && profile.officialResults.length === 2, "TB 5 từ đúng 2 lượt 0+10");
const retakeEntry = profile.officialResults.find(e => e.id === RETAKE);
ok(retakeEntry?.typeLabel === "Kiểm tra lại" && retakeEntry?.isRetest === true, "nhãn kiểm tra lại, không phải chính thức");
ok(profile.officialResults.find(e => e.id === BASE)?.typeLabel === "Kiểm tra chính thức", "lượt gốc nhãn chính thức");
ok(profile.remediation[0]?.status === "completed" && profile.remediation[0]?.statusLabel === "Đã hoàn thành",
  "Nhiệm vụ bồi dưỡng hoàn thành sau kiểm tra lại đạt, không treo Chờ kiểm tra lại");
ok(profile.retests.length === 1 && profile.retests[0].score === 10 && profile.retests[0].baselineScore === 0,
  "đối chiếu kiểm tra lại 10 với gốc 0");

// Chất lượng: đối chiếu trước/sau khi Nhiệm vụ bồi dưỡng chưa có reviewAssignmentId
// (kiểm tra lại cấp phép qua backend Kiểm tra, chỉ baselineAttemptId).
const ev = remediationEvidenceFor({ learnerId: "u1", topics: [{ id: "t1", title: "Chuyên đề" }], progress: [],
  examAttempts: merged, exams, topicId: "t1", sourceAttemptId: BASE });
ok(ev.afterScore === 10 && ev.retestAttemptId === RETAKE && ev.delta === 10,
  "Chất lượng thấy sau bồi dưỡng 10/10 liên kết baseline");
// Kiểm tra lại chưa đạt thì Nhiệm vụ bồi dưỡng chưa hoàn thành.
const failed = buildLearnerProfile({ userId: "u1", exams,
  examAttempts: merged.map(a => a.id === RETAKE ? { ...a, score: 4 } : a),
  qualityRecords: [{ id: "plan1", type: "remediation", learnerId: "u1", status: "retest",
    payload: { learnerId: "u1", topicId: "t1", status: "retest", sourceAttemptId: BASE } }] } as any);
ok(failed.remediation[0]?.status === "retest", "kiểm tra lại chưa đạt vẫn Chờ kiểm tra lại");
// Live a266972: endpoint tổng hợp có lịch sử chi tiết nhưng summary cũ nói
// chưa có và unavailable còn ghi nguồn đã tải. Reconcile phải tính lại từ
// chính attempts, không biến aggregate 50%/2 lượt thành lượt ma.
const staleServerProfile: any = {
  ...profile,
  officialResults: profile.officialResults,
  mockResults: [],
  practiceHistory: [],
  partial: true,
  unavailable: ["hồ sơ máy chủ", "kết quả kiểm tra", "nhiệm vụ học tập"],
  summary: { ...profile.summary, officialCount: 0, officialPassed: 0, officialAverage: null, latestOfficial: null },
};
const reconciled = reconcileLearnerProfile(staleServerProfile, {
  userId: "u1", exams, examAttempts: merged,
  remoteResults: payload.items.map((r: any) => ({ ...r, apiSource: "official" })),
} as any);
ok(reconciled.officialResults.length === 2 && reconciled.summary.officialCount === 2,
  "a266972 summary dùng cùng 2 attempts chi tiết");
ok(reconciled.summary.officialAverage === 5 && reconciled.summary.latestOfficial?.score === 10,
  "a266972 tóm tắt 50% từ 0+10, gần nhất 10/10");
ok(!reconciled.unavailable.includes("hồ sơ máy chủ") && !reconciled.unavailable.includes("kết quả kiểm tra"),
  "a266972 banner không còn ghi nguồn đã có chi tiết");
ok(reconciled.unavailable.includes("nhiệm vụ học tập") && reconciled.partial,
  "a266972 nguồn thật chưa tải vẫn được báo đúng tên");
console.log(`wp06-profile-retake: ${n} checks PASS`);
