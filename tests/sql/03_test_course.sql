-- 測試課程：信件只寄承辦人、不出現在課程列表、清除與刪除
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
insert into public.mail_settings (id, sender) values (1, 'organizer@example.invalid') on conflict (id) do update set sender = excluded.sender;
do $$
declare v jsonb; tc text; rr text;
begin
  v := public.admin_test_create('CI-1', 4); tc := v ->> 'course_id';
  assert (select is_test from public.courses where course_id = tc), '要標記為測試課程';
  assert (select status from public.courses where course_id = tc) = 'draft', '測試課程建立時是草稿';
  assert (select count(*) from public.registrations where course_id = tc) = 4, '要建立 4 位虛構學員';
  assert not exists (select 1 from public.mail_queue where course_id = tc), '建立虛構學員不寄信';
  assert public.wcp_test_courses() ? tc, '課程列表要能排除測試課程';
  select reg_id into rr from public.registrations where course_id = tc limit 1;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name) values ('reg_ok', rr, tc, 'someone@real.example', '甲');
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name) values ('reg_ok', rr, tc, 'other@real.example', '乙');
  assert (select count(*) from public.mail_queue where course_id = tc and to_email <> 'organizer@example.invalid') = 0, '測試課程的信只能寄給承辦人';
  assert (select count(*) from public.mail_queue where course_id = tc and status <> 'skipped') = 1, '同一種信 10 分鐘內只寄一封';
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name)
  select 'reg_ok', r.reg_id, 'CI-1', 'real@real.example', '真' from public.registrations r limit 0;
  perform public.admin_test_clear(tc);
  assert not exists (select 1 from public.mail_queue where course_id = tc), '清除後沒有寄信紀錄';
  assert (select count(*) from public.registrations where course_id = tc) = 4, '清除保留虛構學員';
  perform public.admin_test_delete(tc);
  assert not exists (select 1 from public.courses where course_id = tc), '刪除測試課程';
  begin perform public.admin_test_delete('CI-1'); assert false, '正式課程不能用測試刪除'; exception when others then null; end;
  assert exists (select 1 from public.courses where course_id = 'CI-1'), '正式課程仍在';
end $$;
select 'ok 03_test_course';
rollback;
