-- 簽到、簽退、當日看板、出席與時數（沿用舊系統 CheckinService／LiveService 的規則）
-- - 投影 QR：每 30 秒換一次的權杖（單元＋簽到／簽退＋時間窗，以平台密鑰雜湊），前一個時間窗也接受（共約 60 秒）
-- - 可簽到：開始前 30 分鐘～結束；可簽退：開始～結束後 60 分鐘
-- - 在場分鐘 = min(簽退, 表定結束) − max(簽到, 表定開始)；達表定 80% 才算出席（qualified）
-- - 沒報名這個單元的人掃碼：可現場報名並簽到（10 分鐘內有效的現場報名券，不受名額限制，不寄報名成功信）
-- - 候補者到場簽到：直接轉為正取

create table public.app_secrets (name text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
insert into public.app_secrets values ('checkin', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

create table public.attendance (
  att_id          text primary key,                 -- session_id|reg_id
  course_id       text not null references public.courses (course_id) on delete cascade,
  session_id      text not null references public.sessions (session_id) on delete cascade,
  reg_id          text not null references public.registrations (reg_id) on delete cascade,
  check_in_at     timestamptz,
  check_in_by     text not null default '',
  check_out_at    timestamptz,
  check_out_by    text not null default '',
  check_out_note  text not null default '',
  minutes_present integer,
  qualified       boolean not null default false,
  source          text not null default 'qr' check (source in ('qr', 'walkin', 'manual', 'teams', 'video')),
  updated_at      timestamptz not null default now()
);
create index attendance_session_idx on public.attendance (session_id);
create index attendance_course_idx on public.attendance (course_id);
alter table public.attendance enable row level security;
revoke all on public.attendance from anon, authenticated;
create trigger attendance_touch before update on public.attendance for each row execute function public.touch_updated_at();

-- 稽核紀錄的編號欄也認得出席紀錄
create or replace function public.audit_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := coalesce(nullif(auth.jwt() ->> 'email', ''), 'system');
  v_id    text;
begin
  v_id := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end
          ->> (case tg_table_name when 'courses' then 'course_id' when 'sessions' then 'session_id' when 'attendance' then 'att_id' else 'reg_id' end);
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_actor, lower(tg_op), tg_table_name, coalesce(v_id, ''),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger attendance_audit after insert or update or delete on public.attendance for each row execute function public.audit_changes();

/* ---------- 時間與規則 ---------- */
create function public.wcp_s_start(s public.sessions) returns timestamptz language sql stable set search_path = '' as $$
  select case when s.date is not null and s.start_time is not null then (s.date + s.start_time) at time zone 'Asia/Taipei' end $$;
create function public.wcp_s_end(s public.sessions) returns timestamptz language sql stable set search_path = '' as $$
  select case when s.date is not null and s.end_time is not null then (s.date + s.end_time) at time zone 'Asia/Taipei' end $$;
create function public.wcp_minutes(s public.sessions, p_in timestamptz, p_out timestamptz) returns integer
language sql stable set search_path = '' as $$
  select case when p_in is null or p_out is null or public.wcp_s_start(s) is null or public.wcp_s_end(s) is null then 0
    else greatest(0, floor(extract(epoch from (least(date_trunc('minute', p_out), public.wcp_s_end(s)) - greatest(date_trunc('minute', p_in), public.wcp_s_start(s)))) / 60))::integer end $$;
create function public.wcp_qualified(s public.sessions, p_min integer) returns boolean language sql stable set search_path = '' as $$
  select coalesce(extract(epoch from public.wcp_s_end(s) - public.wcp_s_start(s)) / 60 > 0
    and p_min >= 0.8 * extract(epoch from public.wcp_s_end(s) - public.wcp_s_start(s)) / 60, false) $$;
-- 'HH:mm' 時間（當天）→ timestamptz
create function public.wcp_at(s public.sessions, p_hm text) returns timestamptz language sql stable set search_path = '' as $$
  select case when s.date is not null and p_hm ~ '^([01]\d|2[0-3]):[0-5]\d$' then (s.date + p_hm::time) at time zone 'Asia/Taipei' end $$;

-- QR 權杖：sha256(密鑰|單元|模式|時間窗) 的 base64url 前 10 碼
create function public.wcp_ck_token(p_session text, p_mode text, p_win bigint) returns text
language sql stable security definer set search_path = '' as $$
  select left(translate(encode(sha256(convert_to((select value from public.app_secrets where name = 'checkin') || '|' || p_session || '|' || p_mode || '|' || p_win, 'UTF8')), 'base64'), '+/=', '-_'), 10) $$;
create function public.wcp_ck_win() returns bigint language sql stable set search_path = '' as $$
  select floor(extract(epoch from now()) / 30)::bigint $$;
create function public.wcp_ck_token_ok(p_session text, p_mode text, p_tok text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_tok, '') <> '' and p_tok in (public.wcp_ck_token(p_session, p_mode, public.wcp_ck_win()), public.wcp_ck_token(p_session, p_mode, public.wcp_ck_win() - 1)) $$;
-- 現場報名券：W毫秒.雜湊16碼，綁定此人、此單元，10 分鐘內有效
create function public.wcp_ck_ticket(p_session text, p_emp text, p_ms bigint) returns text
language sql stable security definer set search_path = '' as $$
  select 'W' || p_ms || '.' || left(translate(encode(sha256(convert_to((select value from public.app_secrets where name = 'checkin') || '|walkin|' || p_session || '|' || p_emp || '|' || p_ms, 'UTF8')), 'base64'), '+/=', '-_'), 16) $$;
create function public.wcp_ck_ticket_ok(p_session text, p_emp text, p_t text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare m text[]; v_ms bigint; v_now bigint := floor(extract(epoch from now()) * 1000)::bigint;
begin
  m := regexp_match(coalesce(p_t, ''), '^W(\d+)\.([A-Za-z0-9_-]{16})$');
  if m is null then return false; end if;
  v_ms := m[1]::bigint;
  return v_now >= v_ms - 5000 and v_now - v_ms <= 600000 and public.wcp_ck_ticket(p_session, p_emp, v_ms) = p_t;
end $$;

revoke all on function public.wcp_s_start(public.sessions), public.wcp_s_end(public.sessions), public.wcp_minutes(public.sessions, timestamptz, timestamptz),
  public.wcp_qualified(public.sessions, integer), public.wcp_at(public.sessions, text), public.wcp_ck_token(text, text, bigint), public.wcp_ck_win(),
  public.wcp_ck_token_ok(text, text, text), public.wcp_ck_ticket(text, text, bigint), public.wcp_ck_ticket_ok(text, text, text) from public, anon, authenticated;

-- 這位學員有報這個單元嗎（沒有指定單元＝全部單元）
create function public.wcp_in_unit(p_reg text, p_session text) returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.registration_sessions where reg_id = p_reg)
      or exists (select 1 from public.registration_sessions where reg_id = p_reg and session_id = p_session) $$;
revoke all on function public.wcp_in_unit(text, text) from public, anon, authenticated;

-- 寫入簽到（已簽到回 already）
create function public.wcp_write_checkin(s public.sessions, r public.registrations, p_by text, p_source text, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attendance%rowtype; v_id text := s.session_id || '|' || r.reg_id; v_at timestamptz := coalesce(p_at, date_trunc('minute', now()));
begin
  select * into a from public.attendance where att_id = v_id for update;
  if found and a.check_in_at is not null then
    return jsonb_build_object('result', 'already', 'check_in_at', public.wcp_tp(a.check_in_at), 'check_out_at', public.wcp_tp(a.check_out_at));
  end if;
  insert into public.attendance (att_id, course_id, session_id, reg_id, check_in_at, check_in_by, source)
  values (v_id, s.course_id, s.session_id, r.reg_id, v_at, p_by, p_source)
  on conflict (att_id) do update set check_in_at = excluded.check_in_at, check_in_by = excluded.check_in_by, source = excluded.source,
    check_out_at = null, check_out_by = '', check_out_note = '', minutes_present = null, qualified = false;
  return jsonb_build_object('result', 'checked_in', 'check_in_at', public.wcp_tp(v_at), 'group_no', coalesce(r.group_no::text, ''),
    'course_title', (select title from public.courses where course_id = s.course_id), 'session_title', coalesce(nullif(s.title, ''), '第 ' || s.seq || ' 單元'));
end $$;
-- 寫入簽退並計算在場分鐘、是否達標
create function public.wcp_write_checkout(s public.sessions, p_att text, p_out timestamptz, p_by text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.attendance%rowtype; v_min integer; v_q boolean;
begin
  select * into a from public.attendance where att_id = p_att for update;
  v_min := public.wcp_minutes(s, a.check_in_at, p_out); v_q := public.wcp_qualified(s, v_min);
  update public.attendance set check_out_at = p_out, check_out_by = p_by, check_out_note = coalesce(p_note, ''), minutes_present = v_min, qualified = v_q
   where att_id = p_att;
  return jsonb_build_object('result', 'checked_out', 'check_out_at', public.wcp_tp(p_out), 'minutes_present', v_min, 'qualified', v_q);
end $$;
revoke all on function public.wcp_write_checkin(public.sessions, public.registrations, text, text, timestamptz),
  public.wcp_write_checkout(public.sessions, text, timestamptz, text, text) from public, anon, authenticated;

/* ---------- 學員掃碼（公開：靠 QR 權杖保護） ---------- */
create function public.wcp_ck_pre(p_session text, p_mode text, p_tok text, p_emp text, p_name text, p_ticket_ok boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; v_emp text := public.wcp_norm_emp(p_emp); v_name text := trim(coalesce(p_name, '')); v_first text;
begin
  if p_mode not in ('in', 'out') then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '網址不正確，請重新掃描'); end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  if s.session_id is null or c.course_id is null or c.status in ('draft', 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這個單元');
  end if;
  if not (public.wcp_ck_token_ok(p_session, p_mode, p_tok) or (p_ticket_ok and p_mode = 'in' and public.wcp_ck_ticket_ok(p_session, v_emp, p_tok))) then
    return jsonb_build_object('ok', false, 'code', 'TOKEN_EXPIRED', 'message', '請重新掃描投影幕上的 QR');
  end if;
  if v_emp = '' or v_name = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名'); end if;
  select name into v_first from public.registrations where emp_id = v_emp order by created_at limit 1;
  if v_first is not null and public.wcp_norm_name(v_first) <> public.wcp_norm_name(v_name) then
    return jsonb_build_object('ok', false, 'code', 'ID_MISMATCH', 'message', '員工代號與姓名不符，請洽承辦人');
  end if;
  if public.wcp_s_start(s) is null or public.wcp_s_end(s) is null then
    return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '這個單元還沒有設定上課時間，請洽承辦人');
  end if;
  if p_mode = 'in' and now() < public.wcp_s_start(s) - interval '30 minutes' then return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '簽到時間尚未開始（開始前 30 分鐘開放）'); end if;
  if p_mode = 'in' and now() > public.wcp_s_end(s) then return jsonb_build_object('ok', false, 'code', 'TOO_LATE', 'message', '簽到時間已結束，請洽承辦人'); end if;
  if p_mode = 'out' and now() < public.wcp_s_start(s) then return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '簽退時間尚未開始（單元開始後開放）'); end if;
  if p_mode = 'out' and now() > public.wcp_s_end(s) + interval '60 minutes' then return jsonb_build_object('ok', false, 'code', 'TOO_LATE', 'message', '簽退時間已結束，請洽承辦人'); end if;
  return jsonb_build_object('ok', true, 'emp', v_emp, 'name', v_name);
end $$;
revoke all on function public.wcp_ck_pre(text, text, text, text, text, boolean) from public, anon, authenticated;

create function public.checkin_scan(p_session text, p_mode text, p_tok text, p_emp text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; a public.attendance%rowtype;
begin
  v := public.wcp_ck_pre(p_session, p_mode, p_tok, p_emp, p_name, false);
  if not (v ->> 'ok')::boolean then return v; end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  select * into r from public.registrations where course_id = c.course_id and emp_id = v ->> 'emp' and status <> 'cancelled' for update;
  if p_mode = 'out' then
    if r.reg_id is not null then select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id; end if;
    if a.att_id is null or a.check_in_at is null then return jsonb_build_object('ok', false, 'code', 'NO_CHECKIN', 'message', '查無簽到紀錄，請洽承辦人'); end if;
    if a.check_out_at is not null then return jsonb_build_object('ok', true, 'result', 'already', 'check_in_at', public.wcp_tp(a.check_in_at), 'check_out_at', public.wcp_tp(a.check_out_at)); end if;
    return jsonb_build_object('ok', true) || public.wcp_write_checkout(s, a.att_id, date_trunc('minute', now()), 'self', '');
  end if;
  if r.reg_id is null or not public.wcp_in_unit(r.reg_id, s.session_id) then
    return jsonb_build_object('ok', true, 'result', 'need_walkin', 'course_title', c.title, 'session_title', coalesce(nullif(s.title, ''), '第 ' || s.seq || ' 單元'), 'eligible_text', '',
      'ticket', public.wcp_ck_ticket(s.session_id, v ->> 'emp', floor(extract(epoch from now()) * 1000)::bigint));
  end if;
  if r.status in ('waitlisted', 'pending') then  -- 候補者到場：視同現場報名，轉為正取（不另寄信）
    perform set_config('wcp.no_mail', '1', true);
    update public.registrations set status = 'registered', waitlist_no = null where reg_id = r.reg_id returning * into r;
    perform set_config('wcp.no_mail', '', true);
  end if;
  return jsonb_build_object('ok', true) || public.wcp_write_checkin(s, r, 'self', 'qr', null);
end $$;

-- 現場報名並簽到：不受名額與報名時間限制；不寄報名成功信
create function public.checkin_walkin(p_session text, p_mode text, p_tok text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; v_errs text[] := '{}'; v_mail text := lower(trim(coalesce(p ->> 'email', '')));
begin
  if p_mode <> 'in' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '現場報名請掃描「簽到」的 QR'); end if;
  v := public.wcp_ck_pre(p_session, 'in', p_tok, p ->> 'emp_id', p ->> 'name', true);
  if not (v ->> 'ok')::boolean then return v; end if;
  if trim(coalesce(p ->> 'unit', '')) = '' then v_errs := v_errs || '請填單位'::text; end if;
  if coalesce(p ->> 'job_category', '') not in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政', '其他') then v_errs := v_errs || '職類不正確'::text; end if;
  if v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '請填正確的院內信箱'::text; end if;
  if cardinality(v_errs) > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '報名資料有誤', 'details', to_jsonb(v_errs)); end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id for update;
  perform set_config('wcp.no_mail', '1', true);
  select * into r from public.registrations where course_id = c.course_id and emp_id = v ->> 'emp' and status <> 'cancelled' for update;
  if r.reg_id is not null and not public.wcp_in_unit(r.reg_id, s.session_id) then
    insert into public.registration_sessions (reg_id, session_id) values (r.reg_id, s.session_id) on conflict do nothing;
  end if;
  if r.reg_id is not null and r.status in ('waitlisted', 'pending') then
    update public.registrations set status = 'registered', waitlist_no = null where reg_id = r.reg_id returning * into r;
  end if;
  if r.reg_id is null then
    insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, status, source)
    values ('R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
            c.course_id, v ->> 'emp', v ->> 'name', trim(p ->> 'unit'), p ->> 'job_category', v_mail, 'registered', 'walkin')
    returning * into r;
    insert into public.registration_sessions (reg_id, session_id) values (r.reg_id, s.session_id);
  end if;
  perform set_config('wcp.no_mail', '', true);
  return jsonb_build_object('ok', true) || public.wcp_write_checkin(s, r, 'self', 'walkin', null);
end $$;
grant execute on function public.checkin_scan(text, text, text, text, text), public.checkin_walkin(text, text, text, jsonb) to anon, authenticated;

/* ---------- 承辦人：投影 QR、當日看板 ---------- */
create function public.admin_lg_qr(p_session text, p_mode text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; v_now double precision := extract(epoch from now()); b jsonb;
begin
  perform public.admin_require();
  if p_mode not in ('in', 'out') then raise exception '模式不正確'; end if;
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  select * into c from public.courses where course_id = s.course_id;
  b := public.admin_lg_live(p_session);
  return jsonb_build_object('token', public.wcp_ck_token(p_session, p_mode, public.wcp_ck_win()), 'sec', 30,
    'expires_in', 30 - (floor(v_now)::bigint % 30), 'mode', p_mode, 'session_id', p_session,
    'session_title', coalesce(nullif(s.title, ''), '第 ' || s.seq || ' 單元'), 'course_title', c.title,
    'checked_in', b -> 'counts' -> 'checked_in', 'checked_out', b -> 'counts' -> 'checked_out', 'expected', b -> 'counts' -> 'expected');
end $$;

create function public.admin_lg_live(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; v_people jsonb;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  select * into c from public.courses where course_id = s.course_id;
  select coalesce(jsonb_agg(x order by (x ->> 'group_no') = '', nullif(x ->> 'group_no', '')::integer nulls last, x ->> 'name'), '[]'::jsonb) into v_people from (
    select jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'unit', r.unit, 'group_no', coalesce(r.group_no::text, ''),
      'source', case when a.source = 'walkin' or r.source = 'walkin' then 'walkin' else r.source end,
      'check_in_at', public.wcp_tp(a.check_in_at), 'check_out_at', public.wcp_tp(a.check_out_at),
      'minutes_present', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'qualified', coalesce(a.qualified, false),
      'state', case when a.check_out_at is not null then 'out' when a.check_in_at is not null then 'in' else 'absent' end) x
    from public.registrations r left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id
    where r.course_id = c.course_id and r.status = 'registered' and public.wcp_in_unit(r.reg_id, s.session_id)) t;
  return jsonb_build_object(
    'session', jsonb_build_object('session_id', s.session_id, 'seq', s.seq, 'title', coalesce(nullif(s.title, ''), '第 ' || s.seq || ' 單元'),
      'date', coalesce(s.date::text, ''), 'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), '')),
    'course_title', c.title, 'course_id', c.course_id, 'grouping_on', c.grouping_on,
    'counts', jsonb_build_object('expected', jsonb_array_length(v_people),
      'checked_in', (select count(*) from jsonb_array_elements(v_people) p where p ->> 'state' <> 'absent'),
      'checked_out', (select count(*) from jsonb_array_elements(v_people) p where p ->> 'state' = 'out'),
      'walkin', (select count(*) from jsonb_array_elements(v_people) p where p ->> 'source' = 'walkin')),
    'people', v_people,
    'groups', coalesce((select jsonb_agg(jsonb_build_object('group_no', g, 'group_name', case when g = '' then '未分組' else '第 ' || g || ' 組' end) order by g = '', nullif(g, '')::integer)
        from (select distinct p ->> 'group_no' g from jsonb_array_elements(v_people) p) gg), '[]'::jsonb),
    'ended', now() > public.wcp_s_end(s),
    'version', md5(v_people::text));
end $$;

/* ---------- 承辦人：代簽到、補簽退、輸入時間、勾選全程出席、換組 ---------- */
create function public.wcp_adm_reg(s public.sessions, p_reg text) returns public.registrations
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype;
begin
  select * into r from public.registrations where reg_id = p_reg;
  if not found or r.course_id <> s.course_id or r.status = 'cancelled' then raise exception '找不到這位學員的報名'; end if;
  return r;
end $$;
revoke all on function public.wcp_adm_reg(public.sessions, text) from public, anon, authenticated;

create function public.admin_lg_manual_checkin(p_session text, p_reg text, p_hm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; r public.registrations%rowtype; v_at timestamptz;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  r := public.wcp_adm_reg(s, p_reg);
  if r.status <> 'registered' then raise exception '只有正取學員可以代簽到'; end if;
  if coalesce(p_hm, '') <> '' then
    v_at := public.wcp_at(s, trim(p_hm));
    if v_at is null then raise exception '簽到時間格式不正確（例：13:35）'; end if;
    if v_at < public.wcp_s_start(s) - interval '30 minutes' or v_at > public.wcp_s_end(s) then raise exception '簽到時間需在開始前 30 分鐘到結束之間'; end if;
  end if;
  return public.wcp_write_checkin(s, r, coalesce(auth.jwt() ->> 'email', ''), 'manual', v_at);
end $$;

create function public.admin_lg_manual_checkout(p_session text, p_reg text, p_hm text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; r public.registrations%rowtype; a public.attendance%rowtype; v_out timestamptz;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  r := public.wcp_adm_reg(s, p_reg);
  v_out := public.wcp_at(s, trim(coalesce(p_hm, '')));
  if v_out is null then raise exception '離開時間格式不正確（例：16:20）'; end if;
  select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id;
  if not found or a.check_in_at is null then raise exception '這位學員沒有簽到紀錄，請先代簽到'; end if;
  if v_out < date_trunc('minute', a.check_in_at) or v_out > public.wcp_s_end(s) + interval '60 minutes' then raise exception '離開時間需在簽到之後、結束後 60 分鐘之內'; end if;
  return public.wcp_write_checkout(s, a.att_id, v_out, coalesce(auth.jwt() ->> 'email', ''), left(coalesce(p_note, ''), 200));
end $$;

-- 輸入簽到／簽退時間（HH:mm）；兩個都空白＝刪除出席紀錄
create function public.admin_lg_set_times(p_session text, p_reg text, p_in text, p_out text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; r public.registrations%rowtype; v_in timestamptz; v_out timestamptz; v_id text; v_by text := coalesce(auth.jwt() ->> 'email', '');
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  r := public.wcp_adm_reg(s, p_reg);
  if r.status <> 'registered' then raise exception '只有正取學員可以登記出席'; end if;
  if s.date is null then raise exception '這個單元還沒有設定日期'; end if;
  if coalesce(p_in, '') <> '' then v_in := public.wcp_at(s, trim(p_in)); if v_in is null then raise exception '簽到時間格式不正確（例：13:05）'; end if; end if;
  if coalesce(p_out, '') <> '' then v_out := public.wcp_at(s, trim(p_out)); if v_out is null then raise exception '簽退時間格式不正確（例：16:20）'; end if; end if;
  if v_out is not null and v_in is null then raise exception '有簽退時間就要填簽到時間'; end if;
  if v_out < v_in then raise exception '簽退時間要晚於簽到時間'; end if;
  v_id := s.session_id || '|' || r.reg_id;
  if v_in is null then delete from public.attendance where att_id = v_id; return jsonb_build_object('cleared', true); end if;
  insert into public.attendance (att_id, course_id, session_id, reg_id, check_in_at, check_in_by, source)
  values (v_id, s.course_id, s.session_id, r.reg_id, v_in, v_by, 'manual')
  on conflict (att_id) do update set check_in_at = excluded.check_in_at, check_in_by = excluded.check_in_by, source = 'manual',
    check_out_at = null, check_out_by = '', check_out_note = '', minutes_present = null, qualified = false;
  if v_out is not null then return public.wcp_write_checkout(s, v_id, v_out, v_by, '承辦人輸入時間'); end if;
  return jsonb_build_object('check_in_at', public.wcp_tp(v_in));
end $$;

-- 勾選全程出席（簽到、簽退記為表定時間）；取消勾選＝刪除出席紀錄
create function public.admin_lg_set_presence(p_session text, p_regs text[], p_present boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; v_reg text; r public.registrations%rowtype; a public.attendance%rowtype; v_n integer := 0; v_by text := coalesce(auth.jwt() ->> 'email', '');
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  if public.wcp_s_start(s) is null or public.wcp_s_end(s) is null then raise exception '這個單元還沒有設定日期與時間'; end if;
  foreach v_reg in array coalesce(p_regs, '{}') loop
    r := public.wcp_adm_reg(s, v_reg);
    if r.status <> 'registered' then continue; end if;
    select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id;
    if p_present then
      if a.att_id is not null and a.qualified then continue; end if;
      insert into public.attendance (att_id, course_id, session_id, reg_id, check_in_at, check_in_by, source)
      values (s.session_id || '|' || r.reg_id, s.course_id, s.session_id, r.reg_id, public.wcp_s_start(s), v_by, 'manual')
      on conflict (att_id) do update set check_in_at = least(public.attendance.check_in_at, excluded.check_in_at), source = 'manual';
      perform public.wcp_write_checkout(s, s.session_id || '|' || r.reg_id, public.wcp_s_end(s), v_by, '承辦人勾選出席');
    else
      if a.att_id is null then continue; end if;
      delete from public.attendance where att_id = a.att_id;
    end if;
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('changed', v_n);
end $$;

create function public.admin_lg_change_group(p_reg text, p_group text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if coalesce(trim(p_group), '') !~ '^\d*$' then raise exception '組別請填數字'; end if;
  update public.registrations set group_no = nullif(trim(coalesce(p_group, '')), '')::integer where reg_id = p_reg;
  if not found then raise exception '找不到這筆報名'; end if;
  return jsonb_build_object('reg_id', p_reg, 'group_no', coalesce(trim(p_group), ''));
end $$;

-- 總控台「學員出席」：每位正取學員 × 每個單元
create function public.admin_lg_attendance(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_n integer;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  select count(*) into v_n from public.sessions where course_id = p_course;
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'seq', s.seq, 'title', s.title, 'date', coalesce(s.date::text, ''),
        'label', case when v_n > 1 then '第 ' || s.seq || ' 單元' else '' end,
        'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
        'online', s.online_url <> '' or c.mode in ('online', 'hybrid')) order by s.seq) from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'unit', r.unit, 'group_no', coalesce(r.group_no::text, ''),
        'cells', (select jsonb_object_agg(s.session_id, case
            when not public.wcp_in_unit(r.reg_id, s.session_id) then jsonb_build_object('state', 'na')
            else jsonb_build_object(
              'state', case when a.check_in_at is null then 'absent' when a.qualified then 'ok' when a.check_out_at is not null or a.source = 'teams' then 'not_ok' else 'in' end,
              'minutes_present', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'source', coalesce(a.source, ''),
              'check_in_at', public.wcp_tp(a.check_in_at), 'check_out_at', public.wcp_tp(a.check_out_at)) end)
          from public.sessions s left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id where s.course_id = p_course))
        order by r.group_no nulls last, r.created_at)
      from public.registrations r where r.course_id = p_course and r.status = 'registered'), '[]'::jsonb));
end $$;

/* ---------- 提醒未到者：課程即將開始（同一單元同一人只寄一次） ---------- */
create function public.admin_lg_remind_absent(p_session text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; v_n integer;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '' and enabled) then raise exception '請先在「寄信設定」連結院內信箱並開始寄送'; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'reminder', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('days', 0, 'session_id', s.session_id), 'queued', coalesce(auth.jwt() ->> 'email', '')
    from public.registrations r
   where r.course_id = s.course_id and r.status = 'registered' and r.email <> '' and public.wcp_in_unit(r.reg_id, s.session_id)
     and not exists (select 1 from public.attendance a where a.att_id = s.session_id || '|' || r.reg_id and a.check_in_at is not null)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('queued', v_n);
end $$;

revoke all on function public.admin_lg_qr(text, text), public.admin_lg_live(text), public.admin_lg_manual_checkin(text, text, text),
  public.admin_lg_manual_checkout(text, text, text, text), public.admin_lg_set_times(text, text, text, text), public.admin_lg_set_presence(text, text[], boolean),
  public.admin_lg_change_group(text, text), public.admin_lg_attendance(text), public.admin_lg_remind_absent(text) from public, anon;
grant execute on function public.admin_lg_qr(text, text), public.admin_lg_live(text), public.admin_lg_manual_checkin(text, text, text),
  public.admin_lg_manual_checkout(text, text, text, text), public.admin_lg_set_times(text, text, text, text), public.admin_lg_set_presence(text, text[], boolean),
  public.admin_lg_change_group(text, text), public.admin_lg_attendance(text), public.admin_lg_remind_absent(text) to authenticated;
