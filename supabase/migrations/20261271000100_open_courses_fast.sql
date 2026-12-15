/* 12/15 課程清單查詢加速：原本每門課的名額在組資料與排序時被重算十幾次（5 門課算了 66 次、職類判斷 8,064 次，約 0.5 秒）。
   改成每門課只算一次、排序用日期與課程編號，結果完全相同。 */
create or replace function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.c order by x.fd nulls last, x.cid), '[]'::jsonb)
  from (
    select co.course_id as cid, (select min(s.date) from public.sessions s where s.course_id = co.course_id) as fd, jsonb_build_object(
      'course_id', co.course_id, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', case when q.info is not null
          then greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0) + greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)
          else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end,
      'quota', case when q.info is not null then jsonb_build_object(
          'doctor', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'doctor', 'cap', q.info -> 'doctor' -> 'cap', 'left', greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0)),
          'medical', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'medical', 'cap', q.info -> 'medical' -> 'cap', 'left', greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)),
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
