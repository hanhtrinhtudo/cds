// R01/R03: một định nghĩa duy nhất cho số câu của kỳ và cửa sổ thời gian.
//
// Số câu: backend listBanks trả questionCount = số câu thực tế sẽ cấp
// (đếm từ ngân hàng, theo diện nếu có) và totalOverride = số câu cấu hình
// (nếu kỳ có cấu hình riêng). Hai số cùng tồn tại mà lệch nhau, bằng 0,
// hoặc chưa xác định được đều là kỳ KHÔNG mở được — giao diện hiển thị
// trung thực trạng thái đó, tuyệt đối không mặc định 50 câu như trước
// (thẻ thi thử từng hiện "50 câu" cho đề thật 5 câu).
//
// Thời gian: kỳ không ghi mốc mở/đóng, mốc không hợp lệ, hoặc mốc sentinel
// cũ (epoch 0 / ngày tối đa của JS, năm năm tối đa JS) đều hiển thị
// "Không giới hạn" — không bao giờ hiện năm năm tối đa JS hay 1970.
import { formatViDateTime, parseDisplayDateTime } from "./display";

export const UNLIMITED_WINDOW_LABEL = "Không giới hạn";
export const UNKNOWN_QUESTION_COUNT_LABEL = "Chưa xác định số câu";
export const INVALID_QUESTION_COUNT_LABEL = "Số câu chưa hợp lệ";

const MAX_QUESTION_COUNT = 1000;
const MAX_WINDOW_YEAR = 2100;

/** Số câu nguyên hợp lệ (1..1000); còn lại (rỗng/0/âm/thập phân/chữ) -> null. */
export const validQuestionCount = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_QUESTION_COUNT ? n : null;
};

export interface ExamQuestionCountResolution {
  /** Số câu sẽ cấp/chấm; null khi chưa xác định hoặc không hợp lệ. */
  count: number | null;
  valid: boolean;
  /** Nhãn hiển thị trên thẻ: "5 câu" / "Chưa xác định số câu" / ... */
  label: string;
  /** Lý do khóa mở kỳ; null khi hợp lệ. */
  blockReason: string | null;
}

interface QuestionCountSource {
  questionCount?: unknown;
  totalOverride?: unknown;
  configuredQuestionCount?: unknown;
  actualQuestionCount?: unknown;
  /** Số câu đủ điều kiện trong ngân hàng (pool); kỳ cấp đúng số cấu hình
   *  khi pool >= cấu hình, pool lớn hơn cấu hình không phải lệch. */
  eligibleQuestionCount?: unknown;
  targets?: Array<{ key?: unknown; questionCount?: unknown } | string> | null;
  questionCountValid?: unknown;
}

const blocked = (label: string, reason: string): ExamQuestionCountResolution =>
  ({ count: null, valid: false, label, blockReason: reason });

/**
 * Phân giải số câu của một kỳ (theo diện đã chọn nếu kỳ chia diện).
 * - Có diện + đã chọn diện: số câu của diện đó là số thực tế sẽ cấp;
 *   cấu hình totalOverride (nếu có) phải khớp đúng số đó.
 * - Chưa chọn diện mà các diện khác số câu: chưa xác định cho tới khi
 *   chọn diện (không lấy tổng/một diện bất kỳ làm số của kỳ).
 * - questionCount (thực tế) và totalOverride (cấu hình) cùng có mà lệch:
 *   không hợp lệ, khóa mở — không tự chọn một trong hai để hiển thị/chấm.
 * - Thiếu hẳn hoặc bằng 0: chưa xác định/không hợp lệ, khóa mở.
 */
