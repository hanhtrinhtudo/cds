// Lọc tin phục vụ giáo dục chính trị: chỉ giữ tin chính trị/quốc phòng/Đảng/Nhà nước/
// quân đội/đơn vị. Tin tai nạn, án mạng, giải trí, thể thao… bị loại trừ khi nội dung
// thật sự liên quan (vd tòa án quân sự, quân đội cứu hộ, Bộ Quốc phòng xử lý sự cố).
import { normalizeSearchText, parseDisplayDateTime } from "./display";

export interface NewsRelevanceItem {
  title?: string;
  summary?: string;
  content?: string;
  category?: string;
  source?: string;
}

/** Từ khóa lõi: xuất hiện là đủ xác định liên quan chính trị/quốc phòng/Đảng/Nhà nước. */
const CORE_KEYWORDS = [
  "quoc phong", "quan su", "quan doi", "bo quoc phong", "tong tham muu",
  "quan khu", "ban chi huy quan su", "bo chi huy quan su", "chqs",
  "dan quan", "tu ve", "luc luong vu trang", "nghia vu quan su", "tuyen quan",
  "chinh tri vien", "giao duc chinh tri", "cong tac dang", "cong tac chinh tri",
  "xay dung dang", "dang cong san", "tong bi thu", "bo chinh tri", "ban bi thu",
  "trung uong dang", "cap uy", "dang uy", "chi bo", "sinh hoat dang",
  "tu tuong ho chi minh", "hoc tap lam theo", "bao ve to quoc", "chu quyen",
  "bien gioi", "hai dao", "an ninh quoc gia", "bao ve an ninh",
  "quoc hoi", "chinh phu", "thu tuong", "chu tich nuoc", "nha nuoc",
  "mat tran to quoc", "chinh tri", "ctd ctct", "dieu lenh", "san sang chien dau",
  "quan nhan", "chien si", "liet si", "thuong binh", "nguoi co cong",
  "ptkv", "phong thu khu vuc", "khu vuc phong thu", "toa an quan su",
  "vien kiem sat quan su", "canh sat bien", "bo doi bien phong", "bien phong",
  "phong khong", "khong quan", "hai quan", "luc quan", "dac cong", "phao binh",
  "tang thiet giap", "cong binh", "thong tin lien lac quan su", "hau can quan doi",
  "bo doi", "si quan", "quan y", "vu trang", "chien dau"
];

/** Từ khóa phụ: cần kết hợp (ít nhất 2) hoặc đi cùng nguồn/chuyên mục chính thống. */
const WEAK_KEYWORDS = [
  "don vi", "can bo", "ky luat", "huan luyen", "phap luat", "chinh sach",
  "nghi quyet", "chi thi", "van ban", "quy dinh", "che do", "hoi nghi",
  "dai hoi", "nhiem vu", "thi dua", "khen thuong", "phong trao", "doan thanh nien",
  "hoi phu nu", "cong doan", "uy ban nhan dan", "hoi dong nhan dan", "chinh quyen",
  "sinh hoat", "hoc tap", "ren luyen", "tuyen truyen",
  "pho bien", "quan chung", "nhan dan", "to quoc", "dat nuoc", "dan toc",
  "truyen thong", "lich su", "cach mang", "giai phong", "thong nhat"
];

/** Chủ đề ngoài phạm vi: loại nếu không có liên quan lõi thật sự. */
const EXCLUDED_KEYWORDS = [
  "tai nan", "va cham", "dam xe", "lat xe", "xe khach lao", "duong sat",
  "an mang", "giet nguoi", "cuop", "trom cap", "lua dao", "bat coc",
  "ma tuy", "danh bac", "hiep dam", "xam hai", "khoi to", "truy to",
  "bi can", "vu an", "toa an", "xet xu", "thi the", "tu vong", "chet nguoi",
  "hoa hoan", "chay nha", "chay cho", "no khi", "sat lo", "duoi nuoc",
  "bong da", "the thao", "giai dau", "cau thu", "huan luyen vien",
  "doi tuyen", "world cup", "olympic", "tennis", "golf", "esport", "game",
  "showbiz", "nghe si", "ca si", "dien vien", "hoa hau", "phim", "am nhac",
  "giai tri", "thoi trang", "lam dep", "tu vi", "chiem tinh",
  "chung khoan", "gia vang", "bat dong san", "gia xang", "xe hoi",
  "dien thoai", "du lich", "am thuc", "suc khoe", "benh vien", "dich benh",
  "thoi tiet", "du bao mua", "khuyen mai", "mua sam"
];

