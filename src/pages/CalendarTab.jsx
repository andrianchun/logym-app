import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Info, CheckCircle, CalendarDays, Edit2, PlayCircle, X, Copy, Repeat, Plus, Clock, Bell, CalendarPlus, CalendarCheck, BellOff, BellRing, ToggleLeft, ToggleRight, Flame, Check, Activity, Loader2 } from 'lucide-react';
// Tanpa import ini, `typeof Capacitor === 'undefined'` di penjadwalan notifikasi selalu bernilai
// true — jadi setiap pengingat latihan diam-diam berhenti di baris pertama dan tidak pernah
// terpasang, di web MAUPUN di APK. Tidak pernah melempar error, jadi tidak ada gejalanya selain
// "notifikasinya kok tidak pernah bunyi".
import { Capacitor } from '@capacitor/core';
import SwipeInput from '../components/SwipeInput';
import { getLocalYMD, resolveProjectedProgramId, getDayWorkouts as sharedGetDayWorkouts, deletedProjectedMap, hasDeletedProjected, weekStripDates, canonicalizeExercise } from '../data/constants';
import { formatNumber } from '../utils/numberFormat';
import { parseWorkoutDurationMinutes, calculateWorkoutCalories, calculateSmartWorkoutCalories, calculateLiveWorkoutCalories, resolveExerciseKind, getEquipmentConfig, calculateActualWeight, getSetActualWeight } from '../utils/workoutCalc';
import PanoramicSlider from '../components/PanoramicSlider';
import { LocalNotifications } from '@capacitor/local-notifications';
import { getLogyNotification } from '../utils/aiAgent';
import ActivityRings from '../components/ActivityRings';
import { AreaChart, Area, ResponsiveContainer, Tooltip } from 'recharts';
import { calculateAge, getHRZone } from '../utils/hrZones';
import { cleanSourceAppName, formatExternalWorkoutName } from '../utils/healthConnect';
import useDialog from '../hooks/useDialog';

