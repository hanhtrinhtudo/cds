export type AssessmentType="review"|"mock"|"official";
export type OfficialClassification="Giỏi"|"Khá"|"Đạt"|"Không đạt";
/** Thang xếp loại kiểm tra chính thức/thi thử. Sàn Đạt là 5, không phải 6:
 *  Giỏi 8–10 · Khá 6,6–<8 · Đạt 5–<6,6 · Không đạt <5.
 *  Ngưỡng 6 chỉ thuộc ôn tập/củng cố bài học, không áp cho kiểm tra. */
export const OFFICIAL_PASS_SCORE=5;
export const CLASSIFICATION_BANDS:ReadonlyArray<{label:OfficialClassification;min:number;max:number;rangeLabel:string}>=[{label:"Giỏi",min:8,max:10,rangeLabel:"8–10"},{label:"Khá",min:6.6,max:8,rangeLabel:"6,6–dưới 8"},{label:"Đạt",min:5,max:6.6,rangeLabel:"5–dưới 6,6"},{label:"Không đạt",min:0,max:5,rangeLabel:"dưới 5"}];
export const isOfficialPass=(score:number)=>roundScore(score)>=OFFICIAL_PASS_SCORE;
export const roundScore=(v:number)=>Math.round((Number(v)+Number.EPSILON)*10)/10;
export function classifyOfficialScore(score:number):OfficialClassification{const s=roundScore(score);return s>=8?"Giỏi":s>=6.6?"Khá":s>=5?"Đạt":"Không đạt";}
const sameSet=(a:unknown,b:unknown)=>{if(!Array.isArray(a)||!Array.isArray(b)||!b.length)return false;const sa=new Set(a),sb=new Set(b);return sa.size===a.length&&sb.size===b.length&&sa.size===sb.size&&[...sa].every(v=>sb.has(v));};
export function gradeAnswers(questions:any[],answers:Record<string,number[]>={}){const seen=new Set<string>();const unique=(questions||[]).filter(q=>q&&q.id!==undefined&&!seen.has(String(q.id))&&seen.add(String(q.id)));let correct=0,skip=0;const detail=unique.map(q=>{const selected=Array.isArray(answers[q.id])?answers[q.id]:[];if(!selected.length)skip++;const ok=sameSet(selected,q.correctAnswers);if(ok)correct++;return{questionId:q.id,selectedAnswers:selected,isCorrect:ok};});const total=unique.length;const score=total?roundScore(correct/total*10):0;return{correctCount:correct,wrongCount:total-correct-skip,totalQuestions:total,score,classification:classifyOfficialScore(score),detail};}
export function summarizeAttempts(attempts:any[]){const graded=dedupeAttempts(attempts||[]).filter(a=>a&&["submitted","graded","reviewed"].includes(a.status)&&a.gradedByBackend!==false&&a.score!==null&&a.score!==undefined&&a.score!==""&&Number.isFinite(Number(a.score))&&Number(a.score)>=0&&Number(a.score)<=10).sort((a,b)=>String(b.submittedAt||b.startedAt||"").localeCompare(String(a.submittedAt||a.startedAt||"")));const scores=graded.map(a=>roundScore(Number(a.score)));return{latest:graded[0]?{...graded[0],score:scores[0],classification:classifyOfficialScore(scores[0]),passed:isOfficialPass(scores[0])}:null,averageScore:scores.length?roundScore(scores.reduce((s,v)=>s+v,0)/scores.length):null,count:graded.length,history:graded.map((a,i)=>({...a,score:scores[i],classification:classifyOfficialScore(scores[i]),passed:isOfficialPass(scores[i])}))};}

/** Phân biệt thi thử / kiểm tra chính thức từ mọi trường nguồn từng dùng
 *  (mode của Apps Script có thể là exam/official/kiem_tra/rỗng). */
export function examAssessmentType(exam:any):"mock"|"official"{
  const raw=String(exam?.assessmentType||exam?.apiSource||exam?.bankMode||exam?.mode||"").toLowerCase();
  return raw==="mock"||raw.includes("thi_thu")||raw.includes("thi-thu")?"mock":"official";
}
export type ExamAvailability="active"|"scheduled"|"closed"|"unavailable";
/** Trạng thái mở kỳ theo vòng đời + cửa sổ thời gian. Bản nháp/đã duyệt
 *  nhưng chưa công bố không bao giờ là "đang diễn ra". */
