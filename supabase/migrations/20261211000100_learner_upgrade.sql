-- 學員頁升級：講師介紹、信件一鍵登入、我的報名時間軸需要的資料
-- 1) courses.lecturers：講師（姓名、職稱、簡介；不放照片），總控台課程設定填寫，公開課程頁顯示
-- 2) login_links：通知信按鈕的一鍵登入連結。資料庫只存雜湊值；3 天內有效、只能用一次，用過或過期就要重新登入
-- 3) wcp_mine 附上場次編號（加入行事曆用）與確認信寄出時間

alter table public.courses add column lecturers jsonb not null default '[]'::jsonb;

-- 講師資料整理：最多 10 位，去掉沒有姓名的，各欄限制長度
create function public.wcp_clean_lecturers(p jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', left(trim(x ->> 'name'), 40), 'title', left(trim(coalesce(x ->> 'title', '')), 80),
           'bio', left(trim(coalesce(x ->> 'bio', '')), 500)) order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality as t(x, n)
  where jsonb_typeof(x) = 'object' and trim(coalesce(x ->> 'name', '')) <> '' and n <= 10 $$;
revoke all on function public.wcp_clean_lecturers(jsonb) from public, anon, authenticated;

create or replace function public.admin_save_course(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id   text := nullif(trim(p ->> 'course_id'), '');
  v_new  boolean := false;
  v_s    jsonb;
  v_keep text[] := '{}';
  v_seq  integer := 0;
  v_sid  text;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception '請填課程名稱'; end if;
  if v_id is null then v_id := public.admin_next_course_id(); v_new := true; end if;
  if v_new or not exists (select 1 from public.courses where course_id = v_id) then
    insert into public.courses (course_id, title, created_by) values (v_id, trim(p ->> 'title'), coalesce(auth.jwt() ->> 'email', ''));
  end if;
  update public.courses set
    title = trim(p ->> 'title'),
    description = coalesce(p ->> 'description', ''),
    course_type = coalesce(nullif(p ->> 'course_type', ''), 'workshop'),
    mode = coalesce(nullif(p ->> 'mode', ''), 'onsite'),
    venue = coalesce(p ->> 'venue', ''),
    online_url = coalesce(p ->> 'online_url', ''),
    capacity = greatest(0, coalesce((p ->> 'capacity')::integer, 0)),
    waitlist_on = coalesce((p ->> 'waitlist_on')::boolean, false),
    reg_open_at = nullif(p ->> 'reg_open_at', '')::timestamptz,
    reg_close_at = nullif(p ->> 'reg_close_at', '')::timestamptz,
    cert_category = coalesce(p ->> 'cert_category', ''),
    cert_item = coalesce(p ->> 'cert_item', ''),
    cert_hours = nullif(p ->> 'cert_hours', '')::numeric,
    elearning_course_no = coalesce(p ->> 'elearning_course_no', ''),
    lecturers = public.wcp_clean_lecturers(p -> 'lecturers')
  where course_id = v_id;

  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    v_sid := nullif(v_s ->> 'session_id', '');
    if v_sid is null or not exists (select 1 from public.sessions where session_id = v_sid and course_id = v_id) then
      v_sid := v_id || '-' || (select coalesce(max(substring(session_id from '-(\d+)$')::integer), 0) + 1 from public.sessions where course_id = v_id);
      insert into public.sessions (session_id, course_id, seq) values (v_sid, v_id, 1000 + v_seq);
    end if;
    v_keep := v_keep || v_sid;
    update public.sessions set seq = 1000 + v_seq where session_id = v_sid;  -- 先避開 (course_id, seq) 重複
  end loop;

  if exists (select 1 from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
             where s.course_id = v_id and not (s.session_id = any (v_keep))) then
    raise exception '已有人報名的場次不能刪除，請先處理報名名單';
  end if;
  delete from public.sessions where course_id = v_id and not (session_id = any (v_keep));

  v_seq := 0;
  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    update public.sessions set
      seq = v_seq,
      title = coalesce(v_s ->> 'title', ''),
      date = nullif(v_s ->> 'date', '')::date,
      start_time = nullif(v_s ->> 'start_time', '')::time,
      end_time = nullif(v_s ->> 'end_time', '')::time,
      hours = nullif(v_s ->> 'hours', '')::numeric,
      venue = coalesce(v_s ->> 'venue', '')
    where session_id = v_keep[v_seq];
  end loop;
  return jsonb_build_object('ok', true, 'course_id', v_id);
end $$;

create or replace function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c order by c->>'first_date' nulls last, c->>'course_id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'course_id', co.course_id, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')),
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
    where co.status in ('open', 'closed', 'running')
  ) x;
$$;

create or replace function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'mail_sent_at', (select max(q.sent_at) from public.mail_queue q
                      where q.reg_id = r.reg_id and q.status = 'sent' and q.kind in ('reg_ok', 'waitlist', 'promoted')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;

/* ---------- 信件一鍵登入 ---------- */
create table public.login_links (
  token_hash  text primary key,          -- 連結內容的 SHA-256；原始連結只出現在寄出的信裡
  emp_id      text not null,
  name        text not null,
  email       text not null default '',
  reg_id      text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
alter table public.login_links enable row level security;
revoke all on public.login_links from anon, authenticated;

create function public.wcp_login_link_new(p_hash text, p_reg text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.login_links where expires_at < now() - interval '30 days';
  insert into public.login_links (token_hash, emp_id, name, email, reg_id, expires_at)
  select p_hash, r.emp_id, r.name, r.email, r.reg_id, now() + interval '3 days'
    from public.registrations r where r.reg_id = p_reg;
end $$;

-- 用連結登入：有效、未使用過才成功，並立即作廢
create function public.wcp_login_link_use(p_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.login_links%rowtype;
  s public.staff%rowtype;
begin
  update public.login_links set used_at = now()
   where token_hash = p_hash and used_at is null and expires_at > now()
  returning * into v;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'LINK_EXPIRED', 'message', '登入連結已失效（超過 3 天或已使用過），請用員工代號與姓名登入');
  end if;
  select * into s from public.staff where emp_id = v.emp_id and active;
  return jsonb_build_object('ok', true, 'emp_id', v.emp_id, 'name', coalesce(s.name, v.name),
    'email', coalesce(nullif(s.email, ''), v.email), 'verified', s.emp_id is not null,
    'unit', coalesce(s.unit, ''), 'title', coalesce(s.title, ''), 'job', coalesce(s.job, ''));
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
                          'extra', m.extra, 'attempts', m.attempts, 'reg_id', m.reg_id);
  if m.reg_id is null then return v; end if;
  select * into r from public.registrations where reg_id = m.reg_id;
  return v || jsonb_build_object(
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email, 'emp_id', r.emp_id,
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

revoke all on function public.wcp_login_link_new(text, text), public.wcp_login_link_use(text) from public, anon, authenticated;
