// Cek satuan durasi set. Jalankan: node src/utils/workoutCalc.test.mjs
// Set kardio simpan { duration: MENIT, distance: KM }; set 'time' simpan { d: DETIK }.
// Dulu keduanya dibaca sebagai MENIT dan field jaraknya salah nama ('dist'), jadi satu centang
// setelah beberapa detik bisa jadi ~150 kcal.
import assert from 'node:assert/strict';
import {
  calculateSmartWorkoutCalories,
  calculateLiveWorkoutCalories,
  calculateWorkoutCalories,
  guessWorkoutType,
  recomputeStrengthRecords,
  buildHcSessionDetail,
  estimate10RM,
  getEquipmentConfig,
  calculateActualWeight,
  getSetActualWeight,
} from './workoutCalc.js';
import { normalizeEquipmentName } from '../data/constants.js';

const KG = 70;

// 1. Kardio 30 detik (0.5 mnt, 50 m) di sesi 30 detik — dulu ~120 kcal karena jatuh ke ex.duration 15 mnt
const treadmill = { id: '126-1', type: 'time', name: 'Treadmill Running', duration: 15 };
const cardioSet = { done: true, duration: 0.5, distance: 0.05 };
const cardioKcal = calculateSmartWorkoutCalories(KG, {
  id: 'adhoc_1', duration: '00:30', exercises: [treadmill],
}, { '126-1': [cardioSet] });
assert.ok(cardioKcal < 10, `kardio 30 detik harus < 10 kcal, dapat ${cardioKcal}`);

// 2. Plank 45 DETIK — dulu dibaca 45 menit (60x)
const plankKcal = calculateSmartWorkoutCalories(KG, {
  id: 'w1', duration: '01:00', exercises: [{ id: 123, type: 'time', name: 'Plank', duration: 1 }],
}, { 123: [{ done: true, d: 45 }] });
assert.ok(plankKcal < 10, `plank 45 detik harus < 10 kcal, dapat ${plankKcal}`);

// 3. Set tanpa data durasi tidak boleh mengarang kalori dari default library (15-30 mnt)
const emptyKcal = calculateLiveWorkoutCalories(KG, [treadmill], { '126-1': [{ done: true }] }, 30);
assert.ok(emptyKcal < 5, `set kardio kosong harus ~baseline saja, dapat ${emptyKcal}`);

// 4. Live dan riwayat harus sepakat untuk input yang sama (selisih <= 1 kcal: durasi riwayat
//    disimpan sebagai "MM:SS" lalu dibulatkan ke menit oleh parseWorkoutDurationMinutes)
const liveKcal = calculateLiveWorkoutCalories(KG, [treadmill], { '126-1': [cardioSet] }, 30);
assert.ok(Math.abs(liveKcal - cardioKcal) <= 1, `live ${liveKcal} vs riwayat ${cardioKcal}`);

// 5. type 'cardio' (penamaan library) diperlakukan sama dengan 'time'
assert.equal(guessWorkoutType([{ type: 'cardio', name: 'Treadmill Running' }]), 'runningTreadmill');
assert.equal(guessWorkoutType([{ type: 'cardio', name: 'Lari' }, { type: 'weight', name: 'Bench' }]), 'strengthTraining');

// 6. Sesi beban normal tidak ikut berubah: 3x10 @40kg, 60 menit
const liftKcal = calculateSmartWorkoutCalories(KG, {
  id: 'w2', duration: '60:00', exercises: [{ id: 1, type: 'weight', name: 'Bench Press' }],
}, { 1: Array.from({ length: 3 }, () => ({ done: true, r: 10, w: 40 })) });
assert.ok(liftKcal > 150 && liftKcal < 220, `sesi beban 1 jam harus wajar, dapat ${liftKcal}`);

// 6b. Live timer untuk sesi beban dengan kunci gabungan `${ex.id}-${workoutId}`
const benchEx = { id: 1, type: 'weight', name: 'Bench Press' };
const liveCompoundKcal = calculateLiveWorkoutCalories(KG, [benchEx], {
  '1-prog-1': Array.from({ length: 3 }, () => ({ done: true, r: 10, w: 40 }))
}, 3600);
assert.ok(Math.abs(liveCompoundKcal - liftKcal) <= 5, `live dengan compound key ${liveCompoundKcal} harus sinkron dengan riwayat ${liftKcal}`);

// 7. Riwayat lama tanpa logs tetap pakai fallback timer (tidak regresi)
assert.equal(calculateSmartWorkoutCalories(KG, { duration: 60 }, {}), calculateWorkoutCalories(KG, 60));

// 7b. Sesi dengan daftar latihan tapi 0 set selesai (tidak dikerjakan / skip semua) WAJIB 0 kcal
const zeroSetKcal = calculateSmartWorkoutCalories(KG, {
  id: 'w3', duration: '07:00', exercises: [{ id: 1, type: 'weight', name: 'Bench Press' }, { id: 2, type: 'weight', name: 'Squat' }],
}, {
  1: [{ done: false, skipped: true }],
  2: [{ done: false, skipped: false }],
});
assert.equal(zeroSetKcal, 0, `sesi 0 set selesai harus 0 kcal, bukan dapat ${zeroSetKcal}`);

const zeroLiveKcal = calculateLiveWorkoutCalories(KG, [benchEx], {
  '1-prog-1': [{ done: false, r: 10, w: 40 }]
}, 420);
assert.equal(zeroLiveKcal, 0, `live 0 set selesai harus 0 kcal, bukan dapat ${zeroLiveKcal}`);

// --- recomputeStrengthRecords --------------------------------------------
// Rekor 10RM + beban terakhir yang tampil di kartu latihan.

