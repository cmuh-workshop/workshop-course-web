-- 第二階段：總控台改回舊系統版面
-- 舊版面（legacy/html/admin.html）用到、新平台還沒有的資料與功能：
-- 1) 講師名單（各課程共用，單元各自指定講師）；課程的公開講師介紹（courses.lecturers）由此自動整理
-- 2) 我的待辦（發布課程時依範本產生，可勾選、新增、刪除）
-- 3) 舊版面需要的課程、名單格式（時間一律台灣時間 'YYYY-MM-DD HH:mm'），以及名單操作：手動新增、修改、匯入、核准、
--    從全院名冊補齊、勾選寄課前確認信、全院名冊上傳、查詢學員紀錄
-- 全部經 admin_lg_ 函式（函式內先檢查承辦人身分），網頁不能直接讀寫資料表。

/* ---------- 講師名單 ---------- */
create table public.lecturers (
  lecturer_id  text primary key,
  name         text not null,
  email        text not null default '',
  title        text not null default '',
  unit         text not null default '',
  bio          text not null default '',
  access_key   uuid not null default gen_random_uuid(),   -- 講師專屬連結用（講師頁轉換後使用）
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.lecturers enable row level security;
revoke all on public.lecturers from anon, authenticated;
create trigger lecturers_touch before update on public.lecturers for each row execute function public.touch_updated_at();

alter table public.sessions add column lecturer_ids jsonb not null default '[]'::jsonb;

/* ---------- 我的待辦 ---------- */
create table public.tasks (
  task_id   text primary key,
  course_id text not null references public.courses (course_id) on delete cascade,
  title     text not null,
  due_date  date,
  done      boolean not null default false,
  done_at   timestamptz,
  done_by   text not null default '',
  note      text not null default ''
);
create index tasks_course_idx on public.tasks (course_id);
create table public.task_templates (
  template_task_id text primary key,
  title            text not null,
  offset_days      integer not null default 0   -- 相對第一個單元日期（負數＝課前）
);
alter table public.tasks enable row level security;
alter table public.task_templates enable row level security;
revoke all on public.tasks, public.task_templates from anon, authenticated;
insert into public.task_templates values ('TT1', '確認場地與設備', -14), ('TT2', '寄出課前通知', -3), ('TT3', '結案報告', 14);

/* ---------- 既有課程的講師介紹搬進講師名單（同姓名＋職稱視為同一人），並指定給該課程所有單元 ---------- */
do $$
declare c record; l jsonb; v_id text; v_ids jsonb; n integer := 0;
begin
  for c in select course_id, lecturers from public.courses where jsonb_array_length(lecturers) > 0 loop
    v_ids := '[]'::jsonb;
    for l in select * from jsonb_array_elements(c.lecturers) loop
      select lecturer_id into v_id from public.lecturers where name = l ->> 'name' and title = coalesce(l ->> 'title', '');
      if v_id is null then
        n := n + 1;
        v_id := 'L' || lpad(((select count(*) from public.lecturers) + 1)::text, 3, '0');
        insert into public.lecturers (lecturer_id, name, title, bio) values (v_id, l ->> 'name', coalesce(l ->> 'title', ''), coalesce(l ->> 'bio', ''));
      end if;
      v_ids := v_ids || to_jsonb(v_id);
      v_id := null;
    end loop;
    update public.sessions set lecturer_ids = v_ids where course_id = c.course_id;
  end loop;
end $$;

/* ---------- 共用小工具 ---------- */
-- 台灣時間文字：'YYYY-MM-DD HH:mm'（空值回 ''）
create function public.wcp_tp(t timestamptz) returns text language sql stable set search_path = '' as $$
  select coalesce(to_char(t at time zone 'Asia/Taipei', 'YYYY-MM-DD HH24:MI'), '') $$;
-- 'YYYY-MM-DD HH:mm'（台灣時間）→ timestamptz；空白回 null
create function public.wcp_from_tp(s text) returns timestamptz language sql stable set search_path = '' as $$
  select case when coalesce(trim(s), '') = '' then null
              else (replace(trim(s), 'T', ' ')::timestamp at time zone 'Asia/Taipei') end $$;
-- 舊系統的課程狀態：報名中的課程過了截止時間顯示「截止」，第一個單元當天起顯示「進行中」
create function public.wcp_eff_status(c public.courses) returns text language sql stable set search_path = '' as $$
  select case
    when c.status not in ('open', 'closed') then c.status
    when (select min(s.date) from public.sessions s where s.course_id = c.course_id) <= (now() at time zone 'Asia/Taipei')::date then 'running'
    when c.status = 'closed' or (c.reg_close_at is not null and now() >= c.reg_close_at) then 'closed'
    else 'open' end $$;
-- 課程的公開講師介紹：依單元順序整理講師名單（報名頁與課程頁顯示）
create function public.wcp_sync_course_lecturers(p_course text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.courses c set lecturers = coalesce((
    select jsonb_agg(jsonb_build_object('name', l.name, 'title', l.title, 'bio', l.bio) order by x.first_seq, x.pos)
      from (select ids.id, min(s.seq * 100 + ids.n) first_seq, min(ids.n) pos
              from public.sessions s cross join lateral jsonb_array_elements_text(s.lecturer_ids) with ordinality as ids(id, n)
             where s.course_id = p_course group by ids.id) x
      join public.lecturers l on l.lecturer_id = x.id), '[]'::jsonb)
  where c.course_id = p_course;
end $$;
revoke all on function public.wcp_tp(timestamptz), public.wcp_from_tp(text), public.wcp_eff_status(public.courses),
  public.wcp_sync_course_lecturers(text) from public, anon, authenticated;

-- 匯入名單時不寄報名成功信：交易內設定 wcp.no_mail = 1
create or replace function public.mail_on_registration() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_kind  text;
  v_admin text := nullif(auth.jwt() ->> 'email', '');  -- 承辦人在總控台操作才有值；學員經 wcp_ 函式為空
  v_extra jsonb := '{}'::jsonb;
begin
  if coalesce(current_setting('wcp.no_mail', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' then
    v_kind := case new.status when 'registered' then 'reg_ok' when 'waitlisted' then 'waitlist' end;
    if v_kind = 'waitlist' then v_extra := jsonb_build_object('waitlist_no', new.waitlist_no); end if;
  elsif new.status is distinct from old.status then
    if old.status = 'waitlisted' and new.status = 'registered' then v_kind := 'promoted';
    elsif new.status = 'cancelled' then
      v_kind := 'cancelled';
      v_extra := jsonb_build_object('by_admin', v_admin is not null, 'reason', new.cancel_reason);
    end if;
  end if;
  if v_kind is null or coalesce(new.email, '') = '' then return new; end if;
  perform public.mail_enqueue(v_kind, new.reg_id, new.course_id, new.email, new.name, v_extra, coalesce(v_admin, 'system'));
  return new;
end $$;

/* ---------- 課程列表 ---------- */
create function public.admin_lg_courses() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x ->> 'first_date' desc nulls first, x ->> 'course_id' desc) from (
    select jsonb_build_object(
      'course_id', c.course_id, 'title', c.title, 'status', public.wcp_eff_status(c),
      'first_date', coalesce(d.first, ''), 'last_date', coalesce(d.last, ''), 'dates', coalesce(d.dates, '[]'::jsonb),
      'registered', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'registered'),
      'pending', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'pending'),
      'waitlisted', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'),
      'capacity', c.capacity,
      'open_tasks', (select count(*) from public.tasks t where t.course_id = c.course_id and not t.done),
      'reg_open_at', public.wcp_tp(c.reg_open_at), 'reg_close_at', public.wcp_tp(c.reg_close_at),
      'created_at', public.wcp_tp(c.created_at),
      'cert_hours', coalesce(c.cert_hours, (select sum(s.hours) from public.sessions s where s.course_id = c.course_id), 0),
      'course_type', c.course_type, 'mode', c.mode) as x
    from public.courses c
    left join lateral (select min(s.date)::text first, max(s.date)::text last,
                              jsonb_agg(s.date::text order by s.date) dates
                         from public.sessions s where s.course_id = c.course_id and s.date is not null) d on true
    where c.status <> 'cancelled') t), '[]'::jsonb);
