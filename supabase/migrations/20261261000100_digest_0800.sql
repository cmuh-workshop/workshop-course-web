-- 報名異動摘要信改為台灣時間每天 08:00 寄出（承辦人 12/12 指定）
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('wcp-mail-digest', '0 0 * * *', 'select public.mail_daily_digest()');
  end if;
end $$;
