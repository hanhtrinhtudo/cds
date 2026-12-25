import { canonicalUnitName } from "./unitCatalog";
import { canonicalRole } from "./roleCatalog";

export const MILITIA_CATEGORIES = [
  { code: "first_year", label: "Chiến sĩ dân quân năm thứ nhất", shortLabel: "Năm thứ nhất", requiresVillage: true, villageOptional: false, isMilitia: true, aliases: ["năm thứ nhất", "nam thu nhat", "dân quân năm thứ nhất", "chiến sĩ năm thứ nhất", "csdq năm thứ nhất", "ntn"] },
  { code: "mobile", label: "Dân quân cơ động", shortLabel: "Cơ động", requiresVillage: true, villageOptional: false, isMilitia: true, aliases: ["cơ động", "co dong", "dqcd", "dqcđ"] },
  { code: "on_site", label: "Dân quân tại chỗ", shortLabel: "Tại chỗ", requiresVillage: true, villageOptional: false, isMilitia: true, aliases: ["tại chỗ", "tai cho", "dqtc"] },
  { code: "specialist", label: "Dân quân binh chủng", shortLabel: "Binh chủng", requiresVillage: true, villageOptional: false, isMilitia: true, aliases: ["binh chủng", "binh chung", "dqbc"] },
  { code: "standing_militia", label: "Dân quân thường trực", shortLabel: "DQ thường trực", requiresVillage: false, villageOptional: true, isMilitia: true, aliases: ["dân quân thường trực", "dan quan thuong truc", "dq thường trực", "dqtt"] },
  { code: "ban_chqs_standing", label: "Lực lượng thường trực Ban CHQS xã Yên Thế", shortLabel: "Ban CHQS thường trực", requiresVillage: false, villageOptional: false, isMilitia: false, aliases: ["lực lượng thường trực ban chqs xã yên thế", "lực lượng thường trực ban chqs", "thường trực ban chqs xã yên thế", "thường trực ban chqs", "ban chqs thường trực", "cán bộ ban chqs xã yên thế", "cán bộ ban chqs"] }
] as const;
export type MilitiaCategoryCode = (typeof MILITIA_CATEGORIES)[number]["code"];

// Khung chờ biên chế thật: không tạo người/tài khoản giả và không tính vào
// quân số hiện tại khi chưa có danh sách tiểu đội dân quân thường trực.
export const STANDING_MILITIA_PLAN = {
  categoryCode: "standing_militia",
  statusLabel: "Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách",
  currentStrength: 0,
  positions: ["Tiểu đội trưởng", "Tiểu đội phó", "Chiến sĩ"]
} as const;
export const VILLAGE_FORCE_CATEGORIES = MILITIA_CATEGORIES.filter(category => category.code !== "ban_chqs_standing");
export const forceGroupRequiresVillage = (value: unknown): boolean =>
  MILITIA_CATEGORIES.find(item => item.code === normalizeMilitiaCategory(value))?.requiresVillage ?? true;
export const forceGroupVillageOptional = (value: unknown): boolean =>
  MILITIA_CATEGORIES.find(item => item.code === normalizeMilitiaCategory(value))?.villageOptional ?? false;

export const FORCE_STATUSES = [
  { code: "active", label: "Đang phục vụ" },
  { code: "temporarily_absent", label: "Tạm vắng" },
  { code: "left_force", label: "Đã ra khỏi lực lượng" }
] as const;
export type ForceStatusCode = (typeof FORCE_STATUSES)[number]["code"];

export interface VillageCatalogItem {
  id: string;
  code: string;
  name: string;
  aliases?: string[];
  sortOrder: number;
  isPlaceholderName?: boolean;
}

// 12 tên thôn/bản thật do Ban CHQS xã Yên Thế xác nhận ngày 23/12/2026.
// YT12 là Thôn Đồng Tâm.
export const DEFAULT_VILLAGE_NAMES = [
  "Thôn Đề Nắm",
  "Thôn Hoàng Hoa Thám",
  "Thôn Phồn Xương",
  "Thôn Tân Hiệp",
  "Bản Đồng Thép",
  "Thôn Tam Hiệp",
  "Thôn Đồng Nhân",
  "Thôn Đồng Lạc",
  "Thôn Dầm Chúc",
  "Thôn Tân Sỏi",
  "Thôn Yên Cư",
  "Thôn Đồng Tâm"
] as const;

