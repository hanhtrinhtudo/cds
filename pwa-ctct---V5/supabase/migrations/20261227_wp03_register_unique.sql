-- WP-03 batch 4 REG-02: one register row per learner/unit/period.
-- Apply on isolated TEST first; resolve any pre-existing duplicates before
-- creating the index. No production application without separate approval.
create unique index if not exists education_quality_register_period_uidx
  on public.education_quality_records (unit, learner_id, (payload->>'period'))
  where record_type = 'register' and deleted_at is null;
