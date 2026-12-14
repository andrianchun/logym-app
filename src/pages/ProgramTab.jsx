import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Plus, GripVertical, ArrowUp, ArrowDown, Clock, Link as LinkIcon, X, Dumbbell, ChevronRight, ChevronDown, ChevronUp, Copy, FolderOpen, Trash2, CheckCircle2, Calendar, Edit2, ArrowLeftRight, Share2, Check, Brain } from 'lucide-react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { formatTarget, getVideoId } from '../data/constants';
import { playSoundEffect } from '../utils/audio';
import SwipeInput from '../components/SwipeInput';
import AlternativeExerciseModal from '../components/AlternativeExerciseModal';
import CreatePostModal from '../components/CreatePostModal';
import useDialog from '../hooks/useDialog';
import { getPlanBgConfig } from '../utils/planBg';
import { defaultSetWeight, gymStepFor, getEquipmentConfig, resolveExerciseKind } from '../utils/workoutCalc';
import UserProfileModal from '../components/UserProfileModal';

const PlanNameInput = ({ initialValue, onSave, className, placeholder }) => {
  const [val, setVal] = useState(initialValue);
  useEffect(() => setVal(initialValue), [initialValue]);
  return (
    <input
      type="text"
      value={val}
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => onSave(val)}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.target.blur(); }}
      className={className}
      placeholder={placeholder}
    />
  );
};

