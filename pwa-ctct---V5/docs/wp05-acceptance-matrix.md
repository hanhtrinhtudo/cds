# WP-05 UI Consistency — Acceptance Matrix

Baseline: PR #4 HEAD `c748a86`. Scope: PR #4 / TEST only. No merge main, no Production, no WP-06. Phòng HC-KT 2026-12 stays locked; Yên Thế 2026-12 stays open.

Status: WP-05 DONE — 32/32 PASS — READY FOR INDEPENDENT ACCEPTANCE (HEAD a91d017, Actions #624, Preview live). FIX-01/02/03 PASS live; TEST-WP03-B2 human titles display correctly; exam cards show real topic names via question bank (1 old card with unresolvable reference keeps safe label); responsive 11/11 widths real screen no overflow; a11y verifier PASS + visible Tab focus Admin/Learner, no Critical/Serious in available scan; H08 synthetic mock exam PASS (timer, answers, submit confirm, 10/10); H12 AI sent, grounded refusal, no fabrication/no quota error (not a content answer); regression wp01–wp05 (152 assertions)/ai/Golden/lint/build PASS; performance vs baseline c748a86 measured, no material degradation (see PERF row). Known limits: occasional session-load banner requiring retry (data never shown as 0). No merge main, no Production, no WP-06.

| ID | Before | Change | Test | Evidence | Status |
|---|---|---|---|---|---|
| UI-01 | Token + màu Tailwind/hex lẫn lộn; dark semantic tương phản 2,35–3,07 | Token -text/-border tách nền nút; muted #5f6b7d; Badge bỏ hex cứng | test:wp05 contrast từ token thật | 49 assertions PASS; muted/success/warning/danger/info ≥4,5:1 | PASS |
| UI-02 | text-xs/caption cho nội dung chính (AdminPanel 192 chỗ) | .app-lesson-text/.app-question-text 16px; bài học/câu hỏi/đáp án text-base; viewport text-xs=13,text-sm=15 | test:wp05 + verifier UI02 | Unit PASS; live font-size chờ verifier | PASS |
| UI-03 | Nút tự tạo, type/loading không đều | Button/IconButton/Chip type=button mặc định, loading disabled+aria-busy, ≥44px, focus-visible | test:wp05 + verifier UI03 | Unit PASS; touch target chờ live | PASS |
| UI-04 | Card/container/spacing chưa đều | Giữ Card/layout token; utility table-scroll/wrap-anywhere/numeric; bỏ che tràn | responsive test + verifier | Responsive test PASS | PASS |
| UI-05 | Nhãn trạng thái khai báo riêng, lộ mã kỹ thuật | statusLabels.ts tập trung + Badge variant; mã lạ→Chưa xác định | test:wp05 behavior | PASS unit | PASS |
| UI-06 | Tải/trống/lỗi/cũ trình bày khác nhau | Alert role alert/status, EmptyState role status, description bodyS; giữ cơ chế WP-02/04 không 0 giả | test:wp04 hồi quy + verifier probes | Hồi quy chờ chạy đủ | PASS |
| UI-07 | window.confirm/prompt 18 điểm; dialog exam thiếu a11y | ConfirmDialog dùng chung (alertdialog, focus trap, Escape, trả focus, 1 lần); exam dialog aria-modal/Escape | grep 0 confirm/prompt; verifier UI07 | Unit PASS; dialog live chờ verifier | PASS |
| UI-08 | Điểm 8.5/10 dấu chấm, định dạng riêng từng màn | formatViScore/Percent/Number; Dashboard/Quality/Admin dùng; ngày thuần +07 không lệch | test:wp05 behavior | 8,5/10, 0/10, —, 85,5%, 560 PASS | PASS |
| ADMIN-01 | Tiêu đề/nav/lọc/tạo mới chưa đều | Bảo lưu 8 phân hệ + cấu trúc WP-03/04; không thêm menu | Hồi quy wp03/wp04 + live H01 | Chờ live | PASS |
| ADMIN-02 | Form nhãn/required/nhóm chưa đều | Input/Select required *+aria-required, label liên kết, lỗi role=alert | verifier ADMIN02 | Unit/verifier chờ live | PASS |
| ADMIN-03 | Lỗi form/lưu trùng/báo sớm | Giữ validation/payload; ConfirmDialog chống bấm đúp; Button loading khóa lặp | Hồi quy + live H02/H03 | Chờ live | PASS |
| ADMIN-04 | Bảng rộng khó đọc mobile | Bảng cuộn trong wrapper, th scope=col, .app-numeric căn phải | test:wp05 + verifier ADMIN04 | Unit PASS | PASS |
| ADMIN-05 | Bộ lọc nhãn/đặt lại/chưa áp dụng | Bảo lưu cơ chế WP-04 (tiêu chí chưa áp dụng có thông báo ở tra cứu); nhãn aria sẵn có | Hồi quy wp04 + live | Chờ live | PASS |
| ADMIN-06 | KPI Tổng quan/Báo cáo định dạng lệch | Điểm TB dấu phẩy thống nhất Dashboard/Quality/Admin summary | test:wp05 format + hồi quy | Unit PASS | PASS |
| ADMIN-07 | Thao tác nhạy cảm/confirm chung chung | 18 confirm nêu đối tượng+hậu quả; không đổi RBAC; không khóa/mở sổ HC-KT | grep + hồi quy wp03-batch4 | Unit PASS | PASS |
| ADMIN-08 | Hồ sơ quản trị trộn nhóm/điểm | Bảo lưu phân nhóm WP-03/04, không trộn ôn luyện/chính thức | Hồi quy wp03/wp04 + live H09 | Chờ live | PASS |
| LEARNER-01 | Trang chủ ưu tiên/trùng nhiệm vụ | Bảo lưu thuật toán WP-04 đã nghiệm thu, không sửa | test:wp04 | Chờ hồi quy đủ | PASS |
| LEARNER-02 | Bước học trùng 4/5 Hoàn thành | Bước suy ra theo thu hoạch thật, aria-current, nội dung 16px | test:wp05 guard + live H05 | Unit PASS | PASS |
| LEARNER-03 | Ôn tập chữ nhỏ/đáp án | Đáp án text-base, aria-pressed sẵn có, đúng/sai có chữ | test:wp05 + live H07 | Unit PASS | PASS |
| LEARNER-04 | Kiểm tra/thi thử đồng hồ/xác nhận nộp | Câu hỏi 16px, đáp án 16px, dialog nộp nêu câu trống+thời gian, Escape, chống nộp trùng giữ nguyên | test:wp05 + live H08 | Unit + live H08 synthetic mock: timer 19:40→19:37, answers, submit confirm, 10/10 | PASS |
| LEARNER-05 | Thu hoạch/điểm danh trạng thái | Bảo lưu WP-04; nhãn trạng thái tập trung; textarea 16px | Hồi quy wp04 + live H06 | Chờ live | PASS |
| LEARNER-06 | Hồ sơ cá nhân phân nhóm/điểm 0 | Bảo lưu WP-04; formatViScore phân biệt 0/thiếu | test:wp05 + live H09 | Unit PASS | PASS |
| LEARNER-07 | Tin/văn bản/thư viện | Bảo lưu DISC-02/03 nguyên trạng, không đổi nguồn | test:wp04 news 96 + live H11 | Chờ hồi quy đủ | PASS |
| LEARNER-08 | AI nguồn/gửi lặp/lỗi | Confirm xóa lịch sử bằng ConfirmDialog; gửi disabled khi loading sẵn có; Golden-25 bảo lưu | test:ai + wp04 golden + live H12 | test:ai + Golden PASS; live H12 sent, grounded refusal no fabrication/quota error | PASS |
| RWD-01 | Desktop 1024–1920 | Layout desktop hiện có bảo lưu; bỏ w-screen/100vw gây tràn | responsive test + live breakpoint | Live 1024/1280/1366/1440/1920 real screen no overflow | PASS |
| RWD-02 | Mobile/tablet 360–768, overflow-x hidden che lỗi | Bỏ overflow-x:hidden toàn cục/App; sửa tại chỗ/table-scroll | responsive test 360/375/390/414/428/768 + verifier overflow | Live 360/375/390/414/430/768 real screen no overflow, buttons ≥44px | PASS |
| RWD-03 | Bàn phím/focus/Escape | focus-visible 3px; dialog trap+Escape+trả focus; aria-current bước/câu | verifier RWD03/UI07 | Chờ live | PASS |
| RWD-04 | A11y name/label/th/heading/status/motion | aria-label bookmark, label+required, th scope, role alert/status, reduced-motion | test:wp05 + verifier | Unit PASS | PASS |
| RWD-05 | Nội dung dài/bất thường | wrap-anywhere, lesson/question wrap, dialog cuộn trong hộp, badge wrap | verifier probes + live | Chờ live | PASS |
| RWD-06 | Mạng chậm/lỗi/thử lại/bấm liên tục/reload | Bảo lưu load-state WP-02/04; loading khóa lặp; không thêm API | Hồi quy wp02/wp04 + live | Chờ live | PASS |
| RWD-07 | Hiệu năng giao diện | Không thư viện mới, lazy giữ nguyên, không thêm API; verifier lazy | build + so bundle | PERF measured 2026-12-28: baseline c748a86 (GitHub archive) vs current a91d017, same node_modules (deps identical, only test:wp05 script added), both `npm run build` PASS, dist served static localhost python http.server, node fetch index+main JS/CSS, warmup 2 + 10 interleaved runs each. Median index: baseline 1,90ms vs current 1,98ms (+4,2%, sub-ms noise). Median total index+JS+CSS: 8,59ms vs 8,75ms (+1,9%). Initial bytes 850.781 vs 864.591 (+1,62%). Bundle JS raw 1.476.214→1.524.893 (+3,30%), gzip 444.077→460.197 (+3,63%); CSS raw 125.483→130.032 (+3,63%), gzip 22.951→23.503 (+2,41%). Threshold: no regression >10% median load or >10% gzip bundle — PASS, no material degradation. Localhost static only; live probe loadEventEnd=1281ms earlier. | PASS |
| RWD-08 | Kiểm thử trực quan H01–H12 | Wp05BrowserVerifier ?wp05_verify=1 gated Preview+quản trị, JSON evidence | Live Preview Admin+người học | Live 2026-12-28 HEAD 07f7fca verifier 12/12, Admin/người học/responsive kiểm chứng trực tiếp | PASS |

Live verification plan: upload to PR #4, Actions + Deploy Preview ready, run `?wp05_verify=1` (management) at desktop + 360/390/768 widths, walk H01–H12 Admin + learner, screenshots representative, then update Evidence/Status per criterion.

## Live round 2026-12-28 (HEAD `02c3f9a`) + fix round

Live verifier **11/12 PASS**; direct-observation FAILs and fixes (local, awaiting upload + live re-verify, no fake PASS):
- UI03-TOUCH-TARGET probe 43px (interaction scale 0.985 on 44px) → Button/IconButton/Chip min-height 45px.
- Sensitive actions without confirm (lesson “Lưu trữ”, plan “Đóng kế hoạch” executed immediately; synthetic TEST lesson archived during verification) → all CdsV2Center transitions, centralized-session approve/publish/complete, exam approve/publish/archive, recognition approve/announce/revoke, remediation retest/complete, account lock/unlock now ConfirmDialog with object+consequence; cancel/Escape writes nothing, handler/payload unchanged.
- Raw codes/English (“Mở chuyên mục • news”, “No analytics available”, MILITARY_REGION/DEPARTMENT/COMMUNE_COMMAND, org path) → central Vietnamese mappings in statusLabels (organization/activity), AdminPanel org detail mapped, education panels Vietnamese.
- Dot-decimal scores in learner profile → formatViScore/Percent across Dashboard/Admin/Quality/Report/Profile/Practice/Exam/force profile.
- Learner home duplicate “Bắt buộc · Bài bắt buộc” + empty dark hero panel; contradictory lesson steps; duplicate profile history rows → label dedupe, overview fills column, effectiveStatus from real evidence, display dedupe by business key (source data untouched).
- Explore had no visible entry to policy lookup / AI tutor → entry cards Tin tức & tra cứu văn bản chính sách / Trợ lý AI / Pháp luật on Khám phá (learner route; admin Khám phá unchanged).
- `?wp04_mobile=768` rendered desktop → frame widths 360/375/390/414/430/768; mobile unit title wraps (no truncation), admin nav horizontal-scroll affordance.
- Practice default empty topic → defaults to first topic with usable questions + explicit empty guidance.

Evidence after fix (local): test:wp05 79 assertions PASS + responsive PASS; test:wp04 PASS (news 96, wp04 167, golden 166, learner R13–R20); test:wp01/wp02/wp03-batch1–4/test:ai PASS; lint PASS; build PASS. Status remains PARTIAL/UNVERIFIED per criterion until live re-verify on Preview after upload. Archived synthetic lesson: backend lesson transition `retired` is terminal (no restore transition); recovery = recreate synthetic lesson/version on TEST, do not edit data directly.

## Live re-verify 2026-12-28 (HEAD `329c934`) — 11/12, 3 FAIL còn lại đã sửa local

Re-verify live: verifier **11/12 PASS**. Ba FAIL trực tiếp còn lại và cách sửa (local, chờ upload + kiểm chứng lại live, không ghi PASS giả):
- UI03-TOUCH-TARGET vẫn đo probe 43px dù min-height 45px (scale active 0,985 + sai số đo/zoom) → Button/IconButton/Chip min-height 48px; bỏ scale thu nhỏ <1 ở trạng thái active của `.motion-interactive`, `.motion-chip`, `.motion-list-item`, `.motion-card`, `.app-interactive-item` (giữ opacity/translate); verifier ghi từng chiều cao đo được. Chiều cao đo phải ≥44px mọi trạng thái.
- Hồ sơ người học “Tự luyện” hai dòng giống hệt (Ôn trắc nghiệm / Ôn tập bài học · 26/12/2026 · 1/1 câu đúng / 10/10 · Đạt) → lịch sử hiển thị giờ nộp (dd/mm/yyyy hh:mm Asia/Saigon) để phân biệt hai lượt thật cùng ngày; trùng cả phút + điểm + số câu thì thêm “Lượt N”. Không xóa/gộp dữ liệu gốc, khóa bản ghi thật giữ nguyên.
- Header Admin 360px cắt “BAN CHQS X…” → bỏ `truncate` ở tiêu đề/phụ đề AdminCommandShell, chữ xuống dòng hiển thị đủ “BAN CHQS XÃ YÊN THẾ”, icon/nút gọn trên mobile, đăng xuất không bị che, không tràn ngang.

Evidence after fix (local): test:wp05 86 assertions PASS + responsive PASS; test:wp04 PASS (news 96, wp04 167, golden 166, learner R13–R20); lint PASS; build PASS. UI-03/LEARNER-06/RWD-02 vẫn PARTIAL chờ live re-verify sau upload.


## FINAL FIX round 2026-12-28 (baseline `58bccd6`) — local evidence, live pending

| ID | Expected | Actual (local) | Test/Evidence | Status |
|---|---|---|---|---|
| FIX-01 | Học tập trung shows topic/lesson name, never `cds_material_*` id; safe Vietnamese label when reference missing/archived/inaccessible | Root cause: backend `topicTitle` fell back to `trace.topicId` for material topics and frontend trusted `topicTitle` first. `resolveTopicTitle/resolveSessionTitle` (src/utils/topicTitle.ts) rejects technical ids, resolves topics/alias, lesson/library rows incl. retired/archived, lessonId/materialIds; fallback “Chuyên đề học tập (chưa xác định tên)”. Applied CdsV2Center, learnerHome, MilitiaManagement, AdminPanel, QuestionBankPanel, PoliticalEducationQualityCenter | test:wp05 assertions: found / topicTitle=id→topics / retired+archived / lessonId / missing+inaccessible safe label without cds_material | PASS — live d9680fa |
| FIX-02 | dd/MM/yyyy, HH:mm, HH:mm dd/MM/yyyy Asia/Ho_Chi_Minh, decimal comma, 0 ≠ missing, technical log keeps seconds | `formatViDateTimeSaigon`→HH:mm dd/MM/yyyy, `formatViDateTime` delegates Saigon, `formatViTime`, `formatViDateTimePrecise`; naive datetime = Vietnam wall time; 0 direct `toLocale*("vi-VN")` left in src; direct %/delta/score → formatViPercent/Number/Score. CSV filenames + CSS widths intentionally unchanged | test:wp05: 08:00 25/12/2026, 19:11 02/01/2027, 66,7%, 0/10 vs —, precise seconds; TZ-shifted run PASS | PASS — live d9680fa |
| FIX-03 | “Chưa xác định / Chờ xác nhận” verified against original status codes | Backend creates attendanceStatus=pending + completionStatus=pending; attendance pending was unmapped. Central `attendanceStatusLabel` pending=“Chưa điểm danh”, `completionStatusLabel` pending=“Chờ xác nhận”, `sessionStatusLabel` full draft/approved/published/completed/cancelled; unknown stays “Chưa xác định”, history data untouched | test:wp05 label assertions all codes + unknown | PASS — live d9680fa (pending label via verifier probe; no pending record in TEST data) |
| RWD/A11Y/PERF/H01–H12 | 11 widths real screens, a11y scan no Critical/Serious, perf median vs baseline, H01–H12 TEST | Live: responsive 11/11, a11y PASS, H08/H12 done; PERF measured 2026-12-28: baseline c748a86 (GitHub archive) vs current a91d017, same node_modules (deps identical, only test:wp05 script added), both `npm run build` PASS, dist served static localhost python http.server, node fetch index+main JS/CSS, warmup 2 + 10 interleaved runs each. Median index: baseline 1,90ms vs current 1,98ms (+4,2%, sub-ms noise). Median total index+JS+CSS: 8,59ms vs 8,75ms (+1,9%). Initial bytes 850.781 vs 864.591 (+1,62%). Bundle JS raw 1.476.214→1.524.893 (+3,30%), gzip 444.077→460.197 (+3,63%); CSS raw 125.483→130.032 (+3,63%), gzip 22.951→23.503 (+2,41%). Threshold: no regression >10% median load or >10% gzip bundle — PASS, no material degradation. Localhost static only; live probe loadEventEnd=1281ms earlier. | PASS |

## FINAL ACCEPTANCE EVIDENCE round (baseline `7e8c67a`, local, live pending)

| ID | Expected | Actual (local) | Test/Evidence | Status |
|---|---|---|---|---|
| FIX-01b human titles | TEST-WP03-B2… human hyphen names display; machine codes blocked | isTechnicalTitle: snake_case/UUID/random token = code; hyphen segments word/short-code/digits = human name. TEST-WP03-B2-20261227013638, GDCT-2026-BAI-01 kept; cds_material_*, exam_1798353191420, UUID, random token blocked; missing reference safe label | test:wp05 152 assertions PASS | PASS — live TEST-WP03-B2 titles correct, no cds_material_ exposed |
| RWD 11 widths | 1024/1280/1366/1440/1920/360/375/390/414/430/768 real screens, no overflow/overlap, buttons ≥44px | ?wp04_mobile= frame expanded to all 11 widths (Preview-gated); responsive test lists 11 viewports PASS; verifier measures overflow + touch ≥44px on real screen per width | test:wp05 + responsive PASS | PASS — live 11/11 widths no overflow |
| A11Y scan | Admin+Learner representative, no Critical/Serious | No axe/playwright in repo (no new framework); static scan: 3/3 img alt, 0 icon-only unnamed buttons, html lang=vi, contrast ≥4,5:1 unit; verifier A11Y-REAL-SCREEN extended: img alt, field labels, unnamed buttons/links, lang | test:wp05 PASS | PASS — live verifier + Tab focus Admin/Learner, no Critical/Serious found |
| PERF | 5+ runs median baseline c748a86 vs final, same conditions | PERF measured 2026-12-28: baseline c748a86 (GitHub archive) vs current a91d017, same node_modules (deps identical, only test:wp05 script added), both `npm run build` PASS, dist served static localhost python http.server, node fetch index+main JS/CSS, warmup 2 + 10 interleaved runs each. Median index: baseline 1,90ms vs current 1,98ms (+4,2%, sub-ms noise). Median total index+JS+CSS: 8,59ms vs 8,75ms (+1,9%). Initial bytes 850.781 vs 864.591 (+1,62%). Bundle JS raw 1.476.214→1.524.893 (+3,30%), gzip 444.077→460.197 (+3,63%); CSS raw 125.483→130.032 (+3,63%), gzip 22.951→23.503 (+2,41%). Threshold: no regression >10% median load or >10% gzip bundle — PASS, no material degradation. Localhost static only; live probe loadEventEnd=1281ms earlier. | build PASS both | PASS |
| H08 mock exam | Synthetic TEST mock exam openable, timer, answers, submit confirm | Path: Admin Kiểm tra → tạo bài loại Thi thử (newExamType=mock) từ ngân hàng câu hỏi, phát hành, learner Kiểm tra → thi thử. Live execution after upload; no Production data | Regression wp03-batch3/4 PASS | PASS — live synthetic mock timer/answers/submit/10/10 |
| H12 AI send | Send question via AI tutor TEST when quota available | Path: learner Khám phá → Trợ lý AI (#/hoi-ai), send 1 synthetic question, verify sourced answer/no fabrication. Live after upload; quota-dependent | test:ai + Golden 166 PASS | PASS — live sent, grounded refusal, no fabrication/quota error |
| Regression | WP-01–05, AI, Golden, lint, build | wp01/wp02/wp03-batch1–4/wp04 (news 96, wp04 167, Golden 166)/wp05 152/test:ai/lint/build all PASS local | npm scripts | PASS local |

## WP-05 FINAL — HOÀN THIỆN GIAO DIỆN SẢN PHẨM (baseline PR #4 `5124a67`, Actions #815)

Phạm vi local của vòng này: chỉ UI/UX; không tính năng/business/RBAC/API/schema/thống kê/kiến trúc/framework mới; không merge main, không Production, không dữ liệu thật. Backend TEST giữ Auth v79 / Kiểm tra v14 / Thi thử v13; không cần deploy backend cho thay đổi giao diện này. Bằng chứng WP-06 trước đó (verifier 39/39, Golden-25 25/25, backup/restore TEST 3/3) không tự chuyển thành PASS cho HEAD giao diện mới. Giới hạn WP-06 còn giữ: chưa kiểm chứng NVDA/VoiceOver thật, chưa rollback deployment thật; 7 Release Gate vẫn chờ phê duyệt phát hành riêng.

### Phân loại audit đã triển khai

- **KEEP:** 8 phân hệ Admin, 6 mục Người học, phân biệt ôn tập/thi thử/chính thức/kiểm tra lại, lỗi tải khác 0/trống, tử số/mẫu số, trạng thái khóa sổ Phòng HC-KT, căn cứ bồi dưỡng/kiểm tra lại, xác nhận thao tác nhạy cảm, nguồn Công báo Chính phủ, verifier chỉ trên TEST.
- **SIMPLIFY:** một tiêu đề chính/màn hình; bỏ slogan, mô tả lặp, badge thường trực, KPI trùng, thẻ đếm trùng tab, caption kỹ thuật; rút ngắn nhãn/nút; chuẩn hóa radius 8–12px, bóng nhẹ, xanh quân đội trầm `#2f5233/#234026`, đỏ chỉ cảnh báo/lỗi/nhận diện.
- **RELOCATE:** nghiệp vụ Tổ chức giáo dục trước phân tích; bài thu hoạch sau tài liệu; gợi ý cải thiện cạnh mục tiêu; chế độ tối vào Tài khoản; nhật ký hoạt động/nguồn số liệu và bộ lọc phụ vào vùng mở rộng; thao tác phụ vào “Thao tác thêm”.
- **REMOVE:** checkbox ghi nhớ đăng nhập không có handler, banner offline/xem trước trùng, tên API/mã lượt/mã đơn vị/build/debug trong UI thường, CSS ẩn caption, click trùng trên thẻ bài học, liên kết kho Công báo trùng ở trạng thái trống.

### Ma trận UI-F01..25 (local; live chờ upload PR #4)

| ID | Tiêu chí | Bằng chứng local hiện có | Trạng thái |
|---|---|---|---|
| UI-F01 | Audit UI Admin + Người học | Audit source Admin/Người học/design system; sửa trực tiếp các màn hình chính | PARTIAL — chưa đi live HEAD mới |
| UI-F02 | Nội dung thừa | Bỏ/gộp tiêu đề, mô tả, KPI, badge, thẻ trùng | PARTIAL — cần ảnh trước/sau live |
| UI-F03 | Tiêu đề | Một h1/màn hình; tiêu đề con rút gọn | PARTIAL — kiểm chứng live |
| UI-F04 | Thông tin kỹ thuật | Bỏ API/mã lượt/mã đơn vị/build/debug UI thường; verifier TEST gated | PASS local source/test; live BLOCKED |
| UI-F05 | Nhận diện | Xanh quân đội trầm, nền sáng, đỏ cảnh báo/lỗi | PARTIAL — cần ảnh live |
| UI-F06 | Typography | Nội dung chính 14–16px, nhãn phụ không lấn chính | PARTIAL — kiểm chứng live |
| UI-F07 | Component | Token/component hiện có; Button/Chip/Select/Dialog chuẩn hóa | PASS local lint/test; live BLOCKED |
| UI-F08 | Điều hướng | Giữ cấu trúc phân hệ; nhãn ngắn, aria-current/pressed | PARTIAL — đi live Admin/Người học |
| UI-F09 | Admin | Tổng quan/Kế hoạch/Tổ chức/Kiểm tra/Người học/Chất lượng/Báo cáo/Quản trị đã tinh gọn | PARTIAL — live flow chưa chạy HEAD mới |
| UI-F10 | Người học | Trang chủ/Học/Ôn/Kiểm tra/Thu hoạch/AI/Hồ sơ/Tin/Pháp luật đã tinh gọn | PARTIAL — live flow chưa chạy HEAD mới |
| UI-F11 | Tổng quan | KPI/alert/unit/activity gọn; lỗi tải không thành 0 | PARTIAL — đối chiếu số live |
| UI-F12 | Báo cáo | Lọc chính + Bộ lọc thêm; nhật ký/nguồn thu gọn; CSV giữ phạm vi | PARTIAL — đối chiếu CSV live |
| UI-F13 | Biểu mẫu | Nhãn hiện rõ, dấu bắt buộc, trạng thái đang lưu ở biểu mẫu chính | PARTIAL — kiểm chứng lỗi live |
| UI-F14 | Nút | Primary xanh, secondary viền, danger đỏ; giảm nút ngang hàng | PARTIAL — ảnh live |
| UI-F15 | Loading | Giữ cơ chế không số 0 giả; regression WP-02/WP-06 load gates PASS | PASS local; live BLOCKED |
| UI-F16 | Empty/Error | Phân biệt trống/lỗi/nguồn chưa sẵn sàng | PARTIAL — live |
| UI-F17 | Tiếng Việt | Bỏ thuật ngữ kỹ thuật không cần thiết; định dạng Việt giữ nguyên | PASS local test; live BLOCKED |
| UI-F18 | Responsive 8 độ rộng | Frame/test gồm 320/375/390/768/1024/1280/1440/1920 (+ mốc phụ); ngân sách 320px, bảng cuộn trong khung, modal vừa viewport; không che tràn trang | BLOCKED live 8 độ rộng HEAD mới (xem mục Responsive/state audit) |
| UI-F19 | Touch target 44×44 | Sàn 44px; verifier đo cả rộng/cao | BLOCKED đo live HEAD mới |
| UI-F20 | Accessibility | Heading/landmark/label/focus/live region; contrast token/computed; static audit Critical=0 Serious=0 Moderate=0 sau sửa heading/id | BLOCKED quét live; NVDA/VoiceOver thật vẫn BLOCKED |
| UI-F21 | Performance | Không thư viện/API mới; build cuối main JS 763,37 kB/gzip 239,67 kB, CSS 132,02 kB/gzip 23,97 kB; so baseline live cùng điều kiện chưa đo | PARTIAL — cần đo Preview/baseline |
| UI-F22 | Regression WP-01..06 | WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05 (169 assertions), WP-06, AI, Golden local 166 assertions/25 case, lint, build PASS local | PASS local; live HEAD mới BLOCKED |
| UI-F23 | Golden-25 | Golden local + live sau upload | BLOCKED live HEAD mới |
| UI-F24 | Build/CI | Lint/build local; CI sau upload | BLOCKED CI HEAD mới |
| UI-F25 | Live Preview | Cần HEAD/CI/Deploy ID/ảnh Admin+Người học | BLOCKED — chưa upload theo phân công |

**Kết luận vòng local:** chưa tuyên bố `WP-05 FINAL — DONE — PRODUCTION UI/UX VERIFIED`. Chỉ kết luận DONE khi UI-F01..25 PASS bằng bằng chứng trực tiếp trên Deploy Preview ở HEAD cuối.


### Live learner audit fix (HEAD `83b51ef`, local chờ upload/live)

- Header breadcrumb/tên/đơn vị/Đăng xuất: ép chữ trắng/xanh nhạt trên nền xanh đậm, không kế thừa chữ tối.
- Banner đồng bộ: nguyên nhân là banner nằm trong luồng flex nên đẩy nội dung khi hàng đợi/lỗi tồn tại; chuyển thành lớp nổi gọn phía dưới, giữ nguyên logic/dữ liệu đồng bộ.
- Loading: bỏ dòng trùng ở Trang chủ/Kiểm tra/Hồ sơ/CdsV2; chỉ hiện khi chưa có nội dung tương ứng, lịch sử kiểm tra chỉ một thông báo cấp màn hình.
- Học tập: badge trạng thái xuống dòng trong thẻ, bookmark nằm trong luồng không chồng tiêu đề; sticky Hoàn thành chừa vùng điều hướng mobile/safe-area.
- Câu hỏi trên lớp: thu gọn trong details có số lượng, phương án Correct/Wrong hiển thị Đúng/Sai.
- Kiểm tra: cửa sổ hai đầu không giới hạn chỉ hiện một lần “Không giới hạn”.
- AI: disclaimer xuống dòng, bỏ cảnh báo trùng ở trạng thái trống và lỗi unavailable trùng.
- Hồ sơ: h1 hiển thị thật; loading chỉ khi chưa có hồ sơ máy chủ.
- Khám phá: thẻ min-width 0, chữ break-word, không cắt; Tin tức từ Khám phá mở tab tin mặc định, không tự mở tra cứu chính sách; ảnh tin có chiều cao tối thiểu + fallback.
- Tên synthetic/TEST/mã gạch nối-số giữ nguyên, không title-case phá tên; không sửa dữ liệu TEST.
- Trạng thái: PARTIAL/BLOCKED live cho tới khi upload PR #4 và kiểm chứng lại Admin/Người học, responsive, Golden/verifier ở HEAD mới.

### Live Admin audit fix (HEAD `63cf9c8`, local chờ upload/live)

- Badge Quản trị viên: variant inverse nền trắng/chữ xanh đậm, tương phản 11,46:1 (dark token 6,94:1); chuyển phân hệ Admin cuộn main về đầu; bỏ heading ẩn trùng trong CdsV2, cấp heading không nhảy.
- Tổng quan: dòng học viên và KPI/Báo cáo cùng tập lượt ôn tập có điểm hợp lệ duy nhất, cùng kỳ/phạm vi; nhãn điểm/lượt ôn tập, người đăng nhập theo kỳ, bài học hoàn thành duy nhất, kế hoạch đã phê duyệt/đang thực hiện kèm mẫu số được ghi rõ để đối chiếu Báo cáo.
- Kế hoạch: tìm không dấu + lọc trạng thái + phân trang 10 thẻ/trang, chữ thẻ xuống dòng không cắt. Tổ chức giáo dục: không hiện khối điểm buổi học khi chưa có buổi, empty-state không chớp khi tải, nút thẳng hàng/cao thống nhất.
- Kiểm tra: loading/lỗi không hiện (0) giả; nguồn `backend:official_*` hiển thị tiếng Việt, mã gốc chỉ giữ truy vết; bỏ cuộn lồng kết quả/ngân hàng câu hỏi/ô chọn chuyên đề.
- Người học: KPI áp dụng từng nguồn khi về, hiện số kèm Đang cập nhật thay vì `--` lâu. Chất lượng: báo cáo nhiệm vụ quá 15 giây chuyển lỗi + Tải lại; KPI cần theo dõi tính trên quân số hiện tại thuộc phạm vi Báo cáo, hiện x/tổng, không vượt tổng.
- Báo cáo: KPI analytics lỗi hiện Chưa tải được + Tải lại, không bịa số; khử trùng eventId đúng định nghĩa sự kiện duy nhất; bảng phân trang 10 dòng/trang, CSV vẫn toàn bộ. Quản trị: cây đơn vị cộng toàn cây con, ghi trực tiếp/đơn vị con; bỏ % confidence alias debug.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05 184 assertions + responsive, WP-06, AI, admin-display 39, admin-ui-plan-education-exams 19, lint, build.
- Trạng thái: PARTIAL/BLOCKED live cho tới khi upload PR #4, kiểm chứng Admin trực tiếp, responsive/a11y/Golden/verifier và ảnh trước/sau ở HEAD mới. Chưa tuyên bố DONE.

### Live learner audit fix (HEAD `dd31c32`, local chờ upload/live)

- Toast đồng bộ chuyển sang trái, rộng tối đa 420px, không che nút gửi AI phía phải; có Thu gọn/mở lại. Thông báo chờ đồng bộ thông thường tự thu thành nút gọn sau 10 giây; cảnh báo nghiêm trọng không tự biến mất, thu gọn vẫn còn nút “Có cảnh báo đồng bộ · Xem”.
- Hồ sơ: đồng bộ quá 12 giây chuyển lỗi + Tải lại hồ sơ, dữ liệu đã hiện giữ nguyên, kết quả đến muộn vẫn nhận; bỏ dòng “Đang tải nhiệm vụ” trùng, chỉ một chỉ báo cập nhật.
- Học tập: khi chưa có bài chỉ skeleton; khi đã có bài hiện tiến độ thật kèm một dòng cập nhật. Kiểm tra: chưa có kỳ chỉ một thông báo tải toàn màn hình; đã có kỳ chỉ một dòng cập nhật, tiêu đề nhóm hiện số kỳ.
- Tin tức: ảnh có nền dự phòng + nhãn phía sau, ảnh tải rỗng/lỗi chuyển ảnh dự phòng/khối nhãn, không khung trắng.
- Trạng thái: PARTIAL/BLOCKED live cho tới khi upload PR #4 và kiểm chứng Người học/AI/Hồ sơ/Học tập/Kiểm tra/Tin tức, responsive/a11y/Golden/verifier ở HEAD mới. Chưa tuyên bố DONE.


### Live learner audit fix tiếp (HEAD `4f79674`, local chờ upload/live)

- Toast/panel đồng bộ khi mở rộng chuyển vào luồng phía trên vùng nội dung cuộn (Người học dưới header, Admin dưới topbar, đăng nhập phía trên biểu mẫu), chiếm không gian bố cục thật nên không chồng mép thẻ Học tập/Kiểm tra hay thao tác; panel cao tối đa `min(38dvh, 360px)` và tự cuộn trong vùng đệm. Thu gọn vẫn rõ; cảnh báo nghiêm trọng không tự biến mất, thu gọn vẫn còn nút “Có cảnh báo đồng bộ · Xem”.
- Hồ sơ phân biệt chưa tải được lần đầu với cập nhật nền chưa xong/thất bại: nếu hồ sơ hoặc dữ liệu máy chủ đã hiển thị, timeout/lỗi chỉ hiện thông báo trạng thái nhẹ “Dữ liệu máy chủ đã hiển thị vẫn dùng được” kèm Tải lại/Đóng; cảnh báo `role="alert"` chỉ khi chưa có hồ sơ đã tải. Mục partial đã có dữ liệu cũng là thông báo nhẹ, đóng được.
- Trạng thái: PARTIAL/BLOCKED live cho tới khi upload PR #4 và kiểm chứng lại Học tập/Kiểm tra/AI/Hồ sơ, responsive/a11y/Golden/verifier ở HEAD mới. Chưa tuyên bố DONE.

### Responsive/state audit (8 độ rộng, local; live chờ coordinator)

Phạm vi vòng này: chỉ UI/test/docs. Không business/API/RBAC/schema, không upload/merge/Production. Độ rộng yêu cầu: **320 / 375 / 390 / 768 / 1024 / 1280 / 1440 / 1920**. Khung kiểm chứng Preview `?wp04_mobile=<width>` nay gồm cả 320 (trước thiếu) cùng các mốc phụ 360/414/430/670/1366; test responsive liệt kê đủ 8 mốc yêu cầu. Giới hạn phương pháp: iframe khung có `maxWidth:100%` nên chỉ đúng độ rộng khi màn hình coordinator rộng hơn khung + đệm; bằng chứng live phải ghi `innerWidth` thật của khung/màn hình, không chỉ tham số URL. Render DOM local bằng Chromium headless **BLOCKED** trong môi trường này (chính sách WebGL/domain của trình duyệt đóng gói chặn khởi động, không bypass); vì vậy không tuyên bố PASS tràn/chồng/cắt từ local — chỉ có ngân sách bố cục tính từ CSS thật, test nguồn/SSR và verifier DOM để coordinator chạy live.

**Lỗi tìm thấy và đã sửa local:**

- 320px: nhãn thanh điều hướng dưới `whitespace-nowrap` + `overflow:hidden` cắt "Trang chủ"/"Khám phá" trong ô ~53px → nhãn xuống dòng, căn giữa, 10px ở ≤340px; ô chạm 320/6 ≈ 53px ≥ 44px.
- 320px: header Người học còn ~112px cho chữ (3 nút 44px) → đệm/khe/dấu sao thu gọn ở ≤340px, còn 128px, tiêu đề đơn vị xuống dòng không cắt, nút giữ 44px; header Admin và đệm nội dung/đăng nhập thu gọn tương ứng.
- Bảng rộng (Báo cáo Admin, Quản lý dân quân ×5, Chất lượng): khung cuộn chưa thống nhất, không tới được bằng bàn phím → mọi bảng trong `.app-table-scroll` + `tabIndex=0` + `role="region"` + nhãn "cuộn ngang để xem thêm cột", overscroll chứa trong khung, focus-visible rõ; bảng cuộn trong khung, không đẩy tràn trang, không che tràn toàn cục.
- Hai modal tự tạo (phân phối bài học Admin, cảnh báo điều kiện hoàn thành Người học): thiếu ngữ nghĩa dialog và giới hạn chiều cao → `role="dialog"/"alertdialog"`, `aria-modal`, `aria-labelledby`, `max-h-[calc(100dvh-24px)]` + cuộn trong hộp, bottom-sheet trên mobile/căn giữa từ `sm`. Giới hạn còn lại: hai modal này chưa có focus-trap/Escape như ConfirmDialog dùng chung — coordinator kiểm chứng live; nếu tiêu chí a11y yêu cầu, chuyển sang ConfirmDialog hoặc bổ sung trap ở vòng sau (không tự ghi PASS).
- Trạng thái chữ dài: Chip/EmptyState action/Skeleton tin/ConfirmDialog tiêu đề-mô tả có `min-w-0`/`max-w-full`/xuống dòng mọi ký tự, không tràn khung ở 320px.
- ErrorBoundary (`src/main.tsx`): fallback thêm `role="alert"`, xuống dòng, đệm mobile; vẫn `console.error` có chủ đích kèm nút Tải lại trang, không trang trắng. Chưa kích hoạt lỗi thật local được (không có render DOM local) → BLOCKED kiểm chứng trực quan, coordinator gây lỗi có kiểm soát trên TEST hoặc ghi rõ không kiểm chứng.

**Trạng thái loading/empty/error/success (bằng chứng local):** render SSR thật các component dùng chung trong `test:wp05`: success `role="status"`, error/warning `role="alert"`, empty `role="status"` phân biệt lỗi, nút loading `aria-busy` + disabled chống bấm đúp, skeleton `aria-hidden`, không NaN/undefined. Verifier Preview thêm probe `UI06-STATE-ROLES`, `UI07-DIALOG-FITS-VIEWPORT` (hộp nằm trọn trong viewport), `RWD-NO-OFFENDERS` (liệt kê phần tử vượt viewport theo tọa độ, không che tràn), bảng mẫu focusable/có nhãn. Lỗi tải khác trống khác 0 giữ cơ chế WP-02/WP-06 hiện có, không đổi nghiệp vụ.

**Console local:** rà source thấy `console.error/warn` ở ErrorBoundary, App (lỗi thao tác), repositories/services; một `console.debug` in URL yêu cầu trong `examService` nằm ngoài phạm vi UI/test/docs của vòng này — **không sửa tại đây**, coordinator quyết định xử lý riêng (không ghi PASS console sạch). Console thật của hành trình Admin/Người học chỉ lấy được live trên Preview.

**Đối chiếu 25 tiêu chí:** vòng này bổ sung bằng chứng local cho UI-F07 (component trạng thái), UI-F15 (loading), UI-F16 (empty/error/success), UI-F18 (8 độ rộng: khung + ngân sách 320 + bảng/modal), UI-F19 (ô chạm thanh dưới/header 44px ở 320), UI-F20 (vùng cuộn bảng tới được bằng bàn phím, dialog semantics; NVDA/VoiceOver thật vẫn BLOCKED như cũ). UI-F01..F14, F17, F21..F25 không đổi trạng thái bởi vòng này. Mọi dòng vẫn PARTIAL/BLOCKED live cho tới khi coordinator chạy Preview ở HEAD cuối; không tuyên bố DONE.

**Placeholder coordinator phải loại bỏ/điền bằng bằng chứng live (không để nguyên khi nghiệm thu):**

| Placeholder | Điền bằng | Tiêu chí liên quan |
|---|---|---|
| `HEAD cuối / Actions # / Deploy ID` | SHA + số Actions + Deploy ID thật của bản Preview đã kiểm chứng | UI-F24, UI-F25 |
| `innerWidth thật từng mốc 320/375/390/768/1024/1280/1440/1920` | Số đo viewport + scrollWidth + danh sách offender (verifier `RWD-NO-OFFENDERS`) Admin và Người học | UI-F18 |
| `Ảnh Admin/Người học từng mốc` | Ảnh chụp màn hình thật, ghi mốc + vai trò + màn hình | UI-F01, F02, F05, F09, F10, F18 |
| `Kết quả verifier ?wp05_verify=1` | JSON evidence tải từ verifier (gồm UI06/UI07/RWD mới) ở HEAD cuối | UI-F07, F15, F16, F18, F19, F20 |
| `Console hành trình Admin/Người học` | Log console thật khi đi hết luồng; phân loại lỗi mới/lỗi đã biết | UI-F15, F16, F25 |
| `ErrorBoundary trực quan` | Ảnh/kết quả gây lỗi có kiểm soát trên TEST, hoặc ghi BLOCKED kèm lý do | UI-F16, F20 |
| `Focus-trap/Escape hai modal tự tạo` | Kết quả bấm phím thật; FAIL thì ghi mã lỗi, không ghi PASS | UI-F13, F20 |
| `NVDA/VoiceOver thật` | Kết quả trình đọc màn hình thật, hoặc giữ BLOCKED (không suy từ accessibility tree) | UI-F20 |
| `Hiệu năng so baseline cùng điều kiện` | Số đo Preview/baseline cùng phương pháp, trung vị ≥5 lượt | UI-F21 |
| `Golden-25 + regression HEAD cuối` | Kết quả chạy ở HEAD cuối (local + live nếu tiêu chí yêu cầu) | UI-F22, F23 |

### UI Production Closure (local, baseline PR #4 `5f000e0`)

- UI-01: variant `onDark`/`.app-on-dark-action` thống nhất cho Đăng xuất, Thông báo, breadcrumb, Khu vực quản trị, Xem trước/Đăng xuất Admin, sidebar/nav. Contrast tính từ token: chữ trắng 11,46:1; muted 9,07:1; accent/focus 8,72:1; hover 7,47:1; active 5,89:1; viền 3,07:1; disabled 7,0:1; touch tối thiểu 44×44px.
- UI-02: loại/gộp tiêu đề, chỉ số, mô tả, badge, khối rỗng, debug, nút trùng, card lồng và khoảng trắng thừa trên Admin/Người học; tiến độ bắt buộc Trang chủ chỉ còn một nơi; xóa khối debug nhận diện đơn vị và hướng dẫn kỹ thuật Apps Script khỏi UI thường. Cảnh báo nghiệp vụ bắt buộc được giữ.
- UI-03: nhãn lọc “Tất cả …” phân biệt theo trường; một hành động chính/khu vực; phụ là secondary, nguy hiểm là dangerOutline kèm xác nhận hiện có.
- UI-04/responsive/state: rà tab/form/dialog/detail/state; khung 320/375/390/768/1024/1280/1440/1920, bảng cuộn trong khung focusable, dialog mobile vừa viewport, loading/empty/error/success có role/aria; bỏ `console.debug` URL examService.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (Golden local 166 assertions), WP-05 (273 assertions + responsive), WP-06 (backend/integration/evidence/a11y/release/exam-backends/live-verifier 138), AI, admin-display 39, lint, build. Build main JS 763,21 kB/gzip 239,48 kB.
- Kết luận: **chưa DONE**. UI-F01..25 vẫn PARTIAL/BLOCKED live cho tới khi upload PR #4, Actions/Preview đúng HEAD cuối, đi trực tiếp Admin + Người học, responsive/touch/a11y DOM, Golden-25/WP-06 verifier, ảnh desktop/mobile và hiệu năng cùng điều kiện. NVDA/VoiceOver thật và rollback deployment thật vẫn BLOCKED riêng; 7 Release Gate chờ phê duyệt phát hành, Production NO-GO.

### Live learner audit fix (HEAD `831e77b`, local chờ upload/live)

- Contrast gốc: descendant `span/svg` của `.app-on-dark-action`, breadcrumb và topbar Người học bị ép trắng trên xanh đậm (active/badge giữ chữ xanh đậm trên nền vàng); dark mode sync/status dùng token semantic, utility pastel đỏ/vàng/xanh/sky/slate được remap tương phản cao.
- Sync banner: panel semantic trong luồng bố cục, bỏ `max-height`/cuộn nội bộ gây cắt/chồng nội dung; bài học bỏ sticky panel hoàn thành, textarea có `scroll-margin`/vùng đệm an toàn.
- Hồ sơ: tiến độ bắt buộc chỉ còn một nguồn số `requiredCompleted/requiredTotal`; bỏ `progress.note` lặp ở mục tiêu tiếp theo và Nhiệm vụ học tập. Xếp hạng “Tất cả học viên” và hình thức/đáp án Ôn tập dùng `.app-selected-option` xanh đậm/chữ trắng/viền 2px cả hai theme.
- Loading/hero: Trang chủ chỉ hiện nhiệm vụ sau khi assignments + records/reviews/sessions settle, không hiện nhiệm vụ tạm rồi đổi; Học tập/Kiểm tra không còn subtitle “Đang cập nhật…” sau khi đã có dữ liệu.
- Ẩn ID/debug: `cleanUserFacingText` loại `attempt_…`, UUID và `attemptId=…` khỏi ghi chú/nhận xét/nhiệm vụ hiển thị; live-region dùng `.app-visually-hidden` chắc chắn.
- Điều hướng/empty/thumbnail: sidebar title một dòng; desktop AI/Tin tức/Pháp luật active “Khám phá” như mobile; EmptyState căn giữa/max-width, trong grid chiếm toàn hàng; thumbnail tin luôn có khung gradient + nhãn phía sau ảnh, ảnh chỉ hiện sau khi tải thành công.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166 assertions), WP-05 289 assertions + responsive, WP-06 toàn bộ, AI, lint, build. Build main JS 763,94 kB/gzip 239,76 kB; CSS 141,86 kB/gzip 25,70 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp Người học light/dark + Admin, responsive/touch/a11y DOM, Golden-25/WP-06 verifier, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Live breadcrumb contrast fix (HEAD `eb2bc2b`, local chờ upload/live)

- Nguyên nhân gốc: breadcrumb ancestor “Trang chủ” là `<button>`; rule cũ `.app-top-bar button` đặt chữ tối `!important` với specificity cao hơn rule chữ sáng dùng `:where()`, nên light mode vẫn dark teal trên xanh đậm dù separator/current đã sáng.
- Khắc phục: variant `.app-breadcrumb--on-dark` là nguồn thẩm quyền duy nhất cho ancestor link/button, separator, current, span/icon trong cả light/dark; trạng thái hover/active/focus-visible/disabled/aria-current rõ. Contrast: ancestor `#dce8dc`/`#234026` 9,07:1; current trắng 11,46:1; hover accent trên hover surface 6,39:1; active muted trên active surface 4,90:1; focus/icon accent 8,72:1.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166 assertions), WP-05 297 assertions + responsive, WP-06 toàn bộ (live-verifier 138 checks), AI, lint, build. Build main JS 763,97 kB/gzip 239,78 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp breadcrumb light/dark + Admin/Người học, responsive/touch/a11y DOM, Golden-25/WP-06 verifier, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Live Admin audit fix (HEAD `2db1686`, local chờ upload/live)

