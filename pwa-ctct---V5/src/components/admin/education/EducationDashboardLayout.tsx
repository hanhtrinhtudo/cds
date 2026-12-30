import React from "react";
import EducationDashboardHeader from "./EducationDashboardHeader";
import EducationKpiGrid from "./EducationKpiGrid";
import EducationRankingPanel from "./EducationRankingPanel";
import EducationRecentActivity from "./EducationRecentActivity";
import EducationTrendPanel from "./EducationTrendPanel";
import { EducationDashboardSpec } from "./educationTypes";

interface EducationDashboardLayoutProps {
  spec: EducationDashboardSpec;
}

export default function EducationDashboardLayout({ spec }: EducationDashboardLayoutProps) {
  return (
    <div className="space-y-4" id={`education-dashboard-${spec.id}`}>
      <EducationDashboardHeader spec={spec} />
      <EducationKpiGrid loading={spec.loading} items={spec.kpis} />
      {spec.loading ? (
        <p role="status" className="rounded-[var(--app-radius-card)] bg-[var(--app-color-surface)] p-4 text-sm font-semibold ring-1 ring-[var(--app-color-border)]">
          Đang tải dữ liệu phân tích… Số liệu và trạng thái trống chỉ hiển thị sau khi tải xong.
        </p>
      ) : (<>
        <EducationTrendPanel analyticsAvailable={spec.analyticsAvailable} items={spec.trends} />
        <EducationRankingPanel analyticsAvailable={spec.analyticsAvailable} items={spec.rankings} />
        <EducationRecentActivity analyticsAvailable={spec.analyticsAvailable} items={spec.activities} />
      </>)}
    </div>
  );
}
