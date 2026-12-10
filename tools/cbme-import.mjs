// CBME 學員自動匯入（GitHub Actions 每天執行；也可手動執行「只測試登入」）
// 1. 從資料庫取「已報名、還沒匯入過」的員代（cbme_pending）
// 2. 沒有新的人就結束（不登入）
// 3. 用院內 AAD 帳號登入 CBME → 課程「學員 → 匯入」上傳 CSV（只有「帳號」一欄＝員代）
// 4. 比對匯入前後的學員人數，記錄已匯入的人（cbme_done）與結果（cbme_log；失敗會寄信給承辦人）
// 隱私：日誌只寫人數與錯誤說明，不印員代、姓名；帳號密碼只從環境變數讀取，不寫進日誌。
import { chromium } from 'playwright';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MODE = process.env.MODE === 'login-test' ? 'login-test' : 'import';
const BASE = process.env.CBME_BASE || 'https://cbme.lib.cmuh.org.tw';  // CBME_BASE 只在本機測試時使用
const ACCOUNT = process.env.CBME_ACCOUNT || '';
const PASSWORD = process.env.CBME_PASSWORD || '';
const DB_URL = process.env.DB_URL || '';

const db = new pg.Client({ connectionString: DB_URL, ssl: { rejectUnauthorized: false } });
async function q(sql, args = []) { return (await db.query(sql, args)).rows; }
// 專案是公開的，GitHub Actions 日誌任何人都看得到：日誌裡把員代形式的字串遮掉，完整說明只存進資料庫（承辦總控台看得到）
function safe(t) { return String(t).replace(/「[^」]*」/g, '「…」').replace(/\b[A-Za-z]?\d{4,}\b/g, '＊＊＊'); }
async function log(ok, imported, message) {
  console.log(`${ok ? '成功' : '失敗'}：${safe(message)}`);
  await q('select public.cbme_log($1, $2, $3, $4)', [MODE, ok, imported, message]);
}

class Stop extends Error {}

async function aadLogin(page, next) {
  await page.goto(`${BASE}/oauth/login?next=${encodeURIComponent(next)}`, { waitUntil: 'domcontentloaded' });
  // 微軟登入：帳號 → 下一步 → 密碼 → 登入 →（保持登入？選否）
  const email = page.locator('input[name="loginfmt"]');
  await email.waitFor({ timeout: 30000 }).catch(() => { throw new Stop('打不開院內 AAD 登入頁'); });
  await email.fill(ACCOUNT);
  await page.locator('#idSIButton9').click();
  // 有的院所會轉到 ADFS（院內登入頁）
  const pw = page.locator('input[name="passwd"], #passwordInput');
  const userErr = page.locator('#usernameError');
  await Promise.race([pw.first().waitFor({ timeout: 30000 }), userErr.waitFor({ timeout: 30000 })]).catch(() => {});
  if (await userErr.isVisible().catch(() => false)) throw new Stop('院內 AAD 不認得這個帳號（請檢查 CBME_ACCOUNT）');
  if (!(await pw.first().isVisible().catch(() => false))) throw new Stop('院內 AAD 登入頁沒有出現密碼欄，可能需要額外驗證');
  await pw.first().fill(PASSWORD);
  if (await page.locator('#submitButton').isVisible().catch(() => false)) await page.locator('#submitButton').click();
  else await page.locator('#idSIButton9').click();
  // 等回到 CBME，或卡在微軟頁面（密碼錯、要求額外驗證、保持登入）
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1000);
    const url = page.url();
    if (url.startsWith(BASE) && !/\/index\/login|\/oauth\//.test(url)) return;
    if (await page.locator('#passwordError').isVisible().catch(() => false)) throw new Stop('院內 AAD 密碼錯誤或已過期（請到 GitHub Secrets 更新 CBME_PASSWORD）');
    if (await page.locator('#idBtn_Back').isVisible().catch(() => false)) { await page.locator('#idBtn_Back').click(); continue; }  // 保持登入？→ 否
    const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 2000);
    if (/驗證您的身分|Verify your identity|核准登入|Approve sign in|Authenticator|輸入代碼|Enter code|更多資訊|More information required/i.test(text)) {
      throw new Stop('院內 AAD 要求額外驗證（手機或驗證器），系統無法自動登入');
    }
    if (/不尋常|unusual|blocked|封鎖|無法存取|can.t get there|You cannot access/i.test(text)) {
      throw new Stop('院內 AAD 擋下這次登入（可能不允許從院外伺服器登入）');
    }
  }
  throw new Stop('院內 AAD 登入逾時，沒有回到 CBME');
}

