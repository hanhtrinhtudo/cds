import { supabase } from "../supabaseClient";
import { AccountStatus, User, UserAuthRecord, UserRole } from "../../types";
import { normalizePhone } from "../../utils/militiaCatalog";

// Cột hồ sơ dân quân (username, village_id, militia_category, ...) được bổ sung
// bởi phần migration cuối schema.sql. Đọc dữ liệu có đường lùi về cột cũ khi
// migration chưa chạy để đăng nhập không gãy; ghi dữ liệu dân quân thì lỗi rõ
// ràng thay vì âm thầm bỏ trường.
const LEGACY_USER_COLUMNS =
  "id,full_name,email,phone,unit_id,role,account_status,must_change_password,created_at,updated_at,last_login_at";
const USER_COLUMNS =
  "id,full_name,email,phone,unit_id,organization_name,username,birth_year,village_id,village_name,militia_category,force_status,position,joined_force_at,note,password_changed_at,management_scopes,force_history,activation_status,handover_confirmed_at,handover_confirmed_by,activation_expires_at,activation_code_hash,activation_code_salt,role,account_status,must_change_password,created_at,updated_at,last_login_at";
const AUTH_COLUMNS = `${USER_COLUMNS},password_hash`;
const LEGACY_AUTH_COLUMNS = `${LEGACY_USER_COLUMNS},password_hash`;

const isMissingColumnError = (error: any): boolean =>
  !!error &&
  (error.code === "42703" ||
    error.code === "PGRST204" ||
    /column .* does not exist|schema cache/i.test(String(error.message || "")));

type UserQuery = (columns: string) => PromiseLike<{ data: any; error: any }>;

/** Chạy truy vấn đọc với cột đầy đủ; nếu DB chưa migration thì đọc cột cũ. */
async function selectWithFallback(run: UserQuery, columns: string, legacyColumns: string) {
  const result = await run(columns);
  if (result.error && isMissingColumnError(result.error)) {
    return run(legacyColumns);
  }
  return result;
}

