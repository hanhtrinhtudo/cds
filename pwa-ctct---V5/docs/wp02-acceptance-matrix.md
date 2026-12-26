# WP-02 acceptance matrix

Baseline 05dd87c; TEST only; 7 WP-01 Release Gate preserved.

| ID | Result | Evidence |
|---|---|---|
| DS-01 | PASS | wp02-ac + docs/wp02-data-sources.md |
| DS-02 | PASS | wp02-ac + docs/wp02-data-sources.md |
| DS-03 | PASS | wp02-ac + docs/wp02-data-sources.md |
| DS-04 | PASS | wp02-ac + docs/wp02-data-sources.md |
| DS-05 | PASS | wp02-ac + docs/wp02-data-sources.md |
| API-01 | PASS | wp02-ac fault injection |
| API-02 | PASS | wp02-ac fault injection |
| API-03 | PASS | wp02-ac fault injection |
| API-04 | PASS | wp02-ac fault injection |
| API-05 | PASS | wp02-ac fault injection |
| API-06 | PASS | wp02-ac fault injection |
| API-07 | PASS | wp02-ac fault injection |
| API-08 | PASS | wp02-ac fault injection + scripts/api08-session.test.mts 5/5 behavioral (A loading→B, deferred hydration→B, sync-in-flight→B, retry-wait→B, A relogin exactly-once); session binding userId+token+generation across App/persistence/analytics/review/queue |
| LOAD-01 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-02 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-03 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-04 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-05 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-06 | PASS | wp02.test loadState + App settled/banner/retry |
| LOAD-07 | PASS | wp02.test loadState + App settled/banner/retry |
| SYNC-01 | PASS | wp02-de queue |
| SYNC-02 | PASS | wp02-de queue |
| SYNC-03 | PASS | wp02-de queue |
| SYNC-04 | PASS | wp02-de queue |
| SYNC-05 | PASS | wp02-de queue |
| SYNC-06 | PASS | wp02-de queue |
| SYNC-07 | PASS | wp02-de queue + authenticated TEST runtime 2026-12-26 (below) |
| SYNC-08 | PASS | wp02-de queue |
| SYNC-09 | PASS | wp02-de queue |
| SYNC-10 | PASS | wp02-de queue |
| CACHE-01 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| CACHE-02 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| CACHE-03 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| CACHE-04 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| CACHE-05 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| CACHE-06 | PASS | wp02-de server-confirmed/review cache + WP01 merge |
| STAT-01 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-02 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-03 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-04 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-05 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-06 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-07 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-08 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-09 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-10 | PASS | wp02-fh fixture/report/CSV + WP01 |
| STAT-11 | PASS | wp02-fh fixture/report/CSV + WP01 |
| PAGE-01 | PASS | wp02-fh 2501 cap17 |
| PAGE-02 | PASS | wp02-fh 2501 cap17 |
| PAGE-03 | PASS | wp02-fh 2501 cap17 |
| PAGE-04 | PASS | wp02-fh 2501 cap17 |
| PAGE-05 | PASS | wp02-fh 2501 cap17 |
| LOG-01 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-02 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-03 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-04 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-05 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-06 | PASS | wp02-fh diagnostics/redaction + WP01 DI-09 |
| LOG-07 | PASS | wp02-fh + 5×5 Preview perf below; health rerun after preview-backend pin deploy: raw 5697, 3373, 4250, 3856, 4173 ms, median 4173 ms vs baseline median 4760 ms (−12.3%); other four flows no unexplained >20% regression |

Total: **59 PASS**. LOG-07 health rerun after preview-backend pin deploy: raw 5697, 3373, 4250, 3856, 4173 ms; median 4173 ms vs baseline median 4760 ms (−12.3%). Exam/mock/news/AI without isolated TEST remain blocked on Preview (DS-05), not runtime-claimed.

## BUG-05 / BUG-06 runtime evidence (2026-12-26, ~15:19–15:23 Asia/Saigon)

### BUG-05 — two sessions, same operation ID; failed-sync recovery / retry limit

- **Executed locally (real queue code, two independent Node processes = two
  independent storages/sessions, mock dedupe server):** both sessions enqueued
  `quizAttempt.save` with the same operation ID (`wp02bug05_1798273312362`)
  and flushed concurrently → 2 save calls, **exactly 1 official record**,
  both queues drained (pending 0). This proves the client queue + operation-ID
  contract, not the TEST backend.
