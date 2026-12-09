/* 臨床教師名單：每天 06:00（台灣時間）由後台函式 sync-cfd-teachers 讀師培中心「臨床教師認證系統」的唯讀 API，
   整份取代 screen_lists 裡名為「臨床教師」的名單；報名資格篩選新增「限定名單」（允許清單）。
   - 金鑰只在 Edge Function Secrets（CFD_SHARE_KEY），資料庫與前端都沒有
   - 函式只接受帶「同步通行碼」（app_secrets.cfd_sync）的呼叫；通行碼只有資料庫排程與承辦人「立即同步」會帶
   - 只存員工代號（API 沒有姓名，也不另外補）；名單只用於報名資格 */

insert into public.app_secrets (name, value) values ('cfd_sync', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (name) do nothing;
insert into public.app_settings (key, value) values
  ('cfd_sync_url', to_jsonb('https://nucsgbrkvygxxzoysssn.supabase.co/functions/v1/sync-cfd-teachers'::text)),
  ('cfd_sync_status', '{}'::jsonb)
on conflict (key) do nothing;

create table public.cfd_sync_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  trigger    text not null default 'cron',       -- cron／manual
  ok         boolean not null,
  rows       integer,
  error      text not null default '',
  data_as_of text not null default ''
);
alter table public.cfd_sync_log enable row level security;
revoke all on public.cfd_sync_log from anon, authenticated;

/* ---------- 給同步函式用（只允許 service role）---------- */
create function public.wcp_cfd_token_ok(p_token text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_token, '') <> '' and p_token = (select value from public.app_secrets where name = 'cfd_sync') $$;

