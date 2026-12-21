/* 第 2 步：通知排程表（每門課一張表）
   每一列＝什麼時候 × 做什麼（寄信／待辦／規則）× 方式（自動寄出／確認後寄出／待辦／自動生效）
   - 時間以課程日期為準（開課前 N 天、前一個工作日、開課時、課後 N 天、指定時間），改上課日期時整張表自動跟著移動
   - 寄信的對象在「寄出那一刻」才用 wcp_seg_regs 計算
   - 規則不寄信，時間到自動生效：出席確認截止（pre_due）、停止自行取消（stop_self_cancel）、停止自動遞補（stop_auto_promote）
   - 有排程表的課，系統原本的「開課前 3／1 天上課提醒」「自動出席確認信」改由排程表負責，避免重複 */

create table if not exists public.course_schedules (
  sched_id    bigserial primary key,
  course_id   text not null references public.courses(course_id) on delete cascade,
  anchor      text not null check (anchor in ('before_start', 'prev_workday', 'start', 'after_end', 'fixed')),
  offset_days integer not null default 0,     -- before_start：開課前幾天；after_end：課後幾天
  offset_min  integer not null default 0,     -- start：相對開課時間幾分鐘（負數＝之前）
  at_time     time,                           -- before_start／prev_workday／after_end 的時刻
  fixed_at    timestamptz,                    -- fixed：指定時間
  mode        text not null check (mode in ('auto', 'confirm', 'todo', 'rule')),
  title       text not null default '',
  mail        jsonb,                          -- 寄信內容：{kind, group, segs, lists, edit}（同寄信頁）
  rules       text[] not null default '{}',   -- mode = rule：pre_due／stop_self_cancel／stop_auto_promote
  state       text not null default 'active' check (state in ('active', 'paused', 'awaiting', 'done', 'failed')),
  fired_at    timestamptz,
  result      jsonb,
  template    text not null default '',
  created_by  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists course_schedules_course on public.course_schedules (course_id);
alter table public.course_schedules enable row level security;
revoke all on public.course_schedules from public, anon, authenticated;

-- 這一列實際的執行時間（台灣時間）
create or replace function public.wcp_sched_at(s public.course_schedules) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare v_first date; v_last date; v_d date; v_hol jsonb;
begin
  if s.anchor = 'fixed' then return s.fixed_at; end if;
  select min(date), max(date) into v_first, v_last from public.sessions where course_id = s.course_id and date is not null;
  if v_first is null then return null; end if;
  case s.anchor
    when 'before_start' then return ((v_first - s.offset_days) + coalesce(s.at_time, time '09:00')) at time zone 'Asia/Taipei';
    when 'after_end'    then return ((v_last + s.offset_days) + coalesce(s.at_time, time '09:00')) at time zone 'Asia/Taipei';
    when 'start'        then return public.wcp_first_start(s.course_id) + make_interval(mins => s.offset_min);
    when 'prev_workday' then
      v_hol := coalesce((select value from public.app_settings where key = 'holidays'), '[]'::jsonb);
      v_d := v_first - 1;
      while extract(isodow from v_d) in (6, 7) or v_hol ? to_char(v_d, 'YYYY-MM-DD') loop v_d := v_d - 1; end loop;
      return (v_d + coalesce(s.at_time, time '17:00')) at time zone 'Asia/Taipei';
    else return null;
  end case;
end $$;
revoke all on function public.wcp_sched_at(public.course_schedules) from public, anon, authenticated;

-- 某條規則在這門課從什麼時候生效（沒有就是 null）
create or replace function public.wcp_rule_at(p_course text, p_rule text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select min(public.wcp_sched_at(s)) from public.course_schedules s
   where s.course_id = p_course and s.mode = 'rule' and p_rule = any (s.rules) and s.state <> 'paused' $$;
revoke all on function public.wcp_rule_at(text, text) from public, anon, authenticated;

-- 自動遞補到什麼時候為止：開課前 48 小時，或「停止自動遞補」規則，取較早者
create or replace function public.wcp_auto_promote_until(p_course text) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select least(coalesce(public.wcp_first_start(p_course) - interval '48 hours', 'infinity'::timestamptz),
               coalesce(public.wcp_rule_at(p_course, 'stop_auto_promote'), 'infinity'::timestamptz)) $$;
revoke all on function public.wcp_auto_promote_until(text) from public, anon, authenticated;

-- 自行取消期限：有「停止自行取消」規則就以規則為準
create or replace function public.wcp_cancel_deadline(p_course text) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare v_d date; v_mode text; v_rule timestamptz; v_hol jsonb := coalesce((select value from public.app_settings where key = 'holidays'), '[]'::jsonb);
begin
  select public.wcp_cancel_mode(audience_rule) into v_mode from public.courses where course_id = p_course;
  if v_mode is null then return null; end if;
  v_rule := public.wcp_rule_at(p_course, 'stop_self_cancel');
  if v_rule is not null then return v_rule; end if;
  if v_mode = 'general' then return public.wcp_first_start(p_course); end if;
  select min(date) into v_d from public.sessions where course_id = p_course and date is not null;
  if v_d is null then return null; end if;
  v_d := v_d - 1;
  while extract(isodow from v_d) in (6, 7) or v_hol ? to_char(v_d, 'YYYY-MM-DD') loop v_d := v_d - 1; end loop;
  return (v_d + time '17:00') at time zone 'Asia/Taipei';
end $$;

-- 排程表的規則同步到課程設定：停止自行取消 → 取消方式改為「申請取消」；出席確認截止 → 出席確認回覆期限
create or replace function public.wcp_sched_sync(p_course text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_due timestamptz;
begin
  if exists (select 1 from public.course_schedules where course_id = p_course and mode = 'rule' and 'stop_self_cancel' = any (rules) and state <> 'paused') then
    update public.courses set audience_rule = coalesce(audience_rule, '{}'::jsonb) || '{"cancel_mode": "workshop"}'::jsonb
     where course_id = p_course and public.wcp_cancel_mode(audience_rule) <> 'workshop';
  end if;
  -- 排程表裡有「出席確認信」：這門課自動開啟出席確認（寄送時間改由排程表決定）
  if exists (select 1 from public.course_schedules where course_id = p_course and mail ->> 'kind' = 'preconfirm' and state in ('active', 'awaiting')) then
    update public.courses set preconfirm_on = true where course_id = p_course and not coalesce(preconfirm_on, false);
  end if;
  v_due := public.wcp_rule_at(p_course, 'pre_due');
  if v_due is not null then
    update public.courses set pre_cfg = coalesce(pre_cfg, '{}'::jsonb) || jsonb_build_object('due', to_char(v_due at time zone 'Asia/Taipei', 'YYYY-MM-DD"T"HH24:MI'))
     where course_id = p_course and coalesce(pre_cfg ->> 'due', '') is distinct from to_char(v_due at time zone 'Asia/Taipei', 'YYYY-MM-DD"T"HH24:MI');
  end if;
end $$;
revoke all on function public.wcp_sched_sync(text) from public, anon, authenticated;

-- 有排程表的課：系統原本的上課提醒（開課前 3／1 天）改由排程表負責
create or replace function public.mail_schedule_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s     public.mail_settings%rowtype;
  v_day date := (now() at time zone 'Asia/Taipei')::date;
  v_n   integer := 0;
  v_k   integer;
  d     integer;
begin
  select * into s from public.mail_settings where id = 1;
  if not (s.enabled and s.token_enc <> '') then return 0; end if;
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
       and not exists (select 1 from public.course_schedules x where x.course_id = c.course_id)
    on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end $$;

-- 以排程建立者的身分寄信（沿用寄信頁的全部檢查與紀錄）
create or replace function public.wcp_sched_send(s public.course_schedules) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid; v_r jsonb;
begin
  select u.id into v_uid from auth.users u join public.admins a on a.email = lower(u.email) and a.active
   where lower(u.email) = lower(s.created_by) and u.email_confirmed_at is not null limit 1;
  if v_uid is null then
    select u.id into v_uid from auth.users u join public.admins a on a.email = lower(u.email) and a.active
     where u.email_confirmed_at is not null order by a.email limit 1;
  end if;
  if v_uid is null then raise exception '找不到可用的承辦人帳號'; end if;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_uid, 'email', (select lower(email) from auth.users where id = v_uid))::text, true);
  v_r := public.admin_mail_send(coalesce(s.mail, '{}'::jsonb) || jsonb_build_object('course_id', s.course_id));
  return v_r;
end $$;
revoke all on function public.wcp_sched_send(public.course_schedules) from public, anon, authenticated;

-- 執行器：每 5 分鐘看一次到時間的列
create or replace function public.wcp_sched_run() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.course_schedules%rowtype; v_at timestamptz; v_n int := 0; v_r jsonb; c text;
begin
  for c in select distinct course_id from public.course_schedules loop perform public.wcp_sched_sync(c); end loop;
  for s in select * from public.course_schedules where state = 'active' and fired_at is null order by sched_id for update skip locked loop
    v_at := public.wcp_sched_at(s);
    if v_at is null or v_at > now() then continue; end if;
    v_n := v_n + 1;
    if s.mode = 'rule' then
      update public.course_schedules set state = 'done', fired_at = now(), result = jsonb_build_object('note', '規則已生效') where sched_id = s.sched_id;
    elsif s.mode = 'todo' or s.mode = 'confirm' or (s.mode = 'auto' and (now() - v_at > interval '2 hours' or v_at < greatest(s.created_at, s.updated_at))) then
      -- 確認後寄出、待辦：交給承辦人；自動寄出但已錯過 2 小時以上，或建立／修改時時間就已經過了，也改成等承辦人確認，避免突然補寄
      update public.course_schedules set state = 'awaiting', fired_at = now(),
        result = case when s.mode = 'auto' then jsonb_build_object('note', '錯過原定時間，改由你確認後寄出') else null end
       where sched_id = s.sched_id;
    elsif not exists (select 1 from public.wcp_mail_targets(s.mail || jsonb_build_object('course_id', s.course_id)) t where t.skip is null) then
      -- 時間到時沒有符合的人（例：大家都回覆了出席確認）：不算失敗
      update public.course_schedules set state = 'done', fired_at = now(), result = jsonb_build_object('count', 0, 'note', '時間到時沒有符合的對象，未寄出') where sched_id = s.sched_id;
    else
      begin
        v_r := public.wcp_sched_send(s);
        update public.course_schedules set state = 'done', fired_at = now(), result = v_r where sched_id = s.sched_id;
      exception when others then
        update public.course_schedules set state = 'failed', fired_at = now(), result = jsonb_build_object('error', sqlerrm) where sched_id = s.sched_id;
      end;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.wcp_sched_run() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-schedules', '*/5 * * * *', 'select public.wcp_sched_run()');
  end if;
end $$;

-- ---------- 承辦人 ----------
create or replace function public.wcp_sched_json(s public.course_schedules) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) || jsonb_build_object('at', public.wcp_tp(public.wcp_sched_at(s)),
    'at_iso', to_char(public.wcp_sched_at(s) at time zone 'Asia/Taipei', 'YYYY-MM-DD"T"HH24:MI'),
    'n', case when s.mail is not null and s.mode in ('auto', 'confirm') and s.state in ('active', 'awaiting')
              then (select count(*) from public.wcp_mail_targets(s.mail || jsonb_build_object('course_id', s.course_id)) t where t.skip is null) end) $$;