const bench = { id: 1, name: 'Bench Press', type: 'weight' };
const uuidEx = { id: '3fa85f64-5717-4562-b3fc-2c963f66afa6', name: 'Latihan Custom', type: 'weight' };
const lookup = { [bench.id]: bench, [uuidEx.id]: uuidEx };
const hari = (log) => ({ workouts: [{ id: 'w1', status: 'completed', log }] });

// 8. Dasar: 10RM diambil dari sesi TERAKHIR (boleh turun — deload/salah input bisa terkoreksi),
//    rekor sepanjang masa tetap dilaporkan terpisah lewat rm10Best, beban terakhir dari hari TERBARU.
{
  const history = {
    '2026-08-01': hari({ 1: [{ w: 100, r: 5 }] }),  // 1RM ~116,7 -> 10RM ~87,5
    '2026-08-05': hari({ 1: [{ w: 60, r: 10 }] }),
  };
  const r = recomputeStrengthRecords(history, ['1'], lookup)['1'];
  assert.equal(r.rm10, 60, `10RM harus dari sesi terakhir, dapat ${r.rm10}`);
  assert.ok(r.rm10Best > 85 && r.rm10Best < 90, `rekor sepanjang masa di luar dugaan: ${r.rm10Best}`);
  assert.equal(r.lastWeight, 60, 'beban terakhir harus dari hari terbaru, bukan yang terberat');
}

// 9. REGRESI UTAMA: latihan ber-UUID. Cara lama `key.split('-')[0]` memotong UUID di tanda
//    hubung pertama, jadi SETIAP latihan yang pernah ditambahkan/diganti user tidak pernah
//    mendapat rekor — diam-diam, kolom 10RM-nya kosong selamanya.
{
  const k = `${uuidEx.id}-w1`;
  const history = { '2026-08-01': hari({ [k]: [{ w: 50, r: 10 }] }) };
  const out = recomputeStrengthRecords(history, [k], lookup);
  assert.ok(out[uuidEx.id], 'latihan ber-UUID tidak dapat rekor');
  assert.equal(out[uuidEx.id].lastWeight, 50);
}

// 10. Set berbentuk OBJEK ber-key angka (hasil bolak-balik penyimpanan). Versi lama memanggil
//     `.forEach` langsung di atasnya — TypeError, dan seluruh proses simpan latihan gagal.
{
  const history = { '2026-08-01': hari({ 1: { 0: { w: 80, r: 8 }, 1: { w: 90, r: 6 } } }) };
  const r = recomputeStrengthRecords(history, ['1'], lookup)['1'];
  assert.ok(r && r.lastWeight === 90);
}

// 11. Set yang di-skip dan sesi yang belum selesai tidak boleh jadi rekor — kalau ikut, user
//     dapat PR palsu dari latihan yang tidak pernah dikerjakan.
{
  const history = {
    '2026-08-01': hari({ 1: [{ w: 200, r: 10, skipped: true }, { w: 50, r: 10 }] }),
    '2026-08-02': { workouts: [{ id: 'w9', status: 'planned', log: { 1: [{ w: 300, r: 10 }] } }] },
  };
  const r = recomputeStrengthRecords(history, ['1'], lookup)['1'];
  assert.equal(r.lastWeight, 50);
  assert.ok(r.rm10 < 100, `set skipped/planned bocor jadi rekor: ${r.rm10}`);
}

// 12. Hanya latihan yang disebut logKeys yang dihitung — bukan seluruh library tiap simpan.
{
  const history = { '2026-08-01': hari({ 1: [{ w: 50, r: 10 }], [uuidEx.id]: [{ w: 70, r: 10 }] }) };
  assert.deepEqual(Object.keys(recomputeStrengthRecords(history, ['1'], lookup)), ['1']);
}

// 13. Masukan kosong/kotor tidak melempar.
assert.deepEqual(recomputeStrengthRecords(null, null, null), {});
assert.deepEqual(recomputeStrengthRecords({ 'bukan-tanggal': hari({ 1: [{ w: 50, r: 10 }] }) }, ['1'], lookup), {});
assert.deepEqual(recomputeStrengthRecords({ '2026-08-01': hari({ 1: [] }) }, ['1'], lookup), {});

// --- buildHcSessionDetail ------------------------------------------------
// Rincian isi sesi yang ditulis ke Health Connect. Sebelumnya sesi Logym masuk sebagai blok
// kosong: cuma nama, jenis, dan durasi — dibuka di Samsung Health tidak ada isinya.

const T0 = new Date('2026-08-09T08:00:00Z').getTime();
const T1 = T0 + 60 * 60 * 1000; // sesi 1 jam

// 14. Segmen dibuat per latihan, dengan TOTAL repetisi, plus ringkasan teks berisi kg.
{
  const w = {
    id: 'w1',
    exercises: [
      { id: 1, name: 'Bench Press', type: 'weight' },
      { id: 2, name: 'Squat', type: 'weight' },
    ],
  };
  const logs = {
    1: [{ done: true, r: 10, w: 40 }, { done: true, r: 10, w: 45 }, { done: true, r: 8, w: 45 }],
    2: [{ done: true, r: 12, w: 60 }],
  };
  const { segments, notes } = buildHcSessionDetail(w, logs, T0, T1);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].reps, 28, 'reps harus dijumlah dari semua set');
  assert.equal(segments[0].type, 'Bench Press');
  assert.match(notes, /Bench Press — 3x9 @45kg/, `notes: ${notes}`);
  assert.match(notes, /Squat — 1x12 @60kg/, `notes: ${notes}`);
  // Satu baris per latihan, bukan satu paragraf padat dipisah titik-tengah.
  assert.equal(notes.split('\n').length, 2, `notes: ${notes}`);
}

