-- 出席：在場達表定 80% 才算出席
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare s public.sessions; r public.registrations; v jsonb; x jsonb; t0 timestamptz;
begin
  v := public.wcp_register('CI011', '甲', 'CI-1', 'a@example.invalid', '', null, '', '', '醫師');
  select * into s from public.sessions where session_id = 'CI-1-1';
  select * into r from public.registrations where reg_id = v ->> 'reg_id';
  t0 := public.wcp_s_start(s);
  perform public.wcp_write_checkin(s, r, 'ci', 'manual', t0);
  x := public.wcp_write_checkout(s, s.session_id || '|' || r.reg_id, t0 + interval '143 minutes', 'ci', '');
  assert not (x ->> 'qualified')::boolean, '143/180 分鐘（79%）不算出席：' || x;
  x := public.wcp_write_checkout(s, s.session_id || '|' || r.reg_id, t0 + interval '144 minutes', 'ci', '');
  assert (x ->> 'qualified')::boolean, '144/180 分鐘（80%）算出席：' || x;
  x := public.wcp_write_checkout(s, s.session_id || '|' || r.reg_id, t0 + interval '600 minutes', 'ci', '');
  assert (x ->> 'minutes_present')::int = 180, '在場時間不超過表定時間：' || x;
end $$;
select 'ok 02_attendance';
rollback;
