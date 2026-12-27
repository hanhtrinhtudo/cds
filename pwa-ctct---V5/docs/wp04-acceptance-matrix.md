# WP-04 Learner Education Experience — Acceptance Matrix

Baseline: PR #4 HEAD `eed95ed`, Actions #507 SUCCESS, Deploy Preview TEST
(`V6_PRO_SHEET_API_REBUILT_STAGING` / `PTKV3_AUTH_PHASE01_TEST_20261224`).
Scope: PR #4 / TEST only. No merge main, no Production, no WP-05.
Phòng HC-KT 2026-12 stays locked; Yên Thế 2026-12 stays open.

Status legend: PASS = evidenced at stated level; PARTIAL = implemented +
local/unit evidence, live Preview/browser evidence still required.
No criterion is marked PASS on source-string guards or mock alone.
Live evidence path: Deploy Preview `?wp04_verify=1` (Admin session,
synthetic cohort, sanitized JSON) after TEST Apps Script deploy of the
WP-04 backend (`assessment_check_answer`, `ai_verified_context`).

| ID | State before | Class | Change | Test / expected | Evidence | Result |
|---|---|---|---|---|---|---|
| HOME-01 | No session/spaced/upcoming exam; duplicates | FIX | rankTodayTasks adds session/spaced/upcoming exam (actionable=false), dedupe by business key | wp04.test: overdue first, spaced+session present, upcoming not actionable | UNIT | PARTIAL (live UI pending) |
| HOME-02 | assignmentId dropped | FIX | Context ids preserved in hash + openTask | wp04.test assignmentId preserved; verifier my_assignments context | UNIT + verifier code | PARTIAL |
| HOME-03 | Mixed basis | FIX | assigned + required-topic numerator/denominator; no task ≠ 100% | wp04.test 3/5=60%, empty=null | UNIT | PARTIAL |
| HOME-04 | Silent source errors, stale account | FIX | Per-source error/retry, session guard, clear on switch | Code + WP-02 regression | UNIT/INTEGRATION | PARTIAL |
| HOME-05 | No reminders | ADD | reminderTasks deduped by reminderKey | wp04.test reminders derived | UNIT | PARTIAL |
| LEARN-01 | Draft/missing status visible; title dedupe | FIX | Published-only, dedupe id+version, material catalog source/version | wp04.test + verifier question publish | UNIT + verifier code | PARTIAL |
| LEARN-02 | Reflection before material | FIX | Guided steps objective→material→self-check→reflection→complete | UI code; learner tests | UNIT | PARTIAL |
| LEARN-03 | Client score trusted; attempt id at submit | FIX | Stable attempt id, submit lock, backend grading, conflict reject | Verifier fail/pass/retry/conflict; wp04.test | UNIT + verifier code | PARTIAL |
| LEARN-04 | progressUpsert accepted COMPLETED | FIX | Backend COMPLETION_EVIDENCE_MISSING gate | Verifier direct-API bypass; wp04.test completionCheck | UNIT + verifier code | PARTIAL |
| LEARN-05 | No draft reload; pending editable | FIX | Scoped draft, return reason, resubmit, self-review forbidden | Verifier reflection lifecycle | UNIT + verifier code | PARTIAL |
| LEARN-06 | Raw progress continue | FIX | Effective status continue/review | learner tests | UNIT | PARTIAL |
| LEARN-07 | Session not on Home/deep-link | UPGRADE | Session task + context; WP-03 interactive kept | wp04.test session task; WP-03 batch2 regression | UNIT/INTEGRATION | PARTIAL |
| REV-01 | Hidden-answer excluded; weak validator | FIX | isValidPracticeQuestion, dedupe content, random cap 4 | wp04.test validator/dedupe | UNIT | PARTIAL |
| REV-02 | reviewSave trusted client; device wording | FIX | Backend review verify vs graded attempt; conflict reject | Backend code; verifier attempt flow | UNIT + verifier code | PARTIAL |
| REV-03 | 1-1-3-7-21; no operationId | FIX | 1-3-7-21, operationId replay, INVALID_CHOICE | wp04.test intervals; verifier NOT_DUE | UNIT + verifier code | PARTIAL |
| REV-04 | No reference/explanation | FIX | assessment_check_answer with source/version | Verifier check-answer | Verifier code | PARTIAL |
| REV-05 | Scenario guidance pre-answer | FIX | Published scenario/bank gate | learner r17-r20 | UNIT | PARTIAL |
| REV-06 | Empty assignee shown to all | FIX | Exact assignee; remedial only official fail | wp04.test; verifier remediation | UNIT + verifier code | PARTIAL |
| REV-07 | Skip always 0; history [] | FIX | Skip recorded; history from backend | Code + learner tests | UNIT | PARTIAL |
| EXAM-01 | Mock fallback official URL; unknown=official | FIX | No fallback; unknown≠official; mock signal wins | wp04.test kind/conflict | UNIT | PARTIAL |
| EXAM-02 | Stale official list startable | FIX | fallback_ guard + source-failure start block | Code; WP-03 batch3 regression | INTEGRATION | PARTIAL |
| EXAM-03 | Timer reset; draft local wins | FIX | remainingExamSeconds, server draft wins, save-draft deadline/version | wp04.test timer; verifier draft save | UNIT + verifier code | PARTIAL |
| EXAM-04 | Idempotent submit kept | KEEP/FIX | Expired official cannot restart; backend grading | Verifier official fail; classification test | UNIT + verifier code | PARTIAL |
| EXAM-05 | AI trusted client exam flag | FIX | ai_verified_context backend active-exam + strip unverified | Verifier AI context; wp04.test refusals | UNIT + verifier code | PARTIAL |
| EXAM-06 | No remediation guidance | ADD | Failed-result weak topics + remediation CTA, no self-retest | UI code; verifier remediation | UNIT + verifier code | PARTIAL |
| PROFILE-01 | Alias double-count; name-only remote | FIX | Identity dedupe, strict owner | wp04.test mock dedupe; r17-r20 | UNIT | PARTIAL |
| PROFILE-02 | No mock average; merged quiz | FIX | Separate learning/self/mock averages | wp04.test mockAverage=7 | UNIT | PARTIAL |
| PROFILE-03 | No attendance | ADD | Attendance/makeup from sessions | wp04.test attendance present=1 | UNIT | PARTIAL |
| PROFILE-04 | Approved-unpublished shown | FIX | Announced + publishedAt + owner only | wp04.test + r17-r20 fixture | UNIT | PARTIAL |
| PROFILE-05 | One weak-topic goal | UPGRADE | Evidence suggestions with exact context | Code + profile tests | UNIT | PARTIAL |
| DISC-01 | Generic topics bypass gate | FIX | Published/source/version gate | Code; WP-03 batch1 regression | INTEGRATION | PARTIAL |
| DISC-02 | Bundled mock news fallback (P0); Preview banner treated intentionally blocked source as load failure | FIX | Mock fallback removed; source/date/link required; malformed payload throws; unconfigured TEST source is explicit unavailable with no global banner/retry | wp04.test no legacyNews + unavailable/shape guard | UNIT | PARTIAL (real TEST news source still required for live PASS) |
| DISC-03 | Policy docs ungated | FIX | Status/source/date/document gate | Code | UNIT | PARTIAL |
| AI-01 | TEST sources blocked; weak plan source | FIX | allowTestSources only verified TEST; plan basis/version | wp04.test source gate/retrieval | UNIT | PARTIAL |
| AI-02 | Context over-locked; history ignored | FIX | Context preserved; no auto-submit/complete | r17-r20 grounded answer | UNIT | PARTIAL |
| AI-03 | Netlify trusted client; PII payload | FIX | Backend verified context; payload role-only; injection refusals | wp04.test sensitive; verifier AI | UNIT + verifier code | PARTIAL |
| AI-04 | No golden set | ADD | Deterministic guard cases in wp04.test; live 25-case run pending key/quota | UNIT (not LIVE) | PARTIAL — never mock as LIVE PASS |
| UAT-01 | Live verifier failed UAT01-CREATE-a (`on_site_militia` invalid), then latent plan/lesson/question/reflection/exam contract failures | FIX | Canonical `on_site`, complete plan/lesson/question payloads, expectedVersion threading, examId on submit, persistence error codes, JSON download | wp04.test live-contract assertions; live rerun pending TEST deploy+browser | UNIT + LIVE FAIL evidence 2026-12-27 | PARTIAL |
| UAT-02 | No session→exam→remediation E2E | ADD | Verifier exam/remediation/spaced; session via WP-03 evidence | Verifier code | PARTIAL |
| UAT-03 | Responsive test stale/outside WP-04; browser had no viewport control | FIX | Responsive test updated + in test:wp04; Preview-only `?wp04_mobile=360|390` frame; bottom-nav active mapping | test:responsive + wp04.test; live 360/390 check pending | UNIT | PARTIAL |
| UAT-04 | — | ADD | Verifier outsider/lock/conflict/idempotent checks | Verifier code | PARTIAL |

