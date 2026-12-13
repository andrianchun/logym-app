# LOGYM MASTER ARCHITECTURE, AUDIT & ENGINEERING BLUEPRINT

> **PANDUAN UNTUK AI & DEVELOPER:**
> File ini adalah **Kompas Utama Arsitektur Logym**. Setiap kali pengguna meminta untuk *"audit"*, *"debug"*, atau *"analisis bug"*, AI/IDE **WAJIB membaca dokumen ini terlebih dahulu** untuk memahami cara kerja seluruh subsistem, mematuhi aturan *DOs & DON'Ts*, dan memastikan tidak ada efek samping (*side-effects*) yang merusak bagian lain.

---

## 1. Peta Arsitektur & Alur Data Logym (Data Flow Map)

Aplikasi Logym bekerja dengan 7 subsistem utama yang saling terhubung:

```
                                  ┌───────────────────────────────┐
                                  │      FIRESTORE CLOUD DB       │
                                  │  - logym_users/{uid} (Main)   │
                                  │  - history_years/{year} (Logs)│
                                  └───────────────┬───────────────┘
                                                  ▲
                                                  │ (Zero-Trust Gateway: cleanFirestoreData)
                                                  ▼
┌─────────────────────────────────────────────────┴─────────────────────────────────────────────────┐
│                                       APP.JSX (CORE ENGINE)                                       │
│  - State Management (History, Programs, ExerciseLibrary, Profile, ActiveSession)                  │
│  - Cloud Auto-Save (Debounce 2s + Baseline Fingerprinting)                                        │
│  - Global Timer & Workout Lifecycle Coordinator                                                   │
└───────┬──────────────┬──────────────┬──────────────────┬─────────────────┬────────────────┬───────┘
        │              │              │                  │                 │                │
        ▼              ▼              ▼                  ▼                 ▼                ▼
 ┌─────────────┐┌─────────────┐┌─────────────┐    ┌─────────────┐    ┌─────────────┐ ┌─────────────┐
 │ WORKOUT TAB ││FLOATING BAR ││ IMMERSIVE   │    │CALENDAR TAB │    │PROGRAM/DB   │ │OTA UPDATER  │
 │ & ACTIVE LOG││ (MINI HUD)  ││ WORKOUT HUD │    │ & RIWAYAT   │    │  CATALOG    │ │  (CAPGO)    │
 └──────┬──────┘└──────┬──────┘└──────┬──────┘    └──────┬──────┘    └──────┬──────┘ └──────┬──────┘
        │              │              │                  │                  │               │
        └──────────────┴──────────────┴──────────────────┴──────────────────┴───────────────┘
                                              ▲
                                              │ (Satu Rumus Bersama / SSOT)
                               ┌──────────────┴──────────────┐
                               │     WORKOUTCALC.JS ENGINE   │
                               │ - Live & History Calories   │
                               │ - sessionSpanSeconds & Dur  │
                               │ - Actual Weight & 10RM Calc │
                               └─────────────────────────────┘
```

---

## 2. Metodologi Audit Enterprise: 5 Pilar Anti-Bug

Ketika melakukan investigasi bug atau menambahkan fitur baru, audit dilakukan dengan **5 Standar Wajib**:

### 1. SSOT (Single Source of Truth) — Satu Rumus untuk Semua
* **Prinsip**: Jangan pernah membuat dua rumus kalkulasi berbeda untuk data yang sama.
* **Contoh**: Kalori di Floating Bar, Immersive Workout, dan Kalender semuanya harus menggunakan engine yang sama di `src/utils/workoutCalc.js`.

### 2. Zero-Trust Gateway — Bersihkan Data Sebelum Menyentuh Storage/Cloud
* **Prinsip**: Jangan pernah mengasumsikan data memori bebas dari `undefined` atau format rusak.
* **Contoh**: Semua data yang dikirim ke Firestore (`setDoc`/`updateDoc`) **wajib** disaring lewat `cleanFirestoreData()`.

### 3. Invariant State Machine — Kunci Nilai-Nilai Mutlak
* **Prinsip**: State aplikasi tidak boleh melanggar logika fisik manusia.
* **Contoh**: Sesi yang memiliki 12 set tercentang **mustahil berdurasi 0 menit**. Durasi sesi lama tidak boleh ditimpa menjadi lebih kecil saat menambah sesi baru.

### 4. Automated Regression Testing (`*.test.mjs`)
* **Prinsip**: Setiap bug yang pernah ditemukan dan diperbaiki **wajib dibuatkan unit test otomatis** agar tidak pernah kambuh di rilis mendatang.
* **Jalankan tes kapan saja dengan**:
  ```bash
  node src/utils/workoutCalc.test.mjs
  node src/utils/historySync.test.mjs
  node src/utils/dashboardCalc.test.mjs
  node src/utils/aiAgentContext.test.mjs
  node src/utils/mediaParsing.test.mjs
  node src/utils/tempoEngine.test.mjs
  node src/utils/postureScorer.test.mjs
  node scripts/otaManifest.test.mjs
  node tools/audit-anti-idm.mjs
  ```

