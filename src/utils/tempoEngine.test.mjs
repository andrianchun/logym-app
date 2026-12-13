// Unit test TempoEngine & resolveExercise3DConfig.
// Jalankan: node src/utils/tempoEngine.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  easeInOutSine,
  easeOutCubic,
  normalizeTempo,
  formatTempoString,
  computeTempoFrame,
  resolveExercise3DConfig,
} from './tempoEngine.js';

const configData = JSON.parse(
  fs.readFileSync(new URL('../data/exercise3dConfig.json', import.meta.url), 'utf8')
);

// 1. Easing boundaries & monotonicity
assert.equal(easeInOutSine(0), 0);
assert.ok(Math.abs(easeInOutSine(1) - 1) < 1e-9);
assert.ok(easeInOutSine(0.5) > easeInOutSine(0.25));
assert.equal(easeOutCubic(0), 0);
assert.equal(easeOutCubic(1), 1);
assert.ok(easeOutCubic(0.5) > 0.5);

// 2. Tempo normalization & formatting
assert.deepEqual(normalizeTempo([3, 1, 1, 0]), [3, 1, 1, 0]);
assert.deepEqual(normalizeTempo([0, 0, 0, 0]), [2, 0, 2, 0]);
assert.equal(formatTempoString([3, 1, 1, 0]), '3-1-1-0');

// 3. 4-phase timeline for [3, 1, 1, 0] with peakRatio 0.52, clipDuration 2.0 (cycle = 5s)
const fEccStart = computeTempoFrame({ elapsedSec: 0, tempo: [3, 1, 1, 0], peakRatio: 0.52, clipDuration: 2.0 });
assert.equal(fEccStart.phase, 'eccentric');
assert.equal(fEccStart.repProgress, 0);
assert.equal(fEccStart.actionTime, 0);

const fEccMid = computeTempoFrame({ elapsedSec: 1.5, tempo: [3, 1, 1, 0], peakRatio: 0.52, clipDuration: 2.0 });
assert.equal(fEccMid.phase, 'eccentric');
assert.ok(Math.abs(fEccMid.repProgress - 0.5) < 1e-6);
assert.ok(Math.abs(fEccMid.actionTime - 0.52) < 1e-6);

const fPause = computeTempoFrame({ elapsedSec: 3.5, tempo: [3, 1, 1, 0], peakRatio: 0.52, clipDuration: 2.0 });
assert.equal(fPause.phase, 'bottomPause');
assert.equal(fPause.repProgress, 1);
assert.ok(Math.abs(fPause.actionTime - 1.04) < 1e-6);

const fCon = computeTempoFrame({ elapsedSec: 4.5, tempo: [3, 1, 1, 0], peakRatio: 0.52, clipDuration: 2.0 });
assert.equal(fCon.phase, 'concentric');
assert.ok(fCon.repProgress < 0.25 && fCon.repProgress > 0);
assert.ok(fCon.actionTime > 1.04 && fCon.actionTime < 2.0);

const fTopPause = computeTempoFrame({ elapsedSec: 4.5, tempo: [2, 0, 1, 2], peakRatio: 0.5, clipDuration: 2.0 });
assert.equal(fTopPause.phase, 'topPause');
assert.equal(fTopPause.repProgress, 0);

// 4. Loop & cycleCount
const fLoop = computeTempoFrame({ elapsedSec: 11.5, tempo: [3, 1, 1, 0], peakRatio: 0.52, clipDuration: 2.0 });
assert.equal(fLoop.cycleCount, 2);
assert.equal(fLoop.phase, 'eccentric');

// 5. Config resolution (including longest-alias priority: split squat vs squat)
assert.equal(resolveExercise3DConfig({ name: 'Smith Machine Squat' }, configData)?.key, 'squat');
assert.equal(resolveExercise3DConfig({ name: 'Split Squat with Dumbbells' }, configData)?.key, 'split_squat');
assert.equal(resolveExercise3DConfig({ name: 'Dumbbell Alternate Bicep Curl' }, configData)?.key, 'bicep_curl');
assert.equal(resolveExercise3DConfig({ name: 'Barbell Bench Press' }, configData), null);

console.log('tempoEngine.test.mjs: ALL PASSED');
