select session_id, date, start_time from public.sessions where course_id = 'C2026-004';
select session_id, kind, old_date, old_start from public.session_changes;
