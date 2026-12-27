# WP-03 Batch 4 acceptance matrix

Baseline: PR #4 HEAD `2fe3c9c`, Actions #483 SUCCESS (independent
acceptance), Deploy Preview ready, Apps Script TEST
`V6_PRO_SHEET_API_REBUILT_STAGING`.
Status: **WP-03 DONE — TEST VERIFIED — READY FOR INDEPENDENT
ACCEPTANCE. Batch 1–3 48/48 + Batch 4 12/12 = 60/60 PASS, 0 PARTIAL,
0 FAIL, 0 UNVERIFIED. No merge, no Production, no WP-04.**

Final browser-verifier live evidence 2026-12-27 18:20 +07
(`2026-12-27T11:20:18.851Z`), Deploy Preview TEST /
`V6_PRO_SHEET_API_REBUILT_STAGING`, after owner redeployed the INS03-D
parity fix: **WP03 BROWSER VERIFY PASS, 57/57 checks PASS** (sanitized
JSON downloaded and read back; no token/password in evidence).
FIX-01: 5 concurrent same-operation creates → 1 exam, retry returned
existing `idempotent=true`, different payload `OPERATION_CONFLICT`,
independent same-title allowed, read-back exactly one row per operation;
existing `TEST-HC-KT-2026-12` exams preserved with result counts
`exam_1798353191420=0`, `exam_1798353196977=1` (locked register source).
REG-02: learner B 5 sequential + 10 concurrent retries and
record/ResultID/AttemptID aliases → exactly one register, version
unchanged, original 0 + retest 10 preserved, average 5.
REG-03/INS-03: locked Phòng HC-KT 2026-12 adjustment, re-aggregation,
assessment, batch import and official submit all rejected
`REGISTER_LOCKED` (import created=0); mismatched appeal rejected
`INSPECTION_SOURCE_MISMATCH`; learner self-adjust/appeal-other and
no-basis adjustment rejected; locked register unchanged after probes;
Ban CHQS xã Yên Thế A–D remained open.
REG-04: report Yên Thế 4 registers/0 locked/2 inspections (1 phúc khảo,
1 phúc tra, 2 closed), Phòng HC-KT 1/1/0, all authorized units 5/1/2;
actual register CSV (6 lines, sha256
`7bc8e85553c94862bd724e0c226de9de138d70c00e759082078a9428d6b6b04f`)
and report CSV (36 lines, sha256
`528d910a593325b1474b17fc6d36be9f92380aa40250c420712ba7e020e60bcb`)
downloaded, read and matched backend/report, incl. B source refs and
D adjustment trace; load error distinct from empty/zero.
E2E-04: learner Admin API `FORBIDDEN`, invalid token `SESSION_EXPIRED`,
cross-unit register not exposed, fresh learner session preserved
identity, synthetic reflection submitted, self-review rejected
`REFLECTION_SELF_REVIEW_FORBIDDEN` without overwrite, authorized Admin
review succeeded, Yên Thế open after all probes.
Regression rerun 2026-12-27 after live PASS: `test:wp01`, `test:wp02`,
`test:wp03-batch1`, `test:wp03-batch2`, `test:wp03-batch3`,
`test:wp03-batch4`, `lint`, `build` — all exit 0.
Historical BLOCKED/PARTIAL notes below are superseded by this final
live evidence.

