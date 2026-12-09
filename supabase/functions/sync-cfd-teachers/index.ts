// 後台函式 sync-cfd-teachers：每天一次，讀師培中心「臨床教師認證系統」的唯讀 API（list=all：臨床教師、核心教師、facilitator），
// 三份各自整份取代報名資格用的名單（防呆與紀錄在資料庫 wcp_cfd_sync_all）。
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
    const u = new URL(URL_); u.searchParams.set('list', 'all');  // 一次取得三份（同一把金鑰 10 秒內只能讀一次）
    res = await fetch(u.toString(), { method: 'GET', headers: { 'x-api-key': KEY, 'Accept': 'application/json' } });
  } catch (e) {
    await log(false, null, '連不到認證系統：' + String((e as Error)?.message ?? e).slice(0, 120), trigger);
    return json({ ok: false });
  }
  if (!res.ok) { await log(false, null, ERR[res.status] ?? ('認證系統回應錯誤（' + res.status + '）'), trigger); return json({ ok: false }); }
  let data: Record<string, unknown>;
  try { data = await res.json(); } catch { await log(false, null, '認證系統回傳的不是 JSON', trigger); return json({ ok: false }); }
  if (data?.success !== true) { await log(false, null, '認證系統回傳 success 不是 true，未更新', trigger); return json({ ok: false }); }
  // 只轉交員工代號（API 本身沒有姓名；其他欄位不存）
  const pick = (v: unknown) => Array.isArray(v) ? v.map((r) => ({ emp_id: String((r as { emp_id?: string })?.emp_id ?? '').trim().toUpperCase() })) : null;
  const payload = { teachers: pick(data.teachers), core: pick(data.core), facilitators: pick(data.facilitators), counts: data.counts ?? null,
    data_as_of: String(data.data_as_of || data.valid_on || '').slice(0, 40) };
  const [{ r }] = await sql`select public.wcp_cfd_sync_all(${sql.json(payload)}, ${trigger}) as r`;
  return json(r);
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (e) {
    try { await log(false, null, '同步程式錯誤：' + String((e as Error)?.message ?? e).slice(0, 150), 'cron'); } catch { /* 連資料庫都失敗就只回錯誤 */ }
    return json({ ok: false }, 500);
  }
});
