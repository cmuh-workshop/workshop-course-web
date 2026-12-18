// 通知信範本：沿用舊系統的主旨與內文（「您好：」開頭、咖啡色按鈕、教學部 師資培育中心署名），
// 改用 Outlook 也能正確顯示的表格排版，並附上課資訊與「加入行事曆」。
export type Session = { session_id?: string; title?: string; date?: string | null; start_time?: string | null; end_time?: string | null; venue?: string };
export type Course = { course_id: string; title: string; venue?: string; mode?: string; online_url?: string; cert_item?: string; cert_hours?: number | string | null };
export type MailData = {
  kind: 'reg_ok' | 'waitlist' | 'promoted' | 'cancelled' | 'reminder' | 'notice' | 'survey' | 'survey_nag' | 'thanks' | 'preconfirm' | 'invite' | 'lec_prep' | 'reg_confirm' | 'postpone';
  name: string;
  course: Course;
  sessions: Session[];
  waitlist_no?: number | null;
  reason?: string;
  by_admin?: boolean;
  days?: number;                 // 上課提醒：幾天後上課
  due?: string;                  // 課後問卷：填寫截止時間（YYYY-MM-DD HH:mm）
  notice?: { subject: string; body: string; raw?: boolean };  // 公告信；raw＝承辦人自訂的完整信件（課前確認信），主旨照填寫的寄出
  remind?: boolean;  // 講師課前確認：再次提醒
  lecMail?: { lead?: string; extra?: string; note?: string } | null;  // 講師課前確認：承辦人自訂的開頭、補充、結尾
  invite?: { remind?: boolean; subject?: string; msg?: string; lead?: string; reg_close?: string | null; capacity?: number | null; quota?: { doctor?: number | string; medical?: number | string } | null };  // 開課通知／報名提醒
  edit?: MailEdit | null;  // 寄信頁「只用這一次」的修改
  change?: { old_date?: string | null; old_start?: string; old_end?: string; reason?: string; session_title?: string } | null;  // 延期通知：原訂日期與原因
  waitlisted?: boolean;  // 收件人是候補
};
// 寄信頁的一次性修改：主旨、開頭、說明、新增欄位；自訂通知另有標題與內文
export type MailEdit = { subject?: string; reason?: string; lead?: string; notes?: string; ntitle?: string; nbody?: string; fields?: { icon?: string; label?: string; text?: string }[] };
export type RenderOpts = { test?: boolean; editable?: boolean; compose?: boolean };
export type Links = { my: string; course: string; ics?: string; survey?: string; lecturer?: string; preconfirm?: string; ack?: string };

