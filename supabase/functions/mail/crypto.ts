// 加密微軟授權（AES-GCM）與簽章（HMAC-SHA256）。金鑰來自函式密鑰 MAIL_TOKEN_KEY（64 個十六進位字元）。
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s: string): Uint8Array {
  const t = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(t);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function keyBytes(hex: string, purpose: string): Promise<ArrayBuffer> {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('MAIL_TOKEN_KEY 格式不正確');
  // 加密與簽章用不同的衍生金鑰
  return crypto.subtle.digest('SHA-256', enc.encode(purpose + '|' + hex.toLowerCase()));
}

export async function encrypt(hex: string, plain: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', await keyBytes(hex, 'aes'), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain)));
  return 'v1.' + b64url(iv) + '.' + b64url(ct);
}
export async function decrypt(hex: string, box: string): Promise<string> {
  const [v, iv, ct] = String(box || '').split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('授權資料格式不正確');
  const key = await crypto.subtle.importKey('raw', await keyBytes(hex, 'aes'), 'AES-GCM', false, ['decrypt']);
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, key, unb64url(ct)));
}

async function hmac(hex: string, msg: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', await keyBytes(hex, 'hmac'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
export async function sign(hex: string, msg: string, len = 43): Promise<string> {
  return b64url(await hmac(hex, msg)).slice(0, len);
}
export async function verifySig(hex: string, msg: string, sig: string, len = 43): Promise<boolean> {
  return same(await sign(hex, msg, len), String(sig || ''));
}

// 連結院內信箱時的 state：誰發起、15 分鐘內有效
export async function makeState(hex: string, email: string, now = Date.now()): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ e: email, x: now + 15 * 60 * 1000, n: b64url(crypto.getRandomValues(new Uint8Array(9))) })));
  return body + '.' + await sign(hex, 'state|' + body);
}
export async function readState(hex: string, state: string, now = Date.now()): Promise<{ e: string } | null> {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig || !(await verifySig(hex, 'state|' + body, sig))) return null;
  try {
    const o = JSON.parse(dec.decode(unb64url(body)));
    return typeof o.e === 'string' && typeof o.x === 'number' && o.x > now ? { e: o.e } : null;
  } catch { return null; }
}

// 一鍵登入連結：隨機 24 位元組；資料庫只存 SHA-256
export function randomToken(): string { return b64url(crypto.getRandomValues(new Uint8Array(24))); }
export async function sha256hex(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('');
}
