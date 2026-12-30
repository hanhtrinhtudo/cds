import React, { useEffect, useMemo, useState } from "react";
import { Chip } from "../../ui";
import EducationDashboardLayout from "./EducationDashboardLayout";
import { EducationDashboardId } from "./educationTypes";
import { buildEducationDashboardSpecs } from "./educationUtils";
import { AdminPanelProps } from "../../AdminPanel";
import { apiClient } from "../../../services/apiClient";
import { analyticsService } from "../../../services/analyticsService";

type PoliticalEducationCenterProps = Pick<
  AdminPanelProps,
  "users" | "topics" | "exams" | "questions"
>;

type EducationRange = "today" | "7d" | "30d";

const tabLabels: Record<EducationDashboardId, string> = {
  learning: "Tiến độ học",
  exam: "Luyện tập",
  review: "Ôn tập",
  ai: "Trợ lý học tập",
  news: "Tin tức"
};

const rangeLabels: Array<{ id: EducationRange; label: string }> = [
  { id: "today", label: "Hôm nay" },
  { id: "7d", label: "7 ngày" },
  { id: "30d", label: "30 ngày" }
];

export default function PoliticalEducationCenter({
  users,
  topics,
  exams,
  questions
}: PoliticalEducationCenterProps) {
  const [active, setActive] = useState<EducationDashboardId>("learning");
  const [range, setRange] = useState<EducationRange>("7d");
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsAvailable, setAnalyticsAvailable] = useState(false);
  const [analyticsEvents, setAnalyticsEvents] = useState<any[]>([]);
  const [analyticsSummary, setAnalyticsSummary] = useState<any>(null);

  useEffect(() => {
    let cancelled = false;

    const loadAnalytics = async () => {
      const token = apiClient.getAuthToken();

      if (!token) {
        setAnalyticsAvailable(false);
        setAnalyticsEvents([]);
        setAnalyticsSummary(null);
        return;
      }

      setAnalyticsLoading(true);

      try {
        // Cùng nguồn sự kiện máy chủ với Tổng quan/Báo cáo; không health
        // preflight và không đọc summary trùng lặp (specs chỉ dùng events).
        const events = await analyticsService.adminListEventsAll(token, { range });

        if (!cancelled) {
          setAnalyticsAvailable(true);
          setAnalyticsSummary(null);
          setAnalyticsEvents(Array.isArray(events) ? events : []);
        }
      } catch {
        if (!cancelled) {
          setAnalyticsAvailable(false);
          setAnalyticsEvents([]);
          setAnalyticsSummary(null);
        }
      } finally {
        if (!cancelled) setAnalyticsLoading(false);
      }
    };

    void loadAnalytics();

    return () => {
      cancelled = true;
    };
  }, [range]);

  const specs = useMemo(
    () =>
      buildEducationDashboardSpecs({
        users,
        topics,
        exams,
        questions,
        analyticsLoading,
        analyticsAvailable,
        analyticsEvents,
        analyticsSummary,
        range
      }),
    [
      users,
      topics,
      exams,
      questions,
      analyticsLoading,
      analyticsAvailable,
      analyticsEvents,
      analyticsSummary,
      range
    ]
  );

  const activeSpec = specs.find(spec => spec.id === active) || specs[0];

  return (
    <section className="space-y-4" id="political-education-center">
      <div className="space-y-2">
        <div
          className="no-scrollbar flex items-stretch gap-2 overflow-x-auto pb-1"
          role="group" aria-label="Nội dung theo dõi"
        >
          {specs.map(spec => (
            <Chip
              key={spec.id}
              selected={active === spec.id}
              onClick={() => setActive(spec.id)}
            >
              {tabLabels[spec.id]}
            </Chip>
          ))}
        </div>

        <div
          className="no-scrollbar flex items-stretch gap-2 overflow-x-auto pb-1"
          aria-label="Khoảng thời gian phân tích"
        >
          {rangeLabels.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={range === item.id}
              onClick={() => setRange(item.id)}
              className={`inline-flex min-h-[52px] shrink-0 items-center justify-center rounded-[9px] px-3.5 text-center text-sm font-extrabold leading-snug ${
                range === item.id
                  ? "bg-[var(--app-color-brand-primary)] text-white"
                  : "border border-[var(--app-color-border)] bg-[var(--app-color-surface)] text-[var(--app-color-text-secondary)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <EducationDashboardLayout spec={activeSpec} />
    </section>
  );
}