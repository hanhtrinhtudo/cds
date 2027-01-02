import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { validateLessonFile, validateLessonFileBytes, LESSON_FILE_MAX_BYTES } from "../src/utils/lessonFile.ts";
import { expectedLessonFileEnvironment } from "../src/config/previewBackend.ts";
import { normalizeQualityRecord } from "../src/utils/educationQualityRecords.ts";

// FILE02 client: extension / declared MIME / size
for (const [name, type] of [["a.doc", "application/msword"], ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["a.pdf", "application/pdf"], ["a.ppt", "application/vnd.ms-powerpoint"], ["a.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"]])
  assert.equal(validateLessonFile({ name, size: 100, type }), "", name);
assert.match(validateLessonFile({ name: "a.exe", size: 100, type: "application/octet-stream" }), /Chỉ tải/);
assert.match(validateLessonFile({ name: ".pdf", size: 100, type: "application/pdf" }), /Chỉ tải/);
assert.match(validateLessonFile({ name: "a.pdf", size: LESSON_FILE_MAX_BYTES + 1, type: "application/pdf" }), /10 MB/);
assert.match(validateLessonFile({ name: "a.pdf", size: 100, type: "image/png" }), /không khớp/);

// FILE02 client: magic bytes (renamed files must not pass)
const pdf = new TextEncoder().encode("%PDF-1.7\nbody");
const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3]);
const ooxml = (part: string) => new TextEncoder().encode(`PK\x03\x04....[Content_Types].xml....${part}....`);
assert.equal(validateLessonFileBytes("a.pdf", pdf), "");
assert.equal(validateLessonFileBytes("a.doc", ole), "");
assert.equal(validateLessonFileBytes("a.ppt", ole), "");
assert.equal(validateLessonFileBytes("a.docx", ooxml("word/document.xml")), "");
assert.equal(validateLessonFileBytes("a.pptx", ooxml("ppt/presentation.xml")), "");
assert.match(validateLessonFileBytes("a.pdf", new TextEncoder().encode("MZ\x90\x00exe")), /không khớp/);
assert.match(validateLessonFileBytes("a.docx", ooxml("ppt/presentation.xml")), /không khớp/);
assert.match(validateLessonFileBytes("a.pptx", ooxml("word/document.xml")), /không khớp/);
assert.match(validateLessonFileBytes("a.docx", new TextEncoder().encode("PK\x03\x04plain-zip")), /không khớp/);
assert.match(validateLessonFileBytes("a.pdf", ole), /không khớp/);
assert.match(validateLessonFileBytes("a.docx", pdf), /không khớp/);

// FILE01 client: expected environment is fail-closed
assert.equal(expectedLessonFileEnvironment({ VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "verified-test" }), "test");
assert.equal(expectedLessonFileEnvironment({ VITE_DEPLOY_CONTEXT: "production", VITE_BACKEND_ISOLATION: "" }), "production");
assert.equal(expectedLessonFileEnvironment({ VITE_DEPLOY_CONTEXT: "deploy-preview", VITE_BACKEND_ISOLATION: "" }), "");
assert.equal(expectedLessonFileEnvironment({ VITE_DEPLOY_CONTEXT: "production", VITE_BACKEND_ISOLATION: "verified-test" }), "");
assert.equal(expectedLessonFileEnvironment({}), "");

const ui = readFileSync(new URL("../src/components/CdsV2Center.tsx", import.meta.url), "utf8");
for (const text of ["Thêm bài giảng", "Tải bài giảng có sẵn", "Soạn nội dung trực tiếp", "Thay thế file", "Xem trước / mở kiểm tra", "Đã tải file lên."]) assert.ok(ui.includes(text), text);

