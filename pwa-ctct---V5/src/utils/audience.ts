import { normalizeSearchText } from "./display";

// Ngữ cảnh sản phẩm đã được người dùng xác nhận:
// - Phiên hiệu hiển thị: Ban CHQS xã Yên Thế.
// - Dữ liệu/nội dung gốc lấy từ Ban CHPTKV3, không tự đổi chủ sở hữu dữ liệu.
// - Đối tượng học tập chính: lực lượng dân quân tự vệ thuộc Ban CHQS xã Yên Thế.
export const DISPLAY_UNIT_NAME = "BAN CHQS XÃ YÊN THẾ";
export const DISPLAY_UNIT_NAME_TITLE = "Ban CHQS xã Yên Thế";
export const PRODUCT_NAME = "Trung tâm Giáo dục Chính trị số";
export const SOURCE_DATA_LABEL = "Dữ liệu/nội dung tham khảo từ Ban CHPTKV3";
export const PRIMARY_AUDIENCE_LABEL = "Dân quân tự vệ";
export const PRIMARY_AUDIENCE_CONTEXT = "lực lượng dân quân tự vệ thuộc Ban CHQS xã Yên Thế";

export type AudienceFit = "dqtv" | "common" | "regular_reference";
export type AudienceFilter = "priority" | AudienceFit | "all";

export const AUDIENCE_FIT_LABELS: Record<AudienceFit, string> = {
  dqtv: "Phù hợp DQTV",
  common: "Phù hợp chung",
  regular_reference: "Tham khảo lực lượng thường trực"
};

export const AUDIENCE_FILTER_OPTIONS: Array<{ id: AudienceFilter; label: string }> = [
  { id: "priority", label: "Ưu tiên DQTV" },
  { id: "dqtv", label: "Dân quân tự vệ" },
  { id: "common", label: "Phù hợp chung" },
  { id: "regular_reference", label: "Tham khảo thường trực" },
  { id: "all", label: "Tất cả đối tượng" }
];

const DQTV_KEYWORDS = [
  "dan quan tu ve",
  "dqtv",
  "luat dan quan",
  "ban chqs xa",
  "ban chi huy quan su xa",
  "quoc phong dia phuong",
  "dan van",
  "san sang chien dau tai dia phuong",
  "bao ve an ninh trat tu o co so",
  "phong thu dan su",
  "khu vuc phong thu",
  "luc luong dan quan",
  "dan quan co dong",
  "dan quan tai cho",
  "tu ve co quan",
  "huan luyen dan quan",
  "nhiem vu quan su dia phuong"
];

const REGULAR_FORCE_KEYWORDS = [
  "luc luong thuong truc",
  "lltt",
  "can bo chien si",
  "quan nhan chuyen nghiep",
  "qncn",
  "si quan",
  "ha si quan",
  "binh si",
  "chien si moi",
  "don vi thuong truc",
  "doanh trai",
  "truc ban noi vu",
  "dieu lenh quan ly bo doi",
  "dieu lenh doi ngu",
  "che do sinh hoat trong ngay",
  "cong tac dang cong tac chinh tri trong quan doi",
  "ctd ctct",
  "chi huy don vi",
  "cap trung doi",
  "cap dai doi",
  "tieu doan",
  "trung doan"
];

const COMMON_KEYWORDS = [
  "giao duc chinh tri",
  "tu tuong ho chi minh",
  "chu nghia mac lenin",
  "duong loi quan su",
  "quoc phong toan dan",
  "bao ve to quoc",
  "phap luat",
  "ky luat",
  "truyen thong quan doi",
  "dan toc ton giao",
  "chinh sach",
  "nghi quyet",
  "van ban"
];

const textOf = (value: unknown): string => {
  if (!value) return "";
  if (Array.isArray(value)) return value.map(textOf).join(" ");
  if (typeof value === "object") return Object.values(value as Record<string, unknown>).map(textOf).join(" ");
  return String(value);
};

const countHits = (normalized: string, keywords: string[]): number =>
  keywords.reduce((sum, keyword) => sum + (` ${normalized} `.includes(` ${keyword} `) ? 1 : 0), 0);

/**
 * Phân loại để ưu tiên hiển thị, không sửa dữ liệu gốc.
 * Nội dung có dấu hiệu DQTV rõ ràng đứng trước; nội dung chính trị/pháp luật
 * phổ quát là phù hợp chung; nội dung thiên về tổ chức/sinh hoạt lực lượng
 * thường trực được gắn nhãn tham khảo và đưa xuống sau.
 */
export const classifyAudienceFit = (...parts: unknown[]): AudienceFit => {
  const normalized = normalizeSearchText(parts.map(textOf).join(" "));
  const dqtvHits = countHits(normalized, DQTV_KEYWORDS);
  const regularHits = countHits(normalized, REGULAR_FORCE_KEYWORDS);
  const commonHits = countHits(normalized, COMMON_KEYWORDS);

  if (dqtvHits > 0 && dqtvHits >= regularHits) return "dqtv";
  if (regularHits >= 2 || (regularHits > 0 && commonHits === 0)) return "regular_reference";
  return "common";
};

export const audiencePriority = (fit: AudienceFit): number =>
  fit === "dqtv" ? 0 : fit === "common" ? 1 : 2;

export const sortByAudiencePriority = <T,>(items: T[], classify: (item: T) => AudienceFit): T[] =>
  items
    .map((item, index) => ({ item, index, priority: audiencePriority(classify(item)) }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index)
    .map(entry => entry.item);

export const matchesAudienceFilter = (fit: AudienceFit, filter: AudienceFilter): boolean =>
  filter === "all" || filter === "priority" || fit === filter;

export const isDqtvTarget = (value: unknown): boolean => {
  const normalized = normalizeSearchText(textOf(value)).replace(/[^a-z0-9 ]/g, " ");
  return normalized.includes("dqtv") || normalized.includes("dan quan tu ve") || normalized.includes("dan quan");
};

export const isRegularForceTarget = (value: unknown): boolean => {
  const normalized = normalizeSearchText(textOf(value)).replace(/[^a-z0-9 ]/g, " ");
  return [
    "lltt",
    "luc luong thuong truc",
    "can bo qncn",
    "cb qncn",
    "qncn",
    "si quan",
    "sq"
  ].some(marker => ` ${normalized} `.includes(` ${marker} `));
};
