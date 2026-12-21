/* 12/21 OSCE 分組（臨床教練工作坊格式，可用於其他分站演練課程）
   - 課程設定 courses.osce：診間（站別、成對交換、Facilitator 與專屬連結金鑰）、時段、Mentor、學員版／教師版議程、是否已確定分組
   - 學員分組：registrations.osce_group（第幾組）、osce_pos（組內第幾位，決定每一輪的角色）
   - 學員專屬查看連結：registrations.view_key（報到後或學習專區取得；只看得到自己那一組）
   - Facilitator 專屬連結：診間金鑰（只看得到自己的診間、兩個時段的學員、角色、報到狀況） */
alter table public.courses add column if not exists osce jsonb not null default '{}'::jsonb;
alter table public.registrations add column if not exists osce_group smallint;
alter table public.registrations add column if not exists osce_pos smallint;
alter table public.registrations add column if not exists view_key uuid not null default gen_random_uuid();
create unique index if not exists registrations_view_key on public.registrations (view_key);

-- 預設格式：10 間診間、成對交換（1↔12、2↔11、3↔10、4↔9、5↔8）；醫師 6 組、醫事 4 組
create or replace function public.wcp_osce_default() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'on', true, 'locked', false,
    'stations', jsonb_build_object('history', '病史詢問 History Taking', 'counseling', '病情解釋 Counseling'),
    'slots', '[{"start": "14:30", "end": "15:50"}, {"start": "16:10", "end": "17:30"}]'::jsonb,
    'rounds', 2,
    'groups', '[{"g": 1, "pool": "doctor", "rooms": ["OSCE1", "OSCE12"]}, {"g": 2, "pool": "doctor", "rooms": ["OSCE2", "OSCE11"]}, {"g": 3, "pool": "doctor", "rooms": ["OSCE3", "OSCE10"]},
                {"g": 4, "pool": "doctor", "rooms": ["OSCE12", "OSCE1"]}, {"g": 5, "pool": "doctor", "rooms": ["OSCE11", "OSCE2"]}, {"g": 6, "pool": "doctor", "rooms": ["OSCE10", "OSCE3"]},
                {"g": 7, "pool": "medical", "rooms": ["OSCE4", "OSCE9"]}, {"g": 8, "pool": "medical", "rooms": ["OSCE5", "OSCE8"]},
                {"g": 9, "pool": "medical", "rooms": ["OSCE9", "OSCE4"]}, {"g": 10, "pool": "medical", "rooms": ["OSCE8", "OSCE5"]}]'::jsonb,
    'rooms', (select jsonb_object_agg(r.id, jsonb_build_object('station', r.st, 'fac', '', 'key', gen_random_uuid()::text, 'ord', r.ord))
                from (values ('OSCE1', 'history', 1), ('OSCE2', 'history', 2), ('OSCE3', 'history', 3), ('OSCE4', 'history', 4), ('OSCE5', 'history', 5),
                             ('OSCE12', 'counseling', 6), ('OSCE11', 'counseling', 7), ('OSCE10', 'counseling', 8), ('OSCE9', 'counseling', 9), ('OSCE8', 'counseling', 10)) r(id, st, ord)),
    'mentors', jsonb_build_object('doctor', '', 'medical', ''),
    'agenda', jsonb_build_object('learner', '[]'::jsonb, 'teacher', '[]'::jsonb)) $$;

-- 承辦人：讀設定與名單（沒有設定時回傳預設格式，但不存）
create or replace function public.admin_osce_get(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到這門課'; end if;
  return jsonb_build_object(
    'cfg', case when coalesce(c.osce ->> 'on', '') = 'true' then c.osce else null end,
    'default', public.wcp_osce_default(),
    'session_id', (select s.session_id from public.sessions s where s.course_id = p_course order by s.seq limit 1),
    'people', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'unit', coalesce(r.unit, ''), 'job', coalesce(r.job_category, ''),
                 'g', r.osce_group, 'p', r.osce_pos, 'key', r.view_key,
                 'in', exists (select 1 from public.attendance a where a.reg_id = r.reg_id and a.check_in_at is not null)) order by r.osce_group nulls last, r.osce_pos, r.created_at)
               from public.registrations r where r.course_id = p_course and r.status = 'registered'), '[]'::jsonb));
