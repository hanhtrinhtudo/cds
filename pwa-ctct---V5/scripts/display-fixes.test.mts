// Kiểm tra hồi quy các lỗi hiển thị: lọc tin, tên xếp hạng, văn bản chính sách,
// tóm tắt bài học, dấu cách trang chủ, trạng thái kỳ kiểm tra, nhất quán tiến độ.
// Chạy: npm run test:display (tsx, không chạm dữ liệu thật).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cleanExamTitle,
  cleanLessonSummary,
  cleanNewsText,
  displayPersonName,
  formatPercentVi,
  formatViDate,
  formatViDateTime,
  learningObjectiveItems,
  overallLearningPercent,
  stripFileNames
} from "../src/utils/display";
import { filterRelevantNews, isRelevantNews, sortNewsByPublishedAtDesc } from "../src/utils/newsRelevance";
import { dedupePolicyDocs, normalizePolicyDoc, sortPolicyDocsByDateDesc } from "../src/utils/policyDoc";
import { getNewsImageUrl, hasOwnNewsImage, NEWS_IMAGE_FALLBACK_URL } from "../src/utils/newsImage";
import { parseTutorTextBlocks, stripTutorBulletPrefix } from "../src/utils/aiTutorText";
import { permissionService } from "../src/services/permissionService";
import { AccountStatus, UserRole } from "../src/types";
import {
  DISPLAY_UNIT_NAME,
  classifyAudienceFit,
  sortByAudiencePriority
} from "../src/utils/audience";
import { canonicalUnitName, groupCanonicalUnitStats, UNKNOWN_UNIT_NAME } from "../src/utils/unitCatalog";
import { DEFAULT_VILLAGES, MILITIA_CATEGORIES, analyzeMilitiaImportSheets, buildMilitiaMatrix, canManageMilitiaForce, canViewMilitiaPerson, generateUsername, normalizeForceStatus, normalizeMilitiaCategory, parseDelimitedRows, resolveVillage, validateMilitiaImport } from "../src/utils/militiaCatalog";

// 1. Tin theo thời gian: loại tin không liên quan, giữ tin chính trị/quốc phòng/đơn vị.
const news = [
  { title: "Tai nạn giao thông trên quốc lộ, hai người tử vong", summary: "Đơn vị chức năng đang điều tra vụ việc." },
  { title: "Khởi tố bị can trong vụ án lừa đảo chiếm đoạt tài sản", summary: "" },
  { title: "Đội tuyển bóng đá Việt Nam thắng trận mở màn giải đấu", summary: "Huấn luyện viên hài lòng với cầu thủ." },
  { title: "Ca sĩ nổi tiếng ra mắt phim mới", summary: "Showbiz cuối tuần." },
  { title: "Giá vàng tăng mạnh, chứng khoán khởi sắc", summary: "" },
  { title: "Tổng Bí thư chủ trì họp Bộ Chính trị về công tác xây dựng Đảng", summary: "" },
  { title: "Ban CHQS xã tổ chức huấn luyện dân quân tự vệ", summary: "Sẵn sàng chiến đấu." },
  { title: "Chính phủ ban hành nghị định về chính sách đối với quân nhân", summary: "", source: "Cổng Thông tin điện tử Chính phủ" },
  { title: "Tòa án quân sự xét xử vụ án vi phạm kỷ luật", summary: "" },
  { title: "Bộ đội biên phòng cứu hộ người dân trong vụ sạt lở", summary: "" },
  { title: "Hội nghị triển khai nhiệm vụ giáo dục chính trị tại đơn vị", summary: "" },
  {
    title: "Cháy nhà trong đêm, ba người tử vong",
    summary: "Chính phủ, nhân dân và chính quyền địa phương đang làm rõ nguyên nhân."
  },
  {
    title: "Hỏa hoạn tại khu dân cư khiến hai người thiệt mạng",
    summary: "Lực lượng chức năng bảo vệ an ninh, chính trị địa phương."
  },
  { title: "Ban CHQS xã huy động dân quân chữa cháy, cứu hộ người dân", summary: "" },
  { title: "Thủ tướng chỉ đạo khắc phục hậu quả vụ cháy, hỗ trợ người dân", summary: "" }
];
const keptTitles = filterRelevantNews(news).map(item => item.title);
assert.equal(keptTitles.length, 8, `tin giữ lại: ${keptTitles.join(" | ")}`);
assert.ok(!keptTitles.some(title => title.includes("Tai nạn")));
assert.ok(!keptTitles.some(title => title.includes("bóng đá")));
assert.ok(!keptTitles.some(title => title.includes("Cháy nhà")));
assert.ok(!keptTitles.some(title => title.includes("Hỏa hoạn")));
assert.equal(isRelevantNews({ title: "Bệnh viện Quân y khám sức khỏe cho chiến sĩ" }), true);

// 2. Bảng xếp hạng: chuẩn hóa viết hoa, không lộ username/email, ẩn một phần khi chỉ có tài khoản.
assert.equal(displayPersonName("NGUYỄN VĂN AN"), "Nguyễn Văn An");
assert.equal(displayPersonName("trần thị bích"), "Trần Thị Bích");
assert.equal(displayPersonName("Lê VĂN cường"), "Lê Văn Cường");
assert.equal(displayPersonName("Nguyen Van An"), "Nguyen Van An");
assert.equal(displayPersonName("đồng chí PHẠM VĂN DŨNG"), "Đồng chí Phạm Văn Dũng");
assert.equal(displayPersonName("nguyen.van.an", "nguyen.van.an"), "Học viên Nguyen •••");
assert.equal(displayPersonName("trana123@gmail.com"), "Học viên Tra•••");
assert.equal(displayPersonName("", "phamvand999"), "Học viên Pha•••");
assert.equal(displayPersonName(""), "Học viên");
assert.ok(!displayPersonName("nguyenvana123").includes("nguyenvana"));

// 3. Tra cứu chính sách: ngày dd/mm/yyyy, suy cơ quan/lĩnh vực/loại, khử trùng, ẩn trường thiếu.
assert.equal(formatViDate("2026-03-15T00:00:00.000Z"), "15/03/2026");
assert.equal(formatViDate("2026-3-5"), "05/03/2026");
assert.equal(formatViDate("5/3/2026"), "05/03/2026");
assert.equal(formatViDate(""), "");
assert.equal(formatViDate("không rõ"), "");
assert.equal(formatViDate("2026-02-31"), "");

