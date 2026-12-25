import {
  displayPersonName,
  displayUnitName,
  normalizePercentValue,
  normalizeSearchText
} from "./display";

/**
 * Logic thuần cho bảng xếp hạng: chuẩn hoá hàng dữ liệu (kể cả khóa viết hoa
 * từ nguồn thi thử), phạm vi tất cả/đơn vị và quyền riêng tư phía giao diện.
 *
 * Lưu ý: ẩn họ tên ở giao diện chỉ là lớp tối thiểu khi chính sách chưa chốt;
 * máy chủ vẫn cần trả dữ liệu đã ẩn danh theo vai trò để không lộ danh sách đầy đủ.
 */

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  fullName: string;
  unitId: string;
  unitName: string;
  /** Tên đơn vị gốc từ nguồn, dùng để khớp phạm vi đơn vị trước khi chuẩn hoá nhãn. */
  rawUnitName: string;
  points: number;
  attempts: number;
  completionRate: number;
  badge: string;
  /** Khóa nhận diện bản thân (id/tài khoản/email/họ tên đã chuẩn hoá), không hiển thị. */
  identityKeys: string[];
  isSelf?: boolean;
}

export interface MockLeaderboardResult {
  ok: boolean;
  scope: "user" | "unit";
  bank: string;
  items: any[];
  /** Nguồn thi thử chưa mở bảng xếp hạng: phân biệt với "đã mở nhưng chưa có kết quả". */
  unsupported: boolean;
  apiSource: "mock";
  errorCode?: string;
  [key: string]: unknown;
}

const lowerKeyMap = (entry: any): Record<string, any> => {
  const map: Record<string, any> = {};
  if (entry && typeof entry === "object") {
    Object.entries(entry).forEach(([key, value]) => {
      map[key.toLocaleLowerCase("vi")] = value;
    });
  }
  return map;
};

const pick = (map: Record<string, any>, keys: string[]): any => {
  for (const key of keys) {
    const value = map[key.toLocaleLowerCase("vi")];
    if (value !== undefined && value !== null && String(value).trim() !== "") return value;
  }
  return undefined;
};

export const extractLeaderboardRows = (payload: any): any[] => {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const direct = [payload.items, payload.rankings, payload.leaderboard, payload.results, payload.rows, payload.itemsUser];
  const nested = [payload.data?.items, payload.data?.rankings, payload.data?.leaderboard, payload.data?.results, payload.data?.rows, payload.data];
  const found = [...direct, ...nested].find(Array.isArray);
  return Array.isArray(found) ? found : [];
};

export const normalizeLeaderboardRow = (entry: any, index: number): LeaderboardEntry => {
  const map = lowerKeyMap(entry);
  const rawUnit = String(pick(map, ["userUnit", "unitName", "unit", "donVi", "don_vi"]) || "");
  const rawName = pick(map, ["fullName", "name", "displayName", "hoTen", "ho_ten", "userName"]);
  const username = pick(map, ["username", "account", "email"]);
  const explicitPct = pick(map, ["pct", "percent", "scorePct", "avgPct", "percentAvg", "bestPct"]);
  const rawScore = pick(map, ["score", "points", "correct"]);
  const rawTotal = Number(pick(map, ["total", "totalQuestions"]) || 0);
  // Nguồn thi thử có thể chỉ ghi số câu đúng/tổng số câu thay vì phần trăm.
  const pct = explicitPct ?? (
    rawScore !== undefined && rawTotal > 0 && Number(rawScore) <= rawTotal
      ? (Number(rawScore) / rawTotal) * 100
      : rawScore
  );
  const attempts = Number(pick(map, ["attempts", "attemptsUsed", "count", "soLuot"]) || 0);
  const userId = String(pick(map, ["userId", "id", "username", "account", "email"]) || `remote_${index}`);
  const identityKeys = [userId, username, rawName]
    .filter(value => value !== undefined && value !== null && String(value).trim())
    .map(value => normalizeSearchText(value));
  return {
    rank: Number(pick(map, ["rank", "position", "stt"]) || index + 1),
    userId,
    fullName: displayPersonName(rawName, username),
    unitId: String(pick(map, ["unitId", "userUnit", "unit"]) || ""),
    unitName: displayUnitName(rawUnit),
    rawUnitName: rawUnit,
    points: normalizePercentValue(pct),
    attempts: Number.isFinite(attempts) ? attempts : 0,
    completionRate: normalizePercentValue(pick(map, ["completionPct", "completionRate"]) ?? pct),
    badge: `${Number.isFinite(attempts) ? attempts : 0} lượt`,
    identityKeys
  };
};

