# WP02 A–C — Quản trị nguồn dữ liệu, độ tin cậy API, trạng thái tải

Phạm vi: chỉ mã nguồn local/Deploy Preview. Không đổi Production, không ghi
dữ liệu thật. `offlineSyncQueue`, `reportService`, ma trận nghiệm thu,
`package.json` và CI thuộc luồng cha, không sửa trong WP02 A–C này.

## Nguyên tắc

1. **Một cổng cấu hình phía trình duyệt:** mọi biến `VITE_*` chọn nguồn dữ
   liệu phải đi qua `previewEnvValue()` trong `src/config/previewBackend.ts`.
   Không đọc thẳng `import.meta.env[...]` trong service (đã sửa
   `newsService`, nơi trước đây bỏ qua lớp khóa Preview).
2. **Registry bắt buộc:** mỗi biến `VITE_*` xuất hiện trong `src/` phải được
   phân loại trong `DATA_SOURCE_PREVIEW_POLICIES` là `pinned-test`,
   `pinned-catalog`, `blocked` hoặc `non-source`.
   `scripts/wp02-ac.test.mts` quét mã nguồn và fail nếu có biến chưa phân loại.
3. **Fail-closed trên Deploy Preview đã xác minh**
   (`VITE_DEPLOY_CONTEXT=deploy-preview` +
   `VITE_BACKEND_ISOLATION=verified-test`): nguồn xác thực/lưu trữ bị ghim
   vào backend TEST cách ly, danh mục học liệu bị ghim vào catalog Preview đã
   xác minh, mọi nguồn không có bản TEST tương ứng bị chặn (kể cả khi biến
   môi trường trên Netlify UI xuất hiện lại). Mã thư mục Drive cũng bị chặn
   vì chúng chọn nội dung thật giống như URL.
4. **Không fallback chéo miền dữ liệu:** endpoint của miền này không được
   dùng thay endpoint miền khác chỉ vì endpoint đúng đang trống. Chỉ các
   alias đã ghi rõ dưới đây mới được phép.
5. **Lỗi tải ≠ dữ liệu rỗng:** lỗi mạng/timeout/JSON hỏng phải nổi lên thành
   lỗi có mã (`ApiError.code`), không biến thành `{}`/`[]` giả. Ngoại lệ
   hiện hữu được ghi ở mục “Giới hạn còn lại”.
6. **Không bí mật trong `VITE_*`:** biến `VITE_*` đóng gói xuống trình duyệt.
   Khóa AI/JWT chỉ ở phía server (Netlify Function/Express).

## Nguồn dữ liệu phía trình duyệt

| Miền | Biến / đường | Alias được phép | Preview đã xác minh |
|---|---|---|---|
| Xác thực, tài khoản, lực lượng, nhiệm vụ, chất lượng, bài giảng (Apps Script) | `VITE_LEGACY_AUTH_API_URL` khi `VITE_AUTH_MODE=legacy_apps_script` | — | `pinned-test` |
| Lưu trữ tiến độ/lượt làm/đánh dấu + phân tích | `VITE_PERSISTENCE_API_URL` | `VITE_APPS_SCRIPT_API_URL`, rồi `VITE_LEGACY_AUTH_API_URL` (cùng backend Apps Script) | cả ba `pinned-test` |
| Danh mục học liệu/câu hỏi ôn theo tài liệu | `VITE_LEARNING_API_URL` | `VITE_MATERIALS_API_URL`, rồi endpoint CDS tổng quát `VITE_LEGACY_CDS_API_URL` | learning/materials `pinned-catalog`; CDS tổng quát `blocked` |
| Tin tức, văn bản chính sách | `VITE_NEWS_API_URL` | `VITE_LEGACY_CDS_API_URL` | `pinned-test` (WP-04 DISC-02: TEST Apps Script `listNews`/`searchDocs` từ RSS chính thống Báo Chính phủ/Báo Nhân Dân/VnExpress; legacy CDS vẫn `blocked`, không fallback Production) |
| Kiểm tra chính thức | `VITE_EXAM_API_URL` | `VITE_LEGACY_CDS_API_URL` | `blocked` |
| Thi thử | `VITE_MOCK_EXAM_API_URL` | `VITE_TRY_EXAM_API_URL`, rồi nguồn kiểm tra chính thức ở trên | `blocked`; mã thư mục ngân hàng `VITE_BANK_DQTV`/`VITE_BANK_LLTT` cũng `blocked` |
| Legacy tổng quát (tin/policy/materials khi không có endpoint riêng) | `VITE_LEGACY_CDS_API_URL` | Không fallback sang auth/news nữa (`cdsLegacyService`) | `blocked` |
| Legacy riêng miền | `VITE_LEGACY_NEWS_API_URL`, `VITE_LEGACY_POLICY_API_URL`, `VITE_LEGACY_MATERIALS_API_URL` | Endpoint CDS tổng quát | `blocked` |
| Tổ chức | `VITE_LEGACY_AUTH_API_URL` | `VITE_LEGACY_CDS_API_URL` | auth `pinned-test`; CDS `blocked` |
| API Express/Netlify cùng origin | Đường tương đối `/api/*`; `VITE_API_BASE_URL` chỉ khi API ở origin khác đã cấu hình | — | `VITE_API_BASE_URL` `blocked` để Preview không trỏ ra API thật |
| AI | Ưu tiên Netlify Function cùng origin `/.netlify/functions/api/ai/*`; gateway ngoài `VITE_AI_GATEWAY_URL` chỉ là dự phòng | `VITE_AI_PROVIDER`/`VITE_AI_MODEL` là gợi ý hiển thị, server quyết định | gateway `blocked`; Preview Function fail-closed về backend TEST |
| Xếp hạng/kết quả (khai báo cũ) | `VITE_RANKING_API_URL`, `VITE_RESULTS_API_URL` | — | `blocked` (hiện không còn service đọc trực tiếp; vẫn phân loại để không lọt) |
| Thư mục Drive (khai báo cũ) | `VITE_BANKS_FOLDER_ID`, `VITE_MATERIALS_FOLDER_ID`, `VITE_UPLOAD_FOLDER_ID` | — | `blocked` |

