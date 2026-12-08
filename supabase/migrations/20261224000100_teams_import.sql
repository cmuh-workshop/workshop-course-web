/* Teams 出席報表匯入（與舊系統 AttendanceImport 相同規則）
   - 報表在網頁端解析成 [{email, name, join_at, leave_at}]（台北時間 YYYY-MM-DD HH:mm）
   - 依報名信箱（或個人信箱）對正取學員；同一人多次進出取最早加入、最晚離開
   - 已有現場簽到（非 teams）的不覆寫；在場分鐘與 80% 規則同現場簽到 */
create function public.admin_lg_import_teams(p_session text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; x record; r public.registrations%rowtype; a public.attendance%rowtype;
  v_matched int := 0; v_skipped int := 0; v_un jsonb := '[]'::jsonb; v_min int;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception '報表格式不正確'; end if;
  for x in
    select lower(trim(e ->> 'email')) as email, max(e ->> 'name') as name,
           min(public.wcp_from_tp(e ->> 'join_at')) as join_at, max(public.wcp_from_tp(e ->> 'leave_at')) as leave_at
      from jsonb_array_elements(p_rows) e
     where trim(coalesce(e ->> 'email', '')) <> '' and coalesce(e ->> 'join_at', '') <> '' and coalesce(e ->> 'leave_at', '') <> ''
     group by 1 order by min(public.wcp_from_tp(e ->> 'join_at'))
  loop
    select * into r from public.registrations
     where course_id = s.course_id and status = 'registered' and (lower(email) = x.email or lower(coalesce(alt_email, '')) = x.email)
       and public.wcp_in_unit(reg_id, s.session_id)
     order by (lower(email) = x.email) desc limit 1;
    if r.reg_id is null then v_un := v_un || jsonb_build_object('email', x.email, 'name', coalesce(x.name, '')); continue; end if;
    select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id;
    if a.att_id is not null and a.check_in_at is not null and a.source <> 'teams' then v_skipped := v_skipped + 1; r := null; a := null; continue; end if;
    v_min := public.wcp_minutes(s, x.join_at, x.leave_at);
    insert into public.attendance (att_id, course_id, session_id, reg_id, check_in_at, check_in_by, check_out_at, check_out_by, check_out_note, minutes_present, qualified, source)
    values (s.session_id || '|' || r.reg_id, s.course_id, s.session_id, r.reg_id, x.join_at, 'teams', x.leave_at, 'teams', '', v_min, public.wcp_qualified(s, v_min), 'teams')
    on conflict (att_id) do update set check_in_at = excluded.check_in_at, check_in_by = 'teams', check_out_at = excluded.check_out_at, check_out_by = 'teams',
      check_out_note = '', minutes_present = excluded.minutes_present, qualified = excluded.qualified, source = 'teams', updated_at = now();
    v_matched := v_matched + 1; r := null; a := null;
  end loop;
  return jsonb_build_object('matched', v_matched, 'skipped', v_skipped, 'unmatched', v_un);
end $$;
revoke all on function public.admin_lg_import_teams(text, jsonb) from public, anon;
grant execute on function public.admin_lg_import_teams(text, jsonb) to authenticated;
