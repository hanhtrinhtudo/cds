-- Phase 01 Remediation Round 1 / BUG-R09 (Express/Supabase only; do not run on Production without approval)
alter table public.users add column if not exists activation_status text;
alter table public.users add column if not exists handover_confirmed_at timestamptz;
alter table public.users add column if not exists handover_confirmed_by text;
alter table public.users add column if not exists activation_expires_at timestamptz;
alter table public.users add column if not exists activation_code_hash text;
alter table public.users add column if not exists activation_code_salt text;
alter table public.education_quality_records add column if not exists imported boolean not null default false;