// 15. Segmen TIDAK BOLEH tumpang tindih dan wajib di dalam rentang sesi — Health Connect
//     menolak SELURUH record kalau satu saja melanggar.
{
  const w = { id: 'w1', exercises: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }] };
  const logs = { 1: [{ done: true, r: 5 }], 2: [{ done: true, r: 5 }], 3: [{ done: true, r: 5 }] };
  const { segments } = buildHcSessionDetail(w, logs, T0, T1);
  assert.equal(segments.length, 3);
  segments.forEach((s, i) => {
    assert.ok(new Date(s.startDate).getTime() >= T0, `segmen ${i} mulai sebelum sesi`);
    assert.ok(new Date(s.endDate).getTime() <= T1, `segmen ${i} selesai sesudah sesi`);
    assert.ok(new Date(s.startDate) < new Date(s.endDate), `segmen ${i} panjangnya nol/mundur`);
    if (i > 0) assert.ok(new Date(s.startDate).getTime() >= new Date(segments[i - 1].endDate).getTime(), `segmen ${i} tumpang tindih`);
  });
}

// 16. Latihan yang TIDAK dikerjakan tidak ikut ditulis — kalau ikut, Samsung Health menampilkan
//     latihan yang tidak pernah terjadi.
{
  const w = { id: 'w1', exercises: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] };
  const { segments, notes } = buildHcSessionDetail(w, { 1: [{ done: true, r: 5 }], 2: [{ done: false, r: 5 }] }, T0, T1);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].type, 'A');
  assert.ok(!notes.includes('B'));
}

// 17. Latihan tanpa beban (bodyweight/plank) tetap dapat segmen, notes-nya tanpa "@kg".
{
  const w = { id: 'w1', exercises: [{ id: 1, name: 'Plank', type: 'time' }] };
  const { segments, notes } = buildHcSessionDetail(w, { 1: [{ done: true, d: 60 }] }, T0, T1);
  assert.equal(segments.length, 1);
  assert.ok(!notes.includes('@'), `tidak boleh ada beban palsu: ${notes}`);
}

// 18. Kunci log bentuk sesi program (`${ex.id}-${workout.id}`) tetap kena — sama seperti
//     perhitungan kalori, kalau tidak seluruh sesi program tertulis tanpa rincian.
{
  const w = { id: 'w9', exercises: [{ id: 1, name: 'Bench Press' }] };
  const { segments } = buildHcSessionDetail(w, { '1-w9': [{ done: true, r: 10, w: 40 }] }, T0, T1);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].reps, 10);
}

// 19. Masukan kosong/durasi nol tidak melahirkan segmen invalid.
assert.deepEqual(buildHcSessionDetail(null, null, T0, T1), { segments: [], notes: '' });
assert.deepEqual(buildHcSessionDetail({ exercises: [] }, {}, T0, T1), { segments: [], notes: '' });
assert.deepEqual(buildHcSessionDetail({ exercises: [{ id: 1, name: 'A' }] }, { 1: [{ done: true }] }, T0, T0), { segments: [], notes: '' });

console.log('workoutCalc OK', { cardioKcal, plankKcal, liftKcal });

// ---- buildHcSessionDetail: apa yang benar-benar dikirim ke Health Connect ----
{
  const { buildHcSessionDetail } = await import('./workoutCalc.js');
  const start = new Date('2026-08-13T20:00:00').getTime();
  const end = new Date('2026-08-13T21:00:00').getTime();

  const workout = { id: 'w1', exercises: [
    { id: 101, name: 'Bench Press' },
    { id: 123, name: 'Plank' },
    { id: 999, name: 'Tidak Dikerjakan' },
  ] };
  const logs = {
    101: [ { w: 40, r: 10, done: true }, { w: 40, r: 10, done: true }, { w: 45, r: 8, done: true } ],
    123: [ { d: 45, done: true }, { d: 45, done: true } ],
    999: [ { w: 20, r: 10, done: false } ],
  };
  const { segments, notes } = buildHcSessionDetail(workout, logs, start, end);

  // Satu baris per latihan, bukan satu paragraf padat.
  const baris = notes.split('\n');
  assert.equal(baris.length, 2, `harus 2 baris (latihan tanpa set dilewati), dapat: ${notes}`);
  assert.ok(baris[0].includes('Bench Press') && baris[0].includes('@45kg'), baris[0]);

  // REGRESI: Plank dulu tampil "Plank 3x0" — terbaca seperti nol repetisi alias tidak dikerjakan.
  assert.ok(!/x0\b/.test(notes), `latihan berbasis waktu tidak boleh tampil "x0": ${notes}`);
  assert.ok(baris[1].includes('Plank') && /dtk|mnt/.test(baris[1]), baris[1]);

  // Segmen: hanya latihan yang dikerjakan, tidak tumpang tindih, dan di dalam rentang sesi —
  // syarat keras Health Connect. Kalau dilanggar, record DITOLAK dan plugin diam-diam
  // mengirim ulang tanpa segmen sama sekali.
  assert.equal(segments.length, 2);
  let prevEnd = start;
  for (const s of segments) {
    const a = new Date(s.startDate).getTime();
    const b = new Date(s.endDate).getTime();
    assert.ok(a >= start && b <= end, 'segmen harus di dalam rentang sesi');
    assert.ok(a < b, 'segmen harus punya durasi positif');
    assert.ok(a >= prevEnd, 'segmen tidak boleh tumpang tindih');
    prevEnd = b;
  }
  assert.equal(segments[0].reps, 28, 'total reps Bench Press = 10+10+8');

  console.log('buildHcSessionDetail OK');
}

