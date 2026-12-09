/* 查詢學員紀錄 v2：名冊資料、登入驗證狀態、每門課的出席／問卷／時數（沿用學員專區 wcp_mine 的算法） */
create function public.admin_lg_learner2(p_emp text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp); s public.staff%rowtype; p public.learner_pins%rowtype; t public.login_attempts%rowtype; t2 public.login_attempts%rowtype; v_name text; v_unit text;
begin
  perform public.admin_require();
  if v_emp = '' then raise exception '資料有誤：請輸入員工代號'; end if;
  select * into s from public.staff where emp_id = v_emp;
  select * into p from public.learner_pins where emp_id = v_emp;
  select * into t from public.login_attempts where key = 'pin:' || v_emp;
  select * into t2 from public.login_attempts where key = v_emp;
  v_name := s.name; v_unit := s.unit;
  if v_name is null then select name, unit into v_name, v_unit from public.registrations where emp_id = v_emp order by created_at desc limit 1; end if;
  if v_name is null then raise exception '找不到這位學員：全院名冊與報名紀錄都沒有員工代號 %', v_emp; end if;
  return jsonb_build_object(
    'emp_id', v_emp, 'name', v_name, 'unit', coalesce(v_unit, ''), 'title', coalesce(s.title, ''), 'job', public.wcp_staff_job(s.job, s.title),
    'license', coalesce(s.license, ''), 'in_roster', s.emp_id is not null, 'active', coalesce(s.active, false),
    'pin', jsonb_build_object('roster', p.roster_hash is not null, 'temp', p.temp_hash is not null, 'temp_at', public.wcp_tp(p.temp_set_at),
      'locked', (t.locked_until is not null and t.locked_until > now()) or (t2.locked_until is not null and t2.locked_until > now()),
      'fails', coalesce(t.fails, 0) + coalesce(t2.fails, 0), 'on', public.wcp_pin_on()),
    'regs', public.wcp_mine(v_emp));
end $$;

-- 解除登入鎖定（後四碼與姓名不符兩種都解除）
create function public.admin_lg_pin_unlock(p_emp text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp);
begin
  perform public.admin_require();
  delete from public.login_attempts where key in (v_emp, 'pin:' || v_emp);
  insert into public.audit_log (actor, action, table_name, record_id) values (coalesce(auth.jwt() ->> 'email', ''), 'pin.unlock', 'login_attempts', v_emp);
  return jsonb_build_object('emp_id', v_emp, 'unlocked', true);
end $$;

revoke all on function public.admin_lg_learner2(text), public.admin_lg_pin_unlock(text) from public, anon;
grant execute on function public.admin_lg_learner2(text), public.admin_lg_pin_unlock(text) to authenticated;
