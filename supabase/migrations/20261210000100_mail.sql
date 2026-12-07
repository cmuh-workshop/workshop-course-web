-- 3-2：報名通知信（院內 365 信箱寄出）
-- 報名狀態一變（報名成功、候補、候補轉正取、取消）就自動排入寄信佇列，後台函式 mail 立即寄出；
-- 失敗的每分鐘重試，最多 3 次。寄信失敗不影響報名本身。
-- 微軟授權（refresh token）在函式內加密後才存進 mail_settings，網頁端與資料庫都看不到明文。

create table public.mail_settings (
  id              integer primary key default 1 check (id = 1),
  sender          text not null default '',        -- 連結的院內信箱
  sender_name     text not null default '',
  token_enc       text not null default '',        -- 加密後的微軟授權
  linked_at       timestamptz,
  linked_by       text not null default '',
  token_ok_at     timestamptz,                     -- 最近一次成功向微軟換到權杖
  token_error     text not null default '',
  token_error_at  timestamptz,
  test_sent_at    timestamptz,                     -- 最近一次測試信寄出
  enabled         boolean not null default false,  -- 開始寄送通知信
  enabled_at      timestamptz,
  worker_url      text not null default ''         -- 後台函式 mail 的網址（排程與即時觸發用）
);
insert into public.mail_settings (id, worker_url)
values (1, 'https://nucsgbrkvygxxzoysssn.supabase.co/functions/v1/mail');

create table public.mail_queue (
  mail_id     bigint generated always as identity primary key,
  kind        text not null check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test')),
  reg_id      text references public.registrations (reg_id) on delete set null,
  course_id   text not null default '',
  to_email    text not null,
  to_name     text not null default '',
  extra       jsonb not null default '{}'::jsonb,  -- 取消原因、是否承辦人代取消、測試信的信件類型
  status      text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'held', 'skipped')),
  attempts    integer not null default 0,
  next_at     timestamptz not null default now(),
  last_error  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  sent_at     timestamptz,
  created_by  text not null default ''
);
create index mail_queue_due_idx on public.mail_queue (next_at) where status = 'queued';
create index mail_queue_reg_idx on public.mail_queue (reg_id);
create index mail_queue_course_idx on public.mail_queue (course_id, mail_id desc);
create trigger mail_queue_touch before update on public.mail_queue for each row execute function public.touch_updated_at();

alter table public.mail_settings enable row level security;
alter table public.mail_queue    enable row level security;
revoke all on public.mail_settings, public.mail_queue from anon, authenticated;

/* ---------- 叫後台函式起來寄信（有 pg_net 才會真的呼叫；本機測試環境略過） ---------- */
create function public.mail_kick(p_action text default 'tick') returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text;
begin
  select worker_url into v_url from public.mail_settings where id = 1;
  if coalesce(v_url, '') = '' or to_regnamespace('net') is null then return; end if;
  if p_action = 'tick' and not exists (select 1 from public.mail_queue where status = 'queued' and next_at <= now())
     and not exists (select 1 from public.mail_queue where status = 'sending' and updated_at < now() - interval '10 minutes') then
    return;  -- 沒有該寄的信就不叫醒函式
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using v_url, jsonb_build_object('action', p_action), '{"Content-Type": "application/json"}'::jsonb;
end $$;

/* ---------- 排入一封信：還沒開始寄送時記為 held（紀錄看得到，但不寄出） ---------- */
create function public.mail_enqueue(p_kind text, p_reg text, p_course text, p_to text, p_name text, p_extra jsonb, p_by text)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_on boolean;
  v_id bigint;
begin
  select enabled and token_enc <> '' into v_on from public.mail_settings where id = 1;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  values (p_kind, p_reg, coalesce(p_course, ''), lower(trim(p_to)), coalesce(p_name, ''), coalesce(p_extra, '{}'::jsonb),
          case when coalesce(v_on, false) or p_kind = 'test' then 'queued' else 'held' end, coalesce(p_by, ''))
  returning mail_id into v_id;
  return v_id;
end $$;

