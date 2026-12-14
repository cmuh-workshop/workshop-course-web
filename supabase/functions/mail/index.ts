// 後台函式 mail：院內 365 信箱寄出報名通知信。
//   POST {action:'tick'|'health'}              排程與資料庫觸發（不需登入；只會寄出佇列中該寄的信，回傳只有數字）
//   POST {action:'status'|'auth_start'|'preview'|'test'}  總控台（需承辦人登入）
//   GET  /mail/callback                         微軟登入完成後回到這裡
//   GET  /mail/ics?r=…&s=…                      信中的「加入行事曆」
// 需要的函式密鑰：MAIL_TOKEN_KEY（部署時自動產生）、MS_CLIENT_SECRET（承辦人在 Supabase 網站自己貼上）。
import postgres from 'npm:postgres@3.4.5';
import { adminFromRequest, authUrl, callback, configured, type Deps, health, ics, confirmPreview, composePreview, prePreview, lecPrepPreview, MailError, preview, queueTest, redirectUri, testCc, tick } from './core.ts';

const ALLOWED = ['https://cmuh-workshop.github.io'];
const sql = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { max: 3, idle_timeout: 20, prepare: false });

const deps: Deps = {
  env: {
    supabaseUrl: Deno.env.get('SUPABASE_URL') ?? '',
    anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    key: Deno.env.get('MAIL_TOKEN_KEY') ?? '',
    msClientId: Deno.env.get('MS_CLIENT_ID') || 'b814606f-3471-46a4-9153-c4754d993d6b',
    msTenant: Deno.env.get('MS_TENANT_ID') || 'f18d0ae4-2736-46b8-8705-ebdbe3d2125e',
    msSecret: (Deno.env.get('MS_CLIENT_SECRET') ?? '').trim(),
    site: 'https://cmuh-workshop.github.io/workshop-course-web/',
  },
  db: async (fn, args) => {
    // 函式名稱只來自程式內固定清單；參數一律以參數化查詢傳入
    const ph = args.map((_, i) => '$' + (i + 1)).join(', ');
    const rows = await sql.unsafe(`select public.${fn}(${ph}) as r`, args as never[]);
    return rows[0].r;
  },
  fetch: (input, init) => fetch(input, init),
};

function cors(origin: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, apikey, authorization, x-client-info',
    'Vary': 'Origin',
  };
}
const json = (origin: string | null, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), 'Content-Type': 'application/json; charset=utf-8' } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const origin = req.headers.get('origin');
  try {
    if (req.method === 'GET' && url.pathname.endsWith('/callback')) {
      return new Response(null, { status: 302, headers: { Location: await callback(deps, url.searchParams), 'Cache-Control': 'no-store' } });
    }
    if (req.method === 'GET' && url.pathname.endsWith('/ics')) {
      const r = await ics(deps, url.searchParams);
      return new Response(r.body, { status: r.status, headers: r.status === 200
        ? { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="course.ics"', 'Cache-Control': 'no-store' }
        : { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (req.method !== 'POST') return json(origin, { ok: false, message: '只接受 POST' }, 405);
    if (!/^[0-9a-f]{64}$/i.test(deps.env.key)) return json(origin, { ok: false, message: '寄信設定未完成（缺少 MAIL_TOKEN_KEY）' }, 500);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');

    if (action === 'tick') return json(origin, { ok: true, ...(await tick(deps)) });
    if (action === 'health') return json(origin, await health(deps));

    const admin = await adminFromRequest(deps, req.headers.get('authorization'), req.headers.get('apikey'));
    if (!admin) return json(origin, { ok: false, message: '請用承辦人帳號登入' }, 401);
    if (action === 'status') return json(origin, { ok: true, configured: configured(deps.env), redirect_uri: redirectUri(deps.env) });
    if (action === 'auth_start') return json(origin, { ok: true, url: await authUrl(deps, admin) });
    if (action === 'preview') return json(origin, { ok: true, ...preview(deps, String(body.kind || ''), String(body.name || '').slice(0, 40), body.over && typeof body.over === 'object' ? body.over : undefined) });
    if (action === 'confirm_preview') return json(origin, { ok: true, ...(await confirmPreview(deps, String(body.course_id || '').slice(0, 40), body.editable === true, String(body.theme || ''))) });
    if (action === 'compose_preview') return json(origin, { ok: true, ...(await composePreview(deps, body)) });
    if (action === 'pre_preview') return json(origin, { ok: true, ...(await prePreview(deps, String(body.course_id || '').slice(0, 40), body.remind === true)) });
    if (action === 'lec_preview') {
      const cid = String(body.course_id || '').slice(0, 40), lid = String(body.lecturer_id || '').slice(0, 40);
      return json(origin, { ok: true, ...(await lecPrepPreview(deps, cid, lid, body.editable === true)) });
    }
    if (action === 'test') {
      const id = await queueTest(deps, admin, String(body.kind || ''), String(body.name || '').slice(0, 40), body.over && typeof body.over === 'object' ? body.over : undefined);
      await tick(deps);
      const m = (await deps.db('wcp_mail_status', [id])) ?? {};
      const cc = await testCc(deps, body.over);
      return json(origin, { ok: m.status === 'sent', status: m.status, message: m.last_error || '', to: admin + (cc ? '、' + cc.split(',').join('、') : '') });
    }
    return json(origin, { ok: false, message: '不支援的操作' }, 400);
  } catch (e) {
    if (e instanceof MailError) return json(origin, { ok: false, message: e.message }, 400);
    console.error('mail error', e);
    return json(origin, { ok: false, message: '系統忙碌，請稍後再試' }, 500);
  }
});
