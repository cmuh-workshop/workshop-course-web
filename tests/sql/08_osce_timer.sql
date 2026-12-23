-- 現場卡鐘：上傳、預定時間、現在開始、延後提前、學員 key 讀取
\set ON_ERROR_STOP 1
begin;
\ir _fixture.sql
do $$
declare d jsonb; r jsonb; k text; a1 timestamptz;
begin
  d := public.admin_osce_timer_save('CI-1', '{"src":"t.xls","planned":"14:20","phases":[{"o":0,"d":10,"name":"進入分站"},{"o":10,"d":42,"name":"1-1小組討論"}],"cues":[{"o":0,"text":"進場"}]}');
  assert (d ->> 'on')::boolean and (d ->> 'planned') = '14:20', '上傳後可讀到：' || d;
  assert (d ->> 'planned_at')::timestamptz = ((current_date + 10) + time '14:20') at time zone 'Asia/Taipei', '預定時間＝上課日 14:20（台灣時間）';
  assert d -> 'anchor' is null or jsonb_typeof(d -> 'anchor') = 'null', '還沒開始';
  d := public.admin_osce_timer_anchor('CI-1', 'start', 0);
  a1 := (d ->> 'anchor')::timestamptz;
  assert a1 is not null, '現在開始';
  d := public.admin_osce_timer_anchor('CI-1', 'shift', 60);
  assert (d ->> 'anchor')::timestamptz = a1 + interval '60 seconds', '延後 1 分';
  d := public.admin_osce_timer_anchor('CI-1', 'clear', 0);
  assert d -> 'anchor' is null or jsonb_typeof(d -> 'anchor') = 'null', '取消開始';
  -- 學員用自己的連結 key 讀卡鐘
  r := public.wcp_register('CI041', '甲', 'CI-1', 'a@example.invalid', '', null, '', '', '醫師');
  select view_key::text into k from public.registrations where reg_id = r ->> 'reg_id';
  assert (public.wcp_osce_timer(k) ->> 'on')::boolean, '學員可讀卡鐘';
  assert not (public.wcp_osce_timer('00000000-0000-0000-0000-000000000000') ->> 'ok')::boolean, '錯的 key 讀不到';
  d := public.admin_osce_timer_save('CI-1', '{}');
  assert not (d ->> 'on')::boolean, '清除時程';
end $$;
select 'ok 08_osce_timer';
rollback;