## Regression (local, this run)

Commands: `test:wp01`, `test:wp02`, `test:wp03-batch1..4`, `test:wp04`,
`lint`, `build`. Results recorded in final report of this task; CI runs
the same chain on PR #4 branch.

## Remaining for DONE

1. Upload changed files to PR #4 only; Actions SUCCESS; Preview ready.
2. Trần deploys TEST Apps Script (project `V6_PRO_SHEET_API_REBUILT_STAGING`,
   Deploy → Manage deployments → Edit → Version: New version, keep URL)
   from the attached synced file. Required again after 2026-12-27 verifier
   fix: persistence business error codes (`ATTEMPT_PAYLOAD_CONFLICT`,
   `COMPLETION_EVIDENCE_MISSING`) must reach the client.
3. Browser: run `?wp04_verify=1` on Deploy Preview (Admin session),
   download sanitized JSON via “Tải JSON”; check desktop plus
   `?wp04_mobile=360` and `?wp04_mobile=390` learner sections.
4. AI-04 live golden 25 only with real key/quota + approved TEST source;
   otherwise stays PARTIAL.
5. Only then: WP-04 DONE — LEARNER EXPERIENCE TEST VERIFIED — READY FOR
   INDEPENDENT ACCEPTANCE. Until then: BLOCKED on deploy/browser evidence.

## Reservations

WP-05: full design-system standardization. WP-06/release: Production
Apps Script parity deploy, Điều 26 basis, pilot effectiveness measurement.
Educational effectiveness is not claimed from synthetic tests.
