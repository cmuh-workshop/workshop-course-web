/* 報名資格篩選與分流名額（例：臨床教練工作坊 醫師 24／醫事 16）
   設定放在 courses.audience_rule（表單本來就會存、複製課程也會帶過去）：
     quota            {"doctor": 24, "medical": 16}   有設定才分流；醫師、醫事以外的職類不能報名
     exclude_completed "臨床教練工作坊"              課名含這段文字、而且每個報名單元都「出席合格」的人不能報名
     exclude_lists     ["核心教師", ...]             名單上的人不能報名
   職類以全院名冊判斷；名冊查不到或判斷不出來的人進「待審核」。
   承辦人手動新增不受限制（畫面會先提醒）。 */

create table public.screen_lists (
  list_name text not null check (char_length(list_name) between 1 and 40),
  emp_id    text not null,
  name      text not null default '',
  added_at  timestamptz not null default now(),
  primary key (list_name, emp_id)
);
alter table public.screen_lists enable row level security;
revoke all on public.screen_lists from anon, authenticated;

-- 名冊／報名上的職類 → 名額池
create function public.wcp_pool(p_job text) returns text language sql immutable set search_path = '' as $$
  select case public.wcp_job_of(p_job)
    when '醫師' then 'doctor'
    when '護理' then 'medical'
    when '醫事職類（含醫技、藥師、治療師等）' then 'medical'
    else '' end $$;

create function public.wcp_quota_on(r jsonb) returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(r -> 'quota') = 'object'
     and coalesce((r -> 'quota' ->> 'doctor') ~ '^\d+$', false) and coalesce((r -> 'quota' ->> 'medical') ~ '^\d+$', false) $$;

-- 篩選判斷：verdict = ok／review（待審核）／block（不能報名）
create function public.wcp_screen(p_course text, p_emp text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.courses%rowtype; r jsonb; v_emp text := public.wcp_norm_emp(p_emp);
  s public.staff%rowtype; v_raw text := ''; v_job text := ''; v_pool text := '';
  v_reasons text[] := '{}'; v_kw text; v_lists text[]; v_hit text; v_on boolean;
begin
  select * into c from public.courses where course_id = p_course;
  r := coalesce(c.audience_rule, '{}'::jsonb);
  v_on := public.wcp_quota_on(r);
  v_kw := nullif(trim(coalesce(r ->> 'exclude_completed', '')), '');
  select coalesce(array_agg(x), '{}') into v_lists from jsonb_array_elements_text(case when jsonb_typeof(r -> 'exclude_lists') = 'array' then r -> 'exclude_lists' else '[]'::jsonb end) x;
  if not v_on and v_kw is null and cardinality(v_lists) = 0 then
    return jsonb_build_object('on', false, 'verdict', 'ok');
  end if;

  select * into s from public.staff where emp_id = v_emp;
  if found then
    v_raw := coalesce(nullif(trim(s.job), ''), trim(coalesce(s.title, '')));
    v_job := public.wcp_job_of(v_raw);
  end if;
  v_pool := public.wcp_pool(v_job);

  for v_hit in select l.list_name from public.screen_lists l where l.emp_id = v_emp and l.list_name = any (v_lists) order by 1 loop
    v_reasons := v_reasons || v_hit;
  end loop;
  if v_kw is not null and exists (
      select 1 from public.registrations g join public.courses gc on gc.course_id = g.course_id
       where g.emp_id = v_emp and g.course_id <> p_course and g.status = 'registered'
         and position(v_kw in gc.title) > 0
         and exists (select 1 from public.registration_sessions rs where rs.reg_id = g.reg_id)
         and not exists (select 1 from public.registration_sessions rs
                          where rs.reg_id = g.reg_id
                            and not exists (select 1 from public.attendance a where a.reg_id = g.reg_id and a.session_id = rs.session_id and a.qualified))) then
    v_reasons := v_reasons || ('已合格完訓' || v_kw)::text;
  end if;

  if cardinality(v_reasons) > 0 then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', v_pool, 'reasons', to_jsonb(v_reasons), 'in_roster', s.emp_id is not null);
  end if;
  if v_on and v_job in ('行政') then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array('非醫師或醫事人員'), 'in_roster', true);
  end if;
  if v_on and v_pool = '' then
    return jsonb_build_object('on', true, 'verdict', 'review', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array(case when s.emp_id is null then '全院名冊查無此人' else '名冊職類無法判斷（' || left(v_raw, 20) || '）' end),
                              'in_roster', s.emp_id is not null);
  end if;
  return jsonb_build_object('on', true, 'verdict', 'ok', 'job', v_job, 'pool', v_pool, 'reasons', '[]'::jsonb, 'in_roster', s.emp_id is not null);
