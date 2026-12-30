import React from "react";
import { Medal } from "lucide-react";
import { AppCaption, AppHeading, AppText, EmptyState, Skeleton } from "../../ui";
import { LearnerSignal } from "./dashboardTypes";
import { finiteMetric, formatTime, metricText } from "./dashboardUtils";
import { formatViScore } from "../../../utils/display";
import { canonicalUnitName } from "../../../utils/unitCatalog";

interface TopLearnersPanelProps {
  loading: boolean;
  available: boolean;
  learners: LearnerSignal[];
  onSelect: (learner: LearnerSignal) => void;
}

export default function TopLearnersPanel({ loading, available, learners, onSelect }: TopLearnersPanelProps) {
  const ranked = learners
    .filter(item => finiteMetric(item.averageScore) !== undefined)
    .sort((a, b) => finiteMetric(b.averageScore)! - finiteMetric(a.averageScore)! || (finiteMetric(b.completedTopics)||0) - (finiteMetric(a.completedTopics)||0))
    .slice(0, 6);

  return (
    <section className="pixel-surface p-4" id="top-learners-panel">
      <div className="flex items-center justify-between gap-3">
        <div>
          <AppHeading level="h2" variant="title">Học viên có kết quả ôn tập</AppHeading>
          <AppCaption>Điểm ôn tập trung bình theo kỳ và đơn vị đã chọn, cùng định nghĩa với chỉ số Tổng quan và Báo cáo.</AppCaption>
        </div>
        <span aria-hidden="true" className="inline-flex"><Medal size={18} className="text-amber-500" /></span>
      </div>

      {loading && <div className="mt-3 space-y-3"><Skeleton variant="list" /><Skeleton variant="list" /></div>}
      {!loading && available && ranked.length === 0 && <EmptyState className="mt-3" title="Chưa có học viên có điểm ôn tập" description="Danh sách sẽ hiển thị khi có lượt ôn tập có điểm trong kỳ và đơn vị đã chọn." />}

      {!loading && available && ranked.length > 0 && (
        <div className="mt-3 space-y-2">
          {ranked.map((learner, index) => (
            <button key={learner.userId} type="button" onClick={() => onSelect(learner)} className="flex min-h-14 w-full items-center gap-3 rounded-[10px] bg-[var(--app-color-surface-soft)] p-3 text-left hover:bg-[var(--app-color-surface-soft)] focus:outline-none focus:ring-2 focus:ring-emerald-800/25">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white font-extrabold text-[var(--app-color-brand-primary)]">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <AppText weight="black" truncate>{learner.fullName}</AppText>
                <AppCaption>{canonicalUnitName(learner.unit)} • Điểm ôn tập trung bình {finiteMetric(learner.averageScore) !== undefined ? formatViScore(learner.averageScore) : "--"}{finiteMetric(learner.scoreCount) !== undefined ? ` (${metricText(learner.scoreCount)} lượt có điểm)` : ""}{finiteMetric(learner.completedTopics) !== undefined ? ` • Bài học đã hoàn thành (duy nhất) ${metricText(learner.completedTopics)}` : ""}</AppCaption>
              </div>
              <AppCaption className="shrink-0 text-right">{formatTime(learner.latestActivity)}</AppCaption>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