-- 有新信排入就立刻叫函式寄（交易完成後才送出，不拖慢報名）
create function public.mail_queue_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.mail_kick('tick');
  return null;
end $$;
create trigger mail_queue_kick after insert on public.mail_queue for each statement execute function public.mail_queue_after_insert();

/* ---------- 報名狀態變更 → 自動排信 ---------- */
create function public.mail_on_registration() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_kind  text;
  v_admin text := nullif(auth.jwt() ->> 'email', '');  -- 承辦人在總控台操作才有值；學員經 wcp_ 函式為空
  v_extra jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    v_kind := case new.status when 'registered' then 'reg_ok' when 'waitlisted' then 'waitlist' end;
    if v_kind = 'waitlist' then v_extra := jsonb_build_object('waitlist_no', new.waitlist_no); end if;
  elsif new.status is distinct from old.status then
    if old.status = 'waitlisted' and new.status = 'registered' then v_kind := 'promoted';
    elsif new.status = 'cancelled' then
      v_kind := 'cancelled';
      v_extra := jsonb_build_object('by_admin', v_admin is not null, 'reason', new.cancel_reason);
    end if;
  end if;
  if v_kind is null or coalesce(new.email, '') = '' then return new; end if;
  perform public.mail_enqueue(v_kind, new.reg_id, new.course_id, new.email, new.name, v_extra, coalesce(v_admin, 'system'));
  return new;
end $$;
create trigger registrations_mail after insert or update of status on public.registrations
  for each row execute function public.mail_on_registration();

/* ---------- 給後台函式 mail 用的 wcp_mail_ 函式（不開放給網頁） ---------- */

