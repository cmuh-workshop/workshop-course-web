-- 12/22 時數一致性盤點（只讀、只輸出彙總數字，不含個人資料）
select c.course_id, c.status, c.cert_hours, (select sum(hours) from public.sessions s where s.course_id = c.course_id) as session_hours,
       (select count(*) from public.sessions s where s.course_id = c.course_id) as units,
       (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'registered') as registered
  from public.courses c where not c.is_test and c.status <> 'draft' order by c.course_id;
select s.course_id, s.seq, s.date, s.hours, s.survey_due_at,
       count(*) filter (where a.qualified) as qualified,
       count(*) filter (where a.qualified and v.reg_id is not null) as qualified_and_survey,
       count(*) filter (where a.qualified and v.reg_id is null) as qualified_no_survey,
       count(*) filter (where a.check_in_at is not null and not coalesce(a.qualified, false)) as checked_not_qualified,
       count(*) filter (where v.reg_id is not null and a.check_in_at is null) as survey_without_checkin
  from public.sessions s join public.courses c on c.course_id = s.course_id and not c.is_test and c.status <> 'draft'
  join public.registrations r on r.course_id = s.course_id and r.status = 'registered'
  left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id
  left join public.survey_responses v on v.session_id = s.session_id and v.reg_id = r.reg_id
 where public.wcp_in_unit(r.reg_id, s.session_id)
 group by s.course_id, s.seq, s.date, s.hours, s.survey_due_at order by s.course_id, s.seq;
-- 有出席或問卷紀錄、但報名已取消或不在這個單元的人數（不該發生）
select count(*) as att_on_cancelled from public.attendance a join public.registrations r on r.reg_id = a.reg_id where r.status <> 'registered';
select count(*) as survey_on_cancelled from public.survey_responses v join public.registrations r on r.reg_id = v.reg_id where r.status <> 'registered';
