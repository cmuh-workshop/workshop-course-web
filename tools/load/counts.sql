-- 正式資料筆數（排除測試課程）：壓測前後比對，確認沒有動到正式資料
select json_build_object(
  'courses', (select count(*) from public.courses where not is_test),
  'registrations', (select count(*) from public.registrations r join public.courses c using (course_id) where not c.is_test),
  'mail_queue', (select count(*) from public.mail_queue m where m.course_id is null or m.course_id not in (select course_id from public.courses where is_test)),
  'attendance', (select count(*) from public.attendance),
  'survey', (select count(*) from public.survey_responses));
