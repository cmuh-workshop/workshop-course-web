-- 12/17 學員端補強
-- 1. 國定假日清單（app_settings.holidays）：工作坊型「前一個工作日 17:00」跳過週末與假日；承辦人可在課程設定修改
-- 2. 有人候補時手動新增：一定要填理由（跳過候補名單），理由記在學員紀錄
-- 3. 學員自行取消可選填原因（記為「學員自行取消：原因」）；學員紀錄不重複顯示

insert into public.app_settings (key, value) values ('holidays',
  '["2026-12-25","2027-01-01","2027-02-04","2027-02-05","2027-02-08","2027-02-09","2027-02-10","2027-03-01","2027-04-05","2027-04-06","2027-04-30","2027-06-09","2027-09-15","2027-09-28","2027-10-11","2027-10-25","2027-12-24","2027-12-31"]'::jsonb)
on conflict (key) do nothing;

create or replace function public.wcp_cancel_deadline(p_course text) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare v_d date; v_mode text; v_hol jsonb := coalesce((select value from public.app_settings where key = 'holidays'), '[]'::jsonb);
begin
  select public.wcp_cancel_mode(audience_rule) into v_mode from public.courses where course_id = p_course;
  if v_mode is null then return null; end if;
  if v_mode = 'general' then return public.wcp_first_start(p_course); end if;
  select min(date) into v_d from public.sessions where course_id = p_course and date is not null;
  if v_d is null then return null; end if;
  v_d := v_d - 1;
  while extract(isodow from v_d) in (6, 7) or v_hol ? to_char(v_d, 'YYYY-MM-DD') loop v_d := v_d - 1; end loop;
  return (v_d + time '17:00') at time zone 'Asia/Taipei';
end $$;

create or replace function public.admin_holidays_get() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select value from public.app_settings where key = 'holidays'), '[]'::jsonb);
end $$;

create or replace function public.admin_holidays_set(p_days jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; bad text;
begin
  perform public.admin_require();
  if jsonb_typeof(p_days) <> 'array' then raise exception '格式不正確'; end if;
  select string_agg(x, '、') into bad from jsonb_array_elements_text(p_days) x where x !~ '^\d{4}-\d{2}-\d{2}$' or to_date(x, 'YYYY-MM-DD')::text <> x;
  if bad is not null then raise exception '這些日期格式不對（請用 2027-01-01）：%', bad; end if;
  select coalesce(jsonb_agg(distinct x order by x), '[]'::jsonb) into v from jsonb_array_elements_text(p_days) x;
  insert into public.app_settings (key, value) values ('holidays', v) on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true, 'count', jsonb_array_length(v));
end $$;

