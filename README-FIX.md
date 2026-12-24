# KuCoin Radar Cloudflare — FIX status OFFLINE v1.0.1

## Apa yang telah dibaiki
- Endpoint `/api/upstream-check` menyemak sambungan KuCoin symbols dan ticker secara ringan serta mengembalikan status ringkas (tanpa token).
- Snapshot memuatkan maksimum 18 candle request secara serentak, bukan tiga kumpulan berturutan, untuk mengurangkan risiko melepasi timeout 16 saat.
- Dashboard memberi 28 saat untuk respons status; apabila API KuCoin bermasalah, status `NO TRADE — DATA TERGANGGU` akan dipaparkan dan ralat upstream akan ditunjukkan, bukan disalah anggap Worker offline.
- `NO TRADE` kekal, Telegram auto-sending tidak diaktifkan, tiada auto-order.

## Cara update tanpa mengganggu repo asal
1. Extract ZIP ini, upload kandungan folder src/, public/ dan test-cloudflare/ ke repository **fadhliroslan89/kucoin-radar-cloudflare** (bukan `signals`).
2. Gantikan fail pada laluan yang sama, commit perubahan.
3. Cloudflare akan auto-deploy apabila integrasi Git diaktifkan; periksa Deployments > Ready.
4. Buka `https://kucoin-radar-cloudflare.potocanvas.workers.dev/api/upstream-check` untuk lihat hasil semakan.
5. Buka `/api/status` dan dashboard; cuba reload, mungkin perlu hard refresh untuk app.js yang baharu.

## Baca hasil diagnosis
- `kucoinSymbols.ok=false` atau `kucoinTickers.ok=false`: panggilan Worker ke KuCoin gagal. `error` menunjukkan timeout, HTTP 403, 429, dll.
- Kedua-duanya `ok=true` tetapi `/api/status` masih gagal: kemungkinan candle requests/lambat, atau kadar permintaan, atau data invalid. Semak Observability/Logs.
- `marketRisk.status=NO_TRADE` ialah pelindung sengaja; bukan ralat.

## Pengesahan
- 118 ujian asal lulus.
- 9 ujian Worker (data simulasi) lulus.
- Permintaan sebenar dari Cloudflare ke KuCoin belum disahkan di sini. Patch ini **tidak menjamin** API KuCoin boleh diakses daripada rangkaian Cloudflare.
