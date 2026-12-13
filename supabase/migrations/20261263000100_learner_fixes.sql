/* 學員端補強（12/13）
   ① 信件免登入連結：3 天內可重複使用（最多 20 次），避免信箱安全掃描先點開後學員要重新登入
   ② 沒有信箱的學員：承辦人首頁提醒，可只補空白信箱（不動已有的信箱）
   ③ 學員紀錄：點學員姓名看完整時間軸（報名、異動、寄信、出席確認、簽到） */

alter table public.login_links add column if not exists use_count integer not null default 0;

create or replace function public.wcp_login_link_use(p_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.login_links%rowtype; s public.staff%rowtype;
begin
  update public.login_links set used_at = coalesce(used_at, now()), use_count = use_count + 1
   where token_hash = p_hash and expires_at > now() and use_count < 20
  returning * into v;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'LINK_EXPIRED', 'message', '登入連結已失效（超過 3 天），請用員工代號與姓名登入');
  end if;
  select * into s from public.staff where emp_id = v.emp_id and active;
  return jsonb_build_object('ok', true, 'emp_id', v.emp_id, 'name', coalesce(s.name, v.name),
    'email', coalesce(nullif(s.email, ''), v.email), 'verified', s.emp_id is not null,
    'unit', coalesce(s.unit, ''), 'title', coalesce(s.title, ''), 'job', coalesce(s.job, ''));
end $$;

-- ② 還沒結束的課裡，沒有信箱的報名者
create or replace function public.admin_noemail() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x ->> 'first_at') from (
    select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'first_at', public.wcp_first_start(c.course_id),
             'first_txt', public.wcp_md_dow(public.wcp_first_start(c.course_id)), 'n', count(*),
             'names', jsonb_agg(r.name order by r.created_at),
             'fillable', count(*) filter (where exists (select 1 from public.staff s where s.emp_id = r.emp_id and s.active and s.email <> ''))) x
      from public.registrations r join public.courses c on c.course_id = r.course_id
     where r.status in ('registered', 'pending', 'waitlisted') and coalesce(r.email, '') = '' and coalesce(r.alt_email, '') = ''
       and c.status not in ('draft', 'cancelled')
       and coalesce((select max(s.date) from public.sessions s where s.course_id = c.course_id), current_date) >= (now() at time zone 'Asia/Taipei')::date
     group by c.course_id, c.title) q), '[]'::jsonb);
end $$;

create or replace function public.admin_fill_blank_emails(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_left jsonb;
begin
  perform public.admin_require();
  with u as (
    update public.registrations r set email = lower(s.email)
      from public.staff s
     where r.course_id = p_course and r.status <> 'cancelled' and coalesce(r.email, '') = '' and s.emp_id = r.emp_id and s.active and s.email <> ''
       and public.wcp_norm_name(s.name) = public.wcp_norm_name(r.name)
    returning r.reg_id)
  select count(*) into v_n from u;
  select coalesce(jsonb_agg(name), '[]'::jsonb) into v_left from public.registrations
   where course_id = p_course and status in ('registered', 'pending', 'waitlisted') and coalesce(email, '') = '' and coalesce(alt_email, '') = '';
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'registration.fill_blank_email', 'courses', p_course, jsonb_build_object('filled', v_n));
  return jsonb_build_object('ok', true, 'filled', v_n, 'left', v_left);
end $$;