async function memberCount(page, cbme) {
  await page.goto(`${BASE}/course/member?courseId=${cbme}`, { waitUntil: 'domcontentloaded' });
  const link = page.locator(`a[href="/course/member?courseId=${cbme}"]`).first();
  if (!(await link.count())) throw new Stop(`登入了，但看不到 CBME 課程 ${cbme} 的「學員」管理（帳號沒有這門課的管理權限？）`);
  const m = (await link.innerText()).match(/\((\d+)\)/);
  return m ? Number(m[1]) : NaN;
}

async function importCsv(page, cbme, emps) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cbme-')), `import-${cbme}.csv`);
  fs.writeFileSync(file, ['帳號'].concat(emps).join('\r\n') + '\r\n', 'utf8');
  try {
    await page.goto(`${BASE}/course/memberImport?courseId=${cbme}`, { waitUntil: 'domcontentloaded' });
    const input = page.locator('#memberImport-form input.js-file-file');
    if (!(await input.count())) throw new Stop(`找不到 CBME 課程 ${cbme} 的匯入頁`);
    await input.setInputFiles(file);
    // 檔案先上傳到 CBME，完成後隱藏欄位會帶入路徑
    await page.waitForFunction(() => {
      const h = document.querySelector('#importFile_file');
      try { return !!JSON.parse(h.value).path; } catch (e) { return false; }
    }, null, { timeout: 30000 }).catch(() => { throw new Stop('CBME 沒有收到匯入檔'); });
    const first = page.locator('#memberImport-form input[data-id="ignoreFirstLine_0"]');
    if (!(await first.isChecked())) await first.check();
    await page.locator('#memberImport-form input[name="encode"][value="utf-8"]').check();
    await page.locator('#memberImport-form button.btn-primary:has-text("確定")').first().click();
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2000);
    const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const err = text.match(/(失敗|錯誤|不存在|查無)[^。]{0,40}/);
    return err ? err[0] : '';
  } finally {
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  }
}

async function main() {
  if (!DB_URL) { console.log('失敗：沒有資料庫連線設定'); process.exit(1); }
  await db.connect();
  try {
    if (!ACCOUNT || !PASSWORD) { await log(false, 0, '還沒設定 CBME_ACCOUNT／CBME_PASSWORD（GitHub Secrets）'); process.exitCode = 1; return; }
    const todo = (await q('select public.cbme_pending() v'))[0].v || [];
    const total = todo.reduce((n, c) => n + c.emp_ids.length, 0);
    if (MODE === 'import' && !total) { await log(true, 0, '沒有新報名的人，不需匯入'); return; }

    const browser = await chromium.launch();
    const page = await (await browser.newContext({ locale: 'zh-TW', timezoneId: 'Asia/Taipei' })).newPage();
    let imported = 0;
    const notes = [];
    try {
      const firstCourse = (todo[0] && todo[0].cbme_course) || 125;
      await aadLogin(page, `/course/member?courseId=${firstCourse}`);
      if (MODE === 'login-test') {
        const n = await memberCount(page, firstCourse);
        await log(true, 0, `登入測試成功：可以管理 CBME 課程 ${firstCourse}（目前學員 ${n} 人），沒有匯入任何人`);
        return;
      }
      for (const c of todo) {
        if (!c.emp_ids.length) continue;
        const before = await memberCount(page, c.cbme_course);
        const err = await importCsv(page, c.cbme_course, c.emp_ids);
        const after = await memberCount(page, c.cbme_course);
        const added = after - before;
        if (err) {
          // CBME 回覆錯誤（例如帳號不存在）：不記錄，交給承辦人確認
          notes.push(`${c.course_id} → CBME ${c.cbme_course}：要匯入 ${c.emp_ids.length} 人，CBME 回覆「${err}」（學員數 ${before} → ${after}），請到 CBME 確認`);
          throw new Stop(notes.join('；'));
        }
        imported += (await q('select public.cbme_done($1, $2, $3) n', [c.course_id, c.cbme_course, c.emp_ids]))[0].n;
        notes.push(`${c.course_id} → CBME ${c.cbme_course}：匯入 ${c.emp_ids.length} 人（學員數 ${before} → ${after}` +
          (added < c.emp_ids.length ? `，少了 ${c.emp_ids.length - added} 人，可能原本就在課程裡` : '') + '）');
      }
      await log(true, imported, notes.join('；'));
    } catch (e) {
      const msg = e instanceof Stop ? e.message : '執行時發生錯誤：' + String(e && e.message || e).slice(0, 200);
      await log(false, imported, msg);
      process.exitCode = 1;
    } finally {
      await browser.close();
    }
  } finally {
    await db.end();
  }
}
main();
