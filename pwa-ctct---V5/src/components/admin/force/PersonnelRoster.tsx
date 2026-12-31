import React, { useMemo, useState } from "react";
import { AccountStatus, User, UserRole } from "../../../types";
import { AppCaption, Badge, Button, EmptyState } from "../../ui";
import { ForceSharedProps } from "./forceTypes";
import { roleLabel, statusLabel } from "./forceUtils";
import { permissionService } from "../../../services/permissionService";
import { CANONICAL_UNITS, UNKNOWN_UNIT_NAME, resolveUserUnitName } from "../../../utils/unitCatalog";
import { CANONICAL_ROLES, canonicalRole } from "../../../utils/roleCatalog";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { dedupeUsersByAccount } from "../../../utils/adminDisplay";
import PaginationControls, { pageView } from "../../ui/PaginationControls";

type PendingConfirm = { title: string; description?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void };

interface Props extends Pick<ForceSharedProps, "currentUser" | "users" | "units" | "onUpdateUserStatus" | "onChangeUserRole" | "onChangeUserUnit"> { onOpenProfile: (user: User) => void; }

export default function PersonnelRoster({ currentUser, users, units, onOpenProfile, onUpdateUserStatus, onChangeUserRole, onChangeUserUnit }: Props) {
  const canChangeRole = permissionService.canManageUsers(currentUser || null);
  const canApproveAccounts = permissionService.canApproveAccounts(currentUser || null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [query, setQuery] = useState(""); const [unit, setUnit] = useState("all"); const [role, setRole] = useState("all"); const [status, setStatus] = useState("all"); const [sort, setSort] = useState("name"); const [page, setPage] = useState(1);
  const unitName = (user: User) => resolveUserUnitName(user, units);
  const displayUsers = useMemo(() => dedupeUsersByAccount(users), [users]);
  const rows = useMemo(() => displayUsers.filter(user => {
    const text = `${user.fullName} ${user.email} ${unitName(user)}`.toLocaleLowerCase("vi");
    return (!query || text.includes(query.toLocaleLowerCase("vi"))) && (unit === "all" || unitName(user) === unit) && (role === "all" || canonicalRole(user.role) === role) && (status === "all" || String(user.accountStatus) === status);
  }).sort((a, b) => {
    if (sort === "unit") return unitName(a).localeCompare(unitName(b), "vi");
    if (sort === "status") return String(a.accountStatus).localeCompare(String(b.accountStatus));
    return a.fullName.localeCompare(b.fullName, "vi");
  }), [displayUsers, query, unit, role, status, sort]);
  const view = pageView(rows, page, 20);
  return <section className="space-y-3" aria-label="Danh sách tài khoản trong phạm vi quản lý">
    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.4fr)_minmax(190px,1fr)_minmax(180px,0.9fr)_minmax(200px,1fr)_130px]">
      <input value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} placeholder="Tìm tên, tài khoản, đơn vị" aria-label="Tìm quân số" className="min-h-11 min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-3" />
      <select aria-label="Lọc đơn vị" value={unit} onChange={e => { setUnit(e.target.value); setPage(1); }} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2"><option value="all">Tất cả đơn vị</option>{CANONICAL_UNITS.map(item => <option key={item} value={item}>{item}</option>)}<option value={UNKNOWN_UNIT_NAME}>{UNKNOWN_UNIT_NAME}</option></select>
      <select aria-label="Lọc vai trò" value={role} onChange={e => { setRole(e.target.value); setPage(1); }} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2"><option value="all">Tất cả vai trò</option>{CANONICAL_ROLES.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>
      <select aria-label="Lọc trạng thái" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2"><option value="all">Tất cả trạng thái</option>{Object.values(AccountStatus).map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</select><select aria-label="Sắp xếp" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }} className="min-h-11 w-full min-w-0 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2"><option value="name">Tên</option><option value="unit">Đơn vị</option><option value="status">Trạng thái</option></select>
    </div>
    <p className="text-sm font-semibold text-[var(--app-color-text-muted)]" role="status">Hiển thị {view.from}–{view.to}/{rows.length} tài khoản phù hợp bộ lọc (tổng {displayUsers.length}) trong phạm vi quản lý (mọi vai trò/đơn vị đã tải, đã khử trùng tài khoản; không phải quân số hiện tại theo hồ sơ lực lượng).</p>
    {rows.length ? <div className="grid gap-2 lg:grid-cols-2">{view.rows.map(user => <article key={user.id} className="pixel-surface-flat p-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="font-extrabold break-words">{user.fullName}</p><AppCaption>{(user as any).username || user.email || "Chưa cập nhật tài khoản"}</AppCaption></div><Badge variant={user.accountStatus === AccountStatus.ACTIVE ? "success" : user.accountStatus === AccountStatus.PENDING ? "pending" : "locked"}>{statusLabel(user.accountStatus)}</Badge></div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm"><div><AppCaption>Đơn vị</AppCaption><p className="font-semibold break-words">{unitName(user)}</p></div><div><AppCaption>Vai trò</AppCaption><p className="font-semibold">{roleLabel(user.role)}</p></div></div>
      <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="secondary" aria-label={`Xem hồ sơ ${user.fullName}`} onClick={() => onOpenProfile(user)}>Xem hồ sơ</Button><details className="w-full"><summary aria-label={`Thao tác thêm cho tài khoản ${user.fullName}`} className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Thao tác thêm</summary><div className="mt-2 flex flex-wrap gap-2">{canChangeRole && onChangeUserRole && currentUser?.id !== user.id && <select aria-label={`Đổi quyền ${user.fullName}`} value={canonicalRole(user.role) || UserRole.MEMBER} onChange={e => { const nextRole = e.target.value as UserRole; setPendingConfirm({ title: `Đổi vai trò ${user.fullName} thành ${roleLabel(nextRole)}?`, description: `Quyền truy cập của ${user.fullName} sẽ thay đổi theo vai trò ${roleLabel(nextRole)} ngay sau khi xác nhận. Hủy bỏ sẽ giữ nguyên vai trò hiện tại.`, confirmLabel: "Đổi vai trò", onConfirm: () => void onChangeUserRole(user.id, nextRole) }); }} className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2">{CANONICAL_ROLES.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}</select>}{currentUser?.role === UserRole.ADMIN && onChangeUserUnit && <select aria-label={`Đơn vị của ${user.fullName}`} value={unitName(user) === UNKNOWN_UNIT_NAME ? "" : unitName(user)} onChange={e => { const nextUnit = e.target.value; setPendingConfirm({ title: `Chuyển ${user.fullName} sang ${nextUnit}?`, description: `${user.fullName} sẽ chuyển từ ${unitName(user)} sang ${nextUnit}; phạm vi quản lý và báo cáo theo đơn vị sẽ thay đổi tương ứng. Hủy bỏ sẽ giữ nguyên đơn vị hiện tại.`, confirmLabel: "Chuyển đơn vị", onConfirm: () => void onChangeUserUnit(user.id, nextUnit) }); }} className="min-h-11 rounded-[9px] border border-[var(--app-color-border)] bg-white px-2"><option value="" disabled>{UNKNOWN_UNIT_NAME}</option>{CANONICAL_UNITS.map(item => <option key={item} value={item}>{item}</option>)}</select>}{canApproveAccounts && currentUser?.id !== user.id && <Button size="sm" aria-label={`${user.accountStatus === AccountStatus.ACTIVE ? "Tạm khóa" : "Mở khóa"} tài khoản ${user.fullName}`} variant={user.accountStatus === AccountStatus.ACTIVE ? "dangerOutline" : "secondary"} onClick={() => { const locking = user.accountStatus === AccountStatus.ACTIVE; setPendingConfirm({ title: locking ? `Tạm khóa tài khoản ${user.fullName}?` : `Mở khóa tài khoản ${user.fullName}?`, description: locking ? `${user.fullName} sẽ không đăng nhập được cho đến khi được mở khóa. Hủy bỏ sẽ giữ nguyên trạng thái tài khoản.` : `${user.fullName} sẽ chuyển sang trạng thái đang hoạt động và đăng nhập được ngay sau khi xác nhận. Hủy bỏ sẽ giữ nguyên trạng thái tài khoản.`, confirmLabel: locking ? "Tạm khóa" : "Mở khóa", danger: locking, onConfirm: () => void onUpdateUserStatus(user.id, locking ? AccountStatus.SUSPENDED : AccountStatus.ACTIVE) }); }}>{user.accountStatus === AccountStatus.ACTIVE ? "Tạm khóa" : "Mở khóa"}</Button>}</div></details></div>
    </article>)}</div> : <EmptyState title="Không tìm thấy tài khoản phù hợp" />}
    <PaginationControls {...view} label="tài khoản" onPageChange={setPage} />
    {pendingConfirm && <ConfirmDialog key={pendingConfirm.title} open title={pendingConfirm.title} description={pendingConfirm.description} confirmLabel={pendingConfirm.confirmLabel} cancelLabel="Hủy" danger={pendingConfirm.danger} onCancel={() => setPendingConfirm(null)} onConfirm={() => { const action = pendingConfirm.onConfirm; setPendingConfirm(null); action(); }} />}
  </section>;
}

