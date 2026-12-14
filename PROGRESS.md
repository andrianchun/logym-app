# LOGYM — Progress Log (`PROGRESS.md`)

- **Versi Berjalan (Live):** `1.2.28` (dirilis 14 Desember 2026)
- **Status Lokal:** Sinkronisasi preferensi tema/bahasa lintas-app (`hexaPrefs`), `SCHEMA.md`, dan `docs/`

## Active Context
- **Repo:** `e:\CODING\logym.app` (branch `main`, target Firebase `logym` / `logymassets` / Functions `codebase: "logym"`). Master Firestore & Storage rules berada eksklusif di `E:\CODING\hexa-life\`.

## Rilis v1.2.28 (14 Desember 2026)
- Menambahkan sinkronisasi preferensi tema & bahasa lintas-app (`src/utils/hexaPrefs.js` + integrasi `App.jsx`), pembaruan kontrak `SCHEMA.md`, serta `docs/`.

## Rilis v1.2.27 (13 Desember 2026)
1. **Keamanan & Blaze:** rules ketat (`logymNotBanned()`, blokir self-unban/counter komunitas), `SERVER_DOMAIN_GUARD` + batas payload AI di `functions/index.js`, security headers + Anti-IDM di `firebase.json`, `limit()` pada seluruh query list, `cleanFirestoreData` di semua tulis cloud, kompresi WebP sebelum upload.
2. **Sync PWA ↔ APK:** hapus loop ping-pong `lomealSync`, guard `main` vs `history`, `mainBaselineRef` di-seed, `fromCache` tak menghapus tanggal, `reconcileHistory` menggabungkan sesi `completed` + Health Connect; guard permanen di `tools/audit-sync-invariants.mjs` (Insiden 13–17).
3. **Latihan & Health Connect:** semua latihan bisa jadi Sesi Ekstra (`adhoc` `planned`, tampil di APK), sesi ganda Samsung Health dibersihkan (`pruneConflictingExternalWorkouts`), popup `Target Terlampaui!` & toast sesi perangkat lain tak muncul tiap buka.
4. **UI:** BottomNav kapsul melebar mulus ala Lomeal, header Dasbor 2 baris, tanpa kotak-dalam-kotak di Pengaturan, bendera SVG offline di Pilih Bahasa (`country-flag-icons`), fix outline fokus input.
5. **i18n 78 bahasa:** ekstraktor frasa + template dinamis (`tools/sync-locales.mjs`), tanggal mengikuti bahasa aktif, `public/locales/*.json` ter-sync penuh.
6. **Coach Logy:** chat kembali ke sesi terakhir & langsung di pesan terbawah (`src/utils/chatSessions.js`, Insiden 18).
7. **Backup:** Bagikan/Salin JSON + Impor JSON (Anti-Wipeout) tanpa download file.

## Known Issues & Pitfalls
- **ESLint:** jangan tambah `--max-warnings 0` sebelum 617 warning historis dibereskan.
- **Node 24 ESM:** import lokal antar `src/utils/*.js` yang diuji `node` wajib berekstensi `.js`; import JSON wajib `with { type: 'json' }`.
- **Rilis:** selalu `--project hexa-life`; rules hanya dari `E:\CODING\hexa-life\`; `dist/ota/version.json` hanya dibuat `npm run build:ota`.

## Next Step Exact
1. Pantau `https://logym.web.app/ota/version.json` dan uji OTA di APK (buka ulang aplikasi).
2. Tes manual: sync Sesi Ekstra PWA → APK, buka Coach Logy di sesi terakhir, ganti bahasa.
