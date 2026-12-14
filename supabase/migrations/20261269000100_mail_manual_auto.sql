/* 12/14 寄信頁：「上課提醒」「問卷提醒」也可以手動寄（系統照樣自動寄）；手動寄的有 ref，不會被自動寄的擋掉 */
alter table public.notify_batches drop constraint if exists notify_batches_kind_check;
alter table public.notify_batches add constraint notify_batches_kind_check
  check (kind in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag'));
drop index if exists public.mail_queue_reminder_once;
create unique index mail_queue_reminder_once on public.mail_queue (reg_id, (extra ->> 'session_id'), (extra ->> 'days'), (coalesce(extra ->> 'ref', ''))) where kind = 'reminder';
drop index if exists public.mail_queue_survey_once;
create unique index mail_queue_survey_once on public.mail_queue (reg_id, kind, (extra ->> 'session_id'), (coalesce(extra ->> 'ref', ''))) where kind = any (array['survey', 'survey_nag']);

-- 這位學員下一次上課的單元（還沒開始的）
create or replace function public.wcp_next_session(p_reg text) returns text
language sql stable security definer set search_path = '' as $$
  select s.session_id from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
   where rs.reg_id = p_reg and s.date is not null and coalesce(public.wcp_s_start(s), (s.date + time '23:59') at time zone 'Asia/Taipei') > now()
   order by s.date, s.start_time nulls last limit 1 $$;
-- 這位學員已簽到、下課了、還沒填、問卷還沒截止的單元數
create or replace function public.wcp_nag_sessions(p_reg text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.attendance a join public.sessions s on s.session_id = a.session_id
   where a.reg_id = p_reg and (a.check_in_at is not null or a.qualified) and public.wcp_s_end(s) <= now()
     and (public.wcp_sv_due(s, a) is null or now() < public.wcp_sv_due(s, a))
     and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || p_reg) $$;
revoke all on function public.wcp_next_session(text), public.wcp_nag_sessions(text) from public, anon, authenticated;

create or replace function public.wcp_mail_kind_ok(p_group text, p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind not in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag') then '請選擇要寄哪一種信'
    when p_group not in ('unreg', 'reg', 'people') then '請選擇寄給誰'
    when p_group = 'unreg' and p_kind not in ('invite', 'notice') then '還沒報名的人只能寄開課通知或自訂通知'
    when p_group = 'reg' and p_kind = 'invite' then '已報名的人不寄開課通知'
    when p_group = 'unreg' and p_kind in ('reminder', 'survey_nag') then '只寄給已報名的人'
    else '' end $$;

create or replace function public.wcp_mail_targets(p jsonb)
returns table (k text, emp_id text, name text, unit text, email text, reg_id text, reg_status text, skip text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_course text := coalesce(p ->> 'course_id', '');
  v_kind   text := coalesce(p ->> 'kind', '');
  v_group  text := coalesce(p ->> 'group', '');
  v_segs   text[];
  v_regs   text[];
  v_lists  text[];
  v_emps   text[];
  v_started boolean;
begin
  select coalesce(array_agg(x), '{}') into v_segs from jsonb_array_elements_text(case when jsonb_typeof(p -> 'segs') = 'array' then p -> 'segs' else '[]' end) x;
  select coalesce(array_agg(x), '{}') into v_regs from jsonb_array_elements_text(case when jsonb_typeof(p -> 'regs') = 'array' then p -> 'regs' else '[]' end) x;
  select coalesce(array_agg(x), '{}') into v_lists from jsonb_array_elements_text(case when jsonb_typeof(p -> 'lists') = 'array' then p -> 'lists' else '[]' end) x;
  select coalesce(array_agg(public.wcp_norm_emp(x)), '{}') into v_emps from jsonb_array_elements_text(case when jsonb_typeof(p -> 'emps') = 'array' then p -> 'emps' else '[]' end) x;
  v_started := now() >= coalesce(public.wcp_first_start(v_course), 'infinity'::timestamptz);

  if v_group = 'unreg' then
    -- 還沒報名：上課族群＋勾選的名單（重複的人只算一次）；已報名、不符資格、沒有信箱的人在 wcp_nc_recipients 已排除
    return query
      select distinct on (t.emp_id) t.emp_id, t.emp_id, t.name, coalesce(s.unit, ''), lower(t.email), null::text, ''::text, null::text
        from (select * from public.wcp_nc_recipients(v_course, 'todo', '{}') where coalesce((p ->> 'todo')::boolean, false)
              union all
              select * from public.wcp_nc_recipients(v_course, 'group', v_lists) where cardinality(v_lists) > 0) t
        left join public.staff s on s.emp_id = t.emp_id
       order by t.emp_id;
    return;
  end if;

  if v_group = 'reg' then
    return query
      select g.reg_id, g.emp_id, g.name, coalesce(g.unit, ''), lower(coalesce(g.email, '')), g.reg_id, g.status,
             case when coalesce(g.email, '') = '' then '沒有信箱'
                  when v_kind in ('reg_confirm', 'preconfirm') and g.status <> 'registered' then case g.status when 'waitlisted' then '候補不寄這封信' else '待審核不寄這封信' end
                  when v_kind = 'reg_ok' and g.status not in ('registered', 'waitlisted') then '待審核不寄這封信'
                  when v_kind = 'preconfirm' and exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null) then '已回覆出席確認'
                  when v_kind = 'preconfirm' and v_started then '課程已開始'
                  when v_kind in ('reminder', 'survey_nag') and g.status <> 'registered' then '候補／待審核不寄這封信'
                  when v_kind = 'reminder' and public.wcp_next_session(g.reg_id) is null then '沒有即將上課的單元'
                  when v_kind = 'survey_nag' and public.wcp_nag_sessions(g.reg_id) = 0 then '沒有需要填的問卷（沒簽到或已填）'
             end
        from public.registrations g
       where g.course_id = v_course and g.status <> 'cancelled'
         and ( ('registered' = any (v_segs) and g.status = 'registered')
            or ('waitlisted' = any (v_segs) and g.status = 'waitlisted')
            or ('att_yes' = any (v_segs) and g.status = 'registered'
                and exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null and x.will_attend))
            or (('att_none' = any (v_segs) or 'att_unsent' = any (v_segs)) and g.status = 'registered'
                and not exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null)
                and ((('att_none' = any (v_segs)) and exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'preconfirm' and q.status = 'sent'))
                  or (('att_unsent' = any (v_segs)) and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'preconfirm' and q.status = 'sent'))))
            or ('prereq' = any (v_segs) and g.status in ('registered', 'pending')
                and exists (select 1 from public.prereq_status ps where ps.reg_id = g.reg_id and not ps.done))
            or ('no_regok' = any (v_segs) and g.source <> 'import' and (
                  (g.status = 'registered' and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind in ('reg_ok', 'promoted') and q.status = 'sent'))
               or (g.status = 'waitlisted' and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'waitlist' and q.status = 'sent'))))
            or (g.reg_id = any (v_regs)) )
       order by g.created_at;
    return;
  end if;

  if v_group = 'people' then
    return query
      with e as (select x.emp, min(x.ord) ord from unnest(v_emps) with ordinality x(emp, ord) group by x.emp),
      t as (
        select e.ord, coalesce(s.emp_id, e.emp) emp, coalesce(s.name, '') nm, coalesce(s.unit, '') un, lower(coalesce(s.email, '')) em,
               (s.emp_id is not null and s.active) found, g.reg_id rid, g.status st
          from e left join public.staff s on s.emp_id = e.emp
          left join lateral (select r.reg_id, r.status from public.registrations r where r.course_id = v_course and r.emp_id = e.emp and r.status <> 'cancelled' limit 1) g on true)
      select coalesce(t.rid, t.emp), t.emp, t.nm, t.un, t.em, t.rid, coalesce(t.st, ''),
             case when not t.found then '名冊查不到'
                  when t.em = '' then '沒有信箱'
                  when v_kind = 'invite' and t.rid is not null then '已報名這門課'
                  when v_kind in ('reg_confirm', 'preconfirm') and coalesce(t.st, '') <> 'registered' then '不是這門課的正取'
                  when v_kind = 'reg_ok' and coalesce(t.st, '') not in ('registered', 'waitlisted') then '沒有報名這門課'
                  when v_kind = 'preconfirm' and exists (select 1 from public.pre_confirms x where x.reg_id = t.rid and x.submitted_at is not null) then '已回覆出席確認'
                  when v_kind in ('reminder', 'survey_nag') and coalesce(t.st, '') <> 'registered' then '不是這門課的正取'
                  when v_kind = 'reminder' and public.wcp_next_session(t.rid) is null then '沒有即將上課的單元'
                  when v_kind = 'survey_nag' and public.wcp_nag_sessions(t.rid) = 0 then '沒有需要填的問卷（沒簽到或已填）'
             end
        from t order by t.ord;
    -- 手動輸入：名冊查不到的人（例：外院講師），只用在這次寄信
    return query
      select 'm:' || lower(trim(m ->> 'email')), '', left(trim(coalesce(m ->> 'name', '')), 40), '外部', lower(trim(m ->> 'email')), null::text, '',
             case when lower(trim(m ->> 'email')) !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then '信箱格式不對'
                  when trim(coalesce(m ->> 'name', '')) = '' then '沒有填姓名'
                  when v_kind <> 'notice' then '手動輸入的人只能寄自訂通知' end
        from jsonb_array_elements(case when jsonb_typeof(p -> 'manual') = 'array' then p -> 'manual' else '[]' end) m;
    return;
  end if;
end $$;
revoke all on function public.wcp_mail_targets(jsonb) from public, anon, authenticated;

create or replace function public.admin_mail_send(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.courses%rowtype;
  v_kind text := coalesce(p ->> 'kind', '');
  v_group text := coalesce(p ->> 'group', '');
  v_err text; v_ex text[]; v_at timestamptz; v_remind boolean := false; v_batch bigint; v_n int;
  v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_edit jsonb := public.wcp_mail_edit_clean(coalesce(p -> 'edit', '{}'));
  v_label text; v_ref text := 'pick-' || to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD-HH24MI');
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