const decree = normalizePolicyDoc({
  so: "12/2026/NĐ-CP",
  title: "Nghị định quy định về chính sách đối với dân quân tự vệ",
  date: "2026-01-20T17:00:00.000Z",
  link: "https://example.invalid/van-ban?utm=1"
});
assert.equal(decree.coquan, "Chính phủ");
assert.equal(decree.loai, "Nghị định");
assert.equal(decree.date, "20/01/2026");
assert.equal(decree.linhvuc, "Quốc phòng");

const circular = normalizePolicyDoc({
  so: "05/2026/TT-BQP",
  title: "Thông tư hướng dẫn huấn luyện quân sự",
  date: "01/02/2026"
});
assert.equal(circular.coquan, "Bộ Quốc phòng");
assert.equal(circular.loai, "Thông tư");

const sparse = normalizePolicyDoc({ title: "Quy định chấp hành kỷ luật và điều lệnh trong đơn vị", category: "Tra cứu văn bản chính sách" });
assert.equal(sparse.coquan, "");
assert.equal(sparse.date, "");
assert.equal(sparse.loai, "Quy định");
assert.equal(sparse.linhvuc, "Kỷ luật, điều lệnh");

const deduped = dedupePolicyDocs([
  decree,
  normalizePolicyDoc({
    so: "12/2026/NĐ-CP",
    title: "Nghị định quy định về chính sách đối với dân quân tự vệ",
    summary: "Tóm tắt bổ sung.",
    link: "https://example.invalid/van-ban"
  }),
  normalizePolicyDoc({ so: "01/QĐ-UBND", coquan: "Ủy ban nhân dân tỉnh A", title: "Quyết định về kế hoạch năm" }),
  normalizePolicyDoc({ so: "01/QĐ-UBND", coquan: "Ủy ban nhân dân tỉnh B", title: "Quyết định về ngân sách năm" })
]);
assert.equal(deduped.length, 3, "trùng số hiệu khác cơ quan phải giữ cả hai");
assert.equal(deduped[0].summary, "Tóm tắt bổ sung.", "bản trùng bổ sung trường thiếu");

// 4. Tóm tắt bài học: gỡ tên/đuôi file.
assert.equal(
  cleanLessonSummary("Tóm tắt file Bai_1_Ky_luat.pdf: Nội dung về kỷ luật quân đội."),
  "Tóm tắt: Nội dung về kỷ luật quân đội."
);
assert.equal(stripFileNames("Bài học Điều lệnh đội ngũ.pdf"), "Bài học Điều lệnh đội ngũ");
assert.equal(cleanLessonSummary("Nội dung chính gồm ba phần (xem thêm tài liệu.pdf)."), "Nội dung chính gồm ba phần (xem thêm tài liệu).");
assert.ok(!cleanLessonSummary("Tài liệu: huong-dan.docx\nPhần một: khái niệm.").includes(".docx"));

