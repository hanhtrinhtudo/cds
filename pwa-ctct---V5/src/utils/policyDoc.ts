// Chuẩn hóa văn bản chính sách để hiển thị: ngày dd/mm/yyyy, suy ra cơ quan/loại/lĩnh vực
// từ dữ liệu sẵn có khi chắc chắn, khử trùng theo số hiệu/tiêu đề/link.
// Trường không xác định được để rỗng để giao diện ẩn đi thay vì in dấu gạch dài.
import { cleanNewsText, formatViDate, friendlySourceName, normalizeSearchText, parseDisplayDateTime, policyTypeLabel } from "./display";

export interface PolicyDoc {
  so: string;
  loai: string;
  coquan: string;
  date: string;
  title: string;
  summary: string;
  linhvuc: string;
  link: string;
  pdf: string;
  documentKind: "official" | "related";
  sourceLabel: string;
  effectiveDate: string;
  signer: string;
  statusLabel: string;
}

const MISSING_VALUES = new Set([
  "", "-", "—", "–", "null", "undefined", "unknown", "chua xac dinh",
  "khong ro", "dang cap nhat", "kho van ban chinh sach",
  "tra cuu van ban chinh sach", "chinh sach moi", "van ban khac"
]);

/** Giá trị trường văn bản: thiếu/mã kỹ thuật/giá trị giữ chỗ -> rỗng. */
const cleanField = (value: unknown): string => {
  const raw = String(value || "").replace(/\s+/g, " ").trim();
  if (!raw || MISSING_VALUES.has(normalizeSearchText(raw))) return "";
  if (/^[a-z0-9]+([._-][a-z0-9]+)+$/i.test(raw) && !/\s/.test(raw)) return "";
  return raw;
};

/** Cơ quan ban hành suy từ hậu tố số hiệu, vd "12/2026/NĐ-CP" -> "Chính phủ". */
const AUTHORITY_BY_SUFFIX: Array<[RegExp, string]> = [
  [/UBTVQH/i, "Ủy ban Thường vụ Quốc hội"],
  [/(^|[-/])QH(\d|$|[-/])/i, "Quốc hội"],
  [/NĐ-CP|ND-CP|NQ-CP|QĐ-CP|QD-CP/i, "Chính phủ"],
  [/TTg/i, "Thủ tướng Chính phủ"],
  [/TT-BQP|QĐ-BQP|QD-BQP|CT-BQP/i, "Bộ Quốc phòng"],
  [/TT-BCA|QĐ-BCA|QD-BCA/i, "Bộ Công an"],
  [/TT-BTC|QĐ-BTC|QD-BTC/i, "Bộ Tài chính"],
  [/TT-BYT|QĐ-BYT|QD-BYT/i, "Bộ Y tế"],
  [/TT-BGD|QĐ-BGD|QD-BGD/i, "Bộ Giáo dục và Đào tạo"],
  [/TT-BLĐTBXH|TT-BLDTBXH/i, "Bộ Lao động - Thương binh và Xã hội"],
  [/TT-BNV|QĐ-BNV|QD-BNV/i, "Bộ Nội vụ"],
  [/TT-BTP|QĐ-BTP|QD-BTP/i, "Bộ Tư pháp"],
  [/TT-BTTTT/i, "Bộ Thông tin và Truyền thông"],
  [/(^|[-/])TW($|[-/])/i, "Trung ương Đảng"],
  [/HĐND|HDND/i, "Hội đồng nhân dân"],
  [/UBND/i, "Ủy ban nhân dân"]
];

/** Cơ quan nêu rõ trong tiêu đề, vd "Nghị định của Chính phủ về…". */
const AUTHORITY_IN_TITLE: Array<[RegExp, string]> = [
  [/của\s+Thủ tướng Chính phủ/i, "Thủ tướng Chính phủ"],
  [/của\s+Chính phủ/i, "Chính phủ"],
  [/của\s+Bộ Quốc phòng/i, "Bộ Quốc phòng"],
  [/của\s+Bộ Công an/i, "Bộ Công an"],
  [/của\s+Quốc hội/i, "Quốc hội"],
  [/của\s+Ban Chấp hành Trung ương/i, "Ban Chấp hành Trung ương Đảng"],
  [/của\s+Bộ Chính trị/i, "Bộ Chính trị"],
  [/của\s+Ban Bí thư/i, "Ban Bí thư"]
];

