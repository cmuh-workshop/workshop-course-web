-- 修正：全院名冊上傳時，網頁呼叫不允許沒有條件的 DELETE（DELETE requires a WHERE clause）
create or replace function public.admin_lg_staff_import(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  perform public.admin_require();
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 100 then raise exception '名冊筆數太少，請確認是否選錯檔案'; end if;
  delete from public.staff where emp_id is not null;  -- 網頁呼叫時不允許沒有條件的 DELETE
  insert into public.staff (emp_id, name, email, unit, title, job)
  select distinct on (public.wcp_norm_emp(x ->> 'emp_id')) public.wcp_norm_emp(x ->> 'emp_id'), trim(x ->> 'name'),
         lower(trim(coalesce(x ->> 'email', ''))), trim(coalesce(x ->> 'unit', '')), trim(coalesce(x ->> 'title', '')), trim(coalesce(x ->> 'job', ''))
    from jsonb_array_elements(p_rows) x
   where public.wcp_norm_emp(x ->> 'emp_id') <> '' and trim(coalesce(x ->> 'name', '')) <> '';
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor, action, table_name, record_id, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'staff.import', 'staff', 'upload', jsonb_build_object('count', v_n));
  return jsonb_build_object('count', v_n, 'total', v_n);
end $$;
