# WP-03 Batch 3 acceptance matrix

Baseline ad5e96a, TEST only. Local behavioral PASS; live runtime pending owner redeploy TEST Apps Script V6_PRO_SHEET_API_REBUILT_STAGING. No merge/Production.

|ID|Requirement|Before|After|Evidence|Status|
|---|---|---|---|---|---|
|QB-01|Question full info/source|Incomplete metadata could publish|Complete record required approve/publish, draft start|wp03-qb-exam 17/17|PARTIAL (runtime pending)|
|QB-02|Invalid question rejected|Weak validation|Structural+answer/topic/version/self-approve guards|wp03-qb-exam|PARTIAL (runtime pending)|
|QB-03|Only eligible questions used, version preserved|Draft/archived risk|Lifecycle draft-approved-published-retired, published locked, learner redacted|wp03-qb-exam|PARTIAL (runtime pending)|
|QB-04|Search/filter/pagination >100|Truncate 100|50/page UI, exact total, 125q test|wp03-qb-exam|PARTIAL (runtime pending)|
|EXAM-01|Create exam real, TEST isolation|Exam/mock blocked/unverified|Preview pins exam/mock to verified TEST AppsScript, never prod|wp03-qb-exam routing|PARTIAL (runtime pending)|
|EXAM-02|Publish/audience/window|Scope risk|Eligible published q, audience+window enforced|wp03-qb-exam|PARTIAL (runtime pending)|
|EXAM-03|Backend grading snapshot|Client score risk|Snapshot frozen, answers hidden, backend grade, retire mid-attempt no change|5.0 despite claim10|PARTIAL (runtime pending)|
|EXAM-04|Idempotent submit history|Duplicate risk|attemptId retry 1 row, diff answers conflict, owner conflict|wp03-qb-exam|PARTIAL (runtime pending)|
|RES-01|Resolution basis/plan|Weak link|Basis+approved/active plan+deadline required|wp03-resolution 11/11|PARTIAL (runtime pending)|
|RES-02|Correct audience|Wrong audience risk|QĐ19 classifier, unknown fail-closed|wp03-resolution|PARTIAL (runtime pending)|
|RES-03|Action plan evidence|Evidence weak|Learner submits plan+evidence, cannot self-confirm|wp03-resolution|PARTIAL (runtime pending)|
|RES-04|Confirm sufficient only|Premature confirm|Manager in scope, evidence+review, immutable idempotent|wp03-resolution|PARTIAL (runtime pending)|
|REM-01|Linked source weak topic|Retry duplicate|One per learner+topic+source any status|wp03-remediation 6/6|PARTIAL (runtime pending)|
|REM-02|Completion evidence|Generic guard|Source+100%+reviewed reflection+quiz>=6 after assign|wp03-remediation|PARTIAL (runtime pending)|
|REM-03|Retest separate idempotent|GS blocked same exam|Separate retest, retry deduplicated|wp03-remediation|PARTIAL (runtime pending)|
|REM-04|Before/after|Hardcoded preserved|Source vs linked retest, null if none|wp03-remediation|PARTIAL (runtime pending)|

Total 16: PASS 0 live, PARTIAL 16, FAIL 0. Regression to confirm.
