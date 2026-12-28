import React from "react";
import { Trophy } from "lucide-react";
import { AppCaption, AppHeading, AppText, EmptyState, Skeleton } from "../../ui";
import { UnitProgressItem } from "./dashboardTypes";
import { finiteMetric, metricText } from "./dashboardUtils";
import { formatViScore } from "../../../utils/display";
import { canonicalUnitName } from "../../../utils/unitCatalog";

interface TopUnitsPanelProps {
  loading: boolean;
  available: boolean;
  units: UnitProgressItem[];
  onSelect: (unit: UnitProgressItem) => void;
}

export default function TopUnitsPanel({ loading, available, units, onSelect }: TopUnitsPanelProps) {
  const ranked = [...units]
    .filter(unit => (finiteMetric(unit.completionDenominator)||0) > 0 && finiteMetric(unit.completionRate) !== undefined)
    .sort((a, b) => finiteMetric(b.completionRate)! - finiteMetric(a.completionRate)!)
    .slice(0, 5);

  return (
    <section className="pixel-surface p-4" id="top-units-panel">
      <div className="flex items-center justify-between gap-3">
        <div>
          <AppHeading level="h2" variant="title">Đơn vị theo tiến độ nhiệm vụ</AppHeading>
          <AppCaption>Sắp xếp theo tỷ lệ hoàn thành nhiệm vụ bắt buộc đến hạn, kèm tử số và mẫu số.</AppCaption>
        </div>
        <Trophy size={18} className="text-amber-500" />
      </div>

      {loading && <div className="mt-3 space-y-3"><Skeleton variant="list" /><Skeleton variant="list" /></div>}
      {!loading && !available && <EmptyState className="mt-3" title="Kho phân tích chưa sẵn sàng" description="Chưa thể tổng hợp tiến độ đơn vị." />}
      {!loading && available && ranked.length === 0 && <EmptyState className="mt-3" title="Chưa có nhiệm vụ đến hạn theo đơn vị" description="Danh sách sẽ hiển thị khi có nhiệm vụ bắt buộc đến hạn." />}

      {!loading && available && ranked.length > 0 && (
        <div className="mt-3 space-y-2">
          {ranked.map((unit, index) => (
            <button key={unit.unit} type="button" onClick={() => onSelect(unit)} className="flex min-h-14 w-full items-center gap-3 rounded-2xl bg-[var(--app-color-surface-soft)] p-3 text-left hover:bg-red-50/60 focus:outline-none focus:ring-2 focus:ring-red-700/20">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white font-extrabold text-[var(--app-color-brand-primary)]">{index + 1}</span>
              <div className="min-w-0 flex-1">
                <AppText weight="black" truncate>{canonicalUnitName(unit.unit)}</AppText>
                <AppCaption truncate>Hoàn thành {metricText(unit.completionNumerator)}/{metricText(unit.completionDenominator)} nhiệm vụ đến hạn ({metricText(unit.completionRate, "%")}) • Điểm trung bình {finiteMetric(unit.averageScore) !== undefined ? formatViScore(unit.averageScore) : "--"}</AppCaption>
              </div>
              <AppCaption className="shrink-0 font-bold">{metricText(unit.completionRate, "%")}</AppCaption>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
