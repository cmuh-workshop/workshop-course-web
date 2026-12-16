-- 講師課前確認：題目可設「前題選到某些選項時本題不用填」（skip_if），並套用到 C2026-002 的隨行助教題
create or replace function public.wcp_prep_clean(p_qs jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare errs text[] := '{}'; out jsonb := '[]'::jsonb; q jsonb; i int := 0; v_id text; used text[] := '{}'; seen text[] := '{}'; seq int := 1;
  x jsonb; opts jsonb; o text; n text;
begin
  if jsonb_typeof(p_qs) <> 'array' then raise exception '題目格式不正確：題目格式不正確'; end if;
  if jsonb_array_length(p_qs) = 0 then errs := errs || '至少需要 1 題'::text; end if;
  if jsonb_array_length(p_qs) > 80 then errs := errs || '最多 80 題'::text; end if;
  select coalesce(array_agg(e ->> 'id'), '{}') into used from jsonb_array_elements(p_qs) e where coalesce(e ->> 'id', '') ~ '^[A-Za-z0-9_]{1,30}$';
  for q in select * from jsonb_array_elements(p_qs) loop
    i := i + 1; n := '第 ' || i || ' 題'; v_id := coalesce(q ->> 'id', '');
    if v_id !~ '^[A-Za-z0-9_]{1,30}$' or v_id = any(seen) then
      while ('n' || seq) = any(used) loop seq := seq + 1; end loop;
      v_id := 'n' || seq; used := used || v_id;
    end if;
    seen := seen || v_id;
    x := jsonb_build_object('id', v_id, 'section', left(trim(coalesce(q ->> 'section', '')), 60), 'type', coalesce(q ->> 'type', ''),
      'text', left(trim(coalesce(q ->> 'text', '')), 300), 'req', coalesce(q -> 'req' = 'true'::jsonb, false));
    if trim(coalesce(q ->> 'help', '')) <> '' then x := x || jsonb_build_object('help', left(trim(q ->> 'help'), 300)); end if;
    if jsonb_typeof(q -> 'skip_if') = 'object' and coalesce(q -> 'skip_if' ->> 'q', '') ~ '^[A-Za-z0-9_]{1,30}$' and jsonb_typeof(q -> 'skip_if' -> 'in') = 'array' then
      x := x || jsonb_build_object('skip_if', jsonb_build_object('q', q -> 'skip_if' ->> 'q', 'in',
        (select coalesce(jsonb_agg(left(e, 200)), '[]'::jsonb) from jsonb_array_elements_text(q -> 'skip_if' -> 'in') e)));
    end if;
    if x ->> 'text' = '' then errs := errs || (n || '缺少題目'); end if;
    if not (x ->> 'type' = any(array['single', 'multi', 'text', 'scale'])) then errs := errs || (n || '題型不正確'); end if;
    if x ->> 'type' in ('single', 'multi') then
      opts := '[]'::jsonb;
      for o in select left(trim(e), 200) from jsonb_array_elements_text(case when jsonb_typeof(q -> 'opts') = 'array' then q -> 'opts' else '[]'::jsonb end) e loop
        if o <> '' and not opts ? o then opts := opts || to_jsonb(o); end if;
      end loop;
      x := x || jsonb_build_object('opts', opts);
      if q -> 'other' = 'true'::jsonb then x := x || '{"other": true}'::jsonb; end if;
      if jsonb_array_length(opts) < (case when x ? 'other' then 1 else 2 end) then errs := errs || (n || '至少需要 2 個選項（或 1 個選項加「其他」）'); end if;
    end if;
    out := out || jsonb_build_array(x);
  end loop;
  if cardinality(errs) > 0 then raise exception '%', '請檢查以下題目：' || array_to_string(errs, '；'); end if;
  return out;
end $$;

revoke all on function public.wcp_prep_clean(jsonb) from public, anon, authenticated;

-- C2026-002：隨行助教人數加「0 位」；選 0 位時「助教的餐點需求」不用填（課程題目與講師專屬題目都套用）
create function pg_temp.fix_assist(qs jsonb) returns jsonb language sql immutable as $f$
  select coalesce(jsonb_agg(case
      when q ->> 'id' = 'q20_1' and jsonb_typeof(q -> 'opts') = 'array' then q || jsonb_build_object('opts',
        '["0 位"]'::jsonb || coalesce((select jsonb_agg(o) from jsonb_array_elements_text(q -> 'opts') o where o not in ('0 位', '0位')), '[]'::jsonb))
      when q ->> 'id' = 'q21_1' then q || '{"skip_if": {"q": "q20_1", "in": ["0 位", "0位"]}}'::jsonb
      else q end order by n), qs)
  from jsonb_array_elements(qs) with ordinality t(q, n) $f$;

update public.courses c set
  prep_questions = case when jsonb_typeof(c.prep_questions) = 'array' then pg_temp.fix_assist(c.prep_questions) else c.prep_questions end,
  prep_questions_by = case when jsonb_typeof(c.prep_questions_by) = 'object' then
      (select coalesce(jsonb_object_agg(k, case when jsonb_typeof(v) = 'array' then pg_temp.fix_assist(v) else v end), '{}'::jsonb) from jsonb_each(c.prep_questions_by) e(k, v))
    else c.prep_questions_by end
where c.course_id = 'C2026-002';
