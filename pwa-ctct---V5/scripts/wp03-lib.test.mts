// WP-03 LIB01–LIB04: thư viện / tình huống — phát hành, phạm vi, phiên bản,
// không dữ liệu mẫu dự phòng. Kiểm thử hành vi qua MemoryQualityStore (cùng
// normalize/assert mà server.ts dùng qua educationQualityRepository) và qua
// chính các hàm qualityNormalize_/qualityAssertWrite_ trích từ Apps Script
// TEST (stub các hàm phụ thuộc Sheets), không chỉ so khớp chuỗi.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryQualityStore, canReadQualityRecord } from "../src/utils/educationQualityRecords.ts";
import { publishedLibrary, learnerVisibleScenarios, scenarioOptions } from "../src/utils/cdsV2.ts";

const unit = "Ban CHQS xã Yên Thế";
const mgr = { id: "m1", role: "political_officer", organizationName: unit };
const mgrOtherUnit = { id: "m2", role: "political_officer", organizationName: "Ban CHQS xã Khác" };
const learner = { id: "u1", role: "member", organizationName: unit };
const learnerOtherUnit = { id: "u2", role: "member", organizationName: "Ban CHQS xã Khác" };

const libPayload = { title: "Tài liệu dân quân tự vệ", source: "Tài liệu đã duyệt", scope: "Toàn đơn vị", versionLabel: "v1", content: "Nội dung thật của học liệu." };
const scPayload = { title: "Tình huống dân vận", topic: "Dân vận", context: "Bối cảnh thật", question: "Xử lý thế nào?", options: "Phương án một\nPhương án hai", guidance: "Hướng xử lý đúng", explanation: "Giải thích căn cứ", basis: "Quy chế hiện hành", source: "Tài liệu đã duyệt", versionLabel: "v1" };

// ---------- LIB01: vòng đời thư viện ----------
{
  const store = new MemoryQualityStore({ now: "2026-12-26T08:00:00.000Z" });
  // Không tạo thẳng ở trạng thái đã phát hành, không nhảy draft -> published.
  assert.throws(() => store.upsert(mgr, { id: "lib-x", type: "library", status: "published", payload: libPayload }), /trạng thái|phê duyệt/i);
  const draft = store.upsert(mgr, { id: "lib1", type: "library", status: "draft", payload: { title: libPayload.title, source: libPayload.source, scope: libPayload.scope } }).record;
  assert.throws(() => store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: libPayload }, draft.version), /phê duyệt|Chuyển trạng thái/i);
  assert.equal(publishedLibrary(store.list(learner)).length, 0, "draft không tới người học");
  // Đã duyệt nhưng thiếu phiên bản/nội dung: máy chủ từ chối phát hành.
  const approved = store.upsert(mgr, { id: "lib1", type: "library", status: "approved", payload: { title: libPayload.title, source: libPayload.source, scope: libPayload.scope } }, draft.version).record;
  assert.equal(publishedLibrary(store.list(learner)).length, 0, "approved chưa phát hành không tới người học");
  assert.throws(() => store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: { title: libPayload.title, source: libPayload.source, scope: libPayload.scope } }, approved.version), /phiên bản|nội dung/i);
  assert.throws(() => store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: { ...libPayload, versionLabel: "  ", content: " ", contentRef: "" } }, approved.version), /phiên bản|nội dung/i);
  // Đủ nguồn + phiên bản + phạm vi + nội dung: phát hành được, đúng phạm vi đơn vị.
  const published = store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: libPayload }, approved.version).record;
  assert.equal(publishedLibrary(store.list(learner)).length, 1);
  assert.equal(canReadQualityRecord(learner, published), true);
  assert.equal(canReadQualityRecord(learnerOtherUnit, published), false, "ngoài đơn vị không đọc học liệu đã phát hành");
  // Đã phát hành: không sửa tại chỗ; phát hành lại y hệt là idempotent.
  assert.throws(() => store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: { ...libPayload, content: "Sửa sau phát hành" } }, published.version), /không sửa nội dung/i);
  const retry = store.upsert(mgr, { id: "lib1", type: "library", status: "published", payload: libPayload }, approved.version);
  assert.equal(retry.idempotent, true); assert.equal(retry.record.version, published.version);
  // Lưu trữ thì người học không còn thấy.
  const retired = store.upsert(mgr, { id: "lib1", type: "library", status: "retired", payload: libPayload }, published.version).record;
  assert.equal(publishedLibrary([retired]).length, 0);
  assert.equal(canReadQualityRecord(learner, retired), false);
}

