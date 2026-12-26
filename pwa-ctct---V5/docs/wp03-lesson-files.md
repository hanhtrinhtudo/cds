# WP03 FILE01–04 — File bài giảng trên Drive (TEST cách ly, fail-closed)

Phạm vi: mã nguồn local/Deploy Preview + Apps Script TEST. Không deploy
Production, không ghi dữ liệu thật. Kiểm chứng:
`npm run test:lesson-upload` (harness hành vi trên block Apps Script với
Drive giả lập, file tổng hợp; không gọi mạng/Drive thật).

## Lỗi gốc

Cả hai Apps Script chọn thư mục bằng **tên** `CDS_BAI_GIANG`
(`getFoldersByName`, lấy kết quả đầu tiên, tự tạo nếu thiếu). TEST và
Production dùng chung tài khoản Drive nên tải file ở TEST có thể ghi vào
thư mục Production, và ngược lại. Download cũng không kiểm tra file có
thuộc thư mục/môi trường nào; upload chỉ tin phần mở rộng + MIME khai báo
(file đổi tên vẫn qua); bản file cũ trong `previousFiles` không mở lại
được và có thể bị client xóa khỏi lịch sử hoặc bị cắt cụt ở 4000 ký tự.

## FILE01 — Ghim + xác minh thư mục theo ID, không theo tên

- Thư mục chỉ được chọn bằng ID đã ghim trong Script Properties
  (`LESSON_FILE_FOLDER_ID_TEST` / `LESSON_FILE_FOLDER_ID_PRODUCTION`),
  mở bằng `DriveApp.getFolderById`, rồi xác minh: không bị xóa, tên đúng
  tuyệt đối (`CDS_BAI_GIANG_TEST` ở TEST, `CDS_BAI_GIANG` ở Production)
  và dấu môi trường trong mô tả thư mục khớp môi trường của script.
  Không còn `getFoldersByName` trong cả hai file.
- Chưa ghim / sai tên / chưa xác minh / file không thuộc thư mục đã ghim:
  chặn với mã `LESSON_FOLDER_NOT_PINNED` / `LESSON_FOLDER_MISMATCH` /
  `LESSON_FOLDER_UNVERIFIED` / `LESSON_FILE_FOLDER_MISMATCH`, không ghi
  file nào. Ghim nhầm ID thư mục Production vào TEST bị chặn theo tên và
  không bị ghi dấu lại.
- `authorizeLessonFileDrive()` (chạy tay một lần): TEST tạo mới
  `CDS_BAI_GIANG_TEST`, ghi dấu, ghim ID; chạy lại dùng đúng ID đã ghim.
  Production **không** tự tạo thư mục trùng tên: phải đặt Script Property
  bằng ID thư mục `CDS_BAI_GIANG` hiện có trước, hàm chỉ xác minh + ghi dấu.
- Client cũng fail-closed: Deploy Preview đã xác minh chỉ chấp nhận
  backend báo `environment:"test"`, Production chỉ chấp nhận
  `"production"`; cấu hình khác hoặc backend cũ không báo môi trường thì
  không tải/mở file.

## FILE02 — Kiểm tra upload

Phần mở rộng thuộc danh sách Word/PDF/PowerPoint và có tên file thật;
MIME khai báo cụ thể phải khớp (trống/`octet-stream` chỉ được chấp nhận
sau khi qua magic bytes); dung lượng khai báo và dung lượng giải mã đều
1 byte–10 MB, độ dài base64 bị chặn trước khi giải mã; magic bytes:
PDF `%PDF-`, `.doc`/`.ppt` OLE/CFB, `.docx`/`.pptx` ZIP chứa
`[Content_Types].xml` + đúng `word/document.xml`/`ppt/presentation.xml`
(file PowerPoint đổi tên `.docx` bị chặn). Kiểm tra ở cả client và server
(server là chuẩn). Giới hạn còn lại: `.doc` và `.ppt` dùng chung container
OLE nên magic bytes không phân biệt được hai loại này. File lưu riêng tư,
không `setSharing`; metadata ghi môi trường, folder ID, người/đơn vị tải,
SHA-256.

## FILE03 — Quyền mở theo trạng thái + phạm vi

- Cán bộ quản lý cùng đơn vị: mở file hiện hành ở mọi trạng thái
  (draft/submitted/approved/published/retired) và các bản cũ để kiểm tra.
- Người học: chỉ file hiện hành của bài **published** cùng đơn vị.
  Draft/approved/retired, bản cũ đã thay thế, khác đơn vị: `FORBIDDEN`.
- File chưa gắn bài giảng (xem trước ngay sau tải): chỉ người tải lên.
- Ghi bản ghi bài giảng (`lessonFileAssertRecord_` trong
  `qualityAssertWrite_`): file tham chiếu phải nằm trong thư mục đã ghim
  của đúng môi trường và đúng đơn vị của bài; metadata trong payload được
  ghi lại từ file thật, client không giả được. Bài published theo hình
  thức tải file mà không có file đã lưu bị chặn.

## FILE04 — Giữ phiên bản

Thay file luôn tạo file mới, không xóa/ghi đè bản cũ. Server tự đưa file
bị thay/gỡ (kể cả khi chuyển sang soạn trực tiếp) vào `previousFiles`
dù client bỏ lịch sử; `previousFiles` không còn bị cắt ở 4000 ký tự
(trần 100 bản/90.000 ký tự, vượt thì báo lỗi chứ không cắt ngắn). Mỗi bản
ghi kèm SHA-256; download kiểm tra lại magic bytes + SHA-256.

## Triển khai cần thiết + bằng chứng folder ID + blocker

- **Chưa có bằng chứng folder ID nào** trong repo/bộ nhớ: chưa từng ghi
  lại ID thư mục `CDS_BAI_GIANG` hay thư mục TEST. ID chỉ xuất hiện trong
  log của `authorizeLessonFileDrive()` sau khi chủ sở hữu chạy.
- TEST (project `V6_PRO_SHEET_API_REBUILT_STAGING`): dán file
  `docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs` kèm theo, chạy
  `authorizeLessonFileDrive()` một lần (cấp quyền Drive, tạo + ghim
  `CDS_BAI_GIANG_TEST`, ghi lại `folderId` trong log), rồi deploy phiên
  bản mới giữ nguyên URL. Frontend Preview và Apps Script phải lên cùng
  nhau: trước khi chạy authorize, tải/mở file ở TEST bị chặn
  `LESSON_FOLDER_NOT_PINNED` (đúng thiết kế fail-closed).
- File bài giảng TEST cũ nằm trong thư mục dùng chung trước đây sẽ không
  mở/gắn lại được sau khi ghim (đúng cách ly); tải lại bằng file tổng hợp.
- Production (project `auth`): **không deploy trong WP03**. Khi được duyệt
  riêng: đặt Script Property `LESSON_FILE_FOLDER_ID_PRODUCTION` bằng ID
  thư mục `CDS_BAI_GIANG` hiện có, chạy `authorizeLessonFileDrive()`,
  deploy phiên bản mới giữ URL. Lưu ý file nguồn Production trong repo
  chưa có loại bản ghi `lesson` như bản TEST — phải đối chiếu source đang
  chạy trước khi dán đè.
- Chưa kiểm chứng runtime trên Drive thật (cần chủ sở hữu deploy +
  authorize); bằng chứng hiện tại là harness hành vi local + lint +
  test WP01/WP02/lesson-upload đạt.
