/* 12/22 Facilitator 小組討論用的「全組彙整」：每輪回傳記錄表文字與專家建議的督導層級（不經過任何外部服務） */
create or replace function public.wcp_osce_fac_forms(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_course text; v_room text; c public.courses%rowtype;
begin
  select * into v_course, v_room from public.wcp_osce_room_of(p_key);
  if v_course is null then return jsonb_build_object('ok', false); end if;
  select * into c from public.courses where course_id = v_course;
  return jsonb_build_object('ok', true, 'station', c.osce -> 'rooms' -> v_room ->> 'station',
    'expert', jsonb_build_object('A', c.osce -> 'forms' -> (c.osce -> 'rooms' -> v_room ->> 'station') -> 'keys' -> 'A' -> 'nar' -> 5 ->> 't', 'B', c.osce -> 'forms' -> (c.osce -> 'rooms' -> v_room ->> 'station') -> 'keys' -> 'B' -> 'nar' -> 5 ->> 't'),
    'rounds', (
    select coalesce(jsonb_agg(jsonb_build_object('slot', sr.s, 'round', sr.r,
      'released', exists (select 1 from public.osce_release x where x.course_id = v_course and x.room = v_room and x.slot = sr.s and x.round = sr.r),
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'role', public.wcp_osce_role(m.osce_pos, sr.s, sr.r), 'status', coalesce(f.status, ''),
                  'lvl5', f.data ->> 'lvl5', 'd', case when f.status is null then null else f.data - 'lvl5' end) order by m.osce_pos), '[]'::jsonb)
                from public.registrations m left join public.osce_forms f on f.reg_id = m.reg_id and f.course_id = v_course and f.slot = sr.s and f.round = sr.r
               where m.course_id = v_course and m.status = 'registered'
                 and m.osce_group = (select (x ->> 'g')::int from jsonb_array_elements(c.osce -> 'groups') x where x -> 'rooms' ->> sr.s = v_room)),
      'note', (select f.data ->> 'note' from public.osce_forms f where f.course_id = v_course and f.kind = 'fac' and f.room = v_room and f.slot = sr.s and f.round = sr.r))
      order by sr.s, sr.r), '[]'::jsonb)
    from (select s, r from generate_series(0, 1) s, generate_series(0, 1) r) sr));
end $$;

