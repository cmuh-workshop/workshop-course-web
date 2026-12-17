-- 12/17 學員取消規則（承辦人定案）
-- 1. 每門課設定取消方式（存在 audience_rule.cancel_mode）：
--    一般課程型（預設）：開課前學員都可以自己取消
--    工作坊型：開課前一個工作日 17:00 後，正取學員改為「申請取消」，由承辦人同意或回覆一次
-- 2. 有人候補時，空位只給候補（由遞補處理）；新報名一律排候補，報名頁剩餘名額顯示 0
-- 3. 取消後各處一致：學員自行取消也記取消原因；學習專區顯示原因與下一步

create or replace function public.wcp_cancel_mode(r jsonb) returns text language sql immutable set search_path = '' as $$
  select case when coalesce(r ->> 'cancel_mode', '') = 'workshop' then 'workshop' else 'general' end $$;

-- 學員可以自己線上取消的最後時間：一般課程型＝第一個單元開始；工作坊型＝開課前一個工作日（週一到週五）17:00
create or replace function public.wcp_cancel_deadline(p_course text) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare v_d date; v_mode text;
begin
  select public.wcp_cancel_mode(audience_rule) into v_mode from public.courses where course_id = p_course;
  if v_mode is null then return null; end if;
  if v_mode = 'general' then return public.wcp_first_start(p_course); end if;
  select min(date) into v_d from public.sessions where course_id = p_course and date is not null;
  if v_d is null then return null; end if;
  v_d := v_d - 1;
  while extract(isodow from v_d) in (6, 7) loop v_d := v_d - 1; end loop;
  return (v_d + time '17:00') at time zone 'Asia/Taipei';
end $$;

create or replace function public.wcp_left(p_cap int, p_taken int, p_wait int) returns int language sql immutable set search_path = '' as $$
  select case when coalesce(p_wait, 0) > 0 then 0 else greatest(coalesce(p_cap, 0) - coalesce(p_taken, 0), 0) end $$;

/* ---------- 取消申請 ---------- */
create table if not exists public.cancel_requests (
  req_id      bigint generated always as identity primary key,
  course_id   text not null,
  reg_id      text not null,
  emp_id      text not null,
  kind        text not null default '',
  message     text not null default '',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'replied', 'withdrawn')),
  reply       text not null default '',
  handled_by  text not null default '',
  created_at  timestamptz not null default now(),
  handled_at  timestamptz
);
create unique index if not exists cancel_requests_one_pending on public.cancel_requests (reg_id) where status = 'pending';
create index if not exists cancel_requests_course on public.cancel_requests (course_id, created_at desc);
alter table public.cancel_requests enable row level security;
revoke all on public.cancel_requests from anon, authenticated;

-- 報名被取消（不論誰取消）時，處理中的申請一律標為已同意
create or replace function public.cancel_requests_on_cancel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    update public.cancel_requests set status = 'approved', handled_at = now(), handled_by = coalesce(nullif(auth.jwt() ->> 'email', ''), 'system')
     where reg_id = new.reg_id and status = 'pending';
  end if;
  return new;
end $$;
drop trigger if exists registrations_cancel_req on public.registrations;
create trigger registrations_cancel_req after update of status on public.registrations
  for each row execute function public.cancel_requests_on_cancel();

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
     and now() < coalesce(v_first - interval '48 hours', 'infinity'::timestamptz) then
    v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category);
  end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;

