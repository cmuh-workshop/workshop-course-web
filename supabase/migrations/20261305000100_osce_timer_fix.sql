/* 現場卡鐘修正（12/23）：回傳預定時間文字（planned）；單元沒有日期時（例：測試課程）planned_at 為空，手機改以「現在開始」為準 */
create or replace function public.wcp_osce_timer_out(c public.courses) returns jsonb
language sql stable set search_path = '' as $$
  select case when coalesce(jsonb_array_length(c.osce_timer -> 'phases'), 0) = 0 then jsonb_build_object('ok', true, 'on', false, 'now', now())
    else jsonb_build_object('ok', true, 'on', true, 'now', now(), 'planned', c.osce_timer -> 'planned',
      'planned_at', ((select min(s.date) from public.sessions s where s.course_id = c.course_id) + (c.osce_timer ->> 'planned')::time) at time zone 'Asia/Taipei',
      'anchor', c.osce_timer -> 'anchor', 'phases', c.osce_timer -> 'phases', 'cues', coalesce(c.osce_timer -> 'cues', '[]'::jsonb)) end $$;
revoke all on function public.wcp_osce_timer_out(public.courses) from public, anon, authenticated;
