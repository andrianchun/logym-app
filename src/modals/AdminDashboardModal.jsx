import React, { useState, useEffect } from 'react';
import { centerOnClick } from '../utils/stripCenter';
import { X, ShieldAlert, MessageSquare, Bug, Check, Trash2, Loader2, Search, ExternalLink } from 'lucide-react';
import { db } from '../firebase';
import { collection, query, orderBy, limit, getDocs, doc, deleteDoc, updateDoc } from 'firebase/firestore';
import { getBannedUsers, unbanUserGlobal } from '../utils/moderationApi';
import useDialog from '../hooks/useDialog';

export default function AdminDashboardModal({ showModal, setShowModal, user, t, theme = 'dark' }) {
    const [activeTab, setActiveTab] = useState('ai_inbox');
    
    const [inboxItems, setInboxItems] = useState([]);
    const [bannedUsers, setBannedUsers] = useState([]);
    const [bugReports, setBugReports] = useState([]);
    
    const [isLoading, setIsLoading] = useState(false);
    const { showAlert, showConfirm, dialog } = useDialog(theme === 'dark');

    // Pastikan hanya admin yang bisa akses (pengaman ganda)
    const isAdmin = user?.email === 'untheryan@gmail.com';

    useEffect(() => {
        if (!showModal) return;
        const origBody = document.body.style.overflow;
        const origHtml = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = origBody;
            document.documentElement.style.overflow = origHtml;
        };
    }, [showModal]);

    useEffect(() => {
        if (showModal && isAdmin) {
            fetchData(activeTab);
        }
    }, [showModal, activeTab, isAdmin]);

    const fetchData = async (tab) => {
        setIsLoading(true);
        try {
            if (tab === 'ai_inbox') {
                const q = query(collection(db, 'logym_ai_inbox'), orderBy('timestamp', 'desc'), limit(100));
                const snap = await getDocs(q);
                setInboxItems(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            } else if (tab === 'banned') {
                const users = await getBannedUsers();
                setBannedUsers(users);
            } else if (tab === 'bugs') {
                const q = query(collection(db, 'logym_bug_reports'), orderBy('timestamp', 'desc'), limit(100));
                const snap = await getDocs(q);
                setBugReports(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            }
        } catch (error) {
            console.error("Gagal mengambil data admin:", error);
            showAlert("Gagal mengambil data dari database.", { type: 'error' });
        } finally {
            setIsLoading(false);
        }
    };

    const handleUnban = async (userId) => {
        const ok = await showConfirm("Buka blokir user ini?", { title: 'Unban User' });
        if (!ok) return;
        try {
            await unbanUserGlobal(userId);
            setBannedUsers(prev => prev.filter(u => u.id !== userId));
            showAlert("User berhasil di-unban!", { type: 'success' });
        } catch (e) {
            showAlert("Gagal unban user.", { type: 'error' });
        }
    };

    const handleMarkProcessed = async (id, currentStatus) => {
        try {
            await updateDoc(doc(db, 'logym_ai_inbox', id), {
                processed: !currentStatus
            });
            setInboxItems(prev => prev.map(item => item.id === id ? { ...item, processed: !currentStatus } : item));
        } catch (e) {
            showAlert("Gagal update status.", { type: 'error' });
        }
    };

    const handleDeleteInbox = async (id) => {
        const ok = await showConfirm("Hapus feedback ini?", { title: 'Hapus Pesan', danger: true });
        if (!ok) return;
        try {
            await deleteDoc(doc(db, 'logym_ai_inbox', id));
            setInboxItems(prev => prev.filter(item => item.id !== id));
        } catch (e) {
            showAlert("Gagal menghapus.", { type: 'error' });
        }
    };

    const handleMarkBugResolved = async (id, currentStatus) => {
        const newStatus = currentStatus === 'resolved' ? 'open' : 'resolved';
        try {
            await updateDoc(doc(db, 'logym_bug_reports', id), { status: newStatus });
            setBugReports(prev => prev.map(b => b.id === id ? { ...b, status: newStatus } : b));
        } catch (e) {
            showAlert("Gagal mengupdate status.", { type: 'error' });
        }
    };

    const handleDeleteBug = async (id) => {
        const ok = await showConfirm("Hapus laporan bug ini?", { title: 'Hapus Laporan', danger: true });
        if (!ok) return;
        try {
            await deleteDoc(doc(db, 'logym_bug_reports', id));
            setBugReports(prev => prev.filter(b => b.id !== id));
        } catch (e) {
            showAlert("Gagal menghapus.", { type: 'error' });
        }
    };

    if (!showModal || !isAdmin) return null;

    return (
        <div className={`fixed inset-0 z-[9999] ${t?.bgApp || 'bg-slate-950'} ${t?.textMain || 'text-white'} flex flex-col overscroll-contain no-swipe animate-in slide-in-from-bottom-full duration-300`}>
            {/* Header */}
            <div className={`px-4 pt-4 pb-4 border-b ${t?.border || 'border-white/10'} shrink-0 ${t?.bgCardSolid || 'bg-slate-900'} flex items-center justify-between`} style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 24px))' }}>
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-rose-500/15 rounded-xl text-rose-500">
                        <ShieldAlert size={24} />
                    </div>
                    <h1 className={`text-xl font-black ${t?.textMain || 'text-white'} tracking-tight`}>Superadmin Dasbor</h1>
                </div>
                <button onClick={() => setShowModal(false)} aria-label="Tutup" className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center ${t?.btnBg || 'bg-white/5'} rounded-full ${t?.textMain || 'text-slate-300'} transition-colors`} data-close-modal="true">
                    <X size={20} />
                </button>
            </div>

            {/* Tabs */}
            <div onClick={centerOnClick} className={`flex px-4 pt-4 ${t?.bgCardSolid || 'bg-slate-900'} border-b ${t?.border || 'border-white/10'} shrink-0 overflow-x-auto hide-scrollbar gap-4 no-swipe`}>
                <button 
                    onClick={() => setActiveTab('ai_inbox')}
                    className={`min-h-[42px] pb-3 font-bold text-sm whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${activeTab === 'ai_inbox' ? 'border-rose-500 text-rose-500' : `border-transparent ${t?.textMuted || 'text-slate-500'}`}`}
                >
                    <MessageSquare size={16} /> Kotak Masuk AI
                </button>
                <button 
                    onClick={() => setActiveTab('banned')}
                    className={`min-h-[42px] pb-3 font-bold text-sm whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${activeTab === 'banned' ? 'border-rose-500 text-rose-500' : `border-transparent ${t?.textMuted || 'text-slate-500'}`}`}
                >
                    <ShieldAlert size={16} /> Daftar Banned
                </button>
                <button 
                    onClick={() => setActiveTab('bugs')}
                    className={`min-h-[42px] pb-3 font-bold text-sm whitespace-nowrap transition-colors border-b-2 flex items-center gap-2 ${activeTab === 'bugs' ? 'border-rose-500 text-rose-500' : `border-transparent ${t?.textMuted || 'text-slate-500'}`}`}
                >
                    <Bug size={16} /> Laporan Bug
                </button>
            </div>

            {/* Content List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 overscroll-contain touch-pan-y hide-scrollbar">
                {isLoading ? (
                    <div className={`flex flex-col items-center justify-center h-40 ${t?.textMuted || 'text-slate-500'}`}>
                        <Loader2 size={32} className="animate-spin mb-4" />
                        <p className="text-sm font-medium">Memuat data...</p>
                    </div>
                ) : (
                    <>
                        {activeTab === 'ai_inbox' && (
                            <div className="space-y-3">
                                {inboxItems.length === 0 ? (
                                    <div className={`text-center p-8 ${t?.textMuted || 'text-slate-500'} text-sm`}>Tidak ada pertanyaan terekam.</div>
                                ) : (
                                    inboxItems.map(item => (
                                        <div key={item.id} className={`${t?.bgCardSolid || 'bg-slate-900'} border ${t?.border || 'border-white/5'} p-4 rounded-2xl relative group`}>
                                            <div className="flex justify-between items-start gap-4">
                                                <div className="flex-1">
                                                    <p className={`${t?.textMain || 'text-white'} text-sm font-medium mb-1`}>"{item.question}"</p>
                                                    <div className={`flex gap-3 text-xs ${t?.textMuted || 'text-slate-500'}`}>
                                                        <span>Oleh: {item.email}</span>
                                                        <span>{item.timestamp ? new Date(item.timestamp.toDate()).toLocaleString() : 'Baru saja'}</span>
                                                    </div>
                                                </div>
                                                <button onClick={() => handleDeleteInbox(item.id)} className="text-slate-500 hover:text-rose-500 min-w-[42px] min-h-[42px] inline-flex items-center justify-center">
                                                    <Trash2 size={16} />
                                                </button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}

                        {activeTab === 'banned' && (
                            <div className="space-y-3">
                                {bannedUsers.length === 0 ? (
                                    <div className={`text-center p-8 ${t?.textMuted || 'text-slate-500'} text-sm`}>Belum ada akun yang diblokir.</div>
                                ) : (
                                    bannedUsers.map(u => (
                                        <div key={u.id} className={`${t?.bgCardSolid || 'bg-slate-900'} border border-rose-500/20 p-4 rounded-2xl flex items-center justify-between`}>
                                            <div>
                                                <p className={`${t?.textMain || 'text-white'} font-bold`}>{u.username || 'Tanpa Nama'}</p>
                                                <p className={`text-xs ${t?.textMuted || 'text-slate-500'}`}>{u.email}</p>
                                                <p className="text-xs text-rose-500 mt-1">
                                                    Diblokir: {u.bannedAt ? new Date(u.bannedAt.toDate()).toLocaleDateString() : '-'}
                                                </p>
                                            </div>
                                            <button 
                                                onClick={() => handleUnban(u.id)}
                                                className={`min-h-[42px] px-4 py-2 ${t?.btnBg || 'bg-slate-800'} ${t?.textMain || 'text-white'} text-xs font-bold rounded-xl transition-colors`}
                                            >
                                                Buka Blokir
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}

                        {activeTab === 'bugs' && (
                            <div className="space-y-4">
                                {bugReports.length === 0 ? (
                                    <div className={`text-center p-8 ${t?.textMuted || 'text-slate-500'} text-sm`}>Tidak ada laporan bug.</div>
                                ) : (
                                    bugReports.map(bug => (
                                        <div key={bug.id} className={`${t?.bgCardSolid || 'bg-slate-900'} border ${bug.status === 'resolved' ? 'border-emerald-500/20 opacity-60' : 'border-rose-500/20'} p-4 rounded-2xl flex flex-col sm:flex-row gap-4`}>
                                            <div className="flex-1">
                                                <div className="flex items-center gap-2 mb-2">
                                                    {bug.status === 'resolved' ? (
                                                        <span className="bg-emerald-500/20 text-emerald-500 text-xs font-bold px-2 py-0.5 rounded-md">SELESAI</span>
                                                    ) : (
                                                        <span className="bg-rose-500/20 text-rose-500 text-xs font-bold px-2 py-0.5 rounded-md">TERBUKA</span>
                                                    )}
                                                    <span className={`text-xs ${t?.textMuted || 'text-slate-500'}`}>{bug.timestamp ? new Date(bug.timestamp.toDate()).toLocaleString() : 'Baru'}</span>
                                                </div>
                                                <p className={`${t?.textMain || 'text-white'} text-sm mb-2`}>{bug.description}</p>
                                                <p className={`text-xs ${t?.textMuted || 'text-slate-500'} font-mono mb-3 line-clamp-1 truncate`} title={bug.deviceInfo}>{bug.deviceInfo}</p>
                                                
                                                <div className="flex gap-2">
                                                    <button 
                                                        onClick={() => handleMarkBugResolved(bug.id, bug.status)}
                                                        className={`min-h-[42px] px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${bug.status === 'resolved' ? `${t?.btnBg || 'bg-slate-800'} ${t?.textMuted || 'text-slate-400'}` : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-500'}`}
                                                    >
                                                        {bug.status === 'resolved' ? 'Tandai Terbuka' : 'Tandai Selesai'}
                                                    </button>
                                                    <button onClick={() => handleDeleteBug(bug.id)} className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-lg ${t?.btnBg || 'bg-slate-800'} hover:bg-rose-500/20 text-slate-500 hover:text-rose-500 transition-colors`}>
                                                        <Trash2 size={16} />
                                                    </button>
                                                </div>
                                            </div>
                                            {bug.imageUrl && (
                                                <div className={`w-full sm:w-32 h-32 shrink-0 rounded-xl overflow-hidden bg-black border ${t?.border || 'border-white/10'} group relative`}>
                                                    <img src={bug.imageUrl} alt="Bug Screenshot" className="w-full h-full object-cover group-hover:opacity-50 transition-opacity" />
                                                    <a href={bug.imageUrl} target="_blank" rel="noopener noreferrer" className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <ExternalLink size={24} className="text-white" />
                                                    </a>
                                                </div>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>
            {dialog}
        </div>
    );
}
