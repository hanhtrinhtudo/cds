# Apps Script: file nào gắn vào project nào

Repo này **không tự deploy Apps Script**. Source gốc Kiểm tra / Thi thử do
chủ sở hữu cấp đã được đưa vào repo dưới dạng bản **TEST/PR#4**
(`KIEM_TRA_APPS_SCRIPT.gs`, `THI_THU_APPS_SCRIPT.gs`) với ID gốc thay bằng
cấu hình Script Properties — không hardcode ID Production. Chủ sở hữu phải
sao lưu source + spreadsheet, đặt cấu hình TEST, kiểm thử bằng dữ liệu thử
rồi tự triển khai **phiên bản mới giữ nguyên URL** của project TEST
(Deploy > Manage deployments > Edit > New version). Không tạo deployment
URL mới trừ khi cập nhật lại biến môi trường frontend tương ứng, và không
deploy bản TEST này lên Production khi chưa có phê duyệt phát hành riêng.

| File trong repo | Project đích | Biến frontend | Trạng thái source |
| --- | --- | --- | --- |
| `CDS_PHASE02_TEST_APPS_SCRIPT.gs` | TEST cách ly `V6_PRO_SHEET_API_REBUILT_STAGING` (Deploy Preview) | `VITE_LEGACY_AUTH_API_URL` (ghim TEST) | Bản đầy đủ trong repo; file bài giảng ghim thư mục `CDS_BAI_GIANG_TEST` theo ID — xem `docs/wp03-lesson-files.md` |
| `PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs` | Auth/quản lý lực lượng (bản thay thế hoàn chỉnh auth v5) | `VITE_LEGACY_AUTH_API_URL` | Bản đầy đủ trong repo; WP-06 BE-01 đã bổ sung handler còn thiếu so với frontend (organization/assignment/remedial/achievement/centralized/interactive/spaced-review/listNews/searchDocs/check-answer/AI verified context) từ logic đã nghiệm thu trên TEST, giữ cấu hình Production riêng; chưa deploy — vẫn phải sao lưu source + sheet đang chạy trước khi thay, chạy `authorizeNewsExternalRequest()` một lần để cấp quyền UrlFetchApp |
| `KIEM_TRA_APPS_SCRIPT.gs` | Kiểm tra chính thức — project **TEST riêng** | `VITE_EXAM_API_URL` (TEST) | Bản đầy đủ từ source gốc chủ sở hữu cấp, đã tích hợp patch nộp bài + xác thực phiên + chấm máy chủ; cấu hình qua Script Properties (xem BE-02) |
| `THI_THU_APPS_SCRIPT.gs` | Thi thử DQTV/LLTT — project **TEST riêng** | `VITE_MOCK_EXAM_API_URL` / `VITE_TRY_EXAM_API_URL` (TEST), folder `VITE_BANK_DQTV` / `VITE_BANK_LLTT` | Bản đầy đủ từ source gốc chủ sở hữu cấp, đã tích hợp patch leaderboard LLTT + xác thực phiên + allowlist thư mục; cấu hình qua Script Properties (xem BE-02) |
| `KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs` | Kiểm tra chính thức (patch lịch sử) | `VITE_EXAM_API_URL` | Đã tích hợp vào `KIEM_TRA_APPS_SCRIPT.gs`; giữ để đối chiếu, không dán thêm |
| `THI_THU_LEADERBOARD_LLTT_PATCH.gs` | Thi thử DQTV/LLTT (patch lịch sử) | `VITE_MOCK_EXAM_API_URL` / `VITE_TRY_EXAM_API_URL` | Đã tích hợp vào `THI_THU_APPS_SCRIPT.gs`; giữ để đối chiếu, không dán thêm |

## BE-02: ĐÃ DEPLOY TEST THẬT — chủ sở hữu đã triển khai hai project TEST riêng

Lịch sử: trước đây **Thiếu source gốc** Kiểm tra và **Thiếu source gốc**
Thi thử trong repo nên BE-02 bị chặn ở khâu đối chiếu. Chủ sở hữu đã cấp
source gốc hai project (Kiểm tra 1252 dòng, Thi thử 491 dòng, kèm hai file
patch); source đã được kiểm chứng đầy đủ `doGet`/`doPost`/actions đối chiếu
frontend (`src/services/examService.ts`), tích hợp patch bảo mật còn thiếu
và đưa vào repo thành bản TEST. Chủ sở hữu đã tạo hai project TEST riêng, chạy setup tự động đặt Script Properties, deploy giữ URL; kiểm chứng live 2026-12-28: Kiểm tra listBanks trả ngân hàng synthetic 5 câu, Thi thử trả hai ngân hàng DQTV/LLTT synthetic, GET questions cả hai bị từ chối start_attempt_required. Bản TEST không chứa ID Production.