export const KIND_TEXT: Record<string, string> = {
  reg_ok: '報名成功', postpone: '延期通知', waitlist: '候補登記', promoted: '候補轉正取', cancelled: '取消報名', test: '測試信', reminder: '上課提醒', notice: '課程公告', survey: '課後問卷', survey_nag: '問卷提醒', thanks: '感謝您', preconfirm: '課前確認單', invite: '開課通知', lec_prep: '講師課前確認', reg_confirm: '報名確認',
};
const WEEK = '日一二三四五六';

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
// 文字內的網址變成可點的連結（先跳脫再轉換）
export function linkify(s: string): string {
  return esc(s).replace(/https?:\/\/[^\s<>"'）〕」]+/g, (u) => `<a href="${u}" style="color:#7a4a00">${u}</a>`).replace(/\r?\n/g, '<br>');
}
export function dateText(ymd?: string | null): string {
  if (!ymd) return '日期待定';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}（${WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
}
function mdOf(ymd: string): string {
  const [, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  return m && d ? `${m}/${d}` : String(ymd);
}
function timeText(s: Session): string {
  return s.start_time ? `${s.start_time}–${s.end_time || ''}` : '';
}
function venueOf(d: MailData, s?: Session): string {
  const v = (s && s.venue) || d.course.venue || '';
  if (v) return v;
  return d.course.mode === 'online' || d.course.mode === 'async' ? '線上課程' : '';
}

export function subjectOf(d: MailData): string {
  const t = d.course.title;
  switch (d.kind) {
    case 'reg_ok': return `【報名成功】${t}`;
    case 'waitlist': return `【候補登記】${t}（候補第 ${d.waitlist_no ?? '–'} 位）`;
    case 'promoted': return `【候補轉正取】${t}`;
    case 'cancelled': return `【取消報名】${t}`;
    case 'reminder': {
      const s = d.sessions[0] || {};
      if (d.days === 0) return `【課程即將開始】${t}`;
      return `【上課提醒】${t} ${dateText(s.date)}${s.start_time ? ' ' + s.start_time : ''}`;
    }
    case 'survey': return `【課後問卷】${t}${d.sessions[0]?.title ? '｜' + d.sessions[0].title : ''}`;
    case 'survey_nag': return `【問卷提醒】${t} 課後問卷即將截止`;
    case 'thanks': return `【感謝您】${t}`;
    case 'postpone': return `【延期通知】${t}${d.change?.old_date ? ' 原訂 ' + dateText(d.change.old_date) + ' 延期舉行' : ''}`;
    case 'lec_prep': return `【請填講師課前確認】${t}`;
    case 'reg_confirm': return confirmContent(d).subject || `【報名確認】${t} 上課通知`;
    case 'preconfirm': return `【請填課前確認單】${t}`;
    case 'notice': return d.notice?.raw ? (d.notice.subject || `【課程通知】${t}`) : d.notice?.subject ? `【課程公告】${t}｜${d.notice.subject}` : `【課程通知】${t}`;
    case 'invite': {
      if (d.invite?.subject) return d.invite.subject;
      const first = d.sessions.map((s) => s.date || '').filter(Boolean).sort()[0];
      if (d.invite?.remind) return `【報名提醒】${t}${d.invite.reg_close ? ' 報名至 ' + mdOf(d.invite.reg_close) : ' 仍開放報名'}`;
      return `【開課通知】${t}${first ? '（' + mdOf(first) + '）' : ''}開放報名`;
    }
  }
}

const FONT = "'Microsoft JhengHei','PingFang TC','Noto Sans TC',Arial,sans-serif";
const BADGE: Record<string, [string, string]> = {
  reg_ok: ['#dff0e2', '#1f6b33'], promoted: ['#dff0e2', '#1f6b33'],
  waitlist: ['#f6e4c3', '#8a5400'], cancelled: ['#efe9e0', '#5f5243'], reminder: ['#e3eef8', '#2b6a9b'], notice: ['#ece6fa', '#5b3fa8'], survey: ['#dff0e2', '#1f6b33'], survey_nag: ['#f6e4c3', '#8a5400'], thanks: ['#ece6fa', '#5b3fa8'], preconfirm: ['#f6e4c3', '#8a5400'], invite: ['#fdf0d8', '#8a4d00'], lec_prep: ['#e3eef8', '#2b6a9b'], reg_confirm: ['#fdf0d8', '#8a4d00'],
};

function button(href: string, label: string, primary: boolean): string {
  // 每顆按鈕各自一個靠左的表格：寬度不夠時整顆換到下一行，不會被擠成直排
  const bg = primary ? '#a66a10' : '#f3e6d2', fg = primary ? '#ffffff' : '#5c3800';
  return `<table role="presentation" align="left" cellpadding="0" cellspacing="0" border="0" style="margin:0 10px 10px 0"><tr>` +
    `<td bgcolor="${bg}" style="border-radius:999px;background:${bg}">` +
    `<a href="${esc(href)}" target="_blank" style="display:inline-block;padding:11px 24px;font-family:${FONT};font-size:15px;font-weight:bold;color:${fg};text-decoration:none;border-radius:999px;white-space:nowrap">${esc(label)}</a>` +
    `</td></tr></table>`;
}

function scheduleBlock(d: MailData): string {
  const rows: string[] = [];
  const list = d.sessions.length ? d.sessions : [{}];
  list.forEach((s) => {
    const sub = s.title && s.title !== d.course.title ? s.title : '';
    rows.push(`<tr><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#2b2116;line-height:1.6">` +
      `<b>${esc(dateText(s.date))}${timeText(s) ? ' ' + esc(timeText(s)) : ''}</b>${sub ? '<br><span style="color:#5f5243">' + esc(sub) + '</span>' : ''}` +
      (s.venue && s.venue !== d.course.venue ? `<br><span style="color:#5f5243">地點：${esc(s.venue)}</span>` : '') + `</td></tr>`);
  });
  const venue = venueOf(d);
  if (venue) rows.push(`<tr><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#2b2116">地點：${esc(venue)}</td></tr>`);
  const h = d.course.cert_hours;
  if (h !== null && h !== undefined && String(h) !== '' && Number(h) > 0) {
    rows.push(`<tr><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#2b2116">認證時數：${esc(Number(h))} 小時${d.course.cert_item ? '（' + esc(d.course.cert_item) + '）' : ''}</td></tr>`);
  }
  if (d.kind === 'invite' && d.invite) {
    if (d.invite.reg_close) rows.push(`<tr><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#2b2116">報名期間：即日起至 <b>${esc(dateText(d.invite.reg_close.slice(0, 10)))} ${esc(d.invite.reg_close.slice(11, 16))}</b></td></tr>`);
    const cap = Number(d.invite.capacity) || 0, q = d.invite.quota;
    if (cap) rows.push(`<tr><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#2b2116">名額：${cap} 名${q && q.doctor !== undefined ? '（醫師 ' + esc(q.doctor) + '／醫事 ' + esc(q.medical) + '）' : ''}</td></tr>`);
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbf4ea" style="background:#fbf4ea;border-radius:12px;margin:4px 0 18px">` +
    `<tr><td style="padding:12px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join('')}</table></td></tr></table>`;
}

function para(text: string): string {
  return `<p style="margin:0 0 14px;font-family:${FONT};font-size:16px;line-height:1.75;color:#2b2116">${text}</p>`;
}

// 開課通知／報名提醒：海報風格（深藍標題區、橘色按鈕、限額標籤）。只用表格與底色，Outlook 也能正確顯示；
// 宣告只用淺色，避免 Outlook 深色模式把整封信反轉成暗色。
// 分數圖示：ct.points 每行「項目|分數」，用 ＋ 連起來，最後一格＝合計（例：主治醫師年度考核項目認證）
function pointsHtml(ct: any, NAVY: string, GOLD: string): string {
  const items = String(ct.points || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [label, score] = x.split('|'); return { label: (label || '').trim(), score: Number(score) || 0 };
  }).filter((x) => x.label);
  if (!items.length) return '';
  const total = items.reduce((n, x) => n + x.score, 0);
  const tile = (label: string, score: string, dark: boolean) =>
    `<td width="${Math.floor(100 / (items.length + 1))}%" valign="top" bgcolor="${dark ? NAVY : '#ffffff'}" style="background:${dark ? NAVY : '#ffffff'};border:1px solid ${dark ? NAVY : '#f1d38c'};border-radius:12px;padding:10px 4px;text-align:center;font-family:${FONT}">` +
    `<div style="font-size:13px;line-height:1.45;font-weight:bold;color:${dark ? '#dbe6ff' : '#3a2a10'}">${label}</div>` +
    `<div style="font-size:22px;font-weight:bold;line-height:1.4;white-space:nowrap;color:${dark ? GOLD : NAVY}">${score}</div></td>`;
  const op = (c: string) => `<td width="22" align="center" valign="middle" style="font-family:${FONT};font-size:22px;font-weight:bold;color:#a66a10">${c}</td>`;
  // 每一行不斷行（「／」分行），固定兩行好對齊
  const lines2 = (t: string) => t.split('／').map((ln) => `<span style="white-space:nowrap">${esc(ln.trim())}</span>`).join('<br>');
  const cells = items.map((x, i) => (i ? op('＋') : '') + tile(lines2(x.label), x.score + ' 分', false)).join('') +
    op('＝') + tile(lines2('完整完成／共可獲得'), total + ' 分', true);
  return `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:14px"><tr><td style="padding:14px 14px">` +
    `<div style="font-family:${FONT};font-size:15px;font-weight:bold;color:#3a2a10;margin:0 0 10px">🎓 完成課程可獲得${ct.points_title ? '・' + esc(ct.points_title) : ''}</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table></td></tr></table></td></tr>`;
}

function renderInvite(d: MailData, links: Links, opts: RenderOpts): { subject: string; html: string } {
  const iv = d.invite || {}, E = editor(d, opts), th0 = themeOf(d);
  const subject = (opts.test ? '【測試】' : '') + E.subject(subjectOf(d));
  const NAVY = th0.main, NAVY2 = th0.main2, GOLD = th0.gold, ORANGE = th0.btn;
  const title = d.course.title || '';
  const titleHtml = `<span style="color:${GOLD}">${esc(title)}</span>`;  // 課名整段用金色
  const badge = iv.remind ? '報名提醒' : '開課通知';
  // 這門課專用的內容（courses.mail_content.invite）；沒有就用預設文字
  const ct: any = ((d.course as any).mail_content || {}).invite || {};
  const lines = (v: unknown) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((x) => String(x).trim()).filter(Boolean);
  const tagline = E.lead(iv.lead ? linkify(iv.lead)
    : iv.remind ? '仍開放報名，目前還沒有收到您的報名，歡迎把握名額！' : ct.tagline ? linkify(ct.tagline) : '誠摯邀請您報名，一起提升臨床教學能量！');
  const greeting = ct.greeting ? esc(ct.greeting) : `${esc(d.name)} 您好：`;
  const row = (icon: string, html: string, big = false) =>
    `<tr><td width="44" valign="top" style="padding:${big ? '14px' : '10px'} 0 ${big ? '12px' : '10px'} 18px;font-size:${big ? '24px' : '19px'};line-height:1.2">${icon}</td>` +
    `<td style="padding:${big ? '14px' : '10px'} 18px ${big ? '12px' : '10px'} 8px;font-family:${FONT};font-size:${big ? '22px' : '15px'};line-height:1.55;color:#1f2a44;border-bottom:1px solid #e8ecf4">${html}</td></tr>`;
  const sessions = d.sessions.length ? d.sessions : [{}];
  const dateRows = sessions.map((x, i) => row(i === 0 ? '📅' : '&nbsp;',
    `<b style="color:${NAVY}">${esc(dateText(x.date))}</b>${timeText(x) ? `　<b style="color:${NAVY}">${esc(timeText(x))}</b>` : ''}` +
    (x.title && x.title !== d.course.title ? `<br><span style="font-size:14px;color:#55607a">${esc(x.title)}</span>` : ''), true)).join('');
  const rows: string[] = [dateRows];
  // 額外資訊列：每行一列，開頭若是圖示（例：「🍱 備有餐盒」）就放在左邊
  for (const ln of lines(ct.rows)) {
    const mm = ln.match(/^(\S{1,3})\s+(.+)$/u);
    const isIcon = mm && !/[\p{L}\p{N}]/u.test(mm[1]);
    rows.push(row(isIcon ? mm![1] : '•', linkify(isIcon ? mm![2] : ln)));
  }
  const venue = venueOf(d);
  if (venue) rows.push(row('📍', `地點：${esc(venue)}`));
  const h = d.course.cert_hours;
  if (h !== null && h !== undefined && String(h) !== '' && Number(h) > 0) rows.push(row('🏅', `認證時數：${esc(Number(h))} 小時${d.course.cert_item ? '（' + esc(d.course.cert_item) + '）' : ''}`));
  if (iv.reg_close) rows.push(row('⏰', `報名期間：即日起至 <b style="color:${NAVY};font-size:17px">${esc(dateText(iv.reg_close.slice(0, 10)))} ${esc(iv.reg_close.slice(11, 16))}</b>`));
  const cap = Number(iv.capacity) || 0, q = iv.quota;
  if (cap) rows.push(row('👥', `名額：${cap} 名${q && q.doctor !== undefined ? '（醫師 ' + esc(q.doctor) + '／醫事 ' + esc(q.medical) + '）' : ''}，名額有限，額滿後依序候補`));
  rows.push(...E.fields((ic, h) => row(ic, h)));
  const msg = iv.msg ? `<tr><td style="padding:0 0 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:12px">` +
    `<tr><td style="border-left:5px solid ${ORANGE};border-radius:12px;padding:12px 16px;font-family:${FONT};font-size:16px;line-height:1.7;color:#3a2a10"><b>📌 </b>${linkify(iv.msg)}</td></tr></table></td></tr>` : '';
  const btn = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${ORANGE}" style="background:${ORANGE};border-radius:999px">` +
    `<a href="${esc(links.course)}" target="_blank" style="display:block;text-align:center;padding:15px 34px;font-family:${FONT};font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;white-space:nowrap">📝 立即報名 ›</a></td></tr></table>`;
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light only}${E.css}</style></head>` +
    `<body style="margin:0;padding:0;background:${th0.bg}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${th0.bg}" style="background:${th0.bg}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">這是測試信，只寄給承辦人；學員收到的信會是同樣的內容（姓名換成本人）。</td></tr></table></td></tr>` : '') +
    // 標題區
    `<tr><td bgcolor="${NAVY}" style="background:${NAVY};background-image:linear-gradient(135deg,${NAVY} 0%,${NAVY2} 100%);border-radius:18px 18px 0 0;padding:24px 28px 26px">` +
    // 標章與課名同一列（課名比內文大一階），接著稱呼、內文
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GOLD}" style="background:${GOLD};border-radius:999px;padding:5px 16px;font-family:${FONT};font-size:14px;font-weight:bold;color:#3a2600;white-space:nowrap">📣 ${badge}</td>` +
    `<td style="padding:0 0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:bold;color:#ffffff">${titleHtml}</td></tr></table>` +
    (ct.org_line === '' ? '' : `<p style="margin:10px 0 0;font-family:${FONT};font-size:14px;color:#dbe6ff">${esc(ct.org_line || '師資培育中心開設')}</p>`) +
    `<p style="margin:14px 0 2px;font-family:${FONT};font-size:16px;line-height:1.7;color:#ffffff">${greeting}</p>` +
    `<p style="margin:0;font-family:${FONT};font-size:16px;line-height:1.7;color:#dbe6ff">${tagline}</p></td></tr>` +
    // 內容
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 18px 18px;padding:22px 24px 22px;border:1px solid #dfe5f0;border-top:0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    (ct.intro ? `<tr><td style="padding:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.8;color:#1f2a44">${linkify(ct.intro)}</td></tr>` : '') + msg +
    `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbfcff" style="background:#fbfcff;border:1px solid #dfe5f0;border-radius:14px">${rows.join('')}</table></td></tr>` +
    pointsHtml(ct, NAVY, GOLD) +
    (lines(ct.gains).length ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:12px"><tr><td style="padding:12px 16px;font-family:${FONT};font-size:15px;line-height:1.75;color:#3a2a10">` +
      `<b>🎓 完成課程可獲得</b>` + lines(ct.gains).map((g) => '<br>• ' + linkify(g.replace(/^[•・\-]\s*/, ''))).join('') + `</td></tr></table></td></tr>` : '') +
    `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td valign="middle" style="padding:0 0 8px">${btn}</td></tr></table></td></tr>` +
    (E.hasNotes(lines(ct.notes)) ? `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:15px;font-weight:bold;color:${NAVY}">報名須知</td></tr>` +
      `<tr><td style="padding:6px 0 0;font-family:${FONT};font-size:14px;line-height:1.8;color:#3d4660">` + E.notes(lines(ct.notes).map((x) => linkify(x.replace(/^[•・\-※]\s*/, '')))) + `</td></tr>` : '') +
    (ct.closing ? `<tr><td style="padding:18px 0 0;font-family:${FONT};font-size:15px;line-height:1.8;color:#1f2a44">${linkify(ct.closing)}</td></tr>` : '') +
    `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">—<br>教學部 師資培育中心</td></tr>` +
    `<tr><td style="padding:14px 0 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">${ct.footnote ? linkify(ct.footnote) + '<br>' : ''}※ 按「立即報名」不用再輸入員工代號（限本人使用，請勿轉寄）。名額有限，額滿後依序候補。</td></tr></table></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">此信由課程報名系統自動寄出。</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

// 講師課前確認：與開課通知同一套海報風格（深藍標題區、金色課名、資訊卡、橘色按鈕）
// 開頭、補充、結尾可由承辦人在預覽框直接修改（courses.lec_mail）；講師姓名、授課資訊、專屬連結固定
function renderLecPrep(d: MailData, links: Links, opts: { test?: boolean; editable?: boolean }): { subject: string; html: string } {
  const subject = (opts.test ? '【測試】' : '') + subjectOf(d);
  const NAVY = '#12306b', NAVY2 = '#1d4f96', GOLD = '#ffc94a', ORANGE = '#f0861a';
  const lm = d.lecMail || {}, ed = !!opts.editable, def = lecDefaults(d.course.title);
  const txt = (x: string) => esc(x).replace(/\n/g, '<br>');
  const wrap = (k: string, h: string, tag = 'span', st = '') => ed ? `<${tag} data-edit="${k}"${st ? ` style="${st}"` : ''}>${h}</${tag}>` : h;
  const leadHtml = lm.lead ? txt(lm.lead) : `感謝您擔任「${esc(d.course.title)}」講師。為了讓課程順利進行，請在上課前填寫<b style="color:#ffffff">講師課前確認</b>（學員課前準備、教學設備與講義等），約 5 分鐘。您的授課資訊如下：`;
  const row = (icon: string, html: string, big = false) =>
    `<tr><td width="44" valign="top" style="padding:${big ? '14px' : '10px'} 0 ${big ? '12px' : '10px'} 18px;font-size:${big ? '24px' : '19px'};line-height:1.2">${icon}</td>` +
    `<td style="padding:${big ? '14px' : '10px'} 18px ${big ? '12px' : '10px'} 8px;font-family:${FONT};font-size:${big ? '22px' : '15px'};font-weight:bold;line-height:1.55;color:#1f2a44;border-bottom:1px solid #e8ecf4">${html}</td></tr>`;
  const sessions = d.sessions.length ? d.sessions : [{}];
  const rows: string[] = [sessions.map((x, i) => row(i === 0 ? '📅' : '&nbsp;',
    `<b style="color:${NAVY}">${esc(dateText(x.date))}</b>${timeText(x) ? `　<b style="color:${NAVY}">${esc(timeText(x))}</b>` : ''}` +
    (x.title && x.title !== d.course.title ? `<br><span style="font-size:14px;font-weight:bold;color:#55607a">${esc(x.title)}</span>` : ''), true)).join('')];
  const venue = venueOf(d);
  if (venue) rows.push(row('📍', `地點：${esc(venue)}`));
  const h = d.course.cert_hours;
  if (h !== null && h !== undefined && String(h) !== '' && Number(h) > 0) rows.push(row('🏅', `認證時數：${esc(Number(h))} 小時${d.course.cert_item ? '（' + esc(d.course.cert_item) + '）' : ''}`));
  rows.push(row('📝', '講師課前確認：約 5 分鐘，請於上課前填寫；填寫後仍可修改'));
  const boxSt = `margin:0;font-family:${FONT};font-size:16px;line-height:1.7;color:#3a2a10`;
  const extra = ed || lm.extra
    ? `<tr><td style="padding:0 0 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:12px">` +
      `<tr><td style="border-left:5px solid ${ORANGE};border-radius:12px;padding:12px 16px;font-family:${FONT};font-size:16px;line-height:1.7;color:#3a2a10">` +
      (ed ? `<p data-edit="extra" data-ph="（可在這裡補充，例如：請於 12/15 前填寫，謝謝！）" style="${boxSt}">${txt(lm.extra || '')}</p>` : `<b>📌 </b>${txt(lm.extra || '')}`) +
      `</td></tr></table></td></tr>` : '';
  const btn = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${ORANGE}" style="background:${ORANGE};border-radius:999px">` +
    `<a href="${esc(links.lecturer || links.course)}" target="_blank" style="display:block;text-align:center;padding:15px 34px;font-family:${FONT};font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;white-space:nowrap">📝 開啟講師專區填寫 ›</a></td></tr></table>`;
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light only}` +
    (ed ? `[data-edit]{outline:2px dashed #7aa7d6;outline-offset:3px;border-radius:4px;cursor:text;display:inline-block;min-width:60%}[data-edit]:focus{outline:2px solid #ffc94a}p[data-edit]{display:block}[data-edit]:empty:before{content:attr(data-ph);color:#8a7a5a}` : '') +
    `</style></head>` +
    `<body style="margin:0;padding:0;background:#eef2f8">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f8" style="background:#eef2f8"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">這是測試信，只寄給承辦人；講師收到的信內容相同（連結為該講師的專屬連結，請勿轉寄）。</td></tr></table></td></tr>` : '') +
    `<tr><td bgcolor="${NAVY}" style="background:${NAVY};background-image:linear-gradient(135deg,${NAVY} 0%,${NAVY2} 100%);border-radius:18px 18px 0 0;padding:24px 28px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GOLD}" style="background:${GOLD};border-radius:999px;padding:5px 16px;font-family:${FONT};font-size:14px;font-weight:bold;color:#3a2600;white-space:nowrap">${d.remind ? '🔔 填寫提醒' : '📋 講師課前確認'}</td>` +
    `<td style="padding:0 0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:bold;color:${GOLD}">${esc(d.course.title)}</td></tr></table>` +
    `<p style="margin:14px 0 2px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#ffffff">${esc(d.name)} 老師您好：</p>` +
    (d.remind ? `<p style="margin:0 0 4px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:${GOLD}">提醒您，課程即將開始，目前還沒有收到您的講師課前確認。</p>` : '') +
    `<p style="margin:0;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#e6eeff">${wrap('lead', leadHtml)}</p></td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 18px 18px;padding:22px 24px 22px;border:1px solid #dfe5f0;border-top:0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` + extra +
    `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbfcff" style="background:#fbfcff;border:1px solid #dfe5f0;border-radius:14px">${rows.join('')}</table></td></tr>` +
    `<tr><td style="padding:0 0 8px">${btn}</td></tr>` +
    `<tr><td style="padding:14px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">${wrap('note', txt(lm.note || def.note))}</td></tr>` +
    `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">—<br>教學部 師資培育中心</td></tr></table></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">此信由課程報名系統自動寄出。</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

// 報名確認信（課前確認信「範例二」）：海報風格；內容來自 courses.confirm_mail，沒有設定的課用預設文字
// 報名確認信配色：同時段有其他課程時換色區分（標題區主色、課名金色、按鈕色、信件底色）
export const CONFIRM_THEMES: Record<string, { label: string; main: string; main2: string; gold: string; btn: string; bg: string }> = {
  navy: { label: '藍', main: '#1f4a8f', main2: '#3567b5', gold: '#ffd166', btn: '#f0861a', bg: '#f0f4fa' },
  teal: { label: '綠', main: '#17635f', main2: '#2a8a83', gold: '#ffd97a', btn: '#e8742a', bg: '#edf6f4' },
  purple: { label: '紫', main: '#4f3d8f', main2: '#7059bd', gold: '#ffd97a', btn: '#e8742a', bg: '#f3f1fa' },
  wine: { label: '紅', main: '#8a2f45', main2: '#b0465f', gold: '#ffdc8a', btn: '#1f7a6b', bg: '#f9f0f2' },
};
// 沒指定配色的課：依課程代碼輪替，讓同時段的課自然錯開
export function confirmTheme(d: MailData): string {
  const c: any = (d.course as any).confirm_mail || {};
  if (c.theme && CONFIRM_THEMES[c.theme]) return c.theme;
  // 依課程流水號輪替（001 藍、002 綠、003 紫、004 紅、005 藍…），相鄰開設的課顏色不同
  const keys = Object.keys(CONFIRM_THEMES), id = String(d.course.course_id || ''), m = id.match(/(\d+)$/);
  if (m) return keys[(Math.max(1, Number(m[1])) - 1) % keys.length];
  let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return keys[h % keys.length];
}
export function confirmContent(d: MailData): { theme: string; subject: string; lead: string; checkin: string; prep: string; line_text: string; line_url: string; line_qr: string; notes: string } {
  const c: any = (d.course as any).confirm_mail || {};
  return {
    theme: confirmTheme(d),
    subject: String(c.subject || ''), lead: String(c.lead || '您已完成報名！以下是上課資訊，請準時出席。'),
    checkin: String(c.checkin || ''), prep: String(c.prep || ''), line_text: String(c.line_text || ''),
    line_url: String(c.line_url || ''), line_qr: String(c.line_qr || ''),
    notes: String(c.notes || '若確定無法出席，請提早到「查看或取消報名」取消，把名額留給其他同仁。'),
  };
}
function renderConfirm(d: MailData, links: Links, opts: RenderOpts): { subject: string; html: string } {
  const ct = confirmContent(d), ed = !!opts.editable, E = editor(d, opts);
  const th = CONFIRM_THEMES[ct.theme] || CONFIRM_THEMES.navy;
  const NAVY = th.main, NAVY2 = th.main2, GOLD = th.gold, ORANGE = th.btn, BG = th.bg;
  const subject = (opts.test ? '【測試】' : '') + E.subject(ct.subject || `【報名確認】${d.course.title} 上課通知`);
  const txt = (x: string) => esc(x).replace(/\n/g, '<br>');
  const edit = (k: string, h: string, ph: string, tag = 'span', st = '') => ed
    ? `<${tag} data-edit="${k}" data-ph="${esc(ph)}"${st ? ` style="${st}"` : ''}>${h}</${tag}>` : h;
  const lines = (v: string) => v.split('\n').map((x) => x.trim()).filter(Boolean);
  const row = (icon: string, html: string, big = false, last = false) =>
    `<tr><td width="44" valign="top" style="padding:${big ? '14px' : '10px'} 0 ${big ? '12px' : '10px'} 18px;font-size:${big ? '24px' : '19px'};line-height:1.2">${icon}</td>` +
    `<td style="padding:${big ? '14px' : '10px'} 18px ${big ? '12px' : '10px'} 8px;font-family:${FONT};font-size:${big ? '22px' : '15px'};font-weight:bold;line-height:1.6;color:#1f2a44;${last ? '' : 'border-bottom:1px solid #e8ecf4'}">${html}</td></tr>`;
  const sessions = d.sessions.length ? d.sessions : [{}];
  const rows: string[] = [sessions.map((x, i) => row(i === 0 ? '📅' : '&nbsp;',
    `<b style="color:${NAVY}">${esc(dateText(x.date))}</b>${timeText(x) ? `　<b style="color:${NAVY}">${esc(timeText(x))}</b>` : ''}` +
    (x.title && x.title !== d.course.title ? `<br><span style="font-size:14px;color:#55607a">${esc(x.title)}</span>` : ''), true)).join('')];
  if (ct.checkin || ed) rows.push(row('🕗', '報到時間：' + edit('checkin', txt(ct.checkin), '（例：08:00 起報到）')));
  const venue = venueOf(d);
  if (venue) rows.push(row('📍', `地點：${esc(venue)}`));
  const h = d.course.cert_hours;
  if (h !== null && h !== undefined && String(h) !== '' && Number(h) > 0) rows.push(row('🏅', `認證時數：${esc(Number(h))} 小時${d.course.cert_item ? '（' + esc(d.course.cert_item) + '）' : ''}`));
  const desc = String((d.course as any).description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
  if (desc) rows.push(row('📖', '課程說明：' + txt(desc)));
  rows.push(...E.fields((ic, h) => row(ic, h)));
  // 最後一列不畫底線
  rows[rows.length - 1] = rows[rows.length - 1].replace(';border-bottom:1px solid #e8ecf4', '');
  // 課前準備：每行「圖示 標題｜說明」
  const prepRows = lines(ct.prep).map((ln, i, a) => {
    const m = ln.match(/^(\S{1,3})\s+(.+)$/u), isIcon = m && !/[\p{L}\p{N}]/u.test(m[1]);
    const rest = isIcon ? m![2] : ln, [title, ...more] = rest.split(/[｜|]/), descr = more.join('｜').trim();
    const bd = i < a.length - 1 ? 'border-bottom:1px solid #f3e4bf;' : '';
    return `<tr><td width="34" valign="top" style="${bd}padding:10px 0 10px 12px;font-size:17px">${isIcon ? m![1] : '•'}</td>` +
      `<td width="130" valign="top" style="${bd}padding:10px 8px;font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.6;color:#3a2a10">${esc(title.trim())}</td>` +
      `<td valign="top" style="${bd}padding:10px 12px 10px 0;font-family:${FONT};font-size:15px;line-height:1.6;color:#3a2a10">${esc(descr)}</td></tr>`;
  }).join('');
  const prep = ct.prep || ed ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:14px"><tr><td style="padding:14px 16px">` +
    `<div style="font-family:${FONT};font-size:16px;font-weight:bold;color:#3a2a10;margin:0 0 8px">🧳 課前準備（請在上課前完成）</div>` +
    (ed ? `<div data-edit="prep" data-ph="（每行一項：圖示 標題｜說明，例：💻 攜帶筆電｜可連網、已充飽電）" style="display:block;background:#ffffff;border-radius:10px;padding:10px 12px;font-family:${FONT};font-size:15px;line-height:1.8;color:#3a2a10;white-space:pre-line">${esc(ct.prep)}</div>`
      : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:10px">${prepRows}</table>`) +
    `</td></tr></table></td></tr>` : '';
  const lineOn = ct.line_text || ct.line_url || ct.line_qr || ed;
  const line = lineOn ? `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border:1px solid #dfe5f0;border-radius:14px"><tr><td style="padding:12px 16px">` +
    `<div style="font-family:${FONT};font-size:15px;font-weight:bold;color:${NAVY};margin:0 0 8px">💬 AI 共學 LINE 群組</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
    (ct.line_qr ? `<td width="132" valign="top" style="padding:0 14px 0 0"><img src="${esc(ct.line_qr)}" width="120" height="120" alt="LINE 群組 QR Code" style="display:block;width:120px;height:120px;border-radius:8px"></td>`
      : ed ? `<td width="132" valign="top" style="padding:0 14px 0 0"><div style="width:120px;height:120px;border-radius:8px;background:#f1f4fa;border:1px dashed #9fb3d6;font-family:${FONT};font-size:12px;color:#55607a;text-align:center;line-height:1.5;padding-top:38px;box-sizing:border-box">QR Code<br>（在左側填圖片網址）</div></td>` : '') +
    `<td valign="top" style="font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.7;color:#1f2a44">${edit('line_text', txt(ct.line_text), '（LINE 群組說明）', 'div', 'display:block')}` +
    (ct.line_url ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px"><tr><td bgcolor="#06c755" style="background:#06c755;border-radius:999px"><a href="${esc(ct.line_url)}" target="_blank" style="display:inline-block;padding:7px 18px;font-family:${FONT};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px">加入 LINE 群組 ›</a></td></tr></table>` : '') +
    `</td></tr></table></td></tr></table></td></tr>` : '';
  const btn = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${ORANGE}" style="background:${ORANGE};border-radius:999px">` +
    `<a href="${esc(links.my)}" target="_blank" style="display:block;text-align:center;padding:15px 34px;font-family:${FONT};font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;white-space:nowrap">📋 查看或取消報名 ›</a></td></tr></table>` +
    (links.ics ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:10px auto 0"><tr><td style="border:1.5px solid ${NAVY};border-radius:999px"><a href="${esc(links.ics)}" target="_blank" style="display:inline-block;padding:8px 20px;font-family:${FONT};font-size:15px;font-weight:bold;color:${NAVY};text-decoration:none">📆 加入行事曆</a></td></tr></table>` : '');
  const notes = ed ? `<div data-edit="notes" data-ph="（每行一點）" style="display:block;white-space:pre-line">${esc(ct.notes)}</div>`
    : E.notes(lines(ct.notes).map((x) => linkify(x.replace(/^[•・\-]\s*/, ''))));
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light only}` +
    (ed ? `[data-edit]{outline:2px dashed #7aa7d6;outline-offset:3px;border-radius:4px;cursor:text;display:inline-block;min-width:60%}[data-edit]:focus{outline:2px solid #ffc94a}[data-edit]:empty:before{content:attr(data-ph);color:#8a7a5a}` : E.css) +
    `</style></head><body style="margin:0;padding:0;background:${BG}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG}" style="background:${BG}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">這是測試信，只寄給承辦人；學員收到的信內容相同（姓名換成本人，按鈕可查看自己的報名）。</td></tr></table></td></tr>` : '') +
    `<tr><td bgcolor="${NAVY}" style="background:${NAVY};background-image:linear-gradient(135deg,${NAVY} 0%,${NAVY2} 100%);border-radius:18px 18px 0 0;padding:24px 28px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GOLD}" style="background:${GOLD};border-radius:999px;padding:5px 16px;font-family:${FONT};font-size:14px;font-weight:bold;color:#3a2600;white-space:nowrap">✅ 報名確認</td>` +
    `<td style="padding:0 0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:bold;color:${GOLD}">${esc(d.course.title)}</td></tr></table>` +
    `<p style="margin:14px 0 2px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#ffffff">${esc(d.name)} 您好：</p>` +
    `<p style="margin:0;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#e6eeff">${ed ? edit('lead', txt(ct.lead), '（開頭說明）') : E.lead(txt(ct.lead))}</p></td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 18px 18px;padding:22px 24px 22px;border:1px solid #dfe5f0;border-top:0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbfcff" style="background:#fbfcff;border:1px solid #dfe5f0;border-radius:14px">${rows.join('')}</table></td></tr>` +
    prep + line +
    `<tr><td style="padding:0 0 8px">${btn}</td></tr>` +
    (ct.notes || ed || E.on || d.edit?.notes ? `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:15px;font-weight:bold;color:${NAVY}">上課須知</td></tr>` +
      `<tr><td style="padding:6px 0 0;font-family:${FONT};font-size:14px;font-weight:bold;line-height:1.8;color:#3d4660">${notes}</td></tr>` : '') +
    `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">—<br>教學部 師資培育中心</td></tr></table></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">此信由課程報名系統自動寄出。${/[?&]tok=/.test(links.my) ? '「查看或取消報名」3 天內點開免登入，限本人使用，請勿轉寄。' : ''}</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

// 課前確認單（出席確認）：與報名確認信同一套海報配色；兩顆按鈕直接帶入「會出席／無法出席」
export function renderPreconfirm(d: MailData, links: Links, opts: RenderOpts): { subject: string; html: string } {
  const ct = confirmContent(d), th = CONFIRM_THEMES[ct.theme] || CONFIRM_THEMES.navy, E = editor(d, opts);
  const MAIN = th.main, MAIN2 = th.main2, GOLD = th.gold, BTN = th.btn, BG = th.bg;
  const pre: any = (d.course as any).pre || {}, remind = !!d.remind;
  const due = String((remind ? pre.due2_txt : pre.due_txt) || ''), autoWl = !!pre.auto_wl, remindOn = pre.remind !== false;
  const s0 = d.sessions[0] || {};
  const firstDay = s0.date ? dateText(s0.date) : '';
  const subject = (opts.test ? '【測試】' : '') + E.subject((remind ? '【提醒回覆】' : '【出席確認】') + d.course.title + (firstDay ? ` ${firstDay}` : '') + ' 請回覆是否出席');
  const hl = (x: string) => `<span style="background:#fff1b8;color:#3a2600;padding:0 4px;border-radius:4px">${esc(x)}</span>`;
  const lead = remind
    ? `目前還沒有收到您的出席回覆。請在 ${hl(due)} 前按下方按鈕回覆，這是最後一次提醒，約 10 秒。`
    : `課程${firstDay ? '將於 ' + esc(firstDay) + ' ' : '即將'}上課。為了準備座位與講義，請${due ? '在 ' + hl(due) + ' 前' : '儘早'}回覆是否出席，按下方按鈕即可，約 10 秒。`;
  const row = (icon: string, html: string, big = false, last = false) =>
    `<tr><td width="44" valign="top" style="padding:${big ? '14px' : '10px'} 0 ${big ? '12px' : '10px'} 18px;font-size:${big ? '24px' : '19px'};line-height:1.2">${icon}</td>` +
    `<td style="padding:${big ? '14px' : '10px'} 18px ${big ? '12px' : '10px'} 8px;font-family:${FONT};font-size:${big ? '22px' : '15px'};font-weight:bold;line-height:1.6;color:#1f2a44;${last ? '' : 'border-bottom:1px solid #e8ecf4'}">${html}</td></tr>`;
  const sessions = d.sessions.length ? d.sessions : [{}];
  const rows: string[] = [sessions.map((x, i) => row(i === 0 ? '📅' : '&nbsp;',
    `<b style="color:${MAIN}">${esc(dateText(x.date))}</b>${timeText(x) ? `　<b style="color:${MAIN}">${esc(timeText(x))}</b>` : ''}` +
    (x.title && x.title !== d.course.title ? `<br><span style="font-size:14px;color:#55607a">${esc(x.title)}</span>` : ''), true)).join('')];
  if (ct.checkin) rows.push(row('🕗', '報到時間：' + esc(ct.checkin)));
  const venue = venueOf(d);
  if (venue) rows.push(row('📍', `地點：${esc(venue)}`));
  const lecs = (Array.isArray(pre.lecturers) ? pre.lecturers : []).filter((l: any) => l && l.name);
  if (lecs.length) rows.push(row('👩‍🏫', `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td valign="top" style="font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.6;color:#1f2a44;white-space:nowrap;padding-right:2px">講師：</td><td style="font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.6;color:#1f2a44">` +
    lecs.map((l: any) => esc(l.name) + (l.title ? ` <span style="font-weight:normal;color:#55607a">${esc(l.title)}</span>` : '') + (l.unit && String(l.title || '').indexOf(l.unit) < 0 ? `<span style="font-weight:normal;color:#55607a">（${esc(l.unit)}）</span>` : '')).join('<br>') + `</td></tr></table>`));
  rows.push(...E.fields((ic, h) => row(ic, h)));
  rows[rows.length - 1] = rows[rows.length - 1].replace(';border-bottom:1px solid #e8ecf4', '');
  const base = links.preconfirm || links.my, join = base.indexOf('?') >= 0 ? '&' : '?';
  const btns = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${BTN}" style="background:${BTN};border-radius:999px">` +
    `<a href="${esc(base + join + 'a=yes')}" target="_blank" style="display:block;text-align:center;padding:15px 34px;font-family:${FONT};font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px">✅ 我會出席 ›</a></td></tr></table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px"><tr><td align="center" bgcolor="#ffffff" style="background:#ffffff;border:1.5px solid #d9a3a3;border-radius:999px">` +
    `<a href="${esc(base + join + 'a=no')}" target="_blank" style="display:block;text-align:center;padding:12px 34px;font-family:${FONT};font-size:17px;font-weight:bold;color:#a32d2d;text-decoration:none;border-radius:999px">無法出席 ›</a></td></tr></table>` +
    `<div style="margin-top:8px;font-family:${FONT};font-size:13px;font-weight:bold;color:#55607a;text-align:center">按下按鈕會開啟回覆頁確認，不用再輸入員工代號；回覆期限前都可以修改。</div>`;
  const prepRows = ct.prep.split('\n').map((x) => x.trim()).filter(Boolean).map((ln, i, a) => {
    const m = ln.match(/^(\S{1,3})\s+(.+)$/u), isIcon = m && !/[\p{L}\p{N}]/u.test(m[1]);
    const rest = isIcon ? m![2] : ln, [title, ...more] = rest.split(/[｜|]/), dsc = more.join('｜').trim();
    const bd = i < a.length - 1 ? 'border-bottom:1px solid #f3e4bf;' : '';
    return `<tr><td width="34" valign="top" style="${bd}padding:10px 0 10px 12px;font-size:17px;line-height:1.5">${isIcon ? m![1] : '•'}</td>` +
      `<td width="120" valign="top" style="${bd}padding:10px 8px;font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.6;color:#3a2a10">${esc(title.trim())}</td>` +
      `<td valign="top" style="${bd}padding:10px 12px 10px 0;font-family:${FONT};font-size:15px;line-height:1.6;color:#3a2a10">${esc(dsc)}</td></tr>`;
  }).join('');
  const prep = prepRows ? `<tr><td style="padding:18px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:14px"><tr><td style="padding:14px 16px">` +
    `<div style="font-family:${FONT};font-size:16px;font-weight:bold;color:#3a2a10;margin:0 0 8px">🧳 上課前提醒</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:10px">${prepRows}</table></td></tr></table></td></tr>` : '';
  const line = ct.line_url || ct.line_qr ? `<tr><td style="padding:18px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border:1px solid #dfe5f0;border-radius:14px"><tr><td style="padding:12px 16px">` +
    `<div style="font-family:${FONT};font-size:15px;font-weight:bold;color:${MAIN};margin:0 0 8px">💬 AI 共學 LINE 群組</div>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
    (ct.line_qr ? `<td width="132" valign="top" style="padding:0 14px 0 0"><img src="${esc(ct.line_qr)}" width="120" height="120" alt="LINE 群組 QR Code" style="display:block;width:120px;height:120px;border-radius:8px"></td>` : '') +
    `<td valign="middle" style="font-family:${FONT};font-size:15px;font-weight:bold;line-height:1.7;color:#1f2a44">還沒加入嗎？用手機掃描 QR Code，或按下方按鈕加入，課前就能先交流問題。` +
    (ct.line_url ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px"><tr><td bgcolor="#06c755" style="background:#06c755;border-radius:999px"><a href="${esc(ct.line_url)}" target="_blank" style="display:inline-block;padding:7px 18px;font-family:${FONT};font-size:14px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px">加入 LINE 群組 ›</a></td></tr></table>` : '') +
    `</td></tr></table></td></tr></table></td></tr>` : '';
  const notes = E.notes([
    autoWl ? '選「無法出席」送出後，系統會取消您的報名，名額自動轉給候補的同仁。' : '選「無法出席」後，承辦人會協助取消報名，並把名額通知候補的同仁。',
    !remind && remindOn ? '期限前未回覆，系統會再寄一次提醒，最後回覆期限為隔日 17:00。' : '',
    '如有問題，請聯絡教學部 師資培育中心（分機 122348）。',
  ].filter(Boolean));
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light only}${E.css}</style></head><body style="margin:0;padding:0;background:${BG}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG}" style="background:${BG}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">這是測試信，只寄給承辦人；學員收到的信內容相同（姓名換成本人，按鈕會直接登記本人的回覆）。測試信的按鈕需要輸入員工代號與姓名。</td></tr></table></td></tr>` : '') +
    `<tr><td bgcolor="${MAIN}" style="background:${MAIN};background-image:linear-gradient(135deg,${MAIN} 0%,${MAIN2} 100%);border-radius:18px 18px 0 0;padding:24px 28px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${GOLD}" style="background:${GOLD};border-radius:999px;padding:5px 16px;font-family:${FONT};font-size:14px;font-weight:bold;color:#3a2600;white-space:nowrap">${remind ? '⏰ 提醒回覆' : '🙋 出席確認'}</td>` +
    `<td style="padding:0 0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:bold;color:${GOLD}">${esc(d.course.title)}</td></tr></table>` +
    `<p style="margin:14px 0 2px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#ffffff">${esc(d.name)} 您好：</p>` +
    `<p style="margin:0;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#e8f6f3">${E.lead(lead)}</p></td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 18px 18px;padding:22px 24px;border:1px solid #dfe5f0;border-top:0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` +
    `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbfcff" style="background:#fbfcff;border:1px solid #dfe5f0;border-radius:14px">${rows.join('')}</table></td></tr>` +
    `<tr><td>${btns}</td></tr>` + prep + line +
    `<tr><td style="padding:18px 0 0;font-family:${FONT};font-size:15px;font-weight:bold;color:${MAIN}">回覆須知</td></tr>` +
    `<tr><td style="padding:4px 0 0;font-family:${FONT};font-size:14px;font-weight:bold;line-height:1.8;color:#3d4660">${notes}</td></tr>` +
    `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">—<br>教學部 師資培育中心　分機 122348</td></tr></table></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">此信由課程報名系統自動寄出。${/[?&]tok=/.test(base) ? '按鈕連結 3 天內點開免登入，限本人使用，請勿轉寄。' : ''}</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

// 報名成功／轉正取信：這門課專用的提醒（例：課前線上課程連結）
function regNote(d: MailData): string {
  const n = String(((d.course as any).mail_content || {}).reg_ok_note || '').trim();
  if (!n) return '';
  return `</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fff6e0" style="background:#fff6e0;border-radius:12px;margin:0 0 16px"><tr><td style="padding:12px 16px;font-family:${FONT};font-size:16px;line-height:1.7;color:#3a2a10">📌 ${linkify(n)}</td></tr></table><p style="margin:0">`;
}


