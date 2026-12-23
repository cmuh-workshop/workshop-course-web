/* Facilitator 個人入口與即時問題回報（12/23）
   1. 個人 QR（印在 Facilitator 名牌）：每個診間的 Facilitator 一把個人 key，可作廢重發；學員與診間頁、記錄表、互換等功能都接受個人 key
   2. 到位：Facilitator 打開個人頁時記錄時間（總覽用）
   3. 問題回報：Facilitator 回報（分類、緊急），承辦人收件匣回覆、改狀態；雙方都看得到完整對話 */
create table if not exists public.osce_facs (
  id bigserial primary key,
  course_id text not null references public.courses(course_id) on delete cascade,
  room text not null,
  name text not null default '',
  key uuid not null default gen_random_uuid() unique,
  revoked_at timestamptz,
  seen_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists osce_facs_active on public.osce_facs (course_id, room) where revoked_at is null;
alter table public.osce_facs enable row level security;
revoke all on public.osce_facs from anon, authenticated;

-- 診間 key 或 Facilitator 個人 key（未作廢）→ 課程、診間
create or replace function public.wcp_osce_room_of(p_key text, out course_id text, out room text)
language sql stable security definer set search_path = '' as $$
  select * from (
    select x.course_id, e.k from public.courses x, jsonb_each(x.osce -> 'rooms') e(k, v)
     where p_key ~ '^[0-9a-f-]{36}$' and coalesce(x.osce ->> 'on', '') = 'true' and e.v ->> 'key' = p_key
    union all
    select f.course_id, f.room from public.osce_facs f join public.courses x on x.course_id = f.course_id
     where p_key ~ '^[0-9a-f-]{36}$' and f.key = p_key::uuid and f.revoked_at is null and coalesce(x.osce ->> 'on', '') = 'true'
  ) z limit 1 $$;

create or replace function public.wcp_osce_fac(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_room text; v_sid text;
begin
  if p_key !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'message', '連結不完整'); end if;
  select r.room into v_room from public.wcp_osce_room_of(p_key) r;
  select * into c from public.courses x where x.course_id = (select r.course_id from public.wcp_osce_room_of(p_key) r);
  if not found or v_room is null then return jsonb_build_object('ok', false, 'message', '連結已失效，請洽承辦人'); end if;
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

-- Facilitator 打開頁面時記錄到位（個人 key 才記）
create or replace function public.wcp_osce_fac_ping(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_key, '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false); end if;
  update public.osce_facs set seen_at = now() where key = p_key::uuid and revoked_at is null and (seen_at is null or seen_at < now() - interval '1 minute');
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.wcp_osce_fac_ping(text) to anon, authenticated;

-- 承辦人：依分組設定的診間與 Facilitator 姓名建立（或更新）個人 key；回傳名單
create or replace function public.admin_osce_fac_keys(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; r record;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  for r in select e.k as room, coalesce(e.v ->> 'fac', '') as fac from jsonb_each(coalesce(c.osce -> 'rooms', '{}'::jsonb)) e(k, v) loop
    update public.osce_facs set name = r.fac where course_id = p_course and room = r.room and revoked_at is null and name is distinct from r.fac;
    if not found and not exists (select 1 from public.osce_facs where course_id = p_course and room = r.room and revoked_at is null) then
      insert into public.osce_facs (course_id, room, name) values (p_course, r.room, r.fac);
    end if;
  end loop;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'room', f.room, 'name', f.name, 'key', f.key, 'seen_at', f.seen_at) order by f.room)
    from public.osce_facs f where f.course_id = p_course and f.revoked_at is null
      and c.osce -> 'rooms' ? f.room), '[]'::jsonb);
end $$;
revoke all on function public.admin_osce_fac_keys(text) from public, anon;
grant execute on function public.admin_osce_fac_keys(text) to authenticated;

