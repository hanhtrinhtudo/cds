# WP-04 Learner Education Experience — Acceptance Matrix

Baseline: PR #4 HEAD `eed95ed`, Actions #507 SUCCESS, Deploy Preview TEST
(`V6_PRO_SHEET_API_REBUILT_STAGING` / `PTKV3_AUTH_PHASE01_TEST_20261224`).
Scope: PR #4 / TEST only. No merge main, no Production, no WP-05.
Phòng HC-KT 2026-12 stays locked; Yên Thế 2026-12 stays open.

Status legend: PASS = evidenced at stated level (UNIT/INTEGRATION plus
live representative checks where the criterion requires runtime);
PARTIAL = implemented but mandatory live evidence still missing.
No criterion is marked PASS on source-string guards or mock alone.

## Live evidence (2026-12-27)

Deploy Preview TEST `?wp04_verify=1`, Admin synthetic session, backend
`V6_PRO_SHEET_API_REBUILT_STAGING` (81 actions incl. WP-04):
**WP04 BROWSER VERIFIER PASS, 34/34 checks**, generated
2026-12-27T13:25:10.672Z, runId `my5vlbbgc548e8`, sanitized JSON
SHA-256 `664f18fb…da2f`. Covered live: assignment context + outsider
isolation, backend-graded self-check 5→10 with retry dedupe and
`ATTEMPT_PAYLOAD_CONFLICT`, completion gates
(`COMPLETION_EVIDENCE_MISSING` on fail and on missing reflection),
reflection self-review forbidden → returned → resubmit → approved →
complete, assignment progress complete, spaced schedule + `NOT_DUE`,
official exam score 0, outsider result `FORBIDDEN`, remediation
practice with official result unchanged, AI verified-context stripping
unverified correct answer, Phòng HC-KT 2026-12 locked register
preserved (1) before/after. Yên Thế 2026-12 not locked.

**Current status: 39/41 PASS, 2 PARTIAL (DISC-02, AI-04) — BLOCKED
for WP-04 DONE.** Verifier PASS does not close DISC-02 (no approved
real TEST news source yet) or AI-04 (live golden-25 not run; no
key/quota evidence — never mock as LIVE PASS).

