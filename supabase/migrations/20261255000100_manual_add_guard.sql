/* 防呆③：手動新增報名
   - admin_staff_lookup：輸入員工代號後，從全院名冊帶出姓名、信箱、單位、職類，並回報這門課目前的名額狀況
   - admin_lg_reg_add：可選擇不寄報名成功信（p.mail = 'none'）；回報新增後是否超過名額（仍照舊一律正取） */

create or replace function public.admin_staff_lookup(p_emp text, p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp); s public.staff%rowtype; c public.courses%rowtype; v_job text := ''; v_pool text := '';
  v_reg integer; v_dup public.registrations%rowtype; v_cap integer; v_taken integer;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  select * into s from public.staff where emp_id = v_emp and active;
  if found then v_job := public.wcp_staff_job(s.job, s.title); end if;
  select * into v_dup from public.registrations where course_id = p_course and emp_id = v_emp and status <> 'cancelled';
  select count(*) into v_reg from public.registrations where course_id = p_course and status in ('registered', 'pending');
  if public.wcp_quota_on(c.audience_rule) and v_job <> '' then
    v_pool := public.wcp_pool(v_job);
    if v_pool <> '' then v_cap := (c.audience_rule -> 'quota' ->> v_pool)::int; v_taken := public.wcp_pool_taken(p_course, v_pool); end if;
  end if;
  return jsonb_build_object('emp_id', v_emp, 'found', s.emp_id is not null,
    'name', coalesce(s.name, ''), 'email', coalesce(s.email, ''), 'unit', coalesce(s.unit, ''), 'title', coalesce(s.title, ''), 'job_category', v_job,
    'already', case when v_dup.reg_id is null then '' else v_dup.status end,
    'capacity', c.capacity, 'registered', v_reg,
    'pool', v_pool, 'pool_label', case v_pool when 'doctor' then '醫師' when 'medical' then '醫事' else '' end, 'pool_cap', v_cap, 'pool_taken', v_taken);
end $$;
revoke all on function public.admin_staff_lookup(text, text) from public, anon;
grant execute on function public.admin_staff_lookup(text, text) to authenticated;

create or replace function public.admin_lg_reg_add(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp  text := public.wcp_norm_emp(p ->> 'emp_id');
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_mail text := lower(trim(coalesce(p ->> 'email', '')));
  v_reg  text; v_errs text[] := '{}'; v_dup public.registrations%rowtype; c public.courses%rowtype; v_n integer;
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
    case v_dup.status when 'registered' then '已報名' when 'waitlisted' then '候補第 ' || v_dup.waitlist_no || ' 位' else '待審核' end; end if;
  perform 1 from public.courses where course_id = p_course for update;
  v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  if coalesce(p ->> 'mail', 'reg_ok') = 'none' then perform set_config('wcp.no_mail', '1', true); end if;
  insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, status, source)
  values (v_reg, p_course, v_emp, v_name, trim(coalesce(p ->> 'unit', '')), public.wcp_job_of(p ->> 'job_category'), v_mail, 'registered', 'manual');
  perform set_config('wcp.no_mail', '', true);
  insert into public.registration_sessions (reg_id, session_id) select v_reg, session_id from public.sessions where course_id = p_course;
  select count(*) into v_n from public.registrations where course_id = p_course and status in ('registered', 'pending');
  return jsonb_build_object('reg_id', v_reg, 'status', 'registered', 'waitlist_no', '', 'mailed', coalesce(p ->> 'mail', 'reg_ok') <> 'none' and v_mail <> '',
    'over', c.capacity is not null and c.capacity > 0 and v_n > c.capacity, 'registered', v_n, 'capacity', c.capacity);
end $$;
