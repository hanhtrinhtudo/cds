import { canonicalUnitName } from "./unitCatalog";

export const MILITIA_CATEGORIES = [
  { code: "first_year", label: "Chiến sĩ dân quân năm thứ nhất", shortLabel: "Năm thứ nhất", aliases: ["năm thứ nhất", "nam thu nhat", "dân quân năm thứ nhất", "chiến sĩ năm thứ nhất", "csdq năm thứ nhất", "ntn"] },
  { code: "mobile", label: "Dân quân cơ động", shortLabel: "Cơ động", aliases: ["cơ động", "co dong", "dqcd", "dqcđ"] },
  { code: "on_site", label: "Dân quân tại chỗ", shortLabel: "Tại chỗ", aliases: ["tại chỗ", "tai cho", "dqtc"] },
  { code: "specialist", label: "Dân quân binh chủng", shortLabel: "Binh chủng", aliases: ["binh chủng", "binh chung", "dqbc"] }
] as const;
export type MilitiaCategoryCode = (typeof MILITIA_CATEGORIES)[number]["code"];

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

// 11 tên thật do Ban CHQS xã Yên Thế cung cấp ngày 23/12/2026.
// Vị trí YT12 còn chờ bổ sung tên thôn/bản thứ 12; không tự đặt tên.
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
  "Thôn/bản 12 (chờ bổ sung tên)"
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
    isPlaceholderName: index === 11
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

export const generateUsername = (fullName: unknown, birthYear?: unknown): string => {
  const parts = foldVietnamese(fullName).split(" ").filter(Boolean);
  if (!parts.length) return "";
  const given = parts[parts.length - 1];
  const initials = parts.slice(0, -1).map(part => part[0]).join("");
  const year = String(birthYear || "").trim();
  return `${given}${initials}${/^\d{4}$/.test(year) ? year.slice(-2) : ""}`.replace(/[^a-z0-9.]/g, "");
};

export const normalizePhone = (value: unknown): string => String(value || "").replace(/[\s.-]/g, "").replace(/^\+84/, "0");

export interface MilitiaImportRow {
  rowNumber: number;
  fullName: string;
  username: string;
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
  errors: string[];
  warnings: string[];
}

const headerKey = (value: string): string => {
  const folded = foldVietnamese(value).replace(/\s+/g, "");
  const map: Record<string, string> = {
    hovaten: "fullName", hoten: "fullName", fullname: "fullName", name: "fullName",
    tendangnhap: "username", taikhoan: "username", username: "username",
    sodienthoai: "phone", dienthoai: "phone", phone: "phone", sdt: "phone",
    namsinh: "birthYear", birthyear: "birthYear",
    thonban: "village", thon: "village", ban: "village", village: "village", villageid: "village", mathonban: "village",
    doituong: "militiaCategory", doituongdanquan: "militiaCategory", loaidanquan: "militiaCategory", militiaCategory: "militiaCategory",
    trangthai: "forceStatus", trangthailucluong: "forceStatus", forcestatus: "forceStatus",
    chucvu: "position", bienche: "position", chucvubienche: "position", position: "position",
    ngayvaolucluong: "joinedForceAt", ngayvao: "joinedForceAt", joinedforceat: "joinedForceAt",
    ghichu: "note", note: "note"
  };
  return map[folded] || folded;
};

export const parseDelimitedRows = (text: string): string[][] => {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] || "";
  const delimiter = firstLine.includes("\t") ? "\t" : firstLine.includes(";") ? ";" : ",";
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
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
};

