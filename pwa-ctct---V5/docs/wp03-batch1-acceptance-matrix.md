# WP-03 Batch 1 Acceptance Matrix

Baseline 27550b1, PR #4, TEST only. Runtime A-D pending owner deploy Apps Script TEST + authorize Drive TEST folder; local behavioral evidence below, not claimed as runtime PASS for file Drive.

| ID | Requirement | Expected | Actual | Evidence | Status |
|---|---|---|---|---|---|
| PLAN-01 | Plan validation | Invalid/missing blocked at step | Audience/program/period/evidence enforced | wp03-plan-lesson.test | PASS |
| PLAN-02 | Unauthorized/unapproved activation | Blocked | Authority roles only | wp03-plan-lesson.test | PASS |
| PLAN-03 | Approval history/version | Reload/history, stale no overwrite | Server history, expectedVersion existing | test + quality backend | PASS |
| PLAN-04 | Lesson link/closed plan | Trace, no new content | Close blocked with unfinished lessons; immutable closed | wp03-plan-lesson.test | PASS |
| LES-01 | Direct/file lesson linked approved plan | Saved complete | Instructor/version/objective/content/file enforced | wp03-plan-lesson.test | PASS |
| LES-02 | Illegal publish/edit/authority | Blocked | Authority, self-approve, locked states | wp03-plan-lesson.test | PASS |
| LES-03 | Submit-return-resubmit-approve-publish | History/note | Return note + server history | wp03-plan-lesson.test | PASS |
| LES-04 | Next version preserves old | Old preserved | Duplicate/live published version guards | wp03-plan-lesson.test | PASS |
| FILE-01 | Word/PDF/PPT upload/open Drive TEST | Confirmed TEST folder | Code+harness pass; real Drive pending authorize | lesson-upload.test | BLOCKED |
| FILE-02 | Invalid/oversize/empty/retry | No fake/duplicate | Magic/size/mime harness | lesson-upload.test | PASS |
| FILE-03 | Access by state/scope/auth | Exact matrix | Harness matrix | lesson-upload.test | PASS |
| FILE-04 | Version/folder isolation | Old preserved, TEST folder verified | Pin fail-closed; folder ID pending authorize log | lesson-upload.test | BLOCKED |
| LIB-01 | Library missing fields | Publish blocked | Source/version/scope/content enforced | wp03-lib.test | PASS |
| LIB-02 | Library publish/access | In-scope only | Behavioral | wp03-lib.test | PASS |
| LIB-03 | Scenario incomplete/authority | Blocked | Options/explanation/basis enforced | wp03-lib.test | PASS |
| LIB-04 | Scenario publish/version/no mock | Published only, old preserved | Behavioral, no mock fallback | wp03-lib.test | PASS |

Total 16: PASS 14, BLOCKED 2 (FILE-01/04 runtime Drive), FAIL/PARTIAL/UNVERIFIED 0.
Regression WP01/WP02/lint/build PASS. CI includes test:wp03-batch1.
