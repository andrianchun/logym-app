import { manualFieldValue, resolveLoggedExercise, defaultEquipmentConfig, normalizeEquipmentName, cleanExerciseNameForMatching, getLocalYMD, adhocSessionSignature } from '../data/constants.js';
import { dayBmr } from './bmr.js';

// MET (Metabolic Equivalent) untuk latihan beban/resistance training. Dipakai konsisten di
// seluruh app (dashboard, kartu riwayat kalender, share card) supaya estimasi kalori tidak
// beda-beda tergantung layar yang dibuka. Ini estimasi kasar (MET tetap, tidak membedakan
// intensitas/jenis gerakan) — mirip prinsip yang dipakai kebanyakan app fitness, tapi wearable
// berbasis detak jantung (mis. Samsung Health) biasanya menghasilkan angka lebih tinggi.
const WORKOUT_MET = 6.0;

// Kadensi jalan (langkah per menit) buat menaksir BERAPA LAMA user bergerak dari BERAPA BANYAK
// langkahnya. Health Connect tidak menyimpan durasi langkah — cuma jumlah — jadi angkanya harus
// diturunkan. 100 spm itu kadensi jalan santai-sedang orang dewasa; sengaja dibikin konstanta
// bernama karena ini knob kalibrasi: kadensi tiap orang beda (tinggi badan, kebiasaan), dan
// kalau durasinya terasa meleset yang perlu disetel cuma angka ini.
const KADENSI_JALAN = 100;

/**
 * Taksir menit aktif dari langkah per JAM (bukan total harian) — dijumlah per jam lalu tiap jam
 * di-cap 60 menit, supaya satu jam dengan 12.000 langkah tidak jadi "120 menit dalam sejam".
 * Total harian tidak dipakai justru karena cap itu: cap-nya cuma bermakna kalau sebarannya tahu.
 * @param {number[]} hourlySteps langkah tiap bucket satu jam
 * @returns {number} menit aktif, dibulatkan
 */
export const stepMinutesFromHourly = (hourlySteps) =>
  Math.round((hourlySteps || []).reduce((sum, steps) => sum + Math.min(60, (Number(steps) || 0) / KADENSI_JALAN), 0));

/**
 * Mengubah field `duration` workout (bisa berupa angka menit, atau string "H:MM:SS"/"MM:SS")
 * menjadi jumlah menit. Angka numerik selalu diperlakukan sebagai MENIT (bukan detik) —
 * konvensi ini mengikuti CalendarTab & DashboardTab.
 * @param {number|string} duration
 * @returns {number} durasi dalam menit
 */
export const parseWorkoutDurationMinutes = (duration) => {
  if (!duration) return 0;
  if (typeof duration === 'number') return duration;
  const parts = duration.toString().split(':').map(Number);
  if (parts.length === 3) return Math.round(((parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0)) / 60);
  if (parts.length === 2) return Math.round(((parts[0] || 0) * 60 + (parts[1] || 0)) / 60);
  return 0;
};

/**
 * Rentang waktu sebenarnya satu sesi latihan: { start, end } (Date).
 *
 * `startedAt` (epoch ms, dicatat saat sesi disimpan) adalah sumber yang benar. Sesi lama tidak
 * punya itu, jadi jam mulainya direkonstruksi mundur dari `timestamp` — yang cuma "HH:MM" jam
 * SELESAI — dikurangi durasi. Sesi yang timestamp-nya pun tidak ada ditaruh di siang hari,
 * sekadar supaya tidak pernah menghasilkan tanggal invalid.
 *
 * SATU fungsi buat dua pemakai: rentang yang dikirim ke Health Connect dan rentang yang dipakai
 * memotong nadi WAJIB identik. Kalau dihitung terpisah di dua tempat, cepat atau lambat keduanya
 * bergeser dan nadi satu sesi diambil dari menit milik sesi lain.
 *
 * `guessed: true` menandai sesi yang jam-nya TIDAK diketahui sama sekali (jatuh ke siang hari).
 * Pemakai yang menarik data terikat waktu — nadi, misalnya — wajib melewatinya: menempelkan nadi
 * pukul 12 siang ke sesi yang entah jam berapa itu mengarang data, dan lebih buruk lagi karena
 * di UI ia tampil berlabel sumber asli.
 *
 * @param {object} workout record sesi (butuh `startedAt` atau `timestamp`, plus `duration`)
 * @param {string} ymd tanggal sesi "YYYY-MM-DD" (dipakai kalau jatuh ke `timestamp`)
 * @returns {{start: Date, end: Date, guessed: boolean}}
 */
export const workoutWindow = (workout, ymd) => {
  const mins = parseWorkoutDurationMinutes(workout?.duration);
  const startedAt = Number(workout?.startedAt) || 0;
  if (startedAt > 0) {
    const start = new Date(startedAt);
    return { start, end: new Date(start.getTime() + mins * 60000), guessed: false };
  }
  const known = /^\d{2}:\d{2}$/.test(workout?.timestamp || '');
  const end = new Date(`${ymd}T${known ? workout.timestamp : '12:00'}:00`);
  return { start: new Date(end.getTime() - mins * 60000), end, guessed: !known };
};

/**
 * Berapa detik durasi latihan yang boleh dipulihkan setelah app mati mendadak.
 *
 * `savedAt` = denyut terakhir yang menandakan app masih hidup. Durasi dihitung sampai denyut itu
 * saja; waktu SELAMA app mati tidak pernah ikut dihitung, berapa pun lamanya. Konsekuensinya
 * durasi selalu sedikit lebih pendek dari kenyataan (paling banyak satu selang denyut), dan itu
 * arah meleset yang benar: kalau waktu mati ikut dihitung, HP yang mati semalam mengubah sesi 40
 * menit jadi 8 jam, dan angka itu merembet merusak kalori serta jendela nadi yang berangkat dari
 * durasi. `now` tidak dipakai sama sekali — sengaja, supaya jelas jamnya tidak pernah berjalan
 * saat app tidak hidup.
 *
 * @returns {number} detik, tidak pernah negatif
 */
export const recoveredWorkoutSeconds = (startTime, savedAt) => {
  const start = Number(startTime) || 0;
  const beat = Number(savedAt) || 0;
  if (start <= 0 || beat <= 0) return 0;
  return Math.max(0, Math.floor((beat - start) / 1000));
};

/**
 * Ringkas deret nadi mentah jadi kurva pendek + angka ringkasan.
 *
 * WAJIB diringkas sebelum disimpan: nadi dari jam tangan itu ~1 sampel/detik (sejam = 3.600
 * titik), sedangkan riwayat SETAHUN tinggal di SATU dokumen Firestore yang batasnya 1 MiB.
 *
 * avg/min/max sengaja dihitung dari sampel ASLI, bukan dari hasil ringkasan: rata-rata per ember
 * menumpulkan puncak, jadi nadi maksimal yang cuma bertahan beberapa detik akan hilang justru
 * pada angka yang paling ingin dilihat orang setelah latihan.
 *
 * `t` pada hasilnya adalah DETIK sejak titik pertama, bukan epoch ms. Alasannya ukuran: epoch ms
 * itu 13 digit per titik, dan ratusan sesi setahun menumpuk di satu dokumen yang berbatas 1 MiB —
 * detik-offset cukup 3–4 digit dan informasinya sama saja untuk kurva satu sesi.
 *
 * @param {{t:number, v:number}[]} samples t = epoch ms, v = bpm
 * @param {number} targetPoints jumlah titik kurva yang diinginkan
 * @returns {{avg:number, min:number, max:number, points:{t:number,v:number}[]}|null} t = detik sejak awal
 */
export const summarizeHeartRate = (samples, targetPoints = 60) => {
  const valid = (samples || [])
    .map((s) => ({ t: Number(s?.t), v: Number(s?.v) }))
    .filter((s) => Number.isFinite(s.t) && s.v > 0)
    .sort((a, b) => a.t - b.t);
  if (valid.length === 0) return null;

  const values = valid.map((s) => s.v);
  const summary = {
    avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
    min: Math.min(...values),
    max: Math.max(...values),
  };

  const t0 = valid[0].t;
  const secOffset = (t) => Math.round((t - t0) / 1000);

  // Sampel lebih sedikit dari target: tidak ada yang perlu diringkas, pakai apa adanya.
  if (valid.length <= targetPoints) {
    return { ...summary, points: valid.map((s) => ({ t: secOffset(s.t), v: s.v })) };
  }

  // Ember dibagi rata berdasarkan WAKTU, bukan jumlah sampel — jam tangan bisa merekam rapat saat
  // bergerak dan renggang saat istirahat, dan pembagian per-jumlah bikin sumbu waktunya melar
  // tidak beraturan.
  const span = valid[valid.length - 1].t - t0;
  if (span <= 0) return { ...summary, points: [{ t: 0, v: valid[0].v }] };

  const buckets = [];
  valid.forEach((s) => {
    const idx = Math.min(targetPoints - 1, Math.floor(((s.t - t0) / span) * targetPoints));
    (buckets[idx] = buckets[idx] || []).push(s);
  });

  const points = buckets
    .filter(Boolean) // ember kosong (jeda rekaman) dibuang, bukan diisi nol yang bikin kurva terjun
    .map((bucket) => ({
      t: secOffset(bucket[0].t),
      v: Math.round(bucket.reduce((a, s) => a + s.v, 0) / bucket.length),
    }));

  return { ...summary, points };
};

/**
 * Ambil [durasi menit, jarak km] dari satu set, apapun bentuk penyimpanannya.
 *
 * Set KARDIO (ImmersiveWorkout/ExerciseCard mode cardio) menyimpan { duration: MENIT, distance: KM }.
 * Set TIME non-kardio (plank dsb, label UI "Durasi (dtk)") menyimpan { d: DETIK }.
 * Kalau set-nya kosong JANGAN jatuh ke ex.duration: itu default library (Treadmill 15 mnt,
 * Sepeda/Renang 30 mnt) yang bikin satu centang setelah 20 detik dihitung ~150 kcal.
 */
const setDurationKm = (set) => {
  if (set?.duration != null) return [Number(set.duration) || 0, Number(set.distance) || 0];
  if (set?.d != null) return [(Number(set.d) || 0) / 60, Number(set.distance) || 0];
  return [0, 0];
};

// Latihan berbasis waktu. Library punya dua penamaan ('time' & 'cardio'), keduanya bukan set beban.
const isTimeBased = (ex) => ex?.type === 'time' || ex?.type === 'cardio';

/**
 * Durasi SATU set dalam detik, memakai aturan satuan yang sama dengan setDurationKm — jadi tidak
 * ada tempat kedua yang bisa salah menebak apakah angkanya detik atau menit.
 *
 * Set beban tidak menyimpan durasi sama sekali, jadi dipakai asumsi TUT yang SUDAH dipakai
 * setExtraCalories: 4 detik per repetisi. Satu asumsi, satu angka.
 */
export const setSeconds = (ex, set) => {
  if (isTimeBased(ex)) return Math.round(setDurationKm(set)[0] * 60);
  const reps = Number(set?.r) || Number(ex?.reps) || 10;
  return reps * 4;
};

/**
 * Berapa lama SESI INI berlangsung, dalam detik, diukur dari stempel `at` set-set miliknya.
 * Mengembalikan 0 hanya kalau tidak ada jejak sama sekali — pemanggil boleh jatuh ke timer global.
 *
 * KENAPA BUKAN TIMER GLOBAL. Timer berjalan sejak "Mulai Latihan". Kalau dalam satu periode ada
 * dua sesi (Full Body B lalu sesi ekstra), sesi yang disimpan lebih dulu menelan seluruh waktu itu.
 *
 * SATU SET ADALAH KASUS YANG DULU BOCOR. Penjaga lamanya `if (stamps.length < 2) return 0`, dan
 * 0 berarti "pakai timer global" — jadi sesi ekstra berisi satu set (plank 1 detik) justru
 * mewarisi SELURUH durasi latihan. Lewat baseline MET 2.5, 45 menit di badan 70 kg keluar jadi
 * ~130 kkal untuk plank satu detik. Dua stempel memang perlu untuk membentuk rentang, tapi satu
 * set bukan berarti tidak ada informasi: durasinya ya durasi set itu sendiri.
 */
export const sessionSpanSeconds = (exercises, exerciseLogs) => {
  const selesai = [];
  (exercises || []).forEach((ex) => {
    if (!ex) return;
    const langsung = exerciseLogs?.[ex.id];
    const cocok = langsung
      || Object.entries(exerciseLogs || {}).find(([k]) => String(k).startsWith(`${ex.id}-`))?.[1];
    Object.values(cocok || {}).forEach((s) => {
      if (s?.done && Number(s.at) > 0) selesai.push({ at: Number(s.at), ex, s });
    });
  });
  if (selesai.length === 0) return 0;
  if (selesai.length === 1) return Math.max(1, setSeconds(selesai[0].ex, selesai[0].s));

  // Urutkan kronologis berdasarkan stempel `at`
  selesai.sort((a, b) => a.at - b.at);

  const MAX_REST_GAP_SECS = 20 * 60; // 20 menit: batas atas realistis jeda istirahat antar-set dalam 1 sesi latihan
  let accumulatedSpan = 0;

  for (let i = 1; i < selesai.length; i++) {
    const gapSecs = Math.round((selesai[i].at - selesai[i - 1].at) / 1000);
    if (gapSecs <= MAX_REST_GAP_SECS) {
      accumulatedSpan += gapSecs;
    } else {
      // Jeda abnormal (>20 menit): pengguna beristirahat lama di luar gym, meninggalkan app,
      // mengedit set berjam-jam kemudian, atau melanjutkan sesi di waktu lain.
      // Jangan telan jam-jam menganggur menjadi durasi latihan!
      // Cukup tambahkan durasi set + istirahat standar (90 detik).
      const setDur = setSeconds(selesai[i].ex, selesai[i].s);
      accumulatedSpan += Math.max(setDur, 90);
    }
  }

  const totalSetSecs = selesai.reduce((sum, item) => sum + setSeconds(item.ex, item.s), 0);
  return Math.max(accumulatedSpan, totalSetSecs);
};

// MET kardio berdasar kecepatan rata-rata. Tanpa data jarak, pakai default sedang (7.0).
const cardioMet = (durationMins, distKm) => {
  if (!(distKm > 0) || !(durationMins > 0)) return 7.0;
  const speedKmH = distKm / (durationMins / 60);
  if (speedKmH <= 4) return 3.5;
  if (speedKmH <= 6) return 5.0;
  if (speedKmH <= 8) return 8.0;
  if (speedKmH <= 10) return 9.8;
  if (speedKmH <= 12) return 11.5;
  return 12.0;
};

