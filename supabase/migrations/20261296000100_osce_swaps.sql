/* 12/22 現場缺席調整（系統建議、人工確認）＋識別證補印紀錄
   - osce_swaps：某組某時段某輪，缺席的 a 號與代替的 b 號角色互換（只影響那一輪）
   - 學員記錄表、Facilitator 進度與彙整都改用調整後的角色
   - courses.osce.badges：最近一次列印識別證時每個人的「組:號」，用來找出需要補印的人 */
create table if not exists public.osce_swaps (
  course_id text not null references public.courses(course_id) on delete cascade,
  g smallint not null, slot smallint not null check (slot between 0 and 1), round smallint not null check (round between 0 and 1),
  a smallint not null check (a between 1 and 4), b smallint not null check (b between 1 and 4), by_who text not null default '', at timestamptz not null default now(),
  primary key (course_id, g, slot, round), check (a <> b)
);
alter table public.osce_swaps enable row level security;
revoke all on public.osce_swaps from public, anon, authenticated;

create or replace function public.wcp_osce_rolex(p_course text, p_g int, p int, slot int, rnd int) returns text
language sql stable security definer set search_path = '' as $$
  select public.wcp_osce_role(coalesce((select case when p = s.a then s.b when p = s.b then s.a end
    from public.osce_swaps s where s.course_id = p_course and s.g = p_g and s.slot = wcp_osce_rolex.slot and s.round = rnd), p), slot, rnd) $$;
revoke all on function public.wcp_osce_rolex(text, int, int, int, int) from public, anon, authenticated;

create or replace function public.wcp_osce_form_get(p_key text, p_slot int, p_round int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; g jsonb; v_room text; v_station text; v_role text; v_rel boolean; f public.osce_forms%rowtype; v_video text;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'message', '連結不完整'); end if;
  select * into r from public.registrations where view_key = p_key::uuid and status = 'registered';
  if not found then return jsonb_build_object('ok', false, 'message', '找不到您的報名，請洽承辦人'); end if;
  select * into c from public.courses where course_id = r.course_id;
  if coalesce(c.osce ->> 'locked', '') <> 'true' or r.osce_group is null then return jsonb_build_object('ok', false, 'message', '分組尚未公布'); end if;
  if p_slot not in (0, 1) or p_round not in (0, 1) then return jsonb_build_object('ok', false, 'message', '時段不對'); end if;
  select x into g from jsonb_array_elements(c.osce -> 'groups') x where (x ->> 'g')::int = r.osce_group;
  v_room := g -> 'rooms' ->> p_slot;
  v_station := c.osce -> 'rooms' -> v_room ->> 'station';
  v_role := public.wcp_osce_rolex(c.course_id, r.osce_group, r.osce_pos, p_slot, p_round);
  v_video := case when p_round = 0 then 'A' else 'B' end;
  v_rel := exists (select 1 from public.osce_release x where x.course_id = c.course_id and x.room = v_room and x.slot = p_slot and x.round = p_round);
  select * into f from public.osce_forms where course_id = c.course_id and reg_id = r.reg_id and slot = p_slot and round = p_round;
  return jsonb_build_object('ok', true, 'course_id', c.course_id, 'title', c.title, 'name', r.name, 'g', r.osce_group,
    'slot', p_slot, 'round', p_round, 'room', v_room, 'station', v_station, 'station_name', c.osce -> 'stations' ->> v_station,
    'role', v_role, 'kind', case when v_role = 'SR' then 'sr' else 'obs' end, 'video', v_video,
    'slots', c.osce -> 'slots', 'fac', c.osce -> 'rooms' -> v_room ->> 'fac',
    'sr_name', (select m.name from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = r.osce_group and public.wcp_osce_rolex(c.course_id, m.osce_group, m.osce_pos, p_slot, p_round) = 'SR' limit 1),
    'pd', c.osce -> 'forms' -> v_station -> 'items',
    'tips', c.osce -> 'forms' -> 'tips',
    'released', v_rel,
    'key', case when v_rel then c.osce -> 'forms' -> v_station -> 'keys' -> v_video end,
    'data', coalesce(f.data, '{}'::jsonb), 'status', coalesce(f.status, 'draft'),
    'saved_at', public.wcp_tp(f.updated_at), 'submitted_at', public.wcp_tp(f.submitted_at));
end $$;

