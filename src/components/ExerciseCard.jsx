import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { SkipForward, Video, CheckCircle, Play, Square, Info, ArrowLeftRight, X, Dumbbell, ClipboardEdit, Flame, Brain, Plus, ChevronUp, ChevronDown, Activity, Zap } from 'lucide-react';
import EquipmentIcon from './EquipmentIcon';
import SwipeInput from './SwipeInput';
import { formatTarget, exerciseTypeLabels, getVideoId, defaultMasterExercises, findMatchingMasterExercise, canonicalizeExercise, getLocalYMD } from '../data/constants';
import { readCelebrated10RM, writeCelebrated10RM } from '../utils/historySync';
import { playSoundEffect } from '../utils/audio';
import { resolveExerciseKind, getEquipmentConfig, calculateActualWeight, getSetActualWeight, resolveDefaultExerciseDuration } from '../utils/workoutCalc';
import { getCachedExercises } from '../utils/exerciseDbApi';
import { renderFormattedCoachMessage } from '../utils/miniMarkdown';

export const getBaseWeightLabel = (eqConf) => {
  if (!eqConf || !eqConf.baseWeight) return '';
  if (eqConf.isBodyweightPlus) return `BB ${eqConf.baseWeight} kg`;
  const eq = (eqConf.equipment || '').toLowerCase();
  if (eq.includes('sled')) return `Sled ${eqConf.baseWeight} kg`;
  if (eq.includes('dumbbell') || eq.includes('kettlebell')) return `Handle ${eqConf.baseWeight} kg`;
  if (eq.includes('cable') || eq.includes('machine')) return `Beban dasar ${eqConf.baseWeight} kg`;
  return `Bar ${eqConf.baseWeight} kg`;
};

const SetWeightCell = React.memo(function SetWeightCell({
  s,
  setIdx,
  exId,
  eqConfig,
  isImp,
  lang,
  soundEnabled,
  t,
  onUpdateSet
}) {
  const [liveW, setLiveW] = useState(null);
  const onUpdateSetRef = useRef(onUpdateSet);
  onUpdateSetRef.current = onUpdateSet;
  const isImpRef = useRef(isImp);
  isImpRef.current = isImp;

  const handleLiveEnd = React.useCallback(() => setLiveW(null), []);
  const handleWeightCommit = React.useCallback((val) => {
    setLiveW(null);
    const stored = isImpRef.current ? Number((val / 2.20462).toFixed(2)) : val;
    onUpdateSetRef.current?.(exId, setIdx, 'w', stored);
  }, [exId, setIdx]);

  const inputValue = isImp ? Math.round(Number(s.w || 0) * 2.20462 * 10) / 10 : s.w;
  const displayW = liveW !== null 
    ? liveW 
    : (inputValue || 0);
  const effectiveKg = isImp ? (Number(displayW || 0) / 2.20462) : Number(displayW || 0);
  const actW = liveW !== null 
    ? calculateActualWeight(effectiveKg, eqConfig) 
    : getSetActualWeight(s, eqConfig);
  const hasWeightDiff = eqConfig.baseWeight > 0 && actW > 0;
  const customStep = eqConfig.increment || (isImp ? 5 : 2.5);

  return (
    <div className="flex flex-col items-center w-full">
      <SwipeInput 
        language={lang?.id || 'ID'} 
        value={inputValue}
        onLiveChange={setLiveW}
        onLiveEnd={handleLiveEnd}
        onChange={handleWeightCommit}
        disabled={s.done} 
        step={customStep} 
        min={0} 
        soundEnabled={soundEnabled} 
        className={`w-full bg-black/5 dark:bg-white/5 h-11 rounded-2xl text-center font-black ${t.textMain} no-spinners transition-colors text-lg focus:bg-black/10 dark:focus:bg-white/10`} 
      />
      {hasWeightDiff && (
        <div className="h-3.5 mt-1 flex items-center justify-center">
          <span className="text-xs text-sky-400 font-bold tracking-tight whitespace-nowrap">
            Total: {isImp ? Number((actW * 2.20462).toFixed(1)) + ' lbs' : actW + ' kg'}
          </span>
        </div>
      )}
    </div>
  );
});

