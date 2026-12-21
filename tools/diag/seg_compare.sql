-- 唯讀：新的人群函式 vs 目前寄信頁的對象計算（只有課程代碼、人群代碼、人數）
with segs as (select unnest(array['registered','waitlisted','att_yes','att_none','att_unsent','prereq','no_regok']) s),
cs as (select course_id from public.courses where status <> 'draft')
select cs.course_id, segs.s,
  (select count(*) from public.wcp_mail_targets(jsonb_build_object('course_id', cs.course_id, 'kind', 'notice', 'group', 'reg', 'segs', jsonb_build_array(segs.s)))) as old_n,
  (select count(*) from public.wcp_seg_regs(cs.course_id, segs.s)) as new_n
from cs cross join segs
where (select count(*) from public.wcp_mail_targets(jsonb_build_object('course_id', cs.course_id, 'kind', 'notice', 'group', 'reg', 'segs', jsonb_build_array(segs.s))))
   <> (select count(*) from public.wcp_seg_regs(cs.course_id, segs.s))
order by 1, 2;
select count(*) as courses_checked from public.courses where status <> 'draft';
select c.course_id, jsonb_object_agg(s, (select count(*) from public.wcp_seg_regs(c.course_id, s))) as counts
from public.courses c cross join unnest(public.wcp_seg_list()) s where c.status <> 'draft' group by c.course_id order by 1;
