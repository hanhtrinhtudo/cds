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
      {spec.loading ? null : (<>
        <EducationTrendPanel analyticsAvailable={spec.analyticsAvailable} items={spec.trends} />
        <EducationRankingPanel analyticsAvailable={spec.analyticsAvailable} items={spec.rankings} />
        <EducationRecentActivity analyticsAvailable={spec.analyticsAvailable} items={spec.activities} />
      </>)}
    </div>
  );
}
