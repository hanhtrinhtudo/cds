import React from "react";
import { AccountStatus } from "../../../types";
import { AppCaption, Skeleton } from "../../ui";
import { ForceSharedProps } from "./forceTypes";

interface Props extends Pick<ForceSharedProps, "users" | "units"> { activityToday?: number; analyticsLoading?: boolean; analyticsAvailable?: boolean; }

export default function ForceOverview({ users: rawUsers, activityToday, analyticsLoading, analyticsAvailable }: Props) {
  const seen=new Set<string>(); const users=rawUsers.filter(u=>u.id&&!seen.has(u.id)&&seen.add(u.id));
  const active = users.filter(user => user.accountStatus === AccountStatus.ACTIVE).length;
  const pending = users.filter(user => user.accountStatus === AccountStatus.PENDING).length;
  const locked = users.filter(user => [AccountStatus.SUSPENDED, AccountStatus.REJECTED].includes(user.accountStatus)).length;
  const metrics = [
    ["Tổng quân số/tài khoản", users.length], ["Đang hoạt động", active],
    ["Chờ phê duyệt", pending], ["Bị khóa/tạm khóa", locked],
    ["Có hoạt động hôm nay", analyticsAvailable ? (activityToday ?? "--") : "--"]
  ];
  return <section aria-label="Tổng quan lực lượng">
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">{metrics.map(([label, value]) => <div key={String(label)} className="pixel-surface-flat p-3"><AppCaption>{label}</AppCaption>{analyticsLoading && label === "Có hoạt động hôm nay" ? <Skeleton variant="line" /> : <p className="mt-1 text-xl font-extrabold">{value}</p>}</div>)}</div>
  </section>;
}

