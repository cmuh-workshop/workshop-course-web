/* 12/22 通用的「測試課程」：每門課都能複製成測試課程，資料庫層級隔離
   - courses.is_test：測試課程標記
   - 測試課程的所有信件改寄到承辦人（寄件信箱），同一種信 10 分鐘內只寄一封
   - 不出現在報名頁課程列表、不計入總覽統計與時數報表、不能匯出給 CFD
   - 建立時不複製任何報名者，改建虛構學員；講師清空，避免寄到真的講師
   - 清除測試資料（保留設定與虛構學員）、刪除測試課程；兩者都寫入稽核紀錄
   - 學員視角預覽：測試課程可取得虛構學員的一次性登入連結 */
alter table public.courses add column if not exists is_test boolean not null default false;

-- 寄信保護：測試課程的信一律改寄承辦人
create or replace function public.wcp_mail_test_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_cid text := new.course_id; v_to text;
begin
  if coalesce(v_cid, '') = '' and new.reg_id is not null then select course_id into v_cid from public.registrations where reg_id = new.reg_id; end if;
  if coalesce(v_cid, '') = '' or not exists (select 1 from public.courses where course_id = v_cid and is_test) then return new; end if;
  select nullif(lower(trim(sender)), '') into v_to from public.mail_settings where id = 1;
  if new.kind = 'test' and lower(new.to_email) = coalesce(v_to, '') then return new; end if;
  new.extra := coalesce(new.extra, '{}'::jsonb) || jsonb_build_object('test_course', v_cid, 'orig_to', new.to_email, 'cc', '');
  if v_to is null then
    new.status := 'skipped'; new.last_error := '測試課程：尚未設定寄件信箱，不寄出';
  elsif exists (select 1 from public.mail_queue q where q.course_id = v_cid and q.kind = new.kind and q.extra ? 'test_course'
                 and q.status <> 'skipped' and q.created_at > now() - interval '10 minutes') then
    new.to_email := v_to; new.status := 'skipped'; new.last_error := '測試課程：同一種信 10 分鐘內已寄一封給承辦人';
  else
    new.to_email := v_to; new.to_name := '（測試）' || coalesce(new.to_name, '');
  end if;
  if new.course_id = '' then new.course_id := v_cid; end if;
  return new;
end $$;
drop trigger if exists mail_test_guard on public.mail_queue;
create trigger mail_test_guard before insert on public.mail_queue for each row execute function public.wcp_mail_test_guard();
revoke all on function public.wcp_mail_test_guard() from public, anon, authenticated;

-- 報名頁的課程列表要排除的測試課程（只有編號）
create or replace function public.wcp_test_courses() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(course_id), '[]'::jsonb) from public.courses where is_test $$;
grant execute on function public.wcp_test_courses() to anon, authenticated;

-- 建立測試課程：複製設定與場次（保留日期，可再自行修改），不複製報名者，建立虛構學員
create or replace function public.admin_test_create(p_course text, p_n int default 8) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_id text; s public.sessions%rowtype; i int; v_reg text; v_o jsonb;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  if c.is_test then raise exception '這已經是測試課程'; end if;
  v_id := public.admin_next_course_id();
  v_o := c.osce;
  if v_o is not null then
    v_o := v_o - 'locked' - 'badges';
    v_o := jsonb_set(v_o, '{rooms}', coalesce((select jsonb_object_agg(k, v - 'key' || jsonb_build_object('fac', '測試 Facilitator')) from jsonb_each(v_o -> 'rooms') e(k, v)), '{}'::jsonb));
  end if;
  c.course_id := v_id; c.title := left('（測試）' || regexp_replace(c.title, '（複製）$', ''), 120); c.status := 'draft'; c.is_test := true;
  c.lecturers := '[]'::jsonb; c.elearning_course_no := ''; c.osce := v_o; c.created_by := lower(coalesce(auth.jwt() ->> 'email', ''));
  insert into public.courses select (c).*;
  for s in select * from public.sessions where course_id = p_course order by seq loop
    s.session_id := v_id || '-' || s.seq; s.course_id := v_id;
    insert into public.sessions select (s).*;
  end loop;
  perform set_config('wcp.no_mail', '1', true);  -- 建立虛構學員不寄報名成功信
  for i in 1 .. least(greatest(coalesce(p_n, 8), 2), 20) loop
    v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, status, source)
    values (v_reg, v_id, 'TEST' || lpad(i::text, 2, '0'), '測試學員' || i, '測試單位',
            public.wcp_job_of(case when i <= (coalesce(p_n, 8) + 1) / 2 then '醫師' else '護理' end),
            'test' || i || '@example.invalid', 'registered', 'test');
    insert into public.registration_sessions (reg_id, session_id) select v_reg, session_id from public.sessions where course_id = v_id;
  end loop;
  perform set_config('wcp.no_mail', '', true);
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'test.create', 'courses', v_id, jsonb_build_object('from', p_course, 'learners', least(greatest(coalesce(p_n, 8), 2), 20)));
  return jsonb_build_object('ok', true, 'course_id', v_id);
