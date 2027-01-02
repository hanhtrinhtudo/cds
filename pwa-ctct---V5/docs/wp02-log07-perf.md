# WP-02 LOG-07 — Performance measurement (5 flows × 5 runs)

## Authenticated business flows — measured 2026-12-26 ~16:54–16:57 Asia/Saigon

Synthetic admin `phase01testlearner` (role `admin`, status `active`; login
5,459 ms, uncounted) against the isolated TEST Apps Script endpoint pinned
in `src/config/previewBackend.ts` (`VERIFIED_TEST_BACKEND_URL`). No
Production endpoint was called. No source or matrix file was edited.
Direct `fetch` with the exact transports the screens use
(persistence/analytics: `POST ?action=…` body `{token,…}`; apiClient
legacy: body `{action,…,token}`), bypassing the client analytics cache, so
these are backend round-trip times, not cached-UI times. One uncounted
warmup pass per flow, then 5 rounds × 5 flows, sequential round-robin
(flows sequential within a round; calls inside a bundle flow parallel, as
the screens issue them), 90 s timeout, wall-clock including body read.
SD is population SD, matching the matrix's convention.

Flow definitions (real actions backing the screens):

1. **Learner home data** — `progress.get` + `quizAttempt.listMine` +
   `review.listMine` + `bookmark.list` in parallel (the learner keys of
   `hydratePersistenceData` in `src/App.tsx`; topics/catalog excluded —
   measured in the unauthenticated table below). Returned 1 progress /
   2 attempts / 2 reviews / 0 bookmarks, 5,569 B.
2. **Admin overview** — `analytics.summary.admin {range:"today",limit:100}`
   + `analytics.events.adminlist {range:"today",limit:500}` in parallel
   (core of `CommandDashboard`; that screen also loads the assignment
   report — covered by flow 4 — and quality records, excluded here).
   Returned summary + 80–82 events, ~38.2–38.9 KB.
3. **Learner list** — `admin_list_users` (apiClient `/api/users` path).
   Returned 6 users, 7,170 B.
4. **Report data** — `persistence.adminLearningData` +
   `admin_assignment_report {page:1,pageSize:50}` in parallel. Returned
   1 progress / 4 attempts / 4 reviews + assignment report (2 items on
   page 1), 23,105 B.
5. **Save one idempotent synthetic operation** — `quizAttempt.save` with
   fixed operation/attempt ID `wp02-log07-perf-20261226-01`
   (`quizType:"practice"`, synthetic material topic, 1 backend-graded
   question, score 10). The uncounted warmup created the record
   (`created:true`, 5,727 ms); all 5 timed runs were replays of the same
   operation ID (`created:false`). Verified after the run:
   `quizAttempt.listMine` and `persistence.adminLearningData` each contain
   **exactly 1** record with that ID — no duplicates accumulated.

| Flow | Raw ms (5 runs) | Median | Mean | SD | Range | OK |
|---|---|---:|---:|---:|---|---:|
| 1 Learner home data (4 parallel) | 7931, 7614, 8098, 6824, 6665 | 7614 | 7426 | 580 | 6665–8098 (1433) | 5/5 |
| 2 Admin overview (2 parallel) | 7456, 8155, 5702, 8757, 4677 | 7456 | 6949 | 1530 | 4677–8757 (4080) | 5/5 |
| 3 Learner list | 6207, 6907, 4806, 5193, 4989 | 5193 | 5620 | 805 | 4806–6907 (2101) | 5/5 |
| 4 Report data (2 parallel) | 5428, 8915, 9081, 6353, 5619 | 6353 | 7079 | 1598 | 5428–9081 (3653) | 5/5 |
| 5 Save idempotent operation (replay) | 5423, 7164, 5477, 3571, 5346 | 5423 | 5396 | 1137 | 3571–7164 (3593) | 5/5 |

Warmup (uncounted) ms: learner home 7406, admin overview 4986, learner
list 5522, report 6458, save (first create) 5727 — same order as the timed
runs, so no cold-start distortion is visible. Interpretation, without
overstating: every authenticated TEST flow is backend-bound at ~5–8 s
median with wide dispersion (SD 580–1598 ms; overview/report ranges
>3.6 s), consistent with the unauthenticated health median 4142 ms below —
Apps Script/Sheets latency dominates; nothing here isolates a client-side
WP-02 effect. These numbers are the "before" set for the equivalent
before/after method at the end of this document.

Measured 2026-12-26 ~16:52–16:54 Asia/Saigon against Deploy Preview #4
(`https://deploy-preview-4--cdspct.netlify.app`, stated HEAD `ed598c4`) and the
isolated TEST Apps Script backend pinned in `src/config/previewBackend.ts`.
No Production endpoint was called. No matrix or source file was edited.

## What was actually measured — and what was not

The five business flows requested (learner home, admin overview, learner
list, report, save one business operation) are backed by authenticated TEST
API calls: synthetic login (`phase01testlearner` admin / `phase01lifecycle`
learner), `persistence.adminLearningData`, `analytics.summary.*` /
`analytics.events.*`, an idempotent `quizAttempt.save` / `progress.upsert`,
and the materials catalog.

