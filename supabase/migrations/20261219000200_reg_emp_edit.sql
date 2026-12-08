-- 修改報名時可更正員工代號（同一門課不能和另一筆有效報名重複）
create or replace function public.admin_lg_reg_update(p_reg text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.registrations%rowtype; v_errs text[] := '{}';
begin
  perform public.admin_require();
  select * into r from public.registrations where reg_id = p_reg for update;
  if not found then raise exception '找不到這筆報名'; end if;
  if p ? 'name' and trim(coalesce(p ->> 'name', '')) = '' then v_errs := v_errs || '請填姓名'::text; end if;
  if coalesce(trim(p ->> 'email'), '') <> '' and trim(p ->> 'email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '請填正確的院內信箱'::text; end if;
  if coalesce(trim(p ->> 'alt_email'), '') <> '' and trim(p ->> 'alt_email') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then v_errs := v_errs || '個人信箱格式不正確'::text; end if;
  if coalesce(trim(p ->> 'group_no'), '') !~ '^\d*$' then v_errs := v_errs || '組別請填數字'::text; end if;
  if jsonb_typeof(p -> 'session_ids') = 'array' and (jsonb_array_length(p -> 'session_ids') = 0 or exists (
       select 1 from jsonb_array_elements_text(p -> 'session_ids') x(id)
        where not exists (select 1 from public.sessions s where s.session_id = x.id and s.course_id = r.course_id))) then
    v_errs := v_errs || '報名單元不正確'::text;
  end if;
  if p ? 'emp_id' and public.wcp_norm_emp(p ->> 'emp_id') = '' then v_errs := v_errs || '請填員工代號'::text; end if;
  if p ? 'emp_id' and public.wcp_norm_emp(p ->> 'emp_id') <> r.emp_id and exists (
       select 1 from public.registrations x where x.course_id = r.course_id and x.emp_id = public.wcp_norm_emp(p ->> 'emp_id') and x.status <> 'cancelled' and x.reg_id <> p_reg) then
    v_errs := v_errs || '這個員工代號在本課程已有另一筆報名'::text;
  end if;
  if cardinality(v_errs) > 0 then raise exception '資料有誤：%', array_to_string(v_errs, '；'); end if;
  update public.registrations set
    emp_id = case when p ? 'emp_id' then public.wcp_norm_emp(p ->> 'emp_id') else emp_id end,
    name = case when p ? 'name' then trim(p ->> 'name') else name end,
    unit = case when p ? 'unit' then trim(coalesce(p ->> 'unit', '')) else unit end,
    job_category = case when p ? 'job_category' then coalesce(p ->> 'job_category', '') else job_category end,
    email = case when p ? 'email' then lower(trim(coalesce(p ->> 'email', ''))) else email end,
    alt_email = case when p ? 'alt_email' then lower(trim(coalesce(p ->> 'alt_email', ''))) else alt_email end,
    group_no = case when p ? 'group_no' then nullif(trim(coalesce(p ->> 'group_no', '')), '')::integer else group_no end
  where reg_id = p_reg;
  if jsonb_typeof(p -> 'session_ids') = 'array' then
    delete from public.registration_sessions where reg_id = p_reg;
    insert into public.registration_sessions (reg_id, session_id) select p_reg, x from jsonb_array_elements_text(p -> 'session_ids') x;
  end if;
  return jsonb_build_object('reg_id', p_reg);
end $$;