end $$;

-- 清除測試資料：保留設定、場次、分組與虛構學員
create or replace function public.admin_test_clear(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course and is_test) then raise exception '只有測試課程可以清除'; end if;
  delete from public.osce_forms where course_id = p_course;
  delete from public.osce_release where course_id = p_course;
  delete from public.osce_swaps where course_id = p_course;
  delete from public.attendance where course_id = p_course;
  delete from public.survey_responses where course_id = p_course;
  delete from public.pre_confirms where course_id = p_course;
  delete from public.activity_responses where reg_id in (select reg_id from public.registrations where course_id = p_course);
  delete from public.prereq_status where reg_id in (select reg_id from public.registrations where course_id = p_course);
  delete from public.cancel_requests where course_id = p_course;
  delete from public.reg_events where course_id = p_course;
  delete from public.login_links where reg_id in (select reg_id from public.registrations where course_id = p_course);
  delete from public.mail_queue where course_id = p_course or reg_id in (select reg_id from public.registrations where course_id = p_course);
  delete from public.notify_batches where course_id = p_course;
  delete from public.registrations where course_id = p_course and source <> 'test';
  update public.registrations set status = 'registered', waitlist_no = null where course_id = p_course and source = 'test';
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'test.clear', 'courses', p_course, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

-- 刪除測試課程（連同虛構學員與所有測試資料）
create or replace function public.admin_test_delete(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  perform public.admin_require();
  select title into v_title from public.courses where course_id = p_course and is_test;
  if not found then raise exception '只有測試課程可以用這個方式刪除'; end if;
  perform public.admin_test_clear(p_course);
  delete from public.login_links where reg_id in (select reg_id from public.registrations where course_id = p_course);
  delete from public.cfd_exports where course_id = p_course;
  delete from public.material_tickets where course_id = p_course;
  delete from public.reg_inquiries where course_id = p_course;
  delete from public.board_versions where session_id in (select session_id from public.sessions where course_id = p_course);
  delete from public.session_changes where session_id in (select session_id from public.sessions where course_id = p_course);
  delete from public.courses where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'test.delete', 'courses', p_course, jsonb_build_object('title', v_title));
  return jsonb_build_object('ok', true);
end $$;

-- 學員視角預覽：只限測試課程，取得虛構學員的一次性登入連結與個人 QR 金鑰
create or replace function public.admin_preview_who(p_course text, p_reg text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_tok text; out jsonb := '[]'::jsonb;
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course and is_test) then return '[]'::jsonb; end if;
  for r in select reg_id, name, status, osce_group, osce_pos, view_key from public.registrations where course_id = p_course and source = 'test' and (p_reg is null or reg_id = p_reg) order by emp_id loop
    v_tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    perform public.wcp_login_link_new(encode(sha256(convert_to(v_tok, 'UTF8')), 'hex'), r.reg_id);
    out := out || jsonb_build_object('reg_id', r.reg_id, 'name', r.name, 'status', r.status, 'g', r.osce_group, 'p', r.osce_pos, 'key', r.view_key, 'tok', v_tok);
  end loop;
  return out;
end $$;

revoke all on function public.admin_test_create(text, int), public.admin_test_clear(text), public.admin_test_delete(text), public.admin_preview_who(text, text) from public, anon;
grant execute on function public.admin_test_create(text, int), public.admin_test_clear(text), public.admin_test_delete(text), public.admin_preview_who(text, text) to authenticated;

-- 既有的測試課程 C2026-006（12/21 由臨床教練工作坊複製）補上標記並清空講師
update public.courses set is_test = true, lecturers = '[]'::jsonb,
  title = case when title like '（測試）%' then title else left('（測試）' || regexp_replace(title, '（複製）$', ''), 120) end
 where course_id = 'C2026-006' and exists (select 1 from public.registrations r where r.course_id = 'C2026-006' and r.emp_id like 'T90%');
