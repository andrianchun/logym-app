// Cek rekonsiliasi history. Jalankan: node src/utils/historySync.test.mjs
// Ini jalur yang kalau salah, sesi latihan hilang permanen antar device.
import assert from 'node:assert/strict';
import { reconcileHistory, serializeDay, dayFingerprint, migrateBaseline, workoutsToArray, workoutsToMap, workoutIdsFromBaseline, diffFields, cleanFirestoreData, canTakeMainServerField } from './historySync.js';

const day = (...names) => ({ workouts: names.map(n => ({ id: n, status: 'completed' })) });

// 1. REGRESI UTAMA: lokal basi + server lebih baru → ambil server, JANGAN pertahankan lokal.
//    Dulu snapshot ditolak (guard waktu) tapi baseline tetap digeser ke versi server, sehingga
//    auto-save berikutnya mengirim [A] menimpa [A,B] di server.
{
  const prev = { '2026-08-05': day('A') };
  const baseline = { '2026-08-05': dayFingerprint(day('A')) }; // lokal == terakhir tersimpan
  const server = { '2026-08-05': day('A', 'B') };            // device lain menambah B

  const { next, baseline: nb, taken } = reconcileHistory(prev, server, baseline);
  assert.deepEqual(next['2026-08-05'].workouts.map(w => w.id), ['A', 'B'], 'sesi B dari device lain harus masuk');
  assert.deepEqual(taken, ['2026-08-05']);
  assert.equal(nb['2026-08-05'], dayFingerprint(server['2026-08-05']), 'baseline harus ikut versi yang benar-benar diambil');
}

// 2. Lokal punya perubahan yang BELUM terkirim → pertahankan lokal, dan baseline TIDAK digeser
//    (kalau digeser, auto-save mengira sudah tersimpan dan perubahan itu hilang diam-diam).
{
  const prev = { '2026-08-05': day('A', 'LOKAL') };
  const baseline = { '2026-08-05': dayFingerprint(day('A')) };
  const server = { '2026-08-05': day('A', 'B') };

  const { next, baseline: nb, kept } = reconcileHistory(prev, server, baseline);
  assert.deepEqual(next['2026-08-05'].workouts.map(w => w.id), ['A', 'LOKAL'], 'perubahan lokal tidak boleh ditimpa');
  assert.deepEqual(kept, ['2026-08-05']);
  assert.equal(nb['2026-08-05'], baseline['2026-08-05'], 'baseline harus tetap lama supaya tanggal ini tetap dikirim');
}

// 3. Tanggal yang belum pernah ada di device ini selalu aman diambil.
{
  const { next, taken } = reconcileHistory({}, { '2026-08-06': day('X') }, null);
  assert.deepEqual(next['2026-08-06'].workouts.map(w => w.id), ['X']);
  assert.deepEqual(taken, ['2026-08-06']);
}

// 4. _activeSession (sesi berjalan, per-device) tidak boleh hilang saat mengambil versi server.
{
  const prev = { '2026-08-05': { ...day('A'), _activeSession: { exerciseLogs: { 1: [{ done: true }] } } } };
  const baseline = { '2026-08-05': dayFingerprint(day('A')) }; // serializeDay mengabaikan _activeSession
  const { next } = reconcileHistory(prev, { '2026-08-05': day('A', 'B') }, baseline);
  assert.deepEqual(next['2026-08-05'].workouts.map(w => w.id), ['A', 'B']);
  assert.ok(next['2026-08-05']._activeSession, 'sesi berjalan harus bertahan');
}

// 5. Tanggal lokal yang tidak disebut server tidak boleh ikut terhapus.
{
  const prev = { '2026-08-01': day('LAMA'), '2026-08-05': day('A') };
  const { next } = reconcileHistory(prev, { '2026-08-05': day('A') }, { '2026-08-05': dayFingerprint(day('A')) });
  assert.ok(next['2026-08-01'], 'tanggal lain harus utuh');
}

// 6. serializeDay stabil terhadap urutan key (objek lokal vs hasil decode Firestore).
assert.equal(
  serializeDay({ workouts: [], bioData: { steps: 10 } }),
  serializeDay({ bioData: { steps: 10 }, workouts: [] })
);

// ── Format kabel: array (app) <-> map ber-key id (Firestore) ───────────────────────────────

// 7. Bolak-balik harus utuh, termasuk URUTANNYA (map tidak punya urutan, makanya ada _i).
{
  const list = [{ id: 'w2', name: 'B' }, { id: 'w1', name: 'A' }];
  const back = workoutsToArray(workoutsToMap(list));
  assert.deepEqual(back, list, 'urutan dan isi harus utuh setelah bolak-balik');
  assert.ok(!('_i' in back[0]), '_i tidak boleh bocor ke state app');
}

// 8. Riwayat lama masih berbentuk array di server — harus tetap terbaca.
assert.deepEqual(workoutsToArray([{ id: 'w1' }]), [{ id: 'w1' }]);

// 9. Hari tanpa workouts (mis. cuma bioData dari Health Connect) jangan dipaksa jadi array —
//    kalau dipaksa, serializeDay berubah dan hari itu jadi dirty selamanya.
assert.equal(workoutsToArray(undefined), undefined);

// 10. Sesi yang dihapus user HARUS disebut eksplisit — dengan merge map, key yang tidak
//     disebut dibiarkan hidup, jadi tanpa ini sesi terhapus akan muncul lagi.
{
  const DEL = '<<delete>>';
  const map = workoutsToMap([{ id: 'w1' }], ['w1', 'w2'], DEL);
  assert.equal(map.w2, DEL, 'sesi yang hilang dari lokal harus dikirim sebagai penghapusan');
  assert.equal(map.w1._i, 0, 'sesi yang masih ada jangan ikut terhapus');
}

// 11. Id sesi dibaca balik dari baseline (dipakai untuk mendeteksi penghapusan di atas).
assert.deepEqual(workoutIdsFromBaseline(dayFingerprint(day('a', 'b'))), ['a', 'b']);
assert.deepEqual(workoutIdsFromBaseline(null), []);
assert.deepEqual(workoutIdsFromBaseline('{bukan json'), []);

// 12. Snapshot server dalam bentuk MAP harus masuk ke state app sebagai ARRAY terurut,
//     dan baseline yang dihasilkan harus dalam bentuk app juga (kalau tidak, tiap snapshot
//     bikin hari itu terlihat berubah dan ditulis ulang tanpa henti).
{
  const server = { '2026-08-05': { workouts: { w2: { id: 'w2', _i: 1 }, w1: { id: 'w1', _i: 0 } } } };
  const { next, baseline: nb } = reconcileHistory({}, server, null);
  assert.deepEqual(next['2026-08-05'].workouts.map(w => w.id), ['w1', 'w2']);
  assert.equal(nb['2026-08-05'], dayFingerprint(next['2026-08-05']), 'baseline harus cocok dengan bentuk app');
}

// ── Diff per-field dokumen utama (S12) ─────────────────────────────────────────────────────

