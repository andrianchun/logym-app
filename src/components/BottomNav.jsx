import React from 'react';
import { Dumbbell, Calendar, ClipboardList, Database, LayoutDashboard } from 'lucide-react';

// Pindah tab menggunakan transisi CSS melebar/menggeser ala Lomeal, tanpa suara klik dan tanpa delay perpindahan tab.
const BottomNav = ({ t, lang, activeTab, setActiveTab, setIsEditingMode }) => {
  const tr = (key, fallback) => (lang?.tr ? lang.tr(key, fallback) : fallback);
  const tabs = [
    { id: 'dashboard', icon: LayoutDashboard, label: tr('home', 'Dasbor') },
    { id: 'workout', icon: Dumbbell, label: lang?.workout || 'Latihan' },
    { id: 'calendar', icon: Calendar, label: lang?.calendar || 'Kalender' },
    { id: 'program', icon: ClipboardList, label: tr('program', 'Program') },
    { id: 'database', icon: Database, label: tr('database', 'Database') },
  ];

  const handleTabClick = (id) => {
    if (activeTab === id && id === 'calendar') {
      setIsEditingMode(prev => !prev);
    } else if (activeTab !== id) {
      setActiveTab(id);
      setIsEditingMode(false);
    } else {
      setIsEditingMode(false);
    }
  };

  return (
    <div data-bottom-nav className="fixed bottom-0 left-0 right-0 z-40 pb-safe px-3 pointer-events-none select-none">
      <div className={`pointer-events-auto flex items-center gap-1 max-w-2xl mx-auto mb-3 px-1.5 py-1.5 rounded-[28px] border ${t.border} ${t.navBg} shadow-lg shadow-black/20 touch-manipulation`}>
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-label={tab.label}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleTabClick(tab.id)}
              className={`relative flex items-center justify-center h-[46px] rounded-[22px] border touch-manipulation overflow-hidden transition-all duration-300 ease-out ${
                isActive
                  ? `flex-1 min-w-0 px-2.5 ${t.bgAccentSoft} ${t.navBorderActive}`
                  : 'w-[44px] shrink-0 bg-transparent border-transparent'
              }`}
            >
              <span className={`flex items-center transition-colors duration-300 ${isActive ? t.navIconActive : t.navIconInactive}`}>
                <tab.icon size={20} strokeWidth={isActive ? 2.4 : 1.9} className="shrink-0" />
                <span
                  className={`text-sm font-black uppercase tracking-tight leading-none whitespace-nowrap overflow-hidden transition-all duration-300 ease-out ${
                    isActive ? 'max-w-[130px] opacity-100 ml-2' : 'max-w-0 opacity-0 ml-0'
                  }`}
                >
                  {tab.label}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default React.memo(BottomNav);