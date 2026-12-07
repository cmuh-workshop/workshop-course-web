-- 第二版：學員登入＋報名
-- 對應原試算表分頁 Staff、Registrations（session_ids 拆成 registration_sessions），新增 login_attempts、captchas。
-- 安全原則：所有表開 RLS、不給網頁任何表權限；學員的動作一律經後台函式 learner（以資料庫連線呼叫下列 wcp_ 函式）。
-- wcp_ 函式不開放給 anon／authenticated 執行。

create table public.staff (
  emp_id       text primary key,
  name         text not null,
  email        text not null default '',
  unit         text not null default '',
  title        text not null default '',
  job          text not null default '',
  active       boolean not null default true,
  imported_at  timestamptz not null default now()
);  -- 全院名冊：不存身分證等個資

create table public.registrations (
  reg_id         text primary key,
  course_id      text not null references public.courses (course_id) on delete cascade,
  emp_id         text not null,
  name           text not null,
  unit           text not null default '',
  job_category   text not null default '',
  email          text not null default '',
  alt_email      text not null default '',
  status         text not null check (status in ('registered', 'waitlisted', 'pending', 'cancelled')),
  source         text not null default 'online',
  waitlist_no    integer,
  group_no       integer,
  meal           text not null default '',
  needs          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  cancelled_at   timestamptz,
  cancel_reason  text not null default ''
);
-- 同一人同一門課只能有一筆有效報名（資料庫保證，搶名額時不會重複）
create unique index registrations_one_active on public.registrations (course_id, emp_id) where status <> 'cancelled';
create index registrations_emp_idx on public.registrations (emp_id);
create trigger registrations_touch before update on public.registrations
  for each row execute function public.touch_updated_at();

create table public.registration_sessions (
  reg_id      text not null references public.registrations (reg_id) on delete cascade,
  session_id  text not null references public.sessions (session_id) on delete cascade,
  primary key (reg_id, session_id)
);

create table public.login_attempts (
  key           text primary key,
  fails         integer not null default 0,
  locked_until  timestamptz,
  updated_at    timestamptz not null default now()
);

create table public.captchas (
  id          uuid primary key default gen_random_uuid(),
  answer      text not null,
  expires_at  timestamptz not null,
  used_at     timestamptz
);

alter table public.staff                 enable row level security;
alter table public.registrations         enable row level security;
alter table public.registration_sessions enable row level security;
alter table public.login_attempts        enable row level security;
alter table public.captchas              enable row level security;
revoke all on public.staff, public.registrations, public.registration_sessions, public.login_attempts, public.captchas
  from anon, authenticated;

-- 員工代號、姓名的比對格式：去空白、代號轉大寫
create function public.wcp_norm_emp(v text) returns text language sql immutable set search_path = '' as $$
  select upper(regexp_replace(coalesce(v, ''), '\s', '', 'g')) $$;
create function public.wcp_norm_name(v text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(v, ''), '\s', '', 'g') $$;

