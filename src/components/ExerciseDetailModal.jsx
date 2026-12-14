import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Dumbbell, History, Calculator, Replace, Video, Info, ChevronLeft, ChevronRight, Loader2, Play, Box, Camera } from 'lucide-react';
import { formatTarget, resolveProjectedProgramId, defaultMasterExercises, findMatchingMasterExercise, cleanExerciseNameForMatching, canonicalizeExercise, exerciseAliasMap, resolveExerciseDbId, resolveLoggedExercise, getExerciseDisplayName } from '../data/constants';
import { getCachedExercises, fetchExercisesFromApi } from '../utils/exerciseDbApi';
import { resolveExerciseKind, estimate10RM, estimate1RM, getEquipmentConfig, calculateActualWeight, getSetActualWeight, buildExLookupByName, canonicalExId } from '../utils/workoutCalc';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip } from 'recharts';
import SwipeInput from './SwipeInput';
import TwoFrameMotionLoop from './TwoFrameMotionLoop';
import ProtectedLoopVideo from './ProtectedLoopVideo';
import exercise3dConfig from '../data/exercise3dConfig.json';
import { resolveExercise3DConfig } from '../utils/tempoEngine';

const Exercise3DViewer = React.lazy(() => import('./Exercise3DViewer'));
const ARPostureChecker = React.lazy(() => import('./ARPostureChecker'));

export const isSameExerciseEntity = (e1, e2) => {
  if (!e1 || !e2) return false;
  if (e1.id && e2.id && String(e1.id) === String(e2.id)) return true;
  if (e1.originalId && e2.originalId && String(e1.originalId) === String(e2.originalId)) return true;
  if (e1.originalId && String(e1.originalId) === String(e2.id)) return true;
  if (e2.originalId && String(e2.originalId) === String(e1.id)) return true;

  const m1 = findMatchingMasterExercise(e1, defaultMasterExercises);
  const m2 = findMatchingMasterExercise(e2, defaultMasterExercises);
  if (m1 && m2 && m1.id === m2.id) return true;

  const c1 = canonicalizeExercise(e1);
  const c2 = canonicalizeExercise(e2);
  if (c1?.name && c2?.name && cleanExerciseNameForMatching(c1.name) === cleanExerciseNameForMatching(c2.name)) {
    return true;
  }

  const n1 = cleanExerciseNameForMatching(e1.name);
  const n2 = cleanExerciseNameForMatching(e2.name);
  if (!n1 || !n2) return false;
  return n1 === n2;
};

