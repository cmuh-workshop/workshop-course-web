-- 唯讀：12/18 第二單元簽到開放時間
select session_id, date, start_time, checkin_open_min,
  to_char((public.wcp_s_start(s) - make_interval(mins => coalesce(s.checkin_open_min, 30))) at time zone 'Asia/Taipei', 'MM/DD HH24:MI') as opens_at
from public.sessions s where course_id = 'C2026-002';