// ---- sessionSpanSeconds: sesi bersatu-set tidak boleh mewarisi timer global ----
// Gejala 23/08/2026: "extra plank cuma sebentar 1 detik udah 130 kalori". Penjaga lamanya
// `if (stamps.length < 2) return 0`, dan 0 artinya "pakai timer global" — plank satu set
// mewarisi ~45 menit, lalu baseline MET 2.5 mengubahnya jadi ~130 kkal di badan 70 kg.
{
  const { sessionSpanSeconds, setSeconds, calculateSmartWorkoutCalories } = await import('./workoutCalc.js');
  const T = 1787490000000;

  const plank = { id: 'p1', name: 'Plank', type: 'time' };

  // 1. KASUS UTAMA: satu set plank 1 detik -> 1 detik, bukan 0 (yang berarti timer global).
  const satu = sessionSpanSeconds([plank], { p1: [{ done: true, at: T, d: 1 }] });
  assert.equal(satu, 1, 'plank 1 detik harus jadi 1 detik, bukan 0');
  assert.ok(satu > 0, 'nilai 0 akan membuat pemanggil jatuh ke timer global — itu bugnya');

  // 2. Dan kalorinya jadi masuk akal, bukan 130.
  const kkal = calculateSmartWorkoutCalories(70,
    { duration: satu / 60, exercises: [plank] },
    { p1: [{ done: true, at: T, d: 1 }] });
  assert.ok(kkal < 5, `plank 1 detik harus < 5 kkal, dapat ${kkal}`);
  // Bandingkan dengan perilaku lama: durasi 45 menit -> ~130 kkal. Ini yang dikeluhkan user.
  const lama = calculateSmartWorkoutCalories(70,
    { duration: 45, exercises: [plank] },
    { p1: [{ done: true, at: T, d: 1 }] });
  assert.ok(lama > 100, `sanity: jalur lama memang meledak (${lama} kkal)`);

  // 3. Plank 60 detik -> 60 detik. Satuan `d` adalah DETIK, jangan pernah dibaca sebagai menit.
  assert.equal(sessionSpanSeconds([plank], { p1: [{ done: true, at: T, d: 60 }] }), 60);

  // 4. Dua set atau lebih tetap memakai rentang stempel seperti sebelumnya (jangan regresi).
  assert.equal(sessionSpanSeconds([plank], { p1: [
    { done: true, at: T, d: 30 }, { done: true, at: T + 480000, d: 30 },
  ] }), 480, 'rentang dua stempel = 8 menit');

  // 5. Tanpa jejak `at` sama sekali -> 0, supaya data lama tetap memakai timer global.
  assert.equal(sessionSpanSeconds([plank], { p1: [{ done: true, d: 30 }] }), 0);
  assert.equal(sessionSpanSeconds([], {}), 0);
  assert.equal(sessionSpanSeconds(null, null), 0);

  // 6. Set yang belum dicentang tidak ikut.
  assert.equal(sessionSpanSeconds([plank], { p1: [{ at: T, d: 99 }] }), 0);

  // 7. Kunci majemuk (latihan ekstra `${id}-${stempel}`) tetap ketemu.
  assert.equal(sessionSpanSeconds([plank], { 'p1-1787490000000': [{ done: true, at: T, d: 45 }] }), 45);

  // 8. Set BEBAN bersatu-set: tidak punya durasi, pakai asumsi TUT 4 detik/rep yang sama
  //    dengan setExtraCalories — bukan timer global.
  const bench = { id: 'b1', name: 'Bench', type: 'weight', reps: 10 };
  assert.equal(setSeconds(bench, { r: 10 }), 40);
  assert.equal(sessionSpanSeconds([bench], { b1: [{ done: true, at: T, w: 60, r: 10 }] }), 40);

  // 8b. Dua set kardio (mis. treadmill 15 mnt + 15 mnt = 30 mnt) dicentang bersamaan:
  // durasi sesi tidak boleh runtuh ke selisih stempel 5 detik, harus minimal 1800 detik (30 menit).
  const treadmillEx = { id: 't1', name: 'Running, Treadmill', type: 'cardio' };
  assert.equal(sessionSpanSeconds([treadmillEx], { t1: [
    { done: true, at: T, duration: 15 },
    { done: true, at: T + 5000, duration: 15 }
  ] }), 1800, 'dua set treadmill 15 menit harus menghasilkan 30 menit (1800 dtk)');

  // 8c. Jeda abnormal berjam-jam (mis. set 1 jam 15:00, set 2 jam 15:05, set 3 jam 21:30 karena edit belakangan):
  // Durasi TIDAK BOLEH menjadi 6.5 jam (23400 dtk), melainkan hanya durasi riil + estimasi set wajar.
  const multiHourSpan = sessionSpanSeconds([bench], { b1: [
    { done: true, at: T, w: 60, r: 10 },
    { done: true, at: T + 300000, w: 60, r: 10 }, // 5 menit kemudian
    { done: true, at: T + (6 * 3600 + 30 * 60) * 1000, w: 60, r: 10 }, // 6.5 jam kemudian!
  ] });
  assert.ok(multiHourSpan < 600, `jeda 6.5 jam tidak boleh menghasilkan durasi 6.5 jam, dapat ${multiHourSpan} detik`);

  console.log('sessionSpanSeconds OK', { plank1dtk: kkal, jalurLama: lama, multiHourSpan });
}