revoke all on function public.wcp_sched_json(public.course_schedules) from public, anon, authenticated;

create or replace function public.admin_sched_list(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(public.wcp_sched_json(s) order by public.wcp_sched_at(s) nulls last, s.sched_id) from public.course_schedules s where s.course_id = p_course), '[]'::jsonb),
    'template', coalesce((select template from public.course_schedules where course_id = p_course and template <> '' order by sched_id desc limit 1), ''),
    'first', public.wcp_tp(public.wcp_first_start(p_course)),
    'cancel_deadline', public.wcp_tp(public.wcp_cancel_deadline(p_course)),
    'promote_until', public.wcp_tp(nullif(public.wcp_auto_promote_until(p_course), 'infinity'::timestamptz)));
end $$;

create or replace function public.admin_sched_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'sched_id', '')::bigint; v_course text := p ->> 'course_id'; s public.course_schedules%rowtype;
  v_by text := lower(coalesce(auth.jwt() ->> 'email', '')); v_mode text := p ->> 'mode'; v_rules text[];
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = v_course) then raise exception '找不到這門課'; end if;
  select coalesce(array_agg(x), '{}') into v_rules from jsonb_array_elements_text(case when jsonb_typeof(p -> 'rules') = 'array' then p -> 'rules' else '[]' end) x
   where x in ('pre_due', 'stop_self_cancel', 'stop_auto_promote');
  if v_mode = 'rule' and cardinality(v_rules) = 0 then raise exception '請至少勾選一條規則'; end if;
  if v_mode in ('auto', 'confirm') and coalesce(p -> 'mail' ->> 'kind', '') = '' then raise exception '請選擇要寄什麼'; end if;
  if v_mode in ('auto', 'confirm') then
    perform 1 from public.wcp_mail_targets((p -> 'mail') || jsonb_build_object('course_id', v_course)) limit 1;  -- 對象格式檢查
  end if;
  if v_id is null then
    insert into public.course_schedules (course_id, anchor, offset_days, offset_min, at_time, fixed_at, mode, title, mail, rules, created_by)
    values (v_course, p ->> 'anchor', coalesce((p ->> 'offset_days')::int, 0), coalesce((p ->> 'offset_min')::int, 0),
            nullif(p ->> 'at_time', '')::time, nullif(p ->> 'fixed_at', '')::timestamptz, v_mode, left(coalesce(p ->> 'title', ''), 120),
            case when v_mode in ('auto', 'confirm') then p -> 'mail' end, v_rules, v_by)
    returning * into s;
  else
    update public.course_schedules set anchor = p ->> 'anchor', offset_days = coalesce((p ->> 'offset_days')::int, 0), offset_min = coalesce((p ->> 'offset_min')::int, 0),
      at_time = nullif(p ->> 'at_time', '')::time, fixed_at = nullif(p ->> 'fixed_at', '')::timestamptz, mode = v_mode, title = left(coalesce(p ->> 'title', ''), 120),
      mail = case when v_mode in ('auto', 'confirm') then p -> 'mail' end, rules = v_rules, updated_at = now(),
      state = case when state in ('done', 'failed') then state else 'active' end, fired_at = case when state in ('done', 'failed') then fired_at end
     where sched_id = v_id and course_id = v_course returning * into s;
    if not found then raise exception '找不到這一列'; end if;
  end if;
  perform public.wcp_sched_sync(v_course);
  insert into public.audit_log (actor, action, table_name, record_id, after) values (v_by, 'sched.save', 'course_schedules', s.sched_id::text, to_jsonb(s));
  return public.wcp_sched_json(s);
