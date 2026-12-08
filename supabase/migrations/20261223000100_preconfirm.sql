/* 學員課前確認單：填寫頁、名單上的確認狀態、課前 3 天自動寄確認單、承辦人補寄 */

create or replace function public.admin_lg_regs(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff boolean := exists (select 1 from public.staff);
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'reg_id', r.reg_id, 'course_id', r.course_id, 'emp_id', r.emp_id, 'name', r.name, 'unit', r.unit,
      'job_category', r.job_category, 'email', r.email, 'alt_email', r.alt_email, 'status', r.status, 'source', r.source,
      'waitlist_no', coalesce(to_jsonb(r.waitlist_no), '""'::jsonb), 'group_no', coalesce(r.group_no::text, ''),
      'session_ids', coalesce((select jsonb_agg(rs.session_id order by s.seq) from public.registration_sessions rs
                                 join public.sessions s on s.session_id = rs.session_id where rs.reg_id = r.reg_id), '[]'::jsonb),
      'needs', r.needs, 'created_at', public.wcp_tp(r.created_at), 'updated_at', public.wcp_tp(r.updated_at),
      'cancelled_at', public.wcp_tp(r.cancelled_at), 'cancel_reason', r.cancel_reason,
      'staff_check', case when not v_staff then ''
                          when st.emp_id is null then 'not_found'
                          when st.email <> '' and r.email <> '' and lower(st.email) <> lower(r.email) then 'mismatch'
                          else '' end,
      'pre', coalesce((select case when p.will_attend then 'yes' else 'no' end from public.pre_confirms p where p.reg_id = r.reg_id), ''),
      'pre_at', coalesce((select public.wcp_tp(p.submitted_at) from public.pre_confirms p where p.reg_id = r.reg_id), ''),
      -- 每種信最新一封的狀態（通知信欄）
      'mails', coalesce((select jsonb_agg(jsonb_build_object('kind', q.kind, 'status', q.status, 'at', public.wcp_tp(coalesce(q.sent_at, q.created_at)),
                                 'subject', coalesce(q.extra ->> 'subject', ''), 'error', q.last_error) order by q.mail_id)
                           from (select distinct on (q2.kind) q2.* from public.mail_queue q2 where q2.reg_id = r.reg_id
                                  order by q2.kind, q2.mail_id desc) q), '[]'::jsonb))
    order by case r.status when 'registered' then 0 when 'pending' then 1 when 'waitlisted' then 2 else 3 end,
             r.waitlist_no nulls first, r.created_at)
    from public.registrations r left join public.staff st on st.emp_id = r.emp_id
    where r.course_id = p_course), '[]'::jsonb);
end $$;

create or replace function public.wcp_mine(p_emp text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_id', r.reg_id, 'course_id', c.course_id, 'title', c.title, 'course_type', c.course_type, 'mode', c.mode,
    'venue', c.venue, 'status', r.status, 'waitlist_no', r.waitlist_no, 'created_at', r.created_at,
    'pre_needed', coalesce(c.preconfirm_on, false) or (jsonb_typeof(c.presurvey_questions) = 'array' and jsonb_array_length(c.presurvey_questions) > 0),
    'pre', (select jsonb_build_object('attend', p.will_attend, 'at', public.wcp_tp(p.submitted_at)) from public.pre_confirms p where p.reg_id = r.reg_id),
    'cert_category', coalesce(c.cert_category, ''), 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'window', public.wcp_window(c),
    'remind_days', (select case when s.enabled and s.token_enc <> '' then
                      (case when s.remind_d3 then '[3]'::jsonb else '[]'::jsonb end) || (case when s.remind_d1 then '[1]'::jsonb else '[]'::jsonb end)
                    else '[]'::jsonb end from public.mail_settings s where s.id = 1),
    'mail_sent_at', (select max(q.sent_at) from public.mail_queue q
                      where q.reg_id = r.reg_id and q.status = 'sent' and q.kind in ('reg_ok', 'waitlist', 'promoted')),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
        'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue,
        'seq', s.seq, 'hours', coalesce(s.hours, 0),
        'check_in', public.wcp_tp(a.check_in_at), 'check_out', public.wcp_tp(a.check_out_at),
        'minutes', coalesce(to_jsonb(a.minutes_present), '""'::jsonb), 'qualified', coalesce(a.qualified, false),
        'att_final', a.check_out_at is not null or a.source = 'teams' or coalesce(a.qualified, false),
        'survey_done', exists (select 1 from public.survey_responses v where v.session_id = s.session_id and v.reg_id = r.reg_id),
        'survey_open', public.wcp_tp(coalesce(s.survey_open_at, public.wcp_s_start(s))),
        'survey_due', public.wcp_tp(public.wcp_sv_due(s, a))) order by s.date, s.seq)
      from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
      left join public.attendance a on a.att_id = s.session_id || '|' || r.reg_id
      where rs.reg_id = r.reg_id), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from public.registrations r join public.courses c on c.course_id = r.course_id
  where r.emp_id = public.wcp_norm_emp(p_emp) and c.status <> 'draft' $$;

create function public.wcp_pre_needed(c public.courses) returns boolean language sql stable set search_path = '' as $$
  select coalesce(c.preconfirm_on, false) or (jsonb_typeof(c.presurvey_questions) = 'array' and jsonb_array_length(c.presurvey_questions) > 0) $$;
create function public.wcp_first_start(p_course text) returns timestamptz language sql stable security definer set search_path = '' as $$
  select min(public.wcp_s_start(s)) from public.sessions s where s.course_id = p_course $$;

