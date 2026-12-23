# Bản vá Apps Script: quản lý dân quân Ban CHQS xã Yên Thế

Áp dụng vào dự án Apps Script/bảng dữ liệu đang vận hành bởi đầu mối quản trị
hệ thống xác thực. **Không tự triển khai từ repo này.** Sao lưu phiên bản Apps
Script và bảng dữ liệu trước khi sửa; kiểm thử bằng tài khoản kiểm thử, không
nhập dữ liệu dân quân thật khi chưa đối chiếu danh sách quân số.

Tài liệu này khớp với backend Express/Supabase trong repo (`server.ts`,
`schema.sql`, `src/utils/militiaCatalog.ts`) để hai đường xác thực có cùng quy
tắc. Frontend ở chế độ Apps Script đã gọi các action: `system.health`,
`admin_list_villages`, `admin_rename_village`, `admin_list_militia`,
`admin_bulk_create_militia`, `admin_set_militia_profile`,
`admin_reset_password`, `change_password`, `admin_militia_report`,
`admin_assign_militia`. Backend cũ/v4 thiếu action nào thì frontend báo
`APPS_SCRIPT_OUTDATED` nêu tên action, khóa nhập/giao học tập và không ghi
dữ liệu; xem `docs/apps-script/README.md`.

Vai trò chuẩn: `admin | political_officer | instructor | leader | member`.
Sheet cũ lưu chính trị viên là `chi-huy` vẫn đọc là `political_officer`;
`leader` chỉ từ token tường minh (`leader`/`commander`/`lãnh đạo`/
`chỉ huy trưởng`), không suy diễn từ `chi-huy`.

## Nguyên tắc phạm vi (scope) — bắt buộc kiểm tra ở máy chủ

Quản lý dân quân là phạm vi riêng của Ban CHQS xã Yên Thế:

- Được quản lý dân quân: tài khoản `admin`, `political_officer` hoặc
  `leader` thuộc đơn vị `Ban CHQS xã Yên Thế`, **hoặc** tài
  khoản admin/chính trị viên được cấp cột `managementScopes` chứa
  `militia_yen_the` hoặc `ban_chqs_yen_the`.
- Admin, chính trị viên, giảng viên thuộc 3 phòng (Phòng Tham mưu, Phòng
  Chính trị, Phòng HC-KT) **không tự có** quyền xem chi tiết dân quân dù là
  admin hệ thống. `admin_list_users` phải che chi tiết dân quân với họ (mục
  "Che chi tiết" dưới đây); `admin_list_militia` và mọi action sửa dân quân
  phải từ chối nếu không có scope.
- Người học không gọi được bất kỳ action quản trị nào.
- Mọi kiểm tra dựa trên token đăng nhập và dữ liệu tài khoản ở máy chủ,
  không tin vai trò/đơn vị/scope do trình duyệt gửi lên.
- Tài khoản đang chờ phê duyệt/bị khóa/chưa đổi mật khẩu lần đầu không thực
  hiện được action quản trị.

Hàm kiểm tra dùng chung (đặt tên theo hàm hiện có trong dự án thật):

```javascript
var MILITIA_SCOPES_ = ['militia_yen_the', 'ban_chqs_yen_the'];

function parseScopes_(value) {
  if (Array.isArray(value)) return value.map(String);
  var text = String(value || '').trim();
  if (!text) return [];
  try {
    var parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch (e) { /* chuỗi phân tách bằng dấu phẩy/chấm phẩy */ }
  return text.split(/[,;|]/).map(function (item) { return item.trim(); }).filter(Boolean);
}

function canManageMilitiaForce_(actor) {
  if (!actor) return false;
  if (String(actor.status || actor.accountStatus || '') !== 'active') return false;
  if (actor.mustChangePassword === true || String(actor.mustChangePassword) === 'true') return false;
  var role = String(actor.role || '').toLowerCase();
  if (['admin', 'political_officer', 'leader'].indexOf(normalizeRole_(role)) < 0) return false; // normalizeRole_ map 'chi-huy' cũ -> political_officer
  var scopes = parseScopes_(actor.managementScopes);
  for (var i = 0; i < MILITIA_SCOPES_.length; i++) {
    if (scopes.indexOf(MILITIA_SCOPES_[i]) >= 0) return true;
  }
  return canonicalUnitName_(actor.unit || actor.organizationName || actor.unitId) === 'Ban CHQS xã Yên Thế';
}

function requireMilitiaScope_(token) {
  var actor = getUserByToken(token); // hàm tra token hiện có
  if (!canManageMilitiaForce_(actor)) {
    throw new Error('Chỉ admin/chính trị viên Ban CHQS xã Yên Thế hoặc tài khoản được cấp phạm vi quản lý dân quân mới thực hiện được thao tác này.');
  }
  return actor;
}
```

