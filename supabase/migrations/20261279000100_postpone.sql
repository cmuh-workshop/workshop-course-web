/* 12/18 延期功能：課程設定「延期」→ 日期改待公告、保留原日期（session_changes）、停寄自動信 → 寄信頁「延期通知」→ 學員按「我已收到」 */
alter table public.mail_queue drop constraint if exists mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite', 'inquiry', 'alert', 'lec_prep', 'reg_confirm', 'postpone'));
alter table public.notify_batches drop constraint if exists notify_batches_kind_check;
alter table public.notify_batches add constraint notify_batches_kind_check
  check (kind in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag', 'postpone'));

-- 通知確認回覆（「我已收到」）：每次異動每位學員一筆；連結權杖只存雜湊
create table if not exists public.change_acks (
  change_id  bigint not null references public.session_changes(change_id),
  reg_id     text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  ack_at     timestamptz,
  primary key (change_id, reg_id)
);
alter table public.change_acks enable row level security;
revoke all on public.change_acks from public, anon, authenticated;

-- 這門課目前「延期中」的異動（最新一筆延期，且該單元日期仍是待公告）
create or replace function public.wcp_open_postpone(p_course text) returns bigint
language sql stable security definer set search_path = '' as $$
  select x.change_id from public.session_changes x join public.sessions s on s.session_id = x.session_id
   where x.course_id = p_course and x.kind = 'postpone' and s.date is null
     and not exists (select 1 from public.session_changes y where y.session_id = x.session_id and y.change_id > x.change_id)
   order by x.change_id desc limit 1 $$;
revoke all on function public.wcp_open_postpone(text) from public, anon, authenticated;

-- 信件用：異動內容
create or replace function public.wcp_change_info(p_change bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('change_id', x.change_id, 'kind', x.kind, 'session_id', x.session_id, 'session_title', coalesce(s.title, ''),
           'old_date', x.old_date, 'old_start', to_char(x.old_start, 'HH24:MI'), 'old_end', to_char(x.old_end, 'HH24:MI'), 'reason', x.reason)
    from public.session_changes x join public.sessions s on s.session_id = x.session_id where x.change_id = p_change $$;
revoke all on function public.wcp_change_info(bigint) from public, anon, authenticated;

-- 寄信時建立（或更新）這位學員的「我已收到」權杖
create or replace function public.wcp_change_ack_token(p_change bigint, p_reg text, p_hash text) returns boolean
language sql security definer set search_path = '' as $$
  insert into public.change_acks (change_id, reg_id, token_hash) values (p_change, p_reg, p_hash)
  on conflict (change_id, reg_id) do update set token_hash = excluded.token_hash
  returning true $$;
revoke all on function public.wcp_change_ack_token(bigint, text, text) from public, anon, authenticated;

-- 學員按「我已收到」（信中連結，不需登入；只記第一次的時間）
create or replace function public.wcp_change_ack(p_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.change_acks%rowtype; i jsonb; t text;
begin
  update public.change_acks set ack_at = coalesce(ack_at, now()) where token_hash = p_hash returning * into a;
  if not found then return jsonb_build_object('ok', false, 'code', 'LINK_INVALID', 'message', '連結不正確或已失效，請聯絡教學部 師資培育中心'); end if;
  i := public.wcp_change_info(a.change_id);
  select c.title into t from public.courses c join public.session_changes x on x.course_id = c.course_id where x.change_id = a.change_id;
  return jsonb_build_object('ok', true, 'course_title', coalesce(t, ''), 'info', i,
    'ack_at', to_char(a.ack_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'));
end $$;
revoke all on function public.wcp_change_ack(text) from public, anon, authenticated;

-- 課程設定「延期」：日期改待公告、保留原日期、停寄這個單元還沒寄的自動信
create or replace function public.admin_session_postpone(p_session text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; v_change bigint; v_skip int; v_reg int; v_wait int;
  v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session for update;
  if not found then raise exception '找不到這個單元'; end if;
  if s.date is null then raise exception '這個單元的日期已經是待公告'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception '請填寫延期原因'; end if;
  if public.wcp_s_start(s) <= now() then raise exception '這個單元已經開始，不能延期'; end if;
  insert into public.session_changes (session_id, course_id, kind, old_date, old_start, old_end, reason, created_by)
  values (s.session_id, s.course_id, 'postpone', s.date, s.start_time, s.end_time, left(trim(p_reason), 200), v_by)
  returning change_id into v_change;
  update public.sessions set date = null where session_id = s.session_id;
  update public.mail_queue set status = 'skipped', last_error = '單元延期，日期未定'
   where course_id = s.course_id and status in ('queued', 'held')
     and (kind = 'preconfirm' or (kind in ('reminder', 'survey', 'survey_nag') and extra ->> 'session_id' = s.session_id));
  get diagnostics v_skip = row_count;
  select count(*) filter (where r.status = 'registered'), count(*) filter (where r.status = 'waitlisted') into v_reg, v_wait
    from public.registrations r join public.registration_sessions rs on rs.reg_id = r.reg_id where rs.session_id = s.session_id;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'session.postpone', 'sessions', s.session_id, jsonb_build_object('date', s.date), jsonb_build_object('date', null, 'change_id', v_change, 'reason', p_reason));
  return jsonb_build_object('ok', true, 'change_id', v_change, 'course_id', s.course_id, 'registered', v_reg, 'waitlisted', v_wait, 'skipped', v_skip);
end $$;
revoke all on function public.admin_session_postpone(text, text) from public, anon;
grant execute on function public.admin_session_postpone(text, text) to authenticated;

-- 課程頁：延期通知追蹤（已確認／未確認／寄送失敗／未寄送）
create or replace function public.admin_change_track(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_change bigint;
begin
  perform public.admin_require();
  v_change := public.wcp_open_postpone(p_course);
  if v_change is null then return null; end if;
  return (
    with tg as (
      select r.reg_id, r.emp_id, r.name, r.status,
             (select q.status from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'postpone' and (q.extra ->> 'change_id')::bigint = v_change
               order by q.mail_id desc limit 1) as mst,
             (select a.ack_at from public.change_acks a where a.change_id = v_change and a.reg_id = r.reg_id) as ack_at
        from public.registrations r join public.registration_sessions rs on rs.reg_id = r.reg_id
        join public.session_changes x on x.change_id = v_change and x.session_id = rs.session_id
       where r.status in ('registered', 'waitlisted'))
    select jsonb_build_object('info', public.wcp_change_info(v_change),
      'total', count(*), 'acked', count(*) filter (where ack_at is not null),
      'unacked', count(*) filter (where ack_at is null and mst = 'sent'),
      'failed', count(*) filter (where ack_at is null and mst = 'failed'),
      'pending', count(*) filter (where ack_at is null and mst in ('queued', 'sending', 'held')),
      'unsent', count(*) filter (where ack_at is null and (mst is null or mst = 'skipped')),
      'people', coalesce(jsonb_agg(jsonb_build_object('reg_id', reg_id, 'emp_id', emp_id, 'name', name, 'waitlisted', status = 'waitlisted',
                  'state', case when ack_at is not null then 'acked' when mst = 'sent' then 'unacked' when mst = 'failed' then 'failed'
                                when mst in ('queued', 'sending', 'held') then 'pending' else 'unsent' end,
                  'ack_at', to_char(ack_at at time zone 'Asia/Taipei', 'MM/DD HH24:MI')) order by name), '[]'::jsonb))
    from tg);
end $$;
revoke all on function public.admin_change_track(text) from public, anon;
grant execute on function public.admin_change_track(text) to authenticated;

create or replace function public.wcp_mail_kind_ok(p_group text, p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind not in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag', 'postpone') then '請選擇要寄哪一種信'
    when p_group not in ('unreg', 'reg', 'people') then '請選擇寄給誰'
    when p_group = 'unreg' and p_kind not in ('invite', 'notice') then '還沒報名的人只能寄開課通知或自訂通知'
    when p_group = 'reg' and p_kind = 'invite' then '已報名的人不寄開課通知'
    when p_group = 'unreg' and p_kind in ('reminder', 'survey_nag', 'postpone') then '只寄給已報名的人'
    else '' end $$;

create or replace function public.admin_mail_send(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.courses%rowtype;
  v_kind text := coalesce(p ->> 'kind', '');
  v_group text := coalesce(p ->> 'group', '');
  v_err text; v_ex text[]; v_at timestamptz; v_remind boolean := false; v_batch bigint; v_n int;
  v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_edit jsonb := public.wcp_mail_edit_clean(coalesce(p -> 'edit', '{}'));
  v_change bigint; v_label text; v_ref text := 'pick-' || to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD-HH24MI');
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p ->> 'course_id';
  if not found then raise exception '找不到這門課'; end if;
  v_err := public.wcp_mail_kind_ok(v_group, v_kind);
  if v_err <> '' then raise exception '%', v_err; end if;
  if v_kind = 'invite' then
    if c.status <> 'open' then raise exception '這門課還沒開放報名（狀態需為「報名中」）才能寄開課通知'; end if;
    if c.reg_close_at is not null and c.reg_close_at < now() then raise exception '這門課已過報名截止時間'; end if;
    v_remind := exists (select 1 from public.notify_batches b where b.course_id = c.course_id and b.kind = 'invite' and b.state <> 'cancelled');
  end if;
  if v_kind = 'preconfirm' then
    if not coalesce(c.preconfirm_on, false) then raise exception '請先在「出席確認」開啟這門課的出席確認'; end if;
    if now() >= coalesce(public.wcp_first_start(c.course_id), 'infinity'::timestamptz) then raise exception '課程已開始，不再寄出席確認信'; end if;
  end if;
  if v_kind = 'notice' and coalesce(v_edit ->> 'subject', '') = '' then raise exception '自訂通知請填寫主旨'; end if;
  if v_kind = 'postpone' then
    v_change := public.wcp_open_postpone(c.course_id);
    if v_change is null then raise exception '這門課沒有延期中的單元，請先在課程設定按「延期」'; end if;
  end if;

  -- 測試信：照現在的內容寄一封給自己（與這門課設定的「測試信另寄給」）
  if coalesce((p ->> 'test')::boolean, false) then
    if v_by = '' then raise exception '讀不到你的信箱，請重新登入'; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('test', null, c.course_id, v_by, '○○○', jsonb_build_object('test_kind', v_kind, 'label', '測試信',
            'compose', jsonb_build_object('course_id', c.course_id, 'kind', v_kind, 'remind', v_remind or coalesce((p ->> 'remind')::boolean, false), 'edit', v_edit),
            'cc', coalesce(c.test_cc, '')), 'queued', v_by);
    return jsonb_build_object('test', true, 'to', v_by, 'cc', coalesce(c.test_cc, ''));
  end if;

  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  if v_group = 'people' and (jsonb_array_length(coalesce(p -> 'emps', '[]')) + jsonb_array_length(coalesce(p -> 'manual', '[]'))) > 10 then
    raise exception '個別寄件一次最多 10 位';
  end if;
  if coalesce(p ->> 'at', '') <> '' then
    v_at := (p ->> 'at')::timestamptz;
    if v_at < now() - interval '5 minutes' then raise exception '指定的寄送時間已經過了'; end if;
    if v_at > now() + interval '60 days' then raise exception '寄送時間最多只能排在 60 天內'; end if;
  end if;
  select coalesce(array_agg(x), '{}') into v_ex from jsonb_array_elements_text(case when jsonb_typeof(p -> 'exclude') = 'array' then p -> 'exclude' else '[]' end) x;
  v_label := left(coalesce(nullif(trim(p ->> 'label'), ''), case v_group when 'unreg' then '還沒報名' when 'reg' then '已報名' else '個別寄件' end), 80);

  insert into public.notify_batches (kind, course_id, seg, seg_label, lists, remind, subject, msg, body, start_at, created_by)
  values (v_kind, c.course_id, v_group, v_label, '{}', v_remind, coalesce(v_edit ->> 'subject', ''), '', coalesce(v_edit ->> 'nbody', ''), coalesce(v_at, now()), v_by)
  returning batch_id into v_batch;

  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, emp_id, extra, status, next_at, created_by, batch_id, bulk)
  select case when v_kind = 'reg_ok' and t.reg_status = 'waitlisted' then 'waitlist' else v_kind end,
         t.reg_id, c.course_id, t.email, t.name, t.emp_id,
         case v_kind
           when 'invite' then jsonb_build_object('remind', v_remind, 'edit', v_edit)
           when 'postpone' then jsonb_build_object('change_id', v_change, 'edit', v_edit)
           when 'notice' then jsonb_build_object('subject', v_edit ->> 'subject', 'body', coalesce(v_edit ->> 'nbody', ''), 'edit', v_edit)
           when 'preconfirm' then jsonb_build_object('ref', v_ref, 'edit', v_edit,
                                   'remind', exists (select 1 from public.mail_queue q where q.reg_id = t.reg_id and q.kind = 'preconfirm' and q.status = 'sent'))
           else jsonb_build_object('edit', v_edit) end,
         'queued', coalesce(v_at, now()), v_by, v_batch, true
    from public.wcp_mail_targets(p) t
   where t.skip is null and not (t.k = any (v_ex)) and v_kind not in ('reminder', 'survey_nag')
     and (v_kind <> 'invite' or not exists (select 1 from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id
                                            and q.emp_id = t.emp_id and q.status in ('queued', 'sending', 'held')))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_kind = 'reminder' then  -- 上課提醒：每人寄下一次上課的單元
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, emp_id, extra, status, next_at, created_by, batch_id, bulk)
    select 'reminder', t.reg_id, c.course_id, t.email, t.name, t.emp_id,
           jsonb_build_object('session_id', ss.session_id, 'days', greatest(0, ss.date - (now() at time zone 'Asia/Taipei')::date), 'ref', v_ref, 'edit', v_edit),
           'queued', coalesce(v_at, now()), v_by, v_batch, true
      from public.wcp_mail_targets(p) t join public.sessions ss on ss.session_id = public.wcp_next_session(t.reg_id)
     where t.skip is null and not (t.k = any (v_ex))
    on conflict do nothing;
    get diagnostics v_n = row_count;
  elsif v_kind = 'survey_nag' then  -- 問卷提醒：每個已簽到、還沒填的單元各一封
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, emp_id, extra, status, next_at, created_by, batch_id, bulk)
    select 'survey_nag', t.reg_id, c.course_id, t.email, t.name, t.emp_id,
           jsonb_build_object('session_id', s.session_id, 'due', public.wcp_tp(public.wcp_sv_due(s, a)), 'ref', v_ref, 'edit', v_edit),
           'queued', coalesce(v_at, now()), v_by, v_batch, true
      from public.wcp_mail_targets(p) t
      join public.attendance a on a.reg_id = t.reg_id and (a.check_in_at is not null or a.qualified)
      join public.sessions s on s.session_id = a.session_id
     where t.skip is null and not (t.k = any (v_ex))
       and public.wcp_s_end(s) <= now() and (public.wcp_sv_due(s, a) is null or now() < public.wcp_sv_due(s, a))
       and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || t.reg_id)
    on conflict do nothing;
    get diagnostics v_n = row_count;
  end if;
  if v_n = 0 then
    delete from public.notify_batches where batch_id = v_batch;
    raise exception '沒有可寄送的對象（可能都被略過或取消勾選了）';
  end if;
  update public.notify_batches set total = v_n where batch_id = v_batch;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'mail.send', 'notify_batches', v_batch::text, null,
          jsonb_build_object('course_id', c.course_id, 'kind', v_kind, 'group', v_group, 'label', v_label, 'count', v_n, 'at', coalesce(v_at, now())));
  return jsonb_build_object('ok', true, 'batch_id', v_batch, 'count', v_n, 'kind', v_kind, 'remind', v_remind, 'minutes', ceil(v_n / 20.0));
end $$;
