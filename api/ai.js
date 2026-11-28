// POST /api/ai  { sys, msgs:[{r:'user'|'assistant', c}], img?, max? }  ->  { text, model }
// Secret keys are read from env ONLY (GEMINI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY). The browser never sees them.
// MODEL CHAIN: tried in order; a slow (>7s), overloaded (429/5xx) or unavailable (404) model falls through to the next.
import { verifyLicense } from '../lib/license.js';
import { kvIncr } from '../lib/kv.js';

const CHAIN = (process.env.AI_CHAIN || 'gemini:gemini-2.5-flash,gemini:gemini-flash-latest,anthropic:claude-haiku-5-5,openai:gpt-4o-mini')
  .split(',').map((s) => { const [p, ...m] = s.trim().split(':'); return { p, m: m.join(':') }; });
const PER_MODEL_MS = +(process.env.AI_MODEL_TIMEOUT_MS || 7000);
const FREE_PER_DAY = +(process.env.FREE_REQUESTS_PER_DAY || 40);
const mem = new Map(); // fallback limiter when no KV is configured (per warm instance only)

async function timed(fn) { const c = new AbortController(), t = setTimeout(() => c.abort(), PER_MODEL_MS); try { return await fn(c.signal); } finally { clearTimeout(t); } }
const b64 = (d) => (d ? d.split(',')[1] : null);

const CALL = {
  async gemini(model, { sys, msgs, img, max }, signal) {
    const key = process.env.GEMINI_API_KEY; if (!key) throw new Error('no gemini key');
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        generationConfig: { maxOutputTokens: max, temperature: 0.8, ...(/2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}) },
        contents: msgs.map((m, i) => ({ role: m.r === 'user' ? 'user' : 'model', parts: [{ text: m.c }, ...(img && i === msgs.length - 1 ? [{ inlineData: { mimeType: 'image/jpeg', data: b64(img) } }] : [])] })),
      }),
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    return j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  },
  async anthropic(model, { sys, msgs, img, max }, signal) {
    const key = process.env.ANTHROPIC_API_KEY; if (!key) throw new Error('no anthropic key');
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: max, system: sys, messages: msgs.map((m, i) => ({ role: m.r, content: img && i === msgs.length - 1 ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64(img) } }, { type: 'text', text: m.c }] : m.c })) }),
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    return j.content?.map((x) => x.text || '').join('') || '';
  },
  async openai(model, { sys, msgs, img, max }, signal) {
    const key = process.env.OPENAI_API_KEY; if (!key) throw new Error('no openai key');
    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, max_tokens: max, messages: [{ role: 'system', content: sys }, ...msgs.map((m, i) => ({ role: m.r, content: img && i === msgs.length - 1 ? [{ type: 'text', text: m.c }, { type: 'image_url', image_url: { url: img } }] : m.c }))] }),
    });
    const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
    return j.choices?.[0]?.message?.content || '';
  },
};

async function allowed(req) {
  const lic = verifyLicense(req.headers['x-license']);
  if (lic) return { ok: true, who: `lic:${lic.sub}`, cap: 2000 };
  if (process.env.REQUIRE_LICENSE === '1') return { ok: false, status: 402, error: 'Subscription required' };
  return { ok: true, who: `ip:${(req.headers['x-forwarded-for'] || '').split(',')[0] || 'x'}`, cap: FREE_PER_DAY };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const a = await allowed(req); if (!a.ok) return res.status(a.status).json({ error: a.error });
  const day = new Date().toISOString().slice(0, 10), key = `rl:${a.who}:${day}`;
  const n = process.env.UPSTASH_REDIS_REST_URL ? await kvIncr(key) : (mem.set(key, (mem.get(key) || 0) + 1), mem.get(key));
  if (n > a.cap) return res.status(429).json({ error: 'Daily free limit reached — upgrade to keep going.' });

  const { sys, msgs, img, max } = req.body || {};
  if (typeof sys !== 'string' || !Array.isArray(msgs) || !msgs.length || sys.length > 8000 || msgs.length > 20) return res.status(400).json({ error: 'bad request' });
  const clean = msgs.map((m) => ({ r: m.r === 'assistant' ? 'assistant' : 'user', c: String(m.c || '').slice(0, 4000) }));
  const args = { sys, msgs: clean, img: typeof img === 'string' && img.length < 1.5e6 ? img : null, max: Math.min(+max || 500, 900) };

  let last;
  for (const { p, m } of CHAIN) {
    try { const text = await timed((signal) => CALL[p](m, args, signal)); if (text) return res.status(200).json({ text, model: `${p}:${m}` }); }
    catch (e) { last = e; } // timeout / overloaded / missing key -> next model
  }
  return res.status(503).json({ error: 'All models busy', detail: String(last?.message || '') });
}
