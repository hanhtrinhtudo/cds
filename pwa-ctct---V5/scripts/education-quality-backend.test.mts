import assert from "node:assert/strict";
import { MemoryQualityStore } from "../src/utils/educationQualityRecords";
let passed=0; const check=(name:string,fn:()=>void)=>{fn();passed++;console.log(`PASS ${name}`);};
const learner={id:"learner1",role:"member",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế",villageId:"YT01",militiaCategory:"mobile"};
const other={id:"learner2",role:"member",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế"};
const officer={id:"officer1",role:"political_officer",unit:"Ban CHQS xã Yên Thế",organizationName:"Ban CHQS xã Yên Thế"};
const outside={id:"officer2",role:"political_officer",unit:"Phòng Chính trị",organizationName:"Phòng Chính trị"};
const store=new MemoryQualityStore();
const reflection={id:"reflection_1",type:"reflection",payload:{topicId:"t1",topicTitle:"Bài 1",situationResponse:"Liên hệ",commitment:"Cam kết"}};
check("1 tạo bản ghi hợp lệ",()=>assert.equal(store.upsert(learner,reflection).created,true));
check("2 đọc lại từ backend",()=>assert.equal(store.list(learner)[0].payload.commitment,"Cam kết"));
check("3 tải lại/thiết bị khác cùng backend",()=>assert.equal(store.list({...learner}).length,1));
check("4 cập nhật với version",()=>assert.equal(store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"Cam kết mới"}},1).record.version,2));
check("5 gửi lại không trùng",()=>assert.equal(store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"Cam kết mới"}},1).idempotent,true));
check("6 tài khoản khác không đọc/sửa trái phép",()=>{assert.equal(store.list(other).length,0);assert.throws(()=>store.upsert(other,{...reflection,payload:{...reflection.payload,commitment:"x"}},2),/chính mình|quyền/);});
check("7 xung đột version bị chặn",()=>assert.throws(()=>store.upsert(learner,{...reflection,payload:{...reflection.payload,commitment:"khác"}},1),/thay đổi/));
check("8 quản lý đúng phạm vi ghi bồi dưỡng, ngoài phạm vi bị chặn",()=>{
  const plan={id:"remediation_1",type:"remediation",learnerId:learner.id,status:"planned",payload:{learnerId:learner.id,topicId:"t1",reason:"Yếu",action:"Ôn",dueDate:"2026-12-30",status:"planned"}};
  assert.equal(store.upsert(officer,plan).created,true);assert.throws(()=>store.upsert(outside,{...plan,id:"remediation_2",unit:"Ban CHQS xã Yên Thế"}),/phạm vi/);
});
check("9 migration rõ ràng idempotent và bảo toàn",()=>{
  const legacy=[{id:"recognition_1",type:"recognition",status:"proposed",payload:{nomineeName:"A",category:"Học tốt",evidence:"Kết quả",status:"proposed"}}];
  assert.equal(store.migrate(learner,"batch1",legacy).created,1);assert.equal(store.migrate(learner,"batch1",legacy).created,0);
});
check("10 rollback đợt migration",()=>{assert.equal(store.rollback(officer,"batch1").rolledBack,1);assert.equal(store.list(learner).some(r=>r.id==="recognition_1"),false);});
console.log(`Education quality backend checks passed: ${passed}/${passed}.`);