export const inferPolicyAuthority = (so: string, title: string): string => {
  for (const [pattern, label] of AUTHORITY_BY_SUFFIX) {
    if (pattern.test(so)) return label;
  }
  for (const [pattern, label] of AUTHORITY_IN_TITLE) {
    if (pattern.test(title)) return label;
  }
  return "";
};

/** Loại văn bản suy từ tiền tố số hiệu hoặc đầu tiêu đề khi dữ liệu thiếu. */
export const inferPolicyType = (so: string, title: string): string => {
  const titleStart = normalizeSearchText(title);
  const byTitle: Array<[string, string]> = [
    ["nghi dinh", "Nghị định"], ["thong tu", "Thông tư"], ["quyet dinh", "Quyết định"],
    ["nghi quyet", "Nghị quyết"], ["chi thi", "Chỉ thị"], ["cong van", "Công văn"],
    ["phap lenh", "Pháp lệnh"], ["luat", "Luật"], ["ke hoach", "Kế hoạch"],
    ["huong dan", "Hướng dẫn"], ["quy dinh", "Quy định"], ["thong bao", "Thông báo"],
    ["ket luan", "Kết luận"], ["quy che", "Quy chế"]
  ];
  for (const [prefix, label] of byTitle) {
    if (titleStart === prefix || titleStart.startsWith(`${prefix} `)) return label;
  }
  const code = so.toUpperCase();
  if (/NĐ|ND-/.test(code)) return "Nghị định";
  if (/(^|[-/])TT[-/]/.test(code)) return "Thông tư";
  if (/QĐ|QD-/.test(code)) return "Quyết định";
  if (/(^|[-/])NQ[-/]/.test(code)) return "Nghị quyết";
  if (/(^|[-/])CT[-/]/.test(code)) return "Chỉ thị";
  if (/(^|[-/])CV[-/]/.test(code)) return "Công văn";
  if (/(^|[-/])KL[-/]/.test(code)) return "Kết luận";
  return "";
};

/** Lĩnh vực suy từ nội dung tiêu đề/tóm tắt; không có từ khóa rõ ràng thì để trống. */
const FIELD_KEYWORDS: Array<[string[], string]> = [
  [["quoc phong", "quan su", "dan quan", "nghia vu quan su", "luc luong vu trang", "phong thu"], "Quốc phòng"],
  [["cong tac dang", "xay dung dang", "cap uy", "dang uy", "chi bo"], "Công tác Đảng"],
  [["ky luat", "dieu lenh", "tac phong"], "Kỷ luật, điều lệnh"],
  [["chinh sach", "che do", "tro cap", "phu cap", "tien luong", "bao hiem"], "Chính sách, chế độ"],
  [["phap luat", "xu phat", "vi pham hanh chinh"], "Pháp luật"],
  [["giao duc", "dao tao", "huan luyen", "boi duong"], "Giáo dục, huấn luyện"],
  [["an ninh", "trat tu", "phong chong toi pham"], "An ninh, trật tự"],
  [["to chuc", "bien che", "can bo", "tuyen dung", "bo nhiem"], "Tổ chức, cán bộ"],
  [["tai chinh", "ngan sach", "kinh phi"], "Tài chính, ngân sách"],
  [["y te", "suc khoe", "kham benh"], "Y tế"],
  [["thong tin", "truyen thong", "chuyen doi so"], "Thông tin, truyền thông"]
];

export const inferPolicyField = (title: string, summary: string): string => {
  const text = ` ${normalizeSearchText(`${title} ${summary}`)} `;
  for (const [keywords, label] of FIELD_KEYWORDS) {
    if (keywords.some(keyword => text.includes(` ${keyword} `))) return label;
  }
  return "";
};