-- 學員送出取消申請：只有工作坊型、正取、已過自行取消期限、課程還沒結束
create or replace function public.wcp_cancel_req_send(p_emp text, p_reg text, p_kind text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.registrations%rowtype; c public.courses%rowtype; v_dl timestamptz; v_last timestamptz; v_id bigint; v_to text;
  v_kind text := left(trim(coalesce(p_kind, '')), 30); v_msg text := left(trim(coalesce(p_message, '')), 500);
begin
  select * into v_r from public.registrations where reg_id = p_reg and emp_id = public.wcp_norm_emp(p_emp);
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這筆報名'); end if;
  if v_r.status <> 'registered' then return jsonb_build_object('ok', false, 'code', 'STATE', 'message', '這筆報名目前不是正取，不需要申請取消'); end if;
  select * into c from public.courses where course_id = v_r.course_id;
  v_dl := public.wcp_cancel_deadline(c.course_id);
  if public.wcp_cancel_mode(c.audience_rule) <> 'workshop' or v_dl is null or now() < v_dl then
    return jsonb_build_object('ok', false, 'code', 'SELF', 'message', '目前還可以自己取消報名，不需要申請');
  end if;
  select max(public.wcp_s_start(s)) into v_last from public.sessions s where s.course_id = c.course_id;
  if v_last is not null and now() >= v_last then return jsonb_build_object('ok', false, 'code', 'ENDED', 'message', '課程已進行到最後一個單元，請直接聯絡承辦人'); end if;
  if v_kind = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請選擇取消原因'); end if;
  if v_kind = '其他' and v_msg = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '選「其他」請補充說明'); end if;
  if exists (select 1 from public.cancel_requests where reg_id = p_reg and status = 'pending') then
    return jsonb_build_object('ok', false, 'code', 'ALREADY', 'message', '已經送出取消申請，承辦人處理中');
  end if;
  insert into public.cancel_requests (course_id, reg_id, emp_id, kind, message) values (c.course_id, p_reg, v_r.emp_id, v_kind, v_msg)
  returning req_id into v_id;
  -- 立即通知承辦人（收件人同「報名受阻通知」）
  select string_agg(lower(trim(x)), ',') into v_to
    from jsonb_array_elements_text(coalesce((select value from public.app_settings where key = 'inquiry_to'), '[]'::jsonb)) x where trim(x) <> '';
  if coalesce(v_to, '') <> '' then
    perform public.mail_enqueue('alert', null, c.course_id, v_to, '承辦人', jsonb_build_object('kind', 'cancel_req', 'title', '學員申請取消報名',
      'course_title', c.title, 'first', public.wcp_tp(public.wcp_first_start(c.course_id)), 'name', v_r.name, 'unit', coalesce(v_r.unit, ''),
      'reason', v_kind, 'message', v_msg, 'at', public.wcp_tp(now())), 'learner');
  end if;
  return jsonb_build_object('ok', true, 'req_id', v_id, 'at', public.wcp_tp(now()));
end $$;

create or replace function public.wcp_cancel_req_withdraw(p_emp text, p_req bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.cancel_requests set status = 'withdrawn', handled_at = now(), handled_by = 'learner'
   where req_id = p_req and emp_id = public.wcp_norm_emp(p_emp) and status = 'pending';
  if not found then return jsonb_build_object('ok', false, 'code', 'STATE', 'message', '這筆申請已經處理，無法撤回'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 承辦端：待處理與最近處理過的申請（p_course 空白＝全部課程）
create or replace function public.admin_cancel_reqs(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by (x ->> 'status') <> 'pending', x ->> 'at' desc) from (
    select jsonb_build_object('id', q.req_id, 'course_id', q.course_id, 'title', c.title, 'first_txt', public.wcp_md_dow(public.wcp_first_start(q.course_id)),
             'reg_id', q.reg_id, 'name', r.name, 'emp_id', r.emp_id, 'unit', coalesce(r.unit, ''), 'reg_status', r.status,
             'kind', q.kind, 'message', q.message, 'status', q.status, 'reply', q.reply, 'at', public.wcp_tp(q.created_at),
             'handled_at', public.wcp_tp(q.handled_at), 'handled_by', q.handled_by) x
      from public.cancel_requests q join public.registrations r on r.reg_id = q.reg_id join public.courses c on c.course_id = q.course_id
     where (coalesce(p_course, '') = '' or q.course_id = p_course) and q.status <> 'withdrawn'
       and (q.status = 'pending' or (coalesce(p_course, '') <> '' and q.created_at > now() - interval '60 days'))
     order by q.created_at desc limit 100) t), '[]'::jsonb);
end $$;