export const DEFAULT_VILLAGES: VillageCatalogItem[] = DEFAULT_VILLAGE_NAMES.map((name, index) => {
  const number = String(index + 1).padStart(2, "0");
  const shortName = name.replace(/^(Thôn|Bản)\s+/, "");
  return {
    id: `YT${number}`,
    code: `YT${number}`,
    name,
    aliases: [`Thôn ${number}`, `Bản ${number}`, `Thôn/bản ${index + 1}`, String(index + 1), shortName],
    sortOrder: index + 1,
    isPlaceholderName: false
  };
});

export const foldVietnamese = (value: unknown): string =>
  String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[–—_/.,;:()]+/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const compact = (value: unknown) => foldVietnamese(value).replace(/\s+/g, "");

export const normalizeMilitiaCategory = (value: unknown): MilitiaCategoryCode | null => {
  // Mã lưu trữ (first_year/on_site) phải khớp trực tiếp: foldVietnamese biến
  // gạch dưới thành khoảng trắng nên không so được với mã.
  const rawCode = String(value || "").trim().toLowerCase();
  const byCode = MILITIA_CATEGORIES.find(category => category.code === rawCode);
  if (byCode) return byCode.code;
  const folded = foldVietnamese(value);
  const packed = compact(value);
  if (!folded) return null;
  for (const category of MILITIA_CATEGORIES) {
    if (category.code === String(value||"").trim().toLowerCase() || category.code.replace(/_/g," ") === folded || foldVietnamese(category.label) === folded) return category.code;
    if (category.aliases.some(alias => foldVietnamese(alias) === folded || compact(alias) === packed)) return category.code;
  }
  if (folded.includes("ban chqs") && (folded.includes("thuong truc") || folded.includes("can bo"))) return "ban_chqs_standing";
  if (folded.includes("dan quan thuong truc") || packed === "dqtt") return "standing_militia";
  if (folded === "thuong truc") return null; // Mơ hồ giữa hai nhóm thường trực.
  if (folded.includes("nam thu nhat") || folded.includes("nam 1")) return "first_year";
  if (folded.includes("co dong")) return "mobile";
  if (folded.includes("tai cho")) return "on_site";
  if (folded.includes("binh chung")) return "specialist";
  return null;
};

export const militiaCategoryLabel = (value: unknown): string =>
  MILITIA_CATEGORIES.find(item => item.code === normalizeMilitiaCategory(value))?.label || "Chưa xác định đối tượng";

export const normalizeForceStatus = (value: unknown): ForceStatusCode => {
  // Mã lưu trữ (temporarily_absent/left_force) khớp trực tiếp trước khi fold.
  const rawCode = String(value || "").trim().toLowerCase();
  const byCode = FORCE_STATUSES.find(status => status.code === rawCode);
  if (byCode) return byCode.code;
  const folded = foldVietnamese(value);
  if (["temporarily absent", "tam vang", "vang mat", "tam nghi"].includes(folded) || folded.includes("tam vang")) return "temporarily_absent";
  if (["left force", "da ra khoi luc luong", "ra khoi luc luong", "nghi", "xuat ngu", "chuyen di"].includes(folded) || folded.includes("ra khoi")) return "left_force";
  return "active";
};

export const forceStatusLabel = (value: unknown): string =>
  FORCE_STATUSES.find(item => item.code === normalizeForceStatus(value))?.label || "Đang phục vụ";

export interface VillageResolution {
  village: VillageCatalogItem | null;
  confidence: number;
  suggestion?: VillageCatalogItem;
  reason?: string;
}

const editDistance = (a: string, b: string): number => {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return rows[a.length][b.length];
};