`canonicalUnitName_` lấy từ `apps-script-unit-normalization-patch.md`.

## Danh mục thôn/bản: đủ 12 tên thật

12 mã ổn định `YT01`..`YT12` với đủ 12 tên thật do Ban CHQS xã Yên Thế xác
nhận ngày 23/12/2026; **YT12 là Thôn Đồng Tâm**, `isPlaceholderName = false`.
Action `admin_rename_village` chỉ dùng khi danh mục hành chính thay đổi sau
này (mã không đổi, hồ sơ dân quân không phải sửa).

| Mã | Tên thôn/bản | Trạng thái tên |
| --- | --- | --- |
| YT01 | Thôn Đề Nắm | Tên thật |
| YT02 | Thôn Hoàng Hoa Thám | Tên thật |
| YT03 | Thôn Phồn Xương | Tên thật |
| YT04 | Thôn Tân Hiệp | Tên thật |
| YT05 | Bản Đồng Thép | Tên thật |
| YT06 | Thôn Tam Hiệp | Tên thật |
| YT07 | Thôn Đồng Nhân | Tên thật |
| YT08 | Thôn Đồng Lạc | Tên thật |
| YT09 | Thôn Dầm Chúc | Tên thật |
| YT10 | Thôn Tân Sỏi | Tên thật |
| YT11 | Thôn Yên Cư | Tên thật |
| YT12 | Thôn Đồng Tâm | Tên thật |

Tạo sheet `VillageCatalog` với các cột: `id`, `code`, `name`, `aliases`
(JSON hoặc phân tách `;`), `sortOrder`, `isPlaceholderName`, `updatedAt`.
Nạp 12 dòng trên; `aliases` gồm cách ghi tắt để nhập liệu khớp được, ví dụ
YT01: `Thôn 01;Bản 01;Thôn/bản 1;1;Đề Nắm`; YT12:
`Thôn 12;Bản 12;Thôn/bản 12;12;Đồng Tâm`. Việc nạp lại danh mục phải thay
tên chờ cũ của YT12 bằng Thôn Đồng Tâm và đặt `isPlaceholderName = false`,
nhưng không ghi đè tên thật đã được quản trị viên sửa sau đó.

Đối tượng dân quân (6 nhóm, lưu mã): `first_year` (chiến sĩ dân quân năm thứ
nhất), `mobile` (dân quân cơ động), `on_site` (dân quân tại chỗ),
`specialist` (dân quân binh chủng). Trạng thái lực lượng (3 trạng thái, lưu
mã): `active` (đang phục vụ), `temporarily_absent` (tạm vắng), `left_force`
(đã ra khỏi lực lượng). Máy chủ chuẩn hóa cách ghi tiếng Việt có/không dấu về
mã; giá trị không thuộc danh mục phải báo lỗi theo dòng, không tự đoán.

## Cột bổ sung vào bảng tài khoản (Users)

Giữ nguyên các cột hiện có (họ tên, tên đăng nhập, đơn vị, vai trò, trạng
thái, salt/hash mật khẩu...). Thêm các cột sau, để trống với tài khoản không
thuộc lực lượng dân quân:

