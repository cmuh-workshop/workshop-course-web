-- CBME 學員自動匯入（12/10）
-- GitHub Actions 每天 07:13 用承辦人的院內 AAD 帳號登入 CBME，把「已報名、還沒匯入過」的人匯入對應的 CBME 課程學員名單。
-- 要同步的課程放在 app_settings.cbme_sync：[{"course_id":"C2026-005","cbme_course":125}]
-- 這些函式只給資料庫擁有者（GitHub Actions 用資料庫密碼連線）呼叫，網頁與學員都呼叫不到。

alter table public.mail_queue drop constraint mail_queue_kind_check;
alter table public.mail_queue add constraint mail_queue_kind_check
  check (kind in ('reg_ok', 'waitlist', 'promoted', 'cancelled', 'test', 'reminder', 'notice', 'survey', 'survey_nag', 'thanks', 'preconfirm', 'invite', 'inquiry', 'alert'));

insert into public.app_settings (key, value) values
  ('cbme_sync', '[{"course_id": "C2026-005", "cbme_course": 125}]'::jsonb),
  ('cbme_alert_to', '"103620@tool.caaumed.org.tw"'::jsonb)
on conflict (key) do nothing;

create table public.cbme_imports (
  course_id    text not null,
  emp_id       text not null,
  cbme_course  integer not null,
  imported_at  timestamptz not null default now(),
  primary key (course_id, emp_id)
);
alter table public.cbme_imports enable row level security;
revoke all on public.cbme_imports from anon, authenticated;

create table public.cbme_sync_log (
  log_id     bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  mode       text not null default 'import',
  ok         boolean not null,
  imported   integer not null default 0,
  message    text not null default ''
);
alter table public.cbme_sync_log enable row level security;
revoke all on public.cbme_sync_log from anon, authenticated;

-- 要匯入的人：已報名（不含候補、取消）、還沒匯入過
create function public.cbme_pending() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('course_id', s.course_id, 'cbme_course', s.cbme_course, 'emp_ids', s.emps)), '[]'::jsonb)
  from (
    select x ->> 'course_id' course_id, (x ->> 'cbme_course')::integer cbme_course,
           coalesce((select jsonb_agg(g.emp_id order by g.created_at) from public.registrations g
                      where g.course_id = x ->> 'course_id' and g.status = 'registered'
                        and not exists (select 1 from public.cbme_imports i where i.course_id = g.course_id and i.emp_id = g.emp_id)), '[]'::jsonb) emps
      from jsonb_array_elements(coalesce((select value from public.app_settings where key = 'cbme_sync'), '[]'::jsonb)) x
  ) s $$;

-- 匯入完成：記錄已匯入的人
create function public.cbme_done(p_course text, p_cbme integer, p_emps text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  insert into public.cbme_imports (course_id, emp_id, cbme_course)
  select p_course, e, p_cbme from unnest(p_emps) e
  on conflict (course_id, emp_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- 每次執行的結果；失敗時寄信通知承辦人（同一天只寄一次）
create function public.cbme_log(p_mode text, p_ok boolean, p_imported integer, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_to text;
begin
  insert into public.cbme_sync_log (mode, ok, imported, message) values (left(p_mode, 20), p_ok, coalesce(p_imported, 0), left(coalesce(p_message, ''), 500));
  insert into public.app_settings (key, value, updated_at)
  values ('cbme_sync_status', jsonb_build_object('at', public.wcp_tp(now()), 'mode', p_mode, 'ok', p_ok, 'imported', p_imported, 'message', left(coalesce(p_message, ''), 500)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  if not p_ok and not exists (
       select 1 from public.cbme_sync_log l where not l.ok and l.log_id < (select max(log_id) from public.cbme_sync_log)
          and l.at >= date_trunc('day', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei') then
    select value #>> '{}' into v_to from public.app_settings where key = 'cbme_alert_to';
    if coalesce(v_to, '') <> '' then
      perform public.mail_enqueue('alert', null, '', v_to, '承辦人',
        jsonb_build_object('title', 'CBME 學員自動匯入失敗', 'message', left(coalesce(p_message, ''), 500), 'at', public.wcp_tp(now())), 'cbme');
    end if;
  end if;
end $$;

revoke all on function public.cbme_pending(), public.cbme_done(text, integer, text[]), public.cbme_log(text, boolean, integer, text) from public, anon, authenticated;

-- 課程頁「通知」摘要加上 CBME 自動匯入狀態
create or replace function public.admin_nc_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (select jsonb_build_object(
    'label', public.wcp_nc_label(c.course_id),
    'base', (select count(*) from public.wcp_nc_base(c.course_id, '{}')),
    'invited', (select count(distinct q.emp_id) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status = 'sent'),
    'invite_waiting', (select count(*) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status in ('queued', 'sending', 'held')),
    'last_invite', (select max(q.sent_at) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id),
    'registered', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'),
    'capacity', c.capacity, 'status', c.status, 'course_type', c.course_type,
    'cfd_total', (select count(*) from public.cfd_exports x where x.course_id = c.course_id),
    'cfd_new', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'
                  and not exists (select 1 from public.cfd_exports x where x.course_id = c.course_id and x.emp_id = g.emp_id)),
    'cfd_last', (select max(x.exported_at) from public.cfd_exports x where x.course_id = c.course_id),
    'cbme_course', (select (x ->> 'cbme_course')::integer from jsonb_array_elements(coalesce((select value from public.app_settings where key = 'cbme_sync'), '[]'::jsonb)) x
                     where x ->> 'course_id' = c.course_id limit 1),
    'cbme_imported', (select count(*) from public.cbme_imports i where i.course_id = c.course_id),
    'cbme_status', (select value from public.app_settings where key = 'cbme_sync_status'))
  from public.courses c where c.course_id = p_course);
end $$;
