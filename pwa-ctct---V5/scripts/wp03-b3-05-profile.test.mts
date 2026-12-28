import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToString } from "react-dom/server";
import ProfileOfficialHistory from "../src/components/admin/force/ProfileOfficialHistory.tsx";
import { buildLearnerProfile } from "../src/utils/learnerProfile.ts";

// BUG-B3-05 integrated flow: Admin (đang đăng nhập) mở Người học -> Hồ sơ
// của học viên B. Nguồn examAttempts là nguồn chung của Kiểm tra/Chất
// lượng/Báo cáo, gồm cả lượt của A, Admin, thi thử, ôn tập và lượt không
// rõ chủ; hồ sơ B chỉ được thấy đúng 2 lượt chính thức của B.
const admin = { id: "admin1", fullName: "Admin TEST", role: "admin" } as any;
const learnerA = { id: "A", fullName: "TEST-WP03-B3-my4nhabb A", role: "member" } as any;
const learnerB = { id: "B", fullName: "TEST-WP03-B3-my4nhabb B", role: "member" } as any;
const exams = [
  { id: "e1", bankId: "bank-e1", title: "Kỳ kiểm tra chính thức TEST", assessmentType: "official", topicIds: [] },
  { id: "e2", title: "Kỳ kiểm tra lại TEST", assessmentType: "official", topicIds: [] },
  { id: "e3", title: "Thi thử TEST", assessmentType: "mock", topicIds: [] }
] as any[];
const at = (row: any) => ({ status: "graded", gradedByBackend: true, answers: {}, ...row });
const attempts = [
  at({ id: "attempt-a", ResultID: "result-a", examId: "e1", userId: "A", assessmentType: "official", score: 5, submittedAt: "2026-12-26T08:00:00+07:00" }),
  at({ id: "attempt-b", ResultID: "result-b", examId: "e1", userId: "B", assessmentType: "official", score: 0, submittedAt: "2026-12-26T08:05:00+07:00" }),
  at({ id: "retest-b", ResultID: "result-retest-b", examId: "e2", userId: "B", assessmentType: "official", score: 10, submittedAt: "2026-12-26T09:00:00+07:00", remediationAssignmentId: "remB", baselineAttemptId: "result-b" }),
  // Trùng alias của lượt kiểm tra lại không nhân đôi lịch sử.
  at({ id: "retest-b-copy", ResultID: "result-retest-b", examId: "e2", userId: "B", assessmentType: "official", score: 10, submittedAt: "2026-12-26T09:00:00+07:00", remediationAssignmentId: "remB", baselineAttemptId: "result-b" }),
  at({ id: "admin-attempt", examId: "e1", userId: "admin1", assessmentType: "official", score: 9, submittedAt: "2026-12-26T08:10:00+07:00" }),
  at({ id: "mock-b", examId: "e3", userId: "B", assessmentType: "mock", score: 10, submittedAt: "2026-12-26T08:20:00+07:00" }),
  at({ id: "practice-b", examId: "e1", userId: "B", assessmentType: "practice", score: 10, submittedAt: "2026-12-26T08:30:00+07:00" }),
  at({ id: "ownerless", examId: "e1", assessmentType: "official", score: 10, submittedAt: "2026-12-26T08:40:00+07:00" }),
  at({ id: "pending-b", examId: "e1", userId: "B", assessmentType: "official", score: 10, gradedByBackend: false, submittedAt: "2026-12-26T08:50:00+07:00" })
] as any[];

const render = (props: any) => renderToString(React.createElement(ProfileOfficialHistory, props));
const success = { status: "success", data: attempts, error: "", updatedAt: "2026-12-27T07:54:00+07:00" } as any;