export const resolveVillage = (value: unknown, villages: VillageCatalogItem[] = DEFAULT_VILLAGES): VillageResolution => {
  const raw = String(value || "").trim();
  const folded = foldVietnamese(raw);
  const packed = compact(raw);
  if (!folded) return { village: null, confidence: 0, reason: "Thiếu thôn/bản" };

  const numberMatch = folded.match(/(?:thon|ban|thon ban|yt)?\s*0?([1-9]|1[0-2])$/);
  for (const village of villages) {
    const names = [village.id, village.code, village.name, ...(village.aliases || [])];
    if (names.some(name => foldVietnamese(name) === folded || compact(name) === packed)) {
      return { village, confidence: 1 };
    }
  }
  if (numberMatch && /^(thon|ban|yt|\d)/.test(folded)) {
    const village = villages[Number(numberMatch[1]) - 1];
    if (village) return { village, confidence: 0.98 };
  }

  const ranked = villages
    .map(village => {
      const candidates = [village.name, ...(village.aliases || [])].map(foldVietnamese);
      const distance = Math.min(...candidates.map(candidate => editDistance(folded, candidate)));
      const contains = candidates.some(candidate => candidate.includes(folded) || folded.includes(candidate));
      return { village, distance, contains };
    })
    .sort((a, b) => Number(b.contains) - Number(a.contains) || a.distance - b.distance);
  const best = ranked[0];
  if (best && (best.contains || best.distance <= 2)) {
    return {
      village: null,
      confidence: best.contains ? 0.82 : 0.72,
      suggestion: best.village,
      reason: `Chưa khớp danh mục; gợi ý ${best.village.name} (${best.village.code})`
    };
  }
  return { village: null, confidence: 0, reason: "Thôn/bản không thuộc danh mục 12 thôn/bản" };
};

export const villageName = (value: unknown, villages: VillageCatalogItem[] = DEFAULT_VILLAGES): string => {
  const resolved = resolveVillage(value, villages).village;
  return resolved?.name || String(value || "").trim() || "Chưa xác định thôn/bản";
};

export const generateUsername = (fullName: unknown): string =>
  foldVietnamese(fullName).replace(/[^a-z0-9]+/g, "");

export const normalizePhone = (value: unknown): string => String(value || "").replace(/[\s.-]/g, "").replace(/^\+84/, "0");

export type MilitiaImportField =
  | "fullName" | "username" | "temporaryPassword" | "unit" | "phone" | "birthYear"
  | "village" | "villageCode" | "militiaCategory" | "forceStatus" | "position"
  | "joinedForceAt" | "note" | "mustChangePassword" | "role";

export interface MilitiaImportRow {
  rowNumber: number;
  sourceSheet?: string;
  fullName: string;
  username: string;
  temporaryPassword: string;
  unit: string;
  phone: string;
  birthYear?: number;
  villageId: string;
  villageName: string;
  militiaCategory: MilitiaCategoryCode | "";
  militiaCategoryLabel: string;
  forceStatus: ForceStatusCode;
  position: string;
  joinedForceAt: string;
  note: string;
  mustChangePassword: boolean;
  role: string;
  errors: string[];
  warnings: string[];
}

export interface MilitiaImportSheet {
  name: string;
  table: string[][];
}

export interface MilitiaImportColumnMapping {
  columnIndex: number;
  header: string;
  field: MilitiaImportField | null;
  label: string;
}

export interface MilitiaImportSheetCandidate {
  name: string;
  headerRowNumber: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
}

export interface MilitiaImportAnalysis {
  rows: MilitiaImportRow[];
  sheetName: string;
  headerRowNumber: number;
  mappedColumns: MilitiaImportColumnMapping[];
  unmappedColumns: string[];
  missingColumns: string[];
  categoryCounts: Record<MilitiaCategoryCode, number>;
  validCount: number;
  invalidCount: number;
  warningCount: number;
  sheetCandidates: MilitiaImportSheetCandidate[];
}

const IMPORT_FIELD_LABELS: Record<MilitiaImportField, string> = {
  fullName: "Họ và tên",
  username: "Tên đăng nhập",
  temporaryPassword: "Mật khẩu tạm",
  unit: "Đơn vị",
  phone: "Số điện thoại",
  birthYear: "Năm sinh",
  village: "Thôn/bản",
  villageCode: "Mã thôn/bản",
  militiaCategory: "Nhóm lực lượng",
  forceStatus: "Trạng thái lực lượng",
  position: "Chức vụ/biên chế",
  joinedForceAt: "Ngày vào lực lượng",
  note: "Ghi chú",
  mustChangePassword: "Bắt buộc đổi mật khẩu lần đầu",
  role: "Vai trò"
};

