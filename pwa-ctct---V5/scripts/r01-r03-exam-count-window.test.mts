// R01/R03: số câu thi thử/kiểm tra + cửa sổ không giới hạn.
// - normalizeMockBanks không mặc định 50 khi backend không trả số câu;
// - số câu thực tế/cấu hình/theo diện nhất quán, lệch/0/chưa xác định
//   thì khóa mở và hiển thị trung thực;
// - mốc không giới hạn/không hợp lệ/sentinel hiển thị "Không giới hạn",
//   không bao giờ hiện năm tối đa của JS.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };
const eq = (a: unknown, b: unknown, msg: string) => { assert.equal(a, b, msg); n++; };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const {
  resolveExamQuestionCount, examWindowLabel, examWindowRangeLabel,
  normalizeExamWindowValue, UNLIMITED_WINDOW_LABEL,
} = await import("../src/utils/examMeta.ts");
const { formatViDateTime, formatViDate } = await import("../src/utils/display.ts");
const { normalizeMockBanks, normalizeExamBankRow, bankToExam } =
  await import("../src/services/examService.ts");
const { examAvailability } = await import("../src/utils/assessment.ts");

// ---- R01: thi thử 5 câu thật, backend trả questionCount=5 ----
{
  const banks = normalizeMockBanks(
    { banks: [{ id: "file-5", title: "Đề thi thử DQTV", type: "gsheet", questionCount: 5, totalOverride: 5 }] },
    { key: "DQTV", label: "Dân quân tự vệ", folderId: "folder-dqtv" });
  eq(banks[0].questionCount, 5, "mock bank keeps backend actual count 5");
  eq(resolveExamQuestionCount(banks[0]).count, 5, "mock card resolves 5, not 50");
  eq(resolveExamQuestionCount(banks[0]).label, "5 câu", "mock card label 5 câu");
  eq(bankToExam(banks[0]).questionCount, 5, "bankToExam questionCount 5");
}
// ---- R01: backend cũ không trả số câu -> chưa xác định, khóa mở ----
{
  const banks = normalizeMockBanks(
    { banks: [{ id: "file-x", title: "Đề thi thử", type: "gsheet" }] },
    { key: "LLTT", label: "Lực lượng thường trực", folderId: "folder-lltt" });
  eq(banks[0].questionCount, null, "missing count stays null, never 50");
  const resolved = resolveExamQuestionCount(banks[0]);
  eq(resolved.valid, false, "unknown count blocks opening");
  eq(resolved.label, "Chưa xác định số câu", "unknown count label is honest");
  ok(resolved.blockReason, "unknown count has block reason");
  eq(bankToExam(banks[0]).questionCount, 0, "unknown count sentinel 0, not 50");
}
// ---- R01: 0 / lệch cấu hình / cấu hình không hợp lệ ----
{
  eq(resolveExamQuestionCount({ questionCount: 0, totalOverride: 0 }).valid, false,
    "0-question exam blocked");
  const mismatch = resolveExamQuestionCount({ questionCount: 5, totalOverride: 50 });
  eq(mismatch.valid, false, "actual 5 vs configured 50 blocked");
  ok(mismatch.blockReason?.includes("5 câu") && mismatch.blockReason?.includes("50 câu"),
    "mismatch reason names both counts");
  eq(resolveExamQuestionCount({ questionCount: 5, totalOverride: 0 }).valid, false,
    "configured 0 blocked");
  eq(resolveExamQuestionCount({ questionCount: 5.5 }).valid, false,
    "fractional count blocked");
  eq(resolveExamQuestionCount({ questionCount: null, totalOverride: null }).label,
    "Chưa xác định số câu", "both missing = unknown");
  eq(resolveExamQuestionCount({ questionCount: 5, questionCountValid: false }).valid, false,
    "backend invalid flag blocks");
}
// ---- R01: theo diện + pool assessment ----
{
  const bank = { questionCount: null, totalOverride: null, targets: [
    { key: "SQ", label: "Sĩ quan", questionCount: 10 },
    { key: "QNCN", label: "QNCN", questionCount: 5 },
  ] };
  eq(resolveExamQuestionCount(bank).valid, false, "differing target counts need target choice");
  eq(resolveExamQuestionCount(bank, "SQ").count, 10, "SQ target count");
  eq(resolveExamQuestionCount(bank, "QNCN").count, 5, "QNCN target count");
  eq(resolveExamQuestionCount(bank, "DQTV").valid, false, "unknown target blocked");
  // Assessment: cấu hình 5, pool 8 -> cấp 5; pool 3 -> khóa.
  eq(resolveExamQuestionCount({ questionCount: 5, eligibleQuestionCount: 8 }).count, 5,
    "assessment pool larger than configured is valid");
  eq(resolveExamQuestionCount({ questionCount: 5, eligibleQuestionCount: 3 }).valid, false,
    "assessment pool smaller than configured blocked");
  eq(resolveExamQuestionCount({ questionCount: 0, eligibleQuestionCount: 8 }).valid, false,
    "assessment configured 0 blocked");
}
// ---- R01: official bank row normalization keeps mismatch visible ----
{
  const row = normalizeExamBankRow({
    bankId: "KT1", title: "Kiểm tra", folderId: "", mode: "exam", status: "open",
    statusLabel: "ĐANG DIỄN RA", startAt: "", endAt: "", startAtLocal: "", endAtLocal: "",
    durationSec: 1800, totalOverride: 50, questionCount: 5,
    targets: [{ key: "", label: "Cán bộ, QNCN", questionCount: 5 }],
    apiSource: "official",
  } as any, "official");
  eq(row.questionCount, 5, "official actual count preserved");
  eq(row.totalOverride, 50, "official configured count preserved");
  eq(resolveExamQuestionCount(row).valid, false, "official mismatch blocked");
  eq(row.endAtLocal, UNLIMITED_WINDOW_LABEL, "official unlimited end label");
}