### 5. Cross-Subsystem Impact Matrix (Matriks 5 Layer)
Setiap perubahan pada struktur latihan atau timer wajib lolos verifikasi di 5 layar:
1. **Live Floating Bar**: Stopwatch jalan, kalori bertambah tiap centang set, nama latihan akurat.
2. **Immersive Workout**: Video memutar, kalori & waktu sinkron dengan floating bar.
3. **Program & Database Tab**: Ganti latihan tidak memicu toast error, filter responsif di mobile.
4. **Calendar Tab**: Status (Sedang Berlangsung vs Selesai) akurat, durasi > 0, riwayat tidak tertimpa.
5. **Cloud Sync**: Ikon sinkronisasi hijau, tidak ada error `setDoc`, backup otomatis jalan.

---

## 3. DOs & DON'Ts Mendalam per Komponen

---

### A. Workout Engine, Logging, & Multi-Session

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Gunakan format kunci log majemuk**: Kunci log set selalu mendukung format `${ex.id}-${workoutId}` dan fallback ke `${ex.id}`. | ❌ **Jangan asumsikan kunci log hanya berupa ID angka (`logs[ex.id]`)**, karena dalam multi-sesi kuncinya adalah `${ex.id}-${workoutId}`. |
| ✅ **Lindungi durasi sesi lama**: Saat menyimpan sesi baru, durasi sesi lain di hari yang sama tidak boleh turun (`Math.max(durationSecs, existingSecs)`). | ❌ **Jangan menimpa `w.duration` dengan `00:00`** hanya karena selisih stempel waktu terbaca 0 detik. |
| ✅ **Gunakan Fallback Fisik Realistis**: Jika user mencentang set secara instan, gunakan `calcFallbackDurationSecs` (minimal 1.5 menit per set yang diselesaikan). | ❌ **Jangan menghapus log latihan sesi lain** saat memfinalisasi satu sesi tertentu (selalu gunakan `splitSessionLogs`). |

---

### B. Kalkulasi Kalori & Durasi (`workoutCalc.js`)

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Hitung kalori live = Baseline Waktu + Tambahan Intensitas Set**: Setiap set yang dicentang langsung menambah kalori live secara *real-time*. | ❌ **Jangan hitung kalori live hanya dari durasi jalan santai**, set-set yang sudah selesai wajib menyumbang kalori ekstra. |
| ✅ **Sinkronkan angka live dengan angka riwayat**: Gunakan konstanta MET yang seragam (`WORKOUT_MET = 6.0`, baseline `2.5 MET`, TUT `4 detik/rep`). | ❌ **Jangan biarkan Floating Bar menampilkan 4 kcal sementara Kalender menampilkan 150 kcal** untuk sesi yang sama. |
| ✅ **Deteksi jenis latihan (Kardio vs Beban)**: Set kardio/waktu menghitung jarak/durasi, set beban menghitung repetisi & beban aktual alat. | ❌ **Jangan hitung beban dasar alat dua kali** (selalu gunakan `getSetActualWeight`). |

---

### C. Cloud Sync, Firestore, & Local Storage (`historySync.js` & `App.jsx`)

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Sanitasi rekursif dengan `cleanFirestoreData`**: Hapus semua nilai `undefined` di semua tingkatan objek/array sebelum dikirim ke `setDoc`/`updateDoc`. | ❌ **Jangan kirim objek mentah JavaScript yang memuat `undefined` ke Firestore** — Firestore akan langsung crash! |
| ✅ **Gunakan Debounce Ekor (2 detik)**: Berikan jeda 2 detik setelah perubahan terakhir selesai sebelum mengirim data ke cloud. | ❌ **Jangan gunakan throttle kaku** yang membuang centang set terakhir pengguna saat aplikasi ditutup. |
| ✅ **Gunakan Sidik Jari Baseline (`dayFingerprint`)**: Bandingkan hash data lokal dengan data server untuk mencegah penimpaan data antar HP/perangkat. | ❌ **Jangan geser baseline sebelum tulisan cloud sukses**, karena jika gagal offline, data bisa tertimpa versi server yang lebih usang. |

---

### D. Modal, Dialog, Navigation, & Video Carousel

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Kunci Scroll Background**: Saat modal dibuka, terapkan `document.body.style.overflow = 'hidden'`, `touchAction = 'none'`, dan `overscroll-contain`. | ❌ **Jangan biarkan gestur scroll di dalam modal menggerakkan halaman di belakangnya (*scroll chaining*)**. |
| ✅ **Gunakan Iframe YouTube Statis**: Gunakan `src` statis konstan dan kendalikan play/pause lewat `postMessage` (`playVideo` / `pauseVideo`). | ❌ **Jangan ubah `iframe.src` secara dinamis saat swipe carousel**, karena browser akan mencemari *history stack* dan merusak tombol *Back*. |
| ✅ **Pasang `data-close-modal="true"`**: Berikan atribut ini pada tombol tutup modal agar tombol *Back* Android/browser menutup modal secara instan. | ❌ **Jangan gunakan tombol penutup tanpa label yang jelas** sehingga handler popstate global kebingungan mencari elemen penutup. |