// Mở hồ sơ B (lần đầu và mở lại sau tải trang: cùng props nguồn chung).
for (let open = 0; open < 2; open++) {
  const html = render({ user: learnerB, exams, examAttempts: attempts, loadState: success, canView: true });
  assert.match(html, /Lịch sử kiểm tra chính thức/);
  assert.match(html, /Lượt gốc/);
  assert.match(html, /Lượt kiểm tra lại/);
  assert.match(html, /(^|>)0\/10/);
  assert.match(html, /Chưa đạt/);
  assert.match(html, />10\/10/);
  assert.match(html, /Giỏi/);
  assert.match(html, /Điểm trung bình/);
  assert.match(html, />5\/10/);
  assert.match(html, /Tỷ lệ đạt/);
  assert.match(html, />50%/);
  assert.match(html, /Chênh lệch \+10(?![,\d])/);
  assert.match(html, /Kết quả gốc giữ nguyên/);
  assert.equal((html.match(/<article/g) || []).length, 2, "đúng 2 lượt, không trùng alias");
  assert.doesNotMatch(html, /9\/10|Thi thử TEST/, "không lẫn Admin/thi thử");
}
const profileB = buildLearnerProfile({ userId: "B", exams, examAttempts: attempts });
assert.deepEqual(
  [profileB.summary.officialCount, profileB.summary.officialAverage, profileB.summary.officialPassRate, profileB.retests[0]?.delta],
  [2, 5, 50, 10]);
assert.deepEqual(profileB.officialResults.map(e => e.score).sort((a, b) => Number(a) - Number(b)), [0, 10]);
const profileA = buildLearnerProfile({ userId: "A", exams, examAttempts: attempts });
assert.deepEqual([profileA.summary.officialCount, profileA.summary.officialAverage], [1, 5]);
void admin; void learnerA;

// Đang tải / lỗi tải / rỗng thật phân biệt rõ; lỗi không thành 0 lượt.
const loadingHtml = render({ user: learnerB, exams, examAttempts: [], loadState: { status: "loading", data: null, error: "", updatedAt: null } });
assert.match(loadingHtml, /Đang tải lịch sử kiểm tra chính thức/);
assert.doesNotMatch(loadingHtml, /Chưa có lịch sử|Lượt kiểm tra/);
const errorHtml = render({ user: learnerB, exams, examAttempts: [], loadState: { status: "error", data: null, error: "timeout", updatedAt: null }, onRetry: () => undefined });
assert.match(errorHtml, /Chưa tải được lịch sử kiểm tra/);
assert.match(errorHtml, /không đồng nghĩa chưa có lượt kiểm tra/);
assert.match(errorHtml, /Tải lại/);
assert.doesNotMatch(errorHtml, /Chưa có lịch sử kiểm tra chính thức/);
const emptyHtml = render({ user: learnerB, exams, examAttempts: [], loadState: { status: "empty", data: [], error: "", updatedAt: "2026-12-27T07:54:00+07:00" } });
assert.match(emptyHtml, /Chưa có lịch sử kiểm tra chính thức/);
// Tải lại lỗi nhưng đã có dữ liệu: giữ lịch sử cũ, cảnh báo bản cũ.
const staleHtml = render({ user: learnerB, exams, examAttempts: attempts, loadState: { status: "stale", data: attempts, error: "timeout", updatedAt: "2026-12-27T07:00:00+07:00" }, onRetry: () => undefined });
assert.match(staleHtml, /Chưa tải được bản mới nhất/);
assert.match(staleHtml, /Lượt gốc/);
assert.match(staleHtml, /Chênh lệch \+10(?![,\d])/);

// Ngoài phạm vi: không hiển thị bất kỳ kết quả nào.
const forbiddenHtml = render({ user: learnerB, exams, examAttempts: attempts, loadState: success, canView: false });
assert.match(forbiddenHtml, /Không có quyền truy cập/);
assert.doesNotMatch(forbiddenHtml, />0\/10|>10\/10|Lượt gốc/);

// Luồng Admin -> Người học -> Hồ sơ được nối nguồn chung + trạng thái tải,
// học viên ngoài phạm vi quân số hiện tại không mở được hồ sơ.
const src = (p: string) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
assert.match(src("src/App.tsx"), /examAttemptsLoadState=\{sourceStates\.examHistory\}/);
assert.match(src("src/components/admin/AdminCommandShell.tsx"), /examAttemptsLoadState=\{adminProps\.examAttemptsLoadState\}/);
assert.match(src("src/components/admin/force/ForceManagement.tsx"), /scopedSelectedUser/);
assert.match(src("src/components/admin/force/ForceManagement.tsx"), /examAttempts=\{props\.examAttempts \|\| \[\]\}/);
assert.match(src("src/components/admin/force/ElectronicLearningProfileV2.tsx"), /<ProfileOfficialHistory user=\{user\}/);
assert.match(src("src/components/admin/force/ProfileOfficialHistory.tsx"), /buildLearnerProfile\(\{ userId: user\.id, exams, examAttempts \}\)/);

console.log("WP03 B3-05 learner profile official history PASS");
