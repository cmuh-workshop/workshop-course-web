-- CBME 一鍵匯入書籤（12/10）：不存任何院內帳密
-- 承辦人在自己已登入的 CBME 頁面按書籤 → 書籤用一組「只能讀新報名員代、標記已匯入」的小權限金鑰向本系統取名單 → 用 CBME 頁面原本的匯入功能匯入。
-- 金鑰只存雜湊；在總控台重新產生後舊書籤立即失效。
insert into public.app_settings (key, value) values ('cbme_sync', '[{"course_id": "C2026-005", "cbme_course": 125}]'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();

create function public.wcp_cbme_bm_ok(p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_token) >= 32 and exists (
    select 1 from public.app_settings where key = 'cbme_bm_token_hash'
       and value #>> '{}' = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')), false) $$;

-- 總控台：產生（或重新產生）書籤金鑰，只回傳這一次
create function public.admin_cbme_bm_token() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  perform public.admin_require();
  insert into public.app_settings (key, value, updated_at) values ('cbme_bm_token_hash', to_jsonb(encode(sha256(convert_to(v, 'UTF8')), 'hex')), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_log (actor, action, table_name, record_id, before, after)
  values (coalesce(auth.jwt() ->> 'email', ''), 'cbme.bookmarklet_token', 'app_settings', 'cbme_bm_token_hash', null, null);
  return jsonb_build_object('token', v);
end $$;

-- 書籤：取新報名（只有員代）
create function public.cbme_bm_pending(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.wcp_cbme_bm_ok(p_token) then return jsonb_build_object('ok', false, 'message', '書籤已失效，請到承辦總控台重新設定一鍵匯入書籤'); end if;
  return jsonb_build_object('ok', true, 'courses', public.cbme_pending());
end $$;

-- 書籤：匯入成功後標記
create function public.cbme_bm_done(p_token text, p_course text, p_cbme integer, p_emps jsonb, p_before integer, p_after integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not public.wcp_cbme_bm_ok(p_token) then return jsonb_build_object('ok', false, 'message', '書籤已失效'); end if;
  -- 只接受目前確實待匯入的人
  select public.cbme_done(p_course, p_cbme, array(
    select e from jsonb_array_elements_text(case when jsonb_typeof(p_emps) = 'array' then p_emps else '[]'::jsonb end) e where exists (select 1 from public.registrations g where g.course_id = p_course and g.emp_id = e and g.status = 'registered'))) into v_n;
  perform public.cbme_log('bookmarklet', true, v_n, format('%s → CBME %s：一鍵匯入 %s 人（學員數 %s → %s）', p_course, p_cbme, v_n, p_before, p_after));
  return jsonb_build_object('ok', true, 'marked', v_n);
end $$;

revoke all on function public.wcp_cbme_bm_ok(text) from public, anon, authenticated;
revoke all on function public.admin_cbme_bm_token() from public, anon;
grant execute on function public.admin_cbme_bm_token() to authenticated;
grant execute on function public.cbme_bm_pending(text), public.cbme_bm_done(text, text, integer, jsonb, integer, integer) to anon, authenticated;

-- 失敗通知只給每天排程用；書籤的結果直接顯示在 CBME 頁面上
create or replace function public.admin_nc_course(p_course text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_require();
  return (select jsonb_build_object(
    'label', public.wcp_nc_label(c.course_id),
    'base', (select count(*) from public.wcp_nc_base(c.course_id, '{}')),
    'invited', (select count(distinct q.emp_id) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status = 'sent'),
    'invite_waiting', (select count(*) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id and q.status in ('queued', 'sending', 'held')),
    'last_invite', (select max(q.sent_at) from public.mail_queue q where q.kind = 'invite' and q.course_id = c.course_id),
    'registered', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'),
    'capacity', c.capacity, 'status', c.status, 'course_type', c.course_type,
    'cfd_total', (select count(*) from public.cfd_exports x where x.course_id = c.course_id),
    'cfd_new', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'
                  and not exists (select 1 from public.cfd_exports x where x.course_id = c.course_id and x.emp_id = g.emp_id)),
    'cfd_last', (select max(x.exported_at) from public.cfd_exports x where x.course_id = c.course_id),
    'cbme_course', (select (x ->> 'cbme_course')::integer from jsonb_array_elements(coalesce((select value from public.app_settings where key = 'cbme_sync'), '[]'::jsonb)) x
                     where x ->> 'course_id' = c.course_id limit 1),
    'cbme_imported', (select count(*) from public.cbme_imports i where i.course_id = c.course_id),
    'cbme_pending', (select count(*) from public.registrations g where g.course_id = c.course_id and g.status = 'registered'
                       and not exists (select 1 from public.cbme_imports i where i.course_id = c.course_id and i.emp_id = g.emp_id)),
    'cbme_bm_set', exists (select 1 from public.app_settings where key = 'cbme_bm_token_hash'),
    'cbme_status', (select value from public.app_settings where key = 'cbme_sync_status'))
  from public.courses c where c.course_id = p_course);
end $$;