---

### E. OTA Updater & Rilis (`build-ota.js` & `release.js`)

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Kecualikan aset web non-mobile**: Selalu abaikan folder `generator-site/**`, `generator/**`, dan `apk/**` saat membuat paket zip OTA. | ❌ **Jangan sertakan folder generator mandiri ke dalam bundle OTA**, karena akan menggandakan ukuran download dari ~60 MB menjadi 128 MB! |
| ✅ **Tampilkan Status Ekstraksi Transparan**: Saat unduhan mencapai 100%, ubah status menjadi *"Mengekstrak & memasang..."* dengan animasi halus. | ❌ **Jangan biarkan progress bar diam membeku di angka 70% atau 100%** tanpa memberi tahu bahwa aplikasi sedang mengekstrak file ke penyimpanan lokal. |
| ✅ **Rilis selalu lewat `npm run release`**: Script ini otomatis menaikkan versi, mem-build OTA, membersihkan cache Firebase, mendeploy, dan melakukan git push. | ❌ **Jangan buat file `public/ota/version.json` secara manual**, file manifest hanya boleh dibuat otomatis oleh build script. |

### 3.8. Subsistem Media Video & Thumbnail Latihan (`exercise-assets`)

| DOs (Wajib Dilakukan) | DON'Ts (Dilarang Keras) |
|---|---|
| ✅ **Wajib Gunakan Video Codec H.264 (avc1/yuv420p Baseline)**: Semua file MP4 baik video AI maupun backup YouTube wajib di-encode dengan H.264 standar agar 100% kompatibel di Android WebView, iOS Safari, dan Chrome. | ❌ **Jangan biarkan video berformat AV1 (av01) atau VP9**, karena Android WebView tidak memiliki hardware decoder AV1 sehingga video akan macet dan hanya menampilkan kotak hitam dengan ikon play rusak! |
| ✅ **Format Gambar Wajib WebP Sejati (True WebP)**: Gambar thumbnail `.webp` wajib memiliki header magic bytes `RIFF....WEBP` dengan ukuran terkompresi (~80-150 KB). | ❌ **Jangan me-rename file `.png` menjadi `.webp` tanpa re-encoding**, karena browser akan mendeteksi `Content-Type: image/webp` mismatch dengan isi PNG dan menyebabkan gambar tidak muncul / korup di kartu latihan. |
| ✅ **Preserve Semua Properti Media saat Enrich / Merge**: Komponen `DatabaseTab`, `WorkoutTab`, dan `ExerciseDetailModal` wajib memelihara `videoUrl`, `thumbnailUrl`, `gifUrl`, dan `ytVideo` saat menggabungkan latihan lokal dengan ExerciseDB online. | ❌ **Jangan biarkan spread `{ ...fullEx, ...ex }` menimpa `videoUrl` menjadi `undefined`** jika objek latihan di histori/program belum memiliki field tersebut. |
| ✅ **Zero-Download & Anti-IDM Mutlak**: Kemas video `.mp4`/`.webm` ke kontainer `HXVD\x01` (`.hxdat`) via `tools/pack-hxvd.mjs` dan putar off-DOM ke `<canvas>` (`ProtectedLoopVideo`); sintesis audio via Web Audio API in-memory (`src/utils/audio.js`). | ❌ **Jangan pakai `<video>`/`<audio>` di DOM, `new Audio()`, berkas mentah `.wav`/`.mp4`, atau tombol/atribut unduhan lokal (`a[download]`, `link.download`, `saveAs(`)** yang memicu popup IDM/download browser. |

---

## 4. Log Insiden Historis & Pelajaran Berharga

### Insiden 1: Firestore `setDoc()` Crash (25 Agustus 2026)
* **Gejala**: Menukar variasi latihan di Tab Program memicu toast merah `Unsupported field value: undefined`.
* **Pelajaran**: Filter `undefined` tingkat atas tidak cukup. Data nested dalam objek latihan dan profil user harus di-sanitize dengan `cleanFirestoreData()`.

### Insiden 2: Durasi Sesi 0 Menit saat Multi-Sesi (25 Agustus 2026)
* **Gejala**: Sesi *Legs and Core* yang sudah berjalan 30 menit durasinya berubah menjadi 0 menit saat sesi *Upper Body* ditambahkan di hari yang sama.
* **Pelajaran**: Finalisasi sesi otomatis tidak boleh mereset durasi sesi yang sudah ada. Jika stempel selisih 0 detik, gunakan batas bawah fisik realistis berdasarkan jumlah set tercentang.