// --- calculatePersonalRecords (PR Hall of Fame) --------------------------
{
  const { calculatePersonalRecords, getTonaseAnalogy } = await import('./workoutCalc.js');
  const bench = { id: 101, name: 'Barbell Bench Press', type: 'weight' };
  const squat = { id: 102, name: 'Barbell Squat', type: 'weight' };
  const deadlift = { id: 103, name: 'Deadlift', type: 'weight' };
  const lookup = { 101: bench, 102: squat, 103: deadlift };

  const history = {
    '2026-08-03': { // Week 1 (Monday)
      workouts: [{
        id: 'w1', status: 'completed', programName: 'Push Day',
        log: { 101: [{ done: true, w: 80, r: 5 }] } // 1RM ~93.3 kg
      }]
    },
    '2026-08-05': { // Week 1 (Wednesday)
      workouts: [{
        id: 'w2', status: 'completed', programName: 'Leg Day',
        log: { 102: [{ done: true, w: 100, r: 5 }] } // 1RM ~116.7 kg
      }]
    },
    '2026-08-10': { // Week 2 (Monday)
      workouts: [{
        id: 'w3', status: 'completed', programName: 'Pull Day',
        log: { 103: [{ done: true, w: 120, r: 5 }] } // 1RM ~140.0 kg
      }]
    },
  };

  const pr = calculatePersonalRecords(history, lookup);
  assert.equal(pr.totalWorkouts, 3);
  assert.equal(pr.longestWeeklyStreak, 2); // 2 consecutive weeks
  assert.ok(pr.big3.bench.weight1RM > 90);
  assert.ok(pr.big3.squat.weight1RM > 115);
  assert.ok(pr.big3.deadlift.weight1RM > 135);
  assert.ok(pr.big3.total > 340);
  assert.ok(pr.lifetimeVolumeKg > 1000);
  assert.ok(getTonaseAnalogy(13900).includes('Gajah'));
  console.log('calculatePersonalRecords OK', { big3Total: pr.big3.total, streak: pr.longestWeeklyStreak, lifetimeVol: pr.lifetimeVolumeKg, analogy: getTonaseAnalogy(13900) });
}

// --- dailyBurnCalories with TEF (Thermic Effect of Food) -----------------
{
  const { dailyBurnCalories } = await import('./workoutCalc.js');
  
  // 1. With logged nutrition: TEF = 10% of nutritionCalories (2000 kcal -> 200 kcal)
  const bioWithFood = { weight: 70, steps: 5000, nutritionCalories: 2000 };
  const burnFood = dailyBurnCalories(bioWithFood, [], 70, {}, { weight: 70, height: 175, age: 25, gender: 'male' });
  assert.equal(burnFood.tef, 200, `TEF dari makanan 2000 kcal harus 200 kcal, dapat ${burnFood.tef}`);
  assert.equal(burnFood.steps, 200, `5000 langkah x 0.04 = 200 kcal, dapat ${burnFood.steps}`);
  assert.equal(burnFood.total, burnFood.bmr + burnFood.steps + burnFood.tef + burnFood.workout);

  // 2. Without logged nutrition: TEF = 0 (tidak ada makanan → tidak ada energi pencernaan)
  const bioEmpty = { weight: 70, steps: 0 };
  const burnEmpty = dailyBurnCalories(bioEmpty, [], 70, {}, { weight: 70, height: 175, age: 25, gender: 'male' });
  assert.equal(burnEmpty.tef, 0, `TEF tanpa makanan harus 0, dapat ${burnEmpty.tef}`);
  assert.equal(burnEmpty.total, burnEmpty.bmr);

  // 3. With explicit macronutrients (Protein 150g, Carbs 200g, Fat 50g)
  // TEF = (150*4*0.25) + (200*4*0.075) + (50*9*0.02) = 150 + 60 + 9 = 219 kcal
  const bioWithMacros = { weight: 70, steps: 0, protein: 150, carbs: 200, fat: 50 };
  const burnMacros = dailyBurnCalories(bioWithMacros, [], 70, {}, { weight: 70, height: 175, age: 25, gender: 'male' });
  assert.equal(burnMacros.tef, 219, `TEF dari makro P:150 C:200 F:50 harus 219 kcal, dapat ${burnMacros.tef}`);
  assert.equal(burnMacros.hasMacros, true);
  assert.equal(burnMacros.macros.protein, 150);

  console.log('dailyBurnCalories with TEF OK', { bmr: burnFood.bmr, steps: burnFood.steps, tef: burnFood.tef, tefMacros: burnMacros.tef, total: burnFood.total });
}

// ---- calculateProgressiveOverloadTarget: Dynamic Double Progression & Equipment Step Alignment ----
{
  const { calculateProgressiveOverloadTarget } = await import('./workoutCalc.js');

  // 1. Kasus User Screenshot:
  //    Sesi lalu: 50 kg x 14 reps, targetReps: 10, alat gym naik kelipatan 2.5 kg.
  //    Dulu bug: naik +1.25 kg jadi 51.25 kg (padahal di alat tidak ada 51.25 kg!).
  //    Sekarang: karena 14 reps >= threshold (12 reps), beban naik kelipatan alat (+2.5 kg) jadi 52.5 kg x 10 reps.
  const planUser = calculateProgressiveOverloadTarget({
    lastSessionWeight: 50,
    lastSessionReps: 14,
    targetReps: 10,
    equipStep: 2.5,
    goal: 'muscle_gain',
  });
  assert.equal(planUser.targetWeight, 52.5, 'Beban harus naik ke 52.5 kg sesuai kelipatan alat 2.5 kg, BUKAN 51.25 kg');
  assert.equal(planUser.targetReps, 10, 'Repetisi kembali ke target dasar 10 reps');
  assert.equal(planUser.isWeightJump, true);
  assert.equal(planUser.step, 2.5);

  // 2. Kasus Double Progression (Reps First):
  //    Sesi lalu: 50 kg x 10 reps (baru pas di target dasar 10 reps).
  //    Jika langsung lompat ke 52.5 kg, repetisi akan anjlok ke 8 reps.
  //    Maka Double Progression: pertahankan beban 50 kg, kejar 11 reps dulu dengan form solid!
  const planRepsFirst = calculateProgressiveOverloadTarget({
    lastSessionWeight: 50,
    lastSessionReps: 10,
    targetReps: 10,
    equipStep: 2.5,
    goal: 'muscle_gain',
  });
  assert.equal(planRepsFirst.targetWeight, 50, 'Beban dipertahankan di 50 kg sebelum melompat');
  assert.equal(planRepsFirst.targetReps, 11, 'Target repetisi naik ke 11 reps');
  assert.equal(planRepsFirst.isWeightJump, false);
  assert.equal(planRepsFirst.mode, 'reps_first');

  // 3. Alat dengan pin berat (lompatan 5 kg):
  //    Sesi lalu: 20 kg x 10 reps, target: 10 reps, equipStep: 5 kg.
  //    Lompatan 5 kg (25%) terlalu drastis. Harus kejar reps dulu sampai 11-12 reps.
  const planHeavyStep = calculateProgressiveOverloadTarget({
    lastSessionWeight: 20,
    lastSessionReps: 10,
    targetReps: 10,
    equipStep: 5,
    goal: 'muscle_gain',
  });
  assert.equal(planHeavyStep.targetWeight, 20);
  assert.equal(planHeavyStep.targetReps, 11);
  assert.equal(planHeavyStep.isWeightJump, false);

  // 4. Latihan Bodyweight murni (beban 0 kg):
  //    Pushup / Pullup: progresif murni pada repetisi (+1 rep).
  const planBW = calculateProgressiveOverloadTarget({
    lastSessionWeight: 0,
    lastSessionReps: 15,
    targetReps: 10,
    equipStep: 2.5,
  });
  assert.equal(planBW.targetWeight, 0);
  assert.equal(planBW.targetReps, 16);

  console.log('calculateProgressiveOverloadTarget OK', {
    userTargetWeight: planUser.targetWeight,
    userTargetReps: planUser.targetReps,
    repsFirstTarget: planRepsFirst.targetReps
  });
}

