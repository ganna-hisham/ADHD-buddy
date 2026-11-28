// Signed license tokens: base64url(payload).base64url(HMAC-SHA256). Secret lives ONLY in env LICENSE_SECRET.
import crypto from 'node:crypto';
const b64 = (b) => Buffer.from(b).toString('base64url');
const sign = (p) => crypto.createHmac('sha256', process.env.LICENSE_SECRET || '').update(p).digest('base64url');

export function issueLicense({ sub, plan = 'pro', days = 30 }) {
  const p = b64(JSON.stringify({ sub, plan, exp: Date.now() + days * 864e5 }));
  return `${p}.${sign(p)}`;
}
export function verifyLicense(token) {
  if (!token || !process.env.LICENSE_SECRET) return null;
  const [p, sig] = String(token).split('.');
  if (!p || !sig) return null;
  const good = sign(p);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch { return null; }
}
