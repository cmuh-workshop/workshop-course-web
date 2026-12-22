-- 唯讀：員工代號格式（只有筆數）
select count(*) filter (where emp_id = '007651') exact, count(*) filter (where ltrim(emp_id, '0') = '7651') no_zero,
       count(*) filter (where emp_id = '007651' and not coalesce(active, true)) inactive,
       count(*) filter (where emp_id ~ '^0') lead_zero, count(*) filter (where emp_id ~ '^\d{6}$') six_digit, count(*) total
  from public.staff;
select count(*) lec_with_emp from public.lecturers where emp_id <> '';
