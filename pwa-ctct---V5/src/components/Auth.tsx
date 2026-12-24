import React, { useState } from "react";
import { AccountStatus, Unit, User } from "../types";
import { authService } from "../services/authService";
import { AlertTriangle, BookOpen, CheckCircle, ClipboardCheck, Eye, EyeOff, Home, Key, LockKeyhole, MessageCircleCode, Scale, Trophy, User as UserIcon } from "lucide-react";
import { Alert, AppCaption, AppHeading, AppText, Button, Input } from "./ui";
import { displayUnitName } from "../utils/display";
import { CANONICAL_UNITS, isCanonicalUnitName } from "../utils/unitCatalog";
import { resolveVillage } from "../utils/militiaCatalog";
import { PERSONAL_PASSWORD_POLICY_MESSAGE, isStrongPersonalPassword } from "../utils/passwordPolicy";
import { forceStatusDisplayLabel, militiaCategoryDisplayLabel } from "../services/militiaService";

interface AuthProps {
  currentUser: User | null;
  onLogin: (user: User | null) => void;
  onRegister: (userData: any) => void;
  units: Unit[];
}

export default function Auth({ currentUser, onLogin, units }: AuthProps) {
  const [activeTab, setActiveTab] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [activationCode, setActivationCode] = useState("");
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const [regName, setRegName] = useState("");
  const [regUsername, setRegUsername] = useState("");
  const [regUnit, setRegUnit] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [submitting, setSubmitting] = useState<"login" | "register" | "changePassword" | null>(null);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  // Chỉ đánh dấu lỗi từng trường sau khi đồng chí đã rời trường đó hoặc đã
  // bấm gửi: mở biểu mẫu đăng ký không trường nào bị coi là invalid ngay.
  type RegisterField = "name" | "username" | "unit" | "password" | "confirmPassword";
  const [registerTouched, setRegisterTouched] = useState<Record<RegisterField, boolean>>({
    name: false,
    username: false,
    unit: false,
    password: false,
    confirmPassword: false
  });
  const markRegisterTouched = (field: RegisterField) =>
    setRegisterTouched(previous => (previous[field] ? previous : { ...previous, [field]: true }));
  const resetRegisterTouched = () =>
    setRegisterTouched({ name: false, username: false, unit: false, password: false, confirmPassword: false });

  const switchTab = (tab: "login" | "register") => {
    setActiveTab(tab);
    setError("");
    setShowForgotPassword(false);
    resetRegisterTouched();
    if (tab === "login") setSuccessMsg("");
  };

  const friendlyAuthError = (error: unknown, fallback: string) => {
    const message = error instanceof Error ? error.message : "";
    if (/chờ phê duyệt|chưa được kích hoạt|pending/i.test(message)) return "Tài khoản đang chờ phê duyệt. Đồng chí liên hệ quản trị đơn vị để được kích hoạt.";
    if (/khóa|suspended|rejected|từ chối/i.test(message)) return "Tài khoản chưa được phép đăng nhập. Đồng chí liên hệ quản trị đơn vị để kiểm tra trạng thái.";
    if (/sai|không đúng|invalid|unauthorized|401/i.test(message)) return "Tài khoản hoặc mật khẩu chưa đúng. Đồng chí kiểm tra lại và thử lại.";
    if (/đã tồn tại|already|duplicate|409/i.test(message)) return "Tên đăng nhập đã được sử dụng. Đồng chí chọn tên đăng nhập khác.";
    if (/network|fetch|kết nối|timeout/i.test(message)) return "Chưa kết nối được máy chủ. Đồng chí kiểm tra mạng và thử lại.";
    return fallback;
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSuccessMsg("");

    if (!username.trim() || !password) {
      setError("Vui lòng nhập tài khoản và mật khẩu.");
      return;
    }

    setSubmitting("login");
    authService
      .login(username.trim(), password, activationCode.trim() || undefined)
      .then((res) => onLogin(res.user))
      .catch((error) => {
        setError(friendlyAuthError(error, "Không thể đăng nhập. Vui lòng kiểm tra thông tin và thử lại."));
      })
      .finally(() => setSubmitting(null));
  };

  const registerFieldErrors = (): Partial<Record<RegisterField, string>> => {
    const errors: Partial<Record<RegisterField, string>> = {};
    if (!regName.trim()) errors.name = "Vui lòng nhập họ tên.";
    if (!regUsername.trim()) {
      errors.username = "Vui lòng nhập tài khoản đăng nhập.";
    } else if (!/^[a-zA-Z0-9._-]{3,32}$/.test(regUsername.trim())) {
      errors.username = "Tài khoản gồm 3-32 ký tự chữ, số, dấu chấm, gạch dưới hoặc gạch ngang; không có dấu cách.";
    }
    if (!isCanonicalUnitName(regUnit.trim())) errors.unit = "Vui lòng chọn đơn vị trong danh sách.";
    if (!isStrongPersonalPassword(regPassword)) errors.password = PERSONAL_PASSWORD_POLICY_MESSAGE;
    if (!regConfirmPassword) {
      errors.confirmPassword = "Vui lòng nhập lại mật khẩu.";
    } else if (regPassword !== regConfirmPassword) {
      errors.confirmPassword = "Mật khẩu nhập lại không khớp.";
    }
    return errors;
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSuccessMsg("");
    setRegisterTouched({ name: true, username: true, unit: true, password: true, confirmPassword: true });

    const name = regName.trim();
    const account = regUsername.trim();
    const unit = regUnit.trim();

    const errors = registerFieldErrors();
    const firstInvalid = (["name", "username", "unit", "password", "confirmPassword"] as RegisterField[])
      .find(field => errors[field]);
    if (firstInvalid) {
      setError(errors[firstInvalid] as string);
      const focusId = {
        name: "register-name",
        username: "register-username",
        unit: "register-unit",
        password: "register-password",
        confirmPassword: "register-confirm-password"
      }[firstInvalid];
      window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
      return;
    }

    setSubmitting("register");
    authService
      .register({
        name,
        username: account,
        unit,
        password: regPassword,
      })
      .then((res) => {
        setSuccessMsg(res.message || "Đăng ký đã được ghi nhận. Tài khoản chờ quản trị phê duyệt trước khi đăng nhập.");
        setUsername(account);
        setActiveTab("login");
        setRegName("");
        setRegUsername("");
        setRegUnit("");
        setRegPassword("");
        setRegConfirmPassword("");
        resetRegisterTouched();
      })
      .catch((error) => {
        setError(friendlyAuthError(error, "Không thể đăng ký tài khoản. Vui lòng thử lại."));
      })
      .finally(() => setSubmitting(null));
  };

  const handleRequiredPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!password || !newPassword) {
      setError("Vui lòng nhập mật khẩu được cấp và mật khẩu mới.");
      return;
    }
    if (!isStrongPersonalPassword(newPassword)) {
      setError("Mật khẩu mới phải ít nhất 8 ký tự, gồm cả chữ và số, và không được giữ nguyên 123456.");
      return;
    }
    if (newPassword === password) {
      setError("Mật khẩu mới phải khác mật khẩu tạm được cấp.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("Mật khẩu mới và xác nhận mật khẩu không trùng khớp.");
      return;
    }
    setSubmitting("changePassword");
    try {
      const res = await authService.changePassword(password, newPassword);
      setPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      onLogin(res.user);
    } catch (error) {
      setError(error instanceof Error && error.message ? error.message : "Không thể đổi mật khẩu. Vui lòng thử lại.");
    } finally {
      setSubmitting(null);
    }
  };

  if (currentUser && currentUser.accountStatus === AccountStatus.PENDING) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--app-color-bg)] px-4 py-8 text-center" id="auth-pending-screen">
        <div className="mb-5 border border-amber-200 bg-amber-50 p-4 text-amber-800 shadow-sm motion-status-change" style={{ borderRadius: 14 }}>
          <AlertTriangle size={48} />
        </div>
        <AppHeading level="h2" variant="headingXl" className="font-bold text-[var(--app-color-text-primary)] mb-2">Đang chờ phê duyệt</AppHeading>
        <AppText className="text-[var(--app-color-text-secondary)] max-w-md mb-6">
          Tài khoản của đồng chí <strong>{currentUser.fullName}</strong> đã được đăng ký vào đơn vị{" "}
          <strong>{displayUnitName(units.find((u) => u.id === currentUser.unitId)?.name || currentUser.unitId)}</strong>.
          Tài khoản chỉ đăng nhập được sau khi quản trị phê duyệt.
        </AppText>
        <Button type="button" onClick={() => onLogin(null)} variant="secondary" id="btn-back-to-login">
          Quay lại Đăng nhập
        </Button>
      </div>
    );
  }


  const registerErrors = registerFieldErrors();
  const visibleRegisterError = (field: RegisterField) =>
    registerTouched[field] ? registerErrors[field] : undefined;
  const passwordIsStrong = isStrongPersonalPassword(regPassword);
  const confirmMatches = Boolean(regConfirmPassword) && regPassword === regConfirmPassword;

  return (
    <main className="auth-shell min-h-dvh" id="auth-container">
      <div className="auth-top-rule" aria-hidden="true" />
      <section className="auth-card" aria-label="Đăng nhập Trung tâm Giáo dục Chính trị số">
        <aside className="auth-intro">
          <figure className="auth-photo" aria-hidden="true">
            <img
              src="/images/political-education-digital.webp"
              srcSet="/images/political-education-digital-mobile.webp 900w, /images/political-education-digital.webp 1600w"
              sizes="(max-width: 1023px) 100vw, 760px"
              alt=""
              fetchPriority="high"
            />
          </figure>
          <div className="auth-photo-shade" aria-hidden="true" />
          <div className="auth-identity">
            <div className="auth-emblem" aria-hidden="true">
              <span className="auth-emblem-star">★</span>
              <span className="auth-emblem-line" />
            </div>
            <div>
              <p className="auth-unit">BAN CHQS XÃ YÊN THẾ</p>
              <h1><span>Trung tâm Giáo dục</span><span>Chính trị số</span></h1>
            </div>
          </div>
        </aside>

        <div className="auth-form-panel">
          <div className="auth-form-heading">
            <h2>{currentUser?.mustChangePassword ? "Đổi mật khẩu lần đầu" : activeTab === "login" ? "Đăng nhập hệ thống" : "Đăng ký tài khoản"}</h2>
            <p>
              {currentUser?.mustChangePassword
                ? "Thiết lập mật khẩu cá nhân trước khi vào hệ thống."
                : activeTab === "login"
                  ? "Nhập tài khoản được cấp để tiếp tục học tập."
                  : "Tài khoản cần được quản trị phê duyệt."}
            </p>
          </div>

          {!currentUser?.mustChangePassword && (
            <div className="auth-tabs" role="tablist" aria-label="Đăng nhập hoặc đăng ký">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "login"}
                className={activeTab === "login" ? "is-active" : ""}
                onClick={() => switchTab("login")}
                id="btn-switch-login"
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "register"}
                className={activeTab === "register" ? "is-active" : ""}
                onClick={() => switchTab("register")}
                id="btn-switch-register"
              >
                Đăng ký
              </button>
            </div>
          )}

          {successMsg && (
            <Alert className="mb-4" variant="success" icon={<CheckCircle className="text-green-700" size={17} />} description={successMsg} />
          )}

          {error && (
            <Alert className="mb-4" variant="danger" icon={<AlertTriangle className="text-red-700" size={17} />} description={error} />
          )}

          {currentUser?.mustChangePassword ? (
            <form onSubmit={handleRequiredPasswordChange} className="auth-form" id="required-password-change-form" noValidate>
              {(currentUser.villageId || currentUser.village || currentUser.militiaCategory) && (
                <Alert
                  variant="info"
                  description={`${resolveVillage(currentUser.villageId || currentUser.village).village?.name || currentUser.village || currentUser.villageId || "Ban CHQS xã Yên Thế"} · ${militiaCategoryDisplayLabel(currentUser.militiaCategory)} · ${forceStatusDisplayLabel(currentUser.forceStatus)}`}
                />
              )}
              <PasswordInput
                label="Mật khẩu được cấp"
                placeholder="Nhập mật khẩu được cấp"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
              />
              <PasswordInput
                label="Mật khẩu mới"
                placeholder="Ít nhất 8 ký tự, gồm chữ và số"
                value={newPassword}
                onChange={setNewPassword}
                helperText={isStrongPersonalPassword(newPassword) && newPassword !== password ? "Mật khẩu mới đạt quy tắc tối thiểu." : "Tối thiểu 8 ký tự, gồm cả chữ và số, khác mật khẩu được cấp."}
                autoComplete="new-password"
              />
              <PasswordInput
                label="Xác nhận mật khẩu mới"
                placeholder="Nhập lại mật khẩu mới"
                value={confirmNewPassword}
                onChange={setConfirmNewPassword}
                helperText={confirmNewPassword && confirmNewPassword === newPassword ? "Mật khẩu nhập lại đã khớp." : "Nhập lại đúng mật khẩu mới ở trên."}
                autoComplete="new-password"
              />
              <PrimaryButton label={submitting === "changePassword" ? "Đang đổi mật khẩu..." : "Đổi mật khẩu và tiếp tục"} loading={submitting === "changePassword"} disabled={Boolean(submitting)} />
            </form>
          ) : activeTab === "login" ? (
            <form onSubmit={handleLogin} className="auth-form" id="login-form" autoComplete="on" noValidate>
              <TextInput
                label="Tài khoản"
                name="username"
                placeholder="Nhập tài khoản được cấp"
                value={username}
                onChange={setUsername}
                icon={<UserIcon size={17} />}
                autoComplete="username"
              />
              <PasswordInput
                label="Mật khẩu"
                placeholder="Nhập mật khẩu"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
              />

              <TextInput label="Mã kích hoạt bàn giao (nếu đăng nhập lần đầu)" name="activation-code" placeholder="Nhập mã được giao trực tiếp" value={activationCode} onChange={setActivationCode} icon={<Key size={17} />} autoComplete="one-time-code" />
              <div className="auth-form-options">
                <label className="auth-remember">
                  <input type="checkbox" />
                  <span>Ghi nhớ đăng nhập</span>
                </label>
                <button
                  type="button"
                  onClick={() => { setError(""); setShowForgotPassword(previous => !previous); }}
                  className="auth-text-button"
                >
                  Quên mật khẩu?
                </button>
              </div>

              {showForgotPassword && (
                <section className="auth-support-note" aria-label="Hướng dẫn khôi phục mật khẩu">
                  <LockKeyhole size={15} aria-hidden="true" />
                  <span>
                    <strong>Khôi phục mật khẩu:</strong> liên hệ quản trị đơn vị, cung cấp họ tên và tên đăng nhập để được cấp mật khẩu khởi tạo. Đăng nhập bằng mật khẩu khởi tạo rồi đổi ngay mật khẩu cá nhân. Không gửi mật khẩu qua tin nhắn.
                  </span>
                </section>
              )}
              <PrimaryButton label={submitting === "login" ? "Đang đăng nhập..." : "Đăng nhập"} id="btn-login-submit" loading={submitting === "login"} disabled={Boolean(submitting)} />
            </form>
          ) : (
            <form onSubmit={handleRegister} className="auth-form auth-form-register" id="register-form" autoComplete="on" noValidate>
              <TextInput
                id="register-name"
                label="Họ và tên"
                name="name"
                placeholder="Họ và tên đầy đủ"
                value={regName}
                onChange={setRegName}
                onBlur={() => markRegisterTouched("name")}
                error={visibleRegisterError("name")}
                icon={<UserIcon size={17} />}
                autoComplete="name"
              />
              <TextInput
                id="register-username"
                label="Tài khoản đăng nhập"
                name="username"
                placeholder="Ví dụ: nguyenvana"
                value={regUsername}
                onChange={setRegUsername}
                onBlur={() => markRegisterTouched("username")}
                error={visibleRegisterError("username")}
                helperText="3-32 ký tự chữ, số, dấu chấm, gạch dưới hoặc gạch ngang; không có dấu cách."
                icon={<UserIcon size={17} />}
                autoComplete="username"
              />
              <div className="w-full">
                <label htmlFor="register-unit" className="mb-1.5 block font-bold text-[var(--app-color-text-secondary)]">Đơn vị công tác</label>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[var(--app-color-text-muted)]"><Home size={17} /></span>
                  <select
                    id="register-unit"
                    name="unit"
                    value={regUnit}
                    onChange={event => setRegUnit(event.target.value)}
                    onBlur={() => markRegisterTouched("unit")}
                    autoComplete="organization"
                    aria-required="true"
                    aria-invalid={Boolean(visibleRegisterError("unit"))}
                    aria-describedby="register-unit-hint"
                    className={`min-h-12 w-full appearance-none rounded-[10px] border bg-white py-3 pl-10 pr-10 text-body font-semibold shadow-[inset_0_1px_2px_rgba(16,35,63,.04)] transition focus:outline-none focus:ring-[3px] ${visibleRegisterError("unit") ? "border-red-400 focus:border-red-700 focus:ring-red-800/15" : "border-[var(--app-color-border-strong)] hover:border-[var(--app-color-border-strong)] focus:border-[var(--app-color-brand-navy)] focus:ring-[rgba(16,35,63,.14)]"}`}
                  >
                    <option value="" disabled>Chọn đơn vị</option>
                    {CANONICAL_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}
                  </select>
                  <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[var(--app-color-text-muted)]" aria-hidden="true">▾</span>
                </div>
                <p id="register-unit-hint" className={`auth-field-hint ${visibleRegisterError("unit") ? "is-error" : ""}`} role={visibleRegisterError("unit") ? "alert" : undefined}>
                  {visibleRegisterError("unit") || "Chọn đơn vị trong danh sách để quản trị phê duyệt đúng phạm vi."}
                </p>
              </div>
              <p className="auth-approval-note">
                <Trophy size={16} aria-hidden="true" />
                <span>Tài khoản sẽ <strong>chờ phê duyệt</strong>.</span>
              </p>
              <PasswordInput
                id="register-password"
                label="Mật khẩu"
                placeholder="Ít nhất 8 ký tự, gồm chữ và số"
                value={regPassword}
                onChange={setRegPassword}
                onBlur={() => markRegisterTouched("password")}
                error={visibleRegisterError("password")}
                helperText={passwordIsStrong ? "Mật khẩu đạt quy tắc tối thiểu." : "Tối thiểu 8 ký tự, gồm cả chữ và số, không dùng 123456."}
                autoComplete="new-password"
              />
              <PasswordInput
                id="register-confirm-password"
                label="Nhập lại mật khẩu"
                name="password2"
                placeholder="Nhập lại mật khẩu"
                value={regConfirmPassword}
                onChange={setRegConfirmPassword}
                onBlur={() => markRegisterTouched("confirmPassword")}
                error={visibleRegisterError("confirmPassword")}
                helperText={confirmMatches ? "Mật khẩu nhập lại đã khớp." : "Nhập lại đúng mật khẩu ở trên."}
                autoComplete="new-password"
              />
              <PrimaryButton label={submitting === "register" ? "Đang gửi đăng ký..." : "Gửi đăng ký chờ phê duyệt"} id="btn-register-submit" loading={submitting === "register"} disabled={Boolean(submitting)} />
            </form>
          )}
        </div>
      </section>
    </main>
  );
}

