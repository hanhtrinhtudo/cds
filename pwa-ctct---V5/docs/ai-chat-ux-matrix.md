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

## Đối chiếu live HEAD 4c85827 (2026-12-31)

- HEAD `4c85827`, GitHub Actions #958 SUCCESS, Deploy Preview PR #4.
- Live TEST: vào Hỏi AI trực tiếp; picker nạp tài liệu; chọn Golden và nhận câu trả lời có nguồn Golden; hội thoại gửi/nhận hoạt động.
- Live 390px: AI focus không còn bottom navigation, sync notice dạng pill gọn không chiếm layout, Escape đóng menu/công cụ và trả focus. Live 1440px: layout desktop/hội thoại hiển thị đúng, không tràn/che composer.
- Regression local gần nhất: ai-chat-ux 36/36, AI PASS, WP04 PASS (Golden 166), WP05 440, WP06 PASS, lint/build PASS.

| # | Kết luận tại 4c85827 | Căn cứ / còn thiếu |
|---|---|---|
| 1 | PASS | Hỏi AI trực tiếp từ điều hướng Người học, live |
| 2 | PASS | Composer dùng ngay, chọn tài liệu là tùy chọn; hội thoại live |
| 3 | PASS | Header một lớp, công cụ trong dấu cộng; live 390/1440 |
| 4 | PARTIAL | Layout/sync gọn live, chưa có số đo hội thoại ≥75% chiều cao khả dụng |
| 5 | PARTIAL | Chưa kiểm chứng bàn phím ảo thật trên thiết bị |
| 6 | PASS | Bong bóng AI rộng, markdown/break-words local; hội thoại live 390 đọc được |
| 7 | PASS | Live 390/1440 không tràn ngang, không che nút gửi/composer |
| 8 | PASS | Local đủ 320/375/390/768/1024/1280/1440/1920; live xác nhận 390/1440 |
| 9 | PARTIAL | Live gửi/nhận, picker và Golden; chưa đủ live câu sai/tóm tắt/ôn tập/câu tiếp nối trong cùng đợt |
| 10 | PARTIAL | Local giữ tin/retry/chống trùng/draft; chưa lỗi mạng/API-retry live |
| 11 | PARTIAL | Guard kỳ kiểm tra chính thức giữ nguyên local; chưa chặn live trong kỳ TEST |
| 12 | PASS | Nguồn Golden hiển thị live; cảnh báo dữ liệu nhạy cảm giữ nguyên |
| 13 | PASS | AI/WP04/WP05/WP06 regression local PASS; Golden live có nguồn |
| 14 | PASS | Lint/build local PASS; Actions #958 SUCCESS tại HEAD 4c85827 |
| 15 | PARTIAL | Có ảnh/bằng chứng sau 390/1440 và phiên AI TEST; thiếu ảnh trước để đối chiếu trước/sau |

**Tổng: 9 PASS, 6 PARTIAL (4, 5, 9, 10, 11, 15). Chưa DONE.**

## Khắc phục live HEAD 4c85827 — preset UNGROUNDED + sync pill (2026-12-31)

- Nguyên nhân preset: Tóm tắt yêu cầu “3 ý + áp dụng địa phương”, Ôn tập yêu cầu “tạo câu hỏi”, Giải thích câu sai trộn câu sai lượt luyện khác chủ đề; các yêu cầu diễn giải/tạo nội dung xung đột extractive guard chỉ công bố câu nguyên văn có `[S#]`, nên model trả paraphrase bị `UNGROUNDED` dù hỏi tay đúng Golden grounded. Summary/review còn gửi `exactArg.wrongAnswers`, làm truy xuất ưu tiên câu sai cũ thay tài liệu đã chọn.
- Sửa frontend: preset dùng exact selected title + version + source, chỉ bám học liệu đã duyệt và căn cứ nguyên văn; bỏ áp dụng địa phương/tạo câu hỏi. Giải thích câu sai chỉ dùng câu sai khớp tài liệu/ngữ cảnh chính xác; nếu Golden không có câu sai khớp thì nêu nội dung cốt lõi của đúng Golden. Summary/review không gửi wrongAnswers/questionText cũ. Retry giữ nguyên preset task.
- Sửa guard/backend prompt: `canonicalAIQuestion` chuẩn hóa summary/review/concept/scenario/explain_wrong theo exact lesson/topic/version/source; retrieval/relevance chỉ dùng wrongAnswers cho `explain_wrong`; prompt yêu cầu chọn một câu nguyên văn, không diễn giải/tạo câu hỏi/ví dụ ngoài nguồn. Không giả nguồn, không nới citation guard/RBAC.
- Sync pill: bỏ `position:absolute` phủ hội thoại; đưa pill + panel mở rộng vào flow phía trên workspace, panel tối đa `30dvh` cuộn nội bộ. Ở 390px/chiều cao thấp, pill chiếm chiều cao riêng nên không che text hội thoại/composer; hội thoại co trong flex còn lại.
- Local: ai-chat-ux 51/51 (summary/review/explain_wrong exact Golden title/version/source, retrieval 1 nguồn, prompt aligned, grounded citation `golden-v1`), AI PASS, Golden 166, WP04 PASS, WP05 440 + responsive, WP06 PASS, lint/build PASS.
- Cần upload + live verify lại 3 preset với Golden và sync pill 390/chiều cao thấp; chưa DONE.

## Tra cứu chung ngoài tài liệu — chốt Product Owner 2026-12-31

- Chưa DONE trước sửa này: AI chỉ grounded theo học liệu đã duyệt nên câu ngoài tài liệu bị từ chối `NO_APPROVED_SOURCE`/`UNGROUNDED`, chưa đáp ứng nhu cầu tra cứu ngôn ngữ tự nhiên.
- Hai chế độ: (1) câu gắn tài liệu/chuyên đề/preset (`summary/review/concept/scenario/explain_wrong`, hoặc hỏi rõ theo tài liệu/bài học/học liệu đã duyệt) dùng nguồn đã duyệt + citation nguyên văn như cũ, thiếu nguồn thì báo thiếu, không rơi xuống kiến thức chung; (2) câu tra cứu chung ngoài tài liệu — kể cả khi đang chọn tài liệu khác chủ đề và grounded không bám được nguồn — trả lời kiến thức chung với nhãn đầu/cuối “không phải học liệu đã duyệt hay nguồn chính thức”, `answerMode=general`, `sources=[]`, gỡ citation `[S#]`/dòng nguồn giả, cảnh báo đối chiếu văn bản/nguồn chính thức khi áp dụng quy định/chính sách/số liệu.
- Giữ nguyên: xác minh phiên/RBAC trước mọi lượt, chặn kỳ kiểm tra chính thức (kể cả tra cứu chung), từ chối nội dung mật/thông tin đăng nhập/dữ liệu người khác/gian lận, redact PII trong prompt. Lỗi tải học liệu chỉ chặn câu gắn tài liệu; tra cứu chung vẫn chạy sau xác minh phiên.
- Test local: ai-chat-ux 57/57 (phân loại general/document-bound, nhãn + gỡ citation giả, exam guard), test:ai handler giả lập (Golden grounded `golden-v1`; “Thủ đô của Pháp là gì?” general Paris không citation; đang chọn Golden hỏi ngoài tài liệu vẫn general; kỳ kiểm tra chặn), WP04 PASS (Golden 166), WP05 440, WP06 PASS, lint/build PASS.
- Cần upload PR #4 + live verify câu ngoài tài liệu, câu Golden và preset; các PARTIAL cũ (4 đo ≥75%, 5 bàn phím thật, 10 lỗi-retry live, 11 chặn kỳ kiểm tra live, 15 ảnh trước) vẫn giữ, chưa DONE.

## Khắc phục live HEAD 7c54c4f — general + Golden vẫn refusal (2026-12-31)