// ---------- LIB02: vòng đời tình huống ----------
{
  const store = new MemoryQualityStore({ now: "2026-12-26T08:00:00.000Z" });
  const draft = store.upsert(mgr, { id: "sc1", type: "scenario", status: "draft", payload: scPayload }).record;
  assert.equal(draft.payload.options, scPayload.options, "phương án xử lý phải được lưu nguyên vẹn");
  assert.throws(() => store.upsert(mgr, { id: "sc1", type: "scenario", status: "published", payload: scPayload }, draft.version), /phê duyệt|Chuyển trạng thái/i);
  const approved = store.upsert(mgr, { id: "sc1", type: "scenario", status: "approved", payload: scPayload }, draft.version).record;
  assert.equal(learnerVisibleScenarios(store.list(learner)).length, 0, "approved chưa phát hành không tới người học");
  // Một phương án duy nhất / phương án trùng / thiếu phiên bản: từ chối phát hành
  // (trước đây phát hành được nhưng giao diện người học lọc mất, thành bản vô hình).
  for (const bad of [{ options: "Chỉ một phương án" }, { options: "Trùng\nTrùng" }, { options: " \n " }, { versionLabel: "" }, { explanation: "" }, { topic: "", topicId: "" }]) {
    assert.throws(() => store.upsert(mgr, { id: "sc1", type: "scenario", status: "published", payload: { ...scPayload, ...bad } }, approved.version), /phương án|phiên bản|giải thích|chủ đề|Thiếu trường/i, JSON.stringify(bad));
  }
  const published = store.upsert(mgr, { id: "sc1", type: "scenario", status: "published", payload: scPayload }, approved.version).record;
  assert.deepEqual(scenarioOptions(published), ["Phương án một", "Phương án hai"]);
  assert.equal(learnerVisibleScenarios(store.list(learner)).length, 1);
  assert.equal(canReadQualityRecord(learnerOtherUnit, published), false);
  assert.throws(() => store.upsert(mgr, { id: "sc1", type: "scenario", status: "published", payload: { ...scPayload, guidance: "Đổi hướng xử lý" } }, published.version), /không sửa nội dung/i);
}

// ---------- LIB03: phạm vi ghi + phiên bản bản ghi ----------
{
  const store = new MemoryQualityStore({ now: "2026-12-26T08:00:00.000Z" });
  assert.throws(() => store.upsert(learner, { id: "lib-l", type: "library", status: "draft", payload: libPayload }), /quản lý/i, "người học không tự tạo học liệu");
  assert.throws(() => store.upsert(learner, { id: "sc-l", type: "scenario", status: "draft", payload: scPayload }), /quản lý/i);
  const draft = store.upsert(mgr, { id: "lib2", type: "library", status: "draft", payload: libPayload }).record;
  assert.throws(() => store.upsert(mgrOtherUnit, { id: "lib2", type: "library", status: "approved", payload: libPayload }, draft.version), /quyền|phạm vi|đơn vị/i, "cán bộ đơn vị khác không duyệt học liệu của đơn vị này");
  const approved = store.upsert(mgr, { id: "lib2", type: "library", status: "approved", payload: libPayload }, draft.version).record;
  assert.throws(() => store.upsert(mgr, { id: "lib2", type: "library", status: "published", payload: libPayload }, draft.version), /VERSION_CONFLICT|đã thay đổi|phiên bản/i, "ghi với phiên bản cũ bị từ chối");
  const published = store.upsert(mgr, { id: "lib2", type: "library", status: "published", payload: libPayload }, approved.version).record;
  assert.equal(published.version, approved.version + 1);
  assert.equal(published.unit, unit);
  assert.equal(published.learnerId, "", "học liệu không gắn người học cụ thể");
}

