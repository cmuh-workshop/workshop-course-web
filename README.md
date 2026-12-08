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
