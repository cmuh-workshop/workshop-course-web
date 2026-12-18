-- 唯讀：今天第二單元簽到統計（只有人數與時間）
select count(*) filter (where check_in_at is not null) as checked_in,
  to_char(min(check_in_at) at time zone 'Asia/Taipei','HH24:MI') as first_in,
  to_char(max(check_in_at) at time zone 'Asia/Taipei','HH24:MI') as last_in,
  string_agg(distinct source, ',') as sources
from public.attendance where session_id = 'C2026-002-1';
select public.wcp_ck_win() as win, to_char(now() at time zone 'Asia/Taipei','HH24:MI:SS') as now_tw,
  (select count(*) from public.app_secrets where name = 'checkin') as secret_rows,
  (select pin_req from (select value as pin_req from public.app_settings where key = 'pin_required') x) as pin_required;