const SortableExerciseItem = ({
  ex, prevEx, idx, routineId, t, lang, soundEnabled,
  handleUpdateExercise, handleRemoveExercise, handleToggleSupersetInline,
  onReplaceClick, getEquipmentColor, exerciseLibrary, onOpenDetail
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: ex.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 50 : 1,
    position: 'relative',
  };

  const exKind = resolveExerciseKind(ex);
  const isTime = exKind === 'time' || exKind === 'cardio';
  const isSuperset = !!ex.supersetId;
  const isNewSupersetGroup = isSuperset && prevEx && prevEx.supersetId && prevEx.supersetId !== ex.supersetId;
  const lanjutanSuperset = isSuperset && prevEx?.supersetId === ex.supersetId;

  // Resolusi data visual latihan dari library jika kartu belum menyimpannya
  const matchedLibEx = exerciseLibrary?.find(e => e.id === ex.id || e.id === ex.originalId || e.name?.toLowerCase() === ex.name?.toLowerCase());
  const resolvedEx = { ...matchedLibEx, ...ex };
  const thumbSrc = resolvedEx.thumbnailUrl || resolvedEx.gifUrl;
  const ytId = getVideoId(resolvedEx.ytVideo || resolvedEx.videoUrl);
  const fallbackThumb = ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : null;

  return (
    <div 
      ref={setNodeRef} 
      style={style} 
      className={`relative pl-4 sm:pl-5 pr-4 sm:pr-5 py-4 border-b last:border-b-0 ${t.border} transition-colors duration-300 ${isDragging ? 'shadow-2xl ring-2 ' + t.ringAccent + ' scale-[1.02] opacity-100 ' + t.bgCard : 'hover:bg-black/5 dark:hover:bg-white/5'} ${isNewSupersetGroup ? 'mt-4' : ''}`}
    >
      {isSuperset && <div className={`absolute top-0 bottom-0 right-0 w-[6px] ${t.bgAccent}`}></div>}
      {/* Badge menumpuk tepat di garis batas antar kartu */}
      {lanjutanSuperset && (
        <div className="absolute -top-[9px] right-3 z-20 pointer-events-none">
          <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${t.bgAccent} text-white shadow-md`}>
            Superset
          </span>
        </div>
      )}
      <div className="flex items-center justify-between gap-2.5">
        
        {/* Left Column: Thumbnail Langsung di Kiri, Judul, dan Target Sets/Reps */}
        <div className="flex-1 min-w-0 flex items-center gap-2.5 sm:gap-3">
          {/* Thumbnail langsung di sisi kiri tanpa nomor indeks agar ruang lapang */}
          <div 
            onClick={() => onOpenDetail && onOpenDetail(resolvedEx)}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden bg-black/5 dark:bg-white/10 shrink-0 border border-black/10 dark:border-white/10 relative cursor-pointer group/thumb flex items-center justify-center shadow-sm"
            title="Lihat detail latihan"
          >
            {thumbSrc ? (
              <img 
                src={thumbSrc} 
                alt={ex.name} 
                loading="lazy" 
                className="w-full h-full object-cover object-center group-hover/thumb:scale-110 transition-transform duration-200"
                onError={(e) => {
                  if (fallbackThumb && e.target.src !== fallbackThumb) {
                    e.target.src = fallbackThumb;
                  }
                }}
              />
            ) : fallbackThumb ? (
              <img 
                src={fallbackThumb} 
                alt={ex.name} 
                loading="lazy" 
                className="w-full h-full object-cover object-center group-hover/thumb:scale-110 transition-transform duration-200" 
              />
            ) : (
              <Dumbbell size={20} className="text-slate-400" />
            )}
          </div>

          {/* Details & Sets/Reps */}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <div 
              onClick={() => onOpenDetail && onOpenDetail(resolvedEx)}
              className="cursor-pointer group/title"
            >
              <p className={`text-sm sm:text-base font-bold ${t.textMain} truncate w-full leading-tight group-hover/title:${t.textAccent} transition-colors`}>{ex.name}</p>
              <p className={`text-xs font-bold ${t.textMuted} truncate w-full leading-snug mt-0.5`}>
                {ex.equipment || 'BODYWEIGHT'} &bull; {formatTarget(ex.target, lang?.id)}
              </p>
            </div>

            {/* Sets Reps */}
            <div className="flex items-center gap-2 sm:gap-2.5 mt-0.5">
              <div className="flex items-center gap-1.5">
                <span className={`text-xs font-bold ${t.textMuted} uppercase`}>Sets</span>
                <div className={`w-10 sm:w-11 h-7 rounded-lg ${t.inputBg} ${t.textMain} font-bold text-sm focus-within:ring-2 focus-within:${t.ringAccent} transition-[color,background-color,border-color,opacity,transform,box-shadow] overflow-hidden`}>
                  <input
                    type="number"
                    min="0"
                    value={ex.sets === 0 ? '' : ex.sets}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/^0+(?=\d)/, '');
                      if (e.target.value !== clean) e.target.value = clean;
                      handleUpdateExercise(routineId, ex.id, 'sets', clean === '' ? 0 : parseInt(clean, 10) || 0);
                    }}
                    placeholder="0"
                    className="w-full h-full bg-transparent outline-none border-none text-center"
                  />
                </div>
              </div>
              {isTime ? (
                <div className="flex items-center gap-1.5">
                  <span className={`text-xs font-bold ${t.textMuted} uppercase`}>Min</span>
                  <div className={`w-10 sm:w-11 h-7 rounded-lg ${t.inputBg} ${t.textMain} font-bold text-sm focus-within:ring-2 focus-within:${t.ringAccent} transition-[color,background-color,border-color,opacity,transform,box-shadow] overflow-hidden`}>
                    <input
                      type="number"
                      min="0"
                      value={ex.duration === 0 ? '' : ex.duration}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/^0+(?=\d)/, '');
                        if (e.target.value !== clean) e.target.value = clean;
                        handleUpdateExercise(routineId, ex.id, 'duration', clean === '' ? 0 : parseInt(clean, 10) || 0);
                      }}
                      placeholder="0"
                      className="w-full h-full bg-transparent outline-none border-none text-center"
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className={`text-xs font-bold ${t.textMuted} uppercase`}>Reps</span>
                  <div className={`w-10 sm:w-11 h-7 rounded-lg ${t.inputBg} ${t.textMain} font-bold text-sm focus-within:ring-2 focus-within:${t.ringAccent} transition-[color,background-color,border-color,opacity,transform,box-shadow] overflow-hidden`}>
                    <input
                      type="number"
                      min="0"
                      value={ex.reps === 0 ? '' : ex.reps}
                      onFocus={(e) => e.target.select()}
                      onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/^0+(?=\d)/, '');
                        if (e.target.value !== clean) e.target.value = clean;
                        handleUpdateExercise(routineId, ex.id, 'reps', clean === '' ? 0 : parseInt(clean, 10) || 0);
                      }}
                      placeholder="0"
                      className="w-full h-full bg-transparent outline-none border-none text-center"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: 2x2 Buttons */}
        <div className="flex flex-col gap-1.5 flex-shrink-0 ml-2">
          <div className="flex gap-1.5 justify-end">
            <button onClick={() => handleRemoveExercise(routineId, ex.id)} className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors flex items-center justify-center shrink-0" title="Hapus Latihan"><X size={15} /></button>
            {idx > 0 && (
              <button onClick={() => handleToggleSupersetInline(routineId, idx)} className={`w-8 h-8 rounded-xl transition-colors flex items-center justify-center shrink-0 ${isSuperset ? `${t.bgAccentSoft} ${t.textAccent} hover:opacity-80` : 'bg-black/5 dark:bg-white/5 text-slate-400 hover:text-white'}`} title="Gabung Superset dengan latihan di atasnya">
                <LinkIcon size={15} />
              </button>
            )}
          </div>
          <div className="flex gap-1.5 justify-end">
            <div 
              {...attributes} 
              {...listeners}
              className={`cursor-grab active:cursor-grabbing w-8 h-8 rounded-xl bg-black/5 dark:bg-white/5 text-slate-400 hover:text-white transition-colors touch-none flex items-center justify-center shrink-0`} 
              title="Tahan dan geser untuk mengurutkan"
            >
              <GripVertical size={15} />
            </div>
            <button onClick={() => onReplaceClick(ex, routineId, idx)} className={`w-8 h-8 rounded-xl transition-colors bg-black/5 dark:bg-white/5 text-slate-400 hover:text-amber-500 flex items-center justify-center shrink-0`} title="Ganti Latihan Alternatif">
              <ArrowLeftRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const ProgramTab = ({
  isActive = true,
  t, theme, lang, programs, setPrograms, user, exerciseLibrary, soundEnabled,
  setActiveAddModalTarget, saveStateToHistory, openQuestionnaire,
  activePlanIds, setActivePlanIds, gymProfiles, activeGymId,
  focusRoutineId, setFocusRoutineId, setConfirmModal, activityTargets,
  userApiKeys, userProfile, history,
  keyStatuses, setKeyStatuses, setShowSettings,
  setHighlightPostId, setShowProfileModal, setProfileForceTab, onPostCreated,
  weekStartDay = 1,
  onOpenDetail
}) => {
  
  const isDark = theme === 'dark' || (t?.bgApp?.includes('dark') ?? true);
  const isID = (lang?.id || (typeof lang === 'string' ? lang : 'ID')).toUpperCase() === 'ID';

  const scheduleDays = useMemo(() => {
    const allDays = [
      { key: 'Sen', idLabel: 'Sen', enLabel: 'Mon', idShort: 'S', enShort: 'M' },
      { key: 'Sel', idLabel: 'Sel', enLabel: 'Tue', idShort: 'S', enShort: 'T' },
      { key: 'Rab', idLabel: 'Rab', enLabel: 'Wed', idShort: 'R', enShort: 'W' },
      { key: 'Kam', idLabel: 'Kam', enLabel: 'Thu', idShort: 'K', enShort: 'T' },
      { key: 'Jum', idLabel: 'Jum', enLabel: 'Fri', idShort: 'J', enShort: 'F' },
      { key: 'Sab', idLabel: 'Sab', enLabel: 'Sat', idShort: 'S', enShort: 'S' },
      { key: 'Min', idLabel: 'Min', enLabel: 'Sun', idShort: 'M', enShort: 'S' },
    ];
    const ordered = weekStartDay === 0
      ? [allDays[6], ...allDays.slice(0, 6)]
      : allDays;

    return ordered.map(d => ({
      key: d.key,
      full: isID ? d.idLabel : d.enLabel,
      short: isID ? d.idShort : d.enShort
    }));
  }, [isID, weekStartDay]);

  const { dialog, showAlert } = useDialog(isDark);
  const [expandedRoutineId, setExpandedRoutineId] = useState(null);
  // Rincian sesi yang sedang dibuka di KARTU program (bukan di editor). SATU id saja — membuka
  // yang lain otomatis menutup yang sekarang, kalau tidak kartunya jadi panjang sekali.
  const [openRoutineId, setOpenRoutineId] = useState(null);
  const [editingPlanId, setEditingPlanId] = useState(null);
  const [viewingProfile, setViewingProfile] = useState(null);
  const [programsSnapshot, setProgramsSnapshot] = useState(null); // snapshot for Batal/cancel
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  useEffect(() => {
    if (editingPlanId || viewingProfile) {
      const originalOverflow = document.body.style.overflow;
      const originalHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
        document.documentElement.style.overflow = originalHtmlOverflow;
      };
    }
  }, [editingPlanId, viewingProfile]);

  useEffect(() => {
    if (focusRoutineId) {
      setExpandedRoutineId(focusRoutineId);
      setTimeout(() => {
        const el = document.getElementById(`routine-${focusRoutineId}`);
        if (el) {
          const y = el.getBoundingClientRect().top + window.scrollY - 100;
          window.scrollTo({ top: y, behavior: 'smooth' });
        }
        if (setFocusRoutineId) setFocusRoutineId(null);
      }, 300); // Wait for expand animation
    }
  }, [focusRoutineId, setFocusRoutineId]);
  const [warmupUrlInput, setWarmupUrlInput] = useState('');
  const [reorderingId, setReorderingId] = useState(null); 
  const [draggedExId, setDraggedExId] = useState(null);
  const [dragOverExId, setDragOverExId] = useState(null);
  const [showAlternativeModal, setShowAlternativeModal] = useState(false);
  const [detailExercise, setDetailExercise] = useState(null);
  const [routineIdForAlt, setRoutineIdForAlt] = useState(null);
  const [targetIndexForAlt, setTargetIndexForAlt] = useState(null);
  const [pendingShareProgram, setPendingShareProgram] = useState(null);

  const handleSelectAlternative = (newEx) => {
    if (!newEx) return;
    playSoundEffect('success', soundEnabled);
    saveStateToHistory();

    // Buang properti sementara pencarian, scoring, & instruksi besar sebelum masuk ke state program
    const {
      _nameNorm, _nameColl, _nameEnNorm, _nameEnColl, _targetNorm, _allText, _allColl, _slug, score, _searchScore,
      instructions, instructions_id, instructions_en, rm10, rm10Best, lastWeight,
      ...cleanEx
    } = newEx;

    const targetIdStr = detailExercise?.id !== undefined ? String(detailExercise.id) : null;

    setPrograms(prevPrograms => (prevPrograms || []).map(p => {
      if (p.id !== routineIdForAlt) return p;
      const curExercises = Array.isArray(p.exercises) ? p.exercises : [];
      
      // Cari posisi index exercise yang ingin diganti secara deterministik:
      // 1. Cek index yang diklik
      let replaceIdx = -1;
      if (typeof targetIndexForAlt === 'number' && targetIndexForAlt >= 0 && targetIndexForAlt < curExercises.length) {
        if (!targetIdStr || String(curExercises[targetIndexForAlt]?.id) === targetIdStr) {
          replaceIdx = targetIndexForAlt;
        }
      }

      // 2. Fallback pencocokan id tepat
      if (replaceIdx === -1 && targetIdStr) {
        replaceIdx = curExercises.findIndex(e => String(e.id) === targetIdStr);
      }

      // 3. Fallback nama latihan jika id tidak ketemu
      if (replaceIdx === -1 && detailExercise?.name) {
        const dName = detailExercise.name.toLowerCase().trim();
        replaceIdx = curExercises.findIndex(e => (e.name || '').toLowerCase().trim() === dName);
      }

      if (replaceIdx === -1) return p;

      const oldEx = curExercises[replaceIdx];
      const oldKind = resolveExerciseKind(oldEx);
      const newKind = resolveExerciseKind(cleanEx);
      const kindChanged = oldKind !== newKind;
      const newId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : `ex-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;

      const replacement = {
        ...cleanEx,
        id: newId,
        sets: oldEx.sets ?? cleanEx.sets ?? 3,
        reps: kindChanged ? (cleanEx.reps ?? 10) : (oldEx.reps ?? cleanEx.reps ?? 10),
        duration: kindChanged ? (cleanEx.duration ?? 0) : (oldEx.duration ?? cleanEx.duration ?? 0),
        defaultWeight: oldEx.defaultWeight ?? cleanEx.defaultWeight ?? 0,
        supersetId: oldEx.supersetId ?? null
      };

      const nextExercises = [...curExercises];
      nextExercises[replaceIdx] = replacement;

      return {
        ...p,
        exercises: nextExercises
      };
    }));

    setShowAlternativeModal(false);
    setDetailExercise(null);
    setRoutineIdForAlt(null);
    setTargetIndexForAlt(null);
  };
    const handleCreateRoutine = (targetPlanId, targetPlanName) => {
      playSoundEffect('click', soundEnabled);
      const newProg = {
        id: 'prog-' + Date.now(),
        name: 'Rutinitas Baru',
        restTime: 120,
        warmupVideoUrls: [],
        exercises: [],
        planId: targetPlanId === 'custom' ? null : targetPlanId,
        // null, bukan undefined — undefined bikin Firestore nolak seluruh dokumen saat auto-save
        planName: targetPlanName ?? null
      };
      setPrograms([...programs, newProg]);
      setExpandedRoutineId(newProg.id);
      scrollToRoutine(newProg.id);
    };

  const handleDeleteRoutine = (routineId, routineName) => {
    if (programs.length <= 1) return;
    playSoundEffect('click', soundEnabled);
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Rutinitas',
      message: `Yakin ingin menghapus rutinitas "${routineName}"? Daftar latihannya akan hilang, tapi riwayat sesi yang sudah pernah kamu selesaikan tetap aman tersimpan di Kalender.`,
      onConfirm: () => {
        const nextPrograms = (programs || []).filter(p => p.id !== routineId);
        setPrograms(nextPrograms);
        if (expandedRoutineId === routineId) setExpandedRoutineId(null);
        if (editingPlanId && !nextPrograms.some(p => (p.planId || 'custom') === editingPlanId)) {
          setEditingPlanId(null);
          setProgramsSnapshot(null);
          if (setActivePlanIds && activePlanIds.includes(editingPlanId)) {
            setActivePlanIds(activePlanIds.filter(id => id !== editingPlanId));
          }
        }
      }
    });
  };

  const handleDeletePlan = (planId, planName) => {
    playSoundEffect('click', soundEnabled);
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Seluruh Program',
      message: `Yakin ingin menghapus seluruh program "${planName}" beserta semua rutinitas di dalamnya? Tindakan ini tidak bisa dibatalkan — tapi tenang, riwayat sesi latihan yang sudah pernah kamu selesaikan tetap aman tersimpan di Kalender.`,
      onConfirm: () => {
        const remaining = programs.filter(p => (p.planId || 'custom') !== planId);
        setPrograms(remaining);
        setProgramsSnapshot(null);
        setEditingPlanId(null);
        setExpandedRoutineId(null);
        if (activePlanIds.includes(planId)) {
          setActivePlanIds(activePlanIds.filter(id => id !== planId));
        }
      }
    });
  };

  const scrollToRoutine = (rId) => {
    setTimeout(() => {
      const el = document.getElementById(`routine-${rId}`);
      if (el) {
        const container = el.closest('.overflow-y-auto');
        if (container) {
          const headerOffset = 75;
          const containerTop = container.getBoundingClientRect().top;
          const elTop = el.getBoundingClientRect().top;
          const scrollPos = elTop - containerTop + container.scrollTop - headerOffset;
          container.scrollTo({ top: scrollPos, behavior: 'smooth' });
        }
      }
    }, 150); 
  };

  const handleToggleRoutineAccordion = (rId) => {
    if (expandedRoutineId === rId) {
      setExpandedRoutineId(null);
    } else {
      setExpandedRoutineId(rId);
      scrollToRoutine(rId);
    }
  };

  const handleDuplicateRoutine = (routine) => {
    playSoundEffect('click', soundEnabled);
    const dupe = {
      ...routine,
      id: 'prog-' + Date.now(),
      name: routine.name + ' (Copy)',
      exercises: routine.exercises.map(ex => ({ 
        ...ex,
        id: 'ex-' + Date.now() + Math.random().toString(36).substr(2, 5) 
      })),
      warmupVideoUrls: [...(routine.warmupVideoUrls || [])]
    };
    setPrograms([...programs, dupe]);
    setExpandedRoutineId(dupe.id);
    scrollToRoutine(dupe.id);
  };

  const handleRenameRoutine = (routineId, newName) => {
    setPrograms(prevPrograms => prevPrograms.map(p => p.id === routineId ? { ...p, name: newName } : p));
  };

  const restPresets = [60, 90, 120, 180];
  const handleRestTimeChange = (routineId, val) => {
    setPrograms(prevPrograms => prevPrograms.map(p => p.id === routineId ? { ...p, restTime: Number(val) } : p));
  };

  const handleToggleAssignedDay = (routineId, day) => {
    setPrograms(prevPrograms => prevPrograms.map(p => {
      if (p.id !== routineId) return p;
      const currentDays = p.assignedDays || [];
      const newDays = currentDays.includes(day) 
        ? currentDays.filter(d => d !== day)
        : [...currentDays, day];
      return { ...p, assignedDays: newDays };
    }));
  };

  const handleUpdateExercise = (routineId, exId, field, val) => {
    const numVal = val === '' ? '' : Number(val);
    setPrograms(prevPrograms => prevPrograms.map(p => {
      if (p.id !== routineId) return p;
      const targetEx = p.exercises.find(e => e.id === exId);
      const isSupersetSync = field === 'sets' && targetEx && targetEx.supersetId;
      return {
        ...p,
        exercises: p.exercises.map(ex => {
          if (ex.id === exId) return { ...ex, [field]: numVal };
          if (isSupersetSync && ex.supersetId === targetEx.supersetId) return { ...ex, sets: numVal };
          return ex;
        })
      };
    }));
  };

  const handleRemoveExercise = (routineId, exId) => {
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Latihan?',
      message: 'Yakin ingin menghapus latihan ini dari rutinitas?',
      onConfirm: () => {
        playSoundEffect('click', soundEnabled);
        setPrograms(programs.map(p => {
          if (p.id !== routineId) return p;
          
          const targetEx = p.exercises.find(e => e.id === exId);
          let newExercises = p.exercises.filter(ex => ex.id !== exId);
          
          if (targetEx && targetEx.supersetId) {
             const remainingWithSameId = newExercises.filter(ex => ex.supersetId === targetEx.supersetId);
             if (remainingWithSameId.length === 1) {
                newExercises = newExercises.map(ex => ex.supersetId === targetEx.supersetId ? { ...ex, supersetId: null } : ex);
             }
          }
          
          return { ...p, exercises: newExercises };
        }));
      }
    });
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEndDnd = (event, routineId) => {
    const { active, over } = event;
    
    if (over && active.id !== over.id) {
      playSoundEffect('swipe', soundEnabled);
      const updated = (programs || []).map(p => {
        if (p.id !== routineId) return p;
        const oldIndex = p.exercises.findIndex(ex => ex.id === active.id);
        const newIndex = p.exercises.findIndex(ex => ex.id === over.id);
        return {
          ...p,
          exercises: arrayMove(p.exercises, oldIndex, newIndex)
        };
      });
      saveStateToHistory(updated);
      setPrograms(updated);
    }
  };

  const handleToggleSupersetInline = (routineId, exIndex) => {
    playSoundEffect('click', soundEnabled);
    const updated = (programs || []).map(p => {
      if (p.id !== routineId) return p;
      if (exIndex === 0) return p;
      
      let newExercises = [...p.exercises];
      const currentEx = newExercises[exIndex];
      const prevEx = newExercises[exIndex - 1];
      
      if (currentEx.supersetId && currentEx.supersetId === prevEx.supersetId) {
        const targetId = currentEx.supersetId;
        
        let groupItemsToSplit = [];
        for (let i = exIndex; i < newExercises.length; i++) {
           if (newExercises[i].supersetId === targetId) {
               groupItemsToSplit.push(i);
           } else {
               break;
           }
        }
        
        if (groupItemsToSplit.length > 1) {
          const existingIds = p.exercises.map(ex => ex.supersetId).filter(Boolean);
          let newId = 'A';
          for (let i = 0; i < 26; i++) {
             const char = String.fromCharCode(65 + i);
             if (!existingIds.includes(char)) {
                 newId = char;
                 break;
             }
          }
          groupItemsToSplit.forEach(i => {
              newExercises[i] = { ...newExercises[i], supersetId: newId };
          });
        } else {
          groupItemsToSplit.forEach(i => {
              newExercises[i] = { ...newExercises[i], supersetId: null };
          });
        }
        
        const countRemaining = newExercises.filter(ex => ex.supersetId === targetId).length;
        if (countRemaining === 1) {
           newExercises = newExercises.map(ex => ex.supersetId === targetId ? { ...ex, supersetId: null } : ex);
        }
      } else {
        let targetId = prevEx.supersetId;
        if (!targetId) {
          const existingIds = p.exercises.map(ex => ex.supersetId).filter(Boolean);
          targetId = 'A';
          for (let i = 0; i < 26; i++) {
             const char = String.fromCharCode(65 + i);
             if (!existingIds.includes(char)) {
                 targetId = char;
                 break;
             }
          }
          newExercises[exIndex - 1] = { ...prevEx, supersetId: targetId };
        }
        
        const currentId = currentEx.supersetId;
        if (currentId) {
           newExercises = newExercises.map(ex => ex.supersetId === currentId ? { ...ex, supersetId: targetId, sets: prevEx.sets } : ex);
        } else {
           newExercises[exIndex] = { ...currentEx, supersetId: targetId, sets: prevEx.sets };
        }
      }
      
      return { ...p, exercises: newExercises };
    });
    saveStateToHistory(updated);
    setPrograms(updated);
  };

  const handleAddExercise = (routineId) => {
    playSoundEffect('click', soundEnabled);
    setActiveAddModalTarget({ type: 'program', progId: routineId });
  };

  const getEquipmentColor = (eq) => {
    const colors = {
      'Dumbbell': 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
      'Barbell': 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
      'Smith Machine': 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
      'Cable': 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      'Machine': 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
      'Cable/Machine': 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
      'Bodyweight': 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
      'Body Weight': 'bg-pink-500/15 text-pink-600 dark:text-pink-400',
    };
    return colors[eq] || 'bg-slate-500/15 text-slate-600 dark:text-slate-400';
  };

    const groupedPrograms = programs.reduce((acc, prog) => {
      const key = prog.planId || 'custom';
      if (!acc[key]) acc[key] = { planId: key, planName: prog.planName || 'Program Default', planLevel: prog.planLevel, planGoal: prog.planGoal || 'maintenance', routines: [], assignedDays: prog.assignedDays || [], isAI: false };
      if (prog.source === 'ai' || key.startsWith('plan_ai_')) acc[key].isAI = true;
      acc[key].routines.push(prog);
      return acc;
    }, {});

    const handleCreateCustomPlan = () => {
      playSoundEffect('click', soundEnabled);
      const newPlanId = 'custom-' + Date.now();
      
      let baseName = 'Program Custom';
      let uniqueName = baseName;
      let counter = 2;
      while (programs.some(p => p.planName === uniqueName)) {
        uniqueName = `${baseName} (${counter})`;
        counter++;
      }

      const newProg = {
        id: 'prog-' + Date.now(),
        name: 'Rutinitas 1',
        restTime: 120,
        warmupVideoUrls: [],
        exercises: [],
        planId: newPlanId,
        planName: uniqueName
      };
      setPrograms([...programs, newProg]);
      if (setActivePlanIds) setActivePlanIds([...activePlanIds, newPlanId]);
      setExpandedRoutineId(newProg.id);
      // Snapshot BEFORE entering edit — for new plan, snapshot the pre-add state
      setProgramsSnapshot(structuredClone(programs));
      setEditingPlanId(newPlanId);
      
      setTimeout(() => {
        const layout = window.innerWidth < 640 ? 'mobile' : 'desktop';
        const el = document.getElementById(`plan-${layout}-${newPlanId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 100);
    };

    // Ubah nama saat mengetik (onChange) — JANGAN panggil .trim() agar spasi tidak tertelan
    const handleRenamePlan = (planId, newName) => {
      setPrograms(prev => (prev || []).map(p => {
        const pId = p.planId || 'custom';
        if (pId === planId) {
          return { ...p, planName: newName };
        }
        return p;
      }));
    };

    // Finalisasi nama program saat selesai mengetik (onBlur)
    const handleFinalizePlanName = (planId, rawName) => {
      const trimmed = (rawName || '').trim() || 'Program Tanpa Nama';
      let uniqueName = trimmed;
      let counter = 2;
      
      // Pastikan nama baru belum dipakai oleh program/plan LAIN
      while (programs.some(p => (p.planId || 'custom') !== planId && (p.planName || 'Program Default').toLowerCase() === uniqueName.toLowerCase())) {
        uniqueName = `${trimmed} (${counter})`;
        counter++;
      }

      const updated = programs.map(p => {
        const pId = p.planId || 'custom';
        if (pId === planId) {
          return { ...p, planName: uniqueName };
        }
        return p;
      });
      setPrograms(updated);
      saveStateToHistory(updated);
    };

  const renderRoutineEditor = (routine) => {
    return (
      <div className={`px-5 pt-3 pb-3 bg-black/5 dark:bg-white/5 border-t ${t.border} space-y-5 animate-in slide-in-from-top-2 fade-in duration-300`}>
        <div className="mb-2">
          <div className="flex items-center gap-2 mb-3">
            <h4 className={`font-bold text-sm ${t.textMain}`}>Jadwal Hari</h4>
            {(!routine.assignedDays || routine.assignedDays.length === 0) && (
                <span className="text-xs font-black uppercase text-rose-500 bg-rose-500/10 px-2.5 py-1 rounded-lg">Wajib Diisi</span>
            )}
          </div>
          <div className="flex justify-between w-full gap-1 sm:gap-2">
            {scheduleDays.map(dayObj => {
              const day = dayObj.key;
              const isSelected = (routine.assignedDays || []).includes(day);
              return (
                <button 
                  key={day}
                  title={dayObj.full}
                  onClick={() => { playSoundEffect('click', soundEnabled); handleToggleAssignedDay(routine.id, day); }}
                  className={`flex-1 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 ${isSelected ? `${t.bgAccent} text-white shadow-md scale-105` : `${t.inputBg} ${t.textMuted} hover:${t.textMain}`}`}
                >
                  {dayObj.short}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <h4 className={`font-bold text-sm ${t.textMain}`}>Waktu Istirahat Antarset</h4>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center bg-black/20 rounded-xl px-2.5 py-1 border border-white/5 focus-within:border-blue-500/50">
                <input
                  type="number"
                  min="0"
                  max="15"
                  value={Math.floor((routine.restTime ?? 120) / 60) === 0 ? '' : Math.floor((routine.restTime ?? 120) / 60)}
                  placeholder="0"
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/^0+(?=\d)/, '');
                    if (e.target.value !== raw) e.target.value = raw;
                    const m = raw === '' ? 0 : Math.max(0, parseInt(raw, 10) || 0);
                    const s = (routine.restTime ?? 120) % 60;
                    handleRestTimeChange(routine.id, m * 60 + s);
                  }}
                  className="w-8 bg-transparent text-blue-400 placeholder:text-blue-400 font-black text-center text-sm outline-none"
                />
                <span className="text-xs font-bold text-slate-400">mnt</span>
              </div>
              <div className="flex items-center bg-black/20 rounded-xl px-2.5 py-1 border border-white/5 focus-within:border-blue-500/50">
                <input
                  type="number"
                  min="0"
                  max="59"
                  step="5"
                  value={(routine.restTime ?? 120) % 60 === 0 ? '' : (routine.restTime ?? 120) % 60}
                  placeholder="0"
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/^0+(?=\d)/, '');
                    if (e.target.value !== raw) e.target.value = raw;
                    const m = Math.floor((routine.restTime ?? 120) / 60);
                    const s = raw === '' ? 0 : Math.max(0, Math.min(59, parseInt(raw, 10) || 0));
                    handleRestTimeChange(routine.id, m * 60 + s);
                  }}
                  className="w-8 bg-transparent text-blue-400 placeholder:text-blue-400 font-black text-center text-sm outline-none"
                />
                <span className="text-xs font-bold text-slate-400">dtk</span>
              </div>
            </div>
          </div>
        </div>

        {/* Exercises */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <h4 className={`font-bold text-sm ${t.textMain}`}>Daftar Latihan</h4>
          </div>

          {(routine.exercises || []).length === 0 ? (
             <button onClick={() => handleAddExercise(routine.id)} className="w-full py-4 mt-2 mb-2 border-2 border-dashed border-white/10 text-blue-400 hover:text-blue-300 hover:bg-blue-400/5 hover:border-blue-400/20 font-bold rounded-[100px] transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95 flex items-center justify-center gap-2">
                 <Plus size={20} /> Latihan
             </button>
          ) : (
            <div className="-mx-5 bg-black/5 dark:bg-white/5">
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={(e) => handleDragEndDnd(e, routine.id)}
              >
                <SortableContext items={(routine.exercises || []).map(ex => ex.id)} strategy={verticalListSortingStrategy}>
                  {(routine.exercises || []).map((ex, idx) => (
                    <SortableExerciseItem
                      key={ex.id}
                      ex={ex}
                      prevEx={idx > 0 ? (routine.exercises || [])[idx - 1] : null}
                      idx={idx}
                      routineId={routine.id}
                      t={t}
                      lang={lang}
                      soundEnabled={soundEnabled}
                      handleUpdateExercise={handleUpdateExercise}
                      handleRemoveExercise={handleRemoveExercise}
                      handleToggleSupersetInline={handleToggleSupersetInline}
                      exerciseLibrary={exerciseLibrary}
                      onOpenDetail={onOpenDetail}
                      onReplaceClick={(ex, rId, replaceIdx) => {
                        setDetailExercise(ex);
                        setRoutineIdForAlt(rId);
                        setTargetIndexForAlt(typeof replaceIdx === 'number' ? replaceIdx : idx);
                        setShowAlternativeModal(true);
                      }}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            </div>
          )}

          {(routine.exercises || []).length > 0 && (
            <div className="flex gap-2 mt-3">
              <button onClick={() => handleAddExercise(routine.id)} className={`flex-1 py-3 border-2 border-dashed ${t.borderAccentSoft} hover:${t.borderAccent} hover:${t.bgAccentSoft} rounded-full ${t.textAccent} font-bold text-sm flex justify-center items-center transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 active:scale-[0.98]`}>
                <Plus size={16} className="mr-1.5" /> Latihan
              </button>
            </div>
          )}
        </div>

      </div>
    );
  };

  // ==========================================
  // RENDER MAIN
  // ==========================================

  const closeEditAndScrollToPlan = (pId) => {
      const el = document.getElementById(`plan-${pId}`) || document.getElementById(`plan-mobile-${pId}`);
      if (el) {
          const endY = el.getBoundingClientRect().top + window.scrollY - 80;
          window.scrollTo({ top: endY, behavior: 'smooth' });
      }
      setEditingPlanId(null);
      setExpandedRoutineId(null);
  };

  const renderPlanCard = (planId, group, isActive) => {
    const bgConfig = getPlanBgConfig(group.planName, planId);

    return (
      <div 
        id={`plan-${planId}`} 
        key={planId} 
        onClick={() => {
          playSoundEffect('click', soundEnabled);
          setEditingPlanId(planId);
          setProgramsSnapshot(structuredClone(programs));
        }}
        className={`scroll-mt-24 rounded-[2rem] border border-white/10 shadow-[0_8px_30px_rgb(0,0,0,0.25)] overflow-hidden transition-colors duration-150 flex flex-col relative min-h-[350px] group/card bg-[#0c1427]/95 cursor-pointer hover:border-white/20`}
      >
              
        {/* Split Header (Left empty, Right glassmorphism) */}
        <div className="flex-none flex flex-row relative z-10 w-full min-h-[350px]">
          
          {/* HEADER BACKGROUND IMAGE (Restricted to header, masked to left hero area) */}
          <div className="absolute inset-0 z-0 pointer-events-none">
            {/* Base Layer for Glassmorphism - Masked to left side to prevent bleeding behind text */}
            <div 
              className={`absolute inset-0 opacity-40`}
              style={{
                backgroundImage: `url('${bgConfig.url}')`,
                backgroundSize: bgConfig.bgSize || 'cover',
                backgroundPosition: bgConfig.position || 'center',
                backgroundRepeat: 'no-repeat',
                WebkitMaskImage: 'linear-gradient(to right, black 35%, transparent 65%)',
                maskImage: 'linear-gradient(to right, black 35%, transparent 65%)'
              }}
            />
            {/* Focal Layer for Left Panel */}
            <div 
              className={`absolute top-0 -bottom-12 left-0 w-[55%] opacity-100`}
              style={{
                WebkitMaskImage: 'linear-gradient(to right, black 75%, transparent 100%)',
                maskImage: 'linear-gradient(to right, black 75%, transparent 100%)'
              }}
            >
              <div 
                className="absolute inset-0"
                style={{
                  backgroundImage: `url('${bgConfig.url}')`,
                  backgroundSize: bgConfig.bgSize || 'cover',
                  backgroundPosition: bgConfig.position || 'center',
                  backgroundRepeat: 'no-repeat',
                  transform: bgConfig.scale ? `scale(${bgConfig.scale})` : 'none',
                  transformOrigin: bgConfig.position || 'center'
                }}
              />
            </div>
          </div>

          {/* Left Side: Empty space so image shows */}
          <div className="w-[45%] relative">
             <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#05070d]/70 z-10" />
          </div>
          
          {/* Right Side: Content with solid contrast surface */}
          <div className="w-[55%] flex flex-col p-4 sm:p-5 border-l bg-[#090e1a]/95 backdrop-blur-2xl border-white/10 shadow-[-12px_0_30px_rgba(0,0,0,0.5)]">
            
            {/* PLAN HEADER */}
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-center gap-2 w-full">
                  {editingPlanId === planId ? (
                    <div className={`relative group inline-block w-full flex-1`} onClick={(e) => e.stopPropagation()}>
                      <PlanNameInput
                        initialValue={group.planName}
                        onSave={(newName) => handleFinalizePlanName(planId, newName)}
                        className="w-full bg-transparent font-black text-lg text-white outline-none border-b-2 border-transparent focus:border-white/50 transition-colors pr-2"
                        placeholder="Nama Program..."
                      />
                    </div>
                  ) : (
                    <h2 className="font-black text-xl flex-1 flex items-center gap-2 text-white drop-shadow-md leading-tight">
                      {group.planName}
                    </h2>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 items-center mt-1">
                  {activityTargets?.nutritionGoal && activityTargets.nutritionGoal !== 'custom' && group.planGoal && group.planGoal !== 'maintenance' && group.planGoal !== activityTargets.nutritionGoal && (
                    <div className="flex items-center gap-1.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2.5 py-1 rounded-lg text-xs font-bold backdrop-blur-md">
                      Beda target: <span className="capitalize">{group.planGoal.replace('_', ' ')}</span>
                    </div>
                  )}

                  {/* Origin Badge */}
                  {(() => {
                    const isAiPlan = group.isAI || group.routines?.some(r => r.source === 'ai' || r.isAI) || planId.startsWith('plan_ai_') || planId.startsWith('ai-');
                    const isCommunityPlan = group.routines?.some(r => r.source === 'community' || r.isCommunity || r.sharedBy);
                    const isCustomPlan = planId.startsWith('custom') || group.routines?.some(r => r.source === 'custom' || r.isCustom);

                    if (isAiPlan) {
                      return (
                        <span className="px-2.5 py-1 text-xs font-black uppercase rounded-lg bg-blue-500/25 text-sky-300 backdrop-blur-md border border-blue-400/30 shadow-sm shadow-blue-500/20">
                          Coach Logy
                        </span>
                      );
                    } else if (isCommunityPlan) {
                      const matchedRoutine = group.routines?.find(r => r.sharedBy || r.authorName || r.authorUsername);
                      const rawUser = matchedRoutine?.sharedBy || matchedRoutine?.authorName || 'komunitas';
                      const cleanUser = rawUser.startsWith('@') ? rawUser.slice(1) : rawUser;
                      const authorUserId = matchedRoutine?.authorId || matchedRoutine?.userId || null;
                      const authorUserPhoto = matchedRoutine?.authorPhoto || matchedRoutine?.userPhoto || null;

                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingProfile({
                              userId: authorUserId,
                              userName: cleanUser,
                              userPhoto: authorUserPhoto
                            });
                          }}
                          className="px-2.5 py-1 text-xs font-bold rounded-lg bg-sky-500/20 text-sky-300 border border-sky-400/30 backdrop-blur-md hover:bg-sky-500/30 active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] cursor-pointer inline-flex items-center gap-1 shadow-sm"
                          title={`Lihat profil @${cleanUser.toLowerCase()}`}
                        >
                          @{cleanUser.toLowerCase()}
                        </button>
                      );
                    } else if (isCustomPlan) {
                      return (
                        <span className="px-2.5 py-1 text-xs font-bold uppercase rounded-lg bg-white/10 text-white backdrop-blur-md border border-white/15">
                          Custom
                        </span>
                      );
                    }

                    return null; // Program bawaan polos tanpa badge
                  })()}
                </div>
              </div>
            </div>

            {/* SCHEDULE LIST — badge hari + chevron buka/tutup rincian set x reps x kg. */}
            <div className="flex-1 overflow-y-auto mb-3 border-t border-white/10 pt-3">
                 <div className="flex flex-col gap-2">
                     {group.routines.map(r => {
                         const isOpen = openRoutineId === r.id;
                         const hari = (r.assignedDays || []);
                         return (
                         <div key={r.id} className="flex flex-col">
                             <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); playSoundEffect('click', soundEnabled); setOpenRoutineId(prev => (prev === r.id ? null : r.id)); }}
                                className="flex items-start gap-2 text-left w-full active:opacity-75 transition-opacity py-0.5"
                             >
                                 <ChevronRight size={14} className={`shrink-0 text-sky-400 transition-transform duration-200 mt-0.5 ${isOpen ? 'rotate-90' : ''}`} />
                                 {hari.length > 0 && (
                                     <span className="shrink-0 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/30 text-xs font-black uppercase tracking-wide text-sky-300 leading-none">
                                         {hari.map(d => scheduleDays.find(sd => sd.key === d)?.full || d).join('/')}
                                     </span>
                                 )}
                                 <span className="text-xs font-bold text-white drop-shadow-sm leading-snug break-words flex-1">{r.name}</span>
                             </button>
                             {isOpen && (
                                 <div className="pl-3.5 pt-1.5 pb-2 flex flex-col gap-1.5 border-l-2 border-sky-500/30 ml-1.5 mt-1" onClick={(e) => e.stopPropagation()}>
                                     {(r.exercises || []).length === 0 && (
                                         <span className="text-xs text-slate-400 italic">Belum ada latihan</span>
                                     )}
                                     {(r.exercises || []).map((ex, exIdx) => {
                                         const matchedLibEx = exerciseLibrary?.find(e => e.id === ex.id || e.id === ex.originalId || e.name?.toLowerCase() === ex.name?.toLowerCase());
                                         const resolvedEx = { ...matchedLibEx, ...ex };
                                         return (
                                           <div 
                                             key={ex.id || exIdx} 
                                             className="flex items-start gap-2.5 py-1.5 cursor-pointer hover:opacity-80 transition-opacity"
                                             onClick={(e) => { e.stopPropagation(); onOpenDetail?.(resolvedEx); }}
                                             title="Klik untuk melihat detail latihan"
                                           >
                                             <span className="w-1.5 h-1.5 rounded-full bg-sky-400/80 shrink-0 mt-1.5" />
                                             <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                                               <span className="text-xs text-slate-200 font-semibold leading-snug break-words w-full" title={ex.name}>
                                                 {ex.name}
                                               </span>
                                               <span className="text-xs text-slate-400 font-bold text-left">
                                                 {(() => {
  const kind = resolveExerciseKind(resolvedEx);
  const isDur = kind === 'time' || kind === 'cardio';
  const durStr = ex.duration ? (Number(ex.duration) > 5 && Number(ex.duration) % 60 !== 0 ? `${ex.duration}s` : `${Number(ex.duration) > 5 ? Number(ex.duration) / 60 : ex.duration}m`) : '1m';
  return `${ex.sets || 3} × ${isDur ? durStr : (ex.reps || durStr)}`;
})()}
                                               </span>
                                             </div>
                                           </div>
                                         );
                                     })}
                                 </div>
                             )}
                         </div>
                         );
                     })}
                 </div>
            </div>

            {/* ACTION BUTTONS */}
            <div className="mt-auto flex items-center gap-2 relative z-10 w-full pt-1">
                <button 
                  onClick={(e) => { 
                    e.stopPropagation();
                    playSoundEffect('success', soundEnabled); 
                    if (isActive) {
                      setActivePlanIds(activePlanIds.filter(id => id !== planId));
                    } else {
                      setActivePlanIds([...activePlanIds, planId]); 
                      setTimeout(() => {
                        const el = document.getElementById(`plan-${planId}`) || document.getElementById(`plan-mobile-${planId}`);
                        if (el) {
                          const y = el.getBoundingClientRect().top + window.scrollY - 80;
                          window.scrollTo({ top: y, behavior: 'smooth' });
                        }
                      }, 100);
                    }
                  }}
                  className={`flex-1 h-[38px] rounded-full font-black text-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95 flex items-center justify-center gap-2 ${isActive ? `${t.bgAccent} text-white shadow-lg border border-transparent` : `bg-white/10 hover:bg-white/20 border border-white/20 text-white shadow-sm`}`}
                >
                  {isActive ? 'Aktif' : 'Aktifkan'}
                </button>
                {true && (
                  <button 
                    onClick={async (e) => {
                      e.stopPropagation();
                      playSoundEffect('click', soundEnabled);
                      if (user) {
                        setPendingShareProgram(group);
                      } else {
                        await showAlert('Kamu harus login untuk membagikan program.', { type: 'info' });
                      }
                    }}
                    className="w-[38px] h-[38px] p-0 rounded-full transition-all flex items-center justify-center bg-white/10 hover:bg-white/20 border border-white/20 text-white shadow-sm shrink-0 active:scale-95"
                    title="Bagikan ke Komunitas"
                  >
                    <Share2 size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
      </div>
    );
  };
  return (
    <div className="flex flex-col pb-6 max-w-4xl mx-auto w-full space-y-3 sm:space-y-4">
      {editingPlanId && groupedPrograms[editingPlanId] && (
        <div className="fixed inset-0 z-[100] bg-slate-950 overflow-y-auto overflow-x-hidden flex flex-col animate-in slide-in-from-bottom-10 fade-in duration-300 w-full h-full pb-20 no-swipe overscroll-contain touch-pan-y">
            {/* DEDICATED VIEW HEADER */}
            <div 
              className="sticky top-0 bg-slate-950/90 backdrop-blur-xl z-[60] border-b border-white/5 shadow-2xl"
              style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 24px))' }}
            >
                <div className="flex items-center justify-between px-4 py-3 max-w-4xl mx-auto w-full gap-3">
                    {/* Spacer kiri agar input judul tetap berada tepat di tengah (seimbang dengan tombol trash di kanan) */}
                    <div className="w-10 shrink-0" aria-hidden="true" />
                    <div className="flex-1 min-w-0 flex justify-center">
                      <input
                          type="text"
                          value={groupedPrograms[editingPlanId]?.planName || ''}
                          onChange={(e) => handleRenamePlan(editingPlanId, e.target.value)}
                          onBlur={(e) => handleFinalizePlanName(editingPlanId, e.target.value)}
                          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.target.blur(); }}
                          maxLength={35}
                          className="text-xl font-black text-white bg-transparent outline-none text-center border-b-2 border-white/20 focus:border-blue-500 transition-colors pb-0.5 w-full max-w-xs"
                          placeholder="Nama Program..."
                      />
                    </div>
                    <button 
                      type="button"
                      onClick={() => handleDeletePlan(editingPlanId, groupedPrograms[editingPlanId].planName)}
                      className="p-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95 flex items-center justify-center shrink-0"
                      title="Hapus Seluruh Program"
                    >
                      <Trash2 size={20} />
                    </button>
                </div>
            </div>

            {/* ROUTINES LIST */}
            <div className="px-4 py-6 flex flex-col gap-6 max-w-4xl mx-auto w-full">
                {groupedPrograms[editingPlanId].routines.map((routine) => {
                    const estDuration = Math.round((routine.exercises || []).reduce((acc, ex) => acc + (parseInt(ex.sets) || 3), 0) * (45 + (parseInt(routine.restTime ?? 120) || 120)) / 60);
                    return (
                        <div id={`routine-${routine.id}`} key={routine.id} className="bg-slate-900 border border-white/5 rounded-3xl overflow-hidden shadow-xl">
                            <div className="p-5 border-b border-white/5 bg-black/20 flex flex-col gap-2.5">
                                {/* Row 1: Routine Name Input + Action Buttons */}
                                <div className="flex items-center justify-between gap-3">
                                    <input
                                        type="text"
                                        value={routine.name}
                                        onChange={(e) => handleRenameRoutine(routine.id, e.target.value)}
                                        onBlur={(e) => { const trimmed = e.target.value.trim() || 'Rutinitas'; handleRenameRoutine(routine.id, trimmed); }}
                                        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) e.target.blur(); }}
                                        className="flex-1 min-w-0 bg-transparent font-black text-xl text-white outline-none focus:border-blue-500/50 border-b-2 border-transparent transition-colors pb-1"
                                        placeholder="Nama Rutinitas..."
                                        maxLength={35}
                                    />
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button onClick={() => handleDuplicateRoutine(routine)} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors" title="Duplikasi Rutinitas"><Copy size={18} /></button>
                                        <button onClick={() => handleDeleteRoutine(routine.id, routine.name)} className="p-2 rounded-xl text-rose-500/70 hover:text-rose-500 hover:bg-rose-500/20 transition-colors" title="Hapus Rutinitas"><X size={20} /></button>
                                        <button onClick={() => handleToggleRoutineAccordion(routine.id)} className={`p-2 rounded-xl transition-colors ${expandedRoutineId === routine.id ? 'text-blue-400' : 'text-slate-400'} hover:bg-white/10`} title="Buka/Tutup Rutinitas">
                                            {expandedRoutineId === routine.id ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                                        </button>
                                    </div>
                                </div>

                                {/* Row 2: Metadata Info (Full Width) */}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 w-full">
                                    {routine.assignedDays && routine.assignedDays.length > 0 && (
                                        <>
                                            <span className="font-bold text-sky-400 uppercase tracking-wide">
                                                {routine.assignedDays.map(d => scheduleDays.find(sd => sd.key === d)?.full || d).join(', ')}
                                            </span>
                                            <span className="text-slate-500">&bull;</span>
                                        </>
                                    )}
                                    <span className="font-medium text-slate-300">
                                        {(routine.exercises || []).length} Latihan
                                    </span>
                                    <span className="text-slate-500">&bull;</span>
                                    <span className="font-medium text-slate-300">
                                        ~{estDuration} mnt
                                    </span>
                                </div>
                            </div>
                            
                            <div className={`grid transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 ease-in-out ${expandedRoutineId === routine.id ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'}`}>
                                <div className="overflow-hidden">
                                    {renderRoutineEditor(routine)}
                                </div>
                            </div>
                        </div>
                    );
                })}
                
                {groupedPrograms[editingPlanId].routines.length > 0 && (
                    <button 
                        onClick={() => handleCreateRoutine(editingPlanId, groupedPrograms[editingPlanId].planName)}
                        className="mt-2 w-full py-4 border-2 border-dashed border-white/10 text-white/50 hover:text-white/80 hover:bg-white/5 hover:border-white/20 font-bold rounded-3xl transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95 flex items-center justify-center gap-2"
                    >
                        <Plus size={20} /> Tambah Rutinitas
                    </button>
                )}
                
                {groupedPrograms[editingPlanId].routines.length === 0 && (
                    <div className="flex flex-col items-center justify-center p-10 border-2 border-dashed border-white/10 rounded-3xl text-slate-500">
                        <Dumbbell size={32} className="mb-3 opacity-50" />
                        <p className="text-sm font-medium">Belum ada rutinitas di program ini.</p>
                        <button 
                            onClick={() => handleCreateRoutine(editingPlanId, groupedPrograms[editingPlanId].planName)}
                            className="mt-4 px-6 py-2.5 bg-blue-500 text-white font-bold rounded-full text-sm active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-lg"
                        >
                            + Tambah Rutinitas
                        </button>
                    </div>
                )}
            </div>

            {/* FIXED FOOTER FOR DEDICATED VIEW */}
            <div className="fixed bottom-0 left-0 right-0 p-4 bg-slate-950/90 backdrop-blur-md border-t border-white/5 z-[60] flex gap-3 pb-8 md:pb-4 justify-center">
                <div className="w-full max-w-4xl flex gap-3">
                    <button 
                        onClick={() => {
                          playSoundEffect('click', soundEnabled);
                          // Restore snapshot to discard all changes
                          const cancelledPlanId = editingPlanId;
                          if (programsSnapshot) {
                            const hadPlanInSnapshot = programsSnapshot.some(p => (p.planId || 'custom') === cancelledPlanId);
                            setPrograms(programsSnapshot);
                            setProgramsSnapshot(null);
                            if (!hadPlanInSnapshot && setActivePlanIds && activePlanIds.includes(cancelledPlanId)) {
                              setActivePlanIds(activePlanIds.filter(id => id !== cancelledPlanId));
                            }
                          }
                          closeEditAndScrollToPlan(cancelledPlanId);
                        }}
                        className="flex-1 py-3.5 rounded-2xl font-bold bg-slate-800 hover:bg-slate-700 text-white transition-colors"
                    >
                        Batal
                    </button>
                    <button 
                        onClick={() => {
                            const invalidRoutine = groupedPrograms[editingPlanId].routines.find(r => !r.assignedDays || r.assignedDays.length === 0);
                            const emptyRoutine = groupedPrograms[editingPlanId].routines.find(r => (r.exercises || []).length === 0);
                            
                            if (invalidRoutine) {
                                showAlert(`Rutinitas "${invalidRoutine.name}" belum memiliki jadwal hari. Silakan pilih minimal 1 hari.`, { type: 'error' });
                            } else if (emptyRoutine) {
                                setConfirmModal({
                                    isOpen: true,
                                    title: 'Rutinitas Kosong',
                                    message: `Rutinitas "${emptyRoutine.name}" belum memiliki latihan sama sekali. Mau dihapus saja atau batal simpan?`,
                                    confirmText: 'Ya, Hapus Saja',
                                    onConfirm: () => {
                                        const nextPrograms = (programs || []).filter(p => p.id !== emptyRoutine.id);
                                        setPrograms(nextPrograms);
                                        if (expandedRoutineId === emptyRoutine.id) setExpandedRoutineId(null);
                                        if (editingPlanId && !nextPrograms.some(p => (p.planId || 'custom') === editingPlanId)) {
                                          setEditingPlanId(null);
                                          setProgramsSnapshot(null);
                                          if (setActivePlanIds && activePlanIds.includes(editingPlanId)) {
                                            setActivePlanIds(activePlanIds.filter(id => id !== editingPlanId));
                                          }
                                        }
                                    }
                                });
                            } else {
                                playSoundEffect('success', soundEnabled);
                                setPrograms(prev => (prev || []).map(p => {
                                  if ((p.planId || 'custom') === editingPlanId) {
                                    return {
                                      ...p,
                                      restTime: p.restTime ?? 120
                                    };
                                  }
                                  return p;
                                }));
                                setProgramsSnapshot(null); // commit changes
                                closeEditAndScrollToPlan(editingPlanId);
                            }
                        }}
                        className="flex-[2] py-3.5 rounded-2xl font-black bg-blue-500 hover:bg-blue-600 text-white shadow-xl shadow-blue-500/20 transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95"
                    >
                        Simpan Program
                    </button>
                </div>
            </div>
        </div>
      )}
      
      <div className={editingPlanId ? 'pointer-events-none' : ''} aria-hidden={!!editingPlanId}>
          {/* AI Generator Banner - REDESIGNED */}
      <div 
        className={`w-full rounded-[2rem] border-0 shadow-[0_8px_30px_rgb(0,0,0,0.12)] overflow-hidden transition-[color,background-color,border-color,opacity,transform,box-shadow] flex flex-col relative min-h-[300px] sm:min-h-[360px]`}
      >
        {/* --- Background Image Layer --- */}
        <div 
          className="absolute inset-0 z-0 pointer-events-none opacity-100"
          style={{
            backgroundImage: `url('/bg-program.webp')`,
            backgroundSize: '130%',
            backgroundPosition: 'center 10%',
            backgroundRepeat: 'no-repeat',
          }}
        />
        <div className={`absolute inset-0 z-0 bg-gradient-to-t ${isDark ? 'from-[#05070d]/90 via-[#05070d]/50 to-transparent' : 'from-[#eef3fb] via-[#eef3fb]/60 to-transparent'} pointer-events-none`} />
        {/* ------------------------------ */}
        
        <div className="mt-auto relative z-10 w-full flex flex-col">
          {/* TEXT HEADER */}
          <div className="w-full sm:w-3/4 p-5 pb-4 sm:p-6 sm:pb-5">
            <div className="flex items-center gap-2 mb-2">
              <h3 className={`font-black text-3xl ${isDark ? 'text-white drop-shadow-lg' : 'text-slate-900'}`}>Program Latihan</h3>
            </div>
            <p className={`text-sm font-medium ${isDark ? 'text-white/90 drop-shadow-md' : 'text-slate-700'} leading-relaxed`}>
              Jawab beberapa pertanyaan untuk mendapatkan program latihan terbaik yang dipersonalisasi untuk Anda.
            </p>
          </div>

          {/* GLASSMORPHISM BUTTONS OVERLAY */}
          <div className={`w-full ${isDark ? 'bg-black/10 backdrop-blur-sm border-t border-white/10' : 'bg-white/50 backdrop-blur-sm border-t border-black/10'} p-5 pt-4 sm:p-6 sm:pt-4 transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300`}>
            <div className="grid grid-cols-2 gap-3">
              <button 
                onClick={() => { playSoundEffect('click', soundEnabled); openQuestionnaire(); }}
                className={`w-full py-3.5 rounded-[14px] font-black ${isDark ? 'text-black bg-white shadow-[0_0_20px_rgba(255,255,255,0.3)]' : 'text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/25'} active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center justify-center text-sm`}
              >
                Coach Logy
              </button>
              <button 
                onClick={() => { 
                  handleCreateCustomPlan(); 
                }}
                className={`w-full py-3.5 rounded-[14px] font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] active:scale-95 flex items-center justify-center text-sm ${isDark ? 'text-white bg-white/10 hover:bg-white/20 border border-white/20 shadow-sm' : 'text-slate-800 bg-black/5 hover:bg-black/10 border border-black/10 shadow-sm'}`}
              >
                Program Custom
              </button>
            </div>
          </div>
        </div>
      </div>
  
      {/* Programs List - Single Responsive Grid (1 kolom di HP, 2 kolom di tablet/desktop) */}
      <div className="w-full">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start w-full">
          {[
            ...Object.entries(groupedPrograms).filter(([id]) => activePlanIds.includes(id)),
            ...Object.entries(groupedPrograms).filter(([id]) => !activePlanIds.includes(id))
          ].map(([planId, group]) => renderPlanCard(planId, group, activePlanIds.includes(planId)))}
        </div>
      </div>

      <div className="h-10"></div>
      
      <AlternativeExerciseModal
        isOpen={showAlternativeModal}
        onClose={() => { setShowAlternativeModal(false); setDetailExercise(null); }}
        originalEx={detailExercise}
        exerciseLibrary={exerciseLibrary}
        onSelectAlternative={handleSelectAlternative}
        t={t} lang={lang} soundEnabled={soundEnabled}
        gymProfiles={gymProfiles} activeGymId={activeGymId}
        history={history}
      />

      {pendingShareProgram && (
        <CreatePostModal
          user={user}
          theme={t.bgCard !== 'bg-white' ? 'dark' : 'light'}
          postDataOverrides={{
            type: 'template',
            programName: pendingShareProgram.name || pendingShareProgram.planName || 'Custom Program',
            programData: {
              name: pendingShareProgram.name || pendingShareProgram.planName || 'Custom Program',
              planName: pendingShareProgram.planName || 'Custom',
              routines: (pendingShareProgram.routines || []).map(r => ({
                id: r.id,
                name: r.name,
                assignedDays: r.assignedDays || [],
                restTime: r.restTime || pendingShareProgram.restTime || 90,
                exercises: (r.exercises || []).map(e => ({
                  id: e.id,
                  name: e.name,
                  sets: e.sets || 3,
                  reps: e.reps || 10,
                  duration: e.duration || 0,
                  target: e.target || [],
                  type: e.type || 'weight',
                  equipment: e.equipment || 'Lainnya',
                  defaultWeight: e.defaultWeight || 0,
                  ytVideo: e.ytVideo || ''
                })),
              })),
              exercises: pendingShareProgram.routines
                ? pendingShareProgram.routines.flatMap(r => (r.exercises || []).map(e => ({
                    id: e.id,
                    name: e.name,
                    sets: e.sets || 3,
                    reps: e.reps || 10,
                    duration: e.duration || 0,
                    target: e.target || [],
                    type: e.type || 'weight',
                    equipment: e.equipment || 'Lainnya',
                    defaultWeight: e.defaultWeight || 0,
                    ytVideo: e.ytVideo || ''
                  })))
                : (pendingShareProgram.exercises || []).map(e => ({
                    id: e.id,
                    name: e.name,
                    sets: e.sets || 3,
                    reps: e.reps || 10,
                    duration: e.duration || 0,
                    target: e.target || [],
                    type: e.type || 'weight',
                    equipment: e.equipment || 'Lainnya',
                    defaultWeight: e.defaultWeight || 0,
                    ytVideo: e.ytVideo || ''
                  })),
              restTime: pendingShareProgram.restTime || 90,
              userName: user?.name || user?.email?.split('@')[0] || 'Anonim',
            }
          }}
          onClose={async (success, newPostId) => {
            setPendingShareProgram(null);
            if (success) {
              if (onPostCreated) onPostCreated(newPostId);
            }
          }}
        />
      )}
      
      {/* Floating Coach Logy button moved to App.jsx for global visibility */}

      {/* GymAIChat is now rendered globally in App.jsx; onAcceptProgram is passed down via prop */}
      
      {viewingProfile && (
        <UserProfileModal
          profileUserId={viewingProfile.userId}
          profileUserName={viewingProfile.userName}
          profileUserPhoto={viewingProfile.userPhoto}
          currentUser={user}
          isDark={isDark}
          t={t}
          onClose={() => setViewingProfile(null)}
          onNavigateToPost={(postId) => {
            setViewingProfile(null);
            if (setHighlightPostId) setHighlightPostId(postId);
          }}
        />
      )}



      {dialog}
      </div>
    </div>
  );
};

// Inactive tab is frozen completely to prevent background CPU/battery drain.
export default React.memo(ProgramTab, (prev, next) => {
  if (!next.isActive) return true;
  if (prev.isActive !== next.isActive) return false;
  const keys = Object.keys(next);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (prev[k] !== next[k] && typeof next[k] !== 'function') return false;
  }
  return true;
});
