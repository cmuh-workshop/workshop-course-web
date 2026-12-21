-- 通知排程：每門課的排程列（只列課程代碼、列名、方式、狀態、時間）
select s.course_id, s.title, s.mode, s.state, public.wcp_tp(public.wcp_sched_at(s)) at, coalesce(s.result ->> 'note', '') note
  from public.course_schedules s order by s.course_id, public.wcp_sched_at(s) nulls last, s.sched_id;
select course_id, public.wcp_tp(public.wcp_cancel_deadline(course_id)) cancel_deadline,
       public.wcp_tp(nullif(public.wcp_auto_promote_until(course_id), 'infinity')) promote_until, pre_cfg ->> 'due' due, pre_cfg ->> 'auto' pre_auto, preconfirm_on
  from public.courses where course_id in (select distinct course_id from public.course_schedules) order by 1;