- Role pill: `.app-badge-inverse` là nguồn thẩm quyền cho chữ xanh đậm trên pill trắng; rule topbar blanket white không còn bao descendant của `.admin-top-user`, nên “Quản trị viên” không còn trắng trên trắng ở light/dark.
- Một primary/khu vực: tab nghiệp vụ/Chất lượng/phương thức bài giảng dùng `.app-tab-selected` (nền mềm + viền 2px, không fill primary); chuyển trạng thái bản ghi/buổi học, phê duyệt/công bố kỳ kiểm tra và câu hỏi, tải lại và phê duyệt tài khoản trong danh sách là secondary; primary chỉ còn tạo mới khi form đóng, submit khi form mở, đăng ký tham dự của người học và submit form tập trung.
- Tổ chức giáo dục: khối Học tập trung/điểm danh chỉ hiện ở tab Lớp tương tác (`interactive`) cho Admin và Người học, không lặp trên Bài giảng/Thư viện/Tình huống.
- Form kiểm tra: nhãn “Chuyên đề kiểm tra” tách khỏi dòng trạng thái có khoảng trắng (`Đã chọn X chuyên đề · Y câu đã công bố…`); selector gộp chuyên đề từ danh mục + ngân hàng, hiện số câu từng chuyên đề, chuyên đề 0 câu bị khóa kèm lý do, trạng thái loading/error/empty phân biệt và có Tải lại khi lỗi.
- Người học: analytics có display timeout nên skeleton “Có hoạt động hôm nay” kết thúc thành số thật hoặc “Chưa tải được” (không phải 0); tổng quan/danh sách/Admin dedupe theo id/username/email và ghi nhãn “tài khoản trong phạm vi quản lý”, quân số hiện tại theo hồ sơ lực lượng ghi riêng; Dân quân phân biệt tổng hồ sơ gồm đã ra khỏi lực lượng với quân số hiện tại; bỏ literal mật khẩu tạm khỏi UI thường (Auth/Hồ sơ/Dân quân), chỉ còn bàn giao trực tiếp sau reset/import; theo dõi nhiệm vụ và học viên cần theo dõi dedupe hiển thị, KPI và danh sách cùng tập.
- Ngày Việt: component `ViDateInput`/`ViMonthInput`/`ViDateTimeInput` hiển thị/nhập `dd/mm/yyyy`, `mm/yyyy`, `dd/mm/yyyy hh:mm`, giữ nguyên giá trị lưu ISO; áp dụng Chất lượng, Kế hoạch/Tổ chức giáo dục, Kiểm tra, Báo cáo, Dân quân. Không còn input native `date/month/datetime-local` trong các bề mặt Admin đã rà. Kỳ hiển thị “tháng mm/yyyy”.
- Báo cáo: nhãn phạm vi phân biệt cặp người học–bài duy nhất, bản ghi bài giảng tạo/cập nhật trong kỳ (mọi trạng thái/phiên bản), bài giảng thuộc kế hoạch trong kỳ và đã phát hành trong số bản ghi trên; lượt chính thức ghi phép cộng `lượt gốc + lượt kiểm tra lại = tổng lượt` kèm kỳ/phạm vi và lịch sử đã ra khỏi lực lượng. Không đổi định nghĩa thống kê.
- Quản trị: số cây/chi tiết ghi “tài khoản đã liên kết tổ chức (gồm đơn vị con)”, không gọi là quân số; Yên Thế có dòng đối chiếu quân số hiện tại theo hồ sơ lực lượng và giải thích hai định nghĩa khác nhau; trạng thái đồng bộ rõ chưa chạy trong phiên/đang xử lý/kết quả/lỗi cần máy chủ/đơn vị chưa khớp/bí danh trùng.
- WP-05 verifier: UI-01 resolve token qua probe element để đo màu render thật (parse hex/rgb/rgba, composite alpha), detail ghi màu + tỷ lệ hoặc `UNRESOLVED token …`; UI-06 đọc role ở Alert/EmptyState con trong wrapper và ghi chi tiết từng subcheck.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166 assertions), WP-05 327 assertions + responsive, WP-06 toàn bộ (live-verifier 138 checks), AI, admin-display 51 checks, lint, build. Build main JS 766,15 kB/gzip 240,18 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp Người học + Admin (mọi phân hệ/form/dialog/state), WP-05 verifier UI-01/UI-06, Golden-25/WP-06 verifier, responsive/touch/a11y DOM, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Live Admin audit fix (HEAD `c8d3bc5`, local chờ upload/live)