export function examAvailability(exam:any,now=Date.now()):{status:ExamAvailability;reason:string}{
  const lifecycle=String(exam?.lifecycleStatus||"").toLowerCase();
  const bankStatus=String(exam?.bankStatus||"").toLowerCase();
  const status=String(exam?.status||"").toLowerCase();
  const parseWhen=(v:any)=>{const s=String(v||"").trim();if(!s||/khong gioi han|không giới hạn/i.test(s))return NaN;const iso=Date.parse(s);if(Number.isFinite(iso)&&iso>0&&new Date(iso).getUTCFullYear()<=2100)return iso;if(Number.isFinite(iso))return NaN;const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);return m?new Date(Number(m[3]),Number(m[2])-1,Number(m[1]),Number(m[4]||0),Number(m[5]||0)).getTime():NaN;};
  const start=parseWhen(exam?.startDate||exam?.startAt||exam?.startAtLocal),end=parseWhen(exam?.endDate||exam?.endAt||exam?.endAtLocal);
  const label=String(exam?.statusLabel||"").toLowerCase();
  if(lifecycle==="draft")return{status:"unavailable",reason:"Kỳ kiểm tra đang soạn thảo, chưa phê duyệt/công bố."};
  if(lifecycle==="approved")return{status:"unavailable",reason:"Kỳ kiểm tra đã phê duyệt nhưng chưa công bố."};
  if(lifecycle==="archived"||bankStatus==="closed"||bankStatus==="expired"||status==="expired")return{status:"closed",reason:"Kỳ kiểm tra đã kết thúc/lưu trữ."};
  if(Number.isFinite(end)&&end<now)return{status:"closed",reason:"Kỳ kiểm tra đã hết thời gian mở."};
  if(bankStatus==="upcoming"||bankStatus==="scheduled"||lifecycle==="scheduled"||label.includes("sắp")||label.includes("chưa đến")||label.includes("upcoming")||(Number.isFinite(start)&&start>now))return{status:"scheduled",reason:"Kỳ kiểm tra chưa đến thời gian mở."};
  if(bankStatus==="open"||lifecycle==="published"||status==="active")return{status:"active",reason:"Kỳ kiểm tra đang mở."};
  return{status:"unavailable",reason:"Kỳ kiểm tra hiện chưa mở."};
}
/** Câu hỏi ngân hàng phải phân biệt được bài giảng/chuyên đề, nguồn,
 *  phiên bản và loại đánh giá; thiếu trường nào báo rõ trường đó. */
export function questionBankIssues(question:any):string[]{
  const issues:string[]=[];
  if(!String(question?.questionText||question?.text||"").trim())issues.push("thiếu nội dung câu hỏi");
  const options=Array.isArray(question?.options)?question.options:Array.isArray(question?.opts)?question.opts:[];
  if(options.filter(Boolean).length<2)issues.push("thiếu phương án trả lời");
  if(!String(question?.topicId||question?.topic||question?.topicTitle||"").trim())issues.push("chưa gắn chuyên đề");
  if(!String(question?.lessonId||question?.lessonTitle||question?.lesson||"").trim())issues.push("chưa gắn bài giảng");
  if(!String(question?.source||question?.reference||"").trim())issues.push("chưa ghi nguồn");
  if(!String(question?.versionLabel||question?.version||"").trim())issues.push("chưa ghi phiên bản");
  const types=question?.assessmentTypes||question?.assessmentType;
  if(!types||(Array.isArray(types)&&!types.length))issues.push("chưa phân loại ôn tập/thi thử/chính thức");
  if(!String(question?.type||"").trim())issues.push("chưa ghi loại câu hỏi");
  return issues;
}
export const QUESTION_TYPE_LABELS:Record<string,string>={single:"Một đáp án",multiple:"Nhiều đáp án",true_false:"Đúng/Sai",scenario:"Tình huống"};
export const ASSESSMENT_TYPE_LABELS:Record<string,string>={review:"Ôn tập",mock:"Thi thử",official:"Kiểm tra chính thức"};
/** Mọi khóa định danh của cùng một lượt làm bài. Cùng một kết quả có thể về
 *  từ hai nguồn với id khác nhau nhưng chung ResultID/AttemptID; khử trùng
 *  theo bất kỳ khóa nào trùng, không chỉ id. baselineAttemptId KHÔNG phải
 *  định danh của lượt này (nó trỏ tới lượt gốc của kiểm tra lại). */
