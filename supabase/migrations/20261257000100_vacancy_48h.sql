/* 簡化版遞補規則（12/12 決定）
   - 開課前 48 小時以外：照舊自動遞補，轉正信附「我會出席／無法出席」按鈕（開啟出席確認的課程）
   - 開課前 48 小時內：學員回無法出席只取消、不自動遞補；承辦人首頁提醒「有空位可遞補」，按下才遞補
   - 出席確認「無法出席自動取消」預設改為開啟 */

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
    'auto_wl', coalesce((g ->> 'auto_wl')::boolean, true),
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
  if not v_att and coalesce(c.preconfirm_on, false) and coalesce((c.pre_cfg ->> 'auto_wl')::boolean, true)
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

-- 還沒開課、有空位又有候補的課（依名額池計算），給承辦人首頁提醒
create or replace function public.wcp_vacancy(c public.courses) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_on boolean := public.wcp_quota_on(c.audience_rule); v_names text[] := '{}'; v_free int := 0; k text; v_cap int; v_n int;
begin
  if v_on then
    foreach k in array array['doctor', 'medical'] loop
      v_cap := (c.audience_rule -> 'quota' ->> k)::int;
      v_n := greatest(coalesce(v_cap, 0) - public.wcp_pool_taken(c.course_id, k), 0);
      if v_n > 0 then
        v_names := v_names || array(select r.name from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted'
                                     and public.wcp_pool(r.job_category) = k order by r.waitlist_no, r.created_at limit v_n);
      end if;
    end loop;
  else
    v_n := greatest(coalesce(c.capacity, 0) - (select count(*)::int from public.registrations r where r.course_id = c.course_id and r.status in ('registered', 'pending')), 0);
    if c.capacity is not null and v_n > 0 then
      v_names := array(select r.name from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted' order by r.waitlist_no, r.created_at limit v_n);
    end if;
  end if;
  return jsonb_build_object('names', to_jsonb(v_names), 'n', coalesce(array_length(v_names, 1), 0));
end $$;
revoke all on function public.wcp_vacancy(public.courses) from public, anon, authenticated;

create or replace function public.admin_vacancies() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return coalesce((select jsonb_agg(x order by x ->> 'first_at') from (
    select jsonb_build_object('course_id', c.course_id, 'title', c.title, 'first_txt', public.wcp_md_dow(f.t), 'first_at', f.t,
             'hours_left', round(extract(epoch from (f.t - now())) / 3600), 'within48', now() >= f.t - interval '48 hours',
             'names', v -> 'names', 'n', (v ->> 'n')::int) x
      from public.courses c
      cross join lateral (select public.wcp_first_start(c.course_id) t) f
      cross join lateral (select public.wcp_vacancy(c) v) w
     where c.status not in ('draft', 'cancelled') and f.t is not null and now() < f.t
       and exists (select 1 from public.registrations r where r.course_id = c.course_id and r.status = 'waitlisted')
       and (v ->> 'n')::int > 0) q), '[]'::jsonb);
end $$;

create or replace function public.admin_fill_vacancy(p_course text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.courses%rowtype; v_on boolean; k text; v_id text; v_n int := 0; v_first timestamptz;
begin
  perform public.admin_require();
  select * into c from public.courses where course_id = p_course for update;
  if not found then raise exception '找不到課程'; end if;
  v_first := public.wcp_first_start(p_course);
  if v_first is not null and now() >= v_first then raise exception '課程已經開始，不再遞補'; end if;
  v_on := public.wcp_quota_on(c.audience_rule);
  if v_on then
    foreach k in array array['doctor', 'medical'] loop
      loop
        select reg_id into v_id from public.registrations where course_id = p_course and status = 'waitlisted' and public.wcp_pool(job_category) = k order by waitlist_no, created_at limit 1;
        exit when v_id is null;
        v_id := public.wcp_promote_next(p_course, (select job_category from public.registrations where reg_id = v_id));
        exit when v_id is null;
        v_n := v_n + 1;
      end loop;
    end loop;
  else
    while c.capacity is not null
      and (select count(*) from public.registrations where course_id = p_course and status in ('registered', 'pending')) < c.capacity loop
      v_id := public.wcp_promote_next(p_course, null);
      exit when v_id is null;
      v_n := v_n + 1;
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'promoted', v_n);
end $$;

revoke all on function public.admin_vacancies(), public.admin_fill_vacancy(text) from public, anon;
grant execute on function public.admin_vacancies(), public.admin_fill_vacancy(text) to authenticated;
