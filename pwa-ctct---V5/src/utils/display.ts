// Nhãn hiển thị thân thiện cho học viên: không lộ mã kỹ thuật, slug, tên file hay đường dẫn nội bộ.
import { canonicalUnitName } from "./unitCatalog";

export const normalizeSearchText = (value?: unknown): string =>
  String(value || "")
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const TECHNICAL_PATTERN =
  /(public\/data|questions\.json|apps script|netlify|fallback|legacy|kế thừa|bản dựng|static|drive\.google|\.xlsx?\b|\.json\b|cds bank|ngân hàng câu hỏi cds)/i;

export const isTechnicalText = (value?: unknown): boolean =>
  TECHNICAL_PATTERN.test(String(value || ""));

/** Free-text notes/tasks must never expose internal record identifiers. */
export const cleanUserFacingText = (value?: unknown): string => String(value || "")
  .replace(/\b(?:attempt|exam|topic|assignment|record|review|user|learner|operation)[_-][a-z0-9][a-z0-9_-]{5,}\b/gi, "")
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, "")
  .replace(/\b(?:attemptId|examId|topicId|assignmentId|recordId|reviewId|userId|learnerId|operationId)\s*[:=]\s*[^\s,;|)]+/gi, "")
  .replace(/\s*\(\s*\)/g, "")
  .replace(/\s+([,.;:])/g, "$1")
  .replace(/\s{2,}/g, " ")
  .replace(/^[-–—:|\s]+|[-–—:|\s]+$/g, "")
  .trim();

/** Giải thích đáp án: bỏ nội dung kỹ thuật nội bộ, không bịa căn cứ. */
export const cleanExplanation = (value?: unknown): string => {
  const text = String(value || "").trim();
  if (!text || isTechnicalText(text)) return "";
  return text;
};

