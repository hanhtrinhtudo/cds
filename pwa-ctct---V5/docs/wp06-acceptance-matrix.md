# WP-06 — Acceptance Matrix (CI / RC / PERF / UI / Docs)

Ngày lập: 2026-12-28 (Asia/Saigon). Phạm vi: PR #4/TEST — live Preview HEAD 5b8079c Actions #635 SUCCESS (test:ai+test:wp06 chạy thật), verifier 17/17, băng phiên đăng nhập không còn xuất hiện 3 lượt tải, Admin/người học sweep PASS sau sửa ẩn tổng hợp tương tác với người học; không merge,
không Production, không secret. Baseline so sánh: `c748a86` (archive GitHub
`hanhtrinhtudo/cds`, tải về `/tmp/cds-c748a86.zip`, build local cùng `node_modules`
vì `dependencies`/`devDependencies`/`package-lock.json` giống hệt bản hiện tại).

Liên kết các gói trước (không mở lại nhóm đã nghiệm thu, chỉ hồi quy):

- [WP-01](wp01-acceptance-matrix.md) — 51/51 PASS trong phạm vi TEST + 7 Release Gate bảo lưu.
- [WP-02](wp02-acceptance-matrix.md) — Data & API Reliability, baseline nghiệm thu `27550b1`.
- WP-03 — [Đợt 1](wp03-batch1-acceptance-matrix.md) · [Đợt 2](wp03-batch2-acceptance-matrix.md) ·
  [Đợt 3](wp03-batch3-acceptance-matrix.md) · [Đợt 4](wp03-batch4-acceptance-matrix.md) — 60/60 TEST VERIFIED tại `eed95ed`.
- [WP-04](wp04-acceptance-matrix.md) — Learner Experience 41/41, DISC-03 đã xử lý ở vòng sau.
- [WP-05](wp05-acceptance-matrix.md) — UI Consistency 32/32, HEAD `a91d017`.

Quy ước trạng thái: `PASS` = có bằng chứng đo/chạy thật trong phạm vi ghi rõ
(local/TEST; phần live ghi rõ là chờ live); `PARTIAL` = một phần đạt, phần còn lại
nêu rõ; `BLOCKED` = thiếu đầu vào bắt buộc; `PENDING PRODUCTION AUTHORIZATION` =
chỉ làm được khi anh duyệt quyền Production riêng. Không suy PASS từ CI xanh đơn thuần,
không tuyên bố nghiệm thu thay anh.

## BE — Backend

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| BE-01 | Backend/API parity WP-06 (`scripts/wp06-backend.test.mts`, `test:wp06:backend`) | Chạy local 2026-12-28: **1156 checks PASS** (FE actions=101, routes TEST=104, PROD=104); FIX-01 port đủ 5 quality type + qualityAssertWrite_ guard, vm harness runtime bản sao cách ly 5/5, khóa HC-KT chặn/Yên Thế mở | **PASS (integration local, chờ live Apps Script)** |
| BE-02 | Đối chiếu/khắc phục trên source gốc Kiểm tra/Thi thử | Project “Kiểm tra” (VITE_EXAM_API_URL) + “Thi thử” DQTV/LLTT (VITE_MOCK_EXAM_API_URL/VITE_TRY_EXAM_API_URL) chỉ có patch 194+312 dòng, thiếu source gốc; đầu vào cần chủ sở hữu ghi tại docs/apps-script/README.md | **BLOCKED** |
| BE-03 | Hồi quy WP-01–WP-05 không vỡ | Regression local 2026-12-28 PASS toàn bộ: `test:wp01`, `test:wp02`, `test:wp03-batch1..4`, `test:wp04`, `test:wp05` (chi tiết mục CI) | PASS (local, chờ live) |