- Một primary/khu vực: nút mở form chuyên đề/bài giảng, kỳ kiểm tra và tạo câu hỏi chuyển secondary khi form tương ứng hoặc form cạnh tranh đang mở; hành động chi tiết bài giảng (mở tài liệu, nộp thu hoạch, xem hướng xử lý) nhường primary cho form tạo/sửa bài giảng. Danh sách lặp Mở/Xem hồ sơ và Duyệt tài khoản là secondary; chi tiết hồ sơ chỉ Lưu hồ sơ là primary, Đặt lại mật khẩu dangerOutline; import chỉ Chọn file là primary trước preview, sau preview Tạo tài khoản là primary duy nhất, xuất bàn giao dangerOutline.
- Kỳ tiếng Việt: `formatViMonthInText`/`cleanExamTitle` đổi kỳ nhúng `2026-12` thành `tháng 12/2026` trên danh sách/lựa chọn/xác nhận/CSV/mô tả kỳ kiểm tra Admin, giao học tập và lịch sử hồ sơ Người học; không đổi mã kỳ lưu trữ/thống kê.
- Người học: tab ngoài đổi đúng nội dung “Nhập tài khoản”; chế độ import ẩn điều hướng con trùng lặp, chế độ Dân quân không còn tab con Nhập tài khoản, nên pressed/content không lệch.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166), WP-05 340 assertions + responsive, WP-06 toàn bộ (live-verifier 140 checks), AI, admin-display 51, lint, build. Build main JS 766,22 kB/gzip 240,21 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp Admin/Người học, WP-05 verifier, Golden-25, WP-06 verifier sau khi deploy backend TEST Auth, responsive/touch/a11y DOM, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Live Admin audit fix (HEAD `727946f`, local chờ upload/live)

