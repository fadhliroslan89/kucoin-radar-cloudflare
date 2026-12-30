# KuCoin Radar Cloudflare — HTTP 429 protection v1.0.2

**Tujuan:** mengurangkan permintaan API KuCoin dan mengendalikan HTTP 429 secara selamat. Migrasi Cloudflare kekal **REVIEW MODE**, **NO TRADE**, tiada Telegram BUY atau auto-order. Ini **bukan jaminan** KuCoin akan membenarkan akses dari Cloudflare apabila IP keluar disekat/rate-limited.

## Upload ke repository yang BETUL
Repository: `fadhliroslan89/kucoin-radar-cloudflare` — JANGAN ke `signals` lama.

Gantikan fail berikut di lokasi asal:
- `src/worker.mjs`
- `public/app.js`
- `test-cloudflare/rate-limit.test.mjs` (ujian tambahan; opsyenal untuk deploy)

**Tidak perlu** memasang GitHub Action baharu, API key, env secret, KV atau perubahan Wrangler. Pastikan GitHub commit berjaya, dan Cloudflare > Deployments menunjukkan Ready.

## Fungsi pembetulan
- KuCoin HTTP 429 atau kod 429000 mengaktifkan cooldown 60 saat minimum, boleh meningkat sehingga 10 minit. Jika tersedia, baca `Retry-After` atau `gw-ratelimit-reset` (ms).
- Permintaan ticker serentak dalam isolate yang sama digabungkan. Hasil `allTickers` berjaya disimpan sehingga 60s dalam cache best-effort. Data yang melebihi 90s tetap ditolak sebagai data tidak segar.
- Imbasan candle maksimum 8 pasangan (sebelum ini 18), 4 permintaan satu kumpulan, untuk mengurangkan beban API. Jadi sistem **BUKAN** scanner penuh 817 pasangan dan ranking mungkin terhad.
- Dashboard membezakan `API RATE LIMITED` daripada `OFFLINE` dan menahan polling ketika cooldown yang diberitahu server.
- API `/api/upstream-check` memaparkan `upstreamState: RATE_LIMITED`, `cooldownSeconds`, dan `retryAfterSeconds`; tidak melaporkan data lama sebagai LIVE.

## Selepas deploy
1. Buka `/api/upstream-check` SEKALI. Jika masih `RATE_LIMITED`, jangan refresh berulang kali.
2. Semak `/api/status` selepas cooldown. Status masih NO TRADE walaupun data berjaya.
3. Buka dashboard; lakukan hard refresh hanya sekali untuk mengambil `public/app.js` baharu.
4. **Jangan tukar alamat Android Widget** sehingga status stabil dan penapis disahkan.

Jika `allTickers` masih HTTP 429 selepas beberapa cooldown, itu mungkin berkaitan shared egress IP Cloudflare / dasar KuCoin. Patch ini tidak menyelesaikan larangan IP. Gunakan penyedia data yang diizinkan atau hosting dengan egress yang lebih terkawal, dan patuhi had KuCoin. Jangan cuba mengelak had dengan IP rotation.

## Ujian
`node --test test-cloudflare/*.test.mjs` — 11/11 ujian Cloudflare (simulasi, bukan API KuCoin LIVE).
