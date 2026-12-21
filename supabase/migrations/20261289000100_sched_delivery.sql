/* 12/21 排程寄送結果說實話：「已排入」不等於「已寄出」
   - 每一列寄信列附上實際寄送結果（寄出、寄送中、失敗、略過），從寄信佇列即時計算
   - 有寄送失敗的列：可以只重寄失敗的信，或標示「不重寄」 */
create or replace function public.wcp_sched_json(s public.course_schedules) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) || jsonb_build_object('at', public.wcp_tp(public.wcp_sched_at(s)),
    'at_iso', to_char(public.wcp_sched_at(s) at time zone 'Asia/Taipei', 'YYYY-MM-DD"T"HH24:MI'),
    'n', case when s.mail is not null and s.mode in ('auto', 'confirm') and s.state in ('active', 'awaiting')
              then (select count(*) from public.wcp_mail_targets(s.mail || jsonb_build_object('course_id', s.course_id)) t where t.skip is null) end,
    'dlv', case when (s.result ->> 'batch_id') is not null then (
      select jsonb_build_object('total', count(*), 'sent', count(*) filter (where q.status = 'sent'), 'failed', count(*) filter (where q.status = 'failed'),
        'waiting', count(*) filter (where q.status in ('queued', 'sending', 'held')), 'skipped', count(*) filter (where q.status = 'skipped'),
        'paused', exists (select 1 from public.notify_batches b where b.batch_id = (s.result ->> 'batch_id')::bigint and b.state = 'paused'),
        'last_sent', public.wcp_tp(max(q.sent_at)))
        from public.mail_queue q where q.batch_id = (s.result ->> 'batch_id')::bigint) end) $$;

create or replace function public.admin_sched_act(p_id bigint, p_act text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.course_schedules%rowtype; v_r jsonb; v_n int := 0; v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  select * into s from public.course_schedules where sched_id = p_id for update;
  if not found then raise exception '找不到這一列'; end if;
  case p_act
    when 'send' then  -- 確認後寄出：承辦人看過後寄出
      if s.mail is null then raise exception '這一列不寄信'; end if;
      if s.state = 'done' then raise exception '這一列已經寄出了'; end if;
      v_r := public.admin_mail_send(s.mail || jsonb_build_object('course_id', s.course_id));
      update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = v_r where sched_id = p_id;
    when 'done' then update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = coalesce(result, '{}'::jsonb) || '{"note": "已處理"}' where sched_id = p_id;
    when 'skip' then update public.course_schedules set state = 'done', fired_at = coalesce(fired_at, now()), result = '{"note": "不寄了"}' where sched_id = p_id;
    when 'retry' then  -- 只重寄這一列寄送失敗的信
      if (s.result ->> 'batch_id') is null then raise exception '這一列沒有寄信紀錄'; end if;
      if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '') then raise exception '請先連結院內信箱'; end if;
      update public.mail_queue set status = 'queued', attempts = 0, next_at = now(), last_error = ''
       where batch_id = (s.result ->> 'batch_id')::bigint and status = 'failed';
      get diagnostics v_n = row_count;
      if v_n > 0 then perform public.mail_kick('tick'); end if;
      v_r := jsonb_build_object('count', v_n);
      update public.course_schedules set result = result - 'fail_ok' where sched_id = p_id;
    when 'failok' then  -- 失敗的信不重寄（例如信箱錯誤，已另外聯絡）
      update public.course_schedules set result = coalesce(result, '{}'::jsonb) || '{"fail_ok": true}' where sched_id = p_id;
    when 'pause' then update public.course_schedules set state = 'paused' where sched_id = p_id and state = 'active';
    when 'resume' then update public.course_schedules set state = 'active' where sched_id = p_id and state = 'paused';
    when 'delete' then
      if s.state = 'done' and s.mail is not null then raise exception '已寄出的列不能刪除，可以保留做紀錄'; end if;
      delete from public.course_schedules where sched_id = p_id;
    else raise exception '不支援的動作';
  end case;
  perform public.wcp_sched_sync(s.course_id);
  insert into public.audit_log (actor, action, table_name, record_id, after) values (v_by, 'sched.' || p_act, 'course_schedules', p_id::text, v_r);
  return jsonb_build_object('ok', true, 'result', v_r);
end $$;