## DATA — Dữ liệu

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| DATA-01 | Toàn vẹn dữ liệu synthetic: vai trò chuẩn, không trùng username/id, không orphan org/unit; cây tổ chức không vòng, alias phân giải đúng; vai trò lạ = quyền thấp nhất | `test:wp06:integration` local 2026-12-28: 3 checks DATA-01 PASS trong tổng 26/26 | PASS (local, chờ live) |
| DATA-02 | Migration dry-run ×2 không trùng, giữ lịch sử; exam-create retry cùng payload/conflict khác payload, khóa theo actor | `test:wp06:integration`: 2 checks DATA-02 PASS | PASS (local, chờ live) |
| DATA-03 | Báo cáo dedupe/đúng phạm vi đơn vị, thi thử/luyện tập tách riêng, điểm 0 được tính; khóa sổ HC-KT 2026-12, Yên Thế 2026-12 vẫn mở | `test:wp06:integration`: 2 checks DATA-03 PASS. Không ghi dữ liệu thật/Production trong WP-06 (phạm vi local; REC-02 chỉ trên bản sao `dist` ở `/tmp`) | PASS (local, chờ live) |

## SEC — Bảo mật

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| SEC-01 | RBAC 5 vai trò × quyền, guest/pending/suspended bị từ chối; vào/nộp kiểm tra + phạm vi dân quân đúng người/đơn vị; store local: người học khác/cán bộ ngoài phạm vi không đọc/ghi được | `test:wp06:integration` local 2026-12-28: 3 checks SEC-01 PASS | PASS (local, chờ live TEST RBAC) |
| SEC-02 | Cách ly Preview: thiếu/sai cấu hình thì chặn hoặc ghim TEST, không bao giờ trỏ Production | `test:wp06:integration`: SEC-02 PASS | PASS (local, chờ live) |
| SEC-03 | Quét secret `src`/`dist` không có literal dạng credential (không in giá trị); AI guard từ chối thiếu nguồn/injection/đang thi/suy diễn tư tưởng; AI handler local 401 chưa đăng nhập, 403 cross-origin | `test:wp06:integration`: 3 checks SEC-03 PASS; runbook chỉ liệt kê **tên** biến môi trường, workflow không thêm secret/`continue-on-error` | PASS (local/tĩnh, chờ live) |

## E2E — Kiểm thử đầu-cuối

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| E2E-01 | Integration WP-06 (`scripts/wp06-integration.test.mts`, `test:wp06:integration`): điểm 0 thật tính đúng khác no-data; trùng attempt tính một lần mọi màn hình; ôn/thi thử/chính thức/kiểm tra lại tách riêng, giữ điểm gốc; chuyển đơn vị giữ lịch sử, đổi phạm vi, khóa sổ không đổi; ranh giới tháng `[from, toExclusive)`; lỗi tải không thành 0 giả | Chạy local 2026-12-28: **26/26 PASS** (gồm DATA/SEC/E2E/REC-01/PERF-02). Phần live còn lại theo chính script: phiên/banner Preview trên trình duyệt, thao tác Admin/người học, RBAC backend TEST đã deploy | PASS (local, chờ live) |
| E2E-02 | Hồi quy giao diện WP-05 | `npm run test:wp05` local 2026-12-28 sau sửa typo script (`.mts`→`.mjs` cho responsive): 152 assertions PASS + responsive 11/11 widths PASS | PASS (local) |

## UI — UI-01 Audit accessibility tĩnh sâu (2026-12-28, local)

Phương pháp: quét tĩnh 96 file `src/**/*.tsx|jsx` bằng tokenizer JSX tôn trọng
ngoặc/quote (không cắt nhầm ở `=>`), đối chiếu thủ công các mẫu bị gắn cờ;
tương phản tính từ token thật (`src/design/tokens/colors.ts` + biến dark-mode
trong `src/index.css`) theo công thức WCAG. **Giới hạn: repo không có axe/Playwright,
không chạy được quét DOM thật/screen reader** — kết quả dưới đây là audit tĩnh,
không thay thế kiểm chứng trực quan/axe trên Preview. Không ghi "no Critical/Serious"
theo chuẩn axe vì chưa chạy axe.

