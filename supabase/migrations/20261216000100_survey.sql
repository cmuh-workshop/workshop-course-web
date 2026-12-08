-- 課後問卷（每單元一份，沿用舊系統 SurveyService 的規則；預設題目＝「一鍵成真 Agent 實戰工作坊｜課後問卷」定稿版，一字不改）
-- - 有簽到這個單元的正取學員，於單元開始後到截止前填寫一次（截止＝上課日 +7 天 23:59，承辦人可為個別學員延長）
-- - 改題目時版本加 1，舊版題目存在 survey_history，舊填答依自己的版本統計
-- - 單元結束後寄「課後問卷」（當天 18:00；之後補簽到的人立即寄），截止前 2 天 09:00 寄「問卷提醒」給還沒填的人

create table public.survey_templates (
  template_id text primary key,
  name        text not null,
  questions   jsonb not null,
  is_default  boolean not null default false,
  updated_at  timestamptz not null default now()
);
alter table public.survey_templates enable row level security;
revoke all on public.survey_templates from anon, authenticated;
insert into public.survey_templates (template_id, name, questions, is_default)
values ('T1', '一鍵成真 Agent 實戰工作坊｜課後問卷（定稿版）', $q$[{"id":"A2","section":"A、基本資料","type":"single","text":"職類","req":true,"other":true,"opts":["醫師","護理","醫事職類（含醫技、藥師、治療師等）","行政"]},{"id":"A3","section":"A、基本資料","type":"single","text":"本單元出席情形","req":true,"opts":["全程參與","部分參與"]},{"id":"B1","section":"B、課程滿意度","type":"scale","text":"課程主題我有興趣","aspect":"內容","req":true},{"id":"B2","section":"B、課程滿意度","type":"scale","text":"課程內容符合我的工作需求","aspect":"內容","req":true},{"id":"B3","section":"B、課程滿意度","type":"scale","text":"課程的難易度適中","aspect":"內容","req":true},{"id":"B4","section":"B、課程滿意度","type":"scale","text":"實作練習的比例與安排恰當","aspect":"內容","req":true},{"id":"B5","section":"B、課程滿意度","type":"scale","text":"有適切的講義或教材輔助","aspect":"講師教材","req":true},{"id":"B6","section":"B、課程滿意度","type":"scale","text":"講師講解清楚、有條理","aspect":"講師教材","req":true},{"id":"B7","section":"B、課程滿意度","type":"scale","text":"講師及助教能即時回應我的問題","aspect":"講師教材","req":true},{"id":"B8","section":"B、課程滿意度","type":"scale","text":"課程時間長度與時段安排合適","aspect":"安排","req":true},{"id":"B9","section":"B、課程滿意度","type":"scale","text":"場地、網路與設備能支援上課需求","aspect":"安排","req":true},{"id":"B10","section":"B、課程滿意度","type":"scale","text":"整體而言，我對本單元課程感到滿意","aspect":"整體","req":true},{"id":"C1","section":"C、自我效能（課前／課後）","type":"prepost","text":"我能清楚掌握今天課程的核心知識","req":true},{"id":"C2","section":"C、自我效能（課前／課後）","type":"prepost","text":"我能操作或執行今天課程所教技能","req":true},{"id":"C3","section":"C、自我效能（課前／課後）","type":"prepost","text":"我能應用今天課程所教內容解決我所遇到的問題或工作任務","req":true},{"id":"D1","section":"D、質性回饋（選填）","type":"textarea","req":false,"text":"回顧今天的課程，您最有信心的是哪一部分？仍沒有把握的又是哪一部分？為什麼？"},{"id":"D2","section":"D、質性回饋（選填）","type":"textarea","req":false,"text":"為了讓您更有信心把所學應用到工作痛點，您希望未來的進階或延伸課程提供哪些內容或支援？"}]$q$::jsonb, true);

