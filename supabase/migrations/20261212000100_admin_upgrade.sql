-- 總控台升級：首頁儀表板、名單強化、複製課程與變更紀錄、上課提醒與公告信

/* ---------- 上課提醒（課前 3 天、1 天，台灣時間 09:00 寄出）與公告信 ---------- */
alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice'));
alter table public.mail_settings add column remind_d3 boolean not null default true;
alter table public.mail_settings add column remind_d1 boolean not null default true;
-- 同一人同一場次同一種提醒只寄一次
create unique index mail_queue_reminder_once on public.mail_queue (reg_id, (extra ->> 'session_id'), (extra ->> 'days')) where kind = 'reminder';

create function public.mail_schedule_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s     public.mail_settings%rowtype;
  v_day date := (now() at time zone 'Asia/Taipei')::date;
  v_n   integer := 0;
  v_k   integer;
  d     integer;
begin
  select * into s from public.mail_settings where id = 1;
  if not (s.enabled and s.token_enc <> '') then return 0; end if;  -- 尚未開始寄送時不排提醒
  foreach d in array array[3, 1] loop
    if (d = 3 and not s.remind_d3) or (d = 1 and not s.remind_d1) then continue; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    select 'reminder', r.reg_id, r.course_id, r.email, r.name,
           jsonb_build_object('days', d, 'session_id', ss.session_id), 'queued', 'system'
      from public.sessions ss
      join public.courses c on c.course_id = ss.course_id and c.status in ('open', 'closed', 'running')
      join public.registration_sessions rs on rs.session_id = ss.session_id
      join public.registrations r on r.reg_id = rs.reg_id and r.status = 'registered' and r.email <> ''
     where ss.date = v_day + d
    on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end $$;
revoke all on function public.mail_schedule_reminders() from public, anon, authenticated;

create function public.admin_mail_settings_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.mail_settings set
    remind_d3 = coalesce((p ->> 'remind_d3')::boolean, remind_d3),
    remind_d1 = coalesce((p ->> 'remind_d1')::boolean, remind_d1)
  where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- 寄信設定頁總覽加上提醒設定
create or replace function public.admin_mail_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei';
begin
  perform public.admin_require();
  return (select jsonb_build_object(
      'linked', s.token_enc <> '', 'sender', s.sender, 'sender_name', s.sender_name, 'linked_at', s.linked_at,
      'token_ok_at', s.token_ok_at, 'token_error', s.token_error, 'token_error_at', s.token_error_at,
      'test_sent_at', s.test_sent_at, 'enabled', s.enabled, 'enabled_at', s.enabled_at,
      'remind_d3', s.remind_d3, 'remind_d1', s.remind_d1)
    from public.mail_settings s where s.id = 1) || jsonb_build_object(
      'sent_today', (select count(*) from public.mail_queue where status = 'sent' and sent_at >= v_today),
      'queued', (select count(*) from public.mail_queue where status in ('queued', 'sending')),
      'failed', (select count(*) from public.mail_queue where status = 'failed'),
      'held', (select count(*) from public.mail_queue where status = 'held'),
      'courses', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title) order by c.course_id desc)
                   from public.courses c where exists (select 1 from public.mail_queue q where q.course_id = c.course_id)), '[]'::jsonb));
end $$;