// 13. REGRESI UTAMA: field yang tidak berubah TIDAK boleh ikut terkirim. Dulu seluruh isi
//     dokumen dikirim tiap menyimpan, jadi device yang cuma mengubah tema ikut membawa daftar
//     gym versi lamanya dan menimpa gym baru dari device lain.
{
  const gyms = [{ id: 'g1', name: 'Gym A' }];
  const baseline = { theme: '"dark"', gymProfiles: JSON.stringify(gyms) };
  const { changed, changedKeys } = diffFields({ theme: 'light', gymProfiles: gyms }, baseline);
  assert.deepEqual(changedKeys, ['theme'], 'hanya tema yang berubah');
  assert.ok(!('gymProfiles' in changed), 'gymProfiles tidak boleh ikut terkirim');
}

// 14. Tidak ada perubahan sama sekali → tidak menulis apa pun.
{
  const { changedKeys } = diffFields({ theme: 'dark' }, { theme: '"dark"' });
  assert.deepEqual(changedKeys, []);
}

// 15. Baseline kosong (device baru) → semua terkirim sekali, lalu baselinenya terisi.
{
  const { changedKeys, nextBaseline } = diffFields({ theme: 'dark', units: { weight: 'kg' } }, null);
  assert.deepEqual(changedKeys.sort(), ['theme', 'units']);
  const second = diffFields({ theme: 'dark', units: { weight: 'kg' } }, nextBaseline);
  assert.deepEqual(second.changedKeys, [], 'save kedua tidak boleh mengirim ulang');
}

// 16. undefined tidak boleh pernah dikirim — Firestore menolak SELURUH dokumen kalau ada,
//     dan dulu itu bikin semua auto-save gagal diam-diam.
{
  const { changed, changedKeys } = diffFields({ theme: 'dark', userProfile: undefined }, null);
  assert.deepEqual(changedKeys, ['theme']);
  assert.ok(!('userProfile' in changed));

  // Nested undefined di dalam array dan objek juga wajib bersih
  const dirtyProgram = [{ id: 'p1', exercises: [{ id: 1, name: 'Bench', videoUrl: undefined }] }];
  const cleaned = cleanFirestoreData(dirtyProgram);
  assert.ok(!('videoUrl' in cleaned[0].exercises[0]), 'nested undefined harus terbuang');

  const { changed: ch2 } = diffFields({ programs: dirtyProgram }, null);
  assert.ok(!('videoUrl' in ch2.programs[0].exercises[0]), 'diffFields wajib membersihkan nested undefined');
}

// 17. Urutan key di dalam objek tidak boleh dianggap perubahan.
{
  const { changedKeys } = diffFields(
    { units: { weight: 'kg', height: 'cm' } },
    { units: stableStringifyLike({ height: 'cm', weight: 'kg' }) }
  );
  assert.deepEqual(changedKeys, [], 'urutan key bukan perubahan');
}
// 18. REGRESI 9 Agu 2026 — sesi hilang waktu Firebase down.
//     Saat offline, setDoc TIDAK menolak; promise-nya menggantung. Dulu baseline digeser SEBELUM
//     tulisannya sampai, jadi tanggal itu dianggap tersimpan padahal antreannya mati begitu app
//     ditutup. Boot berikutnya lokal == baseline → rekonsiliasi mengambil versi server yang lebih
//     tua → sesi yang sudah selesai lenyap.
//
//     Aturannya sekarang: baseline hanya digeser setelah tulisan sukses. Tes ini menjaga akibat
//     yang penting — selama baseline BELUM digeser, versi lokal wajib dipertahankan.
{
  const lokal = { '2026-08-09': day('sesi-selesai') };
  const server = { '2026-08-09': { workouts: {} } }; // server belum pernah menerima sesinya

  // Baseline masih versi lama (hari itu belum ada isinya) karena tulisannya tidak pernah sampai.
  const baselineBelumDigeser = { '2026-08-09': dayFingerprint({ workouts: [] }) };
  const r1 = reconcileHistory(lokal, server, baselineBelumDigeser);
  assert.deepEqual(r1.kept, ['2026-08-09'], 'sesi lokal harus dipertahankan saat tulisan belum sampai');
  assert.equal(r1.next['2026-08-09'].workouts.length, 1, 'sesi tidak boleh hilang');

  // Kebalikannya: kalau baseline TERLANJUR digeser (perilaku lama), sesinya lenyap. Ini yang
  // dulu terjadi — dipertahankan sebagai tes supaya bahayanya tidak pernah dianggap teoretis.
  const baselineTerlanjur = { '2026-08-09': dayFingerprint(lokal['2026-08-09']) };
  const r2 = reconcileHistory(lokal, server, baselineTerlanjur);
  assert.deepEqual(r2.taken, ['2026-08-09']);
  assert.equal(r2.next['2026-08-09'].workouts.length, 0, 'inilah kehilangan datanya');
}

// ── Sidik jari baseline (T2) ────────────────────────────────────────────────────────────────
// Baseline dulu menyimpan serializeDay UTUH — salinan kedua seluruh riwayat di localStorage yang
// jatahnya ~5 MB. Saat jatahnya habis, baseline membeku dan rekonsiliasi mengirim salinan basi
// menimpa data device lain. Sidik jari ini yang mencegahnya; tes berikut menjaga sifatnya.

// 19. UKURAN: itu seluruh alasan perubahan ini ada. Hari dengan log intraday harus menyusut drastis.
{
  const berat = {
    workouts: [{ id: 'w1', status: 'completed', log: { 1: Array.from({ length: 20 }, () => ({ done: true, w: 40, r: 10 })) } }],
    bioData: { steps: 8000, heartRateLog: Array.from({ length: 96 }, (_, i) => ({ time: '08:00', ts: 1786258529614 + i * 900000, value: 70 + i })) },
  };
  const fp = dayFingerprint(berat);
  assert.ok(fp.length < 200, `sidik jari kegemukan: ${fp.length} byte`);
  assert.ok(serializeDay(berat).length > 4000, 'prasyarat tes: hari contohnya memang besar');
}

// 20. Isi berbeda -> sidik jari berbeda. Kalau ini gagal, perubahan tidak pernah terkirim.
{
  assert.notEqual(dayFingerprint(day('A')), dayFingerprint(day('A', 'B')));
  assert.notEqual(dayFingerprint({ bioData: { steps: 10 } }), dayFingerprint({ bioData: { steps: 11 } }));
  // Perubahan sekecil satu set yang dicentang pun harus terdeteksi.
  const a = { workouts: [{ id: 'w1', log: { 1: [{ done: false, r: 10 }] } }] };
  const b = { workouts: [{ id: 'w1', log: { 1: [{ done: true, r: 10 }] } }] };
  assert.notEqual(dayFingerprint(a), dayFingerprint(b));
}

// 21. Isi sama -> sidik jari sama, apa pun urutan key-nya (objek lokal vs hasil decode Firestore).
assert.equal(
  dayFingerprint({ workouts: [], bioData: { steps: 10, weight: 70 } }),
  dayFingerprint({ bioData: { weight: 70, steps: 10 }, workouts: [] })
);

// 22. _activeSession tetap diabaikan — itu state per-device, bukan bagian isi hari.
assert.equal(
  dayFingerprint(day('A')),
  dayFingerprint({ ...day('A'), _activeSession: { exerciseLogs: { 1: [{ done: true }] } } })
);

