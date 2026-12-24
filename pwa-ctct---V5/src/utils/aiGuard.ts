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
    text:[p.title,p.topic,p.context,p.question,p.guidance,p.explanation,p.basis,p.source,p.program,p.content,p.contentRef].filter(Boolean).join("\n").slice(0,4000)};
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
const sentences=(t:string)=>String(t||"").split(/(?<=[.!?。])\s+|\n+/).map(x=>x.trim()).filter(x=>x.length>=12);
export function extractiveQuote(answer:string,cited:ApprovedSource[]):{quote:string;source:ApprovedSource}|null{
  const body=String(answer||"").replace(/\[S\d+\]/g," ");
  const content=[...words(body)].filter(w=>!STOP.has(w));
  let best:{quote:string;source:ApprovedSource;score:number}|null=null;
  for(const src of cited)for(const sent of sentences(src.text)){
    const sw=words(sent);const score=content.filter(w=>sw.has(w)).length;
    if(score>=2&&(!best||score>best.score))best={quote:sent.slice(0,600),source:src,score};
  }
  return best?{quote:best.quote,source:best.source}:null;
}
export function answerSupportedBySources(answer:string,cited:ApprovedSource[]):boolean{
  // Kept for compatibility: support means a direct extractive quote exists.
  // Keyword overlap alone never publishes the model's own wording.
  return !!extractiveQuote(answer,cited);
}
export function guardAIAnswer(answer:string,sources:ApprovedSource[]):{ok:boolean;answer:string;citations:ApprovedSource[]}{
  if(!sources.length)return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const refs=[...String(answer||"").matchAll(/\[S(\d+)\]/g)].map(m=>Number(m[1]));
  if(!refs.length||refs.some(n=>n<1||n>sources.length))return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const cited=[...new Set(refs)].map(n=>sources[n-1]);
  const ex=extractiveQuote(answer,cited);
  if(!ex)return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const idx=sources.indexOf(ex.source)+1;
  // Publish only the verbatim approved excerpt. Model paraphrase, negation,
  // numbers, dates, objects and conditions are discarded, so a reversed or
  // altered claim cannot be presented as an official conclusion.
  const clean=`Theo học liệu đã duyệt: “${ex.quote}” [S${idx}]\n\nNguồn đã duyệt: [S${idx}] ${ex.source.title}${ex.source.source?` — ${ex.source.source}`:""}`;
  return{ok:true,answer:clean,citations:[ex.source]};
}
export function aiPromptWithSources(question:string,sources:ApprovedSource[]):string{
  return `Chỉ trích dẫn nguyên văn đoạn liên quan từ nguồn đã duyệt dưới đây, kèm [S1], [S2]... đúng số nguồn. Không diễn giải lại, không thêm số liệu/thời gian/đối tượng/điều kiện ngoài đoạn trích. Nếu nguồn không đủ, nói chưa đủ căn cứ.\n\n${sources.map((s,i)=>`[S${i+1}] ${s.title}\n${s.text}`).join("\n\n")}\n\nCâu hỏi: ${question}`;
}