const IMPORT_HEADER_ALIASES: Record<string, MilitiaImportField> = {
  hovaten: "fullName", hoten: "fullName", hodemvaten: "fullName", ten: "fullName",
  fullname: "fullName", name: "fullName",
  tendangnhap: "username", tendangnhapdexuat: "username", taikhoan: "username",
  tentaikhoan: "username", username: "username", user: "username", login: "username",
  matkhau: "temporaryPassword", matkhaubandau: "temporaryPassword",
  matkhautam: "temporaryPassword", matkhautamthoi: "temporaryPassword",
  password: "temporaryPassword", temporarypassword: "temporaryPassword",
  donvi: "unit", donvicongtac: "unit", unit: "unit", organization: "unit",
  organizationname: "unit",
  sodienthoai: "phone", dienthoai: "phone", phone: "phone", sdt: "phone",
  mobile: "phone",
  namsinh: "birthYear", birthyear: "birthYear", yearofbirth: "birthYear",
  thonban: "village", thon: "village", ban: "village", truquan: "village",
  village: "village", villagename: "village",
  mathonban: "villageCode", mathon: "villageCode", villageid: "villageCode",
  villagecode: "villageCode",
  doituong: "militiaCategory", doituongdanquan: "militiaCategory",
  nhomlucluong: "militiaCategory", nhom: "militiaCategory",
  loaidanquan: "militiaCategory", loai: "militiaCategory",
  category: "militiaCategory", militiacategory: "militiaCategory",
  trangthai: "forceStatus", trangthailucluong: "forceStatus",
  forcestatus: "forceStatus",
  chucvu: "position", bienche: "position", chucvubienche: "position",
  position: "position",
  ngayvaolucluong: "joinedForceAt", ngayvao: "joinedForceAt",
  joinedforceat: "joinedForceAt",
  ghichu: "note", note: "note",
  batbuocdoimatkhaulandau: "mustChangePassword",
  doimatkhaulandau: "mustChangePassword",
  mustchangepassword: "mustChangePassword",
  vaitro: "role", quyen: "role", role: "role"
};

const IGNORED_IMPORT_HEADERS = new Set([
  "stt", "sothutu", "kynhan", "chuky", "nguon", "vandecxacnhan", "trangthaitaikhoan", "accountstatus"
]);

const headerField = (value: unknown): MilitiaImportField | null => {
  const key = foldVietnamese(value).replace(/\s+/g, "");
  return IMPORT_HEADER_ALIASES[key] || null;
};

const isIgnoredImportHeader = (value: unknown): boolean =>
  IGNORED_IMPORT_HEADERS.has(foldVietnamese(value).replace(/\s+/g, ""));

interface DetectedImportHeader {
  rowIndex: number;
  score: number;
  mappings: MilitiaImportColumnMapping[];
  fields: Set<MilitiaImportField>;
}

const detectImportHeader = (table: string[][]): DetectedImportHeader => {
  const weights: Partial<Record<MilitiaImportField, number>> = {
    fullName: 6, village: 6, villageCode: 5, militiaCategory: 6,
    username: 3, temporaryPassword: 2, unit: 2, phone: 2, birthYear: 2,
    position: 1, forceStatus: 1, joinedForceAt: 1, note: 1, mustChangePassword: 1
  };
  let best: DetectedImportHeader | null = null;
  const scanLimit = Math.min(table.length, 50);
  for (let rowIndex = 0; rowIndex < scanLimit; rowIndex += 1) {
    const row = table[rowIndex] || [];
    const mappings = row.map((header, columnIndex) => {
      const field = headerField(header);
      return {
        columnIndex,
        header: String(header || "").trim(),
        field,
        label: field ? IMPORT_FIELD_LABELS[field] : String(header || "").trim()
      };
    });
    const fields = new Set(mappings.map(item => item.field).filter(Boolean) as MilitiaImportField[]);
    let score = Array.from(fields).reduce((sum, field) => sum + (weights[field] || 0), 0);
    // Hàng tiêu đề thật phải nhận diện được người và ít nhất một khóa phân loại.
    if (!fields.has("fullName")) score -= 8;
    if (!fields.has("village") && !fields.has("villageCode")) score -= 2;
    if (!fields.has("militiaCategory")) score -= 6;
    // Ưu tiên nhẹ hàng sớm hơn khi điểm bằng nhau, nhưng không coi dòng tiêu đề
    // văn bản/ghi chú ở đầu file bàn giao là hàng cột.
    score -= rowIndex * 0.01;
    if (!best || score > best.score) best = { rowIndex, score, mappings, fields };
  }
  if (best) return best;
  return { rowIndex: 0, score: 0, mappings: [], fields: new Set() };
};

