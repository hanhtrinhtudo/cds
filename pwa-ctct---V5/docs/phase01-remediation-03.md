# CDS Phase 01 — Remediation 03

## R03-01 Môi trường và cách ly
Repository/PR/Preview đúng CDS. `netlify.toml` đánh dấu Deploy Preview
`VITE_BACKEND_ISOLATION=unverified` vì giá trị env Netlify ngoài repo chưa
được xác minh; không công khai env/token. Frontend legacy mode dùng Apps
Script qua `VITE_LEGACY_AUTH_API_URL`; ngoài legacy dùng Express/Netlify
Functions + Supabase. Chưa chứng minh Preview trỏ dữ liệu kiểm thử riêng nên
không test ghi lên Preview/Production. BLOCKED cần quyền đọc cấu hình context
Deploy Preview trên Netlify, Web App/bảng Apps Script kiểm thử riêng và
Supabase kiểm thử riêng (hoặc xác nhận không lộ bí mật các đích đó khác
Production). Kiểm thử ghi chạy cục bộ bằng store cách ly và dữ liệu giả lập.

## R03-02 Backend thực tế
Apps Script là backend vận hành legacy: auth, tài khoản, dân quân, persistence,
analytics, báo cáo/giao học tập và nay hồ sơ Chất lượng. Express/Supabase là
đường dài hạn cùng hợp đồng API, không chạy song song làm SSOT. Guard
mustChangePassword, rate limit, thu hồi phiên/token, phân quyền/scope và admin
không dùng mật khẩu chung được giữ nguyên. Rủi ro kích hoạt hộ bằng mật khẩu
chung còn lại; giảm thiểu bằng bắt buộc đổi, chặn nghiệp vụ, rate limit, audit.
Không tự đổi nghiệp vụ đã phê duyệt.

## R03-03 SSOT
| Nghiệp vụ | SSOT | Lưu trữ | Đồng bộ |
|---|---|---|---|
| Tài khoản | Apps Script legacy | Bảng người dùng/phiên | Action trực tiếp |
| Học liệu | Legacy CDS API/nội dung hiện có | Kho nội dung legacy | Theo nguồn |
| Nhiệm vụ | Apps Script assignments | MilitiaAssignments | Action trực tiếp |
| Tiến độ | Apps Script persistence | learning_progress | Queue/idempotency |
| Ngân hàng câu hỏi | Legacy CDS API/nội dung hiện có | Kho nội dung legacy | Theo nguồn |
| Kết quả kiểm tra | Apps Script persistence/analytics | quiz_attempts/review_history/learning_events | Queue |
| Hồ sơ học tập | Persistence + education_quality_records | Bảng Apps Script | API backend |
| Bồi dưỡng | education_quality_records | Sheet/bảng backend | API, version |
| Thành tích | education_quality_records | Sheet/bảng backend | API, version |
| Báo cáo | Tính từ SSOT | Không lưu bản sao | Dữ liệu nguồn |

## R03-04 Hồ sơ Chất lượng backend
Sheet/bảng `education_quality_records`: id, record_type, learner_id, unit,
village_id, militia_category, created_by, assigned_to, status, payload_json,
version, migration_batch_id, created_at, updated_at, deleted_at.
API Express: GET/POST/PATCH `/api/education-quality/records`, POST migrate,
POST rollback. Apps Script: `quality_records_list`, `quality_record_upsert`,
`quality_records_migrate`, `quality_records_rollback`.
Backend suy danh tính từ phiên, allowlist trường, kiểm tra trạng thái/điểm,
phân quyền theo vai trò/đơn vị/scope, idempotency theo id+nội dung, xung đột
theo version. Frontend tải từ backend; localStorage chỉ cache/draft queue,
không báo lưu thành công khi backend chưa xác nhận.
Migration dữ liệu cũ chỉ khi người dùng xác nhận rõ ràng, giữ bản local,
idempotent theo id, báo lỗi từng dòng. Rollback soft-delete theo
migration_batch_id, không xóa bản local. Schema Supabase trong `schema.sql`
chỉ áp dụng môi trường kiểm thử cách ly trước; không migration Production.
