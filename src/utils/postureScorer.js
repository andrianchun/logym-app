// Pure ES module for AR Posture Scoring, Rep Counting, Calibration & Summary.
// No DOM/WebGL imports so Node unit tests can import directly.

export const POSE_IDX = {
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
};

// Skeleton segments with joint attribution for green/red overlay coloring
export const POSE_CONNECTIONS = [
  { from: POSE_IDX.LEFT_SHOULDER, to: POSE_IDX.RIGHT_SHOULDER, joint: 'shoulder' },
  { from: POSE_IDX.LEFT_SHOULDER, to: POSE_IDX.LEFT_HIP, joint: 'hip' },
  { from: POSE_IDX.RIGHT_SHOULDER, to: POSE_IDX.RIGHT_HIP, joint: 'hip' },
  { from: POSE_IDX.LEFT_HIP, to: POSE_IDX.RIGHT_HIP, joint: 'hip' },
  { from: POSE_IDX.LEFT_SHOULDER, to: POSE_IDX.LEFT_ELBOW, joint: 'shoulder' },
  { from: POSE_IDX.LEFT_ELBOW, to: POSE_IDX.LEFT_WRIST, joint: 'elbow' },
  { from: POSE_IDX.RIGHT_SHOULDER, to: POSE_IDX.RIGHT_ELBOW, joint: 'shoulder' },
  { from: POSE_IDX.RIGHT_ELBOW, to: POSE_IDX.RIGHT_WRIST, joint: 'elbow' },
  { from: POSE_IDX.LEFT_HIP, to: POSE_IDX.LEFT_KNEE, joint: 'hip' },
  { from: POSE_IDX.LEFT_KNEE, to: POSE_IDX.LEFT_ANKLE, joint: 'knee' },
  { from: POSE_IDX.RIGHT_HIP, to: POSE_IDX.RIGHT_KNEE, joint: 'hip' },
  { from: POSE_IDX.RIGHT_KNEE, to: POSE_IDX.RIGHT_ANKLE, joint: 'knee' },
];

const isValidPoint = (p, minVis = 0) =>
  p &&
  Number.isFinite(p.x) &&
  Number.isFinite(p.y) &&
  (p.visibility === undefined || p.visibility >= minVis);

export const calculateAngle = (a, b, c) => {
  if (!isValidPoint(a) || !isValidPoint(b) || !isValidPoint(c)) return null;
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const len1 = Math.hypot(v1x, v1y);
  const len2 = Math.hypot(v2x, v2y);
  if (len1 < 1e-5 || len2 < 1e-5) return null;
  const dot = v1x * v2x + v1y * v2y;
  const cos = Math.min(1, Math.max(-1, dot / (len1 * len2)));
  return Math.round(((Math.acos(cos) * 180) / Math.PI) * 10) / 10;
};

const extractSideAngles = (landmarks, side, minVis) => {
  const sh = landmarks[side === 'left' ? POSE_IDX.LEFT_SHOULDER : POSE_IDX.RIGHT_SHOULDER];
  const el = landmarks[side === 'left' ? POSE_IDX.LEFT_ELBOW : POSE_IDX.RIGHT_ELBOW];
  const wr = landmarks[side === 'left' ? POSE_IDX.LEFT_WRIST : POSE_IDX.RIGHT_WRIST];
  const hi = landmarks[side === 'left' ? POSE_IDX.LEFT_HIP : POSE_IDX.RIGHT_HIP];
  const kn = landmarks[side === 'left' ? POSE_IDX.LEFT_KNEE : POSE_IDX.RIGHT_KNEE];
  const an = landmarks[side === 'left' ? POSE_IDX.LEFT_ANKLE : POSE_IDX.RIGHT_ANKLE];

  const visSum = [sh, el, wr, hi, kn, an].reduce(
    (acc, lm) => acc + (lm && Number.isFinite(lm.visibility) ? lm.visibility : lm ? 0.8 : 0),
    0
  );

  const ok = (pt) => isValidPoint(pt, minVis);
  return {
    visSum,
    shoulder: ok(hi) && ok(sh) && ok(el) ? calculateAngle(hi, sh, el) : null,
    elbow: ok(sh) && ok(el) && ok(wr) ? calculateAngle(sh, el, wr) : null,
    hip: ok(sh) && ok(hi) && ok(kn) ? calculateAngle(sh, hi, kn) : null,
    knee: ok(hi) && ok(kn) && ok(an) ? calculateAngle(hi, kn, an) : null,
  };
};

