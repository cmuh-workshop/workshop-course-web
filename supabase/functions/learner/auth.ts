// 學員憑證與驗證碼圖片：只用標準 Web API（Deno 與 Node 都能執行，方便測試）

const enc = new TextEncoder();
const TOKEN_DAYS = 30;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('learner|' + data))));
}
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export type Learner = { emp_id: string; name: string };

export async function issueToken(secret: string, me: Learner, now = Date.now()): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ e: me.emp_id, n: me.name, x: now + TOKEN_DAYS * 86400000 })));
  return payload + '.' + (await hmac(secret, payload));
}

export async function verifyToken(secret: string, token: unknown, now = Date.now()): Promise<Learner | null> {
  const t = String(token || '');
  const dot = t.indexOf('.');
  if (dot < 1) return null;
  const payload = t.slice(0, dot);
  if (!sameText(await hmac(secret, payload), t.slice(dot + 1))) return null;
  try {
    const o = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!o || !o.e || !(o.x > now)) return null;
    return { emp_id: String(o.e), name: String(o.n || '') };
  } catch {
    return null;
  }
}

function rand(n: number): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}

// 4 位數字的驗證碼圖片（SVG），樣式與 Apps Script 版相同
export function captchaImage(): { code: string; svg: string } {
  let code = '';
  for (let i = 0; i < 4; i++) code += String(rand(10));
  const colors = ['#3C3489', '#712B13', '#085041', '#444441', '#0C447C'];
  let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40" role="img" aria-label="驗證碼">' +
    '<rect width="120" height="40" rx="6" fill="#F1EFE8"/>';
  for (let k = 0; k < 3; k++) {
    svg += `<path d="M${rand(20)} ${8 + rand(26)} C${30 + rand(20)} ${rand(40)} ${60 + rand(20)} ${rand(40)} ${100 + rand(18)} ${8 + rand(26)}" stroke="#B4B2A9" stroke-width="1.2" fill="none"/>`;
  }
  for (let j = 0; j < 4; j++) {
    const x = 16 + j * 26 + rand(5), y = 28 + rand(5), r = rand(30) - 15;
    svg += `<text x="${x}" y="${y}" font-size="24" font-family="Georgia,serif" fill="${colors[rand(colors.length)]}" transform="rotate(${r} ${x + 6} ${y - 8})">${code.charAt(j)}</text>`;
  }
  return { code, svg: svg + '</svg>' };
}
