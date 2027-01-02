// Kho tri thức dùng chung cho tài liệu legacy (catalog/PDF cũ) và bài giảng
// (lesson file đính kèm): một mô hình tài liệu/đoạn duy nhất để AI chỉ nhận
// 3–5 đoạn liên quan nhất kèm trang/mục, thay vì gửi cả file (tới 45.000
// ký tự) vào prompt. Module thuần, không phụ thuộc aiGuard (aiGuard/api
// import từ đây, tránh vòng lặp) và không tự suy diễn quyền: lọc hiệu lực/
// đơn vị/đối tượng/trạng thái chỉ theo metadata đã ghi trên tài liệu.

export type KnowledgeSourceKind = "legacy" | "lesson" | "library";

export interface KnowledgeDocument {
  id: string;
  fileId: string;
  title: string;
  sourceKind: KnowledgeSourceKind;
  version?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  unit?: string;
  audience?: string | string[];
  status: string;
  checksum?: string;
  extractor?: string;
  source?: string;
  topicId?: string;
}

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  fileId: string;
  title: string;
  sourceKind: KnowledgeSourceKind;
  version?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  unit?: string;
  audience?: string | string[];
  status: string;
  checksum?: string;
  extractor?: string;
  source?: string;
  topicId?: string;
  /** Thứ tự đoạn trong tài liệu (0-based), giữ nguyên khi truy xuất. */
  index: number;
  /** Tiêu đề chương/mục gần nhất phía trên đoạn, nếu nhận diện được. */
  heading?: string;
  section?: string;
  page?: number;
  slide?: number;
  text: string;
  charCount: number;
  tokenEstimate: number;
  /** Điểm liên quan của lượt truy xuất gần nhất (chỉ để chẩn đoán/test). */
  score?: number;
}

export interface KnowledgeRetrieveOptions {
  /** Số đoạn tối đa, mặc định 5, không bao giờ quá 5. */
  limit?: number;
  /** Quyền đơn vị của người hỏi; đoạn ghi đơn vị khác bị loại. */
  unit?: string;
  /** Đối tượng của người hỏi (vd DQTV/LLTT); đoạn ghi đối tượng khác bị loại. */
  audience?: string;
  /** Trạng thái được phép; mặc định chỉ trạng thái đã duyệt/đang dùng. */
  statuses?: string[];
  /** Thời điểm xét hiệu lực (mặc định hiện tại). */
  at?: string | number | Date;
  /** Chỉ truy xuất trong các tài liệu này (id hoặc fileId). */
  documentIds?: string[];
  /**
   * "relevant": đoạn khớp câu hỏi nhất (mặc định).
   * "coverage": đoạn bao phủ đều đầu/giữa/cuối tài liệu cho Tóm tắt/Ôn tập,
   * không phụ thuộc từ khóa câu hỏi preset.
   */
  mode?: "relevant" | "coverage";
}

export const KNOWLEDGE_CHUNK_MIN_CHARS = 700;
export const KNOWLEDGE_CHUNK_MAX_CHARS = 1000;
export const KNOWLEDGE_RETRIEVE_MAX = 5;

// Gấp dấu như aiGuard để "doan ket" khớp "đoàn kết" khi chấm điểm/lọc quyền.
export const foldKnowledgeText = (s: string) => String(s || "").normalize("NFKC")
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
  .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
  .replace(/[_.\-]+/g, " ").replace(/\s+/g, " ").trim();

const STOP = new Set(("theo tai lieu nguon duoc trong cua cho cac mot nhung la va co khong can phai khi voi nay do da se tu den ve tren duoi sau truoc nguoi hoc giao duc chinh tri " +
  "tom tat on tap noi dung y chinh khai niem giai thich hay cho biet neu").split(" "));
const contentWords = (s: string) => new Set(
  foldKnowledgeText(s).split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w)));

/** Ước lượng token tiếng Việt: ~1,3 token/từ, tối thiểu chars/4. */
export function estimateKnowledgeTokens(text: string): number {
  const clean = String(text || "").trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).filter(Boolean).length;
  return Math.max(Math.ceil(clean.length / 4), Math.ceil(words * 1.3));
}
export const estimateChunksTokens = (chunks: KnowledgeChunk[]): number =>
  chunks.reduce((sum, c) => sum + (c.tokenEstimate || estimateKnowledgeTokens(c.text)), 0);

const str = (v: any) => String(v ?? "").trim();

