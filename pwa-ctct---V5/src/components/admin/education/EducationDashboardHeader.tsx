import React from "react";
import { Badge } from "../../ui";
import { EducationDashboardSpec } from "./educationTypes";

interface EducationDashboardHeaderProps { spec: EducationDashboardSpec; }

export default function EducationDashboardHeader({ spec }: EducationDashboardHeaderProps) {
  if (spec.loading || spec.analyticsAvailable) return null;
  return <Badge variant="warning" className="w-fit">{spec.badge}</Badge>;
}