export const parseDelimitedRows = (text: string): string[][] => {
  const source = text.replace(/^\uFEFF/, "");
  const firstContentLine = source.split(/\r?\n/).find(line => line.trim()) || "";
  const delimiter = firstContentLine.includes("\t") ? "\t" : firstContentLine.includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (char === '"') {
      if (quoted && next === '"') { cell += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell.trim()); cell = "";
      // Giữ dòng trống để số dòng xem trước khớp file gốc; bước kiểm tra sẽ bỏ qua.
      rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean) || rows.length) rows.push(row);
  while (rows.length && !rows[rows.length - 1].some(Boolean)) rows.pop();
  return rows;
};

const normalizeImportUsername = (value: unknown): string => String(value || "")
  .trim()
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d")
  .replace(/\s+/g, "")
  .replace(/[^a-z0-9._-]/g, "");

const parseImportBirthYear = (value: unknown): number | undefined => {
  const match = String(value || "").match(/(?:19|20)\d{2}/);
  if (!match) return undefined;
  const year = Number(match[0]);
  return year >= 1900 && year <= new Date().getFullYear() ? year : undefined;
};

const parseImportBoolean = (value: unknown, fallback = true): boolean => {
  const folded = foldVietnamese(value);
  if (!folded) return fallback;
  if (["false", "0", "khong", "no"].includes(folded)) return false;
  if (["true", "1", "co", "yes", "x", "bat buoc"].includes(folded)) return true;
  return fallback;
};

const isAllowedImportTemporaryPassword = (value: string): boolean =>
  value === "123456" || (value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value));