-- 取出該寄的信（最多 p_limit 封），標成寄送中；卡在寄送中超過 10 分鐘的視為中斷，重新寄
create function public.wcp_mail_claim(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  update public.mail_queue set status = 'queued' where status = 'sending' and updated_at < now() - interval '10 minutes';
  with picked as (
    select mail_id from public.mail_queue where status = 'queued' and next_at <= now()
    order by mail_id limit greatest(1, least(p_limit, 50)) for update skip locked),
  upd as (
    update public.mail_queue q set status = 'sending', attempts = q.attempts + 1
      from picked where q.mail_id = picked.mail_id returning q.mail_id)
  select coalesce(jsonb_agg(mail_id order by mail_id), '[]'::jsonb) into v from upd;
  return v;
end $$;

-- 寄一封信需要的全部資料（寄出當下再讀，場次、候補序號都是最新的）
create function public.wcp_mail_data(p_id bigint) returns jsonb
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
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email,
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

-- 寄出前狀態已改變（例如報名成功信還沒寄出就取消了），這封不需要寄
create function public.wcp_mail_skip(p_id bigint, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update public.mail_queue set status = 'skipped', last_error = left(coalesce(p_reason, ''), 300) where mail_id = p_id $$;

-- 寄完回報：成功＝sent；失敗＝依次數重排（1、2 分鐘後），第 3 次或無法重試的錯誤＝failed；
-- p_requeue：授權暫時有問題，這次不算次數，10 分鐘後再試
create function public.wcp_mail_done(p_id bigint, p_ok boolean, p_error text, p_final boolean, p_requeue boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_ok then
    update public.mail_queue set status = 'sent', sent_at = now(), last_error = '' where mail_id = p_id;
  elsif p_requeue then
    update public.mail_queue set status = 'queued', attempts = greatest(0, attempts - 1),
           next_at = now() + interval '10 minutes', last_error = left(coalesce(p_error, ''), 300) where mail_id = p_id;
  else
    update public.mail_queue set
      status = case when p_final or attempts >= 3 then 'failed' else 'queued' end,
      next_at = now() + make_interval(mins => attempts),
      last_error = left(coalesce(p_error, ''), 300)
    where mail_id = p_id;
  end if;
end $$;

create function public.wcp_mail_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) from public.mail_settings s where id = 1 $$;

-- 連結院內信箱成功：存加密後的授權
create function public.wcp_mail_link(p_token_enc text, p_sender text, p_sender_name text, p_by text) returns void
language sql security definer set search_path = '' as $$
  update public.mail_settings set token_enc = p_token_enc, sender = p_sender, sender_name = p_sender_name,
    linked_at = now(), linked_by = p_by, token_ok_at = now(), token_error = '', token_error_at = null where id = 1 $$;

-- 向微軟換權杖的結果：成功時可一併更新授權（微軟會換發新的）；失敗記錄原因供總控台提醒
create function public.wcp_mail_token_result(p_ok boolean, p_token_enc text, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.mail_settings set
    token_enc = case when p_ok and coalesce(p_token_enc, '') <> '' then p_token_enc else token_enc end,
    token_ok_at = case when p_ok then now() else token_ok_at end,
    token_error = case when p_ok then '' else left(coalesce(p_error, ''), 300) end,
    token_error_at = case when p_ok then null else now() end
  where id = 1 $$;

create function public.wcp_mail_test_sent() returns void
language sql security definer set search_path = '' as $$
  update public.mail_settings set test_sent_at = now() where id = 1 $$;

-- 測試信寄出結果
create function public.wcp_mail_status(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', status, 'last_error', last_error) from public.mail_queue where mail_id = p_id $$;

-- 加入行事曆連結：取這筆報名的課程與場次
create function public.wcp_mail_ics(p_reg text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('reg_id', r.reg_id, 'status', r.status,
    'course', jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'online_url', c.online_url),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue)
        order by s.date nulls last, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id where rs.reg_id = r.reg_id), '[]'::jsonb))
  from public.registrations r join public.courses c on c.course_id = r.course_id where r.reg_id = p_reg $$;

-- 承辦人身分（函式先向登入服務確認帳號，再用信箱查清單）
create function public.wcp_is_admin_email(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where email = lower(trim(p_email)) and active) $$;

revoke all on function public.mail_kick(text), public.mail_enqueue(text, text, text, text, text, jsonb, text),
  public.mail_queue_after_insert(), public.mail_on_registration(),
  public.wcp_mail_claim(integer), public.wcp_mail_data(bigint), public.wcp_mail_done(bigint, boolean, text, boolean, boolean), public.wcp_mail_skip(bigint, text),
  public.wcp_mail_settings(), public.wcp_mail_link(text, text, text, text), public.wcp_mail_token_result(boolean, text, text),
  public.wcp_mail_test_sent(), public.wcp_mail_status(bigint), public.wcp_mail_ics(text), public.wcp_is_admin_email(text)
  from public, anon, authenticated;

/* ---------- 總控台用 admin_mail_ 函式 ---------- */

-- 寄信設定頁的總覽（不含授權內容）
create function public.admin_mail_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei';
begin
  perform public.admin_require();
  return (select jsonb_build_object(
      'linked', s.token_enc <> '', 'sender', s.sender, 'sender_name', s.sender_name, 'linked_at', s.linked_at,
      'token_ok_at', s.token_ok_at, 'token_error', s.token_error, 'token_error_at', s.token_error_at,
      'test_sent_at', s.test_sent_at, 'enabled', s.enabled, 'enabled_at', s.enabled_at)
    from public.mail_settings s where s.id = 1) || jsonb_build_object(
      'sent_today', (select count(*) from public.mail_queue where status = 'sent' and sent_at >= v_today),
      'queued', (select count(*) from public.mail_queue where status in ('queued', 'sending')),
      'failed', (select count(*) from public.mail_queue where status = 'failed'),
      'held', (select count(*) from public.mail_queue where status = 'held'),
      'courses', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title) order by c.course_id desc)
                   from public.courses c where exists (select 1 from public.mail_queue q where q.course_id = c.course_id)), '[]'::jsonb));
end $$;

