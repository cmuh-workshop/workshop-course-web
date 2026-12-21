-- 出席紀錄也帶職類（與學員報名名單相同），供依醫師／醫事分組顯示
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
        'online', s.online_url <> '' or c.mode in ('online', 'hybrid')) order by s.seq) from public.sessions s where s.course_id = p_course), '[]'::jsonb),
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
