/* 學員課前確認單（出席確認）設定：每門課可調寄出天數（預設開課前 7 天 09:00）、回覆期限、逾期自動提醒（新期限隔日 17:00，只寄一次）、
   回覆「無法出席」時自動取消並遞補候補（預設關閉，只記錄由承辦人處理）、承辦人手動立即寄出與測試信 */

alter table public.courses add column if not exists pre_cfg jsonb not null default '{}'::jsonb;
alter table public.pre_confirms add column if not exists kept_at timestamptz;   -- 承辦人按「先保留」

-- 12/14（一）17:00
create or replace function public.wcp_md_dow(t timestamptz) returns text language sql stable set search_path = '' as $$
  select case when t is null then '' else
    to_char(t at time zone 'Asia/Taipei', 'FMMM/FMDD') || '（' ||
    (array['日', '一', '二', '三', '四', '五', '六'])[extract(dow from t at time zone 'Asia/Taipei')::int + 1] || '）' ||
    to_char(t at time zone 'Asia/Taipei', 'HH24:MI') end $$;

-- 寄出時間、回覆期限、提醒後的最後期限、第一單元開始
create or replace function public.wcp_pre_times(c public.courses, out send_at timestamptz, out due_at timestamptz, out due2_at timestamptz, out first_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare g jsonb := coalesce(c.pre_cfg, '{}'::jsonb); d date; v_days int;
begin
  first_at := public.wcp_first_start(c.course_id);
  if first_at is null then return; end if;
  d := (first_at at time zone 'Asia/Taipei')::date;
  v_days := case when g ->> 'days' in ('3', '5', '7') then (g ->> 'days')::int else 7 end;
  send_at := ((d - v_days) + time '09:00') at time zone 'Asia/Taipei';
  due_at := case when coalesce(g ->> 'due', '') ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$' then (replace(g ->> 'due', 'T', ' ')::timestamp) at time zone 'Asia/Taipei'
                 else ((d - 4) + time '17:00') at time zone 'Asia/Taipei' end;
  due2_at := (((due_at at time zone 'Asia/Taipei')::date + 1) + time '17:00') at time zone 'Asia/Taipei';
end $$;

create or replace function public.wcp_pre_cfg(c public.courses) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g jsonb := coalesce(c.pre_cfg, '{}'::jsonb); t record;
  f text := 'YYYY-MM-DD"T"HH24:MI';
begin
  select * into t from public.wcp_pre_times(c);
  return jsonb_build_object(
    'on', coalesce(c.preconfirm_on, false),
    'auto', coalesce((g ->> 'auto')::boolean, true),
    'days', case when g ->> 'days' in ('3', '5', '7') then (g ->> 'days')::int else 7 end,
    'remind', coalesce((g ->> 'remind')::boolean, true),
    'auto_wl', coalesce((g ->> 'auto_wl')::boolean, false),
    'due_set', coalesce(g ->> 'due', '') <> '',
    'send_at', coalesce(to_char(t.send_at at time zone 'Asia/Taipei', f), ''),
    'due_at', coalesce(to_char(t.due_at at time zone 'Asia/Taipei', f), ''),
    'due2_at', coalesce(to_char(t.due2_at at time zone 'Asia/Taipei', f), ''),
    'first_at', coalesce(to_char(t.first_at at time zone 'Asia/Taipei', f), ''),
    'send_txt', public.wcp_md_dow(t.send_at), 'due_txt', public.wcp_md_dow(t.due_at),
    'due2_txt', public.wcp_md_dow(t.due2_at), 'first_txt', public.wcp_md_dow(t.first_at),
    'send_past', t.send_at is not null and now() >= t.send_at,
    'due_past', t.due_at is not null and now() >= t.due_at,
    'started', t.first_at is not null and now() >= t.first_at);
end $$;

-- 每小時：①自動寄出（開課前 N 天 09:00 起，寄給還沒回覆的正取學員；之後才報名的人下一輪補寄）
--         ②逾期提醒（期限過後寄一次給「收過確認單、還沒回覆」的人）
create or replace function public.mail_schedule_preconfirm() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_m integer;
begin
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then return 0; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'auto'), 'queued', 'system'
    from public.courses c cross join lateral public.wcp_pre_times(c) t
    join public.registrations r on r.course_id = c.course_id and r.status = 'registered' and r.email <> ''
   where c.status in ('open', 'closed', 'running') and public.wcp_pre_needed(c)
     and coalesce((c.pre_cfg ->> 'auto')::boolean, true)
     and now() >= t.send_at and now() < t.first_at
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'remind', 'remind', true), 'queued', 'system'
    from public.courses c cross join lateral public.wcp_pre_times(c) t
    join public.registrations r on r.course_id = c.course_id and r.status = 'registered' and r.email <> ''
   where c.status in ('open', 'closed', 'running') and coalesce(c.preconfirm_on, false)
     and coalesce((c.pre_cfg ->> 'remind')::boolean, true)
     and now() >= t.due_at and now() < t.first_at
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
     and exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status = 'sent'
                  and coalesce(q.extra ->> 'ref', '') <> 'remind')
  on conflict do nothing;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end $$;
