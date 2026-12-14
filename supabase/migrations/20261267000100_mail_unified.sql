/* 12/14 寄信整合：一個寄信頁、三組對象（還沒報名／已報名／個別寄件）＋信件種類＋只用這一次的修改
   - wcp_mail_targets：依人群定義算出收件人與略過原因（同一套算法供人數、確認框、寄出共用）
   - admin_mail_audience：確認框用（人數、名單、略過原因、24 小時內已收過同一種信）
   - admin_mail_send：排入整批（可排定時間、可暫停）；test＝寄一封給自己
   - admin_staff_search：個別寄件用員工代號或姓名找人
   - admin_mail_log：這門課的寄信紀錄
   名單只在承辦人畫面顯示，不寫進任何紀錄檔。 */

alter table public.notify_batches drop constraint if exists notify_batches_kind_check;
alter table public.notify_batches add constraint notify_batches_kind_check
  check (kind in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm'));
alter table public.notify_batches drop constraint if exists notify_batches_seg_check;
alter table public.notify_batches add constraint notify_batches_seg_check
  check (seg in ('todo', 'group', 'registered', 'waitlisted', 'att_yes', 'att_none', 'att_unsent', 'prereq', 'emps', 'unreg', 'reg', 'people'));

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
            or ('no_regok' = any (v_segs) and (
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

-- 對象與信件種類是否相符；回傳錯誤訊息（空字串＝可以）
create or replace function public.wcp_mail_kind_ok(p_group text, p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_kind not in ('invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm') then '請選擇要寄哪一種信'
    when p_group not in ('unreg', 'reg', 'people') then '請選擇寄給誰'
    when p_group = 'unreg' and p_kind not in ('invite', 'notice') then '還沒報名的人只能寄開課通知或自訂通知'
    when p_group = 'reg' and p_kind = 'invite' then '已報名的人不寄開課通知'
    else '' end $$;

create or replace function public.admin_mail_audience(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_err text; v_kind text := coalesce(p ->> 'kind', ''); v_ex text[]; v_n int; v_people jsonb; v_skip jsonb; v_recent int;
begin
  perform public.admin_require();
  v_err := public.wcp_mail_kind_ok(p ->> 'group', v_kind);
  if v_err <> '' then return jsonb_build_object('error', v_err, 'count', 0, 'people', '[]'::jsonb, 'skipped', '[]'::jsonb); end if;
  if p ->> 'group' = 'people' and (jsonb_array_length(coalesce(p -> 'emps', '[]')) + jsonb_array_length(coalesce(p -> 'manual', '[]'))) > 10 then
    return jsonb_build_object('error', '個別寄件一次最多 10 位', 'count', 0, 'people', '[]'::jsonb, 'skipped', '[]'::jsonb);
  end if;
  select coalesce(array_agg(x), '{}') into v_ex from jsonb_array_elements_text(case when jsonb_typeof(p -> 'exclude') = 'array' then p -> 'exclude' else '[]' end) x;
  with t as (select * from public.wcp_mail_targets(p))
  select count(*) filter (where t.skip is null and not (t.k = any (v_ex))),
         coalesce(jsonb_agg(jsonb_build_object('key', t.k, 'emp_id', t.emp_id, 'name', t.name, 'unit', t.unit, 'email', t.email, 'status', t.reg_status,
           'off', t.k = any (v_ex))) filter (where t.skip is null), '[]'),
         coalesce(jsonb_agg(jsonb_build_object('key', t.k, 'emp_id', t.emp_id, 'name', t.name, 'reason', t.skip)) filter (where t.skip is not null), '[]'),
         count(*) filter (where t.skip is null and not (t.k = any (v_ex)) and exists (
           select 1 from public.mail_queue q where q.course_id = p ->> 'course_id' and q.created_at > now() - interval '24 hours'
              and q.status in ('queued', 'sending', 'sent', 'held')
              and (q.kind = v_kind or (v_kind = 'reg_ok' and q.kind in ('waitlist', 'promoted')))
              and ((t.reg_id is not null and q.reg_id = t.reg_id) or (t.emp_id <> '' and q.emp_id = t.emp_id) or q.to_email = t.email)))
    into v_n, v_people, v_skip, v_recent from t;
  return jsonb_build_object('count', v_n, 'people', v_people, 'skipped', v_skip, 'recent', v_recent,
    'remind', v_kind = 'invite' and exists (select 1 from public.notify_batches b where b.course_id = p ->> 'course_id' and b.kind = 'invite' and b.state <> 'cancelled'));
end $$;
revoke all on function public.admin_mail_audience(jsonb) from public, anon;
grant execute on function public.admin_mail_audience(jsonb) to authenticated;

-- 只用這一次的修改：主旨、開頭、說明、新增欄位（最多 6 列）、自訂通知的標題與內文
create or replace function public.wcp_mail_edit_clean(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'subject', nullif(left(trim(coalesce(e ->> 'subject', '')), 120), ''),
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
   where t.skip is null and not (t.k = any (v_ex))
     and (v_kind <> 'invite' or not exists (select 1 from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id
                                            and q.emp_id = t.emp_id and q.status in ('queued', 'sending', 'held')))
  on conflict do nothing;
  get diagnostics v_n = row_count;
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
revoke all on function public.admin_mail_send(jsonb) from public, anon;
grant execute on function public.admin_mail_send(jsonb) to authenticated;

-- 個別寄件：用員工代號或姓名找人（最多 8 筆）
create or replace function public.admin_staff_search(p_course text, p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := trim(coalesce(p_q, ''));
begin
  perform public.admin_require();
  if char_length(v_q) < 1 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(z order by z ->> 'rank', z ->> 'emp_id') from (
    select jsonb_build_object('emp_id', s.emp_id, 'name', s.name, 'unit', s.unit, 'title', s.title, 'has_email', s.email <> '',
             'reg', (select g.status from public.registrations g where g.course_id = p_course and g.emp_id = s.emp_id and g.status <> 'cancelled' limit 1),
             'rank', case when s.emp_id = public.wcp_norm_emp(v_q) then '0' when s.name = v_q then '1' else '2' end) z
      from public.staff s
     where s.active and (s.emp_id = public.wcp_norm_emp(v_q) or s.name = v_q
           or (char_length(v_q) >= 1 and s.name like v_q || '%') or (char_length(v_q) >= 3 and s.emp_id like upper(v_q) || '%'))
     order by case when s.emp_id = public.wcp_norm_emp(v_q) then 0 when s.name = v_q then 1 else 2 end, s.name
     limit 8) y), '[]'::jsonb);
end $$;
revoke all on function public.admin_staff_search(text, text) from public, anon;
grant execute on function public.admin_staff_search(text, text) to authenticated;

-- 寄信頁預覽用（伺服器端）：課程全部資料與單元
create or replace function public.wcp_compose_data(p_course text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode, 'online_url', c.online_url,
                 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'description', c.description, 'confirm_mail', c.confirm_mail,
                 'mail_content', c.mail_content, 'pre', public.wcp_pre_cfg(c), 'status', c.status, 'capacity', c.capacity,
                 'quota', case when public.wcp_quota_on(coalesce(c.audience_rule, '{}'::jsonb)) then c.audience_rule -> 'quota' end,
                 'reg_close_at', to_char(c.reg_close_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'))
               from public.courses c where c.course_id = p_course),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.sessions s where s.course_id = p_course), '[]'::jsonb)) $$;
revoke all on function public.wcp_compose_data(text) from public, anon, authenticated;

-- 寄信紀錄：承辦人寄的每一批＋系統自動寄的信（依種類與日期合併）
create or replace function public.admin_mail_log(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object(
    'batches', coalesce((select jsonb_agg(public.wcp_nc_batch_json(b) order by b.batch_id desc)
                 from (select * from public.notify_batches b where b.course_id = p_course order by b.batch_id desc limit 30) b), '[]'::jsonb),
    'auto', coalesce((select jsonb_agg(jsonb_build_object('day', y.day, 'kind', y.kind, 'label', public.wcp_mail_kind_label(y.kind),
                 'total', y.total, 'sent', y.sent, 'failed', y.failed, 'waiting', y.waiting) order by y.day desc, y.kind) from (
                 select to_char(q.created_at at time zone 'Asia/Taipei', 'YYYY-MM-DD') as day, q.kind, count(*) total,
                        count(*) filter (where q.status = 'sent') sent, count(*) filter (where q.status = 'failed') failed,
                        count(*) filter (where q.status in ('queued', 'sending', 'held')) waiting
                   from public.mail_queue q
                  where q.course_id = p_course and q.batch_id is null and q.kind not in ('test', 'alert', 'inquiry')
                    and q.created_at > now() - interval '60 days'
                  group by 1, 2 order by 1 desc limit 40) y), '[]'::jsonb));
end $$;
revoke all on function public.admin_mail_log(text) from public, anon;
grant execute on function public.admin_mail_log(text) to authenticated;
