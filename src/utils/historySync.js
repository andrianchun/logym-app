// Logika rekonsiliasi history antara state lokal, baseline (kondisi terakhir yang diketahui
// tersimpan di server), dan snapshot server. Dipisah dari App.jsx supaya bisa dites —
// ini jalur yang kalau salah, sesi latihan user hilang permanen tanpa pesan error.

// Serialisasi kanonik (key di-sort) supaya perbandingan tidak terpengaruh urutan key
// antara objek buatan lokal vs hasil decode Firestore.
export const stableStringify = (val) => {
  if (val === null || typeof val !== 'object') return JSON.stringify(val) ?? 'null';
  if (Array.isArray(val)) return '[' + val.map(v => stableStringify(v === undefined ? null : v)).join(',') + ']';
  const keys = Object.keys(val).filter(k => val[k] !== undefined).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(val[k])).join(',') + '}';
};

// Cache WeakMap per referensi objek hari — menjaga biaya diff 365+ hari tetap O(1) untuk
// hari-hari yang tidak berubah, dengan validasi referensi anak (workouts/bioData/wellness)
// agar tetap 100% aman meskipun ada mutasi in-place tak terduga.
const _serializeDayCache = new WeakMap();
const _fingerprintCache = new WeakMap();

// Serialisasi satu hari history untuk diff auto-save (tanpa _activeSession yang per-device)
export const serializeDay = (val) => {
  if (val && typeof val === 'object') {
    const cached = _serializeDayCache.get(val);
    const wLen = Array.isArray(val.workouts) ? val.workouts.length : 0;
    if (
      cached &&
      cached.workouts === val.workouts &&
      cached.wLen === wLen &&
      cached.bioData === val.bioData &&
      cached.wellness === val.wellness &&
      cached.isDeloadWeek === val.isDeloadWeek &&
      cached._delete === val._delete
    ) {
      return cached.json;
    }
    const { _activeSession, ...dayData } = val;
    const json = stableStringify(dayData);
    _serializeDayCache.set(val, {
      workouts: val.workouts,
      wLen,
      bioData: val.bioData,
      wellness: val.wellness,
      isDeloadWeek: val.isDeloadWeek,
      _delete: val._delete,
      json,
    });
    return json;
  }
  return stableStringify(val ?? null);
};

// ── Sidik jari hari (baseline) ──────────────────────────────────────────────────────────────
//
// Baseline dulu menyimpan serializeDay UTUH per tanggal — artinya salinan KEDUA dari seluruh
// riwayat, di localStorage yang jatahnya cuma ~5 MB dan sudah dipakai __CACHED_HISTORY. Begitu
// jatahnya habis, setItem gagal dan baseline MEMBEKU di versi lama. Akibatnya bukan sekadar
// "boot lebih lambat": rekonsiliasi lalu membaca salinan basi sebagai "perubahan lokal belum
// terkirim", menolak snapshot server, dan mengirim salinan basi itu menimpa data yang lebih
// baru dari device lain. Kehilangan data lintas device, dipicu semata-mata oleh penyimpanan penuh.
//
// Baseline tidak pernah dibaca isinya — cuma DIBANDINGKAN. Jadi yang perlu disimpan cukup sidik
// jarinya. Satu-satunya bagian yang benar-benar dibaca adalah daftar id sesi (buat mendeteksi
// penghapusan), dan itu ikut disertakan apa adanya.
//
// Bentuknya: "<panjang36>.<hash36>|<id1>,<id2>,..." — dari beberapa KB per hari jadi puluhan byte.
//
// TRADEOFF YANG DISENGAJA: hash 32-bit bisa bertabrakan, dan tabrakan berarti satu perubahan
// dianggap "tidak ada" lalu tidak pernah terkirim. Panjang string ikut dimasukkan supaya dua isi
// yang berbeda harus sama panjang DAN sama hash — peluangnya jauh di bawah peluang penyimpanan
// penuh yang jadi sebab perubahan ini. Kalau kelak terasa kurang, perlebar ke dua hash (32 bit
// dari awal + 32 bit dari akhir), jangan kembali menyimpan JSON utuh.
const hash32 = (s) => {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
};

export const dayFingerprint = (day) => {
  if (day && typeof day === 'object') {
    const cached = _fingerprintCache.get(day);
    const wLen = Array.isArray(day.workouts) ? day.workouts.length : 0;
    if (
      cached &&
      cached.workouts === day.workouts &&
      cached.wLen === wLen &&
      cached.bioData === day.bioData &&
      cached.wellness === day.wellness &&
      cached.isDeloadWeek === day.isDeloadWeek &&
      cached._delete === day._delete
    ) {
      return cached.fp;
    }
    const json = serializeDay(day);
    const ids = (Array.isArray(day.workouts) ? day.workouts : [])
      .map(w => String(w?.id))
      .filter(id => id !== 'undefined' && id !== 'null');
    const fp = `${json.length.toString(36)}.${hash32(json)}|${ids.join(',')}`;
    _fingerprintCache.set(day, {
      workouts: day.workouts,
      wLen,
      bioData: day.bioData,
      wellness: day.wellness,
      isDeloadWeek: day.isDeloadWeek,
      _delete: day._delete,
      fp,
    });
    return fp;
  }
  const json = serializeDay(day);
  return `${json.length.toString(36)}.${hash32(json)}|`;
};

/**
 * Ubah baseline format lama (serializeDay utuh) jadi sidik jari.
 *
 * Tanpa ini, baseline lama di localStorage tidak akan pernah cocok dengan sidik jari yang baru:
 * SEMUA tanggal terlihat berubah dan seluruh riwayat setahun dikirim ulang sekali. Tulisannya
 * idempoten jadi tidak merusak, tapi mahal dan tidak perlu — nilai lamanya PERSIS serializeDay,
 * jadi sidik jarinya bisa dihitung langsung dari situ.
 */
export const migrateBaseline = (base) => {
  if (!base) return base;
  const out = {};
  let migrated = 0;
  Object.keys(base).forEach(d => {
    const v = base[d];
    if (typeof v !== 'string') return;
    if (v.includes('|') && /^[0-9a-z]+\.[0-9a-z]+\|/.test(v)) { out[d] = v; return; } // sudah baru
    const ids = (() => { try { return (JSON.parse(v)?.workouts || []).map(w => String(w?.id)).filter(id => id !== 'undefined'); } catch { return []; } })();
    out[d] = `${v.length.toString(36)}.${hash32(v)}|${ids.join(',')}`;
    migrated++;
  });
  if (migrated > 0) console.log(`[Baseline] ${migrated} tanggal dimigrasi ke sidik jari ringkas.`);
  return out;
};

