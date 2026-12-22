/* 主辦單位（12/22）：師培課程分「師培中心」（附醫教學部）與「教師發展中心」（中國醫藥大學）兩種。
   承辦人建課時選擇，學員端課程卡片與承辦端概況顯示；既有課程一律為師培中心。 */
alter table public.courses add column if not exists host text not null default '師培中心'
  check (host in ('師培中心', '教師發展中心'));

create or replace function public.admin_lg_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id   text := nullif(trim(coalesce(p ->> 'course_id', '')), '');
  v_old  text[];
  v_s    jsonb;
  v_i    integer := 0;
  v_sid  text;
  v_max  integer;
  v_cap  integer;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception '請填課程名稱'; end if;
  v_cap := case when coalesce(p ->> 'capacity', '') ~ '^\d+$' then (p ->> 'capacity')::integer else 0 end;
  if v_id is null then
    v_id := public.admin_next_course_id();
    insert into public.courses (course_id, title, created_by) values (v_id, trim(p ->> 'title'), coalesce(auth.jwt() ->> 'email', ''));
  elsif not exists (select 1 from public.courses where course_id = v_id) then
    raise exception '找不到課程：%', v_id;
  elsif exists (select 1 from public.courses where course_id = v_id and status = 'done') then
    raise exception '已結案的課程不能再修改';
  end if;
  update public.courses set
    title = trim(p ->> 'title'),
    host = case when p ->> 'host' in ('師培中心', '教師發展中心') then p ->> 'host' else host end,
    description = coalesce(p ->> 'description', ''),
    course_type = coalesce(nullif(p ->> 'course_type', ''), course_type),
    mode = coalesce(nullif(p ->> 'mode', ''), 'onsite'),
    venue = coalesce(p ->> 'venue', ''),
    online_url = coalesce(p ->> 'online_url', ''),
    organizer_email = coalesce(p ->> 'organizer_email', ''),
    capacity = v_cap,
    waitlist_on = coalesce((p ->> 'waitlist_on')::boolean, false),
    reg_open_at = public.wcp_from_tp(p ->> 'reg_open_at'),
    reg_close_at = public.wcp_from_tp(p ->> 'reg_close_at'),
    audience_rule = coalesce(p -> 'audience_rule', audience_rule),
    preconfirm_on = coalesce((p ->> 'preconfirm_on')::boolean, false),
    presurvey_questions = case when jsonb_typeof(p -> 'presurvey_questions') = 'array' then p -> 'presurvey_questions' else null end,
    grouping_on = coalesce((p ->> 'grouping_on')::boolean, false),
    cert_template_id = coalesce(p ->> 'cert_template_id', ''),
    cert_category = coalesce(p ->> 'cert_category', ''),
    cert_item = case when coalesce(p ->> 'cert_category', '') = '' then '' else coalesce(p ->> 'cert_item', '') end,
    cert_hours = case when coalesce(p ->> 'cert_hours', '') ~ '^\d+(\.\d+)?$' then (p ->> 'cert_hours')::numeric end
  where course_id = v_id;

  -- 單元依位置就地更新（保留單元編號，報名、簽到都還掛在原單元），多的新增、少的刪除
  select coalesce(array_agg(session_id order by seq), '{}') into v_old from public.sessions where course_id = v_id;
  if exists (select 1 from public.registration_sessions rs
              where rs.session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :])
                and exists (select 1 from public.registrations r where r.reg_id = rs.reg_id and r.status <> 'cancelled')) then
    raise exception '已有報名的單元不能刪除';
  end if;
  delete from public.sessions where session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :]);
  update public.sessions set seq = seq + 1000 where course_id = v_id;   -- 先避開 (course_id, seq) 重複
  select coalesce(max(substring(session_id from '-(\d+)$')::integer), 0) into v_max from public.sessions where course_id = v_id;
  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_i := v_i + 1;
    if v_i <= cardinality(v_old) then v_sid := v_old[v_i];
    else
      v_max := v_max + 1; v_sid := v_id || '-' || v_max;
      insert into public.sessions (session_id, course_id, seq) values (v_sid, v_id, 1000 + v_i + 500);
    end if;
    update public.sessions set
      seq = v_i,
      title = coalesce(v_s ->> 'title', ''),
      date = case when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (v_s ->> 'date')::date end,
      start_time = case when coalesce(v_s ->> 'start_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'start_time')::time end,
      end_time = case when coalesce(v_s ->> 'end_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'end_time')::time end,
      hours = case when coalesce(v_s ->> 'hours', '') ~ '^\d+(\.\d+)?$' then (v_s ->> 'hours')::numeric end,
      lecturer_ids = case when jsonb_typeof(v_s -> 'lecturer_ids') = 'array' then v_s -> 'lecturer_ids' else '[]'::jsonb end,
      venue = coalesce(v_s ->> 'venue', ''),
      online_url = coalesce(v_s ->> 'online_url', ''),
      materials_due_at = public.wcp_from_tp(v_s ->> 'materials_due_at'),
      survey_due_at = case when survey_due_custom then survey_due_at
                           when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
                           then ((v_s ->> 'date')::date + 7 + time '23:59') at time zone 'Asia/Taipei' end
    where session_id = v_sid;
  end loop;
  perform public.wcp_sync_course_lecturers(v_id);
  return jsonb_build_object('course_id', v_id);
end $$;

create or replace function public.admin_lg_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程：%', p_course; end if;
  return jsonb_build_object(
    'course', jsonb_build_object(
      'course_id', c.course_id, 'host', c.host, 'title', c.title, 'description', c.description, 'mode', c.mode, 'venue', c.venue,
      'online_url', c.online_url, 'organizer_email', c.organizer_email, 'capacity', c.capacity, 'waitlist_on', c.waitlist_on,
      'reg_open_at', public.wcp_tp(c.reg_open_at), 'reg_close_at', public.wcp_tp(c.reg_close_at),
      'audience_rule', coalesce(c.audience_rule, '{"job_categories": [], "units": []}'::jsonb),
      'preconfirm_on', c.preconfirm_on, 'presurvey_questions', c.presurvey_questions, 'grouping_on', c.grouping_on,
      'cert_template_id', c.cert_template_id, 'status', public.wcp_eff_status(c), 'saved_status', c.status,
      'created_by', c.created_by, 'created_at', public.wcp_tp(c.created_at), 'updated_at', public.wcp_tp(c.updated_at),
      'survey_due_at', public.wcp_tp(c.survey_due_at),
      'cert_category', c.cert_category, 'cert_item', c.cert_item, 'cert_hours', coalesce(to_jsonb(c.cert_hours), '""'::jsonb),
      'course_type', c.course_type, 'elearning_course_no', c.elearning_course_no, 'lecturers', c.lecturers),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'session_id', s.session_id, 'course_id', s.course_id, 'seq', s.seq, 'title', s.title,
        'date', coalesce(s.date::text, ''), 'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''),
        'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''), 'hours', coalesce(to_jsonb(s.hours), '""'::jsonb),
        'lecturer_ids', s.lecturer_ids, 'venue', s.venue, 'online_url', s.online_url,
        'materials_due_at', public.wcp_tp(s.materials_due_at), 'survey_due_at', public.wcp_tp(s.survey_due_at)) order by s.seq)
      from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'task_id', t.task_id, 'course_id', t.course_id, 'title', t.title, 'due_date', coalesce(t.due_date::text, ''),
        'done', t.done, 'done_at', public.wcp_tp(t.done_at), 'done_by', t.done_by, 'note', t.note) order by t.due_date nulls last, t.task_id)
      from public.tasks t where t.course_id = p_course), '[]'::jsonb));
end $$;

create or replace function public.open_courses()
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
