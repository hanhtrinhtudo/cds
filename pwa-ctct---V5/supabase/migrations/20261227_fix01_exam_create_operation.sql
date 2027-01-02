-- FIX-01: exam-create idempotency for the Express/Supabase path
-- (mirror of Apps Script assessment_exam_upsert operationId handling).
-- Apply on isolated TEST first; no production application without
-- separate approval. Existing rows keep NULL operation fields and are
-- never modified by this migration.
alter table public.exams
  add column if not exists operation_id text,
  add column if not exists operation_fingerprint text;

-- One exam per (actor, create operation): concurrent retries with the
-- same operationId converge on a single row.
create unique index if not exists exams_created_by_operation_uidx
  on public.exams (created_by, operation_id)
  where operation_id is not null;
