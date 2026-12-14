import test from 'node:test';
import assert from 'node:assert/strict';
import {
  needsPersonalContext,
  summarizeHealthAndRecovery,
  buildSystemPrompt,
  detectPlateaus
} from './aiAgent.js';
import {
  pickRelevantExercises
} from './exerciseDbApi.js';

test('needsPersonalContext detects health, nutrition, sleep, and exercise queries', () => {
  // Sleep & Recovery
  assert.equal(needsPersonalContext('semalam aku tidur cuma 5 jam'), true);
  assert.equal(needsPersonalContext('gimana kesiapan dan readiness aku hari ini?'), true);
  assert.equal(needsPersonalContext('aku lagi capek dan lelah banget'), true);

  // Calories & Nutrition
  assert.equal(needsPersonalContext('kalori makananku hari ini udah berapa?'), true);
  assert.equal(needsPersonalContext('asupan protein hari ini udah cukup belum?'), true);
  assert.equal(needsPersonalContext('berapa target defisit kalori saya?'), true);
  assert.equal(needsPersonalContext('air minum ku udah berapa ml?'), true);

  // Exercise & Database
  assert.equal(needsPersonalContext('Ab Crunch ada atau ga di database?'), true);
  assert.equal(needsPersonalContext('apakah ada gerakan crunch di katalog?'), true);
  assert.equal(needsPersonalContext('ada alternatif buat bench press gak?'), true);

  // Trivial or pure generic should not pull heavy data
  assert.equal(needsPersonalContext('halo'), false);
  assert.equal(needsPersonalContext('makasih coach'), false);
  assert.equal(needsPersonalContext('apa itu deload'), false);
});

test('summarizeHealthAndRecovery produces compact, informative summary', () => {
  const todayStr = new Date().toLocaleDateString('en-CA');
  const mockHistory = {
    [todayStr]: {
      bioData: {
        weight: 70,
        height: 175,
        bmi: 22.9,
        bmiStatus: 'Normal',
        bodyFat: 15,
        musclePercent: 45,
        bmr: 1650,
        sleep: 7.5,
        sleepDeep: 1.5,
        sleepRem: 1.8,
        restingHeartRate: 58,
        hrv: 65,
        nutritionCalories: 2100,
        protein: 140,
        carbs: 220,
        fat: 65,
        activityCalories: 500,
        waterIntake: 2500,
        steps: 8500,
        activeMinutes: 45,
        bloodPressure: '120/80',
        oxygenSaturation: 98
      }
    }
  };

  const mockUserProfile = { weight: 70, height: 175, goal: 'Muscle Gain' };
  const mockReadiness = { score: 88, status: 'optimal', message: 'Kondisi prima' };
  const mockActivityTargets = { steps: 10000, dailyActiveMinutes: 30, sleep: 8 };

  const summary = summarizeHealthAndRecovery(mockHistory, mockUserProfile, null, null, mockReadiness, mockActivityTargets);

  assert.ok(summary.includes('Weight: 70kg'));
  assert.ok(summary.includes('BMI: 22.9'));
  assert.ok(summary.includes('Last night: 7.5h (Deep: 1.5h, REM: 1.8h)'));
  assert.ok(summary.includes('Readiness: 88/100 (optimal - Kondisi prima)'));
  assert.ok(summary.includes('RHR: 58 bpm'));
  assert.ok(summary.includes('Eaten: 2100 kcal (P: 140g, C: 220g, F: 65g)'));
  assert.ok(summary.includes('Burned: ~2150 kcal'));
  assert.ok(summary.includes('Water: 2500ml'));
  assert.ok(summary.includes('Steps: 8500 / 10000'));
  assert.ok(summary.includes('Active: 45 / 30 min'));
  assert.ok(summary.includes('BP: 120/80'));
});

test('summarizeHealthAndRecovery handles empty or null data safely', () => {
  const summaryEmpty = summarizeHealthAndRecovery({}, null);
  assert.equal(typeof summaryEmpty, 'string');

  const summaryProfileOnly = summarizeHealthAndRecovery({}, { weight: 65, height: 170 });
  assert.ok(summaryProfileOnly.includes('Weight: 65kg'));
});

test('pickRelevantExercises finds Ab Crunch and variations in exercise catalog', () => {
  const mockDb = [
    { name: 'Ab Crunch Machine', target: ['Core'], equipment: 'Machine' },
    { name: 'Cable Crunch', target: ['Core'], equipment: 'Cable' },
    { name: 'Crunches', target: ['Core'], equipment: 'Body Weight' },
    { name: 'Dumbbell Bench Press', target: ['Dada Tengah'], equipment: 'Dumbbell' },
    { name: 'Barbell Squat', target: ['Quads'], equipment: 'Barbell' },
    { name: 'Lat Pulldown', target: ['Lats'], equipment: 'Cable' }
  ];

  // Search "Ab Crunch"
  const abCrunchResults = pickRelevantExercises('Ab Crunch ada atau ga di database', mockDb);
  assert.ok(abCrunchResults.length > 0);
  assert.equal(abCrunchResults[0].name, 'Ab Crunch Machine');

  // Search "latihan dada dumbbell"
  const chestDbResults = pickRelevantExercises('latihan dada dumbbell apa yang bagus?', mockDb);
  assert.ok(chestDbResults.length > 0);
  assert.equal(chestDbResults[0].name, 'Dumbbell Bench Press');

  // Search "squat"
  const squatResults = pickRelevantExercises('cara squat yang benar', mockDb);
  assert.ok(squatResults.length > 0);
  assert.equal(squatResults[0].name, 'Barbell Squat');

  // Unrelated question
  const unrelatedResults = pickRelevantExercises('selamat pagi coach apa kabar', mockDb);
  assert.equal(unrelatedResults.length, 0);
});

