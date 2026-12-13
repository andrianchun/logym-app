import React from 'react';
import { centerOnClick } from '../utils/stripCenter';

const FilterChips = ({ t, label, options, selected, onToggle, formatOption }) => {
  return (
    <div className="flex items-center gap-2 w-full overflow-hidden">
      <span className={`text-xs font-bold shrink-0 w-14 text-left ${t.textMuted}`}>{label}</span>
      <div onClick={centerOnClick} className="no-swipe flex-1 flex gap-1.5 overflow-x-auto hide-scrollbar py-0.5">
        {options.map(opt => (
          <button
            key={opt}
            onClick={() => onToggle(opt)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 flex-shrink-0 ${
              selected.includes(opt)
                ? `${t.bgAccent} text-white shadow-sm border border-transparent`
                : `bg-transparent border border-solid ${t.border} ${t.textMuted} hover:border-[rgba(59,130,246,0.5)]`
            }`}
          >
            {formatOption ? formatOption(opt) : opt}
          </button>
        ))}
      </div>
    </div>
  );
};

export default FilterChips;
