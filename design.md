# 🎨 Logym Design System & Guidelines (`design.md`)

> **ATURAN MUTLAK**: Seluruh antarmuka, komponen, modul baru, dan pembaruan visual di **Logym App** **WAJIB** mematuhi spesifikasi warna, tipografi, dan tema *Glassmorphism* dalam dokumen ini. Tidak diperkenankan menggunakan warna di luar palet atau ukuran font yang terlalu kecil untuk layar HP/APK.

---

## 1. Filosofi Desain & Karakter Visual

Logym mengusung tema **Modern Athletic Glassmorphism** yang selaras dengan ekosistem aplikasi saudara (Lomeal):
- **Permukaan Kaca yang Bersih (*Crystal Glass*)**: Latar belakang tembus pandang dengan efek *blur* halus (`backdrop-blur-xl`) dan *saturation boost*.
- **Aksen Biru Elektrik (*Electric Cobalt*)**: Memberi energi, fokus, dan kesan *high-performance fitness tech*.
- **Sentuhan Modern & Ramah Jari**: Tombol dan target sentuh besar (*touch target* minimal 44px) dengan sudut membulat (*squircle/rounded-3xl*).
- **Tipografi Tegas & Terbaca di HP**: Font terstruktur rapi, kontras tinggi, dan tidak ada teks kerdil yang membuat mata lelah saat latihan di gym.

---

## 2. Palet Warna Resmi (*Color Palette*)

### A. Warna Utama & Aksen Brand
| Nama Token | Hex / Nilai CSS | Preview / Penggunaan |
| :--- | :--- | :--- |
| **Electric Blue (Primary)** | `#3B82F6` (`blue-500`) | Warna aksen utama, tombol aksi primer, ikon aktif, indikator latihan |
| **Cobalt Deep** | `#1D4ED8` (`blue-700`) | Gradien akhir tombol primer, bayangan glow |
| **Sky Bright** | `#38BDF8` (`sky-400`) | Aksen teks terang pada mode gelap, highlight biometrik |
| **Primary Gradient** | `from-[#3B82F6] to-[#1D4ED8]` | Tombol Simpan, Start Workout, Floating Timer, Program Badge |

### B. Warna Latar Belakang (*Canvas & Ambient Meshes*)
| Mode | Warna Dasar | Efek Radial Ambient Gradient |
| :--- | :--- | :--- |
| **Dark Mode (`app-bg-dark`)** | `#05070D` (Deep Onyx) | `radial-gradient(ellipse at 15% -10%, rgba(59,130,246,0.24), transparent 60%)` |
| **Light Mode (`app-bg-light`)** | `#EEF3FB` (Cool Soft Cloud) | `radial-gradient(ellipse at 15% -10%, rgba(59,130,246,0.14), transparent 60%)` |

### C. Permukaan Kaca (*Glassmorphism Surfaces*)
| Elemen | Tema Gelap (*Dark*) | Tema Terang (*Light*) | Border & Blur |
| :--- | :--- | :--- | :--- |
| **Glass Card (Utama)** | `bg-white/[0.045]` | `bg-white/70` | `border-white/10` (Dark) / `border-black/10` (Light), `backdrop-blur-xl` |
| **Glass Nav (Bottom Bar)** | `bg-white/[0.05]` | `bg-white/80` | `border-white/10` (Dark) / `border-black/10` (Light), `backdrop-blur-2xl` |
| **Card Solid (Bebas Kedip)** | `bg-[#121A2F]` | `bg-white` | Digunakan pada modal/kartu yang memiliki animasi gerak masuk |
| **Input / Button Soft** | `bg-white/5` | `bg-black/[0.04]` | `focus:ring-2 focus:ring-[#3B82F6]` |

