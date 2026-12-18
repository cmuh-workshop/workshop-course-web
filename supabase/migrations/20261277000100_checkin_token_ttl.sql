-- 簽到 QR 權杖有效時間拉長：QR 仍每 30 秒換碼，但掃到的碼 5 分鐘內送出都有效（原本約 1 分鐘）
create or replace function public.wcp_ck_token_ok(p_session text, p_mode text, p_tok text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_tok, '') <> '' and exists (
    select 1 from generate_series(0, 9) k
    where p_tok = public.wcp_ck_token(p_session, p_mode, public.wcp_ck_win() - k)) $$;