// 23. Id sesi tetap terbaca dari sidik jari — dipakai mendeteksi penghapusan. Tanpa ini, sesi
//     yang dihapus user muncul lagi karena merge map membiarkan key yang tidak disebut hidup.
assert.deepEqual(workoutIdsFromBaseline(dayFingerprint(day('a', 'b'))), ['a', 'b']);
assert.deepEqual(workoutIdsFromBaseline(dayFingerprint({ bioData: { steps: 1 } })), []);

// 24. Baseline format LAMA (serializeDay utuh) masih terbaca sampai migrasi sempat jalan.
assert.deepEqual(workoutIdsFromBaseline(serializeDay(day('a', 'b'))), ['a', 'b']);
assert.deepEqual(workoutIdsFromBaseline(null), []);
assert.deepEqual(workoutIdsFromBaseline('{bukan json'), []);

// 25. migrateBaseline: nilai lama -> sidik jari yang SAMA PERSIS dengan hasil hitung langsung.
//     Kalau meleset, semua tanggal terlihat berubah dan seluruh riwayat setahun dikirim ulang.
{
  const lama = { '2026-08-05': serializeDay(day('A', 'B')), '2026-08-06': serializeDay({ bioData: { steps: 1 } }) };
  const baru = migrateBaseline(lama);
  assert.equal(baru['2026-08-05'], dayFingerprint(day('A', 'B')));
  assert.equal(baru['2026-08-06'], dayFingerprint({ bioData: { steps: 1 } }));
  assert.deepEqual(workoutIdsFromBaseline(baru['2026-08-05']), ['A', 'B']);
}

// 26. migrateBaseline idempoten — dijalankan tiap boot, jadi entri yang sudah baru harus lewat
//     tanpa disentuh. Kalau di-hash lagi, seluruh riwayat jadi dirty setiap kali app dibuka.
{
  const baru = { '2026-08-05': dayFingerprint(day('A')) };
  assert.deepEqual(migrateBaseline(baru), baru);
  assert.deepEqual(migrateBaseline(migrateBaseline(migrateBaseline(baru))), baru);
  assert.equal(migrateBaseline(null), null);
}

// 27. RANGKAIAN UTUH dengan sidik jari: simpan -> baseline digeser -> tidak ada yang dikirim lagi.
{
  const lokal = { '2026-08-05': day('A') };
  const base = { '2026-08-05': dayFingerprint(lokal['2026-08-05']) };
  // Server mengirim balik isi yang sama persis: tidak boleh dianggap perubahan lokal.
  const r = reconcileHistory(lokal, { '2026-08-05': day('A') }, base);
  assert.deepEqual(r.kept, [], 'isi identik tidak boleh terlihat sebagai perubahan lokal');
  assert.deepEqual(r.taken, ['2026-08-05']);
  assert.equal(r.baseline['2026-08-05'], base['2026-08-05'], 'baseline tidak boleh bergeser tanpa perubahan');
}

// ── Pemutus arus penghapusan massal ─────────────────────────────────────────────────────────
// Penghapusan wajar selalu sedikit. Kehilangan massal (skrip debug salah sasaran, migrasi
// setengah jalan, dokumen terpotong) tidak boleh diikuti diam-diam — begitu diikuti, salinan
// lokal yang jadi satu-satunya sisa datanya ikut tertimpa.

const hariKe = (n) => `2026-03-${String(n).padStart(2, '0')}`;
const bikinLokal = (n) => {
  const prev = {}; const base = {};
  for (let i = 1; i <= n; i++) { prev[hariKe(i)] = day(`s${i}`); base[hariKe(i)] = dayFingerprint(prev[hariKe(i)]); }
  return { prev, base };
};

// 28. Penghapusan KECIL tetap diikuti — user menghapus satu-dua hari itu normal.
{
  const { prev, base } = bikinLokal(5);
  const server = { ...prev }; delete server[hariKe(1)]; delete server[hariKe(2)];
  const r = reconcileHistory(prev, server, base, '2026');
  assert.equal(r.next[hariKe(1)], undefined, 'penghapusan wajar harus tetap jalan');
  assert.equal(r.next[hariKe(2)], undefined);
  assert.deepEqual(r.blockedDeletes, []);
  assert.ok(r.next[hariKe(3)], 'yang lain jangan ikut hilang');
}

// 29. REGRESI UTAMA: penghapusan MASSAL ditahan, dan datanya UTUH di next.
{
  const { prev, base } = bikinLokal(40);
  const r = reconcileHistory(prev, {}, base, '2026'); // server tiba-tiba kosong isinya
  assert.equal(r.blockedDeletes.length, 40, 'semua harus tertahan, bukan sebagian');
  assert.equal(Object.keys(r.next).length, 40, 'tidak satu tanggal pun boleh hilang');
  for (let i = 1; i <= 40; i++) assert.ok(r.next[hariKe(i)], `${hariKe(i)} hilang padahal ditahan`);
}

// 30. Yang ditahan tidak boleh ikut menggeser baseline — kalau bergeser, penghapusan yang sama
//     akan lolos di snapshot berikutnya lewat pintu belakang.
{
  const { prev, base } = bikinLokal(40);
  const r = reconcileHistory(prev, {}, base, '2026');
  assert.equal(r.baseline[hariKe(1)], base[hariKe(1)], 'baseline bergeser padahal penghapusan ditahan');
}

// 31. Tepat di ambang (3) masih lolos; satu di atasnya ditahan.
{
  const a = bikinLokal(10);
  const srvA = { ...a.prev }; [1, 2, 3].forEach(i => delete srvA[hariKe(i)]);
  assert.deepEqual(reconcileHistory(a.prev, srvA, a.base, '2026').blockedDeletes, []);

  const b = bikinLokal(10);
  const srvB = { ...b.prev }; [1, 2, 3, 4].forEach(i => delete srvB[hariKe(i)]);
  assert.equal(reconcileHistory(b.prev, srvB, b.base, '2026').blockedDeletes.length, 4);
}

// 32. Pemutus arus TIDAK BOLEH mengubah perilaku tanggal yang punya perubahan lokal tertunda —
//     itu jalur terpisah, dan harus tetap dipertahankan + dilaporkan lewat `kept`.
{
  const { prev, base } = bikinLokal(3);
  prev[hariKe(1)] = day('s1', 'BARU'); // lokal berubah, belum terkirim
  const r = reconcileHistory(prev, {}, base, '2026');
  assert.ok(r.kept.includes(hariKe(1)), 'perubahan lokal tertunda harus tetap dilaporkan');
  assert.equal(r.next[hariKe(1)].workouts.length, 2, 'perubahan lokal tidak boleh hilang');
}

// 33. Tahun LAIN tidak pernah tersentuh — snapshot 2026 tidak boleh menghapus tanggal 2025.
{
  const prev = { '2025-12-31': day('lama'), '2026-01-01': day('baru') };
  const base = { '2025-12-31': dayFingerprint(prev['2025-12-31']), '2026-01-01': dayFingerprint(prev['2026-01-01']) };
  const r = reconcileHistory(prev, {}, base, '2026');
  assert.ok(r.next['2025-12-31'], 'tanggal tahun lain ikut terhapus');
}

function stableStringifyLike(o) {
  // sama seperti stableStringify: key di-sort
  return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + JSON.stringify(o[k])).join(',') + '}';
}

console.log('historySync OK');

