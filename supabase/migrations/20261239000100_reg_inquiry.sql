-- 報名受阻時的立即回饋（12/10）
-- 報名者因資格被擋下（NOT_ELIGIBLE）時，可在報名頁直接通知承辦人：
-- 系統帶入員代、姓名、單位、名冊職類、執登、被擋原因；報名者選狀況、補充說明 → 寄信給承辦人（副本給報名者，回覆直接回給報名者）。
-- 同一人同一門課 24 小時內只能通知一次。收件承辦人放在 app_settings.inquiry_to。

alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite', 'inquiry'));

insert into public.app_settings (key, value) values
  ('inquiry_to', '["103620@tool.caaumed.org.tw", "033643@tool.caaumed.org.tw"]'::jsonb)
on conflict (key) do nothing;

create table public.reg_inquiries (
  inquiry_id   bigint generated always as identity primary key,
  course_id    text not null,
  emp_id       text not null,
  name         text not null default '',
  kind         text not null default '',
  message      text not null default '',
  reply_email  text not null default '',
  reasons      jsonb not null default '[]'::jsonb,
  mail_id      bigint,
  created_at   timestamptz not null default now()
);
create index reg_inquiries_emp_idx on public.reg_inquiries (course_id, emp_id, created_at desc);
alter table public.reg_inquiries enable row level security;
revoke all on public.reg_inquiries from anon, authenticated;

-- 對話框要顯示的資料（只給登入的本人；不含身分證等個資）
create function public.wcp_inquiry_ctx(p_emp text, p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp text := public.wcp_norm_emp(p_emp);
  s public.staff%rowtype;
  c public.courses%rowtype;
  v_scr jsonb;
  v_last timestamptz;
begin
  select * into c from public.courses where course_id = p_course;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這門課程'); end if;
  select * into s from public.staff where emp_id = v_emp;
  v_scr := public.wcp_screen(p_course, v_emp);
  select max(created_at) into v_last from public.reg_inquiries where course_id = p_course and emp_id = v_emp;
  return jsonb_build_object('ok', true,
    'emp_id', v_emp, 'name', coalesce(s.name, ''), 'unit', coalesce(s.unit, ''), 'email', coalesce(s.email, ''),
    'job', trim(concat_ws('／', nullif(trim(coalesce(s.job, '')), ''), nullif(trim(coalesce(s.title, '')), ''))),
    'license', coalesce(s.license, ''), 'in_roster', s.emp_id is not null,
    'verdict', v_scr ->> 'verdict', 'reasons', coalesce(v_scr -> 'reasons', '[]'::jsonb), 'job_cat', coalesce(v_scr ->> 'job', ''),
    'course_title', c.title, 'first_date', (select min(x.date) from public.sessions x where x.course_id = c.course_id),
    'sent_at', public.wcp_tp(v_last), 'can_send', v_last is null or v_last < now() - interval '24 hours');
end $$;

-- 送出：寄給承辦人（一封信，收件人＝所有承辦人，副本與回覆＝報名者）
create function public.wcp_inquiry_send(p_emp text, p_name text, p_course text, p_kind text, p_message text, p_reply text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp   text := public.wcp_norm_emp(p_emp);
  v_ctx   jsonb := public.wcp_inquiry_ctx(p_emp, p_course);
  v_to    text;
  v_reply text := lower(trim(coalesce(p_reply, '')));
  v_id    bigint;
  v_mail  bigint;
  c       public.courses%rowtype;
  v_quota jsonb;
begin
  if not (v_ctx ->> 'ok')::boolean then return v_ctx; end if;
  if not (v_ctx ->> 'can_send')::boolean then
    return jsonb_build_object('ok', false, 'code', 'TOO_SOON', 'message', '您已在 ' || (v_ctx ->> 'sent_at') || ' 通知過承辦人，24 小時內不用再送；承辦人會回信給您。');
  end if;
  if v_reply = '' then v_reply := lower(coalesce(v_ctx ->> 'email', '')); end if;
  if v_reply !~ '^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$' then
    return jsonb_build_object('ok', false, 'code', 'BAD_EMAIL', 'message', '請填寫正確的回覆信箱');
  end if;
  select string_agg(lower(trim(x)), ',') into v_to
    from jsonb_array_elements_text(coalesce((select value from public.app_settings where key = 'inquiry_to'), '[]'::jsonb)) x
   where trim(x) <> '';
  if coalesce(v_to, '') = '' then return jsonb_build_object('ok', false, 'code', 'NO_ORGANIZER', 'message', '目前無法通知承辦人，請改用電話聯絡教學部'); end if;
  select * into c from public.courses where course_id = p_course;
  if public.wcp_quota_on(coalesce(c.audience_rule, '{}'::jsonb)) then
    v_quota := jsonb_build_object('doctor', c.audience_rule -> 'quota' -> 'doctor', 'medical', c.audience_rule -> 'quota' -> 'medical',
      'doctor_taken', public.wcp_pool_taken(c.course_id, 'doctor'), 'medical_taken', public.wcp_pool_taken(c.course_id, 'medical'));
  end if;

  insert into public.reg_inquiries (course_id, emp_id, name, kind, message, reply_email, reasons)
  values (p_course, v_emp, coalesce(nullif(v_ctx ->> 'name', ''), left(trim(coalesce(p_name, '')), 40)), left(trim(coalesce(p_kind, '')), 60),
          left(trim(coalesce(p_message, '')), 1000), v_reply, v_ctx -> 'reasons')
  returning inquiry_id into v_id;

  v_mail := public.mail_enqueue('inquiry', null, p_course, v_to, '承辦人',
    jsonb_build_object('inquiry_id', v_id, 'emp_id', v_emp, 'name', coalesce(nullif(v_ctx ->> 'name', ''), left(trim(coalesce(p_name, '')), 40)),
      'unit', v_ctx ->> 'unit', 'job', v_ctx ->> 'job', 'license', v_ctx ->> 'license', 'in_roster', v_ctx -> 'in_roster',
      'reasons', v_ctx -> 'reasons', 'kind', left(trim(coalesce(p_kind, '')), 60), 'message', left(trim(coalesce(p_message, '')), 1000),
      'reply', v_reply, 'course_title', c.title, 'first_date', v_ctx ->> 'first_date', 'capacity', c.capacity, 'quota', v_quota,
      'at', public.wcp_tp(now())), 'learner');
  update public.reg_inquiries set mail_id = v_mail where inquiry_id = v_id;
  return jsonb_build_object('ok', true, 'sent_at', public.wcp_tp(now()), 'reply', v_reply,
    'to', (select jsonb_agg(x) from unnest(string_to_array(v_to, ',')) x));
end $$;

revoke all on function public.wcp_inquiry_ctx(text, text), public.wcp_inquiry_send(text, text, text, text, text, text) from public, anon, authenticated;