/**
 * Kalori tambahan (di atas baseline MET 2.5) dari satu set yang sudah dicentang selesai.
 * Dipakai sama persis oleh perhitungan live maupun riwayat supaya angkanya tidak beda antar layar.
 */
const setExtraCalories = (weight, ex, set) => {
  if (isTimeBased(ex)) {
    const [setDurMins, distKm] = setDurationKm(set);
    return weight * Math.max(0, cardioMet(setDurMins, distKm) - 2.5) * (setDurMins / 60);
  }
  // BEBAN (Reps): Asumsi repetisi makan waktu rata-rata 4 detik per rep (TUT)
  const reps = Number(set.r || ex.reps || 10);
  const activeWorkMins = (reps * 4) / 60;
  // Tambahan MET 3.5 (total WORKOUT_MET 6.0 - 2.5 baseline)
  let setCal = weight * 3.5 * (activeWorkMins / 60);
  // Bonus kalori dari beban yang diangkat (Force x Distance -> kcal)
  const setWeight = Number(set.w || ex.defaultWeight || 0);
  if (setWeight > 0) setCal += setWeight * reps * 0.006;
  return setCal;
};

/**
 * Ambil daftar set satu latihan dari sebuah objek log, apa pun bentuk kuncinya.
 *
 * Kunci log tidak seragam: `ex.id` polos, `${ex.id}-${workout.id}`, dan untuk latihan ekstra
 * `${ex.id}-${timestamp}`. Mencocokkan dua bentuk saja seperti dulu bikin sesi yang kuncinya
 * sedikit berbeda menghasilkan kalori NOL padahal set-nya jelas tercatat — angka yang salah
 * total, dan tidak ada tanda apa pun bahwa penyebabnya cuma kunci tidak ketemu.
 *
 * Urutannya: dua bentuk baku dulu (paling murah dan paling sering benar), baru menyapu kunci
 * yang berawalan `${ex.id}-` sebagai jaring pengaman.
 */
const setsForExercise = (logs, ex, workout) => {
  if (!logs || !ex) return null;
  const direct = logs[ex.id] || (workout?.id != null ? logs[`${ex.id}-${workout.id}`] : undefined);
  if (direct) return direct;
  const prefix = `${ex.id}-`;
  const kandidat = Object.keys(logs).filter(k => k.startsWith(prefix));
  if (kandidat.length === 0) return null;
  if (kandidat.length === 1) return logs[kandidat[0]];
  // Lebih dari satu kunci berawalan sama = `logs` ini log tingkat-HARI (dipakai saat `w.log`
  // kosong), jadi isinya set dari BEBERAPA sesi. Mengambil yang pertama seperti dulu berarti
  // sesi sore bisa dihitung memakai set sesi pagi. Utamakan yang berakhiran id sesi ini;
  // baru kalau tidak ada yang cocok, pakai yang pertama sebagai jaring pengaman.
  const milikSesi = workout?.id != null && kandidat.find(k => k.endsWith(`-${workout.id}`));
  return logs[milikSesi || kandidat[0]];
};

/**
 * Apakah SATU latihan tergolong kardio. Per-latihan, bukan per-sesi — sesi campuran (program
 * beban yang ditutup treadmill) harus terbelah benar.
 *
 * `type === 'time'` saja TIDAK cukup: plank juga berbasis waktu tapi itu kerja inti, bukan kardio.
 * Aturannya disamakan dengan yang sudah dipakai kartu riwayat kalender supaya tidak ada dua
 * definisi "kardio" yang bisa berbeda jawaban untuk latihan yang sama.
 */
export const isCardioExercise = (ex) => {
  if (ex?.type === 'cardio') return true;
  const hay = `${ex?.name || ''} ${Array.isArray(ex?.target) ? ex.target.join(' ') : ''}`.toLowerCase();
  return hay.includes('cardio') || hay.includes('kardio');
};

/**
 * Kata yang menandakan latihan kardio. Dicocokkan di AWAL KATA, bukan di mana saja:
 * "Cable Crunch" mengandung potongan "run" di tengah kata — pencocokan substring lama
 * menganggapnya kardio. Hari ini tidak berakibat (Crunch bertipe 'weight', promosi cuma
 * berlaku untuk 'time'), tapi begitu ada Crunch berbasis waktu, durasinya akan dibaca
 * sebagai MENIT dan kalorinya meledak. Batas awal kata membuat "Running" tetap cocok
 * sementara "Crunch" tidak.
 */
const CARDIO_WORDS = ['cardio', 'kardio', 'run', 'lari', 'jog', 'treadmill', 'cycl', 'bike',
  'sepeda', 'bersepeda', 'swim', 'renang', 'berenang', 'elliptical', 'eliptik', 'rowing', 'dayung', 'walk', 'jalan'];
const CARDIO_RE = new RegExp(`\\b(${CARDIO_WORDS.join('|')})`, 'i');

/**
 * SATU-SATUNYA penentu kategori latihan untuk UI. Mengembalikan 'weight' | 'reps' | 'time' | 'cardio'.
 *
 * Kenapa perlu: `type` di library tidak cukup. Latihan impor ExerciseDB yang jelas-jelas kardio
 * diberi `type: 'time'` (exerciseDbApi.js), jadi tiap layar dulu menebak ulang dari nama/target —
 * lima salinan dengan daftar kata kunci yang BERBEDA, sehingga "Swimming (Renang)" bertipe 'time'
 * dibaca kardio oleh kartu latihan tapi non-kardio oleh mode immersive. Beda jawaban = beda satuan
 * durasi (menit vs detik) untuk latihan yang sama.
 *
 * Promosi hanya dari 'time' ke 'cardio'. Latihan beban bernama kardio tetap beban.
 */
export const resolveExerciseKind = (ex) => {
  const type = ex?.type || 'weight';
  if (type !== 'time') return type;
  const hay = `${ex?.name || ''} ${Array.isArray(ex?.target) ? ex.target.join(' ') : (ex?.target || '')}`;
  return CARDIO_RE.test(hay) ? 'cardio' : 'time';
};

/**
 * Satuan durasi set menurut kategorinya. Kardio menyimpan MENIT di `set.duration`,
 * latihan waktu lain menyimpan DETIK di `set.d` — lihat setDurationKm di atas.
 */
export const durationUnitOf = (ex) => (resolveExerciseKind(ex) === 'cardio' ? 'menit' : 'detik');

/**
 * Resolusi durasi default (dalam DETIK) untuk set latihan bertipe 'time' (mis. Plank).
 *
 * Di editor program (ProgramTab), satuan durasi berlabel 'Min' (mis. user memasukkan 1 untuk 1 menit).
 * Jika angka di program bernilai kecil (<= 5), itu merepresentasikan MENIT dan wajib dikonversi ke DETIK (1 mnt -> 60 dtk).
 * Jika bernilai > 5 (mis. 30, 45, 60), angka tersebut sudah berupa DETIK.
 * Jika kosong / 0, gunakan default realistis 60 detik (1 menit).
 */
export const resolveDefaultExerciseDuration = (ex) => {
  const isCardio = ex?.type === 'cardio' || ex?.target?.includes('Cardio') || ex?.category === 'cardio';
  if (isCardio) return Number(ex?.duration) || 15;
  const raw = Number(ex?.duration);
  if (!raw || raw <= 0) return 60;
  return (raw <= 5) ? raw * 60 : raw;
};

/**
 * Pecah kalori satu sesi jadi { kardio, beban }.
 *
 * Jumlah keduanya DIJAMIN sama persis dengan calculateSmartWorkoutCalories untuk sesi yang sama:
 * totalnya diambil dari fungsi itu, lalu dibagi menurut porsi — bukan dihitung ulang dari nol.
 * Kalau dihitung ulang, pembulatan di dua tempat bikin rincian meleset dari angka besarnya, dan
 * itu jenis ketidakcocokan yang paling bikin user hilang percaya pada angkanya.
 *
 * ponytail: porsinya diambil dari kalori-EKSTRA tiap kategori, jadi baseline "waktu di gym"
 * (MET 2,5 × durasi) ikut terbagi proporsional. Baseline itu memang tidak dimiliki latihan mana
 * pun — pembagian ini taksiran. Jalur naiknya: catat durasi per latihan, lalu bagi baseline
 * menurut waktu sebenarnya.
 */
/**
 * Menit aktif satu sesi, DIPECAH per jenis latihan dan dihitung dari SET — bukan dari durasi sesi.
 *
 *  - kardio/plank: durasi set apa adanya (`set.duration` menit atau `set.d` detik)
 *  - beban       : reps x 4 detik TUT, angka yang sama yang dipakai setExtraCalories, supaya
 *                  menit dan kalori tidak pernah bercerita beda
 *
 * Ini yang bikin "beban 45 menit + treadmill 8 menit" terekap sebagai dua angka, bukan satu sesi
 * 53 menit yang seluruhnya dicap beban (atau seluruhnya kardio).
 *
 * @returns {{kardio: number, beban: number}} menit
 */
export const sessionMinutesByKind = (workout, logs) => {
  const exercises = workout?.overriddenExercises || workout?.exercises || [];
  let kardio = 0;
  let beban = 0;
  exercises.forEach((ex) => {
    const exLogs = setsForExercise(logs, ex, workout);
    if (!exLogs) return;
    Object.values(exLogs).forEach((set) => {
      if (!set?.done) return;
      if (isCardioExercise(ex)) kardio += setDurationKm(set)[0];
      else if (isTimeBased(ex)) beban += setDurationKm(set)[0];
      else beban += (Number(set.r || ex.reps || 10) * 4) / 60;
    });
  });
  return { kardio, beban };
};

export const splitWorkoutCalories = (weightKg, workout, logs, globalRestTime = 90, profile = null) => {
  // `profile` WAJIB diteruskan: totalnya diambil dari fungsi itu, jadi kalau di sini tidak ikut,
  // rincian kardio/beban meleset dari angka besarnya persis di sesi yang memakai nadi.
  const total = calculateSmartWorkoutCalories(weightKg, workout, logs, globalRestTime, profile);
  if (!(total > 0)) return { kardio: 0, beban: 0 };

  // Sesi eksternal (Samsung Health / Strava / Garmin)
  if (workout?.isExternal) {
    if (workout.type === 'strength' || workout.type === 'weight' || workout.programId === 'strength-external') {
      return { kardio: 0, beban: total };
    }
    if (workout.type === 'cardio' || workout.programId === 'cardio-external') {
      return { kardio: total, beban: 0 };
    }
    return { kardio: 0, beban: total };
  }

  if (workout?.type === 'cardio' || workout?.programId === 'cardio-external') {
    return { kardio: total, beban: 0 };
  }

  const weight = Number(weightKg) || 70;
  const exercises = workout?.overriddenExercises || workout?.exercises || [];
  let extraCardio = 0;
  let extraBeban = 0;

  exercises.forEach((ex) => {
    // Pencocokan log sama persis dengan calculateSmartWorkoutCalories — sesi program me-render
    // tiap latihan dengan id gabungan `${ex.id}-${workout.id}`.
    const exLogs = setsForExercise(logs, ex, workout);
    if (!exLogs) return;
    const isCardio = isCardioExercise(ex);
    Object.values(exLogs).forEach((set) => {
      if (!set?.done) return;
      const cal = setExtraCalories(weight, ex, set);
      if (isCardio) extraCardio += cal; else extraBeban += cal;
    });
  });

  const extraTotal = extraCardio + extraBeban;
  let share;
  if (extraTotal > 0) {
    share = extraCardio / extraTotal;
  } else {
    // Tidak ada set tercatat (riwayat lama, atau kalori datang dari `caloriesBurned` wearable):
    // jatuh ke penggolongan tingkat SESI — kardio kalau semua latihannya kardio atau sesi eksternal/kardio.
    if (workout?.isExternal || workout?.type === 'cardio' || workout?.programId === 'cardio-external') {
      share = 1;
    } else {
      share = exercises.length > 0 && exercises.every(isCardioExercise) ? 1 : 0;
    }
  }

  // Satu sisi dibulatkan, sisanya diambil dari pengurangan — dengan begitu jumlahnya tidak pernah
  // meleset satu kalori dari total karena dua pembulatan terpisah.
  const kardio = Math.round(total * share);
  return { kardio, beban: total - kardio };
};

// Kata kunci nama latihan -> jenis olahraga Health Connect. Dipakai hanya kalau sesinya
// MURNI kardio; sesi yang mengandung latihan beban selalu dianggap latihan beban.
const CARDIO_KEYWORDS = [
  [/treadmill/i, 'runningTreadmill'],
  [/\b(lari|run|jog)/i, 'running'],
  [/(sepeda|cycl|bike|spinning)/i, 'cycling'],
  [/(jalan|walk)/i, 'walking'],
  [/(dayung|row)/i, 'rowingMachine'],
  [/(elliptical|eliptik)/i, 'elliptical'],
  [/(renang|swim)/i, 'swimming'],
  [/(tangga|stair)/i, 'stairClimbing'],
  [/(lompat tali|jump rope|skipping)/i, 'highIntensityIntervalTraining'],
];

/**
 * Tebak jenis olahraga sebuah sesi untuk ditulis ke Health Connect.
 *
 * Aturannya sengaja sederhana dan bisa diterka: sesi yang mengandung latihan beban selalu
 * jadi 'strengthTraining' — termasuk sesi CAMPURAN (mis. beban + treadmill sebagai pemanasan),
 * karena bagian bebannya yang jadi inti sesi. Hanya sesi yang SEMUA latihannya berbasis waktu
 * (kardio) yang dipetakan ke jenis kardio, ditebak dari nama latihannya.
 *
 * @param {Array} exercises - daftar latihan pada sesi (exercises / overriddenExercises)
 * @returns {string} nama jenis olahraga yang dikenali ExerciseWriterPlugin.kt
 */
export const guessWorkoutType = (exercises) => {
  const list = Array.isArray(exercises) ? exercises : [];
  if (list.length === 0) return 'strengthTraining';
  const cardio = list.filter(isTimeBased);
  // Ada latihan beban (murni atau campuran) -> latihan beban.
  if (cardio.length < list.length) return 'strengthTraining';
  const names = cardio.map((e) => e?.name || '').join(' ');
  for (const [re, type] of CARDIO_KEYWORDS) if (re.test(names)) return type;
  return 'running'; // kardio tapi namanya tidak dikenali
};

