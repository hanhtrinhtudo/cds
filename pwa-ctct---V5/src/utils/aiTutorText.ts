// Chuẩn hóa văn bản trả lời của AI trước khi hiển thị: AI thường trộn nhiều
// ký hiệu đầu dòng ("• - ý", "- • ý", "• ý") khiến giao diện hiện thừa
// "• -". Parser gom các ý thành danh sách thật, chỉ giữ một dấu đầu dòng
// do giao diện vẽ, không đổi nội dung chữ của câu trả lời.

export type TutorTextBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "bulletList"; items: string[] }
  | { kind: "numberedList"; items: string[] };

const BULLET_CHARS = "•·▪◦●○";
const BULLET_MARKER = new RegExp(`^(?:[${BULLET_CHARS}]\\s*|[-*+]\\s+)`);
const NUMBERED_MARKER = /^\d{1,2}[.)]\s+/;

/** Bỏ mọi ký hiệu đầu dòng lặp ("• - ", "- • ", "• ") khỏi một ý. */
export const stripTutorBulletPrefix = (line: string): string => {
  let text = String(line || "").trim();
  for (;;) {
    const match = text.match(BULLET_MARKER);
    if (!match) return text;
    text = text.slice(match[0].length).trimStart();
  }
};

const isBulletLine = (line: string): boolean => BULLET_MARKER.test(line.trim());

/**
 * Tách câu trả lời thành đoạn văn / tiêu đề / danh sách. Dấu "• -" nằm giữa
 * một dòng dài cũng được coi là điểm bắt đầu ý mới.
 */
export const parseTutorTextBlocks = (value: string): TutorTextBlock[] => {
  const normalized = String(value || "")
    .replace(/\r\n?/g, "\n")
    // "ý một • - ý hai" -> hai dòng ý riêng, không hiện "• -" trong đoạn văn.
    .replace(new RegExp(`\\s*[${BULLET_CHARS}]\\s*[-–—]\\s+`, "g"), "\n- ")
    .replace(new RegExp(`\\s+[-–—]\\s*[${BULLET_CHARS}]\\s+`, "g"), "\n- ");

  const blocks: TutorTextBlock[] = [];
  const pushListItem = (kind: "bulletList" | "numberedList", item: string) => {
    const last = blocks[blocks.length - 1];
    if (last && last.kind === kind) last.items.push(item);
    else blocks.push({ kind, items: [item] });
  };

  for (const rawLine of normalized.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    // Dòng tiếp nối của một mục danh sách (vd. "   Đáp án đối chiếu: ..."
    // trong Ôn tập) phải nằm trong cùng <li>. Nếu tách thành đoạn văn,
    // mục đánh số kế tiếp tạo <ol> mới và trình duyệt đánh lại từ 1.
    const last = blocks[blocks.length - 1];
    const isListContinuation =
      last &&
      (last.kind === "numberedList" || last.kind === "bulletList") &&
      (/^\s{2,}\S/.test(rawLine) || /^Đáp án đối chiếu\s*:/i.test(line));
    if (isListContinuation && !NUMBERED_MARKER.test(line) && !isBulletLine(line)) {
      last.items[last.items.length - 1] += `\n${line}`;
      continue;
    }

    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      blocks.push({ kind: "heading", text: stripTutorBulletPrefix(heading[1]) });
      continue;
    }
    if (NUMBERED_MARKER.test(line)) {
      pushListItem("numberedList", stripTutorBulletPrefix(line.replace(NUMBERED_MARKER, "")));
      continue;
    }
    if (isBulletLine(line)) {
      const item = stripTutorBulletPrefix(line);
      if (item) pushListItem("bulletList", item);
      continue;
    }
    blocks.push({ kind: "paragraph", text: line });
  }
  return blocks;
};
