KuCoin Radar Widget v3 — Skor 70+ dan Klik Butiran Coin

PENTING: Kekalkan Market Risk Gate NO TRADE. Jangan guna skor untuk order automatik.

1. BACKUP Journal & PaperLab JSON dulu di website lama.
2. ZIP UPDATE WEBSITE: extract, kemudian upload fail mengikut path asal ke GitHub signals > Add file > Upload files > Commit changes. Pastikan Render Auto Deploy = Live.
3. ZIP ANDROID STUDIO: extract projek KuCoinRadarWidget (versi 3). Android Studio > File > Open folder KuCoinRadarWidget. Gradle Sync, Build > Generate App Bundles or APKs > Generate APKs.
4. Pindahkan app/build/outputs/apk/debug/app-debug.apk ke telefon. PASANG SEBAGAI UPDATE tanpa uninstall. Jika signature mismatch, jangan uninstall: build pada MacBook yang sama dengan kunci debug asal.
5. Buka widget > REFRESH. Hanya Top 5 coin skor >=70/100 layak akan dipapar. Tekan baris coin untuk buka detail dashboard coin tersebut, atau BUKA RADAR LIVE untuk paparan skrin penuh.
6. Jika tiada coin skor >=70, widget tunjuk mesej kosong; ini NORMAL. Jika OFFLINE atau DATA LAPUK, widget tidak membenarkan buka baris coin lama.

Website patch berdasarkan KuCoin Radar v2.4 dan patch Top 5 sedia ada. Jangan upload kepada repositori yang sudah divergen tanpa merge.
APK belum dibina dalam persekitaran ini. Ujian Node backend: 115 lulus. Struktur Android/XML disemak, ujian APK sebenar perlu dibuat pada telefon.
