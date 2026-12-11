-- 講師課前確認信：承辦人在預覽框直接修改開頭、補充、結尾（12/11）
-- 每門課一份（courses.lec_mail），寄給這門課所有講師的信都套用；空白＝用系統預設文字
alter table public.courses add column if not exists lec_mail jsonb;

create function public.admin_lec_mail_set(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v jsonb := '{}'::jsonb; k text; x text;
begin
  perform public.admin_require();
  if p is not null and jsonb_typeof(p) <> 'object' then raise exception '內容格式不正確'; end if;
  select lec_mail into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  foreach k in array array['lead', 'extra', 'note'] loop
    x := trim(coalesce(p ->> k, ''));
    if length(x) > (case k when 'note' then 400 else 1500 end) then raise exception '%', (case k when 'lead' then '開頭說明' when 'extra' then '補充說明' else '結尾提醒' end) || '太長，請精簡'; end if;
    if x <> '' then v := v || jsonb_build_object(k, x); end if;
  end loop;
  if v = '{}'::jsonb then v := null; end if;
  update public.courses set lec_mail = v where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.lec_mail', 'courses', p_course, jsonb_build_object('lec_mail', v_old), jsonb_build_object('lec_mail', v));
  return coalesce(v, '{}'::jsonb);
end $$;
revoke all on function public.admin_lec_mail_set(text, jsonb) from public, anon;
grant execute on function public.admin_lec_mail_set(text, jsonb) to authenticated;

create or replace function public.wcp_mail_data(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.mail_queue%rowtype;
  r public.registrations%rowtype;
  v jsonb;
begin
  select * into m from public.mail_queue where mail_id = p_id;
  if not found then return null; end if;
  v := jsonb_build_object('mail_id', m.mail_id, 'kind', m.kind, 'to_email', m.to_email, 'to_name', m.to_name,
                          'extra', m.extra, 'attempts', m.attempts, 'reg_id', m.reg_id, 'emp_id', m.emp_id);
  if m.kind = 'invite' then
    return v || jsonb_build_object(
      'registered', exists (select 1 from public.registrations g where g.course_id = m.course_id and g.emp_id = m.emp_id and g.status <> 'cancelled'),
      'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                   'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'status', c.status,
                   'capacity', c.capacity, 'quota', case when public.wcp_quota_on(coalesce(c.audience_rule, '{}'::jsonb)) then c.audience_rule -> 'quota' end,
                   'reg_close_at', to_char(c.reg_close_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'),
                   'closed', c.reg_close_at is not null and c.reg_close_at < now(), 'mail_content', c.mail_content)
                 from public.courses c where c.course_id = m.course_id),
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                   'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                   'venue', s.venue) order by s.date nulls last, s.seq)
                 from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
  end if;
  if m.reg_id is null then
    if m.kind = 'lec_prep' then  -- 講師課前確認：列出這位講師負責的單元（沒有指定就列全部）；lec_mail＝承辦人自訂文字
      return v || jsonb_build_object(
        'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                     'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'lec_mail', c.lec_mail) from public.courses c where c.course_id = m.course_id),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                     'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                     'venue', s.venue) order by s.date nulls last, s.seq)
                   from public.sessions s where s.course_id = m.course_id
                    and (s.lecturer_ids ? (m.extra ->> 'lecturer_id')
                         or not exists (select 1 from public.sessions z where z.course_id = m.course_id and z.lecturer_ids ? (m.extra ->> 'lecturer_id')))), '[]'::jsonb));
    end if;
    if m.kind = 'thanks' then
      return v || jsonb_build_object('course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = m.course_id), 'sessions', '[]'::jsonb);
    end if;
    return v;
  end if;
  select * into r from public.registrations where reg_id = m.reg_id;
  return v || jsonb_build_object(
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email, 'emp_id', r.emp_id,
    'survey_done', m.kind in ('survey', 'survey_nag') and exists (select 1 from public.survey_responses x where x.response_id = (m.extra ->> 'session_id') || '|' || r.reg_id),
    'pre_done', m.kind = 'preconfirm' and exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id),
    'started', m.kind = 'preconfirm' and coalesce(now() >= public.wcp_first_start(r.course_id), false),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'mail_content', c.mail_content)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

create or replace function public.wcp_lec_prep_preview(p_course text, p_lid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.lecturers%rowtype;
begin
  select x.* into l from public.lecturers x join public.wcp_course_lecs(p_course) c on c.lecturer_id = x.lecturer_id where x.lecturer_id = p_lid;
  if l.lecturer_id is null then return null; end if;
  return jsonb_build_object(
    'to_name', l.name, 'to_email', coalesce(l.email, ''),
    'remind', exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                        and coalesce(q.extra ->> 'test', '') <> 'true' and q.status = 'sent'),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'lec_mail', c.lec_mail) from public.courses c where c.course_id = p_course),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.sessions s where s.course_id = p_course
                and (s.lecturer_ids ? l.lecturer_id
                     or not exists (select 1 from public.sessions z where z.course_id = p_course and z.lecturer_ids ? l.lecturer_id))), '[]'::jsonb));
end $$;