### Insiden 3: Lonjakan Kalori Drastis Saat Resume (25 Agustus 2026)
* **Gejala**: Floating Bar bawah hanya membaca 24 kcal, begitu di-resume/disimpan melonjak jadi 152 kcal.
* **Pelajaran**: Floating Bar mencari set dengan `logs[ex.id]`, sedangkan set disimpan dengan `logs[`${ex.id}-${workoutId}`]`. Kunci majemuk harus selalu didukung oleh kalkulator live.

### Insiden 4: Ukuran Download OTA Membengkak 2x Lipat (25 Agustus 2026)
* **Gejala**: Download update OTA di HP mencapai 128 MB dan sangat lambat.
* **Pelajaran**: Script `build-generator-site.cjs` menyalin video ke `dist/generator-site`, dan `build-ota.js` tidak mengabaikannya, sehingga 60 MB video ter-zip dua kali. Mengabaikan `generator-site/**` langsung memangkas bundle menjadi 66 MB.

### Insiden 5: Video Freeze di Play Button & Thumbnail Corrupted (25 Agustus 2026)
* **Gejala**: Video kedua Smith Machine Squat hanya menampilkan tombol Play rusak tanpa video, Smith Machine Bench Press tidak memutar video di HP, dan thumbnail Cable Crossover tidak muncul / tampak rusak di kartu.
* **Pelajaran**:
  1. File video YouTube backup sebelumnya terunduh dengan codec modern **AV1 (av01)** yang tidak didukung WebView Android. Semua MP4 wajib ditranscode ke **H.264 Baseline**.
  2. Gambar thumbnail sebelumnya berupa file PNG 2.3 MB yang hanya diganti ekstensi `.webp`. Server mengirim header `image/webp` yang bentrok dengan payload PNG. Semua thumbnail wajib di-encode ke True WebP (~80 KB).
  3. `ExerciseDetailModal` dan `WorkoutTab` perlu menyinkronkan pemutaran HTML5 video saat swipe serta memelihara `videoUrl` saat enrichment.

### Insiden 6: Tombol "Lanjutkan Latihan" Mulai dari Awal & Risiko Rewrite Sesi Settle (25 Agustus 2026)
* **Gejala**: Saat membuka tab Latihan untuk sesi yang sudah selesai atau sedang berjalan separuh, tombol floating menampilkan "Lanjutkan Latihan" namun saat ditekan malah memulai latihan dari exercise index 0 (bukan latihan yang belum selesai), dan berisiko menimpa sesi yang sudah tersimpan di Firestore/kalender.
* **Pelajaran**:
  1. Sesi yang semua setnya selesai (`isAllSetsDone`) atau berstatus `completed` di histori hari ini **WAJIB** menampilkan status `"SESI SELESAI"` (Biru LOGYM, *disabled/non-clickable*) jika SEMUA sesi hari itu sudah tuntas.
  2. Saat sesi yang belum selesai dilanjutkan (*resume*), `proceedStartWorkout` dan `ImmersiveWorkout` **WAJIB** mendeteksi latihan pertama yang belum selesai (`firstIncompleteIndex`) menggunakan pembacaan log komposit (`ex.id`, `originalId`, `compoundKey`) dan langsung melompat ke posisi tersebut, tidak pernah mereset ke index 0.

### Insiden 7: Multi-Sesi False-Finish & Auto-Focus Target Sesi (25 Agustus 2026)
* **Gejala**: Hari latihan dengan lebih dari 1 sesi (misal Sesi 1 Push selesai, Sesi 2 Legs belum dilakukan) salah membaca status hari sebagai "SESI SELESAI" karena evaluasi `wInHistory` mencocokkan `programId` global alih-alih `workoutId` spesifik tiap sesi. Sesi 2 yang belum disentuh tidak otomatis terbuka dan tidak bisa dilanjutkan dari tombol utama.
* **Pelajaran**:
  1. **Isolasi Status Per Sesi**: Sesi dianggap selesai **HANYA JIKA** seluruh set dari latihan aktif di sesi tersebut sudah 100% `done || skipped`. Status hari tidak boleh mematikan tombol utama jika masih ada sesi lain yang belum tuntas.
  2. **Smart Session Routing**: Jika Sesi 1 selesai dan Sesi 2 belum selesai, tombol floating **WAJIB** tetap aktif (`"LANJUTKAN LATIHAN"` / `"MULAI LATIHAN"` bertema Biru LOGYM). Ketika diklik, aplikasi **WAJIB** meng-expand kartu Sesi 2, mengarahkan scroll ke kartu tersebut, dan langsung membuka Immersive Mode pada latihan pertama yang belum selesai di Sesi 2.
  3. **Auto-Expand Invariant**: Saat membuka tab Latihan, sistem secara otomatis mengekspansi sesi pertama yang belum selesai (`firstUnfinishedSession`), bukan selalu Sesi 1 yang sudah beres.

