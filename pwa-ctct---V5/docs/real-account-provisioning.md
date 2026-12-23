# Cấp tài khoản thật: người học và chính trị viên/quản trị viên

## Nguyên tắc

- Không tạo cửa sau quản trị, không ghi mật khẩu vào mã, tài liệu hoặc chat.
- Đăng ký công khai chỉ tạo tài khoản người học ở trạng thái chờ phê duyệt.
- Chỉ quản trị viên hiện hữu mới tạo tài khoản có vai trò hoặc gán/nâng vai trò.
- Chính trị viên chỉ phê duyệt, tạm khóa hoặc mở khóa người học cùng đơn vị ở backend Express/Supabase; Apps Script phải kiểm tra cùng quy tắc ở phía máy chủ.
- Tài khoản do quản trị tạo dùng mật khẩu tạm và phải đổi mật khẩu lần đầu. Tài khoản tự đăng ký dùng mật khẩu cá nhân do người dùng tự nhập.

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

Chưa nối trong Apps Script: tạo tài khoản trực tiếp bởi quản trị, đặt lại mật khẩu, đổi mật khẩu lần đầu. Frontend hiện chặn các lời gọi này ở chế độ Apps Script để tránh đi nhầm sang backend khác. Đầu mối Apps Script cần bổ sung action có kiểm tra token, vai trò, phạm vi đơn vị, băm mật khẩu và nhật ký trước khi mở các chức năng đó.

### Express/Supabase

Backend lưu người dùng trong bảng `users` với `full_name`, `email`, `phone`, `password_hash`, `unit_id`, `role`, `account_status`, `must_change_password`. Vai trò chuẩn: `member`, `instructor`, `political_officer`, `admin`. Lãnh đạo/chỉ huy chưa là vai trò chuẩn ở máy chủ.

- `POST /api/auth/register`: tạo `member` + `pending`.
- `POST /api/users`: chỉ `admin`, tạo tài khoản theo vai trò, mật khẩu tạm, `must_change_password=true`.
- `POST /api/users/:id/approve|reject|suspend|reactivate`: `admin`, hoặc `political_officer` đối với `member` cùng đơn vị.
- `POST /api/users/:id/change-role`, `change-unit` và `reset-password`: chỉ `admin`; đơn vị phải thuộc danh mục chuẩn.
- `POST /api/auth/change-password`: người dùng tự đổi mật khẩu sau khi nhập mật khẩu hiện tại.

## Thông tin cần chuẩn bị

Cho mỗi tài khoản: họ tên, tên đăng nhập hoặc email đăng nhập, đơn vị/phạm vi quản lý, vai trò đích, số điện thoại nếu hệ thống yêu cầu. Mật khẩu chỉ nhập qua thẻ nhập an toàn hoặc trực tiếp trên trang đăng ký/đổi mật khẩu; không gửi trong chat.

## Nghiệm thu

1. Người học đăng nhập được sau phê duyệt, chỉ thấy dữ liệu cá nhân và bị chặn khu quản trị.
2. Chính trị viên thấy theo dõi toàn đơn vị trong phạm vi được giao, phê duyệt người học cùng đơn vị, không đổi vai trò hệ thống.
3. Quản trị viên tạo/gán vai trò, đặt lại mật khẩu tạm và xem nhật ký.
4. Đổi mật khẩu lần đầu, đăng xuất, đăng nhập lại bằng mật khẩu mới.
5. Kiểm tra API/RLS/Apps Script không cho người học đọc danh sách toàn đơn vị, kết quả người khác, nhật ký hoặc đáp án kiểm tra chính thức.
