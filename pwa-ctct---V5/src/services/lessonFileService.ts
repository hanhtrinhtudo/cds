import { apiClient } from "./apiClient";
import { validateLessonFile } from "../utils/lessonFile";
export interface LessonFileMeta { fileId: string; fileName: string; fileMime: string; fileSize: number; fileExt: string; uploadedAt: string; uploadedBy: string }
const toBase64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error("Không đọc được file đã chọn."));
  reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
  reader.readAsDataURL(file);
});
export const lessonFileService = {
  async upload(file: File): Promise<LessonFileMeta> {
    const error = validateLessonFile(file);
    if (error) throw new Error(error);
    const result: any = await apiClient.post("/api/lesson-files/upload", {
      fileName: file.name, fileMime: file.type, fileSize: file.size, dataBase64: await toBase64(file),
    });
    const meta = result?.file || result;
    if (!meta?.fileId) throw new Error("Máy chủ chưa xác nhận file đã lưu; chưa ghi nhận tải lên.");
    return meta;
  },
  async download(fileId: string): Promise<Blob & { fileName?: string }> {
    const result: any = await apiClient.post("/api/lesson-files/download", { fileId });
    const data = result?.file || result;
    if (!data?.dataBase64) throw new Error("Không tải được tài liệu bài giảng.");
    const binary = atob(data.dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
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