export const validateMilitiaImport = (
  table: string[][],
  villages: VillageCatalogItem[] = DEFAULT_VILLAGES,
  existing: Array<{ username?: string; email?: string; phone?: string }> = []
): MilitiaImportRow[] => {
  if (!table.length) return [];
  const headers = table[0].map(headerKey);
  const existingUsernames = new Set(existing.flatMap(item => [item.username, item.email]).filter(Boolean).map(value => foldVietnamese(value)));
  const existingPhones = new Set(existing.map(item => normalizePhone(item.phone)).filter(Boolean));
  const seenUsernames = new Map<string, number>();
  const seenPhones = new Map<string, number>();

  return table.slice(1).filter(row => row.some(Boolean)).map((cells, index) => {
    const raw: Record<string, string> = {};
    headers.forEach((header, column) => { raw[header] = String(cells[column] || "").trim(); });
    const errors: string[] = [];
    const warnings: string[] = [];
    const fullName = raw.fullName || "";
    const birthYearNumber = raw.birthYear ? Number(raw.birthYear) : undefined;
    const birthYear = birthYearNumber && birthYearNumber >= 1900 && birthYearNumber <= new Date().getFullYear() ? birthYearNumber : undefined;
    if (!fullName) errors.push("Thiếu họ và tên");
    if (raw.birthYear && !birthYear) errors.push("Năm sinh không hợp lệ");
    const username = foldVietnamese(raw.username || generateUsername(fullName, birthYear)).replace(/\s+/g, "");
    if (!username) errors.push("Không tạo được tên đăng nhập");
    if (username && !/^[a-z0-9][a-z0-9._-]{2,}$/.test(username)) errors.push("Tên đăng nhập chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang");
    const phone = normalizePhone(raw.phone);
    if (phone && !/^0\d{8,10}$/.test(phone)) errors.push("Số điện thoại không đúng định dạng");
    if (!phone) warnings.push("Chưa có số điện thoại");

    const villageResolution = resolveVillage(raw.village, villages);
    if (!villageResolution.village) errors.push(villageResolution.reason || "Thôn/bản không hợp lệ");
    const category = normalizeMilitiaCategory(raw.militiaCategory);
    if (!category) errors.push("Đối tượng dân quân không thuộc 4 loại chuẩn");

    if (username && existingUsernames.has(username)) errors.push("Tên đăng nhập đã tồn tại");
    if (phone && existingPhones.has(phone)) errors.push("Số điện thoại đã tồn tại");
    if (username && seenUsernames.has(username)) errors.push(`Tên đăng nhập trùng với dòng ${seenUsernames.get(username)}`);
    if (phone && seenPhones.has(phone)) errors.push(`Số điện thoại trùng với dòng ${seenPhones.get(phone)}`);
    if (username && !seenUsernames.has(username)) seenUsernames.set(username, index + 2);
    if (phone && !seenPhones.has(phone)) seenPhones.set(phone, index + 2);

    return {
      rowNumber: index + 2,
      fullName,
      username,
      phone,
      birthYear,
      villageId: villageResolution.village?.id || "",
      villageName: villageResolution.village?.name || raw.village || "",
      militiaCategory: category || "",
      militiaCategoryLabel: category ? militiaCategoryLabel(category) : raw.militiaCategory || "",
      forceStatus: normalizeForceStatus(raw.forceStatus),
      position: raw.position || "",
      joinedForceAt: raw.joinedForceAt || "",
      note: raw.note || "",
      errors,
      warnings
    };
  });
};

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
    const byCategory = Object.fromEntries(MILITIA_CATEGORIES.map(category => [
      category.code,
      villagePeople.filter(person => normalizeMilitiaCategory(person.militiaCategory) === category.code).length
    ])) as Record<MilitiaCategoryCode, number>;
    return { village, total: villagePeople.length, byCategory };
  });
  const byCategory = Object.fromEntries(MILITIA_CATEGORIES.map(category => [
    category.code,
    militia.filter(person => normalizeMilitiaCategory(person.militiaCategory) === category.code).length
  ])) as Record<MilitiaCategoryCode, number>;
  const byStatus = Object.fromEntries(FORCE_STATUSES.map(status => [
    status.code,
    militia.filter(person => normalizeForceStatus(person.forceStatus) === status.code).length
  ])) as Record<ForceStatusCode, number>;
  return { total: militia.length, matrix, byCategory, byStatus };
};

export const canManageMilitiaForce = (actor: {
  role?: string;
  unitId?: string;
  organizationName?: string;
  managementScopes?: string[];
  accountStatus?: string;
} | null | undefined): boolean => {
  if (!actor || (actor.accountStatus && actor.accountStatus !== "active")) return false;
  const role = String(actor.role || "").toLowerCase();
  if (!["admin", "political_officer", "chi-huy", "chi_huy", "leader"].includes(role)) return false;
  if (actor.managementScopes?.includes("militia_yen_the") || actor.managementScopes?.includes("ban_chqs_yen_the")) return true;
  return canonicalUnitName(actor.organizationName || actor.unitId) === "Ban CHQS xã Yên Thế";
};

export const canViewMilitiaPerson = (
  actor: { id?: string; role?: string; unitId?: string; organizationName?: string; managementScopes?: string[]; accountStatus?: string } | null | undefined,
  target: MilitiaPersonLike & { id?: string }
): boolean => Boolean(actor && target.id && actor.id === target.id) || canManageMilitiaForce(actor);