/**
 * Sự cố dân sự/án mạng trong tiêu đề là loại trừ cứng. Chỉ giữ khi tiêu đề
 * thể hiện rõ vai trò quốc phòng/cứu hộ của lực lượng vũ trang hoặc chỉ đạo
 * của lãnh đạo Đảng/Nhà nước; vài từ khóa lõi chung trong tóm tắt không đủ.
 */
const HARD_INCIDENT_KEYWORDS = [
  "chay", "hoa hoan", "tai nan", "va cham", "lat xe", "dam xe", "sat lo",
  "duoi nuoc", "no khi", "tu vong", "thiet mang", "chet nguoi", "thi the",
  "an mang", "giet nguoi", "cuop", "trom cap", "lua dao", "bat coc",
  "ma tuy", "danh bac", "hiep dam", "xam hai", "khoi to", "truy to",
  "bi can", "vu an"
];

const INCIDENT_RESCUE_MARKERS = [
  "quan doi", "bo doi", "dan quan", "tu ve", "ban chi huy quan su",
  "bo chi huy quan su", "chqs", "phong thu khu vuc", "bo quoc phong",
  "luc luong vu trang", "canh sat bien", "bo doi bien phong",
  "toa an quan su", "vien kiem sat quan su"
];

const INCIDENT_LEADERSHIP_MARKERS = [
  "tong bi thu", "bo chinh tri", "ban bi thu", "thu tuong", "chu tich nuoc",
  "chinh phu chi dao", "lanh dao dang", "lanh dao nha nuoc"
];

/** Nguồn/chuyên mục chính thống tự thân đã thuộc phạm vi chính trị - chính sách. */
const TRUSTED_SOURCE_MARKERS = [
  "dang cong san", "chinh phu", "quan doi nhan dan", "bao nhan dan",
  "ban bien tap", "thong bao don vi", "tin chinh tri", "chinh sach moi",
  "pho bien giao duc phap luat", "tra cuu van ban", "tin tuc huan luyen"
];

const containsKeyword = (normalizedText: string, keyword: string): boolean =>
  ` ${normalizedText} `.includes(` ${keyword} `);

const countKeywords = (normalizedText: string, keywords: string[]): number =>
  keywords.reduce((sum, keyword) => sum + (containsKeyword(normalizedText, keyword) ? 1 : 0), 0);

/** Điểm liên quan để sắp xếp: tiêu đề nặng hơn tóm tắt, từ khóa lõi nặng hơn từ khóa phụ. */
const DQTV_LOCAL_KEYWORDS = [
  "dan quan tu ve", "dqtv", "ban chqs xa", "ban chi huy quan su xa",
  "quoc phong dia phuong", "dan van", "luat dan quan", "dan quan co dong",
  "dan quan tai cho", "phong thu dan su", "san sang chien dau tai dia phuong"
];

export const newsRelevanceScore = (item: NewsRelevanceItem): number => {
  const title = normalizeSearchText(item.title);
  const body = normalizeSearchText(`${item.summary || ""} ${item.content || ""} ${item.category || ""}`);
  return (
    countKeywords(title, DQTV_LOCAL_KEYWORDS) * 12 +
    countKeywords(body, DQTV_LOCAL_KEYWORDS) * 6 +
    countKeywords(title, CORE_KEYWORDS) * 4 +
    countKeywords(body, CORE_KEYWORDS) * 2 +
    countKeywords(title, WEAK_KEYWORDS) +
    countKeywords(body, WEAK_KEYWORDS) * 0.5
  );
};