// ---- mergeBackupIntoHistory: tombol Pulihkan harus bisa menambal tanggal yang SUDAH ADA ----
// Gejala 23/08/2026: sesi hari itu hilang dari perangkat, tanggalnya masih ada (bioData/wellness
// saja), user menekan Pulihkan dan app menjawab "tidak ada yang perlu dipulihkan" — padahal
// sesinya ada di dalam backup. Penyebabnya `if (next[d] !== undefined) return`.
{
  const { mergeBackupIntoHistory } = await import('./historySync.js');

  const sesi = (id) => ({ id, status: 'completed', log: { 101: [{ w: 60, r: 10, done: true }] } });

  // 1. KASUS UTAMA: tanggal ada tapi workouts kosong -> sesi dari backup ditambal.
  const lokal = { '2026-08-23': { bioData: { steps: 4000 }, wellness: 'normal', workouts: [] } };
  const backup = { '2026-08-23': { bioData: { steps: 1 }, workouts: [sesi('w-hp')] } };
  const a = mergeBackupIntoHistory(lokal, backup);
  assert.equal(a.sesiDitambal, 1, 'sesi harus ditambal ke tanggal yang sudah ada');
  assert.equal(a.tanggalBaru, 0);
  assert.deepEqual(a.next['2026-08-23'].workouts.map(w => w.id), ['w-hp']);
  // Field lain di perangkat TIDAK boleh ikut tertimpa versi backup.
  assert.equal(a.next['2026-08-23'].bioData.steps, 4000, 'bioData perangkat tidak boleh ditimpa');
  assert.equal(a.next['2026-08-23'].wellness, 'normal');

  // 2. Sesi yang sudah ada tidak diduplikasi, dan tidak ada yang dihapus.
  const b = mergeBackupIntoHistory(a.next, backup);
  assert.equal(b.sesiDitambal, 0, 'menekan Pulihkan dua kali tidak boleh menggandakan sesi');
  assert.deepEqual(b.next['2026-08-23'].workouts.map(w => w.id), ['w-hp']);

  const c = mergeBackupIntoHistory(
    { '2026-08-23': { workouts: [sesi('w-lokal')] } },
    { '2026-08-23': { workouts: [sesi('w-hp')] } });
  assert.deepEqual(c.next['2026-08-23'].workouts.map(w => w.id), ['w-lokal', 'w-hp'],
    'sesi lokal tetap, sesi backup ditambahkan');

  // 3. Tanggal yang benar-benar hilang tetap dipulihkan utuh (perilaku lama dipertahankan).
  const d = mergeBackupIntoHistory({}, { '2026-08-01': { workouts: [sesi('w1')] } });
  assert.equal(d.tanggalBaru, 1);
  assert.equal(d.sesiDitambal, 0);

  // 4. Tanggal bertanda _delete tidak dihidupkan lagi, dan _activeSession tidak ikut terbawa.
  const e = mergeBackupIntoHistory({}, {
    '2026-08-02': { _delete: true, workouts: [sesi('w2')] },
    '2026-08-03': { _activeSession: { x: 1 }, workouts: [sesi('w3')] },
  });
  assert.equal(e.next['2026-08-02'], undefined, 'tanggal yang sudah dihapus jangan dibangkitkan');
  assert.equal(e.next['2026-08-03']._activeSession, undefined, '_activeSession milik device, jangan ikut');

  // 5. Masukan rusak tidak melempar dan tidak mengubah apa-apa.
  assert.deepEqual(mergeBackupIntoHistory(null, null).next, {});
  const f = mergeBackupIntoHistory({ '2026-08-04': { workouts: 'bukan array' } },
    { '2026-08-04': { workouts: [sesi('w4')] } });
  assert.deepEqual(f.next['2026-08-04'].workouts.map(w => w.id), ['w4']);
  // Sesi tanpa id tidak bisa dibandingkan — jangan ditambahkan, nanti menggandakan tiap klik.
  const g = mergeBackupIntoHistory({ '2026-08-05': { workouts: [] } },
    { '2026-08-05': { workouts: [{ status: 'completed' }] } });
  // 6. Sesi dengan id yang sama tapi log-nya sempat tertimpa/hilang berhasil ditambal log-nya dari backup.
  const hCorrupted = {
    '2026-08-26': {
      workouts: [{
        id: 'w-same',
        status: 'completed',
        exercises: [{ id: 102, name: 'Lateral Raise' }],
        log: { 102: [{ w: 10, r: 12, done: true }] }
      }]
    }
  };
  const hBackup = {
    '2026-08-26': {
      workouts: [{
        id: 'w-same',
        status: 'completed',
        exercises: [{ id: 101, name: 'Incline Bench' }, { id: 102, name: 'Lateral Raise' }],
        log: {
          101: [{ w: 20, r: 10, done: true }],
          102: [{ w: 10, r: 12, done: true }]
        }
      }]
    }
  };
  const hRestored = mergeBackupIntoHistory(hCorrupted, hBackup);
  assert.equal(hRestored.sesiDitambal, 1, 'sesi yang kehilangan log harus ditambal');
  assert.ok(hRestored.next['2026-08-26'].workouts[0].log[101], 'log 101 yang hilang berhasil dipulihkan');
  assert.equal(hRestored.next['2026-08-26'].workouts[0].exercises.length, 2, 'latihan yang hilang berhasil dipulihkan');

  console.log('mergeBackupIntoHistory OK');
}

// ---- sessionsPendingSave: sesi lain yang sudah selesai ikut tersimpan ----
// Permintaan 23/08/2026: kalau dalam satu hari ada dua sesi dan yang pertama masih "Belum
// disimpan", menyimpan sesi kedua harus ikut menyimpannya. Alasannya bukan kenyamanan: sesi
// yang belum tersimpan hidup di _activeSession, dan _activeSession dibuang sebelum ditulis ke
// cloud — jadi sesi menggantung itu cuma ada di satu perangkat.
{
  const { isSessionFullyLogged, sessionsPendingSave } = await import('./historySync.js');

  const exA = [{ id: 'e1' }, { id: 'e2' }];
  const exB = [{ id: 'e3' }];
  const wA = { id: 'wA', status: 'planned' };
  const wB = { id: 'wB', status: 'planned' };
  const exercisesOf = (w) => (w.id === 'wA' ? exA : exB);
  const done = [{ done: true }, { done: true }];

  // 1. KASUS UTAMA: sesi A penuh & belum tersimpan -> ikut disimpan saat B disimpan.
  const logs = { 'e1-wA': done, 'e2-wA': done, 'e3-wB': done };
  assert.deepEqual(sessionsPendingSave([wA, wB], exercisesOf, logs, {}, ['wB']), ['wA']);

  // 2. Sesi yang setnya BELUM penuh tidak boleh ikut — user mungkin masih mengerjakannya.
  const separuh = { 'e1-wA': done, 'e2-wA': [{ done: false }], 'e3-wB': done };
  assert.deepEqual(sessionsPendingSave([wA, wB], exercisesOf, separuh, {}, ['wB']), []);

  // 3. Sesi yang sudah tersimpan tidak diproses ulang.
  assert.deepEqual(
    sessionsPendingSave([{ ...wA, status: 'completed' }, wB], exercisesOf, logs, {}, ['wB']), []);

  // 4. Latihan yang di-skip tidak menghalangi "penuh"; kalau SEMUA di-skip, bukan selesai.
  assert.equal(isSessionFullyLogged(wA, exA, { 'e1-wA': done }, { 'e2-wA': true }), true);
  assert.equal(isSessionFullyLogged(wA, exA, {}, { 'e1-wA': true, 'e2-wA': true }), false);

  // 5. Set yang ditandai skipped tidak dihitung selesai.
  assert.equal(isSessionFullyLogged(wB, exB, { 'e3-wB': [{ done: true, skipped: true }] }, {}), false);

  // 6. Kunci polos (riwayat lama tanpa sufiks sesi) tetap dikenali.
  assert.equal(isSessionFullyLogged(wB, exB, { e3: done }, {}), true);

  // 7. Set berbentuk objek ber-key angka (hasil bolak-balik penyimpanan) tetap terbaca.
  assert.equal(isSessionFullyLogged(wB, exB, { 'e3-wB': { 0: { done: true } } }, {}), true);

  // 8. Sesi tanpa latihan bukan "selesai" — jangan sampai sesi kosong ikut ditutup.
  assert.equal(isSessionFullyLogged(wB, [], {}, {}), false);
  assert.deepEqual(sessionsPendingSave(null, exercisesOf, {}, {}, []), []);

  console.log('sessionsPendingSave OK');
}