- Nguyên nhân gốc không phải Netlify bundle/cache: compare GitHub `4cb2eb2...7c54c4f` có đủ `netlify/functions/api.ts`, `src/utils/aiGuard.ts`, `AITutor.tsx`; preview wrapper dynamic-import handler và esbuild bundle preview chứa general/taskOrigin. Lỗi nằm ở payload UI thật: `buildRequest` luôn suy `task=summary/review/concept` từ mode cho câu tự do, nên `isDocumentBoundAIQuestion` xếp mọi câu (kể cả “Thủ đô của Pháp là gì?”) vào document-bound; test local trước đó gửi payload lý tưởng không task nên PASS giả. Câu Golden tự do cũng bị canonical hóa thành concept thay vì giữ nguyên câu hỏi sổ giao ca.
- Sửa UI: chỉ preset truyền task rõ (`taskOrigin=preset`) hoặc explain_wrong từ ngữ cảnh câu sai (`taskOrigin=context`) mới gửi task; câu tự do không task. Sửa handler phòng thủ cache UI cũ: bỏ task suy diễn không có taskOrigin preset/context trước phân loại/retrieval, nên bundle UI cũ vẫn tra cứu chung được sau khi function mới deploy.
- Sửa guard: canonical chỉ cho preset/context explain_wrong; retrieval câu tự do chỉ dùng chính câu hỏi (không chèn tiêu đề tài liệu đang chọn), relevance câu tự do theo câu hỏi nên Golden không còn “liên quan” với câu ngoài tài liệu; câu Golden tự do giữ nguyên prompt và vẫn grounded theo exact topic/version/source. Không giả nguồn; exam/RBAC/sensitive giữ nguyên.
- Test mô phỏng payload live cũ: handler nhận task summary/concept không taskOrigin + đang chọn Golden → general Paris `answerMode=general`, sources rỗng, không citation; Golden task concept không origin → grounded `golden-v1`. ai-chat-ux 62/62, test:ai PASS, WP04 PASS (Golden 166), WP05 440, WP06 integration 28/28, lint/build PASS, preview-function bundle chứa general/taskOrigin.
- File cần upload PR #4: `src/components/AITutor.tsx`, `src/utils/aiGuard.ts`, `netlify/functions/api.ts`, `scripts/ai-chat-ux.test.mts`, `scripts/ai-openai.test.mts`, `docs/ai-chat-ux-matrix.md`. Chưa DONE cho tới live verify general + Golden + preset tại HEAD mới.

## AI CHAT UX FINAL CLOSURE — local sau HEAD 5eb1ded (2026-12-31)

- Hội thoại ≥75%: sync collapsed chuyển vào header AI 56px (nút biểu tượng + nhãn gọn, panel chi tiết overlay khi bấm Xem); ngữ cảnh tài liệu chuyển vào dòng phụ header, chi tiết/Đổi/Bỏ chọn trong popover; bỏ chip riêng trên composer. Disclaimer bảo mật một dòng 11px/16px. Ngân sách ngoài hội thoại khi composer một dòng, menu đóng: header 56 + composer 72 = 128px; hội thoại đạt 77,5% tại 568px, 80,8% tại 667px, 84,8% tại 844px (chưa tính safe-area). Cần đo DOM/pixel live trên HEAD cuối với sync collapsed + đã chọn tài liệu.
- Cảnh báo trùng: general chỉ nhãn “Tra cứu chung · Không phải nguồn chính thức” một lần, UI lọc warning general trùng; grounded chỉ nhãn “Học liệu đã duyệt · <version>” + citation, nguồn/phiên bản chi tiết ở Nguồn tham khảo; bỏ footer “Lưu ý” lặp mỗi answer. Cảnh báo mật/đối chiếu văn bản chính thức giữ cố định một dòng dưới composer.
- Tóm tắt/Ôn tập: preset trích xuất xác định từ nguồn đã duyệt, không qua diễn giải model, không nới guard. Tóm tắt = tối đa 3 câu trung tâm nguyên văn; Ôn tập = tối đa 3 câu tự kiểm tra (ưu tiên câu khác tóm tắt) kèm đáp án đối chiếu nguyên văn + citation. Hai answer khác nhau cả khi nguồn chỉ một câu (khác khung/mục đích).
- Local PASS: ai-chat-ux 75/75, test:ai handler (general/Golden/preset/exam/backend-down), WP-01, WP-02, WP-03 batch1–4, WP-04 (Golden 166), WP-05 440 + responsive, WP-06 toàn suite, lint, build.
- Chưa DONE: cần upload HEAD mới, CI SUCCESS, live Preview đúng HEAD cho free/follow-up/Golden/summary/review/explain-wrong; network/API error + draft/retry/dedupe; điện thoại thật mở bàn phím; chặn AI trong kỳ kiểm tra chính thức TEST; đo hội thoại ≥75% live; ảnh trước/sau. Không chuyển PARTIAL thành PASS từ mã nguồn/local.

| # | Trạng thái chờ live HEAD cuối | Còn thiếu |
|---|---|---|
| 4 | PARTIAL | Đo live ≥75% với sync collapsed + selected doc |
| 5 | PARTIAL | Bàn phím thật trên điện thoại |
| 9 | PARTIAL | Live đủ free/follow/Golden/summary/review/wrong tại HEAD cuối |
| 10 | PARTIAL | Live network/API error, draft, retry, dedupe |
| 11 | PARTIAL | Live chặn kỳ kiểm tra chính thức TEST |
| 15 | PARTIAL | Ảnh trước/sau desktop/mobile tại HEAD cuối |

## Khắc phục live HEAD 9df922f — header + đánh số Ôn tập (2026-12-31)

- Header “AI Chính trị viên” bị cắt đỉnh chữ: nguyên nhân header cố định `h-14`, tiêu đề `leading-tight` + `truncate` (overflow ẩn) không đủ khoảng cho dấu tiếng Việt; AppPage AI không có top safe-area inset. Sửa header `min-h-14` + `padding-top: max(4px, env(safe-area-inset-top))`, padding-bottom 4px; tiêu đề `py-0.5 leading-[1.45]`, dòng phụ `leading-4`. Header vẫn tối thiểu 56px, chỉ cao hơn khi safe-area thiết bị yêu cầu.
- Ôn tập đánh số lặp 1: dòng “Đáp án đối chiếu” bị parser tách thành đoạn văn giữa hai mục, nên mỗi mục tạo `<ol>` riêng và trình duyệt đánh lại từ 1. Sửa parser giữ dòng tiếp nối thụt lề/“Đáp án đối chiếu” trong cùng `<li>`; render `whitespace-pre-line`, một `<ol>` duy nhất đánh số 1–2–3.
- Local PASS: ai-chat-ux 79/79, WP05 440 + responsive, lint, build. Chưa DONE; cần upload + live verify header/Ôn tập tại HEAD mới cùng các PARTIAL còn lại.

## Ảnh nghiệm thu "xin chào" + tối ưu tốc độ sau HEAD f2af3d6 (2026-12-31)

- Nhận xét ảnh: giao diện dùng được nhưng chưa nên nghiệm thu DONE. Lỗi rõ nhất là chào hỏi bị gắn nhãn "Tra cứu chung · Không phải nguồn chính thức" (thừa, gây cảm giác máy móc); khoảng trống lớn là hệ quả hội thoại ngắn trong khung toàn chiều cao (không phải lỗi tràn), nhưng disclaimer dài/truncate và đường trả lời chậm làm trải nghiệm chưa đạt.
- Nguyên nhân chậm: mọi câu hỏi đều chờ song song `ai_verified_context` + `quality_records_list` (Apps Script, toàn bộ lesson/library/scenario/plan) rồi mới gọi model; câu tra cứu chung khi có nguồn liên quan có thể gọi model grounded rồi gọi tiếp general; prompt grounded tối đa 4 nguồn × 4.000 ký tự; `max_output_tokens=2048` cho cả câu trích một câu; payload UI gửi mô tả/mục tiêu/tags + 6 tin hội thoại đầy đủ dù server không dùng phần lớn.
- Khắc phục: (1) small-talk thuần chào/cảm ơn/tạm biệt trả lời xác định sau xác minh phiên + kỳ kiểm tra, không tải học liệu, không gọi model, không nhãn tra cứu; (2) tra cứu chung không chọn tài liệu bỏ qua `quality_records_list`; (3) cache records 30 giây theo backend + hash token trong instance ấm (không cache xác minh phiên/kỳ kiểm tra); (4) grounded khớp rõ nguồn trả trích nguyên văn xác định qua guard, không gọi model; (5) prompt grounded tối đa 3 nguồn, excerpt liên quan ≤1.400 ký tự/nguồn; (6) `maxOutputTokens` grounded 240, general FAST 800/khác 1.200 thay 2.048; (7) payload UI gọn (định danh/phiên bản/nguồn + 4 tin × 500 ký tự), hội thoại gần nhất đưa vào prompt general để câu tiếp nối đúng ngữ cảnh; (8) disclaimer rút ngắn, bỏ truncate; (9) response thêm `timingsMs {verified, records, model, total}` để đo live từng chặng. Không streaming trong đợt này: Netlify Function cổ điển + guard trích nguyên văn cần toàn văn trước khi công bố; streaming general là bước kiến trúc riêng nếu Product Owner duyệt.
- Số đo local: prompt grounded mô phỏng 4 nguồn đầy đủ ~17.418 ký tự → 3 nguồn excerpt 5.604 ký tự (−68%); test handler chứng minh small-talk/general-không-tài-liệu `recordsCalls` không tăng, Golden `modelCalls=0`, records cache lượt hai không gọi lại Apps Script, general `max_output_tokens=800`. Đây là số đo cấu trúc/mock, không phải latency Preview thật.
- Test PASS: ai-chat-ux 84/84, test:ai handler, WP04 (Golden 166), WP05 440 + responsive, WP06 toàn suite, lint, build.
- Còn thiếu để DONE: upload HEAD mới + CI/Preview exact; live đo `timingsMs` cho xin chào/general/Golden/preset, bàn phím điện thoại thật, lỗi mạng/API-retry live, chặn kỳ kiểm tra live, ảnh trước/sau. Không chuyển PARTIAL thành PASS từ local.

