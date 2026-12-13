import React from 'react';
import { Heart, Edit2, X } from 'lucide-react';
import { formatTarget, getVideoId, exerciseTypeLabels, getExerciseDisplayName } from '../data/constants';
import EquipmentIcon from './EquipmentIcon';

const UnifiedExerciseCard = React.memo(function UnifiedExerciseCard({ t, lang, ex, onEdit, onDelete, onToggleFavorite, index, onOpenDetail, isCustom, actionButton }) {
  const isFav = !!ex.isFavorite;
  const finalGifUrl = ex.gifUrl;
  const ytId = getVideoId(ex.ytVideo);
  
  return (
    <div
      className={`relative flex items-stretch p-0 rounded-xl border ${t.border} ${t.bgCard} shadow-sm hover:shadow-md transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 group overflow-hidden`}
      style={index !== undefined ? { animationDelay: `${(index % 15) * 20}ms` } : {}}
    >
      {/* Background Image (Right side) */}
        <div 
          className="absolute inset-y-0 right-0 w-[55%] pointer-events-none mix-blend-multiply dark:mix-blend-normal opacity-80"
          style={{ maskImage: 'linear-gradient(105deg, transparent 15%, black 85%)', WebkitMaskImage: 'linear-gradient(105deg, transparent 15%, black 85%)' }}
        >
          {ex.thumbnailUrl ? (
            <img 
              src={ex.thumbnailUrl} 
              alt={ex.name} 
              loading="lazy" 
              className="w-full h-full object-cover object-center" 
              onError={(e) => {
                if (finalGifUrl && e.target.src !== finalGifUrl) {
                  e.target.src = finalGifUrl;
                } else if (ytId) {
                  e.target.src = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                }
              }}
            />
          ) : finalGifUrl ? (
            // GIF / WebP dari lokal & API sudah berbentuk landscape/terpotong rapi
            <img 
              src={finalGifUrl} 
              alt={ex.name} 
              loading="lazy" 
              className="w-full h-full object-cover object-[100%_25%]" 
              onError={(e) => {
                if (e.target.src.endsWith('.webp')) {
                  e.target.src = e.target.src.replace('.webp', '.png');
                } else if (ytId) {
                  e.target.src = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                }
              }}
            />
          ) : ytId ? (
            // Gunakan w-[320%] untuk memotong pilar hitam dari thumbnail Shorts (9:16 di dalam 16:9). 
            <img 
              src={`https://img.youtube.com/vi/${ytId}/maxresdefault.jpg`} 
              onError={(e) => {
                if (e.target.src.includes('maxresdefault')) {
                  e.target.src = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
                  e.target.className = "absolute top-1/2 left-1/2 w-[240%] h-auto max-w-none -translate-x-1/2 -translate-y-[25%] object-cover";
                }
              }}
              alt={ex.name} 
              loading="lazy" 
              className="absolute top-1/2 left-1/2 w-[320%] h-auto max-w-none -translate-x-1/2 -translate-y-[25%] object-cover" 
            />
          ) : null}
        </div>

        {/* Info */}
        <div 
          className="relative z-10 flex-1 py-4 pl-5 pr-2 min-w-0 cursor-pointer"
          onClick={onOpenDetail}
        >
          <h4 
            className={`body-lg font-black ${t.textMain} whitespace-nowrap overflow-hidden w-full`}
            style={{ maskImage: 'linear-gradient(to right, black 85%, transparent 100%)', WebkitMaskImage: 'linear-gradient(to right, black 85%, transparent 100%)' }}
          >
             {getExerciseDisplayName(ex, lang?.id)}
          </h4>
        <div className="flex flex-col gap-1.5 mt-1">
          <div className="flex gap-1.5 flex-wrap items-center">
             <span className={`text-xs font-bold ${t.textAccent}`}>{ex.equipment || 'Lainnya'}</span>
             <span className={`text-xs font-bold ${t.textMuted}`}>•</span>
             <span className={`text-xs font-bold ${t.textMuted}`}>{exerciseTypeLabels[ex.type] || ex.type}</span>
          </div>
          <div className="flex gap-1 flex-wrap items-center -ml-1.5">{Array.isArray(ex.target) ? ex.target.map(m => (
              <span key={m} className={`px-1.5 py-0.5 rounded-md text-xs font-bold ${t.inputBg} ${t.textMuted} border ${t.border}`}>{formatTarget(m, lang?.id)}</span>
            )) : ex.target && (
              <span className={`px-1.5 py-0.5 rounded-md text-xs font-bold ${t.inputBg} ${t.textMuted} border ${t.border}`}>{formatTarget(ex.target, lang?.id)}</span>
            )}</div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="relative flex items-center justify-center gap-1.5 pr-4 pl-2 py-4 flex-shrink-0 z-20">
        {actionButton ? actionButton : (
          <>
              <button
                  onClick={(e) => { e.stopPropagation(); onToggleFavorite && onToggleFavorite(ex); }}
                  className={`p-2.5 rounded-xl shadow-sm border ${t.border} ${t.bgCard} transition-[color,background-color,border-color,opacity,transform,box-shadow] ${isFav ? `${t.textAccent}` : 'text-slate-500 hover:opacity-80'} active:scale-90`}
                  title={isFav ? "Hapus dari Favorit" : "Tambah ke Favorit"}
                >
                  <Heart size={16} fill={isFav ? "currentColor" : "none"} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); onEdit && onEdit(ex); }}
                  className={`p-2.5 rounded-xl shadow-sm border ${t.border} ${t.bgCard} ${t.textAccent} active:scale-90 transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:opacity-80`}
                  title="Edit"
                >
                  <Edit2 size={16} />
                </button>
              {isCustom && (
                <button
                  onClick={(e) => { e.stopPropagation(); onDelete && onDelete(ex); }}
                  className={`p-2.5 rounded-xl shadow-sm border ${t.border} ${t.bgCard} text-rose-500 active:scale-90 transition-[color,background-color,border-color,opacity,transform,box-shadow] hover:opacity-80`}
                  title="Hapus"
                >
                  <X size={16} />
                </button>
            )}
          </>
        )}
        {isCustom && (
          <div className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 ml-1 ${t.bgAccent} text-white px-2.5 py-1 rounded-md text-xs font-bold leading-none shadow-sm pointer-events-none`}>
            CUSTOM
          </div>
        )}
      </div>
    </div>
  );
});

export default UnifiedExerciseCard;
