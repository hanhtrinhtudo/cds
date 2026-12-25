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
  if (!TYPES[ext]) return "Chỉ tải file Word (.doc, .docx), PDF (.pdf) hoặc PowerPoint (.ppt, .pptx).";
  if (!file.size) return "File trống, chưa tải lên.";
  if (file.size > LESSON_FILE_MAX_BYTES) return "File vượt quá 10 MB; hãy nén hoặc chia nhỏ tài liệu.";
  const mime = String(file.type || "").toLowerCase();
  if (mime && !TYPES[ext].includes(mime) && mime !== "application/octet-stream") return "Định dạng file không khớp phần mở rộng.";
  return "";
}
export const formatFileSize = (bytes: unknown) => {
  const n = Number(bytes || 0);
  return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};
