/* 12/21 出席頁顯示修改紀錄：承辦人手動輸入、清除、匯入的出席時間（學員自己掃 QR 不算修改）
   資料來源是原本就有的 audit_log（attendance 每次新增、修改、刪除都會自動記錄） */
create or replace function public.admin_att_log(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x.at_raw desc) from (
    select a.at as at_raw, public.wcp_tp(a.at) as at, a.actor, a.action,
           coalesce(r.name, '') as name, coalesce(r.emp_id, '') as emp_id,
           coalesce(s.seq, 0) as seq, coalesce(s.date::text, '') as date,
           public.wcp_tp((a.before ->> 'check_in_at')::timestamptz) as b_in, public.wcp_tp((a.before ->> 'check_out_at')::timestamptz) as b_out,
           public.wcp_tp((a.after ->> 'check_in_at')::timestamptz) as a_in, public.wcp_tp((a.after ->> 'check_out_at')::timestamptz) as a_out,
           coalesce(a.after ->> 'source', a.before ->> 'source', '') as source,
           (a.after ->> 'qualified')::boolean as qualified
      from public.audit_log a
      left join public.registrations r on r.reg_id = coalesce(a.after ->> 'reg_id', a.before ->> 'reg_id')
      left join public.sessions s on s.session_id = coalesce(a.after ->> 'session_id', a.before ->> 'session_id')
     where a.table_name = 'attendance' and a.actor <> 'system'
       and coalesce(a.after ->> 'course_id', a.before ->> 'course_id') = p_course
       -- 只留時間或判定有變的（例如只改組別、只重算分鐘的不列）
       and (a.action <> 'update' or (a.before ->> 'check_in_at') is distinct from (a.after ->> 'check_in_at')
            or (a.before ->> 'check_out_at') is distinct from (a.after ->> 'check_out_at')
            or (a.before ->> 'qualified') is distinct from (a.after ->> 'qualified'))
     order by a.at desc limit 200) x), '[]'::jsonb);
end $$;
revoke all on function public.admin_att_log(text) from public, anon;
grant execute on function public.admin_att_log(text) to authenticated;
