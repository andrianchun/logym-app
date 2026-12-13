# LOGYM — Progress Log (`PROGRESS.md`)

- **Versi Berjalan (Live):** `1.2.26`
- **Status Repo GitHub:** Terhubung ke `https://github.com/andrianchun/logym-app.git`

## Fitur Aktif
- Pelacak latihan gym, volume tonase, 1RM, kalender riwayat, active session multi-device, & Apple Health / Health Connect sync
- Komunitas (`community_posts`, follow, blokir, leaderboard mingguan, moderasi admin)
- AI Coach Logy (`logymAiChat`, `logymAiVision`)
- Standar Emas `UpdaterAlert` (Solid Bottom Sheet + 60fps crawler + Forced mode) & OTA Capgo

## Audit & Pembaruan Terakhir (2026-12-13 — v1.2.26)
- Pemolesan desain & anti-slop UI (lantai tipografi 16px, focus ring keyboard & scrollbar transparan, kunci scroll `html`+`body`, auto-center strip horizontal via `src/utils/stripCenter.js`, penghapusan teks gradien/glow/animasi loop non-live/emoji/badge jumlah, tombol header 44px)
- Perbaikan akar masalah loop penulisan Firestore `LogymSync` (`src/App.jsx`: kunci dedup tanpa `updatedAt` + stabilisasi state `onSnapshot` `lomealSync`)
- Proteksi media anti-IDM (`.hxdat` / `ProtectedLoopVideo.jsx` + `audit-anti-idm.mjs`) serta komponen 3D/AR/tempo yang ikut di working tree

## Pembaruan Sebelumnya (2026-11-25 — v1.2.25)
- Menyeragamkan toast notifikasi cloud (`formatCloudErrorToast` + `<LogymToast>` tengah layar 16px tanpa path/jargon teknis & guard `autoDismissMs: 0` minimal 16px) sesuai `DESIGN.md`
- Menanamkan gerbang mutlak **Localhost-First & Stop Sebelum ACC `release`/`rilis`** langsung ke `AGENTS.md` di seluruh proyek ekosistem `E:\CODING`
- Memperbaiki akar masalah batas 1 MiB `history_years/{year}` (`v1.2.24`, `historySync.js` + `App.jsx`): pengiriman `deleteField()` nyata via `buildBioDataWirePayload` untuk log intraday >14 hari, perampingan snapshot `compactExerciseSnapshot` / `compactWorkout`, self-healing server (`buildServerCompactionPatch` & `buildEmergencyYearCompactPatch`), serta pemadatan `history_backups`

## Pembaruan Sebelumnya (2026-11-24)
- Menghapus blok `"firestore"` dari `logym.app/firebase.json` & menghapus `firestore.rules` vestigial agar tidak pernah menimpa rules produksi `hexa-life` (master kini di `E:\CODING\hexa-life\`)
- Menghapus sisa Netlify (`netlify.toml`, folder `netlify/`), 16 gambar duplikat `public/* 2.webp` yang tidak terpakai, serta skrip temp lama
- Menambahkan `users.json` ke `.gitignore` & `git rm --cached users.json` tanpa menghapus file lokal
- Menambahkan `setGlobalOptions({ maxInstances: 10 })` pada Cloud Functions `logym`, `src/styles/tokens.css`, serta `<Button>` & `<Dialog>` standar

## Next / Pending
- Audit berkala keseragaman bahasa ID/EN dan kontras Light/Dark di seluruh modal komunitas & analitik
- Tambahkan batas `limit()` pada beberapa query `getDocs` sekunder agar efisien di skala 1.000+ user
