# WP-03 Batch 4 acceptance matrix

Baseline: `0fc8db2`, PR #4, Apps Script TEST `V6_PRO_SHEET_API_REBUILT_STAGING`.
Status: **BLOCKED for DONE pending resumed runtime reliability step + separate-unit lock live execution + Preview UI/CSV check.**
Owner redeployed the reflection self-review fix to TEST on 2026-12-27 11:20 +07;
PR #4 HEAD `903942a`, Actions #467 SUCCESS, Deploy Preview ready.
Post-deploy check 2026-12-27: `system.health` ok, `persistence.health` ok on the
pinned TEST backend; deploy copy byte-identical to in-repo source
(sha256 `fe0f8c33…b9c6`); `test:wp03-batch4` PASS locally.
The earlier runtime state file (`/tmp/cds-wp03-b4-20261227013638.json`) is gone
(ephemeral /tmp), and this environment has no synthetic Admin credential, so the
reliability step (self-review rejection live, relogin, concurrent retries) must be
rerun fresh — either with `CDS_WP03_TEST_ADMIN_USERNAME/PASSWORD` supplied via env
to `scripts/wp03-batch4-e2e-runtime.mjs --confirm-test-writes`, or via the saved
browser login on Preview. No merge, no Production, no WP-04.

Register-lock runtime (REG-03/INS-03): **owner chose option A — lock a separate
canonical unit on TEST: Phòng HC-KT, period 2026-12; never Ban CHQS xã Yên Thế.**
Support implemented 2026-12-27 (no live writes executed in that change; this
environment has no synthetic Admin credential, so live execution is pending):
unit-aware locked-register UI/report (`src/utils/registerLock.ts` — lock key is
canonical unit+period, so a locked HC-KT 2026-12 no longer hides Yên Thế edits,
banners the period as locked, or counts in the Yên Thế report; other-unit
registers are excluded before report dedupe), and
`scripts/wp03-batch4-e2e-runtime.mjs` explicit triple opt-in
`--separate-unit-lock` (full flow incl. reliability, then lock) or
`--separate-unit-lock-only` (lock proof alone; needs an existing open synthetic
Yên Thế register), each also requiring `CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1`
plus the existing write opt-in. The harness creates/activates a deterministic
synthetic HC-KT learner (`twp03b4hckt202612`, public register + admin approval;
requires a role=admin TEST account — a Yên Thế political_officer cannot
approve/lock another unit), dedicated official exam/result, HC-KT register,
locks HC-KT 2026-12 (irreversible for that unit-period on TEST), verifies
locked-register adjustment/re-aggregation/period-bearing assessment/new
official submit are rejected, and Yên Thế same-period register stays
open/readable/CSV-exportable/writable (idempotent re-aggregation). It is
idempotent/resumable via deterministic ids + state file, aborts if HC-KT
2026-12 is already locked by other rows, and refuses outside period 2026-12.
Pending live run (credential via env only, never in repo/chat):
`CDS_WP03_B4_ALLOW_TEST_WRITES=1 CDS_WP03_B4_ALLOW_SEPARATE_UNIT_LOCK=1 CDS_WP03_TEST_ADMIN_USERNAME=… CDS_WP03_TEST_ADMIN_PASSWORD=… node scripts/wp03-batch4-e2e-runtime.mjs --confirm-test-writes --separate-unit-lock --state /tmp/cds-wp03-b4-<run>.json`
(or the saved browser login on Preview for the UI/CSV check).

CI fix (2026-12-27): `scripts/wp03-register.test.mts` read the owner deploy copy at
`../../../../files/CDS_PHASE01_TEST_APPS_SCRIPT.gs`, a path outside the repository,
so CI failed ENOENT. The test now reads only the in-repo
`docs/apps-script/CDS_PHASE02_TEST_APPS_SCRIPT.gs`; the deploy copy is kept
byte-identical locally (sha256 `fe0f8c33edf25924ac556a661c029c087e6fa06772dc6b244f8c3ce3f843b9c6`
for both files after the fix below) and is not a CI input.

