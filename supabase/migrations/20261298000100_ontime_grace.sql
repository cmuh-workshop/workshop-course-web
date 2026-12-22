/* 準時報到截止（12/22）：師培課程 17:30 開始，17:50 前（開始後 20 分鐘內）簽到都算準時，在場時間從表定開始時間算起；
   之後才簽到照實際時間算。提早簽到不多算（從表定開始算），簽退與「在場 ≥ 表定 80%」規定不變，超過表定結束不計。
   - sessions.ontime_min：開始後幾分鐘內算準時（預設 20，可逐單元調整 0～240）
   - 既有出席紀錄重新計算（新規則只會讓在場分鐘變多，已達標的不會變成未達標） */
alter table public.sessions add column if not exists ontime_min integer not null default 20
  check (ontime_min between 0 and 240);

create or replace function public.wcp_minutes(s public.sessions, p_in timestamptz, p_out timestamptz) returns integer
language sql stable set search_path = '' as $$
  select case when p_in is null or p_out is null or public.wcp_s_start(s) is null or public.wcp_s_end(s) is null then 0
    else greatest(0, floor(extract(epoch from (
      least(date_trunc('minute', p_out), public.wcp_s_end(s))
      - case when date_trunc('minute', p_in) <= public.wcp_s_start(s) + make_interval(mins => coalesce(s.ontime_min, 20))
             then public.wcp_s_start(s) else date_trunc('minute', p_in) end)) / 60))::integer end $$;
revoke all on function public.wcp_minutes(public.sessions, timestamptz, timestamptz) from public, anon, authenticated;

-- 重新計算一個單元的出席（只往有利學員的方向調整：分鐘取較大、達標不會被取消）
create or replace function public.wcp_recalc_session(p_session text) returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; v_n integer;
begin
  select * into s from public.sessions where session_id = p_session;
  if not found then return 0; end if;
  with x as (
    select a.att_id, public.wcp_minutes(s, a.check_in_at, a.check_out_at) m from public.attendance a
     where a.session_id = p_session and a.check_in_at is not null and a.check_out_at is not null)
  update public.attendance a set minutes_present = greatest(coalesce(a.minutes_present, 0), x.m),
         qualified = a.qualified or public.wcp_qualified(s, greatest(coalesce(a.minutes_present, 0), x.m))
    from x where a.att_id = x.att_id
     and (x.m > coalesce(a.minutes_present, 0) or (not a.qualified and public.wcp_qualified(s, greatest(coalesce(a.minutes_present, 0), x.m))));
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.wcp_recalc_session(text) from public, anon, authenticated;

-- 承辦人調整某單元的準時報到截止（分鐘），並重新計算該單元出席
create or replace function public.admin_session_ontime(p_session text, p_min integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if p_min is null or p_min < 0 or p_min > 240 then raise exception '請輸入 0～240 分鐘'; end if;
  update public.sessions set ontime_min = p_min where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  v_n := public.wcp_recalc_session(p_session);
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'session.ontime', 'sessions', p_session, jsonb_build_object('ontime_min', p_min, 'recalc', v_n));
  return jsonb_build_object('ok', true, 'session_id', p_session, 'ontime_min', p_min, 'recalc', v_n);
end $$;
revoke all on function public.admin_session_ontime(text, integer) from public, anon;
grant execute on function public.admin_session_ontime(text, integer) to authenticated;

-- 既有紀錄依新規則重算
do $$ declare r record; begin
  for r in select distinct session_id from public.attendance loop perform public.wcp_recalc_session(r.session_id); end loop;
end $$;

create or replace function public.admin_lg_attendance(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype; v_n integer;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  select count(*) into v_n from public.sessions where course_id = p_course;
  return jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'seq', s.seq, 'title', s.title, 'date', coalesce(s.date::text, ''),
        'label', case when v_n > 1 then '第 ' || s.seq || ' 單元' else '' end,
        'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
        'online', s.online_url <> '' or c.mode in ('online', 'hybrid'), 'ontime_min', s.ontime_min) order by s.seq) from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'unit', r.unit, 'job_category', coalesce(r.job_category, ''), 'created_at', r.created_at, 'group_no', coalesce(r.group_no::text, ''),
        'cells', (select jsonb_object_agg(s.session_id, case
            when not public.wcp_in_unit(r.reg_id, s.session_id) then jsonb_build_object('state', 'na')
            else jsonb_build_object(
              'state', case when a.check_in_at is null then 'absent' when a.qualified then 'ok' when a.check_out_at is not null or a.source = 'teams' then 'not_ok' else 'in' end,
              'minutes_present', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'source', coalesce(a.source, ''),
              'check_in_at', public.wcp_tp(a.check_in_at), 'check_out_at', public.wcp_tp(a.check_out_at)) end)
          from public.sessions s left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id where s.course_id = p_course))
        order by r.group_no nulls last, r.created_at)
      from public.registrations r where r.course_id = p_course and r.status = 'registered'), '[]'::jsonb));
end $$;
