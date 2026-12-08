-- 課後問卷填寫期間：承辦人可為整個單元設定開放與截止時間
-- 預設：單元開始時開放、上課日 +7 天 23:59 截止；設定過截止時間的單元，改上課日期時不再自動重算
alter table public.sessions add column survey_open_at timestamptz;          -- 空白＝單元開始時開放
alter table public.sessions add column survey_due_custom boolean not null default false;

create or replace function public.sessions_survey_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.survey_questions is null then new.survey_questions := (select questions from public.survey_templates where is_default limit 1); end if;
  if new.date is not null and (tg_op = 'INSERT' or (new.date is distinct from old.date and not new.survey_due_custom)) then
    new.survey_due_at := ((new.date + 7) + time '23:59') at time zone 'Asia/Taipei';
  end if;
  return new;
end $$;

create or replace function public.wcp_sv_who(p_session text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; a public.attendance%rowtype;
  v_emp text := public.wcp_norm_emp(p_emp); v_name text := trim(coalesce(p_name, '')); v_first text;
begin
  if v_emp = '' or v_name = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名', 'details', jsonb_build_array('請填員工代號與姓名')); end if;
  select name into v_first from public.registrations where emp_id = v_emp order by created_at limit 1;
  if v_first is not null and public.wcp_norm_name(v_first) <> public.wcp_norm_name(v_name) then
    return jsonb_build_object('ok', false, 'code', 'ID_MISMATCH', 'message', '員工代號與姓名不符，請洽承辦人');
  end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  if s.session_id is null or c.course_id is null or c.status in ('draft', 'cancelled') then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這個單元'); end if;
  select * into r from public.registrations where course_id = c.course_id and emp_id = v_emp and status = 'registered';
  if r.reg_id is not null then select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id; end if;
  if a.att_id is null or not (a.check_in_at is not null or a.qualified) then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE', 'message', '只有簽到這個單元的學員可以填寫');
  end if;
  if coalesce(s.survey_open_at, public.wcp_s_start(s)) is not null and now() < coalesce(s.survey_open_at, public.wcp_s_start(s)) then
    return jsonb_build_object('ok', false, 'code', 'NOT_OPEN', 'message', '問卷將於 ' || public.wcp_tp(coalesce(s.survey_open_at, public.wcp_s_start(s))) || ' 開放填寫');
  end if;
  return jsonb_build_object('ok', true, 'reg_id', r.reg_id, 'due', public.wcp_sv_due(s, a));
end $$;

create or replace function public.admin_lg_survey_raw(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  select * into c from public.courses where course_id = s.course_id;
  return jsonb_build_object(
    'session', jsonb_build_object('session_id', s.session_id, 'course_id', c.course_id, 'course_title', c.title, 'seq', s.seq, 'title', s.title,
      'date', coalesce(s.date::text, ''), 'due_at', public.wcp_tp(s.survey_due_at), 'open_at', public.wcp_tp(coalesce(s.survey_open_at, public.wcp_s_start(s))), 'open_custom', s.survey_open_at is not null, 'questions', coalesce(s.survey_questions, '[]'::jsonb),
      'version', s.survey_version, 'history', s.survey_history, 'denom', s.survey_denom, 'remind_last', s.survey_remind_last,
      'template_id', 'T1'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', x.session_id, 'seq', x.seq, 'title', x.title, 'date', coalesce(x.date::text, '')) order by x.seq)
      from public.sessions x where x.course_id = c.course_id), '[]'::jsonb),
    'regs', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'email', r.email, 'status', r.status,
        'in_unit', public.wcp_in_unit(r.reg_id, s.session_id),
        'checked', exists (select 1 from public.attendance a where a.att_id = s.session_id || '|' || r.reg_id and (a.check_in_at is not null or a.qualified))))
      from public.registrations r where r.course_id = c.course_id), '[]'::jsonb),
    'responses', coalesce((select jsonb_agg(jsonb_build_object('response_id', v.response_id, 'reg_id', v.reg_id, 'survey_version', v.survey_version,
        'answers', v.answers, 'tags', v.tags, 'submitted_at', public.wcp_tp(v.submitted_at)) order by v.submitted_at)
      from public.survey_responses v where v.session_id = s.session_id), '[]'::jsonb));
