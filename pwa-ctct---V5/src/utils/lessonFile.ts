import { formatViNumber } from "./display";

export const LESSON_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const LESSON_FILE_ACCEPT = ".doc,.docx,.pdf,.ppt,.pptx";
const TYPES: Record<string, string[]> = {
  doc: ["application/msword"], docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  pdf: ["application/pdf"], ppt: ["application/vnd.ms-powerpoint"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
};
export const lessonFileExtension = (name: string) => String(name || "").split(".").pop()?.toLowerCase() || "";
export function validateLessonFile(file: { name: string; size: number; type?: string }): string {
  const ext = lessonFileExtension(file.name);
  if (!TYPES[ext] || !String(file.name || "").slice(0, -(ext.length + 1)).trim())
    return "Chỉ tải file Word (.doc, .docx), PDF (.pdf) hoặc PowerPoint (.ppt, .pptx).";
  if (!file.size) return "File trống, chưa tải lên.";
  if (file.size > LESSON_FILE_MAX_BYTES) return "File vượt quá 10 MB; hãy nén hoặc chia nhỏ tài liệu.";
  // Declared MIME is untrusted: a specific mismatch is rejected here, while
  // empty/octet-stream is only accepted after the magic-byte check below
  // (and again on the server, which is authoritative).
  const mime = String(file.type || "").toLowerCase().split(";")[0].trim();
  if (mime && !TYPES[ext].includes(mime) && mime !== "application/octet-stream") return "Định dạng file không khớp phần mở rộng.";
  return "";
}

/** Content kind from magic bytes. doc/ppt share the OLE/CFB container and
 * cannot be distinguished by magic alone; docx/pptx are both ZIP, so the
 * OOXML part names inside the archive decide. */
export type LessonFileKind = "pdf" | "ole" | "docx" | "pptx" | "zip" | "";
export function lessonFileKind(bytes: Uint8Array): LessonFileKind {
  const starts = (sig: number[]) => bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (starts([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "ole"; // OLE/CFB: .doc/.ppt
  if (starts([0x50, 0x4b, 0x03, 0x04])) { // ZIP local header: OOXML
    // Part names are stored uncompressed in local/central headers.
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192)
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const word = text.includes("word/document.xml");
    const ppt = text.includes("ppt/presentation.xml");
    if (!text.includes("[Content_Types].xml") || word === ppt) return "zip";
    return word ? "docx" : "pptx";
  }
  return "";
}
const KIND_FOR_EXT: Record<string, LessonFileKind> = { doc: "ole", ppt: "ole", docx: "docx", pptx: "pptx", pdf: "pdf" };
export function validateLessonFileBytes(name: string, bytes: Uint8Array): string {
  const ext = lessonFileExtension(name);
  if (!KIND_FOR_EXT[ext]) return "Chỉ tải file Word (.doc, .docx), PDF (.pdf) hoặc PowerPoint (.ppt, .pptx).";
  if (!bytes.length) return "File trống, chưa tải lên.";
  if (bytes.length > LESSON_FILE_MAX_BYTES) return "File vượt quá 10 MB; hãy nén hoặc chia nhỏ tài liệu.";
  if (lessonFileKind(bytes) !== KIND_FOR_EXT[ext])
    return "Nội dung file không khớp phần mở rộng; file có thể đã bị đổi tên hoặc hỏng.";
  return "";
}
export const formatFileSize = (bytes: unknown) => {
  const n = Number(bytes || 0);
  return n >= 1048576 ? `${formatViNumber(n / 1048576, 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};
