import React, { useState, useRef, useEffect } from 'react';
import { X, Camera, Loader2, Send, Image as ImageIcon } from 'lucide-react';
import { uploadImageToFirebase } from '../utils/storage';
import { db } from '../firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { cleanFirestoreData } from '../utils/historySync';
import useDialog from '../hooks/useDialog';

export default function BugReportModal({ showModal, setShowModal, user, t, theme = 'dark' }) {
    const [description, setDescription] = useState('');
    const [selectedFile, setSelectedFile] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const fileInputRef = useRef(null);
    const isDark = theme === 'dark';
    const { showAlert, dialog } = useDialog(isDark);

    useEffect(() => {
        if (!showModal) return;
        const orig = document.body.style.overflow;
        const origHtml = document.documentElement.style.overflow;
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        return () => {
            document.body.style.overflow = orig;
            document.documentElement.style.overflow = origHtml;
        };
    }, [showModal]);

    if (!showModal) return null;

    const handleFileChange = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        if (file.size > 5 * 1024 * 1024) {
            showAlert("Ukuran maksimal file adalah 5MB.", { type: 'error' });
            return;
        }

        if (!file.type.startsWith('image/')) {
            showAlert("File harus berupa gambar.", { type: 'error' });
            return;
        }

        setSelectedFile(file);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setPreviewUrl(URL.createObjectURL(file));
    };

    const handleSubmit = async () => {
        if (!description.trim()) {
            showAlert("Harap isi deskripsi bug/masalah.", { type: 'error' });
            return;
        }

        setIsSubmitting(true);
        try {
            let imageUrl = null;
            if (selectedFile) {
                if (!user?.uid) {
                    showAlert("Masuk terlebih dahulu untuk melampirkan gambar.", { type: 'error' });
                    setIsSubmitting(false);
                    return;
                }
                const path = `lyfit_users/${user.uid}/bug_reports/${Date.now()}_${selectedFile.name}`;
                imageUrl = await uploadImageToFirebase(selectedFile, path);
            }

            await addDoc(collection(db, 'logym_bug_reports'), cleanFirestoreData({
                uid: user?.uid || 'anonymous',
                email: user?.email || 'unknown',
                description: description.trim(),
                imageUrl: imageUrl,
                timestamp: serverTimestamp(),
                status: 'open',
                deviceInfo: navigator.userAgent
            }));

            await showAlert("Laporan bug berhasil dikirim! Terima kasih atas bantuan Anda.", { type: 'success' });
            
            // Reset & close
            setDescription('');
            setSelectedFile(null);
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            setPreviewUrl(null);
            setShowModal(false);
        } catch (error) {
            console.error("Gagal mengirim laporan bug:", error);
            showAlert("Gagal mengirim laporan bug. Silakan coba lagi.", { type: 'error' });
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[1000] flex flex-col bg-black/70 backdrop-blur-sm sm:items-center sm:justify-center animate-in fade-in duration-200 overscroll-contain">
            <div className={`w-full h-full sm:h-auto sm:max-h-[85vh] sm:max-w-md ${t?.bgCardSolid || 'bg-slate-900'} ${t?.textMain || 'text-white'} sm:border ${t?.border || 'border-white/10'} sm:rounded-3xl shadow-2xl flex flex-col relative overflow-hidden`}>
                {/* Header with Safe Area Top Padding */}
                <div 
                    className={`p-4 border-b ${t?.border || 'border-white/10'} flex items-center justify-between shrink-0 relative z-10`}
                    style={{ paddingTop: 'max(1rem, env(safe-area-inset-top, 24px))' }}
                >
                    <h2 className={`text-xl font-black ${t?.textMain || 'text-white'} tracking-tight`}>Laporkan Bug</h2>
                    <button onClick={() => setShowModal(false)} aria-label="Tutup" className={`min-w-[42px] min-h-[42px] inline-flex items-center justify-center ${t?.btnBg || 'bg-white/10'} rounded-full ${t?.textMain || 'text-slate-300'} transition-colors`} data-close-modal="true">
                        <X size={20} />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-6 relative z-10 overscroll-contain touch-pan-y">
                    <p className={`text-sm ${t?.textMuted || 'text-slate-400'}`}>
                        Menemukan error, tampilan yang aneh, atau fitur yang tidak berfungsi? 
                        Laporkan kepada kami agar Logym menjadi lebih baik!
                    </p>

                    <div className="space-y-2">
                        <label className={`text-sm font-bold ${t?.textMain || 'text-slate-300'}`}>Deskripsi Masalah</label>
                        <textarea
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Ceritakan detail masalahnya, dan apa yang sedang Anda lakukan saat masalah terjadi..."
                            className={`w-full ${t?.inputBg || 'bg-black/50'} border ${t?.border || 'border-white/10'} rounded-xl p-3 ${t?.textMain || 'text-white'} text-sm outline-none focus:border-blue-500/50 resize-none min-h-[120px]`}
                        />
                    </div>

                    <div className="space-y-2">
                        <label className={`text-sm font-bold ${t?.textMain || 'text-slate-300'} flex justify-between items-center`}>
                            <span>Screenshot <span className={`${t?.textMuted || 'text-slate-500'} font-normal`}>(Opsional)</span></span>
                            {selectedFile && (
                                <button onClick={() => { setSelectedFile(null); setPreviewUrl(null); }} className="text-rose-500 text-xs hover:underline">
                                    Hapus
                                </button>
                            )}
                        </label>
                        
                        {!previewUrl ? (
                            <div 
                                onClick={() => fileInputRef.current?.click()}
                                className={`w-full h-32 border-2 border-dashed ${t?.borderDashed || 'border-white/10'} rounded-xl flex flex-col items-center justify-center ${t?.textMuted || 'text-slate-500'} hover:border-blue-500/40 transition-colors cursor-pointer`}
                            >
                                <ImageIcon size={24} className="mb-2" />
                                <span className="text-xs font-medium">Klik untuk upload gambar</span>
                                <span className="text-xs opacity-70 mt-1">Maks. 5MB</span>
                            </div>
                        ) : (
                            <div className={`relative w-full rounded-xl overflow-hidden border ${t?.border || 'border-white/10'} bg-black/50 group`}>
                                <img src={previewUrl} alt="Preview" className="w-full h-auto max-h-48 object-contain" />
                                <div 
                                    onClick={() => fileInputRef.current?.click()}
                                    className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer"
                                >
                                    <div className="flex items-center gap-2 text-white font-medium bg-black/60 px-4 py-2 rounded-full">
                                        <Camera size={16} /> Ganti Gambar
                                    </div>
                                </div>
                            </div>
                        )}
                        <input 
                            type="file" 
                            accept="image/*" 
                            ref={fileInputRef} 
                            onChange={handleFileChange} 
                            className="hidden" 
                        />
                    </div>
                </div>

                {/* Footer */}
                <div className={`p-4 border-t ${t?.border || 'border-white/10'} shrink-0 relative z-10`}>
                    <button 
                        onClick={handleSubmit}
                        disabled={isSubmitting || !description.trim()}
                        className={`w-full min-h-[48px] flex items-center justify-center gap-2 ${t?.bgAccent || 'bg-blue-500 text-white'} disabled:opacity-50 font-bold py-3.5 rounded-xl transition-colors`}
                    >
                        {isSubmitting ? (
                            <><Loader2 size={18} className="animate-spin" /> Mengirim...</>
                        ) : (
                            <><Send size={18} /> Kirim Laporan</>
                        )}
                    </button>
                </div>
            </div>
            {dialog}
        </div>
    );
}