| Cột | Kiểu/ghi chú |
| --- | --- |
| `username` | Tên đăng nhập chữ thường, duy nhất; đăng nhập bằng username/email/điện thoại |
| `email` | Có thể trống với dân quân; nếu có phải duy nhất |
| `phone` | Chuẩn hóa `+84` → `0`, bỏ dấu cách/gạch; duy nhất khi có |
| `birthYear` | Năm sinh (1900..năm hiện tại), có thể trống |
| `villageId` | Mã `YT01`..`YT12` thuộc `VillageCatalog` |
| `villageName` | Tên thôn/bản tại thời điểm ghi (đồng bộ khi đổi tên danh mục không bắt buộc) |
| `militiaCategory` | `first_year` / `mobile` / `on_site` / `specialist` |
| `forceStatus` | `active` / `temporarily_absent` / `left_force` |
| `position` | Chức vụ/biên chế, văn bản tự do |
| `joinedForceAt` | Ngày vào lực lượng `YYYY-MM-DD`, có thể trống |
| `note` | Ghi chú hồ sơ; chỉ Ban CHQS scope và bản thân xem được |
| `mustChangePassword` | `true` khi admin cấp/đặt lại mật khẩu tạm |
| `passwordChangedAt` | Thời điểm đặt/đổi mật khẩu gần nhất (ISO) |
| `managementScopes` | JSON mảng, ví dụ `["militia_yen_the"]`; chỉ admin hệ thống cấp |
| `forceHistory` | JSON mảng lịch sử biến động (xem dưới) |

Sheet `MilitiaForceHistory` (lịch sử chi tiết, song song `forceHistory`):
`id`, `userId`, `changedBy`, `fromVillageId`, `toVillageId`, `fromCategory`,
`toCategory`, `fromStatus`, `toStatus`, `note`, `changedAt`. Mỗi lần chuyển
thôn/đối tượng/trạng thái ghi một dòng và thêm một phần tử vào `forceHistory`
của tài khoản: `{changedAt, changedBy, fromVillageId, toVillageId,
fromCategory, toCategory, fromStatus, toStatus, note}`.

Sheet giao học tập (nếu đã có) bổ sung cột: `assignedVillageId`,
`assignedMilitiaCategory`, `assignmentScope`
(`all`/`village`/`category`/`village_category`/`users`). Chuyên đề/kỳ thi bổ
sung: `assignedVillageIds`, `assignedMilitiaCategories`, `assignmentScope`
(JSON mảng với hai cột đầu).

## Mật khẩu: băm, bàn giao một lần, bắt buộc đổi

- Chỉ lưu hash kèm salt bằng hàm băm hiện có của dự án; không lưu mật khẩu rõ
  ở bất kỳ sheet, nhật ký hay tài liệu nào. Nếu dự án đang dùng băm yếu
  (ví dụ SHA-256 một vòng), ghi nhận để nâng cấp ở đợt bảo trì riêng; bản vá
  này không tự đổi thuật toán vì sẽ làm mất đăng nhập của tài khoản cũ.
- Mật khẩu tạm dân quân: giao diện mặc định dùng mật khẩu tạm chung
  `123456` cho tài khoản do quản trị viên Ban CHQS tạo sẵn hàng loạt/cá nhân
  và khi đặt lại mật khẩu tạm cho dân quân. Máy chủ chỉ chấp nhận ngoại lệ
  `123456` trong các luồng đó, sau khi kiểm tra token, vai trò và phạm vi
  Ban CHQS; vẫn chấp nhận mật khẩu mạnh riêng/chung (tối thiểu 8 ký tự, gồm
  chữ và số) hoặc máy chủ sinh riêng từng người. Mật khẩu yếu khác bị từ
  chối. Không suy ra mật khẩu mạnh từ họ tên/năm sinh/điện thoại.
- Ngoại lệ `123456` không áp dụng cho `register`, tài khoản không thuộc lực
  lượng dân quân, tạo tài khoản quản trị/chính trị viên, hoặc `change_password`.
  Đăng ký công khai và mật khẩu cá nhân tự đổi phải tối thiểu 8 ký tự, gồm
  cả chữ và số, và không được là `123456`.