### Insiden 8: Ghost Calories pada 0-Done Sets & Penggabungan Latihan Antar Sesi (25 Agustus 2026)
* **Gejala**: 
  1. Latihan yang timer-nya berjalan 7 menit namun tidak ada satupun set yang dikerjakan (0 set selesai, semua skip/tidak dikerjakan) malah mendapat estimasi ~72 kcal.
  2. Saat menyimpan Sesi 1 (Upper Body Focus, 7 latihan), latihan dari Sesi 2 (Legs/Core, latihan 8-10) ikut digabung ke dalam daftar latihan Sesi 1 sehingga Sesi 1 tampak memiliki 10 latihan.
* **Pelajaran**:
  1. **Zero-Work Zero-Calorie Invariant**: Jika sebuah sesi memiliki daftar latihan dan jumlah set yang dicentang selesai adalah 0 (`totalDoneSets === 0`), `calculateSmartWorkoutCalories` dan `calculateLiveWorkoutCalories` **WAJIB** mengembalikan `0 kcal`. Tidak boleh ada pembagian kalori baseline untuk sesi kosong tanpa usaha.
  2. **Isolasi Latihan Antar Sesi (`splitSessionLogs`)**: `splitSessionLogs` **WAJIB** menerima `sessionExercises` dari sesi yang bersangkutan agar dapat memfilter kunci latihan secara tepat. Log dan daftar latihan milik Sesi 2 tidak boleh tertelan atau disalin ke `overriddenExercises` Sesi 1 saat disimpan.

### Insiden 9: Toggle Set pada Sesi Selesai Mengakibatkan Set Lain Undone (25 Agustus 2026)
* **Gejala**: Pada sesi yang sudah selesai dan tersimpan (seluruh set tercentang *done*), saat pengguna menekan tombol centang pada Set 1, Set 1 tetap *done* namun Set 2 dan Set 3 mendadak berubah menjadi *undone*.
* **Pelajaran**:
  1. **Unified History Fallback di `getSetLogs`**: `getSetLogs(ex, idToCheck)` di `App.jsx` sebelumnya mensyaratkan `ex?.workoutId`, padahal objek latihan dari `getBaseEx` tidak membawa `workoutId`. Hal ini menyebabkan `getSetLogs` gagal menarik log tersimpan dari `history[selectedDate]` dan malah menginstansiasi array template kosong `[done: false, done: false, done: false]`.
  2. **Resolusi Kunci Majemuk Lengkap**: `getSetLogs` **WAJIB** menyisir seluruh workout di `history[selectedDate]` dengan kandidat kunci: `idToCheck`, `ex.id`, `ex.originalId`, compound key `${id}-${workout.id}`, dan pencocokan prefiks. Dengan begitu, toggle set pada sesi yang telah selesai bekerja secara presisi (Set 1 menjadi *undone*, Set 2 & 3 tetap *done*).

### Insiden 10: Delay Scrollbar pada Swipe Down Immersive Mode & Inkonsistensi Alias Latihan (25 Agustus 2026)
* **Gejala**: 
  1. Saat mengusap ke bawah pada area video di Immersive Mode, browser WebView memunculkan scrollbar vertikal dan mengharuskan pengguna menggulir ke atas/bawah hingga mentok sebelum gesture minimize terpicu.
  2. Latihan dengan variasi nama seperti "Lat Pulldown" vs "Wide-Grip Lat Pulldown", "Cable Pull Through" vs "Pull Through", "Flat Dumbbell Bench Press" vs "Dumbbell Bench Press", "Cable Lateral Raises" vs "Cable Seated Lateral Raise", "Cable Triceps Pushdown" vs "Triceps Pushdown", dan "Rumanian Deadlift" vs "Romanian Deadlift" gagal mencocokkan video/thumbnail lokal resmi dan riwayatnya tidak terhubung.
* **Pelajaran**:
  1. **Instant Swipe-Down Minimization (`touch-none select-none`)**: Kontainer visual video di `ImmersiveWorkout.jsx` **WAJIB** memakai `touch-none select-none` dan mendeteksi tarikan ke bawah langsung di `onTouchMove`/`onRootTouchMove` (>35px) untuk memicu `handleMinimize()` seketika tanpa delay scrollbar native. Area picker bawah wajib dilengkapi `overscroll-contain scrollbar-none`.
  2. **Smart Alias Normalization (`cleanExerciseNameForMatching` & `findMatchingMasterExercise`)**: Seluruh pencarian latihan di `ImmersiveWorkout.jsx`, `ExerciseDetailModal.jsx`, `ExerciseCard.jsx`, dan `exerciseDbApi.js` **WAJIB** memakai fungsi normalisasi cerdas yang menangani typo fonetik (e.g. *rumanian* -> *romanian*), variasi alat/posisi (*cable*, *flat*, *wide-grip*), bentuk jamak (*raises* -> *raise*), dan singkatan (*rdl* -> *romanian deadlift*).
  3. **History Entity Merger (`isSameExerciseEntity`)**: Tab detail latihan **WAJIB** menggabungkan riwayat sesi untuk entitas yang sama (misal *Lat Pulldown* dan *Wide-Grip Lat Pulldown*) sehingga grafik progres dan 1RM selalu lengkap.

