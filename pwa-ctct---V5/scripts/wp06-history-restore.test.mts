import assert from "node:assert";
import { legacyResultsToAttempts, mergeExamHistory } from "../src/utils/examHistoryRestore.ts";
let n=0; const ok=(c:any,m:string)=>{assert.ok(c,m);n++;};
// P1 attempt 4/10 khôi phục từ results máy chủ
const official = legacyResultsToAttempts({attempts:[{attemptId:"attempt_a1015565-8ec0-4d13-95cf-f529735ccec0",bankId:"TEST-WP06",userId:"u1",score:4,correct:2,wrong:3,skip:0,total:5,ts:"2026-12-29T01:46:00+07:00",kind:"original"}]},"official","u1");
ok(official.length===1 && official[0].score===4 && official[0].correctCount===2 && official[0].assessmentType==="official","official 4/10 restored");
// Thi thử 10/10, không vào sổ chính thức
const mock = legacyResultsToAttempts({rows:[{attemptId:"m1",examCode:"mock_DQTV_x",score:5,correct:5,wrong:0,skip:0,total:5,ts:"2026-12-28"}]},"mock","u1");
ok(mock[0].score===10 && mock[0].assessmentType==="mock","mock 10/10 restored as mock");
// Dòng thiếu attemptId bị bỏ, không bịa lượt
ok(legacyResultsToAttempts({attempts:[{bankId:"B",correct:1,total:5}]},"official","u1").length===0,"missing attemptId dropped");
// Gộp không trùng attemptId
ok(mergeExamHistory(official,official,mock).length===2,"merge dedupes");
// Kiểm tra lại liên kết gốc, gốc giữ nguyên
const retake = legacyResultsToAttempts({attempts:[{attemptId:"r1",bankId:"TEST-WP06",score:8,correct:4,wrong:1,skip:0,total:5,kind:"retake",baselineAttemptId:official[0].id}]},"official","u1");
const all = mergeExamHistory(official,retake);
ok(all.length===2 && all[0].score===4 && all[1].baselineAttemptId===official[0].id,"retake linked, original preserved");
console.log(`wp06-history-restore: ${n} checks PASS`);
