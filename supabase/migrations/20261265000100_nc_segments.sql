/* 12/14 寄信對象分組＋指定人員個別寄件（最多 10 位）：人群定義同一套算法 */
alter table public.notify_batches drop constraint if exists notify_batches_seg_check;
alter table public.notify_batches add constraint notify_batches_seg_check
  check (seg in ('todo', 'group', 'registered', 'waitlisted', 'att_yes', 'att_none', 'att_unsent', 'prereq', 'emps'));


-- 寄信對象（人群定義 12/14）：與總控台名單、分頁、下一步同一套算法
--   att_yes 會出席／att_none 已收到出席確認信還沒回覆／att_unsent 還沒收到出席確認信／prereq 線上課程未完成／emps 指定員工代號（最多 10 位）
create or replace function public.wcp_nc_recipients(p_course text, p_seg text, p_lists text[])
returns table (emp_id text, name text, email text, reg_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_seg in ('registered', 'waitlisted') then
    return query select g.emp_id, g.name, g.email, g.reg_id from public.registrations g
      where g.course_id = p_course and g.status = p_seg and g.email <> '' order by g.created_at;
    return;
  end if;
  if p_seg in ('att_yes', 'att_none', 'att_unsent') then
    return query select g.emp_id, g.name, g.email, g.reg_id from public.registrations g
      where g.course_id = p_course and g.status = 'registered' and g.email <> ''
        and case p_seg
              when 'att_yes' then exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null and x.will_attend)
              else not exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null)
                   and (exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'preconfirm' and q.status = 'sent') = (p_seg = 'att_none'))
            end
      order by g.created_at;
    return;
  end if;
  if p_seg = 'prereq' then
    return query select g.emp_id, g.name, g.email, g.reg_id from public.registrations g
      join public.prereq_status ps on ps.reg_id = g.reg_id and not ps.done
      where g.course_id = p_course and g.status = 'registered' and g.email <> '' order by g.created_at;
    return;
  end if;
  if p_seg = 'emps' then
    return query select s.emp_id, s.name, lower(s.email),
        (select g.reg_id from public.registrations g where g.course_id = p_course and g.emp_id = s.emp_id and g.status <> 'cancelled' limit 1)
      from public.staff s
      where s.active and s.email <> '' and s.emp_id in (select public.wcp_norm_emp(x) from unnest(coalesce(p_lists, '{}')) x)
      order by s.emp_id;
    return;
  end if;
  if p_seg = 'group' and cardinality(coalesce(p_lists, '{}')) = 0 then return; end if;
  return query
    select s.emp_id, s.name, s.email, null::text
      from public.wcp_nc_base(p_course, case when p_seg = 'group' then p_lists else '{}'::text[] end) b
      join public.staff s on s.emp_id = b.emp_id and s.active and s.email <> ''
     where not exists (select 1 from public.registrations g where g.course_id = p_course and g.emp_id = s.emp_id and g.status <> 'cancelled')
       and (public.wcp_screen(p_course, s.emp_id) ->> 'verdict') <> 'block'
     order by s.emp_id;
end $$;
revoke all on function public.wcp_nc_recipients(text, text, text[]) from public, anon, authenticated;

-- 指定人員：輸入員工代號，帶出姓名、單位、信箱與報名狀態（不寄信）
create or replace function public.admin_nc_emp_lookup(p_course text, p_emps text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if cardinality(coalesce(p_emps, '{}')) > 10 then raise exception '一次最多 10 位'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('input', x.raw, 'emp_id', x.emp, 'found', s.emp_id is not null and s.active,
      'name', s.name, 'unit', s.unit, 'email', lower(coalesce(s.email, '')),
      'reg', (select jsonb_build_object('status', g.status, 'waitlist_no', g.waitlist_no) from public.registrations g
                where g.course_id = p_course and g.emp_id = x.emp and g.status <> 'cancelled' limit 1)) order by x.ord)
    from (select raw, public.wcp_norm_emp(raw) emp, ord from unnest(p_emps) with ordinality u(raw, ord)) x
    left join public.staff s on s.emp_id = x.emp), '[]'::jsonb);
end $$;
revoke all on function public.admin_nc_emp_lookup(text, text[]) from public, anon;
grant execute on function public.admin_nc_emp_lookup(text, text[]) to authenticated;

