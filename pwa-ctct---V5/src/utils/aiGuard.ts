export interface ApprovedSource { id:string; title:string; text:string; source?:string; status:string; type?:string; }
export const AI_NO_SOURCE = "Chưa đủ căn cứ từ học liệu đã duyệt để trả lời chính thức. Đồng chí vui lòng đối chiếu tài liệu/hướng dẫn có thẩm quyền hoặc báo cán bộ giảng dạy bổ sung nguồn đã duyệt.";
const norm=(s:string)=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d");
const words=(s:string)=>new Set(norm(s).split(/[^a-z0-9]+/).filter(w=>w.length>2));
export function isApprovedSource(r:any):boolean{
  const type=r?.type, status=r?.status;
  return (["lesson","library","scenario"].includes(type)&&status==="published") || (type==="plan"&&["approved","active"].includes(status));
}
export function sourceFromRecord(r:any):ApprovedSource{
  const p=r.payload||{};
  return {id:String(r.id),title:String(p.title||p.topic||r.id),status:String(r.status),type:String(r.type),
    source:String(p.source||p.basis||""),
    text:[p.title,p.topic,p.context,p.question,p.guidance,p.explanation,p.basis,p.source,p.program,p.contentRef].filter(Boolean).join("\n").slice(0,4000)};
}
export function retrieveApprovedSources(question:string,records:any[],limit=4):ApprovedSource[]{
  const q=words(question); if(!q.size)return[];
  return records.filter(isApprovedSource).map(sourceFromRecord)
    .map(s=>{const w=words(s.title+" "+s.text);let score=0;q.forEach(x=>{if(w.has(x))score++});return{s,score};})
    .filter(x=>x.score>=2).sort((a,b)=>b.score-a.score).slice(0,limit).map(x=>x.s);
}
export function sensitiveRequest(question:string):boolean{
  return /(tối mật|tuyệt mật|nội dung mật|tài liệu mật|bí mật nhà nước|mật khẩu|token|secret)/i.test(question);
}
const STOP=new Set(["theo","tai","lieu","nguon","duoc","trong","cua","cho","cac","mot","nhung","la","va","co","khong","can","phai","khi","voi","nay","do","da","se","tu","den","ve","tren","duoi","sau","truoc","nguoi","hoc","giao","duc","chinh","tri"]);
export function answerSupportedBySources(answer:string,cited:ApprovedSource[]):boolean{
  // Citation syntax alone is not evidence: the substantive words of the
  // answer must actually occur in the cited approved source text.
  const body=String(answer||"").replace(/\[S\d+\]/g," ");
  const content=[...words(body)].filter(w=>!STOP.has(w));
  if(content.length<2)return false;
  const sourceWords=new Set<string>();
  cited.forEach(src=>words(src.title+" "+src.text).forEach(w=>sourceWords.add(w)));
  const supported=content.filter(w=>sourceWords.has(w)).length;
  return supported>=2 && supported/content.length>=0.35;
}
export function guardAIAnswer(answer:string,sources:ApprovedSource[]):{ok:boolean;answer:string;citations:ApprovedSource[]}{
  if(!sources.length)return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const refs=[...String(answer||"").matchAll(/\[S(\d+)\]/g)].map(m=>Number(m[1]));
  if(!refs.length||refs.some(n=>n<1||n>sources.length))return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const cited=[...new Set(refs)].map(n=>sources[n-1]);
  if(!answerSupportedBySources(answer,cited))return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const clean=String(answer).trim()+"\n\nNguồn đã duyệt: "+cited.map((s,i)=>`[S${sources.indexOf(s)+1}] ${s.title}${s.source?` — ${s.source}`:""}`).join("; ");
  return{ok:true,answer:clean,citations:cited};
}
export function aiPromptWithSources(question:string,sources:ApprovedSource[]):string{
  return `Chỉ trả lời dựa trên các nguồn đã duyệt dưới đây. Mỗi ý nghiệp vụ phải trích dẫn [S1], [S2]... đúng số nguồn. Không bịa nguồn/số hiệu. Nếu nguồn không đủ, nói chưa đủ căn cứ.\n\n${sources.map((s,i)=>`[S${i+1}] ${s.title}\n${s.text}`).join("\n\n")}\n\nCâu hỏi: ${question}`;
}
