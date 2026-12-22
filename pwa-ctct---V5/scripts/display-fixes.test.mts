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
  overallLearningPercent,
  stripFileNames
} from "../src/utils/display";
import { filterRelevantNews, isRelevantNews } from "../src/utils/newsRelevance";
import { dedupePolicyDocs, normalizePolicyDoc } from "../src/utils/policyDoc";
import { permissionService } from "../src/services/permissionService";
import { AccountStatus, UserRole } from "../src/types";
import {
  DISPLAY_UNIT_NAME,
  classifyAudienceFit,
  sortByAudiencePriority
} from "../src/utils/audience";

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
assert.match(examCard, /closed: "Kỳ kiểm tra đã kết thúc"/);
assert.match(examCard, /scheduled: "Kỳ kiểm tra chưa diễn ra"/);
assert.ok(!examCard.includes("Kỳ kiểm tra hiện chưa diễn ra"));
const officialExam = readFileSync(join(root, "src/components/OfficialExam.tsx"), "utf8");
assert.match(officialExam, /bankStatus === "upcoming"/);
assert.match(officialExam, /"closed" as const/);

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
  assert.ok(!/thường trực/i.test(source), `${rel} không hiện nhãn thường trực trên giao diện`);
}
const authSource = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.match(authSource, /political-education-digital\.webp/);
assert.match(authSource, /political-education-digital-mobile\.webp/);
assert.match(authSource, /<span>Trung tâm Giáo dục<\/span><span>Chính trị số<\/span>/);
const aiFunctionForAudience = readFileSync(join(root, "netlify/functions/api.ts"), "utf8");
assert.match(aiFunctionForAudience, /Ban CHQS xã Yên Thế/);
assert.match(aiFunctionForAudience, /Ban CHPTKV3/);
assert.match(aiFunctionForAudience, /lực lượng dân quân tự vệ/);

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
const adminPanelSource = readFileSync(join(root, "src/components/AdminPanel.tsx"), "utf8");
assert.ok(!adminPanelSource.includes("84%"), "Quản trị không hiển thị phần trăm cứng");
assert.ok(!adminPanelSource.includes("Command Center"));
assert.ok(!adminPanelSource.includes("Audit Log"));
assert.match(adminPanelSource, /Xuất báo cáo CSV/);
assert.match(adminPanelSource, /Báo cáo tổng hợp giáo dục chính trị/);
assert.match(aiTutor, /preset\.prompt/);
const appSource = readFileSync(join(root, "src/App.tsx"), "utf8");
assert.match(appSource, /Mất kết nối mạng/);
assert.ok(!appSource.includes("useState(5)"), "Không khởi tạo chuỗi ngày học giả");
const mainSource = readFileSync(join(root, "src/main.tsx"), "utf8");
assert.match(mainSource, /AppErrorBoundary/);
assert.match(mainSource, /Tải lại trang/);