export const isRelevantNews = (item: NewsRelevanceItem): boolean => {
  // "huấn luyện viên" là thể thao, không tính là huấn luyện quân sự.
  const title = normalizeSearchText(item.title).replace(/huan luyen vien/g, "hlv");
  const body = normalizeSearchText(`${item.summary || ""} ${item.content || ""} ${item.category || ""}`).replace(
    /huan luyen vien/g,
    "hlv"
  );
  const sourceText = normalizeSearchText(`${item.source || ""} ${item.category || ""}`);

  const coreInTitle = countKeywords(title, CORE_KEYWORDS);
  const coreTotal = coreInTitle + countKeywords(body, CORE_KEYWORDS);
  const weakTotal = countKeywords(title, WEAK_KEYWORDS) + countKeywords(body, WEAK_KEYWORDS);
  const excluded =
    countKeywords(title, EXCLUDED_KEYWORDS) > 0 || countKeywords(body, EXCLUDED_KEYWORDS) > 0;
  const trustedSource = TRUSTED_SOURCE_MARKERS.some(marker => sourceText.includes(marker));

  const hardIncidentInTitle = countKeywords(title, HARD_INCIDENT_KEYWORDS) > 0;
  if (hardIncidentInTitle) {
    const rescueRole = INCIDENT_RESCUE_MARKERS.some(marker => title.includes(marker));
    const leadershipDirection = INCIDENT_LEADERSHIP_MARKERS.some(marker => title.includes(marker));
    return rescueRole || leadershipDirection;
  }

  if (excluded) {
    // Chỉ giữ khi liên quan lõi rõ ràng: từ khóa lõi ngay trong tiêu đề,
    // hoặc ít nhất hai từ khóa lõi trong toàn bộ nội dung. Từ khóa phụ kiểu
    // "đơn vị chức năng điều tra vụ án" không đủ để giữ lại.
    return coreInTitle >= 1 || coreTotal >= 2;
  }
  if (coreTotal >= 1) return true;
  if (trustedSource && weakTotal >= 1) return true;
  return weakTotal >= 2;
};

/** Lọc bỏ tin không liên quan; giữ nguyên thứ tự đầu vào. */
export const filterRelevantNews = <T extends NewsRelevanceItem>(items: T[]): T[] =>
  items.filter(item => item?.title && isRelevantNews(item));

/**
 * Tin chính trị thật cho chuyên mục "Tin chính trị ĐCSVN". Khác
 * isRelevantNews (phạm vi giáo dục chính trị rộng, nguồn chính thống +
 * từ khóa yếu là đủ), ở đây nguồn Nhân Dân/Chính phủ tự thân KHÔNG đủ:
 * nội dung phải nói về Đảng/hệ thống chính trị. So khớp giữ dấu tiếng
 * Việt để "đang" (động từ) không bị đọc thành "Đảng" sau khi bỏ dấu —
 * lỗi khiến lọc theo chuỗi bỏ dấu " dang " khớp gần như mọi bài.
 */
const POLITICAL_TITLE_MARKERS = [
  "đảng cộng sản", "xây dựng đảng", "công tác đảng", "công tác chính trị",
  "giáo dục chính trị", "hệ thống chính trị", "chính trị", "cấp ủy",
  "đảng ủy", "chi bộ", "đảng bộ", "đảng viên", "tổng bí thư",
  "bộ chính trị", "ban bí thư", "ban chấp hành trung ương",
  "trung ương đảng", "đại hội đảng", "nghị quyết của đảng",
  "nghị quyết trung ương", "nghị quyết bộ chính trị", "ủy ban kiểm tra",
  "kỷ luật đảng", "kiểm tra đảng", "công tác tư tưởng", "tuyên giáo",
  "dân vận", "bảo vệ nền tảng tư tưởng", "mặt trận tổ quốc", "bầu cử",
  "quốc hội", "ủy ban thường vụ quốc hội", "nhà nước pháp quyền"
];
/** Dấu hiệu Đảng rất mạnh: xuất hiện trong tóm tắt cũng đủ xác định. */
const POLITICAL_STRONG_MARKERS = [
  "đảng cộng sản", "xây dựng đảng", "công tác đảng", "tổng bí thư",
  "bộ chính trị", "ban bí thư", "ban chấp hành trung ương",
  "trung ương đảng", "đại hội đảng", "đảng ủy", "chi bộ", "đảng bộ"
];
/** Chủ đề chung trong tiêu đề: không phải tin chính trị dù tóm tắt nhắc Đảng. */
const POLITICAL_GENERAL_TITLE_MARKERS = [
  "bóng đá", "thể thao", "giá vàng", "chứng khoán", "bất động sản",
  "du lịch", "thời tiết", "tai nạn", "showbiz", "giải trí", "ẩm thực",
  "thời trang", "khuyến mãi", "mua sắm", "giá xăng", "dịch bệnh"
];

const diacriticText = (value?: unknown): string =>
  ` ${String(value || "").toLocaleLowerCase("vi").replace(/\s+/g, " ").trim()} `;