**Blocker in that earlier run, since resolved:** that task supplied only
the synthetic usernames, not their passwords, so the authenticated flows
were not measured then and unauthenticated `INVALID_SESSION` latency was
not timed as a substitute. The synthetic admin credential was supplied
afterwards and the authenticated flows were measured for real — see the
"Authenticated business flows" section at the top of this document. The
unauthenticated table below remains as the shell/catalog/health record.

What was measured for real, 5 sequential round-robin rounds (same protocol
as the recorded baseline/after runs in `docs/wp02-acceptance-matrix.md`), is
the unauthenticated surface that backs learner home / first load plus the
catalog and TEST-backend health:

| Flow (backing call) | Raw ms (5 runs) | Median | Mean | SD | Range | OK |
|---|---|---:|---:|---:|---|---:|
| Learner-home shell: Page HTML `GET /` (838 B) | 75, 447, 234, 137, 235 | 234 | 226 | 126 | 75–447 (372) | 5/5 |
| Learner-home bundle: main JS `assets/index-DSz9RaxH.js` (641,978 B) | 511, 492, 439, 310, 485 | 485 | 447 | 73 | 310–511 (201) | 5/5 |
| Catalog list `tailieu.danh-sach` (9 items) | 2952, 2347, 3045, 2831, 3003 | 2952 | 2836 | 255 | 2347–3045 (698) | 5/5 |
| Material quiz `quiz.getByFile` (10 items) | 1746, 1968, 2809, 1846, 1626 | 1846 | 1999 | 420 | 1626–2809 (1183) | 5/5 |
| TEST backend health `GET /api/system/health` | 4211, 5168, 4142, 3254, 4142 | 4142 | 4183 | 606 | 3254–5168 (1914) | 5/5 |

Health responses all carried `x-cds-preview-backend:
apps-script-test-isolated` and build
`2026-12-23-phase01-remediation03-v5-role-leader`, confirming the isolated
TEST backend, not Production. Note: the served JS asset hash
(`index-DSz9RaxH.js`, 641,978 B) is the same one recorded for HEAD
`271377e` in the matrix; the stated current HEAD `ed598c4` apparently did
not change the main bundle. This agent cannot verify the deployed commit
from the asset alone.

Method: one uncounted discovery pass (HTML → JS asset path; catalog → first
`fileId`), then 5 rounds × 5 flows, sequential round-robin, `cache:
no-store`, 60 s timeout, wall-clock per request including body read. SD is
population SD, matching the matrix's convention.

## Baseline comparison (recorded medians, not re-measured)

The pre-WP-02 baseline **cannot be safely reproduced now**: the baseline
build is no longer deployed, and re-deploying an old HEAD to Deploy Preview
#4 would overwrite the current Preview under acceptance and needs the
parent/Product Owner's explicit approval (no merge/Production is in scope).
So the comparison below uses the medians already recorded in
`docs/wp02-acceptance-matrix.md` (baseline = Preview before WP-02 upload,
main JS 643,796 B; "after" = HEAD `271377e` + health rerun after the
preview-backend pin deploy). These are recorded values, not new
measurements, and are labelled as such.

| Flow | Baseline median | After-WP-02 median (recorded) | Current median (this run) | Current vs baseline | Current vs after |
|---|---:|---:|---:|---:|---:|
| HTML | 168 | 125 (rerun; first set 444) | 234 | +39.3% | +87.2% |
| Main JS | 352 | 418 | 485 | +37.8% | +16.0% |
| Catalog | 2534 | 1719 | 2952 | +16.5% | +71.7% |
| Quiz | 1942 | 1610 | 1846 | −4.9% | +14.7% |
| Health | 4760 | 4173 | 4142 | −13.0% | −0.7% |

Interpretation, without overstating:

- **Bundle size did not regress:** 641,978 B now vs 643,796 B baseline
  (−0.28%) and identical to the recorded after-WP-02 bundle. The HTML/JS
  median increases therefore have no code-size cause; both are small CDN
  objects whose run-to-run range (HTML 75–447 ms) exceeds the median shift.
  This matches the matrix's earlier finding that HTML dispersion dominates.
- **Catalog is slower in this run** (median 2952 ms; range 2347–3045 does
  not overlap the recorded after range 1483–1727, but does overlap the
  baseline range 2083–2901). The catalog endpoint is the read-only
  materials Apps Script, unchanged by WP-02 client work; Apps Script
  latency varies by time/load (health SD 606 ms, range 1.9 s in the same
  run). This is evidence of backend latency variance, not of a WP-02
  client regression — but a single 5-run set cannot prove either way.
- **Quiz and health are at or better than baseline** (−4.9%, −13.0%) and
  health matches the recorded after value (−0.7%).
- No flow shows an unexplained >20% regression attributable to the client:
  the two >20% median moves (HTML, JS) are on byte-identical/smaller
  payloads with dispersion larger than the shift. Catalog vs baseline is
  +16.5%, within 20%.

## Limitation