const analyzeMilitiaImportTable = (
  table: string[][],
  villages: VillageCatalogItem[] = DEFAULT_VILLAGES,
  existing: Array<{ username?: string; email?: string; phone?: string }> = [],
  sheetName = ""
): MilitiaImportAnalysis => {
  const detected = detectImportHeader(table);
  const headerRowIndex = detected.rowIndex;
  const mappings = detected.mappings;
  const existingUsernames = new Set(existing.flatMap(item => [item.username, item.email]).filter(Boolean).map(value => normalizeImportUsername(value)));
  const existingPhones = new Set(existing.map(item => normalizePhone(item.phone)).filter(Boolean));
  const seenUsernames = new Map<string, number>();
  const seenPhones = new Map<string, number>();
  const rows: MilitiaImportRow[] = [];

  for (let rowIndex = headerRowIndex + 1; rowIndex < table.length; rowIndex += 1) {
    const cells = table[rowIndex] || [];
    if (!cells.some(cell => String(cell || "").trim())) continue;
    const raw: Partial<Record<MilitiaImportField, string>> = {};
    mappings.forEach(mapping => {
      if (!mapping.field) return;
      const value = String(cells[mapping.columnIndex] || "").trim();
      // Không để cột trùng ghi đè dữ liệu đã có; mã thôn và tên thôn là hai trường riêng.
      if (value && !raw[mapping.field]) raw[mapping.field] = value;
    });
    const mappedValues = Object.values(raw).filter(Boolean);
    if (!mappedValues.length) continue;
    const foldedName = foldVietnamese(raw.fullName);
    // Bỏ dòng tổng kết/chân trang, nhưng vẫn báo lỗi dòng người thiếu trường bắt buộc.
    if (!raw.username && !raw.village && !raw.villageCode && !raw.militiaCategory &&
        ["tong", "tong cong", "tong so", "cong"].includes(foldedName)) continue;
    if (headerField(raw.fullName) === "fullName" && headerField(raw.militiaCategory) === "militiaCategory") continue;
    // Dòng khung biên chế chờ bổ sung trong mẫu tiểu đội 2027 chưa phải người thật.
    if (!raw.fullName && foldVietnamese(raw.note).includes("cho bo sung danh sach")) continue;

    const rowNumber = rowIndex + 1;
    const errors: string[] = [];
    const warnings: string[] = [];
    const fullName = raw.fullName || "";
    const birthYear = parseImportBirthYear(raw.birthYear);
    if (!fullName) errors.push("Thiếu họ và tên");
    if (raw.birthYear && !birthYear) errors.push(`Năm sinh không hợp lệ: ${raw.birthYear}`);
    const username = normalizeImportUsername(raw.username || generateUsername(fullName));
    if (!username) errors.push("Không tạo được tên đăng nhập");
    if (username && !/^[a-z0-9][a-z0-9._-]{2,}$/.test(username)) {
      errors.push("Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang");
    }
    const temporaryPassword = String(raw.temporaryPassword || "").trim();
    if (temporaryPassword && !isAllowedImportTemporaryPassword(temporaryPassword)) {
      errors.push("Mật khẩu tạm trong file phải là 123456 hoặc ít nhất 8 ký tự gồm chữ và số");
    }
    const unit = raw.unit ? canonicalUnitName(raw.unit) : "Ban CHQS xã Yên Thế";
    if (raw.unit && unit !== "Ban CHQS xã Yên Thế") {
      errors.push(`Đơn vị “${raw.unit}” không phải Ban CHQS xã Yên Thế`);
    }
    const phone = normalizePhone(raw.phone);
    if (phone && !/^0\d{8,10}$/.test(phone)) errors.push("Số điện thoại không đúng định dạng");
    // Số điện thoại trống chỉ là cảnh báo bổ sung hồ sơ, không chặn tạo tài khoản.
    if (!phone) warnings.push("Chưa có số điện thoại");

    const category = normalizeMilitiaCategory(raw.militiaCategory);
    if (!category) {
      errors.push(raw.militiaCategory
        ? `Nhóm lực lượng “${raw.militiaCategory}” không thuộc 6 nhóm chuẩn hoặc ghi chưa rõ hai nhóm thường trực`
        : "Thiếu nhóm lực lượng");
    }
    const villageByCode = raw.villageCode ? resolveVillage(raw.villageCode, villages) : null;
    const villageByName = raw.village ? resolveVillage(raw.village, villages) : null;
    let villageResolution = villageByCode?.village ? villageByCode : villageByName || villageByCode || resolveVillage("", villages);
    if (category === "ban_chqs_standing") {
      if (raw.village || raw.villageCode) warnings.push("Lực lượng thường trực Ban CHQS không quản lý theo thôn/bản; thôn/bản trong file đã được bỏ qua");
      villageResolution = resolveVillage("", villages);
    } else if (villageByCode?.village && villageByName?.village && villageByCode.village.id !== villageByName.village.id) {
      errors.push(`Mã thôn/bản ${raw.villageCode} không khớp thôn/bản “${raw.village}”`);
    } else if (!villageResolution.village) {
      const source = raw.village || raw.villageCode || "";
      if (source) {
        errors.push(`${villageResolution.reason || "Thôn/bản không hợp lệ"}: “${source}”`);
      } else if (category === "standing_militia") {
        warnings.push("Dân quân thường trực chưa ghi thôn/bản cư trú");
      } else {
        errors.push("Thiếu thôn/bản");
      }
    }
    // Vai trò tường minh qua catalog chung (admin/political_officer/instructor/
    // leader/member + alias). Thiếu cột vai trò mới suy từ chức vụ: chính trị
    // viên -> political_officer; chỉ huy (trưởng) -> leader.
    const explicitRole = raw.role ? canonicalRole(raw.role) : null;
    const positionFolded = foldVietnamese(raw.position);
    const role = explicitRole && explicitRole !== "guest"
      ? explicitRole
      : positionFolded.includes("chinh tri vien")
        ? "political_officer"
        : positionFolded.includes("chi huy")
          ? "leader"
          : "member";
    if (raw.role && (!explicitRole || explicitRole === "guest")) {
      errors.push(`Vai trò “${raw.role}” không hợp lệ`);
    }
    if (role !== "member" && category !== "ban_chqs_standing") {
      errors.push("Chỉ lực lượng thường trực Ban CHQS mới được cấp vai trò quản lý trong file nhập");
    }

    if (username && existingUsernames.has(username)) errors.push("Tên đăng nhập đã tồn tại");
    if (phone && existingPhones.has(phone)) errors.push("Số điện thoại đã tồn tại");
    if (username && seenUsernames.has(username)) errors.push(`Tên đăng nhập trùng với dòng ${seenUsernames.get(username)}`);
    if (phone && seenPhones.has(phone)) errors.push(`Số điện thoại trùng với dòng ${seenPhones.get(phone)}`);
    if (username && !seenUsernames.has(username)) seenUsernames.set(username, rowNumber);
    if (phone && !seenPhones.has(phone)) seenPhones.set(phone, rowNumber);

    rows.push({
      rowNumber,
      sourceSheet: sheetName || undefined,
      fullName,
      username,
      temporaryPassword,
      unit,
      phone,
      birthYear,
      villageId: villageResolution.village?.id || "",
      villageName: villageResolution.village?.name || (category === "ban_chqs_standing" ? "" : raw.village || raw.villageCode || ""),
      militiaCategory: category || "",
      militiaCategoryLabel: category ? militiaCategoryLabel(category) : raw.militiaCategory || "",
      forceStatus: normalizeForceStatus(raw.forceStatus),
      position: raw.position || "",
      joinedForceAt: raw.joinedForceAt || "",
      note: raw.note || "",
      mustChangePassword: parseImportBoolean(raw.mustChangePassword, true),
      role,
      errors,
      warnings
    });
  }

  const mappedColumns = mappings.filter(item => item.field);
  const unmappedColumns = mappings
    .filter(item => item.header && !item.field && !isIgnoredImportHeader(item.header))
    .map(item => item.header);
  const missingColumns: string[] = [];
  if (!detected.fields.has("fullName")) missingColumns.push(IMPORT_FIELD_LABELS.fullName);
  if (!detected.fields.has("village") && !detected.fields.has("villageCode") &&
      rows.some(row => forceGroupRequiresVillage(row.militiaCategory))) missingColumns.push(IMPORT_FIELD_LABELS.village);
  if (!detected.fields.has("militiaCategory")) missingColumns.push(IMPORT_FIELD_LABELS.militiaCategory);
  const categoryCounts = Object.fromEntries(MILITIA_CATEGORIES.map(category => [
    category.code,
    rows.filter(row => row.errors.length === 0 && row.militiaCategory === category.code).length
  ])) as Record<MilitiaCategoryCode, number>;

  return {
    rows,
    sheetName,
    headerRowNumber: headerRowIndex + 1,
    mappedColumns,
    unmappedColumns,
    missingColumns,
    categoryCounts,
    validCount: rows.filter(row => row.errors.length === 0).length,
    invalidCount: rows.filter(row => row.errors.length > 0).length,
    warningCount: rows.filter(row => row.warnings.length > 0).length,
    sheetCandidates: []
  };
};