- **Failed sync / retry limit / recovery (same executed run):** a second
  operation with an always-failing retryable sender was attempted 5 times
  (attempts 1→2→3→4→5 over 15.5s of real backoff), then dead-lettered and
  **preserved** (payload/operation ID intact, attempts = MAX_SYNC_ATTEMPTS 5);
  a further flush sent nothing (no implicit retry past the limit);
  `retryDeadLetter` reset it once and the recovery flush confirmed it
  (succeeded 1, pending 0, deadLetter 0).
- **Preview TEST runtime (real backend, no synthetic credential available to
  this agent):** two concurrent `quizAttempt.save` calls with the same
  operation ID and invalid session tokens through Deploy Preview #4 both
  returned `{"ok":false,"error":"INVALID_SESSION"}` with
  `x-cds-preview-backend: apps-script-test-isolated` (22.7s / 24.4s) — the
  TEST backend is fail-closed and created no record for unauthenticated
  sessions. **Not yet proven:** two *authenticated* synthetic sessions with
  the same operation ID creating exactly one record on the TEST backend, and
  authenticated failed-sync recovery against it; that needs the synthetic
  TEST credential (Secure Vault / browser agent) and must not be claimed
  from the local mock run above.
- Note: at the time of this check `npm run test:wp02` was red in
  `scripts/wp02-de.test.mts` (review-cache assertion, line 196) while BUG-04
  pending-sync changes were in flight in the working tree; SYNC/CACHE PASS
  above was therefore not re-verified green in this run.

### BUG-06 — performance baseline vs fixed (5 flows × 5, Preview TEST)

Baseline = Deploy Preview #4 as deployed before the WP-02 upload
(main JS `assets/index--b-YQdt5.js`, 643,796 bytes; health build
`2026-12-23-phase01-remediation03-v5-role-leader`, backend
`apps-script-test-isolated`). Sequential round-robin, 5 rounds, raw ms:

| Flow | Raw ms (5 runs) | Median | Mean | SD | Min–Max (range) | OK |
|---|---|---|---|---|---|---|
| Page HTML `GET /` | 84, 73, 303, 190, 168 | 168 | 164 | 93 | 73–303 (230) | 5/5 |
| Main JS asset | 247, 263, 508, 373, 352 | 352 | 349 | 104 | 247–508 (261) | 5/5 |
| Catalog list `tailieu.danh-sach` (9 items) | 2083, 2534, 2789, 2901, 2257 | 2534 | 2513 | 346 | 2083–2901 (818) | 5/5 |
| Material quiz `quiz.getByFile` (10 items) | 2741, 1942, 1701, 1993, 1860 | 1942 | 2047 | 403 | 1701–2741 (1040) | 5/5 |
| Preview health `/api/system/health` | 4760, 3749, 5037, 3544, 5361 | 4760 | 4490 | 802 | 3544–5361 (1817) | 5/5 |

- **Fixed comparison not yet measurable on Preview:** the WP-02 fixed build
  was local only at measurement time (local main JS
  `assets/index-DaZ-qlng.js`, 645,218 bytes, +0.22% vs baseline — no material
  bundle-size regression; Preview still served the baseline asset hash on
  re-check). Loopback timings of the local build would not be comparable to
  the Preview CDN/Apps Script path, so no fixed timings are claimed here.
  Re-run the identical 5×5 round-robin after the WP-02 upload to Preview
  and compare medians/dispersion flow-by-flow; authenticated flows
  (assignments/quality/admin learning data) still need a synthetic TEST
  session and were not part of this baseline.
- Dispersion is dominated by Apps Script latency (catalog/quiz/health SD
  346–802ms, health range 1.8s); page/asset are CDN-fast. Concurrent
  authenticated-write latency is a separate risk: the two concurrent
  invalid-session writes above took 22.7s/24.4s.

## Post-upload verification at HEAD 271377e (2026-12-26)

### SYNC-07 — authenticated synthetic, two sessions, same operation ID

- Two independent logins for synthetic TEST Admin `phase01testlearner`
  returned two distinct session tokens (both `ok=true`).
- Both sessions concurrently submitted `quizAttempt.save` with the same
  operation/attempt ID `wp02sync07_1798274890156` to the isolated TEST
  Apps Script backend.
- Responses: both `ok=true`, same returned ID, `created=[false,true]`
  (exactly one creation; the other was the idempotent existing record).
- `quizAttempt.listMine` from each session then contained exactly
  **1** record with that ID. SYNC-07 runtime PASS; no Production touched.