alter table public.sessions add column survey_questions jsonb;
alter table public.sessions add column survey_version integer not null default 1;
alter table public.sessions add column survey_history jsonb not null default '{}'::jsonb;
alter table public.sessions add column survey_denom integer;            -- 手動設定的實到人數（回收率分母）
alter table public.sessions add column survey_remind_last text not null default '';
update public.sessions set survey_questions = (select questions from public.survey_templates where is_default limit 1) where survey_questions is null;
update public.sessions set survey_due_at = ((date + 7) + time '23:59') at time zone 'Asia/Taipei' where survey_due_at is null and date is not null;

-- 新單元自動帶入預設題目；有日期就給截止時間
create function public.sessions_survey_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.survey_questions is null then new.survey_questions := (select questions from public.survey_templates where is_default limit 1); end if;
  if new.date is not null and (tg_op = 'INSERT' or new.date is distinct from old.date) then
    new.survey_due_at := ((new.date + 7) + time '23:59') at time zone 'Asia/Taipei';
  end if;
  return new;
end $$;
create trigger sessions_survey_default before insert or update of date, survey_questions on public.sessions
  for each row execute function public.sessions_survey_default();

alter table public.attendance add column survey_reopen_until timestamptz;

create table public.survey_responses (
  response_id    text primary key,                 -- session_id|reg_id
  course_id      text not null references public.courses (course_id) on delete cascade,
  session_id     text not null references public.sessions (session_id) on delete cascade,
  reg_id         text not null references public.registrations (reg_id) on delete cascade,
  survey_version integer not null default 1,
  answers        jsonb not null default '{}'::jsonb,
  tags           jsonb not null default '{}'::jsonb, -- {題目代號: [標籤]}
  submitted_at   timestamptz not null default now()
);
create index survey_responses_session_idx on public.survey_responses (session_id);
alter table public.survey_responses enable row level security;
revoke all on public.survey_responses from anon, authenticated;

/* ---------- 學員填寫（公開：員工代號＋姓名，且需有這個單元的簽到紀錄） ---------- */
create function public.wcp_sv_due(s public.sessions, a public.attendance) returns timestamptz language sql stable set search_path = '' as $$
  select case when a.survey_reopen_until is not null and (s.survey_due_at is null or a.survey_reopen_until > s.survey_due_at) then a.survey_reopen_until else s.survey_due_at end $$;
revoke all on function public.wcp_sv_due(public.sessions, public.attendance) from public, anon, authenticated;

