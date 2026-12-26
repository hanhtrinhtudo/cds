# WP-03 Batch 2 acceptance matrix

Baseline ac085ad, PR #4, TEST only. Integrated runtime 2026-12-26 prefix `TEST-WP03-B2-my4dp1zt-` on Apps Script TEST: assign 2 learners concurrent+retry one assignment recipients=2; session roster 2, present1/absent1 (50%); interactive pre/mid/post, concurrent duplicate one answer aggregate total1; makeup insufficient blocked then reviewed reflection + backend quiz 10/10 complete; cancel reason, completed history, relogin preserved. Defect found: present learner completing WP-01 evidence after attendance did not sync session participant completion (only makeup synced); fixed in Express + Apps Script TEST (`syncSessionCompletion`/`syncCentralizedCompletion_`, evidence matches participant id or group assignmentId), regression ATT-07b PASS. Owner deployed updated TEST Apps Script; ATT-02 rerun 2026-12-26 prefix `TEST-WP03-B2-ATT02-my4eokvf-`: fresh synthetic learner/session, attendance present with completion pending/evidence incomplete; reviewed reflection + backend quiz 10/10 + progress sync completed participant (`wp01_evidence`), exactly one `session_completed` history, repeat progress updated 0, assignment completed. No merge/Production/batch3.

| ID | Requirement | Actual | Evidence | Status |
|---|---|---|---|---|
| ASSIGN-01 | valid plan/lesson only | draft lesson blocked; published approved-plan lesson assigned | runtime my4dp1zt + wp03-assign-session 12/12 | PASS |
| ASSIGN-02 | scope recipients | outsider recipient + learner assign blocked | runtime | PASS |
| ASSIGN-03 | idempotent assign | concurrent+retry same assignment, recipients 2 | runtime | PASS |
| ASSIGN-04 | trace/reload | A/B see traced assignment, outsider none, relogin preserved | runtime | PASS |
| SES-01 | session links | created idempotent, plan/lesson/version linked | runtime | PASS |
| SES-02 | validity | bad time + outsider participant blocked | runtime | PASS |
| SES-03 | publish scope | in-scope learner sees, outsider not | runtime | PASS |
| SES-04 | complete/cancel history | cancel needs reason; completed roster/history preserved | runtime | PASS |
| ATT-01 | roster attendance | outsider blocked; present/absent duplicate safe | runtime + attendance 12/12 | PASS |
| ATT-02 | present != complete | present pending/evidence incomplete; reviewed reflection + quiz 10/10 syncs completed once | runtime ATT02-my4eokvf + ATT-07b | PASS |
| ATT-03 | makeup sync | insufficient blocked; reviewed reflection+quiz10 complete, retry safe, absence preserved | runtime | PASS |
| ATT-04 | protect history | attendance after complete blocked; makeup linked original session | runtime | PASS |
| INT-01 | launch valid session/question | pre/mid/post launched; learner launch blocked | runtime | PASS |
| INT-02 | concurrent answers | duplicate concurrent one answer; absent/outsider blocked | runtime | PASS |
| INT-03 | aggregate exact | total1 byChoice{1:1}, correct hidden pre-close | runtime | PASS |
| INT-04 | network/deadline/polling | closed aggregate revealed total preserved; polling behavioral | runtime + wp03-interactive | PASS |

Total 16: PASS 16, PARTIAL/FAIL/BLOCKED/UNVERIFIED 0.
Regression after ATT-02 rerun: test:wp01, test:wp02, test:wp03-batch1, test:wp03-batch2 (13/13 + 12/12 + interactive), lint, build PASS.
Limitations: Production-source Apps Script lacks centralized/interactive subsystem; port required before Production.