end $$;

-- 各名額池已用人數（已報名＋待審核，與原本總名額的算法一致）
create function public.wcp_pool_taken(p_course text, p_pool text) returns integer language sql stable set search_path = '' as $$
  select count(*)::int from public.registrations where course_id = p_course and status in ('registered', 'pending') and public.wcp_pool(job_category) = p_pool $$;

create function public.wcp_quota_info(c public.courses) returns jsonb language sql stable set search_path = '' as $$
  select case when public.wcp_quota_on(c.audience_rule) then jsonb_build_object(
    'doctor', jsonb_build_object('cap', (c.audience_rule -> 'quota' ->> 'doctor')::int, 'taken', public.wcp_pool_taken(c.course_id, 'doctor'),
                                 'waitlisted', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted' and public.wcp_pool(r.job_category) = 'doctor')),
    'medical', jsonb_build_object('cap', (c.audience_rule -> 'quota' ->> 'medical')::int, 'taken', public.wcp_pool_taken(c.course_id, 'medical'),
                                  'waitlisted', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted' and public.wcp_pool(r.job_category) = 'medical')),
    'unsorted', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending', 'waitlisted') and public.wcp_pool(r.job_category) = ''),
    'exclude_completed', coalesce(c.audience_rule ->> 'exclude_completed', ''),
    'exclude_lists', coalesce(c.audience_rule -> 'exclude_lists', '[]'::jsonb))
  else null end $$;

-- 遞補：分流課程只從同一個名額池的候補遞補
create function public.wcp_promote_next(p_course text, p_job text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_on boolean; v_pool text := public.wcp_pool(p_job); v_promo text; v_cap int;
begin
  select public.wcp_quota_on(audience_rule), (audience_rule -> 'quota' ->> v_pool) into v_on, v_cap from public.courses where course_id = p_course;
  if v_on then
    if v_pool = '' then return null; end if;
    if public.wcp_pool_taken(p_course, v_pool) >= coalesce(v_cap, 0) then return null; end if;
    select reg_id into v_promo from public.registrations
     where course_id = p_course and status = 'waitlisted' and public.wcp_pool(job_category) = v_pool order by waitlist_no, created_at limit 1 for update;
  else
    select reg_id into v_promo from public.registrations
     where course_id = p_course and status = 'waitlisted' order by waitlist_no, created_at limit 1 for update;
  end if;
  if v_promo is not null then
    update public.registrations set status = 'registered', waitlist_no = null where reg_id = v_promo;
  end if;
  return v_promo;
end $$;

/* ---------- 報名：加上資格篩選與分流名額 ---------- */
create or replace function public.wcp_register(p_emp text, p_name text, p_course text, p_email text, p_alt_email text,
  p_session_ids text[], p_needs text, p_unit text, p_job text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp    text := public.wcp_norm_emp(p_emp);
  v_c      public.courses%rowtype;
  v_taken  integer;
  v_cap    integer;
  v_status text;
  v_wno    integer;
  v_reg    text;
  v_sids   text[];
  v_mail   text := lower(trim(coalesce(p_email, '')));
  v_alt    text := lower(trim(coalesce(p_alt_email, '')));
  v_scr    jsonb;
  v_job    text := coalesce(p_job, '');
  v_pool   text := '';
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

  -- 資格篩選
  v_scr := public.wcp_screen(p_course, v_emp);
  if v_scr ->> 'verdict' = 'block' then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE', 'message',
      case when v_scr -> 'reasons' ? '非醫師或醫事人員' then '本課程僅開放醫師與醫事人員報名，如有疑問請聯絡承辦人。'
           else '本梯次保留給尚未參訓的教師；您已完成本系列課程或為核心教師，因此無法報名。如有疑問請聯絡承辦人。' end);
  end if;

  select coalesce(array_agg(session_id order by seq), '{}') into v_sids from public.sessions
   where course_id = p_course and (p_session_ids is null or cardinality(p_session_ids) = 0 or session_id = any (p_session_ids));
  if cardinality(v_sids) = 0 and exists (select 1 from public.sessions where course_id = p_course) then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請至少選一個場次');
  end if;

  if public.wcp_quota_on(v_c.audience_rule) then
    if v_scr ->> 'verdict' = 'review' then
      v_status := 'pending';                     -- 名冊判斷不出職類：先收下，由承辦人確認職類後核准
      v_job := public.wcp_job_of(v_job);
      if public.wcp_pool(v_job) = '' then v_job := ''; end if;
    else
      v_job := v_scr ->> 'job'; v_pool := v_scr ->> 'pool';
      v_cap := (v_c.audience_rule -> 'quota' ->> v_pool)::int;
      v_taken := public.wcp_pool_taken(p_course, v_pool);
      if v_taken < v_cap then v_status := 'registered';
      elsif v_c.waitlist_on then
        v_status := 'waitlisted';
        select coalesce(max(waitlist_no), 0) + 1 into v_wno from public.registrations where course_id = p_course;
      else
        return jsonb_build_object('ok', false, 'code', 'FULL', 'message', case v_pool when 'doctor' then '醫師名額已滿' else '醫事人員名額已滿' end);
      end if;
    end if;
  else
    select count(*) into v_taken from public.registrations where course_id = p_course and status in ('registered', 'pending');
    if v_taken < v_c.capacity then
      v_status := 'registered';
    elsif v_c.waitlist_on then
      v_status := 'waitlisted';
      select coalesce(max(waitlist_no), 0) + 1 into v_wno from public.registrations where course_id = p_course;
    else
      return jsonb_build_object('ok', false, 'code', 'FULL', 'message', '名額已滿');
    end if;
  end if;

  v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, alt_email, status, waitlist_no, needs)
  values (v_reg, p_course, v_emp, trim(p_name), coalesce(p_unit, ''), v_job, v_mail, v_alt, v_status, v_wno, left(coalesce(p_needs, ''), 500));
  insert into public.registration_sessions (reg_id, session_id) select v_reg, unnest(v_sids);
  return jsonb_build_object('ok', true, 'reg_id', v_reg, 'status', v_status, 'waitlist_no', v_wno);
end $$;

/* ---------- 取消：遞補改為同名額池 ---------- */
create or replace function public.wcp_cancel(p_emp text, p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_promo text;
begin
  select * into v_r from public.registrations where reg_id = p_reg and emp_id = public.wcp_norm_emp(p_emp);
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'ALREADY', 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  if exists (select 1 from public.sessions where course_id = v_r.course_id and date is not null and date < (now() at time zone 'Asia/Taipei')::date) then
    return jsonb_build_object('ok', false, 'code', 'STARTED', 'message', '課程已開始，請聯絡承辦人取消');
  end if;
  update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = left(coalesce(p_reason, ''), 200)
   where reg_id = p_reg;
  if v_r.status in ('registered', 'pending') then v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category); end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

create or replace function public.admin_cancel_registration(p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_promo text;
begin
  perform public.admin_require();
  select * into v_r from public.registrations where reg_id = p_reg;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), '承辦人取消'), 200)
   where reg_id = p_reg;
  if v_r.status in ('registered', 'pending') then v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category); end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

