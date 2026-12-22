// 後台函式 mail 的主要邏輯（不依賴 Deno，方便本機測試）：連結院內信箱、寄信、行事曆、預覽與測試信。
import { decrypt, encrypt, makeState, randomToken, readState, sha256hex, sign, verifySig } from './crypto.ts';
import { buildIcs, CONFIRM_THEMES, confirmTheme, KIND_TEXT, lecDefaults, render, renderAlert, renderInquiry, sample } from './templates.ts';
import type { MailData } from './templates.ts';

export type Env = {
  supabaseUrl: string; anonKey: string; key: string;            // key = MAIL_TOKEN_KEY
  msClientId: string; msTenant: string; msSecret: string;
  site: string;                                                  // 學員網站（結尾有 /）
  loginBase?: string; graphBase?: string;                        // 本機測試時可換成假的微軟服務
};
export type Db = (fn: string, args: unknown[]) => Promise<any>;
export type Deps = { env: Env; db: Db; fetch: typeof fetch };

const SCOPE = 'offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read';
const KINDS = ['reg_ok', 'waitlist', 'promoted', 'cancelled', 'reminder', 'notice', 'survey', 'survey_nag', 'invite'] as const;

export const fnBase = (e: Env) => e.supabaseUrl.replace(/\/$/, '') + '/functions/v1/mail';
export const redirectUri = (e: Env) => fnBase(e) + '/callback';
const loginBase = (e: Env) => (e.loginBase || 'https://login.microsoftonline.com') + '/' + encodeURIComponent(e.msTenant) + '/oauth2/v2.0';
const graphBase = (e: Env) => e.graphBase || 'https://graph.microsoft.com/v1.0';
const form = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');

export class MailError extends Error {
  final: boolean;
  tokenProblem: boolean;
  throttled = false;
  constructor(message: string, final = false, tokenProblem = false) { super(message); this.final = final; this.tokenProblem = tokenProblem; }
}

/* ---------- 承辦人身分：向登入服務確認權杖，再查承辦人清單 ---------- */
export async function adminFromRequest(d: Deps, authz: string | null, apikey: string | null): Promise<string | null> {
  const tok = String(authz || '').replace(/^Bearer\s+/i, '');
  if (!tok || tok.length < 20) return null;
  const r = await d.fetch(d.env.supabaseUrl.replace(/\/$/, '') + '/auth/v1/user', {
    headers: { apikey: d.env.anonKey || apikey || '', Authorization: 'Bearer ' + tok },
  });
  if (!r.ok) return null;
  const u = await r.json().catch(() => ({}));
  if (!u?.email || !u?.email_confirmed_at) return null;
  return (await d.db('wcp_is_admin_email', [u.email])) ? String(u.email).toLowerCase() : null;
}

/* ---------- 微軟授權 ---------- */
export async function authUrl(d: Deps, adminEmail: string): Promise<string> {
  if (!configured(d.env)) throw new MailError('還沒在 Supabase 設定應用程式的用戶端密碼（MS_CLIENT_SECRET）');
  return loginBase(d.env) + '/authorize?' + form({
    client_id: d.env.msClientId, response_type: 'code', redirect_uri: redirectUri(d.env), response_mode: 'query',
    scope: SCOPE, state: await makeState(d.env.key, adminEmail), prompt: 'select_account', login_hint: adminEmail,
  });
}
export const configured = (e: Env) => !!(e.msClientId && e.msTenant && e.msSecret && /^[0-9a-f]{64}$/i.test(e.key));

async function token(d: Deps, params: Record<string, string>): Promise<{ access: string; refresh?: string }> {
  let r: Response;
  try {
    r = await d.fetch(loginBase(d.env) + '/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form({ client_id: d.env.msClientId, client_secret: d.env.msSecret, scope: SCOPE, ...params }),
    });
  } catch { throw new MailError('暫時連不到微軟登入服務', false, true); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const code = String(j.error || ''), desc = String(j.error_description || '').split(/\r?\n/)[0];
    if (code === 'invalid_grant') throw new MailError('微軟授權已失效（可能是密碼變更或太久沒使用），請重新連結院內信箱', true, true);
    if (code === 'invalid_client' || /AADSTS7000215|AADSTS7000222/.test(desc)) {
      throw new MailError('應用程式的用戶端密碼不正確或已過期，請在 Supabase 更新 MS_CLIENT_SECRET', true, true);
    }
    throw new MailError('微軟授權失敗：' + (desc || code || 'HTTP ' + r.status).slice(0, 200), false, true);
  }
  return { access: j.access_token, refresh: j.refresh_token };
}

