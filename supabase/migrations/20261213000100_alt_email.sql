-- 舊系統版面移植：「我的學習專區」可自行修改個人信箱（院內信箱以全院名冊為準，不在此修改）
create function public.wcp_set_alt_email(p_emp text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_e text := lower(trim(coalesce(p_email, '')));
  v_n integer;
begin
  if v_e <> '' and v_e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '信箱格式不正確');
  end if;
  update public.registrations set alt_email = v_e
   where emp_id = public.wcp_norm_emp(p_emp) and status <> 'cancelled';
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'alt_email', v_e, 'updated', v_n);
end $$;
revoke all on function public.wcp_set_alt_email(text, text) from public, anon, authenticated;
