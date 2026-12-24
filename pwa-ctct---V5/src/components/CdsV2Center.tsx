import React, { useEffect, useMemo, useState } from "react";
import { educationQualityService } from "../services/educationQualityService";
import { militiaService } from "../services/militiaService";
import { approvedScenarios, registerCsv, inspectionKind, anonymousAggregate } from "../utils/cdsV2";

type Area = "admin-plan" | "admin-education" | "admin-exams" | "admin-quality" | "learner-learning" | "learner-review" | "learner-explore";
type RecType = "plan" | "lesson" | "library" | "interactive" | "spaced_review" | "scenario" | "register" | "inspection" | "resolution_task";
type FieldKind = "text" | "textarea" | "plan" | "lesson" | "learner" | "partyLearner" | "question" | "session" | "topic" | "datetime" | "date" | "month" | "phase" | "inspectionKind" | "result" | "sourceRef";
interface Field { key: string; label: string; kind?: FieldKind; required?: boolean }
interface Business { type: RecType; label: string; title: string; intro: string; createLabel: string; fields: Field[]; transitions: Array<[string, string, string]> }

const AREAS: Record<Area, { heading: string; types: RecType[] }> = {
  "admin-plan": { heading: "Kế hoạch giáo dục", types: ["plan", "lesson", "resolution_task"] },
  "admin-education": { heading: "Tổ chức giáo dục", types: ["lesson", "library", "interactive", "scenario"] },
  "admin-exams": { heading: "Kiểm tra và hồ sơ kết quả", types: ["interactive", "register", "inspection"] },
  "admin-quality": { heading: "Chất lượng và hồ sơ", types: ["register", "inspection", "resolution_task"] },
  "learner-learning": { heading: "Bài giảng và lớp học", types: ["lesson", "library", "interactive"] },
  "learner-review": { heading: "Ôn tập củng cố", types: ["spaced_review", "scenario"] },
  "learner-explore": { heading: "Thư viện và tình huống học tập", types: ["library", "scenario", "resolution_task"] },
};

