import { MemoryQualityStore, QualityActor, StoredQualityRecord, canReadQualityRecord, normalizeQualityRecord, assertCanWriteQuality, isQualityManager, hasMilitiaScope, QualityRecordError, canonicalInteractivePromptId, publicInteractiveAggregate, publicInteractiveAnswer, redactInteractiveRecords, qualityCounts, classifyScore, resolveRegisterSource, registerRefsOf, registerSourceKeys, assertRegisterPeriodOpen, lockedRegisterPeriods } from "../../utils/educationQualityRecords";
import { quizRepository } from "./quizRepository";
import { centralizedRepository } from "./centralizedRepository";
import { examRepository } from "./examRepository";
import { resolveAttemptKind, attemptScore } from "../../utils/assessment";

const memory = new MemoryQualityStore();
async function allRaw(){if(useMemory())return[...memory.records.values()];const supabase=await client();const rows:any[]=[];let cursor:string|undefined;for(;;){let q=supabase.from("education_quality_records").select("*").is("deleted_at",null).order("id",{ascending:true}).limit(200);if(cursor)q=q.gt("id",cursor);const{data,error}=await q;if(error)throw error;if(!data?.length)break;rows.push(...data);cursor=data[data.length-1].id;}return rows.map(fromRow);}
async function qualityContext(actor?:QualityActor){
 if(useMemory())return memory.context;
 // No catch-to-empty here: a failed backend read must surface as an error,
 // never as fabricated zero counts / missing confirmed results.
 // REG-01: every attempt is passed with its real kind/status/grading so the
 // register resolver can reject mock/practice/ungraded/wrong-unit sources;
 // only graded official attempts (score 0 included) aggregate into the book.
 const [questions,sessions,participants,attempts,exams]=await Promise.all([quizRepository.getQuestions(),centralizedRepository.listSessions(),centralizedRepository.listParticipants(),examRepository.getExamAttemptsScoped({}),examRepository.getExams()]);
 const unitByLearner=new Map((actor?.subjectDirectory||[]).map(u=>[u.id,String(u.organizationName||u.unit||"")]));
 const confirmedResults=attempts.map((a:any)=>{
  const score=attemptScore(a);const submittedAt=String(a.submittedAt||"");
  const period=/^\d{4}-\d{2}/.test(submittedAt)&&Number.isFinite(Date.parse(submittedAt))?submittedAt.slice(0,7):"";
  return{id:String(a.id),aliases:[a.resultId,a.attemptId,a.ResultID,a.AttemptID].filter(Boolean).map(String),
   learnerId:String(a.userId||a.learnerId||""),period,score,result:score===null?"":classifyScore(score),
   source:"backend:official_exam",kind:resolveAttemptKind(a,exams)||"unknown",status:String(a.status||""),
   gradedByBackend:a.gradedByBackend===true,unit:unitByLearner.get(String(a.userId||a.learnerId||""))||undefined,
   submittedAt:submittedAt||undefined,baselineAttemptId:a.baselineAttemptId||undefined,
   remediationAssignmentId:a.remediationAssignmentId||undefined};});
 return{questions,sessions,participants,confirmedResults};}
// REG-02 concurrent writes: serialize quality upserts in-process so two
// simultaneous register creations cannot both pass the duplicate check.
// Cross-instance Supabase races are backstopped by the unique index in
// schema.sql (unit, learner, period) + the 23505 re-read below.
let qualityWriteChain:Promise<unknown>=Promise.resolve();
function withQualityWriteLock<T>(fn:()=>Promise<T>):Promise<T>{
 const run=qualityWriteChain.then(fn,fn);qualityWriteChain=run.catch(()=>undefined);return run;}
export async function assertOfficialPeriodOpen(unit:string,period:string){
 assertRegisterPeriodOpen(await allRaw(),unit,period);}