### Insiden 11: Penimpaan Sesi Ekstra & Pewarisan Durasi pada Multi-Sesi Adhoc (26 Agustus 2026)
* **Gejala**: Menyimpan sesi ekstra ke-2 di hari yang sama menimpa latihan dan log sesi ekstra ke-1 di histori, serta timer sesi baru mewarisi durasi sesi lama.
* **Pelajaran**:
  1. **Isolasi Simpan Sesi Adhoc**: Saat menyimpan sesi ekstra (`progId === 'extra'`), jika `fokusSesi === 'extra'` (atau sesi baru), sistem **WAJIB selalu membuat entri baru** (`workouts.push(...)`) dengan ID unik (`adhoc_${Date.now()}`). Penimpaan hanya boleh terjadi jika ada sesi adhoc belum selesai (`w.status !== 'completed'`) atau user secara spesifik menargetkan `w.id === fokusSesi`.
  2. **Isolasi Durasi & Timer**: Pembacaan durasi awal di `proceedStartWorkout` dan `activateWorkoutFromCard` untuk sesi `extra` **WAJIB mengabaikan** sesi adhoc yang sudah berstatus `completed`.
  3. **Identitas Sesi pada Edit**: Saat mengedit sesi adhoc di `handleEditPastWorkout`, `focusWorkoutId` dan `sessionToRun` **WAJIB disetel ke `w.id`** asli (bukan `'extra'`) agar operasi simpan mengenali sesi target secara presisi.

### Insiden 12: Desinkronisasi Timer Kardio (Treadmill) & Jam Dinding WebView Throttling (12 Oktober 2026)
* **Gejala**: 
  1. Timer treadmill/kardio di kartu latihan sering melambat atau beku saat layar ponsel dimatikan/background (`setInterval` throttled di WebView), sehingga catatan waktu berbeda jauh dari waktu nyata dan waktu yang tercatat di Floating Bar (kapsul waktu bawah).
  2. Saat pengguna berlari (misal 28 menit berdasarkan kapsul waktu) tanpa menyalakan timer play kecil per set, lalu mencentang selesai, durasi set tersimpan `0` / kosong sehingga rekap menit kardio dan kalori terbengkalai.
  3. Latihan multi-set kardio (misal 15 menit + 15 menit) saat dicentang berdekatan sebelum sesi selesai berisiko runtuh durasinya di `sessionSpanSeconds`.
  4. Penomoran latihan ekstra di header adhoc menampilkan nomor ganjil/lanjutan (misal nomor 5) padahal program utama hari itu tidak memiliki latihan (`activeProgramsList.length === 0`).
* **Pelajaran**:
  1. **Jam Dinding Wajib (`Date.now()`)**: Timer kardio dan rest timer di `ExerciseCard` maupun `ImmersiveWorkout` **WAJIB** berbasis jam dinding riil (`startTime`, `targetTime`, `mode`) dengan menghitung selisih nyata `Date.now() - startTime`. Tidak boleh hanya mengandalkan akumulator `timeLeft + 1` di dalam `setInterval`.
  2. **Sinkronisasi Terpusat (`logym_active_timer_change`)**: Event timer aktif disinkronkan antar-komponen via event bus window. Jika timer sedang berjalan saat tombol centang selesai ditekan, timer otomatis di-commit ke input durasi dan dimatikan tanpa menonaktifkan tombol centang.
  3. **Auto-Fill Kardio dari Sesi Berjalan**: Jika pengguna mencentang set kardio yang durasinya kosong sementara sesi sedang aktif (`workoutStartTime`), sistem secara otomatis mengisi durasi dari durasi sesi yang telah berjalan (`Date.now() - prevStamp`) serta menghitung estimasi jarak & kecepatan secara proporsional.
  4. **Multi-Set Cardio Lower Bound Invariant**: `sessionSpanSeconds` **WAJIB** memperhitungkan durasi riil multi-set kardio (`Math.max(stampSpan, totalSetSecs)`), mencegah durasi sesi terpangkas menjadi hitungan detik jika set dicentang hampir bersamaan.
  5. **Penomoran Adaptif Latihan Ekstra**: Jika tidak ada program utama yang aktif (`activeProgramsList.length === 0`), indeks penomoran latihan ekstra dimulai dari 1.

