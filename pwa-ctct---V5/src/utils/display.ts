// Nhãn hiển thị thân thiện cho học viên: không lộ mã kỹ thuật, slug, tên file hay đường dẫn nội bộ.

export const normalizeSearchText = (value?: unknown): string =>
  String(value || "")
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const TECHNICAL_PATTERN =
  /(public\/data|questions\.json|apps script|netlify|fallback|legacy|kế thừa|bản dựng|static|drive\.google|\.xlsx?\b|\.json\b|cds bank|ngân hàng câu hỏi cds)/i;

export const isTechnicalText = (value?: unknown): boolean =>
  TECHNICAL_PATTERN.test(String(value || ""));

/** Giải thích đáp án: bỏ nội dung kỹ thuật nội bộ, không bịa căn cứ. */
export const cleanExplanation = (value?: unknown): string => {
  const text = String(value || "").trim();
  if (!text || isTechnicalText(text)) return "";
  return text;
};

/** Tài liệu tham khảo: chỉ giữ nhãn văn bản thật, bỏ đường dẫn/tên file/mã kỹ thuật. */
export const cleanReference = (value?: unknown): string => {
  const text = String(value || "").trim();
  if (!text || isTechnicalText(text) || /^https?:\/\//i.test(text)) return "";
  return text;
};

/** Tên kỳ thi/bài kiểm tra: bỏ đuôi file và mã kỹ thuật. */
export const cleanExamTitle = (value?: unknown, fallback = "Kỳ kiểm tra"): string => {
  const text = String(value || "")
    .replace(/\.(xlsx?|docx?|pptx?|pdf|json)$/i, "")
    .replace(/\s*\(\d+\s*câu\)\s*$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || isTechnicalText(text)) return fallback;
  return text;
};

const SOURCE_LABELS: Record<string, string> = {
  "nguoi-dua-tin": "Người Đưa Tin",
  "nguoiduatin": "Người Đưa Tin",
  "vnexpress": "VnExpress",
  "vn-express": "VnExpress",
  "chinhphu": "Cổng Thông tin điện tử Chính phủ",
  "chinh-phu": "Cổng Thông tin điện tử Chính phủ",
  "dangcongsan": "Báo điện tử Đảng Cộng sản Việt Nam",
  "dangcongsan.hoatdong": "Báo điện tử Đảng Cộng sản Việt Nam",
  "dangcongsan.xaydung": "Báo điện tử Đảng Cộng sản Việt Nam",
  "qdnd": "Báo Quân đội nhân dân",
  "quandoinhandan": "Báo Quân đội nhân dân",
  "baochinhphu": "Báo điện tử Chính phủ",
  "nhandan": "Báo Nhân Dân",
  "tuoitre": "Tuổi Trẻ",
  "thanhnien": "Thanh Niên",
  "dantri": "Dân trí",
  "vietnamnet": "VietNamNet",
  "laodong": "Lao Động",
  "tienphong": "Tiền Phong",
  "giaoduc": "Giáo dục và Thời đại",
  "phapluat": "Pháp Luật",
  "legacy_apps_script": "Ban Biên tập",
  "cds": "Ban Biên tập"
};

/** Tên nguồn tin chính thức thay cho slug. */
export const friendlySourceName = (value?: unknown): string => {
  const raw = String(value || "").trim();
  if (!raw) return "Ban Biên tập";
  const key = raw.toLocaleLowerCase("vi").replace(/\s+/g, "-");
  if (SOURCE_LABELS[key]) return SOURCE_LABELS[key];
  const bare = key.replace(/\.(vn|com|net|org)$/, "");
  if (SOURCE_LABELS[bare]) return SOURCE_LABELS[bare];
  // Slug còn lại (chữ thường nối gạch/chấm, không dấu cách): không hiển thị thô.
  if (/^[a-z0-9]+([.-][a-z0-9]+)+$/.test(key)) return "Ban Biên tập";
  return raw;
};

const POLICY_TYPE_LABELS: Record<string, string> = {
  NGHI_DINH: "Nghị định",
  THONG_TU: "Thông tư",
  QUYET_DINH: "Quyết định",
  CONG_VAN: "Công văn",
  CHI_THI: "Chỉ thị",
  NGHI_QUYET: "Nghị quyết",
  LUAT: "Luật",
  PHAP_LENH: "Pháp lệnh",
  KE_HOACH: "Kế hoạch",
  HUONG_DAN: "Hướng dẫn",
  QUY_DINH: "Quy định",
  THONG_BAO: "Thông báo"
};

/** Mã loại văn bản -> nhãn tiếng Việt; mã lạ -> "Văn bản khác". */
export const policyTypeLabel = (value?: unknown): string => {
  const raw = String(value || "").trim();
  if (!raw) return "Văn bản khác";
  const key = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if (POLICY_TYPE_LABELS[key]) return POLICY_TYPE_LABELS[key];
  if (/^[A-Z0-9_]+$/.test(key)) return "Văn bản khác";
  return raw;
};

/** Đơn vị hiển thị: thiếu/không rõ/mã kỹ thuật -> trạng thái cập nhật, không in mã thô. */
export const displayUnitName = (value?: unknown): string => {
  const raw = String(value || "").trim();
  if (!raw) return "Đang cập nhật đơn vị";
  const normalized = normalizeSearchText(raw);
  if (
    ["chua xac dinh", "unknown", "undefined", "null", "cds legacy unit"].includes(normalized) ||
    /^[a-z0-9]+([_-][a-z0-9]+)+$/i.test(raw)
  ) {
    return "Đang cập nhật đơn vị";
  }
  return raw;
};

/** Avatar: một chữ cái đầu của từ cuối họ tên. */
export const avatarInitial = (fullName?: unknown): string => {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  const last = parts[parts.length - 1] || "";
  return (last.charAt(0) || "Đ").toLocaleUpperCase("vi");
};

/** Tên người trên bảng xếp hạng: không dùng username/email/slug thay tên thật. */
export const displayPersonName = (value?: unknown, username?: unknown): string => {
  const raw = String(value || "").trim();
  const account = String(username || "").trim();
  if (!raw) return "Học viên";
  if (account && raw.toLocaleLowerCase("vi") === account.toLocaleLowerCase("vi")) return "Học viên";
  if (raw.includes("@")) return "Học viên";
  if (/^[a-z0-9]+([._-][a-z0-9]+)*$/i.test(raw) && !/\s/.test(raw) && raw === raw.toLocaleLowerCase()) {
    // Một từ chữ thường không dấu trông như tài khoản đăng nhập.
    if (!/[àáâãèéêìíòóôõùúýăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(raw)) {
      return "Học viên";
    }
  }
  return raw;
};
