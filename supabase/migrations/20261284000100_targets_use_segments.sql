-- 人群統一：寄信對象改用 wcp_seg_regs（12/21 正式站比對 5 門課 7 種人群，新舊人數完全一致）
create or replace function public.wcp_mail_targets(p jsonb)
returns table (k text, emp_id text, name text, unit text, email text, reg_id text, reg_status text, skip text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_course text := coalesce(p ->> 'course_id', '');
  v_kind   text := coalesce(p ->> 'kind', '');
  v_group  text := coalesce(p ->> 'group', '');
  v_segs   text[];
  v_regs   text[];
  v_lists  text[];
  v_emps   text[];
  v_started boolean;
begin
  select coalesce(array_agg(x), '{}') into v_segs from jsonb_array_elements_text(case when jsonb_typeof(p -> 'segs') = 'array' then p -> 'segs' else '[]' end) x;
  select coalesce(array_agg(x), '{}') into v_regs from jsonb_array_elements_text(case when jsonb_typeof(p -> 'regs') = 'array' then p -> 'regs' else '[]' end) x;
  select coalesce(array_agg(x), '{}') into v_lists from jsonb_array_elements_text(case when jsonb_typeof(p -> 'lists') = 'array' then p -> 'lists' else '[]' end) x;
  select coalesce(array_agg(public.wcp_norm_emp(x)), '{}') into v_emps from jsonb_array_elements_text(case when jsonb_typeof(p -> 'emps') = 'array' then p -> 'emps' else '[]' end) x;
  v_started := now() >= coalesce(public.wcp_first_start(v_course), 'infinity'::timestamptz);

  if v_group = 'unreg' then
    -- 還沒報名：上課族群＋勾選的名單（重複的人只算一次）；已報名、不符資格、沒有信箱的人在 wcp_nc_recipients 已排除
    return query
      select distinct on (t.emp_id) t.emp_id, t.emp_id, t.name, coalesce(s.unit, ''), lower(t.email), null::text, ''::text, null::text
        from (select * from public.wcp_nc_recipients(v_course, 'todo', '{}') where coalesce((p ->> 'todo')::boolean, false)
              union all
              select * from public.wcp_nc_recipients(v_course, 'group', v_lists) where cardinality(v_lists) > 0) t
        left join public.staff s on s.emp_id = t.emp_id
       order by t.emp_id;
    return;
  end if;

  if v_group = 'reg' then
    return query
      select g.reg_id, g.emp_id, g.name, coalesce(g.unit, ''), lower(coalesce(g.email, '')), g.reg_id, g.status,
             case when coalesce(g.email, '') = '' then '沒有信箱'
                  when v_kind in ('reg_confirm', 'preconfirm') and g.status <> 'registered' then case g.status when 'waitlisted' then '候補不寄這封信' else '待審核不寄這封信' end
                  when v_kind = 'reg_ok' and g.status not in ('registered', 'waitlisted') then '待審核不寄這封信'
                  when v_kind = 'preconfirm' and exists (select 1 from public.pre_confirms x where x.reg_id = g.reg_id and x.submitted_at is not null) then '已回覆出席確認'
                  when v_kind = 'preconfirm' and v_started then '課程已開始'
                  when v_kind in ('reminder', 'survey_nag') and g.status <> 'registered' then '候補／待審核不寄這封信'
                  when v_kind = 'reminder' and public.wcp_next_session(g.reg_id) is null then '沒有即將上課的單元'
                  when v_kind = 'survey_nag' and public.wcp_nag_sessions(g.reg_id) = 0 then '沒有需要填的問卷（沒簽到或已填）'
             end
        from public.registrations g
       where g.course_id = v_course and g.status <> 'cancelled'
         and ( exists (select 1 from unnest(v_segs) sg where g.reg_id in (select x.reg_id from public.wcp_seg_regs(v_course, sg) x))  -- 人群一律由 wcp_seg_regs 定義
            or (g.reg_id = any (v_regs)) )
       order by g.created_at;
    return;
  end if;

  if v_group = 'people' then
    return query
      with e as (select x.emp, min(x.ord) ord from unnest(v_emps) with ordinality x(emp, ord) group by x.emp),
      t as (
        select e.ord, coalesce(s.emp_id, e.emp) emp, coalesce(s.name, '') nm, coalesce(s.unit, '') un, lower(coalesce(s.email, '')) em,
               (s.emp_id is not null and s.active) found, g.reg_id rid, g.status st
          from e left join public.staff s on s.emp_id = e.emp
          left join lateral (select r.reg_id, r.status from public.registrations r where r.course_id = v_course and r.emp_id = e.emp and r.status <> 'cancelled' limit 1) g on true)
      select coalesce(t.rid, t.emp), t.emp, t.nm, t.un, t.em, t.rid, coalesce(t.st, ''),
             case when not t.found then '名冊查不到'
                  when t.em = '' then '沒有信箱'
                  when v_kind = 'invite' and t.rid is not null then '已報名這門課'
                  when v_kind in ('reg_confirm', 'preconfirm') and coalesce(t.st, '') <> 'registered' then '不是這門課的正取'
                  when v_kind = 'reg_ok' and coalesce(t.st, '') not in ('registered', 'waitlisted') then '沒有報名這門課'
                  when v_kind = 'preconfirm' and exists (select 1 from public.pre_confirms x where x.reg_id = t.rid and x.submitted_at is not null) then '已回覆出席確認'
                  when v_kind in ('reminder', 'survey_nag') and coalesce(t.st, '') <> 'registered' then '不是這門課的正取'
                  when v_kind = 'reminder' and public.wcp_next_session(t.rid) is null then '沒有即將上課的單元'
                  when v_kind = 'survey_nag' and public.wcp_nag_sessions(t.rid) = 0 then '沒有需要填的問卷（沒簽到或已填）'
             end
        from t order by t.ord;
    -- 手動輸入：名冊查不到的人（例：外院講師），只用在這次寄信
    return query
      select 'm:' || lower(trim(m ->> 'email')), '', left(trim(coalesce(m ->> 'name', '')), 40), '外部', lower(trim(m ->> 'email')), null::text, '',
             case when lower(trim(m ->> 'email')) !~ '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then '信箱格式不對'
                  when trim(coalesce(m ->> 'name', '')) = '' then '沒有填姓名'
                  when v_kind <> 'notice' then '手動輸入的人只能寄自訂通知' end
        from jsonb_array_elements(case when jsonb_typeof(p -> 'manual') = 'array' then p -> 'manual' else '[]' end) m;
    return;
  end if;
end $$;