const ExerciseDetailModal = ({ 
  ex: initialEx, 
  onClose, 
  t, 
  lang, 
  fullHistory, 
  units,
  exerciseLibrary,
  setExerciseLibrary,
  programs,
  gymProfiles = null,
  activeGymId = null,
  userProfile = null,
  soundEnabled = true
}) => {
  const isImp = units?.weight === 'lbs';
  const initialExType = resolveExerciseKind(initialEx);
  const historyData = useMemo(() => {
    if (!fullHistory || !initialEx) return [];
    const lookup = buildExLookupByName(fullHistory, [initialEx], exerciseLibrary, ...(programs || []).map(p => p?.exercises));
    const targetCanonical = canonicalExId(initialEx?.name);
    const eqConf = getEquipmentConfig(gymProfiles, activeGymId, initialEx, userProfile);
    const logs = [];

    Object.entries(fullHistory).forEach(([date, dayData]) => {
      if (!dayData || !dayData.workouts) return;
      const workoutsArray = Array.isArray(dayData.workouts) ? dayData.workouts : Object.values(dayData.workouts);
      workoutsArray.forEach(w => {
        if (w.status !== 'completed') return;

        let completedSets = [];
        let pName = w.name || w.programName || 'Sesi Latihan';

        // 1. Scan w.log dengan SSOT lookup
        if (w.log) {
          Object.keys(w.log).forEach(k => {
            const exObj = resolveLoggedExercise(k, lookup);
            const isMatch = (exObj && (canonicalExId(exObj.name) === targetCanonical || isSameExerciseEntity(exObj, initialEx)))
              || isSameExerciseEntity({ id: k, name: k }, initialEx)
              || k === String(initialEx.id)
              || k.startsWith(`${initialEx.id}-`)
              || (initialEx.originalId && (k === String(initialEx.originalId) || k.startsWith(`${initialEx.originalId}-`)));

            if (isMatch) {
              const sets = Array.isArray(w.log[k]) ? w.log[k] : Object.values(w.log[k] || {});
              completedSets.push(...sets.filter(s => s && s.done && !s.skipped));
            }
          });
        }

        // 2. Fallback scan w.exercises jika belum ada dari w.log
        if (completedSets.length === 0 && w.exercises) {
          const targetEx = w.exercises.find(e => isSameExerciseEntity(e, initialEx));
          if (targetEx && Array.isArray(targetEx.sets)) {
            completedSets.push(...targetEx.sets.filter(s => s && s.done && !s.skipped));
          }
        }

        if (completedSets.length > 0) {
          logs.push({
            date,
            programName: pName,
            sets: completedSets.map(s => {
              const inputW = Number(s.input_w !== undefined ? s.input_w : s.w) || 0;
              const totalW = getSetActualWeight(s, eqConf);
              return {
                w: inputW,
                input_w: inputW,
                total_w: totalW,
                base_w: s.base_w !== undefined ? s.base_w : eqConf.baseWeight,
                ratio: s.ratio !== undefined ? s.ratio : eqConf.ratio,
                r: Number(s.r) || 0,
                distance: Number(s.distance) || 0,
                duration: Number(s.duration) || 0,
                rpe: s.rpe || '',
                notes: s.notes || ''
              };
            })
          });
        }
      });
    });

    return logs.sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [fullHistory, initialEx, programs, gymProfiles, activeGymId, userProfile, exerciseLibrary]);

  const historyMax10RM = useMemo(() => {
    let max = 0;
    historyData.forEach(day => {
      day.sets.forEach(s => {
        const c10RM = estimate10RM(s.total_w !== undefined ? s.total_w : s.w, s.r);
        if (c10RM > max) max = c10RM;
      });
    });
    return max;
  }, [historyData]);

  const existingLibEx = exerciseLibrary?.find(e => e.name?.toLowerCase() === initialEx.name?.toLowerCase() || e.id === initialEx.id);
  const stored10RM = existingLibEx?.rm10 || 0;
  const storedLastWeight = existingLibEx?.lastWeight || 0;
  // Acuan yang berlaku = angka tersimpan (sekarang mengikuti sesi TERAKHIR, lihat mergeRm10),
  // bukan rekor tertinggi sepanjang masa. Dulu di sini Math.max(riwayat, tersimpan) — akibatnya
  // sesudah deload angka di layar tetap rekor lama sementara kolom kg saat latihan sudah turun:
  // dua angka berbeda untuk hal yang sama. Rekor tertinggi tetap ditampilkan, terpisah.
  const best10RM = stored10RM || historyMax10RM;

  const [activeTab, setActiveTab] = useState('info'); // info, history, calc
  const toDispWeight = (kg) => (isImp ? Math.round(Number(kg || 0) * 2.20462 * 10) / 10 : Number(kg || 0));
  const [calcWeight, setCalcWeight] = useState(() => toDispWeight(best10RM || storedLastWeight || 50));
  const [calcReps, setCalcReps] = useState(10);
  const [showRmInfo, setShowRmInfo] = useState(false);
  const [isRmSaved, setIsRmSaved] = useState(false);

  React.useEffect(() => {
    setCalcWeight(toDispWeight(best10RM || storedLastWeight || 50));
    setCalcReps(10);
    setActiveMediaIndex(0);
    setIsRmSaved(false);
  }, [initialEx?.id, isImp]); // eslint-disable-line react-hooks/exhaustive-deps

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const [y, m, d] = parts;
    const isMDY = lang?.locale === 'en-US';
    return isMDY ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
  };

  const chartData = useMemo(() => {
    if (!historyData || historyData.length === 0 || initialExType !== 'weight') return [];
    const data = [];
    // historyData diurutkan dari baru ke lama, kita butuh lama ke baru untuk grafik
    historyData.toReversed().forEach(day => {
      let max10RM = 0;
      day.sets.forEach(s => {
        const c = estimate10RM(s.total_w !== undefined ? s.total_w : s.w, s.r);
        if (c > max10RM) max10RM = c;
      });
      if (max10RM > 0) {
        data.push({
          date: formatDate(day.date),
          rm10: isImp ? Number((max10RM * 2.20462).toFixed(1)) : max10RM
        });
      }
    });
    return data;
  }, [historyData, initialExType, isImp, formatDate]);

  // Rumus yang SAMA dengan jalur riwayat. Simpan ke exerciseLibrary selalu dalam KG.
  const oneRM = Math.round(estimate1RM(calcWeight, calcReps) * 10) / 10;
  const calculated10RM = estimate10RM(calcWeight, calcReps);
  const calculated10RMKg = isImp ? Math.round((calculated10RM / 2.20462) * 10) / 10 : calculated10RM;
  const dispBest10RM = toDispWeight(best10RM);
  const dispStored10RM = toDispWeight(stored10RM);
  const dispHistoryMax10RM = toDispWeight(historyMax10RM);

  const handleSave10RM = () => {
    if (!setExerciseLibrary) return;
    setExerciseLibrary(lib => {
      // rm10ManualAt menandai KAPAN acuan ini ditetapkan sendiri oleh user. Tanpa penanda itu,
      // perhitungan ulang dari riwayat akan menaikkan angkanya lagi di sesi berikutnya dan
      // tombol simpan ini jadi tidak ada artinya — padahal justru dipakai untuk MENURUNKAN acuan
      // setelah jeda panjang. Rekor dari sesi SESUDAH tanggal ini tetap boleh menang.
      const manual = { rm10: calculated10RMKg, rm10ManualAt: Date.now() };
      const idx = lib.findIndex(e => e.name?.toLowerCase() === initialEx.name?.toLowerCase() || e.id === initialEx.id);
      if (idx >= 0) {
        const newLib = [...lib];
        newLib[idx] = { ...newLib[idx], ...manual };
        return newLib;
      }
      return [...lib, { ...initialEx, ...manual, id: initialEx.id || Date.now(), isFavorite: false }];
    });
    setIsRmSaved(true);
    setTimeout(() => setIsRmSaved(false), 2000);
  };

  const resolveFullExercise = (raw) => {
    if (!raw) return null;
    const canonical = canonicalizeExercise(raw);
    const masterMatch = findMatchingMasterExercise(canonical, defaultMasterExercises);

    let cachedMatch = null;
    try {
      const cached = getCachedExercises();
      if (cached && cached.length > 0) {
        const rawId = raw.originalId || raw.id;
        const aliasTargetId = exerciseAliasMap?.[String(rawId)];
        if (aliasTargetId) {
          cachedMatch = cached.find(o => String(o.id) === aliasTargetId || String(o.exerciseId) === aliasTargetId.replace(/^edb-/, ''));
        }
        if (!cachedMatch) {
          cachedMatch = findMatchingMasterExercise(masterMatch || canonical, cached);
        }
      }
    } catch (e) {}

    const instId = (canonical.instructions_id && canonical.instructions_id.length > 0)
      ? canonical.instructions_id
      : (masterMatch?.instructions_id && masterMatch.instructions_id.length > 0)
        ? masterMatch.instructions_id
        : cachedMatch?.instructions_id || canonical.instructions || masterMatch?.instructions;

    const instEn = (canonical.instructions_en && canonical.instructions_en.length > 0)
      ? canonical.instructions_en
      : (masterMatch?.instructions_en && masterMatch.instructions_en.length > 0)
        ? masterMatch.instructions_en
        : cachedMatch?.instructions_en || canonical.instructions || masterMatch?.instructions;

    const instructions = (Array.isArray(instId) && instId.length > 0)
      ? instId
      : (Array.isArray(instEn) && instEn.length > 0)
        ? instEn
        : canonical.instructions || masterMatch?.instructions || cachedMatch?.instructions || [];

    const exerciseId = canonical.exerciseId || masterMatch?.exerciseId || cachedMatch?.exerciseId || resolveExerciseDbId(canonical) || resolveExerciseDbId(masterMatch);
    const gifUrl = (masterMatch?.gifUrl && !masterMatch.gifUrl.endsWith('.webp')) ? masterMatch.gifUrl
      : (canonical.gifUrl && !canonical.gifUrl.endsWith('.webp')) ? canonical.gifUrl
      : cachedMatch?.gifUrl || (exerciseId ? `https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/${exerciseId}/0.jpg` : '');

    // Single Source of Truth (SSOT): Jika masterMatch mendefinisikan videoUrl (termasuk empty string ''),
    // maka gunakan nilai masterMatch agar tidak menghidupkan kembali link video usang dari canonical.
    const resolvedVideoUrl = (masterMatch && masterMatch.videoUrl !== undefined)
      ? masterMatch.videoUrl
      : (canonical.videoUrl || cachedMatch?.videoUrl || '');

    const resolvedThumbnailUrl = (masterMatch && masterMatch.thumbnailUrl !== undefined)
      ? masterMatch.thumbnailUrl
      : (canonical.thumbnailUrl || cachedMatch?.thumbnailUrl || '');

    const resolvedYtVideo = (masterMatch && masterMatch.ytVideo !== undefined)
      ? masterMatch.ytVideo
      : (canonical.ytVideo || cachedMatch?.ytVideo || '');

    return {
      ...masterMatch,
      ...canonical,
      exerciseId: exerciseId || masterMatch?.exerciseId || canonical.exerciseId,
      instructions,
      instructions_id: instId || instructions,
      instructions_en: instEn || instructions,
      videoUrl: resolvedVideoUrl,
      thumbnailUrl: resolvedThumbnailUrl,
      gifUrl: gifUrl || masterMatch?.gifUrl || canonical.gifUrl || cachedMatch?.gifUrl || '',
      ytVideo: resolvedYtVideo,
    };
  };

  const [ex, setEx] = useState(() => resolveFullExercise(initialEx));

  React.useEffect(() => {
     const resolved = resolveFullExercise(initialEx);
     setEx(resolved);
     if (initialEx && initialEx.name) {
       fetchExercisesFromApi().then(onlineDb => {
         let onlineMatch = null;
         const rawId = initialEx.originalId || initialEx.id;
         const aliasTargetId = exerciseAliasMap?.[String(rawId)];
         if (aliasTargetId) {
           onlineMatch = onlineDb.find(o => String(o.id) === aliasTargetId || String(o.exerciseId) === aliasTargetId.replace(/^edb-/, ''));
         }
         if (!onlineMatch) {
           onlineMatch = findMatchingMasterExercise(resolved || initialEx, onlineDb);
         }
         if (onlineMatch) {
           const masterMatch = findMatchingMasterExercise(resolved || initialEx);
           setEx(prev => ({ 
             ...prev, 
             exerciseId: prev?.exerciseId || onlineMatch.exerciseId || onlineMatch.id,
             instructions: (onlineMatch.instructions_id && onlineMatch.instructions_id.length > 0) ? onlineMatch.instructions_id : (onlineMatch.instructions || prev?.instructions),
             instructions_id: (onlineMatch.instructions_id && onlineMatch.instructions_id.length > 0) ? onlineMatch.instructions_id : (onlineMatch.instructions || prev?.instructions_id),
             instructions_en: (onlineMatch.instructions_en && onlineMatch.instructions_en.length > 0) ? onlineMatch.instructions_en : (onlineMatch.instructions || prev?.instructions_en),
             videoUrl: (masterMatch && masterMatch.videoUrl !== undefined) ? masterMatch.videoUrl : (prev?.videoUrl || onlineMatch.videoUrl || ''),
             thumbnailUrl: prev?.thumbnailUrl || onlineMatch.thumbnailUrl || (onlineMatch.gifUrl?.endsWith('.webp') ? onlineMatch.gifUrl : prev?.thumbnailUrl),
             gifUrl: (onlineMatch.gifUrl && !onlineMatch.gifUrl.endsWith('.webp')) ? onlineMatch.gifUrl : prev?.gifUrl,
             equipment: prev?.equipment || onlineMatch.equipment
           }));
         }
       }).catch(() => {});
     }
  }, [initialEx]);

  const activeInstructions = useMemo(() => {
    if (!ex) return [];
    if (lang?.id && lang.id !== 'ID') {
      if (Array.isArray(ex.instructions_en) && ex.instructions_en.length > 0) return ex.instructions_en;
      if (Array.isArray(ex.instructions_id) && ex.instructions_id.length > 0) return ex.instructions_id;
      if (Array.isArray(ex.instructions) && ex.instructions.length > 0) return ex.instructions;
      return [];
    }
    if (Array.isArray(ex.instructions_id) && ex.instructions_id.length > 0) return ex.instructions_id;
    if (Array.isArray(ex.instructions) && ex.instructions.length > 0) return ex.instructions;
    return [];
  }, [ex, lang?.id]);


  const parseMedia = (exercise) => {
    let items = [];
    if (!exercise) return items;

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
    // Sesuai permintaan user: "ketika dibuka detail latihan, mending thumbnail yg diam itu gausah, langsung saja dikasih gif yang gerak2 itu aja."
    if (items.length === 0) {
      const fallbackImg = exercise.thumbnailUrl || exercise.gifUrl;
      if (fallbackImg && !fallbackImg.match(/\.(mp4|webm|hxdat)$/i)) {
        items.push({ type: 'image', url: fallbackImg });
      }
    }

    return items;
  };
  const mediaItems = React.useMemo(() => parseMedia(ex), [ex]);
  const [activeMediaIndex, setActiveMediaIndex] = React.useState(0);
  const activeMedia = mediaItems[activeMediaIndex];

  // Kunci scroll background (atas-bawah) saat modal detail aktif
  React.useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    const originalTouchAction = document.body.style.touchAction;
    const originalHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.touchAction = originalTouchAction;
      document.documentElement.style.overflow = originalHtmlOverflow;
    };
  }, []);

  // Swipe logic for media carousel
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [isVideoReady, setIsVideoReady] = useState(false);

  React.useEffect(() => {
    setIsVideoReady(false);
  }, [activeMediaIndex]);

  // Sinkronisasi pemutaran video YouTube saat swipe media
  React.useEffect(() => {
    const iframes = document.querySelectorAll('.exercise-video-iframe');

    iframes.forEach((iframe, idx) => {
      try {
        if (iframe && iframe.contentWindow) {
          if (idx === activeMediaIndex) {
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
          } else {
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), '*');
            iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }), '*');
          }
        }
      } catch (err) {}
    });
  }, [activeMediaIndex]);

  // Custom YouTube Looping Logic reliably using e.source
  React.useEffect(() => {
    const handleMessage = (e) => {
      if (e.origin !== "https://www.youtube.com") return;
      try {
        const data = JSON.parse(e.data);
        if (data.event === "infoDelivery" && data.info) {
          if (data.info.playerState === 0) {
            // Video ended, send seekTo 0 and play to the iframe that emitted the event
            e.source.postMessage(JSON.stringify({event: "command", func: "seekTo", args: [0, true]}), "*");
            e.source.postMessage(JSON.stringify({event: "command", func: "playVideo", args: []}), "*");
          } else if (data.info.playerState === 1) {
            // Video is playing
            setIsVideoReady(true);
          }
        }
      } catch (err) {}
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const handleIframeLoad = (e, idx) => {
    try {
      e.target.contentWindow.postMessage(JSON.stringify({ event: "listening" }), "*");
      if (idx === activeMediaIndex) {
        e.target.contentWindow.postMessage(JSON.stringify({ event: "command", func: "playVideo", args: [] }), "*");
      } else {
        e.target.contentWindow.postMessage(JSON.stringify({ event: "command", func: "pauseVideo", args: [] }), "*");
      }
    } catch (err) {}
  };

  const minSwipeDistance = 40;

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e) => setTouchEnd(e.targetTouches[0].clientX);

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    if (isLeftSwipe && mediaItems.length > 1) {
      setActiveMediaIndex(prev => prev < mediaItems.length - 1 ? prev + 1 : 0);
    }
    if (isRightSwipe && mediaItems.length > 1) {
      setActiveMediaIndex(prev => prev > 0 ? prev - 1 : mediaItems.length - 1);
    }
  };

  // Swipe logic for tabs
  const [tabTouchStart, setTabTouchStart] = useState(null);
  const [tabTouchEnd, setTabTouchEnd] = useState(null);

  const ex3dConfig = useMemo(
    () => resolveExercise3DConfig(ex, exercise3dConfig),
    [ex]
  );
  const [mediaViewMode, setMediaViewMode] = useState('guide'); // 'guide' | '3d'
  const [showARChecker, setShowARChecker] = useState(false);

  useEffect(() => {
    setMediaViewMode('guide');
    setShowARChecker(false);
  }, [initialEx]);

  // SEMUA HOOK SUDAH DIPANGGIL DI ATAS TITIK INI — jangan pernah menyisipkan `return` sebelumnya.
  //
  // Dulu dua cabang di bawah ini berdiri SEBELUM sembilan hook (mediaItems, activeMediaIndex,
  // touchStart/End, isVideoReady, dua useEffect, dua hook swipe tab). React mengenali hook dari
  // URUTAN pemanggilannya, bukan namanya: sekali render menempuh salah satu cabang itu, sembilan
  // hook berikutnya tidak ikut dipanggil, dan render selanjutnya memasangkan state ke slot yang
  // salah — isi satu useState muncul di useState lain. Bugnya acak, tidak melempar error, dan
  // hampir mustahil dilacak dari gejalanya.
  if (!ex) return null;

  if (ex.type === 'warmup' || ex.type === 'cooldown') {
    const urls = ex.ytVideo ? ex.ytVideo.split(/(?:,|\s)+/).filter(v => v.trim()) : [];
    const videos = urls.map(url => {
        const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))((\w|-){11})/);
        return { url, videoId: match ? match[1] : null };
    }).filter(v => v.videoId);

    return createPortal(
      <div role="dialog" aria-modal="true" className={`fixed inset-0 z-[150] flex flex-col ${t.bgApp} no-swipe overscroll-contain touch-pan-y`}>
        <div className="p-4 flex justify-between items-center bg-black/80 absolute top-0 w-full z-20" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
          <h2 className="h2 text-white drop-shadow-md">{getExerciseDisplayName(ex, lang?.id)}</h2>
          <button data-close-modal="true" onClick={onClose} className="p-2 rounded-full bg-white/10 text-white hover:bg-white/20 transition">
            <X size={20} strokeWidth={2.5} />
          </button>
        </div>

        <div className="flex-1 w-full overflow-y-auto hide-scrollbar pb-10" style={{ marginTop: 'calc(56px + max(1rem, env(safe-area-inset-top, 0px)))' }}>
          {videos.length === 0 ? (
            <div className="p-10 flex flex-col items-center text-center opacity-50 mt-20">
              <Video size={64} className={`mb-4 ${t.textMuted}`} />
              <p className={`h3 ${t.textMuted}`}>Tidak ada link video yang tersedia.</p>
            </div>
          ) : (
            <div className="flex flex-col space-y-8 p-4">
              {videos.map((vid, i) => (
                <div key={i} className={`flex flex-col rounded-3xl overflow-hidden shadow-xl ${t.bgCard}`}>
                  <div className="w-full relative pt-[56.25%] bg-black">
                    <iframe 
                      src={`https://www.youtube.com/embed/${vid.videoId}?enablejsapi=1&controls=1&modestbranding=1&playsinline=1&rel=0`}
                      title="YouTube video player" 
                      frameBorder="0" 
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; compute-pressure" 
                      allowFullScreen
                      className="absolute top-0 left-0 w-full h-full"
                    ></iframe>
                  </div>
                  <div className="p-4">
                    <a href={`https://youtu.be/${vid.videoId}`} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl bg-red-600 text-white font-bold body-lg hover:bg-red-700 active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow]">
                      <Play size={20} className="fill-white" /> Buka di Aplikasi YouTube
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>,
      document.body
    );
  }

  const onTabTouchStart = (e) => {
    setTabTouchEnd(null);
    setTabTouchStart(e.targetTouches[0].clientX);
  };

  const onTabTouchMove = (e) => setTabTouchEnd(e.targetTouches[0].clientX);

  const onTabTouchEnd = () => {
    if (!tabTouchStart || !tabTouchEnd) return;
    const distance = tabTouchStart - tabTouchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    
    const tabs = ['info', 'history', 'calc'];
    const currentIndex = tabs.indexOf(activeTab);
    
    if (isLeftSwipe && currentIndex < tabs.length - 1) {
      setActiveTab(tabs[currentIndex + 1]);
    }
    if (isRightSwipe && currentIndex > 0) {
      setActiveTab(tabs[currentIndex - 1]);
    }
  };

  return createPortal(
    <div className={`fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in no-swipe overscroll-contain touch-pan-y`} onClick={onClose}>
      <div className={`w-full max-w-md sm:max-w-4xl mx-auto ${t.bgCard} rounded-[2.5rem] overflow-hidden flex flex-col sm:flex-row h-[85vh] sm:h-[80vh] animate-in zoom-in-95 duration-200 shadow-2xl overscroll-contain`} onClick={e => e.stopPropagation()}>
        
        {/* Kolom Kiri: Header with Video/Image or 3D Viewer */}
        <div className="w-full sm:w-[45%] flex flex-col relative shrink-0 bg-black h-[50%] sm:h-auto rounded-b-[2.5rem] sm:rounded-none z-10 shadow-[0_8px_30px_rgb(0,0,0,0.15)] overflow-hidden">
          {mediaViewMode === '3d' && ex3dConfig ? (
            <div className="relative w-full h-full">
              <React.Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center bg-[#070b14] text-white">
                    <Loader2 size={28} className="animate-spin text-sky-400" />
                  </div>
                }
              >
                <Exercise3DViewer exercise={ex} t={t} lang={lang} />
              </React.Suspense>

              <div className="absolute top-3 right-14 sm:right-3 z-30 flex items-center rounded-full bg-black/70 border border-white/15 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setMediaViewMode('guide')}
                  className="min-h-[36px] px-3 rounded-full text-sm font-bold text-slate-200 hover:text-white transition"
                >
                  {lang?.tr ? lang.tr('guide', 'Panduan') : 'Panduan'}
                </button>
                <button
                  type="button"
                  onClick={() => setMediaViewMode('3d')}
                  className={`min-h-[36px] px-3 rounded-full text-sm font-bold ${t.bgAccent} shadow`}
                >
                  3D
                </button>
              </div>

              <button data-close-modal="true" onClick={onClose} aria-label="Tutup" className="absolute top-3 right-3 bg-black/60 text-white p-2 rounded-full hover:bg-black/80 backdrop-blur-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] sm:hidden z-30">
                <X size={20} />
              </button>
            </div>
          ) : (
          <div 
            className="relative w-full h-full overflow-hidden group touch-pan-y"
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
          >
            <div 
              className="flex h-full transition-transform duration-300 ease-in-out"
              style={{ 
                transform: `translateX(-${activeMediaIndex * (100 / Math.max(1, mediaItems.length))}%)`,
                width: `${Math.max(1, mediaItems.length) * 100}%`
              }}
            >
              {mediaItems.length === 0 ? (
                <div className="w-full h-full flex items-center justify-center">
                  <Dumbbell size={64} className="text-white/20" />
                </div>
              ) : (
                mediaItems.map((media, idx) => (
                  <div key={idx} className="relative h-full flex items-center justify-center shrink-0 overflow-hidden bg-[#0a0f1d]" style={{ width: `${100 / mediaItems.length}%` }}>
                    {media.type === 'video' ? (
                      <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                        {(ex?.thumbnailUrl || ex?.gifUrl) && (
                          <img 
                            src={ex.thumbnailUrl || ex.gifUrl} 
                            alt="" 
                            aria-hidden="true" 
                            className="absolute inset-0 w-full h-full object-cover opacity-25 blur-2xl scale-125 pointer-events-none" 
                          />
                        )}
                        <ProtectedLoopVideo
                          src={media.url}
                          poster={ex?.thumbnailUrl || ex?.gifUrl || ''}
                          active={idx === activeMediaIndex}
                          onError={() => {
                            if (mediaItems.length > 1) {
                              const loopIdx = mediaItems.findIndex(m => m.type === 'motion-loop');
                              if (loopIdx !== -1 && activeMediaIndex === idx) setActiveMediaIndex(loopIdx);
                            }
                          }}
                          className="exercise-video-html5 relative z-10 w-full h-full object-contain pointer-events-none drop-shadow-2xl transition-all duration-300"
                        />
                      </div>
                    ) : media.type === 'motion-loop' ? (
                      <TwoFrameMotionLoop 
                        exerciseId={media.exerciseId} 
                        gifUrl={media.gifUrl} 
                        name={ex?.name} 
                        fallbackUrl={ex?.thumbnailUrl}
                        className="w-full h-full"
                      />
                    ) : (
                      <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                        <img src={media.url} alt="" aria-hidden="true" className="absolute inset-0 w-full h-full object-cover opacity-25 blur-2xl scale-125 pointer-events-none" />
                        <img src={media.url} alt={ex.name} className="relative z-10 w-full h-full object-contain pointer-events-none drop-shadow-2xl" />
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Carousel Controls */}
            {mediaItems.length > 1 && (
              <div className="absolute inset-y-0 left-0 right-0 flex items-center justify-between px-2 opacity-0 group-hover:opacity-100 transition-opacity">
                <button 
                  onClick={(e) => { e.stopPropagation(); setActiveMediaIndex(prev => prev > 0 ? prev - 1 : mediaItems.length - 1); }}
                  className="p-2 rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95"
                >
                  <ChevronLeft size={20} />
                </button>
                <button 
                  onClick={(e) => { e.stopPropagation(); setActiveMediaIndex(prev => prev < mediaItems.length - 1 ? prev + 1 : 0); }}
                  className="p-2 rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            )}
            
            {/* Top Left Equipment Badge */}
            <div className="absolute top-4 left-4 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 text-white/90 border border-white/10 backdrop-blur-md text-xs font-semibold shadow-lg">
              <Dumbbell size={13} className="text-sky-400" />
              <span>{ex.equipment || (lang?.tr ? lang.tr('bodyWeight', 'Berat Badan') : 'Berat Badan')}</span>
            </div>

            {ex3dConfig && (
              <div className="absolute top-3 right-14 sm:right-4 z-20 flex items-center rounded-full bg-black/65 border border-white/15 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setMediaViewMode('guide'); }}
                  className={`min-h-[42px] px-3 rounded-full text-sm font-bold transition ${mediaViewMode === 'guide' ? `${t.bgAccent} shadow` : 'text-slate-200 hover:text-white'}`}
                >
                  {lang?.tr ? lang.tr('guide', 'Panduan') : 'Panduan'}
                </button>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setMediaViewMode('3d'); }}
                  className={`min-h-[42px] px-3 rounded-full text-sm font-bold transition ${mediaViewMode === '3d' ? `${t.bgAccent} shadow` : 'text-slate-200 hover:text-white'}`}
                >
                  3D
                </button>
              </div>
            )}

            {/* Top gradient for obscuring iframe remnants and better button visibility */}
            <div className="absolute top-0 left-0 w-full h-24 bg-gradient-to-b from-black/80 via-black/40 to-transparent z-10 pointer-events-none"></div>

            <button data-close-modal="true" onClick={onClose} aria-label="Tutup" className="absolute top-4 right-4 bg-black/50 text-white p-2 rounded-full hover:bg-black/70 backdrop-blur-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] sm:hidden z-20">
              <X size={20} />
            </button>
            
            <div className="absolute bottom-0 left-0 w-full bg-gradient-to-t from-black/90 via-black/50 to-transparent pt-12 pb-4 px-4 flex flex-col gap-2 z-10">
              <div>
                <h2 className="text-white h1 leading-tight drop-shadow-md">{getExerciseDisplayName(ex, lang?.id)}</h2>
                <div className="flex gap-1.5 mt-1.5 overflow-x-auto hide-scrollbar w-full pb-1 -mx-1 px-1">
                  {ex.target?.map(m => (
                    <span key={m} className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-md text-xs font-bold bg-black/40 text-slate-200 border border-white/10 backdrop-blur-md`}>
                      {formatTarget(m, lang?.id)}
                    </span>
                  ))}
                </div>
              </div>

              {/* Media Indicators */}
              {mediaItems.length > 1 && (
                <div className="flex items-center justify-center gap-2 mt-2.5 py-1">
                  {mediaItems.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMediaIndex(idx);
                      }}
                      aria-label={`Media ${idx + 1}`}
                      className={`h-2.5 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 cursor-pointer ${
                        idx === activeMediaIndex 
                          ? `w-8 ${t.bgAccent} shadow-md` 
                          : 'w-2.5 bg-white/50 hover:bg-white/80'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
          )}
        </div>

        {/* Kolom Kanan: Action Tabs & Tab Content */}
        <div className="w-full sm:w-[55%] flex flex-col bg-transparent overflow-hidden h-full relative">
          {/* Desktop Close Button */}
          <button data-close-modal="true" onClick={onClose} aria-label="Tutup" className="hidden sm:flex absolute top-3 right-3 bg-black/5 hover:bg-rose-500 hover:text-white dark:bg-white/5 dark:hover:bg-rose-500 text-slate-500 dark:text-slate-300 p-2 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] z-20">
            <X size={20} />
          </button>



          <div 
            className="overflow-hidden flex-1 relative"
            style={{ WebkitMaskImage: 'linear-gradient(to bottom, black 80%, transparent 100%)', maskImage: 'linear-gradient(to bottom, black 80%, transparent 100%)' }}
          >
            {ex.type !== 'warmup' && ex.type !== 'cooldown' ? (
              <div 
                className="flex h-full w-[300%] transition-transform duration-300 ease-in-out touch-pan-y"
                style={{ transform: `translateX(-${['info', 'history', 'calc'].indexOf(activeTab) * 33.3333}%)` }}
                onTouchStart={onTabTouchStart}
                onTouchMove={onTabTouchMove}
                onTouchEnd={onTabTouchEnd}
              >
                {/* Tab 1: Instruksi */}
                <div className="w-1/3 h-full p-6 pb-24 overflow-y-auto hide-scrollbar overscroll-contain touch-pan-y">
                  <div className="space-y-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowARChecker(true)}
                        className={`flex-1 min-w-[180px] min-h-[48px] px-4 rounded-2xl ${t.bgAccent} font-bold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all`}
                      >
                        <Camera size={18} />
                        {lang?.tr ? lang.tr('checkPosture', 'Cek Postur (AI PT)') : 'Cek Postur (AI PT)'}
                      </button>

                      {ex3dConfig && (
                        <button
                          type="button"
                          onClick={() => setMediaViewMode((m) => (m === '3d' ? 'guide' : '3d'))}
                          className={`min-h-[48px] px-4 rounded-2xl border ${t.border} ${t.btnBg} ${t.textMain} font-bold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-[color,background-color,border-color,opacity,transform,box-shadow]`}
                        >
                          <Box size={18} />
                          {mediaViewMode === '3d'
                            ? (lang?.tr ? lang.tr('guide2d', 'Panduan 2D') : 'Panduan 2D')
                            : (lang?.tr ? lang.tr('viewer3d', 'Lihat 3D') : 'Lihat 3D')}
                        </button>
                      )}

                      {ex.ytVideo ? (
                        <a 
                          href={ex.ytVideo.startsWith('http') ? ex.ytVideo : `https://www.youtube.com/watch?v=${ex.ytVideo}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl bg-rose-500 text-white font-bold text-sm hover:bg-rose-600 active:scale-[0.98] transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-md shadow-rose-500/20"
                        >
                          <Video size={16} /> {lang?.tr ? lang.tr('watchVideo', 'Tonton Video') : 'Tonton Video'}
                        </a>
                      ) : (
                        <a 
                          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(ex.name + ' shorts tutorial @DeltaBolic @fitnessonlineapp @officialdemic')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl bg-rose-500 text-white font-bold text-sm hover:bg-rose-600 active:scale-[0.98] transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-md shadow-rose-500/20"
                        >
                          <Video size={16} /> {lang?.tr ? lang.tr('searchOnline', 'Cari Online') : 'Cari Online'}
                        </a>
                      )}
                    </div>
                    
                    <div>
                      {activeInstructions && activeInstructions.length > 0 ? (
                        <ol className="list-decimal pl-5 space-y-3">
                          {activeInstructions.map((step, i) => (
                            <li key={i} className={`body-lg ${t.textMain} opacity-90 leading-relaxed`}>{String(step).replace(/^\d+[\.\)]\s*/, '')}</li>
                          ))}
                        </ol>
                      ) : (
                        <p className={`body-lg ${t.textMuted} italic`}>{lang?.tr ? lang.tr('noInstructions', 'Tidak ada instruksi khusus dari database.') : 'Tidak ada instruksi khusus dari database.'}</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Tab 2: Riwayat */}
                <div className="w-1/3 h-full p-4 pb-24 overflow-y-auto hide-scrollbar overscroll-contain touch-pan-y">
                  <div className="space-y-0">
                     {(!historyData || historyData.length === 0) ? (
                       <div className={`text-center py-8 ${t.textMuted}`}>
                         <History size={32} className="mx-auto mb-2 opacity-30" />
                         <p className="body-lg font-bold">Belum ada riwayat latihan ini.</p>
                       </div>
                     ) : (
                       <>
                         {chartData.length > 1 && (
                           <div className={`mb-6 p-4 rounded-2xl border ${t.border} bg-black/5 dark:bg-white/5`}>
                             <div className={`flex items-center justify-between mb-4`}>
                               <h3 className={`body-lg font-bold ${t.textMain}`}>Progresivitas Latihan (10RM)</h3>
                             </div>
                             <div className="w-full h-[120px] -ml-2">
                               <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                                 <AreaChart data={chartData} margin={{ top: 5, right: 0, left: -20, bottom: 0 }}>
                                   <defs>
                                     <linearGradient id="colorRm10" x1="0" y1="0" x2="0" y2="1">
                                       <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3}/>
                                       <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                                     </linearGradient>
                                   </defs>
                                   <XAxis dataKey="date" hide />
                                   <YAxis domain={['auto', 'auto']} hide />
                                   <Tooltip 
                                     contentStyle={{ backgroundColor: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '1rem' }}
                                     itemStyle={{ color: '#3b82f6', fontWeight: 'bold' }}
                                     labelStyle={{ color: '#aaa', marginBottom: '4px' }}
                                   />
                                   <Area type="monotone" dataKey="rm10" name="10RM" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorRm10)" />
                                 </AreaChart>
                               </ResponsiveContainer>
                             </div>
                           </div>
                         )}
                         {historyData.map((log, i) => (
                           <div key={i} className={`mb-3 pb-3 border-b border-dashed last:border-b-0 ${t.border}`}>
                           {/* gap-2 + w-auto, bukan w-[65px]. Lebarnya dulu dipatok 65px padahal
                               "23/08/2026" lebih lebar dari itu, jadi tanggalnya meluber ke nama
                               program dan dua teks itu saling menimpa. */}
                           <div className="flex items-center gap-2 mb-1.5 px-1">
                             <div className={`caption ${t.textMuted} shrink-0 whitespace-nowrap`}>
                               {formatDate(log.date)}
                             </div>
                             <div className={`caption font-bold ${t.textMain} flex-1 truncate`}>
                               {log.programName}
                             </div>
                           </div>
                           <div className={`w-full overflow-hidden rounded-md bg-black/5 dark:bg-white/5`}>
                             <table className="w-full text-xs table-fixed">
                               <thead className={`bg-black/10 dark:bg-white/10 ${t.textMuted}`}>
                                 <tr>
                                   {initialExType === 'cardio' ? (
                                      <>
                                        <th className="py-1 text-center w-12">Set</th>
                                        <th className="py-1 text-center w-12">Jarak</th>
                                        <th className="py-1 text-center w-12">Waktu</th>
                                        <th className="py-1 text-center w-12">Pace</th>
                                        <th className="py-1 px-2 text-left">Notes</th>
                                      </>
                                   ) : (
                                      <>
                                        <th className="py-1 text-center w-8">Set</th>
                                        <th className="py-1 text-center w-14">Beban</th>
                                        {/* Beban aktual = yang benar-benar diangkat (input x rasio + beban dasar alat).
                                            Sebelumnya cuma hidup di dalam perhitungan dan tidak pernah terlihat di riwayat. */}
                                        <th className="py-1 text-center w-14">Total</th>
                                        <th className="py-1 text-center w-10">Reps</th>
                                        <th className="py-1 text-center border-l border-black/5 dark:border-white/5 w-8">RPE</th>
                                        <th className="py-1 px-2 text-left">Notes</th>
                                      </>
                                   )}
                                 </tr>
                               </thead>
                               <tbody>
                                 {log.sets.map((s, idx) => {
                                    if (initialExType === 'cardio') {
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
                                          <tr key={idx} className={`border-t border-black/5 dark:border-white/5 ${t.textMain}`}>
                                            <td className="py-1.5 text-center font-bold opacity-70">{idx + 1}</td>
                                            <td className={`py-1.5 text-center font-bold ${t.textAccent}`}>{s.distance} <span className="text-xs">km</span></td>
                                            <td className="py-1.5 text-center font-bold">{s.duration} <span className="text-xs">mnt</span></td>
                                            <td className="py-1.5 text-center font-bold">{paceStr}</td>
                                            <td className={`py-1.5 px-2 text-left italic truncate ${s.notes ? '' : 'opacity-30'}`} title={s.notes}>{s.notes || '-'}</td>
                                          </tr>
                                        );
                                    }
                                    return (
                                      <tr key={idx} className={`border-t border-black/5 dark:border-white/5 ${t.textMain}`}>
                                        <td className="py-1.5 text-center font-bold opacity-70">{idx + 1}</td>
                                        <td className={`py-1.5 text-center font-bold ${t.textAccent}`}>{isImp ? Number((s.w * 2.20462).toFixed(1)) : s.w} <span className="text-xs">{isImp ? 'lbs' : 'kg'}</span></td>
                                        {/* Diredupkan kalau sama dengan beban yang diketik — alat tanpa beban dasar
                                            dan tanpa katrol memang menghasilkan angka yang sama, dan mengulangnya
                                            dengan penekanan yang sama cuma bikin mata bekerja dua kali. */}
                                        <td className={`py-1.5 text-center font-bold ${Number(s.total_w) !== Number(s.w) ? '' : 'opacity-30'}`}>
                                          {isImp ? Number((Number(s.total_w || s.w) * 2.20462).toFixed(1)) : Number(s.total_w || s.w)} <span className="text-xs">{isImp ? 'lbs' : 'kg'}</span>
                                        </td>
                                        <td className="py-1.5 text-center font-bold">{s.r}</td>
                                        <td className={`py-1.5 text-center border-l border-black/5 dark:border-white/5 ${s.rpe ? '' : 'opacity-30'}`}>{s.rpe || '-'}</td>
                                        <td className={`py-1.5 px-2 text-left italic truncate ${s.notes ? '' : 'opacity-30'}`} title={s.notes}>{s.notes || '-'}</td>
                                      </tr>
                                    );
                                 })}
                               </tbody>
                             </table>
                           </div>
                         </div>
                       ))}
                       </>
                     )}
                  </div>
                </div>

                 {/* Tab 3: 1RM Calc / Pace Calc */}
                 <div className="w-1/3 h-full p-5 pb-24 overflow-y-auto hide-scrollbar relative overscroll-contain touch-pan-y">
                     {initialExType === 'cardio' ? (
                       <div className="space-y-4 text-center pb-5">
                          <div className="flex items-center justify-center gap-2">
                             <h3 className={`h3 ${t.textMain}`}>Kalkulator Pace</h3>
                          </div>
                          <div className={`p-3.5 rounded-xl ${t.bgCard} border ${t.border} text-left text-xs ${t.textMuted} space-y-2 shadow-lg mb-4`}>
                             <p>Pace dihitung otomatis pada sesi kardio. Bagian ini dalam pengembangan untuk visualisasi grafik.</p>
                          </div>
                       </div>
                     ) : (
                       <div className="space-y-4 text-center pb-5">
                          <div className="flex items-center justify-center gap-2">
                             <h3 className={`h3 ${t.textMain}`}>Kalkulator RM</h3>
                             <button onClick={() => setShowRmInfo(!showRmInfo)} className={`p-1.5 rounded-full ${t.inputBg} ${t.textMuted} hover:${t.textAccent} transition-colors`}>
                                <Info size={16} />
                             </button>
                          </div>
                          
                          {showRmInfo && (
                             <div className={`p-3.5 rounded-xl ${t.bgCard} border ${t.border} text-left text-xs ${t.textMuted} space-y-2 shadow-lg mb-4`}>
                                <p>Kalkulator RM (Repetition Maximum) digunakan untuk mengestimasi beban maksimal yang bisa kamu angkat berdasarkan set terbaikmu.</p>
                                <p>Acuan 10RM kamu diambil dari <b>sesi terakhir</b> latihan ini (<b>{dispBest10RM} {isImp ? 'lbs' : 'kg'}</b>){dispHistoryMax10RM > dispBest10RM ? <> — rekor tertingginya <b>{dispHistoryMax10RM} {isImp ? 'lbs' : 'kg'}</b></> : null}. Jadi angkanya ikut turun kalau kamu deload, dan salah input bisa terkoreksi sendiri di sesi berikutnya. Mau menetapkan acuan sendiri? Sesuaikan angkanya lalu <b>Simpan</b>.</p>
                                <p className="text-sky-400/90 font-medium"><b>Catatan beban:</b> Angka RM menggunakan <b>total beban aktual</b> (termasuk stik barbel/sled), sehingga standar kekuatan konsisten di semua alat.</p>
                             </div>
                          )}
   
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className={`body-md ${t.textMuted} block mb-0.5`}>Beban Total ({isImp ? 'lbs' : 'kg'})</label>
                              <SwipeInput 
                                value={calcWeight} 
                                onChange={(val) => setCalcWeight(Math.max(0, val))} 
                                step={2.5}
                                min={0}
                                language={lang?.id || 'ID'}
                                className={`w-full px-3 py-2 rounded-xl ${t.inputBg} ${t.textMain} font-black text-center h2 outline-none focus:ring-2 ${t.ringAccent}`}
                              />
                            </div>
                            <div>
                              <label className={`body-md ${t.textMuted} block mb-0.5`}>Repetisi</label>
                              <SwipeInput 
                                value={calcReps} 
                                onChange={(val) => setCalcReps(Math.max(1, val))} 
                                step={1}
                                min={1}
                                language={lang?.id || 'ID'}
                                className={`w-full px-3 py-2 rounded-xl ${t.inputBg} ${t.textMain} font-black text-center h2 outline-none focus:ring-2 ${t.ringAccent}`}
                              />
                            </div>
                          </div>
   
                          <div className={`p-5 rounded-2xl bg-gradient-to-br ${t.gradientBg} shadow-xl border border-white/10`}>
                            <div className="flex justify-between items-center mb-3 border-b border-white/20 pb-3">
                              <div>
                                <p className="text-white/80 text-xs mb-0.5">Estimasi 1RM</p>
                                <p className="text-white h3">{oneRM} <span className="body-md">{isImp ? 'lbs' : 'kg'}</span></p>
                              </div>
                              <div className="text-right">
                                <p className="text-white/80 text-xs mb-0.5">Estimasi 10RM</p>
                                <p className="text-white h3">{calculated10RM} <span className="body-md">{isImp ? 'lbs' : 'kg'}</span></p>
                              </div>
                            </div>
                            
                            <button 
                              onClick={handleSave10RM}
                              disabled={isRmSaved || Math.abs(calculated10RM - dispStored10RM) < 0.05 || Math.abs(calculated10RM - dispBest10RM) < 0.05}
                              className={`w-full py-2.5 font-black body-lg rounded-xl shadow-md transition-[color,background-color,border-color,opacity,transform,box-shadow] ${isRmSaved ? t.bgAccent : (Math.abs(calculated10RM - dispStored10RM) < 0.05 || Math.abs(calculated10RM - dispBest10RM) < 0.05 ? 'bg-white/20 text-white/50 cursor-not-allowed' : 'bg-white text-black hover:bg-slate-100 active:scale-95')}`}
                            >
                              {isRmSaved ? 'Tersimpan' : (Math.abs(calculated10RM - dispBest10RM) < 0.05 ? 'Otomatis Tersimpan' : 'Simpan Acuan Baru')}
                            </button>
                          </div>
                       </div>
                     )}
                  </div>  </div>
            ) : (
              <div className="p-6 h-full text-center text-slate-500 italic flex flex-col items-center justify-center gap-3">
                <Video size={48} className="opacity-20" />
                Tonton video di atas untuk panduan gerakan.
              </div>
            )}
          </div>
          
          {/* Floating Action Tabs */}
          {ex.type !== 'warmup' && ex.type !== 'cooldown' && (
            <div className="absolute bottom-6 left-0 right-0 flex justify-between gap-3 px-5 z-20 pointer-events-none w-full max-w-md mx-auto">
              <button 
                onClick={() => setActiveTab('info')}
                className={`h-14 rounded-full flex items-center justify-center transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 shadow-xl pointer-events-auto backdrop-blur-xl border border-black/10 dark:border-white/10 ${activeTab === 'info' ? `flex-1 ${t.bgAccent} text-white px-5` : 'w-14 bg-white/50 dark:bg-white/10 ' + t.textMain}`}
              >
                <Info size={24} className="shrink-0" />
                <span className={`font-bold text-xs whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 ${activeTab === 'info' ? 'max-w-xs opacity-100 ml-2.5' : 'max-w-0 opacity-0 overflow-hidden m-0'}`}>Instruksi</span>
              </button>
              <button 
                onClick={() => setActiveTab('history')}
                className={`h-14 rounded-full flex items-center justify-center transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 shadow-xl pointer-events-auto backdrop-blur-xl border border-black/10 dark:border-white/10 ${activeTab === 'history' ? `flex-1 ${t.bgAccent} text-white px-5` : 'w-14 bg-white/50 dark:bg-white/10 ' + t.textMain}`}
              >
                <History size={24} className="shrink-0" />
                <span className={`font-bold text-xs whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 ${activeTab === 'history' ? 'max-w-xs opacity-100 ml-2.5' : 'max-w-0 opacity-0 overflow-hidden m-0'}`}>Riwayat</span>
              </button>
              <button 
                onClick={() => setActiveTab('calc')}
                className={`h-14 rounded-full flex items-center justify-center transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 shadow-xl pointer-events-auto backdrop-blur-xl border border-black/10 dark:border-white/10 ${activeTab === 'calc' ? `flex-1 ${t.bgAccent} text-white px-5` : 'w-14 bg-white/50 dark:bg-white/10 ' + t.textMain}`}
              >
                <Calculator size={24} className="shrink-0" />
                <span className={`font-bold text-xs whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 ${activeTab === 'calc' ? 'max-w-xs opacity-100 ml-2.5' : 'max-w-0 opacity-0 overflow-hidden m-0'}`}>
                  {initialExType === 'cardio' ? 'Pace' : 'RM Calc'}
                </span>
              </button>
            </div>
          )}
        </div>

      </div>
      {showARChecker && (
        <React.Suspense fallback={null}>
          <ARPostureChecker
            exercise={ex}
            t={t}
            lang={lang}
            soundEnabled={soundEnabled}
            onClose={() => setShowARChecker(false)}
          />
        </React.Suspense>
      )}
    </div>,
    document.body
  );
};

export default ExerciseDetailModal;
