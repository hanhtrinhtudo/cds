import React, { useMemo, useState } from "react";
import { AccountStatus, User, UserRole } from "../../../types";
import { AppCaption, AppHeading, Badge, Button, EmptyState } from "../../ui";
import { ForceSharedProps } from "./forceTypes";
import { roleLabel, statusLabel } from "./forceUtils";
import { permissionService } from "../../../services/permissionService";
import { CANONICAL_UNITS, UNKNOWN_UNIT_NAME, resolveUserUnitName } from "../../../utils/unitCatalog";
import { CANONICAL_ROLES, canonicalRole } from "../../../utils/roleCatalog";
import { ConfirmDialog } from "../../ui/ConfirmDialog";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };

interface Props extends Pick<ForceSharedProps, "currentUser" | "users" | "units" | "onUpdateUserStatus" | "onChangeUserRole" | "onChangeUserUnit"> { onOpenProfile: (user: User) => void; }

export default function PersonnelRoster({ currentUser, users, units, onOpenProfile, onUpdateUserStatus, onChangeUserRole, onChangeUserUnit }: Props) {
  const canChangeRole = permissionService.canManageUsers(currentUser || null);
  const canApproveAccounts = permissionService.canApproveAccounts(currentUser || null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [query, setQuery] = useState(""); const [unit, setUnit] = useState("all"); const [role, setRole] = useState("all"); const [status, setStatus] = useState("all"); const [sort, setSort] = useState("name");
  const unitName = (user: User) => resolveUserUnitName(user, units);
  const rows = useMemo(() => users.filter(user => {
    const text = `${user.fullName} ${user.email} ${unitName(user)}`.toLocaleLowerCase("vi");
    return (!query || text.includes(query.toLocaleLowerCase("vi"))) && (unit === "all" || unitName(user) === unit) && (role === "all" || canonicalRole(user.role) === role) && (status === "all" || String(user.accountStatus) === status);
  }).sort((a, b) => {
    if (sort === "unit") return unitName(a).localeCompare(unitName(b), "vi");
    if (sort === "status") return String(a.accountStatus).localeCompare(String(b.accountStatus));
    return a.fullName.localeCompare(b.fullName, "vi");
  }), [users, query, unit, role, status, sort]);
  return <section className="space-y-3">
    <div><AppHeading level="h2" variant="title">Danh sách quân số</AppHeading><AppCaption>Chỉ số theo dõi và hoạt động gần nhất hiển thị trong hồ sơ khi có dữ liệu phân tích.</AppCaption></div>
    <div className="grid gap-2 md:grid-cols-5">
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm tên, tài khoản, đơn vị" aria-label="Tìm quân số" className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-3 md:col-span-2" />
      <select aria-label="Lọc đơn vị" value={unit} onChange={e => setUnit(e.target.value)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-2"><option value="all">Tất cả đơn vị</option>{CANONICAL_UNITS.map(item => <option key={item} value={item}>{item}</option>)}<option value={UNKNOWN_UNIT_NAME}>{UNKNOWN_UNIT_NAME}</option></select>
      <select aria-label="Lọc vai trò" value={role} onChange={e => setRole(e.target.value)} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-2"><option value="all">Tất cả vai trò</option>{CANONICAL_ROLES.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>
      <div className="flex gap-2"><select aria-label="Lọc trạng thái" value={status} onChange={e => setStatus(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--app-color-border)] bg-white px-2"><option value="all">Mọi trạng thái</option>{Object.values(AccountStatus).map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</select><select aria-label="Sắp xếp" value={sort} onChange={e => setSort(e.target.value)} className="min-h-11 w-24 rounded-xl border border-[var(--app-color-border)] bg-white px-2"><option value="name">Tên</option><option value="unit">Đơn vị</option><option value="status">Trạng thái</option></select></div>
    </div>
    {rows.length ? <div className="grid gap-2 lg:grid-cols-2">{rows.map(user => <article key={user.id} className="pixel-surface-flat p-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-extrabold break-words">{user.fullName}</p><AppCaption>{user.email || "Chưa có tài khoản hiển thị"}</AppCaption></div><Badge variant={user.accountStatus === AccountStatus.ACTIVE ? "success" : user.accountStatus === AccountStatus.PENDING ? "pending" : "locked"}>{statusLabel(user.accountStatus)}</Badge></div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm"><div><AppCaption>Đơn vị</AppCaption><p className="font-semibold break-words">{unitName(user)}</p></div><div><AppCaption>Vai trò</AppCaption><p className="font-semibold">{roleLabel(user.role)}</p></div><div><AppCaption>Chỉ số theo dõi</AppCaption><p className="font-semibold">--</p></div><div><AppCaption>Hoạt động gần nhất</AppCaption><p className="font-semibold">--</p></div></div>
      <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => onOpenProfile(user)}>Xem hồ sơ</Button>{canChangeRole && onChangeUserRole && currentUser?.id !== user.id && <select aria-label={`Đổi quyền ${user.fullName}`} value={canonicalRole(user.role) || UserRole.MEMBER} onChange={e => { const nextRole = e.target.value as UserRole; setPendingConfirm({ title: `Đổi vai trò ${user.fullName} thành ${roleLabel(nextRole)}?`, description: `Quyền truy cập của ${user.fullName} sẽ thay đổi theo vai trò ${roleLabel(nextRole)} ngay sau khi xác nhận. Hủy bỏ sẽ giữ nguyên vai trò hiện tại.`, confirmLabel: "Đổi vai trò", onConfirm: () => void onChangeUserRole(user.id, nextRole) }); }} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-2">{CANONICAL_ROLES.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>}{currentUser?.role === UserRole.ADMIN && onChangeUserUnit && <select aria-label={`Đơn vị của ${user.fullName}`} value={unitName(user) === UNKNOWN_UNIT_NAME ? "" : unitName(user)} onChange={e => { const nextUnit = e.target.value; setPendingConfirm({ title: `Chuyển ${user.fullName} sang ${nextUnit}?`, description: `${user.fullName} sẽ chuyển từ ${unitName(user)} sang ${nextUnit}; phạm vi quản lý và báo cáo theo đơn vị sẽ thay đổi tương ứng. Hủy bỏ sẽ giữ nguyên đơn vị hiện tại.`, confirmLabel: "Chuyển đơn vị", onConfirm: () => void onChangeUserUnit(user.id, nextUnit) }); }} className="min-h-11 rounded-xl border border-[var(--app-color-border)] bg-white px-2"><option value="" disabled>{UNKNOWN_UNIT_NAME}</option>{CANONICAL_UNITS.map(item => <option key={item} value={item}>{item}</option>)}</select>}{canApproveAccounts && currentUser?.id !== user.id && <Button size="sm" variant="secondary" onClick={() => { const locking = user.accountStatus === AccountStatus.ACTIVE; setPendingConfirm({ title: locking ? `Tạm khóa tài khoản ${user.fullName}?` : `Mở khóa tài khoản ${user.fullName}?`, description: locking ? `${user.fullName} sẽ không đăng nhập được cho đến khi được mở khóa. Hủy bỏ sẽ giữ nguyên trạng thái tài khoản.` : `${user.fullName} sẽ chuyển sang trạng thái đang hoạt động và đăng nhập được ngay sau khi xác nhận. Hủy bỏ sẽ giữ nguyên trạng thái tài khoản.`, confirmLabel: locking ? "Tạm khóa" : "Mở khóa", danger: locking, onConfirm: () => void onUpdateUserStatus(user.id, locking ? AccountStatus.SUSPENDED : AccountStatus.ACTIVE) }); }}>{user.accountStatus === AccountStatus.ACTIVE ? "Tạm khóa" : "Mở khóa"}</Button>}</div>
    </article>)}</div> : <EmptyState title="Không tìm thấy quân số phù hợp" description="Điều chỉnh bộ lọc để xem danh sách." />}
    {pendingConfirm && <ConfirmDialog key={pendingConfirm.title} open title={pendingConfirm.title} description={pendingConfirm.description} confirmLabel={pendingConfirm.confirmLabel} cancelLabel="Hủy" danger={pendingConfirm.danger} onCancel={() => setPendingConfirm(null)} onConfirm={() => { const action = pendingConfirm.onConfirm; setPendingConfirm(null); action(); }} />}
  </section>;
}