// 5 + 6. Dấu cách trang chủ và trạng thái kỳ kiểm tra (kiểm tra mã nguồn hiển thị).
const root = process.cwd();
const dashboard = readFileSync(join(root, "src/components/Dashboard.tsx"), "utf8");
assert.match(dashboard, /Chào đồng chí/);
assert.ok(!dashboard.includes('Hôm nay là{" "}'));
const examCard = readFileSync(join(root, "src/components/product/ExamCard.tsx"), "utf8");
assert.match(examCard, /closed: "Đã kết thúc"/);
assert.match(examCard, /scheduled: "Sắp diễn ra"/);
assert.ok(!examCard.includes("Kỳ kiểm tra hiện chưa diễn ra"));
const officialExam = readFileSync(join(root, "src/components/OfficialExam.tsx"), "utf8");
const assessment = readFileSync(join(root, "src/utils/assessment.ts"), "utf8");
assert.match(assessment, /bankStatus==="upcoming"[\s\S]*return\{status:"scheduled"/);
assert.match(assessment, /bankStatus==="closed"[\s\S]*return\{status:"closed"/);
assert.match(officialExam, /cardStatus === "closed" \? "Đã kết thúc"/);

// 7. Tiến độ nhất quán: bài đang học 1% thì tổng thể > 0, không làm tròn thành 0% hay 100%.
const topics = [
  { id: "t1", required: true },
  { id: "t2", required: true },
  { id: "t3", required: true },
  { id: "t4", required: false }
];
const progress = [{ userId: "u1", topicId: "t1", status: "IN_PROGRESS", progressPercent: 1 }];
const overall = overallLearningPercent(topics, progress, "u1");
assert.ok(overall > 0 && overall < 1, `overall=${overall}`);
assert.equal(formatPercentVi(overall), "0,3%");
assert.equal(formatPercentVi(0), "0%");
assert.equal(formatPercentVi(0.01), "<0,1%");
assert.equal(formatPercentVi(99.7), "99%");
assert.equal(formatPercentVi(100), "100%");
assert.equal(
  overallLearningPercent(topics, [
    { userId: "u1", topicId: "t1", status: "COMPLETED", progressPercent: 40 },
    { userId: "u1", topicId: "t2", status: "COMPLETED", progressPercent: 100 },
    { userId: "u1", topicId: "t3", status: "COMPLETED", progressPercent: 100 }
  ], "u1"),
  100
);

// 9. Đợt sửa điểm chưa phù hợp.
assert.equal(cleanExamTitle("Đề thi thử: Đề thi thử: Chính trị"), "Đề thi thử: Chính trị");
assert.equal(cleanExamTitle("Thi thử: Đề thi thử: Pháp luật"), "Thi thử: Pháp luật");
assert.equal(cleanNewsText("[Ảnh] VnExpress - Hội nghị tại đơn vị", "vnexpress"), "Hội nghị tại đơn vị");
assert.equal(normalizePolicyDoc({ title: "Hội nghị triển khai chính sách mới", source: "chinhphu", category: "Chính sách mới" }).documentKind, "related");
assert.equal(normalizePolicyDoc({ so: "12/2026/NĐ-CP", title: "Nghị định về chính sách" }).documentKind, "official");
const learningCenter = readFileSync(join(root, "src/components/LearningCenter.tsx"), "utf8");
assert.match(learningCenter, /All: topics\.length/);
assert.ok(!learningCenter.includes("Tất cả ()"));
const results = readFileSync(join(root, "src/components/ResultsAndRanking.tsx"), "utf8");
assert.match(results, /Tất cả học viên/);
assert.match(results, /Ban CHQS xã Yên Thế/);
assert.ok(!results.includes("Cả đơn vị"));
const aiTutor = readFileSync(join(root, "src/components/AITutor.tsx"), "utf8");
assert.ok(!/quota|model AI|khóa AI/i.test(aiTutor.replace(/\/\/.*$/gm, "")), "Hỏi AI không lộ chữ kỹ thuật");

// 10. Ngữ cảnh nội bộ vẫn ưu tiên đúng, nhưng không phô nhãn nguồn/đối tượng trên giao diện.
assert.equal(DISPLAY_UNIT_NAME, "BAN CHQS XÃ YÊN THẾ");
assert.equal(classifyAudienceFit("Luật Dân quân tự vệ và nhiệm vụ Ban CHQS xã"), "dqtv");
assert.equal(classifyAudienceFit("Giáo dục chính trị và xây dựng Đảng trong Quân đội"), "common");
assert.equal(classifyAudienceFit("Điều lệnh quản lý bộ đội cho sĩ quan, quân nhân chuyên nghiệp"), "regular_reference");
assert.deepEqual(
  sortByAudiencePriority(
    [{ title: "Điều lệnh quản lý bộ đội" }, { title: "Xây dựng Đảng" }, { title: "Quốc phòng địa phương và dân quân tự vệ" }],
    item => classifyAudienceFit(item.title)
  ).map(item => item.title),
  ["Quốc phòng địa phương và dân quân tự vệ", "Xây dựng Đảng", "Điều lệnh quản lý bộ đội"]
);
for (const rel of ["src/App.tsx", "src/components/Auth.tsx", "src/components/Dashboard.tsx", "src/components/LearningCenter.tsx", "src/components/PracticeQuiz.tsx", "src/components/OfficialExam.tsx", "src/components/AITutor.tsx"]) {
  const source = readFileSync(join(root, rel), "utf8");
  assert.ok(!source.includes("BAN CHỈ HUY PTKV3"), `${rel} còn phiên hiệu hiển thị cũ`);
}
assert.match(learningCenter, /sortByAudiencePriority/);
assert.match(learningCenter, /Xem thêm bài học khác/);
for (const rel of [
  "src/App.tsx",
  "src/components/Auth.tsx",
  "src/components/Dashboard.tsx",
  "src/components/LearningCenter.tsx",
  "src/components/PracticeQuiz.tsx",
  "src/components/OfficialExam.tsx",
  "src/components/AITutor.tsx",
  "src/components/LegalCenter.tsx",
  "src/components/NewsCenter.tsx",
  "src/components/ResultsAndRanking.tsx",
  "src/components/AdminPanel.tsx",
  "index.html"
]) {
  const source = readFileSync(join(root, rel), "utf8");
  assert.ok(!source.includes("Ban CHPTKV3"), `${rel} không hiện nguồn dữ liệu trên giao diện`);
  assert.ok(!source.includes("DQTV"), `${rel} không hiện nhãn đối tượng trên giao diện`);
  if (rel !== "src/components/AdminPanel.tsx") {
    assert.ok(!/thường trực/i.test(source), `${rel} không hiện nhãn thường trực trên giao diện`);
  }
}
const adminPanelSource = readFileSync(join(root, "src/components/AdminPanel.tsx"), "utf8");
assert.match(adminPanelSource, /<option value="standing_militia">Dân quân thường trực<\/option>/);
assert.match(adminPanelSource, /<option value="ban_chqs_standing">Lực lượng thường trực Ban CHQS<\/option>/);
const authSource = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.match(authSource, /political-education-digital\.webp/);
assert.match(authSource, /political-education-digital-mobile\.webp/);
assert.match(authSource, /<span>Trung tâm Giáo dục<\/span><span>Chính trị số<\/span>/);
const aiFunctionForAudience = readFileSync(join(root, "netlify/functions/api.ts"), "utf8");
const audienceContext = readFileSync(join(root, "src/utils/audience.ts"), "utf8");
assert.match(aiFunctionForAudience, /from "\.\.\/\.\.\/src\/utils\/aiGuard"/);
assert.match(audienceContext, /Ban CHQS xã Yên Thế/);
assert.match(audienceContext, /Ban CHPTKV3/);
assert.match(audienceContext, /lực lượng dân quân tự vệ/);

console.log("display-fixes: tất cả kiểm tra đạt");


// 8. AI vòng 4: OpenAI/ChatGPT là mặc định phía server, Gemini là dự phòng;
// phân loại lỗi an toàn, status chưa kiểm chứng, không lộ khóa/message gốc.
const aiFunction = readFileSync(join(root, "netlify/functions/api.ts"), "utf8");
const aiProvider = readFileSync(join(root, "netlify/functions/aiProvider.ts"), "utf8");
for (const code of ["AI_KEY_MISPLACED", "AI_KEY_INVALID", "AI_QUOTA", "AI_MODEL_UNAVAILABLE", "AI_TIMEOUT", "AI_UPSTREAM"]) {
  assert.ok(aiProvider.includes(`"${code}"`), `thiếu mã lỗi ${code}`);
}
assert.match(aiProvider, /OPENAI_API_KEY/);
assert.match(aiProvider, /CHATGPT_API_KEY/);
assert.match(aiProvider, /api\.openai\.com\/v1\/responses/);
assert.match(aiProvider, /gpt-4\.1-mini/);
assert.match(aiProvider, /rename_gemini_key_to_openai/);
assert.match(aiProvider, /verified: false/);
assert.match(aiProvider, /verification: "not_checked"/);
assert.ok(!aiFunction.includes("upstreamMessage"));
assert.ok(!aiProvider.includes("upstreamMessage"));
const aiServiceSource = readFileSync(join(root, "src/services/aiService.ts"), "utf8");
for (const code of ["AI_KEY_MISPLACED", "AI_KEY_INVALID", "AI_QUOTA", "AI_MODEL_UNAVAILABLE", "AI_UPSTREAM"]) {
  assert.ok(aiServiceSource.includes(`"${code}"`), `frontend thiếu mã lỗi ${code}`);
}
assert.ok(!/quota\/billing|kiểm tra khóa OpenAI|Model AI cấu hình/.test(aiServiceSource), "thông điệp AI cho học viên không lộ thuật ngữ kỹ thuật");
assert.match(aiServiceSource, /upstreamStatus/);

// 11. Chuẩn bị báo cáo 25/12: không số liệu cứng, không thuật ngữ kỹ thuật lộ,
// xuất CSV tổng hợp an toàn và câu hỏi AI mẫu hiển thị rõ.
import { buildCsv, escapeCsvCell } from "../src/utils/reportExport";
assert.equal(escapeCsvCell('A "B", C'), '"A ""B"", C"');
assert.equal(escapeCsvCell("=SUM(A1:A2)"), '"\'=SUM(A1:A2)"');
assert.equal(buildCsv([["Chỉ tiêu", "Giá trị"], ["Tổng tài khoản", 12]]), '"Chỉ tiêu","Giá trị"\r\n"Tổng tài khoản","12"');
assert.ok(!adminPanelSource.includes("84%"), "Quản trị không hiển thị phần trăm cứng");
assert.ok(!adminPanelSource.includes("Command Center"));
assert.ok(!adminPanelSource.includes("Audit Log"));
const qualityCenterSource = readFileSync(join(root, "src/components/PoliticalEducationQualityCenter.tsx"), "utf8");
assert.match(qualityCenterSource, /Xuất báo cáo đơn vị/);
assert.match(qualityCenterSource, /Báo cáo chất lượng giáo dục chính trị/);
assert.match(aiTutor, /preset\.prompt/);
const appSource = readFileSync(join(root, "src/App.tsx"), "utf8");
assert.match(appSource, /Đang ngoại tuyến/);
assert.ok(!appSource.includes("useState(5)"), "Không khởi tạo chuỗi ngày học giả");
const mainSource = readFileSync(join(root, "src/main.tsx"), "utf8");
assert.match(mainSource, /AppErrorBoundary/);
assert.match(mainSource, /Tải lại trang/);

// 11. Trung tâm chất lượng giáo dục chính trị: đủ luồng bồi dưỡng, thảo luận,
// đánh giá toàn diện, đo hiệu quả, thi đua; không bịa dữ liệu hoặc hứa đồng bộ.
const qualityCenter = readFileSync(join(root, "src/components/PoliticalEducationQualityCenter.tsx"), "utf8");
for (const label of [
  "Tổng quan chất lượng",
  "Nhiệm vụ bồi dưỡng",
  "Thảo luận, liên hệ thực tiễn",
  "Đánh giá toàn diện",
  "Ghi mốc đo hiệu quả",
  "Đề xuất thi đua, nêu gương",
  "Chưa đủ dữ liệu để kết luận hiệu quả",
  "chưa phải hồ sơ chính thức",
  "Xuất báo cáo cá nhân",
  "Xuất báo cáo đơn vị",
  "In báo cáo"
]) {
  assert.ok(qualityCenter.includes(label), `thiếu chức năng chất lượng: ${label}`);
}
const qualityService = readFileSync(join(root, "src/services/educationQualityService.ts"), "utf8");
assert.match(qualityService, /cdspct_education_quality_v1/);
assert.match(qualityService, /editorialStatusLabel/);
const qualityAppSource = readFileSync(join(root, "src/App.tsx"), "utf8");
assert.match(qualityAppSource, /"chat-luong": "quality"/);
assert.match(qualityAppSource, /PoliticalEducationQualityCenter/);
const adminShell = readFileSync(join(root, "src/components/admin/AdminCommandShell.tsx"), "utf8");
assert.match(adminShell, /effectiveSection === "quality"/);
assert.match(qualityCenter, /Ghi nội dung thảo luận/);
assert.match(adminPanelSource, /editorialStatusLabel/);
const dashboardSource = readFileSync(join(root, "src/components/Dashboard.tsx"), "utf8");
assert.match(dashboardSource, /Nhắc việc/);
assert.match(dashboardSource, /openTask\(task\)/);

// Chất lượng là mục đích trung tâm: luôn nằm trong điều hướng chính.
const desktopNavBlock = qualityAppSource.match(/const desktopNavItems = \[([\s\S]*?)\n  \];/)?.[1] || "";
const mobileNavBlock = qualityAppSource.match(/const mobileNavItems = \[([\s\S]*?)\n  \];/)?.[1] || "";
assert.ok(desktopNavBlock.indexOf('tab: "learning"') < desktopNavBlock.indexOf('tab: "quiz"'));
assert.ok(desktopNavBlock.indexOf('tab: "exams"') < desktopNavBlock.indexOf('tab: "aitutor"'));
assert.ok(desktopNavBlock.indexOf('tab: "aitutor"') < desktopNavBlock.indexOf('tab: "quality"'));
for (const tab of ["dashboard", "learning", "exams", "aitutor", "more"]) {
  assert.ok(mobileNavBlock.includes(`tab: "${tab}"`), `Điều hướng mobile thiếu ${tab}`);
}
assert.match(qualityAppSource, /grid-cols-5/); assert.match(qualityAppSource, /mobileMoreItems/);
assert.match(qualityAppSource, /app-bottom-nav-label/);
const adminNavSource = readFileSync(join(root, "src/components/admin/AdminCommandNav.tsx"), "utf8");
assert.ok(adminNavSource.indexOf('id: "overview"') < adminNavSource.indexOf('id: "force"'));
assert.ok(adminNavSource.indexOf('id: "force"') < adminNavSource.indexOf('id: "quality"'));
assert.ok(adminNavSource.indexOf('id: "quality"') < adminNavSource.indexOf('id: "reports"'));
assert.match(adminNavSource, /label: "Chất lượng"/);


// 12. Phân quyền hiển thị/chức năng theo tài khoản: mô phỏng vai trò, không chạm dữ liệu thật.
const roleUser = (role: string) => ({
  id: `test-${role}`,
  fullName: "Tài khoản kiểm thử",
  email: "",
  phone: "",
  avatar: "",
  unitId: "test-unit",
  role: role as UserRole,
  accountStatus: AccountStatus.ACTIVE,
  createdAt: "",
  updatedAt: "",
  lastLoginAt: ""
});
const learner = roleUser(UserRole.MEMBER);
const instructor = roleUser(UserRole.INSTRUCTOR);
const politicalOfficer = roleUser(UserRole.POLITICAL_OFFICER);
const leader = roleUser("chi_huy");
const admin = roleUser(UserRole.ADMIN);

assert.equal(permissionService.canAccessRoute(learner, "quality"), true);
assert.equal(permissionService.canAccessRoute(learner, "admin"), false, "Người học không vào được hash quản trị");
assert.equal(permissionService.canAccessRoute(learner, "reports"), false);
assert.equal(permissionService.canViewUnitQuality(learner), false);
assert.equal(permissionService.canManageRemediation(learner), false);
assert.equal(permissionService.canAssessLearners(learner), false);
assert.equal(permissionService.canMeasureEffectiveness(learner), false);
assert.equal(permissionService.canApproveRecognition(learner), false);
assert.equal(permissionService.canApproveAccounts(learner), false);
assert.equal(permissionService.hasPermission(learner, "export_personal_report"), true);
assert.equal(permissionService.hasPermission(learner, "export_unit_report"), false);
assert.equal(permissionService.canTakeExams(learner), true);

for (const manager of [instructor, politicalOfficer, leader, admin]) {
  assert.equal(permissionService.canAccessRoute(manager, "admin"), true);
  assert.equal(permissionService.canViewUnitQuality(manager), true);
  assert.equal(permissionService.canTakeExams(manager), false, "Tài khoản quản lý không làm bài thay người học");
}
assert.equal(permissionService.canApproveAccounts(instructor), false);
assert.equal(permissionService.canApproveAccounts(politicalOfficer), true);
assert.equal(permissionService.canApproveAccounts(leader), true);
assert.equal(permissionService.canManageUsers(politicalOfficer), false, "Đổi vai trò chỉ quản trị viên");
assert.equal(permissionService.canManageUsers(admin), true);
assert.equal(permissionService.hasPermission(leader, "manage_learning"), false, "Lãnh đạo không sửa nội dung kỹ thuật");
assert.equal(permissionService.hasPermission(leader, "manage_system"), false);
assert.equal(permissionService.hasPermission(admin, "manage_system"), true);
assert.match(qualityCenter, /visibleRemediationPlans/);
assert.match(qualityCenter, /visibleAssessments/);
assert.match(qualityCenter, /canManageRemediation && <form/);
assert.match(qualityCenter, /canAssessLearners && <form/);
assert.match(qualityAppSource, /Đồng chí không có quyền truy cập khu vực này/);
assert.match(qualityAppSource, /Đang xem trước người học/);
assert.match(adminShell, /Xem trước người học/);
assert.match(adminPanelSource, /Cấp tài khoản thật/);
assert.match(adminPanelSource, /Chỉ quản trị viên hiện hữu mới gán vai trò/);
assert.match(adminPanelSource, /Không gửi mật khẩu qua chat/);

// 14. Sản phẩm thương mại chỉ dùng tài khoản thật; quản trị dễ xử lý.
const commercialAuthSource = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.doesNotMatch(commercialAuthSource, /Tài khoản trình diễn|Người học trình diễn|Chính trị viên trình diễn/);
assert.match(commercialAuthSource, /Tài khoản đang chờ phê duyệt/);
assert.match(commercialAuthSource, /Quên mật khẩu\?/);
assert.match(adminPanelSource, /Tìm họ tên, tài khoản, đơn vị/);
assert.match(adminPanelSource, /Lọc tài khoản người học theo trạng thái/);
assert.match(adminPanelSource, /Lọc theo vai trò/);
assert.match(adminPanelSource, /ConfirmDialog/);
assert.match(adminPanelSource, /Cần phê duyệt/);


// 15. Danh mục đơn vị chuẩn: mọi biến thể trong ảnh quản trị gom về 4 đơn vị + chưa xác định.
for (const value of ["Phòng chính trị", "Phòng Chính trị"]) assert.equal(canonicalUnitName(value), "Phòng Chính trị");
for (const value of ["Phòng tham mưu", "Phòng Tham mưu", "Phòng Tham Mưu", "phong thammuu"]) assert.equal(canonicalUnitName(value), "Phòng Tham mưu");
for (const value of ["Phòng HC-KT", "Phòng Hậu cần - Kỹ thuật", "Phòng HCKT", "Ban HC-KT", "Phòng hậu cần - kỹ thuật", "Phòng Hậu Cần - Kỹ thuật", "Phòng Hậu cần -KT", "phòng hậu cần, kỹ thuật"]) assert.equal(canonicalUnitName(value), "Phòng HC-KT");
assert.equal(canonicalUnitName("Ban CHQS xã Yên Thế"), "Ban CHQS xã Yên Thế");
assert.equal(canonicalUnitName("Tự do"), UNKNOWN_UNIT_NAME);
assert.deepEqual(
  groupCanonicalUnitStats(["Phòng chính trị", "Phòng Chính trị", "phong thammuu", "Ban HC-KT", "Ban CHQS xã Yên Thế", "Tự do"], value => value),
  [
    { name: "Phòng Tham mưu", count: 1 },
    { name: "Phòng Chính trị", count: 2 },
    { name: "Phòng HC-KT", count: 1 },
    { name: "Ban CHQS xã Yên Thế", count: 1 },
    { name: UNKNOWN_UNIT_NAME, count: 1 }
  ]
);
assert.match(commercialAuthSource, /CANONICAL_UNITS\.map/);
assert.doesNotMatch(commercialAuthSource, /auth-unit-suggestions|datalist/);
assert.match(adminPanelSource, /resolveUserUnitName/);
assert.match(adminPanelSource, /Lọc tài khoản người học theo đơn vị/);
assert.match(adminPanelSource, /runUserUnitAction/);


// 16. Quản lý lực lượng dân quân Yên Thế: đủ 12 thôn/bản (YT12 Đồng Tâm), 6 nhóm lực lượng, nhập hàng loạt, phân quyền.
assert.equal(DEFAULT_VILLAGES.length, 12);
assert.deepEqual(DEFAULT_VILLAGES.map(v => v.name), ["Thôn Đề Nắm","Thôn Hoàng Hoa Thám","Thôn Phồn Xương","Thôn Tân Hiệp","Bản Đồng Thép","Thôn Tam Hiệp","Thôn Đồng Nhân","Thôn Đồng Lạc","Thôn Dầm Chúc","Thôn Tân Sỏi","Thôn Yên Cư","Thôn Đồng Tâm"]);
assert.equal(DEFAULT_VILLAGES[11].code, "YT12");
assert.equal(DEFAULT_VILLAGES[11].isPlaceholderName, false);
assert.equal(resolveVillage("Yên Cư").village?.id, "YT11");
assert.equal(resolveVillage("Đồng Tâm").village?.id, "YT12");
assert.equal(resolveVillage("thon dong tam").village?.name, "Thôn Đồng Tâm");
assert.equal(resolveVillage("dong thep").village?.id, "YT05");
assert.equal(resolveVillage("Thôn Không Có").village, null);
assert.equal(MILITIA_CATEGORIES.length, 6);
assert.equal(normalizeMilitiaCategory("first_year"), "first_year");
assert.equal(normalizeMilitiaCategory("Dân quân cơ động"), "mobile");
assert.equal(normalizeMilitiaCategory("tai cho"), "on_site");
assert.equal(normalizeMilitiaCategory("binh chủng"), "specialist");
assert.equal(normalizeForceStatus("temporarily_absent"), "temporarily_absent");
assert.equal(normalizeForceStatus("left_force"), "left_force");
assert.equal(generateUsername("Đỗ Văn Thi"), "dovanthi");
const importRows = validateMilitiaImport(parseDelimitedRows([
  "Họ và tên,Số điện thoại,Năm sinh,Thôn/bản,Đối tượng dân quân",
  "Nguyễn Văn A,0900000001,2000,Thôn Yên Cư,Dân quân cơ động",
  "Nguyễn Văn A,0900000001,2000,Thôn Yên Cư,Dân quân cơ động",
  "Trần Văn B,0900000002,1999,Thôn Không Có,Đối tượng lạ"
].join("\n")), DEFAULT_VILLAGES, [{ username: "existinguser", phone: "0900000099" }]);
assert.equal(importRows[0].errors.length, 0);
assert.ok(importRows[1].errors.some(error => error.includes("trùng")));
assert.ok(importRows[2].errors.length >= 2);
// File bàn giao có tiêu đề/ghi chú/dòng trống trước hàng cột và nhiều trang:
// tự chọn trang danh sách đầy đủ, ánh xạ cột có dấu/không dấu, điện thoại trống chỉ cảnh báo.
const handoverAnalysis = analyzeMilitiaImportSheets([
  {
    name: "Tổng hợp quân số",
    table: [["Thôn/bản", "Năm thứ nhất"], ["Thôn Yên Cư", "1"]]
  },
  {
    name: "Bàn giao 6 nhóm lực lượng",
    table: [
      ["DANH SÁCH BÀN GIAO TÀI KHOẢN DÂN QUÂN - BAN CHQS XÃ YÊN THẾ"],
      ["Người dùng phải đổi mật khẩu ngay lần đăng nhập đầu."],
      [],
      ["STT", "Ho va ten", "Ten dang nhap", "Mat khau ban dau", "Don vi", "Thon/ban", "Ma thon/ban", "Doi tuong dan quan", "Chuc vu/bien che", "Nam sinh", "Bat buoc doi mat khau lan dau", "Ky nhan", "Cot la"],
      ["1", "Nguyễn Văn A", "nguyenvana", "123456", "Ban CHQS xã Yên Thế", "Thôn Yên Cư", "YT11", "Dân quân cơ động", "", "2000", "Có", "", "x"],
      ["2", "Trần Văn B", "tranvanb", "123456", "Ban CHQS xã Yên Thế", "Đồng Tâm", "YT12", "tai cho", "", "", "Có", "", "y"]
    ]
  }
]);
assert.equal(handoverAnalysis.sheetName, "Bàn giao 6 nhóm lực lượng");
assert.equal(handoverAnalysis.headerRowNumber, 4);
assert.equal(handoverAnalysis.rows.length, 2);
assert.equal(handoverAnalysis.validCount, 2);
assert.equal(handoverAnalysis.invalidCount, 0);
assert.equal(handoverAnalysis.rows[0].rowNumber, 5);
assert.equal(handoverAnalysis.rows[0].temporaryPassword, "123456");
assert.equal(handoverAnalysis.rows[0].unit, "Ban CHQS xã Yên Thế");
assert.ok(handoverAnalysis.rows.every(row => row.warnings.includes("Chưa có số điện thoại")));
assert.deepEqual(handoverAnalysis.categoryCounts, { first_year: 0, mobile: 1, on_site: 1, specialist: 0, standing_militia: 0, ban_chqs_standing: 0 });
assert.deepEqual(handoverAnalysis.unmappedColumns, ["Cot la"]);
assert.deepEqual(handoverAnalysis.missingColumns, []);
const matrix = buildMilitiaMatrix([
  { unitId: "Ban CHQS xã Yên Thế", villageId: "YT11", militiaCategory: "mobile", forceStatus: "active" },
  { unitId: "Ban CHQS xã Yên Thế", villageId: "YT11", militiaCategory: "first_year", forceStatus: "temporarily_absent" },
  { unitId: "Phòng Chính trị", villageId: "YT11", militiaCategory: "mobile", forceStatus: "active" }
]);
assert.equal(matrix.total, 2);
assert.equal(matrix.matrix[10].total, 2);
assert.equal(matrix.byCategory.mobile, 1);
const yenTheAdmin = { id: "a1", role: "admin", unitId: "Ban CHQS xã Yên Thế", accountStatus: "active" };
const roomAdmin = { id: "a2", role: "admin", unitId: "Phòng Chính trị", accountStatus: "active" };
const scopedRoomAdmin = { ...roomAdmin, managementScopes: ["militia_yen_the"] };
assert.equal(canManageMilitiaForce(yenTheAdmin), true);
assert.equal(canManageMilitiaForce(roomAdmin), false);
assert.equal(canManageMilitiaForce(scopedRoomAdmin), true);
assert.equal(canViewMilitiaPerson({ id: "m1", role: "member", unitId: "Ban CHQS xã Yên Thế", accountStatus: "active" }, { id: "m2", unitId: "Ban CHQS xã Yên Thế", villageId: "YT01" }), false);
assert.equal(normalizeMilitiaCategory("Dân quân thường trực"), "standing_militia");
assert.equal(normalizeMilitiaCategory("Lực lượng thường trực Ban CHQS xã Yên Thế"), "ban_chqs_standing");
assert.equal(normalizeMilitiaCategory("thường trực"), null);
const standingRows = validateMilitiaImport(parseDelimitedRows([
  "Họ và tên,Nhóm lực lượng,Chức vụ,Vai trò,Thôn/bản",
  "Nguyễn Văn C,Dân quân thường trực,,,",
  "Trần Văn D,Lực lượng thường trực Ban CHQS xã Yên Thế,Chính trị viên,political_officer,Thôn Yên Cư",
  "Lê Văn E,thường trực,,,"
].join("\n")));
assert.equal(standingRows[0].errors.length, 0);
assert.ok(standingRows[0].warnings.some(error => error.includes("chưa ghi thôn")));
assert.equal(standingRows[1].errors.length, 0);
assert.equal(standingRows[1].villageId, "");
assert.equal(standingRows[1].role, "political_officer");
assert.ok(standingRows[2].errors.some(error => error.includes("6 nhóm")));
const standingMatrix = buildMilitiaMatrix([
  { unitId: "Ban CHQS xã Yên Thế", villageId: "YT11", militiaCategory: "standing_militia", forceStatus: "active" },
  { unitId: "Ban CHQS xã Yên Thế", militiaCategory: "ban_chqs_standing", forceStatus: "active" }
]);
assert.equal(standingMatrix.total, 2);
assert.equal(standingMatrix.villageTotal, 1);
assert.equal(standingMatrix.matrix[10].byCategory.standing_militia, 1);
const militiaUiSource = readFileSync(join(root, "src/components/admin/force/MilitiaManagement.tsx"), "utf8");
assert.match(militiaUiSource, /YT12 là Thôn Đồng Tâm/);
assert.doesNotMatch(militiaUiSource, /Còn thiếu tên thôn\/bản thứ 12|YT12 chưa có tên thật|11 tên thật/);
assert.match(militiaUiSource, /mustChangePassword|bắt buộc đổi mật khẩu/i);
assert.doesNotMatch(militiaUiSource, /localStorage\.setItem\([^)]*password/i);
assert.match(militiaUiSource, /useState<"generated" \| "shared">\("shared"\)/);
assert.match(militiaUiSource, /MILITIA_SHARED_TEMPORARY_PASSWORD/);
assert.match(militiaUiSource, /Đang dùng mật khẩu tạm chung/);
assert.doesNotMatch(militiaUiSource, /123456/);
assert.match(militiaUiSource, /không được giữ nguyên mật khẩu tạm/);
assert.match(militiaUiSource, /parseMilitiaImportWorkbook/);
assert.match(militiaUiSource, /analyzeMilitiaImportSheets/);
assert.match(militiaUiSource, /Đã nhận diện trang/);
assert.match(militiaUiSource, /Quân số hợp lệ/);
assert.match(militiaUiSource, /Số điện thoại trống chỉ cảnh báo/);
const militiaServiceSource = readFileSync(join(root, "src/services/militiaService.ts"), "utf8");
assert.match(militiaServiceSource, /parseXlsxSheets/);
assert.match(militiaServiceSource, /parseSpreadsheetXmlSheets/);
assert.doesNotMatch(militiaServiceSource, /trang tính đầu tiên/);
const authPasswordSource = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.match(authPasswordSource, /isStrongPersonalPassword\(regPassword\)/);
assert.match(authPasswordSource, /isStrongPersonalPassword\(newPassword\)/);
assert.match(authPasswordSource, /không được giữ nguyên mật khẩu tạm/);

const standingPlanSource = readFileSync(join(root, "src/utils/militiaCatalog.ts"), "utf8");
assert.match(standingPlanSource, /Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách/);
assert.match(standingPlanSource, /currentStrength: 0/);
assert.match(standingPlanSource, /Tiểu đội trưởng.*Tiểu đội phó.*Chiến sĩ/s);
assert.match(militiaUiSource, /STANDING_MILITIA_PLAN\.statusLabel/);
assert.match(standingPlanSource, /không tính vào\s*\/\/ quân số hiện tại/);
assert.match(militiaUiSource, /Chưa bổ sung/);
assert.match(militiaUiSource, /standingMilitiaSquadTemplateCsv/);
assert.match(militiaServiceSource, /standingMilitiaSquadTemplateCsv/);
assert.match(militiaServiceSource, /Chờ bổ sung danh sách tiểu đội dự kiến năm 2027/);
const blankStandingTemplate = validateMilitiaImport(parseDelimitedRows([
  "Họ và tên,Tên đăng nhập,Mật khẩu tạm,Thôn/bản,Nhóm lực lượng,Chức vụ/biên chế,Bắt buộc đổi mật khẩu lần đầu,Ghi chú",
  ",,123456,,Dân quân thường trực,Tiểu đội trưởng,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027",
  ",,123456,,Dân quân thường trực,Tiểu đội phó,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027",
  ",,123456,,Dân quân thường trực,Chiến sĩ,Có,Chờ bổ sung danh sách tiểu đội dự kiến năm 2027"
].join("\n")));
assert.equal(blankStandingTemplate.length, 0);


// 17. Slice UI: đăng ký không invalid ban đầu, panel trang chủ đóng khi đổi
// route, tài liệu không kẹt trạng thái chuẩn bị, tin/văn bản theo thời gian
// kèm nguồn/ngày và cảnh báo dữ liệu cũ, AI không hiện "• -"/label bị cắt.
const authSlice = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.match(authSlice, /registerTouched\[field\]/, "lỗi đăng ký chỉ hiện sau khi chạm trường/gửi");
assert.doesNotMatch(authSlice, /^\s+required\s*$/m, "không dùng required gốc gây invalid ban đầu");
assert.doesNotMatch(authSlice, /minLength=/, "không dùng minLength gốc gây invalid ban đầu");
assert.match(authSlice, /aria-invalid=\{Boolean\(visibleRegisterError\("unit"\)\)\}/);
assert.match(authSlice, /không giữ nguyên mật khẩu tạm/, "hint mật khẩu ghi đủ quy tắc");
assert.doesNotMatch(authSlice, /123456/);
assert.match(authSlice, /Đã khớp\./);

const dashboardSlice = readFileSync(join(root, "src/components/Dashboard.tsx"), "utf8");
assert.match(dashboardSlice, /const navigate = \(tab: string, arg\?: any\) => onNavigate\(tab, arg\)/, "điều hướng Trang chủ qua helper chung");
assert.match(dashboardSlice, /Việc tiếp theo/, "Trang chủ ghi rõ việc tiếp theo");
assert.match(dashboardSlice, /Tin mới/, "Trang chủ ghi rõ tin mới");
assert.match(dashboardSlice, /sortNewsByPublishedAtDesc/);

const learningSlice = readFileSync(join(root, "src/components/LearningCenter.tsx"), "utf8");
assert.match(learningSlice, /detailRequestRef/, "chống kết quả bài cũ ghi đè bài đang xem");
assert.match(learningSlice, /!\(detailTopic\.pdfUrl && !pdfLoading\)/, "PDF đã hiện thì ẩn banner chuẩn bị");
assert.match(learningSlice, /learningObjectiveItems\(detailTopic\.objective/);
assert.deepEqual(
  learningObjectiveItems("Nghiên cứu tài liệu: Kỷ luật quân đội", { title: "Kỷ luật quân đội", category: "Kỷ luật" }).length,
  3,
  "mục tiêu chung chung được suy ra từ tiêu đề bài"
);
assert.deepEqual(
  learningObjectiveItems("1. Nắm  khái niệm ; 2. Vận dụng vào  nhiệm vụ.", { title: "Bài học" }),
  ["Nắm khái niệm.", "Vận dụng vào nhiệm vụ."],
  "mục tiêu được tách ý và chuẩn hóa dấu cách"
);

const newsSlice = readFileSync(join(root, "src/components/NewsCenter.tsx"), "utf8");
assert.match(newsSlice, /filterRelevantNews\(valid\)/);
assert.match(newsSlice, /sortNewsByPublishedAtDesc\(inCategory\)/);
assert.match(newsSlice, /sortPolicyDocsByDateDesc/);
assert.match(newsSlice, /StaleDataNotice/);
assert.match(newsSlice, /\["Ngày ban hành", issuedDate\]/);
assert.match(newsSlice, /\["Nguồn", doc\.sourceLabel/);
assert.match(newsSlice, /aspect-\[16\/9\]/, "ảnh tin cắt theo tỉ lệ 16/9");
assert.doesNotMatch(newsSlice, /prioritizeNews/, "tin không xếp theo điểm liên quan thay thời gian");
assert.deepEqual(
  sortNewsByPublishedAtDesc([
    { title: "Cũ nhưng liên quan cao", publishedAt: "2026-12-20T08:00:00" },
    { title: "Mới nhất", publishedAt: "23/12/2026 09:30" },
    { title: "Không rõ ngày", publishedAt: "không rõ" },
    { title: "Giữa", publishedAt: "2026-12-22T08:00:00" }
  ]).map(item => item.title),
  ["Mới nhất", "Giữa", "Cũ nhưng liên quan cao", "Không rõ ngày"]
);
assert.equal(formatViDateTime("không rõ"), "Chưa ghi thời gian đăng");
assert.equal(formatViDateTime("2026-12-23T09:05:00"), "09:05 23/12/2026");
assert.equal(getNewsImageUrl({ title: "Tin thiếu ảnh" }), NEWS_IMAGE_FALLBACK_URL);
assert.equal(getNewsImageUrl({ image: "không có ảnh", thumbnailUrl: "https://example.invalid/a.webp" }), "https://example.invalid/a.webp");
assert.equal(hasOwnNewsImage({ cover: "/images/local.webp" }), true);
assert.equal(hasOwnNewsImage({}), false);
const sourcedDoc = normalizePolicyDoc({ so: "01/2026/NĐ-CP", title: "Nghị định về chính sách", source: "chinhphu", date: "2026-01-02" });
assert.equal(sourcedDoc.sourceLabel, "Cổng Thông tin điện tử Chính phủ", "văn bản chính thức giữ nguồn dữ liệu");
assert.equal(normalizePolicyDoc({ title: "Quy định kỷ luật" }).sourceLabel, "", "thiếu nguồn không gán mặc định");
assert.deepEqual(
  sortPolicyDocsByDateDesc([
    normalizePolicyDoc({ title: "Văn bản cũ", date: "2025-01-01" }),
    normalizePolicyDoc({ title: "Văn bản không ngày" }),
    normalizePolicyDoc({ title: "Văn bản mới", date: "01/12/2026" })
  ]).map(doc => doc.title),
  ["Văn bản mới", "Văn bản cũ", "Văn bản không ngày"]
);

const aiSlice = readFileSync(join(root, "src/components/AITutor.tsx"), "utf8");
assert.match(aiSlice, /parseTutorTextBlocks/);
assert.match(aiSlice, /aria-label="Tài liệu học tập \(không bắt buộc\)"/, "label chọn tài liệu rõ ràng trong menu công cụ");
assert.doesNotMatch(aiSlice, /mt-6 inline-flex/, "nút xóa lịch sử không lệch khỏi toolbar");
assert.equal(stripTutorBulletPrefix("• - Ý chính"), "Ý chính");
assert.equal(stripTutorBulletPrefix("- • Ý chính"), "Ý chính");
assert.deepEqual(parseTutorTextBlocks("Mở đầu\n• - Ý một\n- Ý hai\n1. Bước một"), [
  { kind: "paragraph", text: "Mở đầu" },
  { kind: "bulletList", items: ["Ý một", "Ý hai"] },
  { kind: "numberedList", items: ["Bước một"] }
]);