-- 名牌遺失：作廢舊 key、發新 key
create or replace function public.admin_osce_fac_rekey(p_course text, p_room text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.osce_facs set revoked_at = now() where course_id = p_course and room = p_room and revoked_at is null;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.fac.rekey', 'courses', p_course, jsonb_build_object('room', p_room));
  return public.admin_osce_fac_keys(p_course);
end $$;
revoke all on function public.admin_osce_fac_rekey(text, text) from public, anon;
grant execute on function public.admin_osce_fac_rekey(text, text) to authenticated;

-- ===== 即時問題回報 =====
create table if not exists public.osce_issues (
  id bigserial primary key,
  course_id text not null references public.courses(course_id) on delete cascade,
  room text not null default '',
  who text not null default '',
  cat text not null default '其他',
  urgent boolean not null default false,
  status text not null default 'open' check (status in ('open', 'doing', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  admin_seen_at timestamptz,
  fac_seen_at timestamptz
);
create table if not exists public.osce_issue_msgs (
  id bigserial primary key,
  issue_id bigint not null references public.osce_issues(id) on delete cascade,
  side text not null check (side in ('fac', 'admin')),
  who text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists osce_issues_course on public.osce_issues (course_id, updated_at desc);
alter table public.osce_issues enable row level security;
alter table public.osce_issue_msgs enable row level security;
revoke all on public.osce_issues, public.osce_issue_msgs from anon, authenticated;

create or replace function public.wcp_osce_issue_json(p_id bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'room', i.room, 'who', i.who, 'cat', i.cat, 'urgent', i.urgent, 'status', i.status,
    'created_at', i.created_at, 'updated_at', i.updated_at,
    'unread_admin', exists (select 1 from public.osce_issue_msgs m where m.issue_id = i.id and m.side = 'fac' and m.created_at > coalesce(i.admin_seen_at, '-infinity')),
    'unread_fac', exists (select 1 from public.osce_issue_msgs m where m.issue_id = i.id and m.side = 'admin' and m.created_at > coalesce(i.fac_seen_at, '-infinity')),
    'msgs', coalesce((select jsonb_agg(jsonb_build_object('side', m.side, 'who', m.who, 'body', m.body, 'at', m.created_at) order by m.id)
                      from public.osce_issue_msgs m where m.issue_id = i.id), '[]'::jsonb))
  from public.osce_issues i where i.id = p_id $$;
revoke all on function public.wcp_osce_issue_json(bigint) from public, anon, authenticated;

-- Facilitator：回報新問題（同一把 key 每小時最多 30 則，防誤觸）
create or replace function public.wcp_osce_issue_new(p_key text, p_cat text, p_urgent boolean, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text; v_who text; v_id bigint;
begin
  select r.course_id, r.room into v_course, v_room from public.wcp_osce_room_of(p_key) r;
  if v_course is null then return jsonb_build_object('ok', false, 'message', '連結已失效，請洽承辦人'); end if;
  if coalesce(trim(p_body), '') = '' then return jsonb_build_object('ok', false, 'message', '請寫下問題內容'); end if;
  if (select count(*) from public.osce_issues where course_id = v_course and room = v_room and created_at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('ok', false, 'message', '回報太頻繁，請直接聯絡現場工作人員');
  end if;
  select coalesce(nullif(f.name, ''), (select x.osce -> 'rooms' -> v_room ->> 'fac' from public.courses x where x.course_id = v_course), '') into v_who
    from (select 1) d left join public.osce_facs f on f.key::text = p_key and f.revoked_at is null;
  insert into public.osce_issues (course_id, room, who, cat, urgent, fac_seen_at)
  values (v_course, v_room, coalesce(v_who, ''), left(coalesce(nullif(trim(p_cat), ''), '其他'), 20), coalesce(p_urgent, false), now()) returning id into v_id;
  insert into public.osce_issue_msgs (issue_id, side, who, body) values (v_id, 'fac', coalesce(v_who, ''), left(trim(p_body), 1000));
  return jsonb_build_object('ok', true, 'issue', public.wcp_osce_issue_json(v_id));
end $$;
grant execute on function public.wcp_osce_issue_new(text, text, boolean, text) to anon, authenticated;

-- Facilitator：看自己診間的回報與回覆（看過即標記已讀）
create or replace function public.wcp_osce_issues(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text; v_out jsonb;
begin
  select r.course_id, r.room into v_course, v_room from public.wcp_osce_room_of(p_key) r;
  if v_course is null then return jsonb_build_object('ok', false); end if;
  v_out := coalesce((select jsonb_agg(public.wcp_osce_issue_json(i.id) order by i.updated_at desc) from public.osce_issues i where i.course_id = v_course and i.room = v_room), '[]'::jsonb);
  update public.osce_issues set fac_seen_at = now() where course_id = v_course and room = v_room;
  return jsonb_build_object('ok', true, 'issues', v_out);
end $$;
grant execute on function public.wcp_osce_issues(text) to anon, authenticated;

create or replace function public.wcp_osce_issue_reply(p_key text, p_id bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_course text; v_room text; i public.osce_issues%rowtype;
begin
  select r.course_id, r.room into v_course, v_room from public.wcp_osce_room_of(p_key) r;
  select * into i from public.osce_issues where id = p_id and course_id = v_course and room = v_room;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這則回報'); end if;
  if coalesce(trim(p_body), '') = '' then return jsonb_build_object('ok', false, 'message', '請輸入內容'); end if;
  insert into public.osce_issue_msgs (issue_id, side, who, body) values (p_id, 'fac', i.who, left(trim(p_body), 1000));
  update public.osce_issues set updated_at = now(), fac_seen_at = now(), status = case when status = 'done' then 'open' else status end where id = p_id;
  return jsonb_build_object('ok', true, 'issue', public.wcp_osce_issue_json(p_id));
end $$;
grant execute on function public.wcp_osce_issue_reply(text, bigint, text) to anon, authenticated;

-- 承辦人收件匣
create or replace function public.admin_osce_issues(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(public.wcp_osce_issue_json(i.id) order by (i.status = 'done'), i.urgent desc, i.updated_at desc)
    from public.osce_issues i where i.course_id = p_course), '[]'::jsonb);
end $$;
revoke all on function public.admin_osce_issues(text) from public, anon;
grant execute on function public.admin_osce_issues(text) to authenticated;

create or replace function public.admin_osce_issue_update(p_id bigint, p_body text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_who text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  if not exists (select 1 from public.osce_issues where id = p_id) then raise exception '找不到這則回報'; end if;
  if coalesce(trim(p_body), '') <> '' then
    insert into public.osce_issue_msgs (issue_id, side, who, body) values (p_id, 'admin', '承辦人', left(trim(p_body), 1000));
  end if;
  update public.osce_issues set admin_seen_at = now(), updated_at = case when coalesce(trim(p_body), '') <> '' or p_status is not null then now() else updated_at end,
    status = case when p_status in ('open', 'doing', 'done') then p_status
                  when coalesce(trim(p_body), '') <> '' and status = 'open' then 'doing' else status end
   where id = p_id;
  return public.wcp_osce_issue_json(p_id);
end $$;
revoke all on function public.admin_osce_issue_update(bigint, text, text) from public, anon;
grant execute on function public.admin_osce_issue_update(bigint, text, text) to authenticated;
