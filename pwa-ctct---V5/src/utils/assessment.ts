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
export function summarizeAttempts(attempts:any[]){const seen=new Set<string>();const graded=(attempts||[]).filter(a=>a&&["submitted","graded","reviewed"].includes(a.status)&&a.score!==null&&a.score!==undefined&&Number.isFinite(Number(a.score))&&Number(a.score)>=0&&Number(a.score)<=10).filter(a=>{const k=String(a.id||"");if(!k)return true;if(seen.has(k))return false;seen.add(k);return true;}).sort((a,b)=>String(b.submittedAt||b.startedAt||"").localeCompare(String(a.submittedAt||a.startedAt||"")));const scores=graded.map(a=>roundScore(Number(a.score)));return{latest:graded[0]?{...graded[0],score:scores[0],classification:classifyOfficialScore(scores[0]),passed:isOfficialPass(scores[0])}:null,averageScore:scores.length?roundScore(scores.reduce((s,v)=>s+v,0)/scores.length):null,count:graded.length,history:graded.map((a,i)=>({...a,score:scores[i],classification:classifyOfficialScore(scores[i]),passed:isOfficialPass(scores[i])}))};}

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
  const parseWhen=(v:any)=>{const s=String(v||"").trim();if(!s||/khong gioi han|không giới hạn/i.test(s))return NaN;const iso=Date.parse(s);if(Number.isFinite(iso))return iso;const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/);return m?new Date(Number(m[3]),Number(m[2])-1,Number(m[1]),Number(m[4]||0),Number(m[5]||0)).getTime():NaN;};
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
export function dedupeAttempts<T extends {id?:string}>(attempts:T[]=[]):T[]{
  const seen=new Set<string>();const out:T[]=[];
  for(const attempt of attempts||[]){const key=String(attempt?.id||"");if(key&&seen.has(key))continue;if(key)seen.add(key);out.push(attempt);}
  return out;
}

export function officialAttempts(rows:any[]=[],userIds?:Set<string>|string[]){const ids=userIds?new Set(userIds):null;return dedupeAttempts(rows||[]).filter(a=>a&&(!ids||ids.has(String(a.userId||a.learnerId)))&&(a.assessmentType||"official")==="official"&&["submitted","graded","reviewed"].includes(String(a.status||"submitted"))&&a.gradedByBackend!==false&&Number.isFinite(Number(a.score))&&Number(a.score)>=0&&Number(a.score)<=10);}
export function officialSummary(rows:any[]=[],userIds?:Set<string>|string[]){const items=officialAttempts(rows,userIds);const scores=items.map(a=>Number(a.score));const passed=items.filter(a=>isOfficialPass(Number(a.score))).length;return{items,count:items.length,people:new Set(items.map(a=>String(a.userId||a.learnerId))).size,average:scores.length?scores.reduce((x,y)=>x+y,0)/scores.length:null,passed,passRate:items.length?passed/items.length*100:null};}
