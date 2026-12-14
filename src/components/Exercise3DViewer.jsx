import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Loader2, SlidersHorizontal, AlertTriangle } from 'lucide-react';
import exercise3dConfig from '../data/exercise3dConfig.json';
import {
  TEMPO_PRESETS,
  findMatchingTempoPreset,
  formatTempoString,
  normalizeTempo,
  resolveExercise3DConfig,
} from '../utils/tempoEngine';
import { Exercise3DEngine } from '../utils/exercise3dEngine';
import { centerOnClick } from '../utils/stripCenter';

const PHASE_LABELS = {
  ID: {
    eccentric: 'Turun',
    bottomPause: 'Tahan',
    concentric: 'Naik',
    topPause: 'Jeda',
  },
  EN: {
    eccentric: 'Lower',
    bottomPause: 'Pause',
    concentric: 'Lift',
    topPause: 'Hold',
  },
};

const PHASE_BADGE_CLASS = {
  eccentric: 'bg-sky-500/20 text-sky-300 border-sky-400/30',
  bottomPause: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
  concentric: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
  topPause: 'bg-slate-500/25 text-slate-200 border-white/15',
};

const TEMPO_FIELD_LABELS = {
  ID: ['Turun', 'Bawah', 'Naik', 'Atas'],
  EN: ['Ecc', 'Bottom', 'Con', 'Top'],
};