-- 這位學員（依職類）所在名額池目前有幾位候補；不分流的課看整門課
create or replace function public.admin_waitlist_check(p_course text, p_job text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_pool text := ''; v_n integer;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then return jsonb_build_object('count', 0); end if;
  if public.wcp_quota_on(c.audience_rule) then
    v_pool := public.wcp_pool(public.wcp_job_of(coalesce(p_job, '')));
    select count(*) into v_n from public.registrations r where r.course_id = p_course and r.status = 'waitlisted'
      and (v_pool = '' or public.wcp_pool(r.job_category) = v_pool);
  else
    select count(*) into v_n from public.registrations r where r.course_id = p_course and r.status = 'waitlisted';
  end if;
  return jsonb_build_object('count', v_n, 'pool_label', case v_pool when 'doctor' then '醫師' when 'medical' then '醫事' else '' end);
end $$;

create or replace function public.admin_lg_reg_add(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp  text := public.wcp_norm_emp(p ->> 'emp_id');
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_mail text := lower(trim(coalesce(p ->> 'email', '')));
  v_reg  text; v_errs text[] := '{}'; v_dup public.registrations%rowtype; c public.courses%rowtype; v_n integer;
  v_wait integer; v_why text := left(trim(coalesce(p ->> 'reason', '')), 200);
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  if v_emp = '' then v_errs := v_errs || '請填員工代號'::text; end if;
  if v_name = '' then v_errs := v_errs || '請填姓名'::text; end if;
  if v_mail <> '' and v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '請填正確的院內信箱'::text; end if;
  if cardinality(v_errs) > 0 then raise exception '報名資料有誤：%', array_to_string(v_errs, '；'); end if;
  select * into v_dup from public.registrations where course_id = p_course and emp_id = v_emp and status <> 'cancelled';
  if found then raise exception '這位學員已報名此課程，目前狀態：%',
    case v_dup.status when 'registered' then '正取' when 'waitlisted' then '候補第 ' || v_dup.waitlist_no || ' 位' else '待審核' end; end if;
  perform 1 from public.courses where course_id = p_course for update;
  -- 有人候補時手動新增＝跳過候補名單：一定要填理由，理由記在學員紀錄
  v_wait := (public.admin_waitlist_check(p_course, p ->> 'job_category') ->> 'count')::int;
  if v_wait > 0 and v_why = '' then
    raise exception 'WAITLIST_REASON:目前有 % 位學員在候補，手動新增會跳過他們，請填寫理由', v_wait;
  end if;
  v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  if coalesce(p ->> 'mail', 'reg_ok') = 'none' then perform set_config('wcp.no_mail', '1', true); end if;
  insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, status, source)
  values (v_reg, p_course, v_emp, v_name, trim(coalesce(p ->> 'unit', '')), public.wcp_job_of(p ->> 'job_category'), v_mail, 'registered', 'manual');
  perform set_config('wcp.no_mail', '', true);
  insert into public.registration_sessions (reg_id, session_id) select v_reg, session_id from public.sessions where course_id = p_course;
  if v_wait > 0 then
    insert into public.reg_events (course_id, reg_id, kind, actor, data, seen_at)
    values (p_course, v_reg, 'manual_skip_wait', coalesce(auth.jwt() ->> 'email', ''), jsonb_build_object('reason', v_why, 'waitlisted', v_wait), now());
  end if;
  select count(*) into v_n from public.registrations where course_id = p_course and status in ('registered', 'pending');
  return jsonb_build_object('reg_id', v_reg, 'status', 'registered', 'waitlist_no', '', 'mailed', coalesce(p ->> 'mail', 'reg_ok') <> 'none' and v_mail <> '',
    'over', c.capacity is not null and c.capacity > 0 and v_n > c.capacity, 'registered', v_n, 'capacity', c.capacity);
end $$;

create or replace function public.admin_reg_history(p_reg text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; v_items jsonb;
begin
  perform public.admin_require();
  select * into r from public.registrations where reg_id = p_reg;
  if not found then raise exception '找不到這筆報名'; end if;
  select coalesce(jsonb_agg(t order by t ->> 'ts'), '[]'::jsonb) into v_items from (
    select jsonb_build_object('ts', r.created_at, 'at', public.wcp_tp(r.created_at), 'type', 'reg',
             'text', case r.source when 'online' then '線上報名' when 'manual' then '承辦人手動新增' else '匯入（' || r.source || '）' end) t
    union all
    select jsonb_build_object('ts', e.created_at, 'at', public.wcp_tp(e.created_at), 'type', 'event',
             'text', case e.kind when 'self_cancel' then '學員自行取消' || coalesce('：' || nullif(regexp_replace(coalesce(e.data ->> 'reason', ''), '^學員自行取消：?', ''), ''), '')
                                 when 'manual_skip_wait' then '承辦人手動新增（當時有 ' || coalesce(e.data ->> 'waitlisted', '?') || ' 位候補）：' || coalesce(e.data ->> 'reason', '')
                                 when 'pre_no_cancel' then '回無法出席，報名已取消'
                                 when 'pre_no' then '回無法出席（未自動取消）'
                                 when 'promoted' then '候補轉正'
                                 when 'admin_cancel' then '承辦人取消' || case when e.undone_at is not null then '（已復原）' else '' end
                                 else e.kind end)
      from public.reg_events e where e.reg_id = p_reg
    union all
    select jsonb_build_object('ts', a.at, 'at', public.wcp_tp(a.at), 'type', 'audit',
             'text', case a.action when 'registration.undo_cancel' then '復原取消'
                                   when 'registration.update' then '承辦人修改報名資料'
                                   when 'registration.approve' then '承辦人審核通過'
                                   when 'insert' then '建立報名紀錄' when 'update' then '報名資料變更' when 'delete' then '刪除報名紀錄'
                                   else a.action end, 'by', a.actor)
      from public.audit_log a where a.record_id = p_reg and a.action not in ('registration.cancel')
    union all
    select jsonb_build_object('ts', coalesce(m.sent_at, m.created_at), 'at', public.wcp_tp(coalesce(m.sent_at, m.created_at)), 'type', 'mail',
             'text', public.wcp_mail_kind_label(m.kind) ||
               case m.status when 'sent' then '' when 'failed' then '（寄送失敗）' when 'skipped' then '（未寄出）' when 'held' then '（暫停中）' else '（排隊中）' end)
      from public.mail_queue m where m.reg_id = p_reg
    union all
    select jsonb_build_object('ts', p.submitted_at, 'at', public.wcp_tp(p.submitted_at), 'type', 'pre',
             'text', '出席確認：' || case when p.will_attend then '會出席' else '無法出席' end)
      from public.pre_confirms p where p.reg_id = p_reg and p.submitted_at is not null
    union all
    select jsonb_build_object('ts', coalesce(a.check_in_at, a.check_out_at), 'at', public.wcp_tp(coalesce(a.check_in_at, a.check_out_at)), 'type', 'att',
             'text', to_char(s.date, 'MM/DD') || ' 簽到' || coalesce(' ' || to_char(a.check_in_at at time zone 'Asia/Taipei', 'HH24:MI'), '') ||
               coalesce('、簽退 ' || to_char(a.check_out_at at time zone 'Asia/Taipei', 'HH24:MI'), '') || case when a.qualified then '（出席達標）' else '' end)
      from public.attendance a join public.sessions s on s.session_id = a.session_id
     where a.reg_id = p_reg and coalesce(a.check_in_at, a.check_out_at) is not null
  ) q;
  return jsonb_build_object('reg_id', r.reg_id, 'name', r.name, 'emp_id', r.emp_id, 'unit', r.unit, 'job', r.job_category,
    'email', r.email, 'alt_email', r.alt_email, 'phone', '', 'status', r.status, 'waitlist_no', r.waitlist_no,
    'cancel_reason', r.cancel_reason, 'items', v_items);
end $$;

revoke all on function public.admin_holidays_get(), public.admin_holidays_set(jsonb), public.admin_waitlist_check(text, text) from public, anon;
grant execute on function public.admin_holidays_get(), public.admin_holidays_set(jsonb), public.admin_waitlist_check(text, text) to authenticated;
