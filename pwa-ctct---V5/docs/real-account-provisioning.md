# Cấp tài khoản thật: người học và chính trị viên/quản trị viên

## Nguyên tắc

- Không tạo cửa sau quản trị, không ghi mật khẩu vào mã, tài liệu hoặc chat.
- Đăng ký công khai chỉ tạo tài khoản người học ở trạng thái chờ phê duyệt.
- Chỉ quản trị viên hiện hữu mới tạo tài khoản có vai trò hoặc gán/nâng vai trò.
- Chính trị viên chỉ phê duyệt, tạm khóa hoặc mở khóa người học cùng đơn vị ở backend Express/Supabase; Apps Script phải kiểm tra cùng quy tắc ở phía máy chủ.
- Tài khoản do quản trị tạo dùng mật khẩu tạm và phải đổi mật khẩu lần đầu. Riêng tài khoản dân quân do quản trị viên Ban CHQS tạo sẵn hàng loạt/cá nhân hoặc đặt lại mật khẩu tạm được dùng mật khẩu tạm chung `123456`; ngoại lệ này không áp dụng cho đăng ký công khai, tài khoản ngoài lực lượng dân quân hoặc mật khẩu cá nhân tự đổi. Tài khoản tự đăng ký dùng mật khẩu cá nhân mạnh do người dùng tự nhập.

## Hai đường xác thực hiện có

### Apps Script (chế độ đang cấu hình trong `.env.example`)

Frontend gọi các action `register`, `login`, `me`, `admin_list_users`, `admin_set_status`, `admin_set_role`, `admin_set_unit`, `admin_list_audit`. Đơn vị đăng ký chỉ chọn trong danh mục chuẩn: Phòng Tham mưu, Phòng Chính trị, Phòng HC-KT, Ban CHQS xã Yên Thế. Xem `apps-script-unit-normalization-patch.md` để chuẩn hóa phía máy chủ, đặt đăng ký ở trạng thái chờ phê duyệt và xóa hàm tạo quản trị mặc định khỏi bản vận hành. Tài khoản lưu ở hệ thống Apps Script/bảng dữ liệu do đầu mối quản trị hệ thống xác thực quản lý; mã frontend không chứa dữ liệu tài khoản thật.

Quy trình:

1. Người học tự đăng ký họ tên, tên đăng nhập, đơn vị, mật khẩu cá nhân.
2. Tài khoản chính trị viên tương lai cũng đăng ký như người học; không tự chọn vai trò.
3. Quản trị viên hiện hữu đăng nhập, mở Quản lý tài khoản, phê duyệt từng tài khoản.
4. Quản trị viên gán vai trò Chính trị viên cho tài khoản tương ứng; vai trò Quản trị viên chỉ cấp khi thật cần quản trị hệ thống.
5. Đăng xuất, đăng nhập lần lượt hai tài khoản; kiểm tra menu, chặn `#/quan-tri` với người học, theo dõi toàn đơn vị với chính trị viên, rồi đăng xuất.

Nếu chưa có quản trị viên nào, đầu mối sở hữu Apps Script/bảng dữ liệu phải cấp quyền cho tài khoản đầu tiên trực tiếp ở phía máy chủ. Frontend không thể tự bootstrap an toàn.

Tạo tài khoản dân quân hàng loạt, sửa hồ sơ dân quân, đặt lại mật khẩu và đổi mật khẩu lần đầu: frontend ở chế độ Apps Script đã gọi các action `admin_bulk_create_militia`, `admin_set_militia_profile`, `admin_reset_password`, `change_password`, `admin_list_villages`, `admin_rename_village`, `admin_list_militia`. Đầu mối Apps Script phải bổ sung các action này ở phía máy chủ theo `apps-script-militia-force-patch.md` (kiểm tra token, vai trò, phạm vi Ban CHQS, băm mật khẩu, nhật ký không chứa mật khẩu) trước khi dùng với dữ liệu thật. Báo cáo tổng hợp dân quân và giao học tập theo thôn/đối tượng ở chế độ Apps Script chưa nối phía frontend.

### Express/Supabase

Backend lưu người dùng trong bảng `users` với `full_name`, `email`, `phone`, `password_hash`, `unit_id`, `role`, `account_status`, `must_change_password`. Vai trò chuẩn: `member`, `instructor`, `political_officer`, `admin`. Lãnh đạo/chỉ huy chưa là vai trò chuẩn ở máy chủ.

- `POST /api/auth/register`: tạo `member` + `pending`.
- `POST /api/users`: chỉ `admin`, tạo tài khoản theo vai trò, mật khẩu tạm, `must_change_password=true`.
- `POST /api/users/:id/approve|reject|suspend|reactivate`: `admin`, hoặc `political_officer` đối với `member` cùng đơn vị.
- `POST /api/users/:id/change-role`, `change-unit` và `reset-password`: chỉ `admin`; đơn vị phải thuộc danh mục chuẩn.
- `POST /api/auth/change-password`: người dùng tự đổi mật khẩu sau khi nhập mật khẩu hiện tại; cập nhật `password_changed_at`, tắt cờ bắt buộc đổi.
- Đăng nhập bằng username, email hoặc số điện thoại.

## Thông tin cần chuẩn bị