## Điện thoại thật — bàn phím che composer (2026-12-31, sau HEAD 6377ab4)

- Trần thử điện thoại thật nhập "xin chào": bàn phím che tay/composer, mãi mới bấm gửi được. Tiêu chí 5 vì vậy là FAIL live tại HEAD 6377ab4, không còn UNVERIFIED.
- Nguyên nhân: khung AI chỉ đặt `height` theo `visualViewport.height` trong flow của app-shell `h-dvh`, không theo `visualViewport.offsetTop` khi trình duyệt cuộn trang để lộ ô nhập; viewport meta thiếu `viewport-fit=cover` và `interactive-widget=resizes-content` nên Android giữ layout viewport không co theo bàn phím; safe-area đáy vẫn cộng dưới composer khi bàn phím mở; nút gửi chỉ rộng 44px sát mép.
- Khắc phục: meta `viewport-fit=cover, interactive-widget=resizes-content`; theo dõi `visualViewport` cả `resize` + `scroll`, ghi `--ai-visual-viewport-height/top`, `--ai-keyboard-inset`, class `ai-keyboard-open` (ngưỡng >80px), dọn sạch khi rời AI; mobile <1024px khung AI `position:fixed` khóa vào visual viewport (top = offsetTop, height = visual height) nên header trên cùng vùng nhìn thấy, hội thoại co trong flex, composer + disclaimer luôn ngay trên bàn phím; bỏ animation transform y cho tab AI để fixed không bị ancestor transform giam; khi bàn phím mở padding đáy composer cố định 6px (safe-area nằm dưới bàn phím); nút gửi 48×48 `touch-manipulation`; focus composer cuộn hội thoại xuống tin mới nhất. Desktop giữ layout tĩnh như cũ.
- Chưa PASS: cần Trần thử lại trên điện thoại thật tại HEAD mới (mở bàn phím, gõ, bấm gửi một chạm, disclaimer/header không bị che) mới chuyển tiêu chí 5 thành PASS.

## Ảnh điện thoại thật 19:31 2026-12-31 — overlay bàn tay + panel đồng bộ

- Phân biệt: vòng tròn đen có hình bàn tay/ngón tay ở góc dưới-phải, cùng thanh "Bàn giao" phía trên, là overlay của trình duyệt/Muse khi bàn giao điều khiển, không phải thành phần của app CDS và app không thể gỡ overlay đó. Tuy vậy overlay che đúng nút gửi nên vẫn ảnh hưởng thao tác nghiệm thu.
- Lỗi thuộc app trong ảnh: panel chi tiết đồng bộ đang mở phủ phần lớn chiều ngang và che hội thoại; disclaimer ở đáy bị overlay/mép màn hình che, trông như bị cắt.
- Khắc phục: panel đồng bộ AI giới hạn mobile tối đa 86vw/340px và 26dvh/220px, cuộn nội bộ; tự thu về biểu tượng cảnh báo sau 10 giây (tương tác trong panel đặt lại hẹn giờ), chạm ngoài hoặc Escape đóng ngay, cảnh báo thu gọn vẫn còn để mở lại. Disclaimer rút thành "Không nhập nội dung mật · Đối chiếu văn bản chính thức.", cho phép xuống dòng/`overflow-wrap:anywhere`, tăng đệm đáy và đệm phải. Composer mobile chừa khoảng góc dưới-phải theo safe-area, nút gửi 48×48 lùi khỏi mép để giảm bị nút nổi trình duyệt/hệ thống che.
- Chưa PASS tiêu chí 5: cần upload HEAD mới và Trần thử lại điện thoại thật ngoài overlay bàn giao (mở bàn phím, gõ, bấm gửi một chạm; panel đồng bộ tự thu; disclaimer đọc đủ). Không chuyển PARTIAL/FAIL thành PASS từ local.

## Ảnh điện thoại 20:44 + duyệt cải thiện toàn bộ 2026-12-31

- Header mobile hiện đủ “AI Chính trị viên” (không truncate; avatar ẩn dưới 380px, nút quay lại/menu/sync thu gọn). Biểu tượng đồng bộ chỉ xuất hiện khi có cảnh báo, cảnh báo nghiêm trọng dùng biểu tượng tam giác, aria/title ghi rõ “Có cảnh báo đồng bộ”.
- Nhãn general rút một dòng “Tra cứu chung · Chưa kiểm chứng”; disclaimer một dòng “Không nhập nội dung mật · Đối chiếu nguồn chính thức.”
- Câu trả lời general mặc định ngắn (ý chính 1–2 câu, tối đa 4 gạch đầu dòng, kết luận; khoảng 180 từ trừ khi yêu cầu chi tiết; token FAST 600/khác 900). Lịch sử/chính trị/pháp luật/chính sách tải học liệu đã duyệt để ưu tiên grounded trước; general không khẳng định năm sinh/ngày tháng/xuất thân/số liệu chưa chắc.
- Cuối mỗi câu trả lời AI có hàng icon gọn: sao chép (đổi dấu tích khi đã chép), thích, không thích, tạo lại, chỉnh sửa câu hỏi. Tạo lại dùng lại câu hỏi không nhân đôi tin người học; chỉnh sửa đưa câu hỏi về composer và focus. Feedback chưa có endpoint nên chỉ lưu localStorage trên thiết bị (tối đa 100 mục), không giả đã gửi máy chủ.
- Bỏ vạch dọc scrollbar của textarea composer; chữ hội thoại mobile 15px/line-height 24px, lề gọn; nút cuộn xuống nội dung mới nhất xuất hiện khi còn nội dung phía dưới; trạng thái “AI đang trả lời...” giữ nguyên.
- Kiểm thử local: ai-chat-ux 106/106, test:ai PASS, WP-04 PASS (Golden 166), WP-05 442 assertions + responsive PASS, WP-06 toàn suite PASS, lint/build PASS.
- Chưa DONE: cần upload HEAD mới, CI/Preview exact và Trần thử lại điện thoại thật (header đủ chữ, nhãn/disclaimer một dòng, actions sao chép/feedback/tạo lại/chỉnh sửa, bàn phím/nút gửi). Các PARTIAL lỗi mạng/API live, chặn kỳ kiểm tra live, ảnh trước/sau vẫn giữ nguyên, không suy PASS từ local.

## Ảnh điện thoại 22:08 HEAD 47c751b — đánh giá + khắc phục còn lại

- Đạt: header đủ “AI Chính trị viên”, nhãn general một dòng, trả lời có cấu trúc gạch đầu dòng, hàng sao chép/thích/không thích/tạo lại/chỉnh sửa dưới câu trả lời nội dung, nút gửi không bị che.
- Chưa đạt trong ảnh: disclaimer vẫn bị cắt “Đối chiếu nguồn c...” do `truncate` + đệm phải; header còn hiện “Ngữ cảnh: Dân tộc tôn giáo” cạnh câu Hoàng Hoa Thám dù câu trả lời là tra cứu chung không dùng tài liệu đó; nội dung sai “Tên thật là Đề Thám” (Đề Thám là tên gọi quen thuộc, tên thật Trương Văn Thám) và “Yên Thế (Bắc Giang)” trình bày địa danh cũ như hiện hành; greeting cũng có hàng action thừa; nút cuộn xuống 44px che chữ; font/header còn lớn trên điện thoại thật.
- Khắc phục: disclaimer rút “Không nhập nội dung mật · Đối chiếu nguồn.”, 10px, bỏ truncate/ellipsis; `answerMode` được đưa từ handler qua aiService tới UI, câu general không preset/chào hỏi tự gỡ tài liệu đang chọn khỏi header và payload lượt sau, nhãn đổi “Tài liệu đang chọn” cho đúng nghĩa; prompt general yêu cầu phân biệt tên thật/biệt danh và địa danh cũ/hiện nay, lớp format sửa khẳng định sai rõ ràng về Đề Thám/Yên Thế; greeting không hiện hàng action; nút cuộn 36px mờ; tiêu đề AI mobile 16px (CSS riêng thắng `.text-title`), chữ hội thoại 14.5px/22px.
- Kiểm thử local: ai-chat-ux 113/113, test:ai PASS, WP-04 PASS (Golden 166), WP-05 442 assertions + responsive PASS, WP-06 toàn suite PASS, lint/build PASS.
- Chưa DONE: cần upload HEAD mới, CI/Preview exact, Trần thử lại điện thoại thật cùng câu Hoàng Hoa Thám (disclaimer đủ chữ, không còn ngữ cảnh Dân tộc tôn giáo sau tra cứu chung, tên/địa danh đúng, greeting không action, nút cuộn/font/header gọn). PARTIAL lỗi mạng/API live, chặn kỳ kiểm tra live, ảnh trước/sau vẫn giữ.

## Ảnh 22:33–22:38 HEAD 7d7d6a9 + audit toàn chức năng AI (2026-12-31)

