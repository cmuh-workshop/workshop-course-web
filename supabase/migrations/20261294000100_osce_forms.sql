/* 12/21 分組演練的現場評量（臨床教練工作坊）
   每一輪（2 站 × 2 輪；第 1 輪影片 A、第 2 輪影片 B）：
   - Supervisor、Observer：觀察者記錄表（5 題＋看完影片後的個人督導層級 5 級）
   - SR：接受回饋後的感受與行動計畫
   - Facilitator：口說回饋（轉成文字）
   Answer Key 由 Facilitator 在討論最後 2 分鐘按「公布」後才給學員看；公布後觀察者記錄表鎖定。
   教材內容（PD list、Answer Key、回饋問句）存在 courses.osce.forms，不放在程式庫。 */
create table if not exists public.osce_forms (
  form_id     bigserial primary key,
  course_id   text not null references public.courses(course_id) on delete cascade,
  reg_id      text references public.registrations(reg_id) on delete cascade,
  room        text not null default '',
  slot        smallint not null check (slot between 0 and 1),
  round       smallint not null check (round between 0 and 3),
  kind        text not null check (kind in ('obs', 'sr', 'fac')),
  role        text not null default '',
  data        jsonb not null default '{}'::jsonb,
  status      text not null default 'draft' check (status in ('draft', 'submitted')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  submitted_at timestamptz
);
create unique index if not exists osce_forms_learner on public.osce_forms (course_id, reg_id, slot, round) where reg_id is not null;
create unique index if not exists osce_forms_fac on public.osce_forms (course_id, room, slot, round) where kind = 'fac';
alter table public.osce_forms enable row level security;
revoke all on public.osce_forms from public, anon, authenticated;

create table if not exists public.osce_release (
  course_id text not null references public.courses(course_id) on delete cascade,
  room text not null, slot smallint not null, round smallint not null,
  at timestamptz not null default now(),
  primary key (course_id, room, slot, round)
);
alter table public.osce_release enable row level security;
revoke all on public.osce_release from public, anon, authenticated;

-- 角色（與畫面上的規則相同）
create or replace function public.wcp_osce_role(p int, slot int, rnd int) returns text
language sql immutable set search_path = '' as $$
  select case
    when p = (case when slot = 0 then (case when rnd = 0 then 1 else 3 end) else (case when rnd = 0 then 2 else 4 end) end) then 'SR'
    when p = (case when slot = 0 then (case when rnd = 0 then 2 else 4 end) else (case when rnd = 0 then 1 else 3 end) end) then 'Supervisor'
    else 'Observer' end $$;

-- 學員的一份評量：自己、這一輪的診間、角色、影片、教材、是否已公布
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
  v_role := public.wcp_osce_role(r.osce_pos, p_slot, p_round);
  v_video := case when p_round = 0 then 'A' else 'B' end;
  v_rel := exists (select 1 from public.osce_release x where x.course_id = c.course_id and x.room = v_room and x.slot = p_slot and x.round = p_round);
  select * into f from public.osce_forms where course_id = c.course_id and reg_id = r.reg_id and slot = p_slot and round = p_round;
  return jsonb_build_object('ok', true, 'course_id', c.course_id, 'title', c.title, 'name', r.name, 'g', r.osce_group,
    'slot', p_slot, 'round', p_round, 'room', v_room, 'station', v_station, 'station_name', c.osce -> 'stations' ->> v_station,
    'role', v_role, 'kind', case when v_role = 'SR' then 'sr' else 'obs' end, 'video', v_video,
    'slots', c.osce -> 'slots', 'fac', c.osce -> 'rooms' -> v_room ->> 'fac',
    'sr_name', (select m.name from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = r.osce_group and public.wcp_osce_role(m.osce_pos, p_slot, p_round) = 'SR' limit 1),
    'pd', c.osce -> 'forms' -> v_station -> 'items',
    'tips', c.osce -> 'forms' -> 'tips',
    'released', v_rel,
    'key', case when v_rel then c.osce -> 'forms' -> v_station -> 'keys' -> v_video end,
    'data', coalesce(f.data, '{}'::jsonb), 'status', coalesce(f.status, 'draft'),
    'saved_at', public.wcp_tp(f.updated_at), 'submitted_at', public.wcp_tp(f.submitted_at));
end $$;

-- 儲存（自動存檔與送出共用）；公布 Answer Key 後觀察者記錄表不能再改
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
  v_role := public.wcp_osce_role(r.osce_pos, p_slot, p_round);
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

-- 學員「撤回修改」：公布前把送出改回草稿
create or replace function public.wcp_osce_form_reopen(p_key text, p_slot int, p_round int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; f public.osce_forms%rowtype;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false); end if;
  select * into r from public.registrations where view_key = p_key::uuid and status = 'registered';
  select * into f from public.osce_forms where course_id = r.course_id and reg_id = r.reg_id and slot = p_slot and round = p_round for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if f.kind = 'obs' and exists (select 1 from public.osce_release x where x.course_id = f.course_id and x.room = f.room and x.slot = f.slot and x.round = f.round) then
    return jsonb_build_object('ok', false, 'message', 'Answer Key 已公布，不能再修改');
  end if;
  update public.osce_forms set status = 'draft', submitted_at = null, updated_at = now() where form_id = f.form_id;
  return jsonb_build_object('ok', true);
end $$;

-- 學員動線頁：四輪的填寫狀態
create or replace function public.wcp_osce_form_status(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slot', f.slot, 'round', f.round, 'status', f.status)), '[]'::jsonb)
    from public.registrations r join public.osce_forms f on f.reg_id = r.reg_id and f.course_id = r.course_id
   where p_key ~ '^[0-9a-f-]{36}$' and r.view_key = p_key::uuid $$;

-- ---------- Facilitator（診間金鑰） ----------
create or replace function public.wcp_osce_room_of(p_key text, out course_id text, out room text)
language sql stable security definer set search_path = '' as $$
  select x.course_id, e.k from public.courses x, jsonb_each(x.osce -> 'rooms') e(k, v)
   where p_key ~ '^[0-9a-f-]{36}$' and coalesce(x.osce ->> 'on', '') = 'true' and e.v ->> 'key' = p_key limit 1 $$;

create or replace function public.wcp_osce_fac_forms(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_course text; v_room text; c public.courses%rowtype;
begin
  select * into v_course, v_room from public.wcp_osce_room_of(p_key);
  if v_course is null then return jsonb_build_object('ok', false); end if;
  select * into c from public.courses where course_id = v_course;
  return jsonb_build_object('ok', true, 'rounds', (
    select coalesce(jsonb_agg(jsonb_build_object('slot', sr.s, 'round', sr.r,
      'released', exists (select 1 from public.osce_release x where x.course_id = v_course and x.room = v_room and x.slot = sr.s and x.round = sr.r),
      'forms', (select coalesce(jsonb_agg(jsonb_build_object('name', m.name, 'role', public.wcp_osce_role(m.osce_pos, sr.s, sr.r), 'status', coalesce(f.status, ''),
                  'lvl5', f.data ->> 'lvl5') order by m.osce_pos), '[]'::jsonb)
                from public.registrations m left join public.osce_forms f on f.reg_id = m.reg_id and f.course_id = v_course and f.slot = sr.s and f.round = sr.r
               where m.course_id = v_course and m.status = 'registered'
                 and m.osce_group = (select (x ->> 'g')::int from jsonb_array_elements(c.osce -> 'groups') x where x -> 'rooms' ->> sr.s = v_room)),
      'note', (select f.data ->> 'note' from public.osce_forms f where f.course_id = v_course and f.kind = 'fac' and f.room = v_room and f.slot = sr.s and f.round = sr.r))
      order by sr.s, sr.r), '[]'::jsonb)
    from (select s, r from generate_series(0, 1) s, generate_series(0, 1) r) sr));
end $$;

create or replace function public.wcp_osce_release(p_key text, p_slot int, p_round int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text;
begin
  select * into v_course, v_room from public.wcp_osce_room_of(p_key);
  if v_course is null or p_slot not in (0, 1) or p_round not in (0, 1) then return jsonb_build_object('ok', false, 'message', '連結已失效'); end if;
  insert into public.osce_release (course_id, room, slot, round) values (v_course, v_room, p_slot, p_round) on conflict do nothing;
  -- 公布後，還沒按送出的觀察者記錄表自動送出（內容保留）
  update public.osce_forms set status = 'submitted', submitted_at = coalesce(submitted_at, now())
   where course_id = v_course and room = v_room and slot = p_slot and round = p_round and kind = 'obs' and status = 'draft';
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.wcp_osce_fac_note(p_key text, p_slot int, p_round int, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text;
begin
  select * into v_course, v_room from public.wcp_osce_room_of(p_key);
  if v_course is null or p_slot not in (0, 1) or p_round not in (0, 1) then return jsonb_build_object('ok', false, 'message', '連結已失效'); end if;
  insert into public.osce_forms (course_id, reg_id, room, slot, round, kind, role, data, status)
  values (v_course, null, v_room, p_slot, p_round, 'fac', 'Facilitator', jsonb_build_object('note', left(coalesce(p_note, ''), 5000)), 'submitted')
  on conflict (course_id, room, slot, round) where kind = 'fac' do update set data = excluded.data, updated_at = now();
  return jsonb_build_object('ok', true, 'saved_at', public.wcp_tp(now()));
end $$;

-- ---------- 承辦人：匯出 ----------
create or replace function public.admin_osce_export(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'kind', f.kind, 'room', f.room, 'slot', f.slot + 1, 'round', f.round + 1, 'video', case when f.round = 0 then 'A' else 'B' end,
      'role', f.role, 'emp_id', coalesce(r.emp_id, ''), 'name', coalesce(r.name, ''), 'unit', coalesce(r.unit, ''), 'job', coalesce(r.job_category, ''),
      'group', r.osce_group, 'status', f.status, 'submitted_at', public.wcp_tp(f.submitted_at), 'data', f.data)
      order by f.slot, f.round, f.room, f.kind, r.osce_pos)
    from public.osce_forms f left join public.registrations r on r.reg_id = f.reg_id where f.course_id = p_course), '[]'::jsonb);
end $$;

revoke all on function public.wcp_osce_form_get(text, int, int), public.wcp_osce_form_save(text, int, int, jsonb, boolean), public.wcp_osce_form_reopen(text, int, int),
  public.wcp_osce_form_status(text), public.wcp_osce_fac_forms(text), public.wcp_osce_release(text, int, int), public.wcp_osce_fac_note(text, int, int, text) from public;
grant execute on function public.wcp_osce_form_get(text, int, int), public.wcp_osce_form_save(text, int, int, jsonb, boolean), public.wcp_osce_form_reopen(text, int, int),
  public.wcp_osce_form_status(text), public.wcp_osce_fac_forms(text), public.wcp_osce_release(text, int, int), public.wcp_osce_fac_note(text, int, int, text) to anon, authenticated;
revoke all on function public.wcp_osce_room_of(text) from public, anon, authenticated;
revoke all on function public.admin_osce_export(text) from public, anon;
grant execute on function public.admin_osce_export(text) to authenticated;

-- 教材內容（PD list、專家評分、Answer Key 說明、回饋問句）只寫 forms 這一段
create or replace function public.admin_osce_forms_save(p_course text, p_forms jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if jsonb_typeof(p_forms) <> 'object' then raise exception '格式不對'; end if;
  update public.courses set osce = coalesce(osce, '{}'::jsonb) || jsonb_build_object('forms', p_forms) where course_id = p_course and osce is not null;
  if not found then raise exception '這門課還沒開啟分組演練'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.forms', 'courses', p_course, jsonb_build_object('stations', (select jsonb_agg(k) from jsonb_object_keys(p_forms) k)));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_osce_forms_save(text, jsonb) from public, anon;
grant execute on function public.admin_osce_forms_save(text, jsonb) to authenticated;
