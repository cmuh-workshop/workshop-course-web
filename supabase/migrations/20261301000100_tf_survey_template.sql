/* 師培問卷與時數規則（12/22）
   1. 範本 T2「師資培育課程課後問卷」：照 CFD 課程中心現行 21 題（行政安排／課程內容／講者整體表現／自我評量／整體滿意度）
   2. 課程可指定問卷範本（courses.survey_template_id）；開課表單依課程類型預設（面授、線上 → T2；工作坊 → 預設範本），承辦人可改
      套用規則：還沒有人填答、題目沒改過（第 1 版）的單元才換題目，已有填答的不動
   3. 承辦端時數（時數清冊、評鑑匯出、結案報告）：核給時數改為「出席達標且問卷已填」，並依認證時數換算（和學員端一致）
   當天截止的單元：系統本來就不會寄「課後問卷」與「問卷提醒」（寄信條件是下課後、截止前），不需修改。 */
insert into public.survey_templates (template_id, name, questions, is_default)
values ('T2', '師資培育課程課後問卷', $q$[{"id": "Q1", "section": "行政安排", "type": "single", "text": "您參與本課程的動機", "req": true, "opts": ["提升教學品質", "取得師培時數", "課程主題吸引", "自我成長", "部門指派", "其他"]}, {"id": "Q2", "section": "行政安排", "type": "scale", "text": "課程場地安排", "req": true, "labels": "satisfaction"}, {"id": "Q3", "section": "行政安排", "type": "scale", "text": "對上課環境的滿意度", "req": true, "labels": "satisfaction"}, {"id": "Q4", "section": "行政安排", "type": "scale", "text": "教材設備的運作", "req": true, "labels": "satisfaction"}, {"id": "Q5", "section": "行政安排", "type": "single", "text": "課程應該安排在星期幾比較合適", "req": true, "opts": ["週一", "週二", "週三", "週四", "週五", "週六"]}, {"id": "Q6", "section": "行政安排", "type": "single", "text": "課程應安排在哪個時段會比較合適", "req": true, "opts": ["8:00-12:00", "12:00-17:00", "17:00過後", "其他想法"]}, {"id": "Q7", "section": "行政安排", "type": "scale", "text": "對工作人員的服務品質", "req": true, "labels": "satisfaction"}, {"id": "Q8", "section": "課程內容", "type": "scale", "text": "課程的難易度適中", "req": true, "labels": "satisfaction"}, {"id": "Q9", "section": "課程內容", "type": "scale", "text": "課程內容具有實用性", "req": true, "labels": "satisfaction"}, {"id": "Q10", "section": "課程內容", "type": "scale", "text": "課程內容設計豐富且組織完善", "req": true, "labels": "satisfaction"}, {"id": "Q11", "section": "講者整體表現", "type": "scale", "text": "專業知識的能力", "req": true, "labels": "satisfaction"}, {"id": "Q12", "section": "講者整體表現", "type": "scale", "text": "授課時間的掌握", "req": true, "labels": "satisfaction"}, {"id": "Q13", "section": "講者整體表現", "type": "scale", "text": "授課技巧與表達能力", "req": true, "labels": "satisfaction"}, {"id": "Q14", "section": "講者整體表現", "type": "scale", "text": "授課時的教學態度", "req": true, "labels": "satisfaction"}, {"id": "Q15", "section": "講者整體表現", "type": "scale", "text": "對學員課程上問題解決能力", "req": true, "labels": "satisfaction"}, {"id": "Q16", "section": "自我評量", "type": "scale", "text": "我能清楚掌握今天課程的核心知識", "req": true}, {"id": "Q17", "section": "自我評量", "type": "scale", "text": "我認為課程內容符合我的需求", "req": true, "labels": "satisfaction"}, {"id": "Q18", "section": "自我評量", "type": "scale", "text": "我能操作或執行今天課程所教技能", "req": true}, {"id": "Q19", "section": "自我評量", "type": "scale", "text": "我能應用今天課程所教內容解決我所遇到的問題或工作任務", "req": true}, {"id": "Q20", "section": "整體滿意度", "type": "scale", "text": "對於課程的整體滿意度", "req": true, "labels": "satisfaction"}, {"id": "Q21", "section": "整體滿意度", "type": "textarea", "text": "其他意見或對本次課程安排建議", "req": false}]$q$::jsonb, false)
on conflict (template_id) do update set name = excluded.name, questions = excluded.questions, updated_at = now();