### Insiden 13: Loop Ping-Pong `1899` ↔ `1933` & `[Auto-Backup]` Berulang (13 Desember 2026)
* **Gejala**: Console terus membanjiri `[LogymSync] Terkirim ke Lomeal: {kcal: 1899}`, disusul `1933`, `[Sync] Perubahan lokal dipertahankan`, dan `[Auto-Backup]` berulang tanpa henti.
* **Akar Masalah**: Listener `onSnapshot(historyDocRef)` (`history_years/{year}`) ikut membaca `data?.lomealSync` yang hanya hidup di `mainDocRef` (`logym_users/{uid}`), sehingga tiap snapshot history me-reset `lomealToday`/`lomealTargets` ke `null` dan memicu siklus tulis balik. Selain itu `getLogymSyncKey` memakai `JSON.stringify` yang peka urutan key, dan `isUpdatingFromServer` dipakai bersama oleh `main` dan `history`.
* **Pelajaran**:
  1. `lomealSync` / `logymSync` **HANYA** boleh dibaca di `unsubscribeMain`, dilarang keras ada di `unsubscribeHistory`.
  2. `getLogymSyncKey` wajib memakai `stableStringify`.
  3. Pisahkan guard server `isUpdatingMainFromServerRef` dan `isUpdatingHistoryFromServerRef`, dan tahan efek otomatis mutasi `history` sampai `hasSyncedHistory` bernilai `true`.

### Insiden 14: Toast Sesi Perangkat Lain & Popup `"Target Terlampaui!"` Muncul Tiap Buka/Refresh (13 Desember 2026)
* **Gejala**: Setiap membuka app atau refresh `localhost`, selalu muncul toast `"Sesi latihan dari perangkat lain dilanjutkan."` serta modal selebrasi `"Target Terlampaui!"` padahal pengguna tidak sedang mencentang set apa pun.
* **Pelajaran**:
  1. Jalur `active_sessions` wajib mengecek `sessionContentFingerprint`, `isSessionAlreadyCompleted`, dan `shouldRestoreRemoteSession`, serta tidak meng-echo hasil hidrasi tanggal maupun hasil restore kembali ke Firestore; `clearCloudSession()` wajib membatalkan timer tertunda & menghapus `lyfit_active_session_<uid>`.
  2. Selebrasi 10RM di `ExerciseCard.jsx` & `ImmersiveWorkout.jsx` wajib dipersistensikan per hari (`readCelebrated10RM` / `writeCelebrated10RM`) dan **hanya** memicu popup/suara jika benar-benar didahului interaksi centang/timer selesai (`lastUserSetCheckAtRef`).

### Insiden 15: Tidak Semua Latihan Bisa Jadi Latihan Ekstra & Ekstra Tidak Sinkron ke APK (13 Desember 2026)
* **Gejala**: Gerakan yang sama dengan program hari itu atau di luar 100 hasil pertama tidak muncul saat ditambah sebagai Ekstra, dan kartu `Ekstra` yang baru ditambah hanya tampil di localhost.
* **Pelajaran**:
  1. Gunakan `filterDisplayExtraExercises` yang hanya menyaring instance ID yang sudah tersimpan di workout `adhoc`, bukan menyaring nama/ID program reguler. `AddExerciseModal.jsx` memakai pagination **"Tampilkan Lebih Banyak"** dan mempertahankan `exerciseId` ExerciseDB.
  2. Latihan Ekstra yang baru ditambah langsung disimpan sebagai workout `adhoc` berstatus `planned` di `history[date].workouts` lewat `upsertPlannedAdhocExercise` / `removePlannedAdhocExercise` agar langsung sinkron lintas perangkat (PWA ↔ APK).

### Insiden 16: Duplikat Samsung Health (`Lainnya`) Menumpuk di Atas Sesi Logym (13 Desember 2026)
* **Gejala**: Sesi `Samsung Health: Lainnya` (mis. `709 kcal`) muncul berdampingan dengan `Legs & Core` (`352 kcal`) di Kalender sehingga kalori harian terhitung ganda.
* **Pelajaran**:
  1. `isWorkoutConflict` wajib memakai `getWorkoutTimeRange` (mendukung `startTime`/`endTime` maupun `startDate`/`endDate`), mengabaikan sesi `planned`, dan mendeteksi overlap/kedekatan untuk tipe eksternal `other` / `strength`.
  2. Jalankan `pruneConflictingExternalWorkouts` di `runHcSync`, `handleSaveWorkout`, dan self-heal saat memuat `history` (sekaligus hitung ulang `bioData.activityCalories` via `dailyBurnCalories`).