/**
 * Kalori dari NADI (Keytel et al., 2005) — rumus baku yang dipakai wearable berbasis detak jantung.
 *
 * KAPAN INI LEBIH BAIK: kardio stabil (treadmill, sepeda, elliptical). Di situ nadi naik sebanding
 * dengan konsumsi oksigen, jadi rumusnya valid — dan ia menangkap dua hal yang tidak diketahui
 * hitungan berbasis MET Logym: INKLINASI (treadmill 6 km/jam di tanjakan 10% jauh lebih berat
 * daripada di datar, tapi kecepatannya sama) dan tingkat kebugaran masing-masing orang.
 *
 * KAPAN INI JUSTRU SALAH: latihan beban. Nadi saat angkat beban naik karena kontraksi isometrik,
 * napas ditahan, dan lonjakan simpatis — bukan karena konsumsi oksigen berkelanjutan. Rumusnya
 * tidak tahu bedanya dan menerjemahkan nadi tinggi jadi kalori tinggi. Ini penyebab sesi angkat
 * beban tercatat ~700 kkal di Samsung Health padahal hitungan berbasis set-nya ~400 (MET 11,7 =
 * setara lari 11 km/jam selama 45 menit tanpa henti — mustahil untuk latihan berisi istirahat).
 * Karena itu pemanggilnya WAJIB membatasi ke sesi yang murni kardio.
 *
 * Mengembalikan 0 kalau datanya tidak cukup atau di luar nalar — pemanggil jatuh ke hitungan
 * berbasis set. Nadi itu PENINGKATAN, bukan prasyarat: tanpa jam tangan semuanya tetap terhitung.
 *
 * @returns {number} kcal, 0 kalau tidak bisa dihitung
 */
export const heartRateCalories = ({ avgHr, minutes, weightKg, age, gender }) => {
  const hr = Number(avgHr);
  const min = Number(minutes);
  const w = Number(weightKg);
  const a = Number(age);
  // Batas kewarasan. Nadi di luar 60–220 hampir pasti artefak sensor, dan umur di luar 10–100
  // biasanya berarti tanggal lahir salah isi — dua-duanya menghasilkan angka yang meyakinkan
  // tapi karangan, dan itu lebih buruk daripada tidak punya angka sama sekali.
  if (!(hr >= 60 && hr <= 220) || !(min > 0) || !(w > 0) || !(a >= 10 && a <= 100)) return 0;

  const perMin = gender === 'female'
    ? (-20.4022 + 0.4472 * hr - 0.1263 * w + 0.074 * a) / 4.184
    : (-55.0969 + 0.6309 * hr + 0.1988 * w + 0.2017 * a) / 4.184;

  // Di nadi rendah rumusnya bisa menghasilkan angka negatif — itu di luar rentang kalibrasinya,
  // bukan "membakar kalori negatif". Kembalikan 0 supaya pemanggil memakai hitungan set.
  const kcal = perMin * min;
  return kcal > 0 ? Math.round(kcal) : 0;
};

/** Umur dari tanggal lahir. Konvensinya disamakan dengan yang sudah dipakai calcBMR. */
export const ageFromDob = (dob) => {
  if (!dob) return 0;
  const t = new Date(dob).getFullYear();
  return Number.isFinite(t) ? new Date().getFullYear() - t : 0;
};

/**
 * Estimasi kalori terbakar untuk satu sesi latihan berdasarkan berat badan & durasi.
 * @param {number} weightKg - berat badan pengguna (kg). Fallback ke 70kg kalau belum diisi.
 * @param {number} durationMinutes
 * @returns {number} estimasi kcal (dibulatkan)
 */
export const calculateWorkoutCalories = (weightKg, durationMinutes) => {
  const weight = Number(weightKg) || 70;
  const duration = Number(durationMinutes) || 0;
  return Math.round(weight * WORKOUT_MET * (duration / 60));
};

/**
 * Estimasi kalori terbakar super cerdas (Set-Based) atau dari Health Connect.
 * Mencegah eksploitasi timer karena hanya menghitung set yang benar-benar selesai dicentang.
 * @param {number} weightKg - berat badan pengguna (kg).
 * @param {object} workout - Objek workout yang berisi exercises/overriddenExercises dan durasi.
 * @param {object} logs - Objek exerciseLogs (e.g. { "101": [{ done: true, r: 10 }] })
 * @param {number} [globalRestTime=90] - Default rest timer jika tidak ada di set/exercise.
 * @returns {number} estimasi kcal yang sangat akurat
 */
export const calculateSmartWorkoutCalories = (weightKg, workout, logs, globalRestTime = 90, profile = null) => {
  if (!workout) return 0;

  // 1. Prioritas Utama: Jika ada data nyata dari Smartwatch / Health Connect
  if (workout.caloriesBurned != null || workout.calories != null) {
    return Number(workout.caloriesBurned ?? workout.calories);
  }

  // 1b. HIBRIDA: sesi MURNI KARDIO yang punya nadi asli dihitung dari nadi, bukan dari MET.
  //
  // Hanya untuk kardio, dan itu batas yang paling penting di sini. Untuk latihan beban, nadi
  // menyesatkan (lihat catatan panjang di heartRateCalories) — di situ hitungan berbasis set
  // justru yang lebih dekat kebenaran. guessWorkoutType dipakai sebagai penentu "murni kardio"
  // supaya tidak ada definisi kedua yang bisa berbeda jawaban; sesi CAMPURAN sengaja tidak masuk,
  // karena bagian bebannya akan ikut digelembungkan.
  //
  // Nadi = peningkatan, bukan prasyarat. Tanpa jam tangan / tanpa Health Connect, `workout.hr`
  // tidak ada, blok ini dilewati begitu saja, dan hitungannya persis seperti sebelumnya.
  if (profile && workout.hr?.avg) {
    const exs = workout.overriddenExercises || workout.exercises || [];
    if (exs.length > 0 && guessWorkoutType(exs) !== 'strengthTraining') {
      const hrKcal = heartRateCalories({
        avgHr: workout.hr.avg,
        minutes: parseWorkoutDurationMinutes(workout.duration),
        weightKg: Number(weightKg) || 70,
        age: profile.age || ageFromDob(profile.dob),
        gender: profile.gender,
      });
      if (hrKcal > 0) return hrKcal;
    }
  }

  const weight = Number(weightKg) || 70;
  const durMins = parseWorkoutDurationMinutes(workout.duration);
  const exercises = workout.overriddenExercises || workout.exercises || [];

  // 2. Fallback: Jika tidak ada logs sama sekali (riwayat lama banget tanpa rincian set), pakai blind timer lawas
  if (!logs || Object.keys(logs).length === 0) {
    return calculateWorkoutCalories(weightKg, durMins);
  }

  let extraCalories = 0;
  let totalDoneSets = 0;
  let matchedAnyExercise = false;

  exercises.forEach(ex => {
    const exLogs = setsForExercise(logs, ex, workout);
    if (!exLogs) return;
    matchedAnyExercise = true;

    // Object.values, bukan Array.isArray lalu forEach: set bisa berbentuk objek ber-key angka
    // setelah bolak-balik lewat penyimpanan. Dulu bentuk itu ditolak diam-diam dan seluruh
    // latihannya dianggap tidak ada — hasilnya kalori NOL padahal setnya lengkap.
    Object.values(exLogs).forEach(set => {
      // HANYA hitung kalori jika set benar-benar dicentang selesai (bukan di-skip)
      if (set?.done && !set?.skipped) {
        totalDoneSets++;
        extraCalories += setExtraCalories(weight, ex, set);
      }
    });
  });

  // Jika sesi memiliki daftar latihan dan TIDAK ADA SATUPUN set yang selesai (semua skip / tidak dikerjakan),
  // kalori yang terbakar WAJIB 0 kcal. Mencegah bug "7 menit ga ngapa-ngapain dapat 72 kcal".
  if (exercises.length > 0 && totalDoneSets === 0) {
    return 0;
  }

  // Log beneran ada isinya, tapi gak ada satupun exercise yang id-nya cocok sama log.
  // Fallback ke estimasi timer biasa (durasi × MET) alih-alih 0.
  if (extraCalories === 0 && !matchedAnyExercise && exercises.length === 0) {
    return calculateWorkoutCalories(weight, durMins);
  }

  // Jika durasi 0 (lupa start timer), pastikan kalori tidak undercount drastis
  // dengan memberikan minimal MET 6.0 untuk set yang diselesaikan.
  if (durMins === 0 && extraCalories > 0) {
      return Math.round(extraCalories * (6.0 / 3.5)); 
  }

  // Baseline kalori selama di gym (MET 2.5: aktivitas ringan, berdiri, berjalan pelan)
  const baselineCalories = weight * 2.5 * (durMins / 60);

  return Math.round(baselineCalories + extraCalories);
};

/**
 * Hitung ulang rekor kekuatan (10RM estimasi + beban terakhir) dari SELURUH riwayat, untuk
 * latihan-latihan yang kuncinya disebut di `logKeys`.
 *
 * Kunci log diterjemahkan lewat resolveLoggedExercise, BUKAN `key.split('-')[0]`. Cara lama itu
 * memotong id UUID di tanda hubung pertama, jadi setiap latihan yang pernah ditambahkan atau
 * diganti user (semuanya ber-UUID) tidak pernah mendapat rekor — diam-diam, tanpa error, dan
 * kolom 10RM-nya kosong selamanya. Aturan yang sama sudah dipakai di grafik progres; ini titik
 * terakhir yang masih memakai versi lamanya.
 *
 * @param {object} history seluruh history
 * @param {string[]} logKeys kunci log dari sesi yang baru disimpan
 * @param {object} exLookup peta id -> latihan (program + library + latihan ekstra)
 * @returns {object} { [idLatihan]: { rm10, lastWeight } } — hanya yang punya rekor
 */
/**
 * SATU-SATUNYA rumus 10RM. Sebelumnya ada empat salinan yang tidak sepakat, dan yang paling
 * mencolok: kalkulator manual di ExerciseDetailModal membulatkan 1RM ke bilangan bulat SEBELUM
 * dibagi 1,3333. Untuk 100 kg x 10 reps, jalur riwayat memberi 100,0 sementara kalkulator memberi
 * 99,8 — dari data yang sama persis. Itulah keluhan "10RM calc kok ga sinkron".
 *
 * Epley (1RM = w x (1 + reps/30)) tidak berlaku untuk 1 repetisi: kalau seseorang mengangkat 1
 * kali, beban itu MEMANG 1RM-nya, bukan 3,3% lebih berat. Kekecualian ini dulu hanya ada di
 * kalkulator manual.
 */
export const estimate1RM = (weightKg, reps) => {
  const w = Number(weightKg) || 0;
  const r = Number(reps) || 0;
  if (w <= 0 || r <= 0) return 0;
  return r > 1 ? w * (1 + r / 30) : w;
};

export const estimate10RM = (weightKg, reps) => {
  const oneRM = estimate1RM(weightKg, reps);
  if (oneRM <= 0) return 0;
  return Math.round((oneRM / 1.3333) * 10) / 10;
};

/**
 * Dapatkan konfigurasi master alat untuk satu jenis latihan di gym yang aktif.
 * Menggabungkan preset defaultEquipmentConfig dengan custom config di gymProfiles.
 */
export const getEquipmentConfig = (gymProfiles, activeGymId, ex, userProfile = null) => {
  const eq = normalizeEquipmentName(ex?.equipment, ex?.name);
  if (!eq) {
    return {
      equipment: '',
      baseWeight: 0,
      ratio: 1,
      increment: 2.5,
      inputRule: 'custom',
      label: 'Beban',
      placeholder: '0',
      isBodyweightPlus: false,
    };
  }
  const def = defaultEquipmentConfig[eq] || { baseWeight: 0, ratio: 1, inputRule: 'custom', label: 'Beban', placeholder: '0' };
  
  let baseWeight = def.baseWeight;
  let ratio = def.ratio;
  let increment = eq.includes('Barbell') || eq.includes('Smith') ? 2.5 : 5;

  if (def.isBodyweightPlus) {
    baseWeight = Number(userProfile?.biometrics?.weight || userProfile?.weight || 60);
  }

  if (Array.isArray(gymProfiles) && gymProfiles.length > 0) {
    const gym = (activeGymId ? gymProfiles.find((g) => g.id === activeGymId) : null) || gymProfiles[0];
    const custom = gym?.config?.[eq] || (gym?.config ? Object.entries(gym.config).find(([k]) => k.toLowerCase() === eq.toLowerCase())?.[1] : null);
    if (custom) {
      if (custom.baseWeight !== undefined && custom.baseWeight !== null && custom.baseWeight !== '') {
        baseWeight = Number(custom.baseWeight) || 0;
      } else if (custom.barWeight !== undefined && custom.barWeight !== null && custom.barWeight !== '') {
        baseWeight = Number(custom.barWeight) || 0;
      }
      if (custom.ratio !== undefined && custom.ratio !== null && custom.ratio !== '') {
        ratio = Number(custom.ratio) || 1;
      }
      if (custom.increment !== undefined && custom.increment !== null && custom.increment !== '') {
        increment = Number(custom.increment) || increment;
      }
    }
  }

  return {
    equipment: eq,
    baseWeight: Number(baseWeight) || 0,
    ratio: 1,
    increment: Number(increment) || 2.5,
    inputRule: def.inputRule || 'custom',
    label: def.label || 'Beban',
    placeholder: def.placeholder || '0',
    isBodyweightPlus: Boolean(def.isBodyweightPlus),
  };
};

/**
 * Hitung beban aktual dari input mentah user (plat/pin).
 * Rumus Wajib: total_w = input_w + baseWeight
 */
export const calculateActualWeight = (inputWeight, config) => {
  const inputW = Number(inputWeight) || 0;
  if (!config) return inputW;
  const baseWeight = config.baseWeight !== undefined ? Number(config.baseWeight) : 0;
  return Math.round((inputW + baseWeight) * 100) / 100;
};

/**
 * Konversi beban aktual (total_w) kembali ke input mentah user (plat/pin).
 * Kebalikan dari calculateActualWeight:
 * total_w = input_w + baseWeight
 * input_w = total_w - baseWeight
 */
