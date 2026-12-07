-- 3-1：承辦人總控台（登入、課程、報名名單）
-- 承辦人用 Supabase 帳號登入；只有 admins 清單內、且信箱已確認的帳號才有權限。
-- 其他人就算註冊了帳號，所有資料表仍然讀不到。

create table public.admins (
  email       text primary key check (email = lower(email)),
  name        text not null default '',
  role        text not null default 'organizer' check (role in ('organizer')),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
insert into public.admins (email, name) values ('103620@tool.caaumed.org.tw', '陳志遠');

-- 目前登入者是不是承辦人（信箱需已確認）
create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.admins a on a.email = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null and a.active
  ) $$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 稽核紀錄：只能新增，不能修改或刪除
create table public.audit_log (
  log_id     bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      text not null default '',
  action     text not null,
  table_name text not null default '',
  record_id  text not null default '',
  before     jsonb,
  after      jsonb
);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
create rule audit_log_no_update as on update to public.audit_log do instead nothing;
create rule audit_log_no_delete as on delete to public.audit_log do instead nothing;

-- 課程／場次／報名的每一次變更都自動記錄（承辦人記信箱，學員經 wcp_ 函式記為 system）
create function public.audit_changes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := coalesce(nullif(auth.jwt() ->> 'email', ''), 'system');  -- 學員報名經 wcp_ 函式，記為 system
  v_id    text;
begin
  v_id := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end
          ->> (case tg_table_name when 'courses' then 'course_id' when 'sessions' then 'session_id' else 'reg_id' end);
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (v_actor, lower(tg_op), tg_table_name, coalesce(v_id, ''),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger courses_audit after insert or update or delete on public.courses for each row execute function public.audit_changes();
create trigger sessions_audit after insert or update or delete on public.sessions for each row execute function public.audit_changes();
create trigger registrations_audit after insert or update or delete on public.registrations for each row execute function public.audit_changes();

-- 總控台只透過下列 admin_ 函式讀寫（函式內先檢查 is_admin()），不開放網頁直接讀寫資料表

create function public.admin_require() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '沒有權限，請用承辦人帳號登入' using errcode = '42501'; end if;
end $$;

-- 我是誰（總控台登入後確認身分）
create function public.admin_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('is_admin', public.is_admin(), 'email', auth.jwt() ->> 'email',
    'name', (select a.name from public.admins a where a.email = lower(auth.jwt() ->> 'email'))) $$;

-- 課程列表（含報名人數）
create function public.admin_courses() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x->>'first_date' desc nulls first, x->>'course_id' desc) from (
    select to_jsonb(c) || jsonb_build_object(
      'first_date', (select min(s.date) from public.sessions s where s.course_id = c.course_id),
      'last_date', (select max(s.date) from public.sessions s where s.course_id = c.course_id),
      'session_count', (select count(*) from public.sessions s where s.course_id = c.course_id),
      'reg_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')),
      'wait_count', (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'),
      'window', public.wcp_window(c)) as x
    from public.courses c) t), '[]'::jsonb);
end $$;

-- 單一課程：課程、場次、報名名單（含選的場次）
create function public.admin_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.admin_require();
  select to_jsonb(c) || jsonb_build_object('window', public.wcp_window(c)) into v from public.courses c where c.course_id = p_course;
  if v is null then return null; end if;
  return v || jsonb_build_object(
    'sessions', coalesce((select jsonb_agg(to_jsonb(s) order by s.seq) from public.sessions s where s.course_id = p_course), '[]'::jsonb),
    'registrations', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object(
        'session_ids', coalesce((select jsonb_agg(rs.session_id) from public.registration_sessions rs where rs.reg_id = r.reg_id), '[]'::jsonb),
        'in_staff', exists (select 1 from public.staff st where st.emp_id = r.emp_id))
      order by r.status = 'cancelled', r.waitlist_no nulls first, r.created_at) from public.registrations r where r.course_id = p_course), '[]'::jsonb));
end $$;

