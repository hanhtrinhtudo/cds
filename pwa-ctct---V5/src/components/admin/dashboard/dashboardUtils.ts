import { AnalyticsEventRecord, AnalyticsSummary } from "../../../services/analyticsService";
import { User } from "../../../types";
import { CommandAlert, CommandKpi, LearnerSignal, UnitProgressItem, WidgetTone } from "./dashboardTypes";
import { canonicalUnitName, resolveUserUnitName } from "../../../utils/unitCatalog";
import { aggregatePracticeEvents } from "../../../utils/practiceStats";

export const eventTypeLabel: Record<string, string> = {
  LOGIN: "Đăng nhập",
  LOGOUT: "Đăng xuất",
  APP_OPEN: "Mở ứng dụng",
  TAB_OPEN: "Mở chuyên mục",
  OPEN_TOPIC: "Mở chuyên đề",
  OPEN_DOCUMENT: "Mở tài liệu",
  READ_PROGRESS: "Cập nhật tiến độ",
  MARK_COMPLETE: "Hoàn thành bài học",
  BOOKMARK_ADD: "Lưu bài học",
  BOOKMARK_REMOVE: "Bỏ lưu bài học",
  QUIZ_START: "Bắt đầu ôn tập",
  QUIZ_SUBMIT: "Nộp bài",
  REVIEW_OPEN: "Xem lại đáp án",
  REVIEW_COMPLETE: "Hoàn thành xem lại",
  NEWS_VIEW: "Xem tin",
  AI_OPEN: "Mở trợ lý học tập",
  AI_PROMPT: "Hỏi trợ lý học tập",
  AI_RESPONSE: "Trợ lý học tập phản hồi",
  PROFILE_OPEN: "Mở hồ sơ",
  RESULTS_OPEN: "Mở kết quả",
  ADMIN_OPEN: "Mở quản trị",
  ADMIN_VIEW_USER: "Xem học viên",
  ADMIN_VIEW_REPORT: "Xem báo cáo"
};

