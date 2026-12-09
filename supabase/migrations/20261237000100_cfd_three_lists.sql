/* 補充指示（12/9）：一次取得三份名單（list=all），各自整份取代
   - 「臨床教師」：少於 100 筆不更新
   - 「核心教師」、「臨床教練工作坊 facilitator」：0 筆，或比目前名單少一半以上，就不更新那一份（其他照常）
   - 三份都由系統同步，承辦人不能手動匯入或清空
   - 原本手動用的「核心教師」（0 人）改為同步名單；「臨床教練工作坊完訓名單」（手動、0 人）不再使用 */

alter table public.cfd_sync_log add column if not exists details jsonb;

create function public.wcp_cfd_sys(p_name text) returns boolean language sql immutable set search_path = '' as $$
  select p_name in ('臨床教師', '核心教師', '臨床教練工作坊 facilitator') $$;

-- 整份取代一份名單（含防呆）；回傳這份的結果
create function public.wcp_cfd_put(p_name text, p_rows jsonb, p_min int, p_half boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_before int; v_why text;
begin
  if jsonb_typeof(p_rows) <> 'array' then return jsonb_build_object('name', p_name, 'ok', false, 'rows', null, 'reason', '回傳資料沒有這份名單'); end if;
  select count(distinct public.wcp_norm_emp(x ->> 'emp_id')) into v_n from jsonb_array_elements(p_rows) x where public.wcp_norm_emp(x ->> 'emp_id') ~ '^[A-Za-z0-9]{2,20}$';
  select count(*) into v_before from public.screen_lists where list_name = p_name;
  if v_n = 0 then v_why := '0 筆，未更新';
  elsif v_n < p_min then v_why := '只有 ' || v_n || ' 筆，少於 ' || p_min || ' 筆，未更新';
  elsif p_half and v_before > 0 and v_n * 2 < v_before then v_why := '只有 ' || v_n || ' 筆，比目前 ' || v_before || ' 筆少了一半以上，未更新';
  end if;
  if v_why is not null then return jsonb_build_object('name', p_name, 'ok', false, 'rows', v_n, 'before', v_before, 'reason', v_why); end if;
  delete from public.screen_lists where list_name = p_name;
  insert into public.screen_lists (list_name, emp_id, name)
  select distinct p_name, public.wcp_norm_emp(x ->> 'emp_id'), '' from jsonb_array_elements(p_rows) x where public.wcp_norm_emp(x ->> 'emp_id') ~ '^[A-Za-z0-9]{2,20}$';
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values ('cfd-sync', 'screen_list.sync', 'screen_lists', p_name, jsonb_build_object('count', v_before), jsonb_build_object('count', v_n));
  return jsonb_build_object('name', p_name, 'ok', true, 'rows', v_n, 'before', v_before);
end $$;

-- 一次處理 list=all 的回傳；三份各自判斷，任一份失敗不影響其他份
create function public.wcp_cfd_sync_all(p jsonb, p_trigger text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a jsonb; b jsonb; c jsonb; d jsonb; v_ok boolean; v_err text; v_asof text := left(coalesce(p ->> 'data_as_of', p ->> 'valid_on', ''), 40);
begin
  a := public.wcp_cfd_put('臨床教師', p -> 'teachers', 100, false);
  b := public.wcp_cfd_put('核心教師', p -> 'core', 1, true);
  c := public.wcp_cfd_put('臨床教練工作坊 facilitator', p -> 'facilitators', 1, true);
  d := jsonb_build_array(a || jsonb_build_object('expected', p #> '{counts,teachers}'), b || jsonb_build_object('expected', p #> '{counts,core}'),
                         c || jsonb_build_object('expected', p #> '{counts,facilitators}'));
  v_ok := (a ->> 'ok')::boolean and (b ->> 'ok')::boolean and (c ->> 'ok')::boolean;
  select string_agg((x ->> 'name') || '：' || (x ->> 'reason'), '；') into v_err from jsonb_array_elements(d) x where not (x ->> 'ok')::boolean;
  perform public.wcp_cfd_log2(v_ok, d, coalesce(v_err, ''), p_trigger, v_asof);
  return jsonb_build_object('ok', v_ok, 'lists', d);
end $$;

create function public.wcp_cfd_log2(p_ok boolean, p_details jsonb, p_err text, p_trigger text, p_as_of text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_last_ok text := (select value ->> 'last_ok' from public.app_settings where key = 'cfd_sync_status');
begin
  insert into public.cfd_sync_log (trigger, ok, rows, error, data_as_of, details)
  values (coalesce(nullif(p_trigger, ''), 'cron'), p_ok, (select sum((x ->> 'rows')::int) from jsonb_array_elements(coalesce(p_details, '[]'::jsonb)) x where (x ->> 'ok')::boolean),
          left(coalesce(p_err, ''), 300), left(coalesce(p_as_of, ''), 40), p_details);
  delete from public.cfd_sync_log where at < now() - interval '180 days';
  insert into public.app_settings (key, value, updated_at) values ('cfd_sync_status',
    jsonb_build_object('at', public.wcp_tp(now()), 'ok', p_ok, 'error', left(coalesce(p_err, ''), 300), 'data_as_of', coalesce(p_as_of, ''), 'trigger', p_trigger,
      'lists', coalesce(p_details, '[]'::jsonb),
      'last_ok', case when p_details is not null and exists (select 1 from jsonb_array_elements(p_details) x where (x ->> 'ok')::boolean) then public.wcp_tp(now()) else v_last_ok end), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- 呼叫失敗（金鑰、連線、格式）時的紀錄：沿用 wcp_cfd_log，但保留上次成功時間與各名單結果
create or replace function public.wcp_cfd_log(p_ok boolean, p_rows int, p_err text, p_trigger text, p_as_of text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev jsonb := coalesce((select value from public.app_settings where key = 'cfd_sync_status'), '{}'::jsonb);
begin
  insert into public.cfd_sync_log (trigger, ok, rows, error, data_as_of) values (coalesce(nullif(p_trigger, ''), 'cron'), p_ok, p_rows, left(coalesce(p_err, ''), 300), left(coalesce(p_as_of, ''), 40));
  delete from public.cfd_sync_log where at < now() - interval '180 days';
  insert into public.app_settings (key, value, updated_at) values ('cfd_sync_status',
    v_prev || jsonb_build_object('at', public.wcp_tp(now()), 'ok', p_ok, 'error', left(coalesce(p_err, ''), 300), 'trigger', p_trigger), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

revoke all on function public.wcp_cfd_sys(text), public.wcp_cfd_put(text, jsonb, int, boolean), public.wcp_cfd_sync_all(jsonb, text),
  public.wcp_cfd_log2(boolean, jsonb, text, text, text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.wcp_cfd_sync_all(jsonb, text) to service_role';
  end if;
end $$;

create or replace function public.admin_lg_cfd_sync_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select value from public.app_settings where key = 'cfd_sync_status'), '{}'::jsonb)
    || jsonb_build_object('count', (select count(*) from public.screen_lists where list_name = '臨床教師'),
         'counts', jsonb_build_object('臨床教師', (select count(*) from public.screen_lists where list_name = '臨床教師'),
                                      '核心教師', (select count(*) from public.screen_lists where list_name = '核心教師'),
                                      '臨床教練工作坊 facilitator', (select count(*) from public.screen_lists where list_name = '臨床教練工作坊 facilitator')),
         'log', coalesce((select jsonb_agg(jsonb_build_object('at', public.wcp_tp(at), 'trigger', trigger, 'ok', ok, 'rows', rows, 'error', error, 'details', details) order by at desc)
                            from (select * from public.cfd_sync_log order by at desc limit 10) z), '[]'::jsonb));
end $$;

/* ---------- 三份都不能手動匯入或清空 ---------- */
create or replace function public.admin_lg_screen_list_import(p_name text, p_rows jsonb, p_replace boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text := trim(coalesce(p_name, '')); x jsonb; v_emp text; v_add int := 0; v_skip int := 0; v_before int;
begin
  perform public.admin_require();
  if public.wcp_cfd_sys(v_name) then raise exception '「%」名單每天由臨床教師認證系統自動同步，不能手動匯入', v_name; end if;
  if char_length(v_name) not between 1 and 40 then raise exception '名單名稱有誤：請填 1–40 個字'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception '名單資料有誤'; end if;
  select count(*) into v_before from public.screen_lists where list_name = v_name;
  if p_replace then delete from public.screen_lists where list_name = v_name; end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    v_emp := public.wcp_norm_emp(x ->> 'emp_id');
    if v_emp = '' or v_emp !~ '^[A-Za-z0-9]{2,20}$' then v_skip := v_skip + 1; continue; end if;
    insert into public.screen_lists (list_name, emp_id, name) values (v_name, v_emp, left(trim(coalesce(x ->> 'name', '')), 40))
      on conflict (list_name, emp_id) do update set name = case when excluded.name <> '' then excluded.name else public.screen_lists.name end;
    v_add := v_add + 1;
  end loop;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'screen_list.import', 'screen_lists', v_name,
          jsonb_build_object('count', v_before), jsonb_build_object('rows', v_add, 'skipped', v_skip, 'replace', p_replace,
            'count', (select count(*) from public.screen_lists where list_name = v_name)));
  return jsonb_build_object('name', v_name, 'rows', v_add, 'skipped', v_skip, 'count', (select count(*) from public.screen_lists where list_name = v_name));
end $$;

create or replace function public.admin_lg_screen_list_clear(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.admin_require();
  if public.wcp_cfd_sys(p_name) then raise exception '「%」名單每天由臨床教師認證系統自動同步，不能手動清空', p_name; end if;
  delete from public.screen_lists where list_name = p_name;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'screen_list.clear', 'screen_lists', p_name, jsonb_build_object('count', v_n), null);
  return jsonb_build_object('name', p_name, 'deleted', v_n);
end $$;

/* ---------- 舊的手動名單：清掉（兩份都是 0 人）；C2026-005（1/30 臨床教練工作坊）改用同步名單 ----------
   使用者 12/9 指示「排除原本所設定的，利用補充指示重新設定」：
   排除「核心教師」與「臨床教練工作坊 facilitator」；不再用手動的完訓名單與課名關鍵字；醫師／醫事分流照舊 */
delete from public.screen_lists where list_name in ('核心教師', '臨床教練工作坊完訓名單');
with u as (
  update public.courses c set audience_rule = (coalesce(c.audience_rule, '{}'::jsonb) - 'exclude_completed')
      || jsonb_build_object('exclude_lists', jsonb_build_array('核心教師', '臨床教練工作坊 facilitator')), updated_at = now()
   where c.course_id = 'C2026-005' and c.title like '%臨床教練工作坊%'
  returning c.course_id, c.audience_rule)
insert into public.audit_log (actor, action, table_name, record_id, after)
select 'migration 20261237000100', 'course.screen_rule', 'courses', course_id, audience_rule from u;

/* ---------- 公開課程清單：加上排除名單名稱（報名頁「報名對象」顯示「…除外」）---------- */
create or replace function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c order by c->>'first_date' nulls last, c->>'course_id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'course_id', co.course_id, 'title', co.title, 'description', co.description,
      'course_type', co.course_type, 'mode', co.mode, 'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', case when q.info is not null
          then greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0) + greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)
          else co.capacity - (select count(*) from public.registrations r where r.course_id = co.course_id and r.status in ('registered', 'pending')) end,
      'quota', case when q.info is not null then jsonb_build_object(
          'doctor', jsonb_build_object('cap', q.info -> 'doctor' -> 'cap', 'left', greatest((q.info -> 'doctor' ->> 'cap')::int - (q.info -> 'doctor' ->> 'taken')::int, 0)),
          'medical', jsonb_build_object('cap', q.info -> 'medical' -> 'cap', 'left', greatest((q.info -> 'medical' ->> 'cap')::int - (q.info -> 'medical' ->> 'taken')::int, 0)),
          'screened', (q.info ->> 'exclude_completed') <> '' or jsonb_array_length(q.info -> 'exclude_lists') > 0) end,
      'exclude_lists', case when jsonb_typeof(co.audience_rule -> 'exclude_lists') = 'array' then co.audience_rule -> 'exclude_lists' else '[]'::jsonb end,
      'allow_lists', case when jsonb_typeof(co.audience_rule -> 'allow_lists') = 'array' then co.audience_rule -> 'allow_lists' else '[]'::jsonb end,
      'waitlist_on', co.waitlist_on, 'reg_open_at', co.reg_open_at, 'reg_close_at', co.reg_close_at, 'status', co.status,
      'cert_category', co.cert_category, 'cert_item', co.cert_item, 'cert_hours', co.cert_hours,
      'lecturers', co.lecturers,
      'window', case
        when co.status in ('running', 'done') then 'closed'
        when co.reg_open_at is not null and now() < co.reg_open_at then 'not_open'
        when co.status = 'closed' or (co.reg_close_at is not null and now() >= co.reg_close_at) then 'closed'
        else 'open' end,
      'first_date', (select min(s.date) from public.sessions s where s.course_id = co.course_id),
      'sessions', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'session_id', s.session_id, 'seq', s.seq, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'hours', s.hours, 'venue', s.venue) order by s.date, s.seq)
        from public.sessions s where s.course_id = co.course_id), '[]'::jsonb)
    ) as c
    from public.courses co
    cross join lateral (select public.wcp_quota_info(co) as info) q
    where co.status in ('open', 'closed', 'running')
  ) x;
$$;

