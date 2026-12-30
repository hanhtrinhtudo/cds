import { AnalyticsEventRecord, AnalyticsSummary } from "../../../services/analyticsService";
import { User } from "../../../types";
import { CommandAlert, CommandKpi, LearnerSignal, UnitProgressItem, WidgetTone } from "./dashboardTypes";
import { canonicalUnitName, resolveUserUnitName } from "../../../utils/unitCatalog";
import { aggregatePracticeEvents } from "../../../utils/practiceStats";
import { ACTIVITY_TYPE_LABELS, activityResourceLabel, activityTypeLabel } from "../../../utils/statusLabels";
import { formatViDateTime, formatViNumber, formatViPercent } from "../../../utils/display";

/** Nhãn loại hoạt động lấy từ ánh xạ tập trung; khóa giữ dạng mã gốc để tương thích nơi gọi cũ. */
export const eventTypeLabel: Record<string, string> = Object.fromEntries(
  Object.entries(ACTIVITY_TYPE_LABELS).map(([code, label]) => [code.toUpperCase(), label])
);

export const finiteMetric = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};
export const metricText = (value: unknown, suffix = ""): string => {
  const number = finiteMetric(value);
  if (number !== undefined) return suffix === "%" ? formatViPercent(number, 1) : `${formatViNumber(number, 1)}${suffix}`;
  if (typeof value === "string" && value.trim() && !/^(nan|infinity|-infinity)$/i.test(value.trim())) return `${value.replace(/(\d)\.(\d)/g, "$1,$2")}${suffix}`;
  return "--";
};
export const eventLabel = (eventType?: string): string => activityTypeLabel(eventType);
// Historical resourceTitle values are display-mapped only; stored history is unchanged.
// Mã chuyên mục/metadata thô (vd "news") ánh xạ tiếng Việt, mã lạ -> "Chưa xác định".
export const resourceTitleLabel = (value?: string): string => activityResourceLabel(value);
export const buildOverviewRequestFilters = (filters:{range:"today"|"7d"|"30d";unit:string;eventType?:string;search?:string}) => ({range:filters.range,unit:filters.unit==="all"?undefined:filters.unit,eventType:filters.eventType,query:filters.search,limit:100});

export const formatTime = (value?: string): string => {
  if (!value) return "";
  return formatViDateTime(value, "");
};

export const unitStatus = (unit: UnitProgressItem): { label: string; tone: WidgetTone } => {
  const completion = finiteMetric(unit.completionRate);
  const denominator = finiteMetric(unit.completionDenominator);
  if (completion === undefined || !denominator) return { label: "Chưa có dữ liệu", tone: "neutral" };
  if (completion >= 80) return { label: "Đạt tiến độ", tone: "good" };
  if (completion >= 50) return { label: "Cần đôn đốc", tone: "warning" };
  return { label: "Cần hỗ trợ", tone: "danger" };
};

export const toneBadgeVariant = (tone: WidgetTone): "neutral" | "success" | "warning" | "danger" => {
  if (tone === "good") return "success";
  if (tone === "warning") return "warning";
  if (tone === "danger") return "danger";
  return "neutral";
};

export interface OverviewWork { participation?:{numerator:number;denominator:number;rate:number|null}; overdue?:number; incomplete?:number; plansActive?:number; plansTotal?:number; remediationNeeded?:number; }
/**
 * Overview KPI labels/definitions mirror Báo cáo (buildUnifiedReport) so the
 * two screens reconcile at the same period/scope — display only, the stats
 * definitions themselves are unchanged:
 * - practice: valid unique scored QUIZ_SUBMIT only (aggregatePracticeEvents),
 *   labelled "Điểm ôn tập trung bình" / "Lượt ôn tập có điểm" as in Báo cáo;
 * - login: distinct people who logged in within the selected range
 *   ("Người đã đăng nhập", lượt in the description), not today-only when a
 *   7/30-day range is selected;
 * - lessons: unique completions ("Bài học đã hoàn thành (duy nhất)") with the
 *   raw MARK_COMPLETE event count in the description, as in Báo cáo;
 * - plans: numerator is Báo cáo's "Đã phê duyệt / đang thực hiện" status set,
 *   but the denominator is every registered plan (Overview has no plan
 *   period filter) while Báo cáo's denominator is "Kế hoạch trong kỳ" — the
 *   description states this instead of implying the same fraction.
 * Without the event set (legacy summary fallback) labels say exactly what the
 * summary counts (today-only login, completion events), never the Báo cáo
 * definition the value does not follow.
 */
