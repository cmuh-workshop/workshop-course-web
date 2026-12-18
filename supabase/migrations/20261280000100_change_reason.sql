-- 延期原因可以修改：之後寄出的延期通知與學員確認頁都用新原因；舊原因記在 audit_log
create or replace function public.admin_change_reason(p_change bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x public.session_changes%rowtype; v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  if coalesce(trim(p_reason), '') = '' then raise exception '請填寫延期原因'; end if;
  select * into x from public.session_changes where change_id = p_change for update;
  if not found then raise exception '找不到這筆異動'; end if;
  update public.session_changes set reason = left(trim(p_reason), 200) where change_id = p_change;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'change.reason', 'session_changes', p_change::text, jsonb_build_object('reason', x.reason), jsonb_build_object('reason', left(trim(p_reason), 200)));
  return jsonb_build_object('ok', true, 'reason', left(trim(p_reason), 200));
end $$;
revoke all on function public.admin_change_reason(bigint, text) from public, anon;
grant execute on function public.admin_change_reason(bigint, text) to authenticated;
