import React, { useState, useEffect } from 'react';
import { User, Settings, WifiOff, Bell } from 'lucide-react';
import { collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import NotificationPanel from './NotificationPanel';

const Header = ({ t, theme, user, showSettings, setShowSettings, setShowProfileModal, soundEnabled, playSoundEffect, activeTab, setActiveTab, setConfirmModal, isOffline, onNotifClick }) => {
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!user?.uid) return;
    const q = query(collection(db, 'logym_notifications'), where('toUserId', '==', user.uid), where('read', '==', false), limit(100));
    const unsubscribe = onSnapshot(q, (snap) => {
      setUnreadCount(snap.docs.length);
      // Optional: if we want to show a browser push notification, we could do it here
      // But we will stick to in-app bell badge for now as requested
    });
    return () => unsubscribe();
  }, [user?.uid]);

  const isDark = theme === 'dark';

  return (
    <header
      className={`sticky top-0 z-40 ${t?.navBg || 'bg-white'} border-b ${t?.border || 'border-slate-200'} px-4 flex justify-between items-center transition-colors duration-300 relative`}
      style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))', paddingBottom: '0.75rem' }}
    >
      
      {/* BAGIAN KIRI: LOGO */}
      <div className="flex items-center">
        <img 
          src={theme === 'dark' ? "/banner-dark.webp" : "/banner-light.webp"} 
          alt="Logo Logym" 
          className="h-8 w-auto object-contain drop-shadow-sm" 
        />
      </div>
      
      {/* BAGIAN KANAN: SETTINGS & PROFIL (SOSIAL) */}
      <div className="flex items-center space-x-2">
        
        {/* Indikator Offline */}
        {isOffline && (
          <button
            onClick={() => {
              if(playSoundEffect) playSoundEffect('click', soundEnabled);
              setConfirmModal?.({
                isOpen: true,
                title: 'Mode Luring',
                message: 'Kamu tetap bisa mengedit data. Perubahan dikirim otomatis begitu internet tersambung lagi.',
                confirmText: 'Mengerti',
                onConfirm: () => {},
              });
            }}
            className={`flex items-center justify-center w-11 h-11 rounded-full transition-colors active:scale-95 bg-rose-500/15 text-rose-500 hover:bg-rose-500/25`}
            title="Anda sedang Offline"
          >
            <WifiOff size={20} strokeWidth={2} />
          </button>
        )}
        
        {/* Tombol Notifikasi */}
        {user && (
          <button
            onClick={() => { if(playSoundEffect) playSoundEffect('click', soundEnabled); setShowNotifications(true); }}
            className={`relative flex items-center justify-center w-11 h-11 rounded-full transition-colors active:scale-95 ${t?.btnBg || 'bg-slate-100'} ${t?.textMuted || 'text-slate-500'}`}
            title="Notifikasi"
          >
            <Bell size={22} strokeWidth={2} />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[1.375rem] h-[1.375rem] px-1 bg-white text-blue-600 text-xs font-bold tabular-nums leading-none rounded-full flex items-center justify-center ring-1 ring-black/5 z-10">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        )}

        {/* Tombol Settings */}
        <button
          onClick={() => { if(playSoundEffect) playSoundEffect('click', soundEnabled); setShowSettings(true); }}
          className={`flex items-center justify-center w-11 h-11 rounded-full transition-colors active:scale-95 ${t?.btnBg || 'bg-slate-100'} ${t?.textMuted || 'text-slate-500'}`}
          title="Pengaturan Aplikasi"
        >
          <Settings size={22} strokeWidth={2} />
        </button>

        {/* Tombol Profil & Sosial */}
        <button 
          type="button"
          onClick={() => { if(playSoundEffect) playSoundEffect('click', soundEnabled); setShowProfileModal(true); }}
          className="relative rounded-full transition-transform active:scale-95 shadow-sm focus:outline-none"
          title="Profil Pengguna"
        >
          {user?.photoURL && !imgError ? (
              <img 
                src={user.photoURL} 
                alt="" 
                referrerPolicy="no-referrer"
                crossOrigin="anonymous"
                decoding="async"
                loading="lazy"
                onError={() => setImgError(true)}
                className={`w-11 h-11 rounded-full object-cover border-2 ${t?.border || 'border-slate-200'}`} 
              />
          ) : (
              <div className={`w-11 h-11 rounded-full flex items-center justify-center font-bold text-xs ${t?.btnBg || 'bg-slate-100'} border-2 ${t?.border || 'border-slate-200'}`}>
                  {user?.name ? (
                    <span className="text-sky-400">
                      {user.name.substring(0, 2).toUpperCase()}
                    </span>
                  ) : (
                    <User size={20} className={t?.textMain || 'text-slate-700'} />
                  )}
              </div>
          )}
        </button>
      </div>

      {showNotifications && (
        <NotificationPanel
          user={user}
          isDark={isDark}
          t={t}
          onClose={() => setShowNotifications(false)}
          onNotifClick={onNotifClick}
        />
      )}
    </header>
  );
};

export default React.memo(Header);