test('buildSystemPrompt includes health and exercise database guidance', () => {
  const prompt = buildSystemPrompt(
    { goal: 'Fat Loss', experience: 'Intermediate' },
    'Bench Press (Dada Tengah, Barbell)',
    'Recent sessions: 2026-08-20',
    '[Daily Health Context] Sleep: 7.5h | Eaten: 2000kcal',
    'Plan "Push Pull Legs"',
    'santai',
    '',
    [],
    '',
    '',
    'Ab Crunch Machine (Core, Machine)'
  );

  assert.ok(prompt.includes('Coach Logy'));
  assert.ok(prompt.includes('[Daily Health Context]'));
  assert.ok(prompt.includes('Ab Crunch Machine'));
  assert.ok(prompt.includes('Exercise Database Guidance'));
});

test('summarizeHealthAndRecovery reads same-day lomealToday.kcal and text sleep duration', () => {
  const todayStr = new Date().toLocaleDateString('en-CA');
  const summary = summarizeHealthAndRecovery(
    { [todayStr]: { bioData: { sleep: '7h 30m', weight: 70, bmr: 1600, activityCalories: 300 } } },
    { weight: 70, height: 175 },
    { ymd: todayStr, kcal: 1950, protein: 120, carbs: 180, fat: 55 }
  );
  assert.ok(summary.includes('Last night: 7.5h'));
  assert.ok(summary.includes('Eaten: 1950 kcal'));

  // Stale lomealToday from yesterday must not override today
  const staleSummary = summarizeHealthAndRecovery(
    { [todayStr]: { bioData: { sleep: '6h 15m', nutritionCalories: 1400 } } },
    { weight: 70, height: 175 },
    { ymd: '2020-01-01', kcal: 9999 }
  );
  assert.ok(staleSummary.includes('Last night: 6.25h'));
  assert.ok(staleSummary.includes('Eaten: 1400 kcal'));
});

test('detectPlateaus detects chronological stagnant streak only when active recently', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const iso = (daysAgo) => new Date(Date.now() - daysAgo * dayMs).toLocaleDateString('en-CA');
  const mockHist = {
    [iso(15)]: { workouts: [{ id: 'w3', status: 'completed', log: { e1: [{ w: 80, r: 8, exerciseName: 'Bench Press' }] } }] },
    [iso(8)]:  { workouts: [{ id: 'w2', status: 'completed', log: { e1: [{ w: 80, r: 8, exerciseName: 'Bench Press' }] } }] },
    [iso(1)]:  { workouts: [{ id: 'w1', status: 'completed', log: { e1: [{ w: 80, r: 8, exerciseName: 'Bench Press' }] } }] },
    // Progressing lift should NOT be flagged
    [iso(15) + ' ']: null,
  };
  delete mockHist[iso(15) + ' '];
  mockHist[iso(14)] = {
    workouts: [{ id: 'w4', status: 'completed', log: { e2: [{ w: 100, r: 8, exerciseName: 'Barbell Squat' }] } }]
  };
  mockHist[iso(7)] = {
    workouts: [{ id: 'w5', status: 'completed', log: { e2: [{ w: 105, r: 8, exerciseName: 'Barbell Squat' }] } }]
  };
  mockHist[iso(0)] = {
    workouts: [{ id: 'w6', status: 'completed', log: { e2: [{ w: 110, r: 8, exerciseName: 'Barbell Squat' }] } }]
  };
  // Old stale plateau (>1 week ago) should NOT be flagged
  mockHist[iso(50)] = { workouts: [{ id: 'w7', status: 'completed', log: { e3: [{ w: 40, r: 10, exerciseName: 'Old Curl' }] } }] };
  mockHist[iso(43)] = { workouts: [{ id: 'w8', status: 'completed', log: { e3: [{ w: 40, r: 10, exerciseName: 'Old Curl' }] } }] };
  mockHist[iso(36)] = { workouts: [{ id: 'w9', status: 'completed', log: { e3: [{ w: 40, r: 10, exerciseName: 'Old Curl' }] } }] };

  const res = detectPlateaus(mockHist, 3, 5);
  assert.equal(res.length, 1);
  assert.equal(res[0].name, 'Bench Press');
  assert.equal(res[0].weeks, 3);
  assert.equal(res[0].maxWeight, 80);
});
