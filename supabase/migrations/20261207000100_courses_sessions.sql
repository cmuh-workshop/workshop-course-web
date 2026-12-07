-- 工作坊課程平台：課程與場次（第一版）
-- 對應原試算表分頁 Courses、Sessions。編號沿用原格式（例如 C2026-002），已寄出的連結仍有效。
-- 安全原則：資料表本身不開放給網頁直接讀寫（只開啟 RLS、不給 anon/authenticated 任何表權限）；
-- 公開課程清單只透過 public.open_courses() 取得，且只回傳公開欄位。

create table public.courses (
  course_id            text primary key check (course_id ~ '^[A-Za-z0-9_-]{2,40}$'),
  title                text not null,
  description          text not null default '',
  course_type          text not null default 'workshop' check (course_type in ('lecture', 'online', 'workshop')),
  mode                 text not null default 'onsite' check (mode in ('onsite', 'online', 'async', 'hybrid')),
  venue                text not null default '',
  online_url           text not null default '',          -- 不公開：只給已報名者
  organizer_email      text not null default '',          -- 不公開
  capacity             integer not null default 0 check (capacity >= 0),
  waitlist_on          boolean not null default false,
  reg_open_at          timestamptz,
  reg_close_at         timestamptz,
  audience_rule        jsonb,
  preconfirm_on        boolean not null default false,
  presurvey_questions  jsonb,
  grouping_on          boolean not null default false,
  cert_template_id     text not null default '',
  survey_template_id   text not null default '',
  survey_due_at        timestamptz,
  status               text not null default 'draft' check (status in ('draft', 'open', 'closed', 'running', 'done', 'cancelled')),
  cert_category        text not null default '' check (cert_category in ('', 'teaching', 'general')),
  cert_item            text not null default '',
  cert_hours           numeric(5, 1),
  prep_questions       jsonb,
  prep_questions_by    jsonb,
  elearning_course_no  text not null default '',          -- 新增：教學系統課號，日後時數回傳認證系統時用來對應
  created_by           text not null default '',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.sessions (
  session_id        text primary key,
  course_id         text not null references public.courses (course_id) on delete cascade,
  seq               integer not null default 1,
  title             text not null default '',
  date              date,
  start_time        time,
  end_time          time,
  hours             numeric(5, 1),
  venue             text not null default '',
  online_url        text not null default '',             -- 不公開
  materials_due_at  timestamptz,
  recording_url     text not null default '',             -- 不公開
  survey_due_at     timestamptz,
  unique (course_id, seq)
);
create index sessions_course_idx on public.sessions (course_id, date);

-- 權限：開啟 RLS 且不建立任何讓網頁讀寫的規則 = 網頁一律讀不到；後台函式以服務身分存取
alter table public.courses  enable row level security;
alter table public.sessions enable row level security;
revoke all on public.courses, public.sessions from anon, authenticated;

-- 更新時間自動記錄
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger courses_touch before update on public.courses
  for each row execute function public.touch_updated_at();

-- 公開課程清單：開放中、已截止、進行中的課程，只回傳公開欄位與各場次的日期時間地點
-- seats_left 目前等於名額（報名資料表下一版才加入），屆時改為扣除有效報名人數
create function public.open_courses()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(c order by c->>'first_date' nulls last, c->>'course_id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'course_id', co.course_id,
      'title', co.title,
      'description', co.description,
      'course_type', co.course_type,
      'mode', co.mode,
      'venue', co.venue,
      'capacity', co.capacity,
      'seats_left', co.capacity,
      'waitlist_on', co.waitlist_on,
      'reg_open_at', co.reg_open_at,
      'reg_close_at', co.reg_close_at,
      'status', co.status,
      'cert_category', co.cert_category,
      'cert_item', co.cert_item,
      'cert_hours', co.cert_hours,
      'window', case
        when co.status in ('running', 'done') then 'closed'
        when co.reg_open_at is not null and now() < co.reg_open_at then 'not_open'
        when co.status = 'closed' or (co.reg_close_at is not null and now() >= co.reg_close_at) then 'closed'
        else 'open' end,
      'first_date', (select min(s.date) from public.sessions s where s.course_id = co.course_id),
      'sessions', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'seq', s.seq, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'hours', s.hours, 'venue', s.venue) order by s.date, s.seq)
        from public.sessions s where s.course_id = co.course_id), '[]'::jsonb)
    ) as c
    from public.courses co
    where co.status in ('open', 'closed', 'running')
  ) x;
$$;
revoke all on function public.open_courses() from public;
grant execute on function public.open_courses() to anon, authenticated;
