/* 名額池暫停受理（12/12）：例如臨床教練工作坊醫事名額已滿、候補足夠時，暫停醫事報名，醫師照常開放 */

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
          'doctor', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'doctor', 'cap', q.info -> 'doctor' -> 'cap', 'left', greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0)),
          'medical', jsonb_build_object('paused', coalesce(co.audience_rule -> 'paused', '[]'::jsonb) ? 'medical', 'cap', q.info -> 'medical' -> 'cap', 'left', greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)),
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
    cross join lateral (select public.wcp_quota_info(co) as info) q
    where co.status in ('open', 'closed', 'running')
  ) x;
$$;

create or replace function public.admin_pool_pause(p_course text, p_pool text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb; v_after jsonb;
begin
  perform public.admin_require();
  if p_pool not in ('doctor', 'medical') then raise exception '名額池只能是醫師或醫事'; end if;
  select audience_rule into v_before from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if not public.wcp_quota_on(v_before) then raise exception '這門課沒有分醫師／醫事名額'; end if;
  v_after := coalesce(v_before, '{}'::jsonb) || jsonb_build_object('paused', coalesce((
    select jsonb_agg(x) from (select distinct x from jsonb_array_elements_text(coalesce(v_before -> 'paused', '[]'::jsonb)) x
                                where x <> p_pool union select p_pool where p_on) z), '[]'::jsonb));
  update public.courses set audience_rule = v_after, updated_at = now() where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', 'admin'), case when p_on then 'course.pool_pause' else 'course.pool_resume' end, 'courses', p_course,
          jsonb_build_object('paused', v_before -> 'paused'), jsonb_build_object('paused', v_after -> 'paused'));
  return jsonb_build_object('ok', true, 'paused', v_after -> 'paused');
end $$;
revoke all on function public.admin_pool_pause(text, text, boolean) from public, anon;
grant execute on function public.admin_pool_pause(text, text, boolean) to authenticated;