Browser-session verifier update 2026-12-27: credential-env blocker removed
without exporting Secure Vault secrets. Deploy Preview now has a TEST-only
`?wp03_verify=1` Admin screen (`Wp03BrowserVerifier`) gated to the exact
Preview host + verified TEST backend; it uses the saved Admin browser
session, verifies synthetic D/HC-KT accounts by register linkage/name,
resets only those synthetic passwords to random in-memory values,
confirms handover, changes password and logs in inside the browser.
It runs FIX-01 5-concurrent/retry/conflict/same-title, REG-02 5 sequential
+ 10 concurrent + alias retries, REG-03/INS-03 locked-HC-KT forbidden
writes incl. batch import and official submit, learner RBAC/cross-unit,
reflection self-review exact `REFLECTION_SELF_REVIEW_FORBIDDEN` plus
manager review, and REG-04 Yên Thế/HC-KT/all-unit report + actual
register/report CSV builders with SHA-256 evidence. REG-04 report gained
the minimal unit selector (Yên Thế / Phòng HC-KT / all authorized units)
for register-inspection; unknown named units no longer leak into Yên Thế.
Local regression PASS: WP-01, WP-02, WP-03 batches 1-4 incl. browser
verifier/report unit tests, lint, build. This is preparation evidence
only: criteria stay PARTIAL until the verifier is run live on Preview
and its sanitized JSON/CSV evidence is read back.
SYNTHETIC-HCKT fix 2026-12-27: the live HC-KT learner was an existing
synthetic TEST account moved through Admin UI, so it need not carry the
`TEST-WP03-B4`/`twp03b4` name marker the verifier originally required.
`SYNTHETIC-HCKT` now verifies by strict linkage instead — member in
Phòng HC-KT + owner of the locked 2026-12 register + owner of that
register's official result from one of the two `TEST-HC-KT-2026-12`
exams — and refuses on any mismatch before any password reset. Unit
tests cover the unmarked fixture and eight mismatch refusals. Still
preparation evidence only until rerun live on Preview.
INS03-D mismatch fix 2026-12-27: Apps Script TEST period-lock guard
included `inspection`, so an appeal with a mismatched source in locked
HC-KT 2026-12 was masked as `REGISTER_LOCKED` before source validation,
diverging from `educationQualityRecords.ts` (INS exception: a valid
appeal/retest/phúc tra dossier may open/process for a locked period and
never rewrites the locked register). Fixed parity in TEST source +
owner deploy copy (byte-identical, sha256
`33f100c9a0cd9fa179287ab7b618ebc7cb351653bd6ae472a8c14717800785ee`):
period lock now covers register/assessment/recognition only, so
mismatched linkage surfaces `INSPECTION_SOURCE_MISMATCH`. Regression:
TS store + real Apps Script source (Sheets fake) both prove mismatch
rejection without `REGISTER_LOCKED`, valid locked-period appeal opens,
locked register unchanged; full local regression PASS exit 0
(`test:wp01`, `test:wp02`, `test:wp03-batch1..4`, `lint`, `build`).
Still preparation evidence only: owner must redeploy the updated file
to `V6_PRO_SHEET_API_REBUILT_STAGING` (New version, URL kept), upload
to PR #4, then rerun the browser verifier live before INS-03 (or any
of the 5 PARTIAL) can close. No merge, no Production, no WP-04.

