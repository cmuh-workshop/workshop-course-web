/* 簽到後顯示 OSCE 組別（12/23）：簽到成功回傳 OSCE 組別（分組確定後才有），簽到畫面不再用一般課程分組欄位 */
create or replace function public.wcp_osce_by_checkin(p_session text, p_tok text, p_emp text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; g jsonb; r public.registrations%rowtype; s public.sessions%rowtype;
begin
  select * into s from public.sessions where session_id = p_session;
  if not found then return jsonb_build_object('ok', false); end if;
  if coalesce((select osce ->> 'on' from public.courses where course_id = s.course_id), '') <> 'true' then return jsonb_build_object('ok', false, 'code', 'NO_OSCE'); end if;
  v := public.wcp_ck_pre(p_session, 'in', p_tok, p_emp, p_name, false);
  if not (v ->> 'ok')::boolean then return jsonb_build_object('ok', false); end if;
  g := public.wcp_pin_gate(v ->> 'emp', p_pin);
  if g is not null then return jsonb_build_object('ok', false); end if;
  select * into r from public.registrations where course_id = s.course_id and emp_id = v ->> 'emp' and status = 'registered';
  if not found or not exists (select 1 from public.attendance a where a.reg_id = r.reg_id and a.session_id = p_session and a.check_in_at is not null) then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true, 'key', r.view_key,
    'g', case when coalesce((select osce ->> 'locked' from public.courses where course_id = s.course_id), '') = 'true' then r.osce_group end);
end $$;