const BUSINESS: Record<RecType, Business> = {
  plan: { type: "plan", label: "Kế hoạch", title: "Kế hoạch giáo dục đã phê duyệt", intro: "Đăng ký kế hoạch làm căn cứ truy vết bài giảng, nhiệm vụ và buổi học. Phần mềm không thay thế thẩm quyền phê duyệt.", createLabel: "Tạo kế hoạch", fields: [
    { key: "title", label: "Tên kế hoạch", required: true }, { key: "basis", label: "Căn cứ", required: true }, { key: "approver", label: "Cấp phê duyệt", required: true },
    { key: "audience", label: "Đối tượng" }, { key: "program", label: "Nội dung/chương trình", kind: "textarea" },
    { key: "startsAt", label: "Bắt đầu", kind: "datetime" }, { key: "endsAt", label: "Kết thúc", kind: "datetime" }, { key: "evidenceRef", label: "Minh chứng được phép lưu" }],
    transitions: [["draft", "registered", "Đăng ký kế hoạch"], ["registered", "approved", "Ghi nhận phê duyệt"], ["approved", "active", "Đưa vào thực hiện"], ["active", "closed", "Đóng kế hoạch"]] },
  lesson: { type: "lesson", label: "Bài giảng", title: "Bài giảng", intro: "Soạn thảo, trình thông qua, phê duyệt rồi mới phát hành; mỗi lần chuyển trạng thái giữ nguyên bản ghi.", createLabel: "Soạn bài giảng", fields: [
    { key: "title", label: "Tên bài giảng", required: true }, { key: "planId", label: "Kế hoạch đã phê duyệt", kind: "plan", required: true },
    { key: "source", label: "Nguồn tài liệu", required: true }, { key: "instructor", label: "Cán bộ giảng dạy" }, { key: "versionLabel", label: "Phiên bản" },
    { key: "content", label: "Nội dung bài giảng", kind: "textarea" }, { key: "contentRef", label: "Đường dẫn học liệu được phép" }, { key: "reviewQuestions", label: "Câu hỏi củng cố", kind: "textarea" }, { key: "lessonsLearned", label: "Rút kinh nghiệm", kind: "textarea" }],
    transitions: [["draft", "submitted", "Trình thông qua"], ["submitted", "approved", "Phê duyệt"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  library: { type: "library", label: "Thư viện", title: "Thư viện học liệu", intro: "Chỉ phát hành học liệu đã duyệt, có nguồn và phạm vi sử dụng rõ ràng.", createLabel: "Thêm học liệu", fields: [
    { key: "title", label: "Tên học liệu", required: true }, { key: "source", label: "Nguồn", required: true }, { key: "scope", label: "Phạm vi sử dụng", required: true },
    { key: "versionLabel", label: "Phiên bản" }, { key: "content", label: "Nội dung học liệu", kind: "textarea" }, { key: "contentRef", label: "Đường dẫn được phép" }],
    transitions: [["draft", "approved", "Phê duyệt"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  interactive: { type: "interactive", label: "Lớp tương tác", title: "Câu hỏi trong buổi học", intro: "Cán bộ phát câu hỏi đầu, giữa hoặc cuối buổi; người học nhận câu hỏi tự động và backend chấm, tổng hợp ẩn danh.", createLabel: "Phát câu hỏi", fields: [
    { key: "sessionId", label: "Buổi học tập trung đã công bố", kind: "session", required: true }, { key: "planId", label: "Kế hoạch đã phê duyệt", kind: "plan" },
    { key: "questionId", label: "Câu hỏi từ ngân hàng", kind: "question", required: true }, { key: "phase", label: "Thời điểm", kind: "phase", required: true },
    { key: "opensAt", label: "Mở nhận trả lời", kind: "datetime", required: true }, { key: "closesAt", label: "Đóng nhận trả lời", kind: "datetime", required: true }],
    transitions: [["question", "closed", "Đóng câu hỏi"]] },
  spaced_review: { type: "spaced_review", label: "Ôn ngắt quãng", title: "Câu hỏi đến hạn ôn", intro: "Lịch ôn do backend tự sinh từ câu trả lời sai và đồng bộ giữa các thiết bị.", createLabel: "", fields: [], transitions: [] },
  scenario: { type: "scenario", label: "Tình huống", title: "Bài tập tình huống", intro: "Chỉ công bố tình huống đã duyệt, có hướng xử lý, giải thích, căn cứ và nguồn.", createLabel: "Soạn tình huống", fields: [
    { key: "title", label: "Tên tình huống", required: true }, { key: "topic", label: "Chủ đề" }, { key: "context", label: "Bối cảnh", kind: "textarea", required: true },
    { key: "question", label: "Câu hỏi", kind: "textarea", required: true }, { key: "guidance", label: "Hướng xử lý", kind: "textarea", required: true },
    { key: "explanation", label: "Giải thích", kind: "textarea" }, { key: "basis", label: "Căn cứ", required: true }, { key: "source", label: "Nguồn", required: true }, { key: "versionLabel", label: "Phiên bản" }],
    transitions: [["draft", "approved", "Phê duyệt"], ["approved", "published", "Phát hành"], ["published", "retired", "Lưu trữ"]] },
  register: { type: "register", label: "Sổ đăng ký", title: "Sổ đăng ký kết quả giáo dục", intro: "Số liệu tự tổng hợp từ kết quả kiểm tra backend đã xác nhận; điều chỉnh thủ công phải có căn cứ và lưu lịch sử. Khóa kỳ để bảo toàn báo cáo.", createLabel: "Tổng hợp vào sổ", fields: [
    { key: "learnerId", label: "Người học", kind: "learner", required: true },
    { key: "sourceRef", label: "Kết quả backend đã xác nhận", kind: "sourceRef", required: true },
    { key: "period", label: "Kỳ báo cáo", kind: "month" }, { key: "result", label: "Kết quả (chỉ điều chỉnh khi có căn cứ)", kind: "result" },
    { key: "adjustmentBasis", label: "Căn cứ điều chỉnh thủ công" }],
    transitions: [["open", "locked", "Khóa kỳ"]] },
  inspection: { type: "inspection", label: "Hồ sơ phúc tra", title: "Hồ sơ phục vụ kiểm tra, phúc tra", intro: "Tổng hợp hồ sơ phục vụ cấp có thẩm quyền; phân biệt kiểm tra lại, phúc khảo và phúc tra.", createLabel: "Lập hồ sơ", fields: [
    { key: "kind", label: "Loại hồ sơ", kind: "inspectionKind", required: true }, { key: "period", label: "Kỳ", kind: "month", required: true },
    { key: "basis", label: "Căn cứ", required: true }, { key: "dossierRef", label: "Hồ sơ/minh chứng" }],
    transitions: [["prepared", "submitted", "Trình hồ sơ"], ["submitted", "closed", "Đóng hồ sơ"]] },
  resolution_task: { type: "resolution_task", label: "Nhiệm vụ nghị quyết", title: "Nghiên cứu, học tập nghị quyết", intro: "Chỉ giao cho đúng đối tượng áp dụng theo Quy định 19, kèm kế hoạch hành động cá nhân.", createLabel: "Giao nhiệm vụ", fields: [
    { key: "learnerId", label: "Đảng viên/cán bộ thuộc diện", kind: "partyLearner", required: true }, { key: "title", label: "Nội dung nghị quyết", required: true },
    { key: "basis", label: "Căn cứ", required: true }, { key: "dueDate", label: "Hạn hoàn thành", kind: "date" }, { key: "actionPlan", label: "Kế hoạch hành động", kind: "textarea" }],
    transitions: [["assigned", "in_progress", "Bắt đầu thực hiện"], ["in_progress", "completed", "Xác nhận hoàn thành"]] },
};

const STATUS_VN: Record<string, string> = { draft: "Đang soạn thảo", registered: "Đã đăng ký", approved: "Đã phê duyệt", active: "Đang thực hiện", closed: "Đã đóng", submitted: "Đã trình thông qua", published: "Đã phát hành", retired: "Đã lưu trữ", open: "Đang mở", question: "Đang nhận trả lời", answered: "Đã trả lời", scheduled: "Đã xếp lịch ôn", due: "Đến hạn ôn", completed: "Đã hoàn thành", locked: "Đã khóa kỳ", prepared: "Đã chuẩn bị", assigned: "Đã giao", in_progress: "Đang thực hiện" };
const PHASE_VN: Record<string, string> = { pre: "Đầu buổi", mid: "Giữa buổi", post: "Cuối buổi" };
const inputCls = "mt-1 min-h-11 w-full rounded-lg border bg-white p-2 font-normal";
const btnCls = "min-h-11 rounded-lg px-3 font-bold";
const fmtDate = (v?: string) => v ? new Date(v).toLocaleString("vi-VN") : "—";
const toLocalInput = (v?: string) => { if (!v) return ""; const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

export default function CdsV2Center({ currentUser, users = [], questions = [], topics = [], area }: { currentUser: any; users?: any[]; questions?: any[]; topics?: any[]; area?: Area }) {
  const manager = ["admin", "leader", "political_officer", "instructor"].includes(String(currentUser?.role || "").toLowerCase());
  const effectiveArea: Area = area || (manager ? "admin-education" : "learner-learning");
  const types = AREAS[effectiveArea].types;
  const [rows, setRows] = useState<any[]>([]);
  const [type, setType] = useState<RecType>(types[0]);
  const [msg, setMsg] = useState("Đang tải dữ liệu…");
  const [form, setForm] = useState<any>({});
  const [editing, setEditing] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [opened, setOpened] = useState<any>(null);
  const [takeaway, setTakeaway] = useState("");
  const biz = BUSINESS[type];

  const load = async () => { try { setRows(await educationQualityService.loadRemoteRecords());
    try { const r:any = await militiaService.centralizedSessions(); setSessions(r.items || r.sessions || []); } catch { setSessions([]); }
    setMsg(""); } catch (e: any) { setMsg(e.message || "Không tải được dữ liệu backend."); } };
  useEffect(() => { load(); }, []);
  useEffect(() => { setType(types[0]); setEditing(null); setForm({}); }, [effectiveArea]);
  useEffect(() => {
    if (!["interactive", "spaced_review"].includes(type)) return;
    const t = setInterval(load, 3000); const on = () => load();
    window.addEventListener("online", on);
    return () => { clearInterval(t); window.removeEventListener("online", on); };
  }, [type]);

  const plans = rows.filter(r => r.type === "plan" && ["approved", "active"].includes(r.status));
  const lessons = rows.filter(r => r.type === "lesson");
  const visible = useMemo(() => rows.filter(r => r.type === type && (type !== "interactive" || r.payload?.kind === "prompt")), [rows, type]);
  const learnerName = (id?: string) => users.find(u => u.id === id)?.fullName || (id === currentUser?.id ? currentUser.fullName : "Người học");
  const planTitle = (id?: string) => plans.find(p => p.id === id)?.payload?.title || rows.find(r => r.id === id)?.payload?.title || "—";
  const sessionTitle = (id?: string) => sessions.find(t => t.id === id)?.title || "Buổi học tập trung";

  const startCreate = () => {
    setEditing(null);
    const now = new Date();
    setForm(type === "interactive" ? { phase: "pre", opensAt: toLocalInput(now.toISOString()), closesAt: toLocalInput(new Date(now.getTime() + 10 * 60000).toISOString()) } : type === "inspection" ? { kind: "inspection" } : {});
  };
  const startEdit = (r: any) => { setEditing(r); setForm({ ...r.payload }); };
  const payloadFromForm = () => {
    const payload = { ...form };
    for (const f of biz.fields) if (f.kind === "datetime" && payload[f.key]) payload[f.key] = new Date(payload[f.key]).toISOString();
    if (type === "interactive") payload.kind = "prompt";
    return payload;
  };
  const save = async (status?: string) => {
    try {
      const initialStatus = type === "interactive" ? "question" : type === "register" ? "open" : type === "inspection" ? "prepared" : type === "resolution_task" ? "assigned" : "draft";
      const record = editing
        ? { id: editing.id, version: editing.version, learnerId: editing.learnerId || form.learnerId, status: status || editing.status, ...payloadFromForm() }
        : { id: educationQualityService.createId(type), learnerId: form.learnerId, status: status || initialStatus, ...payloadFromForm() };
      await educationQualityService.saveRecord(type as any, record);
      setMsg(editing ? "Đã cập nhật bản ghi trên backend." : "Đã tạo bản ghi trên backend.");
      setEditing(null); setForm({}); load();
    } catch (e: any) { setMsg(e.message || "Không lưu được dữ liệu."); }
  };
  const transition = async (r: any, status: string) => {
    try {
      await educationQualityService.saveRecord(r.type as any, { id: r.id, version: r.version, learnerId: r.learnerId, status, ...r.payload });
      setMsg("Đã chuyển trạng thái trên cùng bản ghi."); load();
    } catch (e: any) { setMsg(e.message || "Không chuyển được trạng thái."); }
  };
  const answer = async (r: any, choice: number) => {
    try {
      const res = type === "interactive" ? await educationQualityService.answerInteractive(r.id, choice) : await educationQualityService.answerSpacedReview(r.id, choice);
      setMsg(res.correct ? "Backend xác nhận: trả lời đúng." : "Backend xác nhận: chưa đúng." + (res.explanation ? " " + res.explanation : ""));
      load();
    } catch (e: any) { setMsg(e.message || "Mất kết nối; câu trả lời chưa được backend xác nhận, vui lòng thử lại."); }
  };

  const renderField = (f: Field) => {
    const value = f.kind === "datetime" ? toLocalInput(form[f.key]) : (form[f.key] || "");
    const set = (v: string) => setForm({ ...form, [f.key]: v });
    let control: React.ReactNode;
    if (f.kind === "textarea") control = <textarea className={inputCls} rows={3} value={value} required={f.required} onChange={e => set(e.target.value)} />;
    else if (f.kind === "plan") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn kế hoạch đã phê duyệt</option>{plans.map(p => <option key={p.id} value={p.id}>{p.payload?.title}</option>)}</select>;
    else if (f.kind === "lesson") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn bài giảng</option>{lessons.map(p => <option key={p.id} value={p.id}>{p.payload?.title}</option>)}</select>;
    else if (f.kind === "learner" || f.kind === "partyLearner") {
      const options = users.filter(u => f.kind !== "partyLearner" || u.isPartyMember || String(u.position || "").toLowerCase().includes("đảng viên") || ["political_officer", "leader"].includes(String(u.role || "").toLowerCase()));
      control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn người học</option>{options.map(u => <option key={u.id} value={u.id}>{u.fullName}{u.unitName ? ` — ${u.unitName}` : ""}</option>)}</select>;
    }
    else if (f.kind === "question") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn câu hỏi từ ngân hàng</option>{questions.map(q => <option key={q.id} value={q.id}>{q.questionText || q.question || q.title}</option>)}</select>;
    else if (f.kind === "session") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn buổi học tập trung đã công bố</option>{sessions.filter(t => t.status === "published").map(t => <option key={t.id} value={t.id}>{t.title} · {fmtDate(t.startsAt)} · {t.place || ""}</option>)}</select>;
    else if (f.kind === "phase") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}>{Object.entries(PHASE_VN).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
    else if (f.kind === "inspectionKind") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="retest">Kiểm tra lại</option><option value="appeal">Phúc khảo</option><option value="inspection">Phúc tra</option></select>;
    else if (f.kind === "sourceRef") { const opts = rows.filter(r => ["assessment","recognition"].includes(r.type) && (!form.learnerId || r.learnerId === form.learnerId));
      control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}><option value="">Chọn kết quả backend đã xác nhận</option>{opts.map(r => <option key={r.id} value={r.id}>{learnerName(r.learnerId)} · {r.payload?.period || ""} · {r.payload?.result || r.payload?.evidence || r.status}</option>)}</select>; }
    else if (f.kind === "result") control = <select className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)}>{["Giỏi", "Khá", "Đạt", "Không đạt"].map(v => <option key={v}>{v}</option>)}</select>;
    else control = <input type={f.kind === "datetime" ? "datetime-local" : f.kind === "date" ? "date" : f.kind === "month" ? "month" : "text"} className={inputCls} value={value} required={f.required} onChange={e => set(e.target.value)} />;
    return <label key={f.key} className="block text-sm font-semibold">{f.label}{f.required ? " *" : ""}{control}</label>;
  };

  const recordSummary = (r: any) => {
    const p = r.payload || {};
    if (type === "plan") return `${p.basis || "—"} · Phê duyệt: ${p.approver || "—"} · ${fmtDate(p.startsAt)} – ${fmtDate(p.endsAt)}`;
    if (type === "lesson") return `Kế hoạch: ${planTitle(p.planId)} · Nguồn: ${p.source || "—"} · Giảng dạy: ${p.instructor || "—"}`;
    if (type === "library") return `Nguồn: ${p.source || "—"} · Phạm vi: ${p.scope || "—"}`;
    if (type === "scenario") return `${p.context || ""} ${p.guidance ? "Hướng xử lý: " + p.guidance : ""}`;
    if (type === "register") return `Kỳ ${p.period || "—"} · ${learnerName(p.learnerId || r.learnerId)} · Kết quả: ${p.result || "—"}`;
    if (type === "inspection") return `${inspectionKind(p.kind)} · Kỳ ${p.period || "—"} · Căn cứ: ${p.basis || "—"}`;
    if (type === "resolution_task") return `${learnerName(p.learnerId || r.learnerId)} · Căn cứ: ${p.basis || "—"} · Hạn: ${p.dueDate || "—"}`;
    return p.source || p.basis || "";
  };

  const answerCards = (type === "interactive" || type === "spaced_review") && (
    <div className="space-y-2">
      {visible.filter(r => type === "spaced_review" ? r.status !== "completed" && Date.parse(r.payload?.dueAt || "") <= Date.now() : true).map(r => {
        let opts: string[] = []; try { opts = JSON.parse(r.payload?.optionsJson || "[]"); } catch { /* backend prompt without options */ }
        const answers = rows.filter(x => x.payload?.kind === "answer" && x.payload?.promptId === r.id);
        const agg = anonymousAggregate(answers.map(x => ({ choice: x.payload.choice, correct: x.payload.correct === "true" })));
        const mine = answers.some(x => x.learnerId === currentUser.id);
        const closed = type === "interactive" && (r.status === "closed" || Date.parse(r.payload?.closesAt || "") < Date.now());
        return <article key={r.id} className="rounded-xl border bg-white p-4">
          <strong>{r.payload?.questionText || r.payload?.title || "Câu hỏi ôn tập"}</strong>
          <p className="text-sm">{type === "interactive" ? `${sessionTitle(r.payload?.sessionId)} · ${PHASE_VN[r.payload?.phase] || ""} · Nhận trả lời tới ${fmtDate(r.payload?.closesAt)}` : `Đến hạn ôn: ${fmtDate(r.payload?.dueAt)}`}</p>
          <div className="mt-2 flex flex-wrap gap-2">{opts.map((o, i) => <button key={i} disabled={mine || closed} onClick={() => answer(r, i)} className={`${btnCls} border disabled:opacity-50`}>{o}</button>)}</div>
          {mine && <p className="mt-2 text-sm font-semibold">Đã ghi nhận trên backend.</p>}
          {closed && !mine && <p className="mt-2 text-sm font-semibold">Câu hỏi đã đóng.</p>}
          {manager && type === "interactive" && <p className="mt-2 text-sm">Tổng hợp ẩn danh: {agg.total} trả lời · đúng {agg.correctRate == null ? "—" : Math.round(agg.correctRate * 100) + "%"}</p>}
        </article>;
      })}
    </div>
  );

  const listRows = type === "scenario" && !manager ? approvedScenarios(visible) : visible.filter(r => type !== "spaced_review");
  return (
    <section className="mx-auto w-full max-w-6xl space-y-4 p-4" aria-label={AREAS[effectiveArea].heading}>
      <div><h2 className="text-2xl font-extrabold">{AREAS[effectiveArea].heading}</h2><p className="text-sm text-[var(--app-color-text-muted)]">{biz.intro}</p></div>
      <nav className="flex flex-wrap gap-2" aria-label="Nghiệp vụ">{types.map(id => <button key={id} onClick={() => { setType(id); setEditing(null); setForm({}); }} className={`${btnCls} ${type === id ? "bg-[var(--app-color-brand-primary)] text-white" : "border bg-white"}`}>{BUSINESS[id].label}</button>)}</nav>
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">{msg}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-extrabold">{biz.title}</h3>
        {manager && biz.createLabel && <button onClick={startCreate} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>{biz.createLabel}</button>}</div>
      {manager && biz.fields.length > 0 && (
        <form className="grid gap-3 rounded-xl border bg-white p-4 md:grid-cols-2" onSubmit={e => { e.preventDefault(); save(); }}>
          <p className="font-bold md:col-span-2">{editing ? `Chỉnh sửa: ${editing.payload?.title || biz.label}` : biz.createLabel}</p>
          {biz.fields.map(renderField)}
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <button type="submit" className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>{editing ? "Lưu thay đổi" : biz.createLabel}</button>
            {editing && <button type="button" onClick={startCreate} className={`${btnCls} border bg-white`}>Hủy chỉnh sửa</button>}
          </div>
        </form>
      )}
      {answerCards}
      {opened && ["lesson","library"].includes(type) && (
        <article className="rounded-xl border bg-white p-4">
          <h4 className="text-lg font-extrabold">{opened.payload?.title}</h4>
          <p className="text-sm">Phiên bản: {opened.payload?.versionLabel || "—"} · Nguồn: {opened.payload?.source || "—"}</p>
          {opened.payload?.content ? <div className="mt-3 whitespace-pre-wrap">{opened.payload.content}</div> : <p className="mt-3">Nội dung được lưu tại học liệu liên kết dưới đây.</p>}
          {opened.payload?.contentRef && (/^https?:\/\//.test(opened.payload.contentRef)
            ? <a className="mt-2 inline-block font-bold underline" href={opened.payload.contentRef} target="_blank" rel="noreferrer">Mở học liệu được phép</a>
            : <p className="mt-2 text-sm">{opened.payload.contentRef}</p>)}
          {opened.payload?.reviewQuestions && <div className="mt-3 rounded-lg bg-slate-50 p-3"><strong>Câu hỏi củng cố</strong><p className="whitespace-pre-wrap">{opened.payload.reviewQuestions}</p></div>}
          {!manager && <form className="mt-3 space-y-2" onSubmit={async e => { e.preventDefault();
            try { await educationQualityService.saveRecord("reflection" as any, { id: educationQualityService.createId("reflection"), status: "submitted",
              topicId: opened.payload?.planId || opened.id, topicTitle: opened.payload?.title, situationResponse: takeaway,
              commitment: `Đã học ${opened.payload?.title} phiên bản ${opened.payload?.versionLabel || "hiện hành"}`, assignmentId: opened.id, sessionId: opened.id });
              setMsg("Đã lưu bài thu hoạch gắn đúng phiên bản học liệu trên backend."); setTakeaway(""); }
            catch (err:any) { setMsg(err.message || "Chưa lưu được bài thu hoạch."); } }}>
            <label className="block text-sm font-semibold">Bài thu hoạch / trả lời câu hỏi củng cố
              <textarea className={inputCls} rows={3} required value={takeaway} onChange={e => setTakeaway(e.target.value)} /></label>
            <button className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>Nộp bài thu hoạch</button>
          </form>}
        </article>
      )}
      <div className="space-y-2">
        {listRows.map(r => (
          <article key={r.id} className="rounded-xl border bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><strong>{r.payload?.title || r.payload?.questionText || biz.label}</strong>
                <p className="text-sm">Trạng thái: {STATUS_VN[r.status] || r.status}</p>
                <p className="text-sm">{recordSummary(r)}</p></div>
              <div className="flex flex-wrap gap-2">
                {["lesson","library"].includes(type) && r.status === "published" && <button onClick={() => setOpened(r)} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>Mở nội dung học</button>}
              {manager && <div className="flex flex-wrap gap-2">
                <button onClick={() => startEdit(r)} className={`${btnCls} border bg-white`}>Chỉnh sửa</button>
                {biz.transitions.filter(([from]) => from === r.status).map(([, to, label]) => <button key={to} onClick={() => transition(r, to)} className={`${btnCls} bg-[var(--app-color-brand-primary)] text-white`}>{label}</button>)}
              </div>}</div>
            </div>
          </article>
        ))}
        {!visible.length && <p className="rounded-xl border bg-white p-6 text-center font-semibold">Chưa có dữ liệu cho mục này.</p>}
      </div>
      {type === "register" && visible.length > 0 && <button className={`${btnCls} border bg-white`} onClick={() => { const blob = new Blob([registerCsv(visible.map(r => r.payload))], { type: "text/csv" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "so-dang-ky-ket-qua.csv"; a.click(); }}>Xuất sổ đăng ký CSV</button>}
    </section>
  );
}
