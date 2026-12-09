// 後台函式 sync-cfd-teachers：每天一次，讀師培中心「臨床教師認證系統」的唯讀 API（目前有效的臨床教師名單），
// 整份取代報名資格用的「臨床教師」名單。
// - 金鑰：Edge Function Secrets 的 CFD_SHARE_KEY（由管理者自己在 Supabase 畫面貼上，不在程式碼與 git）
// - 網址：CFD_SHARE_URL（沒設定就用說明文件給的網址）
// - 只接受帶「同步通行碼」（資料庫 app_secrets.cfd_sync）的呼叫：資料庫排程每天 06:00、承辦人「立即同步」
// - 不重試：失敗只記錄，等隔天排程（API 規定 10 秒內只能讀一次，名單約每週更新）
// - 只取員工代號；API 本身沒有姓名，也不另外補
import postgres from 'npm:postgres@3.4.5';

const KEY = Deno.env.get('CFD_SHARE_KEY') ?? '';
const URL_ = Deno.env.get('CFD_SHARE_URL') || 'https://frhkxnagolfpttrllbfk.supabase.co/functions/v1/share';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { max: 1, idle_timeout: 10, prepare: false });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

async function log(ok: boolean, rows: number | null, err: string, trigger: string, asOf = '') {
  await sql`select public.wcp_cfd_log(${ok}, ${rows}, ${err}, ${trigger}, ${asOf})`;
}

const ERR: Record<number, string> = {
  401: '沒帶金鑰（401）：請確認 Supabase Secrets 有設定 CFD_SHARE_KEY',
  403: '金鑰無效、已停用或已到期（403）：請聯絡師培中心',
  405: '呼叫方式錯誤（405）',
  429: '讀太頻繁（429）：同一把金鑰 10 秒內只能讀一次，請檢查排程是否重複',
  500: '認證系統暫時錯誤（500）：隔天排程會再試',
};

async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const token = req.headers.get('x-wcp-sync') ?? '';
  const [{ ok: allowed }] = await sql`select public.wcp_cfd_token_ok(${token}) as ok`;
  if (!allowed) return json({ ok: false }, 403);  // 不是資料庫排程或承辦人觸發的，不做任何事
  let trigger = 'cron';
  try { const b = await req.json(); if (b && b.trigger === 'manual') trigger = 'manual'; } catch { /* 沒帶內容就當排程 */ }

  if (!KEY) { await log(false, null, '尚未設定金鑰：請到 Supabase → Edge Functions → Secrets 新增 CFD_SHARE_KEY', trigger); return json({ ok: false }); }
  let res: Response;
  try {
    res = await fetch(URL_, { method: 'GET', headers: { 'x-api-key': KEY, 'Accept': 'application/json' } });
  } catch (e) {
    await log(false, null, '連不到認證系統：' + String((e as Error)?.message ?? e).slice(0, 120), trigger);
    return json({ ok: false });
  }
  if (!res.ok) { await log(false, null, ERR[res.status] ?? ('認證系統回應錯誤（' + res.status + '）'), trigger); return json({ ok: false }); }
  let data: { success?: boolean; rows?: { emp_id?: string }[]; count?: number; data_as_of?: string; valid_on?: string };
  try { data = await res.json(); } catch { await log(false, null, '認證系統回傳的不是 JSON', trigger); return json({ ok: false }); }
  if (data?.success !== true || !Array.isArray(data.rows)) { await log(false, null, '認證系統回傳 success 不是 true，未更新', trigger); return json({ ok: false }); }
  const emps = data.rows.map((r) => String(r?.emp_id ?? '').trim().toUpperCase()).filter((x) => /^[A-Z0-9]{2,20}$/.test(x));
  const asOf = String(data.data_as_of || data.valid_on || '').slice(0, 40);
  if (emps.length < 100) { await log(false, emps.length, '名單只有 ' + emps.length + ' 筆，少於 100 筆，未更新', trigger, asOf); return json({ ok: false }); }
  const [{ r }] = await sql`select public.wcp_cfd_replace(${sql.json(emps)}, ${trigger}, ${asOf}) as r`;
  return json({ ok: true, rows: (r as { rows?: number })?.rows ?? emps.length });
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (e) {
    try { await log(false, null, '同步程式錯誤：' + String((e as Error)?.message ?? e).slice(0, 150), 'cron'); } catch { /* 連資料庫都失敗就只回錯誤 */ }
    return json({ ok: false }, 500);
  }
});
