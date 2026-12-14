#!/usr/bin/env node
// ============================================================================
// LOGYM — Automated Sync & Anti-Regression Invariant Audit
// Menjaga invarian Insiden 13–17 (AUDIT.md) agar bug sinkronisasi PWA <-> APK,
// popup 10RM berulang, extra exercise, & duplikat Health Connect tidak pernah kambuh.
// Jalankan: node tools/audit-sync-invariants.mjs
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const failures = [];
const passes = [];
const check = (cond, name, detail) => {
  if (cond) passes.push(`[PASS] ${name}`);
  else failures.push(`[FAIL] ${name}: ${detail}`);
};

const appSrc = read('src/App.jsx');
const hcSrc = read('src/utils/healthConnect.js');
const cardSrc = read('src/components/ExerciseCard.jsx');
const immSrc = read('src/components/ImmersiveWorkout.jsx');
const workoutTabSrc = read('src/pages/WorkoutTab.jsx');

// 1. Insiden 13: unsubscribeHistory tidak boleh menyentuh lomealSync / lomealToday / lomealTargets
const histListenerMatch = appSrc.match(/unsubscribeHistory\s*=\s*onSnapshot\([\s\S]*?\n\s*\}\);\n\n\s*const prevYear/);
check(
  Boolean(histListenerMatch),
  'App.jsx unsubscribeHistory block found',
  'Struktur listener unsubscribeHistory berubah — periksa ulang bloknya.'
);
if (histListenerMatch) {
  const histBlock = histListenerMatch[0];
  check(
    !/lomealSync|setLomealToday|setLomealTargets/.test(histBlock),
    'Insiden 13: unsubscribeHistory isolated from lomealSync',
    'unsubscribeHistory mengandung pembacaan/setter lomealSync yang memicu loop ping-pong 1899 <-> 1933.'
  );
  check(
    /docSnap\.metadata\.fromCache\s*\?\s*null\s*:\s*docSnap\.id/.test(histBlock),
    'Insiden 17: fromCache snapshots cannot delete dates',
    'reconcileHistory di unsubscribeHistory harus menerima `docSnap.metadata.fromCache ? null : docSnap.id`.'
  );
}

// 2. Insiden 13: getLogymSyncKey pakai stableStringify, bukan JSON.stringify
const syncKeyMatch = appSrc.match(/const getLogymSyncKey\s*=\s*\([^)]*\)\s*=>\s*\{[\s\S]*?\n\s*\};/);
check(
  Boolean(syncKeyMatch && syncKeyMatch[0].includes('stableStringify') && !syncKeyMatch[0].includes('JSON.stringify')),
  'Insiden 13: getLogymSyncKey uses stableStringify',
  'getLogymSyncKey wajib memakai stableStringify agar urutan key tidak memicu tulis berulang.'
);

// 3. Insiden 13/17: Guard server terpisah antara mainDocRef dan historyDocRef + gating hasSyncedHistory
check(
  appSrc.includes('isUpdatingMainFromServerRef') &&
    appSrc.includes('isUpdatingHistoryFromServerRef') &&
    !/\bisUpdatingFromServer\b/.test(appSrc),
  'Insiden 13/17: Separate main vs history server guards',
  'Guard main dan history harus dipisah (`isUpdatingMainFromServerRef` vs `isUpdatingHistoryFromServerRef`).'
);
check(
  appSrc.includes('const [hasSyncedHistory, setHasSyncedHistory] = useState(false)') &&
    appSrc.includes('!isDataLoaded || !hasSyncedHistory'),
  'Insiden 17: Background history mutations wait for hasSyncedHistory',
  'Efek latar belakang yang memutasi history harus menunggu `hasSyncedHistory` (bukan sekadar cache).'
);
const hasSyncedDeclIdx = appSrc.indexOf('const [hasSyncedHistory, setHasSyncedHistory] = useState(false)');
const hasSyncedFirstUseIdx = appSrc.indexOf('!hasSyncedHistory');
check(
  hasSyncedDeclIdx !== -1 && hasSyncedFirstUseIdx !== -1 && hasSyncedDeclIdx < hasSyncedFirstUseIdx,
  'Insiden 17: hasSyncedHistory declared before first use (no TDZ crash)',
  'Deklarasi `const [hasSyncedHistory, setHasSyncedHistory]` harus berada di atas seluruh `useEffect` yang membacanya.'
);
check(
  appSrc.includes('markMainBaseline('),
  'Insiden 17: mainBaselineRef seeded from server snapshot',
  'unsubscribeMain wajib men-seed mainBaselineRef lewat markMainBaseline agar boot tidak menulis ulang.'
);

