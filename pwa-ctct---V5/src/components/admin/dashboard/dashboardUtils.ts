import { AnalyticsEventRecord, AnalyticsSummary } from "../../../services/analyticsService";
import { User } from "../../../types";
import { CommandAlert, CommandKpi, LearnerSignal, UnitProgressItem, WidgetTone } from "./dashboardTypes";
import { canonicalUnitName, resolveUserUnitName } from "../../../utils/unitCatalog";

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
  AI_OPEN: "Mở AI Chính trị viên",
  AI_PROMPT: "Hỏi AI",
  AI_RESPONSE: "AI phản hồi",
  PROFILE_OPEN: "Mở hồ sơ",
  RESULTS_OPEN: "Mở kết quả",
  ADMIN_OPEN: "Mở quản trị",
  ADMIN_VIEW_USER: "Xem học viên",
  ADMIN_VIEW_REPORT: "Xem báo cáo"
};

export const metricText = (value: unknown, suffix = ""): string => {
  if (value === null || value === undefined || value === "") return "--";
  if (typeof value === "number" && Number.isFinite(value)) {
    return `${Number.isInteger(value) ? value : value.toFixed(1)}${suffix}`;
  }
  return `${value}${suffix}`;
};

export const formatTime = (value?: string): string => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

export const unitStatus = (unit: UnitProgressItem): { label: string; tone: WidgetTone } => {
  const completion = Number(unit.completionRate ?? NaN);
  const score = Number(unit.averageScore ?? NaN);
  const signal = Number.isFinite(completion) ? completion : NaN;
  if (!Number.isFinite(signal)) return { label: "Theo dõi", tone: "neutral" };
  if (signal >= 80) return { label: "Tốt", tone: "good" };
  if (signal >= 65) return { label: "Theo dõi", tone: "neutral" };
  if (signal >= 50) return { label: "Chậm", tone: "warning" };
  return { label: "Cần hỗ trợ", tone: "danger" };
};

export const toneBadgeVariant = (tone: WidgetTone): "neutral" | "success" | "warning" | "danger" => {
  if (tone === "good") return "success";
  if (tone === "warning") return "warning";
  if (tone === "danger") return "danger";
  return "neutral";
};

export interface OverviewWork { participation?:{numerator:number;denominator:number;rate:number|null}; overdue?:number; incomplete?:number; plansActive?:number; plansTotal?:number; remediationNeeded?:number; }
export const deriveKpis = (summary: AnalyticsSummary, available: boolean, work: OverviewWork = {}): CommandKpi[] => {
  const rate=work.participation?.rate;
  return [
    { id:"participation",label:"Hoàn thành nhiệm vụ đến hạn",value:rate==null?null:`${work.participation!.numerator}/${work.participation!.denominator} (${rate.toFixed(1)}%)`,tone:rate==null?"neutral":rate>=80?"good":rate>=50?"warning":"danger",description:"Nhiệm vụ bắt buộc đến hạn đã hoàn thành hợp lệ / tổng nhiệm vụ đến hạn."},
    { id:"overdue",label:"Nhiệm vụ quá hạn",value:work.overdue,tone:Number(work.overdue||0)>0?"danger":"good",description:"Cần đôn đốc hoặc xem xét miễn, hoãn, học tương đương."},
    { id:"averageScore",label:"Điểm kiểm tra trung bình",value:summary.averageScore,tone:Number(summary.averageScore||0)>=6.6?"good":summary.averageScore==null?"neutral":"warning",description:"Chỉ từ kết quả đã ghi nhận trong phạm vi đã chọn."},
    { id:"weakLearners",label:"Học viên cần ôn tập, bồi dưỡng",value:work.remediationNeeded??summary.weakLearners,tone:Number(work.remediationNeeded??summary.weakLearners??0)>0?"warning":"good",description:"Dựa trên kết quả dưới ngưỡng hoặc nhiệm vụ chưa hoàn thành."},
    { id:"completedToday",label:"Hoàn thành bài học",value:summary.completedTopics,tone:"good",description:"Lượt hoàn thành đã được backend ghi nhận."},
    { id:"submissions",label:"Lượt nộp ôn tập / kiểm tra",value:summary.quizSubmissions,tone:"neutral",description:"Số lượt nộp bài, không phải số người."},
    { id:"plans",label:"Kế hoạch đang thực hiện",value:work.plansTotal==null?null:`${work.plansActive||0}/${work.plansTotal}`,tone:"neutral",description:"Kế hoạch đã phê duyệt/đang thực hiện trên tổng kế hoạch đã đăng ký."},
    { id:"loggedInToday",label:"Người đã đăng nhập hôm nay",value:summary.loggedInToday,tone:"neutral",description:`Đếm theo người, không theo lượt${summary.loginEventsToday!=null?` (${summary.loginEventsToday} lượt đăng nhập)`:""}. Chỉ là thông tin tham khảo.`}
  ];
};
export const deriveLearners = (events: AnalyticsEventRecord[], users: User[]): LearnerSignal[] => {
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
    next.latestActivity = event.createdAt || next.latestActivity;
    if (typeof event.score === "number") next.averageScore = event.score;
    if (event.eventType === "MARK_COMPLETE") next.completedTopics = (next.completedTopics || 0) + 1;
    map.set(id, next);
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
    .filter(item => item.activityCount > 0 || item.averageScore !== undefined || item.completedTopics !== undefined)
    .sort((a,b)=>(a.averageScore??99)-(b.averageScore??99)||b.activityCount-a.activityCount)
    .slice(0, 8);
};

export const deriveAlerts = (summary: AnalyticsSummary, units: UnitProgressItem[], learners: LearnerSignal[], available: boolean): CommandAlert[] => {
  if (!available) return [];
  const alerts: CommandAlert[] = [];
  const weakLearners = Number(summary.weakLearners || 0);
  if (weakLearners > 0) {
    alerts.push({
      id: "weak-learners",
      severity: weakLearners > 5 ? "danger" : "warning",
      title: "Học viên cần hỗ trợ",
      description: `${weakLearners} học viên có tín hiệu cần theo dõi trong phạm vi đã chọn.`,
      scope: "user",
      recommendedAction: "Xem danh sách học viên và nhắc ôn tập phù hợp."
    });
  }
  units.filter(unit => Number(unit.completionRate || 0) > 0 && Number(unit.completionRate || 0) < 50).slice(0, 3).forEach(unit => {
    alerts.push({
      id: `slow-${unit.unit}`,
      severity: "warning",
      title: "Đơn vị chậm tiến độ",
      description: `${unit.unit} có tiến độ hoàn thành thấp hơn ngưỡng theo dõi.`,
      scope: "unit",
      recommendedAction: "Kiểm tra kế hoạch học tập và phân công đôn đốc."
    });
  });
  learners.filter(item => item.activityCount === 0).slice(0, 2).forEach(item => {
    alerts.push({
      id: `inactive-${item.userId}`,
      severity: "info",
      title: "Cần kiểm tra mức độ tham gia",
      description: `${item.fullName} chưa có tín hiệu hoạt động trong dữ liệu gần đây.`,
      scope: "user",
      recommendedAction: "Xác minh tài khoản và hướng dẫn truy cập nếu cần."
    });
  });
  return alerts.slice(0, 6);
};
