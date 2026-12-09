/* 全院名冊 v2 ＋ 身分證後四碼驗證（12/9）
   - 名冊：直接上傳後台匯出檔；保存執業登記類別（license）；更新改為「有就更新、名單沒有的標記停用」，不刪除
   - 後四碼：瀏覽器只取後四碼送進來，立刻以密鑰雜湊後存放（learner_pins），資料庫不存原始數字
   - 驗證：學員登入（報名、取消、我的學習專區）與現場簽到／簽退；課後問卷不需要
   - 開關 app_settings.pin_required（預設關閉）；同一員代錯 5 次鎖 15 分鐘（與登入共用 login_attempts）
   - 沒有身分證資料的人：承辦人設臨時四碼（temp_hash） */

alter table public.staff add column if not exists license text not null default '';

create table public.learner_pins (
  emp_id      text primary key,
  roster_hash text,
  temp_hash   text,
  temp_name   text not null default '',
  temp_set_at timestamptz,
  updated_at  timestamptz not null default now()
);
alter table public.learner_pins enable row level security;
revoke all on public.learner_pins from anon, authenticated;

insert into public.app_secrets (name, value) values ('pin', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (name) do nothing;
insert into public.app_settings (key, value) values ('pin_required', 'false'::jsonb) on conflict (key) do nothing;

create function public.wcp_pin_hash(p_emp text, p_pin text) returns text language sql stable set search_path = '' as $$
  select encode(sha256(convert_to((select value from public.app_secrets where name = 'pin') || '|pin|' || public.wcp_norm_emp(p_emp) || '|' || upper(trim(p_pin)), 'UTF8')), 'hex') $$;

create function public.wcp_pin_on() returns boolean language sql stable set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.app_settings where key = 'pin_required'), false) $$;

-- 驗證後四碼：回傳 null＝通過；否則回傳錯誤（會累計錯誤次數）
create function public.wcp_pin_gate(p_emp text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp); p public.learner_pins%rowtype; t public.login_attempts%rowtype; v_h text; v_left int;
begin
  if not public.wcp_pin_on() then return null; end if;
  select * into t from public.login_attempts where key = 'pin:' || v_emp;
  if t.locked_until is not null and t.locked_until > now() then
    return jsonb_build_object('ok', false, 'code', 'PIN_LOCKED', 'message', '身分證後四碼錯誤次數過多，請 15 分鐘後再試，或洽承辦人');
  end if;
  select * into p from public.learner_pins where emp_id = v_emp;
  if p.roster_hash is null and p.temp_hash is null then
    return jsonb_build_object('ok', false, 'code', 'NO_PIN', 'message', '系統中沒有您的身分證資料，請洽承辦人取得登入碼');
  end if;
  if coalesce(trim(p_pin), '') = '' then
    return jsonb_build_object('ok', false, 'code', 'NEED_PIN', 'message', '請輸入身分證後四碼');
  end if;
  v_h := public.wcp_pin_hash(v_emp, p_pin);
  if v_h = p.roster_hash or v_h = p.temp_hash then
    delete from public.login_attempts where key = 'pin:' || v_emp;
    return null;
  end if;
  insert into public.login_attempts as a (key, fails, updated_at) values ('pin:' || v_emp, 1, now())
  on conflict (key) do update set fails = a.fails + 1, updated_at = now(),
    locked_until = case when a.fails + 1 >= 5 then now() + interval '15 minutes' else null end
  returning greatest(0, 5 - fails) into v_left;
  return jsonb_build_object('ok', false, 'code', 'PIN_WRONG', 'message',
    case when v_left = 0 then '身分證後四碼錯誤次數過多，請 15 分鐘後再試，或洽承辦人' else '身分證後四碼不正確（再錯 ' || v_left || ' 次將暫停 15 分鐘）' end);
end $$;

