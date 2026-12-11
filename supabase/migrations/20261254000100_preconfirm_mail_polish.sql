/* 出席確認信：資訊卡加上講師（姓名、職稱、單位；不含信箱） */
create or replace function public.wcp_pre_cfg(c public.courses) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g jsonb := coalesce(c.pre_cfg, '{}'::jsonb); t record;
  f text := 'YYYY-MM-DD"T"HH24:MI';
begin
  select * into t from public.wcp_pre_times(c);
  return jsonb_build_object(
    'on', coalesce(c.preconfirm_on, false),
    'auto', coalesce((g ->> 'auto')::boolean, true),
    'days', case when g ->> 'days' in ('3', '5', '7') then (g ->> 'days')::int else 7 end,
    'remind', coalesce((g ->> 'remind')::boolean, true),
    'auto_wl', coalesce((g ->> 'auto_wl')::boolean, false),
    'due_set', coalesce(g ->> 'due', '') <> '',
    'send_at', coalesce(to_char(t.send_at at time zone 'Asia/Taipei', f), ''),
    'due_at', coalesce(to_char(t.due_at at time zone 'Asia/Taipei', f), ''),
    'due2_at', coalesce(to_char(t.due2_at at time zone 'Asia/Taipei', f), ''),
    'first_at', coalesce(to_char(t.first_at at time zone 'Asia/Taipei', f), ''),
    'send_txt', public.wcp_md_dow(t.send_at), 'due_txt', public.wcp_md_dow(t.due_at),
    'due2_txt', public.wcp_md_dow(t.due2_at), 'first_txt', public.wcp_md_dow(t.first_at),
    'send_past', t.send_at is not null and now() >= t.send_at,
    'due_past', t.due_at is not null and now() >= t.due_at,
    'started', t.first_at is not null and now() >= t.first_at,
    'lecturers', coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'title', l.title, 'unit', l.unit) order by x.ord)
        from (select id, min(s.seq * 100 + n) ord from public.sessions s
                cross join lateral jsonb_array_elements_text(s.lecturer_ids) with ordinality as ids(id, n)
               where s.course_id = c.course_id group by id) x
        join public.lecturers l on l.lecturer_id = x.id), '[]'::jsonb));
end $$;
revoke all on function public.wcp_pre_cfg(public.courses) from public, anon, authenticated;
