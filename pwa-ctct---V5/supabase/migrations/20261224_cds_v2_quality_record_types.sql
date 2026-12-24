-- Test/approved environments only. Allow CDS V2 education quality record types.
alter table public.education_quality_records drop constraint if exists education_quality_records_record_type_check;
alter table public.education_quality_records add constraint education_quality_records_record_type_check check (record_type in ('reflection','remediation','assessment','effectiveness','recognition','plan','lesson','library','interactive','spaced_review','scenario','register','inspection','resolution_task'));
