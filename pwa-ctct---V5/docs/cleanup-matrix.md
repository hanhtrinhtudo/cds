# Ma trận dọn dẹp tối giản CDS (2027-01-02)

Phạm vi: PR #4/Preview TEST. Không xóa dữ liệu, không merge, không Production.

## Đã bỏ/gộp

| Khu vực | Bỏ/gộp | Lý do |
|---|---|---|
| Khám phá | Thẻ Trợ lý AI; nav Pháp luật/Tin tức/Hỏi AI trùng trong thư viện | Hỏi AI đã là mục chính; Tin tức/Pháp luật đã có thẻ lối vào |
| Chất lượng người học | Tab Tổng quan/Thảo luận; nút Báo cáo chất lượng | Trùng Trang chủ/Hồ sơ/bài thu hoạch; báo cáo là việc quản trị |
| Trang chủ | Kết quả gần nhất | Trùng Hồ sơ, dễ nhập nhằng loại điểm |
| Học tập | Chú thích dài về mở/tải file | Rút thành một câu hành động |
| Ôn tập | Nhãn Hình thức tự luyện; khối Kiến thức trọng tâm | Thẻ lựa chọn tự rõ; nội dung đã ở Học tập |
| AI | Mục Công cụ trong menu ⋮; dòng hướng dẫn màn trống | Nút + là lối vào duy nhất; màn trống chỉ còn câu hỏi |
| Tổ chức giáo dục | Đoạn intro nghiệp vụ không hiển thị; nhãn Danh sách/Bài giảng tổ chức giáo dục dài | Một nhãn ngắn cho mỗi mục |
| Thư viện | Nhãn AI/số đoạn, nút Xem nội dung AI đọc/Kiểm tra lại/Rà soát toàn kho, mục Thông tin mặc định; form chỉnh sửa hiện Nguồn/Phạm vi/Phiên bản/Nội dung/Đường dẫn | Thư viện chỉ là kho chứa dữ liệu: kéo thả/chọn file, một danh sách, duyệt/phát hành; chỉnh sửa chỉ tên tài liệu + trạng thái + Lưu/Đóng, metadata giữ ngầm trong payload; kiểm tra/lập chỉ mục ngầm khi tải lên |
| Bài giảng | Form tải file hiện mục tiêu/câu hỏi/thông tin bổ sung như soạn trực tiếp | Tải file có sẵn chỉ file + tên; soạn trực tiếp mới hiện kết cấu Mở đầu → Ý định → Nội dung → Kết luận → Hướng dẫn thảo luận, ôn luyện |
| Admin | Khối Theo dõi tiến độ; render admin-quality trả null; lớp Thao tác thêm bọc một nút | Bài giảng chỉ ở Tổ chức giáo dục; nút Chỉnh sửa hiện thẳng khi được sửa |
| Biểu mẫu Tổ chức giáo dục | Cờ `busy` dùng chung cho nút lưu mọi biểu mẫu | State lưu tách theo biểu mẫu/bản ghi, `finally` reset trước khi tải lại danh sách; tải file bài giảng có trạng thái riêng — lưu Chỉnh sửa Thư viện không làm nút Thêm bài giảng kẹt “Đang lưu…” |
| Thư viện phát hành | Sửa lọc người học bỏ qua fileId | Tài liệu upload một chạm đã phát hành phải hiện trong Học tập |

## Giữ nguyên

