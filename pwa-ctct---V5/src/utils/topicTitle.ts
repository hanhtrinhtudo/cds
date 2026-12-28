/**
 * Tên chuyên đề hiển thị dùng chung (WP-05 FIX-01, chỉ hiển thị).
 *
 * Dữ liệu lịch sử có thể mang topicTitle là chính mã kỹ thuật
 * (vd backend fallback topicTitle = topicId "cds_material_1T3_...").
 * Mã đó không bao giờ được lộ ra giao diện: tên thật được tra từ
 * danh mục chuyên đề / bài giảng / thư viện (kể cả bản đã lưu trữ),
 * thiếu hoặc không truy cập được thì dùng nhãn an toàn tiếng Việt,
 * không fallback về ID. Hàm này không đổi khóa/dữ liệu gốc.
 */

export const UNKNOWN_TOPIC_TITLE = "Chuyên đề học tập (chưa xác định tên)";

export interface TopicTitleSource {
  topicId?: unknown;
  topicTitle?: unknown;
  lessonId?: unknown;
  lessonIds?: unknown;
  lessonTitle?: unknown;
  materialId?: unknown;
  materialIds?: unknown;
  title?: unknown;
  id?: unknown;
  payload?: Record<string, unknown> | null;
}

export interface TopicTitleCatalog {
  topics?: any[] | null;
  /** Bản ghi bài giảng/thư viện (type lesson|library, payload.title). */
  rows?: any[] | null;
  lessons?: any[] | null;
  library?: any[] | null;
}

export interface ResolveTopicTitleOptions {
  /** Nhãn khi không tra được tên; mặc định UNKNOWN_TOPIC_TITLE. */
  fallback?: string;
}

const text = (value: unknown): string => String(value ?? "").trim();

const idList = (...values: unknown[]): string[] => {
  const out: string[] = [];
  for (const value of values) {
    if (Array.isArray(value)) out.push(...value.map(text).filter(Boolean));
    else if (text(value)) out.push(text(value));
  }
  return [...new Set(out)];
};

/**
 * Chuỗi có phải mã kỹ thuật (không phải tên hiển thị) không?
 * - Trùng một ID đã biết, rỗng: mã.
 * - Một token không khoảng trắng dạng snake_case / tiền tố hệ thống
 *   (cds_material_*, lesson_*, session_*…), UUID, token dài lẫn chữ+số: mã.
 * - Cụm từ có khoảng trắng hoặc từ tiếng Việt ngắn: tên thật.
 */
export const isTechnicalTitle = (value: unknown, knownIds: Iterable<unknown> = []): boolean => {
  const raw = text(value);
  if (!raw) return true;
  for (const id of knownIds) if (raw === text(id) && raw) return true;
  if (/\s/.test(raw)) return false;
  if (/^(cds_material|cds|lesson|topic|material|library|session|exam|assignment|makeup|reflection|plan|register|inspection|scenario|interactive|spaced_review|user|learner|question|operation|att|op|q|sp)[_-]/i.test(raw)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) return true;
  if (raw.includes("_")) return true;
  if (/^[A-Za-z0-9]+:[A-Za-z0-9:_-]+$/.test(raw) && /\d|_/.test(raw)) return true;
  if (/^[A-Za-z0-9-]{20,}$/.test(raw) && /\d/.test(raw) && /[A-Za-z]/.test(raw)) return true;
  return false;
};

/** Tên thật đã làm sạch, hoặc "" nếu là mã kỹ thuật/rỗng. */
export const realDisplayTitle = (value: unknown, knownIds: Iterable<unknown> = []): string => {
  const raw = text(value);
  return raw && !isTechnicalTitle(raw, knownIds) ? raw : "";
};

const ARCHIVED_STATUSES = new Set(["retired", "archived", "ngung_su_dung", "da_luu_tru"]);

const withArchivedMark = (title: string, ...statuses: unknown[]): string => {
  const archived = statuses.some(status => ARCHIVED_STATUSES.has(text(status).toLocaleLowerCase("vi")));
  if (!archived || /đã lưu trữ/i.test(title)) return title;
  return `${title} (đã lưu trữ)`;
};

const topicIdsOf = (topic: any): string[] =>
  idList(topic?.id, topic?.aliasIds, topic?.payload?.topicId, topic?.materialId, topic?.materialIds);