function TextInput({
  id,
  label,
  name,
  placeholder,
  value,
  onChange,
  onBlur,
  error,
  helperText,
  icon,
  autoComplete,
  list,
}: {
  id?: string;
  label: string;
  name: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  icon: React.ReactNode;
  autoComplete?: string;
  list?: string;
}) {
  return (
    <Input
      id={id}
      label={label}
      name={name}
      type="text"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      error={error}
      helperText={helperText}
      leftIcon={icon}
      autoComplete={autoComplete}
      list={list}
      // Không dùng thuộc tính required gốc: trường trống sẽ khớp :invalid
      // ngay khi mở biểu mẫu dù chưa thao tác. Kiểm tra do mã xử lý đảm nhiệm.
      aria-required="true"
    />
  );
}

function PasswordInput({
  id,
  label,
  name = "password",
  placeholder,
  value,
  onChange,
  onBlur,
  error,
  helperText,
  autoComplete,
}: {
  id?: string;
  label: string;
  name?: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  helperText?: string;
  autoComplete?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Input
      id={id}
      label={label}
      name={name}
      type={visible ? "text" : "password"}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      error={error}
      helperText={helperText}
      leftIcon={<Key size={17} />}
      rightIcon={(
        <button
          type="button"
          className="auth-password-toggle"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          aria-pressed={visible}
          title={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      )}
      autoComplete={autoComplete}
      aria-required="true"
    />
  );
}

function PrimaryButton({ label, id, loading, disabled }: { label: string; id?: string; loading?: boolean; disabled?: boolean }) {
  return (
    <Button
      type="submit"
      id={id}
      fullWidth
      size="lg"
      loading={loading}
      disabled={disabled}
      className="auth-primary-button"
    >
      {label}
    </Button>
  );
}
