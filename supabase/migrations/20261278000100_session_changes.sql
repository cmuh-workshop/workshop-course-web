-- 課程異動版本：每次延期／改期都留一筆，不覆蓋原日期（課程異動中心的基礎）
create table if not exists public.session_changes (
  change_id   bigserial primary key,
  session_id  text not null references public.sessions(session_id),
  course_id   text not null,
  kind        text not null check (kind in ('postpone', 'reschedule', 'cancel')),
  old_date    date,
  old_start   time,
  old_end     time,
  new_date    date,
  new_start   time,
  new_end     time,
  reason      text not null default '',
  created_by  text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists session_changes_session on public.session_changes (session_id, change_id);
alter table public.session_changes enable row level security;
revoke all on public.session_changes from public, anon, authenticated;

-- C2026-004 原訂 12/22 延期，新日期未定：日期改為待公告（不再排上課提醒），原日期記在異動版本
do $$
declare s public.sessions%rowtype;
begin
  select * into s from public.sessions where course_id = 'C2026-004' and date = date '2026-12-22';
  if found then
    insert into public.session_changes (session_id, course_id, kind, old_date, old_start, old_end, reason, created_by)
    values (s.session_id, s.course_id, 'postpone', s.date, s.start_time, s.end_time, '延期，新日期未定（12/18 承辦人決定）', 'system');
    update public.sessions set date = null where session_id = s.session_id;
  end if;
end $$;

-- 保險：還在佇列裡、尚未寄出的這門課自動信一律取消（日期未確認前不寄通知）
update public.mail_queue set status = 'skipped', last_error = '課程延期，日期未定'
 where course_id = 'C2026-004' and status = 'queued' and kind in ('reminder', 'preconfirm', 'survey', 'survey_nag');
