/* 12/14 出席確認：承辦人代為回覆（學員用電話、LINE 等回覆時）
   - 會出席：登記為會出席（不寄信）
   - 無法出席：前端先走一般取消流程（48 小時規則、可復原），取消後再登記回覆 */
alter table public.pre_confirms add column if not exists replied_by text;

create or replace function public.admin_pre_reply(p_reg text, p_attend boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; v_by text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  select * into r from public.registrations where reg_id = p_reg;
  if not found then raise exception '找不到這筆報名'; end if;
  if p_attend and r.status <> 'registered' then raise exception '只有正取可以登記會出席'; end if;
  if not p_attend and r.status <> 'cancelled' then raise exception '請先取消這筆報名，再登記無法出席'; end if;
  insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at, replied_by)
  values (r.reg_id, r.course_id, p_attend, '{}'::jsonb, now(), v_by)
  on conflict (reg_id) do update set will_attend = excluded.will_attend, submitted_at = now(), kept_at = null, replied_by = excluded.replied_by;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_by, 'pre.admin_reply', 'pre_confirms', r.reg_id, null, jsonb_build_object('course_id', r.course_id, 'will_attend', p_attend));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_pre_reply(text, boolean) from public, anon;
grant execute on function public.admin_pre_reply(text, boolean) to authenticated;