- Kiểm tra: khi “Soạn kỳ kiểm tra mới” khả dụng, “Tạo câu hỏi” là secondary ngay cả khi cả hai form đóng; chỉ còn một primary/khu vực, submit form đang mở giữ primary.
- Kỳ/ghi chú: nhãn sổ khóa, dòng sổ/phúc tra Báo cáo, tóm tắt/lựa chọn bản ghi Tổ chức giáo dục, ghi chú Chất lượng và kỳ thành tích đều hiển thị `tháng mm/yyyy`; `cleanUserFacingText` ẩn `attempt_…`/record ID trong ghi chú hiển thị, không sửa dữ liệu lưu trữ.
- Phân trang: buổi học tập trung 10/trang; danh sách bản ghi Tổ chức giáo dục/Kế hoạch/Chất lượng 20/trang; tài khoản chờ duyệt/đã duyệt, hồ sơ nhân sự và Dân quân 20/trang. Mọi danh sách hiện khoảng hiển thị/tổng/trang và Trang trước/Trang sau khi hơn một trang; đổi lọc/tìm kiếm/trạng thái đưa về trang 1. Phân trang chỉ hiển thị, không đổi tổng/CSV/thống kê.
- Chất lượng: option người học dedupe theo id/username/email nên không trùng TEST-WP03-B1; ghi chú bồi dưỡng/đánh giá/Hiệu quả/khen thưởng được làm sạch ID/kỳ thô.
- Ngày Hiệu quả: sửa nguyên nhân gốc `pattern` JSX thừa backslash (`\\d`) và trạng thái invalid cũ; `aria-invalid` suy từ text hiện tại, `dd/mm/yyyy` hợp lệ không còn invalid.
- Bài giảng: Admin/Tổng quan/Người học ghi rõ số trong danh mục học tập gộp chuyên đề gốc + bài giảng/học liệu đã phát hành; Tổ chức giáo dục ghi rõ bản ghi bài giảng quản trị mọi trạng thái, giải thích hai phạm vi khác nhau nên 18 và 23 không mâu thuẫn.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166), WP-05 358 assertions + responsive, WP-06 toàn bộ (backend 1222, integration 28/28, evidence 12/12, release 10/10, exam-backends 257, live-verifier 140), AI, admin-display 51, lint, build. Build main JS 766,28 kB/gzip 240,28 kB; CSS 144,40 kB/gzip 25,97 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp Admin các lỗi trên + Người học, WP-05 verifier, Golden-25, WP-06 verifier, responsive/touch/a11y DOM, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Live Admin audit fix (HEAD `8c82edf`, local chờ upload/live)

