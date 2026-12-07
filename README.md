# workshop-course-web
工作坊課程平台（新架構）：網頁放在 GitHub Pages，資料與後台放在 Supabase。

- 網站：https://cmuh-workshop.github.io/workshop-course-web/
- `web/`：網頁（學員頁、之後的總控台）
- `supabase/migrations/`：資料表結構與權限規則，每次變更一份檔案
- `.github/workflows/deploy.yml`：推送到 main 後自動套用資料庫變更並發布網站

安全原則：資料、試算表、密碼與金鑰一律不放進這個專案；資料表一律開啟權限保護（RLS）。
