/* 防呆④：承辦人取消報名
   - 遞補加時間界線：開課後一律不遞補；開課前 48 小時內由承辦人決定要不要遞補（p_promote）
   - admin_cancel_preview：取消前先算出會遞補誰、距離開課多久，給確認框顯示 */

create or replace function public.admin_cancel_registration(p_reg text, p_reason text, p_promote boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_r public.registrations%rowtype; v_promo text; v_first timestamptz; v_go boolean;
begin
  perform public.admin_require();
  select * into v_r from public.registrations where reg_id = p_reg;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), '承辦人取消'), 200)
   where reg_id = p_reg;
  v_first := public.wcp_first_start(v_r.course_id);
  v_go := v_r.status in ('registered', 'pending')
          and (v_first is null or now() < v_first)
          and case when p_promote is null then (v_first is null or now() < v_first - interval '48 hours') else p_promote end;
  if v_go then v_promo := public.wcp_promote_next(v_r.course_id, v_r.job_category); end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo, 'promote_skipped', v_r.status in ('registered', 'pending') and not v_go);
end $$;

-- 舊的兩個參數版本：照新規則自動判斷（開課前 48 小時內與開課後不遞補）
create or replace function public.admin_cancel_registration(p_reg text, p_reason text) returns jsonb
language sql security definer set search_path = '' as $$
  select public.admin_cancel_registration(p_reg, p_reason, null::boolean) $$;

create or replace function public.admin_cancel_preview(p_regs text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_course text; v_first timestamptz; c public.courses%rowtype; v_quota boolean; v_names text[] := '{}'; v_pool text; v_k int; v_wait int;
begin
  perform public.admin_require();
  select course_id into v_course from public.registrations where reg_id = any (p_regs) limit 1;
  if v_course is null then raise exception '找不到這些報名'; end if;
  if exists (select 1 from public.registrations where reg_id = any (p_regs) and course_id <> v_course) then raise exception '一次只能取消同一門課的報名'; end if;
  select * into c from public.courses where course_id = v_course;
  v_first := public.wcp_first_start(v_course);
  v_quota := public.wcp_quota_on(c.audience_rule);
  -- 依名額池算出會遞補的人：每取消一位正取／待審核，就輪到同池候補的下一位
  for v_pool, v_k in
    select case when v_quota then public.wcp_pool(job_category) else '' end, count(*)::int
      from public.registrations where reg_id = any (p_regs) and status in ('registered', 'pending') group by 1
  loop
    v_names := v_names || array(select r.name from public.registrations r
      where r.course_id = v_course and r.status = 'waitlisted' and not (r.reg_id = any (p_regs))
        and (not v_quota or public.wcp_pool(r.job_category) = v_pool)
      order by r.waitlist_no, r.created_at limit v_k);
  end loop;
  select count(*) into v_wait from public.registrations where course_id = v_course and status = 'waitlisted';
  return jsonb_build_object('course_title', c.title,
    'first_txt', public.wcp_md_dow(v_first),
    'hours_left', case when v_first is null then null else round(extract(epoch from (v_first - now())) / 3600) end,
    'started', v_first is not null and now() >= v_first,
    'within48', v_first is not null and now() < v_first and now() >= v_first - interval '48 hours',
    'items', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'name', r.name, 'status', r.status) order by r.name)
                       from public.registrations r where r.reg_id = any (p_regs) and r.status <> 'cancelled'), '[]'::jsonb),
    'promote_names', to_jsonb(v_names), 'waitlisted', v_wait);
end $$;

revoke all on function public.admin_cancel_registration(text, text, boolean), public.admin_cancel_preview(text[]) from public, anon;
grant execute on function public.admin_cancel_registration(text, text, boolean), public.admin_cancel_preview(text[]) to authenticated;
