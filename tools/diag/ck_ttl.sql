select pg_get_functiondef('public.wcp_ck_token_ok'::regproc) ~ 'generate_series\(0, 9\)' as ttl_5min;
select count(*) filter (where check_in_at is not null) as checked_in, to_char(max(check_in_at) at time zone 'Asia/Taipei','HH24:MI') as last_in from public.attendance where session_id = 'C2026-002-1';