// ---- compactDayBioData: pemadatan bioData, sanitasi rekursi _manualFlags & pemangkasan log lama ----
{
  const { compactDayBioData } = await import('./historySync.js');

  const refDate = new Date('2026-10-07T12:00:00Z');

  // 1. Rekursi _manualFlags bersarang (bug DashboardTab lama) harus diratakan ke skalar bersih
  const nestedBio = {
    steps: 7500,
    heartRate: 72,
    visceralFat: null,
    musclePercent: null,
    _manualFlags: {
      steps: 7500,
      sleepLog: [{ time: '23:00', stage: 1 }], // array tidak boleh masuk manualFlags
      _manualFlags: {
        heartRate: 72,
        _manualFlags: {
          weight: 65.5,
          targetSnapshot: { bmr: 1500 }
        }
      }
    }
  };
  const compactedNested = compactDayBioData(nestedBio, '2026-10-06', { referenceDate: refDate });
  assert.equal(compactedNested.steps, 7500, 'ringkasan steps harus utuh');
  assert.equal(compactedNested.heartRate, 72, 'ringkasan heartRate harus utuh');
  assert.equal('visceralFat' in compactedNested, false, 'field null harus dibuang');
  assert.equal('musclePercent' in compactedNested, false, 'field null harus dibuang');
  assert.deepEqual(compactedNested._manualFlags, {
    steps: 7500,
    heartRate: 72,
    weight: 65.5
  }, '_manualFlags harus menjadi flat dan hanya berisi nilai skalar');

  // 2. Pemangkasan log intraday untuk tanggal lampau (> 30 hari)
  const oldBio = {
    steps: 10000,
    sleep: 480,
    sleepDeep: 90,
    heartRate: 68,
    restingHeartRate: 60,
    sleepLog: Array(100).fill({ time: '01:00', stage: 2 }),
    heartRateLog: Array(96).fill({ time: '01:00', value: 65 }),
    bloodPressureLog: [{ ts: 12345, sys: 120, dia: 80 }]
  };
  const compactedOld = compactDayBioData(oldBio, '2026-08-01', { referenceDate: refDate });
  assert.equal(compactedOld.steps, 10000, 'steps hari lama harus utuh');
  assert.equal(compactedOld.sleep, 480, 'ringkasan tidur hari lama harus utuh');
  assert.equal(compactedOld.sleepDeep, 90, 'ringkasan sleepDeep hari lama harus utuh');
  assert.equal(compactedOld.heartRate, 68, 'ringkasan nadi hari lama harus utuh');
  assert.equal(compactedOld.restingHeartRate, 60, 'restingHeartRate hari lama harus utuh');
  assert.equal(compactedOld.sleepLog, undefined, 'sleepLog hari lama (>30 hari) harus dipangkas');
  assert.equal(compactedOld.heartRateLog, undefined, 'heartRateLog hari lama (>30 hari) harus dipangkas');
  assert.equal(compactedOld.bloodPressureLog, undefined, 'bloodPressureLog hari lama (>30 hari) harus dipangkas');

  // 3. Log intraday untuk tanggal terkini (<= 30 hari) HARUS tetap dipertahankan untuk grafik/hypnogram
  const recentBio = {
    steps: 8200,
    sleep: 450,
    sleepLog: [{ time: '23:30', stage: 1 }],
    heartRateLog: [{ time: '08:00', value: 70 }]
  };
  const compactedRecent = compactDayBioData(recentBio, '2026-10-05', { referenceDate: refDate });
  assert.equal(compactedRecent.sleepLog.length, 1, 'sleepLog tanggal baru harus tetap ada');
  assert.equal(compactedRecent.heartRateLog.length, 1, 'heartRateLog tanggal baru harus tetap ada');

  // 4. Input kosong atau bukan objek ditangani dengan aman
  assert.equal(compactDayBioData(null), null);
  assert.equal(compactDayBioData(undefined), undefined);
  assert.deepEqual(compactDayBioData({}), {});

  console.log('compactDayBioData OK');
}

// ---- compactYearHistory: pemadatan tahunan otomatis jika mendekati batas 1 MiB ----
{
  const { compactYearHistory } = await import('./historySync.js');
  const refDate = new Date('2026-10-25T12:00:00Z');

  const historyFixture = {
    '2026-08-01': {
      bioData: {
        steps: 12000,
        heartRate: 70,
        heartRateLog: Array(96).fill({ time: '08:00', value: 70 }),
        sleepLog: Array(50).fill({ time: '23:00', stage: 1 })
      },
      workouts: []
    },
    '2026-10-24': {
      bioData: {
        steps: 8000,
        heartRate: 65,
        heartRateLog: [{ time: '08:00', value: 65 }]
      },
      workouts: []
    }
  };

  const { nextHistory, changedDates, totalBytes } = compactYearHistory(historyFixture, '2026', { referenceDate: refDate });

  assert.equal(changedDates.length, 1, 'Hanya tanggal lampau yang masuk changedDates');
  assert.equal(changedDates[0], '2026-08-01');
  assert.equal(nextHistory['2026-08-01'].bioData.steps, 12000, 'Ringkasan steps harus utuh');
  assert.equal(nextHistory['2026-08-01'].bioData.heartRate, 70, 'Ringkasan heartRate harus utuh');
  assert.equal(nextHistory['2026-08-01'].bioData.heartRateLog, undefined, 'heartRateLog tanggal lampau harus dipangkas');
  assert.equal(nextHistory['2026-08-01'].bioData.sleepLog, undefined, 'sleepLog tanggal lampau harus dipangkas');
  assert.equal(nextHistory['2026-10-24'].bioData.heartRateLog.length, 1, 'heartRateLog tanggal baru harus tetap ada');
  assert.ok(totalBytes > 0, 'totalBytes harus berupa angka positif');

  console.log('compactYearHistory OK');
}

