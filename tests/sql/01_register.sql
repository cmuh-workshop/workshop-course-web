-- 報名：名額、候補、重複、取消後遞補
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare r jsonb; a text; c text;
begin
  r := public.wcp_register('CI001', '甲', 'CI-1', 'a@example.invalid', '', null, '', '', '醫師'); assert r ->> 'status' = 'registered', '第 1 位應為正取：' || r; a := r ->> 'reg_id';
  r := public.wcp_register('CI002', '乙', 'CI-1', 'b@example.invalid', '', null, '', '', '醫師'); assert r ->> 'status' = 'registered', '第 2 位應為正取';
  r := public.wcp_register('CI003', '丙', 'CI-1', 'c@example.invalid', '', null, '', '', '醫師'); assert r ->> 'status' = 'waitlisted' and (r ->> 'waitlist_no')::int = 1, '第 3 位應為候補 1：' || r; c := r ->> 'reg_id';
  r := public.wcp_register('CI004', '丁', 'CI-1', 'd@example.invalid', '', null, '', '', '醫師'); assert r ->> 'status' = 'waitlisted', '第 4 位應為候補';
  r := public.wcp_register('ci001', '甲', 'CI-1', 'a@example.invalid', '', null, '', '', '醫師'); assert r ->> 'code' = 'DUPLICATE', '重複報名要被擋下：' || r;
  r := public.wcp_register('CI005', '戊', 'CI-1', 'bad-mail', '', null, '', '', '醫師'); assert r ->> 'code' = 'VALIDATION', '錯誤信箱要被擋下';
  assert (select count(*) from public.registrations where course_id = 'CI-1' and status = 'registered') = 2, '正取不能超過名額';
  assert (select count(*) from public.registration_sessions rs join public.registrations x using (reg_id) where x.course_id = 'CI-1') = 4, '每筆報名都要對應場次';
  r := public.wcp_cancel('CI001', a, 'CI 測試'); assert (r ->> 'ok')::boolean, '取消要成功：' || r;
  assert (select status from public.registrations where reg_id = a) = 'cancelled', '取消後狀態要是已取消';
  assert (select status from public.registrations where reg_id = c) = 'registered', '取消後候補第 1 位要遞補為正取';
  assert (select count(*) from public.registrations where course_id = 'CI-1' and status = 'registered') = 2, '遞補後正取仍等於名額';
  r := public.wcp_register('CI001', '甲', 'CI-1', 'a@example.invalid', '', null, '', '', '醫師'); assert r ->> 'status' = 'waitlisted', '取消後重新報名，有人候補時要排候補：' || r;
  update public.courses set status = 'draft' where course_id = 'CI-1';
  r := public.wcp_register('CI009', '己', 'CI-1', 'e@example.invalid', '', null, '', '', '醫師'); assert r ->> 'code' = 'NOT_FOUND', '草稿課程不能報名';
end $$;
select 'ok 01_register';
rollback;