create or replace function public.admin_survey_templates() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('template_id', t.template_id, 'name', t.name, 'is_default', t.is_default,
           'count', jsonb_array_length(t.questions)) order by t.is_default desc, t.template_id) from public.survey_templates t), '[]'::jsonb);
end $$;
revoke all on function public.admin_survey_templates() from public, anon;
grant execute on function public.admin_survey_templates() to authenticated;

create or replace function public.wcp_apply_survey_template(p_course text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_q jsonb; v_n integer;
begin
  select t.questions into v_q from public.courses c join public.survey_templates t on t.template_id = c.survey_template_id where c.course_id = p_course;
  if v_q is null then return 0; end if;
  update public.sessions s set survey_questions = v_q
   where s.course_id = p_course and s.survey_version = 1 and s.survey_questions is distinct from v_q
     and not exists (select 1 from public.survey_responses v where v.session_id = s.session_id);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.wcp_apply_survey_template(text) from public, anon, authenticated;

create or replace function public.admin_lg_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id   text := nullif(trim(coalesce(p ->> 'course_id', '')), '');
  v_old  text[];
  v_s    jsonb;
  v_i    integer := 0;
  v_sid  text;
  v_max  integer;
  v_cap  integer;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception '請填課程名稱'; end if;
  if coalesce(trim(p ->> 'elearning_course_no'), '') !~ '^(\d{1,10})?$' then raise exception 'CFD 課程編號只能填數字'; end if;
  if coalesce(trim(p ->> 'elearning_course_no'), '') <> '' and exists (select 1 from public.courses x
       where x.elearning_course_no = trim(p ->> 'elearning_course_no') and not x.is_test and x.course_id is distinct from v_id) then
    raise exception 'CFD 課程編號 % 已用在課程 %', trim(p ->> 'elearning_course_no'),
      (select x.course_id from public.courses x where x.elearning_course_no = trim(p ->> 'elearning_course_no') and not x.is_test and x.course_id is distinct from v_id limit 1);
  end if;
  v_cap := case when coalesce(p ->> 'capacity', '') ~ '^\d+$' then (p ->> 'capacity')::integer else 0 end;
  if v_id is null then
    v_id := public.admin_next_course_id();
    insert into public.courses (course_id, title, created_by) values (v_id, trim(p ->> 'title'), coalesce(auth.jwt() ->> 'email', ''));
  elsif not exists (select 1 from public.courses where course_id = v_id) then
    raise exception '找不到課程：%', v_id;
  elsif exists (select 1 from public.courses where course_id = v_id and status = 'done') then
    raise exception '已結案的課程不能再修改';
  end if;
  update public.courses set
    title = trim(p ->> 'title'),
    host = case when p ->> 'host' in ('師培中心', '教師發展中心') then p ->> 'host' else host end,
    survey_template_id = case when p ? 'survey_template_id' and (p ->> 'survey_template_id' = '' or exists (select 1 from public.survey_templates t where t.template_id = p ->> 'survey_template_id')) then p ->> 'survey_template_id' else survey_template_id end,
    elearning_course_no = case when p ? 'elearning_course_no' then coalesce(trim(p ->> 'elearning_course_no'), '') else elearning_course_no end,
    description = coalesce(p ->> 'description', ''),
    course_type = coalesce(nullif(p ->> 'course_type', ''), course_type),
    mode = coalesce(nullif(p ->> 'mode', ''), 'onsite'),
    venue = coalesce(p ->> 'venue', ''),
    online_url = coalesce(p ->> 'online_url', ''),
    organizer_email = coalesce(p ->> 'organizer_email', ''),
    capacity = v_cap,
    waitlist_on = coalesce((p ->> 'waitlist_on')::boolean, false),
    reg_open_at = public.wcp_from_tp(p ->> 'reg_open_at'),
    reg_close_at = public.wcp_from_tp(p ->> 'reg_close_at'),
    audience_rule = coalesce(p -> 'audience_rule', audience_rule),
    preconfirm_on = coalesce((p ->> 'preconfirm_on')::boolean, false),
    presurvey_questions = case when jsonb_typeof(p -> 'presurvey_questions') = 'array' then p -> 'presurvey_questions' else null end,
    grouping_on = coalesce((p ->> 'grouping_on')::boolean, false),
    cert_template_id = coalesce(p ->> 'cert_template_id', ''),
    cert_category = coalesce(p ->> 'cert_category', ''),
    cert_item = case when coalesce(p ->> 'cert_category', '') = '' then '' else coalesce(p ->> 'cert_item', '') end,
    cert_hours = case when coalesce(p ->> 'cert_hours', '') ~ '^\d+(\.\d+)?$' then (p ->> 'cert_hours')::numeric end
  where course_id = v_id;

  -- 單元依位置就地更新（保留單元編號，報名、簽到都還掛在原單元），多的新增、少的刪除
  select coalesce(array_agg(session_id order by seq), '{}') into v_old from public.sessions where course_id = v_id;
  if exists (select 1 from public.registration_sessions rs
              where rs.session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :])
                and exists (select 1 from public.registrations r where r.reg_id = rs.reg_id and r.status <> 'cancelled')) then
    raise exception '已有報名的單元不能刪除';
  end if;
  delete from public.sessions where session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :]);
  update public.sessions set seq = seq + 1000 where course_id = v_id;   -- 先避開 (course_id, seq) 重複
  select coalesce(max(substring(session_id from '-(\d+)$')::integer), 0) into v_max from public.sessions where course_id = v_id;
  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_i := v_i + 1;
    if v_i <= cardinality(v_old) then v_sid := v_old[v_i];
    else
      v_max := v_max + 1; v_sid := v_id || '-' || v_max;
      insert into public.sessions (session_id, course_id, seq) values (v_sid, v_id, 1000 + v_i + 500);
    end if;
    update public.sessions set
      seq = v_i,
      title = coalesce(v_s ->> 'title', ''),
      date = case when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (v_s ->> 'date')::date end,
      start_time = case when coalesce(v_s ->> 'start_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'start_time')::time end,
      end_time = case when coalesce(v_s ->> 'end_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'end_time')::time end,
      hours = case when coalesce(v_s ->> 'hours', '') ~ '^\d+(\.\d+)?$' then (v_s ->> 'hours')::numeric end,
      lecturer_ids = case when jsonb_typeof(v_s -> 'lecturer_ids') = 'array' then v_s -> 'lecturer_ids' else '[]'::jsonb end,
      venue = coalesce(v_s ->> 'venue', ''),
      online_url = coalesce(v_s ->> 'online_url', ''),
      materials_due_at = public.wcp_from_tp(v_s ->> 'materials_due_at'),
      survey_due_at = case when survey_due_custom then survey_due_at
                           when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
                           then ((v_s ->> 'date')::date + 7 + time '23:59') at time zone 'Asia/Taipei' end
    where session_id = v_sid;
  end loop;
  perform public.wcp_sync_course_lecturers(v_id);
  perform public.wcp_apply_survey_template(v_id);
  return jsonb_build_object('course_id', v_id);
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
             (select count(*) from public.sessions x where x.course_id = s.course_id) as n_units,
             (select sum(x.hours) from public.sessions x where x.course_id = s.course_id) as planned_h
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
          'earned', case when rr.qualified and rr.survey_done then round(coalesce(ss.hours, 0) * case when coalesce(ss.cert_hours, 0) > 0 and coalesce(ss.planned_h, 0) > 0 then ss.cert_hours / ss.planned_h else 1 end, 2) else 0 end, 'survey_done', rr.survey_done)
        order by ss.date nulls last, ss.course_id, ss.seq, rr.emp_id) from rr join ss on ss.session_id = rr.session_id), '[]'::jsonb)));
end $$;