| Hạng mục | Kết quả đo thật | Đánh giá |
|---|---|---|
| `lang` / viewport | `<html lang="vi">`; viewport `width=device-width, initial-scale=1.0`, không khóa zoom | Đạt |
| Ảnh `alt` | 3/3 `<img>` có `alt`; 2 `alt=""` (Auth trang trí trong `figure aria-hidden`; thumbnail NewsItem cạnh tiêu đề) | Đạt, ghi nhận thumbnail rỗng alt |
| Accessible name nút/link | 320 nút (`button`/`Button`/`IconButton`/`Chip`): 0 nút icon-only thiếu tên; 8/8 link có tên; 150 `aria-label`, 123 `role`, 45 `aria-hidden` | Đạt (tĩnh) |
| `div/span onClick` không role | 0 | Đạt |
| `tabIndex` dương | 0 | Đạt |
| Nhãn trường nhập | 175 trường; audit đầu gắn cờ 32 → đối chiếu tay 4 dương tính giả, **28 thật** (AdminPanel 23, NewsCenter 2, PracticeQuiz/ResultsAndRanking/ChatComposer mỗi 1). **Đã sửa 28/28 ngày 2026-12-28:** nhãn hiển thị gắn `htmlFor`/`id` (biểu mẫu chuyên đề/giao bài/kỳ kiểm tra AdminPanel, PracticeQuiz, ResultsAndRanking); trường chỉ có placeholder bổ sung `aria-label` (form tạo tài khoản 6 trường, bí danh đơn vị, lọc loại/khoảng thời gian NewsCenter, ChatComposer). Quét lại cùng phương pháp: 0 trường thật thiếu liên kết (còn gắn cờ chỉ là dương tính giả đã đối chiếu: `CdsV2Center` bao `<label>`, template id, component Input/Select/ConfirmDialog) | Đạt (tĩnh) |
| Heading | Audit đầu: nhảy cấp trong cùng file 3 (LearningCenter h1→h3, LegalCenter h2→h4, OfficialExam h2→h4). **Đã sửa 3/3:** LegalCenter h4→h3, OfficialExam dialog h4→h3 (cỡ chữ `text-xs`/`text-sm` là `!important` trong `.app-main-viewport` nên hiển thị không đổi); LearningCenter "Nhiệm vụ của bài học" h3→h2 ghim `!text-[17px] !leading-[1.42]`, các mục con h4→h3 ghim cỡ caption khi cần — giữ nguyên hiển thị. Quét lại: 0 nhảy cấp trong file. Thứ tự heading khi render ghép nhiều component vẫn chưa kiểm chứng tĩnh được | Đạt (tĩnh, trong file) |
| Nút thô thiếu `type` | Audit đầu: 233 `<button>` thô, 17 thiếu `type` (App ×2, LegalCenter ×4, NewsCenter ×2, PracticeQuiz ×7, ResultsAndRanking ×2). **Đã bổ sung `type="button"` 17/17** (không nút nào là submit thật; nút submit giữ nguyên). Quét lại: 0 nút thô thiếu `type` | Đạt (tĩnh) |
| Tương phản sáng | 20 cặp token: thấp nhất warningText/warningSoft 4,73:1; textMuted/surface 5,40:1, /bg 4,94:1; chữ trắng/primary 7,69:1; gold/primary 5,63:1 — tất cả ≥4,5:1 | Đạt |
| Tương phản tối | 12 cặp biến dark-mode: thấp nhất danger-text/danger-soft 6,17:1; text-muted/surface 6,63:1; text-primary/surface 15,43:1 — tất cả ≥4,5:1 | Đạt |
| Focus / motion | `focus-visible` ×6 trong CSS, `outline:none` ×0, có `prefers-reduced-motion` | Đạt (tĩnh) |

**UI-01: PASS trong phạm vi audit tĩnh local** — 28/28 trường đã có liên kết nhãn,
17/17 nút thô đã có `type`, 3/3 nhảy cấp heading đã sửa giữ nguyên hiển thị; quét lại
cùng phương pháp cho 0 phát hiện thật. Chưa chạy axe/screen reader/DOM thật nên không
tuyên bố "no Critical/Serious" theo chuẩn axe; kiểm chứng axe + trực quan trên Preview
thuộc phần live chờ nghiệm thu.