-- 承辦人回覆（只回一次）：寄信告知學員，申請結束；學員可以再送一筆新的申請
create or replace function public.admin_cancel_req_reply(p_req bigint, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q public.cancel_requests%rowtype; r public.registrations%rowtype; c public.courses%rowtype; v_t text := left(trim(coalesce(p_text, '')), 1000);
begin
  perform public.admin_require();
  if v_t = '' then raise exception '請填寫回覆內容'; end if;
  select * into q from public.cancel_requests where req_id = p_req for update;
  if not found then raise exception '找不到這筆申請'; end if;
  if q.status <> 'pending' then raise exception '這筆申請已經處理過了'; end if;
  update public.cancel_requests set status = 'replied', reply = v_t, handled_at = now(), handled_by = coalesce(auth.jwt() ->> 'email', '') where req_id = p_req;
  select * into r from public.registrations where reg_id = q.reg_id;
  select * into c from public.courses where course_id = q.course_id;
  if coalesce(r.email, '') <> '' then
    perform public.mail_enqueue('notice', r.reg_id, c.course_id, r.email, r.name,
      jsonb_build_object('raw', true, 'subject', '【取消申請回覆】' || c.title, 'body', '您申請取消報名（原因：' || q.kind || '），承辦人回覆如下：' || chr(10) || chr(10) || v_t ||
        chr(10) || chr(10) || '您目前仍是正取。如果還是需要取消，可以在學習專區再送一次申請。'),
      coalesce(auth.jwt() ->> 'email', 'admin'));
  end if;
  return jsonb_build_object('ok', true, 'mailed', coalesce(r.email, '') <> '');
end $$;

revoke all on function public.wcp_cancel_req_send(text, text, text, text), public.wcp_cancel_req_withdraw(text, bigint), public.wcp_cancel(text, text, text),
  public.wcp_cancel_deadline(text) from public, anon, authenticated;
revoke all on function public.admin_cancel_reqs(text), public.admin_cancel_req_reply(bigint, text) from public, anon;
grant execute on function public.admin_cancel_reqs(text), public.admin_cancel_req_reply(bigint, text) to authenticated;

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
      if coalesce(v_c.audience_rule -> 'paused', '[]'::jsonb) ? v_pool then  -- 承辦人暫停這個名額池（不再收正取或候補）
        return jsonb_build_object('ok', false, 'code', 'FULL', 'message',
          case v_pool when 'doctor' then '醫師' else '醫事人員' end || '名額已滿，目前暫停受理報名。如有疑問請聯絡承辦人。');
      end if;
      v_cap := (v_c.audience_rule -> 'quota' ->> v_pool)::int;
      v_taken := public.wcp_pool_taken(p_course, v_pool);
      if v_taken < v_cap and not exists (select 1 from public.registrations w where w.course_id = p_course and w.status = 'waitlisted' and public.wcp_pool(w.job_category) = v_pool)
      then v_status := 'registered';  -- 有人候補時空位只給候補（由遞補處理），新報名排到候補最後
      elsif v_c.waitlist_on then
        v_status := 'waitlisted';
        select coalesce(max(waitlist_no), 0) + 1 into v_wno from public.registrations where course_id = p_course;
      else
        return jsonb_build_object('ok', false, 'code', 'FULL', 'message', case v_pool when 'doctor' then '醫師名額已滿' else '醫事人員名額已滿' end);
      end if;
    end if;
  else
    select count(*) into v_taken from public.registrations where course_id = p_course and status in ('registered', 'pending');
    if v_taken < v_c.capacity and not exists (select 1 from public.registrations w where w.course_id = p_course and w.status = 'waitlisted') then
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

create or replace function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x.c order by x.fd nulls last, x.cid), '[]'::jsonb)
  from (
    select co.course_id as cid, (select min(s.date) from public.sessions s where s.course_id = co.course_id) as fd, jsonb_build_object(
      'course_id', co.course_id, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', case when q.info is not null
          then public.wcp_left((q.info -> 'doctor' ->> 'cap')::int, (q.info -> 'doctor' ->> 'taken')::int, (q.info -> 'doctor' ->> 'waitlisted')::int) + public.wcp_left((q.info -> 'medical' ->> 'cap')::int, (q.info -> 'medical' ->> 'taken')::int, (q.info -> 'medical' ->> 'waitlisted')::int)
          else case when exists (select 1 from public.registrations w where w.course_id = co.course_id and w.status = 'waitlisted') then 0
            else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end end,
      'quota', case when q.info is not null then jsonb_build_object(
          'doctor', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'doctor', 'cap', q.info -> 'doctor' -> 'cap', 'left', public.wcp_left((q.info -> 'doctor' ->> 'cap')::int, (q.info -> 'doctor' ->> 'taken')::int, (q.info -> 'doctor' ->> 'waitlisted')::int)),
          'medical', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'medical', 'cap', q.info -> 'medical' -> 'cap', 'left', public.wcp_left((q.info -> 'medical' ->> 'cap')::int, (q.info -> 'medical' ->> 'taken')::int, (q.info -> 'medical' ->> 'waitlisted')::int)),
          'screened', (q.info ->> 'exclude_completed') <> '' or jsonb_array_length(q.info -> 'exclude_lists') > 0) end,
      'exclude_lists', case when jsonb_typeof(co.audience_rule -> 'exclude_lists') = 'array' then co.audience_rule -> 'exclude_lists' else '[]'::jsonb end,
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
    cross join lateral (select public.wcp_quota_info(co) as info offset 0) q  -- offset 0：每門課只算一次名額
    where co.status in ('open', 'closed', 'running')
    offset 0  -- 先組好每門課的資料，排序時不再重算
  ) x;