/** Chuẩn hóa metadata từ record legacy/lesson/input kiểm tra tài liệu. */
export function knowledgeDocument(input: any): KnowledgeDocument {
  const p = input?.payload && typeof input.payload === "object" ? input.payload : (input || {});
  const fileId = str(p.fileId || input?.fileId);
  const id = str(input?.id || p.recordId || p.id || (fileId ? `cds_material_${fileId}` : ""));
  const sourceKind: KnowledgeSourceKind =
    p.sourceKind === "legacy" || input?.sourceKind === "legacy" || id.startsWith("cds_material_")
      ? "legacy" : (p.sourceKind === "library" || input?.sourceKind === "library" || input?.type === "library" ? "library" : "lesson");
  const audience = p.audience ?? p.audiences ?? input?.audience;
  return {
    id: id || fileId,
    fileId,
    title: str(p.title || p["tieu-de"] || input?.title || "Tài liệu"),
    sourceKind,
    version: str(p.version || p.versionLabel || input?.versionLabel) || undefined,
    effectiveFrom: str(p.effectiveFrom || p.validFrom || p.fromDate) || undefined,
    effectiveTo: str(p.effectiveTo || p.validTo || p.toDate || p.expiresAt) || undefined,
    unit: str(p.unit || p.unitId || p.unitName) || undefined,
    audience: Array.isArray(audience) ? audience.map(str).filter(Boolean) : (str(audience) || undefined),
    status: str(input?.status || p.status || "published"),
    checksum: str(p.checksum || p.fileSha256 || p.contentSha256 || p.sha256) || undefined,
    extractor: str(p.extractor || p.extractorVersion) || undefined,
    source: str(p.source || p.basis || p.nguon) || undefined,
    topicId: str(p.topicId) || undefined,
  };
}

