# LOGYM — Progress Log (`PROGRESS.md`)

- **Versi Berjalan (Live):** `1.2.31` (dirilis 15 Desember 2026)
- **Status Lokal:** Sinkron penuh dengan versi `v1.2.31` live.

## Active Context
- **Repo:** `e:\CODING\logym.app` (branch `main`, target Firebase `logym` / `logymassets` / Functions `codebase: "logym"`). Master Firestore & Storage rules berada eksklusif di `E:\CODING\hexa-life\`.

## Rilis v1.2.31 (15 Desember 2026)
- **Stabilitas `_shared/aiCore`:** Prioritas model stabil (`gemini-3.5-flash-lite` → `gemini-3-flash-preview`), cooldown model 3 menit pada error `503`/timeout, auto-strip grounding `tools` saat `429` pada [functions/aiCore.cjs](functions/aiCore.cjs) dan [src/utils/aiCore.js](src/utils/aiCore.js), serta pembersihan kunci hardcoded di [scripts/translate-instructions.cjs](scripts/translate-instructions.cjs).

## Rilis v1.2.30 (15 Desember 2026)
- **Penyelarasan ke `_shared/aiCore`:** Menyelaraskan [functions/index.js](functions/index.js) (`logymAiChat`, `logymAiVision`), [src/utils/aiVision.js](src/utils/aiVision.js), dan [src/utils/aiAgent.js](src/utils/aiAgent.js) dengan [src/utils/aiCore.js](src/utils/aiCore.js) serta [functions/aiCore.cjs](functions/aiCore.cjs) (rolling model-first, `thinkingConfig`, `skipModel`, cooldown `429`, filter `!p.thought`, batas waktu `14–45` detik, serta pesan galat tanpa istilah teknis penyedia), sekaligus menyinkronkan 9 kunci Google sehat di `functions/.env`.

## Rilis v1.2.29 (14 Desember 2026)
- **Sync Anti-Wipeout (Insiden 19):** Fix React 18 batching × `mainBaselineRef` (`canTakeMainServerField` di `src/utils/historySync.js`, `prevBaselineSnapshot`/`applyServerField` & guard `attemptSave` di `src/App.jsx`, plus regression test & invariant di `tools/audit-sync-invariants.mjs`).
- **Login Achievement Guard:** Cegah popup pencapaian (`Architect of Fate`, `Enduring Soul`) muncul otomatis saat login awal / hidrasi server (`src/utils/achievementGuard.js` + test).
- **Foto Profil & Komunitas:** Hidrasi `data.photoURL` dari Firestore di `App.jsx`, hapus `crossOrigin="anonymous"` pada `<img>` tampilan biasa (6 komponen) agar gambar `hexa-life.firebasestorage.app` tampil di semua origin, dan cegah `ShareCardGenerator` menghapus `customCardBg` saat `onError`.
- **Scroll-Lock & Navigasi:** Fix `EmptyWorkoutState` & `index.css` `:not([data-no-scroll-lock="true"])` + hapus duplikat lock di `DashboardModals`, `ExerciseDetailModal`, `ProgramTab` agar Dasbor selalu bisa di-scroll & Back button tidak terhijack.
- **Latihan, SSOT & Program:** Fix `ConfirmModal`, `useWakeLock` re-acquire, per-exercise timer di `ImmersiveWorkout`, celebration save sync di `WorkoutTab`, filter `warmup`/`done===false` di `workoutCalc`, Step 8 & imperial di `ProgramQuestionnaireModal`/`aiAgent`.
- **Dashboard, Biometrik, Kalender & Sync:** Tambah `parseSleepHours` & `deleteSentinel` untuk `null`/`_manualFlags` di `buildBioDataWirePayload`, hapus `activityCalories` dari `HC_FIELDS`, perbaiki imperial & target keys di `DashboardTab`/`CalendarTab`, fix BLE cleanup & `achievements`.
- **Database, 3D, Media & AR:** Cache & fallback `ExerciseDbApi`, shared GLB protection di `exercise3dEngine`, MediaPipe/HXDAT Vite runtime cache, AR camera cleanup & `postureScorer` descent reset.
- **AI Coach, Komunitas, Sistem & Functions:** Abort/Stop, `orderBy`, safe cache & `lomealToday.kcal` di `GymAIChat`/`aiAgent`; klik followers/admin panel/upload path di `ProfileModal`/`SharedProfileView`/`BugReportModal`; semver OTA, permission reminder, onboarding DOB step, cleanup `EditModeTab`, serta `functions/index.js` (`checkRateLimit` ordering + `SERVER_DOMAIN_GUARD` untuk OpenAI).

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
