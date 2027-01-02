# Kho tài liệu CDS — ma trận nghiệm thu

Phạm vi PR #4/Preview TEST, không merge/Production.

| Hạng mục | Local | Live cần |
|---|---|---|
| Tải Word/PDF/PPTX kiểm tra AI ngay | Đã triển khai | 3 định dạng Preview TEST |
| Đạt/Đọc một phần/Cần OCR/Không đọc được | Đã triển khai | File đạt/ngắn/scan/hỏng |
| Chỉ mục checksum + extractor | Blobs + sheet | Instance lạnh hit |
| Admin xem text/kiểm tra/lập chỉ mục lại | Đã triển khai | Admin TEST |
| Chặn phát hành chưa đạt/thay file | UI + backend | Thử phát hành |
| Rà soát toàn kho | Bài giảng có file + catalog legacy, lô 5, deadline từng file, lô lỗi thử lại từng file, khóa nút khi đang tải kho | Kho thật TEST 10/10 |
| RBAC/file riêng tư/workflow | Manager-only API | Người học bị chặn |

Chưa DONE đến khi upload PR #4, deploy backend TEST và live verify.

| Trạng thái sau reload | localStorage theo user + document-status từ Blobs/sheet index | Reload Preview |
| Reset form Thêm bài giảng | Xóa trạng thái/text/file cũ khi tạo/đóng/lưu/chọn file mới | Admin TEST |
| Tỷ lệ nhất quán | Tỷ lệ nội dung dùng được; ngắn/mojibake không hiện 100% khi Không đọc được/Cần OCR | File ngắn/hỏng |
| Header trạng thái | Đạt/Đọc một phần/Cần OCR/Không đọc được/Chưa kiểm tra cộng đủ tổng kho | Reload Preview |

## Kho tri thức CDS chung (2027-01-02)

| Hạng mục | Local | Live cần |
|---|---|---|
| Một kho chung legacy + bài giảng Word/PDF/PPTX | Danh sách chung, nguồn/phiên bản/hiệu lực/đơn vị/đối tượng/trạng thái AI/số đoạn/ký tự | Admin Preview |
| Giáo viên tải file đơn giản | File trước, tự điền tiêu đề/nguồn/phiên bản/giảng dạy/đơn vị, tự kiểm tra+lập chỉ mục, thông tin bổ sung thu gọn, trạng thái 1 dòng | Upload DOCX/PDF/PPTX TEST |
| Chia đoạn chương/mục/trang/slide | chunk 700–1000 ký tự, heading/page/slide, checksum+extractor, Blobs+sheet 20 cột append-only | Rà soát toàn kho, reload |
| AI tiết kiệm token | Chỉ 3–5 đoạn liên quan (Tóm tắt/Ôn tập: đoạn bao phủ), diagnostics chunk/tokenEstimate; câu chung không truy xuất/citation | Hỏi tài liệu + câu chung Preview |
| Citation | Đúng tài liệu, kèm mục/slide; trang PDF chỉ khi text có marker trang (extractor PDF hiện nối trang bằng newline) | Đối chiếu nguồn |
| Chặn scan/font lỗi | Cần OCR/Không đọc được không tạo đoạn, chặn phát hành AI | File scan TEST |
| Nguồn tham khảo không trùng | Gộp đoạn theo documentId/fileId ở máy chủ + dịch vụ AI + bong bóng chat; [S#] theo tài liệu đã gộp | Ôn tập/Tóm tắt Dân tộc tôn giáo: 1 dòng nguồn |
| Nháp form giáo viên qua reload | localStorage theo user, whitelist trường, TTL 7 ngày, tự khôi phục/mở form, xóa khi lưu/đóng chủ động; file chưa tải phải chọn lại và được nhắc rõ | Nhập form → reload → còn nội dung; lưu/đóng → không khôi phục |

## Admin upload Thư viện một chạm (2027-01-02)

| Hạng mục | Local | Live cần |
|---|---|---|
| Kéo thả/chọn nhiều Word/PDF/PPTX | Dropzone + input multiple, tối đa 20 file/lượt, tiến độ/trạng thái/thử lại từng file | Admin kéo thả và chọn nhiều file Preview |
| Không bắt nhập form | Tên/Nguồn/Phạm vi/Phiên bản không required, không dấu sao; để trống vẫn upload/lưu, giao diện gợi ý và máy chủ tự điền từ tên file/đơn vị/Bản 1; thông tin mặc định thu gọn, sửa sau khi cần | Mở Thông tin mặc định, xóa trống rồi tải file Preview |
| Tự xử lý | Upload riêng tư → kiểm tra AI → chia đoạn/lập chỉ mục → lưu bản nháp chờ duyệt; lỗi từng file không mất file khác | File đạt + file lỗi/scan |
| Kho chung | Tài liệu thư viện cùng danh sách Kho tri thức với bài giảng file/tài liệu gốc, có số đoạn/ký tự/trạng thái AI | Rà soát toàn kho + reload |
| RBAC/duyệt/phát hành | Manager upload; người học chỉ mở file thư viện đã phát hành cùng đơn vị; chưa đạt AI/thay file bị chặn phát hành UI+backend | Người học/Admin TEST |

## Dọn tối giản sau live 26408e0 (2027-01-02)

| Hạng mục | Local | Live cần |
|---|---|---|
| Báo cáo theo loại | Chỉ hiện phần đang chọn; KPI trùng bảng bị bỏ (metrics gốc/CSV giữ nguyên); mỗi loại chỉ tải nguồn cần, cache theo loại+kỳ, phân trang song song. Tổng hợp lần đầu vẫn tải đủ 6 nguồn | Đo lại thời gian từng loại + Tổng hợp Preview |
| Thư viện một danh sách | Tài liệu có file + bản ghi chưa file hợp nhất theo fileId; một tìm/lọc/phân trang; bỏ heading Kho riêng; giữ upload/duyệt/phát hành/trạng thái AI | Admin Preview |
| Menu AI ⋮ | Chỉ hiện khi có lịch sử trò chuyện (mục duy nhất: xóa lịch sử); chưa có tin nhắn không còn menu trống | Hỏi AI Preview |
| Lọc câu hỏi Đã duyệt | Gồm approved + published, nhãn "Đã duyệt (gồm đã công bố)"; nháp/ngừng sử dụng không lọt; backend TEST/vận hành mirror | Deploy backend TEST rồi lọc Preview |

## Chỉnh sửa tài liệu Thư viện tối giản (2027-01-02)

| Hạng mục | Local | Live cần |
|---|---|---|
| Form chỉnh sửa | Chỉ tên tài liệu + trạng thái/file + Lưu thay đổi/Đóng biểu mẫu; không hiện Nguồn/Phạm vi/Phiên bản/Nội dung/Đường dẫn | Admin bấm Chỉnh sửa tài liệu Preview |
| Metadata giữ ngầm | Payload cũ được hợp nhất khi lưu, chỉ title thay đổi; nguồn/phạm vi/phiên bản/nội dung/đường dẫn/file/AI index không mất | Đổi tên → lưu → reload, duyệt/phát hành vẫn đúng |
| Tên trống | Bị chặn với thông báo “Nhập tên tài liệu.” | Xóa tên rồi lưu Preview |