- Bài giảng, thư viện, lớp tương tác, tình huống, sổ đăng ký, phúc tra.
- RBAC, duyệt/phát hành, chặn phát hành tài liệu AI chưa đạt, file riêng tư.
- Kiểm tra chính thức một lượt, kiểm tra lại sau bồi dưỡng, lịch sử kết quả, báo cáo.
- AI hai chế độ, citation [S#], Nguồn tham khảo không trùng, cảnh báo không nhập nội dung mật.
- Upload Thư viện một chạm, kho chung ngầm, AI chỉ lấy 3–5 đoạn liên quan; giao diện Thư viện không nhấn AI.
- Thông báo lỗi tải phân biệt với chưa có dữ liệu; không hiển thị 0 giả.

## Kiểm chứng cần live

- Admin desktop/mobile: Tổ chức giáo dục → Bài giảng/Thư viện/Kho tri thức; Chất lượng; Báo cáo. Riêng hồi quy: lưu Chỉnh sửa Thư viện xong mở Thêm bài giảng, nút phải là “Thêm bài giảng” (không kẹt “Đang lưu…”) mà không cần reload.
- Người học desktop/mobile: Trang chủ, Học tập, Ôn tập, Kiểm tra, Hồ sơ, Hỏi AI, Khám phá.
- Không tràn ngang, không mất nút duyệt/phát hành/kiểm tra, người học không thấy chức năng Admin.

## Gỡ Kế hoạch và Nhiệm vụ nghị quyết (2027-01-02)

- Bỏ menu/trang/tab/form/filter/KPI/báo cáo Kế hoạch; bỏ Nhiệm vụ nghị quyết khỏi giao diện và luồng người học/quản trị.
- Bài giảng tải file chỉ file + tên; soạn trực tiếp giữ kết cấu bài giảng, không chọn/bắt Kế hoạch đã phê duyệt.
- Giao học tập và học tập trung chọn bài giảng đã phát hành trực tiếp, không qua kế hoạch và không bị chặn theo khung thời gian kế hoạch.
- Tổng quan/Báo cáo/Chất lượng không còn chỉ số, mục, cột hay bộ lọc kế hoạch/nhiệm vụ nghị quyết; bồi dưỡng gọi là Nhiệm vụ bồi dưỡng.
- Backend chặn ghi mới `plan`/`resolution_task` bằng `FEATURE_REMOVED`; dữ liệu lịch sử không bị xóa, không tính vào tổng/chỉ số hiện hành.
- Cần deploy backend TEST một lần vào `V6_PRO_SHEET_API_REBUILT_STAGING`, giữ URL; không merge/Production.
- Rà nhãn còn sót sau live `19a7373`: “quân số kế hoạch” đổi thành “quân số theo danh sách đơn vị” (Tổng quan/Người học/Dân quân); “1/2 kế hoạch bồi dưỡng”, “Ghi kế hoạch”, “Đã lập/lên kế hoạch” đổi thành “nhiệm vụ bồi dưỡng đã hoàn thành”, “Ghi nhiệm vụ bồi dưỡng”, “Đã giao nhiệm vụ”; bỏ chữ kế hoạch khỏi chi tiết Báo cáo bài giảng và mô tả bài kiểm tra. Nhiệm vụ học tập/bồi dưỡng giữ nguyên. Chỉ đổi nhãn giao diện, không cần deploy backend thêm. Loại văn bản “Kế hoạch/Nghị quyết” trong tra cứu văn bản chính sách Công báo là phân loại văn bản thật, không phải module đã gỡ.

## Tối ưu toàn hệ thống 02/01/2027
- Entry JS 771,46 kB/gzip 241,46 -> index 382,67/gzip 117,81 + vendor 193,83/gzip 60,55; tổng initial JS gzip 178,36 (giảm 26%).
- CSS 151,0/gzip 27,2 -> 148,93/gzip 26,71. Dist 4,0 MB -> 2,1 MB (bỏ server.cjs/sourcemap khỏi publish).
- Bỏ motion, Dashboard/capture/reportService lazy, vendor cache riêng, Tailwind chỉ quét src/index, bỏ deps thừa.
- runSources hiện từng nguồn khi về; chuyển tab chỉ refresh nguồn liên quan đã quá 45s/lỗi.
- AI empty state có Tóm tắt/Ôn tập 1 chạm khi đã chọn tài liệu.
- Preview proxy timeout 25s; AI body cap; Apps Script memoize spreadsheet trong execution.
- Chưa DONE live: cần upload PR #4, deploy backend TEST, đo Preview/mobile thật.

## Khắc phục live 56511b2: Báo cáo/Người học/AI (02/01/2027)
- Báo cáo: bỏ cổng chờ examHistory cho mọi nguồn; 6 nguồn chạy song song và hiện từng mục đủ nguồn (mục thiếu nguồn ghi Đang tải, không hiện số một phần; xuất CSV chờ đủ nguồn). Lần mở đầu tái dùng examAttempts đã gồm Admin results, chỉ Làm mới mới truy vấn lại hai backend kỳ. Cache module 2 phút theo tài khoản+khóa báo cáo.
- Backend một lượt quét: analytics `all=true` (không quét lại sheet mỗi trang cursor), assignment/centralized `all+compact`, quality `includeCounts=false+compact`, audit đọc tối đa 2000 dòng mới nhất + lọc kỳ (bản cũ đọc 1000 dòng đầu).
- Người học: apiClient fresh 90–120s/stale 10 phút (ghi dữ liệu xóa cache, Làm mới bypass), App join nguồn đang tải, không tải bài đã phát hành mỗi hashchange, bỏ remount theo navigationSequence; persistence progress/quiz/reviews/bookmarks và leaderboard có cache 90s + in-flight dedupe, ghi/nộp bài invalidate.
- AI Tóm tắt/Ôn tập: tra đúng recordId/fileId đã duyệt với `includeCounts=false`, bỏ type `plan` thừa, timeout 9s trong deadline tổng, cache Blobs bền 5 phút/fallback 30 phút theo backend+hash token+record, preload khi chọn tài liệu làm ấm bản ghi + nội dung. Chỉ dùng sau xác minh phiên/kỳ kiểm tra; citation/RBAC/chặn kỳ kiểm tra giữ nguyên.
- Đo local: report builder dữ liệu tổng hợp 574 người/5.000 sự kiện/2.000 nhiệm vụ/1.000 hồ sơ/1.000 lượt median 187ms (nút thắt là Apps Script, không phải client); initial JS gzip 179,34 kB; dist 2,1 MB. Cần upload PR #4 + deploy backend TEST rồi đo live thời gian tới mục đầu tiên và tới báo cáo đầy đủ.
