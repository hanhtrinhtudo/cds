// RES-01..04: học tập nghị quyết theo Quy định 19.
// Đối tượng chỉ suy từ dữ liệu hiện hữu (cờ đảng viên, chức vụ, vai trò,
// nhóm lực lượng thường trực Ban CHQS). Thiếu dữ liệu => "unknown" và
// backend từ chối giao việc (fail-closed), không tự coi là thuộc diện.
export interface ResolutionSubjectLike {
  id?: string; role?: string; position?: string; militiaCategory?: string;
  isPartyMember?: boolean | string; partyMember?: boolean | string;
  forceStatus?: string; accountStatus?: string; status?: string;
}
export type ResolutionAudienceState = "eligible" | "ineligible" | "unknown";
export interface ResolutionAudience { state: ResolutionAudienceState; basis: string[] }

const fold = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const flag = (v: unknown): boolean | undefined => {
  if (typeof v === "boolean") return v;
  const s = fold(v);
  if (["true", "1", "co", "dang vien", "yes"].includes(s)) return true;
  if (["false", "0", "khong", "chua", "no"].includes(s)) return false;
  return undefined;
};
// Chức vụ đảng / cán bộ chỉ huy, chính trị, trợ lý và cán bộ DQTV các cấp.
const PARTY_POSITIONS = ["dang vien", "bi thu", "pho bi thu", "chi uy", "dang uy", "cap uy"];
const CADRE_POSITIONS = [
  "chi huy truong", "pho chi huy truong", "pho chi huy", "chinh tri vien",
  "tro ly", "can bo", "thon doi truong", "ban doi truong", "trung doi truong",
  "tieu doi truong", "dai doi truong", "chi huy"
];

export function resolutionAudience(u: ResolutionSubjectLike | null | undefined): ResolutionAudience {
  if (!u) return { state: "unknown", basis: [] };
  const account = fold(u.accountStatus || u.status);
  const force = fold(u.forceStatus);
  if (["suspended", "rejected", "pending", "khoa", "cho duyet"].includes(account)
    || ["left force", "left_force", "da ra khoi luc luong", "nghi"].includes(force))
    return { state: "ineligible", basis: ["inactive"] };
  const partyFlag = flag(u.isPartyMember) ?? flag(u.partyMember);
  const position = ` ${fold(u.position)} `;
  const partyPosition = PARTY_POSITIONS.some(p => position.includes(` ${p} `) || position.includes(` ${p}`));
  const cadrePosition = CADRE_POSITIONS.some(p => position.includes(p));
  const role = fold(u.role).replace(/ /g, "_");
  const cadreRole = ["political_officer", "leader"].includes(role);
  const standingCadre = fold(u.militiaCategory).replace(/ /g, "_") === "ban_chqs_standing";
  // Dữ liệu mâu thuẫn (ghi không phải đảng viên nhưng chức vụ đảng) là
  // chưa xác định: phải bổ sung/chỉnh dữ liệu gốc, không tự chọn một phía.
  if (partyFlag === false && partyPosition) return { state: "unknown", basis: ["conflicting_party_data"] };
  const basis: string[] = [];
  if (partyFlag === true) basis.push("party_member");
  if (partyPosition) basis.push("party_position");
  if (cadreRole) basis.push("cadre_role");
  if (cadrePosition) basis.push("cadre_position");
  if (standingCadre) basis.push("ban_chqs_standing_cadre");
  if (basis.length) return { state: "eligible", basis };
  // Đã ghi rõ không phải đảng viên và không có dấu hiệu cán bộ => ngoài diện.
  if (partyFlag === false) return { state: "ineligible", basis: ["not_party_member"] };
  // Chưa ghi cờ đảng viên, chức vụ/vai trò không cho biết thuộc diện.
  return { state: "unknown", basis: [] };
}
export const resolutionApplicable = (u: ResolutionSubjectLike | null | undefined) =>
  resolutionAudience(u).state === "eligible";

/** Minh chứng đủ để rà soát xác nhận: kế hoạch hành động cá nhân + minh
 *  chứng thực hiện (nội dung hoặc tham chiếu hồ sơ được phép lưu). */
export function resolutionEvidenceSufficient(payload: any): boolean {
  const t = (v: unknown) => String(v ?? "").trim();
  return Boolean(t(payload?.actionPlan) && (t(payload?.evidence) || t(payload?.evidenceRef)));
}

const normKey = (v: unknown) => fold(v);
export interface ResolutionStats {
  total: number; assigned: number; inProgress: number; completed: number;
  completedUnverified: number; overdue: number; uniqueLearners: number;
  completedLearners: number; completionRate: number | null;
}
/** Thống kê trên nhiệm vụ duy nhất (người học + nội dung + kế hoạch):
 *  bản trùng/legacy không thổi phồng mẫu số; hoàn thành thiếu minh chứng
 *  tách riêng, không tính vào tử số đã xác nhận. */
export function resolutionStats(records: any[], now = new Date().toISOString()): ResolutionStats {
  const byKey = new Map<string, any>();
  for (const r of records || []) {
    if (!r || r.type !== "resolution_task" || r.deletedAt) continue;
    const key = `${r.learnerId || r.payload?.learnerId || ""}:${normKey(r.payload?.title)}:${r.payload?.planId || ""}`;
    const prev = byKey.get(key);
    const rank = (x: any) => x.status === "completed" ? 2 : x.status === "in_progress" ? 1 : 0;
    if (!prev || rank(r) > rank(prev)
      || (rank(r) === rank(prev) && String(r.updatedAt || "") > String(prev.updatedAt || "")))
      byKey.set(key, r);
  }
  const rows = [...byKey.values()];
  const nowMs = Date.parse(now);
  const completed = rows.filter(r => r.status === "completed" && resolutionEvidenceSufficient(r.payload));
  const unverified = rows.filter(r => r.status === "completed" && !resolutionEvidenceSufficient(r.payload));
  return {
    total: rows.length,
    assigned: rows.filter(r => r.status === "assigned").length,
    inProgress: rows.filter(r => r.status === "in_progress").length,
    completed: completed.length,
    completedUnverified: unverified.length,
    overdue: rows.filter(r => { if (r.status === "completed") return false;
      const raw = String(r.payload?.dueDate || ""); const due = Date.parse(raw);
      return Number.isFinite(due) && due + (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? 864e5 : 0) <= nowMs; }).length,
    uniqueLearners: new Set(rows.map(r => r.learnerId).filter(Boolean)).size,
    completedLearners: new Set(completed.map(r => r.learnerId).filter(Boolean)).size,
    completionRate: rows.length ? Math.round(completed.length / rows.length * 1000) / 10 : null
  };
}