/**
 * Chuẩn hoá phản hồi bảng xếp hạng thi thử.
 * Nguồn chưa hỗ trợ (không có danh sách, trả lỗi unknown_action, hoặc trả
 * nội dung không phải JSON) được đánh dấu unsupported rõ ràng thay vì
 * giả vờ là bảng trống; danh sách rỗng hợp lệ vẫn là supported.
 */
export const normalizeMockLeaderboardPayload = (
  payload: unknown,
  params: { bank?: string; scope: "user" | "unit" }
): MockLeaderboardResult => {
  const source = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const items = extractLeaderboardRows(source);
  const hasItemsField = ["items", "rows", "results", "rankings", "leaderboard"]
    .some(key => Array.isArray(source[key]));
  const errorText = String(source.error || source.message || "");
  const unsupported =
    source.ok === false ||
    source.success === false ||
    typeof source.transportResponse === "string" ||
    /unknown|unsupported|not.?support|leaderboard/i.test(errorText) ||
    (!hasItemsField && source.ok === undefined && source.success === undefined);
  return {
    ...source,
    ok: !unsupported,
    scope: params.scope,
    bank: params.bank || "",
    items: unsupported ? [] : items,
    unsupported,
    apiSource: "mock",
    errorCode: unsupported ? (errorText || "leaderboard_unsupported") : undefined
  };
};

/**
 * Phạm vi đơn vị là tập con lọc từ cùng một danh sách tất cả học viên,
 * nên "Tất cả học viên" luôn là tập cha của phạm vi đơn vị.
 */
export const selectLeaderboardScope = (
  entries: LeaderboardEntry[],
  scope: "overall" | "unit",
  unitMatchers: Array<string | undefined>
): LeaderboardEntry[] => {
  if (scope === "overall") return [...entries];
  const matchers = unitMatchers
    .filter(value => value && String(value).trim())
    .map(value => normalizeSearchText(value));
  return entries.filter(entry =>
    matchers.includes(normalizeSearchText(entry.unitId)) ||
    matchers.includes(normalizeSearchText(entry.rawUnitName)) ||
    matchers.includes(normalizeSearchText(entry.unitName))
  );
};

export interface RankingPrivacyOptions {
  /** Vai trò quản lý (quản trị/chính trị viên/giảng viên/lãnh đạo) xem đầy đủ. */
  isManagement: boolean;
  /** Khóa nhận diện chắc chắn của chính người đang xem: id, tài khoản, email. */
  selfKeys: Array<string | undefined>;
  /** Họ tên chỉ dùng dự phòng khi nguồn không trả id/tài khoản (khớp tối đa một hàng). */
  selfName?: string;
  /** Số vị trí đầu tối đa học viên được xem (đã ẩn danh người khác). */
  limit?: number;
}

/**
 * Quyền riêng tư tối thiểu phía giao diện khi chính sách công khai họ tên
 * chưa chốt: học viên chỉ thấy tối đa `limit` vị trí đầu với họ tên người
 * khác đã ẩn, cộng vị trí của chính mình (kể cả ngoài nhóm đầu).
 * Vai trò quản lý giữ nguyên danh sách đầy đủ.
 */
export const applyRankingPrivacy = (
  entries: LeaderboardEntry[],
  options: RankingPrivacyOptions
): LeaderboardEntry[] => {
  const selfKeys = new Set(
    options.selfKeys
      .filter(value => value && String(value).trim())
      .map(value => normalizeSearchText(value))
  );
  const selfNameKey = options.selfName ? normalizeSearchText(options.selfName) : "";
  const hasStrongMatch = entries.some(entry => entry.identityKeys.some(key => selfKeys.has(key)));
  let nameMatchUsed = false;
  const marked = entries.map(entry => {
    let isSelf = entry.identityKeys.some(key => selfKeys.has(key));
    if (!isSelf && !hasStrongMatch && selfNameKey && !nameMatchUsed && entry.identityKeys.includes(selfNameKey)) {
      isSelf = true;
      nameMatchUsed = true;
    }
    return { ...entry, isSelf };
  });
  if (options.isManagement) return marked;

  const limit = Math.max(1, options.limit ?? 10);
  const visible = marked.slice(0, limit).map(entry =>
    entry.isSelf ? entry : { ...entry, fullName: "Học viên ẩn danh" }
  );
  const selfEntry = marked.find(entry => entry.isSelf);
  if (selfEntry && !visible.some(entry => entry.isSelf)) visible.push(selfEntry);
  return visible;
};
