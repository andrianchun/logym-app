let audioCtx = null;
let cheerBuffer = null;
let recordBuffer = null;

export const initAudio = () => {
  try {
    if (!audioCtx && typeof window !== 'undefined') {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch (e) {
    console.warn('AudioContext init blocked by browser:', e);
  }
  return audioCtx;
};

// Pure in-memory Web Audio API synthesis (0 HTTP requests, 0 <audio> / new Audio())
const getCheerBuffer = (ctx) => {
  if (!ctx) return null;
  if (cheerBuffer && cheerBuffer.sampleRate === ctx.sampleRate) return cheerBuffer;
  const sampleRate = ctx.sampleRate;
  const durationSecs = 1.1;
  const length = Math.floor(sampleRate * durationSecs);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const freqs = [880, 1108.73, 1318.51, 1760, 2217.46, 2637.02];

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let chime = 0;
    if (t < 1.0) {
      for (let j = 0; j < freqs.length; j++) {
        const startT = j * 0.08;
        if (t >= startT) {
          const localT = t - startT;
          const env = Math.max(0, Math.exp(-localT * 6));
          const mod = Math.sin(2 * Math.PI * freqs[j] * 2.5 * localT) * 0.5 * Math.exp(-localT * 10);
          const val = Math.sin(2 * Math.PI * freqs[j] * localT + mod);
          chime += val * env * 0.2;
        }
      }
    }
    data[i] = Math.max(-1, Math.min(1, chime));
  }
  cheerBuffer = buffer;
  return cheerBuffer;
};

const getRecordBuffer = (ctx) => {
  if (!ctx) return null;
  if (recordBuffer && recordBuffer.sampleRate === ctx.sampleRate) return recordBuffer;
  const sampleRate = ctx.sampleRate;
  const notes = [
    { freq: 523.25, dur: 0.15 },
    { freq: 659.25, dur: 0.15 },
    { freq: 783.99, dur: 0.15 },
    { freq: 1046.5, dur: 0.4 },
  ];
  const totalSamples = notes.reduce((sum, n) => sum + Math.floor(sampleRate * n.dur), 0);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const data = buffer.getChannelData(0);

  let offset = 0;
  for (const { freq, dur } of notes) {
    const numSamples = Math.floor(sampleRate * dur);
    const attackSamples = Math.max(1, Math.floor(sampleRate * 0.02));
    const releaseSamples = Math.max(1, Math.floor(sampleRate * (dur - 0.05)));
    for (let i = 0; i < numSamples; i++) {
      let env = 1.0;
      if (i < attackSamples) env = i / attackSamples;
      else if (i > numSamples - releaseSamples) env = (numSamples - i) / releaseSamples;
      data[offset + i] = 0.4 * Math.sin((2 * Math.PI * freq * i) / sampleRate) * Math.max(0, env);
    }
    offset += numSamples;
  }
  recordBuffer = buffer;
  return recordBuffer;
};

const playBuffer = (ctx, buffer, gainVal = 0.85) => {
  if (!ctx || !buffer) return;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(gainVal, ctx.currentTime);
  source.connect(gainNode);
  gainNode.connect(ctx.destination);
  source.start(0);
};

export const preloadTimerEnd = async () => {
  const ctx = initAudio();
  if (ctx) {
    getCheerBuffer(ctx);
    getRecordBuffer(ctx);
  }
  return null;
};

// Sintesis alarm akhir istirahat: 4 nada tangga gelombang kotak (600, 800, 1000, 1200 Hz)
const playSynthesizedTimerEnd = () => {
  if (!audioCtx) return;
  const tones = [
    { freq: 600, dur: 0.17, when: 0 },
    { freq: 800, dur: 0.17, when: 0.17 },
    { freq: 1000, dur: 0.17, when: 0.34 },
    { freq: 1200, dur: 0.4, when: 0.51 },
  ];
  tones.forEach(({ freq, dur, when }) => {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'square';
    const at = audioCtx.currentTime + when;
    osc.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(0.45, at + 0.008);
    g.gain.setValueAtTime(0.45, at + dur - 0.008);
    g.gain.linearRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  });
};

const playTimerEndSound = () => {
  try {
    initAudio();
    if (audioCtx) {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      playSynthesizedTimerEnd();
    }
  } catch (e) {
    console.warn('Web Audio timerEnd gagal:', e);
  }
};

const tone = (freq, { type = 'sine', gain = 0.4, dur = 0.08, when = 0 } = {}) => {
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.connect(g);
  g.connect(audioCtx.destination);
  const at = audioCtx.currentTime + when;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.start(at);
  osc.stop(at + dur + 0.02);
};

export const playSoundEffect = (type, enabled) => {
  if (!enabled) return;

  if (type === 'timerEnd') {
    playTimerEndSound();
    return;
  }

  try {
    initAudio();
    if (!audioCtx) return;

    if (type === 'cheer') {
      playBuffer(audioCtx, getCheerBuffer(audioCtx), 0.9);
    } else if (type === 'record') {
      playBuffer(audioCtx, getRecordBuffer(audioCtx), 0.9);
    } else if (type === 'click') {
      tone(600, { gain: 0.15, dur: 0.05 });
    } else if (type === 'swipe') {
      tone(200, { gain: 0.05, dur: 0.05 });
    } else if (type === 'done_set') {
      tone(1318, { type: 'triangle', gain: 0.4, dur: 0.05 });
      tone(1976, { type: 'triangle', gain: 0.45, dur: 0.05, when: 0.048 });
      tone(2637, { type: 'triangle', gain: 0.32, dur: 0.22, when: 0.096 });
    } else if (type === 'success') {
      tone(659, { gain: 0.3, dur: 0.09 });
      tone(880, { gain: 0.33, dur: 0.09, when: 0.085 });
      tone(1319, { gain: 0.38, dur: 0.22, when: 0.17 });
    } else if (type === 'timerStart') {
      tone(440, { type: 'square', gain: 0.2, dur: 0.1 });
      tone(880, { type: 'square', gain: 0.2, dur: 0.15, when: 0.1 });
    } else if (type === 'timerTick') {
      tone(1000, { gain: 0.5, dur: 0.1 });
    }
  } catch (e) {
    console.warn('Sound effect playback blocked by browser:', e);
  }
};