Định danh hai project (chỉ ghi host/biến, không ghi mã deployment):

| Project Apps Script | Biến frontend | Host endpoint | Action frontend gọi | Trên Deploy Preview |
| --- | --- | --- | --- | --- |
| **Kiểm tra** (kiểm tra chính thức) | `VITE_EXAM_API_URL` (fallback cũ `VITE_LEGACY_CDS_API_URL`) | `script.google.com` (`/macros/s/…/exec`) | `listBanks`, POST `startAttempt`, `submit`, `results`, `leaderboard` (+ `ping`) | Ghim backend TEST cách ly, không gọi project Kiểm tra Production |
| **Thi thử** (DQTV/LLTT) | `VITE_MOCK_EXAM_API_URL`, fallback `VITE_TRY_EXAM_API_URL`; thư mục ngân hàng `VITE_BANK_DQTV` / `VITE_BANK_LLTT` | `script.google.com` (`/macros/s/…/exec`) | `listBanks`, POST `startAttempt`, `submitResult`, `myResults`, `leaderboard`, `materials`, `topWrong` | Ghim backend TEST cách ly; thư mục ngân hàng Production bị chặn |

### Hợp đồng actions đã kiểm chứng (bản TEST trong repo)

- **Kiểm tra** `KIEM_TRA_APPS_SCRIPT.gs`: GET `listBanks`/`banks` (chỉ đọc,
  không trả `folderId`, không route `scan` qua HTTP — `admin_scanBanks()`
  chỉ chạy trong editor), `leaderboard`
  (`scope=user|unit`, `meta=exams`), `ping`;
  POST `startAttempt` (`{token, attemptId, bankId, target}`: xác thực
  phiên/đối tượng/phạm vi/điều kiện kỳ, máy chủ đóng băng snapshot lượt ở
  sheet `Attempts`, KHÔNG trả đáp án đúng/giải thích; GET `questions` đóng
  `start_attempt_required`), `results` (`{bank, token}` trong body) và
  `submit` (attemptId bắt buộc, chấm theo snapshot lượt, từ chối câu ngoài
  đề/trùng/tổng số sai, đáp án chỉ công bố khi `revealAnswers` của kỳ).
- **Thi thử** `THI_THU_APPS_SCRIPT.gs`: GET `listBanks`/`banks?folderId=`,
  `materials` (chỉ thư mục/file trong allowlist DQTV/LLTT), `topWrong`
  (GET `questions`/`questionsXlsx`/`mixQuestions` đóng
  `start_attempt_required`),
  (token + vai trò quản lý/giảng dạy),
  `leaderboard?bank=mock_DQTV_…|mock_LLTT_…` (thiếu bank:
  `bank_required`, không trộn DQTV/LLTT, loại `mode=practice`), `ping`;
  POST `startAttempt` (`{token, attemptId, examCode, mode}`: `mock` không
  trả đáp án, `practice` tự luyện được xem đáp án nhưng không xếp hạng;
  snapshot lượt ở sheet `Attempts`), `myResults` (`{bank, token}`) và
  `submitResult` (attemptId bắt buộc, khớp đúng bộ đề của lượt, từ chối
  câu ngoài đề/trùng/tổng số sai, chấm theo snapshot).
- **Identity**: `submit`/`results`/`submitResult`/`myResults` xác thực
  token phiên đăng nhập qua spreadsheet Auth cùng môi trường (sheet
  `Người dùng` + `Phiên đăng nhập`); danh tính lấy từ máy chủ. Không còn
  tra kết quả người khác chỉ bằng họ tên + đơn vị (`auth_required` khi
  thiếu/sai/hết hạn token, `identity_not_configured` khi chưa cấu hình).
  Dòng cũ thiếu `username` chỉ khớp khi họ tên + đơn vị trùng tuyệt đối
  với chính tài khoản đang đăng nhập. Frontend đã gửi token khi nộp bài
  và tra kết quả (`examService`).
- **Chống nộp trùng**: `attemptId` ổn định qua thử lại; trùng cùng
  bank/người trả `duplicate:true` kèm điểm đã lưu, khác bank/người trả
  `attempt_id_conflict`; thiếu `attemptId` vẫn ghi nhưng `idempotent:false`.
