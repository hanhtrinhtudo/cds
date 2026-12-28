import React from "react";
import { AccountStatus, User } from "../../../types";
import { AppCaption, AppHeading, Badge, Button, EmptyState } from "../../ui";
import { resolveUserUnitName } from "../../../utils/unitCatalog";
import { formatViDateTime } from "../../../utils/display";

export default function ApprovalQueue({ users, canApprove = false, onUpdateUserStatus }: { users: User[]; canApprove?: boolean; onUpdateUserStatus: (id: string, status: AccountStatus) => void }) {
  if (!canApprove) return <section className="pixel-surface-flat p-4"><AppHeading level="h2" variant="title">Không có quyền phê duyệt tài khoản</AppHeading><AppCaption>Chức năng này dành cho chính trị viên, lãnh đạo hoặc quản trị viên.</AppCaption></section>;
  const pending = users.filter(user => user.accountStatus === AccountStatus.PENDING);
  return <section className="space-y-3"><div><AppHeading level="h2" variant="title">Phê duyệt tài khoản</AppHeading><AppCaption>Chỉ sử dụng các thao tác trạng thái đã được hệ thống hỗ trợ.</AppCaption></div>{pending.length ? <div className="grid gap-2 lg:grid-cols-2">{pending.map(user => <article key={user.id} className="pixel-surface-flat p-3"><div className="flex items-start justify-between gap-2"><div><p className="font-extrabold">{user.fullName}</p><AppCaption>{user.email || user.id} · {resolveUserUnitName(user)}</AppCaption></div><Badge variant="pending">Chờ phê duyệt</Badge></div><AppCaption className="mt-2">Ngày tạo: {user.createdAt ? formatViDateTime(user.createdAt, "--") : "--"}</AppCaption><div className="mt-3 flex gap-2"><Button size="sm" variant="success" onClick={() => onUpdateUserStatus(user.id, AccountStatus.ACTIVE)}>Duyệt</Button><Button size="sm" variant="danger" onClick={() => onUpdateUserStatus(user.id, AccountStatus.REJECTED)}>Từ chối</Button></div></article>)}</div> : <EmptyState title="Không có tài khoản chờ phê duyệt" description="Danh sách sẽ cập nhật khi có đăng ký mới." />}</section>;
}

