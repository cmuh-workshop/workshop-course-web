/* 課程列表加快（12/22 壓力測試：300 人同時開首頁，課程列表中位 19 秒）
   做法：計算結果暫存 10 秒；同一時間只有一個連線重算（advisory lock），其他人直接拿暫存（必要時拿上一份）。
   報名時名額仍以資料庫即時判斷，列表上的剩餘名額最多慢 10 秒。 */
create table if not exists public.cache_kv (
  k text primary key,
  v jsonb not null,
  at timestamptz not null default now()
);
alter table public.cache_kv enable row level security;
revoke all on public.cache_kv from anon, authenticated;

create or replace function public.wcp_open_courses_calc()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.c order by x.fd nulls last, x.cid), '[]'::jsonb)
  from (
    select co.course_id as cid, (select min(s.date) from public.sessions s where s.course_id = co.course_id) as fd, jsonb_build_object(
      'course_id', co.course_id, 'host', co.host, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', case when q.info is not null
          then public.wcp_left((q.info -> 'doctor' ->> 'cap')::int, (q.info -> 'doctor' ->> 'taken')::int, (q.info -> 'doctor' ->> 'waitlisted')::int) + public.wcp_left((q.info -> 'medical' ->> 'cap')::int, (q.info -> 'medical' ->> 'taken')::int, (q.info -> 'medical' ->> 'waitlisted')::int)
          else case when exists (select 1 from public.registrations w where w.course_id = co.course_id and w.status = 'waitlisted') then 0
            else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end end,
      'quota', case when q.info is not null then jsonb_build_object(
          'doctor', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'doctor', 'cap', q.info -> 'doctor' -> 'cap', 'left', public.wcp_left((q.info -> 'doctor' ->> 'cap')::int, (q.info -> 'doctor' ->> 'taken')::int, (q.info -> 'doctor' ->> 'waitlisted')::int)),
          'medical', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'medical', 'cap', q.info -> 'medical' -> 'cap', 'left', public.wcp_left((q.info -> 'medical' ->> 'cap')::int, (q.info -> 'medical' ->> 'taken')::int, (q.info -> 'medical' ->> 'waitlisted')::int)),
          'screened', (q.info ->> 'exclude_completed') <> '' or jsonb_array_length(q.info -> 'exclude_lists') > 0) end,
      'exclude_lists', case when jsonb_typeof(co.audience_rule -> 'exclude_lists') = 'array' then co.audience_rule -> 'exclude_lists' else '[]'::jsonb end,
      'allow_lists', case when jsonb_typeof(co.audience_rule -> 'allow_lists') = 'array' then co.audience_rule -> 'allow_lists' else '[]'::jsonb end,
      'waitlist_on', co.waitlist_on, 'reg_open_at', co.reg_open_at, 'reg_close_at', co.reg_close_at, 'status', co.status,
      'cert_category', co.cert_category, 'cert_item', co.cert_item, 'cert_hours', co.cert_hours,
      'lecturers', co.lecturers,
      'window', case
        when co.status in ('running', 'done') then 'closed'
        when co.reg_open_at is not null and now() < co.reg_open_at then 'not_open'
        when co.status = 'closed' or (co.reg_close_at is not null and now() >= co.reg_close_at) then 'closed'
        else 'open' end,
      'first_date', (select min(s.date) from public.sessions s where s.course_id = co.course_id),
      'sessions', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'session_id', s.session_id, 'seq', s.seq, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'hours', s.hours, 'venue', s.venue) order by s.date, s.seq)
        from public.sessions s where s.course_id = co.course_id), '[]'::jsonb)
    ) as c
    from public.courses co
    cross join lateral (select public.wcp_quota_info(co) as info offset 0) q  -- offset 0：每門課只算一次名額
    where co.status in ('open', 'closed', 'running')
    offset 0  -- 先組好每門課的資料，排序時不再重算
  ) x;
$$;
revoke all on function public.wcp_open_courses_calc() from public, anon, authenticated;

create or replace function public.open_courses()
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb; t timestamptz;
begin
  select c.v, c.at into v, t from public.cache_kv c where c.k = 'open_courses';
  if v is not null and t > now() - interval '10 seconds' then return v; end if;
  -- 只有拿到鎖的連線重算；其他人有舊資料就先用舊資料
  if not pg_try_advisory_xact_lock(hashtext('wcp_open_courses')) and v is not null then return v; end if;
  v := public.wcp_open_courses_calc();
  insert into public.cache_kv (k, v, at) values ('open_courses', v, now())
    on conflict (k) do update set v = excluded.v, at = excluded.at;
  return v;
end $$;
grant execute on function public.open_courses() to anon, authenticated;

notify pgrst, 'reload schema';