export const calculateInputWeight = (actualWeight, config) => {
  const actW = Number(actualWeight) || 0;
  if (!config) return actW;
  const baseWeight = config.baseWeight !== undefined ? Number(config.baseWeight) : 0;
  const rawInput = actW - baseWeight;
  return Math.round(Math.max(0, rawInput) * 100) / 100;
};

/**
 * Ambil beban aktual dari satu record set.
 * Jika set.total_w sudah tersimpan, pakai itu.
 * Jika belum (data lama), hitung fallback dari set.w / set.input_w dan config.
 */
export const getSetActualWeight = (set, config = null) => {
  if (!set) return 0;
  const rawW = Number(set.w !== undefined ? set.w : set.input_w) || 0;
  if (!config) {
    if (set.total_w !== undefined && set.total_w !== null && Number(set.total_w) > 0) {
      return Number(set.total_w);
    }
    return rawW;
  }

  // Set lama yang memakai rasio katrol < 1 (misal 0.5 pada 2:1) membuat total_w < rawW,
  // yang menyebabkan pengguna terpotong bebannya hingga setengah saat rasio diseragamkan ke 1:1.
  // Jika rasio set < 1 atau total_w < rawW padahal bukan assisted: hitung ulang beban aktual dari rawW + baseWeight!
  const hasCorruptedRatio = set.ratio !== undefined && Number(set.ratio) < 1;
  const isCorruptedTotal = set.total_w !== undefined && Number(set.total_w) < rawW && rawW > 0 && !config.isAssisted;
  if (hasCorruptedRatio || isCorruptedTotal) {
    return calculateActualWeight(rawW, config);
  }

  // Jika set sudah memiliki total_w dan explicit base_w (bukan 0 default)
  const hasExplicitConfig = set.base_w !== undefined && Number(set.base_w) > 0;
  if (set.total_w !== undefined && set.total_w !== null && Number(set.total_w) > 0 && hasExplicitConfig) {
    // Verifikasi apakah total_w sinkron dengan rawW:
    // Jika rawW berubah (misal user menaikkan/menurunkan kg di UI), total_w lama tidak boleh menimpa perhitungan baru!
    const expectedFromRecordedBase = Math.round((rawW + Number(set.base_w)) * 100) / 100;
    if (Math.abs(Number(set.total_w) - expectedFromRecordedBase) > 0.01 && rawW > 0) {
      return calculateActualWeight(rawW, config);
    }
    return Number(set.total_w);
  }

  // Fallback untuk legacy sets atau set tanpa config eksplisit: hitung ulang dari input
  return calculateActualWeight(rawW, config);
};

/**
 * Bulatkan KE BAWAH ke kelipatan yang benar-benar tersedia di alat. Ke bawah, bukan ke terdekat:
 * menawarkan beban yang lebih berat dari kemampuan terukur itu saran yang bisa mencederai.
 * 10RM 42,5 kg di alat berkelipatan 5 -> 40 kg.
 */
export const roundDownToStep = (weightKg, step) => {
  const w = Number(weightKg) || 0;
  const s = Number(step) || 0;
  if (w <= 0) return 0;
  if (s <= 0) return w;
  return Math.round(Math.floor(w / s) * s * 100) / 100;
};

/**
 * Kelipatan beban yang tersedia di gym yang sedang aktif, untuk satu jenis alat.
 * Sumbernya sama dengan yang dipakai kolom input beban di ExerciseCard.
 */
export const gymStepFor = (gymProfiles, activeGymId, equipment, isImperial = false) => {
  const bawaan = isImperial ? 5 : 2.5;
  if (!Array.isArray(gymProfiles) || gymProfiles.length === 0 || !equipment) return bawaan;
  const eq = normalizeEquipmentName(equipment);
  const gym = (activeGymId ? gymProfiles.find((g) => g.id === activeGymId) : null) || gymProfiles[0];
  const custom = gym?.config?.[eq] || (gym?.config ? Object.entries(gym.config).find(([k]) => k.toLowerCase() === eq.toLowerCase())?.[1] : null);
  return Number(custom?.increment) || bawaan;
};

/**
 * Beban awal yang muncul di kolom kg saat satu set belum pernah disentuh.
 *
 * Urutannya SENGAJA 10RM lebih dulu, baru beban terakhir: 10RM adalah taksiran kemampuan
 * sekarang dan ikut naik begitu user memecahkan rekor, sementara lastWeight cuma "angka yang
 * terakhir diketik" — termasuk kalau sesi terakhir kebetulan ringan. Selalu dibulatkan KE BAWAH
 * ke kelipatan yang benar-benar ada di alat.
 *
 * CATATAN PENTING:
 * rm10 dan lastWeight dari riwayat tersimpan sebagai beban AKTUAL (total load = plat + bar stik/sled).
 * Kolom input di antarmuka menerima beban PLAT/PIN mentah. Jika eqConf diberikan, beban aktual dikonversi
 * kembali ke beban plat (calculateInputWeight) sebelum dibulatkan ke kelipatan terdekat (step).
 */
export const defaultSetWeight = (libEx, ex, step, eqConf = null) => {
  if (libEx?.targetInputWeight !== undefined && Number(libEx.targetInputWeight) >= 0) {
    return roundDownToStep(Number(libEx.targetInputWeight), step);
  }
  if (libEx?.targetWeight !== undefined && Number(libEx.targetWeight) > 0) {
    const rawPlateWeight = eqConf ? calculateInputWeight(Number(libEx.targetWeight), eqConf) : Number(libEx.targetWeight);
    return roundDownToStep(rawPlateWeight, step);
  }
  const lastW = Number(libEx?.lastWeight) || 0;
  if (lastW > 0) {
    const rawPlateWeight = eqConf ? calculateInputWeight(lastW, eqConf) : lastW;
    const bulat = roundDownToStep(rawPlateWeight, step);
    if (bulat > 0) return bulat;
  }
  const rm10 = Number(libEx?.rm10) || 0;
  if (rm10 > 0) {
    const rawPlateWeight = eqConf ? calculateInputWeight(rm10, eqConf) : rm10;
    const bulat = roundDownToStep(rawPlateWeight, step);
    if (bulat > 0) return bulat;
  }
  return Number(ex?.defaultWeight) || 0;
};

/**
 * Id kanonik satu latihan = NAMANYA. Id angka/UUID bukan identitas: latihan yang sama punya id
 * berbeda di tiap program, dan `handleAddExerciseToProgram`/`handleReplaceExercise` memberi
 * crypto.randomUUID() baru setiap kali user menambah atau mengganti latihan.
 */
export const canonicalExId = (name) => {
  const cleaned = cleanExerciseNameForMatching ? cleanExerciseNameForMatching(name) : String(name || '').trim().toLowerCase();
  return `nm:${cleaned || String(name || '').trim().toLowerCase()}`;
};

/**
 * Peta "setiap id yang pernah dipakai latihan ini" -> satu objek kanonik per NAMA, untuk dipakai
 * sebagai exLookup di resolveLoggedExercise/rm10Series/recomputeStrengthRecords.
 *
 * Tanpa ini, riwayat 10RM hanya terbaca dari program yang sedang dibuka: Smith Machine Squat di
 * "Full Body A" dan di "PPL Legs & Core" adalah dua id berbeda, jadi kartu Coach menampilkan
 * "10RM terakhir: -" padahal riwayatnya jelas ada di modal detail (yang memang mencocokkan nama).
 *
 * `history` ikut dipindai karena snapshot `w.exercises` / `w.overriddenExercises` adalah
 * SATU-SATUNYA tempat UUID lama (dari latihan yang sudah diganti/dihapus) masih bisa dipetakan
 * ke namanya. Sumber yang didaftarkan lebih dulu menang, jadi objek kanoniknya memakai definisi
 * latihan yang masih hidup (target/equipment terbaru) — bukan salinan beku dari riwayat.
 */
const _historyExercisesCache = new WeakMap();
let _lastHistoryExSnapshot = null;
const _lookupMemoList = [];

const buildHistoryWorkoutsSnapshot = (history) => {
  const keys = [];
  const workouts = [];
  const allKeys = Object.keys(history);
  for (let i = 0; i < allKeys.length; i++) {
    const k = allKeys[i];
    const w = history[k]?.workouts;
    if (Array.isArray(w) && w.length > 0) {
      keys.push(k);
      workouts.push(w);
    }
  }
  return { keys, workouts };
};

const matchHistoryWorkoutsSnapshot = (history, snap) => {
  if (!snap || !history || typeof history !== 'object') return false;
  const allKeys = Object.keys(history);
  let matched = 0;
  for (let i = 0; i < allKeys.length; i++) {
    const k = allKeys[i];
    const w = history[k]?.workouts;
    if (!Array.isArray(w) || w.length === 0) continue;
    if (matched >= snap.keys.length) return false;
    if (k !== snap.keys[matched] || w !== snap.workouts[matched]) return false;
    matched++;
  }
  return matched === snap.keys.length;
};

const getHistoryExercises = (history) => {
  if (!history || typeof history !== 'object') return [];
  const cached = _historyExercisesCache.get(history);
  if (cached) return cached;
  // Jika hanya _activeSession / bioData / wellness yang berubah (array workouts berisi sesi identik),
  // pakai ulang daftar latihan agar buildExLookupByName & Memo downstream tidak ikut rebuild.
  if (matchHistoryWorkoutsSnapshot(history, _lastHistoryExSnapshot)) {
    _historyExercisesCache.set(history, _lastHistoryExSnapshot.list);
    return _lastHistoryExSnapshot.list;
  }
  const snap = buildHistoryWorkoutsSnapshot(history);
  const list = [];
  for (let ki = 0; ki < snap.workouts.length; ki++) {
    const wks = snap.workouts[ki];
    for (let wi = 0; wi < wks.length; wi++) {
      const w = wks[wi];
      if (Array.isArray(w?.exercises)) {
        for (let i = 0; i < w.exercises.length; i++) list.push(w.exercises[i]);
      }
      if (Array.isArray(w?.overriddenExercises)) {
        for (let i = 0; i < w.overriddenExercises.length; i++) list.push(w.overriddenExercises[i]);
      }
    }
  }
  _lastHistoryExSnapshot = { keys: snap.keys, workouts: snap.workouts, list };
  _historyExercisesCache.set(history, list);
  return list;
};

export const buildExLookupByName = (history, ...exLists) => {
  const histExercises = getHistoryExercises(history);
  for (let mi = 0; mi < _lookupMemoList.length; mi++) {
    const m = _lookupMemoList[mi];
    if (m.histExercises === histExercises && m.exLists.length === exLists.length) {
      let sameLists = true;
      for (let li = 0; li < exLists.length; li++) {
        if (m.exLists[li] !== exLists[li]) {
          sameLists = false;
          break;
        }
      }
      if (sameLists) return m.out;
    }
  }

  const kanonik = {};
  const out = {};
  const daftarkan = (ex) => {
    const id = ex?.id;
    if (id === undefined || id === null) return;
    let rawName = String(ex?.name || '').trim().toLowerCase();
    let nama = cleanExerciseNameForMatching ? cleanExerciseNameForMatching(ex?.name || '') : rawName;
    if (!nama && !rawName) return;
    let finalKey = nama || rawName;
    if ((String(id) === '104' || String(ex?.originalId) === '104') && (finalKey === 'cable seated lateral raise' || finalKey === 'seated cable lateral raise')) {
      finalKey = 'standing cable lateral raise';
    }
    const c = kanonik[finalKey] || (kanonik[finalKey] = { ...ex, id: canonicalExId(finalKey), name: ex.name });
    if (!out[String(id)]) out[String(id)] = c;
    if (ex.originalId && !out[String(ex.originalId)]) out[String(ex.originalId)] = c;
    if (rawName && !kanonik[rawName]) kanonik[rawName] = c;
  };
  exLists.forEach((list) => (list || []).forEach(daftarkan));
  histExercises.forEach(daftarkan);

  if (_lookupMemoList.length >= 4) _lookupMemoList.shift();
  _lookupMemoList.push({ histExercises, exLists, out });
  return out;
};

export const recomputeStrengthRecords = (history, logKeys, exLookup, gymProfiles = null, activeGymId = null, userProfile = null) => {
  const ids = new Set();
  (logKeys || []).forEach((k) => {
    const ex = resolveLoggedExercise(k, exLookup);
    if (ex) ids.add(String(ex.id));
  });
  if (ids.size === 0) return {};

  const out = {};
  Object.keys(history || {}).forEach((dateStr) => {
    const dateMs = new Date(dateStr).getTime();
    if (!Number.isFinite(dateMs)) return;
    (history[dateStr]?.workouts || []).forEach((wk) => {
      if (wk?.status !== 'completed' || !wk.log) return;
      Object.keys(wk.log).forEach((k) => {
        const exObj = resolveLoggedExercise(k, exLookup);
        const id = String(exObj?.id);
        if (!ids.has(id)) return;
        const rec = (out[id] = out[id] || { rm10: 0, rm10At: 0, rm10Best: 0, lastWeight: 0, _at: 0 });
        let bestInSession = 0;
        let rm10InSession = 0;
        const eqConf = exObj ? getEquipmentConfig(gymProfiles, activeGymId, exObj, userProfile) : null;
        
        Object.values(wk.log[k] || {}).forEach((s) => {
          if (!s || s.skipped || s.done === false || s.type === 'warmup' || !(Number(s.w) > 0 || Number(s.total_w) > 0) || !(Number(s.r) > 0)) return;
          const actW = getSetActualWeight(s, eqConf);
          const c10RM = estimate10RM(actW, s.r);
          if (c10RM > rm10InSession) rm10InSession = c10RM;
          if (c10RM > rec.rm10Best) rec.rm10Best = c10RM; // rekor sepanjang masa, buat grafik/PR
          if (actW > bestInSession) bestInSession = actW;
        });
        if (rm10InSession > 0 && dateMs >= rec.rm10At) { rec.rm10 = rm10InSession; rec.rm10At = dateMs; }
        if (bestInSession > 0 && dateMs >= rec._at) { rec._at = dateMs; rec.lastWeight = bestInSession; }
      });
    });
  });

  const clean = {};
  Object.entries(out).forEach(([id, r]) => {
    if (r.rm10 > 0) clean[id] = { rm10: r.rm10, rm10At: r.rm10At, rm10Best: r.rm10Best, lastWeight: r.lastWeight };
  });
  return clean;
};