// ---- resolveExerciseProgressiveTarget: SSOT Engine Test ----
{
  const { resolveExerciseProgressiveTarget, defaultSetWeight } = await import('./workoutCalc.js');

  // Test 1: Seated Cable Rows (User Bug Case)
  // Sesi lalu: 60 kg x 15 reps. Alat kelipatan 5 kg.
  // Dulu bug: defaultSetWeight pre-fill 67.5 kg (karena ambil raw 10RM), padahal Coach target 65 kg.
  // Sekarang: SSOT Engine menjamin keduanya menghasilkan 65 kg x 10 reps.
  const historyCable = {
    '2026-08-01': {
      workouts: [{
        id: 'w1',
        status: 'completed',
        log: {
          'ex-cable-row': [{ w: 60, total_w: 60, r: 15, done: true }]
        }
      }]
    }
  };
  const exCable = { id: 'ex-cable-row', name: 'Seated Cable Rows', equipment: 'Cable', reps: 10 };
  const gymProfiles = [{ id: 'gym1', config: { Cable: { increment: 5, baseWeight: 0, ratio: 1 } } }];

  const targetCable = resolveExerciseProgressiveTarget({
    ex: exCable,
    history: historyCable,
    gymProfiles,
    activeGymId: 'gym1',
  });
  assert.equal(targetCable.targetWeight, 65, 'Target total weight harus 65 kg (lompat +5 kg)');
  assert.equal(targetCable.inputWeight, 65, 'Target input weight harus 65 kg');
  assert.equal(targetCable.targetReps, 10, 'Target reps harus 10 reps');
  assert.equal(targetCable.lastSessionWeight, 60);
  assert.equal(targetCable.lastSessionReps, 15);

  // Test 2: Split Squat with Dumbbells (User Bug Case)
  // Sesi lalu: 10 kg x 12 reps.
  // Dulu bug: defaultSetWeight prefill 30 kg (katalog defaultWeight) dan 10 reps karena libMatch kosong.
  // Sekarang: SSOT Engine memindai history, menemukan 10 kg x 12 reps, dan menghasilkan 10 kg x 13 reps.
  const historySplitSquat = {
    '2026-08-01': {
      workouts: [{
        id: 'w1',
        status: 'completed',
        exercises: [{ id: 'split-squat-uuid', name: 'Split Squat with Dumbbells' }],
        log: {
          'split-squat-uuid': [{ w: 10, total_w: 10, r: 12, done: true }]
        }
      }]
    }
  };
  const exSplitSquat = { id: 'split-squat-new-uuid', name: 'Split Squat with Dumbbells', equipment: 'Dumbbell', reps: 10, defaultWeight: 10 };
  const targetSplitSquat = resolveExerciseProgressiveTarget({
    ex: exSplitSquat,
    history: historySplitSquat,
  });
  assert.equal(targetSplitSquat.targetWeight, 10, 'Split squat harus tetap di 10 kg');
  assert.equal(targetSplitSquat.inputWeight, 10, 'Input weight split squat harus 10 kg, bukan 30 kg!');
  assert.equal(targetSplitSquat.targetReps, 13, 'Target reps harus 13 reps (reps_first Double Progression)');
  assert.equal(targetSplitSquat.lastSessionWeight, 10);
  assert.equal(targetSplitSquat.lastSessionReps, 12);

  // Test 3: Romanian Deadlift (Olympic Barbell 20 kg, default 5 kg plat)
  const exRDL = { id: 'rdl-1', name: 'Romanian Deadlift', equipment: 'Olympic Barbell', reps: 12, defaultWeight: 5 };
  const targetRDL = resolveExerciseProgressiveTarget({
    ex: exRDL,
    history: {}, // Tanpa riwayat
  });
  assert.equal(targetRDL.inputWeight, 5, 'Input plat harus 5 kg');
  assert.equal(targetRDL.targetWeight, 25, 'Total beban aktual harus 25 kg (5 kg plat + 20 kg bar)');
  assert.equal(targetRDL.targetReps, 12, 'Target reps harus 12 reps');

  // Test 4: defaultSetWeight mendukung targetInputWeight dan memprioritaskan lastWeight atas raw rm10
  assert.equal(defaultSetWeight({ targetInputWeight: 65 }, exCable, 5), 65);
  assert.equal(defaultSetWeight({ lastWeight: 60, rm10: 67.5 }, exCable, 5), 60);

  console.log('resolveExerciseProgressiveTarget OK', {
    cableTarget: `${targetCable.inputWeight} kg x ${targetCable.targetReps} reps`,
    splitSquatTarget: `${targetSplitSquat.inputWeight} kg x ${targetSplitSquat.targetReps} reps`,
    rdlTarget: `plat ${targetRDL.inputWeight} kg (total ${targetRDL.targetWeight} kg) x ${targetRDL.targetReps} reps`,
  });

  // Test 5: Verifikasi target achieved & exceeded logic
  const targetActualW = 50;
  const targetR = 11;
  const target10RMVal = estimate10RM(targetActualW, targetR);

  // Set 1: capai target (50 kg x 11 reps)
  const setExact = { w: 50, r: 11 };
  const exact10RM = estimate10RM(setExact.w, setExact.r);
  const isExactMet = (setExact.w >= targetActualW - 0.05 && setExact.r >= targetR) || exact10RM >= (target10RMVal - 0.05);
  const isExactExceeded = (setExact.w >= targetActualW - 0.05 && setExact.r > targetR);
  assert.equal(isExactMet, true, '50 kg x 11 reps harus dianggap mencapai target 11 reps');
  assert.equal(isExactExceeded, false, '50 kg x 11 reps tidak melebihi target 11 reps');

  // Set 2: melebihi target (50 kg x 12 reps)
  const setOver = { w: 50, r: 12 };
  const over10RM = estimate10RM(setOver.w, setOver.r);
  const isOverMet = (setOver.w >= targetActualW - 0.05 && setOver.r >= targetR) || over10RM >= (target10RMVal - 0.05);
  const isOverExceeded = (setOver.w >= targetActualW - 0.05 && setOver.r > targetR) || over10RM > (target10RMVal + 0.5);
  assert.equal(isOverMet, true, '50 kg x 12 reps harus mencapai target 11 reps');
  assert.equal(isOverExceeded, true, '50 kg x 12 reps harus dianggap melebihi target 11 reps');

  console.log('target praise evaluation OK', { exact: isExactMet, exceeded: isOverExceeded });
}

