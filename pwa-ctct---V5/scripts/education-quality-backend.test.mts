import assert from "node:assert/strict";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords";
let passed=0; const check=(name:string,fn:()=>void)=>{fn();passed++;console.log(`PASS ${name}`);};
const learner={subjectDirectory:[{id:"learner1",fullName:"Học viên Một",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"},{id:"learner2",fullName:"Học viên Hai",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT02",militiaCategory:"on_site"}],id:"learner1",role:"member",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"};
const other={id:"learner2",role:"member",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế"};
const officer={id:"officer1",role:"political_officer",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế"};
const outside={id:"officer2",role:"political_officer",unit:"Phòng Chính trị",organizationName:"Phòng Chính trị",subjectDirectory:[{id:"learner1",fullName:"Học viên Một",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"}]};
const store=new MemoryQualityStore();
const reflection={id:"reflection_1",type:"reflection",payload:{topicId:"t1",topicTitle:"Bài 1",situationResponse:"Liên hệ",commitment:"Cam kết"}};
check("1 tạo bản ghi hợp lệ",()=>assert.equal(store.upsert(learner,reflection).created,true));
check("2 đọc lại từ backend",()=>assert.equal(store.list(learner)[0].payload.commitment,"Cam kết"));
check("3 tải lại/thiết bị khác cùng backend",()=>assert.equal(store.list({...learner}).length,1));
check("4 cập nhật với version",()=>assert.equal(store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"Cam kết mới"}},1).record.version,2));
check("5 gửi lại không trùng",()=>assert.equal(store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"Cam kết mới"}},1).idempotent,true));
check("6 tài khoản khác không đọc/sửa trái phép",()=>{assert.equal(store.list(other).length,0);assert.throws(()=>store.upsert(other,{...reflection,payload:{...reflection.payload,commitment:"x"}},2),/chính mình|quyền|Không được thay đổi/);});
check("7 xung đột version bị chặn",()=>assert.throws(()=>store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"khác"}},1),/thay đổi/));
check("8 quản lý đúng phạm vi ghi bồi dưỡng, ngoài phạm vi bị chặn",()=>{
  const plan={id:"remediation_1",type:"remediation",learnerId:learner.id,status:"planned",payload:{learnerId:learner.id,topicId:"t1",reason:"Yếu",action:"Ôn",dueDate:"2026-12-30",status:"planned"}};
  assert.equal(store.upsert(officer,plan).created,true);assert.throws(()=>store.upsert(outside,{...plan,id:"remediation_2",unit:"Ban CHQS xã Yên Thế"}),/phạm vi/);
});
check("9 migration rõ ràng idempotent và bảo toàn",()=>{
  const legacy=[{id:"recognition_1",type:"recognition",status:"proposed",learnerId:"learner2",payload:{nomineeId:"learner2",nomineeName:"A",category:"Học tốt",evidence:"Kết quả",status:"proposed"}}];
  assert.equal(store.migrate(learner,"batch1",legacy).created,1);assert.equal(store.migrate(learner,"batch1",legacy).created,0);
});
check("10 rollback đợt migration",()=>{assert.equal(store.rollback(officer,"batch1").rolledBack,1);assert.equal(store.list(learner).some(r=>r.id==="recognition_1"),false);});
console.log(`Education quality backend checks passed: ${passed}/${passed}.`);

