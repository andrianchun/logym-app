// Unit test PostureScorer, RepCounter, Calibration & Session Summary.
// Jalankan: node src/utils/postureScorer.test.mjs
import assert from 'node:assert/strict';
import {
  POSE_IDX,
  calculateAngle,
  extractUserJointAngles,
  evaluatePostureFrame,
  createRepCounter,
  updateRepCounter,
  sampleCalibrationFromLandmarks,
  finalizeCalibration,
  summarizePostureSession,
} from './postureScorer.js';

// 1. Angle calculation (90, 180, 45, invalid)
assert.equal(calculateAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 90);
assert.equal(calculateAngle({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 180);
assert.ok(Math.abs(calculateAngle({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }) - 45) < 0.2);
assert.equal(calculateAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), null);

// 2. Extract joint angles from 33-landmark array
const makeMockLandmarks = () => {
  const arr = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  arr[POSE_IDX.LEFT_SHOULDER] = { x: 0.5, y: 0.25, visibility: 0.95 };
  arr[POSE_IDX.LEFT_ELBOW] = { x: 0.55, y: 0.38, visibility: 0.95 };
  arr[POSE_IDX.LEFT_WRIST] = { x: 0.65, y: 0.38, visibility: 0.95 };
  arr[POSE_IDX.LEFT_HIP] = { x: 0.5, y: 0.52, visibility: 0.95 };
  arr[POSE_IDX.LEFT_KNEE] = { x: 0.62, y: 0.65, visibility: 0.95 };
  arr[POSE_IDX.LEFT_ANKLE] = { x: 0.5, y: 0.84, visibility: 0.95 };
  arr[POSE_IDX.RIGHT_SHOULDER] = { x: 0.45, y: 0.25, visibility: 0.4 };
  arr[POSE_IDX.RIGHT_HIP] = { x: 0.45, y: 0.52, visibility: 0.4 };
  arr[POSE_IDX.RIGHT_ANKLE] = { x: 0.45, y: 0.84, visibility: 0.4 };
  return arr;
};

const angles = extractUserJointAngles(makeMockLandmarks(), 'side');
assert.ok(angles.knee > 90 && angles.knee < 120, `expected bent knee angle, got ${angles.knee}`);
assert.ok(angles.hip > 120 && angles.hip < 150, `expected hip angle, got ${angles.hip}`);

// 3. Evaluate posture frame (perfect match vs shallow squat)
const perfect = evaluatePostureFrame({
  userAngles: { knee: 90, hip: 92, shoulder: 30 },
  ghostAngles: { knee: 90, hip: 92, shoulder: 30 },
  trackedJoints: ['hip', 'knee', 'shoulder'],
  exerciseKey: 'squat',
  repProgress: 0.9,
  lang: 'ID',
});
assert.equal(perfect.score, 100);
assert.equal(perfect.jointStatus.knee, 'good');
assert.equal(perfect.cue, null);

const shallow = evaluatePostureFrame({
  userAngles: { knee: 135, hip: 95, shoulder: 30 },
  ghostAngles: { knee: 88, hip: 92, shoulder: 30 },
  trackedJoints: ['hip', 'knee', 'shoulder'],
  exerciseKey: 'squat',
  repProgress: 0.85,
  lang: 'ID',
});
assert.ok(shallow.score < 85, `shallow score should drop, got ${shallow.score}`);
assert.equal(shallow.jointStatus.knee, 'warn');
assert.equal(shallow.cue?.text, 'Turun sedikit lagi');

// 4. Rep counter full cycle (top -> bottom -> top) with hysteresis
let repState = createRepCounter();
for (const deg of [170, 155, 130, 105, 88, 92, 120, 152, 170]) {
  repState = updateRepCounter(repState, deg, [172, 85], 2, 1000);
}
assert.equal(repState.repCount, 1);

// Jitter near top does not count as rep
for (const deg of [168, 160, 170, 162]) {
  repState = updateRepCounter(repState, deg, [172, 85], 2, 2000);
}
assert.equal(repState.repCount, 1);

// 5. Calibration sampling & finalization
const lms = makeMockLandmarks();
const sample = sampleCalibrationFromLandmarks(lms);
assert.ok(sample && Math.abs(sample.shoulderToAnkle - 0.59) < 0.05);
const cal = finalizeCalibration([sample, sample]);
assert.equal(cal.calibrated, true);
assert.ok(cal.scale >= 0.55 && cal.scale <= 1.55);
assert.ok(cal.floorY >= 0.55 && cal.floorY <= 0.95);

// 6. Session summary
const summary = summarizePostureSession({
  scores: [80, 90, 85],
  repCount: 8,
  cueCounts: {
    'Turun sedikit lagi': 5,
    'Jaga punggung lurus': 2,
    'Tempo terlalu cepat': 1,
  },
  lang: 'ID',
});
assert.equal(summary.avgScore, 85);
assert.equal(summary.repCount, 8);
assert.deepEqual(summary.topCues, ['Turun sedikit lagi', 'Jaga punggung lurus']);

console.log('postureScorer.test.mjs: ALL PASSED');
