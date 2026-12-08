# workshop-course-web
工作坊課程平台（新架構）：網頁放在 GitHub Pages，資料與後台放在 Supabase。

- 網站：https://cmuh-workshop.github.io/workshop-course-web/
- `web/`：網頁（學員頁、之後的總控台）
- `supabase/migrations/`：資料表結構與權限規則，每次變更一份檔案
- `.github/workflows/deploy.yml`：推送到 main 後自動套用資料庫變更並發布網站

安全原則：資料、試算表、密碼與金鑰一律不放進這個專案；資料表一律開啟權限保護（RLS）。

## 舊系統版面（2026-12-08 起）
學員端畫面沿用舊系統（Apps Script 第 70 版）的版面：`legacy/html/` 是原樣複製的舊頁面，`node tools/build-legacy.mjs` 產生 `web/index.html`、`web/register.html`、`web/my.html`。
- `web/legacy-api.js`：把舊頁面的 `google.script.run.pub_xxx` 轉給新平台，資料整理成舊格式
- `web/extras-*.js`：放進舊版面的新功能（即時名額、找課、行事曆與分享、講師簡介、進度、通知信一鍵登入）
- 改了 legacy/html 或 legacy/catalog.json 後要重新執行 build-legacy.mjs 再提交

承辦總控台（第二階段，2026-12-08）也改回舊版面：`web/admin.html` 由 `legacy/html/admin.html` 產生。
- `web/legacy-admin-api.js`：舊總控台的 `api_xxx` 轉給資料庫的 `admin_lg_` 函式（`supabase/migrations/20261214000100_admin_legacy.sql`：講師名單、待辦、名單操作）；登入用新平台承辦人帳號
- `web/extras-admin.js`：近 30 天報名與需要注意、寄公告信與變更紀錄、目前報名人數與即時更新、新版名單（通知信狀態）、院內信箱與上課提醒設定
- 簽到（2026-12-08）：`web/checkin.html`（學員掃碼）、`web/qr.html`（投影 QR，30 秒換一次）、`web/live.html`（當日看板），資料庫 `20261215000100_attendance.sql`；在場達表定 80% 才算出席
- 課後問卷（2026-12-08）：`web/survey.html`（學員填寫，需有簽到）、總控台「學員問卷」分頁（回收率、各題統計、自我效能、意見、催填、題目編輯、匯出），資料庫 `20261216000100_survey.sql`；單元結束當天 18:00 自動寄問卷、截止前 2 天寄提醒（排程 wcp-mail-surveys 每小時）
- 講師頁、匯出、互動白板、AI 意見整理尚未轉換
- 先前的新版總控台保留為 `web/admin-new.html`（建立帳號、忘記密碼也在這一頁）
