-- 測試資料：第一版用來檢查課程清單畫面。課程編號都以 DEMO- 開頭、標題都有【測試】，
-- 正式上線前會用另一份變更檔整批刪除（delete from public.courses where course_id like 'DEMO-%'）。

insert into public.courses (course_id, title, description, course_type, mode, venue, capacity, waitlist_on,
  reg_open_at, reg_close_at, status, cert_category, cert_item, cert_hours) values
('DEMO-001', '【測試】教學技巧工作坊：臨床回饋實作', '以實際案例練習即時回饋與 one-minute preceptor。', 'workshop', 'onsite',
  '第一醫療大樓 10 樓 第二會議室', 40, true, '2026-12-01 09:00+08', '2027-01-15 17:00+08', 'open', 'teaching', '教學技巧(基礎)', 3),
('DEMO-002', '【測試】AI 應用類課程：生成式 AI 於臨床教學', '兩個單元：工具入門與教案實作。', 'workshop', 'onsite',
  '教學部 第一討論室', 30, false, '2026-12-01 09:00+08', '2027-01-20 17:00+08', 'open', 'teaching', 'AI應用類課程', 6),
('DEMO-003', '【測試】醫學倫理：知情同意案例討論', '線上直播，課後填問卷即可取得時數。', 'online', 'online',
  '', 200, false, '2026-12-01 09:00+08', '2027-02-05 12:00+08', 'open', 'general', '04.醫學倫理', 2),
('DEMO-004', '【測試】課程設計（基礎）', '下月開放報名，用來檢查「尚未開放」的顯示。', 'lecture', 'onsite',
  '第一醫療大樓 B1 國際會議廳', 120, true, '2027-01-04 09:00+08', '2027-02-20 17:00+08', 'open', 'teaching', '課程設計(基礎)', 2);

insert into public.sessions (session_id, course_id, seq, title, date, start_time, end_time, hours, venue) values
('DEMO-001-1', 'DEMO-001', 1, '', '2027-01-22', '13:30', '16:30', 3, ''),
('DEMO-002-1', 'DEMO-002', 1, '第一單元：工具入門', '2027-01-28', '13:30', '16:30', 3, ''),
('DEMO-002-2', 'DEMO-002', 2, '第二單元：教案實作', '2027-02-25', '13:30', '16:30', 3, ''),
('DEMO-003-1', 'DEMO-003', 1, '', '2027-02-10', '12:10', '13:50', 2, ''),
('DEMO-004-1', 'DEMO-004', 1, '', '2027-03-03', '17:30', '19:30', 2, '');