end $$;

create or replace function public.admin_sched_act(p_id bigint, p_act text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.course_schedules%rowtype; v_r jsonb; v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  select * into s from public.course_schedules where sched_id = p_id for update;
  if not found then raise exception '找不到這一列'; end if;
  case p_act
    when 'send' then  -- 確認後寄出：承辦人看過後寄出
      if s.mail is null then raise exception '這一列不寄信'; end if;
      if s.state = 'done' then raise exception '這一列已經寄出了'; end if;
      v_r := public.admin_mail_send(s.mail || jsonb_build_object('course_id', s.course_id));
      update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = v_r where sched_id = p_id;
    when 'done' then update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = coalesce(result, '{}'::jsonb) || '{"note": "已處理"}' where sched_id = p_id;
    when 'skip' then update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = '{"note": "不寄了"}' where sched_id = p_id;
    when 'pause' then update public.course_schedules set state = 'paused' where sched_id = p_id and state = 'active';
    when 'resume' then update public.course_schedules set state = 'active' where sched_id = p_id and state = 'paused';
    when 'delete' then
      if s.state = 'done' and s.mail is not null then raise exception '已寄出的列不能刪除，可以保留做紀錄'; end if;
      delete from public.course_schedules where sched_id = p_id;
    else raise exception '不支援的動作';
  end case;
  perform public.wcp_sched_sync(s.course_id);
  insert into public.audit_log (actor, action, table_name, record_id, after) values (v_by, 'sched.' || p_act, 'course_schedules', p_id::text, v_r);
  return jsonb_build_object('ok', true, 'result', v_r);
end $$;

-- 寄信模組範本（三套起始範本；套用會取代還沒執行的列，已執行的保留）
insert into public.app_settings (key, value) values ('sched_templates', $json$[
 {"code": "general", "name": "一般課程", "desc": "每月師培課程：學員開課前都能自己取消，只寄提醒與問卷。", "rows": [
   {"anchor": "before_start", "offset_days": 3, "at_time": "09:00", "mode": "auto", "title": "上課提醒", "mail": {"kind": "reminder", "group": "reg", "segs": ["registered"]}},
   {"anchor": "before_start", "offset_days": 1, "at_time": "09:00", "mode": "auto", "title": "上課提醒", "mail": {"kind": "reminder", "group": "reg", "segs": ["registered"]}}]},
 {"code": "workshop", "name": "一般工作坊", "desc": "要確切人數：出席確認、前一個工作日截止取消。", "rows": [
   {"anchor": "before_start", "offset_days": 7, "at_time": "09:00", "mode": "auto", "title": "出席確認信", "mail": {"kind": "preconfirm", "group": "reg", "segs": ["att_unsent"]}},
   {"anchor": "before_start", "offset_days": 4, "at_time": "17:00", "mode": "rule", "title": "出席確認截止", "rules": ["pre_due"]},
   {"anchor": "prev_workday", "at_time": "17:00", "mode": "rule", "title": "停止自行取消", "rules": ["stop_self_cancel"]},
   {"anchor": "start", "offset_min": -2880, "mode": "rule", "title": "停止自動遞補", "rules": ["stop_auto_promote"]},
   {"anchor": "before_start", "offset_days": 1, "at_time": "09:00", "mode": "auto", "title": "上課提醒", "mail": {"kind": "reminder", "group": "reg", "segs": ["registered"]}}]},
 {"code": "coach", "name": "臨床教練工作坊", "desc": "有先修線上課程、要分組：提早截止，多次提醒完成線上課程。", "rows": [
   {"anchor": "before_start", "offset_days": 19, "at_time": "17:00", "mode": "rule", "title": "出席確認截止＋停止自行取消＋停止自動遞補", "rules": ["pre_due", "stop_self_cancel", "stop_auto_promote"]},
   {"anchor": "before_start", "offset_days": 19, "at_time": "17:00", "mode": "confirm", "title": "線上課程提醒", "mail": {"kind": "notice", "group": "reg", "segs": ["prereq"], "edit": {"subject": "【提醒】請於上課前完成線上課程", "nbody": "系統顯示您尚未完成這門課的線上課程，請盡快完成，才能參加工作坊。"}}},
   {"anchor": "before_start", "offset_days": 17, "at_time": "17:00", "mode": "confirm", "title": "再次提醒線上課程", "mail": {"kind": "notice", "group": "reg", "segs": ["prereq"], "edit": {"subject": "【再次提醒】請於上課前完成線上課程", "nbody": "系統顯示您尚未完成這門課的線上課程，請盡快完成。"}}},
   {"anchor": "before_start", "offset_days": 10, "at_time": "17:00", "mode": "confirm", "title": "最後提醒線上課程", "mail": {"kind": "notice", "group": "reg", "segs": ["prereq"], "edit": {"subject": "【最後提醒】請於上課前完成線上課程", "nbody": "系統顯示您仍未完成這門課的線上課程，這是最後一次提醒。"}}},
   {"anchor": "before_start", "offset_days": 8, "at_time": "17:00", "mode": "todo", "title": "人數確定：OSCE 分組、Facilitator 分配、訂餐"},
   {"anchor": "before_start", "offset_days": 3, "at_time": "09:00", "mode": "auto", "title": "上課提醒", "mail": {"kind": "reminder", "group": "reg", "segs": ["registered"]}},
   {"anchor": "after_end", "offset_days": 3, "at_time": "09:00", "mode": "todo", "title": "寄講師感謝信"}]}
]$json$::jsonb) on conflict (key) do update set value = excluded.value;

create or replace function public.admin_sched_templates() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select value from public.app_settings where key = 'sched_templates'), '[]'::jsonb);
end $$;

