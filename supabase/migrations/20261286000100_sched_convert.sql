/* 12/21 第 2 步整併：
   1. 系統原本的上課提醒、出席確認自動寄送，只在排程表有「同一種信」時才讓給排程表
      （出席確認：排程寄過之後，之後才報名的人照舊在報名當天補寄，已收過的人不會重寄）
   2. 把還沒上課的課程轉成等效的排程列（行為不變、不寄任何信）：
      - 出席確認信（開課前 N 天 09:00；原本自動寄送關閉的課 → 已暫停）＋出席確認截止
      - 上課提醒（開課前 3／1 天 09:00，依寄件設定；只轉單一單元的課，多單元的課照舊由系統每單元寄）
      - 工作坊型課程：停止自行取消（開課前一個工作日 17:00）
      - 停止自動遞補（開課前 48 小時）
      時間已經過的列直接標為「轉換前已處理」，不會補寄。 */

create or replace function public.mail_schedule_preconfirm() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_m integer;
begin
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then return 0; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'auto'), 'queued', 'system'
    from public.courses c cross join lateral public.wcp_pre_times(c) t
    join public.registrations r on r.course_id = c.course_id and r.status = 'registered' and r.email <> ''
   where c.status in ('open', 'closed', 'running') and public.wcp_pre_needed(c)
     and coalesce((c.pre_cfg ->> 'auto')::boolean, true)
     and now() >= t.send_at and now() < t.first_at
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
     -- 有通知排程的出席確認信：寄出時間由排程決定；排程寄過之後，只補寄給之後才報名、還沒收過出席確認信的人
     and (not exists (select 1 from public.course_schedules x where x.course_id = c.course_id and x.mail ->> 'kind' = 'preconfirm')
          or (exists (select 1 from public.course_schedules x where x.course_id = c.course_id and x.mail ->> 'kind' = 'preconfirm' and x.state = 'done')
              and not exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm')))
  on conflict do nothing;
  get diagnostics v_n = row_count;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'remind', 'remind', true), 'queued', 'system'
    from public.courses c cross join lateral public.wcp_pre_times(c) t
    join public.registrations r on r.course_id = c.course_id and r.status = 'registered' and r.email <> ''
   where c.status in ('open', 'closed', 'running') and coalesce(c.preconfirm_on, false)
     and coalesce((c.pre_cfg ->> 'remind')::boolean, true)
     and now() >= t.due_at and now() < t.first_at
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
     and exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status = 'sent'
                  and coalesce(q.extra ->> 'ref', '') <> 'remind')
  on conflict do nothing;
  get diagnostics v_m = row_count;
  return v_n + v_m;
end $$;

create or replace function public.mail_schedule_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s     public.mail_settings%rowtype;
  v_day date := (now() at time zone 'Asia/Taipei')::date;
  v_n   integer := 0;
  v_k   integer;
  d     integer;
begin
  select * into s from public.mail_settings where id = 1;
  if not (s.enabled and s.token_enc <> '') then return 0; end if;
  foreach d in array array[3, 1] loop
    if (d = 3 and not s.remind_d3) or (d = 1 and not s.remind_d1) then continue; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    select 'reminder', r.reg_id, r.course_id, r.email, r.name,
           jsonb_build_object('days', d, 'session_id', ss.session_id), 'queued', 'system'
      from public.sessions ss
      join public.courses c on c.course_id = ss.course_id and c.status in ('open', 'closed', 'running')
      join public.registration_sessions rs on rs.session_id = ss.session_id
      join public.registrations r on r.reg_id = rs.reg_id and r.status = 'registered' and r.email <> ''
     where ss.date = v_day + d
       and not exists (select 1 from public.course_schedules x where x.course_id = c.course_id and x.mail ->> 'kind' = 'reminder')
    on conflict do nothing;
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
  end loop;
  return v_n;
end $$;