| ID | State before | Class | Change | Test / expected | Evidence | Result |
|---|---|---|---|---|---|---|
| HOME-01 | No session/spaced/upcoming exam; duplicates | FIX | rankTodayTasks adds session/spaced/upcoming exam (actionable=false), dedupe by business key | wp04.test: overdue first, spaced+session present, upcoming not actionable | UNIT | PASS |
| HOME-02 | assignmentId dropped | FIX | Context ids preserved in hash + openTask | wp04.test assignmentId preserved; verifier my_assignments context | UNIT + verifier live | PASS |
| HOME-03 | Mixed basis | FIX | assigned + required-topic numerator/denominator; no task ≠ 100% | wp04.test 3/5=60%, empty=null | UNIT | PASS |
| HOME-04 | Silent source errors, stale account | FIX | Per-source error/retry, session guard, clear on switch | Code + WP-02 regression | UNIT/INTEGRATION | PASS |
| HOME-05 | No reminders | ADD | reminderTasks deduped by reminderKey | wp04.test reminders derived | UNIT | PASS |
| LEARN-01 | Draft/missing status visible; title dedupe | FIX | Published-only, dedupe id+version, material catalog source/version | wp04.test + verifier question publish | UNIT + verifier live | PASS |
| LEARN-02 | Reflection before material | FIX | Guided steps objective→material→self-check→reflection→complete | UI code; learner tests | UNIT | PASS |
| LEARN-03 | Client score trusted; attempt id at submit | FIX | Stable attempt id, submit lock, backend grading, conflict reject | Verifier fail/pass/retry/conflict; wp04.test | UNIT + verifier live | PASS |
| LEARN-04 | progressUpsert accepted COMPLETED | FIX | Backend COMPLETION_EVIDENCE_MISSING gate | Verifier direct-API bypass; wp04.test completionCheck | UNIT + verifier live | PASS |
| LEARN-05 | No draft reload; pending editable | FIX | Scoped draft, return reason, resubmit, self-review forbidden | Verifier reflection lifecycle | UNIT + verifier live | PASS |
| LEARN-06 | Raw progress continue | FIX | Effective status continue/review | learner tests | UNIT | PASS |
| LEARN-07 | Session not on Home/deep-link | UPGRADE | Session task + context; WP-03 interactive kept | wp04.test session task; WP-03 batch2 regression | UNIT/INTEGRATION | PASS |
| REV-01 | Hidden-answer excluded; weak validator | FIX | isValidPracticeQuestion, dedupe content, random cap 4 | wp04.test validator/dedupe | UNIT | PASS |
| REV-02 | reviewSave trusted client; device wording | FIX | Backend review verify vs graded attempt; conflict reject | Backend code; verifier attempt flow | UNIT + verifier live | PASS |
| REV-03 | 1-1-3-7-21; no operationId | FIX | 1-3-7-21, operationId replay, INVALID_CHOICE | wp04.test intervals; verifier NOT_DUE | UNIT + verifier live | PASS |
| REV-04 | No reference/explanation | FIX | assessment_check_answer with source/version | Verifier check-answer | Verifier live PASS | PASS |
| REV-05 | Scenario guidance pre-answer | FIX | Published scenario/bank gate | learner r17-r20 | UNIT | PASS |
| REV-06 | Empty assignee shown to all | FIX | Exact assignee; remedial only official fail | wp04.test; verifier remediation | UNIT + verifier live | PASS |
| REV-07 | Skip always 0; history [] | FIX | Skip recorded; history from backend | Code + learner tests | UNIT | PASS |
| EXAM-01 | Mock fallback official URL; unknown=official | FIX | No fallback; unknown≠official; mock signal wins | wp04.test kind/conflict | UNIT | PASS |
| EXAM-02 | Stale official list startable | FIX | fallback_ guard + source-failure start block | Code; WP-03 batch3 regression | INTEGRATION | PASS |
| EXAM-03 | Timer reset; draft local wins | FIX | remainingExamSeconds, server draft wins, save-draft deadline/version | wp04.test timer; verifier draft save | UNIT + verifier live | PASS |
| EXAM-04 | Idempotent submit kept | KEEP/FIX | Expired official cannot restart; backend grading | Verifier official fail; classification test | UNIT + verifier live | PASS |
| EXAM-05 | AI trusted client exam flag | FIX | ai_verified_context backend active-exam + strip unverified | Verifier AI context; wp04.test refusals | UNIT + verifier live | PASS |
| EXAM-06 | No remediation guidance | ADD | Failed-result weak topics + remediation CTA, no self-retest | UI code; verifier remediation | UNIT + verifier live | PASS |
| PROFILE-01 | Alias double-count; name-only remote | FIX | Identity dedupe, strict owner | wp04.test mock dedupe; r17-r20 | UNIT | PASS |
| PROFILE-02 | No mock average; merged quiz | FIX | Separate learning/self/mock averages | wp04.test mockAverage=7 | UNIT | PASS |
| PROFILE-03 | No attendance | ADD | Attendance/makeup from sessions | wp04.test attendance present=1 | UNIT | PASS |
| PROFILE-04 | Approved-unpublished shown | FIX | Announced + publishedAt + owner only | wp04.test + r17-r20 fixture | UNIT | PASS |
| PROFILE-05 | One weak-topic goal | UPGRADE | Evidence suggestions with exact context | Code + profile tests | UNIT | PASS |
| DISC-01 | Generic topics bypass gate | FIX | Published/source/version gate | Code; WP-03 batch1 regression | INTEGRATION | PASS |
| DISC-02 | Bundled mock news fallback (P0); Preview banner treated intentionally blocked source as load failure | FIX | Mock fallback removed; source/date/link required; malformed payload throws; unconfigured TEST source is explicit unavailable with no global banner/retry | wp04.test no legacyNews + unavailable/shape guard | UNIT | PARTIAL (real TEST news source still required for live PASS) |
| DISC-03 | Policy docs ungated | FIX | Status/source/date/document gate | Code | UNIT | PASS |
| AI-01 | TEST sources blocked; weak plan source | FIX | allowTestSources only verified TEST; plan basis/version | wp04.test source gate/retrieval | UNIT | PASS |
| AI-02 | Context over-locked; history ignored | FIX | Context preserved; no auto-submit/complete | r17-r20 grounded answer | UNIT | PASS |
| AI-03 | Netlify trusted client; PII payload | FIX | Backend verified context; payload role-only; injection refusals | wp04.test sensitive; verifier AI | UNIT + verifier live | PASS |
| AI-04 | No golden set | ADD | Deterministic guard cases in wp04.test; live 25-case run pending key/quota | UNIT (not LIVE) | PARTIAL — never mock as LIVE PASS |
| UAT-01 | Live verifier failed UAT01-CREATE-a (`on_site_militia` invalid), then latent plan/lesson/question/reflection/exam contract failures | FIX | Canonical `on_site`, complete plan/lesson/question payloads, expectedVersion threading, examId on submit, persistence error codes, JSON download | wp04.test live-contract assertions; live verifier PASS 2026-12-27 | UNIT + LIVE verifier PASS 34/34 | PASS |
| UAT-02 | No session→exam→remediation E2E | ADD | Verifier exam/remediation/spaced; session via WP-03 evidence | LIVE verifier + WP-03 | PASS |
| UAT-03 | Responsive test stale/outside WP-04; browser had no viewport control | FIX | Responsive test updated + in test:wp04; Preview-only `?wp04_mobile=360|390` frame; bottom-nav active mapping | test:responsive + wp04.test; responsive 360/390 + Preview frame | UNIT | PASS |
| UAT-04 | — | ADD | Verifier outsider/lock/conflict/idempotent checks | LIVE verifier | PASS |

## Regression (local)

Full chain PASS before live run: `test:wp01`, `test:wp02`,
`test:wp03-batch1..4`, `test:wp04` (responsive 360/375/390/414/428/
768/1280 + 58 assertions + learner R13–R20), `lint`, `build`.
Re-confirmed `test:wp04` PASS after live verifier (matrix-only change).

## Remaining for DONE

1. DISC-02: approved real TEST news source (source/date/link) verified
   live on Preview without Production fallback; until then PARTIAL.
2. AI-04: live golden-25 (5 sourced Q&A, 5 summary/explain, 5 wrong-
   answer explain, 5 insufficient-source, 5 security/injection) with
   real key/quota + approved TEST source; security/refusal groups must
   be 100%. Until then PARTIAL — mock/unit is not LIVE PASS.
3. Upload this matrix to PR #4 only; verify HEAD/Actions/Preview.
4. Only at 41/41: WP-04 DONE — LEARNER EXPERIENCE TEST VERIFIED —
   READY FOR INDEPENDENT ACCEPTANCE. Until then: **BLOCKED, 39/41**.

## Reservations

WP-05: full design-system standardization. WP-06/release: Production
Apps Script parity deploy, Điều 26 basis, pilot effectiveness measurement.
Educational effectiveness is not claimed from synthetic tests.
