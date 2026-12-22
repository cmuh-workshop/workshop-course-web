-- 師培問卷範本、時數規則（達標且問卷已填）、當天截止不寄問卷信
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare c text; s1 text; s2 text; r1 jsonb; r2 jsonb; ss public.sessions; reg public.registrations; h jsonb; t0 timestamptz; n int;
begin
  assert (select jsonb_array_length(questions) from public.survey_templates where template_id = 'T2') = 21, '師培問卷 21 題';
  c := public.admin_lg_save(jsonb_build_object('title', 'CI 月份師培', 'course_type', 'lecture', 'survey_template_id', 'T2', 'capacity', '10', 'waitlist_on', true,
        'cert_category', 'teaching', 'cert_item', '進階－教師教學經驗分享', 'cert_hours', '2',
        'sessions', jsonb_build_array(jsonb_build_object('date', (current_date - 1)::text, 'start_time', '17:30', 'end_time', '19:00', 'hours', '1.5')))) ->> 'course_id';
  select session_id into s1 from public.sessions where course_id = c;
  assert (select survey_questions -> 0 ->> 'id' from public.sessions where session_id = s1) = 'Q1', '新單元套用師培問卷';
  assert (select survey_template_id from public.courses where course_id = c) = 'T2', '範本存起來';
  -- 時數：達標＋問卷才核給，且依認證時數換算（1.5 小時課認證 2 小時）
  update public.courses set status = 'open' where course_id = c;
  r1 := public.wcp_register('CI031', '甲', c, 'a@example.invalid', '', null, '', '', '醫師');
  r2 := public.wcp_register('CI032', '乙', c, 'b@example.invalid', '', null, '', '', '醫師');
  select * into ss from public.sessions where session_id = s1; t0 := public.wcp_s_start(ss);
  for reg in select * from public.registrations where course_id = c loop
    perform public.wcp_write_checkin(ss, reg, 'ci', 'manual', t0);
    perform public.wcp_write_checkout(ss, s1 || '|' || reg.reg_id, t0 + interval '90 minutes', 'ci', '');
  end loop;
  insert into public.survey_responses (response_id, course_id, session_id, reg_id, answers) values (s1 || '|' || (r1 ->> 'reg_id'), c, s1, r1 ->> 'reg_id', '{}');
  h := public.admin_lg_hours(c, null, null);
  assert (select (x ->> 'earned')::numeric from jsonb_array_elements(h -> 'rows') x where x ->> 'emp_id' = 'CI031') = 2, '達標＋問卷：核給認證時數 2：' || h;
  assert (select (x ->> 'earned')::numeric from jsonb_array_elements(h -> 'rows') x where x ->> 'emp_id' = 'CI032') = 0, '問卷未填不核給';
  -- 已有填答的單元不換題目
  update public.courses set survey_template_id = (select template_id from public.survey_templates where is_default) where course_id = c;
  assert public.wcp_apply_survey_template(c) = 0, '已有填答不換題目';
  -- 當天截止（截止＝下課時間）：不寄課後問卷信、不寄提醒
  insert into public.mail_settings (id, sender, enabled, token_enc) values (1, 'organizer@example.invalid', true, 'x')
    on conflict (id) do update set enabled = true, token_enc = 'x';
  update public.sessions set survey_due_at = public.wcp_s_end(ss), survey_due_custom = true where session_id = s1;
  perform public.mail_schedule_surveys();
  assert not exists (select 1 from public.mail_queue where course_id = c and kind in ('survey', 'survey_nag')), '當天截止的單元不寄問卷信';
end $$;
select 'ok 06_survey';
rollback;