export const analyzeMilitiaImportSheets = (
  sheets: MilitiaImportSheet[],
  villages: VillageCatalogItem[] = DEFAULT_VILLAGES,
  existing: Array<{ username?: string; email?: string; phone?: string }> = []
): MilitiaImportAnalysis => {
  const analyses = sheets
    .filter(sheet => sheet.table.some(row => row.some(cell => String(cell || "").trim())))
    .map(sheet => analyzeMilitiaImportTable(sheet.table, villages, existing, sheet.name));
  if (!analyses.length) {
    return {
      rows: [], sheetName: "", headerRowNumber: 0, mappedColumns: [], unmappedColumns: [],
      missingColumns: [IMPORT_FIELD_LABELS.fullName, IMPORT_FIELD_LABELS.village, IMPORT_FIELD_LABELS.militiaCategory],
      categoryCounts: { first_year: 0, mobile: 0, on_site: 0, specialist: 0, standing_militia: 0, ban_chqs_standing: 0 },
      validCount: 0, invalidCount: 0, warningCount: 0, sheetCandidates: []
    };
  }
  const ranked = analyses.map((analysis, index) => ({ analysis, index })).sort((a, b) =>
    b.analysis.validCount - a.analysis.validCount ||
    b.analysis.rows.length - a.analysis.rows.length ||
    a.analysis.missingColumns.length - b.analysis.missingColumns.length ||
    a.index - b.index
  );
  const selected = ranked[0].analysis;
  selected.sheetCandidates = analyses.map(analysis => ({
    name: analysis.sheetName,
    headerRowNumber: analysis.headerRowNumber,
    totalRows: analysis.rows.length,
    validRows: analysis.validCount,
    invalidRows: analysis.invalidCount
  }));
  return selected;
};