-- ③ 一位學員在一門課的完整紀錄
create or replace function public.admin_reg_history(p_reg text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; v_items jsonb;
begin
  perform public.admin_require();
  select * into r from public.registrations where reg_id = p_reg;
  if not found then raise exception '找不到這筆報名'; end if;
  select coalesce(jsonb_agg(t order by t ->> 'ts'), '[]'::jsonb) into v_items from (
    select jsonb_build_object('ts', r.created_at, 'at', public.wcp_tp(r.created_at), 'type', 'reg',
             'text', case r.source when 'online' then '線上報名' when 'manual' then '承辦人手動新增' else '匯入（' || r.source || '）' end) t
    union all
    select jsonb_build_object('ts', e.created_at, 'at', public.wcp_tp(e.created_at), 'type', 'event',
             'text', case e.kind when 'self_cancel' then '學員自行取消' || coalesce('：' || nullif(e.data ->> 'reason', ''), '')
                                 when 'pre_no_cancel' then '回無法出席，報名已取消'
                                 when 'pre_no' then '回無法出席（未自動取消）'
                                 when 'promoted' then '候補轉正'
                                 when 'admin_cancel' then '承辦人取消' || case when e.undone_at is not null then '（已復原）' else '' end
                                 else e.kind end)
      from public.reg_events e where e.reg_id = p_reg
    union all
    select jsonb_build_object('ts', a.at, 'at', public.wcp_tp(a.at), 'type', 'audit',
             'text', case a.action when 'registration.undo_cancel' then '復原取消'
                                   when 'registration.update' then '承辦人修改報名資料'
                                   when 'registration.approve' then '承辦人審核通過'
                                   when 'insert' then '建立報名紀錄' when 'update' then '報名資料變更' when 'delete' then '刪除報名紀錄'
                                   else a.action end, 'by', a.actor)
      from public.audit_log a where a.record_id = p_reg and a.action not in ('registration.cancel')
    union all
    select jsonb_build_object('ts', coalesce(m.sent_at, m.created_at), 'at', public.wcp_tp(coalesce(m.sent_at, m.created_at)), 'type', 'mail',
             'text', public.wcp_mail_kind_label(m.kind) ||
               case m.status when 'sent' then '' when 'failed' then '（寄送失敗）' when 'skipped' then '（未寄出）' when 'held' then '（暫停中）' else '（排隊中）' end)
      from public.mail_queue m where m.reg_id = p_reg
    union all
    select jsonb_build_object('ts', p.submitted_at, 'at', public.wcp_tp(p.submitted_at), 'type', 'pre',
             'text', '出席確認：' || case when p.will_attend then '會出席' else '無法出席' end)
      from public.pre_confirms p where p.reg_id = p_reg and p.submitted_at is not null
    union all
    select jsonb_build_object('ts', coalesce(a.check_in_at, a.check_out_at), 'at', public.wcp_tp(coalesce(a.check_in_at, a.check_out_at)), 'type', 'att',
             'text', to_char(s.date, 'MM/DD') || ' 簽到' || coalesce(' ' || to_char(a.check_in_at at time zone 'Asia/Taipei', 'HH24:MI'), '') ||
               coalesce('、簽退 ' || to_char(a.check_out_at at time zone 'Asia/Taipei', 'HH24:MI'), '') || case when a.qualified then '（出席達標）' else '' end)
      from public.attendance a join public.sessions s on s.session_id = a.session_id
     where a.reg_id = p_reg and coalesce(a.check_in_at, a.check_out_at) is not null
  ) q;
  return jsonb_build_object('reg_id', r.reg_id, 'name', r.name, 'emp_id', r.emp_id, 'unit', r.unit, 'job', r.job_category,
    'email', r.email, 'alt_email', r.alt_email, 'phone', '', 'status', r.status, 'waitlist_no', r.waitlist_no,
    'cancel_reason', r.cancel_reason, 'items', v_items);
end $$;

create or replace function public.wcp_mail_kind_label(k text) returns text
language sql immutable set search_path = '' as $$
  select case k when 'reg_ok' then '報名成功信' when 'waitlist' then '候補通知信' when 'promoted' then '轉正通知信'
    when 'cancelled' then '取消通知信' when 'reminder' then '上課提醒信' when 'preconfirm' then '出席確認信'
    when 'survey' then '課後問卷信' when 'survey_nag' then '問卷提醒信' when 'notice' then '通知信' when 'reg_confirm' then '上課通知信' when 'confirm' then '上課通知信' when 'inquiry' then '詢問回覆信'
    when 'pending' then '待審核通知信' when 'rejected' then '未通過通知信' when 'invite' then '報名邀請信' else k || ' 信' end $$;

revoke all on function public.admin_noemail(), public.admin_fill_blank_emails(text), public.admin_reg_history(text) from public, anon;
grant execute on function public.admin_noemail(), public.admin_fill_blank_emails(text), public.admin_reg_history(text) to authenticated;