- Đạt trong ảnh: màn AI trống gọn; greeting không nhãn/action thừa; general có nhãn một dòng và gạch đầu dòng; tools sheet đủ tài liệu + 5 preset; actions sao chép/thích/không thích/tạo lại/chỉnh sửa; disclaimer đủ chữ; Home có Hỏi AI trực tiếp.
- Lỗi ảnh và nguyên nhân: (1) tài liệu “Xây dựng mối quan hệ đoàn kết…” còn hiện cạnh câu Phan Bội Châu vì chỉ gỡ ngữ cảnh sau khi general trả về; (2) “Bạn biết gì về tài liệu này” bị từ chối vì retrieval tìm theo từ chung “bạn biết gì”, không dùng tiêu đề tài liệu đã chọn, relevance cũng theo câu hỏi chung; (3) answer thiếu học liệu và hộp cảnh báo cam lặp cùng ý; (4) “Phần Bội Châu” không được sửa thành Phan Bội Châu; (5) tools sheet lặp “Đã chọn” + “Dùng tài liệu này”; (6) Home brand xuống dòng, tên/kỳ TEST tiếng Anh, bottom nav 7 mục chật.
- Khắc phục: câu tự do không nhắc tài liệu gỡ selected context ngay trước gửi và payload không gửi tài liệu cũ; câu tiếp nối grounded giữ ngữ cảnh; retrieval/relevance/canonical cho câu giới thiệu tài liệu dùng đúng tiêu đề/phiên bản/nguồn đã chọn; bỏ cảnh báo trùng; sửa tên riêng Phan Bội Châu trong prompt và answer; tools chỉ còn một nút “Dùng tài liệu này”; Home brand một dòng, nhãn synthetic/kỳ kiểm tra tiếng Việt, nav 7 mục font/icon gọn; regenerate/retry giữ snapshot đúng tài liệu của lượt hỏi; URL nguồn chỉ https.
- Regression local: ai-chat-ux 124/124; test:ai handler gồm greeting/general/follow-up/selected-doc overview/summary/review/concept/scenario/explain-wrong/exam/sensitive/backend-down; WP04 PASS Golden 166; WP05 442 + responsive; WP06 toàn suite PASS; lint/build PASS.
- Chưa DONE: cần upload HEAD mới, CI/Preview exact, Trần thử lại điện thoại thật các câu Phan Bội Châu + “Bạn biết gì về tài liệu này”, bàn phím/nút gửi, lỗi mạng/API-retry live, chặn kỳ kiểm tra live, ảnh trước/sau. Không chuyển PARTIAL thành PASS từ local.

| Chức năng | Local/handler | Live còn thiếu |
|---|---|---|
| Direct nav Hỏi AI | PASS | Ảnh Home đã có |
| Greeting | PASS, không nhãn/action | Thử lại HEAD mới |
| General + follow-up | PASS handler, nhãn một lần, không citation giả | Live HEAD mới |
| Selected doc overview | PASS retrieval đúng tài liệu | Live tài liệu thật TEST |
| Summary/review | PASS extractive khác nhau | Live HEAD mới |
| Explain wrong/concept/scenario | PASS handler grounded | Live HEAD mới |
| Copy/feedback/regenerate/edit | PASS code/test; feedback local-only | Bấm thật điện thoại |
| Draft/retry/dedupe/error | PASS code/handler backend-down | Mất mạng/API lỗi live |
| Exam block/RBAC/security/sources | PASS handler/guard/https source | Kỳ kiểm tra TEST live |
| Keyboard/responsive/speed | PASS visualViewport/responsive/cache/timings | Bàn phím + latency điện thoại thật |

## Lỗi lớn ảnh 23:01–23:02 HEAD 31108b0 — câu chỉ định tài liệu bị gỡ ngữ cảnh

- Lỗi: đã chọn “Xây dựng mối quan hệ đoàn kết…”, hỏi “Đây là tài liệu gì, nói về nội dung gì?” nhưng UI/handler chỉ nhận diện “tài liệu này”, nên gỡ selected context trước gửi và trả tra cứu chung yêu cầu người học gửi tài liệu.
- Khắc phục triệt để: classifier dùng chung UI/handler `isSelectedDocumentQuestion` nhận diện “đây/đó là tài liệu/bài/chuyên đề gì”, “tài liệu/bài này/đang chọn”, “nội dung/ý chính/mục tiêu của tài liệu”, tóm tắt/ôn tập/giải thích tài liệu này và câu ngắn “nội dung gì/tóm tắt” khi đang chọn tài liệu. Các câu này giữ payload selected doc, canonical/retrieval/relevance dùng đúng tiêu đề/phiên bản/nguồn, đọc `objective/program/content` của record học liệu đã duyệt và trả grounded `[S1]`; response general không được gỡ ngữ cảnh câu document-bound. Chỉ câu rõ ràng ngoài tài liệu (vd Phan Bội Châu) mới tra cứu chung/gỡ ngữ cảnh.
- Regression local: ai-chat-ux 129/129 gồm đúng câu trong ảnh + tài liệu đoàn kết; test:ai handler đúng câu trả grounded `[S1]`/golden-v1; WP04 PASS Golden 166; WP05 442 + responsive; WP06 toàn suite PASS; lint/build PASS.
- Chưa DONE: cần upload HEAD mới, CI/Preview exact, Trần thử lại điện thoại thật đúng tài liệu đoàn kết + câu trong ảnh; PARTIAL lỗi mạng/API live, chặn kỳ kiểm tra live, ảnh trước/sau vẫn giữ. Không suy PASS live từ local.

## Live FAIL HEAD 4c3daf1 — lesson upload chỉ metadata

- Điều tra record thật: lesson `contentMethod=upload` lưu nội dung trong file đính kèm; payload `quality_records_list` chỉ có `title/topicId/source/versionLabel/objective/reviewQuestions/lessonsLearned/fileId/fileName`, `content` rỗng. Guard cũ chỉ nhận lesson khi `content>=30`, nên tài liệu đoàn kết chọn được ở picker nhưng QA/Tóm tắt/Ôn tập đều NO_APPROVED_SOURCE.
- Khắc phục: UI gửi exact `recordId`; retrieval/relevance khóa đúng record đã chọn, không bị loại bởi topicId/version/source UI suy ra lệch. Lesson/library metadata đã duyệt được dùng làm căn cứ giới hạn: mục tiêu, câu hỏi củng cố, rút kinh nghiệm, phạm vi và metadata file; answer ghi rõ bản ghi chưa có toàn văn, AI không tự nhận đã đọc/suy diễn file.
- Test đúng shape upload đoàn kết: QA/Tóm tắt/Ôn tập grounded `[S1]`, có lưu ý metadata-only, summary/review khác nhau. ai-chat-ux 134/134; test:ai PASS; WP04 Golden 166; WP05 442 + responsive; WP06 toàn suite; lint/build PASS.
- Chưa DONE: cần upload HEAD mới, CI/Preview exact và live lại đúng tài liệu đoàn kết QA/Tóm tắt/Ôn tập. Nếu muốn AI đọc toàn văn file bài giảng cần backend trích xuất/index nội dung file đã duyệt; bản này không giả khả năng đó.


## Cập nhật đọc nội dung file bài giảng thật
- Live HEAD a55a66e: tài liệu đoàn kết QA/Tóm tắt/Ôn tập chưa đủ căn cứ vì AI chỉ có metadata/objective, chưa đọc file Drive đính kèm.
- Đã thêm backend `ai_lesson_content`: xác thực actor, chỉ current file của lesson published cùng đơn vị/manager, kiểm tra folder/sha256, trích xuất docx/pptx/pdf/doc/ppt, cache `AI_LESSON_TEXT_INDEX` theo fileId+sha256.
- Netlify gọi action cho lesson đã chọn thiếu toàn văn và đưa text trích xuất vào guard/citation; backend cũ chưa deploy thì không giả nội dung.
- Cần Trần deploy một file TEST gộp `CDS_PHASE02_TEST_APPS_SCRIPT.gs` vào V6_PRO_SHEET_API_REBUILT_STAGING, giữ URL, rồi live verify đoàn kết QA/Tóm tắt/Ôn tập.

- Live FAIL `b3b8d31` sau deploy backend: guard/preset còn loại lesson published thiếu source/version dù đã trích xuất; Netlify chỉ khớp recordId. Đã sửa guard/preset, khớp recordId/fileId/tiêu đề, thêm mã chẩn đoán `LESSON_CONTENT_*`, nới folder check theo record hiện hành + môi trường, cải thiện PDF TJ/hex và PPTX notes. Cần upload frontend + deploy lại backend TEST một lần rồi live đoàn kết; chưa PASS live.

- Live `LESSON_CONTENT_NO_MATCHING_PUBLISHED_LESSON_FILE` tại HEAD `6a2b3f3`: tài liệu đoàn kết là legacy material `cds_material_<fileId>` (Hiện hành/Tài liệu học tập), không phải lesson record. Netlify xác minh catalog, đọc `materials.sections`/`ai.tom-tat`, tạo nguồn grounded; UI gửi exact `fileId` gồm `lessonFile`. Test shape legacy PASS; cần upload/live verify, không cần deploy backend TEST thêm.