// ---- R03: cửa sổ không giới hạn / không hợp lệ / sentinel ----
{
  const sentinel = new Date(8640000000000000).toISOString();
  for (const value of ["", null, undefined, "không phải ngày", "31/02/2026", sentinel,
    "1970-01-01T00:00:00.000Z", "+275760-09-13T00:00:00.000Z"]) {
    eq(examWindowLabel(value), UNLIMITED_WINDOW_LABEL,
      `window label unlimited for ${String(value)}`);
    eq(normalizeExamWindowValue(value), "", `window value normalized empty for ${String(value)}`);
    ok(!formatViDateTime(value as any, UNLIMITED_WINDOW_LABEL).includes("275760"),
      `formatViDateTime never renders sentinel year for ${String(value)}`);
  }
  eq(formatViDateTime(sentinel, UNLIMITED_WINDOW_LABEL), UNLIMITED_WINDOW_LABEL,
    "display fallback for sentinel");
  eq(formatViDate(sentinel), "", "formatViDate empty for sentinel");
  const range = examWindowRangeLabel({ startDate: "", endDate: sentinel });
  eq(range, "Không giới hạn — Không giới hạn", "range label unlimited both ends");
  ok(!range.includes("275760") && !range.includes("1970"), "range has no sentinel years");
  const real = examWindowRangeLabel({
    startDate: "2026-12-01T01:00:00.000Z", endDate: "2026-12-31T16:59:00.000Z",
  });
  eq(real, "08:00 01/12/2026 — 23:59 31/12/2026", "real window formatted Asia/Ho_Chi_Minh");
  eq(examWindowLabel("", "08:00 01/12/2026"), "08:00 01/12/2026",
    "backend local label parsed and kept");
  // Availability: sentinel end does not close/open by year; bank status rules.
  eq(examAvailability({ bankStatus: "open", lifecycleStatus: "published",
    startDate: "1970-01-01T00:00:00.000Z", endDate: sentinel }).status, "active",
    "sentinel window treated as unlimited in availability");
  const exam = bankToExam(normalizeMockBanks(
    { banks: [{ id: "f", title: "Thi thử", questionCount: 5 }] },
    { key: "DQTV", label: "Dân quân tự vệ", folderId: "fd" })[0]);
  eq(exam.startDate, "", "bankToExam start unlimited empty");
  eq(exam.endDate, "", "bankToExam end unlimited empty");
  eq(exam.endAtLocal, UNLIMITED_WINDOW_LABEL, "bankToExam end label unlimited");
}

// ---- R03/R01: grep toàn repo (src + backend + server) ----
{
  const roots = ["src", "docs/apps-script", "netlify"];
  const files: string[] = ["server.ts"];
  const walk = (dir: string) => {
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const rel = join(dir, name);
      const abs = new URL(`../${rel}`, import.meta.url);
      if (statSync(abs).isDirectory()) walk(rel);
      else if (/\.(ts|tsx|gs)$/.test(name)) files.push(rel);
    }
  };
  roots.forEach(walk);
  for (const file of files) {
    const text = read(file);
    ok(!text.includes("8640000000000000"), `${file} has no max-date sentinel literal`);
    ok(!text.includes("275760"), `${file} never renders sentinel year`);
  }
  const examService = read("src/services/examService.ts");
  ok(!/questionCount[^;\n]*:\s*50\b/.test(examService) && !examService.includes(": 50;"),
    "examService has no default 50 question count");
  const officialExam = read("src/components/OfficialExam.tsx");
  ok(!officialExam.includes("8640000000000000"), "OfficialExam has no sentinel endDate");
  ok(officialExam.includes("countResolution.valid"),
    "OfficialExam gates start on question-count validity");
  const thiThu = read("docs/apps-script/THI_THU_APPS_SCRIPT.gs");
  ok(thiThu.includes("countBankQuestions_") && thiThu.includes("questionCount: counted.count"),
    "Thi thử listBanks counts actual bank questions");
  const kiemTra = read("docs/apps-script/KIEM_TRA_APPS_SCRIPT.gs");
  ok(kiemTra.includes("resolveBankQuestionCount_") &&
    !kiemTra.includes("sheet.questionCount\n      ? Number(sheet.questionCount)"),
    "Kiểm tra listBanks recounts instead of trusting stored questionCount");
}

console.log(`r01-r03-exam-count-window: ${n} checks PASS`);