// Single-pass WeakMap index untuk rm10Series:
// Dulu setiap panggilan rm10Series mengurutkan & memindai SELURUH 365+ hari history untuk
// satu latihan saja (12-20x full scan per render!). Sekarang satu scan membangun Map untuk
// seluruh latihan sekaligus dan setiap panggilan berikutnya O(1) (< 0.01 ms).
const _rm10IndexCache = new WeakMap();
const _EMPTY_ARR = Object.freeze([]);
let _lastRm10Snap = null;

const getOrBuildRm10Index = (history, exLookup, gymProfiles, activeGymId, userProfile) => {
  if (!history || typeof history !== 'object') return new Map();

  const normGyms = Array.isArray(gymProfiles) && gymProfiles.length > 0 ? gymProfiles : _EMPTY_ARR;
  const normGymId = activeGymId ?? null;
  const normProfile = userProfile || null;

  let bucket = _rm10IndexCache.get(history);
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      const entry = bucket[i];
      if (
        entry.exLookup === exLookup &&
        entry.gymProfiles === normGyms &&
        entry.activeGymId === normGymId &&
        entry.userProfile === normProfile
      ) {
        return entry.byExId;
      }
    }
  } else {
    bucket = [];
    _rm10IndexCache.set(history, bucket);
  }

  // Fast-path jika hanya _activeSession/bioData yang berubah pada history baru:
  if (
    _lastRm10Snap &&
    _lastRm10Snap.exLookup === exLookup &&
    _lastRm10Snap.gymProfiles === normGyms &&
    _lastRm10Snap.activeGymId === normGymId &&
    _lastRm10Snap.userProfile === normProfile &&
    matchHistoryWorkoutsSnapshot(history, _lastRm10Snap.snap)
  ) {
    if (bucket.length >= 4) bucket.shift();
    bucket.push({ exLookup, gymProfiles: normGyms, activeGymId: normGymId, userProfile: normProfile, byExId: _lastRm10Snap.byExId });
    return _lastRm10Snap.byExId;
  }

  const byExId = new Map();
  const eqConfCache = new WeakMap();
  const snap = buildHistoryWorkoutsSnapshot(history);
  const sortedDates = snap.keys.toSorted();

  for (let di = 0; di < sortedDates.length; di++) {
    const dateStr = sortedDates[di];
    const workouts = history[dateStr]?.workouts;
    if (!Array.isArray(workouts) || workouts.length === 0) continue;

    let perDateBest = null;
    for (let wi = 0; wi < workouts.length; wi++) {
      const wk = workouts[wi];
      if (wk?.status !== 'completed' || !wk.log) continue;
      const logKeys = Object.keys(wk.log);
      for (let ki = 0; ki < logKeys.length; ki++) {
        const k = logKeys[ki];
        const exObj = resolveLoggedExercise(k, exLookup);
        if (!exObj || exObj.id === undefined || exObj.id === null) continue;
        const idStr = String(exObj.id);
        let eqConf = eqConfCache.get(exObj);
        if (eqConf === undefined) {
          eqConf = getEquipmentConfig(gymProfiles, activeGymId, exObj, userProfile);
          eqConfCache.set(exObj, eqConf);
        }
        const setsObj = wk.log[k];
        if (!setsObj) continue;
        const setsArr = Array.isArray(setsObj) ? setsObj : Object.values(setsObj);
        for (let si = 0; si < setsArr.length; si++) {
          const s = setsArr[si];
          if (!s || s.skipped || s.done === false || s.type === 'warmup' || !(Number(s.w) > 0 || Number(s.total_w) > 0) || !(Number(s.r) > 0)) continue;
          const actW = getSetActualWeight(s, eqConf);
          const rawW = Number(s.input_w !== undefined ? s.input_w : s.w) || 0;
          const c = estimate10RM(actW, s.r);
          if (c <= 0) continue;
          if (!perDateBest) perDateBest = new Map();
          const cur = perDateBest.get(idStr);
          if (!cur || c > cur.rm10) {
            perDateBest.set(idStr, { date: dateStr, rm10: c, weight: actW, reps: Number(s.r), inputWeight: rawW });
          }
        }
      }
    }

    if (perDateBest) {
      perDateBest.forEach((pt, idStr) => {
        let arr = byExId.get(idStr);
        if (!arr) {
          arr = [];
          byExId.set(idStr, arr);
        }
        arr.push(pt);
      });
    }
  }

  _lastRm10Snap = {
    exLookup,
    gymProfiles: normGyms,
    activeGymId: normGymId,
    userProfile: normProfile,
    snap,
    byExId,
  };
  if (bucket.length >= 4) bucket.shift();
  bucket.push({ exLookup, gymProfiles: normGyms, activeGymId: normGymId, userProfile: normProfile, byExId });
  return byExId;
};

/**
 * Riwayat 10RM satu latihan, satu titik per sesi — bahan grafik progressive overload.
 * Sumbu Y wajib menggunakan actual weight (total_w).
 *
 * @returns {Array<{date: string, rm10: number, weight: number, reps: number, inputWeight: number}>} urut lama -> baru
 */
export const rm10Series = (history, exerciseId, exLookup, gymProfiles = null, activeGymId = null, userProfile = null) => {
  const byExId = getOrBuildRm10Index(history, exLookup, gymProfiles, activeGymId, userProfile);
  return byExId.get(String(exerciseId)) || [];
};

/**
 * Gabungkan 10RM tersimpan dengan yang dihitung dari riwayat (sesi TERAKHIR).
 */
export const mergeRm10 = (tersimpan, manualAt, dariRiwayat, rm10At) => {
  const a = Number(tersimpan) || 0;
  const b = Number(dariRiwayat) || 0;
  const manual = Number(manualAt) || 0;
  if (manual > 0 && (Number(rm10At) || 0) <= manual) return a;
  return b > 0 ? b : a;
};

/**
 * Rincian satu sesi untuk ditulis ke Health Connect: segmen per latihan + ringkasan teks.
 *
 * Sebelumnya sesi Logym masuk ke HC sebagai satu blok kosong — cuma nama, jenis, dan durasi.
 * Dibuka di Samsung Health, isinya tidak menunjukkan latihan apa pun.
 *
 * BATAS PLATFORM YANG PERLU DIKETAHUI SEBELUM BERHARAP LEBIH:
 *  - `repetitions` per segmen: ADA. Jumlah reps seluruh set latihan itu.
 *  - beban (kg): TIDAK ADA di skema HC mana pun. Satu-satunya jalan adalah teks `notes`,
 *    makanya ringkasan "3x10 @40kg" dirakit di sini.
 *  - jumlah SET sebagai angka: tidak ada juga; ikut ke teks.
 *
 * Waktu tiap segmen dibagi RATA sepanjang durasi sesi. Logym tidak mencatat kapan tiap latihan
 * dimulai — yang tersimpan cuma jam mulai & durasi sesi. HC mewajibkan segmen tidak tumpang
 * tindih dan berada di dalam rentang sesi, dan pembagian rata memenuhi itu.
 * ponytail: urutannya benar, durasinya perkiraan. Jalan naiknya: catat `startedAt` per latihan
 * saat set pertamanya dicentang.
 *
 * @returns {{segments: Array, notes: string}}
 */
export const buildHcSessionDetail = (workout, logs, startMs, endMs) => {
  const exercises = workout?.overriddenExercises || workout?.exercises || [];
  const span = Math.max(0, Number(endMs) - Number(startMs));
  if (exercises.length === 0 || span <= 0) return { segments: [], notes: '' };

  const slice = span / exercises.length;
  const segments = [];
  const ringkasan = [];

  exercises.forEach((ex, i) => {
    const sets = Object.values(setsForExercise(logs, ex, workout) || {}).filter(s => s?.done);
    if (sets.length === 0) return; // latihan yang tidak dikerjakan tidak ikut ditulis

    const reps = sets.reduce((n, s) => n + (Number(s.r) || 0), 0);
    segments.push({
      startDate: new Date(startMs + i * slice).toISOString(),
      endDate: new Date(startMs + (i + 1) * slice).toISOString(),
      type: ex?.name || '',
      reps,
    });

    // "Bench Press — 3x10 @40kg" — beban diambil dari set terberat, karena satu baris teks tidak
    // muat menampung beban tiap set dan yang terberat itu yang paling sering dicari orang.
    const nama = ex?.name || 'Latihan';
    const beratMaks = Math.max(0, ...sets.map(s => Number(s.w) || 0));
    const repsTypical = Math.round(reps / sets.length) || 0;

    let rincian;
    if (repsTypical > 0) {
      rincian = `${sets.length}x${repsTypical}`;
      if (beratMaks > 0) rincian += ` @${beratMaks}kg`;
    } else {
      // Latihan berbasis waktu (plank, dsb) tidak punya repetisi — versi lama menulis "Plank 3x0",
      // yang terbaca seperti nol repetisi alias tidak dikerjakan. Tampilkan durasinya.
      // Set 'time' menyimpan detik di `d`; set kardio menyimpan menit di `duration`.
      const detik = sets.reduce((n, s) => n + (Number(s.d) || Number(s.duration) * 60 || 0), 0);
      rincian = detik >= 60
        ? `${sets.length}x, total ${Math.round(detik / 60)} mnt`
        : `${sets.length}x, total ${Math.round(detik)} dtk`;
      if (!(detik > 0)) rincian = `${sets.length} set`;
    }
    ringkasan.push(`${nama} — ${rincian}`);
  });

  // Baris baru, bukan titik-tengah: Health Connect merender notes apa adanya, dan pemisah
  // titik-tengah membuat seluruh sesi jadi satu paragraf padat yang sulit dibaca.
  return { segments, notes: ringkasan.join('\n') };
};

/**
 * Deduplikasi sesi latihan harian (mencegah sesi kembar/dobel akibat sinkronisasi atau spam simpan).
 */
export const deduplicateWorkouts = (workouts) => {
  const rawList = Array.isArray(workouts) ? workouts : [];
  const seenIds = new Set();
  const byId = [];
  rawList.forEach(w => {
    if (!w) return;
    const wId = String(w.id || '');
    if (wId && seenIds.has(wId)) return;
    if (wId) seenIds.add(wId);
    byId.push(w);
  });

  const seenAdhocKeys = new Set();
  const result = [];
  byId.forEach(w => {
    if (w.programId === 'adhoc') {
      const sig = adhocSessionSignature(w);
      if (sig && seenAdhocKeys.has(sig)) return;
      if (sig) seenAdhocKeys.add(sig);
    }
    result.push(w);
  });

  return result;
};

/**
 * Menit aktif SATU HARI: menit jalan + durasi latihan.
 *
 * SATU rumus untuk kartu, grafik, dan kartu bagikan — alasan yang sama dengan dailyBurnCalories.
 * Grafik dulu tidak memakai rumus apa pun: ia membaca `bioData.activeMinutes` mentah, field yang
 * TIDAK PERNAH ditulis siapa pun kecuali input manual — dan handleSaveManualData justru
 * MENGHAPUSNYA lagi kalau nilainya sama dengan hasil hitung. Jadi untuk hampir semua hari field
 * itu tidak ada, dan batang "Durasi Aktif" di grafik selalu kosong sementara kartunya terisi.
 *
 * LANGKAH SAAT KARDIO DI GYM TIDAK DIHITUNG DUA KALI. Treadmill 30 menit menghasilkan langkah
 * yang jadi ~30 menit-langkah, lalu sesinya sendiri menyumbang 30 menit lagi — totalnya 60 menit
 * untuk setengah jam yang sama. Menit-langkah dikurangi sebanyak durasi sesi kardio hari itu.
 *
 * ponytail: pengurangannya pakai durasi sesi, bukan irisan jam sebenarnya — sebaran langkah per
 * jam tidak ikut disimpan (sengaja; lihat batas 1 MiB dokumen tahunan). Sesi CAMPURAN yang cuma
 * ditutup treadmill 10 menit karena itu terkoreksi sedikit berlebihan. Jalan naiknya: simpan
 * bucket per jam hari ini saja, lalu kecualikan jam yang tertutup `startedAt`..`startedAt+durasi`.
 */
export const dailyActiveMinutes = (bioData, workouts, dayExerciseLogs = null) => {
  const bio = bioData || {};
  const list = deduplicateWorkouts(workouts)
    .filter(w => {
      if (w?.status === 'completed') return true;
      if (w?.programId === 'adhoc') {
        const l = w.log || {};
        return Object.values(l).some(sets => 
          (Array.isArray(sets) ? sets : Object.values(sets || {})).some(s => s?.done && !s?.skipped)
        );
      }
      return false;
    });

  let workoutMinutes = 0;
  let cardioMinutes = 0;
  list.forEach(w => {
    let mins = parseWorkoutDurationMinutes(w.duration);
    if (mins <= 0) {
      // Invariant SSOT: Sesi selesai tidak boleh menghasilkan 0 menit jika ada log/set selesai
      const exs = w.overriddenExercises || w.exercises || [];
      const logs = (w.log && Object.keys(w.log).length > 0) ? w.log : dayExerciseLogs;
      const spanSecs = sessionSpanSeconds(exs, logs);
      if (spanSecs > 0) {
        mins = Math.round(spanSecs / 60);
      } else {
        const totalDoneSets = Object.values(logs || {}).reduce((n, sets) => n + (Array.isArray(sets) ? sets : Object.values(sets || {})).filter(s => s?.done).length, 0);
        if (totalDoneSets > 0) mins = Math.max(1, Math.round((totalDoneSets * 90) / 60));
      }
    }
    workoutMinutes += mins;
    // Menit kardio diambil dari DURASI SET yang benar-benar tercatat, bukan dari jenis sesinya.
    // Dulu penggolongannya all-or-nothing lewat guessWorkoutType: sesi beban yang ditutup
    // treadmill 8 menit dihitung 100% beban (menit kardionya hilang), dan sesi yang mayoritas
    // kardio dihitung 100% kardio (menit bebannya hilang). Sesi campuran itu justru yang paling
    // umum. Lihat sessionMinutesByKind.
    const logs = (w.log && Object.keys(w.log).length > 0) ? w.log : dayExerciseLogs;
    const perJenis = sessionMinutesByKind(w, logs);
    if (perJenis.kardio > 0 || perJenis.beban > 0) {
      cardioMinutes += Math.min(mins || perJenis.kardio, perJenis.kardio);
    } else if (guessWorkoutType(w.overriddenExercises || w.exercises) !== 'strengthTraining') {
      // Tanpa set tercatat (riwayat lama / kalori dari wearable), jatuh ke aturan lama.
      cardioMinutes += mins;
    }
  });

  // Fallback langkah: jika stepMinutes dari Health Connect belum ada, gunakan standar WHO (100 langkah/menit)
  const rawStepMinutes = Math.round(Number(bio.stepMinutes)) || (Number(bio.steps) > 0 ? Math.round(Number(bio.steps) / 100) : 0);
  // Tidak pernah negatif: kalau sesi kardio lebih panjang dari menit-langkah hari itu, yang benar
  // adalah nol menit jalan terpisah, bukan mengurangi durasi latihan.
  const stepMinutes = Math.max(0, rawStepMinutes - Math.min(rawStepMinutes, cardioMinutes));

  const auto = stepMinutes + workoutMinutes;
  const manual = Number(bio.activeMinutes) || 0;
  return {
    total: Math.max(manual, auto),
    auto, manual, stepMinutes, workoutMinutes,
    cardioMinutes, weightMinutes: workoutMinutes - cardioMinutes,
    isManual: manual > auto,
  };
};