$$;

create or replace function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'cancel_mode', public.wcp_cancel_mode(c.audience_rule), 'cancel_deadline', public.wcp_tp(public.wcp_cancel_deadline(c.course_id)),
    'cancel_reason', coalesce(r.cancel_reason, ''), 'cancelled_at', public.wcp_tp(r.cancelled_at),
    'cancel_req', (select jsonb_build_object('id', q.req_id, 'status', q.status, 'at', public.wcp_tp(q.created_at), 'kind', q.kind, 'reply', q.reply, 'replied_at', public.wcp_tp(q.handled_at))
                    from public.cancel_requests q where q.reg_id = r.reg_id and q.status <> 'withdrawn' order by q.created_at desc limit 1),
    'pre_needed', coalesce(c.preconfirm_on, false) or (jsonb_typeof(c.presurvey_questions) = 'array' and jsonb_array_length(c.presurvey_questions) > 0),
    'pre', (select jsonb_build_object('attend', p.will_attend, 'at', public.wcp_tp(p.submitted_at)) from public.pre_confirms p where p.reg_id = r.reg_id),
    'cert_category', coalesce(c.cert_category, ''), 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'remind_days', (select case when s.enabled and s.token_enc <> '' then
                      (case when s.remind_d3 then '[3]'::jsonb else '[]'::jsonb end) || (case when s.remind_d1 then '[1]'::jsonb else '[]'::jsonb end)
                    else '[]'::jsonb end from public.mail_settings s where s.id = 1),
    'mail_sent_at', (select max(q.sent_at) from public.mail_queue q
                      where q.reg_id = r.reg_id and q.status = 'sent' and q.kind in ('reg_ok', 'waitlist', 'promoted')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue,
        'seq', s.seq, 'hours', coalesce(s.hours, 0),
        'check_in', public.wcp_tp(a.check_in_at), 'check_out', public.wcp_tp(a.check_out_at),
        'minutes', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'qualified', coalesce(a.qualified, false),
        'att_final', a.check_out_at is not null or a.source = 'teams' or coalesce(a.qualified, false),
        'survey_done', exists (select 1 from public.survey_responses v where v.session_id = s.session_id and v.reg_id = r.reg_id),
        'survey_open', public.wcp_tp(coalesce(s.survey_open_at, public.wcp_s_start(s))),
        'survey_due', public.wcp_tp(public.wcp_sv_due(s, a))) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
      left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id
      where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;

-- 明天（12/18）的吳維喬工作坊與 1/30 臨床教練工作坊設為工作坊型
update public.courses set audience_rule = coalesce(audience_rule, '{}'::jsonb) || '{"cancel_mode": "workshop"}'::jsonb
 where course_id in ('C2026-002', 'C2026-005');