create or replace function public.admin_nc_send(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c        public.courses%rowtype;
  v_seg    text := coalesce(p ->> 'seg', '');
  v_lists  text[];
  v_kind   text;
  v_at     timestamptz;
  v_remind boolean := false;
  v_batch  bigint;
  v_n      integer;
  v_by     text := coalesce(auth.jwt() ->> 'email', '');
  v_label  text;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p ->> 'course_id';
  if not found then raise exception '找不到這門課'; end if;
  if v_seg not in ('todo', 'group', 'registered', 'waitlisted', 'att_yes', 'att_none', 'att_unsent', 'prereq', 'emps') then raise exception '請選擇寄給誰'; end if;
  select coalesce(array_agg(x), '{}') into v_lists
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'lists') = 'array' then p -> 'lists' else '[]'::jsonb end) x;
  if v_seg = 'emps' and (cardinality(v_lists) = 0 or cardinality(v_lists) > 10) then raise exception '指定人員一次 1～10 位'; end if;
  v_kind := case when v_seg in ('todo', 'group') then 'invite' else 'notice' end;
  if v_kind = 'invite' then
    if c.status <> 'open' then raise exception '這門課還沒開放報名（狀態需為「報名中」）才能寄開課通知'; end if;
    if c.reg_close_at is not null and c.reg_close_at < now() then raise exception '這門課已過報名截止時間'; end if;
    v_remind := exists (select 1 from public.notify_batches b where b.course_id = c.course_id and b.kind = 'invite' and b.state <> 'cancelled');
  elsif coalesce(trim(p ->> 'subject'), '') = '' then
    raise exception '請填寫主旨';
  end if;
  if coalesce(p ->> 'at', '') <> '' then
    v_at := (p ->> 'at')::timestamptz;
    if v_at < now() - interval '5 minutes' then raise exception '指定的寄送時間已經過了'; end if;
    if v_at > now() + interval '60 days' then raise exception '寄送時間最多只能排在 60 天內'; end if;
  end if;
  v_label := case v_seg when 'todo' then '上課族群・還沒報名' when 'group' then array_to_string(v_lists, '・') || '・還沒報名'
                        when 'registered' then '正取' when 'waitlisted' then '候補'
                        when 'att_yes' then '出席確認・會出席' when 'att_none' then '出席確認・未回覆' when 'att_unsent' then '出席確認・尚未寄出'
                        when 'prereq' then '線上課程未完成' else '指定人員（' || cardinality(v_lists) || ' 位）' end;

  insert into public.notify_batches (kind, course_id, seg, seg_label, lists, remind, subject, msg, body, start_at, created_by)
  values (v_kind, c.course_id, v_seg, v_label, v_lists, v_remind, left(trim(coalesce(p ->> 'subject', '')), 120),
          left(trim(coalesce(p ->> 'msg', '')), 2000), left(trim(coalesce(p ->> 'body', '')), 6000), coalesce(v_at, now()), v_by)
  returning batch_id into v_batch;

  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, emp_id, extra, status, next_at, created_by, batch_id, bulk)
  select v_kind, t.reg_id, c.course_id, lower(trim(t.email)), t.name, t.emp_id,
         case when v_kind = 'invite'
           then jsonb_build_object('remind', v_remind, 'subject', left(trim(coalesce(p ->> 'subject', '')), 120),
                                   'msg', left(trim(coalesce(p ->> 'msg', '')), 2000), 'lead', left(trim(coalesce(p ->> 'body', '')), 6000))
           else jsonb_build_object('subject', left(trim(p ->> 'subject'), 120),
                                   'body', left(trim(coalesce(nullif(p ->> 'body', ''), p ->> 'msg', '')), 6000),
                                   'raw', coalesce(trim(p ->> 'body'), '') <> '') end,
         'queued', coalesce(v_at, now()), v_by, v_batch, true
    from public.wcp_nc_recipients(c.course_id, v_seg, v_lists) t
   where v_kind <> 'invite' or not exists (select 1 from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id
                        and q.emp_id = t.emp_id and q.status in ('queued', 'sending', 'held'));  -- 同一人已有還沒寄出的同類通知就不重複排
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '這群人目前沒有可寄送的對象'; end if;
  update public.notify_batches set total = v_n where batch_id = v_batch;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'notify.send', 'notify_batches', v_batch::text, null,
          jsonb_build_object('course_id', c.course_id, 'kind', v_kind, 'seg', v_label, 'count', v_n, 'at', coalesce(v_at, now())));
  return jsonb_build_object('ok', true, 'batch_id', v_batch, 'count', v_n, 'kind', v_kind, 'remind', v_remind,
                            'minutes', ceil(v_n / 20.0));
end $$;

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
    if m.kind in ('reg_confirm', 'preconfirm') then  -- 報名確認信／課前確認單的測試信：沒有報名紀錄，列出課程全部單元
      return v || jsonb_build_object(
        'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode, 'online_url', c.online_url,
                     'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'description', c.description, 'confirm_mail', c.confirm_mail, 'pre', public.wcp_pre_cfg(c)) from public.courses c where c.course_id = m.course_id),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                     'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
                   from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
    end if;
    if m.kind = 'notice' then  -- 指定人員（還沒報名的人）收到的自訂通知：帶課程與單元資訊
      return v || jsonb_build_object('course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = m.course_id),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                     'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
                   from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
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
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'mail_content', c.mail_content,
                 'description', c.description, 'confirm_mail', c.confirm_mail, 'pre', public.wcp_pre_cfg(c))
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;
