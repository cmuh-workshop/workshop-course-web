-- 寄信頁可直接修改延期原因（預覽中可編輯）；正式寄出時存回異動紀錄
create or replace function public.wcp_mail_edit_clean(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'subject', nullif(left(trim(coalesce(e ->> 'subject', '')), 120), ''),
    'reason', nullif(left(trim(coalesce(e ->> 'reason', '')), 200), ''),
    'lead', nullif(left(trim(coalesce(e ->> 'lead', '')), 1500), ''),
    'notes', nullif(left(trim(coalesce(e ->> 'notes', '')), 1500), ''),
    'ntitle', nullif(left(trim(coalesce(e ->> 'ntitle', '')), 120), ''),
    'nbody', nullif(left(trim(coalesce(e ->> 'nbody', '')), 6000), ''),
    'fields', (select jsonb_agg(jsonb_build_object('icon', left(coalesce(f ->> 'icon', ''), 4), 'label', left(trim(coalesce(f ->> 'label', '')), 20),
                                                    'text', left(trim(coalesce(f ->> 'text', '')), 300)))
                 from (select f from jsonb_array_elements(case when jsonb_typeof(e -> 'fields') = 'array' then e -> 'fields' else '[]' end) f limit 6) z
                where trim(coalesce(f ->> 'label', '')) <> '' or trim(coalesce(f ->> 'text', '')) <> ''))) $$;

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
    if v_change is null then raise exception '這門課沒有延期中的單元，請先在課程總覽按「延期」'; end if;
    -- 在寄信頁改了延期原因：正式寄出時一併存回異動紀錄（舊原因記在 audit_log），學員確認頁也會一致
    if coalesce(v_edit ->> 'reason', '') <> '' and not coalesce((p ->> 'test')::boolean, false)
       and (v_edit ->> 'reason') is distinct from (select x.reason from public.session_changes x where x.change_id = v_change) then
      perform public.admin_change_reason(v_change, v_edit ->> 'reason');
    end if;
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
