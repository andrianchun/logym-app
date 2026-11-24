# LOGYM — Progress Log (`PROGRESS.md`)

- **Versi Berjalan:** `1.2.22`
- **Status Repo GitHub:** Terhubung ke `https://github.com/andrianchun/logym-app.git`

## Fitur Aktif
- Pelacak latihan gym, 1RM, kalender riwayat, active session multi-device, & Apple Health / Health Connect sync
- Komunitas (`community_posts`, follow, blokir, leaderboard mingguan, moderasi admin)
- AI Coach Logy (`logymAiChat`, `logymAiVision`)
- Standar Emas `UpdaterAlert` (Solid Bottom Sheet + 60fps crawler + Forced mode) & OTA Capgo

## Audit & Pembaruan Terakhir (2026-11-24)
- Menghapus blok `"firestore"` dari `logym.app/firebase.json` & menghapus `firestore.rules` vestigial agar tidak pernah menimpa rules produksi `hexa-life` (master kini di `E:\CODING\hexa-life\`)
- Menghapus sisa Netlify (`netlify.toml`, folder `netlify/`), 16 gambar duplikat `public/* 2.webp` yang tidak terpakai, serta skrip temp lama
- Menambahkan `users.json` ke `.gitignore` & `git rm --cached users.json` tanpa menghapus file lokal
- Menambahkan `setGlobalOptions({ maxInstances: 10 })` pada Cloud Functions `logym`, `src/styles/tokens.css`, serta `<Button>` & `<Dialog>` standar

## Next / Pending
- Audit berkala keseragaman bahasa ID/EN dan kontras Light/Dark di seluruh modal komunitas & analitik
- Tambahkan batas `limit()` pada beberapa query `getDocs` sekunder agar efisien di skala 1.000+ user