export function attemptIdentityKeys(attempt:any):string[]{
  return [attempt?.id,attempt?.ResultID,attempt?.AttemptID,attempt?.resultId,attempt?.attemptId]
    .filter(v=>v!==null&&v!==undefined&&String(v)!=="").map(String);
}
export function dedupeAttempts<T extends {id?:string}>(attempts:T[]=[]):T[]{
  const seen=new Set<string>();const out:T[]=[];
  for(const attempt of attempts||[]){
    const keys=attemptIdentityKeys(attempt);
    if(keys.some(k=>seen.has(k)))continue;
    keys.forEach(k=>seen.add(k));out.push(attempt);
  }
  return out;
}

export type AttemptKind="official"|"mock"|"practice";
/** Chuẩn hóa loại đánh giá từ mọi trường nguồn. Không rõ => null, tuyệt đối
 *  không mặc định thành chính thức: lượt ôn tập/thi thử thiếu trường loại
 *  từng bị cộng vào sổ chính thức ở một số màn hình. */
export function normalizeAttemptKind(raw:unknown):AttemptKind|null{
  const v=String(raw||"").trim().toLowerCase();
  if(!v)return null;
  if(v==="official"||v==="exam"||v==="kiem_tra"||v==="kiemtra"||v==="kiem-tra")return "official";
  if(v==="mock"||v.includes("thi_thu")||v.includes("thi-thu")||v.includes("thi thu"))return "mock";
  if(["practice","review","learningquiz","learning_quiz","quiz","on_tap","ontap"].includes(v))return "practice";
  return null;
}
const examKindOf=(exam:any):AttemptKind|null=>
  normalizeAttemptKind(exam?.assessmentType||exam?.apiSource||exam?.bankMode||exam?.mode);
/** Loại của một lượt xét cả kỳ lẫn chính lượt, theo hướng an toàn cho sổ
 *  chính thức: bất kỳ tín hiệu ôn tập nào => ôn tập (lượt ôn tập gắn kỳ
 *  chính thức vẫn là ôn tập), bất kỳ tín hiệu thi thử nào => thi thử (lượt
 *  ghi "official" trên kỳ thi thử vẫn là thi thử). Chỉ khi mọi tín hiệu đã
 *  biết đều là chính thức mới tính chính thức; không rõ => null. */
export function resolveAttemptKind(attempt:any,exams:any[]=[]):AttemptKind|null{
  const examId=String(attempt?.examId||attempt?.bankId||"");
  const exam=examId?(exams||[]).find(e=>e&&[e.id,e.bankId].some(k=>k!==null&&k!==undefined&&String(k)===examId)):undefined;
  const signals=[exam?examKindOf(exam):null,
    ...[attempt?.assessmentType,attempt?.examType,attempt?.apiSource,attempt?.sourceType,attempt?.mode,attempt?.quizType]
      .map(normalizeAttemptKind)]
    .filter(Boolean) as AttemptKind[];
  if(signals.includes("practice"))return "practice";
  if(signals.includes("mock"))return "mock";
  return signals.includes("official")?"official":null;
}
export const attemptScore=(attempt:any):number|null=>{
  const v=attempt?.score;
  if(v===null||v===undefined||v==="")return null;
  const n=Number(v);
  return Number.isFinite(n)&&n>=0&&n<=10?n:null;
};
export const attemptTime=(attempt:any):number=>{
  const t=Date.parse(String(attempt?.submittedAt||attempt?.startedAt||attempt?.createdAt||attempt?.ts||attempt?.date||""));
  return Number.isFinite(t)?t:NaN;
};
/** Cửa sổ 30 ngày dùng chung (hôm nay + 29 ngày trước, theo ngày địa
 *  phương) khớp kỳ "30d" của Báo cáo. */
