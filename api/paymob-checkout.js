// POST /api/paymob-checkout { plan, currency, email }  ->  { url }
// EGP -> Paymob Unified Checkout (cards + mobile wallets such as Vodafone Cash, depending on the integration IDs you enable).
// Other currencies -> Stripe Checkout (multi-currency). VERIFY field names against the current Paymob / Stripe docs before launch.
import crypto from 'node:crypto';
const PLANS = { pro_month: { days: 30, EGP: 14900, USD: 399, EUR: 399, SAR: 1499, AED: 1499 } }; // minor units (piasters / cents)

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { plan = 'pro_month', currency = 'EGP', email = 'guest@example.com' } = req.body || {};
  const p = PLANS[plan], amount = p?.[currency]; if (!amount) return res.status(400).json({ error: 'unsupported plan/currency' });
  const origin = `https://${req.headers.host}`, ref = `${plan}|${email}|${crypto.randomUUID()}`;

  if (currency === 'EGP') {
    const r = await fetch('https://accept.paymob.com/v1/intention/', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Token ${process.env.PAYMOB_SECRET_KEY}` },
      body: JSON.stringify({
        amount, currency: 'EGP',
        payment_methods: process.env.PAYMOB_INTEGRATION_IDS.split(',').map(Number), // card + wallet integration IDs from your Paymob dashboard
        items: [{ name: 'ADHD Buddy Pro (30 days)', amount, quantity: 1 }],
        billing_data: { first_name: 'Buddy', last_name: 'User', email, phone_number: '01000000000' }, // Paymob requires these fields; collect real ones in production
        special_reference: ref, notification_url: `${origin}/api/paymob-webhook`, redirection_url: `${origin}/?ref=${encodeURIComponent(ref)}`,
      }),
    });
    const j = await r.json(); if (!r.ok) return res.status(502).json({ error: 'paymob', detail: j });
    return res.json({ url: `https://accept.paymob.com/unifiedcheckout/?publicKey=${process.env.PAYMOB_PUBLIC_KEY}&clientSecret=${j.client_secret}` });
  }

  const f = new URLSearchParams({
    mode: 'payment', success_url: `${origin}/?ref=${encodeURIComponent(ref)}`, cancel_url: origin, client_reference_id: ref,
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': String(amount), 'line_items[0][price_data][product_data][name]': 'ADHD Buddy Pro (30 days)',
  }); // for auto-renewal use mode=subscription + price_data[recurring][interval]=month
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
  const j = await r.json(); if (!r.ok) return res.status(502).json({ error: 'stripe', detail: j });
  return res.json({ url: j.url });
}
