# WP-01 acceptance matrix (58 criteria)

Evidence key: **U** = `npm run test:wp01` (executed unit/behaviour, in CI, failure fails CI);
**API** = `scripts/wp01-api-integration.mjs` executed in CI against isolated Express/Postgres
(real HTTP, independent Admin/learner A/learner B/outside officer); **P02** = phase0203 API
integration in same CI job. Source-string checks are not counted as PASS.
Apps Script/Sheets Preview runtime and Production data are **not** proven by this matrix.

| ID | Result | Evidence |
|---|---|---|
| ORG-01 | PASS (unit) | U: Yên Thế parent = Bộ CHQS TP Bắc Ninh, path QK1/BCHQS_BN/YENTHE |
| ORG-02 | NOT VERIFIED | Name constant unit-checked; all UI surfaces not screenshot-audited |
| ORG-03 | PASS (unit) | U: parent/path/unique ids |
| ORG-04 | PARTIAL | API outside-officer isolation; full org-scope matrix not executed |
| ORG-05 | NOT VERIFIED | No Production account-link audit (forbidden to write/read prod data here) |
| ORG-06 | NOT VERIFIED | Production member count not reconciled in this task |
| ORG-07 | PARTIAL | U unique org node; repeated org sync against Sheets not executed |
| ORG-08 | NOT VERIFIED | Rollback plan/prod rehearsal not executed; only quality-record rollback API |
| SEC-01 | PASS (API) | API learner admin endpoints 403 |
| SEC-02 | NOT VERIFIED | Direct admin route UI not browser-tested |
| SEC-03 | PASS (API) | API direct admin API 403 |
| SEC-04 | PASS (API) | API A cannot read B user/reflection |
| SEC-05 | PASS (API) | API A cannot patch B / spoof B reflection |
| SEC-06 | PASS (API) | API outside officer cannot see/return Yên Thế reflection, report 403 via learner set |
| SEC-07 | PASS (API) | API role/scope escalation ignored, still member; spoofed learnerId no B record |
| SEC-08 | PASS (API) | API self-review 403, outside return 403 |
| SEC-09 | PASS (API) | API password reset revokes B old session 401 |
| SEC-10 | PARTIAL | API report endpoints 403 for learner; CSV export scope not executed |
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
| BR-10 | PARTIAL | API my-assignments/report sync; Home/Profile/Admin UI same-result not browser-verified |
| BR-11 | NOT VERIFIED | Historical valid results migration/recheck not executed |
| BR-12 | NOT VERIFIED | No ideology inference is a design property; not behaviourally provable here |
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
| LC-12 | PARTIAL | Two sessions same account in P02; two physical devices not tested |
| LC-13 | PASS (API) | Concurrent duplicate submit → one record |
| LC-14 | PASS (API) | History length ≥3 after submit/return/resubmit/review |
| LC-15 | PASS (API) | Self/outside review-return 403 |
| DI-01 | PASS | API duplicate assignment 0 new; duplicate reflection one record |
| DI-02 | PASS (API) | Concurrent review one wins; concurrent submit one record |
| DI-03 | PARTIAL | Retry same write no duplicate; true network timeout mid-write not simulated |
| DI-04 | PARTIAL | API asserts server responses; UI success-toast timing not browser-tested |
| DI-05 | PARTIAL | Version conflict rejects stale review; stale cache UI overwrite not tested |
| DI-06 | PASS (API) | Relogin preserves result |
| DI-07 | NOT VERIFIED | Org change orphan check on real/Sheets data not executed |
| DI-08 | PASS (API) | Spoofed learnerId creates no B record |
| DI-09 | PARTIAL | Audit logs non-empty via API; per-operation audit completeness not asserted |
| DI-10 | PARTIAL | Quality migrate/rollback/tombstone API PASS; org rollback not executed |
| DI-11 | NOT VERIFIED here | No prod writes made by this task; parent must confirm deploy state |

**Conclusion: WP-01 NOT DONE** until NOT VERIFIED/PARTIAL items (org/prod reconciliation,
Apps Script Preview runtime, UI route/device/export checks) are evidenced. CI must be green
including `test:wp01` and the API integration script before any PASS claim for API rows.
