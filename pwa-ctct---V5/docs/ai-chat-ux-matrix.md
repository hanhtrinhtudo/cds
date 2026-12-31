# CDS — AI CHAT UX OPTIMIZATION: ma trận 15 tiêu chí

Baseline PR #4 docs `9d2294c`, code `d936ca2`. Không đổi AI Service/backend/nghiệp vụ/RBAC/bảo mật. Chưa merge/Production.

| # | Tiêu chí | Local | Bằng chứng / còn thiếu |
|---|---|---|---|
| 1 | AI trực tiếp nav Người học | PASS | Desktop + mobile `Hỏi AI`; đường cũ Học tập/Ôn tập/câu sai/tài liệu giữ nguyên |
| 2 | Gửi không cần chọn tài liệu | PASS | Composer luôn hiện; tài liệu trong bottom sheet, nhãn không bắt buộc |
| 3 | Không nhiều lớp tiêu đề/gợi ý | PASS | Header một lớp 56px; gợi ý/tài liệu vào dấu cộng |
| 4 | Hội thoại ≥75% chiều cao, bàn phím đóng | UNVERIFIED LIVE | Layout flex + ẩn nav chính; cần đo Preview TEST |
| 5 | Bàn phím mở, ô nhập dùng được | UNVERIFIED LIVE | `visualViewport`, `100dvh`, safe-area; cần thiết bị/bàn phím thật |
| 6 | Tin dài mobile dễ đọc | PASS local | AI 100%/96%, user phải, markdown/list/heading/bold, break-words |
| 7 | Không tràn/che nút gửi | PASS local | Responsive test + flex min-w-0; cần ảnh live |
| 8 | 320/375/390/768/1024/1280/1440/1920 | PASS local | Responsive suite gồm các bề rộng yêu cầu |
| 9 | Gửi/tiếp nối/tài liệu/câu sai/tóm tắt/ôn tập | UNVERIFIED LIVE | Logic/preset giữ nguyên; cần phiên AI TEST thật |
| 10 | Mất mạng/API lỗi/retry/chống trùng/tin dài | PASS local | Giữ tin, retry dùng lại tin, loading khóa gửi, draft session |
| 11 | Chặn kỳ kiểm tra chính thức | PASS local | `activeOfficialExam` giữ nguyên; cần live nếu có kỳ TEST |
| 12 | Nguồn/cảnh báo chính xác | PASS | Nguồn details thu gọn; cảnh báo mật/dữ liệu nhạy cảm dưới composer |
| 13 | Regression AI/WP04/WP05/WP06 | PASS | AI 22/22, Golden 166, WP04 PASS, WP05 440, WP06 PASS |
| 14 | Lint/build/Actions | PARTIAL | Lint/build PASS; Actions chờ upload |
| 15 | Ảnh trước/sau + phiên AI TEST | UNVERIFIED | Cần browser Preview sau upload |

Kết luận: **READY FOR PREVIEW UPLOAD / LIVE VERIFICATION**, chưa DONE.
