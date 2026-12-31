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

## Khắc phục live HEAD fda386d (2026-12-31)

- Sync notice trong AI focus: pill nổi gọn, không chiếm layout hội thoại/composer, không tự mở khi signature/tab đổi; chỉ mở khi người dùng bấm Xem, panel tối đa 40dvh. Hội thoại giữ flex còn lại, mục tiêu ≥75% trạng thái thường cần đo lại live.
- Escape đóng header menu/tools/context và trả focus; tools tự focus nút đóng khi mở.
- Chọn tài liệu: xóa exactArg cũ, hiện “Đã chọn” + “Dùng tài liệu này”; request ưu tiên selectedTopic cho lesson/topic/version/source. Preset tài liệu không gửi generic khi chưa chọn nguồn.
- Nguyên nhân thiếu học liệu: preset generic “bài/chuyên đề đang chọn” từng gửi khi chưa chọn, đồng thời exactArg/recentPractice có thể thắng tài liệu vừa chọn làm lệch chủ đề. Không giả nguồn.
- Prompt Golden chuẩn live: chọn tài liệu **TEST WP04 Golden bài học kiểm chứng AI**, bấm **Dùng tài liệu này**, hỏi: “Theo bài học, bước đối chiếu sổ giao ca yêu cầu ghi rõ những thông tin nào?” Kỳ vọng nguồn Golden `golden-v1`, nội dung người bàn giao/người nhận/thời điểm chuyển ca. Preset Tóm tắt/Ôn tập chỉ bấm sau khi đã chọn tài liệu này.
- Local: ai-chat-ux 28/28, AI PASS, WP04 PASS (Golden 166), WP05 440, WP06 PASS, lint/build PASS. Chờ upload + live verify, chưa DONE.

## Khắc phục Golden refusal HEAD fb7b3e3 (2026-12-31)

- Nguyên nhân gốc: `publishedRecordToTopic` đặt `LearningTopic.id=record.id` (lessonId) và làm mất `payload.topicId`; AITutor gửi lessonId làm `exact.topicId`. Backend/retrieval khóa nguồn theo `payload.topicId` riêng (`topic_wp04_golden_<runId>`), nên exact scope loại Golden và trả `NO_APPROVED_SOURCE`/insufficient. Golden verifier PASS vì seed và gửi đúng `topicId`, `versionLabel=golden-v1`, `source=TEST WP04 Golden fixture`, title chuẩn; dữ liệu TEST không thiếu.
- Sửa: `LearningTopic.topicId` bảo toàn `payload.topicId`, đồng thời bảo toàn `source/versionLabel`; AITutor gửi `selectedTopic.topicId` cho exact/currentMaterial và khớp active context theo topicId. Không đổi backend, citation guard, RBAC hay giả nguồn.
- Regression: record `lesson_wp04_golden_run` + payload `topic_wp04_golden_run`: scope lessonId cho 0 nguồn, scope payload topicId cho 1 nguồn Golden. ai-chat-ux 32/32, AI PASS, Golden 166, WP04 PASS, WP05 440, WP06 integration 28/28, lint/build PASS.
- Cần upload + live verify prompt Golden chuẩn trên Preview TEST; chưa DONE cho tới khi UI trả nguồn `golden-v1`.

## Khắc phục live HEAD 43e7056 (2026-12-31)

- Vào Hỏi AI trực tiếp lần đầu: AITutor tự gọi nạp `publishedLessons` khi mount và mỗi lần mở dấu cộng/menu công cụ/Đổi tài liệu; App khử trùng lượt nạp đồng thời. Picker có trạng thái đang tải (khóa select), lỗi/stale kèm Thử lại, trống thật phân biệt lỗi; không còn phụ thuộc mở Bài học trước để thấy Golden.
- AI focus mobile: bottom navigation gắn `app-bottom-nav--ai-focus`, CSS `display:none !important` dưới 1024px (thắng rule display cũ), tự khôi phục khi rời AI vì class chỉ áp khi `activeTab=aitutor`.
- Local: ai-chat-ux 36/36, AI PASS, WP04 PASS (Golden 166), WP05 440, WP06 PASS, lint/build PASS. Cần upload + live verify picker Golden lần đầu và ảnh 390 không bottom nav; chưa DONE.
