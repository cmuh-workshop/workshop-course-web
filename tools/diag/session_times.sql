-- 唯讀：各單元上課時間與簽到設定（不含任何學員資料）
select s.course_id, s.seq, s.date, s.start_time, s.end_time, s.hours, s.checkin_open_min,
  (select count(*) from public.attendance a where a.session_id = s.session_id) att,
  (select count(*) from public.attendance a where a.session_id = s.session_id and a.check_out_at is null) no_out,
  (select count(*) from public.attendance a where a.session_id = s.session_id and a.qualified) q,
  (select count(*) from public.attendance a where a.session_id = s.session_id and not a.qualified and a.check_out_at is not null) out_not_q,
  (select count(*) from public.attendance a where a.session_id = s.session_id and a.check_in_at > public.wcp_s_start(s)) late_in
from public.sessions s join public.courses c using (course_id) where not c.is_test order by s.date, s.course_id, s.seq;