end $$;

/* ---------- 單一課程：課程、單元、待辦 ---------- */
create function public.admin_lg_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程：%', p_course; end if;
  return jsonb_build_object(
    'course', jsonb_build_object(
      'course_id', c.course_id, 'title', c.title, 'description', c.description, 'mode', c.mode, 'venue', c.venue,
      'online_url', c.online_url, 'organizer_email', c.organizer_email, 'capacity', c.capacity, 'waitlist_on', c.waitlist_on,
      'reg_open_at', public.wcp_tp(c.reg_open_at), 'reg_close_at', public.wcp_tp(c.reg_close_at),
      'audience_rule', coalesce(c.audience_rule, '{"job_categories": [], "units": []}'::jsonb),
      'preconfirm_on', c.preconfirm_on, 'presurvey_questions', c.presurvey_questions, 'grouping_on', c.grouping_on,
      'cert_template_id', c.cert_template_id, 'status', public.wcp_eff_status(c), 'saved_status', c.status,
      'created_by', c.created_by, 'created_at', public.wcp_tp(c.created_at), 'updated_at', public.wcp_tp(c.updated_at),
      'survey_due_at', public.wcp_tp(c.survey_due_at),
      'cert_category', c.cert_category, 'cert_item', c.cert_item, 'cert_hours', coalesce(to_jsonb(c.cert_hours), '""'::jsonb),
      'course_type', c.course_type, 'elearning_course_no', c.elearning_course_no, 'lecturers', c.lecturers),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object(
        'session_id', s.session_id, 'course_id', s.course_id, 'seq', s.seq, 'title', s.title,
        'date', coalesce(s.date::text, ''), 'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''),
        'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''), 'hours', coalesce(to_jsonb(s.hours), '""'::jsonb),
        'lecturer_ids', s.lecturer_ids, 'venue', s.venue, 'online_url', s.online_url,
        'materials_due_at', public.wcp_tp(s.materials_due_at), 'survey_due_at', public.wcp_tp(s.survey_due_at)) order by s.seq)
      from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
        'task_id', t.task_id, 'course_id', t.course_id, 'title', t.title, 'due_date', coalesce(t.due_date::text, ''),
        'done', t.done, 'done_at', public.wcp_tp(t.done_at), 'done_by', t.done_by, 'note', t.note) order by t.due_date nulls last, t.task_id)
      from public.tasks t where t.course_id = p_course), '[]'::jsonb));
