-- 學習專區「出席確認」待辦改用承辦人設定的回覆期限（原本固定顯示「上課前」）
create or replace function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'pre_due', case when coalesce(c.preconfirm_on, false) then public.wcp_tp((public.wcp_pre_times(c)).due_at) else '' end,
    'cancel_mode', public.wcp_cancel_mode(c.audience_rule), 'cancel_deadline', public.wcp_tp(public.wcp_cancel_deadline(c.course_id)),
    'cancel_reason', coalesce(r.cancel_reason, ''), 'cancelled_at', public.wcp_tp(r.cancelled_at),
    'cancel_req', (select jsonb_build_object('id', q.req_id, 'status', q.status, 'at', public.wcp_tp(q.created_at), 'kind', q.kind, 'reply', q.reply, 'replied_at', public.wcp_tp(q.handled_at))
                    from public.cancel_requests q where q.reg_id = r.reg_id and q.status <> 'withdrawn' order by q.created_at desc limit 1),
    'pre_needed', coalesce(c.preconfirm_on, false) or (jsonb_typeof(c.presurvey_questions) = 'array' and jsonb_array_length(c.presurvey_questions) > 0),
    'pre', (select jsonb_build_object('attend', p.will_attend, 'at', public.wcp_tp(p.submitted_at)) from public.pre_confirms p where p.reg_id = r.reg_id),
    'cert_category', coalesce(c.cert_category, ''), 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'remind_days', (select case when s.enabled and s.token_enc <> '' then
                      (case when s.remind_d3 then '[3]'::jsonb else '[]'::jsonb end) || (case when s.remind_d1 then '[1]'::jsonb else '[]'::jsonb end)
                    else '[]'::jsonb end from public.mail_settings s where s.id = 1),
    'mail_sent_at', (select max(q.sent_at) from public.mail_queue q
                      where q.reg_id = r.reg_id and q.status = 'sent' and q.kind in ('reg_ok', 'waitlist', 'promoted')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue,
        'seq', s.seq, 'hours', coalesce(s.hours, 0),
        'check_in', public.wcp_tp(a.check_in_at), 'check_out', public.wcp_tp(a.check_out_at),
        'minutes', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'qualified', coalesce(a.qualified, false),
        'att_final', a.check_out_at is not null or a.source = 'teams' or coalesce(a.qualified, false),
        'survey_done', exists (select 1 from public.survey_responses v where v.session_id = s.session_id and v.reg_id = r.reg_id),
        'survey_open', public.wcp_tp(coalesce(s.survey_open_at, public.wcp_s_start(s))),
        'survey_due', public.wcp_tp(public.wcp_sv_due(s, a))) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
      left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id
      where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;