// ── Format kabel `workouts` ────────────────────────────────────────────────────────────────
// Di dalam app, `day.workouts` itu ARRAY (93 titik baca bergantung pada itu — jangan diubah).
// Tapi di Firestore array TIDAK bisa di-merge: setDoc({merge:true}) mengganti seluruh array.
// Artinya device yang cuma mau menambah bioData ikut mengirim daftar sesi versi dia, dan
// kalau versinya basi, sesi dari device lain lenyap. Maka di kabel bentuknya MAP ber-key id,
// supaya Firestore bisa menggabungkan per-sesi. Konversinya cuma di dua fungsi ini.
//
// `_i` menyimpan urutan tampil, karena map tidak punya urutan. Tidak pernah bocor ke state app.

/** Server -> app. Menerima bentuk lama (array) maupun baru (map), supaya riwayat lama tetap terbaca. */
export const workoutsToArray = (w) => {
  if (w === undefined || w === null) return w; // hari tanpa workouts (mis. cuma bioData) — biarkan apa adanya
  if (Array.isArray(w)) return w;
  if (typeof w !== 'object') return [];
  return Object.values(w)
    .filter(v => v && typeof v === 'object')
    .sort((a, b) => (a._i ?? 0) - (b._i ?? 0))
    .map(({ _i, ...rest }) => rest);
};

/**
 * App -> server. `removedIds` diisi id sesi yang TADINYA ada di server tapi sekarang tidak lagi;
 * dengan merge map, key yang tidak disebut itu dibiarkan hidup, jadi penghapusan harus eksplisit.
 * @param {Array} list - day.workouts versi app
 * @param {string[]} removedIds
 * @param {*} deleteSentinel - deleteField() dari Firestore (di-inject supaya file ini bisa dites)
 */
export const workoutsToMap = (list, removedIds = [], deleteSentinel = null) => {
  const map = {};
  (Array.isArray(list) ? list : []).forEach((w, i) => {
    if (w && w.id !== undefined && w.id !== null) map[String(w.id)] = { ...w, _i: i };
  });
  removedIds.forEach(id => { if (!(String(id) in map)) map[String(id)] = deleteSentinel; });
  return map;
};

/**
 * Ambil daftar id sesi dari sebuah entri baseline.
 *
 * Menerima sidik jari baru ("len.hash|id1,id2") maupun serializeDay utuh dari versi lama —
 * baseline lama masih hidup di localStorage sampai migrateBaseline sempat jalan, dan salah baca
 * di sini berarti penghapusan sesi tidak pernah terkirim (sesi yang dihapus muncul lagi).
 */
export const workoutIdsFromBaseline = (entry) => {
  if (!entry || typeof entry !== 'string') return [];
  const bar = entry.indexOf('|');
  if (bar >= 0 && /^[0-9a-z]+\.[0-9a-z]+$/.test(entry.slice(0, bar))) {
    return entry.slice(bar + 1).split(',').filter(Boolean);
  }
  try {
    const day = JSON.parse(entry);
    return (day?.workouts || []).map(w => String(w?.id)).filter(id => id !== 'undefined');
  } catch { return []; }
};

/**
 * Membersihkan data secara rekursif dari nilai `undefined` sebelum dikirim ke Firestore.
 * Firestore melempar error fatal jika ada properti bersarang bernilai `undefined`.
 * FieldValue spesial (seperti deleteField()) tetap dipertahankan.
 */
export const cleanFirestoreData = (obj) => {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj._methodName || (obj.constructor && obj.constructor.name === 'FieldValue')) return obj;
  if (Array.isArray(obj)) {
    return obj
      .filter(item => item !== undefined)
      .map(item => cleanFirestoreData(item));
  }
  const cleaned = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = cleanFirestoreData(value);
    }
  }
  return cleaned;
};

/**
 * Diff per-field untuk dokumen utama (programs, exerciseLibrary, settings.*, userAchievements).
 *
 * Dokumen utama dulu ditulis UTUH setiap kali menyimpan: seluruh isi `settings` versi device
 * ini dikirim, termasuk field yang device ini tidak pernah sentuh. Kalau nilainya basi, dia
 * menimpa perubahan device lain — mis. gym yang baru dibuat di HP hilang karena PWA menyimpan
 * preferensi lain sambil membawa daftar gym versi lamanya.
 *
 * Dengan diff ini, yang terkirim hanya field yang benar-benar berubah di device ini.
 *
 * @param {object} local - map nama field -> nilai sekarang
 * @param {object|null} baseline - map nama field -> stableStringify terakhir yang tersimpan
 * @returns {{ changed: object, nextBaseline: object, changedKeys: string[] }}
 */
export const diffFields = (local, baseline) => {
  const base = baseline || {};
  const changed = {};
  const changedKeys = [];
  const nextBaseline = { ...base };

  Object.keys(local || {}).forEach(k => {
    if (local[k] === undefined) return; // Firestore menolak undefined — jangan pernah kirim
    const cleanedVal = cleanFirestoreData(local[k]);
    const json = stableStringify(cleanedVal);
    if (base[k] === json) return;
    changed[k] = cleanedVal;
    changedKeys.push(k);
    nextBaseline[k] = json;
  });

  return { changed, nextBaseline, changedKeys };
};

// Berapa tanggal yang boleh dihapus otomatis dalam SATU snapshot. Di atas ini, penghapusannya
// ditahan dan dilaporkan ke user — lihat alasannya di reconcileHistory.
// Ini knob kalibrasi: 3 muat untuk "hapus beberapa sesi sekaligus" tapi jauh di bawah bentuk
// kehilangan massal, yang selalu puluhan sampai ratusan tanggal.
export const MAX_AUTO_DELETE = 3;

export const INTRADAY_BIO_LOG_KEYS = [
  'sleepLog',
  'heartRateLog',
  'bloodPressureLog',
  'oxygenSaturationLog',
  'weightLog',
];

const EXERCISE_SNAPSHOT_KEEP_KEYS = [
  'id', 'originalId', 'exerciseId', 'name', 'target', 'equipment',
  'type', 'sets', 'reps', 'duration', 'defaultWeight', 'rest',
  'rpe', 'supersetId', 'isCustom', 'isTreadmillMode', 'category',
];

const LOMEAL_OWNED_BIO_KEYS = new Set(['nutritionCalories', 'waterIntake', 'caffeineLogs']);

