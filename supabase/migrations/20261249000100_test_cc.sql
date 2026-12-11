-- 測試信另寄給（12/11）：每門課可設定測試信同時寄給其他承辦人（副本），開課通知／課前通知與講師課前確認的測試信都適用
-- 臨床教練工作坊（C2026-005）依承辦人要求加上 033643
alter table public.courses add column if not exists test_cc text not null default '';
update public.courses set test_cc = '033643@tool.caaumed.org.tw' where course_id = 'C2026-005' and test_cc = '';

-- 寄信函式（伺服器端）讀取用
create function public.wcp_course_test_cc(p_course text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select test_cc from public.courses where course_id = p_course), '') $$;
revoke all on function public.wcp_course_test_cc(text) from public, anon, authenticated;

create function public.admin_course_test_cc(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return jsonb_build_object('test_cc', coalesce((select test_cc from public.courses where course_id = p_course), ''));
end $$;

-- 以逗號、頓號或空白分隔，最多 5 個院內信箱
create function public.admin_course_test_cc_set(p_course text, p_list text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text[] := '{}'; x text; v_old text;
begin
  perform public.admin_require();
  select test_cc into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  foreach x in array regexp_split_to_array(lower(trim(coalesce(p_list, ''))), '[\s,，、;；]+') loop
    if x = '' then continue; end if;
    if x !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then raise exception '信箱格式不正確：%', x; end if;
    if not x = any(v) then v := v || x; end if;
  end loop;
  if cardinality(v) > 5 then raise exception '最多 5 個信箱'; end if;
  update public.courses set test_cc = array_to_string(v, ',') where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.test_cc', 'courses', p_course, jsonb_build_object('test_cc', v_old), jsonb_build_object('test_cc', array_to_string(v, ',')));
  return jsonb_build_object('test_cc', array_to_string(v, ','));
end $$;
revoke all on function public.admin_course_test_cc(text), public.admin_course_test_cc_set(text, text) from public, anon;
grant execute on function public.admin_course_test_cc(text), public.admin_course_test_cc_set(text, text) to authenticated;

create or replace function public.admin_lec_prep_send(p_course text, p_ids text[], p_test boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c public.courses%rowtype; l record; v_bad text[]; v_no text[] := '{}'; v_today text[] := '{}'; v_n int := 0;
  v_me text := lower(coalesce(auth.jwt() ->> 'email', '')); v_day date := (now() at time zone 'Asia/Taipei')::date; v_remind boolean;
begin
  perform public.admin_require();
  if not exists (select 1 from public.mail_settings where id = 1 and enabled and token_enc <> '') then
    raise exception '請先在通知中心「寄件設定」連結院內信箱並開始寄送';
  end if;
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  if c.status = 'draft' then raise exception '課程發布後，講師專屬連結才能使用；請先開放報名再寄'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception '請選擇要寄給哪些講師'; end if;
  select array_agg(i) into v_bad from unnest(p_ids) i where not exists (select 1 from public.wcp_course_lecs(p_course) x where x.lecturer_id = i);
  if v_bad is not null then raise exception '%', '不是這門課的講師：' || array_to_string(v_bad, '、'); end if;

  if p_test then
    if v_me = '' then raise exception '讀不到你的信箱，請重新登入'; end if;
    select * into l from public.lecturers where lecturer_id = p_ids[1];
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('lec_prep', null, p_course, v_me, l.name, jsonb_build_object('lecturer_id', l.lecturer_id, 'key', l.access_key::text, 'test', true, 'cc', coalesce(c.test_cc, '')), 'queued', v_me);
    return jsonb_build_object('test', true, 'to', v_me, 'cc', coalesce(c.test_cc, ''), 'sample', l.name);
  end if;

  for l in select x.* from public.lecturers x where x.lecturer_id = any(p_ids) order by array_position(p_ids, x.lecturer_id) loop
    if coalesce(trim(l.email), '') = '' then v_no := v_no || l.name; continue; end if;
    if exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                 and coalesce(q.extra ->> 'test', '') <> 'true' and q.status in ('queued', 'sending', 'sent')
                 and (q.created_at at time zone 'Asia/Taipei')::date = v_day) then
      v_today := v_today || l.name; continue;
    end if;
    v_remind := exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                          and coalesce(q.extra ->> 'test', '') <> 'true' and q.status = 'sent');
    insert into public.mail_queue (kind, reg_id, course_id, to_email, to_name, extra, status, created_by)
    values ('lec_prep', null, p_course, lower(trim(l.email)), l.name,
            jsonb_build_object('lecturer_id', l.lecturer_id, 'key', l.access_key::text, 'remind', v_remind), 'queued', v_me);
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    insert into public.audit_log (actor, action, table_name, record_id, before, after)
    values (v_me, 'lec_prep.send', 'courses', p_course, null, jsonb_build_object('count', v_n, 'lecturers', to_jsonb(p_ids)));
  end if;
  return jsonb_build_object('queued', v_n, 'no_email', to_jsonb(v_no), 'today', to_jsonb(v_today));
end $$;
