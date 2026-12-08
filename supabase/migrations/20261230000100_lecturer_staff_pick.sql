/* 新增講師：從全院名冊打姓名（2 個字以上）帶入員代、職稱、單位、信箱；院外講師手動輸入 */
alter table public.lecturers add column if not exists emp_id text not null default '';

create function public.admin_lg_staff_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := trim(coalesce(p_q, ''));
begin
  perform public.admin_require();
  if char_length(q) < 2 then return jsonb_build_object('lecturers', '[]'::jsonb, 'staff', '[]'::jsonb); end if;
  return jsonb_build_object(
    'lecturers', coalesce((select jsonb_agg(x) from (select jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', coalesce(l.title, ''),
        'unit', coalesce(l.unit, ''), 'email', coalesce(l.email, ''), 'emp_id', l.emp_id) x
      from public.lecturers l where l.name like '%' || q || '%' or (l.emp_id <> '' and l.emp_id = upper(q)) order by (l.name = q) desc, l.name limit 6) z), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(x) from (select jsonb_build_object('emp_id', s.emp_id, 'name', s.name, 'title', coalesce(s.title, ''), 'unit', coalesce(s.unit, ''),
        'email', coalesce(s.email, ''), 'job', coalesce(s.job, ''),
        'lecturer_id', (select l.lecturer_id from public.lecturers l where l.emp_id = s.emp_id limit 1)) x
      from public.staff s where coalesce(s.active, true) and (s.name like '%' || q || '%' or s.emp_id = upper(q))
      order by (s.name = q) desc, s.name, s.emp_id limit 8) z), '[]'::jsonb));
end $$;
revoke all on function public.admin_lg_staff_search(text) from public, anon;
grant execute on function public.admin_lg_staff_search(text) to authenticated;

create or replace function public.admin_lg_lecturers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(jsonb_build_object('lecturer_id', l.lecturer_id, 'name', l.name, 'title', l.title,
      'unit', l.unit, 'email', l.email, 'bio', l.bio, 'emp_id', l.emp_id) order by l.name collate "C")
    from public.lecturers l), '[]'::jsonb);
end $$;

create or replace function public.admin_lg_lecturer_save(p jsonb) returns jsonb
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
    bio = case when p ? 'bio' then left(trim(coalesce(p ->> 'bio', '')), 500) else bio end,
    emp_id = case when p ? 'emp_id' then upper(trim(coalesce(p ->> 'emp_id', ''))) else emp_id end
  where lecturer_id = v_id;
  for c in select distinct course_id from public.sessions where lecturer_ids ? v_id loop
    perform public.wcp_sync_course_lecturers(c.course_id);
  end loop;
  return jsonb_build_object('lecturer_id', v_id);
end $$;