/* ---------- 公開課程清單：加上分流名額 ---------- */
create or replace function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c order by c->>'first_date' nulls last, c->>'course_id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'course_id', co.course_id, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', case when q.info is not null
          then greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0) + greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)
          else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end,
      'quota', case when q.info is not null then jsonb_build_object(
          'doctor', jsonb_build_object('cap', q.info -> 'doctor' -> 'cap', 'left', greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0)),
          'medical', jsonb_build_object('cap', q.info -> 'medical' -> 'cap', 'left', greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)),
          'screened', (q.info ->> 'exclude_completed') <> '' or jsonb_array_length(q.info -> 'exclude_lists') > 0) end,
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
    cross join lateral (select public.wcp_quota_info(co) as info) q
    where co.status in ('open', 'closed', 'running')
  ) x;
$$;

/* ---------- 承辦人：課程列表加上總報名筆數與分流名額 ---------- */
create or replace function public.admin_lg_courses() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x ->> 'first_date' desc nulls first, x ->> 'course_id' desc) from (
    select jsonb_build_object(
      'course_id', c.course_id, 'title', c.title, 'status', public.wcp_eff_status(c),
      'first_date', coalesce(d.first, ''), 'last_date', coalesce(d.last, ''), 'dates', coalesce(d.dates, '[]'::jsonb),
      'registered', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'registered'),
      'pending', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'pending'),
      'waitlisted', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'),
      'reg_total', (select count(*) from public.registrations r where r.course_id = c.course_id),
      'quota', public.wcp_quota_info(c),
      'capacity', c.capacity,
      'open_tasks', (select count(*) from public.tasks t where t.course_id = c.course_id and not t.done),
      'reg_open_at', public.wcp_tp(c.reg_open_at), 'reg_close_at', public.wcp_tp(c.reg_close_at),
      'created_at', public.wcp_tp(c.created_at),
      'cert_hours', coalesce(c.cert_hours, (select sum(s.hours) from public.sessions s where s.course_id = c.course_id), 0),
      'course_type', c.course_type, 'mode', c.mode) as x
    from public.courses c
    left join lateral (select min(s.date)::text first, max(s.date)::text last,
                              jsonb_agg(s.date::text order by s.date) dates
                         from public.sessions s where s.course_id = c.course_id and s.date is not null) d on true
    where c.status <> 'cancelled') t), '[]'::jsonb);