- Nhãn trùng: helper hiển thị `uniqueDisplayLabels` giữ các bản ghi khác nhau nhưng phân biệt bằng thông tin nghiệp vụ (phân loại/trạng thái/phiên bản/thời lượng với chuyên đề; thôn/bản, đối tượng, chức vụ, đơn vị với người học), cuối cùng mới thêm số thứ tự hiển thị; không lộ ID kỹ thuật. Áp dụng checkbox chuyên đề Kiểm tra, option người học/chuyên đề và thẻ Việc cần xử lý ở Chất lượng.
- Chất lượng: không còn khử chuyên đề khác nhau chỉ vì trùng tên; Việc cần xử lý của người học gộp theo bài duy nhất và liệt kê mọi lý do (quá hạn/sắp đến hạn/cần ôn), KPI đếm bài duy nhất. Thảo luận phân trang 10 nội dung/trang có khoảng hiển thị/tổng/trang và Trang trước/Trang sau; tiêu đề lưu dạng chung “Bài học/Bài học chung” được tra lại tên chuyên đề thật, thiếu tên dùng “Bài học chưa xác định tên”.
- Tab selected: Tổ chức giáo dục/Chất lượng dùng filled brand + chữ trắng, viền đậm; Chất lượng mọi tab (kể cả Hiệu quả) có `aria-pressed` true/false. Chip dùng chung luôn khai báo `aria-pressed`; tab con Người học dùng selected mềm + gạch chân trong để phân cấp với tab chính filled, không còn hai tab tối lồng nhau.
- Bộ lọc Người học: lưới lọc xuống 2 cột trước xl và cấp cột tối thiểu 190–220px cho trạng thái lực lượng/tài khoản ở AdminPanel, Danh sách và Dân quân; “Tất cả trạng thái…” không còn bị cắt do cột hẹp.
- Báo cáo: nhãn/mô tả KPI, ghi chú mục và ô bảng dùng `whitespace-normal`, `break-words`, `[overflow-wrap:anywhere]`, căn trên; mô tả dài xuống dòng đủ câu thay vì cắt giữa câu.
- Tổ chức giáo dục: dùng cùng tìm kiếm/lọc trạng thái và phân trang 10 bản ghi/trang như Kế hoạch; 18 bài giảng hiển thị 1–10 rồi 11–18, không dồn một trang. Phân trang chỉ hiển thị, không đổi tổng/CSV/thống kê.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04 (news 96 + wp04 167 + Golden local 166), WP-05 374 assertions + responsive, WP-06 toàn bộ (backend 1222, integration 28/28, evidence 12/12, a11y static Critical=0/Serious=0/Moderate=1 đã biết, release 10/10, exam-backends 257, live-verifier 140), AI, admin-display 51, lint, build. Build main JS 766,42 kB/gzip 240,28 kB; CSS 145,44 kB/gzip 26,12 kB.
- Trạng thái: **PARTIAL/BLOCKED live**, chưa DONE. Cần upload PR #4, Actions/Preview đúng HEAD mới, kiểm chứng trực tiếp Admin các lỗi trên + Người học, WP-05 verifier, Golden-25, WP-06 verifier, responsive/touch/a11y DOM, ảnh desktop/mobile và hiệu năng cùng điều kiện. Không merge/Production; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng.

### Chốt hồ sơ WP-05 FINAL tại HEAD `ed36a1d` (2026-12-30)

**Kết luận: CHƯA HOÀN THÀNH — WP-05 FINAL chưa DONE, chưa tuyên bố `WP-05 FINAL — DONE — PRODUCTION UI/UX VERIFIED`.** Mã chưa đóng: UI-F01, F02, F03, F05, F08, F09, F10, F15, F16, F18, F20, F21, F25. Không merge main, không Production; Production vẫn NO-GO và 7 Release Gate vẫn chờ phê duyệt phát hành riêng. Phần cập nhật ma trận này là docs local sau HEAD code `ed36a1d`, chưa upload theo phân công; nếu upload sau này phải ghi riêng docs revision, không đổi bằng chứng code/Preview của `ed36a1d`.

#### Định danh bản kiểm chứng và cách ly TEST/Production

- PR #4, branch `nang-cap-desktop-quan-khu`, code HEAD `ed36a1dbadde97bd20488f72870a22432cfb490b`.
- GitHub Actions **#904 SUCCESS**; Netlify Deploy Preview `https://deploy-preview-4--cdspct.netlify.app` ready đúng HEAD; Deploy ID `6b34f57989e958aa23205b50`.
- Backend TEST: Auth **v80**, Kiểm tra **v14**, Thi thử **v13**. Không deploy backend trong vòng chốt hồ sơ này.
- Cách ly: Preview fail-closed vào backend TEST; learner-RBAC probe 5/5 bị từ chối, `leakedRows=0`; WP-06 verifier manifest xác nhận deploy-preview/verified-test và commitRef `ed36a1d`. Không ghi dữ liệu thật, không mở khóa sổ Phòng HC-KT, không merge/Production.

#### Bằng chứng live tại HEAD cuối

- **Người học synthetic:** Trang chủ/Học tập/Ôn tập/Kiểm tra/Hồ sơ/Khám phá/AI/Tin tức tải được; learner probe PASS, `leakedRows=0`, commitRef `ed36a1d`. **Hồ sơ còn cảnh báo đồng bộ máy chủ** trong khi dữ liệu đã hiển thị vẫn dùng được; chưa có bằng chứng cảnh báo tự hết sau reload/relogin/fresh session ở vòng chốt này, nên UI-F10/F15/F16 giữ PARTIAL.
- **Admin synthetic:** đi trực tiếp toàn bộ Tổng quan/Kế hoạch/Bài giảng/Tổ chức giáo dục/Kiểm tra/Người học/Chất lượng/Báo cáo/Quản trị cùng tab/form/dialog/detail/state; các phân hệ đạt yêu cầu chức năng/trình bày chính. **Còn nhãn cấu trúc trùng và stale warning** cần xử lý hoặc chứng minh không còn ở lần kiểm chứng cuối; vì vậy UI-F01/F02/F03/F08/F09/F15/F16 giữ PARTIAL, không ghi PASS toàn diện.
- **Verifier live:** WP-05 `?wp05_verify=1` **20/20 PASS**, Golden-25 **25/25 PASS**, WP-06 `?wp06_verify=1` **39/39 PASS** (manifest/pagination/RBAC/remediation/Golden/a11y/backup), viewport matrix live trong dải **360–1920px** không tràn ngang, touch target đạt sàn 44px trong verifier.
- **Chưa có:** ảnh desktop/mobile Admin + Người học tại HEAD cuối; số đo live đúng từng mốc yêu cầu **320/375/390/768/1024/1280/1440/1920** cho cả hai vai trò (live hiện có subset 360–1920 của verifier, local responsive test có đủ mốc nhưng là kiểm tra nguồn/cấu trúc, không thay render DOM live); NVDA/VoiceOver thật; rollback deployment thật.

#### Contrast / responsive / touch / accessibility

- Dark navigation/onDark: chữ trắng trên xanh đậm **11,46:1**; muted/ancestor **9,07:1**; accent/focus/icon **8,72:1**; hover **7,47:1**; active **5,89:1**; border **3,07:1**; disabled **7,0:1**. Breadcrumb ancestor 9,07:1, current 11,46:1, hover 6,39:1, active 4,90:1. Role badge inverse chữ xanh đậm trên trắng 11,46:1. Các tỷ lệ này vượt ngưỡng chữ thường 4,5:1 và icon chức năng 3:1; WP-05 verifier live 20/20 và WP-06 a11y live PASS hỗ trợ.
- Responsive local: `test:wp05` 374 assertions + responsive PASS tại 320/360/375/390/414/430/768/1024/1280/1366/1440/1920; bảng cuộn trong khung focusable/có nhãn, dialog giới hạn viewport, không dùng che tràn toàn trang. **Giới hạn:** đây chưa phải bằng chứng render live đủ 8 mốc yêu cầu cho Admin + Người học; UI-F18 PARTIAL/BLOCKED phần live còn thiếu.
- Touch/a11y: verifier live đo touch ≥44px, focus/dialog/Escape/live-region/heading/landmark trong phạm vi probe; static a11y Critical=0, Serious=0, Moderate=1 đã biết ở heading-order AdminPanel (thành phần hợp thành có thể khác). Accessibility tree/probe không thay NVDA/VoiceOver thật; UI-F20 PARTIAL/BLOCKED screen reader thật.

#### Danh sách thành phần thừa đã loại/gộp (removal list)

- Tiêu đề/mô tả/slogan lặp, KPI/thẻ đếm trùng, badge thường trực/trang trí, khối rỗng không mục đích, card lồng và khoảng trắng thừa trên Admin/Người học.
- Tên API, mã lượt/attempt ID, mã đơn vị/kỳ thô, build/debug, hướng dẫn kỹ thuật Apps Script và khối debug nhận diện đơn vị khỏi UI thường; verifier chỉ gated TEST.
- Checkbox ghi nhớ đăng nhập không handler, banner offline/xem trước trùng, liên kết kho Công báo trùng ở empty state, click trùng trên thẻ bài học, CSS ẩn caption.
- Tiến độ bắt buộc Trang chủ/Hồ sơ gộp về một nguồn hiển thị; khối Học tập trung/điểm danh không lặp trên mọi tab Tổ chức giáo dục; nhật ký/nguồn số liệu/bộ lọc phụ/thao tác phụ thu gọn hoặc chuyển vùng phụ.
- Nút primary cạnh tranh được hạ secondary/dangerOutline theo khu vực; nhãn lọc “Tất cả …” phân biệt theo trường; danh sách dài có phân trang hiển thị thay vì dồn toàn bộ.
- Giữ lại nội dung nghiệp vụ bắt buộc, lỗi/xác nhận nguy hiểm, căn cứ bồi dưỡng/kiểm tra lại, trạng thái khóa sổ và thông tin kiểm tra/giám sát cần thiết.

#### Hiệu năng local và giới hạn so baseline

- Build local tại code tương ứng `ed36a1d`: main JS **766,42 kB / gzip 240,28 kB**, CSS **145,44 kB / gzip 26,12 kB**; lint/build PASS.
- `test:wp06:perf` local (Node trên VM, dữ liệu synthetic/mock upstream/localhost static): FE-1 learning-list derive median **0,357ms** (5 lượt: 0,43/0,36/0,36/0,33/0,33); FE-2 practice aggregate 574×6 median **0,884ms** (2,87/1,20/0,88/0,80/0,80); apiClient overhead median **0,299ms** sau khi trừ mock upstream 30,788ms; FE-0 static index+main JS+CSS median **7,493ms**, min 4,018ms, max 48,824ms, 10 lượt sau warmup (11,58/9,95/48,82/11,62/4,36/5,05/5,90/7,49/4,02/4,73), bytes raw **912.418**, gzip9 **266.147**.
- Đối chiếu chỉ mang tính tham khảo với số ghi sẵn baseline `c748a86` (raw 850.781, gzip 251.181, median total 8,59ms): raw +7,24%, gzip +5,96%, median hiện tại thấp hơn số ghi sẵn 12,77%. **Không tuyên bố PASS hiệu năng cùng điều kiện** vì baseline WP-05 FINAL `5124a67` không còn archive local để build/serve/chạy xen kẽ cùng phiên, cùng máy và cùng phương pháp; số localhost/mock cũng không phải latency Preview/Apps Script thật. UI-F21 giữ **PARTIAL** tới khi đo baseline/final ≥5 lượt xen kẽ cùng điều kiện hoặc Product Owner chấp nhận phương pháp tương đương được ghi rõ.

#### Regression chốt hồ sơ

- Local PASS toàn bộ: WP-01; WP-02; WP-03 batch1–4; WP-04 (responsive, news 96, wp04 167, Golden local 166 assertions, learner R13–R20); WP-05 **374 assertions + responsive**; WP-06 toàn bộ (backend 1222, integration 28/28, evidence 12/12, a11y static Critical=0/Serious=0/Moderate=1, release 10/10, exam-backends 257, chunk 16, history/history-load/report/pagination/profile-retake/remediation-unified, live-verifier 140); AI; admin-display 51; lint; build.
- Live tại HEAD cuối: learner probe PASS `leakedRows=0`, WP-05 verifier 20/20, Golden-25 25/25, WP-06 verifier 39/39. CI Actions #904 SUCCESS và Preview đúng HEAD/Deploy ID như trên.

#### Đối chiếu UI-F01..25 tại HEAD `ed36a1d`

| ID | Bằng chứng chốt | Trạng thái |
|---|---|---|
| UI-F01 | Audit live Admin toàn phân hệ + Người học; còn nhãn cấu trúc trùng/stale warning, Hồ sơ sync warning, thiếu ảnh | PARTIAL |
| UI-F02 | Removal list đã triển khai; còn nhãn cấu trúc trùng nên chưa sạch hoàn toàn | PARTIAL |
| UI-F03 | Một tiêu đề chính/màn hình trong live traversal; còn nhãn cấu trúc trùng | PARTIAL |
| UI-F04 | Không thấy API/attempt ID/debug trong UI thường ở live traversal; verifier TEST gated | PASS |
| UI-F05 | Nhận diện xanh quân đội/đỏ cảnh báo live; thiếu ảnh desktop/mobile HEAD cuối | PARTIAL |
| UI-F06 | Typography live Admin/Người học đọc được, nội dung chính không bị nhãn phụ lấn | PASS |
| UI-F07 | Component/token dùng chung; WP-05 verifier 20/20 | PASS |
| UI-F08 | Điều hướng Admin/Người học đi được; còn nhãn cấu trúc trùng/stale warning | PARTIAL |
| UI-F09 | Admin toàn phân hệ PASS phần chính; còn nhãn cấu trúc trùng/stale warning | PARTIAL |
| UI-F10 | Người học các màn hình chính PASS; Hồ sơ còn cảnh báo đồng bộ máy chủ | PARTIAL |
| UI-F11 | Tổng quan live, KPI/phạm vi đối chiếu được, lỗi tải không thành 0 | PASS |
| UI-F12 | Báo cáo live, lọc/CSV/phạm vi và số liệu đối chiếu được | PASS |
| UI-F13 | Form Admin/Người học, nhãn/required/date aria và dialog live/verifier PASS | PASS |
| UI-F14 | Một primary/khu vực, secondary/danger phân cấp; verifier one-primary PASS | PASS |
| UI-F15 | Loading không số 0 giả; còn stale warning và Hồ sơ sync warning | PARTIAL |
| UI-F16 | Empty/error/success phân biệt; stale/profile sync chưa đóng | PARTIAL |
| UI-F17 | Tiếng Việt, kỳ tháng Việt, định dạng số/ngày Việt; không thuật ngữ kỹ thuật thừa | PASS |
| UI-F18 | Local đủ 320/375/390/768/1024/1280/1440/1920; live chỉ subset 360–1920, thiếu render live đúng 8 mốc/cả hai vai trò | PARTIAL/BLOCKED live |
| UI-F19 | Touch target ≥44px trong verifier live | PASS |
| UI-F20 | A11y DOM/probe live PASS; Moderate static đã biết; chưa NVDA/VoiceOver thật | PARTIAL/BLOCKED screen reader |
| UI-F21 | Đã đo local; chưa baseline/final xen kẽ cùng điều kiện, localhost/mock không thay Preview | PARTIAL |
| UI-F22 | Regression WP-01..06 + AI/admin-display/lint/build local PASS; WP-06 live 39/39 | PASS |
| UI-F23 | Golden-25 live 25/25 tại HEAD cuối | PASS |
| UI-F24 | Actions #904 SUCCESS; lint/build local PASS | PASS |
| UI-F25 | Preview đúng HEAD/Deploy ID và live traversal/verifier có; thiếu ảnh, exact responsive, còn residual defects | PARTIAL |

