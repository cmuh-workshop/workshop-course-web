-- 報名確認信（課前確認信「範例二」，12/11）：與開課通知同一套海報風格
-- 每門課一份內容（courses.confirm_mail）：主旨、開頭、報到時間、課前準備、LINE 共學群組（說明／邀請連結／QR 圖片網址）、上課須知
-- 上課日期時間、地點、時數、課程說明由課程設定自動帶入；寄給報名名單上勾選的人，一人一封（含查看或取消報名、加入行事曆）
alter table public.mail_queue drop constraint if exists mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite', 'inquiry', 'alert', 'lec_prep', 'reg_confirm'));

alter table public.courses add column if not exists confirm_mail jsonb;
-- 一鍵成真第二單元：依承辦人定稿的設計稿
update public.courses set confirm_mail = '{"subject": "【報名確認】一鍵成真 Agent 實戰工作坊（第二單元）12/18（五）上課通知與課前準備", "lead": "您已完成報名！以下是上課資訊與課前準備，請於 12/18 上課前完成，當天就能直接動手實作。", "prep": "💻 攜帶筆電｜可連網、已充飽電，課程全程動手實作\n🔑 個人 Gmail 帳號｜Apps Script 實作請統一用個人 Gmail（非院內帳號），會用到 Google 試算表與雲端硬碟，請先確認能登入\n🤖 AI 工具｜ChatGPT、Claude；建議付費版，免費版也能上課，沒有安裝也沒關係\n📝 工作痛點｜帶一個自己工作上的痛點或需求，當天以它為題目實作", "line_text": "請用手機掃描 QR Code 加入共學群組，課前可先交流問題，課後分享作品。", "notes": "課程簡報將於上課前一天提供。\n課堂中完成的實作作品，講師會請大家上傳到發布平台分享。\n若確定無法出席，請提早到「查看或取消報名」取消，把名額留給其他同仁。"}'::jsonb where course_id = 'C2026-002' and confirm_mail is null;

create function public.admin_confirm_mail_set(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v jsonb := '{}'::jsonb; k text; x text;
begin
  perform public.admin_require();
  if p is not null and jsonb_typeof(p) <> 'object' then raise exception '內容格式不正確'; end if;
  select confirm_mail into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  foreach k in array array['subject', 'lead', 'checkin', 'prep', 'line_text', 'line_url', 'line_qr', 'notes'] loop
    x := trim(coalesce(p ->> k, ''));
    if length(x) > (case k when 'subject' then 150 when 'checkin' then 200 when 'line_url' then 300 when 'line_qr' then 500 else 2000 end) then
      raise exception '%太長，請精簡', case k when 'subject' then '主旨' when 'lead' then '開頭說明' when 'checkin' then '報到時間' when 'prep' then '課前準備'
        when 'line_text' then 'LINE 群組說明' when 'notes' then '上課須知' else '網址' end;
    end if;
    if k = 'line_url' and x <> '' and x !~ '^https://(line\.me|lin\.ee)/' then raise exception 'LINE 邀請連結需以 https://line.me/ 或 https://lin.ee/ 開頭'; end if;
    if k = 'line_qr' and x <> '' and x !~ '^https://' then raise exception 'QR 圖片網址需以 https:// 開頭'; end if;
    if x <> '' then v := v || jsonb_build_object(k, x); end if;
  end loop;
  if v = '{}'::jsonb then v := null; end if;
  update public.courses set confirm_mail = v where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.confirm_mail', 'courses', p_course, jsonb_build_object('confirm_mail', v_old), jsonb_build_object('confirm_mail', v));
  return coalesce(v, '{}'::jsonb);
end $$;

-- 寄出：勾選的報名者一人一封；p_test＝只寄一封測試信給目前登入的承辦人（副本：這門課的「測試信另寄給」）
create function public.admin_reg_confirm_send(p_course text, p_regs text[], p_test boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; c public.courses%rowtype; v_n integer := 0; v_no jsonb := '[]'; v_me text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到這門課'; end if;
  if p_test then
    if v_me = '' then raise exception '讀不到你的信箱，請重新登入'; end if;
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('reg_confirm', null, p_course, v_me, '○○○', jsonb_build_object('test', true, 'cc', coalesce(c.test_cc, '')), 'queued', v_me);
    return jsonb_build_object('test', true, 'to', v_me, 'cc', coalesce(c.test_cc, ''));
  end if;
  for r in select * from public.registrations where course_id = p_course and status <> 'cancelled' and reg_id = any (coalesce(p_regs, '{}')) loop
    if coalesce(r.email, '') = '' then v_no := v_no || to_jsonb(r.name); continue; end if;
    perform public.mail_enqueue('reg_confirm', r.reg_id, r.course_id, r.email, r.name, '{}'::jsonb, v_me);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception '沒有可寄送的對象（請勾選報名者，且需有信箱）'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_me, 'reg_confirm.send', 'courses', p_course, null, jsonb_build_object('count', v_n));
  return jsonb_build_object('queued', v_n, 'noEmail', v_no);
end $$;
revoke all on function public.admin_confirm_mail_set(text, jsonb), public.admin_reg_confirm_send(text, text[], boolean) from public, anon;
grant execute on function public.admin_confirm_mail_set(text, jsonb), public.admin_reg_confirm_send(text, text[], boolean) to authenticated;

-- 寄信函式（伺服器端）預覽用：課程與全部單元
create function public.wcp_confirm_preview(p_course text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode, 'online_url', c.online_url,
                 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'description', c.description, 'confirm_mail', c.confirm_mail) from public.courses c where c.course_id = p_course),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.sessions s where s.course_id = p_course), '[]'::jsonb)) $$;
