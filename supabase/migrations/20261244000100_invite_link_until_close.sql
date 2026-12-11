-- 開課通知的「立即報名」一次性連結：有效到報名截止（12/10 承辦人決定；原本最長 14 天）
-- 至少 3 天；沒有截止時間的課程最長 31 天。仍然只能用一次。
create or replace function public.wcp_login_link_emp(p_hash text, p_emp text, p_course text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.login_links (token_hash, emp_id, name, email, reg_id, expires_at)
  select p_hash, s.emp_id, s.name, s.email, null,
         greatest(now() + interval '3 days', coalesce(c.reg_close_at, now() + interval '31 days'))
    from public.staff s, public.courses c
   where s.emp_id = p_emp and c.course_id = p_course;
end $$;
revoke all on function public.wcp_login_link_emp(text, text, text) from public, anon, authenticated;