// ---------- LIB04: không dữ liệu mẫu / không bản thiếu căn cứ lọt giao diện ----------
{
  assert.deepEqual(publishedLibrary([]), []);
  assert.deepEqual(learnerVisibleScenarios([]), []);
  // Bản ghi "published" thiếu căn cứ (dữ liệu cũ/lệch backend) không hiển thị:
  // khoảng trắng không tính là có nguồn/phiên bản/phạm vi/nội dung.
  const hollowLib = { id: "h1", type: "library", status: "published", payload: { title: "A", source: " ", versionLabel: " ", scope: " ", content: " " } };
  const noTitleLib = { id: "h2", type: "library", status: "published", payload: { source: "S", versionLabel: "v1", scope: "Toàn đơn vị", content: "Nội dung" } };
  assert.equal(publishedLibrary([hollowLib, noTitleLib]).length, 0);
  const hollowSc = { id: "h3", type: "scenario", status: "published", payload: { ...scPayload, source: " ", basis: " " } };
  const wrongType = { id: "h4", type: "library", status: "published", payload: { ...scPayload } };
  assert.equal(learnerVisibleScenarios([hollowSc, wrongType]).length, 0, "chỉ đúng loại scenario đủ căn cứ mới hiển thị");
  // Nối dây giao diện: mọi bề mặt người học dùng cùng bộ lọc đủ căn cứ,
  // lỗi tải báo rõ thay vì thay bằng nội dung mẫu.
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.ok(read("src/components/PracticeQuiz.tsx").includes("learnerVisibleScenarios("), "Ôn tập chỉ hiện tình huống đủ căn cứ");
  assert.ok(read("src/App.tsx").includes("publishedLibrary("), "Học tập chỉ nhận học liệu thư viện đủ căn cứ");
  const center = read("src/components/CdsV2Center.tsx");
  assert.ok(center.includes("loadError"), "lỗi tải thư viện/tình huống báo rõ, không giả trống");
  assert.ok(!/published.*Chỉnh sửa|Chỉnh sửa/.test(center) || center.includes('["library","scenario"].includes(type) && r.status === "published"'), "bản đã phát hành không còn nút sửa tại chỗ");
}

// ---------- Apps Script TEST: cùng quy tắc phát hành (chạy thật hàm trích xuất) ----------
{
  const src = readFileSync(new URL("../docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs", import.meta.url), "utf8");
  const slice = (from: string, to: string) => {
    const a = src.indexOf(from), b = src.indexOf(to, a);
    assert.ok(a >= 0 && b > a, `không trích được ${from}`);
    return src.slice(a, b);
  };
  const code = [
    slice("const QUALITY_TYPES_", "function qualityCounts_"),
    slice("function qualityIsManager_", "function qualityWriteRow_"),
    "return { qualityNormalize_, qualityAssertWrite_, QUALITY_FIELDS_ };",
  ].join("\n");
  const stubs = {
    canonicalUnitName_: (x: any) => String(x || ""),
    findUserByIdOrUsername_: () => null,
    nowISO: () => "2026-12-26T08:00:00.000Z",
    qualityRows_: () => [],
    centralizedRows_: () => [],
    assessmentQuestions_: () => [],
    makeRowMap_: () => ({ rows: [] }),
    assessmentSheet_: () => ({}),
    lessonFileAssertRecord_: () => {},
    qualityPlanLessonAssert_: () => {},
  };
  const gs = new Function(...Object.keys(stubs), code)(...Object.values(stubs));
  assert.ok(gs.QUALITY_FIELDS_.scenario.includes("options"), "Apps Script phải lưu phương án tình huống, không cắt mất");
  const actor = { id: "m1", role: "political_officer", unit };
  const write = (input: any, existing?: any) => {
    const next = gs.qualityNormalize_(actor, input, existing);
    gs.qualityAssertWrite_(actor, next, existing);
    return next;
  };
  // Thư viện: approved thiếu phiên bản/nội dung không phát hành được trên Apps Script.
  const libApproved = write({ id: "g-lib", type: "library", status: "approved", payload: { title: "A", source: "S", scope: "Toàn đơn vị" } });
  assert.throws(() => write({ id: "g-lib", type: "library", status: "published", payload: { title: "A", source: "S", scope: "Toàn đơn vị" } }, libApproved), /LIBRARY_INCOMPLETE/);
  const libPublished = write({ id: "g-lib", type: "library", status: "published", payload: libPayload }, libApproved);
  assert.equal(libPublished.payload.versionLabel, "v1");
  // Tình huống: options còn nguyên sau normalize; một phương án không phát hành được.
  const scApproved = write({ id: "g-sc", type: "scenario", status: "approved", payload: scPayload });
  assert.equal(scApproved.payload.options, scPayload.options);
  assert.throws(() => write({ id: "g-sc", type: "scenario", status: "published", payload: { ...scPayload, options: "Chỉ một" } }, scApproved), /SCENARIO_INCOMPLETE/);
  assert.throws(() => write({ id: "g-sc", type: "scenario", status: "published", payload: { ...scPayload, versionLabel: "" } }, scApproved), /SCENARIO_INCOMPLETE/);
  const scPublished = write({ id: "g-sc", type: "scenario", status: "published", payload: scPayload }, scApproved);
  assert.equal(learnerVisibleScenarios([scPublished]).length, 1, "bản Apps Script phát hành phải hiện được cho người học");
}

console.log("WP03 LIB01-LIB04 PASS");