async function seededStore(){const store=new MemoryQualityStore(await qualityContext());for(const r of await allRaw())store.records.set(r.id,r);return store;}
// Roster for interactive aggregates: eligible participants/unanswered come
// from the centralized-session roster (absent/excused excluded), resolved
// through the canonical launch so a twin prompt id reports the same session.
function interactiveRosterOpts(records:StoredQualityRecord[],promptId:string,context:any){
 const canonicalId=canonicalInteractivePromptId(records,promptId);
 const prompt=records.find(r=>r.id===canonicalId&&r.type==="interactive"&&r.payload?.kind==="prompt");
 const sessionId=String(prompt?.payload?.sessionId||"");
 const session=(context?.sessions||[]).find((s:any)=>s.id===sessionId);
 return{participants:context?.participants,participantIds:session?.participantUserIds,sessionId:sessionId||undefined};}

async function persist(record:StoredQualityRecord,created:boolean){if(useMemory()){memory.records.set(record.id,record);return;}const supabase=await client();const q=created?supabase.from("education_quality_records").insert(toRow(record)):supabase.from("education_quality_records").update(toRow(record)).eq("id",record.id).eq("version",record.version-1);const{data,error}=await q.select("id");if(error)throw error;if(!data?.length)throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);}
const useMemory = () => process.env.CDS_ISOLATED_TEST_BACKEND === "memory";
async function client() { return (await import("../supabaseClient")).supabase; }
const fromRow=(r:any):StoredQualityRecord=>({id:r.id,type:r.record_type,learnerId:r.learner_id||"",unit:r.unit||"",villageId:r.village_id||undefined,militiaCategory:r.militia_category||undefined,createdBy:r.created_by,assignedTo:r.assigned_to||undefined,status:r.status,payload:r.payload||{},version:Number(r.version||1),createdAt:r.created_at,updatedAt:r.updated_at,deletedAt:r.deleted_at||undefined,migrationBatchId:r.migration_batch_id||undefined,imported:!!r.imported});
const toRow=(r:StoredQualityRecord)=>({id:r.id,record_type:r.type,learner_id:r.learnerId||null,unit:r.unit,village_id:r.villageId||null,militia_category:r.militiaCategory||null,created_by:r.createdBy,assigned_to:r.assignedTo||null,status:r.status,payload:r.payload,version:r.version,created_at:r.createdAt,updated_at:r.updatedAt,deleted_at:r.deletedAt||null,migration_batch_id:r.migrationBatchId||null,imported:!!r.imported});

