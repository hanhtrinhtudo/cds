import { supabase } from "../supabaseClient";
import { DEFAULT_VILLAGES, VillageCatalogItem } from "../../utils/militiaCatalog";

/**
 * Danh mục thôn/bản (village_catalog) và lịch sử biến động lực lượng
 * (militia_force_history). Bảng do phần migration cuối schema.sql tạo:
 * 12 mã ổn định YT01..YT12 với đủ 12 tên thật do Ban CHQS xã Yên Thế
 * xác nhận; YT12 là Thôn Đồng Tâm.
 *
 * Khi bảng chưa được migration, đọc danh mục trả về DEFAULT_VILLAGES để
 * giao diện/báo cáo vẫn đủ 12 mã; ghi tên thôn thì lỗi rõ ràng.
 */

export interface ForceHistoryEntry {
  id: string;
  userId: string;
  changedBy?: string;
  fromVillageId?: string;
  toVillageId?: string;
  fromCategory?: string;
  toCategory?: string;
  fromStatus?: string;
  toStatus?: string;
  note?: string;
  changedAt: string;
}

const isMissingTableError = (error: any): boolean =>
  !!error &&
  (error.code === "42P01" ||
    error.code === "PGRST205" ||
    /relation .* does not exist|schema cache|could not find the table/i.test(
      String(error.message || "")
    ));

const mapDbVillage = (row: any): VillageCatalogItem => ({
  id: row.id,
  code: row.code || row.id,
  name: row.name,
  aliases: Array.isArray(row.aliases) ? row.aliases : undefined,
  sortOrder: Number(row.sort_order) || 999,
  isPlaceholderName: !!row.is_placeholder_name
});

/** Ghép dữ liệu DB lên danh mục chuẩn: luôn đủ 12 mã, tên thật trong DB được ưu tiên.
 * Dòng cũ còn tên chờ (ví dụ YT12 trước khi xác nhận Đồng Tâm) được thay bằng
 * tên chuẩn để giao diện/báo cáo không tiếp tục cảnh báo thiếu tên. */
const mergeVillages = (rows: VillageCatalogItem[]): VillageCatalogItem[] => {
  const byCode = new Map(rows.map(row => [row.code, row]));
  return DEFAULT_VILLAGES.map(item => {
    const stored = byCode.get(item.code);
    if (!stored) return item;
    const storedIsPlaceholder = stored.isPlaceholderName || /^Thôn\/bản \d{2}(?:\s*\(chờ bổ sung tên\))?$/.test(stored.name);
    if (storedIsPlaceholder && !item.isPlaceholderName) {
      return {
        ...item,
        aliases: Array.from(new Set([...(item.aliases || []), ...(stored.aliases || [])])),
        isPlaceholderName: false
      };
    }
    return {
      ...item,
      ...stored,
      aliases: stored.aliases?.length ? stored.aliases : item.aliases
    };
  }).sort((a, b) => a.sortOrder - b.sortOrder);
};

export const militiaRepository = {
  async getVillages(): Promise<VillageCatalogItem[]> {
    const { data, error } = await supabase
      .from("village_catalog")
      .select("id,code,name,aliases,sort_order,is_placeholder_name")
      .order("sort_order", { ascending: true });

    if (error) {
      if (isMissingTableError(error)) return [...DEFAULT_VILLAGES];
      throw new Error(`Failed to fetch villages: ${error.message}`);
    }
    return mergeVillages((data || []).map(mapDbVillage));
  },

  /**
   * Đổi tên thôn theo mã ổn định khi danh mục hành chính thay đổi.
   * Upsert theo id để chạy được cả khi dòng seed chưa có; mã ngoài
   * YT01..YT12 bị chặn ở tầng server trước khi gọi hàm này.
   */
  async renameVillage(id: string, name: string): Promise<VillageCatalogItem> {
    const fallback = DEFAULT_VILLAGES.find(item => item.id === id);
    const row = {
      id,
      code: id,
      name,
      aliases: fallback?.aliases || [],
      sort_order: fallback?.sortOrder || 999,
      is_placeholder_name: false,
      updated_at: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from("village_catalog")
      .upsert([row], { onConflict: "id" })
      .select("id,code,name,aliases,sort_order,is_placeholder_name")
      .single();

    if (error) {
      if (isMissingTableError(error)) {
        throw new Error(
          "Bảng village_catalog chưa được tạo. Hãy chạy phần migration quản lý dân quân ở cuối schema.sql trước khi đổi tên thôn."
        );
      }
      throw new Error(`Failed to rename village: ${error.message}`);
    }
    return mapDbVillage(data);
  },

  /**
   * Ghi một dòng lịch sử biến động. Lịch sử cũng nằm trong users.force_history
   * (jsonb) nên nếu bảng lịch sử chưa migration, hàm này không chặn thao tác
   * chính mà chỉ ghi cảnh báo phía máy chủ.
   */
  async addForceHistory(entry: ForceHistoryEntry): Promise<boolean> {
    const { error } = await supabase.from("militia_force_history").insert([
      {
        id: entry.id,
        user_id: entry.userId,
        changed_by: entry.changedBy || null,
        from_village_id: entry.fromVillageId || null,
        to_village_id: entry.toVillageId || null,
        from_category: entry.fromCategory || null,
        to_category: entry.toCategory || null,
        from_status: entry.fromStatus || null,
        to_status: entry.toStatus || null,
        note: entry.note || null,
        changed_at: entry.changedAt
      }
    ]);

    if (error) {
      console.error("militia_force_history insert failed:", error.message);
      return false;
    }
    return true;
  },

  async getForceHistory(userId: string): Promise<ForceHistoryEntry[]> {
    const { data, error } = await supabase
      .from("militia_force_history")
      .select("*")
      .eq("user_id", userId)
      .order("changed_at", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) return [];
      throw new Error(`Failed to fetch force history: ${error.message}`);
    }
    return (data || []).map((row: any) => ({
      id: row.id,
      userId: row.user_id,
      changedBy: row.changed_by || undefined,
      fromVillageId: row.from_village_id || undefined,
      toVillageId: row.to_village_id || undefined,
      fromCategory: row.from_category || undefined,
      toCategory: row.to_category || undefined,
      fromStatus: row.from_status || undefined,
      toStatus: row.to_status || undefined,
      note: row.note || undefined,
      changedAt: row.changed_at
    }));
  }
};