create or replace function public.admin_sched_apply(p_course text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t jsonb; r jsonb; v_by text := lower(coalesce(auth.jwt() ->> 'email', '')); v_del int; v_n int := 0;
begin
  perform public.admin_require();
  select x into t from jsonb_array_elements(coalesce((select value from public.app_settings where key = 'sched_templates'), '[]'::jsonb)) x where x ->> 'code' = p_code;
  if t is null then raise exception '找不到這個範本'; end if;
  delete from public.course_schedules where course_id = p_course and fired_at is null and state in ('active', 'paused');
  get diagnostics v_del = row_count;
  for r in select * from jsonb_array_elements(t -> 'rows') loop
    insert into public.course_schedules (course_id, anchor, offset_days, offset_min, at_time, mode, title, mail, rules, template, created_by)
    values (p_course, r ->> 'anchor', coalesce((r ->> 'offset_days')::int, 0), coalesce((r ->> 'offset_min')::int, 0), nullif(r ->> 'at_time', '')::time,
            r ->> 'mode', coalesce(r ->> 'title', ''), r -> 'mail',
            coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(r -> 'rules', '[]')) x), '{}'), p_code, v_by);
    v_n := v_n + 1;
  end loop;
  perform public.wcp_sched_sync(p_course);
  insert into public.audit_log (actor, action, table_name, record_id, after) values (v_by, 'sched.apply', 'course_schedules', p_course, jsonb_build_object('template', p_code, 'removed', v_del, 'added', v_n));
  return jsonb_build_object('ok', true, 'removed', v_del, 'added', v_n);