const ExerciseCard = ({
  ex, idx, isExtra = false,
  t, lang, soundEnabled, units,
  isSkip, onToggleSkip, onRemoveExtra, onOpenVideo, onReplaceClick,
  sets, onUpdateSet, onToggleSet, onSkipSet, onAddSet, onAddWarmupSets, onRemoveSet,
  gymProfiles, activeGymId, userProfile, overloadHint,
  canDeleteCompleted = false, onRemoveProgramExercise,
  isWorkoutActive, onStartWorkout, workoutStartTime,
  onActiveExercise
}) => {
  const isImp = units?.weight === 'lbs';
  const exType = resolveExerciseKind(ex);
  const isCustom = ex.id > 1000000 && ex.source !== 'exercisedb';
  const doneCount = sets.filter(s => s.done).length;
  const totalSets = sets.length;
  const isAllDone = doneCount === totalSets && totalSets > 0;
  const progressPercent = totalSets > 0 ? (doneCount / totalSets) * 100 : 0;
  const [showHint, setShowHint] = useState(false);
  const [showWeightInfo, setShowWeightInfo] = useState(false);
  const eqConfig = React.useMemo(
    () => getEquipmentConfig(gymProfiles, activeGymId, ex, userProfile),
    [gymProfiles, activeGymId, ex, userProfile]
  );
  // Memoize resolusi metadata & gambar agar card tidak scan 873 master exercises berulang setiap ketuk set.
  const resolvedMeta = React.useMemo(() => {
    const canonical = canonicalizeExercise(ex);
    const masterMatch = findMatchingMasterExercise(canonical, defaultMasterExercises);
    const apiExercises = getCachedExercises();
    const apiMatch = (!canonical.gifUrl && !canonical.thumbnailUrl && !isCustom)
      ? findMatchingMasterExercise(canonical, apiExercises)
      : null;
    const finalImgUrl = masterMatch?.thumbnailUrl || canonical.thumbnailUrl || masterMatch?.gifUrl || canonical.gifUrl || apiMatch?.thumbnailUrl || apiMatch?.gifUrl;
    const ytId = getVideoId(masterMatch?.ytVideo || canonical.ytVideo || apiMatch?.ytVideo);
    const effectiveTargets = canonical?.target || ex.target;
    const displayName = canonical?.name || ex.name;
    const displayEquipment = canonical.equipment || ex.equipment;
    return { finalImgUrl, ytId, effectiveTargets, displayName, displayEquipment };
  }, [ex, isCustom]);
  const lastCelebrated10RM = React.useRef(
    (typeof window !== 'undefined' && window.logymCelebrated10RM?.[ex?.id]) || 0
  );
  const lastUserSetCheckAtRef = React.useRef(0);

  useEffect(() => {
    if (!ex) return;
    const hint = overloadHint;
    if (hint?.isNewRecord) {
      if (typeof window !== 'undefined' && !window.logymCelebrated10RM) {
        window.logymCelebrated10RM = {};
      }
      const todayStr = getLocalYMD(new Date());
      const currentVal = Number(hint.rm10Number) || parseFloat(hint.rm10) || (hint.targetRepsNumber || 1);
      const alreadyCelebrated = Math.max(
        lastCelebrated10RM.current,
        (typeof window !== 'undefined' && Number(window.logymCelebrated10RM?.[ex.id])) || 0,
        readCelebrated10RM(ex.id, todayStr)
      );

      if (currentVal > 0 && currentVal > alreadyCelebrated) {
        lastCelebrated10RM.current = currentVal;
        if (typeof window !== 'undefined') {
          window.logymCelebrated10RM[ex.id] = currentVal;
        }
        writeCelebrated10RM(ex.id, currentVal, todayStr);

        const justCheckedSet = lastUserSetCheckAtRef.current > 0 && (Date.now() - lastUserSetCheckAtRef.current) < 3000;
        lastUserSetCheckAtRef.current = 0;
        if (justCheckedSet) {
          if (soundEnabled) {
            playSoundEffect('record', true);
          }
          setShowHint(true); // Auto-show popup hanya sesudah user benar-benar mencentang set
        }
      }
    }
  }, [ex, overloadHint, soundEnabled]);

  const getWorkingSetNumber = (idx) => {
    return sets.slice(0, idx).filter(s => s.type !== 'warmup').length + 1;
  };

  // ==========================================
  // LOGIKA COUNTDOWN TIMER UNTUK DURASI
  // ==========================================
  // window.logymActiveTimer dipakai bareng ImmersiveWorkout buat oper timer yang lagi jalan saat
  // pindah tampilan. Formatnya WAJIB pakai jam dinding (targetTime/startTime) — punya Immersive —
  // karena itu satu-satunya yang tetap akurat kalau app di-background atau layar mati.
  const [activeTimer, setActiveTimer] = useState(() => {
     const shared = window.logymActiveTimer?.exId === ex?.id ? window.logymActiveTimer.timer : null;
     if (shared && shared.idx !== null && shared.idx !== undefined) {
        const timeLeft = shared.mode === 'down'
          ? Math.max(0, Math.ceil(((shared.targetTime || Date.now()) - Date.now()) / 1000))
          : Math.max(0, Math.floor((Date.now() - (shared.startTime || Date.now())) / 1000));
        if (Number.isFinite(timeLeft)) {
          return {
            idx: shared.idx,
            startTime: shared.startTime || null,
            targetTime: shared.targetTime || null,
            timeLeft,
            mode: shared.mode || 'down'
          };
        }
     }
     return { idx: null, startTime: null, targetTime: null, timeLeft: 0, mode: 'down' };
  });
  const [deletingSetIdx, setDeletingSetIdx] = useState(null);
  const [showCardioExtras, setShowCardioExtras] = useState({});
  const [isTreadmillMode, setIsTreadmillMode] = useState(() => (ex.name || '').toLowerCase().includes('treadmill'));

  const handleCardioChange = (setIdx, field, val) => {
      onUpdateSet(ex.id, setIdx, field, val);
      const s = sets[setIdx];
      let dist = field === 'distance' ? Number(val || 0) : Number(s.distance || 0);
      let dur = field === 'duration' ? Number(val || 0) : Number(s.duration || 0);
      let spd = field === 'speed' ? Number(val || 0) : Number(s.speed || 0);

      if (field === 'speed' && dur > 0) {
         const newDist = (val * (dur / 60)).toFixed(2);
         onUpdateSet(ex.id, setIdx, 'distance', Number(newDist));
      }
      else if (field === 'distance' && dur > 0) {
         const newSpd = (val / (dur / 60)).toFixed(1);
         onUpdateSet(ex.id, setIdx, 'speed', Number(newSpd));
      }
      else if (field === 'duration') {
         if (isTreadmillMode && spd > 0) {
            const newDist = (spd * (val / 60)).toFixed(2);
            onUpdateSet(ex.id, setIdx, 'distance', Number(newDist));
         } else if (!isTreadmillMode && dist > 0) {
            const newSpd = (dist / (val / 60)).toFixed(1);
            onUpdateSet(ex.id, setIdx, 'speed', Number(newSpd));
         } else if (dist > 0 && spd === 0) {
            const newSpd = (dist / (val / 60)).toFixed(1);
            onUpdateSet(ex.id, setIdx, 'speed', Number(newSpd));
         }
      }
  };
  const [activeSetDetail, setActiveSetDetail] = useState(null);
  const [showIntensityInfo, setShowIntensityInfo] = useState(false);
  const [rpeMode, setRpeMode] = useState(() => {
    return localStorage.getItem('logym_rpe_mode') !== 'false';
  });

  useEffect(() => {
    if (activeSetDetail !== null || showHint) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [activeSetDetail, showHint]);

  const handleSaveSetDetail = (exId, setIdx, details) => {
    if(onUpdateSet) {
       onUpdateSet(exId, setIdx, 'notes', details.notes);
       onUpdateSet(exId, setIdx, 'rir', details.rir);
       onUpdateSet(exId, setIdx, 'rpe', details.rpe);
    }
    setActiveSetDetail(null);
  };

  // Cermin `activeTimer` untuk dibaca dari dalam interval.
  //
  // SEMUA efek samping detik-terakhir (bunyi, getar, mencentang set) HARUS di luar fungsi
  // updater `setActiveTimer`. React memanggil updater di fase render — dan `onToggleSet` memanggil
  // setState milik App, jadi hasilnya: "Cannot update a component (App) while rendering a
  // different component (ExerciseCard)". Di React 18 warning; di mode Strict updater dipanggil
  // dua kali, artinya bunyi dobel dan set bisa tercentang lalu batal lagi.
  const timerRef = useRef(activeTimer);
  useEffect(() => { timerRef.current = activeTimer; }, [activeTimer]);

  // Dengarkan perubahan timer dari ImmersiveWorkout / FloatingTimer
  useEffect(() => {
    const handleSharedChange = () => {
      const shared = window.logymActiveTimer;
      if (shared && shared.exId === ex?.id && shared.timer) {
        const t = shared.timer;
        if (t.idx !== null && t.idx !== undefined) {
          const timeLeft = t.mode === 'down'
            ? Math.max(0, Math.ceil(((t.targetTime || Date.now()) - Date.now()) / 1000))
            : Math.max(0, Math.floor((Date.now() - (t.startTime || Date.now())) / 1000));
          setActiveTimer({
            idx: t.idx,
            startTime: t.startTime || null,
            targetTime: t.targetTime || null,
            timeLeft,
            mode: t.mode || 'down'
          });
        }
      } else if (!shared && timerRef.current.idx !== null && window.logymActiveTimer === null) {
        setActiveTimer({ idx: null, startTime: null, targetTime: null, timeLeft: 0, mode: 'down' });
      }
    };
    window.addEventListener('logym_active_timer_change', handleSharedChange);
    return () => window.removeEventListener('logym_active_timer_change', handleSharedChange);
  }, [ex?.id]);

  useEffect(() => {
    if (activeTimer.idx === null) return;
    const terapkan = (next) => { timerRef.current = next; setActiveTimer(next); };
    const interval = setInterval(() => {
      const cur = timerRef.current;
      if (cur.idx === null) return;

      // Mode UP (hitung maju berbasis jam dinding Date.now())
      if (cur.mode !== 'down') {
        const elapsed = cur.startTime ? Math.floor((Date.now() - cur.startTime) / 1000) : (cur.timeLeft + 1);
        if (cur.timeLeft !== elapsed) {
          terapkan({ ...cur, timeLeft: elapsed });
        }
        return;
      }

      // Mode DOWN (hitung mundur berbasis jam dinding targetTime)
      const remaining = cur.targetTime ? Math.ceil((cur.targetTime - Date.now()) / 1000) : (cur.timeLeft - 1);
      if (remaining <= 0) {
        clearInterval(interval);
        terapkan({ idx: null, startTime: null, targetTime: null, timeLeft: 0, mode: 'down' });
        playSoundEffect('timerEnd', soundEnabled);
        if (soundEnabled && navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 500]);
        if (!sets[cur.idx]?.done) {
          lastUserSetCheckAtRef.current = Date.now();
          onToggleSet(ex.id, cur.idx);
        }
      } else if (cur.timeLeft !== remaining) {
        terapkan({ ...cur, timeLeft: remaining });
      }
    }, 500);
    return () => clearInterval(interval);
  }, [activeTimer.idx, ex?.id, sets, onToggleSet, soundEnabled]);

  useEffect(() => {
    if (activeTimer.idx !== null) {
       // Ekspor dalam format jam dinding yang dimengerti ImmersiveWorkout dan FloatingTimer
       window.logymActiveTimer = {
         exId: ex?.id,
         exName: ex?.name,
         setIdx: activeTimer.idx,
         timer: {
           idx: activeTimer.idx,
           mode: activeTimer.mode,
           startTime: activeTimer.startTime,
           targetTime: activeTimer.targetTime,
           timeLeft: activeTimer.timeLeft
         }
       };
       window.dispatchEvent(new CustomEvent('logym_active_timer_change'));
    } else if (window.logymActiveTimer?.exId === ex?.id) {
       window.logymActiveTimer = null;
       window.dispatchEvent(new CustomEvent('logym_active_timer_change'));
    }
  }, [activeTimer.idx, activeTimer.mode, activeTimer.startTime, activeTimer.targetTime, ex?.id, ex?.name]);

  const toggleTimer = (setIdx, durationMins) => {
    playSoundEffect('click', soundEnabled);
    if (activeTimer.idx === setIdx) {
        // Matikan timer
        if (activeTimer.mode === 'up') {
            const elapsedSecs = activeTimer.startTime ? Math.max(1, Math.floor((Date.now() - activeTimer.startTime) / 1000)) : activeTimer.timeLeft;
            if (exType === 'cardio') {
                handleCardioChange(setIdx, 'duration', Number((elapsedSecs / 60).toFixed(2)));
            } else {
                onUpdateSet(ex.id, setIdx, 'd', Math.round(elapsedSecs));
            }
        }
        setActiveTimer({ idx: null, startTime: null, targetTime: null, timeLeft: 0, mode: 'down' });
    } else {
        // Mulai timer -> Otomatis mulai sesi latihan jika belum dimulai!
        if (!isWorkoutActive && onStartWorkout) {
          onStartWorkout();
        }
        const now = Date.now();
        const rawD = Number(durationMins || 0);
        const d = (rawD > 0 && rawD <= 5 && exType === 'time')
          ? rawD * 60
          : (rawD || (exType === 'time' ? resolveDefaultExerciseDuration(ex) : 0));
        if (d > 0) {
           const timeInSeconds = exType === 'cardio' ? Math.round(d * 60) : Math.round(d);
           setActiveTimer({ idx: setIdx, startTime: null, targetTime: now + timeInSeconds * 1000, timeLeft: timeInSeconds, mode: 'down' }); // Hitung mundur
        } else {
           setActiveTimer({ idx: setIdx, startTime: now, targetTime: null, timeLeft: 0, mode: 'up' }); // Hitung maju
        }
    }
  };

  const handleCheckSet = (setIdx) => {
    const s = sets[setIdx];
    const isDoneNow = !s?.done;
    playSoundEffect(s?.done ? 'click' : 'done_set', soundEnabled);

    // 1. Jika timer sedang jalan di set ini dan user mencentang selesai:
    if (activeTimer.idx === setIdx) {
      if (activeTimer.mode === 'up') {
        const elapsedSecs = activeTimer.startTime ? Math.max(1, Math.floor((Date.now() - activeTimer.startTime) / 1000)) : activeTimer.timeLeft;
        if (exType === 'cardio') {
          handleCardioChange(setIdx, 'duration', Number((elapsedSecs / 60).toFixed(2)));
        } else {
          onUpdateSet(ex.id, setIdx, 'd', Math.round(elapsedSecs));
        }
      }
      setActiveTimer({ idx: null, startTime: null, targetTime: null, timeLeft: 0, mode: 'down' });
    }
    // 2. Jika kardio, durasi set masih kosong/0, dan sesi sedang aktif:
    else if (isDoneNow && exType === 'cardio' && !(Number(s?.duration) > 0) && isWorkoutActive && workoutStartTime) {
      let prevStamp = workoutStartTime;
      for (let i = 0; i < setIdx; i++) {
        if (sets[i]?.done && Number(sets[i]?.at) > 0) {
          prevStamp = Math.max(prevStamp, Number(sets[i].at));
        }
      }
      const elapsedMins = Math.max(1, Number(((Date.now() - prevStamp) / 60000).toFixed(2)));
      handleCardioChange(setIdx, 'duration', elapsedMins);
    }

    if (isDoneNow) {
      lastUserSetCheckAtRef.current = Date.now();
    }
    onToggleSet(ex.id, setIdx);
  };

  const formatTime = (seconds) => {
    const isNegative = seconds < 0;
    const abs = Math.abs(seconds);
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return `${isNegative ? '-' : ''}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className={`mb-6 mx-0 sm:mx-4 ${ex.supersetId ? 'rounded-l-3xl rounded-r-none sm:rounded-[2.5rem]' : 'rounded-3xl sm:rounded-[2.5rem]'} bg-white/90 dark:bg-black/70 shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.4)] border-y sm:border border-white/40 dark:border-white/10 overflow-hidden transition-opacity duration-200 ${isSkip ? 'opacity-50 grayscale scale-95' : 'opacity-100'}`}>
      
      {/* HEADER IMAGE / GIF FULL WIDTH */}
      <div className="relative w-full h-[280px] sm:h-[320px] bg-slate-100 dark:bg-slate-800">
         {(() => {
            const { finalImgUrl, ytId, displayName, displayEquipment } = resolvedMeta;
            
            if (finalImgUrl) {
                return (
                  <img 
                    src={finalImgUrl} 
                    alt={displayName} 
                    loading="lazy" 
                    decoding="async"
                    className="absolute inset-0 w-full h-full object-cover" 
                    onError={(e) => {
                      if (e.target.src.endsWith('.webp')) {
                        e.target.src = e.target.src.replace('.webp', '.png');
                      } else if (ytId) {
                        e.target.src = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                      }
                    }}
                  />
                );
            } else if (ytId) {
                return <img 
                  src={`https://img.youtube.com/vi/${ytId}/maxresdefault.jpg`} 
                  onError={(e) => {
                    if (e.target.src.includes('maxresdefault')) {
                      e.target.src = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                    }
                  }}
                  alt={displayName} 
                  loading="lazy" 
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover" 
                />;
            } else {
                return <div className="absolute inset-0 flex items-center justify-center opacity-10"><EquipmentIcon equipment={displayEquipment} size={120} /></div>;
            }
         })()}
         
         {/* GLASSMORPHISM CHIPS OVERLAY */}
         <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent">
            {/* Top Container */}
            <div className="absolute top-5 left-5 right-5 flex justify-between items-start z-10">
               <div className="flex gap-1.5 flex-wrap max-w-[65%]">
                 <span className="px-2.5 py-1 rounded-xl bg-white/20 border border-white/30 text-white text-xs font-bold shadow-sm">
                   {ex.equipment || 'Lainnya'}
                 </span>

                 {isCustom && (
                   <span className="px-2.5 py-1 rounded-xl bg-emerald-500/80 border border-emerald-400/50 text-white text-xs font-bold shadow-sm">
                     CUSTOM
                   </span>
                 )}

                 {exType !== 'weight' && isSkip && (
                     <span className="px-2.5 py-1 rounded-xl bg-rose-500/90 border border-rose-500/50 text-white text-xs font-bold shadow-sm">
                         SKIPPED
                     </span>
                 )}
               </div>
               
               {/* Right Side Buttons (Floating) */}
               <div className="flex flex-col gap-1.5 shrink-0 pointer-events-auto">
                 <button onClick={() => { playSoundEffect('click', soundEnabled); onOpenVideo(ex); }} className="w-10 h-10 rounded-full bg-white/20 border border-white/30 text-white flex items-center justify-center hover:bg-white/40 transition-colors shadow-sm">
                    <Info size={18} />
                 </button>
                 {exType !== 'weight' && (
                     <button onClick={() => { playSoundEffect('click', soundEnabled); onToggleSkip(ex.id); }} className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${isSkip ? 'bg-rose-500 text-white shadow-sm' : 'bg-white/20 border border-white/30 text-white hover:bg-white/40 shadow-sm'}`} title={isSkip ? 'Batal Skip' : 'Skip'}>
                         <SkipForward size={18} className={isSkip ? "text-white" : ""} />
                     </button>
                 )}
                 {!isExtra && onReplaceClick && (
                    <button onClick={() => { playSoundEffect('click', soundEnabled); onReplaceClick(ex.id); }} className="w-10 h-10 rounded-full bg-white/20 border border-white/30 text-white flex items-center justify-center hover:bg-white/40 transition-colors shadow-sm">
                        <ArrowLeftRight size={18} />
                    </button>
                 )}
                 {isExtra && (
                    <button onClick={() => onRemoveExtra(ex.id)} className="w-10 h-10 rounded-full bg-rose-500/80 border border-rose-500/50 text-white flex items-center justify-center hover:bg-rose-500 transition-colors shadow-sm">
                        <X size={18} />
                    </button>
                 )}
                 {/* Exercise dari program cuma bisa dihapus permanen saat ngedit sesi yang SUDAH SELESAI
                     (koreksi riwayat lewat Kalender) — bukan saat mengubah rutinitas yang masih aktif. */}
                 {!isExtra && canDeleteCompleted && (
                    <button onClick={() => onRemoveProgramExercise(ex)} className="w-10 h-10 rounded-full bg-rose-500/80 border border-rose-500/50 text-white flex items-center justify-center hover:bg-rose-500 transition-colors shadow-sm">
                        <X size={18} />
                    </button>
                 )}
               </div>
            </div>
            
            {/* Bottom Container */}
            <div className="absolute bottom-5 left-5 right-5 flex flex-col gap-1.5 z-10">
               {/* MUSCLE TARGETS */}
               <div className="flex gap-1.5 flex-wrap">
                  {(() => {
                     const effectiveTargets = resolvedMeta.effectiveTargets;
                     if (Array.isArray(effectiveTargets)) {
                       return effectiveTargets.map(m => (
                         <span key={m} className="px-2 py-0.5 rounded-lg bg-black/40 border border-white/10 text-white/90 text-xs font-bold tracking-wider">{formatTarget(m, lang?.id)}</span>
                       ));
                     }
                     return effectiveTargets ? (
                       <span className="px-2 py-0.5 rounded-lg bg-black/40 border border-white/10 text-white/90 text-xs font-bold tracking-wider">{formatTarget(effectiveTargets, lang?.id)}</span>
                     ) : null;
                   })()}
                  {ex.supersetId && (
                     <span className={`px-2 py-0.5 rounded-lg ${t.bgAccent} border border-white/20 text-white shadow-lg text-xs font-black tracking-widest`}>SUPERSET</span>
                  )}
               </div>
               <h3 className="text-2xl sm:text-3xl font-black text-white leading-[1.1] drop-shadow-md pr-4 mt-2">
                  {idx + 1}. {resolvedMeta.displayName}
               </h3>
            </div>
         </div>
         
         {!isSkip && (
             <div className="absolute left-0 bottom-0 w-full h-1.5 bg-black/20 z-20">
                 <div className={`h-full ${t.bgAccent} transition-all duration-500 ease-out`} style={{width: `${progressPercent}%`}}></div>
             </div>
         )}
      </div>

      {/* BODY CONTENT (SETS) */}
      <div className={`p-4 sm:p-6 pt-5 bg-white/40 dark:bg-[#121a2f]/40`}>
         {/* Top actions toolbar (Coach, Skip, Add Warmup) */}
         {exType === 'weight' && (
           <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
               {/* Kiri: Skip Button & Badge */}
               <div className="flex items-center gap-2">
                   <button onClick={() => { playSoundEffect('click', soundEnabled); onToggleSkip(ex.id); }} className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${isSkip ? 'bg-rose-500 text-white shadow-md' : 'bg-black/5 dark:bg-white/5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-500'}`} title={isSkip ? 'Batal Skip' : 'Skip'}>
                       <SkipForward size={18} className={isSkip ? "text-white" : ""} />
                   </button>
                   {isSkip && (
                       <span className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 text-xs font-bold shadow-sm">
                           SKIPPED
                       </span>
                   )}
               </div>
               
               {/* Kanan: Warmup & Coach Buttons */}
               <div className="flex items-center gap-2">
                   {onAddWarmupSets && exType === 'weight' && !isSkip && (
                        <button onClick={() => { playSoundEffect('click', soundEnabled); onAddWarmupSets(ex.id); }} className={`w-10 h-10 rounded-full bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-colors flex items-center justify-center`} title="Buat Set Pemanasan Otomatis">
                            <Flame size={18} />
                        </button>
                   )}
                 {exType === 'weight' && !isSkip && (
                    <div className="relative">
                      <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); onActiveExercise?.(ex.id); setShowHint(true); }} className={`w-10 h-10 rounded-full ${t.bgAccent} text-white shadow-lg transition-transform flex items-center justify-center`} title="Coach">
                          <Brain size={18} />
                      </button>
                      {showHint && createPortal(
                        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-300 overscroll-contain touch-pan-y" data-close-modal="true" onClick={() => setShowHint(false)}>
                          <div 
                            className="relative w-full max-w-[340px] mt-28 animate-in fade-in zoom-in-95 duration-300 pointer-events-auto text-center"
                            onClick={e => e.stopPropagation()}
                          >
                            {/* Glassmorphism Card */}
                            <div className={`relative w-full rounded-[32px] ${overloadHint?.isNewRecord ? 'bg-[#0c1427]/90 border border-sky-400/40 shadow-[0_0_30px_rgba(56,189,248,0.25)]' : 'bg-[#0c1427]/90 border border-white/15'} backdrop-blur-2xl shadow-2xl shadow-black/90 overflow-visible text-center`}>
                              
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
                                  src={overloadHint?.mode === 'praise' ? '/coach-praise.webp' : '/coach-push.webp'} 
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
                                {overloadHint ? (
                                  <>
                                    {overloadHint.lastSession ? (
                                      <>
                                        {/* 1. Sesi Lalu Pill */}
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-slate-200 backdrop-blur-md mb-2 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
                                          <span className="text-slate-400 font-normal">Sesi Lalu</span>
                                          <span>{overloadHint.lastSession}</span>
                                        </div>

                                        {/* 2. Pesan Arahan Coach (Evaluasi) */}
                                        <p className="text-slate-200 text-xs sm:text-sm font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] max-w-[290px] mb-2.5">
                                          {renderFormattedCoachMessage(overloadHint.message || overloadHint.text)}
                                        </p>

                                        {/* 3. Divider Pemisah */}
                                        <div className="w-16 h-px bg-white/20 mb-3 rounded-full" />

                                        {/* 4. Target Hari Ini */}
                                        <h3 className={`font-bold ${overloadHint.isNewRecord ? 'text-lg sm:text-xl text-sky-400' : 'text-xs sm:text-sm text-sky-300/90'} mb-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]`}>
                                          {overloadHint.title || "TARGET HARI INI"}
                                        </h3>

                                        {/* 5. Badge Beban (Beban Plat, Bar, dll jika ada perbedaan beban) */}
                                        {overloadHint.weightLabel && (
                                          <span className="text-xs font-bold text-sky-400/90 mb-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20">
                                            Beban {overloadHint.weightLabel}
                                          </span>
                                        )}

                                        {/* 6. Target Angka Utama */}
                                        {(overloadHint.targetWeightNumber !== undefined || overloadHint.target || overloadHint.benchmark) && (
                                          <div className="flex flex-col items-center mb-2.5">
                                            {overloadHint.targetWeightNumber !== undefined && overloadHint.targetWeightNumber !== null ? (
                                              <div className="flex items-baseline justify-center gap-1 drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                                <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                  {String(overloadHint.targetWeightNumber).replace('.', ',')}
                                                </span>
                                                <span className="text-xs sm:text-sm font-semibold text-slate-400 mr-1.5">
                                                  {overloadHint.weightUnit || 'kg'}
                                                </span>
                                                {overloadHint.targetRepsNumber && (
                                                  <>
                                                    <span className="text-2xl sm:text-3xl font-light text-slate-500 mx-1">
                                                      ×
                                                    </span>
                                                    <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                      {overloadHint.targetRepsNumber}
                                                    </span>
                                                    <span className="text-xs sm:text-sm font-semibold text-slate-400 ml-0.5">
                                                      reps
                                                    </span>
                                                  </>
                                                )}
                                              </div>
                                            ) : (
                                              <div className="text-3xl sm:text-4xl font-black text-white tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                                {overloadHint.target || overloadHint.benchmark}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        {/* 7. Secondary Badges: Aktual & 10RM */}
                                        <div className="flex items-center justify-center flex-wrap gap-2">
                                          {overloadHint.targetDetail && (
                                            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                              {overloadHint.targetDetail}
                                            </div>
                                          )}
                                          {overloadHint.rm10 && (
                                            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/25 text-xs font-medium text-sky-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                              <span className="text-sky-400/90 font-semibold">10RM:</span>
                                              <span className="text-sky-300 font-bold">{overloadHint.rm10}</span>
                                            </div>
                                          )}
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <h3 className={`font-bold ${overloadHint.isNewRecord ? 'text-lg sm:text-xl text-sky-400' : 'text-xs sm:text-sm text-sky-300/90'} mb-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]`}>
                                          {overloadHint.title || "TARGET HARI INI"}
                                        </h3>

                                        {overloadHint.weightLabel && (
                                          <span className="text-xs font-bold text-sky-400/90 mb-1.5 px-2.5 py-0.5 rounded-full bg-sky-500/10 border border-sky-500/20">
                                            Beban {overloadHint.weightLabel}
                                          </span>
                                        )}

                                        {(overloadHint.targetWeightNumber !== undefined || overloadHint.target || overloadHint.benchmark) && (
                                          <div className="flex flex-col items-center mb-2.5">
                                            {overloadHint.targetWeightNumber !== undefined && overloadHint.targetWeightNumber !== null ? (
                                              <div className="flex items-baseline justify-center gap-1 drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                                <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                  {String(overloadHint.targetWeightNumber).replace('.', ',')}
                                                </span>
                                                <span className="text-xs sm:text-sm font-semibold text-slate-400 mr-1.5">
                                                  {overloadHint.weightUnit || 'kg'}
                                                </span>
                                                {overloadHint.targetRepsNumber && (
                                                  <>
                                                    <span className="text-2xl sm:text-3xl font-light text-slate-500 mx-1">
                                                      ×
                                                    </span>
                                                    <span className="text-4xl sm:text-5xl font-black text-white tracking-tight">
                                                      {overloadHint.targetRepsNumber}
                                                    </span>
                                                    <span className="text-xs sm:text-sm font-semibold text-slate-400 ml-0.5">
                                                      reps
                                                    </span>
                                                  </>
                                                )}
                                              </div>
                                            ) : (
                                              <div className="text-3xl sm:text-4xl font-black text-white tracking-tight drop-shadow-[0_4px_16px_rgba(0,0,0,0.95)]">
                                                {overloadHint.target || overloadHint.benchmark}
                                              </div>
                                            )}
                                          </div>
                                        )}

                                        <div className="flex items-center justify-center flex-wrap gap-2 mb-3">
                                          {overloadHint.targetDetail && (
                                            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-xs font-semibold text-emerald-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                              {overloadHint.targetDetail}
                                            </div>
                                          )}
                                          {overloadHint.rm10 && (
                                            <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-500/15 border border-sky-500/25 text-xs font-medium text-sky-200 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] backdrop-blur-sm">
                                              <span className="text-sky-400/90 font-semibold">10RM:</span>
                                              <span className="text-sky-300 font-bold">{overloadHint.rm10}</span>
                                            </div>
                                          )}
                                        </div>

                                        <p className="text-slate-200 text-xs sm:text-sm font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] max-w-[290px]">
                                          {renderFormattedCoachMessage(overloadHint.message || overloadHint.text)}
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
                          </div>
                        </div>,
                        document.body
                      )}
                    </div>
                 )}
             </div>
          </div>
         )}

         {/* DAFTAR SET LATIHAN */}
         <div className={`relative z-10 ${isSkip ? 'hidden' : ''}`}>
             {exType === 'cardio' ? (
                 <>
                     {/* HEADER KOLOM KARDIO */}
                     <div className={`grid grid-cols-[40px_1fr_2.1fr_1fr_44px] gap-1 mb-2 text-xs font-bold text-slate-400 text-center items-center`}>
                        <div></div>
                        <div>Jarak <br /><span className="normal-case text-xs tracking-normal font-bold text-slate-500">(km)</span></div>
                        <div>Waktu <br /><span className="normal-case text-xs tracking-normal font-bold text-slate-500">(mnt)</span></div>
                        <div className="flex items-center justify-center">
                           <div className="text-center">{isTreadmillMode ? 'Kec.' : 'Pace'} <br /><span className="normal-case text-xs tracking-normal font-bold text-slate-500">({isTreadmillMode ? 'km/j' : 'mnt/km'})</span></div>
                        </div>
                        <div className="flex justify-center items-center">
                           <button onClick={() => setIsTreadmillMode(!isTreadmillMode)} className={`p-1 flex items-center justify-center rounded-full text-slate-400 hover:${t.textAccent} hover:bg-black/10 dark:hover:bg-white/10`} title="Ganti Mode (Treadmill / Lari)">
                              <ArrowLeftRight size={14} />
                           </button>
                        </div>
                     </div>

                     <div className="space-y-1">
                         {sets.map((s, setIdx) => {
                             const d = Number(s.distance || 0);
                             const tMin = Number(s.duration || 0);
                             let paceStr = '-:--';
                             if (d > 0 && tMin > 0) {
                                 const paceTotalSeconds = (tMin * 60) / d;
                                 const pm = Math.floor(paceTotalSeconds / 60);
                                 const ps = Math.floor(paceTotalSeconds % 60);
                                 paceStr = `${pm}:${ps < 10 ? '0' : ''}${ps}`;
                             }

                             return (
                                 <div key={setIdx} className={`flex flex-col gap-0.5 transition-[color,background-color,border-color,opacity,transform,box-shadow] ${s.skipped ? 'opacity-50' : s.done ? 'opacity-60' : ''}`}>
                                    <div className="grid grid-cols-[40px_1fr_2.1fr_1fr_44px] gap-1 items-center text-center">
                                       
                                       {/* Set Number & Delete Button */}
                                       <div className="flex justify-center">
                                         <button 
                                           onClick={() => {
                                             if (deletingSetIdx === setIdx) {
                                               playSoundEffect('click', soundEnabled);
                                               onRemoveSet(ex.id, setIdx);
                                               setDeletingSetIdx(null);
                                             } else {
                                               playSoundEffect('click', soundEnabled);
                                               setDeletingSetIdx(setIdx);
                                             }
                                           }}
                                           onBlur={() => setDeletingSetIdx(null)}
                                           className={`w-10 h-10 rounded-full flex items-center justify-center transition-[color,background-color,border-color,opacity,transform,box-shadow] font-black text-sm ${deletingSetIdx === setIdx ? 'bg-rose-500 text-white shadow-lg scale-110' : (s.type === 'warmup' ? 'bg-amber-500/10 text-amber-500' : 'bg-black/5 dark:bg-white/5 text-slate-500 dark:text-slate-400')}`}
                                         >
                                           {deletingSetIdx === setIdx ? <X size={16}/> : (s.type === 'warmup' ? <Flame size={16} className="opacity-80"/> : getWorkingSetNumber(setIdx))}
                                         </button>
                                       </div>

                                       {/* Jarak */}
                                       {s.skipped ? (
                                         <div className="col-span-3 flex items-center justify-center font-bold text-rose-500 bg-rose-500/10 rounded-2xl h-10 border border-rose-500/20 tracking-wider text-xs">
                                           SKIPPED
                                         </div>
                                       ) : (
                                         <>
                                           <div>
                                              <SwipeInput language={lang?.id || 'ID'} value={s.distance || ''} onChange={(val)=>handleCardioChange(setIdx, 'distance', val)} disabled={s.done} step={0.1} min={0} soundEnabled={soundEnabled} className={`w-full bg-black/5 dark:bg-white/5 h-10 rounded-xl text-center font-black ${t.textMain} no-spinners transition-colors text-sm sm:text-base focus:bg-black/10 dark:focus:bg-white/10`} />
                                           </div>

                                           {/* Waktu (Timer) */}
                                           <div className="flex items-center justify-center relative">
                                              {activeTimer.idx === setIdx ? (
                                                 <div className={`w-full bg-black/5 dark:bg-white/5 h-10 ${s.done ? 'rounded-xl' : 'rounded-l-xl'} flex items-center justify-center font-black ${t.textAccent} text-sm ring-2 ring-inset ${t.ringAccent}`}>
                                                    {formatTime(activeTimer.timeLeft)}
                                                 </div>
                                              ) : (
                                                 <SwipeInput language={lang?.id || 'ID'} value={s.duration || ''} onChange={(val)=>handleCardioChange(setIdx, 'duration', val)} disabled={s.done} step={1} min={0} soundEnabled={soundEnabled} isTimeFormat={true} className={`w-full bg-black/5 dark:bg-white/5 h-10 ${s.done ? 'rounded-xl' : 'rounded-l-xl'} text-center font-black ${t.textMain} no-spinners transition-colors text-sm sm:text-base focus:bg-black/10 dark:focus:bg-white/10`} />
                                              )}
                                              {!s.done && (
                                                <button onClick={() => toggleTimer(setIdx, s.duration)} className={`h-10 w-11 shrink-0 rounded-r-xl flex items-center justify-center text-white transition-[color,background-color,border-color,opacity,transform,box-shadow] ${activeTimer.idx === setIdx ? 'bg-rose-500 shadow-md' : t.bgAccent + ' hover:opacity-80'}`}>
                                                   {activeTimer.idx === setIdx ? <Square size={16}/> : <Play size={16} className="ml-[2px]"/>}
                                                </button>
                                              )}
                                           </div>

                                           {/* Kecepatan / Pace */}
                                           <div className="relative w-full">
                                              <SwipeInput language={lang?.id || 'ID'} value={s.speed || ''} onChange={(val)=>handleCardioChange(setIdx, 'speed', val)} disabled={s.done} step={0.1} min={0} soundEnabled={soundEnabled} className={`w-full bg-black/5 dark:bg-white/5 h-10 rounded-xl text-center font-black ${t.textMain} no-spinners transition-colors text-sm sm:text-base focus:bg-black/10 dark:focus:bg-white/10 ${!isTreadmillMode ? 'opacity-0 absolute inset-0 z-10' : ''}`} />
                                              {!isTreadmillMode && (
                                                <div className={`w-full bg-black/5 dark:bg-white/5 h-10 rounded-xl flex items-center justify-center font-black ${t.textMain} text-sm sm:text-base pointer-events-none`}>{paceStr}</div>
                                              )}
                                           </div>
                                         </>
                                       )}

                                       {/* Checkmark Button */}
                                       <div className="flex justify-center">
                                         <button onClick={() => handleCheckSet(setIdx)} className={`w-11 h-11 rounded-full flex justify-center items-center font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${s.skipped ? 'bg-rose-500/20 text-rose-500 border border-rose-500/50 hover:bg-rose-500/30' : s.done ? t.bgAccent + ' text-white shadow-lg scale-105' : 'bg-transparent border-2 ' + t.borderAccentSoft + ' ' + t.textAccent + ' hover:bg-black/5 dark:hover:bg-white/5'}`}>
                                           {s.skipped ? <X size={18} /> : <CheckCircle size={18} />}
                                         </button>
                                       </div>
                                       
                                    </div>

                                    {/* Extras Button Dipindah ke Bawah (di luar grid row 1) */}
                                    {!s.skipped && (
                                        <div className="flex justify-center mt-0 mb-0 relative z-10">
                                          <button 
                                            onClick={() => { playSoundEffect('click', soundEnabled); setShowCardioExtras(prev => ({...prev, [setIdx]: !prev[setIdx]})); }}
                                            className={`px-4 py-0.5 flex justify-center items-center rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] text-xs gap-1 ${(s.heartRate || s.elevation || s.incline) ? `${t.bgAccent} text-white shadow-md` : `text-slate-400 bg-black/5 dark:bg-white/5 hover:${t.textAccent} hover:bg-black/10 dark:hover:bg-white/10`}`}
                                            title="Detak Jantung & Elevasi"
                                          >
                                            {showCardioExtras[setIdx] ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                          </button>
                                        </div>
                                    )}
                                    
                                    {/* Extra Cardio Inputs (Baris 2) */}
                                    {showCardioExtras[setIdx] && !s.skipped && (
                                        <div className="flex gap-2 pl-[44px] pr-[48px] pt-1 pb-2 animate-in slide-in-from-top-2 fade-in duration-200 items-end">
                                            {/* HR */}
                                            <div className="relative flex-1">
                                               <div className={`absolute -top-3.5 inset-x-0 text-xs font-bold text-center ${t.textMuted}`}>HR (BPM)</div>
                                               <SwipeInput language={lang?.id || 'ID'} value={s.heartRate || ''} onChange={(val)=>onUpdateSet(ex.id, setIdx, 'heartRate', val)} disabled={s.done} step={1} min={0} soundEnabled={soundEnabled} className={`w-full bg-black/5 dark:bg-white/5 h-10 rounded-xl text-center font-black ${t.textMain} no-spinners transition-colors text-sm focus:bg-black/10 dark:focus:bg-white/10`} />
                                            </div>
                                            {/* Elevasi / Incline */}
                                            <div className="relative flex-1">
                                               <div className={`absolute -top-3.5 inset-x-0 text-xs font-bold text-center ${t.textMuted}`}>{isTreadmillMode ? 'Incline (%)' : 'Elev (m)'}</div>
                                               <SwipeInput language={lang?.id || 'ID'} value={isTreadmillMode ? s.incline || '' : s.elevation || ''} onChange={(val)=>onUpdateSet(ex.id, setIdx, isTreadmillMode ? 'incline' : 'elevation', val)} disabled={s.done} step={isTreadmillMode ? 0.5 : 1} min={0} soundEnabled={soundEnabled} className={`w-full bg-black/5 dark:bg-white/5 h-10 rounded-xl text-center font-black ${t.textMain} no-spinners transition-colors text-sm focus:bg-black/10 dark:focus:bg-white/10`} />
                                            </div>
                                        </div>
                                    )}
                                 </div>
                             );
                         })}
                     </div>
                 </>
             ) : (
                 <>
                     <div className={`grid ${exType==='weight' ? 'grid-cols-[1fr_2fr_2fr_1fr_1fr]' : 'grid-cols-[1fr_3fr_1fr_1fr]'} gap-2 mb-3 text-xs font-bold text-slate-400 text-center items-center`}>
                        <div>Set</div>
                          {exType === 'weight' && (
                            <div className="flex items-center justify-center gap-1 relative z-20">
                              <span>{isImp ? 'LBS' : 'KG'}</span>
                              <div className="relative inline-flex items-center">
                                <button 
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setShowWeightInfo(prev => !prev); }}
                                  className={`p-0.5 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] ${showWeightInfo ? 'text-sky-400 scale-110' : 'text-slate-400 hover:text-sky-400'}`}
                                  title="Info Aturan Input & Total Beban"
                                >
                                  <Info size={13} strokeWidth={2.2} />
                                </button>

                                {/* Tooltip Popover (Menempel langsung di bawah ikon Info, Glassmorphism, dismiss klik luar) */}
                                {showWeightInfo && (
                                  <>
                                    <div 
                                      className="fixed inset-0 z-20 bg-transparent overscroll-contain touch-none" data-close-modal="true"
                                      onClick={(e) => { e.stopPropagation(); setShowWeightInfo(false); }} 
                                    />
                                    <div 
                                      className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-max max-w-[240px] px-3.5 py-2 rounded-2xl bg-[#0a1022] border border-white/15 backdrop-blur-xl text-left shadow-2xl shadow-black/80 z-30 animate-in fade-in zoom-in-95 duration-150 pointer-events-auto normal-case tracking-normal font-normal"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="font-bold text-xs text-sky-400 whitespace-nowrap">
                                        {eqConfig.inputRule === 'plates_total' || eqConfig.inputRule === 'total_plates' ? 'Input Total Plat 2 Sisi' :
                                         eqConfig.inputRule === 'plate_per_side' ? 'Input Plat 1 Sisi' :
                                         eqConfig.inputRule === 'pin' ? 'Input Pin Beban' :
                                         eqConfig.inputRule === 'per_side_or_pin' ? (eqConfig.baseWeight > 0 ? 'Input Plat / Pin' : 'Input Beban 1 Sisi / Pin') :
                                         eqConfig.inputRule === 'dumbbell_single' ? 'Input 1 Dumbbell' :
                                         eqConfig.inputRule === 'bodyweight_plus' ? 'Input Tambahan Beban' :
                                         `Input ${eqConfig.label}`}
                                      </div>
                                      {eqConfig.baseWeight > 0 && (
                                        <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-300 font-medium">
                                          <span>{getBaseWeightLabel(eqConfig)}</span>
                                        </div>
                                      )}
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        {/* Detik, bukan menit: kolom ini mengisi set.d yang disimpan dalam detik
                            (lihat isSecondsFormat di bawah). ImmersiveWorkout memberi label sama. */}
                        {exType === 'time' && <div>Detik</div>}
                        {exType !== 'time' && <div>Reps</div>}
                        <div></div>
                        <div></div>
                      </div>

             <div className="space-y-3">
              {sets.map((s, setIdx) => {
                const actW = getSetActualWeight(s, eqConfig);
                const hasWeightDiff = exType === 'weight' && eqConfig.baseWeight > 0 && actW > 0;

                return (
                  <div key={setIdx} className={`grid ${exType==='weight' ? 'grid-cols-[1fr_2fr_2fr_1fr_1fr]' : 'grid-cols-[1fr_3fr_1fr_1fr]'} gap-2 ${hasWeightDiff ? 'items-start' : 'items-center'} text-center transition-opacity ${s.skipped ? 'opacity-50' : s.done ? 'opacity-60' : ''}`}>
                    
                    <div className="flex flex-col items-center justify-center">
                      <button 
                        onClick={() => {
                          if (deletingSetIdx === setIdx) {
                            playSoundEffect('click', soundEnabled);
                            onRemoveSet(ex.id, setIdx);
                            setDeletingSetIdx(null);
                          } else {
                            playSoundEffect('click', soundEnabled);
                            setDeletingSetIdx(setIdx);
                          }
                        }}
                        onBlur={() => setDeletingSetIdx(null)}
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center transition-transform font-black text-sm ${deletingSetIdx === setIdx ? 'bg-rose-500 text-white shadow-lg scale-110' : (s.type === 'warmup' ? 'bg-amber-500/10 text-amber-500' : 'bg-black/5 dark:bg-white/5 text-slate-500 dark:text-slate-400')}`}
                      >
                        {deletingSetIdx === setIdx ? <X size={16}/> : (s.type === 'warmup' ? <Flame size={16} className="opacity-80"/> : getWorkingSetNumber(setIdx))}
                      </button>
                      {hasWeightDiff && <div className="h-3.5 mt-1"></div>}
                    </div>

                    {s.skipped ? (
                      <div className={`${exType === 'weight' ? 'col-span-2' : 'col-span-1'} flex items-center justify-center font-bold text-rose-500 bg-rose-500/10 rounded-2xl h-11 border border-rose-500/20 tracking-wider text-xs sm:text-sm`}>
                        SKIPPED
                      </div>
                    ) : (
                      <>
                        {exType === 'weight' && (
                          <SetWeightCell
                            s={s}
                            setIdx={setIdx}
                            exId={ex.id}
                            eqConfig={eqConfig}
                            isImp={isImp}
                            lang={lang}
                            soundEnabled={soundEnabled}
                            t={t}
                            onUpdateSet={onUpdateSet}
                          />
                        )}
                        
                        {/* KHUSUS TIMER DURASI */}
                         {exType === 'time' && (() => {
                          const rawD = Number(s.d);
                          const effectiveD = (rawD > 0 && rawD <= 5)
                            ? rawD * 60
                            : (s.d !== undefined && s.d !== null && s.d !== '' ? s.d : resolveDefaultExerciseDuration(ex));
                          return (
                            <div className="flex items-center justify-center relative">
                               {activeTimer.idx === setIdx ? (
                                  <div className={`w-full bg-black/5 dark:bg-white/5 h-11 ${s.done ? 'rounded-2xl' : 'rounded-l-2xl'} flex items-center justify-center font-black ${t.textAccent} text-lg ring-2 ring-inset ${t.ringAccent}`}>
                                     {formatTime(activeTimer.timeLeft)}
                                  </div>
                               ) : (
                                  <SwipeInput language={lang?.id || 'ID'} value={effectiveD || ''} onChange={(val)=>onUpdateSet(ex.id, setIdx, 'd', val)} disabled={s.done} step={5} min={0} soundEnabled={soundEnabled} isTimeFormat={true} isSecondsFormat={true} className={`w-full bg-black/5 dark:bg-white/5 h-11 ${s.done ? 'rounded-2xl' : 'rounded-l-2xl'} text-center font-black ${t.textMain} no-spinners transition-colors text-lg focus:bg-black/10 dark:focus:bg-white/10`} />
                               )}
                               {!s.done && (
                                 <button onClick={() => toggleTimer(setIdx, effectiveD)} className={`h-11 w-12 shrink-0 rounded-r-2xl flex items-center justify-center text-white transition-[color,background-color,border-color,opacity,transform,box-shadow] ${activeTimer.idx === setIdx ? 'bg-rose-500 shadow-md' : t.bgAccent + ' hover:opacity-80'}`}>
                                    {activeTimer.idx === setIdx ? <Square size={18}/> : <Play size={18} className="ml-[2px]"/>}
                                 </button>
                               )}
                            </div>
                          );
                        })()}

                        {(exType === 'weight' || exType === 'reps') && (
                          <div className="flex flex-col items-center w-full">
                            <SwipeInput language={lang?.id || 'ID'} value={s.r} onChange={(val)=>onUpdateSet(ex.id, setIdx, 'r', val)} disabled={s.done} step={1} soundEnabled={soundEnabled} className={`w-full bg-black/5 dark:bg-white/5 h-11 rounded-2xl text-center font-black ${t.textMain} no-spinners transition-colors text-lg focus:bg-black/10 dark:focus:bg-white/10`} />
                            {hasWeightDiff && <div className="h-3.5 mt-1"></div>}
                          </div>
                        )}
                      </>
                    )}

                    <div className="flex flex-col items-center justify-center">
                      <button 
                        onClick={() => { playSoundEffect('click', soundEnabled); setActiveSetDetail({ setIdx, rir: s.rir !== undefined ? s.rir : '', rpe: s.rpe !== undefined ? s.rpe : '', notes: s.notes || '' }); }}
                        className={`w-11 h-11 flex justify-center items-center rounded-2xl transition-[color,background-color,border-color,opacity,transform,box-shadow] ${(s.notes || s.rir || s.rpe) ? `${t.bgAccent} text-white shadow-md` : `text-slate-400 bg-black/5 dark:bg-white/5 hover:${t.textAccent} hover:bg-black/10 dark:hover:bg-white/10`}`}
                      >
                        <ClipboardEdit size={16} />
                      </button>
                      {hasWeightDiff && <div className="h-3.5 mt-1"></div>}
                    </div>

                    <div className="flex flex-col items-center justify-center">
                      {/* Sama seperti set beban di atas: mencentang berbunyi 'done_set', membatalkan
                          berbunyi 'click'. Dulu set durasi selalu 'click' — menyelesaikan plank
                          terdengar sama saja dengan menekan tombol biasa. */}
                      <button onClick={() => handleCheckSet(setIdx)} className={`w-11 h-11 rounded-2xl flex justify-center items-center font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${s.skipped ? 'bg-rose-500/20 text-rose-500 border border-rose-500/50 hover:bg-rose-500/30' : s.done ? t.bgAccent + ' text-white shadow-lg scale-105' : 'bg-transparent border-2 ' + t.borderAccentSoft + ' ' + t.textAccent + ' hover:bg-black/5 dark:hover:bg-white/5'}`}>
                        {s.skipped ? <X size={18} /> : <CheckCircle size={18} />}
                      </button>
                      {hasWeightDiff && <div className="h-3.5 mt-1"></div>}
                    </div>

                  </div>
                );
              })}
              </div>
               </>
             )}
               
               <div className="mt-5">
                 <button onClick={() => { playSoundEffect('click', soundEnabled); onAddSet(ex.id); }} className={`w-full py-4 rounded-2xl text-xs font-bold border-2 border-dashed ${t.border} ${t.textMuted} hover:${t.textAccent} hover:bg-black/5 dark:hover:bg-white/5 transition-colors flex items-center justify-center gap-2`}>
                   <Plus size={16} /> {lang.addSet || 'Tambah Set'}
                 </button>
               </div>
           </div>
        </div>

        {/* SET DETAILS MODAL (BOTTOM SHEET) */}
        {activeSetDetail !== null && createPortal(
          <div className="fixed inset-0 z-[999] flex flex-col justify-end bg-black/50 backdrop-blur-sm animate-in fade-in overscroll-contain touch-pan-y" onClick={() => { setActiveSetDetail(null); setShowIntensityInfo(false); }}>
            <div className={`w-full max-w-lg mx-auto bg-white/70 dark:bg-[#121a2f]/70 backdrop-blur-2xl border-t border-white/30 dark:border-white/10 shadow-2xl rounded-t-[2.5rem] p-6 pb-12 sm:pb-8 animate-in slide-in-from-bottom-1/2 duration-300 overscroll-contain`} onClick={e => e.stopPropagation()}>
              
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-xl font-black">Catatan Set {sets[activeSetDetail.setIdx]?.type === 'warmup' ? 'Pemanasan' : getWorkingSetNumber(activeSetDetail.setIdx)}</h3>
                <button data-close-modal="true" onClick={() => setActiveSetDetail(null)} className={`p-2 rounded-full bg-black/5 dark:bg-white/5 hover:bg-black/10 transition-colors`}>
                  <X size={20} />
                </button>
              </div>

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
                        { label: 'Berat Banget', rpe: 9, rir: 1, color: 'bg-amber-500/10 text-amber-500 dark:text-amber-400 border-amber-500/20' },
                        { label: 'Gagal Angkat', rpe: 10, rir: 0, color: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20' }
                      ].map(tag => (
                        <button
                          key={tag.label}
                          onClick={(e) => {
                            e.preventDefault();
                            playSoundEffect('click', soundEnabled);
                            setActiveSetDetail({
                              ...activeSetDetail,
                              notes: tag.label, // REPLACE text
                              rpe: tag.rpe,
                              rir: tag.rir
                            });
                          }}
                          className={`px-4 py-3 rounded-2xl text-sm font-bold border ${activeSetDetail.notes === tag.label ? tag.color + ' ring-2 ring-current' : 'bg-black/5 dark:bg-white/5 border-transparent hover:bg-black/10 dark:hover:bg-white/10'} text-left transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center justify-between`}
                        >
                          <span>{tag.label}</span>
                          <span className="text-xs opacity-75">{rpeMode ? 'RPE ' + tag.rpe : 'RIR ' + tag.rir}</span>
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
                    }} className="text-xs font-bold text-slate-500 hover:text-sky-400 flex items-center gap-0.5 transition-colors">
                      {rpeMode ? 'RPE' : 'RIR'} <ArrowLeftRight size={10} />
                    </button>
                    <button onClick={() => setShowIntensityInfo(!showIntensityInfo)} className="text-slate-400 hover:text-sky-400 transition-colors"><Info size={12} /></button>
                  </div>
                  
                  {/* POPUP INFO */}
                  {showIntensityInfo && (
                    <>
                      <div className="fixed inset-0 z-40 overscroll-contain touch-none" onClick={(e) => { e.stopPropagation(); setShowIntensityInfo(false); }} />
                      <div className="absolute bottom-full right-0 mb-4 w-64 p-4 rounded-3xl bg-white/98 dark:bg-[#121a2f]/98 shadow-2xl border border-black/10 dark:border-white/10 animate-in slide-in-from-bottom-2 z-50 pointer-events-none">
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

              <div className="flex gap-3 mt-6">
                <button 
                  onClick={() => {
                     playSoundEffect('click', soundEnabled);
                     const emptyDetail = { setIdx: activeSetDetail.setIdx, notes: '', rpe: '', rir: '' };
                     handleSaveSetDetail(ex.id, activeSetDetail.setIdx, emptyDetail);
                  }} 
                  className={`flex-1 py-4 rounded-2xl border-2 border-rose-500/20 text-rose-500 font-bold text-base hover:bg-rose-500/10 transition-colors bg-rose-500/5`}
                >
                  Hapus Data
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
};

const areEqual = (prev, next) => {
  if (prev.ex?.id !== next.ex?.id || prev.ex?.name !== next.ex?.name) return false;
  if (prev.idx !== next.idx) return false;
  if (prev.isSkip !== next.isSkip) return false;
  if (prev.isExtra !== next.isExtra) return false;
  if (prev.isWorkoutActive !== next.isWorkoutActive) return false;
  if (prev.activeGymId !== next.activeGymId) return false;
  if (prev.gymProfiles !== next.gymProfiles) return false;
  if (prev.soundEnabled !== next.soundEnabled) return false;
  if (prev.canDeleteCompleted !== next.canDeleteCompleted) return false;
  if (prev.units?.weight !== next.units?.weight) return false;
  if (prev.t !== next.t || prev.lang !== next.lang) return false;

  // Bandingkan overloadHint
  if (prev.overloadHint !== next.overloadHint) {
    if (
      prev.overloadHint?.text !== next.overloadHint?.text ||
      prev.overloadHint?.isNewRecord !== next.overloadHint?.isNewRecord ||
      prev.overloadHint?.mode !== next.overloadHint?.mode ||
      prev.overloadHint?.rm10Number !== next.overloadHint?.rm10Number ||
      prev.overloadHint?.rm10 !== next.overloadHint?.rm10 ||
      prev.overloadHint?.targetAchieved !== next.overloadHint?.targetAchieved ||
      prev.overloadHint?.targetExceeded !== next.overloadHint?.targetExceeded
    ) {
      return false;
    }
  }

  // Bandingkan sets (field aktual: w, r, d, total_w, kardio, note, status)
  const pSets = prev.sets || [];
  const nSets = next.sets || [];
  if (pSets.length !== nSets.length) return false;
  for (let i = 0; i < pSets.length; i++) {
    const p = pSets[i];
    const n = nSets[i];
    if (p === n) continue;
    if (
      p.w !== n.w ||
      p.r !== n.r ||
      p.d !== n.d ||
      p.total_w !== n.total_w ||
      p.duration !== n.duration ||
      p.distance !== n.distance ||
      p.speed !== n.speed ||
      p.incline !== n.incline ||
      p.note !== n.note ||
      p.done !== n.done ||
      p.skipped !== n.skipped ||
      p.rpe !== n.rpe ||
      p.intensity !== n.intensity ||
      p.type !== n.type
    ) {
      return false;
    }
  }

  return true;
};

export default React.memo(ExerciseCard, areEqual);