revoke all on function public.mail_schedule_preconfirm() from public, anon, authenticated;

-- 學員送出：選「無法出席」且這門課開了自動候補 → 取消報名並遞補（取消與轉正取通知照常自動寄）
create or replace function public.pre_submit(p_course text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; v jsonb; v_att boolean := coalesce((p ->> 'will_attend')::boolean, true);
  v_auto boolean := false; v_promo text;
begin
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  v := public.wcp_clean_answers(case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end, p -> 'answers', v_att);
  if jsonb_array_length(v -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下題目', 'details', v -> 'errs'); end if;
  insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at) values (r.reg_id, p_course, v_att, v -> 'answers', now())
    on conflict (reg_id) do update set will_attend = excluded.will_attend, answers = excluded.answers, submitted_at = now(), kept_at = null;
  if not v_att and coalesce(c.preconfirm_on, false) and coalesce((c.pre_cfg ->> 'auto_wl')::boolean, false)
     and now() < coalesce(public.wcp_first_start(p_course), 'infinity'::timestamptz) then
    perform 1 from public.courses where course_id = p_course for update;
    update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = '課前確認單回覆無法出席'
     where reg_id = r.reg_id and status = 'registered';
    if found then v_auto := true; v_promo := public.wcp_promote_next(r.course_id, r.job_category); end if;
  end if;
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()), 'auto_cancelled', v_auto);
end $$;

-- 填寫頁：加上回覆期限與是否自動候補（影響「無法出席」的說明文字）
create or replace function public.pre_form(p_course text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; p public.pre_confirms%rowtype; g jsonb;
begin
  if trim(coalesce(p_emp, '')) = '' or trim(coalesce(p_name, '')) = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名'); end if;
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  select * into p from public.pre_confirms where reg_id = r.reg_id;
  g := public.wcp_pre_cfg(c);
  return jsonb_build_object('ok', true, 'course_title', c.title, 'preconfirm_on', coalesce(c.preconfirm_on, false),
    'auto_wl', (g ->> 'auto_wl')::boolean, 'due_txt', case when (g ->> 'due_past')::boolean and (g ->> 'remind')::boolean then g ->> 'due2_txt' else g ->> 'due_txt' end,
    'questions', case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end,
    'will_attend', case when p.reg_id is null then null else to_jsonb(p.will_attend) end, 'answers', coalesce(p.answers, '{}'::jsonb),
    'submitted_at', coalesce(public.wcp_tp(p.submitted_at), ''),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''),
        'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
        'venue', coalesce(nullif(s.venue, ''), c.venue, '')) order by s.seq) from public.sessions s where s.course_id = c.course_id), '[]'::jsonb));
end $$;

/* ---------- 承辦人：設定面板 ---------- */
create or replace function public.admin_pre_info(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到這門課'; end if;
  return jsonb_build_object('cfg', public.wcp_pre_cfg(c), 'test_cc', coalesce(c.test_cc, ''),
    'mail_ready', exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> ''),
    'stats', (select jsonb_build_object(
        'reg', count(*),
        'yes', count(*) filter (where p.will_attend),
        'no', count(*) filter (where p.will_attend = false),
        'none', count(*) filter (where p.reg_id is null),
        'sent', count(*) filter (where exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status = 'sent')),
        'unsent', count(*) filter (where p.reg_id is null and r.email <> '' and not exists (select 1 from public.mail_queue q
                    where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status in ('queued', 'sending', 'sent', 'held'))),
        'reminded', count(*) filter (where exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm'
                    and q.extra ->> 'ref' = 'remind' and q.status = 'sent')))
      from public.registrations r left join public.pre_confirms p on p.reg_id = r.reg_id
      where r.course_id = p_course and r.status = 'registered'),
    'no_list', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'name', r.name, 'unit', coalesce(r.unit, ''),
        'at', public.wcp_md_dow(p.submitted_at), 'kept', p.kept_at is not null) order by p.submitted_at)
      from public.registrations r join public.pre_confirms p on p.reg_id = r.reg_id and p.will_attend = false
      where r.course_id = p_course and r.status = 'registered'), '[]'::jsonb),
    'waitlisted', (select count(*) from public.registrations r where r.course_id = p_course and r.status = 'waitlisted'));
end $$;

