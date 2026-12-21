/* 第 1 步 人群統一：所有「人群」由這一支函式定義（名稱、算法、人數、名單）。
   名單頁長條、寄信頁「寄給誰」、通知排程表、待辦都用它，不再各自計算。
   人群代碼：
     registered 正取｜waitlisted 候補｜pending 待審核
     att_yes 會出席｜att_no 回覆無法出席（仍是正取，例如工作坊型過期限改申請取消）｜att_none 未回覆（已寄出席確認、沒回）｜att_unsent 尚未寄出（出席確認信）
     prereq 線上課程未完成｜no_regok 沒收到報名成功信｜noemail 沒有信箱｜failed 寄信失敗｜survey_todo 問卷未填（已簽到、可填、還沒填） */
create or replace function public.wcp_seg_regs(p_course text, p_seg text) returns table (reg_id text)
language sql stable security definer set search_path = '' as $$
  select g.reg_id from public.registrations g
   where g.course_id = p_course and g.status <> 'cancelled'
     and case p_seg
       when 'registered' then g.status = 'registered'
       when 'waitlisted' then g.status = 'waitlisted'
       when 'pending'    then g.status = 'pending'
       when 'att_yes' then g.status = 'registered'
         and exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null and x.will_attend)
       when 'att_no' then g.status = 'registered'
         and exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null and not x.will_attend)
       when 'att_none' then g.status = 'registered'
         and not exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null)
         and exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'preconfirm' and q.status = 'sent')
       when 'att_unsent' then g.status = 'registered'
         and not exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null)
         and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'preconfirm' and q.status = 'sent')
       when 'prereq' then g.status in ('registered', 'pending')
         and exists (select 1 from public.prereq_status ps where ps.reg_id = g.reg_id and not ps.done)
       when 'no_regok' then g.source <> 'import' and (
             (g.status = 'registered' and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind in ('reg_ok', 'promoted') and q.status = 'sent'))
          or (g.status = 'waitlisted' and not exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.kind = 'waitlist' and q.status = 'sent')))
       when 'noemail' then coalesce(g.email, '') = '' and coalesce(g.alt_email, '') = ''
       when 'failed' then exists (select 1 from public.mail_queue q where q.reg_id = g.reg_id and q.status = 'failed')
       when 'survey_todo' then g.status = 'registered' and public.wcp_nag_sessions(g.reg_id) > 0
       else false
     end $$;
revoke all on function public.wcp_seg_regs(text, text) from public, anon, authenticated;

create or replace function public.wcp_seg_list() returns text[] language sql immutable set search_path = '' as $$
  select array['registered', 'waitlisted', 'pending', 'att_yes', 'att_no', 'att_none', 'att_unsent', 'prereq', 'no_regok', 'noemail', 'failed', 'survey_todo'] $$;

-- 承辦人畫面：一門課所有人群的人數與名單（reg_id）
create or replace function public.admin_course_segments(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := '{}'::jsonb; s text; ids jsonb;
begin
  perform public.admin_require();
  foreach s in array public.wcp_seg_list() loop
    select coalesce(jsonb_agg(x.reg_id), '[]'::jsonb) into ids from public.wcp_seg_regs(p_course, s) x;
    v := v || jsonb_build_object(s, jsonb_build_object('n', jsonb_array_length(ids), 'regs', ids));
  end loop;
  return v;
end $$;
revoke all on function public.admin_course_segments(text) from public, anon;
grant execute on function public.admin_course_segments(text) to authenticated;
