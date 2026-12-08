/* 講師資訊：在講師準備裡直接設定講師教哪些單元（空陣列＝從本課程移除） */
create function public.admin_lg_lec_units(p_course text, p_lid text, p_sessions text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  if not exists (select 1 from public.lecturers where lecturer_id = p_lid) then raise exception '找不到講師'; end if;
  if exists (select 1 from unnest(coalesce(p_sessions, '{}')) s where not exists (select 1 from public.sessions x where x.session_id = s and x.course_id = p_course)) then
    raise exception '單元不屬於這門課';
  end if;
  update public.sessions set lecturer_ids = coalesce((select jsonb_agg(e) from jsonb_array_elements_text(lecturer_ids) e where e <> p_lid), '[]'::jsonb)
   where course_id = p_course and lecturer_ids ? p_lid and not (session_id = any(coalesce(p_sessions, '{}')));
  update public.sessions set lecturer_ids = lecturer_ids || to_jsonb(p_lid)
   where course_id = p_course and session_id = any(coalesce(p_sessions, '{}')) and not lecturer_ids ? p_lid;
  perform public.wcp_sync_course_lecturers(p_course);
  select count(*) into v_n from public.sessions where course_id = p_course and lecturer_ids ? p_lid;
  return jsonb_build_object('lecturer_id', p_lid, 'units', v_n);
end $$;
revoke all on function public.admin_lg_lec_units(text, text, text[]) from public, anon;
grant execute on function public.admin_lg_lec_units(text, text, text[]) to authenticated;