export const userRepository = {
  async getUsers(): Promise<User[]> {
    const { data, error } = await selectWithFallback(
      columns =>
        supabase.from("users").select(columns).order("created_at", { ascending: false }),
      USER_COLUMNS,
      LEGACY_USER_COLUMNS
    );

    if (error) throw new Error(`Failed to fetch users: ${error.message}`);
    return (data || []).map(mapDbUser);
  },

  async getUserById(id: string): Promise<User | null> {
    const { data, error } = await selectWithFallback(
      columns => supabase.from("users").select(columns).eq("id", id).maybeSingle(),
      USER_COLUMNS,
      LEGACY_USER_COLUMNS
    );

    if (error) throw new Error(`Failed to fetch user: ${error.message}`);
    return data ? mapDbUser(data) : null;
  },

  async getUserByEmail(email: string): Promise<User | null> {
    const { data, error } = await selectWithFallback(
      columns =>
        supabase.from("users").select(columns).eq("email", email.toLowerCase()).maybeSingle(),
      USER_COLUMNS,
      LEGACY_USER_COLUMNS
    );

    if (error) throw new Error(`Failed to fetch user by email: ${error.message}`);
    return data ? mapDbUser(data) : null;
  },

  async getAuthUserById(id: string): Promise<UserAuthRecord | null> {
    const { data, error } = await selectWithFallback(
      columns => supabase.from("users").select(columns).eq("id", id).maybeSingle(),
      AUTH_COLUMNS,
      LEGACY_AUTH_COLUMNS
    );

    if (error) throw new Error(`Failed to fetch auth user: ${error.message}`);
    return data ? mapDbAuthUser(data) : null;
  },

  /**
   * Đăng nhập bằng username, email hoặc số điện thoại.
   * Username/email so khớp không phân biệt hoa thường (lưu chữ thường);
   * điện thoại thử cả dạng chuẩn hóa (+84 -> 0, bỏ dấu cách/gạch) và dạng gốc.
   */
  async getAuthUserByLogin(login: string): Promise<UserAuthRecord | null> {
    const raw = String(login || "").trim();
    if (!raw) return null;
    const lowered = raw.toLowerCase();
    const phone = normalizePhone(raw);

    const attempts: Array<{ column: string; value: string }> = raw.includes("@")
      ? [{ column: "email", value: lowered }]
      : [
          { column: "username", value: lowered },
          ...(phone ? [{ column: "phone", value: phone }] : []),
          ...(raw !== phone ? [{ column: "phone", value: raw }] : []),
          { column: "email", value: lowered }
        ];

    for (const attempt of attempts) {
      const { data, error } = await selectWithFallback(
        columns =>
          supabase.from("users").select(columns).eq(attempt.column, attempt.value).maybeSingle(),
        AUTH_COLUMNS,
        LEGACY_AUTH_COLUMNS
      );
      if (error) {
        // Cột username chưa tồn tại (chưa migration): bỏ qua cách tra này,
        // vẫn thử điện thoại/email ở các lượt sau.
        if (attempt.column === "username" && isMissingColumnError(error)) continue;
        throw new Error(`Failed to fetch auth user: ${error.message}`);
      }
      if (data) return mapDbAuthUser(data);
    }
    return null;
  },

  async addUser(user: User, passwordHash: string): Promise<User> {
    const dbUser = { ...mapUserToDb(user), password_hash: passwordHash };
    const { data, error } = await supabase
      .from("users")
      .insert([dbUser])
      .select(USER_COLUMNS)
      .single();

    if (error && isMissingColumnError(error) && !hasMilitiaFields(user)) {
      // DB chưa migration: tài khoản thường vẫn tạo được bằng cột cũ.
      // Tài khoản có hồ sơ dân quân/scope thì lỗi rõ ràng ở dưới, không
      // âm thầm bỏ trường.
      const legacy = await supabase
        .from("users")
        .insert([pickLegacyColumns(dbUser)])
        .select(LEGACY_USER_COLUMNS)
        .single();
      if (legacy.error) throw new Error(`Failed to add user: ${legacy.error.message}`);
      return mapDbUser(legacy.data);
    }
    if (error) throw new Error(`Failed to add user: ${error.message}`);
    return mapDbUser(data);
  },

  async updateUser(id: string, updates: Partial<User>): Promise<User> {
    const dbUpdates = {
      ...mapPartialUserToDb(updates),
      updated_at: new Date().toISOString()
    };
    const { data, error } = await supabase
      .from("users")
      .update(dbUpdates)
      .eq("id", id)
      .select(USER_COLUMNS)
      .single();

    if (error && isMissingColumnError(error) && !hasMilitiaFields(updates)) {
      const legacy = await supabase
        .from("users")
        .update(pickLegacyColumns(dbUpdates))
        .eq("id", id)
        .select(LEGACY_USER_COLUMNS)
        .single();
      if (legacy.error) throw new Error(`Failed to update user: ${legacy.error.message}`);
      return mapDbUser(legacy.data);
    }
    if (error) throw new Error(`Failed to update user: ${error.message}`);
    return mapDbUser(data);
  },

  /**
   * Đặt mật khẩu mới (đổi mật khẩu, đặt lại mật khẩu tạm): luôn cập nhật
   * password_changed_at; mustChangePassword=true khi admin cấp/đặt lại,
   * false khi người dùng tự đổi.
   */
  async updatePassword(id: string, passwordHash: string, mustChangePassword: boolean, expectedHash?: string): Promise<void> {
    const now = new Date().toISOString();
    let query = supabase
      .from("users")
      .update({
        password_hash: passwordHash,
        must_change_password: mustChangePassword,
        password_changed_at: now,
        updated_at: now
      })
      .eq("id", id);
    if (expectedHash) query = query.eq("password_hash", expectedHash);
    const { data, error } = await query.select("id").maybeSingle();
    if (!error && expectedHash && !data) throw Object.assign(new Error("Password already changed"), { status: 409 });
    if (error && isMissingColumnError(error)) {
      // DB chưa migration cột password_changed_at: vẫn đổi được mật khẩu,
      // mốc thời gian sẽ có sau khi chạy migration ở schema.sql.
      const retry = await supabase
        .from("users")
        .update({
          password_hash: passwordHash,
          must_change_password: mustChangePassword,
          updated_at: now
        })
        .eq("id", id);
      if (retry.error) throw new Error(`Failed to update password: ${retry.error.message}`);
      return;
    }
    if (error) throw new Error(`Failed to update password: ${error.message}`);
  }
};

const NEW_USER_DB_COLUMNS = [
  "organization_name",
  "username",
  "birth_year",
  "village_id",
  "village_name",
  "militia_category",
  "force_status",
  "position",
  "joined_force_at",
  "note",
  "password_changed_at",
  "management_scopes",
  "force_history"
];

const hasMilitiaFields = (user: Partial<User>): boolean =>
  Boolean(
    user.username ||
      user.villageId ||
      user.village ||
      user.militiaCategory ||
      user.forceStatus ||
      user.managementScopes?.length ||
      user.forceHistory?.length
  );

const pickLegacyColumns = (dbRow: any): any =>
  Object.fromEntries(
    Object.entries(dbRow).filter(([key]) => !NEW_USER_DB_COLUMNS.includes(key))
  );

function mapDbUser(row: any): User {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email || "",
    phone: row.phone || "",
    avatar: "",
    unitId: row.unit_id || "",
    organizationName: row.organization_name || undefined,
    username: row.username || undefined,
    birthYear: row.birth_year ? Number(row.birth_year) : undefined,
    villageId: row.village_id || undefined,
    village: row.village_name || undefined,
    militiaCategory: row.militia_category || undefined,
    forceStatus: row.force_status || undefined,
    position: row.position || undefined,
    joinedForceAt: row.joined_force_at || undefined,
    note: row.note || undefined,
    passwordChangedAt: row.password_changed_at || undefined,
    managementScopes: Array.isArray(row.management_scopes) ? row.management_scopes : undefined,
    forceHistory: Array.isArray(row.force_history) ? row.force_history : undefined,
    role: row.role as UserRole,
    accountStatus: row.account_status as AccountStatus,
    mustChangePassword: !!row.must_change_password,
    activationStatus: row.activation_status || undefined,
    handoverConfirmedAt: row.handover_confirmed_at || undefined,
    handoverConfirmedBy: row.handover_confirmed_by || undefined,
    activationExpiresAt: row.activation_expires_at || undefined,
    activationCodeHash: row.activation_code_hash || undefined,
    activationCodeSalt: row.activation_code_salt || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || ""
  };
}