async function graph(d: Deps, access: string, method: string, path: string, body?: unknown): Promise<Response> {
  return await d.fetch(graphBase(d.env) + path, {
    method, headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// 微軟登入後回到這裡：換授權、確認寄件信箱、加密存檔。回傳要轉回總控台的網址。
export async function callback(d: Deps, q: URLSearchParams): Promise<string> {
  const back = (frag: string) => d.env.site + 'admin.html#mail/' + frag;
  if (q.get('error')) {
    const desc = String(q.get('error_description') || q.get('error')).split(/\r?\n/)[0];
    const msg = /AADSTS65001|consent/i.test(desc) ? '需要系統管理員核准此應用程式的權限，請截圖給資訊室' : '微軟登入未完成：' + desc.slice(0, 150);
    return back('error=' + encodeURIComponent(msg));
  }
  const st = await readState(d.env.key, q.get('state') || '');
  if (!st) return back('error=' + encodeURIComponent('連結逾時（超過 15 分鐘），請再按一次「連結院內信箱」'));
  try {
    const t = await token(d, { grant_type: 'authorization_code', code: q.get('code') || '', redirect_uri: redirectUri(d.env) });
    if (!t.refresh) throw new MailError('微軟沒有給長期授權（缺少 offline_access），請確認應用程式權限');
    const me = await graph(d, t.access, 'GET', '/me?$select=mail,userPrincipalName,displayName');
    const j = await me.json().catch(() => ({}));
    const sender = String(j.mail || j.userPrincipalName || '');
    await d.db('wcp_mail_link', [await encrypt(d.env.key, t.refresh), sender, String(j.displayName || ''), st.e]);
    return back('linked');
  } catch (e) {
    return back('error=' + encodeURIComponent(e instanceof Error ? e.message : '連結失敗'));
  }
}

// 取得寄信用的權杖；微軟換發的新授權一併加密存回
async function accessToken(d: Deps): Promise<string> {
  const s = await d.db('wcp_mail_settings', []);
  if (!s?.token_enc) throw new MailError('尚未連結院內信箱', false, true);
  if (!configured(d.env)) throw new MailError('還沒設定應用程式的用戶端密碼（MS_CLIENT_SECRET）', false, true);
  let refresh: string;
  try { refresh = await decrypt(d.env.key, s.token_enc); } catch { throw new MailError('授權資料無法解開，請重新連結院內信箱', true, true); }
  try {
    const t = await token(d, { grant_type: 'refresh_token', refresh_token: refresh });
    await d.db('wcp_mail_token_result', [true, t.refresh ? await encrypt(d.env.key, t.refresh) : '', '']);
    return t.access;
  } catch (e) {
    await d.db('wcp_mail_token_result', [false, '', e instanceof Error ? e.message : '授權失敗']);
    throw e;
  }
}

/* ---------- 寄信 ---------- */
type Attachment = { name: string; type: string; text: string };
async function sendGraph(d: Deps, access: string, to: string, cc: string, subject: string, html: string, att?: Attachment, replyTo?: string) {
  // to、cc 可以是逗號分隔的多個信箱（報名資格詢問寄給所有承辦人）
  const list = (v: string) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  const tos = list(to), ccs = list(cc).filter((x) => !tos.includes(x));
  const message: Record<string, unknown> = {
    subject, body: { contentType: 'HTML', content: html },
    toRecipients: tos.map((address) => ({ emailAddress: { address } })),
  };
  if (ccs.length) message.ccRecipients = ccs.map((address) => ({ emailAddress: { address } }));
  if (replyTo) message.replyTo = [{ emailAddress: { address: replyTo } }];
  if (att) {
    const bytes = new TextEncoder().encode(att.text);
    let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
    message.attachments = [{ '@odata.type': '#microsoft.graph.fileAttachment', name: att.name, contentType: att.type, contentBytes: btoa(bin) }];
  }
  let r: Response;
  try { r = await graph(d, access, 'POST', '/me/sendMail', { message, saveToSentItems: false }); }
  catch { throw new MailError('暫時連不到微軟寄信服務'); }
  if (r.status === 202 || r.status === 200) return;
  const j = await r.json().catch(() => ({}));
  const code = String(j?.error?.code || ''), msg = String(j?.error?.message || '');
  if (r.status === 401) throw new MailError('微軟授權已失效，請重新連結院內信箱', false, true);
  if (r.status === 429) { const e = new MailError('寄信速度超過微軟限制，稍後自動續寄'); e.throttled = true; throw e; }
  if (r.status >= 500) throw new MailError('微軟寄信服務忙碌，稍後自動重試');
  if (/ErrorInvalidRecipients|InvalidRecipients|ErrorInvalidSmtpAddress/i.test(code + msg)) throw new MailError('收件信箱格式不正確', true);
  if (/ErrorQuotaExceeded|SendAsDenied|ErrorMessageSubmissionBlocked/i.test(code)) throw new MailError('院內信箱暫時無法寄信（可能超過每日寄信上限）');
  if (r.status === 403) throw new MailError('院內信箱沒有寄信權限（' + (code || r.status) + '）', true);
  throw new MailError('寄送失敗：' + (code || 'HTTP ' + r.status) + (msg ? '－' + msg.slice(0, 120) : ''), r.status === 400);
}

export async function icsUrl(d: Deps, regId: string): Promise<string> {
  return fnBase(d.env) + '/ics?r=' + encodeURIComponent(regId) + '&s=' + await sign(d.env.key, 'ics|' + regId, 22);
}
function linksFor(d: Deps, courseId: string) {
  return { my: d.env.site + 'my.html', course: d.env.site + 'register.html?cid=' + encodeURIComponent(courseId) };
}

// 寄課前確認給講師：寄信區的信件預覽（某位講師實際會收到的內容；按鈕連結不帶金鑰，預覽中不會動作）
export async function lecPrepPreview(d: Deps, courseId: string, lid: string, editable = false): Promise<{ subject: string; html: string; to: string; name: string; remind: boolean; lec_mail: unknown; defaults: { lead: string; note: string } }> {
  const x = await d.db('wcp_lec_prep_preview', [courseId, lid]);
  if (!x || !x.course) throw new MailError('找不到這位講師', true);
  const data: MailData = { kind: 'lec_prep', name: String(x.to_name || ''), course: x.course, sessions: x.sessions || [], remind: !!x.remind, lecMail: x.course.lec_mail || null } as MailData;
  const links: any = { ...linksFor(d, courseId), lecturer: d.env.site + 'lecturer.html?cid=' + encodeURIComponent(courseId) };
  const { subject, html } = render(data, links, { editable });
  return { subject, html, to: String(x.to_email || ''), name: String(x.to_name || ''), remind: !!x.remind, lec_mail: x.course.lec_mail || {}, defaults: lecDefaults(String(x.course.title || '')) };
}

// 報名確認信（課前確認信「範例二」）預覽：以○○○代替姓名，列出課程全部單元
export async function confirmPreview(d: Deps, courseId: string, editable = false, theme = ''): Promise<{ subject: string; html: string; content: unknown; theme: string }> {
  const x = await d.db('wcp_confirm_preview', [courseId]);
  if (!x || !x.course) throw new MailError('找不到這門課', true);
  if (theme && CONFIRM_THEMES[theme]) x.course.confirm_mail = { ...(x.course.confirm_mail || {}), theme };  // 換色時先預覽
  const data: MailData = { kind: 'reg_confirm', name: '○○○', course: x.course, sessions: x.sessions || [] } as MailData;
  const links: any = { ...linksFor(d, courseId), ics: fnBase(d.env) + '/ics?sample=1' };
  const { subject, html } = render(data, links, { editable });
  return { subject, html, content: x.course.confirm_mail || {}, theme: confirmTheme(data) };
}

// 課前確認單（出席確認）預覽：示範姓名、按鈕不帶通行碼；remind＝逾期提醒那封
export async function prePreview(d: Deps, courseId: string, remind = false): Promise<{ subject: string; html: string }> {
  const x = await d.db('wcp_confirm_preview', [courseId]);
  if (!x || !x.course) throw new MailError('找不到這門課', true);
  const data: MailData = { kind: 'preconfirm', name: '○○○', course: x.course, sessions: x.sessions || [], remind } as MailData;
  const links: any = { ...linksFor(d, courseId), preconfirm: d.env.site + 'preconfirm.html?cid=' + encodeURIComponent(courseId) };
  return render(data, links, {});
}

// 分組演練：自訂通知內文寫「【我的分組與動線連結】」，寄出時換成每位學員自己的連結（預覽與測試信用範例連結）
const OSCE_TOKEN = '【我的分組與動線連結】';
function osceFill(data: any, url: string) {
  const f = (t: any) => typeof t === 'string' ? t.split(OSCE_TOKEN).join(url) : t;
  if (data.notice) data.notice.body = f(data.notice.body);
  if (data.edit && typeof data.edit === 'object' && data.edit.nbody !== undefined) data.edit = { ...data.edit, nbody: f(data.edit.nbody) };
}
// 寄信頁：依課程資料組一封信（預覽、測試信共用）。edit＝只用這一次的修改；noReg＝收件人沒有報名（不放查看報名按鈕）
const COMPOSE_KINDS = ['invite', 'notice', 'reg_ok', 'reg_confirm', 'preconfirm', 'reminder', 'survey_nag', 'waitlist', 'promoted', 'cancelled', 'survey', 'postpone', 'thanks'];
async function composeData(d: Deps, cid: string, kind: string, o: { remind?: boolean; edit?: any; name?: string; noReg?: boolean }): Promise<{ data: MailData; links: any }> {
  if (!COMPOSE_KINDS.includes(kind)) throw new MailError('不支援的信件種類', true);
  const x = await d.db('wcp_compose_data', [cid]);
  if (!x || !x.course) throw new MailError('找不到這門課', true);
  const c = x.course, edit = o.edit && typeof o.edit === 'object' ? o.edit : null;
  const data: any = { kind, name: String(o.name || '○○○').slice(0, 40), course: c, sessions: x.sessions || [], edit, waitlist_no: 3, days: 3 };
  if (kind === 'invite') data.invite = { remind: !!o.remind, reg_close: c.reg_close_at || null, capacity: c.capacity, quota: c.quota || null };
  if (kind === 'preconfirm') data.remind = !!o.remind;
  if (kind === 'notice') { data.notice = { subject: String(edit?.subject || ''), body: String(edit?.nbody || '') }; data.noReg = !!o.noReg; }
  if (kind === 'cancelled') { data.by_admin = true; data.reason = '出席確認回覆無法出席'; }
  if (kind === 'postpone') {  // 延期通知：帶這門課目前延期中的異動（原訂日期、原因）
    const ch = await d.db('wcp_open_postpone', [cid]);
    data.change = ch ? await d.db('wcp_change_info', [ch]) : { old_date: null, reason: '' };
  }
  const s0 = (data.sessions || [])[0];
  if (kind === 'reminder' || kind === 'survey' || kind === 'survey_nag') {  // 示範：只列第一個單元
    data.sessions = s0 ? [s0] : [];
    data.due = s0 && s0.date ? String(s0.date) + ' 23:59' : '';
  }
  const links: any = { ...linksFor(d, cid), ics: ['reg_ok', 'reg_confirm', 'promoted', 'reminder'].includes(kind) ? fnBase(d.env) + '/ics?sample=1' : undefined };
  if (kind === 'survey' || kind === 'survey_nag') links.survey = d.env.site + 'survey.html?session=' + encodeURIComponent(s0?.session_id || '');
  if (kind === 'promoted' && c.pre?.on) links.preconfirm = d.env.site + 'preconfirm.html?cid=' + encodeURIComponent(cid);
  if (kind === 'preconfirm') links.preconfirm = d.env.site + 'preconfirm.html?cid=' + encodeURIComponent(cid);
  if (kind === 'postpone') links.ack = d.env.site + 'ack.html?test=1';
  if (kind === 'notice') osceFill(data, d.env.site + 'osce.html?k=（每位學員自己的連結）');
  if (kind === 'thanks') links.lecturer = d.env.site + 'lecturer.html?cid=' + encodeURIComponent(cid);  // 預覽：實際信件帶每位講師自己的專屬連結  // 預覽與測試信：按下去只顯示說明，不記錄
  return { data: data as MailData, links };
}
export async function composePreview(d: Deps, b: any): Promise<{ subject: string; html: string }> {
  const { data, links } = await composeData(d, String(b.course_id || '').slice(0, 40), String(b.kind || ''),
    { remind: b.remind === true, edit: b.edit, name: String(b.name || '').slice(0, 40), noReg: b.noReg === true });
  return render(data, links, { compose: b.editable === true });
}

// 依佇列資料組成一封信（測試信用示範資料）
export async function compose(d: Deps, m: any): Promise<{ to: string; cc: string; subject: string; html: string; att?: Attachment; skip?: string; replyTo?: string }> {
  // 測試信的 extra 在資料庫裡可能存成 JSON 文字（排入時以文字參數傳入），先轉回物件
  if (typeof m.extra === 'string') { try { m.extra = JSON.parse(m.extra); } catch { m.extra = {}; } }
  if (m.kind === 'test') {
    if (m.extra?.compose && typeof m.extra.compose === 'object') {  // 寄信頁的測試信：照現在的內容（含只用這一次的修改）寄給自己
      const cp = m.extra.compose;
      const { data, links } = await composeData(d, String(cp.course_id || ''), String(cp.kind || ''), { remind: !!cp.remind, edit: cp.edit, name: m.to_name });
      const r = render(data, links, { test: true });
      return { to: m.to_email, cc: String(m.extra?.cc || ''), subject: r.subject, html: r.html };
    }
    const k = (KINDS as readonly string[]).includes(m.extra?.test_kind) ? m.extra.test_kind : 'reg_ok';
    if (m.extra?.over && typeof m.extra.over === 'object') {
      // 寫一封通知的測試信：照承辦人正在寫的內容寄一封給自己
      const p = preview(d, k, m.to_name, m.extra.over);
      return { to: m.to_email, cc: String(m.extra?.cc || ''), subject: '【測試】' + p.subject, html: p.html };
    }
    const data = sample(k, m.to_name);
    const { subject, html } = render(data, { ...linksFor(d, ''), ics: fnBase(d.env) + '/ics?sample=1' }, { test: true });
    const att = k === 'reg_ok' || k === 'promoted' || k === 'reminder'
      ? { name: 'course.ics', type: 'text/calendar', text: buildIcs('SAMPLE', data.course, data.sessions, d.env.site + 'my.html') } : undefined;
    return { to: m.to_email, cc: '', subject, html, att };
  }
  if (m.kind === 'invite') return await composeInvite(d, m);
  if (m.kind === 'alert') {
    const { subject, html } = renderAlert(m.extra || {}, d.env.site + 'admin.html');
    return { to: m.to_email, cc: '', subject, html };
  }
  if (m.kind === 'inquiry') {
    const x = m.extra || {};
    const { subject, html } = renderInquiry(x, d.env.site + 'admin.html');
    return { to: m.to_email, cc: String(x.reply || ''), subject, html, replyTo: String(x.reply || '') || undefined };
  }
  if (!m.course) return { to: m.to_email, cc: '', subject: '', html: '', skip: '這筆報名已被刪除，未寄出' };
  if ((m.kind === 'reg_ok' || m.kind === 'promoted') && m.status === 'cancelled') {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: '寄出前報名已取消，不需寄出' };
  }
  if ((m.kind === 'reminder' && m.status !== 'registered') || ((m.kind === 'notice' || m.kind === 'reg_confirm') && m.reg_id && m.status === 'cancelled')) {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: '寄出前報名已取消，不需寄出' };
  }
  if ((m.kind === 'survey' || m.kind === 'survey_nag') && (m.status !== 'registered' || m.survey_done)) {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: m.survey_done ? '已填寫問卷，不需寄出' : '報名已取消，不需寄出' };
  }
  if (m.kind === 'preconfirm' && !m.reg_id && m.extra?.test !== true) return { to: m.to_email, cc: '', subject: '', html: '', skip: '找不到報名紀錄' };
  if (m.kind === 'preconfirm' && m.reg_id && (m.status !== 'registered' || m.pre_done || m.started)) {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: m.pre_done ? '已填寫課前確認單，不需寄出' : m.started ? '課程已開始，不需寄出' : '報名已取消，不需寄出' };
  }
  if (m.kind === 'postpone' && m.reg_id && !['registered', 'waitlisted'].includes(m.status)) {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: '寄出前報名已取消，不需寄出' };
  }
  if (m.kind === 'waitlist' && m.status !== 'waitlisted') {
    return { to: m.to_email, cc: '', subject: '', html: '', skip: m.status === 'registered' ? '寄出前已轉為正取，改寄轉正取通知' : '寄出前報名已取消，不需寄出' };
  }
  let sessions = m.sessions || [];
  if (m.kind === 'reminder' || m.kind === 'survey' || m.kind === 'survey_nag') sessions = sessions.filter((s: any) => s.session_id === m.extra?.session_id);  // 只列這一場
  const data: MailData = {
    kind: m.kind, name: m.to_name, course: m.course, sessions,
    waitlist_no: m.extra?.waitlist_no ?? m.waitlist_no, reason: m.extra?.reason, by_admin: !!m.extra?.by_admin,
    days: m.extra?.days === 0 || m.extra?.days === '0' ? 0 : Number(m.extra?.days) || 3, notice: m.kind === 'notice' ? { subject: String(m.extra?.subject || ''), body: String(m.extra?.body || ''), raw: !!m.extra?.raw } : undefined,
    due: m.extra?.due ? String(m.extra.due) : undefined,
    remind: m.kind === 'lec_prep' || m.kind === 'preconfirm' ? !!m.extra?.remind : undefined,
    lecMail: m.kind === 'lec_prep' ? (m.course?.lec_mail || null) : undefined,
    edit: m.extra?.edit && typeof m.extra.edit === 'object' ? m.extra.edit : null,
  };
  if (m.kind === 'notice' && !m.reg_id) (data as any).noReg = true;
  if (m.kind === 'notice' && JSON.stringify([data.notice?.body, (data.edit as any)?.nbody]).includes(OSCE_TOKEN)) {
    const key = m.reg_id ? String(await d.db('wcp_osce_link_key', [m.reg_id]) || '') : '';
    osceFill(data, key ? d.env.site + 'osce.html?k=' + key : '（分組尚未公布，公布後可到學習專區查看）');
  }
  if (m.kind === 'postpone') {
    (data as any).change = m.extra?.change_id ? await d.db('wcp_change_info', [Number(m.extra.change_id)]) : null;
    (data as any).waitlisted = m.status === 'waitlisted';
  }
  const withIcs = (m.kind === 'reg_ok' || m.kind === 'promoted' || m.kind === 'reminder' || m.kind === 'reg_confirm') && !!m.reg_id;
  const links: any = { ...linksFor(d, m.course.course_id), ics: withIcs ? await icsUrl(d, m.reg_id) : undefined };
  if (m.extra?.session_id) links.survey = d.env.site + 'survey.html?session=' + encodeURIComponent(m.extra.session_id);
  if (m.kind === 'preconfirm' && !m.reg_id) links.preconfirm = d.env.site + 'preconfirm.html?cid=' + encodeURIComponent(m.course.course_id);
  if (m.kind === 'thanks' || m.kind === 'lec_prep') links.lecturer = d.env.site + 'lecturer.html?cid=' + encodeURIComponent(m.course.course_id) + '&key=' + encodeURIComponent(String(m.extra?.key || ''));
  if (m.kind !== 'cancelled' && m.reg_id) {
    // 一鍵登入：3 天內有效（資料庫只存雜湊）
    const tok = randomToken();
    await d.db('wcp_login_link_new', [await sha256hex(tok), m.reg_id]);
    links.my = d.env.site + 'my.html?tok=' + tok;
    if (m.kind === 'postpone' && m.extra?.change_id) {  // 「我已收到」：每人專屬連結，資料庫只存雜湊
      const t3 = randomToken();
      await d.db('wcp_change_ack_token', [Number(m.extra.change_id), m.reg_id, await sha256hex(t3)]);
      links.ack = d.env.site + 'ack.html?k=' + t3;
    }
    if (m.kind === 'preconfirm' || (m.kind === 'promoted' && m.course?.pre?.on && !m.course?.pre?.started)) {
      const t2 = randomToken();
      await d.db('wcp_login_link_new', [await sha256hex(t2), m.reg_id]);
      links.preconfirm = d.env.site + 'preconfirm.html?cid=' + encodeURIComponent(m.course.course_id) + '&tok=' + t2;
    }
  }
  const { subject, html } = render(data, links, { test: (m.kind === 'lec_prep' || m.kind === 'reg_confirm' || m.kind === 'preconfirm') && m.extra?.test === true });
  const att = withIcs && data.sessions.some((s) => s.date)
    ? { name: 'course.ics', type: 'text/calendar', text: buildIcs(m.reg_id, data.course, data.sessions, d.env.site + 'my.html') } : undefined;
  return { to: m.to_email, cc: String(m.alt_email || ((m.kind === 'lec_prep' || m.kind === 'reg_confirm' || m.kind === 'preconfirm') && m.extra?.test ? m.extra?.cc : '') || '').toLowerCase(), subject, html, att };
}