// ---- compactExerciseSnapshot, buildBioDataWirePayload, buildServerCompactionPatch & formatCloudErrorToast ----
{
  const {
    compactExerciseSnapshot,
    compactWorkout,
    buildBioDataWirePayload,
    buildServerCompactionPatch,
    buildEmergencyYearCompactPatch,
    isDocSizeLimitError,
    formatCloudErrorToast,
    INTRADAY_BIO_LOG_KEYS,
  } = await import('./historySync.js');

  const DEL = { _methodName: 'deleteField' };
  const refDate = new Date('2026-11-25T10:00:00Z');

  // 1. compactExerciseSnapshot membuang instructions*, _* search index, dan media katalog, tapi ekstrak exerciseId
  const bloatedEx = {
    id: 1787191608519,
    name: 'Cable Crossover',
    target: ['Dada Tengah', 'Bahu Dpn'],
    equipment: 'Cable',
    type: 'weight',
    sets: 3,
    reps: 10,
    defaultWeight: 20,
    gifUrl: 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/Cable_Crossover/0.jpg',
    videoUrl: '/exercise-assets/edb-Cable_Crossover.mp4',
    thumbnailUrl: '/exercise-assets/edb-Cable_Crossover.webp',
    ytVideo: 'https://youtu.be/abc123',
    instructions: ['Langkah 1 panjang sekali'],
    instructions_id: ['Langkah 1 ID panjang sekali'],
    instructions_en: ['Long English step 1'],
    _allText: 'cable crossover dada tengah',
    _nameNorm: 'cable crossover',
    _searchScore: 14300,
    rm10Best: 52.3,
  };
  const slimEx = compactExerciseSnapshot(bloatedEx);
  assert.equal(slimEx.name, 'Cable Crossover');
  assert.equal(slimEx.exerciseId, 'Cable_Crossover', 'exerciseId wajib diekstrak dari gifUrl ExerciseDB');
  assert.equal('instructions' in slimEx, false);
  assert.equal('instructions_id' in slimEx, false);
  assert.equal('instructions_en' in slimEx, false);
  assert.equal('_allText' in slimEx, false);
  assert.equal('_searchScore' in slimEx, false);
  assert.equal('gifUrl' in slimEx, false);
  assert.equal('videoUrl' in slimEx, false);
  assert.equal('thumbnailUrl' in slimEx, false);
  assert.equal('ytVideo' in slimEx, false, 'ytVideo katalog tidak perlu diduplikasi di histori');

  // Latihan custom buatan user tetap mempertahankan ytVideo
  const customEx = compactExerciseSnapshot({
    id: 999, name: 'Latihan Customku', type: 'weight', isCustom: true, ytVideo: 'https://youtu.be/custom1',
    instructions: ['Buang saja'],
  });
  assert.equal(customEx.ytVideo, 'https://youtu.be/custom1', 'ytVideo latihan custom wajib dipertahankan');
  assert.equal('instructions' in customEx, false);

  // 2. buildBioDataWirePayload wajib mengirim deleteField() untuk log intraday tanggal lama
  const oldWire = buildBioDataWirePayload(
    { steps: 9500, sleep: 420, sleepLog: [{ time: '01:00', stage: 2 }], heartRateLog: [{ time: '08:00', value: 70 }] },
    '2026-09-10',
    DEL,
    { referenceDate: refDate }
  );
  assert.equal(oldWire.steps, 9500);
  assert.equal(oldWire.sleep, 420);
  for (const k of INTRADAY_BIO_LOG_KEYS) {
    assert.equal(oldWire[k], DEL, `tanggal lama wajib kirim deleteField() untuk ${k}`);
  }

  const recentWire = buildBioDataWirePayload(
    { steps: 8000, sleepLog: [{ time: '23:00', stage: 1 }] },
    '2026-11-24',
    DEL,
    { referenceDate: refDate }
  );
  assert.equal(recentWire.sleepLog.length, 1, 'tanggal baru tetap mempertahankan sleepLog');
  assert.notEqual(recentWire.heartRateLog, DEL, 'tanggal baru tidak boleh menghapus heartRateLog');

  // 2b. buildBioDataWirePayload meneruskan deleteField() untuk null eksplisit & _manualFlags null
  const nullFieldWire = buildBioDataWirePayload(
    { weight: null, steps: 5000, _manualFlags: null },
    '2026-11-24',
    DEL,
    { referenceDate: refDate }
  );
  assert.equal(nullFieldWire.weight, DEL, 'field null eksplisit wajib diubah ke deleteSentinel');
  assert.equal(nullFieldWire._manualFlags, DEL, '_manualFlags null wajib diubah ke deleteSentinel');

  const partialManualNullWire = buildBioDataWirePayload(
    { weight: 70, _manualFlags: { steps: null, sleep: true } },
    '2026-11-24',
    DEL,
    { referenceDate: refDate }
  );
  assert.equal(partialManualNullWire._manualFlags.steps, DEL, '_manualFlags[k] === null wajib jadi deleteSentinel');
  assert.equal(partialManualNullWire._manualFlags.sleep, true);

  // 3. buildServerCompactionPatch mendeteksi bloat mentah di Firestore & aman terhadap field Lomeal
  const rawServerDoc = {
    '2026-09-10': {
      bioData: {
        steps: 9000,
        nutritionCalories: null, // milik Lomeal, jangan dihapus
        visceralFat: null,       // milik Logym, boleh dibersihkan
        sleepLog: [{ time: '01:00', stage: 2 }],
        heartRateLog: [{ time: '08:00', value: 72 }],
      },
      workouts: {
        w1: {
          id: 'w1',
          duration: '45:00',
          log: { 'ex1-w1': [{ w: 20, r: 10, done: true }] },
          overriddenExercises: [bloatedEx],
        },
      },
    },
    '2026-11-24': {
      bioData: {
        steps: 7000,
        sleepLog: [{ time: '23:30', stage: 1 }],
      },
      workouts: {
        w2: {
          id: 'w2',
          overriddenExercises: [slimEx],
        },
      },
    },
  };
  const { patch, affectedDates, staleBioDates, bloatedWorkoutDates } = buildServerCompactionPatch(
    rawServerDoc,
    DEL,
    { referenceDate: refDate }
  );
  assert.deepEqual(affectedDates, ['2026-09-10'], 'Hanya tanggal yang masih bloat di server yang di-patch');
  assert.deepEqual(staleBioDates, ['2026-09-10']);
  assert.deepEqual(bloatedWorkoutDates, ['2026-09-10']);
  assert.equal(patch['2026-09-10'].bioData.sleepLog, DEL);
  assert.equal(patch['2026-09-10'].bioData.heartRateLog, DEL);
  assert.equal(patch['2026-09-10'].bioData.visceralFat, DEL);
  assert.equal('nutritionCalories' in patch['2026-09-10'].bioData, false, 'Field milik Lomeal tidak boleh disentuh');
  assert.equal('steps' in patch['2026-09-10'].bioData, false, 'Field ringkasan steps tidak perlu ditimpa');
  assert.equal(patch['2026-09-10'].workouts.w1.overriddenExercises[0].exerciseId, 'Cable_Crossover');
  assert.equal('instructions_en' in patch['2026-09-10'].workouts.w1.overriddenExercises[0], false);
  assert.equal('log' in patch['2026-09-10'].workouts.w1, false, 'Patch workout hanya boleh menyentuh array latihan');

  // Dokumen yang sudah rapi tidak memicu patch lagi (anti infinite loop)
  const cleanServerDoc = {
    '2026-09-10': {
      bioData: { steps: 9000 },
      workouts: { w1: { id: 'w1', overriddenExercises: [slimEx] } },
    },
  };
  const cleanRes = buildServerCompactionPatch(cleanServerDoc, DEL, { referenceDate: refDate });
  assert.equal(cleanRes.affectedDates.length, 0, 'Server yang sudah bersih harus mengembalikan 0 patch');

  // 4. Emergency patch & deteksi error 1 MiB
  const realFirestoreErr =
    "Document 'projects/hexa-life/databases/(default)/documents/logym_users/BO4Z3jCaRsXunLhVGZXkb1IC2Ss1/history_years/2026' cannot be written because its size (1,061,772 bytes) exceeds the maximum allowed size of 1,048,576 bytes.";
  assert.equal(isDocSizeLimitError(realFirestoreErr), true, 'Harus mengenali error batas 1 MiB Firestore');
  assert.equal(isDocSizeLimitError('Network offline'), false);

  const emergPatch = buildEmergencyYearCompactPatch(
    {
      '2026-09-10': { bioData: { steps: 9000 }, workouts: [{ id: 'w1', overriddenExercises: [bloatedEx] }] },
      '2026-11-24': { bioData: { steps: 7000 }, workouts: [] },
    },
    '2026',
    DEL,
    { maxLogAgeDays: 7, referenceDate: refDate }
  );
  assert.equal(emergPatch['2026-09-10'].bioData.sleepLog, DEL);
  assert.equal(emergPatch['2026-09-10'].workouts.w1.overriddenExercises[0].name, 'Cable Crossover');
  assert.equal('2026-11-24' in emergPatch, false, 'Tanggal baru tanpa workout tidak disentuh patch darurat');

  // 5. formatCloudErrorToast: ringkas, manusiawi, tidak membocorkan path internal / angka byte mentah
  const sizeToast = formatCloudErrorToast(realFirestoreErr);
  assert.equal(sizeToast.tone, 'warning');
  assert.ok(!sizeToast.message.includes('projects/hexa-life'), 'Toast tidak boleh membocorkan path Firestore');
  assert.ok(!sizeToast.message.includes('1,061,772'), 'Toast tidak boleh menampilkan angka byte mentah');
  assert.ok(sizeToast.autoDismissMs > 0);

  const netToast = formatCloudErrorToast('Koneksi ke cloud bermasalah: Failed to fetch');
  assert.equal(netToast.tone, 'warning');
  assert.ok(!netToast.message.includes('Failed to fetch'));

  const holdToast = formatCloudErrorToast('Server mengirim penghapusan 12 tanggal sekaligus — ditahan');
  assert.equal(holdToast.autoDismissMs, 0, 'Penahanan hapus massal tidak boleh auto-dismiss');

  assert.equal(compactWorkout({ id: 'w0', overriddenExercises: [slimEx] }).overriddenExercises[0].name, 'Cable Crossover');
  console.log('compaction, self-heal & toast formatting OK');
}

