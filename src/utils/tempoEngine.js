// Pure ES module for Tempo Engine & 3D exercise config resolution.
// No DOM/Three.js imports so Node unit tests can import directly.

export const TEMPO_PRESETS = {
  normal: {
    id: 'normal',
    labelId: 'Normal',
    labelEn: 'Normal',
    tempo: [2, 0, 2, 0],
  },
  hypertrophy: {
    id: 'hypertrophy',
    labelId: 'Hipertrofi',
    labelEn: 'Hypertrophy',
    tempo: [3, 1, 1, 0],
  },
  explosive: {
    id: 'explosive',
    labelId: 'Eksplosif',
    labelEn: 'Explosive',
    tempo: [2, 0, 1, 0],
  },
};

export const clamp01 = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  if (n <= 0) return 0;
  if (n >= 1) return 1;
  return n;
};

export const easeInOutSine = (t) => {
  const x = clamp01(t);
  return -(Math.cos(Math.PI * x) - 1) / 2 + 0;
};

export const easeOutCubic = (t) => {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
};

export const normalizeTempo = (tempo) => {
  const fallback = [2, 0, 2, 0];
  if (!Array.isArray(tempo) || tempo.length < 4) return [...fallback];
  const parsed = tempo.slice(0, 4).map((val) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Math.min(15, Math.max(0, n));
  });
  const sum = parsed[0] + parsed[1] + parsed[2] + parsed[3];
  return sum > 0 ? parsed : [...fallback];
};

export const formatTempoString = (tempo) => normalizeTempo(tempo).join('-');

export const findMatchingTempoPreset = (tempo) => {
  const target = formatTempoString(tempo);
  const found = Object.values(TEMPO_PRESETS).find(
    (preset) => formatTempoString(preset.tempo) === target
  );
  return found ? found.id : 'custom';
};

/**
 * Menghitung posisi timeline 4-fase (eccentric, bottomPause, concentric, topPause)
 * dengan fungsi easing untuk mengontrol action.time secara presisi.
 */
export const computeTempoFrame = ({
  elapsedSec = 0,
  tempo = [2, 0, 2, 0],
  peakRatio = 0.5,
  clipDuration = 1,
} = {}) => {
  const [ecc, bottomPause, con, topPause] = normalizeTempo(tempo);
  const safePeak = Math.min(0.9, Math.max(0.1, Number(peakRatio) || 0.5));
  const safeClip = Math.max(0.001, Number(clipDuration) || 1);
  const safeElapsed = Math.max(0, Number(elapsedSec) || 0);
  const cycleDuration = ecc + bottomPause + con + topPause;

  const cycleCount = Math.floor(safeElapsed / cycleDuration);
  const tInCycle = safeElapsed % cycleDuration;

  if (ecc > 0 && tInCycle < ecc) {
    const p = tInCycle / ecc;
    const eased = easeInOutSine(p);
    return {
      phase: 'eccentric',
      phaseProgress: p,
      repProgress: eased,
      actionTime: eased * safePeak * safeClip,
      cycleCount,
      cycleDuration,
    };
  }

  const afterEcc = tInCycle - ecc;
  if (bottomPause > 0 && afterEcc < bottomPause) {
    const p = afterEcc / bottomPause;
    return {
      phase: 'bottomPause',
      phaseProgress: p,
      repProgress: 1,
      actionTime: safePeak * safeClip,
      cycleCount,
      cycleDuration,
    };
  }

  const afterBottom = afterEcc - bottomPause;
  if (con > 0 && afterBottom < con) {
    const p = afterBottom / con;
    const eased = easeOutCubic(p);
    return {
      phase: 'concentric',
      phaseProgress: p,
      repProgress: 1 - eased,
      actionTime: (safePeak + eased * (1 - safePeak)) * safeClip,
      cycleCount,
      cycleDuration,
    };
  }

  const afterCon = afterBottom - con;
  const p = topPause > 0 ? clamp01(afterCon / topPause) : 1;
  return {
    phase: 'topPause',
    phaseProgress: p,
    repProgress: 0,
    actionTime: safeClip,
    cycleCount,
    cycleDuration,
  };
};

const cleanLookupText = (str) =>
  String(str || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Mencocokkan latihan dengan entri exercise3dConfig.json.
 * Prioritas: exact key -> alias/keyword terpanjang agar "split squat" tidak tertukar "squat".
 */
export const resolveExercise3DConfig = (exercise, configData) => {
  if (!exercise || !configData) return null;
  const exercisesMap = configData.exercises || configData;
  if (!exercisesMap || typeof exercisesMap !== 'object') return null;
  const baseModelUrl = configData.baseModelUrl || '/assets/models/coach_base.glb';

  const rawCandidates =
    typeof exercise === 'string'
      ? [exercise]
      : [exercise.key3d, exercise.id, exercise.originalId, exercise.exerciseId, exercise.name]
          .filter(Boolean)
          .map((v) => String(v));

  const cleanedCandidates = rawCandidates.map(cleanLookupText).filter(Boolean);
  if (cleanedCandidates.length === 0) return null;

  // 1. Exact key match
  for (const [key, entry] of Object.entries(exercisesMap)) {
    if (!entry || typeof entry !== 'object') continue;
    const normKey = cleanLookupText(key);
    if (
      rawCandidates.some((c) => c.toLowerCase() === key.toLowerCase()) ||
      cleanedCandidates.some((c) => c === normKey)
    ) {
      return { key, baseModelUrl, ...entry };
    }
  }

  // 2. Alias/keyword match sorted longest-first
  const weightedAliases = [];
  for (const [key, entry] of Object.entries(exercisesMap)) {
    if (!entry || typeof entry !== 'object') continue;
    const phrases = [key, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
    for (const phrase of phrases) {
      const norm = cleanLookupText(phrase);
      if (norm) weightedAliases.push({ key, entry, norm });
    }
  }
  weightedAliases.sort((a, b) => b.norm.length - a.norm.length);

  for (const candidate of cleanedCandidates) {
    for (const item of weightedAliases) {
      if (candidate === item.norm || candidate.includes(item.norm)) {
        return { key: item.key, baseModelUrl, ...item.entry };
      }
    }
  }

  return null;
};
