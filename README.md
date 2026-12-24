# KuCoin Atlas V1.0.3 — Shared Market Cache module (integration kit)

**STATUS: NOT DEPLOYED, NOT A DROP-IN FULL SITE UPDATE.** This is an additive implementation kit; never upload the ZIP as an entire website or replace `src/worker.mjs` blindly.

## What was identified in current `main/src/worker.mjs`
- Both `/api/status` and `/api/widget/summary` run `snapshot(ctx)` on demand.
- `snapshot` calls `/api/v1/market/allTickers` and up to 18 parallel candle endpoints.
- Browser refresh every 20s means multiple sessions can generate parallel work; local/edge caches are not guaranteed to deduplicate across isolates/regions.
- BUY is deliberately disabled. Preserve that safeguard.

## Installation / integration
1. Back up the repository and Cloudflare Worker configuration. Keep Render untouched.
2. Create a Cloudflare D1 database, e.g. `kucoin-atlas-market`, and apply `sql/001_market_cache.sql` via D1 Console.
3. Add a binding named `MARKET_DB` pointing to the database to `wrangler.jsonc` (retain all existing bindings and assets). Add a Cron Trigger `* * * * *`. Cloudflare may take a few minutes to activate cron.
4. Copy `src/shared-market.mjs` to the repo `src/` folder.
5. Import in `src/worker.mjs`:
   `import { scheduledMarketSync, readSharedMarket } from './shared-market.mjs';`
6. Add a `scheduled(event, env, ctx)` handler to the existing default export, with `ctx.waitUntil(scheduledMarketSync(env))`; preserve the existing `fetch` handler. The `scheduled` handler must be at the same level as `fetch` in the exported object.
7. **Crucial:** Refactor `snapshot` and every public API route to call `readSharedMarket(env)` instead of calling KuCoin `allTickers` directly. Share the resulting `book` and `symbols` in the existing scanning logic. If `ok` is false, return an explicit 503/no-trade response rather than using stale prices. Read paths must not call KuCoin as a fallback. Chart/candle ingestion needs a separate controlled queue (below).
8. Remove user-request-driven 18-pair parallel candle scans from `/api/status` and `/api/widget/summary`. Schedule a small rotating candle batch in a **separate** worker/orchestrator or event, save its results, and only then rebuild row scores; until that is ready, return DATA/NO TRADE without a fabricated score. Do not infer candle momentum from ticker 24h change.
9. Deploy to staging first; verify `/api/status`, `/api/widget/summary`, `/api/price`, `/api/chart`, `/api/history`, `/api/upstream-check`, `/api/health`, PaperLab, and mobile. Do not resume Telegram BUY until explicit strategy and freshness audit.

## Expected freshness limitation
The suggested one-minute cron should usually stay within the 120-second freshness limit, but cron jitter, KuCoin errors and cooldown can make data stale. On stale data the module deliberately returns `ok:false` so all trade signals must stay off. Do not extend freshness for actionable signals simply to hide a 429.

## Validation
This module handles KuCoin HTTP 429 cooldown, retries after cooldown, timestamp freshness, explicit D1 storage, and no fallback upstream calls from read methods. A D1 binding and live KuCoin connection are needed for end-to-end tests.

## Guardrails
- NO TRADE and Telegram paused remain mandatory.
- The market list and UI must never be labeled LIVE unless all required market and candle timestamps pass verification.
- Independent API consumers and Cloudflare regions might still share KuCoin egress IP rate limits; D1 reduces this Worker's own calls, it does not guarantee a 429 cannot occur.
