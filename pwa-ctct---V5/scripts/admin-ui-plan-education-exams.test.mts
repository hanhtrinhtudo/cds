// Hồi quy UI Admin (chỉ hiển thị): Tổ chức giáo dục tìm/lọc/phân trang + chữ
// không cắt, không còn Kế hoạch/Nhiệm vụ nghị quyết; empty-state không mâu
// thuẫn thẻ số liệu, nút thẳng
// hàng; Kiểm tra không hiện (0)/0 lượt giả khi đang tải, không lộ mã nguồn
// backend:official_*, không cuộn lồng. Chạy: npx tsx scripts/admin-ui-plan-education-exams.test.mts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
let checks = 0;
const ok = (cond: unknown, label: string) => { assert.ok(cond, label); checks += 1; };

// --- Tổ chức giáo dục (CdsV2Center, area admin-education) ---
const cds = read("src/components/CdsV2Center.tsx");
ok(!cds.includes("admin-plan") && !cds.includes("resolution_task")
  && !cds.includes('label: "Kế hoạch"') && !cds.includes("Nhiệm vụ nghị quyết"),
  "UI không còn area/type/nhãn Kế hoạch hay Nhiệm vụ nghị quyết");
ok(cds.includes('"admin-education": { heading: "Tổ chức giáo dục", types: ["lesson", "library", "interactive", "scenario"] }'),
  "Tổ chức giáo dục chỉ gồm bài giảng/thư viện/tương tác/tình huống");
ok(cds.includes('const pageSize = effectiveArea === "admin-education" ? 10 : PAGE_SIZE'),
  "Tổ chức giáo dục phân trang client-side 10 thẻ/trang, danh sách khác giữ PAGE_SIZE");
ok(cds.includes('aria-label={`Tìm và lọc ${biz.title.toLocaleLowerCase("vi")}`}') && cds.includes("listStatusFilter") && cds.includes("normKey(listSearch)"),
  "Danh sách Tổ chức giáo dục có tìm kiếm (không dấu) + lọc trạng thái client-side");
ok(cds.includes("filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize)"),
  "Phân trang áp trên danh sách đã lọc");
ok(cds.includes("Không có bản ghi phù hợp tìm kiếm/bộ lọc"),
  "Trống do lọc phân biệt với chưa có dữ liệu");
ok(cds.includes('className="min-w-0 flex-1 basis-64"') && cds.includes("[overflow-wrap:anywhere]"),
  "Chữ thẻ co giãn/xuống dòng, không bị cắt bởi nút thao tác");
ok(!/truncate|line-clamp/.test(cds), "Thẻ Tổ chức giáo dục không truncate/line-clamp chữ");

// --- Tổ chức giáo dục ---
ok(cds.includes("manager && visibleSessions.length > 0 && (() => {"),
  "Chưa có buổi học thì không hiện thẻ điểm danh/học bù/câu hỏi mâu thuẫn empty-state");
ok(cds.includes("{!loading && !sessionsError && !visibleSessions.length &&"),
  "Empty-state buổi học không chớp khi đang tải");
ok(cds.includes('const btnCls = "inline-flex min-h-11 items-center justify-center'),
  "Nút trong trung tâm thẳng hàng/căn giữa đồng nhất");
const layout = read("src/components/admin/education/EducationDashboardLayout.tsx");
ok(layout.includes("loading={spec.loading}") && layout.includes("{spec.loading ? null : (<>"),
  "Đang tải phân tích: thẻ số liệu skeleton, panel/empty-state chưa hiện mâu thuẫn");
const center = read("src/components/admin/education/PoliticalEducationCenter.tsx");
ok(center.includes("useState(true)") && center.includes("min-h-[52px]"),
  "Phân tích bắt đầu ở trạng thái tải; nút khoảng thời gian cao bằng Chip (52px), không lệch");
const utils = read("src/components/admin/education/educationUtils.tsx");
ok(!utils.includes('"Chưa có dữ liệu"') && utils.includes('"Chưa có dữ liệu phân tích"'),
  "Nhãn trống phạm vi phân tích, không mâu thuẫn thẻ danh mục có số thật");

// --- Kiểm tra ---
const admin = read("src/components/AdminPanel.tsx");
ok(admin.includes("resultsLoading") && admin.includes("ĐANG TẢI…") && admin.includes("CHƯA TẢI ĐƯỢC"),
  "Kết quả kiểm tra đang tải/lỗi không hiện 0 lượt giả");
ok(admin.includes("!results.length && !examAttemptsLoadError && !resultsUnverified"),
  "Empty-state kết quả chỉ khi đã xác minh tải xong");
ok(!admin.includes("max-h-96 space-y-2 overflow-y-auto") && !admin.includes("max-h-36 overflow-y-auto"),
  "Danh sách kết quả/chuyên đề không cuộn lồng trong trang");
const bank = read("src/components/admin/QuestionBankPanel.tsx");
ok(bank.includes('loadedOnce?`Trang ${page}/${pages} · ${total} câu`:"Đang tải…"') && bank.includes("const [loading,setLoading]=useState(true);const [loadedOnce"),
  "Ngân hàng câu hỏi không hiện (0) giả khi đang tải");
ok(!bank.includes("overflow-y-auto"), "Ngân hàng câu hỏi không cuộn lồng");
ok(cds.includes("registerSourceLabel(p.source)") && cds.includes('"Kết quả kiểm tra chính thức đã ghi nhận"')
  && !cds.includes('Nguồn: ${p.source || "máy chủ"}'),
  "Nguồn sổ đăng ký hiện nhãn tiếng Việt, không lộ backend:official_*");
ok(cds.includes("source: registerSourceLabel(r.payload?.source)"),
  "CSV sổ đăng ký cũng dùng nhãn nguồn tiếng Việt");

// --- Nhãn trung tính sau khi gỡ Kế hoạch (live 19a7373 còn sót) ---
const unitPanel = read("src/components/admin/dashboard/UnitProgressPanel.tsx");
const quality = read("src/components/PoliticalEducationQualityCenter.tsx");
const learnerProfile = read("src/utils/learnerProfile.ts");
ok(unitPanel.includes("quân số theo danh sách đơn vị") && !unitPanel.includes("quân số kế hoạch"),
  "Tổng quan: quân số theo danh sách đơn vị, không còn quân số kế hoạch");
ok(quality.includes("nhiệm vụ bồi dưỡng đã hoàn thành") && quality.includes(">Ghi nhiệm vụ bồi dưỡng</Button>")
  && !/kế hoạch/i.test(quality),
  "Chất lượng/Bồi dưỡng: chỉ nhiệm vụ bồi dưỡng, không còn chữ kế hoạch");
ok(learnerProfile.includes('planned: "Đã giao nhiệm vụ"') && !/kế hoạch/i.test(learnerProfile),
  "Hồ sơ người học: trạng thái Đã giao nhiệm vụ, không còn Đã lập/lên kế hoạch");

console.log(`admin-ui-plan-education-exams: ${checks} checks PASS`);