Runtime run: `TEST-WP03-B4-20261227013638` on pinned TEST backend, synthetic cohort
A/B/C/D, 2026-12-27. Dry-run PASS (Admin, 215 questions, 2 exams, 3 official
results, period 2026-12 unlocked). Write flow PASS through cohort, plan, lesson,
questions, assignment, session, attendance, interactive, reflection/quiz,
makeup, official exam, register, remediation/retest, appeal/phúc tra.
Official scores: A 10 Giỏi, B 0 Không đạt → retest 10, C 5 Đạt, D 4 Không đạt;
register rows `test-wp03-b4-20261227013638-register-{a,b,c,d}`, period 2026-12.
Negatives confirmed live: absent/excused learner interactive answer rejected;
exam resubmit with different answers rejected; register from missing/mock source
rejected; register adjustment without basis rejected; appeal linked to another
learner's result rejected; learner admin-list/plan-create rejected; invalid
token rejected; assign operationId reuse with different payload rejected.

Runtime defect found and fixed locally: learner self-approving a reflection was
silently downgraded to a resubmission and reported success. Backend now rejects
explicitly with `REFLECTION_SELF_REVIEW_FORBIDDEN` (Apps Script TEST source +
Express mirror; manager reviewing another learner's reflection still works;
migration/internal import exempt). Behavioral test added to
`scripts/wp03-inspection.test.mts`. **Needs owner redeploy to TEST, then resume
the runtime harness with the same state file to finish the reliability step.**

Regression local PASS 2026-12-27: `test:wp01`, `test:wp02`, `test:wp03-batch1`,
`test:wp03-batch2`, `test:wp03-batch3`, `test:wp03-batch4`, `lint`, `build`.

| ID | Expected | Actual evidence | Status |
|---|---|---|---|
| REG-01 | Official backend-confirmed results only; 0 valid; wrong source/learner/unit/period, mock/practice/ungraded rejected; retest linked | Unit PASS; runtime register-aggregate PASS, B 0 registered, missing/mock source rejected live | PASS (runtime+unit; Preview UI pending) |
| REG-02 | Alias dedupe, retry/concurrent one register row | Unit PASS; runtime re-aggregation in remediation-retest PASS; concurrent retry step pending resume | PARTIAL |
| REG-03 | Adjustment basis/history/authority; whole unit-period lock blocks API writes; locked readable/exportable | Unit PASS incl. unit-aware UI/report (locked HC-KT 2026-12 does not lock/hide/count Yên Thế); adjustment without basis rejected live; owner chose separate-unit lock Phòng HC-KT 2026-12, harness support implemented, live lock execution pending Admin credential | PARTIAL |
| REG-04 | Register/report/CSV same source/filter, >100 no truncation, loading/error/empty distinct | Unit 120-row PASS; runtime register rows created; Preview report/CSV check pending upload | PARTIAL |
| INS-01 | Retest/appeal/inspection correctly typed/linked; inspection no fake learner | Unit PASS; runtime appeal-phuc-tra PASS | PASS (runtime+unit; Preview UI pending) |
| INS-02 | Required fields/source/scope validated frontend+backend | Unit PASS; appeal wrong-learner link rejected live | PASS (runtime+unit) |
| INS-03 | Original and locked register preserved; no bypass | Unit PASS incl. appeal on locked register; runtime original B 0 preserved after retest 10 | PARTIAL (separate-unit locked runtime pending credential, see REG-03) |
| INS-04 | prepared→submitted→closed trace, authority, idempotent, report | Unit PASS; runtime appeal/phúc tra flow PASS; Preview report pending | PARTIAL |
| E2E-01 | Plan→lesson→publish→assign correct audience | Runtime plan/lesson/questions/assign PASS | PASS (runtime) |
| E2E-02 | Session→attendance→interactive→reflection→review | Runtime session/attendance/interactive/reflection-quiz/makeup PASS, absent/excused negatives live | PASS (runtime) |
| E2E-03 | QB→exam→remediation→retest→register/inspection | Runtime official-exam/register/remediation-retest/appeal-phuc-tra PASS; B 0→10 | PASS (runtime) |
| E2E-04 | Reload/relogin/concurrent/retry/RBAC/locked reliability | RBAC/invalid-token/operation-conflict negatives PASS live; self-review defect found, fixed and redeployed to TEST 2026-12-27; live rerun of self-review/relogin/concurrent steps plus separate-unit HC-KT lock pending credential or browser session (state file lost) | PARTIAL |

WP-03 total: Batch1–3 accepted 48/48 by PO; Batch4 not yet 12/12 PASS
(REG-02/03/04, INS-03/04, E2E-04 PARTIAL), therefore 48/60 confirmed, Batch4
implementation + most runtime evidence complete.
Release gates preserved: no merge, no Production, no WP-04. Supabase unique-index
migration must check duplicates before applying to any TEST database; never apply
to Production under this batch.
