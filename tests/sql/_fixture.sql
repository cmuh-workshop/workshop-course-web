-- 共用測試資料（每個測試檔都在交易裡執行，最後 rollback，不留任何資料）
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000c1c1', 'ci-admin@example.invalid', now()) on conflict do nothing;
insert into public.admins (email, name) values ('ci-admin@example.invalid', 'CI') on conflict do nothing;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c1c1', true),
       set_config('request.jwt.claims', '{"email":"ci-admin@example.invalid","sub":"00000000-0000-0000-0000-00000000c1c1"}', true) \g /dev/null
select set_config('wcp.no_mail', '1', true) \g /dev/null
insert into public.courses (course_id, title, status, capacity, waitlist_on, created_by) values ('CI-1', 'CI 測試課程', 'open', 2, true, 'ci');
insert into public.sessions (session_id, course_id, seq, date, start_time, end_time, hours) values ('CI-1-1', 'CI-1', 1, current_date + 10, '09:00', '12:00', 3);
