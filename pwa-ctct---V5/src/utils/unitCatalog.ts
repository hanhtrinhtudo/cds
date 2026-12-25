export const UNKNOWN_UNIT_NAME = "Chưa xác định đơn vị";

export const CANONICAL_UNITS = [
  "Phòng Tham mưu",
  "Phòng Chính trị",
  "Phòng HC-KT",
  "Ban CHQS xã Yên Thế"
] as const;

export type CanonicalUnitName = (typeof CANONICAL_UNITS)[number];
export type UnitCatalogName = CanonicalUnitName | typeof UNKNOWN_UNIT_NAME;

export const UNIT_CATALOG_OPTIONS: UnitCatalogName[] = [...CANONICAL_UNITS, UNKNOWN_UNIT_NAME];

const foldUnitText = (value: unknown): string =>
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

/**
 * Chuẩn hóa mọi cách ghi cũ của 3 phòng Ban CHPTKV3 và Ban CHQS xã Yên Thế.
 * Giá trị không nhận diện được không tạo đơn vị mới mà gom vào nhóm chờ admin xử lý.
 */
export const canonicalUnitName = (value: unknown): UnitCatalogName => {
  const raw = String(value || "").trim();
  const folded = foldUnitText(raw);
  const compact = folded.replace(/\s+/g, "");

  if (compact.includes("thammuu") || folded.includes("tham muu")) return "Phòng Tham mưu";

  if (compact.includes("chinhtri") || folded.includes("chinh tri")) return "Phòng Chính trị";

  if (compact.includes("hckt") || compact.includes("haucan")) return "Phòng HC-KT";

  if (
    [
      "orgyenthe",
      "orgbchqsxa",
      "banchqsxayenthe",
      "bchqsxayenthe",
      "banchihuyquansuxayenthe",
      "banchqsxa",
      "bchqsxa"
    ].includes(compact) ||
    folded === "ban chqs xa yen the" ||
    folded === "ban chi huy quan su xa yen the"
  ) return "Ban CHQS xã Yên Thế";

  return UNKNOWN_UNIT_NAME;
};

export const isCanonicalUnitName = (value: unknown): value is CanonicalUnitName =>
  (CANONICAL_UNITS as readonly string[]).includes(String(value || ""));

export const resolveUserUnitName = (
  user: { unitId?: unknown; organizationName?: unknown; organizationId?: unknown } | null | undefined,
  units: Array<{ id: string; name: string }> = []
): UnitCatalogName => {
  const unitById = units.find(unit => unit.id === String(user?.unitId || ""));
  const candidates = [unitById?.name, user?.organizationName, user?.organizationId, user?.unitId];
  for (const candidate of candidates) {
    const canonical = canonicalUnitName(candidate);
    if (canonical !== UNKNOWN_UNIT_NAME) return canonical;
  }
  return UNKNOWN_UNIT_NAME;
};

export const groupCanonicalUnitStats = <T>(
  items: T[],
  getUnit: (item: T) => unknown
): Array<{ name: UnitCatalogName; count: number }> => {
  const counts = new Map<UnitCatalogName, number>(UNIT_CATALOG_OPTIONS.map(name => [name, 0]));
  items.forEach(item => {
    const name = canonicalUnitName(getUnit(item));
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  return UNIT_CATALOG_OPTIONS.map(name => ({ name, count: counts.get(name) || 0 }));
};