export const extractUserJointAngles = (landmarks, view = 'side', minVis = 0.45) => {
  if (!Array.isArray(landmarks) || landmarks.length < 29) return null;
  const left = extractSideAngles(landmarks, 'left', minVis);
  const right = extractSideAngles(landmarks, 'right', minVis);

  if (view === 'front') {
    const out = {};
    for (const joint of ['shoulder', 'elbow', 'hip', 'knee']) {
      const l = left[joint];
      const r = right[joint];
      if (l !== null && r !== null) out[joint] = Math.round(((l + r) / 2) * 10) / 10;
      else if (l !== null) out[joint] = l;
      else if (r !== null) out[joint] = r;
      else out[joint] = null;
    }
    return out;
  }

  const chosen = left.visSum >= right.visSum ? left : right;
  return {
    shoulder: chosen.shoulder,
    elbow: chosen.elbow,
    hip: chosen.hip,
    knee: chosen.knee,
  };
};

const CUE_MESSAGES = {
  ID: {
    tempo_fast: 'Tempo terlalu cepat',
    squat_depth: 'Turun sedikit lagi',
    back_straight: 'Jaga punggung lurus',
    curl_rom: 'Tekuk siku sedikit lagi',
    elbow_steady: 'Jaga siku tetap diam',
    generic: 'Sesuaikan posisi dengan bayangan',
  },
  EN: {
    tempo_fast: 'Tempo is too fast',
    squat_depth: 'Go a bit deeper',
    back_straight: 'Keep your back straight',
    curl_rom: 'Curl a bit higher',
    elbow_steady: 'Keep elbows steady',
    generic: 'Match the guide posture',
  },
};

const pickCue = ({ exerciseKey, diffs, userAngles, ghostAngles, repProgress, tempoFast, lang }) => {
  const dict = lang === 'EN' ? CUE_MESSAGES.EN : CUE_MESSAGES.ID;

  if (tempoFast) {
    return { key: 'tempo_fast', text: dict.tempo_fast };
  }

  if (exerciseKey === 'squat' || exerciseKey === 'split_squat') {
    if (
      repProgress >= 0.45 &&
      userAngles?.knee != null &&
      ghostAngles?.knee != null &&
      userAngles.knee - ghostAngles.knee > 20
    ) {
      return { key: 'squat_depth', text: dict.squat_depth };
    }
    if (
      userAngles?.hip != null &&
      ghostAngles?.hip != null &&
      ghostAngles.hip - userAngles.hip > 20
    ) {
      return { key: 'back_straight', text: dict.back_straight };
    }
  }

  if (exerciseKey === 'bicep_curl') {
    if (
      repProgress >= 0.45 &&
      userAngles?.elbow != null &&
      ghostAngles?.elbow != null &&
      userAngles.elbow - ghostAngles.elbow > 22
    ) {
      return { key: 'curl_rom', text: dict.curl_rom };
    }
    if (
      userAngles?.shoulder != null &&
      ghostAngles?.shoulder != null &&
      Math.abs(userAngles.shoulder - ghostAngles.shoulder) > 20
    ) {
      return { key: 'elbow_steady', text: dict.elbow_steady };
    }
  }

  const worst = diffs.find((d) => d.delta > 20);
  if (worst) {
    return { key: 'generic', text: dict.generic };
  }
  return null;
};

export const evaluatePostureFrame = ({
  userAngles,
  ghostAngles,
  trackedJoints = ['hip', 'knee', 'shoulder'],
  exerciseKey = 'squat',
  repProgress = 0,
  lang = 'ID',
  tempoFast = false,
} = {}) => {
  if (!userAngles || !ghostAngles) {
    return { score: null, jointStatus: {}, maxDelta: 0, cue: null };
  }

  const jointStatus = {};
  const jointScores = [];
  const diffs = [];
  let maxDelta = 0;

  for (const joint of trackedJoints) {
    const u = userAngles[joint];
    const g = ghostAngles[joint];
    if (u === null || u === undefined || g === null || g === undefined) continue;
    const delta = Math.abs(u - g);
    if (delta > maxDelta) maxDelta = delta;
    diffs.push({ joint, delta });

    if (delta <= 20) {
      jointStatus[joint] = 'good';
      jointScores.push(100 - delta);
    } else {
      jointStatus[joint] = 'warn';
      const penaltyScore = Math.max(0, 80 - ((delta - 20) / 35) * 80);
      jointScores.push(penaltyScore);
    }
  }

  if (jointScores.length === 0) {
    return { score: null, jointStatus, maxDelta: 0, cue: null };
  }

  const avg = jointScores.reduce((a, b) => a + b, 0) / jointScores.length;
  const score = Math.round(Math.min(100, Math.max(0, avg)));
  const cue = pickCue({
    exerciseKey,
    diffs,
    userAngles,
    ghostAngles,
    repProgress,
    tempoFast,
    lang,
  });

  return { score, jointStatus, maxDelta: Math.round(maxDelta), cue };
};

export const createRepCounter = () => ({
  repCount: 0,
  stage: 'top',
  descentStartMs: null,
  tempoFast: false,
});