end $$;

revoke all on function public.admin_sched_list(text), public.admin_sched_save(jsonb), public.admin_sched_act(bigint, text),
  public.admin_sched_templates(), public.admin_sched_apply(text, text) from public, anon;
grant execute on function public.admin_sched_list(text), public.admin_sched_save(jsonb), public.admin_sched_act(bigint, text),
  public.admin_sched_templates(), public.admin_sched_apply(text, text) to authenticated;

-- 自動遞補的時間界線改用 wcp_auto_promote_until（開課前 48 小時，或排程表的「停止自動遞補」，取較早者）
create or replace function public.admin_cancel_registration(p_reg text, p_reason text, p_promote boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.registrations%rowtype; v_promo text; v_first timestamptz; v_go boolean;
begin
  perform public.admin_require();
  select * into v_r from public.registrations where reg_id = p_reg;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), '承辦人取消'), 200)
   where reg_id = p_reg;
  v_first := public.wcp_first_start(v_r.course_id);
  v_go := v_r.status in ('registered', 'pending')
          and (v_first is null or now() < v_first)
          and case when p_promote is null then now() < public.wcp_auto_promote_until(v_r.course_id) else p_promote end;
  if v_go then v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category); end if;
  -- 記下這次取消（10 分鐘內可復原）：原狀態、遞補了誰
  insert into public.reg_events (course_id, reg_id, kind, actor, data, seen_at)
  values (v_r.course_id, p_reg, 'admin_cancel', coalesce(auth.jwt() ->> 'email', ''),
          jsonb_build_object('prev', v_r.status, 'wno', v_r.waitlist_no, 'promoted', v_promo), now());
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo, 'promote_skipped', v_r.status in ('registered', 'pending') and not v_go);
end $$;