/* ---------- 共用版型（同「上課通知信」）：彩色標題區＋資訊卡＋主要按鈕＋說明＋署名 ---------- */
function strip(h: string): string {
  return h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
// 一次性修改：compose＝寄信頁的可修改預覽（黃色虛線可以直接改）
export function editor(d: MailData, opts: RenderOpts) {
  const e: MailEdit = d.edit || {}, on = !!opts.compose;
  const noteLines = (def: string[]) => e.notes ? e.notes.split('\n').map((x) => x.replace(/^[•・\-]\s*/, '').trim()).filter(Boolean).map((x) => linkify(x)) : def;
  return {
    on,
    subject: (def: string) => e.subject || def,
    lead: (def: string) => { const h = e.lead ? linkify(e.lead) : def; return on ? `<span data-edit="lead">${h}</span>` : h; },
    notes: (def: string[]) => {
      const ls = noteLines(def);
      return on ? `<div data-edit="notes" style="display:block;white-space:pre-line">${esc(ls.map((x) => '• ' + strip(x)).join('\n'))}</div>` : ls.map((x) => '• ' + x).join('<br>');
    },
    hasNotes: (def: string[]) => on || noteLines(def).length > 0,
    fields: (row: (icon: string, html: string) => string) => (e.fields || []).map((f, i) => row(esc(f.icon || '📌'),
      on ? `<span data-edit="f${i}l">${esc(f.label || '')}</span>：<span data-edit="f${i}t">${linkify(f.text || '')}</span>`
         : `${esc(f.label || '')}${f.label ? '：' : ''}${linkify(f.text || '')}`)),
    css: on ? `[data-edit]{outline:2px dashed #e2b864;outline-offset:2px;background:#fff6dc;color:#3a2a10;border-radius:4px;cursor:text}[data-edit]:focus{outline:2px solid #e8742a;background:#fffaf0}[data-edit]:empty:before{content:'（點這裡輸入）';color:#a08a5a}` : '',
  };
}
function themeOf(d: MailData) { return CONFIRM_THEMES[confirmTheme(d)] || CONFIRM_THEMES.navy; }
function prow(icon: string, html: string, big = false): string {
  return `<tr><td width="44" valign="top" style="padding:${big ? '14px' : '10px'} 0 ${big ? '12px' : '10px'} 18px;font-size:${big ? '24px' : '19px'};line-height:1.2">${icon}</td>` +
    `<td style="padding:${big ? '14px' : '10px'} 18px ${big ? '12px' : '10px'} 8px;font-family:${FONT};font-size:${big ? '22px' : '15px'};font-weight:bold;line-height:1.6;color:#1f2a44;border-bottom:1px solid #e8ecf4">${html}</td></tr>`;
}
function dateRows(d: MailData, MAIN: string): string {
  const sessions = d.sessions.length ? d.sessions : [{}];
  return sessions.map((x: Session, i: number) => prow(i === 0 ? '📅' : '&nbsp;',
    `<b style="color:${MAIN}">${esc(dateText(x.date))}</b>${timeText(x) ? `　<b style="color:${MAIN}">${esc(timeText(x))}</b>` : ''}` +
    (x.title && x.title !== d.course.title ? `<br><span style="font-size:14px;color:#55607a;font-weight:normal">${esc(x.title)}</span>` : '') +
    (x.venue && x.venue !== d.course.venue ? `<br><span style="font-size:14px;color:#55607a;font-weight:normal">地點：${esc(x.venue)}</span>` : ''), true)).join('');
}
function venueRow(d: MailData): string { const v = venueOf(d); return v ? prow('📍', `地點：${esc(v)}`) : ''; }
function certRow(d: MailData): string {
  const h = d.course.cert_hours;
  return h !== null && h !== undefined && String(h) !== '' && Number(h) > 0 ? prow('🏅', `認證時數：${esc(Number(h))} 小時${d.course.cert_item ? '（' + esc(d.course.cert_item) + '）' : ''}`) : '';
}
function infoCard(rows: string): string {
  if (!rows) return '';
  const last = rows.lastIndexOf(';border-bottom:1px solid #e8ecf4');
  const r = last >= 0 ? rows.slice(0, last) + rows.slice(last + ';border-bottom:1px solid #e8ecf4'.length) : rows;
  return `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbfcff" style="background:#fbfcff;border:1px solid #dfe5f0;border-radius:14px">${r}</table></td></tr>`;
}
function bigBtn(href: string, label: string, color: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${color}" style="background:${color};border-radius:999px">` +
    `<a href="${esc(href)}" target="_blank" style="display:block;text-align:center;padding:15px 34px;font-family:${FONT};font-size:20px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;white-space:nowrap">${label}</a></td></tr></table>`;
}
function lineBtn(href: string, label: string, color: string): string {
  return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:10px auto 0"><tr><td style="border:1.5px solid ${color};border-radius:999px">` +
    `<a href="${esc(href)}" target="_blank" style="display:inline-block;padding:8px 20px;font-family:${FONT};font-size:15px;font-weight:bold;color:${color};text-decoration:none">${label}</a></td></tr></table>`;
}
function yesNo(base: string, color: string): string {
  const j = base.indexOf('?') >= 0 ? '&' : '?';
  return bigBtn(base + j + 'a=yes', '✅ 我會出席 ›', color) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px"><tr><td align="center" bgcolor="#ffffff" style="background:#ffffff;border:1.5px solid #d9a3a3;border-radius:999px">` +
    `<a href="${esc(base + j + 'a=no')}" target="_blank" style="display:block;text-align:center;padding:12px 34px;font-family:${FONT};font-size:17px;font-weight:bold;color:#a32d2d;text-decoration:none;border-radius:999px">無法出席 ›</a></td></tr></table>`;
}
function softBox(title: string, html: string, bg = '#fff6e0', fg = '#3a2a10'): string {
  return `<tr><td style="padding:0 0 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${bg}" style="background:${bg};border-radius:14px"><tr><td style="padding:14px 16px">` +
    (title ? `<div style="font-family:${FONT};font-size:16px;font-weight:bold;color:${fg};margin:0 0 8px">${title}</div>` : '') +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;border-radius:10px"><tr><td style="padding:10px 14px;font-family:${FONT};font-size:15px;line-height:1.8;color:${fg}">${html}</td></tr></table></td></tr></table></td></tr>`;
}
// 整封信的外框
function poster(d: MailData, opts: RenderOpts, x: { subject: string; tag: string; who?: string; lead: string; body: string; btns: string; notesTitle?: string; notes?: string; foot?: string; testNote?: string }): { subject: string; html: string } {
  const th = themeOf(d), E = editor(d, opts);
  const subject = (opts.test ? '【測試】' : '') + x.subject;
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>${esc(subject)}</title>` +
    `<style>:root{color-scheme:light only;supported-color-schemes:light only}${E.css}</style></head><body style="margin:0;padding:0;background:${th.bg}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${th.bg}" style="background:${th.bg}"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">${x.testNote || '這是測試信，只寄給承辦人；收件人收到的信內容相同（姓名換成本人，按鈕連結為本人專屬）。'}</td></tr></table></td></tr>` : '') +
    `<tr><td bgcolor="${th.main}" style="background:${th.main};background-image:linear-gradient(135deg,${th.main} 0%,${th.main2} 100%);border-radius:18px 18px 0 0;padding:24px 28px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${th.gold}" style="background:${th.gold};border-radius:999px;padding:5px 16px;font-family:${FONT};font-size:14px;font-weight:bold;color:#3a2600;white-space:nowrap">${x.tag}</td>` +
    `<td style="padding:0 0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:bold;color:${th.gold}">${esc(d.course.title)}</td></tr></table>` +
    `<p style="margin:14px 0 2px;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#ffffff">${x.who ?? esc(d.name) + ' 您好：'}</p>` +
    `<p style="margin:0;font-family:${FONT};font-size:16px;font-weight:bold;line-height:1.7;color:#eef4ff">${x.lead}</p></td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 18px 18px;padding:22px 24px 22px;border:1px solid #dfe5f0;border-top:0">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">` + x.body +
    (x.btns ? `<tr><td style="padding:0 0 8px">${x.btns}</td></tr>` : '') +
    (x.notes ? `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:15px;font-weight:bold;color:${th.main}">${x.notesTitle || '提醒'}</td></tr>` +
      `<tr><td style="padding:6px 0 0;font-family:${FONT};font-size:14px;font-weight:bold;line-height:1.8;color:#3d4660">${x.notes}</td></tr>` : '') +
    `<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#55607a">—<br>教學部 師資培育中心</td></tr></table></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#7a8499">此信由課程報名系統自動寄出。${x.foot || ''}</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}
function regNoteBox(d: MailData): string {
  const n = String(((d.course as any).mail_content || {}).reg_ok_note || '').trim();
  return n ? softBox('📌 課前提醒', linkify(n)) : '';
}
// 學員與講師的各種信（開課通知、上課通知信、出席確認、講師課前確認另有專用版面）
function renderPoster(d: MailData, links: Links, opts: RenderOpts): { subject: string; html: string } {
  const th = themeOf(d), E = editor(d, opts), M = th.main;
  const extra = E.fields(prow);
  const base = (more: string[] = []) => infoCard(dateRows(d, M) + venueRow(d) + certRow(d) + more.join('') + extra.join(''));
  const tokNote = /[?&]tok=/.test(links.my) ? '「查看或取消報名」3 天內點開免登入，限本人使用，請勿轉寄。' : '';
  const icsNote = links.ics && (d.kind === 'reg_ok' || d.kind === 'promoted') ? '信中也附上行事曆檔，在 Outlook 點開即可加入。' : '';
  const hl = (x: string) => `<b style="color:${th.gold}">${x}</b>`;
  const myBtn = bigBtn(links.my, '📋 查看或取消報名 ›', th.btn) + (links.ics ? lineBtn(links.ics, '📆 加入行事曆', M) : '');
  const subj = E.subject(subjectOf(d));
  const notes = (def: string[]) => E.hasNotes(def) ? E.notes(def) : '';
  switch (d.kind) {
    case 'reg_ok':
      return poster(d, opts, { subject: subj, tag: '✅ 報名成功', lead: E.lead('您已完成報名！上課資訊如下，上課前會再寄上課通知信與課前準備。'),
        body: base() + regNoteBox(d), btns: myBtn, notes: notes(['確定無法出席，請提早到「查看或取消報名」取消，把名額留給候補同仁。']), foot: icsNote + tokNote });
    case 'waitlist':
      return poster(d, opts, { subject: subj, tag: '🕒 候補登記', lead: E.lead(`名額已滿，您目前是${hl('候補第 ' + esc(d.waitlist_no ?? '–') + ' 位')}。有名額釋出時會依序遞補，並寄信通知您。`),
        body: base(), btns: bigBtn(links.my, '📋 查看或取消候補 ›', th.btn), notesTitle: '候補須知',
        notes: notes(['候補期間不需要做任何事。', '開課前 48 小時內不再自動遞補。', '確定不參加，請取消候補，讓後面的同仁遞補。']), foot: tokNote });
    case 'promoted': {
      const pre = !!links.preconfirm;
      return poster(d, opts, { subject: subj, tag: '🎉 候補轉正取', lead: E.lead(`有名額釋出，您已由候補${hl('轉為正取')}！` + (pre ? '請按下方按鈕回覆是否出席。' : '上課資訊如下：')),
        body: base() + regNoteBox(d), btns: pre ? yesNo(links.preconfirm!, th.btn) + (links.ics ? lineBtn(links.ics, '📆 加入行事曆', M) : '') : myBtn,
        notes: notes([pre ? '若無法出席，請按「無法出席」，報名會取消並把名額讓給下一位候補同仁；之後想參加需要重新報名。' : '若無法參加，請盡早取消，讓下一位候補同仁遞補。']), foot: icsNote + tokNote });
    }
    case 'cancelled': {
      // 三種取消方式（自行取消／回覆無法出席／承辦人取消或同意申請）用一致的說法，並都附上取消原因
      const rs = String(d.reason || ''), isReq = rs.indexOf('學員申請取消') === 0, isPre = !d.by_admin && rs.indexOf('無法出席') >= 0 && rs.indexOf('學員自行取消') !== 0;
      const why = rs && rs !== '承辦人取消' && rs !== '學員自行取消' ? rs.replace(/^學員(申請|自行)取消：/, '') : '';
      const lead = isReq ? '承辦人已同意您的取消申請，紀錄已保留。' : d.by_admin ? '承辦人已為您取消報名，紀錄已保留。'
        : isPre ? '您回覆無法出席，系統已為您取消報名，紀錄已保留。' : '您已取消報名，紀錄已保留。';
      return poster(d, opts, { subject: subj, tag: '取消報名', lead: E.lead(lead),
        body: infoCard(dateRows(d, M) + venueRow(d) + extra.join('')) + (why ? softBox('取消原因', esc(why), '#f3f1ee', '#3d3a36') : ''),
        btns: bigBtn(links.course, '🔎 查看課程 ›', M), notes: notes(['想再參加，可在報名截止前重新報名（依當時名額或候補）。', '如有疑問，請聯絡教學部 師資培育中心。']) });
    }
    case 'reminder': {
      const when = d.days === 0 ? '課程即將開始，現場還沒有看到您的簽到。' : d.days === 1 ? `提醒您${hl('明天')}就要上課了，請準時到場。` : `提醒您 ${hl(esc(d.days ?? 3) + ' 天後')}上課，請準時到場。`;
      return poster(d, opts, { subject: subj, tag: '🔔 上課提醒', lead: E.lead(when), body: base(), btns: myBtn,
        notes: notes(['請提前到場簽到；確定無法出席請盡早取消，把名額留給候補同仁。']), foot: tokNote });
    }
    case 'survey':
      return poster(d, opts, { subject: subj, tag: '📝 課後問卷', lead: E.lead(`感謝您參加！請在 ${hl(esc(d.due || ''))} 前填寫課後問卷，約 5 分鐘。`),
        body: infoCard(dateRows(d, M) + certRow(d) + extra.join('')), btns: links.survey ? bigBtn(links.survey, '📝 填寫課後問卷 ›', th.btn) : '',
        notesTitle: '說明', notes: notes(['您的回饋是課程改善與師資培育成效評估的重要依據。', '只有簽到這個單元的學員可以填寫；開啟後輸入員工代號與姓名即可。']) });
    case 'survey_nag':
      return poster(d, opts, { subject: subj, tag: '⏰ 問卷提醒', lead: E.lead(`課後問卷將於 ${hl(esc(d.due || ''))} 截止，尚未收到您的填答，請撥空填寫（約 5 分鐘）。`),
        body: infoCard(dateRows(d, M) + certRow(d) + extra.join('')), btns: links.survey ? bigBtn(links.survey, '📝 填寫課後問卷 ›', th.btn) : '',
        notesTitle: '說明', notes: notes(['若您已填寫，請忽略此信，謝謝！']) });
    case 'thanks':
      return poster(d, opts, { subject: subj, tag: '💐 感謝您', who: `${esc(d.name)} 老師您好：`, lead: E.lead('感謝您擔任本課程講師！學員回饋與出席統計已整理在講師專區，歡迎查看並留下回覆。'),
        body: extra.length ? infoCard(extra.join('')) : '', btns: links.lecturer ? bigBtn(links.lecturer, '📊 開啟講師專區 ›', M) : '', notesTitle: '說明',
        notes: notes(['講師專區連結為您專屬，請勿轉寄。']) });
    case 'preconfirm':  // 沒有出席確認設定的舊課程
      return poster(d, opts, { subject: subj, tag: '🙋 課前確認單', lead: E.lead('課程即將上課，請在上課前填寫課前確認單（確認是否出席與課前調查），約 1 分鐘。'),
        body: base(), btns: (links.preconfirm ? bigBtn(links.preconfirm, '📝 填寫課前確認單 ›', th.btn) : '') + lineBtn(links.my, '📋 查看或取消報名', M),
        notes: notes(['確定無法出席也請填寫，讓承辦人預先安排；已填過的話可以直接修改。']), foot: tokNote });
    case 'postpone': {
      const ch = d.change || {};
      const when = `${esc(dateText(ch.old_date || null))}${ch.old_start ? ' ' + esc(ch.old_start) + (ch.old_end ? '–' + esc(ch.old_end) : '') : ''}`;
      const rows = prow('📅', `原訂日期：<span style="text-decoration:line-through;color:#8a93a8">${when}</span>` +
          (ch.session_title && ch.session_title !== d.course.title ? `<br><span style="font-size:14px;color:#55607a;font-weight:normal">${esc(ch.session_title)}</span>` : ''), true) +
        prow('🗓️', `新日期：<b style="color:${M}">確定後另行通知</b>`) +
        ((E.on || (d.edit as any)?.reason || ch.reason) ? prow('💬', `延期原因：${E.on ? `<span data-edit="reason">${esc((d.edit as any)?.reason || ch.reason || '')}</span>` : esc((d.edit as any)?.reason || ch.reason || '')}`) : '') +
        prow('✅', d.waitlisted ? '報名資格：候補順序保留，不需要重新報名' : '報名資格：保留，不需要重新報名') +
        extra.join('');
      return poster(d, opts, { subject: subj, tag: '📅 延期通知',
        lead: E.lead(`原訂 ${hl(when)} 舉行的課程將延期舉行，${hl('當天請勿前往')}。新日期確定後會再寄信通知您。`),
        body: infoCard(rows),
        btns: (links.ack ? bigBtn(links.ack, '✅ 我已收到 ›', th.btn) : '') + lineBtn(links.my, '📋 查看我的報名', M),
        notesTitle: '說明',
        notes: notes(['原訂日期的上課提醒已停止寄送。', '若您已將原訂日期加入行事曆，請先刪除該行程。', '新日期確定後，會再寄送改期通知，屆時請您回覆是否能出席。', '請按「我已收到」讓我們知道您已收到這封通知。']) });
    }
    case 'notice':
    default: {
      const n = d.notice || { subject: '', body: '' }, e = d.edit || {};
      const title = e.ntitle ?? (n.raw ? '' : n.subject || ''), body = e.nbody ?? n.body ?? '';
      const tt = E.on ? `<span data-edit="ntitle">${esc(title)}</span>` : esc(title);
      const bb = E.on ? `<div data-edit="nbody" style="display:block;white-space:pre-line">${esc(body)}</div>` : linkify(body);
      const box = title || body || E.on ? softBox(title || E.on ? '📌 ' + tt : '', bb, '#e8f3f1', '#173f3c') : '';
      return poster(d, opts, { subject: E.subject(n.raw && n.subject ? n.subject : subjectOf(d)), tag: '📢 課程通知', lead: E.lead('以下是本課程的最新通知，請參考：'),
        body: box + base(), btns: (d as any).noReg ? '' : myBtn, notes: notes(['如有疑問，請聯絡教學部 師資培育中心。']), foot: tokNote });
    }
  }
}

export function render(d: MailData, links: Links, opts: RenderOpts = {}): { subject: string; html: string } {
  if (d.kind === 'invite') return renderInvite(d, links, opts);
  if (d.kind === 'lec_prep') return renderLecPrep(d, links, opts);
  if (d.kind === 'reg_confirm') return renderConfirm(d, links, opts);
  if (d.kind === 'preconfirm' && (d.course as any).pre) return renderPreconfirm(d, links, opts);
  return renderPoster(d, links, opts);
}
// 舊版（米色）樣式：保留給測試比對，不再使用
export function renderLegacy(d: MailData, links: Links, opts: RenderOpts = {}): { subject: string; html: string } {
  const t = `「${esc(d.course.title)}」`;
  let lead = '', note = '', showSchedule = true, extraHtml = '';
  const btns: string[] = [];
  switch (d.kind) {
    case 'reg_ok':
      lead = `您已完成${t}報名，上課資訊如下：`;
      lead += regNote(d);
      btns.push(button(links.my, '查看或取消報名', true));
      if (links.ics) btns.push(button(links.ics, '加入行事曆', false));
      note = '如確定無法出席，請提早到「我的報名」取消，把名額留給候補同仁。';
      break;
    case 'waitlist':
      lead = `${t}名額已滿，您目前為<b>候補第 ${esc(d.waitlist_no ?? '–')} 位</b>。有名額釋出時會依序遞補，並另行寄信通知您。`;
      btns.push(button(links.my, '查看或取消報名', true));
      note = '候補期間不需要做任何事；若已確定不參加，請取消候補，讓後面的同仁遞補。';
      break;
    case 'promoted':
      lead = `有名額釋出，您已由候補<b>轉為正取</b>${t}，上課資訊如下：`;
      lead += regNote(d);
      if (links.preconfirm) {
        // 開啟出席確認的課程：轉正信直接請學員回覆是否出席（與出席確認信同一份表單）
        const j = links.preconfirm.includes('?') ? '&' : '?';
        lead += '<br><br><b>請按下方按鈕回覆是否出席</b>，方便講師準備課程。';
        btns.push(button(links.preconfirm + j + 'a=yes', '✅ 我會出席', true));
        btns.push(button(links.preconfirm + j + 'a=no', '無法出席', false));
        if (links.ics) btns.push(button(links.ics, '加入行事曆', false));
        note = '若無法出席，請按「無法出席」，報名會取消並把名額讓給下一位候補同仁；之後想參加需要重新報名。';
      } else {
        btns.push(button(links.my, '查看或取消報名', true));
        if (links.ics) btns.push(button(links.ics, '加入行事曆', false));
        note = '若無法參加，請盡早取消，讓下一位候補同仁遞補。';
      }
      break;
    case 'cancelled':
      if (d.by_admin) {
        lead = `承辦人已為您取消${t}報名。` + (d.reason && d.reason !== '承辦人取消' ? `<br>原因：${esc(d.reason)}` : '');
        note = '如有疑問，請聯絡教學部 師資培育中心。';
      } else {
        lead = `您已取消${t}報名。`;
        note = '之後若想參加，名額允許時可再次報名。';
      }
      showSchedule = true;
      btns.push(button(links.course, '查看課程', false));
      break;
    case 'reminder':
      lead = (d.days === 0 ? `${t}<b>即將開始</b>，現場還沒有看到您的簽到` : d.days === 1 ? '提醒您<b>明天</b>就要上課了' : `提醒您 <b>${esc(d.days ?? 3)} 天後</b>上課`) + (d.days === 0 ? '。上課資訊如下：' : `，以下是${t}的上課資訊：`);
      btns.push(button(links.my, '查看或取消報名', true));
      if (links.ics) btns.push(button(links.ics, '加入行事曆', false));
      note = '請提前到場簽到；如確定無法出席，請盡早取消，把名額留給候補同仁。';
      break;
    case 'survey':
      lead = `感謝您參加${t}。請於 <b>${esc(d.due || '')}</b> 前填寫課後問卷，約需 5 分鐘。您的回饋是課程改善與師資培育成效評估的重要依據。`;
      if (links.survey) btns.push(button(links.survey, '填寫課後問卷', true));
      showSchedule = false;
      note = '只有簽到這個單元的學員可以填寫；開啟後輸入員工代號與姓名即可。';
      break;
    case 'survey_nag':
      lead = `${t}的課後問卷將於 <b>${esc(d.due || '')}</b> 截止，尚未收到您的填答，請撥空填寫（約 5 分鐘）。`;
      if (links.survey) btns.push(button(links.survey, '填寫課後問卷', true));
      showSchedule = false;
      note = '若您已填寫，請忽略此信，謝謝！';
      break;
    case 'preconfirm':
      lead = `${t}即將上課，請在上課前填寫<b>課前確認單</b>（確認是否出席與課前調查），約 1 分鐘。上課資訊如下：`;
      if (links.preconfirm) btns.push(button(links.preconfirm, '填寫課前確認單', true));
      btns.push(button(links.my, '查看或取消報名', false));
      note = '確定無法出席也請填寫，讓承辦人預先安排；已填過的話可以直接修改。';
      break;
    case 'lec_prep': {
      // 開頭、補充、結尾可由承辦人在預覽框直接修改（存在課程的 lec_mail）；講師姓名、授課資訊、專屬連結固定
      const lm = d.lecMail || {}, ed = !!opts.editable;
      const txt = (x: string) => esc(x).replace(/\n/g, '<br>');
      const wrap = (k: string, h: string, tag = 'span', st = '') => ed ? `<${tag} data-edit="${k}"${st ? ` style="${st}"` : ''}>${h}</${tag}>` : h;
      const def = lecDefaults(d.course.title);
      lead = (d.remind ? `提醒您，${t}即將上課，目前還沒有收到您的講師課前確認。` : '') +
        wrap('lead', lm.lead ? txt(lm.lead) : `感謝您擔任${t}講師。為了讓課程順利進行，請在上課前填寫<b>講師課前確認</b>（學員課前準備、教學設備與講義等），約 5 分鐘。您的授課資訊如下：`);
      if (links.lecturer) btns.push(button(links.lecturer, '開啟講師專區填寫', true));
      const box = `margin:16px 0 0;border-left:4px solid #2b6a9b;padding:4px 0 4px 14px;font-family:${FONT};font-size:16px;line-height:1.75;color:#2b2116`;
      if (ed) extraHtml = `<p data-edit="extra" data-ph="（可在這裡補充，例如：請於 12/15 前填寫，謝謝！）" style="${box}">${txt(lm.extra || '')}</p>`;
      else if (lm.extra) extraHtml = `<p style="${box}">${txt(lm.extra)}</p>`;
      note = wrap('note', txt(lm.note || def.note));
      break;
    }
    case 'thanks':
      lead = `感謝您擔任${t}講師。學員回饋與出席統計已整理在講師專區，歡迎查看並留下回覆。`;
      if (links.lecturer) btns.push(button(links.lecturer, '開啟講師專區', true));
      showSchedule = false;
      note = '講師專區連結為您專屬，請勿轉寄。';
      break;
    case 'invite': {
      const iv = d.invite || {};
      lead = iv.lead ? linkify(iv.lead)
        : iv.remind ? `${t}仍開放報名，目前還沒有收到您的報名。若有興趣，歡迎把握名額。上課資訊如下：`
        : `師資培育中心開設${t}，誠摯邀請您報名。上課資訊如下：`;
      if (iv.msg) lead += `</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td style="border-left:4px solid #a66a10;padding:4px 0 4px 14px;font-family:${FONT};font-size:16px;line-height:1.75;color:#2b2116">${linkify(iv.msg)}</td></tr></table><p style="margin:0">`;
      btns.push(button(links.course, '立即報名', true));
      note = '按「立即報名」不用再輸入員工代號（限本人使用，請勿轉寄）。名額有限，額滿後依序候補。';
      break;
    }
    case 'notice':
      if (d.notice?.raw) { // 承辦人自訂的完整信件：內文照填寫的寄出（已含稱呼與署名），不另加上課資訊
        lead = linkify(d.notice.body || ''); showSchedule = false;
        btns.push(button(links.my, '查看或取消報名', true));
        break;
      }
      lead = `以下是${t}的課程公告：</p>` +
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td style="border-left:4px solid #5b3fa8;padding:4px 0 4px 14px;font-family:${FONT};font-size:16px;line-height:1.75;color:#2b2116">` +
        `<b>${esc(d.notice?.subject || '')}</b><br>${linkify(d.notice?.body || '')}</td></tr></table><p style="margin:0 0 14px;font-family:${FONT};font-size:16px;line-height:1.75;color:#2b2116">上課資訊：`;
      btns.push(button(links.my, '查看或取消報名', true));
      note = '如有疑問，請聯絡教學部 師資培育中心。';
      break;
  }
  const [bg, fg] = BADGE[d.kind];
  const subject = (opts.test ? '【測試】' : '') + subjectOf(d);
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title>` +
    (opts.editable ? `<style>[data-edit]{outline:2px dashed #7aa7d6;outline-offset:3px;border-radius:4px;cursor:text;display:inline-block;min-width:60%}[data-edit]:focus{outline:2px solid #2b6a9b;background:#f3f7fd}p[data-edit]{display:block}[data-edit]:empty:before{content:attr(data-ph);color:#8a9bb0}</style>` : '') + `</head>` +
    `<body style="margin:0;padding:0;background:#f7efe3">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7efe3" style="background:#f7efe3"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    `<tr><td style="padding:0 6px 10px;font-family:${FONT};font-size:13px;font-weight:bold;color:#8a5400;letter-spacing:1px">教學部 師資培育中心・課程報名通知</td></tr>` +
    (opts.test ? `<tr><td style="padding:0 0 10px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e3eef8" style="background:#e3eef8;border-radius:10px"><tr><td style="padding:10px 16px;font-family:${FONT};font-size:14px;color:#2b6a9b">${d.kind === 'lec_prep' ? '這是測試信，只寄給承辦人；講師收到的信內容相同（連結為該講師的專屬連結，請勿轉寄）。' : '這是測試信，內容為示範資料。學員實際收到的信會是同樣的樣式。'}</td></tr></table></td></tr>` : '') +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #ecd9bd;border-radius:16px;padding:26px 28px 22px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr><td bgcolor="${bg}" style="background:${bg};border-radius:999px;padding:4px 14px;font-family:${FONT};font-size:13px;font-weight:bold;color:${fg}">${esc(d.kind === 'invite' && d.invite?.remind ? '報名提醒' : KIND_TEXT[d.kind])}</td></tr></table>` +
    (d.notice?.raw ? '' : para(`${esc(d.name)} ${d.kind === 'thanks' || d.kind === 'lec_prep' ? '老師' : ''}您好：`)) + para(lead) +
    (showSchedule ? scheduleBlock(d) : '') +
    (btns.length ? btns.join('') + `<div style="clear:both;line-height:0;font-size:0">&nbsp;</div>` : '') + extraHtml +
    (note ? `<p style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">${note}</p>` : '') +
    (/[?&]tok=/.test(links.my) ? `<p style="margin:6px 0 0;font-family:${FONT};font-size:13px;line-height:1.6;color:#8a7a66">「查看或取消報名」3 天內點開免登入；之後請用員工代號與姓名登入。</p>` : '') +
    (d.notice?.raw ? '' : `<p style="margin:22px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">—<br>教學部 師資培育中心</p>`) +
    `</td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#8a7a66">此信由課程報名系統自動寄出。` +
    (links.ics && (d.kind === 'reg_ok' || d.kind === 'promoted') ? '信中也附上行事曆檔，在 Outlook 點開即可加入。' : '') + `</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

// 測試信與預覽用的示範資料
export function sample(kind: MailData['kind'], name: string): MailData {
  const d = new Date(Date.now() + 10 * 86400000);
  const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return {
    kind, name: name || '王小明', days: 3, due: ymd + ' 23:59',
    notice: { subject: '上課教室異動', body: '因場地調整，本次課程改至第一醫療大樓 10 樓 第二會議室。\n其他時間不變，請準時出席。' },
    course: { course_id: 'SAMPLE', title: '全人醫療照護下的醫病共享決策', venue: '立夫教學大樓 6 樓 第一講堂', mode: 'onsite', cert_item: '06.醫病溝通', cert_hours: 1.5 },
    sessions: [{ session_id: 'SAMPLE-1', title: '', date: ymd, start_time: '17:30', end_time: '19:00' }],
    waitlist_no: 3, reason: '課程與您的值班時間衝突', by_admin: kind === 'cancelled',
    invite: { reg_close: ymd + ' 17:00', capacity: 40, quota: null },
  };
}

/* ---------- 行事曆檔（.ics） ---------- */
function icsEsc(s: string): string {
  return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function fold(line: string): string {
  // 每行最多 75 個位元組（UTF-8），超過換行續寫
  const out: string[] = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
export function buildIcs(regId: string, course: Course, sessions: Session[], url: string): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CMUH CFD//Workshop Course//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST', 'END:STANDARD', 'END:VTIMEZONE'];
  for (const s of sessions) {
    if (!s.date) continue;
    const day = s.date.replace(/-/g, '');
    const sub = s.title && s.title !== course.title ? `（${s.title}）` : '';
    lines.push('BEGIN:VEVENT', `UID:${regId}-${s.session_id || day}@cmuh-workshop`, `DTSTAMP:${stamp}`);
    if (s.start_time) {
      lines.push(`DTSTART;TZID=Asia/Taipei:${day}T${s.start_time.replace(':', '')}00`);
      lines.push(`DTEND;TZID=Asia/Taipei:${day}T${(s.end_time || s.start_time).replace(':', '')}00`);
    } else {
      const next = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8) + 1)).toISOString().slice(0, 10).replace(/-/g, '');
      lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next}`);
    }
    lines.push(fold('SUMMARY:' + icsEsc(course.title + sub)));
    const venue = s.venue || course.venue || '';
    if (venue) lines.push(fold('LOCATION:' + icsEsc(venue)));
    lines.push(fold('DESCRIPTION:' + icsEsc('教學部 師資培育中心課程。查看或取消報名：' + url)));
    lines.push(fold('URL:' + url));
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc('上課提醒'), 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/* ---------- 報名資格詢問：寄給承辦人（報名者在報名頁被擋下時送出） ---------- */
export function renderInquiry(x: any, adminUrl: string): { subject: string; html: string } {
  const subject = `【報名資格詢問】${x.course_title || ''}｜${x.name || ''}（${x.emp_id || ''}）`;
  const reasons = Array.isArray(x.reasons) ? x.reasons.join('、') : '';
  const q = x.quota;
  const row = (k: string, v: string, red = false) => v ? `<tr><td width="96" valign="top" style="padding:5px 0;font-family:${FONT};font-size:15px;color:#7a6a58">${esc(k)}</td>` +
    `<td style="padding:5px 0;font-family:${FONT};font-size:15px;line-height:1.6;color:${red ? '#b3261e' : '#2b2116'}">${esc(v)}</td></tr>` : '';
  const rows = row('員工代號', x.emp_id) + row('姓名', x.name) + row('單位', x.unit) +
    row('名冊職類', (x.job || (x.in_roster === false ? '全院名冊查無此人' : '—')) + (x.license ? '（執登：' + x.license + '）' : '')) +
    row('系統判斷', reasons, true) + row('課程', (x.course_title || '') + (x.first_date ? '・' + dateText(x.first_date) : '')) +
    (q ? row('目前名額', `醫師 ${q.doctor_taken}/${q.doctor}・醫事 ${q.medical_taken}/${q.medical}`) : row('名額', x.capacity ? x.capacity + ' 名' : '')) +
    row('回覆信箱', x.reply) + row('送出時間', String(x.at || '').slice(5).replace('-', '/'));
  const btn = (href: string, label: string, primary: boolean) => button(href, label, primary);
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f7efe3"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7efe3" style="background:#f7efe3"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px">` +
    `<tr><td style="padding:0 6px 10px;font-family:${FONT};font-size:13px;font-weight:bold;color:#8a5400;letter-spacing:1px">教學部 師資培育中心・課程報名通知</td></tr>` +
    `<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #ecd9bd;border-radius:16px;padding:24px 26px 20px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px"><tr><td bgcolor="#fde2e0" style="background:#fde2e0;border-radius:999px;padding:4px 14px;font-family:${FONT};font-size:13px;font-weight:bold;color:#8a1c14">報名資格詢問</td></tr></table>` +
    para(`承辦人您好：<br>有報名者在報名「${esc(x.course_title || '')}」時被系統擋下，並留言給您：`) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fbf4ea" style="background:#fbf4ea;border-radius:12px;margin:0 0 14px"><tr><td style="padding:14px 18px;font-family:${FONT};font-size:16px;line-height:1.7;color:#2b2116">` +
    `<b>${esc(x.kind || '其他問題')}</b>${x.message ? '<br>' + linkify(x.message) : ''}</td></tr></table>` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px">${rows}</table>` +
    btn(adminUrl, '開啟承辦總控台', true) + (x.reply ? btn('mailto:' + x.reply + '?subject=' + encodeURIComponent('Re: ' + subject), '直接回信給報名者', false) : '') +
    `<div style="clear:both;line-height:0;font-size:0">&nbsp;</div>` +
    `<p style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">處理方式：確認符合資格後，到課程頁「學員報名」用「手動新增」幫他報名（會先出現提醒，再按一次即可），系統會寄報名成功信給他。直接按 Outlook 的「回覆」也會回給報名者。</p>` +
    `<p style="margin:18px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">—<br>教學部 師資培育中心</p></td></tr>` +
    `<tr><td style="padding:12px 6px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#8a7a66">此信由課程報名系統自動寄出，副本已寄給報名者。同一人同一門課 24 小時內只寄一次。</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, html };
}

/* ---------- 系統提醒（例：CBME 學員自動匯入失敗）：寄給承辦人 ---------- */
export function renderAlert(x: any, adminUrl: string): { subject: string; html: string } {
  if (Array.isArray(x.digest)) return renderDigest(x, adminUrl);
  if (x.kind === 'cancel_req') return renderCancelReq(x, adminUrl);
  const subject = `【系統提醒】${x.title || '系統通知'}`;
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f7efe3"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7efe3" style="background:#f7efe3"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #ecd9bd;border-radius:16px;padding:24px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px"><tr><td bgcolor="#fde2e0" style="background:#fde2e0;border-radius:999px;padding:4px 14px;font-family:${FONT};font-size:13px;font-weight:bold;color:#8a1c14">系統提醒</td></tr></table>` +
    para(`<b>${esc(x.title || '')}</b>（${esc(String(x.at || '').slice(5).replace('-', '/'))}）`) +
    para(esc(x.message || '')) +
    para('常見原因：CBME 或院內微軟帳號被登出、密碼已更換（請到 GitHub 專案的 Secrets 更新 CBME_PASSWORD）。排程明天會再試一次；在那之前，可以先在課程頁按「匯出給 CFD」手動匯入。') +
    button(adminUrl, '開啟承辦總控台', true) +
    `<div style="clear:both;line-height:0;font-size:0">&nbsp;</div><p style="margin:18px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">—<br>課程報名系統</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html };
}

// 學員申請取消（工作坊型課程過了自行取消期限）：立即通知承辦人
function renderCancelReq(x: any, adminUrl: string): { subject: string; html: string } {
  const subject = `【申請取消】${x.name || ''}｜${x.course_title || ''}`;
  const row = (k: string, v: string) => v ? `<tr><td style="padding:6px 12px 6px 0;font-family:${FONT};font-size:15px;color:#6b6257;white-space:nowrap;vertical-align:top">${esc(k)}</td><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:#1e1b18">${esc(v)}</td></tr>` : '';
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f7efe3"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f7efe3" style="background:#f7efe3"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px"><tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #ecd9bd;border-radius:16px;padding:24px 26px">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px"><tr><td bgcolor="#f6e4c3" style="background:#f6e4c3;border-radius:999px;padding:4px 14px;font-family:${FONT};font-size:13px;font-weight:bold;color:#8a5400">申請取消</td></tr></table>` +
    para('學員已過自行取消期限，送出取消申請，請到總控台「同意取消」或「回覆」（只回覆一次）。') +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 14px">` +
      row('課程', `${x.course_title || ''}${x.first ? '（' + String(x.first).slice(5).replace('-', '/') + ' 開課）' : ''}`) + row('學員', `${x.name || ''}${x.unit ? '．' + x.unit : ''}`) +
      row('原因', x.reason || '') + row('說明', x.message || '') + row('送出時間', String(x.at || '').slice(5).replace('-', '/')) + `</table>` +
    button(adminUrl, '開啟承辦總控台', true) +
    `<div style="clear:both;line-height:0;font-size:0">&nbsp;</div><p style="margin:18px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">—<br>課程報名系統</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html };
}

// 每天早上的報名異動摘要（寄給承辦人）
const DG_KIND: Record<string, [string, string]> = {
  self_cancel: ['學員自行取消', '#a33a3a'], pre_no_cancel: ['回無法出席，已取消', '#a33a3a'],
  pre_no: ['回無法出席（尚未取消，請處理）', '#86560a'], promoted: ['候補轉正', '#2f6b3a'],
};
function renderDigest(x: any, adminUrl: string): { subject: string; html: string } {
  const rows: any[] = x.digest || [], vac: any[] = x.vac || [];
  const subject = `【報名異動摘要】${String(x.at || '').slice(5, 10).replace('-', '/')} 共 ${rows.length} 筆`;
  const td = 'style="padding:8px 10px;border-bottom:1px solid #eee4d6;font-family:' + FONT + ';font-size:15px;line-height:1.5;vertical-align:top"';
  let cur = '', body = '';
  rows.forEach((r) => {
    if (r.title !== cur) { cur = r.title; body += `<tr><td colspan="3" style="padding:14px 10px 6px;font-family:${FONT};font-size:16px;font-weight:bold;color:#1f5b55">${esc(r.title || '')}<span style="font-weight:normal;color:#6b6257;font-size:14px">　${esc(r.first || '')} 開課</span></td></tr>`; }
    const k = DG_KIND[r.kind] || [r.kind, '#333'];
    body += `<tr><td ${td} width="90">${esc(r.at || '')}</td><td ${td}>${esc(r.name || '')}</td><td ${td}><b style="color:${k[1]}">${esc(k[0])}</b>${r.reason && r.kind === 'self_cancel' ? `<br><span style="color:#6b6257;font-size:14px">原因：${esc(r.reason)}</span>` : ''}</td></tr>`;
  });
  const vacHtml = vac.length ? para('<b>有空位可遞補：</b>' + vac.map((v) => `${esc(v.title)}（${esc(v.first)} 開課，${esc(v.n)} 個空位）`).join('、') + '。開課前 48 小時內系統不自動遞補，請到總控台首頁決定。') : '';
  const html = `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#faf8f5"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#faf8f5" style="background:#faf8f5"><tr><td align="center" style="padding:24px 12px">` +
    `<table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px"><tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e3ece8;border-radius:16px;padding:24px 26px">` +
    para(`<b style="font-size:20px;color:#1f5b55">報名異動摘要</b><br><span style="color:#6b6257">過去一天學員端的取消、無法出席與候補轉正，共 ${rows.length} 筆。你在總控台自己做的操作不列在這裡。</span>`) +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px">${body}</table>` + vacHtml +
    button(adminUrl, '開啟承辦總控台', true) +
    `<div style="clear:both;line-height:0;font-size:0">&nbsp;</div><p style="margin:18px 0 0;font-family:${FONT};font-size:14px;line-height:1.7;color:#5f5243">—<br>課程報名系統（每天早上 08:00 寄出，前一天沒有異動就不寄）</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html };
}

// 講師課前確認信的預設文字（純文字版，承辦人比對是否有修改用）
export function lecDefaults(title: string): { lead: string; note: string } {
  return {
    lead: `感謝您擔任「${title}」講師。為了讓課程順利進行，請在上課前填寫講師課前確認（學員課前準備、教學設備與講義等），約 5 分鐘。您的授課資訊如下：`,
    note: '講師專區連結為您專屬，請勿轉寄；填寫後仍可修改，也可在同一頁上傳講義。',
  };
}