/* ---------- 圖形驗證碼：每組 5 分鐘、只能用一次 ---------- */
create function public.wcp_captcha_new(p_answer text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  delete from public.captchas where expires_at < now() - interval '1 hour';
  insert into public.captchas (answer, expires_at) values (p_answer, now() + interval '5 minutes') returning id into v_id;
  return v_id;
end $$;

create function public.wcp_captcha_use(p_id uuid, p_answer text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_ok boolean;
begin
  update public.captchas set used_at = now()
   where id = p_id and used_at is null and expires_at > now()
  returning answer = regexp_replace(coalesce(p_answer, ''), '\s', '', 'g') into v_ok;
  return coalesce(v_ok, false);
end $$;

/* ---------- 登入：比對名冊；名冊有此代號但姓名不符 = 失敗，連續 5 次鎖 15 分鐘 ---------- */
create function public.wcp_login(p_emp text, p_name text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp  text := public.wcp_norm_emp(p_emp);
  v_name text := public.wcp_norm_name(p_name);
  v_mail text := lower(trim(coalesce(p_email, '')));
  v_try  public.login_attempts%rowtype;
  v_rec  public.staff%rowtype;
begin
  if v_emp = '' or v_name = '' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名');
  end if;
  select * into v_try from public.login_attempts where key = v_emp;
  if v_try.locked_until is not null and v_try.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'LOCKED', 'message', '錯誤次數過多，請 15 分鐘後再試');
  end if;
  if v_mail <> '' and v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '信箱格式不正確');
  end if;

  select * into v_rec from public.staff where emp_id = v_emp and active;
  if found then
    if public.wcp_norm_name(v_rec.name) <> v_name then
      insert into public.login_attempts as a (key, fails, updated_at) values (v_emp, 1, now())
      on conflict (key) do update set fails = a.fails + 1, updated_at = now(),
        locked_until = case when a.fails + 1 >= 5 then now() + interval '15 minutes' else null end;
      return jsonb_build_object('ok', false, 'code', 'MISMATCH', 'message', '員工代號與姓名不符，請再確認');
    end if;
    delete from public.login_attempts where key = v_emp;
    return jsonb_build_object('ok', true, 'emp_id', v_emp, 'name', v_rec.name, 'email', coalesce(nullif(v_mail, ''), v_rec.email),
      'verified', true, 'unit', v_rec.unit, 'title', v_rec.title, 'job', v_rec.job);
  end if;

  -- 名冊查不到（新進、院外人員）：需自填信箱
  if v_mail = '' then
    return jsonb_build_object('ok', false, 'code', 'NEED_EMAIL', 'message', '全院名冊中找不到這個員工代號，請再填寫您的信箱');
  end if;
  return jsonb_build_object('ok', true, 'emp_id', v_emp, 'name', trim(p_name), 'email', v_mail,
    'verified', false, 'unit', '', 'title', '', 'job', '');
end $$;

/* ---------- 報名狀態（與公開清單相同規則） ---------- */
create function public.wcp_window(c public.courses) returns text language sql stable set search_path = '' as $$
  select case
    when c.status not in ('open', 'closed') then 'closed'
    when c.reg_open_at is not null and now() < c.reg_open_at then 'not_open'
    when c.status = 'closed' or (c.reg_close_at is not null and now() >= c.reg_close_at) then 'closed'
    else 'open' end $$;

/* ---------- 報名：鎖住課程列，名額／候補／重複報名一次判斷 ---------- */
create function public.wcp_register(p_emp text, p_name text, p_course text, p_email text, p_alt_email text,
  p_session_ids text[], p_needs text, p_unit text, p_job text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp    text := public.wcp_norm_emp(p_emp);
  v_c      public.courses%rowtype;
  v_taken  integer;
  v_status text;
  v_wno    integer;
  v_reg    text;
  v_sids   text[];
  v_mail   text := lower(trim(coalesce(p_email, '')));
  v_alt    text := lower(trim(coalesce(p_alt_email, '')));
begin
  if v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填正確的信箱');
  end if;
  if v_alt <> '' and v_alt !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '個人信箱格式不正確');
  end if;
  select * into v_c from public.courses where course_id = p_course for update;
  if not found or v_c.status in ('draft', 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程');
  end if;
  case public.wcp_window(v_c)
    when 'not_open' then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN', 'message', '報名尚未開放');
    when 'closed'   then return jsonb_build_object('ok', false, 'code', 'CLOSED', 'message', '報名已截止');
    else null;
  end case;
  if exists (select 1 from public.registrations where course_id = p_course and emp_id = v_emp and status <> 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'DUPLICATE', 'message', '您已報名此課程');
  end if;

  -- 場次：沒選 = 全部場次；選了只收屬於這門課的
  select coalesce(array_agg(session_id order by seq), '{}') into v_sids from public.sessions
   where course_id = p_course and (p_session_ids is null or cardinality(p_session_ids) = 0 or session_id = any (p_session_ids));
  if cardinality(v_sids) = 0 and exists (select 1 from public.sessions where course_id = p_course) then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請至少選一個場次');
  end if;

  select count(*) into v_taken from public.registrations where course_id = p_course and status in ('registered', 'pending');
  if v_taken < v_c.capacity then
    v_status := 'registered';
  elsif v_c.waitlist_on then
    v_status := 'waitlisted';
    select coalesce(max(waitlist_no), 0) + 1 into v_wno from public.registrations where course_id = p_course;
  else
    return jsonb_build_object('ok', false, 'code', 'FULL', 'message', '名額已滿');
  end if;

  v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, alt_email, status, waitlist_no, needs)
  values (v_reg, p_course, v_emp, trim(p_name), coalesce(p_unit, ''), coalesce(p_job, ''), v_mail, v_alt, v_status, v_wno, left(coalesce(p_needs, ''), 500));
  insert into public.registration_sessions (reg_id, session_id) select v_reg, unnest(v_sids);
  return jsonb_build_object('ok', true, 'reg_id', v_reg, 'status', v_status, 'waitlist_no', v_wno);
end $$;

/* ---------- 我的報名 ---------- */
create function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;

/* ---------- 取消報名：佔名額的取消後，候補第一位自動遞補 ---------- */
create function public.wcp_cancel(p_emp text, p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_c     public.courses%rowtype;
  v_promo text;
begin
  select * into v_r from public.registrations where reg_id = p_reg and emp_id = public.wcp_norm_emp(p_emp);
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'ALREADY', 'message', '這筆報名已經取消'); end if;
  select * into v_c from public.courses where course_id = v_r.course_id for update;
  if exists (select 1 from public.sessions where course_id = v_r.course_id and date is not null and date < (now() at time zone 'Asia/Taipei')::date) then
    return jsonb_build_object('ok', false, 'code', 'STARTED', 'message', '課程已開始，請聯絡承辦人取消');
  end if;
  update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = left(coalesce(p_reason, ''), 200)
   where reg_id = p_reg;
  if v_r.status in ('registered', 'pending') then
    select reg_id into v_promo from public.registrations
     where course_id = v_r.course_id and status = 'waitlisted' order by waitlist_no, created_at limit 1 for update;
    if v_promo is not null then
      update public.registrations set status = 'registered', waitlist_no = null where reg_id = v_promo;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

revoke all on function public.wcp_captcha_new(text), public.wcp_captcha_use(uuid, text), public.wcp_login(text, text, text),
  public.wcp_register(text, text, text, text, text, text[], text, text, text), public.wcp_mine(text), public.wcp_cancel(text, text, text),
  public.wcp_window(public.courses), public.wcp_norm_emp(text), public.wcp_norm_name(text)
  from public, anon, authenticated;

/* ---------- 公開課程清單：剩餘名額改為扣除有效報名 ---------- */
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