const getCutoffDateStr = (maxLogAgeDays = 14, referenceDate = new Date()) => {
  const d = new Date(referenceDate);
  d.setDate(d.getDate() - maxLogAgeDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const utf8ByteLength = (str) => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  return unescape(encodeURIComponent(str)).length;
};

/**
 * Estimasi ukuran byte dokumen di Firestore (mengikuti rumus resmi Firestore:
 * panjang nama field + 1 byte + ukuran nilai). Akurat dalam kisaran ~2-3% untuk
 * deteksi dini sebelum menyentuh batas keras 1.048.576 byte (1 MiB).
 */
export const estimateFirestoreBytes = (val) => {
  if (val === null || val === undefined) return 1;
  if (typeof val === 'boolean') return 1;
  if (typeof val === 'number') return 8;
  if (typeof val === 'string') return utf8ByteLength(val) + 1;
  if (val._methodName || (val.constructor && val.constructor.name === 'FieldValue')) return 0;
  if (Array.isArray(val)) {
    let s = 0;
    for (let i = 0; i < val.length; i++) s += estimateFirestoreBytes(val[i]);
    return s;
  }
  if (typeof val === 'object') {
    let s = 0;
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined) continue;
      s += utf8ByteLength(k) + 1 + estimateFirestoreBytes(v);
    }
    return s;
  }
  return 8;
};

/**
 * Merampingkan objek latihan yang disimpan di snapshot histori (`overriddenExercises` / `exercises`).
 * Membuang teks instruksi statis (`instructions*`), metadata indeks pencarian (`_*`, `score`),
 * statistik sementara (`rm10`, `rm10Best`, `lastWeight`), serta URL media katalog yang sudah
 * di-resolve otomatis dari `defaultMasterExercises` + ExerciseDB cache.
 * Latihan custom buatan user tetap mempertahankan `ytVideo`.
 */
export const compactExerciseSnapshot = (ex) => {
  if (!ex || typeof ex !== 'object') return ex;
  const slim = {};
  for (let i = 0; i < EXERCISE_SNAPSHOT_KEEP_KEYS.length; i++) {
    const k = EXERCISE_SNAPSHOT_KEEP_KEYS[i];
    if (ex[k] !== undefined && ex[k] !== null) {
      slim[k] = ex[k];
    }
  }
  if (!slim.exerciseId && typeof ex.gifUrl === 'string') {
    const m = ex.gifUrl.match(/\/exercises\/([^/]+)\/[01]\.jpg/);
    if (m) slim.exerciseId = m[1];
  }
  if (slim.isCustom && ex.ytVideo) {
    slim.ytVideo = ex.ytVideo;
  }
  return slim;
};

/**
 * Merampingkan array latihan (`overriddenExercises` / `exercises`) di dalam satu objek workout.
 * Mengembalikan referensi asli jika sudah ramping agar cache WeakMap tetap hemat.
 */
export const compactWorkout = (w) => {
  if (!w || typeof w !== 'object') return w;
  let changed = false;
  let nextOverridden = w.overriddenExercises;
  if (Array.isArray(w.overriddenExercises)) {
    const slimmed = w.overriddenExercises.map(compactExerciseSnapshot);
    if (stableStringify(slimmed) !== stableStringify(w.overriddenExercises)) {
      nextOverridden = slimmed;
      changed = true;
    }
  }
  let nextExercises = w.exercises;
  if (Array.isArray(w.exercises)) {
    const slimmed = w.exercises.map(compactExerciseSnapshot);
    if (stableStringify(slimmed) !== stableStringify(w.exercises)) {
      nextExercises = slimmed;
      changed = true;
    }
  }
  if (!changed) return w;
  return {
    ...w,
    ...(Array.isArray(w.overriddenExercises) ? { overriddenExercises: nextOverridden } : {}),
    ...(Array.isArray(w.exercises) ? { exercises: nextExercises } : {}),
  };
};

/**
 * Memadatkan data bioData harian (untuk state lokal / memori):
 * 1. Membuang rekursi atau objek bersarang di _manualFlags (hanya nilai skalar/boolean yang valid).
 * 2. Membuang properti bernilai null atau undefined.
 * 3. Membuang log intraday (sleepLog, heartRateLog, bloodPressureLog, oxygenSaturationLog, weightLog)
 *    untuk tanggal yang lebih tua dari batas usia (default 14 hari).
 * 4. Memastikan ringkasan harian (steps, sleep, heartRate, weight, dll.) 100% utuh.
 */
export const compactDayBioData = (bioData, dateStr, options = {}) => {
  if (!bioData || typeof bioData !== 'object') return bioData;
  const { maxLogAgeDays = 14, referenceDate = new Date() } = options;
  const cutoff = getCutoffDateStr(maxLogAgeDays, referenceDate);

  const clean = {};

  // 1. Ekstrak dan bersihkan manualFlags dari rekursi dan tipe non-skalar
  let manualFlags = null;
  if (bioData._manualFlags && typeof bioData._manualFlags === 'object') {
    const extractScalarFlags = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj)) {
        if (k === '_manualFlags' && typeof v === 'object' && v !== null) {
          extractScalarFlags(v);
        } else if (v !== null && v !== undefined && typeof v !== 'object') {
          if (!manualFlags) manualFlags = {};
          manualFlags[k] = v;
        }
      }
    };
    extractScalarFlags(bioData._manualFlags);
  }

  // 2. Salin field yang valid, buang null/undefined
  const isOlder = dateStr && dateStr < cutoff;
  for (const [k, v] of Object.entries(bioData)) {
    if (k === '_manualFlags') continue;
    if (v === null || v === undefined) continue;

    // Prune intraday minute logs untuk tanggal lama
    if (isOlder && INTRADAY_BIO_LOG_KEYS.includes(k)) {
      continue;
    }

    clean[k] = v;
  }

  if (manualFlags && Object.keys(manualFlags).length > 0) {
    clean._manualFlags = manualFlags;
  }

  return clean;
};

/**
 * Membangun payload kabel `bioData` untuk ditulis ke Firestore via `setDoc(..., { merge: true })`.
 *
 * KRITIS: `setDoc(..., { merge: true })` melakukan deep-merge pada map bersarang — sekadar
 * menghilangkan `sleepLog`/`heartRateLog` dari objek JS TIDAK menghapusnya dari Firestore!
 * Untuk tanggal yang lebih tua dari `maxLogAgeDays`, sentinel `deleteField()` WAJIB dikirim
 * secara eksplisit agar array intraday benar-benar terhapus di server.
 */
export const buildBioDataWirePayload = (bioData, dateStr, deleteSentinel = null, options = {}) => {
  if (!bioData || typeof bioData !== 'object') return bioData;
  const { maxLogAgeDays = 14, referenceDate = new Date() } = options;
  const cutoff = getCutoffDateStr(maxLogAgeDays, referenceDate);
  const wire = compactDayBioData(bioData, dateStr, { maxLogAgeDays, referenceDate });

  if (deleteSentinel) {
    // Hapus eksplisit di Firestore untuk field yang memang bernilai null (dihapus/dikosongkan user)
    for (const [k, v] of Object.entries(bioData)) {
      if (k === '_manualFlags') continue;
      if (v === null) wire[k] = deleteSentinel;
    }
    if (bioData._manualFlags === null) {
      wire._manualFlags = deleteSentinel;
    } else if (bioData._manualFlags && typeof bioData._manualFlags === 'object') {
      const deletedFlagKeys = Object.entries(bioData._manualFlags)
        .filter(([, fv]) => fv === null)
        .map(([fk]) => fk);
      if (deletedFlagKeys.length > 0) {
        if (!wire._manualFlags || Object.keys(wire._manualFlags).length === 0) {
          wire._manualFlags = deleteSentinel;
        } else {
          deletedFlagKeys.forEach((fk) => {
            wire._manualFlags[fk] = deleteSentinel;
          });
        }
      }
    }
    if (dateStr && dateStr < cutoff) {
      for (let i = 0; i < INTRADAY_BIO_LOG_KEYS.length; i++) {
        wire[INTRADAY_BIO_LOG_KEYS[i]] = deleteSentinel;
      }
    }
  }
  return wire;
};

