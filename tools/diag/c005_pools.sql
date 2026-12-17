-- 診斷：C2026-005 各名額池人數（唯讀；只輸出人數）
\pset pager off
begin transaction read only;
select p pool, (c.audience_rule -> 'quota' ->> p)::int cap, public.wcp_pool_taken(c.course_id, p) taken,
       (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted' and public.wcp_pool(r.job_category) = p) waitlisted,
       coalesce(c.audience_rule -> 'paused', '[]'::jsonb) ? p paused
  from public.courses c, unnest(array['doctor', 'medical']) p where c.course_id = 'C2026-005';
rollback;