// ─── TEST EQUIPMENT NORMALIZATION & GYM PROFILE CALCULATIONS ─────────────
{
  // 1. Normalisasi nama alat (case-insensitive & alias)
  assert.equal(normalizeEquipmentName('cable'), 'Cable');
  assert.equal(normalizeEquipmentName('CABLE'), 'Cable');
  assert.equal(normalizeEquipmentName('barbell'), 'Barbell');
  assert.equal(normalizeEquipmentName('smith machine'), 'Smith Machine');
  assert.equal(normalizeEquipmentName('dumbbell'), 'Dumbbell');
  assert.equal(normalizeEquipmentName('ez barbell'), 'EZ Barbell');

  // 2. Fallback inferensi dari nama latihan jika equipment kosong atau 'Lainnya'
  assert.equal(normalizeEquipmentName('', 'Cable Rear Delt Fly'), 'Cable');
  assert.equal(normalizeEquipmentName(null, 'Cable Crossover'), 'Cable');
  assert.equal(normalizeEquipmentName('Lainnya', 'Tricep Rope Pushdown'), 'Cable');
  assert.equal(normalizeEquipmentName('other', 'Smith Machine Incline Bench Press'), 'Smith Machine');
  assert.equal(normalizeEquipmentName(undefined, 'Lat Pulldown'), 'Cable');
  assert.equal(normalizeEquipmentName('Cable/Machine', 'Cable Row'), 'Cable');
  assert.equal(normalizeEquipmentName('Cable/Machine', 'Leg Extension Machine'), 'Machine');

  // 3. Konfigurasi Profil Gym untuk Cable:
  //    Contoh user: Beban Dasar Alat = 5 kg, Rasio Katrol = 1:1, Kenaikan Beban = 5 kg
  //    Jika plat 5 kg -> Aktual harus 10 kg
  const gymProfiles1to1 = [{
    id: 'gym_user',
    name: 'My Gym',
    config: {
      Cable: { baseWeight: 5, ratio: 1, increment: 5 }
    }
  }];
  const exCable = { id: 101, name: 'Cable Rear Delt Fly', equipment: 'Cable' };
  const conf1to1 = getEquipmentConfig(gymProfiles1to1, 'gym_user', exCable);
  assert.equal(conf1to1.baseWeight, 5, 'Beban dasar Cable harus 5 kg');
  assert.equal(conf1to1.ratio, 1, 'Rasio katrol Cable harus 1:1');
  assert.equal(conf1to1.increment, 5, 'Kenaikan beban harus 5 kg');
  assert.equal(calculateActualWeight(5, conf1to1), 10, 'Plat 5 kg + beban dasar 5 kg (rasio 1:1) harus = 10 kg aktual');

  // 4. Konfigurasi Profil Gym untuk Cable:
  //    Rasio katrol diseragamkan 1:1, beban dasar 5 kg
  //    Jika plat 5 kg -> 5 + 5 = 10 kg
  const gymProfiles2to1 = [{
    id: 'gym_user_2',
    name: 'My Gym 2',
    config: {
      Cable: { baseWeight: 5, ratio: 0.5, increment: 5 }
    }
  }];
  const conf2to1 = getEquipmentConfig(gymProfiles2to1, 'gym_user_2', exCable);
  assert.equal(conf2to1.baseWeight, 5);
  assert.equal(conf2to1.ratio, 1, 'Rasio katrol diseragamkan 1:1');
  assert.equal(calculateActualWeight(5, conf2to1), 10, 'Plat 5 kg + dasar 5 kg = 10 kg');

  // 5. Case-insensitivity pada gym.config dan equipment exercise
  const gymProfilesLower = [{
    id: 'gym_lower',
    name: 'Lower Gym',
    config: {
      cable: { baseWeight: 5, ratio: 1, increment: 5 }
    }
  }];
  const exCableLower = { id: 102, name: 'Cable Rear Delt Fly', equipment: 'cable' };
  const confLower = getEquipmentConfig(gymProfilesLower, 'gym_lower', exCableLower);
  assert.equal(confLower.baseWeight, 5, 'Harus membaca baseWeight meski gym.config / ex memakai huruf kecil');
  assert.equal(calculateActualWeight(5, confLower), 10);

  // 6. getSetActualWeight fallback dan integrasi
  const setWithInput = { w: 5, input_w: 5 };
  assert.equal(getSetActualWeight(setWithInput, conf1to1), 10);

  // 7. Dynamic recomputation saat user menaikkan/menurunkan kg di UI (hindari stale total_w)
  const setEditedW = { w: 10, input_w: 5, base_w: 5, total_w: 10 };
  assert.equal(getSetActualWeight(setEditedW, conf1to1), 15, 'Saat input kg diedit ke 10, total harus ikut naik ke 15 kg');
  const setEditedBoth = { w: 10, input_w: 10, base_w: 5, total_w: 10 };
  assert.equal(getSetActualWeight(setEditedBoth, conf1to1), 15, 'Stale total_w=10 tidak boleh mengabaikan perhitungan 10 + 5 = 15 kg');

  // 8. Historical set dari gym berbeda tetap mempertahankan total_w tersimpan
  const setHistorical = { w: 10, input_w: 10, base_w: 2.5, total_w: 12.5 };
  assert.equal(getSetActualWeight(setHistorical, conf1to1), 12.5, 'Set riwayat gym lama tetap menjaga total_w tersimpan');

  console.log('equipmentConfig & cable actualWeight OK', {
    conf1to1_actual: calculateActualWeight(5, conf1to1),
    conf2to1_actual: calculateActualWeight(5, conf2to1),
    confLower_actual: calculateActualWeight(5, confLower),
    editedW_actual: getSetActualWeight(setEditedW, conf1to1),
  });
}

