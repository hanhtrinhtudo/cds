# WP-03 Batch 3 acceptance matrix

Baseline ad5e96a, CI HEAD 4b6208d, TEST only. Runtime prefix `TEST-WP03-B3-my4nhabb`, synthetic Admin + learners A/B + outsider. QB-04 retest prefix `TEST-WP03-B3-QB04-20261226200924` after owner redeployed TEST lock fix. No merge/Production.

|ID|Requirement|Runtime evidence|Status|
|---|---|---|---|
|QB-01|Question full info/source|2 complete questions created/published, source/version/lesson retained|PASS|
|QB-02|Invalid rejected|Missing explanation rejected|PASS|
|QB-03|Eligible only/version|Draft retained; learner saw only 2 published, answers redacted|PASS|
|QB-04|Search/filter/pagination >100|After TEST lock redeploy: parallel create attempts recorded 11, then 10-concurrent created 67 with 23 explicit retryable `Lock timeout` (no silent loss), missing 23 retried at 5-concurrent all OK; topic filter total exactly 101, 101 unique IDs, pages 50/50/1, missingAfter=[]|PASS|
|EXAM-01|Create exam TEST isolation|Future + main official exams created/published on TEST Apps Script|PASS|
|EXAM-02|Publish/audience/window|Early start and outsider blocked; A/B admitted|PASS|
|EXAM-03|Backend grading snapshot|A 5.0, B 0 despite claimed 10; answers redacted at start|PASS|
|EXAM-04|Idempotent/history|Retry same result, different answers conflict, history total 3 after retest|PASS|
|RES-01|Basis/plan|Approved plan + Quy định 19 basis assigned|PASS|
|RES-02|Correct audience|Eligible cadre A assigned; B blocked|PASS|
|RES-03|Action plan evidence|A submitted action plan + evidence|PASS|
|RES-04|Confirm sufficient|Premature/self confirm blocked; manager confirmed; relogin preserved|PASS|
|REM-01|Linked source|B remediation linked source result/topic, deduped|PASS|
|REM-02|Completion evidence|Premature retest blocked; reviewed reflection + backend quiz + 100% completed|PASS|
|REM-03|Retest separate|Retest 10 separate, retry idempotent, original preserved|PASS|
|REM-04|Before/after|Before 0, after null initially, then after 10 delta +10|PASS|

Final remediation BUG-B3-01..04 (baseline 09314ed): QB Admin panel now server-paginated/searchable with create/edit/approve/publish/retire; verified TEST Preview unlocks exam create/approve/publish/archive while Production legacy stays read-only; official history loads from backend (no empty legacy stub) with shared selector; report remediation shows linked before/after. Behavioral evidence: official 3 attempts/2 people/avg 5.0/pass 66.7%; remediation B 0 -> 10 (+10), original preserved (`scripts/wp03-b3-remediation.test.mts`).
Total 16: PASS 16. Live verification after owner redeployed TEST Apps Script (2026-12-27): QB total 215 (published 12, draft 203), search my4nhabb+published=2, QB-04 topic total 101 page3=1; exams 2 (future/expired closed ĐÃ ĐÓNG, main active/open); official results exactly 3 attempts, 2 people, scores 5/0/10, avg 5.0, pass 2/3=66.7%; remediation B original 0 and retest 10 as separate records, delta +10, original preserved. Parent browser verified Preview Admin (QB 215, exams 2, results 3) and Learner Kiểm tra loads (1 open official, 1 ended) at HEAD 7f43ad4, Actions green.
Regression local: test:wp03-batch3 PASS (17/17, 11/11, 6/6), lint PASS. CI HEAD 4b6208d Actions #410 SUCCESS, Preview ready per parent.
Lock fix deployed by owner to TEST V6_PRO_SHEET_API_REBUILT_STAGING and retested above. Residual limitation: very high simultaneous question-create load can return explicit retryable `Lock timeout` (and 101-at-once hit a connection reset); it no longer silently loses a question, and same-ID retry completed the exact 101 set. Parent must upload this matrix update to PR #4 and verify final CI/HEAD/Preview.
