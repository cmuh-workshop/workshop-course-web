/* CFD 課程編號（12/22）：開課表單「課程認證」卡片可填 CFD 課程中心的課程編號（例 2232），
   之後和 CFD、臨床教師認證系統對資料用。可留空；同一編號不能用在兩門正式課程。 */
create or replace function public.admin_lg_save(p jsonb) returns jsonb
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
  if coalesce(trim(p ->> 'elearning_course_no'), '') !~ '^(\d{1,10})?$' then raise exception 'CFD 課程編號只能填數字'; end if;
  if coalesce(trim(p ->> 'elearning_course_no'), '') <> '' and exists (select 1 from public.courses x
       where x.elearning_course_no = trim(p ->> 'elearning_course_no') and not x.is_test and x.course_id is distinct from v_id) then
    raise exception 'CFD 課程編號 % 已用在課程 %', trim(p ->> 'elearning_course_no'),
      (select x.course_id from public.courses x where x.elearning_course_no = trim(p ->> 'elearning_course_no') and not x.is_test and x.course_id is distinct from v_id limit 1);
  end if;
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
    host = case when p ->> 'host' in ('師培中心', '教師發展中心') then p ->> 'host' else host end,
    elearning_course_no = case when p ? 'elearning_course_no' then coalesce(trim(p ->> 'elearning_course_no'), '') else elearning_course_no end,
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
      survey_due_at = case when survey_due_custom then survey_due_at
                           when coalesce(v_s ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
                           then ((v_s ->> 'date')::date + 7 + time '23:59') at time zone 'Asia/Taipei' end
    where session_id = v_sid;
  end loop;
  perform public.wcp_sync_course_lecturers(v_id);
  return jsonb_build_object('course_id', v_id);
end $$;