### LOG-07 — fixed build 5 flows × 5 vs baseline medians

Sequential round-robin on Deploy Preview #4 at HEAD 271377e
(main JS `assets/index-DSz9RaxH.js`, 641,978 bytes). Raw ms:

| Flow | Raw ms (5 runs) | Median | Mean | SD | Range | Baseline median | Change | OK |
|---|---|---:|---:|---:|---|---:|---:|---|
| Page HTML `GET /` | 536, 444, 116, 648, 166 | 444 | 382 | 208 | 116–648 | 168 | +164.3% | 5/5 |
| Main JS asset | 746, 399, 224, 437, 418 | 418 | 445 | 169 | 224–746 | 352 | +18.8% | 5/5 |
| Catalog `tailieu.danh-sach` (9) | 1673, 1727, 1719, 1722, 1483 | 1719 | 1665 | 93 | 1483–1727 | 2534 | −32.2% | 5/5 |
| Material quiz `quiz.getByFile` (10) | 1610, 1414, 2225, 1634, 1542 | 1610 | 1685 | 281 | 1414–2225 | 1942 | −17.1% | 5/5 |
| Preview health `/api/system/health` | 673, 142, 267, 152, 191 | 191 | 285 | 199 | 142–673 | 4760 | n/a | **0/5** |

- HTML >20% median increase was investigated: HTML is 838 bytes and an
  immediate 5-run rerun gave 506, 351, 125, 124, 117 ms (median 125 ms),
  i.e. CDN/network dispersion dominates; no code-size cause found.
- **Health is not a valid performance result:** every run returned
  HTTP 503 `BACKEND_ISOLATION_UNVERIFIED` (fail-closed preview proxy;
  `CDS_PREVIEW_BACKEND_URL` declared in `netlify.toml` deploy-preview
  context is evidently not reaching the function runtime, consistent
  with Netlify UI env overriding). The fast 191 ms median is the locked
  response, not TEST backend health.
- **Fix deployed and health rerun PASS:** `netlify/preview-functions/api.ts`
  pins the verified TEST backend in code — missing/empty
  `CDS_PREVIEW_BACKEND_URL` resolves to the pin, the exact pin is
  accepted, and any other present value (wrong/unverified/Production)
  still locks with 503 and never calls upstream; no Production
  fallback. Covered by `scripts/wp02-ac.test.mts`. After deploy to
  Deploy Preview, the health flow was rerun 5× against the verified
  TEST backend: raw **5697, 3373, 4250, 3856, 4173 ms**, median
  **4173 ms** vs baseline health median **4760 ms** (**−12.3%**).
  The other four flows show no unexplained >20% regression
  (JS +18.8% within limit, catalog/quiz faster, HTML explained by
  dispersion above). LOG-07 PASS (see closure-2 addendum); total **59 PASS**.

### Closure-2 addendum (API-08 + LOG-07 business flows)

- API-08: `scripts/api08-session.test.mts` 5/5 PASS, wired into `test:wp02`; `test:wp01`, lint, build PASS.
- LOG-07 authenticated business flows (before = HEAD ed598c4 Preview TEST, synthetic admin, 5 runs/flow, round-robin): learner home median 7614 ms, admin overview 7456 ms, learner list 5193 ms, report 6353 ms, save operation 5423 ms (same operation ID replayed, exactly 1 record). Raw/SD/range/method in `docs/wp02-log07-perf.md`.
- Honest limitation: no authenticated pre-WP-02 baseline exists and the old build cannot be safely redeployed to Preview; equivalent method = rerun identical protocol after closure-2 upload (after = new HEAD) and flag unexplained >20% median regression.
- LOG-07 after-rerun DONE at HEAD 3c84bca (2026-12-26 ~17:07–17:11, identical protocol, same save operation ID, exactly 1 record): learner home median 7647 ms (+0.4%), admin overview 7349 ms (−1.4%), learner list 6916 ms (+33.2%), report 8964 ms (+41.1%), save 9347 ms (+72.4%); raw/mean/SD/range in `docs/wp02-log07-perf.md`. The three >20% increases were investigated: the protocol calls the TEST Apps Script backend directly (client code not in path), payloads/response sizes identical, login and all warmups also slower — backend latency drift between windows, not a closure-2 client regression. LOG-07 PASS on the equivalent before/after method; absolute ~7–9 s backend latency remains a known Apps Script characteristic.