## PERF — PERF-01 So hiệu năng với baseline c748a86 (2026-12-28, local)

Phương pháp: build cả hai bản (`npm run build` PASS: baseline 13,0s, current 14,0s;
cùng `node_modules`, deps/lockfile giống hệt), serve `dist` tĩnh localhost,
node fetch tuần tự `index.html` + JS chính + CSS chính, warmup 2 vòng, 10 vòng
xen kẽ baseline/current (đảo thứ tự mỗi vòng), lấy median; chạy 2 lượt độc lập.
Ngưỡng: không thoái lui >10% median thời gian tải và >10% bundle gzip.

| Chỉ số | Baseline c748a86 | Current | Δ |
|---|---|---|---|
| Median tổng index+JS+CSS — lượt 1 | 18,932 ms | 11,171 ms | −41,0% (nhiễu localhost) |
| Median tổng index+JS+CSS — lượt 2 | 7,569 ms | 6,976 ms | −7,8% |
| Median index.html — lượt 1 / lượt 2 | 2,233 / 1,534 ms | 2,065 / 1,446 ms | −7,5% / −5,7% |
| Bytes tải đầu (index+JS+CSS raw) | 850.781 | 864.591 | +1,62% |
| Gzip tải đầu | 251.181 | 254.199 | +1,20% |
| JS chính raw / gzip | 724.736 / 228.105 | 733.997 / 230.576 | +1,28% / +1,08% |
| Toàn bộ JS (37→40 chunk) raw / gzip | 1.476.214 / 443.372 | 1.524.893 / 459.457 | +3,30% / +3,63% |
| CSS raw / gzip | 125.483 / 22.700 | 130.032 / 23.247 | +3,63% / +2,41% |

Gzip đo mức 9 trực tiếp trên file trong `dist`.

**PERF-01: PASS trong ngưỡng 10%** — gzip tải đầu +1,20%, toàn bộ JS gzip +3,63%,
CSS gzip +2,41%; median thời gian localhost không thoái lui ở cả 2 lượt.
Giới hạn: localhost tĩnh, thời gian tuyệt đối nhỏ và nhiễu lớn (tổng từng vòng
6–50 ms) nên chỉ kết luận "không thoái lui >10%", không kết luận nhanh hơn thật;
chưa đo mạng thật/Preview, chưa đo lazy chunk khi điều hướng.

**PERF-02: PASS (local, chờ live)** — `test:wp06:integration` 2026-12-28: classifier
phân biệt lỗi tạm thời với auth/403/validation, số lần retry có giới hạn; chuỗi session
`me()` chậm lần đầu tự phục hồi, cạn retry giữ dữ liệu cũ; `authService.me` lỗi tạm
thời giữ phiên, verdict auth mới đăng xuất (kèm sửa session retry).

## REC — REC-01 Phục hồi lỗi local + REC-02 Diễn tập rollback local (2026-12-28)

**REC-01: PASS (local, chờ live)** — `test:wp06:integration` 2026-12-28: apiClient
retry GET có giới hạn với network/429/500, không retry 401/403; timeout + schema sai
nổi lỗi, không parse thành dữ liệu; xung đột phiên bản + retry idempotent
(queue/store/exam-create).

Kịch bản trên bản sao ở `/tmp/wp06-rollback` (không đụng `dist` trong repo):
backup `dist` current (47 file, digest manifest SHA-256
`6f9071bd…eb28`) + baseline (45 file, `ddabd19f…e8eb4e`) trong 52 ms →
mô phỏng sự cố (cắt cụt `index.html` còn 60 byte, xóa JS chính
`assets/index-CxAO1g-A.js`, ghi đè hỏng 1 chunk) → khôi phục baseline →
khôi phục current. Kiểm chứng sau mỗi lần khôi phục: digest manifest khớp
100% + serve tĩnh fetch `index.html`/JS chính 200 + đúng tiêu đề.

