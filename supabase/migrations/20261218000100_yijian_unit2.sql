-- 一鍵成真 Agent 實戰工作坊（第二單元，12/18）建到新平台：課程設定沿用舊系統 LegacyImport.js 的 YIJIAN_WORKSHOP
-- 課程編號優先沿用舊系統的 C2026-002（舊連結仍可用）；已被使用就取下一號。報名名單由承辦人在總控台「匯入名單」匯入（不寄信）。
-- 課後問卷＝第二單元版：預設題目在 A3 後多一題 A4（是否參加第一單元），其餘相同。
do $$
declare
  v_id   text;
  v_lec  jsonb := '[]'::jsonb;
  l      record;
  v_lid  text;
  v_n    integer;
  v_qs   jsonb;
begin
  if exists (select 1 from public.courses where title = '一鍵成真 Agent 實戰工作坊（第二單元）') then return; end if;
  v_id := case when exists (select 1 from public.courses where course_id = 'C2026-002') then null else 'C2026-002' end;
  if v_id is null then
    select 'C2026-' || lpad((coalesce(max(substring(course_id from '^C2026-(\d+)$')::integer), 0) + 1)::text, 3, '0') into v_id
      from public.courses where course_id ~ '^C2026-\d+$';
  end if;

  for l in select * from (values (1, '郭淑柳', '', '臺北醫學大學 護理學系'), (2, '吳維喬', '主治醫師', '衛生福利部雙和醫院 胸腔外科'),
                                 (3, '孫國倫', '組長', '臺北醫學大學附設醫院 臨床藥學組')) as x(n, name, title, unit) order by n loop
    select lecturer_id into v_lid from public.lecturers where name = l.name limit 1;
    if v_lid is null then
      select coalesce(max(substring(lecturer_id from '^L(\d+)$')::integer), 0) + 1 into v_n from public.lecturers;
      v_lid := 'L' || lpad(v_n::text, 3, '0');
      insert into public.lecturers (lecturer_id, name, title, unit) values (v_lid, l.name, l.title, l.unit);
    end if;
    v_lec := v_lec || to_jsonb(v_lid);
    v_lid := null;
  end loop;

  select jsonb_agg(q order by ord) into v_qs from (
    select q, n * 10 as ord from public.survey_templates t, jsonb_array_elements(t.questions) with ordinality as e(q, n) where t.is_default
    union all
    select '{"id": "A4", "section": "A、基本資料", "type": "single", "req": true, "opts": ["是", "否"], "text": "您是否參加了 11/13 第一單元（AI Agent 網頁製作）？"}'::jsonb,
           (select n * 10 + 5 from public.survey_templates t, jsonb_array_elements(t.questions) with ordinality as e(q, n) where t.is_default and q ->> 'id' = 'A3')
  ) x;

  insert into public.courses (course_id, title, description, course_type, mode, venue, organizer_email, capacity, waitlist_on,
    reg_open_at, reg_close_at, grouping_on, cert_template_id, cert_hours, status, created_by)
  values (v_id, '一鍵成真 Agent 實戰工作坊（第二單元）',
    '第二單元以 Google Apps Script 作為自動化的起點，練習試算表與表單自動化、觸發執行與連接器串接，並設計網站的資料欄位與讀寫流程。各時段皆包含講解、示範與實作。',
    'workshop', 'onsite', '立夫教學大樓 三樓 超音波中心', '103620@tool.caaumed.org.tw', 40, false,
    '2026-11-01 09:00+08', '2026-11-12 17:00+08', true, 'default', 4, 'open', 'migration');
  insert into public.sessions (session_id, course_id, seq, title, date, start_time, end_time, hours, lecturer_ids, survey_questions)
  values (v_id || '-1', v_id, 1, '第二單元｜Apps Script 自動化 Agent 工作坊', '2026-12-18', '08:10', '13:00', 4, v_lec, v_qs);
  perform public.wcp_sync_course_lecturers(v_id);
  if not exists (select 1 from public.tasks where course_id = v_id) then
    insert into public.tasks (task_id, course_id, title, due_date)
    select v_id || '-T' || row_number() over (order by t.offset_days, t.template_task_id), v_id, t.title, date '2026-12-18' + t.offset_days
      from public.task_templates t;
  end if;
end $$;
