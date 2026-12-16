-- 診斷：哪些課程的講師課前確認題目含「助教」（唯讀；只輸出課程代碼、題目代碼與題目文字，不含個人資料）
\pset pager off
begin transaction read only;
select c.course_id, 'course' src, q ->> 'id' qid, q ->> 'text' qtext, q -> 'opts' opts, q -> 'skip_if' req
  from public.courses c, jsonb_array_elements(case when jsonb_typeof(c.prep_questions) = 'array' then c.prep_questions else '[]'::jsonb end) q
 where q ->> 'text' like '%助教%' or q ->> 'id' in ('q20', 'q20_1', 'q21_1')
union all
select c.course_id, 'by_lecturer', q ->> 'id', q ->> 'text', q -> 'opts', q -> 'skip_if'
  from public.courses c, jsonb_each(case when jsonb_typeof(c.prep_questions_by) = 'object' then c.prep_questions_by else '{}'::jsonb end) b,
       jsonb_array_elements(case when jsonb_typeof(b.value) = 'array' then b.value else '[]'::jsonb end) q
 where q ->> 'text' like '%助教%'
union all
select 'DEFAULT', 'app_settings', q ->> 'id', q ->> 'text', q -> 'opts', q -> 'skip_if'
  from public.app_settings s, jsonb_array_elements(s.value) q
 where s.key = 'lecturer_prep_questions' and q ->> 'text' like '%助教%'
order by 1, 2, 3;
rollback;
