import React from "react";
import { AccountStatus } from "../../../types";
import { AppCaption, Skeleton } from "../../ui";
import { ForceSharedProps } from "./forceTypes";
import { currentForceScopeUsers, dedupeUsersByAccount } from "../../../utils/adminDisplay";

interface Props extends Pick<ForceSharedProps, "users" | "units"> { activityToday?: number; analyticsLoading?: boolean; analyticsAvailable?: boolean; }

export default function ForceOverview({ users: rawUsers, activityToday, analyticsLoading, analyticsAvailable }: Props) {
  // One account definition for every number on this screen: deduped accounts
  // in management scope (all roles/units in the loaded list). Current force
  // strength is a different definition and is labelled separately below.
  const users = dedupeUsersByAccount(rawUsers);
  const active = users.filter(user => user.accountStatus === AccountStatus.ACTIVE).length;
  const pending = users.filter(user => user.accountStatus === AccountStatus.PENDING).length;
  const locked = users.filter(user => [AccountStatus.SUSPENDED, AccountStatus.REJECTED].includes(user.accountStatus)).length;
  const currentStrength = currentForceScopeUsers(rawUsers).length;
  const metrics: Array<[string, React.ReactNode, string]> = [
    ["Tài khoản trong phạm vi quản lý", users.length, "Toàn bộ vai trò/đơn vị trong danh sách đã tải, đã khử trùng tài khoản"],
    ["Tài khoản đang hoạt động", active, "Cùng phạm vi tài khoản ở trên"],
    ["Tài khoản chờ phê duyệt", pending, "Cùng phạm vi tài khoản ở trên"],
    ["Tài khoản bị khóa/tạm khóa", locked, "Cùng phạm vi tài khoản ở trên"],
    ["Có hoạt động hôm nay", analyticsLoading ? null : analyticsAvailable ? (activityToday ?? "Chưa tải được") : "Chưa tải được",
      analyticsLoading ? "Đang tải hoạt động hôm nay" : analyticsAvailable ? "Người có hoạt động trong ngày" : "Chưa tải được hoạt động hôm nay; không phải 0"],
  ];
  return <section aria-label="Tổng quan lực lượng">
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">{metrics.map(([label, value, note]) => (
      <div key={label} className="pixel-surface-flat p-3">
        <AppCaption>{label}</AppCaption>
        {value === null ? <Skeleton variant="line" /> : <p className="mt-1 text-xl font-extrabold">{value}</p>}
        <p className="mt-1 text-caption font-semibold text-[var(--app-color-text-muted)]">{note}</p>
      </div>))}
    </div>
    <p className="mt-2 rounded-[9px] bg-[var(--app-color-surface-soft)] p-3 text-sm font-semibold">
      Quân số hiện tại Ban CHQS xã Yên Thế theo hồ sơ lực lượng (đang phục vụ + tạm vắng, loại đã ra khỏi lực lượng): {currentStrength} người.
      Số tài khoản ở trên gồm cả vai trò quản lý và tài khoản ngoài quân số hiện tại nên hai số không thay thế cho nhau. Số hồ sơ này cũng khác mẫu số quân số kế hoạch/danh sách đơn vị ở Tổng quan; hai phạm vi không đối chiếu trực tiếp.
    </p>
  </section>;
}
