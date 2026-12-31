# WP-06 — Acceptance Matrix (CI / RC / PERF / UI / Docs)

Ngày lập: 2026-12-28 (Asia/Saigon). Phạm vi: PR #4/TEST — **baseline bằng chứng
bổ sung `8ad53fe`, CI #650** (HEAD cuối sau upload sẽ cập nhật vào runbook RC;
không merge, không Production, không secret, giữ khóa Phòng HC-KT 2026-12 /
mở Yên Thế 2026-12). Vòng bổ sung này chỉ thêm bằng chứng local/runtime cách
ly tối đa; phần live Preview sau upload (Admin/Learner bấm thật, RBAC backend
TEST đã deploy, Golden-25 live verifier, axe/screen reader trên DOM ghép) và
**BE-02 source gốc đã tiếp nhận và tích hợp** (Kiểm tra 1.375 dòng, Thi thử 754 dòng bản TEST; exam-backends 116 checks PASS); còn BLOCKED bước deploy TEST thật cần chủ sở hữu đặt Script Properties/sao lưu/xác nhận Drive API
ngoài vòng này — không kết luận DONE khi còn các phụ thuộc đó. Baseline so
sánh hiệu năng: `c748a86` (số đo đã ghi ở PERF-01; archive local không còn).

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
| BE-02 | Source gốc Kiểm tra/Thi thử đã tích hợp patch bảo mật, chấm máy chủ, chống trùng, identity token, DQTV/LLTT tách; vm harness 116 checks PASS | runtime cách ly | **BLOCKED deploy TEST thật** (Script Properties, sao lưu, Drive API, deploy giữ URL do chủ sở hữu) |
| BE-03 | Hồi quy WP-01–WP-05 không vỡ | Regression local 2026-12-28 PASS toàn bộ: `test:wp01`, `test:wp02`, `test:wp03-batch1..4`, `test:wp04`, `test:wp05` (chi tiết mục CI) | PASS (local, chờ live) |

## DATA — Dữ liệu

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| DATA-01 | Toàn vẹn dữ liệu synthetic: vai trò chuẩn, không trùng username/id, không orphan org/unit; cây tổ chức không vòng, alias phân giải đúng; vai trò lạ = quyền thấp nhất | `test:wp06:integration` local 2026-12-28: 3 checks DATA-01 PASS trong tổng 28/28 | PASS (local, chờ live) |
| DATA-02 | Migration dry-run ×2 không trùng, giữ lịch sử; exam-create retry cùng payload/conflict khác payload, khóa theo actor | `test:wp06:integration`: 2 checks DATA-02 PASS | PASS (local, chờ live) |
| DATA-03 | Báo cáo dedupe/đúng phạm vi đơn vị, thi thử/luyện tập tách riêng, điểm 0 được tính; khóa sổ HC-KT 2026-12, Yên Thế 2026-12 vẫn mở | `test:wp06:integration`: 2 checks DATA-03 PASS. Không ghi dữ liệu thật/Production trong WP-06 (phạm vi local; REC-02 chỉ trên bản sao `dist` ở `/tmp`) | PASS (local, chờ live) |

## SEC — Bảo mật

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| SEC-01 | RBAC 5 vai trò × quyền, guest/pending/suspended bị từ chối; vào/nộp kiểm tra + phạm vi dân quân đúng người/đơn vị; store local: người học khác/cán bộ ngoài phạm vi không đọc/ghi được; Admin/Learner/guest route+permission+report; **khóa kỳ: Admin ghi assessment vào HC-KT 2026-12 bị `REGISTER_LOCKED`, cùng kỳ Yên Thế ghi được, người học không khóa được sổ** | `test:wp06:integration` 3 checks SEC-01 PASS + `test:wp06:evidence` 3 checks RBAC PASS (2026-12-28); backend vm harness khóa kỳ ở `test:wp06:backend` 1156 checks | PASS (local/store+vm harness, chờ live TEST RBAC) |
| SEC-02 | Cách ly Preview: thiếu/sai cấu hình thì chặn hoặc ghim TEST, không bao giờ trỏ Production | `test:wp06:integration`: SEC-02 PASS | PASS (local, chờ live) |
| SEC-03 | Quét secret `src`/`dist` không có literal dạng credential (không in giá trị); AI guard từ chối thiếu nguồn/injection/đang thi/suy diễn tư tưởng; AI handler local 401 chưa đăng nhập, 403 cross-origin | `test:wp06:integration`: 3 checks SEC-03 PASS; runbook chỉ liệt kê **tên** biến môi trường, workflow không thêm secret/`continue-on-error` | PASS (local/tĩnh, chờ live) |

## E2E — Kiểm thử đầu-cuối

| ID | Nội dung | Bằng chứng | Trạng thái |
|---|---|---|---|
| E2E-01 | Integration WP-06 (`scripts/wp06-integration.test.mts`, `test:wp06:integration`): điểm 0 thật tính đúng khác no-data; trùng attempt tính một lần mọi màn hình; ôn/thi thử/chính thức/kiểm tra lại tách riêng, giữ điểm gốc; chuyển đơn vị giữ lịch sử, đổi phạm vi, khóa sổ không đổi; ranh giới tháng `[from, toExclusive)`; lỗi tải không thành 0 giả | Chạy local 2026-12-28: **28/28 PASS** (gồm DATA/SEC/FIX-03/E2E/REC-01/PERF-02). Phần live còn lại theo chính script: phiên/banner Preview trên trình duyệt, thao tác Admin/người học, RBAC backend TEST đã deploy | PASS (local, chờ live) |
| E2E-01..06 (bổ sung) | Chuỗi tường minh một dataset: điểm 0 thật, trùng attempt/event, tách ôn/thi thử/chính thức/kiểm tra lại, chuyển đơn vị, ranh giới tháng, lỗi tải không thành 0 — mỗi mục đối chiếu ≥2 đường suy ra độc lập (selector/profile/report) | `test:wp06:evidence` (`scripts/wp06-evidence.test.tsx`) local 2026-12-28: E2E-01..06 PASS trong tổng **12/12** (gồm RBAC/Golden-25/a11y DOM) | PASS (integration local, chờ live Preview) |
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

**Bổ sung rendered-DOM audit (SSR, 2026-12-28):** `test:wp06:evidence` render
thật component dùng chung (Button/IconButton/Chip/Input/Select/Alert/
EmptyState/Badge/link/img) bằng `react-dom/server` (5.970 byte markup) rồi
audit DOM đã render theo phân loại axe-style: **Critical=0, Serious=0,
Moderate=0** (tên nút/link, nhãn trường qua `label for=id`, `aria-describedby`
không treo, không trùng id, không tabindex dương, không aria-hidden focusable,
img có alt). Negative control cùng auditor trên markup lỗi cố ý: gắn cờ
**Critical=4, Serious=4** — auditor không rỗng. Audit tĩnh toàn repo
(`test:wp06:a11y`, 97 file): Critical=0, Serious=0, Moderate=6 (3 autoFocus
OfficialExam, 3 duplicate-id nhánh loại trừ). **Giới hạn giữ nguyên:** đây là
SSR markup component + audit tĩnh, **không phải axe-core** (không có trong
node_modules) và không phải DOM ghép toàn ứng dụng/screen reader — phần đó
vẫn live Preview.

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

**PERF bổ sung phân lớp (2026-12-28, `test:wp06:perf` =
`scripts/wp06-perf-local.mts`, 5 run/lớp, median; FE-0 10 vòng sau 2 warmup):**

| Lớp | Chỉ số | Median đo thật | Trước/sau |
|---|---|---|---|
| Frontend derive | FE-1 Học tập list 23 bài | 0,340–0,342 ms/iter | Trước vòng FIX-05: 7,71 ms → nay ~0,34 ms |
| Frontend derive | FE-2 aggregate 574 người × 6 lượt | 0,81–1,19 ms | — |
| Frontend tĩnh | FE-0 index+JS+CSS localhost | 6,46 / 7,80 / 11,89 ms (3 lượt, nhiễu localhost lớn) | Baseline c748a86 lượt 2: 7,569 ms — cùng bậc, không kết luận nhanh/chậm thật |
| Frontend tĩnh | FE-0 bytes tải đầu raw/gzip9 | 868.248 / 255.581 | c748a86: 850.781 / 251.181 → raw +2,05%, gzip **+1,75%** (trong ngưỡng 10%) |
| API client | API-1 overhead (tổng − upstream median) | 0,24–0,43 ms | Trước: 0,32 ms — cùng bậc |
| Upstream (mock) | UP-1 latency tiêm 30 ms | 30,59–30,83 ms | Mock có chủ đích; **không phải** Apps Script/mạng thật |

Giới hạn: synthetic + mock upstream + localhost; chưa đo Preview/mạng thật/
Apps Script thật — phần live sau upload mới kết luận được độ trễ nghiệp vụ.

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
| `test:wp06` local | PASS 2026-12-28: backend **1156** checks (FE actions=101, routes TEST=104 PROD=104), integration **28/28**, evidence **12/12**, a11y tĩnh Critical=0/Serious=0/Moderate=6, release **10/10**, exam-backends **116** checks (BE-02 source tích hợp); còn phần live Preview/Admin/người học theo ghi chú của script | PASS (local) |
| Regression toàn bộ local 2026-12-28 (vòng bổ sung baseline 8ad53fe) | `test:wp01` PASS; `test:wp02` PASS (gồm API08 session 5/5); `test:wp03-batch1` PASS (10/10 + lesson upload + LIB); `test:wp03-batch2` PASS (attendance 14/14 + interactive); `test:wp03-batch3` PASS (B3-02 10/10 + B3-05); `test:wp03-batch4` PASS (FIX-01 16 + verifier); `test:wp04` PASS (responsive 11 widths, news 96, wp04 167, AI golden 166 assertions, learner R13–R20); `test:wp05` PASS (152 assertions + responsive 11/11) sau sửa typo script responsive `.mts`→`.mjs` trong `package.json` (trước sửa: MODULE_NOT_FOUND, wp05-ui vẫn 152 PASS); `test:ai` PASS (giả lập provider key/quota/model/rate-limit); `test:wp06` PASS vòng bổ sung (backend 1156 + integration 28/28 + evidence 12/12 + a11y Critical/Serious=0 + release 10/10 + exam-backends 116); `lint` PASS; `build` PASS | PASS (local) |

CI baseline vòng này: **#650 tại `8ad53fe`** (theo điều phối; vòng bổ sung không
upload nên chưa có CI cho HEAD cuối — HEAD cuối + CI tương ứng cập nhật sau
upload vào runbook). Lệnh local tương đương đã chạy PASS toàn bộ (mục dưới).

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
- BE-02 **BLOCKED deploy TEST thật**: source đã tích hợp + 116 checks PASS; chờ chủ sở hữu cấu hình Script Properties, sao lưu, xác nhận Drive API và deploy project TEST giữ URL.
- DATA/SEC/E2E/REC-01/PERF-02 **PASS local** (`test:wp06:integration` 28/28, gồm
  sửa session retry), chờ kiểm chứng live Preview/Admin/người học + backend TEST đã deploy.
- PERF-01 PASS trong ngưỡng 10% (số đo local); REC-02 PASS diễn tập rollback local
  (RTO 41,6/70,8 ms, RPO 0 phạm vi artifact, checksum khớp).
- UI-01 **PASS phạm vi audit tĩnh local**: 28/28 nhãn trường, 17/17 `type` nút,
  3/3 heading đã sửa và quét lại 0 phát hiện thật; axe/screen reader/live chờ nghiệm thu.
- CI-01 cấu hình DONE, regression local toàn bộ WP-01–WP-06 + `test:ai` + lint + build
  PASS; chờ lần chạy Actions thật sau khi được phép upload.
- 7 Release Gate: **PENDING PRODUCTION AUTHORIZATION**.
- Kết luận vòng bổ sung baseline `8ad53fe`: bằng chứng local/runtime cách ly
  đã tối đa trong phạm vi (E2E-01..06 chuỗi 12/12 evidence, RBAC+khóa kỳ,
  Golden-25 25 case 5×5 + pipeline sim 25/25/166 assertions, a11y tĩnh +
  rendered-DOM SSR Critical/Serious=0, perf phân lớp frontend/API/upstream,
  migration/backup/rollback bản sao TEST RTO ~1,6–2,3 ms/RPO 0/checksum/idempotent).
  **Chưa DONE**: còn phụ thuộc (1) live Preview sau upload — Admin/Learner bấm
  thật, RBAC backend TEST đã deploy, Golden-25 live verifier, axe/screen
  reader DOM ghép, perf mạng thật; (2) **BE-02 source đã tích hợp, chờ deploy TEST thật**;
  (3) 7 Release Gate **PENDING PRODUCTION AUTHORIZATION** riêng. Chưa READY
  FOR RELEASE AUTHORIZATION.