export const deriveKpis = (summary: AnalyticsSummary, available: boolean, work: OverviewWork = {}, range: "today"|"7d"|"30d" = "today", events?: AnalyticsEventRecord[]): CommandKpi[] => {
  const practice = events ? aggregatePracticeEvents(events) : null;
  const rangeLabel = range === "today" ? "hôm nay" : range === "7d" ? "7 ngày qua" : "30 ngày qua";
  const numerator=finiteMetric(work.participation?.numerator), denominator=finiteMetric(work.participation?.denominator);
  const rate=denominator&&numerator!==undefined?numerator/denominator*100:undefined;
  const overdue=finiteMetric(work.overdue), averageScore=practice ? (practice.average ?? undefined) : finiteMetric(summary.averageScore);
  const weakLearners=finiteMetric(work.remediationNeeded)??finiteMetric(summary.weakLearners);
  const plansTotal=finiteMetric(work.plansTotal), plansActive=finiteMetric(work.plansActive);
  const loginEvents=events ? events.filter(event => event.eventType === "LOGIN") : null;
  const loggedInPeople=loginEvents
    ? new Set(loginEvents.map(event => String(event.userId || event.username || "")).filter(Boolean)).size
    : finiteMetric(summary.loggedInToday);
  const completionEvents=events ? events.filter(event => event.eventType === "MARK_COMPLETE") : null;
  const uniqueCompletions=completionEvents
    ? new Set(completionEvents.map(event => `${event.userId || event.username || ""}:${event.resourceId || ""}`)).size
    : undefined;
  return [
    { id:"participation",label:"Hoàn thành nhiệm vụ đến hạn",value:rate===undefined?null:`${numerator}/${denominator} (${formatViPercent(rate, 1)})`,tone:rate===undefined?"neutral":rate>=80?"good":rate>=50?"warning":"danger",description:"Nhiệm vụ bắt buộc đến hạn đã hoàn thành hợp lệ trên tổng nhiệm vụ đến hạn."},
    { id:"overdue",label:"Nhiệm vụ quá hạn",value:overdue,tone:overdue===undefined?"neutral":overdue>0?"danger":"good",description:"Cần đôn đốc hoặc xem xét miễn, hoãn, học tương đương."},
    { id:"averageScore",label:"Điểm ôn tập trung bình",value:averageScore,tone:averageScore===undefined?"neutral":averageScore>=6.6?"good":"warning",description:`${practice ? `Từ ${practice.count} lượt ôn tập có điểm` : "Lượt ôn tập có điểm"} ${rangeLabel} trong phạm vi đơn vị đã chọn, cùng định nghĩa với Báo cáo; không phải kết quả kiểm tra chính thức, tách riêng thi thử.`},
    { id:"weakLearners",label:"Học viên cần ôn tập, bồi dưỡng",value:weakLearners,tone:weakLearners===undefined?"neutral":weakLearners>0?"warning":"good",description:"Dựa trên kết quả dưới ngưỡng hoặc nhiệm vụ chưa hoàn thành."},
    completionEvents
      ? { id:"completedToday",label:"Bài học đã hoàn thành (duy nhất)",value:uniqueCompletions,tone:"good" as const,description:`${completionEvents.length} sự kiện ghi nhận ${rangeLabel} trong phạm vi đơn vị đã chọn; đếm duy nhất theo người và bài học, cùng định nghĩa với Báo cáo.`}
      : { id:"completedToday",label:"Sự kiện hoàn thành bài học",value:finiteMetric(summary.completedTopics),tone:"good" as const,description:"Số sự kiện ghi nhận hoàn thành; khác chỉ số bài học hoàn thành duy nhất trong Báo cáo khi một bài được ghi nhận nhiều lần."},
    { id:"submissions",label:"Lượt ôn tập có điểm",value:practice ? practice.count : finiteMetric(summary.quizSubmissions),tone:"neutral",description:`Lượt ôn tập duy nhất có điểm ${rangeLabel}, cùng định nghĩa với Báo cáo; số lượt, không phải số người.`},
    { id:"plans",label:"Kế hoạch đã phê duyệt / đang thực hiện",value:plansTotal===undefined?null:`${plansActive||0}/${plansTotal}`,tone:"neutral",description:"Tử số theo trạng thái đã phê duyệt/đang thực hiện như Báo cáo; mẫu số là tổng kế hoạch đã đăng ký, không lọc theo kỳ Tổng quan. Báo cáo dùng mẫu số kế hoạch trong kỳ đã chọn nên hai mẫu số có thể khác nhau."},
    loginEvents
      ? { id:"loggedInToday",label:"Người đã đăng nhập",value:loggedInPeople,tone:"neutral" as const,description:`Đếm theo người ${rangeLabel} trong phạm vi đơn vị đã chọn (${loginEvents.length} lượt đăng nhập), cùng định nghĩa với Báo cáo. Chỉ là thông tin tham khảo.`}
      : { id:"loggedInToday",label:"Người đã đăng nhập hôm nay",value:loggedInPeople,tone:"neutral" as const,description:`Đếm theo người hôm nay, không theo lượt${finiteMetric(summary.loginEventsToday)!==undefined?` (${finiteMetric(summary.loginEventsToday)} lượt đăng nhập)`:""}. Chỉ là thông tin tham khảo.`}
  ];
};
/**
 * Learner rows on Tổng quan use the SAME display source as the practice KPI
 * and Báo cáo: the range/unit-filtered analytics events, aggregated by
 * aggregatePracticeEvents (valid unique scored QUIZ_SUBMIT only). Merging
 * quizAttempts/progress rows from other scopes (review-pack derivations,
 * all-time progress, attempts outside the selected range or with no valid
 * timestamp/score range) made a learner show 0/10 while the KPI showed
 * 5,88/10 from the event set — the two numbers could not reconcile.
 * Completed lessons likewise count unique MARK_COMPLETE resources within
 * the selected range, matching "Bài học đã hoàn thành (duy nhất)".
 */
