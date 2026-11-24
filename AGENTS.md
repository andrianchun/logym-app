# LOGYM — Panduan Agen & Teknis (`AGENTS.md`)

Mengacu penuh pada konstitusi global [`E:\CODING\AGENTS.md`](file:///e:/CODING/AGENTS.md) dan [`AUDIT.md`](./AUDIT.md).

- **Ringkasan Aplikasi:** Pelacak latihan gym, volume tonase, 1RM, program latihan, komunitas, & AI Coach Logy.
- **Tech Stack:** React 18 + Vite + Tailwind CSS v3 + Capacitor + Firebase (`hexa-life`, hosting target `logym` & `logymassets`, Cloud Functions `logymAiChat`/`logymAiVision` `codebase: "logym"`).
- **Rules & Indexes Terpusat:** Master `firestore.rules`, `firestore.indexes.json`, dan `storage.rules` untuk `hexa-life` dikelola **eksklusif dari [`E:\CODING\hexa-life\`](file:///e:/CODING/hexa-life)** — jangan menambah `"firestore"` ke `firebase.json` lokal.
- **5 Pilar Enterprise (`AUDIT.md`) & Integritas Data:**
  1. **SSOT Engine:** Satu rumus kalkulasi bersama (`workoutCalc.js`).
  2. **Zero-Trust Gateway:** Bersihkan seluruh payload Firestore dari `undefined` via `cleanFirestoreData()`.
  3. **Log Key & Duration:** Gunakan format `${ex.id}-${workoutId}` dan `calcFallbackDurationSecs` (monotonik).
  4. **Skalabilitas 1 MiB:** Kompres deret data via `summarizeHeartRate`, `compactDayBioData`, & `dayFingerprint`.
  5. **5-Layer Matrix & Modal Lock:** Uji di Floating Bar, Immersive, Tab Latihan, Kalender, Cloud Sync; modal pakai `overflow = 'hidden'`, `data-close-modal="true"`, YouTube `postMessage`.
- **AI Domain Lock (Coach Logy):** Terkunci khusus pada gym, latihan beban, kebugaran, & nutrisi olahraga. Tolak topik di luar olahraga, dilarang mengarang beban/repetisi, gunakan ringkasan konteks hemat token.
- **Updater & Perintah Baku:** Capgo OTA (`/ota/version.json`); `npm run dev`, `npm run build`, `npm run sync:android`, dan suite test `node src/utils/*.test.mjs`.
- **Dokumen Terkait:** [`design.md`](./design.md), [`SCHEMA.md`](./SCHEMA.md), [`PROGRESS.md`](./PROGRESS.md), [`releaseprotocol.md`](./releaseprotocol.md), [`AUDIT.md`](./AUDIT.md), [`VIDEO_ASSETS_MONITOR.md`](./VIDEO_ASSETS_MONITOR.md).
