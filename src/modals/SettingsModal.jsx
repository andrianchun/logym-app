import React, { useState, useEffect, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { X, Moon, Sun, Globe, Volume2, VolumeX, Timer, DownloadCloud, CalendarDays, Bell, BellOff, Clock, Activity, Scale, Ruler, Thermometer, Database, Trash2, Plus, MessageCircle, Brain, HelpCircle, ChevronDown, ChevronRight, Check, Search, ShieldAlert, AlertTriangle, RefreshCw, Share2, Upload } from 'lucide-react';
import SwipeInput from '../components/SwipeInput';
import { AI_MODELS, PERSONA_PRESETS } from '../utils/aiAgent';
import { FAQ_ITEMS } from '../utils/faqData';
import { WORLD_LANGUAGES, normalizeLangCode } from '../utils/i18n';
import BleDeviceCard from '../components/BleDeviceCard';
import BugReportModal from './BugReportModal';
import AdminDashboardModal from './AdminDashboardModal';
import LanguageFlag from '../components/LanguageFlag';

export default function SettingsModal({
  showSettings, setShowSettings, t, lang,
  theme, setTheme, language, setLanguage,
  soundEnabled, setSoundEnabled,
  defaultRestTime, setDefaultRestTime,
  weekStartDay, setWeekStartDay,
  defaultReminderTime, setDefaultReminderTime,
  reminderEnabled, setReminderEnabled,
  undoStack, redoStack, handleUndo, handleRedo,
  setShowLibManager, setShowHelp,
  backupList, isRestoring, onLoadBackups, onRestoreBackup,
  onShareBackupJson, onImportBackupJson,
  user, handleLogout, handleDeleteAccount,
  setConfirmModal,
  biometricStandard, setBiometricStandard,
  units, setUnits,
  userApiKeys, setUserApiKeys,
  keyStatuses,
  userProfile,
  logyPersona, setLogyPersona, logyCustomInstruction, setLogyCustomInstruction,
  logyMemory, setLogyMemory,
  otaAvailable, otaState, currentVer, onUpdateApp, downloadProgress,
  healthConnectEnabled, onToggleHealthConnect, healthAvailable, onHcBackfill,
  setHistory,
  bleManager
}) {
  const [hcBackfilling, setHcBackfilling] = useState(false);
  const [hcConnecting, setHcConnecting] = useState(false);
  const [activeTab, setActiveTab] = useState('preferensi');
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
  const [prevShowSettings, setPrevShowSettings] = useState(showSettings);
  const [showBugReport, setShowBugReport] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [langSearchQuery, setLangSearchQuery] = useState('');

  const normalizedLangCode = normalizeLangCode(language);
  const filteredLanguages = useMemo(() => {
    const q = langSearchQuery.trim().toLowerCase();
    if (!q) return WORLD_LANGUAGES;
    return WORLD_LANGUAGES.filter((item) => (
      item.name.toLowerCase().includes(q)
      || item.nativeName.toLowerCase().includes(q)
      || item.code.toLowerCase().includes(q)
    ));
  }, [langSearchQuery]);

  const TABS = ['preferensi', 'faq', 'lanjutan'];
  const touchStartX = React.useRef(null);
  const touchStartY = React.useRef(null);

  const handleTouchStart = (e) => {
    if (e.target.closest('.no-swipe') || e.target.closest('input') || e.target.closest('textarea') || e.target.closest('button') || e.target.closest('a')) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const diffX = e.changedTouches[0].clientX - touchStartX.current;
    const diffY = e.changedTouches[0].clientY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    if (Math.abs(diffX) > 60 && Math.abs(diffX) > Math.abs(diffY) * 2.0) {
      const currentIndex = TABS.indexOf(activeTab);
      if (diffX < 0 && currentIndex < TABS.length - 1) {
        // Swipe left -> Next tab
        setActiveTab(TABS[currentIndex + 1]);
      } else if (diffX > 0 && currentIndex > 0) {
        // Swipe right -> Prev tab
        setActiveTab(TABS[currentIndex - 1]);
      }
    }
  };

  useEffect(() => {
    if (!showSettings) return;
    const origOverflow = document.body.style.overflow;
    const origHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = origOverflow;
      document.documentElement.style.overflow = origHtmlOverflow;
    };
  }, [showSettings]);

  useEffect(() => {
    if (!showSettings) return undefined;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (showLanguagePicker) {
        e.stopPropagation();
        setShowLanguagePicker(false);
      } else if (!showBugReport && !showAdminDashboard) {
        setShowSettings(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSettings, showLanguagePicker, showBugReport, showAdminDashboard, setShowSettings]);

  if (showSettings !== prevShowSettings) {
      setPrevShowSettings(showSettings);
      if (showSettings === 'lanjutan') {
          setActiveTab('lanjutan');
          setTimeout(() => {
              const el = document.getElementById('ai-agent-settings');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
          }, 300);
      } else if (showSettings === 'satuan') {
          // Satuan Unit sekarang jadi bagian bawah tab Preferensi (digabung), bukan tab sendiri.
          setActiveTab('preferensi');
          setTimeout(() => {
              const el = document.getElementById('satuan-unit-settings');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
          }, 300);
      } else if (showSettings === true) {
          setActiveTab('preferensi');
      }
  }

  if (!showSettings) return null;

  return (
    <div 
      className={`fixed inset-0 z-[1000] ${t.bgApp} flex flex-col overscroll-contain touch-pan-y no-swipe`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* HEADER MODAL DENGAN TAB INTEGRATED (TIDAK DOUBLE NAV BAR) */}
      <div className={`relative px-4 pt-3 pb-3 border-b ${t.border} shrink-0`} style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 24px))' }}>
        <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: `url('/banner-${theme}.webp')`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
        
        <div className="relative z-10 flex items-center justify-between gap-3 mb-2.5">
          <h1 className={`text-xl font-black ${t.textMain} tracking-tight`}>{lang.settings || 'Pengaturan'}</h1>
          <button onClick={() => setShowSettings(false)} className={`p-1.5 rounded-full ${t.btnBg} hover:opacity-80 transition-[color,background-color,border-color,opacity,transform,box-shadow]`} data-close-modal="true">
            <X size={18} className={t.textMain} />
          </button>
        </div>

        {/* Integrated Segmented Pill Tabs */}
        <div className={`relative z-10 flex p-1 rounded-2xl ${theme === 'dark' ? 'bg-white/5 border border-white/10' : 'bg-black/5 border border-black/5'} gap-1 no-swipe`}>
          <button onClick={() => setActiveTab('preferensi')} className={`flex-1 py-1.5 text-xs font-black rounded-xl transition-[color,background-color,border-color,opacity,transform,box-shadow] ${activeTab === 'preferensi' ? `${t.bgAccent} text-white shadow-sm` : `${t.textMuted} hover:${t.textMain}`}`}>Preferensi</button>
          <button onClick={() => setActiveTab('faq')} className={`flex-1 py-1.5 text-xs font-black rounded-xl transition-[color,background-color,border-color,opacity,transform,box-shadow] ${activeTab === 'faq' ? `${t.bgAccent} text-white shadow-sm` : `${t.textMuted} hover:${t.textMain}`}`}>FAQ</button>
          <button onClick={() => setActiveTab('lanjutan')} className={`flex-1 py-1.5 text-xs font-black rounded-xl transition-[color,background-color,border-color,opacity,transform,box-shadow] ${activeTab === 'lanjutan' ? `${t.bgAccent} text-white shadow-sm` : `${t.textMuted} hover:${t.textMain}`}`}>Lanjutan</button>
        </div>
      </div>

      {/* BODY MODAL */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6 overscroll-contain touch-pan-y hide-scrollbar">

        {/* TAB 1: PREFERENSI */}
        {activeTab === 'preferensi' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-2`}>
                {/* Tema Gelap/Terang */}
                <div className="flex justify-between items-center py-2">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Moon size={20} className={t.textAccent}/> 
                    <span className="font-bold">{lang.theme}</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: theme === 'dark' ? 'translateX(0)' : 'translateX(100%)', left: '4px' }}></div>
                    <button onClick={() => setTheme('dark')} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${theme === 'dark' ? 'text-white' : t.textMuted}`}><Moon size={16} /></button>
                    <button onClick={() => setTheme('light')} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${theme === 'light' ? 'text-white' : t.textMuted}`}><Sun size={16} /></button>
                </div>
                </div>

                {/* Bahasa */}
                <div className="flex justify-between items-center gap-3 py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Globe size={20} className={t.textAccent}/> 
                    <span className="font-bold">{lang.lang}</span>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setLangSearchQuery('');
                        setShowLanguagePicker(true);
                    }}
                    className={`min-h-[42px] max-w-[62%] px-3.5 py-2 rounded-full ${t.btnBg} flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition-[color,background-color,opacity,transform]`}
                >
                    <LanguageFlag locale={lang?.locale || 'id-ID'} className="w-5 h-3.5" />
                    <span className={`text-sm font-bold ${t.textMain} truncate`}>
                        {lang?.nativeName || 'Bahasa Indonesia'}
                    </span>
                    <ChevronRight size={16} className={`${t.textMuted} shrink-0`} />
                </button>
                </div>

                {/* Suara Efek */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    {soundEnabled ? <Volume2 size={20} className={t.textAccent}/> : <VolumeX size={20} className={t.textMuted}/>}
                    <span className="font-bold">{lang.sound}</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: soundEnabled ? 'translateX(0)' : 'translateX(100%)', left: '4px' }}></div>
                    <button onClick={() => setSoundEnabled(true)} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${soundEnabled ? 'text-white' : t.textMuted}`}><Volume2 size={16} /></button>
                    <button onClick={() => setSoundEnabled(false)} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${!soundEnabled ? 'text-white' : t.textMuted}`}><VolumeX size={16} /></button>
                </div>
                </div>

                {/* Awal Minggu (Week Start) */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <CalendarDays size={20} className={t.textAccent}/> 
                    <span className="font-bold">Awal Minggu</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: weekStartDay === 0 ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setWeekStartDay(1)} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${weekStartDay === 1 ? 'text-white' : t.textMuted} text-xs font-bold`}>{lang?.tr ? lang.tr('monShort', 'Sen') : 'Sen'}</button>
                    <button onClick={() => setWeekStartDay(0)} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${weekStartDay === 0 ? 'text-white' : t.textMuted} text-xs font-bold`}>{lang?.tr ? lang.tr('sunShort', 'Min') : 'Min'}</button>
                </div>
                </div>
            </div>

            {/* Rutinitas Latihan (Pengingat & Jam) */}
            <p className={`body-md ${t.textMuted} pt-2`}>
                Rutinitas Latihan
            </p>
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-2`}>
                {/* Waktu Latihan */}
                <div className="flex justify-between items-center py-2">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Clock size={20} className={t.textAccent}/> 
                    <span className="font-bold">Jam Default</span>
                </div>
                <input
                    type="time"
                    lang="en-GB"
                    value={defaultReminderTime}
                    onChange={(e) => setDefaultReminderTime(e.target.value)}
                    className={`w-32 text-center font-bold px-2 py-1.5 rounded-xl outline-none border ${t.border} focus:ring-2 ${t.ringAccent} ${t.inputBg} ${t.textMain}`}
                />
                </div>

                {/* Notifikasi Toggle */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    {reminderEnabled ? <Bell size={20} className={t.textAccent}/> : <BellOff size={20} className={t.textMuted}/>}
                    <span className="font-bold">Pengingat</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: reminderEnabled ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setReminderEnabled(false)} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${!reminderEnabled ? 'text-white' : t.textMuted}`}><BellOff size={16} /></button>
                    <button onClick={async () => {
                        if (Capacitor.isNativePlatform()) {
                            try {
                                const perm = await LocalNotifications.checkPermissions();
                                if (perm.display !== 'granted') {
                                    await LocalNotifications.requestPermissions();
                                }
                            } catch { /* diabaikan */ }
                        }
                        setReminderEnabled(true);
                    }} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${reminderEnabled ? 'text-white' : t.textMuted}`}><Bell size={16} /></button>
                </div>
                </div>
            </div>

            {/* Separator — Satuan & Unit */}
            <p id="satuan-unit-settings" className={`body-md ${t.textMuted} pt-2`}>
                Satuan & Unit
            </p>

            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-2`}>
                {/* Berat Badan */}
                <div className="flex justify-between items-center py-2">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Scale size={20} className={t.textAccent}/> 
                    <span className="font-bold">Berat</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: units?.weight === 'lbs' ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setUnits({...units, weight: 'kg'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.weight !== 'lbs' ? 'text-white' : t.textMuted} text-xs font-bold`}>Kg</button>
                    <button onClick={() => setUnits({...units, weight: 'lbs'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.weight === 'lbs' ? 'text-white' : t.textMuted} text-xs font-bold`}>Lbs</button>
                </div>
                </div>

                {/* Tinggi Badan */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Ruler size={20} className={t.textAccent}/> 
                    <span className="font-bold">Tinggi</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: units?.height === 'ft' ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setUnits({...units, height: 'cm'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.height !== 'ft' ? 'text-white' : t.textMuted} text-xs font-bold`}>Cm</button>
                    <button onClick={() => setUnits({...units, height: 'ft'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.height === 'ft' ? 'text-white' : t.textMuted} text-xs font-bold`}>Ft / In</button>
                </div>
                </div>

                {/* Jarak */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Activity size={20} className={t.textAccent}/> 
                    <span className="font-bold">Jarak (Lari)</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: units?.distance === 'mi' ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setUnits({...units, distance: 'km'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.distance !== 'mi' ? 'text-white' : t.textMuted} text-xs font-bold`}>Km</button>
                    <button onClick={() => setUnits({...units, distance: 'mi'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.distance === 'mi' ? 'text-white' : t.textMuted} text-xs font-bold`}>Miles</button>
                </div>
                </div>
                
                {/* Suhu */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Thermometer size={20} className={t.textAccent}/> 
                    <span className="font-bold">Suhu</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: units?.temp === 'f' ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setUnits({...units, temp: 'c'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.temp !== 'f' ? 'text-white' : t.textMuted} text-xs font-bold`}>°C</button>
                    <button onClick={() => setUnits({...units, temp: 'f'})} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${units?.temp === 'f' ? 'text-white' : t.textMuted} text-xs font-bold`}>°F</button>
                </div>
                </div>
                
                {/* Standar Biometrik */}
                <div className="flex justify-between items-center py-2 border-t border-black/5 dark:border-white/5">
                <div className={`flex items-center space-x-3 ${t.textMain} shrink-0`}>
                    <Activity size={20} className={t.textAccent}/> 
                    <span className="font-bold">Standar BMI</span>
                </div>
                <div className={`relative flex w-32 p-1 rounded-full ${t.btnBg} shrink-0`}>
                    <div className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-full transition-transform duration-300 ease-out ${t.bgAccent} shadow-sm`} style={{ transform: biometricStandard === 'western' ? 'translateX(100%)' : 'translateX(0)', left: '4px' }}></div>
                    <button onClick={() => setBiometricStandard('asia')} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${biometricStandard === 'asia' ? 'text-white' : t.textMuted} text-xs font-bold`}>Asia</button>
                    <button onClick={() => setBiometricStandard('western')} className={`flex flex-1 justify-center items-center py-1.5 rounded-full relative z-10 transition-colors duration-300 ${biometricStandard === 'western' ? 'text-white' : t.textMuted} text-xs font-bold`}>West</button>
                </div>
                </div>

            </div>
          </div>
        )}

        {/* TAB: FAQ */}
        {activeTab === 'faq' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard}`}>
                <p className={`body-md ${t.textMuted} mb-3 flex items-center gap-2`}>
                    <HelpCircle size={16} /> Pertanyaan Umum
                </p>
                <div className="space-y-1">
                    {(lang?.faqItems || FAQ_ITEMS).map((item, i) => (
                        <div key={i} className={`border-t ${i === 0 ? 'border-transparent' : 'border-black/5 dark:border-white/5'}`}>
                            <button
                                onClick={() => setOpenFaqIndex(openFaqIndex === i ? null : i)}
                                className="w-full flex items-center justify-between gap-3 py-3 text-left"
                            >
                                <span className={`font-bold text-sm ${t.textMain}`}>{item.q}</span>
                                <ChevronDown size={16} className={`shrink-0 ${t.textMuted} transition-transform duration-200 ${openFaqIndex === i ? 'rotate-180' : ''}`} />
                            </button>
                            {openFaqIndex === i && (
                                <p className={`text-xs ${t.textMuted} leading-relaxed pb-3 pr-6 animate-in fade-in duration-200`}>
                                    {item.a}
                                </p>
                            )}
                        </div>
                    ))}
                </div>
                
                <div className={`mt-6 pt-4 border-t ${t.border} space-y-2.5`}>
                    {setShowHelp && (
                        <button
                            onClick={() => { setShowSettings(false); setShowHelp(true); }}
                            className={`w-full flex items-center justify-center gap-2 py-3 ${t.bgAccentSoft} ${t.textAccent} rounded-xl font-bold text-sm transition-colors`}
                        >
                            <HelpCircle size={16} /> Panduan & Bantuan
                        </button>
                    )}
                    <button 
                        onClick={() => setShowBugReport(true)}
                        className={`w-full flex items-center justify-center gap-2 py-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 rounded-xl font-bold text-sm transition-colors`}
                    >
                        <AlertTriangle size={16} /> Laporkan Bug / Masalah
                    </button>
                </div>
            </div>
          </div>
        )}

        {/* TAB 3: LANJUTAN */}
        {activeTab === 'lanjutan' && (
          <div className="space-y-4 animate-in fade-in duration-300">
            {/* PEMBARUAN APLIKASI */}
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-3`}>
              <p className={`body-md ${t.textMuted} mb-2 flex items-center gap-2`}>
                <DownloadCloud size={16} /> Pembaruan Aplikasi
              </p>
              <div className="flex items-center justify-between">
                <div className="flex flex-col">
                  <span className={`font-bold text-sm ${t.textMain}`}>LOGYM v{currentVer}</span>
                  {otaAvailable && (
                    <span className="text-xs font-bold text-rose-500">
                      Versi {otaState.version} Tersedia!
                    </span>
                  )}
                </div>
                {otaAvailable && downloadProgress === null ? (
                  <button
                    onClick={onUpdateApp}
                    className={`px-4 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${t.bgAccent} text-white shadow-sm active:scale-95`}
                  >
                    Update
                  </button>
                ) : downloadProgress !== null && downloadProgress !== undefined ? (
                  <button disabled className={`px-4 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${t.btnBg} ${t.textMuted}`}>
                    Mengunduh {downloadProgress}%
                  </button>
                ) : (
                  <button disabled className={`px-4 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] ${t.btnBg} ${t.textMuted} opacity-70`}>
                    Terbaru
                  </button>
                )}
              </div>
              {downloadProgress !== null && downloadProgress !== undefined && (
                <div className="w-full bg-black/10 dark:bg-white/10 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`${t.bgAccent} h-1.5 rounded-full transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-200 ease-out`}
                    style={{ width: `${downloadProgress}%` }}
                  />
                </div>
              )}
            </div>

            {/* KONEKSI DATA KESEHATAN */}
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-3`}>
              <p className={`body-md ${t.textMuted} mb-2 flex items-center gap-2`}>
                <Activity size={16} /> Health Connect
              </p>
              {/* Judul dan tombol dipisah baris: sebelumnya sebaris, dan teksnya (yang panjang)
                  membungkus di belakang tombol "Terhubung" — dua kolom saling berebut lebar. */}
              <div className="flex items-center justify-between gap-3">
                <span className={`font-bold text-sm ${t.textMain}`}>Sinkron data kesehatan</span>
                <button
                  disabled={hcConnecting}
                  onClick={() => {
                    if (healthConnectEnabled) {
                      setConfirmModal({
                        isOpen: true,
                        title: 'Putuskan Health Connect?',
                        message: 'Sinkronisasi otomatis langkah, tidur, detak jantung, dan sesi latihan dari/ke Health Connect akan dihentikan.',
                        confirmText: 'Putuskan',
                        isDestructive: true,
                        onConfirm: async () => {
                          setHcConnecting(true);
                          try { await onToggleHealthConnect(); } finally { setHcConnecting(false); }
                        }
                      });
                      return;
                    }
                    setHcConnecting(true);
                    (async () => {
                      try { await onToggleHealthConnect(); } finally { setHcConnecting(false); }
                    })();
                  }}
                  className={`shrink-0 px-4 py-1.5 rounded-full text-xs font-bold transition-[color,background-color,border-color,opacity,transform,box-shadow] disabled:opacity-50 ${healthConnectEnabled ? `${t.bgAccent} text-white shadow-sm` : `${t.btnBg} ${t.textMuted}`}`}
                >
                  {hcConnecting ? 'Menghubungkan...' : (healthConnectEnabled ? 'Terhubung' : 'Hubungkan')}
                </button>
              </div>
              <p className={`text-xs ${t.textMuted} leading-tight`}>
                Langkah, tidur, detak jantung, berat, SpO2, dan tensi.
                {!healthAvailable && ' Aktif di aplikasi Android — belum tersedia di browser web.'}
              </p>
              {healthConnectEnabled && (
                <div className={`pt-2.5 mt-1 border-t ${t.border} space-y-2`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      <span className="text-xs font-bold text-emerald-500">Sinkron Otomatis Aktif</span>
                    </div>
                    <button
                      disabled={hcBackfilling}
                      onClick={async () => {
                        setHcBackfilling(true);
                        try { await onHcBackfill(30); } finally { setHcBackfilling(false); }
                      }}
                      className={`text-xs font-semibold text-slate-400 hover:${t.textAccent} transition-colors flex items-center gap-1.5 disabled:opacity-50 active:scale-95`}
                      title="Sinkronkan ulang histori 30 hari secara manual"
                    >
                      <RefreshCw size={12} className={hcBackfilling ? 'animate-spin' : ''} />
                      <span>{hcBackfilling ? 'Menyinkronkan...' : 'Sinkron Ulang'}</span>
                    </button>
                  </div>
                  <p className={`text-xs ${t.textMuted} leading-tight`}>
                    Data otomatis diperbarui saat aplikasi dibuka dan saat sesi latihan selesai.
                  </p>
                </div>
              )}
            </div>

            {/* ALAT BLUETOOTH — menyembunyikan diri sendiri kalau BLE tidak tersedia (web) */}
            <BleDeviceCard t={t} bleManager={bleManager} />

            {/* API UNTUK AI */}
            <div id="ai-agent-settings" className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-3`}>
                <p className={`body-md ${t.textMuted} mb-2 flex items-center gap-2`}>
                <Activity size={16} /> API untuk AI
                </p>

                <div className="space-y-3">
                    <div className="space-y-2">
                        {(userApiKeys || []).map((key, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <input
                                    type="password"
                                    value={key}
                                    onChange={(e) => {
                                        const newKeys = [...(userApiKeys || [])];
                                        newKeys[index] = e.target.value;
                                        setUserApiKeys(newKeys);
                                    }}
                                    placeholder="Tempel API Key di sini..."
                                    autoComplete="new-password"
                                    data-lpignore="true"
                                    data-1p-ignore="true"
                                    className={`flex-1 font-mono text-sm px-4 py-2.5 rounded-xl outline-none border ${t.border} focus:ring-2 ${t.ringAccent} ${t.inputBg} ${t.textMain}`}
                                />
                                <button
                                    onClick={() => {
                                        const newKeys = [...(userApiKeys || [])];
                                        newKeys.splice(index, 1);
                                        setUserApiKeys(newKeys);
                                    }}
                                    className={`p-2.5 rounded-xl ${t.btnBg} text-rose-500 hover:text-rose-600 transition-colors shrink-0`}
                                >
                                    <Trash2 size={18} />
                                </button>
                            </div>
                        ))}
                        <button
                            onClick={() => setUserApiKeys([...(userApiKeys || []), ''])}
                            className={`w-full py-2.5 rounded-xl border border-dashed ${t.borderDashed} ${t.btnBg} ${t.textMain} font-bold text-sm flex items-center justify-center gap-2 transition-colors`}
                        >
                            <Plus size={16} /> Tambah API Key
                        </button>
                    </div>
                    <p className={`text-xs ${t.textMuted} leading-tight mt-2`}>
                        Silakan diisi untuk berjaga-jaga jika layanan AI dari aplikasi sedang bermasalah.
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                        <a href="https://aistudio.google.com" target="_blank" rel="noreferrer" className={`flex flex-col items-center gap-1.5 py-3 rounded-xl ${t.btnBg} hover:opacity-80 transition-opacity`}>
                            <svg width="22" height="22" viewBox="0 0 24 24"><defs><linearGradient id="gemini-grad" x1="0" y1="0" x2="24" y2="24"><stop offset="0%" stopColor="#4C8DF6"/><stop offset="100%" stopColor="#B06AF5"/></linearGradient></defs><path d="M12 2C12 2 12.6 8.8 15.3 11.5C18 14.2 22 14.8 22 14.8C22 14.8 18 15.4 15.3 18.1C12.6 20.8 12 22 12 22C12 22 11.4 20.8 8.7 18.1C6 15.4 2 14.8 2 14.8C2 14.8 6 14.2 8.7 11.5C11.4 8.8 12 2 12 2Z" fill="url(#gemini-grad)"/></svg>
                            <span className={`text-xs font-bold ${t.textMain}`}>Gemini</span>
                        </a>
                        <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className={`flex flex-col items-center gap-1.5 py-3 rounded-xl ${t.btnBg} hover:opacity-80 transition-opacity`}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={t.textMain}><path d="M9.5 3.5C7 2 4.5 3.5 4 6C2.5 6.8 1.8 9 2.5 11C1.5 13 2.3 15.5 4.3 16.7C4.3 19.2 6.4 21 8.8 20.7C10.3 22 12.7 22 14.2 20.7C16.7 21 18.8 19.2 18.8 16.7C20.8 15.5 21.5 13 20.5 11C21.2 9 20.5 6.8 19 6C18.5 3.5 16 2 13.5 3.5C11.9 2.5 10.1 2.5 9.5 3.5Z"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><circle cx="9" cy="15" r="1"/><circle cx="15" cy="15" r="1"/></svg>
                            <span className={`text-xs font-bold ${t.textMain}`}>ChatGPT</span>
                        </a>
                        <a href="https://console.anthropic.com/" target="_blank" rel="noreferrer" className={`flex flex-col items-center gap-1.5 py-3 rounded-xl ${t.btnBg} hover:opacity-80 transition-opacity`}>
                            <svg width="22" height="22" viewBox="0 0 24 24"><path d="M6.5 4L2 20H5.5L6.6 16H11.9L13 20H16.5L12 4H6.5ZM7.5 13L9.25 7L11 13H7.5Z" fill="#D97757"/><path d="M15.5 4L20 20H16.5L15.4 16H14.5L15.7 12H16.4L15.1 7.4L15.5 4Z" fill="#D97757" opacity="0.55"/></svg>
                            <span className={`text-xs font-bold ${t.textMain}`}>Claude</span>
                        </a>
                    </div>
                </div>
            </div>

            {/* KEPRIBADIAN COACH LOGI */}
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-3`}>
                <p className={`body-md ${t.textMuted} mb-2 flex items-center gap-2`}>
                  <MessageCircle size={16} /> Kepribadian Coach Logy
                </p>
                <div className="grid grid-cols-3 gap-2">
                    {[
                        { key: 'santai', label: 'Santai' },
                        { key: 'galak', label: 'Tegas' },
                        { key: 'serius', label: 'Serius' },
                    ].map(p => (
                        <button
                            key={p.key}
                            onClick={() => setLogyPersona(p.key)}
                            title={PERSONA_PRESETS[p.key]?.label}
                            aria-pressed={logyPersona === p.key}
                            className={`min-h-[44px] py-2.5 rounded-xl body-md transition-colors flex items-center justify-center ${logyPersona === p.key ? `${t.bgAccent} shadow-sm` : `${t.btnBg} ${t.textMain}`}`}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* MEMORI COACH LOGI */}
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-2`}>
                <p className={`body-md ${t.textMuted} mb-2 flex items-center gap-2`}>
                  <Brain size={16} /> Memori Coach Logy
                </p>
                {(!logyMemory || logyMemory.length === 0) ? (
                    <p className={`text-xs ${t.textMuted} leading-relaxed`}>
                        Belum ada memori tersimpan. Tandai pesan di chat (ikon bookmark) untuk menyimpannya ke sini. Coach Logy akan mengingatnya.
                    </p>
                ) : (
                    <div className="divide-y divide-black/5 dark:divide-white/5">
                        {logyMemory.map((m, i) => (
                            <div key={i} className="flex items-start gap-2 py-2.5">
                                <p className={`flex-1 text-xs ${t.textMain} leading-relaxed`}>{m}</p>
                                <button
                                    onClick={() => setLogyMemory(logyMemory.filter((_, idx) => idx !== i))}
                                    className="p-1 rounded-full text-slate-500 hover:text-rose-500 transition-colors shrink-0"
                                >
                                    <Trash2 size={14} />
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* PULIHKAN DARI BACKUP OTOMATIS DI CLOUD + JSON ANTI-IDM */}
            <div className={`p-4 rounded-2xl border ${t.border} ${t.bgCard} space-y-3`}>
                <p className={`body-md ${t.textMuted} flex items-center gap-2`}>
                    <Database size={16} /> Cadangan & Pemulihan Data
                </p>
                <p className={`text-sm ${t.textMuted}`}>
                    Backup otomatis 7 hari terakhir atau bagikan/impor JSON tanpa mengunduh file. Memulihkan hanya menambal tanggal/sesi yang hilang.
                </p>
                <div className="flex gap-2.5">
                    <button
                        type="button"
                        onClick={onShareBackupJson}
                        className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl font-bold ${t.btnBg} ${t.textMain} text-sm border ${t.border} active:scale-95 transition-all`}
                    >
                        <Share2 size={16} />
                        <span>Bagikan / Salin JSON</span>
                    </button>
                    <label
                        className={`flex-1 min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl font-bold ${t.btnBg} ${t.textMain} text-sm border ${t.border} cursor-pointer active:scale-95 transition-all`}
                    >
                        <Upload size={16} />
                        <span>Impor JSON</span>
                        <input type="file" accept=".json,application/json" onChange={onImportBackupJson} className="hidden" />
                    </label>
                </div>
                <button
                    onClick={onLoadBackups}
                    disabled={isRestoring}
                    className={`w-full min-h-[44px] flex items-center justify-center space-x-2 py-3 rounded-xl font-bold ${t.btnBg} ${t.textMain} body-lg border ${t.border} active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] disabled:opacity-50`}
                >
                    <RefreshCw size={16} className={isRestoring ? 'animate-spin' : ''} />
                    <span>{isRestoring ? 'Memuat…' : 'Lihat Backup Cloud'}</span>
                </button>

                    {backupList?.length > 0 && (
                        <div className={`mt-3 border-t ${t.border} divide-y divide-black/5 dark:divide-white/5 max-h-56 overflow-y-auto`}>
                            {backupList.map(b => (
                                <div key={b.id} className="flex items-center justify-between gap-2 py-2.5">
                                    <div className="min-w-0">
                                        <p className={`body-md font-bold ${t.textMain} truncate`}>{b.id}</p>
                                        <p className={`body-sm ${t.textMuted}`}>
                                            {b.sessions ?? '?'} sesi · {b.timestamp ? new Date(b.timestamp).toLocaleString(lang?.locale || 'id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-'}
                                        </p>
                                    </div>
                                    <button
                                        onClick={() => setConfirmModal({
                                            isOpen: true,
                                            title: 'Pulihkan dari Backup',
                                            message: `Pulihkan tanggal yang hilang dari backup ${b.id}? Data yang sudah ada di perangkat ini tidak akan diubah atau ditimpa.`,
                                            confirmText: 'Ya, Pulihkan',
                                            onConfirm: () => onRestoreBackup(b),
                                        })}
                                        className="shrink-0 px-3 py-2 rounded-lg font-bold body-sm bg-emerald-500/15 text-emerald-500 active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow]"
                                    >
                                        Pulihkan
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

            {/* ZONA ADMIN (Hanya terlihat jika email cocok) */}
            {user?.email === 'untheryan@gmail.com' && (
                <div className={`p-4 rounded-2xl border border-red-500/30 bg-red-500/10 space-y-3 mt-4 mb-8`}>
                    <p className={`body-md text-red-500 mb-2 flex items-center gap-2 font-bold`}><ShieldAlert size={16}/> Superadmin Mode</p>
                    <button 
                        onClick={() => setShowAdminDashboard(true)} 
                        className={`w-full flex items-center justify-center space-x-2 py-3 rounded-xl font-bold bg-red-500 hover:bg-red-600 text-white shadow-lg shadow-red-500/20 transition-colors`}
                    >
                        <ShieldAlert size={16} /> <span>Buka Dasbor Admin</span>
                    </button>
                </div>
            )}

            {/* ZONA BERBAHAYA */}
            <div className={`p-4 rounded-2xl border border-rose-500/30 bg-rose-500/5 space-y-3 mt-8`}>
                <p className={`body-md text-rose-500 font-bold mb-2 flex items-center gap-2`}>
                   Zona Berbahaya
                </p>
                <div className="space-y-2">
                   <p className={`text-xs ${t.textMuted} leading-tight`}>
                     Tindakan ini tidak bisa dibatalkan. Semua data riwayat latihan, program, dan pengaturan Anda akan dihapus secara permanen dari server.
                   </p>
                   <button 
                     onClick={() => {
                         setConfirmModal({
                             isOpen: true,
                             title: 'Hapus Akun Permanen',
                             message: 'Semua data latihan, program, dan riwayatmu akan dihapus selamanya. Tindakan ini tidak bisa dibatalkan.',
                             onConfirm: () => {
                                 setConfirmModal({
                                     isOpen: true,
                                     title: 'Konfirmasi Terakhir',
                                     message: 'Ini adalah langkah terakhir. Akun dan semua datamu akan dihapus permanen sekarang?',
                                     onConfirm: () => handleDeleteAccount(),
                                 });
                             },
                         });
                      }}
                     className="w-full py-3 rounded-xl font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20 text-sm shadow-md active:scale-95 transition-[color,background-color,border-color,opacity,transform,box-shadow] mt-4"
                   >
                     Hapus Akun Permanen
                   </button>
                </div>
            </div>
          </div>
        )}
        
        {/* APP VERSION */}
        <div className="py-6 text-center">
            <p className={`text-xs font-bold tabular-nums ${t.textMuted}`}>Logym v{__APP_VERSION__}</p>
            <p className={`text-xs opacity-40 mt-1 ${t.textMuted}`}>Dibuat oleh Andrian Chun &copy; 2026</p>
        </div>
      </div>
      
      <BugReportModal showModal={showBugReport} setShowModal={setShowBugReport} user={user} t={t} theme={theme} />
      <AdminDashboardModal showModal={showAdminDashboard} setShowModal={setShowAdminDashboard} user={user} t={t} theme={theme} />

      {showLanguagePicker && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200 overscroll-contain touch-pan-y no-swipe"
          onClick={() => setShowLanguagePicker(false)}
        >
          <div
            className={`w-full sm:max-w-md h-[82vh] ${t.bgApp} border ${t.border} rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden overscroll-contain touch-pan-y`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-5 pt-5 pb-3 border-b ${t.border} flex items-center justify-between gap-3 shrink-0`}>
              <h3 className={`text-lg font-black ${t.textMain}`}>
                {lang?.tr ? lang.tr('chooseLanguage', 'Pilih Bahasa') : 'Pilih Bahasa'}
              </h3>
              <button
                type="button"
                data-close-modal="true"
                onClick={() => setShowLanguagePicker(false)}
                aria-label={lang?.tr ? lang.tr('close', 'Tutup') : 'Tutup'}
                className={`min-w-[42px] min-h-[42px] rounded-full ${t.btnBg} ${t.textMain} flex items-center justify-center hover:opacity-80 transition-opacity`}
              >
                <X size={20} />
              </button>
            </div>

            <div className={`px-5 py-3 border-b ${t.border} shrink-0`}>
              <div className={`flex items-center gap-2.5 px-3.5 rounded-2xl ${t.inputBg} border ${t.border} focus-within:border-[#3B82F6] transition-colors`}>
                <Search size={18} className={`${t.textMuted} shrink-0`} />
                <input
                  type="text"
                  value={langSearchQuery}
                  onChange={(e) => setLangSearchQuery(e.target.value)}
                  placeholder={lang?.tr ? lang.tr('searchLanguage', 'Cari bahasa...') : 'Cari bahasa...'}
                  className={`w-full py-3 bg-transparent outline-none text-sm font-medium ${t.textMain}`}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-black/5 dark:divide-white/5 overscroll-contain touch-pan-y hide-scrollbar">
              {filteredLanguages.map((item) => {
                const isSelected = item.code === normalizedLangCode;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setLanguage(item.code);
                      setShowLanguagePicker(false);
                    }}
                    className={`w-full min-h-[48px] px-5 py-3 flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? t.bgAccentSoft
                        : 'hover:bg-black/5 dark:hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <LanguageFlag locale={item.locale} className="w-6 h-4" />
                      <div className="min-w-0">
                        <p className={`text-sm font-bold ${isSelected ? t.textAccent : t.textMain} truncate`}>
                          {item.nativeName}
                        </p>
                        {item.name !== item.nativeName && (
                          <p className={`text-xs ${t.textMuted} truncate`}>{item.name}</p>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check size={18} className={`${t.textAccent} shrink-0`} />}
                  </button>
                );
              })}
              {filteredLanguages.length === 0 && (
                <div className={`py-10 text-center text-sm ${t.textMuted}`}>
                  Bahasa tidak ditemukan.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
