import assert from "node:assert/strict";
import { normalizeOfficialSubmitResponse } from "../src/utils/officialExamSubmit";
type SubmitExamPayload = { action: "submit"; bankId: string; userId: string; username: string; userName: string; userUnit: string; correct: number; wrong: number; skip: number; total: number; spentSec: number; device: string; userAgent: string; answers: never[]; extra: Record<string, unknown> };

const request: SubmitExamPayload = {
  action: "submit", bankId: "KimtranhnthcChnhtr6thng2", userId: "u1", username: "u1",
  userName: "Người kiểm thử", userUnit: "Ban CHQS xã Yên Thế", correct: 30, wrong: 10,
  skip: 0, total: 40, spentSec: 120, device: "desktop", userAgent: "test", answers: [], extra: {}
};

assert.equal(normalizeOfficialSubmitResponse({ ok: true, attemptId: "a1", correct: 30, wrong: 10, skip: 0, total: 40, ts: "2026-12-23T00:00:00Z", pct: 75 }, request).attemptId, "a1");
assert.equal(normalizeOfficialSubmitResponse({ success: true, id: "a2", correct: 30, total: 40, percentAvg: 75 }, request).pct, 75);
// Bỏ trống một phần / toàn bộ: điểm chỉ từ số câu máy chủ chấm.
assert.equal(normalizeOfficialSubmitResponse({ ok: true, attemptId: "a3", correct: 1, wrong: 1, skip: 2, total: 4 }, request).pct, 25);
assert.equal(normalizeOfficialSubmitResponse({ ok: true, attemptId: "a4", correct: 0, wrong: 0, skip: 4, total: 4 }, request).pct, 0);
// Thiếu mã lượt/số câu máy chủ: không tự tạo attemptId hay điểm thiết bị.
assert.throws(() => normalizeOfficialSubmitResponse({ ok: true, correct: 4, total: 4 }, request), /chưa xác nhận mã lượt/);
assert.throws(() => normalizeOfficialSubmitResponse({ ok: true, attemptId: "a5" }, request), /chưa xác nhận mã lượt/);
assert.throws(() => normalizeOfficialSubmitResponse({ ok: false, error: "unknown_action" }, request), /chưa có action nộp bài/);
assert.throws(() => normalizeOfficialSubmitResponse({ ok: false, error: "bank_ended" }, request), /đã kết thúc/);
assert.throws(() => normalizeOfficialSubmitResponse({}, request), /không xác nhận/);
console.log("official-exam-submit: 9/9 PASS");