// 開課通知／報名提醒：寄給還沒報名的人；「立即報名」按鈕帶一次性通行碼（報名截止前有效）
async function composeInvite(d: Deps, m: any): Promise<{ to: string; cc: string; subject: string; html: string; skip?: string }> {
  const no = (skip: string) => ({ to: m.to_email, cc: '', subject: '', html: '', skip });
  if (!m.course) return no('課程已刪除，未寄出');
  if (m.registered) return no('已經報名，不需寄出');
  if (m.course.status !== 'open') return no('課程已停止報名，未寄出');
  if (m.course.closed) return no('已過報名截止時間，未寄出');
  const x = m.extra || {};
  const tok = randomToken();
  await d.db('wcp_login_link_emp', [await sha256hex(tok), m.emp_id, m.course.course_id]);
  const links = { my: d.env.site + 'my.html', course: d.env.site + 'register.html?cid=' + encodeURIComponent(m.course.course_id) + '&tok=' + tok };
  const data: MailData = {
    kind: 'invite', name: m.to_name, course: m.course, sessions: m.sessions || [],
    invite: { remind: !!x.remind, subject: String(x.subject || ''), msg: String(x.msg || ''), lead: String(x.lead || ''),
      reg_close: m.course.reg_close_at || null, capacity: m.course.capacity, quota: m.course.quota || null },
    edit: x.edit && typeof x.edit === 'object' ? x.edit : null,
  };
  const { subject, html } = render(data, links);
  return { to: m.to_email, cc: '', subject, html };
}

