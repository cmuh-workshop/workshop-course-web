-- Facilitator 個人 key、問題回報、作廢重發
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare L jsonb; k text; k2 text; r jsonb; iid bigint;
begin
  update public.courses set osce = jsonb_build_object('on', 'true', 'rooms', jsonb_build_object('101', jsonb_build_object('key', gen_random_uuid()::text, 'fac', '甲老師', 'station', 'H'))) where course_id = 'CI-1';
  L := public.admin_osce_fac_keys('CI-1');
  assert jsonb_array_length(L) = 1 and L -> 0 ->> 'name' = '甲老師', '依診間建立個人 key：' || L;
  k := L -> 0 ->> 'key';
  assert (select room from public.wcp_osce_room_of(k)) = '101', '個人 key 對應到診間';
  assert (public.wcp_osce_fac(k) ->> 'ok')::boolean and public.wcp_osce_fac(k) ->> 'room' = '101', 'Facilitator 頁可用個人 key';
  perform public.wcp_osce_fac_ping(k);
  assert (select seen_at is not null from public.osce_facs where key = k::uuid), '記錄到位';
  r := public.wcp_osce_issue_new(k, '學員分組及角色', true, '第 3 組少一人');
  assert (r ->> 'ok')::boolean and r -> 'issue' ->> 'who' = '甲老師' and (r -> 'issue' ->> 'urgent')::boolean, '回報成功：' || r;
  iid := (r -> 'issue' ->> 'id')::bigint;
  assert (public.admin_osce_issues('CI-1') -> 0 ->> 'unread_admin')::boolean, '承辦人看到未讀';
  r := public.admin_osce_issue_update(iid, '已請工作人員過去', null);
  assert r ->> 'status' = 'doing' and not (r ->> 'unread_admin')::boolean, '回覆後處理中、已讀';
  r := public.wcp_osce_issues(k);
  assert jsonb_array_length(r -> 'issues' -> 0 -> 'msgs') = 2, 'Facilitator 看到完整對話';
  r := public.admin_osce_issue_update(iid, '', 'done');
  assert r ->> 'status' = 'done', '標記已解決';
  -- 名牌遺失：作廢重發
  L := public.admin_osce_fac_rekey('CI-1', '101'); k2 := L -> 0 ->> 'key';
  assert k2 <> k, '發新 key';
  assert (select count(*) from public.wcp_osce_room_of(k)) = 0 or (select room from public.wcp_osce_room_of(k)) is null, '舊 key 失效';
  assert not (public.wcp_osce_fac(k) ->> 'ok')::boolean, '舊 key 打不開';
  assert not (public.wcp_osce_issue_new(k, '其他', false, 'x') ->> 'ok')::boolean, '舊 key 不能回報';
  assert (public.wcp_osce_timer(k2) ->> 'ok')::boolean, '新 key 可讀卡鐘';
  -- 主任總覽連結
  L := public.admin_osce_viewer_key('CI-1', 'new'); k := L ->> 'key';
  assert (public.wcp_osce_live(k) ->> 'ok')::boolean, '總覽連結可用';
  assert jsonb_array_length(public.wcp_osce_live(k) -> 'rooms') = 1, '總覽列出診間';
  assert jsonb_array_length(public.wcp_osce_live(k) -> 'issues') = 1 and public.wcp_osce_live(k) -> 'issues' -> 0 -> 'body' is null, '總覽有回報統計、不含內容';
  perform public.admin_osce_timer_save('CI-1', '{"planned":"14:20","phases":[{"o":0,"d":10,"name":"進入分站"}]}');
  assert (public.wcp_osce_timer(k) ->> 'on')::boolean, '總覽連結可讀卡鐘';
  perform public.admin_osce_viewer_key('CI-1', 'revoke');
  assert not (public.wcp_osce_live(k) ->> 'ok')::boolean, '作廢後打不開';
end $$;
select 'ok 09_osce_fac';
rollback;
