/* 現場總覽（12/23）：主任與承辦人用同一個只讀連結看全場（各診間組別、報到、Facilitator 到位、記錄表繳交、待處理回報）
   - 連結 key 存在 osce_viewers，可作廢重發；只回傳人數統計，不含學員姓名與回報內容 */
create table if not exists public.osce_viewers (
  id bigserial primary key,
  course_id text not null references public.courses(course_id) on delete cascade,
  key uuid not null default gen_random_uuid() unique,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists osce_viewers_active on public.osce_viewers (course_id) where revoked_at is null;
alter table public.osce_viewers enable row level security;
revoke all on public.osce_viewers from anon, authenticated;

create or replace function public.wcp_osce_viewer_of(p_key text) returns text
language sql stable security definer set search_path = '' as $$
  select v.course_id from public.osce_viewers v where coalesce(p_key, '') ~ '^[0-9a-f-]{36}$' and v.key = p_key::uuid and v.revoked_at is null limit 1 $$;
revoke all on function public.wcp_osce_viewer_of(text) from public, anon, authenticated;

-- 承辦人：取得／重發／作廢總覽連結
create or replace function public.admin_osce_viewer_key(p_course text, p_act text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k uuid;
begin
  perform public.admin_require();
  if p_act in ('new', 'revoke') then
    update public.osce_viewers set revoked_at = now() where course_id = p_course and revoked_at is null;
    insert into public.audit_log (actor, action, table_name, record_id, after)
    values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.viewer.' || p_act, 'courses', p_course, '{}'::jsonb);
  end if;
  if p_act in ('new', 'get') then
    select key into k from public.osce_viewers where course_id = p_course and revoked_at is null;
    if k is null and p_act = 'new' then insert into public.osce_viewers (course_id) values (p_course) returning key into k; end if;
  end if;
  return jsonb_build_object('key', k);
end $$;
revoke all on function public.admin_osce_viewer_key(text, text) from public, anon;
grant execute on function public.admin_osce_viewer_key(text, text) to authenticated;

-- 卡鐘也接受總覽連結 key
create or replace function public.wcp_osce_fac_of(p_key text, out course_id text) returns text
language sql stable security definer set search_path = '' as $$ select public.wcp_osce_viewer_of(p_key) $$;
revoke all on function public.wcp_osce_fac_of(text) from public, anon, authenticated;

create or replace function public.wcp_osce_live(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_course text; c public.courses%rowtype; v_sid text; v_rn int;
begin
  v_course := public.wcp_osce_viewer_of(p_key);
  if v_course is null then return jsonb_build_object('ok', false, 'message', '連結已失效，請洽承辦人'); end if;
  select * into c from public.courses where course_id = v_course;
  select s.session_id into v_sid from public.sessions s where s.course_id = c.course_id order by s.seq limit 1;
  v_rn := coalesce((c.osce ->> 'rounds')::int, 2);
  return jsonb_build_object('ok', true, 'title', c.title, 'locked', coalesce(c.osce ->> 'locked', '') = 'true', 'rounds', v_rn,
    'date', (select s.date::text from public.sessions s where s.session_id = v_sid), 'stations', c.osce -> 'stations', 'slots', c.osce -> 'slots',
    'timer', public.wcp_osce_timer_out(c),
    'learners', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'registered' and r.osce_group is not null),
    'checked_in', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'registered' and r.osce_group is not null
                    and exists (select 1 from public.attendance a where a.reg_id = r.reg_id and a.session_id = v_sid and a.check_in_at is not null)),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('room', e.k, 'station', e.v ->> 'station', 'fac', coalesce(e.v ->> 'fac', ''),
        'seen_at', (select max(f.seen_at) from public.osce_facs f where f.course_id = c.course_id and f.room = e.k and f.revoked_at is null),
        'slots', (select jsonb_agg(jsonb_build_object('slot', sl.i - 1, 'g', (x ->> 'g')::int,
            'n', (select count(*) from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = (x ->> 'g')::int),
            'in', (select count(*) from public.registrations m where m.course_id = c.course_id and m.status = 'registered' and m.osce_group = (x ->> 'g')::int
                    and exists (select 1 from public.attendance a where a.reg_id = m.reg_id and a.session_id = v_sid and a.check_in_at is not null)),
            'sub', (select jsonb_agg((select count(*) from public.osce_forms o join public.registrations m on m.reg_id = o.reg_id
                      where o.course_id = c.course_id and o.slot = sl.i - 1 and o.round = rr.i - 1 and o.status = 'submitted' and m.osce_group = (x ->> 'g')::int) order by rr.i)
                    from generate_series(1, v_rn) rr(i)),
            'released', (select jsonb_agg(exists (select 1 from public.osce_release z where z.course_id = c.course_id and z.room = e.k and z.slot = sl.i - 1 and z.round = rr.i - 1) order by rr.i)
                    from generate_series(1, v_rn) rr(i))) order by sl.i)
          from jsonb_array_elements(c.osce -> 'groups') x, generate_series(1, 2) sl(i) where x -> 'rooms' ->> (sl.i - 1) = e.k)) order by coalesce((e.v ->> 'ord')::int, 0), e.k)
      from jsonb_each(coalesce(c.osce -> 'rooms', '{}'::jsonb)) e(k, v)), '[]'::jsonb),
    'issues', coalesce((select jsonb_agg(jsonb_build_object('room', i.room, 'cat', i.cat, 'urgent', i.urgent, 'status', i.status, 'at', i.created_at) order by (i.status = 'done'), i.urgent desc, i.created_at desc)
      from public.osce_issues i where i.course_id = c.course_id), '[]'::jsonb),
    'now', now());
end $$;
grant execute on function public.wcp_osce_live(text) to anon, authenticated;