### D. Warna Status Semantik (*Functional & Alert Colors*)
| Status / Fitur | Hex / Utility | Penerapan |
| :--- | :--- | :--- |
| **Rose / Sedang Berlangsung / Overdue** | `#F43F5E` (`rose-500`) | Status "Sedang Berlangsung", istirahat minus (>30s), tombol batalkan |
| **Emerald / Selesai / Rekor** | `#10B981` (`emerald-500`) | Status "Selesai", pencapaian rekor baru (PR), target tercapai |
| **Amber / Istirahat / Belum Disimpan** | `#F59E0B` (`amber-500`) | Countdown rest (0s s/d -30s), status "Belum Disimpan", warning |
| **Violet / AI Coach Logy** | `#8B5CF6` (`violet-500`) | Badge AI Coach Logy, rekomendasi cerdas, badge analitik |
| **Notification Badge (Putih)** | `#FFFFFF` (`bg-white text-blue-600`) | Badge angka notifikasi belum dibaca (putih bersih dengan kontras teks biru elektrik) |

---

## 3. Standar Tipografi Golden Ratio (1 Jenis Font Seragam: `Inter`)

Menggunakan **1 jenis font seragam untuk seluruh aplikasi: `Inter`** (`font-sans`) dengan **Sistem 3 Tingkat Ukuran Baku berbasis Golden Ratio ($\phi \approx 1.618$)** (Dipetakan di `tailwind.config.js`). Seluruh judul, subjudul, isi, tombol, dan badge konsisten menggunakan `Inter`.

### Golden Ratio Scale ($\phi \approx 1.618$)
Skala tipografi Logym diturunkan dari rasio emas untuk menciptakan ritme optik yang seimbang dan tidak melelahkan mata atlet di gym:
$$\text{Tier 3 (Caption/Base)} \approx 13\text{px} \xrightarrow{\times 1.618} \text{Tier 2 (Card Title/Metric)} \approx 21\text{px} \xrightarrow{\times 1.618} \text{Tier 1 (Display/Heading)} \approx 34\text{px}$$

### 3 Hierarki Ukuran Font Baku (Dipetakan di `tailwind.config.js`)

| Tingkat | Utility Class | Ukuran REM (Default PX) | Rasio Emas | Penggunaan Wajib |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Display / Judul Layar** | `.h1` (`text-2xl` / `text-3xl`) | **2.0625rem** (~33–34px) | $\approx 21\text{px} \times 1.618$ | • Judul Halaman Utama & Header Layar |
| **Tier 2: Judul Kartu & Angka Metrik** | `.h2`, `.body-lg` (`text-md` / `text-lg`) | **1.3125rem** (~21px) | $\approx 13\text{px} \times 1.618$ | • Nama Latihan, Angka Beban & Reps, Tombol Aksi Utama |
| **Tier 3: Teks Isi & Label** | `.h3`, `.body-md` (`text-sm`) | **1.0000rem** (~16px) | Skala teks bacaan nyaman | • Instruksi Latihan, Label Section, Deskripsi, Status, Pesan |
| **Subordinat: Caption & Unit** | `.caption` (`text-xs`) | **1.0000rem** (16px) | Baseline 16px APK (`src/index.css`) | • Unit suffix (kg, cm, %), Badge kecil, Legend, Keterangan ringkas |

> 💡 **Prinsip Utama**: Lantai mutlak di seluruh aplikasi adalah **16px (`1rem`)** sesuai `src/index.css` & `tailwind.config.js` agar teks tetap terbaca jelas di APK ponsel. Dilarang keras memakai `text-[10px]` atau font kecil arbitrary.

---

## 4. Komponen & Dimensi Baku

### A. Sudut Membulat (*Border Radius*)
- **Modal & Layar Penuh**: `rounded-3xl` s/d `rounded-[2.5rem]` (24px – 32px)
- **Kartu Latihan & Kontainer**: `rounded-3xl` (24px)
- **Tombol & Kotak Input**: `rounded-2xl` (16px) atau `rounded-full`
- **Badge & Chip Filter**: `rounded-xl` (12px) atau `rounded-full`

### B. Target Sentuh (*Touch Target Size*)
- **Tombol Utama**: Tinggi minimal **44px – 48px** (`h-11` s/d `h-12`).
- **Tombol Icon (Check/Timer/Options)**: Minimal **40px × 40px** (`w-10 h-10` s/d `w-11 h-11`).

