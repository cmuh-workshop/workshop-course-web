-- 診斷：學員取消規則上線檢查（唯讀；只輸出課程代碼、時間與人數，不含個人資料）
\pset pager off
begin transaction read only;
select c.course_id, c.status, public.wcp_cancel_mode(c.audience_rule) mode,
       public.wcp_tp(public.wcp_first_start(c.course_id)) first_start, public.wcp_tp(public.wcp_cancel_deadline(c.course_id)) deadline,
       (select count(*) from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted') waitlisted
  from public.courses c where c.status <> 'draft' order by 1;
select x ->> 'course_id' cid, x ->> 'seats_left' seats_left, x -> 'quota' -> 'doctor' ->> 'left' doc_left, x -> 'quota' -> 'medical' ->> 'left' med_left
  from jsonb_array_elements(public.open_courses()) x order by 1;
select 'cancel_requests' t, count(*) from public.cancel_requests;
select 'holidays' t, jsonb_array_length(value) from public.app_settings where key = 'holidays';
rollback;