create function public.wcp_sv_who(p_session text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype; r public.registrations%rowtype; a public.attendance%rowtype;
  v_emp text := public.wcp_norm_emp(p_emp); v_name text := trim(coalesce(p_name, '')); v_first text;
begin
  if v_emp = '' or v_name = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名', 'details', jsonb_build_array('請填員工代號與姓名')); end if;
  select name into v_first from public.registrations where emp_id = v_emp order by created_at limit 1;
  if v_first is not null and public.wcp_norm_name(v_first) <> public.wcp_norm_name(v_name) then
    return jsonb_build_object('ok', false, 'code', 'ID_MISMATCH', 'message', '員工代號與姓名不符，請洽承辦人');
  end if;
  select * into s from public.sessions where session_id = p_session;
  select * into c from public.courses where course_id = s.course_id;
  if s.session_id is null or c.course_id is null or c.status in ('draft', 'cancelled') then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到這個單元'); end if;
  select * into r from public.registrations where course_id = c.course_id and emp_id = v_emp and status = 'registered';
  if r.reg_id is not null then select * into a from public.attendance where att_id = s.session_id || '|' || r.reg_id; end if;
  if a.att_id is null or not (a.check_in_at is not null or a.qualified) then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE', 'message', '只有簽到這個單元的學員可以填寫');
  end if;
  if public.wcp_s_start(s) is not null and now() < public.wcp_s_start(s) then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN', 'message', '問卷將於單元開始後開放'); end if;
  return jsonb_build_object('ok', true, 'reg_id', r.reg_id, 'due', public.wcp_sv_due(s, a));
end $$;
revoke all on function public.wcp_sv_who(text, text, text) from public, anon, authenticated;

create function public.survey_form(p_session text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; s public.sessions%rowtype; p public.survey_responses%rowtype;
begin
  v := public.wcp_sv_who(p_session, p_emp, p_name);
  if not (v ->> 'ok')::boolean then return v; end if;
  select * into s from public.sessions where session_id = p_session;
  select * into p from public.survey_responses where response_id = p_session || '|' || (v ->> 'reg_id');
  if p.response_id is null and (v ->> 'due') is not null and now() >= (v ->> 'due')::timestamptz then
    return jsonb_build_object('ok', false, 'code', 'CLOSED', 'message', '問卷已截止，如需補填請洽承辦人');
  end if;
  return jsonb_build_object('ok', true, 'session_id', s.session_id, 'session_title', s.title,
    'course_title', (select title from public.courses where course_id = s.course_id),
    'version', s.survey_version, 'questions', coalesce(s.survey_questions, '[]'::jsonb),
    'due_at', public.wcp_tp((v ->> 'due')::timestamptz), 'submitted_at', case when p.response_id is null then null else public.wcp_tp(p.submitted_at) end);
end $$;

-- 依題目檢查答案；只保留題目中有的代號（與舊系統 clean_ 相同）
create function public.wcp_sv_clean(p_qs jsonb, p_ans jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare q jsonb; v jsonb; t text; lbl text; v_out jsonb := '{}'::jsonb; v_errs jsonb := '[]'::jsonb; v_empty boolean; v_max integer;
begin
  for q in select * from jsonb_array_elements(coalesce(p_qs, '[]'::jsonb)) loop
    v := coalesce(p_ans, '{}'::jsonb) -> (q ->> 'id'); lbl := '「' || (q ->> 'text') || '」';
    v_empty := v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and trim(v #>> '{}') = '')
      or (q ->> 'type' = 'prepost' and jsonb_typeof(v) = 'object' and coalesce(trim(v ->> 'pre'), '') = '' and coalesce(trim(v ->> 'post'), '') = '');
    if v_empty then
      if coalesce((q ->> 'req')::boolean, false) then v_errs := v_errs || to_jsonb('請回答' || lbl); end if;
      continue;
    end if;
    if q ->> 'type' = 'single' then
      t := trim(v #>> '{}');
      if (q -> 'opts') ? t or (coalesce((q ->> 'other')::boolean, false) and t ~ '^其他[：:]\s*\S' and char_length(t) <= 200) then v_out := v_out || jsonb_build_object(q ->> 'id', t);
      else v_errs := v_errs || to_jsonb(lbl || '的答案不在選項中'); end if;
    elsif q ->> 'type' = 'scale' then
      if (v #>> '{}') ~ '^[1-5]$' then v_out := v_out || jsonb_build_object(q ->> 'id', (v #>> '{}')::integer);
      else v_errs := v_errs || to_jsonb(lbl || '請選 1 到 5'); end if;
    elsif q ->> 'type' = 'prepost' then
      if jsonb_typeof(v) = 'object' and coalesce(v ->> 'pre', '') ~ '^[1-5]$' and coalesce(v ->> 'post', '') ~ '^[1-5]$' then
        v_out := v_out || jsonb_build_object(q ->> 'id', jsonb_build_object('pre', (v ->> 'pre')::integer, 'post', (v ->> 'post')::integer));
      else v_errs := v_errs || to_jsonb(lbl || '請分別選擇上課前與上課後（1 到 5）'); end if;
    else
      v_max := case when q ->> 'type' = 'textarea' then 2000 else 200 end; t := trim(v #>> '{}');
      if char_length(t) > v_max then v_errs := v_errs || to_jsonb(lbl || '最多 ' || v_max || ' 字'); else v_out := v_out || jsonb_build_object(q ->> 'id', t); end if;
    end if;
  end loop;
  return jsonb_build_object('answers', v_out, 'errs', v_errs);
end $$;
revoke all on function public.wcp_sv_clean(jsonb, jsonb) from public, anon, authenticated;

create function public.survey_submit(p_session text, p_emp text, p_name text, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; s public.sessions%rowtype; x jsonb;
begin
  v := public.wcp_sv_who(p_session, p_emp, p_name);
  if not (v ->> 'ok')::boolean then return v; end if;
  select * into s from public.sessions where session_id = p_session;
  if exists (select 1 from public.survey_responses where response_id = p_session || '|' || (v ->> 'reg_id')) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_SUBMITTED', 'message', '已填寫過，感謝您');
  end if;
  if (v ->> 'due') is not null and now() >= (v ->> 'due')::timestamptz then return jsonb_build_object('ok', false, 'code', 'CLOSED', 'message', '問卷已截止，如需補填請洽承辦人'); end if;
  x := public.wcp_sv_clean(s.survey_questions, p_answers);
  if jsonb_array_length(x -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下項目', 'details', x -> 'errs'); end if;
  insert into public.survey_responses (response_id, course_id, session_id, reg_id, survey_version, answers)
  values (p_session || '|' || (v ->> 'reg_id'), s.course_id, s.session_id, v ->> 'reg_id', s.survey_version, x -> 'answers')
  on conflict (response_id) do nothing;
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()));
end $$;
grant execute on function public.survey_form(text, text, text), public.survey_submit(text, text, text, jsonb) to anon, authenticated;

/* ---------- 承辦人：統計用的原始資料（統計在網頁端依舊系統規則計算） ---------- */
create function public.admin_lg_survey_raw(p_session text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s public.sessions%rowtype; c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into s from public.sessions where session_id = p_session;
  if not found then raise exception '找不到這個單元'; end if;
  select * into c from public.courses where course_id = s.course_id;
  return jsonb_build_object(
    'session', jsonb_build_object('session_id', s.session_id, 'course_id', c.course_id, 'course_title', c.title, 'seq', s.seq, 'title', s.title,
      'date', coalesce(s.date::text, ''), 'due_at', public.wcp_tp(s.survey_due_at), 'questions', coalesce(s.survey_questions, '[]'::jsonb),
      'version', s.survey_version, 'history', s.survey_history, 'denom', s.survey_denom, 'remind_last', s.survey_remind_last,
      'template_id', 'T1'),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', x.session_id, 'seq', x.seq, 'title', x.title, 'date', coalesce(x.date::text, '')) order by x.seq)
      from public.sessions x where x.course_id = c.course_id), '[]'::jsonb),
    'regs', coalesce((select jsonb_agg(jsonb_build_object('reg_id', r.reg_id, 'emp_id', r.emp_id, 'name', r.name, 'email', r.email, 'status', r.status,
        'in_unit', public.wcp_in_unit(r.reg_id, s.session_id),
        'checked', exists (select 1 from public.attendance a where a.att_id = s.session_id || '|' || r.reg_id and (a.check_in_at is not null or a.qualified))))
      from public.registrations r where r.course_id = c.course_id), '[]'::jsonb),
    'responses', coalesce((select jsonb_agg(jsonb_build_object('response_id', v.response_id, 'reg_id', v.reg_id, 'survey_version', v.survey_version,
        'answers', v.answers, 'tags', v.tags, 'submitted_at', public.wcp_tp(v.submitted_at)) order by v.submitted_at)
      from public.survey_responses v where v.session_id = s.session_id), '[]'::jsonb));
end $$;

-- 儲存題目（檢查在網頁端先做）：版本加 1，舊版題目存進 survey_history
create function public.admin_lg_survey_save(p_session text, p_questions jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype;
begin
  perform public.admin_require();
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then raise exception '至少要有 1 題'; end if;
  select * into s from public.sessions where session_id = p_session for update;
  if not found then raise exception '找不到這個單元'; end if;
  update public.sessions set survey_history = survey_history || jsonb_build_object(s.survey_version::text, coalesce(s.survey_questions, '[]'::jsonb)),
    survey_version = s.survey_version + 1, survey_questions = p_questions where session_id = p_session;
  return jsonb_build_object('survey_version', s.survey_version + 1);
end $$;

create function public.admin_lg_survey_denom(p_session text, p_n integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  if p_n < 0 or p_n > 100000 then raise exception '人數不正確'; end if;
  update public.sessions set survey_denom = nullif(p_n, 0) where session_id = p_session;
  return jsonb_build_object('denom', p_n);
end $$;

create function public.admin_lg_survey_reset(p_session text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  delete from public.survey_responses where session_id = p_session;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'survey.reset', 'survey_responses', p_session, jsonb_build_object('deleted', v_n));
  return jsonb_build_object('deleted', v_n);
end $$;

-- 為個別學員延長填寫期限（到該日 23:59）
create function public.admin_lg_survey_reopen(p_session text, p_emp text, p_date text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_reg text;
begin
  perform public.admin_require();
  if coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '資料有誤：請填寫延長到哪一天'; end if;
  select r.reg_id into v_reg from public.registrations r join public.sessions s on s.course_id = r.course_id
   where s.session_id = p_session and r.emp_id = public.wcp_norm_emp(p_emp) and r.status = 'registered';
  update public.attendance set survey_reopen_until = (p_date::date + time '23:59') at time zone 'Asia/Taipei' where att_id = p_session || '|' || v_reg;
  if not found then raise exception '這位學員沒有這個單元的出席紀錄'; end if;
  return jsonb_build_object('survey_reopen_until', p_date || ' 23:59');
end $$;

create function public.admin_lg_survey_tags(p_response text, p_question text, p_tags jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_clean jsonb;
begin
  perform public.admin_require();
  select coalesce(jsonb_agg(distinct left(trim(t), 20)) filter (where trim(t) <> ''), '[]'::jsonb) into v_clean from jsonb_array_elements_text(coalesce(p_tags, '[]'::jsonb)) t;
  if jsonb_array_length(v_clean) > 10 then raise exception '每則意見最多 10 個標籤'; end if;
  update public.survey_responses set tags = case when jsonb_array_length(v_clean) = 0 then tags - p_question else tags || jsonb_build_object(p_question, v_clean) end
   where response_id = p_response;
  if not found then raise exception '找不到這份填答'; end if;
  return jsonb_build_object('tags', v_clean);
end $$;

-- 寄問卷提醒信給勾選的未填者（{姓名}、{問卷連結} 代換；連結由網頁端提供）
create function public.admin_lg_survey_remind(p_session text, p_regs text[], p_subject text, p_body text, p_link text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sessions%rowtype; r record; v_n integer := 0; v_no jsonb := '[]';
begin
  perform public.admin_require();
  if coalesce(trim(p_subject), '') = '' or coalesce(trim(p_body), '') = '' then raise exception '請填寫主旨與內文'; end if;
  if position('{問卷連結}' in p_body) = 0 and position('{連結}' in p_body) = 0 then raise exception '內文要包含 {問卷連結}，學員才點得到問卷'; end if;
  if coalesce(p_link, '') !~ '^https?://' then raise exception '問卷連結不正確'; end if;
  if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '') then raise exception '請先在「寄信設定」連結院內信箱'; end if;
  select * into s from public.sessions where session_id = p_session;
  for r in select * from public.registrations x where x.course_id = s.course_id and x.status = 'registered' and x.reg_id = any (coalesce(p_regs, '{}'))
             and public.wcp_in_unit(x.reg_id, s.session_id) and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || x.reg_id) loop
    if r.email = '' then v_no := v_no || to_jsonb(r.name); continue; end if;
    perform public.mail_enqueue('notice', r.reg_id, r.course_id, r.email, r.name,
      jsonb_build_object('raw', true, 'subject', left(replace(trim(p_subject), '{姓名}', r.name), 150),
        'body', left(replace(replace(replace(trim(p_body), '{姓名}', r.name), '{問卷連結}', p_link), '{連結}', p_link), 6000)), coalesce(auth.jwt() ->> 'email', ''));
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception '沒有可寄送的對象（請勾選，且需有信箱）'; end if;
  update public.sessions set survey_remind_last = to_char(now() at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI') || '｜寄出 ' || v_n || ' 封' where session_id = p_session;
  return jsonb_build_object('queued', v_n, 'sent', v_n, 'noEmail', v_no, 'failed', '[]'::jsonb);
end $$;

revoke all on function public.admin_lg_survey_raw(text), public.admin_lg_survey_save(text, jsonb), public.admin_lg_survey_denom(text, integer),
  public.admin_lg_survey_reset(text), public.admin_lg_survey_reopen(text, text, text), public.admin_lg_survey_tags(text, text, jsonb),
  public.admin_lg_survey_remind(text, text[], text, text, text) from public, anon;
grant execute on function public.admin_lg_survey_raw(text), public.admin_lg_survey_save(text, jsonb), public.admin_lg_survey_denom(text, integer),
  public.admin_lg_survey_reset(text), public.admin_lg_survey_reopen(text, text, text), public.admin_lg_survey_tags(text, text, jsonb),
  public.admin_lg_survey_remind(text, text[], text, text, text) to authenticated;

/* ---------- 自動寄送：課後問卷、問卷提醒 ---------- */
alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag'));
create unique index mail_queue_survey_once on public.mail_queue (reg_id, kind, (extra ->> 'session_id')) where kind in ('survey', 'survey_nag');

-- 每小時：單元結束後，排給有簽到、還沒填、尚未截止的人（當天 18:00 寄；之後補簽到的人立即寄）；截止前 2 天 09:00 排「問卷提醒」
create function public.mail_schedule_surveys() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; v_k integer; v_on boolean;
begin
  select enabled and token_enc <> '' into v_on from public.mail_settings where id = 1;
  if not coalesce(v_on, false) then return 0; end if;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by, next_at)
  select 'survey', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('session_id', s.session_id, 'due', public.wcp_tp(public.wcp_sv_due(s, a))), 'queued', 'system',
         greatest(now(), (s.date + time '18:00') at time zone 'Asia/Taipei')
    from public.sessions s
    join public.courses c on c.course_id = s.course_id and c.status not in ('draft', 'cancelled')
    join public.attendance a on a.session_id = s.session_id and (a.check_in_at is not null or a.qualified)
    join public.registrations r on r.reg_id = a.reg_id and r.status = 'registered' and r.email <> ''
   where public.wcp_s_end(s) <= now() and s.date >= (now() at time zone 'Asia/Taipei')::date - 60
     and (public.wcp_sv_due(s, a) is null or now() < public.wcp_sv_due(s, a))
     and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || r.reg_id)
  on conflict do nothing;
  get diagnostics v_k = row_count; v_n := v_n + v_k;
  insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by, next_at)
  select 'survey_nag', r.reg_id, r.course_id, r.email, r.name, jsonb_build_object('session_id', s.session_id, 'due', public.wcp_tp(public.wcp_sv_due(s, a))), 'queued', 'system',
         greatest(now(), ((public.wcp_sv_due(s, a) at time zone 'Asia/Taipei')::date - 2 + time '09:00') at time zone 'Asia/Taipei')
    from public.sessions s
    join public.courses c on c.course_id = s.course_id and c.status not in ('draft', 'cancelled')
    join public.attendance a on a.session_id = s.session_id and (a.check_in_at is not null or a.qualified)
    join public.registrations r on r.reg_id = a.reg_id and r.status = 'registered' and r.email <> ''
   where public.wcp_sv_due(s, a) is not null
     and (public.wcp_sv_due(s, a) at time zone 'Asia/Taipei')::date - 2 = (now() at time zone 'Asia/Taipei')::date
     and now() < public.wcp_sv_due(s, a)
     and not exists (select 1 from public.survey_responses v where v.response_id = s.session_id || '|' || r.reg_id)
  on conflict do nothing;
  get diagnostics v_k = row_count; v_n := v_n + v_k;
  return v_n;
end $$;
revoke all on function public.mail_schedule_surveys() from public, anon, authenticated;

-- 寄信資料附上「這個單元是否已填問卷」，已填的就不寄問卷通知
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
  if m.reg_id is null then return v; end if;
  select * into r from public.registrations where reg_id = m.reg_id;
  return v || jsonb_build_object(
    'status', r.status, 'waitlist_no', r.waitlist_no, 'alt_email', r.alt_email, 'emp_id', r.emp_id,
    'survey_done', m.kind in ('survey', 'survey_nag') and exists (select 1 from public.survey_responses x where x.response_id = (m.extra ->> 'session_id') || '|' || r.reg_id),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours)
               from public.courses c where c.course_id = r.course_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
               where rs.reg_id = r.reg_id), '[]'::jsonb));
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-mail-surveys', '13 * * * *', 'select public.mail_schedule_surveys()');
  end if;
end $$;