end $$;

create or replace function public.mail_schedule_surveys() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; v_k integer; v_on boolean;
begin
  select enabled and token_enc <> '' into v_on from public.mail_settings where id = 1;
  if not coalesce(v_on, false) then return 0; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by, next_at)
  select 'survey', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('session_id', s.session_id, 'due', public.wcp_tp(public.wcp_sv_due(s, a))), 'queued', 'system',
         greatest(now(), (s.date + time '18:00') at time zone 'Asia/Taipei', coalesce(s.survey_open_at, now()))
    from public.sessions s
    join public.courses c on c.course_id = s.course_id and c.status not in ('draft', 'cancelled')
    join public.attendance a on a.session_id = s.session_id and (a.check_in_at is not null or a.qualified)
    join public.registrations r on r.reg_id = a.reg_id and r.status = 'registered' and r.email <> ''
   where public.wcp_s_end(s) <= now() and now() >= coalesce(s.survey_open_at, public.wcp_s_end(s)) and s.date >= (now() at time zone 'Asia/Taipei')::date - 60
     and (public.wcp_sv_due(s, a) is null or now() < public.wcp_sv_due(s, a))
     and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || r.reg_id)
  on conflict do nothing;
  get diagnostics v_k = row_count; v_n := v_n + v_k;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by, next_at)
  select 'survey_nag', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('session_id', s.session_id, 'due', public.wcp_tp(public.wcp_sv_due(s, a))), 'queued', 'system',
         greatest(now(), ((public.wcp_sv_due(s, a) at time zone 'Asia/Taipei')::date - 2 + time '09:00') at time zone 'Asia/Taipei')
    from public.sessions s
    join public.courses c on c.course_id = s.course_id and c.status not in ('draft', 'cancelled')
    join public.attendance a on a.session_id = s.session_id and (a.check_in_at is not null or a.qualified)
    join public.registrations r on r.reg_id = a.reg_id and r.status = 'registered' and r.email <> ''
   where public.wcp_sv_due(s, a) is not null
     and (public.wcp_sv_due(s, a) at time zone 'Asia/Taipei')::date - 2 = (now() at time zone 'Asia/Taipei')::date
     and now() < public.wcp_sv_due(s, a)
     and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || r.reg_id)
  on conflict do nothing;
  get diagnostics v_k = row_count; v_n := v_n + v_k;
  return v_n;
end $$;

-- 儲存課程時，承辦人設定過的問卷截止時間不重算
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

create function public.admin_lg_survey_window(p_session text, p_open text, p_due text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; v_open timestamptz := public.wcp_from_tp(p_open); v_due timestamptz := public.wcp_from_tp(p_due);
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session for update;
  if not found then raise exception '找不到這個單元'; end if;
  if v_due is null then raise exception '資料有誤：請填截止時間'; end if;
  if v_open is not null and v_due <= v_open then raise exception '資料有誤：截止時間要晚於開放時間'; end if;
  update public.sessions set survey_open_at = v_open, survey_due_at = v_due, survey_due_custom = true where session_id = p_session;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'survey.window', 'sessions', p_session,
          jsonb_build_object('open', s.survey_open_at, 'due', s.survey_due_at), jsonb_build_object('open', v_open, 'due', v_due));
  return jsonb_build_object('open_at', public.wcp_tp(coalesce(v_open, public.wcp_s_start(s))), 'due_at', public.wcp_tp(v_due));
end $$;
revoke all on function public.admin_lg_survey_window(text, text, text) from public, anon;
grant execute on function public.admin_lg_survey_window(text, text, text) to authenticated;
