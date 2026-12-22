-- 唯讀：名冊單位的層級（只有單位名稱與人數，不含個人資料）
select count(*) staff_active, count(distinct unit) units, count(*) filter (where unit = '') no_unit from public.staff where active;
select count(*) filter (where unit ~ '部$') ends_bu, count(*) filter (where unit ~ '科$') ends_ke, count(*) filter (where unit !~ '(部|科)$') other
  from (select distinct unit from public.staff where active and unit <> '') u;
select unit, count(*) n from public.staff where active and unit <> '' group by unit order by n desc limit 25;
select count(*) regs, count(*) filter (where r.unit = coalesce(s.unit, '')) same_as_roster, count(*) filter (where s.emp_id is null) not_in_roster
  from public.registrations r left join public.staff s using (emp_id);