FIX-01 + verify-existing update 2026-12-27: duplicate published/open
`TEST-HC-KT-2026-12` exams `exam_1798353191420` and
`exam_1798353196977` (~5.6s apart) root-caused to frontend regenerating
`exam_+Date.now()` per submit with no busy guard and backend
`assessment_exam_upsert` having script lock but no operationId
idempotency. Fixed locally: frontend busy guard + stable exam
id/operationId per material-form attempt; Apps Script actor-scoped
operation fingerprint (SHA-256 only), same op+payload returns existing
`idempotent:true`, different payload/id hijack `OPERATION_CONFLICT`,
check-write inside script lock; Express mirror + migration prepared
(not applied). Existing duplicate exams untouched (no delete/archive:
links/locked register must be checked live first). Deploy copy
byte-identical to TEST source, sha256
`3365c1498c1b38c90fe0f58b18cc8f3ec632d30b2cbd89eff8b257950d9a942b`;
owner deployed it to `V6_PRO_SHEET_API_REBUILT_STAGING` (New version,
URL kept) and reported completion 2026-12-27 16:35 +07. Post-deploy
pinned TEST check: `system.health` ok (79 actions incl.
`assessment_exam_upsert` and `admin_migrate_user_organizations`) and
`persistence.health` ok; deploy copy and in-repo TEST source remain
byte-identical sha256 `3365c149…a942b`. Health alone does not prove
the FIX-01 idempotency branch live (it is behind Admin auth), so no
criterion was upgraded on health evidence. Harness gained
`--verify-existing` mode (existing fixtures only; dry/read default;
concurrent B register + forbidden locked-HC-KT writes only with both
write opt-ins; never locks Yên Thế, never unlocks HC-KT, no cohort).
Live verify-existing NOT run: execution env lacks
`CDS_WP03_TEST_ADMIN_USERNAME/PASSWORD` (Secure Vault browser login is
not exportable); rerun after FIX-01 deploy exited 2 before network
("Missing CDS_WP03_TEST_ADMIN_USERNAME and/or
CDS_WP03_TEST_ADMIN_PASSWORD. Nothing was sent."). Learner/HC-KT
credential or prior state also needed for reflection/RBAC/official-submit
probes, otherwise reported as skips. Regression 2026-12-27 PASS all
exit 0: `test:wp01`, `test:wp02`, `test:wp03-batch1..4` (incl. FIX-01
16/16), `lint`, `build`. Prior 12/12 claim below is superseded by
independent acceptance until live evidence closes the 5 PARTIAL.

Final live evidence 2026-12-27 (Preview Admin, saved Admin TEST account,
backend TEST only): organization sync executed live — created 39 links,
updated 0, skipped 0; organization tree shows Phòng HC-KT and
Ban CHQS xã Yên Thế (34 personnel). A synthetic HC-KT learner was moved to
Phòng HC-KT (owner confirmed the unit-change dialog in the live browser),
official exam `TEST-HC-KT-2026-12` was created/published and submitted by
that learner, the Phòng HC-KT 2026-12 register entry was aggregated from the
recorded official result and **locked live**; Ban CHQS xã Yên Thế 2026-12
register entries (learners A–D) remain **open/unlocked** — Yên Thế was not
locked. Earlier live evidence stands: register 4 Yên Thế rows, learner B
re-aggregation produced no duplicate, appeal + inspection closed with
basis/linkage/conclusion/history, report 4 register + 2 inspection, both CSV
exports working, downloaded CSV verified (4 register, 2 closed, 0 locked
Yên Thế periods at export time, A Giỏi, B/C/D Đạt, 2026-12, Đang mở).
Runtime run `TEST-WP03-B4-20261227013638` negatives confirmed live (absent/
excused interactive rejected, resubmit-different-answers rejected, missing/
mock register source rejected, adjustment without basis rejected, appeal
wrong-learner rejected, learner admin actions rejected, invalid token
rejected, operationId conflict rejected); reflection self-review defect
fixed (`REFLECTION_SELF_REVIEW_FORBIDDEN`) and redeployed to TEST.
Final regression 2026-12-27 PASS (all exit 0): `test:wp01`, `test:wp02`,
`test:wp03-batch1`, `test:wp03-batch2`, `test:wp03-batch3`,
`test:wp03-batch4` (REG-01..04, INS-01..04, organization sync + HC-KT lock),
`lint`, `build`.

Historical record below (superseded by final live evidence above where it says pending/PARTIAL/BLOCKED):

Organization backend fix 2026-12-27 (then local, pending owner redeploy to TEST):
Preview Admin showed 0 organizations and sync returned "Hành động không được hỗ trợ"
because Apps Script TEST had no organization actions and `organization_stats`
failure blanked the whole Admin organization panel. Implemented in Apps Script
TEST source + deploy copy (byte-identical, sha256
`296d9869f5467296734aa7478a09695e80c888e1e74cdbd498d9c768a5aa29e2`):
`organization_tree/search/resolve/alias_list/alias_add/members/stats`,
`admin_migrate_user_organizations`, explicit merge-approval refusal, health
advertisement, canonical WP-01 hierarchy seed/reconcile (Yên Thế direct under
Bộ CHQS thành phố Bắc Ninh; Phòng HC-KT under Ban Chỉ huy PTKV3; legacy duplicate
`ORG_BCHQS_XA` retired), alias conflict guard, manager read scope, admin-only
write/sync, script-locked idempotent user-organization primary-link sync
(create/update/deactivate stale primary, unresolved units reported and never
falsely linked), stats from active primary links. Frontend normalizes
PascalCase/camelCase, no longer masks backend tree/alias failure with local
fallback, loads tree/stats/aliases with `Promise.allSettled` (one failed source
does not blank the others), and reloads after sync/alias add. Behavioral test
`scripts/wp03-organization.test.mts` executes the real Apps Script source
against an in-memory Sheets fake: legacy hierarchy reconcile, tree=10,
sync created=5 then retry created=0/updated=0/skipped=5, unresolved reported,
stats/members/RBAC, alias conflict/idempotent add, unit move primary-link
update, HC-KT register aggregate→lock→adjustment rejected `REGISTER_LOCKED`,
Yên Thế same-period register then aggregates open/writable. Wired into
`test:wp03-batch4`. Regression PASS 2026-12-27: `test:wp01`, `test:wp02`,
`test:wp03-batch1..4`, `lint`, `build`. **Not live evidence yet:** owner must
paste the updated deploy file into `V6_PRO_SHEET_API_REBUILT_STAGING`, deploy
New version keeping URL, then Preview Admin sync + harness/browser HC-KT lock
must be rerun. REG-03/INS-03 therefore remain PARTIAL until that live run;
Yên Thế was not locked. No merge, no Production, no WP-04.

Final verification attempt 2026-12-27 ~11:53 +07 (non-credential parts only):
`CDS_WP03_TEST_ADMIN_USERNAME/PASSWORD` env unset (harness `--dry-run` refuses,
exit 2, nothing sent); Secure Vault holds no netlify.app login and vault values
are never readable back into env anyway; the saved browser login exists but
generic agents cannot operate the live browser. Non-credential evidence gathered:
pinned TEST backend `system.health` ok and `persistence.health` ok (HTTP 200,
~7.8s each); local regression PASS: `test:wp01`, `test:wp02`,
`test:wp03-batch1..4`, `lint`, `build` (all exit 0). Independent Preview
evidence (parent-agent/browser session, baseline `7ff6646`): 4 register rows;
learner B re-aggregation produced no duplicate row; appeal (phúc khảo) and
inspection (phúc tra) both closed; report shows 4 register + 2 inspection
records; CSV export buttons present. Downloaded CSV verified directly
(`bao-cao-giao-duc-chinh-tri-30d-2026-12-27.csv`, exported 11:25:27
27/12/2026, UTF-8 BOM/CRLF): "Bản ghi sổ đăng ký 4", "Kỳ đã khóa sổ 0",
"Hồ sơ kiểm tra lại / phúc khảo / phúc tra 2", "Hồ sơ đã đóng 2"; rows A Giỏi,
B/C/D Đạt, period 2026-12, all "Đang mở" (Yên Thế not locked); phúc khảo B and
phúc tra rows both "Đã đóng" with original result preserved in the linkage
text. CSV-vs-backend direct comparison still needs the Admin credential.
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
| REG-01 | Official backend-confirmed results only; 0 valid; wrong source/learner/unit/period, mock/practice/ungraded rejected; retest linked | Unit PASS; runtime register-aggregate PASS, B 0 registered, missing/mock source rejected live | PASS (runtime+unit+Preview) |
| REG-02 | Alias dedupe, retry/concurrent one register row | LIVE API 2026-12-27: B 5 sequential + 10 concurrent retries + record/ResultID/AttemptID aliases → exactly one register, version unchanged, 0+10 avg 5 | PASS (live+unit) |
| REG-03 | Adjustment basis/history/authority; whole unit-period lock blocks API writes; locked readable/exportable | LIVE API 2026-12-27: locked HC-KT adjustment/re-aggregation/assessment/batch import/official submit rejected `REGISTER_LOCKED`, import created=0, locked row unchanged, CSV exportable, Yên Thế A–D open | PASS (live+unit) |
| REG-04 | Register/report/CSV same source/filter, >100 no truncation, loading/error/empty distinct | LIVE UI+CSV VERIFIED 2026-12-27: Yên Thế 4/0 locked/2 closed, HC-KT 1/1/0, all 5/1/2; register CSV 6 lines sha256 `7bc8e855…04f`, report CSV 36 lines sha256 `528d910a…bcb`, read back and matched; unit 120-row PASS | PASS (live CSV+unit) |
| INS-01 | Retest/appeal/inspection correctly typed/linked; inspection no fake learner | Unit PASS; runtime appeal-phuc-tra PASS | PASS (runtime+unit+Preview) |
| INS-02 | Required fields/source/scope validated frontend+backend | Unit PASS; appeal wrong-learner link rejected live | PASS (runtime+unit) |
| INS-03 | Original and locked register preserved; no bypass | LIVE API 2026-12-27: mismatched appeal `INSPECTION_SOURCE_MISMATCH`, learner self-adjust/appeal-other/no-basis rejected, locked-period writes `REGISTER_LOCKED`, B original 0 + retest 10 preserved, locked HC-KT unchanged | PASS (live+unit) |
| INS-04 | prepared→submitted→closed trace, authority, idempotent, report | Unit PASS; runtime appeal/phúc tra PASS; independent Preview appeal+inspection closed, report 4+2; CSV shows 2 hồ sơ đã đóng / 2 kết luận | PASS (runtime+unit+Preview/CSV) |
| E2E-01 | Plan→lesson→publish→assign correct audience | Runtime plan/lesson/questions/assign PASS | PASS (runtime) |
| E2E-02 | Session→attendance→interactive→reflection→review | Runtime session/attendance/interactive/reflection-quiz/makeup PASS, absent/excused negatives live | PASS (runtime) |
| E2E-03 | QB→exam→remediation→retest→register/inspection | Runtime official-exam/register/remediation-retest/appeal-phuc-tra PASS; B 0→10 | PASS (runtime) |
| E2E-04 | Reload/relogin/concurrent/retry/RBAC/locked reliability | LIVE API/UI 2026-12-27 verifier 57/57: RBAC `FORBIDDEN`, invalid token `SESSION_EXPIRED`, cross-unit filtered, fresh session identity preserved, reflection self-review `REFLECTION_SELF_REVIEW_FORBIDDEN` no overwrite, Admin review PASS, concurrent/retry/conflict PASS, Yên Thế open | PASS (live+unit) |

WP-03 total: Batch1–3 accepted 48/48 by PO; Batch4 12/12 PASS
(REG-01..04, INS-01..04, E2E-01..04), therefore **60/60 — WP-03 DONE on
TEST, READY FOR INDEPENDENT ACCEPTANCE**. Phòng HC-KT 2026-12 is locked on
TEST (owner-approved, irreversible for that unit-period); Ban CHQS xã
Yên Thế 2026-12 remains open. Release gates preserved: no merge, no
Production, no WP-04. Supabase unique-index migration must check duplicates
before applying to any TEST database; never apply to Production under this
batch.