export const updateRepCounter = (
  state,
  primaryAngle,
  angleRange = [172, 85],
  expectedEccentricSec = 2,
  nowMs = Date.now()
) => {
  if (!state || primaryAngle === null || primaryAngle === undefined) {
    return state;
  }
  const [startDeg, peakDeg] = angleRange;
  const span = startDeg - peakDeg;
  if (Math.abs(span) < 15) return state;

  // Normalized completion ratio: 0 at startDeg, 1 at peakDeg
  const depthRatio = (startDeg - primaryAngle) / span;
  const next = { ...state, tempoFast: false };

  if (state.stage === 'top') {
    if (depthRatio < 0.15) {
      next.descentStartMs = null;
    } else if (depthRatio >= 0.25 && !state.descentStartMs) {
      next.descentStartMs = nowMs;
    }
    if (depthRatio >= 0.65) {
      next.stage = 'bottom';
      if (state.descentStartMs && expectedEccentricSec > 0.5) {
        const elapsedSec = (nowMs - state.descentStartMs) / 1000;
        if (elapsedSec < expectedEccentricSec * 0.55) {
          next.tempoFast = true;
        }
      }
    }
  } else if (state.stage === 'bottom') {
    if (depthRatio <= 0.3) {
      next.stage = 'top';
      next.repCount += 1;
      next.descentStartMs = null;
    }
  }

  return next;
};

export const sampleCalibrationFromLandmarks = (landmarks) => {
  if (!Array.isArray(landmarks) || landmarks.length < 29) return null;
  const lSh = landmarks[POSE_IDX.LEFT_SHOULDER];
  const rSh = landmarks[POSE_IDX.RIGHT_SHOULDER];
  const lAn = landmarks[POSE_IDX.LEFT_ANKLE];
  const rAn = landmarks[POSE_IDX.RIGHT_ANKLE];
  const lHi = landmarks[POSE_IDX.LEFT_HIP];
  const rHi = landmarks[POSE_IDX.RIGHT_HIP];

  if (!isValidPoint(lSh, 0.35) || !isValidPoint(rSh, 0.35)) return null;
  const hasAnkle = isValidPoint(lAn, 0.3) || isValidPoint(rAn, 0.3);
  if (!hasAnkle) return null;

  const shoulderY = (lSh.y + rSh.y) / 2;
  const ankleY =
    isValidPoint(lAn, 0.3) && isValidPoint(rAn, 0.3)
      ? Math.max(lAn.y, rAn.y)
      : isValidPoint(lAn, 0.3)
        ? lAn.y
        : rAn.y;

  const span = ankleY - shoulderY;
  if (span < 0.2) return null;

  const hipX =
    isValidPoint(lHi, 0.3) && isValidPoint(rHi, 0.3)
      ? (lHi.x + rHi.x) / 2
      : (lSh.x + rSh.x) / 2;

  return {
    shoulderToAnkle: span,
    floorY: ankleY,
    centerX: hipX,
  };
};

export const finalizeCalibration = (samples = []) => {
  if (!Array.isArray(samples) || samples.length === 0) {
    return { scale: 1, floorY: 0.85, offsetX: 0, calibrated: false };
  }
  const n = samples.length;
  const avgSpan = samples.reduce((s, x) => s + x.shoulderToAnkle, 0) / n;
  const avgFloor = samples.reduce((s, x) => s + x.floorY, 0) / n;
  const avgX = samples.reduce((s, x) => s + x.centerX, 0) / n;

  // Nominal standing shoulder-to-ankle height occupies ~0.58 of frame height at scale 1
  const scale = Math.min(1.55, Math.max(0.55, avgSpan / 0.58));
  const floorY = Math.min(0.95, Math.max(0.55, avgFloor));
  const offsetX = Math.min(0.25, Math.max(-0.25, avgX - 0.5));

  return {
    scale: Math.round(scale * 100) / 100,
    floorY: Math.round(floorY * 100) / 100,
    offsetX: Math.round(offsetX * 100) / 100,
    calibrated: true,
  };
};

export const summarizePostureSession = ({
  scores = [],
  repCount = 0,
  cueCounts = {},
  lang = 'ID',
  mirrorMode = false,
} = {}) => {
  const validScores = scores.filter((s) => Number.isFinite(s));
  const avgScore =
    validScores.length > 0
      ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length)
      : mirrorMode
        ? null
        : 0;

  const topCues = Object.entries(cueCounts || {})
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([text]) => text);

  if (!mirrorMode && topCues.length === 0 && validScores.length > 0) {
    topCues.push(
      lang === 'EN'
        ? 'Great form consistency across the set.'
        : 'Postur sangat konsisten sepanjang set.'
    );
  }

  return {
    avgScore,
    repCount,
    topCues,
    mirrorMode,
  };
};