### Insiden 17: Clash Data PWA ↔ APK Saat Sinkronisasi (13 Desember 2026)
* **Gejala**: Perubahan `bioData` lokal (mis. `targetCalories`) menahan masuknya sesi `completed` dari perangkat lain, atau snapshot cache lokal berisiko bertabrakan dengan server.
* **Pelajaran**:
  1. `unsubscribeMain` wajib men-seed `mainBaselineRef` (`markMainBaseline`) saat snapshot live tiba agar boot tidak menulis ulang seluruh dokumen utama.
  2. `reconcileHistory` wajib tetap menggabungkan workout baru/`completed`, field Health Connect non-manual (termasuk `steps` yang lebih tinggi), dan `deletedProjected` meski tanggal tersebut memiliki perubahan lokal tertunda.
  3. Snapshot `fromCache: true` dilarang mengirim `snapshotYear` ke `reconcileHistory` agar cache basi tidak pernah menghapus tanggal dari server.

### Insiden 18: Chat Coach Logy Buka dari Atas & Lupa Sesi Terakhir (13 Desember 2026)
* **Gejala**: Chat selalu tampak digulir dari atas ke bawah saat dibuka, dan selalu kembali ke sesi pertama (bukan sesi terakhir yang dibuka).
* **Pelajaran**:
  1. `GymAIChat` di-unmount saat ditutup, jadi state sesi aktif hilang; pilih sesi lewat `pickInitialSessionId` (`src/utils/chatSessions.js`) dari `lyfit_ai_last_session_<uid>`, bukan `loaded[0]` dari Firestore.
  2. Cache lokal wajib menyertakan sesi aktif (`pickSessionsForLocalCache`) dan dibaca sinkron saat mount agar chat langsung terbuka di sesi terakhir.
  3. Ganti/muat sesi wajib scroll instan ke bawah (`useLayoutEffect`, `behavior: auto`); scroll halus hanya untuk pesan baru di sesi yang sama.

---

## 5. Checklist Wajib Sebelum Rilis / Selesai Debugging

- [ ] 1. Apakah seluruh suite tes & audit invarian lulus? (`npm test`, termasuk `audit:sync`, `audit:anti-idm`, dan seluruh `src/utils/*.test.mjs`)
- [ ] 2. Apakah build produksi & lint sukses tanpa error? (`npm run lint && npm run build`)
- [ ] 3. Apakah data yang dikirim ke Firestore sudah melewati `cleanFirestoreData`?
- [ ] 4. Apakah Floating Bar, Immersive Mode, dan Kalender menampilkan angka kalori/durasi yang konsisten?
- [ ] 5. Apakah modal baru memiliki proteksi scroll lock (`overscroll-contain touch-pan-y`) and `data-close-modal="true"`?
- [ ] 6. Apakah semua video MP4 berformat H.264 (avc1) dan thumbnail berformat True WebP?
- [ ] 7. Apakah multi-sesi mendeteksi sesi yang belum selesai dengan akurat, membuka kartu sesi target, dan tombol "SESI SELESAI" berwarna Biru LOGYM hanya jika SELURUH sesi hari itu tuntas?
- [ ] 8. Apakah ukuran bundle OTA sudah diverifikasi di bawah batas wajar?
- [ ] 9. Apakah sesi dengan 0 set selesai mengembalikan 0 kcal dan pemisahan log per-sesi tidak mencemari daftar latihan sesi lain?
- [ ] 10. Apakah toggle set pada sesi selesai menarik set tersimpan dari riwayat secara akurat tanpa mereset set lain menjadi undone?
- [ ] 11. Apakah gesture swipe-down di Immersive Mode memicu minimize seketika dan pencocokan media/riwayat latihan mendukung normalisasi alias?
- [ ] 12. Apakah multi-sesi ekstra (adhoc) tersimpan sebagai entri terpisah tanpa saling menimpa latihan atau durasi?
- [ ] 13. Apakah timer kardio/treadmill memakai jam dinding (Date.now()) dan durasi otomatis terisi saat set dicentang?
- [ ] 14. Apakah audit Zero-Download & Anti-IDM lolos 0 FAIL? (`npm run audit:anti-idm`)
- [ ] 15. Apakah `unsubscribeHistory` bersih dari `lomealSync` dan guard `main` vs `history` terpisah? (`npm run audit:sync`)
- [ ] 16. Apakah `active_sessions` tidak memantulkan sesi yang sudah selesai dan popup 10RM terikat interaksi nyata?
- [ ] 17. Apakah semua latihan bisa ditambahkan ke Sesi Ekstra dan langsung sinkron sebagai `adhoc` `planned`?
- [ ] 18. Apakah `pruneConflictingExternalWorkouts` aktif membersihkan sesi `Samsung Health` yang bentrok dengan sesi Logym `completed`?
- [ ] 19. Apakah `reconcileHistory` menggabungkan Health Connect `bioData` non-manual + `deletedProjected` dan `fromCache: true` tidak menghapus tanggal?
- [ ] 20. Apakah Coach Logy kembali ke sesi terakhir yang dibuka dan langsung berada di pesan paling bawah (tanpa animasi dari atas)?
