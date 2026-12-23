# CDS Phase 01 — Remediation 02

## FIX-01 Cách ly môi trường

`netlify.toml` không khai báo biến môi trường riêng cho Deploy Preview.
Frontend chọn backend bằng biến build `VITE_AUTH_MODE`,
`VITE_LEGACY_AUTH_API_URL`, `VITE_API_BASE_URL` và các URL legacy theo nghiệp vụ.
Giá trị Netlify ngoài repository chưa được xác minh trong lượt này và không được
công khai. Do đó **chưa chứng minh Deploy Preview cách ly dữ liệu thật**:
không kiểm thử ghi trên Preview. Kiểm thử hành vi chạy cục bộ với dữ liệu giả lập.
Điều kiện gỡ chặn: đầu mối Netlify xác nhận không lộ bí mật rằng context
Deploy Preview trỏ tới Apps Script/bảng dữ liệu kiểm thử riêng và
Supabase/legacy kiểm thử riêng.

## FIX-03 Backend theo nghiệp vụ

| Nghiệp vụ | Legacy mode | Ngoài legacy mode |
|---|---|---|
| Tài khoản, đăng nhập, đổi/đặt lại mật khẩu | Apps Script action | Express `/api/auth/*` |
| Người dùng, audit, thôn/bản, dân quân, báo cáo/giao học tập | Apps Script action | Express `/api/*` |
| Tiến độ, quiz, review, bookmark, analytics | Apps Script persistence/analytics | Express/Supabase dài hạn |
| Học liệu, tin tức, văn bản, câu hỏi | Legacy CDS API theo URL cấu hình | Express/content hiện có |
| AI | Netlify Functions/Express AI provider | Cùng đường AI |
| Hồ sơ Chất lượng | localStorage thiết bị | localStorage thiết bị |

Sửa Express không đồng nghĩa đã sửa Apps Script vận hành. Bản Apps Script chuẩn
nằm tại `docs/apps-script/PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs`; build đang triển
khai trên Web App thật chưa được xác minh trong lượt này.

## FIX-05 Nguồn dữ liệu chuẩn

| Nghiệp vụ | Nguồn chính thức | Lưu trữ | Đồng bộ | Chưa thống nhất |
|---|---|---|---|---|
| Tài khoản | Apps Script legacy API | Bảng dữ liệu Apps Script | Action trực tiếp | Express/Supabase dài hạn; env Preview chưa xác minh |
| Học liệu | Legacy CDS API/nội dung hiện có | Kho nội dung legacy | Theo nguồn | Cần chốt một kho duy nhất |
| Nhiệm vụ | Apps Script militia assignments | Bảng Apps Script | Action trực tiếp | Express có đường tương đương |
| Tiến độ | Apps Script persistence | learning_progress | Offline queue, idempotency | Chưa test live cách ly |
| Ngân hàng câu hỏi | Legacy CDS API/nội dung hiện có | Kho nội dung legacy | Theo nguồn | Cần chốt một kho duy nhất |
| Kết quả kiểm tra | Apps Script persistence/analytics | quiz_attempts, review_history, learning_events | Offline queue | Chưa test live cách ly |
| Hồ sơ học tập | Persistence + analytics | Bảng Apps Script | Action máy chủ | Hồ sơ Chất lượng còn localStorage |
| Bồi dưỡng | educationQualityService | localStorage | Không | Chưa chính thức |
| Thành tích | educationQualityService recognitions | localStorage | Không | Chưa chính thức |
| Báo cáo | Tính từ Apps Script | Không lưu bản sao | Dữ liệu nguồn | Phần Chất lượng phụ thuộc localStorage |

## FIX-06 Hồ sơ localStorage

`educationQualityService.ts` lưu `reflections`, `remediationPlans`,
`assessments`, `effectiveness`, `recognitions` trong khóa
`cdspct_education_quality_v1`. Đây là hồ sơ nghiệp vụ, không đồng bộ và không
có phân quyền máy chủ; giao diện phải ghi rõ chưa phải hồ sơ chính thức.

Phương án trình Product Owner phê duyệt, không migration Production:
bảng/sheet `education_quality_records` gồm id, record_type, learner_id, unit,
village_id, militia_category, created_by, assigned_to, status, payload_json,
created_at, updated_at, version, deleted_at; API theo vai trò/phạm vi;
di trú localStorage một lần có xác nhận, idempotency theo id, sao lưu JSON,
đối chiếu số lượng; offline queue và xung đột theo version/updated_at;
rollback bằng cờ tắt máy chủ, giữ localStorage và bảng mới chỉ đọc, không xóa
dữ liệu cũ tới khi nghiệm thu.

## Bảo vệ trước kích hoạt đầu tiên

Mật khẩu khởi tạo giống nhau và tên đăng nhập dễ đoán vẫn tạo rủi ro người khác
kích hoạt trước chủ tài khoản. Giảm thiểu hiện có: bắt buộc đổi lần đầu, backend
chặn nghiệp vụ trước khi đổi, giới hạn đăng nhập sai, nhật ký, admin không dùng
mật khẩu chung, thu hồi token cũ. Chính sách bổ sung như thời hạn kích hoạt,
khóa sau thời hạn, xác nhận qua kênh riêng cần Product Owner quyết định; không
tự thay đổi nghiệp vụ đã phê duyệt.
