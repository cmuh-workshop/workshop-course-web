-- 通知中心（v3 第一階段，12/10）
-- 1) 開課通知（invite）：寄給「上課族群・還沒報名」的人，一人一封，信中「立即報名」按鈕免登入
-- 2) 寫一封通知：開課通知、報名提醒、課前通知（已報名／候補）共用一個撰寫畫面，整批（notify_batches）排隊寄出
-- 3) 一個寄信引擎控管額度：整批的信（bulk）每分鐘最多 20 封、今天全部寄信量超過 9,500 封就留到隔天；
--    報名確認、候補、上課提醒等個別通知不受影響、優先寄出
-- 4) 匯出給 CFD：已報名者的員代、姓名（記錄匯出過誰，下次可只匯出新報名的人）

alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite'));
alter table public.mail_queue add column batch_id bigint;
alter table public.mail_queue add column bulk boolean not null default false;
alter table public.mail_queue add column emp_id text not null default '';
create index mail_queue_batch_idx on public.mail_queue (batch_id) where batch_id is not null;
create index mail_queue_invite_idx on public.mail_queue (course_id, emp_id) where kind = 'invite';

create table public.notify_batches (
  batch_id    bigint generated always as identity primary key,
  kind        text not null check (kind in ('invite', 'notice')),
  course_id   text not null,
  seg         text not null check (seg in ('todo', 'group', 'registered', 'waitlisted')),
  seg_label   text not null default '',
  lists       text[] not null default '{}',
  remind      boolean not null default false,       -- 開課通知已寄過 → 這批是「報名提醒」
  subject     text not null default '',
  msg         text not null default '',              -- 想補充的話
  body        text not null default '',              -- 編輯全文（有填就取代預設內文）
  start_at    timestamptz not null default now(),
  state       text not null default 'active' check (state in ('active', 'paused', 'cancelled')),
  total       integer not null default 0,
  created_by  text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index notify_batches_course_idx on public.notify_batches (course_id, batch_id desc);
alter table public.notify_batches enable row level security;
revoke all on public.notify_batches from anon, authenticated;

create table public.cfd_exports (
  course_id    text not null,
  emp_id       text not null,
  exported_at  timestamptz not null default now(),
  exported_by  text not null default '',
  primary key (course_id, emp_id)
);
alter table public.cfd_exports enable row level security;
revoke all on public.cfd_exports from anon, authenticated;

/* ---------- 寄信引擎：個別通知優先，整批的信限速 ---------- */
create or replace function public.wcp_mail_claim(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_lim   integer := greatest(1, least(p_limit, 50));
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei';
  v_ids   bigint[];
  v_bulk  bigint[];
  v_left  integer;
begin
  update public.mail_queue set status = 'queued' where status = 'sending' and updated_at < now() - interval '10 minutes';
  -- 個別通知（報名確認、候補、上課提醒…）：照順序
  with picked as (
    select mail_id from public.mail_queue where status = 'queued' and next_at <= now() and not bulk
     order by mail_id limit v_lim for update skip locked)
  , upd as (update public.mail_queue q set status = 'sending', attempts = q.attempts + 1
    from picked where q.mail_id = picked.mail_id returning q.mail_id)
  select coalesce(array_agg(mail_id), '{}') into v_ids from upd;
  -- 整批的信：每分鐘最多 20 封；今天總寄信量 9,500 封以上就等明天（保留額度給個別通知）
  v_left := least(v_lim - cardinality(v_ids),
                  20 - (select count(*) from public.mail_queue where bulk and status in ('sent', 'sending') and updated_at > now() - interval '60 seconds')::integer);
  if (select count(*) from public.mail_queue where status = 'sent' and sent_at >= v_today) >= 9500 then v_left := 0; end if;
  if v_left > 0 then
    with picked as (
      select q.mail_id from public.mail_queue q
       where q.status = 'queued' and q.next_at <= now() and q.bulk
         and not exists (select 1 from public.notify_batches b where b.batch_id = q.batch_id and b.state <> 'active')
       order by q.mail_id limit v_left for update of q skip locked)
    , upd as (update public.mail_queue q set status = 'sending', attempts = q.attempts + 1
      from picked where q.mail_id = picked.mail_id returning q.mail_id)
    select coalesce(array_agg(mail_id), '{}') into v_bulk from upd;
  end if;
  return coalesce((select jsonb_agg(x order by x) from unnest(v_ids || coalesce(v_bulk, '{}')) x), '[]'::jsonb);
end $$;

-- 有該寄的信才叫醒函式：暫停中的整批不算
create or replace function public.mail_kick(p_action text default 'tick') returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text;
begin
  select worker_url into v_url from public.mail_settings where id = 1;
  if coalesce(v_url, '') = '' or to_regnamespace('net') is null then return; end if;
  if p_action = 'tick' and not exists (
       select 1 from public.mail_queue q where q.status = 'queued' and q.next_at <= now()
          and (not q.bulk or not exists (select 1 from public.notify_batches b where b.batch_id = q.batch_id and b.state <> 'active')))
     and not exists (select 1 from public.mail_queue where status = 'sending' and updated_at < now() - interval '10 minutes') then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using v_url, jsonb_build_object('action', p_action), '{"Content-Type": "application/json"}'::jsonb;
end $$;

/* ---------- 開課通知的一鍵報名連結：報名截止前有效（至少 3 天、最多 14 天），只能用一次 ---------- */
create function public.wcp_login_link_emp(p_hash text, p_emp text, p_course text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.login_links (token_hash, emp_id, name, email, reg_id, expires_at)
  select p_hash, s.emp_id, s.name, s.email, null,
         greatest(now() + interval '3 days', least(now() + interval '14 days', coalesce(c.reg_close_at, now() + interval '14 days')))
    from public.staff s, public.courses c
   where s.emp_id = p_emp and c.course_id = p_course;
end $$;

/* ---------- 寄信資料：加上開課通知 ---------- */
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
                   'closed', c.reg_close_at is not null and c.reg_close_at < now())
                 from public.courses c where c.course_id = m.course_id),
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                   'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                   'venue', s.venue) order by s.date nulls last, s.seq)
                 from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
  end if;
  if m.reg_id is null then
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
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

/* ---------- 上課族群 ---------- */
-- 上課族群的人（員代）：限定名單（任一份）；沒有限定名單但有醫師／醫事分流＝名冊上的醫師與醫事人員。
-- p_lists 有值＝「＋群組」：改用指定的名單
create function public.wcp_nc_base(p_course text, p_lists text[]) returns table (emp_id text)
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; v_allow text[];
begin
  select coalesce(c.audience_rule, '{}'::jsonb) into r from public.courses c where c.course_id = p_course;
  if cardinality(coalesce(p_lists, '{}')) > 0 then
    return query select distinct l.emp_id from public.screen_lists l where l.list_name = any (p_lists);
    return;
  end if;
  select coalesce(array_agg(x), '{}') into v_allow
    from jsonb_array_elements_text(case when jsonb_typeof(r -> 'allow_lists') = 'array' then r -> 'allow_lists' else '[]'::jsonb end) x;
  if cardinality(v_allow) > 0 then
    return query select distinct l.emp_id from public.screen_lists l where l.list_name = any (v_allow);
  elsif public.wcp_quota_on(r) then
    return query select s.emp_id from public.staff s
      where s.active and public.wcp_pool(public.wcp_staff_job(s.job, s.title)) in ('doctor', 'medical');
  end if;
end $$;

create function public.wcp_nc_label(p_course text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when jsonb_typeof(c.audience_rule -> 'allow_lists') = 'array' and jsonb_array_length(c.audience_rule -> 'allow_lists') > 0
      then (select string_agg(x, '・') from jsonb_array_elements_text(c.audience_rule -> 'allow_lists') x)
    when public.wcp_quota_on(coalesce(c.audience_rule, '{}'::jsonb)) then '醫師・醫事人員'
    else '' end
  from public.courses c where c.course_id = p_course $$;

-- 收件人：seg = todo（上課族群・還沒報名）／group（指定名單・還沒報名）／registered（已報名）／waitlisted（候補）
create function public.wcp_nc_recipients(p_course text, p_seg text, p_lists text[])
returns table (emp_id text, name text, email text, reg_id text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_seg in ('registered', 'waitlisted') then
    return query select g.emp_id, g.name, g.email, g.reg_id from public.registrations g
      where g.course_id = p_course and g.status = p_seg and g.email <> '' order by g.created_at;
    return;
  end if;
  if p_seg = 'group' and cardinality(coalesce(p_lists, '{}')) = 0 then return; end if;
  return query
    select s.emp_id, s.name, s.email, null::text
      from public.wcp_nc_base(p_course, case when p_seg = 'group' then p_lists else '{}'::text[] end) b
      join public.staff s on s.emp_id = b.emp_id and s.active and s.email <> ''
     where not exists (select 1 from public.registrations g where g.course_id = p_course and g.emp_id = s.emp_id and g.status <> 'cancelled')
       and (public.wcp_screen(p_course, s.emp_id) ->> 'verdict') <> 'block'
     order by s.emp_id;
end $$;

-- 撰寫畫面：這群人有幾位（不列出名單）
create function public.admin_nc_audience(p_course text, p_seg text, p_lists text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_n integer; v_base integer := 0; v_inv integer := 0; v_names text[];
begin
  perform public.admin_require();
  select count(*), coalesce(array_agg(x.name) filter (where x.rn <= 3), '{}') into v_n, v_names
    from (select t.name, row_number() over () rn from public.wcp_nc_recipients(p_course, p_seg, p_lists) t) x;
  if p_seg in ('todo', 'group') then
    select count(*) into v_base from public.wcp_nc_base(p_course, case when p_seg = 'group' then p_lists else '{}'::text[] end);
    select count(distinct q.emp_id) into v_inv from public.mail_queue q
     where q.kind = 'invite' and q.course_id = p_course and q.status = 'sent';
  end if;
  return jsonb_build_object('count', v_n, 'base', v_base, 'invited', v_inv, 'names', to_jsonb(v_names),
    'label', public.wcp_nc_label(p_course));
end $$;

/* ---------- 寫一封通知：排入整批 ---------- */
create function public.admin_nc_send(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c        public.courses%rowtype;
  v_seg    text := coalesce(p ->> 'seg', '');
  v_lists  text[];
  v_kind   text;
  v_at     timestamptz;
  v_remind boolean := false;
  v_batch  bigint;
  v_n      integer;
  v_by     text := coalesce(auth.jwt() ->> 'email', '');
  v_label  text;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p ->> 'course_id';
  if not found then raise exception '找不到這門課'; end if;
  if v_seg not in ('todo', 'group', 'registered', 'waitlisted') then raise exception '請選擇寄給誰'; end if;
  select coalesce(array_agg(x), '{}') into v_lists
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'lists') = 'array' then p -> 'lists' else '[]'::jsonb end) x;
  v_kind := case when v_seg in ('todo', 'group') then 'invite' else 'notice' end;
  if v_kind = 'invite' then
    if c.status <> 'open' then raise exception '這門課還沒開放報名（狀態需為「報名中」）才能寄開課通知'; end if;
    if c.reg_close_at is not null and c.reg_close_at < now() then raise exception '這門課已過報名截止時間'; end if;
    v_remind := exists (select 1 from public.notify_batches b where b.course_id = c.course_id and b.kind = 'invite' and b.state <> 'cancelled');
  elsif coalesce(trim(p ->> 'subject'), '') = '' then
    raise exception '請填寫主旨';
  end if;
  if coalesce(p ->> 'at', '') <> '' then
    v_at := (p ->> 'at')::timestamptz;
    if v_at < now() - interval '5 minutes' then raise exception '指定的寄送時間已經過了'; end if;
    if v_at > now() + interval '60 days' then raise exception '寄送時間最多只能排在 60 天內'; end if;
  end if;
  v_label := case v_seg when 'todo' then '上課族群・還沒報名' when 'group' then array_to_string(v_lists, '・') || '・還沒報名'
                        when 'registered' then '已報名' else '候補' end;

  insert into public.notify_batches (kind, course_id, seg, seg_label, lists, remind, subject, msg, body, start_at, created_by)
  values (v_kind, c.course_id, v_seg, v_label, v_lists, v_remind, left(trim(coalesce(p ->> 'subject', '')), 120),
          left(trim(coalesce(p ->> 'msg', '')), 2000), left(trim(coalesce(p ->> 'body', '')), 6000), coalesce(v_at, now()), v_by)
  returning batch_id into v_batch;

  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, emp_id, extra, status, next_at, created_by, batch_id, bulk)
  select v_kind, t.reg_id, c.course_id, lower(trim(t.email)), t.name, t.emp_id,
         case when v_kind = 'invite'
           then jsonb_build_object('remind', v_remind, 'subject', left(trim(coalesce(p ->> 'subject', '')), 120),
                                   'msg', left(trim(coalesce(p ->> 'msg', '')), 2000), 'lead', left(trim(coalesce(p ->> 'body', '')), 6000))
           else jsonb_build_object('subject', left(trim(p ->> 'subject'), 120),
                                   'body', left(trim(coalesce(nullif(p ->> 'body', ''), p ->> 'msg', '')), 6000),
                                   'raw', coalesce(trim(p ->> 'body'), '') <> '') end,
         'queued', coalesce(v_at, now()), v_by, v_batch, true
    from public.wcp_nc_recipients(c.course_id, v_seg, v_lists) t
   where v_kind <> 'invite' or not exists (select 1 from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id
                        and q.emp_id = t.emp_id and q.status in ('queued', 'sending', 'held'));  -- 同一人已有還沒寄出的同類通知就不重複排
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '這群人目前沒有可寄送的對象'; end if;
  update public.notify_batches set total = v_n where batch_id = v_batch;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'notify.send', 'notify_batches', v_batch::text, null,
          jsonb_build_object('course_id', c.course_id, 'kind', v_kind, 'seg', v_label, 'count', v_n, 'at', coalesce(v_at, now())));
  return jsonb_build_object('ok', true, 'batch_id', v_batch, 'count', v_n, 'kind', v_kind, 'remind', v_remind,
                            'minutes', ceil(v_n / 20.0));
end $$;

-- 暫停／繼續／取消剩下還沒寄的
create function public.admin_nc_batch(p_batch bigint, p_action text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0;
begin
  perform public.admin_require();
  if p_action = 'pause' then
    update public.notify_batches set state = 'paused', updated_at = now() where batch_id = p_batch and state = 'active';
  elsif p_action = 'resume' then
    update public.notify_batches set state = 'active', updated_at = now() where batch_id = p_batch and state = 'paused';
    perform public.mail_kick('tick');
  elsif p_action = 'cancel' then
    update public.notify_batches set state = 'cancelled', updated_at = now() where batch_id = p_batch and state <> 'cancelled';
    update public.mail_queue set status = 'skipped', last_error = '承辦人取消寄送'
     where batch_id = p_batch and status in ('queued', 'held');
    get diagnostics v_n = row_count;
  else
    raise exception '不支援的操作';
  end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'notify.' || p_action, 'notify_batches', p_batch::text, null, jsonb_build_object('skipped', v_n));
  return jsonb_build_object('ok', true, 'skipped', v_n);
end $$;

/* ---------- 通知中心總覽 ---------- */
create function public.wcp_nc_batch_json(b public.notify_batches) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('batch_id', b.batch_id, 'kind', b.kind, 'remind', b.remind, 'course_id', b.course_id,
    'title', (select c.title from public.courses c where c.course_id = b.course_id), 'seg', b.seg, 'seg_label', b.seg_label,
    'subject', b.subject, 'start_at', b.start_at, 'state', b.state, 'total', b.total, 'created_by', b.created_by, 'created_at', b.created_at,
    'sent', count(*) filter (where q.status = 'sent'), 'failed', count(*) filter (where q.status = 'failed'),
    'skipped', count(*) filter (where q.status = 'skipped'), 'waiting', count(*) filter (where q.status in ('queued', 'sending', 'held')),
    'last_sent', max(q.sent_at))
  from public.mail_queue q where q.batch_id = b.batch_id $$;

create function public.admin_nc_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei';
  v_sent  integer;
  v_next  date := (date_trunc('month', now() at time zone 'Asia/Taipei') + interval '1 month')::date;
begin
  perform public.admin_require();
  select count(*) into v_sent from public.mail_queue where status = 'sent' and sent_at >= v_today;
  return (select jsonb_build_object(
      'linked', s.token_enc <> '', 'enabled', s.enabled, 'sender', s.sender, 'token_error', s.token_error,
      'remind_d3', s.remind_d3, 'remind_d1', s.remind_d1)
    from public.mail_settings s where s.id = 1) || jsonb_build_object(
    'sent_today', v_sent,
    'quota_left', greatest(0, 10000 - v_sent),
    'queued', (select count(*) from public.mail_queue where status in ('queued', 'sending')),
    'queued_next', (select min(next_at) from public.mail_queue where status = 'queued'),
    'failed', (select count(*) from public.mail_queue where status = 'failed'),
    'held', (select count(*) from public.mail_queue where status = 'held'),
    -- 寄送中／排定／暫停的整批，以及 2 天內寄完的
    'batches', coalesce((select jsonb_agg(public.wcp_nc_batch_json(b) order by b.start_at desc)
      from public.notify_batches b
     where b.state <> 'cancelled'
       and (b.created_at > now() - interval '2 days'
            or exists (select 1 from public.mail_queue q where q.batch_id = b.batch_id and q.status in ('queued', 'sending', 'held')))), '[]'::jsonb),
    -- 待辦：報名中的工作坊還沒寄開課通知
    'todo_invite', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title,
          'label', public.wcp_nc_label(c.course_id), 'base', (select count(*) from public.wcp_nc_base(c.course_id, '{}')),
          'first_date', (select min(x.date) from public.sessions x where x.course_id = c.course_id)) order by c.course_id)
      from public.courses c
     where c.status = 'open' and c.course_type = 'workshop' and (c.reg_close_at is null or c.reg_close_at > now())
       and not exists (select 1 from public.notify_batches b where b.course_id = c.course_id and b.kind = 'invite' and b.state <> 'cancelled')), '[]'::jsonb),
    -- 每月彙整：下個月上課的一般課程（師培修課對象名單到位前只提醒、不寄）
    'digest_month', to_char(v_next, 'YYYY-MM'),
    'digest_courses', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title, 'course_type', c.course_type,
          'status', c.status, 'first_date', f.d) order by f.d)
      from public.courses c cross join lateral (select min(x.date) d from public.sessions x where x.course_id = c.course_id) f
     where c.course_type in ('lecture', 'online') and c.status in ('open', 'draft')
       and f.d >= v_next and f.d < (v_next + interval '1 month')::date), '[]'::jsonb));