create or replace function public.wcp_cancel(p_emp text, p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_promo text;
  v_first timestamptz;
  v_dl    timestamptz;
begin
  select * into v_r from public.registrations where reg_id = p_reg and emp_id = public.wcp_norm_emp(p_emp);
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'code', 'ALREADY', 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  v_first := public.wcp_first_start(v_r.course_id);
  if v_first is not null and now() >= v_first then
    return jsonb_build_object('ok', false, 'code', 'STARTED', 'message', '課程已開始，無法線上取消，請聯絡承辦人');
  end if;
  v_dl := public.wcp_cancel_deadline(v_r.course_id);
  if v_r.status = 'registered' and v_dl is not null and now() >= v_dl
     and (select public.wcp_cancel_mode(audience_rule) from public.courses where course_id = v_r.course_id) = 'workshop' then
    return jsonb_build_object('ok', false, 'code', 'NEED_REQUEST', 'message', '已過自行取消期限（' || public.wcp_tp(v_dl) || '），請改用「申請取消」，由承辦人確認');
  end if;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(trim(p_reason), ''), '學員自行取消'), 200)
   where reg_id = p_reg;
  -- 開課前 48 小時內不自動遞補（承辦人首頁會出現「有空位可遞補」）
  if v_r.status in ('registered', 'pending')
     and now() < public.wcp_auto_promote_until(v_r.course_id) then
    v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category);
  end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

