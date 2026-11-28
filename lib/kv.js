// Tiny Upstash Redis REST helper (Vercel Marketplace -> Upstash). Env: UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
const U = process.env.UPSTASH_REDIS_REST_URL, T = process.env.UPSTASH_REDIS_REST_TOKEN;
const call = async (...a) => (await fetch(`${U}/${a.map(encodeURIComponent).join('/')}`, { headers: { Authorization: `Bearer ${T}` } })).json();
export const kvSet = (k, v, ttl = 86400) => call('set', k, v, 'EX', ttl);
export const kvGet = async (k) => (await call('get', k)).result;
export const kvIncr = async (k, ttl = 86400) => { const n = (await call('incr', k)).result; if (n === 1) await call('expire', k, ttl); return n; };