// 寄出佇列裡該寄的信（每次最多 20 封）；回傳只有數字，不含任何個資
export async function tick(d: Deps): Promise<{ sent: number; failed: number; waiting: number }> {
  const ids: number[] = await d.db('wcp_mail_claim', [20]);
  const out = { sent: 0, failed: 0, waiting: 0 };
  if (!ids.length) return out;
  let access = '';
  try { access = await accessToken(d); } catch (e) {
    const msg = e instanceof Error ? e.message : '授權失敗';
    for (const id of ids) await d.db('wcp_mail_done', [id, false, msg, false, true]);
    out.waiting = ids.length;
    return out;
  }
  let testOk = false;
  for (const id of ids) {
    const m = await d.db('wcp_mail_data', [id]);
    if (!m) continue;
    try {
      const c = await compose(d, m);
      if (c.skip) { await d.db('wcp_mail_skip', [id, c.skip]); continue; }
      await sendGraph(d, access, c.to, c.cc, c.subject, c.html, c.att, c.replyTo);
      await d.db('wcp_mail_done', [id, true, '', false, false]);
      out.sent++;
      if (m.kind === 'test') testOk = true;
    } catch (e) {
      const me = e instanceof MailError ? e : new MailError('寄送失敗：' + String((e as Error)?.message || e).slice(0, 150));
      if (me.tokenProblem) await d.db('wcp_mail_token_result', [false, '', me.message]);
      if (me.throttled) {
        // 超過微軟每分鐘寄信上限：這封與這批剩下的都放回佇列，不算失敗次數
        for (const rest of ids.slice(ids.indexOf(id))) await d.db('wcp_mail_done', [rest, false, me.message, false, true]);
        out.waiting += ids.length - ids.indexOf(id);
        break;
      }
      await d.db('wcp_mail_done', [id, false, me.message, me.final, me.tokenProblem]);
      if (me.tokenProblem) out.waiting++; else out.failed++;
    }
  }
  if (testOk) await d.db('wcp_mail_test_sent', []);
  return out;
}