export const validateMilitiaImport = (
  table: string[][],
  villages: VillageCatalogItem[] = DEFAULT_VILLAGES,
  existing: Array<{ username?: string; email?: string; phone?: string }> = []
): MilitiaImportRow[] => analyzeMilitiaImportTable(table, villages, existing).rows;

export interface MilitiaPersonLike {
  unitId?: string;
  organizationName?: string;
  villageId?: string;
  village?: string;
  militiaCategory?: string;
  forceStatus?: string;
  role?: string;
}

export const isMilitiaPerson = (person: MilitiaPersonLike): boolean =>
  Boolean(person.villageId || person.village || person.militiaCategory) &&
  canonicalUnitName(person.organizationName || person.unitId) === "Ban CHQS xã Yên Thế";

export const buildMilitiaMatrix = <T extends MilitiaPersonLike>(people: T[], villages: VillageCatalogItem[] = DEFAULT_VILLAGES) => {
  const militia = people.filter(isMilitiaPerson);
  const matrix = villages.map(village => {
    const villagePeople = militia.filter(person => resolveVillage(person.villageId || person.village, villages).village?.id === village.id);
    const byCategory = Object.fromEntries(VILLAGE_FORCE_CATEGORIES.map(category => [
      category.code,
      villagePeople.filter(person => normalizeMilitiaCategory(person.militiaCategory) === category.code).length
    ])) as Record<MilitiaCategoryCode, number>;
    return { village, total: Object.values(byCategory).reduce((sum, value) => sum + value, 0), byCategory };
  });
  const byCategory = Object.fromEntries(MILITIA_CATEGORIES.map(category => [
    category.code,
    militia.filter(person => normalizeMilitiaCategory(person.militiaCategory) === category.code).length
  ])) as Record<MilitiaCategoryCode, number>;
  const byStatus = Object.fromEntries(FORCE_STATUSES.map(status => [
    status.code,
    militia.filter(person => normalizeForceStatus(person.forceStatus) === status.code).length
  ])) as Record<ForceStatusCode, number>;
  return {
    total: militia.length,
    villageTotal: matrix.reduce((sum, row) => sum + row.total, 0),
    noVillageTotal: militia.filter(person => !resolveVillage(person.villageId || person.village, villages).village).length,
    matrix, byCategory, byStatus
  };
};

export const canManageMilitiaForce = (actor: {
  role?: string;
  unitId?: string;
  organizationName?: string;
  managementScopes?: string[];
  accountStatus?: string;
} | null | undefined): boolean => {
  if (!actor || (actor.accountStatus && actor.accountStatus !== "active")) return false;
  const role = canonicalRole(actor.role);
  if (role !== "admin" && role !== "political_officer" && role !== "leader") return false;
  if (actor.managementScopes?.includes("militia_yen_the") || actor.managementScopes?.includes("ban_chqs_yen_the")) return true;
  return canonicalUnitName(actor.organizationName || actor.unitId) === "Ban CHQS xã Yên Thế";
};

export const canViewMilitiaPerson = (
  actor: { id?: string; role?: string; unitId?: string; organizationName?: string; managementScopes?: string[]; accountStatus?: string } | null | undefined,
  target: MilitiaPersonLike & { id?: string }
): boolean => Boolean(actor && target.id && actor.id === target.id) || canManageMilitiaForce(actor);
