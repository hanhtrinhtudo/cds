# Apps Script: file nào gắn vào project nào

Repo này **không tự deploy Apps Script** và không chứa source đang chạy của
project Kiểm tra / Thi thử. Chủ sở hữu từng project phải export source hiện
tại, đối chiếu, dán patch, kiểm thử bằng dữ liệu thử rồi tự triển khai
**phiên bản mới giữ nguyên URL** (Deploy > Manage deployments > Edit >
New version). Không tạo deployment URL mới trừ khi cập nhật lại biến môi
trường frontend tương ứng.

| File trong repo | Project đích | Biến frontend | Trạng thái source |
| --- | --- | --- | --- |
| `CDS_PHASE02_TEST_APPS_SCRIPT.gs` | TEST cách ly `V6_PRO_SHEET_API_REBUILT_STAGING` (Deploy Preview) | `VITE_LEGACY_AUTH_API_URL` (ghim TEST) | Bản đầy đủ trong repo; file bài giảng ghim thư mục `CDS_BAI_GIANG_TEST` theo ID — xem `docs/wp03-lesson-files.md` |
| `PTKV3_APPS_SCRIPT_VAN_HANH_THAT.gs` | Auth/quản lý lực lượng (bản thay thế hoàn chỉnh auth v5) | `VITE_LEGACY_AUTH_API_URL` | Bản đầy đủ trong repo; vẫn phải sao lưu source + sheet đang chạy trước khi thay |
| `KIEM_TRA_OFFICIAL_SUBMIT_PATCH.gs` | Kiểm tra chính thức (patch, không thay toàn bộ) | `VITE_EXAM_API_URL` | **Thiếu source gốc** — cần export từ project đang chạy để gắn route + kiểm tra bank còn mở |
| `THI_THU_LEADERBOARD_LLTT_PATCH.gs` | Thi thử DQTV/LLTT (patch submitResult/myResults/leaderboard) | `VITE_MOCK_EXAM_API_URL` / `VITE_TRY_EXAM_API_URL`, folder `VITE_BANK_DQTV` / `VITE_BANK_LLTT` | **Thiếu source gốc** — cần export để đối chiếu tên sheet/cột kết quả thật |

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
- **Idempotency**: submit chính thức và thi thử dùng `attemptId` ổn định qua
  thử lại; trùng attemptId cùng bank/người trả `duplicate:true`, khác
  bank/người trả `attempt_id_conflict`. Thiếu attemptId vẫn ghi nhưng trả
  `idempotent:false`. Nhập dân quân chống trùng theo username/điện
  thoại/email và hỗ trợ `admin_militia_import_preview` (dry-run).
- **Privacy**: sheet kết quả chứa đáp án/chi tiết bài làm và định danh người
  làm — chỉ chia sẻ cho đầu mối quản trị. Leaderboard/myResults chỉ trả
  tóm tắt (rank/tên/đơn vị/%/số lượt), không trả đáp án, `userId`,
  `username`, chức vụ hay số điện thoại. API Thi thử không có token nên
  `myResults` theo họ tên+đơn vị là định danh yếu; không mở thêm trường
  nhạy cảm qua action này.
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