/**
 * Kalori terbakar SATU HARI: BMR + langkah + latihan.
 *
 * SATU rumus untuk semua pemakai. Sebelumnya rumus ini disalin di empat tempat — useMemo
 * DashboardTab, handleSaveWorkout, ActivityChart, dan ShareCardGenerator — dan salinan yang
 * berbeda-beda itulah yang membuat kartu, grafik, dan kartu bagikan menampilkan tiga angka
 * berbeda untuk hari yang sama.
 *
 * KENAPA DIHITUNG, BUKAN DIBACA dari `bioData.activityCalories`: field itu pernah jadi rebutan.
 * Health Connect menimpanya dengan kalori AKTIF (tanpa BMR, dan sudah termasuk record yang Logym
 * sendiri tulis ke sana), sementara Logym menulisnya sebagai TOTAL (dengan BMR). Satu field, dua
 * satuan, dua penulis — hari yang disinkron HC tampil ~600 kkal, hari hitungan Logym ~2.400 kkal,
 * dan latihan yang sama terhitung dua kali. Sekarang field itu murni KELUARAN (buat Lomeal yang
 * membacanya langsung), tidak pernah jadi masukan hitungan.
 *
 * @param {object} bioData bioData hari itu
 * @param {Array} workouts day.workouts hari itu
 * @param {number} fallbackWeightKg dipakai kalau hari itu tidak mencatat berat badan
 * @param {object} [dayExerciseLogs] log tingkat-hari, untuk sesi yang `log`-nya kosong
 */
export const dailyBurnCalories = (bioData, workouts, fallbackWeightKg, dayExerciseLogs, profile = null) => {
  const bio = bioData || {};
  const weight = Number(bio.weight) || Number(fallbackWeightKg) || 70;

  let workout = 0;
  let kardio = 0;
  let beban = 0;
  let sessions = 0;
  const list = deduplicateWorkouts(workouts);

  list
    .filter(w => {
      if (w?.status === 'completed') return true;
      if (w?.programId === 'adhoc') {
        const l = w.log || {};
        return Object.values(l).some(sets => 
          (Array.isArray(sets) ? sets : Object.values(sets || {})).some(s => s?.done && !s?.skipped)
        );
      }
      return false;
    })
    .forEach(w => {
      const logs = (w.log && Object.keys(w.log).length > 0) ? w.log : (w.programId === 'adhoc' ? null : dayExerciseLogs);
      workout += calculateSmartWorkoutCalories(weight, w, logs, 90, profile);
      // Rincian diambil dari splitWorkoutCalories, yang menjamin kardio+beban = total sesi itu —
      // jadi segmen bar tidak pernah meleset dari angka besarnya.
      const s = splitWorkoutCalories(weight, w, logs, 90, profile);
      kardio += s.kardio;
      beban += s.beban;
      sessions++;
    });

  // BMR selalu turunan Logym (dayBmr), bukan angka mentah bioData.bmr — field itu ditulis lima
  // produsen dengan rumus berbeda dan bikin dasar kalori harian meloncat 1600/1700/2900.
  // Fallback 1600 menyamakan konvensi Lomeal (nutrition.js: calcBMR(profile) || 1600).
  const bmr = dayBmr(bio, profile) || 1600;
  const steps = Math.round(Number(bio.steps) * 0.04) || 0;

  // TEF (Thermic Effect of Food) — pilar ke-4 metabolisme:
  // 1. Jika rincian makronutrisi (Protein, Karbohidrat, Lemak) tersedia:
  //    - Protein TEF ~25% (4 kcal/g x 25% = 1.0 kcal/g)
  //    - Karbohidrat TEF ~7.5% (4 kcal/g x 7.5% = 0.3 kcal/g)
  //    - Lemak TEF ~2% (9 kcal/g x 2% = 0.18 kcal/g)
  // 2. Jika hanya ada total kalori makanan: 10% x kalori makanan (standar mixed diet).
  // 3. Jika belum ada catatan makanan: TEF = 0 (tidak ada makanan → tidak ada energi cerna).
  const proteinG = Number(bio.protein ?? bio.nutritionProtein) || 0;
  const carbsG = Number(bio.carbs ?? bio.nutritionCarbs) || 0;
  const fatG = Number(bio.fat ?? bio.nutritionFat) || 0;
  const nutritionKcal = Number(bio.nutritionCalories) || 0;

  let tef = 0;
  const hasMacros = proteinG > 0 || carbsG > 0 || fatG > 0;
  if (hasMacros) {
    const tefP = proteinG * 4 * 0.25;   // 25% kalori protein
    const tefC = carbsG * 4 * 0.075;   // 7.5% kalori karbohidrat
    const tefF = fatG * 9 * 0.02;      // 2% kalori lemak
    tef = Math.round(tefP + tefC + tefF);
  } else if (nutritionKcal > 0) {
    tef = Math.round(nutritionKcal * 0.10);
  }
  // else: tef tetap 0 — belum ada makanan, belum ada energi pencernaan

  const floor = bmr + steps + workout + tef;

  // Angka manual menggantikan BASIS (BMR + langkah + TEF) saja — latihan Logym hari itu SELALU
  // ditambahkan di atasnya. Manual dimaksudkan untuk menimpa sinkronisasi alat/app LAIN, bukan
  // pencatatan latihan sendiri.
  const isManual = !!bio._manualFlags?.activityCalories;
  const manualBase = isManual ? Math.max(bmr + tef, manualFieldValue(bio, 'activityCalories')) : 0;

  return {
    total: isManual ? manualBase + workout : floor,
    floor,   // lantai mentah TANPA manual — dipakai Lomeal sebagai basis koreksi
    workout, kardio, beban, bmr, steps, tef, hasMacros,
    macros: { protein: proteinG, carbs: carbsG, fat: fatG },
    sessions, isManual, manualBase,
  };
};

export const MIN_SAFE_KCAL = { male: 1500, female: 1200 };

/**
 * Target Kalori Fleksibel (Dynamic Calorie Cycling)
 * SSOT rumus bersama Logym & Lomeal:
 * Target Makan = Total Kalori Dibakar (TDEE Hari Ini) + Program Delta (Defisit/Surplus)
 * - Rest day / bakar sedikit -> target makan turun (defisit tetap terjaga).
 * - Workout day / bakar banyak -> target makan naik (memberi bahan bakar pemulihan).
 * - Dibatasi batas aman minimum (safe min: 1500 pria / 1200 wanita).
 */
export const calcDynamicTarget = (baseTargets, burnedTotal, gender = 'male') => {
  if (!baseTargets) return 2000;
  const baseKcal = baseTargets.kcal || baseTargets.targetKcal || baseTargets.activityCalories || 2000;
  const burn = Number(burnedTotal) || 0;
  if (burn <= 0) return baseKcal;

  let programDelta = 0;
  if (baseTargets.programDelta != null) {
    programDelta = Number(baseTargets.programDelta) || 0;
  } else if (baseTargets.customDeltaKcal != null) {
    const d = Math.abs(baseTargets.customDeltaKcal);
    if (baseTargets.dietGoal === 'cutting' || baseTargets.dietGoal === 'cut') programDelta = -d;
    else if (baseTargets.dietGoal === 'bulk' || baseTargets.dietGoal === 'bulking') programDelta = d;
  } else if (baseTargets.tdee && baseTargets.kcal) {
    programDelta = baseTargets.kcal - baseTargets.tdee;
  } else if (baseTargets.calorieDelta != null) {
    programDelta = Number(baseTargets.calorieDelta) || 0;
  }

  const rawTarget = Math.round(burn + programDelta);
  const safeMin = MIN_SAFE_KCAL[gender === 'female' ? 'female' : 'male'] || 1500;
  return Math.max(rawTarget, safeMin);
};

/**
 * Payload ringkasan aktivitas Logym untuk disinkronkan ke dokumen root user (`logym_users/{uid}`)
 * SSOT Engine sinkronisasi ke Lomeal:
 * - Menghitung kalori dibakar real-time via `dailyBurnCalories` (TDEE).
 * - Mengirim kalori murni olahraga (EAT: workoutCalories / eatKcal).
 * - Mengirim rincian BMR, NEAT langkah, TEF, jumlah sesi dan latihan yang selesai.
 */
export const buildLogymSyncPayload = (history, userProfileOrWeight = 70, targetDateStr = null, lomealToday = null) => {
  const todayStr = targetDateStr || getLocalYMD(new Date());
  const todayData = history?.[todayStr] || {};
  const rawWorkouts = todayData.workouts || [];
  const completedWorkouts = deduplicateWorkouts(rawWorkouts).filter(w => w?.status === 'completed' || w?.programId === 'adhoc');

  let completedExercisesCount = 0;
  completedWorkouts.forEach(w => {
    const exs = w.overriddenExercises || w.exercises || [];
    const log = w.log || {};
    exs.forEach(ex => {
      const sLog = log[ex.id] || Object.entries(log).find(([k]) => k === String(ex.id) || k.startsWith(`${ex.id}-`))?.[1];
      if (sLog && Object.values(sLog).some(s => s?.done && !s?.skipped)) {
        completedExercisesCount++;
      }
    });
  });

  const userWeight = typeof userProfileOrWeight === 'number'
    ? userProfileOrWeight
    : (Number(todayData.bioData?.weight) || Number(userProfileOrWeight?.weight) || 70);
  const userProfile = typeof userProfileOrWeight === 'object' && userProfileOrWeight !== null ? userProfileOrWeight : null;

  const lomealFresh = lomealToday?.ymd === todayStr ? lomealToday : null;
  const effectiveBio = {
    ...(todayData.bioData || {}),
    nutritionCalories: lomealFresh?.kcal ?? todayData.bioData?.nutritionCalories,
    protein: lomealFresh?.protein ?? todayData.bioData?.protein,
    carbs: lomealFresh?.carbs ?? todayData.bioData?.carbs,
    fat: lomealFresh?.fat ?? todayData.bioData?.fat,
  };

  const burn = dailyBurnCalories(effectiveBio, completedWorkouts, userWeight, todayData.exerciseLogs, userProfile);
  const totalBurn = burn.total > 0 ? burn.total : (Number(todayData.bioData?.activityCalories) || 0);
  const steps = Number(todayData.bioData?.steps) || 0;

  return {
    logymSync: {
      today: {
        ymd: todayStr,
        kcal: totalBurn,                // Total kalori dibakar hari ini (TDEE)
        burnedKcal: totalBurn,
        floorKcal: burn.floor || totalBurn,
        workoutCalories: burn.workout, // Kalori murni olahraga (EAT)
        eatKcal: burn.workout,
        kardioCalories: burn.kardio,
        bebanCalories: burn.beban,
        workoutsCount: completedWorkouts.length,
        sessionsCount: completedWorkouts.length,
        exercisesCount: completedExercisesCount,
        steps,
        stepsKcal: burn.steps || Math.round(steps * 0.04),
        bmr: burn.bmr || Number(todayData.bioData?.bmr) || 0,
        tef: burn.tef || 0,
        updatedAt: Date.now()
      }
    }
  };
};

/**
 * Estimasi kalori terbakar saat sesi LIVE berlangsung.
 * Menggabungkan durasi baseline (mondar-mandir di gym) dengan tambahan intensitas set selesai.
 */
export const calculateLiveWorkoutCalories = (weightKg, exercises, logs, currentDurationSecs) => {
  const weight = Number(weightKg) || 70;
  let extraCalories = 0;
  let totalDoneSets = 0;
  
  if (exercises && logs) {
    exercises.forEach(ex => {
      if (!ex) return;
      const exLogs = logs[ex.id]
        || Object.entries(logs).find(([k]) => String(k) === String(ex.id) || String(k).startsWith(`${ex.id}-`))?.[1];
      if (!exLogs) return;

      const setList = Array.isArray(exLogs) ? exLogs : Object.values(exLogs);
      setList.forEach(set => {
        if (set?.done && !set?.skipped) {
          totalDoneSets++;
          extraCalories += setExtraCalories(weight, ex, set);
        }
      });
    });
  }

  // Jika belum ada satupun set yang diselesaikan, kalori live tetap 0 kcal
  if (totalDoneSets === 0) return 0;

  // Baseline kalori selama di gym (MET 2.5: aktivitas ringan, berdiri, berjalan pelan)
  const baselineCalories = weight * 2.5 * (currentDurationSecs / 3600);

  return Math.round(baselineCalories + extraCalories);
};

/**
 * Hitung ulang beban aktual di SELURUH riwayat setelah beban dasar alat dibetulkan.
 *
 * ATURANNYA SENGAJA SEMPIT: hanya set yang beban dasarnya tercatat NOL (atau tidak tercatat sama
 * sekali) yang diperbaiki, dan hanya kalau konfigurasi gym sekarang memberi beban dasar > 0.
 * Set yang sudah menyimpan beban dasar sungguhan tidak disentuh.
 *
 * Kenapa sesempit itu: riwayat TIDAK menyimpan di gym mana sesi dikerjakan. Menghitung ulang
 * semuanya dengan konfigurasi gym aktif akan membetulkan sesi di gym itu dan merusak sesi di gym
 * lain. Membatasi pada set yang jelas-jelas "dihitung seolah dasarnya nol" membuat perbaikan ini
 * hanya menyentuh yang memang salah karena kolom inputnya dulu tidak ada.
 *
 * Murni: mengembalikan objek history BARU dan tidak mengubah masukannya. Pemanggil yang
 * memutuskan menyimpannya atau tidak, setelah pratinjau.
 *
 * @param {object} history seluruh riwayat
 * @param {object} exLookup peta id -> latihan (pakai buildExLookupByName)
 * @param {function} eqConfOf (ex) => konfigurasi alat untuk gym yang dipilih
 * @returns {{ next: object, diubah: number, contoh: Array }}
 */
