import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateLessonFile, LESSON_FILE_MAX_BYTES } from "../src/utils/lessonFile.ts";
for (const [name,type] of [["a.doc","application/msword"],["a.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document"],["a.pdf","application/pdf"],["a.ppt","application/vnd.ms-powerpoint"],["a.pptx","application/vnd.openxmlformats-officedocument.presentationml.presentation"]])
  assert.equal(validateLessonFile({name,size:100,type}),"",name);
assert.match(validateLessonFile({name:"a.exe",size:100,type:"application/octet-stream"}),/Chỉ tải/);
assert.match(validateLessonFile({name:"a.pdf",size:LESSON_FILE_MAX_BYTES+1,type:"application/pdf"}),/10 MB/);
assert.match(validateLessonFile({name:"a.pdf",size:100,type:"image/png"}),/không khớp/);
const ui=readFileSync(new URL("../src/components/CdsV2Center.tsx",import.meta.url),"utf8");
for(const text of ["Thêm bài giảng","Tải bài giảng có sẵn","Soạn nội dung trực tiếp","Thay thế file","Xem trước / mở kiểm tra","chưa chia sẻ công khai"])assert.ok(ui.includes(text),text);
for(const path of ["../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs","../docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs"]){
  const gs=readFileSync(new URL(path,import.meta.url),"utf8");
  assert.ok(gs.includes("lesson_file_upload")&&gs.includes("lesson_file_download"));
  assert.ok(gs.includes("function authorizeLessonFileDrive(){const folder=lessonFileFolder_();"),"hàm cấp quyền Drive");
  assert.ok(gs.includes("DriveApp.getFoldersByName(name)")&&gs.includes("DriveApp.createFolder(name)")&&gs.includes("'CDS_BAI_GIANG'"));
  assert.ok(!gs.includes(".setSharing("),"không chia sẻ công khai");
  assert.ok(gs.includes("qualityIsManager_(actor)"));
  assert.ok(gs.includes("record.status==='published'"));
}
console.log("LESSON UPLOAD PASS");