Biến không chọn nguồn (`non-source`): `VITE_AUTH_MODE`,
`VITE_BACKEND_ISOLATION`, `VITE_DEPLOY_CONTEXT`, `VITE_APP_VERSION`,
`VITE_AI_PROVIDER`, `VITE_AI_MODEL`.

Phía server (ngoài phạm vi sửa của WP02 A–C, ghi để đối chiếu): Netlify
Function đọc `CDS_APPS_SCRIPT_API_URL`/`VITE_APPS_SCRIPT_API_URL`/
`VITE_LEGACY_AUTH_API_URL` cho ngữ cảnh chất lượng và khóa AI phía server;
Preview Function chỉ dùng `CDS_PREVIEW_BACKEND_URL` đã xác minh và
fail-closed. Không ghi URL/khóa thật vào tài liệu này.

## Dữ liệu tĩnh và dữ liệu trên thiết bị

- **Tĩnh trong bundle (`src/data/cdsLegacyData.ts`):** chỉ còn được dùng cho
  nhãn đơn vị legacy, bộ câu hỏi **luyện tập** biên dịch sẵn và tin/văn bản
  dự phòng của `newsService`. Không dùng làm tài khoản, tiến độ, kết quả,
  xếp hạng hay kiểm tra chính thức. Kiểm tra chính thức/thi thử phải qua API
  máy chủ.
- **localStorage/sessionStorage:** token phiên (`app_auth_token`), hồ sơ
  phiên (`current_user`), bản nháp chất lượng theo tài khoản+backend, lịch
  sử ôn tập theo tài khoản, bản nháp bài kiểm tra theo tài khoản+bài, cache
  tin 10 phút, nháp câu hỏi AI (session), lựa chọn giao diện. Đây là cache/
  nháp, không phải nguồn sự thật; bản ghi máy chủ thắng khi đối chiếu.
- **Cache bộ nhớ `apiClient`:** chỉ GET thuộc danh sách cho phép, khóa theo
  dấu vân tay token, fresh 15–20 giây, stale tối đa 60–120 giây kèm
  revalidate nền. Mọi thao tác ghi (kể cả ghi lỗi/timeout, vì có thể đã tới
  máy chủ) và mọi lần đổi/xóa token đều hủy cache + lượt đọc đang bay.

## Độ tin cậy `apiClient` (WP02 B)

- Timeout theo lượt thử: mặc định 30 giây đọc, 60 giây ghi; ghi đè bằng
  `timeoutMs` (0 = tắt). Hủy từ phía gọi (`signal`) phân biệt với timeout:
  `ABORTED` không retry, `TIMEOUT` chỉ retry với GET/HEAD.
