-- 唯讀：員工代號格式（只有樣式與筆數，不列代號）
select regexp_replace(regexp_replace(emp_id, '[0-9]', '9', 'g'), '[A-Za-z]', 'A', 'g') pattern, count(*) n
  from public.staff group by 1 order by 2 desc limit 12;
select count(*) filter (where emp_id like '%7651') ends_7651 from public.staff;
