import React, { useState, useEffect } from 'react';
import { X, Trash2, CheckCircle, ShieldAlert, FileText, User, Bug, ListX, Ban } from 'lucide-react';
import { db } from '../firebase';
import { collection, query, orderBy, limit, getDocs, doc, deleteDoc, addDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getBannedUsers, unbanUserGlobal, banUserGlobal } from '../utils/moderationApi';
import { getCurrentWeekId } from '../utils/communityApi';
import { cleanFirestoreData } from '../utils/historySync';
import useDialog from '../hooks/useDialog';

export default function ModerationPanel({ isDark, t, onClose, onNavigateToPost, onNavigateToUser }) {
  const [activeTab, setActiveTab] = useState('reports');
  const [reports, setReports] = useState([]);
  const [bannedUsers, setBannedUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const { dialog, showAlert, showConfirm } = useDialog(isDark);

  useEffect(() => {
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = orig;
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'reports') fetchReports();
    else fetchBannedUsers();
  }, [activeTab]);

  const fetchReports = async () => {
    setIsLoading(true);
    try {
      const q = query(collection(db, 'logym_community_reports'), orderBy('timestamp', 'desc'), limit(100));
      const snap = await getDocs(q);
      setReports(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      console.error(err);
    }
    setIsLoading(false);
  };

  const fetchBannedUsers = async () => {
    setIsLoading(true);
    const users = await getBannedUsers();
    setBannedUsers(users);
    setIsLoading(false);
  };

  const handleDismissReport = async (reportId) => {
    const ok = await showConfirm("Abaikan laporan ini?", { title: 'Abaikan Laporan', confirmText: 'Abaikan', cancelText: 'Batal' });
    if (!ok) return;
    try {
      await deleteDoc(doc(db, 'logym_community_reports', reportId));
      setReports(prev => prev.filter(r => r.id !== reportId));
    } catch (e) {
      await showAlert("Gagal menghapus laporan.", { type: 'error' });
    }
  };

  const handleDeletePost = async (reportId, postId) => {
    const ok = await showConfirm("Hapus postingan ini secara permanen dari server?", { title: 'Hapus Postingan', confirmText: 'Hapus', cancelText: 'Batal', danger: true });
    if (!ok) return;
    try {
      await deleteDoc(doc(db, 'logym_community_posts', postId));
      
      const relatedReports = reports.filter(r => r.targetId === postId);
      for (const r of relatedReports) {
        await deleteDoc(doc(db, 'logym_community_reports', r.id));
      }
      
      setReports(prev => prev.map(r => r.targetId === postId ? { ...r, isDeleted: true } : r));
      await showAlert("Postingan dihapus!", { type: 'success' });
    } catch (e) {
      await showAlert("Gagal mengeksekusi.", { type: 'error' });
    }
  };

  const handleUnban = async (userId) => {
    const ok = await showConfirm("Buka pembekuan untuk akun ini? Mereka akan bisa masuk kembali.", { title: 'Buka Akun', confirmText: 'Buka', cancelText: 'Batal' });
    if (!ok) return;
    try {
      const success = await unbanUserGlobal(userId);
      if (success) {
        setBannedUsers(prev => prev.map(u => u.id === userId ? { ...u, isBanned: false } : u));
        await showAlert("Pembekuan akun berhasil dibuka.", { type: 'success' });
      } else {
        await showAlert("Gagal membuka pembekuan akun.", { type: 'error' });
      }
    } catch (e) {
      await showAlert("Terjadi kesalahan.", { type: 'error' });
    }
  };

  const handleReban = async (userId) => {
    const ok = await showConfirm("Bekukan kembali akun ini?", { title: 'Bekukan Akun', confirmText: 'Bekukan', cancelText: 'Batal', danger: true });
    if (!ok) return;
    try {
      const success = await banUserGlobal(userId);
      if (success) {
        setBannedUsers(prev => prev.map(u => u.id === userId ? { ...u, isBanned: true } : u));
        await showAlert("Akun berhasil dibekukan kembali.", { type: 'success' });
      } else {
        await showAlert("Gagal membekukan akun.", { type: 'error' });
      }
    } catch (e) {
      await showAlert("Terjadi kesalahan.", { type: 'error' });
    }
  };

  const seedLeaderboard = async () => {
    try {
      const weekId = getCurrentWeekId();
      const lbRef = doc(db, 'logym_leaderboards', weekId);
      
      const dummies = [
        { id: 'dummy_1', name: 'Budi Santoso', photo: '', score: 120 },
        { id: 'dummy_2', name: 'Siti Aminah', photo: '', score: 95 },
        { id: 'dummy_3', name: 'Andi Perkasa', photo: '', score: 88 },
        { id: 'dummy_4', name: 'Dewi Lestari', photo: '', score: 82 },
        { id: 'dummy_5', name: 'Joko Anwar', photo: '', score: 75 },
        { id: 'dummy_6', name: 'Rina Nose', photo: '', score: 60 },
        { id: 'dummy_7', name: 'Ahmad Dhani', photo: '', score: 55 },
        { id: 'dummy_8', name: 'Luna Maya', photo: '', score: 40 },
        { id: 'dummy_9', name: 'Reza Rahadian', photo: '', score: 35 },
        { id: 'dummy_10', name: 'Agnes Monica', photo: '', score: 20 },
      ];

      const scores = {};
      dummies.forEach(d => {
        scores[d.id] = { name: d.name, photoUrl: d.photo, score: d.score };
      });

      await setDoc(lbRef, cleanFirestoreData({ scores }), { merge: true });
      await showAlert("Berhasil mengisi 10 akun contoh di Papan Peringkat!", { type: 'success' });
    } catch(e) {
      console.error(e);
      await showAlert("Gagal mengisi data contoh.", { type: 'error' });
    }
  };

  return (
    <div className="fixed inset-0 z-[1100] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center animate-in fade-in duration-200 overscroll-contain touch-pan-y" onClick={onClose}>
      <div className={`w-full sm:max-w-md h-[85vh] ${isDark ? 'bg-slate-900' : 'bg-white'} rounded-t-3xl sm:rounded-3xl flex flex-col shadow-2xl overscroll-contain`} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className={`px-4 pt-4 pb-3 flex items-center justify-between border-b ${isDark ? 'border-white/10' : 'border-black/8'}`}>
          <h3 className={`font-black text-lg flex items-center gap-2 ${isDark ? 'text-rose-400' : 'text-rose-600'}`}>
            <ShieldAlert size={20} /> Panel Moderasi
          </h3>
          <div className="flex items-center gap-2">
            <button onClick={seedLeaderboard} title="Isi Dummy Leaderboard" className="p-2 rounded-full bg-amber-500/20 text-amber-500 hover:bg-amber-500/40 transition-colors">
              <Bug size={18} />
            </button>
            <button data-close-modal="true" onClick={onClose} className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors">
              <X size={20} />
            </button>
          </div>
        </div>

        {/* TABS */}
        <div className="flex border-b border-white/10 mb-4 px-4 pt-4">
          <button 
            onClick={() => setActiveTab('reports')} 
            className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'reports' ? 'border-[#3b82f6] text-[#3b82f6]' : 'border-transparent text-white/50 hover:text-white/80'}`}
          >
            Laporan Masuk
          </button>
          <button 
            onClick={() => setActiveTab('banned')} 
            className={`flex-1 py-3 text-sm font-bold border-b-2 transition-colors ${activeTab === 'banned' ? 'border-[#3b82f6] text-[#3b82f6]' : 'border-transparent text-white/50 hover:text-white/80'}`}
          >
            Daftar Blacklist
          </button>
        </div>

        <div className="p-4 overflow-y-auto" style={{ maxHeight: 'calc(90vh - 140px)' }}>
          {isLoading ? (
            <div className="text-center py-10 opacity-50 font-bold">Memuat            </div>
          ) : activeTab === 'reports' ? (
            reports.length === 0 ? (
              <div className="text-center text-white/50 py-10">
                <CheckCircle size={40} className="mx-auto mb-3 opacity-20" />
                <p className="font-bold">Hore! Tidak ada laporan baru.</p>
              </div>
            ) : (
              reports.map(report => (
                <div key={report.id} className="mb-4 bg-white/5 border border-white/10 p-4 rounded-2xl relative">
                  <div className="flex items-center gap-2 mb-2 text-rose-400 font-bold text-xs">
                    {report.type === 'post' ? <FileText size={14}/> : <User size={14}/>}
                    Pelanggaran {report.type === 'post' ? 'Postingan' : 'Pengguna'}
                  </div>
                  
                  <p className="text-sm mb-1"><span className="opacity-50">Pelapor UID:</span> <code className="text-xs">{report.reporterId}</code></p>
                  <p className="text-sm mb-1"><span className="opacity-50">Target ID:</span> <code className="text-xs">{report.targetId}</code></p>
                  <div className="mt-3 mb-4 p-3 rounded-xl bg-black/5 dark:bg-white/5 text-sm font-medium border-l-2 border-rose-500">
                    "{report.reason}"
                  </div>

                  <div className="flex gap-2">
                    {report.isDeleted ? (
                      <div className="flex-1 py-2 rounded-xl bg-emerald-500/10 text-emerald-500 font-bold text-xs text-center border border-emerald-500/20">
                        <CheckCircle size={14} className="inline mr-1 -mt-0.5" /> Sudah Dihapus
                      </div>
                    ) : (
                      <>
                        <button onClick={() => handleDismissReport(report.id)} className="flex-1 py-2 rounded-xl bg-black/5 dark:bg-white/5 font-bold text-xs hover:opacity-80">
                          Abaikan
                        </button>
                        {report.type === 'post' && (
                          <>
                            <button onClick={() => onNavigateToPost?.(report.targetId)} className="flex-1 py-2 rounded-xl bg-[#3b82f6] text-white font-bold text-xs shadow-lg shadow-[#3b82f6]/30 hover:opacity-90">
                              Lihat Post
                            </button>
                            <button onClick={() => handleDeletePost(report.id, report.targetId)} className="flex-1 py-2 rounded-xl bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-500/30 hover:opacity-90">
                              Hapus Post
                            </button>
                          </>
                        )}
                        {report.type === 'user' && (
                          <button onClick={() => onNavigateToUser?.(report.targetId)} className="flex-1 py-2 rounded-xl bg-[#3b82f6] text-white font-bold text-xs shadow-lg shadow-[#3b82f6]/30 hover:opacity-90">
                            Lihat Profil
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))
            )
          ) : (
            bannedUsers.length === 0 ? (
              <div className="text-center text-white/50 py-10">
                <ShieldAlert size={40} className="mx-auto mb-3 opacity-20" />
                <p className="font-bold">Belum ada akun di daftar blacklist.</p>
              </div>
            ) : (
              bannedUsers.map(user => (
                <div key={user.id} className="mb-4 bg-white/5 border border-white/10 p-4 rounded-2xl flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 overflow-hidden">
                    {user.photoURL ? (
                      <img src={user.photoURL} alt="Profil" className="w-10 h-10 rounded-full object-cover shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center font-bold text-white shrink-0">
                        {user.name?.charAt(0) || user.email?.charAt(0) || '?'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-sm truncate">{user.name || 'Pengguna'}</p>
                        {user.isBanned ? (
                          <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">DIBANNED</span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">AKTIF</span>
                        )}
                      </div>
                      <p className="text-xs text-white/50 truncate">{user.email}</p>
                      <p className="text-xs text-rose-400 mt-0.5">UID: {user.id}</p>
                    </div>
                  </div>
                  {user.isBanned ? (
                    <button onClick={() => handleUnban(user.id)} className="shrink-0 px-3 py-2 rounded-xl bg-emerald-500/20 text-emerald-400 font-bold text-xs border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-colors">
                      Unban
                    </button>
                  ) : (
                    <button onClick={() => handleReban(user.id)} className="shrink-0 px-3 py-2 rounded-xl bg-rose-500/20 text-rose-400 font-bold text-xs border border-rose-500/30 hover:bg-rose-500 hover:text-white transition-colors">
                      Ban Lagi
                    </button>
                  )}
                </div>
              ))
            )
          )}
        </div>
      </div>
      {dialog}
    </div>
  );
}