export const isPoliticalNews = (item: NewsRelevanceItem): boolean => {
  const title = diacriticText(item.title);
  if (!title.trim()) return false;
  if (POLITICAL_GENERAL_TITLE_MARKERS.some(marker => title.includes(marker))) return false;
  if (POLITICAL_TITLE_MARKERS.some(marker => title.includes(marker))) return true;
  const summary = diacriticText(`${item.summary || ""} ${item.content || ""}`);
  if (POLITICAL_STRONG_MARKERS.some(marker => summary.includes(marker))) return true;
  const summaryMarkers = POLITICAL_TITLE_MARKERS.filter(marker => summary.includes(marker));
  return summaryMarkers.length >= 2;
};

/** Chỉ giữ tin chính trị thật; giữ nguyên thứ tự đầu vào. */
export const filterPoliticalNews = <T extends NewsRelevanceItem>(items: T[]): T[] =>
  items.filter(item => item?.title && isPoliticalNews(item));

/**
 * Ngày theo múi giờ Asia/Saigon dạng yyyy-mm-dd. "Tin trong ngày" phải
 * theo ngày Việt Nam bất kể múi giờ thiết bị/trình duyệt của người đọc;
 * chuỗi chỉ có ngày (yyyy-mm-dd, dd/mm/yyyy) giữ nguyên ngày đã ghi,
 * không dịch qua múi giờ. Không đọc được ngày -> "".
 */
export const saigonDateKey = (value?: unknown): string => {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Saigon", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(value);
    const part = (type: string) => parts.find(entry => entry.type === type)?.value || "";
    return `${part("year")}-${part("month")}-${part("day")}`;
  }
  const raw = String(value || "").trim();
  const isoDateOnly = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoDateOnly) {
    return `${isoDateOnly[1]}-${isoDateOnly[2].padStart(2, "0")}-${isoDateOnly[3].padStart(2, "0")}`;
  }
  const viDateOnly = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (viDateOnly) {
    return `${viDateOnly[3]}-${viDateOnly[2].padStart(2, "0")}-${viDateOnly[1].padStart(2, "0")}`;
  }
  // dd/mm/yyyy hh:mm là giờ tường Việt Nam đã ghi sẵn: lấy thẳng ngày,
  // không diễn giải theo múi giờ thiết bị rồi dịch sang Asia/Saigon.
  const viDateTime = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[T\s]+\d{1,2}:\d{2}/);
  if (viDateTime) {
    return `${viDateTime[3]}-${viDateTime[2].padStart(2, "0")}-${viDateTime[1].padStart(2, "0")}`;
  }
  const timestamp = parseDisplayDateTime(raw);
  return timestamp === null ? "" : saigonDateKey(new Date(timestamp));
};

export interface TodayNewsItem extends NewsRelevanceItem {
  publishedAt?: string;
  createdAt?: string;
  date?: string;
}

/** Tin đăng trong ngày hiện tại theo Asia/Saigon (không phải ngày UTC/thiết bị). */
export const isNewsPublishedToday = (item: TodayNewsItem, now: Date = new Date()): boolean => {
  const publishedKey = saigonDateKey(item.publishedAt || item.createdAt || item.date);
  return Boolean(publishedKey) && publishedKey === saigonDateKey(now);
};

/** Chỉ giữ tin của hôm nay (Asia/Saigon); tin hôm qua/tương lai bị loại. */
export const filterTodayNews = <T extends TodayNewsItem>(items: T[], now: Date = new Date()): T[] =>
  items.filter(item => item?.title && isNewsPublishedToday(item, now));

export interface DatedNewsItem extends NewsRelevanceItem {
  publishedAt?: string;
  createdAt?: string;
  date?: string;
}

/**
 * Sắp xếp tin theo thời gian đăng giảm dần (mới nhất trước) cho danh sách
 * "Tin theo thời gian": điểm liên quan không được đẩy tin cũ lên trên tin mới.
 * Tin thiếu/không đọc được thời gian xếp cuối, giữ nguyên thứ tự tương đối.
 */
export const sortNewsByPublishedAtDesc = <T extends DatedNewsItem>(items: T[]): T[] =>
  items
    .map((item, index) => ({
      item,
      index,
      timestamp: parseDisplayDateTime(item.publishedAt || item.createdAt || item.date)
    }))
    .sort((a, b) => {
      if (a.timestamp === null && b.timestamp === null) return a.index - b.index;
      if (a.timestamp === null) return 1;
      if (b.timestamp === null) return -1;
      if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
      return a.index - b.index;
    })
    .map(entry => entry.item);
