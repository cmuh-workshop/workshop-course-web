-- 課程報名狀態控制（設計稿「課程報名狀態控制」12/11）
-- 課程頁狀態標籤與主要按鈕：停止報名、重新開放報名、延長截止時間、取消課程
-- （開放報名＝原本的發布 admin_lg_publish；結案＝原本的 admin_lg_finish）
-- 依時間自動切換不變：過了報名截止時間顯示「截止」，第一個單元當天起顯示「進行中」（wcp_eff_status）
-- 每次變更由 courses 的稽核觸發器自動記錄（誰、何時、變更前後）

create function public.admin_lg_status(p_course text, p_action text, p_close text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c       public.courses%rowtype;
  v_eff   text;
  v_first date;
  v_close timestamptz;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程：%', p_course; end if;
  v_eff := public.wcp_eff_status(c);
  select min(date) into v_first from public.sessions where course_id = p_course;
  if coalesce(trim(p_close), '') <> '' then
    begin
      v_close := public.wcp_from_tp(p_close);
    exception when others then
      raise exception '截止時間格式不正確';
    end;
    if v_close <= now() then raise exception '新的截止時間必須晚於現在'; end if;
    if v_first is not null and (v_close at time zone 'Asia/Taipei')::date >= v_first then
      raise exception '截止時間必須在第一次上課（%）之前', to_char(v_first, 'MM/DD');
    end if;
  end if;

  if p_action = 'stop' then
    if v_eff <> 'open' then raise exception '只有「報名中」的課程可以停止報名'; end if;
    update public.courses set status = 'closed' where course_id = p_course;
  elsif p_action = 'reopen' then
    if v_eff <> 'closed' then raise exception '只有「截止」的課程可以重新開放報名'; end if;
    if v_close is null and c.reg_close_at is not null and c.reg_close_at <= now() then
      raise exception '原截止時間已過，請設定新的截止時間';
    end if;
    update public.courses set status = 'open', reg_close_at = coalesce(v_close, reg_close_at) where course_id = p_course;
  elsif p_action = 'extend' then
    if v_eff <> 'open' then raise exception '只有「報名中」的課程可以延長截止時間'; end if;
    if v_close is null then raise exception '請設定新的截止時間'; end if;
    update public.courses set reg_close_at = v_close where course_id = p_course;
  elsif p_action = 'cancel' then
    if v_eff not in ('draft', 'open', 'closed') then raise exception '上課中或已結案的課程不能取消'; end if;
    update public.courses set status = 'cancelled' where course_id = p_course;
  else
    raise exception '不支援的動作';
  end if;

  select * into c from public.courses where course_id = p_course;
  return jsonb_build_object('course_id', p_course, 'status', public.wcp_eff_status(c), 'saved_status', c.status,
                            'reg_close_at', public.wcp_tp(c.reg_close_at));
end $$;

-- 課程頁：確認提示要用的人數，以及狀態變更紀錄（狀態或截止時間有變的才列）
create function public.admin_lg_status_info(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  return jsonb_build_object(
    'registered', (select count(*) from public.registrations where course_id = p_course and status = 'registered'),
    'waitlisted', (select count(*) from public.registrations where course_id = p_course and status = 'waitlisted'),
    'pending',    (select count(*) from public.registrations where course_id = p_course and status = 'pending'),
    'invited',    (select count(distinct q.emp_id) from public.mail_queue q
                    where q.course_id = p_course and q.kind = 'invite' and q.status = 'sent'),
    'log', coalesce((select jsonb_agg(x - 'k' order by (x ->> 'k')::bigint desc) from (
        select jsonb_build_object(
          'k', l.log_id, 'at', public.wcp_tp(l.at),
          'actor', case when l.actor = 'system' then '系統'
                        else coalesce((select nullif(a.name, '') from public.admins a where a.email = lower(l.actor)), l.actor) end,
          'from', coalesce(l.before ->> 'status', ''), 'to', coalesce(l.after ->> 'status', ''),
          'close_from', public.wcp_tp((l.before ->> 'reg_close_at')::timestamptz),
          'close_to', public.wcp_tp((l.after ->> 'reg_close_at')::timestamptz)) x
          from public.audit_log l
         where l.table_name = 'courses' and l.record_id = p_course and l.action in ('insert', 'update')
           and (l.action = 'insert'
                or l.before ->> 'status' is distinct from l.after ->> 'status'
                or l.before ->> 'reg_close_at' is distinct from l.after ->> 'reg_close_at')
         order by l.at desc limit 20) t), '[]'::jsonb));
end $$;

revoke all on function public.admin_lg_status(text, text, text), public.admin_lg_status_info(text) from public, anon;
grant execute on function public.admin_lg_status(text, text, text), public.admin_lg_status_info(text) to authenticated;
