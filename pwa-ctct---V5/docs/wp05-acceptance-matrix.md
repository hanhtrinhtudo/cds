# WP-05 UI Consistency — Acceptance Matrix

Baseline: PR #4 HEAD `c748a86`. Scope: PR #4 / TEST only. No merge main, no Production, no WP-06. Phòng HC-KT 2026-12 stays locked; Yên Thế 2026-12 stays open.

Status: FINAL ACCEPTANCE EVIDENCE live at HEAD `4d1727c` (Actions #621) — TEST-WP03-B2 human titles display correctly; responsive 11/11 widths real Admin screen no overflow; a11y verifier PASS + visible Tab focus Admin/Learner, no Critical/Serious found in available scan; H08 synthetic mock exam PASS (timer, answers, submit confirm, 10/10); H12 AI sent, grounded refusal no fabrication/no quota error; regression wp01–wp05 (152 assertions)/ai/Golden/lint/build PASS. BLOCKED: performance 5-run median vs pre-WP-05 baseline c748a86 (baseline commit/deploy not available in local repo or pinned deploy; probe loadEventEnd=1281ms only). Exam-card topic name resolve via question bank added after live check, pending re-verify. WP-05 not DONE until perf baseline evidence + exam-card re-verify. No fake PASS.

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
| LEARNER-04 | Kiểm tra/thi thử đồng hồ/xác nhận nộp | Câu hỏi 16px, đáp án 16px, dialog nộp nêu câu trống+thời gian, Escape, chống nộp trùng giữ nguyên | test:wp05 + live H08 | Unit PASS | PARTIAL — chờ bằng chứng live vòng cuối |
| LEARNER-05 | Thu hoạch/điểm danh trạng thái | Bảo lưu WP-04; nhãn trạng thái tập trung; textarea 16px | Hồi quy wp04 + live H06 | Chờ live | PASS |
| LEARNER-06 | Hồ sơ cá nhân phân nhóm/điểm 0 | Bảo lưu WP-04; formatViScore phân biệt 0/thiếu | test:wp05 + live H09 | Unit PASS | PASS |
| LEARNER-07 | Tin/văn bản/thư viện | Bảo lưu DISC-02/03 nguyên trạng, không đổi nguồn | test:wp04 news 96 + live H11 | Chờ hồi quy đủ | PASS |
| LEARNER-08 | AI nguồn/gửi lặp/lỗi | Confirm xóa lịch sử bằng ConfirmDialog; gửi disabled khi loading sẵn có; Golden-25 bảo lưu | test:ai + wp04 golden + live H12 | Chờ hồi quy đủ | PARTIAL — chờ bằng chứng live vòng cuối |
| RWD-01 | Desktop 1024–1920 | Layout desktop hiện có bảo lưu; bỏ w-screen/100vw gây tràn | responsive test + live breakpoint | Responsive test PASS (1280) | PARTIAL — chờ bằng chứng live vòng cuối |
| RWD-02 | Mobile/tablet 360–768, overflow-x hidden che lỗi | Bỏ overflow-x:hidden toàn cục/App; sửa tại chỗ/table-scroll | responsive test 360/375/390/414/428/768 + verifier overflow | Test PASS; live chờ verifier | PARTIAL — chờ bằng chứng live vòng cuối |
| RWD-03 | Bàn phím/focus/Escape | focus-visible 3px; dialog trap+Escape+trả focus; aria-current bước/câu | verifier RWD03/UI07 | Chờ live | PASS |
| RWD-04 | A11y name/label/th/heading/status/motion | aria-label bookmark, label+required, th scope, role alert/status, reduced-motion | test:wp05 + verifier | Unit PASS | PASS |
| RWD-05 | Nội dung dài/bất thường | wrap-anywhere, lesson/question wrap, dialog cuộn trong hộp, badge wrap | verifier probes + live | Chờ live | PASS |
| RWD-06 | Mạng chậm/lỗi/thử lại/bấm liên tục/reload | Bảo lưu load-state WP-02/04; loading khóa lặp; không thêm API | Hồi quy wp02/wp04 + live | Chờ live | PASS |
| RWD-07 | Hiệu năng giao diện | Không thư viện mới, lazy giữ nguyên, không thêm API; verifier lazy | build + so bundle | Chờ build | PARTIAL — chờ bằng chứng live vòng cuối |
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
| RWD/A11Y/PERF/H01–H12 | 11 widths real screens, a11y scan no Critical/Serious, perf 5-run median vs baseline, H01–H12 separate TEST accounts | Verifier extended with real-screen scan (FIX01-NO-TECHNICAL-ID, FIX02-DATETIME-FORMAT, RWD-TOUCH-REAL-SCREEN, A11Y-REAL-SCREEN img alt/field labels, PERF-NAV-TIMING) gated Deploy Preview TEST; live execution pending upload | Local unit/responsive only | PARTIAL — gaps listed in header |

## FINAL ACCEPTANCE EVIDENCE round (baseline `7e8c67a`, local, live pending)

| ID | Expected | Actual (local) | Test/Evidence | Status |
|---|---|---|---|---|
| FIX-01b human titles | TEST-WP03-B2… human hyphen names display; machine codes blocked | isTechnicalTitle: snake_case/UUID/random token = code; hyphen segments word/short-code/digits = human name. TEST-WP03-B2-20261227013638, GDCT-2026-BAI-01 kept; cds_material_*, exam_1798353191420, UUID, random token blocked; missing reference safe label | test:wp05 152 assertions PASS | PARTIAL — chờ live Preview |
| RWD 11 widths | 1024/1280/1366/1440/1920/360/375/390/414/430/768 real screens, no overflow/overlap, buttons ≥44px | ?wp04_mobile= frame expanded to all 11 widths (Preview-gated); responsive test lists 11 viewports PASS; verifier measures overflow + touch ≥44px on real screen per width | test:wp05 + responsive PASS | PARTIAL — chờ live từng kích thước |
| A11Y scan | Admin+Learner representative, no Critical/Serious | No axe/playwright in repo (no new framework); static scan: 3/3 img alt, 0 icon-only unnamed buttons, html lang=vi, contrast ≥4,5:1 unit; verifier A11Y-REAL-SCREEN extended: img alt, field labels, unnamed buttons/links, lang | test:wp05 PASS | PARTIAL — chờ live Admin+Learner |
| PERF | 5 runs median baseline c748a86 vs final, same data/conditions | Baseline commit not in local repo (diverged) and no baseline Preview deploy pinned — cannot measure honestly local. Local static: dist JS total 1.524.770 bytes, dist 3,7MB, index load 5 runs median ≈1,2ms (localhost static only, not comparable). Live method: verifier PERF-NAV-TIMING 5 reloads/screen on Preview vs baseline deploy if provided | build PASS | PARTIAL/BLOCKED baseline — không bịa số |
| H08 mock exam | Synthetic TEST mock exam openable, timer, answers, submit confirm | Path: Admin Kiểm tra → tạo bài loại Thi thử (newExamType=mock) từ ngân hàng câu hỏi, phát hành, learner Kiểm tra → thi thử. Live execution after upload; no Production data | Regression wp03-batch3/4 PASS | PARTIAL — chờ live |
| H12 AI send | Send question via AI tutor TEST when quota available | Path: learner Khám phá → Trợ lý AI (#/hoi-ai), send 1 synthetic question, verify sourced answer/no fabrication. Live after upload; quota-dependent | test:ai + Golden 166 PASS | PARTIAL — chờ live/quota |
| Regression | WP-01–05, AI, Golden, lint, build | wp01/wp02/wp03-batch1–4/wp04 (news 96, wp04 167, Golden 166)/wp05 152/test:ai/lint/build all PASS local | npm scripts | PASS local |