export const repairActualWeights = (history, exLookup, eqConfOf) => {
  let diubah = 0;
  const contoh = [];
  const next = { ...(history || {}) };

  Object.keys(history || {}).forEach((tanggal) => {
    const hari = history[tanggal];
    if (!hari || !Array.isArray(hari.workouts)) return;
    let hariBerubah = false;

    const workouts = hari.workouts.map((wk) => {
      if (!wk || !wk.log) return wk;
      let sesiBerubah = false;
      const log = {};

      Object.keys(wk.log).forEach((kunci) => {
        const ex = resolveLoggedExercise(kunci, exLookup);
        const conf = ex ? eqConfOf(ex) : null;
        const dasarBaru = Number(conf?.baseWeight) || 0;
        const sets = wk.log[kunci];
        if (!conf || !sets) { log[kunci] = sets; return; }

        const daftar = Array.isArray(sets) ? sets : Object.values(sets);
        let adaYangBerubah = false;
        const baru = daftar.map((set) => {
          if (!set) return set;
          const dasarLama = Number(set.base_w) || 0;
          const rasioLama = Number(set.ratio) || 1;
          const input = Number(set.input_w !== undefined ? set.input_w : set.w) || 0;
          if (input <= 0) return set;                          // set kosong / bukan set beban
          const hasInvalidRatio = rasioLama < 1;
          const isCorruptedTotal = set.total_w !== undefined && Number(set.total_w) < input && !conf?.isAssisted;
          if (dasarLama > 0 && !hasInvalidRatio && !isCorruptedTotal) return set;
          if (dasarBaru <= 0 && !hasInvalidRatio && !isCorruptedTotal) return set;
          const rasio = 1;
          const totalBaru = Math.round((input + dasarBaru) * 100) / 100;
          if (totalBaru === (Number(set.total_w) || 0)) return set;
          adaYangBerubah = true;
          diubah++;
          if (contoh.length < 5) {
            contoh.push({ tanggal, latihan: ex?.name || String(kunci), dari: Number(set.total_w) || input, ke: totalBaru });
          }
          return { ...set, base_w: dasarBaru, ratio: rasio, total_w: totalBaru };
        });

        if (adaYangBerubah) { sesiBerubah = true; log[kunci] = Array.isArray(sets) ? baru : { ...baru }; }
        else log[kunci] = sets;
      });

      if (!sesiBerubah) return wk;
      hariBerubah = true;
      return { ...wk, log };
    });

    if (hariBerubah) next[tanggal] = { ...hari, workouts };
  });

  // Tanpa perubahan, kembalikan objek yang SAMA. `history` baru — walau isinya identik — memicu
  // efek auto-save dan satu penulisan penuh ke cloud tanpa isi apa pun.
  if (diubah === 0) return { next: history || {}, diubah: 0, contoh: [] };
  return { next, diubah, contoh };
};

/**
 * Hitung Rekor Pribadi (Personal Records / PR) dari seluruh riwayat latihan.
 * Minimalis, presisi, performan tinggi, dan menghormati rest day (weekly consistency streak).
 *
 * @param {object} history seluruh riwayat
 * @param {object} [exLookup] peta id -> latihan (opsional, untuk nama dan info alat)
 * @returns {object}
 */
export const calculatePersonalRecords = (history, exLookup = {}, gymProfiles = null, activeGymId = null, userProfile = null) => {
  let lifetimeVolumeKg = 0;
  let maxSessionVolume = { volumeKg: 0, date: '', workoutName: '' };
  let totalWorkouts = 0;

  // Trackers for Big 3
  const bestBench = { name: '', weight1RM: 0, date: '', isFlat: false };
  const bestSquat = { name: '', weight1RM: 0, date: '' };
  const bestDeadlift = { name: '', weight1RM: 0, date: '' };

  const completedWeeks = new Set();

  const isBenchName = (name) => {
    const n = (name || '').toLowerCase();
    return n.includes('bench press') || n.includes('chest press') || n.includes('dumbbell press');
  };

  const isSquatName = (name) => {
    const n = (name || '').toLowerCase();
    return n.includes('squat') || n.includes('leg press') || n.includes('hack squat');
  };

  const isDeadliftName = (name) => {
    const n = (name || '').toLowerCase();
    return n.includes('deadlift') || n.includes('rdl');
  };

  const sortedDates = Object.keys(history || {}).sort();

  sortedDates.forEach((dateStr) => {
    const day = history[dateStr];
    if (!day || !Array.isArray(day.workouts)) return;

    let hasCompletedInDay = false;

    day.workouts.forEach((w) => {
      if (!w || (w.status !== 'completed' && w.programId !== 'adhoc')) return;
      const log = w.log || {};
      const keys = Object.keys(log);
      if (keys.length === 0) return;

      if (w.status !== 'completed') {
        const hasAnyDone = keys.some((k) => {
          const sObj = log[k];
          const sList = Array.isArray(sObj) ? sObj : Object.values(sObj || {});
          return sList.some((s) => s && !s.skipped && s.done === true);
        });
        if (!hasAnyDone) return;
      }

      hasCompletedInDay = true;
      totalWorkouts++;

      let sessionVol = 0;

      keys.forEach((key) => {
        const ex = resolveLoggedExercise(key, exLookup);
        const exName = ex?.name || String(key);
        const eqConf = ex ? getEquipmentConfig(gymProfiles, activeGymId, ex, userProfile) : null;
        const sets = log[key];
        const setList = Array.isArray(sets) ? sets : Object.values(sets || {});

        setList.forEach((set) => {
          if (!set || set.skipped || set.done === false || set.type === 'warmup') return;
          const wKg = getSetActualWeight(set, eqConf);
          const reps = Number(set.r) || 0;

          if (reps > 0 && wKg > 0) {
            sessionVol += wKg * reps;
            const oneRM = estimate1RM(wKg, reps);

            // Big 3: Bench
            if (isBenchName(exName)) {
              const isFlat = !exName.toLowerCase().includes('incline') && !exName.toLowerCase().includes('decline');
              if (isFlat) {
                if (!bestBench.isFlat || oneRM > bestBench.weight1RM) {
                  bestBench.name = exName;
                  bestBench.weight1RM = Math.round(oneRM * 10) / 10;
                  bestBench.date = dateStr;
                  bestBench.isFlat = true;
                }
              } else if (!bestBench.isFlat && oneRM > bestBench.weight1RM) {
                bestBench.name = exName;
                bestBench.weight1RM = Math.round(oneRM * 10) / 10;
                bestBench.date = dateStr;
                bestBench.isFlat = false;
              }
            }

            // Big 3: Squat
            if (isSquatName(exName)) {
              if (oneRM > bestSquat.weight1RM) {
                bestSquat.name = exName;
                bestSquat.weight1RM = Math.round(oneRM * 10) / 10;
                bestSquat.date = dateStr;
              }
            }

            // Big 3: Deadlift
            if (isDeadliftName(exName)) {
              if (oneRM > bestDeadlift.weight1RM) {
                bestDeadlift.name = exName;
                bestDeadlift.weight1RM = Math.round(oneRM * 10) / 10;
                bestDeadlift.date = dateStr;
              }
            }
          }
        });
      });

      lifetimeVolumeKg += sessionVol;

      if (sessionVol > maxSessionVolume.volumeKg) {
        maxSessionVolume = {
          volumeKg: Math.round(sessionVol),
          date: dateStr,
          workoutName: w.programName || w.name || 'Sesi Latihan',
        };
      }
    });

    if (hasCompletedInDay) {
      // Calculate Monday of week
      const d = new Date(dateStr + 'T12:00:00');
      const dayOfWeek = d.getDay(); // 0 is Sun, 1 is Mon
      const diff = d.getDate() - dayOfWeek + (dayOfWeek === 0 ? -6 : 1);
      const monday = new Date(d.setDate(diff));
      const monStr = monday.toISOString().slice(0, 10);
      completedWeeks.add(monStr);
    }
  });

  // Calculate weekly consistency streak
  const sortedMondays = Array.from(completedWeeks).sort();
  let longestWeeklyStreak = 0;
  let currentStreak = 0;
  let prevMonTime = null;

  sortedMondays.forEach((monStr) => {
    const monTime = new Date(monStr + 'T12:00:00').getTime();
    if (prevMonTime === null) {
      currentStreak = 1;
    } else {
      const diffDays = Math.round((monTime - prevMonTime) / (86400 * 1000));
      if (diffDays === 7) {
        currentStreak++;
      } else {
        currentStreak = 1;
      }
    }
    if (currentStreak > longestWeeklyStreak) {
      longestWeeklyStreak = currentStreak;
    }
    prevMonTime = monTime;
  });

  const big3Total = Math.round(((bestBench.weight1RM || 0) + (bestSquat.weight1RM || 0) + (bestDeadlift.weight1RM || 0)) * 10) / 10;

  return {
    big3: {
      total: big3Total,
      bench: bestBench,
      squat: bestSquat,
      deadlift: bestDeadlift,
    },
    maxSessionVolume: {
      ...maxSessionVolume,
      analogy: getTonaseAnalogy(maxSessionVolume.volumeKg),
    },
    lifetimeVolumeKg: Math.round(lifetimeVolumeKg),
    lifetimeAnalogy: getTonaseAnalogy(lifetimeVolumeKg),
    longestWeeklyStreak,
    totalWorkouts,
  };
};

/**
 * Analogi menyenangkan untuk menggambarkan total beban tonase latihan.
 * @param {number} weightKg total beban dalam kg
 * @returns {string} analogi singkat yang menarik
 */
export const getTonaseAnalogy = (weightKg) => {
  const tons = (Number(weightKg) || 0) / 1000;
  if (tons <= 0) return 'Belum ada beban';
  if (tons < 0.5) return '1 Motor Sport 🏍️';
  if (tons < 1.5) return '1 Mobil Mini Cooper 🚗';
  if (tons < 3) return '1 Ekor Kuda Nil 🦛';
  if (tons < 6) return '1 Gajah Asia Dewasa 🐘';
  if (tons < 10) return '1 Ekor T-Rex 🦖';
  if (tons < 16) return '2 Gajah Afrika 🐘🐘';
  if (tons < 25) return '1 Truk Fuso 🚛';
  if (tons < 50) return '1 Paus Bungkuk Dewasa 🐋';
  return '1 Pesawat Boeing ✈️';
};

/**
 * Target Progresif Cerdas (Dynamic Double Progression)
 *
 * Prinsip Olahraga & Hipertrofi:
 * 1. Alignment Alat: Beban hanya boleh naik kelipatan yang benar-benar ada di alat gym
 *    (misal 2.5 kg atau 5 kg). Tidak boleh menyarankan +1.25 kg jika alatnya hanya punya lompatan 2.5 kg.
 * 2. Double Progression:
 *    - Tahap 1 (Reps First): Jika beban berikutnya di alat lompatannya besar (misal 50 -> 52.5 kg atau 20 -> 25 kg),
 *      dan proyeksi repetisi di beban baru masih di bawah target range (< targetReps),
 *      user disarankan menaikkan repetisi dulu pada beban yang sama (+1 reps) dan mematangkan form/tempo.
 *    - Tahap 2 (Weight Jump): Begitu repetisi sesi lalu cukup tinggi sehingga estimasi 1RM mampu
 *      mengangkat beban baru setidaknya di targetReps (misal 50 kg x 14 reps -> mampu angkat 52.5 kg x 10 reps),
 *      target beban melompat ke kelipatan alat berikutnya (+step) dan repetisi di-reset kembali ke target dasar.
 */
export const calculateProgressiveOverloadTarget = ({
  lastSessionWeight = 0,
  lastSessionReps = 0,
  targetReps = 10,
  equipStep = 2.5,
  ratio = 1,
  goal = 'muscle_gain',
  experience = 'intermediate',
  isImperial = false,
}) => {
  const uStr = isImperial ? 'lbs' : 'kg';
  const toDisp = (kg) => (isImperial ? Math.round(Number(kg) * 2.20462 * 10) / 10 : Number(kg));
  const effectiveStep = Math.round(Number(equipStep) * (Number(ratio) || 1) * 100) / 100 || 2.5;

  // Kenaikan persentase 2.5% dibulatkan ke kelipatan effectiveStep
  const pctStep = lastSessionWeight > 0 ? Math.round((lastSessionWeight * 0.025) / effectiveStep) * effectiveStep : 0;
  const step = Math.max(effectiveStep, pctStep);
  const nextWeight = Math.round((lastSessionWeight + step) * 100) / 100;

  // Latihan tanpa beban (Body Weight murni)
  if (lastSessionWeight <= 0) {
    const nextReps = lastSessionReps > 0 ? Math.max(targetReps, lastSessionReps + 1) : targetReps;
    return {
      targetWeight: 0,
      targetReps: nextReps,
      step: 0,
      mode: 'reps_first',
      repsReadyThreshold: targetReps,
      isWeightJump: false,
      message: `Fokus kejar ${nextReps} reps dengan form bersih dan terkontrol!`
    };
  }

  // Double Progression Threshold:
  // Berapa repetisi minimal di lastSessionWeight agar saat naik ke nextWeight, repetisi tidak jatuh di bawah targetReps?
  // Rumus Epley: 1RM = W * (1 + R/30) => W_next * (1 + targetReps/30) = W_last * (1 + R_ready/30)
  const repRatio = (nextWeight / lastSessionWeight) * (1 + targetReps / 30);
  const calculatedThreshold = Math.ceil(30 * (repRatio - 1));
  const repsReadyThreshold = Math.min(
    Math.max(targetReps + 2, calculatedThreshold),
    targetReps + 5
  );

  const isReadyForWeightJump = lastSessionReps >= repsReadyThreshold;
  const reachedTargetReps = lastSessionReps >= targetReps;

  if (goal === 'fat_loss') {
    return {
      targetWeight: lastSessionWeight,
      targetReps,
      step,
      mode: 'maintain',
      repsReadyThreshold,
      isWeightJump: false,
      message: `Pertahankan beban ${toDisp(lastSessionWeight)} ${uStr} dan form solid untuk jaga massa otot.`
    };
  }

  if (goal === 'strength') {
    if (reachedTargetReps) {
      return {
        targetWeight: nextWeight,
        targetReps,
        step,
        mode: 'weight_jump',
        repsReadyThreshold,
        isWeightJump: true,
        message: `Target kekuatan tembus! Naik ke ${toDisp(nextWeight)} ${uStr} (+${toDisp(step)} ${uStr}), jaga stabilitas form.`
      };
    } else {
      return {
        targetWeight: lastSessionWeight,
        targetReps,
        step,
        mode: 'reps_first',
        repsReadyThreshold,
        isWeightJump: false,
        message: `Adaptasi di ${toDisp(lastSessionWeight)} ${uStr}. Kejar ${targetReps} reps dengan form solid!`
      };
    }
  }

  // Default: muscle_gain / general (Hypertrophy Double Progression)
  if (isReadyForWeightJump) {
    return {
      targetWeight: nextWeight,
      targetReps,
      step,
      mode: 'weight_jump',
      repsReadyThreshold,
      isWeightJump: true,
      message: `Sudah tembus ${lastSessionReps} reps! Sekarang naik beban (+${toDisp(step)} ${uStr}), ${targetReps} reps saja dulu.`
    };
  }

  if (reachedTargetReps) {
    const nextTargetReps = Math.min(lastSessionReps + 1, repsReadyThreshold);
    return {
      targetWeight: lastSessionWeight,
      targetReps: nextTargetReps,
      step,
      mode: 'reps_first',
      repsReadyThreshold,
      isWeightJump: false,
      message: `Sudah capai ${lastSessionReps} reps! Kejar ${nextTargetReps} reps dulu sebelum naik beban (+${toDisp(step)} ${uStr}).`
    };
  }

  return {
    targetWeight: lastSessionWeight,
    targetReps,
    step,
    mode: 'reps_first',
    repsReadyThreshold,
    isWeightJump: false,
    message: `Pertahankan ${toDisp(lastSessionWeight)} ${uStr}. Kejar target ${targetReps} reps dengan form solid!`
  };
};