create or replace function public.pre_submit(p_course text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; v jsonb; v_att boolean := coalesce((p ->> 'will_attend')::boolean, true);
  v_auto boolean := false; v_promo text; v_req boolean := false; v_rq jsonb;
begin
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  v := public.wcp_clean_answers(case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end, p -> 'answers', v_att);
  if jsonb_array_length(v -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下題目', 'details', v -> 'errs'); end if;
  insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at) values (r.reg_id, p_course, v_att, v -> 'answers', now())
    on conflict (reg_id) do update set will_attend = excluded.will_attend, answers = excluded.answers, submitted_at = now(), kept_at = null;
  if not v_att and coalesce(c.preconfirm_on, false) and true
     and now() < coalesce(public.wcp_first_start(p_course), 'infinity'::timestamptz) then
    -- 工作坊型課程過了自行取消期限：不直接取消，改代學員送出「申請取消」，由承辦人處理（與學習專區規則一致）
    if public.wcp_cancel_mode(c.audience_rule) = 'workshop' and now() >= coalesce(public.wcp_cancel_deadline(p_course), 'infinity'::timestamptz) then
      v_rq := public.wcp_cancel_req_send(r.emp_id, r.reg_id, '出席確認回覆無法出席', '');
      v_req := coalesce((v_rq ->> 'ok')::boolean, false) or v_rq ->> 'code' = 'ALREADY';
      return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()), 'auto_cancelled', false, 'cancel_requested', v_req);
    end if;
    perform 1 from public.courses where course_id = p_course for update;
    update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = '出席確認回覆無法出席'
     where reg_id = r.reg_id and status = 'registered';
    if found then
      v_auto := true;
      -- 開課前 48 小時內不自動遞補：名額先空著，承辦人首頁會出現「可遞補」提醒，由承辦人決定
      if now() < public.wcp_auto_promote_until(p_course) then
        v_promo := public.wcp_promote_next(r.course_id, r.job_category);
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()), 'auto_cancelled', v_auto);
end $$;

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
     and not exists (select 1 from public.course_schedules x where x.course_id = c.course_id and x.mail ->> 'kind' = 'preconfirm')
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
