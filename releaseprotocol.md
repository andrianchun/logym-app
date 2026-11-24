# Logym App Release Protocol (`releaseprotocol.md`)

Mengacu pada [`E:\CODING\.agent\skills\release-protocol\SKILL.md`](file:///e:/CODING/.agent/skills/release-protocol/SKILL.md).

## 1. Aturan Mutlak Rilis (Anti-Gagal)
1. **`dist/ota/version.json` hanya dibuat oleh `npm run build:ota`.** Jangan pernah membuat `public/ota/version.json`.
2. **Naikkan `package.json` sebelum build apa pun** (`__APP_VERSION__` di-inject Vite saat build).
3. **Deploy wajib menyasar `--project hexa-life`** (`.firebaserc` juga menarget `hexa-life` / `logym`), dan hanya men-deploy `hosting` / `functions:logym` (`rules` dikelola terpusat di `E:\CODING\hexa-life\`).
4. **Aset Native (`android/app/src/main/res/`):** File seperti `res/raw/timer_end.wav` **tidak ikut OTA** — bila berubah, wajib rilis APK baru (Jalur B).
5. **Anti-Bloat APK:** `npm run sync:android` otomatis menjalankan `scripts/strip-android-assets.js`.
6. **Jangan pakai link Google Drive** untuk APK; gunakan URL permanen `https://logym.web.app/apk/logym-latest.apk`.

## 2. Perintah Rilis
```bash
npm run release "Catatan rilis singkat"
npm run release minor "Fitur besar baru"
npm run release force "Perbaikan bug kritis"
```
Jika ada perubahan native di `android/` atau `res/raw/`:
1. Naikkan `versionCode` & `versionName` di `android/app/build.gradle`.
2. Jalankan `npm run sync:android` lalu build release APK di Android Studio / Gradle.
3. Salin APK ke `public/apk/logym-latest.apk`, lalu jalankan `npm run release force apk "Pembaruan native"`.

## 3. Verifikasi Pra- & Pasca-Rilis
- Jalankan seluruh unit test (`workoutCalc`, `historySync`, `dashboardCalc`, `aiAgentContext`, `otaManifest`, `exerciseKind`, `logyNotif`, `missedDays`).
- Jalankan `npm run build` dan `node --check functions/index.js`.
- Cek `https://logym.web.app/ota/version.json` dan perbarui kartu Logym di [`E:\CODING\hexaverse-app\public\index.html`](file:///e:/CODING/hexaverse-app/public/index.html) lalu deploy hosting Hexaverse.
