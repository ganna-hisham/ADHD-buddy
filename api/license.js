// GET /api/license?ref=...  -> { license }   (the app calls this after the payment redirect, then stores the token locally)
import { kvGet } from '../lib/kv.js';
export default async function handler(req, res) {
  const ref = String(req.query.ref || ''); if (!ref) return res.status(400).json({ error: 'ref' });
  const license = await kvGet(`lic:${ref}`);
  return license ? res.json({ license }) : res.status(404).json({ error: 'not paid yet' });
}
