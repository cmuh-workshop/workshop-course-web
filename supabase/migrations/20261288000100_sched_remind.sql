/* 12/21 出席確認與通知排程統整：逾期提醒也成為排程的一列
   - 新的時間基準「出席確認截止時」（after_due）：跟著排程的「出席確認截止」規則走
   - 逾期提醒＝出席確認信寄給「出席確認未回覆」的人（寄過的人自動改寄提醒版，信裡新期限為隔日 17:00）
   - 排程有逾期提醒列的課，系統原本的自動逾期提醒讓給排程
   - 已轉換的課補上這一列（原本關閉逾期提醒的課 → 已暫停；時間已過 → 轉換前已處理） */
alter table public.course_schedules drop constraint if exists course_schedules_anchor_check;
alter table public.course_schedules add constraint course_schedules_anchor_check
  check (anchor in ('before_start', 'prev_workday', 'start', 'after_end', 'fixed', 'after_due'));

create or replace function public.wcp_sched_at(s public.course_schedules) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare v_first date; v_last date; v_d date; v_hol jsonb;
begin
  if s.anchor = 'fixed' then return s.fixed_at; end if;
  select min(date), max(date) into v_first, v_last from public.sessions where course_id = s.course_id and date is not null;
  if v_first is null then return null; end if;
  case s.anchor
    when 'before_start' then return ((v_first - s.offset_days) + coalesce(s.at_time, time '09:00')) at time zone 'Asia/Taipei';
    when 'after_end'    then return ((v_last + s.offset_days) + coalesce(s.at_time, time '09:00')) at time zone 'Asia/Taipei';
    when 'start'        then return public.wcp_first_start(s.course_id) + make_interval(mins => s.offset_min);
    when 'after_due'    then return public.wcp_rule_at(s.course_id, 'pre_due') + make_interval(mins => s.offset_min);
    when 'prev_workday' then
      v_hol := coalesce((select value from public.app_settings where key = 'holidays'), '[]'::jsonb);
      v_d := v_first - 1;
      while extract(isodow from v_d) in (6, 7) or v_hol ? to_char(v_d, 'YYYY-MM-DD') loop v_d := v_d - 1; end loop;
      return (v_d + coalesce(s.at_time, time '17:00')) at time zone 'Asia/Taipei';
    else return null;
  end case;
end $$;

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
     and not exists (select 1 from public.course_schedules x where x.course_id = c.course_id and x.mail ->> 'kind' = 'preconfirm' and x.mail -> 'segs' ? 'att_none')
     and now() >= t.due_at and now() < t.first_at
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
     and exists (select 1 from public.mail_queue q where q.reg_id = r.reg_id and q.kind = 'preconfirm' and q.status = 'sent'
                  and coalesce(q.extra ->> 'ref', '') <> 'remind')
  on conflict do nothing;
  get diagnostics v_m = row_count;
  return v_n + v_m;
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
  if coalesce(c.preconfirm_on, false) then
    insert into public.course_schedules (course_id, anchor, mode, title, mail, state, template, created_by)
    values (p_course, 'after_due', 'auto', '出席確認逾期提醒', '{"kind": "preconfirm", "group": "reg", "segs": ["att_none"]}',
            case when coalesce((c.pre_cfg ->> 'remind')::boolean, true) then 'active' else 'paused' end, 'convert', 'system');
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

do $$
declare r record;
begin
  for r in select distinct s.course_id, c.pre_cfg from public.course_schedules s join public.courses c on c.course_id = s.course_id
            where s.mode = 'rule' and 'pre_due' = any (s.rules) and coalesce(c.preconfirm_on, false) and c.status in ('open', 'closed')
              and not exists (select 1 from public.course_schedules x where x.course_id = s.course_id and x.mail -> 'segs' ? 'att_none' and x.mail ->> 'kind' = 'preconfirm')
  loop
    insert into public.course_schedules (course_id, anchor, mode, title, mail, state, template, created_by)
    values (r.course_id, 'after_due', 'auto', '出席確認逾期提醒', '{"kind": "preconfirm", "group": "reg", "segs": ["att_none"]}',
            case when coalesce((r.pre_cfg ->> 'remind')::boolean, true) then 'active' else 'paused' end, 'convert', 'system');
    update public.course_schedules s set state = 'done', fired_at = now(), result = '{"note": "轉換前已由原設定處理"}'
     where s.course_id = r.course_id and s.anchor = 'after_due' and public.wcp_sched_at(s) <= now() and s.fired_at is null;
  end loop;
end $$;

-- 範本「一般工作坊」加上逾期提醒
update public.app_settings set value = (
  select jsonb_agg(case when t ->> 'code' = 'workshop' and not (t::text like '%att_none%')
    then jsonb_set(t, '{rows}', (t -> 'rows') || '[{"anchor": "after_due", "mode": "auto", "title": "出席確認逾期提醒", "mail": {"kind": "preconfirm", "group": "reg", "segs": ["att_none"]}}]'::jsonb)
    else t end) from jsonb_array_elements(value) t)
 where key = 'sched_templates';