create or replace function public.wcp_osce_form_save(p_key text, p_slot int, p_round int, p_data jsonb, p_submit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; g jsonb; v_room text; v_role text; v_kind text; f public.osce_forms%rowtype;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'message', '連結不完整'); end if;
  select * into r from public.registrations where view_key = p_key::uuid and status = 'registered';
  if not found then return jsonb_build_object('ok', false, 'message', '找不到您的報名'); end if;
  select * into c from public.courses where course_id = r.course_id;
  if coalesce(c.osce ->> 'locked', '') <> 'true' or r.osce_group is null or p_slot not in (0, 1) or p_round not in (0, 1) then return jsonb_build_object('ok', false, 'message', '分組尚未公布'); end if;
  if jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 20000 then return jsonb_build_object('ok', false, 'message', '內容太長'); end if;
  select x into g from jsonb_array_elements(c.osce -> 'groups') x where (x ->> 'g')::int = r.osce_group;
  v_room := g -> 'rooms' ->> p_slot;
  v_role := public.wcp_osce_rolex(c.course_id, r.osce_group, r.osce_pos, p_slot, p_round);
  v_kind := case when v_role = 'SR' then 'sr' else 'obs' end;
  select * into f from public.osce_forms where course_id = c.course_id and reg_id = r.reg_id and slot = p_slot and round = p_round for update;
  if v_kind = 'obs' and exists (select 1 from public.osce_release x where x.course_id = c.course_id and x.room = v_room and x.slot = p_slot and x.round = p_round)
     and f.status = 'submitted' then
    return jsonb_build_object('ok', false, 'code', 'LOCKED', 'message', 'Answer Key 已公布，記錄表已鎖定');
  end if;
  insert into public.osce_forms (course_id, reg_id, room, slot, round, kind, role, data, status, submitted_at)
  values (c.course_id, r.reg_id, v_room, p_slot, p_round, v_kind, v_role, p_data, case when p_submit then 'submitted' else 'draft' end, case when p_submit then now() end)
  on conflict (course_id, reg_id, slot, round) where reg_id is not null do update
    set data = excluded.data, room = excluded.room, kind = excluded.kind, role = excluded.role, updated_at = now(),
        status = case when p_submit then 'submitted' else public.osce_forms.status end,
        submitted_at = case when p_submit then now() else public.osce_forms.submitted_at end
  returning * into f;
  return jsonb_build_object('ok', true, 'status', f.status, 'saved_at', public.wcp_tp(f.updated_at), 'submitted_at', public.wcp_tp(f.submitted_at));
end $$;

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
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'role', public.wcp_osce_rolex(v_course, m.osce_group, m.osce_pos, sr.s, sr.r), 'status', coalesce(f.status, ''),
                  'lvl5', f.data ->> 'lvl5', 'd', case when f.status is null then null else f.data - 'lvl5' end) order by m.osce_pos), '[]'::jsonb)
                from public.registrations m left join public.osce_forms f on f.reg_id = m.reg_id and f.course_id = v_course and f.slot = sr.s and f.round = sr.r
               where m.course_id = v_course and m.status = 'registered'
                 and m.osce_group = (select (x ->> 'g')::int from jsonb_array_elements(c.osce -> 'groups') x where x -> 'rooms' ->> sr.s = v_room)),
      'note', (select f.data ->> 'note' from public.osce_forms f where f.course_id = v_course and f.kind = 'fac' and f.room = v_room and f.slot = sr.s and f.round = sr.r))
      order by sr.s, sr.r), '[]'::jsonb)
    from (select s, r from generate_series(0, 1) s, generate_series(0, 1) r) sr));
end $$;

