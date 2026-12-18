# LOGYM — Progress Log (`PROGRESS.md`)

- **Versi Berjalan (Live):** `1.2.32` (dirilis 18 Desember 2026)
- **Status Lokal:** Sinkron penuh dengan versi `v1.2.32` live.

## Active Context
- **Repo:** `e:\CODING\logym.app` (branch `main`, target Firebase `logym` / `logymassets` / Functions `codebase: "logym"`). Master Firestore & Storage rules berada eksklusif di `E:\CODING\hexa-life\`.

## Rilis v1.2.32 (18 Desember 2026)
- **Kalibrasi Skor Tidur:** Perbarui `calculateSleepScore` di `src/utils/readinessEngine.js` (kurva durasi kuadratik, skala kualitas tahapan `durationRatio^1.2`, dan batas atas bertingkat berbasis durasi absolut) agar tidur singkat tidak dinilai terlalu tinggi, plus 5 regression test di `src/utils/readiness.test.mjs`.
- **Rapikan Kartu Pemulihan:** Hapus label `Saat ini · Rata-rata ...` pada Skor Energi dan label durasi tidur pada Skor Tidur di `src/pages/DashboardTab.jsx` beserta import `sleepHoursToParts` yang tidak lagi terpakai (aksi klik target durasi tetap dipertahankan).

## Rilis v1.2.31 (15 Desember 2026)
- **Stabilitas `_shared/aiCore`:** Prioritas model stabil (`gemini-3.5-flash-lite` → `gemini-3-flash-preview`), cooldown model 3 menit pada error `503`/timeout, auto-strip grounding `tools` saat `429` pada [functions/aiCore.cjs](functions/aiCore.cjs) dan [src/utils/aiCore.js](src/utils/aiCore.js), serta pembersihan kunci hardcoded di [scripts/translate-instructions.cjs](scripts/translate-instructions.cjs).

> Riwayat rilis v1.2.30 ke bawah diarsipkan di [`docs/PROGRESS_ARCHIVE.md`](docs/PROGRESS_ARCHIVE.md).

## Known Issues & Pitfalls
- **ESLint:** jangan tambah `--max-warnings 0` sebelum 617 warning historis dibereskan.
- **Node 24 ESM:** import lokal antar `src/utils/*.js` yang diuji `node` wajib berekstensi `.js`; import JSON wajib `with { type: 'json' }`.
- **Rilis:** selalu `--project hexa-life`; rules hanya dari `E:\CODING\hexa-life\`; `dist/ota/version.json` hanya dibuat `npm run build:ota`.

## Next Step Exact
1. Pantau `https://logym.web.app/ota/version.json` (`1.2.32`) dan uji OTA di APK (buka ulang aplikasi).
2. Cek tampilan kartu Pemulihan dan skor tidur riwayat di produksi (`https://logym.web.app`).
