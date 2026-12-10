-- 12/10 承辦人決定不把院內 AAD 帳密存放在院外：停用 CBME 學員自動匯入
-- GitHub Actions 的排程已停用；這裡清空要同步的課程，課程頁不再顯示自動匯入狀態。
-- 名單改用課程頁「匯出給 CFD」（CBME 匯入格式）手動匯入。日後改用資訊室專用帳號時，再把課程加回 cbme_sync。
update public.app_settings set value = '[]'::jsonb, updated_at = now() where key = 'cbme_sync';