export function last30DaysWindow(now=new Date()):{from:Date;toExclusive:Date}{
  const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  return{from:new Date(today.getTime()-29*86400000),toExclusive:new Date(today.getTime()+86400000)};
}
export interface AttemptSelectOptions{
  userIds?:Set<string>|string[];
  exams?:any[];
  /** Một kỳ hoặc các mã alias của kỳ (id + bankId). */
  examId?:string|string[];
  from?:Date|number;toExclusive?:Date|number;
}
const examIdSet=(options:AttemptSelectOptions):Set<string>|null=>{
  if(!options.examId)return null;
  const wanted=new Set((Array.isArray(options.examId)?options.examId:[options.examId]).map(String));
  // Mở rộng alias: chọn theo id vẫn khớp lượt mang bankId và ngược lại.
  for(const exam of options.exams||[]){
    const keys=[exam?.id,exam?.bankId].filter(k=>k!==null&&k!==undefined&&String(k)!=="").map(String);
    if(keys.some(k=>wanted.has(k)))keys.forEach(k=>wanted.add(k));
  }
  return wanted;
};
/** Bộ chọn duy nhất cho mọi màn hình (Kiểm tra/Chất lượng/Hồ sơ/Báo cáo):
 *  khử trùng theo alias, chỉ lượt đã nộp/đã chấm do máy chủ ghi nhận
 *  (gradedByBackend=false là chờ xác nhận, không vào số chính thức),
 *  điểm hợp lệ 0–10, đúng loại, đúng người/kỳ/khoảng thời gian. */
export function selectAttempts(rows:any[]=[],kind:AttemptKind,options:AttemptSelectOptions={}){
  const ids=options.userIds?new Set([...options.userIds].map(String)):null;
  const examIds=examIdSet(options);
  const from=options.from===undefined?null:Number(options.from);
  const to=options.toExclusive===undefined?null:Number(options.toExclusive);
  return dedupeAttempts(rows||[]).filter(a=>{
    if(!a)return false;
    if(ids&&!ids.has(String(a.userId||a.learnerId)))return false;
    if(examIds&&!examIds.has(String(a.examId||a.bankId||"")))return false;
    if(resolveAttemptKind(a,options.exams||[])!==kind)return false;
    if(!["submitted","graded","reviewed"].includes(String(a.status||"submitted")))return false;
    if(a.gradedByBackend===false)return false;
    if(attemptScore(a)===null)return false;
    if(from!==null||to!==null){
      const t=attemptTime(a);
      if(!Number.isFinite(t))return false;
      if(from!==null&&t<from)return false;
      if(to!==null&&t>=to)return false;
    }
    return true;
  });
}
export function officialAttempts(rows:any[]=[],userIds?:Set<string>|string[],options:Omit<AttemptSelectOptions,"userIds">={}){
  return selectAttempts(rows,"official",{...options,userIds});
}
export function mockAttempts(rows:any[]=[],userIds?:Set<string>|string[],options:Omit<AttemptSelectOptions,"userIds">={}){
  return selectAttempts(rows,"mock",{...options,userIds});
}
export interface OfficialSummary{
  items:any[];count:number;people:number;average:number|null;
  passed:number;passRate:number|null;
  classification:Record<OfficialClassification,number>;
}
/** Tổng hợp chính thức duy nhất: đạt/xếp loại suy từ điểm đã làm tròn một
 *  chữ số (cùng thang mọi màn hình), không tin trường passed/classification
 *  lưu sẵn có thể lệch điểm. */
export function officialSummary(rows:any[]=[],userIds?:Set<string>|string[],options:Omit<AttemptSelectOptions,"userIds">={}):OfficialSummary{
  const items=officialAttempts(rows,userIds,options);
  const scores=items.map(a=>attemptScore(a) as number);
  const passed=items.filter(a=>isOfficialPass(attemptScore(a) as number)).length;
  const classification:Record<OfficialClassification,number>={"Giỏi":0,"Khá":0,"Đạt":0,"Không đạt":0};
  scores.forEach(score=>{classification[classifyOfficialScore(score)]++;});
  return{items,count:items.length,
    people:new Set(items.map(a=>String(a.userId||a.learnerId))).size,
    average:scores.length?scores.reduce((x,y)=>x+y,0)/scores.length:null,
    passed,passRate:items.length?passed/items.length*100:null,classification};
}
