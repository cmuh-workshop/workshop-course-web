-- 刪除壓力測試課程（只刪標題為「（測試）壓力測試」的測試課程）
select set_config('wcp.no_mail', '1', false) \g /dev/null
select set_config('request.jwt.claim.sub', u.id::text, false), set_config('request.jwt.claims', json_build_object('sub', u.id, 'email', lower(u.email))::text, false)
  from auth.users u join public.admins a on a.email = lower(u.email) where a.active and u.email_confirmed_at is not null limit 1 \g /dev/null
select count(*) as deleted from (select public.admin_test_delete(course_id) from public.courses where is_test and title = '（測試）壓力測試') x;