- Mật khẩu tạm chỉ xuất hiện **một lần** trong response tạo/đặt lại (trường
  `handover`) hoặc trong file bàn giao do giao diện xuất ngay lúc tạo. Không
  trả lại ở `admin_list_militia`, không ghi vào audit log.
- Tài khoản do admin tạo/đặt lại: `mustChangePassword = true`,
  `passwordChangedAt` = thời điểm cấp. Đăng nhập lần đầu phải đổi mật khẩu
  (`change_password`) mới dùng được chức năng khác.

## Các action

Mọi action nhận `token` đăng nhập trong body như các action hiện có và trả
JSON `{ok: true, ...}` hoặc `{ok: false, error: "..."}`. Không action nào trả
salt/hash/token của tài khoản đích.

### `admin_list_villages`

- Quyền: người dùng đang hoạt động (tên thôn không phải chi tiết dân quân).
- Trả `{ok: true, villages: [{id, code, name, aliases, sortOrder,
  isPlaceholderName}]}` đủ 12 mã; mã thiếu trong sheet thì bổ sung theo bảng
  trên. Dòng YT12 cũ còn tên chờ phải được trả về là Thôn Đồng Tâm với
  `isPlaceholderName = false`.

### `admin_rename_village`

- Quyền: Ban CHQS scope (`requireMilitiaScope_`).
- Body: `{id|villageId|code, name}`. Mã chỉ nhận `YT01`..`YT12`; tên không
  trống, tối đa 120 ký tự. Cập nhật `name`, đặt `isPlaceholderName = false`,
  `updatedAt`; ghi audit `admin_rename_village` với mã, tên cũ, tên mới.
- Trả `{ok: true, village: {...}}`.

### `admin_list_militia`

- Quyền: Ban CHQS scope. Admin/chính trị viên/giảng viên 3 phòng không có
  scope bị từ chối.
- Trả `{ok: true, users: [...]}` chỉ gồm tài khoản có hồ sơ dân quân
  (`villageId`/`militiaCategory`) thuộc Ban CHQS xã Yên Thế, gồm các trường
  hồ sơ ở bảng cột trên, **không** gồm mật khẩu/hash/salt.

### `admin_bulk_create_militia`

- Quyền: Ban CHQS scope.
- Body: `{users: [{fullName, username, phone, email?, birthYear, villageId,
  village, militiaCategory, forceStatus, position, joinedForceAt, note,
  temporaryPassword}]}` và/hoặc `temporaryPassword` chung ở cấp ngoài.
  Tối đa 300 dòng/lần.
- Kiểm tra ở máy chủ từng dòng (không tin kết quả xem trước của trình duyệt):
  họ tên bắt buộc; username đúng định dạng `^[a-z0-9][a-z0-9._-]{2,}$`
  (thiếu thì sinh từ họ tên + năm sinh rồi vẫn kiểm tra trùng); điện thoại
  đúng định dạng sau chuẩn hóa; email đúng định dạng nếu có; thôn/bản khớp
  danh mục 12 mã; đối tượng thuộc 6 nhóm; trạng thái thuộc 3 trạng thái;
  **trùng username/email/điện thoại** với tài khoản hiện có hoặc trong cùng
  đợt đều là lỗi của dòng đó.
- Dòng hợp lệ tạo tài khoản: vai trò người học (`user`/`member` theo dữ liệu
  hiện hành), đơn vị `Ban CHQS xã Yên Thế`, trạng thái tài khoản `active`,
  `mustChangePassword = true`, `passwordChangedAt` = thời điểm tạo, ghi lịch
  sử khởi tạo vào `forceHistory` + `MilitiaForceHistory`. Điều này áp dụng cả
  khi `temporaryPassword` của từng dòng hoặc mật khẩu chung cấp ngoài là
  `123456`.
- Dòng lỗi không chặn các dòng hợp lệ. Trả:
  `{ok: true, createdCount, failedCount, created: [hồ sơ đã tạo],
  handover: [{id, fullName, username, phone, villageId, village,
  militiaCategory, temporaryPassword}], failed: [{rowNumber, username,
  error}]}`. `handover` là nơi duy nhất mật khẩu tạm xuất hiện, đúng một lần.