-- 整份取代「臨床教師」名單；少於 100 筆不更新（防呆，避免名單被清空）
create function public.wcp_cfd_replace(p_emps jsonb, p_trigger text, p_as_of text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_before int;
begin
  select count(distinct public.wcp_norm_emp(x)) into v_n from jsonb_array_elements_text(p_emps) x where public.wcp_norm_emp(x) ~ '^[A-Za-z0-9]{2,20}$';
  if v_n < 100 then
    perform public.wcp_cfd_log(false, v_n, '名單只有 ' || v_n || ' 筆，少於 100 筆，未更新', p_trigger, p_as_of);
    return jsonb_build_object('ok', false, 'rows', v_n);
  end if;
  select count(*) into v_before from public.screen_lists where list_name = '臨床教師';
  delete from public.screen_lists where list_name = '臨床教師';
  insert into public.screen_lists (list_name, emp_id, name)
  select distinct '臨床教師', public.wcp_norm_emp(x), '' from jsonb_array_elements_text(p_emps) x where public.wcp_norm_emp(x) ~ '^[A-Za-z0-9]{2,20}$';
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values ('cfd-sync', 'screen_list.sync', 'screen_lists', '臨床教師', jsonb_build_object('count', v_before), jsonb_build_object('count', v_n, 'trigger', p_trigger));
  perform public.wcp_cfd_log(true, v_n, '', p_trigger, p_as_of);
  return jsonb_build_object('ok', true, 'rows', v_n);
end $$;

create function public.wcp_cfd_log(p_ok boolean, p_rows int, p_err text, p_trigger text, p_as_of text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cfd_sync_log (trigger, ok, rows, error, data_as_of) values (coalesce(nullif(p_trigger, ''), 'cron'), p_ok, p_rows, left(coalesce(p_err, ''), 300), left(coalesce(p_as_of, ''), 40));
  delete from public.cfd_sync_log where at < now() - interval '180 days';
  insert into public.app_settings (key, value, updated_at) values ('cfd_sync_status',
    jsonb_build_object('at', public.wcp_tp(now()), 'ok', p_ok, 'rows', p_rows, 'error', left(coalesce(p_err, ''), 300), 'data_as_of', coalesce(p_as_of, ''), 'trigger', p_trigger)
      || case when p_ok then jsonb_build_object('last_ok', public.wcp_tp(now())) else jsonb_build_object('last_ok', (select value ->> 'last_ok' from public.app_settings where key = 'cfd_sync_status')) end, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

revoke all on function public.wcp_cfd_token_ok(text), public.wcp_cfd_replace(jsonb, text, text), public.wcp_cfd_log(boolean, int, text, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.wcp_cfd_token_ok(text), public.wcp_cfd_replace(jsonb, text, text), public.wcp_cfd_log(boolean, int, text, text, text) to service_role';
  end if;
end $$;

/* ---------- 叫醒同步函式（排程每天一次；承辦人「立即同步」每分鐘最多一次）---------- */
create function public.wcp_cfd_kick(p_trigger text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text := (select value #>> '{}' from public.app_settings where key = 'cfd_sync_url');
begin
  if coalesce(v_url, '') = '' or to_regnamespace('net') is null then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 30000)'
    using v_url, jsonb_build_object('trigger', p_trigger),
          jsonb_build_object('Content-Type', 'application/json', 'x-wcp-sync', (select value from public.app_secrets where name = 'cfd_sync'));
end $$;
revoke all on function public.wcp_cfd_kick(text) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-cfd-teachers', '0 22 * * *', 'select public.wcp_cfd_kick(''cron'')');  -- 台灣時間 06:00
  end if;
end $$;

create function public.admin_lg_cfd_sync_now() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz := (select max(at) from public.cfd_sync_log where trigger = 'manual');
begin
  perform public.admin_require();
  if v_last is not null and v_last > now() - interval '60 seconds' then raise exception '剛剛才同步過，請 1 分鐘後再試'; end if;
  insert into public.cfd_sync_log (trigger, ok, rows, error) values ('manual', true, null, '已送出，等待結果');
  perform public.wcp_cfd_kick('manual');
  return jsonb_build_object('sent', true);
end $$;

create function public.admin_lg_cfd_sync_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select value from public.app_settings where key = 'cfd_sync_status'), '{}'::jsonb)
    || jsonb_build_object('count', (select count(*) from public.screen_lists where list_name = '臨床教師'),
         'log', coalesce((select jsonb_agg(jsonb_build_object('at', public.wcp_tp(at), 'trigger', trigger, 'ok', ok, 'rows', rows, 'error', error) order by at desc)
                            from (select * from public.cfd_sync_log order by at desc limit 10) z), '[]'::jsonb));
end $$;
revoke all on function public.admin_lg_cfd_sync_now(), public.admin_lg_cfd_sync_status() from public, anon;
grant execute on function public.admin_lg_cfd_sync_now(), public.admin_lg_cfd_sync_status() to authenticated;

/* ---------- 「臨床教師」由系統同步：承辦人不能手動匯入或清空 ---------- */
create or replace function public.admin_lg_screen_list_import(p_name text, p_rows jsonb, p_replace boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text := trim(coalesce(p_name, '')); x jsonb; v_emp text; v_add int := 0; v_skip int := 0; v_before int;
begin
  perform public.admin_require();
  if v_name = '臨床教師' then raise exception '「臨床教師」名單每天由認證系統自動同步，不能手動匯入'; end if;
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

create or replace function public.admin_lg_screen_list_clear(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  if p_name = '臨床教師' then raise exception '「臨床教師」名單每天由認證系統自動同步，不能手動清空'; end if;
  delete from public.screen_lists where list_name = p_name;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'screen_list.clear', 'screen_lists', p_name, jsonb_build_object('count', v_n), null);
  return jsonb_build_object('name', p_name, 'deleted', v_n);
end $$;

/* ---------- 報名資格：加上「限定名單」（allow_lists：至少在其中一份名單上才能報名）---------- */
create or replace function public.wcp_screen(p_course text, p_emp text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.courses%rowtype; r jsonb; v_emp text := public.wcp_norm_emp(p_emp);
  s public.staff%rowtype; v_raw text := ''; v_job text := ''; v_pool text := '';
  v_reasons text[] := '{}'; v_kw text; v_lists text[]; v_allow text[]; v_hit text; v_on boolean;
begin
  select * into c from public.courses where course_id = p_course;
  r := coalesce(c.audience_rule, '{}'::jsonb);
  v_on := public.wcp_quota_on(r);
  v_kw := nullif(trim(coalesce(r ->> 'exclude_completed', '')), '');
  select coalesce(array_agg(x), '{}') into v_lists from jsonb_array_elements_text(case when jsonb_typeof(r -> 'exclude_lists') = 'array' then r -> 'exclude_lists' else '[]'::jsonb end) x;
  select coalesce(array_agg(x), '{}') into v_allow from jsonb_array_elements_text(case when jsonb_typeof(r -> 'allow_lists') = 'array' then r -> 'allow_lists' else '[]'::jsonb end) x;
  if not v_on and v_kw is null and cardinality(v_lists) = 0 and cardinality(v_allow) = 0 then
    return jsonb_build_object('on', false, 'verdict', 'ok');
  end if;

  select * into s from public.staff where emp_id = v_emp;
  if found then
    v_raw := trim(concat_ws('／', nullif(trim(s.job), ''), nullif(trim(s.title), '')));
    v_job := public.wcp_staff_job(s.job, s.title);
  end if;
  v_pool := public.wcp_pool(v_job);

  if cardinality(v_allow) > 0 and not exists (select 1 from public.screen_lists l where l.emp_id = v_emp and l.list_name = any (v_allow)) then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', v_pool, 'reasons', jsonb_build_array('不在限定名單'),
                              'allow', to_jsonb(v_allow), 'in_roster', s.emp_id is not null);
  end if;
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
  if v_on and v_job = '行政' then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array('非醫師或醫事人員'), 'in_roster', true);
  end if;
  if v_on and v_pool = '' then
    return jsonb_build_object('on', true, 'verdict', 'review', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array(case when s.emp_id is null then '全院名冊查無此人' else '名冊職類無法判斷（' || left(v_raw, 30) || '）' end),
                              'in_roster', s.emp_id is not null);
  end if;
  return jsonb_build_object('on', true, 'verdict', 'ok', 'job', v_job, 'pool', v_pool, 'reasons', '[]'::jsonb, 'in_roster', s.emp_id is not null);
end $$;

/* ---------- 報名：限定名單的提示文字 ---------- */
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
      case when v_scr -> 'reasons' ? '不在限定名單' then '本課程僅限「' || (select string_agg(x, '、') from jsonb_array_elements_text(v_scr -> 'allow') x) || '」報名（以師培中心認證效期內名單為準），如有疑問請聯絡承辦人。'
           when v_scr -> 'reasons' ? '非醫師或醫事人員' then '本課程僅開放醫師與醫事人員報名，如有疑問請聯絡承辦人。'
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


/* ---------- 公開課程清單：加上限定名單（報名頁「報名對象」顯示用，只有名單名稱）---------- */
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
      'allow_lists', case when jsonb_typeof(co.audience_rule -> 'allow_lists') = 'array' then co.audience_rule -> 'allow_lists' else '[]'::jsonb end,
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

