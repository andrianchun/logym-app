# LOGYM — Panduan Agen & Teknis (`AGENTS.md`)

Mengacu penuh pada konstitusi global [`E:\CODING\AGENTS.md`](file:///e:/CODING/AGENTS.md), [`E:\CODING\DESIGN.md`](file:///e:/CODING/DESIGN.md), dan [`AUDIT.md`](./AUDIT.md).

## 1. Gerbang Eksekusi Wajib (MUTLAK — Berlaku di Semua Chat)
- **Baca Kontrak Sebelum Edit:** Wajib baca [`E:\CODING\AGENTS.md`](file:///e:/CODING/AGENTS.md), [`PROGRESS.md`](./PROGRESS.md), [`SCHEMA.md`](./SCHEMA.md), dan [`design.md`](./design.md) sebelum mengubah kode. Lakukan *Surgical Edit* berbasis *root-cause* (dilarang *band-aid fix* `try/catch` kosong).
- **Localhost-First & Stop Sebelum ACC:** Setelah selesai koding, jalankan unit test, build check, [`pre-flight-audit`](file:///e:/CODING/.agent/skills/pre-flight-audit/SKILL.md) (**Mode Gelap/Terang**, **HP ~375px & PC ~1440px**, **Bahasa seragam**), lalu nyalakan `npm run dev` dan serahkan URL `localhost` ke user. **DILARANG KERAS** menaikkan versi, `git push`, atau `firebase deploy` ke `live` sebelum user meninjau di `localhost` dan mengetik **`"release"`** / **`"rilis"`** *(pakai Preview Channel jika butuh tes perangkat lain)*.
- **Trigger Perintah:** `"audit"` → [`pre-flight-audit`](file:///e:/CODING/.agent/skills/pre-flight-audit/SKILL.md); `"release"`/`"rilis"` → [`release-protocol`](file:///e:/CODING/.agent/skills/release-protocol/SKILL.md) + update [`PROGRESS.md`](./PROGRESS.md) & [`hexaverse-app/public/index.html`](file:///e:/CODING/hexaverse-app/public/index.html); `"new app [nama]"` → [`new-app-scaffolder`](file:///e:/CODING/.agent/skills/new-app-scaffolder/SKILL.md).
- **Standar UI & Blaze Guard:** Lantai tipografi mutlak **16px (`1rem` / minimal `text-sm`, dilarang font mikro `8px`–`13px`)**, dilarang *nested cards* / ikon dekoratif / label dwibahasa, toast tengah layar tanpa ikon, query `getDocs`/`onSnapshot` memakai `limit()` + `unsubscribe()`, Cloud Functions memakai `maxInstances`.

## 2. Arsitektur, Integritas Data, & Domain Teknis
- **Ringkasan & Stack:** Pelacak latihan gym, volume tonase, 1RM, program, komunitas, & AI Coach Logy (`React 18 + Vite + Tailwind v3 + Capacitor + Firebase hexa-life`, hosting target `logym` & `logymassets`, Cloud Functions `codebase: "logym"`).
- **Rules & Indexes Terpusat:** Master `firestore.rules`, `firestore.indexes.json`, dan `storage.rules` untuk `hexa-life` dikelola **eksklusif dari [`E:\CODING\hexa-life\`](file:///e:/CODING/hexa-life)** — dilarang menambah `"firestore"`/`"storage"` ke `firebase.json` lokal.
- **5 Pilar Enterprise (`AUDIT.md`) & Skalabilitas 1 MiB:**
  1. **SSOT Engine:** Satu rumus kalkulasi bersama (`workoutCalc.js`).
  2. **Zero-Trust Gateway:** Bersihkan seluruh payload Firestore dari `undefined` via `cleanFirestoreData()`.
  3. **Log Key & Duration:** Format `${ex.id}-${workoutId}` dan `calcFallbackDurationSecs` (monotonik).
  4. **Skalabilitas 1 MiB:** Kompres deret data via `summarizeHeartRate`, `compactDayBioData`, `buildBioDataWirePayload` (`deleteField()`), `compactExerciseSnapshot`, & `dayFingerprint`.
  5. **5-Layer Matrix & Modal Lock:** Uji di Floating Bar, Immersive, Tab Latihan, Kalender, Cloud Sync; modal pakai `overflow = 'hidden'`, `data-close-modal="true"`, YouTube `postMessage`.
- **AI Domain Lock (Coach Logy):** Terkunci khusus pada gym, latihan beban, kebugaran, & nutrisi olahraga. Tolak topik di luar olahraga, dilarang mengarang beban/repetisi, gunakan ringkasan konteks hemat token.
- **Updater & Perintah Baku:** Capgo OTA (`/ota/version.json`); `npm run dev`, `npm run build`, `npm run sync:android`, dan suite test `node src/utils/*.test.mjs`.
- **Dokumen Terkait:** [`design.md`](./design.md), [`SCHEMA.md`](./SCHEMA.md), [`PROGRESS.md`](./PROGRESS.md), [`releaseprotocol.md`](./releaseprotocol.md), [`AUDIT.md`](./AUDIT.md), [`VIDEO_ASSETS_MONITOR.md`](./VIDEO_ASSETS_MONITOR.md).
