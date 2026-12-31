import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { analyticsService, AnalyticsEventRecord, AnalyticsSummary } from "../../../services/analyticsService";
import { apiClient } from "../../../services/apiClient";
import { User, UserRole } from "../../../types";
import { Alert, AppCaption, AppHeading, Button, Chip } from "../../ui";
import { AdminCommandSection } from "../AdminCommandNav";
import CommandAlertsPanel from "./CommandAlertsPanel";
import CommandKpiGrid from "./CommandKpiGrid";
import DrillDownPanel from "./DrillDownPanel";
import RealtimeActivityFeed from "./RealtimeActivityFeed";
import TopLearnersPanel from "./TopLearnersPanel";
import UnitProgressPanel from "./UnitProgressPanel";
import { CommandDashboardFilters, DrillDownSelection, UnitProgressItem } from "./dashboardTypes";
import { buildOverviewRequestFilters, deriveAlerts, deriveKpis, deriveLearners, OverviewWork } from "./dashboardUtils";
import { militiaService } from "../../../services/militiaService";
import { educationQualityService } from "../../../services/educationQualityService";
import { canonicalUnitName, resolveUserUnitName } from "../../../utils/unitCatalog";
import { currentForceScopeUsers } from "../../../utils/adminDisplay";

export interface CommandDashboardProps {
  users: User[];
  progress?: any[];
  quizAttempts?: any[];
  onNavigateSection: (section: AdminCommandSection) => void;
  onOpenLearner?: (userId: string) => void;
  onOpenEvent?: (eventId: string, userId?: string) => void;
  onOpenRisk?: (riskId: string) => void;
}

const rangeOptions: Array<{ value: CommandDashboardFilters["range"]; label: string }> = [
  { value: "today", label: "Hôm nay" },
  { value: "7d", label: "7 ngày" },
  { value: "30d", label: "30 ngày" }
];

const emptySummary: AnalyticsSummary = {};

