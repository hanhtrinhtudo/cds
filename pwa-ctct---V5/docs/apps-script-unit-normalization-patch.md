# Bản vá Apps Script: danh mục đơn vị chuẩn và đăng ký chờ phê duyệt

Áp dụng vào dự án Apps Script đang vận hành bởi đầu mối quản trị hệ thống. Không tự triển khai từ repo này. Sao lưu phiên bản Apps Script và bảng dữ liệu trước khi sửa; kiểm thử bằng tài khoản kiểm thử, không sửa hàng loạt dữ liệu thật khi chưa đối chiếu.

## Cảnh báo bảo mật bắt buộc

- Xóa hàm tạo tài khoản quản trị mặc định khỏi bản vận hành.
- Đổi mật khẩu ngay cho mọi tài khoản quản trị từng được tạo bằng thông tin mặc định; kiểm tra nhật ký đăng nhập và thu hồi phiên cũ nếu hệ thống hỗ trợ.
- Không ghi mật khẩu mặc định vào mã, tài liệu, bảng dữ liệu mẫu hoặc chat.
- Tài khoản quản trị đầu tiên do đầu mối sở hữu Apps Script/bảng dữ liệu cấp trực tiếp ở phía máy chủ, dùng mật khẩu tạm bàn giao qua kênh an toàn và yêu cầu đổi lần đầu khi chức năng đổi mật khẩu đã sẵn sàng.

## Danh mục đơn vị chuẩn

Chỉ chấp nhận bốn giá trị sau khi đăng ký hoặc admin sửa đơn vị:

1. `Phòng Tham mưu`
2. `Phòng Chính trị`
3. `Phòng HC-KT`
4. `Ban CHQS xã Yên Thế`

Mọi biến thể hoa/thường, dấu, gạch nối, viết tắt và lỗi gõ rõ ràng của ba phòng phải gom về tên chuẩn ở phía máy chủ. Giá trị không nhận diện được, gồm cách ghi tự do, không tạo đơn vị mới; dữ liệu cũ hiển thị ở nhóm `Chưa xác định đơn vị` để admin chọn lại.

## Hàm chuẩn hóa dùng trong Apps Script

```javascript
var CANONICAL_UNITS_ = [
  'Phòng Tham mưu',
  'Phòng Chính trị',
  'Phòng HC-KT',
  'Ban CHQS xã Yên Thế'
];

function foldUnitText_(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[–—_/.,;:()]+/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalUnitName_(value) {
  var folded = foldUnitText_(value);
  var compact = folded.replace(/\s+/g, '');
  if (['thammuu', 'phongthammuu', 'banthammuu'].indexOf(compact) >= 0 || folded === 'tham muu') {
    return 'Phòng Tham mưu';
  }
  if (['chinhtri', 'phongchinhtri', 'banchinhtri'].indexOf(compact) >= 0 || folded === 'chinh tri') {
    return 'Phòng Chính trị';
  }
  if (['hckt', 'phonghckt', 'banhckt', 'phonghaucan kythuat'.replace(/\s+/g, ''), 'haucan kythuat'.replace(/\s+/g, ''), 'phonghaucan'].indexOf(compact) >= 0) {
    return 'Phòng HC-KT';
  }
  if (['banchqsxayenthe', 'bchqsxayenthe', 'banchihuyquansuxayenthe', 'banchqsxa', 'bchqsxa'].indexOf(compact) >= 0) {
    return 'Ban CHQS xã Yên Thế';
  }
  return '';
}

function requireCanonicalUnit_(value) {
  var unit = canonicalUnitName_(value);
  if (CANONICAL_UNITS_.indexOf(unit) < 0) {
    throw new Error('Vui lòng chọn đơn vị trong danh sách chuẩn.');
  }
  return unit;
}
```

## Đăng ký: người học, chờ phê duyệt

Trong `insertUser`, chuẩn hóa đơn vị trước khi ghi. Tài khoản đăng ký công khai luôn là người học và chờ phê duyệt; không nhận vai trò/trạng thái từ trình duyệt. Mật khẩu đăng ký phải ít nhất 8 ký tự, gồm cả chữ và số; ngoại lệ mật khẩu tạm chung `123456` của tài khoản dân quân do quản trị viên tạo sẵn không áp dụng cho đăng ký công khai.

```javascript
function insertUser(input) {
  var name = String(input.name || '').trim();
  var username = String(input.username || '').trim();
  var unit = requireCanonicalUnit_(input.unit);
  var password = String(input.password || '');
  if (!name || !username || !password) throw new Error('Thiếu thông tin đăng ký.');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password) || password === '123456') {
    throw new Error('Mật khẩu phải ít nhất 8 ký tự, gồm cả chữ và số, và không được là 123456.');
  }
  // Giữ nguyên kiểm tra trùng tên đăng nhập, tạo salt và băm mật khẩu hiện có.
  // Khi appendRow, ghi unit đã chuẩn hóa, role = 'user', status = 'pending'.
  // Trả về role/status tương ứng để giao diện hiển thị chờ phê duyệt.
}
```

Tên vai trò người học phải thống nhất với dữ liệu hiện hành (`user` trong Apps Script cũ; frontend ánh xạ thành `member`). Không đổi tên vai trò hàng loạt nếu chưa kiểm tra đăng nhập, phê duyệt và phân quyền.

## Admin sửa đơn vị

Thêm action `admin_set_unit` vào bộ định tuyến `doPost`. Chỉ tài khoản quản trị đã đăng nhập mới được gọi; kiểm tra token, vai trò, tài khoản đích và ghi nhật ký. Nếu chính trị viên được phép sửa, máy chủ phải giới hạn đúng phạm vi đơn vị và chỉ đối với người học.

```javascript
if (action === 'admin_set_unit') {
  var admin = getUserByToken(body.token);
  if (!admin || admin.role !== 'admin') {
    return j({ ok: false, error: 'Không có quyền sửa đơn vị tài khoản.' });
  }
  var target = findUserByIdOrUsername_(body.id); // dùng hàm tra cứu hiện có, không tin dữ liệu trình duyệt
  if (!target) return j({ ok: false, error: 'Không tìm thấy tài khoản.' });
  var unit = requireCanonicalUnit_(body.unit);
  updateUserRow(target.rowIndex, { unit: unit });
  auditLog({
    user: admin,
    event: 'admin_set_unit',
    detail: { username: target.username, unit: unit },
    ip: ip,
    ua: ua
  });
  var updated = findUserByIdOrUsername_(body.id);
  return j({ ok: true, user: publicUser_(updated) });
}
```

`findUserByIdOrUsername_` và `publicUser_` là tên minh họa cho hàm tương đương trong dự án thật; không trả mật khẩu, salt, hash hoặc token của tài khoản đích.

## Dữ liệu cũ

1. Xuất bản sao bảng tài khoản trước khi sửa.
2. Chạy chuẩn hóa trên bản sao và đối chiếu số lượng theo bốn đơn vị chuẩn + chưa xác định.
3. Chỉ cập nhật cột đơn vị cho các biến thể nhận diện chắc chắn; giữ nguyên họ tên, vai trò, trạng thái và mật khẩu đã băm.
4. Tài khoản chưa xác định để admin chọn đơn vị trong giao diện; không tự đoán.
5. Sau cập nhật, kiểm tra đăng nhập người học, phê duyệt, lọc/thống kê đơn vị và nhật ký quản trị.