// Remediation Round 1 regression checks (separate store)
const directory=[{id:"learner1",fullName:"Học viên Một",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"},{id:"learner2",fullName:"Học viên Hai",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT02",militiaCategory:"on_site"}];
const L={...learner,subjectDirectory:directory},O={...officer,subjectDirectory:directory},X={...outside,subjectDirectory:directory};
const s2=new MemoryQualityStore();
check("R02 client không giả được đơn vị/thôn/đối tượng",()=>{
  const r=s2.upsert(O,{id:"assess_r02",type:"assessment",learnerId:"learner1",unit:"Phòng Chính trị",villageId:"YT12",militiaCategory:"specialist",payload:{learnerId:"learner1",learnerName:"Giả",period:"2026",mission:4,evidence:"e"}}).record;
  assert.equal(r.unit,"Ban CHQS xã Yên Thế");assert.equal(r.villageId,"YT01");assert.equal(r.militiaCategory,"mobile");assert.equal(r.payload.learnerName,"Học viên Một");
  assert.throws(()=>s2.upsert(O,{id:"assess_bad",type:"assessment",learnerId:"missing",payload:{learnerId:"missing",period:"2026",mission:4,evidence:"e"}}),/không tồn tại/);
});
check("R03 thi đua: đề xuất/phê duyệt/công bố đúng quyền và chuyển trạng thái",()=>{
  const rec={id:"rec_r03",type:"recognition",learnerId:"learner2",status:"proposed",payload:{nomineeId:"learner2",nomineeName:"Giả",category:"Học tốt",evidence:"e",status:"proposed",proposedBy:"officer1"}};
  const created=s2.upsert(L,rec).record;assert.equal(created.payload.proposedBy,"learner1");assert.equal(created.payload.nomineeName,"Học viên Hai");
  assert.equal(s2.list({...other,subjectDirectory:directory}).some(r=>r.id==="rec_r03"),true); // nominee
  assert.throws(()=>s2.upsert(L,{...rec,status:"approved",payload:{...rec.payload,status:"approved"}},1),/thẩm quyền/);
  assert.throws(()=>s2.upsert(X,{...rec,status:"approved",payload:{...rec.payload,status:"approved"}},1),/quyền|phạm vi/);
  assert.equal(s2.upsert(O,{...rec,status:"approved",payload:{...rec.payload,status:"approved"}},1).record.status,"approved");
  assert.throws(()=>s2.upsert(O,{...rec,status:"proposed",payload:{...rec.payload,status:"proposed"}},2),/Chuyển trạng thái/);
  assert.equal(s2.upsert(O,{...rec,status:"announced",payload:{...rec.payload,status:"announced"}},2).record.status,"announced");
});
check("R06 migration chỉ chèn, không sửa bản ghi hiện hữu",()=>{
  const before=s2.list(O).find(r=>r.id==="assess_r02")!;
  const out=s2.migrate(L,"batch_r06",[{id:"assess_r02",type:"assessment",learnerId:"learner1",payload:{learnerId:"learner1",period:"khác",mission:1,evidence:"sửa"}},{id:"reflection_r06",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"c"}}]);
  assert.equal(out.created,1);assert.equal(out.skipped,1);
  const after=s2.list(O).find(r=>r.id==="assess_r02")!;assert.equal(after.version,before.version);assert.equal(after.payload.period,"2026");
});
check("R01 rollback chỉ bản migration chưa sửa và đúng phạm vi",()=>{
  s2.upsert(L,{id:"reflection_r06",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"c2"}},1);
  assert.equal(s2.rollback(X,"batch_r06").rolledBack,0);
  assert.equal(s2.rollback(O,"batch_r06").rolledBack,0); // edited after migration (version 2)
  assert.equal(s2.list(L).some(r=>r.id==="reflection_r06"),true);
  const s3=new MemoryQualityStore();s3.migrate(L,"b",[{id:"r1",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"c"}}]);
  assert.equal(s3.rollback({...officer,subjectDirectory:directory},"b").rolledBack,1);
});
console.log(`Remediation Round 1 quality checks passed.`);
check("FINAL R01/R02/R03/R06 imported backend-only, immutable, deleted migration",()=>{
  const s4=new MemoryQualityStore();
  const normal=s4.upsert(L,{id:"normal1",type:"reflection",migrationBatchId:"fake",imported:true,payload:{topicId:"t",situationResponse:"s",commitment:"c"}}).record;
  assert.equal(normal.imported,false);assert.equal(normal.migrationBatchId,undefined);
  assert.equal(s4.rollback(O,"fake").rolledBack,0);
  assert.throws(()=>s4.upsert(O,{id:"badrec",type:"recognition",status:"proposed",payload:{nomineeName:"X",category:"c",evidence:"e",status:"proposed"}}),/ID đối tượng|nomineeId/);
  const rec=s4.upsert(L,{id:"recfinal",type:"recognition",learnerId:"learner2",status:"proposed",payload:{nomineeId:"learner2",category:"c",evidence:"e",status:"proposed"}}).record;
  assert.throws(()=>s4.upsert(L,{id:"recfinal",type:"recognition",learnerId:"learner1",status:"proposed",payload:{nomineeId:"learner1",category:"c",evidence:"e",status:"proposed"}},1),/Không được thay đổi/);
  assert.throws(()=>s4.upsert(L,{id:"recfinal",type:"assessment",learnerId:"learner2",payload:{learnerId:"learner2",period:"p",mission:3,evidence:"e"}},1),/Không được thay đổi/);
  const mig=s4.migrate(L,"bfinal",[{id:"mig1",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"c"}}]);
  assert.equal(mig.created,1);assert.equal(s4.list(L).find(r=>r.id==="mig1")?.imported,true);
  assert.equal(s4.rollback(O,"bfinal").rolledBack,1);
  const again=s4.migrate(L,"bfinal2",[{id:"mig1",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"new"}}]);
  assert.equal(again.created,0);assert.equal(again.skipped,1); // deleted/rolled-back not recreated
});
check("FINAL FIX R06 rollback rồi upsert thường bị từ chối",()=>{
  const s5=new MemoryQualityStore();
  s5.migrate(L,"bfix",[{id:"gone1",type:"reflection",payload:{topicId:"t",situationResponse:"s",commitment:"c"}}]);
  assert.equal(s5.rollback(O,"bfix").rolledBack,1);
  assert.throws(()=>s5.upsert(L,{id:"gone1",type:"reflection",payload:{topicId:"t",situationResponse:"s2",commitment:"c"}}),/rollback\/xóa mềm/);
});
check("WP01 migration lịch sử insert-only không bị guard chống trùng nộp thường chặn",()=>{
  const s=new MemoryQualityStore();
  const make=(id:string,commitment="Cam kết")=>({id,type:"reflection",learnerId:"learner1",payload:{userId:"learner1",topicId:"local_topic",situationResponse:"Ghi chú",commitment}});
  assert.equal(s.upsert(L,make("test_official")).created,true);
  assert.throws(()=>s.upsert(L,make("test_normal_duplicate")),/không tạo bản trùng/);
  const imported=s.migrate(L,"quality_test_batch",[make("test_official","Archived text"),make("test_imported"),make("test_updated_import")]);
  assert.deepEqual([imported.created,imported.skipped,imported.errors.length],[2,1,0]);
  assert.equal(s.list(L).find(r=>r.id==="test_official")?.payload.commitment,"Cam kết");
});
check("ROUND2 R07 synthetic >1000 scoped records no loss",()=>{
  const s6=new MemoryQualityStore();
  for(let i=0;i<1205;i++)s6.records.set(`r${i}`,{id:`r${i}`,type:"reflection",learnerId:"learner1",unit:"Ban CHQS xã Yên Thế",createdBy:"learner1",status:"submitted",payload:{topicId:"t",situationResponse:"s",commitment:"c"},version:1,createdAt:"2026-01-01",updatedAt:`2026-01-01T00:${String(i%60).padStart(2,"0")}:00Z`});
  assert.equal(s6.list(L).length,1205);
});
check("ROUND2 R08 subjective fields stripped",()=>{
  const s7=new MemoryQualityStore();
  const r=s7.upsert(O,{id:"assess2",type:"assessment",learnerId:"learner1",payload:{learnerId:"learner1",period:"2026",mission:4,evidence:"kết quả kiểm tra",attitude:5,behavior:5,discipline:5}}).record;
  assert.equal(r.payload.attitude,undefined);assert.equal(r.payload.mission,4);
});