- Live HEAD `70e1470`: QA đoàn kết chưa grounded; Tóm tắt/Ôn tập chỉ trích filename/metadata. Nguyên nhân: PDF thật nén FlateDecode, backend Apps Script regex bytes thô nên `extract_empty`; guard cũ còn nhận fileId/metadata làm nguồn. Khắc phục: Netlify tải file qua `lesson_file_download` đã xác thực quyền, inflate PDF stream + ToUnicode, cache theo fileId+sha; fallback catalog legacy sections/summary gắn vào đúng record đã chọn; filename/metadata đơn thuần không còn là nguồn AI, preset loại câu `.pdf`; câu yêu cầu trích dẫn khi đang chọn tài liệu luôn document-bound. PDF scan không text layer trả `pdf_extract_empty_ocr_required`, không citation giả. Test handler PDF nén đoàn kết QA/Tóm tắt grounded nội dung thật; cần upload/live verify, không cần deploy backend TEST thêm cho đường PDF này.

- Live HEAD `262a221`: QA/Tóm tắt/Ôn tập đoàn kết trả `LESSON_CONTENT_LEGACY_CATALOG_EXTRACT_EMPTY` dù viewer hiện PDF 27 trang có text. Nguyên nhân: tài liệu chọn là legacy `cds_material_<fileId>`, nhưng code enrich lesson record trùng tiêu đề trước, fallback chỉ đọc `materials.sections`/`ai.tom-tat` rỗng và không tải PDF legacy đang xem; nhánh lesson PDF còn phụ thuộc `fileExt/fileName`, mã lỗi download bị legacy ghi đè. Khắc phục: exact legacy file thắng record trùng tiêu đề; sau khi catalog xác minh fileId thuộc danh mục, Netlify tải PDF Drive, kiểm magic bytes/dung lượng, inflate/ToUnicode và cache; lesson file luôn thử download + sniff `%PDF-` bất kể metadata đuôi file; diagnostic giữ chuỗi lỗi. Test shape live (record trùng tiêu đề file khác, sections/summary rỗng, PDF legacy FlateDecode) QA/Tóm tắt grounded `[S1]`, không filename. Cần upload/live verify; chưa DONE, không merge/Production.

- Live HEAD `b59308d`: QA/Tóm tắt/Ôn tập đoàn kết đã grounded nội dung PDF thật `[S1]`, nhưng text còn lỗi dấu/ký tự và nhãn Ôn tập méo do cue bị bỏ dấu. Nguyên nhân giải mã: mọi ToUnicode CMap bị gộp một Map nên font sau ghi đè font trước khi trùng mã glyph; literal string chưa qua CMap; TJ chưa xử lý khoảng giãn chữ; bfrange dạng mảng chưa đọc. Khắc phục: nối `/Fxx` → font object → `/ToUnicode` riêng, fallback chỉ mã ánh xạ duy nhất, giải mã literal/hex/TJ theo font đang chọn, WinAnsi, NFC và loại ký tự điều khiển/private-use; preset ưu tiên đoạn sạch, loại đoạn nhiều ký tự lạ khi còn đoạn sạch, nhãn Ôn tập giữ cụm từ nguyên dấu trong tài liệu. Citation vẫn nguyên văn `[S1]`, không diễn giải thay nguồn. Test PDF hai font trùng mã glyph + bfrange mảng + TJ spacing, nhãn ôn tập có dấu/đoạn lỗi xếp cuối; AI, ai-chat-ux 142/142, WP06 toàn suite, lint/build PASS. Cần upload + live verify lại đoàn kết; chưa DONE, không merge/Production.
- Live HEAD `3347fea`: QA/Tóm tắt/Ôn tập đoàn kết đủ dấu và citation `[S1]`, nhưng câu trích là mảnh dòng PDF cụt (vd “gắn bó đồng”, bullet kết thúc dấu phẩy) vì `sentences()` cắt theo newline hiển thị và preset/QA chưa ưu tiên câu trọn ý. Khắc phục: nối dòng wrap/trang PDF thành đoạn, bỏ số trang/mục lục dot-leader/header-footer lặp, giữ heading/list riêng, nối dấu nối cuối dòng, phân biệt ngắt dòng/ngắt đoạn/ngắt trang trong extractor (`Td` theo cỡ font, `ET`/stream không còn tạo đoạn trống); tách câu theo dấu kết câu thật (không cắt thập phân/viết tắt); QA deterministic/extractive guard/excerpt gửi model ưu tiên câu hoàn chỉnh và mở rộng mảnh model trích thành câu nguồn chứa nó; Tóm tắt/Ôn tập chỉ dùng câu hoàn chỉnh khi nguồn có câu hoàn chỉnh, không cắt `…`, nhãn ôn tập lấy cụm trọn ý đầu câu. Citation vẫn nguyên văn `[S1]`, không diễn giải/bịa. Regression shape live: dòng wrap + số trang + câu qua trang + mảnh “quả các mô hình…” bị loại; QA/Tóm tắt/Ôn tập mọi bullet/đáp án kết thúc câu hoàn chỉnh trước citation. Cần upload + live verify lại đoàn kết; chưa DONE, không merge/Production.
- Live HEAD `0bff26e`: Tóm tắt/Ôn tập đoàn kết câu trọn + citation PASS, nhưng QA định nghĩa khi đang chọn PDF bị xếp tra cứu chung và UI gỡ context; follow-up nêu tiêu đề sau đó trích Golden sai tài liệu. Khắc phục: classifier dùng chung nhận câu chứa cụm khái niệm liên tiếp/trùng đáng kể với tiêu đề tài liệu đang chọn là document-bound (câu Paris/Phan Bội Châu vẫn general), UI giữ exact selected document và mở rộng nhận diện follow-up sau câu grounded; handler khóa nguồn của câu “theo/trong tài liệu <tiêu đề>” vào đúng tài liệu nêu/đang chọn, thiếu exact context thì không lấy bài khác chủ đề thay thế. Regression handler đúng chuỗi live: định nghĩa đoàn kết + follow-up nêu tiêu đề đều grounded `[S1]` từ PDF đoàn kết, không Golden. Cần upload + live verify lại; chưa DONE, không merge/Production.
- Live HEAD `eb3ccf0`: scope QA/follow-up/Tóm tắt/Ôn tập đúng PDF đoàn kết và citation `[S1]`, nhưng QA định nghĩa còn mojibake/lạc sang buông lỏng/dân chủ quá trớn, summary/review còn mojibake/mảnh cụt. Khắc phục: chấm điểm mojibake dùng chung (ký tự thay thế/private-use, chuỗi Ã/Æ/â€/Ä‘/áº/á», ký tự lạ, token không nguyên âm/cụm phụ âm dài) cho QA deterministic, extractive guard, excerpt gửi model và preset; câu định nghĩa/vai trò ưu tiên câu sạch hoàn chỉnh ở MỞ ĐẦU/Phần thứ nhất/Những vấn đề chung và mẫu “khái niệm/quan hệ … là …”, hạ điểm đoạn hạn chế/vụ việc/mục đích/yêu cầu/giải pháp khi câu hỏi không hỏi các ý đó; model trích mojibake thì guard thay bằng câu định nghĩa sạch nguyên văn trong đúng nguồn đã trích. Tóm tắt/Ôn tập có câu sạch trọn ý thì chỉ dùng nhóm đó, loại mojibake/mảnh mở đầu “Và/Để/Qua đó…”, chọn đa dạng tránh trùng ý và nhãn ôn tập sạch. Citation vẫn nguyên văn `[S1]`, không diễn giải/bịa. Regression shape live: QA định nghĩa + guard model mojibake + summary/review đều sạch, trọn câu, đúng citation. Cần upload + live verify lại đoàn kết; chưa DONE, không merge/Production.
- Live HEAD `5636ed3`: Tóm tắt đoàn kết sạch + citation, nhưng QA định nghĩa còn tách chữ “t hực hiện toàn quân một ý chí”, follow-up mất chữ đầu “không ẫn đến tập thể mất đoàn kết”, Ôn tập còn “Sự “qua lại ””. Khắc phục: normalization khoảng trắng/glyph nối phụ âm/onset đứng riêng không thể là từ tiếng Việt (“t hực”/“th ực” → “thực”) và bỏ khoảng trắng trong ngoặc kép; token vỡ mất chữ đầu (âm tiết nguyên âm đầu thanh ngã có âm cuối như “ẫn”) bị chấm broken-token nên không còn là câu sạch, QA deterministic/extractive guard/excerpt/preset loại câu đó khi còn câu sạch hoàn chỉnh và guard thay quote vỡ của model bằng câu sạch đúng nguồn. Đồng thời sửa kiểm tra chữ thường: khoảng Unicode `à-ỹ` chứa cả chữ hoa Đ/Â/Ê/Ô nên câu sạch bắt đầu “Đoàn kết…” từng bị coi là mảnh cụt và bị loại khỏi pool câu hoàn chỉnh. Citation vẫn `[S1]` từ đúng PDF, không bịa glyph thiếu. Regression đúng shape live: QA định nghĩa sạch, follow-up không còn “không ẫn”, guard model quote vỡ, summary/review loại câu vỡ và ngoặc kép đã chuẩn hóa; ai-chat-ux 167/167. Cần upload + live verify lại đoàn kết; chưa DONE, không merge/Production.
- Live HEAD `0b77cb7`: QA/follow-up/Tóm tắt/đáp án Ôn tập đoàn kết sạch + citation `[S1]`, nhưng nhãn tự kiểm tra còn mảnh mở đầu “Sự “qua lại” ở đây nói”, “Là hệ thống các quan hệ”, “Thực chất, các luận thuyết này” vì nhãn cắt 6 từ đầu câu. Khắc phục: candidate giữ heading của mục; nhãn ưu tiên heading thật (bỏ số thứ tự Phần/Chương/Mục, heading chung MỞ ĐẦU/Phần thứ nhất bị loại), nếu không có heading trọn ý thì lấy cụm khái niệm trong câu sạch — vế sau “là/bao gồm” khi chủ ngữ là mảnh chỉ định, hoặc cụm quanh đầu khái niệm cụ thể (vai trò/ý nghĩa/mục đích/yêu cầu/giải pháp/nguyên tắc/mối quan hệ...) — và loại nhãn bắt đầu Là/Sự...ở đây/Thực chất hoặc kết thúc này/đó/giới từ; nhãn trùng nhau được thay bằng ứng viên kế tiếp. Đáp án đối chiếu vẫn câu nguyên văn `[S1]`, nhãn chỉ gợi ý ôn tập, không bịa nội dung. Regression đúng shape live: nhãn “quan hệ hai chiều giữa cán bộ với chiến sĩ”, “hệ thống các quan hệ xã hội”, “vai trò của đoàn kết...” và heading “Yêu cầu, giải pháp xây dựng mối quan hệ đoàn kết quân nhân”; ai-chat-ux 172/172, test:ai PASS, WP06 toàn suite PASS, lint/build PASS. Cần upload + live verify lại đoàn kết; chưa DONE, không merge/Production.