// FILE01-04 server: static contract in both Apps Script sources
const sources: Record<string, string> = {};
for (const [path, env, folder, prop] of [
  ["../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", "test", "CDS_BAI_GIANG_TEST", "LESSON_FILE_FOLDER_ID_TEST"],
  ["../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs", "production", "CDS_BAI_GIANG", "LESSON_FILE_FOLDER_ID_PRODUCTION"],
] as const) {
  const gs = readFileSync(new URL(path, import.meta.url), "utf8");
  sources[env] = gs;
  assert.ok(gs.includes("lesson_file_upload") && gs.includes("lesson_file_download"), path);
  assert.ok(!gs.includes("getFoldersByName"), `${path}: no name-only folder lookup`);
  assert.ok(gs.includes(`LESSON_FILE_ENV_='${env}'`), path);
  assert.ok(gs.includes(`LESSON_FILE_FOLDER_NAME_='${folder}'`), path);
  assert.ok(gs.includes(`LESSON_FILE_FOLDER_PROPERTY_='${prop}'`), path);
  assert.ok(gs.includes("DriveApp.getFolderById(id)"), `${path}: pinned ID lookup`);
  for (const code of ["LESSON_FOLDER_NOT_PINNED", "LESSON_FOLDER_MISMATCH", "LESSON_FOLDER_UNVERIFIED",
    "LESSON_FILE_FOLDER_MISMATCH", "LESSON_FILE_CONTENT_MISMATCH", "LESSON_FILE_INTEGRITY"])
    assert.ok(gs.includes(code), `${path}: ${code}`);
  assert.ok(!gs.includes(".setSharing("), `${path}: không chia sẻ công khai`);
  assert.ok(gs.includes("lessonFileAssertRecord_(actor,next,existing);"), `${path}: record-write guard wired`);
  assert.ok(gs.includes("f==='previousFiles'?100000:4000"), `${path}: previousFiles not truncated at 4000`);
}
assert.ok(!sources.test.includes("LESSON_FILE_FOLDER_NAME_='CDS_BAI_GIANG'"), "TEST must not target the Production folder name");

// FILE01-04 server: behavioral harness over the extracted TEST block with a
// stubbed Drive. No network, no real Drive, synthetic files only.
function loadBlock(gs: string, stubs: Record<string, any>) {
  const begin = gs.indexOf("/* WP03 FILE01-04 BEGIN");
  const end = gs.indexOf("/* WP03 FILE01-04 END */");
  assert.ok(begin >= 0 && end > begin, "WP03 block markers");
  const code = gs.slice(begin, end);
  const names = Object.keys(stubs);
  const factory = new Function(...names,
    `${code}\nreturn {authorizeLessonFileDrive,actionLessonFileUpload_,actionLessonFileDownload_,lessonFileAssertRecord_,lessonFileFolder_};`);
  return factory(...names.map(n => stubs[n]));
}
let seq = 0;
class FakeFile {
  id = `file_${++seq}`; description = ""; trashed = false; parents: any[] = [];
  constructor(public name: string, public bytes: number[], public mime: string) {}
  getId() { return this.id; } getName() { return this.name; } getSize() { return this.bytes.length; }
  isTrashed() { return this.trashed; } setTrashed(v: boolean) { this.trashed = v; }
  getDescription() { return this.description; } setDescription(v: string) { this.description = v; }
  getParents() { const list = [...this.parents]; return { hasNext: () => list.length > 0, next: () => list.shift() }; }
  getBlob() { return { getBytes: () => [...this.bytes], getContentType: () => this.mime }; }
}
class FakeFolder {
  id = `folder_${++seq}`; description = ""; trashed = false; files: FakeFile[] = [];
  constructor(public name: string) {}
  getId() { return this.id; } getName() { return this.name; }
  isTrashed() { return this.trashed; }
  getDescription() { return this.description; } setDescription(v: string) { this.description = v; }
  createFile(blob: any) { const f = new FakeFile(blob.name, blob.bytes, blob.mime); f.parents = [this]; this.files.push(f); return f; }
}
function makeWorld() {
  const folders = new Map<string, FakeFolder>(), files = new Map<string, FakeFile>();
  const props = new Map<string, string>();
  const actors: Record<string, any> = {
    mgr: { id: "mgr1", role: "instructor", unit: "Ban CHQS xã Yên Thế" },
    mgrOtherUnit: { id: "mgr2", role: "instructor", unit: "Đơn vị khác" },
    learner: { id: "lrn1", role: "member", unit: "Ban CHQS xã Yên Thế" },
    learnerOtherUnit: { id: "lrn2", role: "member", unit: "Đơn vị khác" },
  };
  const world: any = { folders, files, props, actors, records: [] as any[] };
  const stubs = {
    SP: { getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) },
    DriveApp: {
      createFolder: (name: string) => { const f = new FakeFolder(name); folders.set(f.id, f); return f; },
      getFolderById: (id: string) => { const f = folders.get(id); if (!f) throw new Error("not found"); return f; },
      getFileById: (id: string) => {
        for (const folder of folders.values()) { const f = folder.files.find(x => x.id === id); if (f) return f; }
        const f = files.get(id); if (!f) throw new Error("not found"); return f;
      },
    },
    Utilities: {
      base64Decode: (s: string) => [...Buffer.from(s, "base64")].map(b => b > 127 ? b - 256 : b),
      base64Encode: (bytes: number[]) => Buffer.from(bytes.map(b => b & 255)).toString("base64"),
      newBlob: (bytes: number[], mime: string, name: string) => ({ bytes, mime, name }),
      computeDigest: (_algo: any, bytes: number[]) =>
        [...createHash("sha256").update(Buffer.from(bytes.map(b => b & 255))).digest()].map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { SHA_256: "SHA_256" },
    },
    Logger: { log: () => {} },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    requireActor_: (token: string) => { const a = actors[token]; if (!a) throw new Error("UNAUTHORIZED"); return a; },
    qualityIsManager_: (a: any) => ["admin", "political_officer", "instructor", "leader"].includes(a.role),
    qualitySameUnit_: (a: any, r: any) => a.role === "admin" || a.unit === r.unit,
    canonicalUnitName_: (u: string) => String(u || ""),
    qualityRows_: () => world.records,
    nowISO: () => "2026-12-26T00:00:00.000Z",
    j: (obj: any) => obj,
  };
  world.api = loadBlock(sources.test, stubs);
  return world;
}
const uploadBody = (token: string, name: string, bytes: Uint8Array, mime = "application/pdf") =>
  ({ token, fileName: name, fileMime: mime, fileSize: bytes.length, dataBase64: Buffer.from(bytes).toString("base64") });

