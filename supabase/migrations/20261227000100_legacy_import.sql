/* 舊系統（Apps Script 試算表）資料搬家：承辦人在總控台按「從舊系統匯入」，瀏覽器讀舊試算表各分頁後送進來。
   - 可重複執行：已存在的不重複建立；新搬入課程的報名會依舊系統最新狀態更新
   - 新平台已有的課程（例如 C2026-002）：課程與報名保留新平台版本，其餘資料依員工代號對到新平台的報名
   - 單元編號改成新平台格式（課程-序號）；講師依姓名對到新平台講師，沒有就新增（專屬連結會換新）
   - 不寄任何通知信 */
create function public.wcp_imp_json(t text) returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(trim(t), '') = '' then return null; end if;
  return t::jsonb;
exception when others then return null;
end $$;
create function public.wcp_imp_bool(t text) returns boolean language sql immutable set search_path = '' as $$
  select upper(trim(coalesce(t, ''))) in ('TRUE', '1', 'YES', '是') $$;
create function public.wcp_imp_num(t text) returns numeric language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(trim(t), '') = '' then return null; end if;
  return trim(t)::numeric;
exception when others then return null;
end $$;

create function public.admin_lg_legacy_import(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; v_ins boolean; v_new text[] := '{}'; v_cid text; v_lid text; v_n int; v_sid text; v_rid text; v_qs jsonb;
  cnt jsonb := '{}'::jsonb; skipped jsonb := '[]'::jsonb;
  k_courses int := 0; k_sessions int := 0; k_lec int := 0; k_regs int := 0; k_regs_upd int := 0; k_att int := 0; k_sv int := 0; k_pre int := 0; k_prep int := 0; k_mat int := 0; k_rep int := 0;
begin
  perform public.admin_require();
  perform set_config('wcp.no_mail', '1', true);
  create temp table if not exists imp_lec (old text primary key, new text) on commit drop;
  create temp table if not exists imp_ses (old text primary key, new text, course_id text) on commit drop;
  create temp table if not exists imp_reg (old text primary key, new text) on commit drop;
  truncate imp_lec, imp_ses, imp_reg;

  -- 講師：依姓名對應，沒有就新增
  for x in select * from jsonb_array_elements(coalesce(p -> 'lecturers', '[]'::jsonb)) loop
    if trim(coalesce(x ->> 'name', '')) = '' then continue; end if;
    select lecturer_id into v_lid from public.lecturers where trim(name) = trim(x ->> 'name') order by lecturer_id limit 1;
    if v_lid is null then
      select 'L' || lpad((coalesce(max(substring(lecturer_id from '^L(\d+)$')::int), 0) + 1)::text, 3, '0') into v_lid from public.lecturers;
      insert into public.lecturers (lecturer_id, name, email, title, unit)
      values (v_lid, trim(x ->> 'name'), coalesce(x ->> 'email', ''), coalesce(x ->> 'title', ''), coalesce(x ->> 'unit', ''));
      k_lec := k_lec + 1;
    elsif coalesce(x ->> 'email', '') <> '' then
      update public.lecturers set email = x ->> 'email' where lecturer_id = v_lid and coalesce(email, '') = '';
    end if;
    insert into imp_lec values (x ->> 'lecturer_id', v_lid) on conflict (old) do nothing;
    v_lid := null;
  end loop;

  -- 課程：新平台沒有的才建立
  for x in select * from jsonb_array_elements(coalesce(p -> 'courses', '[]'::jsonb)) loop
    v_cid := trim(coalesce(x ->> 'course_id', ''));
    if v_cid = '' then continue; end if;
    if exists (select 1 from public.courses where course_id = v_cid) then
      skipped := skipped || jsonb_build_object('course_id', v_cid, 'title', x ->> 'title', 'reason',
        case when exists (select 1 from public.courses where course_id = v_cid and created_by = 'legacy-import') then '先前已搬過，這次只更新報名狀態與新增的資料'
             else '新平台已有這門課，保留新平台的課程與報名，其餘資料依員工代號對應' end);
      continue;
    end if;
    insert into public.courses (course_id, title, description, course_type, mode, venue, online_url, organizer_email, capacity, waitlist_on,
      reg_open_at, reg_close_at, audience_rule, preconfirm_on, presurvey_questions, grouping_on, survey_due_at, status,
      cert_category, cert_item, cert_hours, prep_questions, prep_questions_by, created_by, created_at)
    values (v_cid, coalesce(x ->> 'title', ''), coalesce(x ->> 'description', ''),
      case when x ->> 'course_type' in ('lecture', 'online', 'workshop') then x ->> 'course_type' else 'workshop' end,
      case when x ->> 'mode' in ('onsite', 'online', 'async', 'hybrid') then x ->> 'mode' else 'onsite' end,
      coalesce(x ->> 'venue', ''), coalesce(x ->> 'online_url', ''), coalesce(x ->> 'organizer_email', ''),
      greatest(coalesce(public.wcp_imp_num(x ->> 'capacity'), 0), 0)::int, public.wcp_imp_bool(x ->> 'waitlist_on'),
      public.wcp_from_tp(x ->> 'reg_open_at'), public.wcp_from_tp(x ->> 'reg_close_at'), public.wcp_imp_json(x ->> 'audience_rule'),
      public.wcp_imp_bool(x ->> 'preconfirm_on'), public.wcp_imp_json(x ->> 'presurvey_questions'), public.wcp_imp_bool(x ->> 'grouping_on'),
      public.wcp_from_tp(x ->> 'survey_due_at'),
      case when x ->> 'status' in ('draft', 'open', 'closed', 'running', 'done', 'cancelled') then x ->> 'status' else 'closed' end,
      case when x ->> 'cert_category' in ('teaching', 'general') then x ->> 'cert_category' else '' end, coalesce(x ->> 'cert_item', ''),
      public.wcp_imp_num(x ->> 'cert_hours'), public.wcp_imp_json(x ->> 'prep_questions'), public.wcp_imp_json(x ->> 'prep_questions_by'),
      'legacy-import', coalesce(public.wcp_from_tp(x ->> 'created_at'), now()));
    v_new := v_new || v_cid; k_courses := k_courses + 1;
  end loop;

  -- 單元：新課程建立（編號改成 課程-序號）；已有的課程依序號對應
  for x in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_cid := x ->> 'course_id'; v_n := coalesce(public.wcp_imp_num(x ->> 'seq'), 1)::int;
    if not exists (select 1 from public.courses where course_id = v_cid) then continue; end if;
    v_sid := v_cid || '-' || v_n;
    if v_cid = any(v_new) then
      v_qs := coalesce(public.wcp_imp_json(x ->> 'survey_questions'), public.wcp_imp_json((select e ->> 'survey_questions' from jsonb_array_elements(p -> 'courses') e where e ->> 'course_id' = v_cid)));
      insert into public.sessions (session_id, course_id, seq, title, date, start_time, end_time, hours, venue, online_url, materials_due_at, recording_url,
        survey_due_at, lecturer_ids, survey_questions, survey_version, survey_history)
      values (v_sid, v_cid, v_n, coalesce(x ->> 'title', ''), nullif(x ->> 'date', '')::date, nullif(x ->> 'start_time', '')::time, nullif(x ->> 'end_time', '')::time,
        public.wcp_imp_num(x ->> 'hours'), coalesce(x ->> 'venue', ''), coalesce(x ->> 'online_url', ''), public.wcp_from_tp(x ->> 'materials_due_at'),
        coalesce(x ->> 'recording_url', ''), public.wcp_from_tp(x ->> 'survey_due_at'),
        coalesce((select jsonb_agg(m.new order by o) from jsonb_array_elements_text(coalesce(public.wcp_imp_json(x ->> 'lecturer_ids'), '[]'::jsonb)) with ordinality as t(l, o)
                  join imp_lec m on m.old = l), '[]'::jsonb),
        case when jsonb_typeof(v_qs) = 'array' and jsonb_array_length(v_qs) > 0 then v_qs end,
        coalesce(public.wcp_imp_num(x ->> 'survey_version'), 1)::int, coalesce(public.wcp_imp_json(x ->> 'survey_history'), '{}'::jsonb))
      on conflict (session_id) do nothing;
      k_sessions := k_sessions + 1;
    end if;
    if exists (select 1 from public.sessions where session_id = v_sid) then insert into imp_ses values (x ->> 'session_id', v_sid, v_cid) on conflict (old) do nothing; end if;
  end loop;
  -- 講師名單整理到課程（報名頁顯示）
  perform public.wcp_sync_course_lecturers(c) from unnest(v_new) c;

  -- 報名：新課程搬入（保留舊報名編號）；已有的課程依員工代號對到新平台的報名
  for x in select * from jsonb_array_elements(coalesce(p -> 'registrations', '[]'::jsonb)) loop
    v_cid := x ->> 'course_id';
    if not exists (select 1 from public.courses where course_id = v_cid) then continue; end if;
    if v_cid = any(v_new) or exists (select 1 from public.registrations where reg_id = x ->> 'reg_id' and source like 'legacy%') then
      insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, alt_email, status, source, waitlist_no, group_no, meal, needs,
        created_at, cancelled_at, cancel_reason)
      values (x ->> 'reg_id', v_cid, public.wcp_norm_emp(x ->> 'emp_id'), coalesce(x ->> 'name', ''), coalesce(x ->> 'unit', ''), coalesce(x ->> 'job_category', ''),
        lower(coalesce(x ->> 'email', '')), lower(coalesce(x ->> 'alt_email', '')),
        case when x ->> 'status' in ('registered', 'waitlisted', 'pending', 'cancelled') then x ->> 'status' else 'registered' end,
        'legacy-' || coalesce(nullif(x ->> 'source', ''), 'import'), public.wcp_imp_num(x ->> 'waitlist_no')::int, public.wcp_imp_num(x ->> 'group_no')::int,
        coalesce(x ->> 'meal', ''), coalesce(x ->> 'needs', ''), coalesce(public.wcp_from_tp(x ->> 'created_at'), now()),
        public.wcp_from_tp(x ->> 'cancelled_at'), coalesce(x ->> 'cancel_reason', ''))
      on conflict (reg_id) do update set status = excluded.status, waitlist_no = excluded.waitlist_no, group_no = excluded.group_no,
        cancelled_at = excluded.cancelled_at, cancel_reason = excluded.cancel_reason, email = excluded.email, alt_email = excluded.alt_email,
        unit = excluded.unit, job_category = excluded.job_category
      where public.registrations.source like 'legacy%'
      returning (xmax = 0) into v_ins;
      if v_ins then k_regs := k_regs + 1; elsif v_ins is not null then k_regs_upd := k_regs_upd + 1; end if;
      v_ins := null;
      delete from public.registration_sessions where reg_id = x ->> 'reg_id';
      insert into public.registration_sessions (reg_id, session_id)
      select x ->> 'reg_id', m.new from jsonb_array_elements_text(coalesce(public.wcp_imp_json(x ->> 'session_ids'), '[]'::jsonb)) s join imp_ses m on m.old = s
      on conflict do nothing;
      insert into imp_reg values (x ->> 'reg_id', x ->> 'reg_id') on conflict (old) do nothing;
    else
      select reg_id into v_rid from public.registrations where course_id = v_cid and emp_id = public.wcp_norm_emp(x ->> 'emp_id')
       order by (status = 'registered') desc, created_at desc limit 1;
      if v_rid is not null then insert into imp_reg values (x ->> 'reg_id', v_rid) on conflict (old) do nothing; end if;
      v_rid := null;
    end if;
  end loop;

  -- 出席
  for x in select * from jsonb_array_elements(coalesce(p -> 'attendance', '[]'::jsonb)) loop
    select new into v_sid from imp_ses where old = x ->> 'session_id';
    select new into v_rid from imp_reg where old = x ->> 'reg_id';
    if v_sid is null or v_rid is null then v_sid := null; v_rid := null; continue; end if;
    insert into public.attendance (att_id, course_id, session_id, reg_id, check_in_at, check_in_by, check_out_at, check_out_by, check_out_note, minutes_present, qualified, source, survey_reopen_until)
    values (v_sid || '|' || v_rid, (select course_id from public.sessions where session_id = v_sid), v_sid, v_rid, public.wcp_from_tp(x ->> 'check_in_at'), coalesce(x ->> 'check_in_by', ''),
      public.wcp_from_tp(x ->> 'check_out_at'), coalesce(x ->> 'check_out_by', ''), coalesce(x ->> 'check_out_note', ''), public.wcp_imp_num(x ->> 'minutes_present')::int,
      public.wcp_imp_bool(x ->> 'qualified'), case when x ->> 'source' in ('qr', 'walkin', 'manual', 'teams', 'video') then x ->> 'source' else 'manual' end,
      public.wcp_from_tp(x ->> 'survey_reopen_until'))
    on conflict (att_id) do nothing;
    get diagnostics v_n = row_count; k_att := k_att + v_n; v_sid := null; v_rid := null;
  end loop;

  -- 課後問卷
  for x in select * from jsonb_array_elements(coalesce(p -> 'survey_responses', '[]'::jsonb)) loop
    select new into v_sid from imp_ses where old = x ->> 'session_id';
    select new into v_rid from imp_reg where old = x ->> 'reg_id';
    if v_sid is null or v_rid is null then v_sid := null; v_rid := null; continue; end if;
    insert into public.survey_responses (response_id, course_id, session_id, reg_id, survey_version, answers, tags, submitted_at)
    values (v_sid || '|' || v_rid, (select course_id from public.sessions where session_id = v_sid), v_sid, v_rid, coalesce(public.wcp_imp_num(x ->> 'survey_version'), 1)::int,
      coalesce(public.wcp_imp_json(x ->> 'answers'), '{}'::jsonb), coalesce(public.wcp_imp_json(x ->> 'tags'), '{}'::jsonb), coalesce(public.wcp_from_tp(x ->> 'submitted_at'), now()))
    on conflict (response_id) do nothing;
    get diagnostics v_n = row_count; k_sv := k_sv + v_n; v_sid := null; v_rid := null;
  end loop;

  -- 學員課前確認單
  for x in select * from jsonb_array_elements(coalesce(p -> 'pre_confirms', '[]'::jsonb)) loop
    select new into v_rid from imp_reg where old = x ->> 'reg_id';
    if v_rid is null then continue; end if;
    insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at)
    values (v_rid, (select course_id from public.registrations where reg_id = v_rid), public.wcp_imp_bool(x ->> 'will_attend'),
      coalesce(public.wcp_imp_json(x ->> 'answers'), '{}'::jsonb), coalesce(public.wcp_from_tp(x ->> 'submitted_at'), now()))
    on conflict (reg_id) do nothing;
    get diagnostics v_n = row_count; k_pre := k_pre + v_n; v_rid := null;
  end loop;

  -- 講師課前確認、課後回覆
  for x in select * from jsonb_array_elements(coalesce(p -> 'lecturer_prep', '[]'::jsonb)) loop
    select new into v_lid from imp_lec where old = x ->> 'lecturer_id';
    if v_lid is null or not exists (select 1 from public.courses where course_id = x ->> 'course_id') then v_lid := null; continue; end if;
    insert into public.lecturer_prep (course_id, lecturer_id, answers, submitted_at)
    values (x ->> 'course_id', v_lid, coalesce(public.wcp_imp_json(x ->> 'answers'), '{}'::jsonb), coalesce(public.wcp_from_tp(x ->> 'submitted_at'), now()))
    on conflict (course_id, lecturer_id) do nothing;
    get diagnostics v_n = row_count; k_prep := k_prep + v_n; v_lid := null;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p -> 'lecturer_replies', '[]'::jsonb)) loop
    select new into v_lid from imp_lec where old = x ->> 'lecturer_id';
    if v_lid is null or not exists (select 1 from public.courses where course_id = x ->> 'course_id') or coalesce(x ->> 'text', '') = '' then v_lid := null; continue; end if;
    insert into public.lecturer_replies (course_id, lecturer_id, text, submitted_at)
    values (x ->> 'course_id', v_lid, x ->> 'text', coalesce(public.wcp_from_tp(x ->> 'submitted_at'), now()))
    on conflict (course_id, lecturer_id) do nothing;
    get diagnostics v_n = row_count; k_rep := k_rep + v_n; v_lid := null;
  end loop;

  -- 講義（舊系統存在 Google 雲端的連結照用）
  for x in select * from jsonb_array_elements(coalesce(p -> 'materials', '[]'::jsonb)) loop
    select new into v_sid from imp_ses where old = x ->> 'session_id';
    if v_sid is null or coalesce(x ->> 'file_url', '') = '' then v_sid := null; continue; end if;
    insert into public.materials (material_id, course_id, session_id, title, url, kind, visible_phase, uploaded_by, uploaded_at)
    values (x ->> 'material_id', (select course_id from public.sessions where session_id = v_sid), v_sid, coalesce(nullif(x ->> 'title', ''), '講義'), x ->> 'file_url',
      case when x ->> 'kind' in ('file', 'link', 'video') then x ->> 'kind' else 'link' end,
      case when x ->> 'visible_phase' = 'after' then 'after' else 'before' end,
      coalesce((select new from imp_lec where old = x ->> 'uploaded_by'), ''), coalesce(public.wcp_from_tp(x ->> 'uploaded_at'), now()))
    on conflict (material_id) do nothing;
    get diagnostics v_n = row_count; k_mat := k_mat + v_n; v_sid := null;
  end loop;

  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'legacy.import', '', '', jsonb_build_object('courses', v_new, 'registrations', k_regs, 'attendance', k_att, 'survey', k_sv));
  return jsonb_build_object('courses', k_courses, 'new_courses', to_jsonb(v_new), 'sessions', k_sessions, 'lecturers', k_lec,
    'registrations', k_regs, 'registrations_updated', k_regs_upd, 'attendance', k_att, 'survey_responses', k_sv, 'pre_confirms', k_pre,
    'lecturer_prep', k_prep, 'lecturer_replies', k_rep, 'materials', k_mat, 'skipped', skipped);
end $$;
revoke all on function public.wcp_imp_json(text), public.wcp_imp_bool(text), public.wcp_imp_num(text) from public, anon, authenticated;
revoke all on function public.admin_lg_legacy_import(jsonb) from public, anon;
grant execute on function public.admin_lg_legacy_import(jsonb) to authenticated;

/* 刪除【測試】課程（使用者 12/8 指示）：DEMO-001～004 與其單元、報名 */
delete from public.courses where course_id in ('DEMO-001', 'DEMO-002', 'DEMO-003', 'DEMO-004') and title like '【測試】%';
