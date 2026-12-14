import React, { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Tooltip } from 'recharts';
import Model from './react-body-highlighter/index.js';
import { ChevronDown } from 'lucide-react';
import { normalizeMuscleKey, resolveLoggedExercise, defaultMasterExercises } from '../data/constants';

// Mapping from LyFit standard keys to react-body-highlighter muscle names
const muscleMapping = {
    'quadriceps': ['quadriceps'],
    'hamstring': ['hamstring'],
    'glutes': ['gluteal'],
    'calves': ['calves'],
    'core': ['abs', 'obliques'],
    'back_upper': ['upper-back'],
    'biceps': ['biceps'],
    'triceps': ['triceps'],
    'deltoid_front': ['front-deltoids'],
    'deltoid_rear': ['back-deltoids'],
    'deltoid_lateral': ['back-deltoids'],
    'trapezius': ['trapezius'],
    'neck': ['neck'],
    'chest_mid': ['chest'],
    'chest_upper': ['chest'],
    'chest_lower': ['chest'],
    'lats': ['upper-back'],
    'lower_back': ['lower-back'],
    'forearm': ['forearm'],
    'adductors': ['adductor', 'abductors'],
    'abductors': ['adductor', 'abductors']
};

const MuscleProgressComponent = ({ history, programs, exerciseLibrary, t, lang, theme, soundEnabled, playSoundEffect, isSubCard = false, forceViewMode = null, disableChartAnimation = false }) => {
    const [timeFilter, setTimeFilter] = useState('1m'); // '1m', '3m', 'all'
    const [viewMode, setViewMode] = useState(forceViewMode || 'image'); // 'image' or 'radar'
    const [selectedMuscle, setSelectedMuscle] = useState(null);
    const [tooltipPos, setTooltipPos] = useState({ left: 0, top: 0 });
    const [isMobile, setIsMobile] = useState(window.innerWidth < 640);
    const [isDropdownOpen, setIsDropdownOpen] = useState(false);
    const dropdownRef = useRef(null);

    const touchStartX = useRef(0);
    const touchStartY = useRef(0);
    const touchEndX = useRef(0);
    const touchEndY = useRef(0);

    const handleTouchStart = (e) => {
        touchStartX.current = e.targetTouches[0].clientX;
        touchStartY.current = e.targetTouches[0].clientY;
        touchEndX.current = 0;
        touchEndY.current = 0;
    };

    const handleTouchMove = (e) => {
        touchEndX.current = e.targetTouches[0].clientX;
        touchEndY.current = e.targetTouches[0].clientY;
    };

    const handleTouchEnd = () => {
        if (!touchStartX.current || !touchEndX.current) return;
        const diffX = touchStartX.current - touchEndX.current;
        const diffY = touchStartY.current - touchEndY.current;
        
        if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 40) {
            // Tanpa suara: geser antar-tampilan di sini tidak bisa dibedakan user dari geser
            // pindah tab (yang memang sudah senyap), jadi terdengar seperti "dup" acak tiap
            // kali pindah tab. Lihat handleGlobalTouchEnd di App.jsx.
            if (diffX > 0 && viewMode === 'image') {
                setViewMode('radar');
            } else if (diffX < 0 && viewMode === 'radar') {
                setViewMode('image');
            }
        }
        touchStartX.current = 0;
        touchEndX.current = 0;
        touchStartY.current = 0;
        touchEndY.current = 0;
    };

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setIsDropdownOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Tooltip Visual Otot: tutup begitu klik di luar area otot, atau begitu discroll —
    // sebelumnya tooltip "fixed" ini tetap menempel di posisi layar yang sama walau
    // konten sudah bergeser karena scroll, jadi kelihatan seperti "ngikutin". Behavior-nya
    // disamakan dengan tooltip grafik radar (Recharts) yang otomatis hilang begitu tidak
    // lagi disentuh/di-hover.
    useEffect(() => {
        if (!selectedMuscle) return;
        const closeTooltip = (event) => {
            // Klik di atas bagian tubuh dibiarkan — itu sudah ditangani onClick masing-masing
            // polygon sendiri (bisa langsung ganti ke otot lain atau toggle tutup).
            if (event?.target?.closest && event.target.closest('[data-muscle]')) return;
            setSelectedMuscle(null);
        };
        document.addEventListener("mousedown", closeTooltip);
        document.addEventListener("touchstart", closeTooltip);
        window.addEventListener("scroll", closeTooltip, true);
        return () => {
            document.removeEventListener("mousedown", closeTooltip);
            document.removeEventListener("touchstart", closeTooltip);
            window.removeEventListener("scroll", closeTooltip, true);
        };
    }, [selectedMuscle]);

    const radarLabels = useMemo(() => ({
        "chest": { EN: "Chest", ID: "Dada" },
        "triceps": { EN: "Triceps", ID: "Triceps" },
        "front-deltoids": { EN: "Front Delt", ID: "Bahu Dpn" },
        "back-deltoids": { EN: "Rear Delt", ID: "Bahu Blk" },
        "biceps": { EN: "Biceps", ID: "Biceps" },
        "forearm": { EN: "Forearm", ID: "Lengan Bawah" },
        "abs": { EN: "Abs", ID: "Perut" },
        "obliques": { EN: "Obliques", ID: "Samping" },
        "quadriceps": { EN: "Quads", ID: "Paha Dpn" },
        "hamstring": { EN: "Hamstrings", ID: "Paha Blk" },
        "gluteal": { EN: "Glutes", ID: "Bokong" },
        "calves": { EN: "Calves", ID: "Betis" },
        "upper-back": { EN: "Upper Back", ID: "Punggung Atas" },
        "lower-back": { EN: "Lower Back", ID: "Punggung Bawah" },
        "trapezius": { EN: "Traps", ID: "Traps" },
        "neck": { EN: "Neck", ID: "Leher" },
        "head": { EN: "Head", ID: "Kepala" },
        "adductor": { EN: "Inner/Outer Thigh", ID: "Paha Dlm/Luar" },
        "abductors": { EN: "Inner/Outer Thigh", ID: "Paha Dlm/Luar" }
    }), []);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 640);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Filter date based on timeFilter
    const filteredHistory = useMemo(() => {
        if (timeFilter === 'all') return history;
        const now = new Date();
        const cutoffDate = new Date();
        if (timeFilter === '1m') cutoffDate.setMonth(now.getMonth() - 1);
        else if (timeFilter === '3m') cutoffDate.setMonth(now.getMonth() - 3);

        const filtered = {};
        for (const [dateStr, dayData] of Object.entries(history)) {
            if (new Date(dateStr) >= cutoffDate) {
                filtered[dateStr] = dayData;
            }
        }
        return filtered;
    }, [history, timeFilter]);

    // Aggregate stats per muscle
    const muscleStats = useMemo(() => {
        const stats = {};
        
        // Build a lookup for exercise targets
        const exLookup = {};
        defaultMasterExercises.forEach(ex => { if (ex?.id) exLookup[ex.id] = ex; });
        (exerciseLibrary || []).forEach(ex => { if (ex?.id) exLookup[ex.id] = ex; });
        (programs || []).forEach(p => (p.exercises || []).forEach(ex => { if (ex?.id) exLookup[ex.id] = ex; }));

        for (const dayData of Object.values(filteredHistory)) {
            if (!dayData || !dayData.workouts) continue;
            for (const workout of dayData.workouts) {
                // Ensure exercises from this specific workout are in lookup
                (workout.overriddenExercises || workout.exercises || []).forEach(ex => {
                    if (ex && ex.id) exLookup[ex.id] = ex;
                });

                let log = workout.log || {};
                if (Object.keys(log).length === 0 && dayData?._activeSession?.exerciseLogs) {
                    log = dayData._activeSession.exerciseLogs;
                }
                const eLogs = log.exerciseLogs ? log.exerciseLogs : log;

                if (Object.keys(eLogs).length === 0) continue;
                
                for (const [exIdStr, sets] of Object.entries(eLogs)) {
                    const ex = resolveLoggedExercise(exIdStr, exLookup);
                    if (ex && sets) {
                        const exType = ex.type || 'weight';
                        let exTargets = Array.isArray(ex.target) ? [...ex.target] : (ex.target ? [ex.target] : ['Lainnya']);
                        if (exTargets.length === 1 && exTargets[0] === 'Lainnya') {
                           const libEx = exerciseLibrary?.find(e => e.id === ex.id || e.id === ex.originalId || e.name?.toLowerCase() === ex.name?.toLowerCase()) || defaultMasterExercises.find(e => e.id === ex.id || e.name?.toLowerCase() === ex.name?.toLowerCase());
                           if (libEx?.target) {
                              exTargets = Array.isArray(libEx.target) ? [...libEx.target] : [libEx.target];
                           }
                        }

                        // Semua variasi RDL dan Deadlift wajib mengalirkan stimulus ke Punggung Bawah (Erector Spinae)
                        const exNameLower = (ex.name || '').toLowerCase();
                        if ((exNameLower.includes('deadlift') || exNameLower.includes('rdl')) && !exTargets.some(t => normalizeMuscleKey(t) === 'lower_back')) {
                           exTargets.push('Punggung Bawah');
                        }
                        
                        let totalVolume = 0;
                        Object.values(sets).forEach(s => {
                            if (s && s.done && !s.skipped) {
                                if (exType === 'weight') totalVolume += (Number(s.w) || 0) * (Number(s.r) || 0);
                                else if (exType === 'reps' || exType === 'bodyweight') totalVolume += (Number(s.r) || 0);
                                else if (exType === 'time') totalVolume += (Number(s.d) || 0);
                            }
                        });

                        if (totalVolume > 0) {
                            exTargets.forEach(t => {
                                const normalized = normalizeMuscleKey(t);
                                if (normalized !== 'cardio' && normalized !== 'full_body') {
                                    stats[normalized] = (stats[normalized] || 0) + totalVolume;
                                }
                            });
                        }
                    }
                }
            }
        }
        return stats;
    }, [filteredHistory, programs, exerciseLibrary]);

    // maxScore dipakai sebagai acuan "100" — dihitung sekali di sini dan dipakai ulang baik
    // buat bodyData (di bawah) maupun tooltip sub-otot (deltoid lateral/rear, adductor/
    // abductor) biar semua tampilan "Skor Otot" konsisten di skala 0-100 yang sama.
    const muscleMaxScore = useMemo(() => {
        const bodyStats = {};
        Object.entries(muscleStats).forEach(([lyfitMuscle, score]) => {
            const mapped = muscleMapping[lyfitMuscle] || [];
            mapped.forEach(m => {
                bodyStats[m] = (bodyStats[m] || 0) + score;
            });
        });
        return Math.max(...Object.values(bodyStats), 1);
    }, [muscleStats]);

    // Prepare data for react-body-highlighter
    const bodyData = useMemo(() => {
        const bodyStats = {};
        Object.entries(muscleStats).forEach(([lyfitMuscle, score]) => {
            const mapped = muscleMapping[lyfitMuscle] || [];
            mapped.forEach(m => {
                bodyStats[m] = (bodyStats[m] || 0) + score;
            });
        });

        return Object.keys(bodyStats).map(muscle => {
            const rawScore = bodyStats[muscle];
            const ratio = rawScore / muscleMaxScore;
            let freq = 1;
            if (ratio >= 0.8) freq = 5;
            else if (ratio >= 0.6) freq = 4;
            else if (ratio >= 0.4) freq = 3;
            else if (ratio >= 0.2) freq = 2;

            return {
                name: muscle,
                muscles: [muscle],
                frequency: freq,
                // Dinormalisasi ke skala 0-100 relatif terhadap otot yang paling banyak
                // dilatih — sebelumnya ini volume mentah (kg x reps / reps / detik campur
                // jadi satu tanpa satuan yang jelas), sekarang selalu 0-100 dan gampang dibaca.
                score: Math.round(ratio * 100)
            };
        });
    }, [muscleStats, muscleMaxScore]);

    // Prepare data for Radar Chart
    const radarData = useMemo(() => {
        const orderedMuscles = [
            'neck', 'trapezius',
            'front-deltoids', 'back-deltoids',
            'chest', 'upper-back', 'lower-back',
            'biceps', 'triceps', 'forearm',
            'abs', 'obliques',
            'quadriceps', 'adductor', 'gluteal', 'hamstring',
            'calves'
        ];

        return bodyData.toSorted((a, b) => orderedMuscles.indexOf(a.name) - orderedMuscles.indexOf(b.name))
            .map(item => ({
                muscle: radarLabels[item.name]?.[lang?.id] || item.name,
                score: item.score,
                fullMark: 110 // skor sudah 0-100 tetap (relatif ke otot terbanyak), sisa 10 buat headroom visual
            }));
    }, [bodyData, lang]);

    // onMouseOver (dipakai sebelumnya) tidak konsisten disintesis browser dari sentuhan layar,
    // jadi di HP tooltip bisa tidak muncul atau posisinya salah. onClick jauh lebih andal untuk
    // tap karena selalu terjadi sinkron dengan sentuhan asli — pakai e.currentTarget (bukan
    // e.target) supaya rect yang diambil pasti milik polygon otot yang benar-benar disentuh.
    const handleMuscleTap = (data, e) => {
        if (selectedMuscle && selectedMuscle.muscle === data.muscle) {
            setSelectedMuscle(null);
            return;
        }
        const rect = e.currentTarget.getBoundingClientRect();
        setTooltipPos({ left: rect.left + rect.width / 2, top: rect.top });
        setSelectedMuscle(data);
    };

    return (
        <div className={!isSubCard ? "p-5" : ""}>
            {!isSubCard && (
            <div className="flex justify-between items-center mb-4 relative" style={{ zIndex: 50 }}>
                <h3 className={`${t.textMain} font-bold body-md`}>Progres Otot</h3>
                
                <div className="relative" style={{ zIndex: 60 }} ref={dropdownRef}>
                    <button 
                        onClick={() => { playSoundEffect('click', soundEnabled); setIsDropdownOpen(!isDropdownOpen); }}
                        className={`w-[135px] relative z-[60] text-xs font-black py-1.5 pl-3 pr-2 flex items-center justify-between space-x-1 ${theme === 'dark' ? 'bg-slate-900' : 'bg-white'} ${t.textMain} border ${t.border} ${isDropdownOpen ? 'rounded-t-xl border-b-transparent' : 'rounded-xl'} transition-colors`}
                    >
                        <span>{timeFilter === '1m' ? '1 Bulan Terakhir' : timeFilter === '3m' ? '3 Bulan Terakhir' : 'Keseluruhan'}</span>
                        <ChevronDown size={14} className={`transition-transform duration-200 flex-shrink-0 ${isDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isDropdownOpen && (
                        <div className={`absolute top-full left-0 w-full -mt-1 pt-1 pb-1 rounded-b-xl border ${t.border} border-t-0 ${theme === 'dark' ? 'bg-slate-900' : 'bg-white'} shadow-xl animate-in slide-in-from-top-2 origin-top overflow-hidden`} style={{ zIndex: 70 }}>
                            {[
                                { val: '1m', label: '1 Bulan Terakhir' },
                                { val: '3m', label: '3 Bulan Terakhir' },
                                { val: 'all', label: 'Keseluruhan' }
                            ].map(opt => (
                                <button
                                    key={opt.val}
                                    onClick={() => {
                                        playSoundEffect('click', soundEnabled);
                                        setTimeFilter(opt.val);
                                        setIsDropdownOpen(false);
                                    }}
                                    className={`w-full text-left px-3 py-2 text-xs font-black transition-colors ${timeFilter === opt.val ? t.textAccent + ' bg-black/5 dark:bg-white/10' : t.textMuted + ' hover:' + t.textMain + ' hover:bg-black/5 dark:hover:bg-white/5'}`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            )}

            {!isSubCard && (
            <div className={`relative flex w-full p-1.5 rounded-full ${t.btnBg} mb-6`} style={{ zIndex: 10 }}>
               <div className={`absolute top-1.5 bottom-1.5 w-[calc(50%-6px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: viewMode === 'image' ? 'translateX(0)' : 'translateX(100%)', left: '6px', zIndex: 1 }}></div>
               
               <button onClick={() => { playSoundEffect('click', soundEnabled); setViewMode('image');}} className={`flex-1 py-2.5 rounded-full body-md font-black relative transition-colors duration-300 ${viewMode === 'image' ? 'text-white' : t.textMuted}`} style={{ zIndex: 2 }}>Visual Otot</button>
               <button onClick={() => { playSoundEffect('click', soundEnabled); setViewMode('radar');}} className={`flex-1 py-2.5 rounded-full body-md font-black relative transition-colors duration-300 ${viewMode === 'radar' ? 'text-white' : t.textMuted}`} style={{ zIndex: 2 }}>Grafik Radar</button>
            </div>
            )}

            <div 
                className={`relative ${isSubCard ? 'min-h-[250px]' : 'min-h-[350px]'} flex justify-center items-center no-swipe`}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
            >
                {viewMode === 'image' ? (
                    <div className="flex flex-row gap-5 sm:gap-8 justify-center items-start w-full">
                        <div className="flex flex-col items-center w-1/2 max-w-[180px]">
                            <div className="relative w-full">
                                <img src="/coach-front.webp" alt="Coach Depan" className="absolute inset-0 w-full h-full object-contain pointer-events-none z-0 mix-blend-luminosity opacity-90 dark:opacity-75 transform scale-[1.20] -translate-x-1 translate-y-1" />
                                <div className="relative z-10 mix-blend-screen dark:mix-blend-color-dodge">
                                    <Model
                                        data={bodyData}
                                        style={{ width: '100%' }}
                                        bodyColor="transparent"
                                        highlightedColors={theme === 'dark' ? ['rgba(30,58,138,0.85)', 'rgba(29,78,216,0.85)', 'rgba(37,99,235,0.85)', 'rgba(59,130,246,0.85)', 'rgba(96,165,250,0.85)'] : ['rgba(147,197,253,0.85)', 'rgba(96,165,250,0.85)', 'rgba(59,130,246,0.85)', 'rgba(37,99,235,0.85)', 'rgba(29,78,216,0.85)']}
                                        type="anterior"
                                        onClick={handleMuscleTap}
                                        onMouseOver={(data, e) => {
                                            if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            setTooltipPos({ left: rect.left + rect.width / 2, top: rect.top });
                                            setSelectedMuscle(data);
                                        }}
                                        onMouseOut={() => {
                                            if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
                                            setSelectedMuscle(null);
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                        <div className="flex flex-col items-center w-1/2 max-w-[180px]">
                            <div className="relative w-full">
                                <img src="/coach-back.webp" alt="Coach Belakang" className="absolute inset-0 w-full h-full object-contain pointer-events-none z-0 mix-blend-luminosity opacity-90 dark:opacity-75 transform scale-[1.20] translate-y-2" />
                                <div className="relative z-10 mix-blend-screen dark:mix-blend-color-dodge">
                                    <Model
                                        data={bodyData}
                                        style={{ width: '100%' }}
                                        bodyColor="transparent"
                                        highlightedColors={theme === 'dark' ? ['rgba(30,58,138,0.85)', 'rgba(29,78,216,0.85)', 'rgba(37,99,235,0.85)', 'rgba(59,130,246,0.85)', 'rgba(96,165,250,0.85)'] : ['rgba(147,197,253,0.85)', 'rgba(96,165,250,0.85)', 'rgba(59,130,246,0.85)', 'rgba(37,99,235,0.85)', 'rgba(29,78,216,0.85)']}
                                        type="posterior"
                                        onClick={handleMuscleTap}
                                        onMouseOver={(data, e) => {
                                            if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            setTooltipPos({ left: rect.left + rect.width / 2, top: rect.top });
                                            setSelectedMuscle(data);
                                        }}
                                        onMouseOut={() => {
                                            if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) return;
                                            setSelectedMuscle(null);
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className={`w-full ${isSubCard ? 'h-[250px]' : 'h-[350px]'}`}>
                        {radarData.length > 0 ? (
                            <ResponsiveContainer width="99%" height="99%" minWidth={1} minHeight={1}>
                                <RadarChart cx="50%" cy="50%" outerRadius={isSubCard ? "55%" : (isMobile ? "55%" : "70%")} data={radarData}>
                                    <defs>
                                        <filter id="glowRadar" x="-20%" y="-20%" width="140%" height="140%">
                                            <feGaussianBlur stdDeviation="4" result="blur" />
                                            <feMerge>
                                                <feMergeNode in="blur" />
                                                <feMergeNode in="SourceGraphic" />
                                            </feMerge>
                                        </filter>
                                    </defs>
                                    <PolarGrid stroke={theme === 'dark' ? '#3f3f46' : '#cbd5e1'} />
                                    <PolarAngleAxis dataKey="muscle" tick={{ fill: theme === 'dark' ? '#a1a1aa' : '#64748b', fontSize: 16, fontWeight: 700 }} />
                                    <Radar name="Skor Otot" dataKey="score" stroke={theme === 'dark' ? '#06b6d4' : '#0891b2'} strokeWidth={2} fill={theme === 'dark' ? '#3b82f6' : '#2563eb'} fillOpacity={0.5} isAnimationActive={!disableChartAnimation} />
                                    <Tooltip 
                                        contentStyle={{ backgroundColor: theme === 'dark' ? '#18181b' : '#ffffff', border: 'none', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                                        itemStyle={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontWeight: 900 }}
                                    />
                                </RadarChart>
                            </ResponsiveContainer>
                        ) : (
                            <div className={`absolute inset-0 flex items-center justify-center ${t.textMuted} body-md`}>Belum ada data latihan untuk grafik radar.</div>
                        )}
                    </div>
                )}
            </div>

            {selectedMuscle && viewMode === 'image' && createPortal(
                <div
                    // Di-portal ke document.body — kartu-kartu Dashboard pakai class "anim-rise"
                    // (animation: ... both), yang MENINGGALKAN transform: translateY(0) permanen
                    // setelah animasi selesai. Ancestor dengan transform apa pun (walau translateY(0))
                    // membuat descendant position:fixed jadi relatif ke ancestor itu, BUKAN ke viewport
                    // sungguhan — makanya posisi tooltip selalu meleset. Render di body menghindari itu.
                    className="fixed z-[100] pointer-events-none transition-opacity duration-200"
                    style={{
                        left: tooltipPos.left,
                        top: tooltipPos.top - 10,
                        transform: 'translate(-50%, -100%)',
                        backgroundColor: theme === 'dark' ? '#18181b' : '#ffffff',
                        borderRadius: '12px',
                        border: '1px solid ' + (theme === 'dark' ? '#3f3f46' : '#e2e8f0'),
                        padding: '8px 12px',
                        boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)'
                    }}
                >
                    <div className="flex flex-col">
                        {selectedMuscle.muscle === 'back-deltoids' ? (
                            <>
                                <span style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', fontSize: '1rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                    {lang?.tr ? lang.tr('lateralDelt', 'Bahu Samping') : 'Bahu Samping'}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontSize: '1rem', fontWeight: 900, marginBottom: '6px' }}>
                                    Skor Otot : {Math.round((muscleStats['deltoid_lateral'] || 0) / muscleMaxScore * 100)}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', fontSize: '1rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                    {lang?.tr ? lang.tr('rearDelt', 'Bahu Belakang') : 'Bahu Blk'}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontSize: '1rem', fontWeight: 900 }}>
                                    Skor Otot : {Math.round((muscleStats['deltoid_rear'] || 0) / muscleMaxScore * 100)}
                                </span>
                            </>
                        ) : (selectedMuscle.muscle === 'adductor' || selectedMuscle.muscle === 'abductors') ? (
                            <>
                                <span style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', fontSize: '1rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                    {lang?.tr ? lang.tr('adductors', 'Paha Dalam') : 'Paha Dlm'}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontSize: '1rem', fontWeight: 900, marginBottom: '6px' }}>
                                    Skor Otot : {Math.round((muscleStats['adductors'] || 0) / muscleMaxScore * 100)}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', fontSize: '1rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                    {lang?.tr ? lang.tr('abductors', 'Paha Luar') : 'Paha Luar'}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontSize: '1rem', fontWeight: 900 }}>
                                    Skor Otot : {Math.round((muscleStats['abductors'] || 0) / muscleMaxScore * 100)}
                                </span>
                            </>
                        ) : (
                            <>
                                <span style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', fontSize: '1rem', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                    {radarLabels[selectedMuscle.muscle]?.[lang?.id || 'ID'] || selectedMuscle.muscle}
                                </span>
                                <span style={{ color: theme === 'dark' ? '#a6e8ff' : '#3b82f6', fontSize: '1rem', fontWeight: 900 }}>
                                    Skor Otot : {Math.round(bodyData.find(d => d.name === selectedMuscle.muscle)?.score || 0)}
                                </span>
                            </>
                        )}
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
};

export const MuscleProgress = React.memo(MuscleProgressComponent);
export default MuscleProgress;