export const resolveExamQuestionCount = (
  source: QuestionCountSource | null | undefined,
  targetKey?: string,
): ExamQuestionCountResolution => {
  const exam = source || {};
  if (exam.questionCountValid === false) {
    return blocked(INVALID_QUESTION_COUNT_LABEL,
      "Số câu của kỳ chưa hợp lệ (ngân hàng trống hoặc không khớp cấu hình). Kỳ chưa mở được; cán bộ quản lý cần kiểm tra lại ngân hàng/cấu hình số câu.");
  }
  const eligiblePresent = exam.eligibleQuestionCount !== null
    && exam.eligibleQuestionCount !== undefined && exam.eligibleQuestionCount !== "";
  const eligible = validQuestionCount(exam.eligibleQuestionCount);
  // Kỳ assessment: questionCount là số cấu hình, eligible là pool thực tế.
  const configuredRaw = exam.totalOverride ?? exam.configuredQuestionCount
    ?? (eligiblePresent ? exam.questionCount : undefined);
  const configuredPresent = configuredRaw !== null && configuredRaw !== undefined && configuredRaw !== "";
  const configured = validQuestionCount(configuredRaw);
  if (configuredPresent && configured === null) {
    return blocked(INVALID_QUESTION_COUNT_LABEL,
      "Số câu cấu hình của kỳ không hợp lệ. Kỳ chưa mở được; cán bộ quản lý cần kiểm tra lại cấu hình số câu.");
  }

  const targets = (Array.isArray(exam.targets) ? exam.targets : [])
    .filter((t): t is { key?: unknown; questionCount?: unknown } => Boolean(t) && typeof t === "object");
  let actualRaw: unknown = exam.actualQuestionCount ?? exam.questionCount;
  if (targets.length) {
    const wanted = String(targetKey || "").trim().toUpperCase();
    const chosen = wanted
      ? targets.find(t => String(t.key || "").trim().toUpperCase() === wanted)
      : undefined;
    if (chosen) {
      actualRaw = chosen.questionCount;
    } else if (wanted) {
      return blocked(UNKNOWN_QUESTION_COUNT_LABEL,
        "Chưa xác định được số câu của diện đã chọn. Kỳ chưa mở được; đồng chí tải lại danh sách hoặc báo cán bộ quản lý.");
    } else {
      const perTarget = targets.map(t => validQuestionCount(t.questionCount));
      if (perTarget.some(c => c === null)) {
        return blocked(UNKNOWN_QUESTION_COUNT_LABEL,
          "Chưa xác định được số câu của kỳ theo diện đối tượng. Kỳ chưa mở được; đồng chí chọn đúng diện hoặc báo cán bộ quản lý kiểm tra ngân hàng.");
      }
      const distinct = [...new Set(perTarget as number[])];
      if (distinct.length > 1 && configured === null) {
        return blocked(UNKNOWN_QUESTION_COUNT_LABEL,
          "Số câu khác nhau theo diện đối tượng; đồng chí chọn đúng diện để xem số câu và bắt đầu.");
      }
      actualRaw = distinct.length === 1 ? distinct[0] : configured;
    }
  }

  if (eligiblePresent && !targets.length) {
    if (eligible === null || configured === null || eligible < configured) {
      return blocked(INVALID_QUESTION_COUNT_LABEL,
        "Ngân hàng câu hỏi đã công bố chưa đủ số câu cấu hình của kỳ. Kỳ chưa mở/phát hành được; cán bộ quản lý cần bổ sung câu hỏi hoặc chỉnh cấu hình.");
    }
    const deliverableRaw = exam.actualQuestionCount;
    if (deliverableRaw !== null && deliverableRaw !== undefined && deliverableRaw !== ""
      && validQuestionCount(deliverableRaw) !== configured) {
      return blocked(INVALID_QUESTION_COUNT_LABEL,
        "Số câu thực tế sẽ cấp không khớp cấu hình kỳ. Kỳ chưa mở được; cán bộ quản lý cần đối chiếu lại trước khi mở.");
    }
    return { count: configured, valid: true, label: `${configured} câu`, blockReason: null };
  }
  const actualPresent = actualRaw !== null && actualRaw !== undefined && actualRaw !== "";
  const actual = validQuestionCount(actualRaw);
  if (actualPresent && actual === null) {
    return blocked(INVALID_QUESTION_COUNT_LABEL,
      "Ngân hàng của kỳ chưa có câu hỏi hợp lệ. Kỳ chưa mở được; cán bộ quản lý cần kiểm tra lại ngân hàng câu hỏi.");
  }
  if (actual !== null && configured !== null && actual !== configured) {
    return blocked(INVALID_QUESTION_COUNT_LABEL,
      `Số câu thực tế của ngân hàng (${actual} câu) không khớp cấu hình kỳ (${configured} câu). Kỳ chưa mở được; cán bộ quản lý cần đối chiếu lại trước khi mở.`);
  }
  const count = actual ?? configured;
  if (count === null) {
    return blocked(UNKNOWN_QUESTION_COUNT_LABEL,
      "Chưa xác định được số câu của kỳ từ máy chủ. Kỳ chưa mở được; đồng chí tải lại danh sách hoặc báo cán bộ quản lý kiểm tra ngân hàng.");
  }
  return { count, valid: true, label: `${count} câu`, blockReason: null };
};