-- 儲存課程與場次（新課程 status 一律 draft）。已有人報名的場次不能刪除。
create function public.admin_save_course(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id   text := nullif(trim(p ->> 'course_id'), '');
  v_new  boolean := false;
  v_s    jsonb;
  v_keep text[] := '{}';
  v_seq  integer := 0;
  v_sid  text;
begin
  perform public.admin_require();
  if coalesce(trim(p ->> 'title'), '') = '' then raise exception '請填課程名稱'; end if;
  if v_id is null then v_id := public.admin_next_course_id(); v_new := true; end if;
  if v_new or not exists (select 1 from public.courses where course_id = v_id) then
    insert into public.courses (course_id, title, created_by) values (v_id, trim(p ->> 'title'), coalesce(auth.jwt() ->> 'email', ''));
  end if;
  update public.courses set
    title = trim(p ->> 'title'),
    description = coalesce(p ->> 'description', ''),
    course_type = coalesce(nullif(p ->> 'course_type', ''), 'workshop'),
    mode = coalesce(nullif(p ->> 'mode', ''), 'onsite'),
    venue = coalesce(p ->> 'venue', ''),
    online_url = coalesce(p ->> 'online_url', ''),
    capacity = greatest(0, coalesce((p ->> 'capacity')::integer, 0)),
    waitlist_on = coalesce((p ->> 'waitlist_on')::boolean, false),
    reg_open_at = nullif(p ->> 'reg_open_at', '')::timestamptz,
    reg_close_at = nullif(p ->> 'reg_close_at', '')::timestamptz,
    cert_category = coalesce(p ->> 'cert_category', ''),
    cert_item = coalesce(p ->> 'cert_item', ''),
    cert_hours = nullif(p ->> 'cert_hours', '')::numeric,
    elearning_course_no = coalesce(p ->> 'elearning_course_no', '')
  where course_id = v_id;

  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    v_sid := nullif(v_s ->> 'session_id', '');
    if v_sid is null or not exists (select 1 from public.sessions where session_id = v_sid and course_id = v_id) then
      v_sid := v_id || '-' || (select coalesce(max(substring(session_id from '-(\d+)$')::integer), 0) + 1 from public.sessions where course_id = v_id);
      insert into public.sessions (session_id, course_id, seq) values (v_sid, v_id, 1000 + v_seq);
    end if;
    v_keep := v_keep || v_sid;
    update public.sessions set seq = 1000 + v_seq where session_id = v_sid;  -- 先避開 (course_id, seq) 重複
  end loop;

  if exists (select 1 from public.registration_sessions rs join public.sessions s on s.session_id = rs.session_id
             where s.course_id = v_id and not (s.session_id = any (v_keep))) then
    raise exception '已有人報名的場次不能刪除，請先處理報名名單';
  end if;
  delete from public.sessions where course_id = v_id and not (session_id = any (v_keep));

  v_seq := 0;
  for v_s in select * from jsonb_array_elements(coalesce(p -> 'sessions', '[]'::jsonb)) loop
    v_seq := v_seq + 1;
    update public.sessions set
      seq = v_seq,
      title = coalesce(v_s ->> 'title', ''),
      date = nullif(v_s ->> 'date', '')::date,
      start_time = nullif(v_s ->> 'start_time', '')::time,
      end_time = nullif(v_s ->> 'end_time', '')::time,
      hours = nullif(v_s ->> 'hours', '')::numeric,
      venue = coalesce(v_s ->> 'venue', '')
    where session_id = v_keep[v_seq];
  end loop;
  return jsonb_build_object('ok', true, 'course_id', v_id);
end $$;

-- 改課程狀態：發布（open）前檢查必要資料
create function public.admin_set_status(p_course text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into v_c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if p_status not in ('draft', 'open', 'closed', 'running', 'done', 'cancelled') then raise exception '狀態不正確'; end if;
  if p_status = 'open' then
    if v_c.capacity <= 0 then raise exception '發布前請設定名額'; end if;
    if not exists (select 1 from public.sessions where course_id = p_course and date is not null) then raise exception '發布前請至少設定一個有日期的場次'; end if;
  end if;
  if p_status = 'draft' and exists (select 1 from public.registrations where course_id = p_course and status <> 'cancelled') then
    raise exception '已有人報名，不能改回草稿';
  end if;
  update public.courses set status = p_status where course_id = p_course;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.admin_require(), public.admin_me(), public.admin_courses(), public.admin_course(text),
  public.admin_save_course(jsonb), public.admin_set_status(text, text) from public, anon;
grant execute on function public.admin_me(), public.admin_courses(), public.admin_course(text),
  public.admin_save_course(jsonb), public.admin_set_status(text, text) to authenticated;

-- 下一個課程編號：C＋年份＋流水號（例：C2027-001），沿用舊系統格式
create function public.admin_next_course_id() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_year text := to_char(now() at time zone 'Asia/Taipei', 'YYYY');
  v_n    integer;
begin
  perform public.admin_require();
  select coalesce(max(substring(course_id from '^C' || v_year || '-(\d+)$')::integer), 0) + 1 into v_n
    from public.courses where course_id ~ ('^C' || v_year || '-\d+$');
  return 'C' || v_year || '-' || lpad(v_n::text, 3, '0');
end $$;
revoke all on function public.admin_next_course_id() from public, anon;
grant execute on function public.admin_next_course_id() to authenticated;

-- 承辦人代為取消：與學員取消相同規則（佔名額的取消後候補第一位遞補），但不受「課程已開始」限制
create function public.admin_cancel_registration(p_reg text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r     public.registrations%rowtype;
  v_promo text;
begin
  perform public.admin_require();
  select * into v_r from public.registrations where reg_id = p_reg;
  if not found then return jsonb_build_object('ok', false, 'message', '找不到這筆報名'); end if;
  if v_r.status = 'cancelled' then return jsonb_build_object('ok', false, 'message', '這筆報名已經取消'); end if;
  perform 1 from public.courses where course_id = v_r.course_id for update;
  update public.registrations set status = 'cancelled', cancelled_at = now(),
         cancel_reason = left(coalesce(nullif(p_reason, ''), '承辦人取消'), 200)
   where reg_id = p_reg;
  if v_r.status in ('registered', 'pending') then
    select reg_id into v_promo from public.registrations
     where course_id = v_r.course_id and status = 'waitlisted' order by waitlist_no, created_at limit 1 for update;
    if v_promo is not null then
      update public.registrations set status = 'registered', waitlist_no = null where reg_id = v_promo;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'promoted_reg_id', v_promo);
end $$;
revoke all on function public.admin_cancel_registration(text, text) from public, anon;
grant execute on function public.admin_cancel_registration(text, text) to authenticated;
