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
-- 準時報到截止：17:30–18:30 的課，17:50 前簽到從 17:30 算；提早簽到不多算；截止後照實際時間；提早離開不達標
insert into public.sessions (session_id, course_id, seq, date, start_time, end_time, hours) values ('CI-1-2', 'CI-1', 2, current_date + 11, '17:30', '18:30', 1);
do $$
declare s public.sessions; t0 timestamptz;
begin
  select * into s from public.sessions where session_id = 'CI-1-2'; t0 := public.wcp_s_start(s);
  assert s.ontime_min = 20, '預設準時報到截止 20 分鐘';
  assert public.wcp_minutes(s, t0 - interval '20 minutes', t0 + interval '60 minutes') = 60, '17:10 簽到、18:30 簽退 = 60 分';
  assert public.wcp_minutes(s, t0 + interval '20 minutes', t0 + interval '60 minutes') = 60, '17:50 簽到 = 60 分（準時）';
  assert public.wcp_minutes(s, t0 + interval '20 minutes 40 seconds', t0 + interval '60 minutes') = 60, '17:50:40 仍算 17:50';
  assert public.wcp_minutes(s, t0 + interval '25 minutes', t0 + interval '60 minutes') = 35, '17:55 簽到 = 35 分';
  assert not public.wcp_qualified(s, 35), '35 分未達 80%';
  assert public.wcp_minutes(s, t0 - interval '20 minutes', t0 + interval '40 minutes') = 40, '17:10 到 18:10 先走 = 40 分';
  assert not public.wcp_qualified(s, 40), '提早離開不達標';
  assert public.wcp_minutes(s, t0 + interval '10 minutes', t0 + interval '70 minutes') = 60, '延後簽退不超過表定';
  assert public.wcp_qualified(s, 48) and not public.wcp_qualified(s, 47), '60 分鐘的課 48 分達標';
  update public.sessions set ontime_min = 0 where session_id = 'CI-1-2';
  select * into s from public.sessions where session_id = 'CI-1-2';
  assert public.wcp_minutes(s, t0 + interval '20 minutes', t0 + interval '60 minutes') = 40, '截止設 0 分鐘時照實際時間';
end $$;
-- 調整截止時間後重算：只會讓結果變好
do $$
declare s public.sessions; r public.registrations; v jsonb; t0 timestamptz;
begin
  update public.sessions set ontime_min = 0 where session_id = 'CI-1-2';
  v := public.wcp_register('CI021', '乙', 'CI-1', 'b@example.invalid', '', array['CI-1-2'], '', '', '醫師');
  select * into s from public.sessions where session_id = 'CI-1-2'; t0 := public.wcp_s_start(s);
  select * into r from public.registrations where reg_id = v ->> 'reg_id';
  perform public.wcp_write_checkin(s, r, 'ci', 'manual', t0 + interval '15 minutes');
  perform public.wcp_write_checkout(s, 'CI-1-2|' || r.reg_id, t0 + interval '60 minutes', 'ci', '');
  assert not (select qualified from public.attendance where att_id = 'CI-1-2|' || r.reg_id), '截止 0 分鐘：45 分未達標';
  v := public.admin_session_ontime('CI-1-2', 20);
  assert (v ->> 'recalc')::int = 1, '重算 1 筆：' || v;
  assert (select qualified and minutes_present = 60 from public.attendance where att_id = 'CI-1-2|' || r.reg_id), '改回 20 分鐘後重算為達標';
end $$;
select 'ok 02_attendance';
rollback;