- **Sheet**: Kiểm tra ghi `Results_SUM`/`Results_DET` (tiêu đề sai:
  `result_sheet_header_mismatch`, không ghi đè tiêu đề); Thi thử ghi
  `Tổng hợp`/`Chi tiết`, chỉ bổ sung cột thiếu ở cuối (`attemptId`,
  `examCode`, `username`), không đổi thứ tự cột cũ. Dòng cũ Thi thử thiếu
  `examCode` chỉ tính vào leaderboard khi đối tượng khớp và được đếm ở
  `legacyRowsIncluded`.
- Kiểm chứng tự động: `npm run test:wp06:exam-backends`
  (`scripts/wp06-exam-backends.test.mts`, vm harness Sheets/Drive giả chạy
  `doGet`/`doPost` thật: đăng ký ngân hàng/làm/nộp/chấm/xem kết quả của
  mình/chống trùng/phân quyền/allowlist/DQTV-LLTT/leaderboard).

### Cấu hình TEST chủ sở hữu phải xác nhận khi deploy

Đặt trong Project Settings > Script Properties của **project TEST riêng**
(không dán ID Production vào bản TEST; thiếu cấu hình API fail-closed với
lỗi `*_not_configured` và không ghi dữ liệu):

| Project | Script Property | Giá trị TEST cần xác nhận |
| --- | --- | --- |
| Kiểm tra | `KIEM_TRA_SHEET_ID` | Spreadsheet TEST chứa `Banks`/`Results_SUM`/`Results_DET`/`Units` |
| Kiểm tra | `KIEM_TRA_PARENT_FOLDER_ID` | Thư mục Drive TEST chứa folder ngân hàng kiểm tra |
| Kiểm tra | `KIEM_TRA_AUTH_SHEET_ID` | Spreadsheet Auth TEST có `Người dùng` + `Phiên đăng nhập` của môi trường đăng nhập TEST |
| Thi thử | `THI_THU_AUTH_SHEET_ID` | Spreadsheet Auth TEST như trên |
| Thi thử | `THI_THU_BANK_FOLDER_DQTV` | Thư mục ngân hàng DQTV TEST (trùng `VITE_BANK_DQTV` frontend TEST) |
| Thi thử | `THI_THU_BANK_FOLDER_LLTT` | Thư mục ngân hàng LLTT TEST (trùng `VITE_BANK_LLTT` frontend TEST) |
| Thi thử | `THI_THU_RESULT_SHEET_ID` | Tùy chọn: spreadsheet kết quả TEST; bỏ trống = spreadsheet gắn với project TEST |

Giới hạn deploy TEST thật còn lại (chủ sở hữu thực hiện/xác nhận):
sao lưu (Make a copy) source + spreadsheet kết quả TEST trước khi thay;
xác nhận `appsscript.json`/quyền Drive API nâng cao của project Thi thử;
chạy `admin_scanBanks()` trong editor Kiểm tra sau khi thêm folder ngân
hàng; deploy phiên bản mới giữ nguyên URL project TEST; nộp thử mỗi
nguồn một lượt + thử lại cùng `attemptId`, đối chiếu số dòng sheet
trước/sau, mở `myResults`/`results` bằng tài khoản thật TEST và
leaderboard DQTV/LLTT riêng. Chưa có bằng chứng deploy TEST thật thì
BE-02 giữ BLOCKED ở bước này; không suy ra quyền merge/Production.

## Vai trò chuẩn (auth v5 + frontend)

`admin | political_officer | instructor | leader | member` là canonical duy
nhất (`src/utils/roleCatalog.ts`, `normalizeRole_()` trong auth v5).

- Sheet cũ lưu chính trị viên là `chi-huy`: vẫn đọc là `political_officer`.
  Không suy diễn `leader` từ `chi-huy` để tránh đổi quyền hàng loạt.
- `leader` chỉ từ token tường minh `leader` / `commander` / `lãnh đạo` /
  `chỉ huy trưởng`. Khi ghi mới, auth v5 ghi canonical (`member` ghi `user`
  để khớp dữ liệu cũ), không ghi `chi-huy` nữa.
- Vai trò không rõ trong response: frontend hạ xuống `member`; auth v5 từ
  chối `admin_set_role`/dòng nhập có vai trò không thuộc danh sách.
- Không có tài khoản demo/backdoor: đăng ký công khai chỉ tạo `member` chờ
  duyệt; vai trò quản lý do admin hiện hữu gán phía máy chủ.

