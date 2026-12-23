/* 現場卡鐘同步（12/23）：承辦人上傳中控室卡鐘時程（coaching_time.xls），學員與 Facilitator 手機依同一份時程倒數。
   - courses.osce_timer：{ src, planned:'14:20', phases:[{o:分鐘, d:分鐘, name}], cues:[{o:分鐘, text}], anchor:實際開始時間 }
   - 中控室到場後人工開始：承辦人按「現在開始」寫入 anchor；可整體延後／提前（anchor ± 秒）；未開始時以預定時間顯示
   - 時間以伺服器為準（回傳 now，前端校正手機時鐘差） */
alter table public.courses add column if not exists osce_timer jsonb not null default '{}'::jsonb;

create or replace function public.wcp_osce_timer_out(c public.courses) returns jsonb
language sql stable set search_path = '' as $$
  select case when coalesce(jsonb_array_length(c.osce_timer -> 'phases'), 0) = 0 then jsonb_build_object('ok', true, 'on', false, 'now', now())
    else jsonb_build_object('ok', true, 'on', true, 'now', now(),
      'planned_at', ((select min(s.date) from public.sessions s where s.course_id = c.course_id) + (c.osce_timer ->> 'planned')::time) at time zone 'Asia/Taipei',
      'anchor', c.osce_timer -> 'anchor', 'phases', c.osce_timer -> 'phases', 'cues', coalesce(c.osce_timer -> 'cues', '[]'::jsonb)) end $$;
revoke all on function public.wcp_osce_timer_out(public.courses) from public, anon, authenticated;

-- 學員（個人連結 key）或 Facilitator（診間／個人 key）讀取卡鐘
create or replace function public.wcp_osce_timer(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_course text; c public.courses%rowtype;
begin
  if coalesce(p_key, '') !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false); end if;
  select r.course_id into v_course from public.registrations r where r.view_key = p_key::uuid and r.status = 'registered';
  if v_course is null then select x.course_id into v_course from public.wcp_osce_room_of(p_key) x; end if;
  if v_course is null and to_regprocedure('public.wcp_osce_fac_of(text)') is not null then
    execute 'select course_id from public.wcp_osce_fac_of($1)' into v_course using p_key;
  end if;
  if v_course is null then return jsonb_build_object('ok', false); end if;
  select * into c from public.courses where course_id = v_course;
  return public.wcp_osce_timer_out(c);
end $$;
grant execute on function public.wcp_osce_timer(text) to anon, authenticated;

create or replace function public.admin_osce_timer_get(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  return public.wcp_osce_timer_out(c) || jsonb_build_object('src', c.osce_timer -> 'src', 'planned', c.osce_timer -> 'planned', 'saved_at', c.osce_timer -> 'saved_at');
end $$;
revoke all on function public.admin_osce_timer_get(text) from public, anon;
grant execute on function public.admin_osce_timer_get(text) to authenticated;

-- 上傳／清除時程（換時程時重設「實際開始」）
create or replace function public.admin_osce_timer_save(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.admin_require();
  if p is null or coalesce(jsonb_typeof(p -> 'phases'), '') <> 'array' or jsonb_array_length(p -> 'phases') = 0 then
    v := '{}'::jsonb;
  else
    if coalesce(p ->> 'planned', '') !~ '^\d{1,2}:\d{2}$' then raise exception '時程缺少啟始時間'; end if;
    if jsonb_array_length(p -> 'phases') > 200 then raise exception '時程段落太多'; end if;
    v := jsonb_build_object('src', left(coalesce(p ->> 'src', ''), 120), 'planned', p ->> 'planned', 'phases', p -> 'phases',
      'cues', case when jsonb_typeof(p -> 'cues') = 'array' then p -> 'cues' else '[]'::jsonb end, 'saved_at', now());
  end if;
  update public.courses set osce_timer = v where course_id = p_course;
  if not found then raise exception '找不到課程'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.timer.save', 'courses', p_course, jsonb_build_object('src', v -> 'src', 'n', jsonb_array_length(coalesce(v -> 'phases', '[]'::jsonb))));
  return public.admin_osce_timer_get(p_course);
end $$;
revoke all on function public.admin_osce_timer_save(text, jsonb) from public, anon;
grant execute on function public.admin_osce_timer_save(text, jsonb) to authenticated;

-- 現在開始／整體延後或提前（秒）／取消開始
create or replace function public.admin_osce_timer_anchor(p_course text, p_act text, p_sec integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_base timestamptz;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if coalesce(jsonb_array_length(c.osce_timer -> 'phases'), 0) = 0 then raise exception '請先上傳卡鐘時程'; end if;
  if p_act = 'start' then
    update public.courses set osce_timer = osce_timer || jsonb_build_object('anchor', date_trunc('second', now())) where course_id = p_course;
  elsif p_act = 'shift' then
    if p_sec is null or abs(p_sec) > 3600 then raise exception '一次最多調整 60 分鐘'; end if;
    v_base := coalesce((c.osce_timer ->> 'anchor')::timestamptz, (public.wcp_osce_timer_out(c) ->> 'planned_at')::timestamptz);
    update public.courses set osce_timer = osce_timer || jsonb_build_object('anchor', v_base + make_interval(secs => p_sec)) where course_id = p_course;
  elsif p_act = 'clear' then
    update public.courses set osce_timer = osce_timer - 'anchor' where course_id = p_course;
  else raise exception '不明的操作';
  end if;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (lower(coalesce(auth.jwt() ->> 'email', '')), 'osce.timer.' || p_act, 'courses', p_course, jsonb_build_object('sec', p_sec));
  return public.admin_osce_timer_get(p_course);
end $$;
revoke all on function public.admin_osce_timer_anchor(text, text, integer) from public, anon;
grant execute on function public.admin_osce_timer_anchor(text, text, integer) to authenticated;
