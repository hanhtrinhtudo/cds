/**
 * Chính sách mật khẩu dùng chung cho giao diện và máy chủ Express.
 *
 * `123456` chỉ là mật khẩu tạm chung do quản trị viên cấp sẵn cho tài khoản
 * dân quân. Ngoại lệ này không áp dụng cho đăng ký công khai, tài khoản
 * không thuộc lực lượng dân quân hoặc mật khẩu cá nhân do người dùng tự đổi.
 * Mọi tài khoản nhận mật khẩu tạm đều phải đổi ở lần đăng nhập đầu.
 */
export const MILITIA_SHARED_TEMPORARY_PASSWORD = "123456";

export const isStrongPersonalPassword = (value: unknown): boolean => {
  const password = String(value || "");
  return (
    password.length >= 8 &&
    /[A-Za-z]/.test(password) &&
    /\d/.test(password) &&
    password !== MILITIA_SHARED_TEMPORARY_PASSWORD
  );
};

export const isMilitiaSharedTemporaryPassword = (value: unknown): boolean =>
  String(value || "") === MILITIA_SHARED_TEMPORARY_PASSWORD;

/**
 * Mật khẩu tạm dân quân được phép là mật khẩu mạnh riêng/chung, hoặc đúng
 * mật khẩu tạm chung `123456` theo yêu cầu vận hành. Các mật khẩu yếu khác
 * vẫn bị từ chối.
 */
export const isAllowedMilitiaTemporaryPassword = (value: unknown): boolean =>
  isMilitiaSharedTemporaryPassword(value) || isStrongPersonalPassword(value);

/**
 * Kiểm tra mật khẩu tạm theo ngữ cảnh. Chỉ đặt `allowMilitiaSharedPassword`
 * khi máy chủ đã xác nhận đây là tài khoản dân quân và người thao tác có
 * phạm vi quản lý lực lượng dân quân.
 */
export const isAllowedTemporaryPassword = (
  value: unknown,
  allowMilitiaSharedPassword = false
): boolean =>
  allowMilitiaSharedPassword
    ? isAllowedMilitiaTemporaryPassword(value)
    : isStrongPersonalPassword(value);

export const PERSONAL_PASSWORD_POLICY_MESSAGE =
  "Mật khẩu phải ít nhất 8 ký tự, gồm cả chữ và số, và không được là 123456.";

export const MILITIA_TEMPORARY_PASSWORD_POLICY_MESSAGE =
  "Mật khẩu tạm dân quân phải là 123456 hoặc ít nhất 8 ký tự gồm cả chữ và số.";
