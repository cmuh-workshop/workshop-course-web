/* 匯出分頁：時數清冊與評鑑匯出的資料來源
   admin_lg_hours(p_course, p_from, p_to)
   - p_course 有值：只看這門課（不限日期）；否則看 p_from～p_to 之間上課的單元（草稿課程不算）
   - rows：每位「已報名」學員在其報名單元各一列（未到也列出，時數 0）
   - sessions：每個單元的人數、出席、合格、問卷回收、滿意度平均（scale 題，1～5） */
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
       where c.status <> 'draft'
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

revoke all on function public.admin_lg_hours(text, date, date) from public, anon;
grant execute on function public.admin_lg_hours(text, date, date) to authenticated;