revoke all on function public.wcp_confirm_preview(text) from public, anon, authenticated;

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
                          'extra', m.extra, 'attempts', m.attempts, 'reg_id', m.reg_id, 'emp_id', m.emp_id);
  if m.kind = 'invite' then
    return v || jsonb_build_object(
      'registered', exists (select 1 from public.registrations g where g.course_id = m.course_id and g.emp_id = m.emp_id and g.status <> 'cancelled'),
      'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                   'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'status', c.status,
                   'capacity', c.capacity, 'quota', case when public.wcp_quota_on(coalesce(c.audience_rule, '{}'::jsonb)) then c.audience_rule -> 'quota' end,
                   'reg_close_at', to_char(c.reg_close_at at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'),
                   'closed', c.reg_close_at is not null and c.reg_close_at < now(), 'mail_content', c.mail_content)
                 from public.courses c where c.course_id = m.course_id),
      'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                   'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                   'venue', s.venue) order by s.date nulls last, s.seq)
                 from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
  end if;
  if m.reg_id is null then
    if m.kind = 'lec_prep' then  -- 講師課前確認：列出這位講師負責的單元（沒有指定就列全部）；lec_mail＝承辦人自訂文字
      return v || jsonb_build_object(
        'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                     'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'lec_mail', c.lec_mail) from public.courses c where c.course_id = m.course_id),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                     'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                     'venue', s.venue) order by s.date nulls last, s.seq)
                   from public.sessions s where s.course_id = m.course_id
                    and (s.lecturer_ids ? (m.extra ->> 'lecturer_id')
                         or not exists (select 1 from public.sessions z where z.course_id = m.course_id and z.lecturer_ids ? (m.extra ->> 'lecturer_id')))), '[]'::jsonb));
    end if;
    if m.kind = 'reg_confirm' then  -- 報名確認信的測試信：沒有報名紀錄，列出課程全部單元
      return v || jsonb_build_object(
        'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode, 'online_url', c.online_url,
                     'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'description', c.description, 'confirm_mail', c.confirm_mail) from public.courses c where c.course_id = m.course_id),
        'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                     'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'), 'venue', s.venue) order by s.date nulls last, s.seq)
                   from public.sessions s where s.course_id = m.course_id), '[]'::jsonb));
    end if;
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
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours, 'mail_content', c.mail_content,
                 'description', c.description, 'confirm_mail', c.confirm_mail)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;