-- 公告信：寄給這門課的已報名者（可含候補）。主旨與內文由承辦人填寫
create function public.admin_send_notice(p_course text, p_subject text, p_body text, p_include_wait boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在寄信設定連結院內信箱並開始寄送';
  end if;
  if coalesce(trim(p_subject), '') = '' or coalesce(trim(p_body), '') = '' then raise exception '請填寫公告主旨與內容'; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'notice', r.reg_id, r.course_id, r.email, r.name,
         jsonb_build_object('subject', left(trim(p_subject), 80), 'body', left(trim(p_body), 3000)), 'queued', coalesce(auth.jwt() ->> 'email', '')
    from public.registrations r
   where r.course_id = p_course and r.email <> ''
     and (r.status = 'registered' or (p_include_wait and r.status = 'waitlisted'));
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '這門課目前沒有可寄送的報名者'; end if;
  return jsonb_build_object('ok', true, 'count', v_n);
end $$;

/* ---------- 首頁儀表板 ---------- */
create function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'Asia/Taipei')::date;
begin
  perform public.admin_require();
  return jsonb_build_object(
    'today', v_day,
    -- 近 30 天每天的報名數（不含之後取消的）
    'daily', (select jsonb_agg(jsonb_build_object('d', g.d::date, 'n', coalesce(x.n, 0), 'c', coalesce(x.c, 0)) order by g.d)
              from generate_series(v_day - 29, v_day, interval '1 day') as g(d)
              left join (select (created_at at time zone 'Asia/Taipei')::date d, count(*) filter (where status <> 'cancelled') n,
                                count(*) filter (where status = 'cancelled') c
                           from public.registrations where created_at >= (v_day - 29)::timestamp at time zone 'Asia/Taipei' group by 1) x on x.d = g.d::date),
    -- 接下來 45 天內有上課的課程
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title, 'status', c.status,
                  'date', s.date, 'start_time', to_char(s.start_time, 'HH24:MI'), 'capacity', c.capacity,
                  'reg_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')),
                  'wait_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'))
                  order by s.date, s.start_time)
                from public.sessions s join public.courses c on c.course_id = s.course_id
               where s.date between v_day and v_day + 45 and c.status <> 'cancelled'), '[]'::jsonb),
    -- 需要注意：快額滿、已額滿有候補、三天內截止、一週內開課還是草稿
    'alerts', coalesce((select jsonb_agg(a order by a ->> 'rank', a ->> 'title') from (
        select jsonb_build_object('rank', case when k.kind = 'draft_soon' then '1' when k.kind = 'closing' then '2' when k.kind = 'almost' then '3' else '4' end,
                 'kind', k.kind, 'course_id', k.course_id, 'title', k.title, 'text', k.text) a
        from (
          select 'almost' kind, c.course_id, c.title, '剩 ' || (c.capacity - n.reg) || ' 個名額（' || n.reg || '/' || c.capacity || '）' text
            from public.courses c cross join lateral (select count(*) reg from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')) n
           where c.status = 'open' and c.capacity > 0 and n.reg < c.capacity and c.capacity - n.reg <= greatest(3, ceil(c.capacity * 0.1))
          union all
          select 'waitlist', c.course_id, c.title, '已額滿，候補 ' || w.n || ' 人'
            from public.courses c cross join lateral (select count(*) n from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted') w
           where c.status in ('open', 'closed') and w.n > 0
          union all
          select 'closing', c.course_id, c.title, to_char(c.reg_close_at at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI') || ' 截止報名'
            from public.courses c where c.status = 'open' and c.reg_close_at between now() and now() + interval '3 days'
          union all
          select 'draft_soon', c.course_id, c.title, to_char(min(s.date), 'FMMM/FMDD') || ' 開課，還是草稿'
            from public.courses c join public.sessions s on s.course_id = c.course_id
           where c.status = 'draft' and s.date between v_day and v_day + 7 group by c.course_id, c.title
        ) k) t), '[]'::jsonb));
end $$;

/* ---------- 複製課程：內容、講師、場次（日期清空）複製成新的草稿 ---------- */
create function public.admin_copy_course(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id text;
  c    public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  v_id := public.admin_next_course_id();
  insert into public.courses (course_id, title, description, course_type, mode, venue, online_url, capacity, waitlist_on,
    cert_category, cert_item, cert_hours, elearning_course_no, lecturers, status, created_by)
  values (v_id, left(c.title || '（複製）', 120), c.description, c.course_type, c.mode, c.venue, c.online_url, c.capacity, c.waitlist_on,
    c.cert_category, c.cert_item, c.cert_hours, '', c.lecturers, 'draft', coalesce(auth.jwt() ->> 'email', ''));
  insert into public.sessions (session_id, course_id, seq, title, date, start_time, end_time, hours, venue)
  select v_id || '-' || s.seq, v_id, s.seq, s.title, null, s.start_time, s.end_time, s.hours, s.venue
    from public.sessions s where s.course_id = p_course;
  return jsonb_build_object('ok', true, 'course_id', v_id);
end $$;

/* ---------- 變更紀錄：這門課的課程、場次、報名異動 ---------- */
create function public.admin_course_audit(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'actor', a.actor, 'action', a.action, 'table', a.table_name,
            'record_id', a.record_id, 'before', a.before, 'after', a.after) order by a.log_id desc)
    from (select * from public.audit_log a
           where (a.table_name = 'courses' and a.record_id = p_course)
              or (a.table_name in ('sessions', 'registrations') and coalesce(a.after ->> 'course_id', a.before ->> 'course_id') = p_course)
           order by a.log_id desc limit 300) a), '[]'::jsonb);
end $$;

revoke all on function public.admin_mail_settings_set(jsonb), public.admin_send_notice(text, text, text, boolean),
  public.admin_dashboard(), public.admin_copy_course(text), public.admin_course_audit(text) from public, anon;
grant execute on function public.admin_mail_settings_set(jsonb), public.admin_send_notice(text, text, text, boolean),
  public.admin_dashboard(), public.admin_copy_course(text), public.admin_course_audit(text) to authenticated;

-- 我的報名：附上提醒設定（時間軸顯示「上課提醒」）
create or replace function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'remind_days', (select case when s.enabled and s.token_enc <> '' then
                      (case when s.remind_d3 then '[3]'::jsonb else '[]'::jsonb end) || (case when s.remind_d1 then '[1]'::jsonb else '[]'::jsonb end)
                    else '[]'::jsonb end from public.mail_settings s where s.id = 1),
    'mail_sent_at', (select max(q.sent_at) from public.mail_queue q
                      where q.reg_id = r.reg_id and q.status = 'sent' and q.kind in ('reg_ok', 'waitlist', 'promoted')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;

-- 排程：每天台灣時間 09:03 排入上課提醒
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-mail-reminders', '3 1 * * *', 'select public.mail_schedule_reminders()');
  end if;
end $$;