Cho mỗi tài khoản: họ tên, tên đăng nhập hoặc email đăng nhập, đơn vị/phạm vi quản lý, vai trò đích, số điện thoại nếu hệ thống yêu cầu. Mật khẩu chỉ nhập qua thẻ nhập an toàn hoặc trực tiếp trên trang đăng ký/đổi mật khẩu; không gửi trong chat.

## Nghiệm thu

1. Người học đăng nhập được sau phê duyệt, chỉ thấy dữ liệu cá nhân và bị chặn khu quản trị.
2. Chính trị viên thấy theo dõi toàn đơn vị trong phạm vi được giao, phê duyệt người học cùng đơn vị, không đổi vai trò hệ thống.
3. Quản trị viên tạo/gán vai trò, đặt lại mật khẩu tạm và xem nhật ký.
4. Đổi mật khẩu lần đầu, đăng xuất, đăng nhập lại bằng mật khẩu mới.
5. Kiểm tra API/RLS/Apps Script không cho người học đọc danh sách toàn đơn vị, kết quả người khác, nhật ký hoặc đáp án kiểm tra chính thức.

## Tài khoản dân quân Ban CHQS xã Yên Thế

Quản lý dân quân là phạm vi riêng (scope) của Ban CHQS xã Yên Thế: chỉ admin/chính trị viên thuộc Ban CHQS xã Yên Thế hoặc tài khoản được cấp `management_scopes` chứa `militia_yen_the`/`ban_chqs_yen_the` mới xem, tạo, sửa, đặt lại mật khẩu, tạm khóa/mở khóa tài khoản dân quân. Admin hệ thống thuộc 3 phòng không tự có quyền này; danh sách tài khoản trả cho họ bị che chi tiết dân quân (thôn, đối tượng, điện thoại, ghi chú...). Cấp scope qua `POST /api/users/:id/management-scopes` (chỉ admin hệ thống, có nhật ký) hoặc trực tiếp ở phía máy chủ Apps Script/bảng dữ liệu.

- Danh mục 12 thôn/bản mã `YT01`..`YT12`: YT01 Thôn Đề Nắm, YT02 Thôn Hoàng Hoa Thám, YT03 Thôn Phồn Xương, YT04 Thôn Tân Hiệp, YT05 Bản Đồng Thép, YT06 Thôn Tam Hiệp, YT07 Thôn Đồng Nhân, YT08 Thôn Đồng Lạc, YT09 Thôn Dầm Chúc, YT10 Thôn Tân Sỏi, YT11 Thôn Yên Cư, YT12 Thôn Đồng Tâm.
- Đối tượng: `first_year`, `mobile`, `on_site`, `specialist`. Trạng thái lực lượng: `active`, `temporarily_absent`, `left_force`.
- Nhập hàng loạt (`POST /api/militia/users/bulk` hoặc action `admin_bulk_create_militia`): máy chủ kiểm tra trùng username/email/điện thoại, thôn/đối tượng theo danh mục; tạo tài khoản người học đang hoạt động, bắt buộc đổi mật khẩu lần đầu. Giao diện mặc định mật khẩu tạm chung `123456`, đồng thời vẫn cho phép sinh riêng hoặc đặt mật khẩu mạnh chung. Mật khẩu tạm chỉ xuất hiện trong phần bàn giao của lần tạo/đặt lại; không ghi vào nhật ký, không lưu dạng rõ. Người dùng tự đổi phải chọn mật khẩu ít nhất 8 ký tự gồm chữ và số, không giữ nguyên `123456`.
- Dân quân có thể chưa có email; đăng nhập bằng username hoặc số điện thoại. Không bịa email.
- Chuyển thôn/đối tượng/trạng thái ghi lịch sử biến động (`force_history` + bảng `militia_force_history`).
- Trước khi dùng đường Express/Supabase phải chạy phần migration quản lý dân quân ở cuối `schema.sql` trên DB đích (sao lưu trước); repo không tự triển khai migration. Chi tiết Apps Script: `apps-script-militia-force-patch.md`.


## Bổ sung 2 nhóm thường trực

- `standing_militia`: Dân quân thường trực; ghi thôn/bản cư trú nếu danh sách có, thiếu thôn chỉ cảnh báo.
- `ban_chqs_standing`: Lực lượng thường trực Ban CHQS xã Yên Thế; quản lý theo chức vụ/vai trò, không ép thôn/bản và không tính vào ma trận thôn.
- Không ghi chung “thường trực” vì mơ hồ giữa hai nhóm. Tên đăng nhập là họ tên không dấu viết liền; mật khẩu tạm 123456, bắt buộc đổi lần đầu. Chỉ admin hệ thống tạo hàng loạt tài khoản có vai trò quản lý.


## Tiểu đội dân quân thường trực dự kiến năm 2027

- Nhóm `standing_militia` hiển thị trạng thái “Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách” khi quân số bằng 0; không tạo người/tài khoản giả và không tính vào tổng quân số hiện tại.
- Khung biên chế chờ bổ sung gồm tiểu đội trưởng, tiểu đội phó và chiến sĩ; các vị trí để trống đến khi có danh sách thật.
- Mẫu nhập sẵn có họ tên, thôn/bản, chức vụ, năm sinh, số điện thoại; tên đăng nhập để trống sẽ tự sinh từ họ tên không dấu, mật khẩu tạm 123456 và bắt buộc đổi lần đầu.