export const finiteMetric = (value: unknown): number | undefined => {
  if (value === null || value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};
export const metricText = (value: unknown, suffix = ""): string => {
  const number = finiteMetric(value);
  if (number !== undefined) return `${Number.isInteger(number) ? number : number.toFixed(1)}${suffix}`;
  if (typeof value === "string" && value.trim() && !/^(nan|infinity|-infinity)$/i.test(value.trim())) return `${value}${suffix}`;
  return "--";
};
export const eventLabel = (eventType?: string): string => eventTypeLabel[String(eventType || "")] || "Hoạt động học tập";
// Historical resourceTitle values are display-mapped only; stored history is unchanged.
export const resourceTitleLabel = (value?: string): string => ({ ranking: "Xếp hạng", exams: "Kiểm tra" } as Record<string,string>)[String(value || "").trim().toLowerCase()] || String(value || "");
export const buildOverviewRequestFilters = (filters:{range:"today"|"7d"|"30d";unit:string;eventType?:string;search?:string}) => ({range:filters.range,unit:filters.unit==="all"?undefined:filters.unit,eventType:filters.eventType,query:filters.search,limit:100});

export const formatTime = (value?: string): string => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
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
export const deriveKpis = (summary: AnalyticsSummary, available: boolean, work: OverviewWork = {}, range: "today"|"7d"|"30d" = "today", events?: AnalyticsEventRecord[]): CommandKpi[] => {
  const practice = events ? aggregatePracticeEvents(events) : null;
  const rangeLabel = range === "today" ? "hôm nay" : range === "7d" ? "7 ngày qua" : "30 ngày qua";
  const numerator=finiteMetric(work.participation?.numerator), denominator=finiteMetric(work.participation?.denominator);
  const rate=denominator&&numerator!==undefined?numerator/denominator*100:undefined;
  const overdue=finiteMetric(work.overdue), averageScore=practice ? (practice.average ?? undefined) : finiteMetric(summary.averageScore);
  const weakLearners=finiteMetric(work.remediationNeeded)??finiteMetric(summary.weakLearners);
  const plansTotal=finiteMetric(work.plansTotal), plansActive=finiteMetric(work.plansActive);
  const loginEvents=finiteMetric(summary.loginEventsToday);
  return [
    { id:"participation",label:"Hoàn thành nhiệm vụ đến hạn",value:rate===undefined?null:`${numerator}/${denominator} (${rate.toFixed(1)}%)`,tone:rate===undefined?"neutral":rate>=80?"good":rate>=50?"warning":"danger",description:"Nhiệm vụ bắt buộc đến hạn đã hoàn thành hợp lệ trên tổng nhiệm vụ đến hạn."},
    { id:"overdue",label:"Nhiệm vụ quá hạn",value:overdue,tone:overdue===undefined?"neutral":overdue>0?"danger":"good",description:"Cần đôn đốc hoặc xem xét miễn, hoãn, học tương đương."},
    { id:"averageScore",label:"Điểm luyện tập trung bình",value:averageScore,tone:averageScore===undefined?"neutral":averageScore>=6.6?"good":"warning",description:`${practice ? `${practice.count} lượt luyện tập hợp lệ duy nhất` : "Lượt luyện tập hợp lệ duy nhất"} ${rangeLabel} trong phạm vi đơn vị đã chọn, cùng định nghĩa với Báo cáo; không phải kết quả kiểm tra chính thức, tách riêng thi thử.`},
    { id:"weakLearners",label:"Học viên cần ôn tập, bồi dưỡng",value:weakLearners,tone:weakLearners===undefined?"neutral":weakLearners>0?"warning":"good",description:"Dựa trên kết quả dưới ngưỡng hoặc nhiệm vụ chưa hoàn thành."},
    { id:"completedToday",label:"Hoàn thành bài học",value:finiteMetric(summary.completedTopics),tone:"good",description:"Lượt hoàn thành đã được hệ thống ghi nhận."},
    { id:"submissions",label:"Lượt luyện tập hợp lệ",value:practice ? practice.count : finiteMetric(summary.quizSubmissions),tone:"neutral",description:`Lượt ôn tập duy nhất có điểm ${rangeLabel}, cùng định nghĩa với Báo cáo; số lượt, không phải số người.`},
    { id:"plans",label:"Kế hoạch đang thực hiện",value:plansTotal===undefined?null:`${plansActive||0}/${plansTotal}`,tone:"neutral",description:"Kế hoạch đã phê duyệt hoặc đang thực hiện trên tổng kế hoạch đã đăng ký."},
    { id:"loggedInToday",label:"Người đã đăng nhập hôm nay",value:finiteMetric(summary.loggedInToday),tone:"neutral",description:`Đếm theo người, không theo lượt${loginEvents!==undefined?` (${loginEvents} lượt đăng nhập)`:""}. Chỉ là thông tin tham khảo.`}
  ];
};
export const deriveLearners = (events: AnalyticsEventRecord[], users: User[], evidence: { quizAttempts?: any[]; progress?: any[]; range?: string } = {}): LearnerSignal[] => {
  const map = new Map<string, LearnerSignal>();
  const directory=new Map(users.flatMap(u=>[[u.id,u],[(u as any).username,u],[u.email,u]] as any));
  events.forEach(event => { const known:any=directory.get(event.userId)||directory.get(event.username||""); if(known){event={...event,userId:known.id,fullName:known.fullName,username:(known as any).username||known.email,unit:resolveUserUnitName(known)};}
    const id = event.userId || event.username || event.fullName;
    if (!id) return;
    const existing = map.get(id);
    const next: LearnerSignal = existing || {
      userId: event.userId || id,
      username: event.username,
      fullName: event.fullName || event.username || "Học viên",
      unit: canonicalUnitName(event.unit),
      activityCount: 0
    };
    next.activityCount += 1;
    if (event.createdAt && (!next.latestActivity || Date.parse(event.createdAt) > Date.parse(next.latestActivity))) next.latestActivity = event.createdAt;
    // Practice score comes from aggregatePracticeEvents below, not any scored event.
    if (event.eventType === "MARK_COMPLETE") { const done = ((next as any).completedTopicIds ||= new Set<string>()); if (event.resourceId) done.add(event.resourceId); next.completedTopics = done.size || 1; }
    map.set(id, next);
  });
  // Summary average can exist while recentEvents carry no scored rows;
  // merge server attempts/progress (same evidence as Report) so the
  // learner score list is not empty. Dedupe by attempt id vs QUIZ_SUBMIT.
  const days = evidence.range === "today" ? 1 : evidence.range === "7d" ? 7 : 30;
  const since = Date.now() - days * 86400000;
  const practice = aggregatePracticeEvents(events);
  const scoredEventIds = new Set(practice.events.map(e => String(e.eventId || "").replace(/^quiz_/, "")));
  practice.byUser.forEach((g, id) => { const known:any=directory.get(id); const key=known?.id||id; let item=map.get(key); if(!item && known){item={userId:key,username:known.username||known.email,fullName:known.fullName,unit:resolveUserUnitName(known),activityCount:0};map.set(key,item);} if(item){(item as any).scoreCount=g.count;(item as any).scoreTotal=g.total;item.averageScore=g.average ?? undefined;} });
  const ensure = (userId: string) => {
    let item = map.get(userId);
    if (!item) { const u: any = directory.get(userId); if (!u) return undefined;
      item = { userId, username: u.username || u.email, fullName: u.fullName, unit: resolveUserUnitName(u), activityCount: 0 }; map.set(userId, item); }
    return item;
  };
  (evidence.quizAttempts || []).forEach(a => {
    const at = Date.parse(a.submittedAt || a.startedAt || "");
    if (!a.userId || a.status !== "submitted" || !Number.isFinite(Number(a.score)) || scoredEventIds.has(String(a.id)) || (Number.isFinite(at) && at < since)) return;
    const item = ensure(a.userId); if (!item) return;
    const count = ((item as any).scoreCount || 0) + 1; (item as any).scoreCount = count;
    (item as any).scoreTotal = ((item as any).scoreTotal || 0) + Number(a.score);
    item.averageScore = (item as any).scoreTotal / count;
    item.activityCount += 1;
  });
  const completedKeys = new Set<string>();
  (evidence.progress || []).forEach(pr => {
    if (String(pr.status).toUpperCase() !== "COMPLETED" || !pr.userId || !pr.topicId) return;
    const k = `${pr.userId}:${pr.topicId}`; if (completedKeys.has(k)) return; completedKeys.add(k);
    const item = ensure(pr.userId); if (!item) return;
    item.completedTopics = Math.max(item.completedTopics || 0, [...completedKeys].filter(x => x.startsWith(`${pr.userId}:`)).length);
    if (!item.activityCount) item.activityCount = 1;
  });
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
      description: `${unit.unit} hoàn thành ${metricText(unit.completionNumerator)}/${metricText(unit.completionDenominator)} nhiệm vụ bắt buộc đến hạn (${metricText(unit.completionRate, "%")}).`,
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