// --- filterDisplayExtraExercises: semua gerakan bisa jadi Latihan Ekstra ---
{
  const { filterDisplayExtraExercises } = await import('./workoutCalc.js');

  const pendingExtraSameAsProg = { id: '101-2000-ab12', originalId: 101, name: 'Barbell Bench Press' };
  const pendingExtraNewInstance = { id: '202-3000-cd34', originalId: 202, name: 'Cable Fly' };
  const staleAlreadySavedExtra = { id: '202-1000', originalId: 202, name: 'Cable Fly' };

  const sourceWorkouts = [
    {
      id: 'w-prog',
      programId: 'prog-1',
      status: 'completed',
      exercises: [{ id: 101, originalId: 101, name: 'Barbell Bench Press' }],
    },
    {
      id: 'adhoc_1',
      programId: 'adhoc',
      status: 'completed',
      exercises: [{ id: '202-1000', originalId: 202, name: 'Cable Fly' }],
    },
  ];

  const displayed = filterDisplayExtraExercises(
    [pendingExtraSameAsProg, pendingExtraNewInstance, staleAlreadySavedExtra],
    sourceWorkouts
  );

  assert.deepEqual(
    displayed.map((e) => e.id),
    ['101-2000-ab12', '202-3000-cd34'],
    'Latihan yang sama dengan program reguler atau adhoc selesai terdahulu tetap harus tampil, hanya instance adhoc identik yang disaring'
  );
  console.log('filterDisplayExtraExercises OK');
}

// --- upsertPlannedAdhocExercise & removePlannedAdhocExercise: sinkronisasi ekstra real-time ---
{
  const { upsertPlannedAdhocExercise, removePlannedAdhocExercise } = await import('./workoutCalc.js');

  // 1. Membuat workout adhoc planned baru jika belum ada (atau kalau yang ada sudah completed)
  const completedAdhoc = {
    id: 'adhoc_old',
    programId: 'adhoc',
    status: 'completed',
    exercises: [{ id: 'ex-101-old', originalId: 101, name: 'Bench Press' }],
  };
  const ex1 = { id: 'ex-101-new', originalId: 101, name: 'Bench Press' };
  const r1 = upsertPlannedAdhocExercise([completedAdhoc], ex1, 1000);
  assert.equal(r1.added, true);
  assert.equal(r1.duplicate, false);
  assert.equal(r1.workoutId, 'adhoc_1000');
  assert.equal(r1.workouts.length, 2, 'tidak boleh menimpa sesi adhoc yang sudah completed');

  // 2. Menambah latihan baru ke workout adhoc planned yang sama & menolak duplikat
  const ex2 = { id: 'ex-202-new', originalId: 202, name: 'Cable Fly' };
  const r2 = upsertPlannedAdhocExercise(r1.workouts, ex2, 2000);
  assert.equal(r2.added, true);
  assert.equal(r2.workouts.length, 2);
  assert.equal(r2.workouts[1].exercises.length, 2);

  const rDup = upsertPlannedAdhocExercise(r2.workouts, { id: 'ex-202-other', name: 'cable fly' }, 3000);
  assert.equal(rDup.added, false);
  assert.equal(rDup.duplicate, true);

  // 3. Menghapus per instance (baik ID mentah maupun ID gabungan `${id}-${workoutId}`)
  const afterRemoveOne = removePlannedAdhocExercise(r2.workouts, 'ex-101-new-adhoc_1000');
  assert.equal(afterRemoveOne.length, 2);
  assert.deepEqual(afterRemoveOne[1].exercises.map((e) => e.id), ['ex-202-new']);

  // 4. Menghapus latihan terakhir otomatis menghapus workout adhoc planned yang kosong, tanpa menyentuh yang completed
  const afterRemoveAll = removePlannedAdhocExercise(afterRemoveOne, 'ex-202-new');
  assert.equal(afterRemoveAll.length, 1);
  assert.equal(afterRemoveAll[0].id, 'adhoc_old');

  console.log('upsertPlannedAdhocExercise & removePlannedAdhocExercise OK');
}


