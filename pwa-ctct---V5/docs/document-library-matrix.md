# Kho tài liệu CDS — ma trận nghiệm thu

Phạm vi PR #4/Preview TEST, không merge/Production.

| Hạng mục | Local | Live cần |
|---|---|---|
| Tải Word/PDF/PPTX kiểm tra AI ngay | Đã triển khai | 3 định dạng Preview TEST |
| Đạt/Đọc một phần/Cần OCR/Không đọc được | Đã triển khai | File đạt/ngắn/scan/hỏng |
| Chỉ mục checksum + extractor | Blobs + sheet | Instance lạnh hit |
| Admin xem text/kiểm tra/lập chỉ mục lại | Đã triển khai | Admin TEST |
| Chặn phát hành chưa đạt/thay file | UI + backend | Thử phát hành |
| Rà soát catalog legacy | Lô 5, song song giới hạn, deadline từng file, tiếp tục khi một lô lỗi | Catalog thật TEST 10 tài liệu |
| RBAC/file riêng tư/workflow | Manager-only API | Người học bị chặn |

Chưa DONE đến khi upload PR #4, deploy backend TEST và live verify.

| Trạng thái sau reload | localStorage theo user + document-status từ Blobs/sheet index | Reload Preview |
| Reset form Thêm bài giảng | Xóa trạng thái/text/file cũ khi tạo/đóng/lưu/chọn file mới | Admin TEST |
| Tỷ lệ nhất quán | Tỷ lệ nội dung dùng được; ngắn/mojibake không hiện 100% khi Không đọc được/Cần OCR | File ngắn/hỏng |