## Backend cũ/v4: frontend báo lỗi thế nào

- `system.health` thiếu action, categories < 6 hoặc villages < 12: màn lực
  lượng hiện cảnh báo ở mọi tab, nút nhập/giao học tập bị khóa, nhập hàng
  loạt bị chặn trước khi ghi (`APPS_SCRIPT_OUTDATED`).
- Action chưa có (`Hành động không được hỗ trợ` / `unknown_action`): lỗi nêu
  tên action + hướng dẫn triển khai auth v5, khẳng định chưa ghi dữ liệu.
- Response `ok:true` nhưng thiếu bản ghi/danh sách/báo cáo để đối chiếu:
  frontend coi là backend chưa đủ (`APPS_SCRIPT_OUTDATED`), không bịa user,
  không hiển thị số 0 như kết quả máy chủ.
- Nhập hàng loạt đứt giữa các lô: báo `BULK_PARTIAL` kèm phần đã xác nhận;
  kiểm tra danh sách trước khi nhập lại (dòng đã tạo bị bỏ qua do trùng
  username).

## Sheet, idempotency, privacy, rollback

- **Sheet**: patch chỉ thêm cột còn thiếu ở cuối, không đổi thứ tự/xóa cột
  cũ. Header lạ hoàn toàn thì từ chối ghi
  (`result_sheet_header_mismatch` / `mock_result_sheet_not_configured`)
  thay vì ghi bừa. Trước khi gắn: sao lưu spreadsheet + ghi lại version
  Apps Script đang chạy.
- **Idempotency**: `attemptId` bắt buộc hợp lệ, ràng buộc tài khoản/
  bankId/examCode/bộ đề + fingerprint đáp án; retry cùng đáp án trả
  `duplicate:true` không ghi thêm, khác đáp án/chéo tài khoản trả
  `attempt_id_conflict`; thiếu/sai định dạng trả `invalid_attempt_id`,
  chưa mở lượt trả `attempt_not_found`. Khóa không dùng tên kỳ. Nhập dân quân chống trùng theo username/điện
  thoại/email và hỗ trợ `admin_militia_import_preview` (dry-run).
- **Privacy**: sheet kết quả chứa đáp án/chi tiết bài làm và định danh người
  làm — chỉ chia sẻ cho đầu mối quản trị. Leaderboard chỉ trả tóm tắt
  (rank/tên/đơn vị/%/số lượt), không trả đáp án, `userId`, `username`,
  chức vụ hay số điện thoại. `myResults`/`results` bắt buộc token phiên và
  chỉ trả kết quả của chính tài khoản đăng nhập. Cấp đề chính thức/thi thử
  tính điểm không còn trả đáp án đúng về frontend; chỉ tự luyện
  (`mode=practice`) và kỳ có `revealAnswers` mới công bố đáp án theo chính
  sách.
- **LLTT/DQTV**: bank thi thử chứa tiền tố `mock_LLTT_` / `mock_DQTV_`;
  leaderboard lọc đúng `examCode`. Dòng cũ thiếu `examCode` chỉ tính khi
  `topic/target` khớp đối tượng và được đếm ở `legacyRowsIncluded` để đối
  chiếu, tránh trộn hai đối tượng.
- **Rollback**: deploy lại version Apps Script trước (giữ nguyên URL). Cột
  thêm ở cuối nên bản cũ vẫn đọc được; không xóa cột `attemptId`,
  `examCode`, `managementScopes`, `forceHistory`. Dữ liệu đã ghi trong lúc
  chạy bản mới phải đối chiếu thủ công trước khi nhập/nộp lại.

## Kiểm thử tối thiểu sau khi chủ sở hữu deploy

1. `system.health`: build auth v5, `categories:6`, `villages:12`, đủ action
   lực lượng/báo cáo, `roles` đủ 5 vai trò.
2. Đăng nhập thử từng vai trò thật (admin/political_officer/instructor/
   leader/member): menu Quản trị + section đúng thẩm quyền; member mở
   `#/quan-tri` bị từ chối.
3. Nhập thử 1 dòng dân quân, nhập lại chính dòng đó (phải bỏ qua trùng),
   mở báo cáo tổng hợp và giao học tập thử.
4. Nộp thử 1 bài Kiểm tra + 1 bài Thi thử LLTT, thử lại cùng lượt (không
   tạo dòng trùng), mở leaderboard LLTT và DQTV riêng.
5. Đối chiếu số dòng sheet trước/sau; chỉ khi khớp mới nhập/nộp dữ liệu thật.