- Retry tối đa 1 lượt mặc định (trần 2) **chỉ cho GET/HEAD** khi lỗi mạng,
  timeout, 408/429/502/503/504 hoặc JSON hỏng; tôn trọng `Retry-After`
  (trần 2 giây). Thao tác ghi không bao giờ tự retry vì chưa bảo đảm
  idempotency toàn hệ thống; thông điệp timeout của thao tác ghi nói rõ
  “chưa xác nhận đã ghi, kiểm tra lại trước khi thử lại”.
- `ApiError` có `code` + `retryable`: `NETWORK_ERROR`, `TIMEOUT`, `ABORTED`,
  `INVALID_RESPONSE`, `UNTRUSTED_ENDPOINT`, `BACKEND_NOT_CONFIGURED`,
  `INVALID_REQUEST_BODY`, `UNSUPPORTED_REQUEST_BODY`, mã máy chủ trả về,
  hoặc `HTTP_<status>`.
- Body rỗng/JSON hỏng ở GET là `INVALID_RESPONSE`, không còn trả `{}` giả.
  Body rỗng ở thao tác ghi/204 vẫn là thành công không nội dung.
- Token chỉ gửi tới đường tương đối, cùng origin, hoặc origin của
  `VITE_API_BASE_URL` đã cấu hình. URL tuyệt đối lạ và `//host` bị từ chối
  trước khi fetch (`UNTRUSTED_ENDPOINT`) để token không rò ra ngoài.
- 401 từ nguồn tin cậy xóa token + hồ sơ phiên + cache. Endpoint legacy hỗ
  trợ query string (so khớp theo pathname) và body không phải JSON bị từ
  chối có mã thay vì ném `SyntaxError` thô.
- Đọc đang bay khi có ghi/đổi token chen vào sẽ đọc lại thay vì trả dữ liệu
  trước ghi.

## Trạng thái tải (WP02 C, tối thiểu)

- Màn hình khởi động và fallback chuyển mục: một dòng ngắn “Đang tải…”,
  `role="status"`, `aria-live="polite"`, `aria-busy="true"`, spinner trang
  trí `aria-hidden`.
- `Button`/`IconButton` khi `loading`: vẫn khóa bấm như cũ, thêm
  `aria-busy`.
- `Skeleton` là trang trí (`aria-hidden`); vùng chứa thông báo tải một lần,
  tránh trình đọc màn hình đọc từng khối xám.
- Tin tức đang tải có `role="status"`/`aria-busy`. Không thêm thẻ, nhãn hay
  chữ giải thích mới lên giao diện.

## Kiểm chứng

Chạy: `npx tsx scripts/wp02-ac.test.mts` (fault injection bằng fetch giả:
retry GET, không retry ghi, timeout, hủy, JSON hỏng, body rỗng, 401, URL lạ,
dedupe/cache, ghi làm mất hiệu lực cache, registry nguồn, khóa Preview,
dấu hiệu loading). Không gọi mạng thật, không chạm Production.

## Giới hạn còn lại (chưa sửa trong A–C)

- `newsService` không còn tin/văn bản tĩnh dự phòng (WP-04 DISC-02):
  lỗi nguồn là lỗi rõ ràng (`NEWS_FEED_UNAVAILABLE` /
  `NEWS_SOURCE_UNAVAILABLE`), Preview dùng TEST Apps Script
  `listNews`/`searchDocs` từ RSS chính thống (fetchAll song song,
  cache 10 phút, `sourceErrors` ghi lý do từng nguồn lỗi); còn chờ
  redeploy bản TEST đã sửa + kiểm chứng live trên Deploy Preview.
- `cdsLegacyService.safeFetchJson` vẫn nuốt lỗi thành `null`/`[]` cho các
  đường legacy phụ (tin/policy/materials/admin phụ); các đường chính đã qua
  `apiClient`/`learningService` có lỗi rõ ràng.
- Một số service miền (học liệu, kiểm tra, tổ chức) tự fetch ngoài
  `apiClient` nên chưa có chung timeout/retry/mã lỗi; chúng đã đi qua cổng
  `previewEnvValue`. Hợp nhất transport là việc riêng, tránh refactor lớn
  trong WP02.
- Chưa kiểm chứng trực quan trên trình duyệt thật và chưa chạy trên Deploy
  Preview trong lượt này; bằng chứng hiện tại là test hành vi local + lint.