export const educationQualityRepository={
  async list(actor:QualityActor){
    if(useMemory())return memory.list(actor);
    const supabase=await client();const rows:any[]=[];const pageSize=200;let cursorUpdated:string|undefined,cursorId:string|undefined;
    for(;;){
      let query=supabase.from("education_quality_records").select("*").is("deleted_at",null);
      if(actor.role!=="admin"){
        const unit=String(actor.organizationName||actor.unit||"");
        const manager=["leader","political_officer","instructor"].includes(String(actor.role));
        query=manager&&unit?query.or(`learner_id.eq.${actor.id},created_by.eq.${actor.id},assigned_to.eq.${actor.id},unit.eq.${unit}`)
          :query.or(`learner_id.eq.${actor.id},created_by.eq.${actor.id},assigned_to.eq.${actor.id}`);
      }
      if(cursorUpdated&&cursorId)query=query.or(`updated_at.lt.${cursorUpdated},and(updated_at.eq.${cursorUpdated},id.gt.${cursorId})`);
      const{data,error}=await query.order("updated_at",{ascending:false}).order("id",{ascending:true}).limit(pageSize);
      if(error)throw error;
      if(!data||data.length===0)break;
      rows.push(...data);
      const last=data[data.length-1];cursorUpdated=last.updated_at;cursorId=last.id;
    }
    const all=rows.map(fromRow);return redactInteractiveRecords(all.filter(r=>canReadQualityRecord(actor,r)),all);
  },
  async counts(actor:QualityActor){return qualityCounts(await this.list(actor));},
  async upsert(actor:QualityActor,input:any,expectedVersion?:number):Promise<any>{return withQualityWriteLock(()=>this.upsertLocked(actor,input,expectedVersion));},
  async upsertLocked(actor:QualityActor,input:any,expectedVersion?:number){
    if(useMemory()){Object.assign(memory.context,await qualityContext());return memory.upsert(actor,input,expectedVersion);}
    const supabase=await client();const id=String(input?.id||"");
    const{data:existingRow,error:readError}=await supabase.from("education_quality_records").select("*").eq("id",id).maybeSingle();
    if(readError)throw readError;const existing=existingRow?fromRow(existingRow):undefined;
    if(existing?.deletedAt)throw new QualityRecordError("RECORD_DELETED","Bản ghi đã rollback/xóa mềm; không được tạo lại hoặc cập nhật cùng ID.",409);
    const next=normalizeQualityRecord(actor,input,existing);const allRecords=await allRaw();
    if(!existing&&next.type==="resolution_task"){const norm=(v:unknown)=>String(v??"").trim().toLocaleLowerCase("vi").replace(/\s+/g," ");
      const dup=allRecords.find(r=>r.type==="resolution_task"&&!r.deletedAt&&r.status!=="completed"&&r.learnerId===next.learnerId
        &&norm(r.payload.title)===norm(next.payload.title)&&norm(r.payload.basis)===norm(next.payload.basis)
        &&String(r.payload.planId||"")===String(next.payload.planId||"")&&String(r.payload.dueDate||"")===String(next.payload.dueDate||""));
      if(dup)return{record:dup,created:false,idempotent:true};}
    if(!existing&&next.type==="inspection"){const norm=(v:unknown)=>String(v??"").trim().toLocaleLowerCase("vi").replace(/\s+/g," ");
      const dup=allRecords.find(r=>r.type==="inspection"&&!r.deletedAt&&r.unit===next.unit&&r.learnerId===next.learnerId
        &&String(r.payload.kind||"")===String(next.payload.kind||"")&&String(r.payload.period||"")===String(next.payload.period||"")
        &&norm(r.payload.basis)===norm(next.payload.basis)&&String(r.payload.linkedRef||"")===String(next.payload.linkedRef||"")
        &&String(r.payload.dossierRef||"")===String(next.payload.dossierRef||""));
      if(dup)return{record:dup,created:false,idempotent:true};}
    const ctx=await qualityContext(actor);
    if(!existing&&next.type==="register"&&next.status==="open"){
      const resolved=resolveRegisterSource(ctx,next.learnerId,next.unit,String(next.payload.sourceRef||""),String(next.payload.period||""));
      const dup=allRecords.find(r=>r.type==="register"&&!r.deletedAt&&r.learnerId===next.learnerId&&r.unit===next.unit&&
        (String(r.payload.period||"")===resolved.period||registerRefsOf(r).some(k=>resolved.sourceRefs.includes(k)||registerSourceKeys(resolved.confirmed).includes(k))));
      if(dup){assertRegisterPeriodOpen(allRecords.filter(r=>r.id!==dup.id),next.unit,resolved.period);
        if(dup.status==="locked")throw new QualityRecordError("REGISTER_LOCKED","Kỳ báo cáo đã khóa; không ghi thêm/sửa dữ liệu thuộc kỳ.",409);
        if(resolved.sourceRefs.every(id=>registerRefsOf(dup).includes(id)))return{record:dup,created:false,idempotent:true};
        let hist:any[]=[];try{hist=JSON.parse(String(dup.payload.history||"[]"))}catch{}
        hist.push({action:"aggregated",at:new Date().toISOString(),by:actor.id,sourceRef:resolved.confirmed.id,sourceRefs:resolved.sourceRefs});
        const updated:StoredQualityRecord={...dup,version:dup.version+1,updatedAt:new Date().toISOString(),
          payload:{...dup.payload,period:resolved.period,sourceRefs:JSON.stringify(resolved.sourceRefs),
            aggregate:JSON.stringify(resolved.aggregate),source:"backend:official_exam",computedFrom:"backend_confirmed_result",
            result:dup.payload.manualAdjustment==="true"?dup.payload.result:resolved.result,history:JSON.stringify(hist)}};
        await persist(updated,false);return{record:updated,created:false,idempotent:false};}}
    assertCanWriteQuality(actor,next,existing,{records:allRecords,...ctx});
    if(existing&&JSON.stringify(existing.payload)===JSON.stringify(next.payload)&&existing.status===next.status)return{record:existing,created:false,idempotent:true};
    if(existing&&expectedVersion!==existing.version)throw new QualityRecordError("VERSION_CONFLICT","Bản ghi đã thay đổi trên máy chủ; hãy tải lại trước khi sửa.",409);
    let query=existing?supabase.from("education_quality_records").update(toRow(next)).eq("id",id).eq("version",existing.version):supabase.from("education_quality_records").insert(toRow(next));
    const{data,error}=await query.select("*").single();
    if(error){if(!existing&&(String(error.code)==="23505"||/duplicate|unique/i.test(String(error.message)))){
      if(next.type==="register"){const all=await allRaw();const dup=all.find(r=>r.type==="register"&&!r.deletedAt&&r.learnerId===next.learnerId&&r.unit===next.unit&&String(r.payload.period||"")===String(next.payload.period||""));
        if(dup)return{record:dup,created:false,idempotent:true};}
      const{data:raced}=await supabase.from("education_quality_records").select("*").eq("id",id).maybeSingle();
      if(raced){const rec=fromRow(raced);if(rec.type===next.type&&rec.status===next.status&&JSON.stringify(rec.payload)===JSON.stringify(next.payload))return{record:rec,created:false,idempotent:true};
        throw new QualityRecordError("VERSION_CONFLICT","Mã lượt phát đã tồn tại với nội dung khác; hãy tải lại.",409);}}
      throw error;}
    return{record:fromRow(data),created:!existing,idempotent:false};
  },

  async answerInteractive(actor:QualityActor,promptId:string,choice:number){
    const store=await seededStore();const r=store.answerInteractive(actor,promptId,choice);
    try{await persist(r.record,r.created);}
    catch(e:any){if(!r.created||!(String(e?.code)==="23505"||/duplicate|unique/i.test(String(e?.message||e))))throw e;
      const raced=await seededStore();const existing=raced.answerInteractive(actor,promptId,choice);
      const racedRecords=[...raced.records.values()];
      return publicInteractiveAnswer(existing,raced.records.get(promptId),racedRecords,raced.context.now,interactiveRosterOpts(racedRecords,promptId,raced.context));}
    const records=[...store.records.values()];
    return publicInteractiveAnswer(r,store.records.get(promptId),records,store.context.now,interactiveRosterOpts(records,promptId,store.context));},
  async generateSpacedReviews(actor:QualityActor,attemptId:string,questions:any[],answers:Record<string,number[]>){const store=await seededStore();store.context.questions=questions;const before=new Map([...store.records.values()].map(r=>[r.id,r.version]));const out=store.generateSpacedReviews(actor,attemptId,questions,answers);for(const r of out)if(before.get(r.id)!==r.version)await persist(r,!before.has(r.id));return out;},
  async answerSpacedReview(actor:QualityActor,id:string,choice:number){const store=await seededStore();const r=store.answerSpacedReview(actor,id,choice);await persist(r.record,false);return r;},
  async interactiveAggregate(actor:QualityActor,promptId:string){
    const [records,context]=await Promise.all([allRaw(),qualityContext()]);
    const opts=interactiveRosterOpts(records,promptId,context);
    if(isQualityManager(actor))
      return publicInteractiveAggregate(records,promptId,(context as any).now,{...opts,audience:"manager"});
    // Learner: only roster participants of the prompt's session; backend
    // withholds correctness + per-option distribution until close.
    const roster=(context?.participants||[]).some((pt:any)=>pt.sessionId===opts.sessionId&&pt.userId===actor.id)
      ||(opts.participantIds||[]).includes(actor.id);
    if(!roster)throw new QualityRecordError("FORBIDDEN","Không thuộc đối tượng buổi học.",403);
    return publicInteractiveAggregate(records,promptId,(context as any).now,{...opts,audience:"learner"});},
  async migrate(actor:QualityActor,batchId:string,inputs:any[]){
    if(useMemory())return memory.migrate(actor,batchId,inputs);
    let created=0,skipped=0;const errors:any[]=[];
    const supabase=await client();
    for(let index=0;index<inputs.length;index++){try{
      const id=String(inputs[index]?.id||"");
      const{data:existingRow,error:readError}=await supabase.from("education_quality_records").select("id").eq("id",id).maybeSingle();
      if(readError)throw readError;
      if(existingRow){skipped++;continue;}
      const next=normalizeQualityRecord(actor,inputs[index],undefined,new Date().toISOString(),{migrationBatchId:batchId,imported:true});
      assertCanWriteQuality(actor,next,undefined,{records:await allRaw(),...(await qualityContext(actor)),migration:true});
      const{error:insertError}=await supabase.from("education_quality_records").insert(toRow(next));
      if(insertError){if(String(insertError.code)==="23505"||/duplicate|unique/i.test(String(insertError.message))){skipped++;continue;}throw insertError;}
      created++;
    }catch(e:any){errors.push({index,code:e.code||"ERROR",error:e.message});}}
    return{batchId,created,skipped,errors,total:inputs.length};
  },
  async rollback(actor:QualityActor,batchId:string){
    if(useMemory())return memory.rollback(actor,batchId);
    if(!isQualityManager(actor))throw new QualityRecordError("FORBIDDEN","Chỉ cán bộ quản lý mới rollback đợt chuyển đổi.",403);
    const supabase=await client();const now=new Date().toISOString();
    const rows:any[]=[];let rollbackCursor:string|undefined;
    for(;;){
      let q=supabase.from("education_quality_records").select("*").eq("migration_batch_id",batchId).eq("imported",true).eq("version",1).is("deleted_at",null);
      if(actor.role!=="admin")q=q.eq("unit",String(actor.organizationName||actor.unit||""));
      if(rollbackCursor)q=q.gt("id",rollbackCursor);
      const{data,error:readError}=await q.order("id",{ascending:true}).limit(200);
      if(readError)throw readError;
      if(!data||data.length===0)break;
      rows.push(...data);rollbackCursor=data[data.length-1].id;
    }
    const actorUnit=String(actor.organizationName||actor.unit||"");
    const batchRecords=(rows||[]).map(fromRow).filter(r=>actor.role==="admin"||r.unit===actorUnit);
    const allRecords=await allRaw();
    if(batchRecords.some(r=>r.type==="register"&&(r.status==="locked"||lockedRegisterPeriods(allRecords,r.unit).has(String(r.payload.period||"")))))
      throw new QualityRecordError("REGISTER_LOCKED","Đợt chuyển đổi chứa sổ thuộc kỳ đã khóa; không rollback dữ liệu kỳ đã khóa.",409);
    const ids=batchRecords.map(r=>r.id);
    if(!ids.length)return{batchId,rolledBack:0};
    let rolledBack=0;
    for(let i=0;i<ids.length;i+=100){
      const chunk=ids.slice(i,i+100);
      const{data,error}=await supabase.from("education_quality_records").update({deleted_at:now,updated_at:now,version:2}).in("id",chunk).eq("migration_batch_id",batchId).eq("imported",true).eq("version",1).is("deleted_at",null).select("id");
      if(error)throw error;rolledBack+=data?.length||0;
    }
    return{batchId,rolledBack};
  }
};