// 11. Trung tâm chất lượng giáo dục chính trị: đủ luồng bồi dưỡng, thảo luận,
// đánh giá toàn diện, đo hiệu quả, thi đua; không bịa dữ liệu hoặc hứa đồng bộ.
const qualityCenter = readFileSync(join(root, "src/components/PoliticalEducationQualityCenter.tsx"), "utf8");
for (const label of [
  "Đối chiếu hệ giải pháp",
  "Kế hoạch bồi dưỡng",
  "Thảo luận, liên hệ thực tiễn",
  "Đánh giá toàn diện",
  "Ghi mốc đo hiệu quả",
  "Đề xuất thi đua, nêu gương",
  "Chưa đủ dữ liệu để kết luận hiệu quả",
  "chưa coi là hồ sơ chính thức đã đồng bộ máy chủ",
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
assert.match(learningCenter, /Ghi nội dung thảo luận/);
assert.match(learningCenter, /editorialStatusLabel/);
const dashboardSource = readFileSync(join(root, "src/components/Dashboard.tsx"), "utf8");
assert.match(dashboardSource, /Nhắc nhiệm vụ học tập/);
assert.match(dashboardSource, /tab: "quality"/);

// Chất lượng là mục đích trung tâm: luôn nằm trong điều hướng chính.
const desktopNavBlock = qualityAppSource.match(/const desktopNavItems = \[([\s\S]*?)\n  \];/)?.[1] || "";
const desktopMoreBlock = qualityAppSource.match(/const desktopMoreItems = \[([\s\S]*?)\n  \];/)?.[1] || "";
const mobileNavBlock = qualityAppSource.match(/const mobileNavItems = \[([\s\S]*?)\n  \];/)?.[1] || "";
assert.ok(desktopNavBlock.indexOf('tab: "learning"') < desktopNavBlock.indexOf('tab: "quality"'));
assert.ok(desktopNavBlock.indexOf('tab: "quality"') < desktopNavBlock.indexOf('tab: "exams"'));
assert.ok(!desktopMoreBlock.includes('tab: "quality"'), "Chất lượng không được giấu trong Khám phá");
for (const tab of ["dashboard", "learning", "quality", "exams", "aitutor", "ranking"]) {
  assert.ok(mobileNavBlock.includes(`tab: "${tab}"`), `Điều hướng mobile thiếu ${tab}`);
}
assert.match(qualityAppSource, /grid-cols-6/);
assert.match(qualityAppSource, /app-bottom-nav-label/);
const adminNavSource = readFileSync(join(root, "src/components/admin/AdminCommandNav.tsx"), "utf8");
assert.ok(adminNavSource.indexOf('id: "overview"') < adminNavSource.indexOf('id: "quality"'));
assert.ok(adminNavSource.indexOf('id: "quality"') < adminNavSource.indexOf('id: "force"'));
assert.match(adminNavSource, /Theo dõi chất lượng/);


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
assert.match(qualityAppSource, /Chế độ xem trước giao diện người học/);
assert.match(adminShell, /Xem trước người học/);

// 13. Hai tài khoản trình diễn: chỉ bản xem trước/localhost, dữ liệu minh họa
// tách riêng, người học bị chặn quản trị, chính trị viên thấy quản lý.
import {
  createDemoDataset,
  getDemoAccountUser,
  isDemoAccountsEnabled
} from "../src/services/demoAccountService";

assert.equal(isDemoAccountsEnabled("cdspct.netlify.app"), false, "Bản chính thức không có tài khoản trình diễn");
assert.equal(isDemoAccountsEnabled("deploy-preview-2--cdspct.netlify.app"), true);
assert.equal(isDemoAccountsEnabled("localhost"), true);
assert.equal(isDemoAccountsEnabled("example.com"), false);
const demoLearner = getDemoAccountUser("learner");
const demoPoliticalOfficer = getDemoAccountUser("political_officer");
assert.equal(demoLearner.isDemoAccount, true);
assert.equal(demoPoliticalOfficer.isDemoAccount, true);
assert.equal(permissionService.canAccessRoute(demoLearner, "admin"), false);
assert.equal(permissionService.canViewUnitQuality(demoLearner), false);
assert.equal(permissionService.canAccessRoute(demoPoliticalOfficer, "admin"), true);
assert.equal(permissionService.canViewUnitQuality(demoPoliticalOfficer), true);
assert.equal(permissionService.canApproveAccounts(demoPoliticalOfficer), true);
assert.equal(permissionService.canManageUsers(demoPoliticalOfficer), false, "Chính trị viên trình diễn không đổi vai trò hệ thống");
const demoDataset = createDemoDataset();
assert.ok(demoDataset.users.some(user => user.accountStatus === AccountStatus.PENDING));
assert.ok(demoDataset.topics.every(topic => topic.assignedUnitIds?.includes("demo-unit-yen-the")));
assert.ok(demoDataset.news.every(item => /minh họa|trình diễn/i.test(`${item.title} ${item.summary} ${item.source}`)));
assert.ok(demoDataset.qualityRecords.effectiveness.every(item => /minh họa/i.test(item.note)));
const demoAuthSource = readFileSync(join(root, "src/components/Auth.tsx"), "utf8");
assert.match(demoAuthSource, /Tài khoản trình diễn/);
assert.match(demoAuthSource, /Người học trình diễn/);
assert.match(demoAuthSource, /Chính trị viên trình diễn/);
assert.match(demoAuthSource, /Không đồng bộ hồ sơ chính thức/);
const demoAppSource = readFileSync(join(root, "src/App.tsx"), "utf8");
assert.match(demoAppSource, /handleSwitchDemoAccount/);
assert.match(demoAppSource, /Tài khoản trình diễn — dữ liệu minh họa tách riêng/);
for (const rel of [
  "src/services/apiClient.ts",
  "src/services/authService.ts",
  "src/services/analyticsService.ts",
  "src/services/persistenceService.ts",
  "src/services/organizationService.ts",
  "src/services/learningService.ts",
  "src/services/newsService.ts",
  "src/services/examService.ts",
  "src/services/aiService.ts"
]) {
  assert.match(readFileSync(join(root, rel), "utf8"), /assertNotDemoSession\(\)/, `${rel} phải chặn đồng bộ thật trong phiên trình diễn`);
}
assert.match(readFileSync(join(root, "src/services/cdsLegacyService.ts"), "utf8"), /isDemoSessionActive\(\)/);
assert.match(readFileSync(join(root, "src/services/educationQualityService.ts"), "utf8"), /cdspct_demo_education_quality_v1/);

assert.match(adminPanelSource, /Cấp tài khoản thật/);
assert.match(adminPanelSource, /Chỉ quản trị viên hiện hữu mới gán vai trò/);
assert.match(adminPanelSource, /Không gửi mật khẩu qua chat/);
