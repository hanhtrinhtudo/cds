import React,{useEffect,useState} from "react";
import {educationQualityService} from "../services/educationQualityService";
import {approvedScenarios,registerCsv,spacedDueDates,inspectionKind} from "../utils/cdsV2";
const sections=[["plan","Kế hoạch"],["lesson","Bài giảng"],["library","Thư viện"],["interactive","Lớp tương tác"],["spaced_review","Ôn ngắt quãng"],["scenario","Tình huống duyệt"],["register","Sổ đăng ký"],["inspection","Phúc tra"],["resolution_task","Nghị quyết (QĐ19)"]] as const;
export default function CdsV2Center({currentUser}:{currentUser:any}){
 const [rows,setRows]=useState<any[]>([]);const [type,setType]=useState<string>("plan");const [msg,setMsg]=useState("Đang tải dữ liệu backend…");const [form,setForm]=useState<any>({status:"draft"});
 const manager=["admin","leader","political_officer","instructor"].includes(String(currentUser?.role||"").toLowerCase());
 const load=async()=>{try{setRows(await educationQualityService.loadRemoteRecords());setMsg("")}catch(e:any){setMsg(e.message||"Không tải được dữ liệu backend.")}};
 useEffect(()=>{load()},[]);
 const visible=rows.filter(r=>r.type===type);
 const save=async()=>{try{const payload={...form};if(type==="spaced_review"){payload.learnerId=currentUser.id;payload.dueAt=spacedDueDates(new Date().toISOString())[0]}await educationQualityService.saveRecord(type as any,{id:educationQualityService.createId(type),...payload});setMsg("Đã lưu trên backend.");load()}catch(e:any){setMsg(e.message)}};
 const field=(k:string,label:string)=><label className="block text-sm font-semibold">{label}<input className="mt-1 w-full rounded-lg border p-2" value={form[k]||""} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>;
 return <section className="mx-auto w-full max-w-6xl space-y-4 p-4"><h2 className="text-2xl font-extrabold">Giáo dục chính trị V2</h2>
 <p className="text-sm text-[var(--app-color-text-muted)]">Kế hoạch đã phê duyệt → bài giảng thông qua → lớp tương tác → ôn tập → hồ sơ/sổ đăng ký. Dữ liệu chính thức từ backend; không suy diễn tư tưởng/kỷ luật.</p>
 <nav className="flex flex-wrap gap-2">{sections.map(([id,label])=><button key={id} onClick={()=>setType(id)} className={`min-h-11 rounded-lg px-3 font-bold ${type===id?"bg-[var(--app-color-brand-primary)] text-white":"bg-white border"}`}>{label}</button>)}</nav>
 {msg&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">{msg}</p>}
 {(manager||["interactive","spaced_review"].includes(type))&&<div className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-3">
 {field("title","Tên/nội dung")}{field("planId","Mã kế hoạch")}{field("basis","Căn cứ")}{field("source","Nguồn")}{field("approver","Cấp phê duyệt")}{field("sessionId","Mã buổi học")}{field("topicId","Mã chủ đề")}{field("period","Kỳ")}{field("learnerId","Mã người học")}{field("result","Kết quả")}{field("kind","Loại (retest/appeal/inspection)")}{field("context","Bối cảnh tình huống")}{field("question","Câu hỏi")}{field("guidance","Hướng xử lý")}
 <label className="block text-sm font-semibold">Trạng thái<select className="mt-1 w-full rounded-lg border p-2" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{["draft","registered","approved","active","submitted","published","open","pre","teaching","question","post","closed","scheduled","due","completed","locked","prepared","assigned","in_progress","retired"].map(s=><option key={s}>{s}</option>)}</select></label>
 <button onClick={save} className="min-h-11 self-end rounded-lg bg-[var(--app-color-brand-primary)] px-4 font-bold text-white">Lưu backend</button></div>}
 <div className="space-y-2">{(type==="scenario"?approvedScenarios(visible):visible).map(r=><article key={r.id} className="rounded-xl border bg-white p-4"><strong>{r.payload?.title||r.payload?.topicId||r.id}</strong><p className="text-sm">Trạng thái: {r.status} · Kế hoạch: {r.payload?.planId||"—"} · Nguồn: {r.payload?.source||r.payload?.basis||"—"}{type==="inspection"?` · ${inspectionKind(r.payload?.kind)}`:""}</p></article>)}
 {!visible.length&&<p className="rounded-xl border bg-white p-6 text-center font-semibold">Chưa có dữ liệu đã duyệt/backend cho mục này.</p>}</div>
 {type==="register"&&visible.length>0&&<button className="min-h-11 rounded-lg border bg-white px-4 font-bold" onClick={()=>{const blob=new Blob([registerCsv(visible.map(r=>r.payload))],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="so-dang-ky-ket-qua.csv";a.click()}}>Xuất sổ đăng ký CSV</button>}
 </section>}