end $$;

/* ---------- 報名名單（含全院名冊比對、每人收信紀錄） ---------- */
create function public.admin_lg_regs(p_course text) returns jsonb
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
      'pre', '', 'pre_at', '',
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

/* ---------- 儲存課程（新增或修改；欄位檢查在網頁端先做，這裡再擋必要項目） ---------- */
create function public.admin_lg_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id   text := nullif(trim(coalesce(p ->> 'course_id', '')), '');
  v_old  text[];
  v_s    jsonb;
  v_i    integer := 0;
  v_sid  text;
  v_max  integer;
  v_cap  integer;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception '請填課程名稱'; end if;
  v_cap := case when coalesce(p ->> 'capacity', '') ~ '^\d+$' then (p ->> 'capacity')::integer else 0 end;
  if v_id is null then
    v_id := public.admin_next_course_id();
    insert into public.courses (course_id, title, created_by) values (v_id, trim(p ->> 'title'), coalesce(auth.jwt() ->> 'email', ''));
  elsif not exists (select 1 from public.courses where course_id = v_id) then
    raise exception '找不到課程：%', v_id;
  elsif exists (select 1 from public.courses where course_id = v_id and status = 'done') then
    raise exception '已結案的課程不能再修改';
  end if;
  update public.courses set
    title = trim(p ->> 'title'),
    description = coalesce(p ->> 'description', ''),
    course_type = coalesce(nullif(p ->> 'course_type', ''), course_type),
    mode = coalesce(nullif(p ->> 'mode', ''), 'onsite'),
    venue = coalesce(p ->> 'venue', ''),
    online_url = coalesce(p ->> 'online_url', ''),
    organizer_email = coalesce(p ->> 'organizer_email', ''),
    capacity = v_cap,
    waitlist_on = coalesce((p ->> 'waitlist_on')::boolean, false),
    reg_open_at = public.wcp_from_tp(p ->> 'reg_open_at'),
    reg_close_at = public.wcp_from_tp(p ->> 'reg_close_at'),
    audience_rule = coalesce(p -> 'audience_rule', audience_rule),
    preconfirm_on = coalesce((p ->> 'preconfirm_on')::boolean, false),
    presurvey_questions = case when jsonb_typeof(p -> 'presurvey_questions') = 'array' then p -> 'presurvey_questions' else null end,
    grouping_on = coalesce((p ->> 'grouping_on')::boolean, false),
    cert_template_id = coalesce(p ->> 'cert_template_id', ''),
    cert_category = coalesce(p ->> 'cert_category', ''),
    cert_item = case when coalesce(p ->> 'cert_category', '') = '' then '' else coalesce(p ->> 'cert_item', '') end,
    cert_hours = case when coalesce(p ->> 'cert_hours', '') ~ '^\d+(\.\d+)?$' then (p ->> 'cert_hours')::numeric end
  where course_id = v_id;

  -- 單元依位置就地更新（保留單元編號，報名、簽到都還掛在原單元），多的新增、少的刪除
  select coalesce(array_agg(session_id order by seq), '{}') into v_old from public.sessions where course_id = v_id;
  if exists (select 1 from public.registration_sessions rs
              where rs.session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :])
                and exists (select 1 from public.registrations r where r.reg_id = rs.reg_id and r.status <> 'cancelled')) then
    raise exception '已有報名的單元不能刪除';
  end if;
  delete from public.sessions where session_id = any (v_old[jsonb_array_length(coalesce(p -> 'sessions', '[]')) + 1 :]);
  update public.sessions set seq = seq + 1000 where course_id = v_id;   -- 先避開 (course_id, seq) 重複
  select coalesce(max(substring(session_id from '-(\d+)$')::integer), 0) into v_max from public.sessions where course_id = v_id;
  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_i := v_i + 1;
    if v_i <= cardinality(v_old) then v_sid := v_old[v_i];
    else
      v_max := v_max + 1; v_sid := v_id || '-' || v_max;
      insert into public.sessions (session_id, course_id, seq) values (v_sid, v_id, 1000 + v_i + 500);
    end if;
    update public.sessions set
      seq = v_i,
      title = coalesce(v_s ->> 'title', ''),
      date = case when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (v_s ->> 'date')::date end,
      start_time = case when coalesce(v_s ->> 'start_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'start_time')::time end,
      end_time = case when coalesce(v_s ->> 'end_time', '') ~ '^\d{1,2}:\d{2}' then (v_s ->> 'end_time')::time end,
      hours = case when coalesce(v_s ->> 'hours', '') ~ '^\d+(\.\d+)?$' then (v_s ->> 'hours')::numeric end,
      lecturer_ids = case when jsonb_typeof(v_s -> 'lecturer_ids') = 'array' then v_s -> 'lecturer_ids' else '[]'::jsonb end,
      venue = coalesce(v_s ->> 'venue', ''),
      online_url = coalesce(v_s ->> 'online_url', ''),
      materials_due_at = public.wcp_from_tp(v_s ->> 'materials_due_at'),
      survey_due_at = case when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
                           then ((v_s ->> 'date')::date + 7 + time '23:59') at time zone 'Asia/Taipei' end
    where session_id = v_sid;
  end loop;
  perform public.wcp_sync_course_lecturers(v_id);
  return jsonb_build_object('course_id', v_id);
end $$;

/* ---------- 發布：再檢查一次必要項目，產生待辦 ---------- */
create function public.admin_lg_publish(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_first date; v_last date; v_errs text[] := '{}';
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程：%', p_course; end if;
  if c.status <> 'draft' then raise exception '已發布的課程請在各分頁修改'; end if;
  if c.capacity <= 0 then v_errs := v_errs || '名額需為正整數'::text; end if;
  if not exists (select 1 from public.sessions where course_id = p_course) then v_errs := v_errs || '請填上課日期與時間'::text; end if;
  if c.mode <> 'async' and exists (select 1 from public.sessions where course_id = p_course and (date is null or start_time is null or end_time is null or coalesce(hours, 0) <= 0)) then
    v_errs := v_errs || '上課時間缺少日期、開始／結束時間或時數'::text;
  end if;
  if c.reg_open_at is null or c.reg_close_at is null then v_errs := v_errs || '請設定報名開始與截止時間'::text; end if;
  if cardinality(v_errs) > 0 then raise exception '還不能發布：%', array_to_string(v_errs, '；'); end if;
  select min(date), max(date) into v_first, v_last from public.sessions where course_id = p_course;
  update public.courses set status = 'open',
    survey_due_at = case when v_last is not null then (v_last + 7 + time '23:59') at time zone 'Asia/Taipei' end
  where course_id = p_course;
  if not exists (select 1 from public.tasks where course_id = p_course) then
    insert into public.tasks (task_id, course_id, title, due_date)
    select p_course || '-T' || row_number() over (order by t.offset_days, t.template_task_id), p_course, t.title,
           case when v_first is not null then v_first + t.offset_days end
      from public.task_templates t;
  end if;
  return jsonb_build_object('course_id', p_course, 'status', 'open');
end $$;

/* ---------- 結案 ---------- */
create function public.admin_lg_finish(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if public.wcp_eff_status(c) not in ('running', 'closed') then raise exception '這門課目前不能結案'; end if;
  update public.courses set status = 'done' where course_id = p_course;
  return jsonb_build_object('course_id', p_course, 'status', 'done');
end $$;

/* ---------- 複製課程：內容、講師、單元（日期與報名時間清空）複製成新的草稿 ---------- */
create function public.admin_lg_copy(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id text; c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  v_id := public.admin_next_course_id();
  insert into public.courses (course_id, title, description, course_type, mode, venue, online_url, organizer_email, capacity, waitlist_on,
    audience_rule, preconfirm_on, presurvey_questions, grouping_on, cert_template_id, cert_category, cert_item, cert_hours,
    prep_questions, lecturers, status, created_by)
  values (v_id, left(c.title || '（複製）', 200), c.description, c.course_type, c.mode, c.venue, c.online_url, c.organizer_email, c.capacity, c.waitlist_on,
    c.audience_rule, c.preconfirm_on, c.presurvey_questions, c.grouping_on, c.cert_template_id, c.cert_category, c.cert_item, c.cert_hours,
    c.prep_questions, c.lecturers, 'draft', coalesce(auth.jwt() ->> 'email', ''));
  insert into public.sessions (session_id, course_id, seq, title, hours, lecturer_ids, venue, online_url)
  select v_id || '-' || s.seq, v_id, s.seq, s.title, s.hours, s.lecturer_ids, s.venue, s.online_url
    from public.sessions s where s.course_id = p_course;
  return jsonb_build_object('course_id', v_id);
end $$;

/* ---------- 講師名單 ---------- */
create function public.admin_lg_lecturers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', l.title,
      'unit', l.unit, 'email', l.email, 'bio', l.bio) order by l.name collate "C")
    from public.lecturers l), '[]'::jsonb);