- Ảnh live mobile 01/01/2027: chọn legacy “Dân tộc tôn giáo”, hỏi “Đây là tài liệu gì” → báo chưa đủ căn cứ và lộ warning `LESSON_CONTENT_LEGACY_DRIVE_PDF_INDEXED` (diagnostic thành công: PDF đã indexed), kèm hàng biểu tượng dưới câu chào. Nguyên nhân: QA tổng quan không có từ khóa nội dung nên deterministic bỏ qua, model chọn câu bị extractive guard loại dù nguồn indexed đã có; server gắn diagnostic vào warnings và UI hiện nguyên mã. Khắc phục: câu tổng quan tài liệu đang chọn dùng trích xuất xác định `overview` từ đúng text indexed (ưu tiên mở đầu/vấn đề chung + khái niệm tiêu đề, câu sạch trọn ý, citation `[S1]`), áp dụng mọi legacy/lesson tương tự không riêng Dân tộc tôn giáo; server không trả `LESSON_CONTENT_*`, thành công warnings rỗng, lỗi trích xuất chỉ một câu thân thiện; UI lọc diagnostic thành công/mã kỹ thuật và greeting không prompt không hiện copy/feedback/regenerate/edit. Regression handler đúng shape Dân tộc tôn giáo (catalog sections rỗng, PDF Drive indexed, không gọi model, warnings `[]`) + legacy khác; cần upload/live verify mobile, chưa DONE, không merge/Production.

- Live HEAD `71f1bd3`: overview “Dân tộc tôn giáo” có citation/no warning nhưng câu trích mojibake không đọc được. Nguyên nhân: PDF/font mã hóa tiếng Việt cũ không có ToUnicode chuẩn bị extractor đọc như WinAnsi (TCVN3/.VnTime dạng “D©n téc t«n gi¸o”, hoặc UTF-8/VISCII/Windows-1258 bị đọc sai), overview lại fallback câu hoàn chỉnh mojibake để đủ bullet. Khắc phục: extractor font-aware (BaseFont legacy .Vn/TCVN3/VISCII/VNI-BKHCM, Encoding/Differences glyph name gồm uniXXXX và tên ghép dấu Việt, Type0 Identity-H thiếu ToUnicode, mở object stream chứa font/encoding, filter chain ASCII85/ASCIIHex/RunLength + Flate); lớp phục hồi mã hóa ứng viên UTF-8-as-WinAnsi/TCVN3/VISCII/Windows-1258 chỉ chấp nhận khi điểm đọc tiếng Việt tốt hơn rõ rệt, text sạch giữ nguyên. Cổng đọc được theo mật độ mojibake/ký hiệu lạ/từ tiếng Việt quen thuộc: overview/summary/review/QA deterministic/extractive guard/excerpt không còn fallback câu rác; PDF vẫn không đọc được trả rỗng để diagnostic OCR-required + cảnh báo thân thiện, không citation rác. OCR thật chưa triển khai trong stack Netlify hiện tại (không rasterizer/OCR service; PDF vector font custom không có ảnh trang để vision OCR), cần backend OCR riêng nếu live vẫn rác sau phục hồi mã hóa. Regression: handler PDF .VnTime/TCVN3 Dân tộc tôn giáo overview đọc đúng “Dân tộc và tôn giáo là hai vấn đề…” + `[S1]`, warnings rỗng; ai-chat-ux 183/183 gồm UTF-8/VISCII/Windows-1258 repair và rác glyph fail-closed; test:ai gồm Differences/Type0/ObjStm/ASCII85; WP06 toàn suite, lint, build PASS. Cần upload + live verify lại Dân tộc tôn giáo; chưa DONE, không merge/Production, không cần deploy backend TEST thêm cho đường phục hồi mã hóa này.

## Bỏ nhãn trước câu trả lời AI — chốt Product Owner 2027-01-01

- Trần nhận xét nhãn “Tra cứu chung · Chưa kiểm chứng” ở đầu câu trả lời trông mất chuyên nghiệp và chốt bỏ luôn dòng nhãn. Câu ngoài tài liệu không còn hiện “Tra cứu chung”, “Chưa kiểm chứng” hay “Thông tin tham khảo”.
- Giữ cảnh báo ngắn cố định dưới composer “Không nhập nội dung mật · Đối chiếu nguồn.” để nhắc đối chiếu nguồn chính thức; câu bám tài liệu vẫn có nhãn học liệu/citation `[S1]` và Nguồn tham khảo. UI sao chép/lịch sử gỡ nhãn cũ nếu còn trong hội thoại đã lưu; câu chào không nhãn/hàng biểu tượng thừa.
- Cần upload và live verify câu ngoài tài liệu + câu bám tài liệu; chưa DONE toàn gói.

## Live HEAD e26e40f — AI unavailable Dân tộc tôn giáo

- Lỗi live: overview/Tóm tắt/Ôn tập báo “Tạm thời chưa sẵn sàng”, chưa tải tài liệu đã phát hành, dịch vụ AI chưa khả dụng, không citation. Nguyên nhân: xác minh phiên, `quality_records_list`, catalog legacy, sections/summary và hai URL Drive từng chờ nối tiếp với timeout 20 giây; một lượt Apps Script/catalog chập chờn hoặc records lỗi đủ biến tài liệu legacy đã chọn thành AI unavailable dù overview không cần model và không cần records.
- Khắc phục: legacy đã chọn bắt đầu xác minh catalog/tải PDF song song với xác minh phiên + records, kết quả chỉ dùng sau xác minh phiên/kỳ kiểm tra; records lỗi không chặn overview legacy có nguồn. Backend read action và catalog retry một lần khi timeout/network/5xx/SERVER_ERROR; records cache tươi 30 giây, stale tối đa 10 phút khi refresh lỗi và khử trùng request đồng thời; catalog/PDF text cache 10 phút, stale tối đa 60 phút khi catalog/Drive lỗi, khử trùng request; sections/summary timeout 5 giây song song, bỏ qua khi PDF đã cache; hai URL Drive đua song song timeout 10 giây và hủy bên thua. Model chậm/lỗi nhưng đã có nguồn duyệt thì fallback overview/Tóm tắt/Ôn tập/trích câu xác định có citation. Frontend retry đúng một lần lỗi AI_UPSTREAM/AI_TIMEOUT/AI_NETWORK, không nhân đôi tin người học, không retry unauthorized/cấu hình/quota/rate-limit.
- Regression handler: Dân tộc tôn giáo overview vẫn grounded `[S1]` khi `quality_records_list` lỗi và `ai_verified_context` lỗi transient 500 một lần; test:ai PASS, WP06 toàn suite PASS. Cần upload + live verify lại Dân tộc tôn giáo overview/Tóm tắt/Ôn tập tại HEAD mới; chưa DONE, không merge/Production, không cần deploy backend TEST thêm.

