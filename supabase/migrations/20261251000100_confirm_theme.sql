-- 報名確認信配色（12/11）：藍、綠、紫、紅四種（淺一階），同時段的課換色區分
-- 沒指定的課依課程代碼自動分配；一鍵成真第二單元與同時段的臨床教練工作坊（藍）區分，先設為綠
create or replace function public.admin_confirm_mail_set(p_course text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v jsonb := '{}'::jsonb; k text; x text;
begin
  perform public.admin_require();
  if p is not null and jsonb_typeof(p) <> 'object' then raise exception '內容格式不正確'; end if;
  select confirm_mail into v_old from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到這門課'; end if;
  foreach k in array array['theme', 'subject', 'lead', 'checkin', 'prep', 'line_text', 'line_url', 'line_qr', 'notes'] loop
    x := trim(coalesce(p ->> k, ''));
    if length(x) > (case k when 'subject' then 150 when 'checkin' then 200 when 'line_url' then 300 when 'line_qr' then 500 else 2000 end) then
      raise exception '%太長，請精簡', case k when 'subject' then '主旨' when 'lead' then '開頭說明' when 'checkin' then '報到時間' when 'prep' then '課前準備'
        when 'line_text' then 'LINE 群組說明' when 'notes' then '上課須知' else '網址' end;
    end if;
    if k = 'theme' and x <> '' and x not in ('navy', 'teal', 'purple', 'wine') then raise exception '配色不正確'; end if;
    if k = 'line_url' and x <> '' and x !~ '^https://(line\.me|lin\.ee)/' then raise exception 'LINE 邀請連結需以 https://line.me/ 或 https://lin.ee/ 開頭'; end if;
    if k = 'line_qr' and x <> '' and x !~ '^https://' then raise exception 'QR 圖片網址需以 https:// 開頭'; end if;
    if x <> '' then v := v || jsonb_build_object(k, x); end if;
  end loop;
  if v = '{}'::jsonb then v := null; end if;
  update public.courses set confirm_mail = v where course_id = p_course;
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'course.confirm_mail', 'courses', p_course, jsonb_build_object('confirm_mail', v_old), jsonb_build_object('confirm_mail', v));
  return coalesce(v, '{}'::jsonb);
end $$;

update public.courses set confirm_mail = coalesce(confirm_mail, '{}'::jsonb) || '{"theme": "teal"}'::jsonb
 where course_id = 'C2026-002' and coalesce(confirm_mail ->> 'theme', '') = '';
