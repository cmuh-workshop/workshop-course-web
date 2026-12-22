-- 開課儲存：主辦單位、CFD 課程編號（只能數字、不能重複）
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare a text; b text; ok boolean;
begin
  a := public.admin_lg_save(jsonb_build_object('title', 'CI 課程 A', 'host', '教師發展中心', 'elearning_course_no', '2232', 'sessions', '[]'::jsonb)) ->> 'course_id';
  assert (select host = '教師發展中心' and elearning_course_no = '2232' from public.courses where course_id = a), '主辦單位與 CFD 編號要存起來';
  begin perform public.admin_lg_save(jsonb_build_object('title', 'CI 課程 B', 'elearning_course_no', '2232', 'sessions', '[]'::jsonb)); ok := false;
  exception when others then ok := sqlerrm like '%已用在課程%'; end;
  assert ok, '同一 CFD 編號不能用在兩門課';
  begin perform public.admin_lg_save(jsonb_build_object('title', 'CI 課程 C', 'elearning_course_no', '22x', 'sessions', '[]'::jsonb)); ok := false;
  exception when others then ok := sqlerrm like '%只能填數字%'; end;
  assert ok, 'CFD 編號只能數字';
  perform public.admin_lg_save(jsonb_build_object('course_id', a, 'title', 'CI 課程 A', 'elearning_course_no', '2232', 'sessions', '[]'::jsonb));
  assert (select host from public.courses where course_id = a) = '教師發展中心', '沒帶主辦單位時保留原值';
  b := public.admin_lg_save(jsonb_build_object('title', 'CI 課程 D', 'sessions', '[]'::jsonb)) ->> 'course_id';
  assert (select host = '師培中心' and elearning_course_no = '' from public.courses where course_id = b), '預設師培中心、CFD 編號可空白';
end $$;
select 'ok 05_course_save';
rollback;
