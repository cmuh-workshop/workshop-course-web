-- 測試名冊：只用來試登入與報名。員工代號都以 DEMO 開頭，正式名冊匯入前整批刪除
-- （delete from public.staff where emp_id like 'DEMO%'）。信箱為不存在的測試網域。
insert into public.staff (emp_id, name, email, unit, title, job) values
('DEMO001', '測試甲', 'demo001@example.invalid', '教學部', '研究助理', '行政'),
('DEMO002', '測試乙', 'demo002@example.invalid', '內科部', '主治醫師', '醫師'),
('DEMO003', '測試丙', 'demo003@example.invalid', '護理部', '護理師', '護理');

-- 讓「名額已滿／候補」也能測：DEMO-003 名額改為 1
update public.courses set capacity = 1, waitlist_on = true where course_id = 'DEMO-003';