end $$;

-- 寄出紀錄：整批的信一列；其他通知依「課程＋種類＋小時」合成一列
create function public.admin_nc_log(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
    select jsonb_build_object('key', g.k, 'batch_id', min(q.batch_id), 'kind', min(q.kind), 'course_id', min(q.course_id),
             'title', min(c.title), 'at', min(coalesce(q.sent_at, q.next_at, q.created_at)),
             'n', count(*), 'sent', count(*) filter (where q.status = 'sent'), 'failed', count(*) filter (where q.status = 'failed'),
             'skipped', count(*) filter (where q.status = 'skipped'), 'waiting', count(*) filter (where q.status in ('queued', 'sending', 'held')),
             'seg_label', min(b.seg_label), 'remind', bool_or(coalesce(b.remind, false)), 'state', min(b.state), 'subject', min(b.subject)) as x
      from public.mail_queue q
      left join public.courses c on c.course_id = q.course_id
      left join public.notify_batches b on b.batch_id = q.batch_id
      cross join lateral (select coalesce('b' || q.batch_id,
            q.kind || '|' || q.course_id || '|' || to_char(coalesce(q.sent_at, q.created_at) at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24')) k) g
     where q.kind <> 'test'
       and (coalesce(p ->> 'course_id', '') = '' or q.course_id = p ->> 'course_id')
       and (coalesce(p ->> 'kind', '') = '' or q.kind = p ->> 'kind')
       and q.created_at > now() - interval '180 days'
     group by g.k
     order by min(coalesce(q.sent_at, q.next_at, q.created_at)) desc
     limit least(greatest(coalesce((p ->> 'limit')::integer, 100), 1), 300)) t), '[]'::jsonb);
end $$;

-- 寄出紀錄的明細（一列展開）
create function public.admin_nc_log_items(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('mail_id', q.mail_id, 'to_name', q.to_name, 'to_email', q.to_email, 'emp_id', q.emp_id,
                       'status', q.status, 'error', q.last_error, 'sent_at', q.sent_at) order by q.mail_id)
    from public.mail_queue q
   where case when p_key like 'b%' then q.batch_id = nullif(substr(p_key, 2), '')::bigint
              else q.batch_id is null and q.kind || '|' || q.course_id || '|' || to_char(coalesce(q.sent_at, q.created_at) at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24') = p_key end), '[]'::jsonb);
end $$;

/* ---------- 課程頁的「通知」摘要 ---------- */
create function public.admin_nc_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (select jsonb_build_object(
    'label', public.wcp_nc_label(c.course_id),
    'base', (select count(*) from public.wcp_nc_base(c.course_id, '{}')),
    'invited', (select count(distinct q.emp_id) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status = 'sent'),
    'invite_waiting', (select count(*) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status in ('queued', 'sending', 'held')),
    'last_invite', (select max(q.sent_at) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id),
    'registered', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'),
    'capacity', c.capacity, 'status', c.status, 'course_type', c.course_type,
    'cfd_total', (select count(*) from public.cfd_exports x where x.course_id = c.course_id),
    'cfd_new', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'
                  and not exists (select 1 from public.cfd_exports x where x.course_id = c.course_id and x.emp_id = g.emp_id)),
    'cfd_last', (select max(x.exported_at) from public.cfd_exports x where x.course_id = c.course_id))
  from public.courses c where c.course_id = p_course);
end $$;

/* ---------- 匯出給 CFD：已報名者的員代、姓名 ---------- */
create function public.admin_cfd_export(p_course text, p_only_new boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_by text := coalesce(auth.jwt() ->> 'email', '');
begin
  perform public.admin_require();
  select coalesce(jsonb_agg(jsonb_build_object('emp_id', g.emp_id, 'name', g.name) order by g.created_at), '[]'::jsonb) into v
    from public.registrations g
   where g.course_id = p_course and g.status = 'registered'
     and (not p_only_new or not exists (select 1 from public.cfd_exports x where x.course_id = p_course and x.emp_id = g.emp_id));
  insert into public.cfd_exports (course_id, emp_id, exported_by)
  select p_course, e ->> 'emp_id', v_by from jsonb_array_elements(v) e
  on conflict (course_id, emp_id) do update set exported_at = now(), exported_by = excluded.exported_by;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'cfd.export', 'cfd_exports', p_course, null, jsonb_build_object('count', jsonb_array_length(v), 'only_new', p_only_new));
  return v;
end $$;

/* ---------- 權限 ---------- */
revoke all on function public.wcp_login_link_emp(text, text, text), public.wcp_nc_base(text, text[]), public.wcp_nc_label(text),
  public.wcp_nc_recipients(text, text, text[]), public.wcp_nc_batch_json(public.notify_batches) from public, anon, authenticated;
revoke all on function public.admin_nc_audience(text, text, text[]), public.admin_nc_send(jsonb), public.admin_nc_batch(bigint, text),
  public.admin_nc_overview(), public.admin_nc_log(jsonb), public.admin_nc_log_items(text), public.admin_nc_course(text),
  public.admin_cfd_export(text, boolean) from public, anon;
grant execute on function public.admin_nc_audience(text, text, text[]), public.admin_nc_send(jsonb), public.admin_nc_batch(bigint, text),
  public.admin_nc_overview(), public.admin_nc_log(jsonb), public.admin_nc_log_items(text), public.admin_nc_course(text),
  public.admin_cfd_export(text, boolean) to authenticated;