// ---- Active session deduplication, completion guard & celebrated 10RM persistence ----
{
  const {
    sessionContentFingerprint,
    isSessionAlreadyCompleted,
    shouldRestoreRemoteSession,
    readCelebrated10RM,
    writeCelebrated10RM,
  } = await import('./historySync.js');

  // 1. sessionContentFingerprint harus stabil terhadap urutan key objek
  const fpA = sessionContentFingerprint({
    exerciseLogs: { '101-w1': [{ w: 40, r: 10, done: true }] },
    skippedExercises: { '102-w1': true },
    extraExercises: [],
  });
  const fpB = sessionContentFingerprint({
    extraExercises: [],
    skippedExercises: { '102-w1': true },
    exerciseLogs: { '101-w1': [{ done: true, r: 10, w: 40 }] },
  });
  assert.equal(fpA, fpB, 'fingerprint sesi harus stabil terhadap urutan key');

  // 2. isSessionAlreadyCompleted mendeteksi sesi yang sudah tersimpan di workouts completed
  const completedDay = {
    workouts: [
      {
        id: 'w1',
        status: 'completed',
        log: { '101-w1': [{ w: 40, r: 10, done: true }] },
        skipped: { '102-w1': true },
      },
    ],
  };
  assert.equal(
    isSessionAlreadyCompleted(
      { exerciseLogs: { '101-w1': [{ done: true, r: 10, w: 40 }] }, skippedExercises: { '102-w1': true }, extraExercises: [] },
      completedDay
    ),
    true,
    'sesi yang seluruh log/skipnya sudah tersimpan completed harus terdeteksi selesai'
  );
  assert.equal(
    isSessionAlreadyCompleted(
      { exerciseLogs: { '101-w1': [{ done: true, r: 12, w: 40 }] }, skippedExercises: {}, extraExercises: [] },
      completedDay
    ),
    false,
    'sesi dengan set berbeda dari versi completed harus dianggap masih aktif'
  );
  assert.equal(
    isSessionAlreadyCompleted(
      { exerciseLogs: { '101-w1': [{ w: 40, r: 10, done: true }] }, extraExercises: [{ id: 999 }] },
      completedDay
    ),
    false,
    'extraExercises aktif tidak boleh dianggap sudah selesai'
  );
  assert.equal(
    isSessionAlreadyCompleted(
      { exerciseLogs: { '101-w1': [{ w: 40, r: 10, done: true }] } },
      { workouts: [{ id: 'w1', status: 'planned', log: { '101-w1': [{ w: 40, r: 10, done: true }] } }] }
    ),
    false,
    'workout belum completed tidak boleh menghentikan active_sessions'
  );

  // 3. shouldRestoreRemoteSession menolak ping-pong identik, sesi sudah selesai, atau bobot lebih kecil
  const bobot = (p) => Object.values(p?.exerciseLogs || {}).reduce((n, sets) => n + Object.values(sets || {}).filter(s => s?.done).length, 0);
  const logOne = { exerciseLogs: { '101-w1': [{ w: 10, r: 12, done: true }] }, skippedExercises: {}, extraExercises: [] };
  const logTwo = { exerciseLogs: { '101-w1': [{ w: 10, r: 12, done: true }, { w: 10, r: 12, done: true }] }, skippedExercises: {}, extraExercises: [] };

  assert.equal(
    shouldRestoreRemoteSession({ _p: logOne, _bobot: 1, savedAt: 2000 }, logOne, 1000, {}, bobot),
    false,
    'isi identik antara lokal dan remote tidak boleh memicu restore toast berulang'
  );
  assert.equal(
    shouldRestoreRemoteSession(
      { _p: { exerciseLogs: { '101-w1': [{ w: 40, r: 10, done: true }] }, skippedExercises: { '102-w1': true }, extraExercises: [] }, _bobot: 1, savedAt: 9999 },
      null,
      0,
      completedDay,
      bobot
    ),
    false,
    'sesi remote yang sudah completed di history tidak boleh direstore ulang'
  );
  assert.equal(
    shouldRestoreRemoteSession({ _p: logOne, _bobot: 1, savedAt: 9999 }, logTwo, 1000, {}, bobot),
    false,
    'sesi remote dengan bobot lebih sedikit tidak boleh mengalahkan lokal'
  );
  assert.equal(
    shouldRestoreRemoteSession({ _p: logTwo, _bobot: 2, savedAt: 2000 }, logOne, 5000, {}, bobot),
    true,
    'sesi remote yang benar-benar lebih berisi dan berbeda harus diterima'
  );

  // 4. readCelebrated10RM & writeCelebrated10RM persistensi dan rollover tanggal
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  try {
    assert.equal(readCelebrated10RM(104, '2026-12-13'), 0);
    writeCelebrated10RM(104, 10.5, '2026-12-13');
    assert.equal(readCelebrated10RM(104, '2026-12-13'), 10.5);
    writeCelebrated10RM(104, 9.0, '2026-12-13');
    assert.equal(readCelebrated10RM(104, '2026-12-13'), 10.5, 'nilai lebih rendah tidak boleh menurunkan rekor');
    assert.equal(readCelebrated10RM(104, '2026-12-14'), 0, 'rollover hari baru harus reset otomatis');
  } finally {
    delete globalThis.localStorage;
  }

  console.log('activeSession & celebrated10RM OK');
}

