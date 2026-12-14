import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Play, ChevronRight, ChevronLeft, Dumbbell, Check, Info, Clock, Minimize2, SkipForward, FastForward, ClipboardEdit, Brain, Flame, Activity, ArrowLeftRight, Square, Zap } from 'lucide-react';
import ScrollPicker from './ScrollPicker';
import { exerciseTypeLabels, defaultMasterExercises, findMatchingMasterExercise, canonicalizeExercise, resolveExerciseDbId, getLocalYMD } from '../data/constants';
import { readCelebrated10RM, writeCelebrated10RM } from '../utils/historySync';
import { playSoundEffect } from '../utils/audio';
import { calculateWorkoutCalories, calculateLiveWorkoutCalories, resolveExerciseKind, defaultSetWeight, gymStepFor, getEquipmentConfig, calculateActualWeight, getSetActualWeight, resolveExerciseProgressiveTarget, resolveDefaultExerciseDuration } from '../utils/workoutCalc';
import { getCachedExercises } from '../utils/exerciseDbApi';
import { WorkoutTimerPlugin } from '../utils/workoutTimerPlugin';
import TwoFrameMotionLoop from './TwoFrameMotionLoop';
import ProtectedLoopVideo from './ProtectedLoopVideo';
import { getBaseWeightLabel } from './ExerciseCard';
import { renderFormattedCoachMessage } from '../utils/miniMarkdown';
import LogymToast from './LogymToast';

