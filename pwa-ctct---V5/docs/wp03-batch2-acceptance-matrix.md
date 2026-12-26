# WP-03 Batch 2 acceptance matrix

Baseline ac085ad, PR #4, TEST only. Behavioral tests PASS; integrated runtime pending owner deploy of updated TEST Apps Script (V6_PRO_SHEET_API_REBUILT_STAGING, New version). No merge/Production/batch3.

| ID | Requirement | Actual | Evidence | Status |
|---|---|---|---|---|
| ASSIGN-01 | valid plan/lesson only | guards block draft/retired/mismatch/closed | wp03-assign-session 11/11 | PARTIAL |
| ASSIGN-02 | scope recipients | outsider RECIPIENT_OUT_OF_SCOPE | same | PARTIAL |
| ASSIGN-03 | idempotent assign | operation retry dedupe/conflict, lock | same | PARTIAL |
| ASSIGN-04 | trace/reload | plan/lesson version/assigner/deadline stored | same | PARTIAL |
| SES-01 | session links | plan/lesson/instructor/scope/time | same | PARTIAL |
| SES-02 | validity | time/plan period/outsider blocked | same | PARTIAL |
| SES-03 | publish scope | revalidate, learner in-scope only | same | PARTIAL |
| SES-04 | complete/cancel history | reason, terminal lock, history kept | same | PARTIAL |
| ATT-01 | roster attendance | roster-only, idempotent, history | wp03-attendance 8/8 | PARTIAL |
| ATT-02 | present != complete | WP-01 evidence required | same | PARTIAL |
| ATT-03 | makeup sync | linked makeup, sync once | same | PARTIAL |
| ATT-04 | protect history | block after complete/cancel | same | PARTIAL |
| INT-01 | launch valid session/question | fail-closed publish, unique launch | wp03-interactive PASS | PARTIAL |
| INT-02 | concurrent answers | one/learner/launch, server grading | same | PARTIAL |
| INT-03 | aggregate exact | dedupe, revealed-only rates | same | PARTIAL |
| INT-04 | network/deadline/polling | deadline exclusive, redaction, sequential poller backoff | same | PARTIAL |

Regression: wp01 PASS, wp02 PASS, wp03-batch1 PASS, wp03-batch2 PASS, lint PASS, build PASS.
Limitations: Production-source Apps Script lacks centralized/interactive subsystem; port required before Production. Legacy topics without published lesson cannot be assigned.
