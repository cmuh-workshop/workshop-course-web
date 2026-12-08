/* 互動白板（與舊系統 ActivityService 相同規則）：匿名提問、投票、小測驗、小組回報
   - 投影／控制：承辦人登入，或講師金鑰換來的白板券（限這個單元、12 小時）
   - 學員手機：員工代號＋姓名（正取）；投影與手機每 2–3 秒輪詢，版本號沒變只回 unchanged */
create table public.activities (
  activity_id text primary key,
  session_id text not null references public.sessions(session_id) on delete cascade,
  type text not null check (type in ('question', 'poll', 'quiz', 'group_report')),
  prompt text not null default '', options jsonb not null default '[]'::jsonb, correct_index integer,
  status text not null default 'draft' check (status in ('draft', 'live', 'closed')),
  sort_order integer not null default 0, created_at timestamptz not null default now(), started_at timestamptz, closed_at timestamptz);
create index activities_session on public.activities (session_id);
create table public.activity_responses (
  resp_id text primary key,
  activity_id text not null references public.activities(activity_id) on delete cascade,
  session_id text not null, reg_id text not null references public.registrations(reg_id) on delete cascade,
  group_no text not null default '', text text not null default '', option_index integer,
  is_hidden boolean not null default false, is_picked boolean not null default false, created_at timestamptz not null default clock_timestamp());
create index activity_responses_act on public.activity_responses (activity_id);
create table public.board_versions (session_id text primary key, version text not null);
alter table public.activities enable row level security;
alter table public.activity_responses enable row level security;
alter table public.board_versions enable row level security;

create function public.wcp_board_bump(p_session text) returns void language sql security definer set search_path = '' as $$
  insert into public.board_versions (session_id, version) values (p_session, left(md5(random()::text || clock_timestamp()::text), 8))
  on conflict (session_id) do update set version = excluded.version $$;
create function public.wcp_board_ver(p_session text) returns text language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select version into v from public.board_versions where session_id = p_session;
  if v is null then perform public.wcp_board_bump(p_session); select version into v from public.board_versions where session_id = p_session; end if;
  return v;
end $$;
-- 換組別時讓這門課的白板重新整理
create function public.wcp_board_touch_reg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.group_no is distinct from old.group_no or new.status is distinct from old.status then
    perform public.wcp_board_bump(s.session_id) from public.sessions s where s.course_id = new.course_id
      and exists (select 1 from public.board_versions b where b.session_id = s.session_id);
  end if;
  return null;
end $$;
create trigger registrations_board_touch after insert or update on public.registrations for each row execute function public.wcp_board_touch_reg();

/* ---------- 權限：白板券與控制者 ---------- */
create function public.wcp_board_sig(p_session text, p_lid text, p_exp bigint) returns text
language sql stable security definer set search_path = '' as $$
  select left(translate(encode(sha256(convert_to((select value from public.app_secrets where name = 'checkin') || '|board|' || p_session || '|' || p_lid || '|' || p_exp, 'UTF8')), 'base64'), '+/=', '-_'), 20) $$;
-- 回傳操作者（admin:信箱 或 lecturer:講師編號）；沒有權限就丟錯
create function public.wcp_board_ctl(p_session text, p_ticket text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare m text[];
begin
  if not exists (select 1 from public.sessions where session_id = p_session) then raise exception '找不到這個單元'; end if;
  if coalesce(p_ticket, '') <> '' then
    m := regexp_match(p_ticket, '^B(\d+)\.([^.]+)\.([A-Za-z0-9_-]{20})$');
    if m is null or m[1]::bigint < (extract(epoch from now()) * 1000)::bigint or public.wcp_board_sig(p_session, m[2], m[1]::bigint) <> m[3] then
      raise exception '白板連結已失效，請從講師頁重新開啟';
    end if;
    return 'lecturer:' || m[2];
  end if;
  if public.is_admin() then return 'admin:' || coalesce(auth.jwt() ->> 'email', ''); end if;
  raise exception '沒有權限，請重新登入';
end $$;

create function public.board_ticket(p_session text, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_lid text; v_exp bigint := (extract(epoch from now()) * 1000)::bigint + 12 * 3600 * 1000;
begin
  if coalesce(p_key, '') !~ '^[0-9a-fA-F-]{32,36}$' then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '沒有權限操作這個單元的互動白板'); end if;
  select l.lecturer_id into v_lid from public.lecturers l join public.sessions s on s.session_id = p_session and s.lecturer_ids ? l.lecturer_id
   where l.access_key = p_key::uuid;
  if v_lid is null then return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'message', '沒有權限操作這個單元的互動白板'); end if;
  return jsonb_build_object('ok', true, 'ticket', 'B' || v_exp || '.' || v_lid || '.' || public.wcp_board_sig(p_session, v_lid, v_exp));