/** Tài liệu tham khảo: chỉ giữ nhãn văn bản thật, bỏ đường dẫn/tên file/mã kỹ thuật. */
export const cleanReference = (value?: unknown): string => {
  const text = String(value || "").trim();
  if (!text || isTechnicalText(text) || /^https?:\/\//i.test(text)) return "";
  return text;
};

/** Kỳ lưu dạng yyyy-mm trong tên/mô tả phải đọc là tháng mm/yyyy. */
export const formatViMonthInText = (value?: unknown): string =>
  String(value ?? "").replace(/\b(\d{4})-(0[1-9]|1[0-2])\b/g, "tháng $2/$1");

/** Tên kỳ thi/bài kiểm tra: bỏ đuôi file và mã kỹ thuật. */
export const cleanExamTitle = (value?: unknown, fallback = "Kỳ kiểm tra"): string => {
  let text = formatViMonthInText(value)
    .replace(/\.(xlsx?|docx?|pptx?|pdf|json)$/i, "")
    .replace(/\s*\(\d+\s*câu\)\s*$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Tên kỳ synthetic TEST hiển thị tiếng Việt trên Trang chủ, không lộ
  // mã/tiếng Anh kỹ thuật cho người học; dữ liệu gốc không đổi.
  if (/^TEST\b.*\bsynthetic\b/i.test(text)) return "Kiểm tra tổng hợp";
  text = text.replace(/^TEST\s+WP\d+\s+/i, "").replace(/\bsynthetic\b/gi, "").replace(/\s+/g, " ").trim();
  // Bỏ tiền tố lặp do dữ liệu nguồn, vd "Đề thi thử: Đề thi thử: Chính trị".
  const repeatedPrefix = /^(đề thi thử|thi thử|kiểm tra chính thức|kiểm tra)\s*:\s*\1\s*:\s*/i;
  while (repeatedPrefix.test(text)) text = text.replace(repeatedPrefix, "$1: ").trim();
  text = text.replace(/^(đề thi thử|thi thử)\s*:\s*(đề thi thử|thi thử)\s*:\s*/i, "Thi thử: ");
  if (!text || isTechnicalText(text)) return fallback;
  return text;
};

/** Làm sạch nội dung tin: bỏ nhãn [Ảnh], nguồn lặp ở đầu/cuối và khoảng trắng thừa. */
export const cleanNewsText = (value?: unknown, source?: unknown): string => {
  let text = String(value || "")
    .replace(/\[\s*(ảnh|hình ảnh|video|infographic)\s*\]/gi, " ")
    .replace(/\(\s*(ảnh|hình ảnh)\s*:[^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sourceName = friendlySourceName(source);
  const sourcePattern = sourceName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (sourceName && sourceName !== "Ban Biên tập") {
    text = text
      .replace(new RegExp(`^${sourcePattern}\\s*[-–—:|]\\s*`, "i"), "")
      .replace(new RegExp(`\\s*[-–—|]\\s*${sourcePattern}$`, "i"), "")
      .trim();
  }
  return text;
};

const SOURCE_LABELS: Record<string, string> = {
  "nguoi-dua-tin": "Người Đưa Tin",
  "nguoiduatin": "Người Đưa Tin",
  "vnexpress": "VnExpress",
  "vn-express": "VnExpress",
  "chinhphu": "Cổng Thông tin điện tử Chính phủ",
  "chinh-phu": "Cổng Thông tin điện tử Chính phủ",
  "dangcongsan": "Báo điện tử Đảng Cộng sản Việt Nam",
  "dangcongsan.hoatdong": "Báo điện tử Đảng Cộng sản Việt Nam",
  "dangcongsan.xaydung": "Báo điện tử Đảng Cộng sản Việt Nam",
  "qdnd": "Báo Quân đội nhân dân",
  "quandoinhandan": "Báo Quân đội nhân dân",
  "baochinhphu": "Báo điện tử Chính phủ",
  "nhandan": "Báo Nhân Dân",
  "tuoitre": "Tuổi Trẻ",
  "thanhnien": "Thanh Niên",
  "dantri": "Dân trí",
  "vietnamnet": "VietNamNet",
  "laodong": "Lao Động",
  "tienphong": "Tiền Phong",
  "giaoduc": "Giáo dục và Thời đại",
  "phapluat": "Pháp Luật",
  "legacy_apps_script": "Chưa ghi nguồn",
  "cds": "Chưa ghi nguồn"
};

/** Tên nguồn tin chính thức thay cho slug. */
export const friendlySourceName = (value?: unknown): string => {
  const raw = String(value || "").trim();
  if (!raw) return "Chưa ghi nguồn";
  const key = raw.toLocaleLowerCase("vi").replace(/\s+/g, "-");
  if (SOURCE_LABELS[key]) return SOURCE_LABELS[key];
  const bare = key.replace(/\.(vn|com|net|org)$/, "");
  if (SOURCE_LABELS[bare]) return SOURCE_LABELS[bare];
  // Slug còn lại (chữ thường nối gạch/chấm, không dấu cách): không hiển thị thô.
  if (/^[a-z0-9]+([.-][a-z0-9]+)+$/.test(key)) return "Chưa ghi nguồn";
  return raw;
};

const POLICY_TYPE_LABELS: Record<string, string> = {
  NGHI_DINH: "Nghị định",
  THONG_TU: "Thông tư",
  QUYET_DINH: "Quyết định",
  CONG_VAN: "Công văn",
  CHI_THI: "Chỉ thị",
  NGHI_QUYET: "Nghị quyết",
  LUAT: "Luật",
  PHAP_LENH: "Pháp lệnh",
  KE_HOACH: "Kế hoạch",
  HUONG_DAN: "Hướng dẫn",
  QUY_DINH: "Quy định",
  THONG_BAO: "Thông báo"
};

/** Mã loại văn bản -> nhãn tiếng Việt; mã lạ -> "Văn bản khác". */
export const policyTypeLabel = (value?: unknown): string => {
  const raw = String(value || "").trim();
  if (!raw) return "Văn bản khác";
  const key = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if (POLICY_TYPE_LABELS[key]) return POLICY_TYPE_LABELS[key];
  if (/^[A-Z0-9_]+$/.test(key)) return "Văn bản khác";
  return raw;
};

/** Đơn vị hiển thị luôn theo danh mục chuẩn; biến thể cũ được gom, giá trị lạ chờ admin xử lý. */
export const displayUnitName = (value?: unknown): string => canonicalUnitName(value);

/** Avatar: một chữ cái đầu của từ cuối họ tên. */
export const avatarInitial = (fullName?: unknown): string => {
  const parts = String(fullName || "")
    .replace(/[•*]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const last = parts[parts.length - 1] || "";
  return (last.charAt(0) || "Đ").toLocaleUpperCase("vi");
};

const VI_DIACRITICS = /[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

/** Viết hoa chữ cái đầu mỗi từ của họ tên tiếng Việt, giữ dấu; "đồng chí" giữ nguyên cụm. */
export const titleCaseVietnameseName = (value: string): string => {
  const words = value.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return words
    .map((word, index) => {
      const lower = word.toLocaleLowerCase("vi");
      // Cụm xưng hô đứng đầu tên không viết hoa từng từ ("Đồng chí Nguyễn…").
      if (index === 0 && lower === "đồng" && words[1]?.toLocaleLowerCase("vi") === "chí") return "Đồng";
      if (index === 1 && lower === "chí" && words[0]?.toLocaleLowerCase("vi") === "đồng") return "chí";
      return lower
        .split("-")
        .map(part => (part ? part.charAt(0).toLocaleUpperCase("vi") + part.slice(1) : part))
        .join("-");
    })
    .join(" ");
};

/**
 * Nhãn thân thiện khi dữ liệu chỉ có tài khoản đăng nhập/email:
 * chỉ lộ tối đa một phần ngắn của phần tên tài khoản, không lộ toàn bộ username/email.
 * Ví dụ "nguyen.van.an" -> "Học viên Nguyen •••", "trana123@gmail.com" -> "Học viên Tra•••".
 */
const maskedAccountLabel = (account: string): string => {
  const localPart = account.split("@")[0].trim();
  const segments = localPart.split(/[._-]+/).map(part => part.replace(/\d+$/g, "")).filter(Boolean);
  const first = segments[0] || "";
  if (segments.length > 1 && first.length >= 2 && /^[a-z]+$/i.test(first)) {
    return `Học viên ${titleCaseVietnameseName(first)} •••`;
  }
  const letters = first.replace(/[^a-z]/gi, "");
  if (letters.length >= 3) {
    return `Học viên ${titleCaseVietnameseName(letters.slice(0, 3))}•••`;
  }
  return "Học viên";
};

/** Trông như username/email/slug chứ không phải họ tên thật. */
const looksLikeAccount = (raw: string): boolean => {
  if (raw.includes("@")) return true;
  if (/\s/.test(raw)) return false;
  if (/[._-]/.test(raw) || /\d/.test(raw)) return true;
  // Một từ duy nhất không dấu (vd "nguyenvana", "NGUYEN") thường là tài khoản;
  // một từ có dấu (vd "Ân") có thể là tên thật nên giữ lại.
  return !VI_DIACRITICS.test(raw);
};

/**
 * Tên người hiển thị (bảng xếp hạng, trang chủ, cá nhân): chuẩn hóa viết hoa họ tên thật,
 * không lộ username/email; dữ liệu chỉ có tài khoản thì hiển thị nhãn ẩn một phần.
 */
export const displayPersonName = (value?: unknown, username?: unknown): string => {
  const raw = String(value || "").replace(/\s+/g, " ").trim();
  const account = String(username || "").trim();
  if (!raw) return account ? maskedAccountLabel(account) : "Học viên";
  if (account && raw.toLocaleLowerCase("vi") === account.toLocaleLowerCase("vi")) {
    return maskedAccountLabel(account);
  }
  if (looksLikeAccount(raw)) return maskedAccountLabel(raw);
  // Tên synthetic TEST hiển thị tiếng Việt; không đưa mã/tiếng Anh kỹ
  // thuật lên Trang chủ. Tên thật có gạch nối/số vẫn giữ nguyên.
  if (/phase\s*0?1\s+test\s+learner/i.test(raw)) return "Người học kiểm thử";
  if (/\bTEST\b/i.test(raw)) return "Người học kiểm thử";
  if (/[-_]|\d/.test(raw)) return raw;
  return titleCaseVietnameseName(raw);
};

/**
 * Chuẩn hiển thị ngày/giờ (WP-05 FINAL FIX-02): ngày dd/MM/yyyy, giờ HH:mm,
 * ngày giờ "HH:mm dd/MM/yyyy", luôn theo Asia/Ho_Chi_Minh bất kể múi giờ
 * thiết bị. Chuỗi datetime không có offset (ISO naive, dd/mm/yyyy HH:mm)
 * được hiểu là giờ tường Việt Nam đã ghi sẵn; chuỗi chỉ có ngày giữ nguyên
 * ngày đã ghi, không dịch qua múi giờ. Chỉ định dạng hiển thị — không đổi
 * timestamp/điểm/thống kê gốc.
 */
const SAIGON_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh = UTC+7, không DST.

/** Ngày hôm nay theo Asia/Ho_Chi_Minh ở dạng lưu trữ yyyy-mm-dd.
 * Không dùng toISOString().slice(0,10): buổi sáng Việt Nam vẫn là ngày
 * hôm trước theo UTC, làm hạn bồi dưỡng mặc định lùi một ngày. */
export const viTodayIso = (now: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const part = (type: string) => parts.find(entry => entry.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

const saigonParts = (timestamp: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Saigon", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  }).formatToParts(new Date(timestamp));
  const part = (type: string) => parts.find(entry => entry.type === type)?.value || "";
  return {
    day: part("day"), month: part("month"), year: part("year"),
    hour: part("hour") === "24" ? "00" : part("hour"),
    minute: part("minute"), second: part("second")
  };
};

/**
 * Mốc thời gian từ dữ liệu hiển thị: ISO (có offset/Z hoặc naive),
 * dd/mm/yyyy (có thể kèm giờ), dd-mm-yyyy hoặc yyyy/mm/dd.
 * Datetime naive là giờ tường Việt Nam: mốc = UTC của giờ đã ghi trừ 7 giờ,
 * để thiết bị ở múi giờ khác vẫn hiển thị đúng giờ đã ghi.
 * Giá trị không đọc được trả null để nơi hiển thị ghi rõ "chưa ghi thời
 * gian" và xếp xuống cuối, không suy đoán ngày.
 */
export const parseDisplayDateTime = (value?: unknown): number | null => {
  // R03: mốc sentinel (epoch 0, ngày tối đa JS năm năm tối đa JS, năm > 2100)
  // không phải ngày thật — trả null để nơi hiển thị ghi "Không giới hạn"/
  // fallback, không bao giờ hiện năm năm tối đa JS.
  const sane = (t: number) => Number.isFinite(t) && t !== 0
    && new Date(t).getUTCFullYear() <= 2100 ? t : null;
  if (value instanceof Date) return sane(value.getTime());
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return sane(value);
  const raw = String(value || "").trim();
  if (!raw) return null;

  const wallTime = (
    year: number, month: number, day: number,
    hour: number, minute: number, second: number, millisecond = 0
  ): number | null => {
    if (year > 2100 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
    const utc = Date.UTC(year, month - 1, day, hour, minute, second, millisecond);
    const check = new Date(utc);
    const valid =
      check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day && check.getUTCHours() === hour &&
      check.getUTCMinutes() === minute && check.getUTCSeconds() === second;
    return valid ? utc - SAIGON_OFFSET_MS : null;
  };

  const vi = raw.match(
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/
  );
  if (vi) {
    const [, day, month, year, hour = "0", minute = "0", second = "0", fraction = "0"] = vi;
    return wallTime(
      Number(year), Number(month), Number(day),
      Number(hour), Number(minute), Number(second),
      Number(fraction.padEnd(3, "0"))
    );
  }

  const ymd = raw.match(
    /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/
  );
  if (ymd) {
    const [, year, month, day, hour = "0", minute = "0", second = "0", fraction = "0"] = ymd;
    return wallTime(
      Number(year), Number(month), Number(day),
      Number(hour), Number(minute), Number(second),
      Number(fraction.padEnd(3, "0"))
    );
  }

  // Còn lại: ISO có offset/Z hoặc định dạng Date.parse đọc được (mốc tuyệt đối).
  return sane(Date.parse(raw));
};

// Vietnamese text inputs keep ISO storage values (yyyy-mm-dd / yyyy-mm /
// yyyy-mm-ddThh:mm) while the person always reads and types dd/mm/yyyy,
// mm/yyyy and dd/mm/yyyy hh:mm. Native date/month controls render in the
// browser locale (mm/dd/yyyy on English browsers), so they are not used for
// these fields. Parsers return "" for incomplete or impossible dates.
export function formatViDateInputValue(value: unknown): string {
  const m = String(value ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
export function parseViDateInputValue(text: unknown): string {
  const m = String(text ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const day = Number(m[1]); const month = Number(m[2]); const year = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
export function formatViMonthInputValue(value: unknown): string {
  const m = String(value ?? "").trim().match(/^(\d{4})-(\d{2})/);
  return m ? `${m[2]}/${m[1]}` : "";
}
export function formatViMonthLabel(value: unknown): string {
  const text = formatViMonthInputValue(value);
  return text ? `tháng ${text}` : String(value ?? "").trim() || "—";
}
export function parseViMonthInputValue(text: unknown): string {
  const m = String(text ?? "").trim().match(/^(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const month = Number(m[1]); const year = Number(m[2]);
  if (month < 1 || month > 12) return "";
  return `${year}-${String(month).padStart(2, "0")}`;
}
export function formatViDateTimeInputValue(value: unknown): string {
  const m = String(value ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : formatViDateInputValue(value);
}
export function parseViDateTimeInputValue(text: unknown): string {
  const m = String(text ?? "").trim().match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s+(\d{1,2}):(\d{2})$/);
  if (!m) return "";
  const date = parseViDateInputValue(m[1]);
  const hour = Number(m[2]); const minute = Number(m[3]);
  if (!date || hour > 23 || minute > 59) return "";
  return `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Ngày hiển thị dd/MM/yyyy. Chuỗi ngày/datetime giữ nguyên ngày đã ghi
 * (ngày thuần không lệch múi giờ; ngày ban hành văn bản ghi dạng timestamp
 * vẫn là ngày đã ghi, không dịch). Mốc tuyệt đối (Date/timestamp) quy đổi
 * sang ngày Asia/Ho_Chi_Minh. Cần ngày giờ của một mốc thì dùng
 * formatViDateTime (HH:mm dd/MM/yyyy Asia/Ho_Chi_Minh).
 * Không suy đoán: giá trị rỗng/không phải ngày hợp lệ trả "" để nơi hiển
 * thị ẩn trường.
 */
export const formatViDate = (value?: unknown): string => {
  if (value instanceof Date || typeof value === "number") {
    const timestamp = parseDisplayDateTime(value);
    if (timestamp === null) return "";
    const parts = saigonParts(timestamp);
    return `${parts.day}/${parts.month}/${parts.year}`;
  }
  const raw = String(value || "").trim();
  if (!raw) return "";
  const pad = (part: string | number) => String(part).padStart(2, "0");
  const valid = (day: number, month: number, year: number) => {
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return "";
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) return "";
    return `${pad(day)}/${pad(month)}/${year}`;
  };
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (iso) return valid(Number(iso[3]), Number(iso[2]), Number(iso[1]));
  const vi = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s.*)?$/);
  if (vi) return valid(Number(vi[1]), Number(vi[2]), Number(vi[3]));
  return "";
};

/** Ngày giờ "HH:mm dd/MM/yyyy" theo Asia/Ho_Chi_Minh bất kể múi giờ thiết bị. */
export const formatViDateTimeSaigon = (value?: unknown, fallback = "Chưa ghi thời gian đăng"): string => {
  const timestamp = parseDisplayDateTime(value);
  if (timestamp === null) return fallback;
  const parts = saigonParts(timestamp);
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year}`;
};

/** Ngày giờ hiển thị "HH:mm dd/MM/yyyy" (Asia/Ho_Chi_Minh); thiếu/không hợp lệ thì ghi rõ thay vì "Invalid Date". */
export const formatViDateTime = (value?: unknown, fallback = "Chưa ghi thời gian đăng"): string =>
  formatViDateTimeSaigon(value, fallback);

/** Giờ hiển thị "HH:mm" theo Asia/Ho_Chi_Minh. */
export const formatViTime = (value?: unknown, fallback = "Chưa ghi thời gian"): string => {
  const timestamp = parseDisplayDateTime(value);
  if (timestamp === null) return fallback;
  const parts = saigonParts(timestamp);
  return `${parts.hour}:${parts.minute}`;
};

/** Ngày giờ kèm giây "HH:mm:ss dd/MM/yyyy" cho nhật ký kỹ thuật cần độ chính xác giây. */
export const formatViDateTimePrecise = (value?: unknown, fallback = "Chưa ghi thời gian"): string => {
  const timestamp = parseDisplayDateTime(value);
  if (timestamp === null) return fallback;
  const parts = saigonParts(timestamp);
  return `${parts.hour}:${parts.minute}:${parts.second} ${parts.day}/${parts.month}/${parts.year}`;
};

const FILE_EXTENSION = "(?:pdf|docx?|pptx?|xlsx?|zip|rar|txt|mp3|mp4)";

/**
 * Gỡ tên file/đuôi file khỏi văn bản hiển thị (tóm tắt, tiêu đề, mô tả bài học):
 * "Tóm tắt file Bai_1_Ky_luat.pdf: …" -> "Tóm tắt: …"; giữ nguyên nội dung còn lại.
 */
export const stripFileNames = (value?: unknown): string => {
  let text = String(value || "");
  if (!text.trim()) return "";
  // Cụm "file/tệp/tài liệu <tên>.pdf" (kể cả trong ngoặc kép/ngoặc đơn) bỏ cả cụm.
  text = text.replace(
    new RegExp(`\\b(?:file|tệp|tài liệu)\\s*[:\\-]?\\s*["'“”‘’\\(\\[]?[^\\s"'“”‘’\\)\\]]+\\.${FILE_EXTENSION}\\b["'“”‘’\\)\\]]?`, "gi"),
    " "
  );
  // Tên file đứng riêng: token dạng slug/mã (gạch dưới, số, đường dẫn) bỏ cả tên;
  // từ thường dính đuôi file (tên file có dấu cách, vd "Điều lệnh đội ngũ.pdf")
  // chỉ bỏ đuôi để không ăn mất từ cuối của tiêu đề.
  text = text.replace(
    new RegExp(`([^\\s/\\\\]+)\\.${FILE_EXTENSION}\\b`, "gi"),
    (match, base: string) => {
      const looksLikeFileName =
        /[_0-9]/.test(base) ||
        base.includes("/") ||
        base.includes("\\") ||
        (/^[a-z]+$/i.test(base) && base.length >= 14) ||
        (/^[a-z]+(?:-[a-z0-9]+)+$/i.test(base) && !VI_DIACRITICS.test(base));
      return looksLikeFileName ? " " : base;
    }
  );
  // Đuôi file sót lại sau dấu cách, vd "Bài học .pdf".
  text = text.replace(new RegExp(`\\s*\\.${FILE_EXTENSION}\\b`, "gi"), " ");
  return text
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.;:!?%)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .replace(/^[\s:;,\-–—]+/, "")
    .replace(/:\s*:/g, ":")
    .trim();
};

/** Tóm tắt bài học hiển thị: bỏ tên file, bỏ dòng chỉ còn nhãn kỹ thuật. */
export const cleanLessonSummary = (value?: unknown): string => {
  const lines = String(value || "")
    .split("\n")
    .map(line => stripFileNames(line))
    .filter(line => line && !isTechnicalText(line));
  return lines.join("\n").trim();
};

export interface OverallProgressTopic {
  id: string;
  required?: boolean;
}

export interface OverallProgressRecord {
  userId: string;
  topicId: string;
  status?: string;
  progressPercent?: number;
}

/**
 * Tiến độ học tập tổng thể dùng chung cho trang chủ và trang cá nhân:
 * trung bình phần trăm của từng bài bắt buộc (bài đang học dở tính theo % của bài đó,
 * bài hoàn thành tính 100, chưa học tính 0) để khớp với tiến độ từng bài học.
 * Không có bài bắt buộc thì tính trên toàn bộ bài học.
 */
export const overallLearningPercent = (
  topics: OverallProgressTopic[],
  progress: OverallProgressRecord[],
  userId: string
): number => {
  const required = topics.filter(topic => topic.required);
  const basis = required.length ? required : topics;
  if (!basis.length) return 0;
  const byTopic = new Map(
    progress.filter(record => record.userId === userId).map(record => [record.topicId, record])
  );
  const total = basis.reduce((sum, topic) => {
    const record = byTopic.get(topic.id);
    if (!record) return sum;
    if (String(record.status || "").toUpperCase() === "COMPLETED") return sum + 100;
    const percent = Number(record.progressPercent || 0);
    return sum + Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  }, 0);
  return total / basis.length;
};

/**
 * Tiến độ theo số lượng đã hoàn thành/đã trả lời trên tổng số.
 * Chưa làm câu nào thì luôn 0% (0/50, 0/9 đều là 0%), không tính câu đang xem.
 */
export const progressPercent = (completed: number, total: number): number => {
  const done = Number(completed);
  const all = Number(total);
  if (!Number.isFinite(done) || !Number.isFinite(all) || all <= 0 || done <= 0) return 0;
  return Math.min(100, (done / all) * 100);
};

/**
 * Chuẩn hoá giá trị phần trăm từ nguồn dữ liệu: tỉ lệ thập phân nhỏ hơn 1
 * (vd 0.15) là 15%; giá trị từ 1 trở lên giữ nguyên thang 0-100 (vd 15 là 15%).
 * Giá trị đúng bằng 1 được hiểu là 1% theo thang 0-100 đang dùng ở kết quả kiểm tra.
 */
export const normalizePercentValue = (value: unknown): number => {
  const numeric = Number(String(value ?? "").replace("%", "").replace(",", ".").trim());
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  const percent = numeric < 1 ? numeric * 100 : numeric;
  return Math.min(100, Math.round(percent * 10000) / 10000);
};

/**
 * Định dạng nội dung câu hỏi: bảo đảm dấu cách sau số thứ tự
 * ("Câu 1.Nội dung" -> "Câu 1. Nội dung", "1.Nội dung" -> "1. Nội dung"),
 * không phá số thập phân ở đầu câu (vd "1.5 lần ...").
 */
export const formatQuestionText = (value?: unknown): string =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(^|[.!?]\s+)Câu\s*(\d+)\s*([.:)])\s*/gi, "$1Câu $2$3 ")
    .replace(/^(\d+)\s*([.)])(?!\d)\s*/, "$1$2 ")
    .trim();

/**
 * Bỏ tiền tố số thứ tự có sẵn trong nội dung khi giao diện đã tự ghi
 * "Câu n."/số câu, tránh lặp "Câu 1. Câu 1. ..." hoặc lệch số câu đang làm.
 */
export const stripLeadingQuestionNumber = (value?: unknown): string =>
  formatQuestionText(value)
    .replace(/^Câu\s*\d+\s*[.:)]\s*/i, "")
    .replace(/^\d+\s*[.)]\s*/, "")
    .trim();

/**
 * Định dạng phương án trả lời:
 * - bỏ nhãn "A."/"B)" trùng với ký hiệu giao diện tự hiển thị (chỉ khi khớp vị trí);
 * - tỉ lệ thập phân đứng riêng (vd "0.15", "0,125") hiển thị thành phần trăm ("15%", "12,5%");
 * - "15 %" chuẩn hoá thành "15%"; dấu cách sau số thứ tự như câu hỏi.
 */
export const formatOptionText = (value?: unknown, index?: number): string => {
  let text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (typeof index === "number" && index >= 0 && index < 26) {
    const label = String.fromCharCode(65 + index);
    text = text.replace(new RegExp(`^${label}\\s*[.):]\\s*`, "i"), "").trim();
  }
  const fraction = text.match(/^0[.,](\d+)$/);
  if (fraction) {
    const percent = normalizePercentValue(Number(`0.${fraction[1]}`));
    return `${String(percent).replace(".", ",")}%`;
  }
  const percentText = text.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
  if (percentText) return `${percentText[1].replace(".", ",")}%`;
  return formatQuestionText(text);
};

/**
 * Nhãn phần trăm không làm tròn mất tiến độ nhỏ: đang học dở (vd 1% của một bài)
 * không hiển thị thành 0%, và chưa xong toàn bộ không hiển thị thành 100%.
 */
export const formatPercentVi = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value >= 100) return "100%";
  if (value < 1) {
    if (value < 0.05) return "<0,1%";
    return `${value.toFixed(1).replace(".", ",")}%`;
  }
  const rounded = Math.round(value);
  return `${rounded >= 100 ? 99 : rounded}%`;
};

/** Số hợp lệ từ dữ liệu hiển thị: nhận cả "8,5", "8.5", "85,5%"; rỗng/lạ trả null. */
const toFiniteDisplayNumber = (value?: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const raw = String(value).trim().replace(/%$/, "").trim();
  if (!raw) return null;
  const numeric = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(numeric) ? numeric : null;
};

const viNumberFormat = (maximumFractionDigits: number) =>
  new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 0, maximumFractionDigits });

/**
 * Điểm thang 10 kiểu Việt Nam: 8.5 -> "8,5/10", 0 -> "0/10".
 * Thiếu/không hợp lệ -> "—" (không hiện NaN, null hay undefined).
 */
export const formatViScore = (value?: unknown, maxScore = 10): string => {
  const score = toFiniteDisplayNumber(value);
  if (score === null) return "—";
  const max = toFiniteDisplayNumber(maxScore);
  const formatted = viNumberFormat(2).format(score);
  return max === null || max <= 0 ? formatted : `${formatted}/${viNumberFormat(2).format(max)}`;
};

/**
 * Phần trăm chính xác kiểu Việt Nam: 85.5 -> "85,5%", 85 -> "85%".
 * Khác formatPercentVi (nhãn tiến độ có làm tròn bảo vệ); thiếu -> "—".
 */
export const formatViPercent = (value?: unknown, maximumFractionDigits = 1): string => {
  const percent = toFiniteDisplayNumber(value);
  if (percent === null) return "—";
  const digits = Number.isFinite(maximumFractionDigits)
    ? Math.min(4, Math.max(0, Math.trunc(maximumFractionDigits)))
    : 1;
  return `${viNumberFormat(digits).format(percent)}%`;
};

/**
 * Số kiểu Việt Nam, phân nhóm hàng nghìn bằng dấu chấm:
 * 560 -> "560", 1234567 -> "1.234.567", 8.5 -> "8,5". Thiếu -> "—".
 */
export const formatViNumber = (value?: unknown, maximumFractionDigits = 2): string => {
  const numeric = toFiniteDisplayNumber(value);
  if (numeric === null) return "—";
  const digits = Number.isFinite(maximumFractionDigits)
    ? Math.min(6, Math.max(0, Math.trunc(maximumFractionDigits)))
    : 2;
  return viNumberFormat(digits).format(numeric);
};

export interface LearningObjectiveContext {
  title?: string;
  category?: string;
  description?: string;
}

const normalizeObjectiveSpacing = (value: unknown): string =>
  stripFileNames(String(value || "").replace(/_+/g, " "))
    .replace(/[\u00a0\t]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;:!?%)\]])/g, "$1")
    .replace(/([(\[])\s+/g, "$1")
    .replace(/([:;,.!?])(?=[^\s\d])/g, "$1 ")
    .replace(/\.{2,}/g, ".")
    .trim();

const sentenceCaseObjective = (value: string): string => {
  const text = normalizeObjectiveSpacing(value).replace(/^[-–—•·*+\s]+/, "").trim();
  if (!text) return "";
  const capitalized = text.charAt(0).toLocaleUpperCase("vi") + text.slice(1);
  return /[.!?…]$/.test(capitalized) ? capitalized : `${capitalized}.`;
};

/**
 * Mục tiêu học tập hiển thị dạng từng ý: chuẩn hóa dấu cách/dấu câu, tách
 * danh sách đánh số hoặc ngăn bằng dấu chấm phẩy. Dữ liệu nguồn chỉ ghi chung
 * chung kiểu "Nghiên cứu tài liệu: <tiêu đề>" thì suy ra mục tiêu học cụ thể
 * từ chính tiêu đề/chuyên mục của bài, không bịa nội dung chuyên môn mới.
 */
export const learningObjectiveItems = (
  objective?: unknown,
  context: LearningObjectiveContext = {}
): string[] => {
  const title = normalizeObjectiveSpacing(context.title).replace(/[.:;]+$/, "");
  const category = normalizeObjectiveSpacing(context.category).replace(/[.:;]+$/, "");
  const raw = normalizeObjectiveSpacing(objective);
  const normalizedRaw = normalizeSearchText(raw);
  const normalizedTitle = normalizeSearchText(title);
  const genericPatterns = [
    /^nghien cuu tai lieu\b/,
    /^hoc tap tai lieu\b/,
    /^doc tai lieu\b/,
    /^nam noi dung tai lieu\b/,
    /^muc tieu (cua )?bai hoc (dang duoc cap nhat)?$/,
    /^tai lieu hoc tap$/
  ];
  const isGeneric =
    !raw ||
    genericPatterns.some(pattern => pattern.test(normalizedRaw)) ||
    (Boolean(normalizedTitle) && normalizedRaw === normalizedTitle) ||
    (Boolean(normalizedTitle) && normalizedRaw === `nghien cuu ${normalizedTitle}`);

  if (isGeneric) {
    const subject = title || category || "nội dung bài học";
    return [
      sentenceCaseObjective(`Nắm nội dung cốt lõi của chuyên đề “${subject}”`),
      sentenceCaseObjective(
        category && normalizeSearchText(category) !== normalizedTitle
          ? `Liên hệ nội dung ${category.toLocaleLowerCase("vi")} với nhiệm vụ của đồng chí tại địa phương`
          : "Liên hệ nội dung đã học với nhiệm vụ của đồng chí tại địa phương"
      ),
      sentenceCaseObjective("Ghi lại ý chính, điểm còn chưa rõ và tự kiểm tra mức độ hiểu bài")
    ].filter(Boolean);
  }

  const withLineBreaks = raw
    .replace(/\s+(?=\d{1,2}[.)]\s+)/g, "\n")
    .replace(/\s*;\s*/g, "\n");
  const seen = new Set<string>();
  return withLineBreaks
    .split("\n")
    .map(line => sentenceCaseObjective(line.replace(/^\d{1,2}[.)]\s*/, "")))
    .filter(item => {
      const key = normalizeSearchText(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

/** Mục tiêu học tập dạng một đoạn (nơi không hiển thị danh sách). */
export const formatLearningObjective = (
  objective?: unknown,
  context: LearningObjectiveContext = {}
): string => learningObjectiveItems(objective, context).join(" ");