| Bước | RTO đo thật | Checksum | Serve |
|---|---|---|---|
| Sự cố → rollback baseline c748a86 | 41,6 ms | Khớp digest baseline | index 200, JS `index-BSP5Yw_7.js` 200, tiêu đề đúng |
| Baseline → khôi phục current | 70,8 ms | Khớp digest current | index 200, JS `index-CxAO1g-A.js` 200, tiêu đề đúng |

- RPO: 0 trong diễn tập (artifact tĩnh, không ghi dữ liệu; tuổi backup lúc sự cố 0,07s).
  RPO dữ liệu thật (Apps Script/Sheets) **chưa** diễn tập — thuộc Release Gate.
- Bài học smoke: sau sự cố `index.html` vẫn trả **200** nhưng nội dung cụt, mất JS —
  smoke check phải kiểm tra tiêu đề + asset JS, không chỉ mã trạng thái.
- `dist` trong repo sau diễn tập: digest không đổi.

**REC-02: PASS ở phạm vi diễn tập local artifact tĩnh.** Rollback Production thật
vẫn thuộc Release Gate ORG-08/DI-10/DI-11.

## CI — CI-01 Workflow (2026-12-28, local)

| Nội dung | Thay đổi | Trạng thái |
|---|---|---|
| `.github/workflows/phase01-integration.yml` | Giữ nguyên mọi bước cũ; thêm bước "WP-06 AI regression and WP-06 backend/integration": `npm run test:ai && npm run test:wp06`; không `continue-on-error` | DONE (cấu hình) |
| `package.json` | Thêm `test:wp06:backend` = `tsx scripts/wp06-backend.test.mts`, `test:wp06:integration` = `tsx scripts/wp06-integration.test.mts`, `test:wp06` = chạy cả hai | DONE (cấu hình) |
| `test:ai` local | PASS (kiểm tra giả lập provider: key/quota/model/rate-limit) | PASS (local) |
| `test:wp06` local | PASS 2026-12-28: backend 1034 checks PASS (FE actions=101, routes TEST=104 PROD=104), integration 26/26 PASS (còn phần live Preview/Admin/người học theo ghi chú của script) | PASS (local) |
| Regression toàn bộ local 2026-12-28 (sau sửa UI-01) | `test:wp01` PASS; `test:wp02` PASS (gồm API08 session 5/5); `test:wp03-batch1` PASS (10/10 + lesson upload + LIB); `test:wp03-batch2` PASS (attendance 14/14 + interactive); `test:wp03-batch3` PASS (B3-02 10/10 + B3-05); `test:wp03-batch4` PASS (FIX-01 16 + verifier); `test:wp04` PASS (responsive 11 widths, news 96, wp04 167, AI golden 166 assertions, learner R13–R20); `test:wp05` PASS (152 assertions + responsive 11/11) sau sửa typo script responsive `.mts`→`.mjs` trong `package.json` (trước sửa: MODULE_NOT_FOUND, wp05-ui vẫn 152 PASS); `test:ai` PASS (giả lập provider key/quota/model/rate-limit); `test:wp06` PASS (1034 + 26/26); `lint` PASS; `build` PASS (2 cảnh báo duplicate key `test:wp06*` có sẵn trong `package.json`, không ảnh hưởng lệnh hiệu lực) | PASS (local) |

CI thật trên GitHub chưa chạy (không upload theo phạm vi) — CI-01 chỉ kết luận
cấu hình đúng + lệnh chạy local tương đương, chưa kết luận Actions xanh.

## GATE — 7 Release Gate bảo lưu từ WP-01

Tất cả **PENDING PRODUCTION AUTHORIZATION** — phần việc cần quyền/dữ liệu Production,
chỉ thực hiện khi anh duyệt riêng; không tự mở trong WP-06:

| ID | Nội dung gate | Cần quyền Production ở phần nào |
|---|---|---|
| ORG-05 | Audit liên kết tài khoản Production | Đọc dữ liệu tài khoản thật Production |
| ORG-06 | Đối chiếu quân số 574 trên Production | Đọc/đối chiếu dữ liệu thật Production |
| ORG-08 | Diễn tập rollback Production | Thao tác rollback trên môi trường Production (REC-02 mới là diễn tập local) |
| BR-11 | Di trú/kiểm tra lại dữ liệu lịch sử thật | Đọc/ghi dữ liệu lịch sử thật |
| DI-07 | Thay đổi tổ chức trên dữ liệu thật | Ghi dữ liệu tổ chức thật |
| DI-10 | Rollback tổ chức/Production (API quality migrate/rollback đã PASS ở TEST) | Thao tác trên Production |
| DI-11 | Bằng chứng deploy/rollback Production | Deploy Production + bằng chứng sau deploy |

## Kết luận WP-06

- BE-01 **PASS integration local**: parity 1156 checks, 5/5 quality type + guard runtime harness cách ly, không còn ngoại lệ.
- BE-02 **BLOCKED**: thiếu source gốc Kiểm tra/Thi thử.
- DATA/SEC/E2E/REC-01/PERF-02 **PASS local** (`test:wp06:integration` 26/26, gồm
  sửa session retry), chờ kiểm chứng live Preview/Admin/người học + backend TEST đã deploy.
- PERF-01 PASS trong ngưỡng 10% (số đo local); REC-02 PASS diễn tập rollback local
  (RTO 41,6/70,8 ms, RPO 0 phạm vi artifact, checksum khớp).
- UI-01 **PASS phạm vi audit tĩnh local**: 28/28 nhãn trường, 17/17 `type` nút,
  3/3 heading đã sửa và quét lại 0 phát hiện thật; axe/screen reader/live chờ nghiệm thu.
- CI-01 cấu hình DONE, regression local toàn bộ WP-01–WP-06 + `test:ai` + lint + build
  PASS; chờ lần chạy Actions thật sau khi được phép upload.
- 7 Release Gate: **PENDING PRODUCTION AUTHORIZATION**.
- Kết luận FINAL FIX: **BLOCKED** đúng BE-02 (source gốc Kiểm tra/Thi thử) +
  7 Release Gate **PENDING PRODUCTION AUTHORIZATION**; chưa READY FOR RELEASE
  AUTHORIZATION. Phần live sau upload: Học tập load-state, Admin/Learner riêng,
  RBAC backend TEST, Golden-25 live verifier.

## FINAL FIX & RELEASE READINESS (baseline 40f153e, local)
| FIX | Bằng chứng | Mức | Trạng thái |
|---|---|---|---|
| FIX-01 | 5/5 quality type + guard, vm harness, 1156 checks | integration local | PASS, chờ live Apps Script |
| FIX-02 | Định danh 2 project + đầu vào cần cấp tại README | static | BLOCKED source gốc |
| FIX-03 | learningLoadDisplay initial/retry/timeout/stale/empty/success, integration 28/28 | unit/integration | PASS local, chờ live Preview |
| FIX-04 | E2E-01..06 + RBAC local 28/28, Golden-25 166 assertions | integration local | PASS local, chờ live Admin/Learner riêng + Golden live |
| FIX-05 | A11y audit tĩnh phân loại Critical=0 Serious=0 Moderate=6; perf nghiệp vụ local FE derive 7,71→0,41ms, API overhead 0,32ms | static/local | PASS phạm vi, không phải axe/DOM thật hay mạng thật |
| FIX-06 | Migration dry-run idempotent, checksum, rollback 4 lớp RTO ~2,0ms RPO 0 trên bản sao synthetic, release 10/10 | integration local | PASS tiền phát hành, gate vẫn PENDING PRODUCTION AUTHORIZATION |
| FIX-07 | Production bundle endpoint TEST 0 file, Preview ghim TEST, package trùng key 0, runbook/checksum cập nhật | integration/build | PASS local |
| FIX-08 | Regression WP-01..06 + test:ai + lint + build PASS local | integration | PASS local, chờ CI HEAD cuối |