// Panel bulan di-memoize agar klik 1 tanggal di mode bulanan HANYA merender ulang 1-2 bulan
// yang terdampak (bukan seluruh 19 bulan / ~570 sel tanggal sekaligus).
const CalendarMonthPanel = React.memo(function CalendarMonthPanel({
  panelDate,
  isID,
  bcp47,
  weekStartDay,
  dayHeaders,
  t,
  todayStr,
  selectedDateInMonth,
  showMonthlyStats,
  history,
  getDayWorkouts,
  checkIsCompletedStrictRef,
  sesiBerjalan,
  userWeight,
  activityTargets,
  onSelectDayRef,
}) {
  const panelYear = panelDate.getFullYear();
  const panelMonth = panelDate.getMonth();
  const panelMonthName = panelDate.toLocaleString(bcp47 || (isID ? 'id-ID' : 'en-US'), { month: 'long' });

  const cells = useMemo(() => {
    const out = [];
    const daysInMonth = new Date(panelYear, panelMonth + 1, 0).getDate();
    let firstDayOfMonth = new Date(panelYear, panelMonth, 1).getDay();
    firstDayOfMonth = (firstDayOfMonth - weekStartDay + 7) % 7;
    for (let i = 0; i < firstDayOfMonth; i++) out.push(null);
    for (let i = 1; i <= daysInMonth; i++) out.push(new Date(panelYear, panelMonth, i));
    return out;
  }, [panelYear, panelMonth, weekStartDay]);

  const targetDuration = activityTargets?.dailyActiveMinutes || ((activityTargets?.weeklyActiveMinutes || activityTargets?.weeklyDuration) ? Math.round((activityTargets.weeklyActiveMinutes || activityTargets.weeklyDuration) / 7) : 45);
  const targetCalories = activityTargets?.burnCalories || activityTargets?.activityCalories || activityTargets?.calories || 400;
  const targetSteps = activityTargets?.steps || 10000;

  return (
    <div className="flex flex-col px-2">
      <h2 className={`text-2xl font-black mb-2 px-1 shrink-0 ${t.textMain} tracking-tight`}>{panelMonthName} {panelYear}</h2>
      <div className="grid grid-cols-7 gap-1 mb-2 px-1 shrink-0">
        {dayHeaders.map((day, i) => (
          <div key={i} className="text-center text-xs font-bold text-slate-500 opacity-80">{day}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0 px-1" style={{ gridAutoRows: '46px' }}>
        {cells.map((dateObj, idx) => {
          if (!dateObj) return <div key={`blank-${idx}`} />;
          const dateKey = getLocalYMD(dateObj);
          const day = dateObj.getDate();
          const workouts = getDayWorkouts(dateKey);
          const isToday = dateKey === todayStr;
          const isSelected = dateKey === selectedDateInMonth;

          let cellStyle = `w-full h-full max-w-[44px] max-h-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-transform cursor-pointer border border-transparent hover:bg-black/5 dark:hover:bg-white/5 text-slate-500 dark:text-slate-300`;
          if (isSelected) {
            cellStyle = `w-full h-full max-w-[44px] max-h-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-transform cursor-pointer ${t.bgAccent} text-white shadow-lg ${t.shadowAccent} scale-[1.1] z-10`;
          } else if (isToday) {
            cellStyle = `w-full h-full max-w-[44px] max-h-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-transform cursor-pointer border-2 ${t.borderAccentSoft} ${t.textAccent} font-bold hover:bg-black/5 dark:hover:bg-white/5`;
          }

          let ringRender = null;
          const dayData = history[dateKey] || {};
          const totalSteps = parseInt(dayData.bioData?.steps) || 0;
          const berjalan = dateKey === todayStr ? sesiBerjalan : null;
          const hasActivity = workouts.length > 0 || totalSteps > 0 || !!berjalan;

          if (showMonthlyStats && hasActivity) {
            const checkStrict = checkIsCompletedStrictRef.current;
            const completedWorkouts = workouts.filter(w => checkStrict(w, dateKey));
            let totalDuration = berjalan?.menit || 0;
            let totalCalories = berjalan?.kkal || 0;
            completedWorkouts.forEach(w => {
              const dur = parseWorkoutDurationMinutes(w.duration) || 0;
              totalDuration += dur;
              const logsToUse = (w.log && Object.keys(w.log).length > 0) ? w.log : (history[dateKey]?.exerciseLogs);
              totalCalories += calculateSmartWorkoutCalories(userWeight, w, logsToUse) || 0;
            });

            ringRender = (
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
                <ActivityRings
                  calories={totalCalories} calorieTarget={targetCalories}
                  duration={totalDuration} durationTarget={targetDuration}
                  steps={totalSteps} stepTarget={targetSteps}
                  size={38} strokeWidth={3} gap={1}
                />
              </div>
            );
          }

          return (
            <div
              key={dateKey}
              onClick={() => onSelectDayRef.current(dateKey)}
              className="flex items-center justify-center p-0.5 min-h-0"
            >
              <div className={cellStyle}>
                {ringRender}
                <span className={`body-md font-bold ${showMonthlyStats ? 'z-10' : 'mb-1'}`}>{day}</span>
                {!showMonthlyStats && workouts.length > 0 && (
                  <div className="absolute bottom-1 flex gap-0.5 items-center">
                    {workouts.slice(0, workouts.length > 3 ? 2 : 3).map(w => {
                      const isDone = checkIsCompletedStrictRef.current(w, dateKey);
                      return (
                        <div key={w.id} className={`w-1 h-1 rounded-full ${isSelected ? (isDone ? 'bg-white' : 'bg-white/30 border border-white/50') : (isDone ? t.bgAccent.replace('text-', 'bg-') : 'bg-transparent border border-slate-400')}`}></div>
                      );
                    })}
                    {workouts.length > 3 && (
                      <span className={`text-xs font-bold leading-none ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>+{workouts.length - 2}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

const CalendarTab = ({
  t, lang, theme, history, setHistory, programs,
  selectedDate, setSelectedDate,
  setActiveTab, soundEnabled, playSoundEffect, navigateToWorkoutDate,
  exerciseLogs, skippedExercises, handleEditPastWorkout,
  weekStartDay = 0, defaultReminderTime = "15:00", reminderEnabled = true,
  unitSystem, units, setConfirmModal, activePlanIds = [], userProfile, gymProfiles, activeGymId, logyPersona = 'santai', activityTargets, sessionToRun, isWorkoutActive, workoutStartTime,
  extraExercises = [], setExtraExercises,
  isActive = true,
  ensureYearHistoryLoaded = null,
  loadingHistoryYear = null
}) => {

  // DURASI & KALORI SESI YANG SEDANG BERJALAN.
  //
  // Kalender membaca `w.duration` dari workout tersimpan, dan field itu baru lahir di
  // handleSaveWorkout — jadi selama latihan masih jalan, hari ini selalu tampak kosong walau
  // set demi set sudah dicentang.
  //
  // Kalorinya TIDAK dihitung dengan rumus baru: tetap lewat calculateSmartWorkoutCalories dengan
  // bentuk workout yang sama seperti sesi tersimpan, supaya angka berjalan dan angka final tidak
  // pernah berbeda untuk data yang sama.
  const [tickBerjalan, setTickBerjalan] = useState(0);
  useEffect(() => {
    if (!isWorkoutActive || !workoutStartTime) return;
    const id = setInterval(() => setTickBerjalan(n => n + 1), 30000);
    return () => clearInterval(id);
  }, [isWorkoutActive, workoutStartTime]);

  const sesiBerjalan = React.useMemo(() => {
    if (!isWorkoutActive || !workoutStartTime) return null;
    const menit = Math.max(0, Math.floor((Date.now() - workoutStartTime) / 60000));
    const adaLog = Object.keys(exerciseLogs || {}).length > 0;
    if (menit < 1 && !adaLog) return null;
    const w = { duration: menit, log: exerciseLogs, exercises: [] };
    return { menit, kkal: Math.round(calculateSmartWorkoutCalories(userProfile?.weight, w, exerciseLogs) || 0) };
    // tickBerjalan sengaja jadi dependensi: dialah satu-satunya yang membuat angka ini maju
    // sementara user diam di tab kalender.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWorkoutActive, workoutStartTime, exerciseLogs, userProfile?.weight, tickBerjalan]);

  const isImp = unitSystem === 'imperial' || units?.weight === 'lbs';
  const isID = (lang?.id || (typeof lang === 'string' ? lang : 'ID')).toUpperCase() === 'ID';

  const dayHeaders = useMemo(() => {
    if (isID) {
      return weekStartDay === 1
        ? ['S', 'S', 'R', 'K', 'J', 'S', 'M']
        : ['M', 'S', 'S', 'R', 'K', 'J', 'S'];
    }
    return weekStartDay === 1
      ? ['M', 'T', 'W', 'T', 'F', 'S', 'S']
      : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  }, [isID, weekStartDay]);
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(() => selectedDate || getLocalYMD(new Date()));
  const { dialog, showAlert } = useDialog(theme === 'dark');

  // Ketika selectedDate dari luar berubah secara eksplisit (misal navigasi program atau login), sinkronkan kalender
  useEffect(() => {
    if (selectedDate && selectedDate !== calendarSelectedDate) {
      setCalendarSelectedDate(selectedDate);
    }
  }, [selectedDate]);

  const [calendarDate, setCalendarDate] = useState(() => {
    const dStr = selectedDate || getLocalYMD(new Date());
    const [y, m, d] = dStr.split('-');
    return new Date(y, parseInt(m)-1, d);
  });

  // Otomatis tarik arsip riwayat tahun lampau saat user bernavigasi ke tahun tsb
  useEffect(() => {
    if (ensureYearHistoryLoaded && calendarDate) {
      ensureYearHistoryLoaded(calendarDate.getFullYear().toString());
    }
  }, [calendarDate, ensureYearHistoryLoaded]);
  
  const [isTablet, setIsTablet] = useState(window.innerWidth >= 640);
  const [calendarMode, setCalendarMode] = useState(() => {
    return localStorage.getItem('Logym_calendar_mode') || localStorage.getItem('logym_calendar_mode') || 'weekly';
  });

  useEffect(() => {
    if (calendarMode === 'weekly' || calendarMode === 'monthly') {
      localStorage.setItem('Logym_calendar_mode', calendarMode);
      localStorage.setItem('logym_calendar_mode', calendarMode);
    }
  }, [calendarMode]);

  // Dengarkan sinyal ganti mode (misal dari selesai latihan di WorkoutTab)
  useEffect(() => {
    const handleSetMode = (e) => {
      if (e.detail === 'weekly' || e.detail === 'monthly') {
        setCalendarMode(e.detail);
        if (e.detail === 'weekly') {
          setShowBottomSheet(true);
        }
      }
    };
    window.addEventListener('logym_set_calendar_mode', handleSetMode);
    return () => window.removeEventListener('logym_set_calendar_mode', handleSetMode);
  }, []);

  // Sinkronkan mode saat tab menjadi aktif
  useEffect(() => {
    if (isActive) {
      const savedMode = localStorage.getItem('Logym_calendar_mode') || localStorage.getItem('logym_calendar_mode');
      if (savedMode && (savedMode === 'weekly' || savedMode === 'monthly')) {
        setCalendarMode(prev => (prev === savedMode ? prev : savedMode));
      }
    }
  }, [isActive]);
  const [showBottomSheet, setShowBottomSheet] = useState(false);
  const [showMonthlyStats, setShowMonthlyStats] = useState(false);

  // Rentang awal -3..+2 (6 bulan) agar mount & layout awal kalender >3x lebih ringan.
  // Meluas otomatis saat scroll mendekati ujung atas/bawah atau melompat lewat picker/tanggal.
  const [monthRange, setMonthRange] = useState(() => {
    const base = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), 1);
    const range = [];
    for (let i = -3; i <= 2; i++) {
      range.push(new Date(base.getFullYear(), base.getMonth() + i, 1));
    }
    return range;
  });
  const isExtendingMonthsRef = useRef(0);
  const handleMonthListScroll = useCallback((e) => {
    const el = e.currentTarget;
    if (!el || isProgrammaticScroll.current) return;
    const now = performance.now();
    if (now < isExtendingMonthsRef.current) return;
    if (el.scrollTop < 180) {
      isExtendingMonthsRef.current = now + 180;
      const prevHeight = el.scrollHeight;
      setMonthRange(prev => {
        const first = prev[0];
        if (!first) return prev;
        const prepend = [];
        for (let i = -3; i <= -1; i++) {
          prepend.push(new Date(first.getFullYear(), first.getMonth() + i, 1));
        }
        return [...prepend, ...prev];
      });
      requestAnimationFrame(() => {
        if (monthListRef.current) {
          const delta = monthListRef.current.scrollHeight - prevHeight;
          if (delta > 0) monthListRef.current.scrollTop += delta;
        }
      });
    } else if (el.scrollTop + el.clientHeight > el.scrollHeight - 220) {
      isExtendingMonthsRef.current = now + 180;
      setMonthRange(prev => {
        const last = prev[prev.length - 1];
        if (!last) return prev;
        const append = [];
        for (let i = 1; i <= 3; i++) {
          append.push(new Date(last.getFullYear(), last.getMonth() + i, 1));
        }
        return [...prev, ...append];
      });
    }
  }, []);
  const monthListRef = useRef(null);
  const isProgrammaticScroll = useRef(false);

  const ensureMonthInRange = (dateObj) => {
    const target = new Date(dateObj.getFullYear(), dateObj.getMonth(), 1);
    setMonthRange(prev => {
      const first = prev[0];
      const last = prev[prev.length - 1];
      if (target >= first && target <= last) return prev;
      const newStart = target < first ? target : first;
      const newEnd = target > last ? target : last;
      const range = [];
      let cursor = new Date(newStart);
      while (cursor <= newEnd) {
        range.push(new Date(cursor));
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      return range;
    });
  };

  const scrollToMonth = (dateObj, behavior = 'smooth') => {
    const key = `${dateObj.getFullYear()}-${dateObj.getMonth()}`;
    const container = monthListRef.current;
    const el = container?.querySelector(`[data-month-key="${key}"]`);
    if (el && container) {
      isProgrammaticScroll.current = true;
      // Hindari scrollIntoView(): ia ikut men-scroll ancestor overflow-hidden di luar
      // monthListRef (menutupi top nav kalender), jadi hitung & scroll manual hanya di container ini.
      const targetTop = container.scrollTop + (el.getBoundingClientRect().top - container.getBoundingClientRect().top);
      container.scrollTo({ top: targetTop, behavior });
      setTimeout(() => { isProgrammaticScroll.current = false; }, behavior === 'smooth' ? 500 : 80);
    }
  };

  // Begitu masuk mode bulanan (baik saat mount maupun berpindah dari mode lain), langsung
  // scroll ke bulan yang sedang aktif. Sengaja hanya bereaksi ke perubahan MODE, bukan tiap
  // kali calendarDate berubah — karena calendarDate juga di-update oleh scroll observer di
  // bawah, dan kalau effect ini ikut dengar calendarDate akan jadi tarik-menarik dengan scroll user.
  const lastMonthlyAutoScrollRef = useRef('');
  useEffect(() => {
    if (isActive && calendarMode === 'monthly') {
      ensureMonthInRange(calendarDate);
      const key = `${calendarDate.getFullYear()}-${calendarDate.getMonth()}`;
      if (lastMonthlyAutoScrollRef.current === key) return;
      lastMonthlyAutoScrollRef.current = key;
      // Delay supaya render ulang monthRange (kalau diperluas oleh ensureMonthInRange) sempat
      // masuk DOM dulu sebelum kita cari elemennya untuk di-scroll.
      const timer = setTimeout(() => scrollToMonth(calendarDate, 'auto'), 30);
      return () => clearTimeout(timer);
    } else if (calendarMode !== 'monthly') {
      lastMonthlyAutoScrollRef.current = '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendarMode, isActive]);

  // Deteksi bulan mana yang sedang terlihat saat discroll, lalu sinkronkan ke header tahun.
  useEffect(() => {
    if (calendarMode !== 'monthly' || !monthListRef.current) return;
    const container = monthListRef.current;
    const observer = new IntersectionObserver((entries) => {
      if (isProgrammaticScroll.current) return;
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          const [y, m] = entry.target.dataset.monthKey.split('-').map(Number);
          setCalendarDate(prev => (prev.getFullYear() === y && prev.getMonth() === m) ? prev : new Date(y, m, 1));
        }
      });
    }, { root: container, rootMargin: '0px 0px -80% 0px', threshold: 0 });

    const panels = container.querySelectorAll('[data-month-key]');
    panels.forEach(p => observer.observe(p));
    return () => observer.disconnect();
  }, [calendarMode, monthRange]);

  useEffect(() => {
    const handleResize = () => {
      const tablet = window.innerWidth >= 640;
      setIsTablet(tablet);
      if (tablet && calendarMode === 'weekly') {
        setCalendarMode('monthly');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [calendarMode]);

  
  const [showActionMenu, setShowActionMenu] = useState(null); 
  const [showProgramSelect, setShowProgramSelect] = useState(false);
  const [targetDateInput, setTargetDateInput] = useState('');

  const scrollContainerRef = useRef(null);
  const calendarSliderRef = useRef(null);
  const sheetRef = useRef(null);
  const sheetContentRef = useRef(null);
  const headerColRef = useRef(null);
  const fixedHeaderRef = useRef(null);
  const weeklyRulerRef = useRef(null);

  // Reset posisi scroll sheet ke atas setiap kali tanggal berubah —
  // mencegah konten "hilang ke atas" karena scroll container masih di posisi lama.
  React.useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [calendarSelectedDate]);

  // Tinggi maksimal "peek" sheet di mode bulanan = tinggi blok kalender mingguan yang
  // sebenarnya (top nav + label hari + 1 baris tanggal). Diukur dari fixedHeaderRef (selalu
  // sama tingginya di kedua mode, tidak ikut transisi) + weeklyRulerRef, sebuah "penggaris"
  // tersembunyi yang selalu ter-mount dengan struktur identik ke grid mingguan asli — supaya
  // tidak pernah menangkap ukuran di tengah animasi transisi kolom header (pernah kejadian
  // terukur 655-779px, jauh melebihi ukuran compact aslinya ~168px).
  // Berapa minggu ditampilkan di strip mingguan. Satu baris tujuh hari menyisakan ruang kosong
  // besar di layar lebar; di ponsel satu minggu tetap yang benar. Dideklarasikan DI SINI, di atas
  // efek pengukur tinggi di bawah, karena efek itu memakainya sebagai dependensi.
  const hitungMingguStrip = () => {
    if (typeof window === 'undefined') return 1;
    // SELALU SATU BARIS. Minggu tambahan memanjangkan baris ke samping (14 atau 21 kolom),
    // bukan menumpuk jadi baris baru — strip yang jadi tiga baris memakan ruang daftar sesi dan
    // berubah rasa jadi kalender bulanan mini. Jadi yang membatasi memang LEBAR: tiap hari butuh
    // ruang minimum supaya angkanya masih terbaca.
    const w = window.innerWidth;
    return w >= 900 ? 3 : w >= 560 ? 2 : 1;
  };
  const [mingguStrip, setMingguStrip] = useState(hitungMingguStrip);
  useEffect(() => {
    const onResize = () => setMingguStrip(hitungMingguStrip());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [weeklyBlockHeight, setWeeklyBlockHeight] = useState(168);
  const weeklyMeasuredRef = useRef(false);
  const [peekHeight, setPeekHeight] = useState(300);

  useEffect(() => {
    if (!isActive) return;
    const measure = () => {
      // +32 = padding kolom header di mode mingguan (pt-2 + pb-6) yang tidak ikut terukur
      // dari fixedHeaderRef/weeklyRulerRef sendiri.
      const h = (fixedHeaderRef.current?.getBoundingClientRect().height || 0) + (weeklyRulerRef.current?.getBoundingClientRect().height || 0) + 32;
      if (h > 32) {
        weeklyMeasuredRef.current = true;
        setWeeklyBlockHeight(prev => (Math.abs(prev - h) < 1 ? prev : h));
      }
    };
    if (!weeklyMeasuredRef.current) {
      const rafId = requestAnimationFrame(measure);
      window.addEventListener('resize', measure);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', measure);
      };
    } else {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
  }, [mingguStrip, isActive]);

  // Bottom nav mengambang (fixed, tidak makan ruang layout) di atas konten — jadi peek sheet
  // perlu ekstra jarak seukuran tinggi nav supaya tombol di dalam peek tidak ketutupan olehnya.
  const [bottomNavClearance, setBottomNavClearance] = useState(90);
  const bottomNavMeasuredRef = useRef(false);
  useEffect(() => {
    if (!isActive) return;
    const measure = () => {
      const nav = document.querySelector('[data-bottom-nav]');
      if (nav) {
        const navH = nav.getBoundingClientRect().height;
        if (navH > 0) {
          bottomNavMeasuredRef.current = true;
          setBottomNavClearance(prev => (Math.abs(prev - (navH + 16)) < 1 ? prev : navH + 16));
        }
      }
    };
    if (!bottomNavMeasuredRef.current) {
      const rafId = requestAnimationFrame(measure);
      window.addEventListener('resize', measure);
      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', measure);
      };
    } else {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
  }, [isActive]);

  // --- DRAG STATE untuk bottom sheet (persis seperti AuthPage) ---
  const sheetDragStartRef = useRef({ y: 0, translate: 0 });
  // Lacak kecepatan drag (px/ms) supaya flick cepat langsung snap ke arah yang dituju,
  // seperti membuka atau menutup panel komentar — bukan cuma berdasar jarak drag akhir.
  const sheetVelocityRef = useRef({ lastY: 0, lastT: 0, v: 0 });
  const [sheetDragY, setSheetDragY] = useState(null); // null = tidak drag, number = sedang drag

  // Dipakai effect di bawah supaya bisa baca mode TERKINI tanpa mendaftarkannya sebagai
  // dependency — kalau calendarMode ikut jadi dependency, toggle manual / drag balik ke
  // bulanan langsung ke-trigger ulang efek ini dan "ditarik paksa" balik ke mingguan lagi.
  const calendarModeRef = useRef(calendarMode);
  calendarModeRef.current = calendarMode;

  // Ukur tinggi peek di mode bulanan agar kartu pertama (beserta tombol "Selesai" & durasi)
  // tampil utuh di atas BottomNav tanpa terpotong.
  const lastPeekSigRef = useRef('');
  useEffect(() => {
    if (!isActive || calendarMode !== 'monthly') return;
    const workouts = sharedGetDayWorkouts(history, programs, activePlanIds, calendarSelectedDate);
    const sig = `${calendarSelectedDate}|${bottomNavClearance}|${workouts?.[0]?.id || 'none'}|${workouts?.length || 0}`;
    if (lastPeekSigRef.current === sig) return;
    lastPeekSigRef.current = sig;

    const measurePeek = () => {
      const defaultClearance = bottomNavClearance || 90;
      const hasWorkouts = Array.isArray(workouts) && workouts.length > 0;

      if (!sheetRef.current) {
        const next = (hasWorkouts ? 210 : 110) + defaultClearance;
        setPeekHeight(prev => (Math.abs(prev - next) < 1 ? prev : next));
        return;
      }

      const sheetRect = sheetRef.current.getBoundingClientRect();
      const firstCard = sheetContentRef.current?.querySelector('[id^="workout-card-"]');

      if (firstCard) {
        const cardRect = firstCard.getBoundingClientRect();
        // cardRect.bottom - sheetRect.top adalah jarak dari puncak sheet ke tepi bawah kartu pertama
        const contentNeeded = Math.round(cardRect.bottom - sheetRect.top + 14);
        const next = Math.max(200, contentNeeded + defaultClearance);
        setPeekHeight(prev => (Math.abs(prev - next) < 1 ? prev : next));
      } else {
        const emptyEl = sheetContentRef.current?.querySelector('.caption') || sheetContentRef.current?.firstElementChild;
        if (emptyEl) {
          const emptyRect = emptyEl.getBoundingClientRect();
          const contentNeeded = Math.round(emptyRect.bottom - sheetRect.top + 16);
          const next = Math.max(110, contentNeeded + defaultClearance);
          setPeekHeight(prev => (Math.abs(prev - next) < 1 ? prev : next));
        } else {
          const next = (hasWorkouts ? 210 : 110) + defaultClearance;
          setPeekHeight(prev => (Math.abs(prev - next) < 1 ? prev : next));
        }
      }
    };

    const rafId = requestAnimationFrame(measurePeek);
    window.addEventListener('resize', measurePeek);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measurePeek);
    };
  }, [isActive, calendarMode, calendarSelectedDate, bottomNavClearance, history, programs, activePlanIds]);

  // Note: auto-switch ke weekly dihapus — mode hanya berubah lewat gesture user (toggle / drag handle).

  const handleSheetPointerDown = (e) => {
    const defaultSheetH = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.7) : 500;
    const sheetH = (sheetRef.current && sheetRef.current.offsetHeight > 0) ? sheetRef.current.offsetHeight : defaultSheetH;
    const startTranslate = calendarMode === 'monthly' ? Math.max(0, sheetH - peekHeight) : 0;
    sheetDragStartRef.current = { y: e.clientY, translate: startTranslate };
    sheetVelocityRef.current = { lastY: e.clientY, lastT: performance.now(), v: 0 };
    setSheetDragY(startTranslate);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSheetPointerMove = (e) => {
    if (sheetDragY === null) return;
    const { y, translate } = sheetDragStartRef.current;
    const defaultSheetH = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.7) : 500;
    const maxH = (sheetRef.current && sheetRef.current.offsetHeight > 0) ? sheetRef.current.offsetHeight : defaultSheetH;
    const delta = e.clientY - y;
    setSheetDragY(Math.min(maxH, Math.max(0, translate + delta)));

    const now = performance.now();
    const { lastY, lastT } = sheetVelocityRef.current;
    const dt = now - lastT;
    if (dt > 0) {
      // EMA ringan supaya tidak terlalu sensitif ke noise sentuhan satu frame terakhir.
      const instantV = (e.clientY - lastY) / dt;
      sheetVelocityRef.current = { lastY: e.clientY, lastT: now, v: sheetVelocityRef.current.v * 0.5 + instantV * 0.5 };
    }
  };

  const handleSheetPointerUp = () => {
    if (sheetDragY === null) return;
    const defaultSheetH = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.7) : 500;
    const maxH = (sheetRef.current && sheetRef.current.offsetHeight > 0) ? sheetRef.current.offsetHeight : defaultSheetH;
    const { translate: startTranslate } = sheetDragStartRef.current;
    const moved = Math.abs(sheetDragY - startTranslate);
    const velocity = sheetVelocityRef.current.v; // px/ms, positif = ke bawah
    const FLICK_VELOCITY = 0.5;
    let nextMode;
    if (moved < 8) {
      // Tap: toggle
      nextMode = calendarMode === 'monthly' ? 'weekly' : 'monthly';
    } else if (Math.abs(velocity) > FLICK_VELOCITY) {
      // Flick cepat: langsung ikuti arah gestur, tidak peduli seberapa jauh sudah tertarik.
      nextMode = velocity < 0 ? 'weekly' : 'monthly';
    } else {
      nextMode = sheetDragY < maxH / 2 ? 'weekly' : 'monthly';
    }
    if (nextMode !== calendarMode) {
      setCalendarMode(nextMode);
      setShowBottomSheet(nextMode === 'weekly');
    }
    setSheetDragY(null);
  };

  const [repeatDays, setRepeatDays] = useState(1);
  const [repeatCount, setRepeatCount] = useState(4);
  const [clipboardAction, setClipboardAction] = useState(null); // 'copy' | 'move'
  const [clipboardSourceDate, setClipboardSourceDate] = useState(null);
  const [longPressDate, setLongPressDate] = useState(null);
  
  const isLongPressActive = useRef(false);
  const longPressTimer = useRef(null);
  const longPressStartPos = useRef(null);

  const startLongPress = (e, dateStr) => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    isLongPressActive.current = false;
    
    longPressStartPos.current = { x: e.clientX, y: e.clientY };
    
    longPressTimer.current = setTimeout(() => {
      isLongPressActive.current = true;
      setLongPressDate(dateStr);
    }, 500);
  };

  const handleLongPressMove = (e) => {
    if (longPressStartPos.current) {
      if (e.clientX !== undefined && e.clientY !== undefined) {
          const dx = Math.abs(e.clientX - longPressStartPos.current.x);
          const dy = Math.abs(e.clientY - longPressStartPos.current.y);
          if (dx > 10 || dy > 10) cancelLongPress();
          return;
      }
    }
    cancelLongPress();
  };

  const cancelLongPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
  };

  const [expandedWorkoutId, setExpandedWorkoutId] = useState(null);
  const [notificationModalTarget, setNotificationModalTarget] = useState(null);
  const [slideDirection, setSlideDirection] = useState('right');
  
  const [detailSlideAnim, setDetailSlideAnim] = useState(null);
  const changeSelectedDateWithAnim = (newDateStr) => {
    if (newDateStr === calendarSelectedDate) return;
    const isNext = newDateStr > calendarSelectedDate;
    setDetailSlideAnim(isNext ? 'left' : 'right');
    setCalendarSelectedDate(newDateStr);
    setTimeout(() => setDetailSlideAnim(null), 300);
  };

  // Swipe states for Header
  const touchStart = useRef(null);
  const touchEnd = useRef(null);
  const touchStartY = useRef(null);
  const touchEndY = useRef(null);

  const onTouchStartEvent = (e) => {
    touchEnd.current = null;
    touchEndY.current = null;
    touchStart.current = e.targetTouches[0].clientX;
    touchStartY.current = e.targetTouches[0].clientY;
  };
  const onTouchMoveEvent = (e) => {
    touchEnd.current = e.targetTouches[0].clientX;
    touchEndY.current = e.targetTouches[0].clientY;
  };
  const onTouchEndEvent = () => {
    if (touchStart.current === null || touchEnd.current === null || touchStartY.current === null || touchEndY.current === null) return;
    const distanceX = touchStart.current - touchEnd.current;
    const distanceY = touchStartY.current - touchEndY.current;
    const isLeftSwipe = distanceX > 85 && Math.abs(distanceX) > Math.abs(distanceY) * 1.4;
    const isRightSwipe = distanceX < -85 && Math.abs(distanceX) > Math.abs(distanceY) * 1.4;
    const isUpSwipe = distanceY > 85 && Math.abs(distanceY) > Math.abs(distanceX) * 1.4;
    const isDownSwipe = distanceY < -85 && Math.abs(distanceY) > Math.abs(distanceX) * 1.4;

    if (isUpSwipe && calendarMode === 'monthly') { setCalendarDate(new Date(calendarSelectedDate)); setCalendarMode('weekly'); }
    else if (isDownSwipe && calendarMode === 'weekly') { setCalendarMode('monthly'); }
    else if (isLeftSwipe) { 
        setSlideDirection('right');
        if (calendarMode === 'weekly') setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth(), calendarDate.getDate() + 7));
        else setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1)); 
    }
    else if (isRightSwipe) { 
        setSlideDirection('left');
        if (calendarMode === 'weekly') setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth(), calendarDate.getDate() - 7));
        else setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1)); 
    }
  };

  // Swipe states for Content Area
  const detTouchStart = useRef(null);
  const detTouchEnd = useRef(null);
  const detTouchStartY = useRef(null);
  const detTouchEndY = useRef(null);

  const onDetTouchStart = (e) => { 
     detTouchEnd.current = null; 
     detTouchEndY.current = null;
     detTouchStart.current = e.targetTouches[0].clientX; 
     detTouchStartY.current = e.targetTouches[0].clientY;
  };
  const onDetTouchMove = (e) => {
     detTouchEnd.current = e.targetTouches[0].clientX;
     detTouchEndY.current = e.targetTouches[0].clientY;
  };
  const onDetTouchEnd = (e) => {
    if (detTouchStart.current === null || detTouchEnd.current === null || detTouchStartY.current === null || detTouchEndY.current === null) return;
    const distanceX = detTouchStart.current - detTouchEnd.current;
    const distanceY = detTouchStartY.current - detTouchEndY.current;

    if (distanceY < -40 && Math.abs(distanceY) > Math.abs(distanceX)) {
       if (e.currentTarget.scrollTop <= 10) {
           setCalendarMode('monthly');
       }
       return;
    }

    const currentSelected = new Date(calendarSelectedDate);
    if (distanceX > 50 && Math.abs(distanceX) > Math.abs(distanceY)) { 
       currentSelected.setDate(currentSelected.getDate() + 1); 
       changeSelectedDateWithAnim(getLocalYMD(currentSelected)); 
       setCalendarDate(new Date(currentSelected));
    } else if (distanceX < -50 && Math.abs(distanceX) > Math.abs(distanceY)) {
       currentSelected.setDate(currentSelected.getDate() - 1); 
       changeSelectedDateWithAnim(getLocalYMD(currentSelected)); 
       setCalendarDate(new Date(currentSelected));
    }
  };

  // Auto-sync: in weekly mode, ensure calendarDate always shows the week containing calendarSelectedDate
  useEffect(() => {
    if (calendarMode === 'weekly' && calendarSelectedDate) {
      const sel = new Date(calendarSelectedDate);
      const selDay = (sel.getDay() - weekStartDay + 7) % 7;
      const selWeekStart = new Date(sel);
      selWeekStart.setDate(sel.getDate() - selDay);
      
      const cal = new Date(calendarDate);
      const calDay = (cal.getDay() - weekStartDay + 7) % 7;
      const calWeekStart = new Date(cal);
      calWeekStart.setDate(cal.getDate() - calDay);
      
      // If calendarSelectedDate is not in the currently displayed week, snap calendarDate
      if (getLocalYMD(selWeekStart) !== getLocalYMD(calWeekStart)) {
        setCalendarDate(new Date(sel));
      }
    }
  }, [calendarSelectedDate, calendarMode, weekStartDay]);

  const dayWorkoutsCache = useMemo(() => new Map(), [history, programs, activePlanIds]);
  const getDayWorkouts = useCallback((dateStr) => {
    if (!dayWorkoutsCache.has(dateStr)) {
      dayWorkoutsCache.set(dateStr, sharedGetDayWorkouts(history, programs, activePlanIds, dateStr));
    }
    return dayWorkoutsCache.get(dateStr);
  }, [dayWorkoutsCache, history, programs, activePlanIds]);

  const scheduleWorkoutNotification = async (workoutId, programName, dateStr, timeStr) => {
    if (!reminderEnabled || !timeStr || typeof Capacitor === 'undefined' || !Capacitor.isNativePlatform()) return null;
    try {
      const perm = await LocalNotifications.requestPermissions();
      if (perm.display !== 'granted') return null;

      const [year, month, day] = dateStr.split('-');
      const [hour, minute] = timeStr.split(':');
      const targetTime = new Date(year, parseInt(month)-1, day, hour, minute);
      const prepTime = new Date(targetTime.getTime() - 30 * 60 * 1000); // 30 menit sebelumnya
      
      const notifs = [];
      const notifIds = [];

      if (prepTime.getTime() >= Date.now()) {
        const id1 = Math.floor(Math.random() * 1000000);
        notifIds.push(id1);
        const copy = getLogyNotification('prep', logyPersona, { program: programName });
        notifs.push({
          title: copy.title,
          body: copy.body,
          id: id1,
          schedule: { at: prepTime },
          actionTypeId: "",
          extra: null,
          // Logo Logym putih di status bar, tanpa foto coach di kanan notifikasi.
          // Lihat catatan lengkap di scheduleLogyPush (App.jsx).
          smallIcon: 'ic_stat_logym'
        });
      }

      if (targetTime.getTime() >= Date.now()) {
        const id2 = Math.floor(Math.random() * 1000000);
        notifIds.push(id2);
        const copy = getLogyNotification('start', logyPersona, { program: programName });
        notifs.push({
          title: copy.title,
          body: copy.body,
          id: id2,
          schedule: { at: targetTime },
          actionTypeId: "",
          extra: null,
          smallIcon: 'ic_stat_logym'
        });
      }

      if (notifs.length > 0) {
        await LocalNotifications.schedule({ notifications: notifs });
        return notifIds;
      }
      return null;
    } catch (err) {
      console.log("Berjalan di Web Browser PWA, alarm native diabaikan.");
      return null;
    }
  };

  const cancelWorkoutNotification = async (notifId) => {
    if (!notifId || typeof Capacitor === 'undefined' || !Capacitor.isNativePlatform()) return;
    try {
      const idsToCancel = Array.isArray(notifId) ? notifId.map(id => ({ id })) : [{ id: notifId }];
      await LocalNotifications.cancel({ notifications: idsToCancel });
    } catch (err) {}
  };

  const saveReminderFromModal = async (enabled, hours, minutes) => {
     if (!notificationModalTarget) return;
     
     const { workoutId, programName, dateStr, existingNotifId } = notificationModalTarget;
     const newTimeStr = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
     let notifId = null;
     
     if (existingNotifId) {
        cancelWorkoutNotification(existingNotifId);
     }
     
     if (enabled) {
        notifId = await scheduleWorkoutNotification(workoutId, programName, dateStr, newTimeStr);
     }
     
     setHistory(prev => {
        const h = { ...prev };
        const d = h[dateStr] || { workouts: [], bioData: {} };
        const workouts = d.workouts || [];
        
        let found = false;
        const updatedWorkouts = workouts.map(w => {
          if (w.id === workoutId) {
            found = true;
            return { ...w, reminderTime: newTimeStr, reminderEnabled: enabled, reminderNotifId: notifId };
          }
          return w;
        });

        if (!found && workoutId.startsWith('projected_')) {
          const { programId, programName } = notificationModalTarget;
          updatedWorkouts.push({
            id: workoutId,
            programId,
            programName,
            status: 'planned',
            isProjected: true,
            log: {},
            reminderTime: newTimeStr,
            reminderEnabled: enabled,
            reminderNotifId: notifId
          });
        }
        
        h[dateStr] = { ...d, workouts: updatedWorkouts };
        return h;
     });
     setNotificationModalTarget(null);
  };

  const handleAddToNativeCalendar = (workoutId, programName, dateStr, timeStr) => {
    
    // Optimistic sync marker
    setHistory(prev => {
       const h = { ...prev };
       const d = h[dateStr];
       if (d && d.workouts) {
         h[dateStr] = { ...d, workouts: d.workouts.map(w => w.id === workoutId ? { ...w, gcalSynced: true } : w) };
       }
       return h;
    });

    let startD, endD;
    const effectiveTimeStr = timeStr || defaultReminderTime || "15:00";
    
    if (effectiveTimeStr) {
      const [year, month, day] = dateStr.split('-');
      const [hour, minute] = effectiveTimeStr.split(':');
      startD = new Date(year, parseInt(month)-1, day, hour, minute);
      endD = new Date(startD.getTime() + 60 * 60 * 1000); // +1 jam
    } else {
      const [year, month, day] = dateStr.split('-');
      startD = new Date(year, parseInt(month)-1, day, 0, 0);
      endD = new Date(year, parseInt(month)-1, day, 23, 59);
    }

    let exList = "";
    const d = history[dateStr];
    if (d && d.workouts) {
       const w = d.workouts.find(wk => wk.id === workoutId);
       if (w) {
          const prog = programs.find(p => p.id === w.programId);
          if (prog && (w.overriddenExercises || prog.exercises)) {
             const exrs = w.overriddenExercises || prog.exercises;
             exList = "\n\nDaftar Latihan:\n" + exrs.map((ex, i) => `${i+1}. ${canonicalizeExercise(ex)?.name || ex.name}`).join("\n");
          } else if (w.programId === 'adhoc' && w.exercises) {
             exList = "\n\nDaftar Latihan:\n" + w.exercises.map((ex, i) => `${i+1}. ${canonicalizeExercise(ex)?.name || ex.name}`).join("\n");
          }
       }
    }

    const title = `Workout: ${programName}`;
    const details = `Sesi latihan Logym: ${programName}${exList}`;
    
    const pad = n => String(n).padStart(2, '0');
    const startGcal = `${startD.getUTCFullYear()}${pad(startD.getUTCMonth()+1)}${pad(startD.getUTCDate())}T${pad(startD.getUTCHours())}${pad(startD.getUTCMinutes())}00Z`;
    const endGcal = `${endD.getUTCFullYear()}${pad(endD.getUTCMonth()+1)}${pad(endD.getUTCDate())}T${pad(endD.getUTCHours())}${pad(endD.getUTCMinutes())}00Z`;
    
    const webUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${startGcal}/${endGcal}&details=${encodeURIComponent(details)}`;
    
    const isAndroid = /Android/i.test(navigator.userAgent);
    if (isAndroid) {
        const intentUrl = `intent://#Intent;action=android.intent.action.INSERT;mimetype=vnd.android.cursor.dir/event;S.title=${encodeURIComponent(title)};S.description=${encodeURIComponent(details)};l.beginTime=${startD.getTime()};l.endTime=${endD.getTime()};S.browser_fallback_url=${encodeURIComponent(webUrl)};scheme=content;end`;
        window.location.href = intentUrl;
    } else {
        window.open(webUrl, '_blank');
    }
  };

  const handleCopyOrMove = async (actionType) => {
    if (!targetDateInput) {
      await showAlert('Silakan pilih tanggal tujuan terlebih dahulu!', { title: 'Pilih Tanggal' });
      return;
    }
    
    const sourceWorkouts = getDayWorkouts(calendarSelectedDate);
    if (sourceWorkouts.length === 0) return;

    setHistory(prev => {
      const h = { ...prev };
      const targetD = h[targetDateInput] || { workouts: [] };
      const newWorkouts = sourceWorkouts.map(w => ({
          ...w,
          id: `action_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
          programId: String(w.id).startsWith('projected_') ? resolveProjectedProgramId(w.id) : w.programId,
          status: 'planned',
          log: {}
      }));
      h[targetDateInput] = { ...targetD, workouts: [...(targetD.workouts||[]), ...newWorkouts] };

      if (actionType === 'move') {
         const sourceD = h[calendarSelectedDate] || { workouts: [] };
         const nextDeletedProjected = deletedProjectedMap(sourceD.deletedProjected);
         sourceWorkouts.forEach(w => {
           if (String(w.id).startsWith('projected_')) {
             nextDeletedProjected[String(resolveProjectedProgramId(w.id))] = true;
           } else if (w.programId && w.programId !== 'adhoc') {
             nextDeletedProjected[String(w.programId)] = true;
           }
         });
         h[calendarSelectedDate] = { ...sourceD, workouts: [], deletedProjected: nextDeletedProjected };
      }
      return h;
    });
    setShowActionMenu(null);
  };

  const handleRepeat = async () => {
    const h = { ...history };
    const sourceWorkouts = getDayWorkouts(calendarSelectedDate);
    if (sourceWorkouts.length === 0) return;

    let copied = 0;
    const baseDate = new Date(calendarSelectedDate);
    
    for (let i = 1; i <= repeatCount; i++) {
        const targetDate = new Date(baseDate);
        targetDate.setDate(baseDate.getDate() + (repeatDays * i));
        const targetStr = getLocalYMD(targetDate);
        
        const targetD = h[targetStr] || { workouts: [] };
        const newWorkouts = sourceWorkouts.map(w => ({
            ...w,
            id: `repeat_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            status: 'planned',
            log: {}
        }));
        h[targetStr] = { ...targetD, workouts: [...(targetD.workouts||[]), ...newWorkouts] };
        copied++;
    }
    setHistory(h);
    setShowActionMenu(null);
    await showAlert(`Jadwal berhasil diulang ${copied} kali!`, { title: 'Jadwal Diulang', type: 'success' });
  };

  const executeClipboardAction = (targetDateStr) => {
    if (!clipboardSourceDate || clipboardSourceDate === targetDateStr) {
       setClipboardAction(null);
       setClipboardSourceDate(null);
       return;
    }
    const srcWorkouts = getDayWorkouts(clipboardSourceDate);
    setHistory(prev => {
      const h = { ...prev };
      const targetD = h[targetDateStr] || { workouts: [] };
      const newWorkouts = srcWorkouts.map(w => ({
         ...w,
         programId: String(w.id).startsWith('projected_') ? resolveProjectedProgramId(w.id) : w.programId,
         id: `moved_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
      }));
      h[targetDateStr] = { ...targetD, workouts: [...(targetD.workouts||[]), ...newWorkouts] };
      
      if (clipboardAction === 'move') {
         const srcD = h[clipboardSourceDate] || { workouts: [] };
         const nextDeletedProjected = deletedProjectedMap(srcD.deletedProjected);
         srcWorkouts.forEach(w => {
           if (String(w.id).startsWith('projected_')) {
             nextDeletedProjected[String(resolveProjectedProgramId(w.id))] = true;
           } else if (w.programId && w.programId !== 'adhoc') {
             nextDeletedProjected[String(w.programId)] = true;
           }
         });
         h[clipboardSourceDate] = { ...srcD, workouts: [], deletedProjected: nextDeletedProjected };
      }
      return h;
    });
    setClipboardAction(null);
    setClipboardSourceDate(null);
  };

  const addWorkoutToDate = async (p) => {
    const wId = `manual_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    setHistory(prev => {
      const h = { ...prev };
      const d = h[calendarSelectedDate] || { workouts: [] };
      const existingWorkouts = Array.isArray(d.workouts) ? d.workouts : Object.values(d.workouts || {});
      
      const samePrograms = existingWorkouts.filter(w => w.programId === p.id);
      let newName = p.name;
      if (samePrograms.length > 0) {
          newName = `${p.name} (${samePrograms.length + 1})`;
      }

      h[calendarSelectedDate] = {
        ...d,
        workouts: [
          ...existingWorkouts,
          { 
            id: wId,
            programId: p.id, 
            programName: newName, 
            status: 'planned', 
            log: {}
          }
        ]
      };
      return h;
    });
    setShowProgramSelect(false);
  };

  const removeWorkout = (workoutId, dateStr = calendarSelectedDate) => {
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Jadwal?',
      message: 'Yakin ingin menghapus jadwal ini?',
      onConfirm: () => {
        const dCheck = history[dateStr];
        if (dCheck && Array.isArray(dCheck.workouts)) {
          const workoutToRemove = dCheck.workouts.find(w => String(w.id) === String(workoutId));
          if (workoutToRemove && workoutToRemove.reminderNotifId) {
            cancelWorkoutNotification(workoutToRemove.reminderNotifId);
          }
        }
        setHistory(prev => {
          const h = { ...prev };
          const d = h[dateStr] || {};

          const newDeletedProjected = deletedProjectedMap(d.deletedProjected);
          let newActiveSession = { ...(d._activeSession || {}) };
          let newWorkouts = d.workouts && Array.isArray(d.workouts) ? [...d.workouts] : [];
          
          if (String(workoutId).startsWith('projected_')) {
              newDeletedProjected[String(resolveProjectedProgramId(workoutId))] = true;
          }
          
          if (workoutId === 'virtual_adhoc') {
              newActiveSession.extraExercises = [];
              if (typeof setExtraExercises === 'function' && (dateStr === selectedDate || dateStr === calendarSelectedDate)) {
                  setExtraExercises([]);
              }
          } else {
              const workoutToRemove = newWorkouts.find(w => String(w.id) === String(workoutId));
              if (workoutToRemove) {
                  try {
                     const progExercises = workoutToRemove.programId === 'adhoc' ? (workoutToRemove.exercises || []) : (programs.find(p => p.id === workoutToRemove.programId)?.exercises || []);
                     if (progExercises && Array.isArray(progExercises) && progExercises.length > 0) {
                       const newLogs = { ...(newActiveSession.exerciseLogs || {}) };
                       const newSkipped = { ...(newActiveSession.skippedExercises || {}) };
                       progExercises.forEach(ex => {
                          if (ex && ex.id) {
                              delete newLogs[ex.id];
                              delete newSkipped[ex.id];
                          }
                       });
                       newActiveSession.exerciseLogs = newLogs;
                       newActiveSession.skippedExercises = newSkipped;
                     }
                  } catch (err) {
                      console.error('Error during log cleanup:', err);
                  }
                  
                  if (workoutToRemove.programId && workoutToRemove.programId !== 'adhoc') {
                      newDeletedProjected[String(workoutToRemove.programId)] = true;
                  }
                  
                  newWorkouts = newWorkouts.filter(w => String(w.id) !== String(workoutId));
              }
          }

          h[dateStr] = { 
              ...d, 
              workouts: newWorkouts,
              _activeSession: newActiveSession,
              deletedProjected: newDeletedProjected
          };

          // Hari yang jadi benar-benar kosong ditandai untuk dihapus, supaya tidak menyisakan
          // entri hampa di dokumen tahunan.
          //
          // `bioData` WAJIB ikut diperiksa. Tanpa itu, menghapus latihan TERAKHIR hari itu ikut
          // membuang langkah, tidur, berat badan, dan nadi hari yang sama — data yang sama sekali
          // tidak diminta dihapus, sebagiannya hasil sinkron Health Connect yang tidak akan
          // ditarik ulang karena sinkron cuma menyentuh hari yang datanya berubah. Menghapus satu
          // sesi latihan tidak boleh berarti menghapus satu hari kesehatan.
          const sisa = h[dateStr];
          const adaBio = sisa?.bioData && Object.keys(sisa.bioData).length > 0;
          if (sisa && Array.isArray(sisa.workouts) && sisa.workouts.length === 0
              && (!sisa._activeSession || Object.keys(sisa._activeSession).length === 0)
              && !adaBio && !hasDeletedProjected(sisa)) {
              h[dateStr] = { _delete: true };
          }

          return h;
        });
      }
    });
  };

  const todayStr = getLocalYMD(new Date());
  
  const getSelectedWorkoutsForDate = (dateStr) => {
    let wks = [...getDayWorkouts(dateStr)];
    const dData = history[dateStr] || {};
    const rawExtras = dData._activeSession?.extraExercises || (dateStr === selectedDate ? extraExercises : []);
    if (rawExtras?.length > 0 && !wks.some(w => w.programId === 'adhoc' && w.status !== 'completed' && w.id !== 'virtual_adhoc')) {
      const uniqueExtras = [];
      const seenKeys = new Set();
      rawExtras.forEach(ex => {
        if (!ex) return;
        const nameKey = (ex.name || '').toLowerCase().trim();
        const baseId = String(ex.originalId || ex.id || '').split('-')[0];
        const key = nameKey || baseId;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniqueExtras.push(ex);
        }
      });
      if (uniqueExtras.length > 0) {
        wks.push({
          id: 'virtual_adhoc',
          programId: 'adhoc',
          programName: 'Ekstra',
          status: 'planned',
          log: dData._activeSession?.exerciseLogs || {},
          exercises: uniqueExtras
        });
      }
    }
    return wks;
  };
  const selectedWorkouts = getSelectedWorkoutsForDate(calendarSelectedDate);
  
  const getGridCellsForDate = (baseDate) => {
    const cells = [];
    const y = baseDate.getFullYear();
    const m = baseDate.getMonth();
    if (calendarMode === 'monthly') {
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      let firstDayOfMonth = new Date(y, m, 1).getDay();
      firstDayOfMonth = (firstDayOfMonth - weekStartDay + 7) % 7;
      for (let i = 0; i < firstDayOfMonth; i++) cells.push(null);
      for (let i = 1; i <= daysInMonth; i++) cells.push(new Date(y, m, i));
    } else {
      cells.push(...weekStripDates(baseDate, weekStartDay, mingguStrip));
    }
    return cells;
  };

  const getCalendarLabel = (baseDate) => {
    return baseDate.toLocaleString(lang?.locale || (isID ? 'id-ID' : 'en-US'), { month: 'long', year: 'numeric' });
  };

  const getAdjacentCalendarDate = (baseDate, direction) => {
    if (calendarMode === 'weekly') {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + (direction * 7));
      return d;
    } else {
      return new Date(baseDate.getFullYear(), baseDate.getMonth() + direction, 1);
    }
  };

  let gridCells = getGridCellsForDate(calendarDate);
  const year = calendarDate.getFullYear();
  const month = calendarDate.getMonth();
  const monthName = getCalendarLabel(calendarDate);

  const getExercisesForWorkout = (w) => {
    if (w.programId === 'adhoc') return w.exercises || [];
    const prog = programs.find(p => p.id === w.programId);
    return w.overriddenExercises || prog?.exercises || [];
  };

  const checkIsCompleted = (w, dateStr) => {
    if (dateStr === calendarSelectedDate) {
      const exercises = getExercisesForWorkout(w);
      if (exercises.length === 0) return false;
      
      const activeExercises = exercises.filter(ex => !skippedExercises?.[ex.id]);
      if (activeExercises.length === 0) return w.status === 'completed';
      
      const isDone = activeExercises.every(ex => {
        const logs = exerciseLogs?.[ex.id] || [];
        return logs.length > 0 && logs.every(s => s.done && !s.skipped);
      });

      if (!isDone && w.status === 'completed') return false;
      return isDone;
    }
    
    return w.status === 'completed';
  };

  const checkIsCompletedStrict = (w, dateStr) => {
    if (w.status === 'completed') return true;
    
    if (dateStr === calendarSelectedDate) {
      const exercises = getExercisesForWorkout(w);
      if (exercises.length === 0) return false;
      const dData = history[dateStr] || {};
      const sessionLogs = (dData._activeSession && dData._activeSession.exerciseLogs && Object.keys(dData._activeSession.exerciseLogs).length > 0) ? dData._activeSession.exerciseLogs : exerciseLogs;
      const sessionSkipped = (dData._activeSession && dData._activeSession.skippedExercises) ? dData._activeSession.skippedExercises : skippedExercises;

      const activeExercises = exercises.filter(ex => !sessionSkipped?.[`${ex.id}-${w.id}`] && !sessionSkipped?.[ex.id]);
      if (activeExercises.length === 0) return false;
      
      return activeExercises.every(ex => {
        const logs = sessionLogs?.[`${ex.id}-${w.id}`] || sessionLogs?.[ex.id] || [];
        return logs.length > 0 && logs.every(s => s.done && !s.skipped);
      });
    }
    return false;
  };

  const formatDurationDisplay = (dur) => {
    if (typeof dur === 'number') return dur === 0 ? 'Beberapa detik' : `${dur} Menit`;
    if (typeof dur === 'string' && dur.includes(':')) {
      const parts = dur.split(':').map(Number);
      if (parts.length === 2) {
        const [m, s] = parts;
        if (m === 0) return `${s} Detik`;
        if (s === 0) return `${m} Menit`;
        return `${m} Menit ${s} Detik`;
      }
      if (parts.length === 3) {
        const [h, m, s] = parts;
        let res = `${h} Jam`;
        if (m > 0) res += ` ${m} Menit`;
        if (s > 0) res += ` ${s} Detik`;
        return res;
      }
    }
    return dur;
  };

  const hasPlanned = selectedWorkouts.some(w => !checkIsCompletedStrict(w, calendarSelectedDate));
  const hasCompleted = selectedWorkouts.some(w => checkIsCompletedStrict(w, calendarSelectedDate));

  const checkIsCompletedStrictRef = useRef(checkIsCompletedStrict);
  checkIsCompletedStrictRef.current = checkIsCompletedStrict;
  const onSelectDayRef = useRef(null);
  onSelectDayRef.current = (dateKey) => {
    changeSelectedDateWithAnim(dateKey);
    setShowProgramSelect(false);
    setShowActionMenu(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col relative">
    {/* Foto latar dihapus — Mode Bulanan sekarang mengisi layar penuh dengan banyak baris
        tanggal per bulan; foto vivid di belakang membuat baris ke-3 dst nyaris tak terbaca
        (teks tanggal polos tanpa kotak solid, gampang tenggelam di foto). */}
    <div className={`flex flex-col sm:flex-row flex-1 min-h-0 w-full overflow-hidden ${t.textMain} sm:gap-2 relative z-10`}>
      {/* STICKY CALENDAR HEADER */}
      <div ref={headerColRef} className={`z-10 pt-2 relative w-full sm:h-full sm:overflow-y-auto hide-scrollbar sm:pr-2 flex flex-col transition-all duration-300 ease-out min-h-0 ${calendarMode === 'monthly' ? 'flex-1' : 'shrink-0 pb-6'}`}>
        {/* Lebar kolom TIDAK dipatok 55/60/65% lagi. Patokan itu menyisakan ruang untuk panel
            detail di sebelah kanan — padahal panel itu dirender `absolute inset-x-0 bottom-0`,
            sheet selebar layar yang berada di luar alur flex. Jadi 35% sisanya bukan panel apa
            pun, cuma ruang mati: strip kalender berhenti di 65% sementara kartu sesi di bawahnya
            mentok ke tepi, dan judul tahun ikut tergeser dari tengah layar. */}
        {/* --- FIXED HEADER: Mode toggle + Year label + Today btn --- */}
        <div ref={fixedHeaderRef} className="shrink-0 relative z-[50] px-2">
          {loadingHistoryYear && (
            <div className="flex items-center justify-center gap-2 py-1 px-3 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-full text-xs font-semibold animate-pulse mb-2 max-w-fit mx-auto">
              <Loader2 size={12} className="animate-spin" />
              <span>Memuat arsip {loadingHistoryYear}...</span>
            </div>
          )}
          <div className="flex justify-between items-center mb-4 px-1">
            <div className="w-[90px] flex justify-start gap-1">
              <button 
                onClick={() => {
                  if (calendarMode === 'monthly') {
                    setCalendarMode('weekly');
                    setShowBottomSheet(true);
                  } else {
                    setCalendarMode('monthly');
                    setShowBottomSheet(false);
                  }
                }}
                className={`p-2 text-slate-400 dark:text-slate-500 hover:${t.textAccent} transition-colors`}
                title="Ganti Mode Kalender"
              >
                {calendarMode === 'monthly' ? (
                  <CalendarDays size={22} strokeWidth={2.5} />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="12" x2="20" y2="12"></line><line x1="4" y1="6" x2="20" y2="6"></line><line x1="4" y1="18" x2="20" y2="18"></line></svg>
                )}
              </button>
              
              {(calendarMode === 'monthly' || calendarMode === 'weekly') && (
                <button
                  onClick={() => {
                    setShowMonthlyStats(!showMonthlyStats);
                  }}
                  className={`p-2 transition-colors ${showMonthlyStats ? t.textAccent : 'text-slate-400 dark:text-slate-500 hover:' + t.textAccent}`}
                  title="Tampilkan Statistik Aktivitas"
                >
                  <Activity size={20} strokeWidth={2.5} />
                </button>
              )}
            </div>
            <button 
              onClick={() => {
                if (calendarMode === 'monthPicker') setCalendarMode('yearPicker');
                else if (calendarMode === 'yearPicker') setCalendarMode('monthly');
                else setCalendarMode('monthPicker');
              }}
              className={`text-2xl font-black ${t.textMain} tracking-tight hover:${t.textAccent} transition-colors`}
            >
              {calendarMode === 'yearPicker' ? `${year - 5} – ${year + 6}` : (calendarMode === 'monthPicker' ? year : year)}
            </button>
            {/* Lebarnya disamakan dengan sisi kiri (w-[90px]). Selisih 15px itu yang membuat
                judul tahun tidak pernah benar-benar di tengah. */}
            <div className="w-[90px] flex justify-end items-center">
              {(calendarSelectedDate !== todayStr || calendarDate.getMonth() !== new Date().getMonth() || calendarDate.getFullYear() !== new Date().getFullYear()) && (
                <button
                  onClick={() => {
                    changeSelectedDateWithAnim(todayStr);
                    setCalendarDate(new Date());
                    if (calendarMode === 'monthly') scrollToMonth(new Date());
                  }}
                  className={`text-xs font-bold px-3 py-1.5 rounded-full ${t.bgAccent} text-white hover:opacity-80 transition-opacity shadow-sm`}
                >
                  {isID ? 'Hari Ini' : 'Today'}
                </button>
              )}
            </div>
          </div>
        </div>
        {/* Penggaris tersembunyi: struktur identik grid mingguan (label hari + 1 baris tanggal),
            selalu ter-mount supaya weeklyBlockHeight bisa diukur kapan saja tanpa terjebak
            transisi CSS kolom header. */}
        <div ref={weeklyRulerRef} aria-hidden="true" className="absolute opacity-0 pointer-events-none -z-10 left-0 right-0">
          <div className="grid grid-cols-7 gap-1 mb-1 px-2 py-1">
            {[0, 1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="text-center text-xs font-medium">D</div>
            ))}
          </div>
          {/* Tetap satu baris: strip mingguan sekarang memanjang ke samping, tingginya tidak
              pernah berubah berapa pun jumlah minggunya. */}
          <div className="grid grid-cols-7 gap-0 px-2 py-1">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="py-1"><div className="h-10 w-8 mx-auto" /></div>
            ))}
          </div>
        </div>
        {/* --- SCROLLABLE / PICKER AREA --- */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {calendarMode === 'yearPicker' ? (
          <div className="grid grid-cols-3 gap-2 px-3 py-1 animate-in fade-in zoom-in-95 duration-300 ease-out">
            {Array.from({ length: 12 }, (_, i) => year - 5 + i).map(y => (
              <button
                key={y}
                onClick={() => { setCalendarDate(new Date(y, month, 1)); setCalendarMode('monthPicker'); }}
                className={`py-3 rounded-xl text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${y === new Date().getFullYear() ? `${t.bgAccent} text-white` : `${t.btnBg} ${t.textMain} hover:${t.bgAccentSoft}`}`}
              >
                {y}
              </button>
            ))}
          </div>
        ) : calendarMode === 'monthPicker' ? (
          <div className="grid grid-cols-3 gap-2 px-1 py-1 animate-in fade-in zoom-in-95 duration-300 ease-out">
            {(isID 
              ? ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
              : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
            ).map((m, i) => (
              <button
                key={i}
                onClick={() => { setCalendarDate(new Date(year, i, 1)); setCalendarMode('monthly'); }}
                className={`py-3 rounded-xl text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${i === new Date().getMonth() && year === new Date().getFullYear() ? `${t.bgAccent} text-white` : `${t.btnBg} ${t.textMain} hover:${t.bgAccentSoft}`}`}
              >
                {m}
              </button>
            ))}
          </div>
        ) : calendarMode === 'weekly' ? (
          <div className="animate-in fade-in slide-in-from-top-2 duration-300 ease-out no-swipe" onTouchStart={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
            {/* Kolomnya 7 x jumlah minggu dalam SATU baris, lewat inline style karena nama kelas
                Tailwind yang dirakit dinamis tidak terbaca pemindainya. */}
            <div className="grid gap-1 mb-1 px-2 py-1" style={{ gridTemplateColumns: `repeat(${7 * mingguStrip}, minmax(0, 1fr))` }}>
              {Array.from({ length: mingguStrip }).flatMap((_, m) =>
                dayHeaders.map((day, i) => (
                  <div key={`${m}-${i}`} className={`text-center text-xs font-medium text-slate-500`}>{day}</div>
                ))
              )}
            </div>
            <PanoramicSlider
              ref={calendarSliderRef}
              className="no-swipe"
              onSwipeLeft={() => {
                setSlideDirection('right');
                const newDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), calendarDate.getDate() + 7);
                setCalendarDate(newDate);
                const newSelected = new Date(calendarSelectedDate);
                newSelected.setDate(newSelected.getDate() + 7);
                changeSelectedDateWithAnim(getLocalYMD(newSelected));
              }}
              onSwipeRight={() => {
                setSlideDirection('left');
                const newDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), calendarDate.getDate() - 7);
                setCalendarDate(newDate);
                const newSelected = new Date(calendarSelectedDate);
                newSelected.setDate(newSelected.getDate() - 7);
                changeSelectedDateWithAnim(getLocalYMD(newSelected));
              }}
              onUpSwipe={() => {}}
              onDownSwipe={() => {}}
              renderPanel={(panelType) => {
                let panelDate = calendarDate;
                if (panelType === 'prev') panelDate = getAdjacentCalendarDate(calendarDate, -1);
                else if (panelType === 'next') panelDate = getAdjacentCalendarDate(calendarDate, 1);
                const panelCells = getGridCellsForDate(panelDate);

                return (
                  <div className="grid gap-0 px-2 py-1 w-full" style={{ gridTemplateColumns: `repeat(${7 * mingguStrip}, minmax(0, 1fr))` }}>
                    {panelCells.map((dateObj, idx) => {
                      if (!dateObj) return <div key={`blank-${idx}`} className="p-1"></div>;
                      const dateKey = getLocalYMD(dateObj);
                      const day = dateObj.getDate();
                      const workouts = getDayWorkouts(dateKey);
                      const isToday = dateKey === todayStr;
                      const isSelected = dateKey === calendarSelectedDate;
                      
                      // Ukuran & scale disamakan persis dengan sel mode bulanan (w/h-11 = 44px,
                      // scale-[1.1]) supaya "cursor" biru terasa konsisten saat mode berpindah.
                      let cellStyle = `w-full h-11 max-w-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-all cursor-pointer border border-transparent hover:bg-black/5 dark:hover:bg-white/5 text-slate-500 dark:text-slate-300`;
                      if (isSelected) {
                        cellStyle = `w-full h-11 max-w-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-all cursor-pointer ${t.bgAccent} text-white shadow-lg ${t.shadowAccent} scale-[1.1] z-10`;
                      } else if (isToday) {
                        cellStyle = `w-full h-11 max-w-[44px] mx-auto relative flex flex-col items-center justify-center rounded-2xl transition-all cursor-pointer border-2 ${t.borderAccentSoft} ${t.textAccent} font-bold hover:bg-black/5 dark:hover:bg-white/5`;
                      }

                      return (
                        <div
                          key={dateKey}
                          onClick={() => { 
                            if (isLongPressActive.current) {
                               isLongPressActive.current = false;
                               return;
                            }
                            if (clipboardAction && clipboardSourceDate) {
                               executeClipboardAction(dateKey);
                            } else {
                               changeSelectedDateWithAnim(dateKey); setShowProgramSelect(false); setShowActionMenu(null);
                            }
                          }}
                          onPointerDown={(e) => workouts.length > 0 && startLongPress(e, dateKey)}
                          onPointerMove={handleLongPressMove}
                          onPointerUp={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          onContextMenu={(e) => e.preventDefault()}
                          className="py-1 relative select-none"
                          style={{ WebkitTouchCallout: 'none' }}
                        >
                          <div className={cellStyle}>
                            <span className="body-md font-medium mb-1.5">{day}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              }}
            />
          </div>
        ) : (
          <div
            ref={monthListRef}
            onScroll={handleMonthListScroll}
            className={`flex-1 min-h-0 overflow-y-auto hide-scrollbar pb-32 px-1 pt-2`}
            style={{ flex: '1 1 0%', minHeight: 0 }}
          >
            {monthRange.map(monthDate => {
              const mYear = monthDate.getFullYear();
              const mMonth = monthDate.getMonth();
              const monthPrefix = `${mYear}-${String(mMonth + 1).padStart(2, '0')}-`;
              const selectedDateInMonth = calendarSelectedDate && calendarSelectedDate.startsWith(monthPrefix) ? calendarSelectedDate : null;
              return (
                <div
                  key={`${mYear}-${mMonth}`}
                  data-month-key={`${mYear}-${mMonth}`}
                  className="mb-6"
                  style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 340px' }}
                >
                  <CalendarMonthPanel
                    panelDate={monthDate}
                    isID={isID}
                    bcp47={lang?.locale || 'id-ID'}
                    weekStartDay={weekStartDay}
                    dayHeaders={dayHeaders}
                    t={t}
                    todayStr={todayStr}
                    selectedDateInMonth={selectedDateInMonth}
                    showMonthlyStats={showMonthlyStats}
                    history={history}
                    getDayWorkouts={getDayWorkouts}
                    checkIsCompletedStrictRef={checkIsCompletedStrictRef}
                    sesiBerjalan={todayStr.startsWith(monthPrefix) ? sesiBerjalan : null}
                    userWeight={userProfile?.weight}
                    activityTargets={activityTargets}
                    onSelectDayRef={onSelectDayRef}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>{/* end flex-1 min-h-0 scrollable/picker area */}
      </div>{/* end calendar header column */}

      {/* SCROLLABLE INLINE WORKOUT DETAILS — posisi dikontrol translateY, absolute saat monthly agar tidak mencuri space */}
      <div
        ref={sheetRef}
        className={`no-swipe absolute inset-x-0 bottom-0 flex flex-col z-20${sheetDragY === null ? ' transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-300 ease-out' : ''}`}
        style={{
          height: calendarMode === 'weekly' ? `calc(100% - ${(weeklyBlockHeight || 168) + 20}px)` : '70vh',
          transform: sheetDragY !== null
            ? `translateY(${sheetDragY}px)`
            : (calendarMode === 'monthPicker' || calendarMode === 'yearPicker')
              ? 'translateY(100%)'
              : calendarMode === 'monthly'
                ? `translateY(calc(100% - ${peekHeight}px))`
                : 'translateY(0px)'
        }}
      >
         {/* Fixed Glassmorphism Background Container */}
         <div className={`absolute inset-0 rounded-t-[2.5rem] border-t ${t.border} ${theme === 'dark' ? 'bg-[#05070d]/90' : 'bg-[#eef3fb]/90'} backdrop-blur-xl shadow-[0_-10px_40px_rgba(0,0,0,0.15)] pointer-events-none`}></div>

         {/* DRAG HANDLE — area tarik naik/turun */}
         <div
           className="shrink-0 flex justify-center pt-4 pb-2 cursor-grab active:cursor-grabbing z-10 relative"
           style={{ touchAction: 'none' }}
           onPointerDown={handleSheetPointerDown}
           onPointerMove={handleSheetPointerMove}
           onPointerUp={handleSheetPointerUp}
           onPointerCancel={handleSheetPointerUp}
         >
           <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full" />
         </div>

         <div
             className="relative z-10 flex-1 min-h-0 flex flex-col"
         >
            {/* -mx wrapper is flex-1 so it always fills the scroll container —
                this ensures the empty area below content is still inside PanoramicSlider's
                touch zone (swipe down/left/right all work even in empty space). */}
             <div className="-mx-3 sm:-mx-6 flex-1 flex flex-col px-3 sm:px-6 min-h-0">
             <PanoramicSlider
               className="flex-1 flex flex-col min-h-0"
               fillHeight={true}
               onSwipeLeft={() => {
                   const d = new Date(calendarSelectedDate);
                   d.setDate(d.getDate() + 1);
                   setCalendarSelectedDate(getLocalYMD(d));
                   setCalendarDate(new Date(d));
               }}
               onSwipeRight={() => {
                   const d = new Date(calendarSelectedDate);
                   d.setDate(d.getDate() - 1);
                   setCalendarSelectedDate(getLocalYMD(d));
                   setCalendarDate(new Date(d));
               }}
               onDownSwipe={() => {
                   if (scrollContainerRef.current && scrollContainerRef.current.scrollTop <= 10 && !isTablet) {
                       setCalendarMode('monthly');
                       setShowBottomSheet(false);
                   }
               }}
               onUpSwipe={() => {
                   if (calendarMode !== 'weekly' && !isTablet) {
                       setCalendarMode('weekly');
                       setShowBottomSheet(true);
                   }
               }}
               renderPanel={(panelType) => {
                   const d = new Date(calendarSelectedDate);
                   if (panelType === 'prev') d.setDate(d.getDate() - 1);
                   else if (panelType === 'next') d.setDate(d.getDate() + 1);
                   const targetDateStr = getLocalYMD(d);
                   const panelWorkouts = getSelectedWorkoutsForDate(targetDateStr);

                   const isTargetPastOrToday = d <= new Date(); // roughly check if target date is in past/today for hasCompleted/hasPlanned
                   const hasTargetCompleted = panelWorkouts.some(w => checkIsCompletedStrict(w, targetDateStr));
                   const hasTargetPlanned = panelWorkouts.length > 0;

                   const isCurr = panelType === 'curr';
                   return (
                     <div 
                        key={isCurr ? calendarSelectedDate : panelType}
                        ref={isCurr ? scrollContainerRef : undefined}
                        className={`flex flex-col h-full overflow-y-auto hide-scrollbar ${isCurr && detailSlideAnim ? `anim-slide-${detailSlideAnim}` : ''}`}
                     >
                       <div ref={isCurr ? sheetContentRef : undefined} className={`px-3 sm:px-6 flex flex-col gap-3 ${isWorkoutActive ? 'pb-40' : 'pb-24'}`}>

                         {showMonthlyStats ? (() => {
                             const dayData = history[targetDateStr] || {};
                             const bio = dayData.bioData || {};
                             const dailySteps = parseInt(bio.steps) || 0;
                             const dailyWorkouts = panelWorkouts.filter(w => checkIsCompletedStrict(w, targetDateStr));
                             let dailyDuration = 0;
                             let dailyCalories = 0;
                             dailyWorkouts.forEach(w => {
                                 const dur = parseWorkoutDurationMinutes(w.duration) || 0;
                                 dailyDuration += dur;
                                 const logsToUse = (w.log && Object.keys(w.log).length > 0) ? w.log : dayData.exerciseLogs;
                                 dailyCalories += calculateSmartWorkoutCalories(userProfile?.weight, w, logsToUse) || 0;
                             });
                             const tDuration = activityTargets?.dailyActiveMinutes || ((activityTargets?.weeklyActiveMinutes || activityTargets?.weeklyDuration) ? Math.round((activityTargets.weeklyActiveMinutes || activityTargets.weeklyDuration) / 7) : 45);
                             const tCalories = activityTargets?.burnCalories || activityTargets?.activityCalories || activityTargets?.calories || 400;
                             const tSteps = activityTargets?.steps || 10000;

                             return (
                                 <div className="space-y-4">
                                   <div className={`p-4 rounded-3xl ${t.bgCard} ${t.border} border shadow-lg flex flex-col gap-4 animate-in fade-in zoom-in-95`}>
                                     <div className="flex items-center gap-5 px-2 py-1">
                                       <ActivityRings 
                                          calories={dailyCalories} calorieTarget={tCalories}
                                          duration={dailyDuration} durationTarget={tDuration}
                                          steps={dailySteps} stepTarget={tSteps}
                                          size={86} strokeWidth={9} gap={3} 
                                       />
                                       <div className="flex-1 space-y-2">
                                         <p className="caption font-bold text-rose-500 flex justify-between"><span>Kalori</span> <span>{formatNumber(dailyCalories)} / {formatNumber(tCalories)}</span></p>
                                         <p className="caption font-bold text-emerald-500 flex justify-between"><span>Durasi</span> <span>{formatNumber(dailyDuration)} / {formatNumber(tDuration)}</span></p>
                                         <p className="caption font-bold text-amber-500 flex justify-between"><span>Langkah</span> <span>{formatNumber(dailySteps)} / {formatNumber(tSteps)}</span></p>
                                       </div>
                                     </div>
                                     {(bio.weight || bio.fat || bio.bodyFat || bio.bloodPressure || bio.heartRate || bio.bloodSugar || bio.sleep || bio.temperature || bio.notes) && (
                                       <div className="mt-2 pt-4 border-t border-black/10 dark:border-white/10 grid grid-cols-2 gap-y-3 gap-x-2 text-xs opacity-80">
                                         {bio.weight && <div><b className="opacity-70">Berat:</b><br/>{isImp ? Number((Number(bio.weight) * 2.20462).toFixed(1)) : bio.weight} {isImp ? 'lbs' : 'kg'}</div>}
                                         {(bio.fat || bio.bodyFat) && <div><b className="opacity-70">Lemak:</b><br/>{bio.bodyFat || bio.fat}%</div>}
                                         {bio.bloodPressure && <div><b className="opacity-70">Tensi:</b><br/>{bio.bloodPressure} mmHg</div>}
                                         {bio.heartRate && <div><b className="opacity-70">Detak Jantung:</b><br/>{bio.heartRate} bpm</div>}
                                         {bio.minHeartRate && bio.maxHeartRate && <div><b className="opacity-70">Nadi (Min/Max):</b><br/>{bio.minHeartRate} - {bio.maxHeartRate} bpm</div>}
                                         {bio.oxygenSaturation && <div><b className="opacity-70">SpO2 (Oksigen):</b><br/>{bio.oxygenSaturation}%</div>}
                                         {bio.bloodSugar && <div><b className="opacity-70">Gula Darah:</b><br/>{bio.bloodSugar} mg/dL</div>}
                                         {bio.temperature && <div><b className="opacity-70">Suhu:</b><br/>{bio.temperature} °{isImp ? 'F' : 'C'}</div>}
                                         {bio.sleep && <div><b className="opacity-70">Tidur:</b><br/>{typeof bio.sleep === 'string' && bio.sleep.includes('h') ? bio.sleep.split(' ').map(s => s.includes('h') ? s.replace('h', ' jam') : s.replace('m', ' mnt')).join(' ') : `${bio.sleep} jam`}</div>}
                                         {bio.notes && <div className="col-span-2 mt-1"><b className="opacity-70">Catatan Klinis:</b><br/>{bio.notes}</div>}
                                       </div>
                                     )}
                                     
                                     {/* HEART RATE ANALYSIS BLOCK */}
                                     {(() => {
                                        const completedWorkouts = panelWorkouts.filter(w => checkIsCompletedStrict(w, targetDateStr));
                                        if (completedWorkouts.length === 0) return null;

                                        return completedWorkouts.map((w, wIdx) => {
                                            // Determine the average HR for this specific workout
                                            let sumHr = 0;
                                            let countHr = 0;
                                            const logsToUse = (w.log && Object.keys(w.log).length > 0) ? w.log : (dayData._activeSession?.exerciseLogs || exerciseLogs);
                                            
                                            // Attempt to extract real HR from workout logs
                                            if (logsToUse) {
                                               Object.values(logsToUse).forEach(exLogs => {
                                                  const setList = Array.isArray(exLogs) ? exLogs : Object.values(exLogs || {});
                                                  setList.forEach(s => {
                                                     if (s && s.done && Number(s.heartRate) > 0) {
                                                         sumHr += Number(s.heartRate);
                                                         countHr++;
                                                     }
                                                  });
                                               });
                                            }
                                            const realAvgHr = countHr > 0 ? Math.round(sumHr / countHr) : null;
                                            
                                            const age = calculateAge(userProfile?.dob || userProfile?.biometrics?.birthDate || userProfile?.birthDate) || 30;
                                            const maxHR = 220 - age;

                                            const realHr = w.hr?.points?.length > 0 ? w.hr : null;
                                            const hrData = realHr ? realHr.points.map(p => p.v) : null;

                                            const minsPerPoint = (realHr && hrData.length > 0)
                                                ? (parseWorkoutDurationMinutes(w.duration) || hrData.length) / hrData.length
                                                : 1;
                                            let zoneMins = [0,0,0,0,0];
                                            if (hrData) {
                                                hrData.forEach(val => {
                                                    const p = val / maxHR;
                                                    if (p < 0.6) zoneMins[0] += minsPerPoint;
                                                    else if (p < 0.7) zoneMins[1] += minsPerPoint;
                                                    else if (p < 0.8) zoneMins[2] += minsPerPoint;
                                                    else if (p < 0.9) zoneMins[3] += minsPerPoint;
                                                    else zoneMins[4] += minsPerPoint;
                                                });
                                            }
                                            zoneMins = zoneMins.map(m => Math.round(m));

                                            const maxDataHr = realHr ? realHr.max : (hrData ? Math.max(...hrData) : 0);
                                            const avgHr = realHr ? realHr.avg : (realAvgHr || (hrData && hrData.length > 0 ? Math.round(hrData.reduce((a,b)=>a+b,0)/hrData.length) : 0));

                                            const chartData = hrData ? hrData.map((val, i) => ({ index: i, value: val })) : [];

                                            const zoneLabels = [
                                                { name: 'Warm Up', color: 'bg-slate-400', pct: 50, val: zoneMins[0] },
                                                { name: 'Fat Burn', color: 'bg-sky-400', pct: 60, val: zoneMins[1] },
                                                { name: 'Cardio', color: 'bg-emerald-400', pct: 70, val: zoneMins[2] },
                                                { name: 'Anaerobic', color: 'bg-amber-400', pct: 80, val: zoneMins[3] },
                                                { name: 'Peak', color: 'bg-rose-500', pct: 90, val: zoneMins[4] }
                                            ];
                                            
                                            const totalMins = zoneMins.reduce((a,b)=>a+b,0);
                                            
                                            const prog = w.programId === 'adhoc' ? null : programs.find(p => p.id === w.programId);
                                            const parentPlanName = prog?.planName || (prog?.planId ? 'Kustom' : 'Ekstra');
                                            const title = `Zona Nadi - ${parentPlanName} - ${w.programName || 'Sesi'}`.toUpperCase();

                                            if (!hrData || hrData.length === 0) return null;
                                            
                                            return (
                                                <div key={w.id} className="mt-6 pt-6 border-t border-black/10 dark:border-white/10">
                                                    <div className="flex items-center justify-between mb-4">
                                                        <h4 className={`text-xs font-bold ${t.textMain} truncate pr-2`}>{title}</h4>
                                                        {realHr && (
                                                            <span className="text-xs font-bold bg-emerald-500/20 text-emerald-500 px-1.5 py-0.5 rounded shrink-0">HEALTH CONNECT</span>
                                                        )}
                                                    </div>
                                                    
                                                    {hrData && hrData.length > 0 && (
                                                        <>
                                                          <div className="flex justify-between items-end mb-4">
                                                              <div>
                                                                  <div className={`text-xs font-bold ${t.textMuted}`}>Rata-rata</div>
                                                                  <div className="flex items-baseline gap-1"><span className={`text-2xl font-black tracking-tighter ${t.textMain}`}>{avgHr}</span><span className={`text-xs font-bold ${t.textMuted}`}>bpm</span></div>
                                                              </div>
                                                              <div className="text-right">
                                                                  <div className={`text-xs font-bold ${t.textMuted}`}>Maksimal</div>
                                                                  <div className="flex items-baseline justify-end gap-1"><span className={`text-xl font-black tracking-tighter ${t.textMain}`}>{maxDataHr}</span><span className={`text-xs font-bold ${t.textMuted}`}>bpm</span></div>
                                                              </div>
                                                          </div>
                                                            <div className="relative w-full h-24 mb-5 border-b border-black/10 dark:border-white/10">
                                                                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1}>
                                                                    <AreaChart data={chartData} margin={{ top: 5, right: 5, left: 5, bottom: 0 }}>
                                                                        <defs>
                                                                            <linearGradient id={`colorHr-${w.id}`} x1="0" y1="0" x2="0" y2="1">
                                                                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.6}/>
                                                                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0}/>
                                                                            </linearGradient>
                                                                        </defs>
                                                                        <Tooltip 
                                                                            contentStyle={{ backgroundColor: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '1rem', fontWeight: 'bold' }}
                                                                            itemStyle={{ color: '#fff' }}
                                                                            labelStyle={{ display: 'none' }}
                                                                            formatter={(value) => [`${value} bpm`, 'HR']}
                                                                            animationDuration={200}
                                                                        />
                                                                        <Area 
                                                                            type="natural" 
                                                                            dataKey="value" 
                                                                            stroke="#3b82f6" 
                                                                            strokeWidth={1.5}
                                                                            fillOpacity={1} 
                                                                            fill={`url(#colorHr-${w.id})`} 
                                                                            isAnimationActive={false}
                                                                            dot={false}
                                                                            activeDot={{ r: 4, fill: '#3b82f6', stroke: '#fff', strokeWidth: 1.5 }}
                                                                        />
                                                                    </AreaChart>
                                                                </ResponsiveContainer>
                                                            </div>
                                                            
                                                            <div className="space-y-2.5">
                                                                {zoneLabels.map((z, i) => {
                                                                    if (z.val === 0) return null;
                                                                    const wPct = (z.val / totalMins) * 100;
                                                                    return (
                                                                        <div key={i} className="flex flex-col gap-1">
                                                                            <div className="flex justify-between items-center text-xs">
                                                                                <span className={`font-bold ${t.textMain}`}>{z.name} <span className="opacity-50">(&gt;{Math.round(maxHR * (z.pct/100))} bpm)</span></span>
                                                                                <span className="font-bold opacity-80">{Math.round(wPct)}%</span>
                                                                            </div>
                                                                            <div className="relative w-full h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                                                                                <div className={`absolute top-0 bottom-0 left-0 rounded-full ${z.color} transition-all duration-1000`} style={{ width: `${wPct}%` }}></div>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            );
                                        });
                                     })()}

                                   </div>
                                 </div>
                             );
                         })() : (
                           <div className="space-y-4 animate-in fade-in">
                           {panelWorkouts.length === 0 ? (
                              <div className="p-4 text-center flex flex-col items-center">
                                {(!activePlanIds || activePlanIds.length === 0) ? (
                                    <>
                                        <p className="caption opacity-50 mb-4">Tidak ada program aktif. Silakan pilih program di tab Program.</p>
                                        <button 
                                            onClick={() => { setActiveTab('program'); }} 
                                            className={`w-full py-3 rounded-full body-lg font-bold ${t.bgAccentSoft} ${t.textAccent} border ${t.borderAccentSoft} hover:opacity-80 transition-opacity`}
                                        >
                                            Buka Tab Program
                                        </button>
                                    </>
                                ) : (
                                    <p className="caption opacity-50">Tidak ada jadwal</p>
                                )}
                              </div>
                           ) : (
                              (() => {
                                const formatDurationHuman = (durStr) => {
                                  if (!durStr || durStr === "00:00" || durStr === "0:00") return "0 menit";
                                  let h = 0, m = 0, s = 0;
                                  const parts = String(durStr).split(':').map(Number);
                                  if (parts.length === 3) {
                                    h = parts[0] || 0; m = parts[1] || 0; s = parts[2] || 0;
                                  } else if (parts.length === 2) {
                                    m = parts[0] || 0; s = parts[1] || 0;
                                  } else {
                                    return durStr + " menit";
                                  }
                              
                                  if (h === 0 && m === 0 && s === 0) return "0 menit";
                                  
                                  let res = [];
                                  let totalHours = h;
                                  const weeks = Math.floor(totalHours / (24 * 7));
                                  totalHours %= (24 * 7);
                                  const days = Math.floor(totalHours / 24);
                                  const hours = totalHours % 24;
                              
                                  if (weeks > 0) res.push(`${weeks} minggu`);
                                  if (days > 0) res.push(`${days} hari`);
                                  if (hours > 0) res.push(`${hours} jam`);
                                  if (m > 0) res.push(`${m} menit`);
                                  if (res.length === 0 && s > 0) res.push(`${s} detik`);
                                  
                                  return res.join(' ') || "0 menit";
                                };
                                const groupedPanel = panelWorkouts.reduce((acc, w) => {
                                  const prog = w.programId === 'adhoc' 
                                    ? null
                                    : programs.find(p => p.id === w.programId);
                                  
                                  const exs = w.overriddenExercises || w.exercises || (prog?.exercises) || [];
                                  const isCardio = exs.length > 0 && exs.every(ex => ex.target?.some(t => t.toLowerCase().includes('cardio') || t.toLowerCase().includes('kardio')));
                                  
                                  let parentPlanName = prog?.planName || (prog?.planId ? 'Latihan Kustom' : 'Ekstra');
                                  if (w.isExternal || w.programId === 'adhoc' || w.programId === 'cardio-external' || w.programId === 'strength-external' || w.programId === 'other-external') {
                                    parentPlanName = 'Ekstra';
                                  }
                                  if (!acc[parentPlanName]) acc[parentPlanName] = [];
                                  acc[parentPlanName].push(w);
                                  return acc;
                                }, {});

                                return Object.entries(groupedPanel).map(([groupName, workouts], gIdx) => (
                                   <div key={groupName} className="mb-6 last:mb-0">
                                     <div className="flex items-center mb-4 px-1 w-full">
                                       <span className={`text-xs font-bold text-slate-400 shrink-0`}>{groupName}</span>
                                     </div>
                                     <div className="relative pl-7 sm:pl-9 space-y-4 before:absolute before:left-[11px] before:top-4 before:bottom-0 before:w-px before:border-l-2 before:border-dashed before:border-slate-200 dark:before:border-slate-800">
                                       {workouts.map((w, wIdx) => {
                                       const isCompleted = checkIsCompletedStrict(w, targetDateStr);
                                       const isExpanded = expandedWorkoutId === w.id;
                                       const prog = w.programId === 'adhoc' 
                                         ? { id: 'adhoc', name: w.programName || 'Ekstra', exercises: w.exercises || [] }
                                         : programs.find(p => p.id === w.programId);
                                                                     const dData = history[targetDateStr] || {};
                                       const sessionLogs = (dData._activeSession && dData._activeSession.exerciseLogs && Object.keys(dData._activeSession.exerciseLogs).length > 0) ? dData._activeSession.exerciseLogs : exerciseLogs;
                                       const sessionSkipped = (dData._activeSession && dData._activeSession.skippedExercises) ? dData._activeSession.skippedExercises : skippedExercises;
                                       const logsToUse = (w.log && Object.keys(w.log).length > 0) ? w.log : sessionLogs;
                                       const skippedToUse = w.skipped || sessionSkipped;
                                       const effectiveTime = w.reminderTime || defaultReminderTime || "15:00";
                                       const isNotifOn = Object.prototype.hasOwnProperty.call(w, 'reminderEnabled') ? w.reminderEnabled : (w.reminderTime ? true : reminderEnabled);
                                       const estDuration = Math.round((w.overriddenExercises || prog?.exercises || []).reduce((acc, ex) => acc + (parseInt(ex.sets) || 3), 0) * (45 + (parseInt(w.restTime || prog?.restTime || 120) || 120)) / 60) || 0;
                                       
                                       // Sesi yang timernya sedang berjalan. Dipakai dua kali: badge status di bawah
                                       // dan tombol "Lanjutkan Latihan" di panel yang terbuka.
                                       const isRunningSession = isWorkoutActive && (
                                         sessionToRun === w.id || 
                                         (sessionToRun === w.programId && w.status !== 'completed') || 
                                         (sessionToRun === 'extra' && w.programId === 'adhoc' && (w.status !== 'completed' || w.id === 'virtual_adhoc'))
                                       );
                                       const actualMins = parseWorkoutDurationMinutes(w.duration);
                                       const liveSecs = (isRunningSession && workoutStartTime) ? Math.max(0, Math.floor((Date.now() - workoutStartTime) / 1000)) : 0;
                                       const liveDurStr = liveSecs >= 3600
                                         ? `${Math.floor(liveSecs / 3600)}:${Math.floor((liveSecs % 3600) / 60).toString().padStart(2, '0')}:${(liveSecs % 60).toString().padStart(2, '0')}`
                                         : `${Math.floor(liveSecs / 60).toString().padStart(2, '0')}:${(liveSecs % 60).toString().padStart(2, '0')}`;
                                       const liveDurHuman = formatDurationHuman(liveDurStr);
                                       const liveCal = isRunningSession
                                         ? calculateLiveWorkoutCalories(userProfile?.weight || 70, (w.overriddenExercises || prog?.exercises || []), logsToUse, liveSecs)
                                         : 0;

                                       const calBurned = isRunningSession
                                         ? liveCal
                                         : isCompleted
                                           ? calculateSmartWorkoutCalories(userProfile?.weight, w, logsToUse)
                                           : calculateWorkoutCalories(userProfile?.weight, estDuration);

                                       const displayDuration = isRunningSession
                                         ? liveDurHuman
                                         : isCompleted
                                           ? formatDurationHuman(w.duration || '00:00')
                                           : `${estDuration} Menit`;

                                       // Kartu "Selesai" pakai warna aksen biru penuh; "Terjadwal" (belum selesai)
                                       // dibikin lebih pudar supaya kelihatan beda statusnya sekilas.
                                       const c = isCompleted ? {
                                          bg: t.bgAccentSoft,
                                          dot: t.borderAccent,
                                          text: t.textAccent,
                                          badge: t.bgAccent + ' text-white'
                                       } : {
                                          bg: 'bg-[#3b82f6]/5',
                                          dot: t.borderAccentSoft,
                                          text: t.textAccent,
                                          badge: ''
                                       };

                                       return (
                                          <div id={`workout-card-${w.id}`} key={w.id} className="relative group">
                                            {/* Timeline Node — posisi disamakan tengah dengan garis titik-titik (before:left-[11px] pada parent) */}
                                            <div className={`absolute -left-6 sm:-left-8 top-4 w-4 h-4 rounded-full border-[3.5px] z-10 ${isCompleted ? `${t.bgAccent} border-white dark:border-black` : 'bg-white dark:bg-black border-slate-300 dark:border-slate-600'}`}></div>

                                            {/* Card Content */}
                                            <div className={`p-4 rounded-3xl ${c.bg} flex flex-col relative transition-[color,background-color,border-color,opacity,transform,box-shadow] ${isExpanded ? 'ring-2 ring-white/50 shadow-md' : ' cursor-pointer'}`} onClick={() => {
                                              if(isExpanded) return;
                                              setExpandedWorkoutId(w.id);
                                              setCalendarDate(new Date(targetDateStr));
                                              setCalendarMode('weekly');
                                              setTimeout(() => {
                                                const el = document.getElementById(`workout-card-${w.id}`);
                                                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                              }, 150);
                                            }}>
                                              <div className="absolute top-4 right-4 flex items-center gap-1 z-10">
                                                <button onClick={(e) => { e.stopPropagation(); removeWorkout(w.id, targetDateStr); }} className={`p-1.5 text-red-500 opacity-70 hover:opacity-100 hover:bg-red-500/10 rounded-lg transition-colors`} title="Hapus Jadwal">
                                                  <X size={16} />
                                                </button>
                                              </div>
                                              
                                              <div className={`text-xs font-semibold opacity-70 mb-1 flex items-center gap-2 ${c.text}`}>
                                                <span>{effectiveTime}</span>
                                                {w.isExternal && (
                                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-400 font-bold text-xs">
                                                    <span>{cleanSourceAppName(w.source, w.sourceId)}</span>
                                                  </span>
                                                )}
                                                {!w.isExternal && (
                                                  <button 
                                                      onClick={(e) => { 
                                                        e.stopPropagation();
                                                        setNotificationModalTarget({ workoutId: w.id, programId: w.programId, programName: w.programName, dateStr: targetDateStr, existingNotifId: w.reminderNotifId, currentTime: effectiveTime, currentEnabled: isNotifOn });
                                                      }} 
                                                      className={`hover:opacity-100 transition-opacity ${isNotifOn ? 'opacity-100' : 'opacity-40'}`} 
                                                      title="Atur Notifikasi"
                                                    >
                                                      {isNotifOn ? <Bell size={12} /> : <BellOff size={12} />}
                                                  </button>
                                                )}
                                              </div>
                                              
                                              <span className={`font-black text-left leading-tight break-words text-md pr-8 mb-4 ${c.text}`}>
                                                {w.isExternal ? formatExternalWorkoutName(w.programName, lang?.id || 'id') : w.programName}
                                              </span>
                                              
                                              <div className="flex justify-between items-end mt-auto">
                                                <div className={`text-xs font-semibold opacity-70 flex items-center gap-1.5 ${c.text}`}>
                                                  <span>{displayDuration}</span>
                                                  <span className="opacity-50">·</span>
                                                  <span>{`~${calBurned} kcal`}</span>
                                                  {w.distanceKm ? (
                                                    <>
                                                      <span className="opacity-50">·</span>
                                                      <span>{`${w.distanceKm} km`}</span>
                                                    </>
                                                  ) : null}
                                                </div>
                                                {/* TIGA status, bukan dua. "Selesai" hanya untuk sesi yang benar-benar tersimpan
                                                    (w.status === 'completed'). Sesi yang semua setnya tercentang tapi belum
                                                    disimpan dulu ikut dicap "Selesai" — user mengira latihannya sudah aman
                                                    padahal masih menggantung di sesi berjalan, dan yang tersimpan cuma di
                                                    perangkat itu. Durasi 0 menit di kartunya adalah gejala yang sama. */}
                                                <div className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                                                  isRunningSession ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40 animate-pulse'
                                                    : w.status === 'completed' ? c.badge
                                                    : isCompleted ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                                                    : 'bg-black/10 dark:bg-white/10 ' + c.text}`}>
                                                  {isRunningSession ? 'Sedang berlangsung'
                                                    : w.status === 'completed' ? 'Selesai'
                                                    : isCompleted ? 'Belum disimpan' : 'Terjadwal'}
                                                </div>
                                              </div>

                                            {isExpanded && (
                                              <div className="mt-4 pt-4 border-t border-black/10 dark:border-white/10 animate-in slide-in-from-top-2 fade-in duration-300 ease-out">
                                                <div className="space-y-1.5 mb-4">
                                                  {(w.overriddenExercises || prog?.exercises)?.map((rawEx, idx) => {
                                                     const ex = canonicalizeExercise(rawEx);
                                                     const exLogKey = `${ex.id}-${w.id}`;
                                                     const exLogs = logsToUse?.[exLogKey] || logsToUse?.[ex.id];
                                                     const doneSets = exLogs ? exLogs.filter(s => s.done && !s.skipped) : [];
                                                     const isSkipped = skippedToUse?.[exLogKey] || skippedToUse?.[ex.id];
                                                     const isNotDoneWhenCompleted = isCompleted && doneSets.length === 0;
                                                     const shouldShowNotDone = (isSkipped || isNotDoneWhenCompleted) && doneSets.length === 0;
                      
                                                     if (shouldShowNotDone) {
                                                        return (
                                                          <div key={ex.id} className={`p-2 px-3 rounded-lg bg-black/5 dark:bg-white/5 opacity-50 flex justify-between items-center gap-2`}>
                                                            <div className="body-md line-clamp-2 break-words flex-1 min-w-0 line-through opacity-70 leading-snug">{ex.name}</div>
                                                            <div className="text-xs font-bold text-rose-500 shrink-0">{isSkipped ? 'Di-skip' : 'Tidak Dikerjakan'}</div>
                                                          </div>
                                                        );
                                                     }
                      
                                                     let textStr = "";
                                                     let zoneNode = null;
                                                     // Beban aktual dipisah dari baris utama, bukan diselipkan sebagai "(Aktual: x kg)".
                                                     // Digabung, barisnya jadi panjang dan angka yang diketik user tenggelam di antara
                                                     // angka turunan — padahal yang dicari mata saat menyisir riwayat adalah yang diketik.
                                                     let aktualStr = null;
                                                     
                                                     const exType = resolveExerciseKind(ex);

                                                     if (doneSets.length > 0) {
                                                        const langId = lang?.id || 'ID';
                                                        if (exType === 'cardio') {
                                                            const totalDist = doneSets.reduce((acc, s) => acc + Number(s.distance || 0), 0);
                                                            const totalDur = doneSets.reduce((acc, s) => acc + Number(s.duration || 0), 0);
                                                            
                                                            // Filter out sets that don't have HR for the average calculation
                                                            const setsWithHr = doneSets.filter(s => Number(s.heartRate) > 0);
                                                            const avgHr = setsWithHr.length > 0 
                                                                ? Math.round(setsWithHr.reduce((acc, s) => acc + Number(s.heartRate), 0) / setsWithHr.length) 
                                                                : 0;
                                                            
                                                            const age = calculateAge(userProfile?.dob || userProfile?.biometrics?.birthDate || userProfile?.birthDate);
                                                            const zone = getHRZone(avgHr, age);
                                                            
                                                            textStr = `${totalDist > 0 ? formatNumber(totalDist, langId) + ' km | ' : ''}${totalDur} mnt`;
                                                            if (zone) {
                                                              if (zone.error === 'MISSING_AGE') {
                                                                zoneNode = <span className="text-xs text-amber-500 font-bold ml-2 px-1.5 py-0.5 bg-amber-500/10 rounded" title="Set Umur di Profil">Set Umur Profil</span>;
                                                              } else {
                                                                zoneNode = <span className={`text-xs font-bold ml-2 px-1.5 py-0.5 rounded ${zone.color} bg-black/5 dark:bg-white/5`}>{zone.label}</span>;
                                                              }
                                                            }
                                                        } else {
                                                            const maxW = Math.max(...doneSets.map(s => Number(s.input_w !== undefined ? s.input_w : s.w) || 0)) || ex.defaultWeight || 0;
                                                            const eqConf = getEquipmentConfig(gymProfiles, activeGymId, ex, userProfile);
                                                            const maxActW = Math.max(...doneSets.map(s => getSetActualWeight(s, eqConf))) || calculateActualWeight(maxW, eqConf);
                                                            const maxR = Math.max(...doneSets.map(s => Number(s.r) || 0)) || ex.reps || 0;
                                                            const maxD = Math.max(...doneSets.map(s => Number(s.d) || 0)) || ex.duration || 0;
                                                            
                                                            if (exType === 'time') textStr = `${doneSets.length} × ${formatNumber(maxD, langId)}s`;
                                                            else if (exType === 'reps') textStr = `${doneSets.length} × ${formatNumber(maxR, langId)}`;
                                                            else {
                                                              const wStr = isImp ? formatNumber(Math.round(maxW * 2.20462 * 10)/10, langId) + ' lbs' : formatNumber(maxW, langId) + ' kg';
                                                              const actWStr = isImp ? formatNumber(Math.round(maxActW * 2.20462 * 10)/10, langId) + ' lbs' : formatNumber(maxActW, langId) + ' kg';
                                                              textStr = `${doneSets.length} × ${formatNumber(maxR, langId)} × ${wStr}`;
                                                              if (maxActW !== maxW && maxActW > 0) aktualStr = `Total ${actWStr}`;
                                                            }
                                                        }
                                                     } else textStr = "Belum dimulai";
                      
                                                     return (
                                                       <div key={ex.id} className={`p-2 px-3 rounded-lg bg-black/5 dark:bg-white/5 flex justify-between items-center gap-2`}>
                                                         <div className={`body-md font-semibold line-clamp-2 break-words flex-1 min-w-0 leading-snug ${c.text}`}>{ex.name}</div>
                                                         <div className={`flex flex-col items-end shrink-0 ${c.text}`}>
                                                           <div className={`text-xs whitespace-nowrap flex items-center ${textStr === 'Belum dimulai' ? 'font-medium opacity-60' : 'font-bold tabular-nums opacity-90'}`}>
                                                             {textStr}
                                                             {zoneNode}
                                                           </div>
                                                           {aktualStr && (
                                                             <div className="whitespace-nowrap text-xs opacity-50 tabular-nums leading-tight mt-0.5">
                                                               {aktualStr}
                                                             </div>
                                                           )}
                                                         </div>
                                                       </div>
                                                     );
                                                  })}
                                                </div>

                                                <div className="flex gap-2">
                                                   <button onClick={(e) => { e.stopPropagation(); setExpandedWorkoutId(null); }} className={`flex-1 py-3 rounded-xl border border-dashed border-black/20 dark:border-white/20 body-lg font-bold ${c.text}`}>Tutup</button>
                                                   {(!isCompleted || getExercisesForWorkout(w).length > 0) && (() => {
                                                      const hasExercises = getExercisesForWorkout(w).length > 0;
                                                      const isActiveSession = isRunningSession;
                                                      const isPrimary = isActiveSession || (!isCompleted && hasExercises);
                                                      const btnText = isActiveSession ? 'Lanjutkan Latihan' : (isCompleted ? 'Edit Riwayat' : (hasExercises ? 'Mulai Latihan' : 'Edit Latihan'));
                                                      return (
                                                        <button onClick={(e) => { 
                                                          e.stopPropagation(); 
                                                          if (isActiveSession) {
                                                            navigateToWorkoutDate(targetDateStr, sessionToRun);
                                                          } else if (!isCompleted) {
                                                            navigateToWorkoutDate(targetDateStr, w.programId || w.id); 
                                                          } else { 
                                                            handleEditPastWorkout(targetDateStr, w); 
                                                          } 
                                                        }} className={`flex-[2] py-3 rounded-xl font-black body-lg flex items-center justify-center gap-2 transition-[color,background-color,border-color,opacity,transform,box-shadow] ${isPrimary ? `${t.bgAccent} text-white shadow-lg ${t.shadowAccent}` : `bg-black/10 dark:bg-white/10 ${c.text}`}`}>
                                                          {!isPrimary && <Edit2 size={16} />} {btnText}
                                                        </button>
                                                      );
                                                    })()}
                                                </div>
                                              </div>
                                            )}
                                            </div>
                                          </div>
                                       );
                                       })}
                                     </div>
                                   </div>
                                 ));
                              })()
                           )}
                         </div>
                         )}

                         {activePlanIds.length > 0 && (
                             <button 
                                onClick={() => setShowProgramSelect(true)}
                                className={`w-full py-4 rounded-full border-2 border-dashed ${t.borderAccentSoft} ${t.textAccent} font-bold body-lg flex items-center justify-center gap-2 hover:bg-black/5 dark:hover:bg-white/5 transition-colors`}
                             >
                                <Plus size={18} /> Tambah Sesi
                             </button>
                         )}
                       </div>
                     </div>
                   );
               }}
            />
            </div>
         </div>
      </div>{/* end bottom sheet */}
    </div>

      {/* JADWALKAN SESI DIALOG */}
      {showProgramSelect && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center px-6 bg-black/70 backdrop-blur-sm animate-in fade-in overscroll-contain touch-pan-y no-swipe" onClick={() => setShowProgramSelect(false)}>
          <div 
            className={`relative w-full max-w-xs rounded-3xl p-5 shadow-2xl border ${t.border} animate-in zoom-in-95 duration-200 ${theme === 'dark' ? 'bg-slate-900/90' : 'bg-white/90'} backdrop-blur-xl`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3 mt-1">
              <h3 className={`font-black text-lg ${t.textMain}`}>Tambah Sesi Ekstra</h3>
              <button onClick={() => setShowProgramSelect(false)} className={`p-1.5 rounded-full ${t.btnBg} hover:opacity-80 transition-[color,background-color,border-color,opacity,transform,box-shadow]`} data-close-modal="true">
                <X size={18} className={t.textMain} />
              </button>
            </div>

            <div className={`h-px mb-3 ${theme === 'dark' ? 'bg-white/10' : 'bg-black/10'}`} />

            <div className="space-y-3 max-h-64 overflow-y-auto pr-1 overscroll-contain touch-pan-y hide-scrollbar">
              {(() => {
                const filtered = programs.filter(p => activePlanIds.includes(p.planId || 'custom'));
                const grouped = Object.groupBy(filtered, p => p.planName || 'Kustom');
                return Object.entries(grouped).map(([gName, progs]) => (
                  <div key={gName}>
                    <p className={`text-xs font-bold ${t.textMuted} mb-1.5 px-1`}>{gName}</p>
                    <div className="space-y-1.5">
                      {progs.map(p => (
                        <button 
                          key={p.id} 
                          onClick={() => addWorkoutToDate(p)}
                          className={`w-full p-3 rounded-2xl text-left text-sm font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] flex justify-between items-center ${t.textMain} ${theme === 'dark' ? 'bg-white/5 border-white/10 hover:bg-white/10' : 'bg-black/5 border-black/10 hover:bg-black/10'} border shadow-sm`}
                        >
                          {p.name}
                          <Plus size={16} className="opacity-40" />
                        </button>
                      ))}
                    </div>
                  </div>
                ));
              })()}
            </div>

            <div className="pb-1"></div>
          </div>
        </div>
      )}

      {/* NOTIFICATION MODAL */}
      {notificationModalTarget && (
        <NotificationModal 
          t={t}
          target={notificationModalTarget}
          defaultReminderTime={defaultReminderTime}
          soundEnabled={soundEnabled}
          reminderEnabled={reminderEnabled}
          lang={lang}
          onSave={saveReminderFromModal}
          onNativeSync={() => { handleAddToNativeCalendar(notificationModalTarget.workoutId, notificationModalTarget.programName, notificationModalTarget.dateStr, notificationModalTarget.currentTime); setNotificationModalTarget(null); }}
          onClose={() => setNotificationModalTarget(null)}
        />
      )}

      {/* Long Press Action Modal */}
      {longPressDate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in overscroll-contain touch-pan-y no-swipe" onClick={() => setLongPressDate(null)}>
          <div className={`${t.bgCard} w-full max-w-sm rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 duration-200 border ${t.border}`} onClick={e => e.stopPropagation()}>
            <h3 className={`text-lg font-black mb-4 text-center ${t.textMain}`}>Opsi Jadwal</h3>
            <div className="flex flex-col gap-2.5">
              <button onClick={() => { setClipboardSourceDate(longPressDate); setClipboardAction('copy'); setLongPressDate(null); }} className={`w-full py-3 rounded-2xl font-black text-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] ${t.bgAccent} text-white shadow-lg ${t.shadowAccent}`}>
                Salin Jadwal
              </button>
              <button onClick={() => { setClipboardSourceDate(longPressDate); setClipboardAction('move'); setLongPressDate(null); }} className={`w-full py-3 rounded-2xl font-bold text-sm transition-[color,background-color,border-color,opacity,transform,box-shadow] border-2 ${t.borderAccentSoft} ${t.textAccent}`}>
                Pindah Jadwal
              </button>
            </div>
            <button onClick={() => setLongPressDate(null)} className={`mt-3 w-full py-2.5 rounded-2xl font-bold text-sm border ${t.border} ${t.textMuted} ${t.btnBg} transition-[color,background-color,border-color,opacity,transform,box-shadow]`} data-close-modal="true">Batal</button>
          </div>
        </div>
      )}

      {/* Clipboard Banner */}
      {clipboardAction && clipboardSourceDate && (
        <div className={`fixed bottom-[calc(6.25rem+env(safe-area-inset-bottom,20px))] left-0 right-0 px-4 z-40 flex justify-center animate-in slide-in-from-bottom-8 fade-in duration-300 pointer-events-none`}>
          <div className={`pointer-events-auto w-full max-w-md mx-auto p-4 rounded-2xl shadow-xl flex items-center justify-between gap-4 ${t.bgCard} border ${t.border}`}>
            <div className="flex-1">
              <div className="font-bold body-md">Pilih Tanggal Tujuan</div>
              <div className={`body-sm opacity-80`}>Untuk {clipboardAction === 'copy' ? 'menyalin' : 'memindahkan'} jadwal dari {clipboardSourceDate}</div>
            </div>
            <button onClick={() => { setClipboardAction(null); setClipboardSourceDate(null); }} className={`px-4 py-2 rounded-xl font-bold body-sm bg-black/10 dark:bg-white/10 active:scale-95 transition-transform`}>
              Batal
            </button>
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
};

const NotificationModal = ({ t, target, defaultReminderTime, soundEnabled, reminderEnabled, lang, onSave, onNativeSync, onClose }) => {
  const [enabled, setEnabled] = React.useState(target.currentEnabled !== undefined ? target.currentEnabled : reminderEnabled);
  
  React.useEffect(() => {
    const origBody = document.body.style.overflow;
    const origHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = origBody;
      document.documentElement.style.overflow = origHtml;
    };
  }, []);

  const parseInit = () => {
    const src = target.currentTime || defaultReminderTime || '15:00';
    const p = src.split(':');
    return { h: String(parseInt(p[0]) || 15).padStart(2, '0'), m: String(parseInt(p[1]) || 0).padStart(2, '0') };
  };
  const init = parseInit();
  const [hh, setHh] = React.useState(init.h);
  const [mm, setMm] = React.useState(init.m);

  const isDark = t.bgCard?.includes('0d1526') || t.bgCard?.includes('05070d');

  const handleSave = () => {
    onSave(enabled, parseInt(hh) || 0, parseInt(mm) || 0);
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center px-6 bg-black/70 backdrop-blur-sm animate-in fade-in overscroll-contain touch-pan-y no-swipe" onClick={onClose}>
      <div 
        className={`relative w-full max-w-xs rounded-3xl p-5 shadow-2xl border ${t.border} animate-in zoom-in-95 duration-200 ${isDark ? 'bg-slate-900/90' : 'bg-white/90'} backdrop-blur-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Title */}
        <div className="flex items-center gap-3 mb-1">
          <div className={`w-10 h-10 rounded-xl ${t.bgAccentSoft} flex items-center justify-center shrink-0`}>
            {enabled ? <Bell size={20} className={t.textAccent} /> : <BellOff size={20} className="opacity-40" />}
          </div>
          <div className="min-w-0">
            <h3 className="font-black text-base">Pengingat</h3>
            <p className="caption opacity-50 truncate">{target.programName}</p>
          </div>
        </div>

        {/* Divider */}
        <div className={`h-px my-3 ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />

        {/* Toggle */}
        <div className="flex flex-col py-1">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm">Notifikasi</span>
            <button 
              onClick={() => setEnabled(!enabled)}
              className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${enabled ? t.bgAccent : isDark ? 'bg-white/15' : 'bg-black/15'} ${!reminderEnabled ? 'opacity-80' : ''}`}
            >
              <div className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow-md transition-transform duration-300 ${enabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          </div>
          {!reminderEnabled && (
            <span className="text-xs text-rose-500 mt-1">Notifikasi global dimatikan, tapi jadwal ini tetap bisa menyala.</span>
          )}
        </div>
        
        {/* Time Picker */}
        <div className="py-2 mb-2">
          <p className="caption opacity-50 mb-1.5 text-xs">Jam Rencana Latihan</p>
          <input
            type="time"
            value={`${hh}:${mm}`}
            onChange={(e) => {
              const [h, m] = e.target.value.split(':');
              setHh(h || '00');
              setMm(m || '00');
            }}
            className={`w-full p-2.5 rounded-2xl font-black text-xl text-center ${isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black'} border-0 outline-none`}
            style={{ colorScheme: isDark ? 'dark' : 'light' }}
          />
        </div>

        {/* Calendar Sync */}
        <div className="mt-2 mb-2">
          <button 
            onClick={onNativeSync}
            className={`w-full py-2.5 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 border-2 ${target.gcalSynced ? 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' : t.border + ' hover:bg-black/5 dark:hover:bg-white/5'} transition-colors`}
          >
            {target.gcalSynced ? <CalendarCheck size={16} /> : <CalendarPlus size={16} className={t.textAccent} />}
            {target.gcalSynced ? "Tersinkron di Notifikasi Kalender" : "Notifikasi Kalender"}
          </button>
        </div>

        {/* Actions */}
        <div className="flex gap-2.5 mt-3">
          <button onClick={onClose} className={`flex-1 py-2.5 rounded-2xl border ${t.border} font-bold text-sm active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow]`} data-close-modal="true">
            Batal
          </button>
          <button onClick={handleSave} className={`flex-[2] py-2.5 rounded-2xl ${t.bgAccent} text-white font-black text-sm shadow-lg active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow]`}>
            Simpan
          </button>
        </div>
      </div>
    </div>
  );
};

// Inactive tab is frozen completely to prevent background CPU/battery drain.
export default React.memo(CalendarTab, (prev, next) => {
  if (!next.isActive) return true;
  if (prev.isActive !== next.isActive) return false;
  const keys = Object.keys(next);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (prev[k] !== next[k] && typeof next[k] !== 'function') return false;
  }
  return true;
});
