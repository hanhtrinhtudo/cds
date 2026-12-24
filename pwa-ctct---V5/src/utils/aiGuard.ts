export interface ApprovedSource { id:string; title:string; text:string; source?:string; status:string; type?:string; topicId?:string; versionLabel?:string; }
export interface SourceScope { topicId?:string; versionLabel?:string; source?:string; title?:string; }
export const AI_NO_SOURCE = "Chưa đủ căn cứ từ học liệu đã duyệt để trả lời chính thức. Đồng chí vui lòng đối chiếu tài liệu/hướng dẫn có thẩm quyền hoặc báo cán bộ giảng dạy bổ sung nguồn đã duyệt.";
const norm=(s:string)=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d");
const words=(s:string)=>new Set(norm(s).split(/[^a-z0-9]+/).filter(w=>w.length>2));
const TEST_MARKERS=new Set(["test","demo","fixture","synthetic","sample","thunghiem"]);
const isTestRecord=(r:any)=>{const p=r?.payload||{};const hay=norm([r?.id,p.title,p.topic,p.source,p.basis,p.versionLabel].filter(Boolean).join(" "));
  return hay.split(/[^a-z0-9]+/).some(w=>TEST_MARKERS.has(w))||/thu nghiem|du lieu mau|bai mau/.test(hay);};
export function isApprovedSource(r:any):boolean{
  const type=r?.type, status=r?.status,p=r?.payload||{};
  if(isTestRecord(r))return false; // TEST/demo material is never an official source.
  if(["lesson","library","scenario"].includes(type))
    return status==="published"&&!!String(p.source||"").trim()&&!!String(p.versionLabel||"").trim()&&!!String(p.content||p.contentRef||p.guidance||"").trim();
  return type==="plan"&&["approved","active"].includes(status)&&!!String(p.basis||"").trim();
}
export function sourceFromRecord(r:any):ApprovedSource{
  const p=r.payload||{};
  return {id:String(r.id),title:String(p.title||p.topic||r.id),status:String(r.status),type:String(r.type),
    topicId:String(p.topicId||""),versionLabel:String(p.versionLabel||""),
    source:String(p.source||p.basis||""),
    text:[p.title,p.topic,p.context,p.question,p.guidance,p.explanation,p.basis,p.source,p.program,p.content,p.contentRef].filter(Boolean).join("\n").slice(0,4000)};
}
export function retrieveApprovedSources(question:string,records:any[],limit=4,scope:SourceScope={}):ApprovedSource[]{
  const qAll=words(question); if(!qAll.size)return[];
  let q=new Set([...qAll].filter(w=>!STOP.has(w))); if(!q.size)q=qAll;
  const exact=(value:string|undefined,wanted:string|undefined)=>!wanted||norm(String(value||"")).trim()===norm(wanted).trim();
  return records.filter(isApprovedSource).map(sourceFromRecord)
    .filter(s=>exact(s.topicId,scope.topicId)&&exact(s.versionLabel,scope.versionLabel)&&exact(s.source,scope.source)&&exact(s.title,scope.title))
    .map(s=>{const w=words(s.title+" "+s.text);let score=0;q.forEach(x=>{if(w.has(x))score++});
      const titlePhrase=norm(s.title).trim();const exactTitle=titlePhrase.length>=8&&norm(question).includes(titlePhrase);
      return{s,score,exactTitle};})
    .filter(x=>x.exactTitle||(x.score>=2&&x.score/q.size>=0.5))
    .sort((a,b)=>Number(b.exactTitle)-Number(a.exactTitle)||b.score-a.score).slice(0,limit).map(x=>x.s);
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
  if(!ex.source.source||(["lesson","library","scenario"].includes(ex.source.type||"")&&!ex.source.versionLabel))return{ok:false,answer:AI_NO_SOURCE,citations:[]};
  const clean=`Theo học liệu đã duyệt: “${ex.quote}” [S${idx}]\n\nNguồn đã duyệt: [S${idx}] ${ex.source.title}${ex.source.versionLabel?` · Phiên bản ${ex.source.versionLabel}`:""}${ex.source.source?` — ${ex.source.source}`:""}`;
  return{ok:true,answer:clean,citations:[ex.source]};
}
export function aiPromptWithSources(question:string,sources:ApprovedSource[]):string{
  return `Chỉ trích dẫn nguyên văn đoạn liên quan từ nguồn đã duyệt dưới đây, kèm [S1], [S2]... đúng số nguồn. Không diễn giải lại, không thêm số liệu/thời gian/đối tượng/điều kiện ngoài đoạn trích. Nếu nguồn không đủ, nói chưa đủ căn cứ.\n\n${sources.map((s,i)=>`[S${i+1}] ${s.title}${s.topicId?` · topicId=${s.topicId}`:""}${s.versionLabel?` · phiên bản ${s.versionLabel}`:""}${s.source?` · nguồn ${s.source}`:""}\n${s.text}`).join("\n\n")}\n\nCâu hỏi: ${question}`;
}