// 每天確認一次授權：讓授權保持有效，失效時總控台會出現提醒
export async function health(d: Deps): Promise<{ ok: boolean }> {
  const s = await d.db('wcp_mail_settings', []);
  if (!s?.token_enc) return { ok: false };
  // 一小時內確認過就不再向微軟查詢（這個入口不需登入，避免被反覆呼叫）
  if (!s.token_error && s.token_ok_at && Date.now() - Date.parse(s.token_ok_at) < 3600_000) return { ok: true };
  try { await accessToken(d); return { ok: true }; } catch { return { ok: false }; }
}

// 承辦人：預覽與寄測試信（寄到承辦人自己的信箱）
export function preview(d: Deps, kind: string, name: string, over?: { title?: string; subject?: string; body?: string; sessions?: unknown[]; venue?: string; mode?: string; cert_item?: string; cert_hours?: number | null }) {
  const k = (KINDS as readonly string[]).includes(kind) ? kind as MailData['kind'] : 'reg_ok';
  const data = sample(k, name);
  // 公告信預覽：用承辦人正在寫的主旨與內容
  if (over?.title) data.course.title = String(over.title).slice(0, 120);
  const cid = String((over as any)?.course_id || '').slice(0, 40);
  if (cid) data.course.course_id = cid;
  if ((over as any)?.mail_content && typeof (over as any).mail_content === 'object') (data.course as any).mail_content = (over as any).mail_content;
  if (Array.isArray((over as any)?.sessions)) {
    const o = over as any;
    data.sessions = o.sessions.slice(0, 20).map((x: any) => ({ session_id: String(x.session_id || ''), title: String(x.title || '').slice(0, 80), date: x.date || null,
      start_time: String(x.start_time || '').slice(0, 5) || null, end_time: String(x.end_time || '').slice(0, 5) || null, venue: String(x.venue || '').slice(0, 120) }));
    data.course.venue = String(o.venue || '').slice(0, 120); data.course.mode = String(o.mode || 'onsite');
    data.course.cert_item = String(o.cert_item || '').slice(0, 60); data.course.cert_hours = o.cert_hours ?? null;
  }
  const o2 = (over || {}) as any;
  if (k === 'notice' && (over?.subject || over?.body)) data.notice = { subject: String(over.subject || '').slice(0, 120), body: String(over.body || '').slice(0, 6000), raw: !!o2.raw };
  if (k === 'invite') {
    data.invite = { remind: !!o2.remind, subject: String(o2.subject || '').slice(0, 120), msg: String(o2.msg || '').slice(0, 2000), lead: String(o2.lead || '').slice(0, 6000),
      reg_close: o2.reg_close ? String(o2.reg_close).slice(0, 16) : null, capacity: Number(o2.capacity) || null,
      quota: o2.quota && typeof o2.quota === 'object' ? { doctor: Number(o2.quota.doctor) || 0, medical: Number(o2.quota.medical) || 0 } : null };
  }
  return render(data, { ...linksFor(d, cid), ics: k === 'reg_ok' || k === 'promoted' || k === 'reminder' ? '#' : undefined });
}
export async function testCc(d: Deps, over?: unknown): Promise<string> {
  const cid = over && typeof over === 'object' ? String((over as any).course_id || '').slice(0, 40) : '';
  return cid ? String((await d.db('wcp_course_test_cc', [cid])) || '') : '';
}
export async function queueTest(d: Deps, adminEmail: string, kind: string, name: string, over?: unknown): Promise<number> {
  const k = (KINDS as readonly string[]).includes(kind) ? kind : 'reg_ok';
  const extra: Record<string, unknown> = { test_kind: k, label: KIND_TEXT[k] };
  if (over && typeof over === 'object') extra.over = over;
  extra.cc = await testCc(d, over);  // 這門課設定的「測試信另寄給」
  return await d.db('mail_enqueue', ['test', null, '', adminEmail, name, JSON.stringify(extra), adminEmail]);
}

// 加入行事曆連結（簽章防止被猜到別人的報名）
export async function ics(d: Deps, q: URLSearchParams): Promise<{ status: number; body: string }> {
  if (q.get('sample') === '1') {
    const s = sample('reg_ok', '');
    return { status: 200, body: buildIcs('SAMPLE', s.course, s.sessions, d.env.site + 'my.html') };
  }
  const reg = String(q.get('r') || '').slice(0, 40);
  if (!reg || !(await verifySig(d.env.key, 'ics|' + reg, q.get('s') || '', 22))) return { status: 404, body: '找不到行事曆' };
  const x = await d.db('wcp_mail_ics', [reg]);
  if (!x || x.status === 'cancelled') return { status: 404, body: '這筆報名已取消' };
  return { status: 200, body: buildIcs(reg, x.course, x.sessions, d.env.site + 'my.html') };
}