// FILE01: unpinned -> upload fails closed, nothing created
{
  const w = makeWorld();
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", pdf)), /LESSON_FOLDER_NOT_PINNED/);
  assert.equal(w.folders.size, 0);
  // authorize creates + pins the TEST folder; second run reuses the pin
  const first = w.api.authorizeLessonFileDrive();
  assert.equal(first.folderName, "CDS_BAI_GIANG_TEST"); assert.equal(first.environment, "test"); assert.equal(first.created, true);
  assert.equal(w.props.get("LESSON_FILE_FOLDER_ID_TEST"), first.folderId);
  const second = w.api.authorizeLessonFileDrive();
  assert.equal(second.folderId, first.folderId); assert.equal(second.created, false);
  assert.equal(w.folders.size, 1);
}
// FILE01: pinning the Production folder (by ID) into TEST is rejected, never relabelled
{
  const w = makeWorld();
  const prod = new FakeFolder("CDS_BAI_GIANG"); w.folders.set(prod.id, prod);
  w.props.set("LESSON_FILE_FOLDER_ID_TEST", prod.id);
  assert.throws(() => w.api.authorizeLessonFileDrive(), /LESSON_FOLDER_MISMATCH/);
  assert.equal(prod.description, "", "prod folder must not be relabelled");
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", pdf)), /LESSON_FOLDER_MISMATCH/);
  assert.equal(prod.files.length, 0, "nothing written to prod folder");
}
// FILE01: pinned but unmarked folder fails closed until authorize verifies it
{
  const w = makeWorld();
  const folder = new FakeFolder("CDS_BAI_GIANG_TEST"); w.folders.set(folder.id, folder);
  w.props.set("LESSON_FILE_FOLDER_ID_TEST", folder.id);
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", pdf)), /LESSON_FOLDER_UNVERIFIED/);
  w.api.authorizeLessonFileDrive();
  const ok = w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", pdf));
  assert.equal(ok.file.environment, "test");
  assert.equal(folder.files.length, 1);
}
// FILE02 server: magic/MIME/size/role validation
{
  const w = makeWorld(); w.api.authorizeLessonFileDrive();
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("learner", "a.pdf", pdf)), /FORBIDDEN/);
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", new TextEncoder().encode("MZ exe"))), /LESSON_FILE_CONTENT_MISMATCH/);
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.docx", ooxml("ppt/presentation.xml"),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document")), /LESSON_FILE_CONTENT_MISMATCH/);
  assert.throws(() => w.api.actionLessonFileUpload_(uploadBody("mgr", "a.pdf", pdf, "image/png")), /không khớp/);
  assert.throws(() => w.api.actionLessonFileUpload_({ ...uploadBody("mgr", "a.pdf", pdf), fileSize: pdf.length + 1 }), /không đầy đủ/);
  assert.throws(() => w.api.actionLessonFileUpload_({ ...uploadBody("mgr", "a.pdf", pdf), fileSize: LESSON_FILE_MAX_BYTES + 1 }), /10 MB/);
  const ok = w.api.actionLessonFileUpload_(uploadBody("mgr", "bai 1.pdf", pdf));
  assert.match(ok.file.fileSha256, /^[0-9a-f]{64}$/);
  assert.equal(ok.file.fileSize, pdf.length);
}
// FILE03/04: state + scope access, previous versions manager-only, history preserved
{
  const w = makeWorld(); w.api.authorizeLessonFileDrive();
  const v1 = w.api.actionLessonFileUpload_(uploadBody("mgr", "v1.pdf", pdf)).file;
  const v2 = w.api.actionLessonFileUpload_(uploadBody("mgr", "v2.pdf", pdf)).file;
  const lesson = (status: string, payload: any) =>
    ({ id: "lesson1", type: "lesson", status, unit: "Ban CHQS xã Yên Thế", createdBy: "mgr1", payload });
  // orphan preview: uploader only
  assert.ok(w.api.actionLessonFileDownload_({ token: "mgr", fileId: v1.fileId }).file.dataBase64);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learner", fileId: v1.fileId }), /FORBIDDEN/);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "mgrOtherUnit", fileId: v1.fileId }), /FORBIDDEN/);
  // draft: manager same unit yes, learner no, manager other unit no
  w.records = [lesson("draft", { fileId: v1.fileId })];
  assert.ok(w.api.actionLessonFileDownload_({ token: "mgr", fileId: v1.fileId }).file.dataBase64);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learner", fileId: v1.fileId }), /FORBIDDEN/);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "mgrOtherUnit", fileId: v1.fileId }), /FORBIDDEN/);
  // published current: learner same unit yes, other unit no; retired: learner no
  w.records = [lesson("published", { fileId: v2.fileId, previousFiles: JSON.stringify([{ fileId: v1.fileId }]) })];
  assert.ok(w.api.actionLessonFileDownload_({ token: "learner", fileId: v2.fileId }).file.dataBase64);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learnerOtherUnit", fileId: v2.fileId }), /FORBIDDEN/);
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learner", fileId: v1.fileId }), /FORBIDDEN/, "previous version is manager-only");
  assert.ok(w.api.actionLessonFileDownload_({ token: "mgr", fileId: v1.fileId }).file.dataBase64, "manager can audit previous version");
  w.records = [lesson("retired", { fileId: v2.fileId })];
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learner", fileId: v2.fileId }), /FORBIDDEN/);
  // FILE04 record write: client drops history + spoofs metadata; server preserves + rewrites
  const existing = lesson("draft", { fileId: v1.fileId, fileName: "v1.pdf", fileSha256: v1.fileSha256 });
  const next = lesson("draft", { contentMethod: "upload", fileId: v2.fileId, fileName: "spoofed.pdf", fileSize: "1", previousFiles: "[]" });
  w.api.lessonFileAssertRecord_(w.actors.mgr, next, existing);
  const previous = JSON.parse(next.payload.previousFiles);
  assert.equal(previous.length, 1); assert.equal(previous[0].fileId, v1.fileId);
  assert.equal(next.payload.fileName, "v2.pdf"); assert.equal(next.payload.fileSize, String(pdf.length));
  assert.equal(next.payload.fileSha256, v2.fileSha256);
  // FILE04: switching to direct content preserves the file as previous, clears current
  const direct = lesson("draft", { contentMethod: "direct", content: "x", fileId: v2.fileId });
  w.api.lessonFileAssertRecord_(w.actors.mgr, direct, lesson("draft", { fileId: v2.fileId }));
  assert.equal(direct.payload.fileId, "");
  assert.equal(JSON.parse(direct.payload.previousFiles)[0].fileId, v2.fileId);
  // FILE01/03: referencing a file outside the pinned folder is rejected at write and download
  const outside = new FakeFile("prod.pdf", [...pdf], "application/pdf");
  outside.description = JSON.stringify({ kind: "cds_lesson_file", environment: "production", folderId: "prod-folder", uploadedBy: "mgr1", unit: "Ban CHQS xã Yên Thế", fileExt: "pdf" });
  w.files.set(outside.id, outside);
  assert.throws(() => w.api.lessonFileAssertRecord_(w.actors.mgr,
    lesson("draft", { contentMethod: "upload", fileId: outside.id }), null), /LESSON_FILE_FOLDER_MISMATCH/);
  w.records = [lesson("published", { fileId: outside.id })];
  assert.throws(() => w.api.actionLessonFileDownload_({ token: "learner", fileId: outside.id }), /LESSON_FILE_FOLDER_MISMATCH/);
  // published upload-method lesson without a stored file is rejected
  assert.throws(() => w.api.lessonFileAssertRecord_(w.actors.mgr,
    lesson("published", { contentMethod: "upload" }), null), /LESSON_FILE_REQUIRED/);
  const ui=readFileSync(new URL("../src/components/CdsV2Center.tsx",import.meta.url),"utf8");
  const svc=readFileSync(new URL("../src/services/lessonFileService.ts",import.meta.url),"utf8");
  const api=readFileSync(new URL("../netlify/functions/api.ts",import.meta.url),"utf8");
  // Thư viện chỉ là kho chứa: không nhấn AI đọc/lập chỉ mục trên giao
  // diện (kiểm tra/lập chỉ mục ngầm khi tải lên vẫn giữ ở service/backend).
  for(const needle of ["Rà soát toàn kho","Xem nội dung AI đọc","Tự kiểm tra AI và lập chỉ mục","Thông tin mặc định (không bắt buộc)","AI: {label}","đoạn`"])
    assert.ok(!ui.includes(needle),`Thư viện không hiện thừa: ${needle}`);
  for(const needle of ["aiIndexStatus","Chưa phát hành được","resetDocumentFormState","documentLibraryService.check"])
    assert.ok(ui.includes(needle),needle);
  // Thư viện quản trị một danh sách chung duy nhất: không heading Kho tri
  // thức riêng, không danh sách/phân trang bản ghi riêng trùng danh sách
  // tài liệu; duyệt/phát hành/chỉnh sửa trên cùng dòng.
  assert.ok(!ui.includes("<h3 className=\"font-extrabold\">Kho tri thức CDS</h3>"),"không heading Kho tri thức trùng Thư viện");
  for(const needle of ["unifiedLibraryItems","Danh sách Thư viện","!unifiedLibrary && pagedRows.map",
    "!unifiedLibrary && filteredRows.length > 0 && <PaginationControls","biz.transitions.filter(([from]) => from === record.status)"])
    assert.ok(ui.includes(needle),needle);
  for(const needle of ["document-check","document-index","document-text","catalog-audit","document-status"])assert.ok(svc.includes(needle)&&api.includes(needle),needle);
  // Bài giảng: tải file có sẵn chỉ file + tên (không kế hoạch/planId); soạn trực tiếp
  // mới hiện kết cấu GDCT dân quân (Mở đầu/Ý định/Nội dung/Kết luận/
  // Hướng dẫn thảo luận, ôn luyện), thông tin bổ sung thu gọn.
  for(const needle of ["LESSON_STRUCTURE","Mở đầu","Phần một: Ý định bài giảng","Phần hai: Nội dung","Kết luận",
    "Phần ba: Hướng dẫn thảo luận, ôn luyện và hoạt động bổ trợ","methodInstructor","discussionMethodLeader",
    'lessonMethod === "upload" ? ["title"]',"titleFromFileName","Thông tin bổ sung","LESSON_ADVANCED_KEYS"])
    assert.ok(ui.includes(needle),needle);
  const lessonForm=ui.slice(ui.indexOf('{type === "lesson" ? lessonMethod'),ui.indexOf('type === "library" ? <>'));
  assert.ok(lessonForm.indexOf('f.key === "title"')<lessonForm.indexOf("LESSON_STRUCTURE.map"),"upload tối thiểu trước kết cấu soạn trực tiếp");
  assert.ok(!lessonForm.includes("planId") && ui.includes('delete payload.planId'),
    "form bài giảng không có trường planId; planId lịch sử bị loại khi ghi");
  // Draft form giáo viên qua reload: whitelist theo user, TTL, khôi phục
  // tự mở form, xóa khi lưu/đóng chủ động, không lưu token/File object.
  for(const needle of ["cds_lesson_form_draft:","LESSON_DRAFT_KEYS","LESSON_DRAFT_TTL_MS","readLessonDraft","writeLessonDraft","clearLessonDraft","Đã khôi phục bản nháp bài giảng chưa lưu","cần chọn lại file","closeFormDiscardingDraft","mountedAreaRef"])
    assert.ok(ui.includes(needle),needle);
  assert.ok(!ui.includes("cds_lesson_form_draft:${localStorage.getItem"),"draft key không chứa token");
  const draftBlock=ui.slice(ui.indexOf("const LESSON_DRAFT_KEYS"),ui.indexOf("export default function CdsV2Center"));
  assert.ok(!/app_auth_token|password|selectedLessonFile/.test(draftBlock),"draft whitelist không token/mật khẩu/File object");
  for(const needle of ["chunkCount?: number","DocumentKnowledgeMetadata","normalizeDocumentAICheck","metadata?: DocumentKnowledgeMetadata","effectiveFrom?: string","unitName?: string","audience?: string"])
    assert.ok(svc.includes(needle),needle);
  const approvedExisting=lesson("approved",{contentMethod:"upload",fileId:v1.fileId,fileSha256:v1.fileSha256});
  assert.throws(()=>w.api.lessonFileAssertRecord_(w.actors.mgr,lesson("published",{contentMethod:"upload",fileId:v1.fileId}),approvedExisting),/AI_DOCUMENT_NOT_READY/);
  const ready=lesson("published",{contentMethod:"upload",fileId:v1.fileId,aiIndexStatus:"ready",aiIndexChecksum:v1.fileSha256,aiExtractorVersion:"doc-extractor-v2"});
  w.api.lessonFileAssertRecord_(w.actors.mgr,ready,approvedExisting);assert.equal(ready.payload.aiIndexStatus,"ready");

  // Thư viện một chạm: kéo thả/chọn nhiều file, tự điền mặc định, tự
  // upload→lưu nháp chờ duyệt, tiến độ/thử lại từng file. Chỉnh sửa chỉ
  // còn tên tài liệu + trạng thái + Lưu/Đóng; metadata giữ ngầm trong
  // payload cũ, không hiện Nguồn/Phạm vi/Phiên bản/Nội dung/Đường dẫn.
  for(const needle of ["Kéo thả tài liệu vào đây hoặc bấm để chọn file","multiple accept={LESSON_FILE_ACCEPT}",
    "onDrop={e=>{e.preventDefault();setLibraryDragOver(false);addLibraryFiles(e.dataTransfer.files);}}",
    "addLibraryFiles","processLibraryUploads","libraryDefaults","uniqueLibraryTitle",
    "Đã đưa vào Thư viện, chờ duyệt","Thử lại","Chỉnh sửa tài liệu","Trạng thái: {statusVn(editing.status)}",
    '{editing && biz.fields.filter(f => f.key === "title").map(f => renderField(f))}',
    "sourceKind:\"library\"","saveRecord(\"library\"","status:\"draft\"","sourceKind"])
    assert.ok(ui.includes(needle),needle);
  const libraryForm=ui.slice(ui.indexOf('type === "library" ? <>'),ui.indexOf('biz.fields.map(f => renderField(f))}',ui.indexOf('type === "library" ? <>')));
  assert.ok(!libraryForm.includes("<details"),"upload Thư viện không còn mục thông tin mặc định thu gọn");
  assert.ok(!libraryForm.includes('required'),"upload Thư viện không bắt nhập form");
  const libraryFields=ui.slice(ui.indexOf('library: { type: "library"'),ui.indexOf('interactive: { type: "interactive"'));
  assert.ok(libraryFields.includes('{ key: "title", label: "Tên tài liệu" }'),"form Thư viện chỉ có tên tài liệu");
  for(const needle of ['label: "Nguồn"','label: "Phạm vi sử dụng"','label: "Phiên bản"',
    'label: "Nội dung học liệu"','label: "Đường dẫn được phép"',"required: true"])
    assert.ok(!libraryFields.includes(needle),`form sửa Thư viện không hiện metadata: ${needle}`);
  assert.ok(ui.includes('type === "library" && editing\n      ? { ...editing.payload, title: String(form.title || "").trim() }'),
    "đổi tên Thư viện giữ ngầm toàn bộ metadata payload cũ");
  assert.ok(ui.includes('type === "library" && editing && !String(form.title || "").trim()'),
    "tên tài liệu trống bị chặn khi chỉnh sửa");
  // Hồi quy live 9f61fbf: lưu Chỉnh sửa Thư viện không được làm nút
  // Thêm bài giảng kẹt Đang lưu. State lưu tách theo biểu mẫu/bản ghi,
  // finally reset trước khi tải lại danh sách; tải file bài giảng có
  // trạng thái riêng, không dùng cờ busy chung cho nút lưu.
  for(const needle of ["const [savingForm, setSavingForm]","const savingFormRef",
    "const currentFormKey = `${type}:${editing?.id || \"new\"}`",
    "const formSaving = savingForm === currentFormKey",
    "if (savingFormRef.current) return;","const saveKey = currentFormKey",
    "setSavingForm(cur => cur === saveKey ? null : cur)",
    "if (saved) { await load(); notifyChanged(); }",
    "const [lessonUploading, setLessonUploading]",
    'disabled={formSaving || lessonUploading}','{formSaving ? "Đang lưu…"'])
    assert.ok(ui.includes(needle),needle);
  const saveBlock=ui.slice(ui.indexOf("const save = async"),ui.indexOf("const executeTransition"));
  assert.ok(saveBlock.indexOf("finally")<saveBlock.indexOf("if (saved) { await load()"),
    "reset trạng thái lưu trong finally trước khi tải lại danh sách");
  assert.ok(!saveBlock.includes("setBusy(true)"),"lưu biểu mẫu không dùng cờ busy chung");
  for(const gs of [sources.test,sources.production])
    assert.ok(gs.includes("thông tin mặc định để trống vẫn lưu được")&&gs.includes("payload.versionLabel=String(oldLibrary.versionLabel"),"backend tự điền thông tin Thư viện trống");
  const emptyLibrary=normalizeQualityRecord(
    {id:"mgr1",role:"instructor",unit:"Ban CHQS xã Yên Thế"},
    {id:"library-empty",type:"library",status:"draft",payload:{title:"",source:"",scope:"",versionLabel:"",fileName:"Dân_tộc-tôn_giáo.pdf"}});
  assert.equal(emptyLibrary.payload.title,"Dân tộc tôn giáo");
  assert.equal(emptyLibrary.payload.source,"Tài liệu của Ban CHQS xã Yên Thế");
  assert.equal(emptyLibrary.payload.scope,"Người học thuộc Ban CHQS xã Yên Thế");
  assert.equal(emptyLibrary.payload.versionLabel,"Bản 1");
  // Backend: file Thư viện riêng tư theo trạng thái duyệt/phát hành,
  // metadata máy chủ ghi lại, chưa đạt AI thì chặn phát hành.
  const lib=(status:string,payload:any)=>({id:"library1",type:"library",status,unit:"Ban CHQS xã Yên Thế",createdBy:"mgr1",payload});
  w.records=[lib("draft",{fileId:v1.fileId})];
  assert.ok(w.api.actionLessonFileDownload_({token:"mgr",fileId:v1.fileId}).file.dataBase64);
  assert.throws(()=>w.api.actionLessonFileDownload_({token:"learner",fileId:v1.fileId}),/FORBIDDEN/);
  w.records=[lib("published",{fileId:v1.fileId})];
  assert.ok(w.api.actionLessonFileDownload_({token:"learner",fileId:v1.fileId}).file.dataBase64);
  assert.throws(()=>w.api.actionLessonFileDownload_({token:"learnerOtherUnit",fileId:v1.fileId}),/FORBIDDEN/);
  const libNext=lib("draft",{fileId:v1.fileId,fileName:"spoofed.pdf",fileSize:"1"});
  w.api.lessonFileAssertRecord_(w.actors.mgr,libNext,null);
  assert.equal(libNext.payload.fileName,"v1.pdf");assert.equal(libNext.payload.fileSha256,v1.fileSha256);
}
console.log("LESSON UPLOAD WP03 FILE01-04 PASS");
