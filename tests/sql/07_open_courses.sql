-- 課程列表暫存：結果與即時計算一致；10 秒內重用
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare a jsonb; b jsonb;
begin
  delete from public.cache_kv where k = 'open_courses';
  a := public.open_courses();
  assert a = public.wcp_open_courses_calc(), '暫存結果和即時計算相同';
  assert a @> '[{"course_id": "CI-1"}]', '開放中的課程要出現';
  update public.courses set title = '改名' where course_id = 'CI-1';
  b := public.open_courses();
  assert b = a, '10 秒內用暫存';
  update public.cache_kv set at = now() - interval '11 seconds' where k = 'open_courses';
  b := public.open_courses();
  assert b @> '[{"course_id": "CI-1", "title": "改名"}]', '過期後重算';
end $$;
select 'ok 07_open_courses';
rollback;