- Audit một dòng cho cả đợt: số tạo thành công/thất bại và danh sách username
  đã tạo; **không** chứa mật khẩu.

### Tạo một tài khoản dân quân

- Nếu đầu mối Apps Script bổ sung action tạo cá nhân tương đương
  `POST /api/users`, chỉ tài khoản đích là người học có hồ sơ dân quân
  (thôn/bản + đối tượng chuẩn) và người thao tác có phạm vi Ban CHQS mới
  được dùng mật khẩu tạm chung `123456`; luôn đặt
  `mustChangePassword = true`. Tạo tài khoản không có hồ sơ dân quân hoặc có
  vai trò quản trị/chính trị viên phải dùng mật khẩu tạm mạnh.

### `admin_set_militia_profile`

- Quyền: Ban CHQS scope; tài khoản đích phải thuộc lực lượng dân quân
  Ban CHQS xã Yên Thế.
- Body: `{id|userId, villageId?, village?, militiaCategory?, forceStatus?,
  position?, joinedForceAt?, note?, fullName?, phone?, email?, birthYear?,
  username?, historyNote?}` (frontend gửi cả `profile` lồng nhau; máy chủ đọc
  trường ở cấp ngoài hoặc trong `profile`).
- Chuẩn hóa thôn/đối tượng/trạng thái theo danh mục; kiểm tra trùng
  username/email/điện thoại khi sửa các trường đó. Chuyển thôn/đối tượng/
  trạng thái phải ghi lịch sử (`forceHistory` + `MilitiaForceHistory`) kèm
  người sửa và `historyNote` nếu có.
- Audit `admin_set_militia_profile`: username đích, danh sách trường đã sửa,
  thôn/đối tượng/trạng thái cũ → mới; không ghi số điện thoại/ghi chú vào
  audit. Trả `{ok: true, user: {...}}`.

### `admin_reset_password`

- Quyền: tài khoản đích là dân quân → Ban CHQS scope (admin/chính trị viên
  Ban CHQS hoặc được cấp scope); admin 3 phòng không đặt lại được mật khẩu
  dân quân. Tài khoản đích không thuộc dân quân → chỉ admin hệ thống như
  trước.
- Body: `{id|userId, temporaryPassword}`; thiếu mật khẩu tạm thì máy chủ sinh
  ngẫu nhiên và trả `handover: {id, fullName, username, temporaryPassword}`
  đúng một lần. Nếu tài khoản đích là dân quân và người thao tác có phạm vi
  Ban CHQS, `temporaryPassword = 123456` được chấp nhận như mật khẩu tạm
  chung; tài khoản đích không thuộc dân quân vẫn phải dùng mật khẩu mạnh.
  Luôn đặt `mustChangePassword = true`, cập nhật `passwordChangedAt`, băm lại
  mật khẩu. Audit không chứa mật khẩu.
- Trả `{ok: true, message, user: {...}}` (+ `handover` khi máy chủ sinh).

### `admin_set_status` (mở rộng quy tắc hiện có)

- Tạm khóa/mở khóa/phê duyệt tài khoản dân quân: chỉ Ban CHQS scope.
- Tài khoản không thuộc dân quân: giữ quy tắc hiện có (admin, hoặc chính trị
  viên cùng đơn vị với người học).

### `change_password`

- Quyền: chính chủ tài khoản đang hoạt động (kể cả khi
  `mustChangePassword = true` — đây là đường bắt buộc đổi lần đầu).
- Body: `{currentPassword, newPassword}` (frontend cũng gửi `oldPassword`).
  Kiểm tra mật khẩu hiện tại bằng hash đã lưu; mật khẩu mới tối thiểu 8 ký tự,
  gồm cả chữ và số, khác mật khẩu tạm/hiện tại và không được giữ nguyên
  `123456`. Cập nhật hash, `mustChangePassword = false`,
  `passwordChangedAt` = thời điểm đổi. Trả `{ok: true, message, user}` và
  token mới nếu hệ thống cấp lại phiên.