end $$;

create or replace function public.admin_osce_save(p_course text, p_cfg jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb;
begin
  perform public.admin_require();
  select osce into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  if jsonb_typeof(p_cfg) <> 'object' then raise exception '設定格式不對'; end if;
  -- 診間金鑰不能從畫面改掉（避免連結失效）：沿用舊的，沒有才新產生
  update public.courses set osce = p_cfg || jsonb_build_object('on', true, 'rooms', (
      select coalesce(jsonb_object_agg(k, v || jsonb_build_object('key', coalesce(v_old -> 'rooms' -> k ->> 'key', v ->> 'key', gen_random_uuid()::text))), '{}'::jsonb)
        from jsonb_each(coalesce(p_cfg -> 'rooms', '{}'::jsonb)) e(k, v)))
   where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, after) values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.cfg', 'courses', p_course, p_cfg - 'agenda');
  return jsonb_build_object('ok', true);
end $$;

-- 寫入分組：[{reg_id, g, p}]；g 為空＝移出分組
create or replace function public.admin_osce_assign(p_course text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  if coalesce((select osce ->> 'locked' from public.courses where course_id = p_course), '') = 'true' then raise exception '分組已確定，請先按「解除確定」再調整'; end if;
  update public.registrations r set osce_group = nullif(x ->> 'g', '')::smallint, osce_pos = nullif(x ->> 'p', '')::smallint
    from jsonb_array_elements(p_rows) x
   where r.reg_id = x ->> 'reg_id' and r.course_id = p_course;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, after) values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.assign', 'registrations', p_course, jsonb_build_object('rows', v_n));
  return jsonb_build_object('ok', true, 'count', v_n);
end $$;

create or replace function public.admin_osce_lock(p_course text, p_lock boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.courses set osce = osce || jsonb_build_object('locked', p_lock, 'locked_at', case when p_lock then public.wcp_tp(now()) end) where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id) values (lower(coalesce(auth.jwt() ->> 'email', '')), case when p_lock then 'osce.lock' else 'osce.unlock' end, 'courses', p_course);
  return jsonb_build_object('ok', true);
end $$;

-- 一位學員的分組資料（學員頁與學習專區共用）：只回傳自己那一組
create or replace function public.wcp_osce_card(r public.registrations) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'course_id', c.course_id, 'title', c.title, 'name', r.name, 'g', r.osce_group, 'p', r.osce_pos, 'key', r.view_key,
    'locked', coalesce(c.osce ->> 'locked', '') = 'true',
    'date', (select s.date::text from public.sessions s where s.course_id = c.course_id order by s.seq limit 1),
    'venue', coalesce(c.venue, ''),
    'stations', c.osce -> 'stations', 'slots', c.osce -> 'slots', 'rounds', coalesce((c.osce ->> 'rounds')::int, 2),
    'group', (select x from jsonb_array_elements(c.osce -> 'groups') x where (x ->> 'g')::int = r.osce_group),
    'rooms', (select jsonb_object_agg(k, jsonb_build_object('station', v ->> 'station', 'fac', v ->> 'fac')) from jsonb_each(c.osce -> 'rooms') e(k, v)),
    'mentors', c.osce -> 'mentors',
    'agenda', coalesce(c.osce -> 'agenda' -> 'learner', '[]'::jsonb),
    'members', case when coalesce(c.osce ->> 'locked', '') = 'true' and r.osce_group is not null then
      (select jsonb_agg(jsonb_build_object('name', m.name, 'p', m.osce_pos, 'me', m.reg_id = r.reg_id) order by m.osce_pos)
         from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = r.osce_group) end)
  from public.courses c where c.course_id = r.course_id and coalesce(c.osce ->> 'on', '') = 'true' $$;
revoke all on function public.wcp_osce_card(public.registrations) from public, anon, authenticated;

-- 學員專屬連結（osce.html?k=）
create or replace function public.wcp_osce_view(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; v jsonb;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'message', '連結不完整'); end if;
  select * into r from public.registrations where view_key = p_key::uuid and status = 'registered';
  if not found then return jsonb_build_object('ok', false, 'message', '找不到您的報名（可能已取消），請洽承辦人'); end if;
  v := public.wcp_osce_card(r);
  if v is null then return jsonb_build_object('ok', false, 'message', '這門課沒有分組演練'); end if;
  return jsonb_build_object('ok', true) || v;
