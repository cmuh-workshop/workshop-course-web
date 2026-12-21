-- 第 0 步：出席確認回覆「無法出席」也要遵守自行取消期限（工作坊型過期限後改送申請取消）
create or replace function public.pre_submit(p_course text, p_emp text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; v jsonb; v_att boolean := coalesce((p ->> 'will_attend')::boolean, true);
  v_auto boolean := false; v_promo text; v_req boolean := false; v_rq jsonb;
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
    -- 工作坊型課程過了自行取消期限：不直接取消，改代學員送出「申請取消」，由承辦人處理（與學習專區規則一致）
    if public.wcp_cancel_mode(c.audience_rule) = 'workshop' and now() >= coalesce(public.wcp_cancel_deadline(p_course), 'infinity'::timestamptz) then
      v_rq := public.wcp_cancel_req_send(r.emp_id, r.reg_id, '出席確認回覆無法出席', '');
      v_req := coalesce((v_rq ->> 'ok')::boolean, false) or v_rq ->> 'code' = 'ALREADY';
      return jsonb_build_object('ok', true, 'submitted_at', public.wcp_tp(now()), 'auto_cancelled', false, 'cancel_requested', v_req);
    end if;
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

create or replace function public.pre_form(p_course text, p_emp text, p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.registrations%rowtype; c public.courses%rowtype; p public.pre_confirms%rowtype; g jsonb;
begin
  if trim(coalesce(p_emp, '')) = '' or trim(coalesce(p_name, '')) = '' then return jsonb_build_object('ok', false, 'code', 'VALIDATION', 'message', '請填員工代號與姓名'); end if;
  select * into c from public.courses where course_id = p_course and status <> 'draft';
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'message', '找不到課程'); end if;
  r := public.wcp_pre_reg(p_course, p_emp, p_name);
  if r.reg_id is null then return jsonb_build_object('ok', false, 'code', 'NOT_REGISTERED', 'message', '只有已報名（正取）的學員可以填寫'); end if;
  select * into p from public.pre_confirms where reg_id = r.reg_id;
  g := public.wcp_pre_cfg(c);
  return jsonb_build_object('ok', true, 'course_title', c.title, 'preconfirm_on', coalesce(c.preconfirm_on, false),
    -- 12/14 起回覆無法出席一律直接取消；工作坊型過了自行取消期限則改為申請取消
    'auto_wl', not (public.wcp_cancel_mode(c.audience_rule) = 'workshop' and now() >= coalesce(public.wcp_cancel_deadline(p_course), 'infinity'::timestamptz)),
    'cancel_req', public.wcp_cancel_mode(c.audience_rule) = 'workshop' and now() >= coalesce(public.wcp_cancel_deadline(p_course), 'infinity'::timestamptz), 'due_txt', case when (g ->> 'due_past')::boolean and (g ->> 'remind')::boolean then g ->> 'due2_txt' else g ->> 'due_txt' end,
    'questions', case when jsonb_typeof(c.presurvey_questions) = 'array' then c.presurvey_questions else '[]'::jsonb end,
    'will_attend', case when p.reg_id is null then null else to_jsonb(p.will_attend) end, 'answers', coalesce(p.answers, '{}'::jsonb),
    'submitted_at', coalesce(public.wcp_tp(p.submitted_at), ''),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('title', coalesce(s.title, ''), 'date', coalesce(s.date::text, ''),
        'start_time', coalesce(to_char(s.start_time, 'HH24:MI'), ''), 'end_time', coalesce(to_char(s.end_time, 'HH24:MI'), ''),
        'venue', coalesce(nullif(s.venue, ''), c.venue, '')) order by s.seq) from public.sessions s where s.course_id = c.course_id), '[]'::jsonb));
end $$;
