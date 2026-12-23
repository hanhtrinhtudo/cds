# Nghiệm thu Giai đoạn 01

Baseline của PR #2 là `202e879dec7ba06b68c0d879f8264f1c2a03446d`. Xác minh lại cấu hình Netlify theo từng context trước khi phân loại backend đang phục vụ Preview hoặc Production. Mã nguồn định tuyến chế độ legacy đến Apps Script và chế độ Express đến `VITE_API_BASE_URL` hoặc Netlify Functions cùng origin. Trong cấu hình quản lý của Netlify, đối chiếu deployment Apps Script, Spreadsheet ID và project Supabase của hai context theo tên hoặc ID đã rút gọn. Thực hiện kiểm thử ghi sau khi Product Owner xác nhận đích kiểm thử độc lập.

| Nghiệp vụ | SSOT khi dùng legacy | SSOT khi dùng Express |
|---|---|---|
| Tài khoản, vai trò, đơn vị | Bảng tài khoản Apps Script | `users`, `units` |
| Học liệu, câu hỏi | Kho nội dung CDS theo endpoint cấu hình | Các bảng chuyên đề, phần học, câu hỏi |
| Giao học tập, tiến độ, kết quả | Bảng giao nhiệm vụ và persistence theo endpoint cấu hình | PostgreSQL qua repositories học tập, quiz và kỳ thi |
| Thảo luận, bồi dưỡng, kết quả học tập, mốc đo, thành tích | Sheet `education_quality_records` | Bảng PostgreSQL `education_quality_records` |
| Báo cáo | Tính từ nguồn gốc theo phạm vi phiên | Tính từ nguồn gốc theo phạm vi phiên |

## Kiểm tra cục bộ

Chạy từ `pwa-ctct---V5` với Node.js, dependencies từ `npm ci` và Docker Compose qua socket cục bộ.

```sh
npm run lint
npm run build
npm run test:phase01
npm run test:quality-backend
npm run test:quality-client
npm run test:quality-integration
node scripts/backend-security.test.mjs
node scripts/rls-policy.test.mjs
```

Bộ tích hợp dựng PostgreSQL và PostgREST mới trong Docker, sinh tài khoản và dữ liệu giả, kiểm tra HTTP qua Express rồi dọn project kiểm thử. Bộ kiểm thử đọc lại hồ sơ sau khi khởi động lại Express, kiểm tra đọc theo phạm vi qua nhiều trang, migration chỉ chèn và rollback bảo toàn bản ghi đã sửa. Kịch bản cấp tài khoản giữ chính sách mật khẩu tạm chung đã được phê duyệt.

## Dữ liệu đã lưu

Rollback chỉ áp dụng cho hàng được tạo qua quy trình import mới, thuộc phạm vi quản lý và chưa sửa sau import. Bản ghi lịch sử chỉ có mã đợt cũ được giữ nguyên vì mã đợt một mình không chứng minh nguồn gốc. Hồ sơ xóa mềm giữ ID để lần chạy lại không tạo lại hồ sơ đã rollback.

Bản trên thiết bị trước đây được giữ tại khóa gốc. Giao diện chỉ đề nghị chuyển thảo luận có ID người học khớp tài khoản đăng nhập. Các loại hồ sơ legacy còn lại cần đối chiếu chủ thể và phạm vi trước khi nhập qua API đã xác nhận. Hồ sơ chính thức tải từ máy chủ vào phiên hiện tại. Bản nháp mới được đặt theo tài khoản, origin và đích API.

Mã Apps Script nhúng chính sách dùng chung. Sau khi thay đổi chính sách TypeScript, chạy `node scripts/sync-apps-script-quality.mjs` rồi kiểm tra bằng `npm run test:quality-backend`. Apps Script kiểm tra tài khoản đích từ sheet người dùng. Mã chuyên đề legacy là tham chiếu đến kho nội dung riêng. Việc xác minh liên kết tham chiếu với kho đang triển khai cần cấu hình của môi trường kiểm thử.

Ứng dụng Express cần cột `imported` từ `schema.sql`. Áp dụng thay đổi schema trong môi trường kiểm thử độc lập. Với Apps Script, thử mã nguồn trên bản sao Web App và spreadsheet. Kết quả kiểm thử cục bộ không xác nhận phiên bản đang chạy trên Deploy Preview.
