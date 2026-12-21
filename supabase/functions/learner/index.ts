// 後台函式 learner：學員的驗證碼、登入（含通知信一鍵登入）、報名、我的報名、取消。
// 規則都在資料庫的 wcp_ 函式裡；這裡只負責：驗證碼圖片、學員憑證（HMAC，30 天）、轉送請求。
// 需要的密鑰（Supabase Edge Function secrets）：LEARNER_TOKEN_SECRET；SUPABASE_DB_URL 由平台自動提供。
import postgres from 'npm:postgres@3.4.5';
import { captchaImage, issueToken, verifyToken } from './auth.ts';

const ALLOWED = ['https://cmuh-workshop.github.io'];
const SECRET = Deno.env.get('LEARNER_TOKEN_SECRET') ?? '';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { max: 3, idle_timeout: 20, prepare: false });

function cors(origin: string | null): Record<string, string> {
  const ok = origin && ALLOWED.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin! : ALLOWED[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
    'Vary': 'Origin',
  };
}
function reply(origin: string | null, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'Content-Type': 'application/json; charset=utf-8' } });
}
const fail = (code: string, message: string) => ({ ok: false, code, message });
const str = (v: unknown, max = 200) => String(v ?? '').trim().slice(0, max);

async function call(fn: string, args: unknown[]): Promise<Record<string, unknown>> {
  // 函式名稱只來自程式內的固定清單；參數一律以參數化查詢傳入
  const ph = args.map((_, i) => '$' + (i + 1)).join(', ');
  const rows = await sql.unsafe(`select public.${fn}(${ph}) as r`, args as never[]);
  return rows[0].r;
}

async function handle(body: Record<string, unknown>) {
  const action = str(body.action, 20);
  if (action === 'captcha') {
    const { code, svg } = captchaImage();
    const id = (await sql`select public.wcp_captcha_new(${code}) as id`)[0].id;
    return { ok: true, id, svg };
  }
  if (action === 'login') {
    if (!str(body.cap_answer)) return fail('VALIDATION', '請輸入驗證碼');
    const capOk = /^[0-9a-f-]{36}$/i.test(str(body.cap_id)) &&
      (await sql`select public.wcp_captcha_use(${str(body.cap_id)}::uuid, ${str(body.cap_answer, 10)}) as ok`)[0].ok;
    if (!capOk) return fail('CAPTCHA', '驗證碼錯誤，已換一組新的');
    const me = await call('wcp_login', [str(body.emp_id, 30), str(body.name, 40), str(body.email, 120), str(body.pin, 10)]);  // pin：身分證後四碼（開啟驗證時才需要）
    if (!me.ok) return me;
    return { ...me, token: await issueToken(SECRET, { emp_id: String(me.emp_id), name: String(me.name) }) };
  }

  if (action === 'link') {
    // 通知信的一鍵登入連結（3 天內有效、只能用一次）
    const k = str(body.k, 64);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(k)) return fail('LINK_EXPIRED', '登入連結格式不正確，請用員工代號與姓名登入');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k))), (b) => b.toString(16).padStart(2, '0')).join('');
    const me = await call('wcp_login_link_use', [hash]);
    if (!me.ok) return me;
    return { ...me, token: await issueToken(SECRET, { emp_id: String(me.emp_id), name: String(me.name) }) };
  }

  if (action === 'ack') {
    // 延期／異動通知的「我已收到」（信中專屬連結，不需登入）
    const k = str(body.k, 64);
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(k)) return fail('LINK_INVALID', '連結不正確，請聯絡教學部 師資培育中心');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k))), (b) => b.toString(16).padStart(2, '0')).join('');
    return await call('wcp_change_ack', [hash]);
  }

  const who = await verifyToken(SECRET, body.token);
  if (!who) return fail('LOGIN_REQUIRED', '請重新登入');
  if (action === 'me') return { ok: true, ...who };
  if (action === 'mine') return { ok: true, list: await call('wcp_mine', [who.emp_id]) };
  if (action === 'osce') return { ok: true, list: await call('wcp_osce_mine', [who.emp_id]) };
  // 報名受阻時通知承辦人：對話框資料、送出（同一門課 24 小時內一次）
  if (action === 'inquiry_ctx') return await call('wcp_inquiry_ctx', [who.emp_id, str(body.course_id, 40)]);
  if (action === 'inquiry') return await call('wcp_inquiry_send', [who.emp_id, who.name, str(body.course_id, 40), str(body.kind, 60), str(body.message, 1000), str(body.email, 120)]);
  if (action === 'register') {
    const ids = Array.isArray(body.session_ids) ? body.session_ids.slice(0, 50).map((x) => str(x, 60)) : null;
    return await call('wcp_register', [who.emp_id, who.name, str(body.course_id, 40), str(body.email, 120), str(body.alt_email, 120),
      ids, str(body.needs, 500), str(body.unit, 80), str(body.job, 40)]);
  }
  if (action === 'cancel') return await call('wcp_cancel', [who.emp_id, str(body.reg_id, 40), str(body.reason, 200)]);
  // 工作坊型課程過了自行取消期限：申請取消（承辦人同意或回覆一次）、撤回申請
  if (action === 'cancel_req') return await call('wcp_cancel_req_send', [who.emp_id, str(body.reg_id, 40), str(body.kind, 30), str(body.message, 500)]);
  if (action === 'cancel_req_withdraw') return await call('wcp_cancel_req_withdraw', [who.emp_id, Number(body.req_id) || 0]);
  if (action === 'alt_email') return await call('wcp_set_alt_email', [who.emp_id, str(body.email, 120)]);
  return fail('BAD_ACTION', '不支援的操作');
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== 'POST') return reply(origin, fail('METHOD', '只接受 POST'), 405);
  if (!SECRET) return reply(origin, fail('NOT_SET_UP', '系統設定未完成，請聯絡承辦人'), 500);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply(origin, fail('BAD_JSON', '資料格式錯誤'), 400); }
  try {
    return reply(origin, await handle(body ?? {}));
  } catch (e) {
    console.error('learner error', e);
    return reply(origin, fail('SERVER', '系統忙碌，請稍後再試'), 500);
  }
});