### `admin_list_users` — che chi tiết dân quân

- Người học: từ chối.
- Admin hệ thống: thấy mọi tài khoản, nhưng tài khoản dân quân bị che nếu
  admin không có Ban CHQS scope.
- Chính trị viên/giảng viên: chỉ cùng đơn vị, không gồm admin; chi tiết dân
  quân bị che nếu không có scope. Có scope thì thấy dân quân đầy đủ.
- Che chi tiết nghĩa là **loại bỏ** các trường: `username`, `birthYear`,
  `villageId`, `village`, `militiaCategory`, `forceStatus`, `position`,
  `joinedForceAt`, `note`, `passwordChangedAt`, `managementScopes`,
  `forceHistory`, và để trống `email`, `phone`. Giữ họ tên, vai trò, đơn vị,
  trạng thái tài khoản để quản trị hệ thống nhận diện được tài khoản.
- `admin_list_audit`: audit của thao tác dân quân không chứa mật khẩu, điện
  thoại hay ghi chú hồ sơ nên không cần che thêm; vẫn chỉ admin/chính trị
  viên xem được như hiện tại.

### `admin_militia_report` (đặc tả bổ sung, frontend chưa nối)

- Quyền: Ban CHQS scope.
- Trả quân số ma trận 12 thôn × 6 nhóm lực lượng, tổng theo đối tượng/trạng thái,
  danh sách thôn còn tên chờ trong dữ liệu cũ (nếu có), và học tập theo thôn/đối tượng nếu có dữ
  liệu tiến độ/trắc nghiệm/kỳ thi: số người, chuyên đề bắt buộc đã hoàn
  thành, tỉ lệ hoàn thành, lượt trắc nghiệm/điểm trung bình, lượt thi/đậu.
  Không trả chi tiết từng người trong báo cáo tổng hợp.

### `admin_assign_militia` (đặc tả bổ sung, frontend chưa nối)

- Quyền: Ban CHQS scope.
- Body: `{targetType: "topic"|"exam", topicId|examId,
  scope: "all"|"village"|"category"|"village_category", villageId?,
  militiaCategory?, deadline?, required?}`.
- Máy chủ tự resolve danh sách dân quân đang hoạt động, chưa ra khỏi lực
  lượng, theo phạm vi; không tin danh sách người nhận từ trình duyệt. Với
  chuyên đề: cập nhật `assignedVillageIds`/`assignedMilitiaCategories`/
  `assignmentScope` trên chuyên đề và tạo bản ghi giao cho từng người kèm
  `assignedVillageId`/`assignedMilitiaCategory`/`assignmentScope`. Với kỳ
  thi: ghi các trường tương ứng trên kỳ thi và trả danh sách người nhận.
  Không có người phù hợp thì báo lỗi, không giao nội dung nào. Audit ghi phạm
  vi, mã thôn/đối tượng và số người nhận.

## Cấp phạm vi quản lý (managementScopes)

Chỉ admin hệ thống hoặc đầu mối sở hữu bảng dữ liệu cấp `managementScopes`
trực tiếp ở phía máy chủ (sửa cột trong sheet hoặc action quản trị riêng có
audit). Không có đường tự khai scope từ trình duyệt. Cấp scope cho admin/
chính trị viên ngoài Ban CHQS là quyết định quản trị phải ghi nhật ký: ai cấp,
cấp cho ai, scope nào, thời điểm.

## Kiểm thử trước khi vận hành

1. Tài khoản kiểm thử 6 nhóm: admin 3 phòng, chính trị viên 3 phòng, chính
   trị viên Ban CHQS, dân quân. Kiểm tra admin 3 phòng bị che chi tiết ở
   `admin_list_users`, bị từ chối ở `admin_list_militia`, bulk, sửa hồ sơ,
   đặt lại mật khẩu, tạm khóa dân quân.