const LiveWorkoutStats = ({ workoutStartTime, userProfile, validExercises, exerciseLogs, t, formatTime }) => {
  const [workoutSeconds, setWorkoutSeconds] = useState(() => {
    return workoutStartTime ? Math.floor((Date.now() - workoutStartTime) / 1000) : 0;
  });

  useEffect(() => {
    let interval;
    if (workoutStartTime) {
      setWorkoutSeconds(Math.floor((Date.now() - workoutStartTime) / 1000));
      interval = setInterval(() => {
        setWorkoutSeconds(Math.floor((Date.now() - workoutStartTime) / 1000));
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [workoutStartTime]);

  const caloriesBurned = calculateLiveWorkoutCalories(userProfile?.weight || 70, validExercises, exerciseLogs, workoutSeconds);

  // Nama latihan SENGAJA tidak dikirim dari sini. Sisi Kotlin memasang exerciseName lewat
  // `?.let`, jadi nilainya tidak pernah terhapus — begitu immersive di-minimize dan user lanjut
  // lewat kartu, notifikasi terus menyebut latihan lama (bahkan dari sesi lain). Sekarang App.jsx
  // yang memiliki field itu, diturunkan dari activeExerciseId.
  const lastSentCalories = React.useRef(-1);
  useEffect(() => {
    if (window.Capacitor?.isNativePlatform() && window.Capacitor?.getPlatform() === 'android') {
      if (lastSentCalories.current !== caloriesBurned) {
        lastSentCalories.current = caloriesBurned;
        WorkoutTimerPlugin.updateTimer({ calories: caloriesBurned.toString() }).catch(() => {});
      }
    }
  }, [caloriesBurned]);

  return (
    <div className="flex flex-col">
      <span className={`text-xs font-bold ${t.textMuted}`}>
        Durasi Latihan
      </span>
      <span className={`h2 ${t.textAccent} flex items-baseline gap-1.5`}>
        <span className="tabular-nums tracking-tight">{formatTime(workoutSeconds)}</span>
        {caloriesBurned > 0 && <span className="opacity-80 text-xs font-semibold flex items-center gap-0.5"><Flame size={12} className={`${t.textAccent}`} strokeWidth={2.5} /> {caloriesBurned} kcal</span>}
      </span>
    </div>
  );
};

const LiveSetTimer = ({ timer, onTimerEnd, formatTime, soundEnabled, playSoundEffect }) => {
  const [timeLeft, setTimeLeft] = useState(() => {
    if (timer.mode === 'down') return Math.max(0, Math.ceil((timer.targetTime - Date.now()) / 1000));
    return Math.floor((Date.now() - timer.startTime) / 1000);
  });
  const prevTimeLeftRef = React.useRef(timeLeft);

  useEffect(() => {
    if (timer.idx === null) return;
    const interval = setInterval(() => {
      if (timer.mode === 'down') {
        const remaining = Math.ceil((timer.targetTime - Date.now()) / 1000);
        if (remaining <= 0) {
          const expiredLongAgo = timer.targetTime && (Date.now() - timer.targetTime > 2000);
          if (!expiredLongAgo) {
            playSoundEffect('timerEnd', soundEnabled);
          }
          onTimerEnd();
        } else if (prevTimeLeftRef.current !== remaining) {
          prevTimeLeftRef.current = remaining;
          setTimeLeft(remaining);
        }
      } else {
        const elapsed = Math.floor((Date.now() - timer.startTime) / 1000);
        if (prevTimeLeftRef.current !== elapsed) {
          prevTimeLeftRef.current = elapsed;
          setTimeLeft(elapsed);
        }
      }
    }, 500);
    return () => clearInterval(interval);
  }, [timer, onTimerEnd, soundEnabled, playSoundEffect]);

  return <>{formatTime(timeLeft)}</>;
};

const LiveRestStats = ({ restTargetTime, setRestTargetTime, isAllDone, theme, t, formatTime }) => {
  const [restTimer, setRestTimer] = useState(0);
  const prevRestTimerRef = React.useRef(null);

  useEffect(() => {
    let interval;
    if (restTargetTime !== null) {
      const updateTimer = () => {
        const remaining = Math.max(0, Math.ceil((restTargetTime - Date.now()) / 1000));
        if (prevRestTimerRef.current !== remaining) {
          prevRestTimerRef.current = remaining;
          setRestTimer(remaining);
        }
      };
      updateTimer();
      interval = setInterval(updateTimer, 500);
    } else {
      setRestTimer(0);
      prevRestTimerRef.current = null;
    }
    return () => clearInterval(interval);
  }, [restTargetTime]);

  if (isAllDone || restTargetTime === null) return null;

  return (
    <div className="flex-1 flex justify-center items-center gap-2 border-x border-black/5 dark:border-white/5">
      <div className={`p-2 rounded-xl ${theme === 'dark' ? 'bg-white/10' : 'bg-black/5'}`}>
         <Clock size={16} className={t.textMuted} />
      </div>
      <div className="flex flex-col">
        <span className="text-xs font-bold opacity-50">
          Istirahat
        </span>
        <span className={`text-lg font-black ${restTimer === 0 ? 'text-green-500' : t.text}`}>
          {formatTime(restTimer)}
        </span>
      </div>
      {restTimer === 0 && (
        <button onClick={() => setRestTargetTime(null)} className="ml-2 px-3 py-1 bg-green-500/10 text-green-500 rounded-lg text-xs font-bold active:scale-95 transition-transform">Tutup</button>
      )}
    </div>
  );
};

const ImmersiveRestBar = ({ restTargetTime, setRestTargetTime, formatTime, theme, t, soundEnabled }) => {
  const [localRestTimer, setLocalRestTimer] = useState(() => {
    return restTargetTime !== null ? Math.ceil((restTargetTime - Date.now()) / 1000) : 0;
  });
  const prevLocalRestRef = React.useRef(null);

  useEffect(() => {
    let interval;
    if (restTargetTime !== null) {
      const initialRemaining = Math.ceil((restTargetTime - Date.now()) / 1000);
      setLocalRestTimer(initialRemaining);
      prevLocalRestRef.current = initialRemaining;

      const updateTimer = () => {
        const remaining = Math.ceil((restTargetTime - Date.now()) / 1000);
        if (prevLocalRestRef.current !== remaining) {
          prevLocalRestRef.current = remaining;
          setLocalRestTimer(remaining);
          if (remaining <= 0) {
            if (navigator.vibrate) {
              try { navigator.vibrate([200, 100, 200]); } catch(e) {}
            }
            // Auto-dismiss saat waktu istirahat habis (<= 0) agar user langsung siap ke set berikutnya
            setRestTargetTime(null);
          }
        }
      };
      updateTimer();
      interval = setInterval(updateTimer, 500);
    } else {
      setLocalRestTimer(0);
      prevLocalRestRef.current = null;
    }
    return () => clearInterval(interval);
  }, [restTargetTime, setRestTargetTime]);

  const [maxRestTimer, setMaxRestTimer] = useState(0);
  useEffect(() => {
    setMaxRestTimer(prev => localRestTimer === 0 ? 0 : Math.max(prev, localRestTimer));
  }, [localRestTimer]);

  if (restTargetTime === null) return null;

  return (
    <div className={`w-full relative flex items-stretch justify-between rounded-2xl shadow-xl transition-colors overflow-hidden border ${
      localRestTimer <= 0 ? 'bg-amber-500 border-amber-500 text-white' :
      `${t.bgAccentSoft} ${t.borderAccent}`
    }`}>
      {localRestTimer > 0 && maxRestTimer > 0 && (
        <div 
          className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-linear pointer-events-none ${theme === 'dark' ? 'bg-white/15' : 'bg-black/10'}`}
          style={{ width: `${Math.min(100, Math.max(0, ((maxRestTimer - localRestTimer) / maxRestTimer) * 100))}%` }}
        />
      )}
      <button 
        type="button" 
        onClick={(e) => { 
          e.stopPropagation(); 
          playSoundEffect('click', soundEnabled);
          setRestTargetTime(prev => (prev || Date.now()) - 5000); 
        }} 
        className={`relative z-10 w-16 sm:w-20 flex items-center justify-center bg-transparent ${theme === 'dark' ? 'hover:bg-white/10 active:bg-white/20 border-white/15' : 'hover:bg-black/10 active:bg-black/20 border-black/10'} ${localRestTimer <= 0 ? 'text-white' : t.textMain} font-black transition-colors border-r h2 select-none`}
        title="Kurangi 5 detik"
      >
        -5s
      </button>
      <button 
        type="button" 
        onClick={() => {
          playSoundEffect('click', soundEnabled);
          setRestTargetTime(null);
        }} 
        className={`relative z-10 flex-1 py-4 flex items-center justify-center font-black h2 ${localRestTimer <= 0 ? 'text-white' : t.textMain} ${theme === 'dark' ? 'active:bg-white/10' : 'active:bg-black/10'} transition-colors gap-2 select-none`}
        title="Lewati istirahat dan lanjut ke set berikutnya"
      >
        <Clock size={20} className={localRestTimer <= 0 ? 'text-white' : t.textAccent} />
        <span>ISTIRAHAT {formatTime(Math.max(0, localRestTimer))}</span>
      </button>
      <button 
        type="button" 
        onClick={(e) => { 
          e.stopPropagation(); 
          playSoundEffect('click', soundEnabled);
          setRestTargetTime(prev => (prev || Date.now()) + 5000); 
        }} 
        className={`relative z-10 w-16 sm:w-20 flex items-center justify-center bg-transparent ${theme === 'dark' ? 'hover:bg-white/10 active:bg-white/20 border-white/15' : 'hover:bg-black/10 active:bg-black/20 border-black/10'} ${localRestTimer <= 0 ? 'text-white' : t.textMain} font-black transition-colors border-l h2 select-none`}
        title="Tambah 5 detik"
      >
        +5s
      </button>
    </div>
  );
};

const ImmersiveWeightPickerCell = React.memo(function ImmersiveWeightPickerCell({
  itemSet,
  activeSetIdx,
  ex,
  eqConf,
  isImp,
  theme,
  t,
  showWeightInfo,
  setShowWeightInfo,
  onSetChange
}) {
  const [liveW, setLiveW] = useState(null);
  const onSetChangeRef = React.useRef(onSetChange);
  onSetChangeRef.current = onSetChange;
  const exRef = React.useRef(ex);
  exRef.current = ex;
  const setIdxRef = React.useRef(activeSetIdx);
  setIdxRef.current = activeSetIdx;
  const isImpRef = React.useRef(isImp);
  isImpRef.current = isImp;

  const handleLiveEnd = React.useCallback(() => setLiveW(null), []);
  const handleWeightCommit = React.useCallback((val) => {
    setLiveW(null);
    const curEx = exRef.current;
    if (!curEx) return;
    const stored = isImpRef.current ? Number((val / 2.20462).toFixed(2)) : val;
    onSetChangeRef.current?.(curEx.id, setIdxRef.current, 'w', stored, curEx);
  }, []);

  const pickerValue = isImp ? Math.round(Number(itemSet?.w || 0) * 2.20462 * 10) / 10 : (itemSet?.w || 0);
  const rawDisplayW = liveW !== null ? liveW : pickerValue;
  const effectiveKg = isImp ? (Number(rawDisplayW || 0) / 2.20462) : Number(rawDisplayW || 0);
  const actW = liveW !== null 
    ? calculateActualWeight(effectiveKg, eqConf) 
    : getSetActualWeight(itemSet, eqConf);
  const hasWeightDiff = eqConf.baseWeight > 0 && actW > 0;
  const stepVal = eqConf.increment || (isImp ? 5 : 2.5);
  const maxVal = isImp ? 440 : 200;

  return (
    <div className="flex-1 flex flex-col items-center relative">
      <div className="h-7 mb-2 flex items-center justify-center gap-1.5 relative z-30">
        <span className="body-md uppercase font-bold">{isImp ? 'LBS' : 'KG'}</span>
        <div className="relative">
          <button 
            type="button"
            onClick={(e) => { e.stopPropagation(); setShowWeightInfo(prev => !prev); }}
            className={`p-0.5 rounded-full transition-colors ${showWeightInfo ? 'text-sky-400 scale-110' : 'text-slate-400 hover:text-sky-400'}`}
            title="Info Beban Total"
          >
            <Info size={14} strokeWidth={2.2} />
          </button>

          {showWeightInfo && (
            <>
              <div 
                className="fixed inset-0 z-30 bg-transparent overscroll-contain touch-none" data-close-modal="true"
                onClick={(e) => { e.stopPropagation(); setShowWeightInfo(false); }} 
              />
              <div 
                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-max max-w-[240px] px-3.5 py-2 rounded-2xl bg-[#0a1022]/95 border border-white/15 text-left shadow-2xl shadow-black/80 z-40 animate-in fade-in zoom-in-95 duration-150 pointer-events-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="font-bold text-xs text-sky-400 whitespace-nowrap">
                  {eqConf.inputRule === 'plates_total' || eqConf.inputRule === 'total_plates' ? 'Input Total Plat 2 Sisi' :
                   eqConf.inputRule === 'plate_per_side' ? 'Input Plat 1 Sisi' :
                   eqConf.inputRule === 'pin' ? 'Input Pin Beban' :
                   eqConf.inputRule === 'per_side_or_pin' ? (eqConf.baseWeight > 0 ? 'Input Plat / Pin' : 'Input Beban 1 Sisi / Pin') :
                   eqConf.inputRule === 'dumbbell_single' ? 'Input 1 Dumbbell' :
                   eqConf.inputRule === 'bodyweight_plus' ? 'Input Tambahan Beban' :
                   `Input ${eqConf.label}`}
                </div>
                {eqConf.baseWeight > 0 && (
                  <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-300 font-medium">
                    <span>{getBaseWeightLabel(eqConf)}</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <ScrollPicker 
        value={pickerValue}
        onLiveChange={setLiveW}
        onLiveEnd={handleLiveEnd}
        onChange={handleWeightCommit}
        min={0} max={maxVal} step={stepVal} width="w-full" theme={theme} t={t}
      />
      {hasWeightDiff && (
        <div className="h-5 mt-1 flex items-center justify-center">
          <span className="text-xs text-sky-400 font-bold">
            Total: {isImp ? Number((actW * 2.20462).toFixed(1)) + ' lbs' : actW + ' kg'}
          </span>
        </div>
      )}
    </div>
  );
});

const ImmersiveWorkout = ({
  t,
  units,
  programs,
  activeProgramId,
  activeProgramsList,
  extraExercises,
  skippedExercises,
  exerciseLogs,
  exerciseLibrary,
  onSetChange,
  onToggleSet,
  onSkipSet,
  onClose,
  onSaveWorkout,
  onCancelWorkout,
  soundEnabled,
  onOpenDetail,
  isClosing,
  workoutStartTime,
  restTargetTime,
  setRestTargetTime,
  gymProfiles,
  activeGymId,
  showSupersetToast,
  getOverloadHint,
  getSetLogs,
  history,
  userProfile,
  activeExerciseId,
  onActiveExercise,
  onUpdateExercise,
  wellness,
  selectedDate
}) => {

  // 1. Gather all active exercise groups
  const validExercises = useMemo(() => {
    const baseExercises = activeProgramsList 
      ? activeProgramsList.flatMap(p => p.exercises || [])
      : (programs.find(p => p.id === activeProgramId) || programs[0])?.exercises || [];
    return [...baseExercises, ...extraExercises].filter(ex => !skippedExercises[ex.id]);
  }, [activeProgramsList, activeProgramId, programs, extraExercises, skippedExercises]);

  // Helper tunggal untuk membaca log latihan dengan dukungan format compound key, originalId, dan fallback template
  const getLogsForEx = (exItem) => {
    if (!exItem) return [];
    if (getSetLogs) {
      const sets = getSetLogs(exItem);
      if (sets && sets.length > 0) return sets;
    }
    if (exerciseLogs[exItem.id]) return exerciseLogs[exItem.id];
    if (exItem.originalId && exerciseLogs[exItem.originalId]) return exerciseLogs[exItem.originalId];
    if (exItem.workoutId) {
      const key = `${exItem.originalId || exItem.id}-${exItem.workoutId}`;
      if (exerciseLogs[key]) return exerciseLogs[key];
    }
    const targetPlan = resolveExerciseProgressiveTarget({
      ex: exItem,
      history,
      exerciseLibrary,
      programs,
      extraExercises,
      gymProfiles,
      activeGymId,
      userProfile,
      isImperial: units?.weight === 'lbs',
      wellness: wellness || (selectedDate && history?.[selectedDate]?.wellness) || null,
    });
    const suggestedWeight = targetPlan.inputWeight;
    const suggestedReps = targetPlan.targetReps;
    const eqConf = targetPlan.eqConf || getEquipmentConfig(gymProfiles, activeGymId, exItem, userProfile);
    const total_w = targetPlan.totalWeight;
    return Array.from({length: exItem.sets || 3}).map(() => ({
      w: suggestedWeight,
      input_w: suggestedWeight,
      base_w: eqConf.baseWeight,
      ratio: eqConf.ratio,
      total_w: total_w,
      r: suggestedReps,
      d: resolveDefaultExerciseDuration(exItem),
      done: false
    }));
  };

  const isExerciseFullyDone = (eItem) => {
    if (!eItem) return false;
    if (skippedExercises[eItem.id] || (eItem.originalId && skippedExercises[eItem.originalId])) return true;
    const logs = getLogsForEx(eItem);
    return logs.length > 0 && logs.every(s => s.done || s.skipped);
  };

  // Dihitung sekali saat mode immersive dibuka: mulai dari latihan yang SEDANG dikerjakan
  // atau latihan PERTAMA yang BELUM selesai (tidak pernah melompat ke latihan yang sudah selesai).
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (activeExerciseId) {
       const idx = validExercises.findIndex(ex => ex.id === activeExerciseId || ex.originalId === activeExerciseId);
       if (idx !== -1) {
         if (!isExerciseFullyDone(validExercises[idx])) return idx;
       }
    }
    const firstIncompleteIdx = validExercises.findIndex(ex => !isExerciseFullyDone(ex));
    if (firstIncompleteIdx !== -1) return firstIncompleteIdx;
    return validExercises.length > 0 ? validExercises.length - 1 : 0;
  });
  
  const ex = validExercises[currentIndex];
  const exType = ex ? resolveExerciseKind(ex) : 'weight';
  const isCardio = exType === 'cardio';

  // activeExerciseId dulu berarti "set terakhir yang dicentang", bukan "latihan yang sedang
  // dibuka" — tombol LATIHAN BERIKUTNYA cuma menggeser currentIndex lokal. Akibatnya minimize lalu
  // buka lagi selalu mendarat di latihan yang BARU SAJA selesai (initializer di atas memprioritaskan
  // activeExerciseId dan langsung return), dan notifikasi ikut menyebut latihan yang salah.
  // Dengan lapor balik di sini, satu id itu jadi penanda posisi yang sesungguhnya.
  useEffect(() => {
    if (ex?.id) onActiveExercise?.(ex.id);
  }, [ex?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const isSavingRef = React.useRef(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const lastCelebrated10RMByExRef = React.useRef({});
  const lastUserSetCheckAtRef = React.useRef(0);

  useEffect(() => {
    if (!ex) return;
    const hint = getOverloadHint ? getOverloadHint(ex) : null;
    if (hint?.isNewRecord) {
      if (typeof window !== 'undefined' && !window.logymCelebrated10RM) {
        window.logymCelebrated10RM = {};
      }
      const todayStr = getLocalYMD(new Date());
      const currentVal = Number(hint.rm10Number) || parseFloat(hint.rm10) || (hint.targetRepsNumber || 1);
      const alreadyCelebrated = Math.max(
        lastCelebrated10RMByExRef.current[ex.id] || 0,
        (typeof window !== 'undefined' && Number(window.logymCelebrated10RM?.[ex.id])) || 0,
        readCelebrated10RM(ex.id, todayStr)
      );

      if (currentVal > 0 && currentVal > alreadyCelebrated) {
        lastCelebrated10RMByExRef.current[ex.id] = currentVal;
        if (typeof window !== 'undefined') {
          window.logymCelebrated10RM[ex.id] = currentVal;
        }
        writeCelebrated10RM(ex.id, currentVal, todayStr);

        const justCheckedSet = lastUserSetCheckAtRef.current > 0 && (Date.now() - lastUserSetCheckAtRef.current) < 3000;
        lastUserSetCheckAtRef.current = 0;
        if (justCheckedSet) {
          playSoundEffect('success', soundEnabled);
          setShowHint(true);
        }
      }
    }
  }, [ex, exerciseLogs, soundEnabled, getOverloadHint]);

  // Rest Timer will be handled globally in App.jsx but we can display it here if passed as prop

  const [activeSetDetail, setActiveSetDetail] = useState(null);
  const [showIntensityInfo, setShowIntensityInfo] = useState(false);
  const [rpeMode, setRpeMode] = useState(() => {
    return localStorage.getItem('logym_rpe_mode') !== 'false';
  });

  const handleSaveSetDetail = (exId, setIdx, details) => {
    if (details.isCardio) {
      if (details.heartRate !== undefined) onSetChange(exId, setIdx, 'heartRate', details.heartRate);
      if (details.elevation !== undefined) onSetChange(exId, setIdx, 'elevation', details.elevation);
      if (details.incline !== undefined) onSetChange(exId, setIdx, 'incline', details.incline);
    } else {
      onSetChange(exId, setIdx, 'notes', details.notes);
      onSetChange(exId, setIdx, 'rir', details.rir);
      onSetChange(exId, setIdx, 'rpe', details.rpe);
    }
    setActiveSetDetail(null);
  };

  const formatTime = (totalSeconds) => {
    const isNegative = totalSeconds < 0;
    const absSeconds = Math.abs(totalSeconds);
    const hrs = Math.floor(absSeconds / 3600);
    const m = Math.floor((absSeconds % 3600) / 60).toString().padStart(2, '0');
    const s = (absSeconds % 60).toString().padStart(2, '0');
    if (hrs > 0) return `${isNegative ? '-' : ''}${hrs}:${m}:${s}`;
    return `${isNegative ? '-' : ''}${m}:${s}`;
  };


  const [showWeightInfo, setShowWeightInfo] = useState(false);

  const [selectedSetIdx, setSelectedSetIdx] = useState(null);

  useEffect(() => {
    setSelectedSetIdx(null);
  }, [currentIndex]);

  // 3. Current Set Logic (dihitung 1x per render, bukan 6-7x)
  const logs = ex ? getLogsForEx(ex) : [];
  const eqConf = React.useMemo(
    () => (ex ? getEquipmentConfig(gymProfiles, activeGymId, ex, userProfile) : { baseWeight: 0, ratio: 1, increment: 2.5 }),
    [gymProfiles, activeGymId, ex, userProfile]
  );

  let activeSetIdx = 0;
  if (ex) {
     const incompleteIdx = logs.findIndex(s => !s.done);
     const defaultIdx = incompleteIdx !== -1 ? incompleteIdx : Math.max(0, logs.length - 1);
     if (selectedSetIdx !== null && selectedSetIdx >= 0 && selectedSetIdx < logs.length) {
       activeSetIdx = selectedSetIdx;
     } else {
       activeSetIdx = defaultIdx;
     }
  }

  const activeSet = logs[activeSetIdx];
  const isAllDone = ex && logs.length > 0 && logs.every(s => s.done || s.skipped);

  const handleCardioChangeRef = React.useRef(null);
  const onSetChangeRef = React.useRef(onSetChange);
  onSetChangeRef.current = onSetChange;
  const curExRef = React.useRef(ex);
  curExRef.current = ex;
  const activeSetIdxRef = React.useRef(activeSetIdx);
  activeSetIdxRef.current = activeSetIdx;

  const handleDistancePick = React.useCallback((val) => handleCardioChangeRef.current?.('distance', val), []);
  const handleDurationPick = React.useCallback((val) => handleCardioChangeRef.current?.('duration', val), []);
  const handleSpeedPick = React.useCallback((val) => handleCardioChangeRef.current?.('speed', val), []);
  const handleTimeDurPick = React.useCallback((val) => {
    const curEx = curExRef.current;
    if (curEx) onSetChangeRef.current?.(curEx.id, activeSetIdxRef.current, 'd', val, curEx);
  }, []);
  const handleRepsPick = React.useCallback((val) => {
    const curEx = curExRef.current;
    if (curEx) onSetChangeRef.current?.(curEx.id, activeSetIdxRef.current, 'r', val, curEx);
  }, []);

  const [activeTimer, setActiveTimer] = React.useState(() => {
     if (window.logymActiveTimer && window.logymActiveTimer.exId === ex?.id) {
         return { ...window.logymActiveTimer.timer, exId: ex?.id };
     }
     return { idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null };
  });

  React.useEffect(() => {
    if (window.logymActiveTimer && window.logymActiveTimer.exId === ex?.id) {
      setActiveTimer({ ...window.logymActiveTimer.timer, exId: ex?.id });
    } else {
      setActiveTimer({ idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null });
    }
  }, [ex?.id]);

  const handleTimerEnd = React.useCallback(() => {
     const completedIdx = activeTimer.idx !== null ? activeTimer.idx : activeSetIdx;
     const timerExId = activeTimer.exId;
     setActiveTimer({ idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null });
     if (ex && onToggleSet && (!timerExId || timerExId === ex.id)) {
        let siblingIds = null;
        if (ex.supersetId) {
           siblingIds = validExercises.filter(e => e.supersetId === ex.supersetId).map(e => e.id);
        }
        lastUserSetCheckAtRef.current = Date.now();
        onToggleSet(ex.id, completedIdx, siblingIds, ex);
     }
  }, [activeTimer.idx, activeTimer.exId, activeSetIdx, ex, onToggleSet, validExercises]);

  React.useEffect(() => {
    if (activeTimer.idx !== null && activeTimer.exId === ex?.id) {
       window.logymActiveTimer = { exId: ex?.id, timer: { ...activeTimer, exId: ex?.id } };
       window.dispatchEvent(new CustomEvent('logym_active_timer_change'));
    } else if (window.logymActiveTimer?.exId === ex?.id && activeTimer.idx === null) {
       window.logymActiveTimer = null;
       window.dispatchEvent(new CustomEvent('logym_active_timer_change'));
    }
  }, [activeTimer, ex?.id]);

  React.useEffect(() => {
    const handleTimerChange = () => {
      if (window.logymActiveTimer && window.logymActiveTimer.exId === ex?.id) {
        setActiveTimer({ ...window.logymActiveTimer.timer, exId: ex?.id });
      } else if (!window.logymActiveTimer && activeTimer.idx !== null) {
        setActiveTimer({ idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null });
      }
    };
    window.addEventListener('logym_active_timer_change', handleTimerChange);
    return () => window.removeEventListener('logym_active_timer_change', handleTimerChange);
  }, [ex?.id, activeTimer.idx]);

  const toggleTimer = (setIdx, duration, isCardio = false) => {
    playSoundEffect('click', soundEnabled);
    if (activeTimer.idx === setIdx) {
        if (activeTimer.mode === 'up') {
            const elapsed = Math.floor((Date.now() - activeTimer.startTime) / 1000);
            const elapsedMins = Number((elapsed / 60).toFixed(2));
            if (isCardio) {
                handleCardioChange('duration', elapsedMins);
            } else {
                onSetChange(ex.id, setIdx, 'd', elapsed);
            }
        }
        setActiveTimer({ idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null });
    } else {
        const d = Number(duration || 0);
        if (d > 0) {
           const timeInSeconds = isCardio ? Math.round(d * 60) : Math.round(d);
           setActiveTimer({ idx: setIdx, targetTime: Date.now() + timeInSeconds * 1000, mode: 'down', exId: ex?.id ?? null }); 
        } else {
           setActiveTimer({ idx: setIdx, startTime: Date.now(), mode: 'up', exId: ex?.id ?? null }); 
        }
    }
  };

  const [isTreadmillMode, setIsTreadmillMode] = React.useState(() => 
    ex?.isTreadmillMode ?? (ex?.name || '').toLowerCase().includes('treadmill')
  );
  
  React.useEffect(() => {
    if (ex) setIsTreadmillMode(ex.isTreadmillMode ?? (ex.name || '').toLowerCase().includes('treadmill'));
  }, [ex?.name, ex?.isTreadmillMode]);

  const handleToggleTreadmill = () => {
    const newMode = !isTreadmillMode;
    setIsTreadmillMode(newMode);
    onUpdateExercise?.({ ...ex, isTreadmillMode: newMode });
  };

  const resolvedEx = React.useMemo(() => {
    if (!ex) return null;
    const canonical = canonicalizeExercise(ex);
    const masterMatch = findMatchingMasterExercise(canonical, defaultMasterExercises);
    const apiExercises = getCachedExercises();
    const apiMatch = findMatchingMasterExercise(canonical, apiExercises);
    return {
      ...apiMatch,
      ...masterMatch,
      ...canonical,
      videoUrl: (masterMatch && masterMatch.videoUrl !== undefined) ? masterMatch.videoUrl : (canonical.videoUrl || apiMatch?.videoUrl || ''),
      thumbnailUrl: (masterMatch && masterMatch.thumbnailUrl !== undefined) ? masterMatch.thumbnailUrl : (canonical.thumbnailUrl || masterMatch?.gifUrl || apiMatch?.thumbnailUrl || apiMatch?.gifUrl || ''),
      gifUrl: masterMatch?.gifUrl || canonical.gifUrl || apiMatch?.gifUrl || '',
      ytVideo: (masterMatch && masterMatch.ytVideo !== undefined) ? masterMatch.ytVideo : (canonical.ytVideo || apiMatch?.ytVideo || ''),
    };
  }, [ex]);

  const parseMedia = (exercise) => {
    if (!exercise) return [];
    let items = [];

    // 1. Video AI / Terproteksi (.hxdat / MP4 / WebM)
    if (exercise.videoUrl) {
      const urls = exercise.videoUrl.split(/(?:,|\s)+/).filter(v => v.trim());
      urls.forEach(u => {
        if (u.match(/\.(mp4|webm|hxdat)$/i)) {
          if (!items.some(it => it.url === u)) items.push({ type: 'video', url: u });
        }
      });
    }

    if (exercise.gifUrl && exercise.gifUrl.match(/\.(mp4|webm|hxdat)$/i)) {
      if (!items.some(it => it.url === exercise.gifUrl)) {
        items.push({ type: 'video', url: exercise.gifUrl });
      }
    }

    // 2. ExerciseDB Animated GIF / Motion Loop (selalu ditaruh di akhir jika ada video)
    const exId = exercise.exerciseId || resolveExerciseDbId(exercise) || (exercise.id && String(exercise.id).startsWith('edb-') ? String(exercise.id).replace(/^edb-/, '') : null);
    const rawGif = exercise.gifUrl || '';
    let loopExId = exId ? String(exId).replace(/^edb-/, '').trim() : null;
    let loopGif = null;

    if (rawGif.endsWith('.gif')) {
      if (!items.some(it => it.url === rawGif)) {
        items.push({ type: 'image', url: rawGif });
      }
    } else {
      if (rawGif.includes('/0.jpg') || rawGif.includes('/1.jpg')) {
        loopGif = rawGif;
        const match = rawGif.match(/exercises\/([^/]+)\/[01]\.jpg/);
        if (match) loopExId = match[1];
      } else if (loopExId && !loopExId.match(/^\d+$/)) {
        loopGif = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${loopExId}/0.jpg`;
      }

      if (loopExId || loopGif) {
        if (!items.some(it => it.type === 'motion-loop')) {
          items.push({ type: 'motion-loop', exerciseId: loopExId, gifUrl: loopGif, url: loopGif });
        }
      }
    }

    // 3. Fallback: Thumbnail diam HANYA jika tidak ada video maupun motion loop
    if (items.length === 0) {
      const fallbackImg = exercise.thumbnailUrl || exercise.gifUrl;
      if (fallbackImg && !fallbackImg.match(/\.(mp4|webm|hxdat)$/i)) {
        items.push({ type: 'image', url: fallbackImg });
      }
    }

    return items;
  };

  const mediaItems = React.useMemo(() => parseMedia(resolvedEx), [resolvedEx]);
  const [ytLoaded, setYtLoaded] = React.useState(false);
  // (activeExerciseIdx dihapus: state kembar dari currentIndex yang tidak pernah dibaca
  //  maupun ditulis di mana pun.)
  const [activeMediaIndex, setActiveMediaIndex] = React.useState(0);
  
  React.useEffect(() => {
    setActiveMediaIndex(0);
    setShowHint(false);
  }, [currentIndex]);

  React.useEffect(() => {
    setYtLoaded(false);
  }, [activeMediaIndex, currentIndex]);

  const handleMinimize = () => {
    playSoundEffect('click', soundEnabled);
    onClose(ex?.id || ex?.originalId);
  };

  const activeMedia = mediaItems[activeMediaIndex];

  // Active Media Playback Logic
  React.useEffect(() => {
    const iframes = document.querySelectorAll('.immersive-video-iframe');
    
    iframes.forEach((iframe, idx) => {
      try {
        if (idx === activeMediaIndex) {
          iframe.contentWindow?.postMessage('{"event":"command","func":"playVideo","args":""}', '*');
        } else {
          iframe.contentWindow?.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
        }
      } catch {}
    });
  }, [activeMediaIndex, currentIndex]);

  // Swipe Logic on Center Visual (Video & Image)
  const touchStateRef = React.useRef({
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    startTime: 0,
    isDragging: false,
    direction: null, // 'horizontal' | 'vertical' | null
  });

  // Track swipe carousel directly via DOM ref (0 React re-renders saat geser horizontal)
  const mediaTrackRef = React.useRef(null);
  const mediaCount = Math.max(1, mediaItems.length);
  const baseMediaPct = activeMediaIndex * (100 / mediaCount);

  React.useLayoutEffect(() => {
    const el = mediaTrackRef.current;
    if (!el) return;
    el.style.transition = 'transform 260ms cubic-bezier(0.25, 1, 0.5, 1)';
    el.style.transform = `translate3d(-${baseMediaPct}%, 0, 0)`;
  }, [baseMediaPct]);

  const onTouchStart = (e) => {
    if (diLuarImmersive(e)) return;
    const touch = e.targetTouches[0];
    touchStateRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      currentX: touch.clientX,
      currentY: touch.clientY,
      startTime: Date.now(),
      isDragging: true,
      direction: null,
    };
  };

  const onTouchMove = (e) => {
    if (!touchStateRef.current.isDragging || diLuarImmersive(e)) return;
    const touch = e.targetTouches[0];
    const curX = touch.clientX;
    const curY = touch.clientY;
    touchStateRef.current.currentX = curX;
    touchStateRef.current.currentY = curY;

    const diffX = curX - touchStateRef.current.startX;
    const diffY = curY - touchStateRef.current.startY;

    // Kunci arah geser setelah gerakan awal > 6px
    if (!touchStateRef.current.direction) {
      if (Math.abs(diffX) > 6 || Math.abs(diffY) > 6) {
        touchStateRef.current.direction = Math.abs(diffX) >= Math.abs(diffY) ? 'horizontal' : 'vertical';
      }
    }

    // Jika horizontal & ada lebih dari 1 media: geser track langsung di GPU layer tanpa re-render React
    if (touchStateRef.current.direction === 'horizontal' && mediaItems.length > 1) {
      if (e.cancelable) e.preventDefault();
      const clampedOffset = Math.max(-140, Math.min(140, diffX));
      const el = mediaTrackRef.current;
      if (el) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(calc(-${baseMediaPct}% + ${clampedOffset}px), 0, 0)`;
      }
      return;
    }

    // Jika vertikal ke bawah: minimize saat ditarik > 45px
    if (touchStateRef.current.direction === 'vertical' && diffY > 45 && diffY > Math.abs(diffX) * 1.4) {
      touchStateRef.current.isDragging = false;
      const el = mediaTrackRef.current;
      if (el) {
        el.style.transition = 'transform 260ms cubic-bezier(0.25, 1, 0.5, 1)';
        el.style.transform = `translate3d(-${baseMediaPct}%, 0, 0)`;
      }
      playSoundEffect('click', soundEnabled);
      handleMinimize();
    }
  };

  const onTouchEnd = () => {
    if (!touchStateRef.current.isDragging) return;
    const { startX, startY, currentX, currentY, startTime, direction } = touchStateRef.current;
    touchStateRef.current.isDragging = false;

    const deltaX = currentX - startX;
    const deltaY = currentY - startY;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocityX = Math.abs(deltaX) / elapsed; // px per ms

    const el = mediaTrackRef.current;
    if (el) {
      el.style.transition = 'transform 260ms cubic-bezier(0.25, 1, 0.5, 1)';
      el.style.transform = `translate3d(-${baseMediaPct}%, 0, 0)`;
    }

    // 1. Geser Horizontal -> ganti media (sangat ringan & responsif)
    if (direction === 'horizontal' || Math.abs(deltaX) > Math.abs(deltaY)) {
      const isFlick = velocityX > 0.25;
      const threshold = isFlick ? 18 : 28; // Cukup 18-28px, tidak butuh tarikan panjang
      if (mediaItems.length > 1) {
        if (deltaX < -threshold) {
          playSoundEffect('click', soundEnabled);
          setActiveMediaIndex(prev => prev < mediaItems.length - 1 ? prev + 1 : 0);
          return;
        } else if (deltaX > threshold) {
          playSoundEffect('click', soundEnabled);
          setActiveMediaIndex(prev => prev > 0 ? prev - 1 : mediaItems.length - 1);
          return;
        }
      }
    }

    // 2. Geser Vertikal ke bawah -> minimize
    if (deltaY > 45 && deltaY > Math.abs(deltaX) * 1.3) {
      playSoundEffect('click', soundEnabled);
      handleMinimize();
    }
  };

  // Top bar swipe logic using ref (0 re-renders saat menarik header ke bawah)
  const rootRef = React.useRef(null);
  const topTouchRef = React.useRef({ startX: null, startY: null, endX: null, endY: null });

  const diLuarImmersive = (e) => {
    const el = e.target;
    if (!(el instanceof Node)) return false;
    return !!(rootRef.current && !rootRef.current.contains(el));
  };

  const onTopBarTouchStart = (e) => {
    if (activeSetDetail !== null || showFinishConfirm) return;
    if (diLuarImmersive(e)) return;
    if (e.target.closest('button') || e.target.closest('input')) return;
    topTouchRef.current = {
      startX: e.targetTouches[0].clientX,
      startY: e.targetTouches[0].clientY,
      endX: null,
      endY: null,
    };
  };

  const onTopBarTouchMove = (e) => {
    if (activeSetDetail !== null || showFinishConfirm) return;
    const tState = topTouchRef.current;
    if (tState.startY === null) return;
    const curX = e.targetTouches[0].clientX;
    const curY = e.targetTouches[0].clientY;
    tState.endX = curX;
    tState.endY = curY;

    // Langsung minimize seketika dari area header saat ditarik ke bawah > 40px!
    if ((curY - tState.startY) > 40 && (curY - tState.startY) > Math.abs(curX - (tState.startX || curX)) * 1.1) {
      topTouchRef.current = { startX: null, startY: null, endX: null, endY: null };
      playSoundEffect('click', soundEnabled);
      handleMinimize();
    }
  };

  const onTopBarTouchEnd = () => {
    const tState = topTouchRef.current;
    if (activeSetDetail !== null || showFinishConfirm || tState.startY === null || tState.endY === null) return;
    const deltaY = tState.endY - tState.startY; // positive = swipe down
    const deltaX = (tState.endX !== null && tState.startX !== null) ? tState.endX - tState.startX : 0;
    topTouchRef.current = { startX: null, startY: null, endX: null, endY: null };
    
    // Tarik ke bawah > 40px dan arah dominan ke bawah -> Langsung Minimize!
    if (deltaY > 40 && deltaY > Math.abs(deltaX) * 1.1) {
      playSoundEffect('click', soundEnabled);
      handleMinimize();
    }
  };

  // Helper untuk mencari latihan berikutnya yang BELUM selesai (melompati latihan yang sudah tuntas)
  const getNextIncompleteExIndex = (fromIdx) => {
    if (!validExercises || validExercises.length === 0) return -1;
    // 1. Cari maju dari latihan berikutnya sampai akhir daftar
    for (let i = fromIdx + 1; i < validExercises.length; i++) {
      if (!isExerciseFullyDone(validExercises[i])) return i;
    }
    // 2. Wrap-around: cari dari awal daftar sampai sebelum indeks saat ini
    for (let i = 0; i < fromIdx; i++) {
      if (!isExerciseFullyDone(validExercises[i])) return i;
    }
    // 3. Semua latihan dalam sesi sudah selesai
    return -1;
  };

  const isAllWorkoutDone = React.useMemo(
    () => validExercises.length > 0 && validExercises.every(eItem => isExerciseFullyDone(eItem)),
    [validExercises, skippedExercises, exerciseLogs, getSetLogs] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const handleNextEx = () => {
    playSoundEffect('click', soundEnabled);
    const nextIncompleteIdx = getNextIncompleteExIndex(currentIndex);
    if (nextIncompleteIdx !== -1) {
      setCurrentIndex(nextIncompleteIdx);
    } else {
      setShowFinishConfirm(true);
    }
  };

  const handlePrevSet = () => {
    playSoundEffect('click', soundEnabled);
    setSelectedSetIdx(null);
    const targetSetIdx = isAllDone ? Math.max(0, activeSetIdx) : activeSetIdx - 1;
    if (targetSetIdx >= 0 && (!isAllDone || logs.length > 0)) {
       const itemLogs = getLogsForEx(ex);
       if (itemLogs[targetSetIdx]?.done || itemLogs[targetSetIdx]?.skipped) {
          let siblingIds = null;
          if (ex.supersetId) {
             siblingIds = validExercises.filter(e => e.supersetId === ex.supersetId).map(e => e.id);
          }
          onToggleSet(ex.id, targetSetIdx, siblingIds, ex);
       }
    } else if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const advanceAfterSet = () => {
    if (ex.supersetId) {
      const supersetGroup = validExercises.filter(e => e.supersetId === ex.supersetId);
      const mySupersetIdx = supersetGroup.findIndex(e => e.id === ex.id);
      const isLastSibling = mySupersetIdx === supersetGroup.length - 1;
      
      setTimeout(() => {
        if (isLastSibling) {
          let isAllDone = true;
          supersetGroup.forEach(s => {
              const sLogs = getLogsForEx(s);
              if (sLogs.some(l => !l.done && !l.skipped)) isAllDone = false;
          });
          
          if (!isAllDone) {
            const firstSiblingGlobalIdx = validExercises.findIndex(e => e.id === supersetGroup[0].id);
            setCurrentIndex(firstSiblingGlobalIdx);
          }
        } else {
          setCurrentIndex(currentIndex + 1);
        }
      }, 50);
    }
  };

  const handleCardioChange = (field, val) => {
      if (!ex) return;
      onSetChange(ex.id, activeSetIdx, field, val, ex);
      const s = getLogsForEx(ex)[activeSetIdx] || {};
      let dist = field === 'distance' ? Number(val || 0) : Number(s.distance || 0);
      let dur = field === 'duration' ? Number(val || 0) : Number(s.duration || 0);
      let spd = field === 'speed' ? Number(val || 0) : Number(s.speed || 0);

      if (field === 'speed' && dur > 0) {
         const newDist = (val * (dur / 60)).toFixed(2);
         onSetChange(ex.id, activeSetIdx, 'distance', Number(newDist));
      }
      else if (field === 'distance' && dur > 0) {
         const newSpd = (val / (dur / 60)).toFixed(1);
         onSetChange(ex.id, activeSetIdx, 'speed', Number(newSpd));
      }
      else if (field === 'duration') {
         if (isTreadmillMode && spd > 0) {
            const newDist = (spd * (val / 60)).toFixed(2);
            onSetChange(ex.id, activeSetIdx, 'distance', Number(newDist));
         } else if (val > 0 && ((!isTreadmillMode && dist > 0) || (dist > 0 && spd === 0))) {
            const newSpd = (dist / (val / 60)).toFixed(1);
            onSetChange(ex.id, activeSetIdx, 'speed', Number(newSpd));
         }
      }
  };
  handleCardioChangeRef.current = handleCardioChange;

  const handleDoneClick = () => {
    if (!ex) return;
    if (restTargetTime !== null && setRestTargetTime) {
      setRestTargetTime(null);
    }
    playSoundEffect('done_set', soundEnabled);
    const itemLogs = getLogsForEx(ex);
    const curSet = itemLogs[activeSetIdx] || {};

    // 1. Jika timer sedang berjalan di set ini saat Done ditekan:
    if (activeTimer.idx === activeSetIdx) {
      if (activeTimer.mode === 'up' && activeTimer.startTime) {
        const elapsed = Math.floor((Date.now() - activeTimer.startTime) / 1000);
        const elapsedMins = Number((elapsed / 60).toFixed(2));
        if (exType === 'cardio') {
          handleCardioChange('duration', elapsedMins);
        } else {
          onSetChange(ex.id, activeSetIdx, 'd', elapsed);
        }
      }
      setActiveTimer({ idx: null, targetTime: null, startTime: null, mode: 'down', exId: ex?.id ?? null });
    }
    // 2. Jika kardio, durasi set masih kosong/0, dan sesi sedang aktif:
    else if (!curSet.done && exType === 'cardio' && !(Number(curSet.duration) > 0) && workoutStartTime) {
      let prevStamp = workoutStartTime;
      for (let i = 0; i < activeSetIdx; i++) {
        if (itemLogs[i]?.done && Number(itemLogs[i]?.at) > 0) {
          prevStamp = Math.max(prevStamp, Number(itemLogs[i].at));
        }
      }
      const elapsedMins = Math.max(1, Number(((Date.now() - prevStamp) / 60000).toFixed(2)));
      handleCardioChange('duration', elapsedMins);
    }

    if (!curSet.done) {
      let siblingIds = null;
      if (ex.supersetId) {
         siblingIds = validExercises.filter(e => e.supersetId === ex.supersetId).map(e => e.id);
      }
      lastUserSetCheckAtRef.current = Date.now();
      onToggleSet(ex.id, activeSetIdx, siblingIds, ex);
    }
    setSelectedSetIdx(null);
    advanceAfterSet();
  };

  const handleSkipSet = () => {
    if (!ex) return;
    playSoundEffect('click', soundEnabled);
    if (!isAllDone) {
       onSkipSet(ex.id, activeSetIdx, ex);
       setSelectedSetIdx(null);
       advanceAfterSet();
    }
  };

  if (!ex) return null;

  const isImp = units?.weight === 'lbs';

  const theme = t?.bgApp?.includes('05070d') ? 'dark' : 'light';

  const handleIframeLoad = (e) => {
    try {
      e.target?.contentWindow?.postMessage(JSON.stringify({event: "listening"}), "*");
    } catch {}
  };

  const immersiveContent = (
    <div 
      ref={rootRef}
      className={`fixed inset-0 z-[100] flex flex-col ${t.bgApp} ${t.textMain} overflow-hidden duration-300 ${isClosing ? 'animate-out slide-out-to-bottom-full' : 'animate-in slide-in-from-bottom-full'} no-swipe overscroll-contain`}
    >
      
      {/* TOP HEADER SECTION (WITH SWIPE-DOWN MINIMIZE PROTECTION) */}
      <div 
        className="w-full shrink-0 select-none touch-pan-y"
        onTouchStart={onTopBarTouchStart}
        onTouchMove={onTopBarTouchMove}
        onTouchEnd={onTopBarTouchEnd}
      >
        {/* TOP PULL-DOWN DRAG HANDLE */}
        <div 
          className="w-full flex justify-center pt-2 pb-1 cursor-pointer z-30 shrink-0 select-none touch-pan-y" 
          onClick={() => { playSoundEffect('click', soundEnabled); handleMinimize(); }}
          title="Tarik ke bawah untuk minimize"
        >
          <div className="w-12 h-1.5 rounded-full bg-white/30 hover:bg-white/50 transition-colors" />
        </div>

        {/* HEADER (UNIFIED BAR) */}
        <div className={`flex items-center justify-between px-4 pb-2 w-full z-50 shrink-0`} style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top, 12px))' }}>
          
          {/* Durasi Group */}
          <div className="flex items-center gap-4">
            <LiveWorkoutStats 
              workoutStartTime={workoutStartTime} 
              userProfile={userProfile} 
              validExercises={validExercises} 
              exerciseLogs={exerciseLogs} 
              t={t} 
              formatTime={formatTime} 
            />
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2">
            <button data-close-modal="true" onClick={() => { playSoundEffect('click', soundEnabled); handleMinimize(); }} className={`w-10 h-10 rounded-full ${theme === 'dark' ? 'bg-white/5 hover:bg-white/10' : 'bg-black/5 hover:bg-black/10'} flex items-center justify-center transition shadow-sm`} title="Minimize">
              <Minimize2 size={18} />
            </button>
            <button onClick={() => { playSoundEffect('click', soundEnabled); onCancelWorkout(); }} className={`w-10 h-10 rounded-full ${theme === 'dark' ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400' : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-500'} flex items-center justify-center transition shadow-sm`} title="Batalkan Workout">
              <X size={18} strokeWidth={2.5} />
            </button>
            <button onClick={() => { playSoundEffect('click', soundEnabled); setShowFinishConfirm(true); }} className={`w-10 h-10 rounded-full ${theme === 'dark' ? 'bg-white/5 hover:bg-white/10 text-emerald-400' : 'bg-black/5 hover:bg-black/10 text-[#3b82f6]'} flex items-center justify-center transition shadow-sm`} title="Selesai Workout">
              <Check size={20} strokeWidth={3} />
            </button>
          </div>
        </div>
      </div>

      {/* PROGRESS BAR */}
      <div className="w-full h-1 bg-black/10 dark:bg-white/10 shrink-0">
        <div 
          className="h-full bg-[#3b82f6] transition-all duration-300"
          style={{ width: `${((currentIndex + 1) / validExercises.length) * 100}%` }}
        />
      </div>

      {/* TABLET SPLIT WRAPPER */}
      <div className="flex-1 flex flex-col sm:flex-row w-full overflow-hidden">

        {/* MAIN VISUAL (Center) */}
        <div 
          className="flex-1 relative mt-3 mb-6 sm:mb-4 rounded-3xl mx-4 sm:mr-0 overflow-hidden shadow-lg border border-black/5 dark:border-white/10 group touch-none select-none bg-black"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
        <div 
          ref={mediaTrackRef}
          className="flex h-full w-full"
          style={{ 
            transform: `translate3d(-${baseMediaPct}%, 0, 0)`,
            width: `${mediaCount * 100}%`,
            willChange: mediaCount > 1 ? 'transform' : undefined,
          }}
        >
          {mediaItems.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center">
              <Dumbbell size={80} className="opacity-10" />
            </div>
          ) : (
            mediaItems.map((media, idx) => (
              <div key={idx} className="h-full flex items-center justify-center shrink-0 relative overflow-hidden bg-[#0a0f1d]" style={{ width: `${100 / mediaItems.length}%` }}>
                {media.type === 'video' ? (
                  <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                    {(resolvedEx?.thumbnailUrl || resolvedEx?.gifUrl) && (
                      <img 
                        src={resolvedEx.thumbnailUrl || resolvedEx.gifUrl} 
                        alt="" 
                        aria-hidden="true" 
                        className="absolute inset-0 w-full h-full object-cover opacity-20 blur-md scale-110 pointer-events-none" 
                      />
                    )}
                    <ProtectedLoopVideo
                      src={media.url}
                      poster={resolvedEx?.thumbnailUrl || resolvedEx?.gifUrl || ''}
                      active={idx === activeMediaIndex}
                      onError={() => {
                        if (mediaItems.length > 1) {
                          const loopIdx = mediaItems.findIndex(m => m.type === 'motion-loop');
                          if (loopIdx !== -1 && activeMediaIndex === idx) setActiveMediaIndex(loopIdx);
                        }
                      }}
                      className="immersive-video-html5 relative z-10 w-full h-full object-contain pointer-events-none drop-shadow-2xl"
                    />
                  </div>
                ) : media.type === 'motion-loop' ? (
                  <TwoFrameMotionLoop 
                    exerciseId={media.exerciseId} 
                    gifUrl={media.gifUrl} 
                    fallbackUrl={resolvedEx?.thumbnailUrl || resolvedEx?.gifUrl || ''}
                    name={resolvedEx?.name || ex.name} 
                    className="w-full h-full" 
                  />
                ) : (
                  <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                    <img 
                      src={media.url} 
                      alt="" 
                      aria-hidden="true" 
                      className="absolute inset-0 w-full h-full object-cover opacity-20 blur-md scale-110 pointer-events-none" 
                    />
                    <img 
                      src={media.url} 
                      alt={resolvedEx?.name || ex.name} 
                      className="relative z-10 w-full h-full object-contain pointer-events-none drop-shadow-2xl" 
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Carousel Controls & Edge Tap Zones */}
        {mediaItems.length > 1 && (
          <>
            <button 
              type="button"
              onClick={(e) => { e.stopPropagation(); playSoundEffect('click', soundEnabled); setActiveMediaIndex(prev => prev > 0 ? prev - 1 : mediaItems.length - 1); }}
              aria-label="Media Sebelumnya"
              className="absolute inset-y-12 left-0 w-16 z-20 flex items-center justify-start pl-2 text-white/60 hover:text-white transition-opacity active:scale-95 focus:outline-none"
            >
              <div className="p-1.5 rounded-full bg-black/55 border border-white/10 text-white/90 shadow-lg">
                <ChevronLeft size={18} />
              </div>
            </button>
            <button 
              type="button"
              onClick={(e) => { e.stopPropagation(); playSoundEffect('click', soundEnabled); setActiveMediaIndex(prev => prev < mediaItems.length - 1 ? prev + 1 : 0); }}
              aria-label="Media Berikutnya"
              className="absolute inset-y-12 right-0 w-16 z-20 flex items-center justify-end pr-2 text-white/60 hover:text-white transition-opacity active:scale-95 focus:outline-none"
            >
              <div className="p-1.5 rounded-full bg-black/55 border border-white/10 text-white/90 shadow-lg">
                <ChevronRight size={18} />
              </div>
            </button>
          </>
        )}
        
        {/* Media Indicators */}
        {mediaItems.length > 1 && (
          <div className="absolute top-4 left-0 right-0 flex items-center justify-center gap-1.5 z-20">
            {mediaItems.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  playSoundEffect('click', soundEnabled);
                  setActiveMediaIndex(idx);
                }}
                aria-label={`Media ${idx + 1}`}
                className="p-2 -m-1 flex items-center justify-center focus:outline-none"
              >
                <span
                  className={`h-2 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 ${
                    idx === activeMediaIndex 
                      ? `w-8 ${t.bgAccent} shadow-md` 
                      : 'w-2 bg-white/40 hover:bg-white/70'
                  }`}
                />
              </button>
            ))}
          </div>
        )}
        
        {/* Info Overlay */}
        <div className="absolute top-6 left-5 z-20 flex flex-col items-start drop-shadow-md">
           <span className="text-white text-xs font-bold leading-none drop-shadow-md shadow-black">
             {ex.equipment || 'Lainnya'}
           </span>
        </div>

        <button 
          onClick={() => onOpenDetail(ex)}
          className="absolute top-4 right-4 bg-black/55 border border-white/10 p-2 rounded-xl text-white/85 hover:text-white transition-colors shadow-lg z-20"
        >
          <Info size={24} />
        </button>

        <div className="absolute bottom-0 left-0 w-full p-6 bg-gradient-to-t from-black via-black/80 to-transparent flex items-end justify-between">
          <div className="flex-1 pr-4">
            <div className="flex flex-wrap items-center gap-2 mb-1 font-bold text-white/70 tracking-widest text-xs drop-shadow-md">
              <p className="shrink-0 uppercase">
                EXERCISE {currentIndex + 1} OF {validExercises.length}
              </p>
              {ex.supersetId && (
                <span className={`px-2 py-0.5 rounded-md text-xs font-bold ${t.bgAccent} text-white shadow-[0_0_12px_rgba(255,255,255,0.3)] border border-white/20 shrink-0`}>
                  SUPERSET
                </span>
              )}
            </div>
            <h1 className="h1 text-white leading-tight drop-shadow-lg mb-1">{ex.name}</h1>
          </div>
          
          {/* COACH BUTTON */}
          {ex.type === 'weight' && (
            <div className="relative shrink-0 z-50">
              <button 
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setShowHint(true); }}
                className={`p-3 ${t.bgAccent} border-none text-white rounded-xl shadow-lg shadow-black/30 dark:shadow-black/60 transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center justify-center`}
              >
                <Brain size={24} />
              </button>
              {showHint && createPortal(
                <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 overscroll-contain touch-pan-y">
                  <div className="absolute inset-0 bg-black/70 backdrop-blur-md animate-in fade-in" data-close-modal="true" onClick={() => setShowHint(false)} />
                  <div 
                    className="relative w-full max-w-[340px] mt-28 animate-in fade-in zoom-in-95 duration-300 pointer-events-auto text-center"
                    onClick={e => e.stopPropagation()}
                  >
                    {/* Glassmorphism Card */}
                    {(() => {
                      const hint = getOverloadHint ? getOverloadHint(ex) : null;
                      return (
                        <div className={`relative w-full rounded-[32px] ${hint?.isNewRecord ? 'bg-[#0c1427]/90 border border-sky-400/40 shadow-[0_0_30px_rgba(56,189,248,0.25)]' : 'bg-[#0c1427]/90 border border-white/15'} backdrop-blur-2xl shadow-2xl shadow-black/90 overflow-visible text-center`}>
                          
                          {/* Close Button */}
                          <button
                            type="button"
                            data-close-modal="true"
                            onClick={() => setShowHint(false)}
                            className="absolute top-4 right-4 z-30 p-2 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition-colors"
                            title="Tutup"
                          >
                            <X size={16} />
                          </button>

                          {/* Coach Popout Avatar (Atas keluar kotak, Bawah terpotong pas di rounded bottom kotak) */}
                          <div className="absolute -top-44 inset-x-0 bottom-0 pointer-events-none z-10 overflow-hidden rounded-b-[32px] flex items-start justify-center">
                            <img 
                              src={hint?.mode === 'praise' ? '/coach-praise.webp' : '/coach-push.webp'} 
                              alt="Coach"
                              className="w-[230%] max-w-none h-auto -translate-y-6 drop-shadow-[0_16px_32px_rgba(0,0,0,0.95)] opacity-85"
                              style={{
                                maskImage: 'linear-gradient(to bottom, black 40%, rgba(0,0,0,0.7) 65%, transparent 95%)',
                                WebkitMaskImage: 'linear-gradient(to bottom, black 40%, rgba(0,0,0,0.7) 65%, transparent 95%)'
                              }}
                            />
                          </div>

                          {/* Content Container (Z-Index di DEPAN Coach, tanpa kotak di dalam kotak) */}
                          <div className="relative z-20 w-full pt-32 pb-6 px-6 flex flex-col items-center text-center">
                            {hint ? (
                              <>
                                {hint.lastSession ? (
                                  <>
                                    {/* 1. Sesi Lalu Pill */}
                                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-slate-200 backdrop-blur-md mb-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                                      <span className="text-slate-400 font-normal">Sesi Lalu</span>
                                      <span>{hint.lastSession}</span>
                                    </div>

                                    {/* 2. Pesan Arahan Coach (Evaluasi) */}
                                    <p className="text-slate-200 text-xs sm:text-sm font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] max-w-[290px] mb-2.5">
                                      {renderFormattedCoachMessage(hint.message || hint.text)}
                                    </p>

                                    {/* 3. Divider Pemisah */}
                                    <div className="w-16 h-px bg-white/20 mb-3 rounded-full" />

                                    {/* 4. Target Hari Ini */}
                                    <h3 className={`font-bold ${hint.isNewRecord ? 'text-lg sm:text-xl text-sky-400' : 'text-xs sm:text-sm text-sky-300/90'} mb-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]`}>
                                      {hint.title || "TARGET HARI INI"}
                                    </h3>

                                    {/* 5. Badge Beban (Beban Plat, Bar, dll jika ada perbedaan beban) */}
                                    {hint.weightLabel && (
                                      <span className="text-xs font-bold text-sky-400/90 mb-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20">
                                        Beban {hint.weightLabel}
                                      </span>
                                    )}

                                    {/* 6. Target Angka Utama */}
                                    {(hint.targetWeightNumber !== undefined || hint.target || hint.benchmark) && (
                                      <div className="flex flex-col items-center mb-2.5">
                                        {hint.targetWeightNumber !== undefined && hint.targetWeightNumber !== null ? (
                                          <div className="flex items-baseline justify-center gap-1 drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                            <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                              {String(hint.targetWeightNumber).replace('.', ',')}
                                            </span>
                                            <span className="text-xs sm:text-sm font-semibold text-slate-400 mr-1.5">
                                              {hint.weightUnit || 'kg'}
                                            </span>
                                            {hint.targetRepsNumber && (
                                              <>
                                                <span className="text-2xl sm:text-3xl font-light text-slate-500 mx-1">
                                                  ×
                                                </span>
                                                <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                  {hint.targetRepsNumber}
                                                </span>
                                                <span className="text-xs sm:text-sm font-semibold text-slate-400 ml-0.5">
                                                  reps
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="text-3xl sm:text-4xl font-black text-white tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                            {hint.target || hint.benchmark}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {/* 7. Secondary Badges: Aktual & 10RM */}
                                    <div className="flex items-center justify-center flex-wrap gap-2">
                                      {hint.targetDetail && (
                                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                          {hint.targetDetail}
                                        </div>
                                      )}
                                      {hint.rm10 && (
                                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/25 text-xs font-medium text-sky-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                          <span className="text-sky-400/90 font-semibold">10RM:</span>
                                          <span className="text-sky-300 font-bold">{hint.rm10}</span>
                                        </div>
                                      )}
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    <h3 className={`font-bold ${hint.isNewRecord ? 'text-lg sm:text-xl text-sky-400' : 'text-xs sm:text-sm text-sky-300/90'} mb-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]`}>
                                      {hint.title || "TARGET HARI INI"}
                                    </h3>

                                    {hint.weightLabel && (
                                      <span className="text-xs font-bold text-sky-400/90 mb-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20">
                                        Beban {hint.weightLabel}
                                      </span>
                                    )}

                                    {(hint.targetWeightNumber !== undefined || hint.target || hint.benchmark) && (
                                      <div className="flex flex-col items-center mb-2.5">
                                        {hint.targetWeightNumber !== undefined && hint.targetWeightNumber !== null ? (
                                          <div className="flex items-baseline justify-center gap-1 drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                            <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                              {String(hint.targetWeightNumber).replace('.', ',')}
                                            </span>
                                            <span className="text-xs sm:text-sm font-semibold text-slate-400 mr-1.5">
                                              {hint.weightUnit || 'kg'}
                                            </span>
                                            {hint.targetRepsNumber && (
                                              <>
                                                <span className="text-2xl sm:text-3xl font-light text-slate-500 mx-1">
                                                  ×
                                                </span>
                                                <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                  {hint.targetRepsNumber}
                                                </span>
                                                <span className="text-xs sm:text-sm font-semibold text-slate-400 ml-0.5">
                                                  reps
                                                </span>
                                              </>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="text-3xl sm:text-4xl font-black text-white tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                            {hint.target || hint.benchmark}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    <div className="flex items-center justify-center flex-wrap gap-2 mb-3">
                                      {hint.targetDetail && (
                                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                          {hint.targetDetail}
                                        </div>
                                      )}
                                      {hint.rm10 && (
                                        <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/25 text-xs font-medium text-sky-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                          <span className="text-sky-400/90 font-semibold">10RM:</span>
                                          <span className="text-sky-300 font-bold">{hint.rm10}</span>
                                        </div>
                                      )}
                                    </div>

                                    <p className="text-slate-200 text-xs sm:text-sm font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] max-w-[290px]">
                                      {renderFormattedCoachMessage(hint.message || hint.text)}
                                    </p>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <h3 className="font-bold text-xs sm:text-sm text-sky-300/90 mb-2 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]">
                                  TARGET HARI INI
                                </h3>
                                <p className="text-slate-200 text-xs sm:text-sm font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] max-w-[280px]">
                                  Pilih beban yang menantang untuk 10 repetisi dengan form bersih (RPE 8).
                                </p>
                              </>
                            )}
                          </div>

                        </div>
                      );
                    })()}
                  </div>
                </div>,
                document.body
              )}
            </div>
          )}
        </div>

        {/* Toast Lanjut Latihan Berikutnya (Immersive Only — seragam LogymToast) */}
        <LogymToast
          open={Boolean(showSupersetToast)}
          message="Lanjut Latihan Berikutnya!"
          variant="accent"
          containerPosition="absolute"
        />
      </div>

      {/* CONTROLS (Bottom) */}
      <div className="w-full sm:w-[45%] lg:w-[40%] px-4 pb-8 sm:pb-4 space-y-6 sm:space-y-8 flex flex-col justify-center overflow-y-auto overscroll-contain scrollbar-none shrink-0 relative z-10">
        

        {/* Scroll Pickers */}
        <div className="flex flex-col gap-6 no-swipe-minimize">
          {(() => {
            const itemSet = logs[activeSetIdx] || logs[0];
            return (
              <div key={ex.id} className="w-full flex flex-col">
                  <div className="flex items-center justify-center gap-4">
                    {exType === 'weight' && (
                      <ImmersiveWeightPickerCell
                        itemSet={itemSet}
                        activeSetIdx={activeSetIdx}
                        ex={ex}
                        eqConf={eqConf}
                        isImp={isImp}
                        theme={theme}
                        t={t}
                        showWeightInfo={showWeightInfo}
                        setShowWeightInfo={setShowWeightInfo}
                        onSetChange={onSetChange}
                      />
                    )}
                  
                  {isCardio ? (
                    (() => {
                         const d = Number(itemSet?.distance || 0);
                         const tMin = Number(itemSet?.duration || 0);
                         let paceStr = '-:--';
                         if (d > 0 && tMin > 0) {
                             const paceTotalSeconds = (tMin * 60) / d;
                             const pm = Math.floor(paceTotalSeconds / 60);
                             const ps = Math.floor(paceTotalSeconds % 60);
                             paceStr = `${pm}:${ps < 10 ? '0' : ''}${ps}`;
                         }
                         return (
                           <>
                             <div className="flex-1 flex flex-col items-center">
                               <div className="h-7 mb-2 w-full flex items-center justify-center relative">
                                 <span className="body-md uppercase font-bold">KM</span>
                               </div>
                               <ScrollPicker 
                                 value={itemSet?.distance || 0} 
                                 onChange={handleDistancePick}
                                 min={0} max={50} step={0.1} width="w-full" theme={theme} t={t}
                               />
                             </div>
                             <div className="flex-1 flex flex-col items-center">
                               <div className="h-7 mb-2 w-full flex items-center justify-center gap-2 relative">
                                 <span className="body-md uppercase font-bold">Mnt</span>
                                 <button onClick={() => toggleTimer(activeSetIdx, itemSet?.duration, true)} className={`p-1.5 rounded-full text-white transition-colors ${activeTimer.idx === activeSetIdx ? 'bg-rose-500 shadow-md scale-110' : t.bgAccent}`}>
                                   {activeTimer.idx === activeSetIdx ? <Square size={12}/> : <Play size={12} className="ml-[1px]"/>}
                                 </button>
                               </div>
                               {activeTimer.idx === activeSetIdx ? (
                                  <div className={`w-full h-[120px] flex items-center justify-center text-4xl sm:text-5xl font-black ${t.textAccent}`}>
                                     <LiveSetTimer timer={activeTimer} onTimerEnd={handleTimerEnd} formatTime={formatTime} soundEnabled={soundEnabled} playSoundEffect={playSoundEffect} />
                                  </div>
                               ) : (
                                  <ScrollPicker 
                                    value={itemSet?.duration || 0} 
                                    onChange={handleDurationPick}
                                    min={0} max={300} step={1} width="w-full" theme={theme} t={t}
                                  />
                               )}
                             </div>
                             <div className="flex-1 flex flex-col items-center">
                               <div className="h-7 mb-2 w-full flex items-center justify-center relative">
                                 <span className="body-md uppercase font-bold">
                                   {isTreadmillMode ? 'Kec (km/j)' : 'Pace'}
                                 </span>
                                 <button onClick={handleToggleTreadmill} className={`absolute right-0 sm:right-2 p-1.5 rounded-full ${t.bgAccentSoft} ${t.textAccent} transition-transform`} title="Ganti Mode (Treadmill / Lari)">
                                   <ArrowLeftRight size={12} />
                                 </button>
                               </div>
                               {isTreadmillMode ? (
                                 <ScrollPicker 
                                   value={itemSet?.speed || 0} 
                                   onChange={handleSpeedPick}
                                   min={0} max={30} step={0.5} width="w-full" theme={theme} t={t}
                                 />
                               ) : (
                                 <div className="w-full h-[120px] flex flex-col items-center justify-center opacity-80 pointer-events-none">
                                   <span className={`text-3xl font-black ${t.textMain}`}>{paceStr}</span>
                                   <span className={`text-xs font-bold ${t.textMuted}`}>mnt/km</span>
                                 </div>
                               )}
                             </div>
                           </>
                         );
                    })()
                  ) : exType === 'time' ? (
                    <div className="flex-1 flex flex-col items-center">
                      <div className="h-7 mb-2 w-full flex items-center justify-center gap-2 relative">
                         <span className="body-md uppercase font-bold">Durasi (dtk)</span>
                         <button onClick={() => toggleTimer(activeSetIdx, itemSet?.d, false)} className={`p-1.5 rounded-full text-white transition-colors ${activeTimer.idx === activeSetIdx ? 'bg-rose-500 shadow-md scale-110' : t.bgAccent}`}>
                           {activeTimer.idx === activeSetIdx ? <Square size={12}/> : <Play size={12} className="ml-[1px]"/>}
                         </button>
                      </div>
                      {activeTimer.idx === activeSetIdx ? (
                         <div className={`w-full h-[120px] flex items-center justify-center text-4xl sm:text-5xl font-black ${t.textAccent}`}>
                            <LiveSetTimer timer={activeTimer} onTimerEnd={handleTimerEnd} formatTime={formatTime} soundEnabled={soundEnabled} playSoundEffect={playSoundEffect} />
                         </div>
                      ) : (
                         <ScrollPicker 
                           value={itemSet?.d === undefined ? 0 : itemSet.d} 
                           onChange={handleTimeDurPick}
                           min={0} max={300} step={5} width="w-full" theme={theme} t={t}
                         />
                      )}
                    </div>
                  ) : (
                    (exType === 'weight' || exType === 'reps') && (() => {
                      const actW = getSetActualWeight(itemSet, eqConf);
                      const hasWeightDiff = exType === 'weight' && eqConf.baseWeight > 0 && actW > 0;
                      return (
                        <div className="flex-1 flex flex-col items-center">
                          <div className="h-7 mb-2 flex items-center justify-center">
                            <span className="body-md uppercase font-bold">Repetisi</span>
                          </div>
                          <ScrollPicker 
                            value={itemSet?.r || 10} 
                            onChange={handleRepsPick}
                            min={1} max={50} step={1} width="w-full" theme={theme} t={t}
                          />
                          {hasWeightDiff && <div className="h-5 mt-1"></div>}
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Top Controls: Undo | Sets | Skip */}
        <div className="flex items-center justify-between gap-4">
          <button 
            onClick={handlePrevSet}
            disabled={currentIndex === 0 && activeSetIdx === 0}
            className={`p-3 rounded-2xl ${theme === 'dark' ? 'bg-white/10 hover:bg-white/20' : 'bg-black/10 hover:bg-black/20'} disabled:opacity-30 transition`}
            title="Kembali / Undo Set"
          >
            <ChevronLeft size={24} />
          </button>

          <div className="flex-1 flex items-center justify-center gap-2">
            {logs.map((s, i) => (
              <button 
                key={i} 
                type="button"
                onClick={() => {
                  playSoundEffect('click', soundEnabled);
                  setSelectedSetIdx(i);
                }}
                style={{ flex: i === activeSetIdx ? 3 : (s.done || s.skipped ? 2 : 1) }}
                className={`h-3 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 cursor-pointer ${
                  s.type === 'warmup' ? `bg-amber-500` :
                  s.skipped ? `bg-rose-500` :
                  s.done ? `bg-emerald-500` : 
                  i === activeSetIdx ? `${t.bgAccent} shadow-[0_0_10px_rgba(255,255,255,0.3)]` : 
                  `${theme === 'dark' ? 'bg-white/20 hover:bg-white/40' : 'bg-black/10 hover:bg-black/20'}`
                }`} 
                title={`Pilih Set ${i + 1}${s.done ? ' (Selesai)' : s.skipped ? ' (Skip)' : ''}`}
              />
            ))}
          </div>

          <button 
            onClick={handleSkipSet}
            className={`p-3 rounded-2xl ${theme === 'dark' ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400' : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-500'} transition flex items-center justify-center gap-1`}
            title="Skip 1 Set"
          >
            <SkipForward size={24} />
          </button>
        </div>

        {/* Actions Row (Full Width) */}
        <div className="w-full relative">
          {restTargetTime !== null && !isAllDone ? (
            <ImmersiveRestBar
              restTargetTime={restTargetTime}
              setRestTargetTime={setRestTargetTime}
              formatTime={formatTime}
              theme={theme}
              t={t}
              soundEnabled={soundEnabled}
            />
          ) : !isAllDone ? (
            <div className="flex gap-2 w-full">
              {(() => {
                const s = logs[activeSetIdx] || {};
                const isFilled = s.notes || s.rir || s.rpe;
                // Tombol catatan kardio (nadi/elevasi/incline) muncul untuk semua latihan berbasis
                // waktu, termasuk plank — sengaja lebih longgar daripada resolveExerciseKind saja.
                const isCardioEx = ['cardio', 'time'].includes(resolveExerciseKind(ex)) || ex.type === 'distance';
                const isCardioFilled = s.heartRate || s.elevation || s.incline;
                
                return (
                  <button 
                    onClick={() => {
                       playSoundEffect('click', soundEnabled);
                       setActiveSetDetail({ 
                         setIdx: activeSetIdx, 
                         rir: s.rir !== undefined ? s.rir : '', 
                         rpe: s.rpe !== undefined ? s.rpe : '', 
                         notes: s.notes || '',
                         heartRate: s.heartRate || '',
                         elevation: s.elevation || '',
                         incline: s.incline || '',
                         isCardio: isCardioEx
                       });
                    }}
                    className={`w-16 sm:w-20 rounded-2xl ${(isCardioEx ? isCardioFilled : isFilled) ? `${t.bgAccent} text-white` : `${t.bgAccentSoft} ${t.textAccent}`} hover:opacity-80 transition flex items-center justify-center shrink-0 shadow-xl`}
                    title={isCardioEx ? "Data Kardio (Nadi, Elevasi)" : "Catatan Set"}
                  >
                    {isCardioEx ? <Activity size={24} /> : <ClipboardEdit size={24} />}
                  </button>
                );
              })()}
              <button 
                onClick={handleDoneClick}
                className={`flex-1 py-4 rounded-2xl ${t.bgAccent} font-black h2 flex items-center justify-center gap-2 shadow-xl hover:opacity-90 active:opacity-80 transition-opacity`}
              >
                <Check size={24} /> SELESAI SET {activeSetIdx + 1}
              </button>
            </div>
          ) : (
            <button 
              onClick={handleNextEx}
              className={`w-full py-4 rounded-2xl ${t.bgAccent} font-black h2 flex items-center justify-center gap-2 shadow-xl hover:opacity-90 active:opacity-80 transition-opacity`}
            >
              {isAllWorkoutDone ? 'SELESAI LATIHAN' : 'LATIHAN BERIKUTNYA'}
            </button>
          )}
        </div>
      </div>
      </div>
      {/* END TABLET SPLIT WRAPPER */}

      {/* FINISH CONFIRMATION MODAL */}
      {showFinishConfirm && (
        <div className={`fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in overscroll-contain touch-pan-y`}>
          <div className={`${t.bgCard} border border-white/10 p-6 rounded-3xl w-full max-w-sm shadow-2xl scale-in-center`}>
            <h3 className={`h1 ${t.textMain} mb-2`}>Selesai Latihan?</h3>
            <p className={`${t.textMuted} mb-6 body-lg`}>Yakin ingin menyelesaikan sesi latihan ini sekarang? Log latihan akan disimpan.</p>
            <div className="flex gap-3">
              <button 
                data-close-modal="true"
                onClick={() => setShowFinishConfirm(false)}
                className={`flex-1 py-3 rounded-xl bg-black/10 dark:bg-white/10 hover:bg-black/20 dark:bg-white/20 ${t.textMain} font-bold transition-colors`}
              >
                Batal
              </button>
              <button
                onClick={() => {
                  if (isSavingRef.current) return; // cegah double-tap bikin sesi kesimpen dobel
                  isSavingRef.current = true;
                  playSoundEffect('success', soundEnabled);
                  onSaveWorkout();
                  setShowFinishConfirm(false);
                }}
                className={`flex-1 py-3 rounded-xl ${t.bgAccent} shadow-xl transition-colors`}
              >
                Selesaikan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SET DETAILS MODAL (BOTTOM SHEET) */}
      {activeSetDetail !== null && createPortal(
        <div className="fixed inset-0 z-[999] flex flex-col justify-end bg-black/50 backdrop-blur-sm animate-in fade-in overscroll-contain touch-pan-y" onClick={() => { setActiveSetDetail(null); setShowIntensityInfo(false); }}>
          <div className={`w-full max-w-lg mx-auto bg-white/70 dark:bg-[#121a2f]/70 backdrop-blur-2xl border-t border-white/30 dark:border-white/10 shadow-2xl rounded-t-[2.5rem] p-6 pb-12 sm:pb-8 animate-in slide-in-from-bottom-1/2 duration-300 overscroll-contain`} onClick={e => e.stopPropagation()}>
            
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black">Catatan Set {logs[activeSetDetail.setIdx]?.type === 'warmup' ? 'Pemanasan' : (activeSetDetail.setIdx + 1)}</h3>
              <button data-close-modal="true" onClick={() => setActiveSetDetail(null)} className={`p-2 rounded-full bg-black/5 dark:bg-white/5 hover:bg-black/10 transition-colors`}>
                <X size={20} />
              </button>
            </div>

            {activeSetDetail.isCardio ? (
              <div className="flex flex-col gap-5 w-full">
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-slate-500 mb-2">Detak Jantung (BPM)</span>
                  <input 
                    type="number"
                    value={activeSetDetail.heartRate}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                    onChange={e => {
                      const clean = e.target.value.replace(/^0+(?=\d)/, '');
                      if (e.target.value !== clean) e.target.value = clean;
                      setActiveSetDetail({...activeSetDetail, heartRate: clean});
                    }}
                    placeholder="Contoh: 140"
                    className={`w-full p-4 rounded-3xl bg-black/5 dark:bg-white/5 ${t.textMain} placeholder-black/30 dark:placeholder-white/30 text-base outline-none focus:ring-2 focus:${t.ringAccent} text-center font-black`}
                  />
                </div>
                <div className="flex w-full">
                  {isTreadmillMode ? (
                    <div className="flex flex-col flex-1">
                      <span className="text-xs font-bold text-slate-500 mb-2 text-center">Incline (%)</span>
                      <input 
                        type="number"
                        value={activeSetDetail.incline}
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                        onChange={e => {
                          const clean = e.target.value.replace(/^0+(?=\d)/, '');
                          if (e.target.value !== clean) e.target.value = clean;
                          setActiveSetDetail({...activeSetDetail, incline: clean});
                        }}
                        placeholder="Contoh: 2.5"
                        className={`w-full p-4 rounded-3xl bg-black/5 dark:bg-white/5 ${t.textMain} placeholder-black/30 dark:placeholder-white/30 text-base outline-none focus:ring-2 focus:${t.ringAccent} text-center font-black`}
                      />
                    </div>
                  ) : (
                    <div className="flex flex-col flex-1">
                      <span className="text-xs font-bold text-slate-500 mb-2 text-center">Elevasi (m)</span>
                      <input 
                        type="number"
                        value={activeSetDetail.elevation}
                        onFocus={(e) => e.target.select()}
                        onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                        onChange={e => {
                          const clean = e.target.value.replace(/^0+(?=\d)/, '');
                          if (e.target.value !== clean) e.target.value = clean;
                          setActiveSetDetail({...activeSetDetail, elevation: clean});
                        }}
                        placeholder="Contoh: 50"
                        className={`w-full p-4 rounded-3xl bg-black/5 dark:bg-white/5 ${t.textMain} placeholder-black/30 dark:placeholder-white/30 text-base outline-none focus:ring-2 focus:${t.ringAccent} text-center font-black`}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex gap-4">
                {/* KIRI: Textarea & Tags */}
                <div className="flex-1 flex flex-col gap-4">
                  
                  <div className="relative">
                    <textarea 
                      rows="3" 
                      placeholder="Tulis catatan set ini (opsional)..." 
                      value={activeSetDetail.notes} 
                      onChange={e => setActiveSetDetail({...activeSetDetail, notes: e.target.value})} 
                      className={`w-full p-4 pr-10 rounded-3xl bg-black/5 dark:bg-white/5 ${t.textMain} placeholder-black/30 dark:placeholder-white/30 text-base resize-none outline-none focus:ring-2 focus:${t.ringAccent}`}
                    />
                    {activeSetDetail.notes && (
                      <button
                        type="button"
                        onClick={(e) => { e.preventDefault(); playSoundEffect('click', soundEnabled); setActiveSetDetail({...activeSetDetail, notes: ''}); }}
                        className={`absolute top-3 right-3 p-1.5 rounded-full bg-black/10 dark:bg-white/10 ${t.textMuted} hover:text-rose-500 hover:bg-rose-500/10 transition-colors`}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                      {[
                        { label: 'Terlalu Ringan', rpe: 4, rir: 6, color: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
                        { label: 'Cukup Menantang', rpe: 7, rir: 3, color: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20' },
                        { label: 'Berat Banget', rpe: 9, rir: 1, color: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20' },
                        { label: 'Gagal Angkat', rpe: 10, rir: 0, color: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' }
                      ].map(tag => (
                        <button
                          key={tag.label}
                          onClick={(e) => {
                            e.preventDefault();
                            playSoundEffect('click', soundEnabled);
                            setActiveSetDetail({
                              ...activeSetDetail,
                              notes: tag.label,
                              rpe: tag.rpe,
                              rir: tag.rir
                            });
                          }}
                          className={`px-4 py-3 rounded-2xl text-sm font-bold border ${activeSetDetail.notes === tag.label ? tag.color + ' ring-2 ring-current' : 'bg-black/5 dark:bg-white/5 border-transparent hover:bg-black/10 dark:hover:bg-white/10'} text-left transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center justify-between`}
                        >
                          <span>{tag.label}</span>
                          <span className="text-xs opacity-60">{rpeMode ? 'RPE ' + tag.rpe : 'RIR ' + tag.rir}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                {/* KANAN: RPE Vertical Select */}
                <div className="w-14 shrink-0 flex flex-col relative">
                  <div className="flex items-center justify-center gap-1 mb-3">
                    <button onClick={() => {
                      const newMode = !rpeMode;
                      setRpeMode(newMode);
                      localStorage.setItem('logym_rpe_mode', newMode);
                    }} className="text-xs font-bold text-slate-500 hover:text-blue-500 flex items-center gap-0.5 transition-colors">
                      {rpeMode ? 'RPE' : 'RIR'} <ArrowLeftRight size={10} />
                    </button>
                    <button onClick={() => setShowIntensityInfo(!showIntensityInfo)} className="text-slate-400 hover:text-blue-500 transition-colors"><Info size={12} /></button>
                  </div>

                  {/* POPUP INFO */}
                  {showIntensityInfo && (
                    <>
                      <div className="fixed inset-0 z-40 overscroll-contain touch-none" data-close-modal="true" onClick={(e) => { e.stopPropagation(); setShowIntensityInfo(false); }} />
                      <div className="absolute bottom-full right-0 mb-4 w-64 p-4 rounded-3xl bg-white/95 dark:bg-[#121a2f]/95 backdrop-blur-2xl shadow-2xl border border-black/10 dark:border-white/10 animate-in slide-in-from-bottom-2 z-50 pointer-events-none">
                        <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2">
                          {rpeMode ? (
                            <>
                              <p><strong>RPE (Perceived Exertion):</strong> Skala 1-10 seberapa berat usaha latihan.</p>
                              <ul className="list-disc pl-4 space-y-1">
                                <li><strong>RPE 7-8:</strong> Ideal (sisa tenaga 2-3 rep).</li>
                                <li><strong>RPE 9:</strong> Sangat berat (sisa tenaga 1 rep).</li>
                                <li><strong>RPE 10:</strong> Maksimal / gagal angkat.</li>
                              </ul>
                            </>
                          ) : (
                            <>
                              <p><strong>RIR (Reps in Reserve):</strong> Estimasi sisa tenaga / sisa repetisi sebelum gagal angkat.</p>
                              <ul className="list-disc pl-4 space-y-1">
                                <li><strong>RIR 2-3:</strong> Ideal (setara RPE 7-8).</li>
                                <li><strong>RIR 1:</strong> Sangat berat (setara RPE 9).</li>
                                <li><strong>RIR 0:</strong> Maksimal / gagal angkat.</li>
                              </ul>
                            </>
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex-1 bg-black/10 dark:bg-white/10 rounded-[2rem] p-1 flex flex-col justify-between shadow-inner">
                     {(rpeMode ? [10, 9, 8, 7, 6, 5, 4, 3, 2, 1] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).map((val) => {
                        const isSelected = rpeMode ? activeSetDetail.rpe === val : activeSetDetail.rir === val;
                        return (
                          <button 
                            key={val}
                            onClick={() => {
                              playSoundEffect('click', soundEnabled);
                              const rpe = rpeMode ? val : 10 - val;
                              const rir = rpeMode ? 10 - val : val;
                              
                              let notes = activeSetDetail.notes;
                              const allTemplates = ['Terlalu Ringan', 'Cukup Menantang', 'Berat Banget', 'Gagal Angkat', 'Gagal Angkat (Failure)'];
                              if (!notes || allTemplates.includes(notes)) {
                                if (rpe <= 4) notes = 'Terlalu Ringan';
                                else if (rpe <= 7) notes = 'Cukup Menantang';
                                else if (rpe <= 9) notes = 'Berat Banget';
                                else notes = 'Gagal Angkat';
                              }

                              setActiveSetDetail({...activeSetDetail, rpe, rir, notes});
                            }}
                            className={`flex-1 min-h-[26px] flex items-center justify-center rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${isSelected ? t.bgAccent + ' text-white shadow-md scale-110' : 'text-slate-500 hover:bg-black/10 dark:hover:bg-white/10'} `}
                          >
                            {val}
                          </button>
                        )
                     })}
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-3 mt-6">
              <button 
                onClick={() => {
                   playSoundEffect('click', soundEnabled);
                   const emptyDetail = activeSetDetail.isCardio 
                     ? { setIdx: activeSetDetail.setIdx, heartRate: '', elevation: '', incline: '', isCardio: true }
                     : { setIdx: activeSetDetail.setIdx, notes: '', rpe: '', rir: '' };
                   handleSaveSetDetail(ex.id, activeSetDetail.setIdx, emptyDetail);
                }} 
                className={`flex-1 py-4 rounded-2xl border-2 border-rose-500/20 text-rose-500 font-bold text-base hover:bg-rose-500/10 transition-colors bg-rose-500/5`}
              >
                {activeSetDetail.isCardio ? 'Hapus Data' : 'Hapus Catatan'}
              </button>
              <button 
                onClick={() => handleSaveSetDetail(ex.id, activeSetDetail.setIdx, activeSetDetail)} 
                className={`flex-[1.5] py-4 rounded-2xl ${t.bgAccent} text-white font-black text-lg shadow-xl shadow-blue-500/20 transition-transform`}
              >
                Simpan
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

    </div>
  );

  return typeof document !== 'undefined' ? createPortal(immersiveContent, document.body) : immersiveContent;
};

export default React.memo(ImmersiveWorkout);
