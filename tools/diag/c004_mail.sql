-- 唯讀：C2026-004 寄信紀錄（只有種類、狀態、日期、筆數）
select kind, status, coalesce(extra ->> 'days', '') as days, to_char(min(created_at) at time zone 'Asia/Taipei', 'MM/DD HH24:MI') as first_at,
  to_char(max(coalesce(sent_at, created_at)) at time zone 'Asia/Taipei', 'MM/DD HH24:MI') as last_at, count(*)
from public.mail_queue where course_id = 'C2026-004' group by 1, 2, 3 order by 4;
select count(*) as preconfirm_on from public.courses where course_id = 'C2026-004' and coalesce(preconfirm_on, false);
