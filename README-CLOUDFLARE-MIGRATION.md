# KuCoin Radar → Cloudflare Workers (SAFE REVIEW VERSION)

**Priority:** Migrate `https://signals-ax4g.onrender.com/` ahead of Intraday Atlas. The old Render service and GitHub `signals` should remain untouched.

## Exactly what works in the Workers version

- Reuses existing PWA pages and files: main radar, `/live/`, `/chart/`, `/paperlab/`, Trading Journal UI, PaperLab UI.
- API: `/api/status`, `/api/widget/summary`, `/api/price`, `/api/chart`, `/api/history`, `/api/health`, `/api/diagnostics`.
- Uses **KuCoin Spot USDT public tickers**; for CPU/subrequest budget analyzes approximately **18 selected** liquid/strong 24h coins' recent 1-minute candlesticks when a request arrives. Does **not** deeply scan 790 pairs or perform continuous background scans.
- Server labels BUY as blocked. `Market Risk Gate` always `NO_TRADE` and `buyAlertsEnabled=false` to avoid unsafe false signals; watch/rank are for **research only**.
- Android Widget v3 can use the new HTTPS `.workers.dev` address after you update the saved server URL inside the widget app. Top 5 / score ≥70 apply only to the selected, available candle sample.
- Chart and PaperLab price APIs are read-only: **no trading API key** and **no auto-order**.

## NOT working or NOT promised

- Telegram **automatic sending** is **intentionally PAUSED**. Cloudflare does not keep a Node.js `setInterval()` server running, and safe 24-hour alerts require Cron Triggers, deduplication/persistent state, and separately tested market coverage. Do NOT copy Telegram tokens into GitHub or static files.
- 24-hour deep monitoring of every pair: **not implemented** on the Free-tier request-driven edition.
- Trading Journal and PaperLab **local browser data will NOT move automatically** to a new domain. Existing records live under old Render origin localStorage. Supabase accounts/sync (if configured) require independent testing in new origin. Never uninstall or clear the old PWA/browser data until export/import is verified.
- Automatic migrations between Render and Workers are NOT performed by this ZIP.

## Deploy entirely through browser (no Oracle payment/card)

1. Download and extract this ZIP. Create a **new, separate public GitHub repo** called `kucoin-radar-cloudflare` (do not replace `signals`). Upload all files and folders from extracted ZIP **at repository root**, including `wrangler.jsonc`, `src/`, `lib/`, and `public/`.
2. In Cloudflare Dashboard → **Workers & Pages** → Create / Import from GitHub repository (choose Workers, not static-only Pages). Connect your new repo. Worker name **must be** `kucoin-radar-cloudflare` (matches `wrangler.jsonc`).
3. Build command (if requested): `npm install`. Deploy command: `npx wrangler deploy`. Root directory: repository root / empty. Production branch: `main`.
4. Check Cloudflare build and deployment log for success. Note real `https://kucoin-radar-cloudflare.<your-subdomain>.workers.dev` address; **do not guess it**.
5. Open new domain; test `/api/health`, `/api/status`, `/api/widget/summary`, `/api/price?symbol=BTC-USDT`, `/api/chart?symbol=BTC-USDT&tf=1h`, `/paperlab/` and `/live/` on desktop and phone. If 503, KuCoin requests might be blocked, stale, or rate limited; status should NOT silently turn into BUY.
6. Inside the installed Android Widget v3 app, set **Alamat website KuCoin Radar (HTTPS)** to real Cloudflare URL and tap Save/Refresh. This changes the **server URL** without rebuilding APK.
7. Preserve Render and browser data. Once old Render service becomes available again, use Trading Journal **Export JSON** and PaperLab **Export CSV** / cloud-sync backup as applicable. Import journal on new domain only after checking the backup. PaperLab CSV export is not a guaranteed restore method; test or use its existing cloud sync.

## Why the screen will show few 70+ coins

Cloudflare Workers Free is request-driven and limited by CPU and external subrequests. This compatibility release deeply evaluates only **18** candidate pairs per snapshot, not all active spot-USDT pairs. The main UI displays `CLOUDFLARE REVIEW MODE` and the coverage count. Empty 70+ lists are expected and NOT an error.

## Safety settings

- `RADAR_ENABLE_BUY_ALERTS` in old Render is **not consumed** by this Worker.
- No TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID included or used by this Worker.
- `NO_TRADE` is hard-coded for migration to prevent auto-alerts or accidental trading claims.
- No financial advice; momentum and scores are not win rates.

## Local technical validation

`npm test` — legacy backend unit tests (118 passing during generation)

`npm run test:cloudflare` — cloud worker route mock tests (8 passing during generation)

Cloudflare's actual `wrangler deploy` and KuCoin network access were **not** exercised from this environment. Live deployment and platform CPU quotas require a real Cloudflare run.

## Original project layout retained

- `server.js`, `render.yaml`: unchanged legacy Node/Render backend (not used by Cloudflare).
- `public/`: same website / PWA pages, minor Cloudflare info text added.
- `src/worker.mjs`: new request-driven Workers backend.
- `wrangler.jsonc`: Workers config with assets binding and selective API routing.
- `lib/`: existing scoring, breakout, Market Risk Gate, widget-summary utilities (reused by worker).
