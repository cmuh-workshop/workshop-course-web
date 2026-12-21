/* 12/21 現場流程：識別證 QR
   - 學員識別證 QR → 自己的分組與動線頁（報到狀態、議程、診間、角色、課後問卷）
   - 承辦人手機已登入總控台時，掃學員識別證可直接幫他完成報到（報到處用） */
create or replace function public.wcp_osce_card(r public.registrations) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'course_id', c.course_id, 'title', c.title, 'name', r.name, 'g', r.osce_group, 'p', r.osce_pos, 'key', r.view_key,
    'locked', coalesce(c.osce ->> 'locked', '') = 'true',
    'date', (select s.date::text from public.sessions s where s.course_id = c.course_id order by s.seq limit 1),
    'venue', coalesce(c.venue, ''),
    'session_id', (select s.session_id from public.sessions s where s.course_id = c.course_id order by s.seq limit 1),
    'start_time', (select to_char(s.start_time, 'HH24:MI') from public.sessions s where s.course_id = c.course_id order by s.seq limit 1),
    'end_time', (select to_char(s.end_time, 'HH24:MI') from public.sessions s where s.course_id = c.course_id order by s.seq limit 1),
    'check_in_at', (select public.wcp_tp(a.check_in_at) from public.attendance a where a.reg_id = r.reg_id and a.check_in_at is not null order by a.check_in_at limit 1),
    'stations', c.osce -> 'stations', 'slots', c.osce -> 'slots', 'rounds', coalesce((c.osce ->> 'rounds')::int, 2),
    'group', (select x from jsonb_array_elements(c.osce -> 'groups') x where (x ->> 'g')::int = r.osce_group),
    'rooms', (select jsonb_object_agg(k, jsonb_build_object('station', v ->> 'station', 'fac', v ->> 'fac')) from jsonb_each(c.osce -> 'rooms') e(k, v)),
    'mentors', c.osce -> 'mentors',
    'agenda', coalesce(c.osce -> 'agenda' -> 'learner', '[]'::jsonb),
    'members', case when coalesce(c.osce ->> 'locked', '') = 'true' and r.osce_group is not null then
      (select jsonb_agg(jsonb_build_object('name', m.name, 'p', m.osce_pos, 'me', m.reg_id = r.reg_id) order by m.osce_pos)
         from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = r.osce_group) end)
  from public.courses c where c.course_id = r.course_id and coalesce(c.osce ->> 'on', '') = 'true' $$;

create or replace function public.admin_osce_checkin(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; s public.sessions%rowtype; v jsonb;
begin
  perform public.admin_require();
  if p_key !~ '^[0-9a-f-]{36}$' then raise exception '連結不完整'; end if;
  select * into r from public.registrations where view_key = p_key::uuid;
  if not found then raise exception '找不到這位學員'; end if;
  if r.status <> 'registered' then raise exception '這位學員目前不是正取（%）', r.status; end if;
  select * into s from public.sessions where course_id = r.course_id order by seq limit 1;
  v := public.wcp_write_checkin(s, r, lower(coalesce(auth.jwt() ->> 'email', '')), 'manual', null);
  return jsonb_build_object('ok', true, 'name', r.name) || v;
end $$;
revoke all on function public.admin_osce_checkin(text) from public, anon;
grant execute on function public.admin_osce_checkin(text) to authenticated;