function mapDbAuthUser(row: any): UserAuthRecord {
  return {
    ...mapDbUser(row),
    passwordHash: row.password_hash
  };
}

function mapUserToDb(user: User): any {
  return {
    id: user.id,
    full_name: user.fullName,
    // Dân quân nhập hàng loạt có thể chưa có email: lưu NULL (đăng nhập bằng
    // username/điện thoại), không bịa địa chỉ email.
    email: user.email ? user.email.toLowerCase() : null,
    phone: user.phone ? normalizePhone(user.phone) : null,
    unit_id: user.unitId || null,
    organization_name: user.organizationName || null,
    username: user.username ? user.username.trim().toLowerCase() : null,
    birth_year: user.birthYear || null,
    village_id: user.villageId || null,
    village_name: user.village || null,
    militia_category: user.militiaCategory || null,
    force_status: user.forceStatus || null,
    position: user.position || null,
    joined_force_at: user.joinedForceAt || null,
    note: user.note || null,
    password_changed_at: user.passwordChangedAt || null,
    management_scopes: user.managementScopes || [],
    force_history: user.forceHistory || [],
    role: user.role,
    account_status: user.accountStatus,
    must_change_password: !!user.mustChangePassword,
    activation_status: user.activationStatus || null,
    handover_confirmed_at: user.handoverConfirmedAt || null,
    handover_confirmed_by: user.handoverConfirmedBy || null,
    activation_expires_at: user.activationExpiresAt || null,
    activation_code_hash: user.activationCodeHash || null,
    activation_code_salt: user.activationCodeSalt || null,
    created_at: user.createdAt,
    updated_at: user.updatedAt,
    last_login_at: user.lastLoginAt || null
  };
}

function mapPartialUserToDb(updates: Partial<User>): any {
  const db: any = {};
  if (updates.fullName !== undefined) db.full_name = updates.fullName;
  if (updates.email !== undefined) db.email = updates.email ? updates.email.toLowerCase() : null;
  if (updates.phone !== undefined) db.phone = updates.phone ? normalizePhone(updates.phone) : null;
  if (updates.unitId !== undefined) db.unit_id = updates.unitId || null;
  if (updates.organizationName !== undefined) db.organization_name = updates.organizationName || null;
  if (updates.username !== undefined) {
    db.username = updates.username ? updates.username.trim().toLowerCase() : null;
  }
  if (updates.birthYear !== undefined) db.birth_year = updates.birthYear || null;
  if (updates.villageId !== undefined) db.village_id = updates.villageId || null;
  if (updates.village !== undefined) db.village_name = updates.village || null;
  if (updates.militiaCategory !== undefined) db.militia_category = updates.militiaCategory || null;
  if (updates.forceStatus !== undefined) db.force_status = updates.forceStatus || null;
  if (updates.position !== undefined) db.position = updates.position || null;
  if (updates.joinedForceAt !== undefined) db.joined_force_at = updates.joinedForceAt || null;
  if (updates.note !== undefined) db.note = updates.note || null;
  if (updates.passwordChangedAt !== undefined) {
    db.password_changed_at = updates.passwordChangedAt || null;
  }
  if (updates.managementScopes !== undefined) db.management_scopes = updates.managementScopes || [];
  if (updates.forceHistory !== undefined) db.force_history = updates.forceHistory || [];
  if (updates.role !== undefined) db.role = updates.role;
  if (updates.accountStatus !== undefined) db.account_status = updates.accountStatus;
  if (updates.mustChangePassword !== undefined) db.must_change_password = updates.mustChangePassword;
  if (updates.activationStatus !== undefined) db.activation_status = updates.activationStatus || null;
  if (updates.handoverConfirmedAt !== undefined) db.handover_confirmed_at = updates.handoverConfirmedAt || null;
  if (updates.handoverConfirmedBy !== undefined) db.handover_confirmed_by = updates.handoverConfirmedBy || null;
  if (updates.activationExpiresAt !== undefined) db.activation_expires_at = updates.activationExpiresAt || null;
  if (updates.activationCodeHash !== undefined) db.activation_code_hash = updates.activationCodeHash || null;
  if (updates.activationCodeSalt !== undefined) db.activation_code_salt = updates.activationCodeSalt || null;
  if (updates.updatedAt !== undefined) db.updated_at = updates.updatedAt;
  if (updates.lastLoginAt !== undefined) db.last_login_at = updates.lastLoginAt || null;
  return db;
}
