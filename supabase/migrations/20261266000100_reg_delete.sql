/* 12/14 刪除不必要的報名紀錄：只限「已取消」；有簽到或問卷紀錄的不刪（時數證明要用）。
   刪除會留在稽核紀錄（registrations_audit），寄信紀錄保留但不再連到這筆報名。 */
create or replace function public.admin_delete_regs(p_regs text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ok text[]; v_keep int; v_not int;
begin
  perform public.admin_require();
  if cardinality(coalesce(p_regs, '{}')) = 0 then raise exception '沒有選到要刪除的紀錄'; end if;
  if cardinality(p_regs) > 200 then raise exception '一次最多刪 200 筆'; end if;
  select count(*) into v_not from public.registrations g where g.reg_id = any (p_regs) and g.status <> 'cancelled';
  select coalesce(array_agg(g.reg_id), '{}') into v_ok from public.registrations g
   where g.reg_id = any (p_regs) and g.status = 'cancelled'
     and not exists (select 1 from public.attendance a where a.reg_id = g.reg_id)
     and not exists (select 1 from public.survey_responses s where s.reg_id = g.reg_id);
  select count(*) into v_keep from public.registrations g where g.reg_id = any (p_regs) and g.status = 'cancelled' and not (g.reg_id = any (v_ok));
  delete from public.reg_events e where e.reg_id = any (v_ok);
  delete from public.registrations g where g.reg_id = any (v_ok);
  return jsonb_build_object('deleted', cardinality(v_ok), 'kept_records', v_keep, 'not_cancelled', v_not);
end $$;
revoke all on function public.admin_delete_regs(text[]) from public, anon;
grant execute on function public.admin_delete_regs(text[]) to authenticated;