end $$;

/* ---------- 承辦人：篩選檢查、排除名單、名冊職類對照 ---------- */
create function public.admin_lg_screen_check(p_course text, p_emp text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return public.wcp_screen(p_course, p_emp) || jsonb_build_object('quota', (select public.wcp_quota_info(c) from public.courses c where c.course_id = p_course));
end $$;

create function public.admin_lg_course_quota(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (select public.wcp_quota_info(c) from public.courses c where c.course_id = p_course);
end $$;

create function public.admin_lg_screen_lists() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('name', list_name, 'count', n, 'updated_at', public.wcp_tp(t)) order by list_name)
                     from (select list_name, count(*) n, max(added_at) t from public.screen_lists group by list_name) x), '[]'::jsonb);
end $$;

-- 匯入名單：只認員工代號（姓名可有可無）；p_replace = true 時先清空該名單
create function public.admin_lg_screen_list_import(p_name text, p_rows jsonb, p_replace boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text := trim(coalesce(p_name, '')); x jsonb; v_emp text; v_add int := 0; v_skip int := 0; v_before int;
begin
  perform public.admin_require();
  if char_length(v_name) not between 1 and 40 then raise exception '名單名稱有誤：請填 1–40 個字'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception '名單資料有誤'; end if;
  select count(*) into v_before from public.screen_lists where list_name = v_name;
  if p_replace then delete from public.screen_lists where list_name = v_name; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    v_emp := public.wcp_norm_emp(x ->> 'emp_id');
    if v_emp = '' or v_emp !~ '^[A-Za-z0-9]{2,20}$' then v_skip := v_skip + 1; continue; end if;
    insert into public.screen_lists (list_name, emp_id, name) values (v_name, v_emp, left(trim(coalesce(x ->> 'name', '')), 40))
      on conflict (list_name, emp_id) do update set name = case when excluded.name <> '' then excluded.name else public.screen_lists.name end;
    v_add := v_add + 1;
  end loop;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'screen_list.import', 'screen_lists', v_name,
          jsonb_build_object('count', v_before), jsonb_build_object('rows', v_add, 'skipped', v_skip, 'replace', p_replace,
            'count', (select count(*) from public.screen_lists where list_name = v_name)));
  return jsonb_build_object('name', v_name, 'rows', v_add, 'skipped', v_skip, 'count', (select count(*) from public.screen_lists where list_name = v_name));
