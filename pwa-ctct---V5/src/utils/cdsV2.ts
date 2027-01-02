export const V2_RECORD_TYPES=["plan","lesson","library","interactive","spaced_review","scenario","register","inspection","resolution_task"] as const;
export type V2RecordType=typeof V2_RECORD_TYPES[number];
export const V2_STATUSES:Record<V2RecordType,string[]>={plan:["draft","registered","approved","active","closed"],lesson:["draft","submitted","approved","published","retired"],library:["draft","approved","published","retired"],interactive:["open","pre","teaching","question","post","closed"],spaced_review:["scheduled","due","completed"],scenario:["draft","approved","published","retired"],register:["open","locked"],inspection:["prepared","submitted","closed"],resolution_task:["assigned","in_progress","completed"]};
export const canPublishLesson=(s:string)=>s==="approved";
export const nextLessonStatus=(s:string,a:string)=>({draft:{submit:"submitted"},submitted:{approve:"approved",return:"draft"},approved:{publish:"published"},published:{retire:"retired"}} as any)[s]?.[a]||null;
export const traceable=(x:any)=>Boolean(x?.planId);
export const spacedDueDates=(from:string,correct=true)=>{const start=Date.parse(from);if(!Number.isFinite(start))return[];const base=correct?[1,3,7,21]:[1,1,3,7];return base.map(d=>new Date(start+d*864e5).toISOString())};
export const nextSpacedInterval=(stage:number,correct:boolean)=>correct?[1,3,7,21][Math.min(3,Math.max(0,Math.floor(stage)||0))]:1;
export const scenarioOptions=(r:any):string[]=>String(r?.payload?.options||"").split(/\n|;/).map((x:string)=>x.trim()).filter(Boolean);
export const approvedScenarios=(rows:any[])=>rows.filter(r=>["approved","published"].includes(r.status)&&r.payload?.source&&r.payload?.basis);
const hasText=(v:any)=>String(v??"").trim().length>0;
export const publishedLibrary=(rows:any[])=>rows.filter(r=>r.type==="library"&&r.status==="published"&&hasText(r.payload?.title)&&hasText(r.payload?.source)&&hasText(r.payload?.versionLabel)&&hasText(r.payload?.scope)&&(hasText(r.payload?.content)||hasText(r.payload?.contentRef)||hasText(r.payload?.fileId)));
export const anonymousAggregate=(answers:any[])=>{const by:Record<string,number>={};answers.forEach(a=>by[String(a.choice)]=(by[String(a.choice)]||0)+1);return{total:answers.length,byChoice:by,correctRate:answers.length?answers.filter(a=>a.correct).length/answers.length:null}};
export const lessonEffectiveness=(pre:any[],post:any[],completed:number,total:number)=>({pre:anonymousAggregate(pre),post:anonymousAggregate(post),gain:pre.length&&post.length?(anonymousAggregate(post).correctRate as number)-(anonymousAggregate(pre).correctRate as number):null,completionNumerator:completed,completionDenominator:total,completionRate:total?completed/total:null,completionRatePercent:total?Math.round(completed/total*1000)/10:null,note:"Không tự đánh giá năng lực cán bộ chỉ bằng điểm người học."});
const csvCell=(v:any)=>{let s=String(v??"");if(/^[=+\-@\t\r]/.test(s))s=`'${s}`;return `"${s.replaceAll('"','""')}"`;};
/** Xuất sổ kèm căn cứ truy vết: nguồn backend, mã kết quả gốc, trạng thái
 *  khóa kỳ và lịch sử điều chỉnh — không chỉ kết quả cuối. */
export const registerCsv=(rows:any[])=>["Kỳ báo cáo,Mã người học,Kết quả,Nguồn,Họ tên người học,Trạng thái sổ,Nguồn kết quả liên kết,Các nguồn liên kết,Cách tổng hợp,Căn cứ điều chỉnh,Lịch sử điều chỉnh",...rows.map(r=>[r.period,r.learnerId,r.result,r.source,r.learnerName,r.status,r.sourceRef,r.sourceRefs,r.computedFrom,r.adjustmentBasis,r.adjustmentHistory].map(csvCell).join(","))].join("\n");
export const canEditRegister=(s:string)=>s==="open";
export const inspectionKind=(k:string)=>({retest:"Kiểm tra lại",appeal:"Phúc khảo",inspection:"Phúc tra cấp có thẩm quyền",phuc_tra:"Phúc tra cấp có thẩm quyền",phuc_khao:"Phúc khảo",kiem_tra_lai:"Kiểm tra lại"} as any)[k]||"Không xác định";
export const aiAnswerAllowed=(a:any)=>Boolean(a?.citations?.length&&a.citations.every((c:any)=>c.source&&c.approved));
import { resolutionApplicable as resolutionApplicableImpl } from "./resolutionLearning.ts";
export const resolutionApplicable=(u:any)=>resolutionApplicableImpl(u);
export { resolutionAudience, resolutionStats } from "./resolutionLearning.ts";
export const learnerNav=["Trang chủ","Học tập","Ôn tập","Kiểm tra","Hồ sơ","Khám phá"];
export const adminNav=["Tổng quan","Kế hoạch","Tổ chức giáo dục","Kiểm tra","Người học","Chất lượng","Báo cáo","Quản trị"];

export const learnerVisibleScenarios=(rows:any[])=>rows.filter(r=>r.type==="scenario"&&r.status==="published"&&hasText(r.payload?.title)&&hasText(r.payload?.source)&&hasText(r.payload?.basis)&&hasText(r.payload?.versionLabel)&&(hasText(r.payload?.topic)||hasText(r.payload?.topicId))&&hasText(r.payload?.context)&&hasText(r.payload?.question)&&new Set(scenarioOptions(r)).size>=2&&hasText(r.payload?.guidance)&&hasText(r.payload?.explanation));