/**
 * Memadatkan seluruh riwayat satu tahun di state lokal jika mendekati batas ukuran Firestore (1 MiB).
 * Memangkas log intraday menit (heartRateLog, sleepLog, dll) untuk tanggal-tanggal lampau
 * sekaligus merampingkan snapshot latihan (`overriddenExercises` / `exercises`),
 * namun menjaga 100% data agregat harian (steps, sleep, heartRate, workouts, log set).
 */
export const compactYearHistory = (history, year, options = {}) => {
  const { maxLogAgeDays = 14, referenceDate = new Date() } = options;
  const datesOfYear = Object.keys(history || {}).filter(d => d.startsWith(String(year)));
  const changedDates = [];
  const nextHistory = { ...(history || {}) };

  datesOfYear.forEach(d => {
    const day = history[d];
    if (!day || typeof day !== 'object') return;

    let dayChanged = false;
    let nextBio = day.bioData;
    if (day.bioData && typeof day.bioData === 'object') {
      const compactedBio = compactDayBioData(day.bioData, d, { maxLogAgeDays, referenceDate });
      if (stableStringify(day.bioData) !== stableStringify(compactedBio)) {
        nextBio = compactedBio;
        dayChanged = true;
      }
    }

    let nextWorkouts = day.workouts;
    if (Array.isArray(day.workouts)) {
      const compactedWorkouts = day.workouts.map(compactWorkout);
      if (compactedWorkouts.some((w, idx) => w !== day.workouts[idx])) {
        nextWorkouts = compactedWorkouts;
        dayChanged = true;
      }
    }

    if (dayChanged) {
      nextHistory[d] = {
        ...day,
        ...(day.bioData !== undefined ? { bioData: nextBio } : {}),
        ...(day.workouts !== undefined ? { workouts: nextWorkouts } : {}),
      };
      changedDates.push(d);
    }
  });

  const totalBytes = datesOfYear.reduce((n, d) => n + estimateFirestoreBytes(nextHistory[d]), 0);
  return { nextHistory, changedDates, totalBytes };
};

/**
 * Memindai snapshot MENTAH dari Firestore (`docSnap.data()`) SEBELUM `reconcileHistory`
 * merampingkannya di memori, lalu menyusun patch bedah (`setDoc(..., { merge: true })`)
 * untuk benar-benar menghapus bloat di server:
 * 1. Menghapus intraday bio logs (> maxLogAgeDays) lewat `deleteField()` tanpa menyentuh
 *    ringkasan harian maupun field milik Lomeal (`nutritionCalories`, `waterIntake`, `caffeineLogs`).
 * 2. Merampingkan `overriddenExercises` & `exercises` pada workout yang masih menyimpan
 *    `instructions*`, field indeks pencarian `_*`, atau URL media katalog berulang.
 * 3. Meratakan `_manualFlags` rekursif dan menghapus key bernilai `null` milik Logym.
 */
export const buildServerCompactionPatch = (rawServerData, deleteSentinel, options = {}) => {
  const { maxLogAgeDays = 14, referenceDate = new Date() } = options;
  const cutoff = getCutoffDateStr(maxLogAgeDays, referenceDate);
  const patch = {};
  const staleBioDates = [];
  const bloatedWorkoutDates = [];
  let rawBytes = 0;

  if (!rawServerData || typeof rawServerData !== 'object') {
    return { patch, affectedDates: [], staleBioDates, bloatedWorkoutDates, rawBytes: 0 };
  }

  Object.keys(rawServerData).forEach((dateStr) => {
    const rawDay = rawServerData[dateStr];
    if (!rawDay || typeof rawDay !== 'object') return;
    rawBytes += utf8ByteLength(dateStr) + 1 + estimateFirestoreBytes(rawDay);

    const dayPatch = {};
    let hasBioPatch = false;
    let hasWorkoutPatch = false;

    // 1. Cek bloat di bioData
    const rawBio = rawDay.bioData;
    if (rawBio && typeof rawBio === 'object') {
      const bioPatch = {};
      const isOlder = dateStr < cutoff;

      if (isOlder) {
        for (let i = 0; i < INTRADAY_BIO_LOG_KEYS.length; i++) {
          const logKey = INTRADAY_BIO_LOG_KEYS[i];
          if (rawBio[logKey] !== undefined) {
            bioPatch[logKey] = deleteSentinel;
            hasBioPatch = true;
          }
        }
      }

      // Bersihkan nilai null (kecuali field milik Lomeal)
      for (const [bk, bv] of Object.entries(rawBio)) {
        if (bv === null && !LOMEAL_OWNED_BIO_KEYS.has(bk)) {
          bioPatch[bk] = deleteSentinel;
          hasBioPatch = true;
        }
      }

      // Ratakan _manualFlags jika rusak/bersarang
      if (rawBio._manualFlags && typeof rawBio._manualFlags === 'object') {
        const compacted = compactDayBioData({ _manualFlags: rawBio._manualFlags }, dateStr, { maxLogAgeDays, referenceDate });
        const cleanFlags = compacted._manualFlags || null;
        if (stableStringify(rawBio._manualFlags) !== stableStringify(cleanFlags)) {
          bioPatch._manualFlags = cleanFlags || deleteSentinel;
          hasBioPatch = true;
        }
      }

      if (hasBioPatch) {
        dayPatch.bioData = bioPatch;
        staleBioDates.push(dateStr);
      }
    }

    // 2. Cek bloat di workouts (mendukung bentuk Map baru maupun Array lama)
    const rawWorkouts = rawDay.workouts;
    if (Array.isArray(rawWorkouts)) {
      const compacted = rawWorkouts.map(compactWorkout);
      if (compacted.some((w, idx) => w !== rawWorkouts[idx])) {
        dayPatch.workouts = compacted;
        hasWorkoutPatch = true;
        bloatedWorkoutDates.push(dateStr);
      }
    } else if (rawWorkouts && typeof rawWorkouts === 'object') {
      const workoutsPatch = {};
      for (const [wKey, w] of Object.entries(rawWorkouts)) {
        if (!w || typeof w !== 'object') continue;
        const wPatch = {};
        if (Array.isArray(w.overriddenExercises)) {
          const slim = w.overriddenExercises.map(compactExerciseSnapshot);
          if (stableStringify(slim) !== stableStringify(w.overriddenExercises)) {
            wPatch.overriddenExercises = slim;
          }
        }
        if (Array.isArray(w.exercises)) {
          const slim = w.exercises.map(compactExerciseSnapshot);
          if (stableStringify(slim) !== stableStringify(w.exercises)) {
            wPatch.exercises = slim;
          }
        }
        if (Object.keys(wPatch).length > 0) {
          workoutsPatch[wKey] = wPatch;
          hasWorkoutPatch = true;
        }
      }
      if (hasWorkoutPatch) {
        dayPatch.workouts = workoutsPatch;
        bloatedWorkoutDates.push(dateStr);
      }
    }

    if (hasBioPatch || hasWorkoutPatch) {
      patch[dateStr] = dayPatch;
    }
  });

  return {
    patch,
    affectedDates: Object.keys(patch),
    staleBioDates,
    bloatedWorkoutDates,
    rawBytes,
  };
};

