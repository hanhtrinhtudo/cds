# WP-03 Batch 4 acceptance matrix

Baseline: `0fc8db2`, PR #4, Apps Script TEST `V6_PRO_SHEET_API_REBUILT_STAGING`.
Status: **BLOCKED for DONE pending owner TEST redeploy, Preview upload/CI, live Admin/Learner UI and integrated runtime E2E.** Local behavioral evidence below is not a substitute for Preview evidence.

| ID | Expected | Actual local evidence | TEST/UI evidence | Status |
|---|---|---|---|---|
| REG-01 | Official backend-confirmed results only; 0 valid; wrong source/learner/unit/period, mock/practice/ungraded rejected; retest linked | `test:wp03:register` PASS | Pending redeploy/runtime | PARTIAL |
| REG-02 | Alias dedupe, retry/concurrent one register row | Register test PASS; Express mutex + unique index migration prepared | Pending runtime | PARTIAL |
| REG-03 | Adjustment basis/history/authority; whole unit-period lock blocks API writes; locked readable/exportable | Register test PASS | Pending runtime; runtime lock of current shared TEST period requires PO decision | PARTIAL |
| REG-04 | Register/report/CSV same source/filter, >100 no truncation, loading/error/empty distinct | Register test 120 rows PASS; report test PASS | Pending Preview | PARTIAL |
| INS-01 | Retest/appeal/inspection correctly typed/linked; inspection no fake learner | `test:wp03:inspection` PASS | Pending Preview | PARTIAL |
| INS-02 | Required fields/source/scope validated frontend+backend | Inspection test PASS | Pending runtime | PARTIAL |
| INS-03 | Original and locked register preserved; no bypass | Inspection test PASS incl. appeal linked to locked register | Pending runtime | PARTIAL |
| INS-04 | prepared→submitted→closed trace, authority, idempotent, report | Inspection test PASS | Pending Preview | PARTIAL |
| E2E-01 | Plan→lesson→publish→assign correct audience | Batch1/2 regression + runtime script prepared | Pending integrated runtime | UNVERIFIED |
| E2E-02 | Session→attendance→interactive→reflection→review | Batch2 regression + runtime script prepared | Pending integrated runtime | UNVERIFIED |
| E2E-03 | QB→exam→remediation→retest→register/inspection | Batch3 regression + runtime script prepared | Pending integrated runtime | UNVERIFIED |
| E2E-04 | Reload/relogin/concurrent/retry/RBAC/locked reliability | Unit/API evidence in register/inspection tests | Pending integrated runtime | PARTIAL |

WP-03 total: Batch1–3 accepted 48/48 by PO; Batch4 local implementation complete, **0/12 finally PASS until live TEST/Preview evidence**, therefore 48/60 confirmed.
Release gates preserved: no merge, no Production, no WP-04. Supabase unique-index migration must check duplicates before applying to any TEST database; never apply to Production under this batch.
