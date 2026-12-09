/* 名冊職類判斷：職類欄是「其他」或空白時，改用職稱判斷（例：職類＝其他、職稱＝物理治療師 → 醫事） */
create function public.wcp_staff_job(p_job text, p_title text) returns text language sql immutable set search_path = '' as $$
  select case
    when public.wcp_job_of(p_job) in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政') then public.wcp_job_of(p_job)
    when public.wcp_job_of(p_title) in ('醫師', '護理', '醫事職類（含醫技、藥師、治療師等）', '行政') then public.wcp_job_of(p_title)
    else '' end $$;
revoke all on function public.wcp_staff_job(text, text) from public, anon, authenticated;

create or replace function public.wcp_screen(p_course text, p_emp text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.courses%rowtype; r jsonb; v_emp text := public.wcp_norm_emp(p_emp);
  s public.staff%rowtype; v_raw text := ''; v_job text := ''; v_pool text := '';
  v_reasons text[] := '{}'; v_kw text; v_lists text[]; v_hit text; v_on boolean;
begin
  select * into c from public.courses where course_id = p_course;
  r := coalesce(c.audience_rule, '{}'::jsonb);
  v_on := public.wcp_quota_on(r);
  v_kw := nullif(trim(coalesce(r ->> 'exclude_completed', '')), '');
  select coalesce(array_agg(x), '{}') into v_lists from jsonb_array_elements_text(case when jsonb_typeof(r -> 'exclude_lists') = 'array' then r -> 'exclude_lists' else '[]'::jsonb end) x;
  if not v_on and v_kw is null and cardinality(v_lists) = 0 then
    return jsonb_build_object('on', false, 'verdict', 'ok');
  end if;

  select * into s from public.staff where emp_id = v_emp;
  if found then
    v_raw := trim(concat_ws('／', nullif(trim(s.job), ''), nullif(trim(s.title), '')));
    v_job := public.wcp_staff_job(s.job, s.title);
  end if;
  v_pool := public.wcp_pool(v_job);

  for v_hit in select l.list_name from public.screen_lists l where l.emp_id = v_emp and l.list_name = any (v_lists) order by 1 loop
    v_reasons := v_reasons || v_hit;
  end loop;
  if v_kw is not null and exists (
      select 1 from public.registrations g join public.courses gc on gc.course_id = g.course_id
       where g.emp_id = v_emp and g.course_id <> p_course and g.status = 'registered'
         and position(v_kw in gc.title) > 0
         and exists (select 1 from public.registration_sessions rs where rs.reg_id = g.reg_id)
         and not exists (select 1 from public.registration_sessions rs
                          where rs.reg_id = g.reg_id
                            and not exists (select 1 from public.attendance a where a.reg_id = g.reg_id and a.session_id = rs.session_id and a.qualified))) then
    v_reasons := v_reasons || ('已合格完訓' || v_kw)::text;
  end if;

  if cardinality(v_reasons) > 0 then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', v_pool, 'reasons', to_jsonb(v_reasons), 'in_roster', s.emp_id is not null);
  end if;
  if v_on and v_job = '行政' then
    return jsonb_build_object('on', true, 'verdict', 'block', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array('非醫師或醫事人員'), 'in_roster', true);
  end if;
  if v_on and v_pool = '' then
    return jsonb_build_object('on', true, 'verdict', 'review', 'job', v_job, 'pool', '', 'reasons', jsonb_build_array(case when s.emp_id is null then '全院名冊查無此人' else '名冊職類無法判斷（' || left(v_raw, 30) || '）' end),
                              'in_roster', s.emp_id is not null);
  end if;
  return jsonb_build_object('on', true, 'verdict', 'ok', 'job', v_job, 'pool', v_pool, 'reasons', '[]'::jsonb, 'in_roster', s.emp_id is not null);
end $$;

create or replace function public.admin_lg_roster_jobs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (with k as (
      select public.wcp_staff_job(job, title) cat, trim(concat_ws('／', nullif(trim(job), ''), nullif(trim(title), ''))) raw
        from public.staff where coalesce(active, true))
    select jsonb_build_object(
      'total', (select count(*) from k),
      'doctor', (select count(*) from k where public.wcp_pool(cat) = 'doctor'),
      'medical', (select count(*) from k where public.wcp_pool(cat) = 'medical'),
      'admin', (select count(*) from k where cat = '行政'),
      'unknown', (select count(*) from k where cat = ''),
      'unknown_jobs', coalesce((select jsonb_agg(jsonb_build_object('job', case when raw = '' then '（空白）' else raw end, 'n', n) order by n desc)
                                  from (select raw, count(*) n from k where cat = '' group by raw order by n desc limit 40) u), '[]'::jsonb)));
end $$;