end $$;

-- 新增（沒有 lecturer_id）或修改講師；修改後所有用到這位講師的課程，公開講師介紹一併更新
create function public.admin_lg_lecturer_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id text := nullif(trim(coalesce(p ->> 'lecturer_id', '')), ''); v_n integer; c record;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'name'), '') = '' then raise exception '請填講師姓名'; end if;
  if coalesce(trim(p ->> 'email'), '') <> '' and trim(p ->> 'email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception '信箱格式不正確'; end if;
  if v_id is null then
    select coalesce(max(substring(lecturer_id from '^L(\d+)$')::integer), 0) + 1 into v_n from public.lecturers;
    v_id := 'L' || lpad(v_n::text, 3, '0');
    insert into public.lecturers (lecturer_id, name) values (v_id, trim(p ->> 'name'));
  elsif not exists (select 1 from public.lecturers where lecturer_id = v_id) then
    raise exception '找不到講師';
  end if;
  update public.lecturers set name = left(trim(p ->> 'name'), 40), title = left(trim(coalesce(p ->> 'title', '')), 80),
    unit = left(trim(coalesce(p ->> 'unit', '')), 80), email = lower(trim(coalesce(p ->> 'email', ''))),
    bio = case when p ? 'bio' then left(trim(coalesce(p ->> 'bio', '')), 500) else bio end
  where lecturer_id = v_id;
  for c in select distinct course_id from public.sessions where lecturer_ids ? v_id loop
    perform public.wcp_sync_course_lecturers(c.course_id);
  end loop;
  return jsonb_build_object('lecturer_id', v_id);
end $$;

/* ---------- 我的待辦 ---------- */
create function public.admin_lg_task_add(p_course text, p_title text, p_due text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer; v_id text;
begin
  perform public.admin_require();
  if coalesce(trim(p_title), '') = '' then raise exception '請填待辦項目'; end if;
  if coalesce(p_due, '') <> '' and p_due !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '到期日格式不正確'; end if;
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  select coalesce(max(substring(task_id from '-T(\d+)$')::integer), 0) + 1 into v_n from public.tasks where course_id = p_course;
  v_id := p_course || '-T' || v_n;
  insert into public.tasks (task_id, course_id, title, due_date) values (v_id, p_course, left(trim(p_title), 200), nullif(p_due, '')::date);
  return jsonb_build_object('task_id', v_id);
end $$;
create function public.admin_lg_task_toggle(p_task text, p_done boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_require();
  update public.tasks set done = p_done, done_at = case when p_done then now() end,
    done_by = case when p_done then coalesce(auth.jwt() ->> 'email', '') else '' end where task_id = p_task;
  if not found then raise exception '找不到這個待辦'; end if;
  return jsonb_build_object('task_id', p_task);
end $$;
create function public.admin_lg_task_remove(p_task text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
begin
  perform public.admin_require();
  delete from public.tasks where task_id = p_task returning * into t;
  if not found then raise exception '找不到這個待辦'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before)
  values (coalesce(auth.jwt() ->> 'email', ''), 'delete', 'tasks', p_task, to_jsonb(t));
  return jsonb_build_object('task_id', p_task);
end $$;

/* ---------- 報名名單操作 ---------- */
create function public.wcp_job_of(v text) returns text language sql immutable set search_path = '' as $$
  select case
    when coalesce(trim(v), '') = '' then ''
    when trim(v) in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政', '其他') then trim(v)
    when v ~ '醫師' then '醫師'
    when v ~ '護理|護士|助產' then '護理'
    when v ~ '醫事|醫技|藥師|治療師|檢驗|放射|心理師|營養師|聽力|語言' then '醫事職類（含醫技、藥師、治療師等）'
    when v ~ '行政' then '行政'
    else '其他' end $$;
revoke all on function public.wcp_job_of(text) from public, anon, authenticated;

-- 手動新增：不受報名時間與名額限制，一律正取，寄報名成功信
create function public.admin_lg_reg_add(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_emp  text := public.wcp_norm_emp(p ->> 'emp_id');
  v_name text := trim(coalesce(p ->> 'name', ''));
  v_mail text := lower(trim(coalesce(p ->> 'email', '')));
  v_reg  text; v_errs text[] := '{}'; v_dup public.registrations%rowtype;
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  if v_emp = '' then v_errs := v_errs || '請填員工代號'::text; end if;
  if v_name = '' then v_errs := v_errs || '請填姓名'::text; end if;
  if v_mail <> '' and v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '請填正確的院內信箱'::text; end if;
  if cardinality(v_errs) > 0 then raise exception '報名資料有誤：%', array_to_string(v_errs, '；'); end if;
  select * into v_dup from public.registrations where course_id = p_course and emp_id = v_emp and status <> 'cancelled';
  if found then raise exception '這位學員已報名此課程，目前狀態：%',
    case v_dup.status when 'registered' then '已報名' when 'waitlisted' then '候補第 ' || v_dup.waitlist_no || ' 位' else '待審核' end; end if;
  perform 1 from public.courses where course_id = p_course for update;
  v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
  insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, status, source)
  values (v_reg, p_course, v_emp, v_name, trim(coalesce(p ->> 'unit', '')), public.wcp_job_of(p ->> 'job_category'), v_mail, 'registered', 'manual');
  insert into public.registration_sessions (reg_id, session_id) select v_reg, session_id from public.sessions where course_id = p_course;
  return jsonb_build_object('reg_id', v_reg, 'status', 'registered', 'waitlist_no', '');
end $$;

-- 修改報名：姓名、單位、職類、信箱、個人信箱、組別、報名單元
create function public.admin_lg_reg_update(p_reg text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; v_errs text[] := '{}';
begin
  perform public.admin_require();
  select * into r from public.registrations where reg_id = p_reg for update;
  if not found then raise exception '找不到這筆報名'; end if;
  if p ? 'name' and trim(coalesce(p ->> 'name', '')) = '' then v_errs := v_errs || '請填姓名'::text; end if;
  if coalesce(trim(p ->> 'email'), '') <> '' and trim(p ->> 'email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '請填正確的院內信箱'::text; end if;
  if coalesce(trim(p ->> 'alt_email'), '') <> '' and trim(p ->> 'alt_email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '個人信箱格式不正確'::text; end if;
  if coalesce(trim(p ->> 'group_no'), '') !~ '^\d*$' then v_errs := v_errs || '組別請填數字'::text; end if;
  if jsonb_typeof(p -> 'session_ids') = 'array' and (jsonb_array_length(p -> 'session_ids') = 0 or exists (
       select 1 from jsonb_array_elements_text(p -> 'session_ids') x(id)
        where not exists (select 1 from public.sessions s where s.session_id = x.id and s.course_id = r.course_id))) then
    v_errs := v_errs || '報名單元不正確'::text;
  end if;
  if cardinality(v_errs) > 0 then raise exception '資料有誤：%', array_to_string(v_errs, '；'); end if;
  update public.registrations set
    name = case when p ? 'name' then trim(p ->> 'name') else name end,
    unit = case when p ? 'unit' then trim(coalesce(p ->> 'unit', '')) else unit end,
    job_category = case when p ? 'job_category' then coalesce(p ->> 'job_category', '') else job_category end,
    email = case when p ? 'email' then lower(trim(coalesce(p ->> 'email', ''))) else email end,
    alt_email = case when p ? 'alt_email' then lower(trim(coalesce(p ->> 'alt_email', ''))) else alt_email end,
    group_no = case when p ? 'group_no' then nullif(trim(coalesce(p ->> 'group_no', '')), '')::integer else group_no end
  where reg_id = p_reg;
  if jsonb_typeof(p -> 'session_ids') = 'array' then
    delete from public.registration_sessions where reg_id = p_reg;
    insert into public.registration_sessions (reg_id, session_id) select p_reg, x from jsonb_array_elements_text(p -> 'session_ids') x;
  end if;
  return jsonb_build_object('reg_id', p_reg);
end $$;

-- 核准待審核：改為已報名；p_mail = reg_ok 時寄報名成功信
create function public.admin_lg_approve(p_course text, p_regs text[], p_mail text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0;
begin
  perform public.admin_require();
  for r in update public.registrations set status = 'registered'
            where course_id = p_course and status = 'pending' and (p_regs is null or reg_id = any (p_regs))
            returning reg_id, course_id, email, name loop
    v_n := v_n + 1;
    if p_mail = 'reg_ok' and r.email <> '' then
      perform public.mail_enqueue('reg_ok', r.reg_id, r.course_id, r.email, r.name, '{}'::jsonb, coalesce(auth.jwt() ->> 'email', ''));
    end if;
  end loop;
  return jsonb_build_object('approved', v_n);
end $$;

-- 匯入既有名單：一律正取、不寄報名成功信；員工代號與姓名必填，其他可空白
create function public.admin_lg_reg_import(p_course text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x jsonb; v_line integer := 0; v_emp text; v_name text; v_mail text; v_alt text; v_reg text; v_known text;
  v_seen text[] := '{}'; v_skip jsonb := '[]'::jsonb; v_add integer := 0; v_bad integer := 0;
begin
  perform public.admin_require();
  if not exists (select 1 from public.courses where course_id = p_course) then raise exception '找不到課程'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '名單是空的'; end if;
  if jsonb_array_length(p_rows) > 1000 then raise exception '一次最多匯入 1000 筆'; end if;
  perform set_config('wcp.no_mail', '1', true);
  for x in select * from jsonb_array_elements(p_rows) loop
    v_line := coalesce((x ->> 'line')::integer, v_line + 1);
    v_emp := public.wcp_norm_emp(x ->> 'emp_id'); v_name := trim(coalesce(x ->> 'name', ''));
    if v_emp = '' or v_name = '' then
      v_skip := v_skip || jsonb_build_object('line', v_line, 'who', coalesce(nullif(v_name || case when v_emp <> '' then '（' || v_emp || '）' else '' end, ''), '（空白）'), 'reason', '缺員工代號或姓名');
      continue;
    end if;
    if v_emp = any (v_seen) then v_skip := v_skip || jsonb_build_object('line', v_line, 'who', v_name || '（' || v_emp || '）', 'reason', '名單內重複'); continue; end if;
    v_seen := v_seen || v_emp;
    if exists (select 1 from public.registrations where course_id = p_course and emp_id = v_emp and status <> 'cancelled') then
      v_skip := v_skip || jsonb_build_object('line', v_line, 'who', v_name || '（' || v_emp || '）', 'reason', '已在報名名單中'); continue;
    end if;
    select name into v_known from public.registrations where emp_id = v_emp order by created_at limit 1;
    if v_known is not null and public.wcp_norm_name(v_known) <> public.wcp_norm_name(v_name) then
      v_skip := v_skip || jsonb_build_object('line', v_line, 'who', v_name || '（' || v_emp || '）', 'reason', '員工代號與姓名和系統紀錄不符（系統：' || v_known || '）');
      v_known := null; continue;
    end if;
    v_known := null;
    v_mail := lower(trim(coalesce(x ->> 'email', ''))); v_alt := lower(trim(coalesce(x ->> 'alt_email', '')));
    if v_mail <> '' and v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_mail := ''; v_bad := v_bad + 1; end if;
    if v_alt <> '' and v_alt !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_alt := ''; v_bad := v_bad + 1; end if;
    v_reg := 'R' || to_char(now() at time zone 'Asia/Taipei', 'YYMMDD') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
    insert into public.registrations (reg_id, course_id, emp_id, name, unit, job_category, email, alt_email, status, source, group_no)
    values (v_reg, p_course, v_emp, v_name, trim(coalesce(x ->> 'unit', '')), public.wcp_job_of(x ->> 'job_category'), v_mail, v_alt,
            'registered', 'import', case when coalesce(x ->> 'group_no', '') ~ '^\d+$' then (x ->> 'group_no')::integer end);
    insert into public.registration_sessions (reg_id, session_id) select v_reg, session_id from public.sessions where course_id = p_course;
    v_add := v_add + 1;
  end loop;
  perform set_config('wcp.no_mail', '', true);
  return jsonb_build_object('added', v_add, 'skipped', v_skip, 'bad_email', v_bad);
end $$;

-- 依全院名冊補齊：員工代號＋姓名相符者補上空白的單位、職類，信箱改為院內信箱（原信箱移到個人信箱）
create function public.admin_lg_fill_staff(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; st public.staff%rowtype; v_upd integer := 0; v_same integer := 0; v_nf jsonb := '[]'; v_mm jsonb := '[]';
  v_unit text; v_job text; v_mail text; v_alt text;
begin
  perform public.admin_require();
  if not exists (select 1 from public.staff) then raise exception '全院名冊尚未匯入，請先按「全院名單」上傳'; end if;
  for r in select * from public.registrations where course_id = p_course and status <> 'cancelled' loop
    select * into st from public.staff where emp_id = r.emp_id;
    if not found then v_nf := v_nf || to_jsonb(r.name || '（' || r.emp_id || '）'); continue; end if;
    if public.wcp_norm_name(st.name) <> public.wcp_norm_name(r.name) then v_mm := v_mm || to_jsonb(r.name || '（' || r.emp_id || '）'); continue; end if;
    v_unit := r.unit; v_job := r.job_category; v_mail := r.email; v_alt := r.alt_email;
    if v_unit = '' then v_unit := trim(concat_ws(' ', nullif(st.unit, ''), nullif(st.title, ''))); end if;
    if v_job = '' then v_job := st.job; end if;
    if st.email <> '' and lower(r.email) <> lower(st.email) then
      v_mail := lower(st.email);
      if r.email <> '' and r.alt_email = '' and split_part(r.email, '@', 2) <> split_part(st.email, '@', 2) then v_alt := lower(r.email); end if;
    end if;
    if v_unit = r.unit and v_job = r.job_category and v_mail = r.email and v_alt = r.alt_email then v_same := v_same + 1; continue; end if;
    update public.registrations set unit = v_unit, job_category = v_job, email = v_mail, alt_email = v_alt where reg_id = r.reg_id;
    v_upd := v_upd + 1;
  end loop;
  return jsonb_build_object('updated', v_upd, 'unchanged', v_same, 'notFound', v_nf, 'mismatch', v_mm);
end $$;

-- 課前確認信（課程通知）：寄給勾選的報名者，{姓名} 代換成各人姓名；主旨照承辦人填的寄出
create function public.admin_lg_notice(p_course text, p_regs text[], p_subject text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_n integer := 0; v_no jsonb := '[]';
begin
  perform public.admin_require();
  if coalesce(trim(p_subject), '') = '' or coalesce(trim(p_body), '') = '' then raise exception '請填寫主旨與內文'; end if;
  if not exists (select 1 from public.mail_settings where id = 1 and token_enc <> '') then raise exception '請先在「寄信設定」連結院內信箱'; end if;
  for r in select * from public.registrations where course_id = p_course and status <> 'cancelled' and reg_id = any (coalesce(p_regs, '{}')) loop
    if r.email = '' then v_no := v_no || to_jsonb(r.name); continue; end if;
    perform public.mail_enqueue('notice', r.reg_id, r.course_id, r.email, r.name,
      jsonb_build_object('raw', true, 'subject', left(replace(trim(p_subject), '{姓名}', r.name), 150),
                         'body', left(replace(trim(p_body), '{姓名}', r.name), 6000)), coalesce(auth.jwt() ->> 'email', ''));
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception '沒有可寄送的對象（請勾選報名者，且需有信箱）'; end if;
  return jsonb_build_object('queued', v_n, 'sent', 0, 'noEmail', v_no, 'failed', '[]'::jsonb);
end $$;

-- 全院名冊：整份取代（只存員工代號、姓名、信箱、單位、職稱、職類）
create function public.admin_lg_staff_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 100 then raise exception '名冊筆數太少，請確認是否選錯檔案'; end if;
  delete from public.staff;
  insert into public.staff (emp_id, name, email, unit, title, job)
  select distinct on (public.wcp_norm_emp(x ->> 'emp_id')) public.wcp_norm_emp(x ->> 'emp_id'), trim(x ->> 'name'),
         lower(trim(coalesce(x ->> 'email', ''))), trim(coalesce(x ->> 'unit', '')), trim(coalesce(x ->> 'title', '')), trim(coalesce(x ->> 'job', ''))
    from jsonb_array_elements(p_rows) x
   where public.wcp_norm_emp(x ->> 'emp_id') <> '' and trim(coalesce(x ->> 'name', '')) <> '';
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'staff.import', 'staff', 'upload', jsonb_build_object('count', v_n));
  return jsonb_build_object('count', v_n, 'total', v_n);
end $$;

-- 查詢學員紀錄（出席與時數轉換後補上；目前列出報名紀錄的基本資料）
create function public.admin_lg_learner(p_emp text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_emp text := public.wcp_norm_emp(p_emp); v_name text; v_unit text;
begin
  perform public.admin_require();
  select name, unit into v_name, v_unit from public.staff where emp_id = v_emp;
  if v_name is null then select name, unit into v_name, v_unit from public.registrations where emp_id = v_emp order by created_at desc limit 1; end if;
  if v_name is null then raise exception '找不到這位學員（員工代號 %）', v_emp; end if;
  return jsonb_build_object('emp_id', v_emp, 'name', v_name, 'unit', coalesce(v_unit, ''), 'years', '[]'::jsonb,
    'regs', coalesce((select jsonb_agg(jsonb_build_object('course_id', c.course_id, 'title', c.title, 'status', r.status,
               'date', (select min(s.date)::text from public.sessions s where s.course_id = c.course_id)) order by r.created_at desc)
             from public.registrations r join public.courses c on c.course_id = r.course_id where r.emp_id = v_emp), '[]'::jsonb));
end $$;

revoke all on function public.admin_lg_courses(), public.admin_lg_course(text), public.admin_lg_regs(text), public.admin_lg_save(jsonb),
  public.admin_lg_publish(text), public.admin_lg_finish(text), public.admin_lg_copy(text), public.admin_lg_lecturers(),
  public.admin_lg_lecturer_save(jsonb), public.admin_lg_task_add(text, text, text), public.admin_lg_task_toggle(text, boolean),
  public.admin_lg_task_remove(text), public.admin_lg_reg_add(text, jsonb), public.admin_lg_reg_update(text, jsonb),
  public.admin_lg_approve(text, text[], text), public.admin_lg_reg_import(text, jsonb), public.admin_lg_fill_staff(text),
  public.admin_lg_notice(text, text[], text, text), public.admin_lg_staff_import(jsonb), public.admin_lg_learner(text) from public, anon;
grant execute on function public.admin_lg_courses(), public.admin_lg_course(text), public.admin_lg_regs(text), public.admin_lg_save(jsonb),
  public.admin_lg_publish(text), public.admin_lg_finish(text), public.admin_lg_copy(text), public.admin_lg_lecturers(),
  public.admin_lg_lecturer_save(jsonb), public.admin_lg_task_add(text, text, text), public.admin_lg_task_toggle(text, boolean),
  public.admin_lg_task_remove(text), public.admin_lg_reg_add(text, jsonb), public.admin_lg_reg_update(text, jsonb),
  public.admin_lg_approve(text, text[], text), public.admin_lg_reg_import(text, jsonb), public.admin_lg_fill_staff(text),
  public.admin_lg_notice(text, text[], text, text), public.admin_lg_staff_import(jsonb), public.admin_lg_learner(text) to authenticated;
