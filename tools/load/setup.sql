-- 壓力測試準備：用測試課程功能複製一門課，改成「開放報名、無資格篩選、名額 :cap、可候補」，清掉預設虛構學員
-- 只輸出課程代碼（一行），不輸出任何個資
\set ON_ERROR_STOP 1
select set_config('wcp.no_mail', '1', false) \g /dev/null
select set_config('request.jwt.claim.sub', u.id::text, false), set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', lower(u.email))::text, false)
  from auth.users u join public.admins a on a.email = lower(u.email) where a.active and u.email_confirmed_at is not null limit 1 \g /dev/null
select (public.admin_test_create(:'src', 2)) ->> 'course_id' as cid \gset
delete from public.registration_sessions where reg_id in (select reg_id from public.registrations where course_id = :'cid');
delete from public.registrations where course_id = :'cid';
update public.courses set title = '（測試）壓力測試', status = 'open', reg_open_at = null, reg_close_at = null,
       audience_rule = '{}'::jsonb, capacity = :cap, waitlist_on = true where course_id = :'cid';
\echo :cid