// ---- Cross-device workout merge even when bioData has unsaved local diff ----
{
  // 1. Lokal punya diff bioData (targetCalories) dengan workouts kosong [] == baseline,
  //    lalu server mengirim workout 'completed' dari HP → wajib tergabung ke next.workouts!
  const prevBioDirty = {
    '2026-12-13': { bioData: { targetCalories: 2300 }, workouts: [] },
  };
  const baseEmptyWorkouts = {
    '2026-12-13': dayFingerprint({ bioData: { targetCalories: 2000 }, workouts: [] }),
  };
  const serverWithPhoneWorkout = {
    '2026-12-13': {
      bioData: { targetCalories: 2000 },
      workouts: {
        'prog-legs': { id: 'prog-legs', status: 'completed', duration: '45:00', _i: 0 },
      },
    },
  };
  const mergedNew = reconcileHistory(prevBioDirty, serverWithPhoneWorkout, baseEmptyWorkouts, '2026');
  assert.equal(mergedNew.next['2026-12-13'].workouts.length, 1, 'workout completed dari HP harus masuk walau bioData lokal dirty');
  assert.equal(mergedNew.next['2026-12-13'].workouts[0].id, 'prog-legs');
  assert.equal(mergedNew.next['2026-12-13'].bioData.targetCalories, 2300, 'bioData lokal harus tetap terjaga');
  assert.deepEqual(mergedNew.kept, ['2026-12-13']);
  assert.equal(mergedNew.baseline['2026-12-13'], baseEmptyWorkouts['2026-12-13'], 'baseline tidak bergeser agar bioData tetap terkirim');

  // 2. Lokal punya workout planned (status != completed) + bioData dirty, server mengirim versi completed
  const prevPlanned = {
    '2026-12-13': {
      bioData: { steps: 5000 },
      workouts: [{ id: 'prog-legs', status: 'planned' }],
    },
  };
  const basePlanned = {
    '2026-12-13': dayFingerprint({
      bioData: { steps: 1000 },
      workouts: [{ id: 'prog-legs', status: 'planned' }],
    }),
  };
  const mergedUpgrade = reconcileHistory(prevPlanned, serverWithPhoneWorkout, basePlanned, '2026');
  assert.equal(mergedUpgrade.next['2026-12-13'].workouts[0].status, 'completed', 'status workout dari HP harus upgrade planned ke completed');
  assert.equal(mergedUpgrade.next['2026-12-13'].bioData.steps, 5000);

  // 3. Saat PWA menambah Ekstra (hasUnsavedLocal = true), steps/sleep/hrv non-manual dan deletedProjected
  //    dari HP tetap digabungkan, sementara field bertanda _manualFlags tidak ditimpa.
  const prevPwaWithExtra = {
    '2026-12-13': {
      bioData: {
        steps: 3000,
        weight: 79.8,
        _manualFlags: { steps: 3000 }, // steps sengaja dikunci manual -> tidak boleh ditimpa server
        targetCalories: 2300,
      },
      workouts: [{ id: 'adhoc_pwa', programId: 'adhoc', status: 'planned' }],
    },
  };
  const baseBeforeExtra = {
    '2026-12-13': dayFingerprint({
      bioData: { steps: 1000, targetCalories: 2000 },
      workouts: [],
    }),
  };
  const serverFromApk = {
    '2026-12-13': {
      bioData: { steps: 8500, sleep: 7.2, hrv: 58, targetCalories: 2000 },
      deletedProjected: { 'prog-push': true },
      workouts: {},
    },
  };
  const mergedBio = reconcileHistory(prevPwaWithExtra, serverFromApk, baseBeforeExtra, '2026');
  assert.equal(mergedBio.next['2026-12-13'].bioData.steps, 3000, 'field bertanda manual tidak boleh ditimpa HC server');
  assert.equal(mergedBio.next['2026-12-13'].bioData.sleep, 7.2, 'sleep HC dari APK harus ikut masuk');
  assert.equal(mergedBio.next['2026-12-13'].bioData.hrv, 58, 'hrv HC dari APK harus ikut masuk');
  assert.equal(mergedBio.next['2026-12-13'].deletedProjected['prog-push'], true, 'deletedProjected dari APK harus ter-union');

  // 4. Steps non-manual lokal (lebih kecil) otomatis ter-upgrade ke steps server yang lebih tinggi
  const prevLowerSteps = {
    '2026-12-13': {
      bioData: { steps: 2100, targetCalories: 2300 },
      workouts: [{ id: 'adhoc_pwa', programId: 'adhoc', status: 'planned' }],
    },
  };
  const mergedSteps = reconcileHistory(prevLowerSteps, serverFromApk, baseBeforeExtra, '2026');
  assert.equal(mergedSteps.next['2026-12-13'].bioData.steps, 8500, 'steps HC non-manual harus upgrade ke nilai APK yang lebih tinggi');

  console.log('reconcileHistory bioDirty workout merge OK');
}

// Regresi Insiden 19: React 18 automatic batching × seedMainIfUnset
{
  const baselineRef = { current: null };
  const defaultPrograms = [{ id: 'prog-1', name: 'Upper 1' }];
  const serverPrograms = [{ id: 'custom-1', name: 'Push Pull Legs', _undef: undefined }];

  // Tangkap snapshot baseline sebelum updater state ter-flush
  const prevBaselineSnapshot = { ...(baselineRef.current || {}) };
  // Simulasikan kode lama yang sempat mengubah baselineRef.current sebelum React menjalankan updater
  baselineRef.current = { programs: JSON.stringify(cleanFirestoreData(serverPrograms)) };

  assert.equal(
    canTakeMainServerField(defaultPrograms, prevBaselineSnapshot.programs),
    true,
    'Fresh login dengan baseline sebelumnya undefined wajib menerima data server meski baselineRef telah dimutasi'
  );

  const serverV1Str = JSON.stringify(cleanFirestoreData(serverPrograms));
  assert.equal(
    canTakeMainServerField(serverPrograms, serverV1Str),
    true,
    'Snapshot berikutnya wajib menerima server jika state lokal masih sama dengan baseline sebelumnya (termasuk field undefined)'
  );

  const localEdited = [{ id: 'custom-1', name: 'Edited Locally' }];
  assert.equal(
    canTakeMainServerField(localEdited, serverV1Str),
    false,
    'State lokal yang benar-benar diedit user tidak boleh ditimpa snapshot server'
  );
  console.log('canTakeMainServerField React 18 batching OK');
}