const Exercise3DViewer = ({ exercise, t, lang }) => {
  const isEn = Boolean(lang?.id && lang.id !== 'ID');
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const cameraStripRef = useRef(null);

  const config = useMemo(
    () => resolveExercise3DConfig(exercise, exercise3dConfig),
    [exercise]
  );

  const [isPlaying, setIsPlaying] = useState(true);
  const [phase, setPhase] = useState('eccentric');
  const [tempo, setTempo] = useState(() => config?.defaultTempo || [3, 1, 1, 0]);
  const [showCustomTempo, setShowCustomTempo] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [activeCamera, setActiveCamera] = useState(
    () => config?.recommendedView || 'side'
  );
  const [status, setStatus] = useState({
    loading: true,
    usingFallback: false,
    error: null,
  });

  useEffect(() => {
    if (!config) return;
    setTempo(config.defaultTempo || [2, 0, 2, 0]);
    setActiveCamera(config.recommendedView || 'side');
    setShowCustomTempo(false);
    setIsPlaying(true);
  }, [config]);

  useEffect(() => {
    if (!canvasRef.current || !config) return;
    let disposed = false;

    try {
      const engine = new Exercise3DEngine(canvasRef.current, {
        config,
        tempo: config.defaultTempo || [2, 0, 2, 0],
        autoPlay: true,
        onPhaseChange: (nextPhase) => {
          if (!disposed) setPhase(nextPhase);
        },
        onStatusChange: (nextStatus) => {
          if (!disposed) setStatus(nextStatus);
        },
      });
      engineRef.current = engine;
      engine.load(config);
    } catch (err) {
      setStatus({
        loading: false,
        usingFallback: false,
        error: isEn ? 'WebGL is unavailable on this device.' : 'WebGL tidak tersedia di perangkat ini.',
      });
    }

    return () => {
      disposed = true;
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, [config, isEn, retryKey]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setTempo(tempo);
    }
  }, [tempo]);

  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setPlaying(isPlaying);
    }
  }, [isPlaying]);

  const handleSelectCamera = (presetKey, buttonEl) => {
    setActiveCamera(presetKey);
    if (engineRef.current) {
      engineRef.current.setCameraPreset(presetKey);
    }
    if (buttonEl && cameraStripRef.current) {
      const container = cameraStripRef.current;
      const targetLeft =
        buttonEl.offsetLeft - container.clientWidth / 2 + buttonEl.clientWidth / 2;
      const clampedLeft = Math.max(
        0,
        Math.min(targetLeft, container.scrollWidth - container.clientWidth)
      );
      container.scrollTo({ left: clampedLeft, behavior: 'smooth' });
    }
  };

  const handleSelectTempoPreset = (presetId) => {
    if (presetId === 'custom') {
      setShowCustomTempo((prev) => !prev);
      return;
    }
    const preset = TEMPO_PRESETS[presetId];
    if (preset) {
      setTempo([...preset.tempo]);
      setShowCustomTempo(false);
    }
  };

  const handleStepTempo = (idx, delta) => {
    setTempo((prev) => {
      const next = [...normalizeTempo(prev)];
      next[idx] = Math.min(10, Math.max(0, next[idx] + delta));
      const total = next[0] + next[1] + next[2] + next[3];
      return total > 0 ? next : prev;
    });
  };

  const activePresetId = showCustomTempo ? 'custom' : findMatchingTempoPreset(tempo);
  const cameraPresets = config?.cameraPresets ? Object.entries(config.cameraPresets) : [];
  const phaseLabel =
    (isEn ? PHASE_LABELS.EN : PHASE_LABELS.ID)[phase] ||
    (isEn ? 'Lower' : 'Turun');
  const tempoFieldNames = isEn ? TEMPO_FIELD_LABELS.EN : TEMPO_FIELD_LABELS.ID;

  if (!config) {
    return (
      <div className="w-full h-full flex items-center justify-center p-6 text-center bg-[#080d1a] text-slate-300 text-sm">
        {isEn ? '3D guide is not yet available for this exercise.' : 'Panduan 3D belum tersedia untuk latihan ini.'}
      </div>
    );
  }

  return (
    <div
      className="relative w-full h-full min-h-[280px] bg-[#070b14] overflow-hidden select-none"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <canvas ref={canvasRef} className="w-full h-full block touch-none" />

      {/* Top HUD: Tempo Phase & Camera Presets */}
      <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto shrink-0">
          <span
            className={`px-3 py-1.5 rounded-full border backdrop-blur-md text-sm font-bold ${
              PHASE_BADGE_CLASS[phase] || PHASE_BADGE_CLASS.eccentric
            }`}
          >
            {phaseLabel} · {formatTempoString(tempo)}
          </span>
          {status.usingFallback && !status.loading && (
            <span className="hidden sm:inline-flex px-2.5 py-1.5 rounded-full bg-black/60 text-slate-200 border border-white/10 text-sm font-semibold backdrop-blur-md">
              {isEn ? '3D Sim' : 'Simulasi 3D'}
            </span>
          )}
        </div>

        <div
          ref={cameraStripRef}
          className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pointer-events-auto max-w-[58%]"
        >
          {cameraPresets.map(([key, preset]) => {
            const active = activeCamera === key;
            return (
              <button
                key={key}
                type="button"
                onClick={(e) => handleSelectCamera(key, e.currentTarget)}
                className={`shrink-0 min-h-[44px] px-3 rounded-full text-sm font-bold border transition-[color,background-color,border-color,opacity,transform,box-shadow] backdrop-blur-md ${
                  active
                    ? `${t?.bgAccent || 'bg-blue-600 text-white'} border-transparent shadow-md`
                    : 'bg-black/60 text-white/90 border-white/15 hover:bg-black/80'
                }`}
              >
                {isEn ? preset.labelEn : preset.labelId}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading / Error State */}
      {status.loading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#070b14]/85 text-white gap-2">
          <Loader2 size={28} className="animate-spin text-sky-400" />
          <p className="text-sm font-semibold">
            {isEn ? 'Loading 3D guide...' : 'Memuat panduan 3D...'}
          </p>
        </div>
      )}

      {status.error && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#070b14]/95 text-white p-6 text-center gap-3">
          <AlertTriangle size={32} className="text-rose-400" />
          <p className="text-sm font-semibold text-slate-200">{status.error}</p>
          <button
            type="button"
            onClick={() => {
              if (engineRef.current) engineRef.current.load(config);
              else setRetryKey((k) => k + 1);
            }}
            className="min-h-[44px] px-4 rounded-2xl bg-blue-600 text-white text-sm font-bold flex items-center gap-2"
          >
            <RotateCcw size={16} />
            {isEn ? 'Retry' : 'Coba Lagi'}
          </button>
        </div>
      )}

      {/* Custom Tempo Drawer */}
      {showCustomTempo && (
        <div className="absolute left-3 right-3 bottom-[72px] z-20 p-3 rounded-2xl bg-[#0e1526]/95 border border-white/15 shadow-2xl">
          <div className="grid grid-cols-4 gap-2">
            {tempoFieldNames.map((label, idx) => (
              <div key={label} className="flex flex-col items-center gap-1">
                <span className="text-sm font-semibold text-slate-300">{label}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStepTempo(idx, -1)}
                    aria-label={`${label} -`}
                    className="w-11 h-11 rounded-xl bg-white/10 text-white text-md font-bold flex items-center justify-center active:scale-95"
                  >
                    -
                  </button>
                  <span className="w-6 text-center text-sm font-black text-white">
                    {tempo[idx]}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepTempo(idx, 1)}
                    aria-label={`${label} +`}
                    className="w-11 h-11 rounded-xl bg-white/10 text-white text-md font-bold flex items-center justify-center active:scale-95"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Dock: Play/Pause + Tempo Presets */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          aria-label={isPlaying ? (isEn ? 'Pause' : 'Jeda') : (isEn ? 'Play' : 'Putar')}
          className="shrink-0 w-11 h-11 rounded-2xl bg-black/70 border border-white/15 text-white flex items-center justify-center backdrop-blur-md active:scale-95 transition"
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        <div onClick={centerOnClick} className="flex-1 flex items-center gap-1.5 overflow-x-auto hide-scrollbar bg-black/60 border border-white/10 rounded-2xl p-1 backdrop-blur-md">
          {Object.values(TEMPO_PRESETS).map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectTempoPreset(preset.id)}
                className={`shrink-0 min-h-[44px] px-3 rounded-xl text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
                  active
                    ? `${t?.bgAccent || 'bg-blue-600 text-white'} shadow`
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                {isEn ? preset.labelEn : preset.labelId}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelectTempoPreset('custom')}
            className={`shrink-0 min-h-[44px] px-3 rounded-xl text-sm font-bold flex items-center gap-1.5 transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
              activePresetId === 'custom'
                ? `${t?.bgAccent || 'bg-blue-600 text-white'} shadow`
                : 'text-slate-200 hover:bg-white/10'
            }`}
          >
            <SlidersHorizontal size={15} />
            {isEn ? 'Custom' : 'Kustom'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Exercise3DViewer;