/** Mốc thời gian cửa sổ kỳ hợp lệ; rỗng/không hợp lệ/sentinel -> null. */
export const examWindowTime = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /không giới hạn|khong gioi han/i.test(value)) return null;
  // Nhãn local backend "HH:mm dd/MM/yyyy" là giờ tường Việt Nam; Date.parse
  // sẽ đọc ngược tháng/ngày kiểu Mỹ nên phải tách riêng trước.
  if (typeof value === "string") {
    const m = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) {
      const [, hh, mi, ss = "0", dd, mm, yyyy] = m;
      const utc = Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss));
      const check = new Date(utc);
      const valid = check.getUTCFullYear() === Number(yyyy) && check.getUTCMonth() === Number(mm) - 1
        && check.getUTCDate() === Number(dd) && check.getUTCHours() === Number(hh)
        && check.getUTCMinutes() === Number(mi);
      return valid && Number(yyyy) <= MAX_WINDOW_YEAR ? utc - 7 * 60 * 60 * 1000 : null;
    }
  }
  const t = parseDisplayDateTime(value as any);
  if (t === null || t <= 0) return null;
  if (new Date(t).getUTCFullYear() > MAX_WINDOW_YEAR) return null;
  return t;
};

/** Chuẩn hóa mốc cửa sổ về ISO; không giới hạn/không hợp lệ -> "". */
export const normalizeExamWindowValue = (value: unknown): string => {
  const t = examWindowTime(value);
  return t === null ? "" : new Date(t).toISOString();
};

/**
 * Nhãn một đầu cửa sổ kỳ: mốc hợp lệ -> "HH:mm dd/MM/yyyy" (Asia/Ho_Chi_Minh),
 * còn lại (không ghi/không hợp lệ/sentinel năm năm tối đa JS) -> "Không giới hạn".
 * Nhãn local backend gửi kèm chỉ dùng khi đọc được thành mốc hợp lệ.
 */
export const examWindowLabel = (value: unknown, localLabel?: unknown): string => {
  const t = examWindowTime(value) ?? examWindowTime(localLabel);
  return t === null ? UNLIMITED_WINDOW_LABEL : formatViDateTime(new Date(t).toISOString(), UNLIMITED_WINDOW_LABEL);
};

/** Nhãn cửa sổ đầy đủ "mở — đóng" cho thẻ kỳ/admin. */
export const examWindowRangeLabel = (exam: {
  startDate?: unknown; endDate?: unknown; startAt?: unknown; endAt?: unknown;
  startAtLocal?: unknown; endAtLocal?: unknown;
} | null | undefined): string => {
  const e = exam || {};
  const start = examWindowLabel(e.startDate ?? e.startAt, e.startAtLocal);
  const end = examWindowLabel(e.endDate ?? e.endAt, e.endAtLocal);
  if (start === UNLIMITED_WINDOW_LABEL && end === UNLIMITED_WINDOW_LABEL) return UNLIMITED_WINDOW_LABEL;
  return `${start} — ${end}`;
};