/**
 * Membangun patch pemadatan darurat untuk satu tahun penuh dari state lokal `history`
 * ketika `setDoc` ditolak Firestore karena batas 1 MiB.
 * Menggabungkan penghapusan intraday bio log (`deleteField()`) dan perampingan snapshot
 * latihan secara aman (hanya menyentuh array latihan & log intraday, tidak menimpa log set/Lomeal).
 */
export const buildEmergencyYearCompactPatch = (history, year, deleteSentinel, options = {}) => {
  const { maxLogAgeDays = 7, referenceDate = new Date() } = options;
  const cutoff = getCutoffDateStr(maxLogAgeDays, referenceDate);
  const patch = {};

  Object.keys(history || {}).forEach((dateStr) => {
    if (!dateStr.startsWith(String(year))) return;
    const day = history[dateStr];
    if (!day || typeof day !== 'object' || day._delete) return;

    const dayPatch = {};
    if (dateStr < cutoff && day.bioData && typeof day.bioData === 'object') {
      const bioDeletes = {};
      for (let i = 0; i < INTRADAY_BIO_LOG_KEYS.length; i++) {
        bioDeletes[INTRADAY_BIO_LOG_KEYS[i]] = deleteSentinel;
      }
      dayPatch.bioData = bioDeletes;
    }

    if (Array.isArray(day.workouts) && day.workouts.length > 0) {
      const wMapPatch = {};
      day.workouts.forEach((w) => {
        if (!w || w.id === undefined || w.id === null) return;
        const wPatch = {};
        if (Array.isArray(w.overriddenExercises)) {
          wPatch.overriddenExercises = w.overriddenExercises.map(compactExerciseSnapshot);
        }
        if (Array.isArray(w.exercises)) {
          wPatch.exercises = w.exercises.map(compactExerciseSnapshot);
        }
        if (Object.keys(wPatch).length > 0) {
          wMapPatch[String(w.id)] = wPatch;
        }
      });
      if (Object.keys(wMapPatch).length > 0) {
        dayPatch.workouts = wMapPatch;
      }
    }

    if (Object.keys(dayPatch).length > 0) {
      patch[dateStr] = dayPatch;
    }
  });

  return patch;
};

/**
 * Deteksi apakah error Firestore berasal dari batas ukuran dokumen (1 MiB).
 */
export const isDocSizeLimitError = (err) => {
  const msg = typeof err === 'string' ? err : (err?.message || String(err || ''));
  return /exceeds the maximum allowed size|maximum.*1,?048,?576|document.*too large/i.test(msg);
};

/**
 * Menerjemahkan error teknis sinkronisasi/Firestore menjadi toast ringkas dan manusiawi
 * tanpa membocorkan path dokumen internal, ukuran byte mentah, atau pesan SDK berbahasa Inggris.
 */