// 4. Insiden 14: active_sessions anti-echo + selebrasi 10RM persisten & butuh interaksi set
check(
  appSrc.includes('shouldRestoreRemoteSession(') && appSrc.includes('isSessionAlreadyCompleted('),
  'Insiden 14: Active session restore & completion guards active',
  'App.jsx harus memakai `shouldRestoreRemoteSession` dan `isSessionAlreadyCompleted`.'
);
for (const [label, src] of [
  ['ExerciseCard.jsx', cardSrc],
  ['ImmersiveWorkout.jsx', immSrc],
]) {
  check(
    src.includes('readCelebrated10RM') && src.includes('writeCelebrated10RM') && src.includes('lastUserSetCheckAtRef'),
    `Insiden 14: ${label} guards 10RM celebration`,
    `${label} wajib memakai readCelebrated10RM, writeCelebrated10RM, dan lastUserSetCheckAtRef.`
  );
}

// 5. Insiden 15: Latihan Ekstra tidak boleh tersaring oleh program reguler
check(
  workoutTabSrc.includes('filterDisplayExtraExercises') && !workoutTabSrc.includes('activeProgramExIds'),
  'Insiden 15: WorkoutTab uses filterDisplayExtraExercises without activeProgramExIds',
  'WorkoutTab.jsx wajib memakai filterDisplayExtraExercises dan tidak menyaring latihan ekstra dengan activeProgramExIds.'
);
check(
  appSrc.includes('upsertPlannedAdhocExercise') && appSrc.includes('removePlannedAdhocExercise'),
  'Insiden 15: Extra exercises sync as planned adhoc workouts',
  'App.jsx wajib memakai upsertPlannedAdhocExercise & removePlannedAdhocExercise.'
);

// 6. Insiden 16: Deteksi bentrok Health Connect mendukung startTime/endTime & pruning
const conflictMatch = hcSrc.match(/export const isWorkoutConflict\s*=\s*[\s\S]*?\n\};/);
check(
  Boolean(conflictMatch && conflictMatch[0].includes('getWorkoutTimeRange') && !conflictMatch[0].includes('!externalWorkout?.startDate')),
  'Insiden 16: isWorkoutConflict supports startTime/endTime via getWorkoutTimeRange',
  'isWorkoutConflict wajib memakai getWorkoutTimeRange (tidak boleh bergantung pada startDate saja).'
);
check(
  hcSrc.includes('export const pruneConflictingExternalWorkouts') && appSrc.includes('pruneConflictingExternalWorkouts('),
  'Insiden 16: pruneConflictingExternalWorkouts wired into App.jsx',
  'pruneConflictingExternalWorkouts wajib diekspor dan dipanggil di App.jsx.'
);

// 7. Insiden 19: main snapshot uses immutable prevBaselineSnapshot / applyServerField without seedMainIfUnset
check(
  appSrc.includes('prevBaselineSnapshot') &&
    appSrc.includes('applyServerField(') &&
    !appSrc.includes('seedMainIfUnset') &&
    appSrc.includes('!hasSyncedMainRef.current || !mainBaselineRef.current'),
  'Insiden 19: main snapshot uses immutable prevBaselineSnapshot / applyServerField without seedMainIfUnset',
  'unsubscribeMain wajib membaca snapshot baseline immutabel (prevBaselineSnapshot) via applyServerField dan attemptSave wajib mengecek !mainBaselineRef.current.'
);

passes.forEach((p) => console.log(p));
if (failures.length > 0) {
  console.error('\nSync Invariant Audit GAGAL:');
  failures.forEach((f) => console.error(f));
  process.exit(1);
}
console.log(`\nSync Invariant Audit OK — ${passes.length} invariants verified.`);
