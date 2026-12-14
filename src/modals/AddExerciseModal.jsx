import React, { useState, useDeferredValue, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Search, Filter } from 'lucide-react';
import { formatTarget, normalizeMuscleKey, muscleOptions, equipmentOptions, levelOptions, exerciseAliasMap } from '../data/constants';
import { fetchExercisesFromApi, getCachedExercises } from '../utils/exerciseDbApi';
import { prepareSearchableExercise, scoreExerciseMatch, computeOwnExerciseUsage } from '../utils/exerciseSearch';
import { buildExLookupByName } from '../utils/workoutCalc';
import FilterChips from '../components/FilterChips';
import UnifiedExerciseCard from '../components/UnifiedExerciseCard';

const AddExerciseModal = ({
  t, lang, 
  activeAddModalTarget, setActiveAddModalTarget,
  exerciseLibrary, 
  onAddExerciseTarget, setActiveTab,
  history
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearch = useDeferredValue(searchQuery);
  const [muscleFilter, setMuscleFilter] = useState([]);
  const [equipFilter, setEquipFilter] = useState([]);
  const [levelFilter, setLevelFilter] = useState([]);
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(100);

  const [onlineExercises, setOnlineExercises] = useState(getCachedExercises());

  React.useEffect(() => {
    setVisibleCount(100);
  }, [deferredSearch, muscleFilter, equipFilter, levelFilter, activeAddModalTarget]);

  const toggleFilter = (arr, setArr, val) => {
    setArr(prev => prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val]);
  };
  
  React.useEffect(() => {
    fetchExercisesFromApi().then(data => setOnlineExercises(data || []));
  }, []);

  const combinedLibrary = React.useMemo(() => {
    const onlineMap = new Map();
    onlineExercises.forEach(ex => {
      const nameKey = (ex?.name || '').trim().toLowerCase();
      if (nameKey) onlineMap.set(nameKey, ex);
      if (ex?.id) onlineMap.set(String(ex.id), ex);
    });

    const localMap = new Map();
    exerciseLibrary.forEach(localEx => {
      const aliasTargetId = exerciseAliasMap?.[String(localEx.id)];
      const onlineExByAlias = aliasTargetId ? onlineMap.get(aliasTargetId) : null;
      const canonicalName = onlineExByAlias ? onlineExByAlias.name : (localEx.name || '');
      const key = canonicalName.trim().toLowerCase();
      if (key && !localMap.has(key)) {
        localMap.set(key, { ...localEx, name: canonicalName });
      }
    });

    const deduplicatedLocal = Array.from(localMap.values());
    const onlineToAdd = onlineExercises.filter(ex => {
      const nameKey = (ex?.name || '').trim().toLowerCase();
      return nameKey && !localMap.has(nameKey);
    });
    return [...deduplicatedLocal, ...onlineToAdd];
  }, [exerciseLibrary, onlineExercises]);

  const exLookup = useMemo(() => buildExLookupByName(history, combinedLibrary), [history, combinedLibrary]);
  const ownScores = useMemo(() => {
    return computeOwnExerciseUsage(history, exLookup);
  }, [history, exLookup]);

  const indexedLibrary = useMemo(() => {
    return combinedLibrary.map(ex => prepareSearchableExercise(ex, lang?.id));
  }, [combinedLibrary, lang?.id]);

  const filteredLib = useMemo(() => {
    let list = [...indexedLibrary];

    // Muscle filter
    if (muscleFilter.length > 0) {
      list = list.filter(ex => {
        const exTargets = Array.isArray(ex.target) ? ex.target : [ex.target || 'Lainnya'];
        return exTargets.some(m => muscleFilter.includes(normalizeMuscleKey(m)));
      });
    }

    // Equipment filter
    if (equipFilter.length > 0) {
      list = list.filter(ex => equipFilter.includes(ex.equipment));
    }

    // Level filter
    if (levelFilter.length > 0) {
      list = list.filter(ex => levelFilter.includes(ex.level || 'beginner'));
    }

    const isSearching = Boolean(deferredSearch && deferredSearch.trim());
    if (isSearching) {
      list = list.map(ex => {
        const usage = ownScores[ex._slug] || ownScores[String(ex.id)] || 0;
        const score = scoreExerciseMatch(ex, deferredSearch, usage);
        return { ...ex, _searchScore: score };
      }).filter(ex => ex._searchScore > -1);

      list.sort((a, b) => {
        const fa = a.isFavorite ? 1 : 0;
        const fb = b.isFavorite ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return (b._searchScore || 0) - (a._searchScore || 0);
      });
    } else {
      list.sort((a, b) => {
        const fa = a.isFavorite ? 1 : 0;
        const fb = b.isFavorite ? 1 : 0;
        if (fa !== fb) return fb - fa;
        const uA = ownScores[a._slug] || ownScores[String(a.id)] || 0;
        const uB = ownScores[b._slug] || ownScores[String(b.id)] || 0;
        if (uB !== uA) return uB - uA;
        return a.name.localeCompare(b.name);
      });
    }

    return list;
  }, [indexedLibrary, muscleFilter, equipFilter, levelFilter, deferredSearch, ownScores]);

  const visibleExercises = useMemo(() => filteredLib.slice(0, visibleCount), [filteredLib, visibleCount]);

  React.useEffect(() => {
    if (!activeAddModalTarget) return;
    const origBody = document.body.style.overflow;
    const origHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = origBody;
      document.documentElement.style.overflow = origHtml;
    };
  }, [activeAddModalTarget]);

  const allEquipOptions = React.useMemo(() => {
    const set = new Set(combinedLibrary.map(ex => ex.equipment).filter(Boolean));
    return [...set].sort();
  }, [combinedLibrary]);

  if (!activeAddModalTarget) return null;

  return createPortal(
    <div 
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm flex flex-col justify-center p-4 animate-in fade-in overscroll-contain touch-pan-y no-swipe"
      onClick={() => setActiveAddModalTarget(null)}
    >
      <div 
        className={`w-full max-w-md mx-auto ${t.bgCard} rounded-3xl overflow-hidden border ${t.border} flex flex-col h-[85vh] max-h-[800px] shadow-2xl animate-in zoom-in-95 duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        
        <div className={`p-4 border-b ${t.border} flex justify-between items-center shrink-0`}>
            <h3 className={`font-black text-lg ${t.textMain}`}>{lang?.searchLib || 'Cari di Library...'}</h3>
            <button onClick={() => setActiveAddModalTarget(null)} className={`p-1.5 rounded-full ${t.btnBg} hover:opacity-80 transition-[color,background-color,border-color,opacity,transform,box-shadow]`} data-close-modal="true"><X size={18} className={t.textMain}/></button>
        </div>

        <>
            <div className={`p-4 border-b ${t.border} shrink-0 space-y-3`}>
              <div className="flex gap-2 items-center">
                <div className={`flex-1 min-w-0 flex items-center gap-2 px-3 py-2.5 rounded-xl ${t.inputBg}`}>
                  <Search size={16} className={`shrink-0 ${t.textMuted}`} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari latihan..."
                    className={`w-full min-w-0 bg-transparent text-sm font-semibold ${t.textMain} outline-none placeholder:${t.textMuted}`}
                  />
                  {searchQuery && (
                    <button onClick={() => setSearchQuery('')} className={`shrink-0 ${t.textMuted} hover:opacity-70`}>
                      <X size={14} />
                    </button>
                  )}
                </div>
                
                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`shrink-0 p-3 rounded-xl transition-[color,background-color,border-color,opacity,transform,box-shadow] ${
                    showFilters || muscleFilter.length > 0 || equipFilter.length > 0 || levelFilter.length > 0
                      ? `${t.bgAccent} text-white shadow-sm`
                      : `${t.inputBg} ${t.textMuted}`
                  }`}
                  title="Filter"
                >
                  <Filter size={18} />
                </button>
              </div>

              {showFilters && (
                <div className={`p-3 rounded-xl border ${t.border} ${t.bgCard} space-y-2 animate-in fade-in duration-200`}>
                  <FilterChips
                    t={t}
                    label={lang?.muscleGroup || 'Grup Otot'}
                    options={muscleOptions}
                    selected={muscleFilter}
                    onToggle={(v) => toggleFilter(muscleFilter, setMuscleFilter, v)}
                    formatOption={(opt) => formatTarget(opt, lang?.id)}
                  />
                  <FilterChips
                    t={t}
                    label="Equipment"
                    options={allEquipOptions.length > 0 ? allEquipOptions : equipmentOptions}
                    selected={equipFilter}
                    onToggle={(v) => toggleFilter(equipFilter, setEquipFilter, v)}
                  />
                  <FilterChips
                    t={t}
                    label="Level"
                    options={levelOptions}
                    selected={levelFilter}
                    onToggle={(v) => toggleFilter(levelFilter, setLevelFilter, v)}
                    formatOption={(opt) => opt.charAt(0).toUpperCase() + opt.slice(1)}
                  />
                  <div className={`flex items-center justify-between pt-3 mt-1 border-t ${t.border}`}>
                    <div></div>
                    {(muscleFilter.length > 0 || equipFilter.length > 0 || levelFilter.length > 0) && (
                      <button
                        onClick={() => { setMuscleFilter([]); setEquipFilter([]); setLevelFilter([]); }}
                        className="text-xs font-black text-rose-500 hover:opacity-80"
                      >
                        Reset Filter
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            
            <div className="p-3 overflow-y-auto flex-1 hide-scrollbar space-y-2.5">
              {visibleExercises.map((ex, idx) => (
                <UnifiedExerciseCard
                  key={ex.id || `${ex.name}-${idx}`}
                  t={t} lang={lang} ex={ex}
                  actionButton={
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        const exToAdd = ex.source === 'exercisedb'
                          ? { ...ex, exerciseId: ex.exerciseId || ex.id, id: Date.now() + Math.floor(Math.random() * 1000) }
                          : ex;
                        onAddExerciseTarget(exToAdd);
                      }} 
                      className={`px-4 py-2.5 rounded-xl ${t.bgAccent} font-bold body-md text-white opacity-90 hover:opacity-100 transition-opacity active:scale-95`}
                    >
                      Tambah
                    </button>
                  }
                  onOpenDetail={() => {
                        const exToAdd = ex.source === 'exercisedb'
                          ? { ...ex, exerciseId: ex.exerciseId || ex.id, id: Date.now() + Math.floor(Math.random() * 1000) }
                          : ex;
                        onAddExerciseTarget(exToAdd);
                  }}
                />
              ))}
              {filteredLib.length === 0 && <div className="text-center py-6 font-bold text-slate-500">Tidak ada latihan yang cocok.</div>}
              {filteredLib.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(c => c + 100)}
                  className={`w-full py-3.5 rounded-xl border ${t.border} ${t.btnBg} ${t.textMain} text-sm font-bold hover:opacity-90 transition-opacity`}
                >
                  Tampilkan Lebih Banyak
                </button>
              )}
              <div className="mt-6 px-2 pb-6">
                  <button onClick={() => {
                      setActiveAddModalTarget(null);
                      setActiveTab('database');
                  }} className={`w-full py-5 border-2 border-dashed ${t.border} hover:${t.borderAccentSoft} rounded-2xl ${t.textAccent} font-bold hover:${t.bgAccentSoft} transition-[color,background-color,border-color,opacity,transform,box-shadow]`}>+ {lang.customEx || 'Buat Latihan Kustom'}</button>
              </div>
            </div>
          </>
      </div>
    </div>,
    document.body
  );
};

export default AddExerciseModal;