/** Chuẩn hóa một văn bản thô từ nguồn bất kỳ thành PolicyDoc sẵn sàng hiển thị. */
export const normalizePolicyDoc = (row: Record<string, any>): PolicyDoc => {
  const so = cleanField(row.so || row.number || row.soHieu || "");
  const title =
    cleanNewsText(cleanField(String(row.title || row.ten || row.tenVanBan || "").replace(/_+/g, " "))) ||
    "Văn bản chính sách";
  // Chỉ ghi nguồn khi dữ liệu thật sự có nguồn; thiếu nguồn để trống để giao
  // diện nói rõ "chưa ghi nguồn" thay vì gán mặc định một ban biên tập.
  const explicitSource = cleanField(row.sourceLabel || row.source || row.nguon || row.publisher || "");
  const sourceLabel = normalizeSearchText(explicitSource) === "congbao"
    ? "Công báo Chính phủ"
    : explicitSource ? friendlySourceName(explicitSource) : "";
  const summary = cleanNewsText(cleanField(row.summary || row.tomtat || row.tomTat || row.description || ""), sourceLabel);
  const rawType = cleanField(row.loai || row.type || row.loaiVanBan || "");
  const loai = (rawType ? policyTypeLabel(rawType) : "") || inferPolicyType(so, title);
  const coquan =
    cleanField(row.coquan || row.authority || row.coQuan || "") || inferPolicyAuthority(so, title);
  const linhvuc =
    cleanField(row.linhvuc || row.field || row.linhVuc || "") || inferPolicyField(title, summary);
  const link = String(row.link || row.url || "").trim();
  const pdf = String(row.pdf || row.pdfUrl || row.file || "").trim();
  const rawKind = normalizeSearchText(row.documentKind || row.kind || row.category || row.loaiTin || "");
  const explicitKind = normalizeSearchText(row.documentKind || row.kind || "");
  // Bằng chứng văn bản chính thức phải mạnh: số hiệu hoặc tệp văn bản.
  // Loại/cơ quan suy từ tiêu đề bài báo ("Nghị định của Chính phủ…")
  // không biến bài viết thành văn bản, kể cả khi backend quên gắn
  // documentKind="related" cho hàng RSS.
  const hasStrongOfficialEvidence = Boolean(so || pdf);
  const newsSource = /^(chinhphu|baochinhphu|nhandan|vnexpress|qdnd|quandoinhandan|dangcongsan)/.test(
    normalizeSearchText(explicitSource).replace(/\s+/g, "")
  ) || /bao nhan dan|bao dien tu chinh phu|cong thong tin dien tu chinh phu|bao quan doi nhan dan|dang cong san|vnexpress/.test(
    normalizeSearchText(sourceLabel)
  );
  const looksLikeNews = /tin|bai bao|bao chi|thoi su|chinh sach moi/.test(rawKind) || newsSource;
  const explicitOfficial = explicitKind === "official" || explicitKind === "van ban chinh thuc";
  const storedDocument = /tra cuu van ban|kho van ban|van ban chinh sach/.test(rawKind) ||
    Boolean(!explicitSource && inferPolicyType(so, title) && (rawType || row.coquan || row.authority || row.coQuan));
  const documentKind: PolicyDoc["documentKind"] =
    rawKind === "related" || explicitKind === "related"
      ? "related"
      : hasStrongOfficialEvidence
        ? "official"
        : looksLikeNews
          ? "related"
          : explicitOfficial && loai
            ? "official"
            : storedDocument
              ? "official"
              : "related";
  return {
    so,
    loai: loai === "Văn bản khác" ? inferPolicyType(so, title) : loai,
    coquan,
    date: formatViDate(row.date || row.ngay || row.ngayBanHanh || row.publishedAt || ""),
    title,
    summary: normalizeSearchText(summary) === normalizeSearchText(title) ? "" : summary,
    linhvuc,
    link,
    pdf,
    documentKind,
    // Văn bản chính thức cũng giữ nguồn dữ liệu để đối chiếu độ mới/cậy.
    sourceLabel,
    effectiveDate: formatViDate(row.effectiveDate || row.ngayHieuLuc || row.ngayCoHieuLuc || ""),
    signer: cleanField(row.signer || row.nguoiKy || ""),
    statusLabel: cleanField(row.statusLabel || row.tinhTrangHieuLuc || "")
  };
};

