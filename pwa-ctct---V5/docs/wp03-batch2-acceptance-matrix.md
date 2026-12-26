# WP-03 Batch 2 acceptance matrix

Baseline ac085ad, PR #4, TEST only. Integrated runtime 2026-12-26 prefix `TEST-WP03-B2-my4dp1zt-` on Apps Script TEST: assign 2 learners concurrent+retry one assignment recipients=2; session roster 2, present1/absent1 (50%); interactive pre/mid/post, concurrent duplicate one answer aggregate total1; makeup insufficient blocked then reviewed reflection + backend quiz 10/10 complete; cancel reason, completed history, relogin preserved. Defect found: present learner completing WP-01 evidence after attendance did not sync session participant completion (only makeup synced); fixed in Express + Apps Script TEST (`syncSessionCompletion`/`syncCentralizedCompletion_`, evidence matches participant id or group assignmentId), regression ATT-07b PASS. Owner deployed updated TEST Apps Script; ATT-02 rerun 2026-12-26 prefix `TEST-WP03-B2-ATT02-my4eokvf-`: fresh synthetic learner/session, attendance present with completion pending/evidence incomplete; reviewed reflection + backend quiz 10/10 + progress sync completed participant (`wp01_evidence`), exactly one `session_completed` history, repeat progress updated 0, assignment completed. No merge/Production/batch3.

| ID | Requirement | Actual | Evidence | Status |
|---|---|---|---|---|
| ASSIGN-01 | valid plan/lesson only | draft lesson blocked; published approved-plan lesson assigned | runtime my4dp1zt + wp03-assign-session 12/12 | PASS |
| ASSIGN-02 | scope recipients | outsider recipient + learner assign blocked | runtime | PASS |
| ASSIGN-03 | idempotent assign | concurrent+retry same assignment, recipients 2 | runtime | PASS |
| ASSIGN-04 | trace/reload | A/B see traced assignment, outsider none, relogin preserved | runtime | PARTIAL |
| SES-01 | session links | created idempotent, plan/lesson/version linked | runtime | PASS |
| SES-02 | validity | bad time + outsider participant blocked | runtime | PASS |
| SES-03 | publish scope | in-scope learner sees, outsider not | runtime | PASS |
| SES-04 | complete/cancel history | cancel needs reason; completed roster/history preserved | runtime | PARTIAL |
| ATT-01 | roster attendance | outsider blocked; present/absent duplicate safe | runtime + attendance 12/12 | PARTIAL |
| ATT-02 | present != complete | present pending/evidence incomplete; reviewed reflection + quiz 10/10 syncs completed once | runtime ATT02-my4eokvf + ATT-07b | PASS |
| ATT-03 | makeup sync | insufficient blocked; reviewed reflection+quiz10 complete, retry safe, absence preserved | runtime | PARTIAL |
| ATT-04 | protect history | attendance after complete blocked; makeup linked original session | runtime | PASS |
| INT-01 | launch valid session/question | pre/mid/post launched; learner launch blocked | runtime | PARTIAL |
| INT-02 | concurrent answers | duplicate concurrent one answer; absent/outsider blocked | runtime | PARTIAL |
| INT-03 | aggregate exact | total1 byChoice{1:1}, correct hidden pre-close | runtime | PARTIAL |
| INT-04 | network/deadline/polling | closed aggregate revealed total preserved; polling behavioral | runtime + wp03-interactive | PASS |

Total 16 after final-remediation local fixes, pending owner TEST deploy + PR upload/CI/Preview + 2-learner concurrent runtime: PASS 9, PARTIAL 7, FAIL/BLOCKED/UNVERIFIED 0. Do not declare DONE until runtime closes PARTIAL.
Regression after ATT-02 rerun: test:wp01, test:wp02, test:wp03-batch1, test:wp03-batch2 (13/13 + 12/12 + interactive), lint, build PASS.
Limitations: Production-source Apps Script lacks centralized/interactive subsystem; port required before Production.

## Final remediation BUG-B2-01..06 (local, 2026-12-26)
- BUG-01 assignment form: backend approved/active plan + published lesson of plan, individual searchable multi-select, scope preview count, stable idempotency, tracking counts/detail (MilitiaManagement).
- BUG-02/03 stats: cancelled/draft/approved sessions excluded actual attendance/completion/makeup; denominator unique roster minus excused, pending retained; makeup required/assigned/completed/pending/rate per session + aggregate, absence preserved, no double count (centralizedSessions/report/qualityCounts/Apps Script TEST mirror, CdsV2Center sessionReport).
- BUG-04/05 interactive: twin-launch canonical dedupe, single effective scheduled/open/closed state, no duplicate list row, aggregate participants/answered/unanswered/per-option incl zero/correct after close, learner byChoice hidden pre-close (TS + Apps Script TEST mirror + Express roster).
- BUG-06 runtime 2 independent learners concurrent: behavioral twin/concurrent tests PASS; live TEST rerun BLOCKED pending owner redeploy V6_PRO_SHEET_API_REBUILT_STAGING with synced deploy file, then PR upload/CI/Preview Admin+Learner check.
- Regression local: test:wp01, test:wp02, test:wp03-batch1, test:wp03-batch2 (13/13+14/14+interactive), lint, build PASS. Known unrelated test:cds-v2 dashboard assert + quality-backend timing flake noted.
