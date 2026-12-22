-- 壓力測試結果檢查（只輸出彙總數字）
\set ON_ERROR_STOP 1
select json_build_object(
  'registered', count(*) filter (where status = 'registered'),
  'waitlisted', count(*) filter (where status = 'waitlisted'),
  'other', count(*) filter (where status not in ('registered', 'waitlisted')),
  'dup_emp', count(*) - count(distinct emp_id),
  'dup_waitno', count(waitlist_no) - count(distinct waitlist_no),
  'waitno_gap', coalesce(max(waitlist_no), 0) - count(waitlist_no),
  'no_session', count(*) filter (where not exists (select 1 from public.registration_sessions s where s.reg_id = r.reg_id)),
  'mail', (select count(*) from public.mail_queue where course_id = :'cid'),
  'capacity', (select capacity from public.courses where course_id = :'cid')
) from public.registrations r where course_id = :'cid';
