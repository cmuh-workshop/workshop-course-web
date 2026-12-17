-- 簽到開放時間可逐單元設定（checkin_open_min：開始前幾分鐘開放簽到；空白＝30 分鐘）
alter table public.sessions add column if not exists checkin_open_min integer
  check (checkin_open_min is null or (checkin_open_min between 0 and 1440));

create or replace function public.wcp_ck_pre(p_session text, p_mode text, p_tok text, p_emp text, p_name text, p_ticket_ok boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; v_emp text := public.wcp_norm_emp(p_emp); v_name text := trim(coalesce(p_name, '')); v_first text;
begin
  if p_mode not in ('in', 'out') then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '網址不正確，請重新掃描'); end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  if s.session_id is null or c.course_id is null or c.status in ('draft', 'cancelled') then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這個單元');
  end if;
  if not (public.wcp_ck_token_ok(p_session, p_mode, p_tok) or (p_ticket_ok and p_mode = 'in' and public.wcp_ck_ticket_ok(p_session, v_emp, p_tok))) then
    return jsonb_build_object('ok', false, 'code', 'TOKEN_EXPIRED', 'message', '請重新掃描投影幕上的 QR');
  end if;
  if v_emp = '' or v_name = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名'); end if;
  select name into v_first from public.registrations where emp_id = v_emp order by created_at limit 1;
  if v_first is not null and public.wcp_norm_name(v_first) <> public.wcp_norm_name(v_name) then
    return jsonb_build_object('ok', false, 'code', 'ID_MISMATCH', 'message', '員工代號與姓名不符，請洽承辦人');
  end if;
  if public.wcp_s_start(s) is null or public.wcp_s_end(s) is null then
    return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '這個單元還沒有設定上課時間，請洽承辦人');
  end if;
  if p_mode = 'in' and now() < public.wcp_s_start(s) - make_interval(mins => coalesce(s.checkin_open_min, 30)) then return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '簽到將於 ' || to_char((public.wcp_s_start(s) - make_interval(mins => coalesce(s.checkin_open_min, 30))) at time zone 'Asia/Taipei', 'MM/DD HH24:MI') || ' 開放'); end if;
  if p_mode = 'in' and now() > public.wcp_s_end(s) then return jsonb_build_object('ok', false, 'code', 'TOO_LATE', 'message', '簽到時間已結束，請洽承辦人'); end if;
  if p_mode = 'out' and now() < public.wcp_s_start(s) then return jsonb_build_object('ok', false, 'code', 'TOO_EARLY', 'message', '簽退時間尚未開始（單元開始後開放）'); end if;
  if p_mode = 'out' and now() > public.wcp_s_end(s) + interval '60 minutes' then return jsonb_build_object('ok', false, 'code', 'TOO_LATE', 'message', '簽退時間已結束，請洽承辦人'); end if;
  return jsonb_build_object('ok', true, 'emp', v_emp, 'name', v_name);
end $$;

-- 承辦人設定某單元的簽到開放時間（分鐘；null＝預設 30）
create or replace function public.admin_session_checkin_open(p_session text, p_min integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_min is not null and (p_min < 0 or p_min > 1440) then raise exception '請輸入 0～1440 分鐘'; end if;
  update public.sessions set checkin_open_min = p_min where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  return jsonb_build_object('ok', true, 'session_id', p_session, 'checkin_open_min', coalesce(p_min, 30));
end $$;
revoke all on function public.admin_session_checkin_open(text, integer) from public, anon;
grant execute on function public.admin_session_checkin_open(text, integer) to authenticated;

-- 12/18 一鍵成真第二單元：開始前 120 分鐘（06:10）開放簽到，方便提前測試 QR
update public.sessions set checkin_open_min = 120 where course_id = 'C2026-002' and date = date '2026-12-18';
