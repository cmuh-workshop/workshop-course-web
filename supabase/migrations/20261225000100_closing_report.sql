/* 結案報告資料：課程基本資料、報名人數、意見標籤統計（出席、時數、問卷沿用 admin_lg_hours） */
create function public.admin_lg_closing(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then raise exception '找不到課程'; end if;
  return jsonb_build_object(
    'course_id', c.course_id, 'title', c.title, 'venue', coalesce(c.venue, ''), 'capacity', c.capacity,
    'cert_category', coalesce(c.cert_category, ''), 'cert_item', coalesce(c.cert_item, ''), 'cert_hours', c.cert_hours,
    'lecturers', coalesce((select jsonb_agg(l.name || case when coalesce(l.title, '') <> '' then '（' || l.title || '）' else '' end order by x.ord)
        from public.wcp_course_lecs(p_course) x join public.lecturers l on l.lecturer_id = x.lecturer_id), '[]'::jsonb),
    'registered', (select count(*) from public.registrations where course_id = p_course and status = 'registered'),
    'waitlisted', (select count(*) from public.registrations where course_id = p_course and status = 'waitlisted'),
    'cancelled', (select count(*) from public.registrations where course_id = p_course and status = 'cancelled'),
    'tags', coalesce((select jsonb_object_agg(tag, n) from (
        select t.tag, count(*) n from public.survey_responses v join public.registrations r on r.reg_id = v.reg_id and r.status = 'registered',
          jsonb_each(case when jsonb_typeof(v.tags) = 'object' then v.tags else '{}'::jsonb end) k,
          jsonb_array_elements_text(case when jsonb_typeof(k.value) = 'array' then k.value else '[]'::jsonb end) t(tag)
         where v.course_id = p_course group by t.tag) z), '{}'::jsonb),
    'lecturer_replies', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'text', p.text))
        from public.lecturer_replies p join public.lecturers l on l.lecturer_id = p.lecturer_id where p.course_id = p_course), '[]'::jsonb));
end $$;
revoke all on function public.admin_lg_closing(text) from public, anon;
grant execute on function public.admin_lg_closing(text) to authenticated;
