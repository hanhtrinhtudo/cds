# CDS Phase 07 — Nghiệm thu tổng thể và kịch bản trình diễn 25/12/2026

## Phạm vi nghiệm thu test (12/12)
1. Đầy đủ/nhất quán Phase 01–06: tài khoản → giao nhiệm vụ → học → kiểm tra → ôn tập → thành tích → học tập trung → báo cáo.
2. Phân quyền: người học chỉ dữ liệu của mình; cán bộ chỉ phạm vi quản lý; tự xác nhận/tự điểm danh bị chặn.
3. Toàn vẹn: backend là nguồn chính thức; chống trùng, version conflict, không ghi đè kết quả đã chấm/công bố.
4. Bảo mật: mật khẩu khởi tạo dùng chung chỉ là trạng thái chờ bàn giao, bắt buộc đổi lần đầu; không lộ credential trong API.
5. Hiệu năng/dữ liệu lớn: đọc phân trang vượt cap 17, kiểm chứng 2.501 bản ghi ở test Phase 07 và báo cáo tổng hợp trên toàn bộ phạm vi.
6. Liên tục/phục hồi: integration kiểm tra dữ liệu chính thức còn sau restart Express; Apps Script test cách ly.
7. Giao diện/trải nghiệm: menu chính có Chất lượng, Thi đua, Học tập trung; desktop/mobile dùng cùng luồng nghiệp vụ.
8. Tương thích triển khai: Express/PostgreSQL và Apps Script test cùng quy tắc nghiệp vụ; Deploy Preview không nối Production.
9. Báo cáo: tử/mẫu số, phân trang, theo thời gian/đơn vị/thôn/đối tượng; published chỉ `announced`.
10. Trình diễn: luồng dưới đây chạy trên Preview/backend test, không dùng dữ liệu thật.
11. Tài liệu bàn giao: file này, schema/API trong repo, Apps Script test trong `docs/apps-script/`.
12. Giới hạn Production: chưa merge/release, chưa migration Production, chưa đo hiệu quả giáo dục thực tế trước/sau, chưa nghiệm thu tải Production/>1.000 người dùng đồng thời.

## Bảo lưu Phase 06 đã xử lý
Hoàn thành học tập trung chỉ khi: có mặt + bài thu hoạch gắn `sessionId/assignmentId` của chính buổi học + ôn tập backend chấm đạt ≥6/10 gắn cùng buổi học. Bằng chứng của nhiệm vụ khác hoặc không gắn ID không được tính. Quy tắc Phase 02 không đổi.

## Kịch bản trình diễn ngắn (5–7 phút)
1. Mở Deploy Preview, đăng nhập quản trị synthetic; chỉ rõ đây là môi trường test cách ly.
2. Quản trị → Quản lý lực lượng: giao nhiệm vụ bắt buộc, mở báo cáo tử/mẫu số.
3. Người học: mở nhiệm vụ, cho thấy mở bài/progress 100 chưa hoàn thành; nộp bài thu hoạch + ôn tập đạt yêu cầu.
4. Kiểm tra chính thức: đề draft → phê duyệt → công bố → làm bài → backend chấm/phân loại.
5. Ôn tập củng cố: xem câu sai/giải thích, giao nhiệm vụ, đánh giá lại và so sánh trước/sau.
6. Thi đua: đề xuất từ căn cứ backend, xác nhận, công bố; chỉ `announced` xuất hiện công khai.
7. Học tập trung: tạo buổi → phê duyệt → công bố → đăng ký → điểm danh; nhấn mạnh bằng chứng phải gắn chính buổi học.
8. Kết luận giới hạn: chưa release Production, hiệu quả cần đo thực tế trước/sau.
