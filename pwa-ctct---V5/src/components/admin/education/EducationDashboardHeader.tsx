import React from "react";
import { AppHeading, Badge } from "../../ui";
import { EducationDashboardSpec } from "./educationTypes";

interface EducationDashboardHeaderProps { spec: EducationDashboardSpec; }

export default function EducationDashboardHeader({ spec }: EducationDashboardHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <AppHeading level="h2" variant="headingL" className="leading-tight">{spec.title}</AppHeading>
      {spec.loading
        ? <Badge variant="info" className="w-fit shrink-0">Đang tải dữ liệu phân tích…</Badge>
        : !spec.analyticsAvailable && <Badge variant="warning" className="w-fit shrink-0">{spec.badge}</Badge>}
    </div>
  );
}