create or replace function public.admin_pre_cfg_set(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; g jsonb; k text; v_me text := lower(coalesce(auth.jwt() ->> 'email', '')); t record;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  g := coalesce(c.pre_cfg, '{}'::jsonb);
  for k in select jsonb_object_keys(coalesce(p, '{}'::jsonb)) loop
    if k in ('auto', 'remind', 'auto_wl') then
      if jsonb_typeof(p -> k) <> 'boolean' then raise exception '設定值不正確'; end if;
      g := g || jsonb_build_object(k, p -> k);
    elsif k = 'days' then
      if p ->> 'days' not in ('3', '5', '7') then raise exception '寄出天數只能選 7、5 或 3 天'; end if;
      g := g || jsonb_build_object('days', (p ->> 'days')::int);
    elsif k = 'due' then
      if coalesce(p ->> 'due', '') = '' then g := g - 'due';
      elsif (p ->> 'due') !~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$' then raise exception '回覆期限格式不正確';
      else g := g || jsonb_build_object('due', replace(p ->> 'due', ' ', 'T')); end if;
    elsif k = 'on' then
      if jsonb_typeof(p -> 'on') <> 'boolean' then raise exception '設定值不正確'; end if;
    else raise exception '不支援的設定：%', k;
    end if;
  end loop;
  c.pre_cfg := g;
  select * into t from public.wcp_pre_times(c);
  if g ? 'due' and t.first_at is not null and t.due_at >= t.first_at then raise exception '回覆期限要早於上課時間（%）', public.wcp_md_dow(t.first_at); end if;
  update public.courses set pre_cfg = g, preconfirm_on = case when p ? 'on' then (p ->> 'on')::boolean else preconfirm_on end
   where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_me, 'preconfirm.cfg', 'courses', p_course, null, p);
  return public.admin_pre_info(p_course);
end $$;

-- 立即寄出（給還沒寄過、還沒回覆的正取學員）／先寄測試信給我
create or replace function public.admin_pre_send(p_course text, p_test boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_n integer; v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到這門課'; end if;
  if p_test then
    if v_me = '' then raise exception '讀不到你的信箱，請重新登入'; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('preconfirm', null, p_course, v_me, '○○○', jsonb_build_object('test', true, 'cc', coalesce(c.test_cc, ''), 'ref', 'test'), 'queued', v_me);
    return jsonb_build_object('test', true, 'to', v_me, 'cc', coalesce(c.test_cc, ''));
  end if;
  if not coalesce(c.preconfirm_on, false) then raise exception '請先開啟這門課的課前確認單'; end if;
  if now() >= coalesce(public.wcp_first_start(p_course), 'infinity'::timestamptz) then raise exception '課程已開始，不再寄出'; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'auto'), 'queued', v_me
    from public.registrations r
   where r.course_id = p_course and r.status = 'registered' and r.email <> ''
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
     and not exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status in ('queued', 'sending', 'sent', 'held'))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '沒有需要寄出的人（都已寄過或已回覆）'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_me, 'preconfirm.send', 'courses', p_course, null, jsonb_build_object('count', v_n));
  return jsonb_build_object('queued', v_n);
end $$;

-- 先保留（無法出席，但暫不取消）
create or replace function public.admin_pre_keep(p_reg text, p_keep boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.pre_confirms set kept_at = case when p_keep then now() end where reg_id = p_reg;
  if not found then raise exception '找不到這筆回覆'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- 預覽用：課程資料加上課前確認單設定
create or replace function public.wcp_confirm_preview(p_course text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode, 'online_url', c.online_url,
                 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'description', c.description, 'confirm_mail', c.confirm_mail,
                 'pre', public.wcp_pre_cfg(c)) from public.courses c where c.course_id = p_course),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.sessions s where s.course_id = p_course), '[]'::jsonb)) $$;
revoke all on function public.wcp_confirm_preview(text) from public, anon, authenticated;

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
revoke all on function public.wcp_md_dow(timestamptz), public.wcp_pre_times(public.courses), public.wcp_pre_cfg(public.courses) from public, anon, authenticated;
revoke all on function public.admin_pre_info(text), public.admin_pre_cfg_set(text, jsonb), public.admin_pre_send(text, boolean), public.admin_pre_keep(text, boolean) from public, anon;
grant execute on function public.admin_pre_info(text), public.admin_pre_cfg_set(text, jsonb), public.admin_pre_send(text, boolean), public.admin_pre_keep(text, boolean) to authenticated;

-- 一鍵成真第二單元：開啟課前確認單；先不自動寄（開課前 7 天就是今天，避免一部署就寄出），回覆期限 12/14 17:00，逾期自動提醒，無法出席只記錄
update public.courses set preconfirm_on = true,
  pre_cfg = coalesce(pre_cfg, '{}'::jsonb) || '{"auto": false, "days": 7, "due": "2026-12-14T17:00", "remind": true, "auto_wl": false}'::jsonb
 where course_id = 'C2026-002' and coalesce(pre_cfg, '{}'::jsonb) = '{}'::jsonb;