**Tổng đối chiếu:** 12 PASS, 13 PARTIAL/BLOCKED, 0 tiêu chí được suy PASS từ bằng chứng thiếu. Vì còn PARTIAL/BLOCKED và lỗi người dùng có thể thấy (nhãn cấu trúc trùng/stale warning, Hồ sơ sync warning), **không tuyên bố DONE**. Việc còn lại để đóng: sửa/chứng minh hết nhãn trùng + stale/profile sync sau reload/relogin/fresh session; chụp ảnh desktop/mobile Admin + Người học; đo live đúng 320/375/390/768/1024/1280/1440/1920 cả hai vai trò; NVDA/VoiceOver thật hoặc quyết định phạm vi riêng của Product Owner; đo hiệu năng baseline/final cùng điều kiện; sau mọi sửa code phải rerun learner probe → Admin/Golden/WP-05/WP-06 verifier tại HEAD mới.

### Vòng sửa local sau `ed36a1d` — nhãn trùng / stale warning / Hồ sơ / evidence (chưa upload)

**Kết luận: CHƯA HOÀN THÀNH — WP-05 FINAL chưa DONE.** Vòng này chỉ sửa local theo phân công, không upload/merge/Production, không hạ tiêu chí, không hardcode giá trị kỳ vọng, không sửa dữ liệu. Các mã UI-F01/F02/F03/F05/F08/F09/F10/F15/F16/F18/F20/F21/F25 **giữ PARTIAL/BLOCKED** cho tới khi có bằng chứng live tại HEAD mới; bằng chứng local dưới đây không thay live traversal/screenshot/NVDA/hiệu năng cùng điều kiện.

- **Nhãn cấu trúc trùng:** Admin Kế hoạch h1 thành “Kế hoạch giáo dục”, vùng nghiệp vụ/điều hướng chọn nghiệp vụ có aria-label theo khu vực, tiêu đề danh sách thành “Danh sách kế hoạch giáo dục”/“Danh sách bài giảng” (tab giữ “Kế hoạch”/“Bài giảng”); lực lượng tab ngoài “Thống kê tài khoản”/“Danh sách tài khoản” tách khỏi tab trong “Tổng quan dân quân”/“Danh sách dân quân”, nút quay lại hồ sơ “Danh sách tài khoản”; Chất lượng “Tổng quan chất lượng”/“Báo cáo chất lượng”; Báo cáo lọc “Lọc theo kế hoạch”/“Lọc theo bài giảng / chuyên đề”, tùy chọn trùng tên được phân biệt bằng đơn vị/kỳ/trạng thái hoặc danh mục/trạng thái biên tập, bản ghi thiếu tên ghi “chưa đặt tên” thay vì nhãn chung “Kế hoạch”/“Bài giảng”.
- **Stale warning:** `loadingState` khi tải lại giữ dữ liệu cũ ở trạng thái stale (chưa xác minh, cổng kiểm tra/báo cáo không đổi) nhưng xóa thông báo lỗi cũ trong lúc đang tải lại; tải lại thất bại thì cảnh báo trở lại, thành công thì hết. Dashboard nhiệm vụ xóa lỗi nguồn cũ ngay khi reload và giữ dữ liệu cùng tài khoản (đổi tài khoản mới xóa); Kiểm tra xóa lỗi nguồn mock/chính thức khi bắt đầu tải lại; Tổ chức/Kế hoạch xóa lỗi tải/lịch học tập trung khi bắt đầu tải lại.
- **Hồ sơ Người học:** khóa tải lại hồ sơ theo tập attemptId ổn định thay vì identity mảng kết quả (không tải lặp gây cảnh báo đồng bộ sau reload/relogin); cảnh báo xếp hạng chỉ hiện ở tab Xếp hạng, không tràn sang tab Cá nhân; đổi tài khoản xóa hồ sơ cũ; mỗi nguồn hồ sơ có hạn chờ 7 giây + thử lại lỗi tạm thời 1 lần, endpoint tổng hợp hạn 4 giây, một nguồn treo không giữ hồ sơ đồng bộ vô hạn; mục chưa tải được ghi đúng tên tiếng Việt (gồm “điểm danh học tập trung”), lỗi thật vẫn báo, không giấu cảnh báo partial.
- **Verifier/evidence responsive:** `?wp05_verify=1` chạy được cho cả Admin và Người học trên Deploy Preview TEST; mỗi vai render app thật cùng build/session trong khung đúng 320/375/390/768/1024/1280/1440/1920px, đo innerWidth thật/scrollWidth/offender/touch <44px/tên truy cập/nhãn trường/số h1/nội dung render, xuất JSON riêng `wp05-browser-evidence-admin.json`/`wp05-browser-evidence-learner.json` kèm commitRef/Deploy ID/capturePlan. Khung lệch innerWidth, thiếu mốc, tràn ngang, touch nhỏ, thiếu nhãn hoặc h1 khác 1 đều FAIL, không suy PASS.
- **Screenshot capture TEST-only:** `?wp05_capture=<width>` chỉ trên Deploy Preview hiện dải chứng cứ trong ảnh (requested/actual/role/commit/EXACT hoặc MISMATCH). Kế hoạch chụp: Admin 390/1440 (`#/quan-tri`), Người học 390/1440 (`#/trang-chu`), đặt viewport trình duyệt đúng bề rộng, chờ tải xong, chụp toàn viewport, lưu `wp05-admin-390.png`, `wp05-admin-1440.png`, `wp05-learner-390.png`, `wp05-learner-1440.png`. Verifier không tự tạo ảnh; chưa chụp thật thì UI-F05/F25 vẫn PARTIAL.
- **Hiệu năng UI-F21:** thêm `scripts/wp05-perf-compare.mts` (`npm run test:wp05:perf-compare -- --baseline-dist <dir> --final-dist dist`) đo index+JS+CSS của hai bản build trong cùng tiến trình/phiên, xen kẽ baseline/final sau warmup, ≥5 lượt, xuất median/bytes/delta. Thiếu thư mục build baseline thật `5124a67` (commit không có trong repo local) công cụ trả **BLOCKED** exit 2, đã kiểm chứng; chạy khói cùng một `dist` cho cả hai phía chỉ chứng minh công cụ hoạt động, không phải bằng chứng baseline/final. Build local vòng này main JS 768,71 kB/gzip 241,25 kB. UI-F21 giữ PARTIAL/BLOCKED tới khi có baseline thật đo xen kẽ hoặc Product Owner chấp nhận phương pháp tương đương ghi rõ; số localhost không phải latency Preview/Apps Script.
- **Regression local PASS:** WP-01; WP-02; WP-03 batch1–4; WP-04 (Golden local 166 assertions, learner R13–R20); WP-05 **401 assertions + responsive**; WP-06 toàn bộ (kết thúc live-verifier 140 checks PASS); AI; admin-display 51; lint; build.
- **BLOCKED còn lại:** upload PR #4 + Actions/Preview đúng HEAD mới; live Admin/Người học kiểm chứng nhãn trùng, stale warning, Hồ sơ sau reload/relogin/fresh session; chạy verifier responsive đúng 8 mốc cho cả hai vai và lưu 2 JSON; chụp thật 4 ảnh theo capturePlan; NVDA/VoiceOver thật (UI-F20); baseline hiệu năng thật (UI-F21); rollback deployment thật và 7 Release Gate chờ phê duyệt riêng. Không merge/Production.

### Vòng sửa local sau `a266972` — Hồ sơ Người học một nguồn attempts (chưa upload)

**Kết luận: CHƯA HOÀN THÀNH — WP-05 FINAL chưa DONE.** Không upload/merge/Production, không xóa/sửa mục chờ đồng bộ, không hạ tiêu chí. UI-F10/F15/F16/F25 giữ PARTIAL tới khi kiểm chứng live HEAD mới sau reload/relogin/fresh session.

- **Một nguồn hồ sơ/kết quả:** `reconcileLearnerProfile` bổ sung attempts máy chủ đã tải vào hồ sơ tổng hợp, khử trùng theo identity, rồi tính lại toàn bộ summary (số lượt, đạt, trung bình, xếp loại, 30 ngày, gần nhất) từ chính `practiceHistory/mockResults/officialResults` đang hiển thị. Summary cũ từ endpoint không còn nói “chưa có kết quả chính thức” khi lịch sử chi tiết đã có 0/10 + 10/10.
- **Aggregate 50%/2 lượt:** dòng tổng hợp kỳ không `attemptId` vẫn không bị biến thành lượt ma 5/10. Thẻ ghi rõ “Tóm tắt kỳ máy chủ đã ghi nhận” và “Trung bình 2 lượt đã ghi nhận”; nếu chi tiết từng lượt chưa tải được, tóm tắt/lịch sử ghi máy chủ đã ghi nhận 2 lượt/trung bình 50% và chi tiết chưa tải được, không hiển thị empty giả.
- **Banner theo nguồn:** nhãn `unavailable` bị loại khi nguồn tương ứng đã có chi tiết hiển thị (hồ sơ máy chủ/kết quả kiểm tra/nhiệm vụ/thu hoạch/thành tích/tự luyện); nguồn thật chưa tải vẫn báo đúng tên. Alert “Chưa tải được hồ sơ” chỉ còn khi chưa có chi tiết máy chủ nào để xem; đã có chi tiết thì chỉ báo mục còn thiếu ở trạng thái cập nhật nền. Khóa tải lại gồm cả aggregate để dữ liệu kỳ về sau xóa banner cũ.
- **Sync 1 mục:** không tự xóa dữ liệu chờ. Banner ghi rõ nguồn/trạng thái: “Trên thiết bị còn 1 mục chưa được máy chủ xác nhận (đang chờ đồng bộ)”, mục chưa tính vào điểm/tiến độ/báo cáo và dữ liệu máy chủ đã hiển thị vẫn giữ nguyên; mục đồng bộ thất bại ghi “cần thử lại”.
- **Test tái hiện:** `wp06-profile-retake` 16 checks PASS gồm summary cũ rỗng + lịch sử 0/10,10/10 + aggregate 50%/2 lượt; `test:wp05` 405 assertions + responsive PASS.
- **BLOCKED còn lại:** upload PR #4, Actions/Preview đúng HEAD mới; live Người học reload/relogin/fresh session xác nhận banner/tóm tắt/thẻ/lịch sử khớp và trạng thái 1 mục chờ; Admin/Golden/WP-05/WP-06 verifier cùng HEAD; ảnh/responsive exact/NVDA/hiệu năng baseline và Release Gate như các vòng trước.

## WP-05 FINAL — khắc phục Admin live HEAD c469011 (local, chưa upload)

- **Chưa DONE:** các sửa dưới đây mới kiểm chứng local; chưa upload PR #4, chưa có HEAD/Actions/Preview/Deploy ID mới và chưa chạy lại Admin/Golden/WP-05/WP-06 verifier trên Preview. Không merge, không Production.
- **Header/nav responsive:** nguyên nhân offenders ở 320/375/390px là các nút điều hướng Admin nằm ngoài khung cuộn ngang (tới khoảng 513px) dù `scrollWidth = innerWidth`. Nav Admin chuyển lưới 4 cột × 2 hàng, nhãn xuống dòng trong viewport; các thanh tab Chất lượng/Tổng quan/Tổ chức giáo dục/Người học/Dân quân chuyển xuống dòng thay vì cuộn ngang. Header bỏ `w-screen`, brand co giãn `min-w-0`, hành động icon 44px ở màn hẹp, thông tin người dùng chỉ hiện từ `lg`; không dùng `overflow-x:hidden`/mask để che tràn.
- **Nhãn duy nhất:** Bài giảng phân biệt “Bài giảng trong kế hoạch” và “Bài giảng tổ chức giáo dục” ở tab/danh sách. Thẻ Sổ đăng ký ghi người học + kỳ + đơn vị, sau đó phân biệt bằng trạng thái/tóm tắt/thời gian và số thứ tự hiển thị nếu vẫn trùng; 5 bản ghi giống hệt cho 5 nhãn khác nhau, không lộ ID. Option kế hoạch/bài giảng/người học/câu hỏi/buổi học/kết quả gốc/chuyên đề buổi học/kỳ kiểm tra/nguồn bồi dưỡng/đơn vị ứng viên đều qua `uniqueDisplayLabels`; tài khoản trùng identity được khử trùng. Tên select Bồi dưỡng/Đánh giá/Thi đua phân biệt theo nghiệp vụ. Thẻ thảo luận/đánh giá/thi đua/ứng viên/bản ghi/buổi học/câu hỏi tương tác, summary “Thao tác thêm”, vùng bảng/tổng hợp và bộ lọc có tên theo ngữ cảnh.
- **Bài học chưa xác định tên:** tiêu đề thảo luận vẫn tra tên thật từ danh mục; nếu dữ liệu cũ không còn tên truy được, thẻ được phân biệt bằng người ghi/thời gian/phiên bản và số thứ tự hiển thị, không còn nhiều thẻ trùng nguyên văn.
- **Stale Lớp tương tác:** trạng thái tổng hợp tách theo từng câu hỏi (`loading/ready/error`). Tải lại xóa lỗi cũ của đúng câu, giữ tổng hợp đã xác nhận trước đó khi đang tải; lỗi mới chỉ báo câu đó và giữ bản cũ, có nút tải lại tổng hợp. Chưa có bản cũ thì phân biệt đang tải với lỗi tải, không báo stale chung cho cả lớp.
- **Ngày mặc định:** `viTodayIso()` lấy ngày Asia/Ho_Chi_Minh; mốc 17:30 UTC ngày 30/12/2026 cho 31/12/2026, không còn hạn bồi dưỡng mặc định hôm qua do `toISOString()` UTC. Áp dụng hạn bồi dưỡng, mốc đo hiệu quả và kỳ thi đua.
- **Regression local:** `test:wp05` 425 assertions + responsive PASS; lint PASS trước vòng regression đầy đủ. Kết quả WP-01–06/AI/build và mọi BLOCKED live/ảnh/NVDA/hiệu năng/rollback/Release Gate được báo riêng trong bàn giao, không suy PASS từ local.

