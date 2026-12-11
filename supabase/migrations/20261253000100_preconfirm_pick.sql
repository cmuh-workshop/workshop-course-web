/* 課前確認信「範例三」＝出席確認信：寄給報名名單上勾選的正取學員（還沒回覆的人；每人每天最多一封） */
create or replace function public.admin_pre_send_regs(p_course text, p_regs text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_n integer; v_pick integer; v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到這門課'; end if;
  if not coalesce(c.preconfirm_on, false) then raise exception '請先開啟這門課的課前確認單'; end if;
  if now() >= coalesce(public.wcp_first_start(p_course), 'infinity'::timestamptz) then raise exception '課程已開始，不再寄出'; end if;
  select count(*) into v_pick from public.registrations r where r.course_id = p_course and r.reg_id = any (coalesce(p_regs, '{}'));
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name,
         jsonb_build_object('ref', 'pick-' || to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD')), 'queued', v_me
    from public.registrations r
   where r.course_id = p_course and r.reg_id = any (coalesce(p_regs, '{}')) and r.status = 'registered' and r.email <> ''
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception '沒有需要寄出的人（勾選的人都已回覆、不是正取、沒有信箱，或今天已寄過）'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_me, 'preconfirm.pick', 'courses', p_course, null, jsonb_build_object('count', v_n));
  return jsonb_build_object('queued', v_n, 'skipped', greatest(v_pick - v_n, 0));
end $$;
revoke all on function public.admin_pre_send_regs(text, text[]) from public, anon;
grant execute on function public.admin_pre_send_regs(text, text[]) to authenticated;