create or replace function public.wcp_sched_convert(p_course text) returns integer
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; ms public.mail_settings%rowtype; v_n int := 0; v_days int; v_due text; v_single boolean;
begin
  select * into c from public.courses where course_id = p_course;
  if not found or exists (select 1 from public.course_schedules where course_id = p_course) then return 0; end if;
  select * into ms from public.mail_settings where id = 1;
  v_single := (select count(*) from public.sessions where course_id = p_course) = 1;
  if coalesce(c.preconfirm_on, false) then
    v_days := case when c.pre_cfg ->> 'days' in ('3', '5', '7') then (c.pre_cfg ->> 'days')::int else 7 end;
    insert into public.course_schedules (course_id, anchor, offset_days, at_time, mode, title, mail, state, template, created_by)
    values (p_course, 'before_start', v_days, '09:00', 'auto', '出席確認信', '{"kind": "preconfirm", "group": "reg", "segs": ["att_unsent"]}',
            case when coalesce((c.pre_cfg ->> 'auto')::boolean, true) then 'active' else 'paused' end, 'convert', 'system');
    v_due := coalesce(c.pre_cfg ->> 'due', '');
    if v_due ~ '^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$' then
      insert into public.course_schedules (course_id, anchor, fixed_at, mode, title, rules, template, created_by)
      values (p_course, 'fixed', (replace(v_due, 'T', ' ')::timestamp) at time zone 'Asia/Taipei', 'rule', '出席確認截止', '{pre_due}', 'convert', 'system');
    else
      insert into public.course_schedules (course_id, anchor, offset_days, at_time, mode, title, rules, template, created_by)
      values (p_course, 'before_start', 4, '17:00', 'rule', '出席確認截止', '{pre_due}', 'convert', 'system');
    end if;
  end if;
  if v_single and coalesce(ms.remind_d3, false) then
    insert into public.course_schedules (course_id, anchor, offset_days, at_time, mode, title, mail, template, created_by)
    values (p_course, 'before_start', 3, '09:00', 'auto', '上課提醒', '{"kind": "reminder", "group": "reg", "segs": ["registered"]}', 'convert', 'system');
  end if;
  if v_single and coalesce(ms.remind_d1, false) then
    insert into public.course_schedules (course_id, anchor, offset_days, at_time, mode, title, mail, template, created_by)
    values (p_course, 'before_start', 1, '09:00', 'auto', '上課提醒', '{"kind": "reminder", "group": "reg", "segs": ["registered"]}', 'convert', 'system');
  end if;
  if public.wcp_cancel_mode(c.audience_rule) = 'workshop' then
    insert into public.course_schedules (course_id, anchor, at_time, mode, title, rules, template, created_by)
    values (p_course, 'prev_workday', '17:00', 'rule', '停止自行取消', '{stop_self_cancel}', 'convert', 'system');
  end if;
  insert into public.course_schedules (course_id, anchor, offset_min, mode, title, rules, template, created_by)
  values (p_course, 'start', -2880, 'rule', '停止自動遞補', '{stop_auto_promote}', 'convert', 'system');
  -- 時間已經過的列：標為轉換前已處理，不補寄
  update public.course_schedules s set state = 'done', fired_at = now(), result = '{"note": "轉換前已由原設定處理"}'
   where s.course_id = p_course and public.wcp_sched_at(s) <= now();
  select count(*) into v_n from public.course_schedules where course_id = p_course;
  perform public.wcp_sched_sync(p_course);
  insert into public.audit_log (actor, action, table_name, record_id, after) values ('system', 'sched.convert', 'course_schedules', p_course, jsonb_build_object('rows', v_n));
  return v_n;
end $$;
revoke all on function public.wcp_sched_convert(text) from public, anon, authenticated;

-- 轉換：還沒上課（或延期、日期待公告）、尚未結案的課
do $$
declare r record;
begin
  for r in select c.course_id from public.courses c
            where c.status in ('open', 'closed')
              and (coalesce(public.wcp_first_start(c.course_id), 'infinity'::timestamptz) > now())
              and exists (select 1 from public.sessions s where s.course_id = c.course_id)
  loop
    perform public.wcp_sched_convert(r.course_id);
  end loop;
end $$;