## FINAL FIX & RELEASE READINESS (baseline 40f153e, local)
| FIX | Bằng chứng | Mức | Trạng thái |
|---|---|---|---|
| FIX-01 | 5/5 quality type + guard, vm harness, 1156 checks | integration local | PASS, chờ live Apps Script |
| FIX-02 | Source gốc tích hợp + harness 116 checks | runtime cách ly | BLOCKED deploy TEST thật |
| FIX-03 | learningLoadDisplay initial/retry/timeout/stale/empty/success, integration 28/28 | unit/integration | PASS local, chờ live Preview |
| FIX-04 | E2E-01..06 + RBAC local 28/28, Golden-25 166 assertions | integration local | PASS local, chờ live Admin/Learner riêng + Golden live |
| FIX-05 | A11y audit tĩnh phân loại Critical=0 Serious=0 Moderate=6; perf nghiệp vụ local FE derive 7,71→0,41ms, API overhead 0,32ms | static/local | PASS phạm vi, không phải axe/DOM thật hay mạng thật |
| FIX-06 | Migration dry-run idempotent, checksum, rollback 4 lớp RTO ~2,0ms RPO 0 trên bản sao synthetic, release 10/10 | integration local | PASS tiền phát hành, gate vẫn PENDING PRODUCTION AUTHORIZATION |
| FIX-07 | Production bundle endpoint TEST 0 file, Preview ghim TEST, package trùng key 0, runbook/checksum cập nhật | integration/build | PASS local |
| FIX-08 | Regression WP-01..06 + test:ai + lint + build PASS local | integration | PASS local, chờ CI HEAD cuối |

## Bổ sung baseline 8ad53fe — phân mức bằng chứng (2026-12-28)

| Hạng mục | Bằng chứng vòng này | Mức | Còn thiếu |
|---|---|---|---|
| E2E-01..06 | `test:wp06:evidence` 6/6 chuỗi một dataset + integration E2E-1..6 trong 28/28 | integration local (logic thật, synthetic) | Bấm Admin/Learner live Preview |
| Golden-25 | 25 case/5 nhóm×5, evaluator PASS/FAIL/BLOCKED đúng; pipeline sim 25/25, 166 assertions (`test:wp04:ai-golden`) | unit/integration local | Live verifier `wp04_ai_golden=1` trên Preview TEST |
| RBAC | Admin/Learner/guest/ngoài phạm vi + khóa kỳ HC-KT chặn/Yên Thế mở (evidence 3 checks, integration SEC-01, backend vm 1156) | store local + vm harness | RBAC backend TEST đã deploy (live) |
| A11y | Tĩnh 97 file Critical=0/Serious=0/Moderate=6; rendered-DOM SSR component Critical=0/Serious=0 + negative control 4/4 | static + SSR markup | axe-core/screen reader/DOM ghép live |
| Perf | Phân lớp FE derive ~0,34 ms, FE tĩnh gzip +1,75% vs c748a86, API overhead 0,24–0,43 ms, upstream mock 30,6 ms | local synthetic/mock/localhost | Preview/mạng/Apps Script thật |
| Migration/backup/rollback | Dry-run không ghi, apply idempotent (re-run changes=0), checksum ổn định; rollback 4 lớp bản sao TEST RTO=1,6–2,3 ms (các lượt đo), RPO=0/0 giao dịch mất, journal replay idempotent, HC-KT khóa/Yên Thế mở sau rollback (`test:wp06:release` 10/10) | bản sao cách ly synthetic | Gate Production thật (ORG-08/DI-10/DI-11) |
| Regression | WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05, `test:ai`, `test:wp06` (1156+28/28+12/12+a11y+10/10+115), `lint`, `build` — PASS local 2026-12-28 | integration local | CI HEAD cuối sau upload |
| BE-02 | Source gốc Kiểm tra/Thi thử đã tích hợp patch bảo mật, chấm máy chủ, chống trùng, identity token, DQTV/LLTT tách; vm harness 116 checks PASS | runtime cách ly | **BLOCKED deploy TEST thật** (Script Properties, sao lưu, Drive API, deploy giữ URL do chủ sở hữu) |
| 7 Release Gate | ORG-05/06/08, BR-11, DI-07/10/11 | — | **PENDING PRODUCTION AUTHORIZATION** (riêng, không đóng bằng bằng chứng TEST) |

## Bổ sung baseline e54c636 — bảo mật Kiểm tra/Thi thử (2026-12-28)

| Hạng mục | Bằng chứng vòng này | Mức | Còn thiếu |
|---|---|---|---|
| Kiểm tra chính thức | Cấp đề chỉ POST `startAttempt` xác thực phiên/đối tượng/phạm vi đơn vị/điều kiện kỳ; GET `questions` đóng (`start_attempt_required`); response không đáp án đúng/giải thích (`correct=-1`); máy chủ quản lý lượt sheet `Attempts` snapshot đóng băng + chấm điểm; đáp án chỉ công bố sau nộp khi `revealAnswers` của kỳ cho phép | runtime cách ly vm harness | Deploy bản mới lên project TEST Kiểm tra + kiểm chứng live Preview |
| Thi thử | Lượt phía máy chủ ràng buộc bộ câu hỏi (định danh duy nhất, snapshot); nộp từ chối câu ngoài đề (`question_not_in_attempt`)/trùng (`duplicate_question`)/tổng số sai; `mock` không trả đáp án, tính điểm/xếp hạng; `practice` (tự luyện) xem đáp án + review, ghi `mode=practice`, loại khỏi xếp hạng; DQTV/LLTT tách theo examCode/đối tượng, thống kê riêng | runtime cách ly vm harness | Deploy bản mới lên project TEST Thi thử + kiểm chứng live |
| Idempotency | `attemptId` bắt buộc hợp lệ (8–128 ký tự), ràng buộc tài khoản/bankId/examCode/bộ đề + fingerprint đáp án; retry cùng đáp án = duplicate không ghi thêm, khác đáp án/chéo tài khoản = `attempt_id_conflict`; khóa không dùng tên kỳ (bankId/examCode trong siêu dữ liệu); nộp đồng thời serialize bằng LockService | runtime cách ly vm harness (nộp trùng/xung đột/chéo tài khoản; đồng thời thật chưa đo live) | Kiểm chứng nộp đồng thời/retry mạng thật trên TEST đã deploy |
| Harness | `test:wp06:exam-backends` **152 checks PASS** (trước 116) | runtime cách ly | — |
| Regression | WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05, `test:ai`, `test:wp06`, `lint`, `build` PASS local 2026-12-28 | integration local | CI/Preview HEAD cuối sau upload |
| BE-02 | Source + frontend `startAttempt` đã sẵn sàng; hai project TEST đã được chủ sở hữu tạo/setup ở vòng trước, bản code vòng này chưa deploy | runtime cách ly | **BLOCKED deploy bản mới TEST + live verify** (chủ sở hữu dán bản full, deploy giữ URL) |
| 7 Release Gate | ORG-05/06/08, BR-11, DI-07/10/11 | — | **PENDING PRODUCTION AUTHORIZATION** (riêng) |

Kết luận vòng e54c636: **BLOCKED — chưa DONE** cho tới khi bản Kiểm tra/Thi thử
mới được deploy lên hai project TEST và kiểm chứng live (mở lượt, nộp, nộp
trùng, đối chiếu sheet) trên Preview đúng HEAD cuối; 7 Release Gate báo riêng.

## Bổ sung baseline ce4bd30 — một lượt chính thức + Preview pin TEST (2026-12-28)

| Hạng mục | Bằng chứng vòng này | Mức | Còn thiếu |
|---|---|---|---|
| Kiểm tra chính thức một lượt | Backend kiểm tra lịch sử hoàn thành theo userId/username + bankId (Attempts đã nộp + Results_SUM); sau nộp mở lượt hai bằng attemptId mới bị `official_attempt_already_completed`; tiếp tục lượt đang làm trả đúng lượt cũ; kiểm tra lại chỉ khi quản lý cấp phép `grantRetake` (vai trò quản lý + lý do nhiệm vụ/quyết định, người học tự cấp bị `forbidden`, mỗi phép dùng một lần, kết quả gốc giữ nguyên) | runtime cách ly vm harness | Deploy bản full mới lên project TEST Kiểm tra + live verify |
| Frontend chấm máy chủ | OfficialExam/examService không tính đúng/sai từ đáp án chưa công bố (`correct=-1`), bỏ trống không thành đúng, thiếu mã lượt máy chủ thì không nộp và không tự tạo attemptId lúc nộp, kết quả UI chỉ từ số câu máy chủ xác nhận (đúng+sai+bỏ trống=tổng), đáp án chưa công bố không lưu Hồ sơ/cache/xem lại (chỉ review máy chủ trả), tự luyện `practice` loại khỏi xếp hạng thi thử | unit + static contract + vm harness | Live Preview Admin/Learner |
| Preview pin backend TEST | `previewBackend` ghim VITE_EXAM_API_URL → Kiểm tra TEST, VITE_MOCK/TRY_EXAM_API_URL → Thi thử TEST chỉ trong build deploy-preview; Production bundle kiểm chứng không chứa hai endpoint TEST, Preview bundle có đủ (wp06-release-gates) | integration local + bundle thật | CI/Preview HEAD cuối sau upload |
| Harness | `test:wp06:exam-backends` **168 checks PASS**; `test:official-exam` 9/9 | runtime cách ly | — |
| 7 Release Gate | ORG-05/06/08, BR-11, DI-07/10/11 | — | **PENDING PRODUCTION AUTHORIZATION** (riêng) |

Kết luận vòng ce4bd30: **BLOCKED deploy bản full mới lên hai project TEST +
live verify — chưa DONE**; chủ sở hữu dán hai bản full (giữ setup), deploy
giữ URL, sau đó kiểm chứng live mở lượt/nộp/nộp trùng/kiểm tra lại cấp phép/
đối chiếu sheet trên Preview đúng HEAD cuối. 7 Release Gate báo riêng.

## Bổ sung baseline 5465540 — chunk recovery + grantRetake scope (2026-12-28)