export const deriveLearners = (events: AnalyticsEventRecord[], users: User[]): LearnerSignal[] => {
  const map = new Map<string, LearnerSignal>();
  const directory=new Map(users.flatMap(u=>[[u.id,u],[(u as any).username,u],[u.email,u]] as any));
  const resolve = (rawId: unknown) => {
    const known:any=directory.get(String(rawId || ""));
    return { known, key: known?.id || String(rawId || "") };
  };
  events.forEach(event => { const { known, key } = resolve(event.userId || event.username);
    if (!key) return;
    const existing = map.get(key);
    const next: LearnerSignal = existing || {
      userId: key,
      username: known?.username || known?.email || event.username,
      fullName: known?.fullName || event.fullName || event.username || "Học viên",
      unit: canonicalUnitName(known ? resolveUserUnitName(known) : event.unit),
      activityCount: 0
    };
    next.activityCount += 1;
    if (event.createdAt && (!next.latestActivity || Date.parse(event.createdAt) > Date.parse(next.latestActivity))) next.latestActivity = event.createdAt;
    if (event.eventType === "MARK_COMPLETE") { const done = ((next as any).completedTopicIds ||= new Set<string>()); done.add(event.resourceId || ""); next.completedTopics = done.size; }
    map.set(key, next);
  });
  const practice = aggregatePracticeEvents(events);
  practice.byUser.forEach((g, id) => { const { known, key } = resolve(id);
    let item=map.get(key) || map.get(id);
    if(!item){item={userId:key,username:known?.username||known?.email,fullName:known?.fullName||"Học viên",unit:canonicalUnitName(known ? resolveUserUnitName(known) : undefined),activityCount:0};map.set(key,item);}
    item.scoreCount=g.count; item.averageScore=g.average ?? undefined; });
  users.forEach(user => {
    if (map.has(user.id)) return;
    map.set(user.id, {
      userId: user.id,
      username: user.email,
      fullName: user.fullName,
      unit: resolveUserUnitName(user),
      activityCount: 0
    });
  });
  return Array.from(map.values())
    .filter(item => item.activityCount > 0 || finiteMetric(item.averageScore) !== undefined || finiteMetric(item.completedTopics) !== undefined)
    .sort((a,b)=>(finiteMetric(a.averageScore)??99)-(finiteMetric(b.averageScore)??99)||b.activityCount-a.activityCount)
    .slice(0, 8);
};

export const deriveAlerts = (summary: AnalyticsSummary, units: UnitProgressItem[], learners: LearnerSignal[], available: boolean): CommandAlert[] => {
  if (!available) return [];
  const alerts: CommandAlert[] = [];
  const weakLearners = finiteMetric(summary.weakLearners) || 0;
  if (weakLearners > 0) {
    alerts.push({
      id: "weak-learners",
      severity: weakLearners > 5 ? "danger" : "warning",
      title: "Học viên cần hỗ trợ",
      description: `${weakLearners} học viên có kết quả cần ôn tập, bồi dưỡng trong phạm vi đã chọn.`,
      scope: "user",
      recommendedAction: "Xem danh sách học viên và nhắc ôn tập phù hợp."
    });
  }
  units.filter(unit => (finiteMetric(unit.completionDenominator)||0) > 0 && finiteMetric(unit.completionRate) !== undefined && finiteMetric(unit.completionRate)! < 50).slice(0, 3).forEach(unit => {
    alerts.push({
      id: `slow-${unit.unit}`,
      severity: "warning",
      title: "Đơn vị chậm tiến độ",
      description: `${canonicalUnitName(unit.unit)} hoàn thành ${metricText(unit.completionNumerator)}/${metricText(unit.completionDenominator)} nhiệm vụ bắt buộc đến hạn (${metricText(unit.completionRate, "%")}).`,
      scope: "unit",
      recommendedAction: "Kiểm tra kế hoạch học tập và phân công đôn đốc."
    });
  });
  learners.filter(item => item.activityCount === 0).slice(0, 2).forEach(item => {
    alerts.push({
      id: `inactive-${item.userId}`,
      severity: "info",
      title: "Cần kiểm tra mức độ tham gia",
      description: `${item.fullName} chưa có hoạt động học tập trong dữ liệu gần đây.`,
      scope: "user",
      recommendedAction: "Xác minh tài khoản và hướng dẫn truy cập nếu cần."
    });
  });
  return alerts.slice(0, 6);
};
