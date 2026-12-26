# WP-03 Batch 3 acceptance matrix

Baseline ad5e96a, CI HEAD 423ebfa, TEST only. Runtime prefix `TEST-WP03-B3-my4nhabb`, synthetic Admin + learners A/B + outsider. No merge/Production.

|ID|Requirement|Runtime evidence|Status|
|---|---|---|---|
|QB-01|Question full info/source|2 complete questions created/published, source/version/lesson retained|PASS|
|QB-02|Invalid rejected|Missing explanation rejected|PASS|
|QB-03|Eligible only/version|Draft retained; learner saw only 2 published, answers redacted|PASS|
|QB-04|Search/filter/pagination >100|101 exact, page3=1 after sequential add; parallel create lost 1/101, lock fix local pending TEST redeploy + concurrent retest|PARTIAL|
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

Total 16: PASS 15, PARTIAL 1 (QB-04 concurrent-write lock), FAIL 0.
Regression local: test:wp03-batch3 PASS (17/17, 11/11, 6/6), lint PASS. CI HEAD 423ebfa green per parent.
Defect fixed locally: Apps Script script-lock wrappers for question/exam upsert+transition (TEST + Production source + deploy file). Owner must redeploy TEST V6_PRO_SHEET_API_REBUILT_STAGING New version, then concurrent question-create retest before QB-04/DONE.