| Hạng mục | Bằng chứng vòng này | Mức | Còn thiếu |
|---|---|---|---|
| Lỗi dynamically imported module | Nguyên nhân: không Service Worker; tab mở giữ chunk hash cũ, deploy mới đổi hash nên chunk lazy 404. `lazyRoute` bọc mọi lazy route: lỗi chunk -> reload tối đa 1 lần/5 phút (sessionStorage), lần hai lên ErrorBoundary, không reload vô hạn; nháp bài localStorage + attemptId máy chủ giữ nguyên qua reload. `public/_headers`: index no-cache, /assets/* immutable. `test:wp06:chunk` 16 checks PASS | unit + static | Live: mở app, deploy bản mới, chuyển phân hệ Kiểm tra không lỗi/mất nháp |
| grantRetake phạm vi | Backend: vai trò quản lý; tài khoản đích phải tồn tại + đang hoạt động (`user_not_found`); không tự cấp kể cả admin; quản lý thường chỉ cấp cùng đơn vị (admin toàn phạm vi), thiếu đơn vị fail-closed `forbidden`; căn cứ nhiệm vụ/quyết định bắt buộc; chỉ cấp khi đã có kết quả gốc; target khớp bank/người học; nhật ký RetakeAuthorizations, mỗi phép một lượt, kết quả gốc giữ nguyên. Harness giữ **176 checks PASS** | runtime cách ly vm harness | Deploy bản full Kiểm tra mới lên project TEST + live grant/retake |
| Giao diện cấp phép/kiểm tra lại | Admin: nút "Cấp phép kiểm tra lại" trên dòng kết quả chính thức + form căn cứ nhiệm vụ/quyết định (examService.grantRetake). Người học: nút "Kiểm tra lại (chỉ khi đã được quản lý cấp phép)" ở màn kết quả, backend quyết định phép, lỗi hiển thị tiếng Việt | static + lint | Live Admin cấp phép -> người học kiểm tra lại trên Preview |
| 7 Release Gate | ORG-05/06/08, BR-11, DI-07/10/11 | — | **PENDING PRODUCTION AUTHORIZATION** (riêng) |

Kết luận vòng 5465540: **BLOCKED deploy bản full Kiểm tra mới + live verify
chuyển phiên bản/grant-retake — chưa DONE**; không thêm mock thay live.

## FINAL LIVE ACCEPTANCE FIX (29/12/2026, baseline d2f71ed)

- R01 số câu: bỏ mặc định 50, backend đếm câu hợp lệ thực tế, kỳ số câu không hợp lệ bị khóa mở/phát hành; test:r01-r03 516 PASS, exam-backends 207 PASS. Live chờ deploy hai Apps Script TEST + Preview HEAD mới.
- R02/R06 quyền tham gia: helper examEligibility dùng chung Trang chủ/Kiểm tra/backend; kỳ TEST WP06 synthetic là kỳ chung, phase01lifecycle thuộc phạm vi, phase01testlearner admin không làm bài. Test 21/21 PASS.
- R03 thời hạn: không còn sentinel 275760, không giới hạn hiển thị "Không giới hạn".
- R04 cảnh báo Trang chủ: rankings/leaderboard chỉ tải khi mở Xếp hạng; cảnh báo Dashboard nêu tên API lỗi.
- Regression WP-01..06, test:ai, lint, build PASS local. 7 Release Gate: PENDING PRODUCTION AUTHORIZATION.

## FINAL CLOSURE (baseline 2ae851a) — P1 khôi phục kết quả sau tải lại
- Nguyên nhân: `getExamHistory` chỉ đọc lịch sử backend Auth; kết quả kỳ ngân hàng Apps Script nằm ở backend Kiểm tra (`results`) / Thi thử (`myResults`) nên sau F5 lịch sử biến mất, nút Bắt đầu hiện lại dù backend chặn lượt hai. API `results` cũng chỉ trả tổng hợp, thiếu attemptId/bankId/điểm từng lượt.
- Khắc phục: backend Kiểm tra `results` trả `attempts[]` chi tiết (attemptId, bankId, userId, score, correct/wrong/skip/total, kind, authorizationId, baselineAttemptId); Thi thử `myResults` trả correct/wrong/skip/score10 (cột Sai/Bỏ trống mới); frontend `examHistoryRestore` chuẩn hoá + gộp theo attemptId vào `getExamHistory`, lỗi nguồn là lỗi tải thật (không giả chưa có lịch sử, nút Bắt đầu chính thức bị chặn khi lịch sử lỗi tải); thẻ hiện Xem kết quả, không hiện Bắt đầu khi đã có lượt.
- Kiểm tra lại: grantRetake ghi baselineAttemptId (lượt gốc), submit kiểm tra lại ghi baseline vào siêu dữ liệu, kết quả mới độc lập liên kết gốc, gốc giữ nguyên; Admin phải xác nhận nhiệm vụ khắc phục đã hoàn thành trước khi cấp phép; người học có nút kiểm tra lại khi đã hoàn thành khắc phục, backend quyết định phép.
- Bằng chứng local: `test:wp06:history` 5 checks PASS (4/10 khôi phục, thi thử 10/10 là mock, dedupe, retake liên kết gốc); hồi quy WP-01..06, test:ai, lint, build PASS.
- BLOCKED live: chủ sở hữu deploy hai bản full TEST mới giữ URL, upload PR #4, live verify F5/Ctrl+F5/đăng nhập lại attempt 4/10 + thi thử 10/10, luồng kiểm tra lại đầy đủ, Golden-25/RBAC/a11y/perf/rollback live. Bảy Release Gate Production: PENDING PRODUCTION AUTHORIZATION riêng.

## FINAL CLOSURE REMAINING (baseline 041bed4, CI #700) — WP06-R05B
- Nghiệm thu độc lập đã xác nhận khôi phục 4/10 chính thức + 10/10 thi thử; bảo toàn.
- R05B: App truyền đầy đủ `sourceStates.examHistory` + `onRetryExamHistory` (thử lại đúng nguồn examHistory) xuống OfficialExam, bỏ boolean attemptsLoadError. Helper `examHistoryLoad`: idle/loading/stale = "Đang xác minh lịch sử kiểm tra…", error/stale-lỗi = lỗi tải + Thử lại tải lịch sử, success/empty = đã xác minh. Chưa xác minh tuyệt đối không hiện/cho Bắt đầu chính thức (kể cả deep-link tự mở và kiểm tra lại; handleStartExam chặn), chỉ bắt đầu khi backend xác nhận chưa có lượt + đủ điều kiện (`canStartOfficialExam`).
- Kiểm thử tích hợp quá trình tải `test:wp06:history-load` 24 checks PASS: idle→loading API chậm→error→thử lại→success 4/10+10/10 giữ nguyên không trùng, stale tải lại chặn, trống thật được bắt đầu, SSR first-paint idle/loading/stale/error không nút Bắt đầu, wiring App/OfficialExam.
- BLOCKED live: upload PR #4 + Preview F5/Ctrl+F5 vào thẳng Kiểm tra, API chậm/lỗi giả lập live, luồng kiểm tra lại TEST ORG04 (Admin giao/xác nhận khắc phục, cấp phép, nộp lần hai, gốc 4/10 giữ nguyên, phép một lần), Golden-25/RBAC/backup-restore/rollback/a11y live HEAD cuối. Apps Script TEST Kiểm tra v7/Thi thử v8 không đổi vòng này. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## FINAL FIX R07 (baseline d28b978, CI #706) — result_sheet_header_mismatch
- Nguyên nhân: `RetakeAuthorizations` trên TEST là bảng cũ 11 cột; schema mới 12 cột thêm `baselineAttemptId` nhưng `ensureRetakeAuthorizations_()` chỉ assert, không migration như Attempts, nên startAttempt/grantRetake ném `result_sheet_header_mismatch`.
- Khắc phục: `migrateSheetHeaders_()` dùng chung Attempts/RetakeAuthorizations/Results_SUM/Results_DET — chỉ bổ sung cột thiếu ở cuối khi tiêu đề hiện có là tiền tố chính xác của schema mới, sao lưu bản sao `Backup_<bảng>_<thời gian>` trước khi sửa, không ghi đè/xóa/dịch dữ liệu, idempotent; schema lạ dừng an toàn báo `result_sheet_header_mismatch:<bảng>:col<n>:expected=…:actual=…`. Thi thử `ensureHeaders` bổ sung sao lưu tương tự (Tổng hợp 12→14 cột Sai/Bỏ trống). Không vô hiệu kiểm tra schema/bảo mật; R05/R05B không sửa.
- Bằng chứng local: `test:wp06:exam-backends` 222 checks PASS — bảng cũ 11→12 cột có sao lưu 11 cột, dòng lịch sử nguyên vẹn, chạy lần hai không sao lưu/trùng cột, bảng mới 12 cột, schema lạ báo đúng bảng/cột, chưa cấp phép nhận `official_attempt_already_completed`, cấp phép ghi baselineAttemptId=lượt gốc, kiểm tra lại một lượt, gốc giữ nguyên; Thi thử Tổng hợp 12→14 idempotent.
- BLOCKED live: upload PR #4; chủ sở hữu deploy bản full Kiểm tra TEST (và Thi thử TEST) giữ URL, không chạy setup lại — migration tự chạy lần gọi đầu, kiểm tra sheet Backup_RetakeAuthorizations_* xuất hiện và bảng đủ 12 cột; live luồng kiểm tra lại TEST ORG04 trọn vẹn, gốc 4/10 + thi thử 10/10 giữ nguyên, Golden-25/RBAC/backup-restore/rollback/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Nội dung chưa đóng (baseline 1d3ac39, CI #709) — API Admin + đồng bộ + ra khỏi lực lượng
- Golden-25 live tại HEAD 1d3ac39: **25/25 PASS** (nghiệm thu độc lập xác minh; verifier 17/17, lịch sử thi thử 10/10 khôi phục, thẻ synthetic 5 câu).
- API Admin truy vấn kết quả người học: `adminResults` ở backend Kiểm tra (chính thức + kiểm tra lại) và Thi thử (mock/practice) — RBAC backend: admin toàn phạm vi, quản lý khác chỉ đơn vị mình, người học `forbidden`, ngoài phạm vi không lộ dòng; `assessment_results` backend Auth siết cùng phạm vi (admin toàn bộ, quản lý cùng đơn vị/phạm vi dân quân). Frontend quản lý đồng bộ qua `getAdminExamResults` gộp vào lịch sử, dedupe theo attemptId với Auth/chính mình, loại rõ original/retake/mock/practice, thi thử không vào sổ chính thức, không nhân bản.
- Người đã ra khỏi lực lượng (`forceStatus=left_force`): lịch sử kết quả giữ nguyên, Admin vẫn truy vấn kèm `forceStatus` + `retakeEligible=false`, giao diện ghi "Đã ra khỏi lực lượng (giữ lịch sử)" và ẩn nút cấp phép; điều kiện thi lại kiểm tra riêng ở backend: `grantRetake` và mở lượt kiểm tra lại đều bị `learner_left_force`, không nới RBAC.
- Quy trình synthetic đang thuộc lực lượng (harness): kết quả gốc chưa đạt → Admin xác nhận khắc phục + cấp phép kèm căn cứ → kiểm tra lại đúng một lượt liên kết baselineAttemptId, gốc giữ nguyên, phép đã dùng không mở thêm; chưa cấp phép bị chặn, tự cấp bị chặn.
- Bằng chứng: `test:wp06:exam-backends` **242 checks PASS** (thêm adminResults phạm vi/dedupe/loại lượt, left-force giữ lịch sử + chặn thi lại, cả hai backend); RBAC/backup-restore (migration sao lưu R07)/rollback/a11y theo bằng chứng WP-06 hiện có + verifier live 17/17 tại 1d3ac39.
- BLOCKED live: upload PR #4; chủ sở hữu deploy bản full Kiểm tra TEST + Thi thử TEST + Auth TEST (V6_PRO_SHEET_API_REBUILT_STAGING) giữ URL, không chạy setup lại; live Admin truy vấn kết quả TEST ORG04 trong phạm vi, luồng khắc phục→xác nhận→cấp phép→kiểm tra lại một lượt, đối chiếu Hồ sơ/sổ/Báo cáo sau tải lại, Golden-25/RBAC/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Thống nhất nguồn Báo cáo Admin (baseline 7a2f66d, CI #716)
- Nguyên nhân: `AdminPanel.tsx` phân hệ Báo cáo (`loadOfficial`) vẫn truy vấn nguồn cũ `/api/exams/:id/results` theo từng kỳ, chưa tích hợp `getAdminExamResults`; nguồn cũ thiếu kết quả kỳ ngân hàng Apps Script nên Báo cáo lệch Kiểm tra/Hồ sơ/Chất lượng (vốn dùng `examAttempts` từ `getExamHistory` đã gồm API Admin).
- Khắc phục: Báo cáo tải `examService.getAdminExamResults()` gộp dedupe theo attemptId với `examAttempts` chung (`mergeExamHistory`), lọc kỳ theo alias id/bankId; truy vấn mới lỗi chỉ dùng bản đã tải thành công và đánh dấu chưa đầy đủ, chưa có bản nào/lỗi tải lịch sử thì báo lỗi tải không giả 0. Không còn gọi nguồn cũ theo kỳ.
- Người đã ra khỏi lực lượng: `isLeftForceRecord`/`attemptInReportScope`/`learnerInScope` giữ lịch sử chính thức/thi thử/kiểm tra lại trong Báo cáo (kể cả không còn trong danh bạ, trừ bản ghi chứng minh đơn vị khác; lọc thôn/đối tượng không gán bừa khi không xác định), mục chính thức nêu số kiểm tra lại + số lịch sử ra khỏi lực lượng; quân số hiện tại (`scopeUsers`) loại người ra khỏi lực lượng. Kỳ đã khóa sổ không sửa dữ liệu, số liệu giữ nguyên.
- Bằng chứng: `test:wp06:report-unified` PASS (gắn vào `test:wp06`) — cùng kỳ 30 ngày/cùng phạm vi Báo cáo = Kiểm tra (officialSummary/mockAttempts trên scopedAttempts) = Chất lượng = Hồ sơ; dedupe attemptId, gốc 4/10 + kiểm tra lại liên kết baseline giữ nguyên, thi thử tách riêng, 2 lịch sử ra khỏi lực lượng tính trong kết quả nhưng ngoài quân số hiện tại, kỳ khóa sổ đúng 1 lượt, lọc thôn đúng. `test:report` PASS; hồi quy WP-01..06, test:ai, lint, build PASS local.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Preview/checksum (không đổi Apps Script, không deploy lại backend); live Admin đối chiếu cùng kỳ 30 ngày/cùng phạm vi: Kiểm tra (chính thức/thi thử) = Báo cáo (mục Kiểm tra chính thức + Thi thử) = Hồ sơ = Chất lượng, gồm gốc/kiểm tra lại/lịch sử ra khỏi lực lượng/kỳ khóa HC-KT không sai lệch, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Thống nhất định nghĩa số liệu (baseline 46c277a)
- Live đã thống nhất: Kiểm tra/Báo cáo/Chất lượng chính thức 15 lượt, 11 người, TB 4,5, đạt 7/15; thi thử 5 lượt TB 6,4.
- Hiệu quả: trước đây `liveMetrics` lấy mọi MEMBER nên cộng lượt kỳ khóa HC-KT ngoài phạm vi (16 lượt TB 4,3). Nay điểm chính thức Hiệu quả dùng `officialLearnerIds` = phạm vi Yên Thế + lịch sử ra khỏi lực lượng trong phạm vi (`attemptInReportScope`), cùng Chất lượng/Báo cáo/Kiểm tra; hoàn thành nhiệm vụ dùng quân số hiện tại thuộc phạm vi. Kỳ khóa trong phạm vi giữ nguyên, ngoài phạm vi không cộng, không sửa sổ khóa. Nhãn kỳ đo/phạm vi ghi rõ.
- Quân số hiện tại một định nghĩa với Người học/Quản lý lực lượng: hồ sơ lực lượng Ban CHQS xã Yên Thế (`isMilitiaPerson`), dedupe tài khoản, đang phục vụ + tạm vắng; quản lý không hồ sơ lực lượng/trùng tài khoản/ra khỏi lực lượng không cộng, chi tiết nêu số ra khỏi lực lượng giữ lịch sử.
- Hồ sơ: Tóm tắt chỉ huy + Ma trận rủi ro đọc cùng lịch sử chính thức/thi thử (`buildLearnerProfile`) với khối Bằng chứng; điểm TB kiểm tra/thi thử và rủi ro điểm thấp không còn `--`/chưa có lượt khi lịch sử có lượt.
- Practice: `aggregatePracticeEvents` tách `submittedCount` (lượt nộp gồm không điểm) và `scoredCount` (lượt có điểm); Báo cáo nhãn rõ Lượt nộp ôn tập/Lượt ôn tập có điểm, TB chỉ từ lượt có điểm (live 2 nộp, 1 có điểm, TB 6).
- Bằng chứng: `test:wp06:report-unified` mở rộng PASS các trường hợp trên; hồi quy WP-01..06, test:ai, lint, build (ghi kết quả vòng này khi chạy xong).
- BLOCKED live: upload PR #4 ghi HEAD/CI/Preview/checksum (chỉ frontend, không deploy lại Apps Script); live đối chiếu Hiệu quả = chính thức 15 lượt TB 4,5, quân số Báo cáo = đang phục vụ Người học, Hồ sơ tóm tắt/rủi ro khớp lịch sử, practice 2 nộp/1 có điểm/TB 6, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Lệch Hồ sơ/practice còn lại (baseline 434e793)
- Live đã thống nhất: chính thức 15 lượt/11 người/TB 4,5, thi thử 5, quân số 51, Golden PASS.
- Nguyên nhân Hồ sơ: khối Lịch sử kiểm tra (`ProfileQuizHistory`) chỉ đọc sự kiện ôn tập QUIZ_SUBMIT, trong khi Tóm tắt/rủi ro đọc lịch sử chính thức/thi thử (`buildLearnerProfile`) nên TB 5,5 từ 4 thi thử nhưng lịch sử báo Chưa có. Khắc phục: khối "Lịch sử kiểm tra/ôn tập" nhận cùng `examHistory`, hiển thị chính thức/kiểm tra lại/thi thử/ôn tập nhãn rõ loại lượt, ghi kỳ (kiểm tra/thi thử mọi lượt máy chủ ghi nhận; ôn tập 30 ngày, chạm 100 sự kiện đã tải thì ghi số tối thiểu). Tóm tắt TB ghi kèm số lượt chính thức/thi thử.
- Practice Báo cáo: chỉ số ôn tập/thi thử ghi rõ kỳ (kèm khoảng ngày), phạm vi đơn vị/thôn/đối tượng/kỳ kiểm tra và loại lượt ngay tại detail; nguồn chạm giới hạn bản ghi (analytics 500/official) hiện cảnh báo tại chỉ số + ghi chú mục + sourceNotes nêu đúng nguồn, số ghi là tối thiểu chưa đầy đủ, không sai âm thầm. Cùng kỳ/cùng phạm vi thi thử Báo cáo = Kiểm tra.
- Bằng chứng: `test:wp06:report-unified` mở rộng PASS (4 thi thử TB 5,5 khớp 4 dòng lịch sử; practice nhãn kỳ/phạm vi; truncated cảnh báo tại chỉ số). Hồi quy WP-01..06, test:ai, lint, build ghi kết quả vòng này.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Preview/checksum (chỉ frontend, không deploy lại Apps Script); live Hồ sơ Phase01 Test Learner lịch sử khớp tóm tắt TB 5,5/4 thi thử, Báo cáo practice 30 ngày nhãn kỳ/phạm vi đối chiếu Kiểm tra/Chất lượng cùng kỳ/cùng phạm vi, cảnh báo giới hạn bản ghi đúng nguồn, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Báo cáo thoáng hiện số một phần sau tải lại (baseline 4b115d1)
- Live: Hồ sơ/practice/chính thức đã thống nhất, Golden/verifier PASS; còn ngay sau reload Báo cáo thoáng hiện 1 lượt chính thức/1 practice trước khi gộp đủ 15/5.
- Nguyên nhân: `AdminPanel` không nhận `examAttemptsLoadState` (App mount trực tiếp cũng chưa truyền), Báo cáo chạy/gộp và công bố số ngay khi `examAttempts` chưa xác minh, xóa bản cũ thành rỗng trong lúc tải, và effect phụ thuộc identity `exams`/`examAttempts` nên bản gộp một phần được công bố như số cuối trước bản đầy đủ.
- Khắc phục: cổng xác nhận hai nguồn `reportLoadDisplay` (`src/utils/reportLoad.ts`) — chỉ hiện số cuối khi `sourceStates.examHistory` đã xác minh (success/empty) VÀ lần truy vấn Admin của Báo cáo (`getAdminExamResults` gộp dedupe attemptId với `examAttempts`) gộp xong cho đúng kỳ/kỳ kiểm tra; danh sách kỳ phải ổn định. Đang tải/gộp: chỉ trạng thái tải, hoặc bản đã xác nhận cùng kỳ gắn nhãn "bản đã xác nhận trước đó, chưa phải số cuối"; kỳ mới không mượn số kỳ cũ. Lỗi tải phân biệt chưa có dữ liệu, có Thử lại tải kết quả đúng nguồn examHistory; trống thật đã xác nhận mới hiện 0. Chỉ số hoạt động, các mục, nhật ký và xuất CSV đều chờ xác nhận; không xóa bản xác nhận thành rỗng/một phần, lượt tải bị thay thế không ghi đè.
- Bằng chứng: `test:wp06:report-load` 20 checks PASS (gắn vào `test:wp06`) — idle/API chậm/examAttempts xong nhưng Admin chưa gộp/đang gộp đều không hiện số, cả hai nguồn xác nhận hiện số cuối, tải lại số cũ gắn nhãn cập nhật, lỗi giữ bản cũ + thử lại, trống thật khác lỗi, SSR first-paint AdminPanel Báo cáo idle/loading/stale/success-chưa-gộp/error không số một phần, wiring hai mount Admin. Hồi quy WP-01..06, test:ai, lint, build PASS local.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Preview/checksum (chỉ frontend, không deploy lại Apps Script); live reload vào thẳng Báo cáo không thoáng hiện 1/1, chỉ trạng thái tải rồi số cuối chính thức 15/thi thử 5 khớp Kiểm tra, giả lập nguồn chậm/lỗi, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Phân trang/tổng hợp ôn tập + E2E kiểm tra lại (baseline f461dae, CI #737)
- Live baseline: Báo cáo reload không thoáng hiện số một phần, chính thức 15/thi thử 5 khớp Kiểm tra, Golden-25 25/25, verifier 17/17 tại f461dae.
- Phân trang máy chủ: `analytics.events.adminlist`/`mine` cursor ổn định (CreatedAt desc, EventID desc), trang tối đa 500/200, trả total/hasNext/nextCursor/complete, cursor sai `INVALID_CURSOR`; lọc from/to phía máy chủ (trước đây bỏ qua). `analyticsRows_` đọc toàn bảng theo lô 1000, bỏ cắt âm thầm 2000 dòng cuối; summary/PEQI tổng hợp trên toàn bộ hàng đã lọc, bỏ slice 500.
- Frontend `adminListEventsAll`/`getMyEventsAll` lấy đủ mọi trang dedupe eventId; backend cũ không phân trang mà trả đầy 500 -> lỗi `ANALYTICS_PAGINATION_UNSUPPORTED`, thiếu total -> `ANALYTICS_INCOMPLETE`, không công bố số tối thiểu như số cuối. Áp dụng Báo cáo, Tổng quan, Chất lượng giáo dục, Hồ sơ (bỏ giới hạn 100).
- Bằng chứng: `test:wp06:pagination` 27 checks PASS — 1.250 QUIZ_SUBMIT trong kỳ qua 3 trang đủ không trùng, ngoài kỳ bị lọc, tổng hợp máy chủ khớp aggregatePracticeEvents, client gộp/dedupe/lỗi chưa đầy đủ, wiring không còn limit 500/100.
- E2E kiểm tra lại synthetic đang phục vụ (harness backend thật): gốc nộp -> tự mở lượt hai bị chặn, tự cấp bị chặn, thiếu căn cứ bị chặn -> Admin xác nhận nhiệm vụ khắc phục + cấp phép kèm căn cứ liên kết baselineAttemptId -> nộp kiểm tra lại một lượt chấm máy chủ, gốc giữ nguyên, phép đã dùng không mở thêm, adminResults original/retake dedupe; người ra khỏi lực lượng giữ lịch sử, không cấp/thi lại. `test:wp06:exam-backends` 242 checks PASS.
- RBAC/backup/restore/rollback/a11y/Golden: theo bằng chứng WP-06 hiện có (adminResults phạm vi, migration sao lưu R07, rollback drill cách ly, verifier a11y 17/17, Golden-25 live 25/25 tại f461dae); chạy lại tại HEAD cuối sau upload.
- BLOCKED live/deploy: upload PR #4 ghi HEAD/CI/Preview/artifact checksum; chủ sở hữu deploy Auth TEST `V6_PRO_SHEET_API_REBUILT_STAGING` từ bản full đã đồng bộ giữ URL (Kiểm tra/Thi thử TEST không đổi vòng này); live Báo cáo kỳ dài >500 sự kiện đủ số không cảnh báo cắt, Hồ sơ >100 sự kiện đủ, E2E kiểm tra lại synthetic đang phục vụ trên Preview, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Lệch Chất lượng nhiệm vụ + nhãn thẻ Hồ sơ (baseline 94919ac)
- Live: Chất lượng nhiệm vụ bắt buộc đến hạn 0/0 trong khi Tổng quan/Báo cáo cùng kỳ/phạm vi 2/4 (50%, quá hạn 2); thẻ Hồ sơ KẾT QUẢ CỦA TÔI/Kỳ kiểm tra hiện 0%/20% của thi thử dù chính thức 0 lượt.
- Nguyên nhân 1: Chất lượng có hai định nghĩa — thẻ Tổng quan dùng participation báo cáo nhiệm vụ máy chủ nhưng fallback/đang tải/lỗi thay bằng bài bắt buộc topics/progress, Hiệu quả (`liveMetrics`) luôn dùng topics/progress; effect tải báo cáo nhiệm vụ không phụ thuộc `canManageQuality` nên bản rỗng phạm vi cũ giữ thành 0/0.
- Khắc phục 1: một nguồn duy nhất `resolveAssignmentCompletion(participation, state)` cho thẻ Chất lượng, Hiệu quả (`completionOverride`) và xuất báo cáo — cùng Tổng quan/Báo cáo; đang tải hiện Đang tải, lỗi hiện Chưa tải được (không 0/0, không fallback topics/progress); đổi phạm vi quản trị tải lại báo cáo nhiệm vụ.
- Nguyên nhân 2: thẻ kết quả Hồ sơ mặc định kỳ đầu danh sách (thi thử đứng trước chính thức) và dòng chỉ ghi tên kỳ/nhãn chung Kỳ kiểm tra, không nhãn loại lượt.
- Khắc phục 2: mặc định kỳ kiểm tra chính thức, thi thử chỉ khi chọn rõ; tiêu đề thẻ và từng dòng nhãn Thi thử/Kiểm tra chính thức — tên kỳ; khử trùng hiển thị gồm loại lượt. Chính thức 0 lượt không hiện phần trăm thi thử dưới nhãn chính thức.
- Bằng chứng: `test:wp06:report-unified` mở rộng PASS (2/4 50% qua resolve + Hiệu quả override dù topics rỗng, loading/error không 0/0, nhãn loại lượt + mặc định chính thức, chính thức 0/thi thử 4 tách riêng). Hồi quy WP-01..06, test:ai, lint, build ghi kết quả vòng này.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Preview/checksum (chỉ frontend, không deploy lại Apps Script); live Chất lượng nhiệm vụ = Tổng quan/Báo cáo 2/4 50% (kể cả Hiệu quả), thẻ Hồ sơ chính thức 0 không % thi thử, chọn thi thử nhãn Thi thử rõ, Golden-25/a11y HEAD cuối. Bảy Release Gate: PENDING PRODUCTION AUTHORIZATION riêng.

## Đóng WP-06 (baseline 2cdb767, CI #750, Preview deploy-preview-4)

| Nhóm | Tổng | PASS | FAIL | PARTIAL | UNVERIFIED |
|---|---:|---:|---:|---:|---:|
| Data Reliability DATA-F01..06 | 6 | 6 local/integration | 0 | 0 | live >500/>100 synthetic trên backend TEST đã deploy |
| E2E RET-F01..10 | 10 | 10 backend harness | 0 | 0 | live Preview synthetic đang phục vụ trọn luồng |
| RBAC SEC-F01..05 | 5 | 5 local/integration | 0 | 0 | API trực tiếp 3 backend TEST + bundle Preview thật |
| Golden-25 | 25 | 25 live tại 2cdb767 (nghiệm thu độc lập) + 166 assertions local | 0 | 0 | chạy lại sau upload vòng đóng |
| Accessibility | 1 | Critical/Serious=0 audit tĩnh+SSR, verifier 17/17 live baseline | 0 | Moderate=6 | axe DOM ghép/screen reader/keyboard toàn trình |
| Backup/Restore/Rollback | 1 | 10/10 cách ly, RTO 3,1ms, RPO 0, checksum khớp | 0 | 0 | khôi phục Backup_* thật trên Sheets |
| CI/RC | 1 | regression WP-01..06/test:ai/lint/build PASS local vòng đóng | 0 | 0 | HEAD/CI/Deploy ID/Apps Script version sau upload+deploy vòng đóng |

- Sửa vòng đóng: Tổng quan không fallback recentEvents một phần khi lỗi phân trang; cursor chu trình/tổng lệch báo lỗi; làm tròn TB ôn tập thống nhất epsilon; danh sách kết quả Admin không cắt 100; grantRetake bắt buộc `remediationConfirmed=true` tại backend; người ra khỏi lực lượng không mở lượt chính thức mới, lịch sử giữ nguyên.
- Kiểm chứng: pagination 31 checks, exam-backends 242 checks, backend 1156, integration 28/28, evidence 12/12, release 10/10, a11y Critical/Serious=0.
- SHA-256 source: Auth TEST `b4e050aa…96020`, Kiểm tra `18456935…25986`, Thi thử `1e968e1e…55808`; full Kiểm tra TEST `40f20f8e…877e`.
- Kết luận vòng đóng: **WP-06 BLOCKED** cho tuyên bố DONE TEST VERIFIED cho tới khi upload PR #4, deploy Kiểm tra TEST bản full mới giữ URL, live E2E synthetic đang phục vụ + Golden/a11y/RBAC API trực tiếp tại HEAD cuối. Bảy Release Gate ORG-05/06/08, BR-11, DI-07/10/11 PENDING PRODUCTION AUTHORIZATION.

## Lỗi live Giao ôn tập liên kết (baseline 694c6fa)
- Nguyên nhân: lượt gốc synthetic nằm ở backend Kiểm tra TEST, `remedial_assign` của Auth chỉ tìm `assessment_results` Auth nên báo Không tìm thấy kết quả dù kế hoạch/cấp phép thành công.
- Khắc phục TEST: Auth xác minh đúng `attemptId` qua `adminResults` của backend Kiểm tra bằng phiên quản lý, kiểm tra chính thức/chưa đạt/phạm vi/chuyên đề, giữ `sourceAttemptId` để chống trùng; Kiểm tra hỗ trợ lọc đúng `attemptId`. Không tin điểm/người học frontend gửi.
- Bằng chứng local: exam-backends 245 checks, backend 1.160 checks. BLOCKED live: upload PR #4, deploy Auth TEST `V6_PRO_SHEET_API_REBUILT_STAGING` + Kiểm tra TEST `CDS WP06 KIEM TRA TEST` giữ URL, bấm lại Giao ôn tập liên kết cho kế hoạch synthetic và xác nhận nhiệm vụ xuất hiện cho người học, không tạo trùng. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Lệch Hồ sơ/Kiểm tra + trạng thái kế hoạch sau kiểm tra lại (baseline effb78b)
- Live: Người học TEST-WP03-B1 Kiểm tra đúng 2 lượt (gốc 0/10 17:42, kiểm tra lại 10/10 17:55); Hồ sơ hiện 3 lượt TB 5 với dòng ma 17:55 5/10 nhãn chính thức; kế hoạch liên kết vẫn Chờ kiểm tra lại dù kiểm tra lại đạt 10/10.
- Nguyên nhân: `results` backend Kiểm tra trả `items` là dòng tổng hợp kỳ (percentAvg 50) và `attempts` là lượt thật; Hồ sơ lấy dòng tổng hợp qua remoteResults thành một lượt 5/10. Nhãn loại lượt Hồ sơ không xét kind=retake. Đối chiếu kế hoạch đòi remediationAssignmentId trong khi kiểm tra lại cấp phép qua backend Kiểm tra chỉ mang baselineAttemptId; trạng thái kế hoạch không suy từ minh chứng kiểm tra lại đạt.
- Khắc phục TEST: Hồ sơ chỉ nhận lượt thật có attemptId (dòng tổng hợp không vào lịch sử), nhãn Kiểm tra lại theo kind/baseline; mergeExamHistory khử trùng mọi khóa định danh và bổ sung liên kết; đối chiếu kế hoạch theo baselineAttemptId + đúng người học; kiểm tra lại đạt thì kế hoạch hiển thị Đã hoàn thành (Hồ sơ + Chất lượng + xuất báo cáo), chưa đạt vẫn Chờ kiểm tra lại. Không xóa/sửa lịch sử, gốc giữ nguyên.
- Bằng chứng: `test:wp06:profile-retake` 12 checks PASS tái hiện đúng ca live. Chỉ frontend, không đổi Apps Script. BLOCKED live: upload PR #4, Preview Hồ sơ đúng 2 lượt nhãn gốc/kiểm tra lại, kế hoạch Đã hoàn thành, Chất lượng sau bồi dưỡng 10/10, Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Final Closure 2840ab8 — local, chờ live HEAD cuối
- JSX Bồi dưỡng: bỏ backtick bọc biểu thức điểm; điểm trước/sau render thật.
- Nguồn duy nhất `resolveRemediationOutcome`: Hồ sơ/Chất lượng/Báo cáo/CSV cùng trạng thái/kết quả; ca TEST-WP03-B1 gốc 0/10, kiểm tra lại baseline-only 10/10, Đã hoàn thành, +10; test remediation-unified 15/15.
- UNVERIFIED live: phân trang >500/>100 backend TEST, RBAC API trực tiếp 3 backend + bundle Preview, axe DOM/keyboard/screen reader/responsive HEAD cuối, khôi phục Backup_* Sheets/rollback deployment thật, Golden-25 HEAD cuối, RC manifest HEAD/CI/Deploy ID/version 3 Apps Script/checksum.
- Kết luận: WP-06 BLOCKED cho DONE TEST VERIFIED đến khi đủ bằng chứng live; 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Final Closure root-cause (baseline `57f8f81`, CI #770, Preview deploy `6b33b977896a78604a6f58f3`)

Baseline nghiệm thu live gần nhất trước vòng này: PR #4 HEAD `57f8f81`,
GitHub Actions **CI #770**, Netlify Deploy Preview deploy ID
`6b33b977896a78604a6f58f3`. Các số này là mốc root-cause/đối chiếu, **không**
phải HEAD/CI/Deploy ID của bản Final Closure sắp upload; sau upload phải ghi
lại HEAD cuối, CI tương ứng và Deploy ID của đúng Preview đó vào RC manifest
(runbook) rồi mới chạy verifier. Không tuyên bố DONE ở mục này.

### Đường verifier live bắt buộc

- Mở **đúng Deploy Preview của HEAD cuối** (không dùng Production, không dùng
  Preview của HEAD cũ), đăng nhập **Admin synthetic** thuộc phạm vi TEST, rồi
  mở đường verifier `?wp06_verify=1` trên cùng Preview đó. Verifier chạy bằng
  phiên Admin synthetic thật trên Preview; kết quả chỉ tính khi manifest ghi
  khớp HEAD/CI/Deploy ID của phiên chạy.
- Seed phân trang: verifier seed dữ liệu synthetic phân trang theo khóa
  idempotent (chạy lại không nhân bản sự kiện/lượt), kiểm chứng lấy đủ trang
  >500 sự kiện ôn tập phía Admin và >100 sự kiện phía người học, dedupe theo
  định danh, tổng hợp toàn kỳ khớp; seed chỉ trên TEST, không ghi Production,
  không sửa sổ khóa Phòng HC-KT 2026-12, không khóa sổ Yên Thế 2026-12.
- RBAC trực tiếp 3 backend TEST (Auth, Kiểm tra, Thi thử): gọi API trực tiếp
  bằng các phiên Admin synthetic/quản lý cùng đơn vị/quản lý ngoài phạm vi/
  người học/khách, xác nhận phạm vi đơn vị, `forbidden` ngoài phạm vi, người
  đã ra khỏi lực lượng giữ lịch sử nhưng không cấp phép/thi lại được.
- Backup/restore/rollback cách ly: diễn tập trên bản sao TEST cách ly
  (backup → restore → rollback, checksum khớp, replay idempotent, sổ khóa/
  mở giữ nguyên); không khôi phục đè dữ liệu TEST đang dùng, không chạm
  Production. Khôi phục `Backup_*` thật trên Sheets chỉ khi có bản sao cách ly
  riêng được duyệt.
- A11y: audit DOM ghép trên Preview (axe-style trên DOM thật), responsive
  nhiều viewport (gồm 360/390px và desktop rộng, không tràn ngang/cắt nút),
  và **screen reader kiểm tra thủ công** (điều hướng heading/landmark, tên nút/
  trường, thông báo lỗi tải) — phần screen reader là manual, ghi người kiểm/
  công cụ/kết quả, không suy từ audit tĩnh.
- Golden Admin: chạy Golden-25 bằng phiên Admin synthetic trên Preview
  (`?wp04_ai_golden=1`, mục thứ tự ở runbook), đối chiếu 25/25 tại HEAD cuối.
- Quality/Report/CSV: cùng kỳ/cùng phạm vi đối chiếu Chất lượng = Báo cáo =
  Kiểm tra/Hồ sơ (chính thức/kiểm tra lại/thi thử/ôn tập, gốc giữ nguyên,
  không nhân bản attemptId, lịch sử ra khỏi lực lượng ngoài quân số hiện tại)
  và xuất CSV khớp số trên màn hình, không thoáng hiện số một phần khi tải lại.
- Thứ tự live theo runbook: upload → deploy 3 Apps Script TEST giữ URL,
  không setup lại (Auth `V6_PRO_SHEET_API_REBUILT_STAGING`, Kiểm tra
  `CDS WP06 KIEM TRA TEST`, Thi thử `CDS WP06 THI THU TEST`, ghi version từng
  project) → đăng nhập Admin synthetic → `?wp06_verify=1` →
  `?wp04_ai_golden=1` → `?wp05_verify=1` nhiều viewport → Quality/Report/CSV.
- RC manifest bắt buộc đủ trường: HEAD cuối, CI (Actions run), Netlify
  Deploy ID, version của **3 Apps Script TEST** (Auth/Kiểm tra/Thi thử) và
  checksum SHA-256 của 3 bản full Apps Script + artifact Preview/Production
  riêng. Thiếu bất kỳ trường nào thì manifest chưa chốt.

### Bảng trạng thái hiện tại (trung thực, trước upload vòng Final Closure)

| Hạng mục | Local | Live Preview/TEST | Trạng thái hiện tại |
|---|---|---|---|
| Verifier `?wp06_verify=1` Admin synthetic đúng Preview | PASS (logic/verifier local) | Chưa chạy tại HEAD cuối | **UNVERIFIED (live)** |
| Seed phân trang idempotent >500/>100 | PASS (harness phân trang) | Chưa seed/chạy lại trên backend TEST đã deploy bản cuối | **UNVERIFIED (live)** |
| RBAC trực tiếp 3 backend TEST | PASS (vm harness/integration) | Chưa gọi API trực tiếp đủ 3 backend tại bản cuối | **UNVERIFIED (live)** |
| Backup/restore/rollback cách ly | PASS (diễn tập bản sao cách ly, checksum/RTO/RPO local) | Chưa diễn tập lại gắn với bản cuối | **UNVERIFIED (live)** |
| A11y DOM ghép + responsive nhiều viewport | PASS (audit tĩnh/SSR Critical/Serious=0) | Chưa audit DOM thật/responsive tại HEAD cuối | **UNVERIFIED (live)** |
| Screen reader thủ công | — (không thay bằng audit tĩnh) | Chưa kiểm thủ công | **UNVERIFIED (manual)** |
| Golden-25 Admin (`?wp04_ai_golden=1`) | PASS (166 assertions local; 25/25 live ở baseline trước) | Chưa chạy lại tại HEAD cuối | **UNVERIFIED (live HEAD cuối)** |
| Quality/Report/CSV cùng kỳ/cùng phạm vi | PASS (report-unified/remediation-unified local) | Chưa đối chiếu + xuất CSV tại HEAD cuối | **UNVERIFIED (live)** |
| RC manifest HEAD/CI/Deploy ID/3 version/checksum | PARTIAL (baseline `57f8f81`/CI #770/deploy `6b33b977896a78604a6f58f3` đã ghi; trường của bản cuối chưa có) | Chờ upload + deploy | **PARTIAL** |
| FAIL đã biết trong phạm vi vòng này | 0 | 0 đã xác nhận tại baseline `57f8f81` | **FAIL = 0** (không suy thành PASS live) |
| 7 Release Gate ORG-05/06/08, BR-11, DI-07/10/11 | — | — | **PENDING PRODUCTION AUTHORIZATION** |

Kết luận mục này: local **PASS** trong phạm vi đã ghi, live **UNVERIFIED** cho
tới khi upload PR #4, deploy đủ 3 Apps Script TEST giữ URL, đăng nhập Admin
synthetic trên đúng Preview và chạy verifier + các kiểm chứng trên. **Chưa
DONE**, chưa READY FOR RELEASE AUTHORIZATION; 7 Release Gate báo riêng
**PENDING PRODUCTION AUTHORIZATION**, không đóng bằng bằng chứng TEST.

## Live verifier 996295a — FAIL stamp, khắc phục build manifest

- Live HEAD `996295a`, CI #777, Preview deploy `6b33c2c9fe2d16194f121b08`:
  Pagination/RBAC/backup/remediation/a11y/Golden/Quality/Report/CSV PASS;
  verdict FAIL=2 ở manifest: build/commitRef còn baseline `57f8f81`,
  `appVersion` missing.
- Nguyên nhân gốc: frontend không hề inject `COMMIT_REF`/`appVersion`
  (Vite chỉ lộ `VITE_*`, Netlify `COMMIT_REF`/`DEPLOY_ID` không được map),
  còn stamp backend hardcode `WP06-57f8f81-live-evidence-v1` nên manifest
  không bao giờ khớp HEAD cuối — FAIL giả do stamp cũ.
- Khắc phục: `vite.config.ts` inject `__CDS_COMMIT_REF__` (Netlify
  `COMMIT_REF`, fallback `GITHUB_SHA`), `__CDS_APP_VERSION__`
  (`VITE_APP_VERSION` hoặc package version + short SHA), `__CDS_DEPLOY_ID__`,
  `__CDS_BUILD_CONTEXT__`; `src/config/buildInfo.ts` phơi stamp;
  verifier manifest ghi `commitRef/appVersion/deployId/backendBuildProtocol`
  và `buildStampProblems` kiểm SHA thật + appVersion + verified-test.
  Stamp backend đổi thành protocol version `WP06-live-evidence-v2`
  (không phải commit) ở cả 3 Apps Script TEST; ping phải khớp protocol,
  lệch là FAIL thật (chưa deploy), không so với HEAD frontend.
  Backup runId `wp06-live-evidence-v2`.
- Bằng chứng local: `test:wp06:live-verifier` 81 checks PASS; build mô
  phỏng Netlify (`COMMIT_REF=996295a…`) bundle chứa đúng full SHA +
  `0.0.0+996295a`, không còn `57f8f81-live-evidence`.
- SHA-256 bản full chờ deploy giữ URL, không setup lại: Auth TEST
  `f636ef38d6f267d369f77d28384cb4edfdf9544c63dc10ba886014fdd40d5e80`;
  Kiểm tra TEST `7aaec2dec8697c84424a6281fccee0b914addef5c744c25001c90b8665534502`;
  Thi thử TEST `eba89693891c71800ca11e7cabdd3b7e3c1f7fba15b6019c07f096002ca91540`.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Deploy ID mới, deploy 3 Apps
  Script TEST, chạy lại `?wp06_verify=1` Admin synthetic xác nhận
  manifest commitRef = HEAD cuối, appVersion có, ping build =
  `WP06-live-evidence-v2`, FAIL=0. Chưa đủ thì không DONE;
  7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Live c0e022f — FAIL a11y FOCUS-ORDER, khắc phục probe focus

- Live HEAD `c0e022f`: manifest/pagination/RBAC/remediation/backup PASS,
  Golden-25 **25/25**, WP05 verifier **17/17**; FAIL duy nhất
  `a11y FOCUS-ORDER tabbables=3 first=(none)`.
- Nguyên nhân gốc: probe a11y chạy giữa lượt kiểm chứng khi nút
  `wp06-run` đang `loading` nên bị disabled và bị loại khỏi tập
  tabbable — probe đo chính tác dụng phụ của nó, không phải thứ tự
  focus thật (DOM tự nhiên: run → Golden link → dialog → sample input).
- Khắc phục (không nới assertion, chặt hơn): probe + duyệt focus thật
  từng control **trước** `setRunning(true)`, sau khi xóa evidence cũ;
  `focusOrderProblems` đòi đúng sequence
  `wp06-run>wp06-golden-link>wp06-open-dialog>wp06-sample-input`,
  traversed = sequence, không tabindex dương, không disabled/hidden.
  Hình dạng lỗi live cũ vẫn FAIL trong test. Shell Admin/Người học
  (`App.tsx`) không có tabindex dương.
- Golden vào verdict an toàn: chỉ nhận evidence riêng
  `?wp04_ai_golden=1` trong cùng tab khi `commitRef` = HEAD hiện tại
  (Golden verifier nay stamp `commitRef/appVersion/deployId`), còn tươi
  ≤2h, 25/25 PASS, security 5/5, setup PASS, môi trường TEST; thiếu/
  cũ/khác build = BLOCKED kèm đường chạy riêng. Không suy từ probe WP-06.
- Đường chạy riêng ghi rõ trong từng check BLOCKED: learner-RBAC
  (đăng nhập Người học synthetic đang phục vụ gọi API quản trị phải bị
  từ chối, hoặc token learner TEST qua kho bảo mật), viewport matrix
  (`?wp05_verify=1` tại 360/390/430/768/1024/1366/1920), screen reader
  thủ công NVDA/VoiceOver Admin + Người học.
- Bằng chứng local: `test:wp06:live-verifier` **102 checks PASS**;
  regression WP-01..06/Golden/security/a11y/lint/build ghi ở báo cáo
  vòng này. Backend không đổi — **không deploy lại Apps Script**.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Deploy ID mới, Preview đúng
  HEAD, Admin synthetic chạy Golden riêng cùng tab rồi `?wp06_verify=1`
  xác nhận FOCUS-ORDER PASS (tabbables=4, first=wp06-run) + Golden
  PASS trong verdict; learner/viewport/screen-reader chạy riêng.
  Chưa đủ thì không DONE; 7 Release Gate PENDING PRODUCTION
  AUTHORIZATION, Production NO-GO, không merge, không mở khóa HC-KT.

## Đóng 3 BLOCKED còn lại — learner-RBAC / viewport matrix / screen reader (baseline dd74f9d)

- Learner-RBAC: cổng riêng `?wp06_verify=1&wp06_learner_probe=1` chỉ mở
  cho role `member` trên exact Deploy Preview TEST đã xác minh. Người học
  synthetic gọi trực tiếp 5 API quản trị: Auth
  `analytics.events.adminlist`, `admin_assignment_report`,
  `wp06.verify.seedPagination`; Kiểm tra `adminResults`; Thi thử
  `adminResults`. Chỉ PASS khi cả 5 bị backend từ chối, `leakedRows=0`;
  evidence session cùng tab ghi `commitRef`/thời gian/role/môi trường
  TEST, không token/endpoint. Admin verifier chỉ nhận evidence cùng
  HEAD, tươi ≤2h; thiếu/cũ/khác build/lộ dữ liệu = BLOCKED/FAIL.
- Viewport matrix: Admin verifier render app thật cùng build/phiên trong
  iframe same-origin đúng bề rộng 360/390/430/768/1024/1366/1920, đo
  `innerWidth`, tràn ngang, controls, touch <44px, tên truy cập, nhãn
  trường, focus thật và nội dung đã render. Thiếu một bề rộng hoặc bất
  kỳ lỗi nào = FAIL, không suy từ viewport hiện tại.
- Screen reader: audit accessibility tree từ app thật ở iframe 1366px:
  landmark banner/navigation/main, đúng một h1, thứ tự heading, roles/
  accessible names của controls, alt, nhãn trường, aria-hidden focusable,
  tabindex dương, trùng id và live region; dialog Escape/focus return
  kiểm riêng. Đây là bằng chứng semantic tương đương thông tin screen
  reader tiêu thụ, **không phải** NVDA/VoiceOver thật; spot-check
  NVDA/VoiceOver vẫn ghi là giới hạn thủ công, không suy thành PASS.
- Bằng chứng local vòng này: `test:wp06:live-verifier` 121 checks PASS;
  regression WP-01..06/Golden/security/a11y/lint/build ghi ở báo cáo.
  Chỉ frontend, backend không đổi — không deploy lại Apps Script.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Deploy ID mới; cùng một tab
  Preview đúng HEAD: Người học synthetic chạy learner probe → đăng xuất
  → Admin synthetic chạy Golden riêng → `?wp06_verify=1` xác nhận
  learner-RBAC + viewport matrix + accessibility tree PASS, FAIL=0,
  BLOCKED=0. Chưa đủ thì không DONE; 7 Release Gate PENDING PRODUCTION
  AUTHORIZATION, Production NO-GO, không merge, không mở khóa HC-KT.

## Khắc phục 2 FAIL live tại 6e86a78 — VIEWPORT-MATRIX / SCREEN-READER

- Live HEAD `6e86a78`: learner-RBAC/Golden/manifest/pagination/
  remediation/backup PASS; còn 2 FAIL: VIEWPORT-MATRIX (mọi bề rộng
  `innerWidth` kém 2px, `smallTouch=8`) và SCREEN-READER (`h1=2`,
  `live-region-missing`). Không nới assertion.
- Nguyên nhân + sửa thật: (1) iframe viewport có `border:1px` ăn 2px
  bề rộng — bỏ border, dùng `outline`; verifier chờ shell đã đăng nhập
  ổn định (nav/main/h1, không Auth/loading) mới đo, evidence ghi tên +
  kích thước control nhỏ, text h1 và live region. (2) Touch target:
  sàn 44×44px cho mọi control tương tác trong shell Admin/Người học/
  Auth (button/link/tab/switch/select/input/textarea/[tabindex]);
  checkbox/radio giữ hình vẽ 20px căn giữa trong vùng chạm 44px;
  bỏ rule cũ `button{min-height:40px}` và auth tab/remember 36–40px.
  (3) Một h1: thương hiệu shell Admin/Người học không còn là heading,
  tiêu đề trang/phân hệ là h1 duy nhất (Tổng quan/Kế hoạch/Tổ chức
  giáo dục/Kiểm tra/Người học/Chất lượng/Báo cáo/Quản trị; Trang chủ/
  Học tập/Ôn tập/Kiểm tra/Khám phá/Hồ sơ/Pháp luật/Tin tức/Hỏi AI);
  heading con Trang chủ hạ h3→h2 tránh nhảy cấp. (4) Live region
  thường trực `role=status aria-live=polite` trong shell Admin (phân
  hệ hiện tại) và Người học (màn hình hiện tại).
- Bằng chứng local: `test:wp06:live-verifier` 130 checks PASS (gồm
  kiểm chứng innerWidth hụt 2px/h1 thứ hai/thiếu live region vẫn FAIL);
  regression WP-01..06/Golden/security/a11y/lint/build ghi ở báo cáo
  bàn giao. Chỉ frontend, không deploy lại Apps Script.
- BLOCKED live: upload PR #4 ghi HEAD/CI/Deploy ID mới vào RC
  manifest; cùng một tab Preview đúng HEAD: Người học synthetic chạy
  learner probe → Admin synthetic chạy Golden riêng → `?wp06_verify=1`
  xác nhận VIEWPORT-MATRIX (innerWidth đúng 360/390/430/768/1024/
  1366/1920, small=0) + SCREEN-READER (h1=1, live≥1) PASS, verdict
  FAIL=0/BLOCKED=0. Chưa đủ thì không DONE; 7 Release Gate
  ORG-05/06/08, BR-11, DI-07/10/11 PENDING PRODUCTION AUTHORIZATION,
  Production NO-GO, không merge, không mở khóa HC-KT, không xóa dữ liệu.

## Chốt hồ sơ sau live PASS HEAD 058a36d

- RC đối chiếu: PR #4 HEAD đầy đủ
  `058a36d17217974b0fa9c400d314ac93da4966b3`, GitHub Actions **#800
  SUCCESS**, Netlify Deploy Preview đúng HEAD, Deploy ID
  `6b33df905e5340dd17560ac8`.
- Live cùng build: learner probe 5/5 API quản trị bị từ chối,
  `leakedRows=0`; Golden-25 **25/25**, security **5/5**; verifier
  manifest/pagination 650/RBAC/remediation gốc 0/10 → kiểm tra lại
  10/10/viewport 360/390/430/768/1024/1366/1920/accessibility PASS;
  verdict **FAIL=0, BLOCKED=0**.
- Đối chiếu nhóm TEST: Data Reliability PASS (phân trang 650, dedupe,
  aggregate độc lập, invalid cursor); E2E nghiệp vụ PASS (synthetic
  đang phục vụ gốc/khắc phục/cấp phép/kiểm tra lại một lượt, gốc giữ
  nguyên, Hồ sơ/Chất lượng/Báo cáo/CSV thống nhất); RBAC PASS (Admin
  hợp lệ, no-token/invalid-token và learner probe bị từ chối không lộ
  dữ liệu); Golden-25 PASS; Accessibility PASS trong phạm vi DOM/
  accessibility-tree/viewport/keyboard/focus/dialog/touch/contrast đã
  chạy; Backup/Restore/Rollback PASS trong phạm vi bản sao TEST cách
  ly của verifier và diễn tập local; CI/RC PASS về HEAD/CI/Deploy ID/
  checksum source dưới đây.
- Regression cuối local sau live: `test:wp01`, `test:wp02`,
  `test:wp03-batch1..4`, `test:wp04`, `test:wp05`, `test:wp06`
  (backend 1.216, integration 28/28, evidence 12/12, a11y
  Critical/Serious=0, Moderate tĩnh=11, release 10/10, exam-backends
  253, pagination 31, profile-retake 12, remediation-unified 15,
  live-verifier 130), `test:ai`, `lint`, `build`: **PASS toàn bộ**.
- SHA-256 bản full Apps Script TEST đã deploy giữ URL:
  Auth `V6_PRO_SHEET_API_REBUILT_STAGING`
  `f636ef38d6f267d369f77d28384cb4edfdf9544c63dc10ba886014fdd40d5e80`;
  Kiểm tra `CDS WP06 KIEM TRA TEST`
  `7aaec2dec8697c84424a6281fccee0b914addef5c744c25001c90b8665534502`;
  Thi thử `CDS WP06 THI THU TEST`
  `eba89693891c71800ca11e7cabdd3b7e3c1f7fba15b6019c07f096002ca91540`.
  Protocol ping cả ba: `WP06-live-evidence-v2`. Số version deployment
  Apps Script của ba project **không xác định được từ hồ sơ hiện có**
  (chỉ còn mốc cũ Kiểm tra v7/Thi thử v8 trước nhiều vòng deploy), nên
  không ghi số version suy đoán.
- Giới hạn còn lại, không suy thành PASS: chưa spot-check thủ công
  NVDA/VoiceOver thật (bằng chứng hiện tại là accessibility tree/
  semantic DOM mà screen reader tiêu thụ); backup/restore/rollback
  chưa khôi phục đè toàn bộ spreadsheet TEST đang dùng hay rollback
  deployment thật, chỉ bản sao cách ly/verifier preview-only và diễn
  tập local; artifact checksum local `dist` 51 file, manifest SHA-256
  `b34a308de142ea7bdb0cb299674e655407814fd475d6023a728e0fdfe224857f`
  không thay checksum artifact Netlify Preview/Production riêng.
- Kết luận hồ sơ: **WP-06 BLOCKED cho tuyên bố DONE — TEST VERIFIED**
  chỉ vì RC manifest còn thiếu số version deployment của 3 Apps Script
  TEST và hai giới hạn kiểm chứng thủ công/phạm vi backup nêu trên chưa
  được Product Owner chấp nhận là ngoài tiêu chí TEST; mọi nhóm chức
  năng TEST đã chạy live đều PASS, FAIL=0/BLOCKED=0 trong verifier.
  Bảy Release Gate ORG-05/06/08, BR-11, DI-07/10/11 vẫn **PENDING
  PRODUCTION AUTHORIZATION**, Production NO-GO, không merge.

## NVDA/VoiceOver + backup thật theo quyết định Product Owner 2026-12-30

- Môi trường thực thi Linux kiểm tra ngày 2026-12-30: không có
  `orca`, `nvda`, `voiceover`, `espeak/espeak-ng`, `spd-say` hay `say`.
  Vì vậy spot-check screen reader thật **BLOCKED**, không suy PASS từ
  accessibility tree/semantic DOM.
- Checklist một lần cho Product Owner (NVDA trên Windows hoặc VoiceOver
  trên macOS/iOS), cùng Deploy Preview PR #4 TEST:
  1. Admin synthetic: Tab từ đầu trang, nghe tên/role nút và menu;
     điều hướng heading/landmark tới Tổng quan, Kiểm tra, Chất lượng,
     Báo cáo; mở/đóng hộp thoại xác nhận bằng bàn phím, nghe tiêu đề,
     nội dung, nút Hủy/Xác nhận và focus trở lại nút mở.
  2. Người học synthetic: Trang chủ → Học tập → Ôn tập → Kiểm tra →
     Hồ sơ; nghe tiêu đề từng màn, nhãn trường/nút, trạng thái tải/lỗi/
     trống và thông báo live region; không có nút/trường không tên.
  3. Ghi công cụ + phiên bản, hệ điều hành/trình duyệt, thời gian,
     PASS/FAIL từng bước và nguyên văn điểm khó nghe/không đọc được.
- Backup thật TEST đã triển khai đường live, chưa chạy live: action
  TEST-only `wp06.verify.realBackupRestore` ở Auth/Kiểm tra/Thi thử,
  chỉ Admin + confirm marker + tên spreadsheet nguồn/bản sao chứa
  `TEST`. Mỗi backend tạo/tái sử dụng bản sao Drive toàn bộ spreadsheet
  theo `runId`, inventory schema/row/ID/link, checksum SHA-256 toàn bộ
  giá trị, mutate rồi restore một ô chỉ trong bản sao cách ly, đối
  chiếu checksum nguồn/bản sao/sau restore, `sourceUnchanged`, số dòng
  khóa/kiểm tra lại/baseline/remediation, RTO restore và RPO từ lần cập
  nhật nguồn. Không ghi đè spreadsheet TEST đang dùng, không mở khóa,
  không xóa dữ liệu, không chạm Production.
- Verifier `?wp06_verify=1` gọi backup thật cả ba backend và chỉ PASS
  từng backend khi checksum nguồn = bản sao = sau restore,
  `sourceUnchanged=true`, có sheet/RTO/RPO. Backend chưa deploy bản mới
  sẽ BLOCKED/FAIL rõ ràng, không thay bằng drill marker cũ.
- Rollback deployment/frontend/backend/config: giữ nguyên quy trình
  runbook (artifact/HEAD/CI/Deploy ID, Apps Script version + SHA-256,
  Script Properties names, smoke test sau rollback). Chưa thực hiện
  rollback deployment thật trong vòng này; không tuyên bố đã rollback
  Netlify/Apps Script live.
- Kết luận vẫn **WP-06 BLOCKED cho DONE — TEST VERIFIED** tới khi:
  deploy ba file TEST mới giữ URL + ghi version, upload PR #4, chạy
  verifier live backup thật 3/3 PASS, và có kết quả spot-check
  NVDA/VoiceOver thật. Bảy Release Gate vẫn PENDING PRODUCTION
  AUTHORIZATION; Production NO-GO, không merge.


## Khắc phục FAIL live 7a12cf2 — NO-HORIZONTAL-OVERFLOW 670px

- Live tại HEAD `7a12cf2`: backup thật 3/3, learner/Golden/manifest/
  pagination/RBAC/remediation PASS; còn FAIL a11y
  `NO-HORIZONTAL-OVERFLOW viewport=670x491 scrollWidth=910`.
- Nguyên nhân: dòng evidence dài không dấu cách (danh sách
  `probes=auth:...,...`, commit/checksum) trong `<pre>` chỉ có
  `whitespace-pre-wrap` nên không tự bẻ, đẩy bề rộng tài liệu vượt
  viewport quanh 670px. Không nới assertion, không che bằng
  `overflow-x:hidden`.
- Sửa thật: log verifier/learner-probe và `pre/code` trong shell
  Admin/Người học dùng `overflow-wrap:anywhere` + `word-break:break-word`,
  shell verifier/frame host `w-full min-w-0 max-w-full`; quanh
  ≤1023px con flex/grid trong Admin/Người học `min-width:0`, chữ dài
  tự xuống dòng, media/table không vượt khung. Bảng/nav cuộn ngang
  trong khung riêng giữ nguyên.
- Evidence: `NO-HORIZONTAL-OVERFLOW` và `VIEWPORT-MATRIX` ghi phần tử
  gây tràn (tag/id/class, left/right, client/scroll) nếu còn, loại trừ
  nội dung trong khung cuộn ngang chủ đích. Tiêu chí giữ nguyên:
  `scrollWidth <= clientWidth + 1` và không còn offender.
- Chỉ frontend/CSS/verifier, không deploy lại 3 Apps Script TEST.
  Sau upload PR #4 ghi HEAD/CI/Deploy ID mới, chạy lại cùng tab
  learner probe → Golden → `?wp06_verify=1` (kể cả viewport hẹp quanh
  670px nếu trình duyệt cho phép), FAIL=0/BLOCKED=0 mới xét DONE TEST.
  NVDA/VoiceOver thật và số version deployment Apps Script vẫn là
  giới hạn riêng; bảy Release Gate PENDING PRODUCTION AUTHORIZATION,
  Production NO-GO, không merge.

## Khắc phục FAIL live 64b9010 — VIEWPORT-MATRIX smallTouch mobile

- Live tại HEAD `64b9010`: tràn ngang đã PASS, backup thật/learner/
  Golden PASS; còn FAIL `VIEWPORT-MATRIX` ở 360/390/430 với
  `smallTouch=2`: nút **Xem trước giao diện người học** và **Đăng xuất**
  trên header Admin đo 43×52px.
- Nguyên nhân gốc: rule chống tràn ≤1023px đặt `min-width:0` cho mọi
  con flex/grid; selector mang ID nên thắng sàn chạm 44px khai báo
  trước đó, flex shrink nén hai nút icon header xuống 43px dù đã có
  `min-w-11` và `box-sizing:border-box`. Border không phải nguyên nhân.
- Sửa thật, không nới assertion: khai báo lại sàn `min-width/min-height:
  44px` + `box-sizing:border-box` cho mọi control tương tác trong shell
  Admin/Người học/Auth **sau** rule co giãn; cụm nút header Admin/Người
  học `flex-shrink:0`, hai nút header Admin thêm `min-w-11 shrink-0`.
  Phần chữ thương hiệu bên cạnh vẫn co giãn, không che bằng
  `overflow-x:hidden`.
- Chỉ frontend/CSS, không deploy lại 3 Apps Script TEST. Sau upload
  PR #4 ghi HEAD/CI/Deploy ID mới vào RC manifest, chạy lại cùng tab
  learner probe → Golden → `?wp06_verify=1`; VIEWPORT-MATRIX
  360/390/430/768/1024/1366/1920 phải `small=0`, FAIL=0/BLOCKED=0 mới
  xét DONE TEST. NVDA/VoiceOver thật và số version deployment Apps
  Script vẫn là giới hạn riêng; bảy Release Gate PENDING PRODUCTION
  AUTHORIZATION, Production NO-GO, không merge.

## Chốt hồ sơ sau verifier live 39/39 PASS HEAD 0316fd6

- RC đối chiếu: PR #4 HEAD đầy đủ
  `0316fd6723a7e6617d742d80995ce8613cf6b633`, GitHub Actions **#814
  SUCCESS**, Netlify Deploy Preview đúng HEAD, Deploy ID
  `6b347e4a1dc427b1342aefdd`.
- Live cùng build/tab: learner probe **5/5** API quản trị bị từ chối,
  `leakedRows=0`; Golden-25 **25/25**, security **5/5**; verifier
  **39/39 PASS, FAIL=0, BLOCKED=0**. Manifest/pagination/RBAC/
  remediation/viewport/touch/overflow/accessibility-tree PASS;
  viewport 360/390/430/768/1024/1366/1920 không tràn ngang,
  `small=0`, control tối thiểu 44×44px.
- Backup thật **3/3 PASS** Auth/Kiểm tra/Thi thử: bản sao Drive toàn bộ
  spreadsheet TEST, checksum nguồn = bản sao = sau restore trong bản
  sao cách ly, `sourceUnchanged=true`, có sheets/rows, locked/retake/
  baseline counts, RTO/RPO. Không ghi đè spreadsheet TEST đang dùng,
  không mở khóa sổ, không xóa dữ liệu, không chạm Production.
- Đối chiếu nhóm TEST: Data Reliability PASS; E2E nghiệp vụ PASS;
  RBAC PASS; Golden-25 PASS; Accessibility PASS trong phạm vi DOM/
  accessibility-tree/viewport/keyboard/focus/dialog/touch/contrast/
  overflow đã chạy; Backup/Restore PASS thật trên bản sao TEST cách
  ly; CI/RC PASS về HEAD/CI/Deploy ID/checksum source dưới đây.
- Regression cuối local: `test:wp01`, `test:wp02`,
  `test:wp03-batch1..4`, `test:wp04` (Golden local 166 assertions),
  `test:wp05` (152 assertions + responsive 11 bề rộng), `test:wp06`
  (backend 1.221, integration 28/28, evidence 12/12, a11y
  Critical/Serious=0, Moderate tĩnh=11, release 10/10, exam-backends
  257, pagination 31, profile-retake 12, remediation-unified 15,
  live-verifier 138), `test:ai`, `lint`, `build`: **PASS toàn bộ**.
- SHA-256 bản full Apps Script TEST đã deploy giữ URL:
  Auth `V6_PRO_SHEET_API_REBUILT_STAGING`
  `c261d0c9217e9dc9f2dd0ca7144328cd71ae54b68e3243c6c2450bd7c6412626`;
  Kiểm tra `CDS WP06 KIEM TRA TEST`
  `85d3510c88b6d76b47cc1b82305c6b18e76b6225c2353be369a1ce495b08fdee`;
  Thi thử `CDS WP06 THI THU TEST`
  `7c9d88edb2e1db5e13205b949068c14eca102796eddba06da844a134c76dac47`.
  Protocol ping cả ba: `WP06-live-evidence-v2`.
- Artifact local sau build: `dist` 51 file, manifest SHA-256
  `f5dcc8b7be499ee4cc05f9e2dc6c410b812a95a2236cce63fcac6ab1d2b845e2`;
  không thay checksum artifact Netlify Preview/Production riêng.
- **BLOCKED còn lại, không suy thành PASS:**
  1. Chưa spot-check **NVDA/VoiceOver thật**; bằng chứng hiện tại là
     accessibility tree/semantic DOM. Môi trường Linux không có
     Orca/NVDA/VoiceOver/espeak/spd-say/say.
  2. Chưa có **số version deployment** hiện tại của 3 Apps Script
     TEST trong hồ sơ; không ghi số suy đoán từ mốc cũ.
  3. Chưa thực hiện **rollback deployment thật** Netlify/Apps Script/
     config live; mới có backup/restore thật trên bản sao cách ly và
     diễn tập rollback local/cách ly. Không tuyên bố đã rollback live.
- Kết luận: **WP-06 BLOCKED cho tuyên bố DONE — TEST VERIFIED** chỉ vì
  ba mục BLOCKED trên, dù verifier live đạt 39/39 PASS FAIL=0
  BLOCKED=0. Bảy Release Gate ORG-05/06/08, BR-11, DI-07/10/11 vẫn
  **PENDING PRODUCTION AUTHORIZATION**; Production NO-GO, không merge.
- Checklist NVDA/VoiceOver gọn cho Product Owner, cùng Deploy Preview
  PR #4 TEST: (1) Admin synthetic Tab từ đầu trang, nghe tên/role;
  heading/landmark tới Tổng quan/Kiểm tra/Chất lượng/Báo cáo; mở/đóng
  hộp thoại xác nhận bằng bàn phím, focus trở lại nút mở. (2) Người
  học synthetic Trang chủ → Học tập → Ôn tập → Kiểm tra → Hồ sơ; nghe
  tiêu đề, nhãn nút/trường, trạng thái tải/lỗi/trống, live region.
  (3) Gửi công cụ + phiên bản, hệ điều hành/trình duyệt, thời gian,
  PASS/FAIL từng bước và điểm không đọc được.

### Pagination seed timeout fix (live HEAD `c8d3bc5`, local chờ upload + deploy Auth TEST)

- Hiện tượng live: WP-05 verifier 20/20, Golden-25 25/25, các nhóm WP-06 khác PASS; riêng `seedAndVerify` timeout 120000ms.
- Nguyên nhân gốc theo mã: seed đã đủ 650 vẫn lấy script lock, gọi `ensureHeaders_` (đọc header + `setFrozenRows`) và đọc toàn bộ `learning_events` mọi cột rồi lọc trong bộ nhớ, sau đó ghi audit; khi bảng analytics lớn/Apps Script xếp hàng, đường idempotent này có thể vượt timeout dù không cần tạo dòng nào.
- Khắc phục backend TEST Auth: đường nhanh chỉ đọc 5 cột EventID/UserID/EventType/ResourceTitle/CreatedAt để xác thực đủ 650, trùng/xung đột vẫn fail-closed; đủ 650 thì trả ngay `created=0, existing=650, fastPath=true, scannedColumns=5, elapsedMs, userId`, không lock/audit/ghi. Thiếu dòng mới lấy lock, đọc kiểm tra lại trong lock và chỉ bổ sung dòng thiếu theo ID/mốc deterministic cũ. Không giảm 650, không sửa/xóa dữ liệu để PASS, không đổi nghiệp vụ/RBAC/API/schema/thống kê.
- Khắc phục verifier: progress từng attempt/fetch; seed timeout được thử lại một lần cùng thao tác idempotent (60s + 60s), lỗi guard/xung đột không retry; PASS vẫn yêu cầu `seeded>=650`, evidence ghi created/existing/fastPath/elapsedMs.
- Backend deploy riêng: `CDS_PHASE02_TEST_APPS_SCRIPT.gs`, SHA-256 `ddd449de926d9eed361c194878ecb976c12e922cee5c70d1d57ebd96d3906402`, project `V6_PRO_SHEET_API_REBUILT_STAGING`; dán toàn file, Deploy → Manage deployments → Edit → Version: New version, giữ URL, không chạy setup. Version hiện tại trước vòng này: Auth TEST 79; số version mới chỉ ghi sau khi Product Owner deploy và báo lại.
- Regression local PASS: WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05 340 assertions + responsive, WP-06 toàn bộ (live-verifier 140 checks), AI, admin-display 51, lint, build main JS 766,22 kB/gzip 240,21 kB.
- Trạng thái: **BLOCKED live** tới khi upload frontend PR #4 + deploy Auth TEST và chạy lại learner probe → Admin cùng tab, WP-05 verifier, Golden-25, WP-06 verifier ở HEAD/version cuối. Chưa DONE; NVDA/VoiceOver thật, rollback deployment thật và 7 Release Gate vẫn BLOCKED/chờ phê duyệt riêng; Production NO-GO, không merge.

## Screen reader scope decision 2026-12-31

- Product Owner chấp nhận Orca/TalkBack thay NVDA/VoiceOver cho WP-06/UI-F20.
- Chưa có bằng chứng speech output thật: Ubuntu 24.04.5 LTS có Xvfb/Chrome nhưng Orca/espeak-ng/speech-dispatcher/at-spi2-core chưa cài và phê duyệt cài đặt hết hạn; Android OPPO Reno16 F 5G offline nên chưa chạy TalkBack.
- Screen reader giữ **BLOCKED**, không suy PASS từ accessibility tree/semantic DOM. Phương án đóng: phê duyệt cài Orca stack và chạy luồng Admin/Người học Preview TEST, hoặc đưa Android online để chạy TalkBack; ghi tool/version/OS/browser/bước PASS-FAIL/câu đọc.

### Screen reader Orca real run 2026-12-31 (Preview docs `38cdb9c`, code `d936ca2`)

- Đã cài/chạy thật Orca 46.1 + espeak-ng 1.51 + speech-dispatcher 0.12.0-rc2 + at-spi2-core 2.52.0 trên Ubuntu 24.04.5 LTS/Xvfb/PulseAudio null sink, Epiphany/Web 46.5 (WebKitGTK 2.52.6); Chrome đóng gói bị Hatch WebGL domain policy chặn ngoài browser task.
- Speech output thật trang đăng nhập Preview TEST: tiêu đề “BAN CHQS XÃ YÊN THẾ — Trung tâm Giáo dục Chính trị số”; “Tài khoản entry Tên đăng nhập.”; “Mật khẩu password text.”; “Hiện mật khẩu toggle button not pressed.”; “Quên mật khẩu? push button.”; “Đăng nhập push button.”; “landmark Đăng nhập Trung tâm Giáo dục Chính trị số”; “Đăng nhập toggle button pressed.”; “Đăng ký toggle button not pressed.” Espeak-ng log xác nhận utterance tới synth.
- Kết luận: bước đăng nhập **PASS**; Admin/Người học **BLOCKED** vì trình duyệt local không có phiên TEST và không hỏi mật khẩu chat, phiên Secure Vault không chuyển sang Epiphany được. Screen reader WP-06/UI-F20 giữ **PARTIAL/BLOCKED**, chưa DONE; không suy PASS từ accessibility tree.


### Screen reader scope acceptance 2026-12-31 — PASS

- Product Owner chấp nhận **Orca trang đăng nhập + DOM Admin/Người học** thay NVDA/VoiceOver cho tiêu chí screen reader WP-06 (cùng phạm vi UI-F20).
- Bằng chứng: Orca 46.1 speech output thật trên trang đăng nhập Preview TEST và A11y DOM/probe live Admin + Người học PASS tại code HEAD `d936ca2`.
- **Tiêu chí screen reader WP-06: PASS theo phạm vi Product Owner đã chấp nhận.** Không tuyên bố đã chạy NVDA, VoiceOver, TalkBack hoặc Orca trong luồng Admin/Người học.
- WP-06 DONE vẫn chưa đóng vì rollback deployment thật chưa thực hiện; 7 Release Gate vẫn chờ phê duyệt phát hành riêng. Không merge/Production.