const normalizeLinkKey = (link: string): string =>
  link.split(/[?#]/)[0].replace(/\/+$/, "").trim().toLocaleLowerCase();

const normalizeSoKey = (so: string): string =>
  normalizeSearchText(so).replace(/\s+/g, "");

/**
 * Khử trùng văn bản theo link, tiêu đề hoặc số hiệu (số hiệu trùng chỉ coi là trùng
 * khi cơ quan không mâu thuẫn, tránh gộp văn bản cùng số của hai địa phương).
 * Bản trùng được dùng để bổ sung trường còn thiếu cho bản giữ lại.
 */
export const dedupePolicyDocs = (docs: PolicyDoc[]): PolicyDoc[] => {
  const kept: PolicyDoc[] = [];
  const byLink = new Map<string, PolicyDoc>();
  const byTitle = new Map<string, PolicyDoc>();
  const bySo = new Map<string, PolicyDoc[]>();

  const mergeInto = (target: PolicyDoc, extra: PolicyDoc) => {
    (Object.keys(target) as Array<keyof PolicyDoc>).forEach(key => {
      if (key === "documentKind") return;
      if (!target[key] && extra[key]) (target as unknown as Record<string, unknown>)[key] = extra[key];
    });
    // Gộp bản trùng không được nâng bài liên quan thành văn bản chính
    // thức: chỉ số hiệu/tệp văn bản thật mới giữ được nhãn official,
    // một bản trùng là "related" thì hạ nhãn xuống related.
    target.documentKind = target.so || target.pdf
      ? "official"
      : target.documentKind === "related" || extra.documentKind === "related"
        ? "related"
        : target.documentKind;
  };

  for (const doc of docs) {
    const linkKey = normalizeLinkKey(doc.link || doc.pdf);
    const titleKey = normalizeSearchText(doc.title);
    const soKey = normalizeSoKey(doc.so);
    let duplicate: PolicyDoc | undefined;
    if (linkKey && byLink.has(linkKey)) duplicate = byLink.get(linkKey);
    if (!duplicate && titleKey && byTitle.has(titleKey)) duplicate = byTitle.get(titleKey);
    if (!duplicate && soKey && bySo.has(soKey)) {
      duplicate = bySo.get(soKey)!.find(existing => {
        const a = normalizeSearchText(existing.coquan);
        const b = normalizeSearchText(doc.coquan);
        return !a || !b || a === b;
      });
    }
    if (duplicate) {
      mergeInto(duplicate, doc);
      continue;
    }
    // Bản sao: gộp bổ sung không sửa trực tiếp đối tượng trong state.
    const keptDoc = { ...doc };
    kept.push(keptDoc);
    if (linkKey) byLink.set(linkKey, keptDoc);
    if (titleKey) byTitle.set(titleKey, keptDoc);
    if (soKey) bySo.set(soKey, [...(bySo.get(soKey) || []), keptDoc]);
  }
  return kept;
};

/**
 * Văn bản mới ban hành trước; văn bản thiếu ngày xếp cuối (giữ thứ tự tương
 * đối) để dữ liệu cũ/không rõ ngày không chen lên đầu danh sách.
 */
export const sortPolicyDocsByDateDesc = (docs: PolicyDoc[]): PolicyDoc[] =>
  docs
    .map((doc, index) => ({ doc, index, timestamp: parseDisplayDateTime(doc.date) }))
    .sort((a, b) => {
      if (a.timestamp === null && b.timestamp === null) return a.index - b.index;
      if (a.timestamp === null) return 1;
      if (b.timestamp === null) return -1;
      if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp;
      return a.index - b.index;
    })
    .map(entry => entry.doc);
