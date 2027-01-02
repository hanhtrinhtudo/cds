# WP-06 — Release Runbook (RC)

Ngày lập: 2026-12-28 (Asia/Saigon). Runbook này **không** cấp quyền deploy:
mọi bước chạm Production cần anh duyệt riêng từng lần. Không ghi giá trị secret
vào tài liệu/repo — chỉ liệt kê **tên** biến; giá trị đặt ở Netlify/Apps Script
bởi chủ sở hữu.

## 1. RC manifest

| Hạng mục | Giá trị |
|---|---|
| Baseline RC vòng này | **`8ad53fe`** (PR #4/TEST), **CI #650**; baseline so sánh hiệu năng `c748a86`. **HEAD cuối sau upload sẽ cập nhật tại đây** kèm CI tương ứng — không phát hành từ working tree chưa chốt HEAD |
| Bản current / Preview | Deploy Preview của baseline `8ad53fe` (PR #4, cách ly TEST) theo điều phối vòng này; bằng chứng bổ sung local đo trên working tree tương ứng. Sau upload HEAD cuối: cập nhật SHA + CI + xác nhận Preview deploy của đúng HEAD đó trước nghiệm thu live |
| Runtime | Node 24 (CI `setup-node` node-version 24; local đo bằng v24.22.1), npm 10.9.4 local |
| Lệnh build | `npm run build` (vite build + esbuild `server.ts` → `dist/server.cjs`); Netlify `command = "npm run build"`, `publish = "dist"`, `functions = "netlify/functions"` |
| Artifact local đo thật (2026-12-28 17:57 Asia/Saigon, sau `npm run build` PASS) | `dist` 47 file; digest manifest SHA-256 (danh sách `path + sha256` từng file) `50b9bc711f3d43f36f2cbb2b759028335b4417d58f058e97eac88f7ba28b2574`; JS chính `assets/index-BzG2D2Vf.js` 737.472 byte. `test:wp06:release` đo lại digest mỗi lần chạy — **khi chốt HEAD cuối sau upload phải build theo từng context (Preview/Production riêng) và ghi digest từng artifact của đúng HEAD đó**; hash trên là của working tree vòng bổ sung, không tự coi là artifact RC cuối |
| Artifact baseline (rollback đích) | `dist` 45 file; digest `ddabd19f42a730e48f3131489a3e9c9be28d76b4b849c2c674502e0e55e8eb4e`; JS chính `assets/index-BSP5Yw_7.js` |
| Kiểm thử kèm RC | `test:wp01…wp05`, `test:ai`, `test:wp06` (= backend 1156 + integration 28/28 + evidence 12/12 + a11y + release 10/10 + exam-backends 152), `test:wp06:perf` (đo, không assert), `lint`, `build` — xem [ma trận WP-06](wp06-acceptance-matrix.md). `package.json`: 69 key script, trùng key = 0 (kiểm tra tự động trong `test:wp06:release`) |
| Backend | Apps Script + Sheets là đường dữ liệu chính thức; TEST: project `V6_PRO_SHEET_API_REBUILT_STAGING`, spreadsheet `PTKV3_AUTH_PHASE01_TEST_20261224`; Production: project `auth` (chỉ chủ sở hữu deploy) |
| Backend versions (đo 2026-12-28) | TEST và Production candidate giống nhau: `PERSISTENCE_BUILD_=7.1A-merged-auth-rc1`, `ANALYTICS_BUILD_=7.3-analytics-rc1`, `MILITIA_BUILD_=2026-12-23-phase01-remediation03-v5-role-leader` (trích tự động trong `test:wp06:release`; version deployment thật trên Apps Script do chủ sở hữu xác nhận khi deploy) |
| Project Kiểm tra / Thi thử | Kiểm tra: `VITE_EXAM_API_URL`; Thi thử: `VITE_MOCK_EXAM_API_URL` / `VITE_TRY_EXAM_API_URL`; host `script.google.com`. Source gốc đã tích hợp bản TEST, vòng e54c636: startAttempt máy chủ giữ đáp án/snapshot lượt, mock/practice tách, idempotency fingerprint (152 checks PASS); BE-02 BLOCKED deploy bản mới lên hai project TEST + live verify, chi tiết cấu hình chủ sở hữu tại [docs/apps-script/README.md](apps-script/README.md) |
| Giới hạn đã biết | A11y: tĩnh 97 file + rendered-DOM SSR component Critical/Serious=0, Moderate tĩnh=6; axe/screen reader/DOM ghép live chờ Preview. BE-01 PASS integration local (5/5 quality type + guard, vm harness; chờ live Apps Script). **BE-02 source vòng e54c636 đã tích hợp** (152 checks PASS), chờ chủ sở hữu dán bản full + deploy giữ URL hai project TEST rồi kiểm chứng live. DATA/SEC/E2E/Golden-25/PERF/REC PASS local phân mức trong ma trận, chờ live Preview sau upload. 7 Release Gate **PENDING PRODUCTION AUTHORIZATION** riêng. Chưa DONE/READY FOR RELEASE khi còn live + BE-02 + gate |

Digest thay đổi mỗi lần build lại từ source khác — khi cắt RC, chốt một
commit hash, build **riêng theo context** từ đúng commit đó (artifact
Preview chứa pin backend TEST; artifact Production tuyệt đối không chứa
endpoint TEST/catalog — FIX-07), ghi digest từng artifact vào phiếu phát
hành, và không build lại giữa chừng trong cùng một context.

## 2. Biến môi trường (chỉ tên, không giá trị)

Build-time phía trình duyệt (`VITE_*`, nhúng vào bundle — **không** đặt secret ở đây):

- `VITE_DEPLOY_CONTEXT`, `VITE_AUTH_MODE`, `VITE_APP_VERSION`
- `VITE_APPS_SCRIPT_API_URL`, `VITE_LEGACY_AUTH_API_URL`, `VITE_PERSISTENCE_API_URL`,
  `VITE_LEARNING_API_URL`, `VITE_MATERIALS_API_URL`, `VITE_EXAM_API_URL`,
  `VITE_MOCK_EXAM_API_URL`, `VITE_TRY_EXAM_API_URL`, `VITE_RANKING_API_URL`,
  `VITE_RESULTS_API_URL`, `VITE_NEWS_API_URL`
- `VITE_BANKS_FOLDER_ID`, `VITE_MATERIALS_FOLDER_ID`, `VITE_UPLOAD_FOLDER_ID`,
  `VITE_BANK_DQTV`, `VITE_BANK_LLTT`
- `VITE_AI_GATEWAY_URL`, `VITE_AI_PROVIDER`, `VITE_AI_MODEL`

Phía server/Netlify Functions (secret đặt trong Netlify, không commit):

- `CDS_APPS_SCRIPT_API_URL`, `CDS_PREVIEW_BACKEND_URL`, `CDS_ISOLATED_TEST_BACKEND`
  (cách ly Preview → backend TEST, fail-closed)
- `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
- `AI_PROVIDER`, `AI_MODEL`, khóa API của nhà cung cấp AI (tên theo `.env.example`,
  ví dụ `OPENAI_API_KEY`)
- `CONTEXT`, `NODE_ENV`, `PORT`, `DISABLE_HMR` (runtime)

Kiểm tra trước deploy: Preview phải trỏ backend TEST
(`V6_PRO_SHEET_API_REBUILT_STAGING`), tuyệt đối không trỏ Production;
thiếu biến cách ly thì dừng (fail-closed), không deploy thử.

## 3. Thứ tự deploy

1. **Chốt RC**: commit hash + digest artifact (mục 1); ma trận WP-06 cập nhật
   trạng thái thật, không còn hạng mục thuộc phạm vi phát hành thiếu bằng chứng.
2. **CI**: push nhánh → workflow `phase01-integration.yml` xanh toàn bộ
   (wp01–wp05, `test:ai`, `test:wp06`, lint, build, integration, phase02–07);
   không `continue-on-error`, không bỏ bước để xanh.
3. **Apps Script TEST** (nếu RC có thay đổi backend): chủ sở hữu deploy project
   `V6_PRO_SHEET_API_REBUILT_STAGING` trong trình duyệt của mình; mèo con kiểm
   chứng từ bên ngoài (health + hành vi), không chiếm quyền trình duyệt.
4. **Deploy Preview** từ artifact Preview của RC (cùng commit, build context deploy-preview); xác nhận Preview cách ly TEST.
5. **Smoke Preview** (mục 4) + kiểm chứng trực tiếp Admin/người học trên
   desktop + 360/390px; đối chiếu số liệu giữa các màn hình.
6. **Nghiệm thu độc lập** của anh trên Preview. Chưa đạt → sửa, quay lại bước 1
   với RC mới (không vá nóng trên artifact đã chốt).
7. **Production — chỉ khi anh duyệt riêng** và 7 Release Gate có kế hoạch xử lý
   được duyệt: chủ sở hữu deploy Apps Script project `auth` (nếu có thay đổi
   backend) **trước**, rồi mới deploy frontend Production từ artifact
   Production của RC (build context production, đã kiểm tra không chứa
   endpoint TEST);
   giữ sẵn artifact bản đang chạy + digest để rollback.
8. **Smoke Production** (mục 4) ngay sau deploy; ghi bằng chứng vào phiếu
   phát hành (DI-11). Có dấu hiệu hỏng → rollback theo mục 5, không sửa trực
   tiếp trên Production.

## 4. Smoke checklist (Preview và Production)

- [ ] `index.html` trả 200 **và** chứa đúng tiêu đề "Trung tâm Giáo dục Chính trị số"
      **và** asset JS/CSS chính tải 200 (bài học REC-02: trang cụt vẫn trả 200).
- [ ] Đăng nhập tài khoản thật (chỉ tài khoản + mật khẩu) vào được; sai mật khẩu bị từ chối.
- [ ] Admin: Tổng quan, Quân số, Học tập, Kiểm tra, Báo cáo mở được, số liệu
      khớp nhau giữa các màn hình, lỗi tải không hiện thành 0.
- [ ] Người học: Trang chủ, Học tập, Ôn tập, Kiểm tra, Hồ sơ mở được;
      tiến độ bắt buộc/được giao hiển thị đúng.
- [ ] Tin tức + tra cứu văn bản chính sách trả kết quả nguồn chính thức.
- [ ] Trợ lý AI gửi được 1 câu hỏi, trả lời có nguồn hoặc từ chối có căn cứ.
- [ ] Mobile 360/390px: không tràn ngang, nút bấm ≥44px, header không cắt chữ.
- [ ] Health backend đúng môi trường (Preview = TEST cách ly; Production = `auth`).

## 5. Rollback

Kích hoạt khi: smoke fail, đăng nhập hỏng, số liệu sai lệch, hoặc lỗi dữ liệu
sau deploy. Nguyên tắc: quay về artifact trước đó nguyên vẹn, không vá tại chỗ.

1. Tuyên bố sự cố + ghi thời điểm (mốc đo RTO).
2. Frontend: redeploy artifact bản trước (digest đã ghi ở phiếu phát hành);
   kiểm chứng digest khớp + smoke mục 4 (tiêu đề + asset + đăng nhập).
   Diễn tập local REC-02: rollback baseline 41,6 ms, khôi phục current 70,8 ms,
   checksum khớp 100%. Diễn tập FIX-06 (2026-12-28,
   `scripts/wp06-release-gates.test.mts`): rollback đồng bộ
   frontend/Apps Script/config/data trên bản sao cách ly + replay journal
   giao dịch phát sinh sau backup (4 mục gồm 1 trùng lặp): RTO đo thật
   ≈2,0 ms, RPO 0 ms / 0 giao dịch mất, checksum 4 lớp khớp backup, sổ
   HC-KT 2026-12 vẫn khóa, Yên Thế 2026-12 vẫn mở. Số local tham khảo —
   RTO/RPO Production đo thật khi diễn tập tại Release Gate ORG-08, và
   RPO thật phụ thuộc journal/backup lưu tách khỏi hệ thống hỏng.
3. Backend Apps Script: chủ sở hữu khôi phục phiên bản deployment trước của
   đúng project (`auth` cho Production, `V6_PRO_SHEET_API_REBUILT_STAGING` cho TEST).
4. Dữ liệu: không xóa/sửa tay dữ liệu thật để "khớp" bản cũ; giao dịch
   phát sinh sau backup phải được bảo toàn bằng journal/replay idempotent
   (đã diễn tập local FIX-06) hoặc đối chiếu thủ công có ghi nhận. Nếu RC
   đã ghi dữ liệu theo định dạng không tương thích ngược, dừng và báo anh
   quyết định — không tự suy RPO = 0 cho Production.
5. Xác nhận sau rollback: smoke đạt, ghi RTO/RPO thật + nguyên nhân vào phiếu
   sự cố; RC hỏng bị loại, không tái sử dụng.

## 6. GO / NO-GO

**GO** chỉ khi đủ tất cả:

- [ ] CI xanh toàn bộ trên đúng commit RC (gồm `test:ai` + `test:wp06`).
- [ ] Preview smoke + kiểm chứng Admin/người học đạt; số liệu khớp chéo màn hình.
- [ ] Anh nghiệm thu độc lập trên Preview.
- [ ] Artifact + digest + artifact rollback sẵn sàng; env đúng môi trường, không secret lộ.
- [ ] 7 Release Gate: từng gate có kết quả đạt **hoặc** quyết định bảo lưu
      bằng văn bản của anh kèm rủi ro chấp nhận.
- [ ] BE-02 hết BLOCKED deploy TEST thật (chủ sở hữu cấu hình/deploy; kết quả phải
      được nghiệm thu riêng) hoặc được anh quyết định loại khỏi phạm vi
      phát hành. BE-01 guard quality type đã port 5/5 (integration local);
      còn kiểm chứng live Apps Script TEST sau deploy.

**NO-GO** nếu bất kỳ điều nào: CI đỏ/bị bỏ bước; Preview trỏ nhầm Production;
smoke fail; số liệu lệch giữa màn hình/backend; chưa có artifact rollback;
chưa có duyệt Production riêng của anh. NO-GO thì dừng ở Preview, không
"deploy thử Production rồi sửa".

## 7. Bằng chứng local FIX-02/04/06/07 (2026-12-28)

Chạy lại: `npm run test:wp06` (backend + integration + release; phần
bundle build giả lập có thể bỏ qua bằng `WP06_SKIP_BUNDLE_CHECK=1` nhưng
khi đó không tính là bằng chứng bundle).

- **FIX-02 BLOCKED deploy TEST thật**: hai project Kiểm tra (`VITE_EXAM_API_URL`) và Thi
  thử (`VITE_MOCK_EXAM_API_URL`/`VITE_TRY_EXAM_API_URL`), host
  `script.google.com`, repo chỉ có patch — đầu vào chủ sở hữu phải cấp và
  tiêu chí hết BLOCKED ghi tại [docs/apps-script/README.md](apps-script/README.md).
- **FIX-04 local PASS, chờ live**: E2E-1…E2E-6 (điểm 0 thật, trùng
  attempt, tách ôn/thi thử/chính thức/kiểm tra lại, chuyển đơn vị, ranh
  giới tháng, lỗi tải không thành 0) + SEC-01 RBAC (ma trận 5 vai trò,
  phạm vi kiểm tra/dân quân, backend-local store) trong
  `test:wp06:integration`; Golden-25 (25 case) trong
  `test:wp04:ai-golden`. **Còn cần bấm live riêng**: Admin/người học trên
  Deploy Preview (desktop + 360/390px), RBAC backend TEST đã deploy,
  verifier trình duyệt (`wp03_verify=1`, `wp04_ai_golden=1`) — bằng chứng
  local/verifier không thay thế bước này.
- **FIX-06 tiền phát hành local PASS, gate vẫn chờ Production**: migration
  dry-run không ghi, áp dụng idempotent (chạy lại 0 thay đổi), checksum
  ổn định; rollback diễn tập đồng bộ 4 lớp + bảo toàn giao dịch phát sinh
  (RTO/RPO đo ở mục 5). Cả 7 Release Gate (ORG-05/06/08, BR-11, DI-07/10/11)
  vẫn **PENDING PRODUCTION AUTHORIZATION** — bằng chứng trên bản sao cách
  ly synthetic không đóng gate trên dữ liệu/môi trường thật.
- **FIX-07 bundle**: build giả lập env 2026-12-28 — Production
  (`VITE_DEPLOY_CONTEXT=production`, endpoint Production giả lập): 45 file,
  endpoint TEST xuất hiện 0 file, catalog Preview 0 file; Preview
  (`deploy-preview` + `verified-test`): endpoint TEST 1 file, catalog
  1 file (pin hoạt động). Cơ chế: pin TEST/catalog chỉ tồn tại trong build
  deploy-preview (`src/config/previewBackend.ts`), production function
  không chứa literal endpoint Apps Script mà kiểm chứng backend Preview
  bằng fingerprint SHA-256. Lưu ý: bundle Preview có thể chứa giá trị
  cấu hình Production trong env object nhúng sẵn, nhưng routing ghim TEST
  hoặc chặn — không gọi Production. Artifact/digest/backend versions đo
  lại ở mục 1; `package.json` không trùng key script.

## 8. Bằng chứng bổ sung baseline 8ad53fe (2026-12-28, local cách ly)

- Chạy lại: `npm run test:wp06` (backend + integration + evidence + a11y +
  release + exam-backends), `npm run test:wp06:perf` (đo phân lớp),
  regression `test:wp01…wp05` + `test:ai` + `lint` + `build` — PASS local.
- E2E-01..06 chuỗi một dataset (`scripts/wp06-evidence.test.tsx`, 12/12 gồm
  RBAC Admin/Learner/ngoài phạm vi/khóa kỳ HC-KT chặn–Yên Thế mở, Golden-25
  25 case 5×5, rendered-DOM SSR a11y Critical/Serious=0 + negative control).
- Perf phân lớp: FE derive ~0,34 ms, FE tĩnh gzip +1,75% vs c748a86, API
  overhead 0,24–0,43 ms, upstream mock 30,6 ms — chưa phải Preview/mạng thật.
- Migration/backup/rollback bản sao TEST: dry-run không ghi, idempotent,
  checksum ổn định, RTO ~1,6–2,3 ms, RPO 0, journal replay idempotent.
- **Còn live sau upload:** Admin/Learner bấm thật trên Preview của HEAD cuối,
  RBAC backend TEST đã deploy, Golden-25 live verifier, axe/screen reader,
  perf mạng thật, CI của HEAD cuối. **BE-02 source vòng e54c636 đã tích hợp (152 checks), chờ deploy bản mới TEST + live verify.**
  7 Release Gate vẫn **PENDING PRODUCTION AUTHORIZATION**.

## 9. Bổ sung baseline ce4bd30 (2026-12-28)

- Backend Kiểm tra: một lượt chính thức theo userId/username + bankId;
  kiểm tra lại chỉ bằng phép `grantRetake` của quản lý (sheet
  `RetakeAuthorizations`, mỗi phép một lượt, kết quả gốc giữ nguyên).
- Preview pin: Kiểm tra/Thi thử TEST chỉ trong build deploy-preview;
  Production bundle không chứa hai endpoint TEST (kiểm chứng bundle thật
  trong `test:wp06:release`).
- Chủ sở hữu: sao lưu hai Apps Script + spreadsheet TEST, dán hai bản full
  mới vào đúng hai project TEST, deploy giữ URL, ghi deployment version;
  sau đó live verify mở lượt/nộp/nộp trùng/kiểm tra lại/đối chiếu số dòng.
- 7 Release Gate vẫn **PENDING PRODUCTION AUTHORIZATION** riêng.

## 10. Bổ sung baseline 5465540 (2026-12-28)

- Chunk recovery: `src/utils/lazyRoute.ts` reload có giới hạn 1 lần/5 phút
  khi chunk lazy cũ 404 sau deploy; `public/_headers` index no-cache,
  assets immutable. Kiểm chứng live: giữ tab mở qua deploy rồi vào Kiểm tra.
- grantRetake: phạm vi đơn vị + tài khoản tồn tại/hoạt động + không tự cấp
  + căn cứ nhiệm vụ/quyết định + đã có kết quả gốc. Chủ sở hữu dán bản full
  Kiểm tra mới vào project TEST, deploy giữ URL, ghi deployment version.
- Live còn thiếu: Admin cấp phép -> người học kiểm tra lại, đối chiếu số
  dòng Attempts/Results_SUM/RetakeAuthorizations, Golden-25 live HEAD cuối.
- 7 Release Gate vẫn **PENDING PRODUCTION AUTHORIZATION** riêng.

## FINAL LIVE ACCEPTANCE FIX 29/12/2026
Deploy lại hai project TEST Kiểm tra/Thi thử từ bản full goal files (giữ URL, không chạy setup lại), upload PR #4, ghi HEAD/CI/Deploy ID/Apps Script version/checksum sau upload. Live verify phase01lifecycle: thẻ 5 câu, mở/nộp/chặn lượt hai/cấp phép kiểm tra lại, Trang chủ không cảnh báo xếp hạng, Golden-25.

## FINAL CLOSURE — P1 history restore
- Deploy hai bản full TEST (Kiểm tra + Thi thử) giữ URL, không chạy setup lại; cột mới tự bổ sung (RetakeAuthorizations.baselineAttemptId, Tổng hợp Sai/Bỏ trống), dữ liệu cũ giữ nguyên.
- Live verify: F5/Ctrl+F5/đăng xuất-đăng nhập lại thấy Xem kết quả 4/10 attempt_a1015565-8ec0-4d13-95cf-f529735ccec0, không nút Bắt đầu; thi thử 10/10 khôi phục ngoài sổ chính thức; kiểm tra lại sau khắc phục + cấp phép, gốc 4/10 giữ nguyên.

## FINAL CLOSURE REMAINING — WP06-R05B (baseline 041bed4)
- Không đổi Apps Script (Kiểm tra TEST v7, Thi thử TEST v8 giữ nguyên); chỉ frontend: sourceStates.examHistory đầy đủ xuống OfficialExam, fail-closed nút Bắt đầu chính thức khi lịch sử chưa xác minh, thử lại đúng nguồn examHistory.
- Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum; live F5/Ctrl+F5 vào thẳng Kiểm tra không nút Bắt đầu thoáng qua, giả lập API lịch sử chậm/lỗi, kiểm tra lại TEST ORG04 trọn luồng, Golden-25/RBAC/backup-restore/rollback/a11y. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## FINAL FIX R07 (baseline d28b978)
- Deploy bản full Kiểm tra TEST + Thi thử TEST giữ URL, không chạy setup lại. Migration schema tự chạy khi backend chạm bảng: RetakeAuthorizations 11→12 cột (baselineAttemptId) sau khi tạo bản sao Backup_RetakeAuthorizations_<thời gian>; Attempts/Results_SUM/Results_DET/Tổng hợp Thi thử cùng cơ chế tiền tố chính xác + sao lưu + idempotent. Schema lạ: backend dừng với result_sheet_header_mismatch kèm bảng/cột trong log, không tự sửa.
- Sau deploy: xác nhận bảng RetakeAuthorizations đủ 12 cột, có sheet Backup_*, kết quả gốc 4/10 + thi thử 10/10 nguyên vẹn; chạy luồng kiểm tra lại TEST ORG04 (chưa cấp phép bị chặn đúng lỗi nghiệp vụ, Admin giao/xác nhận khắc phục, cấp phép, nộp một lượt, baselineAttemptId liên kết gốc); ghi HEAD/CI/Preview/Apps Script version/checksum. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Nội dung chưa đóng (baseline 1d3ac39)
- Deploy giữ URL, không chạy setup lại: bản full Kiểm tra TEST, Thi thử TEST và Auth TEST `V6_PRO_SHEET_API_REBUILT_STAGING` (goal files CDS_PHASE02_TEST_APPS_SCRIPT.gs). Ghi Apps Script version từng project sau deploy.
- Kiểm chứng live: Admin mở Kiểm tra thấy kết quả người học trong phạm vi (chính thức/thi thử/kiểm tra lại, không trùng attemptId), quản lý đơn vị khác không thấy ngoài phạm vi; người đã ra khỏi lực lượng còn lịch sử nhưng không cấp phép/thi lại được; synthetic đang thuộc lực lượng: giao nhiệm vụ khắc phục → xác nhận hoàn thành → cấp phép → kiểm tra lại một lượt liên kết gốc, gốc giữ nguyên, tải lại đủ lịch sử.
- Hồ sơ phát hành: HEAD/CI/Preview deployment/Apps Script versions/artifact checksum ghi sau upload PR #4; Golden-25 live 25/25 tại 1d3ac39 đã xác minh, chạy lại tại HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Thống nhất nguồn Báo cáo Admin (baseline 7a2f66d)
- Chỉ frontend, không đổi Apps Script/backend, không deploy lại TEST backend. Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum.
- Kiểm chứng live Admin cùng kỳ 30 ngày/cùng phạm vi: số lượt chính thức + thi thử ở Kiểm tra khớp Báo cáo, Hồ sơ và Chất lượng; kết quả gốc + kiểm tra lại không nhân bản attemptId; lịch sử người đã ra khỏi lực lượng còn trong kết quả nhưng không vào quân số hiện tại; kỳ khóa sổ HC-KT giữ nguyên số liệu. Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Thống nhất định nghĩa số liệu (baseline 46c277a)
- Chỉ frontend, không đổi Apps Script/backend, không deploy lại TEST backend. Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum.
- Kiểm chứng live cùng kỳ/phạm vi: Hiệu quả chính thức khớp Kiểm tra/Báo cáo/Chất lượng (kỳ khóa HC-KT ngoài phạm vi không cộng, sổ khóa không sửa); quân số hiện tại Báo cáo khớp đang phục vụ + tạm vắng ở Người học, ra khỏi lực lượng chỉ giữ lịch sử; Hồ sơ tóm tắt/rủi ro khớp lịch sử kiểm tra/thi thử; practice nhãn rõ lượt nộp/lượt có điểm, TB từ lượt có điểm. Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Lệch Hồ sơ/practice còn lại (baseline 434e793)
- Chỉ frontend, không đổi Apps Script/backend, không deploy lại TEST backend. Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum.
- Kiểm chứng live: Hồ sơ lịch sử kiểm tra/ôn tập khớp tóm tắt/rủi ro (thi thử/chính thức/ôn tập nhãn rõ, kỳ ghi rõ); practice Kiểm tra/Chất lượng/Báo cáo cùng kỳ/cùng phạm vi số khớp, nhãn kỳ/phạm vi/loại lượt đủ đối chiếu; giới hạn bản ghi đã tải cảnh báo đúng nguồn tại chỉ số. Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Báo cáo thoáng hiện số một phần (baseline 4b115d1)
- Chỉ frontend, không đổi Apps Script/backend, không deploy lại TEST backend. Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum.
- Kiểm chứng live: reload (F5/Ctrl+F5) vào thẳng Báo cáo — trong lúc tải/gộp chỉ hiện trạng thái tải (hoặc bản xác nhận cũ gắn nhãn đang cập nhật khi tải lại cùng kỳ), tuyệt đối không thoáng hiện 1 lượt chính thức/1 practice; số cuối chính thức 15/thi thử 5 khớp Kiểm tra cùng kỳ/phạm vi; nguồn lỗi hiện lỗi tải + Thử lại, không hiện 0. Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Phân trang ôn tập + E2E kiểm tra lại (baseline f461dae, CI #737)
- Deploy giữ URL, không chạy setup lại: Auth TEST `V6_PRO_SHEET_API_REBUILT_STAGING` dán bản full CDS_PHASE02_TEST_APPS_SCRIPT.gs (phân trang cursor analytics + tổng hợp toàn kỳ). Kiểm tra/Thi thử TEST không đổi vòng này. Ghi Apps Script version sau deploy.
- Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum (sha256 bản full Auth ghi trong báo cáo bàn giao).
- Kiểm chứng live: Báo cáo kỳ có >500 sự kiện ôn tập lấy đủ trang không cảnh báo cắt số; Hồ sơ người học >100 sự kiện đủ lịch sử; số ôn tập Báo cáo/Tổng quan/Chất lượng/Hồ sơ cùng kỳ/phạm vi khớp; E2E synthetic đang phục vụ: giao nhiệm vụ khắc phục -> xác nhận -> cấp phép -> kiểm tra lại một lượt liên kết gốc, gốc giữ nguyên, phép dùng một lần, tải lại đủ lịch sử; Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## Lệch Chất lượng nhiệm vụ + nhãn thẻ Hồ sơ (baseline 94919ac)
- Chỉ frontend, không đổi Apps Script/backend, không deploy lại TEST backend. Sau upload PR #4: ghi HEAD/CI/Preview deployment/artifact checksum.
- Kiểm chứng live cùng kỳ/phạm vi: Chất lượng (thẻ Tổng quan + Hiệu quả + xuất báo cáo) nhiệm vụ bắt buộc đến hạn khớp Tổng quan/Báo cáo (2/4, 50%, quá hạn 2), tải lại/đổi phạm vi không thoáng hiện 0/0; Hồ sơ chính thức 0 lượt không hiện % thi thử, chọn kỳ thi thử thì tiêu đề/dòng nhãn Thi thử rõ. Golden-25/a11y HEAD cuối. 7 Release Gate PENDING PRODUCTION AUTHORIZATION.

## RC vòng đóng WP-06 (baseline 2cdb767)

- PR #4, HEAD baseline `2cdb767`, Actions #750 SUCCESS, Preview https://deploy-preview-4--cdspct.netlify.app/ (nghiệm thu độc lập).
- Sau upload vòng đóng ghi: HEAD cuối, Actions run, Netlify Deploy ID, Apps Script version Auth/Kiểm tra/Thi thử TEST, artifact digest Preview/Production riêng.
- Deploy bắt buộc vòng đóng: `CDS WP06 KIEM TRA TEST` từ full Kiểm tra TEST SHA-256 `40f20f8e88ca96e4aa486f24d7df767bee0bd6c61055ab5ac6207de692ff877e`, giữ URL, không chạy setup lại. Auth/Thi thử không đổi vòng này.
- Live bắt buộc: E2E synthetic đang phục vụ (chưa phép chặn, giao/xác nhận khắc phục, cấp phép, một lượt liên kết gốc, phép dùng lại bị chặn, F5/đăng nhập lại), >500/>100 phân trang, RBAC API trực tiếp, Golden-25, verifier/a11y responsive. Chưa đủ thì BLOCKED, không DONE. Production NO-GO, 7 Release Gate bảo lưu.

## Khắc phục Giao ôn tập liên kết (baseline 694c6fa)
- Deploy hai file TEST giữ URL, không chạy setup lại: Auth `V6_PRO_SHEET_API_REBUILT_STAGING` SHA-256 `8ae0173665696edb86d6e51357aa1e7aa8bc136c8a5a9e4bdb938c07f32d01cd`; Kiểm tra `CDS WP06 KIEM TRA TEST` full SHA-256 `999ecc4ce89236d2add9cb3920708b84feaa84b9c115acd331707ad29201474d`. Thi thử không đổi.
- Sau upload ghi HEAD/CI/Preview/Deploy ID/Apps Script version. Live: Admin bấm Giao ôn tập liên kết của kế hoạch synthetic, nhiệm vụ gắn kế hoạch và người học thấy ôn tập củng cố; bấm lại không trùng; lượt gốc/giấy phép kiểm tra lại giữ nguyên. Chưa live thì BLOCKED, Production NO-GO.

## Lệch Hồ sơ/Kiểm tra sau kiểm tra lại (baseline effb78b)
- Chỉ frontend, không deploy lại Apps Script TEST. Sau upload PR #4 ghi HEAD/CI/Preview/Deploy ID.
- Live: Hồ sơ TEST-WP03-B1 đúng 2 lượt (gốc 0/10 nhãn Kiểm tra chính thức, kiểm tra lại 10/10 nhãn Kiểm tra lại), không dòng 5/10; kế hoạch liên kết Đã hoàn thành; Chất lượng trước 0/10 sau 10/10. Chưa live thì BLOCKED, Production NO-GO, 7 Release Gate bảo lưu.

## Final Closure 2840ab8 — RC chờ chốt live
Baseline PR #4 2840ab8, CI #764, Preview deploy 6b339778948ff81f096c97c0. Sau upload bản Final Closure phải ghi HEAD cuối, Actions, Netlify Deploy ID, version Auth/Kiểm tra/Thi thử TEST, SHA-256 backend/artifact Preview-Production riêng, Golden-25/a11y/RBAC/phân trang/backup-restore live. Chưa đủ thì BLOCKED, không DONE; Production NO-GO, không merge.

## Final Closure root-cause — RC manifest + thứ tự deploy/kiểm chứng (baseline `57f8f81`)

Baseline đối chiếu: PR #4 HEAD `57f8f81`, CI **#770**, Netlify Deploy Preview
deploy ID `6b33b977896a78604a6f58f3`. Đây là mốc root-cause trước vòng Final
Closure; manifest của bản sắp phát hành phải ghi lại theo đúng HEAD cuối sau
upload. Không merge, không Production trong vòng này; **không tuyên bố DONE**
trước khi đủ bằng chứng live dưới đây.

### RC manifest bắt buộc (điền sau upload + deploy, trước nghiệm thu live)

| Trường | Giá trị phải ghi |
|---|---|
| HEAD cuối (PR #4) | SHA đầy đủ sau upload vòng Final Closure (baseline đối chiếu: `57f8f81`) |
| CI | GitHub Actions run của đúng HEAD cuối (baseline đối chiếu: #770), kết quả SUCCESS toàn bộ |
| Netlify Deploy ID | Deploy ID của Deploy Preview đúng HEAD cuối (baseline đối chiếu: `6b33b977896a78604a6f58f3`) |
| Apps Script Auth TEST | Project `V6_PRO_SHEET_API_REBUILT_STAGING` — deployment version sau deploy + SHA-256 bản full đã dán |
| Apps Script Kiểm tra TEST | Project `CDS WP06 KIEM TRA TEST` — deployment version sau deploy + SHA-256 bản full đã dán |
| Apps Script Thi thử TEST | Project `CDS WP06 THI THU TEST` — deployment version sau deploy + SHA-256 bản full đã dán |
| Artifact checksum | SHA-256/digest artifact Preview và Production riêng của đúng HEAD cuối (Production chỉ ghi checksum, không deploy) |
| Bằng chứng live | Kết quả `?wp06_verify=1`, `?wp04_ai_golden=1`, `?wp05_verify=1` nhiều viewport, Quality/Report/CSV, screen reader manual — kèm thời điểm + phiên Admin synthetic |

Thiếu bất kỳ trường nào (HEAD/CI/Deploy ID/3 version/checksum) thì RC chưa
chốt, không nghiệm thu live thay bằng baseline cũ.

### Thứ tự thực hiện chính xác

1. **Upload** PR #4 (chỉ nhánh TEST/Preview; không merge main, không
   Production). Chờ CI của HEAD cuối xanh toàn bộ và Deploy Preview của đúng
   HEAD đó hoàn tất; ghi HEAD/CI/Deploy ID vào manifest.
2. **Deploy 3 Apps Script TEST giữ URL, không chạy setup lại**, đúng project:
   Auth `V6_PRO_SHEET_API_REBUILT_STAGING`, Kiểm tra `CDS WP06 KIEM TRA TEST`,
   Thi thử `CDS WP06 THI THU TEST`. Dán bản full tương ứng, deploy bản mới
   trên **deployment hiện có để giữ nguyên URL**, không tạo deployment/URL
   mới, không chạy setup/init lại, không dán vào project Production
   (`auth`/Kiểm tra/Thi thử thật). Ghi deployment version + SHA-256 bản full
   của từng project vào manifest.
3. **Đăng nhập Admin synthetic** trên đúng Deploy Preview của HEAD cuối
   (kiểm tra Deploy ID khớp manifest; Preview phải ghim backend TEST, sai
   môi trường thì dừng fail-closed).
4. Chạy verifier **`?wp06_verify=1`** bằng phiên Admin synthetic đó: seed
   phân trang idempotent (chạy lại không nhân bản), RBAC trực tiếp 3 backend
   TEST, backup/restore/rollback cách ly, a11y DOM ghép. Lưu kết quả kèm
   HEAD/CI/Deploy ID của phiên chạy.
5. Chạy Golden Admin **`?wp04_ai_golden=1`** (Golden-25) trên cùng Preview/
   phiên Admin synthetic; ghi kết quả tại HEAD cuối.
6. Chạy **`?wp05_verify=1`** ở nhiều viewport (tối thiểu 360px, 390px và
   desktop rộng): responsive không tràn ngang/cắt nút, a11y DOM; bổ sung
   **screen reader kiểm tra thủ công** và ghi người kiểm/công cụ/kết quả.
7. Đối chiếu **Quality/Report/CSV** cùng kỳ/cùng phạm vi: Chất lượng = Báo
   cáo = Kiểm tra/Hồ sơ, xuất CSV khớp màn hình, tải lại không thoáng hiện số
   một phần, sổ khóa Phòng HC-KT 2026-12 giữ nguyên, Yên Thế 2026-12 vẫn mở.
8. Điền đủ RC manifest (HEAD/CI/Deploy ID/3 Apps Script version/checksum +
   bằng chứng live) rồi mới báo cáo trạng thái. Local PASS nhưng live chưa
   chạy đủ các bước trên thì ghi **UNVERIFIED (live)**; 7 Release Gate
   ORG-05/06/08, BR-11, DI-07/10/11 vẫn **PENDING PRODUCTION AUTHORIZATION**
   riêng. Chưa đủ thì **BLOCKED/UNVERIFIED — không DONE**, Production NO-GO.

## Build stamp / RC manifest khớp HEAD cuối (sau live 996295a FAIL=2)

- Stamp frontend không hardcode: Netlify build env `COMMIT_REF` (HEAD
  thật được build) + `DEPLOY_ID` + `CONTEXT` được `vite.config.ts` inject
  thành `__CDS_COMMIT_REF__/__CDS_DEPLOY_ID__/__CDS_BUILD_CONTEXT__`;
  `appVersion` = `VITE_APP_VERSION` nếu đặt, không thì package version +
  short SHA. Manifest verifier (`?wp06_verify=1`) ghi
  `commitRef/appVersion/deployId/backendBuildProtocol` và FAIL nếu
  commitRef không phải git SHA hoặc appVersion thiếu.
- Stamp backend là protocol version `WP06-live-evidence-v2` ở cả 3
  Apps Script TEST (Auth/Kiểm tra/Thi thử), không gắn commit; ping lệch
  protocol = chưa deploy bản mới, phải deploy lại giữ URL.
- RC manifest chốt: HEAD cuối = `commitRef` trong evidence JSON,
  CI/Deploy ID của đúng Preview đó, version + SHA-256 3 bản full
  (Auth `f636ef38…d5e80`, Kiểm tra `7aaec2de…4502`, Thi thử
  `eba89693…1540`), evidence FAIL=0. Thiếu/lệch bất kỳ trường nào thì
  BLOCKED, không DONE; Production NO-GO, không merge.

## FOCUS-ORDER / Golden evidence trong verdict (sau live c0e022f)

- Live `c0e022f`: mọi nhóm PASS trừ `a11y FOCUS-ORDER
  tabbables=3 first=(none)` — probe chạy khi `wp06-run` disabled vì
  loading. Bản sửa probe/duyệt focus thật trước khi khóa nút, đòi đúng
  sequence run → Golden link → dialog → sample input, không tabindex
  dương. Chỉ frontend, **không deploy lại 3 Apps Script TEST**.
- Thứ tự chạy live chốt verdict: upload PR #4 → CI/Preview đúng HEAD
  mới (ghi HEAD/CI/Deploy ID vào RC manifest) → Admin synthetic cùng
  một tab: mở `?wp04_ai_golden=1` chạy Golden-25 (evidence stamp
  commitRef của HEAD đó) → quay lại `?wp06_verify=1` chạy verifier;
  Golden chỉ PASS khi evidence cùng HEAD, tươi ≤2h, 25/25, security
  5/5. Chạy Golden ở tab/build khác hoặc quá 2h thì BLOCKED, chạy lại.
- BLOCKED riêng không tự đóng: learner-RBAC (phiên Người học synthetic
  đang phục vụ gọi API quản trị bị từ chối không lộ dữ liệu, hoặc token
  learner TEST qua kho bảo mật), viewport matrix `?wp05_verify=1` tại
  360/390/430/768/1024/1366/1920, screen reader NVDA/VoiceOver thủ
  công Admin + Người học. Ghi người kiểm/công cụ/kết quả/HEAD.
- RC manifest vòng này: HEAD/CI/Deploy ID mới sau upload; version +
  SHA-256 3 Apps Script giữ nguyên vòng stamp trước (không deploy lại);
  evidence JSON FAIL=0 mới xét DONE TEST; còn BLOCKED thì BLOCKED.
  Production NO-GO, không merge, không mở khóa sổ HC-KT.

## Đóng learner-RBAC / viewport / screen reader (baseline dd74f9d)

- Thứ tự live cùng một tab, Preview đúng HEAD cuối: (1) Người học
  synthetic đang phục vụ mở `?wp06_verify=1&wp06_learner_probe=1`, chạy
  5 probe API quản trị Auth/Kiểm tra/Thi thử, cả 5 phải denied +
  leakedRows=0; (2) đăng xuất, Admin synthetic chạy Golden
  `?wp04_ai_golden=1`; (3) chạy `?wp06_verify=1`. Evidence learner và
  Golden chỉ được nhận khi cùng `commitRef`, tươi ≤2h, môi trường TEST.
- Viewport matrix tự render app thật trong iframe đúng
  360/390/430/768/1024/1366/1920 và đo overflow/touch/label/name/focus;
  accessibility tree lấy từ app thật 1366px. Giới hạn ghi rõ: chưa chạy
  NVDA/VoiceOver thật, spot-check thủ công vẫn là giới hạn còn lại.
- Chỉ frontend, không deploy lại 3 Apps Script TEST. RC manifest ghi
  HEAD/CI/Deploy ID mới, version + SHA-256 backend giữ nguyên vòng
  trước, evidence JSON FAIL=0/BLOCKED=0 mới xét DONE TEST. Production
  NO-GO, không merge, không mở khóa sổ HC-KT, không xóa dữ liệu.

## Khắc phục VIEWPORT-MATRIX / SCREEN-READER (baseline 6e86a78)

- Sửa thật, không nới tiêu chí: iframe viewport bỏ border (outline
  thay thế) để `innerWidth` đúng bề rộng danh nghĩa; sàn touch target
  44×44px cho control shell Admin/Người học/Auth; thương hiệu shell
  không còn h1 thứ hai, tiêu đề trang/phân hệ là h1 duy nhất; live
  region thường trực trong hai shell. Evidence verifier ghi chi tiết
  control nhỏ/h1/live region để đối chiếu khi còn FAIL.
- Chỉ frontend, không deploy lại 3 Apps Script TEST. Sau upload PR #4
  ghi HEAD/CI/Deploy ID mới vào RC manifest (version + SHA-256 backend
  giữ nguyên), chạy lại cùng tab: learner probe → Golden →
  `?wp06_verify=1`, verdict FAIL=0/BLOCKED=0 mới xét DONE TEST.
  Production NO-GO, không merge, không mở khóa sổ HC-KT.

## RC manifest chốt sau live PASS 058a36d

| Trường | Giá trị |
|---|---|
| PR / HEAD | PR #4 / `058a36d17217974b0fa9c400d314ac93da4966b3` |
| CI | GitHub Actions #800 SUCCESS |
| Netlify Deploy Preview | Đúng HEAD, Deploy ID `6b33df905e5340dd17560ac8` |
| Auth TEST | `V6_PRO_SHEET_API_REBUILT_STAGING`; SHA-256 full `f636ef38d6f267d369f77d28384cb4edfdf9544c63dc10ba886014fdd40d5e80`; protocol `WP06-live-evidence-v2`; deployment version chưa xác định từ hồ sơ |
| Kiểm tra TEST | `CDS WP06 KIEM TRA TEST`; SHA-256 full `7aaec2dec8697c84424a6281fccee0b914addef5c744c25001c90b8665534502`; protocol `WP06-live-evidence-v2`; deployment version chưa xác định từ hồ sơ |
| Thi thử TEST | `CDS WP06 THI THU TEST`; SHA-256 full `eba89693891c71800ca11e7cabdd3b7e3c1f7fba15b6019c07f096002ca91540`; protocol `WP06-live-evidence-v2`; deployment version chưa xác định từ hồ sơ |
| Artifact local | `dist` 51 file; manifest SHA-256 `b34a308de142ea7bdb0cb299674e655407814fd475d6023a728e0fdfe224857f` (không thay checksum artifact Netlify Preview/Production riêng) |
| Live evidence | Learner probe 5/5 denied, leakedRows=0; Golden-25 25/25, security 5/5; verifier manifest/pagination 650/RBAC/remediation 0→10/viewport/a11y PASS, FAIL=0, BLOCKED=0 |
| Regression cuối | WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05, WP-06, test:ai, lint, build PASS |

Giới hạn không tự đóng: chưa spot-check NVDA/VoiceOver thật; backup/
restore/rollback mới ở bản sao TEST cách ly/verifier preview-only và
diễn tập local, chưa khôi phục đè spreadsheet TEST đang dùng hay
rollback deployment thật. Vì RC manifest còn thiếu deployment version
của 3 Apps Script TEST và các giới hạn trên chưa được Product Owner
chấp nhận ngoài tiêu chí TEST, kết luận là **WP-06 BLOCKED cho DONE —
TEST VERIFIED**, dù verifier live FAIL=0/BLOCKED=0. Bảy Release Gate
ORG-05/06/08, BR-11, DI-07/10/11 **PENDING PRODUCTION AUTHORIZATION**;
Production NO-GO, không merge. Việc còn lại để xét DONE: bổ sung số
version deployment thật của 3 project TEST vào manifest và quyết định
của Product Owner về spot-check screen reader + phạm vi backup, hoặc
thực hiện hai kiểm chứng đó.

## Backup thật TEST + screen reader spot-check (2026-12-30)

1. Deploy giữ URL, không chạy setup lại:
   `CDS_PHASE02_TEST_APPS_SCRIPT.gs` → `V6_PRO_SHEET_API_REBUILT_STAGING`;
   `WP06_KIEM_TRA_TEST_FULL.gs` → `CDS WP06 KIEM TRA TEST`;
   `WP06_THI_THU_TEST_FULL.gs` → `CDS WP06 THI THU TEST`.
   Ghi số version deployment mới của từng project vào RC manifest.
2. Upload frontend/verifier/docs lên PR #4, ghi HEAD/CI/Deploy ID;
   Admin synthetic chạy `?wp06_verify=1`. Ba dòng
   `REAL-BACKUP-AUTH/KIEM-TRA/THI-THU` phải PASS với backup name,
   sheets/rows, locked/retake/baseline counts, checksum, RTO/RPO và
   `sourceUnchanged=true`. Bản sao Drive có tên
   `<spreadsheet TEST>_WP06_BACKUP_<runId>`; giữ lại làm bằng chứng,
   không đổi Script Properties trỏ sang bản sao, không ghi đè nguồn.
3. Nếu checksum lệch: dừng, giữ nguyên nguồn và bản sao, ghi runId/
   backend/thời gian, không sửa/xóa dữ liệu để tạo PASS; kiểm tra ghi
   đồng thời rồi chạy runId mới.
4. Rollback cách ly: chỉ mutate/restore trong bản sao. Rollback
   deployment thật khi cần dùng artifact/HEAD/Deploy ID và Apps Script
   version/SHA-256 đã ghi, khôi phục config theo tên biến, smoke test
   Admin/Người học, đối chiếu lịch sử/sổ khóa/quyền kiểm tra lại.
5. Screen reader: môi trường Linux hiện không có Orca/NVDA/VoiceOver/
   espeak nên mục này BLOCKED. Product Owner chạy checklist NVDA/
   VoiceOver Admin + Người học trong ma trận một lần và gửi kết quả;
   accessibility tree không thay thế bằng chứng nghe thật.


## Khắc phục tràn ngang 670px (baseline 7a12cf2)

1. Chỉ upload frontend/CSS/verifier lên PR #4; không deploy lại
   Apps Script, không merge/Production.
2. Cùng tab Preview đúng HEAD mới: Người học synthetic chạy learner
   probe, Admin synthetic chạy Golden rồi `?wp06_verify=1`. Kiểm thêm
   cửa sổ hẹp quanh 670px: `NO-HORIZONTAL-OVERFLOW` phải PASS với
   `scrollWidth <= clientWidth + 1`; nếu FAIL, evidence ghi
   `offenders=[tag#id.class left/right client/scroll]` để sửa đúng
   phần tử, không nới tiêu chí và không thêm `overflow-x:hidden`.
3. Viewport matrix 360/390/430/768/1024/1366/1920 phải PASS;
   `overflowOffenders` chỉ xuất hiện khi còn tràn thật trong iframe.
4. Ghi HEAD/CI/Deploy ID mới vào RC manifest; backup thật 3/3 và
   learner/Golden phải chạy lại ở HEAD mới vì evidence gắn commitRef.
   NVDA/VoiceOver thật + version deployment Apps Script vẫn ghi riêng.

## Khắc phục smallTouch mobile 43px (baseline 64b9010)

1. Chỉ upload frontend/CSS/test/docs lên PR #4; không deploy lại
   Apps Script, không merge/Production.
2. Cùng tab Preview đúng HEAD mới: Người học synthetic chạy learner
   probe, Admin synthetic chạy Golden rồi `?wp06_verify=1`.
   VIEWPORT-MATRIX 360/390/430 phải `small=0`; nút Xem trước giao diện
   người học và Đăng xuất trên header Admin phải ≥44×44px. Nếu còn
   FAIL, `smallDetails` ghi tên + kích thước từng control để sửa đúng
   phần tử, không nới tiêu chí 44px.
3. Ghi HEAD/CI/Deploy ID mới vào RC manifest; backup thật 3/3 và
   learner/Golden chạy lại ở HEAD mới vì evidence gắn commitRef.
   NVDA/VoiceOver thật + version deployment Apps Script ghi riêng.

## RC manifest chốt sau verifier live 39/39 PASS 0316fd6

| Trường | Giá trị |
|---|---|
| PR / HEAD | PR #4 / `0316fd6723a7e6617d742d80995ce8613cf6b633` |
| CI | GitHub Actions #814 SUCCESS |
| Netlify Deploy Preview | Đúng HEAD, Deploy ID `6b347e4a1dc427b1342aefdd` |
| Auth TEST | `V6_PRO_SHEET_API_REBUILT_STAGING`; SHA-256 full `c261d0c9217e9dc9f2dd0ca7144328cd71ae54b68e3243c6c2450bd7c6412626`; protocol `WP06-live-evidence-v2`; **deployment version BLOCKED — chưa có trong hồ sơ** |
| Kiểm tra TEST | `CDS WP06 KIEM TRA TEST`; SHA-256 full `85d3510c88b6d76b47cc1b82305c6b18e76b6225c2353be369a1ce495b08fdee`; protocol `WP06-live-evidence-v2`; **deployment version BLOCKED — chưa có trong hồ sơ** |
| Thi thử TEST | `CDS WP06 THI THU TEST`; SHA-256 full `7c9d88edb2e1db5e13205b949068c14eca102796eddba06da844a134c76dac47`; protocol `WP06-live-evidence-v2`; **deployment version BLOCKED — chưa có trong hồ sơ** |
| Artifact local | `dist` 51 file; manifest SHA-256 `f5dcc8b7be499ee4cc05f9e2dc6c410b812a95a2236cce63fcac6ab1d2b845e2` (không thay checksum artifact Netlify Preview/Production riêng) |
| Live evidence | Learner probe 5/5 denied, leakedRows=0; Golden-25 25/25, security 5/5; verifier 39/39 PASS, FAIL=0, BLOCKED=0; backup thật 3/3, sourceUnchanged=true; viewport/touch/overflow PASS |
| Regression cuối | WP-01, WP-02, WP-03 batch1–4, WP-04, WP-05, WP-06, test:ai, lint, build PASS |

**BLOCKED còn lại:** (1) spot-check NVDA/VoiceOver thật chưa chạy —
accessibility tree không thay thế; (2) số version deployment của 3
Apps Script TEST chưa có trong hồ sơ; (3) rollback deployment thật
Netlify/Apps Script/config chưa thực hiện live — backup/restore thật
trên bản sao TEST cách ly và diễn tập rollback local/cách ly không
thay thế. Vì vậy kết luận là **WP-06 BLOCKED cho DONE — TEST
VERIFIED**, dù verifier live 39/39 PASS FAIL=0 BLOCKED=0. Bảy Release
Gate ORG-05/06/08, BR-11, DI-07/10/11 **PENDING PRODUCTION
AUTHORIZATION**; Production NO-GO, không merge.

Việc còn lại để xét DONE: Product Owner gửi số version deployment
thật của 3 project TEST và kết quả checklist NVDA/VoiceOver Admin +
Người học; thực hiện/ghi nhận rollback deployment thật trong môi
trường cách ly theo quy trình mục Rollback, smoke test sau rollback,
đối chiếu lịch sử/sổ khóa/quyền kiểm tra lại, rồi khôi phục candidate.
