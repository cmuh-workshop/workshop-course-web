-- 唯讀：12/22 的課程、單元與已排／已寄的提醒（只有代碼、課名、人數）
select c.course_id, c.title, c.status, c.mode, ss.session_id, ss.date, ss.start_time,
  (select count(*) from public.registration_sessions rs join public.registrations r on r.reg_id = rs.reg_id where rs.session_id = ss.session_id and r.status = 'registered') as registered,
  (select count(*) from public.registration_sessions rs join public.registrations r on r.reg_id = rs.reg_id where rs.session_id = ss.session_id and r.status = 'waitlist') as waitlist
from public.sessions ss join public.courses c on c.course_id = ss.course_id
where ss.date between date '2026-12-19' and date '2026-12-31' order by ss.date;
select m.course_id, m.kind, m.status, m.extra ->> 'days' as days, count(*) from public.mail_queue m
 join public.sessions ss on ss.session_id = m.extra ->> 'session_id' where ss.date between date '2026-12-19' and date '2026-12-31'
 group by 1,2,3,4 order by 1,2;
select remind_d3, remind_d1, enabled from public.mail_settings where id = 1;