## Live HEAD 549d74b — Dân tộc tôn giáo blank >60s / Tạm thời chưa sẵn sàng

- Nguyên nhân tận gốc: timeout từng chặng cộng dồn. Client chờ 45 giây rồi tự retry một lần (tối đa ~90 giây); server verified/records mỗi lượt 12 giây ×2, catalog 8 giây ×2, sections/summary 5 giây nối tiếp trước Drive 10 giây, enrich lesson có thể lặp backend/download/catalog, model tự đặt deadline 25 giây. Exact legacy còn chờ `quality_records_list` dù chỉ cần catalog/PDF của file đã chọn.
- Khắc phục: một deadline tổng phía server mặc định 18 giây (`CDS_AI_DEADLINE_MS`, kẹp 4–22 giây) dùng chung verified/records/catalog/sections/summary/Drive/enrich/model; mỗi chặng chỉ nhận phần còn lại. Exact legacy bỏ `quality_records_list`; sections/summary và Drive chạy song song (catalog sạch được ưu tiên trong grace ngắn); enrich exact chỉ một record; model tối đa 8 giây trong ngân sách còn lại, không còn deadline riêng 25 giây.
- Fallback trước timeout: đã có nguồn duyệt thì overview/Tóm tắt/Ôn tập/trích câu xác định có citation khi model chậm/lỗi hoặc còn <2,5 giây; legacy catalog/Drive treo thì trả rõ chưa đủ căn cứ + cảnh báo chưa tải được tài liệu, không blank, không citation giả, không bypass xác minh phiên/kỳ kiểm tra.
- Client timeout 22 giây; không tự retry sau AI_TIMEOUT/chờ lâu, chỉ retry lỗi upstream/network nhanh (<6 giây), lỗi hiện rõ và giữ câu hỏi/nút Thử lại thủ công.
- Regression: handler treo catalog/Drive Dân tộc tôn giáo với deadline test 4 giây trả lỗi rõ <6 giây, records không bị gọi; model treo trả AI_TIMEOUT 504 <6 giây; ai-chat-ux 186/186. Cần upload + live verify lại Dân tộc tôn giáo overview/Tóm tắt/Ôn tập; chưa DONE, không merge/Production, không cần deploy backend TEST thêm.

## Live HEAD 3a20833 — AI Tạm thời chưa sẵn sàng cả câu chung/tài liệu

- Health live: model OpenAI `gpt-4.1-mini` đã cấu hình (`configured:true`, chưa xác chứng quota/model). Lỗi không phải thiếu khóa.
- Nguyên nhân: mọi lượt đều qua `ai_verified_context`; action cũ luôn đọc attempts + exam rows lặp, toàn bộ review pack và ngân hàng câu hỏi dù câu chung/tài liệu không kèm câu sai. Backend Apps Script chậm/lỗi làm cổng xác minh phiên/kỳ kiểm tra chặn cả hai loại câu; UI lại giấu `errorMsg` khi `aiStatus=unavailable`, chỉ còn caption “Tạm thời chưa sẵn sàng”. Records lỗi/chậm với câu chung đang chọn tài liệu/câu lịch sử cũng có thể ăn hết deadline trước model; timeout provider từng tắt trước khi đọc body.
- Khắc phục: verified-context `minimal` chỉ xác thực actor + kỳ kiểm tra chính thức, bỏ review/bank khi không có câu sai; exam rows lập map một lần. Port TEST + Production candidate, cần deploy TEST một lần. Netlify phân biệt `AI_CONTEXT_UNAVAILABLE`/`AI_RECORDS_UNAVAILABLE`, reason backend_not_configured/timeout/unavailable, status thêm `backendConfigured/contextVerification/deadlineMs`; retry backend bị deadline tổng cắt. Câu chung chỉ chờ records trong ngân sách còn lại, records lỗi/chậm vẫn gọi model và trả lời không citation giả; câu gắn tài liệu vẫn fail rõ nếu records lỗi. Provider giữ timeout đến khi đọc xong body. UI luôn hiện thông điệp lỗi cụ thể + Thử lại.
- Regression: records lỗi câu chung đang chọn Golden vẫn Paris/sources rỗng; verified lỗi trả `AI_CONTEXT_UNAVAILABLE` + message xác minh phiên; payload verified `minimal:true`; ai-chat-ux kiểm error detail không bị giấu. Cần upload + deploy backend TEST + live verify câu chung và Dân tộc tôn giáo; chưa DONE, không merge/Production.

## Live HEAD 60bfd2f — Dân tộc tôn giáo chưa tải nội dung, summary/review timeout >20s

- Câu chung PASS không nhãn; overview chưa tải nội dung, Tóm tắt/Ôn tập timeout >20 giây. Nguyên nhân: chỉ bắt đầu catalog/Drive khi đã bấm hỏi; catalog retry dùng lại timeout cố định không trừ deadline tổng; chờ danh sách catalog xong mới gọi sections/summary và chờ cả hai; in-flight cũ hết ngân sách vẫn chặn lượt mới; extractor quét toàn bộ PDF dài.
- Khắc phục: chọn tài liệu là UI gọi preload/index ngay (xác minh phiên/kỳ kiểm tra, deadline preload 25 giây, lỗi preload không chặn chat), lượt hỏi sau join in-flight hoặc hit cache. Sections/summary exact fileId chạy song song với danh sách xác minh catalog, chỉ dùng khi row khớp, bản sạch đầu tiên thắng; catalog retry trừ deadline tổng; in-flight hết ngân sách không chặn lượt mới; extractor dừng sau đủ text index.
- Regression: preload Dân tộc tôn giáo indexed, summary/review grounded `[S1]` sạch warnings; ai-chat-ux kiểm preload/parallel/deadline. Cần upload + live verify chọn Dân tộc tôn giáo rồi overview/Tóm tắt/Ôn tập; chưa DONE, không merge/Production, không cần deploy backend TEST thêm.

## Live HEAD ae5d0b6 — chip sai tài liệu, overview/summary/review không citation

- Lỗi live: vào AI từ bài “Dân tộc tôn giáo” nhưng chip hiện “Xây dựng đội ngũ cán bộ”; overview/Tóm tắt/Ôn tập sạch nhưng không citation/nguồn. Nguyên nhân: khớp tài liệu vào AI theo `topicId` dùng chung nên chọn bài đầu danh sách; `selectedTopic` suy sai ghi đè `exactArg` ở chip/preload/request; câu gõ tay “Tóm tắt/Ôn tập/Tổng quan tài liệu Dân tộc tôn giáo” chưa được classifier coi là gắn tài liệu nên rơi kiến thức chung không nguồn.
- Khắc phục: khớp exact theo `id` → `fileId` → tiêu đề, `topicId` chỉ khi duy nhất và tiêu đề tương thích; không khớp exact thì không chọn bài khác. `exactArg` thắng chip/preload/record/file/title/topic/version/source/currentMaterial/classification. Classifier nhận diện câu gõ tay tổng quan/tóm tắt/ôn tập/giới thiệu tài liệu; preset/overview vẫn trích xác định `[S1]` + Nguồn tham khảo đúng tài liệu, câu ngoài tài liệu vẫn general.
- Regression đúng shape live: currentMaterial sai “Xây dựng đội ngũ cán bộ” không ghi đè exact “Dân tộc tôn giáo”; bốn câu overview/summary/review gõ tay grounded `[S1]`, nguồn Dân tộc tôn giáo. Cần upload + live verify vào từ bài Dân tộc tôn giáo; chưa DONE, không merge/Production, không cần deploy backend TEST thêm.

## Live HEAD 9334e37 — chip đúng, ai_verified_context timeout lặp lại

- Lỗi live: chip tài liệu đã đúng nhưng Tóm tắt/Ôn tập vẫn timeout ở `ai_verified_context`, không citation. Backend minimal đã deploy (file TEST khớp SHA bản minimal), nhưng minimal cũ vẫn qua `requireActor_` kéo `ensureTables_`/`ensureMilitiaSheets_`/`ensureQualitySheet_`, rồi `qbAttemptRows_` + `assessmentExamRows_` quét toàn bộ attempts/exams gồm `SnapshotJSON`/`AnswersJSON`; `assessmentSheet_` còn `ensureHeaders_`/`setFrozenRows` mỗi lượt. Netlify lại timeout verified 4,5 giây rồi retry, nhân đôi tải Apps Script đang chậm.
- Khắc phục backend `minimal-v2` (TEST + Production candidate): mở spreadsheet một lần; tìm phiên/user/attempt/exam bằng TextFinder theo cột khóa, fallback quét đúng một cột khóa; chỉ đọc cột ExamID/UserID/AssessmentType/Status/StartedAt và DurationMinutes; không tạo sheet/ghi header/quét snapshot trên critical path; trả `verifiedContextVersion:'minimal-v2'` + `timingsMs{actor,exam,total}` để live phân biệt bản đã deploy.
- Khắc phục Netlify: verified minimal một lượt tối đa 9,5 giây trong deadline tổng, không retry khi đã timeout (vẫn retry 5xx trả nhanh), cache kết quả ok tối đa 8 giây theo backend + hash token và khử trùng in-flight preload → overview/summary/review; không cache câu kèm câu sai/đáp án, unauthorized hay unavailable; hết 8 giây xác minh lại phiên + kỳ kiểm tra chính thức.
- Regression: preload/summary/review Dân tộc tôn giáo grounded `[S1]`, cùng phiên chỉ một lượt verified; WP06 backend kiểm fast actor/indexed exam/minimal-v2 và không quét attempts/exams; test:ai PASS, WP06 toàn suite PASS (backend 1242 checks), lint/build PASS. Cần upload + Trần deploy backend TEST một lần + live verify summary/review citation; chưa DONE, không merge/Production.