// ---------------------------------------------------------------------------
// Chia đoạn: giữ chương/mục/trang/slide, đoạn ~700–1000 ký tự, không cắt
// giữa câu trừ khi một câu dài hơn trần (khi đó cắt tại khoảng trắng).
// ---------------------------------------------------------------------------
const HEADING_RE = /^(?:(?:phần|chương|mục|bài|chủ đề)\s+(?:thứ\s+)?(?:[ivx]+|\d+)\b.*|(?:mở đầu|kết luận|lời nói đầu)\s*[:.]?)$/i;
const isHeading = (line: string) => {
  const s = line.trim();
  if (s.length < 3 || s.length > 140) return false;
  if (HEADING_RE.test(s)) return true;
  if (/^[IVX]{1,6}[.)]\s+\S/.test(s) && !/[.!?]$/.test(s)) return true;
  if (/^\d+(?:\.\d+){1,3}[.)]?\s+\S/.test(s) && !/[.!?]$/.test(s) && s.length <= 110) return true;
  const letters = s.replace(/[^A-Za-zÀ-ỹĐđ]/g, "");
  return letters.length >= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
};
const pageMarker = (line: string): { page?: number; slide?: number } | null => {
  const s = line.trim();
  const slide = s.match(/^(?:slide|trang chiếu)\s+(\d{1,4})\s*[:.\-–—]?\s*$/i);
  if (slide) return { slide: Number(slide[1]) };
  const page = s.match(/^(?:trang\s+(\d{1,4})(?:\s*\/\s*\d{1,4})?|[-–—]\s*(\d{1,4})\s*[-–—])\s*$/i);
  if (page) return { page: Number(page[1] || page[2]) };
  return null;
};
const splitSentences = (text: string): string[] => {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (!".!?。".includes(text[i])) continue;
    if (text[i] === "." && /\d/.test(text[i - 1] || "") && /\d/.test(text[i + 1] || "")) continue;
    let end = i + 1;
    while (end < text.length && /["”')\]]/.test(text[end])) end++;
    if (text[end] && !/\s/.test(text[end])) continue;
    const sent = text.slice(start, end).trim();
    if (sent) out.push(sent);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
};
const hardSplit = (text: string, max: number): string[] => {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
};

interface Segment { text: string; heading?: string; page?: number; slide?: number; }

export function chunkDocumentText(
  docOrText: KnowledgeDocument | any,
  textOrDoc?: string | KnowledgeDocument | any,
  options: { minChars?: number; maxChars?: number } = {},
): KnowledgeChunk[] {
  // Chấp nhận cả (document, text) và (text, document) để nơi gọi không vỡ
  // khi đổi thứ tự; dạng chuẩn là (document, text).
  const doc: KnowledgeDocument = typeof docOrText === "string"
    ? knowledgeDocument(textOrDoc || {})
    : knowledgeDocument(docOrText || {});
  const raw = typeof docOrText === "string" ? docOrText : String(textOrDoc ?? "");
  const minChars = Math.max(200, options.minChars || KNOWLEDGE_CHUNK_MIN_CHARS);
  const maxChars = Math.max(minChars, options.maxChars || KNOWLEDGE_CHUNK_MAX_CHARS);
  if (!raw.trim()) return [];

  // 1) Tách theo trang/slide (form feed của extractor, hoặc dòng đánh dấu)
  //    và theo heading; mỗi khối giữ ngữ cảnh trang/mục của nó.
  const segments: Segment[] = [];
  let heading: string | undefined;
  let page: number | undefined;
  let slide: number | undefined;
  let buffer: string[] = [];
  const flushBuffer = () => {
    const text = buffer.join("\n").trim();
    buffer = [];
    if (text) segments.push({ text, heading, page, slide });
  };
  const pages = raw.split(/\f/);
  pages.forEach((pageText, pageIndex) => {
    if (pages.length > 1) { flushBuffer(); page = pageIndex + 1; slide = undefined; }
    for (const line of pageText.split(/\r\n|\r|\n/)) {
      const marker = pageMarker(line);
      if (marker) { flushBuffer(); page = marker.page; slide = marker.slide; continue; }
      if (isHeading(line)) { flushBuffer(); heading = line.trim(); continue; }
      buffer.push(line);
    }
    flushBuffer();
  });

  // 2) Gói các đoạn văn/câu liên tiếp cùng trang+mục tới ~700–1000 ký tự.
  //    Đổi trang/mục thì đóng đoạn để citation trang/mục luôn đúng một chỗ.
  const packed: Segment[] = [];
  let current: Segment | null = null;
  const sameContext = (a: Segment, b: Segment) =>
    a.heading === b.heading && a.page === b.page && a.slide === b.slide;
  const pushCurrent = () => { if (current?.text.trim()) packed.push(current); current = null; };
  for (const segment of segments) {
    const units = segment.text.split(/\n\s*\n/).flatMap(paragraph =>
      paragraph.trim().length <= maxChars ? [paragraph.trim()]
        : splitSentences(paragraph).flatMap(s => s.length <= maxChars ? [s] : hardSplit(s, maxChars)));
    for (const unit of units.filter(Boolean)) {
      if (!current) { current = { ...segment, text: unit }; continue; }
      const joined = `${current.text}\n${unit}`;
      if (sameContext(current, segment) && (joined.length <= maxChars || current.text.length < minChars && joined.length <= maxChars * 1.15)) {
        current.text = joined;
      } else { pushCurrent(); current = { ...segment, text: unit }; }
    }
  }
  pushCurrent();
  // Đuôi ngắn cùng ngữ cảnh gộp vào đoạn trước thay vì để đoạn vụn <200 ký tự.
  for (let i = packed.length - 1; i > 0; i--) {
    if (packed[i].text.length < 200 && sameContext(packed[i - 1], packed[i])
      && packed[i - 1].text.length + packed[i].text.length + 1 <= maxChars * 1.15) {
      packed[i - 1].text = `${packed[i - 1].text}\n${packed[i].text}`;
      packed.splice(i, 1);
    }
  }

  return packed.map((segment, index) => {
    // Heading đứng đầu đoạn để câu trích giữ ngữ cảnh mục khi vào prompt/
    // guard; citation label vẫn lấy từ field section/page riêng.
    const text = segment.heading && !segment.text.startsWith(segment.heading)
      ? `${segment.heading}\n${segment.text}` : segment.text;
    return {
      id: `${doc.id || doc.fileId || "document"}#c${index + 1}`,
      documentId: doc.id, fileId: doc.fileId, title: doc.title, sourceKind: doc.sourceKind,
      version: doc.version, effectiveFrom: doc.effectiveFrom, effectiveTo: doc.effectiveTo,
      unit: doc.unit, audience: doc.audience, status: doc.status, checksum: doc.checksum,
      extractor: doc.extractor, source: doc.source, topicId: doc.topicId,
      index, heading: segment.heading, section: segment.heading,
      page: segment.page, slide: segment.slide,
      text, charCount: text.length, tokenEstimate: estimateKnowledgeTokens(text),
    };
  });
}

// ---------------------------------------------------------------------------
// Truy xuất: lọc hiệu lực/quyền/trạng thái trước, rồi chấm điểm từ khóa,
// đa dạng tài liệu (phạt đoạn cùng tài liệu + loại gần trùng) và trần token.
// ---------------------------------------------------------------------------
const ALLOWED_STATUSES = new Set(["published", "approved", "active", "ready", "partial", "current", "hien hanh", "da duyet", "dang dung"]);
const UNIVERSAL = new Set(["", "*", "all", "tat ca", "toan bo", "chung", "moi don vi", "moi doi tuong"]);
const parseDate = (v?: string): number | null => {
  if (!v) return null;
  const direct = Date.parse(v);
  if (!Number.isNaN(direct)) return direct;
  const m = String(v).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
};
const matchesScope = (declared: string | string[] | undefined, wanted?: string): boolean => {
  if (!wanted) return true; // người gọi không khai quyền thì không tự suy diễn
  const values = (Array.isArray(declared) ? declared : String(declared || "").split(/[,;/|]/))
    .map(v => foldKnowledgeText(v)).filter(Boolean);
  if (!values.length || values.some(v => UNIVERSAL.has(v))) return true;
  const want = foldKnowledgeText(wanted);
  return values.some(v => v === want || want.includes(v) || v.includes(want));
};
export function knowledgeChunkAllowed(chunk: KnowledgeChunk, options: KnowledgeRetrieveOptions = {}): boolean {
  const status = foldKnowledgeText(chunk.status || "");
  const allowed = options.statuses?.length
    ? new Set(options.statuses.map(s => foldKnowledgeText(s))) : ALLOWED_STATUSES;
  if (status && !allowed.has(status)) return false;
  const at = options.at instanceof Date ? options.at.getTime()
    : typeof options.at === "number" ? options.at
    : options.at ? (parseDate(options.at) ?? Date.now()) : Date.now();
  const from = parseDate(chunk.effectiveFrom);
  const to = parseDate(chunk.effectiveTo);
  if (from !== null && at < from) return false;
  // effectiveTo là ngày cuối còn hiệu lực: cộng trọn ngày khi chỉ ghi ngày.
  if (to !== null && at > to + (String(chunk.effectiveTo).length <= 10 ? 86_399_999 : 0)) return false;
  if (!matchesScope(chunk.unit, options.unit)) return false;
  if (!matchesScope(chunk.audience, options.audience)) return false;
  if (options.documentIds?.length
    && !options.documentIds.some(id => id === chunk.documentId || id === chunk.fileId)) return false;
  return true;
}

export function retrieveKnowledgeChunks(
  query: string,
  chunks: KnowledgeChunk[],
  options: KnowledgeRetrieveOptions = {},
): KnowledgeChunk[] {
  const limit = Math.min(KNOWLEDGE_RETRIEVE_MAX, Math.max(1, options.limit || KNOWLEDGE_RETRIEVE_MAX));
  const pool = (chunks || []).filter(c => c?.text?.trim() && knowledgeChunkAllowed(c, options));
  if (!pool.length) return [];
  const need = contentWords(query);
  const foldedQuery = foldKnowledgeText(query);
  const scored = pool.map(chunk => {
    const body = contentWords(chunk.text);
    const titleWords = contentWords(`${chunk.title} ${chunk.heading || ""}`);
    let overlap = 0, titleOverlap = 0;
    need.forEach(w => { if (body.has(w)) overlap++; if (titleWords.has(w)) titleOverlap++; });
    const coverage = need.size ? overlap / need.size : 0;
    const phrase = foldedQuery.length >= 12 && foldKnowledgeText(chunk.text).includes(foldedQuery) ? 8 : 0;
    const score = overlap * 10 + coverage * 20 + titleOverlap * 6 + phrase;
    return { chunk: { ...chunk, score: Math.round(score * 10) / 10 }, score, overlap, body };
  });

  if (options.mode === "coverage") {
    // Tóm tắt/Ôn tập: chia mỗi tài liệu thành các lát theo vị trí và lấy
    // đoạn tiêu biểu từng lát (đầu/giữa/cuối), ưu tiên đoạn có heading và
    // độ dài trọn ý; không để 5 đoạn dồn ở trang đầu.
    const byDoc = new Map<string, typeof scored>();
    for (const item of scored) {
      const key = item.chunk.documentId || item.chunk.fileId;
      byDoc.set(key, [...(byDoc.get(key) || []), item]);
    }
    const picks: typeof scored = [];
    const docLists = [...byDoc.values()].map(list =>
      [...list].sort((a, b) => a.chunk.index - b.chunk.index));
    // Vòng theo lát vị trí: lát 0 của mọi tài liệu, rồi lát 1... để đa dạng
    // tài liệu trước khi lấy thêm đoạn cùng tài liệu.
    for (let slice = 0; picks.length < limit && slice < limit; slice++) {
      for (const list of docLists) {
        if (picks.length >= limit) break;
        const from = Math.floor((slice * list.length) / limit);
        const to = Math.max(from + 1, Math.floor(((slice + 1) * list.length) / limit));
        const candidates = list.slice(from, to).filter(x => !picks.includes(x));
        if (!candidates.length) continue;
        const best = candidates.sort((a, b) =>
          (Number(Boolean(b.chunk.heading)) - Number(Boolean(a.chunk.heading)))
          || b.score - a.score
          || Math.abs(a.chunk.charCount - 850) - Math.abs(b.chunk.charCount - 850)
          // Lát đầu lấy đoạn sớm nhất, lát cuối lấy đoạn muộn nhất để
          // tóm tắt chạm cả mở đầu lẫn kết luận của tài liệu.
          || (slice === 0 ? a.chunk.index - b.chunk.index
            : slice === limit - 1 ? b.chunk.index - a.chunk.index : 0))[0];
        picks.push(best);
      }
    }
    return picks.slice(0, limit).map(x => x.chunk)
      .sort((a, b) => (a.documentId === b.documentId ? a.index - b.index : 0));
  }

  const ranked = scored.filter(x => x.overlap > 0 || !need.size)
    .sort((a, b) => b.score - a.score || a.chunk.index - b.chunk.index);
  const picks: typeof ranked = [];
  const perDoc = new Map<string, number>();
  for (const item of ranked) {
    if (picks.length >= limit) break;
    const docKey = item.chunk.documentId || item.chunk.fileId;
    const sameDoc = perDoc.get(docKey) || 0;
    // Đa dạng tài liệu: đoạn thứ 3+ của cùng tài liệu chỉ lấy khi không còn
    // tài liệu khác khớp (xử lý ở vòng lấp đầy bên dưới).
    const otherDocsWaiting = ranked.some(x => (x.chunk.documentId || x.chunk.fileId) !== docKey
      && !picks.includes(x) && (perDoc.get(x.chunk.documentId || x.chunk.fileId) || 0) < 2);
    if (sameDoc >= 2 && otherDocsWaiting) continue;
    const nearDuplicate = picks.some(pick => {
      let shared = 0;
      item.body.forEach(w => { if (pick.body.has(w)) shared++; });
      return shared / Math.max(1, Math.min(item.body.size, pick.body.size)) >= 0.72;
    });
    if (nearDuplicate && ranked.length > limit) continue;
    picks.push(item);
    perDoc.set(docKey, sameDoc + 1);
  }
  // Lấp đầy khi vòng đa dạng/gần trùng để trống chỗ: ưu tiên tài liệu ít
  // đoạn nhất trước (một tài liệu duy nhất vẫn đủ 3–5 đoạn).
  while (picks.length < limit) {
    const rest = ranked.filter(x => !picks.includes(x));
    if (!rest.length) break;
    rest.sort((a, b) =>
      (perDoc.get(a.chunk.documentId || a.chunk.fileId) || 0)
      - (perDoc.get(b.chunk.documentId || b.chunk.fileId) || 0));
    const item = rest[0];
    picks.push(item);
    const docKey = item.chunk.documentId || item.chunk.fileId;
    perDoc.set(docKey, (perDoc.get(docKey) || 0) + 1);
  }
  return picks.slice(0, limit).map(x => x.chunk);
}

/** Nhãn trích dẫn trang/mục: "trang 12 · mục II. Đoàn kết" / "slide 3". */
export function knowledgeCitationLabel(
  chunk: { page?: number; slide?: number; section?: string; heading?: string } | null | undefined,
): string {
  if (!chunk) return "";
  const parts: string[] = [];
  if (chunk.slide) parts.push(`slide ${chunk.slide}`);
  else if (chunk.page) parts.push(`trang ${chunk.page}`);
  const section = str(chunk.section || chunk.heading);
  if (section) parts.push(`mục ${section.replace(/^(?:mục)\s+/i, "")}`);
  return parts.join(" · ");
}