export default function CommandDashboard({ users, onNavigateSection, onOpenLearner, onOpenEvent, onOpenRisk }: CommandDashboardProps) {
  const [filters, setFilters] = useState<CommandDashboardFilters>({ range: "today", unit: "all" });
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AnalyticsSummary>(emptySummary);
  const [events, setEvents] = useState<AnalyticsEventRecord[]>([]);
  const [selection, setSelection] = useState<DrillDownSelection | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [work,setWork]=useState<OverviewWork>({});
  const [unitProgress,setUnitProgress]=useState<Array<{unit:string;completionNumerator?:number;completionDenominator?:number;completionRate?:number|null}>>([]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const token = apiClient.getAuthToken();
      setLoading(true);
      setError(null);

      if (!token) {
        if (!cancelled) {
          setAvailable(false);
          setLoading(false);
        }
        return;
      }

      try {
        // Root-cause UAT-114: no health preflight + duplicate summary/events sheet reads.
        // One summary call carries recentEvents; assignment/plan data load in parallel and
        // degrade independently instead of blanking the whole overview.
        const requestFilters = buildOverviewRequestFilters(filters);
        const [summaryResult,assignmentResult,recordsResult,eventsResult]=await Promise.allSettled([
          analyticsService.getAdminSummary(token,requestFilters),
          militiaService.getAssignmentReport(1,100),
          educationQualityService.loadRemoteRecords(),
          analyticsService.adminListEventsAll(token,{...requestFilters})
        ]);
        if(summaryResult.status==="rejected") throw summaryResult.reason;
        const nextSummary=summaryResult.value||emptySummary;
        const directory=new Map(users.flatMap(u=>[[u.id,u],[(u as any).username,u],[u.email,u]] as any));
        if(eventsResult.status==="rejected") throw eventsResult.reason;
        const nextEvents=eventsResult.value.map(event=>{const known:any=directory.get(event.userId)||directory.get(event.username||"");return known?{...event,userId:known.id,fullName:known.fullName,username:(known as any).username||known.email,unit:resolveUserUnitName(known)}:event;});
        const report:any=assignmentResult.status==="fulfilled"?assignmentResult.value:null;
        const records:any[]=recordsResult.status==="fulfilled"?recordsResult.value:[];
        const plans=records.filter(r=>r.type==="plan");
        if(!cancelled){setSummary(nextSummary);setEvents(nextEvents);setAvailable(true);setUnitProgress(Array.isArray(report?.byUnit)?report.byUnit:[]);setWork({participation:report?.participation,overdue:report?.overdue,incomplete:report?.incomplete,plansTotal:recordsResult.status==="fulfilled"?plans.length:undefined,plansActive:plans.filter(r=>["approved","active"].includes(r.status)).length,remediationNeeded:records.filter(r=>r.type==="remediation"&&!["completed","closed"].includes(r.status)).length||undefined});}
      } catch {
        if (!cancelled) {
          setAvailable(false);
          setError("Không thể tải dữ liệu tổng quan. Vui lòng thử lại.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => { cancelled = true; };
  }, [filters.range, filters.unit, filters.eventType, filters.search, reloadKey, users]);

  const units = useMemo<UnitProgressItem[]>(() => {
    const merged = new Map<string, UnitProgressItem>();
    (summary.units || []).forEach(unit => merged.set(canonicalUnitName(unit.unit), { ...unit, unit: canonicalUnitName(unit.unit) }));
    unitProgress.forEach(item => {
      const name = canonicalUnitName(item.unit);
      const numerator = Number(item.completionNumerator), denominator = Number(item.completionDenominator);
      const valid = Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0 && numerator >= 0 && numerator <= denominator;
      merged.set(name, { ...(merged.get(name) || { unit: name }), unit: name,
        completionNumerator: valid ? numerator : undefined,
        completionDenominator: valid ? denominator : undefined,
        completionRate: valid ? Math.round(numerator / denominator * 1000) / 10 : null });
    });
    return Array.from(merged.values());
  }, [summary.units, unitProgress]);
  // Learner rows derive from the same filtered event set as the KPIs;
  // quizAttempts/progress props are not a display source here (see
  // deriveLearners) so learner averages reconcile with the KPI/Báo cáo.
  const learners = useMemo(() => deriveLearners(events, users.filter(user => user.role === UserRole.MEMBER)), [events, users]);
  const kpis = useMemo(() => deriveKpis(summary, available, work, filters.range, events), [summary, available, work, filters.range, events]);
  const alerts = useMemo(() => deriveAlerts(summary, units, learners, available), [summary, units, learners, available]);

  const unitOptions = useMemo(() => {
    const names = new Set<string>();
    units.forEach(unit => { if (unit.unit) names.add(unit.unit); });
    events.forEach(event => { if (event.unit) names.add(event.unit); });
    return Array.from(names).sort((a, b) => a.localeCompare(b, "vi"));
  }, [events, units]);

  const openUnit = (unit: UnitProgressItem) => {
    setFilters(current => ({ ...current, unit: unit.unit || "all" }));
    setSelection({ mode: "unit", title: `Đơn vị: ${canonicalUnitName(unit.unit)}`, unit });
  };

  return (
    <div className="relative space-y-3" id="command-dashboard">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <AppHeading level="h1" variant="headingL">Tổng quan quản trị</AppHeading>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => setReloadKey(key => key + 1)} leftIcon={<RefreshCw size={16} />}>
          Làm mới
        </Button>
      </div>

      <section aria-label="Bộ lọc tổng quan">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {rangeOptions.map(option => (
              <Chip key={option.value} selected={filters.range === option.value} onClick={() => setFilters(current => ({ ...current, range: option.value }))}>
                {option.label}
              </Chip>
            ))}
          </div>
          <label className="flex min-h-11 items-center gap-2 rounded-2xl bg-[var(--app-color-surface-soft)] px-3">
            <AppCaption as="span" className="font-bold">Đơn vị</AppCaption>
            <select
              aria-label="Lọc tổng quan quản trị theo đơn vị"
              value={filters.unit}
              onChange={event => setFilters(current => ({ ...current, unit: event.target.value }))}
              className="min-h-11 bg-transparent text-bodyS font-bold outline-none focus-visible:ring-2 focus-visible:ring-[var(--app-color-brand-primary)]"
            >
              <option value="all">Tất cả đơn vị</option>
              {unitOptions.map(unit => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </label>
        </div>
      </section>

      {error && <Alert variant="warning" title="Dữ liệu tổng quan tạm thời chưa tải được" description={error} />}

      <CommandKpiGrid
        loading={loading}
        available={available}
        kpis={kpis}
        onSelect={kpi => setSelection({ mode: "kpi", title: kpi.label, kpiId: kpi.id, kpiDescription: kpi.description })}
      />

      <CommandAlertsPanel loading={loading} available={available} alerts={alerts} onSelect={alert => onOpenRisk ? onOpenRisk(alert.id) : setSelection({ mode: "kpi", title: alert.title, kpiId: alert.id, kpiDescription: alert.description })} />
      <UnitProgressPanel loading={loading} available={available} units={units} currentProfileCount={currentForceScopeUsers(users).length} onSelect={openUnit} />

        <TopLearnersPanel
          loading={loading}
          available={available}
          learners={learners}
          onSelect={learner => onOpenLearner ? onOpenLearner(learner.userId) : setSelection({ mode: "learner", title: `Học viên: ${learner.fullName}`, learner })}
        />

      <details className="pixel-surface p-3">
        <summary aria-label="Nhật ký hoạt động gần đây của tổng quan quản trị" className="flex min-h-11 cursor-pointer items-center text-sm font-bold">Nhật ký hoạt động gần đây</summary>
        <div className="mt-3">
          <RealtimeActivityFeed loading={loading} available={available} events={events} onSelect={event => event.userId && onOpenLearner ? onOpenLearner(event.userId) : onOpenEvent ? onOpenEvent(event.eventId, event.userId) : setSelection({ mode: "event", title: "Chi tiết hoạt động", event })} />
        </div>
      </details>
      <DrillDownPanel selection={selection} events={events} onClose={() => setSelection(null)} onOpenLearner={onOpenLearner} />
    </div>
  );
}
