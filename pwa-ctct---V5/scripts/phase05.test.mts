import assert from "node:assert/strict";
import {achievementSummary,achievementStats} from "../src/utils/achievements";
const u={id:"u1",fullName:"A",organizationName:"Ban CHQS xã Yên Thế",militiaCategory:"mobile"};
const s=achievementSummary(u,[{id:"a1",assignedToUserId:"u1",required:true,participantStatus:"completed"},{id:"a2",assignedToUserId:"u1",required:true,participantStatus:"completed",remediation:true}],[{id:"t1",userId:"u1",assessmentType:"official",status:"graded",score:8,submittedAt:"2026-01-01"},{id:"t2",userId:"u1",assessmentType:"official",status:"graded",score:10,submittedAt:"2026-01-02"},{id:"m",userId:"u1",assessmentType:"mock",status:"graded",score:10}]);
assert.deepEqual(s.eligibleTypes,["learning_task","knowledge","progress","exemplary"]);assert.equal(s.metrics.progressDelta,2);
assert.equal(achievementSummary(u,[],[]).eligibleTypes.length,0);
const rec=(id:string,status:string)=>({id,type:"recognition",status,unit:u.organizationName,militiaCategory:"mobile",createdAt:"2026-01-01",payload:{phase05:"true",achievementType:"knowledge"}});
assert.equal(achievementStats([rec("1","approved"),rec("1","approved"),rec("2","announced")]).total,2);
console.log("PASS Phase05 achievement evidence/types/stats/no-mock");
