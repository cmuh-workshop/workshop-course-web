-- 診斷：課程清單查詢為什麼慢（唯讀交易，最後還原；只輸出時間、筆數與查詢計畫，不輸出任何個人資料）
\timing on
\pset pager off
begin transaction read only;
select 'courses' k, count(*) from public.courses
union all select 'courses_listed', count(*) from public.courses where status in ('open','closed','running')
union all select 'registrations', count(*) from public.registrations
union all select 'sessions', count(*) from public.sessions;
\echo == open_courses x3
select length(public.open_courses()::text) as bytes;
select length(public.open_courses()::text) as bytes;
select length(public.open_courses()::text) as bytes;
\echo == pub_settings (對照)
select length(public.pub_settings()::text) as bytes;
\echo == 函式內部各段的計畫（與 open_courses 相同的查詢）
explain (analyze, costs off, timing on)
select coalesce(jsonb_agg(c order by c->>'first_date' nulls last, c->>'course_id'), '[]'::jsonb)
from (
  select jsonb_build_object(
    'course_id', co.course_id,
    'seats_left', case when q.info is not null then 0
        else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end,
    'lecturers', co.lecturers,
    'first_date', (select min(s.date) from public.sessions s where s.course_id = co.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'date', s.date) order by s.date, s.seq)
      from public.sessions s where s.course_id = co.course_id), '[]'::jsonb)) as c
  from public.courses co
  cross join lateral (select public.wcp_quota_info(co) as info) q
  where co.status in ('open', 'closed', 'running')) x;
\echo == 只算名額（wcp_quota_info）
explain (analyze, costs off, timing on) select public.wcp_quota_info(co) from public.courses co where co.status in ('open','closed','running');
\echo == 只組課程欄位（不算名額）
explain (analyze, costs off, timing on) select jsonb_build_object('d', co.description, 'l', co.lecturers, 'a', co.audience_rule) from public.courses co where co.status in ('open','closed','running');
\echo == 各函式執行時間（若權限允許）
savepoint s1;
set local track_functions = 'all';
select public.open_courses() is not null;
select funcname, calls, round(total_time::numeric, 1) total_ms, round(self_time::numeric, 1) self_ms from pg_stat_xact_user_functions order by total_time desc limit 15;
rollback to savepoint s1;
\echo == 欄位大小（課程表）
select pg_size_pretty(pg_total_relation_size('public.courses')) courses_size, pg_size_pretty(pg_total_relation_size('public.registrations')) regs_size;
select course_id, length(description) desc_len, length(lecturers::text) lec_len, length(audience_rule::text) rule_len from public.courses where status in ('open','closed','running');
rollback;
