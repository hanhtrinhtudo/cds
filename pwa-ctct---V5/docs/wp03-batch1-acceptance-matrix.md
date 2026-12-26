# WP-03 Batch 1 Acceptance Matrix

Baseline 27550b1, PR #4 HEAD 8de2b4d, Actions #330, TEST only. Runtime synthetic prefix `TEST-WP03-B1-my4bdm14-` on Apps Script TEST after owner deploy. Drive TEST upload blocked `LESSON_FOLDER_NOT_PINNED` (authorize/pin not effective in deployed project), so file runtime is not claimed PASS. Runtime also found TEST Apps Script required empty `reviewNote/history` for lesson creation; fixed in source + regression, pending owner redeploy.

| ID | Requirement | Expected | Actual | Evidence | Status |
|---|---|---|---|---|---|
| PLAN-01 | Plan validation | Invalid/missing blocked | Draft→registered→approved v3; invalid period blocked | Runtime A + wp03-plan-lesson.test | PASS |
| PLAN-02 | Unauthorized/unapproved activation | Blocked | Learner approve FORBIDDEN | Runtime A/D | PASS |
| PLAN-03 | Approval history/version | Reload/history, stale no overwrite | History draft/registered/approved; stale blocked; reload sees approved v3 | Runtime A | PASS |
| PLAN-04 | Lesson link/closed plan | Trace, no new content | Direct lesson linked approved plan; close guard behavioral | Runtime A + test | PASS |
| LES-01 | Direct/file lesson linked approved plan | Saved complete | Direct published v6; file lesson blocked by Drive pin + reviewNote defect fixed pending redeploy | Runtime A/B | BLOCKED |
| LES-02 | Illegal publish/edit/authority | Blocked | Draft publish blocked; authority/self/locked behavioral | Runtime A + test | PASS |
| LES-03 | Submit-return-resubmit-approve-publish | History/note | Full lifecycle published v6 with return note/history | Runtime A | PASS |
| LES-04 | Next version preserves old | Old preserved | Behavioral PASS; file next-version runtime blocked Drive pin | test + Runtime B blocked | PARTIAL |
| FILE-01 | Word/PDF/PPT upload/open Drive TEST | Confirmed TEST folder | Upload blocked LESSON_FOLDER_NOT_PINNED, no file written | Runtime B | BLOCKED |
| FILE-02 | Invalid/oversize/empty/retry | No fake/duplicate | Fake PDF content mismatch, empty blocked; harness oversize/retry | Runtime D + lesson-upload.test | PASS |
| FILE-03 | Access by state/scope/auth | Exact matrix | Unauthenticated blocked; outsider cannot see published records; draft/published file access pending Drive | Runtime C/D + harness | PARTIAL |
| FILE-04 | Version/folder isolation | Old preserved, TEST folder verified | Fail-closed pin works; folder not pinned/verified | Runtime B | BLOCKED |
| LIB-01 | Library missing fields | Publish blocked | Missing source/version/scope/content blocked | Runtime C | PASS |
| LIB-02 | Library publish/access | In-scope only | Published v3; in-scope learner sees, outsider does not | Runtime C | PASS |
| LIB-03 | Scenario incomplete/authority | Blocked | Incomplete publish blocked | Runtime C + test | PASS |
| LIB-04 | Scenario publish/version/no mock | Published only, old preserved | Published 1.0 remains, draft 1.1 separate; learner sees published only | Runtime C | PASS |

Total 16: PASS 11, PARTIAL 2, BLOCKED 3, FAIL/UNVERIFIED 0.
Regression local: test:wp03-batch1, test:wp01, test:wp02, lint, build PASS. Parent upload/CI/Preview pending for reviewNote fix + matrix.