end $$;

create function public.admin_lg_screen_list_clear(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  delete from public.screen_lists where list_name = p_name;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'screen_list.clear', 'screen_lists', p_name, jsonb_build_object('count', v_n), null);
  return jsonb_build_object('name', p_name, 'deleted', v_n);
end $$;

-- 名冊職類對照（只有人數與職稱文字，不含個人資料）：確認「醫師／醫事／其他」判斷是否正確
create function public.admin_lg_roster_jobs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (with j as (
      select coalesce(nullif(trim(job), ''), trim(coalesce(title, ''))) raw from public.staff where coalesce(active, true)),
    k as (select raw, public.wcp_job_of(raw) cat, public.wcp_pool(raw) pool from j)
    select jsonb_build_object(
      'total', (select count(*) from k),
      'doctor', (select count(*) from k where pool = 'doctor'),
      'medical', (select count(*) from k where pool = 'medical'),
      'admin', (select count(*) from k where cat = '行政'),
      'unknown', (select count(*) from k where pool = '' and cat <> '行政'),
      'unknown_jobs', coalesce((select jsonb_agg(jsonb_build_object('job', case when raw = '' then '（空白）' else raw end, 'n', n) order by n desc)
                                  from (select raw, count(*) n from k where pool = '' and cat <> '行政' group by raw order by n desc limit 30) u), '[]'::jsonb)));
end $$;

/* ---------- 刪除課程：任何狀態、只要從來沒有報名紀錄即可 ---------- */
create or replace function public.admin_lg_course_delete(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if exists (select 1 from public.registrations where course_id = p_course) then raise exception '這門課已有報名紀錄，不能刪除'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.delete', 'courses', p_course,
          jsonb_build_object('title', c.title, 'status', c.status, 'sessions', (select count(*) from public.sessions where course_id = p_course)), null);
  delete from public.courses where course_id = p_course;
  return jsonb_build_object('course_id', p_course, 'deleted', true);
end $$;

revoke all on function public.wcp_pool(text), public.wcp_quota_on(jsonb), public.wcp_screen(text, text), public.wcp_pool_taken(text, text),
  public.wcp_quota_info(public.courses), public.wcp_promote_next(text, text) from public, anon, authenticated;
revoke all on function public.wcp_register(text, text, text, text, text, text[], text, text, text), public.wcp_cancel(text, text, text) from public, anon, authenticated;
revoke all on function public.admin_lg_screen_check(text, text), public.admin_lg_course_quota(text), public.admin_lg_screen_lists(),
  public.admin_lg_screen_list_import(text, jsonb, boolean), public.admin_lg_screen_list_clear(text), public.admin_lg_roster_jobs() from public, anon;
grant execute on function public.admin_lg_screen_check(text, text), public.admin_lg_course_quota(text), public.admin_lg_screen_lists(),
  public.admin_lg_screen_list_import(text, jsonb, boolean), public.admin_lg_screen_list_clear(text), public.admin_lg_roster_jobs() to authenticated;