const titleFromTopic = (topic: any, knownIds: string[]): string => {
  const title = realDisplayTitle(topic?.title ?? topic?.payload?.title, [...knownIds, ...topicIdsOf(topic)]);
  return title ? withArchivedMark(title, topic?.status, topic?.editorialStatus, topic?.payload?.status) : "";
};

const isLessonOrLibraryRow = (row: any): boolean => {
  const type = text(row?.type).toLocaleLowerCase("vi");
  return !type || type === "lesson" || type === "library";
};

const rowIdsOf = (row: any): string[] =>
  idList(row?.id, row?.aliasIds, row?.payload?.topicId, row?.payload?.materialId, row?.payload?.materialIds, row?.materialId, row?.materialIds);

const titleFromRow = (row: any, knownIds: string[]): string => {
  if (!isLessonOrLibraryRow(row)) return "";
  const title = realDisplayTitle(row?.payload?.title ?? row?.title, [...knownIds, ...rowIdsOf(row)]);
  return title ? withArchivedMark(title, row?.status, row?.payload?.status, row?.editorialStatus) : "";
};

/**
 * Tra tên chuyên đề để hiển thị.
 * Thứ tự: topicTitle thật → topics theo topicId → lesson/library rows
 * theo topicId (kể cả retired/đã lưu trữ, ghi rõ) → topics/rows theo
 * lessonId/materialIds → lessonTitle thật → nhãn an toàn (không ID).
 */
export const resolveTopicTitle = (
  source: TopicTitleSource | null | undefined,
  catalog: TopicTitleCatalog = {},
  options: ResolveTopicTitleOptions = {}
): string => {
  const fallback = options.fallback ?? UNKNOWN_TOPIC_TITLE;
  if (!source) return fallback;
  const payload = (source.payload && typeof source.payload === "object") ? source.payload : {};
  const topicId = text(source.topicId ?? payload.topicId);
  const linkedIds = idList(
    source.lessonId, source.lessonIds, source.materialId, source.materialIds,
    payload.lessonId, payload.lessonIds, payload.materialId, payload.materialIds
  );
  const knownIds = idList(topicId, linkedIds, source.id);

  const storedTitle = realDisplayTitle(source.topicTitle ?? payload.topicTitle, knownIds);
  if (storedTitle) return storedTitle;

  const topics = Array.isArray(catalog.topics) ? catalog.topics : [];
  const rows = [...(catalog.rows || []), ...(catalog.lessons || []), ...(catalog.library || [])];

  const byIds = (ids: string[]): string => {
    if (!ids.length) return "";
    for (const topic of topics) {
      if (topicIdsOf(topic).some(id => ids.includes(id))) {
        const title = titleFromTopic(topic, knownIds);
        if (title) return title;
      }
    }
    for (const row of rows) {
      if (rowIdsOf(row).some(id => ids.includes(id))) {
        const title = titleFromRow(row, knownIds);
        if (title) return title;
      }
    }
    return "";
  };

  const fromTopicId = byIds(idList(topicId));
  if (fromTopicId) return fromTopicId;

  const fromLinkedIds = byIds(linkedIds);
  if (fromLinkedIds) return fromLinkedIds;

  const lessonTitle = realDisplayTitle(source.lessonTitle ?? payload.lessonTitle, knownIds);
  if (lessonTitle) return lessonTitle;

  return fallback;
};

/**
 * Tiêu đề buổi học để hiển thị: tên buổi thật nếu có; nếu title là mã
 * kỹ thuật/thiếu thì dùng tên chuyên đề đã tra, cuối cùng nhãn buổi học
 * an toàn — không lộ mã.
 */
export const resolveSessionTitle = (
  session: TopicTitleSource | null | undefined,
  catalog: TopicTitleCatalog = {},
  fallback = "Buổi học tập trung"
): string => {
  if (!session) return fallback;
  const knownIds = idList(session.id, session.topicId, session.lessonId, session.materialId, session.materialIds);
  const ownTitle = realDisplayTitle(session.title, knownIds);
  if (ownTitle) return ownTitle;
  return resolveTopicTitle(session, catalog, { fallback: "" }) || fallback;
};
