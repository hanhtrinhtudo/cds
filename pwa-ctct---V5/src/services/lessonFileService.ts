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

export interface DocumentKnowledgeMetadata {
  source?: string; versionLabel?: string;
  effectiveFrom?: string; effectiveTo?: string; effectiveLabel?: string;
  unit?: string; unitName?: string; audience?: string; scope?: string;
}
export interface DocumentAICheck {
  fileId: string; title: string; sourceKind: "lesson" | "library" | "legacy";
  status: "ready" | "partial" | "ocr_required" | "unreadable";
  label: string; message: string; textChars: number; readableRatio: number;
  pageCount?: number; chunkCount?: number; checksum: string; extractorVersion: string;
  preview: string; indexedAt: string; text?: string;
  metadata?: DocumentKnowledgeMetadata;
  source?: string; versionLabel?: string;
  effectiveFrom?: string; effectiveTo?: string; effectiveLabel?: string;
  unit?: string; unitName?: string; audience?: string; scope?: string;
}
const metaText = (value: any) => {
  const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : String(value ?? "").trim();
  return text || undefined;
};
const metaCount = (...values: any[]) => {
  for (const value of values) {
    const count = Number(value);
    if (value != null && value !== "" && Number.isFinite(count) && count >= 0) return Math.trunc(count);
  }
  return undefined;
};
// Máy chủ có thể trả số đoạn/metadata ở cấp ngoài hoặc trong metadata với
// vài tên trường tương đương; chuẩn hóa một lần tại service để UI và payload
// bài giảng dùng cùng chunkCount + hiệu lực/đơn vị/đối tượng.
export const normalizeDocumentAICheck = (raw: any): DocumentAICheck => {
  const check = (raw || {}) as DocumentAICheck & Record<string, any>;
  const nested = (check.metadata || {}) as Record<string, any>;
  const metadata: DocumentKnowledgeMetadata = {
    source: metaText(check.source || nested.source || nested.nguon),
    versionLabel: metaText(check.versionLabel || check.version || nested.versionLabel || nested.version || nested.phienBan),
    effectiveFrom: metaText(check.effectiveFrom || check.validFrom || nested.effectiveFrom || nested.validFrom || nested.hieuLucTu),
    effectiveTo: metaText(check.effectiveTo || check.validTo || nested.effectiveTo || nested.validTo || nested.hieuLucDen),
    effectiveLabel: metaText(check.effectiveLabel || nested.effectiveLabel || nested.hieuLuc),
    unit: metaText(check.unit || nested.unit),
    unitName: metaText(check.unitName || nested.unitName || nested.donVi),
    audience: metaText(check.audience || nested.audience || nested.doiTuong),
    scope: metaText(check.scope || nested.scope || nested.phamVi),
  };
  for (const key of Object.keys(metadata) as Array<keyof DocumentKnowledgeMetadata>)
    if (metadata[key] == null) delete metadata[key];
  return {
    ...check,
    chunkCount: metaCount(check.chunkCount, check.aiChunkCount, check.chunks, check.chunk_count,
      check.segmentCount, nested.chunkCount, nested.aiChunkCount),
    metadata: Object.keys(metadata).length ? metadata : undefined,
    ...metadata,
  };
};
const normalizeDocumentList = (result: any) => ({
  ...result,
  items: Array.isArray(result?.items) ? result.items.map(normalizeDocumentAICheck) : [],
});
const documentLibraryRequest = async (path: string, body: any) => {
  const token = localStorage.getItem("app_auth_token") || "";
  const response = await fetch(`/.netlify/functions/api/ai/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || data?.ok === false) throw new Error(data?.error || data?.message || "Chưa kiểm tra được tài liệu.");
  return data.data || data;
};
export const documentLibraryService = {
  check: async (input: any): Promise<DocumentAICheck> =>
    normalizeDocumentAICheck(await documentLibraryRequest("document-check", input)),
  reindex: async (input: any): Promise<DocumentAICheck> =>
    normalizeDocumentAICheck(await documentLibraryRequest("document-index", { ...input, force: true })),
  text: async (input: any): Promise<DocumentAICheck> =>
    normalizeDocumentAICheck(await documentLibraryRequest("document-text", input)),
  status: async (items: any[]): Promise<{ items: DocumentAICheck[]; counts: Record<string, number> }> =>
    normalizeDocumentList(await documentLibraryRequest("document-status", { items: items.slice(0, 5) })),
  audit: async (items: any[]): Promise<{ items: DocumentAICheck[]; counts: Record<string, number> }> =>
    normalizeDocumentList(await documentLibraryRequest("catalog-audit", { items: items.slice(0, 5) })),
};
