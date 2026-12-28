# WP-06 — Release Runbook (RC)

Ngày lập: 2026-12-28 (Asia/Saigon). Runbook này **không** cấp quyền deploy:
mọi bước chạm Production cần anh duyệt riêng từng lần. Không ghi giá trị secret
vào tài liệu/repo — chỉ liệt kê **tên** biến; giá trị đặt ở Netlify/Apps Script
bởi chủ sở hữu.

## 1. RC manifest

| Hạng mục | Giá trị |
|---|---|
| Baseline đối chiếu | `c748a86` (archive GitHub `hanhtrinhtudo/cds`) |
| Bản current | Working tree local tại thời điểm lập runbook — **khi cắt RC phải chốt commit hash cụ thể**, không phát hành từ working tree chưa commit |
| Runtime | Node 24 (CI `setup-node` node-version 24; local đo bằng v24.22.1), npm 10.9.4 local |
| Lệnh build | `npm run build` (vite build + esbuild `server.ts` → `dist/server.cjs`); Netlify `command = "npm run build"`, `publish = "dist"`, `functions = "netlify/functions"` |
| Artifact current (đo 2026-12-28) | `dist` 47 file; digest manifest SHA-256 (danh sách `path + sha256` từng file) `6f9071bd3fdc60d1f956001a20fb4f851c83c190835de922db6115674a39eb28` |
| Asset chính current | `assets/index-CxAO1g-A.js` 733.997 byte (gzip 230.576), `assets/index-BZM95N-E.css` 130.032 byte (gzip 23.247), tải đầu gzip 254.199 byte |
| Artifact baseline (rollback đích) | `dist` 45 file; digest `ddabd19f42a730e48f3131489a3e9c9be28d76b4b849c2c674502e0e55e8eb4e`; JS chính `assets/index-BSP5Yw_7.js` |
| Kiểm thử kèm RC | `test:wp01…wp05`, `test:ai`, `test:wp06` (= `wp06-backend` + `wp06-integration`), `lint`, `build` — xem [ma trận WP-06](wp06-acceptance-matrix.md) |
| Backend | Apps Script + Sheets là đường dữ liệu chính thức; TEST: project `V6_PRO_SHEET_API_REBUILT_STAGING`, spreadsheet `PTKV3_AUTH_PHASE01_TEST_20261224`; Production: project `auth` (chỉ chủ sở hữu deploy) |
| Giới hạn đã biết | UI-01 PASS audit tĩnh local (28/28 nhãn, 17/17 type nút, 3/3 heading; axe/live chờ nghiệm thu); BE-01 PARTIAL — quality type `library`/`scenario`/`register`/`inspection`/`resolution_task` chưa port guard sang Production candidate; BE-02 BLOCKED thiếu source gốc Kiểm tra/Thi thử; DATA/SEC/E2E/REC/PERF PASS local chờ live; 7 Release Gate PENDING PRODUCTION AUTHORIZATION. Digest/asset ở trên đo trước vòng sửa UI-01 — **phải build và đo lại digest khi chốt RC** |

Digest thay đổi mỗi lần build lại từ source khác — khi cắt RC, build một lần,
ghi lại digest + commit hash vào phiếu phát hành, và dùng đúng artifact đó
cho Preview lẫn Production (không build lại giữa chừng).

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
4. **Deploy Preview** từ đúng artifact RC; xác nhận Preview cách ly TEST.
5. **Smoke Preview** (mục 4) + kiểm chứng trực tiếp Admin/người học trên
   desktop + 360/390px; đối chiếu số liệu giữa các màn hình.
6. **Nghiệm thu độc lập** của anh trên Preview. Chưa đạt → sửa, quay lại bước 1
   với RC mới (không vá nóng trên artifact đã chốt).
7. **Production — chỉ khi anh duyệt riêng** và 7 Release Gate có kế hoạch xử lý
   được duyệt: chủ sở hữu deploy Apps Script project `auth` (nếu có thay đổi
   backend) **trước**, rồi mới deploy frontend Production từ artifact RC;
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
   checksum khớp 100% — số local tham khảo, RTO Production đo thật khi diễn tập
   tại Release Gate ORG-08.
3. Backend Apps Script: chủ sở hữu khôi phục phiên bản deployment trước của
   đúng project (`auth` cho Production, `V6_PRO_SHEET_API_REBUILT_STAGING` cho TEST).
4. Dữ liệu: không xóa/sửa tay dữ liệu thật để "khớp" bản cũ; nếu RC đã ghi dữ
   liệu theo định dạng mới, dừng và báo anh quyết định (RPO dữ liệu thật chưa
   diễn tập — không tự suy RPO = 0 cho Production).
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
- [ ] BE-02 hết BLOCKED hoặc được anh quyết định loại khỏi phạm vi phát hành;
      ngoại lệ BE-01 (guard quality type) đã port xong hoặc được anh bảo lưu
      bằng quyết định kèm rủi ro chấp nhận.

**NO-GO** nếu bất kỳ điều nào: CI đỏ/bị bỏ bước; Preview trỏ nhầm Production;
smoke fail; số liệu lệch giữa màn hình/backend; chưa có artifact rollback;
chưa có duyệt Production riêng của anh. NO-GO thì dừng ở Preview, không
"deploy thử Production rồi sửa".