## Live HEAD 80b4d93 — verified timeout, summary chưa tải nội dung, reload mất chip

- Lỗi live sau deploy minimal-v2: verified vẫn timeout, Tóm tắt chưa tải được nội dung, reload mất chip tài liệu. Nguyên nhân vòng lặp: cache verified/catalog/PDF chỉ nằm trong Map của instance Netlify ấm (preload một instance, summary instance lạnh khác tải lại từ số 0); preload chờ verified xong mới index nên verified timeout là không index được gì; chip exact/selected chỉ ở state React.
- Khắc phục dứt điểm: backend `minimal-v3` CacheService actor đã xác thực tối đa 5 phút (không vượt hạn phiên) + trạng thái kỳ kiểm tra 15 giây khi chưa thi/tối đa 60 giây khi đang thi, timings kèm `actorCacheHit/examCacheHit`; Netlify verified cache 30 giây, một lượt tối đa 12 giây trong deadline tổng. Index tài liệu bền vững `ai_document_index_get/put`: text trích xuất lưu `AI_LESSON_TEXT_INDEX` TTL 7 ngày + CacheService chunk 6 giờ, backend tự xác minh exact fileId+tiêu đề trong catalog cho phép khi put (client không ghi text giả), Netlify đua durable hit với catalog/Drive và ghi index sau trích xuất. Preload chạy verified song song index, kết quả chỉ báo dùng được khi phiên/kỳ kiểm tra ok. Chip exact/selected persist sessionStorage theo user (chỉ định danh đã làm sạch, không câu sai/đáp án), reload khôi phục và preload lại từ index bền.
- Regression: test:ai gồm durable get/put; ai-chat-ux kiểm persist chip/index bền/preload song song; WP06 backend kiểm minimal-v3 + CacheService + index catalog-verified ở TEST và Production candidate. Cần upload + Trần deploy backend TEST một lần + live verify Dân tộc tôn giáo overview/Tóm tắt/Ôn tập, reload giữ chip; chưa DONE, không merge/Production.

## Live HEAD e2e2058 — minimal-v3 vẫn FAIL, chấm dứt vòng lặp cache instance

- Token phiên là opaque `T_<random>` lưu sheet, không chữ ký/shared secret nên Netlify không verify cục bộ an toàn; tự tin token client hoặc nới TTL exam là nới RBAC, không làm. Giới hạn thật: lượt đầu sau >15 giây vẫn phải gọi Apps Script một lần; nếu Apps Script cold >12 giây lượt đó vẫn timeout rõ, nhưng preload/verified ok sẽ nạp cache bền cho lượt sau.
- Netlify Blobs (`@netlify/blobs`, strong consistency) tách store Preview `cds-ai-preview-v1`/Production `cds-ai-production-v1` vì store site-wide dùng chung deploy context. Verified chỉ cache kết quả ok theo hash backend+token tối đa 15 giây (bằng TTL exam backend, không cache unauthorized/unavailable/câu sai); document index Blobs TTL 7 ngày theo hash catalog+fileId+title, chỉ ghi text đã qua catalog/sections/Drive và chỉ dùng sau verified ok. Blobs lỗi fallback backend/Map, không bypass.
- Catalog exact fileId: `materials.sections`/`ai.tom-tat` dùng trực tiếp khi text sạch có khái niệm tiêu đề, không chờ `tailieu.danh-sach`; rỗng/mojibake mới chờ danh sách + Drive PDF + font-aware encoding repair (TCVN3/VISCII/Windows-1258/UTF-8-as-WinAnsi/Differences/Type0). PDF scan/font custom vẫn không đọc được thì OCR-required + cảnh báo thân thiện, không citation rác; OCR thật cần rasterizer/OCR service riêng, chưa có trong stack.
- Chip persist cả sessionStorage lẫn URL `#/hoi-ai?topicId=cds_material_<fileId>`; reload chỉ còn topicId không ghi đè exact giàu tiêu đề đã lưu, tự dựng exact từ topic/file. Conversation persist sessionStorage tối đa 20 tin (text/citation đã hiện, không prompt/câu sai), xóa lịch sử xóa bản lưu.
- Regression ai-chat-ux 207/207, test:ai PASS; cần upload package.json/package-lock + live verify preload→overview/Tóm tắt/Ôn tập, reload giữ chip/conversation. Chưa DONE, không merge/Production, không cần deploy backend TEST thêm ngoài minimal-v3 đã deploy.

## Live HEAD f5d285f — reload PASS, Dân tộc tôn giáo vẫn timeout, Actions #1123 fail

- Reload chip/conversation PASS. Dân tộc tôn giáo vẫn chưa tải nội dung/timeout; Actions #1123 fail `learner-r17-r20` vì comment AITutor chứa literal mã kỹ thuật.
- Nguyên nhân thật: preview wrapper chỉ route `ai/(chat|status)` nên `/ai/preload` rơi xuống proxy Apps Script, không hề index; function Lambda-compat thiếu `connectLambda(event)` nên `@netlify/blobs` không có context, `blobStore()` luôn null và cache bền không hit; ghi Blobs/index bền fire-and-forget có thể bị freeze sau response; Drive PDF chỉ bắt đầu sau sections/summary + danh sách catalog nên cộng dồn vượt deadline.
- Khắc phục: wrapper route cả `preload`; `connectLambda` khi event có blobs; await ghi verified/document Blobs + index bền (bounded) trước response; Drive exact fileId tải song song từ đầu, chỉ dùng khi catalog row khớp exact fileId (row khác file bỏ speculative); bỏ literal mã kỹ thuật khỏi comment AITutor.
- Cần upload + live verify preload→overview/Tóm tắt/Ôn tập Dân tộc tôn giáo citation `[S1]`, lượt hai hit Blobs/index. Chưa DONE, không merge/Production, không deploy backend TEST thêm.

## Live HEAD 6c59bfe — chip PASS, Dân tộc tôn giáo chưa tải/timeout, diagnostics + root cause PDF slide

- Kiểm tra endpoint thật exact fileId: `materials.sections` chỉ trả `{title:"Toàn văn"}`, `ai.tom-tat` chỉ trả tên file, `tailieu.danh-sach` khớp đúng 1 row "Dân tộc tôn giáo.pdf" (~3,3s); Drive PDF 5.084.252 byte, 44 trang, tải ~5-6s. Catalog không có text nên đường duy nhất là Drive PDF.
- Root cause extractor: PDF slide dùng lại resource name `/F1` ở mỗi trang cho font Type0 khác nhau nhưng map font toàn cục "last wins"; fallback mã 1 byte khớp nhầm nửa mã CID ("Dân"->"Tân", "tôn"->"íôn"); giải nén cả stream ảnh/font/metadata (197 stream ảnh) tốn ~4,4s CPU; reconstruct bỏ mảnh từ lặp lại làm text 20k -> 3,6k; tải Drive song song hai bản 5MB. Text layer thật sạch (kiểm chứng ngoài hệ thống), không phải OCR-required.
- Khắc phục: font theo Resources của trang chứa content stream; mã Type0/ToUnicode codespace 2 byte luôn đọc 2 byte, font 1 byte không ghép cặp; bỏ qua stream ảnh/font/metadata; reconstruct chỉ bỏ running header dòng trọn, giữ mảnh từ slide; Drive tải một lượt, fallback tuần tự. PDF thật: trích xuất ~0,25s, 19.439 ký tự đọc được, có câu sạch "dân tộc, tôn giáo".
- Diagnostics an toàn preload/chat: `diagnostics{stage,timingsMs{verified,catalogList,catalogSections,catalogSummary,driveDownload,pdfExtract,document,total},counts{catalogRows,driveBytes,textChars},code,indexed}`; không fileId/title/token/URL/nội dung. Lỗi verified và document_not_indexed cũng kèm diagnostics.
- Regression: test:ai gồm font /F1 theo trang, diagnostics preload/preset không lộ định danh; cần upload + live verify preload -> overview/Tóm tắt/Ôn tập Dân tộc tôn giáo citation `[S1]`, đọc diagnostics nếu còn fail. Chưa DONE, không merge/Production, không deploy backend TEST thêm.
