-- 一鍵寄課前確認給講師（12/11）
-- 講師準備卡片「寄課前確認給講師」：選講師（預設＝尚未填寫）→ 先寄測試信給自己 → 寄出
-- 每位講師一封、只寄給本人（信裡是講師專屬連結）；同一位講師一天只寄一次；講師列顯示最近寄出時間
-- 不更動任何課前確認題目與已填答案

alter table public.mail_queue drop constraint if exists mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite', 'inquiry', 'alert', 'lec_prep'));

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
    if m.kind = 'lec_prep' then  -- 講師課前確認：列出這位講師負責的單元（沒有指定就列全部）
      return v || jsonb_build_object(
        'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                     'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = m.course_id),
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

create or replace function public.admin_lg_lec_dash(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', coalesce(l.title, ''), 'email', coalesce(l.email, ''),
      'sessions', x.seqs, 'units', x.units, 'key', l.access_key::text,
      'prep_custom', exists (select 1 from public.courses c where c.course_id = p_course and jsonb_typeof(c.prep_questions_by -> l.lecturer_id) = 'array' and jsonb_array_length(c.prep_questions_by -> l.lecturer_id) > 0),
      'prep_count', jsonb_array_length(public.wcp_prep_qs(p_course, l.lecturer_id)),
      'prep_done', p.lecturer_id is not null, 'prep_at', coalesce(public.wcp_tp(p.submitted_at), ''),
      'prep_mail_at', coalesce((select public.wcp_tp(max(coalesce(q.sent_at, q.created_at))) from public.mail_queue q
                       where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                         and coalesce(q.extra ->> 'test', '') <> 'true' and q.status in ('queued', 'sending', 'sent')), ''),
      'prep_answers', case when p.lecturer_id is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', q ->> 'id', 'section', coalesce(q ->> 'section', ''), 'text', q ->> 'text',
            'answer', case when jsonb_typeof(p.answers -> (q ->> 'id')) = 'array' then (select string_agg(a, '、') from jsonb_array_elements_text(p.answers -> (q ->> 'id')) a) else p.answers ->> (q ->> 'id') end) order by o)
          from jsonb_array_elements(public.wcp_prep_qs(p_course, l.lecturer_id)) with ordinality as t(q, o)
         where p.answers ? (q ->> 'id') and p.answers -> (q ->> 'id') not in ('""'::jsonb, '[]'::jsonb, 'null'::jsonb)), '[]'::jsonb) end,
      'materials', (select count(*) from public.materials m where m.course_id = p_course and m.uploaded_by = l.lecturer_id),
      'mats', coalesce((select jsonb_agg(jsonb_build_object('material_id', m.material_id, 'session_id', m.session_id, 'title', m.title, 'file_url', m.url, 'storage_path', m.storage_path,
            'kind', m.kind, 'visible_phase', m.visible_phase, 'uploaded_at', public.wcp_tp(m.uploaded_at)) order by m.uploaded_at)
          from public.materials m where m.course_id = p_course and m.uploaded_by = l.lecturer_id), '[]'::jsonb)) order by x.ord)
    from public.wcp_course_lecs(p_course) x join public.lecturers l on l.lecturer_id = x.lecturer_id
    left join public.lecturer_prep p on p.course_id = p_course and p.lecturer_id = l.lecturer_id), '[]'::jsonb);
end $$;

-- 寄出：p_test＝只寄一封測試信給目前登入的承辦人（內容以第一位選到的講師為例）
create function public.admin_lec_prep_send(p_course text, p_ids text[], p_test boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.courses%rowtype; l record; v_bad text[]; v_no text[] := '{}'; v_today text[] := '{}'; v_n int := 0;
  v_me text := lower(coalesce(auth.jwt() ->> 'email', '')); v_day date := (now() at time zone 'Asia/Taipei')::date; v_remind boolean;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  if c.status = 'draft' then raise exception '課程發布後，講師專屬連結才能使用；請先開放報名再寄'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception '請選擇要寄給哪些講師'; end if;
  select array_agg(i) into v_bad from unnest(p_ids) i where not exists (select 1 from public.wcp_course_lecs(p_course) x where x.lecturer_id = i);
  if v_bad is not null then raise exception '%', '不是這門課的講師：' || array_to_string(v_bad, '、'); end if;

  if p_test then
    if v_me = '' then raise exception '讀不到你的信箱，請重新登入'; end if;
    select * into l from public.lecturers where lecturer_id = p_ids[1];
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('lec_prep', null, p_course, v_me, l.name, jsonb_build_object('lecturer_id', l.lecturer_id, 'key', l.access_key::text, 'test', true), 'queued', v_me);
    return jsonb_build_object('test', true, 'to', v_me, 'sample', l.name);
  end if;

  for l in select x.* from public.lecturers x where x.lecturer_id = any(p_ids) order by array_position(p_ids, x.lecturer_id) loop
    if coalesce(trim(l.email), '') = '' then v_no := v_no || l.name; continue; end if;
    if exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                 and coalesce(q.extra ->> 'test', '') <> 'true' and q.status in ('queued', 'sending', 'sent')
                 and (q.created_at at time zone 'Asia/Taipei')::date = v_day) then
      v_today := v_today || l.name; continue;
    end if;
    v_remind := exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                          and coalesce(q.extra ->> 'test', '') <> 'true' and q.status = 'sent');
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('lec_prep', null, p_course, lower(trim(l.email)), l.name,
            jsonb_build_object('lecturer_id', l.lecturer_id, 'key', l.access_key::text, 'remind', v_remind), 'queued', v_me);
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    insert into public.audit_log (actor, action, table_name, record_id, before, after)
    values (v_me, 'lec_prep.send', 'courses', p_course, null, jsonb_build_object('count', v_n, 'lecturers', to_jsonb(p_ids)));
  end if;
  return jsonb_build_object('queued', v_n, 'no_email', to_jsonb(v_no), 'today', to_jsonb(v_today));
end $$;
revoke all on function public.admin_lec_prep_send(text, text[], boolean) from public, anon;
grant execute on function public.admin_lec_prep_send(text, text[], boolean) to authenticated;