-- 寄信紀錄：可依類型、狀態、課程、單筆報名篩選；p_before 為分頁用（比這個編號舊的）
create function public.admin_mail_log(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by (x ->> 'mail_id')::bigint desc) from (
    select jsonb_build_object('mail_id', q.mail_id, 'kind', q.kind, 'reg_id', q.reg_id, 'course_id', q.course_id,
             'course_title', c.title, 'to_email', q.to_email, 'to_name', q.to_name, 'extra', q.extra, 'status', q.status,
             'attempts', q.attempts, 'last_error', q.last_error, 'created_at', q.created_at, 'sent_at', q.sent_at,
             'next_at', q.next_at, 'created_by', q.created_by) as x
      from public.mail_queue q left join public.courses c on c.course_id = q.course_id
     where (coalesce(p ->> 'kind', '') = '' or q.kind = p ->> 'kind')
       and (coalesce(p ->> 'status', '') = '' or q.status = p ->> 'status'
            or (p ->> 'status' = 'queued' and q.status = 'sending'))
       and (coalesce(p ->> 'course_id', '') = '' or q.course_id = p ->> 'course_id')
       and (coalesce(p ->> 'reg_id', '') = '' or q.reg_id = p ->> 'reg_id')
       and (coalesce(p ->> 'before', '') = '' or q.mail_id < (p ->> 'before')::bigint)
     order by q.mail_id desc
     limit least(greatest(coalesce((p ->> 'limit')::integer, 100), 1), 300)) t), '[]'::jsonb);
end $$;

-- 重寄：指定編號，或不指定＝所有失敗的信
create function public.admin_mail_retry(p_ids bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '') then
    raise exception '請先連結院內信箱';
  end if;
  update public.mail_queue set status = 'queued', attempts = 0, next_at = now(), last_error = ''
   where case when p_ids is null then status = 'failed'
              else status in ('failed', 'held') and mail_id = any (p_ids) end;
  get diagnostics v_n = row_count;
  if v_n > 0 then perform public.mail_kick('tick'); end if;
  return jsonb_build_object('ok', true, 'count', v_n);
end $$;

-- 開始／暫停寄送通知信
create function public.admin_mail_enable(p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if p_on and not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '') then
    raise exception '請先連結院內信箱';
  end if;
  update public.mail_settings set enabled = p_on, enabled_at = case when p_on then now() else enabled_at end where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- 解除連結：刪除授權並暫停寄送
create function public.admin_mail_unlink() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.mail_settings set token_enc = '', sender = '', sender_name = '', linked_at = null, token_ok_at = null,
    token_error = '', token_error_at = null, enabled = false where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.admin_mail_overview(), public.admin_mail_log(jsonb), public.admin_mail_retry(bigint[]),
  public.admin_mail_enable(boolean), public.admin_mail_unlink() from public, anon;
grant execute on function public.admin_mail_overview(), public.admin_mail_log(jsonb), public.admin_mail_retry(bigint[]),
  public.admin_mail_enable(boolean), public.admin_mail_unlink() to authenticated;

/* ---------- 報名名單附上每人的收信紀錄 ---------- */
create or replace function public.admin_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.admin_require();
  select to_jsonb(c) || jsonb_build_object('window', public.wcp_window(c)) into v from public.courses c where c.course_id = p_course;
  if v is null then return null; end if;
  return v || jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) order by s.seq) from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'registrations', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'session_ids', coalesce((select jsonb_agg(rs.session_id) from public.registration_sessions rs where rs.reg_id = r.reg_id), '[]'::jsonb),
        'in_staff', exists (select 1 from public.staff st where st.emp_id = r.emp_id),
        'mails', coalesce((select jsonb_agg(jsonb_build_object('mail_id', q.mail_id, 'kind', q.kind, 'status', q.status,
                    'created_at', q.created_at, 'sent_at', q.sent_at, 'last_error', q.last_error, 'attempts', q.attempts) order by q.mail_id)
                  from public.mail_queue q where q.reg_id = r.reg_id), '[]'::jsonb))
      order by r.status = 'cancelled', r.waitlist_no nulls first, r.created_at) from public.registrations r where r.course_id = p_course), '[]'::jsonb));
end $$;

/* ---------- 排程：每分鐘補寄、每天確認一次微軟授權（保持有效、及早發現失效） ---------- */
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('wcp-mail-tick', '* * * * *', 'select public.mail_kick(''tick'')');
    perform cron.schedule('wcp-mail-health', '7 1 * * *', 'select public.mail_kick(''health'')');  -- 台灣時間 09:07
  end if;
end $$;
