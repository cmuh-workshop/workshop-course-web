/* 12/14 定案：學員回覆「無法出席」一律直接取消報名（歸入已取消，取消原因「出席確認回覆無法出席」，紀錄保留）
   - 拿掉每門課的「自動候補」開關：wcp_pre_cfg 一律回傳 auto_wl = true，pre_submit 一律取消
   - 遞補仍照 48 小時規則：開課前 48 小時以外自動遞補，以內只取消、由承辦人決定
   - 既有課程（含 C2026-002）設定一併改為直接取消 */

update public.courses set pre_cfg = coalesce(pre_cfg, '{}'::jsonb) || '{"auto_wl": true}'::jsonb
 where pre_cfg is not null and coalesce((pre_cfg ->> 'auto_wl')::boolean, true) = false;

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
    'auto_wl', true,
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

create or replace function public.pre_submit(p_course text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; v jsonb; v_att boolean := coalesce((p ->> 'will_attend')::boolean, true);
  v_auto boolean := false; v_promo text;
begin
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  v := public.wcp_clean_answers(case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end, p -> 'answers', v_att);
  if jsonb_array_length(v -> 'errs') > 0 then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請檢查以下題目', 'details', v -> 'errs'); end if;
  insert into public.pre_confirms (reg_id, course_id, will_attend, answers, submitted_at) values (r.reg_id, p_course, v_att, v -> 'answers', now())
    on conflict (reg_id) do update set will_attend = excluded.will_attend, answers = excluded.answers, submitted_at = now(), kept_at = null;
  if not v_att and coalesce(c.preconfirm_on, false) and true
     and now() < coalesce(public.wcp_first_start(p_course), 'infinity'::timestamptz) then
    perform 1 from public.courses where course_id = p_course for update;
    update public.registrations set status = 'cancelled', cancelled_at = now(), cancel_reason = '出席確認回覆無法出席'
     where reg_id = r.reg_id and status = 'registered';
    if found then
      v_auto := true;
      -- 開課前 48 小時內不自動遞補：名額先空著，承辦人首頁會出現「可遞補」提醒，由承辦人決定
      if now() < coalesce(public.wcp_first_start(p_course) - interval '48 hours', 'infinity'::timestamptz) then
        v_promo := public.wcp_promote_next(r.course_id, r.job_category);
      end if;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()), 'auto_cancelled', v_auto);
end $$;
