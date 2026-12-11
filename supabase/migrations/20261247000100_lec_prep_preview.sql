-- 寄課前確認給講師：寄信區右側的信件預覽（12/11）
-- 寄信函式（已驗證承辦人）呼叫，回傳某位講師那封信要用的資料；只供伺服器端使用，不開放網頁直接呼叫
create function public.wcp_lec_prep_preview(p_course text, p_lid text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.lecturers%rowtype;
begin
  select x.* into l from public.lecturers x join public.wcp_course_lecs(p_course) c on c.lecturer_id = x.lecturer_id where x.lecturer_id = p_lid;
  if l.lecturer_id is null then return null; end if;
  return jsonb_build_object(
    'to_name', l.name, 'to_email', coalesce(l.email, ''),
    'remind', exists (select 1 from public.mail_queue q where q.kind = 'lec_prep' and q.course_id = p_course and q.extra ->> 'lecturer_id' = l.lecturer_id
                        and coalesce(q.extra ->> 'test', '') <> 'true' and q.status = 'sent'),
    'course', (select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'venue', c.venue, 'mode', c.mode,
                 'online_url', c.online_url, 'cert_item', c.cert_item, 'cert_hours', c.cert_hours) from public.courses c where c.course_id = p_course),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('session_id', s.session_id, 'title', s.title, 'date', s.date,
                 'start_time', to_char(s.start_time, 'HH24:MI'), 'end_time', to_char(s.end_time, 'HH24:MI'),
                 'venue', s.venue) order by s.date nulls last, s.seq)
               from public.sessions s where s.course_id = p_course
                and (s.lecturer_ids ? l.lecturer_id
                     or not exists (select 1 from public.sessions z where z.course_id = p_course and z.lecturer_ids ? l.lecturer_id))), '[]'::jsonb));
end $$;
revoke all on function public.wcp_lec_prep_preview(text, text) from public, anon, authenticated;
