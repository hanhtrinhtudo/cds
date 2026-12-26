# WP-01 acceptance matrix (58 criteria)

Evidence key: **U** = `npm run test:wp01` (executed unit/behaviour, in CI, failure fails CI);
**API** = `scripts/wp01-api-integration.mjs` executed in CI against isolated Express/Postgres
(real HTTP, independent Admin/learner A/learner B/outside officer); **P02** = phase0203 API
integration in same CI job. Source-string checks are not counted as PASS.
**UI** = Product Owner UAT on Deploy Preview PR #4 (BUG-01..08, HEAD b608588); **RT** = backend TEST runtime evidence (Apps Script V6_PRO_SHEET_API_REBUILT_STAGING, isolated Spreadsheet, synthetic data). Production data is not proven here.

| ID | Result | Evidence |
|---|---|---|
| ORG-01 | PASS (unit) | U: Yên Thế parent = Bộ CHQS TP Bắc Ninh, path QK1/BCHQS_BN/YENTHE |
| ORG-02 | PASS (UI) | UI Admin/learner surfaces show Ban CHQS xã Yên Thế under Bộ CHQS TP Bắc Ninh; BUG-08 reload OK |
| ORG-03 | PASS (unit) | U: parent/path/unique ids |
| ORG-04 | PASS (U/API/RT) | U: 12 villages x 6 categories same-code outsider excluded; API outside officer 403. Runtime TEST 2026-12-26 (Preview health 200 apps-script-test-isolated, Apps Script build 2026-12-23-phase01-remediation03-v5-role-leader, 56 actions, spreadsheet PTKV3_AUTH_PHASE01_TEST_20261224): synthetic in/out both YT01/mobile, outsider unit Phòng Chính trị excluded from admin_list_militia, village_category assignment recipients and admin_assignment_report; in-scope included. Synthetic cleanup completed |
| ORG-05 | RELEASE GATE | Production account-link audit belongs to release gate (prod untouched in WP-01) |
| ORG-06 | RELEASE GATE | Production 574 reconciliation at release; TEST scope reconciled 1 learner/10% |
| ORG-07 | PASS (RT) | Repeated Preview/Apps Script TEST sync, adminLearningData + health 200, no duplicate org/progress |
| ORG-08 | RELEASE GATE | Production rollback rehearsal at release gate; quality-record rollback API PASS |
| SEC-01 | PASS (API) | API learner admin endpoints 403 |
| SEC-02 | PASS (UI/API) | Browser Admin route tested; learner has no admin UI; direct admin API 403 |
| SEC-03 | PASS (API) | API direct admin API 403 |
| SEC-04 | PASS (API) | API A cannot read B user/reflection |
| SEC-05 | PASS (API) | API A cannot patch B / spoof B reflection |
| SEC-06 | PASS (API) | API outside officer cannot see/return Yên Thế reflection, report 403 via learner set |
| SEC-07 | PASS (API) | API role/scope escalation ignored, still member; spoofed learnerId no B record |
| SEC-08 | PASS (API) | API self-review 403, outside return 403 |
| SEC-09 | PASS (API) | API password reset revokes B old session 401 |
| SEC-10 | PASS (U/API/RT) | U: in/out same YT01/mobile, practice 2 avg7, official 1 avg7, unique completion 1; auditRows unit-scope filter: in-scope audit row present, same-code outsider + unknown-unit ghost absent in report and CSV, filtered and unfiltered; API learner/outside report 403; RT assignment report/audit contain in-scope only |
| SEC-11 | PASS (API) | Forbidden writes verified by unchanged B/reflection state |
| SEC-12 | PASS (API) | Admin/learner valid flows complete in API scenario |
| BR-01 | PASS | U + API quiz-only not complete |
| BR-02 | PASS | U + API submitted not complete |
| BR-03 | PASS | U current returned beats old reviewed + API returned not complete |
| BR-04 | PASS | U resubmitted submitted + API resubmit not complete |
| BR-05 | PASS (unit) | U reviewed without quiz not complete |
| BR-06 | PASS | U + API reviewed + quiz 6 complete |
| BR-07 | PASS | U + API reflection/quiz-not-required topic completes |
| BR-08 | PASS (API) | API progress/complete 422 before evidence |
| BR-09 | PASS | U dedupe participation + API repeat complete single completed assignment |
| BR-10 | PASS (UI) | Home/Learning/Profile/Admin/Report same 1/10=10%, practice unified definition (closure) |
| BR-11 | RELEASE GATE | Historical real-data migration/recheck at release; TEST history preserved, not deleted |
| BR-12 | PASS (UI/design) | No ideology/discipline inference in UI/reports; weak content only from wrong answers |
| LC-01 | PASS (API) | Reflection created for correct learner/topic |
| LC-02 | PASS (API) | Admin sees submitted reflection |
| LC-03 | PASS (API) | Learner records contain own reflection |
| LC-04 | PASS (API) | Assignment not completed / reflection visible after submit |
| LC-05 | PASS (API) | Admin returns with review note |
| LC-06 | PASS (API) | Learner sees returned status + note |
| LC-07 | PASS (API) | Resubmit same record → submitted |
| LC-08 | PASS (API) | Admin reviews → reviewed |
| LC-09 | PASS (API) | Assignment completed after review |
| LC-10 | PASS (API) | Fresh login/session sees completed (no logout needed for data read) |
| LC-11 | PASS (API) | Relogin preserves completed + reviewed |
| LC-12 | PASS (API + two browser contexts) | API two independent tokens concurrently read completed/reviewed. Deploy Preview TEST verified in two independent cloud browser contexts signed in as the same synthetic Admin: both showed Phase01 Lifecycle Learner with 1 completed lesson and average 6, and the values were retained after reload without logout. These were separate browser contexts, not two physical devices |
| LC-13 | PASS (API) | Concurrent duplicate submit → one record |
| LC-14 | PASS (API) | History length ≥3 after submit/return/resubmit/review |
| LC-15 | PASS (API) | Self/outside review-return 403 |
| DI-01 | PASS | API duplicate assignment 0 new; duplicate reflection one record |
| DI-02 | PASS (API) | Concurrent review one wins; concurrent submit one record |
| DI-03 | PASS (RT) | Retry idempotent + concurrent duplicate blocked on backend TEST (BUG-06/07) |
| DI-04 | PASS (UI/RT) | Success only after server confirm; load error distinct from zero/not-learned |
| DI-05 | PASS | App hydration calls mergeProgressRecords(previous, owned+scoped); U executes same merge: stale local cannot overwrite remote COMPLETED, stale remote cannot downgrade COMPLETED |
| DI-06 | PASS (API) | Relogin preserves result |
| DI-07 | RELEASE GATE | Org change on real data at release; TEST org path verified |
| DI-08 | PASS (API) | Spoofed learnerId creates no B record |
| DI-09 | PASS (API+RT) | API integration asserts six real ops with exact actor, subject, action, timestamp, YT12 scope; normalizeAuditRows has no subject/scope defaults. Apps Script TEST runtime 2026-12-26 synthetic `1798267650`: assign/submit/return/resubmit/review/complete each exactly 1 audit row, exact actor/subject/timestamp and `YT12 · specialist` scope; complete retry created no duplicate audit |
| DI-10 | RELEASE GATE | Quality migrate/rollback API PASS; org/Production rollback at release gate |
| DI-11 | RELEASE GATE | No Production writes in WP-01; deploy/rollback evidence at release gate |

**Summary after closure evidence:** 58 rows = PASS 51/51 WP-01 criteria + RELEASE GATE 7 (ORG-05/06/08, BR-11, DI-07/10/11). No FAIL, no PARTIAL, no UNVERIFIED within WP-01 scope.
Release Gate items are not waived: they require Production data/rollback authority explicitly
excluded from WP-01 and must pass before merge/Production release. BUG-03 closure: Overview/Report share aggregatePracticeEvents
(valid unique QUIZ_SUBMIT, dedupe attempt, no intermediate rounding); TEST 30d = 4, avg 5.9.