update public.registrations set source = 'test', email = 'test' || right(emp_id, 1) || '@example.invalid'
 where course_id = 'C2026-006' and emp_id like 'T90%' and exists (select 1 from public.courses where course_id = 'C2026-006' and is_test);

create or replace function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'Asia/Taipei')::date;
begin
  perform public.admin_require();
  return jsonb_build_object(
    'today', v_day,
    -- 近 30 天每天的報名數（不含之後取消的）
    'daily', (select jsonb_agg(jsonb_build_object('d', g.d::date, 'n', coalesce(x.n, 0), 'c', coalesce(x.c, 0)) order by g.d)
              from generate_series(v_day - 29, v_day, interval '1 day') as g(d)
              left join (select (created_at at time zone 'Asia/Taipei')::date d, count(*) filter (where status <> 'cancelled') n,
                                count(*) filter (where status = 'cancelled') c
                           from public.registrations where course_id not in (select course_id from public.courses where is_test) and created_at >= (v_day - 29)::timestamp at time zone 'Asia/Taipei' group by 1) x on x.d = g.d::date),
    -- 接下來 45 天內有上課的課程
    'upcoming', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title, 'status', c.status,
                  'date', s.date, 'start_time', to_char(s.start_time, 'HH24:MI'), 'capacity', c.capacity,
                  'reg_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')),
                  'wait_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'))
                  order by s.date, s.start_time)
                from public.sessions s join public.courses c on c.course_id = s.course_id and not c.is_test
               where s.date between v_day and v_day + 45 and c.status <> 'cancelled'), '[]'::jsonb),
    -- 需要注意：快額滿、已額滿有候補、三天內截止、一週內開課還是草稿
    'alerts', coalesce((select jsonb_agg(a order by a ->> 'rank', a ->> 'title') from (
        select jsonb_build_object('rank', case when k.kind = 'draft_soon' then '1' when k.kind = 'closing' then '2' when k.kind = 'almost' then '3' else '4' end,
                 'kind', k.kind, 'course_id', k.course_id, 'title', k.title, 'text', k.text) a
        from (
          select 'almost' kind, c.course_id, c.title, '剩 ' || (c.capacity - n.reg) || ' 個名額（' || n.reg || '/' || c.capacity || '）' text
            from (select * from public.courses where not is_test) c cross join lateral (select count(*) reg from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')) n
           where c.status = 'open' and c.capacity > 0 and n.reg < c.capacity and c.capacity - n.reg <= greatest(3, ceil(c.capacity * 0.1))
          union all
          select 'waitlist', c.course_id, c.title, '已額滿，候補 ' || w.n || ' 人'
            from (select * from public.courses where not is_test) c cross join lateral (select count(*) n from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted') w
           where c.status in ('open', 'closed') and w.n > 0
          union all
          select 'closing', c.course_id, c.title, to_char(c.reg_close_at at time zone 'Asia/Taipei', 'FMMM/FMDD HH24:MI') || ' 截止報名'
            from public.courses c where not c.is_test and c.status = 'open' and c.reg_close_at between now() and now() + interval '3 days'
          union all
          select 'draft_soon', c.course_id, c.title, to_char(min(s.date), 'FMMM/FMDD') || ' 開課，還是草稿'
            from public.courses c join public.sessions s on s.course_id = c.course_id and not c.is_test
           where c.status = 'draft' and s.date between v_day and v_day + 7 group by c.course_id, c.title
        ) k) t), '[]'::jsonb));
end $$;

create or replace function public.admin_lg_hours(p_course text default null, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if p_course is null and (p_from is null or p_to is null) then raise exception '請選擇起訖日期'; end if;
  if p_from is not null and p_to is not null and p_from > p_to then raise exception '起日不能晚於迄日'; end if;
  return (
    with ss as (
      select s.*, c.title as course_title, c.course_type, c.mode, c.cert_category, c.cert_item, c.cert_hours, c.status as course_status,
             (select count(*) from public.sessions x where x.course_id = s.course_id) as n_units
        from public.sessions s join public.courses c on c.course_id = s.course_id
       where c.status <> 'draft' and not c.is_test
         and (case when p_course is not null then s.course_id = p_course else s.date between p_from and p_to end)
    ), rr as (
      select ss.session_id, r.reg_id, r.emp_id, r.name, r.unit, r.job_category, r.email, a.check_in_at, a.check_out_at,
             a.minutes_present, coalesce(a.qualified, false) as qualified, a.source,
             exists (select 1 from public.survey_responses v where v.session_id = ss.session_id and v.reg_id = r.reg_id) as survey_done
        from ss join public.registrations r on r.course_id = ss.course_id and r.status = 'registered'
        left join public.attendance a on a.att_id = ss.session_id || '|' || r.reg_id
       where public.wcp_in_unit(r.reg_id, ss.session_id)
    )
    select jsonb_build_object(
      'sessions', coalesce((select jsonb_agg(jsonb_build_object(
          'course_id', ss.course_id, 'course_title', ss.course_title, 'course_type', ss.course_type, 'mode', ss.mode,
          'cert_category', coalesce(ss.cert_category, ''), 'cert_item', coalesce(ss.cert_item, ''),
          'session_id', ss.session_id, 'seq', ss.seq, 'unit_label', case when ss.n_units > 1 then '第 ' || ss.seq || ' 單元' else '' end,
          'session_title', coalesce(ss.title, ''), 'date', coalesce(ss.date::text, ''),
          'time', coalesce(to_char(ss.start_time, 'HH24:MI'), '') || '–' || coalesce(to_char(ss.end_time, 'HH24:MI'), ''),
          'hours', coalesce(ss.hours, 0),
          'registered', (select count(*) from rr where rr.session_id = ss.session_id),
          'attended', (select count(*) from rr where rr.session_id = ss.session_id and rr.check_in_at is not null),
          'qualified', (select count(*) from rr where rr.session_id = ss.session_id and rr.qualified),
          'responses', (select count(*) from public.survey_responses v where v.session_id = ss.session_id),
          'satisfaction', (select round(avg((e.value #>> '{}')::numeric), 2)
              from public.survey_responses v, jsonb_each(v.answers) e
             where v.session_id = ss.session_id and jsonb_typeof(e.value) = 'number'
               and exists (select 1 from jsonb_array_elements(ss.survey_questions) q where q ->> 'id' = e.key and q ->> 'type' = 'scale')))
        order by ss.date nulls last, ss.course_id, ss.seq) from ss), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'emp_id', rr.emp_id, 'name', rr.name, 'unit', coalesce(rr.unit, ''), 'job_category', coalesce(rr.job_category, ''), 'email', coalesce(rr.email, ''),
          'session_id', rr.session_id, 'state', case when rr.check_in_at is null then 'absent' when rr.qualified then 'ok'
              when rr.check_out_at is not null or rr.source = 'teams' then 'not_ok' else 'in' end,
          'check_in', public.wcp_tp(rr.check_in_at), 'check_out', public.wcp_tp(rr.check_out_at),
          'minutes', coalesce(to_jsonb(rr.minutes_present), '""'::jsonb), 'qualified', rr.qualified,
          'earned', case when rr.qualified then coalesce(ss.hours, 0) else 0 end, 'survey_done', rr.survey_done)
        order by ss.date nulls last, ss.course_id, ss.seq, rr.emp_id) from rr join ss on ss.session_id = rr.session_id), '[]'::jsonb)));
end $$;

create or replace function public.admin_cfd_export(p_course text, p_only_new boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_by text := coalesce(auth.jwt() ->> 'email', '');
begin
  if exists (select 1 from public.courses where course_id = p_course and is_test) then raise exception '測試課程不匯出'; end if;
  perform public.admin_require();
  select coalesce(jsonb_agg(jsonb_build_object('emp_id', g.emp_id, 'name', g.name) order by g.created_at), '[]'::jsonb) into v
    from public.registrations g
   where g.course_id = p_course and g.status = 'registered'
     and (not p_only_new or not exists (select 1 from public.cfd_exports x where x.course_id = p_course and x.emp_id = g.emp_id));
  insert into public.cfd_exports (course_id, emp_id, exported_by)
  select p_course, e ->> 'emp_id', v_by from jsonb_array_elements(v) e
  on conflict (course_id, emp_id) do update set exported_at = now(), exported_by = excluded.exported_by;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'cfd.export', 'cfd_exports', p_course, null, jsonb_build_object('count', jsonb_array_length(v), 'only_new', p_only_new));
  return v;
end $$;