-- 調整清單（學員頁用學員金鑰、Facilitator 頁用診間金鑰）
create or replace function public.wcp_osce_swaps(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with c as (
    select r.course_id from public.registrations r where p_key ~ '^[0-9a-f-]{36}$' and r.view_key = p_key::uuid
    union select x.course_id from public.wcp_osce_room_of(p_key) x where x.course_id is not null)
  select coalesce(jsonb_agg(jsonb_build_object('g', s.g, 'slot', s.slot, 'round', s.round, 'a', s.a, 'b', s.b)), '[]'::jsonb)
    from public.osce_swaps s where s.course_id in (select course_id from c) $$;

create or replace function public.wcp_osce_swap_do(p_course text, p_g int, p_slot int, p_round int, p_a int, p_b int, p_by text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_a is null then
    delete from public.osce_swaps where course_id = p_course and g = p_g and slot = p_slot and round = p_round;
  else
    if p_a = p_b or p_a not between 1 and 4 or p_b not between 1 and 4 then raise exception '號碼不對'; end if;
    insert into public.osce_swaps (course_id, g, slot, round, a, b, by_who) values (p_course, p_g, p_slot, p_round, p_a, p_b, p_by)
    on conflict (course_id, g, slot, round) do update set a = excluded.a, b = excluded.b, by_who = excluded.by_who, at = now();
  end if;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (p_by, case when p_a is null then 'osce.swap.clear' else 'osce.swap' end, 'courses', p_course,
          jsonb_build_object('g', p_g, 'slot', p_slot + 1, 'round', p_round + 1, 'absent', p_a, 'instead', p_b));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.wcp_osce_swap_do(text, int, int, int, int, int, text) from public, anon, authenticated;

-- Facilitator：只能調整在自己診間的那一組
create or replace function public.wcp_osce_swap_set(p_key text, p_g int, p_slot int, p_round int, p_a int, p_b int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text;
begin
  select * into v_course, v_room from public.wcp_osce_room_of(p_key);
  if v_course is null or p_slot not in (0, 1) or p_round not in (0, 1) then return jsonb_build_object('ok', false, 'message', '連結已失效'); end if;
  if not exists (select 1 from public.courses c, jsonb_array_elements(c.osce -> 'groups') x
                  where c.course_id = v_course and (x ->> 'g')::int = p_g and x -> 'rooms' ->> p_slot = v_room) then
    return jsonb_build_object('ok', false, 'message', '這一組這個時段不在你的診間');
  end if;
  return public.wcp_osce_swap_do(v_course, p_g, p_slot, p_round, p_a, p_b, 'facilitator:' || v_room);
end $$;

create or replace function public.admin_osce_swap_set(p_course text, p_g int, p_slot int, p_round int, p_a int, p_b int) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return public.wcp_osce_swap_do(p_course, p_g, p_slot, p_round, p_a, p_b, lower(coalesce(auth.jwt() ->> 'email', '')));
end $$;

create or replace function public.admin_osce_swaps(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('g', s.g, 'slot', s.slot, 'round', s.round, 'a', s.a, 'b', s.b, 'by', s.by_who, 'at', public.wcp_tp(s.at)))
    from public.osce_swaps s where s.course_id = p_course), '[]'::jsonb);
end $$;

-- 識別證列印紀錄：p_rows = [{reg_id, gp:"組:號"}]（只記號碼，不記姓名）
create or replace function public.admin_osce_badge_mark(p_course text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := '{}'::jsonb; x jsonb;
begin
  perform public.admin_require();
  for x in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop v := v || jsonb_build_object(x ->> 'reg_id', x ->> 'gp'); end loop;
  update public.courses set osce = osce || jsonb_build_object('badges', coalesce(osce -> 'badges', '{}'::jsonb) || v) where course_id = p_course and osce is not null;
  return jsonb_build_object('ok', true, 'count', jsonb_array_length(coalesce(p_rows, '[]'::jsonb)));
end $$;

revoke all on function public.wcp_osce_swaps(text), public.wcp_osce_swap_set(text, int, int, int, int, int) from public;
grant execute on function public.wcp_osce_swaps(text), public.wcp_osce_swap_set(text, int, int, int, int, int) to anon, authenticated;
revoke all on function public.admin_osce_swap_set(text, int, int, int, int, int), public.admin_osce_swaps(text), public.admin_osce_badge_mark(text, jsonb) from public, anon;
grant execute on function public.admin_osce_swap_set(text, int, int, int, int, int), public.admin_osce_swaps(text), public.admin_osce_badge_mark(text, jsonb) to authenticated;

-- 寄信：自訂通知內文裡的「【我的分組與動線連結】」換成每位學員自己的連結（分組確定後才有）
create or replace function public.wcp_osce_link_key(p_reg text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select r.view_key::text from public.registrations r join public.courses c on c.course_id = r.course_id
    where r.reg_id = p_reg and r.status = 'registered' and r.osce_group is not null
      and coalesce(c.osce ->> 'on', '') = 'true' and coalesce(c.osce ->> 'locked', '') = 'true'), '') $$;
revoke all on function public.wcp_osce_link_key(text) from public, anon, authenticated;