/* ---------- 學員登入：加上後四碼 ---------- */
create function public.wcp_login(p_emp text, p_name text, p_email text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp  text := public.wcp_norm_emp(p_emp);
  v_name text := public.wcp_norm_name(p_name);
  v_mail text := lower(trim(coalesce(p_email, '')));
  v_try  public.login_attempts%rowtype;
  v_rec  public.staff%rowtype;
  v_pin  jsonb;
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
    v_pin := public.wcp_pin_gate(v_emp, p_pin);
    if v_pin is not null then return v_pin; end if;
    delete from public.login_attempts where key = v_emp;
    return jsonb_build_object('ok', true, 'emp_id', v_emp, 'name', v_rec.name, 'email', coalesce(nullif(v_mail, ''), v_rec.email),
      'verified', true, 'unit', v_rec.unit, 'title', v_rec.title, 'job', v_rec.job);
  end if;

  -- 名冊查不到（新進、院外人員）：開啟後四碼驗證時，需由承辦人設臨時四碼；並需自填信箱
  v_pin := public.wcp_pin_gate(v_emp, p_pin);
  if v_pin is not null then return v_pin; end if;
  if v_mail = '' then
    return jsonb_build_object('ok', false, 'code', 'NEED_EMAIL', 'message', '全院名冊中找不到這個員工代號，請再填寫您的信箱');
  end if;
  return jsonb_build_object('ok', true, 'emp_id', v_emp, 'name', trim(p_name), 'email', v_mail,
    'verified', false, 'unit', '', 'title', '', 'job', '');
end $$;

-- 舊的三個參數版本：改為呼叫新版（開啟驗證時沒有後四碼就不能登入）
create or replace function public.wcp_login(p_emp text, p_name text, p_email text) returns jsonb
language sql security definer set search_path = '' as $$ select public.wcp_login(p_emp, p_name, p_email, null::text) $$;

-- 給學員頁面：目前是否需要輸入後四碼
create function public.pub_settings() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pin', public.wcp_pin_on()) $$;
grant execute on function public.pub_settings() to anon, authenticated;

/* ---------- 現場簽到／簽退：加上後四碼 ---------- */
create function public.checkin_scan(p_session text, p_mode text, p_tok text, p_emp text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; g jsonb; s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; a public.attendance%rowtype;
begin
  v := public.wcp_ck_pre(p_session, p_mode, p_tok, p_emp, p_name, false);
  if not (v ->> 'ok')::boolean then return v; end if;
  g := public.wcp_pin_gate(v ->> 'emp', p_pin);
  if g is not null then return g; end if;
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

create or replace function public.checkin_scan(p_session text, p_mode text, p_tok text, p_emp text, p_name text) returns jsonb
language sql security definer set search_path = '' as $$ select public.checkin_scan(p_session, p_mode, p_tok, p_emp, p_name, null::text) $$;

-- 現場報名：用簽到時拿到的現場報名券（已驗過後四碼）就不再驗；直接用 QR 權杖時要驗
create or replace function public.checkin_walkin(p_session text, p_mode text, p_tok text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; g jsonb; s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; v_errs text[] := '{}'; v_mail text := lower(trim(coalesce(p ->> 'email', '')));
begin
  if p_mode <> 'in' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '現場報名請掃描「簽到」的 QR'); end if;
  v := public.wcp_ck_pre(p_session, 'in', p_tok, p ->> 'emp_id', p ->> 'name', true);
  if not (v ->> 'ok')::boolean then return v; end if;
  if not public.wcp_ck_ticket_ok(p_session, v ->> 'emp', p_tok) then
    g := public.wcp_pin_gate(v ->> 'emp', p ->> 'pin');
    if g is not null then return g; end if;
  end if;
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
grant execute on function public.checkin_scan(text, text, text, text, text, text) to anon, authenticated;

/* ---------- 名冊：職類判斷改看執業登記（任何一張醫師執照就算醫師） ---------- */
create function public.wcp_license_cat(p_lic text) returns text language sql immutable set search_path = '' as $$
  select case
    when coalesce(trim(p_lic), '') in ('', '無') then ''
    when p_lic ~ '醫師執照' then '醫師'
    when p_lic ~ '護理師|護士|助產' then '護理'
    when p_lic ~ '執照|證書' then '醫事職類（含醫技、藥師、治療師等）'
    else '' end $$;

create or replace function public.wcp_staff_job(p_job text, p_title text) returns text language sql immutable set search_path = '' as $$
  select case
    when public.wcp_job_of(p_job) in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政') then public.wcp_job_of(p_job)
    when public.wcp_job_of(p_title) in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政') then public.wcp_job_of(p_title)
    else '' end $$;

-- 名冊職類對照：多了「各執業登記類別人數與歸類」
create or replace function public.admin_lg_roster_jobs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (with k as (
      select public.wcp_staff_job(job, title) cat, trim(concat_ws('／', nullif(trim(job), ''), nullif(trim(title), ''))) raw, license
        from public.staff where coalesce(active, true)),
    l as (select trim(x) lic from k, unnest(string_to_array(k.license, '、')) x where trim(x) <> '')
    select jsonb_build_object(
      'total', (select count(*) from k),
      'doctor', (select count(*) from k where public.wcp_pool(cat) = 'doctor'),
      'medical', (select count(*) from k where public.wcp_pool(cat) = 'medical'),
      'admin', (select count(*) from k where cat = '行政'),
      'unknown', (select count(*) from k where cat = ''),
      'unknown_jobs', coalesce((select jsonb_agg(jsonb_build_object('job', case when raw = '' then '（空白）' else raw end, 'n', n) order by n desc)
                                  from (select raw, count(*) n from k where cat = '' group by raw order by n desc limit 40) u), '[]'::jsonb),
      'licenses', coalesce((select jsonb_agg(jsonb_build_object('license', lic, 'n', n, 'cat', case public.wcp_pool(public.wcp_license_cat(lic)) when 'doctor' then '醫師' when 'medical' then '醫事' else '—' end) order by n desc)
                              from (select lic, count(*) n from l group by lic) z), '[]'::jsonb)));
end $$;

/* ---------- 名冊上傳 v2：先預覽、再更新；有就更新、沒有就新增、這次名單沒有的標記停用 ---------- */
-- p_rows：[{emp_id, name, email, unit, title, job, license, pin?}]；p_commit = false 只回傳預覽（不寫入，也不應帶 pin）
create function public.admin_lg_staff_import2(p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_new int; v_chg int; v_off int; v_total int; v_pins int; v_nopin int; v_back int;
begin
  perform public.admin_require();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 100 then raise exception '名冊筆數太少，請確認是否選錯檔案'; end if;
  create temp table if not exists wcp_imp (emp_id text primary key, name text, email text, unit text, title text, job text, license text, pin text) on commit drop;
  truncate wcp_imp;
  insert into wcp_imp
  select distinct on (public.wcp_norm_emp(x ->> 'emp_id')) public.wcp_norm_emp(x ->> 'emp_id'), trim(x ->> 'name'), lower(trim(coalesce(x ->> 'email', ''))),
         trim(coalesce(x ->> 'unit', '')), trim(coalesce(x ->> 'title', '')), trim(coalesce(x ->> 'job', '')), left(trim(coalesce(x ->> 'license', '')), 500),
         case when upper(trim(coalesce(x ->> 'pin', ''))) ~ '^[0-9A-Z]{4}$' then upper(trim(x ->> 'pin')) end
    from jsonb_array_elements(p_rows) x
   where public.wcp_norm_emp(x ->> 'emp_id') <> '' and trim(coalesce(x ->> 'name', '')) <> '';
  select count(*) into v_total from wcp_imp;
  select count(*) into v_new from wcp_imp i where not exists (select 1 from public.staff s where s.emp_id = i.emp_id);
  select count(*) into v_back from wcp_imp i join public.staff s on s.emp_id = i.emp_id where not s.active;
  select count(*) into v_chg from wcp_imp i join public.staff s on s.emp_id = i.emp_id
   where s.active and (s.name, s.email, s.unit, s.title, s.job, s.license) is distinct from (i.name, i.email, i.unit, i.title, i.job, i.license);
  select count(*) into v_off from public.staff s where s.active and not exists (select 1 from wcp_imp i where i.emp_id = s.emp_id);
  select count(*) into v_pins from wcp_imp where pin is not null;
  if not p_commit then
    return jsonb_build_object('commit', false, 'total', v_total, 'new', v_new, 'changed', v_chg, 'back', v_back, 'deactivate', v_off,
      'doctor', (select count(*) from wcp_imp where public.wcp_pool(public.wcp_staff_job(job, title)) = 'doctor'),
      'medical', (select count(*) from wcp_imp where public.wcp_pool(public.wcp_staff_job(job, title)) = 'medical'),
      'admin', (select count(*) from wcp_imp where public.wcp_staff_job(job, title) = '行政'),
      'unknown', (select count(*) from wcp_imp where public.wcp_staff_job(job, title) = ''));
  end if;
  if v_off > v_total then raise exception '這份名單只有 % 人，但會讓 % 位在職人員變成停用，請確認是否選錯檔案', v_total, v_off; end if;

  insert into public.staff as s (emp_id, name, email, unit, title, job, license, active, imported_at)
  select emp_id, name, email, unit, title, job, license, true, now() from wcp_imp
  on conflict (emp_id) do update set name = excluded.name, email = excluded.email, unit = excluded.unit, title = excluded.title,
    job = excluded.job, license = excluded.license, active = true, imported_at = now();
  update public.staff s set active = false where s.active and not exists (select 1 from wcp_imp i where i.emp_id = s.emp_id);

  -- 後四碼：這次有帶的才更新（沒帶的保留原本的，避免匯出漏欄位就全部失效）
  insert into public.learner_pins as p (emp_id, roster_hash, updated_at)
  select emp_id, public.wcp_pin_hash(emp_id, pin), now() from wcp_imp where pin is not null
  on conflict (emp_id) do update set roster_hash = excluded.roster_hash, updated_at = now();
  select count(*) into v_nopin from public.staff s where s.active
     and not exists (select 1 from public.learner_pins p where p.emp_id = s.emp_id and (p.roster_hash is not null or p.temp_hash is not null));

  insert into public.app_settings (key, value, updated_at) values ('staff_imported_at', to_jsonb(public.wcp_tp(now())), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'staff.import2', 'staff', 'upload',
          jsonb_build_object('total', v_total, 'new', v_new, 'changed', v_chg, 'back', v_back, 'deactivated', v_off, 'pins', v_pins));
  return jsonb_build_object('commit', true, 'total', v_total, 'new', v_new, 'changed', v_chg, 'back', v_back, 'deactivated', v_off, 'pins', v_pins, 'no_pin', v_nopin);
end $$;

/* ---------- 承辦人：名冊狀態、後四碼開關、臨時四碼 ---------- */
create function public.admin_lg_roster_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object(
    'imported_at', coalesce((select value #>> '{}' from public.app_settings where key = 'staff_imported_at'), (select public.wcp_tp(max(imported_at)) from public.staff)),
    'days', (select extract(day from now() - coalesce((select (value #>> '{}')::timestamp at time zone 'Asia/Taipei' from public.app_settings where key = 'staff_imported_at'),
                                                     (select max(imported_at) from public.staff)))::int),
    'active', (select count(*) from public.staff where active),
    'with_pin', (select count(*) from public.staff s where s.active and exists (select 1 from public.learner_pins p where p.emp_id = s.emp_id and p.roster_hash is not null)),
    'temp', coalesce((select jsonb_agg(jsonb_build_object('emp_id', p.emp_id, 'name', coalesce(s.name, p.temp_name), 'set_at', public.wcp_tp(p.temp_set_at), 'in_roster', s.emp_id is not null) order by p.temp_set_at desc)
                        from public.learner_pins p left join public.staff s on s.emp_id = p.emp_id where p.temp_hash is not null), '[]'::jsonb),
    'pin_on', public.wcp_pin_on());
end $$;

create function public.admin_lg_pin_switch(p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  insert into public.app_settings (key, value, updated_at) values ('pin_required', to_jsonb(coalesce(p_on, false)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), case when p_on then 'pin.on' else 'pin.off' end, 'app_settings', 'pin_required', jsonb_build_object('on', p_on));
  return jsonb_build_object('pin_on', public.wcp_pin_on());
end $$;

-- 臨時四碼：p_pin 空白＝刪除
create function public.admin_lg_pin_temp(p_emp text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp); v_pin text := upper(trim(coalesce(p_pin, '')));
begin
  perform public.admin_require();
  if v_emp = '' then raise exception '資料有誤：請填員工代號'; end if;
  if v_pin = '' then
    update public.learner_pins set temp_hash = null, temp_set_at = null, temp_name = '', updated_at = now() where emp_id = v_emp;
  else
    if v_pin !~ '^[0-9]{4}$' then raise exception '資料有誤：臨時登入碼請填 4 位數字'; end if;
    insert into public.learner_pins as p (emp_id, temp_hash, temp_name, temp_set_at, updated_at)
    values (v_emp, public.wcp_pin_hash(v_emp, v_pin), left(trim(coalesce(p_name, '')), 40), now(), now())
    on conflict (emp_id) do update set temp_hash = excluded.temp_hash, temp_name = excluded.temp_name, temp_set_at = now(), updated_at = now();
  end if;
  delete from public.login_attempts where key = 'pin:' || v_emp;  -- 順便解除鎖定
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), case when v_pin = '' then 'pin.temp_clear' else 'pin.temp_set' end, 'learner_pins', v_emp, null);
  return jsonb_build_object('emp_id', v_emp, 'set', v_pin <> '');
end $$;

revoke all on function public.wcp_pin_hash(text, text), public.wcp_pin_on(), public.wcp_pin_gate(text, text), public.wcp_license_cat(text),
  public.wcp_login(text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_lg_staff_import2(jsonb, boolean), public.admin_lg_roster_status(), public.admin_lg_pin_switch(boolean),
  public.admin_lg_pin_temp(text, text, text) from public, anon;
grant execute on function public.admin_lg_staff_import2(jsonb, boolean), public.admin_lg_roster_status(), public.admin_lg_pin_switch(boolean),
  public.admin_lg_pin_temp(text, text, text) to authenticated;