### C. Penanganan Status Bar & Safe Area (*APK Notch Protection*)
Semua modal layar penuh (`ImmersiveWorkout`, `SettingsModal`, `CommunityTab`, `BottomSheet`) **WAJIB** menyertakan padding aman sistem:
```jsx
// Atas (Status Bar / Notch):
style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top, 24px))' }}

// Bawah (Home Indicator Bar):
style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 16px))' }}
```

---

## 5. Aturan Larangan Keras (*Strict Restrictions*)

1. ❌ **Dilarang Menambahkan Warna Hex Acak**: Semua styling warna harus merujuk ke token tema `t.bgAccent`, `t.textMain`, `t.border`, atau warna semantik resmi di atas.
2. ❌ **Dilarang Font Terlalu Kecil & Arbitrary**: Jangan gunakan `text-[8px]`, `text-[9px]`, atau font arbitrary. Semua teks wajib menggunakan 3 hierarki baku berbasis `rem` (`.h1`, `.h2`, `.h3`, `.body-lg`, `.body-md`, `.caption`).
3. ❌ **HARAM Redundansi Ikon & Emoji (*No Duplicate Visuals*)**:
   - DILARANG menaruh ikon Lucide di kiri sekaligus emoji dot di teks baris yang sama (Contoh salah: `[Icon Zap] 🟢 Prima`). Pilih SATU representasi visual saja!
   - DILARANG menaruh emoji mengambang dekoratif tanpa fungsi di atas judul modal (Contoh salah: `⚡` di atas `Kondisi Badan`).
4. ❌ **HARAM Copywriting Panjang & Bertele-Tele (*Concise & Action-Oriented*)**:
   - Seluruh teks modal, kartu, dan opsi wajib padat, to-the-point, dan hemat ruang.
   - Judul maksimal 1–4 kata, subjudul/deskripsi 1 baris singkat.
5. ❌ **Dilarang Menggunakan Abu-Abu Mati (*Dull Flat Grey*)**: Selalu gunakan warna bernuansa kaca atau slate berpadu biru lembut (`text-slate-400`, `bg-white/[0.045]`, `border-white/10`).
6. ❌ **Dilarang Mencampur Bahasa**: String UI harus 100% mengikuti setelan bahasa aktif (`lang.id` untuk Indonesia atau `lang.en` untuk English).
7. ❌ **Dilarang Kotak di Dalam Kotak (*No Nested Cards / Badges-in-Buttons*)**: Saat membuat atau men-generate item/komponen baru, dilarang menumpuk kotak berborder/berlatar di dalam tombol atau kartu lain (mis. kotak kode `[ID]` di dalam tombol pill di dalam kartu pengaturan, atau kartu berborder di dalam daftar modal). Gunakan teks bersih, *whitespace*, atau garis pemisah tipis `1px` (`divide-y`), serta tanpa angka jumlah item/subjudul redundan sesuai `E:\CODING\DESIGN.md`.

---
## 6. Standar Ekosistem, Tokens, & Audit Layout (saat `"audit"`) (`E:\CODING\DESIGN.md`)
- **Tokens CSS & Komponen Baku:** Token warna & 5 skala tipografi dikunci di [`src/styles/tokens.css`](./src/styles/tokens.css). Tersedia fondasi `<Button>` (`src/components/ui/Button.jsx`) & `<Dialog>` (`src/components/ui/Dialog.jsx`).
- **UpdaterAlert (Gold Standard Ekosistem):** Mode opsional memakai Solid Bottom Sheet (`rounded-t-3xl` di mobile, dialog di desktop) + backdrop gelap + crawler 60fps; mode wajib memakai fullscreen frost modal.
- **Audit Layout (saat `"audit"`):** Wajib terverifikasi kontrasnya di **Mode Gelap (`#05070D`) & Terang (`#EEF3FB`)**, nol overflow di **HP (~375px) & PC (~1440px)**, serta 100% seragam mengikuti setelan bahasa (`ID`/`EN`).

*Dokumen ini merupakan standar baku desain Logym App v1.2+.*