export const formatCloudErrorToast = (rawError) => {
  if (!rawError) return null;
  const raw = typeof rawError === 'string' ? rawError : (rawError?.message || String(rawError));
  const lower = raw.toLowerCase();

  if (isDocSizeLimitError(raw) || lower.includes('hampir penuh') || lower.includes('mendekati batas')) {
    return {
      title: 'Sinkronisasi tertunda',
      message: 'Arsip tahun ini lagi dirapikan otomatis, coba simpan sebentar lagi.',
      tone: 'warning',
      autoDismissMs: 3000,
    };
  }
  if (lower.includes('penghapusan') && lower.includes('ditahan')) {
    return {
      title: 'Sinkronisasi ditahan sementara',
      message: 'Perubahan besar dari server ditahan agar data di HP tetap aman.',
      tone: 'error',
      autoDismissMs: 0,
    };
  }
  if (lower.includes('hilang di server') || lower.includes('diunggah ulang')) {
    return {
      title: 'Memulihkan data cloud',
      message: 'Datamu lagi diunggah ulang dari HP.',
      tone: 'info',
      autoDismissMs: 3000,
    };
  }
  if (lower.includes('penyimpanan lokal penuh') || lower.includes('quotaexceeded')) {
    return {
      title: 'Memori HP hampir penuh',
      message: 'Kosongkan sedikit ruang penyimpanan agar sinkronisasi lancar.',
      tone: 'warning',
      autoDismissMs: 3000,
    };
  }
  if (
    lower.includes('permission-denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('unauthenticated')
  ) {
    return {
      title: 'Sesi login perlu diperbarui',
      message: 'Coba tutup lalu buka ulang aplikasi.',
      tone: 'error',
      autoDismissMs: 3000,
    };
  }
  if (
    lower.includes('koneksi') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch') ||
    lower.includes('deadline-exceeded')
  ) {
    return {
      title: 'Koneksi sedang terganggu',
      message: 'Data aman di HP dan tersinkron otomatis saat online.',
      tone: 'warning',
      autoDismissMs: 3000,
    };
  }
  return {
    title: 'Belum tersimpan ke cloud',
    message: 'Data tetap aman di HP dan akan dikirim ulang otomatis.',
    tone: 'error',
    autoDismissMs: 3000,
  };
};

/**
 * Gabungkan snapshot server ke state lokal, per tanggal.
 *
 * Aturannya berbasis ISI, bukan waktu:
 * - Tanggal yang versi lokalnya masih sama dengan baseline = tidak ada perubahan lokal yang
 *   belum terkirim → ambil versi server, dan geser baselinenya ke versi server itu.
 * - Tanggal yang versi lokalnya BEDA dari baseline = ada perubahan lokal yang belum sampai
 *   server → pertahankan versi lokal, dan baselinenya sengaja TIDAK digeser supaya auto-save
 *   masih melihatnya sebagai perlu dikirim.
 *
 * Versi lama memutuskan berdasarkan stempel waktu "baru saja menulis" lalu membuang seluruh
 * snapshot — tapi tetap menggeser baseline ke versi server. Auto-save berikutnya lalu
 * menyimpulkan data lokal yang basi itu "berubah" dan mengirimnya menimpa data server yang
 * lebih baru. Itu jalur hilangnya sesi latihan antar device.
 *
 * @param {object} prev - state history lokal sekarang
 * @param {object} serverData - isi dokumen history dari Firestore
 * @param {object|null} baseline - map tanggal -> serializeDay terakhir yang diketahui tersimpan
 * @param {string|null} snapshotYear - (Opsional) tahun dari dokumen snapshot ini (misal "2026").
 * @returns {{ next: object, baseline: object, kept: string[], taken: string[] }}
 */
export const reconcileHistory = (prev, serverData, baseline, snapshotYear) => {
  const next = { ...(prev || {}) };
  const nextBaseline = { ...(baseline || {}) };
  const kept = [];
  const taken = [];

  // 1. Ambil semua perubahan/penambahan dari server
  Object.keys(serverData || {}).forEach(d => {
    const localExists = prev && prev[d] !== undefined;
    // Tanggal yang belum pernah ada di device ini selalu aman diambil.
    const hasUnsavedLocal = localExists && dayFingerprint(prev[d]) !== nextBaseline[d];
    if (hasUnsavedLocal) {
      // Meskipun non-workout lokal (mis. bioData.targetCalories) punya perubahan belum terkirim,
      // jika daftar ID workout lokal belum diubah terhadap baseline (tidak ada tambah/hapus sesi),
      // tetap gabungkan workout baru atau status 'completed' dari perangkat lain agar tidak tertahan.
      if (prev[d] && typeof prev[d] === 'object' && !prev[d]._delete && serverData[d]?.workouts !== undefined) {
        const rawSrvWorkouts = workoutsToArray(serverData[d].workouts);
        if (Array.isArray(rawSrvWorkouts)) {
          const serverWorkouts = rawSrvWorkouts.map(compactWorkout);
          const localWorkouts = Array.isArray(prev[d].workouts) ? prev[d].workouts : [];
          const baselineIds = workoutIdsFromBaseline(nextBaseline[d]);
          const localIds = localWorkouts
            .map(w => String(w?.id))
            .filter(id => id !== 'undefined' && id !== 'null');
          const sameWorkoutIdsAsBaseline =
            localIds.length === baselineIds.length &&
            localIds.every((id, idx) => id === baselineIds[idx]);

          if (sameWorkoutIdsAsBaseline) {
            const serverById = new Map();
            serverWorkouts.forEach(sw => {
              if (sw && sw.id !== undefined && sw.id !== null) serverById.set(String(sw.id), sw);
            });
            const localIdSet = new Set(localIds);
            const merged = localWorkouts.map(lw => {
              if (!lw || lw.id === undefined || lw.id === null) return lw;
              const sw = serverById.get(String(lw.id));
              if (sw && sw.status === 'completed' && lw.status !== 'completed') return sw;
              return lw;
            });
            serverWorkouts.forEach(sw => {
              if (!sw || sw.id === undefined || sw.id === null) return;
              if (!localIdSet.has(String(sw.id))) {
                localIdSet.add(String(sw.id));
                merged.push(sw);
              }
            });
            if (stableStringify(merged) !== stableStringify(localWorkouts)) {
              next[d] = { ...(next[d] || prev[d]), workouts: merged };
            }
          }
        }
      }

      // Gabungkan field Health Connect non-manual dari server jika lokal belum memilikinya
      // atau nilai steps server lebih tinggi (mencegah PWA menimpa data steps APK yang lebih baru).
      if (prev[d] && typeof prev[d] === 'object' && !prev[d]._delete && serverData[d] && typeof serverData[d] === 'object') {
        const curDay = next[d] || prev[d];
        if (serverData[d].bioData && typeof serverData[d].bioData === 'object') {
          const srvBio = compactDayBioData(serverData[d].bioData, d);
          const localBio = curDay.bioData || {};
          const manualFlags = localBio._manualFlags || {};
          const HC_MERGEABLE_KEYS = [
            'steps', 'stepMinutes', 'distance',
            'sleep', 'sleepAwake', 'sleepRem', 'sleepLight', 'sleepDeep', 'sleepLog',
            'heartRate', 'minHeartRate', 'maxHeartRate', 'restingHeartRate', 'heartRateLog',
            'hrv', 'oxygenSaturation', 'oxygenSaturationLog', 'bloodPressure', 'bloodPressureLog',
            'hcCalories', 'hcCaloriesType',
          ];
          const bioPatch = {};
          let hasBioPatch = false;
          for (let i = 0; i < HC_MERGEABLE_KEYS.length; i++) {
            const k = HC_MERGEABLE_KEYS[i];
            if (srvBio[k] === undefined || srvBio[k] === null) continue;
            if (manualFlags[k] !== undefined) continue;
            const localVal = localBio[k];
            const shouldTake =
              localVal === undefined ||
              localVal === null ||
              (k === 'steps' && Number(srvBio.steps) > Number(localVal || 0));
            if (shouldTake && stableStringify(localVal) !== stableStringify(srvBio[k])) {
              bioPatch[k] = srvBio[k];
              hasBioPatch = true;
            }
          }
          if (hasBioPatch) {
            next[d] = { ...curDay, bioData: { ...localBio, ...bioPatch } };
          }
        }
        const curDayAfterBio = next[d] || prev[d];
        if (serverData[d].deletedProjected && typeof serverData[d].deletedProjected === 'object') {
          const mergedDeleted = { ...(serverData[d].deletedProjected || {}), ...(curDayAfterBio.deletedProjected || {}) };
          if (stableStringify(mergedDeleted) !== stableStringify(curDayAfterBio.deletedProjected || {})) {
            next[d] = { ...curDayAfterBio, deletedProjected: mergedDeleted };
          }
        }
      }
      kept.push(d);
      return;
    }

    const rawWorkoutsArr = serverData[d]?.workouts !== undefined
      ? workoutsToArray(serverData[d].workouts)
      : undefined;
    const serverDay = serverData[d] && typeof serverData[d] === 'object'
      ? {
          ...serverData[d],
          ...(rawWorkoutsArr !== undefined
            ? { workouts: Array.isArray(rawWorkoutsArr) ? rawWorkoutsArr.map(compactWorkout) : rawWorkoutsArr }
            : {}),
          ...(serverData[d].bioData ? { bioData: compactDayBioData(serverData[d].bioData, d) } : {})
        }
      : serverData[d];

    next[d] = {
      ...serverDay,
      // _activeSession itu state sesi berjalan milik device ini, tidak pernah disinkron —
      // jangan sampai ikut tertimpa versi server.
      ...(prev?.[d]?._activeSession ? { _activeSession: prev[d]._activeSession } : {})
    };
    // Baseline selalu dalam bentuk APP (workouts sebagai array), sama seperti yang nanti
    // dibandingkan auto-save. Jangan pernah menyimpan bentuk kabel di sini.
    nextBaseline[d] = dayFingerprint(serverDay);
    taken.push(d);
  });

  // 2. Hapus tanggal yang hilang di server, tapi masih menyangkut di memori lokal.
  // Jika snapshot ini adalah dokumen "2026", maka tanggal apa pun di tahun "2026"
  // yang tidak ada di `serverData` berarti sudah dihapus di server.
  const blockedDeletes = [];
  if (snapshotYear) {
    const calonHapus = Object.keys(next).filter(d =>
      d.startsWith(snapshotYear)
      && (!serverData || serverData[d] === undefined)
      // Tanggal dengan perubahan lokal tertunda tidak pernah jadi calon — dipertahankan di bawah.
      && dayFingerprint(prev?.[d]) === nextBaseline[d]
    );

    // PEMUTUS ARUS. Penghapusan yang WAJAR selalu sedikit: user menghapus satu sesi, satu hari.
    // Kehilangan massal punya bentuk lain — skrip debug yang salah sasaran, migrasi setengah
    // jalan, atau dokumen tahunan yang terpotong. Bentuk itu tidak boleh diikuti diam-diam,
    // karena begitu diikuti, salinan lokal (satu-satunya sisa datanya) ikut tertimpa.
    //
    // Menahan lebih aman daripada menghapus: data yang tertahan padahal memang sengaja dihapus
    // cuma muncul lagi sampai penghapusannya dikirim ulang. Kebalikannya tidak bisa dibatalkan.
    if (calonHapus.length > MAX_AUTO_DELETE) {
      blockedDeletes.push(...calonHapus);
    } else {
      calonHapus.forEach(d => { delete next[d]; delete nextBaseline[d]; });
    }

    // Yang punya perubahan lokal tertunda tetap dipertahankan seperti sebelumnya.
    Object.keys(next).forEach(d => {
      if (d.startsWith(snapshotYear) && (!serverData || serverData[d] === undefined)
          && dayFingerprint(prev?.[d]) !== nextBaseline[d]) {
        kept.push(d);
      }
    });
  }

  return { next, baseline: nextBaseline, kept, taken, blockedDeletes };
};

/**
 * Gabungkan isi sebuah backup ke history yang ada — MENAMBAH, tidak pernah menimpa.
 *
 * Versi lama restoreFromBackup berhenti di `if (next[d] !== undefined) return`: tanggal yang
 * sudah ada dilewati utuh. Itu membuat backup tidak berguna persis di kasus yang paling
 * membutuhkannya — tanggal yang ADA tapi sesinya hilang, misalnya karena versi server yang
 * `workouts`-nya kosong menimpa versi lokal. Yang muncul cuma "tidak ada yang perlu dipulihkan",
 * padahal sesinya ada di dalam backup.
 *
 * Sekarang penggabungannya per SESI: sesi di backup yang id-nya belum ada di tanggal itu
 * ditambahkan; sesi yang sudah ada tidak pernah disentuh, dan tidak ada yang dihapus. Aturan
 * "menambah saja" ini yang membuat tombol Pulihkan aman ditekan berkali-kali.
 *
 * @returns {{ next: object, tanggalBaru: number, sesiDitambal: number }}
 */
export const mergeBackupIntoHistory = (history, backupData) => {
  const next = { ...(history || {}) };
  let tanggalBaru = 0;
  let sesiDitambal = 0;

  Object.keys(backupData || {}).forEach((d) => {
    const { _activeSession, _delete, ...bersih } = backupData[d] || {};
    if (_delete) return;

    if (next[d] === undefined) {
      next[d] = bersih;
      tanggalBaru++;
      return;
    }

    const sekarang = Array.isArray(next[d].workouts) ? next[d].workouts : [];
    const idSekarang = new Set(sekarang.map((w) => String(w?.id)));
    const tambahan = (Array.isArray(bersih.workouts) ? bersih.workouts : [])
      .filter((w) => w?.id !== undefined && w?.id !== null && !idSekarang.has(String(w.id)));

    let ditambalDiSesiLama = 0;
    const updatedWorkouts = sekarang.map(wCur => {
      const wBackup = (Array.isArray(bersih.workouts) ? bersih.workouts : []).find(w => String(w?.id) === String(wCur?.id));
      if (!wBackup) return wCur;

      const curKeys = new Set(Object.keys(wCur.log || {}));
      const backupKeys = Object.keys(wBackup.log || {});
      const hasMissingLogKeys = backupKeys.some(k => !curKeys.has(k));

      const curExIds = new Set((wCur.exercises || wCur.overriddenExercises || []).map(e => String(e.id)));
      const backupExs = wBackup.exercises || wBackup.overriddenExercises || [];
      const missingExs = backupExs.filter(e => !curExIds.has(String(e.id)));

      if (hasMissingLogKeys || missingExs.length > 0) {
        ditambalDiSesiLama++;
        const mergedLog = { ...(wBackup.log || {}), ...(wCur.log || {}) };
        const mergedExercises = [...(wCur.exercises || wCur.overriddenExercises || []), ...missingExs];
        return {
          ...wCur,
          log: mergedLog,
          ...(wCur.exercises ? { exercises: mergedExercises } : {}),
          ...(wCur.overriddenExercises ? { overriddenExercises: mergedExercises } : {})
        };
      }
      return wCur;
    });

    if (tambahan.length > 0 || ditambalDiSesiLama > 0) {
      next[d] = { ...next[d], workouts: [...updatedWorkouts, ...tambahan] };
      sesiDitambal += (tambahan.length + ditambalDiSesiLama);
    }
  });

  return { next, tanggalBaru, sesiDitambal };
};

/**
 * Apakah SEMUA set sesi ini sudah tercentang — "selesai dikerjakan", terlepas dari sudah
 * tersimpan atau belum. Inilah aturan di balik badge "Belum disimpan" di kalender.
 *
 * Diangkat dari checkIsCompletedStrict di CalendarTab supaya cuma ada SATU aturan. Sebelumnya
 * aturan itu terkunci di dalam closure komponen, jadi jalur simpan tidak punya cara memakainya
 * dan terpaksa akan menebak ulang — dua definisi "selesai" yang bisa berbeda jawaban adalah
 * persis cara sesi menggantung tanpa ada yang sadar.
 *
 * @param {object} workout sesi yang diperiksa
 * @param {Array} exercises daftar latihan milik sesi itu (pemanggil yang meresolve)
 * @param {object} exerciseLogs log satu HARI
 * @param {object} skippedExercises latihan yang dilewati, satu HARI
 */
export const isSessionFullyLogged = (workout, exercises, exerciseLogs, skippedExercises) => {
  if (!workout || !Array.isArray(exercises) || exercises.length === 0) return false;
  const aktif = exercises.filter((ex) => {
    if (!ex) return false;
    const baseId = ex.originalId || ex.id;
    return !skippedExercises?.[`${baseId}-${workout.id}`] &&
           !skippedExercises?.[`${ex.id}-${workout.id}`] &&
           !skippedExercises?.[ex.id] &&
           !skippedExercises?.[baseId];
  });
  if (aktif.length === 0) return false;
  return aktif.every((ex) => {
    const baseId = ex.originalId || ex.id;
    const logs = exerciseLogs?.[`${baseId}-${workout.id}`] ||
                 exerciseLogs?.[`${ex.id}-${workout.id}`] ||
                 exerciseLogs?.[ex.id] ||
                 exerciseLogs?.[baseId] || [];
    const arr = Array.isArray(logs) ? logs : Object.values(logs || {});
    return arr.length > 0 && arr.every((s) => s?.done && !s?.skipped);
  });
};

/**
 * Sesi lain di hari yang sama yang setnya sudah tercentang penuh tapi BELUM tersimpan.
 *
 * Kenapa ini ada: sesi yang belum tersimpan hidup di `exerciseLogs`/`_activeSession`, dan
 * `_activeSession` sengaja dibuang sebelum ditulis ke cloud. Artinya sesi "Belum disimpan" itu
 * ada di SATU perangkat saja — bentuk yang sama persis dengan kehilangan data. Menyimpan sesi
 * kedua sementara sesi pertama dibiarkan menggantung berarti membiarkan data itu tetap rapuh.
 *
 * Yang setnya BELUM penuh sengaja tidak ikut: user mungkin masih mengerjakannya, dan menutup
 * sesi yang masih berjalan tidak bisa dibatalkan.
 *
 * @param {Array} workouts sesi-sesi hari itu
 * @param {Function} exercisesOf (workout) => daftar latihannya
 * @param {object} exerciseLogs log satu HARI (yang TERSISA setelah sesi target diambil)
 * @param {object} skippedExercises latihan dilewati, satu HARI
 * @param {Set|Array} idDikecualikan id sesi yang sedang/sudah disimpan di putaran ini
 * @returns {string[]} id sesi yang layak ikut disimpan
 */
export const sessionsPendingSave = (workouts, exercisesOf, exerciseLogs, skippedExercises, idDikecualikan = []) => {
  const kecuali = new Set([...(idDikecualikan || [])].map(String));
  return (workouts || [])
    .filter((w) => w && w.status !== 'completed' && !kecuali.has(String(w.id)))
    .filter((w) => isSessionFullyLogged(w, exercisesOf(w) || [], exerciseLogs, skippedExercises))
    .map((w) => String(w.id));
};

export const sessionContentFingerprint = (payload) => stableStringify({
  exerciseLogs: payload?.exerciseLogs || {},
  skippedExercises: payload?.skippedExercises || {},
  extraExercises: Array.isArray(payload?.extraExercises) ? payload.extraExercises : [],
});

export const isSessionAlreadyCompleted = (payload, dayHistory) => {
  if (!payload || !dayHistory || !Array.isArray(dayHistory.workouts)) return false;
  const completedWorkouts = dayHistory.workouts.filter((w) => w?.status === 'completed');
  if (completedWorkouts.length === 0) return false;

  if (Array.isArray(payload.extraExercises) && payload.extraExercises.length > 0) return false;

  const logEntries = Object.entries(payload.exerciseLogs || {});
  const skipEntries = Object.entries(payload.skippedExercises || {}).filter(([, val]) => Boolean(val));
  if (logEntries.length === 0 && skipEntries.length === 0) return true;

  const completedLogs = {};
  const completedSkipped = {};
  completedWorkouts.forEach((w) => {
    if (w.log && typeof w.log === 'object') Object.assign(completedLogs, w.log);
    if (w.skipped && typeof w.skipped === 'object') Object.assign(completedSkipped, w.skipped);
  });

  const allLogsSaved = logEntries.every(
    ([k, sets]) => completedLogs[k] !== undefined && stableStringify(completedLogs[k]) === stableStringify(sets)
  );
  if (!allLogsSaved) return false;

  return skipEntries.every(([k, val]) => Boolean(completedSkipped[k]) === Boolean(val));
};

export const shouldRestoreRemoteSession = (kandidat, localPayload, localSavedAt, dayHistory, bobotFn) => {
  if (!kandidat?._p || Object.keys(kandidat._p.exerciseLogs || {}).length === 0) return false;
  if (isSessionAlreadyCompleted(kandidat._p, dayHistory)) return false;

  const kandidatFp = sessionContentFingerprint(kandidat._p);
  if (localPayload && kandidatFp === sessionContentFingerprint(localPayload)) return false;
  if (dayHistory?._activeSession && kandidatFp === sessionContentFingerprint(dayHistory._activeSession)) return false;

  const bobotLokal = typeof bobotFn === 'function' ? bobotFn(localPayload) : 0;
  if (kandidat._bobot < bobotLokal) return false;
  if (kandidat._bobot === bobotLokal && localSavedAt && kandidat.savedAt <= localSavedAt) return false;

  return true;
};

const CELEBRATED_10RM_STORAGE_KEY = 'logym_celebrated_10rm_v1';

export const readCelebrated10RM = (exId, dateStr) => {
  if (exId === undefined || exId === null || !dateStr) return 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(CELEBRATED_10RM_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.date !== dateStr || !parsed.map || typeof parsed.map !== 'object') return 0;
    return Number(parsed.map[String(exId)]) || 0;
  } catch {
    return 0;
  }
};

export const writeCelebrated10RM = (exId, val, dateStr) => {
  if (exId === undefined || exId === null || !dateStr) return;
  const numVal = Number(val) || 0;
  if (numVal <= 0) return;
  try {
    if (typeof localStorage === 'undefined') return;
    let current = null;
    try {
      const raw = localStorage.getItem(CELEBRATED_10RM_STORAGE_KEY);
      if (raw) current = JSON.parse(raw);
    } catch { /* diabaikan */ }
    const map = (current && current.date === dateStr && current.map && typeof current.map === 'object')
      ? { ...current.map }
      : {};
    const prevVal = Number(map[String(exId)]) || 0;
    if (numVal <= prevVal) return;
    map[String(exId)] = numVal;
    localStorage.setItem(CELEBRATED_10RM_STORAGE_KEY, JSON.stringify({ date: dateStr, map }));
  } catch { /* diabaikan */ }
};

export function canTakeMainServerField(prev, prevBaselineStr) {
  if (prevBaselineStr === undefined) return true;
  return stableStringify(cleanFirestoreData(prev)) === prevBaselineStr;
}
