-- 唯讀：準時報到截止上線後檢查（只有彙總數字）
select s.course_id, s.seq, s.start_time, s.ontime_min, count(a.*) att, count(*) filter (where a.qualified) q
  from public.sessions s join public.courses c using (course_id) left join public.attendance a on a.session_id = s.session_id
 where not c.is_test group by 1,2,3,4 order by 1,2;
select count(*) audit_rows from public.audit_log where action = 'session.ontime';