LOG-07 as specified (five *business* flows, baseline vs fixed) is **not
fully closed by measurement alone**: the five authenticated business flows
are now measured (top of this document, 5/5 OK each, idempotent save
verified as exactly 1 record), but there is **no authenticated pre-WP-02
baseline** and it cannot be recreated — the baseline build is no longer
deployed and redeploying it would overwrite the Preview under acceptance.
The unauthenticated baseline comparison above uses recorded medians, not a
re-measurement. All numbers in this document are real measurements or
labelled recorded values; nothing was fabricated or extrapolated.

## Proposed equivalent method to close LOG-07

Either of these gives a defensible baseline-vs-fixed comparison without
touching Production:

1. **Before/after on the closure-2 upload (preferred).** "Before" =
   current Preview HEAD `ed598c4` — the authenticated table at the top of
   this document (medians 7614 / 7456 / 5193 / 6353 / 5423 ms) plus the
   unauthenticated table below. "After" = the new HEAD once the parent
   uploads the closure-2 build: re-run the identical protocol (same
   Preview, same TEST backend, same synthetic admin, same flow
   definitions, warmup + 5 rounds round-robin; the save flow replays the
   same operation ID `wp02-log07-perf-20261226-01`, so it stays exactly
   1 record). Compare medians, SD and range flow-by-flow and flag any
   unexplained >20% median regression. This is equivalent for the
   closure-2 changes, which is the delta still needing evidence; it does
   not retroactively create a pre-WP-02 authenticated baseline.
2. **Recorded-proxy comparison (already done above).** Compare current
   business-flow medians against the recorded pre-fix proxy medians
   (HTML 168, JS 352, catalog 2534, quiz 1942, health 4760) plus bundle
   size, accepting that Apps Script latency variance limits the strength
   of the conclusion for backend-bound flows.

The authenticated protocol actually used (top of this document) is the one
to repeat for "after": synthetic admin login (uncounted), warmup 1× per
flow, then 5 rounds round-robin over learner-home bundle, admin-overview
pair, `admin_list_users`, report pair, and idempotent `quizAttempt.save`
replay; report raw, median, mean, SD, range and OK count per flow.

## Authenticated business flows AFTER closure-2 — HEAD 3c84bca, measured 2026-12-26 ~17:07–17:11 Asia/Saigon

Identical protocol to the "before" set at the top of this document:
synthetic admin `phase01testlearner`, direct fetch to the isolated TEST
Apps Script endpoint, one uncounted warmup per flow, then 5 rounds ×
5 flows sequential round-robin, 90 s timeout, population SD. Save flow
replayed the same operation ID `wp02-log07-perf-20261226-01`
(`created=false` on warmup and all 5 timed runs; verified exactly
**1** record with that ID afterwards). Payloads identical to before:
learner 1/2/2/0 items, 81 admin events, 6 users, report 23,105 B.
Login (uncounted) 9,577 ms vs 5,459 ms before. No Production called.

| Flow | Raw ms (5 runs) | Median | Mean | SD | Range | Before median | Change | OK |
|---|---|---:|---:|---:|---|---:|---:|---|
| 1 Learner home data (4 parallel) | 7432, 8695, 7420, 7647, 8487 | 7647 | 7936 | 545 | 7420–8695 (1275) | 7614 | +0.4% | 5/5 |
| 2 Admin overview (2 parallel) | 7068, 8635, 6581, 7349, 8480 | 7349 | 7623 | 803 | 6581–8635 (2054) | 7456 | −1.4% | 5/5 |
| 3 Learner list | 6301, 6250, 8301, 7053, 6916 | 6916 | 6964 | 741 | 6250–8301 (2051) | 5193 | +33.2% | 5/5 |
| 4 Report data (2 parallel) | 8030, 8494, 8964, 9099, 9129 | 8964 | 8743 | 423 | 8030–9129 (1099) | 6353 | +41.1% | 5/5 |
| 5 Save idempotent operation (replay) | 9347, 9459, 7161, 6772, 10028 | 9347 | 8553 | 1322 | 6772–10028 (3256) | 5423 | +72.4% | 5/5 |

Warmup (uncounted) ms: learner 9116, admin 7827, list 5743,
report 9227, save 7575 — all slower than the before warmups
(7406/4986/5522/6458/5727).

Investigation of the three >20% median increases (list/report/save):
this protocol calls the TEST Apps Script backend directly and bypasses
the client entirely, so closure-2 client code (session binding in
App.tsx/persistenceService) is not in the measured path; endpoint,
actions, payloads and response sizes are byte-identical to the before
run. The slowdown is therefore backend latency drift between the two
measurement windows (~16:54 vs ~17:07), corroborated by login
(+75%), every warmup, and the two flat flows (learner/admin medians
unchanged while their means rose). Ranges still overlap the before
ranges for list (6250–8301 vs 4806–6907) and report (8030–9129 vs
5428–9081); save overlaps only at the edge (6772–10028 vs 3571–7164).
Conclusion: no evidence of a closure-2 client regression; the >20%
moves are explained by Apps Script/Sheets latency variance, which
dominates every flow. Absolute latency (~7–9 s median) remains a
backend characteristic, not something this measurement can attribute
to WP-02. No optimization or architecture change is justified by
these numbers alone.