/**
 * Single Source of Truth (SSOT) untuk Target Progresif Latihan & Rekomendasi Input Awal.
 * Menggabungkan riwayat sesi lalu (rm10Series), profil gym (step/alat), wellness (deload/doms),
 * dan algoritma Dynamic Double Progression agar target Coach dan nilai pre-fill set selalu 100% sinkron.
 */
const _defaultLookupCache = new WeakMap();
const getCachedDefaultLookup = (history, exerciseLibrary, programs, extraExercises) => {
  if (!history || typeof history !== 'object') {
    return buildExLookupByName(history, exerciseLibrary, extraExercises, ...(programs || []).map(p => p?.exercises));
  }
  const cached = _defaultLookupCache.get(history);
  if (
    cached &&
    cached.exerciseLibrary === exerciseLibrary &&
    cached.programs === programs &&
    cached.extraExercises === extraExercises
  ) {
    return cached.lookup;
  }
  const lookup = buildExLookupByName(history, exerciseLibrary, extraExercises, ...(programs || []).map(p => p?.exercises));
  _defaultLookupCache.set(history, { exerciseLibrary, programs, extraExercises, lookup });
  return lookup;
};

export const resolveExerciseProgressiveTarget = ({
  ex,
  history = {},
  exerciseLibrary = _EMPTY_ARR,
  programs = _EMPTY_ARR,
  extraExercises = _EMPTY_ARR,
  gymProfiles = _EMPTY_ARR,
  activeGymId = null,
  userProfile = null,
  isImperial = false,
  wellness = null,
  exLookup = null,
}) => {
  if (!ex) {
    return {
      targetWeight: 0,
      inputWeight: 0,
      targetReps: 10,
      totalWeight: 0,
      lastSessionWeight: 0,
      lastSessionReps: 0,
      last10RM: 0,
      best10RM: 0,
      true10RM: 0,
      hasHistory: false,
      mode: 'default',
      isDeload: false,
      isDoms: false,
      isWeightJump: false,
      eqConf: null,
      step: isImperial ? 5 : 2.5,
      title: 'Target Hari Ini',
      message: 'Mulai latihan dengan form yang bersih dan terkontrol.',
    };
  }

  const eqConf = getEquipmentConfig(gymProfiles, activeGymId, ex, userProfile);
  const step = Number(eqConf?.increment) || gymStepFor(gymProfiles, activeGymId, ex?.equipment, false) || 2.5;

  let lookup = exLookup || getCachedDefaultLookup(history, exerciseLibrary, programs, extraExercises);
  const exKeyStr = ex?.id !== undefined && ex?.id !== null ? String(ex.id) : null;
  if (exKeyStr && !lookup[exKeyStr]) {
    lookup = buildExLookupByName(history, [ex], exerciseLibrary, extraExercises, ...(programs || []).map(p => p?.exercises));
  }
  const canonicalId = canonicalExId(ex?.name);
  const series = rm10Series(history, canonicalId, lookup, gymProfiles, activeGymId, userProfile);
  const lastPoint = series[series.length - 1];
  const histBest = series.reduce((m, p) => Math.max(m, p.rm10), 0);

  const libMatch = (exerciseLibrary || []).find(e =>
    e.id === ex?.originalId || e.id === ex?.id || e.name?.toLowerCase() === ex?.name?.toLowerCase()
  );
  const libBest = Number(libMatch?.rm10Best) || 0;
  const libLastW = Number(libMatch?.lastWeight) || 0;
  const libRm10 = Number(libMatch?.rm10) || 0;

  const best10RM = Math.max(histBest, libBest);
  const last10RM = lastPoint?.rm10 || libRm10;
  const lastSessionWeight = (lastPoint?.weight !== undefined && lastPoint?.weight > 0) ? lastPoint.weight : libLastW;
  const lastSessionInputWeight = (lastPoint?.inputWeight !== undefined && lastPoint?.inputWeight > 0) ? lastPoint.inputWeight : (eqConf ? calculateInputWeight(lastSessionWeight, eqConf) : lastSessionWeight);
  const lastSessionReps = (lastPoint?.reps !== undefined && lastPoint?.reps > 0) ? lastPoint.reps : (lastPoint ? 10 : (libLastW > 0 ? 10 : 0));
  const hasLastSession = lastSessionWeight > 0 && lastSessionReps > 0;

  const isDeload = wellness === 'deload';
  const isDoms = wellness === 'doms';

  if (hasLastSession) {
    if (isDeload) {
      const deloadWeight = Math.max(0, Math.round(lastSessionWeight * 0.825 * 2) / 2);
      const targetReps = ex?.reps || lastSessionReps || 10;
      const rawInput = calculateInputWeight(deloadWeight, eqConf);
      const inputWeight = roundDownToStep(rawInput, step);
      const totalWeight = calculateActualWeight(inputWeight, eqConf);
      return {
        targetWeight: totalWeight,
        inputWeight,
        targetReps,
        totalWeight,
        lastSessionWeight,
        lastSessionInputWeight,
        lastSessionReps,
        last10RM,
        best10RM,
        true10RM: last10RM > 0 ? last10RM : best10RM,
        hasHistory: true,
        mode: 'deload',
        isDeload: true,
        isDoms: false,
        isWeightJump: false,
        eqConf,
        step,
        title: 'Mode Deload',
        message: 'Beban dipangkas ~17.5% untuk pemulihan. Fokus kontrol tempo dan form bersih.',
      };
    }

    if (isDoms) {
      const targetActualWeight = lastSessionWeight;
      const targetReps = ex?.reps || lastSessionReps || 10;
      const rawInput = calculateInputWeight(targetActualWeight, eqConf);
      const inputWeight = roundDownToStep(rawInput, step);
      const totalWeight = calculateActualWeight(inputWeight, eqConf);
      return {
        targetWeight: totalWeight,
        inputWeight,
        targetReps,
        totalWeight,
        lastSessionWeight,
        lastSessionInputWeight,
        lastSessionReps,
        last10RM,
        best10RM,
        true10RM: last10RM > 0 ? last10RM : best10RM,
        hasHistory: true,
        mode: 'doms',
        isDeload: false,
        isDoms: true,
        isWeightJump: false,
        eqConf,
        step,
        title: 'Mode Pegal / Fokus Form',
        message: 'Otot sedang pegal. Beban dipertahankan, fokus tempo lambat dan form bersih.',
      };
    }

    const baseTargetReps = ex?.reps || 10;
    const goal = userProfile?.goal || 'muscle_gain';
    const exp = userProfile?.experience || 'beginner';

    const overloadPlan = calculateProgressiveOverloadTarget({
      lastSessionWeight,
      lastSessionReps,
      targetReps: baseTargetReps,
      equipStep: step,
      ratio: eqConf?.ratio || 1,
      goal,
      experience: exp,
      isImperial,
    });

    const targetActualWeight = overloadPlan.targetWeight;
    const targetReps = overloadPlan.targetReps;
    const rawInput = calculateInputWeight(targetActualWeight, eqConf);
    const inputWeight = roundDownToStep(rawInput, step);
    const totalWeight = calculateActualWeight(inputWeight, eqConf);

    return {
      targetWeight: totalWeight,
      inputWeight,
      targetReps,
      totalWeight,
      lastSessionWeight,
      lastSessionInputWeight,
      lastSessionReps,
      last10RM,
      best10RM,
      true10RM: last10RM > 0 ? last10RM : best10RM,
      hasHistory: true,
      mode: overloadPlan.mode,
      isWeightJump: overloadPlan.isWeightJump,
      isDeload: false,
      isDoms: false,
      overloadPlan,
      eqConf,
      step,
      title: 'Target Hari Ini',
      message: overloadPlan.message,
    };
  }

  // Fallback tanpa riwayat sesi lalu:
  const defInput = Number(ex?.defaultWeight) || 0;
  const inputWeight = roundDownToStep(defInput, step);
  const totalWeight = calculateActualWeight(inputWeight, eqConf);
  const targetReps = ex?.reps || 10;

  return {
    targetWeight: totalWeight,
    inputWeight,
    targetReps,
    totalWeight,
    lastSessionWeight: 0,
    lastSessionReps: 0,
    last10RM: 0,
    best10RM,
    true10RM: best10RM,
    hasHistory: false,
    mode: 'default',
    isDeload: false,
    isDoms: false,
    isWeightJump: false,
    overloadPlan: null,
    eqConf,
    step,
    title: 'Target Hari Ini',
    message: 'Awali dengan beban nyaman dan kuasai form gerakan (RPE 8).',
  };
};

/**
 * Menyaring daftar `extraExercises` yang masih menggantung di sesi aktif agar tidak muncul ganda
 * jika instance latihan ekstra tersebut sudah tersimpan di dalam workout `adhoc`.
 * Sengaja hanya mencocokkan ID instance milik workout `adhoc` (bukan nama/ID program reguler),
 * supaya pengguna selalu bisa menambahkan gerakan apa pun sebagai Latihan Ekstra meski gerakan
 * yang sama ada di program terjadwal atau sesi ekstra yang sudah selesai lebih dulu.
 */
export const filterDisplayExtraExercises = (extraExercises, sourceWorkouts) => {
  const savedAdhocInstanceIds = new Set();
  (sourceWorkouts || []).forEach((w) => {
    if (!w || w.programId !== 'adhoc') return;
    (w.exercises || []).forEach((e) => {
      if (!e || e.id === undefined || e.id === null) return;
      const eid = String(e.id);
      savedAdhocInstanceIds.add(eid);
      if (w.id) savedAdhocInstanceIds.add(`${eid}-${w.id}`);
    });
  });

  return (extraExercises || []).filter((ex) => {
    if (!ex) return false;
    const exId = ex.id !== undefined && ex.id !== null ? String(ex.id) : '';
    return !exId || !savedAdhocInstanceIds.has(exId);
  });
};

export const upsertPlannedAdhocExercise = (workouts, newEx, nowMs = Date.now()) => {
  const list = Array.isArray(workouts) ? workouts : [];
  if (!newEx) return { workouts: list, added: false, duplicate: false, workoutId: null };

  const idx = list.findIndex((w) => w && w.programId === 'adhoc' && w.status !== 'completed');
  if (idx >= 0) {
    const existing = list[idx];
    const targetName = (newEx.name || '').toLowerCase().trim();
    const targetId = newEx.id !== undefined && newEx.id !== null ? String(newEx.id) : '';
    const isDuplicate = (existing.exercises || []).some((e) => {
      if (!e) return false;
      const eName = (e.name || '').toLowerCase().trim();
      const eId = e.id !== undefined && e.id !== null ? String(e.id) : '';
      return (targetName && eName === targetName) || (targetId && eId === targetId);
    });
    if (isDuplicate) {
      return { workouts: list, added: false, duplicate: true, workoutId: existing.id };
    }
    const next = list.map((w, i) =>
      i === idx ? { ...w, exercises: [...(w.exercises || []), newEx] } : w
    );
    return { workouts: next, added: true, duplicate: false, workoutId: existing.id };
  }

  const created = {
    id: `adhoc_${nowMs}`,
    programId: 'adhoc',
    programName: 'Ekstra',
    status: 'planned',
    log: {},
    exercises: [newEx],
  };
  return { workouts: [...list, created], added: true, duplicate: false, workoutId: created.id };
};

export const removePlannedAdhocExercise = (workouts, exId) => {
  if (!Array.isArray(workouts) || !exId) return workouts;
  const targetStr = String(exId);
  let changed = false;
  const next = [];

  for (let i = 0; i < workouts.length; i++) {
    const w = workouts[i];
    if (w && w.programId === 'adhoc' && w.status !== 'completed') {
      const oldExs = Array.isArray(w.exercises) ? w.exercises : [];
      const filteredExs = oldExs.filter((e) => {
        if (!e) return false;
        const eid = e.id !== undefined && e.id !== null ? String(e.id) : '';
        const compound = w.id ? `${eid}-${w.id}` : '';
        return eid !== targetStr && compound !== targetStr;
      });
      if (filteredExs.length !== oldExs.length) {
        changed = true;
        if (filteredExs.length > 0) {
          next.push({ ...w, exercises: filteredExs });
        }
        continue;
      }
    }
    next.push(w);
  }

  return changed ? next : workouts;
};



