/* 線上課程（先修）完成比對（12/14 建置，臨床教練工作坊用）
   - 承辦人上傳線上課程平台匯出的完成名單，系統以員工代號（沒有時用姓名）比對本課程的報名者
   - 只記錄「報名者」各自有沒有完成；上傳的名單本身不留存，名單上沒報名的人不會寫入資料庫
   - 完成期限後，承辦人可一鍵取消未完成的正取，由同職類候補依序遞補（走一般取消流程與 48 小時規則） */

alter table public.courses add column if not exists prereq_cfg jsonb;

create table if not exists public.prereq_status (
  reg_id     text primary key references public.registrations (reg_id) on delete cascade,
  course_id  text not null,
  done       boolean not null default false,
  matched_by text not null default '',          -- emp／name／空白＝名單上找不到
  checked_at timestamptz not null default now()
);
alter table public.prereq_status enable row level security;
create index if not exists prereq_status_course on public.prereq_status (course_id);

create or replace function public.wcp_prereq_cfg(c public.courses) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', coalesce((c.prereq_cfg ->> 'on')::boolean, false),
    'label', coalesce(nullif(c.prereq_cfg ->> 'label', ''), '線上課程'),
    'due', coalesce(c.prereq_cfg ->> 'due', ''),
    'due_txt', case when coalesce(c.prereq_cfg ->> 'due', '') <> '' then public.wcp_md_dow(((c.prereq_cfg ->> 'due')::timestamp) at time zone 'Asia/Taipei') else '' end,
    'due_past', coalesce(c.prereq_cfg ->> 'due', '') <> '' and now() >= ((c.prereq_cfg ->> 'due')::timestamp) at time zone 'Asia/Taipei') $$;
revoke all on function public.wcp_prereq_cfg(public.courses) from public, anon, authenticated;

create or replace function public.admin_prereq_info(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  return jsonb_build_object('cfg', public.wcp_prereq_cfg(c),
    'checked_at', (select public.wcp_tp(max(checked_at)) from public.prereq_status where course_id = p_course),
    'items', coalesce((select jsonb_agg(jsonb_build_object('reg_id', s.reg_id, 'done', s.done, 'matched_by', s.matched_by))
                         from public.prereq_status s join public.registrations r on r.reg_id = s.reg_id
                        where s.course_id = p_course and r.status <> 'cancelled'), '[]'::jsonb));
end $$;

create or replace function public.admin_prereq_cfg_set(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_due text := coalesce(p ->> 'due', '');
begin
  perform public.admin_require();
  if v_due <> '' and v_due !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then raise exception '完成期限格式不正確'; end if;
  select prereq_cfg into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  v_new := jsonb_build_object('on', coalesce((p ->> 'on')::boolean, false), 'label', left(coalesce(p ->> 'label', ''), 40), 'due', v_due);
  update public.courses set prereq_cfg = v_new, updated_at = now() where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.prereq_cfg', 'courses', p_course, v_old, v_new);
  return public.admin_prereq_info(p_course);
end $$;

-- p_rows：[{emp, name, done}]，只用來比對，不寫入資料庫
create or replace function public.admin_prereq_check(p_course text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int := 0; v_done int := 0; v_nomatch int := 0;
begin
  perform public.admin_require();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception '名單是空的'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception '名單超過 5000 筆，請只匯出這門課相關的名單'; end if;
  perform 1 from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  with f as (
    select public.wcp_norm_emp(x ->> 'emp') emp, trim(coalesce(x ->> 'name', '')) nm, coalesce((x ->> 'done')::boolean, true) done
      from jsonb_array_elements(p_rows) x),
  uname as (select nm, bool_or(done) done from f where nm <> '' group by nm having count(*) = 1),
  m as (
    select r.reg_id,
           coalesce((select bool_or(f.done) from f where f.emp <> '' and f.emp = r.emp_id),
                    (select u.done from uname u where u.nm = r.name)) done,
           case when exists (select 1 from f where f.emp <> '' and f.emp = r.emp_id) then 'emp'
                when exists (select 1 from uname u where u.nm = r.name) then 'name' else '' end by
      from public.registrations r where r.course_id = p_course and r.status <> 'cancelled')
  insert into public.prereq_status (reg_id, course_id, done, matched_by, checked_at)
  select reg_id, p_course, coalesce(done, false), by, now() from m
  on conflict (reg_id) do update set done = excluded.done, matched_by = excluded.matched_by, checked_at = excluded.checked_at;
  select count(*), count(*) filter (where s.done), count(*) filter (where s.matched_by = '') into v_n, v_done, v_nomatch
    from public.prereq_status s join public.registrations r on r.reg_id = s.reg_id where s.course_id = p_course and r.status <> 'cancelled';
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.prereq_check', 'courses', p_course,
          jsonb_build_object('rows', jsonb_array_length(p_rows), 'regs', v_n, 'done', v_done, 'not_in_list', v_nomatch));
  return public.admin_prereq_info(p_course) || jsonb_build_object('summary', jsonb_build_object('rows', jsonb_array_length(p_rows), 'regs', v_n, 'done', v_done, 'not_in_list', v_nomatch));
end $$;

revoke all on function public.admin_prereq_info(text), public.admin_prereq_cfg_set(text, jsonb), public.admin_prereq_check(text, jsonb) from public, anon;
grant execute on function public.admin_prereq_info(text), public.admin_prereq_cfg_set(text, jsonb), public.admin_prereq_check(text, jsonb) to authenticated;