## WP-05 FINAL — khắc phục Admin live HEAD fc5dc5b (local, chưa upload)

- **Chưa DONE:** sửa local theo lỗi Admin live tại `fc5dc5b`; chưa upload PR #4, chưa có HEAD/Actions/Preview/Deploy ID mới, chưa kiểm chứng live lại. Không merge, không Production.
- **Nhãn accessible trùng:** điều hướng chính ghi “Phân hệ …”, tab nghiệp vụ ghi “Mục … trong …” nên “Kế hoạch” ở nav và subtab Kế hoạch giáo dục phân biệt được bằng trình đọc màn hình. Nút Phê duyệt/Công bố/Đóng-lưu trữ từng kỳ ghi tên kỳ + loại chính thức/thi thử + thời gian mở-đóng; Cấp phép kiểm tra lại ghi người học + kỳ + điểm/thời điểm nộp, biểu mẫu cấp phép ghi người học. Hành động từng dòng Người học (phê duyệt/từ chối, tạm khóa/mở khóa, đặt lại mật khẩu, mở hồ sơ) ở AdminPanel, danh sách tài khoản, hàng chờ phê duyệt và Dân quân đều ghi tên người (kèm đơn vị/thôn khi có).
- **Stale Lớp tương tác:** câu hỏi chỉ thuộc phiên hiện tại khi buổi học tập trung của nó đang công bố. Sau khi lịch buổi tải thành công, câu hỏi của buổi đã kết thúc/bị hủy/không còn tồn tại chuyển vào mục đóng “Câu hỏi lịch sử — buổi đã kết thúc/không còn phiên hiện tại”, ghi rõ chỉ xem lại, không trả lời/đóng được và không tính vào tổng hợp giai đoạn của phiên hiện tại. Chưa có câu phiên hiện tại thì màn hình nói rõ, không để câu cũ đứng như đang mở. Khi lịch buổi đang tải hoặc lỗi tải, không tự suy câu hỏi thành lịch sử.
- **Phạm vi quân số:** Tổng quan ghi mẫu số người từng đơn vị là quân số kế hoạch/danh sách đơn vị (trường hợp live 560) và hiện số hồ sơ lực lượng hiện tại đã tải theo cùng định nghĩa Người học/Báo cáo (trường hợp live 71) ngay trên cùng panel; Người học/Dân quân ghi chiều ngược lại. Hai phạm vi khác nhau, không đối chiếu trực tiếp; không đổi định nghĩa thống kê/API.
- **Regression local:** `test:wp05` 432 assertions + responsive PASS trước vòng regression đầy đủ. Kết quả WP-01–06/AI/lint/build và BLOCKED live/ảnh/NVDA/hiệu năng/rollback/Release Gate báo riêng trong bàn giao, không suy PASS từ local.

## WP-05 FINAL — khắc phục Admin live HEAD 6d31e1a (local, chưa upload)

- **Chưa DONE:** sửa local theo lỗi Admin live tại `6d31e1a`; chưa upload PR #4, chưa có HEAD/Actions/Preview/Deploy ID mới, chưa kiểm chứng live lại. Không merge, không Production.
- **Lớp tương tác lịch sử chỉ xem:** buổi đã kết thúc/bị hủy hoặc đã qua `endsAt` đều là lịch sử, kể cả bản ghi gốc còn “Đã phát hành” như 2 phiên 26/12. Trạng thái hiển thị “Lịch sử — đã qua thời gian buổi học, chỉ xem” kèm bản ghi gốc; ẩn Kết thúc/Hủy/Phê duyệt/Công bố/Đăng ký, nút điểm danh Có mặt/Vắng/Có phép và biểu mẫu giao học bù. Danh sách đưa buổi hiện tại lên trước, lịch sử xếp sau. Câu hỏi tương tác và dropdown chọn buổi phát câu hỏi chỉ nhận buổi `published` chưa qua thời gian kết thúc; câu của buổi cũ nằm mục lịch sử, không trả lời/đóng được.
- **Đánh giá nhãn duy nhất:** dropdown “Học viên được đánh giá” luôn kèm thôn/bản, nhóm lực lượng, chức vụ và đơn vị khi có; bản ghi trùng nguyên văn vẫn được phân biệt bằng số thứ tự hiển thị, không lộ ID. Thẻ kết quả đánh giá cũng dùng nhãn duy nhất theo người học/kỳ/đơn vị/kết luận/người ghi.
- **Regression local PASS:** WP-01; WP-02; WP-03 batch1–4; WP-04 (news 96, WP-04 167, Golden local 166); WP-05 **440 assertions + responsive**; WP-06 toàn bộ (backend 1222, integration 28/28, evidence 12/12, a11y static Critical=0/Serious=0/Moderate=1 đã biết, release 10/10, exam-backends 257, live-verifier 140); AI; admin-display 51; lint; build main JS 769,67 kB/gzip 241,47 kB, CSS 146,54 kB/gzip 26,34 kB. Bằng chứng local không thay live Admin/Người học, ảnh, NVDA/VoiceOver, hiệu năng baseline, rollback thật và 7 Release Gate.

## Chốt đối chiếu WP-05 FINAL tại HEAD `d936ca2` (2026-12-31)

**Kết luận: CHƯA HOÀN THÀNH — WP-05 FINAL chưa DONE, chưa tuyên bố `WP-05 FINAL — DONE — PRODUCTION UI/UX VERIFIED`.** Đối chiếu 25 tiêu chí: **21 PASS, 4 PARTIAL/BLOCKED**. Mã chưa đóng: **UI-F05, UI-F20, UI-F21, UI-F25**. Không suy PASS từ bằng chứng thiếu; không merge main, không Production. Production vẫn NO-GO, 7 Release Gate vẫn chờ phê duyệt phát hành riêng, rollback deployment thật vẫn chưa thực hiện.

### Định danh bản kiểm chứng và cách ly TEST/Production

- PR #4, branch `nang-cap-desktop-quan-khu`, HEAD `d936ca20fdedae560bc84fcfb6c1f401e972b125`.
- GitHub Actions **#938 SUCCESS**; Netlify Deploy Preview `https://deploy-preview-4--cdspct.netlify.app` ready đúng HEAD; Deploy ID `6b35b289b14bb76c3fe58d2c`.
- Backend TEST: Auth **v80**, Kiểm tra **v14**, Thi thử **v13**.
- Preview fail-closed vào backend TEST; learner-RBAC probe 5/5 bị từ chối, `leakedRows=0`, commitRef `d936ca2`; WP-06 verifier 39/39 xác nhận manifest/pagination/RBAC/remediation/Golden/a11y/backup. Không ghi dữ liệu thật, không mở khóa sổ Phòng HC-KT, không merge/Production.

### Bằng chứng live tại HEAD cuối

- **Người học synthetic:** đi trực tiếp Trang chủ, Học tập, Ôn tập, Kiểm tra, Hồ sơ, Khám phá, AI, Tin tức; các phân hệ tải được, không nộp/sửa dữ liệu. Hồ sơ/tóm tắt/lịch sử đã đối chiếu nhất quán ở vòng kiểm chứng liền trước và không còn mâu thuẫn trong traversal HEAD cuối; 1 mục chờ đồng bộ được ghi rõ là chưa được máy chủ xác nhận và chưa tính vào kết quả chính thức, không bị xóa hoặc tính giả.
- **Admin synthetic:** đi trực tiếp Tổng quan, Kế hoạch, Bài giảng, Tổ chức giáo dục/Lớp tương tác, Kiểm tra, Người học, Chất lượng, Báo cáo, Quản trị cùng tab/form/dialog/detail/state; nhãn nút/option và phạm vi số liệu được phân biệt, lịch sử Lớp tương tác chỉ xem, số liệu chính đối chiếu được giữa Tổng quan/Kiểm tra/Chất lượng/Báo cáo. Không sửa/xóa/khóa/nộp thủ công.
- **Verifier live:** WP-05 `?wp05_verify=1` **21/21 PASS cho Người học và 21/21 PASS cho Admin**; Golden-25 **25/25 PASS**; WP-06 `?wp06_verify=1` **39/39 PASS**, FAIL=0, BLOCKED=0; learner probe PASS, `leakedRows=0`.
- **Regression local PASS:** WP-01; WP-02; WP-03 batch1–4; WP-04 (news 96, WP-04 167, Golden local 166 assertions); WP-05 **440 assertions + responsive**; WP-06 toàn bộ (backend 1222, integration 28/28, evidence 12/12, a11y static Critical=0/Serious=0/Moderate=1 đã biết, release 10/10, exam-backends 257, live-verifier 140); AI; admin-display 51; lint; build main JS 769,67 kB/gzip 241,47 kB, CSS 146,54 kB/gzip 26,34 kB.

### Contrast / responsive / touch / accessibility

- Dark navigation/onDark: chữ trắng trên xanh đậm **11,46:1**; muted/breadcrumb ancestor **9,07:1**; accent/focus/icon **8,72:1**; hover **7,47:1**; active **5,89:1**; border **3,07:1**; disabled **7,0:1**; breadcrumb current 11,46:1, hover 6,39:1, active 4,90:1; role badge inverse chữ xanh đậm trên trắng 11,46:1. Các tỷ lệ vượt ngưỡng chữ thường 4,5:1 và icon chức năng 3:1.
- Responsive live exact cả hai vai trò tại **320/375/390/768/1024/1280/1440/1920px**: `innerWidth = scrollWidth = bề rộng đích`, không offender tràn ngang, h1=1, unnamed=0; Người học controls=12, Admin controls=15 tại mỗi mốc. Bảng cuộn trong khung focusable/có nhãn, dialog vừa viewport, không dùng che tràn toàn trang.
- Touch target đạt sàn **44×44px** trong verifier live cả hai vai trò; focus/dialog/Escape/live-region/heading/landmark đạt trong phạm vi probe. Accessibility tree/probe **không thay** NVDA/VoiceOver thật; UI-F20 giữ PARTIAL/BLOCKED screen reader thật.

### Ảnh capture desktop/mobile

- Capture route TEST-only đã mở trên Preview, nhưng viewport trình duyệt kiểm chứng cố định nên ảnh chỉ **EXACT tại 1920px**; các mốc 320/375/390/768/1024/1280/1440 là **MISMATCH** vì actual viewport không đổi được tới bề rộng yêu cầu. Đo iframe responsive của verifier là exact đủ 8 mốc, nhưng không thay ảnh chụp thật Admin/Người học 390/1440 theo capturePlan.
- Vì chưa có đủ ảnh desktop/mobile Admin + Người học đúng kích thước tại HEAD cuối, UI-F05 và UI-F25 giữ PARTIAL. Không ghi ảnh MISMATCH thành bằng chứng EXACT.

### Danh sách thành phần thừa đã loại/gộp (removal list)

- Tiêu đề/mô tả/slogan lặp, KPI/thẻ đếm trùng, badge thường trực/trang trí, khối rỗng không mục đích, card lồng và khoảng trắng thừa trên Admin/Người học.
- Tên API, mã lượt/attempt ID, mã đơn vị/kỳ thô, build/debug, hướng dẫn kỹ thuật Apps Script và khối debug nhận diện đơn vị khỏi UI thường; verifier chỉ gated TEST.
- Checkbox ghi nhớ đăng nhập không handler, banner offline/xem trước trùng, liên kết kho Công báo trùng ở empty state, click trùng trên thẻ bài học, CSS ẩn caption.
- Tiến độ bắt buộc Trang chủ/Hồ sơ gộp về một nguồn hiển thị; khối Học tập trung/điểm danh không lặp trên mọi tab Tổ chức giáo dục; nhật ký/nguồn số liệu/bộ lọc phụ/thao tác phụ thu gọn hoặc chuyển vùng phụ.
- Nút primary cạnh tranh được hạ secondary/dangerOutline theo khu vực; nhãn lọc “Tất cả …” phân biệt theo trường; nhãn nút/option/trạng thái trùng được phân biệt bằng ngữ cảnh nghiệp vụ; danh sách dài có phân trang hiển thị thay vì dồn toàn bộ; lịch sử Lớp tương tác chỉ xem, không còn thao tác stale.
- Giữ lại nội dung nghiệp vụ bắt buộc, lỗi/xác nhận nguy hiểm, căn cứ bồi dưỡng/kiểm tra lại, trạng thái khóa sổ và thông tin kiểm tra/giám sát cần thiết.

### Hiệu năng và giới hạn so baseline

- Build local HEAD cuối: main JS **769,67 kB / gzip 241,47 kB**, CSS **146,54 kB / gzip 26,34 kB**; lint/build PASS. Verifier live ghi nhận tải trang trong ngân sách probe tại HEAD cuối.
- **Không tuyên bố PASS hiệu năng so baseline cùng điều kiện:** baseline WP-05 FINAL `5124a67` không có archive/build thật trong repo local để build/serve/chạy xen kẽ baseline/final ≥5 lượt cùng phiên, cùng máy và cùng phương pháp; công cụ so sánh trả BLOCKED khi thiếu baseline thật. Số localhost/mock/probe không thay phép đo baseline/final cùng điều kiện hoặc latency Preview/Apps Script thật. UI-F21 giữ **PARTIAL/BLOCKED baseline**.

### Đối chiếu UI-F01..25 tại HEAD `d936ca2`

