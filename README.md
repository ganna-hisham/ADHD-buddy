# ADHD Buddy — deploy, built-in AI, subscriptions

## 1. Deploy (5 minutes)
1. Put this folder in a Git repo → Vercel → *Add New Project*. No build step (`index.html` + `/api`).
2. Add env vars (Project → Settings → Environment Variables): see section 4.
3. Open the deployed `https://…vercel.app`. **The AI works immediately — users never paste a key.**
   Opening `index.html` from your disk has no `/api`, so the app shows "Offline mode" and uses local helpers (brain-dump extraction, a plan template).

## 2. Why a server? (security)
Anything in `index.html` is public. All secret keys live in Vercel env vars and are used only inside `api/*.js`.
The browser sends `{sys, msgs}` to `/api/ai`; the function picks the model, calls the provider, returns text.
Optional ⚙ settings let a power user use *their own* key (stored in their browser only, sent only to their chosen provider).

## 3. Multi-model fallback
`AI_CHAIN` (default): `gemini:gemini-2.5-flash → gemini:gemini-flash-latest → anthropic:claude-haiku-5-5 → openai:gpt-4o-mini`.
Each call has a 7s cap; timeouts, 429/5xx, 404 or a missing key move to the next model. Keep model IDs current in the env var — no redeploy of code needed.
With a user's own Gemini key, the client builds a similar chain from `GET /v1beta/models` (flash models that support `generateContent`).

## 4. Environment variables
| Var | Purpose |
|---|---|
| `GEMINI_API_KEY` (+ optional `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) | model keys, server only |
| `AI_CHAIN` | optional override, e.g. `gemini:gemini-2.5-flash,openai:gpt-4o-mini` |
| `FREE_REQUESTS_PER_DAY` | free-tier cap per IP (default 40); `REQUIRE_LICENSE=1` makes AI paid-only |
| `LICENSE_SECRET` | long random string; signs license tokens |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Vercel Marketplace → Upstash Redis: rate limits + paid-license handoff |
| `PAYMOB_SECRET_KEY`, `PAYMOB_PUBLIC_KEY`, `PAYMOB_HMAC_SECRET`, `PAYMOB_INTEGRATION_IDS` | EGP checkout (cards + wallets) |
| `STRIPE_SECRET_KEY` | other currencies |

## 5. Subscriptions: EGP wallets + other currencies
Flow: **Upgrade button → `/api/paymob-checkout` (EGP) or Stripe (USD/EUR/SAR/AED…) → customer pays → gateway calls your webhook → webhook signs a license token → app redirected to `/?ref=…` claims it via `/api/license` → token saved in the browser and sent as `x-license` → `/api/ai` verifies the signature + expiry.**
- **Egypt:** use Paymob (or Kashier / Fawry) and enable the wallet integrations on your account (Vodafone Cash, Orange, Etisalat, WE; InstaPay/Fawry availability depends on the gateway and your merchant approval). Wallet payments are generally one-off, so sell **30/90/365-day passes** and send a renewal reminder. Card auto-renewal needs the gateway's tokenisation/subscription product — confirm with them.
- **Other currencies:** Stripe Checkout with per-currency `unit_amount` (switch to `mode=subscription` for auto-renew).
- **Never** unlock access from the redirect URL; only the signed webhook creates a license (`api/paymob-webhook.js` verifies Paymob's HMAC). Add the Stripe webhook the same way.
- Prices in `PLANS` are examples — set your own. Re-check Paymob/Stripe field names against their current docs before going live.

## 6. Sleep tracker sync (honest limits)
Browsers can't read Apple Health / Health Connect directly (they need a native app). Fitbit/Garmin/Samsung need a server-side OAuth login. The app ships presets with exact steps for each, plus manual hours input. Real auto-sync = add `/api/fitbit-callback` (OAuth) later, or wrap the app in a native shell.

## 7. YouTube Error 153
Videos use `youtube-nocookie.com/embed/ID` with `referrerpolicy="strict-origin-when-cross-origin"`. Error 153 also appears when a page is opened from `file://` (no referrer) — the deployed https site fixes it. Every player has an **Open on YouTube / YouTube Music / Spotify** button for videos that block embedding.