2. Nhập thử vài dòng gồm: trùng username, trùng điện thoại, thôn ghi tắt
   ("Đề Nắm", "YT05"), đối tượng ghi tiếng Việt, dòng thiếu thôn, mật khẩu tạm
   chung `123456`, mật khẩu yếu khác và mật khẩu mạnh. Đối chiếu
   `created`/`failed`/`handover`; kiểm tra audit không có mật khẩu. Thử đăng ký
   công khai và đổi mật khẩu cá nhân bằng `123456` phải bị từ chối.
3. Đăng nhập dân quân bằng username, điện thoại và email (nếu có); bắt buộc
   đổi mật khẩu lần đầu; đổi xong `mustChangePassword = false`,
   `passwordChangedAt` cập nhật.
4. Chuyển thôn/đối tượng/trạng thái một tài khoản kiểm thử; kiểm tra
   `forceHistory` và sheet `MilitiaForceHistory`.
5. Trên bản sao dữ liệu cũ còn YT12 là tên chờ, nạp lại danh mục và kiểm tra
   YT12 thành Thôn Đồng Tâm, `isPlaceholderName = false`; nạp lại lần nữa
   không ghi đè tên thật đã sửa.


## Bổ sung 2 nhóm thường trực

- `standing_militia`: Dân quân thường trực; ghi thôn/bản cư trú nếu danh sách có, thiếu thôn chỉ cảnh báo.
- `ban_chqs_standing`: Lực lượng thường trực Ban CHQS xã Yên Thế; quản lý theo chức vụ/vai trò, không ép thôn/bản và không tính vào ma trận thôn.
- Không ghi chung “thường trực” vì mơ hồ giữa hai nhóm. Tên đăng nhập là họ tên không dấu viết liền; mật khẩu tạm 123456, bắt buộc đổi lần đầu. Chỉ admin hệ thống tạo hàng loạt tài khoản có vai trò quản lý.


## Tiểu đội dân quân thường trực dự kiến năm 2027

- Nhóm `standing_militia` hiển thị trạng thái “Dự kiến thành lập 1 tiểu đội năm 2027, chưa có danh sách” khi quân số bằng 0; không tạo người/tài khoản giả và không tính vào tổng quân số hiện tại.
- Khung biên chế chờ bổ sung gồm tiểu đội trưởng, tiểu đội phó và chiến sĩ; các vị trí để trống đến khi có danh sách thật.
- Mẫu nhập sẵn có họ tên, thôn/bản, chức vụ, năm sinh, số điện thoại; tên đăng nhập để trống sẽ tự sinh từ họ tên không dấu, mật khẩu tạm 123456 và bắt buộc đổi lần đầu.


## Chẩn đoán nhập hàng loạt — build `2026-12-23-real-operation-v3-bulk-diagnostics`

- Frontend gọi `system.health` trước khi nhập. Chỉ cho tạo khi `categories: 6`, `villages: 12` và `actions` có `admin_bulk_create_militia`; nếu không, báo `[APPS_SCRIPT_OUTDATED]` và dừng trước khi gửi danh sách.
- `admin_bulk_create_militia` trả `build`, `categories`, `createdCount`, `skippedCount`, `failedCount`, `created[]`, `handover[]`, `skipped[]`, `failed[]`. Dòng trùng tên đăng nhập/điện thoại/email vào `skipped[]` với mã `DUPLICATE_ACCOUNT`; dòng sai dữ liệu/thiếu quyền vào `failed[]`.
- Lỗi toàn cục trả `code` (`SESSION_EXPIRED`, `FORBIDDEN`, `UNSUPPORTED_ACTION`, `ACCOUNT_NOT_ACTIVE`, `SERVER_ERROR`), `action` và `build` để giao diện hiển thị nguyên nhân thật.
- Frontend đã đồng bộ `admin_militia_report` và `admin_assign_militia`; không còn báo hai chức năng này chưa nối Apps Script.
- Chỉ admin hệ thống tạo hàng loạt tài khoản có vai trò quản lý. File thường trực Ban CHQS gồm vai trò quản lý phải nhập bằng admin hệ thống, sau khi triển khai Web App phiên bản mới giữ nguyên URL và đăng nhập lại.
