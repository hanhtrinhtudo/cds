import { apiClient } from "./apiClient";
import { expectedLessonFileEnvironment, previewEnvValue } from "../config/previewBackend";
import { lessonFileExtension, validateLessonFile, validateLessonFileBytes } from "../utils/lessonFile";
export interface LessonFileMeta {
  fileId: string; fileName: string; fileMime: string; fileSize: number; fileExt: string;
  uploadedAt: string; uploadedBy: string; fileSha256?: string; environment?: string;
}
const expectedEnvironment = (): "test" | "production" => {
  const env = expectedLessonFileEnvironment({
    VITE_DEPLOY_CONTEXT: previewEnvValue("VITE_DEPLOY_CONTEXT"),
    VITE_BACKEND_ISOLATION: previewEnvValue("VITE_BACKEND_ISOLATION"),
  });
  if (!env) throw new Error("LESSON_FOLDER_UNVERIFIED: Chưa xác minh được môi trường lưu tài liệu; chưa tải file.");
  return env;
};
const assertEnvironment = (meta: any, expected: string) => {
  if (String(meta?.environment || "") !== expected)
    throw new Error("LESSON_FOLDER_UNVERIFIED: Máy chủ chưa xác nhận tài liệu thuộc đúng môi trường; chưa ghi nhận file.");
};
const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};
export const lessonFileService = {
  async upload(file: File): Promise<LessonFileMeta> {
    const error = validateLessonFile(file);
    if (error) throw new Error(error);
    const expected = expectedEnvironment();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const contentError = validateLessonFileBytes(file.name, bytes);
    if (contentError) throw new Error(contentError);
    if (bytes.length !== file.size) throw new Error("File tải lên không đầy đủ; hãy thử lại.");
    const result: any = await apiClient.post("/api/lesson-files/upload", {
      fileName: file.name, fileMime: file.type, fileSize: file.size, dataBase64: toBase64(bytes),
    });
    const meta = result?.file || result;
    if (!meta?.fileId) throw new Error("Máy chủ chưa xác nhận file đã lưu; chưa ghi nhận tải lên.");
    assertEnvironment(meta, expected);
    if (Number(meta.fileSize) !== file.size || String(meta.fileExt || "") !== lessonFileExtension(file.name))
      throw new Error("Máy chủ xác nhận file không khớp file đã chọn; chưa ghi nhận tải lên.");
    return meta;
  },
  async download(fileId: string): Promise<Blob & { fileName?: string }> {
    const expected = expectedEnvironment();
    const result: any = await apiClient.post("/api/lesson-files/download", { fileId });
    const data = result?.file || result;
    if (!data?.dataBase64) throw new Error("Không tải được tài liệu bài giảng.");
    assertEnvironment(data, expected);
    const binary = atob(data.dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (data.fileSize != null && Number(data.fileSize) !== bytes.length)
      throw new Error("Tài liệu tải về không đầy đủ; hãy thử lại.");
    const contentError = validateLessonFileBytes(String(data.fileName || `bai-giang.${data.fileExt || ""}`), bytes);
    if (contentError) throw new Error(contentError);
    const blob = new Blob([bytes], { type: data.fileMime || "application/octet-stream" }) as Blob & { fileName?: string };
    blob.fileName = data.fileName;
    return blob;
  },
  async open(fileId: string, fileName = "bai-giang") {
    const blob = await this.download(fileId);
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      const a = document.createElement("a"); a.href = url; a.download = blob.fileName || fileName; a.click();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  async save(fileId: string, fileName = "bai-giang") {
    const blob = await this.download(fileId);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = blob.fileName || fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
};