end $$;

-- 報到後：用同一次掃描的 QR 金鑰＋員代＋姓名（＋後四碼）換到自己的查看連結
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
  return jsonb_build_object('ok', true, 'key', r.view_key);
end $$;

-- 學習專區（learner 函式 action 'osce'）
create or replace function public.wcp_osce_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('course_id', r.course_id, 'key', r.view_key, 'locked', coalesce(c.osce ->> 'locked', '') = 'true', 'g', r.osce_group)), '[]'::jsonb)
    from public.registrations r join public.courses c on c.course_id = r.course_id
   where r.emp_id = public.wcp_norm_emp(p_emp) and r.status = 'registered' and coalesce(c.osce ->> 'on', '') = 'true'
     and coalesce((select max(s.date) from public.sessions s where s.course_id = c.course_id), current_date) >= current_date - 1 $$;

-- Facilitator 專屬連結（fac.html?k=）：只看自己的診間
create or replace function public.wcp_osce_fac(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_room text; v_sid text;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'message', '連結不完整'); end if;
  select * into c from public.courses x
   where coalesce(x.osce ->> 'on', '') = 'true' and exists (select 1 from jsonb_each(x.osce -> 'rooms') e(k, v) where v ->> 'key' = p_key) limit 1;
  if not found then return jsonb_build_object('ok', false, 'message', '連結已失效，請洽承辦人'); end if;
  select k into v_room from jsonb_each(c.osce -> 'rooms') e(k, v) where v ->> 'key' = p_key;
  select s.session_id into v_sid from public.sessions s where s.course_id = c.course_id order by s.seq limit 1;
  return jsonb_build_object('ok', true, 'course_id', c.course_id, 'title', c.title, 'room', v_room,
    'station', c.osce -> 'rooms' -> v_room ->> 'station', 'fac', c.osce -> 'rooms' -> v_room ->> 'fac',
    'stations', c.osce -> 'stations', 'slots', c.osce -> 'slots', 'rounds', coalesce((c.osce ->> 'rounds')::int, 2), 'mentors', c.osce -> 'mentors',
    'locked', coalesce(c.osce ->> 'locked', '') = 'true',
    'date', (select s.date::text from public.sessions s where s.session_id = v_sid),
    'agenda', coalesce(c.osce -> 'agenda' -> 'teacher', '[]'::jsonb),
    'now', public.wcp_tp(now()),
    -- 每個時段在這間診間的那一組
    'slots_groups', (select jsonb_agg(jsonb_build_object('slot', sl.i - 1, 'g', (x ->> 'g')::int,
        'members', coalesce((select jsonb_agg(jsonb_build_object('name', m.name, 'unit', coalesce(m.unit, ''), 'p', m.osce_pos,
              'in', exists (select 1 from public.attendance a where a.reg_id = m.reg_id and a.session_id = v_sid and a.check_in_at is not null)) order by m.osce_pos)
            from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = (x ->> 'g')::int), '[]'::jsonb)) order by sl.i)
      from jsonb_array_elements(c.osce -> 'groups') x, generate_series(1, 2) sl(i)
     where x -> 'rooms' ->> (sl.i - 1) = v_room));
end $$;

revoke all on function public.admin_osce_get(text), public.admin_osce_save(text, jsonb), public.admin_osce_assign(text, jsonb), public.admin_osce_lock(text, boolean) from public, anon;
grant execute on function public.admin_osce_get(text), public.admin_osce_save(text, jsonb), public.admin_osce_assign(text, jsonb), public.admin_osce_lock(text, boolean) to authenticated;
revoke all on function public.wcp_osce_view(text), public.wcp_osce_by_checkin(text, text, text, text, text), public.wcp_osce_fac(text), public.wcp_osce_mine(text) from public;
grant execute on function public.wcp_osce_view(text), public.wcp_osce_by_checkin(text, text, text, text, text), public.wcp_osce_fac(text) to anon, authenticated;