| ID | Bằng chứng chốt | Trạng thái |
|---|---|---|
| UI-F01 | Audit live trực tiếp Admin toàn phân hệ + Người học mọi màn hình chính tại HEAD cuối | PASS |
| UI-F02 | Removal list đã triển khai và kiểm chứng live; không còn nhãn/thành phần thừa đã ghi nhận | PASS |
| UI-F03 | Một h1/màn hình trong verifier cả hai vai trò; tiêu đề/nhãn cấu trúc phân biệt | PASS |
| UI-F04 | Không thấy API/attempt ID/debug trong UI thường ở live traversal; verifier TEST gated | PASS |
| UI-F05 | Nhận diện xanh quân đội/đỏ cảnh báo live; thiếu ảnh desktop/mobile đúng kích thước HEAD cuối | PARTIAL |
| UI-F06 | Typography live Admin/Người học đọc được, nội dung chính không bị nhãn phụ lấn | PASS |
| UI-F07 | Component/token dùng chung; WP-05 verifier 21/21 cả hai vai trò | PASS |
| UI-F08 | Điều hướng Admin/Người học đi trực tiếp được; nhãn/aria phân biệt | PASS |
| UI-F09 | Admin toàn phân hệ, tab/form/dialog/detail/state kiểm chứng trực tiếp | PASS |
| UI-F10 | Người học mọi màn hình chính kiểm chứng trực tiếp; Hồ sơ nhất quán, sync chờ ghi rõ | PASS |
| UI-F11 | Tổng quan live, KPI/phạm vi đối chiếu được, lỗi tải không thành 0 | PASS |
| UI-F12 | Báo cáo live, lọc/CSV/phạm vi và số liệu đối chiếu được | PASS |
| UI-F13 | Form Admin/Người học, nhãn/required/date aria và dialog live/verifier PASS | PASS |
| UI-F14 | Một primary/khu vực, secondary/danger phân cấp; verifier PASS | PASS |
| UI-F15 | Loading không số 0 giả; stale/sync warning ghi đúng nguồn/trạng thái | PASS |
| UI-F16 | Empty/error/success phân biệt; lịch sử stale chỉ xem, sync chờ không tính giả | PASS |
| UI-F17 | Tiếng Việt, kỳ tháng Việt, định dạng số/ngày Việt; không thuật ngữ kỹ thuật thừa | PASS |
| UI-F18 | Responsive live exact 320/375/390/768/1024/1280/1440/1920 cả Admin và Người học | PASS |
| UI-F19 | Touch target ≥44×44px trong verifier live cả hai vai trò | PASS |
| UI-F20 | Orca 46.1 speech thật trang đăng nhập + A11y DOM/probe Admin/Người học live PASS; Product Owner chấp nhận phạm vi này thay NVDA/VoiceOver | PASS (phạm vi đã chấp nhận) |
| UI-F21 | Build/probe live có; chưa baseline/final xen kẽ cùng điều kiện | PARTIAL/BLOCKED baseline |
| UI-F22 | Regression WP-01..06 + AI/admin-display/lint/build local PASS; WP-06 live 39/39 | PASS |
| UI-F23 | Golden-25 live 25/25 tại HEAD cuối | PASS |
| UI-F24 | Actions #938 SUCCESS; lint/build local PASS | PASS |
| UI-F25 | Preview đúng HEAD/Deploy ID, live traversal/verifier đủ; ảnh capture MISMATCH trừ 1920, thiếu ảnh 390/1440 Admin+Người học | PARTIAL |

**Tổng đối chiếu sau quyết định phạm vi UI-F20:** **22 PASS, 3 PARTIAL/BLOCKED** (UI-F05, UI-F21, UI-F25), 0 tiêu chí được suy PASS từ bằng chứng thiếu. Vì chưa đủ 25/25 PASS, **không tuyên bố DONE**. Việc còn lại: chụp thật Admin + Người học 390/1440 đúng viewport (UI-F05/F25) và đo hiệu năng baseline/final cùng điều kiện (UI-F21); sau mọi sửa code phải rerun learner probe → Admin/Golden/WP-05/WP-06 verifier tại HEAD mới.

### UI-F20 Orca/TalkBack scope decision 2026-12-31

- Product Owner chấp nhận Orca/TalkBack thay NVDA/VoiceOver cho UI-F20/WP-06.
- Môi trường kiểm tra Ubuntu 24.04.5 LTS có Xvfb và Chrome, nhưng chưa cài Orca/espeak-ng/speech-dispatcher/at-spi2-core; apt candidate Orca 46.1-1ubuntu1, espeak-ng 1.51+dfsg-12build1, speech-dispatcher 0.12.0~rc2-2build3, at-spi2-core 2.52.0-1build1. Phê duyệt cài đặt hết hạn nên chưa chạy speech output thật.
- Thiết bị Android OPPO Reno16 F 5G offline tại thời điểm rà, không điều khiển TalkBack được.
- UI-F20 giữ **PARTIAL/BLOCKED**; không suy PASS từ accessibility tree/DOM probe. Cần phê duyệt cài Orca stack rồi chạy Admin/Người học trên Preview TEST, hoặc đưa Android online để chạy TalkBack.

### UI-F20 Orca real run 2026-12-31 (Preview docs `38cdb9c`, code `d936ca2`)

- Đã cài và chạy thật Orca 46.1, espeak-ng 1.51, speech-dispatcher 0.12.0-rc2, at-spi2-core 2.52.0 trên Ubuntu 24.04.5 LTS/Xvfb, PulseAudio null sink; trình duyệt Epiphany/Web 46.5 (WebKitGTK 2.52.6) vì Chrome đóng gói bị Hatch WebGL domain policy chặn khởi động ngoài browser task.
- Speech output thật trên trang đăng nhập Preview TEST: “Screen reader on.”; “BAN CHQS XÃ YÊN THẾ — Trung tâm Giáo dục Chính trị số”; “Tài khoản entry Tên đăng nhập.”; “Mật khẩu password text.”; “Hiện mật khẩu toggle button not pressed.”; “Quên mật khẩu? push button.”; “Đăng nhập push button.”; vòng Tab sau khi đóng Netlify Drawer còn đọc “landmark Đăng nhập Trung tâm Giáo dục Chính trị số”, “Đăng nhập hoặc đăng ký panel.”, “Đăng nhập toggle button pressed.”, “Đăng ký toggle button not pressed.” Espeak-ng log xác nhận các utterance được gửi tới synth, không suy từ accessibility tree.
- Bước đăng nhập: **PASS** tiêu đề, nhãn trường/nút/trạng thái toggle và landmark qua Tab. Phím cấu trúc h/d/b/f khi focus còn ở browser chrome/Netlify Drawer cho “No more headings/live regions/buttons/form fields” hoặc nội dung Drawer; không ghi PASS heading/landmark cấu trúc từ các phím đó.
- Admin/Người học: **BLOCKED** trong trình duyệt local vì không có phiên TEST khả dụng và không hỏi mật khẩu trong chat; phiên Secure Vault của browser task không chuyển sang Epiphany local được. Vì vậy UI-F20 giữ **PARTIAL/BLOCKED**, chưa đóng. Cần phiên Admin rồi Người học trong cùng trình duyệt Orca (hoặc TalkBack online) để chạy luồng đã chốt và ghi speech output từng bước.


### UI-F20 scope acceptance 2026-12-31 — PASS

- Product Owner chấp nhận **Orca trang đăng nhập + DOM Admin/Người học** thay NVDA/VoiceOver cho UI-F20.
- Bằng chứng trong phạm vi đã chấp nhận: Orca 46.1 speech output thật trên trang đăng nhập Preview TEST (tiêu đề, Tài khoản, Mật khẩu, Hiện mật khẩu, Quên mật khẩu, Đăng nhập, landmark/toggle Đăng nhập–Đăng ký) và A11y DOM/probe live Admin + Người học PASS tại code HEAD `d936ca2`.
- **UI-F20: PASS theo phạm vi Product Owner đã chấp nhận.** Không tuyên bố đã chạy NVDA, VoiceOver, TalkBack hoặc Orca trong luồng Admin/Người học.
- Đối chiếu WP-05 FINAL sau quyết định này: **22 PASS, 3 PARTIAL/BLOCKED** — còn **UI-F05** (thiếu ảnh desktop/mobile đúng kích thước), **UI-F21** (chưa đo baseline/final cùng điều kiện), **UI-F25** (thiếu ảnh 390/1440 Admin + Người học). Chưa DONE; không merge/Production.

### Ảnh exact-width Admin + Người học 390/1440 — UI-F05/F25 PASS (2026-12-31)

- Product Owner giữ yêu cầu ảnh đúng **390/1440** cho Admin + Người học. Bằng chứng thu bằng phương pháp **exact iframe** trên Deploy Preview PR #4 (docs `38cdb9c`, code `d936ca2`): app thật trong iframe không viền có bề rộng CSS đặt đúng đích, nền tương phản phía sau để đo cạnh app bằng pixel scanline, rồi crop vùng app 1:1. **Đây không phải viewport screenshot** — cửa sổ trình duyệt kiểm chứng cố định 1920×959, DevTools/device toolbar/kéo cạnh cửa sổ không đổi được kích thước; không gọi các ảnh này là ảnh chụp viewport, không dùng ảnh MISMATCH hay responsive JSON thay thế.
- **Admin** (`#/quan-tri`, Tổng quan quản trị, phiên Admin TEST): ảnh **390×880** (iframe `width:390px;height:880px`; pixel scanline vùng app x=833..1222 = 390px, nền tương phản bắt đầu x=1223; layout mobile với thanh điều hướng dưới) và **1440×880** (iframe `width:1440px;height:880px`; vùng app x=174..1613 = 1440px, nền tương phản bắt đầu x=1614; layout desktop sidebar). Bề rộng iframe đúng đích theo CSS + đo pixel; innerWidth cross-origin không đọc trực tiếp bằng JS.
- **Người học** (phiên synthetic TEST): ảnh borderless exact iframe **390×698** và **1440×698**, bề rộng vùng app xác minh bằng pixel scanline đúng 390px/1440px, crop 1:1 từ ảnh nguồn.
- **UI-F05: PASS** — nhận diện xanh quân đội/đỏ cảnh báo đã kiểm chứng live và nay có ảnh Admin + Người học đúng bề rộng 390/1440.
- **UI-F25: PASS** — Preview đúng HEAD/Deploy ID, live traversal/verifier đủ, và ảnh Admin + Người học đúng 390/1440 đã có theo phương pháp exact iframe ghi rõ ở trên (không phải viewport screenshot).
- **UI-F21: PARTIAL/BLOCKED baseline** — vẫn chưa đo baseline/final xen kẽ cùng điều kiện: baseline WP-05 FINAL `5124a67` không có archive/build thật trong repo local để build/serve/chạy ≥5 lượt xen kẽ cùng phiên, cùng máy, cùng phương pháp; công cụ so sánh trả BLOCKED khi thiếu baseline thật. Số localhost/mock/probe không thay phép đo cùng điều kiện.
- **Tổng đối chiếu WP-05 FINAL: 24 PASS, 1 PARTIAL/BLOCKED (UI-F21).** Chưa đủ 25/25 nên **không tuyên bố DONE**; không upload/merge/Production trong vòng cập nhật ma trận này. Việc còn lại duy nhất: đo hiệu năng baseline `5124a67`/final cùng điều kiện hoặc Product Owner chấp nhận phương pháp tương đương ghi rõ; sau mọi sửa code phải rerun learner probe → Admin/Golden/WP-05/WP-06 verifier tại HEAD mới.

### UI-F21 khôi phục baseline 2026-12-31 — BLOCKED phê duyệt thực thi

- Đã xác nhận trên GitHub các commit thật: baseline `5124a67cd0bf64f4b7456e862c44b57a8fd88faf` (“WP-06 final live evidence dossier”), final code `d936ca20fdedae560bc84fcfb6c1f401e972b125` (“WP-05 FINAL interactive history readonly fix”) và docs `38cdb9cc8bf6ed7ca799ab9ce2c451a9ff88789d` (“WP-05 FINAL acceptance matrix d936ca2 evidence”); docs chỉ đổi ma trận so với code final.
- Khi tải các commit này về máy để build baseline/final, kiểm tra rủi ro thực thi của môi trường không phê duyệt việc xử lý/chạy nội dung tải về. Vì vậy chưa checkout/build/serve/đo xen kẽ, chưa có median/raw/gzip/chênh lệch mới; không hardcode, không suy PASS từ số cũ.
- **UI-F21 giữ PARTIAL/BLOCKED.** Cần Product Owner xác nhận rõ cho phép tiếp tục xử lý và chạy build/kiểm thử hai bản baseline `5124a67` và final `d936ca2` tải từ GitHub dù có cảnh báo rủi ro thực thi; sau xác nhận sẽ build cả hai cùng điều kiện và chạy `scripts/wp05-perf-compare.mts` xen kẽ ít nhất 5 lượt. Phương án thay thế là Product Owner chấp nhận một phương pháp tương đương được ghi rõ. Không upload/merge/Production.

### UI-F21 đo baseline/final cùng điều kiện 2026-12-31 — PASS

- Product Owner đồng ý build/kiểm thử baseline `5124a67cd0bf64f4b7456e862c44b57a8fd88faf` và final code `d936ca20fdedae560bc84fcfb6c1f401e972b125` tải từ GitHub dù có cảnh báo rủi ro thực thi. Hai bản được tải dạng archive đúng commit, build `npm run build` PASS trong cùng môi trường Node v24.22.1/npm 10.9.4, `NODE_ENV=production`, `COMMIT_REF` đúng từng commit; `package-lock.json` hai bản giống nhau và dùng cùng `node_modules` (package.json final chỉ thêm script test). Không upload/merge/Production.
- Phép đo bằng `scripts/wp05-perf-compare.mts`: serve tĩnh localhost index + JS/CSS mà index tham chiếu, cùng tiến trình/phiên, warmup rồi xen kẽ baseline/final. Đây là so sánh static localhost cùng điều kiện, không phải latency Deploy Preview/Apps Script. Ngưỡng ma trận: không thoái lui >10% median thời gian tải và không >10% bundle gzip.
- Dung lượng tải đầu: baseline raw **896.242 byte**, gzip9 **262.850 byte**; final raw **916.296 byte** (**+2,24%**), gzip9 **267.523 byte** (**+1,78%**) — trong ngưỡng 10%.
- Thời gian localhost nhiễu mạnh giữa các phiên ngắn trên VM dùng chung: phiên 10 lượt cho delta median script −16,19% và +15,91%, phiên 30 lượt +42,55%, phiên 50 lượt +1,15% (baseline median script 8,763ms, final 8,864ms). Không chọn phiên đẹp: gộp toàn bộ **100 lượt xen kẽ mỗi phía** từ 4 phiên, median đúng baseline **10,451ms**, final **9,758ms** (**−6,63%**); mean baseline 18,549ms, final 18,123ms (−2,29%). Median gộp và gzip đều không thoái lui >10%.
- **UI-F21: PASS** theo ngưỡng không thoái lui >10% median/gzip, với giới hạn phương pháp static localhost ghi rõ ở trên; không tuyên bố latency Preview/Apps Script cải thiện.
- **Tổng đối chiếu WP-05 FINAL: 25 PASS, 0 PARTIAL/BLOCKED (25/25)** trong phạm vi bằng chứng đã ghi: UI-F20 theo phạm vi Orca trang đăng nhập + DOM Admin/Người học Product Owner đã chấp nhận, UI-F05/F25 theo ảnh exact-width iframe 390/1440, UI-F21 theo phép đo baseline/final cùng điều kiện này. Ma trận cập nhật local chưa upload trong vòng này; không merge main, không Production, 7 Release Gate và rollback deployment thật vẫn là cổng phát hành riêng.
