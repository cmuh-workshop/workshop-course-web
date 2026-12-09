/* 刪除草稿課程（例如複製出來沒用到的）：只限草稿、而且從來沒有任何報名紀錄；單元、待辦等一起刪除，變更紀錄留一筆 */
create function public.admin_lg_course_delete(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  if c.status <> 'draft' then raise exception '只能刪除草稿課程；已發布的課程請用「結案」或改成已取消'; end if;
  if exists (select 1 from public.registrations where course_id = p_course) then raise exception '這門課已有報名紀錄，不能刪除'; end if;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.delete', 'courses', p_course,
          jsonb_build_object('title', c.title, 'status', c.status, 'sessions', (select count(*) from public.sessions where course_id = p_course)), null);
  delete from public.courses where course_id = p_course;
  return jsonb_build_object('course_id', p_course, 'deleted', true);
end $$;
revoke all on function public.admin_lg_course_delete(text) from public, anon;
grant execute on function public.admin_lg_course_delete(text) to authenticated;