end $$;

/* ---------- 控制 ---------- */
create function public.board_list(p_session text, p_ticket text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.wcp_board_ctl(p_session, p_ticket);
  return coalesce((select jsonb_agg(jsonb_build_object('activity_id', activity_id, 'session_id', session_id, 'type', type, 'prompt', prompt, 'options', options,
      'correct_index', coalesce(to_jsonb(correct_index), '""'::jsonb), 'status', status, 'sort_order', sort_order,
      'created_at', public.wcp_tp(created_at), 'started_at', coalesce(public.wcp_tp(started_at), ''), 'closed_at', coalesce(public.wcp_tp(closed_at), ''),
      'responses', (select count(*) from public.activity_responses r where r.activity_id = a.activity_id)) order by sort_order)
    from public.activities a where session_id = p_session), '[]'::jsonb);
end $$;

create function public.board_create(p_session text, p_ticket text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_type text := coalesce(p ->> 'type', ''); v_prompt text := trim(coalesce(p ->> 'prompt', '')); v_opts jsonb; v_ci integer; errs text[] := '{}'; v_max integer; v_id text;
begin
  perform public.wcp_board_ctl(p_session, p_ticket);
  if v_type not in ('question', 'poll', 'quiz', 'group_report') then raise exception '活動設定有誤：活動類型不正確'; end if;
  select coalesce(jsonb_agg(to_jsonb(left(trim(o), 200))), '[]'::jsonb) into v_opts
    from jsonb_array_elements_text(case when jsonb_typeof(p -> 'options') = 'array' then p -> 'options' else '[]'::jsonb end) o where trim(o) <> '';
  if v_type <> 'question' and v_prompt = '' then errs := errs || '請填題目'::text; end if;
  if v_type in ('poll', 'quiz') and (jsonb_array_length(v_opts) < 2 or jsonb_array_length(v_opts) > 6) then errs := errs || '選項需 2 到 6 個'::text; end if;
  begin v_ci := (p ->> 'correct_index')::integer; exception when others then v_ci := null; end;
  if v_type = 'quiz' and (v_ci is null or v_ci < 0 or v_ci >= jsonb_array_length(v_opts)) then errs := errs || '請選擇正確答案'::text; end if;
  if cardinality(errs) > 0 then raise exception '%', '活動設定有誤：' || array_to_string(errs, '；'); end if;
  perform pg_advisory_xact_lock(hashtext('board|' || p_session));
  select coalesce(max(substring(activity_id from '-A(\d+)$')::integer), 0) into v_max from public.activities where session_id = p_session;
  v_id := p_session || '-A' || (v_max + 1);
  insert into public.activities (activity_id, session_id, type, prompt, options, correct_index, sort_order)
  values (v_id, p_session, v_type, left(v_prompt, 300), case when v_type in ('poll', 'quiz') then v_opts else '[]'::jsonb end, case when v_type = 'quiz' then v_ci end, v_max + 1);
  perform public.wcp_board_bump(p_session);
  return jsonb_build_object('activity_id', v_id);
end $$;

create function public.board_set(p_activity text, p_ticket text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.activities%rowtype;
begin
  select * into a from public.activities where activity_id = p_activity;
  if not found then raise exception '找不到這個活動'; end if;
  perform public.wcp_board_ctl(a.session_id, p_ticket);
  if p_status = 'live' then
    update public.activities set status = 'closed', closed_at = now() where session_id = a.session_id and status = 'live' and activity_id <> a.activity_id;
    update public.activities set status = 'live', started_at = now(), closed_at = null where activity_id = a.activity_id;
  elsif p_status = 'closed' then
    update public.activities set status = 'closed', closed_at = now() where activity_id = a.activity_id;
  else raise exception '狀態不正確'; end if;
  perform public.wcp_board_bump(a.session_id);
  return jsonb_build_object('activity_id', a.activity_id, 'status', p_status);
end $$;

create function public.board_flag(p_resp text, p_ticket text, p_field text, p_value boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.activity_responses%rowtype; v_actor text;
begin
  select * into r from public.activity_responses where resp_id = p_resp;
  if not found then raise exception '找不到這則內容'; end if;
  v_actor := public.wcp_board_ctl(r.session_id, p_ticket);
  if p_field = 'hidden' then update public.activity_responses set is_hidden = p_value where resp_id = p_resp;
    insert into public.audit_log (actor, action, table_name, record_id, before, after)
    values (v_actor, 'activity.hide', 'activity_responses', p_resp, jsonb_build_object('hidden', r.is_hidden), jsonb_build_object('hidden', p_value));
  elsif p_field = 'picked' then update public.activity_responses set is_picked = p_value where resp_id = p_resp;
  else raise exception '欄位不正確'; end if;
  perform public.wcp_board_bump(r.session_id);
  return jsonb_build_object('resp_id', p_resp, 'value', p_value);
end $$;

/* ---------- 狀態（投影：匿名） ---------- */
create function public.wcp_board_screen(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; a public.activities%rowtype; v_res jsonb := null; v_counts jsonb;
begin
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  select * into a from public.activities where session_id = p_session and status = 'live' limit 1;
  if a.activity_id is null then
    select * into a from public.activities where session_id = p_session and status <> 'draft' order by started_at desc nulls last, sort_order desc limit 1;
  end if;
  if a.activity_id is not null then
    if a.type = 'question' then
      v_res := jsonb_build_object('messages', coalesce((select jsonb_agg(jsonb_build_object('resp_id', resp_id, 'text', text, 'is_picked', is_picked)
        order by is_picked desc, created_at desc, resp_id desc) from public.activity_responses where activity_id = a.activity_id and not is_hidden), '[]'::jsonb));
    elsif a.type = 'group_report' then
      v_res := jsonb_build_object('groups', coalesce((select jsonb_agg(jsonb_build_object('group_no', g, 'group_name', '第 ' || g || ' 組',
          'notes', coalesce((select jsonb_agg(jsonb_build_object('resp_id', resp_id, 'text', text) order by created_at)
            from public.activity_responses where activity_id = a.activity_id and not is_hidden and group_no = g), '[]'::jsonb))
          order by nullif(regexp_replace(g, '\D', '', 'g'), '')::numeric nulls last, g)
        from (select distinct group_no::text g from public.registrations where course_id = c.course_id and status = 'registered' and group_no is not null
              union select distinct group_no from public.activity_responses where activity_id = a.activity_id and group_no <> '') z where g <> ''), '[]'::jsonb));
    elsif a.type = 'quiz' and a.status = 'live' then
      v_res := jsonb_build_object('answered', (select count(*) from public.activity_responses where activity_id = a.activity_id));
    else
      select jsonb_agg((select count(*) from public.activity_responses r where r.activity_id = a.activity_id and r.option_index = i - 1) order by i) into v_counts
        from generate_series(1, jsonb_array_length(a.options)) i;
      v_res := jsonb_build_object('counts', coalesce(v_counts, '[]'::jsonb), 'total', (select count(*) from public.activity_responses where activity_id = a.activity_id));
      if a.type = 'quiz' then v_res := v_res || jsonb_build_object('correct_index', a.correct_index); end if;
    end if;
  end if;
  return jsonb_build_object('version', public.wcp_board_ver(p_session), 'session_title', coalesce(s.title, ''), 'course_title', c.title,
    'session_date', coalesce(s.date::text, ''), 'session_time', case when s.start_time is null then '' else to_char(s.start_time, 'HH24:MI') || '–' || coalesce(to_char(s.end_time, 'HH24:MI'), '') end,
    'registered', (select count(*) from public.registrations where course_id = c.course_id and status = 'registered'),
    'activity', case when a.activity_id is null then null else jsonb_build_object('activity_id', a.activity_id, 'type', a.type, 'prompt', a.prompt, 'options', a.options, 'status', a.status)
      || case when a.type = 'quiz' and a.status = 'closed' then jsonb_build_object('correct_index', a.correct_index) else '{}'::jsonb end end,
    'results', v_res);
end $$;

create function public.board_state(p_session text, p_ticket text, p_since text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  perform public.wcp_board_ctl(p_session, p_ticket);
  v := public.wcp_board_ver(p_session);
  if coalesce(p_since, '') = v then return jsonb_build_object('version', v, 'unchanged', true); end if;
  return public.wcp_board_screen(p_session);
end $$;

/* ---------- 學員手機 ---------- */
create function public.wcp_board_reg(p_session text, p_emp text, p_name text) returns public.registrations
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype;
begin
  select x.* into r from public.registrations x join public.sessions s on s.session_id = p_session and s.course_id = x.course_id
   where x.status = 'registered' and x.emp_id = public.wcp_norm_emp(p_emp) and public.wcp_norm_name(x.name) = public.wcp_norm_name(coalesce(p_name, ''));
  return r;
end $$;

create function public.board_join(p_session text, p_emp text, p_name text, p_since text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; v text; out jsonb; a text;
begin
  if not exists (select 1 from public.sessions where session_id = p_session) then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這個單元'); end if;
  r := public.wcp_board_reg(p_session, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以參加'); end if;
  v := public.wcp_board_ver(p_session);
  if coalesce(p_since, '') = v then return jsonb_build_object('ok', true, 'version', v, 'unchanged', true); end if;
  out := public.wcp_board_screen(p_session);
  a := out #>> '{activity,activity_id}';
  return out || jsonb_build_object('ok', true, 'group_no', coalesce(r.group_no::text, ''),
    'mine', jsonb_build_object('option_index', (select option_index from public.activity_responses where activity_id = a and reg_id = r.reg_id and option_index is not null order by created_at desc limit 1),
      'texts', coalesce((select jsonb_agg(text order by created_at) from public.activity_responses where activity_id = a and reg_id = r.reg_id and text <> ''), '[]'::jsonb)));
end $$;

create function public.board_respond(p_session text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; a public.activities%rowtype; t text := trim(coalesce(p ->> 'text', '')); oi integer; v_prev text;
begin
  r := public.wcp_board_reg(p_session, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以參加'); end if;
  select * into a from public.activities where activity_id = p ->> 'activity_id' and session_id = p_session and status = 'live';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_LIVE', 'message', '這個活動已結束'); end if;
  if a.type in ('question', 'group_report') then
    if a.type = 'group_report' and r.group_no is null then return jsonb_build_object('ok', false, 'code', 'NO_GROUP', 'message', '等待承辦人分組'); end if;
    if t = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請輸入內容'); end if;
    if length(t) > (case when a.type = 'question' then 200 else 100 end) then
      return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', case when a.type = 'question' then '每則最多 200 字' else '每張最多 100 字' end); end if;
    insert into public.activity_responses (resp_id, activity_id, session_id, reg_id, group_no, text)
    values (a.activity_id || '-' || left(replace(gen_random_uuid()::text, '-', ''), 10), a.activity_id, p_session, r.reg_id, coalesce(r.group_no::text, ''), t);
  else
    begin oi := (p ->> 'option_index')::integer; exception when others then oi := null; end;
    if oi is null or oi < 0 or oi >= jsonb_array_length(a.options) then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請選擇一個選項'); end if;
    select resp_id into v_prev from public.activity_responses where activity_id = a.activity_id and reg_id = r.reg_id limit 1;
    if v_prev is not null and a.type = 'quiz' then return jsonb_build_object('ok', false, 'code', 'ALREADY_ANSWERED', 'message', '已作答，不能修改'); end if;
    if v_prev is not null then update public.activity_responses set option_index = oi, created_at = clock_timestamp() where resp_id = v_prev;  -- 投票可改，以最後一次為準
    else insert into public.activity_responses (resp_id, activity_id, session_id, reg_id, group_no, option_index)
         values (a.activity_id || '-' || left(replace(gen_random_uuid()::text, '-', ''), 10), a.activity_id, p_session, r.reg_id, coalesce(r.group_no::text, ''), oi); end if;
  end if;
  perform public.wcp_board_bump(p_session);
  return jsonb_build_object('ok', true);
end $$;

-- 承辦人：互動紀錄匯出
create function public.admin_lg_board_export(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('prompt', coalesce(nullif(a.prompt, ''), a.activity_id), 'type', a.type, 'at', public.wcp_tp(x.created_at),
      'emp_id', g.emp_id, 'name', g.name, 'group_no', x.group_no,
      'content', case when x.text <> '' then x.text when x.option_index is not null then a.options ->> x.option_index else '' end, 'hidden', x.is_hidden) order by a.sort_order, x.created_at)
    from public.activity_responses x join public.activities a on a.activity_id = x.activity_id join public.registrations g on g.reg_id = x.reg_id
   where x.session_id = p_session), '[]'::jsonb);
end $$;

revoke all on function public.wcp_board_bump(text), public.wcp_board_ver(text), public.wcp_board_sig(text, text, bigint), public.wcp_board_ctl(text, text),
  public.wcp_board_screen(text), public.wcp_board_reg(text, text, text) from public, anon, authenticated;
revoke all on function public.board_ticket(text, text), public.board_list(text, text), public.board_create(text, text, jsonb), public.board_set(text, text, text),
  public.board_flag(text, text, text, boolean), public.board_state(text, text, text), public.board_join(text, text, text, text), public.board_respond(text, text, text, jsonb) from public;
grant execute on function public.board_ticket(text, text), public.board_list(text, text), public.board_create(text, text, jsonb), public.board_set(text, text, text),
  public.board_flag(text, text, text, boolean), public.board_state(text, text, text), public.board_join(text, text, text, text), public.board_respond(text, text, text, jsonb) to anon, authenticated;
revoke all on function public.admin_lg_board_export(text) from public, anon;
grant execute on function public.admin_lg_board_export(text) to authenticated;