-- 找這位學員在這門課的正取報名（員工代號＋姓名）
create function public.wcp_pre_reg(p_course text, p_emp text, p_name text) returns public.registrations
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype;
begin
  select x.* into r from public.registrations x join public.courses c on c.course_id = x.course_id and c.status <> 'draft'
   where x.course_id = p_course and x.emp_id = public.wcp_norm_emp(p_emp) and x.status = 'registered'
     and public.wcp_norm_name(x.name) = public.wcp_norm_name(coalesce(p_name, ''));
  return r;
end $$;

create function public.pre_form(p_course text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; p public.pre_confirms%rowtype;
begin
  if trim(coalesce(p_emp, '')) = '' or trim(coalesce(p_name, '')) = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名'); end if;
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  select * into p from public.pre_confirms where reg_id = r.reg_id;
  return jsonb_build_object('ok', true, 'course_title', c.title, 'preconfirm_on', coalesce(c.preconfirm_on, false),
    'questions', case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end,
    'will_attend', case when p.reg_id is null then null else to_jsonb(p.will_attend) end, 'answers', coalesce(p.answers, '{}'::jsonb),
    'submitted_at', coalesce(public.wcp_tp(p.submitted_at), ''),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''),
        'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
        'venue', coalesce(nullif(s.venue, ''), c.venue, '')) order by s.seq) from public.sessions s where s.course_id = c.course_id), '[]'::jsonb));
end $$;

create function public.pre_submit(p_course text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; v jsonb; v_att boolean := coalesce((p ->> 'will_attend')::boolean, true);
begin
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  v := public.wcp_clean_answers(case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end, p -> 'answers', v_att);
  if jsonb_array_length(v -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下題目', 'details', v -> 'errs'); end if;
  insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at) values (r.reg_id, p_course, v_att, v -> 'answers', now())
    on conflict (reg_id) do update set will_attend = excluded.will_attend, answers = excluded.answers, submitted_at = now();
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()));
end $$;

/* ---------- 寄課前確認單 ---------- */
alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm'));
-- 自動寄（ref=auto）每人一封；承辦人補寄（ref=nudge-日期）每人每天一封
create unique index mail_queue_preconfirm_once on public.mail_queue (reg_id, kind, (extra ->> 'ref')) where kind = 'preconfirm';

-- 每小時：第一單元開始前 3 天的 09:00 起，排給還沒填的正取學員
create function public.mail_schedule_preconfirm() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then return 0; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'auto'), 'queued', 'system'
    from public.courses c join public.registrations r on r.course_id = c.course_id and r.status = 'registered' and r.email <> ''
   where c.status in ('open', 'closed', 'running') and public.wcp_pre_needed(c)
     and now() >= ((public.wcp_first_start(c.course_id) at time zone 'Asia/Taipei')::date - 3 + time '09:00') at time zone 'Asia/Taipei'
     and now() < public.wcp_first_start(c.course_id)
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.mail_schedule_preconfirm() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-mail-preconfirm', '17 * * * *', 'select public.mail_schedule_preconfirm()');
  end if;
end $$;

-- 承辦人補寄（勾選還沒填的人；每人每天一封）
create function public.admin_lg_nudge_pre(p_course text, p_regs text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '' and enabled) then raise exception '請先在「寄信設定」連結院內信箱並開始寄送'; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
  select 'preconfirm', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('ref', 'nudge-' || to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD')), 'queued', coalesce(auth.jwt() ->> 'email', '')
    from public.registrations r
   where r.course_id = p_course and r.reg_id = any(p_regs) and r.status = 'registered' and r.email <> ''
     and not exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return jsonb_build_object('queued', v_n);
end $$;

-- 寄信資料：課前確認單加上「已填寫」與第一單元開始時間（已填或已開課就不寄）
create or replace function public.wcp_mail_data(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  m public.mail_queue%rowtype;
  r public.registrations%rowtype;
  v jsonb;
begin
  select * into m from public.mail_queue where mail_id = p_id;
  if not found then return null; end if;
  v := jsonb_build_object('mail_id', m.mail_id, 'kind', m.kind, 'to_email', m.to_email, 'to_name', m.to_name,
                          'extra', m.extra, 'attempts', m.attempts, 'reg_id', m.reg_id);
  if m.reg_id is null then
    if m.kind = 'thanks' then
      return v || jsonb_build_object('course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = m.course_id), 'sessions', '[]'::jsonb);
    end if;
    return v;
  end if;
  select * into r from public.registrations where reg_id = m.reg_id;
  return v || jsonb_build_object(
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email, 'emp_id', r.emp_id,
    'survey_done', m.kind in ('survey', 'survey_nag') and exists (select 1 from public.survey_responses x where x.response_id = (m.extra ->> 'session_id') || '|' || r.reg_id),
    'pre_done', m.kind = 'preconfirm' and exists (select 1 from public.pre_confirms p where p.reg_id = r.reg_id),
    'started', m.kind = 'preconfirm' and coalesce(now() >= public.wcp_first_start(r.course_id), false),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

revoke all on function public.wcp_pre_needed(public.courses), public.wcp_first_start(text), public.wcp_pre_reg(text, text, text) from public, anon, authenticated;
revoke all on function public.pre_form(text, text, text), public.pre_submit(text, text, text, jsonb) from public;
grant execute on function public.pre_form(text, text, text), public.pre_submit(text, text, text, jsonb) to anon, authenticated;
revoke all on function public.admin_lg_nudge_pre(text, text[]) from public, anon;
grant execute on function public.admin_lg_nudge_pre(text, text[]) to authenticated;
