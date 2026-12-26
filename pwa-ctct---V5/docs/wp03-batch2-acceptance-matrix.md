# WP-03 Batch 2 acceptance matrix

Baseline ac085ad, PR #4, TEST only. Integrated runtime 2026-12-26 prefix `TEST-WP03-B2-my4dp1zt-` on Apps Script TEST: assign 2 learners concurrent+retry one assignment recipients=2; session roster 2, present1/absent1 (50%); interactive pre/mid/post, concurrent duplicate one answer aggregate total1; makeup insufficient blocked then reviewed reflection + backend quiz 10/10 complete; cancel reason, completed history, relogin preserved. Defect found: present learner completing WP-01 evidence after attendance did not sync session participant completion (only makeup synced); fixed in Express + Apps Script TEST (`syncSessionCompletion`/`syncCentralizedCompletion_`, evidence matches participant id or group assignmentId), regression ATT-07b PASS. Owner deployed updated TEST Apps Script; ATT-02 rerun 2026-12-26 prefix `TEST-WP03-B2-ATT02-my4eokvf-`: fresh synthetic learner/session, attendance present with completion pending/evidence incomplete; reviewed reflection + backend quiz 10/10 + progress sync completed participant (`wp01_evidence`), exactly one `session_completed` history, repeat progress updated 0, assignment completed. No merge/Production/batch3.

| ID | Requirement | Actual | Evidence | Status |
|---|---|---|---|---|
| ASSIGN-01 | valid plan/lesson only | draft lesson blocked; published approved-plan lesson assigned | runtime my4dp1zt + wp03-assign-session 12/12 | PASS |
| ASSIGN-02 | scope recipients | outsider recipient + learner assign blocked | runtime | PASS |
| ASSIGN-03 | idempotent assign | concurrent+retry same assignment, recipients 2 | runtime | PASS |
| ASSIGN-04 | trace/reload | runtime my4jmo86: individual A/B tracking 2 rows plan/lesson/deadline/assignedBy/status, C/D none; rerun my4k6dxi lessonVersion exactly "1.0" both tracking rows | runtime my4k6dxi 49/49 | PASS |
| SES-01 | session links | created idempotent, plan/lesson/version linked | runtime | PASS |
| SES-02 | validity | bad time + outsider participant blocked | runtime | PASS |
| SES-03 | publish scope | in-scope learner sees, outsider not | runtime | PASS |
| SES-04 | complete/cancel history | cancel needs reason; runtime my4jmo86 cancelled excluded from stats, learners do not see cancelled, main visible; rerun my4k6dxi main completed, cancelled excluded, learners see main not cancelled, outsider neither; Preview health 200 TEST-isolated and deployed bundle contains complete/cancel/excludedFromStats UI | runtime my4k6dxi + Preview check | PASS |
| ATT-01 | roster attendance | runtime my4jmo86 main present2/absent1 denominator3 rate66.7, cancelled present/absent/excused excluded (participants0, rate null), items actual only | runtime my4jmo86 + attendance 14/14 | PASS |
| ATT-02 | present != complete | present pending/evidence incomplete; reviewed reflection + quiz 10/10 syncs completed once | runtime ATT02-my4eokvf + ATT-07b | PASS |
| ATT-03 | makeup sync | makeup assigned linked main session; report makeup required1/assigned1/completed0/pending1/rate0 per session+aggregate, cancelled makeupRequired0; completion sync earlier runtime, absence preserved | runtime my4jmo86 + earlier | PASS |
| ATT-04 | protect history | attendance after complete blocked; makeup linked original session | runtime | PASS |
| INT-01 | launch valid session/question | runtime my4jmo86 mid prompt one row open, twin launch INTERACTIVE_DUPLICATE, outsider NOT_PARTICIPANT, absent NOT_PRESENT | runtime my4jmo86; UI mapInteractiveAggregate backend aggregate registered3 eligible2 answered2 unanswered0 participation100% correct1/2=50%, regression wp03-interactive | PASS |
| INT-02 | concurrent answers | 2 independent learners concurrent answers recorded once each (choice1+0), rerun my4k6dxi 2 independent learners concurrent answers + concurrent retries all ok, one answer each, aggregate exact | runtime my4k6dxi 49/49 | PASS |
| INT-03 | aggregate exact | pre-close participants2 registered3 answered2 unanswered0 outside0 byChoice{0:1,1:1,2:0,3:0} correct null; post-close correct1 incorrect1 rate0.5 revealed, learner own correctness only | runtime my4jmo86; UI mapInteractiveAggregate backend aggregate registered3 eligible2 answered2 unanswered0 participation100% correct1/2=50%, regression wp03-interactive | PASS |
| INT-04 | network/deadline/polling | closed aggregate revealed total preserved; polling behavioral | runtime + wp03-interactive | PASS |

Total 16 after owner TEST redeploy + rerun my4k6dxi (2026-12-26): PASS 16, PARTIAL/FAIL/BLOCKED/UNVERIFIED 0. Runtime 49/49 assertions; Preview health HTTP200 apps-script-test-isolated.
Regression after ATT-02 rerun: test:wp01, test:wp02, test:wp03-batch1, test:wp03-batch2 (13/13 + 12/12 + interactive), lint, build PASS.
Limitations: Production-source Apps Script lacks centralized/interactive subsystem; port required before Production.

## Final remediation BUG-B2-01..06 (local, 2026-12-26)
- BUG-01 assignment form: backend approved/active plan + published lesson of plan, individual searchable multi-select, scope preview count, stable idempotency, tracking counts/detail (MilitiaManagement).
- BUG-02/03 stats: cancelled/draft/approved sessions excluded actual attendance/completion/makeup; denominator unique roster minus excused, pending retained; makeup required/assigned/completed/pending/rate per session + aggregate, absence preserved, no double count (centralizedSessions/report/qualityCounts/Apps Script TEST mirror, CdsV2Center sessionReport).
- BUG-04/05 interactive: twin-launch canonical dedupe, single effective scheduled/open/closed state, no duplicate list row, aggregate participants/answered/unanswered/per-option incl zero/correct after close, learner byChoice hidden pre-close (TS + Apps Script TEST mirror + Express roster).
- BUG-06 runtime 2 independent learners concurrent: live TEST my4jmo86 both answers recorded once, aggregate exact pre/post close; concurrent retry Lock timeout + assignment lessonVersion 1.0→1 found, fixed locally in Apps Script TEST/Production-source (text version cells, history restore, per-execution quality cache invalidated on write, 45s interactive lock), owner redeployed; rerun my4k6dxi 49/49 PASS (version "1.0", concurrent retries ok, complete/cancel + learner visibility), Preview health/bundle checked.
- Regression local: test:wp01, test:wp02, test:wp03-batch1, test:wp03-batch2 (13/13+14/14+interactive), lint, build PASS. Known unrelated test:cds-v2 dashboard assert + quality-backend timing flake noted.
