// Paymob "transaction processed" callback. NEVER trust the browser redirect — only this server-to-server call grants access.
// Stripe: do the same with its webhook (checkout.session.completed) and the Stripe-Signature check.
import crypto from 'node:crypto';
import { issueLicense } from '../lib/license.js';
import { kvSet } from '../lib/kv.js';

const FIELDS = ['amount_cents','created_at','currency','error_occured','has_parent_transaction','id','integration_id','is_3d_secure','is_auto_captured','is_capture','is_refunded','is_standalone_payment','is_voided','order.id','owner','pending','source_data.pan','source_data.sub_type','source_data.type','success'];
const get = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);

export default async function handler(req, res) {
  const obj = req.body?.obj, hmac = req.query?.hmac;
  if (!obj || !hmac) return res.status(400).end();
  const mine = crypto.createHmac('sha512', process.env.PAYMOB_HMAC_SECRET).update(FIELDS.map((f) => String(get(obj, f))).join('')).digest('hex');
  if (mine.length !== hmac.length || !crypto.timingSafeEqual(Buffer.from(mine), Buffer.from(hmac))) return res.status(401).end(); // forged
  if (obj.success === true && !obj.is_refunded && !obj.is_voided) {
    const ref = req.body.obj.order?.merchant_order_id || obj.payment_key_claims?.extra?.special_reference || obj.special_reference || '';
    const [plan, email] = String(ref).split('|');
    await kvSet(`lic:${ref}`, issueLicense({ sub: email || obj.id, plan, days: 30 }), 3600); // claimed once by /api/license
  }
  res.status(200).end();
}
